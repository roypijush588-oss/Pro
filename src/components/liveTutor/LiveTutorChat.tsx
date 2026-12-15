import React, { useEffect, useRef } from 'react';
import {
  AlertCircle,
  Brain,
  Check,
  Copy,
  Layers,
  Loader2,
  Mic,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  LearningMemoryItem,
  LiveTranscriptMessage,
  VisualRectifyProgressStage,
} from '../../types/liveTutor';
import { MathContent } from '../MathContent';
import { VisualExplanationCard } from './VisualExplanationCard';

interface LiveTutorChatProps {
  messages: LiveTranscriptMessage[];
  isSolvingText?: boolean;
  isTutorSpeaking?: boolean;
  visualProgressStage?: VisualRectifyProgressStage | null;
  visualExplanationsEnabled: boolean;
  persistentMemoryEnabled: boolean;
  pendingSuggestions: LearningMemoryItem[];
  isExtractingMemories?: boolean;
  hasUnextractedMemories?: boolean;
  visualLoadingId?: string | null;
  onVisualizeMessage: (message: LiveTranscriptMessage) => void;
  onRetryVisual?: (message: LiveTranscriptMessage) => void;
  onSelectFollowUp?: (question: string) => void;
  onExtractMemories: () => void;
  onApproveMemory: (id: string) => void;
  onDismissMemory: (id: string) => void;
}

export function LiveTutorChat({
  messages,
  isSolvingText = false,
  isTutorSpeaking = false,
  visualProgressStage = null,
  visualExplanationsEnabled,
  persistentMemoryEnabled,
  pendingSuggestions,
  isExtractingMemories = false,
  hasUnextractedMemories = true,
  visualLoadingId,
  onVisualizeMessage,
  onRetryVisual,
  onSelectFollowUp,
  onExtractMemories,
  onApproveMemory,
  onDismissMemory,
}: LiveTutorChatProps) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isSolvingText, visualProgressStage]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  if (messages.length === 0 && !isSolvingText) {
    return (
      <div className="rounded-2xl border border-dashed border-[#DCE3F0] dark:border-[#24324D] bg-[#FAFBFE] dark:bg-[#0D1425]/70 p-6 text-center space-y-2">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EDF2FF] dark:bg-[#1A2D55] text-[#315FE8] dark:text-[#60A5FA]">
          <Sparkles className="w-5 h-5" />
        </div>
        <h3 className="font-display text-sm sm:text-base font-bold text-[#172033] dark:text-white">
          Pro Live Vision Tutor
        </h3>
        <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-400 max-w-md mx-auto leading-relaxed">
          Start a real-time Gemini Live voice session, tap a quick suggestion above, or type a doubt below. Turn on Screen Awareness if you want Pro to see your current study page.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {messages.map((msg) => {
        if (msg.role === 'user') {
          return (
            <div key={msg.id} className="flex justify-end">
              <div className="max-w-[88%] sm:max-w-[78%] rounded-2xl rounded-br-md bg-[#192D5A] dark:bg-[#315FE8] text-white px-4 py-2.5 shadow-xs">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold text-blue-200 mb-1">
                  {msg.source === 'voice' && <Mic className="w-3 h-3" />}
                  <span>
                    {msg.source === 'voice'
                      ? 'Spoken'
                      : msg.source === 'quick_doubt'
                        ? 'Quick Doubt'
                        : 'You'}
                  </span>
                  {msg.isPartial && <span className="opacity-80">· listening...</span>}
                </div>
                <p className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap">
                  {msg.text}
                </p>
              </div>
            </div>
          );
        }

        return (
          <div key={msg.id} className="flex justify-start">
            <div className="w-full max-w-[96%] sm:max-w-[88%] rounded-2xl rounded-bl-md border border-[#E4E9F3] dark:border-[#24324D] bg-white dark:bg-[#131C31] px-4 py-3 shadow-xs space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#315FE8] dark:text-[#60A5FA]">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Pro Tutor</span>
                  {msg.isPartial && (
                    <span className="text-[#64748B] dark:text-slate-400 font-normal">
                      {isTutorSpeaking ? '· speaking...' : '· responding...'}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  {visualExplanationsEnabled && !msg.visualRectify && !msg.isPartial && msg.text && (
                    <button
                      type="button"
                      disabled={visualLoadingId === msg.id}
                      onClick={() => onVisualizeMessage(msg)}
                      className="min-h-[30px] px-2.5 rounded-lg border border-[#DCE3F0] dark:border-[#24324D] text-[11px] font-semibold text-[#315FE8] dark:text-[#60A5FA] hover:bg-[#EDF2FF] dark:hover:bg-[#1A2D55] inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      {visualLoadingId === msg.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Layers className="w-3 h-3" />
                      )}
                      <span>Visualize</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopy(msg.id, msg.text)}
                    aria-label="Copy explanation"
                    className="min-h-[30px] min-w-[30px] rounded-lg text-[#64748B] dark:text-slate-400 hover:bg-[#F5F7FB] dark:hover:bg-[#1A253D] inline-flex items-center justify-center"
                  >
                    {copiedId === msg.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {msg.text && (
                <div className="text-xs sm:text-sm text-[#172033] dark:text-slate-100 leading-relaxed">
                  <MathContent variant="prose">{msg.text}</MathContent>
                </div>
              )}

              {msg.visualRectify && (
                <VisualExplanationCard
                  result={msg.visualRectify}
                  snapshotPreviewUrl={msg.snapshotPreviewUrl}
                />
              )}

              {msg.visualError && !msg.visualRectify && (
                <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-800 dark:text-rose-200">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{msg.visualError.message}</span>
                  </div>
                  <button
                    type="button"
                    disabled={visualLoadingId === msg.id}
                    onClick={() =>
                      onRetryVisual ? onRetryVisual(msg) : onVisualizeMessage(msg)
                    }
                    className="min-h-[30px] px-2.5 rounded-lg bg-rose-700 text-white font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Retry</span>
                  </button>
                </div>
              )}

              {Array.isArray(msg.followUps) && msg.followUps.length > 0 && onSelectFollowUp && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {msg.followUps.map((q, idx) => (
                    <button
                      key={`${msg.id}-fu-${idx}`}
                      type="button"
                      onClick={() => onSelectFollowUp(q)}
                      className="min-h-[30px] px-2.5 py-1 rounded-lg border border-[#DCE3F0] dark:border-[#24324D] bg-[#F8FAFE] dark:bg-[#0D1425] hover:border-[#315FE8] text-[11px] font-semibold text-[#192D5A] dark:text-blue-200 transition-colors text-left"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })}

      {visualProgressStage && (
        <div className="flex justify-start animate-pro-visual-enter">
          <div className="rounded-2xl border border-[#C7D6FA] dark:border-[#2C457A] bg-[#F3F6FF] dark:bg-[#131E38] px-4 py-3 flex items-center gap-2.5 text-xs sm:text-sm font-medium text-[#192D5A] dark:text-blue-200">
            <Loader2 className="w-4 h-4 animate-spin text-[#315FE8] dark:text-[#60A5FA]" />
            <span>
              {visualProgressStage === 'generating_diagram'
                ? 'Generating diagram...'
                : 'Preparing your visual explanation...'}
            </span>
          </div>
        </div>
      )}

      {isSolvingText && (
        <div className="flex justify-start">
          <div className="rounded-2xl border border-[#E4E9F3] dark:border-[#24324D] bg-white dark:bg-[#131C31] px-4 py-3 flex items-center gap-2 text-xs sm:text-sm text-[#475569] dark:text-slate-300">
            <Loader2 className="w-4 h-4 animate-spin text-[#315FE8] dark:text-[#60A5FA]" />
            <span>Pro is analyzing your doubt...</span>
          </div>
        </div>
      )}

      {/* Pending Memory Approval Banner */}
      {persistentMemoryEnabled && pendingSuggestions.length > 0 && (
        <div className="rounded-2xl border border-[#B9CAFF] dark:border-[#2C457A] bg-[#EDF2FF]/70 dark:bg-[#14203B] p-3 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#192D5A] dark:text-blue-200">
            <Brain className="w-3.5 h-3.5 text-[#315FE8] dark:text-[#60A5FA]" />
            <span>Save learning memory from this session?</span>
          </div>
          {pendingSuggestions.slice(0, 2).map((s) => (
            <div
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white dark:bg-[#0D1425] border border-[#DCE3F0] dark:border-[#24324D] px-3 py-2 text-xs"
            >
              <span className="text-[#172033] dark:text-slate-100 flex-1 min-w-[180px]">
                <strong className="text-[#315FE8] dark:text-[#60A5FA]">{s.topic}: </strong>
                {s.fact}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onApproveMemory(s.id)}
                  className="min-h-[30px] px-2.5 rounded-lg bg-[#192D5A] dark:bg-[#315FE8] text-white text-[11px] font-semibold"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => onDismissMemory(s.id)}
                  aria-label="Dismiss memory suggestion"
                  className="min-h-[30px] min-w-[30px] rounded-lg border border-[#DCE3F0] dark:border-[#24324D] inline-flex items-center justify-center text-[#64748B]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Quick Extract Memory Action after substantial conversation */}
      {persistentMemoryEnabled &&
        messages.length >= 2 &&
        hasUnextractedMemories &&
        pendingSuggestions.length === 0 &&
        !isSolvingText && (
          <div className="flex justify-end">
            <button
              type="button"
              disabled={isExtractingMemories}
              onClick={onExtractMemories}
              className="min-h-[34px] px-3 rounded-xl border border-[#DCE3F0] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-xs font-semibold text-[#475569] dark:text-slate-300 hover:bg-[#F5F7FB] dark:hover:bg-[#1A253D] inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {isExtractingMemories ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#315FE8]" />
              ) : (
                <Brain className="w-3.5 h-3.5 text-[#315FE8] dark:text-[#60A5FA]" />
              )}
              <span>Remember Key Insight</span>
            </button>
          </div>
        )}

      <div ref={bottomRef} />
    </div>
  );
}
