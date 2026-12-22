import React, { useId, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Image as ImageIcon, Link as LinkIcon, Plus, Type, Upload, X, WifiOff } from 'lucide-react';
import { SegmentedControl, SegmentedOption } from './SegmentedControl';
import { Surface } from './Surface';
import { PrimaryButton } from './Button';
import { ErrorBanner } from '../ErrorBanner';

export type SourceInputType = 'text' | 'image' | 'url';

interface SourceWorkspaceProps {
  inputType: SourceInputType;
  onInputTypeChange: (type: SourceInputType) => void;
  allowUrl?: boolean;
  textLabel?: string;
  textValue: string;
  onTextChange: (val: string) => void;
  textPlaceholder: string;
  imageUrls: string[];
  onImageFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRemoveImage: (index: number) => void;
  onClearImage: () => void;
  maxImages?: number;
  imageContextPlaceholder?: string;
  urlValue?: string;
  onUrlChange?: (val: string) => void;
  urlError?: string | null;
  onSubmit: () => void;
  isProcessing: boolean;
  canSubmit: boolean;
  isOnline: boolean;
  offlineNotice?: string;
  offlineAllowsQueue?: boolean;
  submitLabel: string;
  loadingLabel: string;
  submitIcon?: React.ReactNode;
  errorMessage?: string | null;
  layoutIdPrefix: string;
  footerLeft?: React.ReactNode;
  children?: React.ReactNode;
}

export function SourceWorkspace({
  inputType,
  onInputTypeChange,
  allowUrl = false,
  textLabel = 'Study text or topic',
  textValue,
  onTextChange,
  textPlaceholder,
  imageUrls,
  onImageFile,
  onRemoveImage,
  onClearImage,
  maxImages = 5,
  imageContextPlaceholder = 'Add extra instructions or focus points (optional)...',
  urlValue = '',
  onUrlChange,
  urlError,
  onSubmit,
  isProcessing,
  canSubmit,
  isOnline,
  offlineNotice = 'Internet connection required to run AI generation.',
  offlineAllowsQueue = false,
  submitLabel,
  loadingLabel,
  submitIcon,
  errorMessage,
  layoutIdPrefix,
  footerLeft,
  children,
}: SourceWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textAreaId = useId();
  const imageContextId = useId();
  const urlInputId = useId();
  const fileInputId = useId();

  const segmentOptions: SegmentedOption<SourceInputType>[] = [
    { value: 'text', label: textLabel === 'Topic' ? 'Topic' : 'Text', icon: <Type className="w-4 h-4" /> },
    { value: 'image', label: 'Image', icon: <ImageIcon className="w-4 h-4" /> },
    ...(allowUrl ? [{ value: 'url' as const, label: 'Link', icon: <LinkIcon className="w-4 h-4" /> }] : []),
  ];

  const isSubmitDisabled = isProcessing || !canSubmit || (!offlineAllowsQueue && !isOnline);
  const showFooterLeft = Boolean(footerLeft) || !isOnline;
  const hasImages = imageUrls.length > 0;
  const canAddMoreImages = imageUrls.length < maxImages;

  return (
    <div className="space-y-4">
      <Surface variant="elevated" padding="none" className="overflow-hidden">
        <div className="px-4 sm:px-5 pt-3.5 pb-3 border-b border-[#E7EBF3] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#0E1628]/80 flex items-center justify-between gap-3">
          <SegmentedControl
            options={segmentOptions}
            value={inputType}
            onChange={onInputTypeChange}
            layoutId={`${layoutIdPrefix}-source-tabs`}
            ariaLabel="Input source type"
            fullWidth
            className="sm:w-auto sm:min-w-[240px]"
          />
        </div>

        <div className="p-4 sm:p-5">
          {inputType === 'text' && (
            <div>
              <label htmlFor={textAreaId} className="sr-only">
                {textLabel}
              </label>
              <textarea
                id={textAreaId}
                value={textValue}
                onChange={(e) => onTextChange(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !isSubmitDisabled) {
                    e.preventDefault();
                    onSubmit();
                  }
                }}
                placeholder={textPlaceholder}
                className="w-full min-h-[160px] sm:min-h-[195px] p-3.5 rounded-[12px] bg-[#FBFBFF] dark:bg-[#0E1628] border border-[#D9E0EC] dark:border-[#24324D] text-[14px] sm:text-[15px] leading-relaxed text-[#172033] dark:text-slate-100 placeholder:text-[#9AA4B5] dark:placeholder:text-slate-500 resize-y outline-none transition-all focus:bg-white dark:focus:bg-[#131C31] focus:border-[#315FE8] dark:focus:border-[#3B82F6] focus:ring-2 focus:ring-[#315FE8]/15"
              />
            </div>
          )}

          {inputType === 'image' && (
            <div className="space-y-3">
              <input
                id={fileInputId}
                type="file"
                ref={fileInputRef}
                onChange={onImageFile}
                accept="image/*"
                multiple
                className="sr-only"
                aria-label="Upload images"
              />
              {!hasImages ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full min-h-[160px] sm:min-h-[195px] flex flex-col items-center justify-center text-center px-6 py-6 rounded-[14px] border-[1.5px] border-dashed border-[#CBD5E6] dark:border-[#2E4068] bg-[#FBFCFF] dark:bg-[#0E1628] hover:bg-[#F5F8FF] dark:hover:bg-[#16233F] hover:border-[#829CE9] dark:hover:border-[#3B82F6] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/35"
                >
                  <div className="w-11 h-11 rounded-[12px] bg-[#EDF2FF] dark:bg-blue-500/15 text-[#315FE8] dark:text-blue-400 flex items-center justify-center mb-2.5 border border-[#DCE5FD] dark:border-blue-500/30">
                    <Upload className="w-5 h-5" />
                  </div>
                  <span className="font-display text-sm font-bold text-[#172033] dark:text-slate-100">
                    Drop images here or browse
                  </span>
                  <span className="text-xs text-[#748097] dark:text-slate-400 mt-1">
                    Upload up to {maxImages} textbook pages or photos (JPG, PNG, WebP)
                  </span>
                </button>
              ) : (
                <AnimatePresence mode="wait">
                  <motion.div
                    key="uploaded-image-preview"
                    initial={{ opacity: 0, scale: 0.985 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.985 }}
                    transition={{ duration: 0.2 }}
                    className="space-y-3"
                  >
                    {imageUrls.length === 1 ? (
                      <div className="relative rounded-[14px] border border-[#E7EBF3] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#0E1628] overflow-hidden p-2">
                        <img
                          src={imageUrls[0]}
                          alt="Uploaded study page 1"
                          className="w-full max-h-[240px] object-contain rounded-[10px] mx-auto"
                        />
                        <button
                          type="button"
                          onClick={() => onRemoveImage(0)}
                          aria-label="Remove image 1"
                          className="absolute top-3 right-3 w-8 h-8 rounded-full bg-white/95 dark:bg-[#162038]/95 border border-[#E7EBF3] dark:border-[#24324D] text-[#C94D5B] dark:text-rose-300 flex items-center justify-center shadow-sm hover:bg-[#FFF0F2] dark:hover:bg-rose-500/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/35"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                        {imageUrls.map((url, idx) => (
                          <div
                            key={`source-img-${idx}`}
                            className="relative aspect-[4/3] rounded-[12px] border border-[#E7EBF3] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#0E1628] overflow-hidden"
                          >
                            <img
                              src={url}
                              alt={`Uploaded study page ${idx + 1}`}
                              className="w-full h-full object-cover"
                            />
                            <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-[6px] bg-[#172033]/75 text-white text-[10px] font-bold">
                              {idx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() => onRemoveImage(idx)}
                              aria-label={`Remove image ${idx + 1}`}
                              className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-white/95 dark:bg-[#162038]/95 border border-[#E7EBF3] dark:border-[#24324D] text-[#C94D5B] dark:text-rose-300 flex items-center justify-center shadow-sm hover:bg-[#FFF0F2] dark:hover:bg-rose-500/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/35"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#748097] dark:text-slate-400">
                        {imageUrls.length} of {maxImages} {imageUrls.length === 1 ? 'image' : 'images'} attached
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {canAddMoreImages && (
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-[10px] border border-[#D9E0EC] dark:border-[#24324D] bg-white dark:bg-[#162038] hover:bg-[#F5F7FB] dark:hover:bg-[#1C2946] text-xs font-semibold text-[#172033] dark:text-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/35"
                          >
                            <Plus className="w-3.5 h-3.5 text-[#315FE8] dark:text-blue-400" />
                            Add more
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={onClearImage}
                          className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-[10px] border border-[#F3CCD0] dark:border-rose-500/35 bg-[#FFF0F2] dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 text-xs font-semibold text-[#C94D5B] dark:text-rose-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/35"
                        >
                          <X className="w-3.5 h-3.5" />
                          {imageUrls.length === 1 ? 'Remove' : 'Clear all'}
                        </button>
                      </div>
                    </div>
                  </motion.div>
                </AnimatePresence>
              )}

              {hasImages && (
                <div>
                  <label htmlFor={imageContextId} className="sr-only">
                    Optional instructions
                  </label>
                  <textarea
                    id={imageContextId}
                    value={textValue}
                    onChange={(e) => onTextChange(e.target.value)}
                    placeholder={imageContextPlaceholder}
                    className="w-full h-20 p-3 rounded-[12px] bg-[#FBFBFF] dark:bg-[#0E1628] border border-[#D9E0EC] dark:border-[#24324D] text-sm text-[#172033] dark:text-slate-100 placeholder:text-[#9AA4B5] dark:placeholder:text-slate-500 resize-none outline-none transition-all focus:bg-white dark:focus:bg-[#131C31] focus:border-[#315FE8] dark:focus:border-[#3B82F6] focus:ring-2 focus:ring-[#315FE8]/15"
                  />
                </div>
              )}
            </div>
          )}

          {inputType === 'url' && allowUrl && onUrlChange && (
            <div className="py-4 sm:py-5 space-y-2">
              <label htmlFor={urlInputId} className="sr-only">
                Web link
              </label>
              <div className="relative">
                <LinkIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#748097] dark:text-slate-400 w-4 h-4 pointer-events-none" />
                <input
                  id={urlInputId}
                  type="url"
                  value={urlValue}
                  onChange={(e) => onUrlChange(e.target.value)}
                  placeholder="https://example.com/lesson"
                  className="w-full min-h-[46px] pl-10 pr-4 py-2.5 bg-[#FBFBFF] dark:bg-[#0E1628] border border-[#D9E0EC] dark:border-[#24324D] rounded-[10px] outline-none focus:bg-white dark:focus:bg-[#131C31] focus:border-[#315FE8] dark:focus:border-[#3B82F6] focus:ring-2 focus:ring-[#315FE8]/15 transition-all text-sm text-[#172033] dark:text-slate-100 placeholder:text-[#9AA4B5] dark:placeholder:text-slate-500"
                />
              </div>
              {urlError && <p className="text-xs text-[#C94D5B] dark:text-rose-400">{urlError}</p>}
            </div>
          )}
        </div>

        {children}

        <div
          className={`px-4 sm:px-5 py-3 border-t border-[#E7EBF3] dark:border-[#24324D] bg-[#F8FAFF] dark:bg-[#0E1628]/80 flex flex-col sm:flex-row sm:items-center gap-3 ${
            showFooterLeft ? 'justify-between' : 'justify-end'
          }`}
        >
          {showFooterLeft && (
            <div className="flex items-center gap-2 min-w-0">
              {footerLeft ? (
                footerLeft
              ) : (
                <span className="text-xs text-[#C27A25] dark:text-amber-400 flex items-center gap-1.5 font-medium">
                  <WifiOff className="w-3.5 h-3.5 shrink-0" />
                  <span>{offlineNotice}</span>
                </span>
              )}
            </div>
          )}

          <PrimaryButton
            variant="brand"
            onClick={onSubmit}
            disabled={isSubmitDisabled}
            loading={isProcessing}
            loadingText={loadingLabel}
            leftIcon={!isOnline && !offlineAllowsQueue ? <WifiOff className="w-4 h-4" /> : submitIcon}
            className="w-full sm:w-auto sm:min-w-[160px]"
          >
            {!isOnline && !offlineAllowsQueue ? 'Offline' : submitLabel}
          </PrimaryButton>
        </div>
      </Surface>

      {errorMessage && <ErrorBanner message={errorMessage} />}
    </div>
  );
}
