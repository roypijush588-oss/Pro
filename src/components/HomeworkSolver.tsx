import React, { useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Check, Copy, Download, ImagePlus, Sparkles, Trash2, WifiOff, X } from 'lucide-react';
import { exportElementToPdf } from '../lib/pdfExport';
import { solveHomework, formatGeminiErrorMessage } from '../lib/gemini';
import { MAX_UPLOAD_IMAGES, prepareMultipleImageDataUrls } from '../lib/imageUtils';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useStore } from '../store/useStore';
import { deriveHistoryTitle, formatHistoryTimestamp, inferHistoryOrigin } from '../lib/historyUtils';
import { MathContent } from './MathContent';
import { PageHeader } from './ui/Typography';
import { SelectField } from './ui/InputField';
import { PrimaryButton, SecondaryButton } from './ui/Button';
import { LoadingState } from './ui/LoadingState';
import { ErrorBanner } from './ErrorBanner';

export function HomeworkSolver() {
  const notes = useStore((state) => state.notes);
  const addNote = useStore((state) => state.addNote);
  const recordStudyActivity = useStore((state) => state.recordStudyActivity);
  const aiLanguage = useStore((state) => state.aiLanguage);

  const [subject, setSubject] = useState('Mathematics');
  const [text, setText] = useState('');
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [solution, setSolution] = useState<string | null>(null);
  const [solutionTitle, setSolutionTitle] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedSolution, setCopiedSolution] = useState(false);

  const isOnline = useOnlineStatus();
  const contentRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const recentSolved = useMemo(
    () => notes.filter((n) => inferHistoryOrigin(n) === 'homework').slice(0, 4),
    [notes]
  );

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

  const handleClearAll = () => {
    setText('');
    setImageUrls([]);
    setSolution(null);
    setSolutionTitle('');
    setErrorMessage(null);
    setCopiedSolution(false);
  };

  const handleCopySolution = async () => {
    if (!solution) return;
    try {
      await navigator.clipboard.writeText(solution);
      setCopiedSolution(true);
      window.setTimeout(() => setCopiedSolution(false), 2000);
    } catch {
      // Clipboard API unavailable in restricted context
    }
  };

  const handleSolve = async () => {
    if (!text.trim() && imageUrls.length === 0) return;
    if (!isOnline) {
      setErrorMessage('Homework helper requires an internet connection.');
      return;
    }

    setErrorMessage(null);
    setIsProcessing(true);
    setSolution(null);

    const promptPayload = [
      `Subject: ${subject}.`,
      aiLanguage !== 'Auto' ? `Answer Language: ${aiLanguage}.` : '',
      text.trim() ||
        (imageUrls.length > 1
          ? 'Solve the problems shown in the attached images step by step.'
          : 'Solve the problem shown in the attached image step by step.'),
    ]
      .filter(Boolean)
      .join(' ');

    try {
      const result = await solveHomework(
        promptPayload,
        imageUrls.length > 0 ? imageUrls : undefined,
        aiLanguage !== 'Auto' ? aiLanguage : undefined
      );
      if (result && result.trim()) {
        const title = deriveHistoryTitle(text, result, `${subject} Homework Solution`);
        setSolution(result);
        setSolutionTitle(title);
        addNote({
          id: `hw-${Date.now()}`,
          title,
          originalText:
            text.trim() ||
            (imageUrls.length > 1
              ? `Uploaded problem images (${imageUrls.length})`
              : 'Uploaded problem image'),
          summary: result,
          date: new Date().toISOString(),
          folder: subject,
          origin: 'homework',
          originDetail: imageUrls.length > 0 ? 'Photo Problem' : 'Step-by-Step',
          syncSource: 'online',
        });
        recordStudyActivity(1);
      } else {
        setSolution('Could not generate a solution.');
      }
    } catch (error: unknown) {
      console.warn('Solving failed:', error);
      setErrorMessage(
        formatGeminiErrorMessage(error, 'Failed to solve homework. Please try again.')
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const downloadPDF = () => {
    exportElementToPdf({
      element: contentRef.current,
      filename: `${subject}_homework_solution`,
      margin: 0.75,
      onError: () => {
        setErrorMessage('Could not export PDF right now. Please try again.');
      },
    });
  };

  const canSolve = Boolean(text.trim() || imageUrls.length > 0);

  return (
    <div className="max-w-[1480px] mx-auto px-3.5 sm:px-6 md:px-8 py-4 sm:py-7 space-y-5">
      <PageHeader
        eyebrow="Work through a problem"
        title="Homework helper"
        description="Enter a question and view a structured, step-by-step explanation."
        actions={
          <span className="inline-flex items-center rounded-full px-2.5 py-1 text-[9px] font-extrabold bg-[#F3EFFF] dark:bg-purple-500/15 text-[#7954C7] dark:text-purple-300">
            Guided solution
          </span>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-[15px] items-start">
        {/* Left: Input + Step-by-Step Worked Solution */}
        <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[14px] sm:p-[18px] shadow-[0_4px_18px_rgba(25,41,74,0.045)] min-h-[350px] space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white tracking-tight">
              Your question
            </h2>
            <span className="inline-flex items-center rounded-full px-2.5 py-1 text-[9px] font-extrabold bg-[#EDF2FF] dark:bg-blue-500/15 text-[#315FE8] dark:text-blue-300">
              Step 01 · Input
            </span>
          </div>

          <div>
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
              <option value="English">English</option>
              <option value="Bengali">Bengali</option>
            </SelectField>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="homework-question-input"
              className="block text-[10px] font-bold text-[#566177] dark:text-slate-300"
            >
              Type your question
            </label>
            <textarea
              id="homework-question-input"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && canSolve && isOnline && !isProcessing) {
                  e.preventDefault();
                  void handleSolve();
                }
              }}
              placeholder="Write or paste your homework question here (e.g. Find the roots of 2x² - 5x + 3 = 0)..."
              className="w-full min-h-[145px] p-3 rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#0E1628] text-[12px] leading-relaxed text-[#172033] dark:text-slate-100 placeholder:text-[#9AA4B5] resize-y outline-none focus:border-[#315FE8] focus:ring-2 focus:ring-[#B9CAFF]/60"
            />
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleImageUpload}
            className="sr-only"
            aria-label="Attach question images"
          />

          {imageUrls.length === 1 && (
            <div className="relative rounded-[12px] border border-[#E7EBF3] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#0E1628] p-2.5">
              <img
                src={imageUrls[0]}
                alt="Attached homework problem 1"
                className="max-h-[210px] mx-auto rounded-[8px] object-contain"
              />
              <button
                type="button"
                onClick={() => setImageUrls([])}
                aria-label="Remove attached image 1"
                className="absolute top-2 right-2 p-1.5 rounded-full bg-white/90 dark:bg-[#162038] border border-[#E7EBF3] dark:border-[#24324D] text-[#C94D5B] shadow-sm hover:bg-[#FFF0F2]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {imageUrls.length > 1 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {imageUrls.map((src, idx) => (
                <div
                  key={`hw-img-${idx}`}
                  className="relative aspect-[4/3] rounded-[12px] border border-[#E7EBF3] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#0E1628] overflow-hidden"
                >
                  <img
                    src={src}
                    alt={`Attached homework problem ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-[5px] bg-[#172033]/75 text-white text-[9px] font-bold">
                    {idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => setImageUrls((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label={`Remove attached image ${idx + 1}`}
                    className="absolute top-1.5 right-1.5 p-1 rounded-full bg-white/95 dark:bg-[#162038] border border-[#E7EBF3] dark:border-[#24324D] text-[#C94D5B] shadow-sm hover:bg-[#FFF0F2]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-[7px]">
            {imageUrls.length < MAX_UPLOAD_IMAGES && (
              <SecondaryButton
                onClick={() => fileInputRef.current?.click()}
                leftIcon={<ImagePlus className="w-3.5 h-3.5 text-[#315FE8] dark:text-blue-400" />}
                className="!min-h-[36px] !rounded-[10px] !px-3 !text-[11px] !font-bold"
              >
                {imageUrls.length > 0
                  ? `＋ Add more (${imageUrls.length}/${MAX_UPLOAD_IMAGES})`
                  : '＋ Attach images'}
              </SecondaryButton>
            )}

            {imageUrls.length >= MAX_UPLOAD_IMAGES && (
              <span className="text-[11px] font-semibold text-[#748097] dark:text-slate-400 px-1">
                {imageUrls.length}/{MAX_UPLOAD_IMAGES} images attached
              </span>
            )}

            <SecondaryButton
              onClick={handleClearAll}
              disabled={!text.trim() && imageUrls.length === 0 && !solution && !errorMessage}
              leftIcon={<Trash2 className="w-3.5 h-3.5" />}
              className="!min-h-[36px] !rounded-[10px] !px-3 !text-[11px] !font-bold"
            >
              Clear
            </SecondaryButton>
          </div>

          <PrimaryButton
            variant="brand"
            fullWidth
            onClick={handleSolve}
            disabled={!canSolve || !isOnline || isProcessing}
            loading={isProcessing}
            loadingText="Solving step by step..."
            leftIcon={!isOnline ? <WifiOff className="w-4 h-4" /> : <Sparkles className="w-3.5 h-3.5" />}
            rightIcon={!isProcessing && isOnline ? <ArrowRight className="w-3.5 h-3.5" /> : undefined}
            className="!min-h-[38px] !rounded-[10px] !text-[11px] !font-bold !bg-[#315FE8] hover:!bg-[#2448C7] shadow-[0_5px_13px_rgba(49,95,232,0.22)]"
          >
            {!isOnline ? 'Offline — connect to solve' : 'Explain step by step'}
          </PrimaryButton>

          {errorMessage && (
            <ErrorBanner
              message={errorMessage}
              canRetry={Boolean(canSolve && isOnline)}
              isRetrying={isProcessing}
              onRetry={handleSolve}
            />
          )}

          {isProcessing && (
            <LoadingState
              title="Working through each step..."
              description="Checking formulas, substitutions, and final units."
            />
          )}

          {solution && !isProcessing && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className="rounded-[12px] border border-[#DFE8FF] dark:border-[#2C4170] bg-[#F8FAFF] dark:bg-[#0E1628] p-3.5 sm:p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E3EAFA] dark:border-[#24324D]">
                <div className="min-w-0">
                  <span className="text-[9px] font-extrabold uppercase tracking-[0.1em] text-[#315FE8] dark:text-blue-400">
                    Worked Solution
                  </span>
                  {solutionTitle && (
                    <h3 className="font-display text-xs sm:text-sm font-bold text-[#172033] dark:text-white truncate">
                      {solutionTitle}
                    </h3>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0 print:hidden">
                  <SecondaryButton
                    leftIcon={
                      copiedSolution ? (
                        <Check className="w-3.5 h-3.5 text-[#187B62] dark:text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )
                    }
                    onClick={() => void handleCopySolution()}
                    className="!min-h-[32px] !px-2.5 !py-1 !text-[11px] !rounded-[9px]"
                  >
                    {copiedSolution ? 'Copied' : 'Copy'}
                  </SecondaryButton>
                  <SecondaryButton
                    leftIcon={<Download className="w-3.5 h-3.5" />}
                    onClick={downloadPDF}
                    className="!min-h-[32px] !px-2.5 !py-1 !text-[11px] !rounded-[9px]"
                  >
                    PDF
                  </SecondaryButton>
                </div>
              </div>
              <div
                ref={contentRef}
                className="prose prose-sm prose-blue dark:prose-invert max-w-none text-[#172033] dark:text-slate-200 prose-headings:font-display prose-headings:text-[#172033] dark:prose-headings:text-white prose-ol:space-y-2"
              >
                <MathContent>{solution}</MathContent>
              </div>
            </motion.div>
          )}
        </div>

        {/* Right Aside: Study Tip & Recent Solved */}
        <aside className="space-y-3">
          <div className="rounded-[12px] bg-[#FFF8ED] dark:bg-amber-950/30 border border-[#F5E3C7] dark:border-amber-800/40 p-[13px] text-[10px] leading-[1.6] text-[#91632C] dark:text-amber-200">
            <strong className="block font-extrabold mb-0.5">Study tip</strong>
            Try the first step yourself before viewing a full explanation. This makes it easier to remember the method during an exam.
          </div>

          {recentSolved.length > 0 && (
            <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[16px] shadow-[0_4px_18px_rgba(25,41,74,0.045)]">
              <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white mb-3">
                Recent solved
              </h2>
              <div className="space-y-2">
                {recentSolved.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSolutionTitle(item.title);
                      setSolution(item.summary);
                      setErrorMessage(null);
                    }}
                    className="w-full text-left p-2.5 rounded-[11px] border border-[#EDF0F5] dark:border-[#24324D] hover:border-[#CBD6F6] dark:hover:border-[#3B82F6]/50 hover:bg-[#F8FAFF] dark:hover:bg-[#18233E] transition-colors"
                  >
                    <p className="text-[11px] font-bold text-[#172033] dark:text-slate-100 truncate">
                      {item.title}
                    </p>
                    <p className="text-[9px] text-[#748097] dark:text-slate-400 mt-0.5">
                      {item.folder} · {formatHistoryTimestamp(item.date)}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
