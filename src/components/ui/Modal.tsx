import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { PrimaryButton, SecondaryButton } from './Button';

interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidthClass?: string;
}

export function BottomSheet({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
  maxWidthClass = 'sm:max-w-lg',
}: BottomSheetProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 print:hidden"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#020617]/70 backdrop-blur-[2px]"
            aria-hidden="true"
          />

          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className={cn(
              'relative z-10 w-full bg-white dark:bg-[#131C31] rounded-t-3xl sm:rounded-2xl border border-[#E5E7EB] dark:border-[#24324D] shadow-xl flex flex-col max-h-[88vh] overflow-hidden',
              maxWidthClass
            )}
          >
            <div className="sm:hidden pt-2.5 pb-1 flex justify-center" aria-hidden="true">
              <div className="w-10 h-1 rounded-full bg-[#CBD5E1] dark:bg-[#334155]" />
            </div>

            <div className="px-5 py-4 border-b border-[#E5E7EB] dark:border-[#24324D] flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-base sm:text-lg font-bold text-[#111827] dark:text-slate-100 truncate">
                  {title}
                </h2>
                {description && (
                  <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-400 mt-0.5">{description}</p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl text-[#64748B] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white hover:bg-[#F1F5F9] dark:hover:bg-[#1C2946] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

            {footer && (
              <div className="px-5 py-3.5 border-t border-[#E5E7EB] dark:border-[#24324D] bg-[#F8FAFC] dark:bg-[#0E1628] pb-safe">
                {footer}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
}

export function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
}: ConfirmDialogProps) {
  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      maxWidthClass="sm:max-w-sm"
      footer={
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <SecondaryButton onClick={onClose} className="w-full sm:w-auto">
            {cancelLabel}
          </SecondaryButton>
          {tone === 'danger' ? (
            <button
              type="button"
              onClick={() => {
                onConfirm();
                onClose();
              }}
              className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40"
            >
              {confirmLabel}
            </button>
          ) : (
            <PrimaryButton
              variant="brand"
              onClick={() => {
                onConfirm();
                onClose();
              }}
              className="w-full sm:w-auto"
            >
              {confirmLabel}
            </PrimaryButton>
          )}
        </div>
      }
    >
      <p className="text-sm text-[#475569] dark:text-slate-300 leading-relaxed">{description}</p>
    </BottomSheet>
  );
}
