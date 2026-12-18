import React from 'react';
import {
  BookOpenCheck,
  GitBranch,
  HelpCircle,
  Lightbulb,
  ListOrdered,
  MessageCircleQuestion,
  Sparkles,
  X,
} from 'lucide-react';
import type { QuickDoubtActionKind, QuickDoubtContext } from '../../types/liveTutor';
import { normalizeQuickDoubtAttachments } from '../../lib/liveTutorHelpers';

interface LiveContextCardProps {
  context: QuickDoubtContext;
  isBusy?: boolean;
  onRunAction: (action: QuickDoubtActionKind, label: string) => void;
  onDismiss: () => void;
}

const SUGGESTION_ACTIONS: Array<{
  action: QuickDoubtActionKind;
  label: string;
  icon: React.ReactNode;
}> = [
  { action: 'explain_simply', label: 'Explain Simply', icon: <Sparkles className="w-3.5 h-3.5" /> },
  {
    action: 'step_by_step',
    label: 'Explain Step by Step',
    icon: <ListOrdered className="w-3.5 h-3.5" />,
  },
  { action: 'give_example', label: 'Give an Example', icon: <Lightbulb className="w-3.5 h-3.5" /> },
  {
    action: 'with_diagram',
    label: 'Explain With a Diagram',
    icon: <GitBranch className="w-3.5 h-3.5" />,
  },
  {
    action: 'follow_up',
    label: 'Ask a Follow-up',
    icon: <MessageCircleQuestion className="w-3.5 h-3.5" />,
  },
  {
    action: 'check_understanding',
    label: 'Check My Understanding',
    icon: <BookOpenCheck className="w-3.5 h-3.5" />,
  },
];

export function LiveContextCard({
  context,
  isBusy = false,
  onRunAction,
  onDismiss,
}: LiveContextCardProps) {
  return (
    <div className="rounded-2xl border border-[#C7D6FA] dark:border-[#2C457A] bg-[#F3F6FF] dark:bg-[#131E38] p-3.5 space-y-3">
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-start gap-2 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#315FE8] text-white mt-0.5">
            <HelpCircle className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#315FE8] dark:text-[#60A5FA]">
              Selected from {context.pageTitle}
            </div>
            {context.sectionTitle && (
              <div className="text-xs font-medium text-[#475569] dark:text-slate-300 truncate">
                {context.sectionTitle}
              </div>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Clear selected doubt context"
          className="min-h-[32px] min-w-[32px] rounded-lg flex items-center justify-center text-[#64748B] hover:bg-white/70 dark:hover:bg-[#1E2E52]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <blockquote className="rounded-xl border border-[#DCE4F7] dark:border-[#24365C] bg-white dark:bg-[#0D1425] px-3 py-2.5 text-xs sm:text-sm text-[#172033] dark:text-slate-100 leading-relaxed max-h-28 overflow-y-auto">
        &ldquo;{context.selectedText}&rdquo;
      </blockquote>

      {(() => {
        const attachments = normalizeQuickDoubtAttachments(context);
        if (attachments.length === 0) return null;
        return (
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
              {attachments.map((att, idx) => (
                <div
                  key={att.id}
                  className="relative shrink-0 h-12 w-16 rounded-lg overflow-hidden border border-[#DCE3F0] dark:border-[#24324D]"
                  title={att.alt || `Image ${idx + 1}`}
                >
                  <img
                    src={att.dataUrl}
                    alt={att.alt || `Related visual ${idx + 1}`}
                    className="h-full w-full object-cover"
                  />
                  <span className="absolute bottom-0.5 left-0.5 px-1 rounded bg-slate-900/75 text-[9px] font-bold text-white leading-tight">
                    {idx + 1}
                  </span>
                </div>
              ))}
            </div>
            <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
              {attachments.length === 1
                ? '1 image attached to tutor context'
                : `${attachments.length} images attached to tutor context`}
            </span>
          </div>
        );
      })()}

      <div className="flex flex-wrap gap-1.5">
        {SUGGESTION_ACTIONS.map((item) => (
          <button
            key={item.action}
            type="button"
            disabled={isBusy}
            onClick={() => onRunAction(item.action, item.label)}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-[#D4E0FA] dark:border-[#2B4173] bg-white dark:bg-[#0D1425] px-3 py-1.5 text-xs font-semibold text-[#192D5A] dark:text-blue-200 hover:bg-[#EDF2FF] dark:hover:bg-[#1A2D55] transition-colors disabled:opacity-50"
          >
            <span className="text-[#315FE8] dark:text-[#60A5FA]">{item.icon}</span>
            <span>{item.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
