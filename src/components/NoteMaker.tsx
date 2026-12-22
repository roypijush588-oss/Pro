import React, { useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Plus,
  Trash2,
  Type,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import { exportElementToPdf } from '../lib/pdfExport';
import { createNotes, formatGeminiErrorMessage } from '../lib/gemini';
import { MAX_UPLOAD_IMAGES, prepareMultipleImageDataUrls } from '../lib/imageUtils';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useStore } from '../store/useStore';
import { deriveHistoryTitle, formatHistoryTimestamp, inferHistoryOrigin } from '../lib/historyUtils';
import { MathContent } from './MathContent';
import { PageHeader } from './ui/Typography';
import { InputField, SelectField } from './ui/InputField';
import { PrimaryButton, SecondaryButton } from './ui/Button';
import { LoadingState } from './ui/LoadingState';
import { ErrorBanner } from './ErrorBanner';
import { cn } from '../lib/utils';

interface NoteMakerProps {
  onOpenNotes?: () => void;
}

type MakerLayout = 'Exam notes' | 'Concept map' | 'Quick revision';

const LAYOUT_OPTIONS: Array<{
  id: MakerLayout;
  title: string;
  subtitle: string;
  guidance: string;
}> = [
  {
    id: 'Exam notes',
    title: 'Exam notes',
    subtitle: 'Definitions & key facts',
    guidance: 'Structure with clear definitions, theorems/formulas, board-style headings, and exam tips.',
  },
  {
    id: 'Concept map',
    title: 'Concept map',
    subtitle: 'Linked ideas',
    guidance: 'Organize ideas hierarchically showing cause-and-effect links, relationships, and comparisons.',
  },
  {
    id: 'Quick revision',
    title: 'Quick revision',
    subtitle: 'Short recall sheet',
    guidance: 'Create a compact one-page cheat sheet with high-yield bullet points and memory hooks.',
  },
];

export function NoteMaker({ onOpenNotes }: NoteMakerProps) {
  const allNotes = useStore((state) => state.notes);
  const addNote = useStore((state) => state.addNote);
  const recordStudyActivity = useStore((state) => state.recordStudyActivity);

  const [subject, setSubject] = useState('Mathematics');
  const [topic, setTopic] = useState('');
  const [layout, setLayout] = useState<MakerLayout>('Exam notes');
  const [sourceMode, setSourceMode] = useState<'text' | 'image'>('text');
  const [text, setText] = useState('');
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [generatedNotes, setGeneratedNotes] = useState<string | null>(null);
  const [generatedTitle, setGeneratedTitle] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedNotes, setCopiedNotes] = useState(false);

  const isOnline = useOnlineStatus();
  const contentRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const recentSheets = useMemo(
    () => allNotes.filter((n) => inferHistoryOrigin(n) === 'notes').slice(0, 4),
    [allNotes]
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

  const canCreate =
    sourceMode === 'image' ? imageUrls.length > 0 : Boolean(text.trim() || topic.trim());

  const handleClearAll = () => {
    setTopic('');
    setText('');
    setImageUrls([]);
    setGeneratedNotes(null);
    setGeneratedTitle('');
    setErrorMessage(null);
    setCopiedNotes(false);
  };

  const handleCopyNotes = async () => {
    if (!generatedNotes) return;
    try {
      await navigator.clipboard.writeText(generatedNotes);
      setCopiedNotes(true);
      window.setTimeout(() => setCopiedNotes(false), 2000);
    } catch {
      // Clipboard API unavailable in restricted context
    }
  };

  const handleCreateNotes = async () => {
    if (!canCreate) return;
    if (!isOnline) {
      setErrorMessage('Note Maker requires an internet connection to generate notes.');
      return;
    }

    setErrorMessage(null);
    setIsProcessing(true);
    setGeneratedNotes(null);

    const layoutMeta = LAYOUT_OPTIONS.find((l) => l.id === layout);
    const composedText = [
      `Subject: ${subject}.`,
      topic.trim() ? `Topic: ${topic.trim()}.` : '',
      `Format Style: ${layout} (${layoutMeta?.guidance || ''})`,
      text.trim(),
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      const result = await createNotes(
        composedText,
        sourceMode === 'image' && imageUrls.length > 0 ? imageUrls : undefined
      );
      if (result && result.trim()) {
        const title = topic.trim() || deriveHistoryTitle(text, result, `${subject} Study Notes`);
        setGeneratedNotes(result);
        setGeneratedTitle(title);
        addNote({
          id: `notes-${Date.now()}`,
          title,
          originalText:
            text.trim() ||
            topic.trim() ||
            (imageUrls.length > 1
              ? `Uploaded study images (${imageUrls.length})`
              : 'Uploaded study image'),
          summary: result,
          date: new Date().toISOString(),
          folder: subject,
          origin: 'notes',
          originDetail: sourceMode === 'image' ? `Image · ${layout}` : layout,
          syncSource: 'online',
        });
        recordStudyActivity(1);
      } else {
        setGeneratedNotes('Could not generate notes.');
      }
    } catch (error: unknown) {
      console.warn('Note creation failed:', error);
      setErrorMessage(
        formatGeminiErrorMessage(error, 'Failed to create notes. Please try again.')
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const downloadPDF = () => {
    exportElementToPdf({
      element: contentRef.current,
      filename: generatedTitle || 'study_notes',
      margin: 0.75,
      onError: () => {
        setErrorMessage('Could not export PDF right now. Please try again.');
      },
    });
  };

  return (
    <div className="max-w-[1480px] mx-auto px-3.5 sm:px-6 md:px-8 py-4 sm:py-7 space-y-5">
      <PageHeader
        eyebrow="Build your own study sheet"
        title="Note maker"
        description="Choose a note format, add your source and organise the key information."
        actions={
          onOpenNotes && (
            <SecondaryButton
              onClick={onOpenNotes}
              rightIcon={<ExternalLink className="w-3.5 h-3.5" />}
              className="!min-h-[36px] !rounded-[10px] !px-3.5 !text-[11px] !font-bold"
            >
              Open my notes
            </SecondaryButton>
          )
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-[15px] items-start">
        {/* Left: Note Builder + Output */}
        <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[14px] sm:p-[18px] shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white tracking-tight">
              Set up your notes
            </h2>
            <span className="inline-flex items-center rounded-full px-2.5 py-1 text-[9px] font-extrabold bg-[#EDF2FF] dark:bg-blue-500/15 text-[#315FE8] dark:text-blue-300">
              Custom format
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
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
              label="Topic name"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. Trigonometric ratios"
            />
          </div>

          {/* Layout Cards: side-by-side 3-col matching .maker-options */}
          <div className="space-y-1.5">
            <span className="block text-[10px] font-bold text-[#566177] dark:text-slate-300">
              Choose a layout
            </span>
            <div className="grid grid-cols-3 gap-[8px]">
              {LAYOUT_OPTIONS.map((opt) => {
                const active = layout === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLayout(opt.id)}
                    className={cn(
                      'text-left p-[10px] sm:p-[11px] rounded-[11px] border transition-colors',
                      active
                        ? 'border-[#8DA6F0] dark:border-[#3B82F6] bg-[#F5F7FF] dark:bg-[#1D325E]/60'
                        : 'border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#0E1628] hover:border-[#CBD5E6]'
                    )}
                  >
                    <b className="block text-[10px] font-bold text-[#172033] dark:text-slate-100 leading-tight">
                      {opt.title}
                    </b>
                    <span className="block text-[8px] text-[#748097] dark:text-slate-400 mt-0.5 leading-tight">
                      {opt.subtitle}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Source Mode Toggle: Text vs Image */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold text-[#566177] dark:text-slate-300">
                Source text or your points
              </span>
              <div className="inline-flex rounded-[9px] p-0.5 bg-[#F4F6FA] dark:bg-[#0E1628] border border-[#E7EBF3] dark:border-[#24324D]">
                <button
                  type="button"
                  onClick={() => setSourceMode('text')}
                  className={cn(
                    'inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[10px] font-bold transition-colors',
                    sourceMode === 'text'
                      ? 'bg-white dark:bg-[#162038] text-[#315FE8] dark:text-blue-300 shadow-sm'
                      : 'text-[#748097] dark:text-slate-400'
                  )}
                >
                  <Type className="w-3 h-3" />
                  Text
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode('image')}
                  className={cn(
                    'inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[10px] font-bold transition-colors',
                    sourceMode === 'image'
                      ? 'bg-white dark:bg-[#162038] text-[#315FE8] dark:text-blue-300 shadow-sm'
                      : 'text-[#748097] dark:text-slate-400'
                  )}
                >
                  <ImageIcon className="w-3 h-3" />
                  Image
                </button>
              </div>
            </div>

            {sourceMode === 'text' ? (
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && canCreate && isOnline && !isProcessing) {
                    e.preventDefault();
                    void handleCreateNotes();
                  }
                }}
                placeholder="Paste a textbook section or add the important points you want to organise..."
                className="w-full min-h-[120px] p-3 rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#0E1628] text-[12px] leading-relaxed text-[#172033] dark:text-slate-100 placeholder:text-[#9AA4B5] resize-y outline-none focus:border-[#315FE8] focus:ring-2 focus:ring-[#B9CAFF]/60"
              />
            ) : (
              <div className="space-y-2.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleImageUpload}
                  className="sr-only"
                  aria-label="Upload textbook page images"
                />
                {imageUrls.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full min-h-[120px] flex flex-col items-center justify-center text-center px-5 py-6 rounded-[14px] border-[1.5px] border-dashed border-[#CBD5E6] dark:border-[#2E4068] bg-[#FBFCFF] dark:bg-[#0E1628] hover:border-[#829CE9] transition-colors"
                  >
                    <Upload className="w-5 h-5 text-[#315FE8] dark:text-blue-400 mb-2" />
                    <b className="text-xs font-bold text-[#172033] dark:text-slate-100">
                      Upload textbook or notebook images
                    </b>
                    <span className="text-[10px] text-[#748097] dark:text-slate-400 mt-0.5">
                      Up to {MAX_UPLOAD_IMAGES} images · JPG, PNG, or WebP
                    </span>
                  </button>
                ) : (
                  <div className="space-y-2.5">
                    {imageUrls.length === 1 ? (
                      <div className="relative rounded-[12px] border border-[#E7EBF3] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#0E1628] p-2.5">
                        <img
                          src={imageUrls[0]}
                          alt="Study source preview 1"
                          className="max-h-[210px] mx-auto rounded-[8px] object-contain"
                        />
                        <button
                          type="button"
                          onClick={() => setImageUrls([])}
                          aria-label="Remove image 1"
                          className="absolute top-2 right-2 p-1.5 rounded-full bg-white/90 dark:bg-[#162038] border border-[#E7EBF3] dark:border-[#24324D] text-[#C94D5B]"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {imageUrls.map((src, idx) => (
                          <div
                            key={`note-img-${idx}`}
                            className="relative aspect-[4/3] rounded-[12px] border border-[#E7EBF3] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#0E1628] overflow-hidden"
                          >
                            <img
                              src={src}
                              alt={`Study source preview ${idx + 1}`}
                              className="w-full h-full object-cover"
                            />
                            <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-[5px] bg-[#172033]/75 text-white text-[9px] font-bold">
                              {idx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setImageUrls((prev) => prev.filter((_, i) => i !== idx))
                              }
                              aria-label={`Remove image ${idx + 1}`}
                              className="absolute top-1.5 right-1.5 p-1 rounded-full bg-white/95 dark:bg-[#162038] border border-[#E7EBF3] dark:border-[#24324D] text-[#C94D5B]"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[#748097] dark:text-slate-400">
                        {imageUrls.length} of {MAX_UPLOAD_IMAGES}{' '}
                        {imageUrls.length === 1 ? 'image' : 'images'} attached
                      </span>
                      <div className="flex items-center gap-2">
                        {imageUrls.length < MAX_UPLOAD_IMAGES && (
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#162038] text-[11px] font-bold text-[#172033] dark:text-slate-200 hover:bg-[#F5F7FB]"
                          >
                            <Plus className="w-3.5 h-3.5 text-[#315FE8] dark:text-blue-400" />
                            Add more
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setImageUrls([])}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] border border-[#F3CCD0] dark:border-rose-500/35 bg-[#FFF0F2] dark:bg-rose-500/15 text-[11px] font-bold text-[#C94D5B] dark:text-rose-300"
                        >
                          <X className="w-3.5 h-3.5" />
                          {imageUrls.length === 1 ? 'Remove' : 'Clear all'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {errorMessage && (
            <ErrorBanner
              message={errorMessage}
              canRetry={Boolean(canCreate && isOnline)}
              isRetrying={isProcessing}
              onRetry={handleCreateNotes}
            />
          )}

          <div className="flex flex-wrap items-center gap-2">
            <SecondaryButton
              onClick={handleClearAll}
              disabled={!topic.trim() && !text.trim() && imageUrls.length === 0 && !generatedNotes && !errorMessage}
              leftIcon={<Trash2 className="w-3.5 h-3.5" />}
              className="!min-h-[38px] !rounded-[10px] !px-3 !text-[11px] !font-bold"
            >
              Clear
            </SecondaryButton>
            <PrimaryButton
              variant="brand"
              onClick={handleCreateNotes}
              disabled={!canCreate || !isOnline || isProcessing}
              loading={isProcessing}
              loadingText="Creating note preview..."
              leftIcon={!isOnline ? <WifiOff className="w-4 h-4" /> : <FileText className="w-3.5 h-3.5" />}
              rightIcon={!isProcessing && isOnline ? <ArrowRight className="w-3.5 h-3.5" /> : undefined}
              className="flex-1 !min-h-[38px] !rounded-[10px] !text-[11px] !font-bold !bg-[#315FE8] hover:!bg-[#2448C7] shadow-[0_5px_13px_rgba(49,95,232,0.22)]"
            >
              {!isOnline ? 'Offline — connect to create' : 'Create note sheet'}
            </PrimaryButton>
          </div>

          {isProcessing && (
            <LoadingState
              title="Organizing structured study notes..."
              description="Formatting definitions, formulas, and revision cues."
            />
          )}

          {generatedNotes && !isProcessing && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className="rounded-[12px] border border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#0E1628] p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#EDF0F5] dark:border-[#24324D]">
                <div>
                  <span className="inline-flex items-center gap-1 text-[9px] font-extrabold uppercase tracking-[0.1em] text-[#187B62] dark:text-emerald-400">
                    <Check className="w-3 h-3" />
                    Saved to My Notes
                  </span>
                  {generatedTitle && (
                    <h3 className="font-display text-sm font-bold text-[#172033] dark:text-white">
                      {generatedTitle}
                    </h3>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 print:hidden">
                  <SecondaryButton
                    leftIcon={
                      copiedNotes ? (
                        <Check className="w-3.5 h-3.5 text-[#187B62] dark:text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )
                    }
                    onClick={() => void handleCopyNotes()}
                    className="!min-h-[32px] !px-2.5 !py-1 !text-[11px] !rounded-[9px]"
                  >
                    {copiedNotes ? 'Copied' : 'Copy'}
                  </SecondaryButton>
                  <SecondaryButton
                    leftIcon={<Download className="w-3.5 h-3.5" />}
                    onClick={downloadPDF}
                    className="!min-h-[32px] !px-2.5 !py-1 !text-[11px] !rounded-[9px]"
                  >
                    PDF
                  </SecondaryButton>
                  {onOpenNotes && (
                    <SecondaryButton
                      active
                      onClick={onOpenNotes}
                      className="!min-h-[32px] !px-2.5 !py-1 !text-[11px] !rounded-[9px]"
                    >
                      Save / Open My Notes
                    </SecondaryButton>
                  )}
                </div>
              </div>
              <div
                ref={contentRef}
                className="prose prose-sm prose-blue dark:prose-invert max-w-none text-[#172033] dark:text-slate-200 prose-headings:font-display prose-headings:text-[#172033] dark:prose-headings:text-white"
              >
                <MathContent>{generatedNotes}</MathContent>
              </div>
            </motion.div>
          )}
        </div>

        {/* Right Aside: Good Notes Should Be + Tip Box + Recent Study Sheets */}
        <aside className="space-y-3">
          <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[16px] sm:p-[18px] shadow-[0_4px_18px_rgba(25,41,74,0.045)]">
            <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white mb-3">
              Good notes should be
            </h2>
            <div className="space-y-2">
              {[
                { letter: 'A', title: 'Accurate', desc: 'Stay close to the source', cls: 'bg-[#EDF2FF] dark:bg-blue-500/15 text-[#315FE8] dark:text-blue-400' },
                { letter: 'B', title: 'Organised', desc: 'One idea at a time', cls: 'bg-[#E9F6F1] dark:bg-emerald-500/15 text-[#187B62] dark:text-emerald-400' },
                { letter: 'C', title: 'Easy to revise', desc: 'Clear headings and points', cls: 'bg-[#FFF4E7] dark:bg-amber-500/15 text-[#C27A25] dark:text-amber-400' },
              ].map((item) => (
                <div
                  key={item.letter}
                  className="flex items-center gap-[11px] p-[11px] rounded-[12px] border border-[#E7EBF3] dark:border-[#24324D]"
                >
                  <div className={`w-[28px] h-[28px] rounded-[9px] flex items-center justify-center font-display text-xs font-extrabold shrink-0 ${item.cls}`}>
                    {item.letter}
                  </div>
                  <div className="min-w-0">
                    <b className="block text-[11px] font-bold text-[#172033] dark:text-slate-100">
                      {item.title}
                    </b>
                    <span className="block text-[9px] text-[#748097] dark:text-slate-400">
                      {item.desc}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-[10px] bg-[#F0F8F6] dark:bg-emerald-950/30 border border-[#D4ECE4] dark:border-emerald-800/40 p-[11px] text-[10px] leading-relaxed text-[#367C68] dark:text-emerald-300">
            Generated notes are automatically saved to <b>My Notes</b> so you can revise, edit, or export them to PDF anytime.
          </div>

          {recentSheets.length > 0 && (
            <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[16px] shadow-[0_4px_18px_rgba(25,41,74,0.045)]">
              <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white mb-3">
                Recent study sheets
              </h2>
              <div className="space-y-2">
                {recentSheets.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setGeneratedTitle(item.title);
                      setGeneratedNotes(item.summary);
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
