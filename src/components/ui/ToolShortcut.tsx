import React from 'react';
import { motion } from 'motion/react';
import { ChevronRight } from 'lucide-react';
import { cn } from '../../lib/utils';

interface ToolShortcutProps {
  title: string;
  description: string;
  icon: React.ReactNode;
  onClick: () => void;
  tone?: 'blue' | 'ink' | 'success' | 'warning';
  meta?: string;
  className?: string;
}

const iconToneClasses: Record<NonNullable<ToolShortcutProps['tone']>, string> = {
  blue: 'bg-[#EFF6FF] dark:bg-blue-500/15 text-[#2563EB] dark:text-blue-400 border-[#DBEAFE] dark:border-blue-500/30',
  ink: 'bg-[#F1F5F9] dark:bg-indigo-500/15 text-[#111827] dark:text-indigo-300 border-[#E2E8F0] dark:border-indigo-500/30',
  success: 'bg-[#F0FDF4] dark:bg-emerald-500/15 text-[#16A34A] dark:text-emerald-400 border-[#DCFCE7] dark:border-emerald-500/30',
  warning: 'bg-[#FFF7ED] dark:bg-amber-500/15 text-[#F97316] dark:text-amber-400 border-[#FFEDD5] dark:border-amber-500/30',
};

export function ToolShortcut({
  title,
  description,
  icon,
  onClick,
  tone = 'blue',
  meta,
  className,
}: ToolShortcutProps) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileTap={{ scale: 0.985 }}
      transition={{ duration: 0.14 }}
      className={cn(
        'w-full text-left flex items-center gap-3.5 p-4 min-h-[68px] rounded-2xl bg-white dark:bg-[#131C31] border border-[#E5E7EB] dark:border-[#24324D] hover:border-[#BFDBFE] dark:hover:border-[#3B82F6]/60 hover:bg-[#F8FAFC]/80 dark:hover:bg-[#18233E] transition-colors group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40',
        className
      )}
    >
      <div
        className={cn(
          'w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-[1.03]',
          iconToneClasses[tone]
        )}
      >
        {icon}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-display text-sm font-semibold text-[#111827] dark:text-slate-100 truncate">
            {title}
          </span>
          {meta && (
            <span className="text-[11px] font-medium text-[#64748B] dark:text-slate-400 tabular-nums shrink-0">
              {meta}
            </span>
          )}
        </div>
        <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5 line-clamp-1">{description}</p>
      </div>
      <ChevronRight className="w-4 h-4 text-[#94A3B8] dark:text-slate-500 group-hover:text-[#2563EB] dark:group-hover:text-blue-400 group-hover:translate-x-0.5 transition-all shrink-0" />
    </motion.button>
  );
}
