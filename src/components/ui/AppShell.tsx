import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  CalendarCheck,
  ChevronRight,
  FilePlus2,
  FileText,
  GraduationCap,
  HelpCircle,
  Languages,
  LayoutGrid,
  ListChecks,
  MessageSquare,
  Minus,
  Monitor,
  Moon,
  MoreHorizontal,
  NotebookPen,
  Plus,
  Search,
  Settings,
  Sun,
  Target,
  Trash2,
  User,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import {
  AI_LANGUAGE_OPTIONS,
  getEffectiveStudyActivity,
  ThemeMode,
  useStore,
} from '../../store/useStore';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { inferHistoryOrigin } from '../../lib/historyUtils';
import { renderOriginIcon } from '../HistoryView';
import { PWAInstallButton } from '../PWAInstallButton';
import { BottomSheet, ConfirmDialog } from './Modal';
import { SegmentedControl } from './SegmentedControl';
import { StatusPill } from './StatusIndicator';
import { MemoryPanel } from '../liveTutor/MemoryPanel';
import { ScreenConsentModal } from '../liveTutor/ScreenConsentModal';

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
  keywords: string[];
  group: 'Workspace' | 'Tools & Library';
  icon: React.ComponentType<{ className?: string }>;
}

export const NAV_ITEMS: NavItemConfig[] = [
  {
    id: 'home',
    label: 'Overview',
    shortLabel: 'Home',
    description: 'Study progress, daily target, and quick tools',
    keywords: ['home', 'dashboard', 'overview', 'progress'],
    group: 'Workspace',
    icon: LayoutGrid,
  },
  {
    id: 'new',
    label: 'New Summary',
    shortLabel: 'Summary',
    description: 'Summarize text, textbook photos, PDFs, or web links',
    keywords: ['summary', 'summarize', 'pdf', 'image', 'url', 'scan'],
    group: 'Workspace',
    icon: FilePlus2,
  },
  {
    id: 'study',
    label: 'AI Study',
    shortLabel: 'Study',
    description: 'Guided AI tutor with steps, diagrams, and voice',
    keywords: ['study', 'tutor', 'chat', 'ai', 'explain'],
    group: 'Workspace',
    icon: MessageSquare,
  },
  {
    id: 'questions',
    label: 'Question Bank',
    shortLabel: 'Questions',
    description: 'Subject and chapter questions with step-by-step answers',
    keywords: ['question', 'bank', 'mcq', 'vsa', 'sa', 'la'],
    group: 'Workspace',
    icon: HelpCircle,
  },
  {
    id: 'practice',
    label: 'Practice',
    shortLabel: 'Practice',
    description: 'Interactive drills with instant feedback',
    keywords: ['practice', 'drill', 'mcq', 'test'],
    group: 'Workspace',
    icon: ListChecks,
  },
  {
    id: 'revision',
    label: 'Revision',
    shortLabel: 'Revision',
    description: 'Weekly plan, revision tasks, and fast recap sheets',
    keywords: ['revision', 'plan', 'schedule', 'recap'],
    group: 'Workspace',
    icon: CalendarCheck,
  },
  {
    id: 'homework',
    label: 'Homework Helper',
    shortLabel: 'Homework',
    description: 'Guided step-by-step solutions from text or photos',
    keywords: ['homework', 'solve', 'math', 'problem'],
    group: 'Tools & Library',
    icon: BookOpen,
  },
  {
    id: 'notemaker',
    label: 'Note Maker',
    shortLabel: 'Note Maker',
    description: 'Turn chapters into structured exam notes or concept maps',
    keywords: ['notemaker', 'maker', 'sheet', 'create notes'],
    group: 'Tools & Library',
    icon: NotebookPen,
  },
  {
    id: 'notes',
    label: 'My Notes',
    shortLabel: 'My Notes',
    description: 'Saved notes library with search, editing, and PDF export',
    keywords: ['notes', 'library', 'history', 'saved'],
    group: 'Tools & Library',
    icon: FileText,
  },
  {
    id: 'flashcards',
    label: 'Flashcards',
    shortLabel: 'Flashcards',
    description: 'Flip & swipe active recall decks with mastery progress',
    keywords: ['flashcard', 'deck', 'cards', 'recall'],
    group: 'Tools & Library',
    icon: LayoutGrid,
  },
  {
    id: 'exam',
    label: 'Mock Exam',
    shortLabel: 'Mock Exam',
    description: 'Timed exam simulation and performance analysis',
    keywords: ['exam', 'mock', 'quiz', 'timed'],
    group: 'Tools & Library',
    icon: GraduationCap,
  },
];

const NAV_GROUPS: NavItemConfig['group'][] = ['Workspace', 'Tools & Library'];

const MORE_TOOL_IDS: Array<Exclude<NavTabId, 'note-view'>> = [
  'questions',
  'revision',
  'homework',
  'notemaker',
  'notes',
  'flashcards',
  'exam',
];

export function getTabTitle(tab: string): string {
  if (tab === 'note-view') return 'My Notes';
  if (tab === 'revision') return 'Revision Plan';
  return NAV_ITEMS.find((item) => item.id === tab)?.label ?? 'Overview';
}

interface AppShellProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
  onSelectNote: (noteId: string) => void;
  onOpenCreateSheet?: () => void;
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
    aiLanguage,
    setAiLanguage,
    studyActivity,
    setDailyGoalTarget,
    clearLibrary,
    addToast,
    liveTutorSettings,
    setLiveTutorSetting,
    memories,
    pendingMemorySuggestions,
  } = useStore();
  const isOnline = useOnlineStatus();
  const [isToolsOpen, setIsToolsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isMemoryManagerOpen, setIsMemoryManagerOpen] = useState(false);
  const [isScreenConsentOpen, setIsScreenConsentOpen] = useState(false);
  const [isConfirmClearOpen, setIsConfirmClearOpen] = useState(false);
  const [clearedNotice, setClearedNotice] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [isSearchDropdownOpen, setIsSearchDropdownOpen] = useState(false);
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (openSettingsSignal && openSettingsSignal > 0) {
      setIsSettingsOpen(true);
    }
  }, [openSettingsSignal]);

  useEffect(() => {
    if (!isSearchDropdownOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setIsSearchDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isSearchDropdownOpen]);

  useEffect(() => {
    if (isMobileSearchOpen) {
      const t = window.setTimeout(() => mobileSearchInputRef.current?.focus(), 60);
      return () => window.clearTimeout(t);
    }
  }, [isMobileSearchOpen]);

  const activeTitle = getTabTitle(activeTab);
  const effectiveActivity = getEffectiveStudyActivity(studyActivity);
  const targetPct = Math.min(
    100,
    effectiveActivity.dailyGoalTarget > 0
      ? Math.round((effectiveActivity.todayCount / effectiveActivity.dailyGoalTarget) * 100)
      : 0
  );

  const questionNotesCount = useMemo(
    () => notes.filter((n) => inferHistoryOrigin(n) === 'questions').length,
    [notes]
  );

  const searchResults = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    if (!q) {
      return {
        tools: NAV_ITEMS.slice(0, 5),
        notes: notes.slice(0, 3),
      };
    }
    const matchingTools = NAV_ITEMS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.keywords.some((k) => k.includes(q))
    ).slice(0, 5);
    const matchingNotes = notes
      .filter(
        (note) =>
          (note.title ?? '').toLowerCase().includes(q) ||
          (note.summary ?? '').toLowerCase().includes(q) ||
          (note.originalText ?? '').toLowerCase().includes(q)
      )
      .slice(0, 5);
    return { tools: matchingTools, notes: matchingNotes };
  }, [globalQuery, notes]);

  const isStudyChatActive = activeTab === 'study';
  const isMoreSection = MORE_TOOL_IDS.includes(activeTab as Exclude<NavTabId, 'note-view'>) || activeTab === 'note-view';

  const handleNavigate = (tab: string) => {
    onTabChange(tab);
    setIsToolsOpen(false);
    setIsSearchDropdownOpen(false);
    setIsMobileSearchOpen(false);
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

  const handleGlobalSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const firstTool = searchResults.tools[0];
    const firstNote = searchResults.notes[0];
    if (firstNote && (!firstTool || globalQuery.trim().length > 3)) {
      onSelectNote(firstNote.id);
      setIsSearchDropdownOpen(false);
      setIsMobileSearchOpen(false);
      setGlobalQuery('');
      return;
    }
    if (firstTool) {
      handleNavigate(firstTool.id);
      setGlobalQuery('');
      return;
    }
    addToast({
      title: 'No matching items',
      description: 'Try searching for a tool like Summary, Flashcards, or a saved note title.',
      tone: 'info',
    });
  };

  const isEffectiveDark =
    theme === 'dark' ||
    (theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <div className="flex h-screen bg-[#F5F7FB] dark:bg-[#09101D] text-[#172033] dark:text-slate-100 overflow-hidden print:h-auto print:overflow-visible print:bg-white">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:rounded-xl focus:bg-[#315FE8] focus:text-white focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Desktop 238px Sidebar matching pro_app_ui */}
      <aside
        aria-label="Primary navigation"
        data-no-capture="true"
        data-no-selection="true"
        className="hidden md:flex flex-col shrink-0 w-[210px] lg:w-[238px] bg-white dark:bg-[#0C1425] border-r border-[#E7EBF3] dark:border-[#1E2B45] px-[15px] py-[20px] print:hidden"
      >
        {/* Brand Header */}
        <button
          type="button"
          onClick={() => handleNavigate('home')}
          className="flex items-center gap-[10px] px-[10px] pt-[3px] pb-[26px] text-left rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/40"
        >
          <span className="w-[35px] h-[35px] rounded-[12px] bg-[#111B32] dark:bg-[#315FE8] text-white grid place-items-center text-[16px] font-extrabold tracking-[-1px] shadow-[0_7px_16px_rgba(17,27,50,0.14)] shrink-0">
            P.
          </span>
          <span className="font-display text-[18px] font-extrabold tracking-[-0.9px] text-[#172033] dark:text-white leading-none">
            pro<span className="text-[#315FE8] dark:text-[#60A5FA]">.</span>
          </span>
        </button>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto hide-scrollbar space-y-4">
          {NAV_GROUPS.map((group) => {
            const items = NAV_ITEMS.filter((item) => item.group === group);
            return (
              <div key={group} className="grid gap-[3px]">
                <p
                  className={cn(
                    'px-[11px] pb-[9px] text-[9px] font-extrabold uppercase tracking-[1.25px] text-[#9AA4B5] dark:text-slate-500',
                    group === 'Tools & Library' && 'mt-[11px]'
                  )}
                >
                  {group}
                </p>
                {items.map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    activeTab === item.id ||
                    (item.id === 'notes' && activeTab === 'note-view');
                  const badgeCount =
                    item.id === 'questions' && questionNotesCount > 0
                      ? questionNotesCount
                      : item.id === 'notes' && notes.length > 0
                        ? notes.length
                        : null;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavigate(item.id)}
                      aria-current={isActive ? 'page' : undefined}
                      className={cn(
                        'w-full flex items-center gap-[11px] px-[11px] py-[10px] rounded-[11px] text-left text-[12px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/40',
                        isActive
                          ? 'text-[#315FE8] dark:text-[#60A5FA] bg-[#EDF2FF] dark:bg-[#1A2D55] font-bold'
                          : 'text-[#69758B] dark:text-slate-400 font-semibold hover:bg-[#F6F8FC] dark:hover:bg-[#162038] hover:text-[#172033] dark:hover:text-white'
                      )}
                    >
                      <Icon className="w-[17px] h-[17px] shrink-0" />
                      <span className="truncate flex-1">{item.label}</span>
                      {badgeCount !== null && (
                        <span
                          className={cn(
                            'text-[9px] font-bold rounded-[20px] px-[6px] py-[2px] tabular-nums',
                            isActive
                              ? 'bg-[#315FE8]/15 text-[#315FE8] dark:text-blue-200'
                              : 'bg-[#F0F2F7] dark:bg-[#1A253B] text-[#8C97AA] dark:text-slate-400'
                          )}
                        >
                          {badgeCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        {/* Sidebar Bottom Widget + Profile */}
        <div className="mt-auto pt-2">
          <div className="rounded-[14px] border border-[#E7EBF3] dark:border-[#24324D] bg-gradient-to-br from-[#FBFCFF] to-[#F5F8FF] dark:from-[#121B30] dark:to-[#16223D] p-[13px] mx-[3px] my-[12px]">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#172033] dark:text-white">
              <span>Daily target</span>
              <span className="text-[10px] font-extrabold text-[#315FE8] dark:text-[#60A5FA] tabular-nums">
                {targetPct}%
              </span>
            </div>
            <p className="text-[10px] text-[#748097] dark:text-slate-400 mt-[7px] mb-[10px] tabular-nums">
              {effectiveActivity.todayCount} of {effectiveActivity.dailyGoalTarget} actions today
            </p>
            <div className="h-[6px] bg-[#E9EDF5] dark:bg-[#24324D] rounded-[20px] overflow-hidden">
              <div
                className="h-full rounded-[20px] bg-[#315FE8] dark:bg-[#3B82F6] transition-all duration-300"
                style={{ width: `${targetPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[9px] text-[#98A2B2] dark:text-slate-400 mt-[7px] tabular-nums">
              <span>{effectiveActivity.streakDays}d streak</span>
              <span>{notes.length} saved</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            aria-label="Open settings and student workspace"
            className="w-full border-t border-[#E7EBF3] dark:border-[#1E2B45] pt-[14px] px-[5px] flex items-center gap-[9px] text-left rounded-b-xl hover:opacity-85 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/40"
          >
            <span className="w-[32px] h-[32px] rounded-full bg-[#E7EDFF] dark:bg-[#1D325E] text-[#3558C6] dark:text-blue-300 grid place-items-center text-[10px] font-extrabold shrink-0">
              S
            </span>
            <span className="min-w-0 flex-1">
              <b className="block text-[11px] font-bold text-[#172033] dark:text-white truncate">
                Student Workspace
              </b>
              <small className="block text-[9px] text-[#748097] dark:text-slate-400 truncate">
                {isOnline ? 'Class 10 · WBBSE' : `Offline · ${notes.length} cached`}
              </small>
            </span>
            <MoreHorizontal className="w-4 h-4 text-[#748097] dark:text-slate-400 shrink-0" />
          </button>
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden print:overflow-visible">
        {/* Sticky Topbar matching pro_app_ui */}
        <header
          data-no-capture="true"
          data-no-selection="true"
          className="sticky top-0 z-30 h-[57px] md:h-[67px] bg-white/90 dark:bg-[#09101D]/90 backdrop-blur-[16px] border-b border-[#E7EBF3] dark:border-[#1E2B45] px-[14px] md:px-[24px] lg:px-[31px] flex items-center justify-between gap-3 pt-safe shrink-0 print:hidden"
        >
          {/* Mobile Brand matching .mobile-brand */}
          <button
            type="button"
            onClick={() => handleNavigate('home')}
            className="flex md:hidden items-center gap-[7px] text-[14px] font-extrabold tracking-[-0.6px] text-[#172033] dark:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/40 rounded-lg"
          >
            <span className="w-[27px] h-[27px] rounded-[9px] bg-[#111B32] dark:bg-[#315FE8] text-white grid place-items-center text-[13px] font-extrabold shrink-0">
              P.
            </span>
            <span>
              pro<span className="text-[#315FE8] dark:text-[#60A5FA]">.</span>
            </span>
          </button>

          {/* Desktop Breadcrumbs */}
          <div className="hidden md:flex items-center gap-[9px] text-[11px] text-[#A0A9B8] dark:text-slate-400">
            <button
              type="button"
              onClick={() => handleNavigate('home')}
              className="hover:text-[#172033] dark:hover:text-white transition-colors"
            >
              Workspace
            </button>
            <span>›</span>
            <b className="text-[#48546B] dark:text-slate-100 font-bold">{activeTitle}</b>
          </div>

          {/* Top Right Actions */}
          <div className="flex items-center gap-[6px] md:gap-[9px] shrink-0">
            {/* Desktop Global Search with Live Results Dropdown */}
            <div ref={searchContainerRef} className="relative hidden md:block">
              <form
                onSubmit={handleGlobalSearchSubmit}
                className="flex items-center gap-[8px] w-[220px] h-[35px] border border-[#E7EBF3] dark:border-[#24324D] bg-[#FAFBFE] dark:bg-[#131C31] rounded-[10px] px-[10px] text-[#9BA5B5] dark:text-slate-400 focus-within:border-[#315FE8] dark:focus-within:border-[#3B82F6] focus-within:bg-white dark:focus-within:bg-[#162038] transition-colors"
              >
                <Search className="w-[15px] h-[15px] shrink-0" />
                <input
                  type="text"
                  value={globalQuery}
                  onFocus={() => setIsSearchDropdownOpen(true)}
                  onChange={(e) => {
                    setGlobalQuery(e.target.value);
                    setIsSearchDropdownOpen(true);
                  }}
                  placeholder="Search your workspace"
                  aria-label="Search your workspace"
                  className="min-w-0 w-full border-0 outline-0 bg-transparent text-[11px] text-[#172033] dark:text-slate-100 placeholder:text-[#9AA4B5] dark:placeholder:text-slate-500"
                />
                {globalQuery && (
                  <button
                    type="button"
                    onClick={() => setGlobalQuery('')}
                    aria-label="Clear search"
                    className="text-[#9AA4B5] hover:text-[#172033] dark:hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </form>

              {isSearchDropdownOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-[14px] bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] shadow-[0_14px_38px_rgba(25,41,74,0.12)] dark:shadow-2xl p-2 z-50 space-y-2">
                  {searchResults.tools.length > 0 && (
                    <div>
                      <p className="px-2 py-1 text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#9AA4B5] dark:text-slate-500">
                        Tools & Pages
                      </p>
                      <div className="space-y-0.5">
                        {searchResults.tools.map((tool) => {
                          const Icon = tool.icon;
                          return (
                            <button
                              key={tool.id}
                              type="button"
                              onClick={() => {
                                handleNavigate(tool.id);
                                setGlobalQuery('');
                              }}
                              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] text-left hover:bg-[#F5F7FB] dark:hover:bg-[#1C2946] transition-colors"
                            >
                              <Icon className="w-4 h-4 text-[#315FE8] dark:text-[#60A5FA] shrink-0" />
                              <span className="min-w-0 flex-1">
                                <span className="block text-xs font-bold text-[#172033] dark:text-white truncate">
                                  {tool.label}
                                </span>
                                <span className="block text-[11px] text-[#748097] dark:text-slate-400 truncate">
                                  {tool.description}
                                </span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {searchResults.notes.length > 0 && (
                    <div className="pt-1 border-t border-[#E7EBF3] dark:border-[#24324D]">
                      <p className="px-2 py-1 text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#9AA4B5] dark:text-slate-500">
                        Saved Notes & Chats
                      </p>
                      <div className="space-y-0.5">
                        {searchResults.notes.map((note) => {
                          const origin = inferHistoryOrigin(note);
                          return (
                            <button
                              key={note.id}
                              type="button"
                              onClick={() => {
                                onSelectNote(note.id);
                                setIsSearchDropdownOpen(false);
                                setGlobalQuery('');
                              }}
                              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] text-left hover:bg-[#F5F7FB] dark:hover:bg-[#1C2946] transition-colors"
                            >
                              <span className="text-[#748097] dark:text-slate-400 shrink-0">
                                {renderOriginIcon(origin, 'w-3.5 h-3.5')}
                              </span>
                              <span className="text-xs font-semibold text-[#172033] dark:text-slate-100 truncate flex-1">
                                {note.title || 'Untitled Entry'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {searchResults.tools.length === 0 && searchResults.notes.length === 0 && (
                    <p className="px-3 py-4 text-center text-xs text-[#748097] dark:text-slate-400">
                      No matching tools or saved notes.
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Mobile Bare Search Icon matching pro_app_ui */}
            <button
              type="button"
              onClick={() => setIsMobileSearchOpen(true)}
              aria-label="Search your workspace"
              className="md:hidden w-[34px] h-[34px] text-[#9BA5B5] dark:text-slate-300 grid place-items-center"
            >
              <Search className="w-[17px] h-[17px]" />
            </button>

            <PWAInstallButton variant="compact" />

            {/* Light / Dark Toggle */}
            <button
              type="button"
              onClick={handleQuickThemeToggle}
              aria-label={isEffectiveDark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isEffectiveDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="w-[33px] h-[33px] md:w-[35px] md:h-[35px] border border-[#E7EBF3] dark:border-[#24324D] rounded-[10px] bg-white dark:bg-[#131C31] text-[#77839A] dark:text-slate-300 hover:text-[#172033] dark:hover:text-white grid place-items-center transition-colors"
            >
              {isEffectiveDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Notifications / Status */}
            <button
              type="button"
              onClick={() =>
                addToast({
                  title: isOnline ? 'You are all caught up.' : 'Offline mode active',
                  description:
                    pendingSummaries.length > 0
                      ? `${pendingSummaries.length} queued items will sync when online.`
                      : `${effectiveActivity.todayCount}/${effectiveActivity.dailyGoalTarget} daily study actions completed.`,
                  tone: isOnline ? 'info' : 'warning',
                })
              }
              aria-label="Notifications"
              className="relative w-[33px] h-[33px] md:w-[35px] md:h-[35px] border border-[#E7EBF3] dark:border-[#24324D] rounded-[10px] bg-white dark:bg-[#131C31] text-[#77839A] dark:text-slate-300 hover:text-[#172033] dark:hover:text-white grid place-items-center transition-colors"
            >
              <Bell className="w-4 h-4" />
              <span className="absolute w-[6px] h-[6px] rounded-full bg-[#E86A76] right-[7px] top-[7px] border border-white dark:border-[#131C31]" />
            </button>

            {/* Profile / Settings Button */}
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              aria-label="Profile & Settings"
              title="Settings & Storage"
              className="w-[33px] h-[33px] md:w-[35px] md:h-[35px] border border-[#E7EBF3] dark:border-[#24324D] rounded-[10px] bg-white dark:bg-[#131C31] text-[#77839A] dark:text-slate-300 hover:text-[#172033] dark:hover:text-white grid place-items-center transition-colors"
            >
              <User className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Offline / Sync Banner */}
        {topBanner && <div className="print:hidden">{topBanner}</div>}

        {/* Main Content Canvas */}
        <main
          id="main-content"
          tabIndex={-1}
          className={cn(
            'flex-1 min-h-0 overflow-x-hidden focus:outline-none print:overflow-visible print:pb-0',
            isStudyChatActive
              ? 'flex flex-col overflow-hidden pb-[calc(68px+env(safe-area-inset-bottom))] md:pb-0'
              : 'overflow-y-auto pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-[60px]'
          )}
        >
          {children}
        </main>

        {/* Flat 5-Button Mobile Bottom Navigation matching pro_app_ui */}
        <nav
          aria-label="Mobile navigation"
          data-no-capture="true"
          data-no-selection="true"
          className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-[calc(68px+env(safe-area-inset-bottom))] bg-white/96 dark:bg-[#0C1425]/96 backdrop-blur-[15px] border-t border-[#E7EBF3] dark:border-[#1E2B45] flex justify-around items-center px-[5px] pb-[calc(7px+env(safe-area-inset-bottom))] pt-[7px] print:hidden"
        >
          <button
            type="button"
            onClick={() => handleNavigate('home')}
            aria-current={activeTab === 'home' ? 'page' : undefined}
            className={cn(
              'min-w-[51px] flex flex-col items-center justify-center gap-[3px] text-[9px] font-bold transition-colors focus-visible:outline-none',
              activeTab === 'home'
                ? 'text-[#315FE8] dark:text-[#60A5FA]'
                : 'text-[#919CAF] dark:text-slate-400'
            )}
          >
            <LayoutGrid className={cn('w-[18px] h-[18px]', activeTab === 'home' && 'stroke-[2.2]')} />
            <span>Home</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavigate('new')}
            aria-current={activeTab === 'new' ? 'page' : undefined}
            className={cn(
              'min-w-[51px] flex flex-col items-center justify-center gap-[3px] text-[9px] font-bold transition-colors focus-visible:outline-none',
              activeTab === 'new'
                ? 'text-[#315FE8] dark:text-[#60A5FA]'
                : 'text-[#919CAF] dark:text-slate-400'
            )}
          >
            <FilePlus2 className={cn('w-[18px] h-[18px]', activeTab === 'new' && 'stroke-[2.2]')} />
            <span>Summary</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavigate('study')}
            aria-current={isStudyChatActive ? 'page' : undefined}
            className={cn(
              'min-w-[51px] flex flex-col items-center justify-center gap-[3px] text-[9px] font-bold transition-colors focus-visible:outline-none',
              isStudyChatActive
                ? 'text-[#315FE8] dark:text-[#60A5FA]'
                : 'text-[#919CAF] dark:text-slate-400'
            )}
          >
            <MessageSquare className={cn('w-[18px] h-[18px]', isStudyChatActive && 'stroke-[2.2]')} />
            <span>Study</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavigate('practice')}
            aria-current={activeTab === 'practice' ? 'page' : undefined}
            className={cn(
              'min-w-[51px] flex flex-col items-center justify-center gap-[3px] text-[9px] font-bold transition-colors focus-visible:outline-none',
              activeTab === 'practice'
                ? 'text-[#315FE8] dark:text-[#60A5FA]'
                : 'text-[#919CAF] dark:text-slate-400'
            )}
          >
            <ListChecks className={cn('w-[18px] h-[18px]', activeTab === 'practice' && 'stroke-[2.2]')} />
            <span>Practice</span>
          </button>

          <button
            type="button"
            onClick={() => setIsToolsOpen(true)}
            aria-expanded={isToolsOpen}
            className={cn(
              'min-w-[51px] flex flex-col items-center justify-center gap-[3px] text-[9px] font-bold transition-colors focus-visible:outline-none',
              isMoreSection
                ? 'text-[#315FE8] dark:text-[#60A5FA]'
                : 'text-[#919CAF] dark:text-slate-400'
            )}
          >
            <MoreHorizontal className={cn('w-[18px] h-[18px]', isMoreSection && 'stroke-[2.2]')} />
            <span>More</span>
          </button>
        </nav>
      </div>

      {/* Mobile Search Sheet */}
      <BottomSheet
        isOpen={isMobileSearchOpen}
        onClose={() => setIsMobileSearchOpen(false)}
        title="Search Workspace"
        description="Jump to any tool or saved note."
      >
        <div className="space-y-4">
          <form onSubmit={handleGlobalSearchSubmit} className="relative">
            <Search className="w-4 h-4 text-[#748097] dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={mobileSearchInputRef}
              type="text"
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
              placeholder="Search tools, notes, topics..."
              className="w-full h-11 pl-10 pr-4 rounded-[12px] bg-[#F5F7FB] dark:bg-[#0E1628] border border-[#E7EBF3] dark:border-[#24324D] text-sm text-[#172033] dark:text-slate-100 outline-none focus:border-[#315FE8]"
            />
          </form>

          {searchResults.tools.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#748097] dark:text-slate-400">
                Tools
              </p>
              <div className="grid grid-cols-2 gap-2">
                {searchResults.tools.map((tool) => {
                  const Icon = tool.icon;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => handleNavigate(tool.id)}
                      className="flex items-center gap-2 p-2.5 rounded-[12px] border border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#162038] text-left text-xs font-semibold text-[#172033] dark:text-white"
                    >
                      <Icon className="w-4 h-4 text-[#315FE8] dark:text-[#60A5FA] shrink-0" />
                      <span className="truncate">{tool.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {searchResults.notes.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#748097] dark:text-slate-400">
                Saved Notes
              </p>
              <div className="space-y-1.5">
                {searchResults.notes.map((note) => (
                  <button
                    key={note.id}
                    type="button"
                    onClick={() => {
                      onSelectNote(note.id);
                      setIsMobileSearchOpen(false);
                    }}
                    className="w-full flex items-center justify-between gap-2 p-3 rounded-[12px] border border-[#E7EBF3] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#0E1628] text-left text-xs font-semibold text-[#172033] dark:text-white"
                  >
                    <span className="truncate">{note.title || 'Untitled Entry'}</span>
                    <ChevronRight className="w-4 h-4 text-[#748097] shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </BottomSheet>

      {/* Mobile More Tools & Library Sheet matching pro_app_ui .more-sheet */}
      <BottomSheet
        isOpen={isToolsOpen}
        onClose={() => setIsToolsOpen(false)}
        title="More tools"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-4 gap-[8px]">
            {NAV_ITEMS.filter((item) => MORE_TOOL_IDS.includes(item.id)).map((item) => {
              const Icon = item.icon;
              const isActive =
                activeTab === item.id || (item.id === 'notes' && activeTab === 'note-view');
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={cn(
                    'flex flex-col items-center justify-center text-center px-[7px] py-[12px] rounded-[12px] border transition-colors',
                    isActive
                      ? 'bg-[#EDF2FF] dark:bg-[#1D325E] border-[#B9CAFF] dark:border-[#3B82F6] text-[#315FE8] dark:text-blue-300'
                      : 'bg-white dark:bg-[#131C31] border-[#E7EBF3] dark:border-[#24324D] text-[#5D6A80] dark:text-slate-200 hover:bg-[#F5F7FB] dark:hover:bg-[#18233E]'
                  )}
                >
                  <Icon className="w-[18px] h-[18px] text-[#315FE8] dark:text-[#60A5FA] mb-[6px]" />
                  <span className="text-[10px] font-bold leading-tight">{item.shortLabel}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              setIsToolsOpen(false);
              setIsSettingsOpen(true);
            }}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-[14px] bg-[#F5F8FF] dark:bg-[#0E1628] border border-[#E7EBF3] dark:border-[#24324D] text-left"
          >
            <span className="flex items-center gap-3">
              <span className="w-8 h-8 rounded-[10px] bg-[#EDF2FF] dark:bg-[#1D325E] text-[#315FE8] dark:text-blue-400 flex items-center justify-center">
                <Settings className="w-4 h-4" />
              </span>
              <span>
                <span className="block text-xs font-bold text-[#172033] dark:text-white">
                  Settings & Daily Target
                </span>
                <span className="block text-[10px] text-[#748097] dark:text-slate-400">
                  Theme, AI language ({aiLanguage}), target ({studyActivity.dailyGoalTarget}/day)
                </span>
              </span>
            </span>
            <ChevronRight className="w-4 h-4 text-[#748097]" />
          </button>
        </div>
      </BottomSheet>

      {/* Settings & Local Storage Modal */}
      <BottomSheet
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        title="App Settings & Storage"
        description="Customize appearance, AI response language, daily target, and offline cache."
        maxWidthClass="sm:max-w-md"
      >
        <div className="space-y-4">
          <div className="space-y-2 p-3.5 rounded-[14px] bg-[#F8FAFF] dark:bg-[#0E1628] border border-[#E7EBF3] dark:border-[#24324D]">
            <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#748097] dark:text-slate-400 block">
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
                { value: 'light', label: 'Light', icon: <Sun className="w-3.5 h-3.5" /> },
                { value: 'dark', label: 'Dark', icon: <Moon className="w-3.5 h-3.5" /> },
                { value: 'system', label: 'Auto', icon: <Monitor className="w-3.5 h-3.5" /> },
              ]}
            />
          </div>

          <div className="space-y-2 p-3.5 rounded-[14px] bg-[#F8FAFF] dark:bg-[#0E1628] border border-[#E7EBF3] dark:border-[#24324D]">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="settings-ai-language"
                className="flex items-center gap-1.5 text-sm font-semibold text-[#172033] dark:text-slate-100"
              >
                <Languages className="w-4 h-4 text-[#315FE8] dark:text-blue-400 shrink-0" />
                <span>AI Response Language</span>
              </label>
              <span className="text-xs font-semibold text-[#315FE8] dark:text-blue-300">
                {aiLanguage}
              </span>
            </div>
            <select
              id="settings-ai-language"
              aria-label="AI response language"
              value={aiLanguage}
              onChange={(e) => setAiLanguage(e.target.value)}
              className="w-full min-h-[38px] border border-[#D9E0EC] dark:border-[#24324D] rounded-[10px] bg-white dark:bg-[#131C31] px-3 py-2 text-xs font-medium text-[#172033] dark:text-slate-100 outline-none focus:border-[#315FE8]"
            >
              {AI_LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-[#748097] dark:text-slate-400">
              {aiLanguage === 'Auto'
                ? 'Matches the language of your prompt or source material.'
                : `Summaries, quizzes, flashcards, notes, homework & chat will respond in ${aiLanguage}.`}
            </p>
          </div>

          <div className="flex items-center justify-between gap-3 p-3.5 rounded-[14px] bg-[#F8FAFF] dark:bg-[#0E1628] border border-[#E7EBF3] dark:border-[#24324D]">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-[#172033] dark:text-slate-100">
                <Target className="w-4 h-4 text-[#315FE8] dark:text-blue-400 shrink-0" />
                <span>Daily Goal Target</span>
              </div>
              <p className="text-xs text-[#748097] dark:text-slate-400 mt-0.5">
                Study actions per day
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setDailyGoalTarget(studyActivity.dailyGoalTarget - 5)}
                disabled={studyActivity.dailyGoalTarget <= 5}
                aria-label="Decrease daily goal"
                className="w-9 h-9 rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#162038] text-[#172033] dark:text-slate-100 hover:bg-[#F5F7FB] dark:hover:bg-[#1C2946] inline-flex items-center justify-center disabled:opacity-40"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="min-w-[34px] text-center font-display font-bold text-sm text-[#172033] dark:text-white tabular-nums">
                {studyActivity.dailyGoalTarget}
              </span>
              <button
                type="button"
                onClick={() => setDailyGoalTarget(studyActivity.dailyGoalTarget + 5)}
                disabled={studyActivity.dailyGoalTarget >= 100}
                aria-label="Increase daily goal"
                className="w-9 h-9 rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#162038] text-[#172033] dark:text-slate-100 hover:bg-[#F5F7FB] dark:hover:bg-[#1C2946] inline-flex items-center justify-center disabled:opacity-40"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="space-y-2.5 p-3.5 rounded-[14px] bg-[#F8FAFF] dark:bg-[#0E1628] border border-[#E7EBF3] dark:border-[#24324D]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#748097] dark:text-slate-400">
                Live Vision &amp; Memory
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsSettingsOpen(false);
                  setIsMemoryManagerOpen(true);
                }}
                className="text-xs font-semibold text-[#315FE8] dark:text-[#60A5FA] hover:underline"
              >
                Manage Memories ({memories.length + pendingMemorySuggestions.length})
              </button>
            </div>

            {(
              [
                {
                  key: 'quickDoubt',
                  label: 'Quick Doubt',
                  hint: 'Show Ask Pro action when selecting text',
                },
                {
                  key: 'liveVoice',
                  label: 'Live Voice',
                  hint: 'Real-time Gemini Live spoken tutoring',
                },
                {
                  key: 'screenAwareness',
                  label: 'Screen Awareness',
                  hint: 'Share visible Pro workspace only while live',
                },
                {
                  key: 'persistentMemory',
                  label: 'Persistent Memory',
                  hint: 'Remember preferences and topics across sessions',
                },
                {
                  key: 'visualExplanations',
                  label: 'Visual Explanations',
                  hint: 'Interactive highlights, steps & diagrams',
                },
              ] as const
            ).map((item) => {
              const checked = liveTutorSettings[item.key];
              return (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-3 py-1.5 border-t first:border-t-0 border-[#E7EBF3]/70 dark:border-[#24324D]/70"
                >
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-semibold text-[#172033] dark:text-slate-100">
                      {item.label}
                    </div>
                    <div className="text-[11px] text-[#748097] dark:text-slate-400">
                      {item.hint}
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    aria-label={item.label}
                    onClick={() => {
                      if (
                        item.key === 'screenAwareness' &&
                        !checked &&
                        !liveTutorSettings.screenConsentGranted
                      ) {
                        setIsScreenConsentOpen(true);
                        return;
                      }
                      setLiveTutorSetting(item.key, !checked);
                    }}
                    className={`min-h-[32px] min-w-[54px] px-2.5 rounded-xl text-[11px] font-bold transition-colors shrink-0 ${
                      checked
                        ? 'bg-[#192D5A] dark:bg-[#315FE8] text-white'
                        : 'border border-[#DCE3F0] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[#64748B] dark:text-slate-400'
                    }`}
                  >
                    {checked ? 'ON' : 'OFF'}
                  </button>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-3 p-3.5 rounded-[14px] bg-[#F8FAFF] dark:bg-[#0E1628] border border-[#E7EBF3] dark:border-[#24324D]">
            <span className="text-sm font-semibold text-[#172033] dark:text-slate-100">
              Connection Status
            </span>
            <StatusPill
              tone={isOnline ? 'success' : 'warning'}
              icon={isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            >
              {isOnline ? 'Online · AI Ready' : 'Offline Mode'}
            </StatusPill>
          </div>

          <div className="rounded-[14px] border border-[#E7EBF3] dark:border-[#24324D] divide-y divide-[#E7EBF3] dark:divide-[#24324D] bg-white dark:bg-[#131C31]">
            <div className="flex items-center justify-between px-4 py-3 text-sm">
              <span className="text-[#748097] dark:text-slate-400">Saved Notes</span>
              <span className="font-bold text-[#172033] dark:text-slate-100 tabular-nums">
                {notes.length}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-3 text-sm">
              <span className="text-[#748097] dark:text-slate-400">Flashcard Decks</span>
              <span className="font-bold text-[#172033] dark:text-slate-100 tabular-nums">
                {flashcardSets.length}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-3 text-sm">
              <span className="text-[#748097] dark:text-slate-400">Mock Exams / Quizzes</span>
              <span className="font-bold text-[#172033] dark:text-slate-100 tabular-nums">
                {quizSets.length}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-3 text-sm">
              <span className="text-[#748097] dark:text-slate-400">Offline Sync Queue</span>
              <span className="font-bold text-[#172033] dark:text-slate-100 tabular-nums">
                {pendingSummaries.length}
              </span>
            </div>
          </div>

          <PWAInstallButton variant="sidebar" />

          <button
            type="button"
            onClick={() => setIsConfirmClearOpen(true)}
            className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-[12px] border border-rose-200 dark:border-rose-500/35 text-[#C94D5B] dark:text-rose-300 hover:bg-[#FFF0F2] dark:hover:bg-rose-500/15 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/35"
          >
            <Trash2 className="w-4 h-4" />
            <span>Clear Local Cached Library</span>
          </button>

          {clearedNotice && (
            <p className="text-xs font-semibold text-[#187B62] dark:text-emerald-400 text-center">
              Local library cleared.
            </p>
          )}
        </div>
      </BottomSheet>

      <BottomSheet
        isOpen={isMemoryManagerOpen}
        onClose={() => setIsMemoryManagerOpen(false)}
        title="Pro Learning Memory"
        description="Inspect, approve, edit, export, or clear saved learning facts."
        maxWidthClass="sm:max-w-lg"
      >
        <MemoryPanel />
      </BottomSheet>

      <ScreenConsentModal
        isOpen={isScreenConsentOpen}
        onAccept={() => {
          setLiveTutorSetting('screenConsentGranted', true);
          setLiveTutorSetting('screenAwareness', true);
          setIsScreenConsentOpen(false);
        }}
        onDecline={() => setIsScreenConsentOpen(false)}
      />

      <ConfirmDialog
        isOpen={isConfirmClearOpen}
        onClose={() => setIsConfirmClearOpen(false)}
        onConfirm={handleClearLibrary}
        title="Clear local library?"
        description="This removes all saved notes, flashcard decks, practice quizzes, and queued summaries stored on this device. This cannot be undone."
        confirmLabel="Clear Library"
        tone="danger"
      />
    </div>
  );
}
