import React, { useMemo } from 'react';
import { motion } from 'motion/react';
import {
  Calculator,
  ClipboardList,
  GraduationCap,
  HelpCircle,
  NotebookPen,
  Sparkles,
} from 'lucide-react';
import {
  getEffectiveStudyActivity,
  useStore,
  type FlashcardSet,
  type Note,
  type QuizSet,
} from '../store/useStore';
import {
  formatHistoryTimestamp,
  HISTORY_ORIGIN_META,
  inferHistoryOrigin,
} from '../lib/historyUtils';
import { Surface } from './ui/Surface';
import { cn } from '../lib/utils';

export type AppTab =
  | 'home'
  | 'new'
  | 'notes'
  | 'note-view'
  | 'study'
  | 'flashcards'
  | 'questions'
  | 'practice'
  | 'exam'
  | 'revision'
  | 'homework'
  | 'notemaker';

interface StudyHubProps {
  onNavigate: (tab: AppTab) => void;
  onOpenNote: (noteId: string) => void;
  onResumeChat: (noteId: string) => void;
}

type JumpBackItem =
  | {
      kind: 'note';
      id: string;
      title: string;
      sortTime: number;
      note: Note;
    }
  | {
      kind: 'flashcards';
      id: string;
      title: string;
      sortTime: number;
      set: FlashcardSet;
    }
  | {
      kind: 'quiz';
      id: string;
      title: string;
      sortTime: number;
      quiz: QuizSet;
    };

export function StudyHub({ onNavigate, onOpenNote, onResumeChat }: StudyHubProps) {
  const {
    notes,
    flashcardSets,
    quizSets,
    studyActivity,
    setActiveFlashcardSetId,
    setActiveQuizSetId,
  } = useStore();

  const activity = getEffectiveStudyActivity(studyActivity);
  const progressRatio = Math.min(
    1,
    activity.dailyGoalTarget > 0 ? activity.todayCount / activity.dailyGoalTarget : 0
  );
  const goalMet = activity.todayCount >= activity.dailyGoalTarget;

  const ringRadius = 46;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - progressRatio);

  const jumpBackItems = useMemo<JumpBackItem[]>(() => {
    const items: JumpBackItem[] = [];

    for (const note of notes) {
      const ts = Date.parse(note.date);
      items.push({
        kind: 'note',
        id: `note-${note.id}`,
        title: note.title,
        sortTime: Number.isFinite(ts) ? ts : 0,
        note,
      });
    }

    for (const set of flashcardSets) {
      const ts = Date.parse(set.updatedAt || '');
      const fallbackNum = Number(set.id);
      items.push({
        kind: 'flashcards',
        id: `fc-${set.id}`,
        title: set.title,
        sortTime: Number.isFinite(ts)
          ? ts
          : Number.isFinite(fallbackNum) && fallbackNum > 1_000_000_000_000
          ? fallbackNum
          : 0,
        set,
      });
    }

    for (const quiz of quizSets) {
      const ts = Date.parse(quiz.updatedAt || '');
      const fallbackNum = Number(quiz.id);
      items.push({
        kind: 'quiz',
        id: `quiz-${quiz.id}`,
        title: quiz.title,
        sortTime: Number.isFinite(ts)
          ? ts
          : Number.isFinite(fallbackNum) && fallbackNum > 1_000_000_000_000
          ? fallbackNum
          : 0,
        quiz,
      });
    }

    return items.sort((a, b) => b.sortTime - a.sortTime).slice(0, 8);
  }, [notes, flashcardSets, quizSets]);

  // Exact 2x2 Study Modes grid matching Mockup 3 (other tools remain under the + Create sheet)
  const studyModes: Array<{
    tab: AppTab;
    label: string;
    icon: React.ReactNode;
  }> = [
    {
      tab: 'homework',
      label: 'Homework Solver',
      icon: <Calculator className="w-4 h-4" />,
    },
    {
      tab: 'questions',
      label: 'Question Bank',
      icon: <HelpCircle className="w-4 h-4" />,
    },
    {
      tab: 'notemaker',
      label: 'Quick Notes',
      icon: <NotebookPen className="w-4 h-4" />,
    },
    {
      tab: 'exam',
      label: 'Exam Quiz',
      icon: <GraduationCap className="w-4 h-4" />,
    },
  ];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 md:px-8 py-2.5 sm:py-6 space-y-5 sm:space-y-6">
      {/* Daily Mastery Goal Hero Card — matching Mockup 3 */}
      <Surface
        variant="elevated"
        padding="none"
        className="p-4 sm:p-6 bg-gradient-to-br from-white via-[#F8FAFF] to-[#EFF6FF]/60 dark:from-[#121B30] dark:via-[#141F38] dark:to-[#182545]"
      >
        <h1 className="font-display text-lg sm:text-xl font-bold text-[#111827] dark:text-white tracking-tight mb-3.5">
          Daily Mastery Goal
        </h1>

        <div className="grid grid-cols-2 items-center gap-3 sm:gap-6">
          {/* Circular Goal Ring */}
          <div className="flex justify-center">
            <div className="relative w-[118px] h-[118px] sm:w-[132px] sm:h-[132px] flex items-center justify-center">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 116 116" aria-hidden="true">
                <circle
                  cx="58"
                  cy="58"
                  r={ringRadius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="10"
                  className="text-[#E2E8F0] dark:text-[#233252]"
                />
                <circle
                  cx="58"
                  cy="58"
                  r={ringRadius}
                  fill="none"
                  stroke={goalMet ? '#10B981' : '#2F7CF6'}
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  className="transition-[stroke-dashoffset] duration-500 ease-out"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3">
                <span className="font-display text-xl sm:text-2xl font-bold text-[#111827] dark:text-white tabular-nums leading-none">
                  {activity.todayCount}{' '}
                  <span className="text-[#64748B] dark:text-slate-400 font-semibold text-sm sm:text-base">
                    / {activity.dailyGoalTarget}
                  </span>
                </span>
                <span className="text-[11px] font-medium text-[#64748B] dark:text-slate-300 leading-tight mt-1">
                  actions
                </span>
                <span className="text-[11px] font-medium text-[#64748B] dark:text-slate-300 leading-tight">
                  today
                </span>
              </div>
            </div>
          </div>

          {/* Floating Streak Readout matching Mockup 3 */}
          <div className="flex flex-col items-center justify-center text-center py-2">
            <span className="text-xs sm:text-sm font-medium text-[#64748B] dark:text-slate-300">
              Study Streak
            </span>
            <span className="font-display text-3xl sm:text-4xl font-extrabold text-[#111827] dark:text-white tabular-nums leading-tight my-1">
              {activity.streakDays}
            </span>
            <span className="text-xs sm:text-sm text-[#64748B] dark:text-slate-300">
              {activity.streakDays === 1 ? 'day active' : 'days active'}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('study')}
          className="mt-4 w-full min-h-[46px] rounded-xl bg-[#2563EB] dark:bg-[#2F7CF6] hover:bg-[#1D4ED8] dark:hover:bg-[#2563EB] text-white font-display font-semibold text-[15px] shadow-[0_6px_18px_rgba(47,124,246,0.28)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/50"
        >
          Continue Studying
        </button>
      </Surface>

      {/* Jump Back In */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-bold text-[#111827] dark:text-white tracking-tight">
          Jump Back In
        </h2>

        {jumpBackItems.length === 0 ? (
          <Surface variant="elevated" padding="sm">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-display text-sm font-semibold text-[#111827] dark:text-slate-100">
                  No recent topics yet
                </p>
                <p className="text-xs text-[#64748B] dark:text-slate-400 truncate mt-0.5">
                  Start a chat, summary, or deck to jump back in here.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('new')}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#EFF6FF] dark:bg-[#1D325E] text-[#2563EB] dark:text-blue-300 text-xs font-semibold hover:bg-[#DBEAFE] dark:hover:bg-[#253F78] transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Summarize</span>
              </button>
            </div>
          </Surface>
        ) : (
          <div className="hide-scrollbar flex gap-2.5 overflow-x-auto pb-1 snap-x snap-mandatory sm:grid sm:grid-cols-2 lg:grid-cols-3 sm:overflow-visible">
            {jumpBackItems.map((item) => {
              if (item.kind === 'note') {
                const origin = inferHistoryOrigin(item.note);
                const meta = HISTORY_ORIGIN_META[origin];
                const timestamp = formatHistoryTimestamp(item.note.date);
                const swatchClass =
                  origin === 'chat'
                    ? 'bg-[#2F7CF6]'
                    : origin === 'summary'
                    ? 'bg-[#14B87A]'
                    : origin === 'questions'
                    ? 'bg-[#FA8B28]'
                    : 'bg-indigo-400';

                return (
                  <motion.button
                    key={item.id}
                    type="button"
                    whileTap={{ scale: 0.985 }}
                    onClick={() => {
                      if (origin === 'chat') {
                        onResumeChat(item.note.id);
                      } else {
                        onOpenNote(item.note.id);
                      }
                    }}
                    className="snap-start shrink-0 w-[39vw] min-w-[144px] sm:w-auto text-left p-3.5 rounded-2xl bg-white dark:bg-[#131C31] border border-[#E5E7EB] dark:border-[#24324D] hover:border-[#BFDBFE] dark:hover:border-[#3B82F6]/60 transition-colors flex flex-col justify-between gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40"
                  >
                    <div className="space-y-1">
                      <h3 className="font-display text-[15px] font-bold text-[#111827] dark:text-white line-clamp-2 leading-snug">
                        {item.title}
                      </h3>
                      <p className="text-xs text-[#64748B] dark:text-slate-300">
                        · {meta.label}
                      </p>
                    </div>
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-[#475569] dark:text-slate-300">
                        <span className={cn('w-3 h-3 rounded-[4px] shrink-0', swatchClass)} />
                        <span className="truncate">{meta.label}</span>
                      </div>
                      <p className="text-[11px] text-[#64748B] dark:text-slate-400 tabular-nums truncate">
                        {item.note.originDetail || 'Saved'} · {timestamp}
                      </p>
                    </div>
                  </motion.button>
                );
              }

              if (item.kind === 'flashcards') {
                const total = item.set.cards.length;
                const mastered = item.set.cards.filter((c) => c.mastery === 'mastered').length;

                return (
                  <motion.button
                    key={item.id}
                    type="button"
                    whileTap={{ scale: 0.985 }}
                    onClick={() => {
                      setActiveFlashcardSetId(item.set.id);
                      onNavigate('flashcards');
                    }}
                    className="snap-start shrink-0 w-[39vw] min-w-[144px] sm:w-auto text-left p-3.5 rounded-2xl bg-white dark:bg-[#131C31] border border-[#E5E7EB] dark:border-[#24324D] hover:border-[#BFDBFE] dark:hover:border-[#3B82F6]/60 transition-colors flex flex-col justify-between gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40"
                  >
                    <div className="space-y-1">
                      <h3 className="font-display text-[15px] font-bold text-[#111827] dark:text-white line-clamp-2 leading-snug">
                        {item.title}
                      </h3>
                      <p className="text-xs text-[#64748B] dark:text-slate-300 tabular-nums">
                        · {total} Card{total === 1 ? '' : 's'}
                      </p>
                    </div>
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-[#475569] dark:text-slate-300">
                        <span className="w-3 h-3 rounded-[4px] shrink-0 bg-[#14B87A]" />
                        <span className="truncate">Flashcards</span>
                      </div>
                      <p className="text-[11px] text-[#64748B] dark:text-slate-400 tabular-nums truncate">
                        {mastered}/{total} Mastered
                      </p>
                    </div>
                  </motion.button>
                );
              }

              return (
                <motion.button
                  key={item.id}
                  type="button"
                  whileTap={{ scale: 0.985 }}
                  onClick={() => {
                    setActiveQuizSetId(item.quiz.id);
                    onNavigate('exam');
                  }}
                  className="snap-start shrink-0 w-[39vw] min-w-[144px] sm:w-auto text-left p-3.5 rounded-2xl bg-white dark:bg-[#131C31] border border-[#E5E7EB] dark:border-[#24324D] hover:border-[#BFDBFE] dark:hover:border-[#3B82F6]/60 transition-colors flex flex-col justify-between gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40"
                >
                  <div className="space-y-1">
                    <h3 className="font-display text-[15px] font-bold text-[#111827] dark:text-white line-clamp-2 leading-snug">
                      {item.title}
                    </h3>
                    <p className="text-xs text-[#64748B] dark:text-slate-300 tabular-nums">
                      · {item.quiz.questions.length} Qs
                    </p>
                  </div>
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[#475569] dark:text-slate-300">
                      <ClipboardList className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                      <span className="truncate">Exam Quiz</span>
                    </div>
                    <p className="text-[11px] text-[#64748B] dark:text-slate-400 truncate">
                      Practice quiz
                    </p>
                  </div>
                </motion.button>
              );
            })}
          </div>
        )}
      </section>

      {/* Study Modes — exact 2x2 grid matching Mockup 3 */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-bold text-[#111827] dark:text-white tracking-tight">
          Study Modes
        </h2>
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
          {studyModes.map((mode) => (
            <motion.button
              key={mode.tab}
              type="button"
              whileTap={{ scale: 0.98 }}
              onClick={() => onNavigate(mode.tab)}
              className="flex items-center gap-2.5 p-3 sm:p-3.5 min-h-[54px] rounded-2xl bg-white dark:bg-[#131C31] border border-[#E5E7EB] dark:border-[#24324D] hover:border-[#BFDBFE] dark:hover:border-[#3B82F6]/60 hover:bg-[#F8FAFC] dark:hover:bg-[#18233E] transition-colors text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40"
            >
              <span className="w-8 h-8 rounded-lg bg-[#F1F5F9] dark:bg-[#1B2742] border border-[#E2E8F0] dark:border-[#293A5E] text-[#475569] dark:text-slate-300 flex items-center justify-center shrink-0">
                {mode.icon}
              </span>
              <span className="font-display text-[13px] sm:text-sm font-semibold text-[#111827] dark:text-slate-100 leading-tight line-clamp-2">
                {mode.label}
              </span>
            </motion.button>
          ))}
        </div>
      </section>
    </div>
  );
}
