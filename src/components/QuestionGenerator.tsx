import React, { useState, useRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { motion, AnimatePresence } from 'motion/react';
import {
  Search,
  ChevronDown,
  ChevronUp,
  Bookmark,
  BookmarkCheck,
  MessageCircle,
  PlayCircle,
  Sparkles,
  List,
  AlignLeft,
  AlignJustify,
  Type,
  CheckCircle2,
  Download,
  WifiOff,
  RotateCcw,
} from 'lucide-react';
import { generateStructuredQuestions, chatWithSummary, formatGeminiErrorMessage } from '../lib/gemini';
import { prepareImageDataUrl } from '../lib/imageUtils';
import { normalizeComparableAnswer } from '../lib/mathText';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import html2pdf from 'html2pdf.js';
import { MathContent } from './MathContent';
import { PageHeader } from './ui/Typography';
import { SourceWorkspace, SourceInputType } from './ui/SourceWorkspace';
import { Surface } from './ui/Surface';
import { InputField } from './ui/InputField';
import { SegmentedControl } from './ui/SegmentedControl';
import { PrimaryButton, SecondaryButton } from './ui/Button';
import { StatusPill } from './ui/StatusIndicator';
import { EmptyState } from './ui/EmptyState';
import { ErrorBanner } from './ErrorBanner';
import { useStore } from '../store/useStore';
import {
  deriveHistoryTitle,
  formatStructuredQuestionsMarkdown,
} from '../lib/historyUtils';

interface Question {
  id: string;
  text: string;
  options?: string[];
  answer: string;
  explanation: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  topic: string;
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

export function QuestionGenerator({ onStartPractice }: QuestionGeneratorProps) {
  const addNote = useStore((state) => state.addNote);
  const recordStudyActivity = useStore((state) => state.recordStudyActivity);
  const historyEntryIdRef = useRef<string | null>(null);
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
  const [activeFilter, setActiveFilter] = useState<'All' | 'Easy' | 'Medium' | 'Hard'>('All');
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
  const [expandedQuestion, setExpandedQuestion] = useState<string | null>(null);
  const [savedQuestions, setSavedQuestions] = useState<Set<string>>(new Set());

  const contentRef = useRef<HTMLDivElement>(null);

  const downloadPDF = () => {
    if (!data) return;

    const container = document.createElement('div');
    container.style.padding = '40px';
    container.style.fontFamily = 'system-ui, -apple-system, sans-serif';
    container.style.color = '#1f2937';
    container.style.maxWidth = '800px';
    container.style.margin = '0 auto';

    const titleEl = document.createElement('h1');
    titleEl.style.fontSize = '32px';
    titleEl.style.fontWeight = '800';
    titleEl.style.marginBottom = '32px';
    titleEl.style.color = '#374151';
    titleEl.textContent = 'Study Notes';
    container.appendChild(titleEl);

    data.categories.forEach((category) => {
      const catHeading = document.createElement('h2');
      catHeading.style.fontSize = '24px';
      catHeading.style.fontWeight = '700';
      catHeading.style.marginTop = '40px';
      catHeading.style.marginBottom = '20px';
      catHeading.style.color = '#374151';
      catHeading.textContent = category.title;
      container.appendChild(catHeading);

      category.questions.forEach((q, index) => {
        let marks = '';
        const catTitle = category.title.toLowerCase();
        if (catTitle.includes('multiple choice') || category.id.includes('mcq')) {
          marks = '[1 Mark] ';
        } else if (catTitle.includes('very short') || category.id.includes('vsa')) {
          marks = '[1 Mark] ';
        } else if (catTitle.includes('short') || category.id.includes('sa')) {
          marks = '[2 Marks] ';
        } else if (catTitle.includes('long') || category.id.includes('la')) {
          marks = '[5 Marks] ';
        } else {
          if (q.difficulty === 'Easy') marks = '[1 Mark] ';
          else if (q.difficulty === 'Medium') marks = '[2 Marks] ';
          else if (q.difficulty === 'Hard') marks = '[5 Marks] ';
        }

        const block = document.createElement('div');
        block.style.marginBottom = '28px';
        block.style.pageBreakInside = 'avoid';

        const questionP = document.createElement('p');
        questionP.style.fontWeight = '600';
        questionP.style.marginBottom = '12px';
        questionP.style.fontSize = '16px';
        questionP.style.lineHeight = '1.5';
        questionP.style.color = '#374151';
        questionP.innerHTML = renderToStaticMarkup(
          <>
            {`Q${index + 1}: ${marks}`}
            <MathContent variant="inline">{q.text}</MathContent>
          </>
        );
        block.appendChild(questionP);

        if (q.options && q.options.length > 0) {
          const list = document.createElement('ul');
          list.style.marginBottom = '16px';
          list.style.paddingLeft = '24px';
          list.style.listStyleType = 'disc';
          list.style.lineHeight = '1.6';
          list.style.color = '#374151';
          q.options.forEach((opt) => {
            const li = document.createElement('li');
            li.style.marginBottom = '6px';
            li.innerHTML = renderToStaticMarkup(<MathContent variant="inline">{opt}</MathContent>);
            list.appendChild(li);
          });
          block.appendChild(list);

          const ansLabel = document.createElement('p');
          ansLabel.style.fontStyle = 'italic';
          ansLabel.style.marginBottom = '8px';
          ansLabel.style.color = '#4b5563';
          ansLabel.textContent = 'Correct Answer:';
          block.appendChild(ansLabel);
        } else {
          const ansLabel = document.createElement('p');
          ansLabel.style.fontWeight = '700';
          ansLabel.style.marginBottom = '8px';
          ansLabel.style.color = '#374151';
          ansLabel.textContent = 'A:';
          block.appendChild(ansLabel);
        }

        container.appendChild(block);
      });
    });

    const opt = {
      margin: 0.5,
      filename: 'study_notes.pdf',
      image: { type: 'jpeg' as const, quality: 0.98 },
      html2canvas: { scale: 2 },
      jsPDF: { unit: 'in' as const, format: 'letter', orientation: 'portrait' as const },
    };

    html2pdf().set(opt).from(container).save();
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
      setErrorMessage(error instanceof Error ? error.message : 'Failed to load the selected image.');
    }
  };

  const handleGenerate = async () => {
    if (!text && !imageUrl) return;
    if (!isOnline) {
      setErrorMessage('Question Generator requires an internet connection.');
      return;
    }

    setErrorMessage(null);
    setIsProcessing(true);
    try {
      const result = await generateStructuredQuestions(text, imageUrl);
      if (result) {
        try {
          const parsed = JSON.parse(result) as StructuredData;
          setData(parsed);
          if (parsed.categories.length > 0) {
            setExpandedCategory(parsed.categories[0].id);
          }
          const markdown = formatStructuredQuestionsMarkdown(parsed.categories);
          if (markdown) {
            const entryId = `qbank-${Date.now()}`;
            historyEntryIdRef.current = entryId;
            const firstTopic = parsed.categories[0]?.questions[0]?.topic || '';
            addNote({
              id: entryId,
              title: deriveHistoryTitle(text, firstTopic ? `# ${firstTopic}` : '', 'Question Bank'),
              originalText: text.trim() || 'Uploaded topic image',
              summary: markdown,
              date: new Date().toISOString(),
              folder: 'Questions',
              origin: 'questions',
              originDetail: 'Question Bank',
              syncSource: 'online',
            });
            recordStudyActivity(1);
          }
        } catch (parseError) {
          console.error('JSON Parse Error:', parseError, 'Raw Result:', result);
          setErrorMessage(
            'The AI generated an invalid response. This often happens if you ask for too many questions at once. Try asking for fewer questions.'
          );
        }
      }
    } catch (error: unknown) {
      console.error('Generation failed:', error);
      setErrorMessage(formatGeminiErrorMessage(error, 'Failed to generate questions. Please try again.'));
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
    if (!isOnline || isGeneratingMore || (!text && !imageUrl)) return;
    setIsGeneratingMore(true);
    setErrorMessage(null);
    try {
      const result = await generateStructuredQuestions(
        `${text || 'From the uploaded image'}\n\nGenerate a fresh set of additional unique questions different from earlier ones.`,
        imageUrl
      );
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
              title: deriveHistoryTitle(text, '', 'Question Bank'),
              originalText: text.trim() || 'Uploaded topic image',
              summary: markdown,
              date: new Date().toISOString(),
              folder: 'Questions',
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
    const newSaved = new Set(savedQuestions);
    if (newSaved.has(id)) {
      newSaved.delete(id);
    } else {
      newSaved.add(id);
    }
    setSavedQuestions(newSaved);
  };

  const getCategoryIcon = (id: string) => {
    if (id.includes('mcq')) return <List className="w-4 h-4" />;
    if (id.includes('vsa')) return <Type className="w-4 h-4" />;
    if (id.includes('sa')) return <AlignLeft className="w-4 h-4" />;
    return <AlignJustify className="w-4 h-4" />;
  };

  const getDifficultyTone = (diff: string) => {
    switch (diff.toLowerCase()) {
      case 'easy':
        return 'success' as const;
      case 'medium':
        return 'warning' as const;
      case 'hard':
        return 'danger' as const;
      default:
        return 'neutral' as const;
    }
  };

  const filteredCategories =
    data?.categories
      .map((cat) => ({
        ...cat,
        questions: cat.questions.filter((q) => {
          const matchesSearch =
            q.text.toLowerCase().includes(searchQuery.toLowerCase()) ||
            q.topic.toLowerCase().includes(searchQuery.toLowerCase());
          const matchesFilter = activeFilter === 'All' || q.difficulty === activeFilter;
          return matchesSearch && matchesFilter;
        }),
      }))
      .filter((cat) => cat.questions.length > 0) || [];

  if (!data) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 md:px-8 py-4 sm:py-8 space-y-4">
        <PageHeader
          title="Question Bank"
          description="Create exam questions with answers."
        />

        <SourceWorkspace
          inputType={inputType}
          onInputTypeChange={(next) => setInputType(next === 'image' ? 'image' : 'text')}
          textLabel="Topic"
          textValue={text}
          onTextChange={setText}
          textPlaceholder="Enter a topic or paste notes..."
          imageUrl={imageUrl}
          onImageFile={handleImageUpload}
          onClearImage={() => setImageUrl('')}
          imageContextPlaceholder="Optional focus..."
          onSubmit={handleGenerate}
          isProcessing={isProcessing}
          canSubmit={Boolean(text.trim() || imageUrl)}
          isOnline={isOnline}
          offlineNotice="Offline — connect to generate."
          submitLabel="Generate"
          loadingLabel="Generating..."
          submitIcon={<Sparkles className="w-4 h-4" />}
          errorMessage={errorMessage}
          layoutIdPrefix="question-generator"
        />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 md:px-8 py-4 sm:py-8 space-y-5">
      <PageHeader
        title="Questions"
        backLabel="Back"
        onBack={() => setData(null)}
        actions={
          <>
            <SecondaryButton leftIcon={<Download className="w-4 h-4" />} onClick={downloadPDF}>
              PDF
            </SecondaryButton>
            <SecondaryButton leftIcon={<RotateCcw className="w-4 h-4" />} onClick={() => setData(null)}>
              New
            </SecondaryButton>
          </>
        }
      />

      {/* Search & Difficulty Filter Bar */}
      <Surface variant="flat" padding="sm" className="print:hidden">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex-1">
            <InputField
              type="text"
              aria-label="Search questions or topics"
              placeholder="Search questions or topics..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              leftIcon={<Search className="w-4 h-4" />}
            />
          </div>
          <SegmentedControl<'All' | 'Easy' | 'Medium' | 'Hard'>
            options={[
              { value: 'All', label: 'All' },
              { value: 'Easy', label: 'Easy' },
              { value: 'Medium', label: 'Medium' },
              { value: 'Hard', label: 'Hard' },
            ]}
            value={activeFilter}
            onChange={setActiveFilter}
            layoutId="question-difficulty-filter"
            ariaLabel="Filter by difficulty"
            size="sm"
          />
        </div>
      </Surface>

      {/* Main Content */}
      <div className="space-y-4" ref={contentRef}>
        {filteredCategories.length === 0 ? (
          <EmptyState
            icon={<Search className="w-6 h-6" />}
            title="No matching questions"
            description="Try clearing your search text or switching back to All difficulty levels."
            action={
              <SecondaryButton
                onClick={() => {
                  setSearchQuery('');
                  setActiveFilter('All');
                }}
              >
                Reset Filters
              </SecondaryButton>
            }
          />
        ) : (
          filteredCategories.map((category) => {
            const isCatExpanded = expandedCategory === category.id;
            return (
              <Surface key={category.id} variant="elevated" padding="none" className="overflow-hidden">
                <button
                  type="button"
                  aria-expanded={isCatExpanded}
                  onClick={() => setExpandedCategory(isCatExpanded ? null : category.id)}
                  className="w-full flex items-center justify-between gap-3 px-4 sm:px-5 py-4 min-h-[60px] bg-white dark:bg-[#131C31] hover:bg-[#F8FAFC] dark:hover:bg-[#18233E] transition-colors text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#3B82F6]/40"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] dark:bg-blue-500/15 border border-[#DBEAFE] dark:border-blue-500/30 text-[#2563EB] dark:text-blue-400 flex items-center justify-center shrink-0">
                      {getCategoryIcon(category.id)}
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-display font-semibold text-base sm:text-lg text-[#111827] dark:text-slate-100 truncate">
                        {category.title}
                      </h3>
                      <span className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
                        {category.questions.length} question{category.questions.length === 1 ? '' : 's'}
                      </span>
                    </div>
                  </div>
                  {isCatExpanded ? (
                    <ChevronUp className="w-5 h-5 text-[#64748B] dark:text-slate-400 shrink-0" />
                  ) : (
                    <ChevronDown className="w-5 h-5 text-[#64748B] dark:text-slate-400 shrink-0" />
                  )}
                </button>

                <AnimatePresence initial={false}>
                  {isCatExpanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.22 }}
                      className="overflow-hidden border-t border-[#E5E7EB] dark:border-[#24324D] bg-[#F8FAFC] dark:bg-[#0E1628]"
                    >
                      <div className="p-3 sm:p-4 space-y-3">
                        {category.questions.map((q, idx) => {
                          const isQExpanded = expandedQuestion === q.id;
                          return (
                            <div
                              key={q.id}
                              className="bg-white dark:bg-[#131C31] border border-[#E5E7EB] dark:border-[#24324D] rounded-2xl overflow-hidden"
                            >
                              <button
                                type="button"
                                aria-expanded={isQExpanded}
                                onClick={() => setExpandedQuestion(isQExpanded ? null : q.id)}
                                className="w-full text-left p-4 hover:bg-[#F8FAFC] dark:hover:bg-[#18233E] transition-colors flex gap-3.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#3B82F6]/40"
                              >
                                <span className="text-[#64748B] dark:text-slate-400 font-mono text-xs sm:text-sm font-semibold tabular-nums mt-0.5 shrink-0">
                                  Q{idx + 1}
                                </span>
                                <div className="flex-1 min-w-0 space-y-2.5">
                                  <p className="text-[#111827] dark:text-slate-100 font-medium text-[15px] leading-relaxed">
                                    <MathContent variant="inline">{q.text}</MathContent>
                                  </p>

                                  {q.options && q.options.length > 0 && !isQExpanded && (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                      {q.options.map((opt, i) => (
                                        <div
                                          key={i}
                                          className="px-3 py-2 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1628] border border-[#E5E7EB] dark:border-[#24324D] text-xs sm:text-sm text-[#475569] dark:text-slate-300"
                                        >
                                          <span className="font-semibold text-[#111827] dark:text-white mr-1.5">
                                            {String.fromCharCode(65 + i)}.
                                          </span>
                                          <MathContent variant="inline">{opt}</MathContent>
                                        </div>
                                      ))}
                                    </div>
                                  )}

                                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                    <StatusPill tone={getDifficultyTone(q.difficulty)}>
                                      {q.difficulty}
                                    </StatusPill>
                                    <span className="text-xs text-[#64748B] dark:text-slate-400">
                                      <MathContent variant="inline">{q.topic}</MathContent>
                                    </span>
                                    <span className="text-xs text-[#2563EB] dark:text-blue-400 font-medium ml-auto">
                                      {isQExpanded ? 'Hide answer' : 'View answer'}
                                    </span>
                                  </div>
                                </div>
                              </button>

                              <AnimatePresence initial={false}>
                                {isQExpanded && (
                                  <motion.div
                                    initial={{ height: 0, opacity: 0 }}
                                    animate={{ height: 'auto', opacity: 1 }}
                                    exit={{ height: 0, opacity: 0 }}
                                    transition={{ duration: 0.2 }}
                                    className="overflow-hidden border-t border-[#E5E7EB] dark:border-[#24324D] bg-[#F8FAFC]/70 dark:bg-[#0E1628]"
                                  >
                                    <div className="p-4 sm:p-5 space-y-4">
                                      {q.options && q.options.length > 0 && (
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                          {q.options.map((opt, i) => {
                                            const letterMatch = q.answer.trim().match(/^([A-Da-d])(?:[.)])?$/);
                                            const isCorrect =
                                              opt === q.answer ||
                                              `${String.fromCharCode(65 + i)}. ${opt}` === q.answer ||
                                              normalizeComparableAnswer(opt) === normalizeComparableAnswer(q.answer) ||
                                              Boolean(letterMatch && letterMatch[1].toUpperCase() === String.fromCharCode(65 + i));
                                            return (
                                              <div
                                                key={i}
                                                className={`px-3.5 py-2.5 rounded-xl border text-sm flex items-center justify-between gap-2 ${
                                                  isCorrect
                                                    ? 'bg-[#F0FDF4] dark:bg-emerald-500/15 border-[#86EFAC] dark:border-emerald-500/50 text-[#14532D] dark:text-emerald-200 font-medium'
                                                    : 'bg-white dark:bg-[#131C31] border-[#E5E7EB] dark:border-[#24324D] text-[#475569] dark:text-slate-300'
                                                }`}
                                              >
                                                <span>
                                                  <span className="font-semibold mr-1.5">
                                                    {String.fromCharCode(65 + i)}.
                                                  </span>
                                                  <MathContent variant="inline">{opt}</MathContent>
                                                </span>
                                                {isCorrect && (
                                                  <CheckCircle2 className="w-4 h-4 text-[#16A34A] dark:text-emerald-400 shrink-0" />
                                                )}
                                              </div>
                                            );
                                          })}
                                        </div>
                                      )}

                                      <div className="space-y-3">
                                        <div className="bg-[#EFF6FF] dark:bg-[#16233F] border border-[#BFDBFE] dark:border-[#2E4878] rounded-xl p-4">
                                          <h4 className="text-[11px] font-bold text-[#1D4ED8] dark:text-blue-400 uppercase tracking-[0.06em] mb-1.5">
                                            Answer
                                          </h4>
                                          <div className="prose prose-blue dark:prose-invert prose-sm max-w-none text-[#1E293B] dark:text-slate-200">
                                            <MathContent>{q.answer}</MathContent>
                                          </div>
                                        </div>

                                        <div className="bg-white dark:bg-[#131C31] border border-[#E5E7EB] dark:border-[#24324D] rounded-xl p-4">
                                          <h4 className="text-[11px] font-bold text-[#64748B] dark:text-slate-400 uppercase tracking-[0.06em] mb-1.5">
                                            Explanation
                                          </h4>
                                          <div className="prose dark:prose-invert prose-sm max-w-none text-[#334155] dark:text-slate-300">
                                            <MathContent>{q.explanation}</MathContent>
                                          </div>
                                        </div>
                                      </div>

                                      {simplerExplanations[q.id] && (
                                        <div className="bg-[#F0FDF4] dark:bg-emerald-500/15 border border-[#BBF7D0] dark:border-emerald-500/40 rounded-xl p-4">
                                          <h4 className="text-[11px] font-bold text-[#15803D] dark:text-emerald-400 uppercase tracking-[0.06em] mb-1">
                                            Simpler Explanation
                                          </h4>
                                          <div className="prose dark:prose-invert prose-sm max-w-none text-[#14532D] dark:text-emerald-100 leading-relaxed">
                                            <MathContent>{simplerExplanations[q.id]}</MathContent>
                                          </div>
                                        </div>
                                      )}

                                      <div className="flex flex-wrap items-center gap-2 pt-1 print:hidden">
                                        <SecondaryButton
                                          onClick={() => handleExplainSimpler(q)}
                                          disabled={loadingSimplerId === q.id}
                                          leftIcon={<MessageCircle className="w-3.5 h-3.5" />}
                                          className="min-h-[38px] px-3 py-1.5 text-xs"
                                        >
                                          {loadingSimplerId === q.id ? 'Simplifying...' : 'Explain Simpler'}
                                        </SecondaryButton>
                                        {onStartPractice && (
                                          <SecondaryButton
                                            onClick={onStartPractice}
                                            active
                                            leftIcon={<PlayCircle className="w-3.5 h-3.5" />}
                                            className="min-h-[38px] px-3 py-1.5 text-xs"
                                          >
                                            Practice This
                                          </SecondaryButton>
                                        )}
                                        <div className="flex-1" />
                                        <SecondaryButton
                                          onClick={(e) => toggleSave(q.id, e)}
                                          tone={savedQuestions.has(q.id) ? 'success' : 'neutral'}
                                          leftIcon={
                                            savedQuestions.has(q.id) ? (
                                              <BookmarkCheck className="w-3.5 h-3.5" />
                                            ) : (
                                              <Bookmark className="w-3.5 h-3.5" />
                                            )
                                          }
                                          className="min-h-[38px] px-3 py-1.5 text-xs"
                                        >
                                          {savedQuestions.has(q.id) ? 'Saved' : 'Save'}
                                        </SecondaryButton>
                                      </div>
                                    </div>
                                  </motion.div>
                                )}
                              </AnimatePresence>
                            </div>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </Surface>
            );
          })
        )}

        {errorMessage && <ErrorBanner message={errorMessage} />}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4 border-t border-[#E5E7EB] dark:border-[#24324D] print:hidden">
          <SecondaryButton
            onClick={handleGenerateMore}
            disabled={isGeneratingMore || !isOnline}
            leftIcon={
              !isOnline ? (
                <WifiOff className="w-4 h-4 text-[#C2410C]" />
              ) : (
                <Sparkles className="w-4 h-4 text-[#2563EB]" />
              )
            }
          >
            {isGeneratingMore ? 'Generating...' : !isOnline ? 'Offline' : 'More Questions'}
          </SecondaryButton>
          {onStartPractice && (
            <PrimaryButton
              variant="brand"
              onClick={onStartPractice}
              leftIcon={<PlayCircle className="w-4 h-4" />}
            >
              Practice
            </PrimaryButton>
          )}
        </div>
      </div>
    </div>
  );
}
