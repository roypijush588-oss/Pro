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
  blue: 'bg-[#EFF6FF] text-[#2563EB] border-[#DBEAFE]',
  ink: 'bg-[#F1F5F9] text-[#111827] border-[#E2E8F0]',
  success: 'bg-[#F0FDF4] text-[#16A34A] border-[#DCFCE7]',
  warning: 'bg-[#FFF7ED] text-[#F97316] border-[#FFEDD5]',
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
        'w-full text-left flex items-center gap-3.5 p-4 min-h-[68px] rounded-2xl bg-white border border-[#E5E7EB] hover:border-[#BFDBFE] hover:bg-[#F8FAFC]/80 transition-colors group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35',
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
          <span className="font-display text-sm font-semibold text-[#111827] truncate">
            {title}
          </span>
          {meta && (
            <span className="text-[11px] font-medium text-[#64748B] tabular-nums shrink-0">
              {meta}
            </span>
          )}
        </div>
        <p className="text-xs text-[#64748B] mt-0.5 line-clamp-1">{description}</p>
      </div>
      <ChevronRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#2563EB] group-hover:translate-x-0.5 transition-all shrink-0" />
    </motion.button>
  );
}
