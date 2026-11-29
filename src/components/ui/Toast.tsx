import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, CheckCircle2, Info, RotateCcw, X } from 'lucide-react';
import { useStore, ToastTone } from '../../store/useStore';
import { cn } from '../../lib/utils';

const toneIcons: Record<ToastTone, React.ReactNode> = {
  info: <Info className="w-4 h-4 text-[#2563EB] dark:text-blue-400 shrink-0" />,
  success: <CheckCircle2 className="w-4 h-4 text-[#16A34A] dark:text-emerald-400 shrink-0" />,
  warning: <AlertCircle className="w-4 h-4 text-[#F97316] dark:text-amber-400 shrink-0" />,
  danger: <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />,
};

export function ToastViewport() {
  const toasts = useStore((state) => state.toasts);
  const dismissToast = useStore((state) => state.dismissToast);

  if (toasts.length === 0) {
    return null;
  }

  return (
    <div
      aria-live="polite"
      aria-label="Notifications"
      className="fixed bottom-20 md:bottom-5 right-4 left-4 md:left-auto md:w-96 z-50 flex flex-col gap-2 pointer-events-none print:hidden"
    >
      <AnimatePresence>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            role="status"
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            className={cn(
              'pointer-events-auto flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border shadow-lg',
              'bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-[#E5E7EB] dark:border-slate-700 text-[#111827] dark:text-slate-100'
            )}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="mt-0.5">{toneIcons[toast.tone ?? 'info']}</span>
              <div className="min-w-0">
                <p className="text-sm font-semibold leading-snug truncate">{toast.title}</p>
                {toast.description && (
                  <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5 line-clamp-2">
                    {toast.description}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {toast.actionLabel && toast.onAction && (
                <button
                  type="button"
                  onClick={() => {
                    toast.onAction?.();
                    dismissToast(toast.id);
                  }}
                  className="inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 rounded-lg bg-[#EFF6FF] dark:bg-blue-950/60 hover:bg-[#DBEAFE] dark:hover:bg-blue-900/60 text-[#1D4ED8] dark:text-blue-300 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/40"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{toast.actionLabel}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="p-1.5 rounded-lg text-[#64748B] hover:text-[#111827] dark:text-slate-400 dark:hover:text-white transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
