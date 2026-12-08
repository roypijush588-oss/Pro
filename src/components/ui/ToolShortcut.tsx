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
  blue: 'bg-[#EDF2FF] dark:bg-blue-500/15 text-[#315FE8] dark:text-blue-400 border-[#D4E0FF] dark:border-blue-500/30',
  ink: 'bg-[#F4F6FA] dark:bg-indigo-500/15 text-[#172033] dark:text-indigo-300 border-[#E7EBF3] dark:border-indigo-500/30',
  success: 'bg-[#E9F6F1] dark:bg-emerald-500/15 text-[#187B62] dark:text-emerald-400 border-[#BFE6D8] dark:border-emerald-500/30',
  warning: 'bg-[#FFF4E7] dark:bg-amber-500/15 text-[#C27A25] dark:text-amber-400 border-[#F5DFC1] dark:border-amber-500/30',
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
        'w-full text-left flex items-center gap-3 p-3.5 min-h-[60px] rounded-[14px] bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] hover:border-[#CBD6F6] dark:hover:border-[#3B82F6]/60 hover:bg-[#F8FAFF] dark:hover:bg-[#18233E] transition-colors group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/40',
        className
      )}
    >
      <div
        className={cn(
          'w-9 h-9 rounded-[10px] border flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-[1.03]',
          iconToneClasses[tone]
        )}
      >
        {icon}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-display text-[13px] font-bold text-[#172033] dark:text-slate-100 truncate">
            {title}
          </span>
          {meta && (
            <span className="text-[11px] font-semibold text-[#748097] dark:text-slate-400 tabular-nums shrink-0">
              {meta}
            </span>
          )}
        </div>
        <p className="text-xs text-[#748097] dark:text-slate-400 mt-0.5 line-clamp-1">{description}</p>
      </div>
      <ChevronRight className="w-4 h-4 text-[#94A3B8] dark:text-slate-500 group-hover:text-[#315FE8] dark:group-hover:text-blue-400 group-hover:translate-x-0.5 transition-all shrink-0" />
    </motion.button>
  );
}
