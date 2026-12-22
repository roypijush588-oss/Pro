import html2pdf from 'html2pdf.js';

export interface PdfExportOptions {
  element: HTMLElement | null;
  filename: string;
  margin?: number;
  onError?: (error: unknown) => void;
}

/**
 * Sanitizes a PDF filename while preserving Unicode characters (including Bengali)
 * and stripping characters disallowed by operating systems.
 */
export function sanitizePdfFilename(rawName: string, fallback = 'study_document'): string {
  const withoutExt = rawName.trim().replace(/\.pdf$/i, '');
  const cleaned = withoutExt
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_.\s]+|[_.\s]+$/g, '')
    .slice(0, 80);
  return `${cleaned || fallback}.pdf`;
}

/**
 * Exports a DOM element to PDF using html2pdf.js with:
 * - Safe Unicode filenames
 * - Automatic light-mode snapshot via onclone (no screen flicker in dark mode)
 * - Safe promise error handling instead of silent unhandled rejections
 */
export function exportElementToPdf({
  element,
  filename,
  margin = 0.65,
  onError,
}: PdfExportOptions): void {
  if (!element) return;

  const safeFilename = sanitizePdfFilename(filename);

  void html2pdf()
    .set({
      margin,
      filename: safeFilename,
      image: { type: 'jpeg' as const, quality: 0.98 },
      html2canvas: {
        scale: 2,
        backgroundColor: '#ffffff',
        onclone: (clonedDoc: Document) => {
          clonedDoc.documentElement.classList.remove('dark');
          clonedDoc.body.style.backgroundColor = '#ffffff';
          clonedDoc.body.style.color = '#172033';
        },
      },
      jsPDF: { unit: 'in' as const, format: 'letter', orientation: 'portrait' as const },
    })
    .from(element)
    .save()
    .catch((err: unknown) => {
      console.warn('PDF export failed:', err);
      onError?.(err);
    });
}
