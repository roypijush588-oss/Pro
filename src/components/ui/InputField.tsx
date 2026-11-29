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
        <label htmlFor={fieldId} className="block text-sm font-medium text-[#111827]">
          {label}
        </label>
      )}
      <div className="relative">
        {leftIcon && (
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#64748B] pointer-events-none">
            {leftIcon}
          </span>
        )}
        <input
          id={fieldId}
          className={cn(
            'w-full min-h-[44px] bg-white border border-[#E5E7EB] rounded-xl text-sm text-[#111827] placeholder:text-[#94A3B8] transition-all outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/20 disabled:opacity-60 disabled:bg-[#F8FAFC]',
            leftIcon ? 'pl-10 pr-4' : 'px-3.5',
            error && 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20',
            className
          )}
          {...props}
        />
      </div>
      {error ? (
        <p className="text-xs text-rose-600">{error}</p>
      ) : hint ? (
        <p className="text-xs text-[#64748B]">{hint}</p>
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
        <label htmlFor={fieldId} className="block text-sm font-medium text-[#111827]">
          {label}
        </label>
      )}
      <textarea
        id={fieldId}
        className={cn(
          'w-full bg-[#F8FAFC] border border-[#E5E7EB] rounded-xl p-4 text-[15px] leading-relaxed text-[#111827] placeholder:text-[#94A3B8] transition-all outline-none focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/20 disabled:opacity-60 resize-none',
          error && 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20',
          className
        )}
        {...props}
      />
      {error ? (
        <p className="text-xs text-rose-600">{error}</p>
      ) : hint ? (
        <p className="text-xs text-[#64748B]">{hint}</p>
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
        <label htmlFor={fieldId} className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#64748B]">
          {label}
        </label>
      )}
      <select
        id={fieldId}
        className={cn(
          'w-full min-h-[44px] px-3.5 py-2.5 bg-[#F8FAFC] border border-[#E5E7EB] rounded-xl text-sm font-medium text-[#111827] outline-none transition-all focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/20 disabled:opacity-60',
          className
        )}
        {...props}
      >
        {children}
      </select>
      {error ? (
        <p className="text-xs text-rose-600">{error}</p>
      ) : hint ? (
        <p className="text-xs text-[#64748B]">{hint}</p>
      ) : null}
    </div>
  );
}
