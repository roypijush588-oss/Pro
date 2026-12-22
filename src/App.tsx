import React, { useState, useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { AppShell, getTabTitle } from './components/ui/AppShell';
import { StudyHub } from './components/StudyHub';
import { Summarizer } from './components/Summarizer';
import { StudyMode } from './components/StudyMode';
import { HomeworkSolver } from './components/HomeworkSolver';
import { NoteMaker } from './components/NoteMaker';
import { QuestionGenerator } from './components/QuestionGenerator';
import { PracticeGenerator } from './components/PracticeGenerator';
import { RevisionAssistant } from './components/RevisionAssistant';
import { FlashcardsView } from './components/FlashcardsView';
import { ExamBoosterView } from './components/ExamBoosterView';
import { CreateSheet } from './components/CreateSheet';
import { NoteView } from './components/NoteView';
import { HistoryView } from './components/HistoryView';
import { PWAUpdatePrompt } from './components/PWAUpdatePrompt';
import { OfflineBanner } from './components/OfflineBanner';
import { AskProSelection } from './components/liveTutor/AskProSelection';
import { AskProMiniChat } from './components/liveTutor/AskProMiniChat';
import { LiveTutorDock } from './components/liveTutor/LiveTutorDock';
import { LiveTutorProvider } from './contexts/LiveTutorContext';
import { useStore, type Note } from './store/useStore';
import { inferHistoryOrigin } from './lib/historyUtils';
import { setDefaultAiResponseLanguage } from './lib/gemini';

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

function getInitialRoute(): string {
  if (typeof window === 'undefined') {
    return 'home';
  }
  const param = normalizeTab(new URLSearchParams(window.location.search).get('tab'));
  return param ?? 'home';
}

function App() {
  const [activeTab, setActiveTab] = useState<string>(getInitialRoute);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [isCreateSheetOpen, setIsCreateSheetOpen] = useState(false);
  const [historySearchFocusKey, setHistorySearchFocusKey] = useState(0);
  const [settingsOpenKey, setSettingsOpenKey] = useState(0);

  const addNote = useStore((state) => state.addNote);
  const recordStudyActivity = useStore((state) => state.recordStudyActivity);
  const resumeChatSession = useStore((state) => state.resumeChatSession);
  const flashcardSets = useStore((state) => state.flashcardSets);
  const theme = useStore((state) => state.theme);
  const aiLanguage = useStore((state) => state.aiLanguage);
  const toasts = useStore((state) => state.toasts);
  const dismissToast = useStore((state) => state.dismissToast);
  const liveTutorSettings = useStore((state) => state.liveTutorSettings);
  const miniChatState = useStore((state) => state.miniChatState);
  const openAskProMiniChat = useStore((state) => state.openAskProMiniChat);

  useEffect(() => {
    setDefaultAiResponseLanguage(aiLanguage);
  }, [aiLanguage]);

  // Sync Tailwind dark class + meta theme-color with persisted store preference
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

    const applyTheme = () => {
      const isDark = theme === 'dark' || (theme === 'system' && mediaQuery.matches);
      document.documentElement.classList.toggle('dark', isDark);
      const themeColorMeta = document.querySelector('meta[name="theme-color"]');
      if (themeColorMeta) {
        themeColorMeta.setAttribute('content', isDark ? '#09101D' : '#f5f7fb');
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
      setActiveTab(param ?? 'home');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [activeTab]);

  const handleSummaryComplete = (note: Note, options?: { stayOnPage?: boolean }) => {
    addNote(note);
    recordStudyActivity(1);
    setSelectedNoteId(note.id);
    if (!options?.stayOnPage) {
      setActiveTab('note-view');
    }
  };

  const handleTabChange = (tab: string) => {
    setActiveTab(tab);
    setIsCreateSheetOpen(false);
  };

  const handleOpenPracticeTab = () => {
    setActiveTab(flashcardSets.length > 0 && activeTab === 'flashcards' ? 'flashcards' : 'practice');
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

  return (
    <LiveTutorProvider
      activeTab={activeTab}
      activePageTitle={getTabTitle(activeTab)}
      onNavigateToStudy={() => handleTabChange('study')}
    >
      <AppShell
        activeTab={activeTab}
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
        {activeTab === 'new' && (
          <Summarizer
            onSummaryComplete={handleSummaryComplete}
            onOpenNote={(id) => {
              setSelectedNoteId(id);
              setActiveTab('note-view');
            }}
            onOpenFlashcards={() => handleTabChange('flashcards')}
          />
        )}
        {activeTab === 'study' && (
          <StudyMode
            onStartPractice={() => handleTabChange('practice')}
          />
        )}
        {activeTab === 'notemaker' && (
          <NoteMaker onOpenNotes={() => handleTabChange('notes')} />
        )}
        {activeTab === 'questions' && (
          <QuestionGenerator onStartPractice={() => handleTabChange('practice')} />
        )}
        {activeTab === 'practice' && <PracticeGenerator />}
        {activeTab === 'flashcards' && (
          <FlashcardsView onPracticeAsQuiz={() => handleTabChange('exam')} />
        )}
        {activeTab === 'exam' && <ExamBoosterView />}
        {activeTab === 'revision' && (
          <RevisionAssistant onOpenNote={handleOpenHistoryItem} />
        )}
        {activeTab === 'homework' && <HomeworkSolver />}
        {activeTab === 'notes' && (
          <HistoryView
            onSelectNote={handleOpenHistoryItem}
            onResumeChat={handleOpenHistoryItem}
            onCreateNew={() => handleTabChange('new')}
            onStartChat={() => handleTabChange('study')}
            onOpenFlashcards={() => handleTabChange('flashcards')}
            onOpenQuiz={() => handleTabChange('exam')}
            focusSearchSignal={historySearchFocusKey}
          />
        )}
        {activeTab === 'note-view' &&
          (selectedNoteId ? (
            <NoteView
              noteId={selectedNoteId}
              onBack={() => handleTabChange('notes')}
              onResumeChat={handleOpenHistoryItem}
              onOpenFlashcards={() => handleTabChange('flashcards')}
              onOpenQuiz={() => handleTabChange('exam')}
            />
          ) : (
            <HistoryView
              onSelectNote={handleOpenHistoryItem}
              onResumeChat={handleOpenHistoryItem}
              onCreateNew={() => handleTabChange('new')}
              onStartChat={() => handleTabChange('study')}
              onOpenFlashcards={() => handleTabChange('flashcards')}
              onOpenQuiz={() => handleTabChange('exam')}
              focusSearchSignal={historySearchFocusKey}
            />
          ))}
      </AppShell>

      <AskProSelection
        enabled={
          liveTutorSettings.quickDoubt &&
          miniChatState !== 'open' &&
          !isCreateSheetOpen
        }
        pageRoute={activeTab}
        pageTitle={getTabTitle(activeTab)}
        onAskPro={(ctx) => {
          openAskProMiniChat(ctx);
        }}
      />

      <AskProMiniChat
        currentRoute={activeTab}
        currentPageTitle={getTabTitle(activeTab)}
      />

      <LiveTutorDock />

      <CreateSheet
        isOpen={isCreateSheetOpen}
        onClose={() => setIsCreateSheetOpen(false)}
        onSelectTab={handleTabChange}
        onOpenSettings={() => setSettingsOpenKey((k) => k + 1)}
      />

      {/* Action Toasts */}
      <div
        aria-live="polite"
        data-no-capture="true"
        data-no-selection="true"
        className="fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 z-[70] flex flex-col items-center gap-2 pointer-events-none px-4 w-full max-w-md print:hidden"
      >
        <AnimatePresence>
          {toasts.map((toast) => (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              transition={{ duration: 0.18 }}
              className="pointer-events-auto w-full rounded-[12px] bg-[#14213B] dark:bg-[#162038] text-white border border-white/10 dark:border-[#2C3E66] shadow-[0_10px_28px_rgba(16,26,50,0.28)] px-4 py-3 flex items-start gap-3"
            >
              <div className="flex-1 min-w-0">
                <p className="font-display text-xs sm:text-sm font-bold text-white">
                  {toast.title}
                </p>
                {toast.description && (
                  <p className="text-[11px] sm:text-xs text-slate-300 mt-0.5">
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
                    className="mt-2 inline-flex items-center text-xs font-bold text-[#93C5FD] hover:underline"
                  >
                    {toast.actionLabel}
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="p-1 text-slate-400 hover:text-white rounded-lg shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <PWAUpdatePrompt />
    </LiveTutorProvider>
  );
}

export default App;
