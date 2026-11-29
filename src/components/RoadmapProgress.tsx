import React from 'react';
import { Check, ChevronDown, ChevronUp, Map as MapIcon, X } from 'lucide-react';
import type { StudyRoadmap, StudyRoadmapStep } from '../lib/gemini';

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
    <section
      aria-label="Learning roadmap progress"
      className="shrink-0 bg-white border border-[#E5E7EB] rounded-2xl px-3.5 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-2"
    >
      {/* Top Header: Topic, Numeric Progress & Controls */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onToggleExpand}
          aria-expanded={isExpanded}
          className="flex-1 min-w-0 flex items-center gap-2 text-left py-0.5 rounded-lg hover:bg-[#F8FAFC] transition-colors"
        >
          <MapIcon className="w-4 h-4 text-[#2563EB] shrink-0" />
          <div className="min-w-0 flex-1 flex items-baseline justify-between gap-2">
            <span className="text-xs sm:text-sm font-semibold text-[#111827] truncate">
              {roadmap.topic}
            </span>
            <span className="text-[11px] sm:text-xs font-medium text-[#475569] tabular-nums whitespace-nowrap shrink-0">
              {completedSteps}/{totalSteps} done · {remainingSteps} left · {progressPercent}%
            </span>
          </div>
          {isExpanded ? (
            <ChevronUp className="w-4 h-4 text-[#64748B] shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#64748B] shrink-0" />
          )}
        </button>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close roadmap"
          title="Close roadmap"
          className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-[#94A3B8] hover:text-[#111827] hover:bg-[#F1F5F9] transition-colors shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Visual Horizontal Milestone Stepper */}
      <div
        role="progressbar"
        aria-valuenow={progressPercent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${completedSteps} of ${totalSteps} milestones completed`}
        className="overflow-x-auto pb-0.5"
      >
        <ol
          aria-label="Learning roadmap milestones"
          className="flex items-start w-full min-w-max sm:min-w-0"
        >
          {steps.map((step, idx) => {
            const isDone = step.status === 'completed';
            const isCurrent = step.status === 'in_progress';
            const prevCompleted = idx > 0 && steps[idx - 1]?.status === 'completed';
            const nextConnectedCompleted = isDone && idx < totalSteps - 1;

            return (
              <li
                key={step.id || idx}
                className="flex-1 min-w-[68px] sm:min-w-0 flex flex-col items-center"
              >
                <div className="w-full flex items-center">
                  {/* Left Connector */}
                  <div
                    aria-hidden="true"
                    className={`h-[2px] flex-1 transition-colors ${
                      idx === 0
                        ? 'bg-transparent'
                        : prevCompleted
                        ? 'bg-emerald-500'
                        : 'bg-[#E2E8F0]'
                    }`}
                  />

                  {/* Milestone Node Button */}
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onSelectStep(step, idx)}
                    aria-current={isCurrent ? 'step' : undefined}
                    aria-label={`Milestone ${idx + 1}: ${step.title} (${
                      isDone ? 'completed' : isCurrent ? 'current' : 'upcoming'
                    })`}
                    title={`${idx + 1}. ${step.title}`}
                    className={`relative z-10 w-7 h-7 rounded-full flex items-center justify-center text-xs tabular-nums transition-all shrink-0 disabled:opacity-60 ${
                      isDone
                        ? 'bg-emerald-600 text-white border border-emerald-600 hover:bg-emerald-700'
                        : isCurrent
                        ? 'bg-[#2563EB] text-white border-2 border-[#2563EB] ring-4 ring-[#DBEAFE] font-bold shadow-xs'
                        : 'bg-white text-[#64748B] border-2 border-[#CBD5E1] hover:border-[#94A3B8] hover:text-[#334155] font-semibold'
                    }`}
                  >
                    {isDone ? (
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                    ) : (
                      <span>{idx + 1}</span>
                    )}
                  </button>

                  {/* Right Connector */}
                  <div
                    aria-hidden="true"
                    className={`h-[2px] flex-1 transition-colors ${
                      idx === totalSteps - 1
                        ? 'bg-transparent'
                        : nextConnectedCompleted
                        ? 'bg-emerald-500'
                        : 'bg-[#E2E8F0]'
                    }`}
                  />
                </div>

                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onSelectStep(step, idx)}
                  className={`mt-1 px-1 max-w-full text-[11px] leading-tight truncate text-center transition-colors disabled:opacity-60 ${
                    isCurrent
                      ? 'font-semibold text-[#1D4ED8]'
                      : isDone
                      ? 'font-medium text-emerald-700'
                      : 'font-normal text-[#64748B] hover:text-[#334155]'
                  }`}
                  title={step.title}
                >
                  {step.title}
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Active Milestone Spotlight */}
      <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] sm:text-xs">
        {isFinished ? (
          <p className="font-medium text-emerald-700 flex items-center gap-1.5 min-w-0 truncate">
            <Check className="w-3.5 h-3.5 shrink-0 stroke-[2.5]" />
            <span className="truncate">
              All {totalSteps} milestones completed — tap any step above to review.
            </span>
          </p>
        ) : (
          <p className="text-[#334155] min-w-0 truncate">
            <span className="font-semibold text-[#1D4ED8] tabular-nums">
              Current · {resolvedActiveIndex + 1}/{totalSteps}:
            </span>{' '}
            <span className="font-medium text-[#111827]">{activeStep?.title}</span>
            {activeStep?.summary ? (
              <span className="hidden sm:inline text-[#64748B]"> — {activeStep.summary}</span>
            ) : null}
          </p>
        )}
      </div>

      {/* Expandable Full Milestone Breakdown */}
      {isExpanded && (
        <div className="pt-2 border-t border-[#F1F5F9] max-h-60 overflow-y-auto space-y-1">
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
                className={`w-full text-left flex items-stretch gap-3 px-2.5 py-2 rounded-xl transition-colors disabled:opacity-60 ${
                  isCurrent ? 'bg-[#EFF6FF]' : 'hover:bg-[#F8FAFC]'
                }`}
              >
                {/* Vertical Timeline Column */}
                <div className="flex flex-col items-center shrink-0 pt-0.5">
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] tabular-nums shrink-0 ${
                      isDone
                        ? 'bg-emerald-600 text-white'
                        : isCurrent
                        ? 'bg-[#2563EB] text-white ring-2 ring-[#DBEAFE] font-bold'
                        : 'bg-white border border-[#CBD5E1] text-[#64748B] font-semibold'
                    }`}
                  >
                    {isDone ? <Check className="w-3 h-3 stroke-[2.5]" /> : idx + 1}
                  </span>
                  {!isLast && (
                    <span
                      aria-hidden="true"
                      className={`w-[2px] flex-1 mt-1 rounded-full ${
                        isDone ? 'bg-emerald-300' : 'bg-[#E2E8F0]'
                      }`}
                    />
                  )}
                </div>

                {/* Milestone Details */}
                <div className="min-w-0 flex-1 pb-0.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className={`text-xs sm:text-sm leading-snug ${
                        isCurrent
                          ? 'font-semibold text-[#1E3A8A]'
                          : isDone
                          ? 'font-medium text-[#334155]'
                          : 'font-medium text-[#475569]'
                      }`}
                    >
                      {idx + 1}. {step.title}
                    </span>
                    <span
                      className={`text-[11px] font-medium shrink-0 ${
                        isDone
                          ? 'text-emerald-700'
                          : isCurrent
                          ? 'text-[#2563EB]'
                          : 'text-[#94A3B8]'
                      }`}
                    >
                      {isDone ? 'Done' : isCurrent ? 'Current' : 'Upcoming'}
                    </span>
                  </div>
                  {step.summary && (
                    <p className="text-[11px] text-[#64748B] mt-0.5 leading-snug">
                      {step.summary}
                    </p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
