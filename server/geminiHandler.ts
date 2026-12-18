import { createHash } from 'node:crypto';
import {
  QuotaExceededError,
  chatWithSummary,
  createNotes,
  extractLearningMemories,
  formatQuotaExceededMessage,
  generateDeepDiveContentFromText,
  generateEducationalContentFromImage,
  generateEducationalContentFromText,
  generateFlashcards,
  generatePractice,
  generateQuestions,
  generateQuiz,
  generateInteractiveStudy,
  generateRevisionContent,
  generateSpeech,
  generateStructuredPractice,
  generateStructuredQuestions,
  generateStudyLesson,
  generateSummary,
  generateVisualRectify,
  isQuotaErrorMessage,
  normalizeAllowedImageMimeType,
  parseDataUrl,
  parseRetryAfterSeconds,
  retrieveEducationalImages,
  solveHomework,
  solveQuickDoubt,
  studyChat,
  transcribeAudio,
  translateText,
  validateBase64ImageData,
  evaluateWrittenAnswers,
  type SpeechVoiceName,
  type StudyChatAttachmentInput,
  type StudyChatTurnInput,
  type StudyRoadmap,
  type StudyRoadmapStep,
  type SummaryOptions,
} from './gemini.ts';
import type { WrittenEvaluationItemInput } from './ai/validateOutput.ts';
import type { StudyMode } from '../types.ts';
import type {
  QuickDoubtActionKind,
  QuickDoubtAttachmentMeta,
} from '../src/types/liveTutor.ts';
import type { ApiRequest, ApiResponse } from './httpUtils.ts';
import {
  DEFAULT_MAX_BODY_BYTES,
  HttpError,
  MAX_TEXT_ONLY_BODY_BYTES,
  handleCorsAndPreflight,
  readJsonBody,
  sendJson,
  validatePublicHttpUrl,
} from './httpUtils.ts';
import { enforceRateLimit, type RateLimitTier } from './rateLimiter.ts';

const GEMINI_REQUEST_TIMEOUT_MS = 58_000;
const RESPONSE_CACHE_TTL_MS = 30 * 60_000;
const MAX_CACHE_ENTRIES = 150;
const MAX_CACHEABLE_SERIALIZED_LENGTH = 512_000;

export const MAX_TEXT_INPUT_LENGTH = 50_000;
export const MAX_TOPIC_INPUT_LENGTH = 2_000;
export const MAX_QUESTION_INPUT_LENGTH = 4_000;
export const MAX_LANGUAGE_LENGTH = 50;
export const MAX_SPEECH_INPUT_LENGTH = 5_000;
export const MAX_IMAGES_COUNT = 5;
export const MAX_AGGREGATE_IMAGE_CHARS = 2 * 1024 * 1024; // 2 MB base64 budget per multi-image doubt request
export const MAX_PREVIOUS_TOPICS = 20;
export const MAX_PREVIOUS_TOPIC_LENGTH = 200;

export const MAX_STUDY_CHAT_TURNS = 24;
export const MAX_STUDY_CHAT_ATTACHMENTS_PER_TURN = 4;
export const MAX_STUDY_CHAT_INLINE_ATTACHMENTS_TOTAL = 4;
export const MAX_STUDY_FILE_TEXT_LENGTH = 25_000;
export const MAX_ROADMAP_STEPS = 10;

const ALLOWED_STUDY_TOOLS = new Set(['auto', 'roadmap', 'quiz', 'solver', 'explain']);
const ALLOWED_QUICK_DOUBT_ACTIONS = new Set<QuickDoubtActionKind>([
  'explain_simply',
  'step_by_step',
  'give_example',
  'with_diagram',
  'follow_up',
  'check_understanding',
]);
const ALLOWED_VISUAL_MODES = new Set(['highlight', 'math_rectify', 'diagram', 'compare']);

export const ALLOWED_GEMINI_ENDPOINTS = new Set([
  'summary',
  'flashcards',
  'quiz',
  'interactive-study',
  'homework',
  'notes',
  'questions',
  'revision',
  'practice',
  'structured-practice',
  'structured-questions',
  'study-lesson',
  'study-chat',
  'image-search',
  'chat-summary',
  'educational-text',
  'educational-image',
  'deep-dive',
  'speech',
  'transcribe-audio',
  'translate',
  'live-doubt',
  'visual-rectify',
  'memory-extract',
  'evaluate-written',
]);

const TEXT_ONLY_ENDPOINTS = new Set([
  'flashcards',
  'quiz',
  'interactive-study',
  'image-search',
  'chat-summary',
  'educational-text',
  'deep-dive',
  'speech',
  'translate',
  'memory-extract',
  'evaluate-written',
]);

const ALLOWED_SUMMARY_LENGTHS = new Set(['25%', '50%', '75%']);
const ALLOWED_SUMMARY_FORMATS = new Set(['Paragraph', 'Bullet points']);
const ALLOWED_SUMMARY_MODES = new Set([
  'Simple explanation',
  'Study notes',
  'Key points only',
  'Exam revision mode',
]);
const ALLOWED_STUDY_MODES = new Set(['Student', 'KnowledgeBuilder', 'DeepDive', 'Summary']);
const ALLOWED_DIFFICULTIES = new Set(['Easy', 'Medium', 'Hard']);
const ALLOWED_SPEECH_FORMATS = new Set(['wav', 'pcm']);
const ALLOWED_SPEECH_VOICES = new Set<SpeechVoiceName>(['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir']);

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

const responseCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<unknown>>();

const DEFAULT_SUMMARY_OPTIONS: SummaryOptions = {
  length: '50%',
  format: 'Paragraph',
  mode: 'Study notes',
  language: 'English',
};

function computeCacheKey(endpoint: string, body: Record<string, unknown>): string {
  const stableJson = JSON.stringify({ endpoint, body });
  return createHash('sha256').update(stableJson).digest('hex');
}

function getCachedResponse(key: string): { hit: boolean; value?: unknown } {
  const entry = responseCache.get(key);
  if (!entry) return { hit: false };
  if (Date.now() > entry.expiresAt) {
    responseCache.delete(key);
    return { hit: false };
  }
  responseCache.delete(key);
  responseCache.set(key, entry);
  return { hit: true, value: entry.value };
}

function setCachedResponse(key: string, value: unknown): void {
  if (value === undefined || value === null || value === '') return;
  try {
    const serialized = typeof value === 'string' ? value : JSON.stringify(value);
    if (!serialized || serialized.length > MAX_CACHEABLE_SERIALIZED_LENGTH) return;
  } catch {
    return;
  }

  if (responseCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey) responseCache.delete(oldestKey);
  }
  responseCache.set(key, {
    value,
    expiresAt: Date.now() + RESPONSE_CACHE_TTL_MS,
  });
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(
        new HttpError(
          504,
          'The AI request timed out before completing. Please try again with shorter input.'
        )
      );
    }, timeoutMs);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function requireBoundedString(
  value: unknown,
  fieldLabel: string,
  maxLength: number,
  required = false
): string {
  if (value === undefined || value === null) {
    if (required) {
      throw new HttpError(400, `${fieldLabel} is required.`);
    }
    return '';
  }
  if (typeof value !== 'string') {
    throw new HttpError(400, `${fieldLabel} must be a string.`);
  }
  if (value.length > maxLength) {
    throw new HttpError(413, `${fieldLabel} exceeds maximum length of ${maxLength} characters.`);
  }
  if (required && !value.trim()) {
    throw new HttpError(400, `${fieldLabel} cannot be empty.`);
  }
  return value;
}

function validateOptionalImageDataUrl(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new HttpError(400, 'imageUrl must be a valid base64 image data URL.');
  }
  try {
    parseDataUrl(value);
    return value;
  } catch (err) {
    throw new HttpError(
      400,
      err instanceof Error ? err.message : 'Invalid image data URL.'
    );
  }
}

function validateOptionalImageDataUrls(
  singleValue: unknown,
  arrayValue: unknown
): string[] {
  const results: string[] = [];

  if (arrayValue !== undefined && arrayValue !== null) {
    if (!Array.isArray(arrayValue)) {
      throw new HttpError(400, 'imageUrls must be an array of valid base64 image data URLs.');
    }
    if (arrayValue.length > MAX_IMAGES_COUNT) {
      throw new HttpError(400, `A maximum of ${MAX_IMAGES_COUNT} images is allowed per request.`);
    }
    for (const item of arrayValue) {
      if (typeof item !== 'string' || !item.trim()) {
        throw new HttpError(400, 'Each imageUrls entry must be a valid base64 image data URL.');
      }
      try {
        parseDataUrl(item);
        results.push(item);
      } catch (err) {
        throw new HttpError(
          400,
          err instanceof Error ? err.message : 'Invalid image data URL.'
        );
      }
    }
  }

  const single = validateOptionalImageDataUrl(singleValue);
  if (single && !results.includes(single)) {
    if (results.length >= MAX_IMAGES_COUNT) {
      throw new HttpError(400, `A maximum of ${MAX_IMAGES_COUNT} images is allowed per request.`);
    }
    results.unshift(single);
  }

  return results;
}

function enforceAggregateImageBudget(imageUrls: string[]): void {
  const totalChars = imageUrls.reduce((sum, url) => sum + url.length, 0);
  if (totalChars > MAX_AGGREGATE_IMAGE_CHARS) {
    throw new HttpError(
      413,
      'Combined attached images exceed the maximum allowed size. Remove or compress an image and retry.'
    );
  }
}

function validateOptionalAttachmentsMeta(
  value: unknown
): QuickDoubtAttachmentMeta[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) {
    throw new HttpError(400, 'attachmentsMeta must be an array.');
  }
  if (value.length > MAX_IMAGES_COUNT) {
    throw new HttpError(
      400,
      `A maximum of ${MAX_IMAGES_COUNT} attachment descriptors is allowed.`
    );
  }
  const result: QuickDoubtAttachmentMeta[] = [];
  for (let i = 0; i < value.length; i++) {
    const raw = value[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new HttpError(400, `attachmentsMeta[${i}] must be an object.`);
    }
    const rec = raw as Record<string, unknown>;
    const id = requireBoundedString(rec.id, `attachmentsMeta[${i}].id`, 80, true).trim();
    const alt = requireBoundedString(rec.alt, `attachmentsMeta[${i}].alt`, 220).trim();
    result.push({ id, ...(alt ? { alt } : {}) });
  }
  return result.length > 0 ? result : undefined;
}

function validateLanguage(value: unknown, fallback = 'English'): string {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value !== 'string') {
    throw new HttpError(400, 'Language must be a string.');
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_LANGUAGE_LENGTH || !/^[\p{L}\p{N}\s().-]+$/u.test(trimmed)) {
    throw new HttpError(400, 'Invalid language parameter.');
  }
  return trimmed;
}

function validateSummaryOptions(raw: unknown): SummaryOptions {
  if (raw !== undefined && (typeof raw !== 'object' || raw === null || Array.isArray(raw))) {
    throw new HttpError(400, 'Invalid summary options.');
  }
  const opts = (raw ?? {}) as Partial<SummaryOptions>;
  const length = opts.length === undefined ? DEFAULT_SUMMARY_OPTIONS.length : String(opts.length);
  const format = opts.format === undefined ? DEFAULT_SUMMARY_OPTIONS.format : String(opts.format);
  const mode = opts.mode === undefined ? DEFAULT_SUMMARY_OPTIONS.mode : String(opts.mode);
  const language = validateLanguage(opts.language, DEFAULT_SUMMARY_OPTIONS.language);

  if (!ALLOWED_SUMMARY_LENGTHS.has(length)) {
    throw new HttpError(400, 'Invalid summary length option.');
  }
  if (!ALLOWED_SUMMARY_FORMATS.has(format)) {
    throw new HttpError(400, 'Invalid summary format option.');
  }
  if (!ALLOWED_SUMMARY_MODES.has(mode)) {
    throw new HttpError(400, 'Invalid summary mode option.');
  }

  return { length, format, mode, language };
}

export function resolveSummaryOptions(rawOptions: unknown, rawTopLevelLanguage: unknown): SummaryOptions {
  const baseOptions = validateSummaryOptions(rawOptions);
  const rawLanguage = validateLanguage(rawTopLevelLanguage, '');
  const language =
    rawLanguage && !/^(?:auto|same as source)$/i.test(rawLanguage) ? rawLanguage : undefined;
  return language ? { ...baseOptions, language } : baseOptions;
}

function validateStudyMode(value: unknown): StudyMode {
  if (value === undefined || value === null || value === '') {
    return 'Summary' as StudyMode;
  }
  if (typeof value !== 'string' || !ALLOWED_STUDY_MODES.has(value)) {
    throw new HttpError(400, 'Invalid study mode.');
  }
  return value as StudyMode;
}

function validateDifficulty(value: unknown): 'Easy' | 'Medium' | 'Hard' {
  if (value === undefined || value === null || value === '') {
    return 'Medium';
  }
  if (typeof value !== 'string' || !ALLOWED_DIFFICULTIES.has(value)) {
    throw new HttpError(400, 'Invalid difficulty level.');
  }
  return value as 'Easy' | 'Medium' | 'Hard';
}

function validatePreviousTopics(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw new HttpError(400, 'previousTopics must be an array of strings.');
  }
  if (value.length > MAX_PREVIOUS_TOPICS) {
    throw new HttpError(400, `previousTopics cannot exceed ${MAX_PREVIOUS_TOPICS} items.`);
  }
  return value.map((item) => {
    if (typeof item !== 'string') {
      throw new HttpError(400, 'Each previous topic must be a string.');
    }
    if (item.length > MAX_PREVIOUS_TOPIC_LENGTH) {
      throw new HttpError(400, 'A previous topic entry exceeds the maximum allowed length.');
    }
    return item.trim();
  }).filter(Boolean);
}

export function sendGeminiError(res: ApiResponse, error: unknown): void {
  const internalMessage = error instanceof Error ? error.message : 'Unknown error';
  const errorStatus =
    error && typeof error === 'object' && 'status' in error && typeof (error as { status?: unknown }).status === 'number'
      ? ((error as { status: number }).status)
      : undefined;

  if (error instanceof QuotaExceededError) {
    console.warn(`Gemini rate limit (429): ${error.message}`);
    if (error.retryAfterSeconds) {
      res.setHeader('Retry-After', String(error.retryAfterSeconds));
    }
    sendJson(res, 429, {
      error: error.message,
      code: 429,
      retryAfterSeconds: error.retryAfterSeconds,
    });
    return;
  }

  if (error instanceof HttpError) {
    if (error.statusCode >= 500) {
      console.error(`Gemini HTTP ${error.statusCode}:`, internalMessage);
    }
    sendJson(res, error.statusCode, { error: error.message, code: error.statusCode });
    return;
  }

  if (
    internalMessage.includes('GEMINI_API_KEY is not configured') ||
    internalMessage.includes('API_KEY_INVALID') ||
    internalMessage.includes('API key not valid') ||
    internalMessage.includes('PERMISSION_DENIED')
  ) {
    console.error('Gemini configuration/auth error (503):', internalMessage);
    sendJson(res, 503, {
      error: 'AI service is temporarily unavailable. Please try again later.',
      code: 503,
    });
    return;
  }

  if (
    internalMessage.includes('Invalid image data URL') ||
    internalMessage.includes('Unsupported image format') ||
    internalMessage.includes('Image size is invalid') ||
    internalMessage.includes('Invalid file data URL') ||
    internalMessage.includes('Unsupported file format') ||
    internalMessage.includes('File size is invalid') ||
    internalMessage.includes('Invalid audio data URL') ||
    internalMessage.includes('Unsupported audio format') ||
    internalMessage.includes('Audio size is invalid')
  ) {
    sendJson(res, 400, { error: internalMessage, code: 400 });
    return;
  }

  if (
    internalMessage.includes('Could not extract readable content') ||
    internalMessage.includes('Could not generate a valid structured response')
  ) {
    sendJson(res, 422, { error: internalMessage, code: 422 });
    return;
  }

  if (
    errorStatus === 504 ||
    internalMessage.includes('timed out') ||
    internalMessage.includes('ETIMEDOUT') ||
    internalMessage.includes('DEADLINE_EXCEEDED') ||
    internalMessage.includes('504') ||
    internalMessage.toLowerCase().includes('deadline expired') ||
    internalMessage.includes('ABORT_ERR')
  ) {
    console.warn('Gemini request timed out (504).');
    sendJson(res, 504, { error: 'The AI request timed out. Please try again.', code: 504 });
    return;
  }

  if (isQuotaErrorMessage(internalMessage)) {
    const retryAfterSeconds = parseRetryAfterSeconds(internalMessage);
    console.warn(`Gemini rate limit (429): retryAfter=${retryAfterSeconds ?? 'unknown'}`);
    if (retryAfterSeconds) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
    }
    sendJson(res, 429, {
      error: formatQuotaExceededMessage(internalMessage, retryAfterSeconds),
      code: 429,
      retryAfterSeconds,
    });
    return;
  }

  const lowerInternal = internalMessage.toLowerCase();
  if (
    errorStatus === 503 ||
    internalMessage.includes('"status":"UNAVAILABLE"') ||
    internalMessage.includes('"status": "UNAVAILABLE"') ||
    internalMessage.includes('SERVICE_UNAVAILABLE') ||
    lowerInternal.includes('high demand') ||
    lowerInternal.includes('model is overloaded') ||
    lowerInternal.includes('overloaded. please try again later')
  ) {
    console.warn('Gemini service temporarily unavailable (503):', internalMessage);
    res.setHeader('Retry-After', '5');
    sendJson(res, 503, {
      error: 'The AI model is experiencing temporary high demand. Please try again in a few seconds.',
      code: 503,
      retryAfterSeconds: 5,
    });
    return;
  }

  // Never leak raw internal server errors, SDK internals, or stack messages to public clients.
  console.error('Gemini API Error:', internalMessage);
  sendJson(res, 500, {
    error: 'Unable to process your request right now. Please try again later.',
    code: 500,
  });
}

export async function dispatchGeminiEndpoint(
  endpoint: string,
  body: Record<string, unknown>
): Promise<unknown> {
  if (!ALLOWED_GEMINI_ENDPOINTS.has(endpoint)) {
    throw new HttpError(404, 'Unsupported AI endpoint.');
  }

  const rawLanguage = validateLanguage(body.language, '');
  const language =
    rawLanguage && !/^(?:auto|same as source)$/i.test(rawLanguage) ? rawLanguage : undefined;

  switch (endpoint) {
    case 'summary': {
      const text = requireBoundedString(body.text, 'Text content', MAX_TEXT_INPUT_LENGTH);
      const options = resolveSummaryOptions(body.options, body.language);
      const imageUrls = validateOptionalImageDataUrls(body.imageUrl, body.imageUrls);
      const rawUrl =
        typeof body.url === 'string' && body.url.trim().length > 0 ? body.url.trim() : undefined;
      if (body.url !== undefined && body.url !== null && typeof body.url !== 'string') {
        throw new HttpError(400, 'URL must be a string.');
      }
      const url = rawUrl ? validatePublicHttpUrl(rawUrl) : undefined;
      if (!text.trim() && imageUrls.length === 0 && !url) {
        throw new HttpError(400, 'Please provide text, an image, or a URL to summarize.');
      }
      return generateSummary(text, options, imageUrls.length > 0 ? imageUrls : undefined, url);
    }

    case 'flashcards': {
      const text = requireBoundedString(body.text, 'Text content', MAX_TEXT_INPUT_LENGTH, true);
      return generateFlashcards(text, language);
    }

    case 'quiz': {
      const text = requireBoundedString(body.text, 'Text content', MAX_TEXT_INPUT_LENGTH, true);
      return generateQuiz(text, language);
    }

    case 'interactive-study': {
      const topic = requireBoundedString(body.topic, 'Topic', MAX_TOPIC_INPUT_LENGTH, true);
      return generateInteractiveStudy(topic, language);
    }

    case 'homework': {
      const text = requireBoundedString(body.text, 'Question text', MAX_TEXT_INPUT_LENGTH);
      const imageUrls = validateOptionalImageDataUrls(body.imageUrl, body.imageUrls);
      if (!text.trim() && imageUrls.length === 0) {
        throw new HttpError(400, 'Please provide a homework question or image.');
      }
      return solveHomework(text, imageUrls.length > 0 ? imageUrls : undefined, language);
    }

    case 'notes': {
      const text = requireBoundedString(body.text, 'Text content', MAX_TEXT_INPUT_LENGTH);
      const imageUrls = validateOptionalImageDataUrls(body.imageUrl, body.imageUrls);
      if (!text.trim() && imageUrls.length === 0) {
        throw new HttpError(400, 'Please provide content or an image to create notes.');
      }
      return createNotes(text, imageUrls.length > 0 ? imageUrls : undefined, language);
    }

    case 'questions': {
      const text = requireBoundedString(body.text, 'Text content', MAX_TEXT_INPUT_LENGTH);
      const imageUrls = validateOptionalImageDataUrls(body.imageUrl, body.imageUrls);
      if (!text.trim() && imageUrls.length === 0) {
        throw new HttpError(400, 'Please provide content or an image to generate questions.');
      }
      return generateQuestions(text, imageUrls.length > 0 ? imageUrls : undefined, language);
    }

    case 'revision': {
      const text = requireBoundedString(body.text, 'Text content', MAX_TEXT_INPUT_LENGTH);
      const imageUrls = validateOptionalImageDataUrls(body.imageUrl, body.imageUrls);
      if (!text.trim() && imageUrls.length === 0) {
        throw new HttpError(400, 'Please provide content or an image to generate revision material.');
      }
      return generateRevisionContent(text, imageUrls.length > 0 ? imageUrls : undefined, language);
    }

    case 'practice': {
      const text = requireBoundedString(body.text, 'Text content', MAX_TEXT_INPUT_LENGTH);
      const imageUrls = validateOptionalImageDataUrls(body.imageUrl, body.imageUrls);
      if (!text.trim() && imageUrls.length === 0) {
        throw new HttpError(400, 'Please provide content or an image to generate practice material.');
      }
      return generatePractice(text, imageUrls.length > 0 ? imageUrls : undefined, language);
    }

    case 'structured-practice': {
      const text = requireBoundedString(body.text, 'Text content', MAX_TEXT_INPUT_LENGTH);
      const imageUrls = validateOptionalImageDataUrls(body.imageUrl, body.imageUrls);
      if (!text.trim() && imageUrls.length === 0) {
        throw new HttpError(400, 'Please provide content or an image to generate structured practice.');
      }
      return generateStructuredPractice(text, imageUrls.length > 0 ? imageUrls : undefined, language);
    }

    case 'structured-questions': {
      const text = requireBoundedString(body.text, 'Text content', MAX_TEXT_INPUT_LENGTH);
      const imageUrls = validateOptionalImageDataUrls(body.imageUrl, body.imageUrls);
      if (!text.trim() && imageUrls.length === 0) {
        throw new HttpError(400, 'Please provide content or an image to generate structured questions.');
      }
      return generateStructuredQuestions(text, imageUrls.length > 0 ? imageUrls : undefined, language);
    }

    case 'study-lesson': {
      const topic = requireBoundedString(body.topic, 'Topic', MAX_TOPIC_INPUT_LENGTH);
      const imageUrls = validateOptionalImageDataUrls(body.imageUrl, body.imageUrls);
      if (!topic.trim() && imageUrls.length === 0) {
        throw new HttpError(400, 'Please provide a topic or an image to generate a study lesson.');
      }
      return generateStudyLesson(topic, imageUrls.length > 0 ? imageUrls : undefined, language);
    }

    case 'study-chat': {
      if (!Array.isArray(body.messages) || body.messages.length === 0) {
        throw new HttpError(400, 'At least one chat message is required.');
      }
      if (body.messages.length > MAX_STUDY_CHAT_TURNS) {
        throw new HttpError(400, `Conversation context cannot exceed ${MAX_STUDY_CHAT_TURNS} messages.`);
      }

      let inlineAttachmentCount = 0;
      const sanitizedMessages: StudyChatTurnInput[] = body.messages.map((rawTurn) => {
        if (!rawTurn || typeof rawTurn !== 'object' || Array.isArray(rawTurn)) {
          throw new HttpError(400, 'Each chat message must be an object.');
        }
        const turn = rawTurn as {
          role?: unknown;
          text?: unknown;
          attachments?: unknown;
        };
        if (turn.role !== 'user' && turn.role !== 'model') {
          throw new HttpError(400, 'Each chat message must have role "user" or "model".');
        }
        const text = requireBoundedString(turn.text, 'Message text', MAX_QUESTION_INPUT_LENGTH * 2);

        let attachments: StudyChatAttachmentInput[] | undefined;
        if (turn.attachments !== undefined) {
          if (!Array.isArray(turn.attachments)) {
            throw new HttpError(400, 'Attachments must be an array.');
          }
          if (turn.attachments.length > MAX_STUDY_CHAT_ATTACHMENTS_PER_TURN) {
            throw new HttpError(
              400,
              `At most ${MAX_STUDY_CHAT_ATTACHMENTS_PER_TURN} attachments are allowed per message.`
            );
          }

          attachments = turn.attachments.map((rawAtt) => {
            if (!rawAtt || typeof rawAtt !== 'object' || Array.isArray(rawAtt)) {
              throw new HttpError(400, 'Invalid attachment entry.');
            }
            const att = rawAtt as {
              name?: unknown;
              kind?: unknown;
              dataUrl?: unknown;
              textContent?: unknown;
            };
            if (att.kind !== 'image' && att.kind !== 'pdf' && att.kind !== 'text') {
              throw new HttpError(400, 'Unsupported attachment type.');
            }
            const name =
              typeof att.name === 'string' ? att.name.trim().slice(0, 120) : undefined;

            if (att.kind === 'text') {
              const textContent = requireBoundedString(
                att.textContent,
                'Attached file content',
                MAX_STUDY_FILE_TEXT_LENGTH
              );
              return { name, kind: 'text', textContent: textContent || undefined };
            }

            if (att.dataUrl !== undefined && att.dataUrl !== '') {
              if (typeof att.dataUrl !== 'string') {
                throw new HttpError(400, 'Attachment dataUrl must be a string.');
              }
              inlineAttachmentCount += 1;
              if (inlineAttachmentCount > MAX_STUDY_CHAT_INLINE_ATTACHMENTS_TOTAL) {
                throw new HttpError(
                  413,
                  `At most ${MAX_STUDY_CHAT_INLINE_ATTACHMENTS_TOTAL} binary attachments can be sent per request.`
                );
              }
              return { name, kind: att.kind, dataUrl: att.dataUrl };
            }

            return { name, kind: att.kind };
          });
        }

        const hasContent =
          Boolean(text.trim()) ||
          Boolean(attachments && attachments.some((a) => a.dataUrl || a.textContent || a.name));
        if (!hasContent) {
          throw new HttpError(400, 'Chat messages cannot be empty.');
        }

        return { role: turn.role, text, attachments };
      });

      const lastTurn = sanitizedMessages[sanitizedMessages.length - 1];
      if (!lastTurn || lastTurn.role !== 'user') {
        throw new HttpError(400, 'The latest chat turn must be from the user.');
      }

      let sanitizedRoadmap: StudyRoadmap | null = null;
      if (body.roadmap !== undefined && body.roadmap !== null) {
        if (typeof body.roadmap !== 'object' || Array.isArray(body.roadmap)) {
          throw new HttpError(400, 'Invalid roadmap object.');
        }
        const rawRoadmap = body.roadmap as {
          topic?: unknown;
          steps?: unknown;
          currentStepIndex?: unknown;
        };
        const topic = requireBoundedString(rawRoadmap.topic, 'Roadmap topic', 200, true).trim();
        if (!Array.isArray(rawRoadmap.steps) || rawRoadmap.steps.length === 0) {
          throw new HttpError(400, 'Roadmap must include at least one step.');
        }
        if (rawRoadmap.steps.length > MAX_ROADMAP_STEPS) {
          throw new HttpError(400, `Roadmap cannot exceed ${MAX_ROADMAP_STEPS} steps.`);
        }
        const steps: StudyRoadmapStep[] = rawRoadmap.steps.map((rawStep, idx) => {
          if (!rawStep || typeof rawStep !== 'object' || Array.isArray(rawStep)) {
            throw new HttpError(400, 'Invalid roadmap step entry.');
          }
          const step = rawStep as {
            id?: unknown;
            title?: unknown;
            summary?: unknown;
            status?: unknown;
          };
          const title = requireBoundedString(step.title, 'Roadmap step title', 200, true).trim();
          const summary = requireBoundedString(step.summary, 'Roadmap step summary', 320).trim();
          if (
            step.status !== 'pending' &&
            step.status !== 'in_progress' &&
            step.status !== 'completed'
          ) {
            throw new HttpError(400, 'Invalid roadmap step status.');
          }
          const id =
            typeof step.id === 'string' && step.id.trim()
              ? step.id.trim().slice(0, 64)
              : `step-${idx + 1}`;
          return {
            id,
            title,
            ...(summary ? { summary } : {}),
            status: step.status,
          };
        });

        const rawIdx =
          typeof rawRoadmap.currentStepIndex === 'number' &&
          Number.isInteger(rawRoadmap.currentStepIndex) &&
          rawRoadmap.currentStepIndex >= 0
            ? Math.min(rawRoadmap.currentStepIndex, steps.length - 1)
            : 0;

        sanitizedRoadmap = {
          topic,
          steps,
          currentStepIndex: rawIdx,
        };
      }

      let selectedTool: 'auto' | 'roadmap' | 'quiz' | 'solver' | 'explain' = 'auto';
      if (body.selectedTool !== undefined && body.selectedTool !== null && body.selectedTool !== '') {
        if (typeof body.selectedTool !== 'string' || !ALLOWED_STUDY_TOOLS.has(body.selectedTool)) {
          throw new HttpError(400, 'Invalid study tool selection.');
        }
        selectedTool = body.selectedTool as typeof selectedTool;
      }

      return studyChat(sanitizedMessages, sanitizedRoadmap, selectedTool, language);
    }

    case 'image-search': {
      const query = requireBoundedString(body.query, 'Image search query', 200, true).trim();
      const rawLimit = body.limit;
      let limit = 2;
      if (rawLimit !== undefined && rawLimit !== null) {
        if (typeof rawLimit !== 'number' || !Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 3) {
          throw new HttpError(400, 'Image search limit must be an integer between 1 and 3.');
        }
        limit = rawLimit;
      }
      return retrieveEducationalImages(query, { limit });
    }

    case 'chat-summary': {
      const summary = requireBoundedString(body.summary, 'Summary context', MAX_TEXT_INPUT_LENGTH);
      const question = requireBoundedString(body.question, 'Question', MAX_QUESTION_INPUT_LENGTH, true);
      return chatWithSummary(summary, question, language);
    }

    case 'educational-text': {
      const text = requireBoundedString(body.text, 'Text content', MAX_TEXT_INPUT_LENGTH, true);
      const mode = validateStudyMode(body.mode);
      const difficulty = validateDifficulty(body.difficulty);
      const previousTopics = validatePreviousTopics(body.previousTopics);
      return generateEducationalContentFromText(text, mode, difficulty, previousTopics, language);
    }

    case 'educational-image': {
      if (!Array.isArray(body.images) || body.images.length === 0) {
        throw new HttpError(400, 'At least one image is required.');
      }
      if (body.images.length > MAX_IMAGES_COUNT) {
        throw new HttpError(400, `A maximum of ${MAX_IMAGES_COUNT} images is allowed per request.`);
      }
      const images = body.images.map((item) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          throw new HttpError(400, 'Each image entry must be an object with base64 and mimeType.');
        }
        const record = item as { base64?: unknown; mimeType?: unknown };
        if (typeof record.base64 !== 'string' || typeof record.mimeType !== 'string') {
          throw new HttpError(400, 'Each image entry must include valid base64 and mimeType strings.');
        }
        try {
          return {
            mimeType: normalizeAllowedImageMimeType(record.mimeType),
            base64: validateBase64ImageData(record.base64),
          };
        } catch (err) {
          throw new HttpError(400, err instanceof Error ? err.message : 'Invalid image data.');
        }
      });
      const mode = validateStudyMode(body.mode);
      const difficulty = validateDifficulty(body.difficulty);
      const additionalPrompt = requireBoundedString(
        body.additionalPrompt,
        'Additional prompt',
        MAX_QUESTION_INPUT_LENGTH
      );
      const previousTopics = validatePreviousTopics(body.previousTopics);
      return generateEducationalContentFromImage(
        images,
        mode,
        difficulty,
        additionalPrompt || undefined,
        previousTopics,
        language
      );
    }

    case 'deep-dive': {
      const text = requireBoundedString(body.text, 'Topic text', MAX_TEXT_INPUT_LENGTH, true);
      return generateDeepDiveContentFromText(text, language);
    }

    case 'speech': {
      const text = requireBoundedString(body.text, 'Speech text', MAX_SPEECH_INPUT_LENGTH, true);
      let format: 'wav' | 'pcm' = 'pcm';
      if (body.format !== undefined) {
        if (typeof body.format !== 'string' || !ALLOWED_SPEECH_FORMATS.has(body.format)) {
          throw new HttpError(400, 'Unsupported audio format.');
        }
        format = body.format as 'wav' | 'pcm';
      }
      let voiceName: SpeechVoiceName = 'Kore';
      if (body.voiceName !== undefined) {
        if (
          typeof body.voiceName !== 'string' ||
          !ALLOWED_SPEECH_VOICES.has(body.voiceName as SpeechVoiceName)
        ) {
          throw new HttpError(400, 'Unsupported voice selection.');
        }
        voiceName = body.voiceName as SpeechVoiceName;
      }
      return generateSpeech(text, { format, voiceName });
    }

    case 'transcribe-audio': {
      if (typeof body.audioDataUrl !== 'string' || !body.audioDataUrl.trim()) {
        throw new HttpError(400, 'Audio recording is required for transcription.');
      }
      return transcribeAudio(body.audioDataUrl);
    }

    case 'translate': {
      const text = requireBoundedString(body.text, 'Text to translate', MAX_TEXT_INPUT_LENGTH, true);
      const targetLanguage = validateLanguage(body.targetLanguage, '');
      if (!targetLanguage) {
        throw new HttpError(400, 'targetLanguage is required for translation.');
      }
      return translateText(text, targetLanguage);
    }

    case 'live-doubt': {
      const rawSelectedText = requireBoundedString(body.selectedText, 'Selected text', 2_000, false).trim();
      const question = requireBoundedString(body.question, 'Question', MAX_QUESTION_INPUT_LENGTH).trim();
      const pageTitle = requireBoundedString(body.pageTitle, 'Page title', 160);
      const pageRoute = requireBoundedString(body.pageRoute, 'Page route', 80);
      const sectionTitle = requireBoundedString(body.sectionTitle, 'Section title', 180);
      const nearbyContext = requireBoundedString(body.nearbyContext, 'Nearby context', 3_000);
      const memoriesText = requireBoundedString(body.memoriesText, 'Memories context', 2_400);
      const imageUrls = validateOptionalImageDataUrls(body.imageUrl, body.imageUrls);
      enforceAggregateImageBudget(imageUrls);
      const attachmentsMeta = validateOptionalAttachmentsMeta(body.attachmentsMeta);

      if (!rawSelectedText && !question && imageUrls.length === 0) {
        throw new HttpError(400, 'Selected text, question, or image is required.');
      }

      const selectedText = rawSelectedText || question || 'Attached study image';

      let action: QuickDoubtActionKind | undefined;
      if (body.action !== undefined && body.action !== null && body.action !== '') {
        if (
          typeof body.action !== 'string' ||
          !ALLOWED_QUICK_DOUBT_ACTIONS.has(body.action as QuickDoubtActionKind)
        ) {
          throw new HttpError(400, 'Invalid quick doubt action.');
        }
        action = body.action as QuickDoubtActionKind;
      }

      return solveQuickDoubt({
        selectedText,
        question: question || undefined,
        action,
        pageTitle: pageTitle || undefined,
        pageRoute: pageRoute || undefined,
        sectionTitle: sectionTitle || undefined,
        nearbyContext: nearbyContext || undefined,
        imageUrl: imageUrls[0],
        imageUrls: imageUrls.length > 0 ? imageUrls : undefined,
        attachmentsMeta,
        memoriesText: memoriesText || undefined,
        includeVisual: Boolean(body.includeVisual),
        language,
      });
    }

    case 'visual-rectify': {
      const prompt = requireBoundedString(
        body.prompt,
        'Visual rectify prompt',
        MAX_QUESTION_INPUT_LENGTH,
        true
      );
      const selectedText = requireBoundedString(body.selectedText, 'Selected text', 2_000);
      const pageTitle = requireBoundedString(body.pageTitle, 'Page title', 160);
      const sectionTitle = requireBoundedString(body.sectionTitle, 'Section title', 180);
      const nearbyContext = requireBoundedString(body.nearbyContext, 'Nearby context', 3_000);
      const imageUrls = validateOptionalImageDataUrls(body.imageUrl, body.imageUrls);
      enforceAggregateImageBudget(imageUrls);
      const attachmentsMeta = validateOptionalAttachmentsMeta(body.attachmentsMeta);

      let mode: 'highlight' | 'math_rectify' | 'diagram' | 'compare' | undefined;
      if (body.mode !== undefined && body.mode !== null && body.mode !== '') {
        if (typeof body.mode !== 'string' || !ALLOWED_VISUAL_MODES.has(body.mode)) {
          throw new HttpError(400, 'Invalid visual mode.');
        }
        mode = body.mode as typeof mode;
      }

      return generateVisualRectify({
        prompt,
        selectedText: selectedText || undefined,
        pageTitle: pageTitle || undefined,
        sectionTitle: sectionTitle || undefined,
        nearbyContext: nearbyContext || undefined,
        imageUrl: imageUrls[0],
        imageUrls: imageUrls.length > 0 ? imageUrls : undefined,
        attachmentsMeta,
        language,
        mode,
      });
    }

    case 'memory-extract': {
      const conversationSummary = requireBoundedString(
        body.conversationSummary,
        'Conversation summary',
        15_000,
        true
      );
      const subjectHint = requireBoundedString(body.subjectHint, 'Subject hint', 80);
      return extractLearningMemories(conversationSummary, subjectHint || undefined);
    }

    case 'evaluate-written': {
      if (!Array.isArray(body.items) || body.items.length === 0) {
        throw new HttpError(400, 'At least one written question item is required for evaluation.');
      }
      if (body.items.length > 25) {
        throw new HttpError(400, 'A maximum of 25 written answers can be evaluated per batch.');
      }
      const examTitle = requireBoundedString(body.examTitle, 'Exam title', 200);
      const sourceContext = requireBoundedString(body.sourceContext, 'Source context', 10_000);
      const sanitizedItems: WrittenEvaluationItemInput[] = body.items.map((rawItem, idx) => {
        if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
          throw new HttpError(400, `Evaluation item ${idx + 1} must be an object.`);
        }
        const rec = rawItem as Record<string, unknown>;
        const questionIndex = Number(rec.questionIndex);
        if (!Number.isInteger(questionIndex) || questionIndex < 0 || questionIndex > 500) {
          throw new HttpError(400, `Invalid questionIndex on evaluation item ${idx + 1}.`);
        }
        const kind = rec.kind;
        if (kind !== 'vsa' && kind !== 'sa' && kind !== 'la') {
          throw new HttpError(400, `Invalid question kind on evaluation item ${idx + 1}.`);
        }
        const question = requireBoundedString(rec.question, 'Question text', MAX_QUESTION_INPUT_LENGTH, true);
        const modelAnswer = requireBoundedString(rec.modelAnswer, 'Model answer', 6_000);
        const explanation = requireBoundedString(rec.explanation, 'Explanation', MAX_QUESTION_INPUT_LENGTH);
        const userAnswer = requireBoundedString(rec.userAnswer, 'Student answer', 10_000);
        const maxMarks = Number(rec.maxMarks);
        if (!Number.isFinite(maxMarks) || maxMarks < 0.5 || maxMarks > 20) {
          throw new HttpError(400, `Invalid maxMarks on evaluation item ${idx + 1}.`);
        }
        return {
          questionIndex,
          kind,
          question,
          modelAnswer,
          ...(explanation ? { explanation } : {}),
          userAnswer,
          maxMarks,
        };
      });

      return evaluateWrittenAnswers({
        items: sanitizedItems,
        examTitle: examTitle || undefined,
        sourceContext: sourceContext || undefined,
        language,
      });
    }

    default:
      throw new HttpError(404, 'Unsupported AI endpoint.');
  }
}

export async function handleGeminiRequest(
  req: ApiRequest,
  res: ApiResponse,
  endpoint: string,
  options?: {
    rateLimiter?: Parameters<typeof enforceRateLimit>[4];
    dispatcher?: (endpoint: string, body: Record<string, unknown>) => Promise<unknown>;
  }
): Promise<void> {
  if (handleCorsAndPreflight(req, res, 'json')) return;

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed. Use POST.', code: 405 });
    return;
  }

  const tier: RateLimitTier =
    endpoint === 'educational-image' || endpoint === 'speech' || endpoint === 'transcribe-audio'
      ? 'gemini-heavy'
      : 'gemini';

  const allowed = await enforceRateLimit(req, res, tier, 'json', options?.rateLimiter);
  if (!allowed) return;

  if (!ALLOWED_GEMINI_ENDPOINTS.has(endpoint)) {
    sendJson(res, 404, { error: 'Unsupported AI endpoint.', code: 404 });
    return;
  }

  const maxBodyBytes = TEXT_ONLY_ENDPOINTS.has(endpoint)
    ? MAX_TEXT_ONLY_BODY_BYTES
    : DEFAULT_MAX_BODY_BYTES;

  try {
    const body = await readJsonBody<Record<string, unknown>>(req, maxBodyBytes);
    const cacheKey = computeCacheKey(endpoint, body);
    const cached = getCachedResponse(cacheKey);
    if (cached.hit) {
      sendJson(res, 200, { result: cached.value, cached: true });
      return;
    }

    const executeDispatch = options?.dispatcher ?? dispatchGeminiEndpoint;
    let pending = inFlightRequests.get(cacheKey);
    if (!pending) {
      pending = withTimeout(executeDispatch(endpoint, body), GEMINI_REQUEST_TIMEOUT_MS)
        .then((result) => {
          setCachedResponse(cacheKey, result);
          return result;
        })
        .finally(() => {
          inFlightRequests.delete(cacheKey);
        });
      inFlightRequests.set(cacheKey, pending);
    }

    const result = await pending;
    sendJson(res, 200, { result });
  } catch (error) {
    sendGeminiError(res, error);
  }
}
