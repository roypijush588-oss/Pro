import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LivePcmPlayer, startMicPcmCapture, type MicCaptureController } from '../lib/liveAudio';
import { retrieveRelevantMemories } from '../services/memoryService';
import { useStore } from '../store/useStore';
import type {
  LiveConnectionState,
  LiveTranscriptMessage,
  QuickDoubtContext,
  ScreenSnapshotPayload,
  TutorLiveActivityState,
  VisualRectifyResult,
} from '../types/liveTutor';

export interface LiveStartConfig {
  voiceName?: string;
  quickDoubt?: QuickDoubtContext | null;
  screenMeta?: Pick<
    ScreenSnapshotPayload,
    'pageRoute' | 'pageTitle' | 'visibleHeading' | 'visibleTextSummary'
  > | null;
  enableMic?: boolean;
}

interface ServerLiveEvent {
  type?: string;
  model?: string;
  text?: string;
  finished?: boolean;
  data?: unknown;
  mimeType?: string;
  message?: string;
  snapshotPreviewUrl?: string;
  handle?: string;
  resumable?: boolean;
  resumed?: boolean;
  resumptionFailed?: boolean;
  timeLeft?: string;
  epoch?: number;
}

function buildWsUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/api/live-tutor`;
}

export function useGeminiLive() {
  const aiLanguage = useStore((s) => s.aiLanguage);
  const liveTutorSettings = useStore((s) => s.liveTutorSettings);
  const memories = useStore((s) => s.memories);
  const addLiveTranscriptMessage = useStore((s) => s.addLiveTranscriptMessage);
  const updateLiveTranscriptMessage = useStore((s) => s.updateLiveTranscriptMessage);
  const touchMemoriesUsed = useStore((s) => s.touchMemoriesUsed);

  const [connectionState, setConnectionState] = useState<LiveConnectionState>('idle');
  const [isMicActive, setIsMicActive] = useState(false);
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [isTutorSpeaking, setIsTutorSpeaking] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [outputLevel, setOutputLevel] = useState(0);
  const [micPermissionDenied, setMicPermissionDenied] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeModel, setActiveModel] = useState<string | null>(null);
  const [resumptionAvailable, setResumptionAvailable] = useState(false);
  const [goAwayNotice, setGoAwayNotice] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const micRef = useRef<MicCaptureController | null>(null);
  const micStartPromiseRef = useRef<Promise<void> | null>(null);
  const micStartAbortRef = useRef<AbortController | null>(null);
  const playerRef = useRef<LivePcmPlayer | null>(null);

  const sessionSeqRef = useRef(0);
  const isGeminiReadyRef = useRef(false);
  const manualStopRef = useRef(false);
  const reconnectAttemptsRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const pendingGoAwayReconnectRef = useRef(false);
  const lastConfigRef = useRef<LiveStartConfig | null>(null);
  const resumptionHandleRef = useRef<string | undefined>(undefined);

  const isMicMutedRef = useRef(isMicMuted);
  isMicMutedRef.current = isMicMuted;
  const isSpeakerMutedRef = useRef(isSpeakerMuted);
  isSpeakerMutedRef.current = isSpeakerMuted;
  const isTutorSpeakingRef = useRef(isTutorSpeaking);
  isTutorSpeakingRef.current = isTutorSpeaking;

  const activeInputMsgIdRef = useRef<string | null>(null);
  const activeInputTextRef = useRef('');
  const activeOutputMsgIdRef = useRef<string | null>(null);
  const activeOutputTextRef = useRef('');

  const ensurePlayerReadySync = useCallback((): LivePcmPlayer => {
    if (!playerRef.current) {
      playerRef.current = new LivePcmPlayer(
        (speaking) => {
          setIsTutorSpeaking(speaking);
          if (speaking) {
            setIsThinking(false);
          }
        },
        (level) => {
          setOutputLevel(level);
        }
      );
    }
    playerRef.current.setMuted(isSpeakerMutedRef.current);
    playerRef.current.prepare();
    return playerRef.current;
  }, []);

  const prepareAudioPlayback = useCallback(() => {
    ensurePlayerReadySync();
  }, [ensurePlayerReadySync]);

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const finalizeStreamingTranscripts = useCallback(() => {
    if (activeInputMsgIdRef.current) {
      updateLiveTranscriptMessage(activeInputMsgIdRef.current, { isPartial: false });
      activeInputMsgIdRef.current = null;
      activeInputTextRef.current = '';
    }
    if (activeOutputMsgIdRef.current) {
      updateLiveTranscriptMessage(activeOutputMsgIdRef.current, { isPartial: false });
      activeOutputMsgIdRef.current = null;
      activeOutputTextRef.current = '';
    }
  }, [updateLiveTranscriptMessage]);

  const stopMicCaptureOnly = useCallback(async () => {
    if (micStartAbortRef.current) {
      micStartAbortRef.current.abort();
      micStartAbortRef.current = null;
    }
    micStartPromiseRef.current = null;
    if (micRef.current) {
      const activeMic = micRef.current;
      micRef.current = null;
      await activeMic.stop().catch(() => {});
    }
    setIsMicActive(false);
    setMicLevel(0);
  }, []);

  const stopAudioHardware = useCallback(
    async (options?: { preservePlayerContext?: boolean }) => {
      await stopMicCaptureOnly();

      if (playerRef.current) {
        if (options?.preservePlayerContext) {
          playerRef.current.stopAll(false);
        } else {
          const activePlayer = playerRef.current;
          playerRef.current = null;
          await activePlayer.dispose().catch(() => {});
        }
      }
      setIsTutorSpeaking(false);
      setOutputLevel(0);
      setIsThinking(false);
    },
    [stopMicCaptureOnly]
  );

  const endSession = useCallback(async () => {
    sessionSeqRef.current += 1;
    manualStopRef.current = true;
    isGeminiReadyRef.current = false;
    pendingGoAwayReconnectRef.current = false;
    reconnectAttemptsRef.current = 0;
    resumptionHandleRef.current = undefined;
    setResumptionAvailable(false);
    setGoAwayNotice(null);
    clearReconnectTimer();

    if (wsRef.current) {
      const ws = wsRef.current;
      wsRef.current = null;
      try {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'stop' }));
        }
        ws.close(1000, 'Ended by user');
      } catch {
        // ignore close failures
      }
    }

    await stopAudioHardware({ preservePlayerContext: false });
    finalizeStreamingTranscripts();
    setConnectionState('closed');
  }, [clearReconnectTimer, finalizeStreamingTranscripts, stopAudioHardware]);

  const appendOrUpdateTranscript = useCallback(
    (role: 'user' | 'model', deltaText: string, finished: boolean) => {
      const cleanDelta = deltaText;
      if (!cleanDelta.trim()) {
        if (finished) {
          if (role === 'user' && activeInputMsgIdRef.current) {
            updateLiveTranscriptMessage(activeInputMsgIdRef.current, { isPartial: false });
            activeInputMsgIdRef.current = null;
            activeInputTextRef.current = '';
            setIsThinking(true);
          } else if (role === 'model' && activeOutputMsgIdRef.current) {
            updateLiveTranscriptMessage(activeOutputMsgIdRef.current, { isPartial: false });
            activeOutputMsgIdRef.current = null;
            activeOutputTextRef.current = '';
          }
        }
        return;
      }

      if (role === 'user') {
        if (!activeInputMsgIdRef.current) {
          const id = `live-in-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          activeInputMsgIdRef.current = id;
          activeInputTextRef.current = cleanDelta.trimStart();
          const msg: LiveTranscriptMessage = {
            id,
            role: 'user',
            text: activeInputTextRef.current,
            timestamp: Date.now(),
            source: 'voice',
            isPartial: !finished,
          };
          addLiveTranscriptMessage(msg);
        } else {
          activeInputTextRef.current += cleanDelta;
          updateLiveTranscriptMessage(activeInputMsgIdRef.current, {
            text: activeInputTextRef.current,
            isPartial: !finished,
          });
        }
        if (finished) {
          activeInputMsgIdRef.current = null;
          activeInputTextRef.current = '';
          setIsThinking(true);
        }
      } else {
        setIsThinking(false);
        if (!activeOutputMsgIdRef.current) {
          const id = `live-out-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          activeOutputMsgIdRef.current = id;
          activeOutputTextRef.current = cleanDelta.trimStart();
          const msg: LiveTranscriptMessage = {
            id,
            role: 'model',
            text: activeOutputTextRef.current,
            timestamp: Date.now(),
            source: 'voice',
            isPartial: !finished,
          };
          addLiveTranscriptMessage(msg);
        } else {
          activeOutputTextRef.current += cleanDelta;
          updateLiveTranscriptMessage(activeOutputMsgIdRef.current, {
            text: activeOutputTextRef.current,
            isPartial: !finished,
          });
        }
        if (finished) {
          activeOutputMsgIdRef.current = null;
          activeOutputTextRef.current = '';
        }
      }
    },
    [addLiveTranscriptMessage, updateLiveTranscriptMessage]
  );

  const startMicAfterReady = useCallback(
    (ws: WebSocket, sessionSeq: number, enableMic: boolean) => {
      if (!enableMic) return;
      if (micRef.current || micStartPromiseRef.current) {
        return;
      }

      const abortController = new AbortController();
      micStartAbortRef.current = abortController;

      const micPromise = (async () => {
        try {
          const mic = await startMicPcmCapture({
            signal: abortController.signal,
            onAudioChunk: (base64Pcm, rms) => {
              setMicLevel(Math.min(1, rms * 6));
              if (
                wsRef.current === ws &&
                sessionSeqRef.current === sessionSeq &&
                isGeminiReadyRef.current &&
                ws.readyState === WebSocket.OPEN
              ) {
                ws.send(JSON.stringify({ type: 'audio', data: base64Pcm }));
              }
            },
            onError: () => {
              if (sessionSeqRef.current === sessionSeq) {
                setMicPermissionDenied(true);
                setIsMicActive(false);
              }
            },
          });

          if (
            manualStopRef.current ||
            wsRef.current !== ws ||
            sessionSeqRef.current !== sessionSeq ||
            !isGeminiReadyRef.current ||
            abortController.signal.aborted
          ) {
            await mic.stop();
            return;
          }

          mic.setMuted(isMicMutedRef.current);
          micRef.current = mic;
          setIsMicActive(true);
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            return;
          }
          if (sessionSeqRef.current === sessionSeq) {
            setMicPermissionDenied(true);
            setIsMicActive(false);
          }
        } finally {
          if (micStartPromiseRef.current === micPromise) {
            micStartPromiseRef.current = null;
          }
          if (micStartAbortRef.current === abortController) {
            micStartAbortRef.current = null;
          }
        }
      })();

      micStartPromiseRef.current = micPromise;
    },
    []
  );

  const startSession = useCallback(
    async (
      config: LiveStartConfig = {},
      internalOpts?: { isReconnect?: boolean }
    ) => {
      if (!liveTutorSettings.liveVoice) {
        setErrorMessage('Live Voice is turned off in PRO Live Tutor Settings.');
        setConnectionState('error');
        return;
      }

      // Synchronously unlock playback BEFORE any await (essential on Android Chrome / iOS Safari).
      const player = ensurePlayerReadySync();
      player.stopAll(false);

      const sessionSeq = ++sessionSeqRef.current;
      clearReconnectTimer();
      manualStopRef.current = false;
      isGeminiReadyRef.current = false;
      pendingGoAwayReconnectRef.current = false;

      if (!internalOpts?.isReconnect) {
        reconnectAttemptsRef.current = 0;
        setGoAwayNotice(null);
      }
      lastConfigRef.current = config;
      setErrorMessage(null);
      setMicPermissionDenied(false);
      setConnectionState(internalOpts?.isReconnect ? 'reconnecting' : 'connecting');

      if (wsRef.current) {
        const previousWs = wsRef.current;
        wsRef.current = null;
        try {
          previousWs.close(1000, 'Restarting session');
        } catch {
          // ignore
        }
      }

      // Preserve the unlocked playback context across seamless reconnect/restart while resetting mic capture cleanly.
      await stopAudioHardware({ preservePlayerContext: true });
      finalizeStreamingTranscripts();

      if (manualStopRef.current || sessionSeqRef.current !== sessionSeq) {
        return;
      }

      const ws = new WebSocket(buildWsUrl());
      wsRef.current = ws;

      const relevantMemories = liveTutorSettings.persistentMemory
        ? retrieveRelevantMemories(memories, {
            queryText: `${config.quickDoubt?.selectedText ?? ''} ${config.screenMeta?.visibleTextSummary ?? ''}`,
            subject: config.quickDoubt?.subjectHint,
            topic: config.quickDoubt?.sectionTitle || config.screenMeta?.visibleHeading,
            limit: 5,
          })
        : [];

      if (relevantMemories.length > 0) {
        touchMemoriesUsed(relevantMemories.map((m) => m.id));
      }

      ws.onopen = () => {
        if (wsRef.current !== ws || sessionSeqRef.current !== sessionSeq || manualStopRef.current) {
          return;
        }
        reconnectAttemptsRef.current = 0;

        // Send "start" and WAIT for server "ready" (setupComplete) before opening mic capture.
        ws.send(
          JSON.stringify({
            type: 'start',
            voiceName: config.voiceName || 'Zephyr',
            language: aiLanguage !== 'Auto' ? aiLanguage : undefined,
            resumptionHandle: resumptionHandleRef.current,
            screenAwarenessEnabled: liveTutorSettings.screenAwareness,
            visualExplanationsEnabled: liveTutorSettings.visualExplanations,
            quickDoubt: config.quickDoubt
              ? {
                  selectedText: config.quickDoubt.selectedText,
                  pageTitle: config.quickDoubt.pageTitle,
                  pageRoute: config.quickDoubt.pageRoute,
                  sectionTitle: config.quickDoubt.sectionTitle,
                  nearbyContext: config.quickDoubt.nearbyContext,
                  subjectHint: config.quickDoubt.subjectHint,
                }
              : undefined,
            screenMeta: config.screenMeta ?? undefined,
            memories: relevantMemories.map((m) => ({
              type: m.type,
              subject: m.subject,
              topic: m.topic,
              fact: m.fact,
            })),
          })
        );
      };

      ws.onmessage = (event) => {
        if (wsRef.current !== ws || sessionSeqRef.current !== sessionSeq || typeof event.data !== 'string') {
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
            if (payload.model) setActiveModel(payload.model);
            break;

          case 'ready':
            isGeminiReadyRef.current = true;
            if (typeof payload.epoch === 'number') {
              playerRef.current?.syncEpoch(payload.epoch);
            } else {
              playerRef.current?.syncEpoch(0);
            }
            setConnectionState('connected');
            setErrorMessage(null);
            setGoAwayNotice(null);
            // ONLY now start microphone capture after Gemini Live setupComplete!
            startMicAfterReady(ws, sessionSeq, config.enableMic !== false);
            break;

          case 'session_resumption':
            if (payload.resumable && typeof payload.handle === 'string' && payload.handle) {
              resumptionHandleRef.current = payload.handle;
              setResumptionAvailable(true);
            } else {
              setResumptionAvailable(Boolean(resumptionHandleRef.current));
            }
            break;

          case 'go_away': {
            setGoAwayNotice('Refreshing live voice connection seamlessly...');
            if (resumptionHandleRef.current) {
              if (!isTutorSpeakingRef.current) {
                pendingGoAwayReconnectRef.current = false;
                clearReconnectTimer();
                reconnectTimerRef.current = window.setTimeout(() => {
                  if (!manualStopRef.current && lastConfigRef.current) {
                    void startSession(lastConfigRef.current, { isReconnect: true });
                  }
                }, 250);
              } else {
                pendingGoAwayReconnectRef.current = true;
              }
            }
            break;
          }

          case 'audio':
            if (typeof payload.data === 'string') {
              ensurePlayerReadySync().enqueuePcm16Base64(
                payload.data,
                payload.epoch,
                payload.mimeType
              );
            }
            break;

          case 'interrupted':
            playerRef.current?.stopAll(
              typeof payload.epoch === 'number' ? payload.epoch : true
            );
            setIsThinking(false);
            finalizeStreamingTranscripts();
            break;

          case 'input_transcript':
            if (typeof payload.text === 'string') {
              appendOrUpdateTranscript('user', payload.text, Boolean(payload.finished));
            }
            break;

          case 'output_transcript':
            if (typeof payload.text === 'string') {
              appendOrUpdateTranscript('model', payload.text, Boolean(payload.finished));
            }
            break;

          case 'turn_complete':
            setIsThinking(false);
            finalizeStreamingTranscripts();
            if (pendingGoAwayReconnectRef.current && resumptionHandleRef.current && !manualStopRef.current) {
              pendingGoAwayReconnectRef.current = false;
              clearReconnectTimer();
              reconnectTimerRef.current = window.setTimeout(() => {
                if (!manualStopRef.current && lastConfigRef.current) {
                  void startSession(lastConfigRef.current, { isReconnect: true });
                }
              }, 200);
            }
            break;

          case 'visual_rectify':
            if (payload.data && typeof payload.data === 'object') {
              const rectify = payload.data as VisualRectifyResult;
              addLiveTranscriptMessage({
                id: `live-vis-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                role: 'model',
                text: rectify.summary || rectify.title,
                timestamp: Date.now(),
                source: 'voice',
                visualRectify: rectify,
                snapshotPreviewUrl: payload.snapshotPreviewUrl,
              });
            }
            break;

          case 'error':
            isGeminiReadyRef.current = false;
            if (payload.resumptionFailed) {
              resumptionHandleRef.current = undefined;
              setResumptionAvailable(false);
            }
            setIsThinking(false);
            setErrorMessage(payload.message || 'Live connection error.');
            setConnectionState('error');
            break;

          case 'closed':
            isGeminiReadyRef.current = false;
            setIsThinking(false);
            finalizeStreamingTranscripts();
            if (!manualStopRef.current) {
              setConnectionState('closed');
            }
            break;
        }
      };

      ws.onerror = () => {
        if (wsRef.current !== ws || sessionSeqRef.current !== sessionSeq) return;
        isGeminiReadyRef.current = false;
        setErrorMessage('Could not maintain Live Tutor WebSocket connection.');
        setConnectionState('error');
      };

      ws.onclose = (closeEvent) => {
        if (wsRef.current !== ws || sessionSeqRef.current !== sessionSeq) return;
        wsRef.current = null;
        isGeminiReadyRef.current = false;
        const canAutoReconnect =
          !manualStopRef.current &&
          closeEvent.code !== 1000 &&
          reconnectAttemptsRef.current < 2;

        void stopAudioHardware({ preservePlayerContext: canAutoReconnect });
        finalizeStreamingTranscripts();

        if (canAutoReconnect) {
          reconnectAttemptsRef.current += 1;
          setConnectionState('reconnecting');
          clearReconnectTimer();
          reconnectTimerRef.current = window.setTimeout(() => {
            if (!manualStopRef.current && lastConfigRef.current) {
              void startSession(lastConfigRef.current, { isReconnect: true });
            }
          }, 950);
          return;
        }

        if (!manualStopRef.current) {
          setConnectionState((prev) => (prev === 'error' ? 'error' : 'closed'));
        }
      };
    },
    [
      aiLanguage,
      addLiveTranscriptMessage,
      appendOrUpdateTranscript,
      clearReconnectTimer,
      ensurePlayerReadySync,
      finalizeStreamingTranscripts,
      liveTutorSettings.liveVoice,
      liveTutorSettings.persistentMemory,
      liveTutorSettings.screenAwareness,
      liveTutorSettings.visualExplanations,
      memories,
      startMicAfterReady,
      stopAudioHardware,
      touchMemoriesUsed,
    ]
  );

  const toggleMicMute = useCallback(() => {
    setIsMicMuted((prev) => {
      const next = !prev;
      isMicMutedRef.current = next;
      micRef.current?.setMuted(next);
      if (next) {
        setMicLevel(0);
      }
      if (
        next &&
        isGeminiReadyRef.current &&
        wsRef.current?.readyState === WebSocket.OPEN
      ) {
        wsRef.current.send(JSON.stringify({ type: 'audio_end' }));
      }
      return next;
    });
  }, []);

  const toggleSpeakerMute = useCallback(() => {
    setIsSpeakerMuted((prev) => {
      const next = !prev;
      isSpeakerMutedRef.current = next;
      const player = ensurePlayerReadySync();
      player.setMuted(next);
      if (next) {
        setIsTutorSpeaking(false);
        setOutputLevel(0);
      } else {
        player.prepare();
      }
      return next;
    });
  }, [ensurePlayerReadySync]);

  const sendTextMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return false;
      if (!isGeminiReadyRef.current || wsRef.current?.readyState !== WebSocket.OPEN) {
        return false;
      }

      setIsThinking(true);
      addLiveTranscriptMessage({
        id: `live-txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: trimmed,
        timestamp: Date.now(),
        source: 'text',
      });

      wsRef.current.send(JSON.stringify({ type: 'text', text: trimmed }));
      return true;
    },
    [addLiveTranscriptMessage]
  );

  const sendVideoFrame = useCallback((snapshot: ScreenSnapshotPayload) => {
    if (!isGeminiReadyRef.current || wsRef.current?.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(
      JSON.stringify({
        type: 'video',
        data: snapshot.base64Jpeg,
        mimeType: 'image/jpeg',
        screenMeta: {
          pageRoute: snapshot.pageRoute,
          pageTitle: snapshot.pageTitle,
          visibleHeading: snapshot.visibleHeading,
          visibleTextSummary: snapshot.visibleTextSummary,
        },
      })
    );
  }, []);

  const sendContextUpdate = useCallback(
    (update: {
      screenAwarenessEnabled?: boolean;
      visualExplanationsEnabled?: boolean;
      quickDoubt?: QuickDoubtContext | null;
      screenMeta?: Pick<
        ScreenSnapshotPayload,
        'pageRoute' | 'pageTitle' | 'visibleHeading' | 'visibleTextSummary'
      >;
    }) => {
      if (!isGeminiReadyRef.current || wsRef.current?.readyState !== WebSocket.OPEN) return;
      const relevantMemories = liveTutorSettings.persistentMemory
        ? retrieveRelevantMemories(memories, {
            queryText: `${update.quickDoubt?.selectedText ?? ''} ${update.screenMeta?.visibleTextSummary ?? ''}`,
            subject: update.quickDoubt?.subjectHint,
            topic: update.quickDoubt?.sectionTitle || update.screenMeta?.visibleHeading,
            limit: 5,
          })
        : [];

      wsRef.current.send(
        JSON.stringify({
          type: 'context_update',
          screenAwarenessEnabled: update.screenAwarenessEnabled,
          visualExplanationsEnabled: update.visualExplanationsEnabled,
          quickDoubt: update.quickDoubt
            ? {
                selectedText: update.quickDoubt.selectedText,
                pageTitle: update.quickDoubt.pageTitle,
                pageRoute: update.quickDoubt.pageRoute,
                sectionTitle: update.quickDoubt.sectionTitle,
                nearbyContext: update.quickDoubt.nearbyContext,
                subjectHint: update.quickDoubt.subjectHint,
              }
            : undefined,
          screenMeta: update.screenMeta,
          memories: relevantMemories.map((m) => ({
            type: m.type,
            subject: m.subject,
            topic: m.topic,
            fact: m.fact,
          })),
        })
      );
    },
    [liveTutorSettings.persistentMemory, memories]
  );

  useEffect(() => {
    return () => {
      manualStopRef.current = true;
      sessionSeqRef.current += 1;
      clearReconnectTimer();
      if (wsRef.current) {
        try {
          wsRef.current.close(1000, 'Unmounted');
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
      void stopAudioHardware({ preservePlayerContext: false });
    };
  }, [clearReconnectTimer, stopAudioHardware]);

  const tutorActivityState: TutorLiveActivityState = useMemo(() => {
    if (connectionState === 'error') return 'error';
    if (connectionState === 'reconnecting') return 'reconnecting';
    if (connectionState === 'connecting') return 'connecting';
    if (connectionState === 'closed') return 'closed';
    if (connectionState === 'idle') return 'idle';
    if (isTutorSpeaking) return 'speaking';
    if (isThinking) return 'thinking';
    if (isMicMuted || !isMicActive) return 'muted';
    return 'listening';
  }, [connectionState, isMicActive, isMicMuted, isThinking, isTutorSpeaking]);

  return {
    connectionState,
    tutorActivityState,
    isConnected: connectionState === 'connected',
    isConnecting: connectionState === 'connecting' || connectionState === 'reconnecting',
    isMicActive,
    isMicMuted,
    isSpeakerMuted,
    isTutorSpeaking,
    isThinking,
    micLevel,
    outputLevel,
    micPermissionDenied,
    errorMessage,
    activeModel,
    resumptionAvailable,
    goAwayNotice,
    prepareAudioPlayback,
    startSession,
    endSession,
    toggleMicMute,
    toggleSpeakerMute,
    sendTextMessage,
    sendVideoFrame,
    sendContextUpdate,
  };
}
