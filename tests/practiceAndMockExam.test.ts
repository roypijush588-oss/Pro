import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyStudyRequest } from '../server/ai/requestClassifier.ts';
import { validateWrittenEvaluationOutput } from '../server/ai/validateOutput.ts';
import {
  buildMockExamBatchPrompt,
  buildPracticeBatchPrompt,
  computeDefaultCountsForMode,
  reconcileClientMcqAnswer,
  runSequentialMockExamGeneration,
  runSequentialPracticeGeneration,
  splitExamTypeCountsIntoBatches,
  splitIntoBatches,
  validatePracticeMcqCandidate,
} from '../src/lib/questionBatching.ts';
import {
  computeExamPerformanceSummary,
  isMcqAnswerCorrect,
  runPostSubmitWrittenEvaluation,
} from '../src/lib/examEvaluation.ts';
import { sanitizePersistedQuizSets } from '../src/store/useStore.ts';

function makeMockMcq(index: number, topic = 'Quadratic Equations') {
  return {
    id: `raw-${index}`,
    text: `Class 10 question number ${index}: What is the value of ${index} + 1?`,
    options: [`${index + 1}`, `${index + 2}`, `${index + 3}`, `${index + 4}`],
    answer: `${index + 1}`,
    explanation: `Adding 1 to ${index} gives ${index + 1}.`,
    difficulty: index % 3 === 0 ? 'Hard' : index % 2 === 0 ? 'Medium' : 'Easy',
    topic,
  };
}

test('splitIntoBatches & splitExamTypeCountsIntoBatches: splits 10..100 cleanly into <=20 question batches', () => {
  assert.deepEqual(splitIntoBatches(10), [10]);
  assert.deepEqual(splitIntoBatches(20), [20]);
  assert.deepEqual(splitIntoBatches(30), [20, 10]);
  assert.deepEqual(splitIntoBatches(50), [20, 20, 10]);
  assert.deepEqual(splitIntoBatches(75), [20, 20, 20, 15]);
  assert.deepEqual(splitIntoBatches(100), [20, 20, 20, 20, 20]);

  const mixedCounts = computeDefaultCountsForMode('mixed', 100);
  assert.equal(mixedCounts.mcq + mixedCounts.vsa + mixedCounts.sa + mixedCounts.la, 100);

  const mixedBatches = splitExamTypeCountsIntoBatches(mixedCounts, 20);
  assert.equal(mixedBatches.length, 5);
  const summed = mixedBatches.reduce(
    (acc, b) => {
      const bTotal = b.mcq + b.vsa + b.sa + b.la;
      assert.ok(bTotal > 0 && bTotal <= 20);
      return {
        mcq: acc.mcq + b.mcq,
        vsa: acc.vsa + b.vsa,
        sa: acc.sa + b.sa,
        la: acc.la + b.la,
      };
    },
    { mcq: 0, vsa: 0, sa: 0, la: 0 }
  );
  assert.deepEqual(summed, mixedCounts);
});

test('Batch prompts put batch instruction first so requestClassifier uses batch count instead of 100', () => {
  const practicePrompt = buildPracticeBatchPrompt({
    sourceText: 'Generate 100 MCQs total on Class 10 Quadratic Equations',
    batchCount: 20,
    batchNumber: 2,
    totalBatches: 5,
  });
  assert.ok(practicePrompt.startsWith('Generate exactly 20 MCQs only for this batch.'));
  const classifiedPractice = classifyStudyRequest({
    feature: 'practice',
    text: practicePrompt,
  });
  assert.equal(classifiedPractice.exactCount, 20);
  assert.deepEqual(classifiedPractice.requestedCategories, ['mcq']);

  const writtenPrompt = buildMockExamBatchPrompt({
    sourceText: 'WBBSE Class 10 Physical Science Light and Current Electricity',
    counts: { mcq: 0, vsa: 8, sa: 8, la: 4 },
    marks: { mcq: 1, vsa: 1, sa: 2, la: 5 },
    batchNumber: 1,
    totalBatches: 3,
  });
  assert.ok(writtenPrompt.startsWith('Generate exactly 20 questions for this batch (no MCQs):'));
  const classifiedWritten = classifyStudyRequest({
    feature: 'questions',
    text: writtenPrompt,
  });
  assert.equal(classifiedWritten.exactCount, 20);
  assert.ok(classifiedWritten.excludedCategories.includes('mcq'));
});

test('validatePracticeMcqCandidate & runSequentialPracticeGeneration: deduplicates, rejects bad options, retries, and reports partial results honestly', async () => {
  const seen = new Set<string>();

  // Reject duplicate options
  assert.equal(
    validatePracticeMcqCandidate(
      {
        text: 'Duplicate option test?',
        options: ['5', '5', '6', '7'],
        answer: '5',
        explanation: 'Invalid options.',
      },
      seen
    ),
    null
  );

  // Reject unmatched answer
  assert.equal(
    validatePracticeMcqCandidate(
      {
        text: 'Unmatched answer test?',
        options: ['1', '2', '3', '4'],
        answer: '99',
        explanation: 'Mismatch.',
      },
      seen
    ),
    null
  );

  // Reconcile letter answer
  assert.equal(reconcileClientMcqAnswer(['Alpha', 'Beta', 'Gamma', 'Delta'], 'B'), 'Beta');

  // Sequential 5-batch 100-MCQ test ensuring non-concurrency and cross-batch deduplication
  let activeCalls = 0;
  let maxConcurrent = 0;
  let callCounter = 0;

  const res100 = await runSequentialPracticeGeneration({
    sourceText: 'WBBSE Class 10 Quadratic Equations',
    requestedCount: 100,
    fetcher: async (prompt) => {
      activeCalls += 1;
      maxConcurrent = Math.max(maxConcurrent, activeCalls);
      await new Promise((r) => setTimeout(r, 1));
      callCounter += 1;
      const start = (callCounter - 1) * 20 + 1;
      const questions = Array.from({ length: 20 }, (_, i) => makeMockMcq(start + i));
      activeCalls -= 1;
      assert.ok(prompt.startsWith('Generate exactly 20 MCQs only for this batch.'));
      return JSON.stringify({
        categories: [{ id: 'mcq', title: 'MCQs', questions }],
      });
    },
  });

  assert.equal(maxConcurrent, 1, 'Batches must execute sequentially, never concurrently');
  assert.equal(res100.questions.length, 100);
  assert.equal(res100.isPartial, false);
  assert.equal(new Set(res100.questions.map((q) => q.id)).size, 100);

  // Partial-result honesty test (never fabricates fake questions on repeated duplicate/short responses)
  let partialCalls = 0;
  const partialRes = await runSequentialPracticeGeneration({
    sourceText: 'Class 10 Electricity',
    requestedCount: 30,
    fetcher: async () => {
      partialCalls += 1;
      // Always returns the same 5 questions + 1 duplicate so unique count stops at 5
      return JSON.stringify({
        categories: [
          {
            id: 'mcq',
            title: 'MCQs',
            questions: [
              makeMockMcq(1),
              makeMockMcq(2),
              makeMockMcq(3),
              makeMockMcq(4),
              makeMockMcq(5),
              makeMockMcq(5), // duplicate
            ],
          },
        ],
      });
    },
  });

  assert.ok(partialCalls <= 6, 'Retries and top-ups must stay bounded');
  assert.equal(partialRes.generatedCount, 5);
  assert.equal(partialRes.requestedCount, 30);
  assert.equal(partialRes.isPartial, true);
  assert.match(partialRes.warningMessage ?? '', /Generated 5 of 30/);
});

test('runSequentialMockExamGeneration: preserves MCQ/VSA/SA/LA types cleanly and computes total marks', async () => {
  const result = await runSequentialMockExamGeneration({
    sourceText: 'WBBSE Class 10 Life Science Heredity',
    targetCounts: { mcq: 2, vsa: 2, sa: 1, la: 1 },
    marksPerType: { mcq: 1, vsa: 1, sa: 2, la: 5 },
    subjects: ['Life Science'],
    fetcher: async () =>
      JSON.stringify({
        categories: [
          {
            id: 'mcq',
            title: 'Multiple Choice',
            questions: [makeMockMcq(10, 'Heredity'), makeMockMcq(11, 'Heredity')],
          },
          {
            id: 'vsa',
            title: 'Very Short Answer',
            questions: [
              { id: 'v1', text: 'Define allele.', options: [], answer: 'Alternate form of a gene.', explanation: '1 mark definition', topic: 'Heredity' },
              { id: 'v2', text: 'Name Mendel’s experimental plant.', options: [], answer: 'Pisum sativum (garden pea).', explanation: '1 mark name', topic: 'Heredity' },
            ],
          },
          {
            id: 'sa',
            title: 'Short Answer',
            questions: [
              { id: 's1', text: 'State the Law of Segregation.', options: [], answer: 'Allele pairs separate during gamete formation.', explanation: '2 key points', topic: 'Heredity' },
            ],
          },
          {
            id: 'la',
            title: 'Long Answer',
            questions: [
              { id: 'l1', text: 'Explain Mendel’s dihybrid cross with phenotypic ratio.', options: [], answer: '9:3:3:1 phenotypic ratio in F2 generation.', explanation: '5 marks full cross', topic: 'Heredity' },
            ],
          },
        ],
      }),
  });

  assert.equal(result.generatedCount, 6);
  assert.equal(result.totalMarks, 2 * 1 + 2 * 1 + 1 * 2 + 1 * 5);
  assert.deepEqual(
    result.questions.map((q) => q.kind),
    ['mcq', 'mcq', 'vsa', 'vsa', 'sa', 'la']
  );
  assert.deepEqual(result.questions[2].options, []);
  assert.equal(result.questions[5].marks, 5);
});

test('validateWrittenEvaluationOutput & runPostSubmitWrittenEvaluation: clamps marks, handles blanks & failures safely', async () => {
  const expectedItems = [
    {
      questionIndex: 1,
      kind: 'sa' as const,
      question: 'State Ohm’s Law.',
      modelAnswer: 'V is proportional to I at constant temperature.',
      userAnswer: 'Current is proportional to voltage if temperature stays constant.',
      maxMarks: 2,
    },
  ];

  // Server validation clamps over-maxMarks and negative marks to [0, maxMarks]
  const clamped = validateWrittenEvaluationOutput(
    JSON.stringify({
      evaluations: [
        {
          questionIndex: 1,
          awardedMarks: 9,
          maxMarks: 100,
          feedback: 'Accurate law statement.',
          missingKeyPoints: [],
          suggestedImprovement: 'Include V = IR.',
        },
      ],
    }),
    expectedItems
  );
  assert.equal(clamped.valid, true);
  assert.equal(clamped.data?.evaluations[0].awardedMarks, 2);
  assert.equal(clamped.data?.evaluations[0].maxMarks, 2);

  // Client post-submit runner: handles MCQ + blank written + AI failure without inventing scores
  const examQuestions = [
    {
      kind: 'mcq' as const,
      question: 'SI unit of resistance?',
      options: ['Ohm', 'Volt', 'Ampere', 'Watt'],
      correctAnswer: 'Ohm',
      explanation: 'Ohm is the SI unit.',
      marks: 1,
      topic: 'Electricity',
    },
    {
      kind: 'sa' as const,
      question: 'State Ohm’s Law.',
      options: [],
      correctAnswer: 'V = IR at constant temperature.',
      modelAnswer: 'V = IR at constant temperature.',
      explanation: 'Mention constant temperature.',
      marks: 2,
      topic: 'Electricity',
    },
    {
      kind: 'la' as const,
      question: 'Derive equivalent resistance in series.',
      options: [],
      correctAnswer: 'R = R1 + R2 + R3',
      modelAnswer: 'R = R1 + R2 + R3',
      explanation: 'Full derivation',
      marks: 5,
      topic: 'Electricity',
    },
  ];

  const answers = {
    0: 'Ohm',
    1: 'Current is proportional to potential difference at constant temperature.',
    2: '', // Blank answer
  };

  assert.equal(isMcqAnswerCorrect(examQuestions[0], answers[0]), true);

  // Case A: Offline or failed evaluation -> marks attempted written item as pending_review (never fabricates score)
  const failedEval = await runPostSubmitWrittenEvaluation({
    questions: examQuestions,
    answers,
    isOnline: true,
    fetcher: async () => {
      throw new Error('503 temporary outage');
    },
  });

  assert.equal(failedEval.evaluations[1].status, 'pending_review');
  assert.equal(failedEval.evaluations[2].status, 'evaluated');
  assert.equal(failedEval.evaluations[2].awardedMarks, 0);

  const summaryPending = computeExamPerformanceSummary({
    questions: examQuestions,
    answers,
    writtenEvaluations: failedEval.evaluations,
  });
  assert.equal(summaryPending.mcqObtainedMarks, 1);
  assert.equal(summaryPending.writtenPendingCount, 1);
  assert.equal(summaryPending.hasPendingWrittenReview, true);
  assert.equal(summaryPending.totalMarks, 8);
});

test('sanitizePersistedQuizSets: keeps legacy MCQ-only papers and new mixed papers compatible', () => {
  const hydrated = sanitizePersistedQuizSets([
    {
      id: 'legacy-1',
      noteId: '',
      title: 'Legacy Paper',
      questions: [
        {
          question: '2 + 2 = ?',
          options: ['3', '4', '5', '6'],
          correctAnswer: '4',
          explanation: 'Addition',
        },
      ],
    },
    {
      id: 'mixed-1',
      noteId: 'n-1',
      title: 'Mixed Paper',
      examMode: 'mixed',
      totalMarks: 7,
      questions: [
        {
          kind: 'la',
          question: 'Explain refraction.',
          options: [],
          correctAnswer: 'Bending of light.',
          modelAnswer: 'Bending of light across media.',
          explanation: '5m breakdown',
          marks: 5,
        },
      ],
    },
  ]);

  assert.equal(hydrated.length, 2);
  assert.equal(hydrated[0].questions[0].kind, 'mcq');
  assert.equal(hydrated[1].questions[0].kind, 'la');
  assert.equal(hydrated[1].questions[0].marks, 5);
});
