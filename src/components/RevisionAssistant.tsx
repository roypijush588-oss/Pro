import React, { useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Copy, Download, ExternalLink, Plus, Trash2, Zap } from 'lucide-react';
import { exportElementToPdf } from '../lib/pdfExport';
import { generateRevisionContent, formatGeminiErrorMessage } from '../lib/gemini';
import { MAX_UPLOAD_IMAGES, prepareMultipleImageDataUrls } from '../lib/imageUtils';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { getEffectiveStudyActivity, useStore } from '../store/useStore';
import { deriveHistoryTitle, formatHistoryTimestamp } from '../lib/historyUtils';
import { MathContent } from './MathContent';
import { PageHeader } from './ui/Typography';
import { SourceWorkspace, SourceInputType } from './ui/SourceWorkspace';
import { PrimaryButton, SecondaryButton } from './ui/Button';
import { cn } from '../lib/utils';

interface RevisionAssistantProps {
  onOpenNote?: (noteId: string) => void;
}

interface RevisionTask {
  id: string;
  title: string;
  subject: string;
  duration: string;
  completed: boolean;
  noteId?: string;
}

const REVISION_TASKS_KEY = 'pro-revision-tasks';

const DEFAULT_STARTER_TASKS: RevisionTask[] = [
  {
    id: 'rev-task-1',
    title: 'Revise key trigonometric identities',
    subject: 'Mathematics · Formula recall',
    duration: '25 min',
    completed: false,
  },
  {
    id: 'rev-task-2',
    title: 'Practise current electricity numericals',
    subject: 'Physical Science · Problems',
    duration: '30 min',
    completed: false,
  },
  {
    id: 'rev-task-3',
    title: 'Review neuron structure & reflex arc',
    subject: 'Life Science · Short notes',
    duration: '20 min',
    completed: false,
  },
];

function loadTasks(): RevisionTask[] {
  if (typeof window === 'undefined') return DEFAULT_STARTER_TASKS;
  try {
    const raw = window.localStorage.getItem(REVISION_TASKS_KEY);
    if (!raw) return DEFAULT_STARTER_TASKS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : DEFAULT_STARTER_TASKS;
  } catch {
    return DEFAULT_STARTER_TASKS;
  }
}

function saveTasks(tasks: RevisionTask[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(REVISION_TASKS_KEY, JSON.stringify(tasks));
  } catch {
    // ignore quota errors
  }
}

export function RevisionAssistant({ onOpenNote }: RevisionAssistantProps) {
  const notes = useStore((state) => state.notes);
  const studyActivity = useStore((state) => state.studyActivity);
  const addNote = useStore((state) => state.addNote);
  const recordStudyActivity = useStore((state) => state.recordStudyActivity);
  const addToast = useStore((state) => state.addToast);

  const [tasks, setTasks] = useState<RevisionTask[]>(() => loadTasks());
  const [taskFilter, setTaskFilter] = useState<'all' | 'upcoming' | 'completed'>('all');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSubject, setNewSubject] = useState('Mathematics');
  const [newDuration, setNewDuration] = useState('25 min');

  const [inputType, setInputType] = useState<SourceInputType>('text');
  const [text, setText] = useState('');
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [revisionContent, setRevisionContent] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedRevision, setCopiedRevision] = useState(false);
  const isOnline = useOnlineStatus();
  const contentRef = useRef<HTMLDivElement>(null);

  const effectiveActivity = useMemo(
    () => getEffectiveStudyActivity(studyActivity),
    [studyActivity]
  );

  const weekDays = useMemo(() => {
    const now = new Date();
    const dayIdx = (now.getDay() + 6) % 7; // Mon=0..Sun=6
    const monday = new Date(now);
    monday.setDate(now.getDate() - dayIdx);

    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      const isToday = d.toDateString() === now.toDateString();
      const isPastDone =
        i < dayIdx &&
        (effectiveActivity.todayCount > 0
          ? effectiveActivity.streakDays > dayIdx - i
          : effectiveActivity.streakDays > dayIdx - i - 1);
      days.push({
        label: d.toLocaleDateString('en-US', { weekday: 'short' }),
        dateNum: String(d.getDate()).padStart(2, '0'),
        isToday,
        done: isPastDone || (isToday && effectiveActivity.todayCount > 0),
      });
    }
    const startLabel = monday.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    const endLabel = sunday.toLocaleDateString('en-US', { day: 'numeric' });
    return { days, rangeLabel: `${startLabel} – ${endLabel}` };
  }, [effectiveActivity]);

  const completedCount = tasks.filter((t) => t.completed).length;
  const completionPct = tasks.length > 0 ? Math.round((completedCount / tasks.length) * 100) : 0;

  const ringRadius = 24;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - completionPct / 100);

  const filteredTasks = useMemo(() => {
    if (taskFilter === 'upcoming') return tasks.filter((t) => !t.completed);
    if (taskFilter === 'completed') return tasks.filter((t) => t.completed);
    return tasks;
  }, [tasks, taskFilter]);

  const updateTasks = (next: RevisionTask[]) => {
    setTasks(next);
    saveTasks(next);
  };

  const removeTaskWithUndo = (target: RevisionTask) => {
    const previous = tasks;
    updateTasks(tasks.filter((t) => t.id !== target.id));
    addToast({
      title: 'Task removed',
      description: target.title,
      tone: 'info',
      actionLabel: 'Undo',
      onAction: () => updateTasks(previous),
    });
  };

  const clearCompletedWithUndo = () => {
    const previous = tasks;
    const removedCount = tasks.filter((t) => t.completed).length;
    if (removedCount === 0) return;
    updateTasks(tasks.filter((t) => !t.completed));
    addToast({
      title: `Cleared ${removedCount} completed ${removedCount === 1 ? 'task' : 'tasks'}`,
      tone: 'info',
      actionLabel: 'Undo',
      onAction: () => updateTasks(previous),
    });
  };

  const handleCopyRevision = async () => {
    if (!revisionContent) return;
    try {
      await navigator.clipboard.writeText(revisionContent);
      setCopiedRevision(true);
      window.setTimeout(() => setCopiedRevision(false), 2000);
    } catch {
      // Clipboard API unavailable in restricted context
    }
  };

  const toggleTask = (id: string) => {
    const target = tasks.find((t) => t.id === id);
    const nextCompleted = target ? !target.completed : false;
    updateTasks(tasks.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t)));
    if (nextCompleted) {
      recordStudyActivity(1);
    }
  };

  const addTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const item: RevisionTask = {
      id: `rev-task-${Date.now()}`,
      title: newTitle.trim(),
      subject: newSubject,
      duration: newDuration,
      completed: false,
    };
    updateTasks([item, ...tasks]);
    setNewTitle('');
    setShowAddForm(false);
  };

  const scheduleFromNote = (noteId: string, noteTitle: string, noteFolder: string) => {
    if (tasks.some((t) => t.noteId === noteId && !t.completed)) {
      addToast({ title: 'Already in your revision plan', tone: 'info' });
      return;
    }
    const item: RevisionTask = {
      id: `rev-task-${Date.now()}`,
      title: `Revise ${noteTitle}`,
      subject: `${noteFolder} · Saved material`,
      duration: '20 min',
      completed: false,
      noteId,
    };
    updateTasks([item, ...tasks]);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;
    setErrorMessage(null);
    try {
      const { urls, truncated } = await prepareMultipleImageDataUrls(
        files,
        imageUrls,
        MAX_UPLOAD_IMAGES
      );
      setImageUrls(urls);
      if (truncated) {
        setErrorMessage(`Up to ${MAX_UPLOAD_IMAGES} images can be attached at a time.`);
      }
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to load the selected images.'
      );
    }
  };

  const handleGenerateRevision = async () => {
    if (!text.trim() && imageUrls.length === 0) return;
    if (!isOnline) {
      setErrorMessage('Quick Revision requires an internet connection.');
      return;
    }

    setErrorMessage(null);
    setIsProcessing(true);
    setRevisionContent(null);
    try {
      const result = await generateRevisionContent(
        text,
        imageUrls.length > 0 ? imageUrls : undefined
      );
      if (result && result.trim()) {
        setRevisionContent(result);
        addNote({
          id: `rev-${Date.now()}`,
          title: deriveHistoryTitle(text, result, 'Quick Revision Sheet'),
          originalText:
            text.trim() ||
            (imageUrls.length > 1
              ? `Uploaded topic images (${imageUrls.length})`
              : 'Uploaded topic image'),
          summary: result,
          date: new Date().toISOString(),
          folder: 'Revision',
          origin: 'revision',
          originDetail: imageUrls.length > 0 ? 'Image Recap' : 'Quick Revision',
          syncSource: 'online',
        });
        recordStudyActivity(1);
      } else {
        setRevisionContent('Could not generate revision content.');
      }
    } catch (error: unknown) {
      console.warn('Revision generation failed:', error);
      setErrorMessage(
        formatGeminiErrorMessage(error, 'Failed to generate revision content. Please try again.')
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const downloadPDF = () => {
    exportElementToPdf({
      element: contentRef.current,
      filename: 'quick_revision',
      margin: 0.75,
      onError: () => {
        addToast({ title: 'Could not export PDF. Please try again.', tone: 'warning' });
      },
    });
  };

  const todayFormatted = useMemo(
    () =>
      new Date().toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
      }),
    []
  );

  return (
    <div className="max-w-[1480px] mx-auto px-3.5 sm:px-6 md:px-8 py-4 sm:py-7 space-y-[15px]">
      <PageHeader
        eyebrow="Stay consistent"
        title="Revision plan"
        description="A clear view of what to revise next and what you've completed."
        actions={
          <PrimaryButton
            variant="brand"
            onClick={() => setShowAddForm((prev) => !prev)}
            leftIcon={<Plus className="w-3.5 h-3.5" />}
            className="!min-h-[36px] !rounded-[10px] !px-3.5 !text-[11px] !font-bold !bg-[#315FE8] hover:!bg-[#2448C7]"
          >
            Add task
          </PrimaryButton>
        }
      />

      {/* Top Row matching .revision-top */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(220px,0.75fr)] gap-[14px]">
        <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[16px] sm:p-[18px] shadow-[0_4px_18px_rgba(25,41,74,0.045)]">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white">
              This week
            </h2>
            <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[9px] font-extrabold bg-[#EDF2FF] dark:bg-blue-500/15 text-[#315FE8] dark:text-blue-300">
              {weekDays.rangeLabel}
            </span>
          </div>
          <div className="grid grid-cols-7 gap-[6px]">
            {weekDays.days.map((d) => (
              <div
                key={d.label}
                className={cn(
                  'rounded-[11px] border py-[9px] px-[4px] text-center transition-colors',
                  d.isToday
                    ? 'bg-[#111B32] border-[#111B32] text-white dark:bg-[#315FE8] dark:border-[#315FE8]'
                    : 'bg-white dark:bg-[#0E1628] border-[#E7EBF3] dark:border-[#24324D] text-[#8792A5] dark:text-slate-400'
                )}
              >
                <small className="block text-[8px] uppercase font-extrabold">{d.label}</small>
                <b
                  className={cn(
                    'block text-[13px] font-extrabold mt-[3px] tabular-nums',
                    d.isToday ? 'text-white' : 'text-[#172033] dark:text-slate-100'
                  )}
                >
                  {d.dateNum}
                </b>
                <span
                  className={cn(
                    'inline-block w-1.5 h-1.5 rounded-full mt-1',
                    d.done ? 'bg-[#67C6A0]' : 'bg-transparent'
                  )}
                />
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[16px] sm:p-[18px] shadow-[0_4px_18px_rgba(25,41,74,0.045)] flex items-center gap-[13px]">
          <div className="relative w-[58px] h-[58px] shrink-0 flex items-center justify-center">
            <svg className="w-full h-full -rotate-90" viewBox="0 0 58 58" aria-hidden="true">
              <circle
                cx="29"
                cy="29"
                r={ringRadius}
                fill="none"
                stroke="currentColor"
                strokeWidth="5.5"
                className="text-[#EAF0EF] dark:text-[#1E2B45]"
              />
              <circle
                cx="29"
                cy="29"
                r={ringRadius}
                fill="none"
                stroke="#187B62"
                strokeWidth="5.5"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
                className="transition-[stroke-dashoffset] duration-300"
              />
            </svg>
            <b className="absolute font-display text-[13px] font-extrabold text-[#172033] dark:text-white tabular-nums">
              {completionPct}%
            </b>
          </div>
          <div className="min-w-0">
            <strong className="block font-display text-[12px] font-extrabold text-[#172033] dark:text-white">
              Weekly completion
            </strong>
            <small className="block text-[10px] text-[#748097] dark:text-slate-400 mt-0.5 tabular-nums">
              {completedCount} of {tasks.length} tasks completed
            </small>
            <span className="block text-[10px] text-[#748097] dark:text-slate-400 mt-1">
              {completedCount === tasks.length && tasks.length > 0
                ? 'All tasks finished for now!'
                : "You're making steady progress."}
            </span>
          </div>
        </div>
      </div>

      {/* Add Task Drawer */}
      {showAddForm && (
        <form
          onSubmit={addTask}
          className="bg-white dark:bg-[#131C31] border border-[#C7D4F8] dark:border-[#3B82F6]/50 rounded-[16px] p-4 grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_160px_110px_auto] gap-2.5 items-end"
        >
          <div>
            <label className="block text-[10px] font-bold text-[#566177] dark:text-slate-300 mb-1">
              Task title
            </label>
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Practise 10 Quadratic Equations"
              className="w-full h-9 px-3 rounded-[9px] border border-[#D9E0EC] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628] text-xs text-[#172033] dark:text-slate-100 outline-none focus:border-[#315FE8]"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-[#566177] dark:text-slate-300 mb-1">
              Subject
            </label>
            <select
              value={newSubject}
              onChange={(e) => setNewSubject(e.target.value)}
              className="w-full h-9 px-2.5 rounded-[9px] border border-[#D9E0EC] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628] text-xs text-[#172033] dark:text-slate-100 outline-none"
            >
              <option>Mathematics</option>
              <option>Physical Science</option>
              <option>Life Science</option>
              <option>History</option>
              <option>Geography</option>
              <option>English</option>
              <option>Bengali</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold text-[#566177] dark:text-slate-300 mb-1">
              Duration
            </label>
            <select
              value={newDuration}
              onChange={(e) => setNewDuration(e.target.value)}
              className="w-full h-9 px-2.5 rounded-[9px] border border-[#D9E0EC] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628] text-xs text-[#172033] dark:text-slate-100 outline-none"
            >
              <option>15 min</option>
              <option>20 min</option>
              <option>25 min</option>
              <option>30 min</option>
              <option>45 min</option>
            </select>
          </div>
          <div className="flex gap-1.5">
            <button
              type="submit"
              className="h-9 px-3.5 rounded-[9px] bg-[#315FE8] text-white text-xs font-bold hover:bg-[#2448C7]"
            >
              Add
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="h-9 px-3 rounded-[9px] border border-[#D9E0EC] dark:border-[#24324D] text-xs font-bold text-[#748097]"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Full-width Today's revision tasks matching pro_app_ui */}
      <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[16px] sm:p-[18px] shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-baseline gap-2.5">
            <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white">
              Today&apos;s revision tasks
            </h2>
            <span className="text-[10px] text-[#748097] dark:text-slate-400">
              {todayFormatted}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 bg-[#F4F6FA] dark:bg-[#0E1628] p-1 rounded-[9px]">
              {(['all', 'upcoming', 'completed'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setTaskFilter(tab)}
                  className={cn(
                    'px-2.5 py-1 rounded-[7px] text-[10px] font-bold capitalize transition-colors',
                    taskFilter === tab
                      ? 'bg-white dark:bg-[#162038] text-[#315FE8] dark:text-blue-300 shadow-xs'
                      : 'text-[#748097] dark:text-slate-400'
                  )}
                >
                  {tab}
                </button>
              ))}
            </div>
            {completedCount > 0 && (
              <button
                type="button"
                onClick={clearCompletedWithUndo}
                className="px-2.5 py-1 rounded-[7px] text-[10px] font-bold text-[#C94D5B] hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
              >
                Clear completed
              </button>
            )}
          </div>
        </div>

        {filteredTasks.length === 0 ? (
          <p className="text-xs text-[#748097] dark:text-slate-400 py-4 text-center">
            No {taskFilter === 'all' ? '' : taskFilter} revision tasks.
          </p>
        ) : (
          <div className="grid gap-[8px]">
            {filteredTasks.map((task) => (
              <div
                key={task.id}
                className={cn(
                  'flex items-center gap-[11px] p-[12px] rounded-[12px] border border-[#E7EBF3] dark:border-[#24324D] transition-colors',
                  task.completed && 'bg-[#FAFBFD] dark:bg-[#0E1628]/60'
                )}
              >
                <button
                  type="button"
                  onClick={() => toggleTask(task.id)}
                  aria-label={task.completed ? 'Mark task incomplete' : 'Mark task complete'}
                  className={cn(
                    'w-[20px] h-[20px] rounded-[7px] border-[1.5px] flex items-center justify-center shrink-0 transition-colors',
                    task.completed
                      ? 'bg-[#187B62] border-[#187B62] text-white'
                      : 'border-[#C6CFDE] dark:border-[#34466B] bg-white dark:bg-[#0E1628]'
                  )}
                >
                  {task.completed && <Check className="w-3 h-3 stroke-[2.5]" />}
                </button>
                <div className="flex-1 min-w-0">
                  <b
                    className={cn(
                      'block text-[11px] font-bold truncate',
                      task.completed
                        ? 'line-through text-[#9DA6B5]'
                        : 'text-[#172033] dark:text-slate-100'
                    )}
                  >
                    {task.title}
                  </b>
                  <span className="block text-[9px] text-[#748097] dark:text-slate-400 truncate">
                    {task.subject}
                  </span>
                </div>
                <span className="text-[9px] font-semibold text-[#929CAF] shrink-0">
                  {task.duration}
                </span>
                <button
                  type="button"
                  onClick={() => removeTaskWithUndo(task)}
                  aria-label={`Remove ${task.title}`}
                  className="p-1 text-[#94A3B8] hover:text-[#C94D5B] rounded shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Below Tasks: AI Quick Revision Sheet + Previous Study Materials */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_310px] gap-[15px] items-start">
        <div className="space-y-3">
          <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[16px] sm:p-[18px] shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white">
                AI quick revision sheet
              </h2>
              <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[9px] font-extrabold bg-[#E9F6F1] dark:bg-emerald-500/15 text-[#187B62] dark:text-emerald-300">
                Formulas &amp; recall
              </span>
            </div>
            <SourceWorkspace
              inputType={inputType}
              onInputTypeChange={(next) => setInputType(next === 'image' ? 'image' : 'text')}
              textLabel="Topic or chapter notes"
              textValue={text}
              onTextChange={setText}
              textPlaceholder="Enter a topic or paste chapter notes to generate a formula & key-point cheat sheet..."
              imageUrls={imageUrls}
              onImageFile={handleImageUpload}
              onRemoveImage={(idx) => setImageUrls((prev) => prev.filter((_, i) => i !== idx))}
              onClearImage={() => setImageUrls([])}
              maxImages={MAX_UPLOAD_IMAGES}
              imageContextPlaceholder="Optional focus..."
              onSubmit={handleGenerateRevision}
              isProcessing={isProcessing}
              canSubmit={Boolean(text.trim() || imageUrls.length > 0)}
              isOnline={isOnline}
              offlineNotice="Offline — connect to generate."
              submitLabel="Generate revision sheet"
              loadingLabel="Generating..."
              submitIcon={<Zap className="w-4 h-4" />}
              errorMessage={errorMessage}
              layoutIdPrefix="revision-assistant"
            />
          </div>

          {revisionContent && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22 }}
              className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-5 shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-3"
            >
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#EDF0F5] dark:border-[#24324D]">
                <h3 className="font-display text-sm font-extrabold text-[#172033] dark:text-white">
                  Quick Revision Sheet
                </h3>
                <div className="flex items-center gap-1.5 shrink-0 print:hidden">
                  <SecondaryButton
                    leftIcon={
                      copiedRevision ? (
                        <Check className="w-3.5 h-3.5 text-[#187B62] dark:text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )
                    }
                    onClick={() => void handleCopyRevision()}
                    className="!min-h-[34px] !px-2.5 !py-1 !text-[11px] !rounded-[9px]"
                  >
                    {copiedRevision ? 'Copied' : 'Copy'}
                  </SecondaryButton>
                  <SecondaryButton
                    leftIcon={<Download className="w-3.5 h-3.5" />}
                    onClick={downloadPDF}
                    className="!min-h-[34px] !px-2.5 !py-1 !text-[11px] !rounded-[9px]"
                  >
                    PDF
                  </SecondaryButton>
                </div>
              </div>
              <div
                ref={contentRef}
                className="prose prose-sm prose-blue dark:prose-invert max-w-none text-[#172033] dark:text-slate-200 prose-headings:font-display prose-headings:text-[#172033] dark:prose-headings:text-white"
              >
                <MathContent>{revisionContent}</MathContent>
              </div>
            </motion.div>
          )}
        </div>

        {/* Right: Previous Study Materials */}
        <aside className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[16px] sm:p-[18px] shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-3">
          <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white">
            Previous study materials
          </h2>
          {notes.length === 0 ? (
            <p className="text-[11px] text-[#748097] dark:text-slate-400 leading-relaxed">
              Notes, summaries, and solved problems from your library will appear here for quick revision scheduling.
            </p>
          ) : (
            <div className="space-y-2">
              {notes.slice(0, 6).map((note) => (
                <div
                  key={note.id}
                  className="p-2.5 rounded-[11px] border border-[#EDF0F5] dark:border-[#24324D] space-y-2"
                >
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-[#172033] dark:text-slate-100 truncate">
                      {note.title}
                    </p>
                    <p className="text-[9px] text-[#748097] dark:text-slate-400">
                      {note.folder} · {formatHistoryTimestamp(note.date)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => scheduleFromNote(note.id, note.title, note.folder)}
                      className="flex-1 py-1 px-2 rounded-[8px] bg-[#EDF2FF] dark:bg-[#1D325E] text-[#315FE8] dark:text-blue-300 text-[10px] font-bold"
                    >
                      + Add to plan
                    </button>
                    {onOpenNote && (
                      <button
                        type="button"
                        onClick={() => onOpenNote(note.id)}
                        className="py-1 px-2 rounded-[8px] border border-[#E7EBF3] dark:border-[#24324D] text-[10px] font-bold text-[#566177] dark:text-slate-300 inline-flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Open
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
