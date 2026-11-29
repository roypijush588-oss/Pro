import React, { useState } from 'react';
import { Download, Copy, Check, BookmarkPlus } from 'lucide-react';
import Markdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';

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
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm animate-in slide-in-from-bottom-3 fade-in duration-200">
      <div className="px-5 sm:px-6 py-4 border-b border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-display text-lg font-bold text-slate-900">{title}</h3>
        <div className="flex items-center gap-2">
          {onSaveToNotes && (
            <button
              type="button"
              onClick={onSaveToNotes}
              disabled={isSaved}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors whitespace-nowrap ${
                isSaved
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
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
            className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            title="Copy text"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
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
        <div className="prose prose-slate prose-blue max-w-none leading-relaxed prose-headings:font-display prose-headings:text-slate-900 prose-a:text-blue-600">
          <Markdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>
            {content}
          </Markdown>
        </div>
      </div>
    </div>
  );
}
