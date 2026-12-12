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
          data-no-capture="true"
          data-no-selection="true"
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
            className="fixed inset-0 bg-[#0D1730]/55 backdrop-blur-[2px]"
            aria-hidden="true"
          />

          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className={cn(
              'relative z-10 w-full bg-white dark:bg-[#131C31] rounded-t-[20px] sm:rounded-[20px] border border-[#E7EBF3] dark:border-[#24324D] shadow-[0_14px_42px_rgba(25,41,74,0.16)] flex flex-col max-h-[88vh] overflow-hidden',
              maxWidthClass
            )}
          >
            <div className="px-5 py-4 border-b border-[#E7EBF3] dark:border-[#24324D] flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-base sm:text-lg font-extrabold text-[#172033] dark:text-slate-100 truncate">
                  {title}
                </h2>
                {description && (
                  <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">{description}</p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-full bg-[#F1F3F8] dark:bg-[#1C2946] text-[#64748B] dark:text-slate-300 hover:text-[#172033] dark:hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

            {footer && (
              <div className="px-5 py-3.5 border-t border-[#E7EBF3] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#0E1628] pb-safe">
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
              className="inline-flex items-center justify-center min-h-[42px] px-4 py-2 rounded-[10px] bg-[#C94D5B] hover:bg-[#B23E4B] text-white text-[13px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40"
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
      <p className="text-sm text-[#526078] dark:text-slate-300 leading-relaxed">{description}</p>
    </BottomSheet>
  );
}
