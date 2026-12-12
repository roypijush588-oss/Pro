const PCM_INPUT_SAMPLE_RATE = 16_000;
const PCM_OUTPUT_SAMPLE_RATE = 24_000;

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = window.atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return window.btoa(binary);
}

export function float32ToPcm16Base64(samples: Float32Array, sourceRate: number): {
  base64: string;
  rms: number;
} {
  let downsampled = samples;
  if (sourceRate > PCM_INPUT_SAMPLE_RATE && Math.abs(sourceRate - PCM_INPUT_SAMPLE_RATE) > 100) {
    const ratio = sourceRate / PCM_INPUT_SAMPLE_RATE;
    const newLen = Math.max(1, Math.floor(samples.length / ratio));
    const resampled = new Float32Array(newLen);
    for (let i = 0; i < newLen; i++) {
      const idx = i * ratio;
      const low = Math.floor(idx);
      const high = Math.min(samples.length - 1, low + 1);
      const frac = idx - low;
      resampled[i] = samples[low] * (1 - frac) + samples[high] * frac;
    }
    downsampled = resampled;
  }

  const pcm = new Int16Array(downsampled.length);
  let sumSq = 0;
  for (let i = 0; i < downsampled.length; i++) {
    const s = Math.max(-1, Math.min(1, downsampled[i]));
    sumSq += s * s;
    pcm[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }

  const rms = Math.sqrt(sumSq / Math.max(1, downsampled.length));
  return {
    base64: uint8ArrayToBase64(new Uint8Array(pcm.buffer)),
    rms,
  };
}

const WORKLET_PROCESSOR_CODE = `
class ProLiveMicProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = new Float32Array(2048);
    this._offset = 0;
  }
  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const channel = input[0];
    for (let i = 0; i < channel.length; i++) {
      this._buffer[this._offset++] = channel[i];
      if (this._offset >= this._buffer.length) {
        this.port.postMessage(this._buffer.slice(0));
        this._offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('pro-live-mic-processor', ProLiveMicProcessor);
`;

export interface MicCaptureController {
  stop: () => Promise<void>;
  setMuted: (muted: boolean) => void;
}

export async function startMicPcmCapture(options: {
  onAudioChunk: (base64Pcm: string, rms: number) => void;
  onError?: (err: Error) => void;
}): Promise<MicCaptureController> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone capture is not supported in this browser.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx({ sampleRate: PCM_INPUT_SAMPLE_RATE });
  if (ctx.state === 'suspended') {
    await ctx.resume();
  }

  const source = ctx.createMediaStreamSource(stream);
  let muted = false;
  let stopped = false;
  let workletNode: AudioWorkletNode | null = null;
  let scriptNode: ScriptProcessorNode | null = null;
  let workletUrl: string | null = null;

  const silentGain = ctx.createGain();
  silentGain.gain.value = 0;
  silentGain.connect(ctx.destination);

  const handleSamples = (floatSamples: Float32Array) => {
    if (stopped || muted) return;
    const { base64, rms } = float32ToPcm16Base64(floatSamples, ctx.sampleRate);
    options.onAudioChunk(base64, rms);
  };

  try {
    if (ctx.audioWorklet) {
      const blob = new Blob([WORKLET_PROCESSOR_CODE], { type: 'application/javascript' });
      workletUrl = URL.createObjectURL(blob);
      await ctx.audioWorklet.addModule(workletUrl);
      workletNode = new AudioWorkletNode(ctx, 'pro-live-mic-processor');
      workletNode.port.onmessage = (evt: MessageEvent<Float32Array>) => {
        if (evt.data instanceof Float32Array) {
          handleSamples(evt.data);
        }
      };
      source.connect(workletNode);
      workletNode.connect(silentGain);
    } else {
      throw new Error('AudioWorklet unavailable');
    }
  } catch {
    if (workletUrl) {
      URL.revokeObjectURL(workletUrl);
      workletUrl = null;
    }
    try {
      scriptNode = ctx.createScriptProcessor(2048, 1, 1);
      scriptNode.onaudioprocess = (event: AudioProcessingEvent) => {
        const channel = event.inputBuffer.getChannelData(0);
        handleSamples(new Float32Array(channel));
      };
      source.connect(scriptNode);
      scriptNode.connect(silentGain);
    } catch (err) {
      stream.getTracks().forEach((t) => t.stop());
      await ctx.close().catch(() => {});
      const error = err instanceof Error ? err : new Error('Could not initialize audio input.');
      options.onError?.(error);
      throw error;
    }
  }

  return {
    setMuted(nextMuted: boolean) {
      muted = nextMuted;
      stream.getAudioTracks().forEach((t) => {
        t.enabled = !nextMuted;
      });
    },
    async stop() {
      if (stopped) return;
      stopped = true;
      if (workletUrl) {
        URL.revokeObjectURL(workletUrl);
        workletUrl = null;
      }
      if (workletNode) {
        workletNode.port.onmessage = null;
        workletNode.disconnect();
      }
      if (scriptNode) {
        scriptNode.onaudioprocess = null;
        scriptNode.disconnect();
      }
      source.disconnect();
      silentGain.disconnect();
      stream.getTracks().forEach((track) => track.stop());
      await ctx.close().catch(() => {});
    },
  };
}

export class LivePcmPlayer {
  private ctx: AudioContext | null = null;
  private nextStartTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private onSpeakingChange?: (speaking: boolean) => void;
  private volume = 1;

  constructor(onSpeakingChange?: (speaking: boolean) => void) {
    this.onSpeakingChange = onSpeakingChange;
  }

  private ensureContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({ sampleRate: PCM_OUTPUT_SAMPLE_RATE });
      this.nextStartTime = this.ctx.currentTime;
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  setMuted(muted: boolean): void {
    this.volume = muted ? 0 : 1;
    if (muted) {
      this.stopAll();
    }
  }

  enqueuePcm16Base64(base64Pcm: string): void {
    if (!base64Pcm || this.volume === 0) return;
    const ctx = this.ensureContext();
    const bytes = base64ToUint8Array(base64Pcm);
    const sampleCount = Math.floor(bytes.byteLength / 2);
    if (sampleCount === 0) return;

    const int16 = new Int16Array(bytes.buffer, bytes.byteOffset, sampleCount);
    const float32 = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      float32[i] = int16[i] / 0x8000;
    }

    const buffer = ctx.createBuffer(1, sampleCount, PCM_OUTPUT_SAMPLE_RATE);
    buffer.copyToChannel(float32, 0);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    if (this.nextStartTime < now + 0.02) {
      this.nextStartTime = now + 0.03;
    }

    const scheduledAt = this.nextStartTime;
    this.nextStartTime = scheduledAt + buffer.duration;

    this.activeSources.add(source);
    if (this.activeSources.size === 1) {
      this.onSpeakingChange?.(true);
    }

    source.onended = () => {
      source.disconnect();
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.onSpeakingChange?.(false);
      }
    };

    try {
      source.start(scheduledAt);
    } catch {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.onSpeakingChange?.(false);
      }
    }
  }

  stopAll(): void {
    for (const source of this.activeSources) {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
      } catch {
        // ignore stopped source errors
      }
    }
    this.activeSources.clear();
    if (this.ctx) {
      this.nextStartTime = this.ctx.currentTime;
    }
    this.onSpeakingChange?.(false);
  }

  async dispose(): Promise<void> {
    this.stopAll();
    if (this.ctx) {
      await this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
