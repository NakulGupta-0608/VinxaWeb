/* global AudioWorkletProcessor, sampleRate, registerProcessor */
const TARGET_SAMPLE_RATE = 16000;
const CHUNK_DURATION_MS = 100;
const FRAMES_PER_CHUNK = (TARGET_SAMPLE_RATE * CHUNK_DURATION_MS) / 1000; // 1600 frames

class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.channels = options?.processorOptions?.channels === 2 ? 2 : 1;
    this.outputBuffer = new Int16Array(FRAMES_PER_CHUNK * this.channels);
    this.writeFrameIndex = 0;
    this.micSqSum = 0;
    this.tabSqSum = 0;
    this.rmsSampleCount = 0;
    this.fractionalPos = 0;
    this.prevMic = 0;
    this.prevTab = 0;
  }

  floatToInt16(sample) {
    const clamped = Math.max(-1, Math.min(1, sample));
    return clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
  }

  pushOutputFrame(micSample, tabSample) {
    const base = this.writeFrameIndex * this.channels;
    this.outputBuffer[base] = this.floatToInt16(micSample);
    if (this.channels === 2) {
      this.outputBuffer[base + 1] = this.floatToInt16(tabSample);
    }

    this.micSqSum += micSample * micSample;
    this.tabSqSum += tabSample * tabSample;
    this.rmsSampleCount += 1;
    this.writeFrameIndex += 1;

    if (this.writeFrameIndex >= FRAMES_PER_CHUNK) {
      const pcmBuffer = this.outputBuffer.buffer;
      const micLevel = Math.min(1, Math.sqrt(this.micSqSum / this.rmsSampleCount) * 3.5);
      const tabLevel =
        this.channels === 2 ? Math.min(1, Math.sqrt(this.tabSqSum / this.rmsSampleCount) * 3.5) : 0;

      this.port.postMessage(
        {
          pcmBuffer,
          micLevel,
          tabLevel,
        },
        [pcmBuffer],
      );

      this.outputBuffer = new Int16Array(FRAMES_PER_CHUNK * this.channels);
      this.writeFrameIndex = 0;
      this.micSqSum = 0;
      this.tabSqSum = 0;
      this.rmsSampleCount = 0;
    }
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) {
      return true;
    }

    const micChannel = input[0];
    if (!micChannel || micChannel.length === 0) {
      return true;
    }
    const tabChannel = this.channels === 2 ? input[1] : undefined;

    const ratio = sampleRate / TARGET_SAMPLE_RATE;

    if (Math.abs(ratio - 1) < 1e-6) {
      for (let i = 0; i < micChannel.length; i++) {
        this.pushOutputFrame(micChannel[i] ?? 0, tabChannel?.[i] ?? 0);
      }
      return true;
    }

    // Linear interpolation resampling from hardware AudioContext sampleRate to 16 kHz
    const frameCount = micChannel.length;
    while (this.fractionalPos < frameCount) {
      const idx = Math.floor(this.fractionalPos);
      const frac = this.fractionalPos - idx;

      const mic0 = idx === 0 ? this.prevMic : (micChannel[idx - 1] ?? 0);
      const mic1 = micChannel[idx] ?? 0;
      const micSample = mic0 + (mic1 - mic0) * frac;

      let tabSample = 0;
      if (this.channels === 2 && tabChannel) {
        const tab0 = idx === 0 ? this.prevTab : (tabChannel[idx - 1] ?? 0);
        const tab1 = tabChannel[idx] ?? 0;
        tabSample = tab0 + (tab1 - tab0) * frac;
      }

      this.pushOutputFrame(micSample, tabSample);
      this.fractionalPos += ratio;
    }

    this.fractionalPos -= frameCount;
    this.prevMic = micChannel[frameCount - 1] ?? 0;
    this.prevTab = tabChannel ? (tabChannel[frameCount - 1] ?? 0) : 0;

    return true;
  }
}

registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
