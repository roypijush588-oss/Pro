import type {
  LiveConnectionState,
  LiveTranscriptMessage,
  TutorLiveActivityState,
  VisualRectifyProgressStage,
} from '../types/liveTutor';

export function deriveTutorActivityState(params: {
  connectionState: LiveConnectionState;
  isTutorSpeaking: boolean;
  isThinking: boolean;
  isMicMuted: boolean;
  isMicActive: boolean;
  visualProgressStage: VisualRectifyProgressStage | null;
  isVisualReadyPulse: boolean;
  isUnderstandingContext: boolean;
}): TutorLiveActivityState {
  const {
    connectionState,
    isTutorSpeaking,
    isThinking,
    isMicMuted,
    isMicActive,
    visualProgressStage,
    isVisualReadyPulse,
    isUnderstandingContext,
  } = params;

  if (connectionState === 'error') return 'error';
  if (connectionState === 'reconnecting') return 'reconnecting';
  if (connectionState === 'connecting') return 'connecting';
  if (connectionState === 'closed') return 'closed';
  if (connectionState === 'idle') return 'idle';
  if (visualProgressStage === 'generating_diagram') return 'generating_diagram';
  if (visualProgressStage === 'preparing_visual') return 'preparing_visual';
  if (isUnderstandingContext) return 'understanding_context';
  if (isVisualReadyPulse && !isTutorSpeaking && !isThinking) return 'visual_ready';
  if (isTutorSpeaking) return 'speaking';
  if (isThinking) return 'thinking';
  if (isMicMuted || !isMicActive) return 'muted';
  return 'listening';
}

export function buildUnifiedAskProTimeline(
  miniChatMessages: LiveTranscriptMessage[],
  liveTranscript: LiveTranscriptMessage[],
  sessionId?: string | null
): LiveTranscriptMessage[] {
  const seen = new Set<string>();
  const combined: LiveTranscriptMessage[] = [];

  for (const msg of miniChatMessages) {
    if (!seen.has(msg.id)) {
      seen.add(msg.id);
      combined.push(msg);
    }
  }

  if (sessionId) {
    for (const msg of liveTranscript) {
      if (msg.miniChatSessionId === sessionId && !seen.has(msg.id)) {
        seen.add(msg.id);
        combined.push(msg);
      }
    }
  }

  return combined.sort((a, b) => a.timestamp - b.timestamp);
}
