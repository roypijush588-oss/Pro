import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { SummaryOptions } from '../lib/gemini';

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

interface AppState {
  notes: Note[];
  flashcardSets: FlashcardSet[];
  quizSets: QuizSet[];
  pendingSummaries: PendingSummary[];
  addNote: (note: Note) => void;
  updateNote: (id: string, summary: string) => void;
  deleteNote: (id: string) => void;
  addFlashcardSet: (set: FlashcardSet) => void;
  addQuizSet: (set: QuizSet) => void;
  enqueueSummary: (item: Omit<PendingSummary, 'id' | 'status'>) => void;
  updateQueuedSummaryStatus: (id: string, status: PendingSummary['status'], error?: string) => void;
  removeQueuedSummary: (id: string) => void;
}

export const useStore = create<AppState>()(
  persist(
    (set) => ({
      notes: [],
      flashcardSets: [],
      quizSets: [],
      pendingSummaries: [],
      addNote: (note) => set((state) => ({ notes: [note, ...state.notes] })),
      updateNote: (id, summary) =>
        set((state) => ({
          notes: state.notes.map((n) => (n.id === id ? { ...n, summary } : n)),
        })),
      deleteNote: (id) => set((state) => ({ notes: state.notes.filter(n => n.id !== id) })),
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
    }),
    {
      name: 'ai-summary-storage',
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
        return {
          ...currentState,
          ...persisted,
          notes: safeNotes,
          flashcardSets: safeFlashcardSets,
          quizSets: safeQuizSets,
          pendingSummaries: Array.isArray(persisted.pendingSummaries) ? persisted.pendingSummaries : [],
        };
      },
    }
  )
);
