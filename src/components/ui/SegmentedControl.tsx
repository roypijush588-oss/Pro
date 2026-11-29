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
        'inline-flex items-center p-1 rounded-xl bg-[#F1F5F9] border border-[#E2E8F0]',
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
              'relative flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/40',
              fullWidth && 'flex-1',
              size === 'sm' ? 'min-h-[36px] px-3 py-1.5 text-xs' : 'min-h-[42px] px-4 py-2 text-sm',
              isActive ? 'text-[#111827]' : 'text-[#64748B] hover:text-[#111827]'
            )}
          >
            {isActive && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                className="absolute inset-0 bg-white rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.07)] border border-[#E5E7EB]/80"
                aria-hidden="true"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {option.icon && (
                <span className={cn('shrink-0', isActive ? 'text-[#2563EB]' : 'text-current')}>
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
