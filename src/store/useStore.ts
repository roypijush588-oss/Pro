import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  setDefaultAiResponseLanguage,
  type RetrievedImage,
  type StudyChatAttachment,
  type StudyRoadmap,
  type StudyToolMode,
  type SummaryOptions,
} from '../lib/gemini';
import {
  formatChatTranscriptMarkdown,
  inferHistoryOrigin,
  parseLegacyChatTranscript,
  type HistoryOrigin,
  type PracticeQuestionItem,
} from '../lib/historyUtils';
import type {
  LearningMemoryItem,
  LiveTranscriptMessage,
  LiveTutorSettings,
  QuickDoubtContext,
  VisualRectifyResult,
} from '../types/liveTutor';
import {
  mergeUniqueMemories,
  normalizeMemoryFactKey,
  sanitizeMemoryInput,
} from '../services/memoryService';

export type { HistoryOrigin };

export interface Note {
  id: string;
  title: string;
  originalText: string;
  summary: string;
  date: string;
  folder: string;
  origin?: HistoryOrigin;
  originDetail?: string;
  syncSource?: 'online' | 'synced' | 'local';
  chatMessages?: StudyChatMessage[];
  roadmap?: StudyRoadmap | null;
  practiceQuestions?: PracticeQuestionItem[];
}

export type FlashcardMastery = 'unseen' | 'learning' | 'mastered';

export interface Flashcard {
  id: string;
  question: string;
  answer: string;
  mastery?: FlashcardMastery;
}

export interface FlashcardSet {
  id: string;
  noteId: string;
  title: string;
  cards: Flashcard[];
  updatedAt?: string;
}

export type MockQuestionKind = 'mcq' | 'vsa' | 'sa' | 'la';
export type MockExamMode = 'mcq' | 'mixed' | 'written' | 'custom';

export interface WrittenQuestionEvaluation {
  questionIndex: number;
  awardedMarks: number;
  maxMarks: number;
  status: 'evaluated' | 'pending_review';
  feedback: string;
  missingKeyPoints: string[];
  suggestedImprovement: string;
}

export interface MCQ {
  id?: string;
  kind?: MockQuestionKind;
  question: string;
  options: string[];
  correctAnswer: string;
  modelAnswer?: string;
  explanation: string;
  marks?: number;
  topic?: string;
  difficulty?: 'Easy' | 'Medium' | 'Hard';
}

export interface QuizSet {
  id: string;
  noteId: string;
  title: string;
  questions: MCQ[];
  updatedAt?: string;
  examMode?: MockExamMode;
  totalMarks?: number;
  durationMinutes?: number;
  sourceSummary?: string;
  subjects?: string[];
  requestedCount?: number;
}

export interface SavedPracticeProgress {
  currentIndex: number;
  answers: Record<string, string>;
  submittedIds: string[];
  flaggedIds: string[];
  isFinished: boolean;
  updatedAt: string;
}

const MAX_SAVED_PRACTICE_SESSIONS = 40;

export function sanitizePracticeProgressMap(
  raw: unknown
): Record<string, SavedPracticeProgress> {
  if (!raw || typeof raw !== 'object') return {};
  const entries: Array<[string, SavedPracticeProgress]> = [];

  for (const [sessionId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!sessionId.trim() || !value || typeof value !== 'object') continue;
    const item = value as Record<string, unknown>;
    const answers: Record<string, string> = {};
    if (item.answers && typeof item.answers === 'object') {
      for (const [qId, ans] of Object.entries(item.answers as Record<string, unknown>)) {
        if (qId && typeof ans === 'string') {
          answers[qId] = ans;
        }
      }
    }
    const submittedIds = Array.isArray(item.submittedIds)
      ? Array.from(
          new Set(item.submittedIds.filter((id): id is string => typeof id === 'string' && id.length > 0))
        )
      : [];
    const flaggedIds = Array.isArray(item.flaggedIds)
      ? Array.from(
          new Set(item.flaggedIds.filter((id): id is string => typeof id === 'string' && id.length > 0))
        )
      : [];
    const currentIndex =
      typeof item.currentIndex === 'number' && Number.isFinite(item.currentIndex) && item.currentIndex >= 0
        ? Math.floor(item.currentIndex)
        : 0;
    const isFinished = Boolean(item.isFinished);
    const updatedAt =
      typeof item.updatedAt === 'string' && item.updatedAt ? item.updatedAt : new Date().toISOString();

    entries.push([
      sessionId,
      {
        currentIndex,
        answers,
        submittedIds,
        flaggedIds,
        isFinished,
        updatedAt,
      },
    ]);
  }

  entries.sort((a, b) => b[1].updatedAt.localeCompare(a[1].updatedAt));
  return Object.fromEntries(entries.slice(0, MAX_SAVED_PRACTICE_SESSIONS));
}

export interface SavedExamDraft {
  answers: Record<number, string>;
  flaggedIndices: number[];
  currentQIndex: number;
  secondsRemaining: number;
  elapsedSeconds: number;
  durationMinutes: number;
  updatedAt: string;
}

const MAX_SAVED_EXAM_DRAFTS = 20;

export function sanitizeExamDraftsMap(
  raw: unknown
): Record<string, SavedExamDraft> {
  if (!raw || typeof raw !== 'object') return {};
  const entries: Array<[string, SavedExamDraft]> = [];

  for (const [quizId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!quizId.trim() || !value || typeof value !== 'object') continue;
    const item = value as Record<string, unknown>;
    const answers: Record<number, string> = {};
    if (item.answers && typeof item.answers === 'object') {
      for (const [key, ans] of Object.entries(item.answers as Record<string, unknown>)) {
        const idx = Number(key);
        if (Number.isInteger(idx) && idx >= 0 && typeof ans === 'string') {
          answers[idx] = ans;
        }
      }
    }
    const flaggedIndices = Array.isArray(item.flaggedIndices)
      ? Array.from(
          new Set(
            item.flaggedIndices.filter(
              (n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0
            )
          )
        )
      : [];
    const currentQIndex =
      typeof item.currentQIndex === 'number' && Number.isFinite(item.currentQIndex) && item.currentQIndex >= 0
        ? Math.floor(item.currentQIndex)
        : 0;
    const secondsRemaining =
      typeof item.secondsRemaining === 'number' && Number.isFinite(item.secondsRemaining) && item.secondsRemaining >= 0
        ? Math.floor(item.secondsRemaining)
        : 0;
    const elapsedSeconds =
      typeof item.elapsedSeconds === 'number' && Number.isFinite(item.elapsedSeconds) && item.elapsedSeconds >= 0
        ? Math.floor(item.elapsedSeconds)
        : 0;
    const durationMinutes =
      typeof item.durationMinutes === 'number' && Number.isFinite(item.durationMinutes) && item.durationMinutes > 0
        ? Math.floor(item.durationMinutes)
        : 30;
    const updatedAt =
      typeof item.updatedAt === 'string' && item.updatedAt ? item.updatedAt : new Date().toISOString();

    entries.push([
      quizId,
      {
        answers,
        flaggedIndices,
        currentQIndex,
        secondsRemaining,
        elapsedSeconds,
        durationMinutes,
        updatedAt,
      },
    ]);
  }

  entries.sort((a, b) => b[1].updatedAt.localeCompare(a[1].updatedAt));
  return Object.fromEntries(entries.slice(0, MAX_SAVED_EXAM_DRAFTS));
}

export function normalizePersistedQuizQuestion(raw: unknown, idx: number): MCQ | null {
  if (!raw || typeof raw !== 'object') return null;
  const q = raw as Record<string, unknown>;
  const question = typeof q.question === 'string' ? q.question : '';
  if (!question.trim()) return null;
  const options = Array.isArray(q.options)
    ? q.options.filter((o): o is string => typeof o === 'string')
    : [];
  const rawKind = q.kind;
  const kind: MockQuestionKind =
    rawKind === 'mcq' || rawKind === 'vsa' || rawKind === 'sa' || rawKind === 'la'
      ? rawKind
      : options.length > 0
        ? 'mcq'
        : 'sa';
  const correctAnswer = typeof q.correctAnswer === 'string' ? q.correctAnswer : '';
  const modelAnswer =
    typeof q.modelAnswer === 'string' && q.modelAnswer.trim()
      ? q.modelAnswer
      : kind !== 'mcq'
        ? correctAnswer
        : undefined;
  const explanation = typeof q.explanation === 'string' ? q.explanation : '';
  const rawMarks = typeof q.marks === 'number' && Number.isFinite(q.marks) && q.marks > 0 ? q.marks : undefined;
  const difficulty =
    q.difficulty === 'Easy' || q.difficulty === 'Medium' || q.difficulty === 'Hard'
      ? q.difficulty
      : undefined;
  return {
    ...(typeof q.id === 'string' && q.id ? { id: q.id } : { id: `q-${idx + 1}` }),
    kind,
    question,
    options,
    correctAnswer,
    ...(modelAnswer ? { modelAnswer } : {}),
    explanation,
    ...(rawMarks !== undefined ? { marks: rawMarks } : {}),
    ...(typeof q.topic === 'string' && q.topic ? { topic: q.topic } : {}),
    ...(difficulty ? { difficulty } : {}),
  };
}

export function sanitizePersistedQuizSets(rawList: unknown): QuizSet[] {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter((q): q is QuizSet => Boolean(q && typeof q === 'object'))
    .map((q, index) => {
      const questions = Array.isArray(q.questions)
        ? q.questions
            .map((item, qIdx) => normalizePersistedQuizQuestion(item, qIdx))
            .filter((item): item is MCQ => item !== null)
        : [];
      const examMode: MockExamMode | undefined =
        q.examMode === 'mcq' || q.examMode === 'mixed' || q.examMode === 'written' || q.examMode === 'custom'
          ? q.examMode
          : undefined;
      return {
        id: typeof q.id === 'string' && q.id ? q.id : `quiz-${index}`,
        noteId: typeof q.noteId === 'string' ? q.noteId : '',
        title: typeof q.title === 'string' ? q.title : 'Practice Quiz',
        updatedAt: typeof q.updatedAt === 'string' ? q.updatedAt : undefined,
        questions,
        ...(examMode ? { examMode } : {}),
        ...(typeof q.totalMarks === 'number' && Number.isFinite(q.totalMarks)
          ? { totalMarks: q.totalMarks }
          : {}),
        ...(typeof q.durationMinutes === 'number' && Number.isFinite(q.durationMinutes)
          ? { durationMinutes: q.durationMinutes }
          : {}),
        ...(typeof q.sourceSummary === 'string' && q.sourceSummary
          ? { sourceSummary: q.sourceSummary }
          : {}),
        ...(Array.isArray(q.subjects)
          ? { subjects: q.subjects.filter((s): s is string => typeof s === 'string' && s.length > 0) }
          : {}),
        ...(typeof q.requestedCount === 'number' && Number.isFinite(q.requestedCount)
          ? { requestedCount: q.requestedCount }
          : {}),
      };
    });
}

export interface StudyActivity {
  dailyGoalTarget: number;
  lastActiveDate: string;
  todayCount: number;
  streakDays: number;
}

export function getLocalDateKey(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getYesterdayDateKey(now = new Date()): string {
  const prev = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  return getLocalDateKey(prev);
}

export function getEffectiveStudyActivity(
  activity: StudyActivity,
  now = new Date()
): StudyActivity {
  const today = getLocalDateKey(now);
  const yesterday = getYesterdayDateKey(now);
  if (activity.lastActiveDate === today) {
    return activity;
  }
  return {
    dailyGoalTarget: activity.dailyGoalTarget,
    lastActiveDate: activity.lastActiveDate,
    todayCount: 0,
    streakDays: activity.lastActiveDate === yesterday ? activity.streakDays : 0,
  };
}

export function applyStudyActivityUpdate(
  activity: StudyActivity,
  points = 1,
  now = new Date()
): StudyActivity {
  const safePoints = Math.max(1, Math.round(points));
  const today = getLocalDateKey(now);
  const yesterday = getYesterdayDateKey(now);

  if (activity.lastActiveDate === today) {
    return {
      ...activity,
      todayCount: activity.todayCount + safePoints,
      streakDays: Math.max(1, activity.streakDays),
    };
  }
  if (activity.lastActiveDate === yesterday) {
    return {
      ...activity,
      lastActiveDate: today,
      todayCount: safePoints,
      streakDays: Math.max(1, activity.streakDays + 1),
    };
  }
  return {
    ...activity,
    lastActiveDate: today,
    todayCount: safePoints,
    streakDays: 1,
  };
}

const DEFAULT_STUDY_ACTIVITY: StudyActivity = {
  dailyGoalTarget: 15,
  lastActiveDate: '',
  todayCount: 0,
  streakDays: 0,
};

export interface PendingSummary {
  id: string;
  text: string;
  url: string;
  options: SummaryOptions;
  status: 'pending' | 'syncing' | 'failed';
  error?: string;
}

export type ThemeMode = 'light' | 'dark' | 'system';
export type ToastTone = 'info' | 'success' | 'warning' | 'danger';

export const AI_LANGUAGE_OPTIONS = [
  { value: 'Auto', label: 'Auto (Match prompt)' },
  { value: 'English', label: 'English' },
  { value: 'Bengali', label: 'Bengali (বাংলা)' },
  { value: 'Hindi', label: 'Hindi (हिन्दी)' },
  { value: 'Spanish', label: 'Spanish (Español)' },
  { value: 'French', label: 'French (Français)' },
  { value: 'Arabic', label: 'Arabic (العربية)' },
  { value: 'German', label: 'German (Deutsch)' },
  { value: 'Portuguese', label: 'Portuguese (Português)' },
  { value: 'Japanese', label: 'Japanese (日本語)' },
] as const;

export function normalizeAiLanguage(value: unknown): string {
  if (typeof value !== 'string') return 'Auto';
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 50 || !/^[\p{L}\p{N}\s().-]+$/u.test(trimmed)) {
    return 'Auto';
  }
  return trimmed;
}

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone?: ToastTone;
  actionLabel?: string;
  onAction?: () => void;
}

export interface StudyChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  attachments?: StudyChatAttachment[];
  images?: RetrievedImage[];
  createdAt: number;
  roadmapBefore?: StudyRoadmap | null;
  toolMode?: StudyToolMode;
  visualRectify?: VisualRectifyResult;
  snapshotPreviewUrl?: string;
}

function sanitizeChatMessagesForStorage(messages: StudyChatMessage[]): StudyChatMessage[] {
  return messages.slice(-40).map((msg) => ({
    id: msg.id,
    role: msg.role,
    text: msg.text,
    createdAt: msg.createdAt,
    ...(msg.toolMode ? { toolMode: msg.toolMode } : {}),
    ...(msg.roadmapBefore !== undefined ? { roadmapBefore: msg.roadmapBefore } : {}),
    ...(msg.visualRectify ? { visualRectify: msg.visualRectify } : {}),
    ...(msg.images && msg.images.length > 0 ? { images: msg.images.slice(0, 4) } : {}),
    ...(msg.attachments && msg.attachments.length > 0
      ? {
          attachments: msg.attachments.map((att) => ({
            kind: att.kind,
            ...(att.name ? { name: att.name } : {}),
            ...(att.textContent ? { textContent: att.textContent.slice(0, 4000) } : {}),
          })),
        }
      : {}),
  }));
}

function formatToolOriginDetail(toolMode?: StudyToolMode, roadmap?: StudyRoadmap | null): string {
  if (roadmap && roadmap.steps.length > 0) return 'Guided Roadmap';
  switch (toolMode) {
    case 'roadmap':
      return 'Guided Roadmap';
    case 'quiz':
      return 'Quiz Mode';
    case 'solver':
      return 'Solver Chat';
    case 'explain':
      return 'Concept Explainer';
    default:
      return 'Study Chat';
  }
}

function buildChatHistoryEntry(params: {
  sessionId: string;
  messages: StudyChatMessage[];
  roadmap: StudyRoadmap | null;
  originDetail?: string;
  syncSource?: Note['syncSource'];
}): Note {
  const { sessionId, messages, roadmap, originDetail, syncSource } = params;
  const firstUserMsg = messages.find((m) => m.role === 'user');
  const rawTitle =
    roadmap?.topic ||
    firstUserMsg?.text?.trim() ||
    firstUserMsg?.attachments?.[0]?.name ||
    'Study Chat';
  const title = rawTitle.length > 54 ? `${rawTitle.slice(0, 54).trimEnd()}...` : rawTitle;
  const transcript = formatChatTranscriptMarkdown(messages, roadmap);
  const lastTool = [...messages].reverse().find((m) => m.role === 'user' && m.toolMode)?.toolMode;

  return {
    id: sessionId,
    title,
    originalText: firstUserMsg?.text || 'Study Mode Chat Session',
    summary: transcript,
    date: new Date().toISOString(),
    folder: 'Study Mode',
    origin: 'chat',
    originDetail: originDetail || formatToolOriginDetail(lastTool, roadmap),
    syncSource: syncSource ?? 'online',
    chatMessages: sanitizeChatMessagesForStorage(messages),
    roadmap: roadmap ?? null,
  };
}

const DEFAULT_LIVE_TUTOR_SETTINGS: LiveTutorSettings = {
  quickDoubt: true,
  liveVoice: true,
  screenAwareness: false,
  persistentMemory: true,
  visualExplanations: false,
  screenConsentGranted: false,
};

interface AppState {
  notes: Note[];
  flashcardSets: FlashcardSet[];
  quizSets: QuizSet[];
  practiceProgress: Record<string, SavedPracticeProgress>;
  examDrafts: Record<string, SavedExamDraft>;
  pendingSummaries: PendingSummary[];
  studyChatMessages: StudyChatMessage[];
  studyRoadmap: StudyRoadmap | null;
  activeChatSessionId: string | null;
  activeFlashcardSetId: string | null;
  activeQuizSetId: string | null;
  studyActivity: StudyActivity;
  theme: ThemeMode;
  aiLanguage: string;
  toasts: ToastItem[];
  liveTutorSettings: LiveTutorSettings;
  memories: LearningMemoryItem[];
  pendingMemorySuggestions: LearningMemoryItem[];
  dismissedMemoryFacts: string[];
  lastExtractedTranscriptKey: string;
  activeQuickDoubt: QuickDoubtContext | null;
  miniChatState: 'closed' | 'open' | 'minimized';
  miniChatMessages: LiveTranscriptMessage[];
  liveTranscript: LiveTranscriptMessage[];
  setTheme: (theme: ThemeMode) => void;
  setAiLanguage: (language: string) => void;
  setLiveTutorSetting: <K extends keyof LiveTutorSettings>(
    key: K,
    value: LiveTutorSettings[K]
  ) => void;
  setActiveQuickDoubt: (ctx: QuickDoubtContext | null) => void;
  openAskProMiniChat: (ctx: QuickDoubtContext) => void;
  minimizeAskProMiniChat: () => void;
  reopenAskProMiniChat: () => void;
  dismissAskProMiniChat: () => void;
  addMiniChatMessage: (msg: LiveTranscriptMessage) => void;
  updateMiniChatMessage: (id: string, patch: Partial<LiveTranscriptMessage>) => void;
  clearMiniChatMessages: () => void;
  addLiveTranscriptMessage: (msg: LiveTranscriptMessage) => void;
  updateLiveTranscriptMessage: (id: string, patch: Partial<LiveTranscriptMessage>) => void;
  clearLiveTranscript: () => void;
  setLastExtractedTranscriptKey: (key: string) => void;
  addMemories: (
    items: Array<Partial<LearningMemoryItem> & { fact: string }>,
    options?: { respectDismissed?: boolean }
  ) => number;
  queueMemorySuggestions: (items: Array<Partial<LearningMemoryItem> & { fact: string }>) => void;
  approveMemorySuggestion: (id: string) => void;
  dismissMemorySuggestion: (id: string) => void;
  updateMemory: (id: string, patch: Partial<Pick<LearningMemoryItem, 'fact' | 'subject' | 'topic' | 'type'>>) => void;
  deleteMemory: (id: string) => void;
  clearMemories: () => void;
  touchMemoriesUsed: (ids: string[]) => void;
  setActiveFlashcardSetId: (id: string | null) => void;
  setActiveQuizSetId: (id: string | null) => void;
  recordStudyActivity: (points?: number) => void;
  setDailyGoalTarget: (target: number) => void;
  setStudyChatMessages: (
    updater: StudyChatMessage[] | ((prev: StudyChatMessage[]) => StudyChatMessage[])
  ) => void;
  setStudyRoadmap: (roadmap: StudyRoadmap | null) => void;
  setActiveChatSessionId: (id: string | null) => void;
  clearStudyChatMessages: () => void;
  upsertChatHistory: (params: {
    sessionId: string;
    messages: StudyChatMessage[];
    roadmap: StudyRoadmap | null;
    originDetail?: string;
    syncSource?: Note['syncSource'];
  }) => void;
  resumeChatSession: (noteId: string) => boolean;
  addNote: (note: Note) => void;
  updateNote: (
    id: string,
    summary: string,
    title?: string,
    practiceQuestions?: PracticeQuestionItem[]
  ) => void;
  deleteNote: (id: string) => void;
  restoreNote: (note: Note, index?: number) => void;
  clearLibrary: () => void;
  addFlashcardSet: (set: FlashcardSet) => void;
  deleteFlashcardSet: (id: string) => void;
  restoreFlashcardSet: (set: FlashcardSet, index?: number) => void;
  setFlashcardMastery: (setId: string, cardId: string, mastery: FlashcardMastery) => void;
  resetFlashcardSetMastery: (setId: string) => void;
  addQuizSet: (set: QuizSet) => void;
  deleteQuizSet: (id: string) => void;
  savePracticeProgress: (sessionId: string, progress: SavedPracticeProgress) => void;
  clearPracticeProgress: (sessionId: string) => void;
  saveExamDraft: (quizId: string, draft: SavedExamDraft) => void;
  clearExamDraft: (quizId: string) => void;
  enqueueSummary: (item: Omit<PendingSummary, 'id' | 'status'>) => void;
  updateQueuedSummaryStatus: (id: string, status: PendingSummary['status'], error?: string) => void;
  removeQueuedSummary: (id: string) => void;
  addToast: (toast: Omit<ToastItem, 'id'>, durationMs?: number) => string;
  dismissToast: (id: string) => void;
}

export const useStore = create<AppState>()(
  persist(
    (set, get) => ({
      notes: [],
      flashcardSets: [],
      quizSets: [],
      practiceProgress: {},
      examDrafts: {},
      pendingSummaries: [],
      studyChatMessages: [],
      studyRoadmap: null,
      activeChatSessionId: null,
      activeFlashcardSetId: null,
      activeQuizSetId: null,
      studyActivity: DEFAULT_STUDY_ACTIVITY,
      theme: 'light',
      aiLanguage: 'Auto',
      toasts: [],
      liveTutorSettings: DEFAULT_LIVE_TUTOR_SETTINGS,
      memories: [],
      pendingMemorySuggestions: [],
      dismissedMemoryFacts: [],
      lastExtractedTranscriptKey: '',
      activeQuickDoubt: null,
      miniChatState: 'closed',
      miniChatMessages: [],
      liveTranscript: [],
      setTheme: (theme) => set({ theme }),
      setAiLanguage: (language) => {
        const normalized = normalizeAiLanguage(language);
        setDefaultAiResponseLanguage(normalized);
        set({ aiLanguage: normalized });
      },
      setLiveTutorSetting: (key, value) =>
        set((state) => ({
          liveTutorSettings: {
            ...state.liveTutorSettings,
            [key]: value,
          },
        })),
      setActiveQuickDoubt: (ctx) => set({ activeQuickDoubt: ctx }),
      openAskProMiniChat: (ctx) =>
        set((state) => {
          const isSameContextInstance =
            Boolean(ctx.id) &&
            state.activeQuickDoubt?.id === ctx.id &&
            state.miniChatMessages.length > 0;
          return {
            activeQuickDoubt: ctx,
            miniChatState: 'open',
            miniChatMessages: isSameContextInstance ? state.miniChatMessages : [],
          };
        }),
      minimizeAskProMiniChat: () =>
        set((state) => ({
          miniChatState: state.activeQuickDoubt || state.miniChatMessages.length > 0 ? 'minimized' : 'closed',
        })),
      reopenAskProMiniChat: () => set({ miniChatState: 'open' }),
      dismissAskProMiniChat: () =>
        set({
          miniChatState: 'closed',
          activeQuickDoubt: null,
          miniChatMessages: [],
        }),
      addMiniChatMessage: (msg) =>
        set((state) => ({
          miniChatMessages: [...state.miniChatMessages.slice(-39), msg],
        })),
      updateMiniChatMessage: (id, patch) =>
        set((state) => ({
          miniChatMessages: state.miniChatMessages.map((m) =>
            m.id === id ? { ...m, ...patch } : m
          ),
        })),
      clearMiniChatMessages: () => set({ miniChatMessages: [] }),
      addLiveTranscriptMessage: (msg) =>
        set((state) => ({
          liveTranscript: [...state.liveTranscript.slice(-49), msg],
        })),
      updateLiveTranscriptMessage: (id, patch) =>
        set((state) => ({
          liveTranscript: state.liveTranscript.map((m) =>
            m.id === id ? { ...m, ...patch } : m
          ),
        })),
      clearLiveTranscript: () => set({ liveTranscript: [], lastExtractedTranscriptKey: '' }),
      setLastExtractedTranscriptKey: (key) => set({ lastExtractedTranscriptKey: key }),
      addMemories: (items, options) => {
        const state = get();
        const respectDismissed = Boolean(options?.respectDismissed);
        const existingKeys = new Set(
          state.memories.map((m) => normalizeMemoryFactKey(m.fact))
        );
        const dismissedSet = new Set(state.dismissedMemoryFacts);
        const sanitized = items
          .map((item) => sanitizeMemoryInput({ ...item, userApproved: true }))
          .filter((m) => {
            if (!m.fact) return false;
            const key = normalizeMemoryFactKey(m.fact);
            if (!key) return false;
            if (respectDismissed && dismissedSet.has(key)) return false;
            return true;
          });

        const newlyAddedKeys = new Set<string>();
        for (const item of sanitized) {
          const key = normalizeMemoryFactKey(item.fact);
          if (!existingKeys.has(key)) {
            newlyAddedKeys.add(key);
          }
        }

        const sanitizedKeys = new Set(sanitized.map((m) => normalizeMemoryFactKey(m.fact)));
        set({
          memories: mergeUniqueMemories(state.memories, sanitized),
          pendingMemorySuggestions: state.pendingMemorySuggestions.filter(
            (p) => !sanitizedKeys.has(normalizeMemoryFactKey(p.fact))
          ),
          ...(respectDismissed
            ? {}
            : {
                dismissedMemoryFacts: state.dismissedMemoryFacts.filter(
                  (k) => !sanitizedKeys.has(k)
                ),
              }),
        });
        return newlyAddedKeys.size;
      },
      queueMemorySuggestions: (items) =>
        set((state) => {
          const existingFacts = new Set([
            ...state.memories.map((m) => normalizeMemoryFactKey(m.fact)),
            ...state.pendingMemorySuggestions.map((m) => normalizeMemoryFactKey(m.fact)),
            ...state.dismissedMemoryFacts,
          ]);
          const fresh = items
            .map((item) => sanitizeMemoryInput({ ...item, userApproved: false }))
            .filter((m) => {
              const key = normalizeMemoryFactKey(m.fact);
              return m.fact.length > 0 && key.length > 0 && !existingFacts.has(key);
            });
          return {
            pendingMemorySuggestions: [
              ...fresh,
              ...state.pendingMemorySuggestions,
            ].slice(0, 12),
          };
        }),
      approveMemorySuggestion: (id) =>
        set((state) => {
          const target = state.pendingMemorySuggestions.find((m) => m.id === id);
          if (!target) return state;
          const approved = sanitizeMemoryInput({ ...target, userApproved: true });
          const targetKey = normalizeMemoryFactKey(approved.fact);
          return {
            memories: mergeUniqueMemories(state.memories, [approved]),
            pendingMemorySuggestions: state.pendingMemorySuggestions.filter((m) => m.id !== id),
            dismissedMemoryFacts: state.dismissedMemoryFacts.filter((k) => k !== targetKey),
          };
        }),
      dismissMemorySuggestion: (id) =>
        set((state) => {
          const target = state.pendingMemorySuggestions.find((m) => m.id === id);
          const key = target ? normalizeMemoryFactKey(target.fact) : '';
          return {
            pendingMemorySuggestions: state.pendingMemorySuggestions.filter((m) => m.id !== id),
            dismissedMemoryFacts:
              key && !state.dismissedMemoryFacts.includes(key)
                ? [key, ...state.dismissedMemoryFacts].slice(0, 120)
                : state.dismissedMemoryFacts,
          };
        }),
      updateMemory: (id, patch) =>
        set((state) => ({
          memories: state.memories.map((m) =>
            m.id === id
              ? sanitizeMemoryInput({
                  ...m,
                  ...patch,
                  id: m.id,
                  createdAt: m.createdAt,
                  lastUsedAt: new Date().toISOString(),
                  userApproved: m.userApproved,
                })
              : m
          ),
        })),
      deleteMemory: (id) =>
        set((state) => {
          const target = state.memories.find((m) => m.id === id);
          const key = target ? normalizeMemoryFactKey(target.fact) : '';
          return {
            memories: state.memories.filter((m) => m.id !== id),
            dismissedMemoryFacts:
              key && !state.dismissedMemoryFacts.includes(key)
                ? [key, ...state.dismissedMemoryFacts].slice(0, 120)
                : state.dismissedMemoryFacts,
          };
        }),
      clearMemories: () =>
        set({
          memories: [],
          pendingMemorySuggestions: [],
          dismissedMemoryFacts: [],
        }),
      touchMemoriesUsed: (ids) =>
        set((state) => {
          if (!ids.length) return state;
          const idSet = new Set(ids);
          const now = new Date().toISOString();
          return {
            memories: state.memories.map((m) =>
              idSet.has(m.id) ? { ...m, lastUsedAt: now } : m
            ),
          };
        }),
      setActiveFlashcardSetId: (id) => set({ activeFlashcardSetId: id }),
      setActiveQuizSetId: (id) => set({ activeQuizSetId: id }),
      recordStudyActivity: (points = 1) =>
        set((state) => ({
          studyActivity: applyStudyActivityUpdate(state.studyActivity, points),
        })),
      setDailyGoalTarget: (target) =>
        set((state) => ({
          studyActivity: {
            ...state.studyActivity,
            dailyGoalTarget: Math.min(100, Math.max(5, Math.round(target) || 15)),
          },
        })),
      setStudyChatMessages: (updater) =>
        set((state) => ({
          studyChatMessages:
            typeof updater === 'function' ? updater(state.studyChatMessages) : updater,
        })),
      setStudyRoadmap: (roadmap) => set({ studyRoadmap: roadmap }),
      setActiveChatSessionId: (id) => set({ activeChatSessionId: id }),
      clearStudyChatMessages: () =>
        set({ studyChatMessages: [], studyRoadmap: null, activeChatSessionId: null }),
      upsertChatHistory: ({ sessionId, messages, roadmap, originDetail, syncSource }) => {
        if (!sessionId || messages.length === 0) return;
        const entry = buildChatHistoryEntry({
          sessionId,
          messages,
          roadmap,
          originDetail,
          syncSource,
        });
        set((state) => {
          const existing = state.notes.find((n) => n.id === sessionId);
          if (
            existing &&
            existing.summary === entry.summary &&
            (existing.chatMessages?.length ?? 0) === (entry.chatMessages?.length ?? 0)
          ) {
            return { activeChatSessionId: sessionId };
          }
          const rest = state.notes.filter((n) => n.id !== sessionId);
          return {
            activeChatSessionId: sessionId,
            notes: [entry, ...rest],
          };
        });
      },
      resumeChatSession: (noteId) => {
        const target = get().notes.find((n) => n.id === noteId);
        if (!target) return false;
        const origin = inferHistoryOrigin(target);
        if (origin !== 'chat' && !target.chatMessages?.length) {
          return false;
        }
        const baseTs = Date.parse(target.date) || Date.now();
        const legacyMessages =
          !target.chatMessages?.length && target.summary
            ? parseLegacyChatTranscript(target.summary, baseTs)
            : [];
        const restoredMessages: StudyChatMessage[] =
          target.chatMessages && target.chatMessages.length > 0
            ? target.chatMessages
            : legacyMessages.length > 0
            ? legacyMessages
            : [
                {
                  id: `m-${Date.now()}`,
                  role: 'model',
                  text: target.summary,
                  createdAt: baseTs,
                },
              ];
        set({
          activeChatSessionId: target.id,
          studyChatMessages: restoredMessages,
          studyRoadmap: target.roadmap ?? null,
        });
        return true;
      },
      addNote: (note) =>
        set((state) => {
          const normalized: Note = {
            ...note,
            origin: inferHistoryOrigin(note),
          };
          const existingIdx = state.notes.findIndex((n) => n.id === normalized.id);
          if (existingIdx !== -1) {
            const next = state.notes.filter((n) => n.id !== normalized.id);
            return { notes: [normalized, ...next] };
          }
          return { notes: [normalized, ...state.notes] };
        }),
      updateNote: (id, summary, title, practiceQuestions) =>
        set((state) => ({
          notes: state.notes.map((n) =>
            n.id === id
              ? {
                  ...n,
                  summary,
                  ...(title !== undefined ? { title } : {}),
                  ...(practiceQuestions !== undefined ? { practiceQuestions } : {}),
                }
              : n
          ),
        })),
      deleteNote: (id) =>
        set((state) => {
          const nextProgress = { ...state.practiceProgress };
          delete nextProgress[id];
          return {
            notes: state.notes.filter((n) => n.id !== id),
            practiceProgress: nextProgress,
            activeChatSessionId:
              state.activeChatSessionId === id ? null : state.activeChatSessionId,
          };
        }),
      restoreNote: (note, index) =>
        set((state) => {
          if (state.notes.some((n) => n.id === note.id)) {
            return state;
          }
          const next = [...state.notes];
          if (typeof index === 'number' && index >= 0 && index <= next.length) {
            next.splice(index, 0, note);
          } else {
            next.unshift(note);
          }
          return { notes: next };
        }),
      clearLibrary: () =>
        set({
          notes: [],
          flashcardSets: [],
          quizSets: [],
          practiceProgress: {},
          examDrafts: {},
          pendingSummaries: [],
          activeChatSessionId: null,
          activeFlashcardSetId: null,
          activeQuizSetId: null,
        }),
      savePracticeProgress: (sessionId, progress) =>
        set((state) => {
          if (!sessionId.trim()) return state;
          const next = sanitizePracticeProgressMap({
            ...state.practiceProgress,
            [sessionId]: {
              ...progress,
              updatedAt: progress.updatedAt || new Date().toISOString(),
            },
          });
          return { practiceProgress: next };
        }),
      clearPracticeProgress: (sessionId) =>
        set((state) => {
          if (!sessionId || !(sessionId in state.practiceProgress)) return state;
          const next = { ...state.practiceProgress };
          delete next[sessionId];
          return { practiceProgress: next };
        }),
      saveExamDraft: (quizId, draft) =>
        set((state) => {
          if (!quizId.trim()) return state;
          const next = sanitizeExamDraftsMap({
            ...state.examDrafts,
            [quizId]: {
              ...draft,
              updatedAt: draft.updatedAt || new Date().toISOString(),
            },
          });
          return { examDrafts: next };
        }),
      clearExamDraft: (quizId) =>
        set((state) => {
          if (!quizId || !(quizId in state.examDrafts)) return state;
          const next = { ...state.examDrafts };
          delete next[quizId];
          return { examDrafts: next };
        }),
      addFlashcardSet: (flashcardSet) =>
        set((state) => ({
          flashcardSets: [
            {
              ...flashcardSet,
              updatedAt: flashcardSet.updatedAt ?? new Date().toISOString(),
              cards: flashcardSet.cards.map((card) => ({
                ...card,
                mastery: card.mastery ?? 'unseen',
              })),
            },
            ...state.flashcardSets,
          ],
          activeFlashcardSetId: flashcardSet.id,
        })),
      deleteFlashcardSet: (id) =>
        set((state) => ({
          flashcardSets: state.flashcardSets.filter((s) => s.id !== id),
          activeFlashcardSetId: state.activeFlashcardSetId === id ? null : state.activeFlashcardSetId,
        })),
      restoreFlashcardSet: (flashcardSet, index) =>
        set((state) => {
          if (state.flashcardSets.some((s) => s.id === flashcardSet.id)) {
            return state;
          }
          const next = [...state.flashcardSets];
          if (typeof index === 'number' && index >= 0 && index <= next.length) {
            next.splice(index, 0, flashcardSet);
          } else {
            next.unshift(flashcardSet);
          }
          return { flashcardSets: next };
        }),
      setFlashcardMastery: (setId, cardId, mastery) =>
        set((state) => ({
          flashcardSets: state.flashcardSets.map((s) =>
            s.id === setId
              ? {
                  ...s,
                  updatedAt: new Date().toISOString(),
                  cards: s.cards.map((c) => (c.id === cardId ? { ...c, mastery } : c)),
                }
              : s
          ),
        })),
      resetFlashcardSetMastery: (setId) =>
        set((state) => ({
          flashcardSets: state.flashcardSets.map((s) =>
            s.id === setId
              ? {
                  ...s,
                  updatedAt: new Date().toISOString(),
                  cards: s.cards.map((c) => ({ ...c, mastery: 'unseen' })),
                }
              : s
          ),
        })),
      addQuizSet: (quizSet) =>
        set((state) => ({
          quizSets: [
            {
              ...quizSet,
              updatedAt: quizSet.updatedAt ?? new Date().toISOString(),
            },
            ...state.quizSets,
          ],
          activeQuizSetId: quizSet.id,
        })),
      deleteQuizSet: (id) =>
        set((state) => {
          const nextDrafts = { ...state.examDrafts };
          delete nextDrafts[id];
          return {
            quizSets: state.quizSets.filter((q) => q.id !== id),
            examDrafts: nextDrafts,
            activeQuizSetId: state.activeQuizSetId === id ? null : state.activeQuizSetId,
          };
        }),
      enqueueSummary: (item) =>
        set((state) => ({
          pendingSummaries: [
            ...state.pendingSummaries,
            {
              ...item,
              id: Date.now().toString(),
              status: 'pending',
            },
          ],
        })),
      updateQueuedSummaryStatus: (id, status, error) =>
        set((state) => ({
          pendingSummaries: state.pendingSummaries.map((q) =>
            q.id === id ? { ...q, status, error } : q
          ),
        })),
      removeQueuedSummary: (id) =>
        set((state) => ({
          pendingSummaries: state.pendingSummaries.filter((q) => q.id !== id),
        })),
      addToast: (toast, durationMs = 5000) => {
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        set((state) => ({
          toasts: [...state.toasts.slice(-2), { ...toast, id }],
        }));
        if (durationMs > 0 && typeof window !== 'undefined') {
          window.setTimeout(() => {
            get().dismissToast(id);
          }, durationMs);
        }
        return id;
      },
      dismissToast: (id) =>
        set((state) => ({
          toasts: state.toasts.filter((t) => t.id !== id),
        })),
    }),
    {
      name: 'ai-summary-storage',
      partialize: (state) => ({
        notes: state.notes.map((n) => ({
          ...n,
          ...(n.chatMessages ? { chatMessages: sanitizeChatMessagesForStorage(n.chatMessages) } : {}),
        })),
        flashcardSets: state.flashcardSets,
        quizSets: state.quizSets,
        practiceProgress: state.practiceProgress,
        examDrafts: state.examDrafts,
        pendingSummaries: state.pendingSummaries,
        studyChatMessages: sanitizeChatMessagesForStorage(state.studyChatMessages),
        studyRoadmap: state.studyRoadmap,
        activeChatSessionId: state.activeChatSessionId,
        studyActivity: state.studyActivity,
        theme: state.theme,
        aiLanguage: state.aiLanguage,
        liveTutorSettings: state.liveTutorSettings,
        memories: state.memories,
        pendingMemorySuggestions: [],
        dismissedMemoryFacts: state.dismissedMemoryFacts,
      }),
      merge: (persistedState, currentState) => {
        const persisted = (persistedState ?? {}) as Partial<AppState>;
        const sanitizeMessages = (rawMsgs: unknown): StudyChatMessage[] =>
          Array.isArray(rawMsgs)
            ? rawMsgs
                .filter((m): m is StudyChatMessage => Boolean(m && typeof m === 'object'))
                .map((m, index) => ({
                  id: typeof m.id === 'string' && m.id ? m.id : `msg-${index}`,
                  role: m.role === 'model' ? 'model' : 'user',
                  text: typeof m.text === 'string' ? m.text : '',
                  attachments: Array.isArray(m.attachments)
                    ? m.attachments
                        .filter(
                          (a): a is StudyChatAttachment =>
                            Boolean(a && typeof a === 'object' && (a.kind === 'image' || a.kind === 'pdf' || a.kind === 'text'))
                        )
                        .map((a) => ({
                          kind: a.kind,
                          name: typeof a.name === 'string' ? a.name : undefined,
                          textContent: typeof a.textContent === 'string' ? a.textContent : undefined,
                        }))
                    : undefined,
                  images: Array.isArray(m.images)
                    ? m.images.filter(
                        (img): img is RetrievedImage =>
                          Boolean(img && typeof img === 'object' && typeof img.url === 'string')
                      )
                    : undefined,
                  toolMode: m.toolMode,
                  ...(m.visualRectify && typeof m.visualRectify === 'object'
                    ? { visualRectify: m.visualRectify }
                    : {}),
                  createdAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now(),
                }))
            : [];

        const sanitizePracticeQuestions = (rawQs: unknown): PracticeQuestionItem[] =>
          Array.isArray(rawQs)
            ? rawQs
                .filter((q): q is PracticeQuestionItem =>
                  Boolean(q && typeof q === 'object' && typeof (q as PracticeQuestionItem).text === 'string')
                )
                .map((q, qIdx) => ({
                  id: typeof q.id === 'string' && q.id ? q.id : `pq-${qIdx + 1}`,
                  text: q.text,
                  ...(Array.isArray(q.options)
                    ? {
                        options: q.options.filter((opt): opt is string => typeof opt === 'string'),
                      }
                    : {}),
                  answer: typeof q.answer === 'string' ? q.answer : '',
                  explanation: typeof q.explanation === 'string' ? q.explanation : '',
                  ...(q.difficulty === 'Easy' || q.difficulty === 'Medium' || q.difficulty === 'Hard'
                    ? { difficulty: q.difficulty }
                    : {}),
                  ...(typeof q.topic === 'string' && q.topic ? { topic: q.topic } : {}),
                }))
            : [];

        const safeNotes: Note[] = Array.isArray(persisted.notes)
          ? persisted.notes
              .filter((n): n is Note => Boolean(n && typeof n === 'object'))
              .map((n, index) => {
                const origin = inferHistoryOrigin(n);
                const practiceQuestions = Array.isArray(n.practiceQuestions)
                  ? sanitizePracticeQuestions(n.practiceQuestions)
                  : [];
                return {
                  id: typeof n.id === 'string' && n.id ? n.id : `note-${index}`,
                  title: typeof n.title === 'string' ? n.title : 'Untitled Entry',
                  originalText: typeof n.originalText === 'string' ? n.originalText : '',
                  summary: typeof n.summary === 'string' ? n.summary : '',
                  date: typeof n.date === 'string' && n.date ? n.date : new Date().toISOString(),
                  folder: typeof n.folder === 'string' && n.folder ? n.folder : 'Uncategorized',
                  origin,
                  originDetail: typeof n.originDetail === 'string' ? n.originDetail : undefined,
                  syncSource: n.syncSource,
                  ...(Array.isArray(n.chatMessages) ? { chatMessages: sanitizeMessages(n.chatMessages) } : {}),
                  ...(n.roadmap ? { roadmap: n.roadmap } : {}),
                  ...(practiceQuestions.length > 0 ? { practiceQuestions } : {}),
                };
              })
          : [];
        const safeFlashcardSets: FlashcardSet[] = Array.isArray(persisted.flashcardSets)
          ? persisted.flashcardSets
              .filter((s): s is FlashcardSet => Boolean(s && typeof s === 'object'))
              .map((s, index) => ({
                id: typeof s.id === 'string' && s.id ? s.id : `fc-${index}`,
                noteId: typeof s.noteId === 'string' ? s.noteId : '',
                title: typeof s.title === 'string' ? s.title : 'Flashcards',
                updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : undefined,
                cards: Array.isArray(s.cards)
                  ? s.cards
                      .filter((c): c is Flashcard => Boolean(c && typeof c === 'object'))
                      .map((c, cIdx) => ({
                        id: typeof c.id === 'string' && c.id ? c.id : `card-${index}-${cIdx}`,
                        question: typeof c.question === 'string' ? c.question : '',
                        answer: typeof c.answer === 'string' ? c.answer : '',
                        mastery:
                          c.mastery === 'learning' || c.mastery === 'mastered'
                            ? c.mastery
                            : 'unseen',
                      }))
                  : [],
              }))
          : [];
        const safeQuizSets: QuizSet[] = sanitizePersistedQuizSets(persisted.quizSets);
        const safePracticeProgress = sanitizePracticeProgressMap(persisted.practiceProgress);
        const safeExamDrafts = sanitizeExamDraftsMap(persisted.examDrafts);
        const safeStudyChatMessages = sanitizeMessages(persisted.studyChatMessages);
        const rawRoadmap = persisted.studyRoadmap;
        const safeStudyRoadmap: StudyRoadmap | null =
          rawRoadmap &&
          typeof rawRoadmap === 'object' &&
          typeof rawRoadmap.topic === 'string' &&
          Array.isArray(rawRoadmap.steps) &&
          rawRoadmap.steps.length > 0
            ? {
                topic: rawRoadmap.topic,
                steps: rawRoadmap.steps
                  .filter((s) => Boolean(s && typeof s === 'object' && typeof s.title === 'string'))
                  .map((s, idx) => ({
                    id: typeof s.id === 'string' && s.id ? s.id : `step-${idx + 1}`,
                    title: s.title,
                    ...(typeof s.summary === 'string' && s.summary ? { summary: s.summary } : {}),
                    status:
                      s.status === 'completed' || s.status === 'in_progress' || s.status === 'pending'
                        ? s.status
                        : 'pending',
                  })),
                currentStepIndex:
                  typeof rawRoadmap.currentStepIndex === 'number' &&
                  Number.isInteger(rawRoadmap.currentStepIndex) &&
                  rawRoadmap.currentStepIndex >= 0
                    ? Math.min(rawRoadmap.currentStepIndex, rawRoadmap.steps.length - 1)
                    : 0,
              }
            : null;
        let safeActiveChatSessionId =
          typeof persisted.activeChatSessionId === 'string' && persisted.activeChatSessionId
            ? persisted.activeChatSessionId
            : null;

        // Ensure an active pre-existing Study Mode session also appears in History
        let mergedNotes = safeNotes;
        if (safeStudyChatMessages.length > 0 && !safeActiveChatSessionId) {
          const seededId = `chat-${safeStudyChatMessages[0]?.createdAt || Date.now()}`;
          safeActiveChatSessionId = seededId;
          if (!mergedNotes.some((n) => n.id === seededId)) {
            mergedNotes = [
              buildChatHistoryEntry({
                sessionId: seededId,
                messages: safeStudyChatMessages,
                roadmap: safeStudyRoadmap,
              }),
              ...mergedNotes,
            ];
          }
        }

        const rawActivity = persisted.studyActivity;
        const safeStudyActivity: StudyActivity =
          rawActivity && typeof rawActivity === 'object'
            ? {
                dailyGoalTarget:
                  typeof rawActivity.dailyGoalTarget === 'number' && rawActivity.dailyGoalTarget >= 5
                    ? Math.min(100, Math.round(rawActivity.dailyGoalTarget))
                    : 15,
                lastActiveDate:
                  typeof rawActivity.lastActiveDate === 'string' ? rawActivity.lastActiveDate : '',
                todayCount:
                  typeof rawActivity.todayCount === 'number' && rawActivity.todayCount >= 0
                    ? Math.round(rawActivity.todayCount)
                    : 0,
                streakDays:
                  typeof rawActivity.streakDays === 'number' && rawActivity.streakDays >= 0
                    ? Math.round(rawActivity.streakDays)
                    : 0,
              }
            : DEFAULT_STUDY_ACTIVITY;

        const safeTheme: ThemeMode =
          persisted.theme === 'dark' || persisted.theme === 'system' || persisted.theme === 'light'
            ? persisted.theme
            : 'light';
        const safeAiLanguage = normalizeAiLanguage(persisted.aiLanguage);
        setDefaultAiResponseLanguage(safeAiLanguage);

        const rawTutorSettings = (persisted.liveTutorSettings ?? {}) as Partial<LiveTutorSettings>;
        const safeLiveTutorSettings: LiveTutorSettings = {
          quickDoubt:
            typeof rawTutorSettings.quickDoubt === 'boolean'
              ? rawTutorSettings.quickDoubt
              : DEFAULT_LIVE_TUTOR_SETTINGS.quickDoubt,
          liveVoice:
            typeof rawTutorSettings.liveVoice === 'boolean'
              ? rawTutorSettings.liveVoice
              : DEFAULT_LIVE_TUTOR_SETTINGS.liveVoice,
          screenAwareness:
            typeof rawTutorSettings.screenAwareness === 'boolean'
              ? rawTutorSettings.screenAwareness
              : DEFAULT_LIVE_TUTOR_SETTINGS.screenAwareness,
          persistentMemory:
            typeof rawTutorSettings.persistentMemory === 'boolean'
              ? rawTutorSettings.persistentMemory
              : DEFAULT_LIVE_TUTOR_SETTINGS.persistentMemory,
          visualExplanations: false,
          screenConsentGranted:
            typeof rawTutorSettings.screenConsentGranted === 'boolean'
              ? rawTutorSettings.screenConsentGranted
              : false,
        };

        const safeMemories: LearningMemoryItem[] = Array.isArray(persisted.memories)
          ? persisted.memories
              .filter((m): m is LearningMemoryItem => Boolean(m && typeof m === 'object' && typeof m.fact === 'string'))
              .map((m) => sanitizeMemoryInput({ ...m, userApproved: Boolean(m.userApproved) }))
              .filter((m) => m.fact.length > 0)
          : [];

        const safeDismissedFacts: string[] = Array.isArray(persisted.dismissedMemoryFacts)
          ? persisted.dismissedMemoryFacts
              .filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
              .slice(0, 120)
          : [];

        return {
          ...currentState,
          ...persisted,
          notes: mergedNotes,
          flashcardSets: safeFlashcardSets,
          quizSets: safeQuizSets,
          practiceProgress: safePracticeProgress,
          examDrafts: safeExamDrafts,
          pendingSummaries: Array.isArray(persisted.pendingSummaries) ? persisted.pendingSummaries : [],
          studyChatMessages: safeStudyChatMessages,
          studyRoadmap: safeStudyRoadmap && safeStudyRoadmap.steps.length > 0 ? safeStudyRoadmap : null,
          activeChatSessionId: safeActiveChatSessionId,
          activeFlashcardSetId: null,
          activeQuizSetId: null,
          studyActivity: safeStudyActivity,
          theme: safeTheme,
          aiLanguage: safeAiLanguage,
          liveTutorSettings: safeLiveTutorSettings,
          memories: safeMemories,
          pendingMemorySuggestions: [],
          dismissedMemoryFacts: safeDismissedFacts,
          lastExtractedTranscriptKey: '',
          activeQuickDoubt: null,
          miniChatState: 'closed',
          miniChatMessages: [],
          liveTranscript: [],
          toasts: [],
        };
      },
    }
  )
);


