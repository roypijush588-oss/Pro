export const MAX_SPEECH_CHUNK_LENGTH = 700;

function cleanMathForSpeech(mathBody: string): string {
  return mathBody
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '$1 over $2')
    .replace(/\\sqrt\{([^{}]+)\}/g, 'square root of $1')
    .replace(/\\times/g, ' times ')
    .replace(/\\cdot/g, ' times ')
    .replace(/\\div/g, ' divided by ')
    .replace(/\\pm/g, ' plus or minus ')
    .replace(/\\leq/g, ' less than or equal to ')
    .replace(/\\geq/g, ' greater than or equal to ')
    .replace(/\\neq/g, ' not equal to ')
    .replace(/\\approx/g, ' approximately ')
    .replace(/\\rightarrow|\\to/g, ' yields ')
    .replace(/\\pi/g, ' pi ')
    .replace(/\\theta/g, ' theta ')
    .replace(/\\alpha/g, ' alpha ')
    .replace(/\\beta/g, ' beta ')
    .replace(/\\gamma/g, ' gamma ')
    .replace(/\\Delta/g, ' delta ')
    .replace(/\^2\b/g, ' squared')
    .replace(/\^3\b/g, ' cubed')
    .replace(/\^\{([^{}]+)\}/g, ' to the power of $1')
    .replace(/_\{([^{}]+)\}/g, ' $1')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Converts Markdown and basic LaTeX note text into natural, readable prose
 * with clean sentence breaks so AI TTS reads smoothly without literal symbols.
 */
export function prepareTextForSpeech(rawText: string): string {
  if (!rawText || !rawText.trim()) return '';

  let text = rawText
    // Remove fenced code blocks' backtick markers while keeping short inline content
    .replace(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g, '\n$1\n')
    // Replace Markdown images ![alt](url) with alt text
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, (_, alt: string) => (alt ? `${alt}. ` : ''))
    // Replace Markdown links [label](url) with label
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    // Remove bare URLs so the voice does not spell out https://...
    .replace(/https?:\/\/\S+/g, '')
    // Convert block and inline LaTeX math into spoken phrases
    .replace(/\$\$([\s\S]*?)\$\$/g, (_, math: string) => ` ${cleanMathForSpeech(math)}. `)
    .replace(/\$([^$\n]+)\$/g, (_, math: string) => ` ${cleanMathForSpeech(math)} `)
    // Strip Markdown table separator rows like |---|---|
    .replace(/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/gm, '')
    // Turn Markdown table pipes into comma pauses
    .replace(/\|/g, ', ')
    // Strip horizontal rules
    .replace(/^\s*([-*_])\1{2,}\s*$/gm, '\n')
    // Strip heading hashes and ensure a pause after headings
    .replace(/^\s{0,3}#{1,6}\s+(.+)$/gm, (_, heading: string) => {
      const trimmed = heading.trim();
      return /[.!?:;]$/.test(trimmed) ? trimmed : `${trimmed}.`;
    })
    // Strip blockquote markers and bullet markers cleanly
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+•]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, (match) => match)
    // Strip emphasis/code markers
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/_([^_\n]+)_/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/[*#]/g, '');

  // Ensure each non-empty line ends cleanly for natural breathing pauses
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').replace(/^,\s*|\s*,\s*$/g, '').trim())
    .filter(Boolean)
    .map((line) => (/[.!?:;]$/.test(line) ? line : `${line}.`));

  text = lines.join(' ').replace(/\s+/g, ' ').trim();
  return text;
}

/**
 * Splits long text into natural paragraph/sentence chunks under maxChunkLength
 * so every note plays cleanly within the server speech length limit.
 */
export function splitTextIntoSpeechChunks(
  text: string,
  maxChunkLength = MAX_SPEECH_CHUNK_LENGTH
): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  if (normalized.length <= maxChunkLength) return [normalized];

  const sentences = normalized.match(/[^.!?]+(?:[.!?]+|$)/g) ?? [normalized];
  const chunks: string[] = [];
  let current = '';

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;

    if (sentence.length > maxChunkLength) {
      if (current) {
        chunks.push(current.trim());
        current = '';
      }
      // Hard-split exceptionally long single sentences on word boundaries
      const words = sentence.split(' ');
      let slice = '';
      for (const word of words) {
        if (slice && slice.length + word.length + 1 > maxChunkLength) {
          chunks.push(slice.trim());
          slice = word;
        } else {
          slice = slice ? `${slice} ${word}` : word;
        }
      }
      if (slice) current = slice;
      continue;
    }

    if (current && current.length + sentence.length + 1 > maxChunkLength) {
      chunks.push(current.trim());
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }

  if (current.trim()) {
    chunks.push(current.trim());
  }

  return chunks;
}

export function base64WavToObjectUrl(base64Audio: string): string {
  const binary = atob(base64Audio);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
}
