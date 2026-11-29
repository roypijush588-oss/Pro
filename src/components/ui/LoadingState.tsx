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
        'flex flex-col items-center justify-center text-center px-6 py-12 rounded-2xl bg-white border border-[#E5E7EB]',
        className
      )}
    >
      <div className="w-11 h-11 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center mb-3.5">
        <Loader2 className="w-5 h-5 animate-spin" />
      </div>
      <p className="text-sm font-semibold text-[#111827]">{title}</p>
      <p className="text-xs text-[#64748B] mt-1 max-w-xs">{description}</p>
    </motion.div>
  );
}
