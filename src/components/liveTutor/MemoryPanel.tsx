import React, { useMemo, useState } from 'react';
import {
  Brain,
  Check,
  Download,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { exportMemoriesAsJson } from '../../services/memoryService';
import { useStore } from '../../store/useStore';
import type {
  LearningMemoryCategory,
  LearningMemoryItem,
  LearningMemoryType,
} from '../../types/liveTutor';

const TYPE_LABELS: Record<LearningMemoryType, string> = {
  preference: 'Preference',
  progress: 'Progress',
  strength: 'Strength',
  weakness: 'Needs Review',
  doubt: 'Doubt Note',
};

const CATEGORY_TABS: Array<{ id: 'all' | LearningMemoryCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'learning_preference', label: 'Preferences' },
  { id: 'learning_progress', label: 'Progress' },
  { id: 'doubt_memory', label: 'Doubts' },
];

export function MemoryPanel() {
  const persistentMemory = useStore((s) => s.liveTutorSettings.persistentMemory);
  const setLiveTutorSetting = useStore((s) => s.setLiveTutorSetting);
  const memories = useStore((s) => s.memories);
  const pendingSuggestions = useStore((s) => s.pendingMemorySuggestions);
  const addMemories = useStore((s) => s.addMemories);
  const approveMemorySuggestion = useStore((s) => s.approveMemorySuggestion);
  const dismissMemorySuggestion = useStore((s) => s.dismissMemorySuggestion);
  const updateMemory = useStore((s) => s.updateMemory);
  const deleteMemory = useStore((s) => s.deleteMemory);
  const clearMemories = useStore((s) => s.clearMemories);

  const [categoryFilter, setCategoryFilter] = useState<'all' | LearningMemoryCategory>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editFact, setEditFact] = useState('');
  const [editSubject, setEditSubject] = useState('');
  const [editTopic, setEditTopic] = useState('');

  const [isAdding, setIsAdding] = useState(false);
  const [newType, setNewType] = useState<LearningMemoryType>('preference');
  const [newSubject, setNewSubject] = useState('General');
  const [newTopic, setNewTopic] = useState('Study Style');
  const [newFact, setNewFact] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const filteredMemories = useMemo(() => {
    if (categoryFilter === 'all') return memories;
    return memories.filter((m) => m.category === categoryFilter);
  }, [categoryFilter, memories]);

  const startEdit = (item: LearningMemoryItem) => {
    setEditingId(item.id);
    setEditFact(item.fact);
    setEditSubject(item.subject);
    setEditTopic(item.topic);
  };

  const saveEdit = (id: string) => {
    if (!editFact.trim()) return;
    updateMemory(id, {
      fact: editFact.trim(),
      subject: editSubject.trim() || 'General',
      topic: editTopic.trim() || 'Study Session',
    });
    setEditingId(null);
  };

  const handleAddManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFact.trim()) return;
    addMemories([
      {
        type: newType,
        subject: newSubject.trim() || 'General',
        topic: newTopic.trim() || 'Study Note',
        fact: newFact.trim(),
      },
    ]);
    setNewFact('');
    setIsAdding(false);
  };

  const handleExport = () => {
    const json = exportMemoriesAsJson(memories);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `pro-learning-memory-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Memory Toggle Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E7EBF3] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#131C31] p-3.5">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EDF2FF] dark:bg-[#1A2D55] text-[#315FE8] dark:text-[#60A5FA]">
            <Brain className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-sm font-bold text-[#172033] dark:text-white">
              Pro Persistent Memory
            </h3>
            <p className="text-xs text-[#64748B] dark:text-slate-400">
              Pro automatically saves helpful study facts ({memories.length} saved) to personalize future Tutor answers.
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={persistentMemory}
          onClick={() => setLiveTutorSetting('persistentMemory', !persistentMemory)}
          className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold transition-colors ${
            persistentMemory
              ? 'bg-[#192D5A] dark:bg-[#315FE8] text-white'
              : 'border border-[#DCE3F0] dark:border-[#24324D] bg-white dark:bg-[#0D1425] text-[#64748B] dark:text-slate-300'
          }`}
        >
          {persistentMemory ? 'Memory ON' : 'Memory OFF'}
        </button>
      </div>

      {/* Pending Suggestions */}
      {pendingSuggestions.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-[#B9CAFF] dark:border-[#2D4782] bg-[#EDF2FF]/60 dark:bg-[#162344] p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#192D5A] dark:text-blue-200">
            <Sparkles className="w-3.5 h-3.5 text-[#315FE8] dark:text-[#60A5FA]" />
            <span>Suggested Memories to Save ({pendingSuggestions.length})</span>
          </div>
          <div className="space-y-2">
            {pendingSuggestions.map((s) => (
              <div
                key={s.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl bg-white dark:bg-[#0D1425] border border-[#DCE3F0] dark:border-[#24324D] p-3"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-[#315FE8] dark:text-[#60A5FA]">
                    {TYPE_LABELS[s.type]} · {s.subject} — {s.topic}
                  </div>
                  <p className="text-xs sm:text-sm text-[#172033] dark:text-slate-100 mt-0.5">
                    {s.fact}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => approveMemorySuggestion(s.id)}
                    className="min-h-[36px] px-3 rounded-lg bg-[#192D5A] dark:bg-[#315FE8] text-white text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Save</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => dismissMemorySuggestion(s.id)}
                    aria-label="Dismiss suggested memory"
                    className="min-h-[36px] min-w-[36px] rounded-lg border border-[#DCE3F0] dark:border-[#24324D] text-[#64748B] dark:text-slate-400 hover:bg-[#F5F7FB] dark:hover:bg-[#162038] inline-flex items-center justify-center"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex flex-wrap rounded-xl border border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#0D1425] p-0.5">
          {CATEGORY_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategoryFilter(tab.id)}
              className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold transition-colors ${
                categoryFilter === tab.id
                  ? 'bg-[#EDF2FF] dark:bg-[#1A2D55] text-[#315FE8] dark:text-[#60A5FA]'
                  : 'text-[#64748B] dark:text-slate-400 hover:text-[#172033] dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsAdding((v) => !v)}
            className="min-h-[36px] px-3 rounded-xl border border-[#DCE3F0] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-xs font-semibold text-[#172033] dark:text-slate-100 inline-flex items-center gap-1.5 hover:bg-[#F5F7FB] dark:hover:bg-[#1B2742]"
          >
            <Plus className="w-3.5 h-3.5 text-[#315FE8] dark:text-[#60A5FA]" />
            <span>Add Preference</span>
          </button>

          {memories.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleExport}
                className="min-h-[36px] px-3 rounded-xl border border-[#DCE3F0] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-xs font-semibold text-[#475569] dark:text-slate-300 inline-flex items-center gap-1.5 hover:bg-[#F5F7FB] dark:hover:bg-[#1B2742]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export</span>
              </button>
              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="min-h-[36px] px-3 rounded-xl border border-rose-200 dark:border-rose-500/35 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/15"
                >
                  Clear All
                </button>
              ) : (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      clearMemories();
                      setConfirmClear(false);
                    }}
                    className="min-h-[36px] px-2.5 rounded-xl bg-rose-600 text-white text-xs font-semibold"
                  >
                    Confirm Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="min-h-[36px] px-2.5 rounded-xl border border-[#DCE3F0] dark:border-[#24324D] text-xs font-semibold text-[#64748B]"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Add Manual Preference Form */}
      {isAdding && (
        <form
          onSubmit={handleAddManual}
          className="rounded-2xl border border-[#DCE3F0] dark:border-[#24324D] bg-white dark:bg-[#0D1425] p-3.5 space-y-2.5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value as LearningMemoryType)}
              aria-label="Memory type"
              className="min-h-[38px] rounded-xl border border-[#DCE3F0] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#131C31] px-3 text-xs text-[#172033] dark:text-slate-100"
            >
              <option value="preference">Learning Preference</option>
              <option value="progress">Learning Progress</option>
              <option value="strength">Strength</option>
              <option value="weakness">Topic to Strengthen</option>
              <option value="doubt">Doubt Note</option>
            </select>
            <input
              type="text"
              value={newSubject}
              onChange={(e) => setNewSubject(e.target.value)}
              placeholder="Subject (e.g. Physics)"
              maxLength={60}
              className="min-h-[38px] rounded-xl border border-[#DCE3F0] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#131C31] px-3 text-xs text-[#172033] dark:text-slate-100"
            />
            <input
              type="text"
              value={newTopic}
              onChange={(e) => setNewTopic(e.target.value)}
              placeholder="Topic (e.g. Newton's Laws)"
              maxLength={80}
              className="min-h-[38px] rounded-xl border border-[#DCE3F0] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#131C31] px-3 text-xs text-[#172033] dark:text-slate-100"
            />
          </div>
          <input
            type="text"
            value={newFact}
            onChange={(e) => setNewFact(e.target.value)}
            placeholder="e.g. Explain physics examples in Bengali with English terms"
            maxLength={240}
            className="w-full min-h-[40px] rounded-xl border border-[#DCE3F0] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#131C31] px-3 text-xs sm:text-sm text-[#172033] dark:text-slate-100"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsAdding(false)}
              className="min-h-[36px] px-3 rounded-xl border border-[#DCE3F0] dark:border-[#24324D] text-xs font-semibold text-[#64748B]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[36px] px-3.5 rounded-xl bg-[#192D5A] dark:bg-[#315FE8] text-white text-xs font-semibold"
            >
              Save Memory
            </button>
          </div>
        </form>
      )}

      {/* Saved Memories List */}
      {filteredMemories.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#DCE3F0] dark:border-[#24324D] bg-white/60 dark:bg-[#0D1425]/60 p-6 text-center">
          <p className="text-xs sm:text-sm font-medium text-[#475569] dark:text-slate-300">
            No saved memories in this view yet.
          </p>
          <p className="text-xs text-[#748097] dark:text-slate-400 mt-1">
            Pro automatically saves key preferences, strengths, and focus areas after Live Tutor conversations, or you can add preferences anytime.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {filteredMemories.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#0D1425] p-3"
            >
              {editingId === item.id ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={editSubject}
                      onChange={(e) => setEditSubject(e.target.value)}
                      className="min-h-[36px] rounded-lg border border-[#DCE3F0] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#131C31] px-2.5 text-xs"
                    />
                    <input
                      type="text"
                      value={editTopic}
                      onChange={(e) => setEditTopic(e.target.value)}
                      className="min-h-[36px] rounded-lg border border-[#DCE3F0] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#131C31] px-2.5 text-xs"
                    />
                  </div>
                  <input
                    type="text"
                    value={editFact}
                    onChange={(e) => setEditFact(e.target.value)}
                    className="w-full min-h-[38px] rounded-lg border border-[#DCE3F0] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#131C31] px-2.5 text-xs sm:text-sm"
                  />
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="min-h-[32px] px-2.5 rounded-lg border border-[#DCE3F0] dark:border-[#24324D] text-xs"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => saveEdit(item.id)}
                      className="min-h-[32px] px-3 rounded-lg bg-[#192D5A] dark:bg-[#315FE8] text-white text-xs font-semibold"
                    >
                      Update
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                      <span className="text-[#315FE8] dark:text-[#60A5FA]">
                        {TYPE_LABELS[item.type]}
                      </span>
                      <span className="text-[#94A3B8]">·</span>
                      <span className="text-[#475569] dark:text-slate-300">
                        {item.subject} — {item.topic}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-[#172033] dark:text-slate-100 mt-1 leading-relaxed">
                      {item.fact}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEdit(item)}
                      aria-label="Edit memory"
                      className="min-h-[34px] min-w-[34px] rounded-lg text-[#64748B] hover:bg-[#F5F7FB] dark:hover:bg-[#162038] inline-flex items-center justify-center"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteMemory(item.id)}
                      aria-label="Delete memory"
                      className="min-h-[34px] min-w-[34px] rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 inline-flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
