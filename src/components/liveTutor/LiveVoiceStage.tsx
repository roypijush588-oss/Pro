import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Check,
  Copy,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  RefreshCw,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useLiveTutor } from '../../contexts/LiveTutorContext';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { formatGeminiErrorMessage, generateVisualRectify as generateVisualRectifyApi } from '../../lib/gemini';
import { captureProAppViewport } from '../../services/screenContextService';
import {
  extractAttachmentMeta,
  normalizeQuickDoubtAttachments,
} from '../../lib/liveTutorHelpers';
import { useStore } from '../../store/useStore';
import type { LiveTranscriptMessage, VisualRectifyMode } from '../../types/liveTutor';
import { MathContent } from '../MathContent';
import { VisualExplanationCard } from './VisualExplanationCard';

interface LiveVoiceStageProps {
  subjectHint?: string;
}

function getStageStatusText(
  state: ReturnType<typeof useLiveTutor>['tutorActivityState'],
  isMicActive: boolean,
  micPermissionDenied: boolean
): string {
  switch (state) {
    case 'connecting':
      return 'Connecting...';
    case 'reconnecting':
      return 'Reconnecting...';
    case 'understanding_context':
      return 'Understanding your topic...';
    case 'preparing_visual':
      return 'Preparing your visual explanation...';
    case 'generating_diagram':
      return 'Generating diagram...';
    case 'visual_ready':
      return 'Visual explanation ready';
    case 'speaking':
      return 'Speaking';
    case 'thinking':
      return 'Thinking...';
    case 'muted':
      return micPermissionDenied || !isMicActive ? 'Mic unavailable' : 'Mic muted';
    case 'error':
      return 'Connection interrupted';
    default:
      return 'Listening';
  }
}

export function LiveVoiceStage({ subjectHint }: LiveVoiceStageProps) {
  const isOnline = useOnlineStatus();
  const liveTutorSettings = useStore((s) => s.liveTutorSettings);
  const liveTranscript = useStore((s) => s.liveTranscript);
  const activeQuickDoubt = useStore((s) => s.activeQuickDoubt);
  const updateLiveTranscriptMessage = useStore((s) => s.updateLiveTranscriptMessage);
  const addToast = useStore((s) => s.addToast);

  const {
    connectionState,
    tutorActivityState,
    isConnected,
    isConnecting,
    isMicActive,
    isMicMuted,
    isSpeakerMuted,
    isTutorSpeaking,
    visualProgressStage,
    visualError,
    clearVisualError,
    micLevel,
    outputLevel,
    micPermissionDenied,
    errorMessage,
    goAwayNotice,
    screenAwareness,
    toggleMicMute,
    toggleSpeakerMute,
    toggleScreenAwareness,
    prepareAudioPlayback,
    sendTextMessage,
    startLive,
    endLive,
  } = useLiveTutor();

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [visualLoadingId, setVisualLoadingId] = useState<string | null>(null);
  const drawerScrollRef = useRef<HTMLDivElement>(null);

  const shouldRender = isConnected || isConnecting || connectionState === 'error';

  useEffect(() => {
    if (!shouldRender) {
      setIsDrawerOpen(false);
    }
  }, [shouldRender]);

  useEffect(() => {
    if (!isDrawerOpen) return;
    const el = drawerScrollRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }
  }, [isDrawerOpen, liveTranscript]);

  if (!shouldRender) {
    return null;
  }

  const activeLevel = isTutorSpeaking
    ? Math.max(0.2, outputLevel)
    : tutorActivityState === 'listening'
      ? Math.max(0.06, micLevel)
      : tutorActivityState === 'thinking' ||
          tutorActivityState === 'understanding_context' ||
          tutorActivityState === 'preparing_visual' ||
          tutorActivityState === 'generating_diagram'
        ? 0.24
        : 0;

  const orbScale = 1 + activeLevel * 0.22;
  const innerRingScale = 1.08 + activeLevel * 0.34;
  const outerHaloScale = 1.16 + activeLevel * 0.56;
  const bottomGlowOpacity =
    tutorActivityState === 'error'
      ? 0.14
      : Math.min(0.85, 0.26 + activeLevel * 0.72);

  const statusText = getStageStatusText(tutorActivityState, isMicActive, micPermissionDenied);

  const latestMessage =
    liveTranscript.length > 0 ? liveTranscript[liveTranscript.length - 1] : null;
  const latestTutorVisual = [...liveTranscript]
    .reverse()
    .find((msg) => msg.role === 'model' && msg.visualRectify);

  const subHint =
    goAwayNotice ||
    (connectionState === 'error' ? errorMessage : null) ||
    (micPermissionDenied
      ? 'Mic access unavailable · open chat to type'
      : screenAwareness.captureError || null);

  const isError = tutorActivityState === 'error';
  const isMuted = tutorActivityState === 'muted';
  const isThinking = tutorActivityState === 'thinking';

  const orbCoreGradient = isError
    ? 'from-rose-400 via-rose-500 to-rose-700 shadow-[0_24px_70px_rgba(225,29,72,0.34)]'
    : isMuted
      ? 'from-amber-300 via-amber-500 to-amber-600 shadow-[0_24px_70px_rgba(217,119,6,0.26)]'
      : isTutorSpeaking
        ? 'from-[#7DD3FC] via-[#3B82F6] to-[#1D4ED8] shadow-[0_28px_80px_rgba(49,95,232,0.44)]'
        : 'from-[#93C5FD] via-[#315FE8] to-[#1E3A8A] shadow-[0_24px_70px_rgba(49,95,232,0.32)]';

  const haloGradient = isError
    ? 'bg-rose-500/25 dark:bg-rose-500/30'
    : isMuted
      ? 'bg-amber-400/20 dark:bg-amber-500/25'
      : 'bg-gradient-to-tr from-[#315FE8]/35 via-[#38BDF8]/30 to-[#6366F1]/35 dark:from-[#3B82F6]/40 dark:via-[#38BDF8]/30 dark:to-[#6366F1]/40';

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleRetryVisual = async (targetMsg?: LiveTranscriptMessage) => {
    if (!liveTutorSettings.visualExplanations || !isOnline) return;
    const retryPayload = targetMsg?.visualError ?? visualError;
    const rawMode = retryPayload?.mode;
    const mode: VisualRectifyMode | undefined =
      rawMode === 'highlight' ||
      rawMode === 'math_rectify' ||
      rawMode === 'diagram' ||
      rawMode === 'compare'
        ? rawMode
        : undefined;
    const retryPrompt =
      retryPayload?.prompt ||
      targetMsg?.text?.slice(0, 800) ||
      activeQuickDoubt?.selectedText ||
      'Explain the active problem visually.';
    const selectedTextToUse = retryPayload?.selectedText ?? activeQuickDoubt?.selectedText;
    const pageTitleToUse = retryPayload?.pageTitle || activeQuickDoubt?.pageTitle || 'AI Study';
    const sectionTitleToUse =
      retryPayload?.sectionTitle || activeQuickDoubt?.sectionTitle || subjectHint || 'Study Mode';
    const nearbyContextToUse = retryPayload?.nearbyContext ?? activeQuickDoubt?.nearbyContext;

    clearVisualError();
    if (targetMsg) {
      setVisualLoadingId(targetMsg.id);
    }
    try {
      const activeAttachments = normalizeQuickDoubtAttachments(activeQuickDoubt);
      let imageUrls: string[] = [];
      let attachmentsMeta = retryPayload?.attachmentsMeta ?? [];
      let attachmentIds = retryPayload?.attachmentIds ?? [];

      if (retryPayload?.imageUrls && retryPayload.imageUrls.length > 0) {
        imageUrls = retryPayload.imageUrls;
      } else if (retryPayload?.attachmentIds && retryPayload.attachmentIds.length > 0) {
        const matched = activeAttachments.filter((a) => retryPayload.attachmentIds!.includes(a.id));
        if (matched.length > 0) {
          imageUrls = matched.map((a) => a.dataUrl);
          attachmentsMeta = extractAttachmentMeta(matched);
          attachmentIds = matched.map((a) => a.id);
        }
      } else if (targetMsg?.snapshotPreviewUrls && targetMsg.snapshotPreviewUrls.length > 0) {
        imageUrls = targetMsg.snapshotPreviewUrls;
        attachmentsMeta = targetMsg.attachmentsMeta ?? [];
        attachmentIds = targetMsg.attachmentIds ?? [];
      } else if (activeAttachments.length > 0) {
        imageUrls = activeAttachments.map((a) => a.dataUrl);
        attachmentsMeta = extractAttachmentMeta(activeAttachments);
        attachmentIds = activeAttachments.map((a) => a.id);
      }

      if (
        imageUrls.length === 0 &&
        liveTutorSettings.screenAwareness &&
        liveTutorSettings.screenConsentGranted
      ) {
        const snap =
          screenAwareness.lastSnapshot ||
          (await captureProAppViewport({
            pageRoute: 'study',
            pageTitle: pageTitleToUse,
          }).catch(() => null));
        if (snap) {
          imageUrls = [snap.imageDataUrl];
          attachmentsMeta = [{ id: 'viewport-snapshot', alt: 'Visible Pro screen snapshot' }];
        }
      }

      const result = await generateVisualRectifyApi({
        prompt: retryPrompt,
        selectedText: selectedTextToUse,
        pageTitle: pageTitleToUse,
        sectionTitle: sectionTitleToUse,
        nearbyContext: nearbyContextToUse,
        imageUrl: imageUrls[0],
        imageUrls: imageUrls.length > 0 ? imageUrls : undefined,
        attachmentsMeta: attachmentsMeta.length > 0 ? attachmentsMeta : undefined,
        mode,
      });

      if (targetMsg) {
        updateLiveTranscriptMessage(targetMsg.id, {
          visualRectify: result,
          visualError: undefined,
          ...(attachmentIds.length > 0 ? { attachmentIds } : {}),
          ...(attachmentsMeta.length > 0 ? { attachmentsMeta } : {}),
          ...(imageUrls.length > 0 ? { snapshotPreviewUrls: imageUrls } : {}),
          ...(imageUrls[0] && result.highlights.length > 0
            ? { snapshotPreviewUrl: imageUrls[0] }
            : {}),
        });
      }
    } catch (err) {
      const message = formatGeminiErrorMessage(err, 'Could not generate visual card right now.');
      if (targetMsg) {
        updateLiveTranscriptMessage(targetMsg.id, {
          visualError: {
            message,
            prompt: retryPrompt,
            ...(mode ? { mode } : {}),
            messageId: targetMsg.id,
            ...(retryPayload?.attachmentIds ? { attachmentIds: retryPayload.attachmentIds } : {}),
            ...(retryPayload?.attachmentsMeta ? { attachmentsMeta: retryPayload.attachmentsMeta } : {}),
            ...(retryPayload?.imageUrls ? { imageUrls: retryPayload.imageUrls } : {}),
            ...(selectedTextToUse ? { selectedText: selectedTextToUse } : {}),
            ...(pageTitleToUse ? { pageTitle: pageTitleToUse } : {}),
            ...(sectionTitleToUse ? { sectionTitle: sectionTitleToUse } : {}),
            ...(nearbyContextToUse ? { nearbyContext: nearbyContextToUse } : {}),
            stage: 'retry_required',
          },
        });
      }
      addToast({
        title: 'Retry required',
        description: message,
        tone: 'warning',
      });
    } finally {
      if (targetMsg) {
        setVisualLoadingId(null);
      }
    }
  };

  const handleVisualizeLiveMessage = async (msg: LiveTranscriptMessage) => {
    if (!liveTutorSettings.visualExplanations || !isOnline) return;
    setVisualLoadingId(msg.id);
    try {
      const activeAttachments = normalizeQuickDoubtAttachments(activeQuickDoubt);
      let imageUrls = activeAttachments.map((a) => a.dataUrl);
      let attachmentsMeta = extractAttachmentMeta(activeAttachments);
      if (
        imageUrls.length === 0 &&
        liveTutorSettings.screenAwareness &&
        liveTutorSettings.screenConsentGranted
      ) {
        const snap =
          screenAwareness.lastSnapshot ||
          (await captureProAppViewport({
            pageRoute: 'study',
            pageTitle: 'AI Study',
          }).catch(() => null));
        if (snap) {
          imageUrls = [snap.imageDataUrl];
          attachmentsMeta = [{ id: 'viewport-snapshot', alt: 'Visible Pro screen snapshot' }];
        }
      }

      const result = await generateVisualRectifyApi({
        prompt: `Create a visual explanation or step-by-step rectification for this concept:\n${msg.text.slice(0, 1200)}`,
        selectedText: activeQuickDoubt?.selectedText,
        pageTitle: activeQuickDoubt?.pageTitle || 'AI Study',
        sectionTitle: activeQuickDoubt?.sectionTitle || subjectHint || 'Study Mode',
        nearbyContext: activeQuickDoubt?.nearbyContext,
        imageUrl: imageUrls[0],
        imageUrls: imageUrls.length > 0 ? imageUrls : undefined,
        attachmentsMeta: attachmentsMeta.length > 0 ? attachmentsMeta : undefined,
      });

      updateLiveTranscriptMessage(msg.id, {
        visualRectify: result,
        visualError: undefined,
        ...(activeAttachments.length > 0
          ? {
              attachmentIds: activeAttachments.map((a) => a.id),
              attachmentsMeta: extractAttachmentMeta(activeAttachments),
              snapshotPreviewUrls: activeAttachments.map((a) => a.dataUrl),
            }
          : {}),
        ...(imageUrls[0] && result.highlights.length > 0
          ? { snapshotPreviewUrl: imageUrls[0] }
          : {}),
      });
    } catch (err) {
      addToast({
        title: 'Visual explanation unavailable',
        description: formatGeminiErrorMessage(err, 'Could not generate visual card right now.'),
        tone: 'warning',
      });
    } finally {
      setVisualLoadingId(null);
    }
  };

  const handleSendDrawerText = () => {
    const trimmed = draftText.trim();
    if (!trimmed || !isConnected) return;
    if (sendTextMessage(trimmed)) {
      setDraftText('');
    }
  };

  return (
    <section
      data-no-capture="true"
      data-no-selection="true"
      aria-label="Gemini Live Voice Session"
      className="relative flex-1 min-h-0 flex flex-col justify-between overflow-hidden bg-gradient-to-b from-white via-[#F6F9FF] to-[#EBF2FF] dark:from-[#08101F] dark:via-[#0B152A] dark:to-[#0F1E3E] select-none"
    >
      {/* Subtle Gemini-style ambient bottom radiance */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-44 flex justify-center overflow-hidden"
      >
        <div
          className={`w-[130%] max-w-2xl h-44 rounded-full blur-3xl transition-transform duration-200 ${
            isError
              ? 'bg-rose-500/25'
              : isMuted
                ? 'bg-amber-400/20'
                : 'bg-gradient-to-r from-[#38BDF8]/35 via-[#315FE8]/45 to-[#6366F1]/35'
          }`}
          style={{
            opacity: bottomGlowOpacity,
            transform: `translateY(45%) scale(${1 + activeLevel * 0.25})`,
          }}
        />
      </div>

      {/* Ultra-minimal top strip */}
      <header className="relative z-10 flex items-center justify-between px-4 sm:px-6 pt-3.5 pb-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-[#315FE8] dark:text-[#60A5FA] shrink-0" />
          <span className="font-display text-sm font-semibold tracking-tight text-[#172033] dark:text-white">
            Live
          </span>
          {isConnected && liveTutorSettings.screenAwareness && (
            <span className="text-xs text-[#64748B] dark:text-slate-400 truncate">
              · {screenAwareness.isPaused ? 'Screen paused' : 'Sharing screen'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setIsDrawerOpen((prev) => !prev)}
            aria-label={isDrawerOpen ? 'Hide live transcript and keyboard' : 'Open live transcript and keyboard'}
            aria-expanded={isDrawerOpen}
            className={`w-11 h-11 rounded-full inline-flex items-center justify-center transition-colors ${
              isDrawerOpen
                ? 'bg-[#EDF2FF] dark:bg-[#1D325E] text-[#315FE8] dark:text-blue-300'
                : 'text-[#475569] dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            <MessageSquare className="w-5 h-5" />
          </button>

          <button
            type="button"
            disabled={!isConnected}
            onClick={toggleSpeakerMute}
            aria-label={isSpeakerMuted ? 'Unmute speaker' : 'Mute speaker'}
            className="w-11 h-11 rounded-full inline-flex items-center justify-center text-[#475569] dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10 transition-colors disabled:opacity-40"
          >
            {isSpeakerMuted ? (
              <VolumeX className="w-5 h-5 text-[#64748B] dark:text-slate-400" />
            ) : (
              <Volume2 className="w-5 h-5" />
            )}
          </button>
        </div>
      </header>

      {/* Center focal stage: expansive negative space + luminous Gemini Live orb */}
      <div className="relative z-10 flex-1 min-h-0 flex flex-col items-center justify-center px-6 py-4 text-center">
        <div className="relative w-44 h-44 sm:w-52 sm:h-52 flex items-center justify-center">
          {/* Outer diffused glow */}
          <span
            aria-hidden="true"
            className={`absolute inset-0 rounded-full blur-2xl transition-transform duration-200 ${haloGradient}`}
            style={{ transform: `scale(${outerHaloScale})` }}
          />

          {/* Breathing secondary ring */}
          <span
            aria-hidden="true"
            className={`absolute inset-3 rounded-full border transition-transform duration-200 ${
              isError
                ? 'border-rose-400/35'
                : isMuted
                  ? 'border-amber-400/35'
                  : 'border-[#315FE8]/25 dark:border-[#60A5FA]/25'
            }`}
            style={{ transform: `scale(${innerRingScale})` }}
          />

          {/* Core luminous sphere */}
          <div
            className={`relative z-10 w-32 h-32 sm:w-36 sm:h-36 rounded-full bg-gradient-to-br ${orbCoreGradient} flex items-center justify-center transition-transform duration-150 overflow-hidden`}
            style={{ transform: `scale(${orbScale})` }}
          >
            {/* Pearlescent upper highlight */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -top-6 -left-6 w-28 h-28 rounded-full bg-white/35 blur-xl"
            />
            {/* Inner soft pulse shimmer when thinking/speaking */}
            {(isTutorSpeaking || isThinking) && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-3 rounded-full bg-white/15 animate-pulse"
              />
            )}

            {isConnecting || tutorActivityState === 'reconnecting' ? (
              <Loader2 className="w-8 h-8 text-white/95 animate-spin relative z-10" />
            ) : isError ? (
              <AlertCircle className="w-8 h-8 text-white/95 relative z-10" />
            ) : isMuted ? (
              <MicOff className="w-8 h-8 text-white/95 relative z-10" />
            ) : null}
          </div>
        </div>

        {/* Clean state readout + subtle live caption */}
        <div className="mt-7 max-w-md w-full space-y-2">
          <p className="font-display text-lg sm:text-xl font-medium tracking-tight text-[#172033] dark:text-white">
            {statusText}
          </p>

          {subHint && (
            <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
              {subHint}
            </p>
          )}

          {connectionState === 'error' && (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => void startLive()}
                className="min-h-[44px] px-5 rounded-full bg-[#315FE8] hover:bg-[#2448C7] text-white text-sm font-semibold inline-flex items-center gap-2 shadow-sm transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Reconnect</span>
              </button>
            </div>
          )}

          {latestMessage?.text && connectionState !== 'error' && (
            <button
              type="button"
              onClick={() => setIsDrawerOpen(true)}
              className="mt-2 mx-auto block max-w-sm text-center text-sm text-[#475569] dark:text-slate-300/90 hover:text-[#172033] dark:hover:text-white line-clamp-2 leading-relaxed transition-colors"
            >
              {latestMessage.text}
            </button>
          )}

          {visualProgressStage && (
            <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-[#C7D6FA] dark:border-[#2C457A] bg-[#EDF2FF]/90 dark:bg-[#131E38] px-3.5 py-1.5 text-xs font-semibold text-[#192D5A] dark:text-blue-200 animate-pro-visual-enter">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#315FE8] dark:text-[#60A5FA]" />
              <span>
                {visualProgressStage === 'generating_diagram'
                  ? 'Generating diagram...'
                  : 'Preparing your visual explanation...'}
              </span>
            </div>
          )}

          {latestTutorVisual && !visualProgressStage && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setIsDrawerOpen(true)}
                className="min-h-[38px] px-3.5 rounded-full bg-[#EDF2FF] dark:bg-[#1D325E] text-[#315FE8] dark:text-blue-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors hover:bg-[#DFE8FF] dark:hover:bg-[#243D73]"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>View visual explanation</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Gemini Live 3-button dock: Screen Share · Mic Mute · End (X) */}
      <footer className="relative z-10 pb-6 sm:pb-8 pt-3 px-6 flex items-center justify-center gap-6 sm:gap-8 shrink-0">
        <button
          type="button"
          onClick={() => {
            prepareAudioPlayback();
            toggleScreenAwareness();
          }}
          aria-pressed={liveTutorSettings.screenAwareness}
          aria-label={
            liveTutorSettings.screenAwareness
              ? 'Stop sharing visible Pro screen'
              : 'Share visible Pro screen'
          }
          className={`w-14 h-14 rounded-full inline-flex items-center justify-center transition-all active:scale-95 ${
            liveTutorSettings.screenAwareness
              ? 'bg-[#EDF2FF] dark:bg-[#1D325E] border-2 border-[#315FE8] text-[#315FE8] dark:text-blue-300 shadow-[0_6px_22px_rgba(49,95,232,0.24)]'
              : 'bg-white/95 dark:bg-white/10 border border-[#DCE3F0] dark:border-white/15 text-[#172033] dark:text-white hover:border-[#315FE8]/60 shadow-sm'
          }`}
        >
          {liveTutorSettings.screenAwareness ? (
            <Eye className="w-6 h-6" />
          ) : (
            <EyeOff className="w-6 h-6" />
          )}
        </button>

        <button
          type="button"
          disabled={!isConnected || !isMicActive}
          onClick={() => {
            prepareAudioPlayback();
            toggleMicMute();
          }}
          aria-label={isMicMuted ? 'Unmute microphone' : 'Mute microphone'}
          aria-pressed={isMicMuted}
          className={`w-14 h-14 rounded-full inline-flex items-center justify-center transition-all active:scale-95 disabled:opacity-45 ${
            isMicMuted || !isMicActive
              ? 'bg-amber-100 dark:bg-amber-500/25 border border-amber-300 dark:border-amber-400/40 text-amber-800 dark:text-amber-200'
              : 'bg-white/95 dark:bg-white/12 border border-[#DCE3F0] dark:border-white/15 text-[#172033] dark:text-white hover:border-[#315FE8]/60 shadow-sm'
          }`}
        >
          {isMicMuted || !isMicActive ? (
            <MicOff className="w-6 h-6" />
          ) : (
            <Mic className="w-6 h-6" />
          )}
        </button>

        <button
          type="button"
          onClick={() => void endLive()}
          aria-label="End Live Voice Session"
          className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center justify-center shadow-[0_8px_24px_rgba(225,29,72,0.3)] transition-all active:scale-95"
        >
          <X className="w-6 h-6" />
        </button>
      </footer>

      {/* On-demand Live Transcript & Text Input Overlay */}
      {isDrawerOpen && (
        <div
          role="dialog"
          aria-label="Live voice transcript and text chat"
          className="absolute inset-0 z-20 flex flex-col bg-white/95 dark:bg-[#0A1222]/95 backdrop-blur-xl"
        >
          <div className="flex items-center justify-between px-4 sm:px-6 py-3 border-b border-[#E7EBF3] dark:border-[#1E2B45] shrink-0">
            <span className="font-display text-sm font-semibold text-[#172033] dark:text-white">
              Live Transcript
            </span>
            <button
              type="button"
              onClick={() => setIsDrawerOpen(false)}
              aria-label="Back to voice orb"
              className="w-11 h-11 rounded-full inline-flex items-center justify-center text-[#475569] dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div
            ref={drawerScrollRef}
            className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 space-y-3"
          >
            {liveTranscript.length === 0 ? (
              <p className="text-sm text-[#64748B] dark:text-slate-400 text-center py-10">
                Speak or type below to see your live conversation here.
              </p>
            ) : (
              liveTranscript.map((lmsg) =>
                lmsg.role === 'user' ? (
                  <div key={lmsg.id} className="flex justify-end">
                    <div className="max-w-[86%] rounded-2xl rounded-br-sm bg-[#192D5A] dark:bg-[#234394] text-white px-4 py-2.5 text-sm leading-relaxed">
                      <p className="whitespace-pre-wrap">{lmsg.text}</p>
                    </div>
                  </div>
                ) : (
                  <div key={lmsg.id} className="flex justify-start">
                    <div className="max-w-[94%] rounded-2xl rounded-bl-sm bg-[#F4F6FB] dark:bg-[#131D33] border border-[#EAEFF7] dark:border-[#22304D] px-4 py-3 space-y-2.5">
                      {lmsg.text && (
                        <div className="text-sm text-[#172033] dark:text-slate-100 leading-relaxed">
                          <MathContent variant="prose">{lmsg.text}</MathContent>
                        </div>
                      )}

                      {lmsg.visualRectify && (
                        <VisualExplanationCard
                          result={lmsg.visualRectify}
                          snapshotPreviewUrl={lmsg.snapshotPreviewUrl}
                        />
                      )}

                      {lmsg.visualError && !lmsg.visualRectify && (
                        <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-800 dark:text-rose-200">
                          <span>{lmsg.visualError.message}</span>
                          <button
                            type="button"
                            disabled={visualLoadingId === lmsg.id}
                            onClick={() => void handleRetryVisual(lmsg)}
                            className="min-h-[30px] px-2.5 rounded-lg bg-rose-700 text-white font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>Retry</span>
                          </button>
                        </div>
                      )}

                      <div className="flex items-center gap-2 pt-1">
                        {liveTutorSettings.visualExplanations &&
                          !lmsg.visualRectify &&
                          !lmsg.isPartial &&
                          lmsg.text &&
                          isOnline && (
                            <button
                              type="button"
                              disabled={visualLoadingId === lmsg.id}
                              onClick={() => void handleVisualizeLiveMessage(lmsg)}
                              className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-[#315FE8] dark:text-[#60A5FA] hover:bg-[#EDF2FF] dark:hover:bg-[#1A2D55] inline-flex items-center gap-1.5 disabled:opacity-50"
                            >
                              {visualLoadingId === lmsg.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Layers className="w-3.5 h-3.5" />
                              )}
                              <span>Visualize</span>
                            </button>
                          )}

                        <button
                          type="button"
                          onClick={() => void handleCopy(lmsg.id, lmsg.text)}
                          aria-label="Copy response"
                          className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-[#64748B] dark:text-slate-400 hover:text-[#172033] dark:hover:text-white inline-flex items-center gap-1"
                        >
                          {copiedId === lmsg.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedId === lmsg.id ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )
              )
            )}
          </div>

          <div className="px-4 sm:px-6 py-3 border-t border-[#E7EBF3] dark:border-[#1E2B45] shrink-0">
            <div className="flex items-center gap-2 rounded-full border border-[#DCE3F0] dark:border-[#263656] bg-[#F8FAFE] dark:bg-[#0E1628] pl-4 pr-1.5 py-1.5">
              <input
                type="text"
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSendDrawerText();
                  }
                }}
                disabled={!isConnected}
                placeholder={isConnected ? 'Type to ask Pro Live...' : 'Connecting Live session...'}
                aria-label="Send message to Live Tutor"
                className="flex-1 min-w-0 bg-transparent text-sm text-[#172033] dark:text-white placeholder:text-[#8E99AD] outline-none"
              />
              <button
                type="button"
                disabled={!isConnected || !draftText.trim()}
                onClick={handleSendDrawerText}
                aria-label="Send message"
                className="w-10 h-10 rounded-full bg-[#315FE8] hover:bg-[#2448C7] text-white inline-flex items-center justify-center shrink-0 disabled:opacity-40 transition-colors"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
