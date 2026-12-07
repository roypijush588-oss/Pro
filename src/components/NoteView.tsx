import React, { useState, useRef, useEffect } from 'react';
import { useStore } from '../store/useStore';
import {
  Columns,
  MessageSquare,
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
} from '../lib/gemini';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  HISTORY_ORIGIN_META,
  inferHistoryOrigin,
  parseLegacyChatTranscript,
} from '../lib/historyUtils';
import {
  base64WavToObjectUrl,
  prepareTextForSpeech,
  splitTextIntoSpeechChunks,
} from '../lib/speechText';
import html2pdf from 'html2pdf.js';
import { Surface } from './ui/Surface';
import { IconButton } from './ui/Button';
import { renderOriginIcon } from './HistoryView';

interface NoteViewProps {
  noteId: string;
  onBack?: () => void;
  onResumeChat?: (noteId: string) => void;
  onOpenFlashcards?: () => void;
  onOpenQuiz?: () => void;
}

export function NoteView({
  noteId,
  onBack,
  onResumeChat,
  onOpenFlashcards,
  onOpenQuiz,
}: NoteViewProps) {
  const note = useStore((state) => state.notes.find((n) => n.id === noteId));
  const updateNote = useStore((state) => state.updateNote);
  const addFlashcardSet = useStore((state) => state.addFlashcardSet);
  const setActiveFlashcardSetId = useStore((state) => state.setActiveFlashcardSetId);
  const addQuizSet = useStore((state) => state.addQuizSet);
  const setActiveQuizSetId = useStore((state) => state.setActiveQuizSetId);
  const recordStudyActivity = useStore((state) => state.recordStudyActivity);
  const addToast = useStore((state) => state.addToast);
  const isOnline = useOnlineStatus();

  const [isComparing, setIsComparing] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isFlatView, setIsFlatView] = useState(false);
  const [editedSummary, setEditedSummary] = useState('');
  const [showMenu, setShowMenu] = useState(false);
  const [convertingAction, setConvertingAction] = useState<'flashcards' | 'quiz' | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  // Chat state
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [messages, setMessages] = useState<{ role: 'user' | 'ai'; content: string }[]>([]);
  const [isChatting, setIsChatting] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // TTS state
  const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioObjectUrlRef = useRef<string | null>(null);
  const playbackSessionRef = useRef(0);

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
    setIsGeneratingAudio(false);
    setIsPlaying(false);
  };

  useEffect(() => {
    if (note) {
      setEditedSummary(note.summary ?? '');
    }
  }, [note]);

  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  useEffect(() => {
    return () => {
      stopAudioPlayback();
    };
  }, [noteId]);

  if (!note) {
    return (
      <div className="max-w-3xl mx-auto p-8 text-center space-y-3">
        <p className="text-base font-medium text-[#111827] dark:text-slate-100">
          History item not found
        </p>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="text-sm font-semibold text-[#2563EB] dark:text-blue-400 hover:text-[#1D4ED8]"
          >
            ← Back to History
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

  const handleToggleEdit = () => {
    if (isEditing) {
      updateNote(note.id, editedSummary);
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

      // Pre-fetch the next chunk in the background if the note is long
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

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    if (!navigator.onLine) {
      setMessages((prev) => [
        ...prev,
        { role: 'user', content: chatInput },
        {
          role: 'ai',
          content:
            "You're currently offline. AI chat requires an internet connection, though you can still read and edit this saved note.",
        },
      ]);
      setChatInput('');
      return;
    }

    const userMsg = chatInput;
    setMessages((prev) => [...prev, { role: 'user', content: userMsg }]);
    setChatInput('');
    setIsChatting(true);

    try {
      const reply = await chatWithSummary(note.summary, userMsg);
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

  const downloadPDF = () => {
    if (!contentRef.current) return;
    const element = contentRef.current;
    const opt = {
      margin: 1,
      filename: `${note.title || 'summary'}.pdf`,
      image: { type: 'jpeg' as const, quality: 0.98 },
      html2canvas: { scale: 2 },
      jsPDF: { unit: 'in' as const, format: 'letter', orientation: 'portrait' as const },
    };
    html2pdf().set(opt).from(element).save();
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
        title: 'Quiz created',
        description: `${questions.length} questions ready for "${note.title}".`,
        tone: 'success',
      });
      onOpenQuiz?.();
    } catch (error: unknown) {
      setAudioError(formatGeminiErrorMessage(error, 'Failed to create quiz.'));
    } finally {
      setConvertingAction(null);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 md:px-8 py-5 sm:py-7 min-h-full flex flex-col gap-5">
      {/* Header */}
      <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#E5E7EB] dark:border-[#24324D]">
        <div className="space-y-2 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#64748B] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white transition-colors print:hidden"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>History</span>
            </button>
          )}
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#111827] dark:text-white tracking-tight break-words">
            {note.title}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
            <span className={`inline-flex items-center gap-1 font-semibold ${originMeta.textClass}`}>
              {renderOriginIcon(origin, 'w-3.5 h-3.5 shrink-0')}
              <span>{originMeta.label}</span>
            </span>
            {originDetail && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#475569] dark:text-slate-300">{originDetail}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{note.date ? new Date(note.date).toLocaleDateString() : 'Saved'}</span>
            {note.syncSource === 'synced' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#15803D] dark:text-emerald-400 font-medium">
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
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Resume Chat</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleTurnIntoFlashcards()}
            disabled={Boolean(convertingAction) || !isOnline}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#24324D] bg-white dark:bg-[#162038] text-[#111827] dark:text-slate-100 hover:bg-[#F8FAFC] dark:hover:bg-[#1C2946] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {convertingAction === 'flashcards' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#3B82F6]" />
            ) : (
              <Layers className="w-3.5 h-3.5 text-[#3B82F6]" />
            )}
            <span>Flashcards</span>
          </button>
          <button
            type="button"
            onClick={() => void handleTurnIntoQuiz()}
            disabled={Boolean(convertingAction) || !isOnline}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#24324D] bg-white dark:bg-[#162038] text-[#111827] dark:text-slate-100 hover:bg-[#F8FAFC] dark:hover:bg-[#1C2946] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {convertingAction === 'quiz' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />
            ) : (
              <GraduationCap className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
            )}
            <span>Quiz Me</span>
          </button>
          <IconButton label="Download PDF" onClick={downloadPDF}>
            <Download className="w-4 h-4" />
          </IconButton>
          <IconButton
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
            label="Compare with original text"
            active={isComparing}
            onClick={() => setIsComparing(!isComparing)}
          >
            <Columns className="w-4 h-4" />
          </IconButton>
          <IconButton
            label="Chat with summary"
            active={isChatOpen}
            onClick={() => setIsChatOpen(!isChatOpen)}
          >
            <MessageSquare className="w-4 h-4" />
          </IconButton>
          <IconButton
            label={isEditing ? 'Save summary edits' : 'Edit summary'}
            active={isEditing}
            onClick={handleToggleEdit}
          >
            {isEditing ? <Save className="w-4 h-4" /> : <Edit3 className="w-4 h-4" />}
          </IconButton>

          <div className="relative">
            <IconButton
              label="More view options"
              onClick={() => setShowMenu(!showMenu)}
            >
              <MoreVertical className="w-4 h-4" />
            </IconButton>
            {showMenu && (
              <div className="absolute right-0 mt-2 w-48 bg-white dark:bg-[#162038] rounded-xl shadow-lg border border-[#E5E7EB] dark:border-[#24324D] py-1 z-20">
                <button
                  type="button"
                  className="w-full text-left px-4 py-2.5 text-sm text-[#111827] dark:text-slate-100 hover:bg-[#F8FAFC] dark:hover:bg-[#1E2B48]"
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
          className="flex items-center justify-between gap-3 rounded-xl border border-red-200 dark:border-rose-500/35 bg-red-50 dark:bg-rose-500/10 px-4 py-2.5 text-sm text-red-700 dark:text-rose-300 print:hidden"
        >
          <span>{audioError}</span>
          <button
            type="button"
            onClick={() => setAudioError(null)}
            aria-label="Dismiss audio error"
            className="text-red-500 dark:text-rose-400 hover:text-red-700 p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Content Area */}
      <div className="flex-1 flex flex-col lg:flex-row gap-5 min-h-0">
        <div
          className={`flex-1 flex flex-col lg:flex-row gap-5 ${isChatOpen ? 'hidden lg:flex' : 'flex'}`}
        >
          {isComparing && (
            <Surface variant="inset" padding="lg" className="flex-1 overflow-y-auto">
              <h3 className="text-xs font-semibold text-[#64748B] dark:text-slate-400 mb-3">
                {origin === 'summary' ? 'Source' : 'Prompt / Source'}
              </h3>
              <div className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                {note.originalText}
              </div>
            </Surface>
          )}

          <div
            ref={contentRef}
            className={`flex-1 overflow-y-auto ${
              isFlatView
                ? 'bg-transparent p-1'
                : 'bg-white dark:bg-[#131C31] rounded-2xl border border-[#E5E7EB] dark:border-[#24324D] p-5 sm:p-8 shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
            }`}
          >
            {isEditing ? (
              <textarea
                aria-label="Edit note summary"
                value={editedSummary}
                onChange={(e) => setEditedSummary(e.target.value)}
                className="w-full min-h-[360px] p-4 bg-[#F8FAFC] dark:bg-[#0E1628] border border-[#BFDBFE] dark:border-[#2E4878] text-[#111827] dark:text-slate-100 rounded-xl outline-none focus:bg-white dark:focus:bg-[#131C31] focus:ring-2 focus:ring-[#3B82F6]/30 resize-y text-[15px] leading-relaxed"
              />
            ) : origin === 'chat' ? (
              (() => {
                const threadMessages =
                  note.chatMessages && note.chatMessages.length > 0
                    ? note.chatMessages
                    : parseLegacyChatTranscript(editedSummary);
                if (threadMessages.length === 0) {
                  return (
                    <div className="prose prose-blue dark:prose-invert max-w-none text-[#1F2937] dark:text-slate-200 prose-headings:font-display prose-headings:text-[#111827] dark:prose-headings:text-white">
                      <MathContent>{editedSummary}</MathContent>
                    </div>
                  );
                }
                return (
                  <div className="space-y-4">
                    {note.roadmap && note.roadmap.steps.length > 0 && (
                      <div className="rounded-xl border border-[#E5E7EB] dark:border-[#24324D] bg-[#F8FAFC] dark:bg-[#0E1628] px-4 py-3 space-y-2">
                        <p className="text-xs font-semibold text-[#111827] dark:text-slate-100">
                          Roadmap: {note.roadmap.topic}
                        </p>
                        <ol className="space-y-1 text-xs text-[#475569] dark:text-slate-300">
                          {note.roadmap.steps.map((step, sIdx) => (
                            <li key={step.id} className="flex items-center gap-2">
                              <span
                                className={`font-semibold tabular-nums ${
                                  step.status === 'completed'
                                    ? 'text-[#15803D] dark:text-emerald-400'
                                    : step.status === 'in_progress'
                                    ? 'text-[#2563EB] dark:text-blue-400'
                                    : 'text-[#94A3B8] dark:text-slate-500'
                                }`}
                              >
                                {sIdx + 1}.
                              </span>
                              <span
                                className={
                                  step.status === 'in_progress'
                                    ? 'font-semibold text-[#111827] dark:text-white'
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
                      const cleanMsgText = msg.text.replace(/\n*\[\[VISUAL_IMAGE(?:_\d+)?\]\]\n*/g, '\n\n').trim();
                      return (
                        <div
                          key={msg.id}
                          className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                        >
                          {isUser ? (
                            <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-[#2563EB] text-white px-4 py-2.5 text-sm sm:text-[15px] leading-relaxed">
                              <MathContent variant="inline">{cleanMsgText}</MathContent>
                            </div>
                          ) : (
                            <div className="w-full prose prose-blue dark:prose-invert max-w-none text-sm sm:text-[15px] text-[#1F2937] dark:text-slate-200 prose-headings:font-display prose-headings:text-[#111827] dark:prose-headings:text-white">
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
              <div className="prose prose-blue dark:prose-invert max-w-none text-[#1F2937] dark:text-slate-200 prose-headings:font-display prose-headings:text-[#111827] dark:prose-headings:text-white">
                <MathContent>{editedSummary}</MathContent>
              </div>
            )}
          </div>
        </div>

        {/* AI Chat Drawer / Panel */}
        {isChatOpen && (
          <Surface
            variant="elevated"
            padding="none"
            className="w-full lg:w-96 flex flex-col overflow-hidden shrink-0 h-[520px] lg:h-[calc(100vh-220px)] print:hidden"
          >
            <div className="p-4 border-b border-[#E5E7EB] dark:border-[#24324D] bg-[#F8FAFC] dark:bg-[#0E1628] flex justify-between items-center">
              <h3 className="font-display text-sm font-bold text-[#111827] dark:text-slate-100 flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[#3B82F6]" />
                <span>Ask</span>
              </h3>
              <IconButton label="Close chat" size="sm" onClick={() => setIsChatOpen(false)}>
                <X className="w-4 h-4" />
              </IconButton>
            </div>

            <div className="flex-1 p-4 overflow-y-auto space-y-3.5">
              {messages.length === 0 && (
                <div className="text-center text-[#64748B] dark:text-slate-400 text-sm mt-10 px-4">
                  Ask anything about this note.
                </div>
              )}
              {messages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[#2563EB] text-white rounded-tr-sm'
                        : 'bg-[#F1F5F9] dark:bg-[#18233E] text-[#111827] dark:text-slate-100 rounded-tl-sm'
                    }`}
                  >
                    <div
                      className={`prose dark:prose-invert prose-sm max-w-none prose-p:my-1 ${
                        msg.role === 'user' ? 'prose-invert text-white' : ''
                      }`}
                    >
                      <MathContent>{msg.content}</MathContent>
                    </div>
                  </div>
                </div>
              ))}
              {isChatting && (
                <div className="flex justify-start">
                  <div className="bg-[#F1F5F9] dark:bg-[#18233E] text-[#475569] dark:text-slate-300 rounded-2xl rounded-tl-sm px-4 py-2.5 text-xs font-medium">
                    Thinking...
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            <form
              onSubmit={handleChatSubmit}
              className="p-3 border-t border-[#E5E7EB] dark:border-[#24324D] bg-white dark:bg-[#131C31] flex items-center gap-2"
            >
              <input
                type="text"
                aria-label="Ask a question about this summary"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Ask a question..."
                className="flex-1 min-h-[42px] bg-[#F8FAFC] dark:bg-[#0E1628] border border-[#E5E7EB] dark:border-[#24324D] text-[#111827] dark:text-slate-100 placeholder:text-[#94A3B8] dark:placeholder:text-slate-500 rounded-xl px-3.5 py-2 text-sm outline-none focus:bg-white dark:focus:bg-[#162038] focus:border-[#2563EB] dark:focus:border-[#3B82F6] focus:ring-2 focus:ring-[#3B82F6]/20"
              />
              <button
                type="submit"
                disabled={!chatInput.trim() || isChatting}
                aria-label="Send question"
                className="min-w-[42px] min-h-[42px] inline-flex items-center justify-center rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-45 transition-colors"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </Surface>
        )}
      </div>
    </div>
  );
}
