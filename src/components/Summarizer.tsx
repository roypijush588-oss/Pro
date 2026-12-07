import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Settings2, Sparkles, ChevronDown, ChevronUp } from 'lucide-react';
import { generateSummary, formatGeminiErrorMessage, SummaryOptions } from '../lib/gemini';
import { prepareImageDataUrl } from '../lib/imageUtils';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { Note } from '../store/useStore';
import { PageHeader } from './ui/Typography';
import { SourceWorkspace, SourceInputType } from './ui/SourceWorkspace';
import { SelectField } from './ui/InputField';
import { Surface } from './ui/Surface';

interface SummarizerProps {
  onSummaryComplete: (note: Note) => void;
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function Summarizer({ onSummaryComplete }: SummarizerProps) {
  const [inputType, setInputType] = useState<SourceInputType>('text');
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isOnline = useOnlineStatus();

  const [options, setOptions] = useState<SummaryOptions>({
    length: '50%',
    format: 'Paragraph',
    mode: 'Study notes',
    language: 'English',
  });

  const trimmedUrl = url.trim();
  const urlValidationError =
    inputType === 'url' && trimmedUrl.length > 0 && !isValidHttpUrl(trimmedUrl)
      ? 'Please enter a complete URL starting with https:// or http://'
      : null;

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

  const hasActiveInput =
    inputType === 'text'
      ? Boolean(text.trim())
      : inputType === 'image'
        ? Boolean(imageUrl)
        : Boolean(trimmedUrl) && !urlValidationError;

  const handleSummarize = async () => {
    if (!hasActiveInput) return;
    if (!isOnline) {
      setErrorMessage('Generating a summary requires an internet connection.');
      return;
    }

    const activeText = inputType === 'url' ? '' : text;
    const activeImageUrl = inputType === 'image' ? imageUrl : undefined;
    const activeUrl = inputType === 'url' ? trimmedUrl : undefined;

    setErrorMessage(null);
    setIsProcessing(true);
    try {
      const summaryText = await generateSummary(
        activeText,
        options,
        activeImageUrl,
        activeUrl
      );

      const derivedTitle =
        (activeText.trim()
          ? activeText.trim().slice(0, 48) + (activeText.trim().length > 48 ? '...' : '')
          : '') ||
        activeUrl ||
        'Image Summary';

      const newNote: Note = {
        id: `summary-${Date.now()}`,
        title: derivedTitle,
        originalText: activeText || activeUrl || 'Image content',
        summary: summaryText,
        date: new Date().toISOString(),
        folder: 'Summaries',
        origin: 'summary',
        originDetail:
          inputType === 'url'
            ? 'Web Link'
            : inputType === 'image'
              ? 'Image Summary'
              : options.mode,
      };

      onSummaryComplete(newNote);
    } catch (error: unknown) {
      console.error('Summarization failed:', error);
      setErrorMessage(formatGeminiErrorMessage(error, 'Failed to generate summary. Please try again.'));
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 md:px-8 py-4 sm:py-8 space-y-4">
      <PageHeader
        title="Summary"
        description="Turn text, photos, or links into notes."
      />

      <SourceWorkspace
        inputType={inputType}
        onInputTypeChange={setInputType}
        allowUrl
        textLabel="Text"
        textValue={text}
        onTextChange={setText}
        textPlaceholder="Paste text or notes..."
        imageUrl={imageUrl}
        onImageFile={handleImageUpload}
        onClearImage={() => setImageUrl('')}
        imageContextPlaceholder="Optional instructions..."
        urlValue={url}
        onUrlChange={setUrl}
        urlError={urlValidationError}
        onSubmit={handleSummarize}
        isProcessing={isProcessing}
        canSubmit={hasActiveInput}
        isOnline={isOnline}
        offlineNotice="Offline — connect to summarize."
        submitLabel="Summarize"
        loadingLabel="Summarizing..."
        submitIcon={<Sparkles className="w-4 h-4" />}
        errorMessage={errorMessage}
        layoutIdPrefix="summarizer"
        footerLeft={
          <button
            type="button"
            onClick={() => setShowOptions((prev) => !prev)}
            aria-expanded={showOptions}
            className="inline-flex items-center gap-2 min-h-[40px] px-3 py-1.5 rounded-xl border border-[#E5E7EB] dark:border-[#24324D] bg-white dark:bg-[#162038] hover:bg-[#F8FAFC] dark:hover:bg-[#1C2946] text-xs font-semibold text-[#111827] dark:text-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35"
          >
            <Settings2 className="w-3.5 h-3.5 text-[#2563EB] dark:text-blue-400" />
            <span>Options</span>
            <span className="text-[#64748B] dark:text-slate-400 font-normal hidden sm:inline">
              ({options.length} · {options.language})
            </span>
            {showOptions ? (
              <ChevronUp className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400" />
            )}
          </button>
        }
      >
        <AnimatePresence initial={false}>
          {showOptions && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden border-t border-[#E5E7EB] dark:border-[#24324D] bg-[#F8FAFC]/60 dark:bg-[#0E1628]/80"
            >
              <div className="p-4 sm:p-6">
                <Surface variant="flat" padding="sm">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <SelectField
                      label="Length"
                      value={options.length}
                      onChange={(e) => setOptions({ ...options, length: e.target.value })}
                    >
                      <option value="25%">Short (25%)</option>
                      <option value="50%">Medium (50%)</option>
                      <option value="75%">Detailed (75%)</option>
                    </SelectField>

                    <SelectField
                      label="Format"
                      value={options.format}
                      onChange={(e) => setOptions({ ...options, format: e.target.value })}
                    >
                      <option value="Paragraph">Paragraph</option>
                      <option value="Bullet points">Bullet Points</option>
                    </SelectField>

                    <SelectField
                      label="AI Mode"
                      value={options.mode}
                      onChange={(e) => setOptions({ ...options, mode: e.target.value })}
                    >
                      <option value="Simple explanation">Simple Explanation</option>
                      <option value="Study notes">Study Notes</option>
                      <option value="Key points only">Key Points Only</option>
                      <option value="Exam revision mode">Exam Revision</option>
                    </SelectField>

                    <SelectField
                      label="Language"
                      value={options.language}
                      onChange={(e) => setOptions({ ...options, language: e.target.value })}
                    >
                      <option value="English">English</option>
                      <option value="Hindi">Hindi</option>
                      <option value="Bengali">Bengali</option>
                      <option value="Spanish">Spanish</option>
                      <option value="French">French</option>
                    </SelectField>
                  </div>
                </Surface>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </SourceWorkspace>
    </div>
  );
}
