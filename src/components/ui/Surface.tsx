import React from 'react';
import { cn } from '../../lib/utils';

export type SurfaceVariant = 'elevated' | 'flat' | 'tinted' | 'inset';

interface SurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: SurfaceVariant;
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const variantClasses: Record<SurfaceVariant, string> = {
  elevated: 'bg-white border border-[#E5E7EB] shadow-[0_1px_2px_rgba(15,23,42,0.04)]',
  flat: 'bg-white border border-[#E5E7EB]',
  tinted: 'bg-[#EFF6FF]/65 border border-[#BFDBFE]/70',
  inset: 'bg-[#F8FAFC] border border-[#E5E7EB]',
};

const paddingClasses: Record<'none' | 'sm' | 'md' | 'lg', string> = {
  none: '',
  sm: 'p-4',
  md: 'p-5 sm:p-6',
  lg: 'p-6 sm:p-8',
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
        'rounded-2xl transition-colors',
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
  return <hr className={cn('border-0 border-t border-[#E5E7EB]', className)} />;
}
