import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Search, Folder, FileText, Trash2, Clock, ArrowRight, Plus } from 'lucide-react';
import { useStore, Note } from '../store/useStore';
import { PageHeader } from './ui/Typography';
import { InputField } from './ui/InputField';
import { EmptyState } from './ui/EmptyState';
import { PrimaryButton } from './ui/Button';
import { ConfirmDialog } from './ui/Modal';

interface NotesListProps {
  onSelectNote: (id: string) => void;
  onCreateNew?: () => void;
}

export function NotesList({ onSelectNote, onCreateNew }: NotesListProps) {
  const { notes, deleteNote } = useStore();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [notePendingDelete, setNotePendingDelete] = useState<Note | null>(null);

  const folders = Array.from(new Set(notes.map((n) => n.folder || 'Uncategorized')));

  const filteredNotes = notes.filter((note) => {
    const query = searchQuery.toLowerCase();
    const matchesSearch =
      (note.title ?? '').toLowerCase().includes(query) ||
      (note.summary ?? '').toLowerCase().includes(query);
    const matchesFolder = selectedFolder
      ? (note.folder || 'Uncategorized') === selectedFolder
      : true;
    return matchesSearch && matchesFolder;
  });

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 md:px-8 py-6 sm:py-8 space-y-6">
      <PageHeader
        eyebrow="Library"
        icon={<Folder className="w-4 h-4" />}
        title="My Notes"
        description="Search, read, edit, and export your saved Madhyamik summaries offline."
        actions={
          onCreateNew ? (
            <PrimaryButton
              variant="brand"
              leftIcon={<Plus className="w-4 h-4" />}
              onClick={onCreateNew}
            >
              New Summary
            </PrimaryButton>
          ) : undefined
        }
      />

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex gap-2 overflow-x-auto pb-1 hide-scrollbar">
          <button
            type="button"
            onClick={() => setSelectedFolder(null)}
            className={`min-h-[40px] px-4 py-1.5 rounded-xl text-sm font-medium whitespace-nowrap transition-colors border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35 ${
              selectedFolder === null
                ? 'bg-[#111827] border-[#111827] text-white'
                : 'bg-white border-[#E5E7EB] text-[#475569] hover:bg-[#F8FAFC] hover:text-[#111827]'
            }`}
          >
            All Notes ({notes.length})
          </button>
          {folders.map((folder) => (
            <button
              key={folder}
              type="button"
              onClick={() => setSelectedFolder(folder)}
              className={`min-h-[40px] px-4 py-1.5 rounded-xl text-sm font-medium whitespace-nowrap transition-colors border flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35 ${
                selectedFolder === folder
                  ? 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1D4ED8]'
                  : 'bg-white border-[#E5E7EB] text-[#475569] hover:bg-[#F8FAFC] hover:text-[#111827]'
              }`}
            >
              <Folder className="w-3.5 h-3.5" />
              <span>{folder}</span>
            </button>
          ))}
        </div>

        <div className="w-full md:w-72 shrink-0">
          <InputField
            type="text"
            aria-label="Search saved notes"
            placeholder="Search notes..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            leftIcon={<Search className="w-4 h-4" />}
          />
        </div>
      </div>

      {filteredNotes.length === 0 ? (
        <EmptyState
          icon={<FileText className="w-6 h-6" />}
          title={notes.length === 0 ? 'Your library is empty' : 'No matching notes'}
          description={
            notes.length === 0
              ? 'Create a summary or save a Study Mode lesson to access it anytime offline.'
              : 'Try adjusting your search keywords or folder filter.'
          }
          action={
            notes.length === 0 && onCreateNew ? (
              <PrimaryButton
                variant="brand"
                leftIcon={<Plus className="w-4 h-4" />}
                onClick={onCreateNew}
              >
                Create Summary
              </PrimaryButton>
            ) : undefined
          }
        />
      ) : (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.2 }}
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          {filteredNotes.map((note) => (
            <article
              key={note.id}
              className="bg-white rounded-2xl border border-[#E5E7EB] shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-[#BFDBFE] transition-colors flex flex-col justify-between min-h-[188px] overflow-hidden"
            >
              <div className="p-5 flex-1 flex flex-col">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectNote(note.id)}
                    className="text-left flex-1 min-w-0 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35 rounded-lg"
                  >
                    <h3 className="font-display font-semibold text-base text-[#111827] group-hover:text-[#2563EB] transition-colors line-clamp-1">
                      {note.title || 'Untitled Note'}
                    </h3>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNotePendingDelete(note)}
                    aria-label={`Delete ${note.title || 'note'}`}
                    title="Delete Note"
                    className="min-w-[36px] min-h-[36px] -mt-1.5 -mr-1.5 inline-flex items-center justify-center rounded-xl text-[#94A3B8] hover:text-rose-600 hover:bg-rose-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/35 shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectNote(note.id)}
                  className="text-left mt-2.5 flex-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/35 rounded-lg"
                >
                  <p className="text-sm text-[#475569] line-clamp-3 leading-relaxed">
                    {(note.summary ?? '').replace(/[*#`]/g, '').trim() || 'No summary preview'}
                  </p>
                </button>
              </div>

              <div className="px-5 py-3 border-t border-[#F1F5F9] bg-[#F8FAFC]/70 flex items-center justify-between gap-2 text-xs text-[#64748B]">
                <div className="flex items-center gap-2 min-w-0 truncate tabular-nums">
                  <span className="truncate">{note.folder || 'Uncategorized'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 shrink-0">
                    <Clock className="w-3 h-3" />
                    {note.date ? new Date(note.date).toLocaleDateString() : 'Saved'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectNote(note.id)}
                  className="inline-flex items-center gap-1 font-semibold text-[#2563EB] hover:text-[#1D4ED8] shrink-0"
                >
                  <span>Open</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </article>
          ))}
        </motion.div>
      )}

      <ConfirmDialog
        isOpen={Boolean(notePendingDelete)}
        onClose={() => setNotePendingDelete(null)}
        onConfirm={() => {
          if (notePendingDelete) {
            deleteNote(notePendingDelete.id);
          }
        }}
        title="Delete saved note?"
        description={`"${notePendingDelete?.title || 'This note'}" will be permanently removed from your local library.`}
        confirmLabel="Delete Note"
        tone="danger"
      />
    </div>
  );
}
