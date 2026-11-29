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
  neutral: 'text-[#475569] bg-[#F1F5F9] border-[#E2E8F0]',
  blue: 'text-[#1D4ED8] bg-[#EFF6FF] border-[#BFDBFE]',
  success: 'text-[#15803D] bg-[#F0FDF4] border-[#BBF7D0]',
  warning: 'text-[#C2410C] bg-[#FFF7ED] border-[#FED7AA]',
  danger: 'text-rose-700 bg-rose-50 border-rose-200',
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
