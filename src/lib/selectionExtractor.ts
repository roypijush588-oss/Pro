import type { QuickDoubtContext } from '../types/liveTutor';

const IGNORED_SELECTOR =
  'button, input, textarea, select, option, a[href], [contenteditable="true"], [data-no-selection], [data-private], [data-no-capture]';

export function isSelectionTargetIgnored(node: Node | null): boolean {
  if (!node) return true;
  const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  if (!el) return true;
  if (el.closest(IGNORED_SELECTOR)) return true;

  // Ignore inside modal dialogs unless explicitly marked as quick-doubt-readable
  const dialog = el.closest('[role="dialog"]');
  if (dialog && !el.closest('[data-quick-doubt-allowed]')) {
    return true;
  }
  return false;
}

/**
 * Extracts text from a DOM Range while preserving TeX math annotations
 * rendered by KaTeX (instead of duplicated/corrupted visual span text).
 */
export function extractRangeTextPreservingMath(range: Range): string {
  const fragment = range.cloneContents();
  const wrapper = document.createElement('div');
  wrapper.appendChild(fragment);

  const katexNodes = wrapper.querySelectorAll('.katex');
  katexNodes.forEach((katexEl) => {
    const texAnnotation = katexEl.querySelector('annotation[encoding="application/x-tex"]');
    const tex = texAnnotation?.textContent?.trim();
    if (tex) {
      const isDisplay = Boolean(katexEl.closest('.katex-display'));
      const replacement = document.createTextNode(isDisplay ? ` $$${tex}$$ ` : ` $${tex}$ `);
      katexEl.replaceWith(replacement);
    }
  });

  // Also handle standalone KaTeX mathml annotations if partial selection landed inside .katex-mathml
  const mathmlNodes = wrapper.querySelectorAll('.katex-mathml');
  mathmlNodes.forEach((mathEl) => {
    const tex = mathEl.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
    if (tex) {
      mathEl.replaceWith(document.createTextNode(` $${tex}$ `));
    }
  });

  return (wrapper.textContent ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function getElementReadableText(el: Element): string {
  const clone = el.cloneNode(true) as Element;
  clone.querySelectorAll('.katex').forEach((katexEl) => {
    const tex = katexEl.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
    if (tex) {
      katexEl.replaceWith(document.createTextNode(` $${tex}$ `));
    }
  });
  return (clone.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function findNearestSectionTitle(startEl: Element | null, container: Element): string {
  if (!startEl) return '';
  let current: Element | null = startEl;
  while (current && current !== container) {
    // Check headings inside the current block first if it's a card
    const headingInside = current.querySelector('h1, h2, h3, h4');
    if (headingInside && headingInside.textContent?.trim()) {
      return headingInside.textContent.trim().slice(0, 120);
    }
    let sibling = current.previousElementSibling;
    while (sibling) {
      if (/^H[1-4]$/.test(sibling.tagName) && sibling.textContent?.trim()) {
        return sibling.textContent.trim().slice(0, 120);
      }
      const nestedHeading = sibling.querySelector('h1, h2, h3, h4');
      if (nestedHeading && nestedHeading.textContent?.trim()) {
        return nestedHeading.textContent.trim().slice(0, 120);
      }
      sibling = sibling.previousElementSibling;
    }
    current = current.parentElement;
  }
  const topHeading = container.querySelector('h1, h2, h3');
  return topHeading?.textContent?.trim().slice(0, 120) ?? '';
}

function inferSubjectFromContext(text: string): string | undefined {
  const combined = text.toLowerCase();
  if (/(newton|force|motion|ohm|circuit|volt|current|refraction|lens|physics|physical science|velocity|acceleration)/.test(combined)) {
    return 'Physical Science / Physics';
  }
  if (/(quadratic|equation|trigonometr|sin|cos|tan|algebra|geometry|theorem|ratio|integral|derivative|triangle)/.test(combined)) {
    return 'Mathematics';
  }
  if (/(cell|mitosis|meiosis|photosynthesis|respiration|dna|enzyme|heart|xylem|phloem|biology|life science)/.test(combined)) {
    return 'Life Science / Biology';
  }
  if (/(revolt|treaty|empire|dynasty|independence|constitution|world war|revolution|history)/.test(combined)) {
    return 'History';
  }
  if (/(monsoon|river|plate|climate|glacier|latitude|erosion|geography|soil)/.test(combined)) {
    return 'Geography';
  }
  if (/([\u0980-\u09FF]{3,})/.test(text)) {
    return 'Bengali / Bilingual';
  }
  return undefined;
}

export function extractSafeImageDataUrl(img: HTMLImageElement | null): string | undefined {
  if (!img || !img.src) return undefined;
  if (img.src.startsWith('data:image/')) {
    return img.src;
  }
  try {
    if (!img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) {
      return undefined;
    }
    const parsed = new URL(img.src, window.location.href);
    if (parsed.origin !== window.location.origin) {
      return undefined;
    }
    const maxDim = 960;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.8);
  } catch {
    return undefined;
  }
}

export function buildQuickDoubtContextFromRange(
  range: Range,
  meta: { pageRoute: string; pageTitle: string }
): QuickDoubtContext | null {
  const rawSelected = extractRangeTextPreservingMath(range);
  const selectedText = rawSelected.slice(0, 2200).trim();

  const commonNode = range.commonAncestorContainer;
  const anchorEl =
    commonNode.nodeType === Node.ELEMENT_NODE
      ? (commonNode as Element)
      : commonNode.parentElement;

  const container =
    anchorEl?.closest('#main-content') ??
    anchorEl?.closest('#root') ??
    document.body;

  const contextBlock =
    anchorEl?.closest('article, section, figure, li, p, blockquote, td, [data-doubt-block]') ??
    anchorEl;

  const nearbyContext = contextBlock
    ? getElementReadableText(contextBlock).slice(0, 750)
    : selectedText;

  const sectionTitle =
    findNearestSectionTitle(anchorEl, container) || meta.pageTitle || 'Study Workspace';

  let relatedImageDataUrl: string | undefined;
  let relatedImageAlt: string | undefined;
  const nearbyCard = anchorEl?.closest('figure, article, section, [data-doubt-block]');
  if (nearbyCard) {
    const img = nearbyCard.querySelector('img');
    if (img) {
      relatedImageDataUrl = extractSafeImageDataUrl(img);
      if (img.alt) {
        relatedImageAlt = img.alt;
      }
    }
  }

  const effectiveSelectedText =
    selectedText.length >= 2
      ? selectedText
      : relatedImageDataUrl
        ? relatedImageAlt || 'Selected diagram / image'
        : '';

  if (effectiveSelectedText.length < 2 && !relatedImageDataUrl) {
    return null;
  }

  return {
    id: `qd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    selectedText: effectiveSelectedText,
    pageTitle: meta.pageTitle,
    pageRoute: meta.pageRoute,
    sectionTitle,
    nearbyContext,
    ...(relatedImageDataUrl ? { relatedImageDataUrl } : {}),
    ...(relatedImageAlt ? { relatedImageAlt } : {}),
    subjectHint: inferSubjectFromContext(`${sectionTitle} ${nearbyContext} ${effectiveSelectedText}`),
    createdAt: Date.now(),
  };
}
