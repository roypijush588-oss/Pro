import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Paperclip,
  ImagePlus,
  Image as ImageIcon,
  Mic,
  MicOff,
  Square,
  ArrowUp,
  Volume2,
  VolumeX,
  Loader2,
  X,
  FileText,
  BookOpen,
  Check,
  RotateCcw,
  Copy,
  ArrowRight,
  Map as MapIcon,
  Pencil,
  SlidersHorizontal,
  HelpCircle,
  Calculator,
  Lightbulb,
  Layers,
  GraduationCap,
  Plus,
  AudioLines,
  Brain,
  Eye,
  EyeOff,
  Pause,
  Play,
  PhoneOff,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { MathContent } from './MathContent';
import {
  studyChat,
  transcribeAudio,
  generateSpeech,
  generateFlashcards,
  generateQuiz,
  generateVisualRectify as generateVisualRectifyApi,
  extractLearningMemories,
  formatGeminiErrorMessage,
  type RetrievedImage,
  type StudyChatAttachment,
  type StudyChatTurn,
  type StudyRoadmap,
  type StudyToolMode,
} from '../lib/gemini';
import { prepareImageDataUrl } from '../lib/imageUtils';
import {
  base64WavToObjectUrl,
  prepareTextForSpeech,
  splitTextIntoSpeechChunks,
} from '../lib/speechText';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useGeminiLive } from '../hooks/useGeminiLive';
import { useScreenAwareness } from '../hooks/useScreenAwareness';
import { captureProAppViewport, extractVisibleScreenTextSummary } from '../services/screenContextService';
import { useStore, type StudyChatMessage } from '../store/useStore';
import type { LiveTranscriptMessage } from '../types/liveTutor';
import { RoadmapProgress } from './RoadmapProgress';
import { BottomSheet } from './ui/Modal';
import { MemoryPanel } from './liveTutor/MemoryPanel';
import { ScreenConsentModal } from './liveTutor/ScreenConsentModal';
import { VisualExplanationCard } from './liveTutor/VisualExplanationCard';

interface StudyToolOption {
  id: StudyToolMode;
  label: string;
  shortLabel: string;
  description: string;
  placeholder: string;
}

const STUDY_TOOL_OPTIONS: StudyToolOption[] = [
  {
    id: 'roadmap',
    label: 'Guided Roadmap',
    shortLabel: 'Roadmap',
    description: 'Teach -> Ask -> Evaluate -> Continue',
    placeholder: 'Topic to learn step by step...',
  },
  {
    id: 'quiz',
    label: 'Quiz Me',
    shortLabel: 'Quiz',
    description: 'Interactive questions & instant feedback',
    placeholder: 'Topic to quiz you on...',
  },
  {
    id: 'solver',
    label: 'Step-by-Step Solver',
    shortLabel: 'Solver',
    description: 'Worked math & science solutions',
    placeholder: 'Paste a problem to solve...',
  },
  {
    id: 'explain',
    label: 'Concept Explainer',
    shortLabel: 'Explain',
    description: 'Clear breakdown, tables & examples',
    placeholder: 'Concept to explain...',
  },
];

const STUDY_SUBJECTS = [
  'Mathematics',
  'Physical Science',
  'Life Science',
  'History',
  'Geography',
  'Bengali',
  'English',
];

const LIVE_VOICE_OPTIONS = ['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir'] as const;
const MIC_BAR_THRESHOLDS = [0.06, 0.18, 0.34, 0.52, 0.72];

function renderToolIcon(tool: StudyToolMode, className = 'w-4 h-4') {
  switch (tool) {
    case 'roadmap':
      return <MapIcon className={className} />;
    case 'quiz':
      return <HelpCircle className={className} />;
    case 'solver':
      return <Calculator className={className} />;
    case 'explain':
      return <Lightbulb className={className} />;
    default:
      return <SlidersHorizontal className={className} />;
  }
}

interface StudyModeProps {
  onStartPractice?: () => void;
  onOpenFlashcards?: () => void;
  onOpenQuiz?: () => void;
}

const MAX_ATTACHMENTS_PER_MESSAGE = 4;
const MAX_PDF_FILE_BYTES = 2_200_000;
const MAX_TEXT_FILE_CHARS = 25_000;
const MAX_CONTEXT_TURNS = 12;
const MAX_INLINE_BINARY_IN_CONTEXT = 2;

const QUICK_SIDEBAR_PROMPTS = [
  {
    label: 'Teach me from the basics',
    prompt: 'Teach me this topic step by step from the basics using Teach -> Ask -> Evaluate.',
  },
  {
    label: 'Explain with an example',
    prompt: 'Explain this concept with one clear Class 10 solved example.',
  },
  {
    label: 'Give me an exam-level question',
    prompt: 'Give me one WBBSE Madhyamik exam-level question to test me.',
  },
  {
    label: 'Check my understanding',
    prompt: 'Ask me one question to check my understanding before we move ahead.',
  },
];

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read the selected file.'));
    reader.readAsDataURL(file);
  });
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

function isTextLikeFile(file: File): boolean {
  if (file.type.startsWith('text/')) return true;
  if (file.type === 'application/json' || file.type === 'application/xml') return true;
  return /\.(txt|md|markdown|csv|json|log|py|js|ts|tsx|jsx|html|css|xml)$/i.test(file.name);
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatMessageTime(timestamp?: number): string {
  if (!timestamp) return '';
  try {
    return new Date(timestamp).toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

interface PreviewImageModalState {
  url: string;
  alt?: string;
  caption?: string;
  attribution?: string;
  sourceUrl?: string;
}

function isSafeHttpsUrl(url?: string): url is string {
  if (!url) return false;
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

function RetrievedVisualCard({
  image,
  compact = false,
  onError,
  onZoom,
}: {
  image: RetrievedImage;
  compact?: boolean;
  onError: (id: string) => void;
  onZoom: (preview: PreviewImageModalState) => void;
}) {
  const altText = image.alt || image.caption || image.title;
  const captionText = image.caption || image.title;

  return (
    <figure className="space-y-1.5 not-prose">
      <button
        type="button"
        onClick={() =>
          onZoom({
            url: image.url,
            alt: altText,
            caption: captionText,
            attribution: image.attribution,
            sourceUrl: isSafeHttpsUrl(image.sourceUrl) ? image.sourceUrl : undefined,
          })
        }
        aria-label={`Zoom diagram: ${captionText}`}
        className="block w-full rounded-[14px] border border-[#E7EBF3] dark:border-slate-700 bg-white overflow-hidden shadow-xs hover:border-[#315FE8]/45 transition-colors text-left"
      >
        <img
          src={image.url}
          alt={altText}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => onError(image.id)}
          className={`w-full object-contain mx-auto bg-white p-2 ${
            compact ? 'h-48 sm:h-52' : 'max-h-72 sm:max-h-80'
          }`}
        />
      </button>
      <figcaption className="px-1 text-xs italic text-[#748097] dark:text-slate-400 leading-snug">
        {captionText}
        {image.attribution && (
          <>
            {'. '}
            {isSafeHttpsUrl(image.sourceUrl) ? (
              <a
                href={image.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-[#CBD5E1] hover:text-[#315FE8] transition-colors"
              >
                Source: {image.attribution}
              </a>
            ) : (
              <span>Source: {image.attribution}</span>
            )}
          </>
        )}
      </figcaption>
    </figure>
  );
}

function RetrievedVisualGroup({
  images,
  onZoom,
}: {
  images: RetrievedImage[];
  onZoom: (preview: PreviewImageModalState) => void;
}) {
  const [failedIds, setFailedIds] = useState<Set<string>>(() => new Set());
  const safeImages = images.filter((img) => isSafeHttpsUrl(img.url) && !failedIds.has(img.id));

  if (safeImages.length === 0) return null;

  const handleImageError = (id: string) => {
    setFailedIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  };

  if (safeImages.length === 1) {
    return (
      <div className="my-3.5">
        <RetrievedVisualCard image={safeImages[0]} onError={handleImageError} onZoom={onZoom} />
      </div>
    );
  }

  return (
    <div className="my-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 not-prose">
      {safeImages.map((img) => (
        <RetrievedVisualCard
          key={img.id}
          image={img}
          compact
          onError={handleImageError}
          onZoom={onZoom}
        />
      ))}
    </div>
  );
}

function StudyReplyWithVisuals({
  text,
  images,
  onZoom,
}: {
  text: string;
  images?: RetrievedImage[];
  onZoom: (preview: PreviewImageModalState) => void;
}) {
  const safeImages = Array.isArray(images)
    ? images.filter((img) => isSafeHttpsUrl(img.url))
    : [];

  if (safeImages.length === 0) {
    const cleanText = text.replace(/\n*\[\[VISUAL_IMAGE(?:_\d+)?\]\]\n*/g, '\n\n').trim();
    return (
      <div className="prose prose-blue dark:prose-invert prose-sm max-w-none text-[13px] sm:text-sm leading-relaxed text-[#38465F] dark:text-slate-200 prose-headings:font-display prose-headings:text-[#172033] dark:prose-headings:text-slate-100 break-words">
        <MathContent>{cleanText}</MathContent>
      </div>
    );
  }

  const tokenRe = /\[\[VISUAL_IMAGE(?:_(\d+))?\]\]/g;
  const matches = Array.from(text.matchAll(tokenRe));

  if (matches.length === 0) {
    const firstBreak = text.indexOf('\n\n');
    const hasCleanSplit = firstBreak >= 24 && firstBreak < text.length - 20;
    const beforeVisual = hasCleanSplit ? text.slice(0, firstBreak).trim() : '';
    const afterVisual = hasCleanSplit ? text.slice(firstBreak + 2).trim() : text.trim();

    return (
      <div className="prose prose-blue dark:prose-invert prose-sm max-w-none text-[13px] sm:text-sm leading-relaxed text-[#38465F] dark:text-slate-200 prose-headings:font-display prose-headings:text-[#172033] dark:prose-headings:text-slate-100 break-words">
        {beforeVisual && <MathContent>{beforeVisual}</MathContent>}
        <RetrievedVisualGroup images={safeImages} onZoom={onZoom} />
        {afterVisual && <MathContent>{afterVisual}</MathContent>}
      </div>
    );
  }

  const segments: Array<
    | { kind: 'text'; key: string; content: string }
    | { kind: 'visuals'; key: string; items: RetrievedImage[] }
  > = [];
  const renderedIds = new Set<string>();
  let cursor = 0;

  matches.forEach((match, idx) => {
    const matchIndex = match.index ?? 0;
    if (matchIndex > cursor) {
      const chunk = text.slice(cursor, matchIndex).trim();
      if (chunk) {
        segments.push({ kind: 'text', key: `t-${idx}`, content: chunk });
      }
    }

    const explicitSlot = match[1] ? Number(match[1]) : undefined;
    let slotImages: RetrievedImage[] = [];

    if (explicitSlot !== undefined) {
      slotImages = safeImages.filter(
        (img) => (img.slot ?? 1) === explicitSlot && !renderedIds.has(img.id)
      );
    } else if (matches.length === 1) {
      slotImages = safeImages.filter((img) => !renderedIds.has(img.id));
    } else {
      const nextImg = safeImages.find((img) => !renderedIds.has(img.id));
      if (nextImg) slotImages = [nextImg];
    }

    if (slotImages.length > 0) {
      slotImages.forEach((img) => renderedIds.add(img.id));
      segments.push({ kind: 'visuals', key: `v-${idx}`, items: slotImages });
    }

    cursor = matchIndex + match[0].length;
  });

  if (cursor < text.length) {
    const tail = text.slice(cursor).trim();
    if (tail) {
      segments.push({ kind: 'text', key: 't-end', content: tail });
    }
  }

  const leftoverImages = safeImages.filter((img) => !renderedIds.has(img.id));
  if (leftoverImages.length > 0) {
    segments.push({ kind: 'visuals', key: 'v-leftover', items: leftoverImages });
  }

  return (
    <div className="prose prose-blue dark:prose-invert prose-sm max-w-none text-[13px] sm:text-sm leading-relaxed text-[#38465F] dark:text-slate-200 prose-headings:font-display prose-headings:text-[#172033] dark:prose-headings:text-slate-100 break-words">
      {segments.map((seg) =>
        seg.kind === 'text' ? (
          <MathContent key={seg.key}>{seg.content}</MathContent>
        ) : (
          <RetrievedVisualGroup key={seg.key} images={seg.items} onZoom={onZoom} />
        )
      )}
    </div>
  );
}

export function StudyMode({ onOpenFlashcards, onOpenQuiz }: StudyModeProps) {
  const messages = useStore((state) => state.studyChatMessages);
  const setMessages = useStore((state) => state.setStudyChatMessages);
  const roadmap = useStore((state) => state.studyRoadmap);
  const setRoadmap = useStore((state) => state.setStudyRoadmap);
  const activeChatSessionId = useStore((state) => state.activeChatSessionId);
  const setActiveChatSessionId = useStore((state) => state.setActiveChatSessionId);
  const upsertChatHistory = useStore((state) => state.upsertChatHistory);
  const clearMessages = useStore((state) => state.clearStudyChatMessages);
  const addFlashcardSet = useStore((state) => state.addFlashcardSet);
  const setActiveFlashcardSetId = useStore((state) => state.setActiveFlashcardSetId);
  const addQuizSet = useStore((state) => state.addQuizSet);
  const setActiveQuizSetId = useStore((state) => state.setActiveQuizSetId);
  const recordStudyActivity = useStore((state) => state.recordStudyActivity);
  const addToast = useStore((state) => state.addToast);
  const liveTutorSettings = useStore((state) => state.liveTutorSettings);
  const setLiveTutorSetting = useStore((state) => state.setLiveTutorSetting);
  const activeQuickDoubt = useStore((state) => state.activeQuickDoubt);
  const liveTranscript = useStore((state) => state.liveTranscript);
  const updateLiveTranscriptMessage = useStore((state) => state.updateLiveTranscriptMessage);
  const clearLiveTranscript = useStore((state) => state.clearLiveTranscript);
  const memories = useStore((state) => state.memories);
  const pendingMemorySuggestions = useStore((state) => state.pendingMemorySuggestions);
  const queueMemorySuggestions = useStore((state) => state.queueMemorySuggestions);
  const approveMemorySuggestion = useStore((state) => state.approveMemorySuggestion);
  const dismissMemorySuggestion = useStore((state) => state.dismissMemorySuggestion);
  const isOnline = useOnlineStatus();

  const [subject, setSubject] = useState('Mathematics');
  const [chapterTopic, setChapterTopic] = useState('');

  const [inputText, setInputText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<StudyChatAttachment[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [convertingKey, setConvertingKey] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [canRetryLastTurn, setCanRetryLastTurn] = useState(false);
  const [savedToLibrary, setSavedToLibrary] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<PreviewImageModalState | null>(null);
  const [isRoadmapExpanded, setIsRoadmapExpanded] = useState(false);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [selectedTool, setSelectedTool] = useState<StudyToolMode>('auto');
  const [isToolMenuOpen, setIsToolMenuOpen] = useState(false);
  const [isMobileSetupOpen, setIsMobileSetupOpen] = useState(false);

  const [selectedVoice, setSelectedVoice] = useState<string>('Zephyr');
  const [isConsentModalOpen, setIsConsentModalOpen] = useState(false);
  const [isMemoryModalOpen, setIsMemoryModalOpen] = useState(false);
  const [visualLoadingId, setVisualLoadingId] = useState<string | null>(null);
  const [isExtractingMemories, setIsExtractingMemories] = useState(false);

  const {
    connectionState,
    isConnected: isLiveConnected,
    isMicActive,
    isMicMuted,
    isSpeakerMuted,
    isTutorSpeaking,
    micLevel,
    micPermissionDenied,
    errorMessage: liveErrorMessage,
    startSession: startLiveSession,
    endSession: endLiveSession,
    toggleMicMute,
    toggleSpeakerMute,
    sendTextMessage: sendLiveTextMessage,
    sendVideoFrame,
    sendContextUpdate,
  } = useGeminiLive();

  const screenAwareness = useScreenAwareness({
    enabled: liveTutorSettings.screenAwareness,
    consentGranted: liveTutorSettings.screenConsentGranted,
    sessionActive: isLiveConnected,
    pageRoute: 'study',
    pageTitle: 'AI Study',
    intervalMs: 3000,
    onFrameCaptured: (snapshot) => {
      sendVideoFrame(snapshot);
    },
  });

  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const discardRecordingRef = useRef(false);

  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [generatingAudioId, setGeneratingAudioId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioObjectUrlRef = useRef<string | null>(null);
  const playbackSessionRef = useRef(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const editTextareaRef = useRef<HTMLTextAreaElement>(null);
  const toolMenuRef = useRef<HTMLDivElement>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const autoSpeakRef = useRef(autoSpeak);
  const lastPersistedSignatureRef = useRef<string>('');

  useEffect(() => {
    autoSpeakRef.current = autoSpeak;
  }, [autoSpeak]);

  // Sync Quick Doubt & Screen Awareness updates into an active Gemini Live session
  const prevDoubtIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isLiveConnected) {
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
    isLiveConnected,
    liveTutorSettings.screenAwareness,
    liveTutorSettings.visualExplanations,
    sendContextUpdate,
  ]);

  useEffect(() => {
    if (!isLiveConnected) return;
    sendContextUpdate({
      screenAwarenessEnabled: liveTutorSettings.screenAwareness,
      visualExplanationsEnabled: liveTutorSettings.visualExplanations,
    });
  }, [
    isLiveConnected,
    liveTutorSettings.screenAwareness,
    liveTutorSettings.visualExplanations,
    sendContextUpdate,
  ]);

  useEffect(() => {
    if (messages.length === 0) {
      lastPersistedSignatureRef.current = '';
      return;
    }
    const sessionId = activeChatSessionId || `chat-${messages[0]?.createdAt || Date.now()}`;
    const lastMsg = messages[messages.length - 1];
    const roadmapSig = roadmap
      ? `${roadmap.topic}:${roadmap.currentStepIndex}:${roadmap.steps.map((s) => s.status).join(',')}`
      : '';
    const sig = `${sessionId}|${messages.length}|${lastMsg?.id ?? ''}|${lastMsg?.text.length ?? 0}|${roadmapSig}|${Boolean(lastMsg?.visualRectify)}`;
    if (sig === lastPersistedSignatureRef.current) return;
    lastPersistedSignatureRef.current = sig;

    upsertChatHistory({
      sessionId,
      messages,
      roadmap,
    });
  }, [messages, roadmap, activeChatSessionId, upsertChatHistory]);

  const isInitialScrollRef = useRef(true);

  useEffect(() => {
    isInitialScrollRef.current = true;
  }, [activeChatSessionId]);

  useEffect(() => {
    if (messages.length === 0 && liveTranscript.length === 0 && !isSending) {
      isInitialScrollRef.current = false;
      return;
    }
    const el = chatScrollRef.current;
    if (!el) return;
    const behavior: ScrollBehavior = isInitialScrollRef.current ? 'auto' : 'smooth';
    isInitialScrollRef.current = false;
    el.scrollTo({ top: el.scrollHeight, behavior });
  }, [messages, liveTranscript, isSending]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = '36px';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 36), 112);
    el.style.height = `${nextHeight}px`;
  }, [inputText]);

  useEffect(() => {
    if (editingMessageId && editTextareaRef.current) {
      const el = editTextareaRef.current;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    }
  }, [editingMessageId]);

  useEffect(() => {
    if (!isToolMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (toolMenuRef.current && !toolMenuRef.current.contains(e.target as Node)) {
        setIsToolMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsToolMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isToolMenuOpen]);

  const stopAudioPlayback = () => {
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
    setGeneratingAudioId(null);
    setSpeakingMessageId(null);
  };

  const cleanupRecordingResources = () => {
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
  };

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
  }, []);

  const playAudioChunk = async (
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
      setGeneratingAudioId(messageId);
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
          void playAudioChunk(messageId, chunks, index + 1, sessionId, nextPrefetch);
        } else {
          stopAudioPlayback();
        }
      };

      audio.onerror = () => {
        if (playbackSessionRef.current !== sessionId) return;
        stopAudioPlayback();
        setErrorMessage('Unable to play the generated voice audio.');
      };

      setGeneratingAudioId(null);
      setSpeakingMessageId(messageId);
      await audio.play();
    } catch (error: unknown) {
      if (playbackSessionRef.current !== sessionId) return;
      stopAudioPlayback();
      setErrorMessage(formatGeminiErrorMessage(error, 'Could not play voice audio right now.'));
    }
  };

  const speakMessage = (messageId: string, rawText: string) => {
    setErrorMessage(null);
    if (speakingMessageId === messageId || generatingAudioId === messageId) {
      stopAudioPlayback();
      return;
    }
    stopAudioPlayback();

    if (!isOnline) {
      setErrorMessage("You're offline. Voice playback requires an internet connection.");
      return;
    }

    const clean = prepareTextForSpeech(rawText);
    const chunks = splitTextIntoSpeechChunks(clean);
    if (chunks.length === 0) return;

    const sessionId = ++playbackSessionRef.current;
    void playAudioChunk(messageId, chunks, 0, sessionId);
  };

  const processFiles = async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;

    setErrorMessage(null);
    const remainingSlots = MAX_ATTACHMENTS_PER_MESSAGE - pendingAttachments.length;
    if (remainingSlots <= 0) {
      setErrorMessage(`You can attach up to ${MAX_ATTACHMENTS_PER_MESSAGE} files per message.`);
      return;
    }

    const nextItems: StudyChatAttachment[] = [];
    for (const file of fileArray.slice(0, remainingSlots)) {
      try {
        if (file.type.startsWith('image/')) {
          const dataUrl = await prepareImageDataUrl(file);
          nextItems.push({ kind: 'image', name: file.name || 'photo.jpg', dataUrl });
        } else if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
          if (file.size > MAX_PDF_FILE_BYTES) {
            throw new Error(`"${file.name}" is too large. Please keep PDFs under 2.2 MB.`);
          }
          const dataUrl = await readFileAsDataUrl(file);
          nextItems.push({ kind: 'pdf', name: file.name || 'document.pdf', dataUrl });
        } else if (isTextLikeFile(file)) {
          const rawText = await file.text();
          if (!rawText.trim()) {
            throw new Error(`"${file.name}" is empty.`);
          }
          const textContent = rawText.slice(0, MAX_TEXT_FILE_CHARS);
          nextItems.push({ kind: 'text', name: file.name || 'notes.txt', textContent });
        } else {
          throw new Error(
            `Unsupported file "${file.name}". Attach pictures (JPG, PNG, WebP, HEIC), PDFs, or text/Markdown files.`
          );
        }
      } catch (err: unknown) {
        setErrorMessage(err instanceof Error ? err.message : 'Failed to attach the selected file.');
      }
    }

    if (nextItems.length > 0) {
      setPendingAttachments((prev) => [...prev, ...nextItems].slice(0, MAX_ATTACHMENTS_PER_MESSAGE));
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      await processFiles(files);
    }
    e.target.value = '';
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      await processFiles(imageFiles);
    }
  };

  const buildContextPayload = (allMessages: StudyChatMessage[]): StudyChatTurn[] => {
    const recent = allMessages.slice(-MAX_CONTEXT_TURNS);
    let binaryIncluded = 0;

    const reversedTurns: StudyChatTurn[] = [];
    for (let i = recent.length - 1; i >= 0; i--) {
      const msg = recent[i];
      let mappedAttachments: StudyChatAttachment[] | undefined;

      if (msg.role === 'user' && msg.attachments && msg.attachments.length > 0) {
        mappedAttachments = msg.attachments.map((att) => {
          if ((att.kind === 'image' || att.kind === 'pdf') && att.dataUrl) {
            if (binaryIncluded < MAX_INLINE_BINARY_IN_CONTEXT) {
              binaryIncluded += 1;
              return att;
            }
            return { kind: att.kind, name: att.name };
          }
          return att;
        });
      }

      reversedTurns.push({
        role: msg.role,
        text: msg.text,
        attachments: mappedAttachments,
      });
    }

    return reversedTurns.reverse();
  };

  const runTutorTurn = async (
    historyToSend: StudyChatMessage[],
    roadmapOverride?: StudyRoadmap | null,
    toolOverride?: StudyToolMode
  ) => {
    const activeRoadmap = roadmapOverride !== undefined ? roadmapOverride : roadmap;
    const toolToUse = toolOverride ?? selectedTool;
    setIsSending(true);
    setErrorMessage(null);
    setCanRetryLastTurn(false);
    try {
      const chatResult = await studyChat(
        buildContextPayload(historyToSend),
        activeRoadmap,
        toolToUse
      );
      if (chatResult.roadmap !== undefined) {
        setRoadmap(chatResult.roadmap);
      }
      const replyText = chatResult.reply;
      const modelId = `m-${Date.now()}`;
      const modelMsg: StudyChatMessage = {
        id: modelId,
        role: 'model',
        text: replyText || 'I did not catch that—could you rephrase or share more detail?',
        images: chatResult.images && chatResult.images.length > 0 ? chatResult.images : undefined,
        createdAt: Date.now(),
      };
      setMessages((prev) => [...prev, modelMsg]);
      recordStudyActivity(1);

      if (autoSpeakRef.current && modelMsg.text) {
        speakMessage(modelId, modelMsg.text);
      }
    } catch (error: unknown) {
      setErrorMessage(
        formatGeminiErrorMessage(error, 'Failed to get a response. Please try again.')
      );
      setCanRetryLastTurn(true);
    } finally {
      setIsSending(false);
    }
  };

  const sendMessage = async (
    overrideText?: string,
    overrideAttachments?: StudyChatAttachment[],
    clearComposer = true,
    toolOverride?: StudyToolMode
  ) => {
    const textToSend = (overrideText ?? inputText).trim();
    const attachmentsToSend = overrideAttachments ?? pendingAttachments;
    if (!textToSend && attachmentsToSend.length === 0) return;

    // If a Gemini Live Voice session is active and no binary attachments are queued, forward directly into Live Voice
    if (isLiveConnected && attachmentsToSend.length === 0 && !toolOverride) {
      if (sendLiveTextMessage(textToSend)) {
        if (clearComposer) {
          setInputText('');
        }
        setIsToolMenuOpen(false);
      }
      return;
    }

    if (isSending) return;

    if (!isOnline) {
      setErrorMessage("You're offline. Connect to the internet to chat with your study tutor.");
      return;
    }

    setErrorMessage(null);
    setCanRetryLastTurn(false);
    setSavedToLibrary(false);

    const nowTs = Date.now();
    if (!activeChatSessionId) {
      setActiveChatSessionId(`chat-${nowTs}`);
    }

    const activeTool = toolOverride ?? selectedTool;
    const userMsg: StudyChatMessage = {
      id: `u-${nowTs}`,
      role: 'user',
      text: textToSend,
      attachments: attachmentsToSend.length > 0 ? attachmentsToSend : undefined,
      createdAt: nowTs,
      roadmapBefore: roadmap,
      toolMode: activeTool,
    };

    const updatedHistory = [...messages, userMsg];
    setMessages(updatedHistory);
    setIsToolMenuOpen(false);
    if (clearComposer) {
      setInputText('');
      setPendingAttachments([]);
    }

    await runTutorTurn(updatedHistory, roadmap, activeTool);
  };

  const handleRetryLastTurn = () => {
    if (isSending || messages.length === 0) return;
    const last = messages[messages.length - 1];
    if (!last || last.role !== 'user') {
      setCanRetryLastTurn(false);
      return;
    }
    const targetRoadmap = last.roadmapBefore !== undefined ? last.roadmapBefore : roadmap;
    const targetTool = last.toolMode ?? selectedTool;
    void runTutorTurn(messages, targetRoadmap, targetTool);
  };

  const startEditingMessage = (msg: StudyChatMessage) => {
    if (isSending || isTranscribing) return;
    setErrorMessage(null);
    setEditingMessageId(msg.id);
    setEditingText(msg.text);
  };

  const cancelEditingMessage = () => {
    setEditingMessageId(null);
    setEditingText('');
  };

  const saveEditedMessage = async (index: number) => {
    if (isSending || isTranscribing) return;
    const target = messages[index];
    if (!target || target.role !== 'user') return;

    const trimmed = editingText.trim();
    if (!trimmed && !(target.attachments && target.attachments.length > 0)) {
      return;
    }

    if (!isOnline) {
      setErrorMessage("You're offline. Connect to the internet to resend your edited command.");
      return;
    }

    stopAudioPlayback();
    setSavedToLibrary(false);
    setCanRetryLastTurn(false);

    const targetRoadmap =
      target.roadmapBefore !== undefined ? target.roadmapBefore : index === 0 ? null : roadmap;
    const targetTool = target.toolMode ?? selectedTool;

    const updatedUserMsg: StudyChatMessage = {
      ...target,
      text: trimmed,
      createdAt: Date.now(),
      roadmapBefore: targetRoadmap,
      toolMode: targetTool,
    };

    const nextHistory = [...messages.slice(0, index), updatedUserMsg];
    setEditingMessageId(null);
    setEditingText('');
    setRoadmap(targetRoadmap);
    setMessages(nextHistory);

    await runTutorTurn(nextHistory, targetRoadmap, targetTool);
  };

  const startVoiceRecording = async () => {
    setErrorMessage(null);
    if (!isOnline) {
      setErrorMessage("You're offline. Voice chat requires an internet connection.");
      return;
    }
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setErrorMessage('Voice recording is not supported in this browser.');
      return;
    }

    stopAudioPlayback();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const candidateMimeTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const supportedMime = candidateMimeTypes.find((type) =>
        MediaRecorder.isTypeSupported(type)
      );

      const recorder = supportedMime
        ? new MediaRecorder(stream, { mimeType: supportedMime })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      discardRecordingRef.current = false;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const shouldDiscard = discardRecordingRef.current;
        const mimeType = recorder.mimeType || supportedMime || 'audio/webm';
        const chunks = [...audioChunksRef.current];
        cleanupRecordingResources();

        if (shouldDiscard || chunks.length === 0) {
          return;
        }

        const audioBlob = new Blob(chunks, { type: mimeType });
        if (audioBlob.size < 400) {
          setErrorMessage('Recording was too short. Hold or speak a bit longer.');
          return;
        }

        setIsTranscribing(true);
        try {
          const audioDataUrl = await readBlobAsDataUrl(audioBlob);
          const transcript = await transcribeAudio(audioDataUrl);
          if (!transcript.trim()) {
            setErrorMessage("Didn't catch any speech—try speaking a bit closer to your mic.");
            return;
          }
          await sendMessage(transcript, pendingAttachments, true);
        } catch (err: unknown) {
          setErrorMessage(
            formatGeminiErrorMessage(err, 'Could not transcribe your voice. Please try again.')
          );
        } finally {
          setIsTranscribing(false);
        }
      };

      recorder.start(250);
      setIsRecording(true);
      setRecordingSeconds(0);
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((prev) => {
          if (prev >= 119) {
            recorder.stop();
            return prev;
          }
          return prev + 1;
        });
      }, 1000);
    } catch {
      cleanupRecordingResources();
      setErrorMessage('Microphone access was denied. Please allow mic permission in your browser.');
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
    setErrorMessage(null);
    if (!isOnline) {
      setErrorMessage("You're offline. Gemini Live Voice requires an internet connection.");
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
    stopAudioPlayback();
    if (isRecording) cancelRecording();

    const summary = extractVisibleScreenTextSummary();
    await startLiveSession({
      voiceName: selectedVoice,
      quickDoubt: activeQuickDoubt,
      screenMeta: {
        pageRoute: 'study',
        pageTitle: chapterTopic.trim() ? `AI Study · ${chapterTopic.trim()}` : `AI Study · ${subject}`,
        visibleHeading: summary.visibleHeading,
        visibleTextSummary: summary.visibleTextSummary,
      },
      enableMic: true,
    });
  };

  const handleExtractMemories = useCallback(async () => {
    if (!liveTutorSettings.persistentMemory || liveTranscript.length < 2 || isExtractingMemories) {
      return;
    }
    setIsExtractingMemories(true);
    try {
      const summaryText = liveTranscript
        .slice(-14)
        .map((m) => `${m.role === 'user' ? 'Student' : 'Tutor'}: ${m.text}`)
        .join('\n');
      const extracted = await extractLearningMemories({
        conversationSummary: summaryText,
        subjectHint: activeQuickDoubt?.subjectHint || subject,
      });
      if (extracted.length > 0) {
        queueMemorySuggestions(extracted);
        addToast({
          title: `${extracted.length} learning memory suggestion${extracted.length > 1 ? 's' : ''} ready`,
          description: 'Review and approve right inside AI Study or Memories.',
          tone: 'info',
        });
      } else {
        addToast({
          title: 'No new durable memories found',
          description: 'Your saved learning memory is already up to date.',
          tone: 'info',
        });
      }
    } catch {
      addToast({
        title: 'Could not extract memories right now',
        tone: 'warning',
      });
    } finally {
      setIsExtractingMemories(false);
    }
  }, [
    activeQuickDoubt?.subjectHint,
    addToast,
    isExtractingMemories,
    liveTranscript,
    liveTutorSettings.persistentMemory,
    queueMemorySuggestions,
    subject,
  ]);

  const handleEndLive = async () => {
    await endLiveSession();
    if (
      liveTutorSettings.persistentMemory &&
      liveTranscript.length >= 3 &&
      pendingMemorySuggestions.length === 0
    ) {
      void handleExtractMemories();
    }
  };

  const handleVisualizeChatMessage = async (msg: StudyChatMessage) => {
    if (!liveTutorSettings.visualExplanations || !isOnline) return;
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
            pageRoute: 'study',
            pageTitle: 'AI Study',
          }).catch(() => null));
        if (snap) imageUrl = snap.imageDataUrl;
      }

      const result = await generateVisualRectifyApi({
        prompt: `Create a visual explanation or step-by-step rectification for this concept:\n${msg.text.slice(0, 1200)}`,
        selectedText: activeQuickDoubt?.selectedText,
        pageTitle: activeQuickDoubt?.pageTitle || 'AI Study',
        sectionTitle: activeQuickDoubt?.sectionTitle || chapterTopic || subject,
        nearbyContext: activeQuickDoubt?.nearbyContext,
        imageUrl,
      });

      setMessages((prev) =>
        prev.map((m) =>
          m.id === msg.id
            ? {
                ...m,
                visualRectify: result,
                ...(imageUrl && result.highlights.length > 0 ? { snapshotPreviewUrl: imageUrl } : {}),
              }
            : m
        )
      );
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

  const handleVisualizeLiveMessage = async (msg: LiveTranscriptMessage) => {
    if (!liveTutorSettings.visualExplanations || !isOnline) return;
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
            pageRoute: 'study',
            pageTitle: 'AI Study',
          }).catch(() => null));
        if (snap) imageUrl = snap.imageDataUrl;
      }

      const result = await generateVisualRectifyApi({
        prompt: `Create a visual explanation or step-by-step rectification for this concept:\n${msg.text.slice(0, 1200)}`,
        selectedText: activeQuickDoubt?.selectedText,
        pageTitle: activeQuickDoubt?.pageTitle || 'AI Study',
        sectionTitle: activeQuickDoubt?.sectionTitle || chapterTopic || subject,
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

  const handleSaveChatToLibrary = () => {
    if (messages.length === 0 || savedToLibrary) return;
    const sessionId = activeChatSessionId || `chat-${messages[0]?.createdAt || Date.now()}`;
    upsertChatHistory({
      sessionId,
      messages,
      roadmap,
      syncSource: 'online',
    });
    setSavedToLibrary(true);
  };

  const handleNewChat = () => {
    stopAudioPlayback();
    if (isRecording) cancelRecording();
    if (isLiveConnected || connectionState === 'connecting' || connectionState === 'reconnecting') {
      void endLiveSession();
    }
    clearMessages();
    clearLiveTranscript();
    setInputText('');
    setPendingAttachments([]);
    setErrorMessage(null);
    setCanRetryLastTurn(false);
    setSavedToLibrary(false);
    setIsRoadmapExpanded(false);
    setEditingMessageId(null);
    setEditingText('');
    setIsToolMenuOpen(false);
  };

  const handleSelectRoadmapStep = (step: StudyRoadmap['steps'][number], index: number) => {
    if (isSending || isTranscribing) return;
    setIsRoadmapExpanded(false);
    const prompt =
      step.status === 'completed'
        ? `Let's review Step ${index + 1}: ${step.title}`
        : `Let's work on Step ${index + 1}: ${step.title}`;
    void sendMessage(prompt, [], false);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const deriveChatTopicTitle = (fallback: string) => {
    const firstUser = messages.find((m) => m.role === 'user' && m.text.trim())?.text.trim();
    const candidate = roadmap?.topic || chapterTopic.trim() || firstUser || fallback;
    return candidate.length > 48 ? `${candidate.slice(0, 48).trimEnd()}...` : candidate;
  };

  const handleTurnIntoFlashcards = async (msgId: string, rawText: string) => {
    const cleanSource = rawText.replace(/\n*\[\[VISUAL_IMAGE(?:_\d+)?\]\]\n*/g, '\n').trim();
    if (!cleanSource || convertingKey) return;
    if (!isOnline) {
      setErrorMessage("You're offline. Connect to generate flashcards from this reply.");
      return;
    }

    const key = `fc-${msgId}`;
    setConvertingKey(key);
    setErrorMessage(null);
    try {
      const cards = await generateFlashcards(cleanSource);
      const setId = `fc-${Date.now()}`;
      const title = `${deriveChatTopicTitle('Study Chat')} Flashcards`;
      addFlashcardSet({
        id: setId,
        noteId: activeChatSessionId || '',
        title,
        cards: cards.map((c) => ({ ...c, mastery: 'unseen' as const })),
        updatedAt: new Date().toISOString(),
      });
      setActiveFlashcardSetId(setId);
      recordStudyActivity(1);
      addToast({
        title: 'Flashcards created',
        description: `${cards.length} cards added to your library.`,
        tone: 'success',
        actionLabel: onOpenFlashcards ? 'Study now' : undefined,
        onAction: onOpenFlashcards,
      });
      onOpenFlashcards?.();
    } catch (err: unknown) {
      setErrorMessage(formatGeminiErrorMessage(err, 'Could not generate flashcards from reply.'));
    } finally {
      setConvertingKey(null);
    }
  };

  const handleTurnIntoQuiz = async (msgId: string, rawText: string) => {
    const cleanSource = rawText.replace(/\n*\[\[VISUAL_IMAGE(?:_\d+)?\]\]\n*/g, '\n').trim();
    if (!cleanSource || convertingKey) return;
    if (!isOnline) {
      setErrorMessage("You're offline. Connect to generate a quiz from this reply.");
      return;
    }

    const key = `quiz-${msgId}`;
    setConvertingKey(key);
    setErrorMessage(null);
    try {
      const questions = await generateQuiz(cleanSource);
      const quizId = `quiz-${Date.now()}`;
      const title = `${deriveChatTopicTitle('Study Chat')} Quiz`;
      addQuizSet({
        id: quizId,
        noteId: activeChatSessionId || '',
        title,
        questions,
        updatedAt: new Date().toISOString(),
      });
      setActiveQuizSetId(quizId);
      recordStudyActivity(1);
      addToast({
        title: 'Quiz created',
        description: `${questions.length} questions ready to practice.`,
        tone: 'success',
        actionLabel: onOpenQuiz ? 'Take quiz' : undefined,
        onAction: onOpenQuiz,
      });
      onOpenQuiz?.();
    } catch (err: unknown) {
      setErrorMessage(formatGeminiErrorMessage(err, 'Could not generate a quiz from reply.'));
    } finally {
      setConvertingKey(null);
    }
  };

  const handleStartGuidedTopic = () => {
    const topicText = chapterTopic.trim();
    const prompt = topicText
      ? `Teach me ${subject}: "${topicText}" step by step using Teach -> Ask -> Evaluate -> Explain -> Continue.`
      : `Let's start a guided Class 10 ${subject} study session. Suggest a key chapter and teach step 1, then ask a check question.`;
    setSelectedTool('roadmap');
    void sendMessage(prompt, [], false, 'roadmap');
  };

  const lastModelMsgId = [...messages].reverse().find((m) => m.role === 'model')?.id;
  const totalSteps = roadmap?.steps.length ?? 0;
  const completedSteps = roadmap?.steps.filter((s) => s.status === 'completed').length ?? 0;
  const isRoadmapFinished = totalSteps > 0 && completedSteps === totalSteps;

  const activeToolOption = STUDY_TOOL_OPTIONS.find((t) => t.id === selectedTool);
  const isLiveConnecting = connectionState === 'connecting' || connectionState === 'reconnecting';
  const hasComposerDraft = Boolean(inputText.trim() || pendingAttachments.length > 0);

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:max-w-[1480px] lg:w-full lg:mx-auto lg:px-8 lg:py-5">
      <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_272px] lg:gap-4">
        {/* Main Conversational Chat Surface */}
        <div className="flex-1 min-h-0 flex flex-col bg-white dark:bg-[#0D1425] lg:dark:bg-[#131C31] lg:border lg:border-[#E7EBF3] lg:dark:border-[#24324D] lg:rounded-[20px] lg:shadow-[0_4px_18px_rgba(25,41,74,0.04)] overflow-hidden">

          {/* Mobile/Tablet Session Setup Drawer */}
          {isMobileSetupOpen && (
            <div className="lg:hidden px-3.5 py-3 border-b border-[#E7EBF3] dark:border-[#24324D] bg-[#F6F8FD] dark:bg-[#111A2E] space-y-2.5 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#5C6980] dark:text-slate-400">
                  Session Setup
                </span>
                <button
                  type="button"
                  onClick={() => setIsMobileSetupOpen(false)}
                  aria-label="Close session setup"
                  className="p-1 text-[#748097] hover:text-[#172033] dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  aria-label="Mobile study subject"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#0D1425] text-xs font-semibold text-[#172033] dark:text-slate-100 outline-none focus:border-[#315FE8]"
                >
                  {STUDY_SUBJECTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={chapterTopic}
                  onChange={(e) => setChapterTopic(e.target.value)}
                  placeholder="Chapter or concept (optional)..."
                  className="w-full h-9 px-2.5 rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#0D1425] text-xs text-[#172033] dark:text-slate-100 placeholder:text-[#94A3B8] outline-none focus:border-[#315FE8]"
                />
              </div>
              <button
                type="button"
                disabled={isSending || !isOnline}
                onClick={() => {
                  setIsMobileSetupOpen(false);
                  handleStartGuidedTopic();
                }}
                className="w-full min-h-[38px] rounded-[10px] bg-[#192D5A] dark:bg-[#315FE8] text-white text-xs font-bold transition-colors disabled:opacity-50"
              >
                Start guided lesson →
              </button>
            </div>
          )}

          {/* Visual Learning Roadmap Progress Strip */}
          {roadmap && totalSteps > 0 && (
            <div className="px-3.5 sm:px-5 pt-2 bg-[#FAFBFD] dark:bg-[#0E1628] shrink-0">
              <RoadmapProgress
                roadmap={roadmap}
                isExpanded={isRoadmapExpanded}
                disabled={isSending || isTranscribing}
                onToggleExpand={() => setIsRoadmapExpanded((prev) => !prev)}
                onSelectStep={handleSelectRoadmapStep}
                onClose={() => {
                  setRoadmap(null);
                  setIsRoadmapExpanded(false);
                }}
              />
            </div>
          )}

          {/* Scrollable Chat Thread */}
          <div
            ref={chatScrollRef}
            className="flex-1 min-h-0 overflow-y-auto px-3.5 sm:px-6 py-4 sm:py-5 bg-white dark:bg-[#0B1222] space-y-4"
          >
            {messages.length === 0 &&
            liveTranscript.length === 0 &&
            !isLiveConnected &&
            !isLiveConnecting ? (
              <div className="max-w-2xl space-y-4">
                <div className="flex items-start gap-2.5 sm:gap-3">
                  <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-[10px] bg-[#EDF2FF] dark:bg-[#1A2D55] border border-[#DCE5FD] dark:border-[#2C467A] text-[#315FE8] dark:text-[#60A5FA] flex items-center justify-center shrink-0 mt-0.5">
                    <GraduationCap className="w-4 h-4" />
                  </div>
                  <div className="rounded-[6px_20px_20px_20px] bg-[#F4F6FB] dark:bg-[#131D33] border border-[#EAEFF7] dark:border-[#22304D] px-4 py-3.5 text-[13px] sm:text-sm text-[#38465F] dark:text-slate-200 leading-relaxed space-y-2.5">
                    <p>
                      Hi! Tell me a chapter, doubt, upload a photo of a question, or tap the blue voice button for{' '}
                      <strong className="font-semibold text-[#172033] dark:text-white">
                        Gemini Live Voice
                      </strong>
                      . We&apos;ll go step by step:{' '}
                      <strong className="font-semibold text-[#172033] dark:text-white">
                        Teach → Ask → Evaluate → Continue
                      </strong>
                      .
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {[
                        {
                          label: 'Trigonometric ratios',
                          subj: 'Mathematics',
                          prompt: 'Teach me Trigonometric ratios step by step with a solved example.',
                        },
                        {
                          label: "Ohm's law & circuits",
                          subj: 'Physical Science',
                          prompt: "Explain Ohm's law and electric resistance step by step.",
                        },
                        {
                          label: 'Quadratic equations',
                          subj: 'Mathematics',
                          prompt: 'Teach me how to solve quadratic equations step by step.',
                        },
                      ].map((starter) => (
                        <button
                          key={starter.label}
                          type="button"
                          onClick={() => {
                            setSubject(starter.subj);
                            setChapterTopic(starter.label);
                            setInputText(starter.prompt);
                            textareaRef.current?.focus();
                          }}
                          className="inline-flex items-center min-h-[34px] px-3 py-1 rounded-full bg-white dark:bg-[#0D1425] border border-[#DCE3F0] dark:border-[#263656] hover:border-[#315FE8] text-xs font-semibold text-[#172033] dark:text-slate-100 hover:text-[#315FE8] dark:hover:text-[#60A5FA] transition-colors"
                        >
                          {starter.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              messages.map((msg, msgIndex) => {
                const isUser = msg.role === 'user';
                const isThisGenerating = generatingAudioId === msg.id;
                const isThisSpeaking = speakingMessageId === msg.id;
                const isEditingThis = isUser && editingMessageId === msg.id;
                const timeLabel = formatMessageTime(msg.createdAt);

                return (
                  <div
                    key={msg.id}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={
                        isUser
                          ? isEditingThis
                            ? 'w-full max-w-[94%] sm:max-w-[82%] space-y-2'
                            : 'max-w-[88%] sm:max-w-[78%] space-y-1'
                          : 'w-full max-w-[96%] sm:max-w-[92%]'
                      }
                    >
                      {isUser ? (
                        isEditingThis ? (
                          <div className="bg-white dark:bg-[#131C31] border border-[#315FE8] rounded-[16px] p-3 shadow-xs space-y-2.5">
                            {msg.attachments && msg.attachments.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {msg.attachments.map((att, idx) => (
                                  <span
                                    key={idx}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#EDF2FF] dark:bg-blue-500/15 text-[#315FE8] dark:text-blue-300 text-xs font-medium"
                                  >
                                    {att.kind === 'image' ? (
                                      <ImageIcon className="w-3 h-3 shrink-0" />
                                    ) : (
                                      <FileText className="w-3 h-3 shrink-0" />
                                    )}
                                    <span className="truncate max-w-[140px]">
                                      {att.name || att.kind}
                                    </span>
                                  </span>
                                ))}
                              </div>
                            )}
                            <textarea
                              ref={editTextareaRef}
                              rows={3}
                              value={editingText}
                              onChange={(e) => setEditingText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  e.preventDefault();
                                  cancelEditingMessage();
                                } else if (e.key === 'Enter' && !e.shiftKey) {
                                  e.preventDefault();
                                  void saveEditedMessage(msgIndex);
                                }
                              }}
                              aria-label="Edit your command"
                              className="w-full min-h-[72px] max-h-48 rounded-[10px] border border-[#E7EBF3] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#0E1628] px-3 py-2 text-sm text-[#172033] dark:text-slate-100 outline-none focus:border-[#315FE8] resize-y"
                            />
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={cancelEditingMessage}
                                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-[#748097] hover:bg-[#F5F7FB] dark:hover:bg-[#1C2946]"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={
                                  isSending ||
                                  isTranscribing ||
                                  (!editingText.trim() && !(msg.attachments && msg.attachments.length > 0))
                                }
                                onClick={() => void saveEditedMessage(msgIndex)}
                                className="px-3.5 py-1.5 rounded-lg bg-[#315FE8] text-white text-xs font-bold hover:bg-[#2448C7] disabled:opacity-45"
                              >
                                Save &amp; Send
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="group/msg flex items-end justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={isSending || isTranscribing}
                              onClick={() => startEditingMessage(msg)}
                              aria-label="Edit message"
                              title="Edit message"
                              className="w-7 h-7 inline-flex items-center justify-center rounded-full text-[#94A3B8] opacity-60 sm:opacity-0 sm:group-hover/msg:opacity-100 focus-visible:opacity-100 hover:text-[#172033] dark:hover:text-white hover:bg-[#F0F3F9] dark:hover:bg-[#162038] disabled:opacity-30 transition-all shrink-0 mb-1"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <div className="bg-[#192D5A] dark:bg-[#234394] text-white rounded-[20px] rounded-br-[6px] px-4 py-2.5 shadow-[0_2px_10px_rgba(25,45,90,0.12)] space-y-2 min-w-0">
                              {msg.attachments && msg.attachments.length > 0 && (
                                <div className="flex flex-wrap gap-2">
                                  {msg.attachments.map((att, idx) =>
                                    att.kind === 'image' && att.dataUrl ? (
                                      <button
                                        key={idx}
                                        type="button"
                                        onClick={() =>
                                          setPreviewImage({
                                            url: att.dataUrl!,
                                            caption: att.name || 'Study attachment',
                                          })
                                        }
                                        className="block rounded-lg overflow-hidden border border-white/20"
                                        aria-label={`View ${att.name || 'attached image'}`}
                                      >
                                        <img
                                          src={att.dataUrl}
                                          alt={att.name || 'Study attachment'}
                                          className="w-24 h-24 object-cover"
                                        />
                                      </button>
                                    ) : (
                                      <div
                                        key={idx}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/15 text-xs text-white"
                                      >
                                        <FileText className="w-3.5 h-3.5 shrink-0" />
                                        <span className="truncate max-w-[160px]">
                                          {att.name || att.kind}
                                        </span>
                                      </div>
                                    )
                                  )}
                                </div>
                              )}
                              {msg.text && (
                                <div className="text-[13.5px] sm:text-sm leading-relaxed whitespace-pre-wrap break-words font-normal text-white">
                                  <MathContent variant="inline">{msg.text}</MathContent>
                                </div>
                              )}
                              {timeLabel && (
                                <div className="flex justify-end pt-0.5">
                                  <span className="text-[10px] text-white/65 tabular-nums">
                                    {timeLabel}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                        )
                      ) : (
                        <div className="flex items-start gap-2.5 sm:gap-3">
                          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-[10px] bg-[#EDF2FF] dark:bg-[#1A2D55] border border-[#DCE5FD] dark:border-[#2C467A] text-[#315FE8] dark:text-[#60A5FA] flex items-center justify-center shrink-0 mt-0.5">
                            <GraduationCap className="w-4 h-4" />
                          </div>
                          <div className="flex-1 min-w-0 space-y-2">
                            <div className="rounded-[6px_20px_20px_20px] bg-[#F4F6FB] dark:bg-[#131D33] border border-[#EAEFF7] dark:border-[#22304D] px-4 py-3.5 space-y-3">
                              <StudyReplyWithVisuals
                                text={msg.text}
                                images={msg.images}
                                onZoom={(preview) => setPreviewImage(preview)}
                              />

                              {msg.visualRectify && (
                                <VisualExplanationCard
                                  result={msg.visualRectify}
                                  snapshotPreviewUrl={msg.snapshotPreviewUrl}
                                />
                              )}

                              <div className="flex items-center justify-between gap-1 pt-2 border-t border-[#E4E9F3] dark:border-[#22304D] overflow-x-auto hide-scrollbar">
                                <button
                                  type="button"
                                  onClick={() => speakMessage(msg.id, msg.text)}
                                  className={`inline-flex items-center gap-1 text-[11px] font-semibold py-1 px-1.5 rounded-md whitespace-nowrap shrink-0 transition-colors ${
                                    isThisSpeaking || isThisGenerating
                                      ? 'text-[#315FE8] dark:text-blue-400 bg-[#EDF2FF] dark:bg-blue-500/15'
                                      : 'text-[#69758B] dark:text-slate-400 hover:text-[#172033] dark:hover:text-white'
                                  }`}
                                >
                                  {isThisGenerating ? (
                                    <>
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                      <span>Loading</span>
                                    </>
                                  ) : isThisSpeaking ? (
                                    <>
                                      <VolumeX className="w-3 h-3" />
                                      <span>Stop</span>
                                    </>
                                  ) : (
                                    <>
                                      <Volume2 className="w-3 h-3" />
                                      <span>Listen</span>
                                    </>
                                  )}
                                </button>

                                {liveTutorSettings.visualExplanations &&
                                  !msg.visualRectify &&
                                  isOnline && (
                                    <button
                                      type="button"
                                      disabled={visualLoadingId === msg.id}
                                      onClick={() => void handleVisualizeChatMessage(msg)}
                                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#315FE8] dark:text-[#60A5FA] hover:bg-[#EDF2FF] dark:hover:bg-[#1A2D55] py-1 px-1.5 rounded-md whitespace-nowrap shrink-0 disabled:opacity-50"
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
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#69758B] dark:text-slate-400 hover:text-[#172033] dark:hover:text-white py-1 px-1.5 rounded-md whitespace-nowrap shrink-0"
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

                                {msg.id === lastModelMsgId && (
                                  <>
                                    {roadmap && !isRoadmapFinished && (
                                      <button
                                        type="button"
                                        disabled={isSending || isTranscribing}
                                        onClick={() =>
                                          void sendMessage('Got it, continue to the next step.', [], false)
                                        }
                                        className="inline-flex items-center gap-1 text-[11px] font-bold text-[#315FE8] dark:text-blue-300 bg-[#EDF2FF] dark:bg-[#1D325E] hover:bg-[#DFE8FF] py-1 px-2 rounded-md whitespace-nowrap shrink-0 disabled:opacity-50"
                                      >
                                        <span>Next step</span>
                                        <ArrowRight className="w-3 h-3" />
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      onClick={() => {
                                        const next = !autoSpeak;
                                        setAutoSpeak(next);
                                        if (!next) stopAudioPlayback();
                                      }}
                                      className={`inline-flex items-center gap-1 text-[11px] font-semibold py-1 px-1.5 rounded-md whitespace-nowrap shrink-0 ${
                                        autoSpeak
                                          ? 'text-[#315FE8] dark:text-blue-400 bg-[#EDF2FF] dark:bg-blue-500/15'
                                          : 'text-[#69758B] dark:text-slate-400 hover:text-[#172033] dark:hover:text-white'
                                      }`}
                                      aria-pressed={autoSpeak}
                                    >
                                      <span>{autoSpeak ? 'Voice On' : 'Voice'}</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={handleNewChat}
                                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#69758B] dark:text-slate-400 hover:text-[#172033] dark:hover:text-white py-1 px-1.5 rounded-md whitespace-nowrap shrink-0 ml-auto"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                      <span>New</span>
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>

                            {isOnline && !isSending && msg.id === lastModelMsgId && (
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={Boolean(convertingKey)}
                                  onClick={() => void handleTurnIntoFlashcards(msg.id, msg.text)}
                                  className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-full border border-[#E2E8F2] dark:border-[#24324D] bg-white dark:bg-[#131C31] hover:border-[#315FE8] text-xs font-semibold text-[#172033] dark:text-white disabled:opacity-50"
                                >
                                  {convertingKey === `fc-${msg.id}` ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#315FE8]" />
                                  ) : (
                                    <Layers className="w-3.5 h-3.5 text-[#315FE8]" />
                                  )}
                                  <span>Turn into Flashcards</span>
                                </button>

                                <button
                                  type="button"
                                  disabled={Boolean(convertingKey)}
                                  onClick={() => void handleTurnIntoQuiz(msg.id, msg.text)}
                                  className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-full border border-[#E2E8F2] dark:border-[#24324D] bg-white dark:bg-[#131C31] hover:border-[#315FE8] text-xs font-semibold text-[#172033] dark:text-white disabled:opacity-50"
                                >
                                  {convertingKey === `quiz-${msg.id}` ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#7954C7]" />
                                  ) : (
                                    <GraduationCap className="w-3.5 h-3.5 text-[#7954C7]" />
                                  )}
                                  <span>Quiz Me</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {/* Inline Gemini Live Voice Conversation Stream */}
            {(liveTranscript.length > 0 || isLiveConnected || isLiveConnecting) && (
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#315FE8] dark:text-[#60A5FA]">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        isLiveConnected
                          ? 'bg-emerald-500 animate-pulse'
                          : isLiveConnecting
                            ? 'bg-amber-500 animate-pulse'
                            : 'bg-[#315FE8]'
                      }`}
                    />
                    <span>
                      {isLiveConnected
                        ? 'Gemini Live Voice Session'
                        : isLiveConnecting
                          ? 'Connecting Gemini Live...'
                          : 'Recent Live Voice Transcript'}
                    </span>
                  </div>
                  {!isLiveConnected && !isLiveConnecting && liveTranscript.length > 0 && (
                    <button
                      type="button"
                      onClick={() => clearLiveTranscript()}
                      className="text-[11px] font-semibold text-[#64748B] hover:text-[#172033] dark:hover:text-white"
                    >
                      Clear voice transcript
                    </button>
                  )}
                </div>

                {liveTranscript.map((lmsg) => {
                  if (lmsg.role === 'user') {
                    return (
                      <div key={lmsg.id} className="flex justify-end">
                        <div className="max-w-[88%] sm:max-w-[78%] rounded-[20px] rounded-br-[6px] bg-[#192D5A] dark:bg-[#234394] text-white px-4 py-2.5 shadow-xs">
                          <div className="flex items-center gap-1.5 text-[10px] font-semibold text-blue-200 mb-0.5">
                            {lmsg.source === 'voice' && <Mic className="w-3 h-3" />}
                            <span>{lmsg.source === 'voice' ? 'Spoken' : 'You'}</span>
                            {lmsg.isPartial && <span className="opacity-80">· listening...</span>}
                          </div>
                          <p className="text-[13.5px] sm:text-sm leading-relaxed whitespace-pre-wrap">
                            {lmsg.text}
                          </p>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div key={lmsg.id} className="flex justify-start">
                      <div className="w-full max-w-[96%] sm:max-w-[92%] flex items-start gap-2.5 sm:gap-3">
                        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-[10px] bg-[#EDF2FF] dark:bg-[#1A2D55] border border-[#DCE5FD] dark:border-[#2C467A] text-[#315FE8] dark:text-[#60A5FA] flex items-center justify-center shrink-0 mt-0.5">
                          <Sparkles className="w-4 h-4" />
                        </div>
                        <div className="flex-1 min-w-0 rounded-[6px_20px_20px_20px] bg-[#F4F6FB] dark:bg-[#131D33] border border-[#EAEFF7] dark:border-[#22304D] px-4 py-3 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#315FE8] dark:text-[#60A5FA]">
                              <span>PRO Live Tutor</span>
                              {lmsg.isPartial && (
                                <span className="text-[#64748B] dark:text-slate-400 font-normal">
                                  {isTutorSpeaking ? '· speaking...' : '· responding...'}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1">
                              {liveTutorSettings.visualExplanations &&
                                !lmsg.visualRectify &&
                                !lmsg.isPartial &&
                                lmsg.text &&
                                isOnline && (
                                  <button
                                    type="button"
                                    disabled={visualLoadingId === lmsg.id}
                                    onClick={() => void handleVisualizeLiveMessage(lmsg)}
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#315FE8] dark:text-[#60A5FA] hover:bg-[#EDF2FF] dark:hover:bg-[#1A2D55] py-1 px-1.5 rounded-md disabled:opacity-50"
                                  >
                                    {visualLoadingId === lmsg.id ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Layers className="w-3 h-3" />
                                    )}
                                    <span>Visualize</span>
                                  </button>
                                )}
                              <button
                                type="button"
                                onClick={() => void handleCopy(lmsg.id, lmsg.text)}
                                aria-label="Copy live response"
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#69758B] dark:text-slate-400 hover:text-[#172033] dark:hover:text-white py-1 px-1.5 rounded-md"
                              >
                                {copiedId === lmsg.id ? (
                                  <Check className="w-3 h-3 text-emerald-500" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            </div>
                          </div>

                          {lmsg.text && (
                            <div className="text-[13px] sm:text-sm text-[#38465F] dark:text-slate-200 leading-relaxed">
                              <MathContent variant="prose">{lmsg.text}</MathContent>
                            </div>
                          )}

                          {lmsg.visualRectify && (
                            <VisualExplanationCard
                              result={lmsg.visualRectify}
                              snapshotPreviewUrl={lmsg.snapshotPreviewUrl}
                            />
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {liveTutorSettings.persistentMemory && pendingMemorySuggestions.length > 0 && (
                  <div className="rounded-2xl border border-[#B9CAFF] dark:border-[#2C457A] bg-[#EDF2FF]/70 dark:bg-[#14203B] p-3 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#192D5A] dark:text-blue-200">
                      <Brain className="w-3.5 h-3.5 text-[#315FE8] dark:text-[#60A5FA]" />
                      <span>Save learning memory from this session?</span>
                    </div>
                    {pendingMemorySuggestions.slice(0, 2).map((s) => (
                      <div
                        key={s.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white dark:bg-[#0D1425] border border-[#DCE3F0] dark:border-[#24324D] px-3 py-2 text-xs"
                      >
                        <span className="text-[#172033] dark:text-slate-100 flex-1 min-w-[180px]">
                          <strong className="text-[#315FE8] dark:text-[#60A5FA]">{s.topic}: </strong>
                          {s.fact}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => approveMemorySuggestion(s.id)}
                            className="min-h-[30px] px-2.5 rounded-lg bg-[#192D5A] dark:bg-[#315FE8] text-white text-[11px] font-semibold"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => dismissMemorySuggestion(s.id)}
                            aria-label="Dismiss memory suggestion"
                            className="min-h-[30px] min-w-[30px] rounded-lg border border-[#DCE3F0] dark:border-[#24324D] inline-flex items-center justify-center text-[#64748B]"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {liveTutorSettings.persistentMemory &&
                  liveTranscript.length >= 2 &&
                  pendingMemorySuggestions.length === 0 && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={isExtractingMemories}
                        onClick={() => void handleExtractMemories()}
                        className="min-h-[34px] px-3 rounded-xl border border-[#DCE3F0] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-xs font-semibold text-[#475569] dark:text-slate-300 hover:bg-[#F5F7FB] dark:hover:bg-[#1A253D] inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        {isExtractingMemories ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#315FE8]" />
                        ) : (
                          <Brain className="w-3.5 h-3.5 text-[#315FE8] dark:text-[#60A5FA]" />
                        )}
                        <span>Remember Key Insight</span>
                      </button>
                    </div>
                  )}
              </div>
            )}

            {isSending && (
              <div className="flex items-center gap-2.5 text-xs font-semibold text-[#69758B] dark:text-slate-400">
                <div className="w-7 h-7 rounded-[10px] bg-[#EDF2FF] dark:bg-[#1A2D55] text-[#315FE8] flex items-center justify-center shrink-0">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                </div>
                <span>Preparing explanation...</span>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Inline Error & Live Warnings */}
          {(errorMessage || liveErrorMessage || screenAwareness.captureError || micPermissionDenied) && (
            <div
              data-no-capture="true"
              data-no-selection="true"
              className="mx-3.5 mb-2 space-y-1.5 shrink-0"
            >
              {(errorMessage || liveErrorMessage) && (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-2.5 rounded-[12px] border border-red-200 dark:border-rose-500/35 bg-red-50 dark:bg-rose-500/10 px-3 py-2 text-xs text-red-700 dark:text-rose-300"
                >
                  <span className="flex-1 min-w-0">{errorMessage || liveErrorMessage}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {liveErrorMessage && !isLiveConnected && !isLiveConnecting && (
                      <button
                        type="button"
                        onClick={() => void handleStartLive()}
                        className="px-2.5 py-1 rounded-lg bg-rose-700 text-white text-xs font-semibold hover:bg-rose-800"
                      >
                        Reconnect
                      </button>
                    )}
                    {canRetryLastTurn && errorMessage && (
                      <button
                        type="button"
                        onClick={handleRetryLastTurn}
                        disabled={isSending}
                        className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50"
                      >
                        Retry
                      </button>
                    )}
                    {errorMessage && (
                      <button
                        type="button"
                        onClick={() => {
                          setErrorMessage(null);
                          setCanRetryLastTurn(false);
                        }}
                        aria-label="Dismiss error"
                        className="p-1"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {screenAwareness.captureError && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-200">
                  {screenAwareness.captureError}
                </div>
              )}

              {micPermissionDenied && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-3 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">
                  Microphone access is blocked or unavailable. You can still type questions below and hear/read PRO&apos;s response.
                </div>
              )}
            </div>
          )}

          {/* Bottom Docked Live Controls + Capsule Composer */}
          <div
            ref={toolMenuRef}
            data-no-capture="true"
            data-no-selection="true"
            className="relative shrink-0 border-t border-[#E7EBF3] dark:border-[#1E2B45] bg-white dark:bg-[#0D1425] lg:dark:bg-[#131C31] px-3 sm:px-5 pt-2.5 pb-2.5 sm:pb-3.5 space-y-2"
          >
            {/* Active Live Voice & Screen Awareness Controls Strip */}
            {(isLiveConnected || isLiveConnecting || liveTutorSettings.screenAwareness) && (
              <div className="space-y-1.5">
                {isLiveConnected && liveTutorSettings.screenAwareness && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C7D6FA] dark:border-[#2C457A] bg-[#EDF2FF]/80 dark:bg-[#142240] px-3 py-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`h-2 w-2 rounded-full shrink-0 ${
                          screenAwareness.isActivelySharing && !screenAwareness.isPaused
                            ? 'bg-emerald-500 animate-pulse'
                            : 'bg-amber-500'
                        }`}
                      />
                      <span className="text-[11px] font-semibold text-[#192D5A] dark:text-blue-100 truncate">
                        {screenAwareness.isPaused
                          ? 'PRO Screen Sharing Paused'
                          : screenAwareness.isActivelySharing
                            ? 'Sharing Visible PRO Screen'
                            : 'Preparing PRO Screen Context...'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={
                          screenAwareness.isPaused
                            ? screenAwareness.resumeSharing
                            : screenAwareness.pauseSharing
                        }
                        className="min-h-[28px] px-2 rounded-lg border border-[#C7D6FA] dark:border-[#2D4782] bg-white dark:bg-[#0D1425] text-[11px] font-semibold text-[#192D5A] dark:text-blue-200 inline-flex items-center gap-1"
                      >
                        {screenAwareness.isPaused ? (
                          <>
                            <Play className="w-3 h-3" />
                            <span>Resume</span>
                          </>
                        ) : (
                          <>
                            <Pause className="w-3 h-3" />
                            <span>Pause</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={screenAwareness.isCapturing || screenAwareness.isPaused}
                        onClick={() => void screenAwareness.refreshSnapshot()}
                        aria-label="Refresh screen snapshot"
                        className="min-h-[28px] px-2 rounded-lg border border-[#C7D6FA] dark:border-[#2D4782] bg-white dark:bg-[#0D1425] text-[11px] font-semibold text-[#192D5A] dark:text-blue-200 inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${screenAwareness.isCapturing ? 'animate-spin' : ''}`}
                        />
                        <span className="hidden sm:inline">Refresh</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleToggleScreenAwareness}
                        className="min-h-[28px] px-2 rounded-lg bg-rose-600/10 text-rose-700 dark:text-rose-300 text-[11px] font-semibold"
                      >
                        Stop
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(isLiveConnected || isLiveConnecting) && (
                      <>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EDF2FF] dark:bg-[#1A2D55] text-[11px] font-bold text-[#315FE8] dark:text-[#60A5FA]">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                          <span>{isLiveConnecting ? 'Connecting Live...' : 'Live Voice On'}</span>
                        </span>

                        {isLiveConnected && (
                          <>
                            <button
                              type="button"
                              disabled={!isMicActive}
                              onClick={toggleMicMute}
                              aria-label={isMicMuted ? 'Unmute microphone' : 'Mute microphone'}
                              className={`min-h-[30px] px-2.5 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-45 ${
                                isMicMuted || !isMicActive
                                  ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                                  : 'border-[#DCE3F0] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[#172033] dark:text-slate-100'
                              }`}
                            >
                              {isMicMuted || !isMicActive ? (
                                <MicOff className="w-3.5 h-3.5" />
                              ) : (
                                <Mic className="w-3.5 h-3.5 text-[#315FE8] dark:text-[#60A5FA]" />
                              )}
                              <span>{isMicMuted ? 'Muted' : 'Mic'}</span>
                              {isMicActive && !isMicMuted && (
                                <span className="inline-flex items-end gap-0.5 h-3 ml-0.5" aria-hidden="true">
                                  {MIC_BAR_THRESHOLDS.map((th, idx) => (
                                    <span
                                      key={th}
                                      className={`w-0.5 rounded-full transition-colors ${
                                        micLevel >= th
                                          ? 'bg-[#315FE8] dark:bg-[#60A5FA]'
                                          : 'bg-[#DCE3F0] dark:bg-[#24324D]'
                                      } ${
                                        idx === 0
                                          ? 'h-1'
                                          : idx === 1
                                            ? 'h-1.5'
                                            : idx === 2
                                              ? 'h-2.5'
                                              : idx === 3
                                                ? 'h-2'
                                                : 'h-3'
                                      }`}
                                    />
                                  ))}
                                </span>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={toggleSpeakerMute}
                              aria-label={isSpeakerMuted ? 'Unmute tutor voice' : 'Mute tutor voice'}
                              className={`min-h-[30px] px-2.5 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                                isSpeakerMuted
                                  ? 'border-[#DCE3F0] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#0D1425] text-[#64748B]'
                                  : isTutorSpeaking
                                    ? 'border-[#315FE8] bg-[#EDF2FF] dark:bg-[#1A2D55] text-[#315FE8] dark:text-[#60A5FA]'
                                    : 'border-[#DCE3F0] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[#172033] dark:text-slate-100'
                              }`}
                            >
                              {isSpeakerMuted ? (
                                <VolumeX className="w-3.5 h-3.5" />
                              ) : (
                                <Volume2 className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {isSpeakerMuted ? 'Audio Off' : isTutorSpeaking ? 'Speaking' : 'Audio'}
                              </span>
                            </button>
                          </>
                        )}
                      </>
                    )}

                    {!isLiveConnected && !isLiveConnecting && liveTutorSettings.screenAwareness && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EDF2FF] dark:bg-[#1A2D55] text-[11px] font-semibold text-[#192D5A] dark:text-blue-200">
                        <Eye className="w-3.5 h-3.5 text-[#315FE8]" />
                        <span>Screen Awareness Ready</span>
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={liveTutorSettings.screenAwareness}
                    onClick={handleToggleScreenAwareness}
                    className={`min-h-[30px] px-2.5 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                      liveTutorSettings.screenAwareness
                        ? 'border-[#315FE8] bg-[#EDF2FF] dark:bg-[#1A2D55] text-[#192D5A] dark:text-blue-200'
                        : 'border-[#DCE3F0] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[#475569] dark:text-slate-300'
                    }`}
                  >
                    {liveTutorSettings.screenAwareness ? (
                      <Eye className="w-3.5 h-3.5 text-[#315FE8] dark:text-[#60A5FA]" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5 text-[#64748B]" />
                    )}
                    <span>Screen: {liveTutorSettings.screenAwareness ? 'ON' : 'OFF'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* + Popover: Attachments, Live Vision & Memory, Study Modes */}
            {isToolMenuOpen && (
              <div
                role="menu"
                aria-label="Add attachments, live vision, and study tools"
                className="absolute bottom-full left-3 sm:left-5 mb-2 w-72 max-w-[calc(100vw-1.5rem)] bg-white dark:bg-[#162038] border border-[#E7EBF3] dark:border-[#24324D] rounded-[16px] shadow-xl p-1.5 z-30 space-y-0.5 max-h-[70vh] overflow-y-auto"
              >
                <div className="px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#748097] dark:text-slate-400">
                  Add to Chat
                </div>
                <button
                  type="button"
                  role="menuitem"
                  disabled={pendingAttachments.length >= MAX_ATTACHMENTS_PER_MESSAGE}
                  onClick={() => {
                    setIsToolMenuOpen(false);
                    imageInputRef.current?.click();
                  }}
                  className="w-full text-left flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] text-[#172033] dark:text-slate-200 hover:bg-[#F5F7FB] dark:hover:bg-[#1E2B48] disabled:opacity-45"
                >
                  <ImagePlus className="w-4 h-4 text-[#315FE8] shrink-0" />
                  <div className="min-w-0 flex-1">
                    <span className="block text-xs font-bold">Upload Photo</span>
                    <span className="block text-[10px] text-[#748097] dark:text-slate-400">
                      Textbook page or diagram
                    </span>
                  </div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={pendingAttachments.length >= MAX_ATTACHMENTS_PER_MESSAGE}
                  onClick={() => {
                    setIsToolMenuOpen(false);
                    fileInputRef.current?.click();
                  }}
                  className="w-full text-left flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] text-[#172033] dark:text-slate-200 hover:bg-[#F5F7FB] dark:hover:bg-[#1E2B48] disabled:opacity-45"
                >
                  <Paperclip className="w-4 h-4 text-[#748097] shrink-0" />
                  <div className="min-w-0 flex-1">
                    <span className="block text-xs font-bold">Attach File</span>
                    <span className="block text-[10px] text-[#748097] dark:text-slate-400">
                      PDF (up to 2.2 MB) or TXT note
                    </span>
                  </div>
                </button>

                <div className="pt-1 mt-1 border-t border-[#E7EBF3] dark:border-[#24324D]">
                  <div className="px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#748097] dark:text-slate-400">
                    Live Vision &amp; Memory
                  </div>
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsToolMenuOpen(false);
                    handleToggleScreenAwareness();
                  }}
                  className="w-full text-left flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] text-[#172033] dark:text-slate-200 hover:bg-[#F5F7FB] dark:hover:bg-[#1E2B48]"
                >
                  {liveTutorSettings.screenAwareness ? (
                    <Eye className="w-4 h-4 text-[#315FE8] shrink-0" />
                  ) : (
                    <EyeOff className="w-4 h-4 text-[#748097] shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold">Screen Awareness</span>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                          liveTutorSettings.screenAwareness
                            ? 'bg-[#EDF2FF] dark:bg-[#1D325E] text-[#315FE8] dark:text-blue-200'
                            : 'bg-[#F0F2F7] dark:bg-[#1A253B] text-[#748097]'
                        }`}
                      >
                        {liveTutorSettings.screenAwareness ? 'ON' : 'OFF'}
                      </span>
                    </div>
                    <span className="block text-[10px] text-[#748097] dark:text-slate-400">
                      Share visible PRO page while live
                    </span>
                  </div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsToolMenuOpen(false);
                    setIsMemoryModalOpen(true);
                  }}
                  className="w-full text-left flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] text-[#172033] dark:text-slate-200 hover:bg-[#F5F7FB] dark:hover:bg-[#1E2B48]"
                >
                  <Brain className="w-4 h-4 text-[#315FE8] shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold">Learning Memories</span>
                      <span className="text-[10px] font-bold tabular-nums text-[#748097] dark:text-slate-400">
                        {memories.length + pendingMemorySuggestions.length}
                      </span>
                    </div>
                    <span className="block text-[10px] text-[#748097] dark:text-slate-400">
                      Inspect, edit, or clear saved facts
                    </span>
                  </div>
                </button>

                <div className="pt-1 mt-1 border-t border-[#E7EBF3] dark:border-[#24324D]">
                  <div className="px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#748097] dark:text-slate-400">
                    Study Modes
                  </div>
                </div>
                {STUDY_TOOL_OPTIONS.map((tool) => {
                  const isSelected = selectedTool === tool.id;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isSelected}
                      onClick={() => {
                        setSelectedTool(isSelected ? 'auto' : tool.id);
                        setIsToolMenuOpen(false);
                        textareaRef.current?.focus();
                      }}
                      className={`w-full text-left flex items-start gap-2.5 px-2.5 py-2 rounded-[10px] transition-colors ${
                        isSelected
                          ? 'bg-[#EDF2FF] dark:bg-[#1D325E] text-[#315FE8] dark:text-blue-200'
                          : 'text-[#172033] dark:text-slate-200 hover:bg-[#F5F7FB] dark:hover:bg-[#1E2B48]'
                      }`}
                    >
                      <span className="mt-0.5 shrink-0">{renderToolIcon(tool.id, 'w-4 h-4')}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold">{tool.label}</span>
                          {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </div>
                        <p className="text-[10px] text-[#748097] dark:text-slate-400">
                          {tool.description}
                        </p>
                      </div>
                    </button>
                  );
                })}

                <div className="pt-1 mt-1 border-t border-[#E7EBF3] dark:border-[#24324D] flex items-center gap-1">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsToolMenuOpen(false);
                      setIsMobileSetupOpen((prev) => !prev);
                    }}
                    className="lg:hidden flex-1 flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-[10px] text-xs font-semibold text-[#172033] dark:text-slate-200 hover:bg-[#F5F7FB] dark:hover:bg-[#1E2B48]"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#315FE8]" />
                    <span>Subject</span>
                  </button>
                  {messages.length > 0 && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        handleSaveChatToLibrary();
                        setIsToolMenuOpen(false);
                      }}
                      disabled={savedToLibrary}
                      className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-[10px] text-xs font-semibold text-[#172033] dark:text-slate-200 hover:bg-[#F5F7FB] dark:hover:bg-[#1E2B48] disabled:text-emerald-600"
                    >
                      {savedToLibrary ? <Check className="w-3.5 h-3.5" /> : <BookOpen className="w-3.5 h-3.5" />}
                      <span>{savedToLibrary ? 'Saved' : 'Save'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleNewChat}
                    className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-[10px] text-xs font-semibold text-[#172033] dark:text-slate-200 hover:bg-[#F5F7FB] dark:hover:bg-[#1E2B48]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New</span>
                  </button>
                </div>
              </div>
            )}

            {/* Active Mode Chip + Pending Attachments Preview */}
            {(selectedTool !== 'auto' || pendingAttachments.length > 0) && (
              <div className="flex flex-wrap items-center gap-2">
                {activeToolOption && (
                  <span className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full bg-[#EDF2FF] dark:bg-[#1D325E] border border-[#DCE5FD] dark:border-[#3B82F6]/40 text-xs font-bold text-[#315FE8] dark:text-blue-200">
                    {renderToolIcon(activeToolOption.id, 'w-3.5 h-3.5 shrink-0')}
                    <span>{activeToolOption.label}</span>
                    <button
                      type="button"
                      onClick={() => setSelectedTool('auto')}
                      aria-label={`Disable ${activeToolOption.label}`}
                      className="p-0.5 rounded-full hover:bg-[#DBEAFE] dark:hover:bg-white/10"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
                {pendingAttachments.map((att, idx) => (
                  <div
                    key={idx}
                    className="relative inline-flex items-center gap-2 bg-[#F8FAFF] dark:bg-[#0E1628] border border-[#E7EBF3] dark:border-[#24324D] rounded-[12px] p-1.5 pr-7"
                  >
                    {att.kind === 'image' && att.dataUrl ? (
                      <img
                        src={att.dataUrl}
                        alt={att.name || 'Attached image'}
                        className="w-8 h-8 rounded object-cover"
                      />
                    ) : (
                      <FileText className="w-4 h-4 text-[#315FE8] shrink-0" />
                    )}
                    <span className="text-xs font-medium text-[#172033] dark:text-slate-300 max-w-[120px] truncate">
                      {att.name || att.kind}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingAttachments((prev) => prev.filter((_, itemIdx) => itemIdx !== idx))
                      }
                      aria-label={`Remove ${att.name || 'attachment'}`}
                      className="absolute top-1 right-1 p-1 text-[#748097] hover:text-[#172033] dark:hover:text-white"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                {!inputText.trim() && (
                  <button
                    type="button"
                    disabled={isSending || isTranscribing}
                    onClick={() => void sendMessage('Teach me this step by step.', pendingAttachments, true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#EDF2FF] dark:bg-[#1D325E] text-[#315FE8] dark:text-blue-300 text-xs font-bold"
                  >
                    <MapIcon className="w-3.5 h-3.5" />
                    <span>Teach me this</span>
                  </button>
                )}
              </div>
            )}

            <input
              ref={imageInputRef}
              type="file"
              multiple
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
              aria-label="Upload textbook or note image"
            />
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,application/pdf,.txt,.md,.markdown,.csv,.json"
              onChange={handleFileChange}
              className="hidden"
              aria-label="Attach pictures or files"
            />

            {/* Unified Capsule Composer Bar (+ | Ask PRO anything... | Mic | Live Voice / Send) */}
            {isRecording ? (
              <div className="flex items-center justify-between gap-3 rounded-full border border-red-200 dark:border-rose-500/40 bg-red-50/70 dark:bg-rose-500/10 px-4 py-2">
                <div className="flex items-center gap-2 text-xs font-bold text-red-600 dark:text-rose-400">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-600 animate-pulse" />
                  <span>Listening... {formatDuration(recordingSeconds)}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={cancelRecording}
                    className="px-3 py-1.5 rounded-full text-xs font-semibold text-[#5C6980] dark:text-slate-300 hover:bg-white/70 dark:hover:bg-white/10"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={stopAndSendRecording}
                    className="px-3.5 py-1.5 rounded-full bg-[#192D5A] dark:bg-[#315FE8] text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    <span>Send</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-end gap-1.5 rounded-[26px] border border-[#DCE3F0] dark:border-[#263656] bg-[#F8FAFE] dark:bg-[#0E1628] pl-1.5 pr-1.5 py-1.5 shadow-[0_2px_10px_rgba(23,32,51,0.03)] focus-within:border-[#315FE8] focus-within:bg-white dark:focus-within:bg-[#101A2F] transition-colors">
                <button
                  type="button"
                  onClick={() => setIsToolMenuOpen((prev) => !prev)}
                  disabled={isSending || isTranscribing}
                  aria-haspopup="menu"
                  aria-expanded={isToolMenuOpen}
                  aria-label="Add photo, file, screen awareness, or study tool"
                  className={`w-9 h-9 inline-flex items-center justify-center rounded-full transition-colors shrink-0 disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/40 ${
                    selectedTool !== 'auto' || isToolMenuOpen || liveTutorSettings.screenAwareness
                      ? 'text-[#315FE8] bg-[#EDF2FF] dark:bg-[#1D325E] dark:text-blue-300'
                      : 'text-[#172033] dark:text-slate-200 hover:bg-[#EDF2FF]/70 dark:hover:bg-[#1D2D50] hover:text-[#315FE8]'
                  }`}
                >
                  <Plus className="w-[18px] h-[18px]" />
                </button>

                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onPaste={handlePaste}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void sendMessage();
                    }
                  }}
                  disabled={isTranscribing}
                  placeholder={
                    isTranscribing
                      ? 'Transcribing voice...'
                      : isLiveConnected
                        ? 'Type to send to Live Voice...'
                        : activeToolOption?.placeholder ?? 'Ask PRO anything...'
                  }
                  aria-label="Ask PRO anything"
                  className="flex-1 min-w-0 min-h-[36px] max-h-28 py-1.5 px-1 text-[13px] sm:text-sm text-[#172033] dark:text-slate-100 placeholder:text-[#8E99AD] dark:placeholder:text-slate-500 bg-transparent outline-none resize-none leading-6"
                />

                {!isLiveConnected && !isLiveConnecting && (
                  <button
                    type="button"
                    onClick={() => void startVoiceRecording()}
                    disabled={isSending || isTranscribing}
                    aria-label="Voice dictation"
                    title="Dictate question"
                    className="w-9 h-9 inline-flex items-center justify-center rounded-full text-[#172033] dark:text-slate-200 hover:text-[#315FE8] hover:bg-[#EDF2FF]/70 dark:hover:bg-[#1D2D50] disabled:opacity-45 shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/40"
                  >
                    {isTranscribing ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#315FE8]" />
                    ) : (
                      <Mic className="w-[18px] h-[18px]" />
                    )}
                  </button>
                )}

                {hasComposerDraft ? (
                  <button
                    type="button"
                    onClick={() => void sendMessage()}
                    disabled={isSending || isTranscribing}
                    aria-label="Send message"
                    className="w-9 h-9 inline-flex items-center justify-center rounded-full bg-[#192D5A] dark:bg-[#315FE8] text-white hover:bg-[#315FE8] dark:hover:bg-[#2448C7] transition-colors shrink-0 disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/40"
                  >
                    {isSending ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ArrowUp className="w-[17px] h-[17px]" />
                    )}
                  </button>
                ) : isLiveConnected || isLiveConnecting ? (
                  <button
                    type="button"
                    onClick={() => void handleEndLive()}
                    aria-label={isLiveConnecting ? 'Cancel Live Voice' : 'End Live Voice'}
                    title={isLiveConnecting ? 'Cancel Live Voice' : 'End Live Voice'}
                    className={`w-9 h-9 inline-flex items-center justify-center rounded-full text-white transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40 ${
                      isLiveConnecting
                        ? 'bg-[#315FE8] hover:bg-[#2448C7]'
                        : 'bg-rose-600 hover:bg-rose-700'
                    }`}
                  >
                    {isLiveConnecting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <PhoneOff className="w-4 h-4" />
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleStartLive()}
                    disabled={!liveTutorSettings.liveVoice || isTranscribing}
                    aria-label={
                      liveTutorSettings.liveVoice
                        ? 'Start Gemini Live Voice'
                        : 'Live Voice disabled in settings'
                    }
                    title={
                      liveTutorSettings.liveVoice
                        ? 'Start Gemini Live Voice'
                        : 'Enable Live Voice in Settings'
                    }
                    className="w-9 h-9 inline-flex items-center justify-center rounded-full bg-[#315FE8] hover:bg-[#2448C7] text-white shadow-[0_2px_10px_rgba(49,95,232,0.3)] transition-colors shrink-0 disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/40"
                  >
                    <AudioLines className="w-[17px] h-[17px]" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Desktop Companion Sidebar */}
        <aside
          data-no-capture="true"
          data-no-selection="true"
          className="hidden lg:flex flex-col gap-3 min-h-0 overflow-y-auto hide-scrollbar"
        >
          {/* Starter Prompts */}
          <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-4 shadow-[0_4px_18px_rgba(25,41,74,0.04)] space-y-2.5">
            <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white tracking-tight">
              Start with a prompt
            </h2>
            <div className="grid gap-2">
              {QUICK_SIDEBAR_PROMPTS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => {
                    setInputText(item.prompt);
                    textareaRef.current?.focus();
                  }}
                  className="w-full text-left p-2.5 rounded-[10px] border border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#0E1628] hover:border-[#C7D4F8] dark:hover:border-[#3B82F6] hover:text-[#315FE8] text-[11px] font-medium text-[#536078] dark:text-slate-300 transition-colors"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Learning Preference & Subject Setup */}
          <div className="rounded-[16px] bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] p-4 space-y-2.5">
            <b className="block text-[11px] font-extrabold text-[#172033] dark:text-white">
              Session setup
            </b>
            <p className="text-[10px] text-[#748097] dark:text-slate-400 leading-relaxed">
              Teach → Ask → Evaluate → Explain → Continue
            </p>
            <select
              aria-label="Study subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full h-9 px-2.5 rounded-[9px] border border-[#D9E0EC] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628] text-xs font-semibold text-[#172033] dark:text-slate-100 outline-none focus:border-[#315FE8]"
            >
              {STUDY_SUBJECTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={chapterTopic}
              onChange={(e) => setChapterTopic(e.target.value)}
              placeholder="Chapter or concept (optional)..."
              className="w-full h-9 px-2.5 rounded-[9px] border border-[#D9E0EC] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628] text-xs text-[#172033] dark:text-slate-100 placeholder:text-[#94A3B8] outline-none focus:border-[#315FE8]"
            />
            <button
              type="button"
              disabled={isSending || !isOnline}
              onClick={handleStartGuidedTopic}
              className="w-full py-2 rounded-[9px] bg-[#192D5A] dark:bg-[#315FE8] hover:bg-[#315FE8] text-white text-xs font-bold transition-colors disabled:opacity-50"
            >
              Start guided lesson →
            </button>
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={handleNewChat}
                className="flex-1 py-1.5 px-2 rounded-[8px] border border-[#E7EBF3] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628] hover:border-[#315FE8] text-[11px] font-semibold text-[#536078] dark:text-slate-300 inline-flex items-center justify-center gap-1 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                New session
              </button>
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleSaveChatToLibrary}
                  disabled={savedToLibrary}
                  className="flex-1 py-1.5 px-2 rounded-[8px] border border-[#E7EBF3] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628] hover:border-[#315FE8] text-[11px] font-semibold text-[#536078] dark:text-slate-300 disabled:text-emerald-600 inline-flex items-center justify-center gap-1 transition-colors"
                >
                  {savedToLibrary ? <Check className="w-3.5 h-3.5" /> : <BookOpen className="w-3.5 h-3.5" />}
                  {savedToLibrary ? 'Saved' : 'Save'}
                </button>
              )}
            </div>
          </div>

          {/* Live Vision & Persistent Memory Card */}
          <div className="rounded-[16px] bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <b className="text-[11px] font-extrabold text-[#172033] dark:text-white">
                Live Vision &amp; Memory
              </b>
              <span
                className={`h-2 w-2 rounded-full ${
                  isLiveConnected ? 'bg-emerald-500 animate-pulse' : 'bg-[#315FE8]'
                }`}
              />
            </div>

            <select
              aria-label="Live tutor voice selection"
              value={selectedVoice}
              onChange={(e) => setSelectedVoice(e.target.value)}
              disabled={isLiveConnected || isLiveConnecting}
              className="w-full h-9 px-2.5 rounded-[9px] border border-[#D9E0EC] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628] text-xs font-semibold text-[#172033] dark:text-slate-100 outline-none focus:border-[#315FE8] disabled:opacity-50"
            >
              {LIVE_VOICE_OPTIONS.map((v) => (
                <option key={v} value={v}>
                  {v} Live Voice
                </option>
              ))}
            </select>

            <button
              type="button"
              role="switch"
              aria-checked={liveTutorSettings.screenAwareness}
              onClick={handleToggleScreenAwareness}
              className={`w-full py-2 px-2.5 rounded-[9px] border text-[11px] font-semibold flex items-center justify-between transition-colors ${
                liveTutorSettings.screenAwareness
                  ? 'border-[#315FE8] bg-[#EDF2FF] dark:bg-[#1A2D55] text-[#192D5A] dark:text-blue-200'
                  : 'border-[#E7EBF3] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628] text-[#536078] dark:text-slate-300'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                {liveTutorSettings.screenAwareness ? (
                  <Eye className="w-3.5 h-3.5 text-[#315FE8]" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5" />
                )}
                <span>Screen Awareness</span>
              </span>
              <span className="font-bold">{liveTutorSettings.screenAwareness ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsMemoryModalOpen(true)}
              className="w-full py-2 px-2.5 rounded-[9px] border border-[#E7EBF3] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628] hover:border-[#315FE8] text-[11px] font-semibold text-[#172033] dark:text-slate-200 flex items-center justify-between transition-colors"
            >
              <span className="inline-flex items-center gap-1.5">
                <Brain className="w-3.5 h-3.5 text-[#315FE8]" />
                <span>Memories</span>
              </span>
              <span className="tabular-nums text-[10px] font-bold text-[#748097] dark:text-slate-400">
                {memories.length + pendingMemorySuggestions.length}
              </span>
            </button>
          </div>

          {/* Keep Source Close */}
          <div className="rounded-[16px] bg-[#F4F6FB] dark:bg-[#16233F] border border-[#DCE5FD] dark:border-[#2E4878] p-4 space-y-2">
            <b className="block text-[11px] font-extrabold text-[#172033] dark:text-white">
              Keep your source close
            </b>
            <p className="text-[10px] text-[#566177] dark:text-slate-300 leading-relaxed">
              Attach a textbook page, diagram, or PDF to keep explanations aligned with your syllabus.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="flex-1 py-1.5 px-2 rounded-[8px] bg-white dark:bg-[#131C31] border border-[#D9E0EC] dark:border-[#24324D] text-[10px] font-bold text-[#315FE8] dark:text-blue-300 inline-flex items-center justify-center gap-1"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                Photo
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 py-1.5 px-2 rounded-[8px] bg-white dark:bg-[#131C31] border border-[#D9E0EC] dark:border-[#24324D] text-[10px] font-bold text-[#172033] dark:text-slate-200 inline-flex items-center justify-center gap-1"
              >
                <Paperclip className="w-3.5 h-3.5" />
                PDF / Text
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* Image Preview Modal */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setPreviewImage(null)}
        >
          <div
            className="relative max-w-3xl max-h-[90vh] flex flex-col items-center gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setPreviewImage(null)}
              aria-label="Close image preview"
              className="absolute -top-3 -right-3 w-9 h-9 rounded-full bg-white text-[#111827] shadow-lg flex items-center justify-center hover:bg-gray-100"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={previewImage.url}
              alt={previewImage.alt || previewImage.caption || 'Study visual preview'}
              referrerPolicy="no-referrer"
              className="max-w-full max-h-[78vh] rounded-xl object-contain bg-white p-2"
            />
            {(previewImage.caption || previewImage.attribution) && (
              <div className="bg-black/70 text-white/95 rounded-xl px-3.5 py-2 text-xs text-center max-w-xl">
                {previewImage.caption && <span className="italic">{previewImage.caption}</span>}
                {previewImage.attribution && (
                  <>
                    {previewImage.caption ? ' · ' : ''}
                    {previewImage.sourceUrl ? (
                      <a
                        href={previewImage.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline hover:text-blue-200"
                      >
                        Source: {previewImage.attribution}
                      </a>
                    ) : (
                      <span>Source: {previewImage.attribution}</span>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <BottomSheet
        isOpen={isMemoryModalOpen}
        onClose={() => setIsMemoryModalOpen(false)}
        title="PRO Learning Memory"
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
    </div>
  );
}
