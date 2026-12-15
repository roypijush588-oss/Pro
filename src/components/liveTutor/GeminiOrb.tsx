import React from 'react';
import { AlertCircle, Loader2, MicOff } from 'lucide-react';
import { cn } from '../../lib/utils';

export type GeminiOrbVisualState =
  | 'idle'
  | 'listening'
  | 'speaking'
  | 'thinking'
  | 'connecting'
  | 'muted'
  | 'error';

interface GeminiOrbProps {
  state?: GeminiOrbVisualState;
  audioLevel?: number;
  size?: 'md' | 'lg';
  isDragging?: boolean;
  className?: string;
}

export function GeminiOrb({
  state = 'idle',
  audioLevel = 0,
  size = 'md',
  isDragging = false,
  className,
}: GeminiOrbProps) {
  const clampedLevel = Math.max(0, Math.min(1, audioLevel));
  const isError = state === 'error';
  const isMuted = state === 'muted';
  const isConnecting = state === 'connecting';
  const isLiveAudio = state === 'speaking' || state === 'listening' || state === 'thinking';

  const dimensions = size === 'lg' ? 'w-11 h-11' : 'w-10 h-10';
  const haloScale =
    state === 'speaking'
      ? 1.08 + clampedLevel * 0.28
      : state === 'listening'
        ? 1.02 + clampedLevel * 0.18
        : 1;

  return (
    <span
      className={cn(
        'relative inline-flex items-center justify-center rounded-full select-none transition-transform duration-150',
        dimensions,
        isDragging && 'scale-105',
        className
      )}
    >
      {/* Subtle outer ambient aura only during active voice / status states */}
      {(isLiveAudio || isConnecting || isError || isMuted) && (
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute -inset-1 rounded-full blur-[5px] transition-transform duration-150',
            !isError && 'animate-gemini-breathe',
            isError
              ? 'bg-rose-500/30'
              : isMuted
                ? 'bg-amber-400/25'
                : 'bg-[#315FE8]/28 dark:bg-[#60A5FA]/30'
          )}
          style={{ transform: `scale(${haloScale})` }}
        />
      )}

      {/* Smooth satin circular sphere — no cartoon rings, no logo overlay */}
      <span
        className={cn(
          'relative w-full h-full rounded-full overflow-hidden flex items-center justify-center border transition-transform duration-150',
          isLiveAudio && 'scale-[1.03]',
          isError
            ? 'bg-[radial-gradient(125%_125%_at_28%_22%,#fff1f2_0%,#fecdd3_48%,#e11d48_100%)] dark:bg-[radial-gradient(125%_125%_at_28%_22%,#fda4af_0%,#be123c_62%,#4c0519_100%)] border-rose-300 dark:border-rose-500/50 shadow-[0_6px_16px_rgba(225,29,72,0.24)]'
            : isMuted
              ? 'bg-[radial-gradient(125%_125%_at_28%_22%,#fffbeb_0%,#fde68a_48%,#d97706_100%)] dark:bg-[radial-gradient(125%_125%_at_28%_22%,#fcd34d_0%,#b45309_62%,#451a03_100%)] border-amber-300 dark:border-amber-500/50 shadow-[0_6px_16px_rgba(217,119,6,0.22)]'
              : 'bg-[radial-gradient(125%_125%_at_28%_22%,#ffffff_0%,#eaf1ff_46%,#abc7ff_78%,#4a7df2_100%)] dark:bg-[radial-gradient(125%_125%_at_28%_22%,#93c5fd_0%,#4b7ef0_44%,#2448a8_78%,#162859_100%)] border-[#C9D7F0] dark:border-[#60A5FA]/40 shadow-[0_6px_18px_rgba(25,45,90,0.16),0_1px_3px_rgba(25,45,90,0.08)] dark:shadow-[0_8px_22px_rgba(2,6,23,0.65)]'
        )}
      >
        {/* Soft internal drifting luminance for calm organic motion */}
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute -inset-1 rounded-full animate-gemini-spin',
            isError
              ? 'opacity-25 bg-[conic-gradient(from_0deg,transparent_0deg,rgba(255,255,255,0.35)_90deg,transparent_210deg)]'
              : isMuted
                ? 'opacity-25 bg-[conic-gradient(from_0deg,transparent_0deg,rgba(255,255,255,0.35)_90deg,transparent_210deg)]'
                : 'opacity-45 dark:opacity-35 bg-[conic-gradient(from_20deg,transparent_0deg,rgba(255,255,255,0.45)_85deg,transparent_180deg,rgba(49,95,232,0.18)_275deg,transparent_360deg)]'
          )}
        />

        {/* Dual-coded status icons only when connecting, muted, or disconnected */}
        {isConnecting && (
          <Loader2 className="relative z-10 w-4 h-4 text-[#1E40AF] dark:text-white animate-spin" />
        )}
        {!isConnecting && isError && (
          <AlertCircle className="relative z-10 w-4 h-4 text-rose-800 dark:text-rose-100" />
        )}
        {!isConnecting && !isError && isMuted && (
          <MicOff className="relative z-10 w-4 h-4 text-amber-900 dark:text-amber-100" />
        )}
      </span>
    </span>
  );
}
