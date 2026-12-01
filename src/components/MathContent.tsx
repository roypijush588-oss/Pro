import React, { useMemo } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { normalizeMathText } from '../lib/mathText';
import { MermaidBlock } from './MermaidBlock';

interface MathContentProps {
  children: string | null | undefined;
  /**
   * 'prose': full Markdown document with headings, lists, tables, diagrams, and display equations.
   * 'inline': single-line / compact UI elements (questions, MCQ options, flashcard text, badges).
   */
  variant?: 'prose' | 'inline';
  className?: string;
}

const PROSE_COMPONENTS: Components = {
  h1({ children }) {
    return (
      <h1 className="font-display text-lg sm:text-xl font-bold text-[#111827] dark:text-slate-100 mt-5 mb-2 first:mt-0 leading-snug">
        {children}
      </h1>
    );
  },
  h2({ children }) {
    return (
      <h2 className="font-display text-base sm:text-lg font-bold text-[#111827] dark:text-slate-100 mt-4 mb-2 first:mt-0 leading-snug border-b border-[#F1F5F9] dark:border-slate-800 pb-1">
        {children}
      </h2>
    );
  },
  h3({ children }) {
    return (
      <h3 className="font-display text-[15px] sm:text-base font-semibold text-[#111827] dark:text-slate-100 mt-3.5 mb-1.5 first:mt-0 leading-snug">
        {children}
      </h3>
    );
  },
  h4({ children }) {
    return (
      <h4 className="font-display text-sm sm:text-[15px] font-semibold text-[#1E293B] dark:text-slate-200 mt-3 mb-1 first:mt-0 leading-snug">
        {children}
      </h4>
    );
  },
  p({ children }) {
    return <p className="my-2.5 leading-relaxed first:mt-0 last:mb-0">{children}</p>;
  },
  ul({ children }) {
    return (
      <ul className="my-2.5 pl-5 list-disc space-y-1.5 marker:text-[#64748B] dark:marker:text-slate-400">
        {children}
      </ul>
    );
  },
  ol({ children }) {
    return (
      <ol className="my-2.5 pl-5 list-decimal space-y-1.5 marker:text-[#475569] dark:marker:text-slate-300 marker:font-medium">
        {children}
      </ol>
    );
  },
  li({ children }) {
    return <li className="leading-relaxed pl-0.5 [&>p]:my-1">{children}</li>;
  },
  blockquote({ children }) {
    return (
      <blockquote className="my-3 border-l-4 border-[#2563EB] bg-[#EFF6FF]/60 dark:bg-blue-950/30 px-3.5 py-2 rounded-r-lg text-[#1E293B] dark:text-slate-200 [&>p]:my-1">
        {children}
      </blockquote>
    );
  },
  hr() {
    return <hr className="my-4 border-0 border-t border-[#E5E7EB] dark:border-slate-800" />;
  },
  strong({ children }) {
    return <strong className="font-semibold">{children}</strong>;
  },
  a({ href, children }) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-[#2563EB] dark:text-blue-400 underline underline-offset-2 hover:text-[#1D4ED8]"
      >
        {children}
      </a>
    );
  },
  pre({ children }) {
    return (
      <pre className="my-3 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 p-3 overflow-x-auto text-xs sm:text-sm leading-relaxed [&>code]:bg-transparent [&>code]:p-0 [&>code]:text-inherit [&>code]:rounded-none">
        {children}
      </pre>
    );
  },
  table({ children }) {
    return (
      <div className="my-4 w-full overflow-x-auto print:overflow-visible rounded-xl border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-slate-900">
        <table className="w-full border-collapse text-left text-xs sm:text-sm">{children}</table>
      </div>
    );
  },
  thead({ children }) {
    return (
      <thead className="bg-[#F8FAFC] dark:bg-slate-800/80 border-b border-[#E5E7EB] dark:border-slate-700">
        {children}
      </thead>
    );
  },
  th({ children }) {
    return (
      <th className="px-3 py-2 font-semibold text-[#111827] dark:text-slate-100 whitespace-nowrap">
        {children}
      </th>
    );
  },
  td({ children }) {
    return (
      <td className="px-3 py-2 border-t border-[#F1F5F9] dark:border-slate-800 align-top text-[#334155] dark:text-slate-300">
        {children}
      </td>
    );
  },
  code({ className, children, ...props }) {
    const match = /language-(\w+)/.exec(className || '');
    const lang = match?.[1]?.toLowerCase();
    const raw = String(children ?? '').replace(/\n$/, '');

    if (lang === 'mermaid') {
      return <MermaidBlock chart={raw} />;
    }

    if (className) {
      return (
        <code className={className} {...props}>
          {children}
        </code>
      );
    }

    return (
      <code
        className="px-1.5 py-0.5 rounded bg-[#F1F5F9] dark:bg-slate-800 text-[#0F172A] dark:text-blue-300 text-[0.875em] font-mono"
        {...props}
      >
        {children}
      </code>
    );
  },
};

const INLINE_COMPONENTS: Components = {
  p({ children }) {
    return <span className="inline">{children}</span>;
  },
};

const REMARK_PLUGINS = [remarkMath, remarkGfm];
const REHYPE_PLUGINS = [[rehypeKatex, { throwOnError: false, strict: 'ignore' }]] as Parameters<
  typeof Markdown
>[0]['rehypePlugins'];

export function MathContent({
  children,
  variant = 'prose',
  className = '',
}: MathContentProps) {
  const normalized = useMemo(() => normalizeMathText(children ?? ''), [children]);

  if (!normalized) return null;

  if (variant === 'inline') {
    return (
      <span
        className={`tex2jax_ignore [&_.katex]:text-[1em] [&_.katex-display]:my-1 [&_.katex-display]:overflow-x-auto print:[&_.katex-display]:overflow-visible ${className}`}
      >
        <Markdown
          remarkPlugins={REMARK_PLUGINS}
          rehypePlugins={REHYPE_PLUGINS}
          components={INLINE_COMPONENTS}
        >
          {normalized}
        </Markdown>
      </span>
    );
  }

  return (
    <div
      className={`tex2jax_ignore [&_.katex-display]:my-3 [&_.katex-display]:py-1.5 [&_.katex-display]:px-1 [&_.katex-display]:overflow-x-auto print:[&_.katex-display]:overflow-visible [&_.katex-display]:max-w-full [&_.katex-display]:text-center ${className}`}
    >
      <Markdown
        remarkPlugins={REMARK_PLUGINS}
        rehypePlugins={REHYPE_PLUGINS}
        components={PROSE_COMPONENTS}
      >
        {normalized}
      </Markdown>
    </div>
  );
}
