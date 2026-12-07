import React, { useEffect, useRef, useState } from 'react';
import { WifiOff, RefreshCw, CheckCircle2, AlertCircle } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useStore } from '../store/useStore';
import { generateSummary, isQuotaExceededError } from '../lib/gemini';
import { StatusPill } from './ui/StatusIndicator';

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  const {
    pendingSummaries,
    updateQueuedSummaryStatus,
    removeQueuedSummary,
    addNote,
  } = useStore();
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const isSyncingRef = useRef(false);

  const pendingCount = pendingSummaries.filter(
    (q) => q.status === 'pending' || q.status === 'syncing'
  ).length;
  const failedCount = pendingSummaries.filter((q) => q.status === 'failed').length;

  useEffect(() => {
    if (!isOnline || isSyncingRef.current) return;
    const toSync = pendingSummaries.filter((q) => q.status === 'pending');
    if (toSync.length === 0) return;

    let cancelled = false;
    isSyncingRef.current = true;

    const runSync = async () => {
      let syncedCount = 0;
      for (const item of toSync) {
        if (cancelled || !navigator.onLine) break;
        updateQueuedSummaryStatus(item.id, 'syncing');
        try {
          const summaryText = await generateSummary(
            item.text,
            item.options,
            undefined,
            item.url || undefined
          );
          const trimmedText = item.text.trim();
          const syncedTitle = trimmedText
            ? trimmedText.length > 30
              ? `${trimmedText.slice(0, 30)}...`
              : trimmedText
            : item.url || 'Synced Summary';
          addNote({
            id: `summary-sync-${Date.now()}`,
            title: syncedTitle,
            originalText: item.text || item.url,
            summary: summaryText,
            date: new Date().toISOString(),
            folder: 'Summaries',
            origin: 'summary',
            originDetail: 'Synced from Queue',
            syncSource: 'synced',
          });
          removeQueuedSummary(item.id);
          syncedCount++;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Sync failed';
          updateQueuedSummaryStatus(item.id, 'failed', msg);
          if (isQuotaExceededError(err)) {
            break;
          }
        }
      }

      if (!cancelled && syncedCount > 0) {
        setSyncMessage(
          `Synced ${syncedCount} queued ${syncedCount === 1 ? 'summary' : 'summaries'} to History.`
        );
        setTimeout(() => setSyncMessage(null), 5000);
      }
      isSyncingRef.current = false;
    };

    runSync();
    return () => {
      cancelled = true;
    };
  }, [isOnline, pendingSummaries, updateQueuedSummaryStatus, removeQueuedSummary, addNote]);

  if (isOnline && pendingCount === 0 && failedCount === 0 && !syncMessage) {
    return null;
  }

  if (!isOnline) {
    return (
      <div className="bg-[#FFF7ED] dark:bg-amber-500/15 border-b border-[#FED7AA] dark:border-amber-500/30 px-4 py-2.5 text-[#7C2D12] dark:text-amber-200 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <WifiOff className="w-4 h-4 text-[#F97316] dark:text-amber-400 shrink-0" />
          <span>
            <strong className="font-semibold">Offline:</strong> Saved items work locally.
          </span>
        </div>
        {pendingCount > 0 && (
          <StatusPill tone="warning">{pendingCount} queued for sync</StatusPill>
        )}
      </div>
    );
  }

  if (pendingCount > 0) {
    return (
      <div className="bg-[#EFF6FF] dark:bg-blue-500/15 border-b border-[#BFDBFE] dark:border-blue-500/30 px-4 py-2 text-[#1E3A8A] dark:text-blue-200 text-xs sm:text-sm flex items-center gap-2">
        <RefreshCw className="w-4 h-4 text-[#2563EB] dark:text-blue-400 animate-spin shrink-0" />
        <span className="tabular-nums">
          Syncing {pendingCount} queued summary request{pendingCount > 1 ? 's' : ''}...
        </span>
      </div>
    );
  }

  if (syncMessage) {
    return (
      <div className="bg-[#F0FDF4] dark:bg-emerald-500/15 border-b border-[#BBF7D0] dark:border-emerald-500/30 px-4 py-2 text-[#14532D] dark:text-emerald-200 text-xs sm:text-sm flex items-center gap-2">
        <CheckCircle2 className="w-4 h-4 text-[#16A34A] dark:text-emerald-400 shrink-0" />
        <span>{syncMessage}</span>
      </div>
    );
  }

  if (failedCount > 0) {
    const firstFailedError = pendingSummaries.find((q) => q.status === 'failed' && q.error)?.error;
    return (
      <div className="bg-rose-50 dark:bg-rose-500/15 border-b border-rose-200 dark:border-rose-500/30 px-4 py-2 text-rose-900 dark:text-rose-200 text-xs sm:text-sm flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          <span className="truncate">
            {failedCount} queued summary request{failedCount > 1 ? 's' : ''} could not sync
            {firstFailedError ? `: ${firstFailedError}` : '.'}
          </span>
        </div>
        <button
          type="button"
          onClick={() =>
            pendingSummaries
              .filter((q) => q.status === 'failed')
              .forEach((q) => updateQueuedSummaryStatus(q.id, 'pending'))
          }
          className="px-3 py-1 rounded-lg bg-white dark:bg-[#162038] border border-rose-200 dark:border-rose-500/35 hover:bg-rose-100 dark:hover:bg-rose-500/25 text-rose-800 dark:text-rose-200 font-semibold text-xs shrink-0"
        >
          Retry
        </button>
      </div>
    );
  }

  return null;
};
