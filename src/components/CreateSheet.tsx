import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Plus, Settings, X } from 'lucide-react';

interface CreateSheetProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTab: (tab: string) => void;
  onOpenSettings?: () => void;
}

function ScanSummarizeArtwork() {
  return (
    <svg viewBox="0 0 64 56" className="w-12 h-11" aria-hidden="true">
      <rect x="16" y="4" width="32" height="40" rx="5" fill="#CBD5E1" />
      <rect x="21" y="10" width="22" height="3" rx="1.5" fill="#64748B" />
      <rect x="21" y="16" width="18" height="3" rx="1.5" fill="#94A3B8" />
      <rect x="21" y="22" width="14" height="3" rx="1.5" fill="#94A3B8" />
      <path d="M16 34l4-4 3 3 4-4 4 4 4-4 4 4 4-4 5 5v5H16z" fill="#60A5FA" opacity="0.25" />
      <polygon points="18,34 20.5,39.5 26,40 22,44 23,49.5 18,46.5 13,49.5 14,44 10,40 15.5,39.5" fill="#FACC15" stroke="#1E293B" strokeWidth="1.5" />
      <polygon points="32,32 34.5,37.5 40,38 36,42 37,47.5 32,44.5 27,47.5 28,42 24,38 29.5,37.5" fill="#FDE047" stroke="#1E293B" strokeWidth="1.5" />
      <polygon points="46,34 48.5,39.5 54,40 50,44 51,49.5 46,46.5 41,49.5 42,44 38,40 43.5,39.5" fill="#FACC15" stroke="#1E293B" strokeWidth="1.5" />
    </svg>
  );
}

function StudyTutorArtwork() {
  return (
    <svg viewBox="0 0 64 56" className="w-12 h-11" aria-hidden="true">
      <polygon points="22,16 38,22 22,28 6,22" fill="#3B82F6" stroke="#1D4ED8" strokeWidth="1.5" />
      <path d="M12 25v8c0 3 4.5 5 10 5s10-2 10-5v-8l-10 4-10-4z" fill="#2563EB" />
      <line x1="36" y1="23" x2="36" y2="35" stroke="#FACC15" strokeWidth="2" strokeLinecap="round" />
      <circle cx="36" cy="36.5" r="2" fill="#FACC15" />
      <circle cx="49" cy="24" r="9" fill="#FDE047" stroke="#EAB308" strokeWidth="1.5" />
      <rect x="45.5" y="33" width="7" height="4" rx="1.5" fill="#94A3B8" />
      <path d="M49 11v3M58 16l-2.5 2M40 16l2.5 2M60 25h-3" stroke="#FDE047" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function SolveHomeworkArtwork() {
  return (
    <svg viewBox="0 0 64 56" className="w-12 h-11" aria-hidden="true">
      <text x="8" y="21" fill="#60A5FA" fontSize="14" fontWeight="700" fontFamily="sans-serif">
        math
      </text>
      <text x="6" y="36" fill="#93C5FD" fontSize="13" fontWeight="600" fontFamily="sans-serif">
        ±
      </text>
      <path d="M16 40l4 5 5-13h10" fill="none" stroke="#93C5FD" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <text x="27" y="45" fill="#93C5FD" fontSize="13" fontWeight="700">
        +
      </text>
      <g transform="translate(46 28) rotate(32)">
        <rect x="-4" y="-14" width="8" height="24" rx="2" fill="#FB923C" stroke="#1E293B" strokeWidth="1.4" />
        <rect x="-4" y="-16" width="8" height="5" rx="1.5" fill="#F472B6" stroke="#1E293B" strokeWidth="1.4" />
        <polygon points="-4,10 4,10 0,17" fill="#FDE68A" stroke="#1E293B" strokeWidth="1.4" />
      </g>
    </svg>
  );
}

function CreateNotesArtwork() {
  return (
    <svg viewBox="0 0 64 56" className="w-12 h-11" aria-hidden="true">
      <rect x="14" y="9" width="28" height="36" rx="4" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.5" />
      <circle cx="19" cy="9" r="2" fill="#94A3B8" />
      <circle cx="25" cy="9" r="2" fill="#94A3B8" />
      <circle cx="31" cy="9" r="2" fill="#94A3B8" />
      <circle cx="37" cy="9" r="2" fill="#94A3B8" />
      <line x1="20" y1="19" x2="36" y2="19" stroke="#F59E0B" strokeWidth="2" strokeLinecap="round" />
      <line x1="20" y1="26" x2="36" y2="26" stroke="#F59E0B" strokeWidth="2" strokeLinecap="round" />
      <line x1="20" y1="33" x2="31" y2="33" stroke="#F59E0B" strokeWidth="2" strokeLinecap="round" />
      <g transform="translate(45 29) rotate(34)">
        <rect x="-3.5" y="-13" width="7" height="22" rx="1.5" fill="#3B82F6" stroke="#1E293B" strokeWidth="1.4" />
        <polygon points="-3.5,9 3.5,9 0,15" fill="#FDE68A" stroke="#1E293B" strokeWidth="1.4" />
      </g>
    </svg>
  );
}

function QuestionBankArtwork() {
  return (
    <svg viewBox="0 0 64 56" className="w-12 h-11" aria-hidden="true">
      <rect x="6" y="13" width="24" height="22" rx="5" fill="#7DD3FC" />
      <polygon points="10,35 16,35 10,41" fill="#7DD3FC" />
      <text x="18" y="29" textAnchor="middle" fill="#0F172A" fontSize="16" fontWeight="800">
        ?
      </text>
      <circle cx="40" cy="17" r="7" fill="#C084FC" />
      <text x="40" y="21" textAnchor="middle" fill="#0F172A" fontSize="10" fontWeight="800">
        ?
      </text>
      <circle cx="54" cy="21" r="6" fill="#FB7185" />
      <text x="54" y="24.5" textAnchor="middle" fill="#0F172A" fontSize="9" fontWeight="800">
        ?
      </text>
      <circle cx="38" cy="36" r="5.5" fill="#FB923C" />
      <text x="38" y="39.5" textAnchor="middle" fill="#0F172A" fontSize="9" fontWeight="800">
        ?
      </text>
      <circle cx="51" cy="37" r="7.5" fill="#FACC15" />
      <text x="51" y="41" textAnchor="middle" fill="#0F172A" fontSize="11" fontWeight="800">
        ?
      </text>
    </svg>
  );
}

function QuickRevisionArtwork() {
  return (
    <svg viewBox="0 0 64 56" className="w-12 h-11" aria-hidden="true">
      <rect x="12" y="10" width="32" height="36" rx="6" fill="#1E293B" stroke="#38BDF8" strokeWidth="1.5" />
      <line x1="18" y1="19" x2="36" y2="19" stroke="#64748B" strokeWidth="2.5" strokeLinecap="round" />
      <line x1="18" y1="27" x2="31" y2="27" stroke="#64748B" strokeWidth="2.5" strokeLinecap="round" />
      <polygon points="44,10 34,27 42,27 38,44 52,23 44,23" fill="#FACC15" stroke="#1E293B" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

const QUICK_CREATE_ITEMS = [
  {
    id: 'new',
    label: 'Scan & Summarize',
    artwork: ScanSummarizeArtwork,
  },
  {
    id: 'study',
    label: 'Ask Study Tutor',
    artwork: StudyTutorArtwork,
  },
  {
    id: 'homework',
    label: 'Solve Homework',
    artwork: SolveHomeworkArtwork,
  },
  {
    id: 'notemaker',
    label: 'Create Notes',
    artwork: CreateNotesArtwork,
  },
  {
    id: 'questions',
    label: 'Build Question Bank',
    artwork: QuestionBankArtwork,
  },
  {
    id: 'revision',
    label: 'Quick Revision',
    artwork: QuickRevisionArtwork,
  },
];

export function CreateSheet({ isOpen, onClose, onSelectTab, onOpenSettings }: CreateSheetProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 print:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Create Quick Sheet"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#020617]/75 backdrop-blur-[2px]"
            aria-hidden="true"
          />

          <motion.div
            initial={{ opacity: 0, y: 28, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 w-full sm:max-w-lg bg-white dark:bg-[#101829] rounded-t-3xl sm:rounded-3xl border border-gray-200 dark:border-[#24324D] shadow-2xl overflow-visible pb-safe"
          >
            {/* Top Centered + Handle Badge matching Mockup 4 */}
            <div className="flex justify-center -mt-6">
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Create Quick Sheet"
                className="w-12 h-12 rounded-2xl bg-white dark:bg-[#1B253A] border border-gray-200 dark:border-[#2C3D5E] text-gray-900 dark:text-white shadow-lg flex items-center justify-center hover:bg-gray-50 dark:hover:bg-[#23304A] transition-colors"
              >
                <Plus className="w-6 h-6" />
              </button>
            </div>

            <div className="px-5 pt-3 pb-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-xl font-bold text-gray-900 dark:text-white tracking-tight">
                  Create Quick Sheet
                </h2>
                <div className="flex items-center gap-1">
                  {onOpenSettings && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSettings();
                      }}
                      aria-label="App Settings and Daily Goal"
                      title="App Settings & Daily Goal"
                      className="w-8 h-8 rounded-xl inline-flex items-center justify-center text-gray-400 dark:text-slate-400 hover:text-gray-700 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-[#1C2946] transition-colors"
                    >
                      <Settings className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close"
                    className="w-8 h-8 rounded-xl inline-flex items-center justify-center text-gray-400 dark:text-slate-400 hover:text-gray-700 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-[#1C2946] transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                {QUICK_CREATE_ITEMS.map((item) => {
                  const Artwork = item.artwork;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelectTab(item.id);
                        onClose();
                      }}
                      className="flex flex-col items-start justify-between text-left gap-2.5 p-3 sm:p-3.5 rounded-2xl bg-[#F8FAFC] dark:bg-[#172236] border border-gray-200 dark:border-[#26344F] hover:border-blue-400 dark:hover:border-[#3B82F6]/70 hover:bg-white dark:hover:bg-[#1C2942] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/45"
                    >
                      <div className="w-full flex items-center justify-center pt-0.5">
                        <Artwork />
                      </div>
                      <span className="font-display text-[13px] sm:text-sm font-semibold text-gray-900 dark:text-white leading-snug">
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
