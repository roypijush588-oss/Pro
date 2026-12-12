import { useCallback, useEffect, useRef, useState } from 'react';
import { LivePcmPlayer, startMicPcmCapture, type MicCaptureController } from '../lib/liveAudio';
import { retrieveRelevantMemories } from '../services/memoryService';
import { useStore } from '../store/useStore';
import type {
  LiveConnectionState,
  LiveTranscriptMessage,
  QuickDoubtContext,
  ScreenSnapshotPayload,
  VisualRectifyResult,
} from '../types/liveTutor';

interface LiveStartConfig {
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
  message?: string;
  snapshotPreviewUrl?: string;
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
  const [micLevel, setMicLevel] = useState(0);
  const [micPermissionDenied, setMicPermissionDenied] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeModel, setActiveModel] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const micRef = useRef<MicCaptureController | null>(null);
  const playerRef = useRef<LivePcmPlayer | null>(null);
  const manualStopRef = useRef(false);
  const reconnectAttemptsRef = useRef(0);
  const lastConfigRef = useRef<LiveStartConfig | null>(null);

  const activeInputMsgIdRef = useRef<string | null>(null);
  const activeInputTextRef = useRef('');
  const activeOutputMsgIdRef = useRef<string | null>(null);
  const activeOutputTextRef = useRef('');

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

  const stopAudioHardware = useCallback(async () => {
    if (micRef.current) {
      await micRef.current.stop().catch(() => {});
      micRef.current = null;
    }
    setIsMicActive(false);
    setMicLevel(0);

    if (playerRef.current) {
      await playerRef.current.dispose().catch(() => {});
      playerRef.current = null;
    }
    setIsTutorSpeaking(false);
  }, []);

  const endSession = useCallback(async () => {
    manualStopRef.current = true;
    reconnectAttemptsRef.current = 0;

    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'stop' }));
        }
        wsRef.current.close(1000, 'Ended by user');
      } catch {
        // ignore close failures
      }
      wsRef.current = null;
    }

    await stopAudioHardware();
    finalizeStreamingTranscripts();
    setConnectionState('closed');
  }, [finalizeStreamingTranscripts, stopAudioHardware]);

  const appendOrUpdateTranscript = useCallback(
    (role: 'user' | 'model', deltaText: string, finished: boolean) => {
      const cleanDelta = deltaText;
      if (!cleanDelta.trim()) {
        if (finished) {
          if (role === 'user' && activeInputMsgIdRef.current) {
            updateLiveTranscriptMessage(activeInputMsgIdRef.current, { isPartial: false });
            activeInputMsgIdRef.current = null;
            activeInputTextRef.current = '';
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
        }
      } else {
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

  const startSession = useCallback(
    async (config: LiveStartConfig = {}) => {
      if (!liveTutorSettings.liveVoice) {
        setErrorMessage('Live Voice is turned off in PRO Live Tutor Settings.');
        setConnectionState('error');
        return;
      }

      if (wsRef.current) {
        try {
          wsRef.current.close(1000, 'Restarting session');
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
      await stopAudioHardware();
      finalizeStreamingTranscripts();

      manualStopRef.current = false;
      lastConfigRef.current = config;
      setErrorMessage(null);
      setMicPermissionDenied(false);
      setConnectionState(reconnectAttemptsRef.current > 0 ? 'reconnecting' : 'connecting');

      const player = new LivePcmPlayer((speaking) => {
        setIsTutorSpeaking(speaking);
      });
      player.setMuted(isSpeakerMuted);
      playerRef.current = player;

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

      ws.onopen = async () => {
        if (wsRef.current !== ws) return;
        reconnectAttemptsRef.current = 0;

        ws.send(
          JSON.stringify({
            type: 'start',
            voiceName: config.voiceName || 'Zephyr',
            language: aiLanguage !== 'Auto' ? aiLanguage : undefined,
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

        if (config.enableMic !== false) {
          try {
            const mic = await startMicPcmCapture({
              onAudioChunk: (base64Pcm, rms) => {
                setMicLevel(Math.min(1, rms * 6));
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify({ type: 'audio', data: base64Pcm }));
                }
              },
              onError: () => {
                setMicPermissionDenied(true);
                setIsMicActive(false);
              },
            });
            if (manualStopRef.current || wsRef.current !== ws) {
              await mic.stop();
              return;
            }
            mic.setMuted(isMicMuted);
            micRef.current = mic;
            setIsMicActive(true);
          } catch {
            setMicPermissionDenied(true);
            setIsMicActive(false);
          }
        }
      };

      ws.onmessage = (event) => {
        if (wsRef.current !== ws || typeof event.data !== 'string') return;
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
            setConnectionState('connected');
            setErrorMessage(null);
            break;

          case 'audio':
            if (typeof payload.data === 'string' && playerRef.current) {
              playerRef.current.enqueuePcm16Base64(payload.data);
            }
            break;

          case 'interrupted':
            playerRef.current?.stopAll();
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
            finalizeStreamingTranscripts();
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
            setErrorMessage(payload.message || 'Live connection error.');
            setConnectionState('error');
            break;

          case 'closed':
            finalizeStreamingTranscripts();
            if (!manualStopRef.current) {
              setConnectionState('closed');
            }
            break;
        }
      };

      ws.onerror = () => {
        if (wsRef.current !== ws) return;
        setErrorMessage('Could not maintain Live Tutor WebSocket connection.');
        setConnectionState('error');
      };

      ws.onclose = (closeEvent) => {
        if (wsRef.current !== ws) return;
        wsRef.current = null;
        void stopAudioHardware();
        finalizeStreamingTranscripts();

        if (!manualStopRef.current && closeEvent.code !== 1000 && reconnectAttemptsRef.current < 1) {
          reconnectAttemptsRef.current += 1;
          setConnectionState('reconnecting');
          window.setTimeout(() => {
            if (!manualStopRef.current && lastConfigRef.current) {
              void startSession(lastConfigRef.current);
            }
          }, 1200);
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
      finalizeStreamingTranscripts,
      isMicMuted,
      isSpeakerMuted,
      liveTutorSettings.liveVoice,
      liveTutorSettings.persistentMemory,
      liveTutorSettings.screenAwareness,
      liveTutorSettings.visualExplanations,
      memories,
      stopAudioHardware,
      touchMemoriesUsed,
    ]
  );

  const toggleMicMute = useCallback(() => {
    setIsMicMuted((prev) => {
      const next = !prev;
      micRef.current?.setMuted(next);
      if (next && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'audio_end' }));
      }
      return next;
    });
  }, []);

  const toggleSpeakerMute = useCallback(() => {
    setIsSpeakerMuted((prev) => {
      const next = !prev;
      playerRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const sendTextMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return false;
      if (wsRef.current?.readyState !== WebSocket.OPEN) return false;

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

  const sendVideoFrame = useCallback(
    (snapshot: ScreenSnapshotPayload) => {
      if (wsRef.current?.readyState !== WebSocket.OPEN) return;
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
    },
    []
  );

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
      if (wsRef.current?.readyState !== WebSocket.OPEN) return;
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
      if (wsRef.current) {
        try {
          wsRef.current.close(1000, 'Unmounted');
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
      void stopAudioHardware();
    };
  }, [stopAudioHardware]);

  return {
    connectionState,
    isConnected: connectionState === 'connected',
    isMicActive,
    isMicMuted,
    isSpeakerMuted,
    isTutorSpeaking,
    micLevel,
    micPermissionDenied,
    errorMessage,
    activeModel,
    startSession,
    endSession,
    toggleMicMute,
    toggleSpeakerMute,
    sendTextMessage,
    sendVideoFrame,
    sendContextUpdate,
  };
}
