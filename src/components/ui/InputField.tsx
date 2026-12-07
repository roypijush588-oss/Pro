import React, { useId } from 'react';
import { cn } from '../../lib/utils';

interface BaseFieldProps {
  label?: string;
  hint?: string;
  error?: string;
  containerClassName?: string;
}

interface InputFieldProps extends React.InputHTMLAttributes<HTMLInputElement>, BaseFieldProps {
  leftIcon?: React.ReactNode;
}

export function InputField({
  label,
  hint,
  error,
  leftIcon,
  containerClassName,
  className,
  id,
  ...props
}: InputFieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;

  return (
    <div className={cn('space-y-1.5', containerClassName)}>
      {label && (
        <label htmlFor={fieldId} className="block text-sm font-medium text-[#111827] dark:text-slate-200">
          {label}
        </label>
      )}
      <div className="relative">
        {leftIcon && (
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#64748B] dark:text-slate-400 pointer-events-none">
            {leftIcon}
          </span>
        )}
        <input
          id={fieldId}
          className={cn(
            'w-full min-h-[44px] bg-white dark:bg-[#0E1628] border border-[#E5E7EB] dark:border-[#24324D] rounded-xl text-sm text-[#111827] dark:text-slate-100 placeholder:text-[#94A3B8] dark:placeholder:text-slate-500 transition-all outline-none focus:border-[#2563EB] dark:focus:border-[#3B82F6] focus:ring-2 focus:ring-[#2563EB]/20 dark:focus:ring-[#3B82F6]/25 disabled:opacity-60 disabled:bg-[#F8FAFC] dark:disabled:bg-[#0B1120]',
            leftIcon ? 'pl-10 pr-4' : 'px-3.5',
            error && 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20',
            className
          )}
          {...props}
        />
      </div>
      {error ? (
        <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
      ) : hint ? (
        <p className="text-xs text-[#64748B] dark:text-slate-400">{hint}</p>
      ) : null}
    </div>
  );
}

interface TextAreaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement>, BaseFieldProps {}

export function TextArea({
  label,
  hint,
  error,
  containerClassName,
  className,
  id,
  ...props
}: TextAreaProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;

  return (
    <div className={cn('space-y-1.5', containerClassName)}>
      {label && (
        <label htmlFor={fieldId} className="block text-sm font-medium text-[#111827] dark:text-slate-200">
          {label}
        </label>
      )}
      <textarea
        id={fieldId}
        className={cn(
          'w-full bg-[#F8FAFC] dark:bg-[#0E1628] border border-[#E5E7EB] dark:border-[#24324D] rounded-xl p-4 text-[15px] leading-relaxed text-[#111827] dark:text-slate-100 placeholder:text-[#94A3B8] dark:placeholder:text-slate-500 transition-all outline-none focus:bg-white dark:focus:bg-[#131C31] focus:border-[#2563EB] dark:focus:border-[#3B82F6] focus:ring-2 focus:ring-[#2563EB]/20 disabled:opacity-60 resize-none',
          error && 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20',
          className
        )}
        {...props}
      />
      {error ? (
        <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
      ) : hint ? (
        <p className="text-xs text-[#64748B] dark:text-slate-400">{hint}</p>
      ) : null}
    </div>
  );
}

interface SelectFieldProps extends React.SelectHTMLAttributes<HTMLSelectElement>, BaseFieldProps {
  children: React.ReactNode;
}

export function SelectField({
  label,
  hint,
  error,
  containerClassName,
  className,
  id,
  children,
  ...props
}: SelectFieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;

  return (
    <div className={cn('space-y-1.5', containerClassName)}>
      {label && (
        <label htmlFor={fieldId} className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#64748B] dark:text-slate-400">
          {label}
        </label>
      )}
      <select
        id={fieldId}
        className={cn(
          'w-full min-h-[44px] px-3.5 py-2.5 bg-[#F8FAFC] dark:bg-[#0E1628] border border-[#E5E7EB] dark:border-[#24324D] rounded-xl text-sm font-medium text-[#111827] dark:text-slate-100 outline-none transition-all focus:bg-white dark:focus:bg-[#131C31] focus:border-[#2563EB] dark:focus:border-[#3B82F6] focus:ring-2 focus:ring-[#2563EB]/20 disabled:opacity-60',
          className
        )}
        {...props}
      >
        {children}
      </select>
      {error ? (
        <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
      ) : hint ? (
        <p className="text-xs text-[#64748B] dark:text-slate-400">{hint}</p>
      ) : null}
    </div>
  );
}
