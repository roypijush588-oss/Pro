import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  motion,
  AnimatePresence,
  useReducedMotion,
  useMotionValue,
  useTransform,
  type PanInfo,
} from 'motion/react';
import { useStore, type FlashcardMastery } from '../store/useStore';
import { generateFlashcards, generateQuiz, generateSpeech, formatGeminiErrorMessage } from '../lib/gemini';
import { base64WavToObjectUrl, prepareTextForSpeech } from '../lib/speechText';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  ChevronRight,
  ChevronLeft,
  Download,
  WifiOff,
  ArrowLeft,
  Layers,
  RotateCcw,
  Volume2,
  VolumeX,
  Loader2,
  Sparkles,
} from 'lucide-react';
import html2pdf from 'html2pdf.js';
import { MathContent } from './MathContent';
import { PageHeader, SectionHeader } from './ui/Typography';
import { Surface } from './ui/Surface';
import { SelectField } from './ui/InputField';
import { PrimaryButton, SecondaryButton, IconButton } from './ui/Button';
import { EmptyState } from './ui/EmptyState';
import { ErrorBanner } from './ErrorBanner';
import { cn } from '../lib/utils';

interface FlashcardsViewProps {
  onPracticeAsQuiz?: () => void;
}

export function FlashcardsView({ onPracticeAsQuiz }: FlashcardsViewProps) {
  const {
    notes,
    flashcardSets,
    activeFlashcardSetId,
    setActiveFlashcardSetId,
    addFlashcardSet,
    setFlashcardMastery,
    resetFlashcardSetMastery,
    addQuizSet,
    setActiveQuizSetId,
    recordStudyActivity,
    addToast,
  } = useStore();

  const [selectedNoteId, setSelectedNoteId] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isGeneratingQuiz, setIsGeneratingQuiz] = useState(false);
  const [showDeckBrowser, setShowDeckBrowser] = useState(false);
  const [currentSetId, setCurrentSetId] = useState<string | null>(
    () => activeFlashcardSetId || flashcardSets[0]?.id || null
  );
  const [reviewLearningOnly, setReviewLearningOnly] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isOnline = useOnlineStatus();
  const shouldReduceMotion = useReducedMotion();

  const [currentCardIndex, setCurrentCardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);

  // Audio playback state for reading card front/back aloud
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const audioSessionRef = useRef(0);

  const contentRef = useRef<HTMLDivElement>(null);
  const dragX = useMotionValue(0);
  const dragRotate = useTransform(dragX, [-180, 0, 180], [-7, 0, 7]);
  const learnHintOpacity = useTransform(dragX, [-140, -35, 0], [1, 0.35, 0]);
  const gotItHintOpacity = useTransform(dragX, [0, 35, 140], [0, 0.35, 1]);

  useEffect(() => {
    if (
      activeFlashcardSetId &&
      flashcardSets.some((s) => s.id === activeFlashcardSetId) &&
      activeFlashcardSetId !== currentSetId
    ) {
      setCurrentSetId(activeFlashcardSetId);
      setShowDeckBrowser(false);
      setCurrentCardIndex(0);
      setIsFlipped(false);
      setReviewLearningOnly(false);
    } else if (!showDeckBrowser && !currentSetId && flashcardSets.length > 0) {
      setCurrentSetId(flashcardSets[0].id);
    }
  }, [activeFlashcardSetId, flashcardSets, currentSetId, showDeckBrowser]);

  const stopCardAudio = () => {
    audioSessionRef.current += 1;
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setIsSpeaking(false);
    setIsLoadingAudio(false);
  };

  useEffect(() => {
    return () => {
      stopCardAudio();
    };
  }, []);

  const activeSet = showDeckBrowser
    ? undefined
    : flashcardSets.find((s) => s.id === currentSetId);

  const stats = useMemo(() => {
    if (!activeSet) {
      return { total: 0, mastered: 0, learning: 0, unseen: 0 };
    }
    const total = activeSet.cards.length;
    const mastered = activeSet.cards.filter((c) => c.mastery === 'mastered').length;
    const learning = activeSet.cards.filter((c) => c.mastery === 'learning').length;
    const unseen = Math.max(0, total - mastered - learning);
    return { total, mastered, learning, unseen };
  }, [activeSet]);

  const visibleCards = useMemo(() => {
    if (!activeSet) return [];
    if (!reviewLearningOnly) return activeSet.cards;
    const learningCards = activeSet.cards.filter((c) => c.mastery === 'learning');
    return learningCards.length > 0 ? learningCards : activeSet.cards;
  }, [activeSet, reviewLearningOnly]);

  const safeCardIndex =
    visibleCards.length > 0 ? Math.min(currentCardIndex, visibleCards.length - 1) : 0;
  const activeCard = visibleCards[safeCardIndex];

  useEffect(() => {
    if (reviewLearningOnly && stats.learning === 0) {
      setReviewLearningOnly(false);
      setCurrentCardIndex(0);
    }
  }, [reviewLearningOnly, stats.learning]);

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
        cards: cards.map((c) => ({ ...c, mastery: 'unseen' as const })),
        updatedAt: new Date().toISOString(),
      };
      addFlashcardSet(newSet);
      setCurrentSetId(newSet.id);
      setShowDeckBrowser(false);
      setActiveFlashcardSetId(newSet.id);
      setCurrentCardIndex(0);
      setIsFlipped(false);
      setReviewLearningOnly(false);
      recordStudyActivity(1);
    } catch (error: unknown) {
      console.warn('Failed to generate flashcards', error);
      setErrorMessage(formatGeminiErrorMessage(error, 'Failed to generate flashcards.'));
    } finally {
      setIsGenerating(false);
    }
  };

  const handlePracticeAsQuiz = async () => {
    if (!activeSet) return;
    if (!isOnline) {
      addToast({
        title: 'Offline mode',
        description: 'Connect to the internet to turn this deck into a fresh quiz.',
        tone: 'warning',
      });
      return;
    }

    const linkedNote = notes.find((n) => n.id === activeSet.noteId);
    const cardsSource = activeSet.cards
      .map((c, i) => `Q${i + 1}: ${c.question}\nA${i + 1}: ${c.answer}`)
      .join('\n\n')
      .trim();
    const rawSource = linkedNote?.summary?.trim() || cardsSource;
    const sourceText = rawSource.slice(0, 48_000).trim();

    if (!sourceText) {
      addToast({
        title: 'No study content',
        description: 'Add cards or a note before creating a quiz.',
        tone: 'warning',
      });
      return;
    }

    setErrorMessage(null);
    setIsGeneratingQuiz(true);
    try {
      const questions = await generateQuiz(sourceText);
      const cleanTitle = activeSet.title.replace(/\s+Flashcards$/i, '').trim();
      const quizId = `quiz-${Date.now()}`;
      addQuizSet({
        id: quizId,
        noteId: activeSet.noteId || '',
        title: `${cleanTitle} Quiz`,
        questions,
        updatedAt: new Date().toISOString(),
      });
      setActiveQuizSetId(quizId);
      recordStudyActivity(1);
      addToast({
        title: 'Quiz created',
        description: `${questions.length} questions ready from "${cleanTitle}".`,
        tone: 'success',
      });
      onPracticeAsQuiz?.();
    } catch (error: unknown) {
      console.warn('Failed to convert deck to quiz', error);
      const friendlyMessage = formatGeminiErrorMessage(error, 'Failed to build quiz from flashcards.');
      setErrorMessage(friendlyMessage);
      addToast({
        title: 'Could not create quiz',
        description: friendlyMessage,
        tone: 'warning',
      });
    } finally {
      setIsGeneratingQuiz(false);
    }
  };

  const handleToggleCardAudio = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!activeCard) return;
    if (isSpeaking || isLoadingAudio) {
      stopCardAudio();
      return;
    }
    if (!isOnline) {
      addToast({
        title: 'Audio unavailable offline',
        description: 'Voice playback needs an internet connection.',
        tone: 'warning',
      });
      return;
    }

    const sessionId = audioSessionRef.current + 1;
    audioSessionRef.current = sessionId;
    setIsLoadingAudio(true);

    try {
      const rawText = isFlipped ? activeCard.answer : activeCard.question;
      const prepared = prepareTextForSpeech(rawText);
      if (!prepared) {
        stopCardAudio();
        return;
      }
      const base64Wav = await generateSpeech(prepared.slice(0, 600), 'Kore');
      if (audioSessionRef.current !== sessionId) return;
      if (!base64Wav) {
        throw new Error('Could not generate speech');
      }
      const url = base64WavToObjectUrl(base64Wav);
      if (audioSessionRef.current !== sessionId) {
        URL.revokeObjectURL(url);
        return;
      }
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => {
        if (audioSessionRef.current === sessionId) {
          stopCardAudio();
        }
      };
      audio.onerror = () => {
        if (audioSessionRef.current === sessionId) {
          stopCardAudio();
        }
      };
      setIsLoadingAudio(false);
      setIsSpeaking(true);
      await audio.play();
    } catch {
      if (audioSessionRef.current === sessionId) {
        stopCardAudio();
        addToast({
          title: 'Could not play card audio',
          tone: 'warning',
        });
      }
    }
  };

  const selectCardIndex = (nextIndex: number) => {
    stopCardAudio();
    setIsFlipped(false);
    setTimeout(() => setCurrentCardIndex(nextIndex), 110);
  };

  const nextCard = () => {
    if (safeCardIndex < visibleCards.length - 1) {
      selectCardIndex(safeCardIndex + 1);
    }
  };

  const prevCard = () => {
    if (safeCardIndex > 0) {
      selectCardIndex(safeCardIndex - 1);
    }
  };

  const gradeCurrentCard = (mastery: FlashcardMastery) => {
    if (!activeSet || !activeCard) return;
    stopCardAudio();
    setFlashcardMastery(activeSet.id, activeCard.id, mastery);
    recordStudyActivity(1);

    if (reviewLearningOnly && mastery === 'mastered') {
      // Filtered list will shrink by 1; stay cleanly within bounds
      setIsFlipped(false);
      setCurrentCardIndex((prev) => Math.max(0, Math.min(prev, Math.max(0, visibleCards.length - 2))));
      return;
    }

    if (safeCardIndex < visibleCards.length - 1) {
      selectCardIndex(safeCardIndex + 1);
    } else {
      setIsFlipped(false);
    }
  };

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.x > 90 || info.velocity.x > 450) {
      gradeCurrentCard('mastered');
    } else if (info.offset.x < -90 || info.velocity.x < -450) {
      gradeCurrentCard('learning');
    }
  };

  const masteredPct = stats.total > 0 ? Math.round((stats.mastered / stats.total) * 100) : 0;
  const learningPct = stats.total > 0 ? Math.round((stats.learning / stats.total) * 100) : 0;
  const allMastered = stats.total > 0 && stats.mastered === stats.total;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 md:px-8 py-3.5 sm:py-6 space-y-4 sm:space-y-5">
      {!activeSet && (
        <PageHeader
          title="Flashcards"
          description="Flip, swipe to grade mastery, or turn any deck into a quiz."
        />
      )}

      {!activeSet && (
        <Surface variant="elevated" padding="md" className="space-y-3">
          <div className="flex flex-col md:flex-row gap-3 md:items-end">
            <div className="flex-1">
              <SelectField
                label="Generate from Saved History"
                value={selectedNoteId}
                onChange={(e) => setSelectedNoteId(e.target.value)}
              >
                <option value="">Choose a note or summary...</option>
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
              loadingText="Creating..."
              leftIcon={!isOnline ? <WifiOff className="w-4 h-4" /> : undefined}
              className="w-full md:w-auto"
            >
              {!isOnline ? 'Offline' : 'Create Deck'}
            </PrimaryButton>
          </div>
          {!isOnline && (
            <p className="text-xs text-orange-600 dark:text-amber-400 flex items-center gap-1.5 font-medium">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              <span>Offline — saved decks still work.</span>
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
              ? 'Select a saved item above to generate flashcards, or create them from any Study Chat reply.'
              : 'Save a note or study chat first to generate flashcards.'
          }
        />
      )}

      {!activeSet && flashcardSets.length > 0 && (
        <section className="space-y-3.5">
          <SectionHeader title="Your Decks" meta={`${flashcardSets.length}`} />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {flashcardSets.map((set) => {
              const total = set.cards.length;
              const mastered = set.cards.filter((c) => c.mastery === 'mastered').length;
              const learning = set.cards.filter((c) => c.mastery === 'learning').length;
              const mPct = total > 0 ? Math.round((mastered / total) * 100) : 0;
              const lPct = total > 0 ? Math.round((learning / total) * 100) : 0;

              return (
                <motion.button
                  key={set.id}
                  type="button"
                  whileTap={{ scale: 0.985 }}
                  onClick={() => {
                    setCurrentSetId(set.id);
                    setShowDeckBrowser(false);
                    setActiveFlashcardSetId(set.id);
                    setCurrentCardIndex(0);
                    setIsFlipped(false);
                    setReviewLearningOnly(false);
                  }}
                  className="text-left bg-white dark:bg-[#131C31] p-4 rounded-2xl border border-[#E5E7EB] dark:border-[#24324D] shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-[#BFDBFE] dark:hover:border-[#3B82F6]/60 hover:bg-[#F8FAFC] dark:hover:bg-[#18233E] transition-colors flex flex-col justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40"
                >
                  <div>
                    <h4 className="font-display font-semibold text-sm sm:text-base text-[#111827] dark:text-slate-100 line-clamp-2">
                      {set.title}
                    </h4>
                    <p className="text-xs text-[#64748B] dark:text-slate-400 mt-1.5 tabular-nums">
                      {total} card{total === 1 ? '' : 's'} · {mastered} mastered
                    </p>
                  </div>

                  <div className="h-1.5 w-full rounded-full bg-[#E5E7EB] dark:bg-[#24324D] overflow-hidden flex">
                    {mPct > 0 && (
                      <div className="h-full bg-emerald-500 transition-all" style={{ width: `${mPct}%` }} />
                    )}
                    {lPct > 0 && (
                      <div className="h-full bg-amber-500 transition-all" style={{ width: `${lPct}%` }} />
                    )}
                  </div>
                </motion.button>
              );
            })}
          </div>
        </section>
      )}

      {activeSet && activeCard && (
        <div className="space-y-4" ref={contentRef}>
          {/* Top Deck Header */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 print:hidden">
              <button
                type="button"
                onClick={() => {
                  stopCardAudio();
                  setShowDeckBrowser(true);
                  setCurrentSetId(null);
                  setActiveFlashcardSetId(null);
                  setReviewLearningOnly(false);
                }}
                aria-label="Back to all decks"
                className="inline-flex items-center gap-1 min-h-[28px] px-2 -ml-1 rounded-lg text-xs font-semibold text-[#64748B] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white hover:bg-[#F1F5F9] dark:hover:bg-[#162038] transition-colors shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Decks</span>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                {stats.learning > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      stopCardAudio();
                      setReviewLearningOnly((prev) => !prev);
                      setCurrentCardIndex(0);
                      setIsFlipped(false);
                    }}
                    className={cn(
                      'min-h-[28px] px-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors',
                      reviewLearningOnly
                        ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                        : 'text-[#2563EB] dark:text-blue-400 hover:bg-[#EFF6FF] dark:hover:bg-[#162038]'
                    )}
                  >
                    {reviewLearningOnly ? `Learning (${stats.learning})` : `Review (${stats.learning})`}
                  </button>
                )}

                {(stats.learning > 0 || stats.mastered > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      resetFlashcardSetMastery(activeSet.id);
                      setReviewLearningOnly(false);
                      setCurrentCardIndex(0);
                      setIsFlipped(false);
                    }}
                    aria-label="Reset mastery progress"
                    title="Reset mastery"
                    className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-[#64748B] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white hover:bg-[#F1F5F9] dark:hover:bg-[#162038] transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}

                <IconButton
                  size="sm"
                  label="Download flashcards PDF"
                  onClick={downloadPDF}
                >
                  <Download className="w-3.5 h-3.5" />
                </IconButton>
              </div>
            </div>

            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#111827] dark:text-white tracking-tight leading-tight">
              {activeSet.title.replace(/\s+Flashcards$/i, '')}
            </h1>
          </div>

          {/* Exact Split Mastery Progress Box matching Mockup 3 */}
          <div className="rounded-xl border border-[#E5E7EB] dark:border-[#263554] bg-white dark:bg-[#0D1424] overflow-hidden flex items-stretch">
            <div className="px-3.5 py-2 border-r border-[#E5E7EB] dark:border-[#263554] flex items-center justify-center shrink-0 bg-[#F8FAFC] dark:bg-[#0B1120]">
              <span className="font-display text-base font-bold text-[#111827] dark:text-white tabular-nums">
                {safeCardIndex + 1}{' '}
                <span className="text-[#64748B] dark:text-slate-400 font-medium">
                  / {visibleCards.length}
                </span>
              </span>
            </div>

            <div className="flex-1 min-w-0 flex flex-col justify-between">
              <div className="h-3 w-full bg-[#E2E8F0] dark:bg-[#3A2E14] flex overflow-hidden">
                {masteredPct > 0 && (
                  <div
                    className="h-full bg-[#10B981] transition-all duration-300"
                    style={{ width: `${masteredPct}%` }}
                  />
                )}
                {learningPct > 0 && (
                  <div
                    className="h-full bg-[#FBBF24] transition-all duration-300"
                    style={{ width: `${learningPct}%` }}
                  />
                )}
              </div>
              <div className="flex items-center justify-around px-3 py-1.5 text-xs font-semibold tabular-nums">
                <span className="text-emerald-600 dark:text-[#34D399]">
                  Mastered{stats.mastered > 0 ? ` (${stats.mastered})` : ''}
                </span>
                <span className="text-amber-600 dark:text-[#FBBF24]">
                  Learning{stats.learning > 0 ? ` (${stats.learning})` : ''}
                </span>
              </div>
            </div>
          </div>

          {/* All Mastered Celebration Callout */}
          {allMastered && (
            <Surface variant="tinted" padding="sm" className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-sm font-semibold text-[#111827] dark:text-white">
                <Sparkles className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>Deck mastered! All {stats.total} cards marked Got It.</span>
              </div>
              <SecondaryButton
                onClick={handlePracticeAsQuiz}
                disabled={isGeneratingQuiz || !isOnline}
                className="min-h-[38px] text-xs"
              >
                Test Yourself with a Quiz
              </SecondaryButton>
            </Surface>
          )}

          {/* Centered Stacked 3D Flashcard Deck matching Mockup 3 */}
          <div className="flex flex-col items-center pt-2 px-3">
            <div className="relative w-full max-w-[292px] sm:max-w-[390px] mx-auto mb-3">
              {/* 3 left-and-bottom layered stack cards */}
              {visibleCards.length > 3 && (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 -translate-x-3.5 translate-y-3.5 rounded-[26px] bg-[#E2E8F0]/70 dark:bg-[#0F172A] border border-[#CBD5E1] dark:border-[#22304D] pointer-events-none"
                />
              )}
              {visibleCards.length > 2 && (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 -translate-x-2.5 translate-y-2.5 rounded-[26px] bg-[#EEF2FF] dark:bg-[#121D36] border border-[#CBD5E1] dark:border-[#293A5E] pointer-events-none"
                />
              )}
              {visibleCards.length > 1 && (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 -translate-x-1.5 translate-y-1.5 rounded-[26px] bg-[#F8FAFC] dark:bg-[#162340] border border-[#DBEAFE] dark:border-[#324774] pointer-events-none"
                />
              )}

              {shouldReduceMotion ? (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    stopCardAudio();
                    setIsFlipped((prev) => !prev);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      stopCardAudio();
                      setIsFlipped((prev) => !prev);
                    }
                  }}
                  aria-label={`Flashcard ${safeCardIndex + 1}: showing ${isFlipped ? 'answer' : 'question'}. Press Enter or Space to flip.`}
                  className={cn(
                    'relative w-full h-[310px] sm:h-[340px] rounded-[26px] px-6 sm:px-8 py-12 flex flex-col items-center justify-center text-center border cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/50',
                    isFlipped
                      ? 'bg-[#2563EB] dark:bg-gradient-to-br dark:from-[#2563EB] dark:to-[#4F46E5] border-[#1D4ED8] text-white'
                      : 'bg-white dark:bg-[#131E3A] border-[#BFDBFE] dark:border-[#344E86] text-[#111827] dark:text-white dark:shadow-[0_0_44px_rgba(59,130,246,0.20)]'
                  )}
                >
                  <button
                    type="button"
                    onClick={handleToggleCardAudio}
                    aria-label={isSpeaking ? 'Stop reading aloud' : 'Read card aloud'}
                    className={cn(
                      'absolute bottom-3.5 right-4 min-w-[38px] min-h-[38px] rounded-xl inline-flex items-center justify-center transition-colors',
                      isFlipped
                        ? 'text-blue-100 hover:bg-white/15'
                        : 'text-[#64748B] dark:text-slate-400 hover:bg-[#F1F5F9] dark:hover:bg-[#1E2E54]'
                    )}
                  >
                    {isLoadingAudio ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : isSpeaking ? (
                      <VolumeX className="w-4 h-4" />
                    ) : (
                      <Volume2 className="w-4 h-4" />
                    )}
                  </button>

                  <AnimatePresence mode="wait">
                    <motion.div
                      key={isFlipped ? 'back' : 'front'}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.16 }}
                      className="space-y-4 w-full"
                    >
                      <div className="font-display text-lg sm:text-xl font-bold leading-snug break-words">
                        <MathContent variant="inline">
                          {isFlipped ? activeCard.answer : activeCard.question}
                        </MathContent>
                      </div>
                    </motion.div>
                  </AnimatePresence>

                  <span
                    className={cn(
                      'absolute bottom-5 text-xs font-medium',
                      isFlipped ? 'text-blue-100' : 'text-[#64748B] dark:text-slate-400'
                    )}
                  >
                    Tap to flip
                  </span>
                </div>
              ) : (
                <motion.div
                  key={`${activeSet.id}-${activeCard.id}`}
                  drag="x"
                  dragConstraints={{ left: 0, right: 0 }}
                  dragElastic={0.35}
                  style={{ x: dragX, rotate: dragRotate }}
                  onDragEnd={handleDragEnd}
                  onTap={() => {
                    stopCardAudio();
                    setIsFlipped((prev) => !prev);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      stopCardAudio();
                      setIsFlipped((prev) => !prev);
                    } else if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      nextCard();
                    } else if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      prevCard();
                    }
                  }}
                  aria-label={`Flashcard ${safeCardIndex + 1}: showing ${isFlipped ? 'answer' : 'question'}. Tap to flip, swipe left for still learning, swipe right for got it.`}
                  className="relative w-full h-[310px] sm:h-[340px] perspective-1000 cursor-grab active:cursor-grabbing select-none rounded-[26px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/50"
                >
                  {/* Swipe Feedback Hints */}
                  <motion.div
                    style={{ opacity: learnHintOpacity }}
                    className="pointer-events-none absolute top-4 left-4 z-20 px-3 py-1 rounded-full bg-amber-500 text-white text-xs font-bold tracking-wide shadow"
                  >
                    Still Learning
                  </motion.div>
                  <motion.div
                    style={{ opacity: gotItHintOpacity }}
                    className="pointer-events-none absolute top-4 right-4 z-20 px-3 py-1 rounded-full bg-emerald-500 text-white text-xs font-bold tracking-wide shadow"
                  >
                    Got It
                  </motion.div>

                  <motion.div
                    className="w-full h-full relative transform-style-3d"
                    style={{
                      transformStyle: 'preserve-3d',
                      WebkitTransformStyle: 'preserve-3d',
                    }}
                    animate={{ rotateY: isFlipped ? 180 : 0 }}
                    transition={{ duration: 0.44, type: 'spring', stiffness: 260, damping: 24 }}
                  >
                    {/* Front */}
                    <div
                      className="absolute inset-0 backface-hidden bg-white dark:bg-[#131E3A] rounded-[26px] border border-[#BFDBFE] dark:border-[#344E86] shadow-[0_6px_28px_rgba(37,99,235,0.10)] dark:shadow-[0_0_46px_rgba(59,130,246,0.22)] px-6 sm:px-8 py-12 flex flex-col items-center justify-center text-center overflow-y-auto"
                      style={{
                        backfaceVisibility: 'hidden',
                        WebkitBackfaceVisibility: 'hidden',
                        transform: 'rotateY(0deg) translateZ(1px)',
                        pointerEvents: isFlipped ? 'none' : 'auto',
                      }}
                      aria-hidden={isFlipped}
                    >
                      <button
                        type="button"
                        onClick={handleToggleCardAudio}
                        onPointerDown={(e) => e.stopPropagation()}
                        aria-label={isSpeaking ? 'Stop reading aloud' : 'Read question aloud'}
                        className="absolute bottom-3.5 right-4 min-w-[38px] min-h-[38px] rounded-xl inline-flex items-center justify-center text-[#64748B] dark:text-slate-400 hover:bg-[#F1F5F9] dark:hover:bg-[#1E2E54] transition-colors"
                      >
                        {isLoadingAudio ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : isSpeaking ? (
                          <VolumeX className="w-4 h-4 text-[#2563EB] dark:text-blue-400" />
                        ) : (
                          <Volume2 className="w-4 h-4" />
                        )}
                      </button>

                      <h3 className="font-display text-lg sm:text-xl font-bold text-[#111827] dark:text-white break-words max-w-full leading-snug">
                        <MathContent variant="inline">{activeCard.question}</MathContent>
                      </h3>

                      <div className="absolute bottom-5 flex items-center gap-2 text-xs font-medium text-[#64748B] dark:text-slate-400">
                        <span>Tap to flip</span>
                      </div>
                    </div>

                    {/* Back */}
                    <div
                      className="absolute inset-0 backface-hidden bg-[#2563EB] dark:bg-gradient-to-br dark:from-[#2563EB] dark:to-[#4F46E5] rounded-[26px] border border-[#1D4ED8] dark:border-indigo-400/35 shadow-[0_12px_32px_rgba(37,99,235,0.28)] px-6 sm:px-8 py-12 flex flex-col items-center justify-center text-center overflow-y-auto"
                      style={{
                        backfaceVisibility: 'hidden',
                        WebkitBackfaceVisibility: 'hidden',
                        transform: 'rotateY(180deg) translateZ(1px)',
                        pointerEvents: isFlipped ? 'auto' : 'none',
                      }}
                      aria-hidden={!isFlipped}
                    >
                      <button
                        type="button"
                        onClick={handleToggleCardAudio}
                        onPointerDown={(e) => e.stopPropagation()}
                        aria-label={isSpeaking ? 'Stop reading aloud' : 'Read answer aloud'}
                        className="absolute bottom-3.5 right-4 min-w-[38px] min-h-[38px] rounded-xl inline-flex items-center justify-center text-blue-100 hover:bg-white/15 transition-colors"
                      >
                        {isLoadingAudio ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : isSpeaking ? (
                          <VolumeX className="w-4 h-4" />
                        ) : (
                          <Volume2 className="w-4 h-4" />
                        )}
                      </button>

                      <div className="text-lg sm:text-xl font-medium text-white break-words max-w-full leading-relaxed">
                        <MathContent variant="inline">{activeCard.answer}</MathContent>
                      </div>

                      <span className="absolute bottom-5 text-xs font-medium text-blue-100">
                        Tap to flip
                      </span>
                    </div>
                  </motion.div>
                </motion.div>
              )}
            </div>

            {/* Dual Still Learning / Got It Pill Buttons + Practice as Quiz */}
            <div className="w-full max-w-[340px] sm:max-w-[420px] mt-6 space-y-3 print:hidden">
              <div className="grid grid-cols-2 gap-3.5">
                <button
                  type="button"
                  onClick={() => gradeCurrentCard('learning')}
                  className={cn(
                    'min-h-[48px] px-4 py-2.5 rounded-full border-2 text-[15px] font-semibold inline-flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40',
                    activeCard.mastery === 'learning'
                      ? 'bg-amber-100 dark:bg-[#4A3416] border-amber-500 dark:border-[#F59E0B] text-amber-900 dark:text-[#FDE68A]'
                      : 'bg-amber-50 dark:bg-[#382814] border-amber-500/80 dark:border-[#D97706] text-amber-800 dark:text-[#FBBF24] hover:bg-amber-100 dark:hover:bg-[#463118]'
                  )}
                >
                  <span>Still Learning</span>
                </button>

                <button
                  type="button"
                  onClick={() => gradeCurrentCard('mastered')}
                  className={cn(
                    'min-h-[48px] px-4 py-2.5 rounded-full border-2 text-[15px] font-semibold inline-flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40',
                    activeCard.mastery === 'mastered'
                      ? 'bg-emerald-100 dark:bg-[#0F4236] border-emerald-500 dark:border-[#34D399] text-emerald-900 dark:text-[#A7F3D0]'
                      : 'bg-emerald-50 dark:bg-[#0B332A] border-emerald-500/80 dark:border-[#10B981] text-emerald-800 dark:text-[#34D399] hover:bg-emerald-100 dark:hover:bg-[#0E3F34]'
                  )}
                >
                  <span>Got It</span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <IconButton
                  label="Previous flashcard"
                  onClick={prevCard}
                  disabled={safeCardIndex === 0}
                >
                  <ChevronLeft className="w-5 h-5" />
                </IconButton>

                <button
                  type="button"
                  onClick={handlePracticeAsQuiz}
                  disabled={isGeneratingQuiz || !isOnline}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3 text-sm font-medium text-[#475569] dark:text-slate-300 hover:text-[#2563EB] dark:hover:text-blue-400 underline underline-offset-4 disabled:opacity-45 transition-colors"
                >
                  {isGeneratingQuiz ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Creating Quiz...</span>
                    </>
                  ) : (
                    <span>Practice as Quiz</span>
                  )}
                </button>

                <IconButton
                  label="Next flashcard"
                  onClick={nextCard}
                  disabled={safeCardIndex >= visibleCards.length - 1}
                >
                  <ChevronRight className="w-5 h-5" />
                </IconButton>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
