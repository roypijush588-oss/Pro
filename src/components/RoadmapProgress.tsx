import React, { useEffect } from 'react';
import { Check, ChevronRight, Map as MapIcon, X } from 'lucide-react';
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
      {/* Single-Row Compact Roadmap Button */}
      <div className="shrink-0 flex items-center gap-1.5">
        <button
          type="button"
          onClick={onToggleExpand}
          aria-expanded={isExpanded}
          aria-haspopup="dialog"
          className="flex-1 min-w-0 flex items-center justify-between gap-2 bg-white border border-[#E5E7EB] hover:border-[#2563EB]/50 rounded-xl px-3 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors text-left"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#EFF6FF] text-[#2563EB] text-xs font-semibold shrink-0">
              <MapIcon className="w-3.5 h-3.5" />
              <span>Roadmap</span>
            </span>
            <span className="text-xs font-semibold text-[#111827] tabular-nums shrink-0">
              {isFinished ? `${totalSteps}/${totalSteps}` : `${resolvedActiveIndex + 1}/${totalSteps}`}
            </span>
            <span className="text-xs text-[#475569] truncate">
              {isFinished ? (
                'Completed'
              ) : (
                <MathContent variant="inline">{activeStep?.title}</MathContent>
              )}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="hidden sm:inline text-[11px] font-medium text-[#64748B] tabular-nums">
              {progressPercent}%
            </span>
            <ChevronRight className="w-4 h-4 text-[#64748B]" />
          </div>
        </button>

        <button
          type="button"
          onClick={onClose}
          aria-label="Clear roadmap"
          title="Clear roadmap"
          className="w-9 h-9 inline-flex items-center justify-center rounded-xl bg-white border border-[#E5E7EB] text-[#94A3B8] hover:text-[#111827] hover:bg-[#F8FAFC] transition-colors shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Full Roadmap Modal / Sheet Fitting All Milestones Cleanly in One View */}
      {isExpanded && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Learning roadmap: ${roadmap.topic}`}
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={onToggleExpand}
        >
          <div
            className="w-full sm:max-w-lg max-h-[85vh] bg-white dark:bg-slate-900 border border-[#E5E7EB] dark:border-slate-800 rounded-t-2xl sm:rounded-2xl shadow-xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-4 py-3.5 border-b border-[#F1F5F9] dark:border-slate-800 space-y-2.5 shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#2563EB]">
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
                  className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-[#64748B] hover:text-[#111827] hover:bg-[#F1F5F9] transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-[#64748B] tabular-nums">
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
                  className="w-full h-2 rounded-full bg-[#E2E8F0] dark:bg-slate-800 overflow-hidden"
                >
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isFinished ? 'bg-emerald-600' : 'bg-[#2563EB]'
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
                        ? 'bg-[#EFF6FF] dark:bg-blue-950/40 border border-[#BFDBFE] dark:border-blue-800/60'
                        : 'hover:bg-[#F8FAFC] dark:hover:bg-slate-800/60 border border-transparent'
                    }`}
                  >
                    <div className="flex flex-col items-center shrink-0 pt-0.5">
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-xs tabular-nums shrink-0 ${
                          isDone
                            ? 'bg-emerald-600 text-white'
                            : isCurrent
                            ? 'bg-[#2563EB] text-white ring-2 ring-[#DBEAFE] font-bold'
                            : 'bg-white dark:bg-slate-800 border border-[#CBD5E1] dark:border-slate-600 text-[#64748B] font-semibold'
                        }`}
                      >
                        {isDone ? <Check className="w-3.5 h-3.5 stroke-[2.5]" /> : idx + 1}
                      </span>
                      {!isLast && (
                        <span
                          aria-hidden="true"
                          className={`w-[2px] flex-1 mt-1 rounded-full ${
                            isDone ? 'bg-emerald-300' : 'bg-[#E2E8F0] dark:bg-slate-700'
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
                          className={`text-[11px] font-semibold shrink-0 px-2 py-0.5 rounded-full ${
                            isDone
                              ? 'bg-emerald-50 text-emerald-700'
                              : isCurrent
                              ? 'bg-white text-[#2563EB]'
                              : 'text-[#94A3B8]'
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
            <div className="px-4 py-3 border-t border-[#F1F5F9] dark:border-slate-800 flex items-center justify-between gap-2 bg-[#F8FAFC]/70 dark:bg-slate-900 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-[#64748B] hover:text-red-600 hover:bg-red-50 transition-colors"
              >
                Clear roadmap
              </button>
              <button
                type="button"
                onClick={onToggleExpand}
                className="px-4 py-1.5 rounded-lg bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] transition-colors"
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
