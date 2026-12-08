import React, { useMemo, useRef, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  Download,
  HelpCircle,
  MessageCircle,
  PlayCircle,
  Plus,
  RotateCcw,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import html2pdf from 'html2pdf.js';
import { generateStructuredQuestions, chatWithSummary, formatGeminiErrorMessage } from '../lib/gemini';
import { prepareImageDataUrl } from '../lib/imageUtils';
import { normalizeComparableAnswer } from '../lib/mathText';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useStore } from '../store/useStore';
import {
  deriveHistoryTitle,
  formatStructuredQuestionsMarkdown,
} from '../lib/historyUtils';
import { MathContent } from './MathContent';
import { PageHeader } from './ui/Typography';
import { SourceWorkspace, SourceInputType } from './ui/SourceWorkspace';
import { InputField, SelectField } from './ui/InputField';
import { SecondaryButton } from './ui/Button';
import { EmptyState } from './ui/EmptyState';
import { ErrorBanner } from './ErrorBanner';
import { cn } from '../lib/utils';

interface Question {
  id: string;
  text: string;
  options?: string[];
  answer: string;
  explanation: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  topic: string;
  subject?: string;
}

interface Category {
  id: string;
  title: string;
  questions: Question[];
}

interface StructuredData {
  categories: Category[];
}

interface QuestionGeneratorProps {
  onStartPractice?: () => void;
}

const SAVED_Q_STORAGE_KEY = 'pro-saved-questions';

const CURATED_QUESTIONS: Question[] = [
  {
    id: 'curated-001',
    subject: 'Mathematics',
    topic: 'Trigonometry · 1 mark',
    difficulty: 'Medium',
    text: 'If $\\sin\\theta = \\frac{3}{5}$ and $\\theta$ is acute, find the value of $\\cos\\theta$.',
    answer: '$\\frac{4}{5}$',
    explanation: 'Using $\\sin^2\\theta + \\cos^2\\theta = 1$, $\\cos^2\\theta = 1 - \\frac{9}{25} = \\frac{16}{25}$. Since $\\theta$ is acute, $\\cos\\theta = \\frac{4}{5}$.',
  },
  {
    id: 'curated-002',
    subject: 'Physical Science',
    topic: 'Current electricity · 2 marks',
    difficulty: 'Easy',
    text: "State Ohm's law and write its mathematical expression.",
    answer: '$V = IR$',
    explanation: 'At constant temperature and physical conditions, current through a conductor is directly proportional to the potential difference across its ends: $V = IR$.',
  },
  {
    id: 'curated-003',
    subject: 'Life Science',
    topic: 'Control & coordination · 1 mark',
    difficulty: 'Medium',
    text: 'What is the structural and functional unit of the nervous system?',
    answer: 'Neuron',
    explanation: 'A neuron (nerve cell) receives stimuli and conducts electrical impulses throughout the nervous system.',
  },
  {
    id: 'curated-004',
    subject: 'History',
    topic: 'National movement · 2 marks',
    difficulty: 'Easy',
    text: 'What is meant by the Swadeshi movement?',
    answer: 'Encouraged locally made goods & boycott of foreign goods',
    explanation: 'Launched following the 1905 Partition of Bengal, the Swadeshi movement promoted indigenous industries, national education, and the boycott of imported British goods.',
  },
  {
    id: 'curated-005',
    subject: 'Mathematics',
    topic: 'Quadratic Equations · 2 marks',
    difficulty: 'Medium',
    text: 'Find the discriminant of $2x^2 - 5x + 3 = 0$ and state the nature of its roots.',
    answer: '$D = 1$, real and distinct roots',
    explanation: 'Discriminant $D = b^2 - 4ac = (-5)^2 - 4(2)(3) = 25 - 24 = 1 > 0$, so the equation has two real and unequal roots.',
  },
];

function loadSavedQuestionIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(SAVED_Q_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((v): v is string => typeof v === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

export function QuestionGenerator({ onStartPractice }: QuestionGeneratorProps) {
  const addNote = useStore((state) => state.addNote);
  const recordStudyActivity = useStore((state) => state.recordStudyActivity);
  const historyEntryIdRef = useRef<string | null>(null);

  const [showGenerator, setShowGenerator] = useState(false);
  const [subject, setSubject] = useState('Mathematics');
  const [chapterInput, setChapterInput] = useState('');
  const [inputType, setInputType] = useState<SourceInputType>('text');
  const [text, setText] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isGeneratingMore, setIsGeneratingMore] = useState(false);
  const [data, setData] = useState<StructuredData | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [simplerExplanations, setSimplerExplanations] = useState<Record<string, string>>({});
  const [loadingSimplerId, setLoadingSimplerId] = useState<string | null>(null);
  const isOnline = useOnlineStatus();

  const [searchQuery, setSearchQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState<string>('All');
  const [activeDifficulty, setActiveDifficulty] = useState<'All' | 'Easy' | 'Medium' | 'Hard' | 'Saved'>('All');
  const [activeCategoryId, setActiveCategoryId] = useState<string>('ALL');
  const [expandedQuestion, setExpandedQuestion] = useState<string | null>(null);
  const [savedQuestions, setSavedQuestions] = useState<Set<string>>(() => loadSavedQuestionIds());

  const downloadPDF = () => {
    if (!data) return;

    const container = document.createElement('div');
    container.style.padding = '40px';
    container.style.fontFamily = 'system-ui, -apple-system, sans-serif';
    container.style.color = '#172033';
    container.style.maxWidth = '800px';
    container.style.margin = '0 auto';

    const titleEl = document.createElement('h1');
    titleEl.style.fontSize = '26px';
    titleEl.style.fontWeight = '800';
    titleEl.style.marginBottom = '24px';
    titleEl.textContent = `${subject}${chapterInput.trim() ? ` — ${chapterInput.trim()}` : ''} Question Bank`;
    container.appendChild(titleEl);

    data.categories.forEach((category) => {
      const catHeading = document.createElement('h2');
      catHeading.style.fontSize = '18px';
      catHeading.style.fontWeight = '700';
      catHeading.style.marginTop = '28px';
      catHeading.style.marginBottom = '14px';
      catHeading.textContent = category.title;
      container.appendChild(catHeading);

      category.questions.forEach((q, index) => {
        const block = document.createElement('div');
        block.style.marginBottom = '20px';
        block.style.pageBreakInside = 'avoid';

        const questionP = document.createElement('p');
        questionP.style.fontWeight = '600';
        questionP.style.marginBottom = '8px';
        questionP.innerHTML = renderToStaticMarkup(
          <>
            {`Q${index + 1}: `}
            <MathContent variant="inline">{q.text}</MathContent>
          </>
        );
        block.appendChild(questionP);

        if (q.options && q.options.length > 0) {
          const list = document.createElement('ul');
          list.style.marginBottom = '10px';
          list.style.paddingLeft = '20px';
          q.options.forEach((opt) => {
            const li = document.createElement('li');
            li.innerHTML = renderToStaticMarkup(<MathContent variant="inline">{opt}</MathContent>);
            list.appendChild(li);
          });
          block.appendChild(list);
        }

        const ansP = document.createElement('p');
        ansP.style.color = '#187B62';
        ansP.innerHTML = renderToStaticMarkup(
          <>
            <strong>Answer: </strong>
            <MathContent variant="inline">{q.answer}</MathContent>
          </>
        );
        block.appendChild(ansP);
        container.appendChild(block);
      });
    });

    html2pdf()
      .set({
        margin: 0.5,
        filename: 'question_bank.pdf',
        image: { type: 'jpeg' as const, quality: 0.98 },
        html2canvas: { scale: 2 },
        jsPDF: { unit: 'in' as const, format: 'letter', orientation: 'portrait' as const },
      })
      .from(container)
      .save();
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMessage(null);
    try {
      const prepared = await prepareImageDataUrl(file);
      setImageUrl(prepared);
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to load the selected image.'
      );
    }
  };

  const buildGenerationPrompt = (extra = '') => {
    const parts = [
      `Subject: ${subject}.`,
      chapterInput.trim() ? `Chapter / Topic: ${chapterInput.trim()}.` : '',
      text.trim(),
      extra,
    ].filter(Boolean);
    return parts.join('\n\n');
  };

  const handleGenerate = async (overrideSubject?: string, overrideChapter?: string) => {
    const effectiveSubject = overrideSubject ?? subject;
    const effectiveChapter = overrideChapter ?? chapterInput;
    if (!text.trim() && !effectiveChapter.trim() && !imageUrl) return;
    if (!isOnline) {
      setErrorMessage('Question Bank generation requires an internet connection.');
      return;
    }

    setErrorMessage(null);
    setIsProcessing(true);
    try {
      const prompt = [
        `Subject: ${effectiveSubject}.`,
        effectiveChapter.trim() ? `Chapter / Topic: ${effectiveChapter.trim()}.` : '',
        text.trim(),
      ]
        .filter(Boolean)
        .join('\n\n');
      const result = await generateStructuredQuestions(prompt, imageUrl || undefined);
      if (result) {
        try {
          const parsed = JSON.parse(result) as StructuredData;
          setData(parsed);
          setActiveCategoryId('ALL');
          setActiveDifficulty('All');
          setSearchQuery('');
          setShowGenerator(false);

          const markdown = formatStructuredQuestionsMarkdown(parsed.categories);
          if (markdown) {
            const entryId = `qbank-${Date.now()}`;
            historyEntryIdRef.current = entryId;
            const firstTopic = parsed.categories[0]?.questions[0]?.topic || effectiveChapter.trim();
            addNote({
              id: entryId,
              title: deriveHistoryTitle(
                effectiveChapter.trim() || text,
                firstTopic ? `# ${firstTopic}` : '',
                `${effectiveSubject} Question Bank`
              ),
              originalText: text.trim() || effectiveChapter.trim() || 'Uploaded topic image',
              summary: markdown,
              date: new Date().toISOString(),
              folder: effectiveSubject,
              origin: 'questions',
              originDetail: effectiveChapter.trim()
                ? `${effectiveSubject} · ${effectiveChapter.trim()}`
                : 'Question Bank',
              syncSource: 'online',
            });
            recordStudyActivity(1);
          }
        } catch (parseError) {
          console.error('JSON Parse Error:', parseError, 'Raw Result:', result);
          setErrorMessage(
            'The AI generated an invalid response. Please try focusing on one chapter or shorter source text.'
          );
        }
      }
    } catch (error: unknown) {
      console.error('Generation failed:', error);
      setErrorMessage(
        formatGeminiErrorMessage(error, 'Failed to generate questions. Please try again.')
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleExplainSimpler = async (q: Question) => {
    if (!isOnline) {
      setSimplerExplanations((prev) => ({
        ...prev,
        [q.id]: 'Internet connection required to generate a simpler explanation.',
      }));
      return;
    }
    setLoadingSimplerId(q.id);
    try {
      const reply = await chatWithSummary(
        `Question: ${q.text}\nAnswer: ${q.answer}\nExplanation: ${q.explanation}`,
        'Explain this question and answer in very simple, beginner-friendly terms in 2-4 sentences.'
      );
      setSimplerExplanations((prev) => ({ ...prev, [q.id]: reply }));
    } catch {
      setSimplerExplanations((prev) => ({
        ...prev,
        [q.id]: 'Could not simplify right now. Please try again.',
      }));
    } finally {
      setLoadingSimplerId(null);
    }
  };

  const handleGenerateMore = async () => {
    if (!isOnline || isGeneratingMore || (!text.trim() && !chapterInput.trim() && !imageUrl)) return;
    setIsGeneratingMore(true);
    setErrorMessage(null);
    try {
      const prompt = buildGenerationPrompt(
        'Generate a fresh set of additional unique questions different from earlier ones.'
      );
      const result = await generateStructuredQuestions(prompt, imageUrl || undefined);
      if (result) {
        const parsed = JSON.parse(result) as StructuredData;
        setData((prev) => {
          const nextData = !prev
            ? parsed
            : {
                categories: prev.categories.map((cat) => {
                  const incoming = parsed.categories.find(
                    (c) => c.id === cat.id || c.title === cat.title
                  );
                  if (!incoming) return cat;
                  const stamped = incoming.questions.map((q, idx) => ({
                    ...q,
                    id: `${q.id}-more-${Date.now()}-${idx}`,
                  }));
                  return { ...cat, questions: [...cat.questions, ...stamped] };
                }),
              };
          const markdown = formatStructuredQuestionsMarkdown(nextData.categories);
          if (markdown && historyEntryIdRef.current) {
            addNote({
              id: historyEntryIdRef.current,
              title: deriveHistoryTitle(chapterInput.trim() || text, '', `${subject} Question Bank`),
              originalText: text.trim() || chapterInput.trim() || 'Uploaded topic image',
              summary: markdown,
              date: new Date().toISOString(),
              folder: subject,
              origin: 'questions',
              originDetail: 'Question Bank',
              syncSource: 'online',
            });
          }
          return nextData;
        });
      }
    } catch (error: unknown) {
      setErrorMessage(
        formatGeminiErrorMessage(error, 'Failed to generate additional questions. Please try again.')
      );
    } finally {
      setIsGeneratingMore(false);
    }
  };

  const toggleSave = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSavedQuestions((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      try {
        window.localStorage.setItem(SAVED_Q_STORAGE_KEY, JSON.stringify(Array.from(next)));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const displayQuestions = useMemo(() => {
    if (data) {
      const list: Array<{ q: Question; categoryId: string; badgeTitle: string }> = [];
      for (const cat of data.categories) {
        for (const q of cat.questions) {
          list.push({ q, categoryId: cat.id, badgeTitle: cat.title });
        }
      }
      return list;
    }
    return CURATED_QUESTIONS.map((q) => ({
      q,
      categoryId: q.subject || 'General',
      badgeTitle: q.subject || 'General',
    }));
  }, [data]);

  const filteredQuestions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return displayQuestions.filter(({ q, categoryId, badgeTitle }) => {
      if (data) {
        if (activeCategoryId !== 'ALL' && categoryId !== activeCategoryId) return false;
      } else if (subjectFilter !== 'All' && badgeTitle !== subjectFilter) {
        return false;
      }
      if (activeDifficulty === 'Saved' && !savedQuestions.has(q.id)) return false;
      if (
        activeDifficulty !== 'All' &&
        activeDifficulty !== 'Saved' &&
        q.difficulty !== activeDifficulty
      ) {
        return false;
      }
      if (query) {
        const hay = `${q.text} ${q.topic} ${q.answer} ${badgeTitle}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }, [displayQuestions, data, activeCategoryId, subjectFilter, activeDifficulty, savedQuestions, searchQuery]);

  const subjectChipClass = (label: string) => {
    if (label === 'Physical Science') {
      return 'bg-[#E8F5F6] text-[#267F87] dark:bg-teal-500/15 dark:text-teal-300';
    }
    if (label === 'Life Science') {
      return 'bg-[#E9F6F1] text-[#187B62] dark:bg-emerald-500/15 dark:text-emerald-300';
    }
    if (label === 'History') {
      return 'bg-[#FFF4E7] text-[#C27A25] dark:bg-amber-500/15 dark:text-amber-300';
    }
    return 'bg-[#EDF2FF] text-[#315FE8] dark:bg-blue-500/15 dark:text-blue-300';
  };

  return (
    <div className="max-w-[1480px] mx-auto px-[14px] py-[18px] md:px-[24px] lg:px-[31px] md:py-[28px] space-y-[18px]">
      <PageHeader
        eyebrow="Prepare with purpose"
        title="Question bank"
        description="Find topic-wise questions and check the answer when you're ready."
        actions={
          <div className="flex items-center gap-[8px]">
            {data && (
              <button
                type="button"
                onClick={downloadPDF}
                className="hidden sm:inline-flex items-center gap-1.5 min-h-[36px] px-[13px] rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[#4F5B72] dark:text-slate-200 text-[11px] font-bold"
              >
                <Download className="w-3.5 h-3.5" />
                PDF
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowGenerator((prev) => !prev)}
              className="hidden sm:inline-flex items-center gap-1.5 min-h-[36px] px-[13px] rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[#4F5B72] dark:text-slate-200 text-[11px] font-bold hover:border-[#C3CDE0]"
            >
              {showGenerator ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              <span>{showGenerator ? 'Close generator' : 'Generate AI set'}</span>
            </button>
            {onStartPractice && (
              <button
                type="button"
                onClick={onStartPractice}
                className="inline-flex items-center justify-center gap-1.5 min-h-[33px] sm:min-h-[36px] px-[10px] sm:px-[13px] py-[8px] sm:py-[9px] rounded-[10px] bg-[#315FE8] hover:bg-[#2448C7] text-white text-[9px] sm:text-[11px] font-bold shadow-[0_5px_13px_rgba(49,95,232,0.22)] transition-colors"
              >
                <span>Start practice</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_245px] gap-[15px] items-start">
        {/* Left: Filters, Optional Generator, Search & Q Cards */}
        <div className="space-y-[12px] min-w-0">
          {/* Subject / Category Filter Pills matching pro_app_ui .filters */}
          <div className="flex flex-wrap items-center gap-[7px] print:hidden">
            {data ? (
              <>
                <button
                  type="button"
                  onClick={() => setActiveCategoryId('ALL')}
                  className={cn(
                    'px-[11px] py-[7px] rounded-[20px] text-[9px] font-bold border transition-colors',
                    activeCategoryId === 'ALL'
                      ? 'bg-[#111B32] border-[#111B32] text-white dark:bg-[#315FE8] dark:border-[#315FE8]'
                      : 'bg-white dark:bg-[#131C31] border-[#E7EBF3] dark:border-[#24324D] text-[#68758B] dark:text-slate-300'
                  )}
                >
                  All types ({displayQuestions.length})
                </button>
                {data.categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveCategoryId(cat.id)}
                    className={cn(
                      'px-[11px] py-[7px] rounded-[20px] text-[9px] font-bold border transition-colors',
                      activeCategoryId === cat.id
                        ? 'bg-[#111B32] border-[#111B32] text-white dark:bg-[#315FE8] dark:border-[#315FE8]'
                        : 'bg-white dark:bg-[#131C31] border-[#E7EBF3] dark:border-[#24324D] text-[#68758B] dark:text-slate-300'
                    )}
                  >
                    {cat.title} ({cat.questions.length})
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setData(null)}
                  className="ml-auto px-[10px] py-[6px] rounded-[20px] text-[9px] font-bold bg-[#EDF2FF] text-[#315FE8]"
                >
                  All subjects
                </button>
              </>
            ) : (
              ['All', 'Mathematics', 'Physical Science', 'Life Science', 'History'].map((subj) => (
                <button
                  key={subj}
                  type="button"
                  onClick={() => setSubjectFilter(subj)}
                  className={cn(
                    'px-[11px] py-[7px] rounded-[20px] text-[9px] font-bold border transition-colors',
                    subjectFilter === subj
                      ? 'bg-[#111B32] border-[#111B32] text-white dark:bg-[#315FE8] dark:border-[#315FE8]'
                      : 'bg-white dark:bg-[#131C31] border-[#E7EBF3] dark:border-[#24324D] text-[#68758B] dark:text-slate-300'
                  )}
                >
                  {subj === 'All' ? 'All subjects' : subj}
                </button>
              ))
            )}
          </div>

          {/* Expandable AI Generator Panel */}
          {showGenerator && (
            <div className="bg-white dark:bg-[#131C31] border border-[#C7D4F8] dark:border-[#3B82F6]/40 rounded-[18px] p-[16px] shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-3 print:hidden">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white">
                  Generate chapter questions with AI
                </h2>
                <button
                  type="button"
                  onClick={() => setShowGenerator(false)}
                  aria-label="Close generator"
                  className="p-1 text-[#748097] hover:text-[#172033]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <SelectField
                  label="Subject"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                >
                  <option value="Mathematics">Mathematics</option>
                  <option value="Physical Science">Physical Science</option>
                  <option value="Life Science">Life Science</option>
                  <option value="History">History</option>
                  <option value="Geography">Geography</option>
                  <option value="Bengali">Bengali</option>
                  <option value="English">English</option>
                </SelectField>
                <InputField
                  label="Chapter / Topic"
                  value={chapterInput}
                  onChange={(e) => setChapterInput(e.target.value)}
                  placeholder="e.g. Trigonometry or Ohm's Law"
                />
              </div>
              <SourceWorkspace
                inputType={inputType}
                onInputTypeChange={(next) => setInputType(next === 'image' ? 'image' : 'text')}
                textLabel="Topic or notes"
                textValue={text}
                onTextChange={setText}
                textPlaceholder="Paste notes or specify subtopics to generate MCQs, VSA, SA & LA questions..."
                imageUrl={imageUrl}
                onImageFile={handleImageUpload}
                onClearImage={() => setImageUrl('')}
                imageContextPlaceholder="Optional focus instructions..."
                onSubmit={() => void handleGenerate()}
                isProcessing={isProcessing}
                canSubmit={Boolean(text.trim() || chapterInput.trim() || imageUrl)}
                isOnline={isOnline}
                offlineNotice="Offline — connect to generate."
                submitLabel="Generate question bank"
                loadingLabel="Generating questions..."
                submitIcon={<Sparkles className="w-4 h-4" />}
                errorMessage={errorMessage}
                layoutIdPrefix="question-generator"
              />
            </div>
          )}

          {/* Search Box Card matching pro_app_ui */}
          <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[14px] sm:p-[18px] shadow-[0_4px_18px_rgba(25,41,74,0.045)] print:hidden">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by topic or question..."
              className="w-full border border-[#D9E0EC] dark:border-[#24324D] rounded-[10px] bg-white dark:bg-[#0E1628] px-[11px] py-[10px] text-[11px] text-[#172033] dark:text-slate-100 placeholder:text-[#94A3B8] outline-none focus:border-[#315FE8]"
            />
          </div>

          {errorMessage && !showGenerator && <ErrorBanner message={errorMessage} />}

          {/* Question List */}
          {filteredQuestions.length === 0 ? (
            <EmptyState
              icon={<HelpCircle className="w-6 h-6" />}
              title="No matching questions"
              description="Try clearing your search or switching subject filters."
              action={
                <SecondaryButton
                  onClick={() => {
                    setSearchQuery('');
                    setSubjectFilter('All');
                    setActiveDifficulty('All');
                    setActiveCategoryId('ALL');
                  }}
                >
                  Reset Filters
                </SecondaryButton>
              }
            />
          ) : (
            <div className="grid gap-[9px]">
              {filteredQuestions.map(({ q, badgeTitle }, idx) => {
                const isOpen = expandedQuestion === q.id;
                const isSaved = savedQuestions.has(q.id);
                const diffBadge =
                  q.difficulty === 'Easy'
                    ? 'bg-[#E9F6F1] text-[#187B62] dark:bg-emerald-500/15 dark:text-emerald-300'
                    : q.difficulty === 'Medium'
                      ? 'bg-[#FFF4E7] text-[#C27A25] dark:bg-amber-500/15 dark:text-amber-300'
                      : 'bg-[#FFF0F2] text-[#C94D5B] dark:bg-rose-500/15 dark:text-rose-300';

                return (
                  <article
                    key={q.id}
                    className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[14px] p-[12px] sm:px-[15px] sm:py-[14px]"
                  >
                    <div className="flex items-center gap-[7px] flex-wrap mb-[7px]">
                      <span className="text-[9px] font-extrabold text-[#9AA4B4] tabular-nums">
                        Q. {String(idx + 1).padStart(3, '0')}
                      </span>
                      <span className={cn('inline-flex items-center rounded-[20px] px-[8px] py-[4px] text-[9px] font-extrabold', subjectChipClass(badgeTitle))}>
                        {badgeTitle}
                      </span>
                      <span className={cn('inline-flex items-center rounded-[20px] px-[8px] py-[4px] text-[9px] font-extrabold', diffBadge)}>
                        {q.difficulty}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => toggleSave(q.id, e)}
                        aria-label={isSaved ? 'Remove bookmark' : 'Bookmark question'}
                        className="ml-auto text-[#748097] hover:text-[#315FE8] dark:hover:text-blue-400 p-1 rounded"
                      >
                        {isSaved ? (
                          <BookmarkCheck className="w-3.5 h-3.5 text-[#187B62] dark:text-emerald-400" />
                        ) : (
                          <Bookmark className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>

                    <h3 className="text-[10px] sm:text-[11px] font-bold text-[#172033] dark:text-slate-100 leading-[1.55] mb-[9px]">
                      <MathContent variant="inline">{q.text}</MathContent>
                    </h3>

                    {q.options && q.options.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mb-[9px]">
                        {q.options.map((opt, oIdx) => {
                          const letterMatch = q.answer.trim().match(/^([A-Da-d])(?:[.)])?$/);
                          const isCorrect =
                            isOpen &&
                            (opt === q.answer ||
                              `${String.fromCharCode(65 + oIdx)}. ${opt}` === q.answer ||
                              normalizeComparableAnswer(opt) === normalizeComparableAnswer(q.answer) ||
                              Boolean(
                                letterMatch &&
                                  letterMatch[1].toUpperCase() === String.fromCharCode(65 + oIdx)
                              ));
                          return (
                            <div
                              key={oIdx}
                              className={cn(
                                'px-2.5 py-1.5 rounded-[9px] border text-[10px] flex items-center justify-between gap-2',
                                isCorrect
                                  ? 'bg-[#E9F6F1] dark:bg-emerald-500/15 border-[#86EFAC] dark:border-emerald-500/40 text-[#187B62] dark:text-emerald-200 font-bold'
                                  : 'bg-[#FAFBFD] dark:bg-[#0E1628] border-[#E7EBF3] dark:border-[#24324D] text-[#566177] dark:text-slate-300'
                              )}
                            >
                              <span>
                                <strong className="mr-1">{String.fromCharCode(65 + oIdx)}.</strong>
                                <MathContent variant="inline">{opt}</MathContent>
                              </span>
                              {isCorrect && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex items-center gap-[8px]">
                      <span className="text-[9px] text-[#748097] dark:text-slate-400 truncate">
                        <MathContent variant="inline">{q.topic}</MathContent>
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandedQuestion(isOpen ? null : q.id)}
                        className="ml-auto text-[9px] font-extrabold text-[#315FE8] dark:text-blue-400 hover:underline shrink-0"
                      >
                        {isOpen ? 'Hide answer −' : 'Show answer +'}
                      </button>
                    </div>

                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.18 }}
                          className="overflow-hidden"
                        >
                          <div className="mt-[10px] rounded-[0_9px_9px_0] border-l-[3px] border-[#315FE8] bg-[#F7F9FD] dark:bg-[#0E1628] px-[12px] py-[10px] space-y-2 text-[10px] text-[#59667C] dark:text-slate-200">
                            <div>
                              <b className="text-[#27354E] dark:text-white">Answer: </b>
                              <MathContent variant="inline">{q.answer}</MathContent>
                            </div>
                            {q.explanation && (
                              <div>
                                <MathContent>{q.explanation}</MathContent>
                              </div>
                            )}
                            {simplerExplanations[q.id] && (
                              <div className="p-2.5 rounded-lg bg-[#E9F6F1] dark:bg-emerald-500/15 text-[#187B62] dark:text-emerald-200">
                                <b className="block mb-0.5">Simpler explanation:</b>
                                <MathContent>{simplerExplanations[q.id]}</MathContent>
                              </div>
                            )}
                            <div className="flex flex-wrap items-center gap-2 pt-1 print:hidden">
                              <button
                                type="button"
                                onClick={() => void handleExplainSimpler(q)}
                                disabled={loadingSimplerId === q.id}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] text-[10px] font-bold text-[#172033] dark:text-slate-200"
                              >
                                <MessageCircle className="w-3 h-3" />
                                {loadingSimplerId === q.id ? 'Simplifying...' : 'Explain simpler'}
                              </button>
                              {onStartPractice && (
                                <button
                                  type="button"
                                  onClick={onStartPractice}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#EDF2FF] dark:bg-[#1D325E] text-[10px] font-bold text-[#315FE8] dark:text-blue-300"
                                >
                                  <PlayCircle className="w-3 h-3" />
                                  Practice
                                </button>
                              )}
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Aside matching pro_app_ui q-sidebar */}
        <aside className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[14px] sm:p-[18px] shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-[14px]">
          <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white tracking-[-0.25px]">
            Your question bank
          </h2>
          <div className="grid grid-cols-2 gap-[9px]">
            <div className="rounded-[12px] border border-[#E7EBF3] dark:border-[#24324D] p-[12px]">
              <b className="block font-display text-[20px] tracking-[-0.7px] font-extrabold text-[#172033] dark:text-white tabular-nums">
                {displayQuestions.length}
              </b>
              <span className="text-[9px] text-[#748097] dark:text-slate-400">
                {data ? 'Generated' : 'Sample questions'}
              </span>
            </div>
            <div className="rounded-[12px] border border-[#E7EBF3] dark:border-[#24324D] p-[12px]">
              <b className="block font-display text-[20px] tracking-[-0.7px] font-extrabold text-[#172033] dark:text-white tabular-nums">
                {data ? savedQuestions.size : 4}
              </b>
              <span className="text-[9px] text-[#748097] dark:text-slate-400">
                {data ? 'Saved' : 'Subjects'}
              </span>
            </div>
          </div>

          <div>
            <h3 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white tracking-[-0.25px] mb-[10px]">
              Suggested focus
            </h3>
            <button
              type="button"
              onClick={() => {
                setSubject('Mathematics');
                setChapterInput('Trigonometric Ratios & Identities');
                setText('Trigonometric ratios, identities, and complementary angles');
                setShowGenerator(true);
              }}
              className="w-full text-left flex items-center gap-[11px] p-[11px] rounded-[12px] border border-[#EDF0F5] dark:border-[#22304B] hover:border-[#C7D4F8] transition-colors"
            >
              <div className="w-[35px] h-[35px] rounded-[10px] bg-[#EDF1FF] dark:bg-blue-500/15 text-[#4863D3] dark:text-blue-300 grid place-items-center font-display font-extrabold text-[10px] shrink-0">
                M
              </div>
              <div className="min-w-0">
                <b className="block text-[11px] font-bold text-[#172033] dark:text-slate-100 truncate">
                  Trigonometry
                </b>
                <span className="block text-[9px] text-[#748097] dark:text-slate-400">
                  Generate chapter questions →
                </span>
              </div>
            </button>
            <p className="text-[10px] text-[#748097] dark:text-slate-400 leading-[1.6] mt-[10px]">
              Try answering before revealing the solution. This helps you check what you actually remember.
            </p>
          </div>

          <div className="space-y-2 pt-1 print:hidden">
            {data ? (
              <>
                <SecondaryButton
                  onClick={handleGenerateMore}
                  disabled={isGeneratingMore || !isOnline}
                  leftIcon={
                    !isOnline ? (
                      <WifiOff className="w-3.5 h-3.5 text-[#C27A25]" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-[#315FE8]" />
                    )
                  }
                  className="w-full !min-h-[36px] !rounded-[10px] !text-[11px] !font-bold"
                >
                  {isGeneratingMore ? 'Adding...' : 'More questions'}
                </SecondaryButton>
                <SecondaryButton
                  onClick={() => {
                    setData(null);
                    setShowGenerator(true);
                  }}
                  leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                  className="w-full !min-h-[36px] !rounded-[10px] !text-[11px] !font-bold"
                >
                  New AI topic
                </SecondaryButton>
              </>
            ) : (
              <SecondaryButton
                onClick={() => setShowGenerator((prev) => !prev)}
                leftIcon={<Sparkles className="w-3.5 h-3.5 text-[#315FE8]" />}
                className="w-full !min-h-[36px] !rounded-[10px] !text-[11px] !font-bold"
              >
                {showGenerator ? 'Hide AI generator' : 'Generate AI questions'}
              </SecondaryButton>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
