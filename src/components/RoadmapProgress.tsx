import React, { useEffect } from 'react';
import { Check, Map as MapIcon, X } from 'lucide-react';
import type { StudyRoadmap, StudyRoadmapStep } from '../lib/gemini';
import { MathContent } from './MathContent';

interface RoadmapProgressProps {
  roadmap: StudyRoadmap;
  isExpanded: boolean;
  disabled?: boolean;
  onToggleExpand: () => void;
  onSelectStep: (step: StudyRoadmapStep, index: number) => void;
  onClose: () => void;
}

export function RoadmapProgress({
  roadmap,
  isExpanded,
  disabled = false,
  onToggleExpand,
  onSelectStep,
  onClose,
}: RoadmapProgressProps) {
  const steps = roadmap.steps ?? [];
  const totalSteps = steps.length;

  useEffect(() => {
    if (!isExpanded || totalSteps === 0) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onToggleExpand();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isExpanded, onToggleExpand, totalSteps]);

  if (totalSteps === 0) return null;

  const completedSteps = steps.filter((s) => s.status === 'completed').length;
  const remainingSteps = Math.max(0, totalSteps - completedSteps);
  const progressPercent = Math.round((completedSteps / totalSteps) * 100);
  const isFinished = completedSteps === totalSteps;

  const safeCurrentIndex = Math.min(
    Math.max(0, roadmap.currentStepIndex ?? 0),
    totalSteps - 1
  );
  const activeIndex = steps.findIndex((s) => s.status === 'in_progress');
  const resolvedActiveIndex = activeIndex >= 0 ? activeIndex : safeCurrentIndex;
  const activeStep = steps[resolvedActiveIndex] ?? steps[0];

  return (
    <>
      {/* Full-Width Inline Roadmap Progress Strip matching Study Chat Mockup */}
      <div className="shrink-0 border-b border-[#E5E7EB] dark:border-[#1E2B45] pb-2.5 pt-0.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={isExpanded}
            aria-haspopup="dialog"
            className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40 rounded-lg py-0.5"
          >
            <span className="min-w-0 flex-1 text-[13px] font-medium text-[#111827] dark:text-slate-100 truncate group-hover:text-[#2563EB] dark:group-hover:text-blue-400 transition-colors">
              {roadmap.topic}
              <span className="text-[#64748B] dark:text-slate-400"> · </span>
              <span>
                Step {isFinished ? `${totalSteps}/${totalSteps}` : `${resolvedActiveIndex + 1}/${totalSteps}`}:{' '}
              </span>
              {isFinished ? (
                'Completed'
              ) : (
                <MathContent variant="inline">{activeStep?.title}</MathContent>
              )}
            </span>
            <span className="text-[13px] font-semibold text-[#2563EB] dark:text-[#3B82F6] tabular-nums shrink-0">
              {progressPercent}%
            </span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Clear roadmap"
            title="Clear roadmap"
            className="w-6 h-6 inline-flex items-center justify-center rounded-md text-[#94A3B8] dark:text-slate-500 hover:text-[#111827] dark:hover:text-white hover:bg-[#F1F5F9] dark:hover:bg-[#1C2946] transition-colors shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleExpand}
          aria-label="Open learning roadmap steps"
          className="mt-1.5 block w-full h-1.5 rounded-full bg-[#E2E8F0] dark:bg-[#1E2B45] overflow-hidden text-left"
        >
          <span
            className={`block h-full rounded-full transition-all duration-300 ${
              isFinished ? 'bg-emerald-500' : 'bg-[#2563EB] dark:bg-[#3B82F6]'
            }`}
            style={{ width: `${progressPercent}%` }}
          />
        </button>
      </div>

      {/* Full Roadmap Modal / Sheet Fitting All Milestones Cleanly in One View */}
      {isExpanded && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Learning roadmap: ${roadmap.topic}`}
          className="fixed inset-0 z-50 bg-[#020617]/70 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={onToggleExpand}
        >
          <div
            className="w-full sm:max-w-lg max-h-[85vh] bg-white dark:bg-[#131C31] border border-[#E5E7EB] dark:border-[#24324D] rounded-t-2xl sm:rounded-2xl shadow-xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-4 py-3.5 border-b border-[#F1F5F9] dark:border-[#24324D] space-y-2.5 shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] dark:text-blue-400">
                    <MapIcon className="w-3.5 h-3.5 shrink-0" />
                    <span>Learning Roadmap</span>
                  </div>
                  <h2 className="font-display text-base font-bold text-[#111827] dark:text-slate-100 leading-snug">
                    {roadmap.topic}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={onToggleExpand}
                  aria-label="Close roadmap dialog"
                  className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-[#64748B] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white hover:bg-[#F1F5F9] dark:hover:bg-[#1C2946] transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
                  <span>
                    {completedSteps} of {totalSteps} completed · {remainingSteps} left
                  </span>
                  <span className="font-semibold text-[#111827] dark:text-slate-200">
                    {progressPercent}%
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={progressPercent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="w-full h-2 rounded-full bg-[#E2E8F0] dark:bg-[#1E2C4A] overflow-hidden"
                >
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isFinished ? 'bg-emerald-500' : 'bg-[#2563EB] dark:bg-[#3B82F6]'
                    }`}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Complete Vertical Milestone List */}
            <div className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
              {steps.map((step, idx) => {
                const isDone = step.status === 'completed';
                const isCurrent = step.status === 'in_progress';
                const isLast = idx === totalSteps - 1;

                return (
                  <button
                    key={step.id || idx}
                    type="button"
                    disabled={disabled}
                    onClick={() => onSelectStep(step, idx)}
                    aria-current={isCurrent ? 'step' : undefined}
                    className={`w-full text-left flex items-stretch gap-3 px-3 py-2.5 rounded-xl transition-colors disabled:opacity-60 ${
                      isCurrent
                        ? 'bg-[#EFF6FF] dark:bg-[#16233F] border border-[#BFDBFE] dark:border-[#3B82F6]/45'
                        : 'hover:bg-[#F8FAFC] dark:hover:bg-[#18233E] border border-transparent'
                    }`}
                  >
                    <div className="flex flex-col items-center shrink-0 pt-0.5">
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-xs tabular-nums shrink-0 ${
                          isDone
                            ? 'bg-emerald-600 text-white'
                            : isCurrent
                            ? 'bg-[#2563EB] dark:bg-[#3B82F6] text-white ring-2 ring-[#DBEAFE] dark:ring-blue-500/30 font-bold'
                            : 'bg-white dark:bg-[#0E1628] border border-[#CBD5E1] dark:border-[#2C3D61] text-[#64748B] dark:text-slate-400 font-semibold'
                        }`}
                      >
                        {isDone ? <Check className="w-3.5 h-3.5 stroke-[2.5]" /> : idx + 1}
                      </span>
                      {!isLast && (
                        <span
                          aria-hidden="true"
                          className={`w-[2px] flex-1 mt-1 rounded-full ${
                            isDone ? 'bg-emerald-400 dark:bg-emerald-500/50' : 'bg-[#E2E8F0] dark:bg-[#24324D]'
                          }`}
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 pb-0.5">
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className={`text-sm leading-snug ${
                            isCurrent
                              ? 'font-semibold text-[#1E3A8A] dark:text-blue-200'
                              : isDone
                              ? 'font-medium text-[#111827] dark:text-slate-200'
                              : 'font-medium text-[#475569] dark:text-slate-300'
                          }`}
                        >
                          {idx + 1}. <MathContent variant="inline">{step.title}</MathContent>
                        </span>
                        <span
                          className={`text-[11px] font-semibold shrink-0 ${
                            isDone
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : isCurrent
                              ? 'text-[#2563EB] dark:text-blue-400'
                              : 'text-[#94A3B8] dark:text-slate-500'
                          }`}
                        >
                          {isDone ? 'Done' : isCurrent ? 'Current' : 'Upcoming'}
                        </span>
                      </div>
                      {step.summary && (
                        <p className="text-xs text-[#64748B] dark:text-slate-400 mt-1 leading-relaxed">
                          <MathContent variant="inline">{step.summary}</MathContent>
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Modal Footer */}
            <div className="px-4 py-3 border-t border-[#F1F5F9] dark:border-[#24324D] flex items-center justify-between gap-2 bg-[#F8FAFC]/70 dark:bg-[#0E1628] shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-[#64748B] dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors"
              >
                Clear roadmap
              </button>
              <button
                type="button"
                onClick={onToggleExpand}
                className="px-4 py-1.5 rounded-lg bg-[#2563EB] dark:bg-[#3B82F6] text-white text-xs font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#2563EB] transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
