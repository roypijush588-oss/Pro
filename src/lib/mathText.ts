/**
 * Utilities for normalizing AI-generated Markdown + LaTeX math text
 * so remark-math + rehype-katex + remark-gfm render formulas, headings, lists, and tables consistently.
 */

const CODE_SEGMENT_RE = /(```[\s\S]*?```|`[^`\n]+`)/g;

/**
 * Normalizes math delimiters and Markdown block spacing outside code blocks:
 * - Promotes single-line $$ ... $$ blocks onto multiline $$\n...\n$$ blocks so remark-math centers display equations
 * - Converts \[ ... \] -> $$ ... $$
 * - Converts \( ... \) -> $ ... $
 * - Trims inner whitespace inside single $ ... $ spans (remark-math v6 ignores `$ x $`)
 * - Adds safe outer spacing when $...$ touches Unicode letters (e.g., Bengali/Hindi)
 * - Ensures blank lines before headings, lists, and GFM Markdown table blocks
 */
export function normalizeMathText(input: string): string {
  if (!input) return '';

  const segments = input.split(CODE_SEGMENT_RE);
  return segments
    .map((segment, idx) => {
      // Odd indices are fenced or inline code blocks captured by CODE_SEGMENT_RE
      if (idx % 2 === 1) {
        return segment;
      }

      let text = segment;

      // Promote single-line $$ ... $$ display equations onto separate block lines
      // (remark-math v6 parses single-line $$...$$ as inline math rather than centered display math).
      text = text.replace(
        /(?<!\\)\$\$([^\n$][\s\S]*?[^\n$]?)\$\$/g,
        (full, inner: string) => {
          if (inner.includes('\n')) return full;
          const trimmed = inner.trim();
          return trimmed ? `\n\n$$\n${trimmed}\n$$\n\n` : '';
        }
      );

      // Convert \[ ... \] display math to $$ ... $$
      text = text.replace(/\\\[([\s\S]*?)\\\]/g, (_match, inner: string) => {
        const trimmed = inner.trim();
        return trimmed ? `\n$$\n${trimmed}\n$$\n` : '';
      });

      // Convert \( ... \) inline math to $ ... $
      text = text.replace(/\\\(([\s\S]*?)\\\)/g, (_match, inner: string) => {
        const trimmed = inner.trim();
        return trimmed ? `$${trimmed}$` : '';
      });

      // Trim whitespace immediately inside single-dollar inline math `$ expr $` -> `$expr$`
      // while leaving currency like `$50 and $100` untouched.
      text = text.replace(
        /(?<!\\)(?<!\$)\$(?!\$)([^$\n]{1,220}?)(?<!\$)\$(?!\$)/g,
        (full, inner: string) => {
          const trimmed = inner.trim();
          if (!trimmed) return full;
          if (/^\d[\d,.]*\s+[A-Za-z]{2,}\s+/.test(inner)) {
            return full;
          }
          if (inner === trimmed) return full;
          return `$${trimmed}$`;
        }
      );

      // Ensure $...$ touching adjacent Unicode word characters (e.g. Bengali/Hindi/letters) has a space around it
      // without touching escaped \$ or double $$.
      text = text.replace(
        /([\p{L}\p{M}\p{N}])(\$(?!\$)[^$\n]+?\$(?!\$))/gu,
        '$1 $2'
      );
      text = text.replace(
        /(\$(?!\$)[^$\n]+?\$(?!\$))([\p{L}\p{M}])/gu,
        '$1 $2'
      );

      // Promote standalone single-dollar equation lines in multiline prose (e.g. "standard form:\n$ax^2 + bx + c = 0$\nwhere...")
      // to display math blocks while leaving single-line inline expressions (MCQ options, badges) untouched.
      if (text.includes('\n')) {
        text = text.replace(
          /(^|\n)[ \t]*\$(?!\$)([^$\n]*?(?:=|\\frac|\\sum|\\int|\\approx|\\implies|\\iff)[^$\n]*?)\$(?!\$)[ \t]*(?=\n|$)/g,
          (_full, lead: string, inner: string) => {
            const trimmed = inner.trim();
            return trimmed ? `${lead}\n$$\n${trimmed}\n$$\n\n` : lead;
          }
        );

        // Promote bare standalone "Milestone N: Title" lines (no Markdown heading marker) into clean ### headings
        text = text.replace(
          /(^|\n)(Milestone \d+\s*:[^\n.!?]{3,90})(?=\n|$)/g,
          (_full, lead: string, heading: string) => `${lead}\n### ${heading.trim()}\n\n`
        );
      }

      // Ensure a blank line before Markdown headings when immediately following a non-heading text line
      text = text.replace(
        /([^\n])\n(#{1,4}[ \t]+\S)/g,
        '$1\n\n$2'
      );

      // Ensure a blank line before the start of a Markdown bullet/numbered list when preceded by a non-list line
      text = text.replace(
        /(^|\n)(?![ \t]*(?:[-*+]|\d+[.)])[ \t])([^\n]+)\n([ \t]*(?:[-*]|\d+[.)])[ \t]+\S)/g,
        '$1$2\n\n$3'
      );

      // Ensure a blank line immediately before a GFM table if directly preceded by a non-table line
      text = text.replace(
        /([^\n|][^\n]*)\n(\|[^\n]+\|\n\|[\s:|-]+\|)/g,
        '$1\n\n$2'
      );

      // Collapse 3+ consecutive newlines down to 2
      text = text.replace(/\n{3,}/g, '\n\n');

      return text;
    })
    .join('');
}

/**
 * Normalizes an answer/option comparison string so LaTeX whitespace or prefix letters
 * ("A. ", "B) ") do not break equality checks across Practice / Question Bank / Exam Booster.
 */
export function normalizeComparableAnswer(value: string): string {
  return value
    .replace(/^(?:[A-Da-d])[.)]\s+/, '')
    .replace(/\\\(|\\\)/g, '$')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}
