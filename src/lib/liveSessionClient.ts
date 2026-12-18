import type { LiveConnectionState, VisualRectifyProgressStage } from '../types/liveTutor';

export const WS_READY_STATE_OPEN = 1;
export const MAX_RECONNECT_ATTEMPTS = 3;
export const PLANNED_ROTATION_RECONNECT_DELAY_MS = 200;

export function computeReconnectDelayMs(attemptIndex: number): number {
  const safeIndex = Math.max(0, Math.floor(attemptIndex));
  return Math.min(4_000, 800 * Math.pow(2, safeIndex));
}

export interface LiveSocketLike {
  readyState: number;
  onopen: ((ev?: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev?: unknown) => void) | null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export interface ServerLiveEvent {
  type?: string;
  model?: string;
  text?: string;
  finished?: boolean;
  data?: unknown;
  mimeType?: string;
  message?: string;
  reason?: string;
  nonRetryable?: boolean;
  recoverable?: boolean;
  snapshotPreviewUrl?: string;
  stage?: VisualRectifyProgressStage;
  prompt?: string;
  mode?: string;
  attachmentIds?: string[];
  attachmentsMeta?: Array<{ id: string; alt?: string }>;
  ids?: string[];
  count?: number;
  selectedText?: string;
  pageTitle?: string;
  sectionTitle?: string;
  nearbyContext?: string;
  usedScreenSnapshot?: boolean;
  visualExplanationsEnabled?: boolean;
  declaredVisualToolEnabled?: boolean;
  toolsDeclared?: boolean;
  reconnectRecommended?: boolean;
  handle?: string;
  resumable?: boolean;
  resumed?: boolean;
  resumptionFailed?: boolean;
  timeLeft?: string;
  epoch?: number;
}

export interface LiveSessionClientCallbacks {
  createWebSocket: (url: string) => LiveSocketLike;
  getWebSocketUrl: () => string;
  buildStartPayload: () => Record<string, unknown>;
  onBeforeOpen?: (options: { isReconnect: boolean; sessionSeq: number }) => Promise<void>;
  onConnectionStateChange: (state: LiveConnectionState) => void;
  onErrorMessageChange: (message: string | null) => void;
  onGoAwayNoticeChange: (notice: string | null) => void;
  onResumptionAvailableChange: (available: boolean) => void;
  onActiveModelChange?: (model: string) => void;
  onReady?: (event: ServerLiveEvent, sessionSeq: number) => void;
  onServerMessage?: (event: ServerLiveEvent, sessionSeq: number) => void;
  onBeforeReconnect?: (options: { isPlannedRotation: boolean }) => void;
  onSocketDisconnected?: (options: { willAutoReconnect: boolean; isError: boolean }) => void;
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (handle: ReturnType<typeof setTimeout>) => void;
}

export class LiveSessionClient {
  private ws: LiveSocketLike | null = null;
  private sessionSeq = 0;
  private isGeminiReady = false;
  private wasReadyInCurrentSocket = false;
  private manualStop = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingGoAwayReconnect = false;
  private plannedRotation = false;
  private nonRetryableError = false;
  private lastServerErrorMessage: string | null = null;
  private resumptionHandle: string | undefined;
  private isTutorSpeaking = false;

  private readonly callbacks: LiveSessionClientCallbacks;
  private readonly setTimerFn: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  private readonly clearTimerFn: (handle: ReturnType<typeof setTimeout>) => void;

  constructor(callbacks: LiveSessionClientCallbacks) {
    this.callbacks = callbacks;
    this.setTimerFn = callbacks.setTimer ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
    this.clearTimerFn = callbacks.clearTimer ?? ((handle) => globalThis.clearTimeout(handle));
  }

  getSessionSeq(): number {
    return this.sessionSeq;
  }

  getReconnectAttempts(): number {
    return this.reconnectAttempts;
  }

  getResumptionHandle(): string | undefined {
    return this.resumptionHandle;
  }

  clearResumptionHandle(): void {
    this.resumptionHandle = undefined;
    this.callbacks.onResumptionAvailableChange(false);
  }

  getIsGeminiReady(): boolean {
    return this.isGeminiReady;
  }

  setTutorSpeaking(speaking: boolean): void {
    this.isTutorSpeaking = speaking;
  }

  hasPendingReconnectTimer(): boolean {
    return this.reconnectTimer !== null;
  }

  clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      this.clearTimerFn(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  isSocketCurrentAndReady(sessionSeq?: number): boolean {
    if (sessionSeq !== undefined && sessionSeq !== this.sessionSeq) return false;
    return (
      !this.manualStop &&
      this.isGeminiReady &&
      this.ws !== null &&
      this.ws.readyState === WS_READY_STATE_OPEN
    );
  }

  sendJson(payload: Record<string, unknown>, requireReady = true): boolean {
    if (!this.ws || this.ws.readyState !== WS_READY_STATE_OPEN || this.manualStop) {
      return false;
    }
    if (requireReady && !this.isGeminiReady) {
      return false;
    }
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  private scheduleReconnect(delayMs: number, isPlannedRotation: boolean): void {
    if (this.manualStop) return;
    this.clearReconnectTimer();
    this.reconnectTimer = this.setTimerFn(() => {
      this.reconnectTimer = null;
      if (this.manualStop) return;
      this.callbacks.onBeforeReconnect?.({ isPlannedRotation });
      void this.start({ isReconnect: true });
    }, delayMs);
  }

  async start(options?: { isReconnect?: boolean }): Promise<void> {
    const isReconnect = Boolean(options?.isReconnect);
    const sessionSeq = ++this.sessionSeq;
    this.clearReconnectTimer();
    this.manualStop = false;
    this.isGeminiReady = false;
    this.wasReadyInCurrentSocket = false;
    this.pendingGoAwayReconnect = false;
    this.plannedRotation = false;
    this.nonRetryableError = false;
    this.lastServerErrorMessage = null;

    if (!isReconnect) {
      this.reconnectAttempts = 0;
      this.callbacks.onGoAwayNoticeChange(null);
    }

    this.callbacks.onErrorMessageChange(null);
    this.callbacks.onConnectionStateChange(isReconnect ? 'reconnecting' : 'connecting');

    if (this.ws) {
      const previousWs = this.ws;
      this.ws = null;
      previousWs.onopen = null;
      previousWs.onmessage = null;
      previousWs.onerror = null;
      previousWs.onclose = null;
      try {
        previousWs.close(1000, 'Restarting session');
      } catch {
        // ignore close failures
      }
    }

    if (this.callbacks.onBeforeOpen) {
      await this.callbacks.onBeforeOpen({ isReconnect, sessionSeq });
    }

    if (this.manualStop || this.sessionSeq !== sessionSeq) {
      return;
    }

    const ws = this.callbacks.createWebSocket(this.callbacks.getWebSocketUrl());
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws || this.sessionSeq !== sessionSeq || this.manualStop) {
        return;
      }
      // Do NOT reset reconnectAttempts here; only reset after Gemini emits "ready".
      const basePayload = this.callbacks.buildStartPayload();
      ws.send(
        JSON.stringify({
          ...basePayload,
          type: 'start',
          ...(this.resumptionHandle ? { resumptionHandle: this.resumptionHandle } : {}),
        })
      );
    };

    ws.onmessage = (event) => {
      if (this.ws !== ws || this.sessionSeq !== sessionSeq || typeof event.data !== 'string') {
        return;
      }

      let payload: ServerLiveEvent;
      try {
        payload = JSON.parse(event.data) as ServerLiveEvent;
      } catch {
        return;
      }

      switch (payload.type) {
        case 'connected':
          if (payload.model) {
            this.callbacks.onActiveModelChange?.(payload.model);
          }
          break;

        case 'ready':
          this.isGeminiReady = true;
          this.wasReadyInCurrentSocket = true;
          this.reconnectAttempts = 0;
          this.plannedRotation = false;
          this.nonRetryableError = false;
          this.lastServerErrorMessage = null;
          this.callbacks.onConnectionStateChange('connected');
          this.callbacks.onErrorMessageChange(null);
          this.callbacks.onGoAwayNoticeChange(null);
          this.callbacks.onReady?.(payload, sessionSeq);
          break;

        case 'session_resumption':
          if (
            payload.resumable !== false &&
            typeof payload.handle === 'string' &&
            payload.handle.trim()
          ) {
            this.resumptionHandle = payload.handle.trim();
            this.callbacks.onResumptionAvailableChange(true);
          } else {
            this.callbacks.onResumptionAvailableChange(Boolean(this.resumptionHandle));
          }
          break;

        case 'go_away':
          this.callbacks.onGoAwayNoticeChange('Refreshing live voice connection seamlessly...');
          if (payload.reason === 'scheduled_rotation') {
            this.plannedRotation = true;
            // Fallback timer in case close frame 1012 is delayed; ws.onclose clears/replaces cleanly.
            this.scheduleReconnect(PLANNED_ROTATION_RECONNECT_DELAY_MS + 300, true);
          } else if (this.resumptionHandle) {
            this.plannedRotation = true;
            if (!this.isTutorSpeaking) {
              this.pendingGoAwayReconnect = false;
              this.scheduleReconnect(PLANNED_ROTATION_RECONNECT_DELAY_MS, true);
            } else {
              this.pendingGoAwayReconnect = true;
            }
          }
          break;

        case 'turn_complete':
          this.callbacks.onServerMessage?.(payload, sessionSeq);
          if (this.pendingGoAwayReconnect && this.resumptionHandle && !this.manualStop) {
            this.pendingGoAwayReconnect = false;
            this.scheduleReconnect(PLANNED_ROTATION_RECONNECT_DELAY_MS, true);
          }
          break;

        case 'error':
          if (payload.recoverable) {
            this.callbacks.onServerMessage?.(payload, sessionSeq);
            break;
          }
          this.isGeminiReady = false;
          if (payload.resumptionFailed) {
            this.resumptionHandle = undefined;
            this.callbacks.onResumptionAvailableChange(false);
          }
          if (payload.nonRetryable) {
            this.nonRetryableError = true;
          }
          this.lastServerErrorMessage = payload.message || 'Live connection error.';
          this.callbacks.onServerMessage?.(payload, sessionSeq);
          if (
            this.nonRetryableError ||
            this.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS ||
            (!payload.resumptionFailed && this.wasReadyInCurrentSocket)
          ) {
            this.callbacks.onErrorMessageChange(this.lastServerErrorMessage);
            this.callbacks.onConnectionStateChange('error');
          }
          break;

        case 'closed':
          this.isGeminiReady = false;
          this.callbacks.onServerMessage?.(payload, sessionSeq);
          if (!this.manualStop && !this.plannedRotation && payload.reason !== 'upstream_closed') {
            this.callbacks.onConnectionStateChange('closed');
          }
          break;

        default:
          this.callbacks.onServerMessage?.(payload, sessionSeq);
          break;
      }
    };

    ws.onerror = () => {
      if (this.ws !== ws || this.sessionSeq !== sessionSeq) return;
      this.isGeminiReady = false;
      if (!this.lastServerErrorMessage) {
        this.lastServerErrorMessage = 'Could not maintain Live Tutor WebSocket connection.';
      }
    };

    ws.onclose = (closeEvent) => {
      if (this.ws !== ws || this.sessionSeq !== sessionSeq) return;
      this.ws = null;
      this.isGeminiReady = false;

      if (this.manualStop) {
        this.callbacks.onSocketDisconnected?.({ willAutoReconnect: false, isError: false });
        return;
      }

      const isPlannedRotation =
        (closeEvent?.code === 1012 || this.plannedRotation) && this.wasReadyInCurrentSocket;

      if (isPlannedRotation) {
        this.plannedRotation = false;
        this.pendingGoAwayReconnect = false;
        this.callbacks.onErrorMessageChange(null);
        this.callbacks.onGoAwayNoticeChange('Refreshing live voice connection seamlessly...');
        this.callbacks.onConnectionStateChange('reconnecting');
        this.callbacks.onSocketDisconnected?.({ willAutoReconnect: true, isError: false });
        this.scheduleReconnect(PLANNED_ROTATION_RECONNECT_DELAY_MS, true);
        return;
      }

      const canRetryUnexpected =
        !this.nonRetryableError &&
        closeEvent?.code !== 1000 &&
        this.reconnectAttempts < MAX_RECONNECT_ATTEMPTS;

      if (canRetryUnexpected) {
        const delayMs = computeReconnectDelayMs(this.reconnectAttempts);
        this.reconnectAttempts += 1;
        this.callbacks.onErrorMessageChange(null);
        this.callbacks.onConnectionStateChange('reconnecting');
        this.callbacks.onSocketDisconnected?.({ willAutoReconnect: true, isError: false });
        this.scheduleReconnect(delayMs, false);
        return;
      }

      this.clearReconnectTimer();
      const isErrorClose = this.nonRetryableError || closeEvent?.code !== 1000;
      this.callbacks.onSocketDisconnected?.({ willAutoReconnect: false, isError: isErrorClose });
      if (isErrorClose) {
        this.callbacks.onErrorMessageChange(
          this.lastServerErrorMessage || 'Could not maintain Live Tutor WebSocket connection.'
        );
        this.callbacks.onConnectionStateChange('error');
      } else {
        this.callbacks.onConnectionStateChange('closed');
      }
    };
  }

  stop(options?: { sendStopFrame?: boolean; updateState?: boolean }): void {
    this.sessionSeq += 1;
    this.manualStop = true;
    this.isGeminiReady = false;
    this.wasReadyInCurrentSocket = false;
    this.pendingGoAwayReconnect = false;
    this.plannedRotation = false;
    this.nonRetryableError = false;
    this.reconnectAttempts = 0;
    this.resumptionHandle = undefined;
    this.clearReconnectTimer();

    if (options?.updateState !== false) {
      this.callbacks.onResumptionAvailableChange(false);
      this.callbacks.onGoAwayNoticeChange(null);
      this.callbacks.onConnectionStateChange('closed');
    }

    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        if (options?.sendStopFrame !== false && ws.readyState === WS_READY_STATE_OPEN) {
          ws.send(JSON.stringify({ type: 'stop' }));
        }
        ws.close(1000, 'Ended by user');
      } catch {
        // ignore close failures
      }
    }
  }
}
