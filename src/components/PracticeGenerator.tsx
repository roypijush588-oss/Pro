import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Download,
  ListChecks,
  Loader2,
  Plus,
  RotateCcw,
} from 'lucide-react';
import { exportElementToPdf } from '../lib/pdfExport';
import { generateStructuredPractice, formatGeminiErrorMessage } from '../lib/gemini';
import { MAX_UPLOAD_IMAGES, prepareMultipleImageDataUrls } from '../lib/imageUtils';
import {
  PRACTICE_QUESTION_COUNTS,
  runSequentialPracticeGeneration,
  type BatchGenerationProgress,
} from '../lib/questionBatching';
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
import { cn } from '../lib/utils';

export function PracticeGenerator() {
  const notes = useStore((state) => state.notes);
  const practiceProgress = useStore((state) => state.practiceProgress);
  const addNote = useStore((state) => state.addNote);
  const recordStudyActivity = useStore((state) => state.recordStudyActivity);

  const [view, setView] = useState<'setup' | 'quiz'>('setup');
  const [inputType, setInputType] = useState<SourceInputType>('text');
  const [text, setText] = useState('');
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [questionCount, setQuestionCount] = useState<number>(20);
  const [isProcessing, setIsProcessing] = useState(false);
  const [generationProgress, setGenerationProgress] = useState<BatchGenerationProgress | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [partialNotice, setPartialNotice] = useState<string | null>(null);
  const isOnline = useOnlineStatus();

  const [questions, setQuestions] = useState<PracticeQuestionItem[]>([]);
  const [activePracticeId, setActivePracticeId] = useState<string | undefined>(undefined);
  const [quizTitle, setQuizTitle] = useState<string | undefined>(undefined);
  const [loadedNoteTitle, setLoadedNoteTitle] = useState<string | null>(null);
  const [resetSignal, setResetSignal] = useState(0);

  const contentRef = useRef<HTMLDivElement>(null);
  const generatingRef = useRef(false);
  const recentNotes = useMemo(() => notes.slice(0, 4), [notes]);

  const downloadPDF = () => {
    exportElementToPdf({
      element: contentRef.current,
      filename: quizTitle || 'practice_session',
      margin: 0.75,
      onError: () => {
        setErrorMessage('Could not export PDF right now. Please try again.');
      },
    });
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

  const startQuiz = (
    nextQuestions: PracticeQuestionItem[],
    title?: string,
    warning?: string | null,
    sessionId?: string
  ) => {
    setQuestions(nextQuestions);
    setActivePracticeId(sessionId);
    setQuizTitle(title);
    setPartialNotice(warning ?? null);
    setResetSignal((prev) => prev + 1);
    setView('quiz');
  };

  const handleGenerate = async (overrideText?: string) => {
    if (generatingRef.current || isProcessing) return;

    const promptText = overrideText ?? text;
    if (!promptText.trim() && imageUrls.length === 0) return;
    if (!isOnline) {
      setErrorMessage('Generating custom practice requires an internet connection.');
      return;
    }

    generatingRef.current = true;
    setErrorMessage(null);
    setPartialNotice(null);
    setIsProcessing(true);
    setGenerationProgress({
      completedBatches: 0,
      totalBatches: Math.max(1, Math.ceil(questionCount / 20)),
      generatedCount: 0,
      requestedCount: questionCount,
      currentBatchTarget: Math.min(20, questionCount),
    });

    try {
      const batchResult = await runSequentialPracticeGeneration({
        sourceText: promptText,
        requestedCount: questionCount,
        imageUrls: imageUrls.length > 0 ? imageUrls : undefined,
        fallbackTopic: loadedNoteTitle || 'WBBSE Class 10 Practice',
        fetcher: (batchPrompt, batchImages) =>
          generateStructuredPractice(batchPrompt, batchImages),
        onProgress: (progress) => setGenerationProgress(progress),
      });

      if (batchResult.questions.length > 0) {
        const firstTopic = batchResult.questions[0]?.topic || '';
        const derivedTitle = deriveHistoryTitle(
          promptText,
          firstTopic ? `# ${firstTopic}` : '',
          'Practice Session'
        );

        const noteId = `practice-${Date.now()}`;
        startQuiz(batchResult.questions, derivedTitle, batchResult.warningMessage, noteId);

        const markdown = formatStructuredQuestionsMarkdown(batchResult.categories);
        addNote({
          id: noteId,
          title: derivedTitle,
          originalText:
            promptText.trim() ||
            (imageUrls.length > 1
              ? `Uploaded topic images (${imageUrls.length})`
              : 'Uploaded topic image'),
          summary: markdown,
          practiceQuestions: batchResult.questions,
          date: new Date().toISOString(),
          folder: 'Questions',
          origin: 'questions',
          originDetail: 'Practice Prompt',
          syncSource: 'online',
        });
      } else {
        setErrorMessage(
          'No valid MCQs could be generated. Try specifying a focused Class 10 chapter or clearer notes.'
        );
      }
    } catch (error: unknown) {
      console.warn('Generation failed:', error);
      setErrorMessage(
        formatGeminiErrorMessage(error, 'Failed to generate practice questions. Please try again.')
      );
    } finally {
      generatingRef.current = false;
      setIsProcessing(false);
      setGenerationProgress(null);
    }
  };

  const hasActiveQuiz = view === 'quiz' && questions.length > 0;
  const progressPct =
    generationProgress && generationProgress.requestedCount > 0
      ? Math.min(
          100,
          Math.round((generationProgress.generatedCount / generationProgress.requestedCount) * 100)
        )
      : 0;

  return (
    <div
      className="max-w-[1480px] mx-auto px-[14px] py-[18px] md:px-[24px] lg:px-[31px] md:py-[28px] space-y-[18px]"
      ref={contentRef}
    >
      <PageHeader
        eyebrow="WBBSE Class 10 · Practice"
        title="Practice session"
        description={
          !hasActiveQuiz
            ? 'Generate 10 to 100 Madhyamik MCQs from any chapter, photo, or saved note.'
            : 'One question at a time, with instant feedback and detailed explanations.'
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
                  <span>Resume quiz ({questions.length})</span>
                </button>
              )
            )}
          </div>
        }
      />

      {!hasActiveQuiz ? (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-[15px] items-start">
          <div className="space-y-3">
            <SourceWorkspace
              inputType={inputType}
              onInputTypeChange={(next) => setInputType(next === 'image' ? 'image' : 'text')}
              textLabel="Enter a Class 10 chapter, topic, or paste study notes"
              textValue={text}
              onTextChange={(val) => {
                setText(val);
                if (loadedNoteTitle) setLoadedNoteTitle(null);
              }}
              textPlaceholder="e.g. Quadratic Equations, Ohm's Law, Light Refraction, or paste Class 10 textbook notes..."
              imageUrls={imageUrls}
              onImageFile={handleImageUpload}
              onRemoveImage={(idx) => setImageUrls((prev) => prev.filter((_, i) => i !== idx))}
              onClearImage={() => setImageUrls([])}
              maxImages={MAX_UPLOAD_IMAGES}
              imageContextPlaceholder="Optional Class 10 chapter focus..."
              onSubmit={() => void handleGenerate()}
              isProcessing={isProcessing}
              canSubmit={Boolean(text.trim() || imageUrls.length > 0)}
              isOnline={isOnline}
              offlineNotice="Offline — connect to generate custom practice."
              submitLabel={`Generate ${questionCount} MCQs`}
              loadingLabel={
                generationProgress
                  ? `Generating ${generationProgress.generatedCount}/${generationProgress.requestedCount}...`
                  : 'Generating practice...'
              }
              submitIcon={<ListChecks className="w-4 h-4" />}
              errorMessage={errorMessage}
              layoutIdPrefix="practice-generator"
              footerLeft={
                loadedNoteTitle ? (
                  <span className="text-[11px] font-semibold text-[#315FE8] dark:text-blue-400 truncate">
                    Loaded: {loadedNoteTitle}
                  </span>
                ) : (
                  <span className="text-[11px] text-[#748097] dark:text-slate-400">
                    {questionCount > 20
                      ? `Sequential batches of 20 (${Math.ceil(questionCount / 20)} batches)`
                      : 'Single validated batch'}
                  </span>
                )
              }
            >
              {/* Compact Question Count Selector */}
              <div className="px-4 sm:px-5 py-3 border-t border-[#E7EBF3] dark:border-[#24324D] bg-[#FAFBFD] dark:bg-[#0E1628]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center justify-between sm:justify-start gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#566278] dark:text-slate-300">
                    Questions
                  </span>
                  <span className="text-[10px] text-[#748097] dark:text-slate-400 sm:hidden">
                    Select MCQ count
                  </span>
                </div>
                <div
                  className="grid grid-cols-6 gap-1.5 w-full sm:w-auto"
                  role="radiogroup"
                  aria-label="Number of practice questions"
                >
                  {PRACTICE_QUESTION_COUNTS.map((count) => {
                    const selected = questionCount === count;
                    return (
                      <button
                        key={count}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={isProcessing}
                        onClick={() => setQuestionCount(count)}
                        className={cn(
                          'min-h-[34px] px-2.5 rounded-[9px] text-xs font-extrabold tabular-nums border transition-colors',
                          selected
                            ? 'bg-[#315FE8] border-[#315FE8] text-white shadow-xs'
                            : 'bg-white dark:bg-[#131C31] border-[#D9E0EC] dark:border-[#24324D] text-[#4F5B72] dark:text-slate-200 hover:border-[#8AA4F1]',
                          isProcessing && 'opacity-50 cursor-not-allowed'
                        )}
                      >
                        {count}
                      </button>
                    );
                  })}
                </div>
              </div>
            </SourceWorkspace>

            {isProcessing && generationProgress && (
              <div
                aria-live="polite"
                className="bg-white dark:bg-[#131C31] border border-[#DCE5FD] dark:border-[#24324D] rounded-[16px] p-4 shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-2.5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-[#172033] dark:text-white">
                    <Loader2 className="w-4 h-4 text-[#315FE8] animate-spin shrink-0" />
                    <span className="tabular-nums">
                      Generating questions: {generationProgress.generatedCount} /{' '}
                      {generationProgress.requestedCount}
                    </span>
                  </div>
                  <span className="text-[11px] font-bold text-[#315FE8] dark:text-blue-400 tabular-nums">
                    {generationProgress.completedBatches === 0
                      ? `Batch 1 of ${generationProgress.totalBatches} running`
                      : `Batch ${generationProgress.completedBatches} of ${generationProgress.totalBatches} completed`}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#EDF0F6] dark:bg-[#1E2B45] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#315FE8] transition-all duration-300"
                    style={{ width: `${Math.max(6, progressPct)}%` }}
                  />
                </div>
              </div>
            )}
          </div>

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
                  const savedProgress =
                    savedQuizQuestions.length > 0 ? practiceProgress[note.id] : undefined;
                  const savedAnsweredCount = savedProgress
                    ? savedProgress.submittedIds.length
                    : 0;
                  return (
                    <button
                      key={note.id}
                      type="button"
                      disabled={isProcessing}
                      onClick={() => {
                        if (savedQuizQuestions.length > 0) {
                          startQuiz(savedQuizQuestions, note.title, null, note.id);
                          return;
                        }
                        setInputType('text');
                        setLoadedNoteTitle(note.title);
                        setText(`${note.title}\n\n${note.summary.slice(0, 3000)}`);
                      }}
                      className="text-left p-2.5 rounded-[10px] border border-[#EDF0F5] dark:border-[#24324D] hover:border-[#315FE8] transition-colors disabled:opacity-50"
                    >
                      <p className="text-[11px] font-bold text-[#172033] dark:text-slate-100 truncate">
                        {note.title}
                      </p>
                      <p className="text-[9px] text-[#748097] dark:text-slate-400 tabular-nums">
                        {savedQuizQuestions.length > 0
                          ? savedProgress && !savedProgress.isFinished && savedAnsweredCount > 0
                            ? `${savedAnsweredCount}/${savedQuizQuestions.length} answered · Resume`
                            : `${savedQuizQuestions.length} questions · ${formatHistoryTimestamp(note.date)}`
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
        <div className="w-full space-y-3">
          {partialNotice && (
            <div className="rounded-[12px] border border-amber-300/70 dark:border-amber-500/40 bg-[#FFF8EB] dark:bg-amber-500/10 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-[#9A5B13] dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{partialNotice}</span>
            </div>
          )}
          <PracticeQuizSession
            questions={questions}
            sessionId={activePracticeId}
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

