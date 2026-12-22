import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useStore } from '../store/useStore';
import {
  Volume2,
  VolumeX,
  Loader2,
  Edit3,
  Save,
  Trash2,
  X,
  Download,
  ArrowLeft,
  RotateCcw,
  Layers,
  GraduationCap,
  Maximize2,
  Minimize2,
  Copy,
  Check,
} from 'lucide-react';
import { MathContent } from './MathContent';
import {
  formatGeminiErrorMessage,
  generateFlashcards,
  generateQuiz,
  generateSpeech,
} from '../lib/gemini';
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
import { exportElementToPdf } from '../lib/pdfExport';
import { renderOriginIcon } from './HistoryView';
import { cn } from '../lib/utils';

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
  const notes = useStore((state) => state.notes);
  const note = notes.find((n) => n.id === noteId);
  const updateNote = useStore((state) => state.updateNote);
  const deleteNote = useStore((state) => state.deleteNote);
  const restoreNote = useStore((state) => state.restoreNote);
  const addFlashcardSet = useStore((state) => state.addFlashcardSet);
  const setActiveFlashcardSetId = useStore((state) => state.setActiveFlashcardSetId);
  const addQuizSet = useStore((state) => state.addQuizSet);
  const setActiveQuizSetId = useStore((state) => state.setActiveQuizSetId);
  const recordStudyActivity = useStore((state) => state.recordStudyActivity);
  const addToast = useStore((state) => state.addToast);
  const isOnline = useOnlineStatus();

  const [isEditing, setIsEditing] = useState(false);
  const [isFlatView, setIsFlatView] = useState(false);
  const [editedTitle, setEditedTitle] = useState('');
  const [editedSummary, setEditedSummary] = useState('');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [convertingAction, setConvertingAction] = useState<'flashcards' | 'quiz' | null>(null);
  const [copiedNote, setCopiedNote] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  // TTS state for note read-aloud
  const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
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
  }, []);

  useEffect(() => {
    if (note) {
      setEditedTitle(note.title ?? '');
      setEditedSummary(note.summary ?? '');
    }
  }, [note]);

  useEffect(() => {
    setIsEditing(false);
    setIsConfirmingDelete(false);
    setLastSavedAt(null);
    setCopiedNote(false);
    return () => {
      stopAudioPlayback();
    };
  }, [noteId, stopAudioPlayback]);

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
      // Avoid unhandled rejection if playback stops or unmounts before the next chunk plays.
      nextPrefetch?.catch(() => {});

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

  const handleDeleteNote = () => {
    if (!note) return;
    const target = note;
    const originalIndex = notes.findIndex((n) => n.id === target.id);
    stopAudioPlayback();
    setIsConfirmingDelete(false);
    deleteNote(target.id);
    addToast({
      title: 'Removed from library',
      description: target.title || 'Saved item deleted.',
      tone: 'info',
      actionLabel: 'Undo',
      onAction: () => restoreNote(target, originalIndex >= 0 ? originalIndex : 0),
    });
    if (!embedded) {
      onBack?.();
    }
  };

  const handleCopyNote = async () => {
    let textToCopy = (editedSummary || note.summary || '').trim();
    if (isPracticeQuiz && !isEditing && resolvedPracticeQuestions.length > 0) {
      textToCopy = resolvedPracticeQuestions
        .map((q, idx) => {
          const lines = [`${idx + 1}. ${q.text}`];
          if (q.options && q.options.length > 0) {
            q.options.forEach((opt, oIdx) => {
              lines.push(`   ${String.fromCharCode(65 + oIdx)}. ${opt}`);
            });
          }
          lines.push(`   Answer: ${q.answer}`);
          if (q.explanation) {
            lines.push(`   Explanation: ${q.explanation}`);
          }
          return lines.join('\n');
        })
        .join('\n\n');
    }
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedNote(true);
      window.setTimeout(() => setCopiedNote(false), 2000);
      addToast({ title: 'Copied to clipboard', tone: 'success' });
    } catch {
      addToast({ title: 'Could not copy automatically', tone: 'warning' });
    }
  };

  const downloadPDF = () => {
    const filename = note.title || 'study-note';
    const onError = () => {
      addToast({ title: 'Could not export PDF. Please try again.', tone: 'warning' });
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

      exportElementToPdf({ element: container, filename, margin: 0.75, onError });
      return;
    }

    exportElementToPdf({ element: contentRef.current, filename, margin: 0.75, onError });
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
      <header className="pb-4 border-b border-[#E7EBF3] dark:border-[#24324D]">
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
        <div className="flex-1 flex flex-col lg:flex-row gap-4">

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
                sessionId={note.id}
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
      </div>

      {/* Footer status & aesthetic action dock */}
      <footer className="border-t border-[#E7EBF3] dark:border-[#24324D] pt-3.5 space-y-3 print:hidden">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[11px] font-medium text-[#8C96A8] dark:text-slate-400">
            {hasUnsavedChanges
              ? 'Unsaved changes — tap Save changes when ready'
              : lastSavedAt
                ? `Saved locally at ${lastSavedAt}`
                : 'All changes saved locally'}
          </span>
          <button
            type="button"
            onClick={handleToggleEdit}
            className={cn(
              'inline-flex items-center gap-1.5 min-h-[32px] px-3 py-1.5 rounded-[10px] text-[11px] font-bold transition-colors shrink-0',
              isEditing
                ? 'bg-[#315FE8] text-white hover:bg-[#2448C7] shadow-[0_4px_12px_rgba(49,95,232,0.2)]'
                : 'bg-[#EDF2FF] dark:bg-[#1D325E] text-[#315FE8] dark:text-blue-200 hover:bg-[#DFE8FF] dark:hover:bg-[#243B6E]'
            )}
          >
            {isEditing ? <Save className="w-3.5 h-3.5" /> : <Edit3 className="w-3.5 h-3.5" />}
            <span>{isEditing ? 'Save changes' : 'Edit note'}</span>
          </button>
        </div>

        <div className="rounded-[16px] bg-[#F8FAFE] dark:bg-[#0E1628]/80 border border-[#E7EBF3] dark:border-[#24324D] p-2.5 sm:p-3 space-y-2.5">
          {/* Primary actions */}
          <div
            className={cn(
              'grid gap-2',
              origin === 'chat' && onResumeChat
                ? 'grid-cols-2 sm:grid-cols-3'
                : 'grid-cols-2'
            )}
          >
            {origin === 'chat' && onResumeChat && (
              <button
                type="button"
                onClick={() => onResumeChat(note.id)}
                className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-2 min-h-[42px] px-4 rounded-[12px] bg-[#315FE8] hover:bg-[#2448C7] text-white text-xs font-bold shadow-[0_6px_16px_rgba(49,95,232,0.2)] transition-all active:scale-[0.98]"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>Resume chat</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleTurnIntoFlashcards()}
              disabled={Boolean(convertingAction) || !isOnline}
              className="group inline-flex items-center justify-center gap-2 min-h-[42px] px-3 rounded-[12px] bg-white dark:bg-[#131C31] border border-[#E2E8F2] dark:border-[#24324D] hover:border-[#BFD0FA] dark:hover:border-[#3B82F6]/50 text-[#172033] dark:text-slate-100 text-xs font-bold shadow-[0_1px_3px_rgba(23,32,51,0.03)] transition-all active:scale-[0.98] disabled:opacity-50"
            >
              <span className="w-6 h-6 rounded-[8px] bg-[#EDF2FF] dark:bg-blue-500/15 text-[#315FE8] dark:text-blue-400 inline-flex items-center justify-center shrink-0">
                {convertingAction === 'flashcards' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Layers className="w-3.5 h-3.5" />
                )}
              </span>
              <span className="truncate">Flashcards</span>
            </button>

            <button
              type="button"
              onClick={() => void handleTurnIntoQuiz()}
              disabled={Boolean(convertingAction) || !isOnline}
              className="group inline-flex items-center justify-center gap-2 min-h-[42px] px-3 rounded-[12px] bg-white dark:bg-[#131C31] border border-[#E2E8F2] dark:border-[#24324D] hover:border-[#D5C5F6] dark:hover:border-violet-500/50 text-[#172033] dark:text-slate-100 text-xs font-bold shadow-[0_1px_3px_rgba(23,32,51,0.03)] transition-all active:scale-[0.98] disabled:opacity-50"
            >
              <span className="w-6 h-6 rounded-[8px] bg-[#F3EEFF] dark:bg-violet-500/15 text-[#7954C7] dark:text-violet-400 inline-flex items-center justify-center shrink-0">
                {convertingAction === 'quiz' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <GraduationCap className="w-3.5 h-3.5" />
                )}
              </span>
              <span className="truncate">Mock exam</span>
            </button>
          </div>

          {/* Secondary utilities */}
          <div className="grid grid-cols-5 gap-1 border-t border-[#E7EBF3]/80 dark:border-[#24324D]/80 pt-2">
            <button
              type="button"
              onClick={() => void handleCopyNote()}
              aria-label="Copy content"
              className={cn(
                'inline-flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 min-h-[44px] sm:min-h-[36px] px-1.5 sm:px-2 py-1.5 rounded-[10px] text-[10px] sm:text-[11px] font-semibold transition-colors',
                copiedNote
                  ? 'bg-[#E9F6F1] dark:bg-emerald-500/15 text-[#187B62] dark:text-emerald-300'
                  : 'text-[#566177] dark:text-slate-300 hover:bg-white dark:hover:bg-[#162038] hover:text-[#172033] dark:hover:text-white'
              )}
            >
              {copiedNote ? (
                <Check className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
              ) : (
                <Copy className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
              )}
              <span>{copiedNote ? 'Copied' : 'Copy'}</span>
            </button>

            <button
              type="button"
              onClick={downloadPDF}
              aria-label="Download PDF"
              className="inline-flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 min-h-[44px] sm:min-h-[36px] px-1.5 sm:px-2 py-1.5 rounded-[10px] text-[10px] sm:text-[11px] font-semibold text-[#566177] dark:text-slate-300 hover:bg-white dark:hover:bg-[#162038] hover:text-[#172033] dark:hover:text-white transition-colors"
            >
              <Download className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
              <span>Download</span>
            </button>

            <button
              type="button"
              onClick={handleTTS}
              aria-label={
                isGeneratingAudio
                  ? 'Preparing voice (click to cancel)'
                  : isPlaying
                    ? 'Stop reading aloud'
                    : 'Read aloud'
              }
              className={cn(
                'inline-flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 min-h-[44px] sm:min-h-[36px] px-2 py-1.5 rounded-[10px] text-[11px] font-semibold transition-colors',
                isPlaying || isGeneratingAudio
                  ? 'bg-[#EDF2FF] dark:bg-[#1D325E] text-[#315FE8] dark:text-blue-300'
                  : 'text-[#566177] dark:text-slate-300 hover:bg-white dark:hover:bg-[#162038] hover:text-[#172033] dark:hover:text-white'
              )}
            >
              {isGeneratingAudio ? (
                <Loader2 className="w-4 h-4 sm:w-3.5 sm:h-3.5 animate-spin shrink-0" />
              ) : isPlaying ? (
                <VolumeX className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
              ) : (
                <Volume2 className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
              )}
              <span>{isGeneratingAudio ? 'Loading' : isPlaying ? 'Stop' : 'Listen'}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsFlatView((prev) => !prev)}
              aria-label={isFlatView ? 'Disable flat view' : 'Enable flat view'}
              className={cn(
                'inline-flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 min-h-[44px] sm:min-h-[36px] px-2 py-1.5 rounded-[10px] text-[11px] font-semibold transition-colors',
                isFlatView
                  ? 'bg-[#EDF2FF] dark:bg-[#1D325E] text-[#315FE8] dark:text-blue-300'
                  : 'text-[#566177] dark:text-slate-300 hover:bg-white dark:hover:bg-[#162038] hover:text-[#172033] dark:hover:text-white'
              )}
            >
              {isFlatView ? (
                <Minimize2 className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
              ) : (
                <Maximize2 className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
              )}
              <span>{isFlatView ? 'Card' : 'Flat'}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsConfirmingDelete((prev) => !prev)}
              aria-label="Delete note"
              className={cn(
                'inline-flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 min-h-[44px] sm:min-h-[36px] px-2 py-1.5 rounded-[10px] text-[11px] font-semibold transition-colors',
                isConfirmingDelete
                  ? 'bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400'
                  : 'text-[#64748B] dark:text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400'
              )}
            >
              <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
              <span>Delete</span>
            </button>
          </div>
        </div>

        {isConfirmingDelete && (
          <div
            role="alertdialog"
            aria-label="Confirm delete"
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-[12px] border border-rose-200 dark:border-rose-500/35 bg-[#FFF0F2] dark:bg-rose-500/10 px-4 py-2.5 text-xs text-rose-800 dark:text-rose-200"
          >
            <span className="font-semibold">Delete this item from your library?</span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsConfirmingDelete(false)}
                className="px-3 py-1.5 rounded-lg border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#162038] text-[#172033] dark:text-slate-100 font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteNote}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold"
              >
                Delete
              </button>
            </div>
          </div>
        )}
      </footer>
    </div>
  );
}
