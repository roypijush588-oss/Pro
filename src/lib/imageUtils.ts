const MAX_IMAGE_DIMENSION = 1600;
const MAX_MULTI_IMAGE_DIMENSION = 1280;
const MAX_PASSTHROUGH_DATA_URL_LENGTH = 1_100_000; // ~825 KB binary
const MAX_MULTI_IMAGE_DATA_URL_LENGTH = 580_000; // ensures 5 images stay comfortably within 4 MB request limit
const MAX_MULTI_IMAGE_TOTAL_CHARS = 3_300_000;
export const MAX_UPLOAD_IMAGES = 5;

const SUPPORTED_GEMINI_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

export interface PrepareImageOptions {
  maxDimension?: number;
  maxDataUrlLength?: number;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:')) {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected image file.'));
      }
    };
    reader.onerror = () => {
      reject(new Error('Failed to read the selected image file. Please try another image.'));
    };
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('This image format cannot be processed in your browser. Please use JPG, PNG, or WebP.'));
    img.src = src;
  });
}

export async function prepareImageDataUrl(
  file: File,
  options?: PrepareImageOptions
): Promise<string> {
  if (file.type && !file.type.startsWith('image/')) {
    throw new Error('Please select a valid image file (JPG, PNG, or WebP).');
  }

  const maxDim = options?.maxDimension ?? MAX_IMAGE_DIMENSION;
  const maxLen = options?.maxDataUrlLength ?? MAX_PASSTHROUGH_DATA_URL_LENGTH;
  const rawDataUrl = await readFileAsDataUrl(file);
  const normalizedType = file.type.toLowerCase() === 'image/jpg' ? 'image/jpeg' : file.type.toLowerCase();

  try {
    const img = await loadImageElement(rawDataUrl);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;

    const needsResize = width > maxDim || height > maxDim;
    const needsCompression = rawDataUrl.length > maxLen;
    const needsFormatConversion = !SUPPORTED_GEMINI_IMAGE_TYPES.has(normalizedType);

    if (!needsResize && !needsCompression && !needsFormatConversion) {
      return rawDataUrl;
    }

    const scale = needsResize ? Math.min(maxDim / width, maxDim / height) : 1;
    const targetWidth = Math.max(1, Math.round(width * scale));
    const targetHeight = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return rawDataUrl;
    }

    // Fill white background so transparent PNGs convert cleanly to JPEG
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    let compressed = canvas.toDataURL('image/jpeg', 0.84);
    if (compressed.length > maxLen) {
      compressed = canvas.toDataURL('image/jpeg', 0.72);
    }
    if (compressed.length > maxLen) {
      compressed = canvas.toDataURL('image/jpeg', 0.6);
    }
    return compressed;
  } catch (err) {
    // Allow HEIC/HEIF files that some desktop browsers can't decode into <img> if they are small enough
    if ((normalizedType === 'image/heic' || normalizedType === 'image/heif') && rawDataUrl.length <= 3_500_000) {
      return rawDataUrl;
    }
    throw err instanceof Error ? err : new Error('Failed to process the selected image.');
  }
}

export async function prepareMultipleImageDataUrls(
  files: FileList | File[],
  existingUrls: string[] = [],
  maxCount = MAX_UPLOAD_IMAGES
): Promise<{ urls: string[]; addedNames: string[]; truncated: boolean }> {
  const fileArray = Array.from(files);
  if (fileArray.length === 0) {
    return { urls: existingUrls, addedNames: [], truncated: false };
  }

  const remainingSlots = Math.max(0, maxCount - existingUrls.length);
  if (remainingSlots === 0) {
    throw new Error(`You can upload up to ${maxCount} images at a time.`);
  }

  const truncated = fileArray.length > remainingSlots;
  const toProcess = fileArray.slice(0, remainingSlots);
  const isMulti = existingUrls.length + toProcess.length > 1;
  const prepareOpts: PrepareImageOptions = isMulti
    ? { maxDimension: MAX_MULTI_IMAGE_DIMENSION, maxDataUrlLength: MAX_MULTI_IMAGE_DATA_URL_LENGTH }
    : { maxDimension: MAX_IMAGE_DIMENSION, maxDataUrlLength: MAX_PASSTHROUGH_DATA_URL_LENGTH };

  const preparedUrls: string[] = [];
  const addedNames: string[] = [];
  for (const file of toProcess) {
    const dataUrl = await prepareImageDataUrl(file, prepareOpts);
    preparedUrls.push(dataUrl);
    addedNames.push(file.name);
  }

  const combined = [...existingUrls, ...preparedUrls];
  const totalChars = combined.reduce((sum, url) => sum + url.length, 0);
  if (totalChars > MAX_MULTI_IMAGE_TOTAL_CHARS) {
    throw new Error(
      'Combined image size is too large. Try fewer or smaller photos (up to 5 images).'
    );
  }

  return { urls: combined, addedNames, truncated };
}

/**
 * Compresses and resizes a data:image/* Data URL so it safely fits within
 * the Gemini Live WebSocket payload budget even on mobile connections.
 */
export async function compressImageDataUrlForLive(
  dataUrl: string,
  maxChars = 270_000,
  maxDimension = 960
): Promise<string> {
  const trimmed = dataUrl.trim();
  if (!trimmed.startsWith('data:image/')) {
    return trimmed;
  }

  const normalizedMatch = trimmed.match(/^data:image\/(jpeg|jpg|png|webp);base64,/i);
  if (normalizedMatch && trimmed.length <= maxChars) {
    return trimmed;
  }

  try {
    const img = await loadImageElement(trimmed);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) {
      return trimmed;
    }

    const scale = Math.min(1, maxDimension / Math.max(width, height));
    let targetW = Math.max(1, Math.round(width * scale));
    let targetH = Math.max(1, Math.round(height * scale));

    for (let pass = 0; pass < 3; pass++) {
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return trimmed;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      for (const quality of [0.82, 0.68, 0.54]) {
        const candidate = canvas.toDataURL('image/jpeg', quality);
        if (candidate.length <= maxChars) {
          return candidate;
        }
      }

      targetW = Math.max(320, Math.round(targetW * 0.72));
      targetH = Math.max(320, Math.round(targetH * 0.72));
    }

    const fallbackCanvas = document.createElement('canvas');
    fallbackCanvas.width = targetW;
    fallbackCanvas.height = targetH;
    const fallbackCtx = fallbackCanvas.getContext('2d');
    if (!fallbackCtx) return trimmed;
    fallbackCtx.fillStyle = '#ffffff';
    fallbackCtx.fillRect(0, 0, targetW, targetH);
    fallbackCtx.drawImage(img, 0, 0, targetW, targetH);
    return fallbackCanvas.toDataURL('image/jpeg', 0.5);
  } catch {
    return trimmed;
  }
}

