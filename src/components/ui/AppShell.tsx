import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  BookOpen,
  BrainCircuit,
  FileText,
  Folder,
  GraduationCap,
  HelpCircle,
  Home,
  LayoutGrid,
  Lightbulb,
  ListChecks,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  Sun,
  Trash2,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { ThemeMode, useStore } from '../../store/useStore';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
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
    description: 'Study launchpad and recent library',
    group: 'Workspace',
    icon: Home,
  },
  {
    id: 'new',
    label: 'New Summary',
    shortLabel: 'Create',
    description: 'Summarize text, textbook photos, or links',
    group: 'Workspace',
    icon: Plus,
  },
  {
    id: 'study',
    label: 'Study Mode',
    shortLabel: 'Learn',
    description: 'Structured Madhyamik concept lessons',
    group: 'Learn & Solve',
    icon: Lightbulb,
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
    id: 'questions',
    label: 'Question Bank',
    shortLabel: 'Questions',
    description: 'MCQ, VSA, SA, and LA exam questions',
    group: 'Practice & Revise',
    icon: HelpCircle,
  },
  {
    id: 'practice',
    label: 'Practice Generator',
    shortLabel: 'Practice',
    description: 'Interactive timed-style test session',
    group: 'Practice & Revise',
    icon: ListChecks,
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
    id: 'exam',
    label: 'Exam Booster',
    shortLabel: 'Booster',
    description: 'Generate MCQs from your saved notes',
    group: 'Practice & Revise',
    icon: GraduationCap,
  },
  {
    id: 'notes',
    label: 'History',
    shortLabel: 'History',
    description: 'Browse chats, summaries, questions, and study notes',
    group: 'Library',
    icon: Folder,
  },
  {
    id: 'flashcards',
    label: 'Flashcards',
    shortLabel: 'Cards',
    description: 'Active recall decks from saved notes',
    group: 'Library',
    icon: BrainCircuit,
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
  topBanner?: React.ReactNode;
  children: React.ReactNode;
}

export function AppShell({
  activeTab,
  onTabChange,
  onSelectNote,
  topBanner,
  children,
}: AppShellProps) {
  const { notes, flashcardSets, quizSets, pendingSummaries, theme, setTheme, clearLibrary, addToast } = useStore();
  const isOnline = useOnlineStatus();
  const [isRailCollapsed, setIsRailCollapsed] = useState(false);
  const [isToolsOpen, setIsToolsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isConfirmClearOpen, setIsConfirmClearOpen] = useState(false);
  const [clearedNotice, setClearedNotice] = useState(false);

  const activeTitle = getTabTitle(activeTab);

  const isLearnSection = ['study', 'notemaker', 'homework'].includes(activeTab);
  const isPracticeSection = ['practice', 'questions', 'revision', 'exam'].includes(activeTab);
  const isLibrarySection = ['notes', 'note-view', 'flashcards'].includes(activeTab);

  const handleNavigate = (tab: string) => {
    onTabChange(tab);
    setIsToolsOpen(false);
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

  return (
    <div className="flex h-screen bg-[#F8FAFC] dark:bg-[#0B1120] text-[#111827] dark:text-slate-100 overflow-hidden print:h-auto print:overflow-visible print:bg-white">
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
          'hidden md:flex flex-col shrink-0 bg-white border-r border-[#E5E7EB] transition-[width] duration-200 ease-out print:hidden',
          isRailCollapsed ? 'w-[76px]' : 'w-64'
        )}
      >
        <div
          className={cn(
            'h-16 px-4 border-b border-[#E5E7EB] flex items-center',
            isRailCollapsed ? 'justify-center' : 'justify-between'
          )}
        >
          {!isRailCollapsed && (
            <button
              type="button"
              onClick={() => handleNavigate('home')}
              className="flex items-center gap-2.5 text-left rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/40"
            >
              <div className="w-8 h-8 rounded-xl bg-[#2563EB] text-white flex items-center justify-center shadow-sm">
                <BookOpen className="w-4 h-4" />
              </div>
              <div className="leading-tight">
                <span className="font-display text-base font-bold text-[#111827] block">
                  PRO
                </span>
                <span className="text-[11px] text-[#64748B] font-medium block">
                  Madhyamik Class 10
                </span>
              </div>
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsRailCollapsed((prev) => !prev)}
            aria-label={isRailCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={isRailCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-xl text-[#64748B] hover:text-[#111827] hover:bg-[#F1F5F9] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35"
          >
            {isRailCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {NAV_GROUPS.map((group) => {
            const items = NAV_ITEMS.filter((item) => item.group === group);
            return (
              <div key={group} className="space-y-1">
                {!isRailCollapsed && (
                  <p className="px-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#64748B] mb-1.5">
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
                        'relative w-full flex items-center gap-3 min-h-[40px] rounded-xl text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35',
                        isRailCollapsed ? 'justify-center px-2' : 'px-3',
                        isActive
                          ? 'text-[#1D4ED8]'
                          : 'text-[#475569] hover:text-[#111827] hover:bg-[#F8FAFC]'
                      )}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="desktop-nav-active"
                          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                          className="absolute inset-0 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE]"
                          aria-hidden="true"
                        />
                      )}
                      <Icon
                        className={cn(
                          'w-[18px] h-[18px] relative z-10 shrink-0',
                          isActive ? 'text-[#2563EB]' : 'text-current'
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
            <div className="pt-2 border-t border-[#E5E7EB]">
              <p className="px-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#64748B] mb-2">
                Recent History
              </p>
              <div className="space-y-0.5">
                {notes.slice(0, 4).map((note) => (
                  <button
                    key={note.id}
                    type="button"
                    onClick={() => onSelectNote(note.id)}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs text-[#475569] hover:text-[#111827] hover:bg-[#F8FAFC] transition-colors truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35"
                  >
                    <FileText className="w-3.5 h-3.5 shrink-0 text-[#94A3B8]" />
                    <span className="truncate">{note.title || 'Untitled Entry'}</span>
                  </button>
                ))}
                {notes.length === 0 && (
                  <p className="px-2.5 text-xs text-[#94A3B8]">No history yet</p>
                )}
              </div>
            </div>
          )}
        </nav>

        <div className="p-3 border-t border-[#E5E7EB] space-y-2">
          {!isRailCollapsed && <PWAInstallButton variant="sidebar" />}
          <div
            className={cn(
              'flex items-center gap-2 px-2.5 py-1.5 text-xs text-[#64748B]',
              isRailCollapsed && 'justify-center px-0'
            )}
            title={isOnline ? 'Online · AI Ready' : `Offline · ${notes.length} cached`}
          >
            {isOnline ? (
              <Wifi className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
            )}
            {!isRailCollapsed && (
              <span className="truncate tabular-nums">
                {isOnline
                  ? 'Online · AI Ready'
                  : `Offline · ${notes.length} note${notes.length === 1 ? '' : 's'} cached`}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            title={isRailCollapsed ? 'Settings & Storage' : undefined}
            aria-label="Settings and storage"
            className={cn(
              'w-full flex items-center gap-3 min-h-[40px] rounded-xl text-sm font-medium text-[#475569] hover:text-[#111827] hover:bg-[#F8FAFC] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35',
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
        {/* Compact Mobile Top App Bar (<= 56px + safe-area) */}
        <header className="md:hidden sticky top-0 z-30 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-md border-b border-[#E5E7EB] pt-safe print:hidden">
          <div className="h-14 px-3.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => handleNavigate('home')}
                aria-label="Go to Study Home"
                className="w-9 h-9 rounded-xl bg-[#2563EB] text-white flex items-center justify-center shrink-0 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/40"
              >
                <BookOpen className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <span className="font-display text-sm font-bold text-[#111827] block truncate">
                  {activeTab === 'home' ? 'PRO' : activeTitle}
                </span>
                <span className="text-[11px] text-[#64748B] block truncate">
                  {isOnline ? 'Madhyamik Study OS' : 'Offline · Local Library'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <PWAInstallButton variant="compact" />
              <button
                type="button"
                onClick={() => setIsToolsOpen(true)}
                aria-label="All study tools"
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl text-[#475569] hover:text-[#111827] hover:bg-[#F1F5F9] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35"
              >
                <LayoutGrid className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => setIsSettingsOpen(true)}
                aria-label="Open settings and storage"
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl text-[#475569] hover:text-[#111827] hover:bg-[#F1F5F9] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35"
              >
                <Settings className="w-5 h-5" />
              </button>
            </div>
          </div>
        </header>

        {/* Offline / Sync Banner */}
        {topBanner && <div className="print:hidden">{topBanner}</div>}

        {/* Scrollable Content Canvas */}
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 overflow-y-auto overflow-x-hidden pb-24 md:pb-8 focus:outline-none print:overflow-visible print:pb-0"
        >
          {children}
        </main>

        {/* Mobile Bottom Navigation Bar */}
        <nav
          aria-label="Mobile navigation"
          className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-md border-t border-[#E5E7EB] pb-safe print:hidden"
        >
          <div className="grid grid-cols-5 items-center h-16 px-1">
            <button
              type="button"
              onClick={() => handleNavigate('home')}
              aria-current={activeTab === 'home' ? 'page' : undefined}
              className={cn(
                'relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35',
                activeTab === 'home' ? 'text-[#2563EB]' : 'text-[#64748B]'
              )}
            >
              {activeTab === 'home' && (
                <motion.span
                  layoutId="mobile-nav-indicator"
                  className="absolute top-0.5 w-6 h-0.5 rounded-full bg-[#2563EB]"
                  aria-hidden="true"
                />
              )}
              <Home className="w-5 h-5" />
              <span className="text-[11px] font-medium mt-1">Home</span>
            </button>

            <button
              type="button"
              onClick={() => handleNavigate('study')}
              aria-current={isLearnSection ? 'page' : undefined}
              className={cn(
                'relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35',
                isLearnSection ? 'text-[#2563EB]' : 'text-[#64748B]'
              )}
            >
              {isLearnSection && (
                <motion.span
                  layoutId="mobile-nav-indicator"
                  className="absolute top-0.5 w-6 h-0.5 rounded-full bg-[#2563EB]"
                  aria-hidden="true"
                />
              )}
              <Lightbulb className="w-5 h-5" />
              <span className="text-[11px] font-medium mt-1">Learn</span>
            </button>

            {/* Visually Distinct Create Action -> opens New Summary ('new') */}
            <div className="flex items-center justify-center">
              <motion.button
                type="button"
                onClick={() => handleNavigate('new')}
                whileTap={{ scale: 0.94 }}
                aria-label="Create New Summary"
                aria-current={activeTab === 'new' ? 'page' : undefined}
                className={cn(
                  'flex flex-col items-center justify-center w-12 h-11 rounded-2xl transition-colors shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/45 focus-visible:ring-offset-2',
                  activeTab === 'new'
                    ? 'bg-[#1D4ED8] text-white ring-2 ring-[#BFDBFE]'
                    : 'bg-[#2563EB] text-white hover:bg-[#1D4ED8]'
                )}
              >
                <Plus className="w-5 h-5" />
              </motion.button>
            </div>

            <button
              type="button"
              onClick={() => handleNavigate('practice')}
              aria-current={isPracticeSection ? 'page' : undefined}
              className={cn(
                'relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35',
                isPracticeSection ? 'text-[#2563EB]' : 'text-[#64748B]'
              )}
            >
              {isPracticeSection && (
                <motion.span
                  layoutId="mobile-nav-indicator"
                  className="absolute top-0.5 w-6 h-0.5 rounded-full bg-[#2563EB]"
                  aria-hidden="true"
                />
              )}
              <ListChecks className="w-5 h-5" />
              <span className="text-[11px] font-medium mt-1">Practice</span>
            </button>

            <button
              type="button"
              onClick={() => handleNavigate('notes')}
              aria-current={isLibrarySection ? 'page' : undefined}
              className={cn(
                'relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35',
                isLibrarySection ? 'text-[#2563EB]' : 'text-[#64748B]'
              )}
            >
              {isLibrarySection && (
                <motion.span
                  layoutId="mobile-nav-indicator"
                  className="absolute top-0.5 w-6 h-0.5 rounded-full bg-[#2563EB]"
                  aria-hidden="true"
                />
              )}
              <Folder className="w-5 h-5" />
              <span className="text-[11px] font-medium mt-1">Library</span>
            </button>
          </div>
        </nav>
      </div>

      {/* All Study Tools Drawer / Bottom Sheet */}
      <BottomSheet
        isOpen={isToolsOpen}
        onClose={() => setIsToolsOpen(false)}
        title="Madhyamik Study Tools"
        description="Jump to any learning, practice, or library workspace."
      >
        <div className="space-y-5">
          {NAV_GROUPS.filter((g) => g !== 'Workspace').map((group) => {
            const items = NAV_ITEMS.filter((item) => item.group === group);
            return (
              <div key={group} className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#64748B]">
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
            <div className="space-y-2 pt-2 border-t border-[#E5E7EB]">
              <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#64748B]">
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
                    className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-[#F8FAFC] hover:bg-[#EFF6FF] text-left text-sm text-[#111827] transition-colors"
                  >
                    <span className="truncate font-medium">
                      {note.title || 'Untitled Entry'}
                    </span>
                    <span className="text-xs text-[#64748B] shrink-0">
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
        description="Manage locally cached Madhyamik study materials."
        maxWidthClass="sm:max-w-md"
      >
        <div className="space-y-4">
          <div className="space-y-2 p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E5E7EB]">
            <span className="text-xs font-semibold uppercase tracking-[0.04em] text-[#64748B] block">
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

          <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E5E7EB]">
            <span className="text-sm font-medium text-[#111827]">Connection Status</span>
            <StatusPill
              tone={isOnline ? 'success' : 'warning'}
              icon={isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            >
              {isOnline ? 'Online · AI Ready' : 'Offline Mode'}
            </StatusPill>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] divide-y divide-[#E5E7EB] bg-white">
            <div className="flex items-center justify-between px-4 py-3 text-sm">
              <span className="text-[#475569]">Saved Notes</span>
              <span className="font-semibold text-[#111827] tabular-nums">{notes.length}</span>
            </div>
            <div className="flex items-center justify-between px-4 py-3 text-sm">
              <span className="text-[#475569]">Flashcard Sets</span>
              <span className="font-semibold text-[#111827] tabular-nums">{flashcardSets.length}</span>
            </div>
            <div className="flex items-center justify-between px-4 py-3 text-sm">
              <span className="text-[#475569]">Practice Quizzes</span>
              <span className="font-semibold text-[#111827] tabular-nums">{quizSets.length}</span>
            </div>
            <div className="flex items-center justify-between px-4 py-3 text-sm">
              <span className="text-[#475569]">Offline Sync Queue</span>
              <span className="font-semibold text-[#111827] tabular-nums">{pendingSummaries.length}</span>
            </div>
          </div>

          <p className="text-xs text-[#64748B] leading-relaxed">
            Saved notes, flashcard sets, and quizzes remain available offline in your browser
            storage. Generating new AI summaries, lessons, or questions requires an internet
            connection.
          </p>

          <PWAInstallButton variant="sidebar" />

          <button
            type="button"
            onClick={() => setIsConfirmClearOpen(true)}
            className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/35"
          >
            <Trash2 className="w-4 h-4" />
            <span>Clear Local Cached Library</span>
          </button>

          {clearedNotice && (
            <p className="text-xs font-medium text-[#16A34A] text-center">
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
        description="This removes all saved notes, flashcard sets, practice quizzes, and queued summaries stored on this device. This cannot be undone."
        confirmLabel="Clear Library"
        tone="danger"
      />
    </div>
  );
}
