import React, { useState } from 'react';
import {
  FileText,
  BookOpen,
  BrainCircuit,
  GraduationCap,
  Settings,
  History,
  Plus,
  X,
  Zap,
  ListChecks,
  HelpCircle,
  Home,
  MessageSquare,
  Wifi,
  WifiOff,
  Trash2,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { useStore } from '../store/useStore';
import { inferHistoryOrigin, HISTORY_ORIGIN_META } from '../lib/historyUtils';
import { renderOriginIcon } from './HistoryView';
import { PWAInstallButton } from './PWAInstallButton';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { PracticeSubTab } from './PracticeHub';

interface SidebarProps {
  activeTab: string;
  practiceSubTab?: PracticeSubTab;
  setActiveTab: (tab: string) => void;
  onSelectNote: (noteId: string) => void;
  isOpen: boolean;
  setIsOpen: (isOpen: boolean) => void;
}

export function Sidebar({
  activeTab,
  practiceSubTab = 'practice',
  setActiveTab,
  onSelectNote,
  isOpen,
  setIsOpen,
}: SidebarProps) {
  const { notes, flashcardSets, quizSets, pendingSummaries } = useStore();
  const isOnline = useOnlineStatus();
  const [showSettings, setShowSettings] = useState(false);
  const [clearedNotice, setClearedNotice] = useState(false);

  const navItems = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'study', label: 'Study Chat', icon: MessageSquare },
    { id: 'practice', label: 'Practice Mode', icon: ListChecks },
    { id: 'exam', label: 'Quiz', icon: GraduationCap },
    { id: 'flashcards', label: 'Flashcards', icon: BrainCircuit },
    { id: 'new', label: 'Summary', icon: Plus },
    { id: 'notemaker', label: 'Create Notes', icon: FileText },
    { id: 'questions', label: 'Question Bank', icon: HelpCircle },
    { id: 'revision', label: 'Revision', icon: Zap },
    { id: 'homework', label: 'Homework', icon: BookOpen },
    { id: 'notes', label: 'History', icon: History },
  ];

  const isNavItemActive = (id: string) => {
    if (activeTab === 'practice') {
      if (id === 'practice') return practiceSubTab === 'practice';
      if (id === 'exam') return practiceSubTab === 'quiz';
      if (id === 'flashcards') return practiceSubTab === 'flashcards';
      return false;
    }
    if (id === 'notes' && activeTab === 'note-view') return true;
    return activeTab === id;
  };

  return (
    <div
      className={cn(
        'fixed inset-y-0 left-0 z-50 w-64 bg-gray-50 border-r border-gray-200 flex flex-col transform transition-transform duration-300 ease-in-out md:relative md:translate-x-0',
        isOpen ? 'translate-x-0' : '-translate-x-full'
      )}
    >
      <div className="p-6 flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            setActiveTab('home');
            setIsOpen(false);
          }}
          className="text-xl font-bold text-gray-900 flex items-center gap-2"
        >
          <BookOpen className="w-6 h-6 text-blue-600" />
          PRO
        </button>
        <button
          className="md:hidden p-2 text-gray-500 hover:bg-gray-200 rounded-lg"
          onClick={() => setIsOpen(false)}
          aria-label="Close menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-4 space-y-1 overflow-y-auto mt-4">
        {navItems.map((item) => {
          const Icon = item.icon;
          // Hide tabs already represented directly in the mobile bottom bar
          const isMainTab = ['home', 'study', 'practice', 'notes'].includes(item.id);
          const isActive = isNavItemActive(item.id);
          return (
            <button
              key={item.id}
              onClick={() => {
                setActiveTab(item.id);
                setIsOpen(false);
              }}
              className={cn(
                'w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors',
                isActive
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900',
                isMainTab ? 'hidden md:flex' : 'flex'
              )}
            >
              <Icon className="w-5 h-5" />
              {item.label}
            </button>
          );
        })}

        <div className="mt-8">
          <h3 className="px-3 text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">
            Recent History
          </h3>
          <div className="space-y-1">
            {notes.slice(0, 5).map((note) => {
              const origin = inferHistoryOrigin(note);
              const originMeta = HISTORY_ORIGIN_META[origin];
              return (
                <button
                  key={note.id}
                  onClick={() => {
                    onSelectNote(note.id);
                    setIsOpen(false);
                  }}
                  title={`${originMeta.label}: ${note.title || 'Untitled Entry'}`}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-gray-600 hover:bg-gray-100 hover:text-gray-900 truncate"
                >
                  <span className={cn('flex-shrink-0', originMeta.textClass)}>
                    {renderOriginIcon(origin, 'w-4 h-4')}
                  </span>
                  <span className="truncate flex-1 text-left">{note.title || 'Untitled Entry'}</span>
                </button>
              );
            })}
            {notes.length === 0 && (
              <p className="px-3 text-sm text-gray-400 italic">No history yet</p>
            )}
          </div>
        </div>
      </nav>

      <div className="p-4 border-t border-gray-200 space-y-2 pb-safe">
        <PWAInstallButton variant="sidebar" />
        <div className="flex items-center gap-2 px-3 py-1.5 text-xs text-gray-500">
          {isOnline ? (
            <>
              <Wifi className="w-3.5 h-3.5 text-emerald-600" />
              <span>Online</span>
            </>
          ) : (
            <>
              <WifiOff className="w-3.5 h-3.5 text-amber-600" />
              <span>Offline · {notes.length} note{notes.length === 1 ? '' : 's'}</span>
            </>
          )}
        </div>
        <button
          onClick={() => setShowSettings(true)}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-gray-600 hover:bg-gray-100 hover:text-gray-900"
        >
          <Settings className="w-5 h-5" />
          Settings
        </button>
      </div>

      {showSettings && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setShowSettings(false)}>
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-xl space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-gray-900">App Settings &amp; Storage</h3>
              <button
                onClick={() => setShowSettings(false)}
                className="p-1 text-gray-400 hover:text-gray-700 rounded-lg"
                aria-label="Close settings"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-gray-50 rounded-xl p-3.5 text-xs text-gray-600 space-y-1.5">
              <div className="flex justify-between">
                <span>Connection Status</span>
                <span className="font-semibold text-gray-900">{isOnline ? 'Online' : 'Offline'}</span>
              </div>
              <div className="flex justify-between">
                <span>History Items</span>
                <span className="font-semibold text-gray-900">{notes.length}</span>
              </div>
              <div className="flex justify-between">
                <span>Flashcard Sets</span>
                <span className="font-semibold text-gray-900">{flashcardSets.length}</span>
              </div>
              <div className="flex justify-between">
                <span>Practice Quizzes</span>
                <span className="font-semibold text-gray-900">{quizSets.length}</span>
              </div>
              <div className="flex justify-between">
                <span>Offline Sync Queue</span>
                <span className="font-semibold text-gray-900">{pendingSummaries.length}</span>
              </div>
            </div>
            <button
              onClick={() => {
                useStore.setState({
                  notes: [],
                  flashcardSets: [],
                  quizSets: [],
                  pendingSummaries: [],
                  activeChatSessionId: null,
                });
                setClearedNotice(true);
                setTimeout(() => setClearedNotice(false), 3000);
              }}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold transition-colors"
            >
              <Trash2 className="w-4 h-4" /> Clear Local Cached Library
            </button>
            {clearedNotice && (
              <p className="text-xs text-emerald-700 text-center">Local library cleared.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
