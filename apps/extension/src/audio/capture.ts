import type { CaptureMode } from '@meetscribe/shared';
import { getChromeApi } from '../chromeTypes';

export class SidePanelAudioError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SidePanelAudioError';
  }
}

export interface SidePanelAudioController {
  channels: 1 | 2;
  stop: () => Promise<void>;
}

interface WorkletPcmMessage {
  pcmBuffer: ArrayBuffer;
  micLevel: number;
  tabLevel: number;
}

export async function startSidePanelAudioCapture(options: {
  mode: CaptureMode;
  onPcmFrame: (pcmBuffer: ArrayBuffer) => void;
  onLevels: (levels: { mic: number; tab: number }) => void;
  onTabEnded?: () => void;
}): Promise<SidePanelAudioController> {
  if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') {
    throw new SidePanelAudioError(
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
    throw new SidePanelAudioError(
      err instanceof Error
        ? `Microphone permission denied: ${err.message}`
        : 'Microphone permission denied.',
    );
  }

  let tabStream: MediaStream | null = null;
  if (options.mode === 'mic_and_tab') {
    if (!navigator.mediaDevices.getDisplayMedia) {
      micStream.getTracks().forEach((t) => t.stop());
      throw new SidePanelAudioError('Tab audio capture requires desktop Chrome or Edge.');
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
      throw new SidePanelAudioError('Meeting tab sharing was cancelled before capture started.');
    }

    tabStream.getVideoTracks().forEach((track) => track.stop());
    const tabAudioTracks = tabStream.getAudioTracks();
    if (tabAudioTracks.length === 0) {
      micStream.getTracks().forEach((t) => t.stop());
      tabStream.getTracks().forEach((t) => t.stop());
      throw new SidePanelAudioError(
        'No audio track captured. Please pick your meeting tab and check "Share tab audio".',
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

  const chromeApi = getChromeApi();
  const workletUrl =
    chromeApi?.runtime?.getURL('worklets/pcm-capture-processor.js') ??
    '/worklets/pcm-capture-processor.js';
  await audioContext.audioWorklet.addModule(workletUrl);

  const micSource = audioContext.createMediaStreamSource(micStream);
  const merger = audioContext.createChannelMerger(channels);
  micSource.connect(merger, 0, 0);

  if (tabStream) {
    const tabSource = audioContext.createMediaStreamSource(tabStream);
    tabSource.connect(merger, 0, 1);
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

  const silentGain = audioContext.createGain();
  silentGain.gain.value = 0;

  merger.connect(workletNode);
  workletNode.connect(silentGain);
  silentGain.connect(audioContext.destination);

  let stopped = false;
  return {
    channels,
    stop: async () => {
      if (stopped) return;
      stopped = true;
      try {
        workletNode.disconnect();
        merger.disconnect();
        silentGain.disconnect();
      } catch {
        // Ignore teardown disconnect errors
      }
      micStream.getTracks().forEach((track) => track.stop());
      tabStream?.getTracks().forEach((track) => track.stop());
      if (audioContext.state !== 'closed') {
        await audioContext.close().catch(() => undefined);
      }
    },
  };
}
