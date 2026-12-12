import { useCallback, useEffect, useRef, useState } from 'react';
import { captureProAppViewport } from '../services/screenContextService';
import type { ScreenSnapshotPayload } from '../types/liveTutor';

interface UseScreenAwarenessOptions {
  enabled: boolean;
  consentGranted: boolean;
  sessionActive: boolean;
  pageRoute: string;
  pageTitle: string;
  intervalMs?: number;
  onFrameCaptured?: (snapshot: ScreenSnapshotPayload) => void;
}

export function useScreenAwareness({
  enabled,
  consentGranted,
  sessionActive,
  pageRoute,
  pageTitle,
  intervalMs = 3000,
  onFrameCaptured,
}: UseScreenAwarenessOptions) {
  const [isPaused, setIsPaused] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [lastSnapshot, setLastSnapshot] = useState<ScreenSnapshotPayload | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);

  const lastHashRef = useRef<string>('');
  const inFlightRef = useRef(false);
  const onFrameRef = useRef(onFrameCaptured);
  onFrameRef.current = onFrameCaptured;

  const isActivelySharing = Boolean(enabled && consentGranted && sessionActive && !isPaused);

  const captureOnce = useCallback(
    async (forceEmit = false): Promise<ScreenSnapshotPayload | null> => {
      if (!enabled || !consentGranted) return null;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return null;
      if (inFlightRef.current) return null;

      inFlightRef.current = true;
      setIsCapturing(true);
      setCaptureError(null);
      try {
        const snapshot = await captureProAppViewport({ pageRoute, pageTitle });
        if (!snapshot) return null;

        setLastSnapshot(snapshot);
        if (forceEmit || snapshot.frameHash !== lastHashRef.current) {
          lastHashRef.current = snapshot.frameHash;
          onFrameRef.current?.(snapshot);
        }
        return snapshot;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Could not capture PRO study view.';
        setCaptureError(msg);
        return null;
      } finally {
        inFlightRef.current = false;
        setIsCapturing(false);
      }
    },
    [enabled, consentGranted, pageRoute, pageTitle]
  );

  // Stop & clear ephemeral frame state immediately when disabled or session stops
  useEffect(() => {
    if (!enabled || !consentGranted || !sessionActive) {
      lastHashRef.current = '';
      if (!enabled || !consentGranted) {
        setLastSnapshot(null);
      }
      setIsPaused(false);
      setCaptureError(null);
    }
  }, [enabled, consentGranted, sessionActive]);

  // Event-driven capture on route change + conservative interval while Live session active
  useEffect(() => {
    if (!isActivelySharing) return;

    const initialTimer = window.setTimeout(() => {
      void captureOnce(true);
    }, 350);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void captureOnce(false);
      }
    }, Math.max(1500, intervalMs));

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void captureOnce(false);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isActivelySharing, intervalMs, captureOnce]);

  return {
    isActivelySharing,
    isPaused,
    isCapturing,
    lastSnapshot,
    captureError,
    pauseSharing: () => setIsPaused(true),
    resumeSharing: () => {
      setIsPaused(false);
      void captureOnce(true);
    },
    refreshSnapshot: () => captureOnce(true),
  };
}
