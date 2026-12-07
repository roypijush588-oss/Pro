import React from 'react';
import { motion } from 'motion/react';
import { cn } from '../../lib/utils';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
}

interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  layoutId: string;
  ariaLabel: string;
  fullWidth?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  ariaLabel,
  fullWidth = false,
  size = 'md',
  className,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'inline-flex items-center p-1 rounded-xl bg-[#F1F5F9] dark:bg-[#0E1628] border border-[#E2E8F0] dark:border-[#24324D]',
        fullWidth && 'w-full',
        className
      )}
    >
      {options.map((option) => {
        const isActive = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(option.value)}
            className={cn(
              'relative flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40',
              fullWidth && 'flex-1',
              size === 'sm' ? 'min-h-[36px] px-3 py-1.5 text-xs' : 'min-h-[42px] px-4 py-2 text-sm',
              isActive
                ? 'text-[#111827] dark:text-white'
                : 'text-[#64748B] dark:text-slate-400 hover:text-[#111827] dark:hover:text-slate-200'
            )}
          >
            {isActive && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                className="absolute inset-0 bg-white dark:bg-[#1E2C4A] rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.07)] border border-[#E5E7EB]/80 dark:border-[#334A75]"
                aria-hidden="true"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {option.icon && (
                <span className={cn('shrink-0', isActive ? 'text-[#2563EB] dark:text-blue-400' : 'text-current')}>
                  {option.icon}
                </span>
              )}
              <span>{option.label}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
