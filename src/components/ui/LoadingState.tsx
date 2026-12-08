import React from 'react';
import { Loader2 } from 'lucide-react';
import { motion } from 'motion/react';
import { cn } from '../../lib/utils';

interface LoadingStateProps {
  title?: string;
  description?: string;
  className?: string;
}

export function LoadingState({
  title = 'Preparing your study material...',
  description = 'Organizing concepts clearly for Madhyamik revision.',
  className,
}: LoadingStateProps) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18 }}
      role="status"
      aria-live="polite"
      className={cn(
        'flex flex-col items-center justify-center text-center px-6 py-12 rounded-[16px] bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D]',
        className
      )}
    >
      <div className="w-11 h-11 rounded-[12px] bg-[#EDF2FF] dark:bg-[#1D325E] text-[#315FE8] dark:text-blue-400 flex items-center justify-center mb-3.5">
        <Loader2 className="w-5 h-5 animate-spin" />
      </div>
      <p className="text-sm font-bold text-[#172033] dark:text-slate-100">{title}</p>
      <p className="text-xs text-[#748097] dark:text-slate-400 mt-1 max-w-xs">{description}</p>
    </motion.div>
  );
}
