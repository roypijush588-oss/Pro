import React from 'react';
import { cn } from '../../lib/utils';

export type StatusTone = 'neutral' | 'blue' | 'success' | 'warning' | 'danger';

interface StatusPillProps {
  tone?: StatusTone;
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

const toneClasses: Record<StatusTone, string> = {
  neutral:
    'text-[#475569] dark:text-slate-300 bg-[#F1F5F9] dark:bg-[#18233E] border-[#E2E8F0] dark:border-[#24324D]',
  blue:
    'text-[#1D4ED8] dark:text-blue-300 bg-[#EFF6FF] dark:bg-blue-500/15 border-[#BFDBFE] dark:border-blue-500/35',
  success:
    'text-[#15803D] dark:text-emerald-300 bg-[#F0FDF4] dark:bg-emerald-500/15 border-[#BBF7D0] dark:border-emerald-500/35',
  warning:
    'text-[#C2410C] dark:text-amber-300 bg-[#FFF7ED] dark:bg-amber-500/15 border-[#FED7AA] dark:border-amber-500/35',
  danger:
    'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/35',
};

export function StatusPill({ tone = 'neutral', icon, children, className }: StatusPillProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium whitespace-nowrap tabular-nums',
        toneClasses[tone],
        className
      )}
    >
      {icon && <span className="shrink-0">{icon}</span>}
      <span>{children}</span>
    </span>
  );
}
