import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  useStore,
  type MCQ,
  type MockExamMode,
  type MockQuestionKind,
  type WrittenQuestionEvaluation,
} from '../store/useStore';
import {
  evaluateWrittenAnswers,
  formatGeminiErrorMessage,
  generateStructuredQuestions,
  transcribeAudio,
} from '../lib/gemini';
import {
  DEFAULT_QUESTION_MARKS,
  MOCK_EXAM_QUESTION_COUNTS,
  computeDefaultCountsForMode,
  runSequentialMockExamGeneration,
  type BatchGenerationProgress,
  type TypeCountMap,
  type TypeMarksMap,
} from '../lib/questionBatching';
import {
  QUESTION_KIND_LABELS,
  computeExamPerformanceSummary,
  getModelAnswerText,
  getQuestionKind,
  getQuestionMarks,
  isCorrectMcqChoice,
  isMcqAnswerCorrect,
  runPostSubmitWrittenEvaluation,
  type ExamScoreRecord,
} from '../lib/examEvaluation';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Flag,
  GraduationCap,
  Loader2,
  Mic,
  Plus,
  RefreshCw,
  RotateCcw,
  Square,
  Trash2,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { exportElementToPdf } from '../lib/pdfExport';
import { MathContent } from './MathContent';
import { PageHeader, SectionHeader } from './ui/Typography';
import { SelectField, InputField } from './ui/InputField';
import { PrimaryButton, SecondaryButton } from './ui/Button';
import { EmptyState } from './ui/EmptyState';
import { ConfirmDialog } from './ui/Modal';
import { ErrorBanner } from './ErrorBanner';
import { cn } from '../lib/utils';

type ExamPhase = 'setup' | 'instructions' | 'taking' | 'results';
type ReviewFilter = 'all' | 'mcq' | 'written' | 'attention';

const EXAM_SCORES_KEY = 'pro-exam-scores';
const MAX_RECORDING_SECONDS = 60;
const MAX_AUDIO_DATA_URL_LENGTH = 3_500_000;

const EXAM_SUBJECTS = [
  { id: 'Mathematics', short: 'M', desc: 'Algebra, Geometry, Trigonometry', badgeBg: 'bg-[#EDF1FF] text-[#4863D3] dark:bg-blue-500/20 dark:text-blue-300' },
  { id: 'Physical Science', short: 'PS', desc: 'Light, Electricity, Chemistry', badgeBg: 'bg-[#E8F5F6] text-[#267F87] dark:bg-teal-500/20 dark:text-teal-300' },
  { id: 'Life Science', short: 'LS', desc: 'Coordination, Genetics, Ecology', badgeBg: 'bg-[#EFF7ED] text-[#4C8751] dark:bg-emerald-500/20 dark:text-emerald-300' },
  { id: 'History', short: 'H', desc: 'Modern India & World Movements', badgeBg: 'bg-[#FFF1E5] text-[#B87529] dark:bg-amber-500/20 dark:text-amber-300' },
  { id: 'Geography', short: 'G', desc: 'Exogenetic, Climate, India Maps', badgeBg: 'bg-[#F3EEFF] text-[#6B46C1] dark:bg-violet-500/20 dark:text-violet-300' },
  { id: 'Bengali', short: 'BN', desc: 'Prose, Poetry, Grammar & Essay', badgeBg: 'bg-[#FCEEF5] text-[#B83280] dark:bg-pink-500/20 dark:text-pink-300' },
  { id: 'English', short: 'EN', desc: 'Reading, Grammar & Writing', badgeBg: 'bg-[#EEF7FF] text-[#1E6FB8] dark:bg-sky-500/20 dark:text-sky-300' },
];

const EXAM_MODE_OPTIONS: Array<{
  id: MockExamMode;
  label: string;
  desc: string;
}> = [
  { id: 'mcq', label: 'MCQ-only', desc: '4 options, auto-checked' },
  { id: 'mixed', label: 'Mixed', desc: 'MCQ + VSA + SA + LA' },
  { id: 'written', label: 'Written', desc: 'VSA + SA + LA only' },
  { id: 'custom', label: 'Custom', desc: 'Custom counts & marks' },
];

function loadSavedScores(): ExamScoreRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(EXAM_SCORES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read recorded audio.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to process recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

function formatMarksNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function ExamBoosterView() {
  const {
    notes,
    quizSets,
    examDrafts,
    activeQuizSetId,
    setActiveQuizSetId,
    addQuizSet,
    deleteQuizSet,
    saveExamDraft,
    clearExamDraft,
    recordStudyActivity,
  } = useStore();

  const [sourceMode, setSourceMode] = useState<'subject' | 'note'>('subject');
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(['Mathematics']);
  const [customTopic, setCustomTopic] = useState('');
  const [selectedNoteId, setSelectedNoteId] = useState('');

  const [examMode, setExamMode] = useState<MockExamMode>('mcq');
  const [questionCount, setQuestionCount] = useState<number>(20);
  const [customCounts, setCustomCounts] = useState<TypeCountMap>({
    mcq: 10,
    vsa: 5,
    sa: 3,
    la: 2,
  });
  const [customMarks, setCustomMarks] = useState<TypeMarksMap>({ ...DEFAULT_QUESTION_MARKS });
  const [durationMinutes, setDurationMinutes] = useState(30);

  const [isGenerating, setIsGenerating] = useState(false);
  const [generationProgress, setGenerationProgress] = useState<BatchGenerationProgress | null>(null);
  const [generationNotice, setGenerationNotice] = useState<string | null>(null);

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

  const [writtenEvaluations, setWrittenEvaluations] = useState<
    Record<number, WrittenQuestionEvaluation>
  >({});
  const [isEvaluatingWritten, setIsEvaluatingWritten] = useState(false);
  const [writtenEvalError, setWrittenEvalError] = useState<string | null>(null);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');

  // Voice recording state for written questions
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [isTranscribingVoice, setIsTranscribingVoice] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordingTimerRef = useRef<number | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const discardRecordingRef = useRef(false);

  const [savedScores, setSavedScores] = useState<ExamScoreRecord[]>(() =>
    typeof window !== 'undefined' ? loadSavedScores() : []
  );

  const contentRef = useRef<HTMLDivElement>(null);
  const reviewSectionRef = useRef<HTMLDivElement>(null);
  const generatingRef = useRef(false);
  const submittingRef = useRef(false);

  const activeSet = quizSets.find((s) => s.id === currentSetId);

  const cleanupRecordingResources = () => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    audioChunksRef.current = [];
    setIsRecordingVoice(false);
    setRecordingSeconds(0);
  };

  useEffect(() => {
    return () => {
      discardRecordingRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore cleanup errors on unmount
        }
      }
      cleanupRecordingResources();
    };
  }, []);

  useEffect(() => {
    if (
      activeQuizSetId &&
      activeQuizSetId !== currentSetId &&
      quizSets.some((q) => q.id === activeQuizSetId)
    ) {
      const found = quizSets.find((q) => q.id === activeQuizSetId);
      setCurrentSetId(activeQuizSetId);
      if (found?.durationMinutes) {
        setDurationMinutes(found.durationMinutes);
      }
      setPhase('instructions');
    }
  }, [activeQuizSetId, currentSetId, quizSets]);

  // Cancel active mic recording if user switches questions or leaves taking phase
  useEffect(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      discardRecordingRef.current = true;
      try {
        recorder.stop();
      } catch {
        cleanupRecordingResources();
      }
    }
    setVoiceError(null);
  }, [currentQIndex, phase]);

  const effectiveCounts = useMemo<TypeCountMap>(() => {
    if (examMode === 'custom') {
      return {
        mcq: Math.max(0, Math.min(100, Math.floor(customCounts.mcq || 0))),
        vsa: Math.max(0, Math.min(100, Math.floor(customCounts.vsa || 0))),
        sa: Math.max(0, Math.min(100, Math.floor(customCounts.sa || 0))),
        la: Math.max(0, Math.min(100, Math.floor(customCounts.la || 0))),
      };
    }
    return computeDefaultCountsForMode(examMode, questionCount);
  }, [examMode, questionCount, customCounts]);

  const effectiveTotalQuestions =
    effectiveCounts.mcq + effectiveCounts.vsa + effectiveCounts.sa + effectiveCounts.la;

  const effectiveTotalMarks = useMemo(() => {
    const marks = examMode === 'custom' ? customMarks : DEFAULT_QUESTION_MARKS;
    return (
      effectiveCounts.mcq * marks.mcq +
      effectiveCounts.vsa * marks.vsa +
      effectiveCounts.sa * marks.sa +
      effectiveCounts.la * marks.la
    );
  }, [examMode, customMarks, effectiveCounts]);

  const toggleSubject = (subject: string) => {
    setSelectedSubjects((prev) => {
      if (prev.includes(subject)) {
        return prev.length > 1 ? prev.filter((s) => s !== subject) : prev;
      }
      return [...prev, subject];
    });
  };

  const persistScoreRecord = (
    setToSave: typeof activeSet,
    currentAnswers: Record<number, string>,
    currentEvaluations: Record<number, WrittenQuestionEvaluation>
  ) => {
    if (!setToSave) return;
    const perf = computeExamPerformanceSummary({
      questions: setToSave.questions,
      answers: currentAnswers,
      writtenEvaluations: currentEvaluations,
    });

    const entry: ExamScoreRecord = {
      quizId: setToSave.id,
      title: setToSave.title,
      score: perf.obtainedMarks,
      total: perf.totalMarks,
      pct: perf.accuracyPct,
      date: new Date().toISOString(),
      obtainedMarks: perf.obtainedMarks,
      totalMarks: perf.totalMarks,
      mcqMarks: perf.mcqObtainedMarks,
      writtenMarks: perf.writtenObtainedMarks,
      pendingWrittenCount: perf.writtenPendingCount,
      examMode: setToSave.examMode,
    };

    setSavedScores((prev) => {
      const next = [entry, ...prev.filter((s) => s.quizId !== setToSave.id)].slice(0, 20);
      try {
        window.localStorage.setItem(EXAM_SCORES_KEY, JSON.stringify(next));
      } catch {
        // Ignore localStorage quota errors
      }
      return next;
    });
  };

  const triggerWrittenEvaluation = async (
    targetSet: typeof activeSet,
    targetAnswers: Record<number, string>
  ) => {
    if (!targetSet) return;
    const hasWritten = targetSet.questions.some((q) => getQuestionKind(q) !== 'mcq');
    if (!hasWritten) {
      setWrittenEvaluations({});
      setWrittenEvalError(null);
      return;
    }

    setIsEvaluatingWritten(true);
    setWrittenEvalError(null);

    try {
      const result = await runPostSubmitWrittenEvaluation({
        questions: targetSet.questions,
        answers: targetAnswers,
        examTitle: targetSet.title,
        sourceContext: targetSet.sourceSummary,
        isOnline,
        fetcher: (payload) => evaluateWrittenAnswers(payload),
      });

      setWrittenEvaluations(result.evaluations);
      setWrittenEvalError(result.errorMessage);
      persistScoreRecord(targetSet, targetAnswers, result.evaluations);
    } catch (err) {
      setWrittenEvalError(
        formatGeminiErrorMessage(
          err,
          'AI evaluation could not complete. Written answers remain Pending Review.'
        )
      );
    } finally {
      setIsEvaluatingWritten(false);
    }
  };

  const handleFinishExam = () => {
    if (!activeSet || submittingRef.current) return;
    submittingRef.current = true;
    setConfirmSubmitOpen(false);

    if (isRecordingVoice) {
      discardRecordingRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          cleanupRecordingResources();
        }
      } else {
        cleanupRecordingResources();
      }
    }

    clearExamDraft(activeSet.id);
    setPhase('results');
    setReviewFilter('all');
    recordStudyActivity(Math.max(1, activeSet.questions.length));

    const hasWritten = activeSet.questions.some((q) => getQuestionKind(q) !== 'mcq');
    if (hasWritten) {
      // Seed pending evaluations before async AI call completes so score never shows fake 0%
      const initialPending: Record<number, WrittenQuestionEvaluation> = {};
      activeSet.questions.forEach((q, idx) => {
        if (getQuestionKind(q) !== 'mcq') {
          const maxMarks = getQuestionMarks(q);
          initialPending[idx] = {
            questionIndex: idx,
            awardedMarks: 0,
            maxMarks,
            status: 'pending_review',
            feedback: 'Evaluating written response...',
            missingKeyPoints: [],
            suggestedImprovement: '',
          };
        }
      });
      setWrittenEvaluations(initialPending);
      persistScoreRecord(activeSet, answers, initialPending);
      void triggerWrittenEvaluation(activeSet, answers);
    } else {
      setWrittenEvaluations({});
      setWrittenEvalError(null);
      persistScoreRecord(activeSet, answers, {});
    }
  };

  const submitExamRef = useRef(handleFinishExam);
  submitExamRef.current = handleFinishExam;

  const draftSnapshotRef = useRef({
    quizId: activeSet?.id ?? null,
    phase,
    answers,
    flaggedIndices,
    currentQIndex,
    secondsRemaining,
    elapsedSeconds,
    durationMinutes,
  });
  draftSnapshotRef.current = {
    quizId: activeSet?.id ?? null,
    phase,
    answers,
    flaggedIndices,
    currentQIndex,
    secondsRemaining,
    elapsedSeconds,
    durationMinutes,
  };

  const flushExamDraft = (snapshot = draftSnapshotRef.current) => {
    if (!snapshot.quizId || snapshot.phase !== 'taking') return;
    const hasProgress =
      Object.values(snapshot.answers).some((v) => v.trim().length > 0) ||
      snapshot.flaggedIndices.length > 0 ||
      snapshot.currentQIndex > 0 ||
      snapshot.elapsedSeconds >= 5;
    if (!hasProgress) return;
    saveExamDraft(snapshot.quizId, {
      answers: snapshot.answers,
      flaggedIndices: snapshot.flaggedIndices,
      currentQIndex: snapshot.currentQIndex,
      secondsRemaining: snapshot.secondsRemaining,
      elapsedSeconds: snapshot.elapsedSeconds,
      durationMinutes: snapshot.durationMinutes,
      updatedAt: new Date().toISOString(),
    });
  };

  const flushExamDraftRef = useRef(flushExamDraft);
  flushExamDraftRef.current = flushExamDraft;

  // Save draft whenever answers, flags, or active question change during an exam
  useEffect(() => {
    if (phase !== 'taking' || !activeSet?.id) return;
    flushExamDraftRef.current();
  }, [phase, activeSet?.id, answers, flaggedIndices, currentQIndex]);

  // Flush timer progress every 5s, on tab hide, and on unmount
  useEffect(() => {
    if (phase !== 'taking') return;
    const flushTimer = window.setInterval(() => {
      flushExamDraftRef.current();
    }, 5000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushExamDraftRef.current();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearInterval(flushTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      flushExamDraftRef.current();
    };
  }, [phase]);

  useEffect(() => {
    if (phase !== 'taking') return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
      setSecondsRemaining((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    if (phase === 'taking' && secondsRemaining === 0) {
      submitExamRef.current();
    }
  }, [phase, secondsRemaining]);

  const formatTimer = (totalSecs: number) => {
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const downloadPDF = () => {
    exportElementToPdf({
      element: contentRef.current,
      filename: `${activeSet?.title || 'mock_exam'}_results`,
      margin: 0.65,
      onError: () => {
        setErrorMessage('Could not export PDF right now. Please try again.');
      },
    });
  };

  const handleGenerate = async () => {
    if (generatingRef.current || isGenerating) return;
    const note = sourceMode === 'note' ? notes.find((n) => n.id === selectedNoteId) : null;
    if (sourceMode === 'note' && !note) return;
    if (effectiveTotalQuestions < 1 || effectiveTotalQuestions > 100) {
      setErrorMessage('Please choose between 1 and 100 questions total.');
      return;
    }
    if (!isOnline) {
      setErrorMessage(
        'Creating new mock exams requires an internet connection. Saved papers remain available offline.'
      );
      return;
    }

    const activeMarks = examMode === 'custom' ? customMarks : DEFAULT_QUESTION_MARKS;
    const sourceText =
      sourceMode === 'note' && note
        ? `${note.title}\n\n${note.summary}`
        : `WBBSE Class 10 Madhyamik Subjects: ${selectedSubjects.join(', ')}${
            customTopic.trim() ? `\nSpecific Chapter / Focus: ${customTopic.trim()}` : ''
          }`;

    const titleText =
      sourceMode === 'note' && note
        ? `${note.title} Mock Exam`
        : customTopic.trim()
          ? `${selectedSubjects[0]} — ${customTopic.trim()}`
          : `${selectedSubjects.join(' & ')} Mock Exam`;

    generatingRef.current = true;
    setErrorMessage(null);
    setGenerationNotice(null);
    setIsGenerating(true);

    const totalBatches = Math.max(1, Math.ceil(effectiveTotalQuestions / 20));
    setGenerationProgress({
      completedBatches: 0,
      totalBatches,
      generatedCount: 0,
      requestedCount: effectiveTotalQuestions,
      currentBatchTarget: Math.min(20, effectiveTotalQuestions),
    });

    try {
      const batchResult = await runSequentialMockExamGeneration({
        sourceText,
        targetCounts: effectiveCounts,
        marksPerType: activeMarks,
        subjects: sourceMode === 'subject' ? selectedSubjects : [note?.title || 'WBBSE Class 10'],
        fetcher: (batchPrompt) => generateStructuredQuestions(batchPrompt),
        onProgress: (p) => setGenerationProgress(p),
      });

      if (batchResult.questions.length === 0) {
        setErrorMessage(
          'No valid exam questions could be generated. Please try narrowing the chapter focus.'
        );
        return;
      }

      const newSet = {
        id: Date.now().toString(),
        noteId: note?.id ?? '',
        title: titleText,
        questions: batchResult.questions,
        examMode,
        totalMarks: batchResult.totalMarks,
        durationMinutes,
        sourceSummary: sourceText.slice(0, 6_000),
        subjects: sourceMode === 'subject' ? selectedSubjects : undefined,
        requestedCount: effectiveTotalQuestions,
      };

      addQuizSet(newSet);
      setCurrentSetId(newSet.id);
      setActiveQuizSetId(newSet.id);
      setAnswers({});
      setFlaggedIndices([]);
      setWrittenEvaluations({});
      setWrittenEvalError(null);
      setGenerationNotice(batchResult.warningMessage);
      setCurrentQIndex(0);
      setElapsedSeconds(0);
      setSecondsRemaining(durationMinutes * 60);
      submittingRef.current = false;
      setPhase('instructions');
      recordStudyActivity(1);
    } catch (error: unknown) {
      console.warn('Failed to create mock exam', error);
      setErrorMessage(formatGeminiErrorMessage(error, 'Failed to create mock paper.'));
    } finally {
      generatingRef.current = false;
      setIsGenerating(false);
      setGenerationProgress(null);
    }
  };

  const startTimedExam = () => {
    if (activeSet?.id) {
      clearExamDraft(activeSet.id);
    }
    submittingRef.current = false;
    setAnswers({});
    setFlaggedIndices([]);
    setWrittenEvaluations({});
    setWrittenEvalError(null);
    setReviewFilter('all');
    setCurrentQIndex(0);
    setElapsedSeconds(0);
    setSecondsRemaining(durationMinutes * 60);
    setPhase('taking');
  };

  const resumeSavedExam = () => {
    if (!activeSet) return;
    const draft = examDrafts[activeSet.id];
    if (!draft) {
      startTimedExam();
      return;
    }
    const maxIndex = Math.max(0, activeSet.questions.length - 1);
    submittingRef.current = false;
    setAnswers({ ...draft.answers });
    setFlaggedIndices(draft.flaggedIndices.filter((i) => i <= maxIndex));
    setWrittenEvaluations({});
    setWrittenEvalError(null);
    setReviewFilter('all');
    setCurrentQIndex(Math.min(Math.max(0, draft.currentQIndex), maxIndex));
    setDurationMinutes(draft.durationMinutes || activeSet.durationMinutes || 30);
    setElapsedSeconds(draft.elapsedSeconds);
    setSecondsRemaining(Math.max(10, draft.secondsRemaining));
    setPhase('taking');
  };

  const handleAnswerChange = (qIndex: number, value: string) => {
    if (phase !== 'taking') return;
    setAnswers((prev) => ({ ...prev, [qIndex]: value }));
  };

  const toggleFlagQuestion = (qIndex: number) => {
    setFlaggedIndices((prev) =>
      prev.includes(qIndex) ? prev.filter((i) => i !== qIndex) : [...prev, qIndex]
    );
  };

  const startVoiceDictation = async (targetQuestionIndex: number) => {
    setVoiceError(null);
    if (!isOnline) {
      setVoiceError('Voice transcription requires an internet connection. You can type your answer.');
      return;
    }
    if (
      typeof window === 'undefined' ||
      typeof MediaRecorder === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setVoiceError('Voice recording is not supported in this browser. Type your answer directly.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const candidateMimeTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const supportedMime = candidateMimeTypes.find((type) =>
        MediaRecorder.isTypeSupported(type)
      );

      const recorder = supportedMime
        ? new MediaRecorder(stream, { mimeType: supportedMime })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      discardRecordingRef.current = false;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const shouldDiscard = discardRecordingRef.current;
        const rawMime = recorder.mimeType || supportedMime || 'audio/webm';
        const baseMime = rawMime.split(';')[0].trim() || 'audio/webm';
        const chunks = [...audioChunksRef.current];
        cleanupRecordingResources();

        if (shouldDiscard || chunks.length === 0) return;

        const audioBlob = new Blob(chunks, { type: baseMime });
        if (audioBlob.size < 400) {
          setVoiceError('Recording was too short. Speak clearly or type your answer.');
          return;
        }

        setIsTranscribingVoice(true);
        try {
          const dataUrl = await readBlobAsDataUrl(audioBlob);
          if (dataUrl.length > MAX_AUDIO_DATA_URL_LENGTH) {
            setVoiceError('Recording is too large. Record shorter segments or edit via keyboard.');
            return;
          }
          const transcript = await transcribeAudio(dataUrl);
          const cleaned = transcript.trim();
          if (!cleaned) {
            setVoiceError('No clear speech detected. Please speak closer to the mic or type directly.');
            return;
          }
          setAnswers((prev) => {
            const existing = (prev[targetQuestionIndex] ?? '').trim();
            return {
              ...prev,
              [targetQuestionIndex]: existing ? `${existing}\n${cleaned}` : cleaned,
            };
          });
        } catch (err) {
          setVoiceError(
            formatGeminiErrorMessage(
              err,
              'Could not transcribe audio. You can continue typing your answer.'
            )
          );
        } finally {
          setIsTranscribingVoice(false);
        }
      };

      recorder.start(250);
      setIsRecordingVoice(true);
      setRecordingSeconds(0);

      let elapsedSecs = 0;
      recordingTimerRef.current = window.setInterval(() => {
        elapsedSecs += 1;
        if (elapsedSecs >= MAX_RECORDING_SECONDS) {
          setRecordingSeconds(MAX_RECORDING_SECONDS);
          if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            mediaRecorderRef.current.stop();
          }
          return;
        }
        setRecordingSeconds(elapsedSecs);
      }, 1000);
    } catch {
      cleanupRecordingResources();
      setVoiceError('Microphone access was denied or unavailable. Type your answer directly.');
    }
  };

  const stopVoiceDictation = () => {
    discardRecordingRef.current = false;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupRecordingResources();
    }
  };

  const totalSavedQuestions = useMemo(
    () => quizSets.reduce((acc, q) => acc + q.questions.length, 0),
    [quizSets]
  );

  const latestScore = savedScores[0];

  const generationProgressPct =
    generationProgress && generationProgress.requestedCount > 0
      ? Math.min(
          100,
          Math.round((generationProgress.generatedCount / generationProgress.requestedCount) * 100)
        )
      : 0;

  // STAGE 0: SETUP
  if (!activeSet) {
    return (
      <div className="max-w-[1480px] mx-auto px-3.5 sm:px-6 md:px-8 py-4 sm:py-7 space-y-5">
        <PageHeader
          eyebrow="WBBSE Class 10 · Exam readiness"
          title="Mock exam"
          description="Build timed MCQ, mixed, written, or custom Madhyamik papers with post-submit AI evaluation."
          actions={
            <span className="inline-flex items-center rounded-full px-3 py-1.5 text-[10px] font-extrabold bg-[#FFF4E7] dark:bg-amber-500/15 text-[#C27A25] dark:text-amber-300">
              Timed exam simulation
            </span>
          }
        />

        {/* Navy Gradient Banner */}
        <section className="rounded-[18px] bg-gradient-to-br from-[#141F38] via-[#1D3156] to-[#2A467E] p-[18px] sm:p-[22px_23px] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-[20px] shadow-[0_14px_34px_rgba(22,39,68,0.16)]">
          <div>
            <div className="text-[9px] font-extrabold uppercase tracking-[1.25px] text-[#B9D0FF] mb-1">
              WBBSE Class 10 Madhyamik preparation
            </div>
            <h2 className="font-display text-[17px] sm:text-[19px] font-extrabold tracking-[-0.6px] mb-1">
              Practise under board-exam conditions.
            </h2>
            <p className="text-[10px] text-[#BDC9DF]">
              Generate up to 100 MCQ or written board questions and get detailed AI marking after submission.
            </p>
            <div className="flex flex-wrap gap-[24px] mt-[15px]">
              <div>
                <b className="block font-display text-[17px] font-extrabold tabular-nums">
                  {effectiveTotalQuestions} Qs · {formatMarksNumber(effectiveTotalMarks)} marks
                </b>
                <span className="text-[8px] text-[#BDC9DF]">Configured paper</span>
              </div>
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
                <span className="text-[8px] text-[#BDC9DF]">Saved papers ({totalSavedQuestions} Qs)</span>
              </div>
              {latestScore && (
                <div>
                  <b className="block font-display text-[17px] font-extrabold tabular-nums">
                    {latestScore.pct}%
                  </b>
                  <span className="text-[8px] text-[#BDC9DF]">Latest graded score</span>
                </div>
              )}
            </div>
          </div>
          <div className="hidden sm:flex w-14 h-14 rounded-2xl bg-white/10 border border-white/15 items-center justify-center shrink-0 opacity-85">
            <GraduationCap className="w-8 h-8 text-white" />
          </div>
        </section>

        {errorMessage && <ErrorBanner message={errorMessage} />}

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(270px,0.8fr)] gap-[15px] items-start">
          <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[16px] sm:p-[20px] shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white">
                Paper configuration
              </h2>
              <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[9px] font-extrabold bg-[#EDF2FF] dark:bg-blue-500/15 text-[#315FE8] dark:text-blue-300">
                Class 10 Madhyamik
              </span>
            </div>

            {/* Source Selector */}
            <div className="inline-flex rounded-[10px] bg-[#F4F6FA] dark:bg-[#0E1628] p-1 gap-1">
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => setSourceMode('subject')}
                className={cn(
                  'px-3 py-1.5 rounded-[7px] text-[11px] font-bold transition-colors',
                  sourceMode === 'subject'
                    ? 'bg-white dark:bg-[#162038] text-[#315FE8] dark:text-blue-400 shadow-xs'
                    : 'text-[#748097] dark:text-slate-400'
                )}
              >
                By subject &amp; chapter
              </button>
              <button
                type="button"
                disabled={isGenerating}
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
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {EXAM_SUBJECTS.map((subj) => {
                    const checked = selectedSubjects.includes(subj.id);
                    return (
                      <label
                        key={subj.id}
                        className={cn(
                          'border rounded-[12px] p-2.5 flex items-center gap-2.5 cursor-pointer transition-colors',
                          checked
                            ? 'border-[#315FE8] bg-[#F8FAFF] dark:bg-[#1D325E]/60'
                            : 'border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#0E1628]'
                        )}
                      >
                        <div
                          className={cn(
                            'w-[30px] h-[30px] rounded-[9px] flex items-center justify-center text-[10px] font-extrabold shrink-0',
                            subj.badgeBg
                          )}
                        >
                          {subj.short}
                        </div>
                        <div className="flex-1 min-w-0">
                          <b className="block text-[11px] font-bold text-[#172033] dark:text-white truncate">
                            {subj.id}
                          </b>
                          <span className="block text-[9px] text-[#748097] dark:text-slate-400 truncate">
                            {subj.desc}
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isGenerating}
                          onChange={() => toggleSubject(subj.id)}
                          className="accent-[#315FE8] w-4 h-4 shrink-0"
                        />
                      </label>
                    );
                  })}
                </div>

                <InputField
                  label="Specific Class 10 chapter or topic (optional)"
                  value={customTopic}
                  disabled={isGenerating}
                  onChange={(e) => setCustomTopic(e.target.value)}
                  placeholder="e.g. Quadratic Equations, Ohm's Law, Nervous System..."
                />
              </div>
            ) : (
              <SelectField
                label="Choose saved note or study sheet"
                value={selectedNoteId}
                disabled={isGenerating}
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

            {/* Exam Mode Selector */}
            <div className="space-y-2 pt-1">
              <span className="block text-[11px] font-extrabold uppercase tracking-wider text-[#566278] dark:text-slate-300">
                Exam mode
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="radiogroup" aria-label="Mock exam mode">
                {EXAM_MODE_OPTIONS.map((opt) => {
                  const selected = examMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={isGenerating}
                      onClick={() => setExamMode(opt.id)}
                      className={cn(
                        'text-left p-2.5 rounded-[11px] border transition-colors',
                        selected
                          ? 'bg-[#F1F5FF] dark:bg-[#1D325E] border-[#315FE8] text-[#1E3A8A] dark:text-blue-200'
                          : 'bg-[#FAFBFD] dark:bg-[#0E1628] border-[#E7EBF3] dark:border-[#24324D] text-[#4F5B72] dark:text-slate-300 hover:border-[#AEBFF5]'
                      )}
                    >
                      <span className="block text-xs font-extrabold">{opt.label}</span>
                      <span className="block text-[9px] opacity-80 mt-0.5">{opt.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Question Count OR Custom Breakdown */}
            {examMode !== 'custom' ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#566278] dark:text-slate-300">
                    Question count
                  </span>
                  <span className="text-[10px] font-semibold text-[#748097] dark:text-slate-400 tabular-nums">
                    {effectiveCounts.mcq > 0 ? `${effectiveCounts.mcq} MCQ` : ''}
                    {effectiveCounts.vsa > 0 ? `${effectiveCounts.mcq > 0 ? ' · ' : ''}${effectiveCounts.vsa} VSA` : ''}
                    {effectiveCounts.sa > 0 ? ` · ${effectiveCounts.sa} SA` : ''}
                    {effectiveCounts.la > 0 ? ` · ${effectiveCounts.la} LA` : ''}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="Mock exam question count">
                  {MOCK_EXAM_QUESTION_COUNTS.map((count) => {
                    const selected = questionCount === count;
                    return (
                      <button
                        key={count}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={isGenerating}
                        onClick={() => setQuestionCount(count)}
                        className={cn(
                          'min-h-[36px] rounded-[9px] text-xs font-extrabold tabular-nums border transition-colors',
                          selected
                            ? 'bg-[#315FE8] border-[#315FE8] text-white'
                            : 'bg-[#FAFBFD] dark:bg-[#0E1628] border-[#D9E0EC] dark:border-[#24324D] text-[#4F5B72] dark:text-slate-200 hover:border-[#8AA4F1]'
                        )}
                      >
                        {count}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="rounded-[12px] border border-[#E7EBF3] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628] p-3 space-y-2.5">
                <div className="flex items-center justify-between text-[11px] font-extrabold text-[#172033] dark:text-white">
                  <span>Custom question types &amp; marks</span>
                  <span
                    className={cn(
                      'tabular-nums',
                      effectiveTotalQuestions > 100 || effectiveTotalQuestions < 1
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-[#315FE8] dark:text-blue-400'
                    )}
                  >
                    {effectiveTotalQuestions} Qs · {formatMarksNumber(effectiveTotalMarks)} Marks
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(['mcq', 'vsa', 'sa', 'la'] as MockQuestionKind[]).map((kind) => (
                    <div
                      key={kind}
                      className="rounded-[10px] border border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#131C31] p-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="block text-[11px] font-extrabold text-[#172033] dark:text-white">
                          {QUESTION_KIND_LABELS[kind].short}
                        </span>
                        <span className="block text-[9px] text-[#748097] dark:text-slate-400 truncate">
                          {QUESTION_KIND_LABELS[kind].full}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <label className="text-[9px] text-[#748097] dark:text-slate-400">
                          Qs
                          <input
                            type="number"
                            min={0}
                            max={100}
                            disabled={isGenerating}
                            value={customCounts[kind]}
                            onChange={(e) => {
                              const nextVal = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                              setCustomCounts((prev) => ({ ...prev, [kind]: nextVal }));
                            }}
                            className="ml-1 w-12 px-1.5 py-1 rounded-[7px] border border-[#D9E0EC] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628] text-xs font-bold text-[#172033] dark:text-white tabular-nums"
                          />
                        </label>
                        <label className="text-[9px] text-[#748097] dark:text-slate-400">
                          Mks
                          <input
                            type="number"
                            min={0.5}
                            max={20}
                            step={0.5}
                            disabled={isGenerating}
                            value={customMarks[kind]}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setCustomMarks((prev) => ({
                                ...prev,
                                [kind]: Number.isFinite(val) && val >= 0.5 ? Math.min(20, val) : 1,
                              }));
                            }}
                            className="ml-1 w-12 px-1.5 py-1 rounded-[7px] border border-[#D9E0EC] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628] text-xs font-bold text-[#172033] dark:text-white tabular-nums"
                          />
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
                {effectiveTotalQuestions > 100 && (
                  <p className="text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                    Maximum total questions per paper is 100.
                  </p>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <SelectField
                label="Time limit"
                value={String(durationMinutes)}
                disabled={isGenerating}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
              >
                <option value="10">10 minutes</option>
                <option value="15">15 minutes</option>
                <option value="20">20 minutes</option>
                <option value="30">30 minutes</option>
                <option value="45">45 minutes</option>
                <option value="60">60 minutes</option>
                <option value="90">90 minutes</option>
                <option value="120">120 minutes</option>
                <option value="180">180 minutes (Full paper)</option>
              </SelectField>

              <div className="rounded-[10px] border border-[#E7EBF3] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628] px-3 py-2 flex flex-col justify-center">
                <span className="text-[9px] font-extrabold uppercase tracking-wider text-[#748097] dark:text-slate-400">
                  Paper summary
                </span>
                <span className="text-xs font-extrabold text-[#172033] dark:text-white tabular-nums mt-0.5">
                  {effectiveTotalQuestions} Questions · {formatMarksNumber(effectiveTotalMarks)} Marks
                </span>
              </div>
            </div>

            <PrimaryButton
              variant="brand"
              fullWidth
              onClick={() => void handleGenerate()}
              disabled={
                (sourceMode === 'note' && !selectedNoteId) ||
                !isOnline ||
                effectiveTotalQuestions < 1 ||
                effectiveTotalQuestions > 100
              }
              loading={isGenerating}
              loadingText={
                generationProgress
                  ? `Generating ${generationProgress.generatedCount}/${generationProgress.requestedCount}...`
                  : 'Preparing mock paper...'
              }
              leftIcon={!isOnline ? <WifiOff className="w-4 h-4" /> : undefined}
              className="!min-h-[40px] !text-xs !font-bold !bg-[#315FE8] hover:!bg-[#2448C7] !rounded-[10px]"
            >
              {!isOnline ? 'Offline — select saved paper below' : `Create ${effectiveTotalQuestions}-question mock paper →`}
            </PrimaryButton>

            {isGenerating && generationProgress && (
              <div
                aria-live="polite"
                className="rounded-[12px] border border-[#DCE5FD] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#0E1628] p-3 space-y-2"
              >
                <div className="flex items-center justify-between text-[11px] font-bold text-[#172033] dark:text-slate-100">
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <Loader2 className="w-3.5 h-3.5 text-[#315FE8] animate-spin" />
                    Generating questions: {generationProgress.generatedCount} /{' '}
                    {generationProgress.requestedCount}
                  </span>
                  <span className="text-[#315FE8] dark:text-blue-400 tabular-nums">
                    {generationProgress.completedBatches === 0
                      ? `Batch 1 of ${generationProgress.totalBatches} running`
                      : `Batch ${generationProgress.completedBatches} of ${generationProgress.totalBatches} completed`}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[#E3E9F5] dark:bg-[#1E2B45] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#315FE8] transition-all duration-300"
                    style={{ width: `${Math.max(6, generationProgressPct)}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          <aside className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[16px] sm:p-[18px] shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-3.5">
            <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white">
              How Madhyamik Mock Exams work
            </h2>
            <div className="space-y-2">
              <div className="flex items-start gap-[11px] p-[11px] rounded-[12px] border border-[#E7EBF3] dark:border-[#24324D]">
                <span className="w-[26px] h-[26px] rounded-[8px] bg-[#EDF2FF] text-[#315FE8] font-extrabold text-xs flex items-center justify-center shrink-0">
                  1
                </span>
                <div>
                  <b className="block text-[11px] font-bold text-[#172033] dark:text-white">
                    Choose MCQ, Mixed, Written, or Custom
                  </b>
                  <span className="text-[10px] text-[#748097] dark:text-slate-400">
                    Combine VSA (1m), SA (2m), LA (5m), and MCQs up to 100 questions.
                  </span>
                </div>
              </div>
              <div className="flex items-start gap-[11px] p-[11px] rounded-[12px] border border-[#E7EBF3] dark:border-[#24324D]">
                <span className="w-[26px] h-[26px] rounded-[8px] bg-[#EDF2FF] text-[#315FE8] font-extrabold text-xs flex items-center justify-center shrink-0">
                  2
                </span>
                <div>
                  <b className="block text-[11px] font-bold text-[#172033] dark:text-white">
                    Write or dictate answers under timer
                  </b>
                  <span className="text-[10px] text-[#748097] dark:text-slate-400">
                    Type written answers or use voice-to-text, edit freely, and flag items to revisit.
                  </span>
                </div>
              </div>
              <div className="flex items-start gap-[11px] p-[11px] rounded-[12px] border border-[#E7EBF3] dark:border-[#24324D]">
                <span className="w-[26px] h-[26px] rounded-[8px] bg-[#E9F6F1] text-[#187B62] font-extrabold text-xs flex items-center justify-center shrink-0">
                  3
                </span>
                <div>
                  <b className="block text-[11px] font-bold text-[#172033] dark:text-white">
                    Post-submission AI marking
                  </b>
                  <span className="text-[10px] text-[#748097] dark:text-slate-400">
                    After submission, AI checks written answers against board model answers &amp; key points.
                  </span>
                </div>
              </div>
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
                const draft = examDrafts[set.id];
                const draftAnsweredCount = draft
                  ? Object.values(draft.answers).filter((v) => v.trim().length > 0).length
                  : 0;
                const paperTotalMarks =
                  set.totalMarks ??
                  set.questions.reduce((acc, q) => acc + getQuestionMarks(q), 0);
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
                        setWrittenEvaluations({});
                        setWrittenEvalError(null);
                        setGenerationNotice(null);
                        if (set.durationMinutes) setDurationMinutes(set.durationMinutes);
                        setPhase('instructions');
                      }}
                      className="flex-1 min-w-0 p-4 text-left space-y-2 rounded-l-[18px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/40"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-display font-bold text-sm text-[#172033] dark:text-slate-100 line-clamp-2">
                          {set.title}
                        </h4>
                        {draft ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[#EDF2FF] dark:bg-blue-500/20 text-[#315FE8] dark:text-blue-300 shrink-0 tabular-nums">
                            Resume
                          </span>
                        ) : (
                          previousScore && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[#E9F6F1] dark:bg-emerald-500/15 text-[#187B62] dark:text-emerald-300 shrink-0 tabular-nums">
                              {previousScore.pendingWrittenCount && previousScore.pendingWrittenCount > 0
                                ? 'Pending'
                                : `${previousScore.pct}%`}
                            </span>
                          )
                        )}
                      </div>
                      <p className="text-xs text-[#748097] dark:text-slate-400 tabular-nums">
                        {draft
                          ? `${draftAnsweredCount}/${set.questions.length} answered · ${formatTimer(Math.max(0, draft.secondsRemaining))} left`
                          : `${set.questions.length} question${set.questions.length === 1 ? '' : 's'} · ${formatMarksNumber(paperTotalMarks)} marks${set.examMode ? ` · ${set.examMode.toUpperCase()}` : ''}`}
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

  // STAGE 1: EXAM INSTRUCTIONS
  if (phase === 'instructions') {
    const paperMarks =
      activeSet.totalMarks ??
      activeSet.questions.reduce((acc, q) => acc + getQuestionMarks(q), 0);
    const countsByKind = activeSet.questions.reduce(
      (acc, q) => {
        const k = getQuestionKind(q);
        acc[k] += 1;
        return acc;
      },
      { mcq: 0, vsa: 0, sa: 0, la: 0 } as TypeCountMap
    );
    const hasWrittenQuestions =
      countsByKind.vsa > 0 || countsByKind.sa > 0 || countsByKind.la > 0;

    return (
      <div className="max-w-3xl mx-auto px-3.5 sm:px-6 py-6 sm:py-10 space-y-5">
        <button
          type="button"
          onClick={() => {
            setCurrentSetId(null);
            setActiveQuizSetId(null);
            setGenerationNotice(null);
            setPhase('setup');
          }}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#748097] dark:text-slate-400 hover:text-[#172033] dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to papers</span>
        </button>

        {generationNotice && (
          <div className="rounded-[12px] border border-amber-300/70 dark:border-amber-500/40 bg-[#FFF8EB] dark:bg-amber-500/10 px-4 py-3 flex items-start gap-2.5 text-xs text-[#9A5B13] dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{generationNotice}</span>
          </div>
        )}

        <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[20px] p-6 sm:p-8 shadow-[0_14px_42px_rgba(25,41,74,0.07)] space-y-6">
          <div className="space-y-1.5">
            <span className="inline-flex items-center rounded-full px-3 py-1 text-[10px] font-extrabold bg-[#EDF2FF] dark:bg-blue-500/15 text-[#315FE8] dark:text-blue-300">
              Exam instructions · {activeSet.examMode ? activeSet.examMode.toUpperCase() : 'MOCK'}
            </span>
            <h1 className="font-display text-2xl sm:text-[26px] font-extrabold text-[#172033] dark:text-white tracking-tight">
              {activeSet.title}
            </h1>
            <p className="text-xs sm:text-sm text-[#748097] dark:text-slate-400">
              Review the paper details before starting the countdown timer.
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
                {formatMarksNumber(paperMarks)}
              </b>
              <span className="text-[10px] text-[#748097] dark:text-slate-400">Total marks</span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {(['mcq', 'vsa', 'sa', 'la'] as MockQuestionKind[])
              .filter((k) => countsByKind[k] > 0)
              .map((k) => (
                <span
                  key={k}
                  className="px-2.5 py-1 rounded-[8px] border border-[#E7EBF3] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628] text-[11px] font-bold text-[#4F5B72] dark:text-slate-300 tabular-nums"
                >
                  {countsByKind[k]} {QUESTION_KIND_LABELS[k].short} ({QUESTION_KIND_LABELS[k].full})
                </span>
              ))}
          </div>

          <ul className="space-y-2 text-xs sm:text-sm text-[#566177] dark:text-slate-300 list-disc pl-5">
            {countsByKind.mcq > 0 && (
              <li>Multiple-choice questions are checked automatically upon submission.</li>
            )}
            {hasWrittenQuestions && (
              <li>
                Written answers (VSA, SA, LA) can be typed or dictated by voice and are evaluated by AI only after you submit the exam.
              </li>
            )}
            <li>Use the question navigator to jump across questions or flag items for review.</li>
            <li>The paper submits automatically when the timer reaches 00:00.</li>
          </ul>

          {(() => {
            const activeDraft = examDrafts[activeSet.id];
            const draftAnswered = activeDraft
              ? Object.values(activeDraft.answers).filter((v) => v.trim().length > 0).length
              : 0;

            return (
              <div className="space-y-4 pt-2 border-t border-[#E7EBF3] dark:border-[#24324D]">
                {activeDraft && (
                  <div className="rounded-[12px] bg-[#F1F5FF] dark:bg-blue-500/15 border border-[#8AA4F1]/50 dark:border-blue-500/30 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs text-[#294DBD] dark:text-blue-200 space-y-0.5">
                      <p className="font-extrabold">In-progress attempt saved</p>
                      <p className="opacity-90 tabular-nums">
                        {draftAnswered} of {activeSet.questions.length} answered ·{' '}
                        {formatTimer(Math.max(10, activeDraft.secondsRemaining))} remaining
                      </p>
                    </div>
                    <PrimaryButton
                      variant="brand"
                      onClick={resumeSavedExam}
                      className="w-full sm:w-auto !bg-[#315FE8] hover:!bg-[#2448C7] !rounded-[10px]"
                    >
                      Resume exam →
                    </PrimaryButton>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="w-full sm:w-52">
                    <SelectField
                      label={activeDraft ? 'Duration (for fresh start)' : 'Adjust duration'}
                      value={String(durationMinutes)}
                      onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    >
                      <option value="10">10 minutes</option>
                      <option value="15">15 minutes</option>
                      <option value="20">20 minutes</option>
                      <option value="30">30 minutes</option>
                      <option value="45">45 minutes</option>
                      <option value="60">60 minutes</option>
                      <option value="90">90 minutes</option>
                      <option value="120">120 minutes</option>
                      <option value="180">180 minutes</option>
                    </SelectField>
                  </div>
                  {activeDraft ? (
                    <SecondaryButton
                      leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                      onClick={startTimedExam}
                      className="w-full sm:w-auto !rounded-[10px]"
                    >
                      Start fresh
                    </SecondaryButton>
                  ) : (
                    <PrimaryButton
                      variant="brand"
                      onClick={startTimedExam}
                      className="w-full sm:w-auto !bg-[#315FE8] hover:!bg-[#2448C7] !rounded-[10px]"
                    >
                      Begin timed exam →
                    </PrimaryButton>
                  )}
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    );
  }

  // STAGE 2: LIVE TIMED EXAM
  if (phase === 'taking') {
    const safeQIndex = Math.min(currentQIndex, Math.max(0, activeSet.questions.length - 1));
    const currentQuestion = activeSet.questions[safeQIndex];
    const currentKind = getQuestionKind(currentQuestion);
    const currentMarks = getQuestionMarks(currentQuestion);
    const currentValue = answers[safeQIndex] ?? '';

    const answeredCount = activeSet.questions.filter((_, idx) =>
      Boolean((answers[idx] ?? '').trim())
    ).length;
    const unansweredCount = Math.max(0, activeSet.questions.length - answeredCount);
    const isLowTime = secondsRemaining <= 120;
    const isFlagged = flaggedIndices.includes(safeQIndex);

    return (
      <div className="max-w-[1480px] mx-auto px-3.5 sm:px-6 md:px-8 py-4 sm:py-6 space-y-4">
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

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_270px] gap-4 items-start">
          {/* Active Question Card */}
          <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-4 sm:p-6 shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#8C96A8] tabular-nums">
                  Question {safeQIndex + 1} of {activeSet.questions.length}
                </span>
                <span className="px-2 py-0.5 rounded-[6px] bg-[#EDF2FF] dark:bg-blue-500/15 text-[#315FE8] dark:text-blue-300 text-[10px] font-extrabold">
                  {QUESTION_KIND_LABELS[currentKind].short}
                </span>
                <span className="px-2 py-0.5 rounded-[6px] bg-[#E9F6F1] dark:bg-emerald-500/15 text-[#187B62] dark:text-emerald-300 text-[10px] font-extrabold tabular-nums">
                  {formatMarksNumber(currentMarks)} mark{currentMarks === 1 ? '' : 's'}
                </span>
                {currentQuestion.topic && (
                  <span className="text-[10px] font-semibold text-[#748097] dark:text-slate-400">
                    · {currentQuestion.topic}
                  </span>
                )}
              </div>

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

            {currentKind === 'mcq' ? (
              <div className="space-y-2.5" role="radiogroup" aria-label={`Question ${safeQIndex + 1}`}>
                {currentQuestion.options.map((option, oIndex) => {
                  const isSelected = currentValue === option;
                  return (
                    <button
                      key={oIndex}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() => handleAnswerChange(safeQIndex, option)}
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
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-[#566278] dark:text-slate-300">
                    {currentKind === 'vsa'
                      ? 'Write a concise 1–2 sentence answer'
                      : currentKind === 'sa'
                        ? 'Write key points clearly (short answer)'
                        : 'Write a detailed structured answer with steps/examples'}
                  </span>
                  <div className="flex items-center gap-2">
                    {isRecordingVoice ? (
                      <button
                        type="button"
                        onClick={stopVoiceDictation}
                        className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-[9px] bg-[#FFF0F2] dark:bg-rose-500/20 border border-rose-300 dark:border-rose-500/50 text-[#C94D5B] dark:text-rose-200 text-xs font-bold"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span className="tabular-nums">
                          Stop ({formatTimer(recordingSeconds)})
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isTranscribingVoice}
                        onClick={() => void startVoiceDictation(safeQIndex)}
                        className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-[9px] border border-[#D9E0EC] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628] hover:border-[#315FE8] text-xs font-bold text-[#315FE8] dark:text-blue-400 transition-colors disabled:opacity-50"
                      >
                        {isTranscribingVoice ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Mic className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {isTranscribingVoice ? 'Transcribing...' : 'Dictate answer'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {voiceError && (
                  <p className="text-[11px] font-medium text-[#C94D5B] dark:text-rose-300 bg-[#FFF0F2] dark:bg-rose-500/10 rounded-[9px] px-3 py-2">
                    {voiceError}
                  </p>
                )}

                <textarea
                  value={currentValue}
                  onChange={(e) => handleAnswerChange(safeQIndex, e.target.value)}
                  placeholder={
                    currentKind === 'vsa'
                      ? 'Type or dictate your crisp answer...'
                      : currentKind === 'sa'
                        ? 'Type or dictate your short answer...'
                        : 'Type or dictate your complete long answer...'
                  }
                  className={cn(
                    'w-full p-3.5 rounded-[12px] border border-[#D9E0EC] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628] text-sm text-[#172033] dark:text-slate-100 placeholder:text-[#9AA4B5] dark:placeholder:text-slate-500 outline-none focus:bg-white dark:focus:bg-[#131C31] focus:border-[#315FE8] focus:ring-2 focus:ring-[#315FE8]/15 resize-y',
                    currentKind === 'vsa'
                      ? 'min-h-[80px]'
                      : currentKind === 'sa'
                        ? 'min-h-[135px]'
                        : 'min-h-[210px]'
                  )}
                />
                <div className="flex items-center justify-between text-[10px] text-[#748097] dark:text-slate-400">
                  <span>Voice transcripts are appended above — edit freely before submitting.</span>
                  <span className="tabular-nums">{currentValue.length} chars</span>
                </div>
              </div>
            )}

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

          {/* Question Navigator Sidebar */}
          <aside className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-4 shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-extrabold text-[#172033] dark:text-white">
                Question navigator
              </h3>
              <span className="text-[11px] font-bold text-[#315FE8] tabular-nums">
                {answeredCount}/{activeSet.questions.length}
              </span>
            </div>

            <div className="grid grid-cols-5 sm:grid-cols-8 lg:grid-cols-5 gap-2 max-h-[260px] overflow-y-auto pr-0.5">
              {activeSet.questions.map((q, idx) => {
                const answered = Boolean((answers[idx] ?? '').trim());
                const flagged = flaggedIndices.includes(idx);
                const isCurrent = idx === safeQIndex;
                const qKind = getQuestionKind(q);
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setCurrentQIndex(idx)}
                    aria-label={`Jump to question ${idx + 1} (${qKind.toUpperCase()})`}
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
              ? `You still have ${unansweredCount} unanswered question${unansweredCount === 1 ? '' : 's'}. Submit paper now for scoring and AI evaluation?`
              : 'All questions answered. Submit paper now for scoring and AI evaluation?'
          }
          confirmLabel="Submit paper"
          tone="primary"
        />
      </div>
    );
  }

  // STAGE 3: ADVANCED RESULTS & PERFORMANCE ANALYSIS
  const perf = computeExamPerformanceSummary({
    questions: activeSet.questions,
    answers,
    writtenEvaluations,
  });

  const filteredQuestionsWithIndex = activeSet.questions
    .map((q, qIndex) => ({ q, qIndex }))
    .filter(({ q, qIndex }) => {
      const kind = getQuestionKind(q);
      if (reviewFilter === 'mcq') return kind === 'mcq';
      if (reviewFilter === 'written') return kind !== 'mcq';
      if (reviewFilter === 'attention') {
        const userAns = (answers[qIndex] ?? '').trim();
        if (!userAns) return true;
        if (kind === 'mcq') return !isMcqAnswerCorrect(q, answers[qIndex]);
        const ev = writtenEvaluations[qIndex];
        const maxM = getQuestionMarks(q);
        if (!ev || ev.status === 'pending_review') return true;
        return ev.awardedMarks < maxM * 0.6;
      }
      return true;
    });

  return (
    <div className="max-w-5xl mx-auto px-3.5 sm:px-6 md:px-8 py-4 sm:py-7 space-y-5" ref={contentRef}>
      {/* Action Header */}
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
          <span>New mock exam</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <SecondaryButton
            onClick={() => {
              setReviewFilter('all');
              reviewSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className="!min-h-[36px] !rounded-[10px] !px-3 !text-xs !font-bold"
          >
            Review all answers
          </SecondaryButton>
          <SecondaryButton
            leftIcon={<Download className="w-3.5 h-3.5" />}
            onClick={downloadPDF}
            className="!min-h-[36px] !rounded-[10px] !px-3 !text-xs !font-bold"
          >
            Download PDF
          </SecondaryButton>
          <SecondaryButton
            leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
            onClick={startTimedExam}
            className="!min-h-[36px] !rounded-[10px] !px-3 !text-xs !font-bold"
          >
            Retake exam
          </SecondaryButton>
          <PrimaryButton
            variant="brand"
            leftIcon={<Plus className="w-3.5 h-3.5" />}
            onClick={() => {
              setCurrentSetId(null);
              setActiveQuizSetId(null);
              setPhase('setup');
            }}
            className="!min-h-[36px] !rounded-[10px] !px-3.5 !text-xs !font-bold !bg-[#315FE8] hover:!bg-[#2448C7]"
          >
            Start new exam
          </PrimaryButton>
        </div>
      </div>

      {/* Written Evaluation Status Banner */}
      {isEvaluatingWritten && (
        <div className="rounded-[14px] border border-[#DCE5FD] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#131C31] px-4 py-3 flex items-center gap-3 text-xs font-bold text-[#172033] dark:text-slate-100">
          <Loader2 className="w-4 h-4 text-[#315FE8] animate-spin shrink-0" />
          <span>Evaluating written answers with WBBSE Class 10 Madhyamik marking criteria...</span>
        </div>
      )}

      {!isEvaluatingWritten && perf.writtenPendingCount > 0 && (
        <div className="rounded-[14px] border border-amber-300/70 dark:border-amber-500/40 bg-[#FFF8EB] dark:bg-amber-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#9A5B13] dark:text-amber-200">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {writtenEvalError ||
                `${perf.writtenPendingCount} written question(s) are marked Pending Review because AI evaluation did not finish.`}
            </span>
          </div>
          <SecondaryButton
            leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
            onClick={() => void triggerWrittenEvaluation(activeSet, answers)}
            disabled={!isOnline}
            className="!min-h-[32px] !rounded-[8px] !px-3 !text-[11px] !font-bold shrink-0"
          >
            Retry AI evaluation
          </SecondaryButton>
        </div>
      )}

      {/* Results Hero Banner */}
      <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[20px] p-5 sm:p-7 shadow-[0_14px_42px_rgba(25,41,74,0.07)] flex flex-col sm:flex-row sm:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-extrabold bg-[#E9F6F1] dark:bg-emerald-500/15 text-[#187B62] dark:text-emerald-300">
            <Award className="w-3.5 h-3.5" />
            Performance analysis
          </span>
          <h1 className="font-display text-2xl sm:text-[26px] font-extrabold text-[#172033] dark:text-white tracking-tight">
            {activeSet.title}
          </h1>
          <p className="text-xs text-[#748097] dark:text-slate-400 tabular-nums">
            Time taken: {formatTimer(elapsedSeconds)} ·{' '}
            {perf.hasPendingWrittenReview
              ? `Graded accuracy ${perf.accuracyPct}% (excluding pending written items)`
              : `Overall accuracy ${perf.accuracyPct}%`}
          </p>
        </div>

        <div className="rounded-[16px] bg-[#FAFBFD] dark:bg-[#0E1628] border border-[#E7EBF3] dark:border-[#24324D] px-6 py-4 text-center shrink-0">
          <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#748097] dark:text-slate-400">
            {perf.hasPendingWrittenReview ? 'Graded marks so far' : 'Total marks obtained'}
          </span>
          <strong className="font-display text-3xl font-extrabold text-[#315FE8] dark:text-blue-400 tabular-nums">
            {formatMarksNumber(perf.obtainedMarks)}{' '}
            <span className="text-lg text-[#94A3B8] font-semibold">
              / {formatMarksNumber(perf.totalMarks)}
            </span>
          </strong>
        </div>
      </div>

      {/* Key Metrics Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[14px] p-3.5">
          <span className="block text-[10px] font-bold uppercase text-[#748097] dark:text-slate-400">
            MCQ Score
          </span>
          <b className="block font-display text-lg font-extrabold text-[#172033] dark:text-white mt-0.5 tabular-nums">
            {perf.mcqTotalCount > 0
              ? `${formatMarksNumber(perf.mcqObtainedMarks)} / ${formatMarksNumber(perf.mcqTotalMarks)}`
              : 'N/A'}
          </b>
          {perf.mcqTotalCount > 0 && (
            <span className="text-[10px] text-[#748097] dark:text-slate-400 tabular-nums">
              {perf.mcqCorrectCount} correct · {perf.mcqIncorrectCount} wrong
            </span>
          )}
        </div>

        <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[14px] p-3.5">
          <span className="block text-[10px] font-bold uppercase text-[#748097] dark:text-slate-400">
            Written Score
          </span>
          <b className="block font-display text-lg font-extrabold text-[#172033] dark:text-white mt-0.5 tabular-nums">
            {perf.writtenTotalCount === 0
              ? 'N/A'
              : perf.writtenPendingCount > 0 && perf.writtenEvaluatedCount === 0
                ? 'Pending Review'
                : `${formatMarksNumber(perf.writtenObtainedMarks)} / ${formatMarksNumber(perf.writtenTotalMarks)}`}
          </b>
          {perf.writtenTotalCount > 0 && (
            <span className="text-[10px] text-[#748097] dark:text-slate-400 tabular-nums">
              {perf.writtenEvaluatedCount} graded · {perf.writtenPendingCount} pending
            </span>
          )}
        </div>

        <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[14px] p-3.5">
          <span className="block text-[10px] font-bold uppercase text-[#748097] dark:text-slate-400">
            Completion
          </span>
          <b className="block font-display text-lg font-extrabold text-[#172033] dark:text-white mt-0.5 tabular-nums">
            {perf.answeredCount} / {perf.totalQuestions}
          </b>
          <span className="text-[10px] text-[#748097] dark:text-slate-400 tabular-nums">
            {perf.unansweredCount} unanswered
          </span>
        </div>

        <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[14px] p-3.5">
          <span className="block text-[10px] font-bold uppercase text-[#748097] dark:text-slate-400">
            Accuracy &amp; Time
          </span>
          <b className="block font-display text-lg font-extrabold text-[#315FE8] dark:text-blue-400 mt-0.5 tabular-nums">
            {perf.accuracyPct}%
          </b>
          <span className="text-[10px] text-[#748097] dark:text-slate-400 tabular-nums">
            {formatTimer(elapsedSeconds)} spent
          </span>
        </div>
      </div>

      {/* Type-wise and Topic-wise Breakdown */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[16px] p-4 space-y-3">
          <h3 className="font-display text-sm font-extrabold text-[#172033] dark:text-white">
            Question-type performance
          </h3>
          <div className="space-y-2">
            {perf.typeBreakdown.map((tb) => {
              const pct =
                tb.totalMarks > 0 ? Math.round((tb.obtainedMarks / tb.totalMarks) * 100) : 0;
              return (
                <div key={tb.kind} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#172033] dark:text-slate-200">
                      {tb.label} ({tb.count})
                    </span>
                    <span className="font-bold text-[#315FE8] dark:text-blue-400 tabular-nums">
                      {tb.pendingCount === tb.count
                        ? 'Pending Review'
                        : `${formatMarksNumber(tb.obtainedMarks)} / ${formatMarksNumber(tb.totalMarks)}`}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#EDF0F6] dark:bg-[#1E2B45] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#315FE8]"
                      style={{ width: `${tb.pendingCount === tb.count ? 0 : pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[16px] p-4 space-y-3">
          <h3 className="font-display text-sm font-extrabold text-[#172033] dark:text-white">
            Topic-wise performance
          </h3>
          <div className="space-y-2 max-h-[210px] overflow-y-auto pr-1">
            {perf.topicBreakdown.map((topic) => (
              <div key={topic.topic} className="space-y-1">
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="font-bold text-[#172033] dark:text-slate-200 truncate">
                    {topic.topic} ({topic.count})
                  </span>
                  <span className="font-bold text-[#187B62] dark:text-emerald-400 tabular-nums shrink-0">
                    {topic.pendingCount === topic.count
                      ? 'Pending'
                      : `${formatMarksNumber(topic.obtainedMarks)}/${formatMarksNumber(topic.totalMarks)} (${topic.pct}%)`}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[#EDF0F6] dark:bg-[#1E2B45] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#187B62]"
                    style={{ width: `${topic.pendingCount === topic.count ? 0 : topic.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Detailed Answer Review & AI Written Evaluations */}
      <div className="space-y-3.5" ref={reviewSectionRef}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionHeader
            title="Answer review & AI feedback"
            meta={`${filteredQuestionsWithIndex.length} of ${activeSet.questions.length}`}
          />
          <div className="flex flex-wrap gap-1.5 print:hidden">
            {(
              [
                { id: 'all', label: 'All' },
                ...(perf.mcqTotalCount > 0 ? [{ id: 'mcq' as const, label: 'MCQ' }] : []),
                ...(perf.writtenTotalCount > 0 ? [{ id: 'written' as const, label: 'Written' }] : []),
                { id: 'attention', label: 'Needs review' },
              ] as Array<{ id: ReviewFilter; label: string }>
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setReviewFilter(f.id)}
                className={cn(
                  'px-3 py-1 rounded-[8px] text-[11px] font-bold border transition-colors',
                  reviewFilter === f.id
                    ? 'bg-[#315FE8] border-[#315FE8] text-white'
                    : 'bg-white dark:bg-[#131C31] border-[#E7EBF3] dark:border-[#24324D] text-[#566278] dark:text-slate-300'
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {filteredQuestionsWithIndex.map(({ q, qIndex }: { q: MCQ; qIndex: number }) => {
          const kind = getQuestionKind(q);
          const marks = getQuestionMarks(q);
          const userAns = answers[qIndex] ?? '';
          const evaluation = writtenEvaluations[qIndex];
          const modelAnswer = getModelAnswerText(q);

          return (
            <div
              key={qIndex}
              className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[16px] p-4 sm:p-5 shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[#8C96A8] font-mono text-xs font-bold tabular-nums">
                    {String(qIndex + 1).padStart(2, '0')}.
                  </span>
                  <span className="px-2 py-0.5 rounded-[6px] bg-[#EDF2FF] dark:bg-blue-500/15 text-[#315FE8] dark:text-blue-300 text-[10px] font-extrabold">
                    {QUESTION_KIND_LABELS[kind].short}
                  </span>
                  {q.topic && (
                    <span className="text-[10px] font-semibold text-[#748097] dark:text-slate-400">
                      {q.topic}
                    </span>
                  )}
                </div>

                {kind === 'mcq' ? (
                  <span
                    className={cn(
                      'px-2.5 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums',
                      isMcqAnswerCorrect(q, userAns)
                        ? 'bg-[#E9F6F1] text-[#187B62] dark:bg-emerald-500/15 dark:text-emerald-300'
                        : 'bg-[#FFF0F2] text-[#B64450] dark:bg-rose-500/15 dark:text-rose-300'
                    )}
                  >
                    {isMcqAnswerCorrect(q, userAns) ? `${marks} / ${marks}` : `0 / ${marks}`} marks
                  </span>
                ) : evaluation?.status === 'evaluated' ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-[#EDF2FF] text-[#315FE8] dark:bg-blue-500/15 dark:text-blue-300 tabular-nums">
                    {formatMarksNumber(evaluation.awardedMarks)} / {formatMarksNumber(marks)} marks
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-[#FFF4E7] text-[#C27A25] dark:bg-amber-500/15 dark:text-amber-300">
                    Pending Review ({formatMarksNumber(marks)} marks)
                  </span>
                )}
              </div>

              <h3 className="font-display text-sm sm:text-base font-extrabold text-[#172033] dark:text-slate-100 leading-snug">
                <MathContent variant="inline">{q.question}</MathContent>
              </h3>

              {kind === 'mcq' ? (
                <>
                  <div className="grid gap-2">
                    {q.options.map((option, oIndex) => {
                      const isSelected = userAns === option;
                      const isCorrect = isCorrectMcqChoice(option, q.correctAnswer, oIndex);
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
                </>
              ) : (
                <div className="space-y-2.5">
                  <div className="p-3 rounded-[10px] bg-[#FAFBFD] dark:bg-[#0E1628] border border-[#E7EBF3] dark:border-[#24324D] text-xs space-y-1">
                    <b className="block text-[10px] uppercase tracking-wider text-[#748097] dark:text-slate-400">
                      Your Answer
                    </b>
                    <p className="text-[#172033] dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                      {userAns.trim() ? userAns : 'No answer provided.'}
                    </p>
                  </div>

                  <div className="p-3 rounded-[10px] bg-[#EFF8F3] dark:bg-emerald-500/10 border border-[#82C5A5]/60 dark:border-emerald-500/30 text-xs space-y-1">
                    <b className="block text-[10px] uppercase tracking-wider text-[#187B62] dark:text-emerald-300">
                      Model Answer
                    </b>
                    <div className="text-[#172033] dark:text-slate-100 leading-relaxed">
                      <MathContent variant="inline">{modelAnswer}</MathContent>
                    </div>
                    {q.explanation && (
                      <p className="text-[11px] text-[#367C68] dark:text-emerald-200/90 pt-1">
                        <b>Marking points: </b>
                        <MathContent variant="inline">{q.explanation}</MathContent>
                      </p>
                    )}
                  </div>

                  <div
                    className={cn(
                      'p-3.5 rounded-[10px] border-l-[3px] text-xs space-y-1.5',
                      evaluation?.status === 'evaluated'
                        ? 'bg-[#F7F9FD] dark:bg-[#0E1628] border-[#315FE8] text-[#566278] dark:text-slate-300'
                        : 'bg-[#FFF8EB] dark:bg-amber-500/10 border-amber-400 text-[#9A5B13] dark:text-amber-200'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <b className="text-[#172033] dark:text-slate-100">
                        AI Evaluation
                      </b>
                      <span className="font-extrabold tabular-nums">
                        {evaluation?.status === 'evaluated'
                          ? `${formatMarksNumber(evaluation.awardedMarks)} / ${formatMarksNumber(marks)} marks`
                          : 'Pending Review'}
                      </span>
                    </div>
                    <p>{evaluation?.feedback || 'Evaluation pending.'}</p>
                    {evaluation?.missingKeyPoints && evaluation.missingKeyPoints.length > 0 && (
                      <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                        {evaluation.missingKeyPoints.map((pt, pIdx) => (
                          <li key={pIdx}>
                            <b>Missing point:</b> {pt}
                          </li>
                        ))}
                      </ul>
                    )}
                    {evaluation?.suggestedImprovement && (
                      <p className="text-[11px]">
                        <b>Tip:</b> {evaluation.suggestedImprovement}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
