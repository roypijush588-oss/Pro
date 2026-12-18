import React, { useState } from 'react';
import {
  Brain,
  Maximize2,
  MessageSquare,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  LIVE_VOICE_OPTIONS,
  type LiveVoiceName,
  useLiveTutor,
} from '../../contexts/LiveTutorContext';
import {
  formatGeminiErrorMessage,
  generateVisualRectify as generateVisualRectifyApi,
  solveLiveDoubt,
} from '../../lib/gemini';
import {
  formatMemoriesForPrompt,
  retrieveRelevantMemories,
} from '../../services/memoryService';
import { captureProAppViewport, extractVisibleScreenTextSummary } from '../../services/screenContextService';
import { useStore } from '../../store/useStore';
import {
  extractAttachmentMeta,
  normalizeQuickDoubtAttachments,
} from '../../lib/liveTutorHelpers';
import type {
  LiveTranscriptMessage,
  QuickDoubtActionKind,
  VisualRectifyMode,
} from '../../types/liveTutor';
import { LiveContextCard } from './LiveContextCard';
import { LiveTutorChat } from './LiveTutorChat';
import { LiveTutorControls } from './LiveTutorControls';
import { MemoryPanel } from './MemoryPanel';

interface LiveTutorViewProps {
  variant?: 'page' | 'drawer';
  currentRoute?: string;
  currentPageTitle?: string;
  onCloseDrawer?: () => void;
  onExpandToPage?: () => void;
}

export function LiveTutorView({
  variant = 'drawer',
  currentRoute = 'study',
  currentPageTitle = 'AI Study',
  onCloseDrawer,
  onExpandToPage,
}: LiveTutorViewProps) {
  const liveTutorSettings = useStore((s) => s.liveTutorSettings);
  const activeQuickDoubt = useStore((s) => s.activeQuickDoubt);
  const setActiveQuickDoubt = useStore((s) => s.setActiveQuickDoubt);
  const liveTranscript = useStore((s) => s.liveTranscript);
  const addLiveTranscriptMessage = useStore((s) => s.addLiveTranscriptMessage);
  const updateLiveTranscriptMessage = useStore((s) => s.updateLiveTranscriptMessage);
  const clearLiveTranscript = useStore((s) => s.clearLiveTranscript);
  const memories = useStore((s) => s.memories);
  const pendingMemorySuggestions = useStore((s) => s.pendingMemorySuggestions);
  const lastExtractedTranscriptKey = useStore((s) => s.lastExtractedTranscriptKey);
  const approveMemorySuggestion = useStore((s) => s.approveMemorySuggestion);
  const dismissMemorySuggestion = useStore((s) => s.dismissMemorySuggestion);
  const touchMemoriesUsed = useStore((s) => s.touchMemoriesUsed);
  const recordStudyActivity = useStore((s) => s.recordStudyActivity);
  const addToast = useStore((s) => s.addToast);

  const [activeSubTab, setActiveSubTab] = useState<'chat' | 'memory'>('chat');
  const [isSolvingText, setIsSolvingText] = useState(false);
  const [visualLoadingId, setVisualLoadingId] = useState<string | null>(null);

  const {
    connectionState,
    isConnected,
    isMicActive,
    isMicMuted,
    isSpeakerMuted,
    isTutorSpeaking,
    visualProgressStage,
    clearVisualError,
    micLevel,
    micPermissionDenied,
    errorMessage,
    selectedVoice,
    setSelectedVoice,
    screenAwareness,
    isExtractingMemories,
    startLive,
    endLive,
    toggleMicMute,
    toggleSpeakerMute,
    toggleScreenAwareness,
    sendTextMessage,
    extractMemoriesFromTranscript,
  } = useLiveTutor();

  const handleToggleScreenAwareness = () => {
    toggleScreenAwareness();
  };

  const handleStartLive = async () => {
    await startLive({
      customPageTitle: currentPageTitle,
      scope: 'study',
      quickDoubt: activeQuickDoubt,
    });
  };

  const handleExtractMemories = async (options?: { manual?: boolean }) => {
    await extractMemoriesFromTranscript(currentPageTitle, options);
  };

  const handleEndLive = async () => {
    await endLive();
  };

  const runDoubtQuery = async (params: {
    question: string;
    action?: QuickDoubtActionKind;
    source: 'text' | 'quick_doubt';
  }) => {
    if (isConnected) {
      const prefix =
        params.action && activeQuickDoubt
          ? `Regarding "${activeQuickDoubt.selectedText.slice(0, 240)}": `
          : '';
      sendTextMessage(`${prefix}${params.question}`);
      return;
    }

    const selectedText =
      activeQuickDoubt?.selectedText ||
      extractVisibleScreenTextSummary().visibleTextSummary ||
      params.question;

    addLiveTranscriptMessage({
      id: `doubt-u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text: params.question,
      timestamp: Date.now(),
      source: params.source,
    });

    setIsSolvingText(true);
    try {
      const relevant = liveTutorSettings.persistentMemory
        ? retrieveRelevantMemories(memories, {
            queryText: `${params.question} ${selectedText}`,
            subject: activeQuickDoubt?.subjectHint,
            topic: activeQuickDoubt?.sectionTitle || currentPageTitle,
            limit: 5,
          })
        : [];
      if (relevant.length > 0) {
        touchMemoriesUsed(relevant.map((m) => m.id));
      }

      const userAttachments = normalizeQuickDoubtAttachments(activeQuickDoubt);
      let contextImageUrls = userAttachments.map((a) => a.dataUrl);
      let contextAttachmentsMeta = extractAttachmentMeta(userAttachments);
      if (
        contextImageUrls.length === 0 &&
        liveTutorSettings.screenAwareness &&
        liveTutorSettings.screenConsentGranted
      ) {
        const snap = await captureProAppViewport({
          pageRoute: currentRoute,
          pageTitle: currentPageTitle,
        }).catch(() => null);
        if (snap) {
          contextImageUrls = [snap.imageDataUrl];
          contextAttachmentsMeta = [{ id: 'viewport-snapshot', alt: 'Visible Pro screen snapshot' }];
        }
      }

      const res = await solveLiveDoubt({
        selectedText,
        question: params.question,
        action: params.action,
        pageTitle: activeQuickDoubt?.pageTitle || currentPageTitle,
        pageRoute: activeQuickDoubt?.pageRoute || currentRoute,
        sectionTitle: activeQuickDoubt?.sectionTitle,
        nearbyContext: activeQuickDoubt?.nearbyContext,
        imageUrl: contextImageUrls[0],
        imageUrls: contextImageUrls.length > 0 ? contextImageUrls : undefined,
        attachmentsMeta: contextAttachmentsMeta.length > 0 ? contextAttachmentsMeta : undefined,
        memoriesText: formatMemoriesForPrompt(relevant) || undefined,
        includeVisual: liveTutorSettings.visualExplanations,
      });

      addLiveTranscriptMessage({
        id: `doubt-m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'model',
        text: res.reply,
        timestamp: Date.now(),
        source: params.source,
        ...(res.visualRectify ? { visualRectify: res.visualRectify } : {}),
        ...(userAttachments.length > 0
          ? {
              attachmentIds: userAttachments.map((a) => a.id),
              attachmentsMeta: extractAttachmentMeta(userAttachments),
              snapshotPreviewUrls: userAttachments.map((a) => a.dataUrl),
            }
          : {}),
        ...(contextImageUrls[0] && res.visualRectify?.highlights.length
          ? { snapshotPreviewUrl: contextImageUrls[0] }
          : {}),
      });
      recordStudyActivity(1);
    } catch (err) {
      addToast({
        title: 'Pro Tutor could not respond',
        description: formatGeminiErrorMessage(err, 'Please try again in a moment.'),
        tone: 'danger',
      });
    } finally {
      setIsSolvingText(false);
    }
  };

  const handleQuickAction = (action: QuickDoubtActionKind, label: string) => {
    void runDoubtQuery({
      question: label,
      action,
      source: 'quick_doubt',
    });
  };

  const handleVisualizeMessage = async (msg: LiveTranscriptMessage) => {
    if (!liveTutorSettings.visualExplanations) return;
    clearVisualError();
    setVisualLoadingId(msg.id);
    const retryPayload = msg.visualError;
    const rawMode = retryPayload?.mode;
    const mode: VisualRectifyMode | undefined =
      rawMode === 'highlight' ||
      rawMode === 'math_rectify' ||
      rawMode === 'diagram' ||
      rawMode === 'compare'
        ? rawMode
        : undefined;
    const promptToUse =
      retryPayload?.prompt ||
      `Create a visual explanation or step-by-step rectification for this concept:\n${msg.text.slice(0, 1200)}`;
    const selectedTextToUse = retryPayload?.selectedText ?? activeQuickDoubt?.selectedText;
    const pageTitleToUse = retryPayload?.pageTitle || activeQuickDoubt?.pageTitle || currentPageTitle;
    const sectionTitleToUse = retryPayload?.sectionTitle ?? activeQuickDoubt?.sectionTitle;
    const nearbyContextToUse = retryPayload?.nearbyContext ?? activeQuickDoubt?.nearbyContext;

    try {
      const userAttachments = normalizeQuickDoubtAttachments(activeQuickDoubt);
      let imageUrls: string[] = [];
      let attachmentsMeta = retryPayload?.attachmentsMeta ?? [];
      let attachmentIds = retryPayload?.attachmentIds ?? [];

      if (retryPayload?.imageUrls && retryPayload.imageUrls.length > 0) {
        imageUrls = retryPayload.imageUrls;
      } else if (retryPayload?.attachmentIds && retryPayload.attachmentIds.length > 0) {
        const matched = userAttachments.filter((a) => retryPayload.attachmentIds!.includes(a.id));
        if (matched.length > 0) {
          imageUrls = matched.map((a) => a.dataUrl);
          attachmentsMeta = extractAttachmentMeta(matched);
          attachmentIds = matched.map((a) => a.id);
        }
      } else if (msg.snapshotPreviewUrls && msg.snapshotPreviewUrls.length > 0) {
        imageUrls = msg.snapshotPreviewUrls;
        attachmentsMeta = msg.attachmentsMeta ?? [];
        attachmentIds = msg.attachmentIds ?? [];
      } else if (userAttachments.length > 0) {
        imageUrls = userAttachments.map((a) => a.dataUrl);
        attachmentsMeta = extractAttachmentMeta(userAttachments);
        attachmentIds = userAttachments.map((a) => a.id);
      }

      if (
        imageUrls.length === 0 &&
        liveTutorSettings.screenAwareness &&
        liveTutorSettings.screenConsentGranted
      ) {
        const snap =
          screenAwareness.lastSnapshot ||
          (await captureProAppViewport({
            pageRoute: currentRoute,
            pageTitle: pageTitleToUse,
          }).catch(() => null));
        if (snap) {
          imageUrls = [snap.imageDataUrl];
          attachmentsMeta = [{ id: 'viewport-snapshot', alt: 'Visible Pro screen snapshot' }];
        }
      }

      const result = await generateVisualRectifyApi({
        prompt: promptToUse,
        selectedText: selectedTextToUse,
        pageTitle: pageTitleToUse,
        sectionTitle: sectionTitleToUse,
        nearbyContext: nearbyContextToUse,
        imageUrl: imageUrls[0],
        imageUrls: imageUrls.length > 0 ? imageUrls : undefined,
        attachmentsMeta: attachmentsMeta.length > 0 ? attachmentsMeta : undefined,
        mode,
      });

      updateLiveTranscriptMessage(msg.id, {
        visualRectify: result,
        visualError: undefined,
        ...(attachmentIds.length > 0 ? { attachmentIds } : {}),
        ...(attachmentsMeta.length > 0 ? { attachmentsMeta } : {}),
        ...(imageUrls.length > 0 ? { snapshotPreviewUrls: imageUrls } : {}),
        ...(imageUrls[0] && result.highlights.length > 0
          ? { snapshotPreviewUrl: imageUrls[0] }
          : {}),
      });
    } catch (err) {
      const message = formatGeminiErrorMessage(err, 'Could not generate visual card right now.');
      updateLiveTranscriptMessage(msg.id, {
        visualError: {
          message,
          prompt: promptToUse,
          ...(mode ? { mode } : {}),
          messageId: msg.id,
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
      addToast({
        title: 'Retry required',
        description: message,
        tone: 'warning',
      });
    } finally {
      setVisualLoadingId(null);
    }
  };

  const statusBadgeText =
    connectionState === 'connected'
      ? 'Gemini Live Active'
      : connectionState === 'connecting'
        ? 'Connecting Voice...'
        : connectionState === 'reconnecting'
          ? 'Reconnecting...'
          : connectionState === 'error'
            ? 'Connection Issue'
            : 'Doubt & Live Ready';

  const containerClass =
    variant === 'drawer'
      ? 'flex flex-col h-full bg-white dark:bg-[#0D1425]'
      : 'max-w-4xl mx-auto px-3.5 sm:px-6 py-4 sm:py-6 flex flex-col min-h-[calc(100vh-140px)]';

  return (
    <div
      className={containerClass}
      data-no-capture={variant === 'drawer' ? 'true' : undefined}
      data-no-selection={variant === 'drawer' ? 'true' : undefined}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E7EBF3] dark:border-[#1E2B45]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#192D5A] dark:bg-[#315FE8] text-white">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-bold text-[#172033] dark:text-white truncate">
              Pro Live Vision Tutor
            </h2>
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#64748B] dark:text-slate-400">
              <span
                className={`h-2 w-2 rounded-full ${
                  connectionState === 'connected'
                    ? 'bg-emerald-500 animate-pulse'
                    : connectionState === 'error'
                      ? 'bg-rose-500'
                      : 'bg-[#315FE8]'
                }`}
              />
              <span>{statusBadgeText}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Sub-tabs: Chat vs Memory */}
          <div className="inline-flex rounded-xl border border-[#E7EBF3] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#131C31] p-0.5">
            <button
              type="button"
              onClick={() => setActiveSubTab('chat')}
              className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                activeSubTab === 'chat'
                  ? 'bg-white dark:bg-[#0D1425] text-[#172033] dark:text-white shadow-2xs'
                  : 'text-[#64748B] dark:text-slate-400'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Tutor</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('memory')}
              className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                activeSubTab === 'memory'
                  ? 'bg-white dark:bg-[#0D1425] text-[#172033] dark:text-white shadow-2xs'
                  : 'text-[#64748B] dark:text-slate-400'
              }`}
            >
              <Brain className="w-3.5 h-3.5" />
              <span>Memories</span>
              <span className="tabular-nums text-[10px] opacity-80">
                ({memories.length + pendingMemorySuggestions.length})
              </span>
            </button>
          </div>

          <select
            value={selectedVoice}
            onChange={(e) => setSelectedVoice(e.target.value as LiveVoiceName)}
            disabled={isConnected}
            aria-label="Tutor voice selection"
            className="min-h-[36px] rounded-xl border border-[#DCE3F0] dark:border-[#24324D] bg-white dark:bg-[#131C31] px-2 text-xs font-medium text-[#172033] dark:text-slate-100 disabled:opacity-50"
          >
            {LIVE_VOICE_OPTIONS.map((v) => (
              <option key={v} value={v}>
                {v} Voice
              </option>
            ))}
          </select>

          {liveTranscript.length > 0 && (
            <button
              type="button"
              onClick={() => {
                clearLiveTranscript();
                setActiveQuickDoubt(null);
              }}
              aria-label="Clear tutor session"
              title="New session"
              className="min-h-[36px] min-w-[36px] rounded-xl border border-[#DCE3F0] dark:border-[#24324D] text-[#64748B] hover:text-[#172033] dark:hover:text-white inline-flex items-center justify-center"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}

          {variant === 'drawer' && onExpandToPage && (
            <button
              type="button"
              onClick={onExpandToPage}
              aria-label="Continue in AI Study"
              title="Continue in AI Study"
              className="min-h-[36px] min-w-[36px] rounded-xl border border-[#DCE3F0] dark:border-[#24324D] text-[#64748B] hover:text-[#172033] dark:hover:text-white inline-flex items-center justify-center"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}

          {variant === 'drawer' && onCloseDrawer && (
            <button
              type="button"
              onClick={onCloseDrawer}
              aria-label="Close Live Tutor drawer"
              className="min-h-[36px] min-w-[36px] rounded-xl border border-[#DCE3F0] dark:border-[#24324D] text-[#64748B] hover:text-[#172033] dark:hover:text-white inline-flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Main Scrollable Area */}
      <div className="flex-1 min-h-0 overflow-y-auto py-3.5 space-y-3.5">
        {errorMessage && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200">
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={() => void handleStartLive()}
              className="min-h-[32px] px-3 rounded-lg bg-rose-700 text-white font-semibold"
            >
              Reconnect
            </button>
          </div>
        )}

        {screenAwareness.captureError && (
          <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
            {screenAwareness.captureError}
          </div>
        )}

        {activeSubTab === 'memory' ? (
          <MemoryPanel />
        ) : (
          <>
            {activeQuickDoubt && (
              <LiveContextCard
                context={activeQuickDoubt}
                isBusy={isSolvingText}
                onRunAction={handleQuickAction}
                onDismiss={() => setActiveQuickDoubt(null)}
              />
            )}

            <LiveTutorChat
              messages={liveTranscript}
              isSolvingText={isSolvingText}
              isTutorSpeaking={isTutorSpeaking}
              visualProgressStage={visualProgressStage}
              visualExplanationsEnabled={liveTutorSettings.visualExplanations}
              persistentMemoryEnabled={liveTutorSettings.persistentMemory}
              pendingSuggestions={pendingMemorySuggestions}
              isExtractingMemories={isExtractingMemories}
              hasUnextractedMemories={(() => {
                const finalized = liveTranscript.filter((m) => !m.isPartial && m.text.trim().length > 0);
                if (finalized.length < 2) return false;
                const key = `${finalized.length}:${finalized[finalized.length - 1]?.id ?? ''}`;
                return key !== lastExtractedTranscriptKey;
              })()}
              visualLoadingId={visualLoadingId}
              onVisualizeMessage={(m) => void handleVisualizeMessage(m)}
              onRetryVisual={(m) => void handleVisualizeMessage(m)}
              onSelectFollowUp={(q) => void runDoubtQuery({ question: q, source: 'text' })}
              onExtractMemories={() => void handleExtractMemories({ manual: true })}
              onApproveMemory={approveMemorySuggestion}
              onDismissMemory={dismissMemorySuggestion}
            />
          </>
        )}
      </div>

      {/* Bottom Controls (only on chat tab) */}
      {activeSubTab === 'chat' && (
        <LiveTutorControls
          connectionState={connectionState}
          liveVoiceEnabled={liveTutorSettings.liveVoice}
          isMicActive={isMicActive}
          isMicMuted={isMicMuted}
          isSpeakerMuted={isSpeakerMuted}
          isTutorSpeaking={isTutorSpeaking}
          micLevel={micLevel}
          micPermissionDenied={micPermissionDenied}
          screenAwarenessEnabled={liveTutorSettings.screenAwareness}
          isActivelySharing={screenAwareness.isActivelySharing}
          isScreenPaused={screenAwareness.isPaused}
          isCapturingScreen={screenAwareness.isCapturing}
          isSolvingText={isSolvingText}
          onStartLive={() => void handleStartLive()}
          onEndLive={() => void handleEndLive()}
          onToggleMicMute={toggleMicMute}
          onToggleSpeakerMute={toggleSpeakerMute}
          onToggleScreenAwareness={handleToggleScreenAwareness}
          onPauseScreen={screenAwareness.pauseSharing}
          onResumeScreen={screenAwareness.resumeSharing}
          onRefreshScreen={() => void screenAwareness.refreshSnapshot()}
          onSubmitText={(txt) => void runDoubtQuery({ question: txt, source: 'text' })}
        />
      )}
    </div>
  );
}
