import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Eye,
  MessageSquarePlus,
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useLiveTutor } from '../../contexts/LiveTutorContext';
import { extractVisibleScreenTextSummary } from '../../services/screenContextService';
import { useStore } from '../../store/useStore';
import { GeminiOrb, type GeminiOrbVisualState } from './GeminiOrb';

const ORB_SIZE = 44;
const ORB_MARGIN_X = 16;
const ORB_MIN_Y = 68;
const ORB_BOTTOM_RESERVE = 78;
const DRAG_THRESHOLD_PX = 6;

function clampOrbPosition(x: number, y: number): { x: number; y: number } {
  if (typeof window === 'undefined') return { x, y };
  const maxX = Math.max(ORB_MARGIN_X, window.innerWidth - ORB_SIZE - ORB_MARGIN_X);
  const maxY = Math.max(ORB_MIN_Y, window.innerHeight - ORB_SIZE - ORB_BOTTOM_RESERVE);
  return {
    x: Math.min(Math.max(ORB_MARGIN_X, x), maxX),
    y: Math.min(Math.max(ORB_MIN_Y, y), maxY),
  };
}

function getDefaultOrbPosition(): { x: number; y: number } {
  if (typeof window === 'undefined') return { x: 330, y: 510 };
  return clampOrbPosition(window.innerWidth - ORB_SIZE - 16, window.innerHeight - 178);
}

function getActivityLabel(
  state: ReturnType<typeof useLiveTutor>['tutorActivityState'],
  isMicActive: boolean
): string {
  switch (state) {
    case 'connecting':
      return 'Connecting Live...';
    case 'reconnecting':
      return 'Reconnecting Live...';
    case 'understanding_context':
      return 'Understanding context...';
    case 'preparing_visual':
      return 'Preparing visual explanation...';
    case 'generating_diagram':
      return 'Generating diagram...';
    case 'visual_ready':
      return 'Visual explanation ready';
    case 'speaking':
      return 'Pro is speaking';
    case 'thinking':
      return 'Pro is thinking...';
    case 'muted':
      return isMicActive ? 'Mic muted' : 'Mic unavailable';
    case 'error':
      return 'Live disconnected';
    case 'listening':
      return 'Live · Listening';
    default:
      return 'Live Voice';
  }
}

function mapToOrbState(
  state: ReturnType<typeof useLiveTutor>['tutorActivityState']
): GeminiOrbVisualState {
  switch (state) {
    case 'connecting':
    case 'reconnecting':
      return 'connecting';
    case 'understanding_context':
      return 'understanding';
    case 'preparing_visual':
    case 'generating_diagram':
      return 'preparing_visual';
    case 'visual_ready':
      return 'visual_ready';
    case 'speaking':
      return 'speaking';
    case 'thinking':
      return 'thinking';
    case 'listening':
      return 'listening';
    case 'muted':
      return 'muted';
    case 'error':
      return 'error';
    default:
      return 'idle';
  }
}

export function LiveTutorDock() {
  const {
    activeRoute,
    activePageTitle,
    connectionState,
    tutorActivityState,
    isConnected,
    isConnecting,
    isMicActive,
    isMicMuted,
    isSpeakerMuted,
    micLevel,
    outputLevel,
    screenAwareness,
    toggleMicMute,
    toggleSpeakerMute,
    endLive,
    startLive,
    navigateToStudy,
  } = useLiveTutor();

  const openAskProMiniChat = useStore((s) => s.openAskProMiniChat);
  const miniChatState = useStore((s) => s.miniChatState);

  const [orbPos, setOrbPos] = useState<{ x: number; y: number }>(getDefaultOrbPosition);
  const [isDragging, setIsDragging] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const dragInfoRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    const handleResize = () => {
      setOrbPos((prev) => clampOrbPosition(prev.x, prev.y));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Close quick popover when switching pages or dismissing
  useEffect(() => {
    setIsMenuOpen(false);
  }, [activeRoute]);

  useEffect(() => {
    if (!isMenuOpen) return;
    const handleOutside = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [isMenuOpen]);

  const handleOpenPageTopicChat = useCallback(
    (autoExplain: boolean) => {
      const summary = extractVisibleScreenTextSummary();
      const topicHeading = summary.visibleHeading || activePageTitle;
      const snippet =
        autoExplain && summary.visibleTextSummary
          ? summary.visibleTextSummary.slice(0, 1200)
          : topicHeading;

      openAskProMiniChat({
        id: `qd-page-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        selectedText: snippet || activePageTitle,
        pageTitle: activePageTitle,
        pageRoute: activeRoute,
        sectionTitle: topicHeading,
        nearbyContext: summary.visibleTextSummary.slice(0, 750),
        createdAt: Date.now(),
        skipAutoExplain: !autoExplain,
      });
      setIsMenuOpen(false);
    },
    [activePageTitle, activeRoute, openAskProMiniChat]
  );

  // Inside Study Mode, the primary Voice-First Stage displays full controls directly.
  if (activeRoute === 'study') {
    return null;
  }

  const isVisible =
    isConnected ||
    isConnecting ||
    connectionState === 'error';

  if (!isVisible) {
    return null;
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragInfoRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: orbPos.x,
      startY: orbPos.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const info = dragInfoRef.current;
    if (!info || info.pointerId !== e.pointerId) return;
    const dx = e.clientX - info.startClientX;
    const dy = e.clientY - info.startClientY;
    if (!info.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
    if (!info.moved) {
      info.moved = true;
      setIsDragging(true);
      setIsMenuOpen(false);
    }
    setOrbPos(clampOrbPosition(info.startX + dx, info.startY + dy));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>, cancelled = false) => {
    const info = dragInfoRef.current;
    if (!info || info.pointerId !== e.pointerId) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    const wasMoved = info.moved;
    dragInfoRef.current = null;
    setIsDragging(false);

    if (!cancelled && !wasMoved) {
      setIsMenuOpen((prev) => !prev);
    }
  };

  const level = Math.max(micLevel, outputLevel);
  const label = getActivityLabel(tutorActivityState, isMicActive);
  const orbState = mapToOrbState(tutorActivityState);
  const openOnLeft = typeof window !== 'undefined' && orbPos.x > window.innerWidth / 2;
  const openBelow = typeof window !== 'undefined' && orbPos.y < 240;

  return (
    <div
      ref={containerRef}
      data-no-capture="true"
      data-no-selection="true"
      role="region"
      aria-label="Active Gemini Live Tutor controls"
      className={miniChatState !== 'closed' ? 'hidden print:hidden' : 'print:hidden'}
    >
      {/* Floating Circular Animated Gemini-Style Orb */}
      <div
        style={{
          position: 'fixed',
          left: 0,
          top: 0,
          transform: `translate3d(${Math.round(orbPos.x)}px, ${Math.round(orbPos.y)}px, 0)`,
          zIndex: 47,
        }}
        className="rounded-full select-none"
      >
        <button
          type="button"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => handlePointerUp(e, false)}
          onPointerCancel={(e) => handlePointerUp(e, true)}
          style={{ touchAction: 'none' }}
          aria-expanded={isMenuOpen}
          aria-label={`${label}. Tap for Live controls or ask about ${activePageTitle}`}
          title={`${label} · Tap for controls or New Chat`}
          className="w-11 h-11 rounded-full inline-flex items-center justify-center cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8] dark:focus-visible:ring-[#60A5FA]"
        >
          <GeminiOrb
            size="lg"
            state={orbState}
            audioLevel={level}
            isDragging={isDragging}
          />
        </button>

        {/* Compact Popover anchored cleanly beside the Orb */}
        {isMenuOpen && !isDragging && (
          <div
            className={`absolute ${openOnLeft ? 'right-0' : 'left-0'} ${
              openBelow ? 'top-[54px]' : 'bottom-[54px]'
            } w-[256px] rounded-[20px] border border-[#E7EBF3] dark:border-[#24324D] bg-white/95 dark:bg-[#131C31]/95 backdrop-blur-xl p-3 shadow-[0_18px_46px_rgba(15,28,64,0.22)] dark:shadow-[0_18px_46px_rgba(2,6,23,0.68)] space-y-2.5`}
          >
            {/* Status header */}
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#172033] dark:text-white truncate">
                  {label}
                </p>
                <p className="text-[11px] text-[#64748B] dark:text-slate-400 truncate">
                  {screenAwareness.isActivelySharing ? (
                    <span className="inline-flex items-center gap-1 text-[#315FE8] dark:text-[#60A5FA] font-medium">
                      <Eye className="w-3 h-3" />
                      Sharing {activePageTitle}
                    </span>
                  ) : (
                    activePageTitle
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsMenuOpen(false);
                  navigateToStudy();
                }}
                aria-label="Open full AI Study voice stage"
                title="Open AI Study"
                className="min-h-[32px] px-2 rounded-lg text-[11px] font-semibold text-[#315FE8] dark:text-[#60A5FA] hover:bg-[#EDF2FF] dark:hover:bg-[#1A2B50] inline-flex items-center gap-1 shrink-0"
              >
                <span>Study</span>
                <ArrowUpRight className="w-3 h-3" />
              </button>
            </div>

            {/* New Chat on this page (Ask Pro style) */}
            <div className="grid grid-cols-1 gap-1.5">
              <button
                type="button"
                onClick={() => handleOpenPageTopicChat(true)}
                className="w-full min-h-[40px] px-3 rounded-xl bg-[#EDF2FF] dark:bg-[#1A2D55] hover:bg-[#DFE8FF] dark:hover:bg-[#233B6E] text-[#192D5A] dark:text-blue-100 text-xs font-bold inline-flex items-center gap-2 transition-colors text-left"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#315FE8] dark:text-[#60A5FA] shrink-0" />
                <span className="truncate">Explain this page (New chat)</span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenPageTopicChat(false)}
                className="w-full min-h-[38px] px-3 rounded-xl border border-[#DCE3F0] dark:border-[#2C3E66] bg-white dark:bg-[#0D1425] hover:bg-[#F5F7FB] dark:hover:bg-[#182442] text-[#172033] dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-2 transition-colors text-left"
              >
                <MessageSquarePlus className="w-3.5 h-3.5 text-[#315FE8] dark:text-[#60A5FA] shrink-0" />
                <span className="truncate">Ask a new question</span>
              </button>
            </div>

            {/* Voice controls */}
            <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-[#E7EBF3] dark:border-[#24324D]">
              {connectionState === 'error' ? (
                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    void startLive();
                  }}
                  aria-label="Reconnect Live Tutor"
                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#315FE8] hover:bg-[#2448C7] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Reconnect</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={!isConnected || !isMicActive}
                    onClick={toggleMicMute}
                    aria-label={isMicMuted ? 'Unmute microphone' : 'Mute microphone'}
                    title={isMicMuted ? 'Unmute microphone' : 'Mute microphone'}
                    className={`flex-1 min-h-[40px] rounded-xl border inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors disabled:opacity-45 ${
                      isMicMuted || !isMicActive
                        ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                        : 'border-[#DCE3F0] dark:border-[#2C3E66] bg-white dark:bg-[#0D1425] text-[#172033] dark:text-slate-100'
                    }`}
                  >
                    {isMicMuted || !isMicActive ? (
                      <MicOff className="w-3.5 h-3.5" />
                    ) : (
                      <Mic className="w-3.5 h-3.5 text-[#315FE8] dark:text-[#60A5FA]" />
                    )}
                    <span>{isMicMuted ? 'Unmute' : 'Mic'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={!isConnected}
                    onClick={toggleSpeakerMute}
                    aria-label={isSpeakerMuted ? 'Unmute tutor speaker' : 'Mute tutor speaker'}
                    title={isSpeakerMuted ? 'Unmute speaker' : 'Mute speaker'}
                    className={`min-h-[40px] px-3 rounded-xl border inline-flex items-center justify-center transition-colors disabled:opacity-45 ${
                      isSpeakerMuted
                        ? 'border-[#DCE3F0] dark:border-[#2C3E66] bg-[#F4F6FB] dark:bg-[#0D1425] text-[#64748B]'
                        : 'border-[#DCE3F0] dark:border-[#2C3E66] bg-white dark:bg-[#0D1425] text-[#172033] dark:text-slate-100'
                    }`}
                  >
                    {isSpeakerMuted ? (
                      <VolumeX className="w-4 h-4" />
                    ) : (
                      <Volume2 className="w-4 h-4 text-[#315FE8] dark:text-[#60A5FA]" />
                    )}
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  setIsMenuOpen(false);
                  void endLive();
                }}
                aria-label="End Live Voice Session"
                title="End Session"
                className="min-h-[40px] px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center justify-center transition-colors"
              >
                <PhoneOff className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
