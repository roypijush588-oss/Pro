import React, { useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  ListChecks,
  Plus,
  RotateCcw,
  Trophy,
  XCircle,
} from 'lucide-react';
import html2pdf from 'html2pdf.js';
import { generateStructuredPractice, formatGeminiErrorMessage } from '../lib/gemini';
import { prepareImageDataUrl } from '../lib/imageUtils';
import { normalizeComparableAnswer } from '../lib/mathText';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useStore } from '../store/useStore';
import {
  deriveHistoryTitle,
  formatHistoryTimestamp,
  formatStructuredQuestionsMarkdown,
} from '../lib/historyUtils';
import { MathContent } from './MathContent';
import { PageHeader } from './ui/Typography';
import { SourceWorkspace, SourceInputType } from './ui/SourceWorkspace';
import { PrimaryButton, SecondaryButton } from './ui/Button';
import { cn } from '../lib/utils';

interface Question {
  id: string;
  text: string;
  options?: string[];
  answer: string;
  explanation: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  topic: string;
}

interface Category {
  id: string;
  title: string;
  questions: Question[];
}

interface StructuredData {
  categories: Category[];
}

export function PracticeGenerator() {
  const notes = useStore((state) => state.notes);
  const addNote = useStore((state) => state.addNote);
  const recordStudyActivity = useStore((state) => state.recordStudyActivity);

  const [view, setView] = useState<'setup' | 'quiz'>('setup');
  const [inputType, setInputType] = useState<SourceInputType>('text');
  const [text, setText] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isOnline = useOnlineStatus();

  const [questions, setQuestions] = useState<Question[]>([]);
  const [loadedNoteTitle, setLoadedNoteTitle] = useState<string | null>(null);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [userAnswer, setUserAnswer] = useState<string>('');
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [score, setScore] = useState(0);
  const [missedIds, setMissedIds] = useState<string[]>([]);
  const [topicStats, setTopicStats] = useState<Record<string, { correct: number; total: number }>>({});
  const [isFinished, setIsFinished] = useState(false);
  const [lastIsCorrect, setLastIsCorrect] = useState<boolean | null>(null);

  const contentRef = useRef<HTMLDivElement>(null);
  const recentNotes = useMemo(() => notes.slice(0, 4), [notes]);

  const downloadPDF = () => {
    if (!contentRef.current) return;
    html2pdf()
      .set({
        margin: 0.75,
        filename: 'practice_session.pdf',
        image: { type: 'jpeg' as const, quality: 0.98 },
        html2canvas: { scale: 2 },
        jsPDF: { unit: 'in' as const, format: 'letter', orientation: 'portrait' as const },
      })
      .from(contentRef.current)
      .save();
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMessage(null);
    try {
      const prepared = await prepareImageDataUrl(file);
      setImageUrl(prepared);
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to load the selected image.'
      );
    }
  };

  const resetProgress = (nextQuestions = questions) => {
    setQuestions(nextQuestions);
    setCurrentIndex(0);
    setUserAnswer('');
    setIsSubmitted(false);
    setLastIsCorrect(null);
    setScore(0);
    setMissedIds([]);
    setTopicStats({});
    setIsFinished(false);
  };

  const handleGenerate = async (overrideText?: string) => {
    const promptText = overrideText ?? text;
    if (!promptText.trim() && !imageUrl) return;
    if (!isOnline) {
      setErrorMessage('Generating custom practice requires an internet connection.');
      return;
    }

    setErrorMessage(null);
    setIsProcessing(true);
    try {
      const result = await generateStructuredPractice(promptText, imageUrl || undefined);
      if (result) {
        try {
          const parsed = JSON.parse(result) as StructuredData;
          const allQuestions = parsed.categories.flatMap((c) => c.questions);
          if (allQuestions.length > 0) {
            resetProgress(allQuestions);
            setView('quiz');

            const markdown = formatStructuredQuestionsMarkdown(parsed.categories);
            if (markdown) {
              const firstTopic = allQuestions[0]?.topic || '';
              addNote({
                id: `practice-${Date.now()}`,
                title: deriveHistoryTitle(
                  promptText,
                  firstTopic ? `# ${firstTopic}` : '',
                  'Practice Session'
                ),
                originalText: promptText.trim() || 'Uploaded topic image',
                summary: markdown,
                date: new Date().toISOString(),
                folder: 'Questions',
                origin: 'questions',
                originDetail: 'Practice Prompt',
                syncSource: 'online',
              });
            }
          } else {
            setErrorMessage('No questions could be generated. Please try a different topic.');
          }
        } catch (parseError) {
          console.error('JSON Parse Error:', parseError, 'Raw Result:', result);
          setErrorMessage(
            'The AI generated an invalid response. Try specifying one focused chapter.'
          );
        }
      }
    } catch (error: unknown) {
      console.error('Generation failed:', error);
      setErrorMessage(
        formatGeminiErrorMessage(error, 'Failed to generate practice questions. Please try again.')
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleOptionSelect = (option: string) => {
    if (isSubmitted) return;
    setUserAnswer(option);
  };

  const isMcqOptionMatch = (option: string, answer: string, index: number) => {
    if (!answer) return false;
    if (option === answer || `${String.fromCharCode(65 + index)}. ${option}` === answer) {
      return true;
    }
    const normOption = normalizeComparableAnswer(option);
    const normAnswer = normalizeComparableAnswer(answer);
    if (normOption && normAnswer && normOption === normAnswer) {
      return true;
    }
    const letterMatch = answer.trim().match(/^([A-Da-d])(?:[.)])?$/);
    if (letterMatch && letterMatch[1].toUpperCase() === String.fromCharCode(65 + index)) {
      return true;
    }
    return false;
  };

  const handleSubmit = () => {
    if (!userAnswer.trim()) return;
    const currentQ = questions[currentIndex];
    if (!currentQ) return;

    setIsSubmitted(true);

    const isMcq = Boolean(currentQ.options && currentQ.options.length > 0);
    if (!isMcq) {
      setLastIsCorrect(null);
      return;
    }

    const selectedIndex = currentQ.options?.findIndex((opt) => opt === userAnswer) ?? -1;
    const isCorrect =
      selectedIndex >= 0 ? isMcqOptionMatch(userAnswer, currentQ.answer, selectedIndex) : false;

    setLastIsCorrect(isCorrect);

    const topicKey = (currentQ.topic || 'General').trim() || 'General';
    setTopicStats((prev) => {
      const existing = prev[topicKey] ?? { correct: 0, total: 0 };
      return {
        ...prev,
        [topicKey]: {
          correct: existing.correct + (isCorrect ? 1 : 0),
          total: existing.total + 1,
        },
      };
    });

    if (isCorrect) {
      setScore((prev) => prev + 1);
    } else {
      setMissedIds((prev) => (prev.includes(currentQ.id) ? prev : [...prev, currentQ.id]));
    }
  };

  const handleNext = () => {
    if (currentIndex < questions.length - 1) {
      setCurrentIndex((prev) => prev + 1);
      setUserAnswer('');
      setIsSubmitted(false);
      setLastIsCorrect(null);
    } else {
      setIsFinished(true);
      recordStudyActivity(Math.max(1, questions.length));
    }
  };

  const currentQ = questions[currentIndex];
  const progressPct =
    questions.length > 0 ? Math.round(((currentIndex + 1) / questions.length) * 100) : 0;

  return (
    <div
      className="max-w-[1480px] mx-auto px-[14px] py-[18px] md:px-[24px] lg:px-[31px] md:py-[28px] space-y-[18px]"
      ref={contentRef}
    >
      <PageHeader
        eyebrow="Test what you know"
        title="Practice session"
        description={
          view === 'setup' || !currentQ
            ? 'Generate an interactive practice quiz from any topic, photo, or saved study note.'
            : 'One question at a time, with feedback after you answer.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-[8px]">
            {view === 'quiz' && currentQ ? (
              <>
                <button
                  type="button"
                  onClick={() => setView('setup')}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-[13px] rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[#172033] dark:text-slate-100 text-[11px] font-bold hover:border-[#315FE8] transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 text-[#315FE8]" />
                  <span>New quiz</span>
                </button>
                <button
                  type="button"
                  onClick={() => resetProgress(questions)}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-[12px] rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[#4F5B72] dark:text-slate-200 text-[11px] font-bold hover:border-[#C3CDE0] transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restart</span>
                </button>
                <button
                  type="button"
                  onClick={downloadPDF}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-[12px] rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[#4F5B72] dark:text-slate-200 text-[11px] font-bold hover:border-[#C3CDE0] transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Download PDF</span>
                </button>
              </>
            ) : (
              questions.length > 0 && (
                <button
                  type="button"
                  onClick={() => setView('quiz')}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-[13px] rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[#172033] dark:text-slate-100 text-[11px] font-bold hover:border-[#315FE8] transition-colors"
                >
                  <ArrowRight className="w-3.5 h-3.5 text-[#315FE8]" />
                  <span>Resume quiz</span>
                </button>
              )
            )}
          </div>
        }
      />

      {view === 'setup' || !currentQ ? (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-[15px] items-start">
          <SourceWorkspace
            inputType={inputType}
            onInputTypeChange={(next) => setInputType(next === 'image' ? 'image' : 'text')}
            textLabel="Enter a chapter, topic, or paste study notes"
            textValue={text}
            onTextChange={(val) => {
              setText(val);
              if (loadedNoteTitle) setLoadedNoteTitle(null);
            }}
            textPlaceholder="e.g. Quadratic Equations, Ohm's Law, or paste textbook notes..."
            imageUrl={imageUrl}
            onImageFile={handleImageUpload}
            onClearImage={() => setImageUrl('')}
            imageContextPlaceholder="Optional focus..."
            onSubmit={() => void handleGenerate()}
            isProcessing={isProcessing}
            canSubmit={Boolean(text.trim() || imageUrl)}
            isOnline={isOnline}
            offlineNotice="Offline — connect to generate custom practice."
            submitLabel="Generate practice quiz"
            loadingLabel="Generating practice..."
            submitIcon={<ListChecks className="w-4 h-4" />}
            errorMessage={errorMessage}
            layoutIdPrefix="practice-generator"
            footerLeft={
              loadedNoteTitle ? (
                <span className="text-[11px] font-semibold text-[#315FE8] dark:text-blue-400 truncate">
                  Loaded: {loadedNoteTitle}
                </span>
              ) : undefined
            }
          />

          <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[14px] sm:p-[18px] shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-2.5">
            <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white">
              From your library
            </h2>
            {recentNotes.length === 0 ? (
              <p className="text-[10px] text-[#748097] dark:text-slate-400">
                Save notes or summaries to launch practice directly from them.
              </p>
            ) : (
              <div className="grid gap-1.5">
                {recentNotes.map((note) => (
                  <button
                    key={note.id}
                    type="button"
                    disabled={isProcessing}
                    onClick={() => {
                      setInputType('text');
                      setLoadedNoteTitle(note.title);
                      setText(`${note.title}\n\n${note.summary.slice(0, 3000)}`);
                    }}
                    className="text-left p-2.5 rounded-[10px] border border-[#EDF0F5] dark:border-[#24324D] hover:border-[#315FE8] transition-colors"
                  >
                    <p className="text-[11px] font-bold text-[#172033] dark:text-slate-100 truncate">
                      {note.title}
                    </p>
                    <p className="text-[9px] text-[#748097] dark:text-slate-400">
                      {note.folder} · {formatHistoryTimestamp(note.date)}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="w-full">
          {isFinished ? (
            <motion.div
              initial={{ scale: 0.98, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.2 }}
              className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[18px] sm:p-[24px] shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-4"
            >
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-[13px] bg-[#EDF2FF] dark:bg-blue-500/15 text-[#315FE8] dark:text-blue-400 flex items-center justify-center shrink-0">
                  <Trophy className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-[9px] font-extrabold uppercase tracking-[1.25px] text-[#315FE8] dark:text-blue-400">
                    Performance Summary
                  </p>
                  <h2 className="font-display text-[19px] font-extrabold text-[#172033] dark:text-white tracking-[-0.45px]">
                    Practice session complete
                  </h2>
                </div>
              </div>

              {(() => {
                const mcqTotal = questions.filter((q) => q.options && q.options.length > 0).length;
                const pct = mcqTotal > 0 ? Math.round((score / mcqTotal) * 100) : 100;
                const topicEntries = Object.entries(topicStats);
                const strongTopics = topicEntries
                  .filter(([, s]) => s.correct === s.total)
                  .map(([t]) => t);
                const reviewTopics = topicEntries
                  .filter(([, s]) => s.correct < s.total)
                  .map(([t]) => t);
                return (
                  <div className="rounded-[12px] bg-[#E9F6F1] dark:bg-emerald-500/15 p-[14px] text-[#236C58] dark:text-emerald-200 space-y-1.5 text-[11px]">
                    <p className="font-bold">
                      You answered {score} out of {mcqTotal || questions.length} questions correctly (
                      {pct}%).
                    </p>
                    {strongTopics.length > 0 && (
                      <p>
                        <strong>Strengths:</strong> {strongTopics.join(', ')}
                      </p>
                    )}
                    {reviewTopics.length > 0 && (
                      <p>
                        <strong>Needs review:</strong> {reviewTopics.join(', ')}
                      </p>
                    )}
                  </div>
                );
              })()}

              <div className="flex flex-wrap gap-2">
                {missedIds.length > 0 && (
                  <SecondaryButton
                    leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                    onClick={() => {
                      const missed = questions.filter((q) => missedIds.includes(q.id));
                      resetProgress(missed);
                    }}
                    className="!min-h-[36px] !rounded-[10px] !text-[11px] !font-bold"
                  >
                    Retry missed ({missedIds.length})
                  </SecondaryButton>
                )}
                <PrimaryButton
                  variant="brand"
                  onClick={() => resetProgress(questions)}
                  className="!min-h-[36px] !rounded-[10px] !text-[11px] !font-bold !bg-[#315FE8] hover:!bg-[#2448C7]"
                >
                  Try again
                </PrimaryButton>
                <SecondaryButton
                  leftIcon={<Plus className="w-3.5 h-3.5" />}
                  onClick={() => setView('setup')}
                  className="!min-h-[36px] !rounded-[10px] !text-[11px] !font-bold"
                >
                  New quiz
                </SecondaryButton>
              </div>
            </motion.div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={currentQ.id}
                initial={{ x: 8, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: -8, opacity: 0 }}
                transition={{ duration: 0.16 }}
                className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[14px] sm:p-[20px] shadow-[0_4px_18px_rgba(25,41,74,0.045)]"
              >
                <div className="flex items-center justify-between text-[9px] font-bold uppercase text-[#8C96A8]">
                  <span className="truncate pr-2">
                    <MathContent variant="inline">{currentQ.topic}</MathContent>
                  </span>
                  <span className="shrink-0 tabular-nums">
                    QUESTION {currentIndex + 1} OF {questions.length}
                  </span>
                </div>

                <div className="h-[5px] rounded-[9px] bg-[#EDF0F6] dark:bg-[#1E2B45] overflow-hidden mt-[13px] mb-[19px]">
                  <div
                    className="h-full rounded-[9px] bg-[#315FE8] transition-all duration-200"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>

                <h2 className="font-display text-[17px] font-bold text-[#172033] dark:text-white leading-[1.45] tracking-[-0.45px] mb-[16px]">
                  <MathContent variant="inline">{currentQ.text}</MathContent>
                </h2>

                {currentQ.options && currentQ.options.length > 0 ? (
                  <div className="grid gap-[9px]" role="radiogroup" aria-label="Answer choices">
                    {currentQ.options.map((opt, i) => {
                      const isSelected = userAnswer === opt;
                      const isCorrect = isMcqOptionMatch(opt, currentQ.answer, i);

                      let optStyle =
                        'bg-white dark:bg-[#0E1628] border-[#E7EBF3] dark:border-[#24324D] text-[#566278] dark:text-slate-200 hover:border-[#AEBFF5]';
                      let letterStyle =
                        'bg-[#F2F4F8] dark:bg-[#162038] text-[#8390A4] dark:text-slate-300';

                      if (isSubmitted) {
                        if (isCorrect) {
                          optStyle =
                            'bg-[#EFF8F3] dark:bg-emerald-500/15 border-[#82C5A5] dark:border-emerald-500/50 text-[#187B62] dark:text-emerald-200';
                          letterStyle = 'bg-[#D6F1E4] text-[#187B62]';
                        } else if (isSelected && !isCorrect) {
                          optStyle =
                            'bg-[#FFF2F3] dark:bg-rose-500/15 border-[#E7A1A8] dark:border-rose-500/50 text-[#B64450] dark:text-rose-200';
                          letterStyle = 'bg-[#FAD7DB] text-[#B64450]';
                        }
                      } else if (isSelected) {
                        optStyle =
                          'bg-[#F1F5FF] dark:bg-[#1D325E] border-[#8AA4F1] dark:border-[#3B82F6] text-[#294DBD] dark:text-blue-200';
                        letterStyle = 'bg-[#DFE8FF] text-[#294DBD]';
                      }

                      return (
                        <button
                          key={i}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          onClick={() => handleOptionSelect(opt)}
                          disabled={isSubmitted}
                          className={cn(
                            'w-full text-left p-[12px] rounded-[11px] border flex items-center justify-between gap-[10px] transition-colors text-[10px] sm:text-[11px] font-semibold',
                            optStyle
                          )}
                        >
                          <div className="flex items-center gap-[10px] min-w-0">
                            <span
                              className={cn(
                                'w-[24px] h-[24px] rounded-[7px] grid place-items-center text-[9px] font-extrabold shrink-0',
                                letterStyle
                              )}
                            >
                              {String.fromCharCode(65 + i)}
                            </span>
                            <span className="leading-snug">
                              <MathContent variant="inline">{opt}</MathContent>
                            </span>
                          </div>
                          {isSubmitted && isCorrect && (
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                          )}
                          {isSubmitted && isSelected && !isCorrect && (
                            <XCircle className="w-4 h-4 shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <textarea
                    value={userAnswer}
                    onChange={(e) => {
                      if (!isSubmitted) setUserAnswer(e.target.value);
                    }}
                    disabled={isSubmitted}
                    placeholder="Type your answer here..."
                    className="w-full p-3.5 rounded-[11px] border border-[#D9E0EC] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628] text-xs text-[#172033] dark:text-slate-100 outline-none focus:border-[#315FE8] h-28 resize-none"
                  />
                )}

                {isSubmitted && (
                  <div
                    className={cn(
                      'mt-[13px] px-[12px] py-[11px] rounded-[10px] text-[10px] space-y-1.5',
                      lastIsCorrect === false
                        ? 'bg-[#FFF0F2] dark:bg-rose-500/15 text-[#9C414C] dark:text-rose-200'
                        : 'bg-[#E9F6F1] dark:bg-emerald-500/15 text-[#236C58] dark:text-emerald-200'
                    )}
                  >
                    <div className="font-bold">
                      {lastIsCorrect === true
                        ? 'Correct.'
                        : lastIsCorrect === false
                          ? 'Not quite.'
                          : 'Model Answer & Explanation:'}{' '}
                      <span className="font-normal">
                        <MathContent variant="inline">{currentQ.explanation}</MathContent>
                      </span>
                    </div>
                    {(!currentQ.options || currentQ.options.length === 0) && (
                      <div className="pt-1 border-t border-black/10 dark:border-white/10">
                        <b>Model Answer: </b>
                        <MathContent variant="inline">{currentQ.answer}</MathContent>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 mt-[16px] print:hidden">
                  <button
                    type="button"
                    onClick={() => setView('setup')}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#748097] hover:text-[#315FE8] dark:text-slate-400 dark:hover:text-blue-400 transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back to generator</span>
                  </button>
                  <div className="ml-auto">
                    {!isSubmitted ? (
                      <button
                        type="button"
                        onClick={handleSubmit}
                        disabled={!userAnswer.trim()}
                        className="inline-flex items-center justify-center min-h-[36px] px-[13px] py-[9px] rounded-[10px] bg-[#315FE8] hover:bg-[#2448C7] text-white text-[11px] font-bold shadow-[0_5px_13px_rgba(49,95,232,0.2)] disabled:opacity-45"
                      >
                        Check answer
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleNext}
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-[13px] py-[9px] rounded-[10px] bg-[#315FE8] hover:bg-[#2448C7] text-white text-[11px] font-bold shadow-[0_5px_13px_rgba(49,95,232,0.2)]"
                      >
                        <span>
                          {currentIndex < questions.length - 1 ? 'Next question' : 'Finish'}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      )}
    </div>
  );
}
