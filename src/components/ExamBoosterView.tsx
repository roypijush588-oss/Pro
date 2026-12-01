import React, { useState, useRef } from 'react';
import { motion } from 'motion/react';
import { useStore } from '../store/useStore';
import { generateQuiz, formatGeminiErrorMessage } from '../lib/gemini';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  GraduationCap,
  CheckCircle2,
  XCircle,
  Download,
  WifiOff,
  ArrowLeft,
  RotateCcw,
} from 'lucide-react';
import html2pdf from 'html2pdf.js';
import { MathContent } from './MathContent';
import { normalizeComparableAnswer } from '../lib/mathText';
import { PageHeader, SectionHeader } from './ui/Typography';
import { Surface } from './ui/Surface';
import { SelectField } from './ui/InputField';
import { PrimaryButton, SecondaryButton, IconButton } from './ui/Button';
import { EmptyState } from './ui/EmptyState';
import { ErrorBanner } from './ErrorBanner';

export function ExamBoosterView() {
  const { notes, quizSets, addQuizSet } = useStore();
  const [selectedNoteId, setSelectedNoteId] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [currentSetId, setCurrentSetId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isOnline = useOnlineStatus();

  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [showResults, setShowResults] = useState(false);

  const contentRef = useRef<HTMLDivElement>(null);

  const downloadPDF = () => {
    if (!contentRef.current) return;
    const element = contentRef.current;
    const opt = {
      margin: 1,
      filename: 'exam_booster.pdf',
      image: { type: 'jpeg' as const, quality: 0.98 },
      html2canvas: { scale: 2 },
      jsPDF: { unit: 'in' as const, format: 'letter', orientation: 'portrait' as const },
    };
    html2pdf().set(opt).from(element).save();
  };

  const activeSet = quizSets.find((s) => s.id === currentSetId);

  const handleGenerate = async () => {
    if (!selectedNoteId) return;
    if (!isOnline) {
      setErrorMessage(
        'Generating new quizzes requires an internet connection. Saved quizzes remain available offline.'
      );
      return;
    }
    const note = notes.find((n) => n.id === selectedNoteId);
    if (!note) return;

    setErrorMessage(null);
    setIsGenerating(true);
    try {
      const questions = await generateQuiz(note.summary);
      const newSet = {
        id: Date.now().toString(),
        noteId: note.id,
        title: `${note.title} Practice Quiz`,
        questions,
      };
      addQuizSet(newSet);
      setCurrentSetId(newSet.id);
      setAnswers({});
      setShowResults(false);
    } catch (error: unknown) {
      console.error('Failed to generate quiz', error);
      setErrorMessage(formatGeminiErrorMessage(error, 'Failed to generate quiz.'));
    } finally {
      setIsGenerating(false);
    }
  };

  const handleOptionSelect = (qIndex: number, option: string) => {
    if (showResults) return;
    setAnswers((prev) => ({ ...prev, [qIndex]: option }));
  };

  const isCorrectChoice = (option: string, correctAnswer: string, oIndex: number) => {
    if (!correctAnswer) return false;
    if (option === correctAnswer || `${String.fromCharCode(65 + oIndex)}. ${option}` === correctAnswer) {
      return true;
    }
    const normOpt = normalizeComparableAnswer(option);
    const normAns = normalizeComparableAnswer(correctAnswer);
    if (normOpt && normAns && normOpt === normAns) {
      return true;
    }
    const letterMatch = correctAnswer.trim().match(/^([A-Da-d])(?:[.)])?$/);
    if (letterMatch && letterMatch[1].toUpperCase() === String.fromCharCode(65 + oIndex)) {
      return true;
    }
    return false;
  };

  const calculateScore = () => {
    if (!activeSet) return 0;
    let score = 0;
    activeSet.questions.forEach((q, idx) => {
      const selected = answers[idx];
      if (!selected) return;
      const oIdx = q.options.findIndex((o) => o === selected);
      if (oIdx >= 0 && isCorrectChoice(selected, q.correctAnswer, oIdx)) {
        score++;
      }
    });
    return score;
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 md:px-8 py-4 sm:py-8 space-y-5">
      <PageHeader
        title="Exam Quiz"
        description="Take MCQ quizzes from your notes."
      />

      {!activeSet && (
        <Surface variant="elevated" padding="md" className="space-y-3">
          <div className="flex flex-col md:flex-row gap-3 md:items-end">
            <div className="flex-1">
              <SelectField
                label="Note"
                value={selectedNoteId}
                onChange={(e) => setSelectedNoteId(e.target.value)}
              >
                <option value="">Choose a note...</option>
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
              {!isOnline ? 'Offline' : 'Create Quiz'}
            </PrimaryButton>
          </div>
          {!isOnline && (
            <p className="text-xs text-[#C2410C] flex items-center gap-1.5 font-medium">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              <span>Offline — saved quizzes still work.</span>
            </p>
          )}
        </Surface>
      )}

      {errorMessage && <ErrorBanner message={errorMessage} />}

      {!activeSet && quizSets.length === 0 && (
        <EmptyState
          icon={<GraduationCap className="w-6 h-6" />}
          title="No quizzes yet"
          description={
            notes.length > 0
              ? 'Select a note above to create a quiz.'
              : 'Save a note first to create a quiz.'
          }
        />
      )}

      {!activeSet && quizSets.length > 0 && (
        <section className="space-y-3.5">
          <SectionHeader
            title="Quizzes"
            meta={`${quizSets.length}`}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {quizSets.map((set) => (
              <motion.button
                key={set.id}
                type="button"
                whileTap={{ scale: 0.985 }}
                onClick={() => {
                  setCurrentSetId(set.id);
                  setAnswers({});
                  setShowResults(false);
                }}
                className="text-left bg-white p-4 rounded-2xl border border-[#E5E7EB] shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-[#BFDBFE] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35"
              >
                <h4 className="font-display font-semibold text-sm sm:text-base text-[#111827] line-clamp-2">
                  {set.title}
                </h4>
                <p className="text-xs text-[#64748B] mt-2 tabular-nums">
                  {set.questions.length} question{set.questions.length === 1 ? '' : 's'}
                </p>
              </motion.button>
            ))}
          </div>
        </section>
      )}

      {activeSet && (
        <div className="space-y-6 pb-6" ref={contentRef}>
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setCurrentSetId(null)}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-2 text-sm font-medium text-[#64748B] hover:text-[#111827] rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35 print:hidden"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Quizzes</span>
            </button>

            <h3 className="font-display text-base sm:text-lg font-bold text-[#111827] truncate text-center">
              {activeSet.title}
            </h3>

            <IconButton label="Download quiz PDF" onClick={downloadPDF} className="print:hidden">
              <Download className="w-4 h-4" />
            </IconButton>
          </div>

          <div className="space-y-4">
            {activeSet.questions.map((q, qIndex) => (
              <Surface key={qIndex} variant="elevated" padding="md" className="space-y-4">
                <h4 className="font-display text-base sm:text-lg font-semibold text-[#111827] leading-snug">
                  <span className="text-[#64748B] font-mono text-sm mr-2 tabular-nums">
                    {qIndex + 1}.
                  </span>
                  <MathContent variant="inline">{q.question}</MathContent>
                </h4>

                <div className="space-y-2" role="radiogroup" aria-label={`Question ${qIndex + 1}`}>
                  {q.options.map((option, oIndex) => {
                    const isSelected = answers[qIndex] === option;
                    const isCorrect = isCorrectChoice(option, q.correctAnswer, oIndex);

                    let optionClass =
                      'bg-white border-[#E5E7EB] hover:bg-[#F8FAFC] text-[#111827]';

                    if (!showResults) {
                      if (isSelected) {
                        optionClass =
                          'bg-[#EFF6FF] border-[#2563EB] text-[#1E3A8A] ring-1 ring-[#2563EB]/30';
                      }
                    } else if (isCorrect) {
                      optionClass =
                        'bg-[#F0FDF4] border-[#16A34A] text-[#14532D] ring-1 ring-[#16A34A]/30';
                    } else if (isSelected && !isCorrect) {
                      optionClass =
                        'bg-rose-50 border-rose-500 text-rose-900 ring-1 ring-rose-500/30';
                    } else {
                      optionClass = 'bg-[#F8FAFC] border-[#E5E7EB] text-[#94A3B8] opacity-75';
                    }

                    return (
                      <button
                        key={oIndex}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => handleOptionSelect(qIndex, option)}
                        disabled={showResults}
                        className={`w-full text-left px-4 py-3.5 min-h-[48px] rounded-xl border transition-colors flex items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35 ${optionClass}`}
                      >
                        <span className="text-sm sm:text-[15px] font-medium">
                          <MathContent variant="inline">{option}</MathContent>
                        </span>
                        {showResults && isCorrect && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D] shrink-0">
                            <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                            <span className="hidden sm:inline">Correct</span>
                          </span>
                        )}
                        {showResults && isSelected && !isCorrect && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 shrink-0">
                            <XCircle className="w-4 h-4 text-rose-600" />
                            <span className="hidden sm:inline">Incorrect</span>
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {showResults && (
                  <div className="p-3.5 bg-[#F8FAFC] rounded-xl border border-[#E5E7EB] text-sm text-[#334155]">
                    <span className="font-semibold text-[#111827]">Explanation: </span>
                    <MathContent variant="inline">{q.explanation}</MathContent>
                  </div>
                )}
              </Surface>
            ))}
          </div>

          {!showResults ? (
            <div className="flex justify-end print:hidden">
              <PrimaryButton
                variant="brand"
                onClick={() => setShowResults(true)}
                disabled={Object.keys(answers).length !== activeSet.questions.length}
                className="w-full sm:w-auto sm:min-w-[180px]"
              >
                Submit Quiz
              </PrimaryButton>
            </div>
          ) : (
            <Surface variant="tinted" padding="lg" className="text-center space-y-3">
              <h3 className="font-display text-2xl font-bold text-[#111827]">Quiz Complete!</h3>
              <p className="text-[#1E3A8A] text-base sm:text-lg tabular-nums">
                You scored{' '}
                <span className="font-bold text-[#2563EB]">{calculateScore()}</span> out of{' '}
                {activeSet.questions.length}
              </p>
              <div className="pt-1 print:hidden">
                <SecondaryButton
                  leftIcon={<RotateCcw className="w-4 h-4" />}
                  onClick={() => {
                    setAnswers({});
                    setShowResults(false);
                  }}
                >
                  Retake Quiz
                </SecondaryButton>
              </div>
            </Surface>
          )}
        </div>
      )}
    </div>
  );
}
