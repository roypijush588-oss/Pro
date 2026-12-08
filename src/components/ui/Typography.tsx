import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { cn } from '../../lib/utils';

interface PageHeaderProps {
  title: string;
  description?: string;
  eyebrow?: string;
  icon?: React.ReactNode;
  backLabel?: string;
  onBack?: () => void;
  actions?: React.ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  description,
  eyebrow,
  backLabel = 'Back',
  onBack,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <header className={cn('space-y-1.5', className)}>
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 min-h-[32px] text-[11px] font-bold text-[#748097] dark:text-slate-400 hover:text-[#172033] dark:hover:text-white transition-colors rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/35"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{backLabel}</span>
        </button>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          {eyebrow && (
            <p className="text-[9px] font-extrabold uppercase tracking-[1.25px] text-[#315FE8] dark:text-[#60A5FA] mb-1.5">
              {eyebrow}
            </p>
          )}
          <h1 className="font-display text-[23px] sm:text-[26px] font-extrabold tracking-[-0.04em] text-[#172033] dark:text-white leading-[1.18] text-balance">
            {title}
          </h1>
          {description && (
            <p className="text-[10px] sm:text-[11px] text-[#748097] dark:text-slate-400 leading-snug mt-1.5 max-w-[320px] sm:max-w-none">
              {description}
            </p>
          )}
        </div>
        {actions && (
          <div className="flex items-center gap-2 flex-wrap shrink-0 print:hidden">
            {actions}
          </div>
        )}
      </div>
    </header>
  );
}

interface SectionHeaderProps {
  title: string;
  meta?: string;
  action?: React.ReactNode;
  className?: string;
}

export function SectionHeader({ title, meta, action, className }: SectionHeaderProps) {
  return (
    <div className={cn('flex items-center justify-between gap-3', className)}>
      <div className="flex items-baseline gap-2.5 min-w-0">
        <h2 className="font-display text-[14px] sm:text-[15px] font-extrabold text-[#172033] dark:text-slate-100 tracking-tight truncate">
          {title}
        </h2>
        {meta && (
          <span className="text-xs font-semibold text-[#748097] dark:text-slate-400 tabular-nums shrink-0">
            {meta}
          </span>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
