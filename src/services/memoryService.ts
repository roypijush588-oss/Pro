import type {
  LearningMemoryCategory,
  LearningMemoryItem,
  LearningMemoryType,
} from '../types/liveTutor';

const MAX_MEMORIES = 80;
const MAX_FACT_LENGTH = 260;

export function normalizeMemoryFactKey(fact: string): string {
  return String(fact ?? '')
    .toLowerCase()
    .replace(/[\s]+/g, ' ')
    .replace(/[.,!?;:'"`~()[\]{}]+/g, '')
    .trim();
}

export function inferMemoryCategory(type: LearningMemoryType): LearningMemoryCategory {
  if (type === 'preference') return 'learning_preference';
  if (type === 'progress' || type === 'strength') return 'learning_progress';
  return 'doubt_memory';
}

export function sanitizeMemoryInput(
  input: Partial<LearningMemoryItem> & { fact: string }
): LearningMemoryItem {
  const type: LearningMemoryType =
    input.type === 'weakness' ||
    input.type === 'strength' ||
    input.type === 'preference' ||
    input.type === 'progress' ||
    input.type === 'doubt'
      ? input.type
      : 'doubt';

  const category: LearningMemoryCategory =
    input.category === 'learning_preference' ||
    input.category === 'learning_progress' ||
    input.category === 'doubt_memory'
      ? input.category
      : inferMemoryCategory(type);

  const nowIso = new Date().toISOString();
  const cleanFact = String(input.fact ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_FACT_LENGTH);

  return {
    id:
      typeof input.id === 'string' && input.id.trim()
        ? input.id.trim()
        : `mem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type,
    category,
    subject:
      typeof input.subject === 'string' && input.subject.trim()
        ? input.subject.trim().slice(0, 60)
        : 'General',
    topic:
      typeof input.topic === 'string' && input.topic.trim()
        ? input.topic.trim().slice(0, 80)
        : 'Study Session',
    fact: cleanFact,
    ...(typeof input.sourceSessionId === 'string' && input.sourceSessionId.trim()
      ? { sourceSessionId: input.sourceSessionId.trim().slice(0, 80) }
      : {}),
    createdAt:
      typeof input.createdAt === 'string' && input.createdAt ? input.createdAt : nowIso,
    lastUsedAt:
      typeof input.lastUsedAt === 'string' && input.lastUsedAt ? input.lastUsedAt : nowIso,
    userApproved: Boolean(input.userApproved),
  };
}

function tokenize(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  return new Set(tokens);
}

/**
 * Retrieve only the most relevant learning memories for the current topic/question
 * instead of dumping the entire memory store into every prompt.
 */
export function retrieveRelevantMemories(
  memories: LearningMemoryItem[],
  queryContext: {
    queryText?: string;
    subject?: string;
    topic?: string;
    limit?: number;
  }
): LearningMemoryItem[] {
  const approved = memories.filter((m) => m.userApproved && m.fact.trim().length > 0);
  if (approved.length === 0) return [];

  const limit = Math.max(1, Math.min(queryContext.limit ?? 5, 8));
  const queryTokens = tokenize(
    [queryContext.queryText ?? '', queryContext.subject ?? '', queryContext.topic ?? ''].join(' ')
  );
  const subjectLower = (queryContext.subject ?? '').trim().toLowerCase();
  const topicLower = (queryContext.topic ?? '').trim().toLowerCase();

  const scored = approved.map((item) => {
    let score = 0;

    // Preferences apply broadly across sessions
    if (item.category === 'learning_preference') {
      score += 3.5;
    }

    const itemSubject = item.subject.toLowerCase();
    const itemTopic = item.topic.toLowerCase();
    if (subjectLower && itemSubject && (itemSubject.includes(subjectLower) || subjectLower.includes(itemSubject))) {
      score += 4;
    }
    if (topicLower && itemTopic && (itemTopic.includes(topicLower) || topicLower.includes(itemTopic))) {
      score += 5;
    }

    if (queryTokens.size > 0) {
      const itemTokens = tokenize(`${item.subject} ${item.topic} ${item.fact}`);
      let overlap = 0;
      for (const token of queryTokens) {
        if (itemTokens.has(token)) overlap += 1;
      }
      score += Math.min(overlap * 2.2, 8);
    }

    // Slight recency boost so recent doubts/progress stay fresh
    const ageDays = Math.max(
      0,
      (Date.now() - (Date.parse(item.lastUsedAt || item.createdAt) || Date.now())) / 86_400_000
    );
    score += Math.max(0, 1.5 - ageDays * 0.05);

    return { item, score };
  });

  scored.sort((a, b) => b.score - a.score);

  const selected = scored
    .filter((entry) => entry.score > 1.2)
    .slice(0, limit)
    .map((entry) => entry.item);

  // Fallback to most recent preferences/progress if nothing had keyword overlap yet
  if (selected.length === 0) {
    return scored.slice(0, Math.min(3, limit)).map((e) => e.item);
  }
  return selected;
}

export function formatMemoriesForPrompt(memories: LearningMemoryItem[]): string {
  if (!memories || memories.length === 0) return '';
  return memories
    .map(
      (m) =>
        `- [${m.type.toUpperCase()} | ${m.subject} — ${m.topic}]: ${m.fact}`
    )
    .join('\n');
}

export function mergeUniqueMemories(
  existing: LearningMemoryItem[],
  incoming: LearningMemoryItem[]
): LearningMemoryItem[] {
  const map = new Map<string, LearningMemoryItem>();
  for (const item of existing) {
    const key = `${item.subject.toLowerCase()}::${normalizeMemoryFactKey(item.fact)}`;
    map.set(key, item);
  }
  for (const item of incoming) {
    if (!item.fact.trim()) continue;
    const key = `${item.subject.toLowerCase()}::${normalizeMemoryFactKey(item.fact)}`;
    const prev = map.get(key);
    if (prev) {
      map.set(key, {
        ...prev,
        lastUsedAt: item.lastUsedAt || new Date().toISOString(),
        userApproved: prev.userApproved || item.userApproved,
      });
    } else {
      map.set(key, item);
    }
  }
  return Array.from(map.values())
    .sort((a, b) => (Date.parse(b.lastUsedAt) || 0) - (Date.parse(a.lastUsedAt) || 0))
    .slice(0, MAX_MEMORIES);
}

export function exportMemoriesAsJson(memories: LearningMemoryItem[]): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      app: 'Pro Study Companion',
      count: memories.length,
      memories,
    },
    null,
    2
  );
}
