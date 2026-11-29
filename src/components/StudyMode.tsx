import React, { useState, useRef } from 'react';
import { motion } from 'motion/react';
import {
  Lightbulb,
  Sparkles,
  Download,
  BookOpen,
  ChevronRight,
  Check,
  RotateCcw,
} from 'lucide-react';
import { generateStudyLesson, formatGeminiErrorMessage } from '../lib/gemini';
import { prepareImageDataUrl } from '../lib/imageUtils';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useStore } from '../store/useStore';
import Markdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import html2pdf from 'html2pdf.js';
import { PageHeader } from './ui/Typography';
import { SourceWorkspace, SourceInputType } from './ui/SourceWorkspace';
import { Surface } from './ui/Surface';
import { PrimaryButton, SecondaryButton } from './ui/Button';

interface StudyModeProps {
  onStartPractice?: () => void;
}

export function StudyMode({ onStartPractice }: StudyModeProps) {
  const [inputType, setInputType] = useState<SourceInputType>('text');
  const [topic, setTopic] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [lesson, setLesson] = useState<string | null>(null);
  const [savedToLibrary, setSavedToLibrary] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isOnline = useOnlineStatus();
  const addNote = useStore((state) => state.addNote);

  const contentRef = useRef<HTMLDivElement>(null);

  const downloadPDF = () => {
    if (!contentRef.current) return;
    const element = contentRef.current;
    const opt = {
      margin: 1,
      filename: 'study_lesson.pdf',
      image: { type: 'jpeg' as const, quality: 0.98 },
      html2canvas: { scale: 2 },
      jsPDF: { unit: 'in' as const, format: 'letter', orientation: 'portrait' as const },
    };
    html2pdf().set(opt).from(element).save();
  };

  const handleSaveToLibrary = () => {
    if (!lesson || savedToLibrary) return;
    const trimmedTopic = topic.trim();
    const title = trimmedTopic
      ? trimmedTopic.length > 40
        ? `${trimmedTopic.slice(0, 40)}...`
        : trimmedTopic
      : 'Study Lesson';
    addNote({
      id: Date.now().toString(),
      title,
      originalText: trimmedTopic || 'Scanned Image Study Lesson',
      summary: lesson,
      date: new Date().toISOString(),
      folder: 'Study Mode',
      syncSource: 'online',
    });
    setSavedToLibrary(true);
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
    if (!topic && !imageUrl) return;
    if (!isOnline) {
      setErrorMessage('Study Mode requires an internet connection to generate a lesson.');
      return;
    }

    setErrorMessage(null);
    setSavedToLibrary(false);
    setIsProcessing(true);
    try {
      const result = await generateStudyLesson(topic, imageUrl);
      setLesson(result || 'Could not generate a lesson.');
    } catch (error: unknown) {
      console.error('Lesson generation failed:', error);
      setErrorMessage(formatGeminiErrorMessage(error, 'Failed to generate lesson. Please try again.'));
    } finally {
      setIsProcessing(false);
    }
  };

  if (!lesson) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 md:px-8 py-6 sm:py-8 space-y-6">
        <PageHeader
          eyebrow="Study Mode"
          icon={<Lightbulb className="w-4 h-4" />}
          title="Guided Madhyamik lessons"
          description="Enter any syllabus topic or scan a page to build a structured explanation with key concepts, formulas, and examples."
        />

        <SourceWorkspace
          inputType={inputType}
          onInputTypeChange={(next) => setInputType(next === 'image' ? 'image' : 'text')}
          textLabel="Topic"
          textValue={topic}
          onTextChange={setTopic}
          textPlaceholder="What do you want to learn today? (e.g., 'Quadratic Equations', 'Photosynthesis in Plants', 'Revolt of 1857')..."
          imageUrl={imageUrl}
          onImageFile={handleImageUpload}
          onClearImage={() => setImageUrl('')}
          imageContextPlaceholder="Add additional context or specific questions about this image (optional)..."
          onSubmit={handleGenerate}
          isProcessing={isProcessing}
          canSubmit={Boolean(topic.trim() || imageUrl)}
          isOnline={isOnline}
          offlineNotice="Internet connection required to start a new AI lesson."
          submitLabel="Start Learning"
          loadingLabel="Preparing Lesson..."
          submitIcon={<Sparkles className="w-4 h-4" />}
          errorMessage={errorMessage}
          layoutIdPrefix="study-mode"
        />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 md:px-8 py-6 sm:py-8 space-y-6">
      <PageHeader
        eyebrow="Study Lesson"
        icon={<Lightbulb className="w-4 h-4" />}
        title={topic.trim() || 'Guided Study Lesson'}
        backLabel="New Topic"
        onBack={() => setLesson(null)}
        actions={
          <>
            <SecondaryButton
              leftIcon={<Download className="w-4 h-4" />}
              onClick={downloadPDF}
            >
              Download PDF
            </SecondaryButton>
            <SecondaryButton
              leftIcon={<RotateCcw className="w-4 h-4" />}
              onClick={() => setLesson(null)}
            >
              New Topic
            </SecondaryButton>
          </>
        }
      />

      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.24 }}>
        <Surface variant="elevated" padding="none" className="overflow-hidden">
          <div className="p-5 sm:p-8" ref={contentRef}>
            <div className="prose prose-blue prose-base sm:prose-lg max-w-none text-[#1F2937] prose-headings:font-display prose-headings:text-[#111827] prose-headings:font-bold prose-h2:text-xl sm:prose-h2:text-2xl prose-h3:text-lg sm:prose-h3:text-xl prose-hr:border-[#E5E7EB] prose-hr:my-7 prose-table:border-collapse prose-th:border-b-2 prose-th:border-[#E5E7EB] prose-td:border-b prose-td:border-[#F1F5F9] prose-th:text-left prose-th:py-3 prose-td:py-3 prose-li:my-1">
              <Markdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>
                {lesson}
              </Markdown>
            </div>
          </div>

          <div className="px-5 sm:px-8 py-4 bg-[#F8FAFC] border-t border-[#E5E7EB] flex flex-col sm:flex-row gap-3 justify-end print:hidden">
            <SecondaryButton
              onClick={handleSaveToLibrary}
              disabled={savedToLibrary}
              tone={savedToLibrary ? 'success' : 'neutral'}
              leftIcon={savedToLibrary ? <Check className="w-4 h-4" /> : <BookOpen className="w-4 h-4" />}
            >
              {savedToLibrary ? 'Saved to Library' : 'Save to Library'}
            </SecondaryButton>
            {onStartPractice && (
              <PrimaryButton
                variant="brand"
                onClick={onStartPractice}
                rightIcon={<ChevronRight className="w-4 h-4" />}
              >
                Test My Knowledge
              </PrimaryButton>
            )}
          </div>
        </Surface>
      </motion.div>
    </div>
  );
}
