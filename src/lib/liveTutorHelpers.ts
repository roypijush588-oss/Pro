import type {
  LiveConnectionState,
  LiveTranscriptMessage,
  QuickDoubtAttachment,
  QuickDoubtAttachmentMeta,
  QuickDoubtContext,
  TutorLiveActivityState,
  VisualRectifyProgressStage,
} from '../types/liveTutor';

export const MAX_QUICK_DOUBT_ATTACHMENTS = 5;

export function normalizeQuickDoubtAttachments(
  context?: Pick<
    QuickDoubtContext,
    'id' | 'attachments' | 'relatedImageDataUrl' | 'relatedImageAlt'
  > | null,
  maxCount: number = MAX_QUICK_DOUBT_ATTACHMENTS
): QuickDoubtAttachment[] {
  if (!context) return [];
  const cap = Math.max(1, maxCount);
  const result: QuickDoubtAttachment[] = [];
  const seenUrls = new Set<string>();
  const seenIds = new Set<string>();

  const pushOne = (rawId: string | undefined, rawUrl: string | undefined, rawAlt: string | undefined, index: number) => {
    if (result.length >= cap) return;
    const dataUrl = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!dataUrl || seenUrls.has(dataUrl)) return;
    const baseId =
      typeof rawId === 'string' && rawId.trim()
        ? rawId.trim().slice(0, 80)
        : `${context.id || 'qd'}-img-${index + 1}`;
    let id = baseId;
    let suffix = 2;
    while (seenIds.has(id)) {
      id = `${baseId}-${suffix++}`;
    }
    const alt = typeof rawAlt === 'string' && rawAlt.trim() ? rawAlt.trim().slice(0, 220) : undefined;
    seenUrls.add(dataUrl);
    seenIds.add(id);
    result.push({ id, dataUrl, ...(alt ? { alt } : {}) });
  };

  if (Array.isArray(context.attachments) && context.attachments.length > 0) {
    context.attachments.forEach((att, idx) => {
      pushOne(att?.id, att?.dataUrl, att?.alt, idx);
    });
  }

  if (result.length === 0 && context.relatedImageDataUrl) {
    pushOne(`${context.id || 'qd'}-img-1`, context.relatedImageDataUrl, context.relatedImageAlt, 0);
  } else if (context.relatedImageDataUrl && !seenUrls.has(context.relatedImageDataUrl.trim())) {
    // Keep legacy primary image at front if attachments didn't already include it.
    const trimmedPrimary = context.relatedImageDataUrl.trim();
    if (trimmedPrimary) {
      const alt = context.relatedImageAlt?.trim().slice(0, 220) || undefined;
      const primaryId = `${context.id || 'qd'}-primary`;
      result.unshift({ id: primaryId, dataUrl: trimmedPrimary, ...(alt ? { alt } : {}) });
      if (result.length > cap) result.length = cap;
    }
  }

  return result;
}

export function extractAttachmentMeta(
  attachments: QuickDoubtAttachment[]
): QuickDoubtAttachmentMeta[] {
  return attachments.map((att) => ({
    id: att.id,
    ...(att.alt ? { alt: att.alt } : {}),
  }));
}

export function formatVisualProgressLabel(
  stage: VisualRectifyProgressStage | 'ready' | 'retry_required'
): string {
  switch (stage) {
    case 'preparing_visual':
      return 'Preparing visual explanation';
    case 'generating_diagram':
      return 'Generating diagram';
    case 'ready':
      return 'Visual explanation ready';
    case 'retry_required':
      return 'Retry required';
  }
}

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

function mergeDuplicateTranscriptMessage(
  existing: LiveTranscriptMessage,
  incoming: LiveTranscriptMessage
): LiveTranscriptMessage {
  // Prefer finalized message over partial when texts diverge.
  const keepIncomingText =
    (existing.isPartial && !incoming.isPartial) ||
    (Boolean(existing.isPartial) === Boolean(incoming.isPartial) &&
      incoming.text.length > existing.text.length);

  const visualRectify = incoming.visualRectify ?? existing.visualRectify;
  const visualError = visualRectify
    ? undefined
    : (incoming.visualError ?? existing.visualError);

  return {
    ...existing,
    ...incoming,
    id: existing.id,
    text: keepIncomingText ? incoming.text : existing.text,
    timestamp: Math.min(existing.timestamp, incoming.timestamp),
    isPartial: existing.isPartial && incoming.isPartial ? true : false,
    visualRectify,
    visualError,
    snapshotPreviewUrl: incoming.snapshotPreviewUrl ?? existing.snapshotPreviewUrl,
    snapshotPreviewUrls: incoming.snapshotPreviewUrls ?? existing.snapshotPreviewUrls,
    attachmentIds: incoming.attachmentIds ?? existing.attachmentIds,
    attachmentsMeta: incoming.attachmentsMeta ?? existing.attachmentsMeta,
    followUps:
      Array.isArray(incoming.followUps) && incoming.followUps.length > 0
        ? incoming.followUps
        : existing.followUps,
    miniChatSessionId: existing.miniChatSessionId ?? incoming.miniChatSessionId,
    source: existing.source,
    role: existing.role,
  };
}

export function buildUnifiedAskProTimeline(
  miniChatMessages: LiveTranscriptMessage[],
  liveTranscript: LiveTranscriptMessage[],
  sessionId?: string | null
): LiveTranscriptMessage[] {
  const byId = new Map<string, { msg: LiveTranscriptMessage; order: number }>();
  let orderCounter = 0;

  const upsert = (msg: LiveTranscriptMessage) => {
    const prev = byId.get(msg.id);
    if (!prev) {
      byId.set(msg.id, { msg, order: orderCounter++ });
      return;
    }
    byId.set(msg.id, {
      msg: mergeDuplicateTranscriptMessage(prev.msg, msg),
      order: prev.order,
    });
  };

  for (const msg of miniChatMessages) {
    if (sessionId && msg.miniChatSessionId && msg.miniChatSessionId !== sessionId) {
      continue;
    }
    upsert(msg);
  }

  if (sessionId) {
    for (const msg of liveTranscript) {
      if (msg.miniChatSessionId === sessionId) {
        upsert(msg);
      }
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => {
      if (a.msg.timestamp !== b.msg.timestamp) {
        return a.msg.timestamp - b.msg.timestamp;
      }
      if (a.order !== b.order) {
        return a.order - b.order;
      }
      return a.msg.id.localeCompare(b.msg.id);
    })
    .map((entry) => entry.msg);
}
