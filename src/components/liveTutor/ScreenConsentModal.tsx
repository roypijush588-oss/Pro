import React from 'react';
import { Eye, Lock, ShieldCheck, X } from 'lucide-react';

interface ScreenConsentModalProps {
  isOpen: boolean;
  onAccept: () => void;
  onDecline: () => void;
}

export function ScreenConsentModal({
  isOpen,
  onAccept,
  onDecline,
}: ScreenConsentModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="screen-consent-title"
      data-no-capture="true"
      data-no-selection="true"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#DCE3F0] dark:border-[#24324D] bg-white dark:bg-[#0D1425] shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#E7EBF3] dark:border-[#1E2B45]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EDF2FF] dark:bg-[#1A2D55] text-[#315FE8] dark:text-[#60A5FA]">
              <Eye className="w-5 h-5" />
            </div>
            <div>
              <h3
                id="screen-consent-title"
                className="font-display text-base font-bold text-[#172033] dark:text-white"
              >
                Enable PRO Screen Awareness?
              </h3>
              <p className="text-xs text-[#748097] dark:text-slate-400">
                Strict app-only visual context for Live Tutor
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDecline}
            aria-label="Close consent dialog"
            className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-[#748097] hover:bg-[#F5F7FB] dark:hover:bg-[#162038]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5 text-xs sm:text-sm text-[#334155] dark:text-slate-300">
          <div className="flex items-start gap-2.5 rounded-xl bg-[#F8FAFF] dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] p-3">
            <ShieldCheck className="w-4 h-4 text-[#315FE8] dark:text-[#60A5FA] shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-[#172033] dark:text-slate-100">
                Only visible PRO study content
              </p>
              <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5 leading-relaxed">
                Gemini only sees the active study workspace inside PRO while your Live session is running. It never accesses other browser tabs, other apps, or your device screen.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl bg-[#F8FAFF] dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] p-3">
            <Lock className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-[#172033] dark:text-slate-100">
                Private fields excluded &amp; never stored
              </p>
              <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5 leading-relaxed">
                Password inputs, elements marked private, and navigation controls are excluded. Snapshots are compressed in memory and never saved permanently. You can pause or stop sharing anytime.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 px-5 py-4 border-t border-[#E7EBF3] dark:border-[#1E2B45] bg-[#FAFBFE] dark:bg-[#0B1221]">
          <button
            type="button"
            onClick={onDecline}
            className="min-h-[44px] px-4 rounded-xl border border-[#DCE3F0] dark:border-[#24324D] text-xs font-semibold text-[#475569] dark:text-slate-300 hover:bg-[#F5F7FB] dark:hover:bg-[#162038]"
          >
            Keep Off
          </button>
          <button
            type="button"
            onClick={onAccept}
            className="min-h-[44px] px-4 rounded-xl bg-[#192D5A] dark:bg-[#315FE8] text-white text-xs font-semibold hover:opacity-95 transition-opacity"
          >
            Allow PRO Screen Awareness
          </button>
        </div>
      </div>
    </div>
  );
}
