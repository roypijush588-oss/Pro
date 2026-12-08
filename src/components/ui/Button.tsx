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
        'inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-[10px] text-[13px] font-bold whitespace-nowrap shrink-0 transition-colors shadow-[0_1px_2px_rgba(17,27,50,0.08)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/50 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#09101D] disabled:opacity-50 disabled:cursor-not-allowed',
        variant === 'brand'
          ? 'bg-[#315FE8] text-white hover:bg-[#254ED0] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]'
          : 'bg-[#111B32] text-white hover:bg-[#1E2D52] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]',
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
        ? 'border-[#B7E4D4] dark:border-emerald-500/35 bg-[#E9F6F1] dark:bg-emerald-500/15 text-[#187B62] dark:text-emerald-300'
        : active
          ? 'border-[#B9CAFF] dark:border-[#3B82F6]/50 bg-[#EDF2FF] dark:bg-[#1D325E] text-[#315FE8] dark:text-blue-300'
          : 'border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#162038] text-[#172033] dark:text-slate-100 hover:bg-[#F4F6FA] dark:hover:bg-[#1C2946]';

  return (
    <motion.button
      type={type}
      whileTap={props.disabled ? undefined : { scale: 0.985 }}
      transition={{ duration: 0.14 }}
      className={cn(
        'inline-flex items-center justify-center gap-2 min-h-[42px] px-3.5 py-2 rounded-[10px] border text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/40 disabled:opacity-50 disabled:cursor-not-allowed',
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
        'inline-flex items-center justify-center rounded-[10px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/40 disabled:opacity-45 disabled:cursor-not-allowed',
        size === 'sm' ? 'min-w-[36px] min-h-[36px] p-1.5' : 'min-w-[42px] min-h-[42px] p-2',
        active
          ? 'bg-[#EDF2FF] dark:bg-[#1D325E] border-[#B9CAFF] dark:border-[#3B82F6]/50 text-[#315FE8] dark:text-blue-300'
          : 'bg-white dark:bg-[#162038] border-[#D9E0EC] dark:border-[#24324D] text-[#566177] dark:text-slate-300 hover:text-[#172033] dark:hover:text-white hover:bg-[#F4F6FA] dark:hover:bg-[#1C2946]',
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}
