import type {
  DeepDiveContent,
  EducationalContent,
  MCQ,
  Question,
} from "../../types.ts";

export interface ValidationResult<T> {
  valid: boolean;
  data: T | null;
  errors: string[];
}

export interface FlashcardOutput {
  id: string;
  question: string;
  answer: string;
}

export interface QuizOutputItem {
  question: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
}

export interface InteractiveStudyOutput {
  keyPoints: string[];
  flashcards: Array<{ front: string; back: string }>;
  quiz: Array<{
    question: string;
    options: string[];
    correctIndex: number;
    explanation: string;
  }>;
}

export interface StructuredQuestionOutput {
  id: string;
  text: string;
  options?: string[];
  answer: string;
  explanation: string;
  difficulty: "Easy" | "Medium" | "Hard";
  topic: string;
}

export interface StructuredCategoryOutput {
  id: string;
  title: string;
  questions: StructuredQuestionOutput[];
}

export interface StructuredQuestionSetOutput {
  categories: StructuredCategoryOutput[];
}

const VALID_MERMAID_HEADER_RE =
  /^(?:%%\{[\s\S]*?\}%%\s*)?(?:graph|flowchart|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie|mindmap|timeline|quadrantChart|gitGraph|requirementDiagram)\b/;

export function cleanJsonText(raw: string): string {
  let text = raw
    .replace(/^\uFEFF/, "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  // If still wrapped inside prose, extract outermost object or array
  const firstBrace = text.indexOf("{");
  const firstBracket = text.indexOf("[");
  if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) {
    const lastBrace = text.lastIndexOf("}");
    if (lastBrace > firstBrace) {
      text = text.slice(firstBrace, lastBrace + 1);
    }
  } else if (firstBracket !== -1) {
    const lastBracket = text.lastIndexOf("]");
    if (lastBracket > firstBracket) {
      text = text.slice(firstBracket, lastBracket + 1);
    }
  }
  return text.trim();
}

export type ParseJsonResult<T> =
  | { ok: true; data: T; error?: string }
  | { ok: false; data?: undefined; error: string };

export function parseJsonSafely<T>(raw: string): ParseJsonResult<T> {
  const cleaned = cleanJsonText(raw);
  if (!cleaned) {
    return { ok: false, error: "Empty JSON response." };
  }
  try {
    return { ok: true, data: JSON.parse(cleaned) as T };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid JSON syntax.",
    };
  }
}

export function normalizeComparableAnswerServer(value: string): string {
  return value
    .replace(/^(?:[A-Da-d])[.)]\s+/, "")
    .replace(/\\\(|\\\)/g, "$")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function isValidMermaidSyntax(code: string): boolean {
  const trimmed = code.trim();
  if (!trimmed || trimmed.length < 10) return false;
  if (!VALID_MERMAID_HEADER_RE.test(trimmed)) return false;
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("%%"));
  return lines.length >= 2;
}

export function reconcileMcqAnswer(options: string[], rawAnswer: string): string | null {
  if (!Array.isArray(options) || options.length < 2) return null;
  const trimmedAnswer = String(rawAnswer ?? "").trim();
  if (!trimmedAnswer) return null;

  // 1. Exact string match
  const exact = options.find((opt) => opt === trimmedAnswer);
  if (exact !== undefined) return exact;

  // 2. Letter indicator ("A", "B.", "C)", "Option D")
  const letterMatch = trimmedAnswer.match(/^(?:option\s+)?([A-Da-d])(?:[.)])?$/i);
  if (letterMatch) {
    const idx = letterMatch[1].toUpperCase().charCodeAt(0) - 65;
    if (idx >= 0 && idx < options.length) {
      return options[idx];
    }
  }

  // 3. Prefixed form ("A. option text") or whitespace/LaTeX normalized equality
  const normAns = normalizeComparableAnswerServer(trimmedAnswer);
  if (normAns) {
    const matched = options.find((opt) => normalizeComparableAnswerServer(opt) === normAns);
    if (matched !== undefined) return matched;
  }

  return null;
}

function normalizeQuestionKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/\$+/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function hasAnswerLeakInQuestionText(text: string): boolean {
  return /\(\s*(?:ans(?:wer)?|correct answer)\s*[:=]/i.test(text);
}

function normalizeDifficulty(raw: unknown): "Easy" | "Medium" | "Hard" {
  if (typeof raw === "string") {
    const lower = raw.trim().toLowerCase();
    if (lower === "easy") return "Easy";
    if (lower === "hard") return "Hard";
  }
  return "Medium";
}

export function validateFlashcardsOutput(raw: string): ValidationResult<FlashcardOutput[]> {
  const parsed = parseJsonSafely<unknown>(raw);
  if (!parsed.ok) {
    return { valid: false, data: null, errors: [parsed.error ?? "Invalid JSON response."] };
  }
  if (!Array.isArray(parsed.data)) {
    return { valid: false, data: null, errors: ["Flashcards response must be a JSON array."] };
  }

  const seen = new Set<string>();
  const cards: FlashcardOutput[] = [];
  const errors: string[] = [];

  for (let i = 0; i < parsed.data.length; i++) {
    const item = parsed.data[i] as Record<string, unknown> | null;
    if (!item || typeof item !== "object") continue;
    const question = String(item.question ?? item.front ?? "").trim();
    const answer = String(item.answer ?? item.back ?? "").trim();
    if (!question || !answer) {
      errors.push(`Flashcard ${i + 1} is missing question or answer.`);
      continue;
    }
    const key = normalizeQuestionKey(question);
    if (seen.has(key)) continue;
    seen.add(key);
    cards.push({
      id: `card-${Date.now()}-${cards.length}`,
      question,
      answer,
    });
  }

  if (cards.length === 0) {
    return { valid: false, data: null, errors: errors.length ? errors : ["No valid flashcards generated."] };
  }

  return { valid: true, data: cards, errors: [] };
}

export function validateQuizOutput(raw: string): ValidationResult<QuizOutputItem[]> {
  const parsed = parseJsonSafely<unknown>(raw);
  if (!parsed.ok) {
    return { valid: false, data: null, errors: [parsed.error ?? "Invalid JSON response."] };
  }
  if (!Array.isArray(parsed.data)) {
    return { valid: false, data: null, errors: ["Quiz response must be a JSON array."] };
  }

  const seen = new Set<string>();
  const items: QuizOutputItem[] = [];
  const errors: string[] = [];

  for (let i = 0; i < parsed.data.length; i++) {
    const rawItem = parsed.data[i] as Record<string, unknown> | null;
    if (!rawItem || typeof rawItem !== "object") {
      errors.push(`Question ${i + 1} is not an object.`);
      continue;
    }

    const question = String(rawItem.question ?? "").trim();
    const rawOptions = Array.isArray(rawItem.options)
      ? rawItem.options.map((o) => String(o ?? "").trim()).filter(Boolean)
      : [];
    const explanation = String(rawItem.explanation ?? "").trim();
    const rawCorrect = String(rawItem.correctAnswer ?? "").trim();

    if (!question || hasAnswerLeakInQuestionText(question)) {
      errors.push(`Question ${i + 1} is empty or leaks the answer in the question prompt.`);
      continue;
    }
    if (rawOptions.length !== 4 || new Set(rawOptions.map(normalizeComparableAnswerServer)).size < 4) {
      errors.push(`Question ${i + 1} must have 4 distinct non-empty options.`);
      continue;
    }

    const resolvedAnswer = reconcileMcqAnswer(rawOptions, rawCorrect);
    if (!resolvedAnswer) {
      errors.push(`Question ${i + 1} correctAnswer "${rawCorrect}" does not match any of the 4 options.`);
      continue;
    }

    if (!explanation) {
      errors.push(`Question ${i + 1} is missing an explanation.`);
      continue;
    }

    const key = normalizeQuestionKey(question);
    if (seen.has(key)) continue;
    seen.add(key);

    items.push({
      question,
      options: rawOptions,
      correctAnswer: resolvedAnswer,
      explanation,
    });
  }

  if (items.length === 0 || errors.length > Math.floor(parsed.data.length / 2)) {
    return {
      valid: false,
      data: items.length > 0 ? items : null,
      errors: errors.length ? errors : ["No valid quiz questions generated."],
    };
  }

  return { valid: true, data: items, errors: [] };
}

export function validateInteractiveStudyOutput(
  raw: string
): ValidationResult<InteractiveStudyOutput> {
  const parsed = parseJsonSafely<Record<string, unknown>>(raw);
  if (!parsed.ok) {
    return { valid: false, data: null, errors: [parsed.error ?? "Invalid JSON response."] };
  }

  const obj = parsed.data;
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return { valid: false, data: null, errors: ["Interactive study payload must be an object."] };
  }

  const errors: string[] = [];
  const keyPoints = Array.isArray(obj.keyPoints)
    ? obj.keyPoints.map((k) => String(k ?? "").trim()).filter(Boolean)
    : [];
  if (keyPoints.length === 0) {
    errors.push("keyPoints must be a non-empty array of strings.");
  }

  const flashcards = Array.isArray(obj.flashcards)
    ? obj.flashcards
        .map((f) => {
          const rec = f as Record<string, unknown>;
          return {
            front: String(rec?.front ?? rec?.question ?? "").trim(),
            back: String(rec?.back ?? rec?.answer ?? "").trim(),
          };
        })
        .filter((f) => f.front && f.back)
    : [];
  if (flashcards.length === 0) {
    errors.push("flashcards must contain at least one valid {front, back} card.");
  }

  const quiz: InteractiveStudyOutput["quiz"] = [];
  if (Array.isArray(obj.quiz)) {
    for (let i = 0; i < obj.quiz.length; i++) {
      const q = obj.quiz[i] as Record<string, unknown>;
      const question = String(q?.question ?? "").trim();
      const options = Array.isArray(q?.options)
        ? q.options.map((o) => String(o ?? "").trim()).filter(Boolean)
        : [];
      const explanation = String(q?.explanation ?? "").trim();
      const idx =
        typeof q?.correctIndex === "number" && Number.isInteger(q.correctIndex)
          ? q.correctIndex
          : Number.parseInt(String(q?.correctIndex ?? ""), 10);

      if (!question || options.length !== 4 || !Number.isInteger(idx) || idx < 0 || idx > 3 || !explanation) {
        errors.push(`Quiz item ${i + 1} must have question, 4 options, valid correctIndex (0-3), and explanation.`);
        continue;
      }
      quiz.push({ question, options, correctIndex: idx, explanation });
    }
  }
  if (quiz.length === 0) {
    errors.push("quiz must contain at least one valid MCQ.");
  }

  const partial: InteractiveStudyOutput | null =
    keyPoints.length > 0 && flashcards.length > 0 && quiz.length > 0
      ? { keyPoints, flashcards, quiz }
      : null;

  return {
    valid: errors.length === 0 && partial !== null,
    data: partial,
    errors,
  };
}

export function validateStructuredQuestionSet(
  raw: string,
  mode: "practice" | "questions",
  options?: { exactCount?: number }
): ValidationResult<StructuredQuestionSetOutput> {
  const parsed = parseJsonSafely<Record<string, unknown>>(raw);
  if (!parsed.ok) {
    return { valid: false, data: null, errors: [parsed.error ?? "Invalid JSON response."] };
  }

  const obj = parsed.data;
  if (!obj || typeof obj !== "object" || !Array.isArray(obj.categories)) {
    return { valid: false, data: null, errors: ["Response must be an object with a 'categories' array."] };
  }

  const errors: string[] = [];
  const seenQuestions = new Set<string>();
  const categories: StructuredCategoryOutput[] = [];
  let totalQuestions = 0;

  for (let cIdx = 0; cIdx < obj.categories.length; cIdx++) {
    const rawCat = obj.categories[cIdx] as Record<string, unknown> | null;
    if (!rawCat || typeof rawCat !== "object") continue;

    const catTitle = String(rawCat.title ?? `Category ${cIdx + 1}`).trim();
    const catId = String(rawCat.id ?? `cat-${cIdx + 1}`)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "-");
    const isMcqCategory =
      catId.includes("mcq") || catTitle.toLowerCase().includes("multiple choice");

    const rawQuestions = Array.isArray(rawCat.questions) ? rawCat.questions : [];
    const validQuestions: StructuredQuestionOutput[] = [];

    for (let qIdx = 0; qIdx < rawQuestions.length; qIdx++) {
      const rq = rawQuestions[qIdx] as Record<string, unknown> | null;
      if (!rq || typeof rq !== "object") continue;

      const text = String(rq.text ?? rq.question ?? "").trim();
      const answer = String(rq.answer ?? rq.correctAnswer ?? "").trim();
      const explanation = String(rq.explanation ?? "").trim();
      const topic = String(rq.topic ?? catTitle).trim() || "General";
      const difficulty = normalizeDifficulty(rq.difficulty);
      const id = String(rq.id ?? `${catId}-${qIdx + 1}`).trim() || `${catId}-${qIdx + 1}`;
      const rawOptions = Array.isArray(rq.options)
        ? rq.options.map((o) => String(o ?? "").trim()).filter(Boolean)
        : [];

      if (!text) {
        errors.push(`Category "${catTitle}" question ${qIdx + 1} has empty text.`);
        continue;
      }
      if (hasAnswerLeakInQuestionText(text)) {
        errors.push(`Question "${text.slice(0, 45)}..." leaks the answer inside question text.`);
        continue;
      }
      if (!answer) {
        errors.push(`Question "${text.slice(0, 45)}..." is missing an answer.`);
        continue;
      }

      const normKey = normalizeQuestionKey(text);
      if (seenQuestions.has(normKey)) {
        continue;
      }
      seenQuestions.add(normKey);

      const isMcq = isMcqCategory || rawOptions.length > 0;
      let cleanOptions: string[] | undefined;
      let resolvedAnswer = answer;

      if (isMcq) {
        if (rawOptions.length !== 4 || new Set(rawOptions.map(normalizeComparableAnswerServer)).size < 4) {
          errors.push(`MCQ "${text.slice(0, 45)}..." must provide 4 distinct options.`);
          continue;
        }
        const matched = reconcileMcqAnswer(rawOptions, answer);
        if (!matched) {
          errors.push(
            `MCQ "${text.slice(0, 45)}..." answer "${answer}" does not match any of its 4 options.`
          );
          continue;
        }
        cleanOptions = rawOptions;
        resolvedAnswer = matched;
      }

      if (!explanation && mode === "practice") {
        errors.push(`Practice question "${text.slice(0, 45)}..." is missing an explanation.`);
        continue;
      }

      validQuestions.push({
        id,
        text,
        ...(cleanOptions ? { options: cleanOptions } : {}),
        answer: resolvedAnswer,
        explanation: explanation || "Review the key concept behind this answer.",
        difficulty,
        topic,
      });
      totalQuestions += 1;
    }

    if (validQuestions.length > 0) {
      categories.push({
        id: catId || `cat-${cIdx + 1}`,
        title: catTitle,
        questions: validQuestions,
      });
    }
  }

  if (categories.length === 0 || totalQuestions === 0) {
    return {
      valid: false,
      data: null,
      errors: errors.length > 0 ? errors : ["No valid questions were produced."],
    };
  }

  if (options?.exactCount && options.exactCount <= 30 && totalQuestions !== options.exactCount) {
    errors.push(
      `Requested exactly ${options.exactCount} questions, but generated ${totalQuestions}.`
    );
  }

  return {
    valid: errors.length === 0,
    data: { categories },
    errors,
  };
}

export function validateEducationalContentOutput(
  raw: string
): ValidationResult<EducationalContent> {
  const parsed = parseJsonSafely<Record<string, unknown>>(raw);
  if (!parsed.ok) {
    return { valid: false, data: null, errors: [parsed.error ?? "Invalid JSON response."] };
  }

  const obj = parsed.data;
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return { valid: false, data: null, errors: ["Educational content must be a JSON object."] };
  }

  const errors: string[] = [];
  const topicSummary = String(obj.topicSummary ?? "").trim();
  if (!topicSummary) {
    errors.push("topicSummary is required.");
  }

  const cleanQuestions = (arr: unknown): Question[] | undefined => {
    if (!Array.isArray(arr)) return undefined;
    const out = arr
      .map((item) => {
        const q = item as Record<string, unknown>;
        return {
          question: String(q?.question ?? "").trim(),
          answer: typeof q?.answer === "string" ? q.answer.trim() : undefined,
        };
      })
      .filter((q) => q.question.length > 0);
    return out.length > 0 ? out : undefined;
  };

  const mcqs: MCQ[] | undefined = Array.isArray(obj.multipleChoiceQuestions)
    ? obj.multipleChoiceQuestions
        .map((item, idx) => {
          const q = item as Record<string, unknown>;
          const question = String(q?.question ?? "").trim();
          const opts = Array.isArray(q?.options)
            ? q.options.map((o) => String(o ?? "").trim()).filter(Boolean)
            : [];
          const rawAns = String(q?.correctAnswer ?? "").trim();
          const explanation = typeof q?.explanation === "string" ? q.explanation.trim() : undefined;
          if (!question || opts.length < 2) return null;
          const resolved = reconcileMcqAnswer(opts, rawAns);
          if (!resolved) {
            errors.push(`MCQ ${idx + 1} correctAnswer does not match options.`);
            return null;
          }
          return {
            question,
            options: opts,
            correctAnswer: resolved,
            ...(explanation ? { explanation } : {}),
          };
        })
        .filter((x): x is MCQ => x !== null)
    : undefined;

  const content: EducationalContent = {
    topicSummary,
    ...(typeof obj.revisionNotes === "string" && obj.revisionNotes.trim()
      ? { revisionNotes: obj.revisionNotes.trim() }
      : {}),
    ...(Array.isArray(obj.formulaExplanations)
      ? {
          formulaExplanations: obj.formulaExplanations
            .map((f) => {
              const rec = f as Record<string, unknown>;
              return {
                formula: String(rec?.formula ?? "").trim(),
                explanation: String(rec?.explanation ?? "").trim(),
              };
            })
            .filter((f) => f.formula && f.explanation),
        }
      : {}),
    ...(Array.isArray(obj.flashcards)
      ? {
          flashcards: obj.flashcards
            .map((f) => {
              const rec = f as Record<string, unknown>;
              return {
                question: String(rec?.question ?? "").trim(),
                answer: String(rec?.answer ?? "").trim(),
              };
            })
            .filter((f) => f.question && f.answer),
        }
      : {}),
    ...(cleanQuestions(obj.veryShortAnswerQuestions)
      ? { veryShortAnswerQuestions: cleanQuestions(obj.veryShortAnswerQuestions) }
      : {}),
    ...(cleanQuestions(obj.shortAnswerQuestions)
      ? { shortAnswerQuestions: cleanQuestions(obj.shortAnswerQuestions) }
      : {}),
    ...(cleanQuestions(obj.longAnswerQuestions)
      ? { longAnswerQuestions: cleanQuestions(obj.longAnswerQuestions) }
      : {}),
    ...(mcqs && mcqs.length > 0 ? { multipleChoiceQuestions: mcqs } : {}),
  };

  return {
    valid: errors.length === 0 && Boolean(topicSummary),
    data: topicSummary ? content : null,
    errors,
  };
}

export function validateDeepDiveOutput(raw: string): ValidationResult<DeepDiveContent> {
  const parsed = parseJsonSafely<Record<string, unknown>>(raw);
  if (!parsed.ok) {
    return { valid: false, data: null, errors: [parsed.error ?? "Invalid JSON response."] };
  }

  const obj = parsed.data;
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return { valid: false, data: null, errors: ["Deep dive content must be a JSON object."] };
  }

  const topic = String(obj.topic ?? "").trim();
  const theory = String(obj.theory ?? "").trim();
  const errors: string[] = [];
  if (!topic) errors.push("topic is required.");
  if (!theory) errors.push("theory is required.");

  const validDiagrams = Array.isArray(obj.diagrams)
    ? obj.diagrams
        .map((d) => {
          const rec = d as Record<string, unknown>;
          return {
            description: String(rec?.description ?? "").trim(),
            mermaidCode: String(rec?.mermaidCode ?? "").trim(),
          };
        })
        .filter((d) => d.description && isValidMermaidSyntax(d.mermaidCode))
    : undefined;

  const content: DeepDiveContent = {
    topic: topic || "Topic Overview",
    theory,
    ...(Array.isArray(obj.formulas)
      ? {
          formulas: obj.formulas
            .map((f) => {
              const rec = f as Record<string, unknown>;
              return {
                formula: String(rec?.formula ?? "").trim(),
                explanation: String(rec?.explanation ?? "").trim(),
              };
            })
            .filter((f) => f.formula && f.explanation),
        }
      : {}),
    ...(validDiagrams && validDiagrams.length > 0 ? { diagrams: validDiagrams } : {}),
    ...(Array.isArray(obj.examples)
      ? {
          examples: obj.examples
            .map((ex) => {
              const rec = ex as Record<string, unknown>;
              return {
                title: String(rec?.title ?? "").trim(),
                explanation: String(rec?.explanation ?? "").trim(),
              };
            })
            .filter((ex) => ex.title && ex.explanation),
        }
      : {}),
    ...(typeof obj.history === "string" && obj.history.trim()
      ? { history: obj.history.trim() }
      : {}),
    ...(typeof obj.currentApplications === "string" && obj.currentApplications.trim()
      ? { currentApplications: obj.currentApplications.trim() }
      : {}),
  };

  return {
    valid: errors.length === 0,
    data: topic && theory ? content : null,
    errors,
  };
}
