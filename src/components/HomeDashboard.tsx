import React from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  BrainCircuit,
  Clock,
  FileText,
  Folder,
  GraduationCap,
  HelpCircle,
  Lightbulb,
  ListChecks,
  Plus,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { HISTORY_ORIGIN_META, inferHistoryOrigin } from '../lib/historyUtils';
import { PrimaryButton, SecondaryButton } from './ui/Button';
import { Surface } from './ui/Surface';
import { SectionHeader } from './ui/Typography';
import { ToolShortcut } from './ui/ToolShortcut';
import { StatusPill } from './ui/StatusIndicator';
import { EmptyState } from './ui/EmptyState';

interface HomeDashboardProps {
  onNavigate: (tab: string) => void;
  onSelectNote: (noteId: string) => void;
}

export function HomeDashboard({ onNavigate, onSelectNote }: HomeDashboardProps) {
  const { notes, flashcardSets, quizSets, pendingSummaries } = useStore();
  const isOnline = useOnlineStatus();

  const pendingCount = pendingSummaries.filter(
    (item) => item.status === 'pending' || item.status === 'syncing'
  ).length;

  const recentNotes = notes.slice(0, 4);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 md:px-8 py-5 sm:py-8 space-y-8">
      {/* Hero Launchpad */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24 }}
        className="rounded-3xl bg-white border border-[#E5E7EB] p-5 sm:p-7 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-xs font-semibold uppercase tracking-[0.06em] text-[#2563EB]">
                Home · WBBSE Class 10 Madhyamik
              </span>
              <span className="text-[#CBD5E1]" aria-hidden="true">
                ·
              </span>
              <StatusPill
                tone={isOnline ? 'success' : 'warning'}
                icon={isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              >
                {isOnline ? 'Online · AI Ready' : 'Offline · Cached Access'}
              </StatusPill>
              {pendingCount > 0 && (
                <StatusPill tone="blue">
                  {pendingCount} queued
                </StatusPill>
              )}
            </div>

            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111827]">
              Home
            </h1>
            <p className="text-sm sm:text-[15px] text-[#64748B] leading-relaxed">
              Summarize textbook chapters or scanned pages, study with AI chat, and test yourself
              with Practice Mode and Quizzes in one focused workspace.
            </p>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 pt-1">
              <PrimaryButton
                variant="brand"
                leftIcon={<Lightbulb className="w-4 h-4" />}
                onClick={() => onNavigate('study')}
                className="w-full sm:w-auto"
              >
                Open Study Chat
              </PrimaryButton>
              <SecondaryButton
                leftIcon={<ListChecks className="w-4 h-4 text-[#2563EB]" />}
                onClick={() => onNavigate('practice')}
                className="w-full sm:w-auto"
              >
                Practice Mode
              </SecondaryButton>
            </div>
          </div>

          {/* Live Library Counts (Strictly derived from Zustand store) */}
          <div className="grid grid-cols-3 lg:grid-cols-2 gap-2.5 sm:gap-3 lg:w-72 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('notes')}
              className="text-left p-3.5 rounded-2xl bg-[#F8FAFC] border border-[#E5E7EB] hover:border-[#BFDBFE] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35"
            >
              <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B] block">
                History
              </span>
              <span className="font-display text-2xl font-bold text-[#111827] tabular-nums mt-1 block">
                {notes.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('flashcards')}
              className="text-left p-3.5 rounded-2xl bg-[#F8FAFC] border border-[#E5E7EB] hover:border-[#BFDBFE] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35"
            >
              <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B] block">
                Decks
              </span>
              <span className="font-display text-2xl font-bold text-[#111827] tabular-nums mt-1 block">
                {flashcardSets.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('exam')}
              className="text-left p-3.5 rounded-2xl bg-[#F8FAFC] border border-[#E5E7EB] hover:border-[#BFDBFE] transition-colors lg:col-span-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                  Saved Quizzes
                </span>
                {pendingCount > 0 && (
                  <span className="text-[11px] font-medium text-[#2563EB] tabular-nums">
                    {pendingCount} pending
                  </span>
                )}
              </div>
              <span className="font-display text-2xl font-bold text-[#111827] tabular-nums mt-1 block">
                {quizSets.length}
              </span>
            </button>
          </div>
        </div>
      </motion.section>

      {/* Study Workflows / Tool Shortcuts */}
      <section className="space-y-4">
        <SectionHeader
          title="Study Workspaces"
          meta="All Madhyamik tools"
        />

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, delay: 0.04 }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
        >
          <ToolShortcut
            title="Study Mode"
            description="Structured Madhyamik concept lessons & PDF"
            icon={<Lightbulb className="w-5 h-5" />}
            tone="blue"
            onClick={() => onNavigate('study')}
          />
          <ToolShortcut
            title="Create Notes"
            description="Turn chapter text or photos into tidy notes"
            icon={<FileText className="w-5 h-5" />}
            tone="blue"
            onClick={() => onNavigate('notemaker')}
          />
          <ToolShortcut
            title="Homework Solver"
            description="Step-by-step solutions with formulas"
            icon={<BookOpen className="w-5 h-5" />}
            tone="ink"
            onClick={() => onNavigate('homework')}
          />
          <ToolShortcut
            title="Question Bank"
            description="MCQ, VSA, SA & LA questions with answers"
            icon={<HelpCircle className="w-5 h-5" />}
            tone="blue"
            onClick={() => onNavigate('questions')}
          />
          <ToolShortcut
            title="Practice Generator"
            description="Interactive question-by-question practice"
            icon={<ListChecks className="w-5 h-5" />}
            tone="success"
            onClick={() => onNavigate('practice')}
          />
          <ToolShortcut
            title="Quick Revision"
            description="High-yield facts and formula recap"
            icon={<Zap className="w-5 h-5" />}
            tone="warning"
            onClick={() => onNavigate('revision')}
          />
          <ToolShortcut
            title="History"
            description="Search, resume, listen, and export saved chats & notes"
            icon={<Folder className="w-5 h-5" />}
            tone="ink"
            meta={`${notes.length}`}
            onClick={() => onNavigate('notes')}
          />
          <ToolShortcut
            title="Flashcards"
            description="3D active recall decks from your notes"
            icon={<BrainCircuit className="w-5 h-5" />}
            tone="success"
            meta={`${flashcardSets.length}`}
            onClick={() => onNavigate('flashcards')}
          />
          <ToolShortcut
            title="Exam Booster"
            description="MCQ test builder from saved summaries"
            icon={<GraduationCap className="w-5 h-5" />}
            tone="warning"
            meta={`${quizSets.length}`}
            onClick={() => onNavigate('exam')}
          />
        </motion.div>
      </section>

      {/* Recent History + Quick Start Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 space-y-3.5">
          <SectionHeader
            title="Recent History"
            meta={notes.length > 0 ? `${notes.length} saved` : undefined}
            action={
              notes.length > 0 ? (
                <button
                  type="button"
                  onClick={() => onNavigate('notes')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] min-h-[36px] px-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35"
                >
                  <span>View all</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : undefined
            }
          />

          {recentNotes.length === 0 ? (
            <EmptyState
              icon={<FileText className="w-6 h-6" />}
              title="No history yet"
              description="Summarize a textbook page, ask Study Mode, or generate questions to build your History."
              action={
                <PrimaryButton
                  variant="brand"
                  leftIcon={<Plus className="w-4 h-4" />}
                  onClick={() => onNavigate('new')}
                >
                  Create First Summary
                </PrimaryButton>
              }
            />
          ) : (
            <Surface variant="flat" padding="none" className="divide-y divide-[#E5E7EB] overflow-hidden">
              {recentNotes.map((note) => {
                const origin = inferHistoryOrigin(note);
                const originMeta = HISTORY_ORIGIN_META[origin];
                return (
                  <button
                    key={note.id}
                    type="button"
                    onClick={() => onSelectNote(note.id)}
                    className="w-full text-left px-4 sm:px-5 py-4 hover:bg-[#F8FAFC] transition-colors flex items-start justify-between gap-4 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2563EB]/40"
                  >
                    <div className="min-w-0 space-y-1">
                      <h3 className="font-display text-sm sm:text-[15px] font-semibold text-[#111827] group-hover:text-[#2563EB] transition-colors truncate">
                        {note.title || 'Untitled Entry'}
                      </h3>
                      <p className="text-xs text-[#64748B] line-clamp-1">
                        {(note.summary ?? '').replace(/[*#`]/g, '').trim() || 'No preview available'}
                      </p>
                      <div className="flex items-center gap-2 text-[11px] text-[#64748B] pt-0.5 tabular-nums">
                        <span className={`font-semibold ${originMeta.textClass}`}>
                          {originMeta.label}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {note.date ? new Date(note.date).toLocaleDateString() : 'Saved'}
                        </span>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#2563EB] group-hover:translate-x-0.5 transition-all shrink-0 mt-1" />
                  </button>
                );
              })}
            </Surface>
          )}
        </section>

        {/* Compact Quick Start Guide */}
        <section className="space-y-3.5">
          <SectionHeader title="Quick Start" />
          <Surface variant="inset" padding="md" className="space-y-3">
            <button
              type="button"
              onClick={() => onNavigate('new')}
              className="w-full text-left p-3.5 rounded-xl bg-white border border-[#E5E7EB] hover:border-[#BFDBFE] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35"
            >
              <span className="text-xs font-semibold text-[#2563EB] block">Step 1 · Capture</span>
              <span className="font-display text-sm font-semibold text-[#111827] mt-0.5 block">
                Scan a textbook page
              </span>
              <span className="text-xs text-[#64748B] mt-0.5 block">
                Upload a photo in New Summary for bilingual or exam-ready notes.
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('questions')}
              className="w-full text-left p-3.5 rounded-xl bg-white border border-[#E5E7EB] hover:border-[#BFDBFE] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35"
            >
              <span className="text-xs font-semibold text-[#2563EB] block">Step 2 · Drill</span>
              <span className="font-display text-sm font-semibold text-[#111827] mt-0.5 block">
                Build a question bank
              </span>
              <span className="text-xs text-[#64748B] mt-0.5 block">
                Generate 1, 2, and 5-mark Madhyamik questions and export a worksheet PDF.
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate(notes.length > 0 ? 'flashcards' : 'practice')}
              className="w-full text-left p-3.5 rounded-xl bg-white border border-[#E5E7EB] hover:border-[#BFDBFE] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35"
            >
              <span className="text-xs font-semibold text-[#16A34A] block">Step 3 · Recall</span>
              <span className="font-display text-sm font-semibold text-[#111827] mt-0.5 block">
                {notes.length > 0 ? 'Turn notes into flashcards' : 'Run a practice session'}
              </span>
              <span className="text-xs text-[#64748B] mt-0.5 block">
                {notes.length > 0
                  ? 'Convert saved notes into flip cards and MCQ quizzes for offline study.'
                  : 'Test yourself step-by-step with instant explanations.'}
              </span>
            </button>
          </Surface>
        </section>
      </div>
    </div>
  );
}
