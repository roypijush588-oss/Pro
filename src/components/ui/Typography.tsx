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
  icon,
  backLabel = 'Back',
  onBack,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <header className={cn('space-y-3', className)}>
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 min-h-[36px] text-sm font-medium text-[#64748B] hover:text-[#111827] transition-colors rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/30"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{backLabel}</span>
        </button>
      )}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          {(eyebrow || icon) && (
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-[#2563EB]">
              {icon && <span className="shrink-0">{icon}</span>}
              {eyebrow && <span>{eyebrow}</span>}
            </div>
          )}
          <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[#111827] leading-tight">
            {title}
          </h1>
          {description && (
            <p className="text-sm sm:text-[15px] text-[#64748B] leading-relaxed max-w-2xl">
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
    <div className={cn('flex items-baseline justify-between gap-3', className)}>
      <div className="flex items-baseline gap-2.5 min-w-0">
        <h2 className="font-display text-base sm:text-lg font-semibold text-[#111827] tracking-tight truncate">
          {title}
        </h2>
        {meta && (
          <span className="text-xs font-medium text-[#64748B] tabular-nums shrink-0">
            {meta}
          </span>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
