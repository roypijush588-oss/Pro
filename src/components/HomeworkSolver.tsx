import React, { useState, useRef } from 'react';
import { motion } from 'motion/react';
import { BookOpen, Send, Download } from 'lucide-react';
import { solveHomework, formatGeminiErrorMessage } from '../lib/gemini';
import { prepareImageDataUrl } from '../lib/imageUtils';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import Markdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import html2pdf from 'html2pdf.js';
import { PageHeader, SectionHeader } from './ui/Typography';
import { SourceWorkspace, SourceInputType } from './ui/SourceWorkspace';
import { Surface } from './ui/Surface';
import { SecondaryButton } from './ui/Button';
import { ErrorBanner } from './ErrorBanner';

export function HomeworkSolver() {
  const [inputType, setInputType] = useState<SourceInputType>('text');
  const [text, setText] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [solution, setSolution] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isOnline = useOnlineStatus();
  const contentRef = useRef<HTMLDivElement>(null);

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

  const handleSolve = async () => {
    if (!text && !imageUrl) return;
    if (!isOnline) {
      setErrorMessage('Homework Solver requires an internet connection.');
      return;
    }

    setErrorMessage(null);
    setIsProcessing(true);
    setSolution(null);
    try {
      const result = await solveHomework(text, imageUrl);
      setSolution(result || 'Could not generate a solution.');
    } catch (error: unknown) {
      console.error('Solving failed:', error);
      setErrorMessage(formatGeminiErrorMessage(error, 'Failed to solve homework. Please try again.'));
    } finally {
      setIsProcessing(false);
    }
  };

  const downloadPDF = () => {
    if (!contentRef.current) return;
    const element = contentRef.current;
    const opt = {
      margin: 1,
      filename: 'homework_solution.pdf',
      image: { type: 'jpeg' as const, quality: 0.98 },
      html2canvas: { scale: 2 },
      jsPDF: { unit: 'in' as const, format: 'letter', orientation: 'portrait' as const },
    };
    html2pdf().set(opt).from(element).save();
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 md:px-8 py-6 sm:py-8 space-y-6">
      <PageHeader
        eyebrow="Homework Solver"
        icon={<BookOpen className="w-4 h-4" />}
        title="Step-by-step problem solving"
        description="Type a question or upload a clear photo of a Madhyamik problem to view worked steps, formulas, and final answers."
      />

      <SourceWorkspace
        inputType={inputType}
        onInputTypeChange={(next) => setInputType(next === 'image' ? 'image' : 'text')}
        textLabel="Homework problem"
        textValue={text}
        onTextChange={setText}
        textPlaceholder="Type your math, science, or Madhyamik homework question here..."
        imageUrl={imageUrl}
        onImageFile={handleImageUpload}
        onClearImage={() => setImageUrl('')}
        imageContextPlaceholder="Mention which sub-question to solve or specific method required (optional)..."
        onSubmit={handleSolve}
        isProcessing={isProcessing}
        canSubmit={Boolean(text.trim() || imageUrl)}
        isOnline={isOnline}
        offlineNotice="Internet connection required to solve questions."
        submitLabel="Solve Problem"
        loadingLabel="Solving..."
        submitIcon={<Send className="w-4 h-4" />}
        errorMessage={null}
        layoutIdPrefix="homework-solver"
      />

      {errorMessage && (
        <ErrorBanner
          message={errorMessage}
          canRetry={Boolean((text.trim() || imageUrl) && isOnline)}
          isRetrying={isProcessing}
          onRetry={handleSolve}
        />
      )}

      {solution && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24 }}
          className="space-y-3"
        >
          <SectionHeader
            title="Worked Solution"
            action={
              <SecondaryButton
                leftIcon={<Download className="w-4 h-4" />}
                onClick={downloadPDF}
                className="print:hidden"
              >
                Download PDF
              </SecondaryButton>
            }
          />
          <Surface variant="elevated" padding="lg">
            <div
              className="prose prose-blue max-w-none text-[#1F2937] prose-headings:font-display prose-headings:text-[#111827] prose-ol:space-y-2"
              ref={contentRef}
            >
              <Markdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>
                {solution}
              </Markdown>
            </div>
          </Surface>
        </motion.div>
      )}
    </div>
  );
}
