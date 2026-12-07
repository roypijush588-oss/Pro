import React, { useState, useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { AppShell } from './components/ui/AppShell';
import { StudyHub } from './components/StudyHub';
import { Summarizer } from './components/Summarizer';
import { StudyMode } from './components/StudyMode';
import { HomeworkSolver } from './components/HomeworkSolver';
import { NoteMaker } from './components/NoteMaker';
import { QuestionGenerator } from './components/QuestionGenerator';
import { RevisionAssistant } from './components/RevisionAssistant';
import { PracticeHub, type PracticeSubTab } from './components/PracticeHub';
import { CreateSheet } from './components/CreateSheet';
import { NoteView } from './components/NoteView';
import { HistoryView } from './components/HistoryView';
import { PWAUpdatePrompt } from './components/PWAUpdatePrompt';
import { OfflineBanner } from './components/OfflineBanner';
import { useStore, type Note } from './store/useStore';
import { inferHistoryOrigin } from './lib/historyUtils';

const VALID_TABS = new Set([
  'home',
  'new',
  'study',
  'notemaker',
  'questions',
  'practice',
  'revision',
  'homework',
  'notes',
  'history',
  'flashcards',
  'exam',
]);

function normalizeTab(tab: string | null): string | null {
  if (!tab) return null;
  if (tab === 'history') return 'notes';
  return VALID_TABS.has(tab) ? tab : null;
}

function getInitialRoute(): { tab: string; practiceSubTab: PracticeSubTab } {
  if (typeof window === 'undefined') {
    return { tab: 'home', practiceSubTab: 'practice' };
  }
  const param = normalizeTab(new URLSearchParams(window.location.search).get('tab'));
  if (param === 'exam') {
    return { tab: 'practice', practiceSubTab: 'quiz' };
  }
  if (param === 'flashcards') {
    return { tab: 'practice', practiceSubTab: 'flashcards' };
  }
  return { tab: param ?? 'home', practiceSubTab: 'practice' };
}

function App() {
  const initialRoute = getInitialRoute();
  const [activeTab, setActiveTab] = useState(initialRoute.tab);
  const [practiceSubTab, setPracticeSubTab] = useState<PracticeSubTab>(
    initialRoute.practiceSubTab
  );
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [isCreateSheetOpen, setIsCreateSheetOpen] = useState(false);
  const [historySearchFocusKey, setHistorySearchFocusKey] = useState(0);
  const [settingsOpenKey, setSettingsOpenKey] = useState(0);

  const addNote = useStore((state) => state.addNote);
  const recordStudyActivity = useStore((state) => state.recordStudyActivity);
  const resumeChatSession = useStore((state) => state.resumeChatSession);
  const flashcardSets = useStore((state) => state.flashcardSets);
  const theme = useStore((state) => state.theme);
  const toasts = useStore((state) => state.toasts);
  const dismissToast = useStore((state) => state.dismissToast);

  // Sync Tailwind dark class + meta theme-color with persisted store preference
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

    const applyTheme = () => {
      const isDark = theme === 'dark' || (theme === 'system' && mediaQuery.matches);
      document.documentElement.classList.toggle('dark', isDark);
      const themeColorMeta = document.querySelector('meta[name="theme-color"]');
      if (themeColorMeta) {
        themeColorMeta.setAttribute('content', isDark ? '#09101D' : '#F8FAFC');
      }
    };

    applyTheme();
    if (theme === 'system') {
      mediaQuery.addEventListener('change', applyTheme);
      return () => mediaQuery.removeEventListener('change', applyTheme);
    }
  }, [theme]);

  useEffect(() => {
    const handlePopState = () => {
      const param = normalizeTab(new URLSearchParams(window.location.search).get('tab'));
      if (!param) return;
      if (param === 'exam') {
        setActiveTab('practice');
        setPracticeSubTab('quiz');
      } else if (param === 'flashcards') {
        setActiveTab('practice');
        setPracticeSubTab('flashcards');
      } else {
        setActiveTab(param);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleSummaryComplete = (note: Note) => {
    addNote(note);
    recordStudyActivity(1);
    setSelectedNoteId(note.id);
    setActiveTab('note-view');
  };

  const handleTabChange = (tab: string) => {
    if (tab === 'exam') {
      setPracticeSubTab('quiz');
      setActiveTab('practice');
    } else if (tab === 'flashcards') {
      setPracticeSubTab('flashcards');
      setActiveTab('practice');
    } else if (tab === 'practice') {
      setPracticeSubTab('practice');
      setActiveTab('practice');
    } else {
      setActiveTab(tab);
    }
    setIsCreateSheetOpen(false);
  };

  const handleOpenPracticeTab = () => {
    setPracticeSubTab(flashcardSets.length > 0 ? 'flashcards' : 'practice');
    setActiveTab('practice');
    setIsCreateSheetOpen(false);
  };

  const handleSearchHistory = () => {
    setHistorySearchFocusKey((k) => k + 1);
    setActiveTab('notes');
    setIsCreateSheetOpen(false);
  };

  const handleOpenHistoryItem = (id: string) => {
    const target = useStore.getState().notes.find((n) => n.id === id);
    if (
      target &&
      (inferHistoryOrigin(target) === 'chat' || (target.chatMessages && target.chatMessages.length > 0)) &&
      resumeChatSession(id)
    ) {
      setActiveTab('study');
      return;
    }
    setSelectedNoteId(id);
    setActiveTab('note-view');
  };

  const appShellActiveTab =
    activeTab === 'practice'
      ? practiceSubTab === 'quiz'
        ? 'exam'
        : practiceSubTab === 'flashcards'
          ? 'flashcards'
          : 'practice'
      : activeTab;

  return (
    <>
      <AppShell
        activeTab={appShellActiveTab}
        onTabChange={handleTabChange}
        onSelectNote={handleOpenHistoryItem}
        onOpenCreateSheet={() => setIsCreateSheetOpen(true)}
        onOpenPracticeTab={handleOpenPracticeTab}
        onSearchHistory={handleSearchHistory}
        openSettingsSignal={settingsOpenKey}
        topBanner={<OfflineBanner />}
      >
        {activeTab === 'home' && (
          <StudyHub
            onNavigate={handleTabChange}
            onOpenNote={handleOpenHistoryItem}
            onResumeChat={handleOpenHistoryItem}
          />
        )}
        {activeTab === 'new' && <Summarizer onSummaryComplete={handleSummaryComplete} />}
        {activeTab === 'study' && (
          <StudyMode
            onStartPractice={() => handleTabChange('practice')}
            onOpenFlashcards={() => handleTabChange('flashcards')}
            onOpenQuiz={() => handleTabChange('exam')}
          />
        )}
        {activeTab === 'notemaker' && <NoteMaker />}
        {activeTab === 'questions' && (
          <QuestionGenerator onStartPractice={() => handleTabChange('practice')} />
        )}
        {activeTab === 'practice' && (
          <PracticeHub
            activeSubTab={practiceSubTab}
            onSubTabChange={setPracticeSubTab}
          />
        )}
        {activeTab === 'revision' && <RevisionAssistant />}
        {activeTab === 'homework' && <HomeworkSolver />}
        {activeTab === 'notes' && (
          <HistoryView
            onSelectNote={handleOpenHistoryItem}
            onResumeChat={handleOpenHistoryItem}
            onCreateNew={() => handleTabChange('new')}
            onStartChat={() => handleTabChange('study')}
            focusSearchSignal={historySearchFocusKey}
          />
        )}
        {activeTab === 'note-view' && selectedNoteId && (
          <NoteView
            noteId={selectedNoteId}
            onBack={() => handleTabChange('notes')}
            onResumeChat={handleOpenHistoryItem}
            onOpenFlashcards={() => handleTabChange('flashcards')}
            onOpenQuiz={() => handleTabChange('exam')}
          />
        )}
      </AppShell>

      <CreateSheet
        isOpen={isCreateSheetOpen}
        onClose={() => setIsCreateSheetOpen(false)}
        onSelectTab={handleTabChange}
        onOpenSettings={() => setSettingsOpenKey((k) => k + 1)}
      />

      {/* Action Toasts */}
      <div
        aria-live="polite"
        className="fixed top-4 right-4 left-4 sm:left-auto sm:max-w-sm z-[70] flex flex-col gap-2 pointer-events-none print:hidden"
      >
        <AnimatePresence>
          {toasts.map((toast) => (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: -10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.98 }}
              transition={{ duration: 0.18 }}
              className="pointer-events-auto rounded-2xl bg-white dark:bg-[#162038] border border-[#E5E7EB] dark:border-[#2C3E66] shadow-xl px-4 py-3 flex items-start gap-3"
            >
              <div className="flex-1 min-w-0">
                <p className="font-display text-sm font-semibold text-[#111827] dark:text-white">
                  {toast.title}
                </p>
                {toast.description && (
                  <p className="text-xs text-[#64748B] dark:text-slate-300 mt-0.5">
                    {toast.description}
                  </p>
                )}
                {toast.actionLabel && toast.onAction && (
                  <button
                    type="button"
                    onClick={() => {
                      toast.onAction?.();
                      dismissToast(toast.id);
                    }}
                    className="mt-2 inline-flex items-center text-xs font-semibold text-[#2563EB] dark:text-blue-400 hover:underline"
                  >
                    {toast.actionLabel}
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="p-1 text-[#64748B] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white rounded-lg shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <PWAUpdatePrompt />
    </>
  );
}

export default App;
