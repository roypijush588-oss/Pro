import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  RetrievedImage,
  StudyChatAttachment,
  StudyRoadmap,
  StudyToolMode,
  SummaryOptions,
} from '../lib/gemini';

export interface Note {
  id: string;
  title: string;
  originalText: string;
  summary: string;
  date: string;
  folder: string;
  syncSource?: 'online' | 'synced' | 'local';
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

interface AppState {
  notes: Note[];
  flashcardSets: FlashcardSet[];
  quizSets: QuizSet[];
  pendingSummaries: PendingSummary[];
  studyChatMessages: StudyChatMessage[];
  studyRoadmap: StudyRoadmap | null;
  theme: ThemeMode;
  toasts: ToastItem[];
  setTheme: (theme: ThemeMode) => void;
  setStudyChatMessages: (
    updater: StudyChatMessage[] | ((prev: StudyChatMessage[]) => StudyChatMessage[])
  ) => void;
  setStudyRoadmap: (roadmap: StudyRoadmap | null) => void;
  clearStudyChatMessages: () => void;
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
      theme: 'light',
      toasts: [],
      setTheme: (theme) => set({ theme }),
      setStudyChatMessages: (updater) =>
        set((state) => ({
          studyChatMessages:
            typeof updater === 'function' ? updater(state.studyChatMessages) : updater,
        })),
      setStudyRoadmap: (roadmap) => set({ studyRoadmap: roadmap }),
      clearStudyChatMessages: () => set({ studyChatMessages: [], studyRoadmap: null }),
      addNote: (note) => set((state) => ({ notes: [note, ...state.notes] })),
      updateNote: (id, summary) =>
        set((state) => ({
          notes: state.notes.map((n) => (n.id === id ? { ...n, summary } : n)),
        })),
      deleteNote: (id) => set((state) => ({ notes: state.notes.filter(n => n.id !== id) })),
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
        notes: state.notes,
        flashcardSets: state.flashcardSets,
        quizSets: state.quizSets,
        pendingSummaries: state.pendingSummaries,
        studyChatMessages: state.studyChatMessages.slice(-40).map((msg) => ({
          ...msg,
          attachments: msg.attachments?.map((att) => ({
            kind: att.kind,
            name: att.name,
            ...(att.textContent ? { textContent: att.textContent.slice(0, 4000) } : {}),
          })),
        })),
        studyRoadmap: state.studyRoadmap,
        theme: state.theme,
      }),
      merge: (persistedState, currentState) => {
        const persisted = (persistedState ?? {}) as Partial<AppState>;
        const safeNotes: Note[] = Array.isArray(persisted.notes)
          ? persisted.notes
              .filter((n): n is Note => Boolean(n && typeof n === 'object'))
              .map((n, index) => ({
                id: typeof n.id === 'string' && n.id ? n.id : `note-${index}`,
                title: typeof n.title === 'string' ? n.title : 'Untitled Note',
                originalText: typeof n.originalText === 'string' ? n.originalText : '',
                summary: typeof n.summary === 'string' ? n.summary : '',
                date: typeof n.date === 'string' && n.date ? n.date : new Date().toISOString(),
                folder: typeof n.folder === 'string' && n.folder ? n.folder : 'Uncategorized',
                syncSource: n.syncSource,
              }))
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
        const safeStudyChatMessages: StudyChatMessage[] = Array.isArray(persisted.studyChatMessages)
          ? persisted.studyChatMessages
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
                createdAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now(),
              }))
          : [];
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
        const safeTheme: ThemeMode =
          persisted.theme === 'dark' || persisted.theme === 'system' || persisted.theme === 'light'
            ? persisted.theme
            : 'light';
        return {
          ...currentState,
          ...persisted,
          notes: safeNotes,
          flashcardSets: safeFlashcardSets,
          quizSets: safeQuizSets,
          pendingSummaries: Array.isArray(persisted.pendingSummaries) ? persisted.pendingSummaries : [],
          studyChatMessages: safeStudyChatMessages,
          studyRoadmap: safeStudyRoadmap && safeStudyRoadmap.steps.length > 0 ? safeStudyRoadmap : null,
          theme: safeTheme,
          toasts: [],
        };
      },
    }
  )
);
