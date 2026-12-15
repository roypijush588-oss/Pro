import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useStore } from '../store/useStore';
import {
  AudioLines,
  Columns,
  MessageSquare,
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  Square,
  Volume2,
  VolumeX,
  Loader2,
  Edit3,
  Save,
  MoreVertical,
  X,
  Download,
  Send,
  ArrowLeft,
  RotateCcw,
  Layers,
  GraduationCap,
} from 'lucide-react';
import { MathContent } from './MathContent';
import {
  chatWithSummary,
  formatGeminiErrorMessage,
  generateFlashcards,
  generateQuiz,
  generateSpeech,
  transcribeAudio,
} from '../lib/gemini';
import { useLiveTutor } from '../contexts/LiveTutorContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  HISTORY_ORIGIN_META,
  inferHistoryOrigin,
  isPracticeQuizNote,
  parseLegacyChatTranscript,
  parseStructuredQuestionsMarkdown,
  resolveNotePracticeQuestions,
} from '../lib/historyUtils';
import { PracticeQuizSession } from './PracticeQuizSession';
import {
  base64WavToObjectUrl,
  prepareTextForSpeech,
  splitTextIntoSpeechChunks,
} from '../lib/speechText';
import html2pdf from 'html2pdf.js';
import { Surface } from './ui/Surface';
import { IconButton } from './ui/Button';
import { renderOriginIcon } from './HistoryView';
import { GeminiOrb, type GeminiOrbVisualState } from './liveTutor/GeminiOrb';
import { cn } from '../lib/utils';

function mapNoteTutorStateToOrb(
  state: ReturnType<typeof useLiveTutor>['tutorActivityState']
): GeminiOrbVisualState {
  switch (state) {
    case 'connecting':
    case 'reconnecting':
      return 'connecting';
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

function getNoteVoiceProLabel(
  state: ReturnType<typeof useLiveTutor>['tutorActivityState'],
  isMicActive: boolean,
  micPermissionDenied: boolean
): string {
  switch (state) {
    case 'connecting':
      return 'Connecting Voice Pro...';
    case 'reconnecting':
      return 'Reconnecting Voice Pro...';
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

function readAudioBlobAsDataUrl(blob: Blob): Promise<string> {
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

interface NoteViewProps {
  noteId: string;
  onBack?: () => void;
  onResumeChat?: (noteId: string) => void;
  onOpenFlashcards?: () => void;
  onOpenQuiz?: () => void;
  embedded?: boolean;
}

export function NoteView({
  noteId,
  onBack,
  onResumeChat,
  onOpenFlashcards,
  onOpenQuiz,
  embedded = false,
}: NoteViewProps) {
  const note = useStore((state) => state.notes.find((n) => n.id === noteId));
  const updateNote = useStore((state) => state.updateNote);
  const addFlashcardSet = useStore((state) => state.addFlashcardSet);
  const setActiveFlashcardSetId = useStore((state) => state.setActiveFlashcardSetId);
  const addQuizSet = useStore((state) => state.addQuizSet);
  const setActiveQuizSetId = useStore((state) => state.setActiveQuizSetId);
  const recordStudyActivity = useStore((state) => state.recordStudyActivity);
  const addToast = useStore((state) => state.addToast);
  const setActiveQuickDoubt = useStore((state) => state.setActiveQuickDoubt);
  const liveTutorSettings = useStore((state) => state.liveTutorSettings);
  const liveTranscript = useStore((state) => state.liveTranscript);
  const isOnline = useOnlineStatus();

  const {
    connectionState,
    tutorActivityState,
    isConnected: isLiveConnected,
    isConnecting: isLiveConnecting,
    isMicActive,
    isMicMuted,
    isSpeakerMuted,
    micLevel,
    outputLevel,
    micPermissionDenied,
    errorMessage: liveErrorMessage,
    startLive,
    endLive,
    toggleMicMute,
    toggleSpeakerMute,
    sendTextMessage: sendLiveTextMessage,
  } = useLiveTutor();

  const isLiveActiveOrConnecting =
    isLiveConnected || isLiveConnecting || connectionState === 'error';

  const [isComparing, setIsComparing] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isFlatView, setIsFlatView] = useState(false);
  const [editedTitle, setEditedTitle] = useState('');
  const [editedSummary, setEditedSummary] = useState('');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [showMenu, setShowMenu] = useState(false);
  const [convertingAction, setConvertingAction] = useState<'flashcards' | 'quiz' | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  // Chat state
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [messages, setMessages] = useState<{ role: 'user' | 'ai'; content: string }[]>([]);
  const [isChatting, setIsChatting] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [voiceSessionStartTs, setVoiceSessionStartTs] = useState<number | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Chat voice dictation state
  const [isChatRecording, setIsChatRecording] = useState(false);
  const [isChatTranscribing, setIsChatTranscribing] = useState(false);
  const [chatRecordingSeconds, setChatRecordingSeconds] = useState(0);
  const chatRecorderRef = useRef<MediaRecorder | null>(null);
  const chatStreamRef = useRef<MediaStream | null>(null);
  const chatAudioChunksRef = useRef<Blob[]>([]);
  const chatRecordingTimerRef = useRef<number | null>(null);
  const discardChatRecordingRef = useRef(false);

  // TTS state (shared cleanly across note read-aloud and chat reply Listen)
  const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeChatAudioIdx, setActiveChatAudioIdx] = useState<number | null>(null);
  const [generatingChatAudioIdx, setGeneratingChatAudioIdx] = useState<number | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioObjectUrlRef = useRef<string | null>(null);
  const playbackSessionRef = useRef(0);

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
    setIsGeneratingAudio(false);
    setIsPlaying(false);
    setGeneratingChatAudioIdx(null);
    setActiveChatAudioIdx(null);
  }, []);

  const cleanupChatRecording = useCallback(() => {
    if (chatRecordingTimerRef.current !== null) {
      window.clearInterval(chatRecordingTimerRef.current);
      chatRecordingTimerRef.current = null;
    }
    if (chatStreamRef.current) {
      for (const track of chatStreamRef.current.getTracks()) {
        track.stop();
      }
      chatStreamRef.current = null;
    }
    chatRecorderRef.current = null;
    chatAudioChunksRef.current = [];
    setIsChatRecording(false);
    setChatRecordingSeconds(0);
  }, []);

  useEffect(() => {
    if (note) {
      setEditedTitle(note.title ?? '');
      setEditedSummary(note.summary ?? '');
    }
  }, [note]);

  useEffect(() => {
    setIsEditing(false);
    setIsComparing(false);
    setIsChatOpen(false);
    setMessages([]);
    setChatError(null);
    setLastSavedAt(null);
    setVoiceSessionStartTs(null);
    return () => {
      stopAudioPlayback();
      discardChatRecordingRef.current = true;
      if (chatRecorderRef.current && chatRecorderRef.current.state !== 'inactive') {
        try {
          chatRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      cleanupChatRecording();
    };
  }, [noteId, stopAudioPlayback, cleanupChatRecording]);

  const activeNoteVoiceTurns = useMemo(() => {
    if (voiceSessionStartTs === null) return [];
    return liveTranscript.filter((m) => m.timestamp >= voiceSessionStartTs);
  }, [liveTranscript, voiceSessionStartTs]);

  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, activeNoteVoiceTurns]);

  const resolvedPracticeQuestions = useMemo(() => {
    if (!note) return [];
    return resolveNotePracticeQuestions({
      ...note,
      summary: editedSummary,
    });
  }, [note, editedSummary]);

  const isPracticeQuiz = resolvedPracticeQuestions.length > 0;

  if (!note) {
    return (
      <div className="max-w-3xl mx-auto p-8 text-center space-y-3">
        <p className="text-base font-bold text-[#172033] dark:text-slate-100">
          Note not found
        </p>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="text-sm font-bold text-[#315FE8] dark:text-blue-400 hover:underline"
          >
            ← Back to My notes
          </button>
        )}
      </div>
    );
  }

  const origin = inferHistoryOrigin(note);
  const originMeta = HISTORY_ORIGIN_META[origin];
  const originDetail =
    note.originDetail &&
    note.originDetail.toLowerCase() !== originMeta.label.toLowerCase()
      ? note.originDetail
      : null;

  const hasUnsavedChanges =
    isEditing &&
    (editedSummary !== (note.summary ?? '') || editedTitle !== (note.title ?? ''));

  const handleToggleEdit = () => {
    if (isEditing) {
      const nextTitle = editedTitle.trim() || note.title || 'Untitled Study Note';
      const parsedQuestions = isPracticeQuizNote(note)
        ? parseStructuredQuestionsMarkdown(editedSummary)
        : undefined;
      updateNote(
        note.id,
        editedSummary,
        nextTitle,
        parsedQuestions && parsedQuestions.length > 0 ? parsedQuestions : undefined
      );
      setEditedTitle(nextTitle);
      setLastSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      addToast({
        title: 'Note updated',
        description: 'Changes saved locally to My Notes.',
        tone: 'success',
      });
    }
    setIsEditing(!isEditing);
  };

  const playAudioChunk = async (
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
      setIsGeneratingAudio(true);
      const base64Wav = await (prefetchedPromise ?? generateSpeech(chunks[index], 'Kore'));
      if (playbackSessionRef.current !== sessionId) return;
      if (!base64Wav) {
        throw new Error('Could not generate voice audio for this note.');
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
          void playAudioChunk(chunks, index + 1, sessionId, nextPrefetch);
        } else {
          stopAudioPlayback();
        }
      };

      audio.onerror = () => {
        if (playbackSessionRef.current !== sessionId) return;
        stopAudioPlayback();
        setAudioError('Unable to play the generated audio.');
      };

      setIsGeneratingAudio(false);
      setIsPlaying(true);
      await audio.play();
    } catch (error: unknown) {
      if (playbackSessionRef.current !== sessionId) return;
      stopAudioPlayback();
      setAudioError(formatGeminiErrorMessage(error, 'Could not play voice audio right now.'));
    }
  };

  const handleTTS = () => {
    setAudioError(null);

    if (isPlaying || isGeneratingAudio) {
      stopAudioPlayback();
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setAudioError("You're offline. Natural voice playback requires an internet connection.");
      return;
    }

    const spokenText = prepareTextForSpeech(editedSummary || note.summary || '');
    const chunks = splitTextIntoSpeechChunks(spokenText);
    if (chunks.length === 0) {
      setAudioError('This note has no text to read aloud.');
      return;
    }

    const sessionId = ++playbackSessionRef.current;
    void playAudioChunk(chunks, 0, sessionId);
  };

  const sendNoteChatText = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    setChatError(null);

    if (isLiveConnected && sendLiveTextMessage(trimmed)) {
      setChatInput('');
      return;
    }

    if (!navigator.onLine) {
      setMessages((prev) => [
        ...prev,
        { role: 'user', content: trimmed },
        {
          role: 'ai',
          content:
            "You're currently offline. AI chat requires an internet connection, though you can still read and edit this saved note.",
        },
      ]);
      setChatInput('');
      return;
    }

    setMessages((prev) => [...prev, { role: 'user', content: trimmed }]);
    setChatInput('');
    setIsChatting(true);

    try {
      const reply = await chatWithSummary(note.summary, trimmed);
      setMessages((prev) => [...prev, { role: 'ai', content: reply }]);
    } catch (error: unknown) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'ai',
          content: formatGeminiErrorMessage(error, "Sorry, I couldn't process that request."),
        },
      ]);
    } finally {
      setIsChatting(false);
    }
  };

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendNoteChatText(chatInput);
  };

  const handleToggleNoteVoicePro = () => {
    setChatError(null);
    stopAudioPlayback();
    if (isLiveConnected || isLiveConnecting) {
      void endLive();
      return;
    }
    if (isChatRecording) {
      discardChatRecordingRef.current = true;
      if (chatRecorderRef.current && chatRecorderRef.current.state !== 'inactive') {
        chatRecorderRef.current.stop();
      } else {
        cleanupChatRecording();
      }
    }
    const summaryText = (editedSummary || note.summary || '').trim();
    setActiveQuickDoubt({
      id: `note-voice-${note.id}-${Date.now()}`,
      selectedText: summaryText.slice(0, 1200) || note.title || 'Saved Study Note',
      pageTitle: note.title || 'My Notes',
      pageRoute: 'note-view',
      sectionTitle: note.title || 'Saved Study Note',
      nearbyContext: summaryText.slice(0, 800),
      createdAt: Date.now(),
      skipAutoExplain: true,
    });
    setVoiceSessionStartTs(Date.now());
    void startLive({ customPageTitle: note.title || 'My Notes' });
  };

  const playChatAudioChunk = async (
    idx: number,
    chunks: string[],
    chunkIndex: number,
    sessionId: number,
    prefetchedPromise?: Promise<string>
  ) => {
    if (playbackSessionRef.current !== sessionId || chunkIndex >= chunks.length) {
      if (playbackSessionRef.current === sessionId) {
        stopAudioPlayback();
      }
      return;
    }

    try {
      setGeneratingChatAudioIdx(idx);
      const base64Wav = await (prefetchedPromise ?? generateSpeech(chunks[chunkIndex], 'Kore'));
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
        chunkIndex + 1 < chunks.length ? generateSpeech(chunks[chunkIndex + 1], 'Kore') : undefined;

      audio.onended = () => {
        if (playbackSessionRef.current !== sessionId) return;
        if (chunkIndex + 1 < chunks.length) {
          void playChatAudioChunk(idx, chunks, chunkIndex + 1, sessionId, nextPrefetch);
        } else {
          stopAudioPlayback();
        }
      };

      audio.onerror = () => {
        if (playbackSessionRef.current !== sessionId) return;
        stopAudioPlayback();
        setChatError('Unable to play generated speech.');
      };

      setGeneratingChatAudioIdx(null);
      setActiveChatAudioIdx(idx);
      await audio.play();
    } catch (error: unknown) {
      if (playbackSessionRef.current !== sessionId) return;
      stopAudioPlayback();
      setChatError(formatGeminiErrorMessage(error, 'Could not play voice audio right now.'));
    }
  };

  const handleToggleChatReplyAudio = (idx: number, rawText: string) => {
    setChatError(null);
    if (activeChatAudioIdx === idx || generatingChatAudioIdx === idx) {
      stopAudioPlayback();
      return;
    }

    stopAudioPlayback();

    if (!isOnline) {
      setChatError("You're offline. Voice playback requires an internet connection.");
      return;
    }

    const spokenText = prepareTextForSpeech(rawText);
    const chunks = splitTextIntoSpeechChunks(spokenText);
    if (chunks.length === 0) {
      setChatError('This reply has no spoken text to read aloud.');
      return;
    }

    const sessionId = ++playbackSessionRef.current;
    void playChatAudioChunk(idx, chunks, 0, sessionId);
  };

  const startChatVoiceRecording = async () => {
    setChatError(null);
    stopAudioPlayback();
    if (!isOnline) {
      setChatError("You're offline. Voice dictation requires an internet connection.");
      return;
    }
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setChatError('Voice recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chatStreamRef.current = stream;
      const candidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const mimeType = candidates.find((t) => MediaRecorder.isTypeSupported(t));
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

      chatRecorderRef.current = recorder;
      chatAudioChunksRef.current = [];
      discardChatRecordingRef.current = false;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chatAudioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const shouldDiscard = discardChatRecordingRef.current;
        const usedMime = recorder.mimeType || mimeType || 'audio/webm';
        const chunks = [...chatAudioChunksRef.current];
        cleanupChatRecording();

        if (shouldDiscard || chunks.length === 0) return;

        const audioBlob = new Blob(chunks, { type: usedMime });
        if (audioBlob.size < 400) {
          setChatError('Recording was too short. Try speaking a bit longer.');
          return;
        }

        setIsChatTranscribing(true);
        try {
          const dataUrl = await readAudioBlobAsDataUrl(audioBlob);
          const transcript = await transcribeAudio(dataUrl);
          if (!transcript.trim()) {
            setChatError("Didn't catch any speech—try speaking closer to your mic.");
            return;
          }
          await sendNoteChatText(transcript);
        } catch (err) {
          setChatError(formatGeminiErrorMessage(err, 'Could not transcribe voice.'));
        } finally {
          setIsChatTranscribing(false);
        }
      };

      recorder.start(250);
      setIsChatRecording(true);
      setChatRecordingSeconds(0);
      chatRecordingTimerRef.current = window.setInterval(() => {
        setChatRecordingSeconds((prev) => {
          if (prev >= 89) {
            recorder.stop();
            return prev;
          }
          return prev + 1;
        });
      }, 1000);
    } catch {
      cleanupChatRecording();
      setChatError('Microphone permission was denied.');
    }
  };

  const stopAndSendChatRecording = () => {
    discardChatRecordingRef.current = false;
    if (chatRecorderRef.current && chatRecorderRef.current.state !== 'inactive') {
      chatRecorderRef.current.stop();
    }
  };

  const cancelChatRecording = () => {
    discardChatRecordingRef.current = true;
    if (chatRecorderRef.current && chatRecorderRef.current.state !== 'inactive') {
      chatRecorderRef.current.stop();
    } else {
      cleanupChatRecording();
    }
  };

  const downloadPDF = () => {
    const opt = {
      margin: 0.75,
      filename: `${note.title || 'study-note'}.pdf`,
      image: { type: 'jpeg' as const, quality: 0.98 },
      html2canvas: { scale: 2 },
      jsPDF: { unit: 'in' as const, format: 'letter', orientation: 'portrait' as const },
    };

    if (isPracticeQuiz && !isEditing) {
      const container = document.createElement('div');
      container.style.padding = '32px';
      container.style.fontFamily = 'system-ui, -apple-system, sans-serif';
      container.style.color = '#172033';
      container.style.maxWidth = '800px';
      container.style.margin = '0 auto';

      const titleEl = document.createElement('h1');
      titleEl.style.fontSize = '24px';
      titleEl.style.fontWeight = '800';
      titleEl.style.marginBottom = '20px';
      titleEl.textContent = note.title || 'Practice Session';
      container.appendChild(titleEl);

      resolvedPracticeQuestions.forEach((q, index) => {
        const block = document.createElement('div');
        block.style.marginBottom = '18px';
        block.style.pageBreakInside = 'avoid';

        const questionP = document.createElement('p');
        questionP.style.fontWeight = '700';
        questionP.style.marginBottom = '8px';
        questionP.innerHTML = renderToStaticMarkup(
          <>
            {`${index + 1}. `}
            <MathContent variant="inline">{q.text}</MathContent>
          </>
        );
        block.appendChild(questionP);

        if (q.options && q.options.length > 0) {
          const list = document.createElement('ul');
          list.style.marginBottom = '8px';
          list.style.paddingLeft = '20px';
          q.options.forEach((optText, oIdx) => {
            const li = document.createElement('li');
            li.style.marginBottom = '3px';
            li.innerHTML = renderToStaticMarkup(
              <>
                {`${String.fromCharCode(65 + oIdx)}. `}
                <MathContent variant="inline">{optText}</MathContent>
              </>
            );
            list.appendChild(li);
          });
          block.appendChild(list);
        }

        const ansP = document.createElement('p');
        ansP.style.color = '#187B62';
        ansP.style.marginBottom = '4px';
        ansP.innerHTML = renderToStaticMarkup(
          <>
            <strong>Answer: </strong>
            <MathContent variant="inline">{q.answer}</MathContent>
          </>
        );
        block.appendChild(ansP);

        if (q.explanation) {
          const expP = document.createElement('p');
          expP.style.color = '#4F5B72';
          expP.style.fontSize = '13px';
          expP.innerHTML = renderToStaticMarkup(
            <>
              <strong>Explanation: </strong>
              <MathContent variant="inline">{q.explanation}</MathContent>
            </>
          );
          block.appendChild(expP);
        }

        container.appendChild(block);
      });

      html2pdf().set(opt).from(container).save();
      return;
    }

    if (!contentRef.current) return;
    html2pdf().set(opt).from(contentRef.current).save();
  };

  const handleTurnIntoFlashcards = async () => {
    const source = (editedSummary || note.summary || '').trim();
    if (!source || convertingAction) return;
    if (!isOnline) {
      setAudioError('Connect to the internet to generate flashcards from this note.');
      return;
    }
    setConvertingAction('flashcards');
    setAudioError(null);
    try {
      const cards = await generateFlashcards(source);
      const setId = `fc-${Date.now()}`;
      addFlashcardSet({
        id: setId,
        noteId: note.id,
        title: `${note.title} Flashcards`,
        cards: cards.map((c) => ({ ...c, mastery: 'unseen' as const })),
        updatedAt: new Date().toISOString(),
      });
      setActiveFlashcardSetId(setId);
      recordStudyActivity(1);
      addToast({
        title: 'Flashcards created',
        description: `${cards.length} cards ready for "${note.title}".`,
        tone: 'success',
        ...(onOpenFlashcards
          ? { actionLabel: 'Open deck', onAction: onOpenFlashcards }
          : {}),
      });
      onOpenFlashcards?.();
    } catch (error: unknown) {
      setAudioError(formatGeminiErrorMessage(error, 'Failed to create flashcards.'));
    } finally {
      setConvertingAction(null);
    }
  };

  const handleTurnIntoQuiz = async () => {
    const source = (editedSummary || note.summary || '').trim();
    if (!source || convertingAction) return;
    if (!isOnline) {
      setAudioError('Connect to the internet to create a quiz from this note.');
      return;
    }
    setConvertingAction('quiz');
    setAudioError(null);
    try {
      const questions = await generateQuiz(source);
      const quizId = `quiz-${Date.now()}`;
      addQuizSet({
        id: quizId,
        noteId: note.id,
        title: `${note.title} Quiz`,
        questions,
        updatedAt: new Date().toISOString(),
      });
      setActiveQuizSetId(quizId);
      recordStudyActivity(1);
      addToast({
        title: 'Mock quiz created',
        description: `${questions.length} questions ready for "${note.title}".`,
        tone: 'success',
        ...(onOpenQuiz ? { actionLabel: 'Open exam', onAction: onOpenQuiz } : {}),
      });
      onOpenQuiz?.();
    } catch (error: unknown) {
      setAudioError(formatGeminiErrorMessage(error, 'Failed to create quiz.'));
    } finally {
      setConvertingAction(null);
    }
  };

  return (
    <div
      className={cn(
        'flex flex-col gap-4',
        embedded
          ? 'min-h-0'
          : 'max-w-[1480px] mx-auto px-3.5 sm:px-6 md:px-8 py-5 sm:py-7 min-h-full'
      )}
    >
      {/* Header */}
      <header className="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5 pb-4 border-b border-[#E7EBF3] dark:border-[#24324D]">
        <div className="space-y-1.5 min-w-0">
          {!embedded && onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#748097] dark:text-slate-400 hover:text-[#172033] dark:hover:text-white transition-colors print:hidden"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>My notes</span>
            </button>
          )}
          {isEditing ? (
            <input
              type="text"
              aria-label="Note title"
              value={editedTitle}
              onChange={(e) => setEditedTitle(e.target.value)}
              placeholder="Note title..."
              className="w-full border-0 border-b border-[#E7EBF3] dark:border-[#24324D] bg-transparent font-display text-[19px] sm:text-[20px] font-extrabold text-[#172033] dark:text-white tracking-tight pb-2 outline-none focus:border-[#315FE8]"
            />
          ) : (
            <h1 className="font-display text-[19px] sm:text-[22px] font-extrabold text-[#172033] dark:text-white tracking-tight break-words">
              {note.title}
            </h1>
          )}
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#748097] dark:text-slate-400 tabular-nums">
            <span className={cn('inline-flex items-center gap-1 font-bold', originMeta.textClass)}>
              {renderOriginIcon(origin, 'w-3.5 h-3.5 shrink-0')}
              <span>{originMeta.label}</span>
            </span>
            {note.folder && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[#566177] dark:text-slate-300">
                  {note.folder}
                </span>
              </>
            )}
            {originDetail && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#566177] dark:text-slate-300">{originDetail}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{note.date ? new Date(note.date).toLocaleDateString() : 'Saved'}</span>
            {note.syncSource === 'synced' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#187B62] dark:text-emerald-400 font-bold">
                  Synced from Queue
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap print:hidden">
          {origin === 'chat' && onResumeChat && (
            <button
              type="button"
              onClick={() => onResumeChat(note.id)}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-[10px] bg-[#315FE8] hover:bg-[#2448C7] text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Resume chat</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleTurnIntoFlashcards()}
            disabled={Boolean(convertingAction) || !isOnline}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-2 rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#162038] text-[#172033] dark:text-slate-100 hover:bg-[#F8FAFF] dark:hover:bg-[#1C2946] text-xs font-bold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {convertingAction === 'flashcards' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#315FE8]" />
            ) : (
              <Layers className="w-3.5 h-3.5 text-[#315FE8]" />
            )}
            <span>Flashcards</span>
          </button>
          <button
            type="button"
            onClick={() => void handleTurnIntoQuiz()}
            disabled={Boolean(convertingAction) || !isOnline}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-2 rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#162038] text-[#172033] dark:text-slate-100 hover:bg-[#F8FAFF] dark:hover:bg-[#1C2946] text-xs font-bold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {convertingAction === 'quiz' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#7954C7]" />
            ) : (
              <GraduationCap className="w-3.5 h-3.5 text-[#7954C7] dark:text-violet-400" />
            )}
            <span>Mock exam</span>
          </button>
          <IconButton size="sm" label="Download PDF" onClick={downloadPDF}>
            <Download className="w-4 h-4" />
          </IconButton>
          <IconButton
            size="sm"
            label={
              isGeneratingAudio
                ? 'Preparing voice (click to cancel)'
                : isPlaying
                  ? 'Stop reading aloud'
                  : 'Read aloud'
            }
            active={isPlaying || isGeneratingAudio}
            onClick={handleTTS}
          >
            {isGeneratingAudio ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : isPlaying ? (
              <VolumeX className="w-4 h-4" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </IconButton>
          <IconButton
            size="sm"
            label="Compare with original text"
            active={isComparing}
            onClick={() => setIsComparing(!isComparing)}
          >
            <Columns className="w-4 h-4" />
          </IconButton>
          <IconButton
            size="sm"
            label="Ask AI about this note"
            active={isChatOpen}
            onClick={() => setIsChatOpen(!isChatOpen)}
          >
            <MessageSquare className="w-4 h-4" />
          </IconButton>
          <button
            type="button"
            onClick={handleToggleEdit}
            className={cn(
              'inline-flex items-center gap-1.5 min-h-[38px] px-3 py-2 rounded-[10px] text-xs font-bold transition-colors whitespace-nowrap shrink-0 border',
              isEditing
                ? 'bg-[#EDF2FF] dark:bg-[#1D325E] border-[#8AA4F1] dark:border-[#3B82F6] text-[#315FE8] dark:text-blue-200'
                : 'bg-white dark:bg-[#162038] border-[#D9E0EC] dark:border-[#24324D] text-[#172033] dark:text-slate-100 hover:bg-[#F8FAFF]'
            )}
          >
            {isEditing ? <Save className="w-3.5 h-3.5" /> : <Edit3 className="w-3.5 h-3.5" />}
            <span>{isEditing ? 'Save changes' : 'Edit'}</span>
          </button>

          <div className="relative">
            <IconButton
              size="sm"
              label="More view options"
              onClick={() => setShowMenu(!showMenu)}
            >
              <MoreVertical className="w-4 h-4" />
            </IconButton>
            {showMenu && (
              <div className="absolute right-0 mt-2 w-48 bg-white dark:bg-[#162038] rounded-xl shadow-lg border border-[#E7EBF3] dark:border-[#24324D] py-1 z-20">
                <button
                  type="button"
                  className="w-full text-left px-4 py-2.5 text-xs font-semibold text-[#172033] dark:text-slate-100 hover:bg-[#F8FAFF] dark:hover:bg-[#1E2B48]"
                  onClick={() => {
                    setShowMenu(false);
                    setIsFlatView((prev) => !prev);
                  }}
                >
                  {isFlatView ? 'Disable Note Flat' : 'Enable Note Flat'}
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {audioError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 dark:border-rose-500/35 bg-[#FFF0F2] dark:bg-rose-500/10 px-4 py-2.5 text-xs font-semibold text-[#C94D5B] dark:text-rose-300 print:hidden"
        >
          <span>{audioError}</span>
          <button
            type="button"
            onClick={() => setAudioError(null)}
            aria-label="Dismiss error"
            className="text-[#C94D5B] dark:text-rose-400 p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Content Area */}
      <div className="flex-1 flex flex-col lg:flex-row gap-4 min-h-0">
        <div
          className={cn(
            'flex-1 flex flex-col lg:flex-row gap-4',
            isChatOpen ? 'hidden lg:flex' : 'flex'
          )}
        >
          {isComparing && (
            <Surface variant="inset" padding="md" className="flex-1 overflow-y-auto">
              <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-[#748097] dark:text-slate-400 mb-3">
                {origin === 'summary' ? 'Original Source' : 'Prompt / Source'}
              </h3>
              <div className="text-xs sm:text-sm text-[#38465F] dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                {note.originalText}
              </div>
            </Surface>
          )}

          <div
            ref={contentRef}
            className={cn(
              'flex-1 overflow-y-auto',
              embedded
                ? 'p-1'
                : isFlatView || (!isEditing && isPracticeQuiz)
                  ? 'bg-transparent p-1'
                  : 'bg-white dark:bg-[#131C31] rounded-[18px] border border-[#E7EBF3] dark:border-[#24324D] p-5 sm:p-8 shadow-[0_4px_18px_rgba(25,41,74,0.045)]'
            )}
          >
            {isEditing ? (
              <div className="space-y-3">
                <textarea
                  aria-label="Edit note content"
                  value={editedSummary}
                  onChange={(e) => setEditedSummary(e.target.value)}
                  className="w-full min-h-[290px] sm:min-h-[340px] p-3.5 bg-[#FAFBFD] dark:bg-[#0E1628] border border-[#E7EBF3] dark:border-[#2E4878] text-[#3B4861] dark:text-slate-100 rounded-[12px] outline-none focus:border-[#315FE8] resize-y text-[12px] sm:text-[13px] leading-[1.8]"
                />
              </div>
            ) : isPracticeQuiz ? (
              <PracticeQuizSession
                questions={resolvedPracticeQuestions}
                fallbackTopic={note.title}
                onComplete={({ total }) => recordStudyActivity(Math.max(1, total))}
                variant={embedded ? 'embedded' : 'card'}
              />
            ) : origin === 'chat' ? (
              (() => {
                const threadMessages =
                  note.chatMessages && note.chatMessages.length > 0
                    ? note.chatMessages
                    : parseLegacyChatTranscript(editedSummary);
                if (threadMessages.length === 0) {
                  return (
                    <div className="prose prose-sm sm:prose-base prose-blue dark:prose-invert max-w-none text-[#172033] dark:text-slate-200 prose-headings:font-display">
                      <MathContent>{editedSummary}</MathContent>
                    </div>
                  );
                }
                return (
                  <div className="space-y-4">
                    {note.roadmap && note.roadmap.steps.length > 0 && (
                      <div className="rounded-[12px] border border-[#E7EBF3] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628] px-4 py-3 space-y-2">
                        <p className="text-xs font-extrabold text-[#172033] dark:text-slate-100">
                          Study Roadmap: {note.roadmap.topic}
                        </p>
                        <ol className="space-y-1 text-xs text-[#566177] dark:text-slate-300">
                          {note.roadmap.steps.map((step, sIdx) => (
                            <li key={step.id} className="flex items-center gap-2">
                              <span
                                className={cn(
                                  'font-bold tabular-nums',
                                  step.status === 'completed'
                                    ? 'text-[#187B62] dark:text-emerald-400'
                                    : step.status === 'in_progress'
                                      ? 'text-[#315FE8] dark:text-blue-400'
                                      : 'text-[#94A3B8] dark:text-slate-500'
                                )}
                              >
                                {sIdx + 1}.
                              </span>
                              <span
                                className={
                                  step.status === 'in_progress'
                                    ? 'font-bold text-[#172033] dark:text-white'
                                    : ''
                                }
                              >
                                {step.title}
                              </span>
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}
                    {threadMessages.map((msg) => {
                      const isUser = msg.role === 'user';
                      const cleanMsgText = msg.text
                        .replace(/\n*\[\[VISUAL_IMAGE(?:_\d+)?\]\]\n*/g, '\n\n')
                        .trim();
                      return (
                        <div
                          key={msg.id}
                          className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                        >
                          {isUser ? (
                            <div className="max-w-[85%] rounded-[13px] rounded-tr-[3px] bg-[#EDF2FF] dark:bg-[#1D325E] border border-[#E0E8FF] dark:border-[#3B82F6]/40 text-[#30456F] dark:text-blue-100 px-4 py-2.5 text-xs sm:text-sm leading-relaxed">
                              <MathContent variant="inline">{cleanMsgText}</MathContent>
                            </div>
                          ) : (
                            <div className="w-full prose prose-sm sm:prose-base prose-blue dark:prose-invert max-w-none text-[#172033] dark:text-slate-200 prose-headings:font-display">
                              <MathContent>{cleanMsgText}</MathContent>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()
            ) : (
              <div className="prose prose-sm sm:prose-base prose-blue dark:prose-invert max-w-none text-[#172033] dark:text-slate-200 prose-headings:font-display prose-headings:text-[#172033] dark:prose-headings:text-white">
                <MathContent>{editedSummary}</MathContent>
              </div>
            )}
          </div>
        </div>

        {/* AI Ask Drawer */}
        {isChatOpen && (
          <Surface
            variant="elevated"
            padding="none"
            className="w-full lg:w-96 flex flex-col overflow-hidden shrink-0 h-[500px] lg:h-[580px] rounded-[18px] border-[#E7EBF3] dark:border-[#24324D] print:hidden"
          >
            <div className="px-4 py-3 border-b border-[#E7EBF3] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628] flex justify-between items-center gap-2">
              <h3 className="font-display text-sm font-extrabold text-[#172033] dark:text-slate-100 flex items-center gap-2 min-w-0">
                <MessageSquare className="w-4 h-4 text-[#315FE8] shrink-0" />
                <span className="truncate">Ask about this note</span>
              </h3>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleToggleNoteVoicePro}
                  disabled={!liveTutorSettings.liveVoice && !isLiveConnected && !isLiveConnecting}
                  aria-label={isLiveConnected || isLiveConnecting ? 'Stop Voice Pro' : 'Start Voice Pro'}
                  title={isLiveConnected || isLiveConnecting ? 'Stop Voice Pro' : 'Voice Pro'}
                  className={cn(
                    'min-h-[32px] px-2.5 rounded-lg inline-flex items-center justify-center gap-1 text-[11px] font-bold transition-colors disabled:opacity-45',
                    isLiveConnected || isLiveConnecting
                      ? 'bg-[#315FE8] text-white'
                      : 'bg-[#EDF2FF] dark:bg-[#1A2D55] text-[#315FE8] dark:text-[#60A5FA] hover:bg-[#DFE8FF]'
                  )}
                >
                  {isLiveConnected || isLiveConnecting ? (
                    <PhoneOff className="w-3.5 h-3.5" />
                  ) : (
                    <AudioLines className="w-3.5 h-3.5" />
                  )}
                  <span>{isLiveConnected || isLiveConnecting ? 'End Voice' : 'Voice Pro'}</span>
                </button>
                <IconButton
                  label="Close chat"
                  size="sm"
                  onClick={() => {
                    stopAudioPlayback();
                    setIsChatOpen(false);
                  }}
                >
                  <X className="w-4 h-4" />
                </IconButton>
              </div>
            </div>

            {isLiveActiveOrConnecting && (
              <div className="px-3.5 py-2 border-b border-[#DCE5FD] dark:border-[#24324D] bg-[#F5F8FF] dark:bg-[#101A30] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <GeminiOrb
                    size="md"
                    state={mapNoteTutorStateToOrb(tutorActivityState)}
                    audioLevel={Math.max(micLevel, outputLevel)}
                    className="scale-[0.72] -my-1.5 -ml-1 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-[#172033] dark:text-white truncate">
                      {getNoteVoiceProLabel(tutorActivityState, isMicActive, micPermissionDenied)}
                    </p>
                    {connectionState === 'error' && liveErrorMessage && (
                      <p className="text-[10px] text-rose-600 dark:text-rose-300 truncate">
                        {liveErrorMessage}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {connectionState === 'error' ? (
                    <button
                      type="button"
                      onClick={() => void startLive({ customPageTitle: note.title || 'My Notes' })}
                      aria-label="Reconnect Voice Pro"
                      className="min-h-[30px] px-2 rounded-lg bg-[#315FE8] text-white text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Retry</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={!isLiveConnected || !isMicActive}
                        onClick={toggleMicMute}
                        aria-label={isMicMuted ? 'Unmute microphone' : 'Mute microphone'}
                        className={cn(
                          'min-h-[30px] min-w-[30px] rounded-lg border inline-flex items-center justify-center transition-colors disabled:opacity-45',
                          isMicMuted || !isMicActive
                            ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                            : 'border-[#D4E0FA] dark:border-[#2C3E66] bg-white dark:bg-[#131C31] text-[#315FE8] dark:text-[#60A5FA]'
                        )}
                      >
                        {isMicMuted || !isMicActive ? (
                          <MicOff className="w-3.5 h-3.5" />
                        ) : (
                          <Mic className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={!isLiveConnected}
                        onClick={toggleSpeakerMute}
                        aria-label={isSpeakerMuted ? 'Unmute Voice Pro speaker' : 'Mute Voice Pro speaker'}
                        className={cn(
                          'min-h-[30px] min-w-[30px] rounded-lg border inline-flex items-center justify-center transition-colors disabled:opacity-45',
                          isSpeakerMuted
                            ? 'border-[#D4E0FA] dark:border-[#2C3E66] bg-[#F4F6FB] dark:bg-[#0D1425] text-[#64748B]'
                            : 'border-[#D4E0FA] dark:border-[#2C3E66] bg-white dark:bg-[#131C31] text-[#315FE8] dark:text-[#60A5FA]'
                        )}
                      >
                        {isSpeakerMuted ? (
                          <VolumeX className="w-3.5 h-3.5" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => void endLive()}
                    aria-label="End Voice Pro"
                    className="min-h-[30px] min-w-[30px] rounded-lg bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center justify-center transition-colors"
                  >
                    <PhoneOff className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            <div className="flex-1 p-4 overflow-y-auto space-y-3">
              {messages.length === 0 && activeNoteVoiceTurns.length === 0 && (
                <div className="text-center text-[#748097] dark:text-slate-400 text-xs mt-10 px-4">
                  Ask follow-up questions, request simpler wording, or tap Voice Pro to talk through this note.
                </div>
              )}
              {messages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={cn(
                      'max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed space-y-1.5',
                      msg.role === 'user'
                        ? 'bg-[#315FE8] text-white rounded-tr-sm'
                        : 'bg-[#F5F7FB] dark:bg-[#18233E] text-[#172033] dark:text-slate-100 rounded-tl-sm border border-[#E7EBF3] dark:border-[#24324D]'
                    )}
                  >
                    <div
                      className={cn(
                        'prose dark:prose-invert prose-xs sm:prose-sm max-w-none prose-p:my-1',
                        msg.role === 'user' ? 'prose-invert text-white' : ''
                      )}
                    >
                      <MathContent>{msg.content}</MathContent>
                    </div>
                    {msg.role === 'ai' && (
                      <div className="flex justify-end pt-1 border-t border-[#E4E9F3] dark:border-[#24324D]">
                        <button
                          type="button"
                          onClick={() => handleToggleChatReplyAudio(idx, msg.content)}
                          className={cn(
                            'inline-flex items-center gap-1 text-[11px] font-semibold px-1.5 py-0.5 rounded-md transition-colors',
                            activeChatAudioIdx === idx || generatingChatAudioIdx === idx
                              ? 'text-[#315FE8] dark:text-[#60A5FA] bg-[#EDF2FF] dark:bg-[#1A2D55]'
                              : 'text-[#64748B] dark:text-slate-400 hover:text-[#315FE8] dark:hover:text-[#60A5FA]'
                          )}
                        >
                          {generatingChatAudioIdx === idx ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : activeChatAudioIdx === idx ? (
                            <Square className="w-2.5 h-2.5 fill-current" />
                          ) : (
                            <Volume2 className="w-3 h-3" />
                          )}
                          <span>
                            {generatingChatAudioIdx === idx
                              ? 'Loading'
                              : activeChatAudioIdx === idx
                                ? 'Stop'
                                : 'Listen'}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {activeNoteVoiceTurns.map((turn) => (
                <div
                  key={turn.id}
                  className={`flex ${turn.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={cn(
                      'max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed',
                      turn.role === 'user'
                        ? 'bg-[#315FE8] text-white rounded-tr-sm'
                        : 'bg-[#F5F7FB] dark:bg-[#18233E] text-[#172033] dark:text-slate-100 rounded-tl-sm border border-[#E7EBF3] dark:border-[#24324D]'
                    )}
                  >
                    <div
                      className={cn(
                        'prose dark:prose-invert prose-xs sm:prose-sm max-w-none prose-p:my-1',
                        turn.role === 'user' ? 'prose-invert text-white' : ''
                      )}
                    >
                      <MathContent>{turn.text}</MathContent>
                      {turn.isPartial && (
                        <span className="inline-block w-1.5 h-3.5 ml-1 bg-[#315FE8] animate-pulse align-middle rounded-xs" />
                      )}
                    </div>
                  </div>
                </div>
              ))}
              {isChatting && (
                <div className="flex justify-start">
                  <div className="bg-[#F5F7FB] dark:bg-[#18233E] text-[#566177] dark:text-slate-300 rounded-2xl rounded-tl-sm px-4 py-2 text-xs font-semibold">
                    Thinking...
                  </div>
                </div>
              )}
              {chatError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2"
                >
                  <span>{chatError}</span>
                  <button
                    type="button"
                    onClick={() => setChatError(null)}
                    aria-label="Dismiss chat error"
                    className="p-0.5"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {isChatRecording ? (
              <div className="p-3 border-t border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#131C31]">
                <div className="flex items-center justify-between gap-2 rounded-full border border-rose-200 dark:border-rose-500/40 bg-rose-50/70 dark:bg-rose-500/10 px-3.5 py-1.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-rose-600 dark:text-rose-400">
                    <span className="w-2 h-2 rounded-full bg-rose-600 animate-pulse" />
                    <span>Listening... {chatRecordingSeconds}s</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={cancelChatRecording}
                      className="px-2.5 py-1 rounded-full text-xs font-semibold text-[#5C6980] dark:text-slate-300"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={stopAndSendChatRecording}
                      className="px-3 py-1 rounded-full bg-[#315FE8] text-white text-xs font-bold inline-flex items-center gap-1"
                    >
                      <Square className="w-2.5 h-2.5 fill-current" />
                      <span>Send</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleChatSubmit}
                className="p-3 border-t border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#131C31] flex items-center gap-1.5"
              >
                <div className="flex-1 flex items-center gap-1 min-h-[40px] bg-[#FAFBFD] dark:bg-[#0E1628] border border-[#D9E0EC] dark:border-[#24324D] rounded-full pl-3.5 pr-1 focus-within:border-[#315FE8]">
                  <input
                    type="text"
                    aria-label="Ask a question about this note"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    disabled={isChatTranscribing}
                    placeholder={
                      isChatTranscribing
                        ? 'Transcribing voice...'
                        : isLiveConnected
                          ? 'Type to send to Voice Pro...'
                          : 'Ask a question...'
                    }
                    className="flex-1 min-w-0 bg-transparent text-[#172033] dark:text-slate-100 placeholder:text-[#94A3B8] py-2 text-xs outline-none"
                  />
                  {!isLiveConnected && !isLiveConnecting && (
                    <button
                      type="button"
                      onClick={() => void startChatVoiceRecording()}
                      disabled={isChatting || isChatTranscribing}
                      aria-label="Dictate question"
                      title="Dictate question"
                      className="w-8 h-8 rounded-full inline-flex items-center justify-center text-[#172033] dark:text-slate-200 hover:text-[#315FE8] hover:bg-[#EDF2FF] dark:hover:bg-[#1D2D50] disabled:opacity-45 shrink-0 transition-colors"
                    >
                      {isChatTranscribing ? (
                        <Loader2 className="w-4 h-4 animate-spin text-[#315FE8]" />
                      ) : (
                        <Mic className="w-4 h-4" />
                      )}
                    </button>
                  )}
                </div>
                {chatInput.trim() ? (
                  <button
                    type="submit"
                    disabled={isChatting || isChatTranscribing}
                    aria-label="Send question"
                    className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-full bg-[#315FE8] text-white hover:bg-[#2448C7] disabled:opacity-45 transition-colors shrink-0"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleToggleNoteVoicePro}
                    disabled={
                      isChatting ||
                      isChatTranscribing ||
                      (!liveTutorSettings.liveVoice && !isLiveConnected && !isLiveConnecting)
                    }
                    aria-label={
                      isLiveConnected || isLiveConnecting
                        ? 'Stop Voice Pro'
                        : 'Start Voice Pro'
                    }
                    title={
                      isLiveConnected || isLiveConnecting
                        ? 'Stop Voice Pro'
                        : 'Start Voice Pro'
                    }
                    className={cn(
                      'min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-full text-white disabled:opacity-45 transition-colors shrink-0',
                      isLiveConnected || isLiveConnecting
                        ? 'bg-rose-600 hover:bg-rose-700'
                        : 'bg-[#315FE8] hover:bg-[#2448C7]'
                    )}
                  >
                    {isLiveConnected || isLiveConnecting ? (
                      <PhoneOff className="w-4 h-4" />
                    ) : (
                      <AudioLines className="w-4 h-4" />
                    )}
                  </button>
                )}
              </form>
            )}
          </Surface>
        )}
      </div>

      {/* Editor / Library Footer matching pro_app_ui .note-editor-foot */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[#E7EBF3] dark:border-[#24324D] pt-3 text-[10px] font-medium text-[#9AA4B5] dark:text-slate-400 print:hidden">
        <span>
          {hasUnsavedChanges
            ? 'Unsaved changes — click Save changes when ready'
            : lastSavedAt
              ? `Saved locally at ${lastSavedAt}`
              : 'All changes saved locally'}
        </span>
        <button
          type="button"
          onClick={handleToggleEdit}
          className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-[9px] bg-[#EDF2FF] dark:bg-[#1D325E] text-[#315FE8] dark:text-blue-200 text-[11px] font-bold hover:bg-[#DFE8FF] transition-colors"
        >
          {isEditing ? <Save className="w-3.5 h-3.5" /> : <Edit3 className="w-3.5 h-3.5" />}
          <span>{isEditing ? 'Save changes' : 'Edit note'}</span>
        </button>
      </div>
    </div>
  );
}
