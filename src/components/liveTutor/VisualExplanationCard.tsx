import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Columns2,
  Eye,
  GitBranch,
  Layers,
  Sparkles,
} from 'lucide-react';
import type { VisualRectifyResult } from '../../types/liveTutor';
import { MathContent } from '../MathContent';
import { MermaidBlock } from '../MermaidBlock';

interface VisualExplanationCardProps {
  result: VisualRectifyResult;
  snapshotPreviewUrl?: string;
}

type RectifyViewMode = 'explained' | 'original' | 'compare';

const SVG_COLOR_MAP: Record<
  'blue' | 'amber' | 'emerald' | 'rose',
  { stroke: string; fill: string; badgeBg: string; text: string }
> = {
  blue: {
    stroke: '#315FE8',
    fill: 'rgba(49, 95, 232, 0.14)',
    badgeBg: '#192D5A',
    text: '#FFFFFF',
  },
  amber: {
    stroke: '#D97706',
    fill: 'rgba(217, 119, 6, 0.14)',
    badgeBg: '#92400E',
    text: '#FFFFFF',
  },
  emerald: {
    stroke: '#059669',
    fill: 'rgba(5, 150, 105, 0.14)',
    badgeBg: '#065F46',
    text: '#FFFFFF',
  },
  rose: {
    stroke: '#E11D48',
    fill: 'rgba(225, 29, 72, 0.14)',
    badgeBg: '#9F1239',
    text: '#FFFFFF',
  },
};

function clampCoord(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(1000, Math.round(val * 1000)));
}

export function VisualExplanationCard({
  result,
  snapshotPreviewUrl,
}: VisualExplanationCardProps) {
  const hasSnapshot = Boolean(
    snapshotPreviewUrl && /^data:image\/(jpeg|png|webp);base64,/i.test(snapshotPreviewUrl)
  );
  const hasComparison = Boolean(result.comparison);
  const hasAnnotations =
    result.highlights.length > 0 || result.arrows.length > 0 || result.labels.length > 0;

  const [viewMode, setViewMode] = useState<RectifyViewMode>('explained');
  const [imageLoadFailed, setImageLoadFailed] = useState(false);

  React.useEffect(() => {
    setImageLoadFailed(false);
  }, [snapshotPreviewUrl]);

  const effectiveHasSnapshot = hasSnapshot && !imageLoadFailed;

  const tabs = useMemo(() => {
    const available: Array<{ id: RectifyViewMode; label: string; icon: React.ReactNode }> = [
      { id: 'explained', label: 'Explained', icon: <Sparkles className="w-3.5 h-3.5" /> },
    ];
    if (effectiveHasSnapshot || hasComparison) {
      available.push({
        id: 'compare',
        label: 'Compare',
        icon: <Columns2 className="w-3.5 h-3.5" />,
      });
    }
    if (effectiveHasSnapshot) {
      available.push({
        id: 'original',
        label: 'Original',
        icon: <Eye className="w-3.5 h-3.5" />,
      });
    }
    return available;
  }, [hasComparison, effectiveHasSnapshot]);

  const renderAnnotatedImage = (showOverlays: boolean) => {
    if (!effectiveHasSnapshot || !snapshotPreviewUrl) return null;
    return (
      <div className="space-y-2.5">
        <div className="relative w-full overflow-hidden rounded-xl border border-[#DCE3F0] dark:border-[#24324D] bg-[#0B1221]">
          <img
            src={snapshotPreviewUrl}
            alt={result.title}
            onError={() => setImageLoadFailed(true)}
            className="block w-full h-auto max-h-[340px] object-contain mx-auto select-none"
          />
          {showOverlays && hasAnnotations && (
            <svg
              viewBox="0 0 1000 1000"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 w-full h-full"
              aria-hidden="true"
            >
              <defs>
                {(['blue', 'amber', 'emerald', 'rose'] as const).map((colorKey) => (
                  <marker
                    key={colorKey}
                    id={`pro-arrow-${colorKey}`}
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill={SVG_COLOR_MAP[colorKey].stroke} />
                  </marker>
                ))}
              </defs>

              {result.highlights.map((h, idx) => {
                const palette = SVG_COLOR_MAP[h.color || 'blue'];
                const x = clampCoord(h.x);
                const y = clampCoord(h.y);
                const w = Math.max(30, clampCoord(h.w));
                const hPx = Math.max(30, clampCoord(h.h));
                return (
                  <g key={`hl-${idx}`}>
                    <rect
                      x={x}
                      y={y}
                      width={w}
                      height={hPx}
                      rx={14}
                      fill={palette.fill}
                      stroke={palette.stroke}
                      strokeWidth={4}
                    />
                    <rect
                      x={x}
                      y={Math.max(4, y - 30)}
                      width={34}
                      height={28}
                      rx={8}
                      fill={palette.badgeBg}
                    />
                    <text
                      x={x + 17}
                      y={Math.max(23, y - 11)}
                      textAnchor="middle"
                      fontSize="18"
                      fontWeight="700"
                      fill={palette.text}
                    >
                      {idx + 1}
                    </text>
                  </g>
                );
              })}

              {result.arrows.map((arrow, idx) => {
                const colorKey = arrow.color || 'amber';
                const palette = SVG_COLOR_MAP[colorKey];
                return (
                  <line
                    key={`arr-${idx}`}
                    x1={clampCoord(arrow.fromX)}
                    y1={clampCoord(arrow.fromY)}
                    x2={clampCoord(arrow.toX)}
                    y2={clampCoord(arrow.toY)}
                    stroke={palette.stroke}
                    strokeWidth={5}
                    strokeLinecap="round"
                    markerEnd={`url(#pro-arrow-${colorKey})`}
                  />
                );
              })}

              {result.labels.map((lbl, idx) => {
                const x = Math.min(820, Math.max(20, clampCoord(lbl.x)));
                const y = Math.min(950, Math.max(40, clampCoord(lbl.y)));
                const bg =
                  lbl.tone === 'correction'
                    ? '#9F1239'
                    : lbl.tone === 'highlight'
                      ? '#192D5A'
                      : '#0F172A';
                const approxWidth = Math.min(340, Math.max(90, lbl.text.length * 10 + 24));
                return (
                  <g key={`lbl-${idx}`}>
                    <rect
                      x={x}
                      y={y - 26}
                      width={approxWidth}
                      height={34}
                      rx={10}
                      fill={bg}
                      fillOpacity={0.92}
                    />
                    <text x={x + 12} y={y - 4} fontSize="18" fontWeight="600" fill="#FFFFFF">
                      {lbl.text.slice(0, 32)}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
        </div>

        {showOverlays && (result.highlights.length > 0 || result.arrows.length > 0) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {result.highlights.map((h, idx) => (
              <div
                key={`legend-${idx}`}
                className="flex items-start gap-2 rounded-lg border border-[#E4E9F3] dark:border-[#24324D] bg-white dark:bg-[#0D1425] px-2.5 py-1.5 text-xs"
              >
                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#192D5A] text-white text-[11px] font-semibold tabular-nums">
                  {idx + 1}
                </span>
                <span className="text-[#172033] dark:text-slate-200 leading-snug">{h.label}</span>
              </div>
            ))}
            {result.arrows
              .filter((a) => a.label)
              .map((a, idx) => (
                <div
                  key={`arr-legend-${idx}`}
                  className="flex items-start gap-2 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 px-2.5 py-1.5 text-xs"
                >
                  <span className="font-semibold text-amber-800 dark:text-amber-300 shrink-0">
                    Pointer:
                  </span>
                  <span className="text-[#172033] dark:text-slate-200 leading-snug">{a.label}</span>
                </div>
              ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <section
      className="animate-pro-visual-enter my-3 rounded-2xl border border-[#DCE3F0] dark:border-[#24324D] bg-[#F8FAFE] dark:bg-[#0F172A] overflow-hidden shadow-xs"
      aria-label={`Pro Visual Rectify: ${result.title}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-[#E6ECF7] dark:border-[#24324D] bg-[#EDF2FF]/70 dark:bg-[#131C31]">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#315FE8] text-white">
            <Layers className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#315FE8] dark:text-[#60A5FA]">
              Pro Visual Rectify
            </div>
            <h4 className="text-sm font-semibold text-[#172033] dark:text-slate-100 truncate">
              {result.title}
            </h4>
          </div>
        </div>

        {tabs.length > 1 && (
          <div
            className="inline-flex rounded-xl border border-[#DCE3F0] dark:border-[#24324D] bg-white dark:bg-[#0D1425] p-0.5"
            role="tablist"
            aria-label="Visual explanation view mode"
          >
            {tabs.map((tab) => {
              const active = viewMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setViewMode(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors min-h-[32px] ${
                    active
                      ? 'bg-[#192D5A] text-white dark:bg-[#315FE8]'
                      : 'text-[#475569] dark:text-slate-300 hover:bg-[#F5F7FB] dark:hover:bg-[#19243C]'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="p-3.5 space-y-3.5">
        {result.summary && (
          <p className="text-xs sm:text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
            {result.summary}
          </p>
        )}

        {viewMode === 'original' && renderAnnotatedImage(false)}

        {viewMode === 'compare' && (
          <div className="space-y-3">
            {effectiveHasSnapshot && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-[#475569] dark:text-slate-400">
                    Original View
                  </div>
                  {renderAnnotatedImage(false)}
                </div>
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-[#315FE8] dark:text-[#60A5FA]">
                    Explained Highlights
                  </div>
                  {renderAnnotatedImage(true)}
                </div>
              </div>
            )}

            {result.comparison && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/20 p-3">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-800 dark:text-rose-300 mb-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{result.comparison.incorrectTitle || 'Common Mistake / Original'}</span>
                    </div>
                    <div className="text-xs sm:text-sm text-[#172033] dark:text-slate-200">
                      <MathContent variant="inline">{result.comparison.incorrectText}</MathContent>
                    </div>
                  </div>
                  <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/20 p-3">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 mb-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{result.comparison.correctTitle || 'Corrected / Explained Form'}</span>
                    </div>
                    <div className="text-xs sm:text-sm text-[#172033] dark:text-slate-200">
                      <MathContent variant="inline">{result.comparison.correctText}</MathContent>
                    </div>
                  </div>
                </div>
                <div className="rounded-xl border border-[#DCE3F0] dark:border-[#24324D] bg-white dark:bg-[#0D1425] px-3 py-2 text-xs text-[#334155] dark:text-slate-300">
                  <span className="font-semibold text-[#172033] dark:text-slate-100">
                    Key Takeaway:{' '}
                  </span>
                  <MathContent variant="inline">{result.comparison.keyTakeaway}</MathContent>
                </div>
              </div>
            )}
          </div>
        )}

        {viewMode === 'explained' && (
          <div className="space-y-3.5">
            {renderAnnotatedImage(true)}

            {result.mathSteps.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#475569] dark:text-slate-400">
                  Step-by-Step Rectification
                </div>
                <ol className="space-y-2">
                  {result.mathSteps.map((step, idx) => (
                    <li
                      key={`step-${idx}`}
                      className={`rounded-xl border p-3 transition-colors ${
                        step.isCorrection
                          ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/20'
                          : 'border-[#E4E9F3] dark:border-[#24324D] bg-white dark:bg-[#0D1425]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex h-5 min-w-5 px-1.5 items-center justify-center rounded-md bg-[#192D5A] text-white text-[11px] font-semibold tabular-nums">
                            {step.stepNumber || idx + 1}
                          </span>
                          <span className="text-xs font-semibold text-[#172033] dark:text-slate-100">
                            {step.label}
                          </span>
                        </div>
                        {step.isCorrection && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 dark:bg-emerald-900/50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Corrected Step</span>
                          </span>
                        )}
                      </div>
                      {step.expression && (
                        <div className="text-sm text-[#172033] dark:text-slate-100 overflow-x-auto py-0.5">
                          <MathContent variant="inline">{step.expression}</MathContent>
                        </div>
                      )}
                      {step.note && (
                        <p className="mt-1 text-xs text-[#475569] dark:text-slate-400 leading-relaxed">
                          <MathContent variant="inline">{step.note}</MathContent>
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {result.comparison && (
              <div className="rounded-xl border border-[#DCE3F0] dark:border-[#24324D] bg-white dark:bg-[#0D1425] p-3 space-y-1.5">
                <div className="text-xs font-semibold text-[#172033] dark:text-slate-100">
                  Correction Summary
                </div>
                <div className="text-xs text-rose-700 dark:text-rose-300">
                  <span className="font-semibold">Watch out: </span>
                  <MathContent variant="inline">{result.comparison.incorrectText}</MathContent>
                </div>
                <div className="text-xs text-emerald-700 dark:text-emerald-300">
                  <span className="font-semibold">Correct form: </span>
                  <MathContent variant="inline">{result.comparison.correctText}</MathContent>
                </div>
              </div>
            )}

            {result.diagramMermaid && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#475569] dark:text-slate-400">
                  <GitBranch className="w-3.5 h-3.5 text-[#315FE8] dark:text-[#60A5FA]" />
                  <span>Concept Diagram</span>
                </div>
                <MermaidBlock chart={result.diagramMermaid} />
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
