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
        <label
          htmlFor={fieldId}
          className="block text-xs font-bold text-[#566177] dark:text-slate-300"
        >
          {label}
        </label>
      )}
      <div className="relative">
        {leftIcon && (
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#748097] dark:text-slate-400 pointer-events-none">
            {leftIcon}
          </span>
        )}
        <input
          id={fieldId}
          className={cn(
            'w-full min-h-[42px] bg-white dark:bg-[#0E1628] border border-[#D9E0EC] dark:border-[#24324D] rounded-[10px] text-[13px] text-[#172033] dark:text-slate-100 placeholder:text-[#94A3B8] dark:placeholder:text-slate-500 transition-all outline-none focus:border-[#315FE8] dark:focus:border-[#3B82F6] focus:ring-2 focus:ring-[#B9CAFF]/60 dark:focus:ring-[#3B82F6]/25 disabled:opacity-60 disabled:bg-[#F5F7FB] dark:disabled:bg-[#0B1120]',
            leftIcon ? 'pl-10 pr-3.5' : 'px-3.5',
            error && 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20',
            className
          )}
          {...props}
        />
      </div>
      {error ? (
        <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
      ) : hint ? (
        <p className="text-xs text-[#748097] dark:text-slate-400">{hint}</p>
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
        <label
          htmlFor={fieldId}
          className="block text-xs font-bold text-[#566177] dark:text-slate-300"
        >
          {label}
        </label>
      )}
      <textarea
        id={fieldId}
        className={cn(
          'w-full bg-white dark:bg-[#0E1628] border border-[#D9E0EC] dark:border-[#24324D] rounded-[10px] p-3.5 text-[14px] leading-relaxed text-[#172033] dark:text-slate-100 placeholder:text-[#94A3B8] dark:placeholder:text-slate-500 transition-all outline-none focus:border-[#315FE8] dark:focus:border-[#3B82F6] focus:ring-2 focus:ring-[#B9CAFF]/60 disabled:opacity-60 resize-y',
          error && 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20',
          className
        )}
        {...props}
      />
      {error ? (
        <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
      ) : hint ? (
        <p className="text-xs text-[#748097] dark:text-slate-400">{hint}</p>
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
        <label
          htmlFor={fieldId}
          className="block text-xs font-bold text-[#566177] dark:text-slate-300"
        >
          {label}
        </label>
      )}
      <select
        id={fieldId}
        className={cn(
          'w-full min-h-[42px] px-3 py-2 bg-white dark:bg-[#0E1628] border border-[#D9E0EC] dark:border-[#24324D] rounded-[10px] text-[13px] font-medium text-[#172033] dark:text-slate-100 outline-none transition-all focus:border-[#315FE8] dark:focus:border-[#3B82F6] focus:ring-2 focus:ring-[#B9CAFF]/60 disabled:opacity-60',
          className
        )}
        {...props}
      >
        {children}
      </select>
      {error ? (
        <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
      ) : hint ? (
        <p className="text-xs text-[#748097] dark:text-slate-400">{hint}</p>
      ) : null}
    </div>
  );
}
