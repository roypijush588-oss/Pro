import React from 'react';
import { Sparkles } from 'lucide-react';
import { useTextSelection } from '../../hooks/useTextSelection';
import type { QuickDoubtContext } from '../../types/liveTutor';

interface AskProSelectionProps {
  enabled: boolean;
  pageRoute: string;
  pageTitle: string;
  onAskPro: (context: QuickDoubtContext) => void;
}

export function AskProSelection({
  enabled,
  pageRoute,
  pageTitle,
  onAskPro,
}: AskProSelectionProps) {
  const { selectionState, clearSelectionState } = useTextSelection({
    enabled,
    pageRoute,
    pageTitle,
  });

  if (!enabled || !selectionState) return null;

  const { anchorRect, context } = selectionState;
  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 390;
  const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 844;

  const buttonWidth = 122;
  const buttonHeight = 40;
  const centerX = anchorRect.left + anchorRect.width / 2;
  const clampedLeft = Math.max(
    12,
    Math.min(centerX - buttonWidth / 2, viewportWidth - buttonWidth - 12)
  );

  // Place below selection by default if near top bar (avoiding overlap with native mobile selection toolbar above)
  const preferBelow = anchorRect.top < 110 || anchorRect.bottom + 54 < viewportHeight - 84;
  const topPosition = preferBelow
    ? Math.min(anchorRect.bottom + 10, viewportHeight - buttonHeight - 84)
    : Math.max(64, anchorRect.top - buttonHeight - 10);

  const handleActivate = (e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const captured = context;
    try {
      window.getSelection()?.removeAllRanges();
    } catch {
      // ignore selection clearing restrictions
    }
    clearSelectionState();
    onAskPro(captured);
  };

  return (
    <div
      data-no-capture
      data-no-selection
      style={{
        position: 'fixed',
        top: `${Math.round(topPosition)}px`,
        left: `${Math.round(clampedLeft)}px`,
        zIndex: 65,
      }}
      className="print:hidden animate-in fade-in zoom-in-95 duration-150"
    >
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleActivate}
        aria-label="Ask Pro about selected text"
        aria-haspopup="dialog"
        className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-1.5 rounded-full bg-[#192D5A] dark:bg-[#315FE8] text-white border border-white/15 shadow-[0_10px_28px_rgba(17,27,50,0.34)] hover:bg-[#315FE8] dark:hover:bg-[#2448C7] text-xs font-bold tracking-tight whitespace-nowrap transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]"
      >
        <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#93C5FD]" />
        <span>Ask Pro</span>
      </button>
    </div>
  );
}
