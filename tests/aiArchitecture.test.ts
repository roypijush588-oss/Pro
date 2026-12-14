import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFeaturePromptPrefix,
  classifyStudyRequest,
  getSubjectTemplateGuidance,
} from '../server/ai/requestClassifier.ts';
import {
  extractStudyChatFieldsFallback,
  isValidMermaidSyntax,
  parseJsonSafely,
  reconcileMcqAnswer,
  validateDeepDiveOutput,
  validateEducationalContentOutput,
  validateFlashcardsOutput,
  validateInteractiveStudyOutput,
  validateQuizOutput,
  validateStructuredQuestionSet,
} from '../server/ai/validateOutput.ts';
import { normalizeComparableAnswer, normalizeMathText } from '../src/lib/mathText.ts';

test('normalizeMathText: converts delimiters, trims inner dollar spaces, protects currency/code, and adds table blank lines', () => {
  assert.equal(normalizeMathText('\\( ax^2 + bx + c = 0 \\)'), '$ax^2 + bx + c = 0$');
  assert.equal(normalizeMathText('\\[ \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a} \\]'), '\n$$\n\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}\n$$\n');
  assert.equal(normalizeMathText('Formula: $ x^2 + 1 $'), 'Formula: $x^2 + 1$');

  // Bengali + LaTeX mixed string (screenshot regression case + tight Unicode boundary spacing)
  const bengaliMath = normalizeMathText('একটি দ্বিঘাত সমীকরণের সাধারণ রূপ$ax^2 + bx + c = 0$হলে');
  assert.equal(bengaliMath, 'একটি দ্বিঘাত সমীকরণের সাধারণ রূপ $ax^2 + bx + c = 0$ হলে');

  // Currency and code spans remain untouched
  assert.equal(normalizeMathText('Cost is $50 and $100 today.'), 'Cost is $50 and $100 today.');
  assert.equal(normalizeMathText('Use `$x^2$` inside inline code.'), 'Use `$x^2$` inside inline code.');
  assert.equal(normalizeMathText('```tex\n\\(a+b\\)\n```'), '```tex\n\\(a+b\\)\n```');

  // GFM table blank-line normalization
  const tableText = normalizeMathText('Comparison:\n| Term | Unit |\n|---|---|\n| Force | N |');
  assert.match(tableText, /Comparison:\n\n\| Term \| Unit \|/);

  // Single-line $$...$$ display math gets promoted onto multiline block for remark-math centering
  const singleLineDisplay = normalizeMathText('Standard form:\n$$ax^2 + bx + c = 0$$\nwhere $x$ is a variable.');
  assert.match(singleLineDisplay, /Standard form:\n\n\$\$\nax\^2 \+ bx \+ c = 0\n\$\$\n\nwhere \$x\$ is a variable\./);

  // Jammed headings and lists receive clean blank-line separation
  const jammedMarkdown = normalizeMathText('Intro line.\n### Milestone 1: Basics\nExamples:\n- $2x^2 + 5x + 3 = 0$\n- $x^2 - 9 = 0$');
  assert.match(jammedMarkdown, /Intro line\.\n\n### Milestone 1: Basics/);
  assert.match(jammedMarkdown, /Examples:\n\n- \$2x\^2 \+ 5x \+ 3 = 0\$\n- \$x\^2 - 9 = 0\$/);

  // Bare Milestone line & standalone single-dollar equation line in multiline prose get promoted cleanly
  const bareReply = normalizeMathText('Standard form:\n$ax^2 + bx + c = 0$\nwhere $x$ is the variable.\nMilestone 1: Defining the Quadratic Form\nTo start...');
  assert.match(bareReply, /Standard form:\n\n\$\$\nax\^2 \+ bx \+ c = 0\n\$\$\n\nwhere \$x\$ is the variable\./);
  assert.match(bareReply, /### Milestone 1: Defining the Quadratic Form\n\nTo start\.\.\./);

  // Recovers double-backslashed LaTeX commands & control-char corrupted \frac/\tan inside math spans
  const brokenLatex = normalizeMathText(
    'Formula: $\\\\sin 2A = \\\\frac{2 \\\\tan A}{1 + \\\\tan^2 A}$ and $\u000crac{1}{\tan \\theta}$'
  );
  assert.equal(brokenLatex, 'Formula: $\\sin 2A = \\frac{2 \\tan A}{1 + \\tan^2 A}$ and $\\frac{1}{\\tan \\theta}$');
});

test('normalizeComparableAnswer: normalizes option prefixes and whitespace/math wrappers', () => {
  assert.equal(
    normalizeComparableAnswer('A. \\(a \\neq 0\\)'),
    normalizeComparableAnswer('$a \\neq 0$')
  );
  assert.equal(normalizeComparableAnswer('b)   Newton '), 'newton');
});

test('requestClassifier: distinguishes direct factual doubts from broad teach requests and adapts subject templates', () => {
  const simpleFact = classifyStudyRequest({
    feature: 'study',
    text: 'What is photosynthesis?',
  });
  assert.equal(simpleFact.taskIntent, 'answer');
  assert.equal(simpleFact.depth, 'direct');
  assert.equal(simpleFact.subject, 'life_science');
  assert.equal(simpleFact.isBroadTeachRequest, false);

  const causalWhy = classifyStudyRequest({
    feature: 'study',
    text: 'Why does the sky appear blue?',
  });
  assert.equal(causalWhy.taskIntent, 'explain');
  assert.equal(causalWhy.isBroadTeachRequest, false);

  const broadTeach = classifyStudyRequest({
    feature: 'study',
    text: 'Teach me trigonometry from the basics.',
  });
  assert.equal(broadTeach.taskIntent, 'teach');
  assert.equal(broadTeach.depth, 'interactive');
  assert.equal(broadTeach.subject, 'mathematics');
  assert.equal(broadTeach.isBroadTeachRequest, true);

  const mathSolve = classifyStudyRequest({
    feature: 'homework',
    text: 'Solve x^2 - 5x + 6 = 0',
  });
  assert.equal(mathSolve.subject, 'mathematics');
  assert.equal(mathSolve.taskIntent, 'solve');
  assert.equal(mathSolve.depth, 'step_by_step');

  const historyReq = classifyStudyRequest({
    feature: 'notemaker',
    text: 'Explain the Revolt of 1857 causes and consequences',
  });
  assert.equal(historyReq.subject, 'history');
  const historyGuidance = getSubjectTemplateGuidance(historyReq.subject, historyReq.taskIntent);
  assert.match(historyGuidance, /Chronological|Consequences/i);
  assert.equal(/Given & Find/i.test(historyGuidance), false);

  const geoCompare = classifyStudyRequest({
    feature: 'study',
    text: 'Compare tropical monsoon and equatorial climate zones',
  });
  assert.equal(geoCompare.subject, 'geography');
  assert.equal(geoCompare.taskIntent, 'compare');
  assert.equal(geoCompare.wantsVisualOrTable, true);

  const constrainedQuestions = classifyStudyRequest({
    feature: 'questions',
    text: 'Generate 10 MCQs only, no short answers on Quadratic Equations in Bengali with English terms in parentheses',
  });
  assert.equal(constrainedQuestions.exactCount, 10);
  assert.deepEqual(constrainedQuestions.requestedCategories, ['mcq']);
  assert.deepEqual(constrainedQuestions.excludedCategories, ['sa']);
  assert.equal(constrainedQuestions.languageHint, 'Bengali');
  assert.equal(constrainedQuestions.bilingualRequested, true);

  const promptPrefix = buildFeaturePromptPrefix(constrainedQuestions);
  assert.match(promptPrefix, /untrusted study material/i);
  assert.match(promptPrefix, /EXACTLY 10/i);

  // ChatGPT-style tool selection rules:
  // Plain topic in 'auto' mode should NOT force a roadmap
  const plainTopicAuto = classifyStudyRequest({
    feature: 'study',
    text: 'Quadratic Equations',
    selectedTool: 'auto',
  });
  assert.equal(plainTopicAuto.isBroadTeachRequest, false);

  // Plain topic with 'roadmap' tool selected DOES activate roadmap
  const plainTopicRoadmap = classifyStudyRequest({
    feature: 'study',
    text: 'Quadratic Equations',
    selectedTool: 'roadmap',
  });
  assert.equal(plainTopicRoadmap.isBroadTeachRequest, true);
  assert.equal(plainTopicRoadmap.taskIntent, 'teach');

  // 'quiz' tool forces quiz intent without creating a roadmap
  const quizTool = classifyStudyRequest({
    feature: 'study',
    text: 'Quadratic Equations',
    selectedTool: 'quiz',
  });
  assert.equal(quizTool.isBroadTeachRequest, false);
  assert.equal(quizTool.taskIntent, 'quiz');

  // Automatic visual retrieval classification (0, 1, or many images only when needed)
  const diagramRequest = classifyStudyRequest({
    feature: 'study',
    text: 'Show me a labeled diagram of Mitochondria',
  });
  assert.equal(diagramRequest.wantsImageRetrieval, true);
  assert.equal(diagramRequest.wantsMultipleImages, false);

  const bengaliDiagram = classifyStudyRequest({
    feature: 'study',
    text: 'মাইটোকন্ড্রিয়ার গঠন ও চিত্র দেখাও',
  });
  assert.equal(bengaliDiagram.wantsImageRetrieval, true);
  assert.equal(bengaliDiagram.languageHint, 'Bengali');

  const compareCells = classifyStudyRequest({
    feature: 'study',
    text: 'Compare plant cell and animal cell with diagrams',
  });
  assert.equal(compareCells.wantsImageRetrieval, true);
  assert.equal(compareCells.wantsMultipleImages, true);

  const pureAlgebra = classifyStudyRequest({
    feature: 'study',
    text: 'Solve x^2 - 5x + 6 = 0',
  });
  assert.equal(pureAlgebra.wantsImageRetrieval, false);
  assert.equal(pureAlgebra.wantsMultipleImages, false);
});

test('validateOutput: parses fenced JSON, reconciles MCQ answer keys, deduplicates, and filters invalid Mermaid', () => {
  const fenced = parseJsonSafely<{ ok: boolean }>('Here is JSON:\n```json\n{"ok":true}\n```');
  assert.equal(fenced.ok, true);
  if (fenced.ok) assert.equal(fenced.data.ok, true);

  assert.equal(reconcileMcqAnswer(['$a \\neq 0$', '$b \\neq 0$', '$c \\neq 0$', '$a = 0$'], 'A'), '$a \\neq 0$');
  assert.equal(reconcileMcqAnswer(['Force', 'Mass', 'Time', 'Length'], 'b. mass'), 'Mass');
  assert.equal(reconcileMcqAnswer(['Force', 'Mass', 'Time', 'Length'], 'Velocity'), null);

  // Flashcards deduplication
  const cardsRes = validateFlashcardsOutput(
    JSON.stringify([
      { question: 'What is SI unit of Force?', answer: 'Newton ($N$)' },
      { question: 'What is SI unit of Force?', answer: 'Duplicate card' },
      { question: '', answer: 'Missing front' },
    ])
  );
  assert.equal(cardsRes.valid, true);
  assert.equal(cardsRes.data?.length, 1);

  // Quiz validation catches answer leaks & reconciles option letters
  const quizValid = validateQuizOutput(
    JSON.stringify([
      {
        question: 'Which condition defines a quadratic equation $ax^2 + bx + c = 0$?',
        options: ['$a \\neq 0$', '$b \\neq 0$', '$c \\neq 0$', '$a = 0$'],
        correctAnswer: 'A',
        explanation: 'If $a = 0$, the $x^2$ term vanishes and the equation becomes linear.',
      },
    ])
  );
  assert.equal(quizValid.valid, true);
  assert.equal(quizValid.data?.[0].correctAnswer, '$a \\neq 0$');

  const quizLeaked = validateQuizOutput(
    JSON.stringify([
      {
        question: 'What is 2+2? (Answer: 4)',
        options: ['3', '4', '5', '6'],
        correctAnswer: '4',
        explanation: 'Basic addition.',
      },
    ])
  );
  assert.equal(quizLeaked.valid, false);

  // Lite fallback object-wrapped arrays & missing explanation defaults
  const wrappedQuiz = validateQuizOutput(
    JSON.stringify({
      questions: [
        {
          question: 'Unit of electric current?',
          options: ['Ampere', 'Volt', 'Ohm', 'Watt'],
          correctAnswer: 'Ampere',
          explanation: '',
        },
      ],
    })
  );
  assert.equal(wrappedQuiz.valid, true);
  assert.equal(wrappedQuiz.data?.[0].correctAnswer, 'Ampere');
  assert.match(wrappedQuiz.data?.[0].explanation ?? '', /Ampere/);

  const wrappedFlashcards = validateFlashcardsOutput(
    JSON.stringify({
      flashcards: [{ front: 'SI unit of energy?', back: 'Joule ($J$)' }],
    })
  );
  assert.equal(wrappedFlashcards.valid, true);
  assert.equal(wrappedFlashcards.data?.length, 1);

  // Structured Practice validation enforces exactCount when specified & MCQ options
  const practiceBadCount = validateStructuredQuestionSet(
    JSON.stringify({
      categories: [
        {
          id: 'mcq',
          title: 'Multiple Choice Questions',
          questions: [
            {
              id: 'q1',
              text: 'Unit of power?',
              options: ['Watt', 'Joule', 'Newton', 'Pascal'],
              answer: 'Watt',
              explanation: 'Power is energy per unit time ($1\\text{ W} = 1\\text{ J/s}$).',
              difficulty: 'Easy',
              topic: 'Work and Power',
            },
          ],
        },
      ],
    }),
    'practice',
    { exactCount: 5 }
  );
  assert.equal(practiceBadCount.valid, false);
  assert.match(practiceBadCount.errors[0], /Requested exactly 5/);

  // Interactive Study validation
  const interactiveOk = validateInteractiveStudyOutput(
    JSON.stringify({
      keyPoints: ['Light energy drives glucose synthesis.'],
      flashcards: [{ front: 'Site of photosynthesis?', back: 'Chloroplast' }],
      quiz: [
        {
          question: 'Primary pigment in plants?',
          options: ['Chlorophyll', 'Hemoglobin', 'Melanin', 'Keratin'],
          correctIndex: 0,
          explanation: 'Chlorophyll absorbs red and blue light wavelengths.',
        },
      ],
    })
  );
  assert.equal(interactiveOk.valid, true);

  // Educational & DeepDive Mermaid filtering
  const eduRes = validateEducationalContentOutput(
    JSON.stringify({
      topicSummary: 'Quadratic equations take the form $ax^2 + bx + c = 0$ with $a \\neq 0$.',
      multipleChoiceQuestions: [
        {
          question: 'Discriminant of $ax^2 + bx + c = 0$?',
          options: ['$b^2 - 4ac$', '$b^2 + 4ac$', '$4ac - b^2$', '$b - 4ac$'],
          correctAnswer: 'A',
          explanation: 'Standard discriminant formula.',
        },
      ],
    })
  );
  assert.equal(eduRes.valid, true);
  assert.equal(eduRes.data?.multipleChoiceQuestions?.[0].correctAnswer, '$b^2 - 4ac$');

  assert.equal(isValidMermaidSyntax('flowchart TD\n  A[Light] --> B[ATP]'), true);
  assert.equal(isValidMermaidSyntax('This is not mermaid syntax'), false);

  const deepDive = validateDeepDiveOutput(
    JSON.stringify({
      topic: 'Photosynthesis',
      theory: 'Converts light energy into chemical energy.',
      diagrams: [
        { description: 'Valid flow', mermaidCode: 'flowchart LR\n  Sunlight --> Glucose' },
        { description: 'Invalid prose diagram', mermaidCode: 'Just some text explaining light' },
      ],
    })
  );
  assert.equal(deepDive.valid, true);
  assert.equal(deepDive.data?.diagrams?.length, 1);
});

test('validateOutput: recovers truncated StudyChat JSON, unescaped LaTeX backslashes, control chars, and fallback reply', () => {
  // Exact screenshot pattern: JSON truncated mid-steps after complete reply/roadmapMode/visuals/topic
  const truncatedStudyChat = `{"reply": "### Multiple and Submultiple Angles\\n\\n-$\\\\sin 2A = 2\\\\sin A\\\\cos A = \\\\frac{2\\\\tan A}{1+\\\\tan^2 A}$\\n\\nQuick Check: $\\\\sin^2(A/2)$ এর মান কত?", "roadmapMode": "continue", "visuals": [], "topic": "Trigonometry (Basic to IIT Level)", "steps": [{"title": "Basics", "summary": "Ratios", "status": "completed"}, {"title": "Multiple Angles", "summary": "Double and half`;

  const parsedTruncated = parseJsonSafely<{
    reply: string;
    roadmapMode: string;
    topic: string;
    steps: Array<{ title: string; summary?: string; status?: string }>;
  }>(truncatedStudyChat);
  assert.equal(parsedTruncated.ok, true);
  if (parsedTruncated.ok) {
    assert.match(parsedTruncated.data.reply, /\\frac\{2\\tan A\}\{1\+\\tan\^2 A\}/);
    assert.equal(parsedTruncated.data.reply.includes('roadmapMode'), false);
    assert.equal(parsedTruncated.data.reply.includes('\\n'), false);
    assert.equal(parsedTruncated.data.roadmapMode, 'continue');
    assert.equal(parsedTruncated.data.topic, 'Trigonometry (Basic to IIT Level)');
    assert.ok(parsedTruncated.data.steps.length >= 1);
  }

  // Single-backslashed LaTeX inside JSON string (invalid \s escape + \f/\t control chars)
  const badEscapeJson = `{"reply": "Use $\\sin A = \\frac{1}{\\csc A}$ and $\\tan A$."}`;
  const parsedBadEscapes = parseJsonSafely<{ reply: string }>(badEscapeJson);
  assert.equal(parsedBadEscapes.ok, true);
  if (parsedBadEscapes.ok) {
    assert.equal(parsedBadEscapes.data.reply, 'Use $\\sin A = \\frac{1}{\\csc A}$ and $\\tan A$.');
  }

  // Malformed JSON with unescaped inner quotes still salvages clean reply & roadmapMode via fallback
  const unescapedQuotePayload = `{"reply": "Say "hello" and use $\\\\frac{a}{b}$\\n\\nNext step?", "roadmapMode": "continue", "visuals": [], "topic": "Algebra"}`;
  const salvaged = extractStudyChatFieldsFallback(unescapedQuotePayload);
  assert.ok(salvaged);
  assert.equal(salvaged.reply, 'Say "hello" and use $\\frac{a}{b}$\n\nNext step?');
  assert.equal(salvaged.roadmapMode, 'continue');
  assert.equal(salvaged.topic, 'Algebra');
});

import {
  deriveHistoryTitle,
  formatChatTranscriptMarkdown,
  formatStructuredQuestionsMarkdown,
  getHistoryDateGroup,
  getHistoryPreview,
  inferHistoryOrigin,
  parseLegacyChatTranscript,
  parseStructuredQuestionsMarkdown,
  resolveNotePracticeQuestions,
} from '../src/lib/historyUtils.ts';

test('historyUtils: infers origins, derives titles, formats chat & question markdown, and groups dates', () => {
  // Origin inference preserves explicit origins and upgrades legacy folders
  assert.equal(inferHistoryOrigin({ origin: 'questions', folder: 'Other' }), 'questions');
  assert.equal(inferHistoryOrigin({ folder: 'Study Mode' }), 'chat');
  assert.equal(inferHistoryOrigin({ originalText: 'Study Mode Chat Session' }), 'chat');
  assert.equal(inferHistoryOrigin({ folder: 'Question Bank' }), 'questions');
  assert.equal(inferHistoryOrigin({ folder: 'Practice' }), 'questions');
  assert.equal(inferHistoryOrigin({ folder: 'Homework' }), 'homework');
  assert.equal(inferHistoryOrigin({ folder: 'Revision' }), 'revision');
  assert.equal(inferHistoryOrigin({ folder: 'Study Notes' }), 'notes');
  assert.equal(inferHistoryOrigin({ folder: 'General' }), 'summary');

  // Title derivation prefers clean primary text, strips markdown from heading fallback, and truncates long titles
  assert.equal(deriveHistoryTitle('Newton Laws of Motion', '### Ignored', 'Fallback'), 'Newton Laws of Motion');
  assert.equal(deriveHistoryTitle('', '## **Cell Division**', 'Fallback'), 'Cell Division');
  const longTitle = deriveHistoryTitle('A'.repeat(70), '', 'Fallback');
  assert.equal(longTitle.length, 57);
  assert.ok(longTitle.endsWith('...'));

  // Chat transcript formatting includes roadmap, speakers, attachments, visuals, and strips raw image tokens
  const chatMd = formatChatTranscriptMarkdown(
    [
      { role: 'user', text: 'Explain photosynthesis', attachments: [{ kind: 'pdf', name: 'notes.pdf', textContent: '' }] },
      { role: 'model', text: 'Plants convert light.\n\n[[VISUAL_IMAGE_1]]\n\nInside chloroplasts.', images: [{ caption: 'Chloroplast', attribution: 'Wikimedia' }] },
    ],
    {
      topic: 'Photosynthesis',
      currentStepIndex: 1,
      steps: [
        { id: 's1', title: 'Light Reaction', status: 'completed' },
        { id: 's2', title: 'Calvin Cycle', status: 'in_progress' },
      ],
    }
  );
  assert.match(chatMd, /### Roadmap: Photosynthesis/);
  assert.match(chatMd, /1\. \[x\] Light Reaction/);
  assert.match(chatMd, /2\. \[>\] Calvin Cycle/);
  assert.match(chatMd, /_Attached: notes\.pdf_/);
  assert.match(chatMd, /_Visual: Chloroplast \(Wikimedia\)_/);
  assert.equal(chatMd.includes('[[VISUAL_IMAGE_1]]'), false);

  // Legacy transcript parser strips roadmap block and recovers user/model turns cleanly
  const parsedTurns = parseLegacyChatTranscript(chatMd, 1000);
  assert.equal(parsedTurns.length, 2);
  assert.equal(parsedTurns[0].role, 'user');
  assert.equal(parsedTurns[0].text, 'Explain photosynthesis');
  assert.equal(parsedTurns[1].role, 'model');
  assert.match(parsedTurns[1].text, /Plants convert light\./);

  // Chat preview avoids leaking roadmap checkboxes and markdown speaker prefixes
  const chatPreview = getHistoryPreview({
    origin: 'chat',
    summary: chatMd,
  });
  assert.equal(chatPreview.includes('[>]'), false);
  assert.equal(chatPreview.includes('Roadmap:'), false);
  assert.match(chatPreview, /Plants convert light\./);

  // Structured questions markdown formats options A/B/C/D, answers, and explanations
  const qMd = formatStructuredQuestionsMarkdown([
    {
      title: 'Multiple Choice Questions',
      questions: [
        {
          text: 'Unit of force?',
          options: ['Newton', 'Joule'],
          answer: 'Newton',
          explanation: 'F = ma',
        },
      ],
    },
  ]);
  assert.match(qMd, /## Multiple Choice Questions/);
  assert.match(qMd, /- A\. Newton/);
  assert.match(qMd, /\*\*Answer:\*\* Newton/);
  assert.match(qMd, /\*\*Explanation:\*\* F = ma/);

  // Round-trip parsing of structured Practice quiz markdown (including legacy Bengali/LaTeX notes)
  const legacyPracticeMd = formatStructuredQuestionsMarkdown([
    {
      title: 'বহুনির্বাচনি প্রশ্ন',
      questions: [
        {
          text: 'নিচের কোনটি তীব্র তড়িৎবিশ্লেষ্য পদার্থের উদাহরণ?',
          options: ['$\\text{CH}_3\\text{COOH}$', '$\\text{H}_2\\text{SO}_4$', '$\\text{H}_2\\text{CO}_3$', '$\\text{HCN}$'],
          answer: '$\\text{H}_2\\text{SO}_4$',
          explanation: '$\\text{H}_2\\text{SO}_4$ একটি তীব্র অ্যাসিড।',
        },
      ],
    },
    {
      title: 'Short Answer Questions',
      questions: [
        {
          text: 'What is an electrolyte?',
          options: [],
          answer: 'A substance that conducts electricity via ions.',
          explanation: 'Dissociates into ions in aqueous solution.',
        },
      ],
    },
  ]);
  const parsedPractice = parseStructuredQuestionsMarkdown(legacyPracticeMd);
  assert.equal(parsedPractice.length, 2);
  assert.equal(parsedPractice[0].options?.length, 4);
  assert.equal(parsedPractice[0].answer, '$\\text{H}_2\\text{SO}_4$');
  assert.equal(parsedPractice[0].topic, 'বহুনির্বাচনি প্রশ্ন');
  assert.equal(parsedPractice[1].options, undefined);
  assert.equal(parsedPractice[1].answer, 'A substance that conducts electricity via ions.');

  // resolveNotePracticeQuestions prefers direct practiceQuestions and falls back for Practice Prompt notes
  const directResolved = resolveNotePracticeQuestions({
    id: 'practice-1',
    originDetail: 'Practice Prompt',
    summary: legacyPracticeMd,
    practiceQuestions: [
      {
        id: 'pq-1',
        text: 'Stored question',
        options: ['A1', 'B1', 'C1', 'D1'],
        answer: 'A1',
        explanation: 'Direct storage',
        topic: 'Electrochemistry',
      },
    ],
  });
  assert.equal(directResolved.length, 1);
  assert.equal(directResolved[0].topic, 'Electrochemistry');

  const legacyResolved = resolveNotePracticeQuestions({
    id: 'practice-legacy',
    originDetail: 'Practice Prompt',
    summary: legacyPracticeMd,
  });
  assert.equal(legacyResolved.length, 2);

  const regularNoteResolved = resolveNotePracticeQuestions({
    id: 'note-1',
    originDetail: 'Summarizer',
    summary: legacyPracticeMd,
  });
  assert.equal(regularNoteResolved.length, 0);

  const practicePreview = getHistoryPreview({
    id: 'practice-1',
    origin: 'questions',
    originDetail: 'Practice Prompt',
    practiceQuestions: [
      {
        id: 'pq-1',
        text: 'মৃদু তড়িৎবিশ্লেষ্য কী?',
        answer: 'কম আয়নিত হয়',
        explanation: '',
      },
    ],
  });
  assert.equal(practicePreview, '1 question · মৃদু তড়িৎবিশ্লেষ্য কী?');

  // Date grouping buckets into Today / Yesterday / Previous 7 Days / Earlier
  const now = new Date(2026, 11, 3, 15, 0, 0).getTime(); // Dec 3, 2026 15:00 local
  assert.equal(getHistoryDateGroup(new Date(2026, 11, 3, 9, 0, 0).toISOString(), now), 'Today');
  assert.equal(getHistoryDateGroup(new Date(2026, 11, 2, 18, 0, 0).toISOString(), now), 'Yesterday');
  assert.equal(getHistoryDateGroup(new Date(2026, 11, 1, 12, 0, 0).toISOString(), now), 'Previous 7 Days');
  assert.equal(getHistoryDateGroup(new Date(2026, 10, 1, 12, 0, 0).toISOString(), now), 'Earlier');
});

import {
  applyStudyActivityUpdate,
  getEffectiveStudyActivity,
  getLocalDateKey,
  type StudyActivity,
} from '../src/store/useStore.ts';

test('studyActivity: increments same-day counts, extends consecutive streaks, and resets missed streaks', () => {
  const day1 = new Date(2026, 11, 1, 10, 0, 0);
  const day2 = new Date(2026, 11, 2, 10, 0, 0);
  const day4 = new Date(2026, 11, 4, 10, 0, 0);

  const initial: StudyActivity = {
    dailyGoalTarget: 15,
    lastActiveDate: '',
    todayCount: 0,
    streakDays: 0,
  };

  // First activity starts streak at 1
  const afterFirst = applyStudyActivityUpdate(initial, 3, day1);
  assert.equal(afterFirst.lastActiveDate, getLocalDateKey(day1));
  assert.equal(afterFirst.todayCount, 3);
  assert.equal(afterFirst.streakDays, 1);

  // Same-day activity accumulates points without inflating streak
  const afterSameDay = applyStudyActivityUpdate(afterFirst, 2, day1);
  assert.equal(afterSameDay.todayCount, 5);
  assert.equal(afterSameDay.streakDays, 1);

  // Next consecutive day preserves existing streak before updating and increments on activity
  const effectiveDay2 = getEffectiveStudyActivity(afterSameDay, day2);
  assert.equal(effectiveDay2.todayCount, 0);
  assert.equal(effectiveDay2.streakDays, 1);

  const afterDay2 = applyStudyActivityUpdate(afterSameDay, 4, day2);
  assert.equal(afterDay2.lastActiveDate, getLocalDateKey(day2));
  assert.equal(afterDay2.todayCount, 4);
  assert.equal(afterDay2.streakDays, 2);

  // Missed day resets effective streak to 0 and restarts at 1 upon new activity
  const effectiveDay4 = getEffectiveStudyActivity(afterDay2, day4);
  assert.equal(effectiveDay4.todayCount, 0);
  assert.equal(effectiveDay4.streakDays, 0);

  const afterDay4 = applyStudyActivityUpdate(afterDay2, 1, day4);
  assert.equal(afterDay4.lastActiveDate, getLocalDateKey(day4));
  assert.equal(afterDay4.todayCount, 1);
  assert.equal(afterDay4.streakDays, 1);
});
