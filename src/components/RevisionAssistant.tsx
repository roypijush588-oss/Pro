import React, { useState, useRef } from 'react';
import { motion } from 'motion/react';
import { Zap, Download } from 'lucide-react';
import { generateRevisionContent, formatGeminiErrorMessage } from '../lib/gemini';
import { prepareImageDataUrl } from '../lib/imageUtils';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import html2pdf from 'html2pdf.js';
import { MathContent } from './MathContent';
import { PageHeader, SectionHeader } from './ui/Typography';
import { SourceWorkspace, SourceInputType } from './ui/SourceWorkspace';
import { Surface } from './ui/Surface';
import { SecondaryButton } from './ui/Button';
import { useStore } from '../store/useStore';
import { deriveHistoryTitle } from '../lib/historyUtils';

export function RevisionAssistant() {
  const addNote = useStore((state) => state.addNote);
  const recordStudyActivity = useStore((state) => state.recordStudyActivity);
  const [inputType, setInputType] = useState<SourceInputType>('text');
  const [text, setText] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [revisionContent, setRevisionContent] = useState<string | null>(null);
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

  const handleGenerateRevision = async () => {
    if (!text && !imageUrl) return;
    if (!isOnline) {
      setErrorMessage('Quick Revision requires an internet connection.');
      return;
    }

    setErrorMessage(null);
    setIsProcessing(true);
    setRevisionContent(null);
    try {
      const result = await generateRevisionContent(text, imageUrl);
      if (result && result.trim()) {
        setRevisionContent(result);
        addNote({
          id: `rev-${Date.now()}`,
          title: deriveHistoryTitle(text, result, 'Quick Revision Sheet'),
          originalText: text.trim() || 'Uploaded topic image',
          summary: result,
          date: new Date().toISOString(),
          folder: 'Revision',
          origin: 'revision',
          originDetail: imageUrl ? 'Image Recap' : 'Quick Revision',
          syncSource: 'online',
        });
        recordStudyActivity(1);
      } else {
        setRevisionContent('Could not generate revision content.');
      }
    } catch (error: unknown) {
      console.error('Revision generation failed:', error);
      setErrorMessage(formatGeminiErrorMessage(error, 'Failed to generate revision content. Please try again.'));
    } finally {
      setIsProcessing(false);
    }
  };

  const downloadPDF = () => {
    if (!contentRef.current) return;
    const element = contentRef.current;
    const opt = {
      margin: 1,
      filename: 'quick_revision.pdf',
      image: { type: 'jpeg' as const, quality: 0.98 },
      html2canvas: { scale: 2 },
      jsPDF: { unit: 'in' as const, format: 'letter', orientation: 'portrait' as const },
    };
    html2pdf().set(opt).from(element).save();
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 md:px-8 py-4 sm:py-8 space-y-4">
      <PageHeader
        title="Quick Revision"
        description="Key formulas and points for fast review."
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
        onSubmit={handleGenerateRevision}
        isProcessing={isProcessing}
        canSubmit={Boolean(text.trim() || imageUrl)}
        isOnline={isOnline}
        offlineNotice="Offline — connect to generate."
        submitLabel="Generate"
        loadingLabel="Generating..."
        submitIcon={<Zap className="w-4 h-4" />}
        errorMessage={errorMessage}
        layoutIdPrefix="revision-assistant"
      />

      {revisionContent && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24 }}
          className="space-y-3"
        >
          <SectionHeader
            title="Revision Sheet"
            action={
              <SecondaryButton
                leftIcon={<Download className="w-4 h-4" />}
                onClick={downloadPDF}
                className="print:hidden"
              >
                PDF
              </SecondaryButton>
            }
          />
          <Surface variant="elevated" padding="lg">
            <div className="prose prose-blue dark:prose-invert max-w-none text-[#1F2937] dark:text-slate-200 prose-headings:font-display prose-headings:text-[#111827] dark:prose-headings:text-white" ref={contentRef}>
              <MathContent>{revisionContent}</MathContent>
            </div>
          </Surface>
        </motion.div>
      )}
    </div>
  );
}
