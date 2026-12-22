import React, { useMemo } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  Calculator,
  CalendarCheck,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  FileText,
  HelpCircle,
  Plus,
  TrendingUp,
} from 'lucide-react';
import {
  getEffectiveStudyActivity,
  getLocalDateKey,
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
import { PageHeader } from './ui/Typography';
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

const SUBJECT_TRACKERS = [
  {
    key: 'math',
    abbr: 'M',
    name: 'Mathematics',
    keywords: ['math', 'algebra', 'trigonometry', 'geometry', 'quadratic', 'calculus'],
    fallbackHint: 'Algebra · Geometry & Trigonometry',
    iconClass: 'bg-[#EDF1FF] dark:bg-blue-500/15 text-[#4863D3] dark:text-blue-300',
    barClass: 'bg-[#315FE8]',
  },
  {
    key: 'ps',
    abbr: 'PS',
    name: 'Physical Science',
    keywords: ['physics', 'chemistry', 'physical', 'light', 'electricity', 'ohm', 'gas', 'acid'],
    fallbackHint: 'Light · Current Electricity & Chemistry',
    iconClass: 'bg-[#E8F5F6] dark:bg-teal-500/15 text-[#267F87] dark:text-teal-300',
    barClass: 'bg-[#278889]',
  },
  {
    key: 'ls',
    abbr: 'LS',
    name: 'Life Science',
    keywords: ['biology', 'life', 'neuron', 'cell', 'genetics', 'evolution', 'coordination', 'plant'],
    fallbackHint: 'Control & Coordination',
    iconClass: 'bg-[#EFF7ED] dark:bg-emerald-500/15 text-[#4C8751] dark:text-emerald-300',
    barClass: 'bg-[#4D955D]',
  },
  {
    key: 'hist',
    abbr: 'H',
    name: 'History',
    keywords: ['history', 'geography', 'india', 'swadeshi', 'river', 'climate', 'bengal', 'freedom'],
    fallbackHint: 'Modern India · National Movement',
    iconClass: 'bg-[#FFF1E5] dark:bg-amber-500/15 text-[#B87529] dark:text-amber-300',
    barClass: 'bg-[#C27A25]',
  },
];

function getTimeGreeting(date = new Date()): string {
  const hr = date.getHours();
  if (hr < 12) return 'Good morning.';
  if (hr < 17) return 'Good afternoon.';
  return 'Good evening.';
}

export function StudyHub({ onNavigate, onOpenNote, onResumeChat }: StudyHubProps) {
  const {
    notes,
    flashcardSets,
    quizSets,
    practiceProgress,
    examDrafts,
    studyActivity,
    setActiveFlashcardSetId,
    setActiveQuizSetId,
  } = useStore();

  const activity = getEffectiveStudyActivity(studyActivity);
  const progressRatio = Math.min(
    1,
    activity.dailyGoalTarget > 0 ? activity.todayCount / activity.dailyGoalTarget : 0
  );
  const progressPercent = Math.round(progressRatio * 100);
  const remainingActions = Math.max(0, activity.dailyGoalTarget - activity.todayCount);

  const ringRadius = 31;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - progressRatio);

  const todayFormatted = useMemo(() => {
    const now = new Date();
    const weekday = now.toLocaleDateString('en-US', { weekday: 'long' });
    const rest = now.toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
    return `${weekday} · ${rest}`;
  }, []);

  const { totalCards, masteredCards, masteryPct } = useMemo(() => {
    let total = 0;
    let mastered = 0;
    for (const set of flashcardSets) {
      for (const card of set.cards) {
        total += 1;
        if (card.mastery === 'mastered') mastered += 1;
      }
    }
    return {
      totalCards: total,
      masteredCards: mastered,
      masteryPct: total > 0 ? Math.round((mastered / total) * 100) : 0,
    };
  }, [flashcardSets]);

  const notesTodayCount = useMemo(() => {
    const todayKey = getLocalDateKey();
    return notes.filter((n) => n.date.startsWith(todayKey)).length;
  }, [notes]);

  const jumpBackItems = useMemo<JumpBackItem[]>(() => {
    const items: JumpBackItem[] = [];

    for (const note of notes) {
      const noteTs = Date.parse(note.date);
      const progress = practiceProgress[note.id];
      const progressTs =
        progress && !progress.isFinished && progress.submittedIds.length > 0
          ? Date.parse(progress.updatedAt)
          : NaN;
      const sortTime = Math.max(
        Number.isFinite(noteTs) ? noteTs : 0,
        Number.isFinite(progressTs) ? progressTs : 0
      );
      items.push({
        kind: 'note',
        id: `note-${note.id}`,
        title: note.title,
        sortTime,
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
      const draft = examDrafts[quiz.id];
      const draftTs = draft ? Date.parse(draft.updatedAt) : NaN;
      const fallbackNum = Number(quiz.id);
      const baseTs = Number.isFinite(ts)
        ? ts
        : Number.isFinite(fallbackNum) && fallbackNum > 1_000_000_000_000
          ? fallbackNum
          : 0;
      items.push({
        kind: 'quiz',
        id: `quiz-${quiz.id}`,
        title: quiz.title,
        sortTime: Math.max(baseTs, Number.isFinite(draftTs) ? draftTs : 0),
        quiz,
      });
    }

    return items.sort((a, b) => b.sortTime - a.sortTime);
  }, [notes, flashcardSets, quizSets, practiceProgress, examDrafts]);

  const subjectProgressRows = useMemo(() => {
    return SUBJECT_TRACKERS.map((subj) => {
      const matchingNotes = notes.filter((n) => {
        const hay = `${n.title} ${n.folder} ${n.originDetail || ''}`.toLowerCase();
        return subj.keywords.some((kw) => hay.includes(kw));
      });
      const matchingDecks = flashcardSets.filter((s) =>
        subj.keywords.some((kw) => s.title.toLowerCase().includes(kw))
      );
      const count = matchingNotes.length + matchingDecks.length;
      const pct = count === 0 ? 0 : Math.min(100, count * 20);
      return {
        ...subj,
        count,
        pct,
        latestTitle: matchingNotes[0]?.title || matchingDecks[0]?.title || null,
      };
    });
  }, [notes, flashcardSets]);

  const latestTopic = jumpBackItems[0]?.title;

  const quickTools: Array<{
    tab: AppTab;
    label: string;
    subtitle: string;
    icon: React.ReactNode;
  }> = [
    {
      tab: 'new',
      label: 'Summarise',
      subtitle: 'Book or text',
      icon: <FileText className="w-[16px] h-[16px]" />,
    },
    {
      tab: 'questions',
      label: 'Questions',
      subtitle: 'Exam practice',
      icon: <HelpCircle className="w-[16px] h-[16px]" />,
    },
    {
      tab: 'homework',
      label: 'Homework',
      subtitle: 'Step by step',
      icon: <Calculator className="w-[16px] h-[16px]" />,
    },
    {
      tab: 'revision',
      label: 'Revision',
      subtitle: 'Weekly plan',
      icon: <CalendarCheck className="w-[16px] h-[16px]" />,
    },
  ];

  const handleOpenJumpBack = (item: JumpBackItem) => {
    if (item.kind === 'note') {
      const origin = inferHistoryOrigin(item.note);
      if (origin === 'chat') {
        onResumeChat(item.note.id);
      } else {
        onOpenNote(item.note.id);
      }
      return;
    }
    if (item.kind === 'flashcards') {
      setActiveFlashcardSetId(item.set.id);
      onNavigate('flashcards');
      return;
    }
    setActiveQuizSetId(item.quiz.id);
    onNavigate('exam');
  };

  return (
    <div className="max-w-[1480px] mx-auto px-[14px] py-[18px] md:px-[24px] lg:px-[31px] md:py-[28px] space-y-[15px]">
      <PageHeader
        eyebrow="Your learning space"
        title={getTimeGreeting()}
        description="Pick up where you left off and make today count."
        className="mb-[20px]"
        actions={
          <>
            <button
              type="button"
              onClick={() => onNavigate('revision')}
              className="hidden sm:inline-flex items-center justify-center min-h-[36px] px-[13px] py-[9px] rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[#4F5B72] dark:text-slate-200 text-[11px] font-bold hover:border-[#C3CDE0] hover:shadow-[0_4px_18px_rgba(25,41,74,0.045)] transition-all"
            >
              View plan
            </button>
            <button
              type="button"
              onClick={() => onNavigate('new')}
              className="inline-flex items-center justify-center gap-1.5 min-h-[33px] sm:min-h-[36px] px-[10px] sm:px-[13px] py-[8px] sm:py-[9px] rounded-[10px] bg-[#315FE8] hover:bg-[#2448C7] text-white text-[9px] sm:text-[11px] font-bold shadow-[0_5px_13px_rgba(49,95,232,0.22)] transition-all"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New summary</span>
            </button>
          </>
        }
      />

      {/* Hero Banner matching pro_app_ui .dash-hero */}
      <section className="relative overflow-hidden rounded-[21px] bg-[linear-gradient(112deg,#111C34_0%,#1D3156_62%,#2B4B88_100%)] text-white p-[19px] sm:px-[25px] sm:py-[23px] grid grid-cols-1 md:grid-cols-[minmax(0,1.25fr)_minmax(245px,0.75fr)] gap-[16px] md:gap-[24px] shadow-[0_16px_36px_rgba(22,39,68,0.16)]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-[13%] -top-[180px] w-[290px] h-[290px] rounded-full border border-white/10 shadow-[0_0_0_30px_rgba(255,255,255,0.03),0_0_0_60px_rgba(255,255,255,0.02)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-[42px] -bottom-[120px] w-[180px] h-[180px] rounded-full border border-white/10 shadow-[0_0_0_24px_rgba(255,255,255,0.03)]"
        />

        <div className="relative z-10 flex flex-col justify-center">
          <p className="text-[9px] uppercase tracking-[1.1px] text-[#AEBDDB] font-extrabold">
            {todayFormatted}
          </p>
          <h2 className="font-display text-[22px] sm:text-[25px] font-extrabold tracking-[-1px] leading-[1.16] mt-[8px] mb-[6px]">
            Small steps.
            <br />
            Strong results.
          </h2>
          <p className="text-[11px] text-[#BDC9DF] max-w-[440px] leading-relaxed mb-[17px]">
            {latestTopic
              ? `Your next study session is ready. Continue with "${latestTopic}" or start something new.`
              : 'Your next study session is ready. Continue with Mathematics or start something new.'}
          </p>
          <div className="flex flex-wrap items-center gap-[8px]">
            <button
              type="button"
              onClick={() => onNavigate('study')}
              className="inline-flex items-center gap-1.5 min-h-[33px] px-[11px] py-[7px] rounded-[10px] bg-[#315FE8] hover:bg-[#2448C7] text-white text-[11px] font-bold shadow-[0_5px_13px_rgba(49,95,232,0.28)] transition-colors"
            >
              <span>Continue learning</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('practice')}
              className="inline-flex items-center gap-1.5 min-h-[33px] px-[11px] py-[7px] rounded-[10px] bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.18] text-[#F2F5FC] text-[11px] font-bold transition-colors"
            >
              Quick practice
            </button>
          </div>
        </div>

        {/* Focus Progress Card matching .focus-card */}
        <div className="relative z-10 self-center md:justify-self-end w-full md:max-w-[280px] rounded-[17px] border border-white/[0.15] bg-white/[0.06] backdrop-blur-[5px] px-[13px] py-[11px] sm:px-[16px] sm:py-[15px]">
          <div className="flex items-center justify-between text-[10px] text-[#C8D3E7] font-bold">
            <span>Today&apos;s focus</span>
            <span>Daily target</span>
          </div>
          <div className="flex items-center gap-[14px] mt-[7px] sm:mt-[9px]">
            <div className="relative w-[62px] h-[62px] sm:w-[76px] sm:h-[76px] shrink-0 flex items-center justify-center rounded-full bg-[#20365E]">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 76 76" aria-hidden="true">
                <circle
                  cx="38"
                  cy="38"
                  r={ringRadius}
                  fill="none"
                  stroke="rgba(255,255,255,0.12)"
                  strokeWidth="6.5"
                />
                <circle
                  cx="38"
                  cy="38"
                  r={ringRadius}
                  fill="none"
                  stroke="#B9E8EF"
                  strokeWidth="6.5"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  className="transition-[stroke-dashoffset] duration-500 ease-out"
                />
              </svg>
              <strong className="absolute font-display text-[15px] sm:text-[18px] font-extrabold text-white tabular-nums">
                {progressPercent}%
              </strong>
            </div>
            <div className="flex-1 min-w-0">
              <b className="block font-display text-[16px] font-extrabold text-white tabular-nums leading-tight">
                {activity.todayCount} / {activity.dailyGoalTarget}
              </b>
              <span className="block text-[9px] text-[#BBC8DF]">
                actions completed
              </span>
              <div className="h-[4px] rounded-[9px] bg-white/[0.15] overflow-hidden mt-[8px]">
                <div
                  className="h-full rounded-[9px] bg-[#B9E8EF] transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <span className="block text-[9px] text-[#BBC8DF] mt-[6px]">
                {remainingActions === 0
                  ? 'Daily goal reached!'
                  : `${remainingActions} action${remainingActions === 1 ? '' : 's'} to reach your goal`}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 4 Stat Cards matching .g4 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-[8px] sm:gap-[15px]">
        <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[11px] sm:px-[15px] sm:py-[14px] flex items-center gap-[8px] sm:gap-[11px] shadow-[0_4px_18px_rgba(25,41,74,0.045)]">
          <div className="w-[31px] h-[31px] sm:w-[36px] sm:h-[36px] rounded-[9px] sm:rounded-[11px] bg-[#EDF2FF] dark:bg-blue-500/15 text-[#315FE8] dark:text-blue-400 flex items-center justify-center shrink-0">
            <BookOpen className="w-[17px] h-[17px]" />
          </div>
          <div className="min-w-0">
            <div className="font-display text-[17px] sm:text-[20px] font-extrabold text-[#172033] dark:text-white leading-[1.1] tracking-[-0.8px] tabular-nums">
              {notes.length}
            </div>
            <div className="text-[8px] sm:text-[9px] font-semibold text-[#748097] dark:text-slate-400 mt-[4px] truncate">
              Study items
            </div>
          </div>
          <span className="hidden sm:inline ml-auto self-start text-[9px] font-extrabold text-[#187B62] dark:text-emerald-400">
            +{notesTodayCount} today
          </span>
        </div>

        <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[11px] sm:px-[15px] sm:py-[14px] flex items-center gap-[8px] sm:gap-[11px] shadow-[0_4px_18px_rgba(25,41,74,0.045)]">
          <div className="w-[31px] h-[31px] sm:w-[36px] sm:h-[36px] rounded-[9px] sm:rounded-[11px] bg-[#E9F6F1] dark:bg-emerald-500/15 text-[#187B62] dark:text-emerald-400 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-[17px] h-[17px]" />
          </div>
          <div className="min-w-0">
            <div className="font-display text-[17px] sm:text-[20px] font-extrabold text-[#172033] dark:text-white leading-[1.1] tracking-[-0.8px] tabular-nums">
              {activity.todayCount}
            </div>
            <div className="text-[8px] sm:text-[9px] font-semibold text-[#748097] dark:text-slate-400 mt-[4px] truncate">
              Tasks completed
            </div>
          </div>
          <span className="hidden sm:inline ml-auto self-start text-[9px] font-extrabold text-[#187B62] dark:text-emerald-400">
            {activity.streakDays}d streak
          </span>
        </div>

        <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[11px] sm:px-[15px] sm:py-[14px] flex items-center gap-[8px] sm:gap-[11px] shadow-[0_4px_18px_rgba(25,41,74,0.045)]">
          <div className="w-[31px] h-[31px] sm:w-[36px] sm:h-[36px] rounded-[9px] sm:rounded-[11px] bg-[#FFF4E7] dark:bg-amber-500/15 text-[#C27A25] dark:text-amber-400 flex items-center justify-center shrink-0">
            <TrendingUp className="w-[17px] h-[17px]" />
          </div>
          <div className="min-w-0">
            <div className="font-display text-[17px] sm:text-[20px] font-extrabold text-[#172033] dark:text-white leading-[1.1] tracking-[-0.8px] tabular-nums">
              {flashcardSets.length + quizSets.length}
            </div>
            <div className="text-[8px] sm:text-[9px] font-semibold text-[#748097] dark:text-slate-400 mt-[4px] truncate">
              Decks &amp; exams
            </div>
          </div>
          <span className="hidden sm:inline ml-auto self-start text-[9px] font-extrabold text-[#187B62] dark:text-amber-400">
            This week
          </span>
        </div>

        <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[11px] sm:px-[15px] sm:py-[14px] flex items-center gap-[8px] sm:gap-[11px] shadow-[0_4px_18px_rgba(25,41,74,0.045)]">
          <div className="w-[31px] h-[31px] sm:w-[36px] sm:h-[36px] rounded-[9px] sm:rounded-[11px] bg-[#F3EFFF] dark:bg-purple-500/15 text-[#7954C7] dark:text-purple-400 flex items-center justify-center shrink-0">
            <ClipboardCheck className="w-[17px] h-[17px]" />
          </div>
          <div className="min-w-0">
            <div className="font-display text-[17px] sm:text-[20px] font-extrabold text-[#172033] dark:text-white leading-[1.1] tracking-[-0.8px] tabular-nums">
              {masteryPct}%
            </div>
            <div className="text-[8px] sm:text-[9px] font-semibold text-[#748097] dark:text-slate-400 mt-[4px] truncate">
              Practice mastery
            </div>
          </div>
          <span className="hidden sm:inline ml-auto self-start text-[9px] font-extrabold text-[#187B62] dark:text-purple-400">
            {masteredCards}/{totalCards}
          </span>
        </div>
      </div>

      {/* Main 2-column Workspace matching .dash-columns */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.85fr)] gap-[11px] sm:gap-[15px] items-start">
        {/* Left: Subject Progress + Recent Notes (when present) */}
        <div className="space-y-[15px]">
          <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[14px] sm:p-[18px] shadow-[0_4px_18px_rgba(25,41,74,0.045)]">
            <div className="flex items-center justify-between gap-2 mb-[13px]">
              <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white tracking-[-0.25px]">
                Subject progress
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('revision')}
                className="text-[10px] font-bold text-[#315FE8] dark:text-blue-400 hover:underline"
              >
                See study plan →
              </button>
            </div>
            <div className="grid gap-[10px]">
              {subjectProgressRows.map((subj) => (
                <button
                  key={subj.key}
                  type="button"
                  onClick={() => onNavigate(subj.count > 0 ? 'notes' : 'study')}
                  className="w-full text-left flex items-center gap-[11px] p-[11px] rounded-[12px] border border-[#EDF0F5] dark:border-[#22304B] hover:border-[#C7D4F8] dark:hover:border-[#3B82F6]/50 hover:bg-[#FAFBFD] dark:hover:bg-[#18233E] transition-colors"
                >
                  <div
                    className={cn(
                      'w-[35px] h-[35px] rounded-[10px] grid place-items-center font-display font-extrabold text-[10px] shrink-0',
                      subj.iconClass
                    )}
                  >
                    {subj.abbr}
                  </div>
                  <div className="flex-1 min-w-0">
                    <b className="block text-[11px] font-bold text-[#172033] dark:text-slate-100 truncate">
                      {subj.name}
                    </b>
                    <span className="block text-[9px] text-[#748097] dark:text-slate-400 truncate mt-0.5">
                      {subj.latestTitle
                        ? `${subj.count} saved · ${subj.latestTitle}`
                        : subj.fallbackHint}
                    </span>
                  </div>
                  <div className="w-[82px] shrink-0">
                    <div className="h-[5px] rounded-[20px] bg-[#E9EDF5] dark:bg-[#1E2B45] overflow-hidden">
                      <div
                        className={cn('h-full rounded-[20px] transition-all', subj.barClass)}
                        style={{ width: `${Math.max(subj.pct, 4)}%` }}
                      />
                    </div>
                    <small className="block text-right text-[9px] font-semibold text-[#919BAE] dark:text-slate-400 mt-[4px] tabular-nums">
                      {subj.count > 0 ? `${subj.pct}%` : 'Start'}
                    </small>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {notes.length > 0 && (
            <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[14px] sm:p-[18px] shadow-[0_4px_18px_rgba(25,41,74,0.045)]">
              <div className="flex items-center justify-between gap-2 mb-[13px]">
                <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white tracking-[-0.25px]">
                  Recent notes &amp; activities
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('notes')}
                  className="text-[10px] font-bold text-[#315FE8] dark:text-blue-400 hover:underline"
                >
                  Open library →
                </button>
              </div>
              <div className="grid gap-[8px]">
                {notes.slice(0, 3).map((note) => {
                  const origin = inferHistoryOrigin(note);
                  const meta = HISTORY_ORIGIN_META[origin];
                  return (
                    <button
                      key={note.id}
                      type="button"
                      onClick={() =>
                        origin === 'chat' ? onResumeChat(note.id) : onOpenNote(note.id)
                      }
                      className="w-full text-left flex items-center justify-between gap-3 px-[11px] py-[10px] rounded-[12px] border border-[#EDF0F5] dark:border-[#22304B] hover:border-[#C7D4F8] dark:hover:border-[#3B82F6]/50 hover:bg-[#FAFBFD] dark:hover:bg-[#18233E] transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-bold text-[#172033] dark:text-slate-100 truncate">
                          {note.title}
                        </p>
                        <p className="text-[9px] text-[#748097] dark:text-slate-400 mt-0.5 truncate">
                          {meta.label} · {note.originDetail || note.folder} ·{' '}
                          {formatHistoryTimestamp(note.date)}
                        </p>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right: Continue Learning + Quick Access matching pro_app_ui */}
        <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[14px] sm:p-[18px] shadow-[0_4px_18px_rgba(25,41,74,0.045)]">
          <div className="flex items-center justify-between gap-2 mb-[13px]">
            <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white tracking-[-0.25px]">
              Continue learning
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('study')}
              className="text-[10px] font-bold text-[#315FE8] dark:text-blue-400 hover:underline"
            >
              Open tutor →
            </button>
          </div>

          {jumpBackItems.length === 0 ? (
            <div className="space-y-[9px]">
              <button
                type="button"
                onClick={() => onNavigate('study')}
                className="w-full text-left flex items-center gap-[12px] p-[13px] rounded-[13px] border border-[#E7EBF3] dark:border-[#24324D] hover:border-[#C7D4F8] transition-colors"
              >
                <div className="w-[49px] h-[49px] rounded-[13px] bg-[#EAF0FF] dark:bg-blue-500/15 text-[#4360C9] dark:text-blue-300 grid place-items-center font-extrabold text-[15px] shrink-0">
                  ∑
                </div>
                <div className="flex-1 min-w-0">
                  <b className="block text-[11px] font-bold text-[#172033] dark:text-slate-100 truncate">
                    Trigonometric ratios
                  </b>
                  <span className="block text-[9px] text-[#748097] dark:text-slate-400 mt-[2px]">
                    Mathematics · Start guided session
                  </span>
                  <div className="h-[4px] rounded-[20px] bg-[#E9EDF5] dark:bg-[#1E2B45] overflow-hidden mt-[7px]">
                    <div className="h-full rounded-[20px] bg-[#315FE8] w-[24%]" />
                  </div>
                </div>
                <span className="w-[31px] h-[31px] rounded-full border border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#162038] grid place-items-center text-[#315FE8] text-[16px] shrink-0">
                  ›
                </span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('study')}
                className="w-full text-left flex items-center gap-[12px] p-[13px] rounded-[13px] border border-[#E7EBF3] dark:border-[#24324D] hover:border-[#C7D4F8] transition-colors"
              >
                <div className="w-[49px] h-[49px] rounded-[13px] bg-[#E8F5F5] dark:bg-teal-500/15 text-[#267D83] dark:text-teal-300 grid place-items-center font-extrabold text-[15px] shrink-0">
                  ⚗
                </div>
                <div className="flex-1 min-w-0">
                  <b className="block text-[11px] font-bold text-[#172033] dark:text-slate-100 truncate">
                    Current electricity
                  </b>
                  <span className="block text-[9px] text-[#748097] dark:text-slate-400 mt-[2px]">
                    Physical Science · Interactive lesson
                  </span>
                  <div className="h-[4px] rounded-[20px] bg-[#E9EDF5] dark:bg-[#1E2B45] overflow-hidden mt-[7px]">
                    <div className="h-full rounded-[20px] bg-[#278889] w-[18%]" />
                  </div>
                </div>
                <span className="w-[31px] h-[31px] rounded-full border border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#162038] grid place-items-center text-[#315FE8] text-[16px] shrink-0">
                  ›
                </span>
              </button>
            </div>
          ) : (
            <div className="space-y-[9px]">
              {jumpBackItems.slice(0, 2).map((item) => {
                if (item.kind === 'note') {
                  const origin = inferHistoryOrigin(item.note);
                  const meta = HISTORY_ORIGIN_META[origin];
                  const savedProgress = practiceProgress[item.note.id];
                  const totalQ = item.note.practiceQuestions?.length ?? 0;
                  const answeredQ = savedProgress?.submittedIds.length ?? 0;
                  const hasPracticeResume = Boolean(
                    savedProgress && !savedProgress.isFinished && answeredQ > 0
                  );
                  const practicePct =
                    totalQ > 0 ? Math.min(100, Math.round((answeredQ / totalQ) * 100)) : 0;
                  return (
                    <motion.button
                      key={item.id}
                      type="button"
                      whileTap={{ scale: 0.99 }}
                      onClick={() => handleOpenJumpBack(item)}
                      className="w-full text-left flex items-center gap-[12px] p-[13px] rounded-[13px] border border-[#E7EBF3] dark:border-[#24324D] hover:border-[#C7D4F8] dark:hover:border-[#3B82F6]/50 transition-colors"
                    >
                      <div className="w-[49px] h-[49px] rounded-[13px] bg-[#EAF0FF] dark:bg-blue-500/15 text-[#4360C9] dark:text-blue-300 grid place-items-center font-display font-black text-[12px] shrink-0">
                        {origin === 'chat' ? 'AI' : origin === 'questions' ? 'Q' : 'N'}
                      </div>
                      <div className="flex-1 min-w-0">
                        <b className="block text-[11px] font-bold text-[#172033] dark:text-slate-100 truncate">
                          {item.title}
                        </b>
                        <span className="block text-[9px] text-[#748097] dark:text-slate-400 mt-[2px] truncate">
                          {hasPracticeResume
                            ? `Resume · ${answeredQ}${totalQ > 0 ? `/${totalQ}` : ''} answered`
                            : `${meta.label} · ${formatHistoryTimestamp(item.note.date)}`}
                        </span>
                        {hasPracticeResume && totalQ > 0 && (
                          <div className="h-[4px] rounded-[20px] bg-[#E9EDF5] dark:bg-[#1E2B45] overflow-hidden mt-[7px]">
                            <div
                              className="h-full rounded-[20px] bg-[#315FE8]"
                              style={{ width: `${practicePct}%` }}
                            />
                          </div>
                        )}
                      </div>
                      <span className="w-[31px] h-[31px] rounded-full border border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#162038] grid place-items-center text-[#315FE8] text-[16px] shrink-0">
                        ›
                      </span>
                    </motion.button>
                  );
                }

                if (item.kind === 'flashcards') {
                  const total = item.set.cards.length;
                  const mastered = item.set.cards.filter((c) => c.mastery === 'mastered').length;
                  const pct = total > 0 ? Math.round((mastered / total) * 100) : 0;
                  return (
                    <motion.button
                      key={item.id}
                      type="button"
                      whileTap={{ scale: 0.99 }}
                      onClick={() => handleOpenJumpBack(item)}
                      className="w-full text-left flex items-center gap-[12px] p-[13px] rounded-[13px] border border-[#E7EBF3] dark:border-[#24324D] hover:border-[#C7D4F8] dark:hover:border-[#3B82F6]/50 transition-colors"
                    >
                      <div className="w-[49px] h-[49px] rounded-[13px] bg-[#E8F5F5] dark:bg-teal-500/15 text-[#267D83] dark:text-teal-300 grid place-items-center font-display font-black text-[11px] shrink-0">
                        FC
                      </div>
                      <div className="flex-1 min-w-0">
                        <b className="block text-[11px] font-bold text-[#172033] dark:text-slate-100 truncate">
                          {item.title}
                        </b>
                        <span className="block text-[9px] text-[#748097] dark:text-slate-400 mt-[2px] truncate">
                          {mastered}/{total} cards mastered
                        </span>
                        <div className="h-[4px] rounded-[20px] bg-[#E9EDF5] dark:bg-[#1E2B45] overflow-hidden mt-[7px]">
                          <div
                            className="h-full rounded-[20px] bg-[#278889]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                      <span className="w-[31px] h-[31px] rounded-full border border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#162038] grid place-items-center text-[#315FE8] text-[16px] shrink-0">
                        ›
                      </span>
                    </motion.button>
                  );
                }

                const draft = examDrafts[item.quiz.id];
                const totalExamQ = item.quiz.questions.length;
                const answeredExamQ = draft
                  ? Object.values(draft.answers).filter((v) => v.trim().length > 0).length
                  : 0;
                const examPct =
                  totalExamQ > 0 ? Math.min(100, Math.round((answeredExamQ / totalExamQ) * 100)) : 0;
                return (
                  <motion.button
                    key={item.id}
                    type="button"
                    whileTap={{ scale: 0.99 }}
                    onClick={() => handleOpenJumpBack(item)}
                    className="w-full text-left flex items-center gap-[12px] p-[13px] rounded-[13px] border border-[#E7EBF3] dark:border-[#24324D] hover:border-[#C7D4F8] dark:hover:border-[#3B82F6]/50 transition-colors"
                  >
                    <div className="w-[49px] h-[49px] rounded-[13px] bg-[#F3EFFF] dark:bg-purple-500/15 text-[#7954C7] dark:text-purple-300 grid place-items-center font-display font-black text-[11px] shrink-0">
                      EX
                    </div>
                    <div className="flex-1 min-w-0">
                      <b className="block text-[11px] font-bold text-[#172033] dark:text-slate-100 truncate">
                        {item.title}
                      </b>
                      <span className="block text-[9px] text-[#748097] dark:text-slate-400 mt-[2px] truncate">
                        {draft
                          ? `Resume · ${answeredExamQ}/${totalExamQ} answered`
                          : `Mock Exam · ${totalExamQ} questions`}
                      </span>
                      {draft && totalExamQ > 0 && (
                        <div className="h-[4px] rounded-[20px] bg-[#E9EDF5] dark:bg-[#1E2B45] overflow-hidden mt-[7px]">
                          <div
                            className="h-full rounded-[20px] bg-[#7954C7]"
                            style={{ width: `${examPct}%` }}
                          />
                        </div>
                      )}
                    </div>
                    <span className="w-[31px] h-[31px] rounded-full border border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#162038] grid place-items-center text-[#315FE8] text-[16px] shrink-0">
                      ›
                    </span>
                  </motion.button>
                );
              })}
            </div>
          )}

          {/* Quick Access 3-column grid matching pro_app_ui */}
          <div className="mt-[17px]">
            <h3 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white tracking-[-0.25px] mb-[10px]">
              Quick access
            </h3>
            <div className="grid grid-cols-2 gap-[7px] sm:gap-[9px]">
              {quickTools.map((tool) => (
                <button
                  key={tool.tab}
                  type="button"
                  onClick={() => onNavigate(tool.tab)}
                  className="text-left p-[10px_8px] sm:p-[13px_10px] rounded-[13px] border border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#131C31] hover:border-[#CBD6F6] dark:hover:border-[#3B82F6]/60 hover:-translate-y-0.5 transition-all"
                >
                  <div className="w-[27px] h-[27px] sm:w-[30px] sm:h-[30px] rounded-[9px] bg-[#EDF2FF] dark:bg-[#1D325E] text-[#315FE8] dark:text-blue-400 grid place-items-center mb-[7px] sm:mb-[9px]">
                    {tool.icon}
                  </div>
                  <b className="block text-[9px] sm:text-[10px] font-bold text-[#172033] dark:text-slate-100 truncate">
                    {tool.label}
                  </b>
                  <span className="block text-[7px] sm:text-[8px] text-[#748097] dark:text-slate-400 truncate mt-0.5">
                    {tool.subtitle}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
