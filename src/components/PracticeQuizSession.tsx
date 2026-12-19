import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Plus,
  RotateCcw,
  Trophy,
  XCircle,
} from 'lucide-react';
import type { PracticeQuestionItem } from '../lib/historyUtils';
import { normalizeComparableAnswer } from '../lib/mathText';
import {
  detectMcqExplanationIssues,
  normalizeMcqBundleNumerals,
  reconcileMcqOptionAnswer,
} from '../lib/mcqIntegrity';
import { MathContent } from './MathContent';
import { PrimaryButton, SecondaryButton } from './ui/Button';
import { cn } from '../lib/utils';

interface PracticeQuizSessionProps {
  questions: PracticeQuestionItem[];
  fallbackTopic?: string;
  onBackToGenerator?: () => void;
  onNewQuiz?: () => void;
  onComplete?: (stats: { score: number; total: number }) => void;
  resetSignal?: number;
  variant?: 'card' | 'embedded';
}

export function isPracticeMcqOptionMatch(option: string, answer: string, index: number): boolean {
  if (!answer) return false;
  if (option === answer || `${String.fromCharCode(65 + index)}. ${option}` === answer) {
    return true;
  }
  const normOption = normalizeComparableAnswer(option);
  const normAnswer = normalizeComparableAnswer(answer);
  if (normOption && normAnswer && normOption === normAnswer) {
    return true;
  }
  const letterMatch = answer.trim().match(/^(?:option\s+)?\(?([A-Da-d])\)?(?:[.)])?$/i);
  if (letterMatch && letterMatch[1].toUpperCase() === String.fromCharCode(65 + index)) {
    return true;
  }
  return false;
}

function normalizeQuizQuestionsForDisplay(items: PracticeQuestionItem[]): PracticeQuestionItem[] {
  return items.map((q) =>
    q.options && q.options.length > 0 ? normalizeMcqBundleNumerals(q) : q
  );
}

export function PracticeQuizSession({
  questions,
  fallbackTopic,
  onBackToGenerator,
  onNewQuiz,
  onComplete,
  resetSignal = 0,
  variant = 'card',
}: PracticeQuizSessionProps) {
  const [activeQuestions, setActiveQuestions] = useState<PracticeQuestionItem[]>(() =>
    normalizeQuizQuestionsForDisplay(questions)
  );
  const [currentIndex, setCurrentIndex] = useState(0);
  const [userAnswer, setUserAnswer] = useState('');
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [score, setScore] = useState(0);
  const [missedIds, setMissedIds] = useState<string[]>([]);
  const [topicStats, setTopicStats] = useState<Record<string, { correct: number; total: number }>>(
    {}
  );
  const [isFinished, setIsFinished] = useState(false);
  const [lastIsCorrect, setLastIsCorrect] = useState<boolean | null>(null);

  const resetProgress = (nextQuestions: PracticeQuestionItem[] = questions) => {
    setActiveQuestions(normalizeQuizQuestionsForDisplay(nextQuestions));
    setCurrentIndex(0);
    setUserAnswer('');
    setIsSubmitted(false);
    setLastIsCorrect(null);
    setScore(0);
    setMissedIds([]);
    setTopicStats({});
    setIsFinished(false);
  };

  useEffect(() => {
    resetProgress(questions);
  }, [questions, resetSignal]);

  const currentQ = activeQuestions[currentIndex];
  if (!currentQ && !isFinished) {
    return null;
  }

  const progressPct =
    activeQuestions.length > 0
      ? Math.round(((currentIndex + 1) / activeQuestions.length) * 100)
      : 0;

  const cardClassName =
    variant === 'embedded'
      ? 'bg-white dark:bg-[#0E1628]/40 border border-[#E7EBF3] dark:border-[#24324D] rounded-[16px] p-[14px] sm:p-[20px]'
      : 'bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[14px] sm:p-[20px] shadow-[0_4px_18px_rgba(25,41,74,0.045)]';

  const handleOptionSelect = (option: string) => {
    if (isSubmitted) return;
    setUserAnswer(option);
  };

  const currentQIntegrity =
    currentQ && currentQ.options && currentQ.options.length === 4
      ? detectMcqExplanationIssues({
          text: currentQ.text,
          options: currentQ.options,
          answer: currentQ.answer,
          explanation: currentQ.explanation,
        })
      : null;

  const hasBrokenAnswerKey = Boolean(
    currentQ &&
      currentQ.options &&
      currentQ.options.length > 0 &&
      (!reconcileMcqOptionAnswer(currentQ.options, currentQ.answer) ||
        (currentQIntegrity && !currentQIntegrity.isValid))
  );

  const handleSubmit = () => {
    if (!userAnswer.trim() || !currentQ) return;

    setIsSubmitted(true);

    const isMcq = Boolean(currentQ.options && currentQ.options.length > 0);
    if (!isMcq || hasBrokenAnswerKey) {
      setLastIsCorrect(null);
      return;
    }

    const selectedIndex = currentQ.options?.findIndex((opt) => opt === userAnswer) ?? -1;
    const isCorrect =
      selectedIndex >= 0
        ? isPracticeMcqOptionMatch(userAnswer, currentQ.answer, selectedIndex)
        : false;

    setLastIsCorrect(isCorrect);

    const topicKey = (currentQ.topic || fallbackTopic || 'General').trim() || 'General';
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
    if (currentIndex < activeQuestions.length - 1) {
      setCurrentIndex((prev) => prev + 1);
      setUserAnswer('');
      setIsSubmitted(false);
      setLastIsCorrect(null);
    } else {
      setIsFinished(true);
      onComplete?.({ score, total: activeQuestions.length });
    }
  };

  if (isFinished) {
    const mcqTotal = activeQuestions.filter((q) => q.options && q.options.length > 0).length;
    const pct = mcqTotal > 0 ? Math.round((score / mcqTotal) * 100) : 100;
    const topicEntries = Object.entries(topicStats);
    const strongTopics = topicEntries
      .filter(([, s]) => s.correct === s.total)
      .map(([t]) => t);
    const reviewTopics = topicEntries
      .filter(([, s]) => s.correct < s.total)
      .map(([t]) => t);

    return (
      <motion.div
        initial={{ scale: 0.98, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.2 }}
        className={cn(cardClassName, 'space-y-4')}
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

        <div className="rounded-[12px] bg-[#E9F6F1] dark:bg-emerald-500/15 p-[14px] text-[#236C58] dark:text-emerald-200 space-y-1.5 text-[11px]">
          <p className="font-bold">
            You answered {score} out of {mcqTotal || activeQuestions.length} questions correctly (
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

        <div className="flex flex-wrap gap-2">
          {missedIds.length > 0 && (
            <SecondaryButton
              leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
              onClick={() => {
                const missed = activeQuestions.filter((q) => missedIds.includes(q.id));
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
          {onNewQuiz && (
            <SecondaryButton
              leftIcon={<Plus className="w-3.5 h-3.5" />}
              onClick={onNewQuiz}
              className="!min-h-[36px] !rounded-[10px] !text-[11px] !font-bold"
            >
              New quiz
            </SecondaryButton>
          )}
        </div>
      </motion.div>
    );
  }

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={currentQ.id}
        initial={{ x: 8, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        exit={{ x: -8, opacity: 0 }}
        transition={{ duration: 0.16 }}
        className={cardClassName}
      >
        <div className="flex items-center justify-between text-[9px] font-bold uppercase text-[#8C96A8]">
          <span className="truncate pr-2">
            <MathContent variant="inline">
              {currentQ.topic || fallbackTopic || 'Practice'}
            </MathContent>
          </span>
          <span className="shrink-0 tabular-nums">
            QUESTION {currentIndex + 1} OF {activeQuestions.length}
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
              const isCorrect = isPracticeMcqOptionMatch(opt, currentQ.answer, i);

              let optStyle =
                'bg-white dark:bg-[#0E1628] border-[#E7EBF3] dark:border-[#24324D] text-[#566278] dark:text-slate-200 hover:border-[#AEBFF5]';
              let letterStyle =
                'bg-[#F2F4F8] dark:bg-[#162038] text-[#8390A4] dark:text-slate-300';

              if (isSubmitted && !hasBrokenAnswerKey) {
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
                  {isSubmitted && !hasBrokenAnswerKey && isCorrect && (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  )}
                  {isSubmitted && !hasBrokenAnswerKey && isSelected && !isCorrect && (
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
              hasBrokenAnswerKey
                ? 'bg-[#FFF8EB] dark:bg-amber-500/15 text-[#9A5B13] dark:text-amber-200'
                : lastIsCorrect === false
                  ? 'bg-[#FFF0F2] dark:bg-rose-500/15 text-[#9C414C] dark:text-rose-200'
                  : 'bg-[#E9F6F1] dark:bg-emerald-500/15 text-[#236C58] dark:text-emerald-200'
            )}
          >
            {hasBrokenAnswerKey ? (
              <div className="space-y-1">
                <div className="font-bold">
                  Answer key review needed.{' '}
                  <span className="font-normal">
                    This saved question has an inconsistent or missing-option answer key, so it was not scored. Regenerate this set for a verified answer.
                  </span>
                </div>
                {currentQ.explanation && (
                  <div className="font-normal opacity-90 pt-1 border-t border-black/10 dark:border-white/10">
                    <MathContent variant="inline">{currentQ.explanation}</MathContent>
                  </div>
                )}
              </div>
            ) : (
              <>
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
              </>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 mt-[16px] print:hidden">
          {onBackToGenerator ? (
            <button
              type="button"
              onClick={onBackToGenerator}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#748097] hover:text-[#315FE8] dark:text-slate-400 dark:hover:text-blue-400 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to generator</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => resetProgress(questions)}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#748097] hover:text-[#315FE8] dark:text-slate-400 dark:hover:text-blue-400 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restart</span>
            </button>
          )}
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
                  {currentIndex < activeQuestions.length - 1 ? 'Next question' : 'Finish'}
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
