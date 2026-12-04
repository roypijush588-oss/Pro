import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  Clock,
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
  HISTORY_ORIGIN_META,
  inferHistoryOrigin,
  stripMarkdownPreview,
  type HistoryDateGroup,
  type HistoryOrigin,
} from '../lib/historyUtils';
import { PageHeader } from './ui/Typography';
import { InputField } from './ui/InputField';
import { EmptyState } from './ui/EmptyState';
import { PrimaryButton, SecondaryButton } from './ui/Button';
import { Surface } from './ui/Surface';
import { ConfirmDialog } from './ui/Modal';

interface HistoryViewProps {
  onSelectNote: (id: string) => void;
  onResumeChat?: (id: string) => void;
  onCreateNew?: () => void;
  onStartChat?: () => void;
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
  onSelectNote,
  onResumeChat,
  onCreateNew,
  onStartChat,
}: HistoryViewProps) {
  const { notes, deleteNote, clearLibrary } = useStore();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOrigin, setSelectedOrigin] = useState<HistoryOrigin | 'all'>('all');
  const [itemPendingDelete, setItemPendingDelete] = useState<Note | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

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
    <div className="max-w-5xl mx-auto px-4 sm:px-6 md:px-8 py-4 sm:py-8 space-y-5">
      <PageHeader
        title="History"
        description="Your study chats, summaries, question prompts, and solved work."
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {notes.length > 0 && (
              <SecondaryButton
                onClick={() => setConfirmClearAll(true)}
                className="text-rose-700 hover:bg-rose-50 border-rose-200"
              >
                Clear
              </SecondaryButton>
            )}
            {onCreateNew && (
              <PrimaryButton
                variant="brand"
                leftIcon={<Plus className="w-4 h-4" />}
                onClick={onCreateNew}
              >
                New Summary
              </PrimaryButton>
            )}
          </div>
        }
      />

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Filter history by origin"
          className="flex gap-1.5 overflow-x-auto pb-1 hide-scrollbar"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedOrigin === 'all'}
            onClick={() => setSelectedOrigin('all')}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-sm font-medium whitespace-nowrap shrink-0 transition-colors border tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35 ${
              selectedOrigin === 'all'
                ? 'bg-[#111827] border-[#111827] text-white'
                : 'bg-white border-[#E5E7EB] text-[#475569] hover:bg-[#F8FAFC] hover:text-[#111827]'
            }`}
          >
            All ({notes.length})
          </button>
          {visibleFilterOrigins.map((origin) => {
            const meta = HISTORY_ORIGIN_META[origin];
            const count = originCounts[origin];
            const isActive = selectedOrigin === origin;
            return (
              <button
                key={origin}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setSelectedOrigin(origin)}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-sm font-medium whitespace-nowrap shrink-0 transition-colors border inline-flex items-center gap-1.5 tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35 ${
                  isActive
                    ? 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1D4ED8]'
                    : 'bg-white border-[#E5E7EB] text-[#475569] hover:bg-[#F8FAFC] hover:text-[#111827]'
                }`}
              >
                {renderOriginIcon(origin, 'w-3.5 h-3.5 shrink-0')}
                <span>{meta.label}</span>
                {count > 0 && <span className="opacity-75">({count})</span>}
              </button>
            );
          })}
        </div>

        <div className="w-full lg:w-72 shrink-0">
          <InputField
            type="text"
            aria-label="Search history"
            placeholder="Search chats, summaries..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            leftIcon={<Search className="w-4 h-4" />}
          />
        </div>
      </div>

      {sortedAndFiltered.length === 0 ? (
        <EmptyState
          icon={<HistoryIcon className="w-6 h-6" />}
          title={notes.length === 0 ? 'No history yet' : 'No matching items'}
          description={
            notes.length === 0
              ? 'Your Study Mode chats, summaries, question prompts, and solved homework will appear here automatically.'
              : 'Try a different search term or origin filter.'
          }
          action={
            notes.length === 0 ? (
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {onStartChat && (
                  <PrimaryButton
                    variant="brand"
                    leftIcon={<MessageSquare className="w-4 h-4" />}
                    onClick={onStartChat}
                  >
                    Start Study Chat
                  </PrimaryButton>
                )}
                {onCreateNew && (
                  <SecondaryButton
                    leftIcon={<Plus className="w-4 h-4" />}
                    onClick={onCreateNew}
                  >
                    New Summary
                  </SecondaryButton>
                )}
              </div>
            ) : (
              <SecondaryButton
                onClick={() => {
                  setSearchQuery('');
                  setSelectedOrigin('all');
                }}
              >
                Show All History
              </SecondaryButton>
            )
          }
        />
      ) : (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.2 }}
          className="space-y-6"
        >
          {groupedItems.map(({ group, items }) => (
            <section key={group} className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#64748B]">
                  {group}
                </h2>
                <span className="text-xs text-[#64748B] tabular-nums">
                  {items.length} item{items.length === 1 ? '' : 's'}
                </span>
              </div>

              <Surface variant="elevated" padding="none" className="divide-y divide-[#E5E7EB] overflow-hidden">
                {items.map((item) => {
                  const origin = inferHistoryOrigin(item);
                  const originMeta = HISTORY_ORIGIN_META[origin];
                  const detailText =
                    item.originDetail &&
                    item.originDetail.toLowerCase() !== originMeta.label.toLowerCase()
                      ? item.originDetail
                      : null;
                  const preview = stripMarkdownPreview(item.summary ?? '');
                  const canResumeChat =
                    origin === 'chat' && Boolean(onResumeChat);

                  return (
                    <article
                      key={item.id}
                      className="px-4 sm:px-5 py-4 hover:bg-[#F8FAFC]/80 transition-colors flex items-start gap-3.5"
                    >
                      {/* Origin Icon Indicator */}
                      <button
                        type="button"
                        onClick={() => onSelectNote(item.id)}
                        aria-label={`Open ${originMeta.label}: ${item.title || 'Untitled'}`}
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5 transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35 ${originMeta.iconBgClass}`}
                        title={`Origin: ${originMeta.label}${detailText ? ` (${detailText})` : ''}`}
                      >
                        {renderOriginIcon(origin, 'w-[18px] h-[18px]')}
                      </button>

                      {/* Main Title, Origin Metadata Line & Content Preview */}
                      <div className="flex-1 min-w-0">
                        <button
                          type="button"
                          onClick={() => onSelectNote(item.id)}
                          className="w-full text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35 rounded-lg"
                        >
                          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                            <h3 className="font-display font-semibold text-sm sm:text-[15px] text-[#111827] group-hover:text-[#2563EB] transition-colors truncate max-w-full">
                              {item.title || 'Untitled Entry'}
                            </h3>
                          </div>

                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums">
                            <span
                              className={`inline-flex items-center gap-1 font-semibold ${originMeta.textClass}`}
                              data-testid="history-origin-indicator"
                            >
                              {renderOriginIcon(origin, 'w-3 h-3 shrink-0')}
                              <span>{originMeta.label}</span>
                            </span>
                            {detailText && (
                              <>
                                <span className="text-[#CBD5E1]" aria-hidden="true">
                                  ·
                                </span>
                                <span className="text-[#475569] truncate max-w-[180px]">
                                  {detailText}
                                </span>
                              </>
                            )}
                            <span className="text-[#CBD5E1]" aria-hidden="true">
                              ·
                            </span>
                            <span className="inline-flex items-center gap-1 text-[#64748B]">
                              <Clock className="w-3 h-3 shrink-0" />
                              {formatHistoryTimestamp(item.date)}
                            </span>
                          </div>

                          <p className="mt-1.5 text-xs sm:text-[13px] text-[#475569] line-clamp-2 leading-relaxed">
                            {preview || 'No preview available'}
                          </p>
                        </button>
                      </div>

                      {/* Row Actions */}
                      <div className="flex items-center gap-1 shrink-0 pt-0.5">
                        {canResumeChat && onResumeChat && (
                          <button
                            type="button"
                            onClick={() => onResumeChat(item.id)}
                            className="min-h-[36px] px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold text-[#2563EB] hover:bg-[#EFF6FF] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35"
                          >
                            Resume
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onSelectNote(item.id)}
                          aria-label={`Open ${item.title || 'entry'}`}
                          className="hidden sm:inline-flex min-h-[36px] px-2.5 py-1.5 rounded-xl text-xs font-medium text-[#475569] hover:text-[#111827] hover:bg-[#F1F5F9] items-center gap-1 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35"
                        >
                          <span>View</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setItemPendingDelete(item)}
                          aria-label={`Delete ${item.title || 'history item'}`}
                          title="Delete item"
                          className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-xl text-[#94A3B8] hover:text-rose-600 hover:bg-rose-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/35 shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </Surface>
            </section>
          ))}
        </motion.div>
      )}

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
