import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Brain,
  Maximize2,
  MessageSquare,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { useGeminiLive } from '../../hooks/useGeminiLive';
import { useScreenAwareness } from '../../hooks/useScreenAwareness';
import {
  extractLearningMemories,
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
import type {
  LiveTranscriptMessage,
  QuickDoubtActionKind,
} from '../../types/liveTutor';
import { LiveContextCard } from './LiveContextCard';
import { LiveTutorChat } from './LiveTutorChat';
import { LiveTutorControls } from './LiveTutorControls';
import { MemoryPanel } from './MemoryPanel';
import { ScreenConsentModal } from './ScreenConsentModal';

interface LiveTutorViewProps {
  variant?: 'page' | 'drawer';
  currentRoute?: string;
  currentPageTitle?: string;
  onCloseDrawer?: () => void;
  onExpandToPage?: () => void;
}

const VOICE_OPTIONS = ['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir'] as const;

export function LiveTutorView({
  variant = 'drawer',
  currentRoute = 'study',
  currentPageTitle = 'AI Study',
  onCloseDrawer,
  onExpandToPage,
}: LiveTutorViewProps) {
  const liveTutorSettings = useStore((s) => s.liveTutorSettings);
  const setLiveTutorSetting = useStore((s) => s.setLiveTutorSetting);
  const activeQuickDoubt = useStore((s) => s.activeQuickDoubt);
  const setActiveQuickDoubt = useStore((s) => s.setActiveQuickDoubt);
  const liveTranscript = useStore((s) => s.liveTranscript);
  const addLiveTranscriptMessage = useStore((s) => s.addLiveTranscriptMessage);
  const updateLiveTranscriptMessage = useStore((s) => s.updateLiveTranscriptMessage);
  const clearLiveTranscript = useStore((s) => s.clearLiveTranscript);
  const memories = useStore((s) => s.memories);
  const pendingMemorySuggestions = useStore((s) => s.pendingMemorySuggestions);
  const lastExtractedTranscriptKey = useStore((s) => s.lastExtractedTranscriptKey);
  const setLastExtractedTranscriptKey = useStore((s) => s.setLastExtractedTranscriptKey);
  const addMemories = useStore((s) => s.addMemories);
  const approveMemorySuggestion = useStore((s) => s.approveMemorySuggestion);
  const dismissMemorySuggestion = useStore((s) => s.dismissMemorySuggestion);
  const touchMemoriesUsed = useStore((s) => s.touchMemoriesUsed);
  const recordStudyActivity = useStore((s) => s.recordStudyActivity);
  const addToast = useStore((s) => s.addToast);

  const [activeSubTab, setActiveSubTab] = useState<'chat' | 'memory'>('chat');
  const [selectedVoice, setSelectedVoice] = useState<string>('Zephyr');
  const [isConsentModalOpen, setIsConsentModalOpen] = useState(false);
  const [isSolvingText, setIsSolvingText] = useState(false);
  const [visualLoadingId, setVisualLoadingId] = useState<string | null>(null);
  const [isExtractingMemories, setIsExtractingMemories] = useState(false);

  const {
    connectionState,
    isConnected,
    isMicActive,
    isMicMuted,
    isSpeakerMuted,
    isTutorSpeaking,
    micLevel,
    micPermissionDenied,
    errorMessage,
    startSession,
    endSession,
    toggleMicMute,
    toggleSpeakerMute,
    sendTextMessage,
    sendVideoFrame,
    sendContextUpdate,
  } = useGeminiLive();

  const screenAwareness = useScreenAwareness({
    enabled: liveTutorSettings.screenAwareness,
    consentGranted: liveTutorSettings.screenConsentGranted,
    sessionActive: isConnected,
    pageRoute: currentRoute,
    pageTitle: currentPageTitle,
    intervalMs: 3000,
    onFrameCaptured: (snapshot) => {
      sendVideoFrame(snapshot);
    },
  });

  // Notify an active Live Voice session whenever Quick Doubt or Screen Awareness settings update
  const prevDoubtIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isConnected) {
      prevDoubtIdRef.current = activeQuickDoubt?.id ?? null;
      return;
    }
    const nextDoubtId = activeQuickDoubt?.id ?? null;
    if (nextDoubtId !== prevDoubtIdRef.current) {
      prevDoubtIdRef.current = nextDoubtId;
      sendContextUpdate({
        screenAwarenessEnabled: liveTutorSettings.screenAwareness,
        visualExplanationsEnabled: liveTutorSettings.visualExplanations,
        quickDoubt: activeQuickDoubt,
      });
    }
  }, [
    activeQuickDoubt,
    isConnected,
    liveTutorSettings.screenAwareness,
    liveTutorSettings.visualExplanations,
    sendContextUpdate,
  ]);

  useEffect(() => {
    if (!isConnected) return;
    sendContextUpdate({
      screenAwarenessEnabled: liveTutorSettings.screenAwareness,
      visualExplanationsEnabled: liveTutorSettings.visualExplanations,
    });
  }, [
    isConnected,
    liveTutorSettings.screenAwareness,
    liveTutorSettings.visualExplanations,
    sendContextUpdate,
  ]);

  const handleToggleScreenAwareness = () => {
    if (!liveTutorSettings.screenAwareness) {
      if (!liveTutorSettings.screenConsentGranted) {
        setIsConsentModalOpen(true);
        return;
      }
      setLiveTutorSetting('screenAwareness', true);
    } else {
      setLiveTutorSetting('screenAwareness', false);
    }
  };

  const handleAcceptConsent = () => {
    setLiveTutorSetting('screenConsentGranted', true);
    setLiveTutorSetting('screenAwareness', true);
    setIsConsentModalOpen(false);
  };

  const handleStartLive = async () => {
    const summary = extractVisibleScreenTextSummary();
    await startSession({
      voiceName: selectedVoice,
      quickDoubt: activeQuickDoubt,
      screenMeta: {
        pageRoute: currentRoute,
        pageTitle: currentPageTitle,
        visibleHeading: summary.visibleHeading,
        visibleTextSummary: summary.visibleTextSummary,
      },
      enableMic: true,
    });
  };

  const handleExtractMemories = useCallback(
    async (options?: { manual?: boolean }) => {
      if (!liveTutorSettings.persistentMemory || isExtractingMemories) {
        return;
      }
      const finalized = liveTranscript.filter((m) => !m.isPartial && m.text.trim().length > 0);
      if (finalized.length < 2) {
        return;
      }
      const transcriptKey = `${finalized.length}:${finalized[finalized.length - 1]?.id ?? ''}`;
      if (!options?.manual && transcriptKey === lastExtractedTranscriptKey) {
        return;
      }

      setIsExtractingMemories(true);
      try {
        const summaryText = finalized
          .slice(-14)
          .map((m) => `${m.role === 'user' ? 'Student' : 'Tutor'}: ${m.text}`)
          .join('\n');
        const extracted = await extractLearningMemories({
          conversationSummary: summaryText,
          subjectHint: activeQuickDoubt?.subjectHint || currentPageTitle,
        });
        setLastExtractedTranscriptKey(transcriptKey);

        if (extracted.length > 0) {
          const addedCount = addMemories(extracted, {
            respectDismissed: !options?.manual,
          });
          if (addedCount > 0) {
            addToast({
              title: `Saved ${addedCount} learning memor${addedCount > 1 ? 'ies' : 'y'}`,
              description: 'Pro will use this automatically in future sessions.',
              tone: 'success',
            });
          } else if (options?.manual) {
            addToast({
              title: 'Learning memory is already up to date',
              tone: 'info',
            });
          }
        } else if (options?.manual) {
          addToast({
            title: 'No new durable memories found',
            description: 'Your saved learning memory is already up to date.',
            tone: 'info',
          });
        }
      } catch {
        if (options?.manual) {
          addToast({
            title: 'Could not extract memories right now',
            tone: 'warning',
          });
        }
      } finally {
        setIsExtractingMemories(false);
      }
    },
    [
      activeQuickDoubt?.subjectHint,
      addMemories,
      addToast,
      currentPageTitle,
      isExtractingMemories,
      lastExtractedTranscriptKey,
      liveTranscript,
      liveTutorSettings.persistentMemory,
      setLastExtractedTranscriptKey,
    ]
  );

  const handleEndLive = async () => {
    await endSession();
    if (liveTutorSettings.persistentMemory && liveTranscript.length >= 3) {
      void handleExtractMemories();
    }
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

      let contextImageUrl = activeQuickDoubt?.relatedImageDataUrl;
      if (
        !contextImageUrl &&
        liveTutorSettings.screenAwareness &&
        liveTutorSettings.screenConsentGranted
      ) {
        const snap = await captureProAppViewport({
          pageRoute: currentRoute,
          pageTitle: currentPageTitle,
        }).catch(() => null);
        if (snap) {
          contextImageUrl = snap.imageDataUrl;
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
        imageUrl: contextImageUrl,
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
        ...(contextImageUrl && res.visualRectify?.highlights.length
          ? { snapshotPreviewUrl: contextImageUrl }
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
    setVisualLoadingId(msg.id);
    try {
      let imageUrl: string | undefined = activeQuickDoubt?.relatedImageDataUrl;
      if (
        !imageUrl &&
        liveTutorSettings.screenAwareness &&
        liveTutorSettings.screenConsentGranted
      ) {
        const snap =
          screenAwareness.lastSnapshot ||
          (await captureProAppViewport({
            pageRoute: currentRoute,
            pageTitle: currentPageTitle,
          }).catch(() => null));
        if (snap) imageUrl = snap.imageDataUrl;
      }

      const result = await generateVisualRectifyApi({
        prompt: `Create a visual explanation or step-by-step rectification for this concept:\n${msg.text.slice(0, 1200)}`,
        selectedText: activeQuickDoubt?.selectedText,
        pageTitle: activeQuickDoubt?.pageTitle || currentPageTitle,
        sectionTitle: activeQuickDoubt?.sectionTitle,
        nearbyContext: activeQuickDoubt?.nearbyContext,
        imageUrl,
      });

      updateLiveTranscriptMessage(msg.id, {
        visualRectify: result,
        ...(imageUrl && result.highlights.length > 0 ? { snapshotPreviewUrl: imageUrl } : {}),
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
            onChange={(e) => setSelectedVoice(e.target.value)}
            disabled={isConnected}
            aria-label="Tutor voice selection"
            className="min-h-[36px] rounded-xl border border-[#DCE3F0] dark:border-[#24324D] bg-white dark:bg-[#131C31] px-2 text-xs font-medium text-[#172033] dark:text-slate-100 disabled:opacity-50"
          >
            {VOICE_OPTIONS.map((v) => (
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

      <ScreenConsentModal
        isOpen={isConsentModalOpen}
        onAccept={handleAcceptConsent}
        onDecline={() => setIsConsentModalOpen(false)}
      />
    </div>
  );
}
