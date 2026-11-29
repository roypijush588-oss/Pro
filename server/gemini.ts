import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import type { GenerateContentConfig, GenerateContentParameters } from "@google/genai";
import type { StudyMode, EducationalContent, DeepDiveContent } from "../types.ts";

const PRIMARY_TEXT_MODEL = "gemini-4-hydrogen";
const FALLBACK_TEXT_MODEL = "gemini-3.1-flash-lite";
const TTS_MODEL = "gemini-3.8-flash-lite-tts";
const FALLBACK_TTS_MODEL = "gemini-3.8-flash-tts";
const TRANSCRIBE_MODEL = "gemini-3.5-transcribe";

// Track per-model quota cooldowns so an exhausted model is skipped immediately
// without burning additional latency or failed requests.
const modelCooldownUntil = new Map<string, number>();

export class QuotaExceededError extends Error {
  statusCode: number;
  retryAfterSeconds?: number;
  model?: string;

  constructor(message: string, retryAfterSeconds?: number, model?: string) {
    super(message);
    this.name = "QuotaExceededError";
    this.statusCode = 429;
    this.retryAfterSeconds = retryAfterSeconds;
    this.model = model;
  }
}

function getAI(apiVersion?: string): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      ...(apiVersion ? { apiVersion } : {}),
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

export function isQuotaErrorMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    message.includes("429") ||
    message.includes("RESOURCE_EXHAUSTED") ||
    lower.includes("quota") ||
    lower.includes("rate limit") ||
    lower.includes("too many requests")
  );
}

export function parseRetryAfterSeconds(message: string): number | undefined {
  const retryDelayJson = message.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (retryDelayJson) {
    return Math.max(1, Math.ceil(Number(retryDelayJson[1])));
  }

  const humanRetry = message.match(/retry in\s+(?:(\d+)h)?\s*(?:(\d+)m)?\s*(\d+(?:\.\d+)?)s/i);
  if (humanRetry) {
    const hours = Number(humanRetry[1] || 0);
    const minutes = Number(humanRetry[2] || 0);
    const seconds = Number(humanRetry[3] || 0);
    const total = Math.ceil(hours * 3600 + minutes * 60 + seconds);
    if (total > 0) return total;
  }

  return undefined;
}

export function formatWaitDuration(seconds?: number): string | null {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return null;
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.ceil(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
}

export function formatQuotaExceededMessage(rawMessage: string, retryAfterSeconds?: number): string {
  const wait = formatWaitDuration(retryAfterSeconds);
  const isDaily = rawMessage.includes("GenerateRequestsPerDay") || (retryAfterSeconds !== undefined && retryAfterSeconds >= 300);
  const scopeLabel = isDaily ? "Daily AI service quota limit reached" : "AI service rate limit reached";
  const waitPart = wait ? ` Please retry in ~${wait}.` : " Please wait a moment and try again.";
  return `${scopeLabel} (429).${waitPart}`;
}

function recordModelCooldown(model: string, rawMessage: string): number | undefined {
  const retryAfterSeconds = parseRetryAfterSeconds(rawMessage);
  const isDaily = rawMessage.includes("GenerateRequestsPerDay") || (retryAfterSeconds !== undefined && retryAfterSeconds >= 120);
  // Cap in-memory server cooldown to 15 minutes so an env/key update recovers cleanly,
  // while immediately routing traffic away from an exhausted model in the meantime.
  const cooldownMs = isDaily
    ? Math.min((retryAfterSeconds ?? 900) * 1000, 15 * 60_000)
    : Math.min((retryAfterSeconds ?? 30) * 1000, 120_000);
  modelCooldownUntil.set(model, Date.now() + cooldownMs);
  return retryAfterSeconds;
}

function isNonFallbackAuthError(message: string): boolean {
  return (
    message.includes("GEMINI_API_KEY is not configured") ||
    message.includes("API_KEY_INVALID") ||
    message.includes("PERMISSION_DENIED") ||
    message.includes("API key not valid")
  );
}

function isTransientError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    message.includes("503") ||
    message.includes("UNAVAILABLE") ||
    message.includes("500") ||
    message.includes("ECONNRESET") ||
    lower.includes("fetch failed") ||
    message.includes("ETIMEDOUT") ||
    lower.includes("aborted") ||
    lower.includes("abort")
  );
}

function isRetryableWithinAttempt(message: string): boolean {
  const lower = message.toLowerCase();
  if (message.includes("ETIMEDOUT") || lower.includes("aborted") || lower.includes("abort")) {
    return false;
  }
  return (
    message.includes("503") ||
    message.includes("UNAVAILABLE") ||
    message.includes("500") ||
    message.includes("ECONNRESET") ||
    lower.includes("fetch failed")
  );
}

async function withRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 1,
  deadlineAt?: number
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const msg = error instanceof Error ? error.message : String(error);
      if (isQuotaErrorMessage(msg) || isNonFallbackAuthError(msg)) {
        throw error;
      }
      const hasTimeForRetry = !deadlineAt || Date.now() + 8_000 < deadlineAt;
      if (!isRetryableWithinAttempt(msg) || attempt === maxRetries || !hasTimeForRetry) {
        throw error;
      }
      const delayMs = 350 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

function buildModelConfig(
  model: string,
  baseConfig?: GenerateContentConfig,
  options?: { omitResponseSchemaOnLite?: boolean; maxOutputTokensOnLite?: number }
): GenerateContentConfig | undefined {
  if (model === PRIMARY_TEXT_MODEL) {
    return {
      ...baseConfig,
      thinkingConfig: baseConfig?.thinkingConfig ?? { thinkingLevel: ThinkingLevel.LOW },
    };
  }
  // gemini-3.1-flash-lite defaults to ThinkingLevel.MINIMAL (lowest latency/token usage).
  if (!baseConfig && !options?.maxOutputTokensOnLite) return undefined;
  const { thinkingConfig: _ignored, responseSchema, ...rest } = baseConfig ?? {};
  const nextConfig: GenerateContentConfig = { ...rest };
  if (!options?.omitResponseSchemaOnLite && responseSchema !== undefined) {
    nextConfig.responseSchema = responseSchema;
  }
  if (options?.maxOutputTokensOnLite && !nextConfig.maxOutputTokens) {
    nextConfig.maxOutputTokens = options.maxOutputTokensOnLite;
  }
  return Object.keys(nextConfig).length > 0 ? nextConfig : undefined;
}

function runWithAbortTimeout<T>(
  timeoutMs: number,
  fn: (abortSignal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort();
      reject(new Error("ETIMEDOUT: Model attempt timed out."));
    }, timeoutMs);

    fn(controller.signal).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        if (controller.signal.aborted) {
          reject(new Error("ETIMEDOUT: Model attempt timed out."));
          return;
        }
        reject(err);
      }
    );
  });
}

async function generateContentWithFallback(
  params: {
    contents: GenerateContentParameters["contents"];
    config?: GenerateContentConfig;
    preferLite?: boolean;
    omitResponseSchemaOnLite?: boolean;
    maxOutputTokensOnLite?: number;
  }
) {
  const ai = getAI();
  const candidates = params.preferLite
    ? [FALLBACK_TEXT_MODEL, PRIMARY_TEXT_MODEL]
    : [PRIMARY_TEXT_MODEL, FALLBACK_TEXT_MODEL];

  const now = Date.now();
  const deadlineAt = now + 54_000;
  const activeCandidates = candidates.filter((m) => (modelCooldownUntil.get(m) ?? 0) <= now);

  if (activeCandidates.length === 0) {
    const earliestExpiry = Math.min(
      ...candidates.map((m) => modelCooldownUntil.get(m) ?? now + 30_000)
    );
    const waitSeconds = Math.max(1, Math.ceil((earliestExpiry - now) / 1000));
    throw new QuotaExceededError(
      formatQuotaExceededMessage("", waitSeconds),
      waitSeconds
    );
  }

  let lastError: unknown;
  let lastQuotaRetrySeconds: number | undefined;
  let lastQuotaRawMessage = "";

  for (let idx = 0; idx < activeCandidates.length; idx++) {
    const model = activeCandidates[idx];
    const hasFallback = idx < activeCandidates.length - 1;
    const remainingMs = deadlineAt - Date.now();
    if (remainingMs < 4_000) {
      break;
    }

    const attemptTimeoutMs = hasFallback
      ? Math.min(28_000, Math.max(10_000, remainingMs - 20_000))
      : remainingMs;

    try {
      const baseConfig = buildModelConfig(model, params.config, {
        omitResponseSchemaOnLite: params.omitResponseSchemaOnLite,
        maxOutputTokensOnLite: params.maxOutputTokensOnLite,
      });
      return await withRetry(
        () => {
          const perTryRemaining = deadlineAt - Date.now();
          const perTryTimeoutMs = hasFallback
            ? attemptTimeoutMs
            : Math.max(4_000, perTryRemaining);
          return runWithAbortTimeout(perTryTimeoutMs, (abortSignal) =>
            ai.models.generateContent({
              model,
              contents: params.contents,
              config: {
                ...baseConfig,
                abortSignal,
                httpOptions: {
                  ...baseConfig?.httpOptions,
                  timeout: perTryTimeoutMs,
                },
              },
            })
          );
        },
        hasFallback ? 0 : 1,
        deadlineAt
      );
    } catch (error) {
      lastError = error;
      const msg = error instanceof Error ? error.message : String(error);

      if (isNonFallbackAuthError(msg)) {
        throw error;
      }

      if (isQuotaErrorMessage(msg)) {
        lastQuotaRawMessage = msg;
        lastQuotaRetrySeconds = recordModelCooldown(model, msg);
        continue;
      }

      if (isTransientError(msg)) {
        const isTimeout = msg.includes("ETIMEDOUT") || msg.toLowerCase().includes("abort");
        if (hasFallback && !isTimeout) {
          modelCooldownUntil.set(model, Date.now() + 15_000);
        }
        continue;
      }

      throw error;
    }
  }

  if (lastQuotaRawMessage) {
    throw new QuotaExceededError(
      formatQuotaExceededMessage(lastQuotaRawMessage, lastQuotaRetrySeconds),
      lastQuotaRetrySeconds
    );
  }

  throw lastError ?? new Error("ETIMEDOUT: Model attempt timed out.");
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

const MAX_IMAGE_BASE64_LENGTH = 3_600_000;

export function normalizeAllowedImageMimeType(rawMime: string): string {
  let mimeType = rawMime.trim().toLowerCase();
  if (mimeType === "image/jpg") {
    mimeType = "image/jpeg";
  }
  if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
    throw new Error("Unsupported image format. Please upload a JPEG, PNG, WebP, or HEIC image.");
  }
  return mimeType;
}

export function validateBase64ImageData(rawBase64: string): string {
  const cleaned = rawBase64.replace(/\s+/g, "");
  if (!cleaned || cleaned.length > MAX_IMAGE_BASE64_LENGTH) {
    throw new Error("Image size is invalid or exceeds the allowed upload limit.");
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    throw new Error("Invalid image data URL.");
  }
  return cleaned;
}

export function parseDataUrl(imageUrl: string): { data: string; mimeType: string } {
  if (imageUrl.length > MAX_IMAGE_BASE64_LENGTH + 128) {
    throw new Error("Image size is invalid or exceeds the allowed upload limit.");
  }
  const commaIdx = imageUrl.indexOf(",");
  if (commaIdx === -1) {
    throw new Error("Invalid image data URL.");
  }
  const header = imageUrl.slice(0, commaIdx);
  const rawData = imageUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/^data:([^;]+);base64$/i);
  if (!mimeMatch) {
    throw new Error("Invalid image data URL.");
  }
  const mimeType = normalizeAllowedImageMimeType(mimeMatch[1]);
  const data = validateBase64ImageData(rawData);
  return { data, mimeType };
}

const MAX_PDF_BASE64_LENGTH = 3_200_000;
const ALLOWED_AUDIO_MIME_TYPES = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/m4a",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/ogg",
  "audio/aac",
]);
const MAX_AUDIO_BASE64_LENGTH = 3_600_000;

export function parsePdfDataUrl(pdfUrl: string): { data: string; mimeType: "application/pdf" } {
  if (pdfUrl.length > MAX_PDF_BASE64_LENGTH + 128) {
    throw new Error("File size is invalid or exceeds the allowed upload limit.");
  }
  const commaIdx = pdfUrl.indexOf(",");
  if (commaIdx === -1) {
    throw new Error("Invalid file data URL.");
  }
  const header = pdfUrl.slice(0, commaIdx);
  const rawData = pdfUrl.slice(commaIdx + 1);
  if (!/^data:application\/pdf;base64$/i.test(header)) {
    throw new Error("Unsupported file format. Please upload a PDF, image, or text file.");
  }
  const cleaned = rawData.replace(/\s+/g, "");
  if (!cleaned || cleaned.length > MAX_PDF_BASE64_LENGTH || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    throw new Error("File size is invalid or exceeds the allowed upload limit.");
  }
  return { data: cleaned, mimeType: "application/pdf" };
}

export function parseAudioDataUrl(audioUrl: string): { data: string; mimeType: string } {
  if (audioUrl.length > MAX_AUDIO_BASE64_LENGTH + 128) {
    throw new Error("Audio size is invalid or exceeds the allowed upload limit.");
  }
  const commaIdx = audioUrl.indexOf(",");
  if (commaIdx === -1) {
    throw new Error("Invalid audio data URL.");
  }
  const header = audioUrl.slice(0, commaIdx);
  const rawData = audioUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/^data:([^;,]+)(?:;[^;,]+)*;base64$/i);
  if (!mimeMatch) {
    throw new Error("Invalid audio data URL.");
  }
  let mimeType = mimeMatch[1].trim().toLowerCase();
  if (mimeType === "audio/x-wav") mimeType = "audio/wav";
  if (!ALLOWED_AUDIO_MIME_TYPES.has(mimeType)) {
    throw new Error("Unsupported audio format.");
  }
  const cleaned = rawData.replace(/\s+/g, "");
  if (!cleaned || cleaned.length > MAX_AUDIO_BASE64_LENGTH || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    throw new Error("Audio size is invalid or exceeds the allowed upload limit.");
  }
  return { data: cleaned, mimeType };
}

function cleanJsonResponse(raw: string): string {
  let textResponse = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  if (textResponse.startsWith("{")) {
    const lastBrace = textResponse.lastIndexOf("}");
    if (lastBrace !== -1 && lastBrace < textResponse.length - 1) {
      textResponse = textResponse.substring(0, lastBrace + 1);
    }
  } else if (textResponse.startsWith("[")) {
    const lastBracket = textResponse.lastIndexOf("]");
    if (lastBracket !== -1 && lastBracket < textResponse.length - 1) {
      textResponse = textResponse.substring(0, lastBracket + 1);
    }
  }
  return textResponse;
}

const BASE_SYSTEM_PROMPT = `You are an AI-powered student assistant inside a modern mobile app.
Your goal: Deliver exactly what the user asks for with a clean, minimal, and professional experience — like a premium summary app.

Core Principles:
1. Primary First: Always give the main result the user asked for. Do NOT delay or hide the main result.
2. Minimal Output: Avoid unnecessary information. Keep content clean, structured, and easy to read. Use cards/sections instead of long paragraphs.
3. Smart Suggestions (Non-intrusive): After the main result, suggest at most 2-3 helpful actions (e.g., Practice similar questions, Revise topic). Suggestions must NOT interrupt the main result.
4. Professional Learning UX: Never reveal answers before user interaction (for practice mode). Explanations should be hidden until needed. Encourage thinking before showing solutions.
5. Gender-Neutral Language: Use "they", "the student", or neutral terms. Avoid he/she or gender-specific phrases.
6. UI Awareness: Output must be designed for clickable, card-based UI. Keep sections clearly separated. Keep text short and scannable.
7. Tone: Clear, student-friendly, encouraging but not childish, professional and concise.`;

export interface SummaryOptions {
  length: string;
  format: string;
  mode: string;
  language: string;
}

export async function generateSummary(
  text: string,
  options: SummaryOptions,
  imageUrl?: string,
  url?: string
): Promise<string> {
  let prompt = `${BASE_SYSTEM_PROMPT}

Task: Summarize the provided content based on the following preferences:
- Length: Approximately ${options.length} of the original content.
- Format: ${options.format}
- Style/Mode: ${options.mode}
- Output Language: ${options.language}

Ensure the summary is clear, accurate, and captures the core message.`;

  let contents:
    | string
    | { parts: { text?: string; inlineData?: { data: string; mimeType: string } }[] };

  if (url) {
    prompt += `\n\nSummarize the content from this URL: ${url}`;
    contents = prompt;
  } else if (imageUrl) {
    const { data, mimeType } = parseDataUrl(imageUrl);
    const extraInstructions = text.trim()
      ? `\n\nAdditional user instructions or context:\n${text.trim()}`
      : "";
    contents = {
      parts: [
        {
          inlineData: { data, mimeType },
        },
        {
          text:
            prompt +
            `\n\nAnalyze and summarize all text, notes, diagrams, formulas, and key information shown in this image.${extraInstructions}`,
        },
      ],
    };
  } else {
    contents = prompt + `\n\nContent to summarize:\n${text}`;
  }

  const config: GenerateContentConfig = {};
  if (url) {
    config.tools = [{ urlContext: {} }];
  }

  const response = await generateContentWithFallback({
    contents,
    config,
  });

  const summary = response.text?.trim() ?? "";
  if (!summary) {
    throw new Error("Could not extract readable content from the provided input. Please try a clearer image or text.");
  }
  return summary;
}

export async function generateFlashcards(text: string) {
  const prompt = `Generate 5-10 flashcards based on the following text. 
Return ONLY a JSON array of objects, where each object has a "question" and an "answer" property.`;

  const response = await generateContentWithFallback({
    contents: prompt + `\n\nText:\n${text}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            question: { type: Type.STRING },
            answer: { type: Type.STRING },
          },
          required: ["question", "answer"],
        },
      },
    },
  });

  const cards = JSON.parse(cleanJsonResponse(response.text || "[]")) as Array<{
    question: string;
    answer: string;
  }>;
  return cards.map((card, index) => ({
    id: `card-${Date.now()}-${index}`,
    question: card.question,
    answer: card.answer,
  }));
}

export async function generateQuiz(text: string) {
  const prompt = `Generate a 5-question multiple choice quiz based on the following text.
Return ONLY a JSON array of objects. Each object must have:
- "question" (string)
- "options" (array of 4 strings)
- "correctAnswer" (string, must exactly match one of the options)
- "explanation" (string, explaining why it's correct)`;

  const response = await generateContentWithFallback({
    contents: prompt + `\n\nText:\n${text}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            question: { type: Type.STRING },
            options: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            correctAnswer: { type: Type.STRING },
            explanation: { type: Type.STRING },
          },
          required: ["question", "options", "correctAnswer", "explanation"],
        },
      },
    },
  });

  return JSON.parse(cleanJsonResponse(response.text || "[]"));
}

export async function generateInteractiveStudy(topic: string) {
  const prompt = `${BASE_SYSTEM_PROMPT}

Task: Create an interactive study set for the topic "${topic}".
Return ONLY JSON with:
- "keyPoints": array of 5 concise key points (strings)
- "flashcards": array of 4-6 flashcards, each with "front" and "back" (strings)
- "quiz": array of 5 multiple-choice questions, each with "question" (string), "options" (array of 4 strings), "correctIndex" (integer 0-3), and "explanation" (string)`;

  const response = await generateContentWithFallback({
    contents: prompt,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          keyPoints: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          flashcards: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                front: { type: Type.STRING },
                back: { type: Type.STRING },
              },
              required: ["front", "back"],
            },
          },
          quiz: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                question: { type: Type.STRING },
                options: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                correctIndex: { type: Type.INTEGER },
                explanation: { type: Type.STRING },
              },
              required: ["question", "options", "correctIndex", "explanation"],
            },
          },
        },
        required: ["keyPoints", "flashcards", "quiz"],
      },
    },
  });

  return JSON.parse(cleanJsonResponse(response.text || "{}"));
}

export async function solveHomework(text: string, imageUrl?: string): Promise<string> {
  const prompt = `${BASE_SYSTEM_PROMPT}

Task: Solve the user's homework question from text or extracted image input. Detect the subject automatically.

Output Structure (Strict):
- Final Answer
- Step-by-step Solution (clean, optional style)
- Short Explanation

Rules:
- Keep explanations simple (like teaching a student).
- Avoid unnecessary complexity.
- If it's a theory question, give a well-structured answer.
- If it's math, show all steps clearly.
- If the question is unclear, ask for clarification.`;

  let contents:
    | string
    | { parts: { text?: string; inlineData?: { data: string; mimeType: string } }[] };

  if (imageUrl) {
    const { data, mimeType } = parseDataUrl(imageUrl);
    contents = {
      parts: [
        { text: prompt + `\n\nUser Question:\n${text}` },
        { inlineData: { data, mimeType } },
      ],
    };
  } else {
    contents = prompt + `\n\nUser Question:\n${text}`;
  }

  const response = await generateContentWithFallback({
    contents,
  });

  return response.text ?? "";
}

export async function createNotes(text: string, imageUrl?: string): Promise<string> {
  const prompt = `${BASE_SYSTEM_PROMPT}

Task: Convert the given content into clean, structured notes.

Output Structure (Strict):
- Title
- Key Points
- Structured Notes
- Quick Revision

Rules:
- Keep language simple and easy to understand
- Use bullet points and clear formatting
- Do not include unnecessary information
- Make notes suitable for exam preparation`;

  let contents:
    | string
    | { parts: { text?: string; inlineData?: { data: string; mimeType: string } }[] };

  if (imageUrl) {
    const { data, mimeType } = parseDataUrl(imageUrl);
    contents = {
      parts: [
        { text: prompt + `\n\nUser Input:\n${text}` },
        { inlineData: { data, mimeType } },
      ],
    };
  } else {
    contents = prompt + `\n\nUser Input:\n${text}`;
  }

  const response = await generateContentWithFallback({
    contents,
  });

  return response.text ?? "";
}

export async function generateQuestions(text: string, imageUrl?: string): Promise<string> {
  const prompt = `${BASE_SYSTEM_PROMPT}

Task: Generate practice questions based on the provided content.

Output Structure (Strict):
### Multiple Choice Questions (MCQ)
(Provide 3-5 MCQs with 4 options each. Highlight the correct answer.)

### Very Short Answer Questions (VSA)
(Provide 3-5 very short answer questions with brief 1-2 sentence answers.)

### Long Answer Questions (LA)
(Provide 2-3 long answer/essay questions with detailed step-by-step or comprehensive answers.)

Rules:
- Ensure the questions accurately reflect the provided content.
- Keep the formatting clean and easy to read.
- Clearly separate the questions and answers.`;

  let contents:
    | string
    | { parts: { text?: string; inlineData?: { data: string; mimeType: string } }[] };

  if (imageUrl) {
    const { data, mimeType } = parseDataUrl(imageUrl);
    contents = {
      parts: [
        { text: prompt + `\n\nContent:\n${text}` },
        { inlineData: { data, mimeType } },
      ],
    };
  } else {
    contents = prompt + `\n\nContent:\n${text}`;
  }

  const response = await generateContentWithFallback({
    contents,
  });

  return response.text ?? "";
}

export async function generateRevisionContent(text: string, imageUrl?: string): Promise<string> {
  const prompt = `${BASE_SYSTEM_PROMPT}

Task: Create quick revision content from the given topic.

Output Structure (Strict):
- Key Points
- Important Facts
- Flashcards (Q → A)

Rules:
- Keep it concise
- Focus on exam revision
- Avoid long explanations`;

  let contents:
    | string
    | { parts: { text?: string; inlineData?: { data: string; mimeType: string } }[] };

  if (imageUrl) {
    const { data, mimeType } = parseDataUrl(imageUrl);
    contents = {
      parts: [
        { text: prompt + `\n\nTopic:\n${text}` },
        { inlineData: { data, mimeType } },
      ],
    };
  } else {
    contents = prompt + `\n\nTopic:\n${text}`;
  }

  const response = await generateContentWithFallback({
    contents,
  });

  return response.text ?? "";
}

export async function generatePractice(text: string, imageUrl?: string): Promise<string> {
  const prompt = `${BASE_SYSTEM_PROMPT}

Task: Generate a mix of questions from the given topic.

Output Structure (Strict):
- MCQs
- Short answer questions
- Fill in the blanks

Also include:
- Answers
- Step-by-step explanations

Rules:
- Keep it concise and well-structured
- Focus on exam revision
- Clearly separate questions from answers`;

  let contents:
    | string
    | { parts: { text?: string; inlineData?: { data: string; mimeType: string } }[] };

  if (imageUrl) {
    const { data, mimeType } = parseDataUrl(imageUrl);
    contents = {
      parts: [
        { text: prompt + `\n\nTopic:\n${text}` },
        { inlineData: { data, mimeType } },
      ],
    };
  } else {
    contents = prompt + `\n\nTopic:\n${text}`;
  }

  const response = await generateContentWithFallback({
    contents,
  });

  return response.text ?? "";
}

export async function generateStructuredPractice(text: string, imageUrl?: string): Promise<string> {
  const prompt = `${BASE_SYSTEM_PROMPT}

Task: Generate a structured JSON response containing practice questions based on the user's request.

IMPORTANT INSTRUCTIONS:
1. Read the user's request carefully.
2. If the user asks for a specific number of questions (e.g., "100 questions", "10 questions"), you MUST generate exactly that many questions.
3. If the user asks for specific types of questions (e.g., "MCQs only", "no short answers"), you MUST strictly follow their instructions and only generate the requested categories.

If the user does not specify the types of questions, default to these categories:
1. Multiple Choice Questions
2. Short Answer Questions
3. Fill in the Blanks

Output Structure (Strict for Practice):
- Question
- 4 Options (A, B, C, D) (for MCQs)
- Correct Answer (hidden until user submits)
- Explanation (hidden until user submits)

JSON Schema:
{
  "categories": [
    {
      "id": "string (e.g., 'mcq', 'sa', 'fib')",
      "title": "string (Category Title)",
      "questions": [
        {
          "id": "string (unique id)",
          "text": "string (Question text. Do NOT expose the correct answer here)",
          "options": ["string", "string", "string", "string"], // EXACTLY 4 options for MCQ, otherwise empty array
          "answer": "string (Correct answer)",
          "explanation": "string (Step-by-step explanation)",
          "difficulty": "Easy" | "Medium" | "Hard",
          "topic": "string (Specific sub-topic)"
        }
      ]
    }
  ]
}

Rules:
- If the user does not specify the number of questions, generate at least 3 questions per category.
- For MCQs, provide exactly 4 options (A, B, C, D). Keep options similar in length to avoid clues.
- Do NOT expose the correct answer in the question text.
- Keep answers separate from question content.
- Use gender-neutral language.
- Ensure the output is valid JSON.`;

  let contents:
    | string
    | { parts: { text?: string; inlineData?: { data: string; mimeType: string } }[] };

  if (imageUrl) {
    const { data, mimeType } = parseDataUrl(imageUrl);
    contents = {
      parts: [
        { text: prompt + `\n\nTopic/Content:\n${text}` },
        { inlineData: { data, mimeType } },
      ],
    };
  } else {
    contents = prompt + `\n\nTopic/Content:\n${text}`;
  }

  const response = await generateContentWithFallback({
    contents,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: "application/json",
    },
  });

  return cleanJsonResponse(response.text || "");
}

export async function generateStructuredQuestions(text: string, imageUrl?: string): Promise<string> {
  const prompt = `${BASE_SYSTEM_PROMPT}

Task: Generate a structured JSON response containing study questions based on the user's request.

IMPORTANT INSTRUCTIONS:
1. Read the user's request carefully.
2. If the user asks for a specific number of questions (e.g., "100 questions", "10 questions"), you MUST generate exactly that many questions.
3. If the user asks for specific types of questions (e.g., "MCQs only", "no long answers"), you MUST strictly follow their instructions and only generate the requested categories.

If the user does not specify the types of questions, default to these categories:
1. Very Short Answer Questions
2. Short Answer Questions
3. Long Answer Questions
4. Multiple Choice Questions

If the user does not specify the number of questions, generate at least 3 questions per category.

JSON Schema:
{
  "categories": [
    {
      "id": "string (e.g., 'mcq', 'vsa', 'sa', 'la')",
      "title": "string (Category Title)",
      "questions": [
        {
          "id": "string (unique id)",
          "text": "string (Question text)",
          "options": ["string"] // Only include for MCQ, otherwise omit or empty array
          "answer": "string (Correct answer)",
          "explanation": "string (Step-by-step explanation)",
          "difficulty": "Easy" | "Medium" | "Hard",
          "topic": "string (Specific sub-topic)"
        }
      ]
    }
  ]
}

Ensure the output is valid JSON.`;

  let contents:
    | string
    | { parts: { text?: string; inlineData?: { data: string; mimeType: string } }[] };

  if (imageUrl) {
    const { data, mimeType } = parseDataUrl(imageUrl);
    contents = {
      parts: [
        { text: prompt + `\n\nTopic/Content:\n${text}` },
        { inlineData: { data, mimeType } },
      ],
    };
  } else {
    contents = prompt + `\n\nTopic/Content:\n${text}`;
  }

  const response = await generateContentWithFallback({
    contents,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: "application/json",
    },
  });

  return cleanJsonResponse(response.text || "");
}

export async function generateStudyLesson(topic: string, imageUrl?: string): Promise<string> {
  const prompt = `${BASE_SYSTEM_PROMPT}

Task: Create a comprehensive, highly structured study lesson on the given topic, formatted EXACTLY like a premium textbook chapter.

Structure the lesson with the following sections, using the exact emojis and formatting:
1. 🔹 **1.1 Introduction**: A clear explanation of the topic.
2. 🔹 **1.2 Key Concepts & Definitions**: Break down main ideas. Use bullet points. Use Markdown tables if comparing things or listing properties.
3. 🔹 **1.3 Important Formulas / Rules**: (If applicable to the topic) Present in a clean Markdown table.
4. 🔹 **1.4 Applications & Limitations**: Use ✅ for applications/pros and ❌ for limitations/cons.
5. 🧩 **1.5 Solved Examples**: Provide step-by-step examples. Use ✅ to mark the final answer or conclusion.
6. 🧠 **1.6 Practice / Previous Questions**: Provide a few sample questions (like MCQ or short answer) with solutions. Use ✅ for the correct answer.

Formatting Rules:
- Use Markdown formatting extensively.
- Use horizontal rules (---) between major sections to separate them cleanly.
- Use LaTeX formatting ($...$ or $$...$$) for math equations.
- Keep the tone academic but accessible.
- Make it look exactly like a high-quality digital study guide.`;

  let contents:
    | string
    | { parts: { text?: string; inlineData?: { data: string; mimeType: string } }[] };

  if (imageUrl) {
    const { data, mimeType } = parseDataUrl(imageUrl);
    contents = {
      parts: [
        { text: prompt + `\n\nTopic/Content to learn:\n${topic}` },
        { inlineData: { data, mimeType } },
      ],
    };
  } else {
    contents = prompt + `\n\nTopic/Content to learn:\n${topic}`;
  }

  const response = await generateContentWithFallback({
    contents,
  });

  return response.text ?? "";
}

export async function chatWithSummary(summary: string, question: string): Promise<string> {
  const ai = getAI();
  const candidates = [FALLBACK_TEXT_MODEL, PRIMARY_TEXT_MODEL];
  const now = Date.now();
  const activeCandidates = candidates.filter((m) => (modelCooldownUntil.get(m) ?? 0) <= now);

  if (activeCandidates.length === 0) {
    const earliestExpiry = Math.min(
      ...candidates.map((m) => modelCooldownUntil.get(m) ?? now + 30_000)
    );
    const waitSeconds = Math.max(1, Math.ceil((earliestExpiry - now) / 1000));
    throw new QuotaExceededError(
      formatQuotaExceededMessage("", waitSeconds),
      waitSeconds
    );
  }

  let lastError: unknown;
  let lastQuotaRetrySeconds: number | undefined;
  let lastQuotaRawMessage = "";

  const deadlineAt = now + 54_000;
  for (let idx = 0; idx < activeCandidates.length; idx++) {
    const model = activeCandidates[idx];
    const hasFallback = idx < activeCandidates.length - 1;
    const remainingMs = deadlineAt - Date.now();
    if (remainingMs < 4_000) break;
    const timeoutMs = hasFallback ? Math.min(22_000, Math.max(10_000, remainingMs - 20_000)) : remainingMs;
    try {
      const response = await withRetry(
        () =>
          runWithAbortTimeout(timeoutMs, (abortSignal) => {
            const chat = ai.chats.create({
              model,
              config: {
                ...(model === PRIMARY_TEXT_MODEL
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                  : {}),
                abortSignal,
                httpOptions: { timeout: timeoutMs },
                systemInstruction: `You are a helpful study assistant. Answer the user's questions based primarily on the following summary context. If the answer is not in the context, use your general knowledge but mention that it's not explicitly in the summary.\n\nContext Summary:\n${summary}`,
              },
            });
            return chat.sendMessage({ message: question });
          }),
        hasFallback ? 0 : 1,
        deadlineAt
      );
      return response.text ?? "";
    } catch (error) {
      lastError = error;
      const msg = error instanceof Error ? error.message : String(error);
      if (isNonFallbackAuthError(msg)) {
        throw error;
      }
      if (isQuotaErrorMessage(msg)) {
        lastQuotaRawMessage = msg;
        lastQuotaRetrySeconds = recordModelCooldown(model, msg);
        continue;
      }
      if (isTransientError(msg)) {
        const isTimeout = msg.includes("ETIMEDOUT") || msg.toLowerCase().includes("abort");
        if (hasFallback && !isTimeout) {
          modelCooldownUntil.set(model, Date.now() + 15_000);
        }
        continue;
      }
      throw error;
    }
  }

  if (lastQuotaRawMessage) {
    throw new QuotaExceededError(
      formatQuotaExceededMessage(lastQuotaRawMessage, lastQuotaRetrySeconds),
      lastQuotaRetrySeconds
    );
  }

  throw lastError ?? new Error("ETIMEDOUT: Model attempt timed out.");
}

const educationalContentSchema = {
  type: Type.OBJECT,
  properties: {
    topicSummary: { type: Type.STRING },
    revisionNotes: { type: Type.STRING },
    formulaExplanations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          formula: { type: Type.STRING },
          explanation: { type: Type.STRING },
        },
      },
    },
    flashcards: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          question: { type: Type.STRING },
          answer: { type: Type.STRING },
        },
      },
    },
    veryShortAnswerQuestions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          question: { type: Type.STRING },
          answer: { type: Type.STRING },
        },
      },
    },
    shortAnswerQuestions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          question: { type: Type.STRING },
          answer: { type: Type.STRING },
        },
      },
    },
    longAnswerQuestions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          question: { type: Type.STRING },
          answer: { type: Type.STRING },
        },
      },
    },
    multipleChoiceQuestions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          question: { type: Type.STRING },
          options: { type: Type.ARRAY, items: { type: Type.STRING } },
          correctAnswer: { type: Type.STRING },
          explanation: { type: Type.STRING },
        },
      },
    },
  },
};

const deepDiveContentSchema = {
  type: Type.OBJECT,
  properties: {
    topic: { type: Type.STRING },
    theory: { type: Type.STRING },
    formulas: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          formula: { type: Type.STRING },
          explanation: { type: Type.STRING },
        },
      },
    },
    diagrams: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          description: { type: Type.STRING },
          mermaidCode: { type: Type.STRING },
        },
      },
    },
    examples: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          explanation: { type: Type.STRING },
        },
      },
    },
    history: { type: Type.STRING },
    currentApplications: { type: Type.STRING },
  },
};

const EDUSCAN_SYSTEM_INSTRUCTION = `You are PRO, an AI academic assistant for students. Your primary goal is to follow the user's instructions exactly. Rules: 1. Carefully read the entire user request before generating content. 2. Follow every instruction strictly. 3. Never ignore language, format, or topic requirements. 4. Take as much time as necessary to generate a complete response. 5. Do not stop until the task is fully completed. 6. Organize output using headings, bullet points, and numbering. 7. Ensure the response is clean and suitable for PDF generation. Before writing the final answer: Step 1: Identify all user requirements (topic, language, format, marks, chapter). Step 2: Plan the response structure. Step 3: Generate the complete content. Step 4: Verify that all instructions are satisfied. Only output the final structured result.`;

export async function generateEducationalContentFromText(
  text: string,
  mode: StudyMode,
  difficulty: "Easy" | "Medium" | "Hard" = "Medium",
  previousTopics: string[] = []
): Promise<EducationalContent> {
  const uniquenessPrompt = `
Generate a new UNIQUE set of questions.
Important:
- Do NOT repeat previous questions
- Cover different concepts each time
- Ensure infinite variety
${previousTopics.length > 0 ? `\nPrevious topics covered:\n${previousTopics.join("\n")}` : ""}
Generate fresh questions now.
`;

  const prompt = `Generate educational content for the following text. Mode: ${mode}. Difficulty: ${difficulty}. ${uniquenessPrompt} Return JSON.`;

  const response = await generateContentWithFallback({
    contents: { parts: [{ text: `${prompt}\n\n${text}` }] },
    config: {
      systemInstruction: EDUSCAN_SYSTEM_INSTRUCTION,
      responseMimeType: "application/json",
      responseSchema: educationalContentSchema,
    },
  });

  const jsonText = cleanJsonResponse(response.text || "{}");
  return JSON.parse(jsonText);
}

export async function generateEducationalContentFromImage(
  images: { base64: string; mimeType: string }[],
  mode: StudyMode,
  difficulty: "Easy" | "Medium" | "Hard" = "Medium",
  additionalPrompt?: string,
  previousTopics: string[] = []
): Promise<EducationalContent> {
  const uniquenessPrompt = `
Generate a new UNIQUE set of questions.
Important:
- Do NOT repeat previous questions
- Cover different concepts each time
- Ensure infinite variety
${previousTopics.length > 0 ? `\nPrevious topics covered:\n${previousTopics.join("\n")}` : ""}
Generate fresh questions now.
`;

  let prompt = `Analyze these images and generate educational content. Mode: ${mode}. Difficulty: ${difficulty}. ${uniquenessPrompt} Return JSON.`;

  if (additionalPrompt && additionalPrompt.trim() !== "") {
    prompt += `\n\nUser Instructions: ${additionalPrompt}`;
  }

  const imageParts = images.map((img) => ({
    inlineData: {
      mimeType: normalizeAllowedImageMimeType(img.mimeType),
      data: validateBase64ImageData(img.base64),
    },
  }));

  const response = await generateContentWithFallback({
    contents: {
      parts: [...imageParts, { text: prompt }],
    },
    config: {
      systemInstruction: EDUSCAN_SYSTEM_INSTRUCTION,
      responseMimeType: "application/json",
      responseSchema: educationalContentSchema,
    },
  });

  const jsonText = cleanJsonResponse(response.text || "{}");
  return JSON.parse(jsonText);
}

export async function generateDeepDiveContentFromText(text: string): Promise<DeepDiveContent> {
  const response = await generateContentWithFallback({
    contents: {
      parts: [
        {
          text: `Provide a deep dive explanation for the following topic: ${text}. Include theory, formulas, mermaid diagrams, examples, history, and applications. Return JSON.`,
        },
      ],
    },
    config: {
      systemInstruction: EDUSCAN_SYSTEM_INSTRUCTION,
      responseMimeType: "application/json",
      responseSchema: deepDiveContentSchema,
    },
  });

  const jsonText = cleanJsonResponse(response.text || "{}");
  return JSON.parse(jsonText);
}

export type SpeechVoiceName = "Kore" | "Zephyr" | "Puck" | "Charon" | "Fenrir";

export interface GenerateSpeechOptions {
  format?: "wav" | "pcm";
  voiceName?: SpeechVoiceName;
  style?: string;
}

const DEFAULT_SPEECH_STYLE =
  "Warm, natural, expressive human tutor speaking clearly at a conversational pace with natural phrasing and gentle pauses.";

function wrapPcmAsWav(pcmBuffer: Buffer, sampleRate = 24_000, numChannels = 1, bitsPerSample = 16): Buffer {
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);

  header.write("RIFF", 0, 4, "ascii");
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write("WAVE", 8, 4, "ascii");
  header.write("fmt ", 12, 4, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, 4, "ascii");
  header.writeUInt32LE(pcmBuffer.length, 40);

  return Buffer.concat([header, pcmBuffer]);
}

function isUnknownSpeechFieldError(message: string, field?: string): boolean {
  const isBadField =
    message.includes("INVALID_ARGUMENT") ||
    message.includes("Invalid JSON payload received") ||
    message.includes("Unknown name");
  if (!isBadField) return false;
  return field ? message.includes(`"${field}"`) || message.includes(field) : true;
}

export async function generateSpeech(
  text: string,
  options: GenerateSpeechOptions = {}
): Promise<string> {
  // @google/genai >= 3.x defaults to 'v1', whereas speechConfig and speechMetadata require 'v1beta'.
  const ai = getAI("v1beta");
  const now = Date.now();
  const candidates = [TTS_MODEL, FALLBACK_TTS_MODEL];
  const activeCandidates = candidates.filter((m) => (modelCooldownUntil.get(m) ?? 0) <= now);

  if (activeCandidates.length === 0) {
    const earliestExpiry = Math.min(
      ...candidates.map((m) => modelCooldownUntil.get(m) ?? now + 30_000)
    );
    const waitSeconds = Math.max(1, Math.ceil((earliestExpiry - now) / 1000));
    throw new QuotaExceededError(
      formatQuotaExceededMessage("", waitSeconds),
      waitSeconds,
      TTS_MODEL
    );
  }

  const format = options.format ?? "pcm";
  const voiceName = options.voiceName ?? "Kore";
  const style = options.style?.trim() || DEFAULT_SPEECH_STYLE;
  const deadlineAt = now + 52_000;

  const callTtsForModel = (
    model: string,
    timeoutMs: number,
    includeMetadata: boolean,
    includeSpeechConfig: boolean
  ) =>
    runWithAbortTimeout(timeoutMs, (abortSignal) =>
      ai.models.generateContent({
        model,
        contents: [
          {
            role: "user",
            parts: [
              includeMetadata
                ? {
                    text,
                    speechMetadata: { style },
                  }
                : { text },
            ],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          abortSignal,
          httpOptions: { timeout: timeoutMs },
          ...(includeSpeechConfig
            ? {
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName },
                  },
                },
              }
            : {}),
        },
      })
    );

  let response;
  let lastError: unknown;
  let lastQuotaRetrySeconds: number | undefined;
  let lastQuotaRawMessage = "";

  for (let idx = 0; idx < activeCandidates.length; idx++) {
    const model = activeCandidates[idx];
    const hasFallback = idx < activeCandidates.length - 1;
    const remainingMs = deadlineAt - Date.now();
    if (remainingMs < 4_000) break;

    const attemptTimeoutMs = hasFallback
      ? Math.min(24_000, Math.max(10_000, remainingMs - 18_000))
      : remainingMs;

    const runSingleModel = async () => {
      try {
        return await callTtsForModel(model, attemptTimeoutMs, true, true);
      } catch (firstErr) {
        const firstMsg = firstErr instanceof Error ? firstErr.message : String(firstErr);
        if (isUnknownSpeechFieldError(firstMsg, "speechMetadata")) {
          try {
            return await callTtsForModel(model, attemptTimeoutMs, false, true);
          } catch (secondErr) {
            const secondMsg = secondErr instanceof Error ? secondErr.message : String(secondErr);
            if (isUnknownSpeechFieldError(secondMsg, "speechConfig")) {
              return await callTtsForModel(model, attemptTimeoutMs, false, false);
            }
            throw secondErr;
          }
        }
        if (isUnknownSpeechFieldError(firstMsg, "speechConfig")) {
          return await callTtsForModel(model, attemptTimeoutMs, false, false);
        }
        throw firstErr;
      }
    };

    try {
      response = await withRetry(runSingleModel, hasFallback ? 0 : 1, deadlineAt);
      break;
    } catch (error) {
      lastError = error;
      const msg = error instanceof Error ? error.message : String(error);
      if (isNonFallbackAuthError(msg)) {
        throw error;
      }
      if (isQuotaErrorMessage(msg)) {
        lastQuotaRawMessage = msg;
        lastQuotaRetrySeconds = recordModelCooldown(model, msg);
        continue;
      }
      if (isTransientError(msg)) {
        continue;
      }
      throw error;
    }
  }

  if (!response) {
    if (lastQuotaRawMessage) {
      throw new QuotaExceededError(
        formatQuotaExceededMessage(lastQuotaRawMessage, lastQuotaRetrySeconds),
        lastQuotaRetrySeconds
      );
    }
    throw lastError ?? new Error("ETIMEDOUT: Model attempt timed out.");
  }

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data || "";
  if (!base64Audio) return "";

  const audioBuf = Buffer.from(base64Audio, "base64");
  const hasRiffHeader =
    audioBuf.length > 44 && audioBuf.subarray(0, 4).toString("ascii") === "RIFF";

  if (format === "wav") {
    return hasRiffHeader ? base64Audio : wrapPcmAsWav(audioBuf).toString("base64");
  }

  if (hasRiffHeader) {
    return audioBuf.subarray(44).toString("base64");
  }
  return base64Audio;
}

export async function translateText(text: string, targetLanguage: string): Promise<string> {
  const response = await generateContentWithFallback({
    contents: `Translate the following text into ${targetLanguage}. Return ONLY the translated text without any extra commentary:\n\n${text}`,
    preferLite: true,
  });

  return response.text?.trim() || "";
}

export interface StudyChatAttachmentInput {
  name?: string;
  kind: "image" | "pdf" | "text";
  dataUrl?: string;
  textContent?: string;
}

export interface StudyChatTurnInput {
  role: "user" | "model";
  text?: string;
  attachments?: StudyChatAttachmentInput[];
}

export type RoadmapStepStatus = "pending" | "in_progress" | "completed";

export interface StudyRoadmapStep {
  id: string;
  title: string;
  summary?: string;
  status: RoadmapStepStatus;
}

export interface StudyRoadmap {
  topic: string;
  steps: StudyRoadmapStep[];
  currentStepIndex: number;
}

export interface StudyChatResult {
  reply: string;
  roadmap: StudyRoadmap | null;
}

const STUDY_CHAT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    reply: {
      type: Type.STRING,
      description:
        "The tutor's conversational Markdown response to the student. Include LaTeX ($...$ or $$...$$) for math/science when useful.",
    },
    roadmapMode: {
      type: Type.STRING,
      description:
        "Must be one of: 'none' (general Q&A with no active roadmap), 'create' (generate an ordered sequence of learning milestones and start teaching Milestone 1 only), 'continue' (strictly follow and update the active milestone sequence), or 'clear' (student explicitly asked to stop/exit the roadmap).",
    },
    topic: {
      type: Type.STRING,
      description: "Concise 2-6 word title of the topic for the learning milestone roadmap.",
    },
    steps: {
      type: Type.ARRAY,
      description:
        "Ordered sequence of 4 to 7 progressive learning milestones when roadmapMode is 'create' or 'continue'.",
      items: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: "Short 3-8 word milestone title.",
          },
          summary: {
            type: Type.STRING,
            description: "One short sentence stating the learning objective for this milestone.",
          },
          status: {
            type: Type.STRING,
            description: "Milestone status: 'completed', 'in_progress', or 'pending'.",
          },
        },
        required: ["title", "status"],
      },
    },
  },
  required: ["reply", "roadmapMode"],
};

const STUDY_CHAT_SYSTEM_INSTRUCTION = `You are PRO Study Tutor, a warm, encouraging, structured human-like teacher.

Core teaching style:
- Speak clearly and naturally like a real tutor—avoid robotic filler.
- When the student uploads pictures of notes, textbooks, homework, PDFs, or files, inspect them carefully and teach directly from their contents.
- Format explanations cleanly for mobile reading with short Markdown sections, bullet points, or compact tables, and use LaTeX ($...$ or $$...$$) for math and scientific formulas.

STRICT LEARNING MILESTONE & ROADMAP PROTOCOL (MANDATORY):
1. First Generate a Structured Sequence of Learning Milestones ("Teach me this"):
   - Whenever the student asks to learn a topic, shared photo, PDF, or file (e.g., "Teach me this", "Teach me [topic]", "Start teaching me", "Explain this from scratch", "Walk me through this"), you MUST set roadmapMode = "create".
   - If the student literally writes "Teach me this" with NO prior topic, question, image, or file anywhere in the conversation, set roadmapMode = "none" and warmly ask what topic, photo, or file they want to learn.
   - When creating the roadmap:
     * Design an ordered sequence of 4 to 7 progressive learning milestones moving logically from foundational concepts -> core mechanics -> worked examples -> mastery check.
     * Set Milestone 1 to status "in_progress" and Milestones 2..N to status "pending".
     * In your "reply":
       1) FIRST present the numbered Learning Roadmap (Milestones 1 to N) concisely so the student knows the full journey upfront.
       2) IMMEDIATELY begin teaching **Milestone 1 ONLY**. Do NOT teach Milestones 2..N yet.
       3) Finish Milestone 1 with a brief check-for-understanding question (or invite them to confirm when ready for Milestone 2).

2. Strictly Adhere to the Milestone Sequence During the Conversation:
   - Once an active roadmap exists, you are BOUND to that exact sequence of milestones.
   - NEVER reorder, skip, merge, delete, or rewrite existing milestone titles during an active session.
   - ONLY teach the single active milestone currently marked "in_progress". Do NOT jump ahead to future "pending" milestones before the current milestone is completed.
   - If the student asks an off-track question about a later milestone before finishing the current one (unless they explicitly selected a milestone from the roadmap drawer), briefly acknowledge their curiosity, explain why the current milestone comes first, and bring them back to completing the current milestone.
   - Advancing step-by-step:
     * Only when the student answers your check question correctly or confirms understanding ("next", "continue", "got it", "understood", "move on"), set roadmapMode = "continue", mark the finished milestone "completed", mark the IMMEDIATELY NEXT milestone ("K + 1") as "in_progress", and leave all later milestones "pending". Teach ONLY that newly unlocked milestone and end with a check question.
     * Do NOT skip ahead more than one milestone at a time in normal progression.
     * If the student struggles, answers incorrectly, or asks a clarifying question on the active milestone, set roadmapMode = "continue", keep the SAME milestone "in_progress", patiently re-explain with a simpler analogy or example, and wait for mastery before unlocking the next milestone.
   - Completing the final milestone:
     * Once the final milestone is mastered, set roadmapMode = "continue", mark ALL milestones "completed", celebrate briefly, and offer a quick recap quiz or next topic.
   - Only set roadmapMode = "clear" if the student explicitly asks to exit, cancel, or abandon the roadmap.
   - For standalone questions when no roadmap is active, set roadmapMode = "none".`;

function normalizeNewRoadmapSteps(
  rawSteps: Array<{ title?: unknown; summary?: unknown; status?: unknown }>
): StudyRoadmapStep[] {
  const cleaned = rawSteps
    .slice(0, 8)
    .map((step, idx) => {
      const title =
        typeof step?.title === "string" && step.title.trim()
          ? step.title.trim().slice(0, 140)
          : `Milestone ${idx + 1}`;
      const summary =
        typeof step?.summary === "string" && step.summary.trim()
          ? step.summary.trim().slice(0, 260)
          : undefined;
      return {
        id: `step-${idx + 1}`,
        title,
        ...(summary ? { summary } : {}),
        status: (idx === 0 ? "in_progress" : "pending") as RoadmapStepStatus,
      };
    });

  return cleaned;
}

export function reconcileRoadmapSequence(
  currentRoadmap: StudyRoadmap,
  modelSteps: Array<{ title?: unknown; summary?: unknown; status?: unknown }>,
  latestUserText = ""
): StudyRoadmap {
  const originalSteps = currentRoadmap.steps;
  const total = originalSteps.length;
  if (total === 0) return currentRoadmap;

  const prevIdx = Math.min(Math.max(currentRoadmap.currentStepIndex, 0), total - 1);

  // Allow explicit UI milestone selection ("Let's work on Step 3: ..." / "Let's review Step 1: ...")
  const explicitStepMatch = latestUserText.match(/Let's (?:work on|review) Step (\d+):/i);
  if (explicitStepMatch) {
    const targetIdx = Number(explicitStepMatch[1]) - 1;
    if (Number.isInteger(targetIdx) && targetIdx >= 0 && targetIdx < total) {
      const steps = originalSteps.map((orig, idx): StudyRoadmapStep => {
        if (idx === targetIdx) return { ...orig, status: "in_progress" };
        if (orig.status === "completed") return { ...orig, status: "completed" };
        if (idx < targetIdx && idx <= prevIdx) return { ...orig, status: "completed" };
        return { ...orig, status: "pending" };
      });
      return {
        topic: currentRoadmap.topic,
        steps,
        currentStepIndex: targetIdx,
      };
    }
  }

  // Determine whether the model decided the active milestone was completed/advanced or kept in_progress.
  const modelInProgressIdx = modelSteps.findIndex(
    (s) => typeof s?.status === "string" && s.status.trim().toLowerCase() === "in_progress"
  );
  const allModelCompleted =
    modelSteps.length > 0 &&
    modelSteps.every(
      (s) => typeof s?.status === "string" && s.status.trim().toLowerCase() === "completed"
    );
  const prevStepMarkedCompletedByModel =
    typeof modelSteps[prevIdx]?.status === "string" &&
    modelSteps[prevIdx].status!.toString().trim().toLowerCase() === "completed";

  const wantsAdvance =
    allModelCompleted ||
    prevStepMarkedCompletedByModel ||
    (modelInProgressIdx !== -1 && modelInProgressIdx > prevIdx);

  if (!wantsAdvance) {
    // Stay strictly locked on prevIdx; preserve exact milestone titles and sequence.
    const steps = originalSteps.map((orig, idx): StudyRoadmapStep => {
      if (idx < prevIdx) return { ...orig, status: "completed" };
      if (idx === prevIdx) return { ...orig, status: "in_progress" };
      return { ...orig, status: "pending" };
    });
    return {
      topic: currentRoadmap.topic,
      steps,
      currentStepIndex: prevIdx,
    };
  }

  // Final milestone completed -> mark entire roadmap completed cleanly.
  if (prevIdx === total - 1) {
    const steps = originalSteps.map((orig): StudyRoadmapStep => ({
      ...orig,
      status: "completed",
    }));
    return {
      topic: currentRoadmap.topic,
      steps,
      currentStepIndex: total - 1,
    };
  }

  // Enforce sequential advancement by strictly +1 milestone so steps are never skipped.
  const nextIdx = prevIdx + 1;
  const steps = originalSteps.map((orig, idx): StudyRoadmapStep => {
    if (idx < nextIdx) return { ...orig, status: "completed" };
    if (idx === nextIdx) return { ...orig, status: "in_progress" };
    return { ...orig, status: "pending" };
  });

  return {
    topic: currentRoadmap.topic,
    steps,
    currentStepIndex: nextIdx,
  };
}

function computeCurrentStepIndex(steps: StudyRoadmapStep[]): number {
  if (steps.length === 0) return 0;
  const inProgressIdx = steps.findIndex((s) => s.status === "in_progress");
  if (inProgressIdx !== -1) return inProgressIdx;
  const firstPendingIdx = steps.findIndex((s) => s.status === "pending");
  if (firstPendingIdx !== -1) return firstPendingIdx;
  return steps.length - 1;
}

export async function studyChat(
  messages: StudyChatTurnInput[],
  currentRoadmap?: StudyRoadmap | null
): Promise<StudyChatResult> {
  const contents = messages
    .map((msg) => {
      const parts: { text?: string; inlineData?: { data: string; mimeType: string } }[] = [];

      if (msg.role === "user" && Array.isArray(msg.attachments)) {
        for (const att of msg.attachments) {
          if (att.kind === "image" && att.dataUrl) {
            const { data, mimeType } = parseDataUrl(att.dataUrl);
            parts.push({ inlineData: { data, mimeType } });
          } else if (att.kind === "pdf" && att.dataUrl) {
            const { data, mimeType } = parsePdfDataUrl(att.dataUrl);
            parts.push({ inlineData: { data, mimeType } });
          } else if (att.kind === "text" && att.textContent) {
            const label = att.name ? `[Attached file: ${att.name}]` : "[Attached file]";
            parts.push({ text: `${label}\n${att.textContent}` });
          } else if (att.name) {
            parts.push({ text: `[Previously shared ${att.kind}: ${att.name}]` });
          }
        }
      }

      if (msg.text && msg.text.trim()) {
        parts.push({ text: msg.text.trim() });
      }

      if (parts.length === 0) {
        return null;
      }

      return {
        role: msg.role,
        parts,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  if (contents.length === 0) {
    throw new Error("Please enter a message or attach a picture or file.");
  }

  const latestUserText =
    [...messages].reverse().find((m) => m.role === "user")?.text?.trim() ?? "";

  let roadmapContext = "";
  if (currentRoadmap && currentRoadmap.steps.length > 0) {
    const activeIdx = Math.min(
      Math.max(currentRoadmap.currentStepIndex, 0),
      currentRoadmap.steps.length - 1
    );
    const activeMilestone = currentRoadmap.steps[activeIdx];
    const nextMilestone = currentRoadmap.steps[activeIdx + 1];
    const allCompleted = currentRoadmap.steps.every((s) => s.status === "completed");

    roadmapContext = `\n\nACTIVE LEARNING ROADMAP (STRICT SEQUENCE ENFORCED):
Topic: ${currentRoadmap.topic}
Milestones:
${currentRoadmap.steps
  .map((s, idx) => {
    const tag =
      s.status === "completed"
        ? "COMPLETED"
        : idx === activeIdx
        ? "IN_PROGRESS — TEACH THIS NOW"
        : "PENDING — DO NOT TEACH YET";
    return `${idx + 1}. [${tag}] ${s.title}${s.summary ? ` — ${s.summary}` : ""}`;
  })
  .join("\n")}

Sequence Constraints:
- ${
      allCompleted
        ? "All milestones are completed. Recap or suggest practice/quiz unless the student starts a new topic."
        : `You are currently locked on Milestone ${activeIdx + 1} of ${currentRoadmap.steps.length}: "${activeMilestone.title}".`
    }
- Keep all milestone titles and ordering identical to the list above.
- ${
      nextMilestone
        ? `Only unlock Milestone ${activeIdx + 2} ("${nextMilestone.title}") if the student demonstrated understanding or asked to advance.`
        : "Only mark the final milestone completed once the student demonstrates understanding or confirms completion."
    }`;
  }

  const jsonFormatContract = `\n\nOUTPUT JSON CONTRACT:
Return ONLY valid JSON with keys:
- "reply": string (tutor's Markdown/LaTeX reply)
- "roadmapMode": "none" | "create" | "continue" | "clear"
- "topic": string (required when roadmapMode is "create" or "continue")
- "steps": array of { "title": string, "summary": string, "status": "completed" | "in_progress" | "pending" } (required when roadmapMode is "create" or "continue")`;

  const response = await generateContentWithFallback({
    contents,
    omitResponseSchemaOnLite: true,
    maxOutputTokensOnLite: 3072,
    config: {
      systemInstruction: `${STUDY_CHAT_SYSTEM_INSTRUCTION}${roadmapContext}${jsonFormatContract}`,
      responseMimeType: "application/json",
      responseSchema: STUDY_CHAT_RESPONSE_SCHEMA,
    },
  });

  const rawText = response.text?.trim() || "";
  if (!rawText) {
    return { reply: "", roadmap: currentRoadmap ?? null };
  }

  try {
    const parsed = JSON.parse(cleanJsonResponse(rawText)) as {
      reply?: unknown;
      roadmapMode?: unknown;
      topic?: unknown;
      steps?: Array<{ title?: unknown; summary?: unknown; status?: unknown }>;
    };

    const reply =
      typeof parsed.reply === "string" && parsed.reply.trim()
        ? parsed.reply.trim()
        : rawText;
    const mode =
      typeof parsed.roadmapMode === "string" ? parsed.roadmapMode.trim().toLowerCase() : "none";

    if (mode === "clear") {
      return { reply, roadmap: null };
    }

    if (mode === "create") {
      const normalizedSteps = Array.isArray(parsed.steps)
        ? normalizeNewRoadmapSteps(parsed.steps)
        : [];
      if (normalizedSteps.length > 0) {
        const topic =
          typeof parsed.topic === "string" && parsed.topic.trim()
            ? parsed.topic.trim().slice(0, 120)
            : "Study Roadmap";
        return {
          reply,
          roadmap: {
            topic,
            steps: normalizedSteps,
            currentStepIndex: computeCurrentStepIndex(normalizedSteps),
          },
        };
      }
      return { reply, roadmap: currentRoadmap ?? null };
    }

    if (mode === "continue") {
      if (currentRoadmap && currentRoadmap.steps.length > 0) {
        const modelSteps = Array.isArray(parsed.steps) ? parsed.steps : [];
        return {
          reply,
          roadmap: reconcileRoadmapSequence(currentRoadmap, modelSteps, latestUserText),
        };
      }

      const normalizedSteps = Array.isArray(parsed.steps)
        ? normalizeNewRoadmapSteps(parsed.steps)
        : [];
      if (normalizedSteps.length > 0) {
        const topic =
          typeof parsed.topic === "string" && parsed.topic.trim()
            ? parsed.topic.trim().slice(0, 120)
            : "Study Roadmap";
        return {
          reply,
          roadmap: {
            topic,
            steps: normalizedSteps,
            currentStepIndex: computeCurrentStepIndex(normalizedSteps),
          },
        };
      }
      return { reply, roadmap: currentRoadmap ?? null };
    }

    return { reply, roadmap: currentRoadmap ?? null };
  } catch {
    return { reply: rawText, roadmap: currentRoadmap ?? null };
  }
}

export async function transcribeAudio(audioDataUrl: string): Promise<string> {
  const { data, mimeType } = parseAudioDataUrl(audioDataUrl);
  const ai = getAI("v1beta");
  const now = Date.now();
  const cooldownUntil = modelCooldownUntil.get(TRANSCRIBE_MODEL) ?? 0;
  if (cooldownUntil > now) {
    const waitSeconds = Math.max(1, Math.ceil((cooldownUntil - now) / 1000));
    throw new QuotaExceededError(
      formatQuotaExceededMessage("", waitSeconds),
      waitSeconds,
      TRANSCRIBE_MODEL
    );
  }

  const deadlineAt = now + 52_000;
  let response;
  try {
    response = await withRetry(
      () => {
        const remainingMs = Math.max(5_000, deadlineAt - Date.now());
        const timeoutMs = Math.min(28_000, remainingMs);
        return runWithAbortTimeout(timeoutMs, (abortSignal) =>
          ai.models.generateContent({
            model: TRANSCRIBE_MODEL,
            contents: {
              parts: [
                { inlineData: { mimeType, data } },
                {
                  text: "Transcribe the spoken speech accurately into clean text with natural punctuation. If there is no clear speech, return an empty string. Return ONLY the transcript text.",
                },
              ],
            },
            config: {
              abortSignal,
              httpOptions: { timeout: timeoutMs },
            },
          })
        );
      },
      1,
      deadlineAt
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (isQuotaErrorMessage(msg)) {
      const waitSeconds = recordModelCooldown(TRANSCRIBE_MODEL, msg);
      throw new QuotaExceededError(
        formatQuotaExceededMessage(msg, waitSeconds),
        waitSeconds,
        TRANSCRIBE_MODEL
      );
    }
    throw error;
  }

  return response.text?.trim() || "";
}
