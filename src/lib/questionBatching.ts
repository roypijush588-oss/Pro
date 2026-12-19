import { normalizeComparableAnswer } from './mathText';
import {
  detectMcqExplanationIssues,
  normalizeMcqBundleNumerals,
  reconcileMcqOptionAnswer,
} from './mcqIntegrity';
import type { PracticeQuestionItem } from './historyUtils';
import type { MCQ, MockExamMode, MockQuestionKind } from '../store/useStore';

export const MAX_QUESTIONS_PER_BATCH = 20;
export const PRACTICE_QUESTION_COUNTS = [10, 20, 30, 50, 75, 100] as const;
export const MOCK_EXAM_QUESTION_COUNTS = [10, 20, 30, 50, 100] as const;

export interface TypeCountMap {
  mcq: number;
  vsa: number;
  sa: number;
  la: number;
}

export interface TypeMarksMap {
  mcq: number;
  vsa: number;
  sa: number;
  la: number;
}

export const DEFAULT_QUESTION_MARKS: TypeMarksMap = {
  mcq: 1,
  vsa: 1,
  sa: 2,
  la: 5,
};

export interface StructuredCategoryResponse {
  id?: unknown;
  title?: unknown;
  questions?: unknown[];
}

export interface StructuredQuestionSetResponse {
  categories?: StructuredCategoryResponse[];
}

export interface BatchGenerationProgress {
  completedBatches: number;
  totalBatches: number;
  generatedCount: number;
  requestedCount: number;
  currentBatchTarget: number;
}

export interface PracticeBatchGenerationResult {
  questions: PracticeQuestionItem[];
  categories: Array<{
    id: string;
    title: string;
    questions: PracticeQuestionItem[];
  }>;
  requestedCount: number;
  generatedCount: number;
  isPartial: boolean;
  warningMessage: string | null;
}

export interface MockExamBatchGenerationResult {
  questions: MCQ[];
  requestedCount: number;
  generatedCount: number;
  totalMarks: number;
  isPartial: boolean;
  warningMessage: string | null;
}

export function splitIntoBatches(
  totalCount: number,
  batchSize = MAX_QUESTIONS_PER_BATCH
): number[] {
  const safeTotal = Math.max(0, Math.floor(totalCount));
  const safeBatchSize = Math.max(1, Math.floor(batchSize));
  if (safeTotal === 0) return [];
  const batches: number[] = [];
  let remaining = safeTotal;
  while (remaining > 0) {
    const next = Math.min(safeBatchSize, remaining);
    batches.push(next);
    remaining -= next;
  }
  return batches;
}

export function computeDefaultCountsForMode(
  mode: Exclude<MockExamMode, 'custom'>,
  totalCount: number
): TypeCountMap {
  const safeTotal = Math.max(1, Math.min(100, Math.floor(totalCount)));
  if (mode === 'mcq') {
    return { mcq: safeTotal, vsa: 0, sa: 0, la: 0 };
  }
  if (mode === 'written') {
    const vsa = Math.round(safeTotal * 0.4);
    const la = Math.max(1, Math.round(safeTotal * 0.2));
    const sa = Math.max(0, safeTotal - vsa - la);
    return { mcq: 0, vsa, sa, la };
  }
  // Mixed: 50% MCQ, 20% VSA, 20% SA, 10% LA
  const mcq = Math.round(safeTotal * 0.5);
  const vsa = Math.round(safeTotal * 0.2);
  const la = Math.max(1, Math.round(safeTotal * 0.1));
  const sa = Math.max(0, safeTotal - mcq - vsa - la);
  return { mcq, vsa, sa, la };
}

export function splitExamTypeCountsIntoBatches(
  counts: TypeCountMap,
  batchSize = MAX_QUESTIONS_PER_BATCH
): TypeCountMap[] {
  const remaining: TypeCountMap = {
    mcq: Math.max(0, Math.floor(counts.mcq)),
    vsa: Math.max(0, Math.floor(counts.vsa)),
    sa: Math.max(0, Math.floor(counts.sa)),
    la: Math.max(0, Math.floor(counts.la)),
  };
  const total = remaining.mcq + remaining.vsa + remaining.sa + remaining.la;
  if (total === 0) return [];

  const batchTotals = splitIntoBatches(total, batchSize);
  const kinds: MockQuestionKind[] = ['mcq', 'vsa', 'sa', 'la'];

  return batchTotals.map((target) => {
    const batch: TypeCountMap = { mcq: 0, vsa: 0, sa: 0, la: 0 };
    const totalLeft = remaining.mcq + remaining.vsa + remaining.sa + remaining.la;
    if (totalLeft <= 0) return batch;

    let assigned = 0;
    for (const kind of kinds) {
      if (remaining[kind] <= 0) continue;
      const proportional = Math.floor((remaining[kind] / totalLeft) * target);
      const take = Math.min(remaining[kind], target - assigned, proportional);
      batch[kind] = take;
      assigned += take;
    }

    // Distribute remaining slots up to target sequentially
    while (assigned < target) {
      let progressed = false;
      for (const kind of kinds) {
        if (assigned >= target) break;
        if (remaining[kind] - batch[kind] > 0) {
          batch[kind] += 1;
          assigned += 1;
          progressed = true;
        }
      }
      if (!progressed) break;
    }

    for (const kind of kinds) {
      remaining[kind] -= batch[kind];
    }
    return batch;
  });
}

export function normalizeQuestionStemKey(text: string): string {
  return text
    .replace(/^\s*(?:q(?:uestion)?\s*\d+|\d+)\s*[.):-]\s*/i, '')
    .replace(/\$+/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .toLowerCase();
}

export function hasQuestionAnswerLeak(text: string): boolean {
  return /\(\s*(?:ans(?:wer)?|উত্তর)\s*[:\-–]/i.test(text) || /\[\s*(?:ans(?:wer)?|উত্তর)\s*[:\-–]/i.test(text);
}

export function hasDuplicateOptions(options: string[]): boolean {
  if (options.length !== 4) return true;
  const normalized = options.map((opt) => normalizeComparableAnswer(opt)).filter(Boolean);
  if (normalized.length !== 4) return true;
  return new Set(normalized).size !== 4;
}

export function reconcileClientMcqAnswer(options: string[], rawAnswer: string): string | null {
  return reconcileMcqOptionAnswer(options, rawAnswer);
}

function normalizeDifficultyValue(raw: unknown): 'Easy' | 'Medium' | 'Hard' {
  const val = String(raw ?? '').trim().toLowerCase();
  if (val === 'easy') return 'Easy';
  if (val === 'hard') return 'Hard';
  return 'Medium';
}

export function validatePracticeMcqCandidate(
  raw: unknown,
  seenStems: Set<string>,
  fallbackTopic = 'General'
): PracticeQuestionItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const text = String(item.text ?? item.question ?? '').trim();
  if (!text || text.length < 5 || hasQuestionAnswerLeak(text)) {
    return null;
  }

  const rawOptions = Array.isArray(item.options)
    ? item.options.map((o) => String(o ?? '').trim()).filter(Boolean)
    : [];
  if (rawOptions.length !== 4 || hasDuplicateOptions(rawOptions)) {
    return null;
  }

  const rawAnswer = String(item.answer ?? item.correctAnswer ?? '').trim();
  const resolvedAnswer = reconcileClientMcqAnswer(rawOptions, rawAnswer);
  if (!resolvedAnswer) {
    return null;
  }

  const explanation = String(item.explanation ?? '').trim();
  if (!explanation || explanation.length < 4) {
    return null;
  }

  const normalizedBundle = normalizeMcqBundleNumerals({
    text,
    options: rawOptions.map((o) => o.trim()),
    answer: resolvedAnswer,
    explanation,
  });
  const finalOptions = normalizedBundle.options ?? rawOptions.map((o) => o.trim());
  const finalExplanation = normalizedBundle.explanation ?? explanation;

  if (hasDuplicateOptions(finalOptions)) {
    return null;
  }

  const integrity = detectMcqExplanationIssues({
    text: normalizedBundle.text,
    options: finalOptions,
    answer: normalizedBundle.answer,
    explanation: finalExplanation,
  });
  if (!integrity.isValid) {
    return null;
  }

  const stemKey = normalizeQuestionStemKey(normalizedBundle.text);
  if (!stemKey || seenStems.has(stemKey)) {
    return null;
  }

  seenStems.add(stemKey);

  const topic = String(item.topic ?? '').trim() || fallbackTopic;
  const difficulty = normalizeDifficultyValue(item.difficulty);

  return {
    id: String(item.id ?? '').trim() || `practice-q-${seenStems.size}`,
    text: normalizedBundle.text,
    options: finalOptions,
    answer: normalizedBundle.answer,
    explanation: finalExplanation,
    difficulty,
    topic,
  };
}

export function inferCategoryKind(
  categoryId: string,
  categoryTitle: string,
  allowedKinds?: Set<MockQuestionKind>,
  hasOptions?: boolean
): MockQuestionKind {
  const idLower = categoryId.trim().toLowerCase();
  const titleLower = categoryTitle.trim().toLowerCase();

  let detected: MockQuestionKind;
  if (idLower.includes('vsa') || titleLower.includes('very short')) {
    detected = 'vsa';
  } else if (idLower === 'la' || idLower.includes('long') || titleLower.includes('long answer') || titleLower.includes('essay')) {
    detected = 'la';
  } else if (idLower === 'sa' || idLower.includes('short') || titleLower.includes('short answer')) {
    detected = 'sa';
  } else if (idLower.includes('mcq') || titleLower.includes('multiple choice')) {
    detected = 'mcq';
  } else {
    detected = hasOptions ? 'mcq' : 'sa';
  }

  if (allowedKinds && allowedKinds.size > 0 && !allowedKinds.has(detected)) {
    if (allowedKinds.size === 1) {
      return Array.from(allowedKinds)[0];
    }
    if (!allowedKinds.has('mcq') && detected === 'mcq') {
      return allowedKinds.has('vsa') ? 'vsa' : allowedKinds.has('sa') ? 'sa' : 'la';
    }
  }
  return detected;
}

export function validateMockExamQuestionCandidate(
  raw: unknown,
  kind: MockQuestionKind,
  marks: number,
  seenStems: Set<string>,
  fallbackTopic = 'General'
): MCQ | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const question = String(item.text ?? item.question ?? '').trim();
  if (!question || question.length < 4 || hasQuestionAnswerLeak(question)) {
    return null;
  }

  const stemKey = normalizeQuestionStemKey(question);
  if (!stemKey || seenStems.has(stemKey)) {
    return null;
  }

  const rawAnswer = String(item.answer ?? item.correctAnswer ?? item.modelAnswer ?? '').trim();
  const explanation = String(item.explanation ?? '').trim();
  const topic = String(item.topic ?? '').trim() || fallbackTopic;
  const difficulty = normalizeDifficultyValue(item.difficulty);
  const safeMarks = Number.isFinite(marks) && marks > 0 ? marks : DEFAULT_QUESTION_MARKS[kind];

  if (kind === 'mcq') {
    const rawOptions = Array.isArray(item.options)
      ? item.options.map((o) => String(o ?? '').trim()).filter(Boolean)
      : [];
    if (rawOptions.length !== 4 || hasDuplicateOptions(rawOptions)) {
      return null;
    }
    const resolvedAnswer = reconcileClientMcqAnswer(rawOptions, rawAnswer);
    if (!resolvedAnswer) {
      return null;
    }
    const normalizedBundle = normalizeMcqBundleNumerals({
      text: question,
      options: rawOptions.map((o) => o.trim()),
      answer: resolvedAnswer,
      explanation: explanation || `Correct option: ${resolvedAnswer}.`,
    });
    const finalOptions = normalizedBundle.options ?? rawOptions.map((o) => o.trim());
    const finalExplanation = normalizedBundle.explanation ?? (explanation || `Correct option: ${normalizedBundle.answer}.`);

    if (hasDuplicateOptions(finalOptions)) {
      return null;
    }

    const integrity = detectMcqExplanationIssues({
      text: normalizedBundle.text,
      options: finalOptions,
      answer: normalizedBundle.answer,
      explanation: finalExplanation,
    });
    if (!integrity.isValid) {
      return null;
    }

    seenStems.add(stemKey);
    return {
      id: String(item.id ?? '').trim() || `mcq-${seenStems.size}`,
      kind: 'mcq',
      question: normalizedBundle.text,
      options: finalOptions,
      correctAnswer: normalizedBundle.answer,
      explanation: finalExplanation,
      marks: safeMarks,
      topic,
      difficulty,
    };
  }

  // Written question (VSA / SA / LA): must NOT be treated as MCQ
  if (!rawAnswer) {
    return null;
  }
  seenStems.add(stemKey);
  return {
    id: String(item.id ?? '').trim() || `${kind}-${seenStems.size}`,
    kind,
    question,
    options: [],
    correctAnswer: rawAnswer,
    modelAnswer: rawAnswer,
    explanation: explanation || `Key points expected for full ${safeMarks} mark${safeMarks === 1 ? '' : 's'}.`,
    marks: safeMarks,
    topic,
    difficulty,
  };
}

function buildExcludedStemsSection(previousStems: string[], maxItems = 50): string {
  if (previousStems.length === 0) return '';
  const sample = previousStems.slice(-maxItems).map((s) => `- ${s.slice(0, 110)}`);
  return `\nAvoid repeating or rewording any of these already-generated questions:\n${sample.join('\n')}\n`;
}

function clipSourceText(sourceText: string, maxChars = 34_000): string {
  const trimmed = sourceText.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars)}\n...[truncated to fit batch budget]`;
}

export function buildPracticeBatchPrompt(params: {
  sourceText: string;
  batchCount: number;
  batchNumber: number;
  totalBatches: number;
  attempt?: number;
  previousStems?: string[];
  hasImages?: boolean;
}): string {
  const count = Math.max(1, Math.min(MAX_QUESTIONS_PER_BATCH, Math.floor(params.batchCount)));
  const attemptSuffix = params.attempt && params.attempt > 1 ? ` (Retry ${params.attempt})` : '';
  const clippedSource = clipSourceText(params.sourceText);
  const excludeBlock = buildExcludedStemsSection(params.previousStems ?? []);

  return [
    `Generate exactly ${count} MCQs only for this batch.`,
    `Strict curriculum scope: WBBSE Class 10 Madhyamik preparation only. Do not include content outside Class 10 Madhyamik.`,
    `Batch metadata: Batch ${params.batchNumber} of ${params.totalBatches}${attemptSuffix}. Cover fresh concepts not used in earlier batches.`,
    `Quality rules: Return category id "mcq" with ${count} multiple-choice questions. For every MCQ: (1) Solve and verify the question step-by-step first and write a clean, concise "explanation" BEFORE emitting "answer" (no rambling, no self-contradiction, no "option missing" notes). (2) Ensure the verified answer exists verbatim among the 4 distinct options. (3) Use standard English digits (0-9) consistently across question, options, answer, and explanation — never mix Bengali (০-৯) and English (0-9) digits. (4) Wrap all LaTeX formulas (such as \\frac{a}{b}) in $...$. (5) Include difficulty ("Easy" | "Medium" | "Hard") and a relevant topic.`,
    excludeBlock.trim(),
    clippedSource
      ? `Study material / topic:\n${clippedSource}`
      : params.hasImages
        ? 'Generate all questions strictly from the attached Class 10 study image(s).'
        : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function buildMockExamBatchPrompt(params: {
  sourceText: string;
  counts: TypeCountMap;
  marks: TypeMarksMap;
  batchNumber: number;
  totalBatches: number;
  attempt?: number;
  previousStems?: string[];
  subjects?: string[];
  hasImages?: boolean;
}): string {
  const counts = params.counts;
  const totalInBatch = counts.mcq + counts.vsa + counts.sa + counts.la;
  const parts: string[] = [];
  if (counts.mcq > 0) parts.push(`${counts.mcq} MCQ (category id "mcq", ${params.marks.mcq} mark each)`);
  if (counts.vsa > 0) parts.push(`${counts.vsa} Very Short Answer VSA (category id "vsa", ${params.marks.vsa} mark each)`);
  if (counts.sa > 0) parts.push(`${counts.sa} Short Answer SA (category id "sa", ${params.marks.sa} marks each)`);
  if (counts.la > 0) parts.push(`${counts.la} Long Answer LA (category id "la", ${params.marks.la} marks each)`);

  let openingLine: string;
  if (counts.mcq === totalInBatch && totalInBatch > 0) {
    openingLine = `Generate exactly ${totalInBatch} MCQs only for this batch.`;
  } else if (counts.mcq === 0) {
    openingLine = `Generate exactly ${totalInBatch} questions for this batch (no MCQs): ${parts.join(', ')}.`;
  } else {
    openingLine = `Generate exactly ${totalInBatch} questions for this batch: ${parts.join(', ')}.`;
  }

  const attemptSuffix = params.attempt && params.attempt > 1 ? ` (Retry ${params.attempt})` : '';
  const excludeBlock = buildExcludedStemsSection(params.previousStems ?? []);
  const clippedSource = clipSourceText(params.sourceText);
  const subjectLabel = params.subjects && params.subjects.length > 0 ? params.subjects.join(', ') : 'WBBSE Class 10 Madhyamik';

  return [
    openingLine,
    `Strict curriculum scope: WBBSE Class 10 Madhyamik (${subjectLabel}) only. Do not include Class 9, Class 11, Class 12, or other boards.`,
    `Batch metadata: Batch ${params.batchNumber} of ${params.totalBatches}${attemptSuffix}.`,
    `Formatting rules:
- Use category ids strictly from: ${[
      counts.mcq > 0 ? '"mcq"' : null,
      counts.vsa > 0 ? '"vsa"' : null,
      counts.sa > 0 ? '"sa"' : null,
      counts.la > 0 ? '"la"' : null,
    ]
      .filter(Boolean)
      .join(', ')}.
- For "mcq": include EXACTLY 4 distinct options, solve and verify BEFORE choosing the answer, write a clean concise "explanation" (never rambling or admitting a wrong/missing option), and match "answer" verbatim to the verified correct option.
- For ALL math/numeric expressions, options, and answers, ALWAYS use standard English digits (0-9) consistently — never switch to Bengali digits (০-৯). Wrap LaTeX formulas like $\\frac{a}{b}$ inside $...$.
- For "vsa", "sa", and "la": set "options": [] (NOT an MCQ), provide a complete board-standard model answer in "answer", and provide key marking points in "explanation".
- Include accurate "topic" and "difficulty" ("Easy" | "Medium" | "Hard") on every question.`,
    excludeBlock.trim(),
    clippedSource ? `Source syllabus / notes:\n${clippedSource}` : params.hasImages ? 'Base questions on the attached images.' : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function isFatalQuotaOrAuthError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const status =
    err && typeof err === 'object' && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
      ? (err as { status: number }).status
      : undefined;
  return (
    status === 429 ||
    status === 401 ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('API_KEY_INVALID') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.toLowerCase().includes('quota')
  );
}

export async function runSequentialPracticeGeneration(params: {
  sourceText: string;
  requestedCount: number;
  imageUrls?: string[];
  fetcher: (prompt: string, imageUrls?: string[]) => Promise<string>;
  onProgress?: (progress: BatchGenerationProgress) => void;
  fallbackTopic?: string;
}): Promise<PracticeBatchGenerationResult> {
  const requestedCount = Math.max(1, Math.min(100, Math.floor(params.requestedCount)));
  const batchCounts = splitIntoBatches(requestedCount, MAX_QUESTIONS_PER_BATCH);
  const totalBatches = batchCounts.length;

  const seenStems = new Set<string>();
  const stemTexts: string[] = [];
  const collected: PracticeQuestionItem[] = [];
  let completedBatches = 0;
  let lastErrorMessage: string | null = null;
  let stoppedDueToLimit = false;

  const processResponseJson = (rawJson: string, maxToTake: number): number => {
    let parsed: StructuredQuestionSetResponse;
    try {
      parsed = JSON.parse(rawJson) as StructuredQuestionSetResponse;
    } catch {
      return 0;
    }
    const categories = Array.isArray(parsed?.categories) ? parsed.categories : [];
    let added = 0;
    for (const cat of categories) {
      const rawQuestions = Array.isArray(cat?.questions) ? cat.questions : [];
      for (const rq of rawQuestions) {
        if (added >= maxToTake || collected.length >= requestedCount) break;
        const validated = validatePracticeMcqCandidate(rq, seenStems, params.fallbackTopic || 'General');
        if (validated) {
          collected.push(validated);
          stemTexts.push(validated.text);
          added += 1;
        }
      }
    }
    return added;
  };

  for (let bIdx = 0; bIdx < batchCounts.length; bIdx++) {
    if (collected.length >= requestedCount) break;
    const batchTarget = Math.min(batchCounts[bIdx], requestedCount - collected.length);

    params.onProgress?.({
      completedBatches,
      totalBatches,
      generatedCount: collected.length,
      requestedCount,
      currentBatchTarget: batchTarget,
    });

    let batchAdded = 0;
    for (let attempt = 1; attempt <= 2; attempt++) {
      const remainingForBatch = batchTarget - batchAdded;
      if (remainingForBatch <= 0 || collected.length >= requestedCount) break;

      const prompt = buildPracticeBatchPrompt({
        sourceText: params.sourceText,
        batchCount: remainingForBatch,
        batchNumber: bIdx + 1,
        totalBatches,
        attempt,
        previousStems: stemTexts,
        hasImages: Boolean(params.imageUrls && params.imageUrls.length > 0),
      });

      try {
        const rawJson = await params.fetcher(
          prompt,
          params.imageUrls && params.imageUrls.length > 0 ? params.imageUrls : undefined
        );
        const addedNow = processResponseJson(rawJson, remainingForBatch);
        batchAdded += addedNow;
        if (batchAdded >= batchTarget || addedNow === 0) {
          // If AI returned 0 valid unique items on retry or target met, stop retrying this batch
          if (batchAdded >= batchTarget) break;
        }
      } catch (err) {
        lastErrorMessage = err instanceof Error ? err.message : 'Batch generation error.';
        if (isFatalQuotaOrAuthError(err)) {
          if (collected.length > 0) {
            stoppedDueToLimit = true;
            break;
          }
          throw err;
        }
        if (attempt === 2 && collected.length === 0 && bIdx === 0) {
          throw err;
        }
      }
    }

    completedBatches += 1;
    params.onProgress?.({
      completedBatches,
      totalBatches,
      generatedCount: collected.length,
      requestedCount,
      currentBatchTarget: batchTarget,
    });

    if (stoppedDueToLimit) break;
  }

  // Bounded top-up pass (max 2 calls) if total unique items are short of requestedCount
  for (let topUpAttempt = 1; topUpAttempt <= 2 && !stoppedDueToLimit; topUpAttempt++) {
    const shortfall = requestedCount - collected.length;
    if (shortfall <= 0) break;
    const askCount = Math.min(MAX_QUESTIONS_PER_BATCH, shortfall);
    const prompt = buildPracticeBatchPrompt({
      sourceText: params.sourceText,
      batchCount: askCount,
      batchNumber: totalBatches + topUpAttempt,
      totalBatches: totalBatches + topUpAttempt,
      attempt: topUpAttempt,
      previousStems: stemTexts,
      hasImages: Boolean(params.imageUrls && params.imageUrls.length > 0),
    });

    try {
      const rawJson = await params.fetcher(
        prompt,
        params.imageUrls && params.imageUrls.length > 0 ? params.imageUrls : undefined
      );
      const added = processResponseJson(rawJson, shortfall);
      params.onProgress?.({
        completedBatches,
        totalBatches,
        generatedCount: collected.length,
        requestedCount,
        currentBatchTarget: askCount,
      });
      if (added === 0) break;
    } catch (err) {
      lastErrorMessage = err instanceof Error ? err.message : 'Top-up batch failed.';
      if (isFatalQuotaOrAuthError(err)) {
        stoppedDueToLimit = true;
      }
      break;
    }
  }

  const finalQuestions: PracticeQuestionItem[] = collected.map((q, idx) => ({
    ...q,
    id: `practice-q-${idx + 1}`,
  }));

  const isPartial = finalQuestions.length > 0 && finalQuestions.length < requestedCount;
  const warningMessage = isPartial
    ? `Generated ${finalQuestions.length} of ${requestedCount} unique MCQs.${
        stoppedDueToLimit && lastErrorMessage ? ` Stopped early: ${lastErrorMessage}` : ' Remaining duplicates or incomplete items were filtered to keep quality high.'
      }`
    : null;

  return {
    questions: finalQuestions,
    categories:
      finalQuestions.length > 0
        ? [
            {
              id: 'mcq',
              title: 'Multiple Choice Questions',
              questions: finalQuestions,
            },
          ]
        : [],
    requestedCount,
    generatedCount: finalQuestions.length,
    isPartial,
    warningMessage,
  };
}

export async function runSequentialMockExamGeneration(params: {
  sourceText: string;
  targetCounts: TypeCountMap;
  marksPerType: TypeMarksMap;
  subjects?: string[];
  fetcher: (prompt: string) => Promise<string>;
  onProgress?: (progress: BatchGenerationProgress) => void;
}): Promise<MockExamBatchGenerationResult> {
  const targetCounts: TypeCountMap = {
    mcq: Math.max(0, Math.floor(params.targetCounts.mcq)),
    vsa: Math.max(0, Math.floor(params.targetCounts.vsa)),
    sa: Math.max(0, Math.floor(params.targetCounts.sa)),
    la: Math.max(0, Math.floor(params.targetCounts.la)),
  };
  const requestedCount =
    targetCounts.mcq + targetCounts.vsa + targetCounts.sa + targetCounts.la;
  const batches = splitExamTypeCountsIntoBatches(targetCounts, MAX_QUESTIONS_PER_BATCH);
  const totalBatches = batches.length;

  const seenStems = new Set<string>();
  const stemTexts: string[] = [];
  const collectedByKind: Record<MockQuestionKind, MCQ[]> = {
    mcq: [],
    vsa: [],
    sa: [],
    la: [],
  };

  const getTotalCollected = () =>
    collectedByKind.mcq.length +
    collectedByKind.vsa.length +
    collectedByKind.sa.length +
    collectedByKind.la.length;

  const getRemainingCounts = (): TypeCountMap => ({
    mcq: Math.max(0, targetCounts.mcq - collectedByKind.mcq.length),
    vsa: Math.max(0, targetCounts.vsa - collectedByKind.vsa.length),
    sa: Math.max(0, targetCounts.sa - collectedByKind.sa.length),
    la: Math.max(0, targetCounts.la - collectedByKind.la.length),
  });

  const ingestRawJson = (rawJson: string, allowedKinds: Set<MockQuestionKind>): number => {
    let parsed: StructuredQuestionSetResponse;
    try {
      parsed = JSON.parse(rawJson) as StructuredQuestionSetResponse;
    } catch {
      return 0;
    }
    const categories = Array.isArray(parsed?.categories) ? parsed.categories : [];
    let added = 0;

    for (const cat of categories) {
      const catId = String(cat?.id ?? '');
      const catTitle = String(cat?.title ?? '');
      const rawQuestions = Array.isArray(cat?.questions) ? cat.questions : [];
      for (const rq of rawQuestions) {
        const rqObj = (rq && typeof rq === 'object' ? rq : {}) as Record<string, unknown>;
        const hasOpts = Array.isArray(rqObj.options) && rqObj.options.length > 0;
        const kind = inferCategoryKind(catId, catTitle, allowedKinds, hasOpts);
        if (collectedByKind[kind].length >= targetCounts[kind]) {
          continue;
        }
        const validated = validateMockExamQuestionCandidate(
          rq,
          kind,
          params.marksPerType[kind],
          seenStems,
          params.subjects?.[0] || 'General'
        );
        if (validated) {
          collectedByKind[kind].push(validated);
          stemTexts.push(validated.question);
          added += 1;
        }
      }
    }
    return added;
  };

  let completedBatches = 0;
  let lastErrorMessage: string | null = null;
  let stoppedDueToLimit = false;

  for (let bIdx = 0; bIdx < batches.length; bIdx++) {
    const batchCounts = batches[bIdx];
    const batchTargetTotal =
      batchCounts.mcq + batchCounts.vsa + batchCounts.sa + batchCounts.la;
    if (batchTargetTotal <= 0) continue;

    params.onProgress?.({
      completedBatches,
      totalBatches,
      generatedCount: getTotalCollected(),
      requestedCount,
      currentBatchTarget: batchTargetTotal,
    });

    const allowedKinds = new Set<MockQuestionKind>(
      (['mcq', 'vsa', 'sa', 'la'] as MockQuestionKind[]).filter((k) => targetCounts[k] > 0)
    );

    for (let attempt = 1; attempt <= 2; attempt++) {
      const rem = getRemainingCounts();
      const requestCounts: TypeCountMap = {
        mcq: Math.min(batchCounts.mcq, rem.mcq),
        vsa: Math.min(batchCounts.vsa, rem.vsa),
        sa: Math.min(batchCounts.sa, rem.sa),
        la: Math.min(batchCounts.la, rem.la),
      };
      const reqTotal =
        requestCounts.mcq + requestCounts.vsa + requestCounts.sa + requestCounts.la;
      if (reqTotal <= 0) break;

      const prompt = buildMockExamBatchPrompt({
        sourceText: params.sourceText,
        counts: requestCounts,
        marks: params.marksPerType,
        batchNumber: bIdx + 1,
        totalBatches,
        attempt,
        previousStems: stemTexts,
        subjects: params.subjects,
      });

      try {
        const before = getTotalCollected();
        const rawJson = await params.fetcher(prompt);
        const added = ingestRawJson(rawJson, allowedKinds);
        if (added >= reqTotal || getTotalCollected() - before >= batchTargetTotal) {
          break;
        }
        if (added === 0 && attempt === 2) break;
      } catch (err) {
        lastErrorMessage = err instanceof Error ? err.message : 'Mock exam batch failed.';
        if (isFatalQuotaOrAuthError(err)) {
          if (getTotalCollected() > 0) {
            stoppedDueToLimit = true;
            break;
          }
          throw err;
        }
        if (attempt === 2 && getTotalCollected() === 0 && bIdx === 0) {
          throw err;
        }
      }
    }

    completedBatches += 1;
    params.onProgress?.({
      completedBatches,
      totalBatches,
      generatedCount: getTotalCollected(),
      requestedCount,
      currentBatchTarget: batchTargetTotal,
    });

    if (stoppedDueToLimit) break;
  }

  // Bounded top-up pass (max 2 calls) for any remaining shortfalls per question type
  for (let topUp = 1; topUp <= 2 && !stoppedDueToLimit; topUp++) {
    const rem = getRemainingCounts();
    const totalRem = rem.mcq + rem.vsa + rem.sa + rem.la;
    if (totalRem <= 0) break;

    const topUpBatches = splitExamTypeCountsIntoBatches(rem, MAX_QUESTIONS_PER_BATCH);
    const askCounts = topUpBatches[0];
    if (!askCounts) break;
    const askTotal = askCounts.mcq + askCounts.vsa + askCounts.sa + askCounts.la;
    if (askTotal <= 0) break;

    const allowedKinds = new Set<MockQuestionKind>(
      (['mcq', 'vsa', 'sa', 'la'] as MockQuestionKind[]).filter((k) => askCounts[k] > 0)
    );

    const prompt = buildMockExamBatchPrompt({
      sourceText: params.sourceText,
      counts: askCounts,
      marks: params.marksPerType,
      batchNumber: totalBatches + topUp,
      totalBatches: totalBatches + topUp,
      attempt: topUp,
      previousStems: stemTexts,
      subjects: params.subjects,
    });

    try {
      const rawJson = await params.fetcher(prompt);
      const added = ingestRawJson(rawJson, allowedKinds);
      params.onProgress?.({
        completedBatches,
        totalBatches,
        generatedCount: getTotalCollected(),
        requestedCount,
        currentBatchTarget: askTotal,
      });
      if (added === 0) break;
    } catch (err) {
      lastErrorMessage = err instanceof Error ? err.message : 'Mock exam top-up failed.';
      if (isFatalQuotaOrAuthError(err)) {
        stoppedDueToLimit = true;
      }
      break;
    }
  }

  // Order cleanly: MCQ -> VSA -> SA -> LA (board exam paper order)
  const ordered: MCQ[] = [
    ...collectedByKind.mcq,
    ...collectedByKind.vsa,
    ...collectedByKind.sa,
    ...collectedByKind.la,
  ].map((q, idx) => ({
    ...q,
    id: `${q.kind ?? 'mcq'}-${idx + 1}`,
  }));

  const totalMarks = ordered.reduce((sum, q) => sum + (q.marks ?? 1), 0);
  const isPartial = ordered.length > 0 && ordered.length < requestedCount;
  const warningMessage = isPartial
    ? `Generated ${ordered.length} of ${requestedCount} unique exam questions.${
        stoppedDueToLimit && lastErrorMessage ? ` Stopped early: ${lastErrorMessage}` : ' Duplicates or invalid items were excluded.'
      }`
    : null;

  return {
    questions: ordered,
    requestedCount,
    generatedCount: ordered.length,
    totalMarks,
    isPartial,
    warningMessage,
  };
}
