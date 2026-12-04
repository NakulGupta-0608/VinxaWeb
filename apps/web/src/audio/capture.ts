import type { CaptureMode } from '@meetscribe/shared';

export type AudioCaptureErrorCode =
  'UNSUPPORTED_BROWSER' | 'MIC_PERMISSION_DENIED' | 'TAB_SHARE_CANCELLED' | 'NO_TAB_AUDIO';

export class AudioCaptureError extends Error {
  public readonly code: AudioCaptureErrorCode;

  constructor(code: AudioCaptureErrorCode, message: string) {
    super(message);
    this.name = 'AudioCaptureError';
    this.code = code;
  }
}

export interface AudioCaptureController {
  channels: 1 | 2;
  stop: () => Promise<Blob | null>;
}

interface WorkletPcmMessage {
  pcmBuffer: ArrayBuffer;
  micLevel: number;
  tabLevel: number;
}

export async function startDualAudioCapture(options: {
  mode: CaptureMode;
  onPcmFrame: (pcmBuffer: ArrayBuffer) => void;
  onLevels: (levels: { mic: number; tab: number }) => void;
  onTabEnded?: () => void;
}): Promise<AudioCaptureController> {
  if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') {
    throw new AudioCaptureError(
      'UNSUPPORTED_BROWSER',
      'Audio capture requires desktop Chrome or Edge with Web Audio support.',
    );
  }

  let micStream: MediaStream;
  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });
  } catch (err) {
    throw new AudioCaptureError(
      'MIC_PERMISSION_DENIED',
      err instanceof Error
        ? `Microphone permission denied: ${err.message}`
        : 'Microphone permission was denied.',
    );
  }

  let tabStream: MediaStream | null = null;
  if (options.mode === 'mic_and_tab') {
    if (!navigator.mediaDevices.getDisplayMedia) {
      micStream.getTracks().forEach((t) => t.stop());
      throw new AudioCaptureError(
        'UNSUPPORTED_BROWSER',
        'Tab audio capture requires desktop Chrome or Edge.',
      );
    }

    try {
      const displayConstraints = {
        video: true,
        audio: {
          systemAudio: 'include',
          suppressLocalAudioPlayback: false,
        },
        selfBrowserSurface: 'exclude',
      } as DisplayMediaStreamOptions;

      tabStream = await navigator.mediaDevices.getDisplayMedia(displayConstraints);
    } catch {
      micStream.getTracks().forEach((t) => t.stop());
      throw new AudioCaptureError(
        'TAB_SHARE_CANCELLED',
        'Meeting tab sharing was cancelled before capture started.',
      );
    }

    // Video track is required by getDisplayMedia spec but not used by MeetScribe
    tabStream.getVideoTracks().forEach((track) => track.stop());

    const tabAudioTracks = tabStream.getAudioTracks();
    if (tabAudioTracks.length === 0) {
      micStream.getTracks().forEach((t) => t.stop());
      tabStream.getTracks().forEach((t) => t.stop());
      throw new AudioCaptureError(
        'NO_TAB_AUDIO',
        'No audio track was captured from the shared tab. Please select a Chrome/Edge tab and check "Share tab audio".',
      );
    }

    tabAudioTracks[0]?.addEventListener('ended', () => {
      options.onTabEnded?.();
    });
  }

  const channels: 1 | 2 = tabStream ? 2 : 1;
  const audioContext = new AudioContext();
  if (audioContext.state === 'suspended') {
    await audioContext.resume();
  }

  await audioContext.audioWorklet.addModule('/worklets/pcm-capture-processor.js');

  const micSource = audioContext.createMediaStreamSource(micStream);
  const merger = audioContext.createChannelMerger(channels);
  micSource.connect(merger, 0, 0);

  // Also capture optional local WebM/Opus audio archive via MediaRecorder (never routed to speakers)
  const recordDestination = audioContext.createMediaStreamDestination();
  micSource.connect(recordDestination);

  if (tabStream) {
    const tabSource = audioContext.createMediaStreamSource(tabStream);
    tabSource.connect(merger, 0, 1);
    tabSource.connect(recordDestination);
  }

  const workletNode = new AudioWorkletNode(audioContext, 'pcm-capture-processor', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    channelCount: channels,
    channelCountMode: 'explicit',
    processorOptions: { channels },
  });

  workletNode.port.onmessage = (event: MessageEvent<WorkletPcmMessage>) => {
    options.onLevels({
      mic: event.data.micLevel,
      tab: event.data.tabLevel,
    });
    options.onPcmFrame(event.data.pcmBuffer);
  };

  // Connect through silent GainNode(0) so Chromium keeps AudioWorklet active without speaker echo
  const silentGain = audioContext.createGain();
  silentGain.gain.value = 0;

  merger.connect(workletNode);
  workletNode.connect(silentGain);
  silentGain.connect(audioContext.destination);

  let mediaRecorder: MediaRecorder | null = null;
  const recordedChunks: BlobPart[] = [];
  if (typeof MediaRecorder !== 'undefined') {
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : 'audio/webm';
    try {
      mediaRecorder = new MediaRecorder(recordDestination.stream, { mimeType });
      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          recordedChunks.push(ev.data);
        }
      };
      mediaRecorder.start(1000);
    } catch {
      mediaRecorder = null;
    }
  }

  let stopped = false;

  return {
    channels,
    stop: async () => {
      if (stopped) return null;
      stopped = true;

      let recordingBlob: Blob | null = null;
      const recorder = mediaRecorder;
      if (recorder && recorder.state !== 'inactive') {
        recordingBlob = await new Promise<Blob | null>((resolve) => {
          recorder.onstop = () => {
            resolve(
              recordedChunks.length > 0
                ? new Blob(recordedChunks, { type: recorder.mimeType || 'audio/webm' })
                : null,
            );
          };
          recorder.stop();
        });
      }

      workletNode.disconnect();
      silentGain.disconnect();
      merger.disconnect();
      micStream.getTracks().forEach((t) => t.stop());
      tabStream?.getTracks().forEach((t) => t.stop());
      await audioContext.close();

      return recordingBlob;
    },
  };
}
