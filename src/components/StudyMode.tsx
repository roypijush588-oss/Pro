import React, { useState, useRef, useEffect } from 'react';
import {
  Paperclip,
  ImagePlus,
  Image as ImageIcon,
  Mic,
  Square,
  Send,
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
} from 'lucide-react';
import { MathContent } from './MathContent';
import {
  studyChat,
  transcribeAudio,
  generateSpeech,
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
import { useStore, type StudyChatMessage } from '../store/useStore';
import { RoadmapProgress } from './RoadmapProgress';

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
    description: 'Step-by-step milestones & check-ins',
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
}

const MAX_ATTACHMENTS_PER_MESSAGE = 4;
const MAX_PDF_FILE_BYTES = 2_200_000;
const MAX_TEXT_FILE_CHARS = 25_000;
const MAX_CONTEXT_TURNS = 12;
const MAX_INLINE_BINARY_IN_CONTEXT = 2;

const STARTER_PROMPTS = [
  'Teach me Quadratic Equations step by step',
  'Quiz me with 3 practice questions',
  'Help me understand a photo of my notes',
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
        className="block w-full rounded-2xl border border-[#E5E7EB] dark:border-slate-700 bg-white overflow-hidden shadow-xs hover:border-[#2563EB]/45 transition-colors text-left"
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
      <figcaption className="px-1 text-xs italic text-[#64748B] dark:text-slate-400 leading-snug">
        {captionText}
        {image.attribution && (
          <>
            {'. '}
            {isSafeHttpsUrl(image.sourceUrl) ? (
              <a
                href={image.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-[#CBD5E1] hover:text-[#2563EB] transition-colors"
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
      <div className="prose prose-blue prose-sm sm:prose-base max-w-none text-sm sm:text-[15px] leading-relaxed text-[#1F2937] dark:text-slate-200 prose-headings:font-display prose-headings:text-[#111827] break-words">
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
      <div className="prose prose-blue prose-sm sm:prose-base max-w-none text-sm sm:text-[15px] leading-relaxed text-[#1F2937] dark:text-slate-200 prose-headings:font-display prose-headings:text-[#111827] break-words">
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
    <div className="prose prose-blue prose-sm sm:prose-base max-w-none text-sm sm:text-[15px] leading-relaxed text-[#1F2937] dark:text-slate-200 prose-headings:font-display prose-headings:text-[#111827] break-words">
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

export function StudyMode(_props: StudyModeProps) {
  const messages = useStore((state) => state.studyChatMessages);
  const setMessages = useStore((state) => state.setStudyChatMessages);
  const roadmap = useStore((state) => state.studyRoadmap);
  const setRoadmap = useStore((state) => state.setStudyRoadmap);
  const clearMessages = useStore((state) => state.clearStudyChatMessages);
  const addNote = useStore((state) => state.addNote);
  const isOnline = useOnlineStatus();

  const [inputText, setInputText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<StudyChatAttachment[]>([]);
  const [isSending, setIsSending] = useState(false);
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

  // Voice recording state
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const discardRecordingRef = useRef(false);

  // Voice playback (human-like Gemini TTS) state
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
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const autoSpeakRef = useRef(autoSpeak);

  useEffect(() => {
    autoSpeakRef.current = autoSpeak;
  }, [autoSpeak]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = '40px';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 40), 112);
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

    // Include binary attachments starting from the newest turns up to MAX_INLINE_BINARY_IN_CONTEXT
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

  const sendMessage = async (
    overrideText?: string,
    overrideAttachments?: StudyChatAttachment[],
    clearComposer = true
  ) => {
    const textToSend = (overrideText ?? inputText).trim();
    const attachmentsToSend = overrideAttachments ?? pendingAttachments;
    if (!textToSend && attachmentsToSend.length === 0) return;
    if (isSending) return;

    if (!isOnline) {
      setErrorMessage("You're offline. Connect to the internet to chat with your study tutor.");
      return;
    }

    setErrorMessage(null);
    setCanRetryLastTurn(false);
    setSavedToLibrary(false);

    const userMsg: StudyChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: textToSend,
      attachments: attachmentsToSend.length > 0 ? attachmentsToSend : undefined,
      createdAt: Date.now(),
      roadmapBefore: roadmap,
      toolMode: selectedTool,
    };

    const updatedHistory = [...messages, userMsg];
    setMessages(updatedHistory);
    setIsToolMenuOpen(false);
    if (clearComposer) {
      setInputText('');
      setPendingAttachments([]);
    }

    await runTutorTurn(updatedHistory, roadmap, selectedTool);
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
            // Cap single voice message at 2 minutes so payload stays fast & bounded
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

  const handleSaveChatToLibrary = () => {
    if (messages.length === 0 || savedToLibrary) return;
    const firstUserMsg = messages.find((m) => m.role === 'user');
    const rawTitle =
      roadmap?.topic ||
      firstUserMsg?.text?.trim() ||
      firstUserMsg?.attachments?.[0]?.name ||
      'Study Chat';
    const title = rawTitle.length > 44 ? `${rawTitle.slice(0, 44)}...` : rawTitle;

    const roadmapSection = roadmap
      ? `### Roadmap: ${roadmap.topic}\n${roadmap.steps
          .map(
            (s, i) =>
              `${i + 1}. [${s.status === 'completed' ? 'x' : s.status === 'in_progress' ? '>' : ' '}] ${s.title}`
          )
          .join('\n')}\n\n---\n\n`
      : '';

    const transcript =
      roadmapSection +
      messages
        .map((m) => {
          const speaker = m.role === 'user' ? '### You' : '### Tutor';
          const filesNote = m.attachments?.length
            ? `\n_Attached: ${m.attachments.map((a) => a.name || a.kind).join(', ')}_\n`
            : '';
          const imageNote = m.images?.length
            ? m.images
                .map((img) => `\n_Visual: ${img.caption} (${img.attribution})_`)
                .join('') + '\n'
            : '';
          const cleanedText = m.text.replace(/\n*\[\[VISUAL_IMAGE(?:_\d+)?\]\]\n*/g, '\n\n').trim();
          return `${speaker}${filesNote}${imageNote}\n${cleanedText}`;
        })
        .join('\n\n---\n\n');

    addNote({
      id: Date.now().toString(),
      title,
      originalText: firstUserMsg?.text || 'Study Mode Chat Session',
      summary: transcript,
      date: new Date().toISOString(),
      folder: 'Study Mode',
      syncSource: 'online',
    });
    setSavedToLibrary(true);
  };

  const handleNewChat = () => {
    stopAudioPlayback();
    if (isRecording) cancelRecording();
    clearMessages();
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

  const lastModelMsgId = [...messages].reverse().find((m) => m.role === 'model')?.id;

  const totalSteps = roadmap?.steps.length ?? 0;
  const completedSteps = roadmap?.steps.filter((s) => s.status === 'completed').length ?? 0;
  const isRoadmapFinished = totalSteps > 0 && completedSteps === totalSteps;

  return (
    <div className="h-full flex flex-col max-w-4xl mx-auto px-3 sm:px-6 md:px-8 pt-2 sm:pt-4 pb-2.5 gap-2.5">
      {/* Visual Learning Roadmap Progress Indicator */}
      {roadmap && totalSteps > 0 && (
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
      )}

      {/* Scrollable Chat Thread */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-3.5 pr-0.5">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 py-8">
            <div className="max-w-md w-full space-y-5">
              <div className="space-y-1.5">
                <h2 className="font-display text-lg font-semibold text-[#111827]">
                  What are we studying today?
                </h2>
                <p className="text-sm text-[#64748B]">
                  Send a photo of your textbook, notes, or PDF, type a question, or tap the mic to talk.
                </p>
              </div>

              <div className="flex flex-col gap-2">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => {
                      if (prompt.includes('photo')) {
                        imageInputRef.current?.click();
                      } else {
                        setInputText(prompt);
                        textareaRef.current?.focus();
                      }
                    }}
                    className="w-full text-left px-4 py-3 rounded-xl bg-white border border-[#E5E7EB] text-sm text-[#1F2937] hover:border-[#2563EB]/50 hover:bg-[#F8FAFC] transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          messages.map((msg, msgIndex) => {
            const isUser = msg.role === 'user';
            const isThisGenerating = generatingAudioId === msg.id;
            const isThisSpeaking = speakingMessageId === msg.id;
            const isEditingThis = isUser && editingMessageId === msg.id;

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
                        : 'max-w-[88%] sm:max-w-[78%] space-y-1.5'
                      : 'w-full'
                  }
                >
                  {isUser ? (
                    isEditingThis ? (
                      <div className="bg-white dark:bg-slate-900 border border-[#2563EB] rounded-2xl p-3 shadow-xs space-y-2.5">
                        {msg.attachments && msg.attachments.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {msg.attachments.map((att, idx) => (
                              <span
                                key={idx}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#EFF6FF] text-[#1D4ED8] text-xs font-medium"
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
                          className="w-full min-h-[72px] max-h-48 rounded-xl border border-[#E5E7EB] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 px-3 py-2 text-sm sm:text-[15px] text-[#111827] dark:text-slate-100 outline-none focus:border-[#2563EB] resize-y"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={cancelEditingMessage}
                            className="px-3 py-1.5 rounded-lg text-xs font-medium text-[#64748B] hover:text-[#111827] hover:bg-[#F1F5F9] transition-colors"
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
                            className="px-3.5 py-1.5 rounded-lg bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] disabled:opacity-45 transition-colors"
                          >
                            Save & Send
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <div className="bg-[#2563EB] text-white rounded-2xl rounded-tr-sm px-4 py-3 shadow-xs space-y-2.5">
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
                                    className="block rounded-lg overflow-hidden border border-white/25 hover:opacity-90 transition-opacity"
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
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/15 text-xs text-white"
                                  >
                                    {att.kind === 'image' ? (
                                      <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                                    ) : (
                                      <FileText className="w-3.5 h-3.5 shrink-0" />
                                    )}
                                    <span className="truncate max-w-[160px]">
                                      {att.name ||
                                        (att.kind === 'image'
                                          ? 'Textbook image'
                                          : att.kind === 'pdf'
                                          ? 'PDF file'
                                          : 'Text file')}
                                    </span>
                                  </div>
                                )
                              )}
                            </div>
                          )}
                          {msg.text && (
                            <div className="text-sm sm:text-[15px] leading-relaxed whitespace-pre-wrap break-words">
                              <MathContent variant="inline">{msg.text}</MathContent>
                            </div>
                          )}
                        </div>
                        <div className="flex justify-end pr-0.5">
                          <button
                            type="button"
                            disabled={isSending || isTranscribing}
                            onClick={() => startEditingMessage(msg)}
                            aria-label="Edit command"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium text-[#64748B] hover:text-[#111827] hover:bg-[#F1F5F9] disabled:opacity-45 transition-colors"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                        </div>
                      </div>
                    )
                  ) : (
                    <div className="w-full space-y-2.5 py-1">
                      <StudyReplyWithVisuals
                        text={msg.text}
                        images={msg.images}
                        onZoom={(preview) => setPreviewImage(preview)}
                      />
                      <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#F1F5F9]">
                        <button
                          type="button"
                          onClick={() => speakMessage(msg.id, msg.text)}
                          className={`inline-flex items-center gap-1.5 text-xs font-medium py-1 px-1.5 rounded-md transition-colors ${
                            isThisSpeaking || isThisGenerating
                              ? 'text-[#2563EB] bg-[#EFF6FF]'
                              : 'text-[#64748B] hover:text-[#111827] hover:bg-[#F8FAFC]'
                          }`}
                          aria-label={
                            isThisGenerating
                              ? 'Cancel loading voice'
                              : isThisSpeaking
                              ? 'Stop reading aloud'
                              : 'Listen in human voice'
                          }
                        >
                          {isThisGenerating ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Preparing...</span>
                            </>
                          ) : isThisSpeaking ? (
                            <>
                              <VolumeX className="w-3.5 h-3.5" />
                              <span>Stop</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="w-3.5 h-3.5" />
                              <span>Listen</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleCopy(msg.id, msg.text)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] hover:text-[#111827] py-1 px-1.5 rounded-md hover:bg-[#F8FAFC] transition-colors"
                          aria-label="Copy message"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                              <span className="text-emerald-700">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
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
                                className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] py-1 px-2 rounded-md transition-colors disabled:opacity-50"
                              >
                                <span>Next step</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                const next = !autoSpeak;
                                setAutoSpeak(next);
                                if (!next) stopAudioPlayback();
                              }}
                              className={`inline-flex items-center gap-1 text-xs font-medium py-1 px-1.5 rounded-md transition-colors ${
                                autoSpeak
                                  ? 'text-[#2563EB] bg-[#EFF6FF]'
                                  : 'text-[#64748B] hover:text-[#111827] hover:bg-[#F8FAFC]'
                              }`}
                              aria-pressed={autoSpeak}
                            >
                              <span>{autoSpeak ? 'Auto-voice On' : 'Auto-voice'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={handleSaveChatToLibrary}
                              disabled={savedToLibrary}
                              className="inline-flex items-center gap-1 text-xs font-medium text-[#64748B] hover:text-[#111827] disabled:text-emerald-700 py-1 px-1.5 rounded-md hover:bg-[#F8FAFC] transition-colors"
                            >
                              {savedToLibrary ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  <span>Saved</span>
                                </>
                              ) : (
                                <>
                                  <BookOpen className="w-3.5 h-3.5" />
                                  <span>Save</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={handleNewChat}
                              className="inline-flex items-center gap-1 text-xs font-medium text-[#64748B] hover:text-[#111827] py-1 px-1.5 rounded-md hover:bg-[#F8FAFC] transition-colors ml-auto"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>New</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {isSending && (
          <div className="flex justify-start">
            <div className="py-1.5 text-sm text-[#64748B] inline-flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#2563EB]" />
              <span>Thinking...</span>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Inline Error Banner */}
      {errorMessage && (
        <div
          role="alert"
          className="shrink-0 flex items-center justify-between gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs sm:text-sm text-red-700"
        >
          <span className="flex-1 min-w-0">{errorMessage}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            {canRetryLastTurn && (
              <button
                type="button"
                onClick={handleRetryLastTurn}
                disabled={isSending}
                className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50 transition-colors"
              >
                Retry
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setErrorMessage(null);
                setCanRetryLastTurn(false);
              }}
              aria-label="Dismiss error"
              className="text-red-500 hover:text-red-700 p-1 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Bottom Composer */}
      <div
        ref={toolMenuRef}
        className="relative shrink-0 bg-white border border-[#E5E7EB] rounded-2xl px-2 py-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.05)] space-y-1.5"
      >
        {/* ChatGPT-style Feature / Tool Selector Popover */}
        {isToolMenuOpen && (
          <div
            role="menu"
            aria-label="Study tools"
            className="absolute bottom-full left-0 mb-2 w-72 max-w-[calc(100vw-2rem)] bg-white dark:bg-slate-900 border border-[#E5E7EB] dark:border-slate-700 rounded-2xl shadow-lg p-1.5 z-30 space-y-0.5"
          >
            <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
              Study Tools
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
                  className={`w-full text-left flex items-start gap-2.5 px-2.5 py-2 rounded-xl transition-colors ${
                    isSelected
                      ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                      : 'text-[#1F2937] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <span
                    className={`mt-0.5 shrink-0 ${
                      isSelected ? 'text-[#2563EB]' : 'text-[#64748B]'
                    }`}
                  >
                    {renderToolIcon(tool.id, 'w-4 h-4')}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs sm:text-sm font-semibold">{tool.label}</span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />}
                    </div>
                    <p className="text-[11px] text-[#64748B] leading-snug">
                      {tool.description}
                    </p>
                  </div>
                </button>
              );
            })}
            {roadmap && totalSteps > 0 && (
              <div className="pt-1 mt-1 border-t border-[#F1F5F9] dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setIsToolMenuOpen(false);
                    setIsRoadmapExpanded(true);
                  }}
                  className="w-full text-left flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold text-[#2563EB] hover:bg-[#EFF6FF] transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    <MapIcon className="w-4 h-4" />
                    <span>View Active Roadmap ({completedSteps}/{totalSteps})</span>
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Active Tool Chip + Pending Attachments Preview */}
        {(selectedTool !== 'auto' || pendingAttachments.length > 0) && (
          <div className="flex flex-wrap items-center gap-2 px-1 pt-1">
            {selectedTool !== 'auto' && (() => {
              const activeOpt = STUDY_TOOL_OPTIONS.find((t) => t.id === selectedTool);
              if (!activeOpt) return null;
              return (
                <span className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-xs font-semibold text-[#1D4ED8]">
                  {renderToolIcon(activeOpt.id, 'w-3.5 h-3.5 shrink-0')}
                  <span>{activeOpt.label}</span>
                  <button
                    type="button"
                    onClick={() => setSelectedTool('auto')}
                    aria-label={`Disable ${activeOpt.label}`}
                    className="p-0.5 rounded-md hover:bg-[#DBEAFE] text-[#2563EB] transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              );
            })()}
            {pendingAttachments.map((att, idx) => (
              <div
                key={idx}
                className="relative group inline-flex items-center gap-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-1.5 pr-7"
              >
                {att.kind === 'image' && att.dataUrl ? (
                  <img
                    src={att.dataUrl}
                    alt={att.name || 'Attached image'}
                    className="w-10 h-10 rounded-lg object-cover"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-lg bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
                    <FileText className="w-4 h-4" />
                  </div>
                )}
                <span className="text-xs font-medium text-[#334155] max-w-[120px] truncate">
                  {att.name || att.kind}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setPendingAttachments((prev) => prev.filter((_, itemIdx) => itemIdx !== idx))
                  }
                  aria-label={`Remove ${att.name || 'attachment'}`}
                  className="absolute top-1 right-1 p-1 text-[#64748B] hover:text-[#111827] rounded-md"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {pendingAttachments.length > 0 && !inputText.trim() && (
              <button
                type="button"
                disabled={isSending || isTranscribing}
                onClick={() => void sendMessage('Teach me this', pendingAttachments, true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EFF6FF] text-[#2563EB] hover:bg-[#DBEAFE] text-xs font-semibold transition-colors disabled:opacity-50"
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

        {isRecording ? (
          <div className="flex items-center justify-between gap-3 px-2 py-0.5 min-h-[40px]">
            <div className="flex items-center gap-2 text-sm font-medium text-red-600">
              <span className="w-2.5 h-2.5 rounded-full bg-red-600 animate-pulse" />
              <span>Listening... {formatDuration(recordingSeconds)}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={cancelRecording}
                className="h-9 px-3 rounded-xl text-xs font-medium text-[#64748B] hover:bg-[#F1F5F9] transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={stopAndSendRecording}
                aria-label="Stop and send voice message"
                className="h-9 px-3.5 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] inline-flex items-center gap-1.5 transition-colors"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Send</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-end gap-0.5">
            <button
              type="button"
              onClick={() => setIsToolMenuOpen((prev) => !prev)}
              disabled={isSending || isTranscribing}
              aria-haspopup="menu"
              aria-expanded={isToolMenuOpen}
              aria-label="Study tools"
              title="Select study feature"
              className={`w-9 h-10 inline-flex items-center justify-center rounded-xl transition-colors shrink-0 disabled:opacity-45 ${
                selectedTool !== 'auto' || isToolMenuOpen
                  ? 'text-[#2563EB] bg-[#EFF6FF]'
                  : 'text-[#475569] hover:text-[#2563EB] hover:bg-[#EFF6FF]'
              }`}
            >
              {renderToolIcon(selectedTool, 'w-[19px] h-[19px]')}
            </button>

            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              disabled={isSending || isTranscribing || pendingAttachments.length >= MAX_ATTACHMENTS_PER_MESSAGE}
              aria-label="Upload textbook photo"
              title="Upload textbook or note image"
              className="w-9 h-10 inline-flex items-center justify-center rounded-xl text-[#475569] hover:text-[#2563EB] hover:bg-[#EFF6FF] disabled:opacity-45 transition-colors shrink-0"
            >
              <ImagePlus className="w-[19px] h-[19px]" />
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isSending || isTranscribing || pendingAttachments.length >= MAX_ATTACHMENTS_PER_MESSAGE}
              aria-label="Attach file"
              title="Attach PDF or text file"
              className="w-9 h-10 inline-flex items-center justify-center rounded-xl text-[#475569] hover:text-[#111827] hover:bg-[#F1F5F9] disabled:opacity-45 transition-colors shrink-0"
            >
              <Paperclip className="w-[19px] h-[19px]" />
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
                  : STUDY_TOOL_OPTIONS.find((t) => t.id === selectedTool)?.placeholder ??
                    'Ask anything...'
              }
              aria-label="Message your study tutor"
              className="flex-1 min-w-0 h-10 max-h-28 py-2 px-1.5 text-[15px] text-[#111827] placeholder:text-[#94A3B8] bg-transparent outline-none resize-none leading-6"
            />

            <button
              type="button"
              onClick={() => void startVoiceRecording()}
              disabled={isSending || isTranscribing}
              aria-label="Talk to tutor"
              title="Talk with your voice"
              className="w-9 h-10 inline-flex items-center justify-center rounded-xl text-[#475569] hover:text-[#2563EB] hover:bg-[#EFF6FF] disabled:opacity-45 transition-colors shrink-0"
            >
              {isTranscribing ? (
                <Loader2 className="w-[19px] h-[19px] animate-spin text-[#2563EB]" />
              ) : (
                <Mic className="w-[19px] h-[19px]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void sendMessage()}
              disabled={
                isSending ||
                isTranscribing ||
                (!inputText.trim() && pendingAttachments.length === 0)
              }
              aria-label="Send message"
              className="w-10 h-10 inline-flex items-center justify-center rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-40 transition-colors shrink-0"
            >
              {isSending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
            </button>
          </div>
        )}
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
    </div>
  );
}
