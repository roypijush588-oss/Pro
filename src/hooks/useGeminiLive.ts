import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { compressImageDataUrlForLive } from '../lib/imageUtils';
import { LivePcmPlayer, startMicPcmCapture, type MicCaptureController } from '../lib/liveAudio';
import { LiveSessionClient, type ServerLiveEvent } from '../lib/liveSessionClient';
import { deriveTutorActivityState } from '../lib/liveTutorHelpers';
import { retrieveRelevantMemories } from '../services/memoryService';
import { useStore } from '../store/useStore';
import type {
  LiveConnectionState,
  LiveTranscriptMessage,
  QuickDoubtContext,
  ScreenSnapshotPayload,
  TutorLiveActivityState,
  VisualErrorPayload,
  VisualRectifyProgressStage,
  VisualRectifyResult,
} from '../types/liveTutor';

export interface LiveStartConfig {
  voiceName?: string;
  quickDoubt?: QuickDoubtContext | null;
  compressedRelatedImageDataUrl?: string;
  voiceSessionScope?: 'ask_pro' | 'study' | 'note';
  miniChatSessionId?: string;
  screenMeta?: Pick<
    ScreenSnapshotPayload,
    'pageRoute' | 'pageTitle' | 'visibleHeading' | 'visibleTextSummary'
  > | null;
  enableMic?: boolean;
}

export { deriveTutorActivityState };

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
  const [visualProgressStage, setVisualProgressStage] =
    useState<VisualRectifyProgressStage | null>(null);
  const [isVisualReadyPulse, setIsVisualReadyPulse] = useState(false);
  const [isUnderstandingContext, setIsUnderstandingContext] = useState(false);
  const [visualError, setVisualError] = useState<VisualErrorPayload | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [outputLevel, setOutputLevel] = useState(0);
  const [micPermissionDenied, setMicPermissionDenied] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeModel, setActiveModel] = useState<string | null>(null);
  const [resumptionAvailable, setResumptionAvailable] = useState(false);
  const [goAwayNotice, setGoAwayNotice] = useState<string | null>(null);

  const micRef = useRef<MicCaptureController | null>(null);
  const micStartPromiseRef = useRef<Promise<void> | null>(null);
  const micStopPromiseRef = useRef<Promise<void> | null>(null);
  const micStartAbortRef = useRef<AbortController | null>(null);
  const playerRef = useRef<LivePcmPlayer | null>(null);
  const clientRef = useRef<LiveSessionClient | null>(null);
  const visualReadyTimerRef = useRef<number | null>(null);
  const understandingTimerRef = useRef<number | null>(null);

  const lastConfigRef = useRef<LiveStartConfig>({});
  const aiLanguageRef = useRef(aiLanguage);
  aiLanguageRef.current = aiLanguage;
  const liveTutorSettingsRef = useRef(liveTutorSettings);
  liveTutorSettingsRef.current = liveTutorSettings;
  const memoriesRef = useRef(memories);
  memoriesRef.current = memories;

  const isMicMutedRef = useRef(isMicMuted);
  isMicMutedRef.current = isMicMuted;
  const isSpeakerMutedRef = useRef(isSpeakerMuted);
  isSpeakerMutedRef.current = isSpeakerMuted;

  const activeInputMsgIdRef = useRef<string | null>(null);
  const activeInputTextRef = useRef('');
  const activeOutputMsgIdRef = useRef<string | null>(null);
  const activeOutputTextRef = useRef('');
  const activeOutputHasVisualRef = useRef(false);

  const triggerUnderstandingContext = useCallback((durationMs = 1300) => {
    if (understandingTimerRef.current !== null) {
      window.clearTimeout(understandingTimerRef.current);
    }
    setIsUnderstandingContext(true);
    understandingTimerRef.current = window.setTimeout(() => {
      understandingTimerRef.current = null;
      setIsUnderstandingContext(false);
    }, durationMs);
  }, []);

  const triggerVisualReadyPulse = useCallback((durationMs = 1800) => {
    if (visualReadyTimerRef.current !== null) {
      window.clearTimeout(visualReadyTimerRef.current);
    }
    setIsVisualReadyPulse(true);
    visualReadyTimerRef.current = window.setTimeout(() => {
      visualReadyTimerRef.current = null;
      setIsVisualReadyPulse(false);
    }, durationMs);
  }, []);

  const ensurePlayerReadySync = useCallback((): LivePcmPlayer => {
    if (!playerRef.current) {
      playerRef.current = new LivePcmPlayer(
        (speaking) => {
          setIsTutorSpeaking(speaking);
          clientRef.current?.setTutorSpeaking(speaking);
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
      activeOutputHasVisualRef.current = false;
    }
  }, [updateLiveTranscriptMessage]);

  const getActiveMessageScopeFields = useCallback(() => {
    const scope = lastConfigRef.current.voiceSessionScope;
    const miniChatSessionId =
      lastConfigRef.current.miniChatSessionId || lastConfigRef.current.quickDoubt?.id || undefined;
    return {
      ...(scope ? { voiceSessionScope: scope } : {}),
      ...(miniChatSessionId ? { miniChatSessionId } : {}),
    };
  }, []);

  const stopMicCaptureOnly = useCallback(async () => {
    if (micStartAbortRef.current) {
      micStartAbortRef.current.abort();
      micStartAbortRef.current = null;
    }

    const previousStop = micStopPromiseRef.current;
    const stopTask = (async () => {
      if (previousStop) {
        await previousStop.catch(() => {});
      }
      if (micStartPromiseRef.current) {
        await micStartPromiseRef.current.catch(() => {});
        micStartPromiseRef.current = null;
      }
      if (micRef.current) {
        const activeMic = micRef.current;
        micRef.current = null;
        await activeMic.stop().catch(() => {});
      }
      setIsMicActive(false);
      setMicLevel(0);
    })();

    micStopPromiseRef.current = stopTask;
    try {
      await stopTask;
    } finally {
      if (micStopPromiseRef.current === stopTask) {
        micStopPromiseRef.current = null;
      }
    }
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
      clientRef.current?.setTutorSpeaking(false);
      setOutputLevel(0);
      setIsThinking(false);
      setVisualProgressStage(null);
    },
    [stopMicCaptureOnly]
  );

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
            activeOutputHasVisualRef.current = false;
          }
        }
        return;
      }

      const scopeFields = getActiveMessageScopeFields();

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
            ...scopeFields,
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
          activeOutputHasVisualRef.current = false;
          const msg: LiveTranscriptMessage = {
            id,
            role: 'model',
            text: activeOutputTextRef.current,
            timestamp: Date.now(),
            source: 'voice',
            isPartial: !finished,
            ...scopeFields,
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
          activeOutputHasVisualRef.current = false;
        }
      }
    },
    [addLiveTranscriptMessage, getActiveMessageScopeFields, updateLiveTranscriptMessage]
  );

  const startMicAfterReady = useCallback(
    (client: LiveSessionClient, sessionSeq: number, enableMic: boolean) => {
      if (!enableMic) return;
      if (micRef.current || micStartPromiseRef.current) {
        return;
      }

      const abortController = new AbortController();
      micStartAbortRef.current = abortController;

      const micPromise = (async () => {
        try {
          // Ensure any previous MediaStream track finishes closing before opening a new one (Android Chrome safe)
          if (micStopPromiseRef.current) {
            await micStopPromiseRef.current.catch(() => {});
          }
          if (abortController.signal.aborted || !client.isSocketCurrentAndReady(sessionSeq)) {
            return;
          }

          const mic = await startMicPcmCapture({
            signal: abortController.signal,
            onAudioChunk: (base64Pcm, rms) => {
              setMicLevel(Math.min(1, rms * 6));
              if (client.isSocketCurrentAndReady(sessionSeq)) {
                client.sendJson({ type: 'audio', data: base64Pcm }, true);
              }
            },
            onError: () => {
              if (client.getSessionSeq() === sessionSeq) {
                setMicPermissionDenied(true);
                setIsMicActive(false);
              }
            },
          });

          if (!client.isSocketCurrentAndReady(sessionSeq) || abortController.signal.aborted) {
            await mic.stop();
            return;
          }

          mic.setMuted(isMicMutedRef.current);
          micRef.current = mic;
          setIsMicActive(true);
          setMicPermissionDenied(false);
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            return;
          }
          if (client.getSessionSeq() === sessionSeq) {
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

  const buildStartPayloadFromLatest = useCallback((): Record<string, unknown> => {
    const config = lastConfigRef.current;
    const settings = liveTutorSettingsRef.current;
    const currentMemories = memoriesRef.current;
    const currentLang = aiLanguageRef.current;

    const relevantMemories = settings.persistentMemory
      ? retrieveRelevantMemories(currentMemories, {
          queryText: `${config.quickDoubt?.selectedText ?? ''} ${config.screenMeta?.visibleTextSummary ?? ''}`,
          subject: config.quickDoubt?.subjectHint,
          topic: config.quickDoubt?.sectionTitle || config.screenMeta?.visibleHeading,
          limit: 5,
        })
      : [];

    if (relevantMemories.length > 0) {
      touchMemoriesUsed(relevantMemories.map((m) => m.id));
    }

    const effectiveImageDataUrl =
      config.compressedRelatedImageDataUrl ?? config.quickDoubt?.relatedImageDataUrl;

    return {
      voiceName: config.voiceName || 'Zephyr',
      language: currentLang !== 'Auto' ? currentLang : undefined,
      screenAwarenessEnabled: settings.screenAwareness,
      visualExplanationsEnabled: settings.visualExplanations,
      quickDoubt: config.quickDoubt
        ? {
            selectedText: config.quickDoubt.selectedText,
            pageTitle: config.quickDoubt.pageTitle,
            pageRoute: config.quickDoubt.pageRoute,
            sectionTitle: config.quickDoubt.sectionTitle,
            nearbyContext: config.quickDoubt.nearbyContext,
            subjectHint: config.quickDoubt.subjectHint,
            ...(effectiveImageDataUrl ? { relatedImageDataUrl: effectiveImageDataUrl } : {}),
            ...(config.quickDoubt.relatedImageAlt
              ? { relatedImageAlt: config.quickDoubt.relatedImageAlt }
              : {}),
          }
        : undefined,
      screenMeta: config.screenMeta ?? undefined,
      memories: relevantMemories.map((m) => ({
        type: m.type,
        subject: m.subject,
        topic: m.topic,
        fact: m.fact,
      })),
    };
  }, [touchMemoriesUsed]);

  const handleServerMessage = useCallback(
    (payload: ServerLiveEvent) => {
      switch (payload.type) {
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
          setVisualProgressStage(null);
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
          setVisualProgressStage(null);
          finalizeStreamingTranscripts();
          break;

        case 'visual_rectify_progress':
          setVisualError(null);
          setVisualProgressStage(
            payload.stage === 'generating_diagram' ? 'generating_diagram' : 'preparing_visual'
          );
          break;

        case 'visual_rectify':
          setVisualProgressStage(null);
          setVisualError(null);
          if (payload.data && typeof payload.data === 'object') {
            const rectify = payload.data as VisualRectifyResult;
            triggerVisualReadyPulse();

            if (activeOutputMsgIdRef.current && !activeOutputHasVisualRef.current) {
              activeOutputHasVisualRef.current = true;
              updateLiveTranscriptMessage(activeOutputMsgIdRef.current, {
                visualRectify: rectify,
                ...(payload.snapshotPreviewUrl
                  ? { snapshotPreviewUrl: payload.snapshotPreviewUrl }
                  : {}),
              });
            } else {
              const id = `live-out-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
              const scopeFields = getActiveMessageScopeFields();
              if (!activeOutputMsgIdRef.current) {
                activeOutputMsgIdRef.current = id;
                activeOutputTextRef.current = '';
                activeOutputHasVisualRef.current = true;
                addLiveTranscriptMessage({
                  id,
                  role: 'model',
                  text: '',
                  timestamp: Date.now(),
                  source: 'voice',
                  visualRectify: rectify,
                  snapshotPreviewUrl: payload.snapshotPreviewUrl,
                  isPartial: true,
                  ...scopeFields,
                });
              } else {
                addLiveTranscriptMessage({
                  id: `live-vis-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  role: 'model',
                  text: rectify.summary || rectify.title,
                  timestamp: Date.now(),
                  source: 'voice',
                  visualRectify: rectify,
                  snapshotPreviewUrl: payload.snapshotPreviewUrl,
                  ...scopeFields,
                });
              }
            }
          }
          break;

        case 'visual_rectify_error': {
          setVisualProgressStage(null);
          const errPayload: VisualErrorPayload = {
            message:
              typeof payload.message === 'string' && payload.message.trim()
                ? payload.message.trim()
                : 'Could not prepare the visual explanation.',
            ...(typeof payload.prompt === 'string' && payload.prompt ? { prompt: payload.prompt } : {}),
            ...(typeof payload.mode === 'string' && payload.mode ? { mode: payload.mode } : {}),
          };
          setVisualError(errPayload);
          const scopeFields = getActiveMessageScopeFields();
          if (activeOutputMsgIdRef.current && !activeOutputHasVisualRef.current) {
            updateLiveTranscriptMessage(activeOutputMsgIdRef.current, {
              visualError: errPayload,
            });
          } else {
            addLiveTranscriptMessage({
              id: `live-viserr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              role: 'model',
              text: '',
              timestamp: Date.now(),
              source: 'voice',
              visualError: errPayload,
              ...scopeFields,
            });
          }
          break;
        }

        case 'error':
        case 'closed':
          setIsThinking(false);
          setVisualProgressStage(null);
          finalizeStreamingTranscripts();
          break;
      }
    },
    [
      addLiveTranscriptMessage,
      appendOrUpdateTranscript,
      ensurePlayerReadySync,
      finalizeStreamingTranscripts,
      getActiveMessageScopeFields,
      triggerVisualReadyPulse,
      updateLiveTranscriptMessage,
    ]
  );

  const getOrCreateClient = useCallback((): LiveSessionClient => {
    if (!clientRef.current) {
      const client = new LiveSessionClient({
        createWebSocket: (url) => new WebSocket(url),
        getWebSocketUrl: buildWsUrl,
        buildStartPayload: buildStartPayloadFromLatest,
        onBeforeOpen: async () => {
          // Preserve unlocked playback context during reconnect while closing old mic cleanly.
          await stopAudioHardware({ preservePlayerContext: true });
          finalizeStreamingTranscripts();
        },
        onConnectionStateChange: setConnectionState,
        onErrorMessageChange: setErrorMessage,
        onGoAwayNoticeChange: setGoAwayNotice,
        onResumptionAvailableChange: setResumptionAvailable,
        onActiveModelChange: setActiveModel,
        onReady: (payload, sessionSeq) => {
          if (typeof payload.epoch === 'number') {
            playerRef.current?.syncEpoch(payload.epoch);
          } else {
            playerRef.current?.syncEpoch(0);
          }
          startMicAfterReady(client, sessionSeq, lastConfigRef.current.enableMic !== false);
        },
        onServerMessage: (payload) => {
          handleServerMessage(payload);
        },
        onBeforeReconnect: () => {
          const player = ensurePlayerReadySync();
          player.stopAll(false);
        },
        onSocketDisconnected: ({ willAutoReconnect }) => {
          void stopAudioHardware({ preservePlayerContext: willAutoReconnect });
          finalizeStreamingTranscripts();
        },
      });
      clientRef.current = client;
    }
    return clientRef.current;
  }, [
    buildStartPayloadFromLatest,
    ensurePlayerReadySync,
    finalizeStreamingTranscripts,
    handleServerMessage,
    startMicAfterReady,
    stopAudioHardware,
  ]);

  const endSession = useCallback(async () => {
    clientRef.current?.stop({ sendStopFrame: true, updateState: true });
    lastConfigRef.current = {
      ...lastConfigRef.current,
      compressedRelatedImageDataUrl: undefined,
    };
    setVisualProgressStage(null);
    setVisualError(null);
    setIsUnderstandingContext(false);
    await stopAudioHardware({ preservePlayerContext: false });
    finalizeStreamingTranscripts();
  }, [finalizeStreamingTranscripts, stopAudioHardware]);

  const startSession = useCallback(
    async (
      config: LiveStartConfig = {},
      internalOpts?: { isReconnect?: boolean }
    ) => {
      if (!liveTutorSettingsRef.current.liveVoice) {
        setErrorMessage('Live Voice is turned off in Pro Live Tutor Settings.');
        setConnectionState('error');
        return;
      }

      // Synchronously unlock playback BEFORE any await (essential on Android Chrome / iOS Safari).
      const player = ensurePlayerReadySync();
      player.stopAll(false);

      let compressedImage = config.compressedRelatedImageDataUrl;
      if (!compressedImage && config.quickDoubt?.relatedImageDataUrl) {
        compressedImage = await compressImageDataUrlForLive(
          config.quickDoubt.relatedImageDataUrl
        );
      }

      lastConfigRef.current = {
        ...config,
        compressedRelatedImageDataUrl: compressedImage,
      };
      setMicPermissionDenied(false);
      setVisualProgressStage(null);
      setVisualError(null);

      if (config.quickDoubt) {
        triggerUnderstandingContext(1400);
      }

      const client = getOrCreateClient();
      await client.start({ isReconnect: internalOpts?.isReconnect });
    },
    [ensurePlayerReadySync, getOrCreateClient, triggerUnderstandingContext]
  );

  const toggleMicMute = useCallback(() => {
    setIsMicMuted((prev) => {
      const next = !prev;
      isMicMutedRef.current = next;
      micRef.current?.setMuted(next);
      if (next) {
        setMicLevel(0);
        clientRef.current?.sendJson({ type: 'audio_end' }, true);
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
        clientRef.current?.setTutorSpeaking(false);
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
      const client = clientRef.current;
      if (!client || !client.isSocketCurrentAndReady()) {
        return false;
      }

      const scopeFields = getActiveMessageScopeFields();
      setIsThinking(true);
      addLiveTranscriptMessage({
        id: `live-txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: trimmed,
        timestamp: Date.now(),
        source: 'text',
        ...scopeFields,
      });

      return client.sendJson({ type: 'text', text: trimmed }, true);
    },
    [addLiveTranscriptMessage, getActiveMessageScopeFields]
  );

  const sendVideoFrame = useCallback((snapshot: ScreenSnapshotPayload) => {
    const client = clientRef.current;
    if (!client || !client.isSocketCurrentAndReady()) return;
    client.sendJson(
      {
        type: 'video',
        data: snapshot.base64Jpeg,
        mimeType: 'image/jpeg',
        screenMeta: {
          pageRoute: snapshot.pageRoute,
          pageTitle: snapshot.pageTitle,
          visibleHeading: snapshot.visibleHeading,
          visibleTextSummary: snapshot.visibleTextSummary,
        },
      },
      true
    );
  }, []);

  const sendContextUpdate = useCallback(
    (update: {
      screenAwarenessEnabled?: boolean;
      visualExplanationsEnabled?: boolean;
      quickDoubt?: QuickDoubtContext | null;
      compressedRelatedImageDataUrl?: string;
      voiceSessionScope?: 'ask_pro' | 'study' | 'note';
      miniChatSessionId?: string;
      screenMeta?: Pick<
        ScreenSnapshotPayload,
        'pageRoute' | 'pageTitle' | 'visibleHeading' | 'visibleTextSummary'
      >;
    }) => {
      const effectiveImageDataUrl =
        update.compressedRelatedImageDataUrl ?? update.quickDoubt?.relatedImageDataUrl;

      // Keep latest context synced in lastConfigRef so planned rotations preserve mid-session navigation/Quick Doubt
      lastConfigRef.current = {
        ...lastConfigRef.current,
        ...(update.quickDoubt !== undefined ? { quickDoubt: update.quickDoubt } : {}),
        ...(update.compressedRelatedImageDataUrl !== undefined
          ? { compressedRelatedImageDataUrl: update.compressedRelatedImageDataUrl }
          : update.quickDoubt === null
            ? { compressedRelatedImageDataUrl: undefined }
            : {}),
        ...(update.voiceSessionScope !== undefined
          ? { voiceSessionScope: update.voiceSessionScope }
          : {}),
        ...(update.miniChatSessionId !== undefined
          ? { miniChatSessionId: update.miniChatSessionId }
          : update.quickDoubt?.id
            ? { miniChatSessionId: update.quickDoubt.id }
            : {}),
        ...(update.screenMeta !== undefined ? { screenMeta: update.screenMeta } : {}),
      };

      const client = clientRef.current;
      if (!client || !client.isSocketCurrentAndReady()) return;

      if (update.quickDoubt) {
        triggerUnderstandingContext(1200);
      }

      const relevantMemories = liveTutorSettingsRef.current.persistentMemory
        ? retrieveRelevantMemories(memoriesRef.current, {
            queryText: `${update.quickDoubt?.selectedText ?? ''} ${update.screenMeta?.visibleTextSummary ?? ''}`,
            subject: update.quickDoubt?.subjectHint,
            topic: update.quickDoubt?.sectionTitle || update.screenMeta?.visibleHeading,
            limit: 5,
          })
        : [];

      client.sendJson(
        {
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
                ...(effectiveImageDataUrl ? { relatedImageDataUrl: effectiveImageDataUrl } : {}),
                ...(update.quickDoubt.relatedImageAlt
                  ? { relatedImageAlt: update.quickDoubt.relatedImageAlt }
                  : {}),
              }
            : undefined,
          screenMeta: update.screenMeta,
          memories: relevantMemories.map((m) => ({
            type: m.type,
            subject: m.subject,
            topic: m.topic,
            fact: m.fact,
          })),
        },
        true
      );
    },
    [triggerUnderstandingContext]
  );

  useEffect(() => {
    return () => {
      if (visualReadyTimerRef.current !== null) {
        window.clearTimeout(visualReadyTimerRef.current);
      }
      if (understandingTimerRef.current !== null) {
        window.clearTimeout(understandingTimerRef.current);
      }
      clientRef.current?.stop({ sendStopFrame: false, updateState: false });
      clientRef.current = null;
      void stopAudioHardware({ preservePlayerContext: false });
    };
  }, [stopAudioHardware]);

  const tutorActivityState: TutorLiveActivityState = useMemo(
    () =>
      deriveTutorActivityState({
        connectionState,
        isTutorSpeaking,
        isThinking,
        isMicMuted,
        isMicActive,
        visualProgressStage,
        isVisualReadyPulse,
        isUnderstandingContext,
      }),
    [
      connectionState,
      isMicActive,
      isMicMuted,
      isThinking,
      isTutorSpeaking,
      isUnderstandingContext,
      isVisualReadyPulse,
      visualProgressStage,
    ]
  );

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
    visualProgressStage,
    isVisualReadyPulse,
    isUnderstandingContext,
    visualError,
    clearVisualError: useCallback(() => setVisualError(null), []),
    triggerUnderstandingContext,
    triggerVisualReadyPulse,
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
