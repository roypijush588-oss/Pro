import React from 'react';
import { motion, HTMLMotionProps } from 'motion/react';
import { Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils';

interface PrimaryButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?: 'ink' | 'brand';
  loading?: boolean;
  loadingText?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  fullWidth?: boolean;
  children?: React.ReactNode;
}

export function PrimaryButton({
  variant = 'ink',
  loading = false,
  loadingText,
  leftIcon,
  rightIcon,
  fullWidth = false,
  disabled,
  className,
  children,
  type = 'button',
  ...props
}: PrimaryButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <motion.button
      type={type}
      disabled={isDisabled}
      whileTap={isDisabled ? undefined : { scale: 0.985 }}
      transition={{ duration: 0.14 }}
      className={cn(
        'inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap transition-colors shadow-[0_1px_2px_rgba(15,23,42,0.06)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/40 focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed',
        variant === 'brand'
          ? 'bg-[#2563EB] text-white hover:bg-[#1D4ED8]'
          : 'bg-[#111827] text-white hover:bg-[#1F2937] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8]',
        fullWidth && 'w-full',
        className
      )}
      {...props}
    >
      {loading ? (
        <>
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          <span>{loadingText ?? children}</span>
        </>
      ) : (
        <>
          {leftIcon && <span className="shrink-0">{leftIcon}</span>}
          <span>{children}</span>
          {rightIcon && <span className="shrink-0">{rightIcon}</span>}
        </>
      )}
    </motion.button>
  );
}

interface SecondaryButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  active?: boolean;
  tone?: 'neutral' | 'danger' | 'success';
  children?: React.ReactNode;
}

export function SecondaryButton({
  leftIcon,
  rightIcon,
  active = false,
  tone = 'neutral',
  className,
  children,
  type = 'button',
  ...props
}: SecondaryButtonProps) {
  const toneClass =
    tone === 'danger'
      ? 'border-rose-200 bg-white text-rose-700 hover:bg-rose-50'
      : tone === 'success'
        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
        : active
          ? 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]'
          : 'border-[#E5E7EB] bg-white text-[#111827] hover:bg-[#F8FAFC]';

  return (
    <motion.button
      type={type}
      whileTap={props.disabled ? undefined : { scale: 0.985 }}
      transition={{ duration: 0.14 }}
      className={cn(
        'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl border text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/30 disabled:opacity-50 disabled:cursor-not-allowed',
        toneClass,
        className
      )}
      {...props}
    >
      {leftIcon && <span className="shrink-0">{leftIcon}</span>}
      <span>{children}</span>
      {rightIcon && <span className="shrink-0">{rightIcon}</span>}
    </motion.button>
  );
}

interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  active?: boolean;
  size?: 'sm' | 'md';
}

export function IconButton({
  label,
  active = false,
  size = 'md',
  className,
  children,
  type = 'button',
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={props.title ?? label}
      className={cn(
        'inline-flex items-center justify-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35 disabled:opacity-45 disabled:cursor-not-allowed',
        size === 'sm' ? 'min-w-[38px] min-h-[38px] p-2' : 'min-w-[44px] min-h-[44px] p-2.5',
        active
          ? 'bg-[#EFF6FF] border-[#BFDBFE] text-[#2563EB]'
          : 'bg-white border-[#E5E7EB] text-[#475569] hover:text-[#111827] hover:bg-[#F8FAFC]',
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}
