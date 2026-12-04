import type { StudyChatAttachment, StudyRoadmap } from './gemini';

export type HistoryOrigin =
  | 'chat'
  | 'summary'
  | 'questions'
  | 'notes'
  | 'homework'
  | 'revision';

export interface HistoryOriginMeta {
  origin: HistoryOrigin;
  label: string;
  defaultDetail: string;
  /** Unboxed text accent class */
  textClass: string;
  /** Icon container tint + text classes */
  iconBgClass: string;
}

export const HISTORY_ORIGIN_META: Record<HistoryOrigin, HistoryOriginMeta> = {
  chat: {
    origin: 'chat',
    label: 'Chat',
    defaultDetail: 'Study Mode',
    textClass: 'text-[#2563EB] dark:text-blue-400',
    iconBgClass: 'bg-[#EFF6FF] text-[#2563EB] dark:bg-blue-950/60 dark:text-blue-400',
  },
  summary: {
    origin: 'summary',
    label: 'Summary',
    defaultDetail: 'Summarizer',
    textClass: 'text-[#15803D] dark:text-emerald-400',
    iconBgClass: 'bg-[#F0FDF4] text-[#15803D] dark:bg-emerald-950/60 dark:text-emerald-400',
  },
  questions: {
    origin: 'questions',
    label: 'Questions',
    defaultDetail: 'Question Prompt',
    textClass: 'text-[#C2410C] dark:text-orange-400',
    iconBgClass: 'bg-[#FFF7ED] text-[#C2410C] dark:bg-orange-950/60 dark:text-orange-400',
  },
  homework: {
    origin: 'homework',
    label: 'Homework',
    defaultDetail: 'Solver',
    textClass: 'text-indigo-700 dark:text-indigo-400',
    iconBgClass: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-400',
  },
  revision: {
    origin: 'revision',
    label: 'Revision',
    defaultDetail: 'Quick Revision',
    textClass: 'text-amber-700 dark:text-amber-400',
    iconBgClass: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400',
  },
  notes: {
    origin: 'notes',
    label: 'Notes',
    defaultDetail: 'Create Notes',
    textClass: 'text-[#475569] dark:text-slate-300',
    iconBgClass: 'bg-[#F1F5F9] text-[#475569] dark:bg-slate-800 dark:text-slate-300',
  },
};

export interface OriginLike {
  origin?: HistoryOrigin;
  folder?: string;
  originalText?: string;
}

export function inferHistoryOrigin(item: OriginLike): HistoryOrigin {
  if (item.origin && item.origin in HISTORY_ORIGIN_META) {
    return item.origin;
  }
  const folder = (item.folder || '').toLowerCase();
  const original = (item.originalText || '').toLowerCase();

  if (folder === 'study mode' || original === 'study mode chat session') {
    return 'chat';
  }
  if (folder === 'questions' || folder === 'question bank' || folder === 'practice') {
    return 'questions';
  }
  if (folder === 'homework') {
    return 'homework';
  }
  if (folder === 'revision') {
    return 'revision';
  }
  if (folder === 'study notes') {
    return 'notes';
  }
  return 'summary';
}

export function deriveHistoryTitle(
  primaryText: string,
  generatedMarkdown: string,
  fallback: string
): string {
  const headingMatch = generatedMarkdown.match(/^\s*#{1,3}\s+([^\n]+)/m);
  const cleanHeading = headingMatch
    ? headingMatch[1].replace(/[*_`]/g, '').trim()
    : '';
  const cleanPrompt = primaryText.replace(/\s+/g, ' ').trim();
  const candidate = cleanPrompt || cleanHeading || fallback;
  if (candidate.length <= 54) return candidate;
  return `${candidate.slice(0, 54).trimEnd()}...`;
}

export function stripMarkdownPreview(raw: string): string {
  return raw
    .replace(/\n*\[\[VISUAL_IMAGE(?:_\d+)?\]\]\n*/g, ' ')
    .replace(/^#{1,6}\s+(You|Tutor)\s*$/gm, '$1:')
    .replace(/[*#`>_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface ParsedLegacyChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  createdAt: number;
}

export function parseLegacyChatTranscript(
  markdown: string,
  baseTimestamp = Date.now()
): ParsedLegacyChatMessage[] {
  const withoutRoadmap = markdown
    .replace(/^###\s+Roadmap:[^\n]*(?:\n\d+\.\s+\[[ x>]\][^\n]*)*(?:\n+---)?\s*/i, '')
    .trim();

  if (!withoutRoadmap) return [];

  const blocks = withoutRoadmap.split(/\n+---\n+/);
  const parsed: ParsedLegacyChatMessage[] = [];

  blocks.forEach((block, idx) => {
    const trimmed = block.trim();
    if (!trimmed) return;

    const userMatch = trimmed.match(/^###\s+You\b[^\n]*\n+([\s\S]*)$/i);
    if (userMatch) {
      const content = userMatch[1].replace(/^_Attached:[^\n]*_\n*/im, '').trim();
      if (content) {
        parsed.push({
          id: `legacy-u-${idx}`,
          role: 'user',
          text: content,
          createdAt: baseTimestamp + idx * 1000,
        });
      }
      return;
    }

    const tutorMatch = trimmed.match(/^###\s+Tutor\b[^\n]*\n+([\s\S]*)$/i);
    if (tutorMatch) {
      const content = tutorMatch[1].replace(/^_Visual:[^\n]*_\n*/gim, '').trim();
      if (content) {
        parsed.push({
          id: `legacy-m-${idx}`,
          role: 'model',
          text: content,
          createdAt: baseTimestamp + idx * 1000,
        });
      }
      return;
    }

    parsed.push({
      id: `legacy-m-${idx}`,
      role: 'model',
      text: trimmed,
      createdAt: baseTimestamp + idx * 1000,
    });
  });

  return parsed;
}

export interface PreviewableHistoryItem extends OriginLike {
  summary?: string;
  chatMessages?: Array<{
    role: 'user' | 'model';
    text: string;
  }>;
}

export function getHistoryPreview(item: PreviewableHistoryItem): string {
  const origin = inferHistoryOrigin(item);
  if (origin === 'chat') {
    if (item.chatMessages && item.chatMessages.length > 0) {
      const latestModel = [...item.chatMessages]
        .reverse()
        .find((m) => m.role === 'model' && m.text.trim());
      const firstUser = item.chatMessages.find((m) => m.role === 'user' && m.text.trim());
      const sourceText = latestModel?.text || firstUser?.text || '';
      const cleaned = stripMarkdownPreview(sourceText);
      if (cleaned) return cleaned;
    }

    const parsed = parseLegacyChatTranscript(item.summary ?? '');
    if (parsed.length > 0) {
      const latestModel = [...parsed].reverse().find((m) => m.role === 'model');
      const cleaned = stripMarkdownPreview(latestModel?.text || parsed[0].text);
      if (cleaned) return cleaned;
    }
  }

  return stripMarkdownPreview(item.summary ?? '');
}

export function formatChatTranscriptMarkdown(
  messages: Array<{
    role: 'user' | 'model';
    text: string;
    attachments?: StudyChatAttachment[];
    images?: Array<{ caption: string; attribution: string }>;
  }>,
  roadmap?: StudyRoadmap | null
): string {
  const roadmapSection =
    roadmap && roadmap.steps.length > 0
      ? `### Roadmap: ${roadmap.topic}\n${roadmap.steps
          .map(
            (s, i) =>
              `${i + 1}. [${s.status === 'completed' ? 'x' : s.status === 'in_progress' ? '>' : ' '}] ${s.title}`
          )
          .join('\n')}\n\n---\n\n`
      : '';

  return (
    roadmapSection +
    messages
      .map((m) => {
        const speaker = m.role === 'user' ? '### You' : '### Tutor';
        const filesNote = m.attachments?.length
          ? `\n_Attached: ${m.attachments.map((a) => a.name || a.kind).join(', ')}_\n`
          : '';
        const imageNote = m.images?.length
          ? m.images
              .map((img) => `\n_Visual: ${img.caption}${img.attribution ? ` (${img.attribution})` : ''}_`)
              .join('') + '\n'
          : '';
        const cleanedText = m.text.replace(/\n*\[\[VISUAL_IMAGE(?:_\d+)?\]\]\n*/g, '\n\n').trim();
        return `${speaker}${filesNote}${imageNote}\n${cleanedText}`;
      })
      .join('\n\n---\n\n')
  );
}

export interface StructuredQuestionLike {
  text: string;
  options?: string[];
  answer: string;
  explanation?: string;
  difficulty?: string;
  topic?: string;
}

export interface StructuredCategoryLike {
  title: string;
  questions: StructuredQuestionLike[];
}

export function formatStructuredQuestionsMarkdown(
  categories: StructuredCategoryLike[]
): string {
  return categories
    .filter((cat) => cat.questions.length > 0)
    .map((cat) => {
      const items = cat.questions
        .map((q, idx) => {
          const opts =
            q.options && q.options.length > 0
              ? `\n${q.options
                  .map((opt, oIdx) => `   - ${String.fromCharCode(65 + oIdx)}. ${opt}`)
                  .join('\n')}`
              : '';
          const explanation = q.explanation ? `\n\n   **Explanation:** ${q.explanation}` : '';
          return `${idx + 1}. ${q.text}${opts}\n\n   **Answer:** ${q.answer}${explanation}`;
        })
        .join('\n\n');
      return `## ${cat.title}\n\n${items}`;
    })
    .join('\n\n---\n\n');
}

export type HistoryDateGroup = 'Today' | 'Yesterday' | 'Previous 7 Days' | 'Earlier';

export function getHistoryDateGroup(isoDate: string, nowMs = Date.now()): HistoryDateGroup {
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return 'Earlier';

  const now = new Date(nowMs);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const oneDayMs = 86_400_000;

  if (ts >= startOfToday) return 'Today';
  if (ts >= startOfToday - oneDayMs) return 'Yesterday';
  if (ts >= startOfToday - 7 * oneDayMs) return 'Previous 7 Days';
  return 'Earlier';
}

export function formatHistoryTimestamp(isoDate: string, nowMs = Date.now()): string {
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return 'Saved';

  const d = new Date(ts);
  const now = new Date(nowMs);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  if (ts >= startOfToday) {
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  if (d.getFullYear() === now.getFullYear()) {
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}
