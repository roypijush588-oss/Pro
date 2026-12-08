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
      <div className="bg-white/95 dark:bg-[#09101D]/95 backdrop-blur-md border-b border-[#E7EBF3] dark:border-[#1E2B45] px-3.5 sm:px-6 md:px-8 py-2.5 sticky top-[57px] lg:top-[67px] z-20 print:hidden">
        <div className="max-w-[1480px] mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="hidden sm:block">
            <h2 className="font-display text-xs font-extrabold text-[#172033] dark:text-white tracking-tight">
              Practice &amp; Assessment
            </h2>
            <p className="text-[11px] text-[#748097] dark:text-slate-400">
              Topic drills, timed mock exams, and active-recall flashcards.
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
                label: 'Mock Exam',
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
