import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Download,
  ListChecks,
  Plus,
  RotateCcw,
} from 'lucide-react';
import html2pdf from 'html2pdf.js';
import { generateStructuredPractice, formatGeminiErrorMessage } from '../lib/gemini';
import { MAX_UPLOAD_IMAGES, prepareMultipleImageDataUrls } from '../lib/imageUtils';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useStore } from '../store/useStore';
import {
  deriveHistoryTitle,
  formatHistoryTimestamp,
  formatStructuredQuestionsMarkdown,
  resolveNotePracticeQuestions,
  type PracticeQuestionItem,
} from '../lib/historyUtils';
import { PageHeader } from './ui/Typography';
import { SourceWorkspace, SourceInputType } from './ui/SourceWorkspace';
import { PracticeQuizSession } from './PracticeQuizSession';

interface Category {
  id: string;
  title: string;
  questions: PracticeQuestionItem[];
}

interface StructuredData {
  categories: Category[];
}

export function PracticeGenerator() {
  const notes = useStore((state) => state.notes);
  const addNote = useStore((state) => state.addNote);
  const recordStudyActivity = useStore((state) => state.recordStudyActivity);

  const [view, setView] = useState<'setup' | 'quiz'>('setup');
  const [inputType, setInputType] = useState<SourceInputType>('text');
  const [text, setText] = useState('');
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isOnline = useOnlineStatus();

  const [questions, setQuestions] = useState<PracticeQuestionItem[]>([]);
  const [quizTitle, setQuizTitle] = useState<string | undefined>(undefined);
  const [loadedNoteTitle, setLoadedNoteTitle] = useState<string | null>(null);
  const [resetSignal, setResetSignal] = useState(0);

  const contentRef = useRef<HTMLDivElement>(null);
  const recentNotes = useMemo(() => notes.slice(0, 4), [notes]);

  const downloadPDF = () => {
    if (!contentRef.current) return;
    html2pdf()
      .set({
        margin: 0.75,
        filename: 'practice_session.pdf',
        image: { type: 'jpeg' as const, quality: 0.98 },
        html2canvas: { scale: 2 },
        jsPDF: { unit: 'in' as const, format: 'letter', orientation: 'portrait' as const },
      })
      .from(contentRef.current)
      .save();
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

  const startQuiz = (nextQuestions: PracticeQuestionItem[], title?: string) => {
    setQuestions(nextQuestions);
    setQuizTitle(title);
    setResetSignal((prev) => prev + 1);
    setView('quiz');
  };

  const handleGenerate = async (overrideText?: string) => {
    const promptText = overrideText ?? text;
    if (!promptText.trim() && imageUrls.length === 0) return;
    if (!isOnline) {
      setErrorMessage('Generating custom practice requires an internet connection.');
      return;
    }

    setErrorMessage(null);
    setIsProcessing(true);
    try {
      const result = await generateStructuredPractice(
        promptText,
        imageUrls.length > 0 ? imageUrls : undefined
      );
      if (result) {
        try {
          const parsed = JSON.parse(result) as StructuredData;
          const allQuestions: PracticeQuestionItem[] = parsed.categories
            .flatMap((c) => c.questions)
            .map((q, idx) => ({
              id: q.id || `practice-q-${idx + 1}`,
              text: q.text,
              ...(q.options && q.options.length > 0 ? { options: q.options } : {}),
              answer: q.answer,
              explanation: q.explanation || '',
              ...(q.difficulty ? { difficulty: q.difficulty } : {}),
              ...(q.topic ? { topic: q.topic } : {}),
            }));

          if (allQuestions.length > 0) {
            const firstTopic = allQuestions[0]?.topic || '';
            const derivedTitle = deriveHistoryTitle(
              promptText,
              firstTopic ? `# ${firstTopic}` : '',
              'Practice Session'
            );
            startQuiz(allQuestions, derivedTitle);

            const markdown = formatStructuredQuestionsMarkdown(parsed.categories);
            addNote({
              id: `practice-${Date.now()}`,
              title: derivedTitle,
              originalText:
                promptText.trim() ||
                (imageUrls.length > 1
                  ? `Uploaded topic images (${imageUrls.length})`
                  : 'Uploaded topic image'),
              summary: markdown,
              practiceQuestions: allQuestions,
              date: new Date().toISOString(),
              folder: 'Questions',
              origin: 'questions',
              originDetail: 'Practice Prompt',
              syncSource: 'online',
            });
          } else {
            setErrorMessage('No questions could be generated. Please try a different topic.');
          }
        } catch (parseError) {
          console.warn('JSON Parse Warning:', parseError);
          setErrorMessage(
            'The AI generated an invalid response. Try specifying one focused chapter.'
          );
        }
      }
    } catch (error: unknown) {
      console.warn('Generation failed:', error);
      setErrorMessage(
        formatGeminiErrorMessage(error, 'Failed to generate practice questions. Please try again.')
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const hasActiveQuiz = view === 'quiz' && questions.length > 0;

  return (
    <div
      className="max-w-[1480px] mx-auto px-[14px] py-[18px] md:px-[24px] lg:px-[31px] md:py-[28px] space-y-[18px]"
      ref={contentRef}
    >
      <PageHeader
        eyebrow="Test what you know"
        title="Practice session"
        description={
          !hasActiveQuiz
            ? 'Generate an interactive practice quiz from any topic, photo, or saved study note.'
            : 'One question at a time, with feedback after you answer.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-[8px]">
            {hasActiveQuiz ? (
              <>
                <button
                  type="button"
                  onClick={() => setView('setup')}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-[13px] rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[#172033] dark:text-slate-100 text-[11px] font-bold hover:border-[#315FE8] transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 text-[#315FE8]" />
                  <span>New quiz</span>
                </button>
                <button
                  type="button"
                  onClick={() => setResetSignal((prev) => prev + 1)}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-[12px] rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[#4F5B72] dark:text-slate-200 text-[11px] font-bold hover:border-[#C3CDE0] transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restart</span>
                </button>
                <button
                  type="button"
                  onClick={downloadPDF}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-[12px] rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[#4F5B72] dark:text-slate-200 text-[11px] font-bold hover:border-[#C3CDE0] transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Download PDF</span>
                </button>
              </>
            ) : (
              questions.length > 0 && (
                <button
                  type="button"
                  onClick={() => setView('quiz')}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-[13px] rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[#172033] dark:text-slate-100 text-[11px] font-bold hover:border-[#315FE8] transition-colors"
                >
                  <ArrowRight className="w-3.5 h-3.5 text-[#315FE8]" />
                  <span>Resume quiz</span>
                </button>
              )
            )}
          </div>
        }
      />

      {!hasActiveQuiz ? (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-[15px] items-start">
          <SourceWorkspace
            inputType={inputType}
            onInputTypeChange={(next) => setInputType(next === 'image' ? 'image' : 'text')}
            textLabel="Enter a chapter, topic, or paste study notes"
            textValue={text}
            onTextChange={(val) => {
              setText(val);
              if (loadedNoteTitle) setLoadedNoteTitle(null);
            }}
            textPlaceholder="e.g. Quadratic Equations, Ohm's Law, or paste textbook notes..."
            imageUrls={imageUrls}
            onImageFile={handleImageUpload}
            onRemoveImage={(idx) => setImageUrls((prev) => prev.filter((_, i) => i !== idx))}
            onClearImage={() => setImageUrls([])}
            maxImages={MAX_UPLOAD_IMAGES}
            imageContextPlaceholder="Optional focus..."
            onSubmit={() => void handleGenerate()}
            isProcessing={isProcessing}
            canSubmit={Boolean(text.trim() || imageUrls.length > 0)}
            isOnline={isOnline}
            offlineNotice="Offline — connect to generate custom practice."
            submitLabel="Generate practice quiz"
            loadingLabel="Generating practice..."
            submitIcon={<ListChecks className="w-4 h-4" />}
            errorMessage={errorMessage}
            layoutIdPrefix="practice-generator"
            footerLeft={
              loadedNoteTitle ? (
                <span className="text-[11px] font-semibold text-[#315FE8] dark:text-blue-400 truncate">
                  Loaded: {loadedNoteTitle}
                </span>
              ) : undefined
            }
          />

          <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[14px] sm:p-[18px] shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-2.5">
            <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white">
              From your library
            </h2>
            {recentNotes.length === 0 ? (
              <p className="text-[10px] text-[#748097] dark:text-slate-400">
                Save notes or summaries to launch practice directly from them.
              </p>
            ) : (
              <div className="grid gap-1.5">
                {recentNotes.map((note) => {
                  const savedQuizQuestions = resolveNotePracticeQuestions(note);
                  return (
                    <button
                      key={note.id}
                      type="button"
                      disabled={isProcessing}
                      onClick={() => {
                        if (savedQuizQuestions.length > 0) {
                          startQuiz(savedQuizQuestions, note.title);
                          return;
                        }
                        setInputType('text');
                        setLoadedNoteTitle(note.title);
                        setText(`${note.title}\n\n${note.summary.slice(0, 3000)}`);
                      }}
                      className="text-left p-2.5 rounded-[10px] border border-[#EDF0F5] dark:border-[#24324D] hover:border-[#315FE8] transition-colors"
                    >
                      <p className="text-[11px] font-bold text-[#172033] dark:text-slate-100 truncate">
                        {note.title}
                      </p>
                      <p className="text-[9px] text-[#748097] dark:text-slate-400">
                        {savedQuizQuestions.length > 0
                          ? `${savedQuizQuestions.length} questions · ${formatHistoryTimestamp(note.date)}`
                          : `${note.folder} · ${formatHistoryTimestamp(note.date)}`}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="w-full">
          <PracticeQuizSession
            questions={questions}
            fallbackTopic={quizTitle}
            onBackToGenerator={() => setView('setup')}
            onNewQuiz={() => setView('setup')}
            onComplete={({ total }) => recordStudyActivity(Math.max(1, total))}
            resetSignal={resetSignal}
            variant="card"
          />
        </div>
      )}
    </div>
  );
}
