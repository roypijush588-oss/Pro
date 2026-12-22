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
import {
  generateFlashcards,
  generateQuiz,
  generateSpeech,
  formatGeminiErrorMessage,
} from '../lib/gemini';
import { base64WavToObjectUrl, prepareTextForSpeech } from '../lib/speechText';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  ChevronRight,
  ChevronLeft,
  Download,
  WifiOff,
  ArrowLeft,
  RotateCcw,
  Volume2,
  VolumeX,
  Loader2,
  Sparkles,
  Plus,
  Check,
  Search,
  Trash2,
} from 'lucide-react';
import { exportElementToPdf } from '../lib/pdfExport';
import { MathContent } from './MathContent';
import { PageHeader, SectionHeader } from './ui/Typography';
import { SelectField, TextArea } from './ui/InputField';
import { PrimaryButton, SecondaryButton } from './ui/Button';
import { ErrorBanner } from './ErrorBanner';
import { cn } from '../lib/utils';

interface FlashcardsViewProps {
  onPracticeAsQuiz?: () => void;
}

const INITIAL_STARTER_DECK = {
  id: 'starter-trigonometry',
  noteId: '',
  title: 'Trigonometry Flashcards',
  updatedAt: '2026-12-08T00:00:00.000Z',
  cards: [
    { id: 'starter-1', question: 'What is sin θ?', answer: 'Perpendicular ÷ Hypotenuse', mastery: 'unseen' as FlashcardMastery },
    { id: 'starter-2', question: 'What is cos θ?', answer: 'Base ÷ Hypotenuse', mastery: 'mastered' as FlashcardMastery },
    { id: 'starter-3', question: 'What is tan θ?', answer: 'Perpendicular ÷ Base', mastery: 'unseen' as FlashcardMastery },
    { id: 'starter-4', question: 'State the fundamental identity.', answer: 'sin²θ + cos²θ = 1', mastery: 'mastered' as FlashcardMastery },
    { id: 'starter-5', question: 'What is sin 30°?', answer: '1/2', mastery: 'unseen' as FlashcardMastery },
  ],
};

export function FlashcardsView({ onPracticeAsQuiz }: FlashcardsViewProps) {
  const {
    notes,
    flashcardSets,
    activeFlashcardSetId,
    setActiveFlashcardSetId,
    addFlashcardSet,
    deleteFlashcardSet,
    restoreFlashcardSet,
    setFlashcardMastery,
    resetFlashcardSetMastery,
    addQuizSet,
    setActiveQuizSetId,
    recordStudyActivity,
    addToast,
  } = useStore();

  const [sourceMode, setSourceMode] = useState<'note' | 'topic'>(() =>
    notes.length > 0 ? 'note' : 'topic'
  );
  const [selectedNoteId, setSelectedNoteId] = useState('');
  const [topicText, setTopicText] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isGeneratingQuiz, setIsGeneratingQuiz] = useState(false);
  const [showDeckBrowser, setShowDeckBrowser] = useState(false);
  const [showCreator, setShowCreator] = useState(false);
  const [deckSearch, setDeckSearch] = useState('');
  const [starterDeck, setStarterDeck] = useState(INITIAL_STARTER_DECK);
  const [currentSetId, setCurrentSetId] = useState<string | null>(
    () => activeFlashcardSetId || flashcardSets[0]?.id || null
  );
  const [reviewLearningOnly, setReviewLearningOnly] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isOnline = useOnlineStatus();
  const shouldReduceMotion = useReducedMotion();

  const [currentCardIndex, setCurrentCardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);

  // Audio playback state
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

  const savedActiveSet = flashcardSets.find((s) => s.id === currentSetId);
  const activeSet =
    showDeckBrowser || showCreator
      ? undefined
      : savedActiveSet || (flashcardSets.length === 0 ? starterDeck : undefined);
  const isStarterActive = Boolean(activeSet && activeSet.id === starterDeck.id && flashcardSets.length === 0);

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

  const filteredFlashcardSets = useMemo(() => {
    const query = deckSearch.trim().toLowerCase();
    if (!query) return flashcardSets;
    return flashcardSets.filter((set) => set.title.toLowerCase().includes(query));
  }, [flashcardSets, deckSearch]);

  const handleDeleteDeck = (deckId: string) => {
    const index = flashcardSets.findIndex((s) => s.id === deckId);
    if (index < 0) return;
    const removed = flashcardSets[index];
    stopCardAudio();
    deleteFlashcardSet(deckId);
    if (currentSetId === deckId) {
      const nextRemaining = flashcardSets.filter((s) => s.id !== deckId);
      setCurrentSetId(nextRemaining[0]?.id ?? null);
      setCurrentCardIndex(0);
      setIsFlipped(false);
      setReviewLearningOnly(false);
    }
    addToast(
      {
        title: `Deleted "${removed.title.replace(/\s+Flashcards$/i, '')}"`,
        tone: 'info',
        actionLabel: 'Undo',
        onAction: () => {
          restoreFlashcardSet(removed, index);
        },
      },
      6000
    );
  };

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
    exportElementToPdf({
      element: contentRef.current,
      filename: activeSet?.title || 'flashcards',
      margin: 0.75,
      onError: () => {
        addToast({ title: 'Could not export PDF. Please try again.', tone: 'warning' });
      },
    });
  };

  const handleGenerate = async () => {
    const selectedNote = sourceMode === 'note' ? notes.find((n) => n.id === selectedNoteId) : null;
    const rawInput =
      sourceMode === 'note' ? selectedNote?.summary || '' : topicText.trim();
    if (!rawInput) return;

    if (!isOnline) {
      setErrorMessage(
        'Generating new flashcards requires an internet connection. Your existing decks remain available offline.'
      );
      return;
    }

    setErrorMessage(null);
    setIsGenerating(true);
    try {
      const cards = await generateFlashcards(rawInput);
      const deckTitle = selectedNote
        ? `${selectedNote.title} Flashcards`
        : `${topicText.trim().split(/\n/)[0].slice(0, 42)} Flashcards`;
      const newSet = {
        id: Date.now().toString(),
        noteId: selectedNote?.id ?? '',
        title: deckTitle,
        cards: cards.map((c) => ({ ...c, mastery: 'unseen' as const })),
        updatedAt: new Date().toISOString(),
      };
      addFlashcardSet(newSet);
      setCurrentSetId(newSet.id);
      setShowDeckBrowser(false);
      setShowCreator(false);
      setActiveFlashcardSetId(newSet.id);
      setCurrentCardIndex(0);
      setIsFlipped(false);
      setReviewLearningOnly(false);
      setTopicText('');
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
        description: 'Connect to the internet to turn this deck into a mock exam.',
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
        description: 'Add cards or a note before creating an exam.',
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
        title: `${cleanTitle} Mock Exam`,
        questions,
        updatedAt: new Date().toISOString(),
      });
      setActiveQuizSetId(quizId);
      recordStudyActivity(1);
      addToast({
        title: 'Mock exam created',
        description: `${questions.length} questions ready from "${cleanTitle}".`,
        tone: 'success',
      });
      onPracticeAsQuiz?.();
    } catch (error: unknown) {
      console.warn('Failed to convert deck to quiz', error);
      const friendlyMessage = formatGeminiErrorMessage(
        error,
        'Failed to build mock exam from flashcards.'
      );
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
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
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

    if (isStarterActive) {
      setStarterDeck((prev) => ({
        ...prev,
        cards: prev.cards.map((c) =>
          c.id === activeCard.id
            ? { ...c, mastery: c.mastery === mastery && mastery === 'mastered' ? 'unseen' : mastery }
            : c
        ),
      }));
    } else {
      setFlashcardMastery(activeSet.id, activeCard.id, mastery);
      recordStudyActivity(1);
    }

    if (reviewLearningOnly && mastery === 'mastered') {
      setIsFlipped(false);
      setCurrentCardIndex((prev) =>
        Math.max(0, Math.min(prev, Math.max(0, visibleCards.length - 2)))
      );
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
  const toReviewCount = stats.learning + stats.unseen;
  const cleanDeckName = activeSet ? activeSet.title.replace(/\s+Flashcards$/i, '') : '';

  const ringRadius = 24;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc - (masteredPct / 100) * ringCirc;

  return (
    <div className="max-w-[1480px] mx-auto px-3.5 sm:px-6 md:px-8 py-4 sm:py-7 space-y-5">
      <PageHeader
        eyebrow="Active recall"
        title="Flashcards"
        description={
          activeSet
            ? 'Flip a card to reveal the answer. Mark the topics you already know.'
            : 'Create an interactive flashcard deck from any saved note or WBBSE chapter.'
        }
        actions={
          activeSet ? (
            <>
              <span className="inline-flex items-center rounded-full px-3 py-1.5 text-[10px] font-extrabold bg-[#F3EFFF] dark:bg-violet-500/15 text-[#7954C7] dark:text-violet-300">
                {cleanDeckName} deck
              </span>
              {flashcardSets.length > 0 && (
                <SecondaryButton
                  leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
                  onClick={() => {
                    stopCardAudio();
                    setShowDeckBrowser(true);
                    setShowCreator(false);
                    setCurrentSetId(null);
                    setActiveFlashcardSetId(null);
                    setReviewLearningOnly(false);
                  }}
                  className="!min-h-[36px] !rounded-[10px] !px-3 !text-xs !font-bold"
                >
                  All decks ({flashcardSets.length})
                </SecondaryButton>
              )}
              <PrimaryButton
                variant="brand"
                leftIcon={<Plus className="w-3.5 h-3.5" />}
                onClick={() => {
                  stopCardAudio();
                  setShowCreator(true);
                }}
                className="!min-h-[36px] !rounded-[10px] !px-3 !text-xs !font-bold !bg-[#315FE8] hover:!bg-[#2448C7]"
              >
                New deck
              </PrimaryButton>
            </>
          ) : (
            <>
              <SecondaryButton
                leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
                onClick={() => {
                  setShowCreator(false);
                  setShowDeckBrowser(false);
                  if (!currentSetId && flashcardSets.length > 0) {
                    setCurrentSetId(flashcardSets[0].id);
                  }
                }}
                className="!min-h-[36px] !rounded-[10px] !px-3 !text-xs !font-bold"
              >
                Back to deck
              </SecondaryButton>
              <span className="inline-flex items-center rounded-full px-3 py-1.5 text-[10px] font-extrabold bg-[#F3EFFF] dark:bg-violet-500/15 text-[#7954C7] dark:text-violet-300">
                {flashcardSets.length} saved {flashcardSets.length === 1 ? 'deck' : 'decks'}
              </span>
            </>
          )
        }
      />

      {errorMessage && <ErrorBanner message={errorMessage} />}

      {/* Deck Generator & Library Browser */}
      {!activeSet && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-5 sm:p-6 shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-sm font-extrabold text-[#172033] dark:text-white">
                Create flashcard deck
              </h2>
              <div className="inline-flex rounded-[10px] bg-[#F4F6FA] dark:bg-[#0E1628] p-1 gap-1">
                <button
                  type="button"
                  onClick={() => setSourceMode('note')}
                  className={cn(
                    'px-3 py-1 rounded-[7px] text-xs font-bold transition-colors',
                    sourceMode === 'note'
                      ? 'bg-white dark:bg-[#162038] text-[#315FE8] dark:text-blue-400 shadow-xs'
                      : 'text-[#748097] dark:text-slate-400'
                  )}
                >
                  From saved note
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode('topic')}
                  className={cn(
                    'px-3 py-1 rounded-[7px] text-xs font-bold transition-colors',
                    sourceMode === 'topic'
                      ? 'bg-white dark:bg-[#162038] text-[#315FE8] dark:text-blue-400 shadow-xs'
                      : 'text-[#748097] dark:text-slate-400'
                  )}
                >
                  From topic or notes
                </button>
              </div>
            </div>

            {sourceMode === 'note' ? (
              <div className="flex flex-col md:flex-row gap-3 md:items-end">
                <div className="flex-1">
                  <SelectField
                    label="Saved note or study sheet"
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
                  loadingText="Creating deck..."
                  leftIcon={!isOnline ? <WifiOff className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                  className="w-full md:w-auto !bg-[#315FE8] hover:!bg-[#2448C7] !rounded-[10px]"
                >
                  {!isOnline ? 'Offline' : 'Create deck'}
                </PrimaryButton>
              </div>
            ) : (
              <div className="space-y-3">
                <TextArea
                  label="Chapter, topic, or key points"
                  value={topicText}
                  onChange={(e) => setTopicText(e.target.value)}
                  placeholder="e.g. Trigonometric ratios, Ohm's law, or paste textbook definitions..."
                  className="min-h-[96px]"
                />
                <div className="flex justify-end">
                  <PrimaryButton
                    variant="brand"
                    onClick={handleGenerate}
                    disabled={!topicText.trim() || !isOnline}
                    loading={isGenerating}
                    loadingText="Creating deck..."
                    leftIcon={!isOnline ? <WifiOff className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                    className="w-full sm:w-auto !bg-[#315FE8] hover:!bg-[#2448C7] !rounded-[10px]"
                  >
                    {!isOnline ? 'Offline' : 'Create deck'}
                  </PrimaryButton>
                </div>
              </div>
            )}

            {!isOnline && (
              <p className="text-xs text-[#C27A25] dark:text-amber-400 flex items-center gap-1.5 font-semibold">
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
                <span>Offline — your saved decks remain available below.</span>
              </p>
            )}
          </div>

          {flashcardSets.length > 0 && (
            <section className="space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <SectionHeader title="Your decks" meta={`${flashcardSets.length}`} />
                {flashcardSets.length >= 4 && (
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-[#8C96A8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={deckSearch}
                      onChange={(e) => setDeckSearch(e.target.value)}
                      placeholder="Search decks..."
                      aria-label="Search flashcard decks"
                      className="w-full h-9 pl-8 pr-3 rounded-[10px] border border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#0E1628] text-xs text-[#172033] dark:text-slate-100 placeholder:text-[#8C96A8] outline-none focus:border-[#315FE8]"
                    />
                  </div>
                )}
              </div>
              {filteredFlashcardSets.length === 0 ? (
                <p className="text-xs text-[#748097] dark:text-slate-400 py-4 text-center">
                  No decks match &ldquo;{deckSearch.trim()}&rdquo;.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {filteredFlashcardSets.map((set) => {
                    const total = set.cards.length;
                    const mastered = set.cards.filter((c) => c.mastery === 'mastered').length;
                    const learning = set.cards.filter((c) => c.mastery === 'learning').length;
                    const mPct = total > 0 ? Math.round((mastered / total) * 100) : 0;
                    const lPct = total > 0 ? Math.round((learning / total) * 100) : 0;

                    return (
                      <div
                        key={set.id}
                        className="relative bg-white dark:bg-[#131C31] rounded-[18px] border border-[#E7EBF3] dark:border-[#24324D] shadow-[0_4px_18px_rgba(25,41,74,0.045)] hover:border-[#315FE8] dark:hover:border-[#3B82F6]/60 transition-colors flex items-stretch"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setCurrentSetId(set.id);
                            setShowDeckBrowser(false);
                            setShowCreator(false);
                            setActiveFlashcardSetId(set.id);
                            setCurrentCardIndex(0);
                            setIsFlipped(false);
                            setReviewLearningOnly(false);
                          }}
                          className="flex-1 min-w-0 p-4 text-left flex flex-col justify-between gap-3 rounded-l-[18px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/40"
                        >
                          <div>
                            <h4 className="font-display font-bold text-sm text-[#172033] dark:text-slate-100 line-clamp-2">
                              {set.title.replace(/\s+Flashcards$/i, '')}
                            </h4>
                            <p className="text-xs text-[#748097] dark:text-slate-400 mt-1.5 tabular-nums">
                              {total} card{total === 1 ? '' : 's'} · {mastered} mastered
                            </p>
                          </div>

                          <div className="h-1.5 w-full rounded-full bg-[#EDF0F6] dark:bg-[#24324D] overflow-hidden flex">
                            {mPct > 0 && (
                              <div className="h-full bg-[#187B62] transition-all" style={{ width: `${mPct}%` }} />
                            )}
                            {lPct > 0 && (
                              <div className="h-full bg-[#C27A25] transition-all" style={{ width: `${lPct}%` }} />
                            )}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteDeck(set.id)}
                          aria-label={`Delete ${set.title}`}
                          title="Delete deck"
                          className="px-3 text-[#94A3B8] hover:text-rose-600 dark:hover:text-rose-400 rounded-r-[18px] inline-flex items-center justify-center shrink-0 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Active Flashcard Deck Workspace matching pro_app_ui .flash-layout */}
      {activeSet && activeCard && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_245px] gap-[15px] items-start" ref={contentRef}>
          {/* Left Interactive Card Stage */}
          <div className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-5 sm:p-7 shadow-[0_4px_18px_rgba(25,41,74,0.045)] flex flex-col items-center space-y-5">
            {allMastered && (
              <div className="w-full rounded-[12px] bg-[#E9F6F1] dark:bg-emerald-500/15 border border-[#82C5A5]/40 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-[#187B62] dark:text-emerald-200">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>Deck mastered! All {stats.total} cards marked known.</span>
                </div>
                <button
                  type="button"
                  onClick={handlePracticeAsQuiz}
                  disabled={isGeneratingQuiz || !isOnline}
                  className="px-3 py-1 rounded-[8px] bg-white dark:bg-[#162038] text-[#187B62] dark:text-emerald-300 font-bold border border-[#82C5A5]/40 disabled:opacity-50"
                >
                  Test in Mock Exam
                </button>
              </div>
            )}

            {/* Layered 3D Flashcard */}
            <div className="relative w-full max-w-[490px] pt-1">
              {visibleCards.length > 2 && (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 -translate-x-2 translate-y-2 rounded-[22px] bg-[#F5F7FB] dark:bg-[#0E1628] border border-[#E7EBF3] dark:border-[#22304D] pointer-events-none"
                />
              )}
              {visibleCards.length > 1 && (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 -translate-x-1 translate-y-1 rounded-[22px] bg-[#FAFBFD] dark:bg-[#121D36] border border-[#DFE5EF] dark:border-[#293A5E] pointer-events-none"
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
                    } else if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      nextCard();
                    } else if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      prevCard();
                    }
                  }}
                  aria-label={`Flashcard ${safeCardIndex + 1}: showing ${isFlipped ? 'answer' : 'question'}. Press Enter to flip.`}
                  className={cn(
                    'relative w-full min-h-[290px] sm:min-h-[320px] rounded-[22px] px-7 sm:px-10 py-14 flex flex-col items-center justify-center text-center border cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/50',
                    isFlipped
                      ? 'bg-[#315FE8] border-[#2448C7] text-white'
                      : 'bg-gradient-to-br from-white to-[#F6F8FD] dark:from-[#16223B] dark:to-[#111B32] border-[#DFE5EF] dark:border-[#344E86] text-[#172033] dark:text-white'
                  )}
                >
                  <span
                    className={cn(
                      'absolute top-5 left-6 text-[10px] font-extrabold uppercase tracking-[0.12em]',
                      isFlipped ? 'text-blue-100' : 'text-[#96A0B0]'
                    )}
                  >
                    {isFlipped ? 'Answer' : 'Question'} · {String(safeCardIndex + 1).padStart(2, '0')}
                  </span>

                  <button
                    type="button"
                    onClick={handleToggleCardAudio}
                    aria-label={isSpeaking ? 'Stop reading aloud' : 'Read card aloud'}
                    className={cn(
                      'absolute bottom-4 right-5 w-9 h-9 rounded-xl inline-flex items-center justify-center transition-colors',
                      isFlipped
                        ? 'text-blue-100 hover:bg-white/15'
                        : 'text-[#748097] dark:text-slate-400 hover:bg-[#EDF2FF] dark:hover:bg-[#1E2E54]'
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
                      className="font-display text-lg sm:text-xl font-bold leading-snug break-words w-full"
                    >
                      <MathContent variant="inline">
                        {isFlipped ? activeCard.answer : activeCard.question}
                      </MathContent>
                    </motion.div>
                  </AnimatePresence>

                  <span
                    className={cn(
                      'absolute bottom-5 text-[11px] font-semibold',
                      isFlipped ? 'text-blue-100' : 'text-[#9AA4B5]'
                    )}
                  >
                    Tap card to flip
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
                  className="relative w-full h-[295px] sm:h-[320px] perspective-1000 cursor-grab active:cursor-grabbing select-none rounded-[22px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315FE8]/50"
                >
                  <motion.div
                    style={{ opacity: learnHintOpacity }}
                    className="pointer-events-none absolute top-4 left-4 z-20 px-3 py-1 rounded-full bg-amber-500 text-white text-xs font-bold shadow"
                  >
                    Still learning
                  </motion.div>
                  <motion.div
                    style={{ opacity: gotItHintOpacity }}
                    className="pointer-events-none absolute top-4 right-4 z-20 px-3 py-1 rounded-full bg-[#187B62] text-white text-xs font-bold shadow"
                  >
                    Got it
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
                      className="absolute inset-0 backface-hidden bg-gradient-to-br from-white to-[#F6F8FD] dark:from-[#16223B] dark:to-[#111B32] rounded-[22px] border border-[#DFE5EF] dark:border-[#344E86] shadow-[0_14px_34px_rgba(38,59,98,0.08)] px-7 sm:px-10 py-14 flex flex-col items-center justify-center text-center overflow-y-auto"
                      style={{
                        backfaceVisibility: 'hidden',
                        WebkitBackfaceVisibility: 'hidden',
                        transform: 'rotateY(0deg) translateZ(1px)',
                        pointerEvents: isFlipped ? 'none' : 'auto',
                      }}
                      aria-hidden={isFlipped}
                    >
                      <span className="absolute top-5 left-6 text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#96A0B0]">
                        Question · {String(safeCardIndex + 1).padStart(2, '0')}
                      </span>

                      <button
                        type="button"
                        onClick={handleToggleCardAudio}
                        onPointerDown={(e) => e.stopPropagation()}
                        aria-label={isSpeaking ? 'Stop reading aloud' : 'Read question aloud'}
                        className="absolute bottom-4 right-5 w-9 h-9 rounded-xl inline-flex items-center justify-center text-[#748097] dark:text-slate-400 hover:bg-[#EDF2FF] dark:hover:bg-[#1E2E54] transition-colors"
                      >
                        {isLoadingAudio ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : isSpeaking ? (
                          <VolumeX className="w-4 h-4 text-[#315FE8]" />
                        ) : (
                          <Volume2 className="w-4 h-4" />
                        )}
                      </button>

                      <h3 className="font-display text-lg sm:text-[21px] font-extrabold text-[#172033] dark:text-white break-words max-w-full leading-snug">
                        <MathContent variant="inline">{activeCard.question}</MathContent>
                      </h3>

                      <span className="absolute bottom-5 text-[11px] font-semibold text-[#A4ADBB]">
                        Tap card to reveal answer
                      </span>
                    </div>

                    {/* Back */}
                    <div
                      className="absolute inset-0 backface-hidden bg-gradient-to-br from-[#315FE8] to-[#2448C7] rounded-[22px] border border-[#2448C7] shadow-[0_14px_34px_rgba(49,95,232,0.28)] px-7 sm:px-10 py-14 flex flex-col items-center justify-center text-center overflow-y-auto"
                      style={{
                        backfaceVisibility: 'hidden',
                        WebkitBackfaceVisibility: 'hidden',
                        transform: 'rotateY(180deg) translateZ(1px)',
                        pointerEvents: isFlipped ? 'auto' : 'none',
                      }}
                      aria-hidden={!isFlipped}
                    >
                      <span className="absolute top-5 left-6 text-[10px] font-extrabold uppercase tracking-[0.12em] text-blue-100/90">
                        Answer · {String(safeCardIndex + 1).padStart(2, '0')}
                      </span>

                      <button
                        type="button"
                        onClick={handleToggleCardAudio}
                        onPointerDown={(e) => e.stopPropagation()}
                        aria-label={isSpeaking ? 'Stop reading aloud' : 'Read answer aloud'}
                        className="absolute bottom-4 right-5 w-9 h-9 rounded-xl inline-flex items-center justify-center text-blue-100 hover:bg-white/15 transition-colors"
                      >
                        {isLoadingAudio ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : isSpeaking ? (
                          <VolumeX className="w-4 h-4" />
                        ) : (
                          <Volume2 className="w-4 h-4" />
                        )}
                      </button>

                      <div className="text-base sm:text-lg font-semibold text-white break-words max-w-full leading-relaxed">
                        <MathContent variant="inline">{activeCard.answer}</MathContent>
                      </div>

                      <span className="absolute bottom-5 text-[11px] font-semibold text-blue-100/80">
                        Tap card to flip back
                      </span>
                    </div>
                  </motion.div>
                </motion.div>
              )}
            </div>

            {/* Navigation & Grading Controls */}
            <div className="w-full max-w-[420px] space-y-3 print:hidden">
              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={prevCard}
                  disabled={safeCardIndex === 0}
                  aria-label="Previous flashcard"
                  className="w-9 h-9 rounded-full border border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#0E1628] text-[#63718A] dark:text-slate-300 inline-flex items-center justify-center disabled:opacity-40 hover:border-[#315FE8] transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-[11px] font-extrabold text-[#748097] dark:text-slate-400 tabular-nums min-w-[60px] text-center">
                  {String(safeCardIndex + 1).padStart(2, '0')} /{' '}
                  {String(visibleCards.length).padStart(2, '0')}
                </span>
                <button
                  type="button"
                  onClick={nextCard}
                  disabled={safeCardIndex >= visibleCards.length - 1}
                  aria-label="Next flashcard"
                  className="w-9 h-9 rounded-full border border-[#E7EBF3] dark:border-[#24324D] bg-white dark:bg-[#0E1628] text-[#63718A] dark:text-slate-300 inline-flex items-center justify-center disabled:opacity-40 hover:border-[#315FE8] transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => gradeCurrentCard('learning')}
                  className={cn(
                    'min-h-[42px] px-4 py-2 rounded-[10px] text-xs font-extrabold border transition-colors',
                    activeCard.mastery === 'learning'
                      ? 'bg-[#FFF4E7] dark:bg-amber-500/20 border-[#C27A25] text-[#C27A25] dark:text-amber-300'
                      : 'bg-white dark:bg-[#0E1628] border-[#E7EBF3] dark:border-[#24324D] text-[#566177] dark:text-slate-300 hover:border-amber-400'
                  )}
                >
                  Still learning
                </button>
                <button
                  type="button"
                  onClick={() => gradeCurrentCard('mastered')}
                  className={cn(
                    'min-h-[42px] px-4 py-2 rounded-[10px] text-xs font-extrabold border inline-flex items-center justify-center gap-1.5 transition-colors',
                    activeCard.mastery === 'mastered'
                      ? 'bg-[#E9F6F1] dark:bg-emerald-500/20 border-[#187B62] text-[#187B62] dark:text-emerald-300'
                      : 'bg-[#EDF2FF] dark:bg-[#1D325E] border-transparent text-[#315FE8] dark:text-blue-200 hover:bg-[#DFE8FF]'
                  )}
                >
                  {activeCard.mastery === 'mastered' && <Check className="w-3.5 h-3.5" />}
                  <span>{activeCard.mastery === 'mastered' ? 'Known' : 'I know this'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Right Deck Progress Sidebar matching pro_app_ui */}
          <aside className="bg-white dark:bg-[#131C31] border border-[#E7EBF3] dark:border-[#24324D] rounded-[18px] p-4 shadow-[0_4px_18px_rgba(25,41,74,0.045)] space-y-4 print:hidden">
            <h2 className="font-display text-sm font-extrabold text-[#172033] dark:text-white">
              Deck progress
            </h2>

            <div className="flex items-center gap-3.5">
              <div className="relative w-14 h-14 flex items-center justify-center shrink-0">
                <svg className="w-14 h-14 -rotate-90" viewBox="0 0 60 60" aria-hidden="true">
                  <circle
                    cx="30"
                    cy="30"
                    r={ringRadius}
                    fill="none"
                    className="stroke-[#EEEAF7] dark:stroke-[#24324D]"
                    strokeWidth="6"
                  />
                  <circle
                    cx="30"
                    cy="30"
                    r={ringRadius}
                    fill="none"
                    className="stroke-[#7954C7] dark:stroke-violet-400 transition-all duration-300"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={ringCirc}
                    strokeDashoffset={ringOffset}
                  />
                </svg>
                <strong className="absolute text-xs font-extrabold text-[#172033] dark:text-white tabular-nums">
                  {stats.mastered}/{stats.total}
                </strong>
              </div>
              <div className="min-w-0">
                <b className="block text-xs font-bold text-[#172033] dark:text-white">
                  Cards mastered
                </b>
                <small className="text-[11px] text-[#748097] dark:text-slate-400">
                  {allMastered ? 'Every card mastered!' : 'Keep reviewing the rest'}
                </small>
              </div>
            </div>

            {/* Split Bar */}
            <div className="h-1.5 w-full rounded-full bg-[#EDF0F6] dark:bg-[#24324D] overflow-hidden flex">
              {masteredPct > 0 && (
                <div className="h-full bg-[#187B62] transition-all" style={{ width: `${masteredPct}%` }} />
              )}
              {learningPct > 0 && (
                <div className="h-full bg-[#C27A25] transition-all" style={{ width: `${learningPct}%` }} />
              )}
            </div>

            <div className="divide-y divide-[#E7EBF3] dark:divide-[#24324D] text-xs">
              <div className="py-2.5 flex justify-between gap-2">
                <b className="text-[#172033] dark:text-slate-200">Deck</b>
                <span className="text-[#748097] dark:text-slate-400 truncate max-w-[140px]">
                  {cleanDeckName}
                </span>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <b className="text-[#172033] dark:text-slate-200">Total cards</b>
                <span className="text-[#748097] dark:text-slate-400 tabular-nums">{stats.total}</span>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <b className="text-[#172033] dark:text-slate-200">Known</b>
                <span className="text-[#187B62] dark:text-emerald-400 font-bold tabular-nums">
                  {stats.mastered} cards
                </span>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <b className="text-[#172033] dark:text-slate-200">To review</b>
                <span className="text-[#C27A25] dark:text-amber-400 font-bold tabular-nums">
                  {toReviewCount} cards
                </span>
              </div>
            </div>

            <div className="grid gap-2">
              {stats.learning > 0 && (
                <SecondaryButton
                  onClick={() => {
                    stopCardAudio();
                    setReviewLearningOnly((prev) => !prev);
                    setCurrentCardIndex(0);
                    setIsFlipped(false);
                  }}
                  active={reviewLearningOnly}
                  className="w-full !min-h-[36px] !rounded-[10px] !text-xs !font-bold"
                >
                  {reviewLearningOnly
                    ? `Showing learning (${stats.learning})`
                    : `Review learning (${stats.learning})`}
                </SecondaryButton>
              )}

              <SecondaryButton
                onClick={handlePracticeAsQuiz}
                disabled={isGeneratingQuiz || !isOnline}
                className="w-full !min-h-[36px] !rounded-[10px] !text-xs !font-bold"
              >
                {isGeneratingQuiz ? 'Creating exam...' : 'Practice as mock exam'}
              </SecondaryButton>

              {(stats.learning > 0 || stats.mastered > 0) && (
                <SecondaryButton
                  leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                  onClick={() => {
                    if (isStarterActive) {
                      setStarterDeck((prev) => ({
                        ...prev,
                        cards: prev.cards.map((c) => ({ ...c, mastery: 'unseen' as const })),
                      }));
                    } else {
                      resetFlashcardSetMastery(activeSet.id);
                    }
                    setReviewLearningOnly(false);
                    setCurrentCardIndex(0);
                    setIsFlipped(false);
                  }}
                  className="w-full !min-h-[36px] !rounded-[10px] !text-xs !font-bold"
                >
                  Reset deck progress
                </SecondaryButton>
              )}

              <SecondaryButton
                leftIcon={<Download className="w-3.5 h-3.5" />}
                onClick={downloadPDF}
                className="w-full !min-h-[36px] !rounded-[10px] !text-xs !font-bold"
              >
                Download PDF
              </SecondaryButton>

              {!isStarterActive && (
                <SecondaryButton
                  leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                  onClick={() => handleDeleteDeck(activeSet.id)}
                  className="w-full !min-h-[36px] !rounded-[10px] !text-xs !font-bold !text-rose-600 dark:!text-rose-400 hover:!bg-rose-50 dark:hover:!bg-rose-500/10 hover:!border-rose-200 dark:hover:!border-rose-500/30"
                >
                  Delete deck
                </SecondaryButton>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
