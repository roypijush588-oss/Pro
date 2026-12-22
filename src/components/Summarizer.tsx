import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Layers,
  Link as LinkIcon,
  Plus,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import { exportElementToPdf } from '../lib/pdfExport';
import {
  formatGeminiErrorMessage,
  generateFlashcards,
  generateSummary,
  studyChat,
  SummaryOptions,
} from '../lib/gemini';
import { MAX_UPLOAD_IMAGES, prepareMultipleImageDataUrls } from '../lib/imageUtils';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { Note, useStore } from '../store/useStore';
import { MathContent } from './MathContent';
import { PageHeader } from './ui/Typography';
import { PrimaryButton, SecondaryButton } from './ui/Button';
import { LoadingState } from './ui/LoadingState';
import { ErrorBanner } from './ErrorBanner';
import { cn } from '../lib/utils';

interface SummarizerProps {
  onSummaryComplete: (note: Note, options?: { stayOnPage?: boolean }) => void;
  onOpenNote?: (noteId: string) => void;
  onOpenFlashcards?: () => void;
}

type UploadKind = 'none' | 'image' | 'pdf' | 'textfile';
type SourceTab = 'upload' | 'text' | 'url';

const MAX_PDF_BYTES = 2_200_000;

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:')) {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read the selected file.'));
    reader.readAsDataURL(file);
  });
}

export function Summarizer({
  onSummaryComplete,
  onOpenNote,
  onOpenFlashcards,
}: SummarizerProps) {
  const addFlashcardSet = useStore((state) => state.addFlashcardSet);
  const addToast = useStore((state) => state.addToast);

  const [sourceTab, setSourceTab] = useState<SourceTab>('upload');
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [subject, setSubject] = useState('Mathematics');

  const [uploadKind, setUploadKind] = useState<UploadKind>('none');
  const [uploadName, setUploadName] = useState('');
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [imageNames, setImageNames] = useState<string[]>([]);
  const [pdfDataUrl, setPdfDataUrl] = useState('');
  const [fileTextContent, setFileTextContent] = useState('');
  const [fileContextNote, setFileContextNote] = useState('');

  const aiLanguage = useStore((state) => state.aiLanguage);
  const [options, setOptions] = useState<SummaryOptions>(() => ({
    length: '50%',
    format: 'Paragraph',
    mode: 'Study notes',
    language: aiLanguage === 'Auto' ? 'Same as source' : aiLanguage,
  }));

  useEffect(() => {
    setOptions((prev) => ({
      ...prev,
      language: aiLanguage === 'Auto' ? 'Same as source' : aiLanguage,
    }));
  }, [aiLanguage]);

  const [isProcessing, setIsProcessing] = useState(false);
  const [isMakingFlashcards, setIsMakingFlashcards] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [generatedNote, setGeneratedNote] = useState<Note | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewContentRef = useRef<HTMLDivElement>(null);
  const isOnline = useOnlineStatus();

  const trimmedUrl = url.trim();
  const urlValidationError =
    sourceTab === 'url' && trimmedUrl.length > 0 && !isValidHttpUrl(trimmedUrl)
      ? 'Please enter a complete URL starting with https:// or http://'
      : null;

  const clearUploadedFile = () => {
    setUploadKind('none');
    setUploadName('');
    setImageUrls([]);
    setImageNames([]);
    setPdfDataUrl('');
    setFileTextContent('');
    setFileContextNote('');
  };

  const removeSingleImage = (index: number) => {
    const nextUrls = imageUrls.filter((_, i) => i !== index);
    const nextNames = imageNames.filter((_, i) => i !== index);
    if (nextUrls.length === 0) {
      clearUploadedFile();
      return;
    }
    setImageUrls(nextUrls);
    setImageNames(nextNames);
    setUploadName(nextNames.length === 1 ? nextNames[0] : `${nextNames.length} study images`);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;

    setErrorMessage(null);

    try {
      const isImageFile = (f: File) =>
        f.type.startsWith('image/') || /\.(png|jpe?g|webp|heic|heif)$/i.test(f.name);
      const imageFiles = files.filter(isImageFile);
      const nonImageFiles = files.filter((f) => !isImageFile(f));

      if (imageFiles.length > 0 && nonImageFiles.length > 0) {
        throw new Error('Please upload either images or a single PDF/text file at a time.');
      }

      if (nonImageFiles.length > 1) {
        throw new Error('Please upload one PDF or text file at a time.');
      }

      if (nonImageFiles.length === 1) {
        const file = nonImageFiles[0];
        const lowerName = file.name.toLowerCase();

        if (file.type === 'application/pdf' || lowerName.endsWith('.pdf')) {
          if (file.size > MAX_PDF_BYTES) {
            throw new Error('PDF file must be 2.2 MB or smaller.');
          }
          const dataUrl = await readAsDataUrl(file);
          clearUploadedFile();
          setUploadKind('pdf');
          setUploadName(file.name);
          setPdfDataUrl(dataUrl);
          return;
        }

        if (
          file.type.startsWith('text/') ||
          lowerName.endsWith('.txt') ||
          lowerName.endsWith('.md')
        ) {
          const raw = await file.text();
          if (!raw.trim()) {
            throw new Error('The selected text file appears to be empty.');
          }
          clearUploadedFile();
          setUploadKind('textfile');
          setUploadName(file.name);
          setFileTextContent(raw.slice(0, 30000));
          return;
        }

        throw new Error('Unsupported file type. Please select images, PDF, TXT, or MD files.');
      }

      const existingUrls = uploadKind === 'image' ? imageUrls : [];
      const existingNames = uploadKind === 'image' ? imageNames : [];
      const { urls, addedNames, truncated } = await prepareMultipleImageDataUrls(
        imageFiles,
        existingUrls,
        MAX_UPLOAD_IMAGES
      );
      if (uploadKind !== 'image') {
        setPdfDataUrl('');
        setFileTextContent('');
      }
      const nextNames = [...existingNames, ...addedNames];
      setUploadKind('image');
      setImageUrls(urls);
      setImageNames(nextNames);
      setUploadName(nextNames.length === 1 ? nextNames[0] : `${nextNames.length} study images`);
      if (truncated) {
        setErrorMessage(`Up to ${MAX_UPLOAD_IMAGES} images can be attached at a time.`);
      }
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to read the selected file.'
      );
    }
  };

  const hasActiveInput =
    sourceTab === 'upload'
      ? uploadKind === 'image'
        ? imageUrls.length > 0
        : uploadKind !== 'none'
      : sourceTab === 'text'
        ? Boolean(text.trim())
        : Boolean(trimmedUrl) && !urlValidationError;

  const handleSummarize = async () => {
    if (!hasActiveInput) return;
    if (!isOnline) {
      setErrorMessage('Generating a summary requires an internet connection.');
      return;
    }

    setErrorMessage(null);
    setIsProcessing(true);

    try {
      let summaryText = '';
      const effectiveLanguage = aiLanguage === 'Auto' ? 'Same as source' : aiLanguage;
      const subjectPrefix =
        subject !== 'General' ? `Subject focus: ${subject} (Class 10 WBBSE Madhyamik). ` : '';
      const langNote =
        effectiveLanguage === 'Same as source'
          ? 'Match the language of the source material.'
          : `Write the summary strictly in ${effectiveLanguage}, even if the prompt or source is in another language.`;

      if (sourceTab === 'upload' && uploadKind === 'pdf') {
        const pdfPrompt = `${subjectPrefix}Create a structured ${options.mode} summary of the attached PDF document ("${uploadName}"). Length target: ${options.length} of source detail. Format: ${options.format}. ${langNote} Use clean headings, key formulas or definitions, and bullet takeaways.${fileContextNote.trim() ? ` Focus instructions: ${fileContextNote.trim()}` : ''}`;
        const result = await studyChat(
          [
            {
              role: 'user',
              text: pdfPrompt,
              attachments: [{ kind: 'pdf', name: uploadName, dataUrl: pdfDataUrl }],
            },
          ],
          null,
          'explain'
        );
        summaryText = result.reply;
      } else {
        const effectiveOptions: SummaryOptions = {
          ...options,
          language: effectiveLanguage,
        };

        const rawText =
          sourceTab === 'url'
            ? subjectPrefix
            : sourceTab === 'upload' && uploadKind === 'textfile'
              ? `${subjectPrefix}${fileContextNote.trim() ? `${fileContextNote.trim()}\n\n` : ''}${fileTextContent}`
              : sourceTab === 'upload' && uploadKind === 'image'
                ? `${subjectPrefix}${fileContextNote.trim()}`.trim()
                : `${subjectPrefix}${text.trim()}`;

        summaryText = await generateSummary(
          rawText,
          effectiveOptions,
          sourceTab === 'upload' && uploadKind === 'image' && imageUrls.length > 0
            ? imageUrls
            : undefined,
          sourceTab === 'url' ? trimmedUrl : undefined
        );
      }

      if (!summaryText || !summaryText.trim()) {
        throw new Error('Could not generate a summary from this input.');
      }

      const derivedTitle =
        sourceTab === 'upload' && uploadName
          ? uploadName.replace(/\.[^/.]+$/, '')
          : sourceTab === 'url'
            ? trimmedUrl.replace(/^https?:\/\//, '').slice(0, 48)
            : text.trim().slice(0, 48) + (text.trim().length > 48 ? '...' : '');

      const newNote: Note = {
        id: `summary-${Date.now()}`,
        title: derivedTitle || `${subject} Summary`,
        originalText:
          sourceTab === 'url'
            ? trimmedUrl
            : sourceTab === 'upload'
              ? fileTextContent || `${uploadKind.toUpperCase()}: ${uploadName}`
              : text,
        summary: summaryText,
        date: new Date().toISOString(),
        folder: subject !== 'General' ? subject : 'Summaries',
        origin: 'summary',
        originDetail:
          sourceTab === 'url'
            ? 'Web Link'
            : sourceTab === 'upload'
              ? uploadKind === 'pdf'
                ? 'PDF Summary'
                : uploadKind === 'image'
                  ? 'Image Summary'
                  : 'File Summary'
              : options.mode,
      };

      setGeneratedNote(newNote);
      onSummaryComplete(newNote, { stayOnPage: true });
    } catch (error: unknown) {
      console.warn('Summarization failed:', error);
      setErrorMessage(
        formatGeminiErrorMessage(error, 'Failed to generate summary. Please try again.')
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCreateFlashcards = async () => {
    if (!generatedNote || isMakingFlashcards) return;
    setIsMakingFlashcards(true);
    try {
      const cards = await generateFlashcards(generatedNote.summary);
      if (!cards || cards.length === 0) {
        addToast({ title: 'Could not extract flashcards from this summary.', tone: 'warning' });
        return;
      }
      addFlashcardSet({
        id: `fc-${Date.now()}`,
        noteId: generatedNote.id,
        title: generatedNote.title,
        cards: cards.map((c, idx) => ({
          id: c.id || `card-${idx}-${Date.now()}`,
          question: c.question,
          answer: c.answer,
          mastery: 'unseen',
        })),
      });
      addToast({ title: `Created ${cards.length} flashcards`, tone: 'success' });
      onOpenFlashcards?.();
    } catch (err) {
      addToast({
        title: formatGeminiErrorMessage(err, 'Failed to create flashcards.'),
        tone: 'danger',
      });
    } finally {
      setIsMakingFlashcards(false);
    }
  };

  const handleCopySummary = async () => {
    if (!generatedNote?.summary) return;
    try {
      await navigator.clipboard.writeText(generatedNote.summary);
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      // Clipboard API unavailable in restricted context
    }
  };

  const downloadPDF = () => {
    if (!generatedNote) return;
    exportElementToPdf({
      element: previewContentRef.current,
      filename: generatedNote.title || 'summary',
      margin: 0.75,
      onError: () => {
        addToast({ title: 'Could not export PDF. Please try again.', tone: 'warning' });
      },
    });
  };

  return (
    <div className="max-w-[1480px] mx-auto px-[14px] py-[18px] md:px-[24px] lg:px-[31px] md:py-[28px] space-y-[18px]">
      <PageHeader
        eyebrow="Create learning material"
        title="New summary"
        description="Turn textbook pages, notes or a passage into structured study material."
        actions={
          <span className="inline-flex items-center rounded-[20px] px-[8px] py-[4px] text-[9px] font-extrabold bg-[#E9F6F1] dark:bg-emerald-500/15 text-[#187B62] dark:text-emerald-300">
            Supports PDF · Image · Text
          </span>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(280px,0.9fr)] gap-[15px] items-stretch">
        {/* Left: Input & Settings */}
        <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-[14px] sm:p-[18px] shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-[14px]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-[13px] font-extrabold text-[#172033] dark:text-white tracking-[-0.25px]">
              Choose your source
            </h2>
            <span className="inline-flex items-center rounded-[20px] px-[8px] py-[4px] text-[9px] font-extrabold bg-[#EDF2FF] dark:bg-blue-500/15 text-[#315FE8] dark:text-blue-300">
              Step 01
            </span>
          </div>

          {/* Segmented Source Tabs */}
          <div className="flex gap-[6px] p-[4px] rounded-[11px] bg-[#F4F6FA] dark:bg-[#0E1628]">
            {(
              [
                { id: 'upload', label: 'Upload file' },
                { id: 'text', label: 'Paste text' },
                { id: 'url', label: 'Web link' },
              ] as const
            ).map((tab) => {
              const active = sourceTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSourceTab(tab.id)}
                  className={cn(
                    'flex-1 py-[8px] px-[6px] rounded-[8px] text-[10px] font-bold transition-all',
                    active
                      ? 'bg-white dark:bg-[#162038] text-[#315FE8] dark:text-blue-300 shadow-[0_2px_7px_rgba(30,45,74,0.07)]'
                      : 'text-[#7A8599] dark:text-slate-400 hover:text-[#172033] dark:hover:text-slate-200'
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Source Tab Body */}
          {sourceTab === 'upload' && (
            <div className="space-y-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,.pdf,.txt,.md"
                multiple
                onChange={handleFileChange}
                className="sr-only"
                aria-label="Upload textbook pages, PDF, or text file"
              />
              {uploadKind === 'none' ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full min-h-[135px] flex flex-col items-center justify-center text-center p-[18px] rounded-[14px] border-[1.5px] border-dashed border-[#CBD5E6] dark:border-[#2E4068] bg-[#FBFCFF] dark:bg-[#0E1628] hover:border-[#829CE9] dark:hover:border-[#3B82F6] hover:bg-[#F8FAFF] dark:hover:bg-[#16233F] transition-colors"
                >
                  <div className="w-[38px] h-[38px] rounded-[12px] bg-[#EDF2FF] dark:bg-blue-500/15 text-[#315FE8] dark:text-blue-400 grid place-items-center mb-[8px]">
                    <Upload className="w-[19px] h-[19px]" />
                  </div>
                  <b className="text-[11px] font-bold text-[#172033] dark:text-slate-100">
                    Drop files here or browse
                  </b>
                  <span className="text-[9px] text-[#748097] dark:text-slate-400 mt-0.5">
                    Upload up to {MAX_UPLOAD_IMAGES} images, a PDF (up to 2.2 MB), or a text file
                  </span>
                </button>
              ) : (
                <div className="rounded-[14px] border border-[#E7EBF3] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#0E1628] p-3.5 space-y-3">
                  {uploadKind === 'image' && imageUrls.length === 1 && (
                    <div className="relative rounded-[10px] bg-white dark:bg-[#131C31] p-1.5">
                      <img
                        src={imageUrls[0]}
                        alt="Uploaded textbook preview"
                        className="w-full max-h-[200px] object-contain rounded-[8px]"
                      />
                      <button
                        type="button"
                        onClick={() => removeSingleImage(0)}
                        aria-label="Remove image 1"
                        className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full bg-white/95 dark:bg-[#162038]/95 border border-[#E7EBF3] dark:border-[#24324D] text-[#C94D5B] dark:text-rose-300 flex items-center justify-center shadow-sm hover:bg-[#FFF0F2]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                  {uploadKind === 'image' && imageUrls.length > 1 && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {imageUrls.map((src, idx) => (
                        <div
                          key={`summary-img-${idx}`}
                          className="relative aspect-[4/3] rounded-[10px] border border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#131C31] overflow-hidden"
                        >
                          <img
                            src={src}
                            alt={`Uploaded textbook page ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded-[5px] bg-[#172033]/75 text-white text-[9px] font-bold">
                            {idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeSingleImage(idx)}
                            aria-label={`Remove image ${idx + 1}`}
                            className="absolute top-1 right-1 w-6 h-6 rounded-full bg-white/95 dark:bg-[#162038]/95 border border-[#E7EBF3] dark:border-[#24324D] text-[#C94D5B] dark:text-rose-300 flex items-center justify-center shadow-sm hover:bg-[#FFF0F2]"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-8 h-8 rounded-[9px] bg-[#EDF2FF] dark:bg-blue-500/15 text-[#315FE8] dark:text-blue-400 flex items-center justify-center shrink-0">
                        {uploadKind === 'image' ? (
                          <ImageIcon className="w-4 h-4" />
                        ) : (
                          <FileText className="w-4 h-4" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold text-[#172033] dark:text-slate-100 truncate">
                          {uploadName}
                        </p>
                        <p className="text-[9px] text-[#748097] dark:text-slate-400">
                          {uploadKind === 'pdf'
                            ? 'PDF document attached'
                            : uploadKind === 'image'
                              ? `${imageUrls.length} of ${MAX_UPLOAD_IMAGES} ${imageUrls.length === 1 ? 'image' : 'images'} ready`
                              : `${fileTextContent.length.toLocaleString()} characters loaded`}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {uploadKind === 'image' ? (
                        imageUrls.length < MAX_UPLOAD_IMAGES && (
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#162038] text-[10px] font-bold text-[#172033] dark:text-slate-200 hover:bg-[#F5F7FB]"
                          >
                            <Plus className="w-3 h-3 text-[#315FE8] dark:text-blue-400" />
                            Add more
                          </button>
                        )
                      ) : (
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="px-2.5 py-1.5 rounded-[8px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#162038] text-[10px] font-bold text-[#172033] dark:text-slate-200 hover:bg-[#F5F7FB]"
                        >
                          Replace
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={clearUploadedFile}
                        aria-label="Remove files"
                        className="p-1.5 rounded-[8px] border border-[#F3CCD0] dark:border-rose-500/35 bg-[#FFF0F2] dark:bg-rose-500/15 text-[#C94D5B] dark:text-rose-300"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={fileContextNote}
                    onChange={(e) => setFileContextNote(e.target.value)}
                    placeholder="Optional focus (e.g., summarize formulas & definitions only)..."
                    className="w-full px-3 py-2 rounded-[9px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#131C31] text-[11px] text-[#172033] dark:text-slate-100 placeholder:text-[#94A3B8] outline-none focus:border-[#315FE8]"
                  />
                </div>
              )}
            </div>
          )}

          {sourceTab === 'text' && (
            <div className="grid gap-[6px]">
              <label
                htmlFor="summary-source-text"
                className="text-[10px] font-bold text-[#566177] dark:text-slate-300"
              >
                Paste the content
              </label>
              <textarea
                id="summary-source-text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && hasActiveInput && isOnline && !isProcessing) {
                    e.preventDefault();
                    void handleSummarize();
                  }
                }}
                placeholder="Paste a paragraph, textbook section or your class notes..."
                className="w-full min-h-[135px] px-[11px] py-[10px] rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#0E1628] text-[11px] leading-[1.6] text-[#172033] dark:text-slate-100 placeholder:text-[#9AA4B5] resize-y outline-none focus:border-[#315FE8]"
              />
            </div>
          )}

          {sourceTab === 'url' && (
            <div className="space-y-2 py-1">
              <label
                htmlFor="summary-source-url"
                className="block text-[10px] font-bold text-[#566177] dark:text-slate-300"
              >
                Page URL
              </label>
              <div className="relative">
                <LinkIcon className="w-4 h-4 text-[#748097] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="summary-source-url"
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://example.com/lesson"
                  className="w-full h-[38px] pl-9 pr-3 rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#0E1628] text-[11px] text-[#172033] dark:text-slate-100 placeholder:text-[#9AA4B5] outline-none focus:border-[#315FE8]"
                />
              </div>
              {urlValidationError && (
                <p className="text-[10px] text-[#C94D5B] dark:text-rose-400">{urlValidationError}</p>
              )}
            </div>
          )}

          {/* Generation Settings matching .field-row */}
          <div className="space-y-[7px] sm:space-y-[10px]">
            <div className="grid grid-cols-2 gap-[7px] sm:gap-[10px]">
              <div className="grid gap-[6px]">
                <label className="text-[10px] font-bold text-[#566177] dark:text-slate-300">
                  Subject
                </label>
                <select
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full border border-[#D9E0EC] dark:border-[#24324D] rounded-[10px] bg-white dark:bg-[#0E1628] px-[11px] py-[10px] text-[11px] text-[#172033] dark:text-slate-100 outline-none focus:border-[#315FE8]"
                >
                  <option value="Mathematics">Mathematics</option>
                  <option value="Physical Science">Physical Science</option>
                  <option value="Life Science">Life Science</option>
                  <option value="History">History</option>
                  <option value="Geography">Geography</option>
                  <option value="Bengali">Bengali</option>
                  <option value="English">English</option>
                  <option value="General">General</option>
                </select>
              </div>

              <div className="grid gap-[6px]">
                <label className="text-[10px] font-bold text-[#566177] dark:text-slate-300">
                  Summary style
                </label>
                <select
                  value={options.mode}
                  onChange={(e) => setOptions({ ...options, mode: e.target.value })}
                  className="w-full border border-[#D9E0EC] dark:border-[#24324D] rounded-[10px] bg-white dark:bg-[#0E1628] px-[11px] py-[10px] text-[11px] text-[#172033] dark:text-slate-100 outline-none focus:border-[#315FE8]"
                >
                  <option value="Study notes">Exam-ready notes</option>
                  <option value="Simple explanation">Detailed explanation</option>
                  <option value="Exam revision mode">Quick revision</option>
                  <option value="Key points only">Key points only</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-[7px] sm:gap-[10px]">
              <div className="grid gap-[6px]">
                <label className="text-[10px] font-bold text-[#566177] dark:text-slate-300">
                  Length
                </label>
                <select
                  value={options.length}
                  onChange={(e) => setOptions({ ...options, length: e.target.value })}
                  className="w-full border border-[#D9E0EC] dark:border-[#24324D] rounded-[10px] bg-white dark:bg-[#0E1628] px-[11px] py-[10px] text-[11px] text-[#172033] dark:text-slate-100 outline-none focus:border-[#315FE8]"
                >
                  <option value="25%">Short</option>
                  <option value="50%">Medium</option>
                  <option value="75%">Long</option>
                </select>
              </div>
              <div className="grid gap-[6px]">
                <label className="text-[10px] font-bold text-[#566177] dark:text-slate-300">
                  Format
                </label>
                <select
                  value={options.format}
                  onChange={(e) => setOptions({ ...options, format: e.target.value })}
                  className="w-full border border-[#D9E0EC] dark:border-[#24324D] rounded-[10px] bg-white dark:bg-[#0E1628] px-[11px] py-[10px] text-[11px] text-[#172033] dark:text-slate-100 outline-none focus:border-[#315FE8]"
                >
                  <option value="Paragraph">Paragraph</option>
                  <option value="Bullet points">Bullets</option>
                </select>
              </div>
            </div>
          </div>

          {errorMessage && (
            <ErrorBanner
              message={errorMessage}
              canRetry={Boolean(hasActiveInput && isOnline)}
              isRetrying={isProcessing}
              onRetry={handleSummarize}
            />
          )}

          <PrimaryButton
            variant="brand"
            fullWidth
            onClick={handleSummarize}
            disabled={!hasActiveInput || !isOnline || isProcessing}
            loading={isProcessing}
            loadingText="Generating summary..."
            leftIcon={!isOnline ? <WifiOff className="w-4 h-4" /> : undefined}
            rightIcon={!isProcessing && isOnline ? <ArrowRight className="w-3.5 h-3.5" /> : undefined}
            className="!min-h-[38px] !rounded-[10px] !text-[11px] !font-bold !bg-[#315FE8] hover:!bg-[#2448C7] shadow-[0_5px_13px_rgba(49,95,232,0.22)]"
          >
            {!isOnline ? 'Offline — connect to summarize' : 'Generate study summary'}
          </PrimaryButton>
          <p className="text-[10px] text-[#748097] dark:text-slate-400 text-center">
            Your source is saved automatically to My Notes after generation.
          </p>
        </div>

        {/* Right: Preview Workspace matching .summary-preview */}
        <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] overflow-hidden shadow-[0_4px_18px_rgba(25,41,74,0.045)] flex flex-col">
          <div className="px-[17px] py-[16px] bg-[linear-gradient(120deg,#eff3ff,#f9faff)] dark:from-[#17233F] dark:to-[#131C31] border-b border-[#E7EBF3] dark:border-[#24324D]">
            <small className="block text-[9px] text-[#315FE8] dark:text-blue-400 font-extrabold uppercase tracking-[1px]">
              Preview workspace
            </small>
            <h3 className="font-display text-[17px] font-extrabold text-[#172033] dark:text-white tracking-[-0.5px] mt-[5px] mb-[3px]">
              {generatedNote ? generatedNote.title : 'Your summary will appear here'}
            </h3>
            <span className="text-[10px] text-[#748097] dark:text-slate-400">
              {generatedNote
                ? `${generatedNote.originDetail || 'Study Summary'} · Saved to My Notes`
                : 'Choose a source to get started'}
            </span>
          </div>

          <div className="p-[17px] flex-1 flex flex-col">
            {isProcessing ? (
              <div className="my-auto py-8">
                <LoadingState
                  title="Reading your source material..."
                  description="Extracting core concepts, definitions, and exam-ready structure."
                  className="border-0 shadow-none p-0 bg-transparent dark:bg-transparent"
                />
              </div>
            ) : generatedNote ? (
              <div className="flex-1 flex flex-col space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#EDF0F5] dark:border-[#24324D]">
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-[#187B62] dark:text-emerald-400">
                    <Check className="w-3.5 h-3.5" />
                    Saved to library
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5 print:hidden">
                    <SecondaryButton
                      onClick={() => void handleCopySummary()}
                      leftIcon={
                        copiedSummary ? (
                          <Check className="w-3.5 h-3.5 text-[#187B62] dark:text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )
                      }
                      className="!min-h-[32px] !px-2.5 !py-1 !text-[10px] !rounded-[9px]"
                    >
                      {copiedSummary ? 'Copied' : 'Copy'}
                    </SecondaryButton>
                    <SecondaryButton
                      onClick={downloadPDF}
                      leftIcon={<Download className="w-3.5 h-3.5" />}
                      className="!min-h-[32px] !px-2.5 !py-1 !text-[10px] !rounded-[9px]"
                    >
                      PDF
                    </SecondaryButton>
                    <SecondaryButton
                      onClick={handleCreateFlashcards}
                      disabled={isMakingFlashcards}
                      leftIcon={<Layers className="w-3.5 h-3.5" />}
                      className="!min-h-[32px] !px-2.5 !py-1 !text-[10px] !rounded-[9px]"
                    >
                      {isMakingFlashcards ? 'Creating...' : 'Flashcards'}
                    </SecondaryButton>
                    {onOpenNote && (
                      <SecondaryButton
                        active
                        onClick={() => onOpenNote(generatedNote.id)}
                        rightIcon={<ExternalLink className="w-3.5 h-3.5" />}
                        className="!min-h-[32px] !px-2.5 !py-1 !text-[10px] !rounded-[9px]"
                      >
                        Open Note
                      </SecondaryButton>
                    )}
                  </div>
                </div>

                <div
                  ref={previewContentRef}
                  className="prose prose-sm prose-blue dark:prose-invert max-w-none text-[#172033] dark:text-slate-200 prose-headings:font-display prose-headings:text-[#172033] dark:prose-headings:text-white max-h-[480px] overflow-y-auto pr-1"
                >
                  <MathContent>{generatedNote.summary}</MathContent>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col justify-between gap-4">
                <div className="text-center py-[34px] px-[12px] text-[#9AA4B4] dark:text-slate-400">
                  <div className="text-[28px] leading-none mb-[10px]">▤</div>
                  <b className="block text-[11px] font-bold text-[#68758B] dark:text-slate-200">
                    Ready when you are
                  </b>
                  <span className="text-[9px] block mt-1">
                    A clean, organised preview will appear in this space.
                  </span>
                </div>

                <div className="rounded-[10px] bg-[#F0F8F6] dark:bg-emerald-950/30 text-[#367C68] dark:text-emerald-300 p-[11px] text-[9px] leading-relaxed">
                  Tip: Use a clear textbook photo with the full paragraph visible for better results.
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
