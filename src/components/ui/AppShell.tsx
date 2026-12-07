import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  BookOpen,
  BrainCircuit,
  FileText,
  GraduationCap,
  HelpCircle,
  History as HistoryIcon,
  Home,
  LayoutGrid,
  ListChecks,
  MessageSquare,
  Minus,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  Sun,
  Target,
  Trash2,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { ThemeMode, useStore } from '../../store/useStore';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { inferHistoryOrigin } from '../../lib/historyUtils';
import { renderOriginIcon } from '../HistoryView';
import { PWAInstallButton } from '../PWAInstallButton';
import { BottomSheet, ConfirmDialog } from './Modal';
import { SegmentedControl } from './SegmentedControl';
import { ToolShortcut } from './ToolShortcut';
import { StatusPill } from './StatusIndicator';

export type NavTabId =
  | 'home'
  | 'new'
  | 'study'
  | 'notemaker'
  | 'questions'
  | 'practice'
  | 'revision'
  | 'homework'
  | 'notes'
  | 'flashcards'
  | 'exam'
  | 'note-view';

interface NavItemConfig {
  id: Exclude<NavTabId, 'note-view'>;
  label: string;
  shortLabel: string;
  description: string;
  group: 'Workspace' | 'Learn & Solve' | 'Practice & Revise' | 'Library';
  icon: React.ComponentType<{ className?: string }>;
}

export const NAV_ITEMS: NavItemConfig[] = [
  {
    id: 'home',
    label: 'Home',
    shortLabel: 'Home',
    description: 'Daily mastery goal and recent topics',
    group: 'Workspace',
    icon: Home,
  },
  {
    id: 'study',
    label: 'Study Chat',
    shortLabel: 'Study',
    description: 'Interactive tutor with visual diagrams & roadmaps',
    group: 'Workspace',
    icon: MessageSquare,
  },
  {
    id: 'new',
    label: 'Scan & Summarize',
    shortLabel: 'Create',
    description: 'Summarize text, textbook photos, or links',
    group: 'Learn & Solve',
    icon: Plus,
  },
  {
    id: 'notemaker',
    label: 'Create Notes',
    shortLabel: 'Notes',
    description: 'Convert chapters into structured study notes',
    group: 'Learn & Solve',
    icon: FileText,
  },
  {
    id: 'homework',
    label: 'Homework Solver',
    shortLabel: 'Solve',
    description: 'Step-by-step solutions for questions',
    group: 'Learn & Solve',
    icon: BookOpen,
  },
  {
    id: 'flashcards',
    label: 'Flashcards',
    shortLabel: 'Cards',
    description: 'Swipeable 3D decks with mastery tracking',
    group: 'Practice & Revise',
    icon: BrainCircuit,
  },
  {
    id: 'practice',
    label: 'Practice Drills',
    shortLabel: 'Practice',
    description: 'Interactive timed-style test session',
    group: 'Practice & Revise',
    icon: ListChecks,
  },
  {
    id: 'exam',
    label: 'Exam Quiz',
    shortLabel: 'Quiz',
    description: 'Generate MCQs from your saved notes',
    group: 'Practice & Revise',
    icon: GraduationCap,
  },
  {
    id: 'questions',
    label: 'Question Bank',
    shortLabel: 'Questions',
    description: 'MCQ, VSA, SA, and LA exam questions',
    group: 'Practice & Revise',
    icon: HelpCircle,
  },
  {
    id: 'revision',
    label: 'Quick Revision',
    shortLabel: 'Revision',
    description: 'Key facts, formulas, and fast recap',
    group: 'Practice & Revise',
    icon: Zap,
  },
  {
    id: 'notes',
    label: 'History',
    shortLabel: 'History',
    description: 'Browse chats, summaries, questions, and study notes',
    group: 'Library',
    icon: HistoryIcon,
  },
];

const NAV_GROUPS: NavItemConfig['group'][] = [
  'Workspace',
  'Learn & Solve',
  'Practice & Revise',
  'Library',
];

function getTabTitle(tab: string): string {
  if (tab === 'note-view') return 'History Item';
  return NAV_ITEMS.find((item) => item.id === tab)?.label ?? 'PRO';
}

interface AppShellProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
  onSelectNote: (noteId: string) => void;
  onOpenCreateSheet: () => void;
  onOpenPracticeTab?: () => void;
  onSearchHistory?: () => void;
  openSettingsSignal?: number;
  topBanner?: React.ReactNode;
  children: React.ReactNode;
}

export function AppShell({
  activeTab,
  onTabChange,
  onSelectNote,
  onOpenCreateSheet,
  onOpenPracticeTab,
  onSearchHistory,
  openSettingsSignal,
  topBanner,
  children,
}: AppShellProps) {
  const {
    notes,
    flashcardSets,
    quizSets,
    pendingSummaries,
    theme,
    setTheme,
    studyActivity,
    setDailyGoalTarget,
    clearLibrary,
    addToast,
  } = useStore();
  const isOnline = useOnlineStatus();
  const [isRailCollapsed, setIsRailCollapsed] = useState(false);
  const [isToolsOpen, setIsToolsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isConfirmClearOpen, setIsConfirmClearOpen] = useState(false);
  const [clearedNotice, setClearedNotice] = useState(false);

  useEffect(() => {
    if (openSettingsSignal && openSettingsSignal > 0) {
      setIsSettingsOpen(true);
    }
  }, [openSettingsSignal]);

  const activeTitle = getTabTitle(activeTab);

  const isStudyChatActive = activeTab === 'study';
  const isPracticeSection = ['practice', 'questions', 'revision', 'exam', 'flashcards'].includes(
    activeTab
  );
  const isHistorySection = ['notes', 'note-view'].includes(activeTab);
  const showMobileHeader = ![
    'study',
    'practice',
    'flashcards',
    'exam',
    'notes',
    'note-view',
  ].includes(activeTab);

  const handleNavigate = (tab: string) => {
    onTabChange(tab);
    setIsToolsOpen(false);
  };

  const handleQuickThemeToggle = () => {
    const isCurrentlyDark =
      theme === 'dark' ||
      (theme === 'system' &&
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches);
    setTheme(isCurrentlyDark ? 'light' : 'dark');
  };

  const handleClearLibrary = () => {
    clearLibrary();
    setClearedNotice(true);
    addToast({
      title: 'Local library cleared',
      description: 'Cached notes, flashcards, and quizzes were removed from this device.',
      tone: 'success',
    });
    setTimeout(() => setClearedNotice(false), 3000);
  };

  const isEffectiveDark =
    theme === 'dark' ||
    (theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <div className="flex h-screen bg-[#F8FAFC] dark:bg-[#09101D] text-[#111827] dark:text-slate-100 overflow-hidden print:h-auto print:overflow-visible print:bg-white">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:rounded-xl focus:bg-[#2563EB] focus:text-white focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Desktop / Tablet Collapsible Navigation Rail */}
      <aside
        aria-label="Primary navigation"
        className={cn(
          'hidden md:flex flex-col shrink-0 bg-white dark:bg-[#0C1425] border-r border-[#E5E7EB] dark:border-[#1E2B45] transition-[width] duration-200 ease-out print:hidden',
          isRailCollapsed ? 'w-[76px]' : 'w-64'
        )}
      >
        <div
          className={cn(
            'h-16 px-4 border-b border-[#E5E7EB] dark:border-[#1E2B45] flex items-center',
            isRailCollapsed ? 'justify-center' : 'justify-between'
          )}
        >
          {!isRailCollapsed && (
            <button
              type="button"
              onClick={() => handleNavigate('home')}
              className="flex items-center gap-2.5 text-left rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40"
            >
              <div className="w-8 h-8 rounded-xl bg-[#2563EB] dark:bg-[#2F7CF6] text-white flex items-center justify-center shadow-sm">
                <BookOpen className="w-4 h-4" />
              </div>
              <div className="leading-tight">
                <span className="font-display text-base font-bold text-[#111827] dark:text-white block">
                  PRO
                </span>
                <span className="text-[11px] text-[#64748B] dark:text-slate-400 font-medium block">
                  Study Workspace
                </span>
              </div>
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsRailCollapsed((prev) => !prev)}
            aria-label={isRailCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={isRailCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-xl text-[#64748B] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white hover:bg-[#F1F5F9] dark:hover:bg-[#162038] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40"
          >
            {isRailCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        {/* Desktop Quick Create Trigger */}
        <div className="px-3 pt-3">
          <button
            type="button"
            onClick={onOpenCreateSheet}
            title={isRailCollapsed ? 'Create' : undefined}
            className={cn(
              'w-full flex items-center justify-center gap-2 min-h-[42px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] dark:bg-[#2F7CF6] dark:hover:bg-[#2563EB] text-white text-sm font-semibold shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/50',
              isRailCollapsed ? 'px-0' : 'px-3'
            )}
          >
            <Plus className="w-4 h-4 shrink-0" />
            {!isRailCollapsed && <span>Create</span>}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {NAV_GROUPS.map((group) => {
            const items = NAV_ITEMS.filter((item) => item.group === group);
            return (
              <div key={group} className="space-y-1">
                {!isRailCollapsed && (
                  <p className="px-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#64748B] dark:text-slate-500 mb-1.5">
                    {group}
                  </p>
                )}
                {items.map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    activeTab === item.id ||
                    (item.id === 'notes' && activeTab === 'note-view');
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavigate(item.id)}
                      title={isRailCollapsed ? item.label : undefined}
                      aria-current={isActive ? 'page' : undefined}
                      className={cn(
                        'relative w-full flex items-center gap-3 min-h-[40px] rounded-xl text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40',
                        isRailCollapsed ? 'justify-center px-2' : 'px-3',
                        isActive
                          ? 'text-[#1D4ED8] dark:text-blue-300'
                          : 'text-[#475569] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white hover:bg-[#F8FAFC] dark:hover:bg-[#162038]'
                      )}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="desktop-nav-active"
                          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                          className="absolute inset-0 rounded-xl bg-[#EFF6FF] dark:bg-[#1D325E] border border-[#DBEAFE] dark:border-[#3B82F6]/40"
                          aria-hidden="true"
                        />
                      )}
                      <Icon
                        className={cn(
                          'w-[18px] h-[18px] relative z-10 shrink-0',
                          isActive ? 'text-[#2563EB] dark:text-blue-400' : 'text-current'
                        )}
                      />
                      {!isRailCollapsed && (
                        <span className="relative z-10 truncate">{item.label}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}

          {!isRailCollapsed && (
            <div className="pt-2 border-t border-[#E5E7EB] dark:border-[#1E2B45]">
              <p className="px-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#64748B] dark:text-slate-500 mb-2">
                Recent History
              </p>
              <div className="space-y-0.5">
                {notes.slice(0, 4).map((note) => {
                  const origin = inferHistoryOrigin(note);
                  return (
                    <button
                      key={note.id}
                      type="button"
                      onClick={() => onSelectNote(note.id)}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs text-[#475569] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white hover:bg-[#F8FAFC] dark:hover:bg-[#162038] transition-colors truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40"
                    >
                      <span className="shrink-0 opacity-80">
                        {renderOriginIcon(origin, 'w-3.5 h-3.5')}
                      </span>
                      <span className="truncate">{note.title || 'Untitled Entry'}</span>
                    </button>
                  );
                })}
                {notes.length === 0 && (
                  <p className="px-2.5 text-xs text-[#94A3B8] dark:text-slate-500">No history yet</p>
                )}
              </div>
            </div>
          )}
        </nav>

        <div className="p-3 border-t border-[#E5E7EB] dark:border-[#1E2B45] space-y-2">
          {!isRailCollapsed && <PWAInstallButton variant="sidebar" />}
          <div
            className={cn(
              'flex items-center gap-2 px-2.5 py-1.5 text-xs text-[#64748B] dark:text-slate-400',
              isRailCollapsed && 'justify-center px-0'
            )}
            title={isOnline ? 'Online · AI Ready' : `Offline · ${notes.length} cached`}
          >
            {isOnline ? (
              <Wifi className="w-3.5 h-3.5 text-[#16A34A] dark:text-emerald-400 shrink-0" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-[#F97316] dark:text-amber-400 shrink-0" />
            )}
            {!isRailCollapsed && (
              <span className="truncate tabular-nums">
                {isOnline
                  ? 'Online · AI Ready'
                  : `Offline · ${notes.length} item${notes.length === 1 ? '' : 's'} cached`}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            title={isRailCollapsed ? 'Settings & Storage' : undefined}
            aria-label="Settings and storage"
            className={cn(
              'w-full flex items-center gap-3 min-h-[40px] rounded-xl text-sm font-medium text-[#475569] dark:text-slate-300 hover:text-[#111827] dark:hover:text-white hover:bg-[#F8FAFC] dark:hover:bg-[#162038] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40',
              isRailCollapsed ? 'justify-center px-2' : 'px-3'
            )}
          >
            <Settings className="w-[18px] h-[18px] shrink-0" />
            {!isRailCollapsed && <span>Settings</span>}
          </button>
        </div>
      </aside>

      {/* Main Workspace Column */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden print:overflow-visible">
        {/* Compact Mobile Top App Bar matching Mockup 3 on Home and secondary tool views */}
        {showMobileHeader && (
          <header className="md:hidden sticky top-0 z-30 bg-[#F8FAFC]/95 dark:bg-[#09101D]/95 backdrop-blur-md pt-safe print:hidden">
            <div className="h-[56px] px-4 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => handleNavigate('home')}
                aria-label="Go to Study Hub"
                className="flex items-center gap-2 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40 rounded-xl"
              >
                <span className="w-8 h-8 rounded-lg bg-[#2563EB] dark:bg-[#1B2A4A] border border-[#1D4ED8]/20 dark:border-[#2C406B] text-white flex items-center justify-center shrink-0 shadow-sm">
                  <BookOpen className="w-4 h-4 text-white dark:text-[#60A5FA]" />
                </span>
                <span className="px-2.5 py-0.5 rounded-md bg-white dark:bg-[#162038] border border-[#E5E7EB] dark:border-[#24324D] font-display text-xs font-bold tracking-wider text-[#111827] dark:text-slate-100">
                  PRO
                </span>
                {activeTab !== 'home' && (
                  <span className="font-display text-sm font-semibold text-[#475569] dark:text-slate-300 truncate">
                    {activeTitle}
                  </span>
                )}
              </button>

              <div className="flex items-center gap-2 shrink-0">
                <PWAInstallButton variant="compact" />
                <button
                  type="button"
                  onClick={handleQuickThemeToggle}
                  aria-label={isEffectiveDark ? 'Switch to light mode' : 'Switch to dark mode'}
                  title={isEffectiveDark ? 'Switch to light mode' : 'Switch to dark mode'}
                  className="w-10 h-10 inline-flex items-center justify-center rounded-xl border border-[#E5E7EB] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[#475569] dark:text-slate-200 hover:text-[#111827] dark:hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40"
                >
                  {isEffectiveDark ? (
                    <Sun className="w-[18px] h-[18px]" />
                  ) : (
                    <Moon className="w-[18px] h-[18px]" />
                  )}
                </button>
                {activeTab === 'home' ? (
                  <button
                    type="button"
                    onClick={() => (onSearchHistory ? onSearchHistory() : handleNavigate('notes'))}
                    aria-label="Search history"
                    title="Search history"
                    className="w-10 h-10 inline-flex items-center justify-center rounded-xl border border-[#E5E7EB] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[#475569] dark:text-slate-200 hover:text-[#111827] dark:hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40"
                  >
                    <Search className="w-[18px] h-[18px]" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsToolsOpen(true)}
                    aria-label="Open study tools and settings"
                    className="w-10 h-10 inline-flex items-center justify-center rounded-xl border border-[#E5E7EB] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[#475569] dark:text-slate-200 hover:text-[#111827] dark:hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40"
                  >
                    <LayoutGrid className="w-[18px] h-[18px]" />
                  </button>
                )}
              </div>
            </div>
          </header>
        )}

        {/* Offline / Sync Banner */}
        {topBanner && <div className="print:hidden">{topBanner}</div>}

        {/* Main Content Canvas */}
        <main
          id="main-content"
          tabIndex={-1}
          className={cn(
            'flex-1 overflow-x-hidden focus:outline-none print:overflow-visible print:pb-0',
            isStudyChatActive
              ? 'overflow-hidden pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0'
              : 'overflow-y-auto pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:pb-8'
          )}
        >
          {children}
        </main>

        {/* Mobile Bottom Navigation Bar (5 Confirmed Tabs matching Mockups 1-4) */}
        <nav
          aria-label="Mobile navigation"
          className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#09101D]/95 backdrop-blur-md border-t border-[#E5E7EB] dark:border-[#1E2B45] pb-safe print:hidden"
        >
          <div className="grid grid-cols-5 items-end h-16 px-1 pb-1">
            <button
              type="button"
              onClick={() => handleNavigate('home')}
              aria-current={activeTab === 'home' ? 'page' : undefined}
              className={cn(
                'relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40',
                activeTab === 'home'
                  ? 'text-[#2563EB] dark:text-[#3B82F6]'
                  : 'text-[#64748B] dark:text-slate-400'
              )}
            >
              {activeTab === 'home' && (
                <motion.span
                  layoutId="mobile-nav-indicator"
                  className="absolute -top-1.5 w-14 h-[2.5px] rounded-full bg-[#2563EB] dark:bg-[#3B82F6]"
                  aria-hidden="true"
                />
              )}
              <Home className={cn('w-5 h-5', activeTab === 'home' && 'fill-current')} />
              <span className="text-[11px] font-medium mt-1 whitespace-nowrap">Home</span>
            </button>

            <button
              type="button"
              onClick={() => handleNavigate('study')}
              aria-current={isStudyChatActive ? 'page' : undefined}
              className={cn(
                'relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40',
                isStudyChatActive
                  ? 'text-[#2563EB] dark:text-white'
                  : 'text-[#64748B] dark:text-slate-400'
              )}
            >
              {isStudyChatActive && (
                <motion.span
                  layoutId="mobile-nav-indicator"
                  className="absolute -top-1.5 w-14 h-[2.5px] rounded-full bg-[#2563EB] dark:bg-white"
                  aria-hidden="true"
                />
              )}
              <MessageSquare className={cn('w-5 h-5', isStudyChatActive && 'fill-current')} />
              <span className="text-[11px] font-medium mt-1 whitespace-nowrap">Study Chat</span>
            </button>

            {/* Elevated Cobalt Center Create Action */}
            <motion.button
              type="button"
              onClick={onOpenCreateSheet}
              whileTap={{ scale: 0.94 }}
              aria-label="Create or start a new study tool"
              className="flex flex-col items-center justify-end min-h-[54px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/50 rounded-xl"
            >
              <span className="-mt-4 flex items-center justify-center w-12 h-11 rounded-2xl bg-[#2563EB] dark:bg-[#3B82F6] hover:bg-[#1D4ED8] dark:hover:bg-[#2563EB] text-white shadow-[0_6px_22px_rgba(59,130,246,0.48)] border border-white/15 transition-colors">
                <Plus className="w-5 h-5 stroke-[2.25]" />
              </span>
              <span className="text-[11px] font-medium mt-1 text-[#64748B] dark:text-slate-300 whitespace-nowrap">
                Create
              </span>
            </motion.button>

            <button
              type="button"
              onClick={() => (onOpenPracticeTab ? onOpenPracticeTab() : handleNavigate('practice'))}
              aria-current={isPracticeSection ? 'page' : undefined}
              className={cn(
                'relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40',
                isPracticeSection
                  ? 'text-[#2563EB] dark:text-white'
                  : 'text-[#64748B] dark:text-slate-400'
              )}
            >
              {isPracticeSection && (
                <motion.span
                  layoutId="mobile-nav-indicator"
                  className="absolute -top-1.5 w-14 h-[2.5px] rounded-full bg-[#2563EB] dark:bg-white"
                  aria-hidden="true"
                />
              )}
              <ListChecks className="w-5 h-5" />
              <span className="text-[11px] font-medium mt-1 whitespace-nowrap">Practice</span>
            </button>

            <button
              type="button"
              onClick={() => handleNavigate('notes')}
              aria-current={isHistorySection ? 'page' : undefined}
              className={cn(
                'relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40',
                isHistorySection
                  ? 'text-[#2563EB] dark:text-[#3B82F6]'
                  : 'text-[#64748B] dark:text-slate-400'
              )}
            >
              {isHistorySection && (
                <motion.span
                  layoutId="mobile-nav-indicator"
                  className="absolute -top-1.5 w-14 h-[2.5px] rounded-full bg-[#2563EB] dark:bg-[#3B82F6]"
                  aria-hidden="true"
                />
              )}
              <HistoryIcon className="w-5 h-5" />
              <span className="text-[11px] font-medium mt-1 whitespace-nowrap">History</span>
            </button>
          </div>
        </nav>
      </div>

      {/* All Study Tools & Settings Quick Sheet */}
      <BottomSheet
        isOpen={isToolsOpen}
        onClose={() => setIsToolsOpen(false)}
        title="Workspace & Tools"
        description="Jump to any study mode, search history, or adjust settings."
      >
        <div className="space-y-5">
          <button
            type="button"
            onClick={() => {
              setIsToolsOpen(false);
              setIsSettingsOpen(true);
            }}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[#F8FAFC] dark:bg-[#0E1628] border border-[#E5E7EB] dark:border-[#24324D] hover:border-[#3B82F6]/50 text-left transition-colors"
          >
            <span className="flex items-center gap-3">
              <span className="w-9 h-9 rounded-xl bg-[#EFF6FF] dark:bg-[#1D325E] text-[#2563EB] dark:text-blue-400 flex items-center justify-center">
                <Settings className="w-4 h-4" />
              </span>
              <span>
                <span className="block font-display text-sm font-semibold text-[#111827] dark:text-white">
                  App Settings & Daily Goal
                </span>
                <span className="block text-xs text-[#64748B] dark:text-slate-400">
                  Theme, goal target ({studyActivity.dailyGoalTarget}/day), offline cache
                </span>
              </span>
            </span>
          </button>

          {NAV_GROUPS.filter((g) => g !== 'Workspace').map((group) => {
            const items = NAV_ITEMS.filter((item) => item.group === group);
            return (
              <div key={group} className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#64748B] dark:text-slate-400">
                  {group}
                </h3>
                <div className="space-y-2">
                  {items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <ToolShortcut
                        key={item.id}
                        title={item.label}
                        description={item.description}
                        icon={<Icon className="w-5 h-5" />}
                        onClick={() => handleNavigate(item.id)}
                        tone={
                          group === 'Practice & Revise'
                            ? 'warning'
                            : group === 'Library'
                            ? 'success'
                            : 'blue'
                        }
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}

          {notes.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-[#E5E7EB] dark:border-[#24324D]">
              <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#64748B] dark:text-slate-400">
                Recent History
              </h3>
              <div className="space-y-1">
                {notes.slice(0, 4).map((note) => (
                  <button
                    key={note.id}
                    type="button"
                    onClick={() => {
                      onSelectNote(note.id);
                      setIsToolsOpen(false);
                    }}
                    className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-[#F8FAFC] dark:bg-[#0E1628] hover:bg-[#EFF6FF] dark:hover:bg-[#18233E] text-left text-sm text-[#111827] dark:text-slate-100 transition-colors"
                  >
                    <span className="truncate font-medium">
                      {note.title || 'Untitled Entry'}
                    </span>
                    <span className="text-xs text-[#64748B] dark:text-slate-400 shrink-0">
                      {note.date ? new Date(note.date).toLocaleDateString() : 'Saved'}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </BottomSheet>

      {/* Settings & Local Storage Modal */}
      <BottomSheet
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        title="App Settings & Storage"
        description="Customize appearance, daily study target, and offline cache."
        maxWidthClass="sm:max-w-md"
      >
        <div className="space-y-4">
          <div className="space-y-2 p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1628] border border-[#E5E7EB] dark:border-[#24324D]">
            <span className="text-xs font-semibold uppercase tracking-[0.04em] text-[#64748B] dark:text-slate-400 block">
              Appearance
            </span>
            <SegmentedControl<ThemeMode>
              ariaLabel="Theme preference"
              layoutId="settings-theme-toggle"
              size="sm"
              fullWidth
              value={theme}
              onChange={setTheme}
              options={[
                { value: 'dark', label: 'Dark', icon: <Moon className="w-3.5 h-3.5" /> },
                { value: 'light', label: 'Light', icon: <Sun className="w-3.5 h-3.5" /> },
                { value: 'system', label: 'Auto', icon: <Monitor className="w-3.5 h-3.5" /> },
              ]}
            />
          </div>

          <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1628] border border-[#E5E7EB] dark:border-[#24324D]">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-medium text-[#111827] dark:text-slate-100">
                <Target className="w-4 h-4 text-[#2563EB] dark:text-blue-400 shrink-0" />
                <span>Daily Goal Target</span>
              </div>
              <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                Study actions per day
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setDailyGoalTarget(studyActivity.dailyGoalTarget - 5)}
                disabled={studyActivity.dailyGoalTarget <= 5}
                aria-label="Decrease daily goal"
                className="w-9 h-9 rounded-lg border border-[#E5E7EB] dark:border-[#24324D] bg-white dark:bg-[#162038] text-[#111827] dark:text-slate-100 hover:bg-[#F1F5F9] dark:hover:bg-[#1C2946] inline-flex items-center justify-center disabled:opacity-40"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="min-w-[34px] text-center font-display font-bold text-sm text-[#111827] dark:text-white tabular-nums">
                {studyActivity.dailyGoalTarget}
              </span>
              <button
                type="button"
                onClick={() => setDailyGoalTarget(studyActivity.dailyGoalTarget + 5)}
                disabled={studyActivity.dailyGoalTarget >= 100}
                aria-label="Increase daily goal"
                className="w-9 h-9 rounded-lg border border-[#E5E7EB] dark:border-[#24324D] bg-white dark:bg-[#162038] text-[#111827] dark:text-slate-100 hover:bg-[#F1F5F9] dark:hover:bg-[#1C2946] inline-flex items-center justify-center disabled:opacity-40"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1628] border border-[#E5E7EB] dark:border-[#24324D]">
            <span className="text-sm font-medium text-[#111827] dark:text-slate-100">
              Connection Status
            </span>
            <StatusPill
              tone={isOnline ? 'success' : 'warning'}
              icon={isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            >
              {isOnline ? 'Online · AI Ready' : 'Offline Mode'}
            </StatusPill>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] dark:border-[#24324D] divide-y divide-[#E5E7EB] dark:divide-[#24324D] bg-white dark:bg-[#131C31]">
            <div className="flex items-center justify-between px-4 py-3 text-sm">
              <span className="text-[#475569] dark:text-slate-400">Saved History</span>
              <span className="font-semibold text-[#111827] dark:text-slate-100 tabular-nums">
                {notes.length}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-3 text-sm">
              <span className="text-[#475569] dark:text-slate-400">Flashcard Decks</span>
              <span className="font-semibold text-[#111827] dark:text-slate-100 tabular-nums">
                {flashcardSets.length}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-3 text-sm">
              <span className="text-[#475569] dark:text-slate-400">Practice Quizzes</span>
              <span className="font-semibold text-[#111827] dark:text-slate-100 tabular-nums">
                {quizSets.length}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-3 text-sm">
              <span className="text-[#475569] dark:text-slate-400">Offline Sync Queue</span>
              <span className="font-semibold text-[#111827] dark:text-slate-100 tabular-nums">
                {pendingSummaries.length}
              </span>
            </div>
          </div>

          <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
            Saved history, flashcard decks, and quizzes remain available offline in browser storage.
            Generating new AI content requires an internet connection.
          </p>

          <PWAInstallButton variant="sidebar" />

          <button
            type="button"
            onClick={() => setIsConfirmClearOpen(true)}
            className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/15 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/35"
          >
            <Trash2 className="w-4 h-4" />
            <span>Clear Local Cached Library</span>
          </button>

          {clearedNotice && (
            <p className="text-xs font-medium text-[#16A34A] dark:text-emerald-400 text-center">
              Local library cleared.
            </p>
          )}
        </div>
      </BottomSheet>

      <ConfirmDialog
        isOpen={isConfirmClearOpen}
        onClose={() => setIsConfirmClearOpen(false)}
        onConfirm={handleClearLibrary}
        title="Clear local library?"
        description="This removes all saved history, flashcard decks, practice quizzes, and queued summaries stored on this device. This cannot be undone."
        confirmLabel="Clear Library"
        tone="danger"
      />
    </div>
  );
}
