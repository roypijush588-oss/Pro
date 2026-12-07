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
        'inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap shrink-0 transition-colors shadow-[0_1px_2px_rgba(15,23,42,0.06)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/50 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0B1120] disabled:opacity-50 disabled:cursor-not-allowed',
        variant === 'brand'
          ? 'bg-[#2563EB] text-white hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]'
          : 'bg-[#111827] text-white hover:bg-[#1F2937] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]',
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
      ? 'border-rose-200 dark:border-rose-500/35 bg-white dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/20'
      : tone === 'success'
        ? 'border-emerald-200 dark:border-emerald-500/35 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
        : active
          ? 'border-[#BFDBFE] dark:border-[#3B82F6]/50 bg-[#EFF6FF] dark:bg-[#1D325E] text-[#1D4ED8] dark:text-blue-300'
          : 'border-[#E5E7EB] dark:border-[#24324D] bg-white dark:bg-[#162038] text-[#111827] dark:text-slate-100 hover:bg-[#F8FAFC] dark:hover:bg-[#1C2946]';

  return (
    <motion.button
      type={type}
      whileTap={props.disabled ? undefined : { scale: 0.985 }}
      transition={{ duration: 0.14 }}
      className={cn(
        'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl border text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40 disabled:opacity-50 disabled:cursor-not-allowed',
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
        'inline-flex items-center justify-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40 disabled:opacity-45 disabled:cursor-not-allowed',
        size === 'sm' ? 'min-w-[38px] min-h-[38px] p-2' : 'min-w-[44px] min-h-[44px] p-2.5',
        active
          ? 'bg-[#EFF6FF] dark:bg-[#1D325E] border-[#BFDBFE] dark:border-[#3B82F6]/50 text-[#2563EB] dark:text-blue-300'
          : 'bg-white dark:bg-[#162038] border-[#E5E7EB] dark:border-[#24324D] text-[#475569] dark:text-slate-300 hover:text-[#111827] dark:hover:text-white hover:bg-[#F8FAFC] dark:hover:bg-[#1C2946]',
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}
