import React from 'react';
import { motion } from 'motion/react';
import { cn } from '../../lib/utils';

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className={cn(
        'flex flex-col items-center justify-center text-center px-6 py-12 rounded-[16px] bg-white dark:bg-[#131C31] border border-dashed border-[#CBD5E6] dark:border-[#2C3D61]',
        className
      )}
    >
      <div className="w-12 h-12 rounded-[13px] bg-[#EDF2FF] dark:bg-[#1D325E] text-[#315FE8] dark:text-blue-400 flex items-center justify-center mb-4">
        {icon}
      </div>
      <h3 className="font-display text-base font-bold text-[#172033] dark:text-slate-100">{title}</h3>
      <p className="text-xs sm:text-sm text-[#748097] dark:text-slate-400 mt-1.5 max-w-sm leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </motion.div>
  );
}
