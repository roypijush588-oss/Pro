import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowUp,
  AudioLines,
  Check,
  Copy,
  Eye,
  EyeOff,
  ImagePlus,
  Layers,
  Loader2,
  Mic,
  MicOff,
  Minus,
  PhoneOff,
  RefreshCw,
  Square,
  SquarePen,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  formatGeminiErrorMessage,
  generateSpeech,
  generateVisualRectify as generateVisualRectifyApi,
  solveLiveDoubt,
  transcribeAudio,
} from '../../lib/gemini';
import { MAX_UPLOAD_IMAGES, prepareMultipleImageDataUrls } from '../../lib/imageUtils';
import {
  buildUnifiedAskProTimeline,
  extractAttachmentMeta,
  formatVisualProgressLabel,
  normalizeQuickDoubtAttachments,
} from '../../lib/liveTutorHelpers';
import {
  base64WavToObjectUrl,
  prepareTextForSpeech,
  splitTextIntoSpeechChunks,
} from '../../lib/speechText';
import { useLiveTutor } from '../../contexts/LiveTutorContext';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { formatMemoriesForPrompt, retrieveRelevantMemories } from '../../services/memoryService';
import { captureProAppViewport, extractVisibleScreenTextSummary } from '../../services/screenContextService';
import { useStore } from '../../store/useStore';
import type {
  LiveTranscriptMessage,
  QuickDoubtActionKind,
  QuickDoubtAttachment,
  QuickDoubtContext,
  VisualRectifyMode,
} from '../../types/liveTutor';
import { MathContent } from '../MathContent';
import { GeminiOrb, type GeminiOrbVisualState } from './GeminiOrb';
import { VisualExplanationCard } from './VisualExplanationCard';

interface AskProMiniChatProps {
  currentRoute: string;
  currentPageTitle: string;
}

const MINI_QUICK_ACTIONS: Array<{
  action: QuickDoubtActionKind;
  label: string;
}> = [
  { action: 'explain_simply', label: 'Explain Simply' },
  { action: 'step_by_step', label: 'Step by Step' },
  { action: 'give_example', label: 'Example' },
  { action: 'with_diagram', label: 'Diagram' },
  { action: 'check_understanding', label: 'Check Me' },
];

const DOT_SIZE = 44;
const DOT_MARGIN_X = 16;
const DOT_MIN_Y = 68;
const DOT_BOTTOM_RESERVE = 78;
const DRAG_THRESHOLD_PX = 6;

function clampDotPosition(x: number, y: number): { x: number; y: number } {
  if (typeof window === 'undefined') return { x, y };
  const maxX = Math.max(DOT_MARGIN_X, window.innerWidth - DOT_SIZE - DOT_MARGIN_X);
  const maxY = Math.max(DOT_MIN_Y, window.innerHeight - DOT_SIZE - DOT_BOTTOM_RESERVE);
  return {
    x: Math.min(Math.max(DOT_MARGIN_X, x), maxX),
    y: Math.min(Math.max(DOT_MIN_Y, y), maxY),
  };
}

function getDefaultDotPosition(): { x: number; y: number } {
  if (typeof window === 'undefined') return { x: 330, y: 560 };
  return clampDotPosition(window.innerWidth - DOT_SIZE - 16, window.innerHeight - 124);
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not process recorded audio.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

export { buildUnifiedAskProTimeline };

function mapTutorStateToOrb(
  state: ReturnType<typeof useLiveTutor>['tutorActivityState']
): GeminiOrbVisualState {
  switch (state) {
    case 'connecting':
    case 'reconnecting':
      return 'connecting';
    case 'understanding_context':
      return 'understanding';
    case 'preparing_visual':
    case 'generating_diagram':
      return 'preparing_visual';
    case 'visual_ready':
      return 'visual_ready';
    case 'speaking':
      return 'speaking';
    case 'thinking':
      return 'thinking';
    case 'listening':
      return 'listening';
    case 'muted':
      return 'muted';
    case 'error':
      return 'error';
    default:
      return 'idle';
  }
}

function getVoiceProStatusText(
  state: ReturnType<typeof useLiveTutor>['tutorActivityState'],
  isMicActive: boolean,
  micPermissionDenied: boolean
): string {
  switch (state) {
    case 'connecting':
      return 'Connecting Voice Pro...';
    case 'reconnecting':
      return 'Reconnecting Voice Pro...';
    case 'understanding_context':
      return 'Understanding selected content...';
    case 'preparing_visual':
      return 'Preparing your visual explanation...';
    case 'generating_diagram':
      return 'Generating diagram...';
    case 'visual_ready':
      return 'Visual explanation ready';
    case 'speaking':
      return 'Voice Pro is speaking';
    case 'thinking':
      return 'Voice Pro is thinking...';
    case 'muted':
      return micPermissionDenied || !isMicActive ? 'Mic unavailable' : 'Mic muted';
    case 'error':
      return 'Voice Pro disconnected';
    case 'listening':
      return 'Voice Pro · Listening';
    default:
      return 'Voice Pro';
  }
}

export function AskProMiniChat({
  currentRoute,
  currentPageTitle,
}: AskProMiniChatProps) {
  const miniChatState = useStore((s) => s.miniChatState);
  const miniChatMessages = useStore((s) => s.miniChatMessages);
  const activeQuickDoubt = useStore((s) => s.activeQuickDoubt);
  const setActiveQuickDoubt = useStore((s) => s.setActiveQuickDoubt);
  const minimizeAskProMiniChat = useStore((s) => s.minimizeAskProMiniChat);
  const reopenAskProMiniChat = useStore((s) => s.reopenAskProMiniChat);
  const dismissAskProMiniChat = useStore((s) => s.dismissAskProMiniChat);
  const openAskProMiniChat = useStore((s) => s.openAskProMiniChat);
  const addMiniChatMessage = useStore((s) => s.addMiniChatMessage);
  const updateMiniChatMessage = useStore((s) => s.updateMiniChatMessage);
  const liveTutorSettings = useStore((s) => s.liveTutorSettings);
  const liveTranscript = useStore((s) => s.liveTranscript);
  const updateLiveTranscriptMessage = useStore((s) => s.updateLiveTranscriptMessage);
  const memories = useStore((s) => s.memories);
  const touchMemoriesUsed = useStore((s) => s.touchMemoriesUsed);
  const recordStudyActivity = useStore((s) => s.recordStudyActivity);
  const addToast = useStore((s) => s.addToast);
  const isOnline = useOnlineStatus();

  const {
    connectionState,
    tutorActivityState,
    isConnected: isLiveConnected,
    isConnecting: isLiveConnecting,
    isMicActive,
    isMicMuted,
    isSpeakerMuted,
    visualProgressStage,
    visualStatusLabel,
    syncedTutorAttachmentIds,
    clearVisualError,
    micLevel,
    outputLevel,
    micPermissionDenied,
    errorMessage: liveErrorMessage,
    startLive,
    endLive,
    toggleMicMute,
    toggleSpeakerMute,
    toggleScreenAwareness,
    sendTextMessage: sendLiveTextMessage,
  } = useLiveTutor();

  const isLiveActiveOrConnecting =
    isLiveConnected || isLiveConnecting || connectionState === 'error';

  const [inputText, setInputText] = useState('');
  const [isSolving, setIsSolving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [visualLoadingId, setVisualLoadingId] = useState<string | null>(null);
  const imageFileInputRef = useRef<HTMLInputElement>(null);

  // Per-message natural speech playback
  const [playingAudioMsgId, setPlayingAudioMsgId] = useState<string | null>(null);
  const [generatingAudioMsgId, setGeneratingAudioMsgId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioObjectUrlRef = useRef<string | null>(null);
  const playbackSessionRef = useRef(0);

  // Voice dictation inside mini-chat
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const discardRecordingRef = useRef(false);

  // Floating dot drag state
  const [dotPos, setDotPos] = useState<{ x: number; y: number }>(getDefaultDotPosition);
  const [isDraggingDot, setIsDraggingDot] = useState(false);
  const [isOverDismissZone, setIsOverDismissZone] = useState(false);
  const isOverDismissZoneRef = useRef(false);
  const dragInfoRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startDotX: number;
    startDotY: number;
    moved: boolean;
  } | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lastAutoExplainedIdRef = useRef<string | null>(null);

  const stopAudioPlayback = useCallback(() => {
    playbackSessionRef.current += 1;
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    if (audioObjectUrlRef.current) {
      URL.revokeObjectURL(audioObjectUrlRef.current);
      audioObjectUrlRef.current = null;
    }
    setGeneratingAudioMsgId(null);
    setPlayingAudioMsgId(null);
  }, []);

  const cleanupRecordingResources = useCallback(() => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    audioChunksRef.current = [];
    setIsRecording(false);
    setRecordingSeconds(0);
  }, []);

  useEffect(() => {
    return () => {
      stopAudioPlayback();
      discardRecordingRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      cleanupRecordingResources();
    };
  }, [cleanupRecordingResources, stopAudioPlayback]);

  // Unify Ask Pro text messages and Voice Pro turns for this session chronologically
  const unifiedMessages = useMemo(
    () => buildUnifiedAskProTimeline(miniChatMessages, liveTranscript, activeQuickDoubt?.id),
    [activeQuickDoubt?.id, liveTranscript, miniChatMessages]
  );

  // Derive normalized attached image list from QuickDoubt context (preserving IDs and descriptions)
  const attachedImages = useMemo(
    () => normalizeQuickDoubtAttachments(activeQuickDoubt, MAX_UPLOAD_IMAGES),
    [activeQuickDoubt]
  );

  // Reset error & adjust scroll when opening mini-chat
  useEffect(() => {
    if (miniChatState === 'open') {
      setErrorMsg(null);
      window.setTimeout(() => {
        textareaRef.current?.focus();
      }, 90);
    }
  }, [miniChatState]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || miniChatState !== 'open') return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [unifiedMessages, isSolving, visualProgressStage, miniChatState]);

  // Auto-resize mini-chat textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = '38px';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 38), 104);
    el.style.height = `${nextHeight}px`;
  }, [inputText]);

  // Escape minimizes the mini-chat modal into the floating dot
  useEffect(() => {
    if (miniChatState !== 'open') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        minimizeAskProMiniChat();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [miniChatState, minimizeAskProMiniChat]);

  // Keep floating dot within viewport on window resize
  useEffect(() => {
    const handleResize = () => {
      setDotPos((prev) => clampDotPosition(prev.x, prev.y));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const checkNearDismissZone = useCallback((dotX: number, dotY: number): boolean => {
    if (typeof window === 'undefined') return false;
    const dotCenterX = dotX + DOT_SIZE / 2;
    const dotCenterY = dotY + DOT_SIZE / 2;
    const zoneCenterX = window.innerWidth / 2;
    const zoneCenterY = window.innerHeight - (window.innerWidth >= 640 ? 48 : 96);
    return Math.abs(dotCenterX - zoneCenterX) < 88 && Math.abs(dotCenterY - zoneCenterY) < 56;
  }, []);

  const handleDotPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragInfoRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startDotX: dotPos.x,
      startDotY: dotPos.y,
      moved: false,
    };
  };

  const handleDotPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const info = dragInfoRef.current;
    if (!info || info.pointerId !== e.pointerId) return;

    const dx = e.clientX - info.startClientX;
    const dy = e.clientY - info.startClientY;
    if (!info.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) {
      return;
    }

    if (!info.moved) {
      info.moved = true;
      setIsDraggingDot(true);
    }

    const next = clampDotPosition(info.startDotX + dx, info.startDotY + dy);
    const overDismiss = checkNearDismissZone(next.x, next.y);
    isOverDismissZoneRef.current = overDismiss;
    setDotPos(next);
    setIsOverDismissZone(overDismiss);
  };

  const finishDotPointer = (e: React.PointerEvent<HTMLButtonElement>, cancelled = false) => {
    const info = dragInfoRef.current;
    if (!info || info.pointerId !== e.pointerId) return;

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    const wasMoved = info.moved;
    const shouldDismiss = !cancelled && wasMoved && isOverDismissZoneRef.current;
    dragInfoRef.current = null;
    isOverDismissZoneRef.current = false;
    setIsDraggingDot(false);
    setIsOverDismissZone(false);

    if (shouldDismiss) {
      dismissAskProMiniChat();
      return;
    }

    if (!cancelled && !wasMoved) {
      reopenAskProMiniChat();
    }
  };

  const runMiniDoubtQuery = useCallback(
    async (params: {
      question: string;
      action?: QuickDoubtActionKind;
      hideUserMessage?: boolean;
    }) => {
      const trimmed = params.question.trim();
      if (!trimmed || isSolving) return;

      if (!isOnline) {
        setErrorMsg("You're offline. Connect to the internet to ask Pro.");
        return;
      }

      setErrorMsg(null);
      const targetContextId = activeQuickDoubt?.id ?? null;
      const selectedText =
        activeQuickDoubt?.selectedText ||
        extractVisibleScreenTextSummary().visibleTextSummary ||
        trimmed;

      if (!params.hideUserMessage) {
        const userMsg: LiveTranscriptMessage = {
          id: `mini-u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'user',
          text: trimmed,
          timestamp: Date.now(),
          source: params.action ? 'quick_doubt' : 'text',
          ...(targetContextId ? { miniChatSessionId: targetContextId } : {}),
        };
        addMiniChatMessage(userMsg);
      }
      setIsSolving(true);

      try {
        const relevant = liveTutorSettings.persistentMemory
          ? retrieveRelevantMemories(memories, {
              queryText: `${trimmed} ${selectedText}`,
              subject: activeQuickDoubt?.subjectHint,
              topic: activeQuickDoubt?.sectionTitle || activeQuickDoubt?.pageTitle || currentPageTitle,
              limit: 4,
            })
          : [];
        if (relevant.length > 0) {
          touchMemoriesUsed(relevant.map((m) => m.id));
        }

        const userAttachments = normalizeQuickDoubtAttachments(activeQuickDoubt, MAX_UPLOAD_IMAGES);
        let contextImageUrls = userAttachments.map((a) => a.dataUrl);
        let contextAttachmentsMeta = extractAttachmentMeta(userAttachments);
        if (
          contextImageUrls.length === 0 &&
          liveTutorSettings.screenAwareness &&
          liveTutorSettings.screenConsentGranted
        ) {
          const snap = await captureProAppViewport({
            pageRoute: activeQuickDoubt?.pageRoute || currentRoute,
            pageTitle: activeQuickDoubt?.pageTitle || currentPageTitle,
          }).catch(() => null);
          if (snap) {
            contextImageUrls = [snap.imageDataUrl];
            contextAttachmentsMeta = [{ id: 'viewport-snapshot', alt: 'Visible Pro screen snapshot' }];
          }
        }

        const res = await solveLiveDoubt({
          selectedText,
          question: trimmed,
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

        if ((useStore.getState().activeQuickDoubt?.id ?? null) !== targetContextId) {
          return;
        }

        addMiniChatMessage({
          id: `mini-m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'model',
          text: res.reply,
          timestamp: Date.now(),
          source: params.action ? 'quick_doubt' : 'text',
          ...(targetContextId ? { miniChatSessionId: targetContextId } : {}),
          ...(res.visualRectify ? { visualRectify: res.visualRectify } : {}),
          ...(Array.isArray(res.followUps) && res.followUps.length > 0
            ? { followUps: res.followUps }
            : {}),
          ...(userAttachments.length > 0
            ? {
                attachmentIds: userAttachments.map((a) => a.id),
                attachmentsMeta: extractAttachmentMeta(userAttachments),
                snapshotPreviewUrls: userAttachments.map((a) => a.dataUrl),
              }
            : {}),
          ...(userAttachments[0]?.dataUrl && res.visualRectify?.highlights.length
            ? { snapshotPreviewUrl: userAttachments[0].dataUrl }
            : {}),
        });
        recordStudyActivity(1);
      } catch (err: unknown) {
        if ((useStore.getState().activeQuickDoubt?.id ?? null) === targetContextId) {
          setErrorMsg(formatGeminiErrorMessage(err, 'Pro could not respond right now.'));
        }
      } finally {
        setIsSolving(false);
      }
    },
    [
      activeQuickDoubt,
      addMiniChatMessage,
      currentPageTitle,
      currentRoute,
      isOnline,
      isSolving,
      liveTutorSettings.persistentMemory,
      liveTutorSettings.screenAwareness,
      liveTutorSettings.screenConsentGranted,
      liveTutorSettings.visualExplanations,
      memories,
      recordStudyActivity,
      touchMemoriesUsed,
    ]
  );

  // Automatically open with a clear, well-organized explanation when a fresh topic is brought up
  useEffect(() => {
    if (
      miniChatState !== 'open' ||
      !activeQuickDoubt ||
      activeQuickDoubt.skipAutoExplain ||
      unifiedMessages.length > 0 ||
      isSolving ||
      !isOnline
    ) {
      return;
    }
    if (lastAutoExplainedIdRef.current === activeQuickDoubt.id) {
      return;
    }
    lastAutoExplainedIdRef.current = activeQuickDoubt.id;

    const cleanTopic = activeQuickDoubt.selectedText.replace(/\s+/g, ' ').trim();
    const promptPreview = cleanTopic
      ? cleanTopic.length <= 96
        ? `Explain "${cleanTopic}" clearly`
        : `Explain this topic from ${activeQuickDoubt.sectionTitle || activeQuickDoubt.pageTitle}`
      : `Explain this diagram from ${activeQuickDoubt.sectionTitle || activeQuickDoubt.pageTitle}`;

    void runMiniDoubtQuery({ question: promptPreview, hideUserMessage: true });
  }, [
    activeQuickDoubt,
    isOnline,
    isSolving,
    miniChatState,
    runMiniDoubtQuery,
    unifiedMessages.length,
  ]);

  const handleAttachImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;
    setErrorMsg(null);
    try {
      const existingByUrl = new Map<string, QuickDoubtAttachment>();
      for (const att of attachedImages) {
        existingByUrl.set(att.dataUrl, att);
      }
      const existingUrls = attachedImages.map((a) => a.dataUrl);
      const { urls, addedNames, truncated } = await prepareMultipleImageDataUrls(
        files,
        existingUrls,
        MAX_UPLOAD_IMAGES
      );
      let addedCursor = 0;
      const nextAttachments: QuickDoubtAttachment[] = urls.map((dataUrl, idx) => {
        const preserved = existingByUrl.get(dataUrl);
        if (preserved) {
          return preserved;
        }
        const addedName = addedNames[addedCursor++];
        return {
          id: `att-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
          dataUrl,
          alt: addedName || `Attached visual ${idx + 1}`,
        };
      });

      const summary = extractVisibleScreenTextSummary();
      const baseContext: QuickDoubtContext = activeQuickDoubt ?? {
        id: `qd-img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        selectedText: summary.visibleHeading || currentPageTitle,
        pageTitle: currentPageTitle,
        pageRoute: currentRoute,
        sectionTitle: summary.visibleHeading || currentPageTitle,
        nearbyContext: summary.visibleTextSummary.slice(0, 750),
        createdAt: Date.now(),
        skipAutoExplain: true,
      };

      setActiveQuickDoubt({
        ...baseContext,
        relatedImageDataUrl: nextAttachments[0]?.dataUrl,
        relatedImageAlt: nextAttachments[0]?.alt || baseContext.relatedImageAlt || 'Attached diagram',
        attachments: nextAttachments,
      });

      if (truncated) {
        addToast({
          title: `Up to ${MAX_UPLOAD_IMAGES} images supported`,
          tone: 'info',
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to attach image.');
    }
  };

  const handleRemoveAttachment = (attId: string) => {
    if (!activeQuickDoubt) return;
    const remaining = attachedImages.filter((a) => a.id !== attId);
    setActiveQuickDoubt({
      ...activeQuickDoubt,
      relatedImageDataUrl: remaining[0]?.dataUrl,
      relatedImageAlt: remaining[0]?.alt,
      attachments: remaining,
    });
  };

  const handleStartNewPageChat = useCallback(
    (autoExplain: boolean) => {
      const summary = extractVisibleScreenTextSummary();
      const topicHeading = summary.visibleHeading || currentPageTitle;
      const snippet =
        autoExplain && summary.visibleTextSummary
          ? summary.visibleTextSummary.slice(0, 1200)
          : topicHeading;

      openAskProMiniChat({
        id: `qd-new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        selectedText: snippet || currentPageTitle,
        pageTitle: currentPageTitle,
        pageRoute: currentRoute,
        sectionTitle: topicHeading,
        nearbyContext: summary.visibleTextSummary.slice(0, 750),
        createdAt: Date.now(),
        skipAutoExplain: !autoExplain,
      });
    },
    [currentPageTitle, currentRoute, openAskProMiniChat]
  );

  const handleToggleVoicePro = () => {
    setErrorMsg(null);
    stopAudioPlayback();
    if (isLiveConnected || isLiveConnecting) {
      void endLive();
      return;
    }
    if (isRecording) {
      discardRecordingRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      } else {
        cleanupRecordingResources();
      }
    }

    let targetContext = activeQuickDoubt;
    if (!targetContext) {
      const summary = extractVisibleScreenTextSummary();
      targetContext = {
        id: `qd-voice-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        selectedText: summary.visibleHeading || currentPageTitle,
        pageTitle: currentPageTitle,
        pageRoute: currentRoute,
        sectionTitle: summary.visibleHeading || currentPageTitle,
        nearbyContext: summary.visibleTextSummary.slice(0, 750),
        createdAt: Date.now(),
        skipAutoExplain: true,
      };
      setActiveQuickDoubt(targetContext);
    }

    void startLive({
      customPageTitle:
        targetContext.sectionTitle || targetContext.pageTitle || currentPageTitle,
      scope: 'ask_pro',
      miniChatSessionId: targetContext.id,
      quickDoubt: targetContext,
    });
  };

  const playMessageAudioChunk = async (
    messageId: string,
    chunks: string[],
    index: number,
    sessionId: number,
    prefetchedPromise?: Promise<string>
  ) => {
    if (playbackSessionRef.current !== sessionId || index >= chunks.length) {
      if (playbackSessionRef.current === sessionId) {
        stopAudioPlayback();
      }
      return;
    }

    try {
      setGeneratingAudioMsgId(messageId);
      const base64Wav = await (prefetchedPromise ?? generateSpeech(chunks[index], 'Kore'));
      if (playbackSessionRef.current !== sessionId) return;
      if (!base64Wav) {
        throw new Error('Could not generate voice audio.');
      }

      const objectUrl = base64WavToObjectUrl(base64Wav);
      if (playbackSessionRef.current !== sessionId) {
        URL.revokeObjectURL(objectUrl);
        return;
      }

      if (audioObjectUrlRef.current) {
        URL.revokeObjectURL(audioObjectUrlRef.current);
      }
      audioObjectUrlRef.current = objectUrl;

      const audio = new Audio(objectUrl);
      audioRef.current = audio;

      const nextPrefetch =
        index + 1 < chunks.length ? generateSpeech(chunks[index + 1], 'Kore') : undefined;

      audio.onended = () => {
        if (playbackSessionRef.current !== sessionId) return;
        if (index + 1 < chunks.length) {
          void playMessageAudioChunk(messageId, chunks, index + 1, sessionId, nextPrefetch);
        } else {
          stopAudioPlayback();
        }
      };

      audio.onerror = () => {
        if (playbackSessionRef.current !== sessionId) return;
        stopAudioPlayback();
        setErrorMsg('Unable to play generated speech.');
      };

      setGeneratingAudioMsgId(null);
      setPlayingAudioMsgId(messageId);
      await audio.play();
    } catch (err: unknown) {
      if (playbackSessionRef.current !== sessionId) return;
      stopAudioPlayback();
      setErrorMsg(formatGeminiErrorMessage(err, 'Could not play voice audio right now.'));
    }
  };

  const handleToggleMessageAudio = (messageId: string, rawText: string) => {
    setErrorMsg(null);
    if (playingAudioMsgId === messageId || generatingAudioMsgId === messageId) {
      stopAudioPlayback();
      return;
    }

    stopAudioPlayback();

    if (!isOnline) {
      setErrorMsg("You're offline. Voice playback requires an internet connection.");
      return;
    }

    const spokenText = prepareTextForSpeech(rawText);
    const chunks = splitTextIntoSpeechChunks(spokenText);
    if (chunks.length === 0) {
      setErrorMsg('This reply has no spoken text to read aloud.');
      return;
    }

    const sessionId = ++playbackSessionRef.current;
    void playMessageAudioChunk(messageId, chunks, 0, sessionId);
  };

  const handleSubmitText = () => {
    const trimmed = inputText.trim();
    if (!trimmed || isSolving || isTranscribing) return;
    setInputText('');
    if (isLiveConnected && sendLiveTextMessage(trimmed)) {
      return;
    }
    void runMiniDoubtQuery({ question: trimmed });
  };

  const handleSelectFollowUp = (question: string) => {
    const trimmed = question.trim();
    if (!trimmed || isSolving || isTranscribing) return;
    if (isLiveConnected && sendLiveTextMessage(trimmed)) {
      return;
    }
    void runMiniDoubtQuery({ question: trimmed });
  };

  const handleVisualizeMessage = async (msg: LiveTranscriptMessage) => {
    if (!liveTutorSettings.visualExplanations || !isOnline) return;
    clearVisualError();
    setVisualLoadingId(msg.id);
    const isVoiceTurn = liveTranscript.some((m) => m.id === msg.id);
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
      // Preserve exact original image context when retrying; otherwise use all currently attached images.
      let targetImageUrls: string[] = [];
      let targetAttachmentsMeta = retryPayload?.attachmentsMeta ?? [];
      let targetAttachmentIds = retryPayload?.attachmentIds ?? [];

      if (retryPayload?.imageUrls && retryPayload.imageUrls.length > 0) {
        targetImageUrls = retryPayload.imageUrls;
      } else if (retryPayload?.attachmentIds && retryPayload.attachmentIds.length > 0) {
        const matched = attachedImages.filter((a) => retryPayload.attachmentIds!.includes(a.id));
        if (matched.length > 0) {
          targetImageUrls = matched.map((a) => a.dataUrl);
          targetAttachmentsMeta = extractAttachmentMeta(matched);
          targetAttachmentIds = matched.map((a) => a.id);
        }
      } else if (msg.snapshotPreviewUrls && msg.snapshotPreviewUrls.length > 0) {
        targetImageUrls = msg.snapshotPreviewUrls;
        targetAttachmentsMeta = msg.attachmentsMeta ?? [];
        targetAttachmentIds = msg.attachmentIds ?? [];
      } else if (attachedImages.length > 0) {
        targetImageUrls = attachedImages.map((a) => a.dataUrl);
        targetAttachmentsMeta = extractAttachmentMeta(attachedImages);
        targetAttachmentIds = attachedImages.map((a) => a.id);
      }

      if (
        targetImageUrls.length === 0 &&
        (retryPayload?.usedScreenSnapshot || !retryPayload) &&
        liveTutorSettings.screenAwareness &&
        liveTutorSettings.screenConsentGranted
      ) {
        const snap = await captureProAppViewport({
          pageRoute: activeQuickDoubt?.pageRoute || currentRoute,
          pageTitle: pageTitleToUse,
        }).catch(() => null);
        if (snap) {
          targetImageUrls = [snap.imageDataUrl];
          targetAttachmentsMeta = [{ id: 'viewport-snapshot', alt: 'Visible Pro screen snapshot' }];
        }
      }

      const result = await generateVisualRectifyApi({
        prompt: promptToUse,
        selectedText: selectedTextToUse,
        pageTitle: pageTitleToUse,
        sectionTitle: sectionTitleToUse,
        nearbyContext: nearbyContextToUse,
        imageUrl: targetImageUrls[0],
        imageUrls: targetImageUrls.length > 0 ? targetImageUrls : undefined,
        attachmentsMeta: targetAttachmentsMeta.length > 0 ? targetAttachmentsMeta : undefined,
        mode,
      });

      const patch: Partial<LiveTranscriptMessage> = {
        visualRectify: result,
        visualError: undefined,
        ...(targetAttachmentIds.length > 0 ? { attachmentIds: targetAttachmentIds } : {}),
        ...(targetAttachmentsMeta.length > 0 ? { attachmentsMeta: targetAttachmentsMeta } : {}),
        ...(targetImageUrls.length > 0 ? { snapshotPreviewUrls: targetImageUrls } : {}),
        ...(targetImageUrls[0] && result.highlights.length > 0
          ? { snapshotPreviewUrl: targetImageUrls[0] }
          : {}),
      };
      if (isVoiceTurn) {
        updateLiveTranscriptMessage(msg.id, patch);
      } else {
        updateMiniChatMessage(msg.id, patch);
      }
    } catch (err) {
      const message = formatGeminiErrorMessage(err, 'Could not generate visual card right now.');
      const nextErrPayload = {
        message,
        prompt: promptToUse,
        ...(mode ? { mode } : {}),
        messageId: msg.id,
        ...(retryPayload?.attachmentIds ? { attachmentIds: retryPayload.attachmentIds } : attachedImages.length > 0 ? { attachmentIds: attachedImages.map((a) => a.id) } : {}),
        ...(retryPayload?.attachmentsMeta ? { attachmentsMeta: retryPayload.attachmentsMeta } : attachedImages.length > 0 ? { attachmentsMeta: extractAttachmentMeta(attachedImages) } : {}),
        ...(retryPayload?.imageUrls ? { imageUrls: retryPayload.imageUrls } : attachedImages.length > 0 ? { imageUrls: attachedImages.map((a) => a.dataUrl) } : {}),
        ...(selectedTextToUse ? { selectedText: selectedTextToUse } : {}),
        ...(pageTitleToUse ? { pageTitle: pageTitleToUse } : {}),
        ...(sectionTitleToUse ? { sectionTitle: sectionTitleToUse } : {}),
        ...(nearbyContextToUse ? { nearbyContext: nearbyContextToUse } : {}),
        stage: 'retry_required' as const,
      };
      if (isVoiceTurn) {
        updateLiveTranscriptMessage(msg.id, { visualError: nextErrPayload });
      } else {
        updateMiniChatMessage(msg.id, { visualError: nextErrPayload });
      }
      addToast({
        title: 'Retry required',
        description: message,
        tone: 'warning',
      });
    } finally {
      setVisualLoadingId(null);
    }
  };

  const startVoiceRecording = async () => {
    setErrorMsg(null);
    stopAudioPlayback();
    if (!isOnline) {
      setErrorMsg("You're offline. Voice dictation requires an internet connection.");
      return;
    }
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setErrorMsg('Voice recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const candidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const mimeType = candidates.find((t) => MediaRecorder.isTypeSupported(t));
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      discardRecordingRef.current = false;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const shouldDiscard = discardRecordingRef.current;
        const usedMime = recorder.mimeType || mimeType || 'audio/webm';
        const chunks = [...audioChunksRef.current];
        cleanupRecordingResources();

        if (shouldDiscard || chunks.length === 0) return;

        const audioBlob = new Blob(chunks, { type: usedMime });
        if (audioBlob.size < 400) {
          setErrorMsg('Recording was too short. Try speaking a bit longer.');
          return;
        }

        setIsTranscribing(true);
        try {
          const dataUrl = await readBlobAsDataUrl(audioBlob);
          const transcript = await transcribeAudio(dataUrl);
          if (!transcript.trim()) {
            setErrorMsg("Didn't catch any speech—try speaking closer to your mic.");
            return;
          }
          await runMiniDoubtQuery({ question: transcript });
        } catch (err) {
          setErrorMsg(formatGeminiErrorMessage(err, 'Could not transcribe voice.'));
        } finally {
          setIsTranscribing(false);
        }
      };

      recorder.start(250);
      setIsRecording(true);
      setRecordingSeconds(0);
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((prev) => {
          if (prev >= 89) {
            recorder.stop();
            return prev;
          }
          return prev + 1;
        });
      }, 1000);
    } catch {
      cleanupRecordingResources();
      setErrorMsg('Microphone permission was denied.');
    }
  };

  const stopAndSendRecording = () => {
    discardRecordingRef.current = false;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const cancelRecording = () => {
    discardRecordingRef.current = true;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupRecordingResources();
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    } catch {
      // ignore
    }
  };

  if (miniChatState === 'closed') {
    return null;
  }

  return (
    <>
      <AnimatePresence>
        {miniChatState === 'open' && (
          <div
            data-no-capture="true"
            data-no-selection="true"
            role="dialog"
            aria-modal="true"
            aria-label="Ask Pro mini chat"
            className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-5 print:hidden"
          >
            {/* Dimmed backdrop: tapping outside cancels popup into floating dot */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={minimizeAskProMiniChat}
              className="fixed inset-0 bg-[#0D1730]/35 backdrop-blur-[1.5px]"
              aria-hidden="true"
            />

            {/* Spacious Ask Pro Chat Window */}
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 14 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 w-full max-w-[740px] h-[90dvh] sm:h-[min(800px,88vh)] rounded-[22px] bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] shadow-[0_24px_60px_rgba(13,23,48,0.28)] flex flex-col overflow-hidden"
            >
              {/* Clean Header */}
              <div className="px-4 sm:px-5 py-3 border-b border-[#E7EBF3] dark:border-[#24324D] flex items-center justify-between gap-3 shrink-0 bg-white dark:bg-[#131C31]">
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold text-[#172033] dark:text-white truncate">
                    Ask Pro
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-slate-400 truncate">
                    {activeQuickDoubt?.sectionTitle || activeQuickDoubt?.pageTitle || currentPageTitle}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => void toggleScreenAwareness()}
                    aria-label={
                      liveTutorSettings.screenAwareness
                        ? 'Screen Awareness is on (Pro viewport only)'
                        : 'Enable Screen Awareness for Voice Pro'
                    }
                    title={
                      liveTutorSettings.screenAwareness
                        ? 'Screen Awareness on (Pro tab only)'
                        : 'Screen Awareness off'
                    }
                    className={`min-h-[40px] min-w-[40px] rounded-xl inline-flex items-center justify-center transition-colors ${
                      liveTutorSettings.screenAwareness
                        ? 'bg-[#EDF2FF] text-[#315FE8] dark:bg-[#1A2D55] dark:text-[#60A5FA]'
                        : 'text-[#475569] dark:text-slate-300 hover:bg-[#F4F6FB] dark:hover:bg-[#1E2B48]'
                    }`}
                  >
                    {liveTutorSettings.screenAwareness ? (
                      <Eye className="w-4 h-4" />
                    ) : (
                      <EyeOff className="w-4 h-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStartNewPageChat(false)}
                    aria-label="Start a new chat"
                    title="New chat"
                    className="min-h-[40px] min-w-[40px] rounded-xl text-[#475569] dark:text-slate-300 hover:bg-[#F4F6FB] dark:hover:bg-[#1E2B48] inline-flex items-center justify-center transition-colors"
                  >
                    <SquarePen className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      stopAudioPlayback();
                      minimizeAskProMiniChat();
                    }}
                    aria-label="Minimize to floating orb"
                    title="Minimize"
                    className="min-h-[40px] min-w-[40px] rounded-xl text-[#475569] dark:text-slate-300 hover:bg-[#F4F6FB] dark:hover:bg-[#1E2B48] inline-flex items-center justify-center transition-colors"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      stopAudioPlayback();
                      dismissAskProMiniChat();
                    }}
                    aria-label="Close and clear mini chat"
                    title="Close"
                    className="min-h-[40px] min-w-[40px] rounded-xl text-[#475569] dark:text-slate-300 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-300 inline-flex items-center justify-center transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Active Voice Pro Assistant Bar */}
              {isLiveActiveOrConnecting && (
                <div className="px-4 sm:px-5 py-2.5 border-b border-[#DCE5FD] dark:border-[#24324D] bg-[#F5F8FF] dark:bg-[#101A30] flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-[#EDF2FF] dark:bg-[#1A2D55] text-[#315FE8] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
                      <AudioLines className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#172033] dark:text-white truncate">
                        {getVoiceProStatusText(tutorActivityState, isMicActive, micPermissionDenied)}
                      </p>
                      {connectionState === 'error' && liveErrorMessage && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-300 truncate">
                          {liveErrorMessage}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {connectionState === 'error' ? (
                      <button
                        type="button"
                        onClick={() =>
                          void startLive({
                            customPageTitle:
                              activeQuickDoubt?.sectionTitle ||
                              activeQuickDoubt?.pageTitle ||
                              currentPageTitle,
                            scope: 'ask_pro',
                            miniChatSessionId: activeQuickDoubt?.id,
                            quickDoubt: activeQuickDoubt ?? undefined,
                          })
                        }
                        aria-label="Reconnect Voice Pro"
                        className="min-h-[36px] px-3 rounded-lg bg-[#315FE8] text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Retry</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={!isLiveConnected || !isMicActive}
                          onClick={toggleMicMute}
                          aria-label={isMicMuted ? 'Unmute microphone' : 'Mute microphone'}
                          title={isMicMuted ? 'Unmute mic' : 'Mute mic'}
                          className={`min-h-[36px] min-w-[36px] rounded-lg border inline-flex items-center justify-center transition-colors disabled:opacity-45 ${
                            isMicMuted || !isMicActive
                              ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                              : 'border-[#D4E0FA] dark:border-[#2C3E66] bg-white dark:bg-[#131C31] text-[#315FE8] dark:text-[#60A5FA]'
                          }`}
                        >
                          {isMicMuted || !isMicActive ? (
                            <MicOff className="w-4 h-4" />
                          ) : (
                            <Mic className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={!isLiveConnected}
                          onClick={toggleSpeakerMute}
                          aria-label={isSpeakerMuted ? 'Unmute Voice Pro speaker' : 'Mute Voice Pro speaker'}
                          title={isSpeakerMuted ? 'Unmute speaker' : 'Mute speaker'}
                          className={`min-h-[36px] min-w-[36px] rounded-lg border inline-flex items-center justify-center transition-colors disabled:opacity-45 ${
                            isSpeakerMuted
                              ? 'border-[#D4E0FA] dark:border-[#2C3E66] bg-[#F4F6FB] dark:bg-[#0D1425] text-[#64748B]'
                              : 'border-[#D4E0FA] dark:border-[#2C3E66] bg-white dark:bg-[#131C31] text-[#315FE8] dark:text-[#60A5FA]'
                          }`}
                        >
                          {isSpeakerMuted ? (
                            <VolumeX className="w-4 h-4" />
                          ) : (
                            <Volume2 className="w-4 h-4" />
                          )}
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => void endLive()}
                      aria-label="End Voice Pro"
                      title="End Voice Pro"
                      className="min-h-[36px] min-w-[36px] rounded-lg bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center justify-center transition-colors"
                    >
                      <PhoneOff className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* Scrollable Thread */}
              <div
                ref={scrollContainerRef}
                className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-4 space-y-3.5 bg-white dark:bg-[#0D1425]"
              >
                {activeQuickDoubt && activeQuickDoubt.pageRoute !== currentRoute && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[#DCE5FD] dark:border-[#273B66] bg-[#F5F8FF] dark:bg-[#131E38] px-3.5 py-2">
                    <span className="text-xs font-medium text-[#475569] dark:text-slate-300 truncate">
                      Now viewing <strong className="text-[#172033] dark:text-white">{currentPageTitle}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => handleStartNewPageChat(true)}
                      className="shrink-0 text-xs font-bold text-[#315FE8] dark:text-[#60A5FA] hover:underline whitespace-nowrap"
                    >
                      New chat here
                    </button>
                  </div>
                )}

                {activeQuickDoubt && unifiedMessages.length === 0 && !isSolving && (
                  <div className="rounded-2xl border border-[#DCE5FD] dark:border-[#273B66] bg-[#F5F8FF] dark:bg-[#131E38] p-3.5 space-y-3">
                    <p className="text-xs sm:text-sm text-[#172033] dark:text-slate-100 leading-relaxed line-clamp-3">
                      &ldquo;{activeQuickDoubt.selectedText}&rdquo;
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {MINI_QUICK_ACTIONS.map((item) => (
                        <button
                          key={item.action}
                          type="button"
                          disabled={isSolving || isTranscribing}
                          onClick={() =>
                            void runMiniDoubtQuery({ question: item.label, action: item.action })
                          }
                          className="min-h-[34px] px-3 py-1 rounded-lg border border-[#D4E0FA] dark:border-[#2B4173] bg-white dark:bg-[#0D1425] hover:border-[#315FE8] text-xs font-semibold text-[#192D5A] dark:text-blue-200 hover:bg-[#EDF2FF] dark:hover:bg-[#1A2D55] transition-colors disabled:opacity-50"
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {!activeQuickDoubt && unifiedMessages.length === 0 && !isSolving && (
                  <div className="rounded-2xl bg-[#F4F6FB] dark:bg-[#131D33] border border-[#EAEFF7] dark:border-[#22304D] px-4 py-3 text-sm text-[#38465F] dark:text-slate-200 leading-relaxed">
                    Ask any question about <strong className="font-semibold">{currentPageTitle}</strong>, attach an image, or tap the voice button below to talk with <strong className="font-semibold">Voice Pro</strong>.
                  </div>
                )}

                {unifiedMessages.map((msg) => {
                  const isUser = msg.role === 'user';
                  if (isUser) {
                    return (
                      <div key={msg.id} className="flex justify-end">
                        <div className="max-w-[85%] rounded-[18px] rounded-br-[6px] bg-[#192D5A] dark:bg-[#234394] text-white px-4 py-2.5 text-sm leading-relaxed shadow-xs">
                          <MathContent variant="inline">{msg.text}</MathContent>
                        </div>
                      </div>
                    );
                  }

                  const isAudioPlaying = playingAudioMsgId === msg.id;
                  const isAudioLoading = generatingAudioMsgId === msg.id;

                  return (
                    <div
                      key={msg.id}
                      className="w-full rounded-2xl bg-[#F4F6FB] dark:bg-[#131D33] border border-[#EAEFF7] dark:border-[#22304D] px-4 py-3 space-y-2.5"
                    >
                      <div className="text-sm text-[#38465F] dark:text-slate-200 leading-relaxed">
                        <MathContent variant="prose">{msg.text}</MathContent>
                        {msg.isPartial && (
                          <span className="inline-block w-1.5 h-3.5 ml-1 bg-[#315FE8] animate-pulse align-middle rounded-xs" />
                        )}
                      </div>

                      {msg.visualRectify && (
                        <VisualExplanationCard
                          result={msg.visualRectify}
                          snapshotPreviewUrl={msg.snapshotPreviewUrl}
                        />
                      )}

                      {msg.visualError && !msg.visualRectify && (
                        <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/90 dark:bg-amber-950/30 px-3 py-2.5 flex items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-200">
                          <div className="flex items-center gap-2 min-w-0">
                            <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                            <span className="truncate">
                              <strong className="font-semibold mr-1">
                                {formatVisualProgressLabel('retry_required')}:
                              </strong>
                              {msg.visualError.message}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={visualLoadingId === msg.id || !isOnline}
                            onClick={() => void handleVisualizeMessage(msg)}
                            className="shrink-0 px-2.5 py-1 rounded-lg bg-white dark:bg-[#131C31] border border-amber-300 dark:border-amber-700 font-bold text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 disabled:opacity-50"
                          >
                            {visualLoadingId === msg.id ? 'Retrying...' : 'Retry'}
                          </button>
                        </div>
                      )}

                      {!msg.isPartial && msg.followUps && msg.followUps.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {msg.followUps.map((q) => (
                            <button
                              key={q}
                              type="button"
                              disabled={isSolving || isTranscribing}
                              onClick={() => handleSelectFollowUp(q)}
                              className="text-left min-h-[32px] px-3 py-1 rounded-lg border border-[#D4E0FA] dark:border-[#2B4173] bg-white dark:bg-[#0D1425] hover:border-[#315FE8] text-xs font-medium text-[#192D5A] dark:text-blue-200 hover:bg-[#EDF2FF] dark:hover:bg-[#1A2D55] transition-colors disabled:opacity-50"
                            >
                              {q}
                            </button>
                          ))}
                        </div>
                      )}

                      {!msg.isPartial && (
                        <div className="flex items-center justify-end gap-2 pt-1.5 border-t border-[#E4E9F3] dark:border-[#22304D]">
                          <button
                            type="button"
                            onClick={() => handleToggleMessageAudio(msg.id, msg.text)}
                            className={`inline-flex items-center gap-1 text-xs font-semibold py-1 px-2 rounded-md transition-colors ${
                              isAudioPlaying || isAudioLoading
                                ? 'text-[#315FE8] dark:text-[#60A5FA] bg-[#EDF2FF] dark:bg-[#1A2D55]'
                                : 'text-[#64748B] dark:text-slate-400 hover:text-[#315FE8] dark:hover:text-[#60A5FA]'
                            }`}
                          >
                            {isAudioLoading ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : isAudioPlaying ? (
                              <Square className="w-3 h-3 fill-current" />
                            ) : (
                              <Volume2 className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {isAudioLoading ? 'Loading' : isAudioPlaying ? 'Stop' : 'Listen'}
                            </span>
                          </button>
                          {liveTutorSettings.visualExplanations && !msg.visualRectify && isOnline && (
                            <button
                              type="button"
                              disabled={visualLoadingId === msg.id}
                              onClick={() => void handleVisualizeMessage(msg)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#315FE8] dark:text-[#60A5FA] hover:bg-[#EDF2FF] dark:hover:bg-[#1A2D55] py-1 px-2 rounded-md disabled:opacity-50"
                            >
                              {visualLoadingId === msg.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Layers className="w-3.5 h-3.5" />
                              )}
                              <span>Visualize</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleCopy(msg.id, msg.text)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#64748B] dark:text-slate-400 hover:text-[#172033] dark:hover:text-white py-1 px-2 rounded-md"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-500" />
                                <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}

                {visualProgressStage && (
                  <div className="rounded-2xl border border-[#DCE5FD] dark:border-[#273B66] bg-[#F5F8FF] dark:bg-[#131E38] px-4 py-3 flex items-center gap-3 animate-pro-visual-enter">
                    <Loader2 className="w-4 h-4 animate-spin text-[#315FE8] shrink-0" />
                    <span className="text-xs font-semibold text-[#192D5A] dark:text-blue-200">
                      {formatVisualProgressLabel(visualProgressStage)}...
                    </span>
                  </div>
                )}

                {!visualProgressStage && visualStatusLabel === 'ready' && (
                  <div className="px-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    {formatVisualProgressLabel('ready')}
                  </div>
                )}

                {isSolving && (
                  <div className="flex items-center gap-2 text-xs font-medium text-[#64748B] dark:text-slate-400 px-1 py-1">
                    <Loader2 className="w-4 h-4 animate-spin text-[#315FE8]" />
                    <span>Thinking...</span>
                  </div>
                )}

                {errorMsg && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2"
                  >
                    <span>{errorMsg}</span>
                    <button
                      type="button"
                      onClick={() => setErrorMsg(null)}
                      aria-label="Dismiss error"
                      className="p-0.5"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* Bottom Composer */}
              <div className="px-4 py-3 border-t border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#131C31] shrink-0 space-y-2">
                <input
                  ref={imageFileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(e) => void handleAttachImages(e)}
                  className="hidden"
                />

                {attachedImages.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[#64748B] dark:text-slate-400">
                      <span>
                        {attachedImages.length} of {MAX_UPLOAD_IMAGES} image
                        {attachedImages.length === 1 ? '' : 's'} available to tutor
                        {isLiveConnected && syncedTutorAttachmentIds.length > 0
                          ? ` · ${syncedTutorAttachmentIds.length} synced with Voice Pro`
                          : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {attachedImages.map((att, idx) => (
                        <div
                          key={att.id}
                          className="relative shrink-0 h-14 w-16 rounded-xl overflow-hidden border border-[#DCE3F0] dark:border-[#2C3E66] bg-[#FAFBFD] dark:bg-[#0E1628]"
                          title={att.alt || `Image ${idx + 1}`}
                        >
                          <img
                            src={att.dataUrl}
                            alt={att.alt || `Attached image ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute bottom-0.5 left-0.5 px-1 rounded bg-slate-900/75 text-[9px] font-bold text-white leading-tight">
                            {idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveAttachment(att.id)}
                            aria-label={`Remove ${att.alt || `Image ${idx + 1}`}`}
                            className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-slate-900/75 text-white inline-flex items-center justify-center hover:bg-rose-600 transition-colors"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {isRecording ? (
                  <div className="flex items-center justify-between gap-2 rounded-full border border-rose-200 dark:border-rose-500/40 bg-rose-50/70 dark:bg-rose-500/10 px-4 py-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-rose-600 dark:text-rose-400">
                      <span className="w-2 h-2 rounded-full bg-rose-600 animate-pulse" />
                      <span>Listening... {recordingSeconds}s</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={cancelRecording}
                        className="px-3 py-1 rounded-full text-xs font-semibold text-[#5C6980] dark:text-slate-300"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={stopAndSendRecording}
                        className="px-3.5 py-1 rounded-full bg-[#315FE8] text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Square className="w-2.5 h-2.5 fill-current" />
                        <span>Send</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-end gap-2">
                    <div className="flex-1 flex items-end gap-1 rounded-full border border-[#DCE3F0] dark:border-[#263656] bg-[#FAFBFD] dark:bg-[#0E1628] pl-2 pr-1.5 py-1 focus-within:border-[#315FE8] focus-within:bg-white dark:focus-within:bg-[#101A2F] transition-colors">
                      <button
                        type="button"
                        onClick={() => imageFileInputRef.current?.click()}
                        disabled={isSolving || isTranscribing || attachedImages.length >= MAX_UPLOAD_IMAGES}
                        aria-label="Attach diagram or image"
                        title={
                          attachedImages.length >= MAX_UPLOAD_IMAGES
                            ? `Up to ${MAX_UPLOAD_IMAGES} images supported`
                            : 'Attach image'
                        }
                        className="w-9 h-9 rounded-full inline-flex items-center justify-center text-[#5C6980] dark:text-slate-300 hover:text-[#315FE8] hover:bg-[#EDF2FF] dark:hover:bg-[#1D2D50] disabled:opacity-45 shrink-0 transition-colors"
                      >
                        <ImagePlus className="w-4 h-4" />
                      </button>
                      <textarea
                        ref={textareaRef}
                        rows={1}
                        value={inputText}
                        onChange={(e) => setInputText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            handleSubmitText();
                          }
                        }}
                        disabled={isTranscribing}
                        placeholder={
                          isTranscribing
                            ? 'Transcribing voice...'
                            : isLiveConnected
                              ? 'Type to send to Voice Pro...'
                              : 'Ask about this...'
                        }
                        aria-label="Ask about selected text"
                        className="flex-1 min-w-0 min-h-[38px] max-h-[104px] py-1.5 pl-1 text-sm text-[#172033] dark:text-slate-100 placeholder:text-[#8E99AD] dark:placeholder:text-slate-500 bg-transparent outline-none resize-none leading-6"
                      />
                      {!isLiveConnected && !isLiveConnecting && (
                        <button
                          type="button"
                          onClick={() => void startVoiceRecording()}
                          disabled={isSolving || isTranscribing}
                          aria-label="Dictate question"
                          title="Dictate question"
                          className="w-9 h-9 rounded-full inline-flex items-center justify-center text-[#172033] dark:text-slate-200 hover:text-[#315FE8] hover:bg-[#EDF2FF] dark:hover:bg-[#1D2D50] disabled:opacity-45 shrink-0 transition-colors"
                        >
                          {isTranscribing ? (
                            <Loader2 className="w-4 h-4 animate-spin text-[#315FE8]" />
                          ) : (
                            <Mic className="w-4 h-4" />
                          )}
                        </button>
                      )}
                    </div>

                    {isLiveActiveOrConnecting || inputText.trim() ? (
                      <button
                        type="button"
                        onClick={handleSubmitText}
                        disabled={!inputText.trim() || isSolving || isTranscribing}
                        aria-label="Send doubt question"
                        className="w-11 h-11 rounded-full bg-[#192D5A] dark:bg-[#315FE8] hover:bg-[#315FE8] dark:hover:bg-[#2448C7] text-white inline-flex items-center justify-center shrink-0 shadow-[0_4px_12px_rgba(49,95,232,0.28)] disabled:opacity-40 transition-colors"
                      >
                        {isSolving ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <ArrowUp className="w-4 h-4" />
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleToggleVoicePro}
                        disabled={isSolving || isTranscribing || !liveTutorSettings.liveVoice}
                        aria-label={
                          liveTutorSettings.liveVoice
                            ? 'Start Voice Pro'
                            : 'Voice Pro disabled in settings'
                        }
                        title="Start Voice Pro"
                        className="w-11 h-11 rounded-full bg-[#315FE8] hover:bg-[#2448C7] text-white shadow-[0_4px_12px_rgba(49,95,232,0.3)] inline-flex items-center justify-center shrink-0 transition-colors disabled:opacity-40"
                      >
                        <AudioLines className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Minimized Floating Animated Gemini-Style Orb (draggable & dismissible) */}
      <AnimatePresence>
        {miniChatState === 'minimized' && (
          <div data-no-capture="true" data-no-selection="true" className="print:hidden">
            <div
              style={{
                position: 'fixed',
                left: 0,
                top: 0,
                transform: `translate3d(${Math.round(dotPos.x)}px, ${Math.round(dotPos.y)}px, 0)`,
                zIndex: 48,
              }}
              className="group select-none rounded-full"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.6 }}
                animate={{ opacity: 1, scale: isDraggingDot ? 1.06 : 1 }}
                exit={{ opacity: 0, scale: 0.5 }}
                transition={{ duration: 0.16 }}
                className="relative rounded-full"
              >
                <button
                  type="button"
                  onPointerDown={handleDotPointerDown}
                  onPointerMove={handleDotPointerMove}
                  onPointerUp={(e) => finishDotPointer(e, false)}
                  onPointerCancel={(e) => finishDotPointer(e, true)}
                  style={{ touchAction: 'none' }}
                  aria-label="Reopen Ask Pro chat (drag to move, drag to bottom to dismiss)"
                  title="Tap to reopen · Drag to move"
                  className="w-11 h-11 rounded-full inline-flex items-center justify-center cursor-grab active:cursor-grabbing active:scale-95 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8] dark:focus-visible:ring-[#60A5FA]"
                >
                  <GeminiOrb
                    size="lg"
                    state={
                      isLiveActiveOrConnecting
                        ? mapTutorStateToOrb(tutorActivityState)
                        : isSolving
                          ? 'thinking'
                          : 'idle'
                    }
                    audioLevel={isLiveActiveOrConnecting ? Math.max(micLevel, outputLevel) : 0}
                    isDragging={isDraggingDot}
                  />
                </button>
              </motion.div>
            </div>

            {/* Drag-to-dismiss target zone */}
            {isDraggingDot && (
              <motion.div
                initial={{ opacity: 0, y: 14, scale: 0.92 }}
                animate={{ opacity: 1, y: 0, scale: isOverDismissZone ? 1.08 : 1 }}
                exit={{ opacity: 0, y: 12, scale: 0.92 }}
                transition={{ duration: 0.14 }}
                className={`fixed bottom-20 sm:bottom-8 left-1/2 -translate-x-1/2 z-[45] px-4 py-2 rounded-full border shadow-lg inline-flex items-center gap-1.5 text-xs font-bold pointer-events-none transition-colors ${
                  isOverDismissZone
                    ? 'bg-rose-600 border-rose-500 text-white shadow-rose-600/35'
                    : 'bg-white/95 dark:bg-[#162038]/95 border-[#DCE3F0] dark:border-[#2C3E66] text-[#475569] dark:text-slate-200'
                }`}
              >
                <X className="w-3.5 h-3.5" />
                <span>{isOverDismissZone ? 'Release to dismiss' : 'Drag here to dismiss'}</span>
              </motion.div>
            )}
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
