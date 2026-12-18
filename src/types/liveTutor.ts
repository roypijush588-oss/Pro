export type LearningMemoryType =
  | 'weakness'
  | 'strength'
  | 'preference'
  | 'progress'
  | 'doubt';

export type LearningMemoryCategory =
  | 'learning_preference'
  | 'learning_progress'
  | 'doubt_memory';

export interface LearningMemoryItem {
  id: string;
  type: LearningMemoryType;
  category: LearningMemoryCategory;
  subject: string;
  topic: string;
  fact: string;
  sourceSessionId?: string;
  createdAt: string;
  lastUsedAt: string;
  userApproved: boolean;
}

export interface LiveTutorSettings {
  quickDoubt: boolean;
  liveVoice: boolean;
  screenAwareness: boolean;
  persistentMemory: boolean;
  visualExplanations: boolean;
  screenConsentGranted: boolean;
}

export interface QuickDoubtAttachmentMeta {
  id: string;
  alt?: string;
}

export interface QuickDoubtAttachment {
  id: string;
  dataUrl: string;
  alt?: string;
}

export interface QuickDoubtContext {
  id: string;
  selectedText: string;
  pageTitle: string;
  pageRoute: string;
  sectionTitle: string;
  nearbyContext: string;
  relatedImageDataUrl?: string;
  relatedImageAlt?: string;
  attachments?: QuickDoubtAttachment[];
  subjectHint?: string;
  createdAt: number;
  skipAutoExplain?: boolean;
}

export type QuickDoubtActionKind =
  | 'explain_simply'
  | 'step_by_step'
  | 'give_example'
  | 'with_diagram'
  | 'follow_up'
  | 'check_understanding';

export interface VisualHighlightRect {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  w: number; // normalized 0..1
  h: number; // normalized 0..1
  label: string;
  color?: 'blue' | 'amber' | 'emerald' | 'rose';
}

export interface VisualArrow {
  fromX: number; // normalized 0..1
  fromY: number; // normalized 0..1
  toX: number; // normalized 0..1
  toY: number; // normalized 0..1
  label?: string;
  color?: 'blue' | 'amber' | 'emerald' | 'rose';
}

export interface VisualLabel {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  text: string;
  tone?: 'info' | 'correction' | 'highlight';
}

export interface VisualMathStep {
  stepNumber: number;
  label: string;
  expression: string;
  note?: string;
  isCorrection?: boolean;
}

export interface VisualComparison {
  incorrectTitle?: string;
  incorrectText: string;
  correctTitle?: string;
  correctText: string;
  keyTakeaway: string;
}

export type VisualRectifyKind =
  | 'annotated_snapshot'
  | 'math_rectify'
  | 'concept_diagram'
  | 'comparison';

export type VisualRectifyMode =
  | 'highlight'
  | 'math_rectify'
  | 'diagram'
  | 'compare';

export interface VisualRectifyResult {
  title: string;
  summary: string;
  visualType: VisualRectifyKind;
  highlights: VisualHighlightRect[];
  arrows: VisualArrow[];
  labels: VisualLabel[];
  mathSteps: VisualMathStep[];
  diagramMermaid?: string;
  comparison?: VisualComparison;
}

export type VisualRectifyProgressStage =
  | 'preparing_visual'
  | 'generating_diagram';

export interface VisualErrorPayload {
  message: string;
  prompt?: string;
  mode?: VisualRectifyMode | string;
  messageId?: string;
  imageUrls?: string[];
  attachmentIds?: string[];
  attachmentsMeta?: QuickDoubtAttachmentMeta[];
  selectedText?: string;
  pageTitle?: string;
  sectionTitle?: string;
  nearbyContext?: string;
  usedScreenSnapshot?: boolean;
  stage?: 'retry_required';
}

export interface LiveTranscriptMessage {
  id: string;
  role: 'user' | 'model' | 'system';
  text: string;
  timestamp: number;
  source: 'voice' | 'text' | 'quick_doubt' | 'screen';
  visualRectify?: VisualRectifyResult;
  visualError?: VisualErrorPayload;
  snapshotPreviewUrl?: string;
  snapshotPreviewUrls?: string[];
  attachmentIds?: string[];
  attachmentsMeta?: QuickDoubtAttachmentMeta[];
  quickDoubt?: QuickDoubtContext;
  followUps?: string[];
  isPartial?: boolean;
  voiceSessionScope?: 'ask_pro' | 'study' | 'note';
  miniChatSessionId?: string;
}

export type LiveConnectionState =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error'
  | 'closed';

export type TutorLiveActivityState =
  | 'idle'
  | 'connecting'
  | 'reconnecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'understanding_context'
  | 'preparing_visual'
  | 'generating_diagram'
  | 'visual_ready'
  | 'muted'
  | 'error'
  | 'closed';

export interface ScreenSnapshotPayload {
  imageDataUrl: string;
  base64Jpeg: string;
  width: number;
  height: number;
  pageRoute: string;
  pageTitle: string;
  visibleHeading: string;
  visibleTextSummary: string;
  capturedAt: number;
  frameHash: string;
}
