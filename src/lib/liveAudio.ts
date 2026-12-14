export const PCM_INPUT_SAMPLE_RATE = 16_000;
export const PCM_OUTPUT_SAMPLE_RATE = 24_000;
const TARGET_CHUNK_DURATION_SEC = 0.032; // ~32ms chunks for low-latency streaming & interruption

export function computeWorkletTargetFrames(sampleRate: number): number {
  const safeRate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : PCM_INPUT_SAMPLE_RATE;
  return Math.max(256, Math.round(safeRate * TARGET_CHUNK_DURATION_SEC));
}

export function computeScriptProcessorBufferSize(sampleRate: number): 512 | 1024 {
  const safeRate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : PCM_INPUT_SAMPLE_RATE;
  return safeRate >= 24_000 ? 1024 : 512;
}

export function parsePcmSampleRate(mimeType?: string): number {
  if (typeof mimeType === 'string') {
    const match = mimeType.match(/rate=(\d+)/i);
    if (match) {
      const parsed = Number(match[1]);
      if (Number.isFinite(parsed) && parsed >= 8_000 && parsed <= 96_000) {
        return parsed;
      }
    }
  }
  return PCM_OUTPUT_SAMPLE_RATE;
}

function createAudioContext(preferredSampleRate: number): AudioContext {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  try {
    return new AudioCtx({ sampleRate: preferredSampleRate });
  } catch {
    return new AudioCtx();
  }
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const normalized = base64.replace(/-/g, '+').replace(/_/g, '/');
  const padded =
    normalized.length % 4 === 0
      ? normalized
      : normalized + '='.repeat(4 - (normalized.length % 4));
  const binary = globalThis.atob(padded);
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
  return globalThis.btoa(binary);
}

export function float32ToPcm16Base64(samples: Float32Array, sourceRate: number): {
  base64: string;
  rms: number;
} {
  let sampleCount = samples.length;
  const needsResample =
    Number.isFinite(sourceRate) &&
    sourceRate > 0 &&
    Math.abs(sourceRate - PCM_INPUT_SAMPLE_RATE) > 100;
  const ratio = needsResample ? sourceRate / PCM_INPUT_SAMPLE_RATE : 1;
  if (needsResample) {
    sampleCount = Math.max(1, Math.floor(samples.length / ratio));
  }

  const pcm = new Int16Array(sampleCount);
  let sumSq = 0;

  if (needsResample) {
    for (let i = 0; i < sampleCount; i++) {
      const idx = i * ratio;
      const low = Math.floor(idx);
      const high = Math.min(samples.length - 1, low + 1);
      const frac = idx - low;
      const interpolated = samples[low] * (1 - frac) + samples[high] * frac;
      const clamped = interpolated < -1 ? -1 : interpolated > 1 ? 1 : interpolated;
      sumSq += clamped * clamped;
      pcm[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    }
  } else {
    for (let i = 0; i < sampleCount; i++) {
      const raw = samples[i];
      const clamped = raw < -1 ? -1 : raw > 1 ? 1 : raw;
      sumSq += clamped * clamped;
      pcm[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    }
  }

  const rms = Math.sqrt(sumSq / Math.max(1, sampleCount));
  return {
    base64: uint8ArrayToBase64(new Uint8Array(pcm.buffer)),
    rms,
  };
}

const WORKLET_PROCESSOR_CODE = `
class ProLiveMicProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const requested = Number(options && options.processorOptions && options.processorOptions.targetFrames);
    const frameCount = Number.isFinite(requested) && requested >= 256 ? Math.round(requested) : 512;
    this._buffer = new Float32Array(frameCount);
    this._offset = 0;
  }
  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const channel = input[0];
    for (let i = 0; i < channel.length; i++) {
      this._buffer[this._offset++] = channel[i];
      if (this._offset >= this._buffer.length) {
        this.port.postMessage(this._buffer.slice());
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
  signal?: AbortSignal;
}): Promise<MicCaptureController> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone capture is not supported in this browser.');
  }
  if (options.signal?.aborted) {
    throw new DOMException('Microphone capture aborted.', 'AbortError');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  if (options.signal?.aborted) {
    stream.getTracks().forEach((track) => track.stop());
    throw new DOMException('Microphone capture aborted.', 'AbortError');
  }

  const ctx = createAudioContext(PCM_INPUT_SAMPLE_RATE);

  const releaseAllImmediately = async () => {
    stream.getTracks().forEach((track) => track.stop());
    await ctx.close().catch(() => {});
  };

  if (options.signal?.aborted) {
    await releaseAllImmediately();
    throw new DOMException('Microphone capture aborted.', 'AbortError');
  }

  if (ctx.state === 'suspended') {
    await ctx.resume();
  }

  if (options.signal?.aborted) {
    await releaseAllImmediately();
    throw new DOMException('Microphone capture aborted.', 'AbortError');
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

  const targetFrames = computeWorkletTargetFrames(ctx.sampleRate);

  try {
    if (ctx.audioWorklet) {
      const blob = new Blob([WORKLET_PROCESSOR_CODE], { type: 'application/javascript' });
      workletUrl = URL.createObjectURL(blob);
      await ctx.audioWorklet.addModule(workletUrl);
      URL.revokeObjectURL(workletUrl);
      workletUrl = null;

      if (options.signal?.aborted) {
        source.disconnect();
        silentGain.disconnect();
        await releaseAllImmediately();
        throw new DOMException('Microphone capture aborted.', 'AbortError');
      }

      workletNode = new AudioWorkletNode(ctx, 'pro-live-mic-processor', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 1,
        processorOptions: { targetFrames },
      });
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
  } catch (err) {
    if (workletUrl) {
      URL.revokeObjectURL(workletUrl);
      workletUrl = null;
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    try {
      const bufferSize = computeScriptProcessorBufferSize(ctx.sampleRate);
      scriptNode = ctx.createScriptProcessor(bufferSize, 1, 1);
      scriptNode.onaudioprocess = (event: AudioProcessingEvent) => {
        const channel = event.inputBuffer.getChannelData(0);
        handleSamples(channel);
      };
      source.connect(scriptNode);
      scriptNode.connect(silentGain);
    } catch (fallbackErr) {
      source.disconnect();
      silentGain.disconnect();
      await releaseAllImmediately();
      const error =
        fallbackErr instanceof Error ? fallbackErr : new Error('Could not initialize audio input.');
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
        workletNode = null;
      }
      if (scriptNode) {
        scriptNode.onaudioprocess = null;
        scriptNode.disconnect();
        scriptNode = null;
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
  private gainNode: GainNode | null = null;
  private nextStartTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private onSpeakingChange?: (speaking: boolean) => void;
  private onOutputLevelChange?: (level: number) => void;
  private volume = 1;
  private playbackEpoch = 0;
  private disposed = false;

  constructor(
    onSpeakingChange?: (speaking: boolean) => void,
    onOutputLevelChange?: (level: number) => void
  ) {
    this.onSpeakingChange = onSpeakingChange;
    this.onOutputLevelChange = onOutputLevelChange;
  }

  private ensureContext(): AudioContext {
    this.disposed = false;
    if (!this.ctx || this.ctx.state === 'closed') {
      const ctx = createAudioContext(PCM_OUTPUT_SAMPLE_RATE);
      const gain = ctx.createGain();
      gain.gain.value = this.volume;
      gain.connect(ctx.destination);
      ctx.onstatechange = () => {
        if (
          !this.disposed &&
          this.volume > 0 &&
          this.activeSources.size > 0 &&
          (ctx.state === 'suspended' || (ctx.state as string) === 'interrupted')
        ) {
          void ctx.resume().catch(() => {});
        }
      };
      this.ctx = ctx;
      this.gainNode = gain;
      this.nextStartTime = ctx.currentTime;
    }
    if (this.ctx.state === 'suspended' || (this.ctx.state as string) === 'interrupted') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /**
   * Call synchronously inside the user's click/tap handler before any await
   * so iOS Safari and Android Chrome unlock audio playback immediately.
   */
  prepare(): void {
    const ctx = this.ensureContext();
    try {
      if (ctx.state !== 'running') {
        void ctx.resume().catch(() => {});
      }
      const destination = this.gainNode || ctx.destination;
      const silentBuffer = ctx.createBuffer(1, 1, ctx.sampleRate || PCM_OUTPUT_SAMPLE_RATE);
      const silentSource = ctx.createBufferSource();
      silentSource.buffer = silentBuffer;
      silentSource.connect(destination);
      silentSource.onended = () => silentSource.disconnect();
      silentSource.start(0);
    } catch {
      // Ignore unlock edge cases on restricted environments
    }
  }

  getPlaybackEpoch(): number {
    return this.playbackEpoch;
  }

  syncEpoch(epoch: number): void {
    if (Number.isFinite(epoch)) {
      this.playbackEpoch = epoch;
    }
  }

  setMuted(muted: boolean): void {
    this.volume = muted ? 0 : 1;
    if (this.gainNode) {
      this.gainNode.gain.value = this.volume;
    }
    if (muted) {
      this.stopAll(false);
    } else if (this.ctx && this.ctx.state !== 'running') {
      void this.ctx.resume().catch(() => {});
    }
  }

  enqueuePcm16Base64(base64Pcm: string, chunkEpoch?: number, mimeType?: string): void {
    if (!base64Pcm || this.volume === 0) return;
    if (chunkEpoch !== undefined && chunkEpoch < this.playbackEpoch) {
      return;
    }

    const ctx = this.ensureContext();
    if (ctx.state !== 'running') {
      void ctx.resume().catch(() => {});
    }

    const bytes = base64ToUint8Array(base64Pcm);
    const sampleCount = Math.floor(bytes.byteLength / 2);
    if (sampleCount === 0) return;

    const int16 = new Int16Array(bytes.buffer, bytes.byteOffset, sampleCount);
    const float32 = new Float32Array(sampleCount);
    let sumSq = 0;
    for (let i = 0; i < sampleCount; i++) {
      const sample = int16[i] / 0x8000;
      float32[i] = sample;
      sumSq += sample * sample;
    }
    const rms = Math.min(1, Math.sqrt(sumSq / sampleCount) * 4.2);

    const sampleRate = parsePcmSampleRate(mimeType);
    const buffer = ctx.createBuffer(1, sampleCount, sampleRate);
    buffer.copyToChannel(float32, 0);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.gainNode || ctx.destination);

    const now = ctx.currentTime;
    if (this.nextStartTime < now + 0.015) {
      this.nextStartTime = now + 0.025;
    }

    const scheduledAt = this.nextStartTime;
    this.nextStartTime = scheduledAt + buffer.duration;

    this.activeSources.add(source);
    if (this.activeSources.size === 1) {
      this.onSpeakingChange?.(true);
    }
    this.onOutputLevelChange?.(rms);

    source.onended = () => {
      source.disconnect();
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.onSpeakingChange?.(false);
        this.onOutputLevelChange?.(0);
      }
    };

    try {
      source.start(scheduledAt);
    } catch {
      source.disconnect();
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.onSpeakingChange?.(false);
        this.onOutputLevelChange?.(0);
      }
    }
  }

  stopAll(advanceOrTarget: boolean | number = false): void {
    if (typeof advanceOrTarget === 'number' && Number.isFinite(advanceOrTarget)) {
      this.playbackEpoch = Math.max(this.playbackEpoch, advanceOrTarget);
    } else if (advanceOrTarget === true) {
      this.playbackEpoch += 1;
    }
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
    this.onOutputLevelChange?.(0);
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.stopAll(false);
    if (this.gainNode) {
      try {
        this.gainNode.disconnect();
      } catch {
        // ignore
      }
      this.gainNode = null;
    }
    if (this.ctx) {
      this.ctx.onstatechange = null;
      await this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
