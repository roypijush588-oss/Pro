import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildQuickDoubtContextFromRange,
  isSelectionTargetIgnored,
} from '../lib/selectionExtractor';
import type { QuickDoubtContext } from '../types/liveTutor';

export interface SelectionPopoverState {
  context: QuickDoubtContext;
  anchorRect: {
    top: number;
    bottom: number;
    left: number;
    right: number;
    width: number;
    height: number;
  };
}

interface UseTextSelectionOptions {
  enabled: boolean;
  pageRoute: string;
  pageTitle: string;
}

export function useTextSelection({
  enabled,
  pageRoute,
  pageTitle,
}: UseTextSelectionOptions) {
  const [selectionState, setSelectionState] = useState<SelectionPopoverState | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const lastLongPressAtRef = useRef<number>(0);

  const clearSelectionState = useCallback(() => {
    setSelectionState(null);
  }, []);

  const evaluateSelection = useCallback(() => {
    if (!enabled || typeof window === 'undefined') {
      setSelectionState(null);
      return;
    }

    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
      setSelectionState(null);
      return;
    }

    const range = selection.getRangeAt(0);
    if (
      isSelectionTargetIgnored(selection.anchorNode) ||
      isSelectionTargetIgnored(selection.focusNode) ||
      isSelectionTargetIgnored(range.commonAncestorContainer)
    ) {
      setSelectionState(null);
      return;
    }

    const rect = range.getBoundingClientRect();
    const clientRects = range.getClientRects();
    const primaryRect =
      rect.width > 0 || rect.height > 0
        ? rect
        : clientRects.length > 0
          ? clientRects[0]
          : null;

    if (!primaryRect || (primaryRect.width === 0 && primaryRect.height === 0)) {
      setSelectionState(null);
      return;
    }

    // Must be inside visible viewport
    if (primaryRect.bottom < 0 || primaryRect.top > window.innerHeight) {
      setSelectionState(null);
      return;
    }

    const context = buildQuickDoubtContextFromRange(range, {
      pageRoute,
      pageTitle,
    });
    if (!context) {
      setSelectionState(null);
      return;
    }

    setSelectionState({
      context,
      anchorRect: {
        top: primaryRect.top,
        bottom: primaryRect.bottom,
        left: primaryRect.left,
        right: primaryRect.right,
        width: primaryRect.width,
        height: primaryRect.height,
      },
    });
  }, [enabled, pageRoute, pageTitle]);

  useEffect(() => {
    if (!enabled) {
      setSelectionState(null);
      return;
    }

    const scheduleEvaluate = (delayMs = 150) => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        evaluateSelection();
      }, delayMs);
    };

    const handleSelectionChange = () => scheduleEvaluate(160);
    const handlePointerFinish = () => scheduleEvaluate(80);

    // Subtle long-press hint boost: helps mobile touch selection settle cleanly after handle drag
    let pressTimer: number | null = null;
    const handleTouchStart = (e: TouchEvent) => {
      const target = e.target as Node | null;
      if (isSelectionTargetIgnored(target)) return;
      pressTimer = window.setTimeout(() => {
        lastLongPressAtRef.current = Date.now();
        scheduleEvaluate(120);
      }, 420);
    };
    const cancelTouchTimer = () => {
      if (pressTimer !== null) {
        window.clearTimeout(pressTimer);
        pressTimer = null;
      }
    };

    const handleScroll = () => {
      if (selectionState) {
        scheduleEvaluate(90);
      }
    };

    document.addEventListener('selectionchange', handleSelectionChange);
    document.addEventListener('mouseup', handlePointerFinish);
    document.addEventListener('touchend', handlePointerFinish, { passive: true });
    document.addEventListener('touchstart', handleTouchStart, { passive: true });
    document.addEventListener('touchmove', cancelTouchTimer, { passive: true });
    document.addEventListener('touchcancel', cancelTouchTimer, { passive: true });
    window.addEventListener('scroll', handleScroll, true);

    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      cancelTouchTimer();
      document.removeEventListener('selectionchange', handleSelectionChange);
      document.removeEventListener('mouseup', handlePointerFinish);
      document.removeEventListener('touchend', handlePointerFinish);
      document.removeEventListener('touchstart', handleTouchStart);
      document.removeEventListener('touchmove', cancelTouchTimer);
      document.removeEventListener('touchcancel', cancelTouchTimer);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [enabled, evaluateSelection, selectionState]);

  // Clear selection popover when route changes
  useEffect(() => {
    setSelectionState(null);
  }, [pageRoute]);

  return {
    selectionState,
    clearSelectionState,
    lastLongPressAt: lastLongPressAtRef.current,
  };
}
