import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  BookOpen,
  FileText,
  HelpCircle,
  History as HistoryIcon,
  MessageSquare,
  PenLine,
  Plus,
  Search,
  Trash2,
  Zap,
} from 'lucide-react';
import { useStore, type Note } from '../store/useStore';
import {
  formatHistoryTimestamp,
  getHistoryDateGroup,
  getHistoryPreview,
  HISTORY_ORIGIN_META,
  inferHistoryOrigin,
  type HistoryDateGroup,
  type HistoryOrigin,
} from '../lib/historyUtils';
import { ConfirmDialog } from './ui/Modal';
import { PageHeader } from './ui/Typography';
import { PrimaryButton, SecondaryButton } from './ui/Button';
import { NoteView } from './NoteView';
import { cn } from '../lib/utils';

interface HistoryViewProps {
  onSelectNote: (id: string) => void;
  onResumeChat?: (id: string) => void;
  onCreateNew?: () => void;
  onStartChat?: () => void;
  onOpenFlashcards?: () => void;
  onOpenQuiz?: () => void;
  focusSearchSignal?: number;
}

const ORIGIN_FILTER_ORDER: HistoryOrigin[] = [
  'chat',
  'summary',
  'questions',
  'homework',
  'notes',
  'revision',
];

const DATE_GROUP_ORDER: HistoryDateGroup[] = [
  'Today',
  'Yesterday',
  'Previous 7 Days',
  'Earlier',
];

const CARD_BADGE_CLASS: Record<HistoryOrigin, string> = {
  chat: 'bg-[#EDF2FF] text-[#315FE8] dark:bg-[#1D325E] dark:text-[#60A5FA]',
  summary: 'bg-[#E9F6F1] text-[#187B62] dark:bg-emerald-500/15 dark:text-emerald-400',
  questions: 'bg-[#FFF4E7] text-[#C27A25] dark:bg-amber-500/15 dark:text-amber-400',
  homework: 'bg-[#F3EFFF] text-[#7954C7] dark:bg-violet-500/15 dark:text-violet-400',
  notes: 'bg-[#E8F5F6] text-[#267F87] dark:bg-cyan-500/15 dark:text-cyan-400',
  revision: 'bg-[#FFF4E7] text-[#C27A25] dark:bg-amber-500/15 dark:text-amber-400',
};

export function renderOriginIcon(origin: HistoryOrigin, className = 'w-4 h-4') {
  switch (origin) {
    case 'chat':
      return <MessageSquare className={className} />;
    case 'summary':
      return <FileText className={className} />;
    case 'questions':
      return <HelpCircle className={className} />;
    case 'homework':
      return <BookOpen className={className} />;
    case 'revision':
      return <Zap className={className} />;
    case 'notes':
      return <PenLine className={className} />;
  }
}

export function HistoryView({
  onResumeChat,
  onCreateNew,
  onStartChat,
  onOpenFlashcards,
  onOpenQuiz,
  focusSearchSignal,
}: HistoryViewProps) {
  const {
    notes,
    addNote,
    deleteNote,
    restoreNote,
    clearLibrary,
    addToast,
  } = useStore();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOrigin, setSelectedOrigin] = useState<HistoryOrigin | 'all'>('all');
  const [selectedFolder, setSelectedFolder] = useState<string>('all');
  const [activeDesktopNoteId, setActiveDesktopNoteId] = useState<string | null>(
    () => notes[0]?.id ?? null
  );
  const [itemPendingDelete, setItemPendingDelete] = useState<Note | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusSearchSignal && focusSearchSignal > 0) {
      const timer = window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(timer);
    }
  }, [focusSearchSignal]);

  const folderOptions = useMemo(() => {
    const set = new Set<string>();
    for (const item of notes) {
      if (item.folder?.trim()) {
        set.add(item.folder.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [notes]);

  const originCounts = useMemo(() => {
    const counts: Record<HistoryOrigin, number> = {
      chat: 0,
      summary: 0,
      questions: 0,
      homework: 0,
      notes: 0,
      revision: 0,
    };
    for (const item of notes) {
      const origin = inferHistoryOrigin(item);
      counts[origin] += 1;
    }
    return counts;
  }, [notes]);

  const sortedAndFiltered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...notes]
      .sort((a, b) => {
        const ta = Date.parse(a.date || '') || 0;
        const tb = Date.parse(b.date || '') || 0;
        return tb - ta;
      })
      .filter((item) => {
        const origin = inferHistoryOrigin(item);
        const originMeta = HISTORY_ORIGIN_META[origin];
        if (selectedOrigin !== 'all' && origin !== selectedOrigin) {
          return false;
        }
        if (selectedFolder !== 'all' && (item.folder || 'Uncategorized') !== selectedFolder) {
          return false;
        }
        if (!q) return true;
        return (
          (item.title ?? '').toLowerCase().includes(q) ||
          (item.summary ?? '').toLowerCase().includes(q) ||
          (item.originalText ?? '').toLowerCase().includes(q) ||
          (item.folder ?? '').toLowerCase().includes(q) ||
          originMeta.label.toLowerCase().includes(q) ||
          (item.originDetail ?? '').toLowerCase().includes(q)
        );
      });
  }, [notes, searchQuery, selectedOrigin, selectedFolder]);

  // Keep a valid desktop preview note selected whenever filter results update
  useEffect(() => {
    if (sortedAndFiltered.length === 0) {
      setActiveDesktopNoteId(null);
      return;
    }
    if (!activeDesktopNoteId || !sortedAndFiltered.some((n) => n.id === activeDesktopNoteId)) {
      setActiveDesktopNoteId(sortedAndFiltered[0].id);
    }
  }, [sortedAndFiltered, activeDesktopNoteId]);

  const groupedItems = useMemo(() => {
    const groups = new Map<HistoryDateGroup, Note[]>();
    for (const group of DATE_GROUP_ORDER) {
      groups.set(group, []);
    }
    const nowMs = Date.now();
    for (const item of sortedAndFiltered) {
      const bucket = getHistoryDateGroup(item.date, nowMs);
      groups.get(bucket)?.push(item);
    }
    return DATE_GROUP_ORDER.map((group) => ({
      group,
      items: groups.get(group) ?? [],
    })).filter((entry) => entry.items.length > 0);
  }, [sortedAndFiltered]);

  const visibleFilterOrigins = ORIGIN_FILTER_ORDER.filter(
    (origin) =>
      origin === 'chat' ||
      origin === 'summary' ||
      origin === 'questions' ||
      originCounts[origin] > 0
  );

  const handleCreateBlankNote = () => {
    const id = `note-${Date.now()}`;
    const newNote: Note = {
      id,
      title: 'Untitled Study Note',
      originalText: 'Personal note',
      summary: '# Untitled Study Note\n\nWrite your formulas, definitions, and revision points here.',
      date: new Date().toISOString(),
      folder: selectedFolder !== 'all' ? selectedFolder : 'Personal Notes',
      origin: 'notes',
      originDetail: 'Blank Note',
      syncSource: 'local',
    };
    addNote(newNote);
    setSelectedOrigin('all');
    setSearchQuery('');
    setActiveDesktopNoteId(id);
    addToast({
      title: 'Blank note created',
      description: 'Click Edit to customize your title and notes.',
      tone: 'success',
    });
  };

  const handleDeleteConfirmed = (target: Note) => {
    const originalIndex = notes.findIndex((n) => n.id === target.id);
    deleteNote(target.id);
    addToast({
      title: 'Removed from library',
      description: target.title || 'Saved item deleted.',
      tone: 'info',
      actionLabel: 'Undo',
      onAction: () => restoreNote(target, originalIndex >= 0 ? originalIndex : 0),
    });
  };

  return (
    <div className="min-h-full bg-[#F5F7FB] dark:bg-[#09101D] text-[#172033] dark:text-slate-100">
      <div className="max-w-[1480px] mx-auto px-3.5 sm:px-6 md:px-8 pt-safe py-5 sm:py-7 space-y-5">
        <PageHeader
          eyebrow="Your personal library"
          title="My notes"
          description="Keep summaries, solved problems, study sheets, and AI tutor chats organised."
          actions={
            <>
              {notes.length > 0 && (
                <SecondaryButton
                  tone="danger"
                  onClick={() => setConfirmClearAll(true)}
                  className="!min-h-[38px] !rounded-[10px] !px-3 !text-xs !font-bold"
                >
                  Clear all
                </SecondaryButton>
              )}
              {onCreateNew && (
                <SecondaryButton
                  onClick={onCreateNew}
                  leftIcon={<FileText className="w-3.5 h-3.5" />}
                  className="!min-h-[38px] !rounded-[10px] !px-3.5 !text-xs !font-bold hidden sm:inline-flex"
                >
                  New summary
                </SecondaryButton>
              )}
              <PrimaryButton
                variant="brand"
                onClick={handleCreateBlankNote}
                leftIcon={<Plus className="w-4 h-4" />}
                className="!min-h-[38px] !rounded-[10px] !px-3.5 !text-xs !font-bold !bg-[#315FE8] hover:!bg-[#2448C7]"
              >
                New note
              </PrimaryButton>
            </>
          }
        />

        {/* Type Filter Pills & Subject Dropdown */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Filter library by type"
            className="flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
          >
            <button
              type="button"
              role="tab"
              aria-selected={selectedOrigin === 'all'}
              onClick={() => setSelectedOrigin('all')}
              className={cn(
                'px-4 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 transition-colors border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/35',
                selectedOrigin === 'all'
                  ? 'bg-[#111B32] dark:bg-white border-[#111B32] dark:border-white text-white dark:text-[#09101D] font-bold'
                  : 'bg-white dark:bg-[#131C31] border-[#E7EBF3] dark:border-[#24324D] text-[#68758B] dark:text-slate-300 font-semibold hover:text-[#172033] dark:hover:text-white'
              )}
            >
              All ({notes.length})
            </button>
            {visibleFilterOrigins.map((origin) => {
              const meta = HISTORY_ORIGIN_META[origin];
              const isActive = selectedOrigin === origin;
              return (
                <button
                  key={origin}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setSelectedOrigin(origin)}
                  className={cn(
                    'px-4 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 transition-colors border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/35',
                    isActive
                      ? 'bg-[#111B32] dark:bg-white border-[#111B32] dark:border-white text-white dark:text-[#09101D] font-bold'
                      : 'bg-white dark:bg-[#131C31] border-[#E7EBF3] dark:border-[#24324D] text-[#68758B] dark:text-slate-300 font-semibold hover:text-[#172033] dark:hover:text-white'
                  )}
                >
                  {meta.label}
                </button>
              );
            })}
          </div>

          {folderOptions.length > 0 && (
            <div className="shrink-0">
              <select
                aria-label="Filter by subject or folder"
                value={selectedFolder}
                onChange={(e) => setSelectedFolder(e.target.value)}
                className="w-full sm:w-auto min-h-[36px] px-3 py-1.5 bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[10px] text-xs font-semibold text-[#566177] dark:text-slate-200 outline-none focus:border-[#315FE8]"
              >
                <option value="all">All subjects</option>
                {folderOptions.map((folder) => (
                  <option key={folder} value={folder}>
                    {folder}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Empty State */}
        {notes.length === 0 ? (
          <div className="rounded-[18px] bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] p-8 sm:p-10 text-center space-y-4 shadow-[0_4px_18px_rgba(25,41,74,0.045)]">
            <div className="w-12 h-12 rounded-[14px] bg-[#EDF2FF] dark:bg-[#1D325E] text-[#315FE8] dark:text-blue-400 flex items-center justify-center mx-auto">
              <HistoryIcon className="w-6 h-6" />
            </div>
            <div className="space-y-1.5 max-w-md mx-auto">
              <h2 className="font-display text-base font-extrabold text-[#172033] dark:text-white">
                Your library is empty
              </h2>
              <p className="text-xs sm:text-sm text-[#748097] dark:text-slate-400 leading-relaxed">
                Summaries, AI Study conversations, solved homework, and note maker sheets will appear here automatically.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              {onStartChat && (
                <PrimaryButton
                  variant="brand"
                  onClick={onStartChat}
                  leftIcon={<MessageSquare className="w-4 h-4" />}
                  className="!bg-[#315FE8] hover:!bg-[#2448C7]"
                >
                  Start AI Study
                </PrimaryButton>
              )}
              {onCreateNew && (
                <SecondaryButton
                  onClick={onCreateNew}
                  leftIcon={<Plus className="w-4 h-4" />}
                >
                  New summary
                </SecondaryButton>
              )}
              <SecondaryButton
                onClick={handleCreateBlankNote}
                leftIcon={<PenLine className="w-4 h-4" />}
              >
                Blank note
              </SecondaryButton>
            </div>
          </div>
        ) : (
          /* Two-Column Notes Workspace matching pro_app_ui (.notes-layout: 270px + 1fr) */
          <div className="grid grid-cols-1 md:grid-cols-[270px_minmax(0,1fr)] gap-[14px] items-start">
            {/* Left Sidebar List (horizontal scroll on mobile, vertical list on desktop) */}
            <aside className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-3 shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#8C96A8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  aria-label="Search notes and library"
                  placeholder="Search notes..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full h-9 rounded-[9px] bg-[#FAFBFD] dark:bg-[#0E1628] border border-[#E7EBF3] dark:border-[#24324D] pl-8 pr-3 text-[11px] text-[#172033] dark:text-slate-100 placeholder:text-[#94A3B8] outline-none focus:border-[#315FE8] dark:focus:border-[#3B82F6] transition-all"
                />
              </div>

              {sortedAndFiltered.length === 0 ? (
                <div className="py-8 px-3 text-center space-y-2.5">
                  <p className="text-xs font-bold text-[#172033] dark:text-white">
                    No matching notes
                  </p>
                  <p className="text-[11px] text-[#748097] dark:text-slate-400">
                    Try another search keyword or clear the active filter.
                  </p>
                  <SecondaryButton
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedOrigin('all');
                      setSelectedFolder('all');
                    }}
                    className="!min-h-[34px] !text-xs !px-3"
                  >
                    Reset filters
                  </SecondaryButton>
                </div>
              ) : (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.16 }}
                  className="md:max-h-[calc(100vh-290px)] md:overflow-y-auto md:pr-1"
                >
                  {/* Mobile horizontal card strip matching .notes-list-scroll */}
                  <div className="flex md:hidden items-stretch gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {sortedAndFiltered.map((item) => {
                      const origin = inferHistoryOrigin(item);
                      const originMeta = HISTORY_ORIGIN_META[origin];
                      const cardTitle =
                        item.title && item.title !== 'Untitled Entry'
                          ? item.title
                          : originMeta.label;
                      const isSelected = activeDesktopNoteId === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setActiveDesktopNoteId(item.id)}
                          className={cn(
                            'min-w-[148px] max-w-[175px] shrink-0 text-left p-[11px] rounded-[10px] border transition-colors',
                            isSelected
                              ? 'bg-[#F0F4FF] dark:bg-[#1D325E] border-[#E3EAFF] dark:border-[#3B82F6]/50'
                              : 'bg-[#FAFBFD] dark:bg-[#0E1628] border-[#E7EBF3] dark:border-[#24324D]'
                          )}
                        >
                          <b className="block text-[11px] font-bold text-[#172033] dark:text-slate-100 truncate">
                            {cardTitle}
                          </b>
                          <span className="block text-[9px] text-[#748097] dark:text-slate-400 truncate mt-0.5">
                            {item.folder || originMeta.label} · {formatHistoryTimestamp(item.date)}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Desktop grouped note list */}
                  <div className="hidden md:block space-y-4">
                    {groupedItems.map(({ group, items }) => (
                      <section key={group} className="space-y-1.5">
                        <h2 className="px-2 text-[9px] font-extrabold uppercase tracking-wider text-[#9AA4B5] dark:text-slate-500">
                          {group}
                        </h2>
                        <div className="space-y-1">
                          {items.map((item) => {
                            const origin = inferHistoryOrigin(item);
                            const originMeta = HISTORY_ORIGIN_META[origin];
                            const preview = getHistoryPreview(item);
                            const cardTitle =
                              item.title && item.title !== 'Untitled Entry'
                                ? item.title
                                : originMeta.label;
                            const isSelectedDesktop = activeDesktopNoteId === item.id;

                            return (
                              <article
                                key={item.id}
                                className={cn(
                                  'group flex items-start gap-2 p-2.5 rounded-[10px] border transition-colors',
                                  isSelectedDesktop
                                    ? 'bg-[#F0F4FF] dark:bg-[#1D325E] border-[#E3EAFF] dark:border-[#3B82F6]/50'
                                    : 'bg-transparent border-transparent hover:bg-[#F8FAFF] dark:hover:bg-[#18233E]'
                                )}
                              >
                                <button
                                  type="button"
                                  onClick={() => setActiveDesktopNoteId(item.id)}
                                  className="flex-1 min-w-0 flex items-start gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/35 rounded-lg"
                                >
                                  <span
                                    className={cn(
                                      'w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 mt-0.5',
                                      CARD_BADGE_CLASS[origin]
                                    )}
                                  >
                                    {renderOriginIcon(origin, 'w-3.5 h-3.5')}
                                  </span>
                                  <span className="flex-1 min-w-0">
                                    <span className="flex items-baseline justify-between gap-2">
                                      <b
                                        className={cn(
                                          'text-[11px] font-bold truncate',
                                          isSelectedDesktop
                                            ? 'text-[#294DBD] dark:text-blue-200'
                                            : 'text-[#172033] dark:text-slate-100'
                                        )}
                                      >
                                        {cardTitle}
                                      </b>
                                      <span className="text-[9px] text-[#8C96A8] tabular-nums shrink-0">
                                        {formatHistoryTimestamp(item.date)}
                                      </span>
                                    </span>
                                    <span className="block text-[9px] text-[#748097] dark:text-slate-400 truncate mt-0.5">
                                      {item.folder || originMeta.label} · {preview || originMeta.label}
                                    </span>
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setItemPendingDelete(item)}
                                  aria-label={`Delete ${cardTitle}`}
                                  title="Delete note"
                                  className="p-1.5 rounded-lg text-[#94A3B8] opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition-all shrink-0"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </article>
                            );
                          })}
                        </div>
                      </section>
                    ))}
                  </div>
                </motion.div>
              )}
            </aside>

            {/* Right Reading & Editing Pane (visible on both mobile and desktop) */}
            <div className="min-w-0 bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[15px] sm:p-5 shadow-[0_4px_18px_rgba(25,41,74,0.045)] min-h-[420px] md:min-h-[520px]">
              {activeDesktopNoteId ? (
                <NoteView
                  key={activeDesktopNoteId}
                  noteId={activeDesktopNoteId}
                  embedded
                  onResumeChat={onResumeChat}
                  onOpenFlashcards={onOpenFlashcards}
                  onOpenQuiz={onOpenQuiz}
                />
              ) : (
                <div className="h-[360px] md:h-[460px] flex flex-col items-center justify-center text-center px-6 text-[#748097] dark:text-slate-400 space-y-2">
                  <FileText className="w-8 h-8 opacity-40" />
                  <p className="text-sm font-bold text-[#172033] dark:text-white">
                    Select a note to read or edit
                  </p>
                  <p className="text-xs max-w-xs">
                    Choose any saved summary, worksheet, or AI study chat from your library.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        isOpen={Boolean(itemPendingDelete)}
        onClose={() => setItemPendingDelete(null)}
        onConfirm={() => {
          if (itemPendingDelete) {
            handleDeleteConfirmed(itemPendingDelete);
          }
        }}
        title="Delete library item?"
        description={`"${itemPendingDelete?.title || 'This item'}" will be removed from My Notes (you can undo right after).`}
        confirmLabel="Delete"
        tone="danger"
      />

      <ConfirmDialog
        isOpen={confirmClearAll}
        onClose={() => setConfirmClearAll(false)}
        onConfirm={() => {
          clearLibrary();
          setConfirmClearAll(false);
        }}
        title="Clear all saved items?"
        description="This permanently removes all stored chats, summaries, question sets, flashcards, and exam papers from this device."
        confirmLabel="Clear Library"
        tone="danger"
      />
    </div>
  );
}
