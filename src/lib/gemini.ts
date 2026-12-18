import type {
  LearningMemoryType,
  QuickDoubtActionKind,
  VisualRectifyResult,
} from '../types/liveTutor';

export interface SummaryOptions {
  length: string; // '25%', '50%', '75%'
  format: string; // 'Paragraph', 'Bullet points'
  mode: string; // 'Simple explanation', 'Study notes', 'Key points only', 'Exam revision mode'
  language: string;
}

const CLIENT_TIMEOUT_MS = 70_000;
const CLIENT_CACHE_TTL_MS = 15 * 60_000;
const MAX_CLIENT_CACHE_ENTRIES = 40;

interface ClientCacheEntry {
  value: unknown;
  expiresAt: number;
}

const clientResponseCache = new Map<string, ClientCacheEntry>();
const clientInFlightRequests = new Map<string, Promise<unknown>>();
const LANGUAGE_EXEMPT_ENDPOINTS = new Set([
  'image-search',
  'transcribe-audio',
  'speech',
  'translate',
  'memory-extract',
]);

let defaultAiResponseLanguage = 'Auto';

export function setDefaultAiResponseLanguage(language: string): void {
  const trimmed = typeof language === 'string' ? language.trim() : '';
  defaultAiResponseLanguage = trimmed || 'Auto';
}

export function getDefaultAiResponseLanguage(): string {
  return defaultAiResponseLanguage;
}

export class GeminiRequestError extends Error {
  status: number;
  retryAfterSeconds?: number;
  isQuotaError: boolean;

  constructor(message: string, status: number, retryAfterSeconds?: number) {
    super(message);
    this.name = 'GeminiRequestError';
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
    this.isQuotaError =
      status === 429 ||
      message.includes('429') ||
      message.includes('RESOURCE_EXHAUSTED') ||
      message.toLowerCase().includes('quota');
  }
}

export function isQuotaExceededError(error: unknown): boolean {
  if (error instanceof GeminiRequestError && error.isQuotaError) return true;
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();
  return (
    message.includes('429') ||
    message.includes('RESOURCE_EXHAUSTED') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  );
}

export function formatGeminiErrorMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : String(error);
  if (isQuotaExceededError(error)) {
    if (message.includes('Please retry in') || message.includes('rate limit reached') || message.includes('quota limit reached')) {
      return message;
    }
    return 'AI service rate limit reached (429). Please wait a moment and try again.';
  }
  if (error instanceof GeminiRequestError && error.status === 503) {
    return message || 'The AI model is experiencing temporary high demand. Please try again in a few seconds.';
  }
  return message || fallback;
}

function buildClientCacheKey(endpoint: string, payload: Record<string, unknown>): string {
  return `${endpoint}:${JSON.stringify(payload)}`;
}

function getClientCached<T>(key: string): { hit: boolean; value?: T } {
  const entry = clientResponseCache.get(key);
  if (!entry) return { hit: false };
  if (Date.now() > entry.expiresAt) {
    clientResponseCache.delete(key);
    return { hit: false };
  }
  clientResponseCache.delete(key);
  clientResponseCache.set(key, entry);
  return { hit: true, value: entry.value as T };
}

function setClientCached(key: string, value: unknown): void {
  if (value === undefined || value === null || value === '') return;
  if (key.length > 250_000) return;
  if (clientResponseCache.size >= MAX_CLIENT_CACHE_ENTRIES) {
    const oldest = clientResponseCache.keys().next().value;
    if (oldest) clientResponseCache.delete(oldest);
  }
  clientResponseCache.set(key, {
    value,
    expiresAt: Date.now() + CLIENT_CACHE_TTL_MS,
  });
}

async function postGemini<T>(endpoint: string, payload: Record<string, unknown>): Promise<T> {
  const shouldAttachLanguage =
    !LANGUAGE_EXEMPT_ENDPOINTS.has(endpoint) &&
    payload.language === undefined &&
    defaultAiResponseLanguage &&
    defaultAiResponseLanguage !== 'Auto';

  const effectivePayload = shouldAttachLanguage
    ? { ...payload, language: defaultAiResponseLanguage }
    : payload;

  const cacheKey = buildClientCacheKey(endpoint, effectivePayload);
  const cached = getClientCached<T>(cacheKey);
  if (cached.hit) {
    return cached.value as T;
  }

  const existingInFlight = clientInFlightRequests.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight as Promise<T>;
  }

  const requestPromise = (async () => {
    const startedAt = Date.now();
    const maxAttempts = 2;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);

      try {
        const response = await fetch(`/api/gemini/${endpoint}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(effectivePayload),
          signal: controller.signal,
        });

        const rawText = await response.text();
        let data: { result?: T; error?: string; code?: number; retryAfterSeconds?: number } = {};
        if (rawText) {
          try {
            data = JSON.parse(rawText) as {
              result?: T;
              error?: string;
              code?: number;
              retryAfterSeconds?: number;
            };
          } catch {
            // Non-JSON response (e.g. proxy/gateway error page)
          }
        }

        if (!response.ok) {
          const retryHeader = response.headers.get('Retry-After');
          const retryAfterSeconds =
            data.retryAfterSeconds ??
            (retryHeader && /^\d+$/.test(retryHeader) ? Number(retryHeader) : undefined);

          // Automatically retry once on transient 503 spikes if plenty of client budget remains
          const canRetry503 =
            attempt === 0 &&
            response.status === 503 &&
            Date.now() - startedAt < 20_000 &&
            (retryAfterSeconds === undefined || retryAfterSeconds <= 8);
          if (canRetry503) {
            await new Promise((resolve) => setTimeout(resolve, 1_200));
            continue;
          }

          if (data.error) {
            throw new GeminiRequestError(data.error, response.status, retryAfterSeconds);
          }
          if (response.status === 429) {
            throw new GeminiRequestError(
              'AI service rate limit reached (429). Please wait a moment and try again.',
              429,
              retryAfterSeconds
            );
          }
          if (response.status === 503) {
            throw new GeminiRequestError(
              'The AI model is experiencing temporary high demand. Please try again in a few seconds.',
              503,
              retryAfterSeconds
            );
          }
          if (response.status === 413) {
            throw new GeminiRequestError(
              'The uploaded image or text is too large. Please try a smaller file or shorter input.',
              413
            );
          }
          if (response.status === 504) {
            throw new GeminiRequestError(
              'The server timed out while waiting for the AI response. Please try again.',
              504
            );
          }
          throw new GeminiRequestError(
            rawText.slice(0, 200) || `Request failed with status ${response.status}`,
            response.status,
            retryAfterSeconds
          );
        }

        const result = data.result as T;
        setClientCached(cacheKey, result);
        return result;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          throw new Error('Request timed out. Please check your connection and try again.');
        }
        throw error;
      } finally {
        clearTimeout(timeoutId);
      }
    }
    throw new GeminiRequestError(
      'The AI model is experiencing temporary high demand. Please try again in a few seconds.',
      503
    );
  })().finally(() => {
    clientInFlightRequests.delete(cacheKey);
  });

  clientInFlightRequests.set(cacheKey, requestPromise);
  return requestPromise;
}

function buildImagePayloadFields(imageInput?: string | string[]): {
  imageUrl?: string;
  imageUrls?: string[];
} {
  if (!imageInput) return {};
  if (Array.isArray(imageInput)) {
    const cleaned = imageInput.filter(
      (item): item is string => typeof item === 'string' && item.length > 0
    );
    if (cleaned.length === 0) return {};
    if (cleaned.length === 1) return { imageUrl: cleaned[0] };
    return { imageUrls: cleaned };
  }
  return { imageUrl: imageInput };
}

export async function generateSummary(
  text: string,
  options: SummaryOptions,
  imageInput?: string | string[],
  url?: string
) {
  return postGemini<string>('summary', {
    text,
    options,
    ...buildImagePayloadFields(imageInput),
    url,
  });
}

export async function generateFlashcards(text: string) {
  return postGemini<{ id: string; question: string; answer: string }[]>('flashcards', { text });
}

export async function generateQuiz(text: string) {
  return postGemini<{
    question: string;
    options: string[];
    correctAnswer: string;
    explanation: string;
  }[]>('quiz', { text });
}

export async function generateInteractiveStudy(topic: string) {
  return postGemini<{
    keyPoints: string[];
    flashcards: { front: string; back: string }[];
    quiz: {
      question: string;
      options: string[];
      correctIndex: number;
      explanation: string;
    }[];
  }>('interactive-study', { topic });
}

export async function solveHomework(
  text: string,
  imageInput?: string | string[],
  language?: string
) {
  return postGemini<string>('homework', {
    text,
    ...buildImagePayloadFields(imageInput),
    ...(language && language !== 'Auto' ? { language } : {}),
  });
}

export async function createNotes(text: string, imageInput?: string | string[]) {
  return postGemini<string>('notes', { text, ...buildImagePayloadFields(imageInput) });
}

export async function generateQuestions(text: string, imageInput?: string | string[]) {
  return postGemini<string>('questions', { text, ...buildImagePayloadFields(imageInput) });
}

export async function generateRevisionContent(text: string, imageInput?: string | string[]) {
  return postGemini<string>('revision', { text, ...buildImagePayloadFields(imageInput) });
}

export async function generatePractice(text: string, imageInput?: string | string[]) {
  return postGemini<string>('practice', { text, ...buildImagePayloadFields(imageInput) });
}

export async function generateStructuredPractice(text: string, imageInput?: string | string[]) {
  return postGemini<string>('structured-practice', {
    text,
    ...buildImagePayloadFields(imageInput),
  });
}

export async function generateStructuredQuestions(text: string, imageInput?: string | string[]) {
  return postGemini<string>('structured-questions', {
    text,
    ...buildImagePayloadFields(imageInput),
  });
}

export async function generateStudyLesson(topic: string, imageInput?: string | string[]) {
  return postGemini<string>('study-lesson', {
    topic,
    ...buildImagePayloadFields(imageInput),
  });
}

export async function chatWithSummary(summary: string, question: string) {
  return postGemini<string>('chat-summary', { summary, question });
}

export type SpeechVoiceName = 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';

export async function generateSpeech(text: string, voiceName: SpeechVoiceName = 'Kore') {
  return postGemini<string>('speech', { text, format: 'wav', voiceName });
}

export interface StudyChatAttachment {
  name?: string;
  kind: 'image' | 'pdf' | 'text';
  dataUrl?: string;
  textContent?: string;
}

export interface StudyChatTurn {
  role: 'user' | 'model';
  text?: string;
  attachments?: StudyChatAttachment[];
}

export type RoadmapStepStatus = 'pending' | 'in_progress' | 'completed';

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

export type StudyToolMode = 'auto' | 'roadmap' | 'quiz' | 'solver' | 'explain';

export interface RetrievedImage {
  id: string;
  url: string;
  sourceUrl: string;
  title: string;
  alt?: string;
  caption: string;
  attribution: string;
  width?: number;
  height?: number;
  slot?: number;
}

export interface StudyChatResult {
  reply: string;
  roadmap: StudyRoadmap | null;
  images?: RetrievedImage[];
}

export async function studyChat(
  messages: StudyChatTurn[],
  roadmap?: StudyRoadmap | null,
  selectedTool: StudyToolMode = 'auto'
): Promise<StudyChatResult> {
  const result = await postGemini<StudyChatResult | string>('study-chat', {
    messages,
    ...(roadmap ? { roadmap } : {}),
    ...(selectedTool && selectedTool !== 'auto' ? { selectedTool } : {}),
  });

  if (typeof result === 'string') {
    return { reply: result, roadmap: roadmap ?? null };
  }

  return {
    reply: typeof result?.reply === 'string' ? result.reply : '',
    roadmap: result?.roadmap ?? null,
    ...(Array.isArray(result?.images) && result.images.length > 0 ? { images: result.images } : {}),
  };
}

export async function searchEducationalImages(query: string, limit = 2): Promise<RetrievedImage[]> {
  return postGemini<RetrievedImage[]>('image-search', { query, limit });
}

export async function transcribeAudio(audioDataUrl: string) {
  return postGemini<string>('transcribe-audio', { audioDataUrl });
}

export async function solveLiveDoubt(payload: {
  selectedText: string;
  question?: string;
  action?: QuickDoubtActionKind;
  pageTitle?: string;
  pageRoute?: string;
  sectionTitle?: string;
  nearbyContext?: string;
  imageUrl?: string;
  imageUrls?: string[];
  attachmentsMeta?: Array<{ id: string; alt?: string }>;
  memoriesText?: string;
  includeVisual?: boolean;
}): Promise<{ reply: string; visualRectify?: VisualRectifyResult; followUps?: string[] }> {
  return postGemini<{ reply: string; visualRectify?: VisualRectifyResult; followUps?: string[] }>(
    'live-doubt',
    payload
  );
}

export async function generateVisualRectify(payload: {
  prompt: string;
  selectedText?: string;
  pageTitle?: string;
  sectionTitle?: string;
  nearbyContext?: string;
  imageUrl?: string;
  imageUrls?: string[];
  attachmentsMeta?: Array<{ id: string; alt?: string }>;
  mode?: 'highlight' | 'math_rectify' | 'diagram' | 'compare';
}): Promise<VisualRectifyResult> {
  return postGemini<VisualRectifyResult>('visual-rectify', payload);
}

export async function extractLearningMemories(payload: {
  conversationSummary: string;
  subjectHint?: string;
}): Promise<
  Array<{
    type: LearningMemoryType;
    subject: string;
    topic: string;
    fact: string;
  }>
> {
  return postGemini('memory-extract', payload);
}

export interface WrittenEvaluationRequestItem {
  questionIndex: number;
  kind: 'vsa' | 'sa' | 'la';
  question: string;
  modelAnswer: string;
  explanation?: string;
  userAnswer: string;
  maxMarks: number;
}

export interface WrittenEvaluationResponseItem {
  questionIndex: number;
  awardedMarks: number;
  maxMarks: number;
  feedback: string;
  missingKeyPoints: string[];
  suggestedImprovement: string;
}

export interface WrittenEvaluationResponse {
  evaluations: WrittenEvaluationResponseItem[];
}

export async function evaluateWrittenAnswers(payload: {
  items: WrittenEvaluationRequestItem[];
  examTitle?: string;
  sourceContext?: string;
}): Promise<WrittenEvaluationResponse> {
  return postGemini<WrittenEvaluationResponse>('evaluate-written', payload);
}
