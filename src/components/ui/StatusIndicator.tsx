import React from 'react';
import { cn } from '../../lib/utils';

export type StatusTone = 'neutral' | 'blue' | 'success' | 'warning' | 'danger' | 'purple';

interface StatusPillProps {
  tone?: StatusTone;
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

const toneClasses: Record<StatusTone, string> = {
  neutral:
    'text-[#566177] dark:text-slate-300 bg-[#F0F3F8] dark:bg-[#18233E] border-[#E7EBF3] dark:border-[#24324D]',
  blue:
    'text-[#315FE8] dark:text-blue-300 bg-[#EDF2FF] dark:bg-blue-500/15 border-[#D5E1FF] dark:border-blue-500/35',
  success:
    'text-[#187B62] dark:text-emerald-300 bg-[#E9F6F1] dark:bg-emerald-500/15 border-[#C8EAE0] dark:border-emerald-500/35',
  warning:
    'text-[#C27A25] dark:text-amber-300 bg-[#FFF4E7] dark:bg-amber-500/15 border-[#F5DEC0] dark:border-amber-500/35',
  danger:
    'text-[#C94D5B] dark:text-rose-300 bg-[#FFF0F2] dark:bg-rose-500/15 border-[#F7CDD2] dark:border-rose-500/35',
  purple:
    'text-[#7954C7] dark:text-purple-300 bg-[#F3EFFF] dark:bg-purple-500/15 border-[#DED3FA] dark:border-purple-500/35',
};

export function StatusPill({ tone = 'neutral', icon, children, className }: StatusPillProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border text-[11px] font-bold whitespace-nowrap tabular-nums',
        toneClasses[tone],
        className
      )}
    >
      {icon && <span className="shrink-0">{icon}</span>}
      <span>{children}</span>
    </span>
  );
}
