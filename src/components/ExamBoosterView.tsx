import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store/useStore';
import { generateQuiz, formatGeminiErrorMessage } from '../lib/gemini';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  GraduationCap,
  CheckCircle2,
  XCircle,
  Download,
  WifiOff,
  ArrowLeft,
  RotateCcw,
  Clock,
  Flag,
  ChevronLeft,
  ChevronRight,
  Award,
  Trash2,
} from 'lucide-react';
import html2pdf from 'html2pdf.js';
import { MathContent } from './MathContent';
import { normalizeComparableAnswer } from '../lib/mathText';
import { PageHeader, SectionHeader } from './ui/Typography';
import { SelectField, InputField } from './ui/InputField';
import { PrimaryButton, SecondaryButton } from './ui/Button';
import { EmptyState } from './ui/EmptyState';
import { ConfirmDialog } from './ui/Modal';
import { ErrorBanner } from './ErrorBanner';
import { cn } from '../lib/utils';

type ExamPhase = 'setup' | 'instructions' | 'taking' | 'results';

interface ExamScoreRecord {
  quizId: string;
  title: string;
  score: number;
  total: number;
  pct: number;
  date: string;
}

const EXAM_SCORES_KEY = 'pro-exam-scores';

const EXAM_SUBJECTS = [
  { id: 'Mathematics', short: 'M', desc: 'Algebra, Geometry, Trigonometry', badgeBg: 'bg-[#EDF1FF] text-[#4863D3] dark:bg-blue-500/20 dark:text-blue-300' },
  { id: 'Physical Science', short: 'PS', desc: 'Light, Electricity, Chemistry', badgeBg: 'bg-[#E8F5F6] text-[#267F87] dark:bg-teal-500/20 dark:text-teal-300' },
  { id: 'Life Science', short: 'LS', desc: 'Coordination, Genetics, Ecology', badgeBg: 'bg-[#EFF7ED] text-[#4C8751] dark:bg-emerald-500/20 dark:text-emerald-300' },
  { id: 'History', short: 'H', desc: 'Modern India & World Movements', badgeBg: 'bg-[#FFF1E5] text-[#B87529] dark:bg-amber-500/20 dark:text-amber-300' },
];

function loadSavedScores(): ExamScoreRecord[] {
  try {
    const raw = window.localStorage.getItem(EXAM_SCORES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function ExamBoosterView() {
  const {
    notes,
    quizSets,
    activeQuizSetId,
    setActiveQuizSetId,
    addQuizSet,
    deleteQuizSet,
    recordStudyActivity,
  } = useStore();

  const [sourceMode, setSourceMode] = useState<'subject' | 'note'>('subject');
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(['Mathematics']);
  const [customTopic, setCustomTopic] = useState('');
  const [selectedNoteId, setSelectedNoteId] = useState('');
  const [questionCount, setQuestionCount] = useState(10);
  const [durationMinutes, setDurationMinutes] = useState(30);

  const [isGenerating, setIsGenerating] = useState(false);
  const [currentSetId, setCurrentSetId] = useState<string | null>(activeQuizSetId);
  const [phase, setPhase] = useState<ExamPhase>(() =>
    activeQuizSetId ? 'instructions' : 'setup'
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isOnline = useOnlineStatus();

  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [flaggedIndices, setFlaggedIndices] = useState<number[]>([]);
  const [currentQIndex, setCurrentQIndex] = useState(0);
  const [secondsRemaining, setSecondsRemaining] = useState(durationMinutes * 60);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [savedScores, setSavedScores] = useState<ExamScoreRecord[]>(() =>
    typeof window !== 'undefined' ? loadSavedScores() : []
  );

  const contentRef = useRef<HTMLDivElement>(null);

  const activeSet = quizSets.find((s) => s.id === currentSetId);

  useEffect(() => {
    if (activeQuizSetId && quizSets.some((q) => q.id === activeQuizSetId)) {
      setCurrentSetId(activeQuizSetId);
      setPhase('instructions');
    }
  }, [activeQuizSetId, quizSets]);

  const toggleSubject = (subject: string) => {
    setSelectedSubjects((prev) => {
      if (prev.includes(subject)) {
        return prev.length > 1 ? prev.filter((s) => s !== subject) : prev;
      }
      return [...prev, subject];
    });
  };

  const isCorrectChoice = (option: string, correctAnswer: string, oIndex: number) => {
    if (!correctAnswer) return false;
    if (
      option === correctAnswer ||
      `${String.fromCharCode(65 + oIndex)}. ${option}` === correctAnswer
    ) {
      return true;
    }
    const normOpt = normalizeComparableAnswer(option);
    const normAns = normalizeComparableAnswer(correctAnswer);
    if (normOpt && normAns && normOpt === normAns) {
      return true;
    }
    const letterMatch = correctAnswer.trim().match(/^([A-Da-d])(?:[.)])?$/);
    if (letterMatch && letterMatch[1].toUpperCase() === String.fromCharCode(65 + oIndex)) {
      return true;
    }
    return false;
  };

  const calculateScoreForSet = (setToScore = activeSet, givenAnswers = answers) => {
    if (!setToScore) return 0;
    let score = 0;
    setToScore.questions.forEach((q, idx) => {
      const selected = givenAnswers[idx];
      if (!selected) return;
      const oIdx = q.options.findIndex((o) => o === selected);
      if (oIdx >= 0 && isCorrectChoice(selected, q.correctAnswer, oIdx)) {
        score++;
      }
    });
    return score;
  };

  const handleFinishExam = () => {
    if (!activeSet) return;
    setPhase('results');
    const finalScore = calculateScoreForSet(activeSet, answers);
    const total = activeSet.questions.length;
    const pct = total > 0 ? Math.round((finalScore / total) * 100) : 0;
    recordStudyActivity(Math.max(1, total));

    const entry: ExamScoreRecord = {
      quizId: activeSet.id,
      title: activeSet.title,
      score: finalScore,
      total,
      pct,
      date: new Date().toISOString(),
    };
    const nextScores = [entry, ...savedScores.filter((s) => s.quizId !== activeSet.id)].slice(0, 12);
    setSavedScores(nextScores);
    try {
      window.localStorage.setItem(EXAM_SCORES_KEY, JSON.stringify(nextScores));
    } catch {
      // Ignore storage quota errors
    }
  };

  const submitExamRef = useRef(handleFinishExam);
  submitExamRef.current = handleFinishExam;

  useEffect(() => {
    if (phase !== 'taking') return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
      setSecondsRemaining((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          submitExamRef.current();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  const formatTimer = (totalSecs: number) => {
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const downloadPDF = () => {
    if (!contentRef.current) return;
    html2pdf()
      .set({
        margin: 0.75,
        filename: `${activeSet?.title || 'mock_exam'}.pdf`,
        image: { type: 'jpeg' as const, quality: 0.98 },
        html2canvas: { scale: 2 },
        jsPDF: { unit: 'in' as const, format: 'letter', orientation: 'portrait' as const },
      })
      .from(contentRef.current)
      .save();
  };

  const handleGenerate = async () => {
    const note = sourceMode === 'note' ? notes.find((n) => n.id === selectedNoteId) : null;
    if (sourceMode === 'note' && !note) return;
    if (!isOnline) {
      setErrorMessage(
        'Creating new mock exams requires an internet connection. Saved papers remain available offline.'
      );
      return;
    }

    const promptText =
      sourceMode === 'note' && note
        ? `${note.summary}\n\nTarget question count: ${questionCount} multiple-choice questions.`
        : `WBBSE Class 10 Madhyamik Mock Exam with ${questionCount} mixed conceptual and application MCQs for ${selectedSubjects.join(', ')}${
            customTopic.trim() ? ` focusing on: ${customTopic.trim()}` : ''
          }.`;

    const titleText =
      sourceMode === 'note' && note
        ? `${note.title} Mock Exam`
        : customTopic.trim()
          ? `${selectedSubjects[0]} — ${customTopic.trim()}`
          : `${selectedSubjects.join(' & ')} Mock Exam`;

    setErrorMessage(null);
    setIsGenerating(true);
    try {
      const questions = await generateQuiz(promptText);
      const newSet = {
        id: Date.now().toString(),
        noteId: note?.id ?? '',
        title: titleText,
        questions,
      };
      addQuizSet(newSet);
      setCurrentSetId(newSet.id);
      setActiveQuizSetId(newSet.id);
      setAnswers({});
      setFlaggedIndices([]);
      setCurrentQIndex(0);
      setElapsedSeconds(0);
      setSecondsRemaining(durationMinutes * 60);
      setPhase('instructions');
      recordStudyActivity(1);
    } catch (error: unknown) {
      console.warn('Failed to create mock exam', error);
      setErrorMessage(formatGeminiErrorMessage(error, 'Failed to create mock paper.'));
    } finally {
      setIsGenerating(false);
    }
  };

  const startTimedExam = () => {
    setAnswers({});
    setFlaggedIndices([]);
    setCurrentQIndex(0);
    setElapsedSeconds(0);
    setSecondsRemaining(durationMinutes * 60);
    setPhase('taking');
  };

  const handleOptionSelect = (qIndex: number, option: string) => {
    if (phase !== 'taking') return;
    setAnswers((prev) => ({ ...prev, [qIndex]: option }));
  };

  const toggleFlagQuestion = (qIndex: number) => {
    setFlaggedIndices((prev) =>
      prev.includes(qIndex) ? prev.filter((i) => i !== qIndex) : [...prev, qIndex]
    );
  };

  const totalSavedQuestions = useMemo(
    () => quizSets.reduce((acc, q) => acc + q.questions.length, 0),
    [quizSets]
  );

  const latestScore = savedScores[0];

  if (!activeSet) {
    return (
      <div className="max-w-[1480px] mx-auto px-3.5 sm:px-6 md:px-8 py-4 sm:py-7 space-y-5">
        <PageHeader
          eyebrow="Exam readiness"
          title="Mock exam"
          description="Set up a timed practice paper and review detailed performance analysis."
          actions={
            <span className="inline-flex items-center rounded-full px-3 py-1.5 text-[10px] font-extrabold bg-[#FFF4E7] dark:bg-amber-500/15 text-[#C27A25] dark:text-amber-300">
              Timed exam simulation
            </span>
          }
        />

        {/* Navy Gradient Banner matching pro_app_ui .exam-banner */}
        <section className="rounded-[18px] bg-gradient-to-br from-[#141F38] via-[#1D3156] to-[#2A467E] p-[18px] sm:p-[22px_23px] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-[20px] shadow-[0_14px_34px_rgba(22,39,68,0.16)]">
          <div>
            <div className="text-[9px] font-extrabold uppercase tracking-[1.25px] text-[#B9D0FF] mb-1">
              Madhyamik preparation
            </div>
            <h2 className="font-display text-[17px] sm:text-[19px] font-extrabold tracking-[-0.6px] mb-1">
              Practise under exam conditions.
            </h2>
            <p className="text-[10px] text-[#BDC9DF]">
              Build confidence with a focused, timed test and review every explanation.
            </p>
            <div className="flex flex-wrap gap-[24px] mt-[15px]">
              <div>
                <b className="block font-display text-[17px] font-extrabold tabular-nums">
                  {durationMinutes} min
                </b>
                <span className="text-[8px] text-[#BDC9DF]">Selected duration</span>
              </div>
              <div>
                <b className="block font-display text-[17px] font-extrabold tabular-nums">
                  {quizSets.length}
                </b>
                <span className="text-[8px] text-[#BDC9DF]">Saved papers</span>
              </div>
              <div>
                <b className="block font-display text-[17px] font-extrabold tabular-nums">
                  {latestScore ? `${latestScore.pct}%` : totalSavedQuestions}
                </b>
                <span className="text-[8px] text-[#BDC9DF]">
                  {latestScore ? 'Latest score' : 'Saved questions'}
                </span>
              </div>
            </div>
          </div>
          <div className="hidden sm:flex w-14 h-14 rounded-2xl bg-white/10 border border-white/15 items-center justify-center shrink-0 opacity-85">
            <GraduationCap className="w-8 h-8 text-white" />
          </div>
        </section>

        {errorMessage && <ErrorBanner message={errorMessage} />}

        {/* Paper Setup Grid matching .exam-setup */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(270px,0.9fr)] gap-[15px] items-start">
          <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[16px] sm:p-[18px] shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white">
                Choose your subjects
              </h2>
              <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[9px] font-extrabold bg-[#EDF2FF] dark:bg-blue-500/15 text-[#315FE8] dark:text-blue-300">
                01 · Paper setup
              </span>
            </div>

            <div className="inline-flex rounded-[10px] bg-[#F4F6FA] dark:bg-[#0E1628] p-1 gap-1">
              <button
                type="button"
                onClick={() => setSourceMode('subject')}
                className={cn(
                  'px-3 py-1.5 rounded-[7px] text-[11px] font-bold transition-colors',
                  sourceMode === 'subject'
                    ? 'bg-white dark:bg-[#162038] text-[#315FE8] dark:text-blue-400 shadow-xs'
                    : 'text-[#748097] dark:text-slate-400'
                )}
              >
                By subject &amp; topic
              </button>
              <button
                type="button"
                onClick={() => setSourceMode('note')}
                className={cn(
                  'px-3 py-1.5 rounded-[7px] text-[11px] font-bold transition-colors',
                  sourceMode === 'note'
                    ? 'bg-white dark:bg-[#162038] text-[#315FE8] dark:text-blue-400 shadow-xs'
                    : 'text-[#748097] dark:text-slate-400'
                )}
              >
                From saved note
              </button>
            </div>

            {sourceMode === 'subject' ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {EXAM_SUBJECTS.map((subj) => {
                    const checked = selectedSubjects.includes(subj.id);
                    return (
                      <label
                        key={subj.id}
                        className={cn(
                          'border rounded-[13px] p-[13px] flex items-center gap-[10px] cursor-pointer transition-colors',
                          checked
                            ? 'border-[#315FE8] bg-[#F8FAFF] dark:bg-[#1D325E]/60'
                            : 'border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#0E1628]'
                        )}
                      >
                        <div
                          className={cn(
                            'w-[33px] h-[33px] rounded-[10px] flex items-center justify-center text-[10px] font-extrabold shrink-0',
                            subj.badgeBg
                          )}
                        >
                          {subj.short}
                        </div>
                        <div className="flex-1 min-w-0">
                          <b className="block text-[10px] font-bold text-[#172033] dark:text-white truncate">
                            {subj.id}
                          </b>
                          <span className="block text-[8px] text-[#748097] dark:text-slate-400 truncate">
                            {subj.desc}
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSubject(subj.id)}
                          className="accent-[#315FE8] w-4 h-4 shrink-0"
                        />
                      </label>
                    );
                  })}
                </div>

                <InputField
                  label="Specific chapter or focus (optional)"
                  value={customTopic}
                  onChange={(e) => setCustomTopic(e.target.value)}
                  placeholder="e.g. Quadratic equations, Ohm's law..."
                />
              </div>
            ) : (
              <SelectField
                label="Choose saved note or study sheet"
                value={selectedNoteId}
                onChange={(e) => setSelectedNoteId(e.target.value)}
              >
                <option value="">Choose a saved note...</option>
                {notes.map((note) => (
                  <option key={note.id} value={note.id}>
                    {note.title}
                  </option>
                ))}
              </SelectField>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <SelectField
                label="Question count"
                value={String(questionCount)}
                onChange={(e) => setQuestionCount(Number(e.target.value))}
              >
                <option value="10">10 questions</option>
                <option value="15">15 questions</option>
                <option value="20">20 questions</option>
              </SelectField>

              <SelectField
                label="Time limit"
                value={String(durationMinutes)}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
              >
                <option value="10">10 minutes</option>
                <option value="15">15 minutes</option>
                <option value="20">20 minutes</option>
                <option value="30">30 minutes</option>
                <option value="45">45 minutes</option>
                <option value="90">90 minutes</option>
              </SelectField>
            </div>

            <PrimaryButton
              variant="brand"
              fullWidth
              onClick={handleGenerate}
              disabled={(sourceMode === 'note' && !selectedNoteId) || !isOnline}
              loading={isGenerating}
              loadingText="Preparing mock paper..."
              leftIcon={!isOnline ? <WifiOff className="w-4 h-4" /> : undefined}
              className="!min-h-[38px] !text-[11px] !font-bold !bg-[#315FE8] hover:!bg-[#2448C7] !rounded-[10px]"
            >
              {!isOnline ? 'Offline — select saved paper below' : 'Create mock paper →'}
            </PrimaryButton>
          </div>

          <aside className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[16px] sm:p-[18px] shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-3.5">
            <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white">
              Before you begin
            </h2>
            <div className="space-y-2">
              <div className="flex items-center gap-[11px] p-[11px] rounded-[12px] border border-[#E7EBF3] dark:border-[#24324D]">
                <span className="w-[29px] h-[29px] rounded-[9px] bg-[#EDF2FF] text-[#315FE8] font-extrabold text-xs flex items-center justify-center shrink-0">
                  1
                </span>
                <div>
                  <b className="block text-[10px] font-bold text-[#172033] dark:text-white">
                    Choose your subjects
                  </b>
                  <span className="text-[9px] text-[#748097] dark:text-slate-400">
                    Build a focused paper
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-[11px] p-[11px] rounded-[12px] border border-[#E7EBF3] dark:border-[#24324D]">
                <span className="w-[29px] h-[29px] rounded-[9px] bg-[#EDF2FF] text-[#315FE8] font-extrabold text-xs flex items-center justify-center shrink-0">
                  2
                </span>
                <div>
                  <b className="block text-[10px] font-bold text-[#172033] dark:text-white">
                    Set the time limit
                  </b>
                  <span className="text-[9px] text-[#748097] dark:text-slate-400">
                    Use a realistic duration
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-[11px] p-[11px] rounded-[12px] border border-[#E7EBF3] dark:border-[#24324D]">
                <span className="w-[29px] h-[29px] rounded-[9px] bg-[#E9F6F1] text-[#187B62] font-extrabold text-xs flex items-center justify-center shrink-0">
                  3
                </span>
                <div>
                  <b className="block text-[10px] font-bold text-[#172033] dark:text-white">
                    Review your result
                  </b>
                  <span className="text-[9px] text-[#748097] dark:text-slate-400">
                    Find areas to improve
                  </span>
                </div>
              </div>
            </div>
            <div className="rounded-[10px] bg-[#F0F8F6] dark:bg-emerald-500/10 p-[11px] text-[9px] text-[#367C68] dark:text-emerald-300 leading-relaxed">
              A mock test is most useful when you review mistakes after finishing, not just when you check the score.
            </div>
          </aside>
        </div>

        {/* Saved Exam Papers */}
        {quizSets.length === 0 ? (
          <EmptyState
            icon={<GraduationCap className="w-6 h-6" />}
            title="No saved mock papers yet"
            description="Create a paper above or convert any note or flashcard deck into a timed exam."
          />
        ) : (
          <section className="space-y-3">
            <SectionHeader title="Saved mock papers" meta={`${quizSets.length}`} />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {quizSets.map((set) => {
                const previousScore = savedScores.find((s) => s.quizId === set.id);
                return (
                  <div
                    key={set.id}
                    className="relative bg-white dark:bg-[#131C31] rounded-[18px] border border-[#E7EBF3] dark:border-[#24324D] shadow-[0_4px_18px_rgba(25,41,74,0.045)] hover:border-[#315FE8] dark:hover:border-[#3B82F6]/60 transition-colors flex items-stretch"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentSetId(set.id);
                        setActiveQuizSetId(set.id);
                        setAnswers({});
                        setFlaggedIndices([]);
                        setPhase('instructions');
                      }}
                      className="flex-1 min-w-0 p-4 text-left space-y-2 rounded-l-[18px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/40"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-display font-bold text-sm text-[#172033] dark:text-slate-100 line-clamp-2">
                          {set.title}
                        </h4>
                        {previousScore && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[#E9F6F1] dark:bg-emerald-500/15 text-[#187B62] dark:text-emerald-300 shrink-0 tabular-nums">
                            {previousScore.pct}%
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#748097] dark:text-slate-400 tabular-nums">
                        {set.questions.length} question{set.questions.length === 1 ? '' : 's'}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (currentSetId === set.id) {
                          setCurrentSetId(null);
                        }
                        deleteQuizSet(set.id);
                      }}
                      aria-label={`Delete ${set.title}`}
                      title="Delete paper"
                      className="px-3 text-[#94A3B8] hover:text-rose-600 dark:hover:text-rose-400 rounded-r-[18px] inline-flex items-center justify-center shrink-0 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    );
  }

  // Stage 1: Exam Instructions
  if (phase === 'instructions') {
    return (
      <div className="max-w-3xl mx-auto px-3.5 sm:px-6 py-6 sm:py-10 space-y-5">
        <button
          type="button"
          onClick={() => {
            setCurrentSetId(null);
            setActiveQuizSetId(null);
            setPhase('setup');
          }}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#748097] dark:text-slate-400 hover:text-[#172033] dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to papers</span>
        </button>

        <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[20px] p-6 sm:p-8 shadow-[0_14px_42px_rgba(25,41,74,0.07)] space-y-6">
          <div className="space-y-1.5">
            <span className="inline-flex items-center rounded-full px-3 py-1 text-[10px] font-extrabold bg-[#EDF2FF] dark:bg-blue-500/15 text-[#315FE8] dark:text-blue-300">
              Exam instructions
            </span>
            <h1 className="font-display text-2xl sm:text-[26px] font-extrabold text-[#172033] dark:text-white tracking-tight">
              {activeSet.title}
            </h1>
            <p className="text-xs sm:text-sm text-[#748097] dark:text-slate-400">
              Read the paper instructions below before starting the countdown timer.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-[12px] bg-[#FAFBFD] dark:bg-[#0E1628] border border-[#E7EBF3] dark:border-[#24324D] p-3.5">
              <b className="block font-display text-lg font-extrabold text-[#172033] dark:text-white tabular-nums">
                {activeSet.questions.length}
              </b>
              <span className="text-[10px] text-[#748097] dark:text-slate-400">Questions</span>
            </div>
            <div className="rounded-[12px] bg-[#FAFBFD] dark:bg-[#0E1628] border border-[#E7EBF3] dark:border-[#24324D] p-3.5">
              <b className="block font-display text-lg font-extrabold text-[#315FE8] dark:text-blue-400 tabular-nums">
                {durationMinutes} min
              </b>
              <span className="text-[10px] text-[#748097] dark:text-slate-400">Time limit</span>
            </div>
            <div className="rounded-[12px] bg-[#FAFBFD] dark:bg-[#0E1628] border border-[#E7EBF3] dark:border-[#24324D] p-3.5">
              <b className="block font-display text-lg font-extrabold text-[#187B62] dark:text-emerald-400 tabular-nums">
                {activeSet.questions.length}
              </b>
              <span className="text-[10px] text-[#748097] dark:text-slate-400">Total marks</span>
            </div>
          </div>

          <ul className="space-y-2 text-xs sm:text-sm text-[#566177] dark:text-slate-300 list-disc pl-5">
            <li>Each multiple-choice question carries 1 mark with no negative marking.</li>
            <li>Use the question navigator on the side to jump between questions or flag items for review.</li>
            <li>The paper submits automatically if the timer reaches 00:00.</li>
          </ul>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#E7EBF3] dark:border-[#24324D]">
            <div className="w-full sm:w-48">
              <SelectField
                label="Adjust duration"
                value={String(durationMinutes)}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
              >
                <option value="10">10 minutes</option>
                <option value="15">15 minutes</option>
                <option value="20">20 minutes</option>
                <option value="30">30 minutes</option>
                <option value="45">45 minutes</option>
                <option value="90">90 minutes</option>
              </SelectField>
            </div>
            <PrimaryButton
              variant="brand"
              onClick={startTimedExam}
              className="w-full sm:w-auto !bg-[#315FE8] hover:!bg-[#2448C7] !rounded-[10px]"
            >
              Begin timed exam →
            </PrimaryButton>
          </div>
        </div>
      </div>
    );
  }

  // Stage 2: Live Timed Exam Interface
  if (phase === 'taking') {
    const safeQIndex = Math.min(currentQIndex, Math.max(0, activeSet.questions.length - 1));
    const currentQuestion = activeSet.questions[safeQIndex];
    const answeredCount = Object.keys(answers).length;
    const unansweredCount = Math.max(0, activeSet.questions.length - answeredCount);
    const isLowTime = secondsRemaining <= 120;
    const isFlagged = flaggedIndices.includes(safeQIndex);

    return (
      <div className="max-w-[1480px] mx-auto px-3.5 sm:px-6 md:px-8 py-4 sm:py-6 space-y-4">
        {/* Top Live Exam Header */}
        <header className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[16px] px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-[0_4px_18px_rgba(25,41,74,0.045)]">
          <div className="min-w-0">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#315FE8] dark:text-blue-400">
              Live mock exam
            </span>
            <h2 className="font-display text-sm sm:text-base font-extrabold text-[#172033] dark:text-white truncate">
              {activeSet.title}
            </h2>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] font-mono text-xs font-bold tabular-nums border',
                isLowTime
                  ? 'bg-[#FFF0F2] dark:bg-rose-500/15 border-rose-300 text-[#C94D5B] dark:text-rose-300'
                  : 'bg-[#FAFBFD] dark:bg-[#0E1628] border-[#E7EBF3] dark:border-[#24324D] text-[#172033] dark:text-white'
              )}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{formatTimer(secondsRemaining)}</span>
            </div>

            <PrimaryButton
              variant="brand"
              onClick={() => setConfirmSubmitOpen(true)}
              className="!min-h-[38px] !rounded-[10px] !px-4 !text-xs !font-bold !bg-[#315FE8] hover:!bg-[#2448C7]"
            >
              Submit exam
            </PrimaryButton>
          </div>
        </header>

        {/* Main 2-column Exam Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_270px] gap-4 items-start">
          {/* Active Question Card */}
          <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-5 sm:p-6 shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-5">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#8C96A8] tabular-nums">
                Question {safeQIndex + 1} of {activeSet.questions.length}
              </span>
              <button
                type="button"
                onClick={() => toggleFlagQuestion(safeQIndex)}
                className={cn(
                  'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] text-xs font-bold border transition-colors',
                  isFlagged
                    ? 'bg-[#FFF4E7] dark:bg-amber-500/15 border-amber-300 text-[#C27A25] dark:text-amber-300'
                    : 'bg-white dark:bg-[#0E1628] border-[#E7EBF3] dark:border-[#24324D] text-[#748097] dark:text-slate-400 hover:text-[#172033]'
                )}
              >
                <Flag className="w-3.5 h-3.5" />
                <span>{isFlagged ? 'Flagged' : 'Flag'}</span>
              </button>
            </div>

            <h3 className="font-display text-base sm:text-lg font-extrabold text-[#172033] dark:text-white leading-snug">
              <MathContent variant="inline">{currentQuestion.question}</MathContent>
            </h3>

            <div className="space-y-2.5" role="radiogroup" aria-label={`Question ${safeQIndex + 1}`}>
              {currentQuestion.options.map((option, oIndex) => {
                const isSelected = answers[safeQIndex] === option;
                return (
                  <button
                    key={oIndex}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => handleOptionSelect(safeQIndex, option)}
                    className={cn(
                      'w-full text-left p-3.5 rounded-[11px] border flex items-center gap-3 transition-colors',
                      isSelected
                        ? 'bg-[#F1F5FF] dark:bg-[#1D325E] border-[#8AA4F1] dark:border-[#3B82F6] text-[#294DBD] dark:text-blue-200'
                        : 'bg-white dark:bg-[#0E1628] border-[#E7EBF3] dark:border-[#24324D] text-[#566278] dark:text-slate-200 hover:border-[#AEBFF5]'
                    )}
                  >
                    <span
                      className={cn(
                        'w-6 h-6 rounded-[7px] flex items-center justify-center text-[10px] font-extrabold shrink-0',
                        isSelected
                          ? 'bg-[#DFE8FF] text-[#294DBD]'
                          : 'bg-[#F2F4F8] dark:bg-[#162038] text-[#8390A4] dark:text-slate-300'
                      )}
                    >
                      {String.fromCharCode(65 + oIndex)}
                    </span>
                    <span className="text-xs sm:text-sm font-semibold leading-snug">
                      <MathContent variant="inline">{option}</MathContent>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#E7EBF3] dark:border-[#24324D]">
              <SecondaryButton
                leftIcon={<ChevronLeft className="w-4 h-4" />}
                onClick={() => setCurrentQIndex((prev) => Math.max(0, prev - 1))}
                disabled={safeQIndex === 0}
                className="!min-h-[38px] !rounded-[10px] !px-3.5 !text-xs !font-bold"
              >
                Previous
              </SecondaryButton>

              {safeQIndex < activeSet.questions.length - 1 ? (
                <PrimaryButton
                  variant="brand"
                  rightIcon={<ChevronRight className="w-4 h-4" />}
                  onClick={() =>
                    setCurrentQIndex((prev) => Math.min(activeSet.questions.length - 1, prev + 1))
                  }
                  className="!min-h-[38px] !rounded-[10px] !px-4 !text-xs !font-bold !bg-[#315FE8] hover:!bg-[#2448C7]"
                >
                  Next question
                </PrimaryButton>
              ) : (
                <PrimaryButton
                  variant="brand"
                  onClick={() => setConfirmSubmitOpen(true)}
                  className="!min-h-[38px] !rounded-[10px] !px-4 !text-xs !font-bold !bg-[#187B62] hover:!bg-[#13634F]"
                >
                  Review &amp; submit
                </PrimaryButton>
              )}
            </div>
          </div>

          {/* Right Question Navigator Sidebar */}
          <aside className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-4 shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-extrabold text-[#172033] dark:text-white">
                Question navigator
              </h3>
              <span className="text-[11px] font-bold text-[#315FE8] tabular-nums">
                {answeredCount}/{activeSet.questions.length}
              </span>
            </div>

            <div className="grid grid-cols-5 gap-2">
              {activeSet.questions.map((_, idx) => {
                const answered = Boolean(answers[idx]);
                const flagged = flaggedIndices.includes(idx);
                const isCurrent = idx === safeQIndex;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setCurrentQIndex(idx)}
                    aria-label={`Jump to question ${idx + 1}`}
                    className={cn(
                      'relative h-9 rounded-[9px] text-xs font-extrabold border tabular-nums transition-colors',
                      isCurrent
                        ? 'border-[#111B32] dark:border-white ring-2 ring-[#315FE8]/40'
                        : 'border-[#E7EBF3] dark:border-[#24324D]',
                      answered
                        ? 'bg-[#315FE8] text-white border-[#315FE8]'
                        : 'bg-[#FAFBFD] dark:bg-[#0E1628] text-[#566177] dark:text-slate-300'
                    )}
                  >
                    {idx + 1}
                    {flagged && (
                      <span
                        aria-hidden="true"
                        className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-400 border border-white dark:border-[#131C31]"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="divide-y divide-[#E7EBF3] dark:divide-[#24324D] text-xs pt-1">
              <div className="py-2 flex justify-between">
                <span className="text-[#748097] dark:text-slate-400">Answered</span>
                <b className="text-[#315FE8] tabular-nums">{answeredCount}</b>
              </div>
              <div className="py-2 flex justify-between">
                <span className="text-[#748097] dark:text-slate-400">Remaining</span>
                <b className="text-[#172033] dark:text-white tabular-nums">{unansweredCount}</b>
              </div>
              <div className="py-2 flex justify-between">
                <span className="text-[#748097] dark:text-slate-400">Flagged</span>
                <b className="text-[#C27A25] tabular-nums">{flaggedIndices.length}</b>
              </div>
            </div>
          </aside>
        </div>

        <ConfirmDialog
          isOpen={confirmSubmitOpen}
          onClose={() => setConfirmSubmitOpen(false)}
          onConfirm={handleFinishExam}
          title="Submit mock exam?"
          description={
            unansweredCount > 0
              ? `You still have ${unansweredCount} unanswered question${unansweredCount === 1 ? '' : 's'}. Submit paper now and view your score analysis?`
              : 'All questions answered. Submit your paper to see your score and detailed explanations.'
          }
          confirmLabel="Submit paper"
          tone="primary"
        />
      </div>
    );
  }

  // Stage 3: Results & Performance Analysis
  const finalScore = calculateScoreForSet();
  const totalQuestions = activeSet.questions.length;
  const accuracyPct = totalQuestions > 0 ? Math.round((finalScore / totalQuestions) * 100) : 0;

  return (
    <div className="max-w-4xl mx-auto px-3.5 sm:px-6 md:px-8 py-4 sm:py-7 space-y-5" ref={contentRef}>
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <button
          type="button"
          onClick={() => {
            setCurrentSetId(null);
            setActiveQuizSetId(null);
            setPhase('setup');
          }}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#748097] dark:text-slate-400 hover:text-[#172033] dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to papers</span>
        </button>

        <div className="flex items-center gap-2">
          <SecondaryButton
            leftIcon={<Download className="w-3.5 h-3.5" />}
            onClick={downloadPDF}
            className="!min-h-[36px] !rounded-[10px] !px-3 !text-xs !font-bold"
          >
            Download PDF
          </SecondaryButton>
          <PrimaryButton
            variant="brand"
            leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
            onClick={startTimedExam}
            className="!min-h-[36px] !rounded-[10px] !px-3.5 !text-xs !font-bold !bg-[#315FE8] hover:!bg-[#2448C7]"
          >
            Retake exam
          </PrimaryButton>
        </div>
      </div>

      {/* Results Banner */}
      <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[20px] p-6 sm:p-7 shadow-[0_14px_42px_rgba(25,41,74,0.07)] flex flex-col sm:flex-row sm:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-extrabold bg-[#E9F6F1] dark:bg-emerald-500/15 text-[#187B62] dark:text-emerald-300">
            <Award className="w-3.5 h-3.5" />
            Performance analysis
          </span>
          <h1 className="font-display text-2xl sm:text-[26px] font-extrabold text-[#172033] dark:text-white tracking-tight">
            {activeSet.title}
          </h1>
          <p className="text-xs text-[#748097] dark:text-slate-400 tabular-nums">
            Time taken: {formatTimer(elapsedSeconds)} · Accuracy {accuracyPct}%
          </p>
        </div>

        <div className="rounded-[16px] bg-[#FAFBFD] dark:bg-[#0E1628] border border-[#E7EBF3] dark:border-[#24324D] px-6 py-4 text-center shrink-0">
          <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#748097] dark:text-slate-400">
            Final score
          </span>
          <strong className="font-display text-3xl font-extrabold text-[#315FE8] dark:text-blue-400 tabular-nums">
            {finalScore}{' '}
            <span className="text-lg text-[#94A3B8] font-semibold">/ {totalQuestions}</span>
          </strong>
        </div>
      </div>

      {/* Answer Key & Detailed Explanations */}
      <div className="space-y-3.5">
        <SectionHeader title="Answer review & explanations" meta={`${totalQuestions} questions`} />
        {activeSet.questions.map((q, qIndex) => {
          const selected = answers[qIndex];
          return (
            <div
              key={qIndex}
              className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[16px] p-5 shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-3.5"
            >
              <h3 className="font-display text-sm sm:text-base font-extrabold text-[#172033] dark:text-slate-100 leading-snug">
                <span className="text-[#8C96A8] font-mono text-xs mr-2 tabular-nums">
                  {String(qIndex + 1).padStart(2, '0')}.
                </span>
                <MathContent variant="inline">{q.question}</MathContent>
              </h3>

              <div className="grid gap-2">
                {q.options.map((option, oIndex) => {
                  const isSelected = selected === option;
                  const isCorrect = isCorrectChoice(option, q.correctAnswer, oIndex);
                  return (
                    <div
                      key={oIndex}
                      className={cn(
                        'px-3.5 py-2.5 rounded-[10px] border text-xs sm:text-sm font-semibold flex items-center justify-between gap-2',
                        isCorrect
                          ? 'bg-[#EFF8F3] dark:bg-emerald-500/15 border-[#82C5A5] text-[#187B62] dark:text-emerald-200'
                          : isSelected
                            ? 'bg-[#FFF2F3] dark:bg-rose-500/15 border-[#E7A1A8] text-[#B64450] dark:text-rose-200'
                            : 'bg-[#FAFBFD] dark:bg-[#0E1628] border-[#E7EBF3] dark:border-[#24324D] text-[#748097] dark:text-slate-400'
                      )}
                    >
                      <span>
                        <MathContent variant="inline">{option}</MathContent>
                      </span>
                      {isCorrect && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                      {isSelected && !isCorrect && <XCircle className="w-4 h-4 shrink-0" />}
                    </div>
                  );
                })}
              </div>

              <div className="p-3.5 rounded-[10px] bg-[#F7F9FD] dark:bg-[#0E1628] border-l-[3px] border-[#315FE8] text-xs text-[#566278] dark:text-slate-300 leading-relaxed">
                <b className="text-[#172033] dark:text-slate-100">Explanation: </b>
                <MathContent variant="inline">{q.explanation}</MathContent>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
