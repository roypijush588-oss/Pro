import React, { useState } from 'react';
import { Download, Copy, Check, BookmarkPlus } from 'lucide-react';
import { MathContent } from './MathContent';

interface ResultDocumentCardProps {
  title: string;
  content: string;
  contentRef: React.RefObject<HTMLDivElement | null>;
  onDownloadPDF: () => void;
  onSaveToNotes?: () => void;
  isSaved?: boolean;
}

export function ResultDocumentCard({
  title,
  content,
  contentRef,
  onDownloadPDF,
  onSaveToNotes,
  isSaved = false,
}: ResultDocumentCardProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable in restricted context
    }
  };

  return (
    <div className="bg-white dark:bg-[#131C31] rounded-2xl border border-slate-200 dark:border-[#24324D] overflow-hidden shadow-sm animate-in slide-in-from-bottom-3 fade-in duration-200">
      <div className="px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-[#24324D] bg-slate-50/50 dark:bg-[#0E1628] flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">{title}</h3>
        <div className="flex items-center gap-2">
          {onSaveToNotes && (
            <button
              type="button"
              onClick={onSaveToNotes}
              disabled={isSaved}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors whitespace-nowrap ${
                isSaved
                  ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                  : 'bg-white dark:bg-[#162038] border-slate-200 dark:border-[#24324D] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1C2946]'
              }`}
            >
              {isSaved ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Saved
                </>
              ) : (
                <>
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  Save to Notes
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-[#162038] border border-slate-200 dark:border-[#24324D] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-[#1C2946] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            title="Copy text"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copy
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onDownloadPDF}
            className="min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            title="Download PDF"
          >
            <Download className="w-3.5 h-3.5" />
            PDF
          </button>
        </div>
      </div>

      <div className="p-5 sm:p-8" ref={contentRef}>
        <div className="prose prose-slate prose-blue dark:prose-invert max-w-none leading-relaxed prose-headings:font-display prose-headings:text-slate-900 dark:prose-headings:text-slate-100 prose-a:text-blue-600 dark:prose-a:text-blue-400">
          <MathContent>{content}</MathContent>
        </div>
      </div>
    </div>
  );
}
