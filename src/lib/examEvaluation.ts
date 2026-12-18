import { normalizeComparableAnswer } from './mathText';
import type {
  WrittenEvaluationRequestItem,
  WrittenEvaluationResponse,
} from './gemini';
import type {
  MCQ,
  MockExamMode,
  MockQuestionKind,
  WrittenQuestionEvaluation,
} from '../store/useStore';

export const KIND_DEFAULT_MARKS: Record<MockQuestionKind, number> = {
  mcq: 1,
  vsa: 1,
  sa: 2,
  la: 5,
};

export const QUESTION_KIND_LABELS: Record<MockQuestionKind, { short: string; full: string }> = {
  mcq: { short: 'MCQ', full: 'Multiple Choice' },
  vsa: { short: 'VSA', full: 'Very Short Answer' },
  sa: { short: 'SA', full: 'Short Answer' },
  la: { short: 'LA', full: 'Long Answer' },
};

export interface ExamScoreRecord {
  quizId: string;
  title: string;
  score: number;
  total: number;
  pct: number;
  date: string;
  obtainedMarks?: number;
  totalMarks?: number;
  mcqMarks?: number;
  writtenMarks?: number;
  pendingWrittenCount?: number;
  examMode?: MockExamMode;
}

export function getQuestionKind(q: MCQ): MockQuestionKind {
  if (q.kind === 'mcq' || q.kind === 'vsa' || q.kind === 'sa' || q.kind === 'la') {
    return q.kind;
  }
  return Array.isArray(q.options) && q.options.length > 0 ? 'mcq' : 'sa';
}

export function getQuestionMarks(q: MCQ): number {
  if (typeof q.marks === 'number' && Number.isFinite(q.marks) && q.marks > 0) {
    return q.marks;
  }
  return KIND_DEFAULT_MARKS[getQuestionKind(q)];
}

export function getModelAnswerText(q: MCQ): string {
  return (q.modelAnswer || q.correctAnswer || '').trim();
}

export function isCorrectMcqChoice(
  option: string,
  correctAnswer: string,
  oIndex: number
): boolean {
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
}

export function isMcqAnswerCorrect(q: MCQ, selectedAnswer: string | undefined): boolean {
  if (!selectedAnswer || !selectedAnswer.trim()) return false;
  if (!Array.isArray(q.options) || q.options.length === 0) return false;
  const oIdx = q.options.findIndex((o) => o === selectedAnswer);
  if (oIdx < 0) return false;
  return isCorrectMcqChoice(selectedAnswer, q.correctAnswer, oIdx);
}

export interface TypeBreakdownItem {
  kind: MockQuestionKind;
  label: string;
  count: number;
  totalMarks: number;
  obtainedMarks: number;
  pendingCount: number;
}

export interface TopicBreakdownItem {
  topic: string;
  count: number;
  totalMarks: number;
  obtainedMarks: number;
  pendingCount: number;
  pct: number;
}

export interface ExamPerformanceSummary {
  totalQuestions: number;
  totalMarks: number;
  obtainedMarks: number;
  gradedMarksTotal: number;
  accuracyPct: number;
  answeredCount: number;
  unansweredCount: number;
  mcqTotalCount: number;
  mcqTotalMarks: number;
  mcqObtainedMarks: number;
  mcqCorrectCount: number;
  mcqIncorrectCount: number;
  mcqUnansweredCount: number;
  writtenTotalCount: number;
  writtenTotalMarks: number;
  writtenObtainedMarks: number;
  writtenEvaluatedCount: number;
  writtenPendingCount: number;
  writtenUnansweredCount: number;
  hasPendingWrittenReview: boolean;
  typeBreakdown: TypeBreakdownItem[];
  topicBreakdown: TopicBreakdownItem[];
}

export function computeExamPerformanceSummary(params: {
  questions: MCQ[];
  answers: Record<number, string>;
  writtenEvaluations: Record<number, WrittenQuestionEvaluation>;
}): ExamPerformanceSummary {
  const { questions, answers, writtenEvaluations } = params;

  let totalMarks = 0;
  let obtainedMarks = 0;
  let gradedMarksTotal = 0;
  let answeredCount = 0;
  let unansweredCount = 0;

  let mcqTotalCount = 0;
  let mcqTotalMarks = 0;
  let mcqObtainedMarks = 0;
  let mcqCorrectCount = 0;
  let mcqIncorrectCount = 0;
  let mcqUnansweredCount = 0;

  let writtenTotalCount = 0;
  let writtenTotalMarks = 0;
  let writtenObtainedMarks = 0;
  let writtenEvaluatedCount = 0;
  let writtenPendingCount = 0;
  let writtenUnansweredCount = 0;

  const typeMap = new Map<MockQuestionKind, TypeBreakdownItem>();
  const topicMap = new Map<string, TopicBreakdownItem & { pendingMarks: number }>();

  questions.forEach((q, idx) => {
    const kind = getQuestionKind(q);
    const marks = getQuestionMarks(q);
    const rawAns = answers[idx] ?? '';
    const hasAnswer = Boolean(rawAns.trim());
    const topic = (q.topic || 'General').trim() || 'General';

    totalMarks += marks;
    if (hasAnswer) {
      answeredCount += 1;
    } else {
      unansweredCount += 1;
    }

    let qObtained = 0;
    let qPending = 0;
    let qPendingMarks = 0;
    let qGradedTotal = 0;

    if (kind === 'mcq') {
      mcqTotalCount += 1;
      mcqTotalMarks += marks;
      qGradedTotal = marks;

      if (!hasAnswer) {
        mcqUnansweredCount += 1;
      } else if (isMcqAnswerCorrect(q, rawAns)) {
        mcqCorrectCount += 1;
        mcqObtainedMarks += marks;
        qObtained = marks;
      } else {
        mcqIncorrectCount += 1;
      }
    } else {
      writtenTotalCount += 1;
      writtenTotalMarks += marks;
      if (!hasAnswer) {
        writtenUnansweredCount += 1;
      }

      const ev = writtenEvaluations[idx];
      if (ev && ev.status === 'evaluated') {
        writtenEvaluatedCount += 1;
        const clamped = Math.max(0, Math.min(marks, ev.awardedMarks));
        writtenObtainedMarks += clamped;
        qObtained = clamped;
        qGradedTotal = marks;
      } else {
        writtenPendingCount += 1;
        qPending = 1;
        qPendingMarks = marks;
      }
    }

    obtainedMarks += qObtained;
    gradedMarksTotal += qGradedTotal;

    const existingType = typeMap.get(kind) ?? {
      kind,
      label: QUESTION_KIND_LABELS[kind].full,
      count: 0,
      totalMarks: 0,
      obtainedMarks: 0,
      pendingCount: 0,
    };
    existingType.count += 1;
    existingType.totalMarks += marks;
    existingType.obtainedMarks += qObtained;
    existingType.pendingCount += qPending;
    typeMap.set(kind, existingType);

    const existingTopic = topicMap.get(topic) ?? {
      topic,
      count: 0,
      totalMarks: 0,
      obtainedMarks: 0,
      pendingCount: 0,
      pendingMarks: 0,
      pct: 0,
    };
    existingTopic.count += 1;
    existingTopic.totalMarks += marks;
    existingTopic.obtainedMarks += qObtained;
    existingTopic.pendingCount += qPending;
    existingTopic.pendingMarks += qPendingMarks;
    topicMap.set(topic, existingTopic);
  });

  const typeOrder: MockQuestionKind[] = ['mcq', 'vsa', 'sa', 'la'];
  const typeBreakdown = typeOrder
    .map((k) => typeMap.get(k))
    .filter((item): item is TypeBreakdownItem => Boolean(item));

  const topicBreakdown = Array.from(topicMap.values()).map(({ pendingMarks, ...t }) => {
    const gradableMarks = Math.max(0, t.totalMarks - pendingMarks);
    return {
      ...t,
      pct: gradableMarks > 0 ? Math.round((t.obtainedMarks / gradableMarks) * 100) : 0,
    };
  });

  const accuracyPct =
    gradedMarksTotal > 0 ? Math.round((obtainedMarks / gradedMarksTotal) * 100) : 0;

  return {
    totalQuestions: questions.length,
    totalMarks,
    obtainedMarks,
    gradedMarksTotal,
    accuracyPct,
    answeredCount,
    unansweredCount,
    mcqTotalCount,
    mcqTotalMarks,
    mcqObtainedMarks,
    mcqCorrectCount,
    mcqIncorrectCount,
    mcqUnansweredCount,
    writtenTotalCount,
    writtenTotalMarks,
    writtenObtainedMarks,
    writtenEvaluatedCount,
    writtenPendingCount,
    writtenUnansweredCount,
    hasPendingWrittenReview: writtenPendingCount > 0,
    typeBreakdown,
    topicBreakdown,
  };
}

export async function runPostSubmitWrittenEvaluation(params: {
  questions: MCQ[];
  answers: Record<number, string>;
  examTitle?: string;
  sourceContext?: string;
  isOnline?: boolean;
  fetcher: (payload: {
    items: WrittenEvaluationRequestItem[];
    examTitle?: string;
    sourceContext?: string;
  }) => Promise<WrittenEvaluationResponse>;
  batchSize?: number;
}): Promise<{
  evaluations: Record<number, WrittenQuestionEvaluation>;
  errorMessage: string | null;
}> {
  const {
    questions,
    answers,
    examTitle,
    sourceContext,
    isOnline = true,
    fetcher,
    batchSize = 20,
  } = params;

  const evaluations: Record<number, WrittenQuestionEvaluation> = {};
  const nonEmptyItems: WrittenEvaluationRequestItem[] = [];

  questions.forEach((q, idx) => {
    const kind = getQuestionKind(q);
    if (kind === 'mcq') return;

    const maxMarks = getQuestionMarks(q);
    const userAnswer = (answers[idx] ?? '').trim();
    const modelAnswer = getModelAnswerText(q);

    if (!userAnswer) {
      evaluations[idx] = {
        questionIndex: idx,
        awardedMarks: 0,
        maxMarks,
        status: 'evaluated',
        feedback: 'No answer was submitted for this question.',
        missingKeyPoints: modelAnswer ? [modelAnswer.slice(0, 180)] : ['Question was left unanswered.'],
        suggestedImprovement: 'Review the model answer and practise writing the key points clearly.',
      };
      return;
    }

    if (!isOnline) {
      evaluations[idx] = {
        questionIndex: idx,
        awardedMarks: 0,
        maxMarks,
        status: 'pending_review',
        feedback: 'Offline — AI written evaluation is pending until you reconnect.',
        missingKeyPoints: [],
        suggestedImprovement: 'Compare with the model answer below or retry AI evaluation when online.',
      };
      return;
    }

    nonEmptyItems.push({
      questionIndex: idx,
      kind,
      question: q.question,
      modelAnswer,
      ...(q.explanation ? { explanation: q.explanation } : {}),
      userAnswer,
      maxMarks,
    });
  });

  if (nonEmptyItems.length === 0) {
    return {
      evaluations,
      errorMessage:
        !isOnline && Object.values(evaluations).some((e) => e.status === 'pending_review')
          ? 'You are offline. Written answers are marked Pending Review until AI evaluation is run online.'
          : null,
    };
  }

  let errorMessage: string | null = null;
  const safeBatchSize = Math.max(1, Math.min(20, Math.floor(batchSize)));

  for (let i = 0; i < nonEmptyItems.length; i += safeBatchSize) {
    const slice = nonEmptyItems.slice(i, i + safeBatchSize);
    try {
      const response = await fetcher({
        items: slice,
        ...(examTitle ? { examTitle } : {}),
        ...(sourceContext ? { sourceContext: sourceContext.slice(0, 8_000) } : {}),
      });

      const returnedByIndex = new Map(
        (Array.isArray(response?.evaluations) ? response.evaluations : []).map((ev) => [
          ev.questionIndex,
          ev,
        ])
      );

      for (const reqItem of slice) {
        const matched = returnedByIndex.get(reqItem.questionIndex);
        if (matched && Number.isFinite(matched.awardedMarks)) {
          evaluations[reqItem.questionIndex] = {
            questionIndex: reqItem.questionIndex,
            awardedMarks: Math.max(0, Math.min(reqItem.maxMarks, matched.awardedMarks)),
            maxMarks: reqItem.maxMarks,
            status: 'evaluated',
            feedback: matched.feedback,
            missingKeyPoints: Array.isArray(matched.missingKeyPoints)
              ? matched.missingKeyPoints
              : [],
            suggestedImprovement: matched.suggestedImprovement || '',
          };
        } else {
          evaluations[reqItem.questionIndex] = {
            questionIndex: reqItem.questionIndex,
            awardedMarks: 0,
            maxMarks: reqItem.maxMarks,
            status: 'pending_review',
            feedback: 'AI evaluation did not return a score for this response.',
            missingKeyPoints: [],
            suggestedImprovement: 'Retry evaluation or review against the model answer.',
          };
        }
      }
    } catch (err) {
      errorMessage =
        err instanceof Error && err.message
          ? err.message
          : 'AI evaluation failed for some written answers.';
      for (const reqItem of slice) {
        evaluations[reqItem.questionIndex] = {
          questionIndex: reqItem.questionIndex,
          awardedMarks: 0,
          maxMarks: reqItem.maxMarks,
          status: 'pending_review',
          feedback: 'AI evaluation unavailable right now. Marked as Pending Review.',
          missingKeyPoints: [],
          suggestedImprovement: 'Compare your written response with the model answer or click Retry AI evaluation.',
        };
      }
    }
  }

  return { evaluations, errorMessage };
}
