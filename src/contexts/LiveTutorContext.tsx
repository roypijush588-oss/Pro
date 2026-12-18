import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { extractLearningMemories } from '../lib/gemini';
import { compressImageDataUrlForLive } from '../lib/imageUtils';
import { normalizeQuickDoubtAttachments } from '../lib/liveTutorHelpers';
import { useGeminiLive } from '../hooks/useGeminiLive';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useScreenAwareness } from '../hooks/useScreenAwareness';
import { extractVisibleScreenTextSummary } from '../services/screenContextService';
import { useStore } from '../store/useStore';
import { ScreenConsentModal } from '../components/liveTutor/ScreenConsentModal';
import { BottomSheet } from '../components/ui/Modal';
import { MemoryPanel } from '../components/liveTutor/MemoryPanel';
import type { QuickDoubtContext, ScreenSnapshotPayload } from '../types/liveTutor';

export type LiveVoiceName = 'Zephyr' | 'Kore' | 'Puck' | 'Charon' | 'Fenrir';
export const LIVE_VOICE_OPTIONS: readonly LiveVoiceName[] = [
  'Zephyr',
  'Kore',
  'Puck',
  'Charon',
  'Fenrir',
];

interface LiveTutorProviderProps {
  activeTab: string;
  activePageTitle: string;
  onNavigateToStudy: () => void;
  children: React.ReactNode;
}

export interface LiveTutorContextValue extends ReturnType<typeof useGeminiLive> {
  selectedVoice: LiveVoiceName;
  setSelectedVoice: (voice: LiveVoiceName) => void;
  activeRoute: string;
  activePageTitle: string;
  isLiveActiveOrConnecting: boolean;
  screenAwareness: {
    isActivelySharing: boolean;
    isPaused: boolean;
    isCapturing: boolean;
    lastSnapshot: ScreenSnapshotPayload | null;
    captureError: string | null;
    pauseSharing: () => void;
    resumeSharing: () => void;
    refreshSnapshot: () => Promise<ScreenSnapshotPayload | null>;
  };
  startLive: (options?: {
    enableMic?: boolean;
    customPageTitle?: string;
    scope?: 'ask_pro' | 'study' | 'note';
    miniChatSessionId?: string;
    quickDoubt?: QuickDoubtContext | null;
  }) => Promise<void>;
  endLive: () => Promise<void>;
  toggleScreenAwareness: () => void;
  openConsentModal: () => void;
  isMemoryModalOpen: boolean;
  setIsMemoryModalOpen: (open: boolean) => void;
  isExtractingMemories: boolean;
  extractMemoriesFromTranscript: (
    subjectHint?: string,
    options?: { manual?: boolean }
  ) => Promise<void>;
  navigateToStudy: () => void;
}

const LiveTutorContext = createContext<LiveTutorContextValue | null>(null);

export function LiveTutorProvider({
  activeTab,
  activePageTitle,
  onNavigateToStudy,
  children,
}: LiveTutorProviderProps) {
  const isOnline = useOnlineStatus();
  const liveTutorSettings = useStore((s) => s.liveTutorSettings);
  const setLiveTutorSetting = useStore((s) => s.setLiveTutorSetting);
  const activeQuickDoubt = useStore((s) => s.activeQuickDoubt);
  const liveTranscript = useStore((s) => s.liveTranscript);
  const lastExtractedTranscriptKey = useStore((s) => s.lastExtractedTranscriptKey);
  const setLastExtractedTranscriptKey = useStore((s) => s.setLastExtractedTranscriptKey);
  const addMemories = useStore((s) => s.addMemories);
  const addToast = useStore((s) => s.addToast);

  const [selectedVoice, setSelectedVoice] = useState<LiveVoiceName>('Zephyr');
  const [isConsentModalOpen, setIsConsentModalOpen] = useState(false);
  const [isMemoryModalOpen, setIsMemoryModalOpen] = useState(false);
  const [isExtractingMemories, setIsExtractingMemories] = useState(false);

  const live = useGeminiLive();
  const {
    connectionState,
    isConnected,
    isConnecting,
    prepareAudioPlayback,
    startSession,
    endSession,
    sendVideoFrame,
    sendContextUpdate,
  } = live;

  const screenAwareness = useScreenAwareness({
    enabled: liveTutorSettings.screenAwareness,
    consentGranted: liveTutorSettings.screenConsentGranted,
    sessionActive: isConnected,
    pageRoute: activeTab,
    pageTitle: activePageTitle,
    intervalMs: 3000,
    onFrameCaptured: sendVideoFrame,
  });

  // Sync active Pro route/page metadata and selected Quick Doubt image automatically into live session
  const prevContextSigRef = useRef('');
  useEffect(() => {
    if (!isConnected) {
      prevContextSigRef.current = '';
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        const summary = extractVisibleScreenTextSummary();
        const normalizedAttachments = normalizeQuickDoubtAttachments(activeQuickDoubt);
        const attachmentSig = normalizedAttachments
          .map((a) => `${a.id}:${a.alt ?? ''}:${a.dataUrl.length}:${a.dataUrl.slice(0, 16)}:${a.dataUrl.slice(-16)}`)
          .join(',');
        const sig = [
          activeTab,
          activePageTitle,
          activeQuickDoubt === null ? 'NONE' : activeQuickDoubt?.id ?? '',
          attachmentSig,
          liveTutorSettings.screenAwareness ? '1' : '0',
          liveTutorSettings.visualExplanations ? '1' : '0',
          summary.visibleHeading,
        ].join('|');
        if (sig === prevContextSigRef.current) return;
        prevContextSigRef.current = sig;

        const compressedAttachments =
          normalizedAttachments.length > 0
            ? await Promise.all(
                normalizedAttachments.map(async (att) => ({
                  id: att.id,
                  ...(att.alt ? { alt: att.alt } : {}),
                  dataUrl: await compressImageDataUrlForLive(att.dataUrl),
                }))
              )
            : [];
        if (cancelled) return;

        sendContextUpdate({
          screenAwarenessEnabled: liveTutorSettings.screenAwareness,
          visualExplanationsEnabled: liveTutorSettings.visualExplanations,
          quickDoubt: activeQuickDoubt,
          compressedRelatedImageDataUrl: compressedAttachments[0]?.dataUrl,
          compressedAttachments,
          screenMeta: {
            pageRoute: activeTab,
            pageTitle: activePageTitle,
            visibleHeading: summary.visibleHeading,
            visibleTextSummary: summary.visibleTextSummary,
          },
        });
      })();
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    activePageTitle,
    activeQuickDoubt,
    activeTab,
    isConnected,
    liveTutorSettings.screenAwareness,
    liveTutorSettings.visualExplanations,
    sendContextUpdate,
  ]);

  const toggleScreenAwareness = useCallback(() => {
    if (!liveTutorSettings.screenAwareness) {
      if (!liveTutorSettings.screenConsentGranted) {
        setIsConsentModalOpen(true);
        return;
      }
      setLiveTutorSetting('screenAwareness', true);
    } else {
      setLiveTutorSetting('screenAwareness', false);
    }
  }, [liveTutorSettings.screenAwareness, liveTutorSettings.screenConsentGranted, setLiveTutorSetting]);

  const handleAcceptConsent = useCallback(() => {
    setLiveTutorSetting('screenConsentGranted', true);
    setLiveTutorSetting('screenAwareness', true);
    setIsConsentModalOpen(false);
  }, [setLiveTutorSetting]);

  const extractMemoriesFromTranscript = useCallback(
    async (subjectHint?: string, options?: { manual?: boolean }) => {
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
          subjectHint: activeQuickDoubt?.subjectHint || subjectHint,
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
      isExtractingMemories,
      lastExtractedTranscriptKey,
      liveTranscript,
      liveTutorSettings.persistentMemory,
      setLastExtractedTranscriptKey,
    ]
  );

  const startLive = useCallback(
    async (options?: {
      enableMic?: boolean;
      customPageTitle?: string;
      scope?: 'ask_pro' | 'study' | 'note';
      miniChatSessionId?: string;
      quickDoubt?: QuickDoubtContext | null;
    }) => {
      // Unlock playback synchronously BEFORE any checks or awaits
      prepareAudioPlayback();

      if (!isOnline) {
        addToast({
          title: "You're offline",
          description: 'Gemini Live Voice requires an internet connection.',
          tone: 'warning',
        });
        return;
      }
      if (!liveTutorSettings.liveVoice) {
        addToast({
          title: 'Live Voice is turned off',
          description: 'Enable Live Voice in Settings to start spoken Gemini Live tutoring.',
          tone: 'info',
        });
        return;
      }

      const targetQuickDoubt =
        options?.quickDoubt !== undefined ? options.quickDoubt : activeQuickDoubt;
      const summary = extractVisibleScreenTextSummary();
      const rawAttachments = normalizeQuickDoubtAttachments(targetQuickDoubt);
      const compressedAttachments =
        rawAttachments.length > 0
          ? await Promise.all(
              rawAttachments.map(async (att) => ({
                id: att.id,
                ...(att.alt ? { alt: att.alt } : {}),
                dataUrl: await compressImageDataUrlForLive(att.dataUrl),
              }))
            )
          : [];

      await startSession({
        voiceName: selectedVoice,
        quickDoubt: targetQuickDoubt,
        compressedRelatedImageDataUrl: compressedAttachments[0]?.dataUrl,
        compressedAttachments,
        voiceSessionScope: options?.scope ?? (activeTab === 'study' ? 'study' : 'ask_pro'),
        miniChatSessionId: options?.miniChatSessionId ?? targetQuickDoubt?.id,
        screenMeta: {
          pageRoute: activeTab,
          pageTitle: options?.customPageTitle || activePageTitle,
          visibleHeading: summary.visibleHeading,
          visibleTextSummary: summary.visibleTextSummary,
        },
        enableMic: options?.enableMic !== false,
      });
    },
    [
      activePageTitle,
      activeQuickDoubt,
      activeTab,
      addToast,
      isOnline,
      liveTutorSettings.liveVoice,
      prepareAudioPlayback,
      selectedVoice,
      startSession,
    ]
  );

  const endLive = useCallback(async () => {
    await endSession();
    if (liveTutorSettings.persistentMemory && liveTranscript.length >= 3) {
      void extractMemoriesFromTranscript();
    }
  }, [
    endSession,
    extractMemoriesFromTranscript,
    liveTranscript.length,
    liveTutorSettings.persistentMemory,
  ]);

  const value: LiveTutorContextValue = useMemo(
    () => ({
      ...live,
      selectedVoice,
      setSelectedVoice,
      activeRoute: activeTab,
      activePageTitle,
      isLiveActiveOrConnecting:
        isConnected || isConnecting || connectionState === 'error',
      screenAwareness,
      startLive,
      endLive,
      toggleScreenAwareness,
      openConsentModal: () => setIsConsentModalOpen(true),
      isMemoryModalOpen,
      setIsMemoryModalOpen,
      isExtractingMemories,
      extractMemoriesFromTranscript,
      navigateToStudy: onNavigateToStudy,
    }),
    [
      activePageTitle,
      activeTab,
      connectionState,
      endLive,
      extractMemoriesFromTranscript,
      isConnected,
      isConnecting,
      isExtractingMemories,
      isMemoryModalOpen,
      live,
      onNavigateToStudy,
      screenAwareness,
      selectedVoice,
      startLive,
      toggleScreenAwareness,
    ]
  );

  return (
    <LiveTutorContext.Provider value={value}>
      {children}

      <BottomSheet
        isOpen={isMemoryModalOpen}
        onClose={() => setIsMemoryModalOpen(false)}
        title="Pro Learning Memory"
        description="Inspect, approve, edit, export, or clear saved learning facts."
        maxWidthClass="sm:max-w-lg"
      >
        <MemoryPanel />
      </BottomSheet>

      <ScreenConsentModal
        isOpen={isConsentModalOpen}
        onAccept={handleAcceptConsent}
        onDecline={() => setIsConsentModalOpen(false)}
      />
    </LiveTutorContext.Provider>
  );
}

export function useLiveTutor(): LiveTutorContextValue {
  const ctx = useContext(LiveTutorContext);
  if (!ctx) {
    throw new Error('useLiveTutor must be used inside LiveTutorProvider.');
  }
  return ctx;
}
