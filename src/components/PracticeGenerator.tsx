import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  CheckCircle2,
  ListChecks,
  XCircle,
  ArrowRight,
  RotateCcw,
  Trophy,
  X,
  Download,
} from 'lucide-react';
import { generateStructuredPractice, formatGeminiErrorMessage } from '../lib/gemini';
import { prepareImageDataUrl } from '../lib/imageUtils';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import html2pdf from 'html2pdf.js';
import { MathContent } from './MathContent';
import { normalizeComparableAnswer } from '../lib/mathText';
import { PageHeader } from './ui/Typography';
import { SourceWorkspace, SourceInputType } from './ui/SourceWorkspace';
import { Surface } from './ui/Surface';
import { PrimaryButton, SecondaryButton, IconButton } from './ui/Button';
import { ProgressIndicator } from './ui/ProgressIndicator';
import { StatusPill } from './ui/StatusIndicator';
import { ConfirmDialog } from './ui/Modal';
import { useStore } from '../store/useStore';
import {
  deriveHistoryTitle,
  formatStructuredQuestionsMarkdown,
} from '../lib/historyUtils';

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
  const addNote = useStore((state) => state.addNote);
  const recordStudyActivity = useStore((state) => state.recordStudyActivity);
  const [inputType, setInputType] = useState<SourceInputType>('text');
  const [text, setText] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isOnline = useOnlineStatus();

  // Practice Session State
  const [questions, setQuestions] = useState<Question[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [userAnswer, setUserAnswer] = useState<string>('');
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [score, setScore] = useState(0);
  const [missedIds, setMissedIds] = useState<string[]>([]);
  const [topicStats, setTopicStats] = useState<Record<string, { correct: number; total: number }>>({});
  const [isFinished, setIsFinished] = useState(false);
  const [confirmQuit, setConfirmQuit] = useState(false);

  const contentRef = useRef<HTMLDivElement>(null);

  const downloadPDF = () => {
    if (!contentRef.current) return;
    const element = contentRef.current;
    const opt = {
      margin: 1,
      filename: 'practice_session.pdf',
      image: { type: 'jpeg' as const, quality: 0.98 },
      html2canvas: { scale: 2 },
      jsPDF: { unit: 'in' as const, format: 'letter', orientation: 'portrait' as const },
    };
    html2pdf().set(opt).from(element).save();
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
      setErrorMessage(error instanceof Error ? error.message : 'Failed to load the selected image.');
    }
  };

  const handleGenerate = async () => {
    if (!text && !imageUrl) return;
    if (!isOnline) {
      setErrorMessage('Practice Generator requires an internet connection.');
      return;
    }

    setErrorMessage(null);
    setIsProcessing(true);
    try {
      const result = await generateStructuredPractice(text, imageUrl);
      if (result) {
        try {
          const parsed = JSON.parse(result) as StructuredData;
          const allQuestions = parsed.categories.flatMap((c) => c.questions);
          if (allQuestions.length > 0) {
            setQuestions(allQuestions);
            setCurrentIndex(0);
            setUserAnswer('');
            setIsSubmitted(false);
            setScore(0);
            setMissedIds([]);
            setTopicStats({});
            setIsFinished(false);

            const markdown = formatStructuredQuestionsMarkdown(parsed.categories);
            if (markdown) {
              const firstTopic = allQuestions[0]?.topic || '';
              addNote({
                id: `practice-${Date.now()}`,
                title: deriveHistoryTitle(text, firstTopic ? `# ${firstTopic}` : '', 'Practice Session'),
                originalText: text.trim() || 'Uploaded topic image',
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
            'The AI generated an invalid response. This often happens if you ask for too many questions at once. Try asking for fewer questions.'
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
    setIsSubmitted(true);

    const currentQ = questions[currentIndex];
    const isMcq = Boolean(currentQ.options && currentQ.options.length > 0);
    if (!isMcq) return;

    const selectedIndex = currentQ.options?.findIndex((opt) => opt === userAnswer) ?? -1;
    const isCorrect =
      selectedIndex >= 0 ? isMcqOptionMatch(userAnswer, currentQ.answer, selectedIndex) : false;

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
    } else {
      setIsFinished(true);
      recordStudyActivity(Math.max(1, questions.length));
    }
  };

  if (questions.length === 0) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 md:px-8 py-4 sm:py-8 space-y-4">
        <PageHeader
          title="Practice"
          description="Answer questions with instant feedback."
        />

        <SourceWorkspace
          inputType={inputType}
          onInputTypeChange={(next) => setInputType(next === 'image' ? 'image' : 'text')}
          textLabel="Topic"
          textValue={text}
          onTextChange={setText}
          textPlaceholder="Enter a topic or paste notes..."
          imageUrl={imageUrl}
          onImageFile={handleImageUpload}
          onClearImage={() => setImageUrl('')}
          imageContextPlaceholder="Optional focus..."
          onSubmit={handleGenerate}
          isProcessing={isProcessing}
          canSubmit={Boolean(text.trim() || imageUrl)}
          isOnline={isOnline}
          offlineNotice="Offline — connect to practice."
          submitLabel="Start"
          loadingLabel="Generating..."
          submitIcon={<ListChecks className="w-4 h-4" />}
          errorMessage={errorMessage}
          layoutIdPrefix="practice-generator"
        />
      </div>
    );
  }

  if (isFinished) {
    const mcqTotal = questions.filter((q) => q.options && q.options.length > 0).length;
    const topicEntries = Object.entries(topicStats);
    const strongTopics = topicEntries
      .filter(([, s]) => s.correct === s.total)
      .map(([topic]) => topic);
    const reviewTopics = topicEntries
      .filter(([, s]) => s.correct < s.total)
      .map(([topic]) => topic);
    const missedQuestions = questions.filter((q) => missedIds.includes(q.id));

    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10 sm:py-16 flex flex-col items-center justify-center">
        <motion.div
          initial={{ scale: 0.96, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.24 }}
          className="w-full"
        >
          <Surface variant="elevated" padding="lg" className="text-center space-y-6">
            <div className="w-16 h-16 bg-[#EFF6FF] dark:bg-blue-500/15 border border-[#DBEAFE] dark:border-blue-500/30 rounded-2xl flex items-center justify-center mx-auto">
              <Trophy className="w-8 h-8 text-[#2563EB] dark:text-blue-400" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#111827] dark:text-white">
                Complete
              </h2>
            </div>

            <div className="bg-[#F8FAFC] dark:bg-[#0E1628] border border-[#E5E7EB] dark:border-[#24324D] rounded-2xl p-6 space-y-4">
              <div>
                <div className="text-xs font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                  MCQ Score
                </div>
                <div className="font-display text-4xl sm:text-5xl font-extrabold text-[#2563EB] dark:text-blue-400 tabular-nums">
                  {score}{' '}
                  <span className="text-2xl text-[#94A3B8] dark:text-slate-500 font-semibold">
                    / {mcqTotal}
                  </span>
                </div>
              </div>

              {(strongTopics.length > 0 || reviewTopics.length > 0) && (
                <div className="pt-4 border-t border-[#E5E7EB] dark:border-[#24324D] text-left space-y-2.5 text-xs">
                  {strongTopics.length > 0 && (
                    <div>
                      <span className="font-semibold text-[#15803D] dark:text-emerald-400">
                        Strengths:{' '}
                      </span>
                      <span className="text-[#334155] dark:text-slate-300">
                        <MathContent variant="inline">{strongTopics.join(', ')}</MathContent>
                      </span>
                    </div>
                  )}
                  {reviewTopics.length > 0 && (
                    <div>
                      <span className="font-semibold text-rose-700 dark:text-rose-400">
                        Topics to Review:{' '}
                      </span>
                      <span className="text-[#334155] dark:text-slate-300">
                        <MathContent variant="inline">{reviewTopics.join(', ')}</MathContent>
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              {missedQuestions.length > 0 && (
                <SecondaryButton
                  className="w-full"
                  leftIcon={<RotateCcw className="w-4 h-4" />}
                  onClick={() => {
                    setQuestions(missedQuestions);
                    setCurrentIndex(0);
                    setUserAnswer('');
                    setIsSubmitted(false);
                    setScore(0);
                    setMissedIds([]);
                    setTopicStats({});
                    setIsFinished(false);
                  }}
                >
                  Retry Missed ({missedQuestions.length})
                </SecondaryButton>
              )}
              <PrimaryButton
                variant="brand"
                fullWidth
                leftIcon={<RotateCcw className="w-4 h-4" />}
                onClick={() => {
                  setQuestions([]);
                  setText('');
                  setImageUrl('');
                }}
              >
                New Practice
              </PrimaryButton>
            </div>
          </Surface>
        </motion.div>
      </div>
    );
  }

  const currentQ = questions[currentIndex];
  const difficultyTone =
    currentQ.difficulty === 'Easy'
      ? 'success'
      : currentQ.difficulty === 'Medium'
        ? 'warning'
        : 'danger';

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-5" ref={contentRef}>
      {/* Focused Session Header */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <IconButton
            label="Quit practice session"
            onClick={() => setConfirmQuit(true)}
            className="print:hidden"
          >
            <X className="w-5 h-5" />
          </IconButton>

          <span className="text-sm font-semibold text-[#111827] dark:text-slate-100 tabular-nums">
            {currentIndex + 1} / {questions.length}
          </span>

          <IconButton
            label="Download practice PDF"
            onClick={downloadPDF}
            className="print:hidden"
          >
            <Download className="w-5 h-5" />
          </IconButton>
        </div>

        <ProgressIndicator current={currentIndex + 1} total={questions.length} />
      </div>

      {/* Question Card */}
      <AnimatePresence mode="wait">
        <motion.div
          key={currentQ.id}
          initial={{ x: 14, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: -14, opacity: 0 }}
          transition={{ duration: 0.22 }}
          className="space-y-4"
        >
          <Surface variant="elevated" padding="lg" className="space-y-6">
            <div className="flex flex-wrap items-center gap-2.5">
              <StatusPill tone={difficultyTone}>{currentQ.difficulty}</StatusPill>
              <span className="text-xs font-medium text-[#64748B] dark:text-slate-400">
                <MathContent variant="inline">{currentQ.topic}</MathContent>
              </span>
            </div>

            <h3 className="font-display text-lg sm:text-xl font-semibold text-[#111827] dark:text-slate-100 leading-relaxed">
              <MathContent variant="inline">{currentQ.text}</MathContent>
            </h3>

            {currentQ.options && currentQ.options.length > 0 ? (
              <div className="space-y-2.5" role="radiogroup" aria-label="Answer choices">
                {currentQ.options.map((opt, i) => {
                  const isSelected = userAnswer === opt;
                  const isCorrect = isMcqOptionMatch(opt, currentQ.answer, i);

                  let optionClass =
                    'bg-white dark:bg-[#0E1628] border-[#E5E7EB] dark:border-[#24324D] text-[#111827] dark:text-slate-200 hover:bg-[#F8FAFC] dark:hover:bg-[#18233E] hover:border-[#CBD5E1] dark:hover:border-[#3B82F6]/60';
                  let letterClass = 'bg-[#F1F5F9] dark:bg-[#162038] text-[#475569] dark:text-slate-300';

                  if (isSubmitted) {
                    if (isCorrect) {
                      optionClass =
                        'bg-[#F0FDF4] dark:bg-emerald-500/15 border-[#16A34A] dark:border-emerald-500/60 text-[#14532D] dark:text-emerald-200 ring-1 ring-emerald-500/30';
                      letterClass =
                        'bg-[#DCFCE7] dark:bg-emerald-500/25 text-[#15803D] dark:text-emerald-300';
                    } else if (isSelected && !isCorrect) {
                      optionClass =
                        'bg-rose-50 dark:bg-rose-500/15 border-rose-500 dark:border-rose-500/60 text-rose-900 dark:text-rose-200 ring-1 ring-rose-500/30';
                      letterClass = 'bg-rose-100 dark:bg-rose-500/25 text-rose-800 dark:text-rose-300';
                    } else {
                      optionClass =
                        'bg-[#F8FAFC] dark:bg-[#0B1120] border-[#E5E7EB] dark:border-[#1E2B45] text-[#94A3B8] dark:text-slate-500 opacity-75';
                    }
                  } else if (isSelected) {
                    optionClass =
                      'bg-[#EFF6FF] dark:bg-[#1D325E] border-[#2563EB] dark:border-[#3B82F6] text-[#1E3A8A] dark:text-blue-200 ring-1 ring-[#3B82F6]/30';
                    letterClass = 'bg-[#DBEAFE] dark:bg-blue-500/30 text-[#1D4ED8] dark:text-blue-200';
                  }

                  return (
                    <motion.button
                      key={i}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() => handleOptionSelect(opt)}
                      disabled={isSubmitted}
                      whileTap={isSubmitted ? undefined : { scale: 0.99 }}
                      className={`w-full text-left px-4 py-3.5 min-h-[52px] rounded-2xl border transition-all duration-150 flex items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40 ${optionClass}`}
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <span
                          className={`flex items-center justify-center w-8 h-8 rounded-lg text-xs font-bold shrink-0 ${letterClass}`}
                        >
                          {String.fromCharCode(65 + i)}
                        </span>
                        <span className="text-sm sm:text-[15px] font-medium leading-snug">
                          <MathContent variant="inline">{opt}</MathContent>
                        </span>
                      </div>

                      {isSubmitted && isCorrect && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D] dark:text-emerald-400 shrink-0">
                          <CheckCircle2 className="w-5 h-5 text-[#16A34A] dark:text-emerald-400" />
                          <span className="hidden sm:inline">Correct</span>
                        </span>
                      )}
                      {isSubmitted && isSelected && !isCorrect && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-400 shrink-0">
                          <XCircle className="w-5 h-5 text-rose-600 dark:text-rose-400" />
                          <span className="hidden sm:inline">Incorrect</span>
                        </span>
                      )}
                    </motion.button>
                  );
                })}
              </div>
            ) : (
              <div>
                <label htmlFor="practice-subjective-answer" className="sr-only">
                  Your answer
                </label>
                <textarea
                  id="practice-subjective-answer"
                  value={userAnswer}
                  onChange={(e) => {
                    if (!isSubmitted) setUserAnswer(e.target.value);
                  }}
                  disabled={isSubmitted}
                  placeholder="Type your answer here..."
                  className="w-full p-4 bg-[#F8FAFC] dark:bg-[#0E1628] border border-[#E5E7EB] dark:border-[#24324D] rounded-2xl text-[15px] text-[#111827] dark:text-slate-100 placeholder:text-[#94A3B8] dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-[#131C31] focus:outline-none focus:border-[#2563EB] dark:focus:border-[#3B82F6] focus:ring-2 focus:ring-[#3B82F6]/20 transition-all disabled:opacity-75 resize-none h-32"
                />
              </div>
            )}
          </Surface>

          <AnimatePresence>
            {isSubmitted && (
              <motion.div
                initial={{ height: 0, opacity: 0, y: 10 }}
                animate={{ height: 'auto', opacity: 1, y: 0 }}
                transition={{ duration: 0.22 }}
                className="overflow-hidden"
              >
                <Surface variant="tinted" padding="lg" className="space-y-4">
                  <div>
                    <h4 className="text-xs font-bold text-[#1D4ED8] dark:text-blue-400 uppercase tracking-[0.06em] mb-2">
                      Explanation
                    </h4>
                    <div className="prose prose-blue dark:prose-invert prose-sm sm:prose-base max-w-none text-[#1E293B] dark:text-slate-200">
                      <MathContent>{currentQ.explanation}</MathContent>
                    </div>
                  </div>

                  {(!currentQ.options || currentQ.options.length === 0) && (
                    <div className="pt-4 border-t border-[#BFDBFE] dark:border-[#2E4878]">
                      <h4 className="text-xs font-bold text-[#475569] dark:text-slate-300 uppercase tracking-[0.06em] mb-2">
                        Model Answer
                      </h4>
                      <div className="prose dark:prose-invert prose-sm max-w-none text-[#1E293B] dark:text-slate-200">
                        <MathContent>{currentQ.answer}</MathContent>
                      </div>
                    </div>
                  )}
                </Surface>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="pt-2 flex justify-end print:hidden">
            {!isSubmitted ? (
              <PrimaryButton
                onClick={handleSubmit}
                disabled={!userAnswer.trim()}
                className="w-full sm:w-auto sm:min-w-[180px]"
              >
                Submit Answer
              </PrimaryButton>
            ) : (
              <PrimaryButton
                variant="brand"
                onClick={handleNext}
                rightIcon={<ArrowRight className="w-4 h-4" />}
                className="w-full sm:w-auto sm:min-w-[180px]"
              >
                {currentIndex < questions.length - 1 ? 'Next Question' : 'Finish Practice'}
              </PrimaryButton>
            )}
          </div>
        </motion.div>
      </AnimatePresence>

      <ConfirmDialog
        isOpen={confirmQuit}
        onClose={() => setConfirmQuit(false)}
        onConfirm={() => setQuestions([])}
        title="Quit practice session?"
        description="Your current question progress and score in this session will be discarded."
        confirmLabel="Quit Session"
        tone="danger"
      />
    </div>
  );
}
