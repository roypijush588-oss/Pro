import React, { useId, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Image as ImageIcon, Link as LinkIcon, Type, Upload, RefreshCw, X, WifiOff } from 'lucide-react';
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
  imageUrl: string;
  onImageFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onClearImage: () => void;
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
  imageUrl,
  onImageFile,
  onClearImage,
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

  return (
    <div className="space-y-4">
      <Surface variant="elevated" padding="none" className="overflow-hidden">
        <div className="px-4 sm:px-5 pt-3.5 pb-3 border-b border-[#E5E7EB] bg-[#F8FAFC]/60 flex items-center justify-between gap-3">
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
                placeholder={textPlaceholder}
                className="w-full min-h-[160px] sm:min-h-[200px] p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E5E7EB] text-[15px] sm:text-base leading-relaxed text-[#111827] placeholder:text-[#94A3B8] resize-y outline-none transition-all focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/20"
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
                className="sr-only"
                aria-label="Upload image"
              />
              {!imageUrl ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full min-h-[160px] sm:min-h-[200px] flex flex-col items-center justify-center text-center px-6 py-6 rounded-2xl border-2 border-dashed border-[#CBD5E1] bg-[#F8FAFC] hover:bg-[#EFF6FF]/45 hover:border-[#93C5FD] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/40"
                >
                  <div className="w-12 h-12 rounded-2xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center mb-3 border border-[#DBEAFE]">
                    <Upload className="w-5 h-5" />
                  </div>
                  <span className="font-display text-sm sm:text-base font-semibold text-[#111827]">
                    Upload photo
                  </span>
                  <span className="text-xs text-[#64748B] mt-1">
                    JPG, PNG, or WebP
                  </span>
                </button>
              ) : (
                <AnimatePresence mode="wait">
                  <motion.div
                    key="uploaded-image-preview"
                    initial={{ opacity: 0, scale: 0.985 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.985 }}
                    transition={{ duration: 0.22 }}
                    className="space-y-3"
                  >
                    <div className="relative rounded-2xl border border-[#E5E7EB] bg-[#F8FAFC] overflow-hidden p-2">
                      <img
                        src={imageUrl}
                        alt="Uploaded study page preview"
                        className="w-full max-h-[240px] object-contain rounded-xl mx-auto"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#111827] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Replace
                      </button>
                      <button
                        type="button"
                        onClick={onClearImage}
                        className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-semibold text-rose-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/35"
                      >
                        <X className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    </div>
                  </motion.div>
                </AnimatePresence>
              )}

              {imageUrl && (
                <div>
                  <label htmlFor={imageContextId} className="sr-only">
                    Optional instructions
                  </label>
                  <textarea
                    id={imageContextId}
                    value={textValue}
                    onChange={(e) => onTextChange(e.target.value)}
                    placeholder={imageContextPlaceholder}
                    className="w-full h-20 p-3 rounded-xl bg-[#F8FAFC] border border-[#E5E7EB] text-sm text-[#111827] placeholder:text-[#94A3B8] resize-none outline-none transition-all focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/20"
                  />
                </div>
              )}
            </div>
          )}

          {inputType === 'url' && allowUrl && onUrlChange && (
            <div className="py-4 sm:py-6 space-y-2">
              <label htmlFor={urlInputId} className="sr-only">
                Web link
              </label>
              <div className="relative">
                <LinkIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#64748B] w-4 h-4 pointer-events-none" />
                <input
                  id={urlInputId}
                  type="url"
                  value={urlValue}
                  onChange={(e) => onUrlChange(e.target.value)}
                  placeholder="https://example.com"
                  className="w-full min-h-[48px] pl-10 pr-4 py-3 bg-[#F8FAFC] border border-[#E5E7EB] rounded-xl outline-none focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/20 transition-all text-[15px] text-[#111827] placeholder:text-[#94A3B8]"
                />
              </div>
              {urlError && <p className="text-xs text-rose-600">{urlError}</p>}
            </div>
          )}
        </div>

        {children}

        <div
          className={`px-4 sm:px-5 py-3 border-t border-[#E5E7EB] bg-[#F8FAFC]/80 flex flex-col sm:flex-row sm:items-center gap-3 ${
            showFooterLeft ? 'justify-between' : 'justify-end'
          }`}
        >
          {showFooterLeft && (
            <div className="flex items-center gap-2 min-w-0">
              {footerLeft ? (
                footerLeft
              ) : (
                <span className="text-xs text-[#C2410C] flex items-center gap-1.5 font-medium">
                  <WifiOff className="w-3.5 h-3.5 shrink-0" />
                  <span>{offlineNotice}</span>
                </span>
              )}
            </div>
          )}

          <PrimaryButton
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
