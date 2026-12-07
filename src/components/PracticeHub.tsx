import React from 'react';
import { BrainCircuit, GraduationCap, ListChecks } from 'lucide-react';
import { PracticeGenerator } from './PracticeGenerator';
import { ExamBoosterView } from './ExamBoosterView';
import { FlashcardsView } from './FlashcardsView';
import { SegmentedControl } from './ui/SegmentedControl';

export type PracticeSubTab = 'practice' | 'quiz' | 'flashcards';

interface PracticeHubProps {
  activeSubTab: PracticeSubTab;
  onSubTabChange: (subTab: PracticeSubTab) => void;
}

export function PracticeHub({ activeSubTab, onSubTabChange }: PracticeHubProps) {
  return (
    <div className="min-h-full">
      <div className="bg-white/95 dark:bg-[#09101D]/95 backdrop-blur-md border-b border-[#E5E7EB] dark:border-[#1E2B45] px-4 sm:px-6 md:px-8 py-2.5 sticky top-0 z-20 pt-safe print:hidden">
        <div className="max-w-4xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="hidden sm:block">
            <h2 className="font-display text-sm font-semibold text-[#111827] dark:text-white">
              Practice Mode
            </h2>
            <p className="text-xs text-[#64748B] dark:text-slate-400">
              Interactive drills, MCQ quizzes, and 3D flashcards.
            </p>
          </div>
          <SegmentedControl<PracticeSubTab>
            ariaLabel="Practice mode tools"
            layoutId="practice-mode-switcher"
            size="sm"
            fullWidth
            className="sm:w-auto"
            value={activeSubTab}
            onChange={onSubTabChange}
            options={[
              {
                value: 'practice',
                label: 'Practice',
                icon: <ListChecks className="w-3.5 h-3.5" />,
              },
              {
                value: 'quiz',
                label: 'Quiz',
                icon: <GraduationCap className="w-3.5 h-3.5" />,
              },
              {
                value: 'flashcards',
                label: 'Flashcards',
                icon: <BrainCircuit className="w-3.5 h-3.5" />,
              },
            ]}
          />
        </div>
      </div>

      {activeSubTab === 'practice' && <PracticeGenerator />}
      {activeSubTab === 'quiz' && <ExamBoosterView />}
      {activeSubTab === 'flashcards' && (
        <FlashcardsView onPracticeAsQuiz={() => onSubTabChange('quiz')} />
      )}
    </div>
  );
}
