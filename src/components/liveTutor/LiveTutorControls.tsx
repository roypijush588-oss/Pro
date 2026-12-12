import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  Loader2,
  Mic,
  MicOff,
  Pause,
  PhoneOff,
  Play,
  Radio,
  RefreshCw,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { LiveConnectionState } from '../../types/liveTutor';

interface LiveTutorControlsProps {
  connectionState: LiveConnectionState;
  liveVoiceEnabled: boolean;
  isMicActive: boolean;
  isMicMuted: boolean;
  isSpeakerMuted: boolean;
  isTutorSpeaking: boolean;
  micLevel: number;
  micPermissionDenied: boolean;
  screenAwarenessEnabled: boolean;
  isActivelySharing: boolean;
  isScreenPaused: boolean;
  isCapturingScreen: boolean;
  isSolvingText: boolean;
  onStartLive: () => void;
  onEndLive: () => void;
  onToggleMicMute: () => void;
  onToggleSpeakerMute: () => void;
  onToggleScreenAwareness: () => void;
  onPauseScreen: () => void;
  onResumeScreen: () => void;
  onRefreshScreen: () => void;
  onSubmitText: (text: string) => void;
}

const MIC_BAR_THRESHOLDS = [0.06, 0.18, 0.34, 0.52, 0.72];

export function LiveTutorControls({
  connectionState,
  liveVoiceEnabled,
  isMicActive,
  isMicMuted,
  isSpeakerMuted,
  isTutorSpeaking,
  micLevel,
  micPermissionDenied,
  screenAwarenessEnabled,
  isActivelySharing,
  isScreenPaused,
  isCapturingScreen,
  isSolvingText,
  onStartLive,
  onEndLive,
  onToggleMicMute,
  onToggleSpeakerMute,
  onToggleScreenAwareness,
  onPauseScreen,
  onResumeScreen,
  onRefreshScreen,
  onSubmitText,
}: LiveTutorControlsProps) {
  const [draft, setDraft] = useState('');

  const isLiveConnected = connectionState === 'connected';
  const isConnecting =
    connectionState === 'connecting' || connectionState === 'reconnecting';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSubmitText(trimmed);
    setDraft('');
  };

  return (
    <div className="space-y-2.5 border-t border-[#E7EBF3] dark:border-[#1E2B45] bg-white/95 dark:bg-[#0D1425]/95 pt-3">
      {/* Screen Awareness Active Sharing Banner */}
      {isLiveConnected && screenAwarenessEnabled && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C7D6FA] dark:border-[#2C457A] bg-[#EDF2FF]/80 dark:bg-[#142240] px-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                isActivelySharing && !isScreenPaused
                  ? 'bg-emerald-500 animate-pulse'
                  : 'bg-amber-500'
              }`}
            />
            <span className="text-xs font-semibold text-[#192D5A] dark:text-blue-100 truncate">
              {isScreenPaused
                ? 'PRO Screen Sharing Paused'
                : isActivelySharing
                  ? 'Sharing Visible PRO Screen'
                  : 'Preparing PRO Screen Context...'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={isScreenPaused ? onResumeScreen : onPauseScreen}
              className="min-h-[32px] px-2.5 rounded-lg border border-[#C7D6FA] dark:border-[#2D4782] bg-white dark:bg-[#0D1425] text-[11px] font-semibold text-[#192D5A] dark:text-blue-200 inline-flex items-center gap-1"
            >
              {isScreenPaused ? (
                <>
                  <Play className="w-3 h-3" />
                  <span>Resume</span>
                </>
              ) : (
                <>
                  <Pause className="w-3 h-3" />
                  <span>Pause</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={isCapturingScreen || isScreenPaused}
              onClick={onRefreshScreen}
              aria-label="Refresh screen snapshot"
              className="min-h-[32px] px-2.5 rounded-lg border border-[#C7D6FA] dark:border-[#2D4782] bg-white dark:bg-[#0D1425] text-[11px] font-semibold text-[#192D5A] dark:text-blue-200 inline-flex items-center gap-1 disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${isCapturingScreen ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={onToggleScreenAwareness}
              className="min-h-[32px] px-2.5 rounded-lg bg-rose-600/10 text-rose-700 dark:text-rose-300 text-[11px] font-semibold"
            >
              Stop
            </button>
          </div>
        </div>
      )}

      {/* Voice + Screen Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {!isLiveConnected && !isConnecting ? (
            <button
              type="button"
              disabled={!liveVoiceEnabled}
              onClick={onStartLive}
              className="min-h-[44px] px-4 rounded-xl bg-[#192D5A] dark:bg-[#315FE8] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 hover:opacity-95 transition-opacity disabled:opacity-45"
            >
              <Radio className="w-4 h-4" />
              <span>{liveVoiceEnabled ? 'Start Live Voice' : 'Live Voice Disabled'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onEndLive}
              className="min-h-[44px] px-4 rounded-xl bg-rose-600 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 hover:bg-rose-700 transition-colors"
            >
              {isConnecting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <PhoneOff className="w-4 h-4" />
              )}
              <span>{isConnecting ? 'Connecting...' : 'End Live'}</span>
            </button>
          )}

          {isLiveConnected && (
            <>
              <button
                type="button"
                disabled={!isMicActive}
                onClick={onToggleMicMute}
                aria-label={isMicMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-45 ${
                  isMicMuted || !isMicActive
                    ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                    : 'border-[#DCE3F0] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[#172033] dark:text-slate-100'
                }`}
              >
                {isMicMuted || !isMicActive ? (
                  <MicOff className="w-4 h-4" />
                ) : (
                  <Mic className="w-4 h-4 text-[#315FE8] dark:text-[#60A5FA]" />
                )}
                <span>{isMicMuted ? 'Mic Muted' : isMicActive ? 'Mic On' : 'No Mic'}</span>
                {isMicActive && !isMicMuted && (
                  <span className="inline-flex items-end gap-0.5 h-3.5 ml-0.5" aria-hidden="true">
                    {MIC_BAR_THRESHOLDS.map((th, idx) => (
                      <span
                        key={th}
                        className={`w-1 rounded-full transition-colors ${
                          micLevel >= th
                            ? 'bg-[#315FE8] dark:bg-[#60A5FA]'
                            : 'bg-[#DCE3F0] dark:bg-[#24324D]'
                        } ${
                          idx === 0
                            ? 'h-1.5'
                            : idx === 1
                              ? 'h-2'
                              : idx === 2
                                ? 'h-3'
                                : idx === 3
                                  ? 'h-2.5'
                                  : 'h-3.5'
                        }`}
                      />
                    ))}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={onToggleSpeakerMute}
                aria-label={isSpeakerMuted ? 'Unmute tutor voice' : 'Mute tutor voice'}
                className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                  isSpeakerMuted
                    ? 'border-[#DCE3F0] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#0D1425] text-[#64748B]'
                    : isTutorSpeaking
                      ? 'border-[#315FE8] bg-[#EDF2FF] dark:bg-[#1A2D55] text-[#315FE8] dark:text-[#60A5FA]'
                      : 'border-[#DCE3F0] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[#172033] dark:text-slate-100'
                }`}
              >
                {isSpeakerMuted ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
                <span>{isSpeakerMuted ? 'Audio Muted' : isTutorSpeaking ? 'Speaking' : 'Audio On'}</span>
              </button>
            </>
          )}
        </div>

        {/* Screen Awareness Toggle */}
        <button
          type="button"
          role="switch"
          aria-checked={screenAwarenessEnabled}
          onClick={onToggleScreenAwareness}
          className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
            screenAwarenessEnabled
              ? 'border-[#315FE8] bg-[#EDF2FF] dark:bg-[#1A2D55] text-[#192D5A] dark:text-blue-200'
              : 'border-[#DCE3F0] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[#475569] dark:text-slate-300'
          }`}
        >
          {screenAwarenessEnabled ? (
            <Eye className="w-4 h-4 text-[#315FE8] dark:text-[#60A5FA]" />
          ) : (
            <EyeOff className="w-4 h-4 text-[#64748B]" />
          )}
          <span>Screen Awareness: {screenAwarenessEnabled ? 'ON' : 'OFF'}</span>
        </button>
      </div>

      {micPermissionDenied && (
        <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-1.5">
          Microphone access is blocked or unavailable. You can still type questions below and hear/read PRO&apos;s response.
        </p>
      )}

      {/* Text Input Composer (works in Live session AND Doubt Chat mode) */}
      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={
            isLiveConnected
              ? 'Type a follow-up or formula to send into Live Voice...'
              : 'Ask PRO a doubt in English or Bengali (বাংলা)...'
          }
          className="flex-1 min-h-[44px] rounded-xl border border-[#DCE3F0] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#131C31] px-3.5 text-xs sm:text-sm text-[#172033] dark:text-slate-100 placeholder:text-[#94A3B8] outline-none focus:border-[#315FE8]"
        />
        <button
          type="submit"
          disabled={!draft.trim() || isSolvingText}
          aria-label="Send question to PRO"
          className="min-h-[44px] min-w-[44px] px-4 rounded-xl bg-[#315FE8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-95 disabled:opacity-45"
        >
          {isSolvingText ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Send className="w-4 h-4" />
          )}
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>
    </div>
  );
}
