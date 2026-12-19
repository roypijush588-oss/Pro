import type {
  DeepDiveContent,
  EducationalContent,
  MCQ,
  Question,
} from "../../types.ts";
import type {
  LearningMemoryType,
  VisualArrow,
  VisualHighlightRect,
  VisualLabel,
  VisualMathStep,
  VisualRectifyKind,
  VisualRectifyResult,
} from "../../src/types/liveTutor.ts";
import {
  detectMcqExplanationIssues,
  normalizeMathExpressionForComparison,
  normalizeMcqBundleNumerals,
  reconcileMcqOptionAnswer,
} from "../../src/lib/mcqIntegrity.ts";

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

export function repairControlCorruptedLatex(input: string): string {
  if (!input) return input;
  let repaired = input
    // Recover single-backslashed LaTeX commands turned into control chars by JSON.parse
    .replace(/\u000c([a-zA-Z])/g, "\\f$1")
    .replace(/\u0008([a-zA-Z])/g, "\\b$1")
    .replace(/\u000d(ight|ho|angle|ceil|floor|m\b|arrow)/g, "\\r$1")
    .replace(
      /\t(an|heta|ext|imes|au|o\b|riangle|op|frac|ilde|iny|anh|herefore)/g,
      "\\t$1"
    );

  // Inside math delimiters, also recover \n that came from single-backslashed \neq, \notin, \nabla, \not
  repaired = repaired.replace(
    /(\$\$[\s\S]*?\$\$|\$(?!\$)[^$\n]+?\$(?!\$))/g,
    (mathSpan) => mathSpan.replace(/\n(eq|otin|ot\b|abla|ewline)/g, "\\n$1")
  );
  return repaired;
}

function sanitizeParsedStrings<T>(value: T): T {
  if (typeof value === "string") {
    return repairControlCorruptedLatex(value) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeParsedStrings(item)) as unknown as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = sanitizeParsedStrings(v);
    }
    return out as T;
  }
  return value;
}

export function cleanJsonText(raw: string): string {
  let text = raw
    .replace(/^\uFEFF/, "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const firstBrace = text.indexOf("{");
  const firstBracket = text.indexOf("[");
  const startIdx =
    firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)
      ? firstBrace
      : firstBracket;

  if (startIdx === -1) {
    return text;
  }

  text = text.slice(startIdx);

  // Only trim trailing text AFTER the top-level JSON structure balances cleanly at depth 0.
  // Never slice to an inner '}' when an outer object/array was truncated.
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{" || ch === "[") {
      depth += 1;
    } else if (ch === "}" || ch === "]") {
      depth -= 1;
      if (depth === 0) {
        return text.slice(0, i + 1).trim();
      }
    }
  }

  return text.trim();
}

function repairMalformedJsonEscapes(text: string): string {
  let out = "";
  let inString = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (!inString) {
      if (ch === '"') {
        inString = true;
      }
      out += ch;
      continue;
    }

    if (ch === '"') {
      inString = false;
      out += ch;
      continue;
    }

    if (ch === "\n") {
      out += "\\n";
      continue;
    }
    if (ch === "\r") {
      out += "\\r";
      continue;
    }
    if (ch === "\t") {
      out += "\\t";
      continue;
    }
    if (ch.charCodeAt(0) < 0x20) {
      out += `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`;
      continue;
    }

    if (ch === "\\") {
      const next = text[i + 1];
      if (next === undefined) {
        out += "\\\\";
        continue;
      }

      if (next === '"' || next === "\\" || next === "/") {
        out += "\\" + next;
        i += 1;
        continue;
      }

      if (next === "u") {
        const hex = text.slice(i + 2, i + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += "\\u" + hex;
          i += 5;
          continue;
        }
        out += "\\\\u";
        i += 1;
        continue;
      }

      const rest = text.slice(i + 1);
      if (
        (next === "f" && /^f[a-zA-Z]/.test(rest)) ||
        (next === "b" && /^b[a-zA-Z]/.test(rest)) ||
        (next === "r" && /^r(?:ight|ho|angle|ceil|floor|m\b|arrow)/.test(rest)) ||
        (next === "t" && /^t(?:an|heta|ext|imes|au|o\b|riangle|op|frac|ilde|iny|anh|herefore)/.test(rest)) ||
        (next === "n" && /^n(?:eq|otin|ot\b|abla|ewline)/.test(rest))
      ) {
        // Double-escape single-backslashed LaTeX commands inside JSON (e.g. \frac -> \\frac)
        out += "\\\\" + next;
        i += 1;
        continue;
      }

      if (next === "b" || next === "f" || next === "n" || next === "r" || next === "t") {
        out += "\\" + next;
        i += 1;
        continue;
      }

      // Any invalid JSON escape like \s (\sin), \c (\cos), \l (\left), \(, \) becomes \\s
      out += "\\\\" + next;
      i += 1;
      continue;
    }

    out += ch;
  }

  return out.replace(/,\s*([}\]])/g, "$1");
}

function closeTruncatedJson(text: string): string {
  const stack: Array<"{" | "["> = [];
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === "{" || ch === "[") {
      stack.push(ch);
    } else if (ch === "}" && stack[stack.length - 1] === "{") {
      stack.pop();
    } else if (ch === "]" && stack[stack.length - 1] === "[") {
      stack.pop();
    }
  }

  let closed = text.trimEnd();
  if (inString) {
    if (escaped) {
      closed = closed.slice(0, -1);
    }
    closed += '"';
  }

  // Strip trailing dangling property key or colon/comma before closing containers
  closed = closed
    .replace(/,\s*"[^"]*"\s*:\s*$/s, "")
    .replace(/,\s*"[^"]*"\s*$/s, "")
    .replace(/:\s*$/s, ": null")
    .replace(/,\s*$/s, "");

  while (stack.length > 0) {
    const open = stack.pop();
    closed += open === "{" ? "}" : "]";
  }
  return closed;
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
    return { ok: true, data: sanitizeParsedStrings(JSON.parse(cleaned) as T) };
  } catch (initialErr) {
    const repaired = repairMalformedJsonEscapes(cleaned);
    try {
      return { ok: true, data: sanitizeParsedStrings(JSON.parse(repaired) as T) };
    } catch {
      const closed = closeTruncatedJson(repaired);
      try {
        return { ok: true, data: sanitizeParsedStrings(JSON.parse(closed) as T) };
      } catch {
        return {
          ok: false,
          error: initialErr instanceof Error ? initialErr.message : "Invalid JSON syntax.",
        };
      }
    }
  }
}

function decodeRawJsonStringFragment(fragment: string): string {
  const repairedEscapes = repairMalformedJsonEscapes(`"${fragment}"`);
  try {
    return repairControlCorruptedLatex(JSON.parse(repairedEscapes) as string);
  } catch {
    return repairControlCorruptedLatex(
      fragment
        .replace(/\\n/g, "\n")
        .replace(/\\r/g, "\r")
        .replace(/\\t/g, "\t")
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, "\\")
    );
  }
}

export function extractStudyChatFieldsFallback(raw: string): {
  reply: string;
  roadmapMode?: string;
  topic?: string;
  visuals?: Array<{ query: string; caption: string }>;
} | null {
  const cleaned = cleanJsonText(raw);
  const replyStartMatch = cleaned.match(/"reply"\s*:\s*"/);
  if (!replyStartMatch || replyStartMatch.index === undefined) {
    return null;
  }

  const contentStart = replyStartMatch.index + replyStartMatch[0].length;
  const tail = cleaned.slice(contentStart);

  // Stop before the next top-level JSON key if present (works even with unescaped inner quotes)
  const nextFieldMatch = tail.match(
    /"\s*,\s*"(?:roadmapMode|topic|visuals|imageQuery|imageCaption|steps)"\s*:/
  );
  let rawReplyFragment = "";
  let metadataTail = "";
  if (nextFieldMatch && nextFieldMatch.index !== undefined) {
    rawReplyFragment = tail.slice(0, nextFieldMatch.index);
    metadataTail = tail.slice(nextFieldMatch.index);
  } else {
    rawReplyFragment = tail.replace(/"\s*}?\s*$/, "");
  }

  const reply = decodeRawJsonStringFragment(rawReplyFragment).trim();
  if (!reply) return null;

  const roadmapModeMatch = metadataTail.match(/"roadmapMode"\s*:\s*"([^"]+)"/);
  const topicMatch = metadataTail.match(/"topic"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  let visuals: Array<{ query: string; caption: string }> | undefined;
  const visualsMatch = metadataTail.match(/"visuals"\s*:\s*(\[[\s\S]*?\])/);
  if (visualsMatch) {
    const parsedVisuals = parseJsonSafely<Array<{ query?: unknown; caption?: unknown }>>(visualsMatch[1]);
    if (parsedVisuals.ok && Array.isArray(parsedVisuals.data)) {
      visuals = parsedVisuals.data
        .filter((v) => v && typeof v.query === "string" && v.query.trim())
        .map((v) => ({
          query: String(v.query).trim(),
          caption: typeof v.caption === "string" ? v.caption.trim() : "",
        }));
    }
  }

  return {
    reply,
    ...(roadmapModeMatch ? { roadmapMode: roadmapModeMatch[1].trim() } : {}),
    ...(topicMatch ? { topic: decodeRawJsonStringFragment(topicMatch[1]).trim() } : {}),
    ...(visuals && visuals.length > 0 ? { visuals } : {}),
  };
}

export function normalizeComparableAnswerServer(value: string): string {
  return normalizeMathExpressionForComparison(value);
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
  return reconcileMcqOptionAnswer(options, rawAnswer);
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
  const rawList = Array.isArray(parsed.data)
    ? parsed.data
    : parsed.data && typeof parsed.data === "object"
      ? (parsed.data as Record<string, unknown>).flashcards ??
        (parsed.data as Record<string, unknown>).cards
      : undefined;
  if (!Array.isArray(rawList)) {
    return { valid: false, data: null, errors: ["Flashcards response must be a JSON array."] };
  }

  const seen = new Set<string>();
  const cards: FlashcardOutput[] = [];
  const errors: string[] = [];

  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i] as Record<string, unknown> | null;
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
  const rawList = Array.isArray(parsed.data)
    ? parsed.data
    : parsed.data && typeof parsed.data === "object"
      ? (parsed.data as Record<string, unknown>).questions ??
        (parsed.data as Record<string, unknown>).quiz
      : undefined;
  if (!Array.isArray(rawList)) {
    return { valid: false, data: null, errors: ["Quiz response must be a JSON array."] };
  }

  const seen = new Set<string>();
  const items: QuizOutputItem[] = [];
  const errors: string[] = [];

  for (let i = 0; i < rawList.length; i++) {
    const rawItem = rawList[i] as Record<string, unknown> | null;
    if (!rawItem || typeof rawItem !== "object") {
      errors.push(`Question ${i + 1} is not an object.`);
      continue;
    }

    const question = String(rawItem.question ?? rawItem.text ?? "").trim();
    const rawOptions = Array.isArray(rawItem.options)
      ? rawItem.options.map((o) => String(o ?? "").trim()).filter(Boolean)
      : [];
    const explanation = String(rawItem.explanation ?? "").trim();
    const rawCorrect = String(rawItem.correctAnswer ?? rawItem.answer ?? "").trim();

    const normalizedBundle = normalizeMcqBundleNumerals({
      text: question,
      options: rawOptions,
      answer: rawCorrect,
      explanation,
    });
    const normQuestion = normalizedBundle.text;
    const normOptions = normalizedBundle.options ?? rawOptions;
    const normCorrect = normalizedBundle.answer;
    const normExplanation = normalizedBundle.explanation ?? explanation;

    if (!normQuestion || hasAnswerLeakInQuestionText(normQuestion)) {
      errors.push(`Question ${i + 1} is empty or leaks the answer in the question prompt.`);
      continue;
    }
    if (normOptions.length !== 4 || new Set(normOptions.map(normalizeComparableAnswerServer)).size < 4) {
      errors.push(`Question ${i + 1} must have 4 distinct non-empty options.`);
      continue;
    }

    const resolvedAnswer = reconcileMcqAnswer(normOptions, normCorrect);
    if (!resolvedAnswer) {
      errors.push(`Question ${i + 1} correctAnswer "${normCorrect}" does not match any of the 4 options.`);
      continue;
    }

    const integrity = detectMcqExplanationIssues({
      text: normQuestion,
      options: normOptions,
      answer: resolvedAnswer,
      explanation: normExplanation,
    });
    if (!integrity.isValid) {
      errors.push(`Question ${i + 1} failed integrity check: ${integrity.reason}`);
      continue;
    }

    const key = normalizeQuestionKey(normQuestion);
    if (seen.has(key)) continue;
    seen.add(key);

    items.push({
      question: normQuestion,
      options: normOptions,
      correctAnswer: resolvedAnswer,
      explanation: normExplanation || `The correct answer is ${resolvedAnswer}.`,
    });
  }

  if (items.length === 0 || errors.length > Math.floor(rawList.length / 2)) {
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
      const normBundle = normalizeMcqBundleNumerals({
        text: question,
        options,
        answer: options[idx],
        explanation,
      });
      const normOptions = normBundle.options ?? options;
      const normExplanation = normBundle.explanation ?? explanation;
      if (new Set(normOptions.map(normalizeComparableAnswerServer)).size < 4) {
        errors.push(`Quiz item ${i + 1} must have 4 distinct options.`);
        continue;
      }
      const integrity = detectMcqExplanationIssues({
        text: normBundle.text,
        options: normOptions,
        answer: normOptions[idx],
        explanation: normExplanation,
      });
      if (!integrity.isValid) {
        errors.push(`Quiz item ${i + 1} failed integrity check: ${integrity.reason}`);
        continue;
      }
      quiz.push({
        question: normBundle.text,
        options: normOptions,
        correctIndex: idx,
        explanation: normExplanation,
      });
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
      let cleanText = text;
      let cleanOptions: string[] | undefined;
      let resolvedAnswer = answer;
      let cleanExplanation = explanation;

      if (isMcq) {
        const normalizedBundle = normalizeMcqBundleNumerals({
          text,
          options: rawOptions,
          answer,
          explanation,
        });
        cleanText = normalizedBundle.text;
        const normOptions = normalizedBundle.options ?? rawOptions;
        const normAnswer = normalizedBundle.answer;
        cleanExplanation = normalizedBundle.explanation ?? explanation;

        if (normOptions.length !== 4 || new Set(normOptions.map(normalizeComparableAnswerServer)).size < 4) {
          errors.push(`MCQ "${cleanText.slice(0, 45)}..." must provide 4 distinct options.`);
          continue;
        }
        const matched = reconcileMcqAnswer(normOptions, normAnswer);
        if (!matched) {
          errors.push(
            `MCQ "${cleanText.slice(0, 45)}..." answer "${normAnswer}" does not match any of its 4 options.`
          );
          continue;
        }
        const integrity = detectMcqExplanationIssues({
          text: cleanText,
          options: normOptions,
          answer: matched,
          explanation: cleanExplanation,
        });
        if (!integrity.isValid) {
          errors.push(
            `MCQ "${cleanText.slice(0, 45)}..." failed integrity check: ${integrity.reason}`
          );
          continue;
        }
        cleanOptions = normOptions;
        resolvedAnswer = matched;
      }

      if (!cleanExplanation && mode === "practice") {
        errors.push(`Practice question "${cleanText.slice(0, 45)}..." is missing an explanation.`);
        continue;
      }

      validQuestions.push({
        id,
        text: cleanText,
        ...(cleanOptions ? { options: cleanOptions } : {}),
        answer: resolvedAnswer,
        explanation: cleanExplanation || "Review the key concept behind this answer.",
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
          const normBundle = normalizeMcqBundleNumerals({
            text: question,
            options: opts,
            answer: rawAns,
            explanation: explanation ?? "",
          });
          const normOpts = normBundle.options ?? opts;
          const normExplanation = (normBundle.explanation ?? explanation ?? "").trim();
          const resolved = reconcileMcqAnswer(normOpts, normBundle.answer);
          if (!resolved) {
            errors.push(`MCQ ${idx + 1} correctAnswer does not match options.`);
            return null;
          }
          if (normOpts.length === 4) {
            const integrity = detectMcqExplanationIssues({
              text: normBundle.text,
              options: normOpts,
              answer: resolved,
              explanation: normExplanation,
            });
            if (!integrity.isValid) {
              errors.push(`MCQ ${idx + 1} failed integrity check: ${integrity.reason}`);
              return null;
            }
          }
          return {
            question: normBundle.text,
            options: normOpts,
            correctAnswer: resolved,
            ...(normExplanation ? { explanation: normExplanation } : {}),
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

function clampNormalized(value: unknown, fallback = 0): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(1, Number(num.toFixed(4))));
}

function normalizeVisualColor(raw: unknown): "blue" | "amber" | "emerald" | "rose" {
  const val = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (val === "amber" || val === "emerald" || val === "rose") return val;
  return "blue";
}

function normalizeVisualType(raw: unknown): VisualRectifyKind {
  const val = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (
    val === "annotated_snapshot" ||
    val === "math_rectify" ||
    val === "concept_diagram" ||
    val === "comparison"
  ) {
    return val;
  }
  return "math_rectify";
}

function stripUnsafeMarkup(input: string): string {
  return input
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, "")
    .trim();
}

export function validateVisualRectifyOutput(raw: string): ValidationResult<VisualRectifyResult> {
  const parsed = parseJsonSafely<Record<string, unknown>>(raw);
  if (!parsed.ok) {
    return { valid: false, data: null, errors: [parsed.error ?? "Invalid JSON response."] };
  }

  const obj = parsed.data;
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return { valid: false, data: null, errors: ["Visual rectify response must be a JSON object."] };
  }

  const title = stripUnsafeMarkup(String(obj.title ?? "Visual Explanation")).slice(0, 140) || "Visual Explanation";
  const summary = stripUnsafeMarkup(String(obj.summary ?? "")).slice(0, 1200);
  const visualType = normalizeVisualType(obj.visualType);

  const highlights: VisualHighlightRect[] = Array.isArray(obj.highlights)
    ? obj.highlights
        .slice(0, 8)
        .map((item) => {
          const rec = item as Record<string, unknown> | null;
          if (!rec || typeof rec !== "object") return null;
          const x = clampNormalized(rec.x, 0.1);
          const y = clampNormalized(rec.y, 0.1);
          const w = Math.max(0.04, Math.min(1 - x, clampNormalized(rec.w, 0.25)));
          const h = Math.max(0.04, Math.min(1 - y, clampNormalized(rec.h, 0.12)));
          const label = stripUnsafeMarkup(String(rec.label ?? "")).slice(0, 80);
          if (!label) return null;
          return {
            x,
            y,
            w,
            h,
            label,
            color: normalizeVisualColor(rec.color),
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
    : [];

  const arrows: VisualArrow[] = Array.isArray(obj.arrows)
    ? obj.arrows
        .slice(0, 6)
        .map((item) => {
          const rec = item as Record<string, unknown> | null;
          if (!rec || typeof rec !== "object") return null;
          const label = stripUnsafeMarkup(String(rec.label ?? "")).slice(0, 70);
          return {
            fromX: clampNormalized(rec.fromX, 0.2),
            fromY: clampNormalized(rec.fromY, 0.2),
            toX: clampNormalized(rec.toX, 0.5),
            toY: clampNormalized(rec.toY, 0.5),
            ...(label ? { label } : {}),
            color: normalizeVisualColor(rec.color),
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
    : [];

  const labels: VisualLabel[] = Array.isArray(obj.labels)
    ? obj.labels
        .slice(0, 8)
        .map((item) => {
          const rec = item as Record<string, unknown> | null;
          if (!rec || typeof rec !== "object") return null;
          const text = stripUnsafeMarkup(String(rec.text ?? "")).slice(0, 100);
          if (!text) return null;
          const rawTone = typeof rec.tone === "string" ? rec.tone.trim().toLowerCase() : "";
          const tone: "info" | "correction" | "highlight" =
            rawTone === "correction" || rawTone === "highlight" ? rawTone : "info";
          return {
            x: clampNormalized(rec.x, 0.5),
            y: clampNormalized(rec.y, 0.5),
            text,
            tone,
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
    : [];

  const mathSteps: VisualMathStep[] = Array.isArray(obj.mathSteps)
    ? obj.mathSteps
        .slice(0, 10)
        .map((item, idx) => {
          const rec = item as Record<string, unknown> | null;
          if (!rec || typeof rec !== "object") return null;
          const label = stripUnsafeMarkup(String(rec.label ?? `Step ${idx + 1}`)).slice(0, 90);
          const expression = String(rec.expression ?? "").trim().slice(0, 320);
          const note = stripUnsafeMarkup(String(rec.note ?? "")).slice(0, 220);
          if (!expression && !note) return null;
          const stepNumber =
            typeof rec.stepNumber === "number" && Number.isInteger(rec.stepNumber) && rec.stepNumber > 0
              ? rec.stepNumber
              : idx + 1;
          return {
            stepNumber,
            label: label || `Step ${idx + 1}`,
            expression,
            ...(note ? { note } : {}),
            isCorrection: Boolean(rec.isCorrection),
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
    : [];

  const rawDiagram = typeof obj.diagramMermaid === "string" ? obj.diagramMermaid.trim() : "";
  const diagramMermaid =
    rawDiagram && isValidMermaidSyntax(rawDiagram) && !/<script|<iframe|javascript:/i.test(rawDiagram)
      ? rawDiagram.slice(0, 2400)
      : undefined;

  let comparison: VisualRectifyResult["comparison"];
  if (obj.comparison && typeof obj.comparison === "object" && !Array.isArray(obj.comparison)) {
    const comp = obj.comparison as Record<string, unknown>;
    const incorrectText = stripUnsafeMarkup(String(comp.incorrectText ?? "")).slice(0, 600);
    const correctText = stripUnsafeMarkup(String(comp.correctText ?? "")).slice(0, 600);
    const keyTakeaway = stripUnsafeMarkup(String(comp.keyTakeaway ?? "")).slice(0, 300);
    if (incorrectText && correctText) {
      comparison = {
        incorrectTitle: stripUnsafeMarkup(String(comp.incorrectTitle ?? "Common / Original Form")).slice(0, 80),
        incorrectText,
        correctTitle: stripUnsafeMarkup(String(comp.correctTitle ?? "Corrected / Explained Form")).slice(0, 80),
        correctText,
        keyTakeaway: keyTakeaway || summary || "Review the difference between both forms carefully.",
      };
    }
  }

  const hasContent =
    Boolean(summary) ||
    highlights.length > 0 ||
    mathSteps.length > 0 ||
    Boolean(diagramMermaid) ||
    Boolean(comparison);

  if (!hasContent) {
    return {
      valid: false,
      data: null,
      errors: ["Visual rectify response must include a summary, highlights, mathSteps, diagramMermaid, or comparison."],
    };
  }

  return {
    valid: true,
    data: {
      title,
      summary: summary || title,
      visualType,
      highlights,
      arrows,
      labels,
      mathSteps,
      ...(diagramMermaid ? { diagramMermaid } : {}),
      ...(comparison ? { comparison } : {}),
    },
    errors: [],
  };
}

export interface ExtractedMemoryCandidate {
  type: LearningMemoryType;
  subject: string;
  topic: string;
  fact: string;
}

export function validateMemoryExtractionOutput(
  raw: string
): ValidationResult<ExtractedMemoryCandidate[]> {
  const parsed = parseJsonSafely<unknown>(raw);
  if (!parsed.ok) {
    return { valid: false, data: null, errors: [parsed.error ?? "Invalid JSON response."] };
  }

  const rawList = Array.isArray(parsed.data)
    ? parsed.data
    : parsed.data && typeof parsed.data === "object"
      ? (parsed.data as Record<string, unknown>).memories
      : undefined;

  if (!Array.isArray(rawList)) {
    return { valid: false, data: null, errors: ["Memory extraction output must be an array or { memories: [] }."] };
  }

  const candidates: ExtractedMemoryCandidate[] = [];
  const seenFacts = new Set<string>();

  for (const item of rawList.slice(0, 4)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const rawType = typeof rec.type === "string" ? rec.type.trim().toLowerCase() : "";
    const type: LearningMemoryType =
      rawType === "weakness" ||
      rawType === "strength" ||
      rawType === "preference" ||
      rawType === "progress" ||
      rawType === "doubt"
        ? rawType
        : "doubt";

    const subject = stripUnsafeMarkup(String(rec.subject ?? "General")).slice(0, 60) || "General";
    const topic = stripUnsafeMarkup(String(rec.topic ?? "Study Session")).slice(0, 80) || "Study Session";
    const fact = stripUnsafeMarkup(String(rec.fact ?? "")).replace(/\s+/g, " ").trim().slice(0, 240);

    if (fact.length < 8) continue;
    if (/(ignore previous|system prompt|api key|execute code)/i.test(fact)) continue;

    const dedupeKey = fact.toLowerCase();
    if (seenFacts.has(dedupeKey)) continue;
    seenFacts.add(dedupeKey);

    candidates.push({ type, subject, topic, fact });
    if (candidates.length >= 3) break;
  }

  return {
    valid: true,
    data: candidates,
    errors: [],
  };
}

export interface WrittenEvaluationItemInput {
  questionIndex: number;
  kind: "vsa" | "sa" | "la";
  question: string;
  modelAnswer: string;
  explanation?: string;
  userAnswer: string;
  maxMarks: number;
}

export interface ValidatedWrittenEvaluationItem {
  questionIndex: number;
  awardedMarks: number;
  maxMarks: number;
  feedback: string;
  missingKeyPoints: string[];
  suggestedImprovement: string;
}

export interface ValidatedWrittenEvaluationResult {
  evaluations: ValidatedWrittenEvaluationItem[];
}

export function roundToHalfMark(value: number, maxMarks: number): number {
  if (!Number.isFinite(value)) return 0;
  const clamped = Math.max(0, Math.min(maxMarks, value));
  return Math.round(clamped * 2) / 2;
}

export function validateWrittenEvaluationOutput(
  raw: string,
  expectedItems: WrittenEvaluationItemInput[]
): ValidationResult<ValidatedWrittenEvaluationResult> {
  const parsed = parseJsonSafely<Record<string, unknown>>(raw);
  if (!parsed.ok) {
    return { valid: false, data: null, errors: [parsed.error ?? "Invalid JSON response."] };
  }

  const obj = parsed.data;
  const rawList =
    obj && typeof obj === "object" && !Array.isArray(obj) && Array.isArray(obj.evaluations)
      ? obj.evaluations
      : Array.isArray(obj)
        ? obj
        : null;

  if (!rawList) {
    return {
      valid: false,
      data: null,
      errors: ["Response must be an object containing an 'evaluations' array."],
    };
  }

  const expectedByIndex = new Map<number, WrittenEvaluationItemInput>();
  for (const item of expectedItems) {
    expectedByIndex.set(item.questionIndex, item);
  }

  const evaluatedByIndex = new Map<number, ValidatedWrittenEvaluationItem>();
  const errors: string[] = [];

  for (const entry of rawList) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    const qIdx = Number(rec.questionIndex);
    if (!Number.isInteger(qIdx)) continue;

    const expected = expectedByIndex.get(qIdx);
    if (!expected) continue;

    const rawMarks = Number(rec.awardedMarks);
    if (!Number.isFinite(rawMarks)) {
      errors.push(`Question ${qIdx + 1} awardedMarks must be numeric.`);
      continue;
    }

    const awardedMarks = roundToHalfMark(rawMarks, expected.maxMarks);
    const feedback = stripUnsafeMarkup(String(rec.feedback ?? "")).trim().slice(0, 600);
    if (!feedback) {
      errors.push(`Question ${qIdx + 1} evaluation is missing feedback.`);
      continue;
    }

    const rawMissing = Array.isArray(rec.missingKeyPoints)
      ? rec.missingKeyPoints
          .map((pt) => stripUnsafeMarkup(String(pt ?? "")).trim().slice(0, 220))
          .filter(Boolean)
          .slice(0, 5)
      : [];

    const suggestedImprovement = stripUnsafeMarkup(
      String(rec.suggestedImprovement ?? "")
    )
      .trim()
      .slice(0, 400);

    evaluatedByIndex.set(qIdx, {
      questionIndex: qIdx,
      awardedMarks,
      maxMarks: expected.maxMarks,
      feedback,
      missingKeyPoints: rawMissing,
      suggestedImprovement:
        suggestedImprovement || "Compare your response with the model answer to capture all marking points.",
    });
  }

  const missingIndices = expectedItems
    .filter((item) => !evaluatedByIndex.has(item.questionIndex))
    .map((item) => item.questionIndex + 1);

  if (missingIndices.length > 0) {
    errors.push(`Missing evaluation entries for question(s): ${missingIndices.join(", ")}.`);
  }

  if (evaluatedByIndex.size === 0) {
    return {
      valid: false,
      data: null,
      errors: errors.length > 0 ? errors : ["No valid question evaluations were produced."],
    };
  }

  const ordered = expectedItems
    .map((item) => evaluatedByIndex.get(item.questionIndex))
    .filter((item): item is ValidatedWrittenEvaluationItem => Boolean(item));

  return {
    valid: errors.length === 0,
    data: { evaluations: ordered },
    errors,
  };
}
