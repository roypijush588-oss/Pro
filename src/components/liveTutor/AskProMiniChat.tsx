import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Copy,
  Layers,
  Loader2,
  MessageCircle,
  Mic,
  Minus,
  Send,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import {
  formatGeminiErrorMessage,
  generateVisualRectify as generateVisualRectifyApi,
  solveLiveDoubt,
  transcribeAudio,
} from '../../lib/gemini';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { formatMemoriesForPrompt, retrieveRelevantMemories } from '../../services/memoryService';
import { captureProAppViewport, extractVisibleScreenTextSummary } from '../../services/screenContextService';
import { useStore } from '../../store/useStore';
import type { LiveTranscriptMessage, QuickDoubtActionKind } from '../../types/liveTutor';
import { MathContent } from '../MathContent';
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

const DOT_SIZE = 48;
const DOT_MARGIN_X = 12;
const DOT_MIN_Y = 64;
const DOT_BOTTOM_RESERVE = 88;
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
  if (typeof window === 'undefined') return { x: 320, y: 560 };
  return clampDotPosition(window.innerWidth - DOT_SIZE - 16, window.innerHeight - 164);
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

export function AskProMiniChat({
  currentRoute,
  currentPageTitle,
}: AskProMiniChatProps) {
  const miniChatState = useStore((s) => s.miniChatState);
  const miniChatMessages = useStore((s) => s.miniChatMessages);
  const activeQuickDoubt = useStore((s) => s.activeQuickDoubt);
  const minimizeAskProMiniChat = useStore((s) => s.minimizeAskProMiniChat);
  const reopenAskProMiniChat = useStore((s) => s.reopenAskProMiniChat);
  const dismissAskProMiniChat = useStore((s) => s.dismissAskProMiniChat);
  const addMiniChatMessage = useStore((s) => s.addMiniChatMessage);
  const updateMiniChatMessage = useStore((s) => s.updateMiniChatMessage);
  const liveTutorSettings = useStore((s) => s.liveTutorSettings);
  const memories = useStore((s) => s.memories);
  const touchMemoriesUsed = useStore((s) => s.touchMemoriesUsed);
  const recordStudyActivity = useStore((s) => s.recordStudyActivity);
  const addToast = useStore((s) => s.addToast);
  const isOnline = useOnlineStatus();

  const [inputText, setInputText] = useState('');
  const [isSolving, setIsSolving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [visualLoadingId, setVisualLoadingId] = useState<string | null>(null);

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
  }, [cleanupRecordingResources]);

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
  }, [miniChatMessages, isSolving, miniChatState]);

  // Auto-resize mini-chat textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = '34px';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 34), 84);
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
    async (params: { question: string; action?: QuickDoubtActionKind }) => {
      const trimmed = params.question.trim();
      if (!trimmed || isSolving) return;

      if (!isOnline) {
        setErrorMsg("You're offline. Connect to the internet to ask Pro.");
        return;
      }

      setErrorMsg(null);
      const selectedText =
        activeQuickDoubt?.selectedText ||
        extractVisibleScreenTextSummary().visibleTextSummary ||
        trimmed;

      const userMsg: LiveTranscriptMessage = {
        id: `mini-u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: trimmed,
        timestamp: Date.now(),
        source: params.action ? 'quick_doubt' : 'text',
      };
      addMiniChatMessage(userMsg);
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

        let contextImageUrl = activeQuickDoubt?.relatedImageDataUrl;
        if (
          !contextImageUrl &&
          liveTutorSettings.screenAwareness &&
          liveTutorSettings.screenConsentGranted
        ) {
          const snap = await captureProAppViewport({
            pageRoute: activeQuickDoubt?.pageRoute || currentRoute,
            pageTitle: activeQuickDoubt?.pageTitle || currentPageTitle,
          }).catch(() => null);
          if (snap) {
            contextImageUrl = snap.imageDataUrl;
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
          imageUrl: contextImageUrl,
          memoriesText: formatMemoriesForPrompt(relevant) || undefined,
          includeVisual: liveTutorSettings.visualExplanations,
        });

        addMiniChatMessage({
          id: `mini-m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'model',
          text: res.reply,
          timestamp: Date.now(),
          source: params.action ? 'quick_doubt' : 'text',
          ...(res.visualRectify ? { visualRectify: res.visualRectify } : {}),
          ...(contextImageUrl && res.visualRectify?.highlights.length
            ? { snapshotPreviewUrl: contextImageUrl }
            : {}),
        });
        recordStudyActivity(1);
      } catch (err: unknown) {
        setErrorMsg(formatGeminiErrorMessage(err, 'Pro could not respond right now.'));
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

  const handleSubmitText = () => {
    const trimmed = inputText.trim();
    if (!trimmed || isSolving || isTranscribing) return;
    setInputText('');
    void runMiniDoubtQuery({ question: trimmed });
  };

  const handleVisualizeMessage = async (msg: LiveTranscriptMessage) => {
    if (!liveTutorSettings.visualExplanations || !isOnline) return;
    setVisualLoadingId(msg.id);
    try {
      let imageUrl: string | undefined = activeQuickDoubt?.relatedImageDataUrl;
      if (
        !imageUrl &&
        liveTutorSettings.screenAwareness &&
        liveTutorSettings.screenConsentGranted
      ) {
        const snap = await captureProAppViewport({
          pageRoute: activeQuickDoubt?.pageRoute || currentRoute,
          pageTitle: activeQuickDoubt?.pageTitle || currentPageTitle,
        }).catch(() => null);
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

      updateMiniChatMessage(msg.id, {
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

  const startVoiceRecording = async () => {
    setErrorMsg(null);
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
            className="fixed inset-0 z-50 flex items-center justify-center p-4 print:hidden"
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

            {/* Compact Mini-Chat Window */}
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 18 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 w-full max-w-[396px] h-[min(520px,74vh)] rounded-[22px] bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] shadow-[0_24px_60px_rgba(13,23,48,0.28)] flex flex-col overflow-hidden"
            >
              {/* Header */}
              <div className="px-4 py-3 border-b border-[#E7EBF3] dark:border-[#24324D] flex items-center justify-between gap-2 shrink-0 bg-white dark:bg-[#131C31]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-[10px] bg-[#EDF2FF] dark:bg-[#1A2D55] border border-[#DCE5FD] dark:border-[#2C467A] text-[#315FE8] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-sm font-bold text-[#172033] dark:text-white truncate">
                      Ask Pro
                    </h2>
                    <p className="text-[11px] text-[#64748B] dark:text-slate-400 truncate">
                      {activeQuickDoubt?.sectionTitle || activeQuickDoubt?.pageTitle || currentPageTitle}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={minimizeAskProMiniChat}
                    aria-label="Minimize to floating dot"
                    title="Minimize to dot"
                    className="min-h-[36px] min-w-[36px] rounded-xl text-[#475569] dark:text-slate-300 hover:bg-[#F4F6FB] dark:hover:bg-[#1E2B48] inline-flex items-center justify-center transition-colors"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={dismissAskProMiniChat}
                    aria-label="Close and clear mini chat"
                    title="Close"
                    className="min-h-[36px] min-w-[36px] rounded-xl text-[#475569] dark:text-slate-300 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-300 inline-flex items-center justify-center transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Scrollable Mini Thread */}
              <div
                ref={scrollContainerRef}
                className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3 space-y-3 bg-white dark:bg-[#0D1425]"
              >
                {activeQuickDoubt && (
                  <div className="rounded-2xl border border-[#DCE5FD] dark:border-[#273B66] bg-[#F5F8FF] dark:bg-[#131E38] p-3 space-y-2.5">
                    <blockquote className="text-xs text-[#172033] dark:text-slate-100 leading-relaxed max-h-20 overflow-y-auto border-l-2 border-[#315FE8] pl-2.5">
                      &ldquo;{activeQuickDoubt.selectedText}&rdquo;
                    </blockquote>
                    {activeQuickDoubt.relatedImageDataUrl && (
                      <img
                        src={activeQuickDoubt.relatedImageDataUrl}
                        alt={activeQuickDoubt.relatedImageAlt || 'Selected visual'}
                        className="h-12 w-16 rounded-lg object-cover border border-[#DCE3F0] dark:border-[#24324D]"
                      />
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      {MINI_QUICK_ACTIONS.map((item) => (
                        <button
                          key={item.action}
                          type="button"
                          disabled={isSolving || isTranscribing}
                          onClick={() =>
                            void runMiniDoubtQuery({ question: item.label, action: item.action })
                          }
                          className="min-h-[30px] px-2.5 py-1 rounded-full border border-[#D4E0FA] dark:border-[#2B4173] bg-white dark:bg-[#0D1425] hover:border-[#315FE8] text-[11px] font-semibold text-[#192D5A] dark:text-blue-200 hover:bg-[#EDF2FF] dark:hover:bg-[#1A2D55] transition-colors disabled:opacity-50"
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {miniChatMessages.length === 0 && (
                  <div className="flex items-start gap-2.5">
                    <div className="w-7 h-7 rounded-[9px] bg-[#EDF2FF] dark:bg-[#1A2D55] border border-[#DCE5FD] dark:border-[#2C467A] text-[#315FE8] dark:text-[#60A5FA] flex items-center justify-center shrink-0 mt-0.5">
                      <Sparkles className="w-3.5 h-3.5" />
                    </div>
                    <div className="rounded-[6px_18px_18px_18px] bg-[#F4F6FB] dark:bg-[#131D33] border border-[#EAEFF7] dark:border-[#22304D] px-3.5 py-2.5 text-[13px] text-[#38465F] dark:text-slate-200 leading-relaxed">
                      Tap a quick option above or ask your own doubt about this selection. You can minimize anytime and bring this back from the floating dot.
                    </div>
                  </div>
                )}

                {miniChatMessages.map((msg) => {
                  const isUser = msg.role === 'user';
                  if (isUser) {
                    return (
                      <div key={msg.id} className="flex justify-end">
                        <div className="max-w-[84%] rounded-[18px] rounded-br-[6px] bg-[#192D5A] dark:bg-[#234394] text-white px-3.5 py-2 text-[13px] leading-relaxed shadow-xs">
                          <MathContent variant="inline">{msg.text}</MathContent>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div key={msg.id} className="flex items-start gap-2.5">
                      <div className="w-7 h-7 rounded-[9px] bg-[#EDF2FF] dark:bg-[#1A2D55] border border-[#DCE5FD] dark:border-[#2C467A] text-[#315FE8] dark:text-[#60A5FA] flex items-center justify-center shrink-0 mt-0.5">
                        <Sparkles className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex-1 min-w-0 rounded-[6px_18px_18px_18px] bg-[#F4F6FB] dark:bg-[#131D33] border border-[#EAEFF7] dark:border-[#22304D] px-3.5 py-2.5 space-y-2">
                        <div className="text-[13px] text-[#38465F] dark:text-slate-200 leading-relaxed">
                          <MathContent variant="prose">{msg.text}</MathContent>
                        </div>

                        {msg.visualRectify && (
                          <VisualExplanationCard
                            result={msg.visualRectify}
                            snapshotPreviewUrl={msg.snapshotPreviewUrl}
                          />
                        )}

                        <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-[#E4E9F3] dark:border-[#22304D]">
                          {liveTutorSettings.visualExplanations && !msg.visualRectify && isOnline && (
                            <button
                              type="button"
                              disabled={visualLoadingId === msg.id}
                              onClick={() => void handleVisualizeMessage(msg)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#315FE8] dark:text-[#60A5FA] hover:bg-[#EDF2FF] dark:hover:bg-[#1A2D55] py-0.5 px-1.5 rounded-md disabled:opacity-50"
                            >
                              {visualLoadingId === msg.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Layers className="w-3 h-3" />
                              )}
                              <span>Visualize</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleCopy(msg.id, msg.text)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748B] dark:text-slate-400 hover:text-[#172033] dark:hover:text-white py-0.5 px-1.5 rounded-md"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-500" />
                                <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {isSolving && (
                  <div className="flex items-center gap-2 text-xs font-medium text-[#64748B] dark:text-slate-400">
                    <div className="w-7 h-7 rounded-[9px] bg-[#EDF2FF] dark:bg-[#1A2D55] text-[#315FE8] flex items-center justify-center shrink-0">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    </div>
                    <span>Explaining selection...</span>
                  </div>
                )}

                {errorMsg && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2"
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

              {/* Bottom Mini Composer */}
              <div className="px-3 py-2.5 border-t border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#131C31] shrink-0">
                {isRecording ? (
                  <div className="flex items-center justify-between gap-2 rounded-full border border-rose-200 dark:border-rose-500/40 bg-rose-50/70 dark:bg-rose-500/10 px-3.5 py-1.5">
                    <div className="flex items-center gap-2 text-xs font-bold text-rose-600 dark:text-rose-400">
                      <span className="w-2 h-2 rounded-full bg-rose-600 animate-pulse" />
                      <span>Listening... {recordingSeconds}s</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={cancelRecording}
                        className="px-2.5 py-1 rounded-full text-xs font-semibold text-[#5C6980] dark:text-slate-300"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={stopAndSendRecording}
                        className="px-3 py-1 rounded-full bg-[#315FE8] text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Square className="w-2.5 h-2.5 fill-current" />
                        <span>Send</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-end gap-2">
                    <div className="flex-1 flex items-end gap-1 rounded-full border border-[#DCE3F0] dark:border-[#263656] bg-[#FAFBFD] dark:bg-[#0E1628] pl-3.5 pr-1.5 py-1 focus-within:border-[#315FE8] focus-within:bg-white dark:focus-within:bg-[#101A2F] transition-colors">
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
                        placeholder={isTranscribing ? 'Transcribing voice...' : 'Ask about this...'}
                        aria-label="Ask about selected text"
                        className="flex-1 min-w-0 min-h-[34px] max-h-[84px] py-1 text-[13px] text-[#172033] dark:text-slate-100 placeholder:text-[#8E99AD] dark:placeholder:text-slate-500 bg-transparent outline-none resize-none leading-6"
                      />
                      <button
                        type="button"
                        onClick={() => void startVoiceRecording()}
                        disabled={isSolving || isTranscribing}
                        aria-label="Dictate question"
                        title="Dictate question"
                        className="w-8 h-8 rounded-full inline-flex items-center justify-center text-[#172033] dark:text-slate-200 hover:text-[#315FE8] hover:bg-[#EDF2FF] dark:hover:bg-[#1D2D50] disabled:opacity-45 shrink-0 transition-colors"
                      >
                        {isTranscribing ? (
                          <Loader2 className="w-4 h-4 animate-spin text-[#315FE8]" />
                        ) : (
                          <Mic className="w-4 h-4" />
                        )}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={handleSubmitText}
                      disabled={!inputText.trim() || isSolving || isTranscribing}
                      aria-label="Send doubt question"
                      className="w-10 h-10 rounded-[12px] bg-[#315FE8] hover:bg-[#2448C7] text-white inline-flex items-center justify-center shrink-0 shadow-[0_4px_12px_rgba(49,95,232,0.3)] disabled:opacity-45 transition-colors"
                    >
                      {isSolving ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Send className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Minimized Floating Message Dot (draggable & dismissible) */}
      <AnimatePresence>
        {miniChatState === 'minimized' && (
          <div data-no-capture="true" data-no-selection="true" className="print:hidden">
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

            <div
              style={{
                position: 'fixed',
                left: 0,
                top: 0,
                transform: `translate3d(${Math.round(dotPos.x)}px, ${Math.round(dotPos.y)}px, 0)`,
                zIndex: 48,
              }}
              className="group select-none"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.6 }}
                animate={{ opacity: 1, scale: isDraggingDot ? 1.06 : 1 }}
                exit={{ opacity: 0, scale: 0.5 }}
                transition={{ duration: 0.16 }}
                className="relative"
              >
                <button
                  type="button"
                  onPointerDown={handleDotPointerDown}
                  onPointerMove={handleDotPointerMove}
                  onPointerUp={(e) => finishDotPointer(e, false)}
                  onPointerCancel={(e) => finishDotPointer(e, true)}
                  style={{ touchAction: 'none' }}
                  aria-label="Reopen Ask Pro mini chat (drag to move)"
                  title="Tap to reopen · Drag to move"
                  className="w-12 h-12 rounded-full bg-gradient-to-br from-[#315FE8] to-[#38BDF8] text-white border border-white/25 shadow-[0_10px_26px_rgba(37,99,235,0.42)] hover:shadow-[0_12px_30px_rgba(37,99,235,0.52)] active:scale-95 inline-flex items-center justify-center cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]"
                >
                  <MessageCircle className="w-5 h-5" />
                </button>

                {/* Quick tap-to-dismiss badge */}
                {!isDraggingDot && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      dismissAskProMiniChat();
                    }}
                    aria-label="Dismiss Ask Pro message dot"
                    title="Dismiss"
                    className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#192D5A] dark:bg-slate-800 hover:bg-rose-600 text-white border border-white/90 shadow-sm inline-flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </motion.div>
            </div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
