import React, { useRef, useState } from 'react';
import {
  Type,
  Image as ImageIcon,
  Link as LinkIcon,
  Upload,
  X,
  WifiOff,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { prepareImageDataUrl } from '../lib/imageUtils';
import { ErrorBanner } from './ErrorBanner';

export type StudioInputMode = 'text' | 'image' | 'url';

interface StudyInputStudioProps {
  title: string;
  subtitle: string;
  inputType: StudioInputMode;
  onInputTypeChange: (type: StudioInputMode) => void;
  allowUrl?: boolean;
  textLabel?: string;
  imageLabel?: string;
  urlLabel?: string;
  text: string;
  onTextChange: (value: string) => void;
  textPlaceholder: string;
  imageUrl: string;
  onImageChange: (url: string) => void;
  imageContextPlaceholder?: string;
  url?: string;
  onUrlChange?: (value: string) => void;
  urlPlaceholder?: string;
  examples?: { label: string; value: string }[];
  isProcessing: boolean;
  isOnline: boolean;
  offlineMessage?: string;
  requireOnline?: boolean;
  canSubmit: boolean;
  onSubmit: () => void;
  submitLabel: string;
  processingLabel: string;
  submitIcon?: React.ReactNode;
  errorMessage: string | null;
  onErrorChange: (msg: string | null) => void;
  footerLeft?: React.ReactNode;
  belowCard?: React.ReactNode;
}

export function StudyInputStudio({
  title,
  subtitle,
  inputType,
  onInputTypeChange,
  allowUrl = false,
  textLabel = 'Text',
  imageLabel = 'Image',
  urlLabel = 'Link',
  text,
  onTextChange,
  textPlaceholder,
  imageUrl,
  onImageChange,
  imageContextPlaceholder = 'Add additional instructions or context (optional)...',
  url = '',
  onUrlChange,
  urlPlaceholder = 'https://example.com/article',
  examples,
  isProcessing,
  isOnline,
  offlineMessage = 'Internet connection required to run AI generation.',
  requireOnline = true,
  canSubmit,
  onSubmit,
  submitLabel,
  processingLabel,
  submitIcon,
  errorMessage,
  onErrorChange,
  footerLeft,
  belowCard,
}: StudyInputStudioProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const processFile = async (file: File) => {
    onErrorChange(null);
    try {
      const prepared = await prepareImageDataUrl(file);
      onImageChange(prepared);
    } catch (error: unknown) {
      onErrorChange(
        error instanceof Error ? error.message : 'Failed to load the selected image.'
      );
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processFile(file);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await processFile(file);
    }
  };

  const blockedOffline = requireOnline && !isOnline;

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 md:px-8 md:py-10 space-y-6 pb-24 md:pb-12">
      {/* Page Header */}
      <div className="space-y-1.5">
        <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight text-balance">
          {title}
        </h2>
        <p className="text-sm sm:text-base text-slate-500 max-w-2xl">
          {subtitle}
        </p>
      </div>

      {/* Unified Studio Surface */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
        {/* Segmented Mode Bar */}
        <div className="px-4 sm:px-6 pt-4 pb-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Input source"
            className="inline-flex items-center p-1 bg-slate-100 rounded-xl gap-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={inputType === 'text'}
              onClick={() => onInputTypeChange('text')}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                inputType === 'text'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Type className="w-4 h-4 text-blue-600" />
              {textLabel}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inputType === 'image'}
              onClick={() => onInputTypeChange('image')}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                inputType === 'image'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ImageIcon className="w-4 h-4 text-blue-600" />
              {imageLabel}
            </button>
            {allowUrl && (
              <button
                type="button"
                role="tab"
                aria-selected={inputType === 'url'}
                onClick={() => onInputTypeChange('url')}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                  inputType === 'url'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LinkIcon className="w-4 h-4 text-blue-600" />
                {urlLabel}
              </button>
            )}
          </div>

          {inputType === 'text' && text.length > 0 && (
            <div className="flex items-center gap-3 text-xs text-slate-400 tabular-nums">
              <span>{text.length.toLocaleString()} chars</span>
              <button
                type="button"
                onClick={() => onTextChange('')}
                className="text-slate-500 hover:text-slate-800 font-medium transition-colors"
              >
                Clear
              </button>
            </div>
          )}
        </div>

        {/* Input Stage */}
        <div className="p-4 sm:p-6">
          {inputType === 'text' && (
            <div className="space-y-4">
              <textarea
                value={text}
                onChange={(e) => onTextChange(e.target.value)}
                placeholder={textPlaceholder}
                className="w-full h-56 sm:h-64 resize-none outline-none text-slate-800 text-base sm:text-[17px] leading-relaxed placeholder:text-slate-400 bg-transparent"
              />
              {examples && examples.length > 0 && !text.trim() && (
                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-slate-400 mr-1">Try an example:</span>
                  {examples.map((ex) => (
                    <button
                      key={ex.label}
                      type="button"
                      onClick={() => onTextChange(ex.value)}
                      className="text-xs font-medium text-slate-600 hover:text-blue-700 bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-200 px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap"
                    >
                      {ex.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {inputType === 'image' && (
            <div className="space-y-4">
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileChange}
                accept="image/*"
                className="hidden"
              />
              {imageUrl ? (
                <div className="relative h-64 rounded-xl bg-slate-50 border border-slate-200 overflow-hidden flex items-center justify-center p-3">
                  <img
                    src={imageUrl}
                    alt="Uploaded study material"
                    className="max-w-full max-h-full object-contain rounded-lg"
                  />
                  <div className="absolute top-3 right-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[36px] px-3 py-1.5 bg-white/95 backdrop-blur-sm border border-slate-200 text-slate-700 hover:text-slate-900 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Replace
                    </button>
                    <button
                      type="button"
                      onClick={() => onImageChange('')}
                      className="min-h-[36px] px-3 py-1.5 bg-slate-900/90 hover:bg-slate-900 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors"
                      aria-label="Clear image"
                    >
                      <X className="w-3.5 h-3.5" />
                      Clear
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => fileInputRef.current?.click()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  onDrop={handleDrop}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  className={`h-60 rounded-xl border-2 border-dashed flex flex-col items-center justify-center text-center px-6 cursor-pointer transition-colors ${
                    isDragging
                      ? 'border-blue-500 bg-blue-50/70'
                      : 'border-slate-200 bg-slate-50/60 hover:bg-slate-50 hover:border-slate-300'
                  }`}
                >
                  <div className="w-12 h-12 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center mb-3">
                    <Upload className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-semibold text-slate-800">
                    Click to upload or drag and drop an image
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Textbook pages, handwritten notes, or diagrams · JPG, PNG, WebP, HEIC
                  </p>
                </div>
              )}

              {imageUrl && (
                <textarea
                  value={text}
                  onChange={(e) => onTextChange(e.target.value)}
                  placeholder={imageContextPlaceholder}
                  className="w-full h-24 resize-none outline-none text-slate-800 text-sm sm:text-base bg-slate-50 border border-slate-200 rounded-xl p-3.5 focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition-all placeholder:text-slate-400"
                />
              )}
            </div>
          )}

          {inputType === 'url' && allowUrl && (
            <div className="h-56 sm:h-64 flex flex-col items-center justify-center px-2">
              <div className="w-full max-w-xl space-y-2">
                <label className="block text-xs font-semibold text-slate-500">
                  Article or study page URL
                </label>
                <div className="relative">
                  <LinkIcon className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
                  <input
                    type="url"
                    value={url}
                    onChange={(e) => onUrlChange?.(e.target.value)}
                    placeholder={urlPlaceholder}
                    className="w-full pl-11 pr-4 py-3.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition-all text-base text-slate-900 placeholder:text-slate-400"
                  />
                </div>
                <p className="text-xs text-slate-400">
                  Provide any public webpage link and Pro will read and summarize the main content.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Studio Action Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {footerLeft ? (
              footerLeft
            ) : !isOnline ? (
              <span className="text-xs font-medium text-amber-800 flex items-center gap-1.5">
                <WifiOff className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                {offlineMessage}
              </span>
            ) : (
              <span className="text-xs text-slate-400">
                Supports math equations, diagrams, and multi-language output
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onSubmit}
            disabled={isProcessing || blockedOffline || !canSubmit}
            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-7 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-semibold transition-all disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 active:scale-[0.99]"
          >
            {isProcessing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {processingLabel}
              </>
            ) : blockedOffline ? (
              <>
                <WifiOff className="w-4 h-4" />
                Offline
              </>
            ) : (
              <>
                {submitIcon}
                {submitLabel}
              </>
            )}
          </button>
        </div>
      </div>

      {errorMessage && (
        <ErrorBanner
          message={errorMessage}
          canRetry={Boolean(canSubmit && !blockedOffline && !isProcessing)}
          isRetrying={isProcessing}
          onRetry={onSubmit}
        />
      )}

      {belowCard}
    </div>
  );
}
