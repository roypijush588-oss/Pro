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

interface HistoryViewProps {
  onSelectNote: (id: string) => void;
  onResumeChat?: (id: string) => void;
  onCreateNew?: () => void;
  onStartChat?: () => void;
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
  chat: 'bg-[#2F7CF6] text-white',
  summary: 'bg-[#14B87A] text-white',
  questions: 'bg-[#FA8B28] text-white',
  homework: 'bg-[#6366F1] text-white',
  notes: 'bg-[#0EA5E9] text-white',
  revision: 'bg-[#F59E0B] text-white',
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

function renderCardOriginIcon(origin: HistoryOrigin) {
  switch (origin) {
    case 'chat':
      return <MessageSquare className="w-6 h-6 fill-white text-white" />;
    case 'summary':
      return <FileText className="w-6 h-6 text-white" />;
    case 'questions':
      return <HelpCircle className="w-6 h-6 text-white" />;
    case 'homework':
      return <BookOpen className="w-6 h-6 text-white" />;
    case 'revision':
      return <Zap className="w-6 h-6 fill-white text-white" />;
    case 'notes':
      return <PenLine className="w-6 h-6 text-white" />;
  }
}

export function HistoryView({
  onSelectNote,
  onResumeChat,
  onCreateNew,
  onStartChat,
  focusSearchSignal,
}: HistoryViewProps) {
  const { notes, deleteNote, clearLibrary } = useStore();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOrigin, setSelectedOrigin] = useState<HistoryOrigin | 'all'>('all');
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
        if (!q) return true;
        return (
          (item.title ?? '').toLowerCase().includes(q) ||
          (item.summary ?? '').toLowerCase().includes(q) ||
          (item.originalText ?? '').toLowerCase().includes(q) ||
          originMeta.label.toLowerCase().includes(q) ||
          (item.originDetail ?? '').toLowerCase().includes(q)
        );
      });
  }, [notes, searchQuery, selectedOrigin]);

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

  return (
    <div className="min-h-full bg-[#F8FAFC] dark:bg-[#09101D] text-gray-900 dark:text-slate-100">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-safe py-5 sm:py-8 space-y-5">
        {/* Header */}
        <header className="flex items-center justify-between gap-3 pt-1">
          <h1 className="font-display text-[32px] sm:text-4xl font-bold tracking-tight text-gray-900 dark:text-white leading-none">
            History
          </h1>
          {notes.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              className="px-3 py-1.5 rounded-full text-xs font-medium text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/35 bg-white dark:bg-[#131D2E] hover:bg-rose-50 dark:hover:bg-rose-500/15 transition-colors"
            >
              Clear
            </button>
          )}
        </header>

        {/* Search Input matching Mockup 4 */}
        <div className="relative">
          <Search className="w-[18px] h-[18px] text-gray-400 dark:text-[#8E9BB0] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={searchInputRef}
            type="text"
            aria-label="Search history"
            placeholder="Search history..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-12 rounded-2xl bg-white dark:bg-[#1A2333] border border-gray-200 dark:border-[#263248] pl-11 pr-4 text-[15px] text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-[#8E9BB0] outline-none focus:border-blue-600 dark:focus:border-[#3B82F6] focus:ring-2 focus:ring-blue-600/20 shadow-xs transition-all"
          />
        </div>

        {/* Pill Filters matching Mockup 4 */}
        <div
          role="tablist"
          aria-label="Filter history by type"
          className="flex items-center gap-2.5 overflow-x-auto pb-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedOrigin === 'all'}
            onClick={() => setSelectedOrigin('all')}
            className={`px-5 py-2 rounded-full text-sm whitespace-nowrap shrink-0 transition-colors border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/35 ${
              selectedOrigin === 'all'
                ? 'bg-gray-900 dark:bg-white border-gray-900 dark:border-white text-white dark:text-[#09101D] font-semibold'
                : 'bg-white dark:bg-[#0F1727] border-gray-200 dark:border-[#2A374E] text-gray-600 dark:text-[#CBD5E1] font-medium hover:bg-gray-50 dark:hover:bg-[#172238] hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            All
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
                className={`px-5 py-2 rounded-full text-sm whitespace-nowrap shrink-0 transition-colors border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/35 ${
                  isActive
                    ? 'bg-gray-900 dark:bg-white border-gray-900 dark:border-white text-white dark:text-[#09101D] font-semibold'
                    : 'bg-white dark:bg-[#0F1727] border-gray-200 dark:border-[#2A374E] text-gray-600 dark:text-[#CBD5E1] font-medium hover:bg-gray-50 dark:hover:bg-[#172238] hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                {meta.label}
              </button>
            );
          })}
        </div>

        {/* Empty / Filtered State or Grouped History Cards */}
        {sortedAndFiltered.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#131D2E] border border-gray-200 dark:border-[#1E2B42] p-8 text-center space-y-4 mt-2 shadow-xs">
            <div className="w-12 h-12 rounded-2xl bg-gray-100 dark:bg-[#1C2942] text-gray-500 dark:text-slate-300 flex items-center justify-center mx-auto">
              <HistoryIcon className="w-6 h-6" />
            </div>
            <div className="space-y-1.5 max-w-sm mx-auto">
              <h2 className="font-display text-base font-bold text-gray-900 dark:text-white">
                {notes.length === 0 ? 'No history yet' : 'No matching items'}
              </h2>
              <p className="text-sm text-gray-500 dark:text-slate-400 leading-relaxed">
                {notes.length === 0
                  ? 'Your study chats, summaries, question prompts, and solved work will appear here automatically.'
                  : 'Try a different search term or filter pill.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              {notes.length === 0 ? (
                <>
                  {onStartChat && (
                    <button
                      type="button"
                      onClick={onStartChat}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors"
                    >
                      <MessageSquare className="w-4 h-4" />
                      Start Study Chat
                    </button>
                  )}
                  {onCreateNew && (
                    <button
                      type="button"
                      onClick={onCreateNew}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white dark:bg-[#1A253B] hover:bg-gray-50 dark:hover:bg-[#22304D] border border-gray-200 dark:border-[#2C3D5E] text-gray-700 dark:text-slate-200 text-sm font-medium transition-colors"
                    >
                      <Plus className="w-4 h-4" />
                      New Summary
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedOrigin('all');
                  }}
                  className="px-4 py-2 rounded-full bg-gray-900 dark:bg-white text-white dark:text-[#09101D] text-sm font-semibold hover:bg-gray-800 dark:hover:bg-slate-200 transition-colors"
                >
                  Show All
                </button>
              )}
            </div>
          </div>
        ) : (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.18 }}
            className="space-y-6 pt-1"
          >
            {groupedItems.map(({ group, items }) => (
              <section key={group} className="space-y-3">
                <h2 className="font-display text-lg font-bold text-gray-900 dark:text-white tracking-tight">
                  {group}
                </h2>

                <div className="space-y-3">
                  {items.map((item) => {
                    const origin = inferHistoryOrigin(item);
                    const originMeta = HISTORY_ORIGIN_META[origin];
                    const preview = getHistoryPreview(item);
                    const isChatItem = origin === 'chat' || Boolean(item.chatMessages?.length);
                    const cardTitle =
                      item.title && item.title !== 'Untitled Entry'
                        ? item.title
                        : originMeta.label;
                    const cardSubtitle = preview || originMeta.label;

                    const handleOpenItem = () => {
                      if (isChatItem && onResumeChat) {
                        onResumeChat(item.id);
                      } else {
                        onSelectNote(item.id);
                      }
                    };

                    return (
                      <article
                        key={item.id}
                        className="bg-white dark:bg-[#131D2E] hover:bg-gray-50/80 dark:hover:bg-[#172338] border border-gray-200 dark:border-[#1E2B42] hover:border-blue-200 dark:hover:border-[#2F456B] rounded-2xl p-3.5 sm:p-4 flex items-center gap-3.5 shadow-xs transition-colors group"
                      >
                        <button
                          type="button"
                          onClick={handleOpenItem}
                          aria-label={`Open ${originMeta.label}: ${cardTitle}`}
                          className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 transition-transform group-hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/35 ${CARD_BADGE_CLASS[origin]}`}
                        >
                          {renderCardOriginIcon(origin)}
                        </button>

                        <button
                          type="button"
                          onClick={handleOpenItem}
                          className="flex-1 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/35 rounded-lg"
                        >
                          <div className="flex items-baseline justify-between gap-3">
                            <h3 className="font-display text-[15px] sm:text-base font-bold text-gray-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors truncate">
                              {cardTitle}
                            </h3>
                            <span className="text-xs font-medium text-gray-500 dark:text-[#8E9BB0] tabular-nums shrink-0">
                              {formatHistoryTimestamp(item.date)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[13px] sm:text-sm text-gray-500 dark:text-[#9AA6BA] truncate">
                            {cardSubtitle}
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => setItemPendingDelete(item)}
                          aria-label={`Delete ${cardTitle}`}
                          title="Delete item"
                          className="p-1.5 rounded-lg text-gray-400 dark:text-slate-500 opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition-all shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
          </motion.div>
        )}
      </div>

      <ConfirmDialog
        isOpen={Boolean(itemPendingDelete)}
        onClose={() => setItemPendingDelete(null)}
        onConfirm={() => {
          if (itemPendingDelete) {
            deleteNote(itemPendingDelete.id);
          }
        }}
        title="Delete history item?"
        description={`"${itemPendingDelete?.title || 'This item'}" will be permanently removed from your History.`}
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
        title="Clear all history?"
        description="This removes all stored chats, summaries, question sets, flashcards, and quizzes from this device."
        confirmLabel="Clear History"
        tone="danger"
      />
    </div>
  );
}
