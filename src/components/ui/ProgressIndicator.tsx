import React from 'react';
import { motion } from 'motion/react';
import { cn } from '../../lib/utils';

interface ProgressIndicatorProps {
  current: number;
  total: number;
  label?: string;
  className?: string;
}

export function ProgressIndicator({ current, total, label, className }: ProgressIndicatorProps) {
  const safeTotal = Math.max(total, 1);
  const clampedCurrent = Math.min(Math.max(current, 0), safeTotal);
  const percentage = Math.round((clampedCurrent / safeTotal) * 100);

  return (
    <div className={cn('space-y-2', className)}>
      {label && (
        <div className="flex items-center justify-between text-xs font-semibold text-[#748097] dark:text-slate-400">
          <span>{label}</span>
          <span className="tabular-nums text-[#172033] dark:text-slate-100 font-bold">
            {clampedCurrent} / {safeTotal}
          </span>
        </div>
      )}
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={safeTotal}
        aria-valuenow={clampedCurrent}
        className="w-full h-1.5 bg-[#EDF0F6] dark:bg-[#1E2C4A] rounded-full overflow-hidden"
      >
        <motion.div
          className="h-full bg-[#315FE8] dark:bg-[#3B82F6] rounded-full"
          initial={false}
          animate={{ width: `${percentage}%` }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        />
      </div>
    </div>
  );
}
