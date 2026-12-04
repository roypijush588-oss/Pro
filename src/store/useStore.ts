import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  RetrievedImage,
  StudyChatAttachment,
  StudyRoadmap,
  StudyToolMode,
  SummaryOptions,
} from '../lib/gemini';
import {
  formatChatTranscriptMarkdown,
  inferHistoryOrigin,
  parseLegacyChatTranscript,
  type HistoryOrigin,
} from '../lib/historyUtils';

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
}

export interface Flashcard {
  id: string;
  question: string;
  answer: string;
}

export interface FlashcardSet {
  id: string;
  noteId: string;
  title: string;
  cards: Flashcard[];
}

export interface MCQ {
  question: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
}

export interface QuizSet {
  id: string;
  noteId: string;
  title: string;
  questions: MCQ[];
}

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
}

function sanitizeChatMessagesForStorage(messages: StudyChatMessage[]): StudyChatMessage[] {
  return messages.slice(-40).map((msg) => ({
    id: msg.id,
    role: msg.role,
    text: msg.text,
    createdAt: msg.createdAt,
    ...(msg.toolMode ? { toolMode: msg.toolMode } : {}),
    ...(msg.roadmapBefore !== undefined ? { roadmapBefore: msg.roadmapBefore } : {}),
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

interface AppState {
  notes: Note[];
  flashcardSets: FlashcardSet[];
  quizSets: QuizSet[];
  pendingSummaries: PendingSummary[];
  studyChatMessages: StudyChatMessage[];
  studyRoadmap: StudyRoadmap | null;
  activeChatSessionId: string | null;
  theme: ThemeMode;
  toasts: ToastItem[];
  setTheme: (theme: ThemeMode) => void;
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
  updateNote: (id: string, summary: string) => void;
  deleteNote: (id: string) => void;
  restoreNote: (note: Note, index?: number) => void;
  clearLibrary: () => void;
  addFlashcardSet: (set: FlashcardSet) => void;
  addQuizSet: (set: QuizSet) => void;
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
      pendingSummaries: [],
      studyChatMessages: [],
      studyRoadmap: null,
      activeChatSessionId: null,
      theme: 'light',
      toasts: [],
      setTheme: (theme) => set({ theme }),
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
      updateNote: (id, summary) =>
        set((state) => ({
          notes: state.notes.map((n) => (n.id === id ? { ...n, summary } : n)),
        })),
      deleteNote: (id) =>
        set((state) => ({
          notes: state.notes.filter((n) => n.id !== id),
          activeChatSessionId:
            state.activeChatSessionId === id ? null : state.activeChatSessionId,
        })),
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
          pendingSummaries: [],
          activeChatSessionId: null,
        }),
      addFlashcardSet: (flashcardSet) => set((state) => ({ flashcardSets: [flashcardSet, ...state.flashcardSets] })),
      addQuizSet: (quizSet) => set((state) => ({ quizSets: [quizSet, ...state.quizSets] })),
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
        pendingSummaries: state.pendingSummaries,
        studyChatMessages: sanitizeChatMessagesForStorage(state.studyChatMessages),
        studyRoadmap: state.studyRoadmap,
        activeChatSessionId: state.activeChatSessionId,
        theme: state.theme,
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
                  createdAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now(),
                }))
            : [];

        const safeNotes: Note[] = Array.isArray(persisted.notes)
          ? persisted.notes
              .filter((n): n is Note => Boolean(n && typeof n === 'object'))
              .map((n, index) => {
                const origin = inferHistoryOrigin(n);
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
                cards: Array.isArray(s.cards) ? s.cards : [],
              }))
          : [];
        const safeQuizSets: QuizSet[] = Array.isArray(persisted.quizSets)
          ? persisted.quizSets
              .filter((q): q is QuizSet => Boolean(q && typeof q === 'object'))
              .map((q, index) => ({
                id: typeof q.id === 'string' && q.id ? q.id : `quiz-${index}`,
                noteId: typeof q.noteId === 'string' ? q.noteId : '',
                title: typeof q.title === 'string' ? q.title : 'Practice Quiz',
                questions: Array.isArray(q.questions) ? q.questions : [],
              }))
          : [];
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

        const safeTheme: ThemeMode =
          persisted.theme === 'dark' || persisted.theme === 'system' || persisted.theme === 'light'
            ? persisted.theme
            : 'light';
        return {
          ...currentState,
          ...persisted,
          notes: mergedNotes,
          flashcardSets: safeFlashcardSets,
          quizSets: safeQuizSets,
          pendingSummaries: Array.isArray(persisted.pendingSummaries) ? persisted.pendingSummaries : [],
          studyChatMessages: safeStudyChatMessages,
          studyRoadmap: safeStudyRoadmap && safeStudyRoadmap.steps.length > 0 ? safeStudyRoadmap : null,
          activeChatSessionId: safeActiveChatSessionId,
          theme: safeTheme,
          toasts: [],
        };
      },
    }
  )
);

