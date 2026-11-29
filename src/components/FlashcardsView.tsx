import React, { useState, useRef } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { useStore } from '../store/useStore';
import { generateFlashcards, formatGeminiErrorMessage } from '../lib/gemini';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  BrainCircuit,
  ChevronRight,
  ChevronLeft,
  RefreshCw,
  Download,
  WifiOff,
  ArrowLeft,
  Layers,
} from 'lucide-react';
import html2pdf from 'html2pdf.js';
import { PageHeader, SectionHeader } from './ui/Typography';
import { Surface } from './ui/Surface';
import { SelectField } from './ui/InputField';
import { PrimaryButton, SecondaryButton, IconButton } from './ui/Button';
import { ProgressIndicator } from './ui/ProgressIndicator';
import { EmptyState } from './ui/EmptyState';
import { ErrorBanner } from './ErrorBanner';

export function FlashcardsView() {
  const { notes, flashcardSets, addFlashcardSet } = useStore();
  const [selectedNoteId, setSelectedNoteId] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [currentSetId, setCurrentSetId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isOnline = useOnlineStatus();
  const shouldReduceMotion = useReducedMotion();

  const [currentCardIndex, setCurrentCardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);

  const contentRef = useRef<HTMLDivElement>(null);

  const downloadPDF = () => {
    if (!contentRef.current) return;
    const element = contentRef.current;
    const opt = {
      margin: 1,
      filename: 'flashcards.pdf',
      image: { type: 'jpeg' as const, quality: 0.98 },
      html2canvas: { scale: 2 },
      jsPDF: { unit: 'in' as const, format: 'letter', orientation: 'portrait' as const },
    };
    html2pdf().set(opt).from(element).save();
  };

  const activeSet = flashcardSets.find((s) => s.id === currentSetId);

  const handleGenerate = async () => {
    if (!selectedNoteId) return;
    if (!isOnline) {
      setErrorMessage(
        'Generating new flashcards requires an internet connection. Your existing sets remain available offline.'
      );
      return;
    }
    const note = notes.find((n) => n.id === selectedNoteId);
    if (!note) return;

    setErrorMessage(null);
    setIsGenerating(true);
    try {
      const cards = await generateFlashcards(note.summary);
      const newSet = {
        id: Date.now().toString(),
        noteId: note.id,
        title: `${note.title} Flashcards`,
        cards,
      };
      addFlashcardSet(newSet);
      setCurrentSetId(newSet.id);
      setCurrentCardIndex(0);
      setIsFlipped(false);
    } catch (error: unknown) {
      console.error('Failed to generate flashcards', error);
      setErrorMessage(formatGeminiErrorMessage(error, 'Failed to generate flashcards.'));
    } finally {
      setIsGenerating(false);
    }
  };

  const nextCard = () => {
    if (activeSet && currentCardIndex < activeSet.cards.length - 1) {
      setIsFlipped(false);
      setTimeout(() => setCurrentCardIndex((prev) => prev + 1), 140);
    }
  };

  const prevCard = () => {
    if (currentCardIndex > 0) {
      setIsFlipped(false);
      setTimeout(() => setCurrentCardIndex((prev) => prev - 1), 140);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 md:px-8 py-6 sm:py-8 space-y-6">
      <PageHeader
        eyebrow="Flashcards"
        icon={<BrainCircuit className="w-4 h-4" />}
        title="Active recall decks"
        description="Convert your saved Madhyamik notes into flip cards and review them offline anytime."
      />

      {!activeSet && (
        <Surface variant="elevated" padding="md" className="space-y-3">
          <div className="flex flex-col md:flex-row gap-3 md:items-end">
            <div className="flex-1">
              <SelectField
                label="Select a saved note"
                value={selectedNoteId}
                onChange={(e) => setSelectedNoteId(e.target.value)}
              >
                <option value="">-- Choose a note --</option>
                {notes.map((note) => (
                  <option key={note.id} value={note.id}>
                    {note.title}
                  </option>
                ))}
              </SelectField>
            </div>
            <PrimaryButton
              variant="brand"
              onClick={handleGenerate}
              disabled={!selectedNoteId || !isOnline}
              loading={isGenerating}
              loadingText="Generating..."
              leftIcon={!isOnline ? <WifiOff className="w-4 h-4" /> : undefined}
              className="w-full md:w-auto"
            >
              {!isOnline ? 'Offline' : 'Generate Cards'}
            </PrimaryButton>
          </div>
          {!isOnline && (
            <p className="text-xs text-[#C2410C] flex items-center gap-1.5 font-medium">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              <span>
                Generating new flashcards requires a connection. Saved sets below work offline.
              </span>
            </p>
          )}
        </Surface>
      )}

      {errorMessage && <ErrorBanner message={errorMessage} />}

      {!activeSet && flashcardSets.length === 0 && (
        <EmptyState
          icon={<Layers className="w-6 h-6" />}
          title="No flashcard decks yet"
          description={
            notes.length > 0
              ? 'Choose one of your saved notes above and tap Generate Cards to create a recall deck.'
              : 'Save a note in New Summary or Study Mode first, then turn it into interactive flashcards here.'
          }
        />
      )}

      {!activeSet && flashcardSets.length > 0 && (
        <section className="space-y-3.5">
          <SectionHeader
            title="Your Flashcard Decks"
            meta={`${flashcardSets.length} set${flashcardSets.length === 1 ? '' : 's'}`}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {flashcardSets.map((set) => (
              <motion.button
                key={set.id}
                type="button"
                whileTap={{ scale: 0.985 }}
                onClick={() => {
                  setCurrentSetId(set.id);
                  setCurrentCardIndex(0);
                  setIsFlipped(false);
                }}
                className="text-left bg-white p-4 rounded-2xl border border-[#E5E7EB] shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-[#BFDBFE] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35"
              >
                <h4 className="font-display font-semibold text-sm sm:text-base text-[#111827] line-clamp-2">
                  {set.title}
                </h4>
                <p className="text-xs text-[#64748B] mt-2 tabular-nums">
                  {set.cards.length} card{set.cards.length === 1 ? '' : 's'}
                </p>
              </motion.button>
            ))}
          </div>
        </section>
      )}

      {activeSet && (
        <div className="space-y-6" ref={contentRef}>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setCurrentSetId(null)}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-2 text-sm font-medium text-[#64748B] hover:text-[#111827] rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35 print:hidden"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Sets</span>
              </button>

              <span className="text-sm font-semibold text-[#111827] tabular-nums">
                Card {currentCardIndex + 1} of {activeSet.cards.length}
              </span>

              <IconButton
                label="Download flashcards PDF"
                onClick={downloadPDF}
                className="print:hidden"
              >
                <Download className="w-4 h-4" />
              </IconButton>
            </div>

            <ProgressIndicator current={currentCardIndex + 1} total={activeSet.cards.length} />
          </div>

          {/* Tactile Flashcard with keyboard accessibility & reduced-motion support */}
          <div className="flex flex-col items-center">
            {shouldReduceMotion ? (
              <button
                type="button"
                onClick={() => setIsFlipped((prev) => !prev)}
                aria-label={`Flashcard ${currentCardIndex + 1}: showing ${isFlipped ? 'answer' : 'question'}. Press Enter or Space to flip.`}
                className={`w-full max-w-2xl min-h-[300px] sm:min-h-[320px] rounded-3xl px-6 sm:px-10 py-12 flex flex-col items-center justify-center text-center border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/45 ${
                  isFlipped
                    ? 'bg-[#2563EB] border-[#1D4ED8] text-white'
                    : 'bg-white border-[#DBEAFE] text-[#111827] shadow-sm'
                }`}
              >
                <AnimatePresence mode="wait">
                  <motion.div
                    key={isFlipped ? 'back' : 'front'}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.16 }}
                    className="space-y-4 w-full"
                  >
                    <span
                      className={`text-xs font-bold uppercase tracking-widest block ${
                        isFlipped ? 'text-[#BFDBFE]' : 'text-[#2563EB]'
                      }`}
                    >
                      {isFlipped ? 'Answer' : 'Question'}
                    </span>
                    <p className="font-display text-lg sm:text-2xl font-semibold leading-snug break-words">
                      {isFlipped
                        ? activeSet.cards[currentCardIndex].answer
                        : activeSet.cards[currentCardIndex].question}
                    </p>
                  </motion.div>
                </AnimatePresence>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsFlipped((prev) => !prev)}
                aria-label={`Flashcard ${currentCardIndex + 1}: showing ${isFlipped ? 'answer' : 'question'}. Press Enter or Space to flip.`}
                className="relative w-full max-w-2xl h-80 perspective-1000 cursor-pointer select-none text-left rounded-3xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/45 focus-visible:ring-offset-2"
              >
                <motion.div
                  className="w-full h-full relative transform-style-3d"
                  style={{
                    transformStyle: 'preserve-3d',
                    WebkitTransformStyle: 'preserve-3d',
                  }}
                  animate={{ rotateY: isFlipped ? 180 : 0 }}
                  transition={{ duration: 0.45, type: 'spring', stiffness: 260, damping: 24 }}
                >
                  {/* Front */}
                  <div
                    className="absolute inset-0 backface-hidden bg-white rounded-3xl border border-[#DBEAFE] shadow-[0_6px_24px_rgba(37,99,235,0.08)] px-6 sm:px-10 py-12 flex flex-col items-center justify-center text-center overflow-y-auto"
                    style={{
                      backfaceVisibility: 'hidden',
                      WebkitBackfaceVisibility: 'hidden',
                      transform: 'rotateY(0deg) translateZ(1px)',
                      pointerEvents: isFlipped ? 'none' : 'auto',
                    }}
                    aria-hidden={isFlipped}
                  >
                    <span className="absolute top-5 left-6 text-xs font-bold text-[#2563EB] uppercase tracking-widest">
                      Question
                    </span>
                    <h3 className="font-display text-lg sm:text-2xl font-semibold text-[#111827] break-words max-w-full leading-snug">
                      {activeSet.cards[currentCardIndex].question}
                    </h3>
                    <span className="absolute bottom-5 text-xs font-medium text-[#64748B] flex items-center gap-1.5">
                      <RefreshCw className="w-3.5 h-3.5" />
                      Tap card to reveal answer
                    </span>
                  </div>

                  {/* Back */}
                  <div
                    className="absolute inset-0 backface-hidden bg-[#2563EB] rounded-3xl shadow-[0_10px_28px_rgba(37,99,235,0.22)] px-6 sm:px-10 py-12 flex flex-col items-center justify-center text-center overflow-y-auto"
                    style={{
                      backfaceVisibility: 'hidden',
                      WebkitBackfaceVisibility: 'hidden',
                      transform: 'rotateY(180deg) translateZ(1px)',
                      pointerEvents: isFlipped ? 'auto' : 'none',
                    }}
                    aria-hidden={!isFlipped}
                  >
                    <span className="absolute top-5 left-6 text-xs font-bold text-[#BFDBFE] uppercase tracking-widest">
                      Answer
                    </span>
                    <p className="text-lg sm:text-xl font-medium text-white break-words max-w-full leading-relaxed">
                      {activeSet.cards[currentCardIndex].answer}
                    </p>
                    <span className="absolute bottom-5 text-xs font-medium text-[#DBEAFE] flex items-center gap-1.5">
                      <RefreshCw className="w-3.5 h-3.5" />
                      Tap card to show question
                    </span>
                  </div>
                </motion.div>
              </button>
            )}

            <div className="flex items-center gap-3 mt-6 print:hidden">
              <IconButton
                label="Previous flashcard"
                onClick={prevCard}
                disabled={currentCardIndex === 0}
              >
                <ChevronLeft className="w-5 h-5" />
              </IconButton>

              <SecondaryButton
                leftIcon={<RefreshCw className="w-4 h-4" />}
                onClick={() => setIsFlipped((prev) => !prev)}
              >
                {isFlipped ? 'Show Question' : 'Flip Card'}
              </SecondaryButton>

              <IconButton
                label="Next flashcard"
                onClick={nextCard}
                disabled={currentCardIndex === activeSet.cards.length - 1}
              >
                <ChevronRight className="w-5 h-5" />
              </IconButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
