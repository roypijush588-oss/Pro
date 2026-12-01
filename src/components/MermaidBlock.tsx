import React, { useEffect, useId, useRef, useState } from 'react';
import mermaid from 'mermaid';

let mermaidInitialized = false;

function ensureMermaidInitialized() {
  if (mermaidInitialized) return;
  mermaid.initialize({
    startOnLoad: false,
    theme: 'base',
    securityLevel: 'strict',
    themeVariables: {
      background: '#FFFFFF',
      primaryColor: '#EFF6FF',
      primaryTextColor: '#1E293B',
      primaryBorderColor: '#93C5FD',
      lineColor: '#3B82F6',
      secondaryColor: '#F0FDF4',
      tertiaryColor: '#F8FAFC',
      fontSize: '14px',
    },
  });
  mermaidInitialized = true;
}

interface MermaidBlockProps {
  chart: string;
}

export function MermaidBlock({ chart }: MermaidBlockProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rawId = useId();
  const safeId = `mermaid-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const trimmed = chart.trim();
    if (!trimmed) return;

    const renderDiagram = async () => {
      try {
        ensureMermaidInitialized();
        const { svg } = await mermaid.render(safeId, trimmed);
        if (!cancelled && containerRef.current) {
          containerRef.current.innerHTML = svg;
          setRenderError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setRenderError(
            err instanceof Error ? err.message.split('\n')[0] : 'Could not render diagram.'
          );
        }
      }
    };

    void renderDiagram();
    return () => {
      cancelled = true;
    };
  }, [chart, safeId]);

  if (renderError) {
    return (
      <figure className="my-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-slate-700">
        <figcaption className="font-semibold text-amber-900 mb-1.5">
          Diagram Preview Unavailable
        </figcaption>
        <pre className="whitespace-pre-wrap font-mono text-[11px] bg-white/80 border border-amber-200/80 rounded-lg p-2.5 overflow-x-auto text-slate-800">
          {chart.trim()}
        </pre>
      </figure>
    );
  }

  return (
    <figure className="my-3 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3 overflow-x-auto">
      <div
        ref={containerRef}
        className="flex justify-center min-w-0 [&>svg]:max-w-full [&>svg]:h-auto"
        aria-label="Diagram"
      />
    </figure>
  );
}
