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

export interface PracticeQuestionItem {
  id: string;
  text: string;
  options?: string[];
  answer: string;
  explanation: string;
  difficulty?: 'Easy' | 'Medium' | 'Hard';
  topic?: string;
}

export interface PreviewableHistoryItem extends OriginLike {
  id?: string;
  originDetail?: string;
  summary?: string;
  practiceQuestions?: PracticeQuestionItem[];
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

  const practiceQuestions = resolveNotePracticeQuestions(item);
  if (practiceQuestions.length > 0) {
    const firstQ = stripMarkdownPreview(practiceQuestions[0].text);
    const countLabel = `${practiceQuestions.length} question${practiceQuestions.length === 1 ? '' : 's'}`;
    return firstQ ? `${countLabel} · ${firstQ}` : countLabel;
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

export function parseStructuredQuestionsMarkdown(markdown: string): PracticeQuestionItem[] {
  if (!markdown || !markdown.trim()) return [];
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');

  const results: PracticeQuestionItem[] = [];
  let currentCategory = '';

  type DraftQuestion = {
    textLines: string[];
    options: string[];
    answerLines: string[];
    explanationLines: string[];
    section: 'text' | 'options' | 'answer' | 'explanation';
    topic: string;
  };

  let draft: DraftQuestion | null = null;

  const flushDraft = () => {
    if (!draft) return;
    const text = draft.textLines.join('\n').trim();
    const answer = draft.answerLines.join('\n').trim();
    const explanation = draft.explanationLines.join('\n').trim();
    if (text && answer) {
      results.push({
        id: `parsed-q-${results.length + 1}`,
        text,
        ...(draft.options.length > 0 ? { options: draft.options } : {}),
        answer,
        explanation,
        ...(draft.topic ? { topic: draft.topic } : {}),
      });
    }
    draft = null;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (/^---+$/.test(trimmed)) {
      flushDraft();
      continue;
    }

    const categoryMatch = rawLine.match(/^##\s+(.+?)\s*$/);
    if (categoryMatch) {
      flushDraft();
      currentCategory = categoryMatch[1].trim();
      continue;
    }

    const questionStartMatch = rawLine.match(/^(\d+)\.\s+(.+)$/);
    if (questionStartMatch) {
      flushDraft();
      draft = {
        textLines: [questionStartMatch[2].trim()],
        options: [],
        answerLines: [],
        explanationLines: [],
        section: 'text',
        topic: currentCategory,
      };
      continue;
    }

    if (!draft) continue;

    const optionMatch = rawLine.match(/^\s*(?:[-*]\s+)?([A-Da-d])[.)]\s+(.+)$/);
    if (optionMatch && (draft.section === 'text' || draft.section === 'options')) {
      draft.section = 'options';
      draft.options.push(optionMatch[2].trim());
      continue;
    }

    const answerMatch = rawLine.match(/^\s*(?:\*\*Answer:\*\*|Answer:)\s*(.*)$/i);
    if (answerMatch) {
      draft.section = 'answer';
      const initial = answerMatch[1].trim();
      if (initial) draft.answerLines.push(initial);
      continue;
    }

    const explanationMatch = rawLine.match(/^\s*(?:\*\*Explanation:\*\*|Explanation:)\s*(.*)$/i);
    if (explanationMatch) {
      draft.section = 'explanation';
      const initial = explanationMatch[1].trim();
      if (initial) draft.explanationLines.push(initial);
      continue;
    }

    const cleanContinuation = rawLine.replace(/^\s{1,4}/, '').trimEnd();
    if (!cleanContinuation.trim()) {
      continue;
    }

    if (draft.section === 'text') {
      draft.textLines.push(cleanContinuation.trim());
    } else if (draft.section === 'options' && draft.options.length > 0) {
      draft.options[draft.options.length - 1] = `${draft.options[draft.options.length - 1]} ${cleanContinuation.trim()}`;
    } else if (draft.section === 'answer') {
      draft.answerLines.push(cleanContinuation.trim());
    } else if (draft.section === 'explanation') {
      draft.explanationLines.push(cleanContinuation.trim());
    }
  }

  flushDraft();
  return results;
}

export function isPracticeQuizNote(note: {
  id?: string;
  originDetail?: string;
  practiceQuestions?: PracticeQuestionItem[];
}): boolean {
  if (Array.isArray(note.practiceQuestions) && note.practiceQuestions.length > 0) {
    return true;
  }
  const detail = (note.originDetail || '').trim().toLowerCase();
  return detail === 'practice prompt' || Boolean(note.id && note.id.startsWith('practice-'));
}

export function resolveNotePracticeQuestions(note: {
  id?: string;
  originDetail?: string;
  summary?: string;
  practiceQuestions?: PracticeQuestionItem[];
}): PracticeQuestionItem[] {
  if (Array.isArray(note.practiceQuestions) && note.practiceQuestions.length > 0) {
    return note.practiceQuestions;
  }
  if (isPracticeQuizNote(note) && note.summary) {
    return parseStructuredQuestionsMarkdown(note.summary);
  }
  return [];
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
