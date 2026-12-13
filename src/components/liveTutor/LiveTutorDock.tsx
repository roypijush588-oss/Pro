import React from 'react';
import {
  AudioLines,
  Eye,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useLiveTutor } from '../../contexts/LiveTutorContext';

function getActivityLabel(
  state: ReturnType<typeof useLiveTutor>['tutorActivityState'],
  isMicActive: boolean
): string {
  switch (state) {
    case 'connecting':
      return 'Connecting Live...';
    case 'reconnecting':
      return 'Reconnecting Live...';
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

export function LiveTutorDock() {
  const {
    activeRoute,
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

  const level = Math.max(micLevel, outputLevel);
  const label = getActivityLabel(tutorActivityState, isMicActive);

  return (
    <div
      data-no-capture="true"
      data-no-selection="true"
      role="region"
      aria-label="Active Gemini Live Tutor controls"
      className="fixed bottom-[72px] lg:bottom-5 left-1/2 -translate-x-1/2 z-[55] w-[calc(100%-1.5rem)] max-w-md print:hidden"
    >
      <div className="flex items-center gap-2 rounded-2xl border border-[#C7D6FA] dark:border-[#2C457A] bg-white/95 dark:bg-[#121D36]/95 backdrop-blur-md px-2.5 py-2 shadow-[0_12px_32px_rgba(25,45,90,0.18)]">
        {/* Tap status / orb to jump directly back to Study Mode Voice Stage */}
        <button
          type="button"
          onClick={navigateToStudy}
          className="flex-1 min-w-0 min-h-[44px] px-2 rounded-xl flex items-center gap-2.5 text-left hover:bg-[#EDF2FF]/60 dark:hover:bg-[#1A2B50] transition-colors"
        >
          <span className="relative flex h-9 w-9 items-center justify-center rounded-full bg-[#EDF2FF] dark:bg-[#1D325E] text-[#315FE8] dark:text-[#60A5FA] shrink-0">
            {isConnected && (
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-full bg-[#315FE8]/20 transition-transform duration-150"
                style={{ transform: `scale(${1 + level * 0.45})` }}
              />
            )}
            {isConnecting ? (
              <Loader2 className="w-4 h-4 animate-spin relative z-10" />
            ) : (
              <AudioLines className="w-4 h-4 relative z-10" />
            )}
          </span>

          <span className="min-w-0 flex-1">
            <span className="block text-xs font-bold text-[#172033] dark:text-white truncate">
              {label}
            </span>
            <span className="flex items-center gap-1.5 text-[10px] text-[#64748B] dark:text-slate-400 truncate">
              <span>Tap to open AI Study</span>
              {screenAwareness.isActivelySharing && (
                <span className="inline-flex items-center gap-0.5 font-semibold text-[#315FE8] dark:text-[#60A5FA]">
                  · <Eye className="w-2.5 h-2.5" /> Screen
                </span>
              )}
            </span>
          </span>
        </button>

        {/* Controls */}
        <div className="flex items-center gap-1 shrink-0">
          {connectionState === 'error' ? (
            <button
              type="button"
              onClick={() => void startLive()}
              aria-label="Reconnect Live Tutor"
              className="min-h-[44px] px-3 rounded-xl bg-[#315FE8] hover:bg-[#2448C7] text-white text-xs font-bold inline-flex items-center gap-1.5"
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
                className={`w-11 h-11 rounded-xl border inline-flex items-center justify-center transition-colors disabled:opacity-45 ${
                  isMicMuted || !isMicActive
                    ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                    : 'border-[#DCE3F0] dark:border-[#2C3E66] bg-white dark:bg-[#0D1425] text-[#172033] dark:text-slate-100'
                }`}
              >
                {isMicMuted || !isMicActive ? (
                  <MicOff className="w-4 h-4" />
                ) : (
                  <Mic className="w-4 h-4 text-[#315FE8] dark:text-[#60A5FA]" />
                )}
              </button>

              <button
                type="button"
                disabled={!isConnected}
                onClick={toggleSpeakerMute}
                aria-label={isSpeakerMuted ? 'Unmute tutor speaker' : 'Mute tutor speaker'}
                title={isSpeakerMuted ? 'Unmute speaker' : 'Mute speaker'}
                className={`w-11 h-11 rounded-xl border inline-flex items-center justify-center transition-colors disabled:opacity-45 ${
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
            onClick={() => void endLive()}
            aria-label="End Live Voice Session"
            title="End Session"
            className="w-11 h-11 rounded-xl bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center justify-center transition-colors"
          >
            <PhoneOff className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
