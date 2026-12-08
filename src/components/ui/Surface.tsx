import React from 'react';
import { cn } from '../../lib/utils';

export type SurfaceVariant = 'elevated' | 'flat' | 'tinted' | 'inset';

interface SurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: SurfaceVariant;
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const variantClasses: Record<SurfaceVariant, string> = {
  elevated:
    'bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] shadow-[0_1px_2px_rgba(23,32,51,0.04)] dark:shadow-[0_8px_24px_rgba(2,6,23,0.35)]',
  flat: 'bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D]',
  tinted:
    'bg-[#EDF2FF]/75 dark:bg-[#16233F] border border-[#B9CAFF]/80 dark:border-[#2E4878]',
  inset: 'bg-[#F4F6FA] dark:bg-[#0E1628] border border-[#E7EBF3] dark:border-[#24324D]',
};

const paddingClasses: Record<'none' | 'sm' | 'md' | 'lg', string> = {
  none: '',
  sm: 'p-4',
  md: 'p-5 sm:p-6',
  lg: 'p-6 sm:p-7',
};

export function Surface({
  variant = 'elevated',
  padding = 'md',
  className,
  children,
  ...props
}: SurfaceProps) {
  return (
    <div
      className={cn(
        'rounded-[16px] transition-colors',
        variantClasses[variant],
        paddingClasses[padding],
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function SectionDivider({ className }: { className?: string }) {
  return <hr className={cn('border-0 border-t border-[#E7EBF3] dark:border-[#24324D]', className)} />;
}
