import html2canvas from 'html2canvas';
import type { ScreenSnapshotPayload } from '../types/liveTutor';

const MAX_CAPTURE_WIDTH = 768;
const MAX_CAPTURE_HEIGHT = 768;
const JPEG_QUALITY = 0.62;
const MAX_BASE64_CHARS = 360_000;

export function hashFrameString(input: string): string {
  let hash = 2166136261;
  const step = Math.max(1, Math.floor(input.length / 256));
  for (let i = 0; i < input.length; i += step) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${(hash >>> 0).toString(16)}-${input.length}`;
}

export function shouldExcludeElementFromCapture(el: Element): boolean {
  if (
    el.hasAttribute('data-private') ||
    el.hasAttribute('data-no-capture') ||
    el.closest('[data-private], [data-no-capture]')
  ) {
    return true;
  }
  if (el instanceof HTMLInputElement && el.type.toLowerCase() === 'password') {
    return true;
  }
  if (el.getAttribute('aria-hidden') === 'true' && el.getAttribute('data-keep-capture') !== 'true') {
    return true;
  }
  const tag = el.tagName;
  if (tag === 'NAV' && el.getAttribute('aria-label') === 'Mobile navigation') {
    return true;
  }
  return false;
}

export function extractVisibleScreenTextSummary(
  rootEl?: HTMLElement | null
): { visibleHeading: string; visibleTextSummary: string } {
  if (typeof document === 'undefined') {
    return { visibleHeading: '', visibleTextSummary: '' };
  }

  const target =
    rootEl ??
    (document.getElementById('main-content') as HTMLElement | null) ??
    (document.getElementById('root') as HTMLElement | null) ??
    document.body;

  if (!target) {
    return { visibleHeading: '', visibleTextSummary: '' };
  }

  const headings = Array.from(target.querySelectorAll('h1, h2, h3'))
    .filter((h) => !shouldExcludeElementFromCapture(h))
    .map((h) => h.textContent?.trim() ?? '')
    .filter(Boolean);

  const visibleHeading = headings[0]?.slice(0, 120) ?? '';

  const clone = target.cloneNode(true) as HTMLElement;
  clone
    .querySelectorAll(
      '[data-private], [data-no-capture], input, textarea, select, button, nav, [aria-hidden="true"]'
    )
    .forEach((node) => node.remove());

  clone.querySelectorAll('.katex').forEach((katexEl) => {
    const tex = katexEl.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
    if (tex) {
      katexEl.replaceWith(document.createTextNode(` $${tex}$ `));
    }
  });

  const visibleTextSummary = (clone.textContent ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1400);

  return { visibleHeading, visibleTextSummary };
}

function resizeCanvasToJpeg(
  sourceCanvas: HTMLCanvasElement,
  maxWidth: number,
  maxHeight: number,
  quality: number
): { imageDataUrl: string; base64Jpeg: string; width: number; height: number } {
  const srcW = Math.max(1, sourceCanvas.width);
  const srcH = Math.max(1, sourceCanvas.height);
  const scale = Math.min(1, maxWidth / srcW, maxHeight / srcH);
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = targetW;
  outCanvas.height = targetH;

  const ctx = outCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable for screen compression.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(sourceCanvas, 0, 0, targetW, targetH);

  let q = quality;
  let dataUrl = outCanvas.toDataURL('image/jpeg', q);
  while (dataUrl.length > MAX_BASE64_CHARS && q > 0.35) {
    q = Number((q - 0.1).toFixed(2));
    dataUrl = outCanvas.toDataURL('image/jpeg', q);
  }

  const base64Jpeg = dataUrl.split(',')[1] ?? '';
  return {
    imageDataUrl: dataUrl,
    base64Jpeg,
    width: targetW,
    height: targetH,
  };
}

/**
 * Captures ONLY the visible Pro application study viewport inside #root (#main-content preferred).
 * Never accesses other tabs, browser chrome, or device/OS screen.
 */
export async function captureProAppViewport(options: {
  pageRoute: string;
  pageTitle: string;
}): Promise<ScreenSnapshotPayload | null> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return null;
  }
  if (document.visibilityState === 'hidden') {
    return null;
  }

  const rootContainer = document.getElementById('root');
  if (!rootContainer) {
    return null;
  }

  // Prefer #main-content inside #root so floating tutor drawers don't occlude the study notes.
  const mainContent = document.getElementById('main-content');
  const targetEl =
    mainContent && rootContainer.contains(mainContent) && mainContent.clientHeight > 120
      ? mainContent
      : rootContainer;

  const rect = targetEl.getBoundingClientRect();
  const visibleWidth = Math.min(window.innerWidth, Math.max(1, Math.round(rect.width)));
  const visibleHeight = Math.min(window.innerHeight, Math.max(1, Math.round(rect.height)));
  if (visibleWidth < 60 || visibleHeight < 60) {
    return null;
  }

  const renderScale = Math.min(1, MAX_CAPTURE_WIDTH / visibleWidth);

  const canvas = await html2canvas(targetEl, {
    backgroundColor: document.documentElement.classList.contains('dark') ? '#09101D' : '#F5F7FB',
    scale: renderScale,
    useCORS: true,
    allowTaint: false,
    logging: false,
    width: visibleWidth,
    height: visibleHeight,
    x: targetEl.scrollLeft,
    y: targetEl.scrollTop,
    windowWidth: window.innerWidth,
    windowHeight: window.innerHeight,
    ignoreElements: (element) => shouldExcludeElementFromCapture(element),
    onclone: (clonedDoc) => {
      clonedDoc.querySelectorAll('input[type="password"], [data-private], [data-no-capture]').forEach((el) => {
        el.remove();
      });
    },
  });

  const compressed = resizeCanvasToJpeg(
    canvas,
    MAX_CAPTURE_WIDTH,
    MAX_CAPTURE_HEIGHT,
    JPEG_QUALITY
  );
  if (!compressed.base64Jpeg) {
    return null;
  }

  const { visibleHeading, visibleTextSummary } = extractVisibleScreenTextSummary(targetEl);
  const frameHash = hashFrameString(`${options.pageRoute}|${compressed.base64Jpeg}`);

  return {
    imageDataUrl: compressed.imageDataUrl,
    base64Jpeg: compressed.base64Jpeg,
    width: compressed.width,
    height: compressed.height,
    pageRoute: options.pageRoute,
    pageTitle: options.pageTitle,
    visibleHeading,
    visibleTextSummary,
    capturedAt: Date.now(),
    frameHash,
  };
}
