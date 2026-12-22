import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Flag,
  LayoutGrid,
  Plus,
  RotateCcw,
  Trophy,
  X,
  XCircle,
} from 'lucide-react';
import type { PracticeQuestionItem } from '../lib/historyUtils';
import { normalizeComparableAnswer } from '../lib/mathText';
import {
  detectMcqExplanationIssues,
  normalizeMcqBundleNumerals,
  reconcileMcqOptionAnswer,
} from '../lib/mcqIntegrity';
import { useStore } from '../store/useStore';
import { MathContent } from './MathContent';
import { PrimaryButton, SecondaryButton } from './ui/Button';
import { cn } from '../lib/utils';

type NavigatorFilter = 'all' | 'flagged' | 'missed' | 'unanswered';

interface PracticeQuizSessionProps {
  questions: PracticeQuestionItem[];
  sessionId?: string;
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

function isBrokenAnswerKeyQuestion(q: PracticeQuestionItem): boolean {
  if (!q.options || q.options.length === 0) return false;
  if (!reconcileMcqOptionAnswer(q.options, q.answer)) return true;
  if (q.options.length === 4) {
    const integrity = detectMcqExplanationIssues({
      text: q.text,
      options: q.options,
      answer: q.answer,
      explanation: q.explanation,
    });
    if (!integrity.isValid) return true;
  }
  return false;
}

function evaluateMcqCorrectness(q: PracticeQuestionItem, answer: string): boolean | null {
  if (!q.options || q.options.length === 0) return null;
  if (isBrokenAnswerKeyQuestion(q)) return null;
  if (!answer) return null;
  const selectedIndex = q.options.findIndex((opt) => opt === answer);
  if (selectedIndex >= 0) {
    return isPracticeMcqOptionMatch(answer, q.answer, selectedIndex);
  }
  // Fallback in case a saved answer had pre-normalized Bengali/ASCII numerals
  const normUser = normalizeComparableAnswer(answer);
  const matchedIdx = q.options.findIndex((opt) => normalizeComparableAnswer(opt) === normUser);
  if (matchedIdx < 0) return false;
  return isPracticeMcqOptionMatch(q.options[matchedIdx], q.answer, matchedIdx);
}

export function PracticeQuizSession({
  questions,
  sessionId,
  fallbackTopic,
  onBackToGenerator,
  onNewQuiz,
  onComplete,
  resetSignal = 0,
  variant = 'card',
}: PracticeQuizSessionProps) {
  const savePracticeProgress = useStore((s) => s.savePracticeProgress);
  const clearPracticeProgress = useStore((s) => s.clearPracticeProgress);

  const [activeQuestions, setActiveQuestions] = useState<PracticeQuestionItem[]>(() =>
    normalizeQuizQuestionsForDisplay(questions)
  );
  const [isSubsetMode, setIsSubsetMode] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answersById, setAnswersById] = useState<Record<string, string>>({});
  const [submittedIds, setSubmittedIds] = useState<string[]>([]);
  const [flaggedIds, setFlaggedIds] = useState<string[]>([]);
  const [isFinished, setIsFinished] = useState(false);
  const [isNavigatorOpen, setIsNavigatorOpen] = useState(false);
  const [navigatorFilter, setNavigatorFilter] = useState<NavigatorFilter>('all');
  const [resumedBanner, setResumedBanner] = useState<string | null>(null);

  const hydratedKeyRef = useRef<string | null>(null);
  const hydrationKey = `${sessionId ?? 'ephemeral'}::${resetSignal}::${questions.length}::${questions[0]?.id ?? ''}`;

  const resetProgress = (
    nextQuestions: PracticeQuestionItem[] = questions,
    options?: { clearSaved?: boolean; subsetMode?: boolean }
  ) => {
    const normalized = normalizeQuizQuestionsForDisplay(nextQuestions);
    setActiveQuestions(normalized);
    setIsSubsetMode(Boolean(options?.subsetMode));
    setCurrentIndex(0);
    setAnswersById({});
    setSubmittedIds([]);
    setFlaggedIds([]);
    setIsFinished(false);
    setNavigatorFilter('all');
    setResumedBanner(null);
    if (options?.clearSaved && sessionId) {
      clearPracticeProgress(sessionId);
    }
  };

  useEffect(() => {
    const normalized = normalizeQuizQuestionsForDisplay(questions);
    setActiveQuestions(normalized);
    setIsSubsetMode(false);
    setNavigatorFilter('all');

    const saved = sessionId ? useStore.getState().practiceProgress[sessionId] : undefined;
    const validIds = new Set(normalized.map((q) => q.id));

    if (saved && normalized.length > 0) {
      const restoredAnswers: Record<string, string> = {};
      for (const [id, ans] of Object.entries(saved.answers)) {
        if (validIds.has(id) && typeof ans === 'string') {
          restoredAnswers[id] = ans;
        }
      }
      const restoredSubmitted = saved.submittedIds.filter((id) => validIds.has(id));
      const restoredFlagged = saved.flaggedIds.filter((id) => validIds.has(id));
      const safeIndex = Math.min(Math.max(0, saved.currentIndex), normalized.length - 1);
      const hasProgress =
        Object.keys(restoredAnswers).length > 0 ||
        restoredSubmitted.length > 0 ||
        restoredFlagged.length > 0 ||
        safeIndex > 0 ||
        saved.isFinished;

      setAnswersById(restoredAnswers);
      setSubmittedIds(restoredSubmitted);
      setFlaggedIds(restoredFlagged);
      setCurrentIndex(safeIndex);
      setIsFinished(Boolean(saved.isFinished));

      if (hasProgress && !saved.isFinished) {
        const answeredCount = restoredSubmitted.length;
        setResumedBanner(
          answeredCount > 0
            ? `Resumed at Question ${safeIndex + 1} · ${answeredCount} answered`
            : `Resumed at Question ${safeIndex + 1}`
        );
      } else {
        setResumedBanner(null);
      }
    } else {
      setAnswersById({});
      setSubmittedIds([]);
      setFlaggedIds([]);
      setCurrentIndex(0);
      setIsFinished(false);
      setResumedBanner(null);
    }

    hydratedKeyRef.current = hydrationKey;
  }, [questions, resetSignal, sessionId, hydrationKey]);

  // Auto-save progress for full (non-subset) sessions
  useEffect(() => {
    if (!sessionId || isSubsetMode || activeQuestions.length === 0) return;
    if (hydratedKeyRef.current !== hydrationKey) return;

    const hasMeaningfulProgress =
      Object.keys(answersById).length > 0 ||
      submittedIds.length > 0 ||
      flaggedIds.length > 0 ||
      currentIndex > 0 ||
      isFinished;

    if (!hasMeaningfulProgress) return;

    savePracticeProgress(sessionId, {
      currentIndex,
      answers: answersById,
      submittedIds,
      flaggedIds,
      isFinished,
      updatedAt: new Date().toISOString(),
    });
  }, [
    sessionId,
    isSubsetMode,
    activeQuestions.length,
    hydrationKey,
    currentIndex,
    answersById,
    submittedIds,
    flaggedIds,
    isFinished,
    savePracticeProgress,
  ]);

  const submittedSet = useMemo(() => new Set(submittedIds), [submittedIds]);
  const flaggedSet = useMemo(() => new Set(flaggedIds), [flaggedIds]);

  const derivedStats = useMemo(() => {
    let score = 0;
    const missedIds: string[] = [];
    const topicStats: Record<string, { correct: number; total: number }> = {};

    for (const q of activeQuestions) {
      if (!submittedSet.has(q.id)) continue;
      const isCorrect = evaluateMcqCorrectness(q, answersById[q.id] ?? '');
      if (isCorrect === null) continue;

      const topicKey = (q.topic || fallbackTopic || 'General').trim() || 'General';
      const existing = topicStats[topicKey] ?? { correct: 0, total: 0 };
      topicStats[topicKey] = {
        correct: existing.correct + (isCorrect ? 1 : 0),
        total: existing.total + 1,
      };

      if (isCorrect) {
        score += 1;
      } else {
        missedIds.push(q.id);
      }
    }

    const unansweredCount = activeQuestions.filter((q) => !submittedSet.has(q.id)).length;
    const flaggedCount = activeQuestions.filter((q) => flaggedSet.has(q.id)).length;
    return {
      score,
      missedIds,
      topicStats,
      unansweredCount,
      flaggedCount,
    };
  }, [activeQuestions, answersById, submittedSet, flaggedSet, fallbackTopic]);

  const missedSet = useMemo(() => new Set(derivedStats.missedIds), [derivedStats.missedIds]);

  const navigatorItems = useMemo(() => {
    return activeQuestions
      .map((q, index) => ({ q, index }))
      .filter(({ q }) => {
        if (navigatorFilter === 'flagged') return flaggedSet.has(q.id);
        if (navigatorFilter === 'missed') return missedSet.has(q.id);
        if (navigatorFilter === 'unanswered') return !submittedSet.has(q.id);
        return true;
      });
  }, [activeQuestions, navigatorFilter, flaggedSet, missedSet, submittedSet]);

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

  const userAnswer = currentQ ? (answersById[currentQ.id] ?? '') : '';
  const isSubmitted = currentQ ? submittedSet.has(currentQ.id) : false;
  const isFlagged = currentQ ? flaggedSet.has(currentQ.id) : false;
  const hasBrokenAnswerKey = currentQ ? isBrokenAnswerKeyQuestion(currentQ) : false;
  const currentIsCorrect =
    currentQ && isSubmitted ? evaluateMcqCorrectness(currentQ, userAnswer) : null;

  const handleOptionSelect = (option: string) => {
    if (!currentQ || isSubmitted) return;
    setAnswersById((prev) => ({ ...prev, [currentQ.id]: option }));
  };

  const handleToggleFlag = () => {
    if (!currentQ) return;
    setFlaggedIds((prev) =>
      prev.includes(currentQ.id) ? prev.filter((id) => id !== currentQ.id) : [...prev, currentQ.id]
    );
  };

  const handleSubmit = () => {
    if (!currentQ || !userAnswer.trim() || submittedSet.has(currentQ.id)) return;
    setSubmittedIds((prev) => (prev.includes(currentQ.id) ? prev : [...prev, currentQ.id]));
  };

  const handlePrev = () => {
    if (currentIndex > 0) {
      setCurrentIndex((prev) => prev - 1);
    }
  };

  const handleNext = () => {
    if (currentIndex < activeQuestions.length - 1) {
      setCurrentIndex((prev) => prev + 1);
    } else {
      setIsFinished(true);
      onComplete?.({ score: derivedStats.score, total: activeQuestions.length });
    }
  };

  const handleJumpTo = (index: number) => {
    if (index < 0 || index >= activeQuestions.length) return;
    setCurrentIndex(index);
    setResumedBanner(null);
  };

  if (isFinished) {
    const mcqTotal = activeQuestions.filter((q) => q.options && q.options.length > 0).length;
    const pct = mcqTotal > 0 ? Math.round((derivedStats.score / mcqTotal) * 100) : 100;
    const topicEntries = Object.entries(derivedStats.topicStats);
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
            You answered {derivedStats.score} out of {mcqTotal || activeQuestions.length} questions correctly (
            {pct}%).
          </p>
          {derivedStats.flaggedCount > 0 && (
            <p>
              <strong>Flagged for review:</strong> {derivedStats.flaggedCount}{' '}
              {derivedStats.flaggedCount === 1 ? 'question' : 'questions'}
            </p>
          )}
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
          {derivedStats.missedIds.length > 0 && (
            <SecondaryButton
              leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
              onClick={() => {
                const missed = activeQuestions.filter((q) => missedSet.has(q.id));
                resetProgress(missed, { subsetMode: true });
              }}
              className="!min-h-[36px] !rounded-[10px] !text-[11px] !font-bold"
            >
              Retry missed ({derivedStats.missedIds.length})
            </SecondaryButton>
          )}
          {derivedStats.flaggedCount > 0 && (
            <SecondaryButton
              leftIcon={<Flag className="w-3.5 h-3.5" />}
              onClick={() => {
                const flagged = activeQuestions.filter((q) => flaggedSet.has(q.id));
                resetProgress(flagged, { subsetMode: true });
              }}
              className="!min-h-[36px] !rounded-[10px] !text-[11px] !font-bold"
            >
              Retry flagged ({derivedStats.flaggedCount})
            </SecondaryButton>
          )}
          <PrimaryButton
            variant="brand"
            onClick={() => resetProgress(questions, { clearSaved: true, subsetMode: false })}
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
    <div className={cardClassName}>
      {resumedBanner && (
        <div className="mb-3 px-3 py-1.5 rounded-[10px] bg-[#F1F5FF] dark:bg-blue-500/15 text-[#294DBD] dark:text-blue-200 flex items-center justify-between gap-2 text-[10px] font-semibold">
          <span>{resumedBanner}</span>
          <button
            type="button"
            onClick={() => setResumedBanner(null)}
            aria-label="Dismiss resume notice"
            className="opacity-70 hover:opacity-100 transition-opacity"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 text-[9px] font-bold uppercase text-[#8C96A8]">
        <span className="truncate pr-2 min-w-0">
          <MathContent variant="inline">
            {currentQ.topic || fallbackTopic || 'Practice'}
          </MathContent>
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="tabular-nums mr-0.5">
            Q{currentIndex + 1} / {activeQuestions.length}
          </span>
          <button
            type="button"
            onClick={handleToggleFlag}
            aria-pressed={isFlagged}
            aria-label={isFlagged ? 'Remove flag from question' : 'Flag question for review'}
            className={cn(
              'inline-flex items-center gap-1 px-2 py-1 rounded-[8px] border text-[10px] font-bold normal-case transition-colors',
              isFlagged
                ? 'bg-[#FFF8EB] dark:bg-amber-500/20 border-amber-300 dark:border-amber-500/50 text-[#9A5B13] dark:text-amber-200'
                : 'bg-[#FAFBFD] dark:bg-[#0E1628] border-[#E7EBF3] dark:border-[#24324D] text-[#6B778D] dark:text-slate-300 hover:border-[#AEBFF5]'
            )}
          >
            <Flag className={cn('w-3 h-3', isFlagged && 'fill-current')} />
            <span className="hidden sm:inline">{isFlagged ? 'Flagged' : 'Flag'}</span>
          </button>
          <button
            type="button"
            onClick={() => setIsNavigatorOpen((prev) => !prev)}
            aria-expanded={isNavigatorOpen}
            aria-label="Toggle question jump grid"
            className={cn(
              'inline-flex items-center gap-1 px-2 py-1 rounded-[8px] border text-[10px] font-bold normal-case transition-colors tabular-nums',
              isNavigatorOpen
                ? 'bg-[#F1F5FF] dark:bg-blue-500/20 border-[#8AA4F1] dark:border-blue-500/50 text-[#294DBD] dark:text-blue-200'
                : 'bg-[#FAFBFD] dark:bg-[#0E1628] border-[#E7EBF3] dark:border-[#24324D] text-[#6B778D] dark:text-slate-300 hover:border-[#AEBFF5]'
            )}
          >
            <LayoutGrid className="w-3 h-3" />
            <span>
              {submittedIds.length}/{activeQuestions.length}
            </span>
          </button>
        </div>
      </div>

      <div className="h-[5px] rounded-[9px] bg-[#EDF0F6] dark:bg-[#1E2B45] overflow-hidden mt-[12px] mb-[14px]">
        <div
          className="h-full rounded-[9px] bg-[#315FE8] transition-all duration-200"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <AnimatePresence initial={false}>
        {isNavigatorOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.16 }}
            className="overflow-hidden mb-[16px]"
          >
            <div className="rounded-[12px] border border-[#E7EBF3] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628]/70 p-2.5 space-y-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: `All (${activeQuestions.length})` },
                    { id: 'flagged', label: `Flagged (${derivedStats.flaggedCount})` },
                    { id: 'missed', label: `Missed (${derivedStats.missedIds.length})` },
                    { id: 'unanswered', label: `Unanswered (${derivedStats.unansweredCount})` },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setNavigatorFilter(chip.id)}
                    className={cn(
                      'px-2 py-1 rounded-[7px] text-[10px] font-bold transition-colors tabular-nums',
                      navigatorFilter === chip.id
                        ? 'bg-[#315FE8] text-white'
                        : 'bg-white dark:bg-[#131C31] text-[#6B778D] dark:text-slate-300 border border-[#E7EBF3] dark:border-[#24324D] hover:border-[#AEBFF5]'
                    )}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              {navigatorItems.length === 0 ? (
                <p className="text-[10px] text-[#748097] dark:text-slate-400 py-2 text-center">
                  No questions match this filter.
                </p>
              ) : (
                <div className="grid grid-cols-6 sm:grid-cols-10 gap-1.5 max-h-48 overflow-y-auto pr-0.5">
                  {navigatorItems.map(({ q, index }) => {
                    const isCurrent = index === currentIndex;
                    const qSubmitted = submittedSet.has(q.id);
                    const qFlagged = flaggedSet.has(q.id);
                    const qDraft = Boolean(answersById[q.id]?.trim());
                    const qBroken = qSubmitted && isBrokenAnswerKeyQuestion(q);
                    const qCorrect =
                      qSubmitted && !qBroken ? evaluateMcqCorrectness(q, answersById[q.id] ?? '') : null;

                    let cellClass =
                      'bg-white dark:bg-[#131C31] border-[#E7EBF3] dark:border-[#24324D] text-[#566278] dark:text-slate-300 hover:border-[#AEBFF5]';
                    if (qBroken) {
                      cellClass =
                        'bg-[#FFF8EB] dark:bg-amber-500/20 border-amber-300 dark:border-amber-500/50 text-[#9A5B13] dark:text-amber-200';
                    } else if (qCorrect === true) {
                      cellClass =
                        'bg-[#EFF8F3] dark:bg-emerald-500/20 border-[#82C5A5] dark:border-emerald-500/50 text-[#187B62] dark:text-emerald-200';
                    } else if (qCorrect === false) {
                      cellClass =
                        'bg-[#FFF2F3] dark:bg-rose-500/20 border-[#E7A1A8] dark:border-rose-500/50 text-[#B64450] dark:text-rose-200';
                    } else if (qDraft) {
                      cellClass =
                        'bg-[#F1F5FF] dark:bg-[#1D325E] border-[#8AA4F1] dark:border-blue-500/50 text-[#294DBD] dark:text-blue-200';
                    }

                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => handleJumpTo(index)}
                        aria-label={`Jump to question ${index + 1}${qFlagged ? ', flagged' : ''}`}
                        className={cn(
                          'relative h-8 rounded-[8px] border text-[10px] font-bold tabular-nums transition-all',
                          cellClass,
                          isCurrent && 'ring-2 ring-[#315FE8] ring-offset-1 dark:ring-offset-[#0E1628]'
                        )}
                      >
                        {index + 1}
                        {qFlagged && (
                          <span
                            aria-hidden="true"
                            className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-amber-500"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence mode="wait">
        <motion.div
          key={currentQ.id}
          initial={{ x: 8, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: -8, opacity: 0 }}
          transition={{ duration: 0.14 }}
        >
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
                if (!isSubmitted) {
                  setAnswersById((prev) => ({ ...prev, [currentQ.id]: e.target.value }));
                }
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
                  : currentIsCorrect === false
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
                    {currentIsCorrect === true
                      ? 'Correct.'
                      : currentIsCorrect === false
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
        </motion.div>
      </AnimatePresence>

      <div className="flex items-center justify-between gap-2 mt-[16px] print:hidden">
        <div className="flex items-center gap-3">
          {onBackToGenerator ? (
            <button
              type="button"
              onClick={onBackToGenerator}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#748097] hover:text-[#315FE8] dark:text-slate-400 dark:hover:text-blue-400 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Back</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => resetProgress(questions, { clearSaved: true, subsetMode: false })}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#748097] hover:text-[#315FE8] dark:text-slate-400 dark:hover:text-blue-400 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restart</span>
            </button>
          )}

          {activeQuestions.length > 1 && (
            <button
              type="button"
              onClick={handlePrev}
              disabled={currentIndex === 0}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#748097] hover:text-[#315FE8] dark:text-slate-400 dark:hover:text-blue-400 transition-colors disabled:opacity-35 disabled:pointer-events-none"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Prev</span>
            </button>
          )}
        </div>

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
    </div>
  );
}
