import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { ThinkingLevel } from '@google/genai';
import {
  HttpError,
  handleCorsAndPreflight,
  isBlockedHost,
  readJsonBody,
  validatePublicHttpUrl,
  type ApiRequest,
  type ApiResponse,
} from '../server/httpUtils.ts';
import {
  createRateLimiter,
  enforceRateLimit,
  type DistributedLimiterBackend,
} from '../server/rateLimiter.ts';
import {
  MAX_TEXT_INPUT_LENGTH,
  handleGeminiRequest,
  resolveSummaryOptions,
  sendGeminiError,
} from '../server/geminiHandler.ts';
import {
  MAX_PDF_HTML_BYTES,
  handlePdfRequest,
  isAllowedPdfRequest,
  sanitizePdfHtml,
  validatePdfHtmlPayload,
} from '../server/pdfHandler.ts';
import {
  QuotaExceededError,
  clearModelCooldownsForTesting,
  generateContentWithFallback,
  isTimeoutErrorMessage,
  parseAudioDataUrl,
  parseDataUrl,
  parsePdfDataUrl,
  reconcileRoadmapSequence,
} from '../server/gemini.ts';
import {
  clearImageCacheForTesting,
  isEducationalImageCandidate,
  isSafeWikimediaImageUrl,
  isSafeWikimediaSourceUrl,
  retrieveEducationalImages,
  sanitizeImageQuery,
  stripHtmlToText,
} from '../server/ai/imageRetrieval.ts';
import { buildFeaturePromptPrefix, classifyStudyRequest } from '../server/ai/requestClassifier.ts';
import { prepareTextForSpeech, splitTextIntoSpeechChunks } from '../src/lib/speechText.ts';

function createMockReq(options: {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  rawChunks?: string[];
  remoteAddress?: string;
}): ApiRequest {
  const emitter = new EventEmitter() as ApiRequest;
  emitter.method = options.method ?? 'POST';
  emitter.headers = Object.fromEntries(
    Object.entries(options.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])
  );
  emitter.socket = { remoteAddress: options.remoteAddress ?? '203.0.113.10' } as ApiRequest['socket'];
  if (options.body !== undefined) {
    emitter.body = options.body;
  }

  if (options.rawChunks) {
    queueMicrotask(() => {
      for (const chunk of options.rawChunks!) {
        emitter.emit('data', Buffer.from(chunk, 'utf8'));
      }
      emitter.emit('end');
    });
  }
  return emitter;
}

function createMockRes() {
  const headers = new Map<string, string>();
  let endedBody: Buffer | string | undefined;

  const res = {
    statusCode: 200,
    setHeader(name: string, value: string | number | readonly string[]) {
      headers.set(name.toLowerCase(), Array.isArray(value) ? value.join(', ') : String(value));
      return res;
    },
    getHeader(name: string) {
      return headers.get(name.toLowerCase());
    },
    end(chunk?: Buffer | string) {
      endedBody = chunk;
      return res;
    },
  } as unknown as ApiResponse & {
    getHeader(name: string): string | undefined;
  };

  return {
    res,
    headers,
    getBodyText: () =>
      Buffer.isBuffer(endedBody) ? endedBody.toString('utf8') : String(endedBody ?? ''),
    getBodyJson: <T = Record<string, unknown>>() => {
      const text = Buffer.isBuffer(endedBody) ? endedBody.toString('utf8') : String(endedBody ?? '{}');
      return JSON.parse(text) as T;
    },
    getBodyBuffer: () => (Buffer.isBuffer(endedBody) ? endedBody : Buffer.from(String(endedBody ?? ''))),
  };
}

function createMemoryUpstashBackend(burstLimit: number, sustainedLimit = 100): DistributedLimiterBackend {
  const counts = new Map<string, number>();
  return {
    async limit(key, tier, windowKind) {
      const limit = windowKind === 'burst' ? burstLimit : sustainedLimit;
      const bucketKey = `${tier}:${windowKind}:${key}`;
      const next = (counts.get(bucketKey) ?? 0) + 1;
      counts.set(bucketKey, next);
      return {
        success: next <= limit,
        limit,
        remaining: Math.max(0, limit - next),
        reset: Date.now() + 60_000,
      };
    },
  };
}

// --- 1. Distributed Rate Limiting Tests ---

test('rate limiter: allows within Upstash limit and blocks with 429 + Retry-After when exceeded', async () => {
  const limiter = createRateLimiter({
    env: {
      NODE_ENV: 'production',
      UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
      UPSTASH_REDIS_REST_TOKEN: 'test-token',
    },
    distributedBackend: createMemoryUpstashBackend(2, 10),
  });

  for (let i = 0; i < 2; i++) {
    const req = createMockReq({ headers: { 'x-real-ip': '198.51.100.25' } });
    const mock = createMockRes();
    const ok = await enforceRateLimit(req, mock.res, 'gemini', 'json', limiter);
    assert.equal(ok, true);
    assert.equal(mock.headers.get('x-ratelimit-limit'), '2');
  }

  const blockedReq = createMockReq({ headers: { 'x-real-ip': '198.51.100.25' } });
  const blockedMock = createMockRes();
  const allowed = await enforceRateLimit(blockedReq, blockedMock.res, 'gemini', 'json', limiter);
  assert.equal(allowed, false);
  assert.equal(blockedMock.res.statusCode, 429);
  assert.ok(blockedMock.headers.get('retry-after'));
  assert.match(blockedMock.getBodyJson<{ error: string }>().error, /Too many requests/i);
});

test('rate limiter: fails closed with 503 if Upstash Redis backend throws or is unreachable', async () => {
  const failingBackend: DistributedLimiterBackend = {
    async limit() {
      throw new Error('ECONNREFUSED redis');
    },
  };

  const limiter = createRateLimiter({
    env: {
      NODE_ENV: 'production',
      UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
      UPSTASH_REDIS_REST_TOKEN: 'test-token',
    },
    distributedBackend: failingBackend,
  });

  const req = createMockReq({ headers: { 'x-real-ip': '198.51.100.99' } });
  const mock = createMockRes();
  const allowed = await enforceRateLimit(req, mock.res, 'gemini', 'json', limiter);
  assert.equal(allowed, false);
  assert.equal(mock.res.statusCode, 503);
  assert.match(mock.getBodyJson<{ error: string }>().error, /unavailable/i);
});

test('rate limiter: fails closed with 503 in production when Upstash env vars are missing', async () => {
  const limiter = createRateLimiter({
    env: {
      NODE_ENV: 'production',
      VERCEL: '1',
    },
  });

  const req = createMockReq({ headers: { 'x-real-ip': '198.51.100.55' } });
  const mock = createMockRes();
  const allowed = await enforceRateLimit(req, mock.res, 'pdf', 'text', limiter);
  assert.equal(allowed, false);
  assert.equal(mock.res.statusCode, 503);
  assert.match(mock.getBodyText(), /not configured/i);
});

test('rate limiter: local development without Upstash still enforces per-IP limits (never unrestricted)', async () => {
  const limiter = createRateLimiter({
    env: { NODE_ENV: 'development' },
  });

  for (let i = 0; i < 6; i++) {
    const req = createMockReq({ headers: { 'x-real-ip': '198.51.100.77' } });
    const mock = createMockRes();
    const ok = await enforceRateLimit(req, mock.res, 'pdf', 'text', limiter);
    assert.equal(ok, true);
  }

  const seventhReq = createMockReq({ headers: { 'x-real-ip': '198.51.100.77' } });
  const seventhMock = createMockRes();
  const allowed = await enforceRateLimit(seventhReq, seventhMock.res, 'pdf', 'text', limiter);
  assert.equal(allowed, false);
  assert.equal(seventhMock.res.statusCode, 429);
});

// --- 2. Oversized Request & Payload Limit Tests ---

test('request size: rejects oversized Content-Length and streamed bodies with 413', async () => {
  const headerReq = createMockReq({
    headers: { 'content-length': String(300 * 1024) },
    body: { text: 'ok' },
  });
  await assert.rejects(
    () => readJsonBody(headerReq, 256 * 1024),
    (err: unknown) => err instanceof HttpError && err.statusCode === 413
  );

  const streamReq = createMockReq({
    rawChunks: ['{"text":"', 'a'.repeat(1024), '"}'],
  });
  await assert.rejects(
    () => readJsonBody(streamReq, 512),
    (err: unknown) => err instanceof HttpError && err.statusCode === 413
  );
});

test('request size: handleGeminiRequest enforces 256KB body limit on text-only endpoints and 50k text limit', async () => {
  const limiter = createRateLimiter({
    env: {
      NODE_ENV: 'production',
      UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
      UPSTASH_REDIS_REST_TOKEN: 'test-token',
    },
    distributedBackend: createMemoryUpstashBackend(10),
  });

  const oversizedReq = createMockReq({
    body: { text: 'x'.repeat(270 * 1024) },
  });
  const oversizedMock = createMockRes();
  await handleGeminiRequest(oversizedReq, oversizedMock.res, 'flashcards', {
    rateLimiter: limiter,
    dispatcher: async () => [],
  });
  assert.equal(oversizedMock.res.statusCode, 413);

  const tooLongTextReq = createMockReq({
    body: { text: 'y'.repeat(MAX_TEXT_INPUT_LENGTH + 1) },
  });
  const tooLongMock = createMockRes();
  await handleGeminiRequest(tooLongTextReq, tooLongMock.res, 'flashcards', {
    rateLimiter: limiter,
  });
  assert.equal(tooLongMock.res.statusCode, 413);
});

// --- 3. Input Validation, SSRF & Prototype Pollution Tests ---

test('input validation: rejects unsupported endpoints, bad JSON, prototype pollution keys, and invalid image MIMEs', async () => {
  const limiter = createRateLimiter({
    env: {
      NODE_ENV: 'production',
      UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
      UPSTASH_REDIS_REST_TOKEN: 'test-token',
    },
    distributedBackend: createMemoryUpstashBackend(20),
  });

  // Unsupported endpoint does not echo raw path
  const badEpReq = createMockReq({ body: { text: 'hello' } });
  const badEpMock = createMockRes();
  await handleGeminiRequest(badEpReq, badEpMock.res, '<script>alert(1)</script>', {
    rateLimiter: limiter,
  });
  assert.equal(badEpMock.res.statusCode, 404);
  assert.equal(badEpMock.getBodyJson<{ error: string }>().error.includes('<script>'), false);

  // Invalid summary options
  const badOptReq = createMockReq({
    body: {
      text: 'Photosynthesis converts light energy into chemical energy.',
      options: { length: '999%', format: 'Paragraph', mode: 'Study notes', language: 'English' },
    },
  });
  const badOptMock = createMockRes();
  await handleGeminiRequest(badOptReq, badOptMock.res, 'summary', {
    rateLimiter: limiter,
  });
  assert.equal(badOptMock.res.statusCode, 400);

  // Disallowed SVG image data URL
  assert.throws(
    () => parseDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='),
    /Unsupported image format/
  );

  // Prototype pollution stripping
  const protoReq = createMockReq({
    body: JSON.stringify({ __proto__: { polluted: true }, text: 'clean' }),
  });
  const parsed = await readJsonBody<{ text: string }>(protoReq);
  assert.equal(parsed.text, 'clean');
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, '__proto__'), false);
  assert.equal(({} as { polluted?: boolean }).polluted, undefined);
});

test('SSRF protection: blocks loopback, cloud metadata, private IPv4/IPv6, IPv4-mapped IPv6, credentials, and non-HTTP schemes', () => {
  const blockedUrls = [
    'http://localhost/admin',
    'http://127.0.0.1/secret',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.5/internal',
    'http://172.16.0.1/internal',
    'http://192.168.1.1/router',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[::ffff:169.254.169.254]/',
    'http://2130706433/',
    'https://user:pass@example.com/article',
    'https://example.com:8080/article',
    'file:///etc/passwd',
    'javascript:alert(1)',
  ];

  for (const url of blockedUrls) {
    assert.throws(
      () => validatePublicHttpUrl(url),
      (err: unknown) => err instanceof HttpError && err.statusCode === 400,
      `Expected URL to be blocked: ${url}`
    );
  }

  assert.equal(isBlockedHost('[::ffff:7f00:1]'), true);
  assert.equal(validatePublicHttpUrl('https://en.wikipedia.org/wiki/Photosynthesis'), 'https://en.wikipedia.org/wiki/Photosynthesis');
});

// --- 4. PDF Endpoint Security Tests ---

test('PDF security: enforces HTML size limit, strips dangerous HTML, disables JS, and blocks unnecessary network requests', async () => {
  // 1) Size limit check
  assert.throws(
    () => validatePdfHtmlPayload('a'.repeat(MAX_PDF_HTML_BYTES + 1)),
    (err: unknown) => err instanceof HttpError && err.statusCode === 413
  );

  // 2) HTML sanitization
  const dirtyHtml =
    '<h1>Notes</h1><script>fetch("https://evil.example")</script><iframe src="https://evil.example"></iframe><img src="x" onerror="alert(1)"><a href="javascript:alert(1)">link</a>';
  const cleaned = sanitizePdfHtml(dirtyHtml);
  assert.equal(/<script/i.test(cleaned), false);
  assert.equal(/<iframe/i.test(cleaned), false);
  assert.equal(/onerror=/i.test(cleaned), false);
  assert.equal(/javascript:/i.test(cleaned), false);

  // 3) Network request interception allow/block rules
  assert.equal(isAllowedPdfRequest('about:blank', 'document'), true);
  assert.equal(isAllowedPdfRequest('data:image/png;base64,iVBORw0KGgo=', 'image'), true);
  assert.equal(isAllowedPdfRequest('https://fonts.googleapis.com/css2?family=Noto+Sans', 'stylesheet'), true);
  assert.equal(isAllowedPdfRequest('https://fonts.gstatic.com/s/font.woff2', 'font'), true);
  assert.equal(isAllowedPdfRequest('https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.css', 'stylesheet'), true);

  assert.equal(isAllowedPdfRequest('data:image/svg+xml;base64,PHN2Zz4=', 'image'), false);
  assert.equal(isAllowedPdfRequest('data:text/html,<script>alert(1)</script>', 'document'), false);
  assert.equal(isAllowedPdfRequest('https://evil.example/exfil.png', 'image'), false);
  assert.equal(isAllowedPdfRequest('https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-mml-chtml.js', 'script'), false);
  assert.equal(isAllowedPdfRequest('http://169.254.169.254/latest/meta-data/', 'xhr'), false);
  assert.equal(isAllowedPdfRequest('file:///etc/passwd', 'document'), false);

  // 4) Verify JavaScript is explicitly disabled in server/pdfHandler.ts
  const pdfHandlerSource = fs.readFileSync(path.resolve('server/pdfHandler.ts'), 'utf8');
  assert.match(pdfHandlerSource, /setJavaScriptEnabled\(\s*false\s*\)/);

  // 5) Full handlePdfRequest rejects oversized HTML with 413 and serves valid PDF with security headers
  const limiter = createRateLimiter({
    env: {
      NODE_ENV: 'production',
      UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
      UPSTASH_REDIS_REST_TOKEN: 'test-token',
    },
    distributedBackend: createMemoryUpstashBackend(5),
  });

  const oversizedPdfReq = createMockReq({
    body: { html: '<p>' + 'z'.repeat(MAX_PDF_HTML_BYTES) + '</p>' },
  });
  const oversizedPdfMock = createMockRes();
  await handlePdfRequest(oversizedPdfReq, oversizedPdfMock.res, {
    rateLimiter: limiter,
    pdfRenderer: async () => Buffer.from('%PDF-1.4 mock'),
  });
  assert.equal(oversizedPdfMock.res.statusCode, 413);

  const validPdfReq = createMockReq({
    body: { html: '<h1>Valid Study Notes</h1><p>Summary content</p>' },
  });
  const validPdfMock = createMockRes();
  await handlePdfRequest(validPdfReq, validPdfMock.res, {
    rateLimiter: limiter,
    pdfRenderer: async (safeHtml) => {
      assert.match(safeHtml, /Valid Study Notes/);
      return Buffer.from('%PDF-1.4 valid');
    },
  });
  assert.equal(validPdfMock.res.statusCode, 200);
  assert.equal(validPdfMock.headers.get('content-type'), 'application/pdf');
  assert.equal(validPdfMock.headers.get('x-content-type-options'), 'nosniff');
});

// --- 5. API Error Handling & CORS Restriction Tests ---

test('API error handling: masks raw internal errors and secret config details from public clients', () => {
  const internalMock = createMockRes();
  sendGeminiError(internalMock.res, new Error('ECONNRESET internal-host.corp:8443 stack detail'));
  assert.equal(internalMock.res.statusCode, 500);
  assert.equal(internalMock.getBodyJson<{ error: string }>().error.includes('internal-host.corp'), false);

  const missingKeyMock = createMockRes();
  sendGeminiError(missingKeyMock.res, new Error('GEMINI_API_KEY is not configured on the server.'));
  assert.equal(missingKeyMock.res.statusCode, 503);
  assert.equal(missingKeyMock.getBodyJson<{ error: string }>().error.includes('GEMINI_API_KEY'), false);

  const quotaMock = createMockRes();
  sendGeminiError(quotaMock.res, new QuotaExceededError('AI service rate limit reached (429). Please retry in ~30s.', 30));
  assert.equal(quotaMock.res.statusCode, 429);
  assert.equal(quotaMock.headers.get('retry-after'), '30');

  const deadlinePayload =
    '{"error":{"code":504,"message":"Deadline expired before operation could complete.","status":"DEADLINE_EXCEEDED"}}';
  assert.equal(isTimeoutErrorMessage(deadlinePayload), true);

  const deadlineMock = createMockRes();
  sendGeminiError(deadlineMock.res, new Error(deadlinePayload));
  assert.equal(deadlineMock.res.statusCode, 504);
  const deadlineBody = deadlineMock.getBodyJson<{ error: string }>();
  assert.match(deadlineBody.error, /timed out/i);
  assert.equal(deadlineBody.error.includes('DEADLINE_EXCEEDED'), false);

  const highDemandMock = createMockRes();
  sendGeminiError(
    highDemandMock.res,
    new Error(
      '{"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.","status":"UNAVAILABLE"}}'
    )
  );
  assert.equal(highDemandMock.res.statusCode, 503);
  assert.equal(highDemandMock.headers.get('retry-after'), '5');
  assert.match(highDemandMock.getBodyJson<{ error: string }>().error, /high demand/i);

  const structuredErrMock = createMockRes();
  sendGeminiError(
    structuredErrMock.res,
    new Error('Could not generate a valid structured response. Please try simplifying or shortening your request.')
  );
  assert.equal(structuredErrMock.res.statusCode, 422);
});

test('CORS protection: rejects disallowed cross-origin requests with 403 and allows same-origin', () => {
  const evilReq = createMockReq({
    method: 'POST',
    headers: {
      host: 'pro.example.com',
      origin: 'https://attacker.example',
    },
  });
  const evilMock = createMockRes();
  const blocked = handleCorsAndPreflight(evilReq, evilMock.res, 'json');
  assert.equal(blocked, true);
  assert.equal(evilMock.res.statusCode, 403);
  assert.equal(evilMock.headers.get('access-control-allow-origin'), undefined);

  const sameOriginReq = createMockReq({
    method: 'POST',
    headers: {
      host: 'pro.example.com',
      origin: 'https://pro.example.com',
    },
  });
  const sameOriginMock = createMockRes();
  const handled = handleCorsAndPreflight(sameOriginReq, sameOriginMock.res, 'json');
  assert.equal(handled, false);
  assert.equal(sameOriginMock.headers.get('access-control-allow-origin'), 'https://pro.example.com');
});

// --- 6. Human-Like Speech Endpoint & Text Formatting Tests ---

test('speech endpoint: validates format and voiceName options and supports WAV requests', async () => {
  const limiter = createRateLimiter({
    env: {
      NODE_ENV: 'production',
      UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
      UPSTASH_REDIS_REST_TOKEN: 'test-token',
    },
    distributedBackend: createMemoryUpstashBackend(10),
  });

  const badFormatReq = createMockReq({
    body: { text: 'Hello study notes', format: 'mp3' },
  });
  const badFormatMock = createMockRes();
  await handleGeminiRequest(badFormatReq, badFormatMock.res, 'speech', { rateLimiter: limiter });
  assert.equal(badFormatMock.res.statusCode, 400);

  const badVoiceReq = createMockReq({
    body: { text: 'Hello study notes', format: 'wav', voiceName: 'RobotVoice' },
  });
  const badVoiceMock = createMockRes();
  await handleGeminiRequest(badVoiceReq, badVoiceMock.res, 'speech', { rateLimiter: limiter });
  assert.equal(badVoiceMock.res.statusCode, 400);

  const validSpeechReq = createMockReq({
    body: { text: 'Photosynthesis produces glucose.', format: 'wav', voiceName: 'Kore' },
  });
  const validSpeechMock = createMockRes();
  await handleGeminiRequest(validSpeechReq, validSpeechMock.res, 'speech', {
    rateLimiter: limiter,
    dispatcher: async (endpoint, body) => {
      assert.equal(endpoint, 'speech');
      assert.equal(body.format, 'wav');
      assert.equal(body.voiceName, 'Kore');
      return 'UklGRg==';
    },
  });
  assert.equal(validSpeechMock.res.statusCode, 200);
  assert.equal(validSpeechMock.getBodyJson<{ result: string }>().result, 'UklGRg==');
});

test('speech text preparation: strips markdown/latex symbols naturally and chunks long notes', () => {
  const raw = '## Cell Division\n- **Mitosis**: produces $2$ identical cells with $\\frac{1}{2}$ cycle pause.\n- See [notes](https://example.com)';
  const prepared = prepareTextForSpeech(raw);
  assert.equal(prepared.includes('**'), false);
  assert.equal(prepared.includes('##'), false);
  assert.equal(prepared.includes('https://'), false);
  assert.match(prepared, /Cell Division\./);
  assert.match(prepared, /1 over 2/);
  assert.match(prepared, /See notes\./);

  const longProse = Array.from({ length: 80 }, () => 'Cells divide by mitosis during growth and repair.').join(' ');
  const chunks = splitTextIntoSpeechChunks(longProse, 500);
  assert.ok(chunks.length > 1);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 500);
  }
});

// --- 7. Study Chat & Audio Transcription Validation Tests ---

test('study-chat endpoint: validates turns, attachments, and binary limits', async () => {
  const limiter = createRateLimiter({
    env: {
      NODE_ENV: 'production',
      UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
      UPSTASH_REDIS_REST_TOKEN: 'test-token',
    },
    distributedBackend: createMemoryUpstashBackend(20),
  });

  const emptyReq = createMockReq({ body: { messages: [] } });
  const emptyMock = createMockRes();
  await handleGeminiRequest(emptyReq, emptyMock.res, 'study-chat', { rateLimiter: limiter });
  assert.equal(emptyMock.res.statusCode, 400);

  const badKindReq = createMockReq({
    body: {
      messages: [
        { role: 'user', text: 'Check this', attachments: [{ kind: 'exe', name: 'evil.exe' }] },
      ],
    },
  });
  const badKindMock = createMockRes();
  await handleGeminiRequest(badKindReq, badKindMock.res, 'study-chat', { rateLimiter: limiter });
  assert.equal(badKindMock.res.statusCode, 400);

  const tooManyBinaryReq = createMockReq({
    body: {
      messages: [
        {
          role: 'user',
          text: 'Check pages',
          attachments: [
            { kind: 'image', dataUrl: 'data:image/png;base64,AAAA' },
            { kind: 'image', dataUrl: 'data:image/png;base64,AAAA' },
            { kind: 'image', dataUrl: 'data:image/png;base64,AAAA' },
          ],
        },
        {
          role: 'user',
          text: 'More pages',
          attachments: [
            { kind: 'image', dataUrl: 'data:image/png;base64,AAAA' },
            { kind: 'image', dataUrl: 'data:image/png;base64,AAAA' },
          ],
        },
      ],
    },
  });
  const tooManyBinaryMock = createMockRes();
  await handleGeminiRequest(tooManyBinaryReq, tooManyBinaryMock.res, 'study-chat', {
    rateLimiter: limiter,
  });
  assert.equal(tooManyBinaryMock.res.statusCode, 413);

  const badRoadmapReq = createMockReq({
    body: {
      messages: [{ role: 'user', text: 'Teach me this' }],
      roadmap: {
        topic: 'Algebra',
        steps: [{ title: 'Basics', status: 'invalid-status' }],
        currentStepIndex: 0,
      },
    },
  });
  const badRoadmapMock = createMockRes();
  await handleGeminiRequest(badRoadmapReq, badRoadmapMock.res, 'study-chat', {
    rateLimiter: limiter,
  });
  assert.equal(badRoadmapMock.res.statusCode, 400);

  const badToolReq = createMockReq({
    body: {
      messages: [{ role: 'user', text: 'Quadratic Equations' }],
      selectedTool: 'unknown-plugin',
    },
  });
  const badToolMock = createMockRes();
  await handleGeminiRequest(badToolReq, badToolMock.res, 'study-chat', {
    rateLimiter: limiter,
  });
  assert.equal(badToolMock.res.statusCode, 400);

  const validChatReq = createMockReq({
    body: {
      messages: [
        {
          role: 'user',
          text: 'Teach me this',
          attachments: [
            { kind: 'image', name: 'diagram.png', dataUrl: 'data:image/png;base64,AAAA' },
            { kind: 'text', name: 'notes.txt', textContent: 'Force equals mass times acceleration.' },
          ],
        },
      ],
      selectedTool: 'roadmap',
      roadmap: {
        topic: 'Newton Laws',
        steps: [
          { id: 'step-1', title: 'Inertia', status: 'completed' },
          { id: 'step-2', title: 'F = ma', status: 'in_progress' },
        ],
        currentStepIndex: 1,
      },
    },
  });
  const validChatMock = createMockRes();
  await handleGeminiRequest(validChatReq, validChatMock.res, 'study-chat', {
    rateLimiter: limiter,
    dispatcher: async (endpoint, body) => {
      assert.equal(endpoint, 'study-chat');
      assert.ok(Array.isArray(body.messages));
      assert.ok(body.roadmap && typeof body.roadmap === 'object');
      assert.equal(body.selectedTool, 'roadmap');
      return {
        reply: 'Newton second law states F = ma.',
        roadmap: {
          topic: 'Newton Laws',
          steps: [
            { id: 'step-1', title: 'Inertia', status: 'completed' },
            { id: 'step-2', title: 'F = ma', status: 'in_progress' },
          ],
          currentStepIndex: 1,
        },
      };
    },
  });
  assert.equal(validChatMock.res.statusCode, 200);
  const chatRes = validChatMock.getBodyJson<{
    result: { reply: string; roadmap: { topic: string; steps: Array<{ status: string }> } };
  }>();
  assert.equal(chatRes.result.reply, 'Newton second law states F = ma.');
  assert.equal(chatRes.result.roadmap.topic, 'Newton Laws');
  assert.equal(chatRes.result.roadmap.steps[0].status, 'completed');
});

test('transcribe-audio & attachment parsers: validate MIME formats and data URLs', async () => {
  const parsedWebm = parseAudioDataUrl('data:audio/webm;codecs=opus;base64,AAAA');
  assert.equal(parsedWebm.mimeType, 'audio/webm');
  assert.equal(parsedWebm.data, 'AAAA');

  assert.throws(() => parseAudioDataUrl('data:audio/flac;base64,AAAA'), /Unsupported audio format/);
  assert.throws(() => parsePdfDataUrl('data:text/html;base64,AAAA'), /Unsupported file format/);

  const parsedPdf = parsePdfDataUrl('data:application/pdf;base64,JVBERi0xLjQK');
  assert.equal(parsedPdf.mimeType, 'application/pdf');

  const limiter = createRateLimiter({
    env: {
      NODE_ENV: 'production',
      UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
      UPSTASH_REDIS_REST_TOKEN: 'test-token',
    },
    distributedBackend: createMemoryUpstashBackend(10),
  });

  const missingAudioReq = createMockReq({ body: {} });
  const missingAudioMock = createMockRes();
  await handleGeminiRequest(missingAudioReq, missingAudioMock.res, 'transcribe-audio', {
    rateLimiter: limiter,
  });
  assert.equal(missingAudioMock.res.statusCode, 400);
});

test('roadmap sequence enforcement: prevents skipping or altering milestones and advances strictly +1 per turn', () => {
  const initial = {
    topic: 'Derivatives',
    currentStepIndex: 0,
    steps: [
      { id: 'step-1', title: 'Limits Intuition', status: 'in_progress' as const },
      { id: 'step-2', title: 'Power Rule', status: 'pending' as const },
      { id: 'step-3', title: 'Chain Rule', status: 'pending' as const },
    ],
  };

  // Holding on Milestone 1 preserves original titles and keeps index 0 in_progress
  const stayed = reconcileRoadmapSequence(initial, [
    { title: 'Renamed Step', status: 'in_progress' },
    { title: 'Power Rule', status: 'pending' },
    { title: 'Chain Rule', status: 'pending' },
  ]);
  assert.equal(stayed.currentStepIndex, 0);
  assert.equal(stayed.steps[0].title, 'Limits Intuition');
  assert.equal(stayed.steps[0].status, 'in_progress');
  assert.equal(stayed.steps[1].status, 'pending');

  // Even if LLM attempts to jump from Milestone 1 straight to Milestone 3, sequence advances strictly by +1 to Milestone 2
  const clampedAdvance = reconcileRoadmapSequence(initial, [
    { title: 'Limits Intuition', status: 'completed' },
    { title: 'Power Rule', status: 'completed' },
    { title: 'Chain Rule', status: 'in_progress' },
  ]);
  assert.equal(clampedAdvance.currentStepIndex, 1);
  assert.equal(clampedAdvance.steps[0].status, 'completed');
  assert.equal(clampedAdvance.steps[1].status, 'in_progress');
  assert.equal(clampedAdvance.steps[2].status, 'pending');

  // Completing final milestone marks all steps completed
  const atFinal = {
    ...clampedAdvance,
    currentStepIndex: 2,
    steps: [
      { id: 'step-1', title: 'Limits Intuition', status: 'completed' as const },
      { id: 'step-2', title: 'Power Rule', status: 'completed' as const },
      { id: 'step-3', title: 'Chain Rule', status: 'in_progress' as const },
    ],
  };
  const finished = reconcileRoadmapSequence(atFinal, [
    { title: 'Limits Intuition', status: 'completed' },
    { title: 'Power Rule', status: 'completed' },
    { title: 'Chain Rule', status: 'completed' },
  ]);
  assert.equal(finished.steps.every((s) => s.status === 'completed'), true);
});

test('model failover: 504 DEADLINE_EXCEEDED on primary falls back to lite model and applies cooldown', async () => {
  clearModelCooldownsForTesting();
  const calledModels: string[] = [];

  try {
    const fakeAi = {
      models: {
        async generateContent(req: { model: string; config?: { thinkingConfig?: { thinkingLevel?: string } } }) {
          calledModels.push(req.model);
          if (req.model === 'gemini-4-hydrogen') {
            assert.equal(req.config?.thinkingConfig?.thinkingLevel, ThinkingLevel.LOW);
            throw new Error(
              '{"error":{"code":504,"message":"Deadline expired before operation could complete.","status":"DEADLINE_EXCEEDED"}}'
            );
          }
          return { text: 'Fallback answer succeeded' } as never;
        },
      },
    } as never;

    const firstRes = await generateContentWithFallback({
      contents: 'Explain Newton first law',
      aiClient: fakeAi,
    });
    assert.equal(firstRes.text, 'Fallback answer succeeded');
    assert.deepEqual(calledModels, ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);

    // Subsequent request during cooldown goes straight to the fast fallback model
    const secondRes = await generateContentWithFallback({
      contents: 'Explain Newton second law',
      aiClient: fakeAi,
    });
    assert.equal(secondRes.text, 'Fallback answer succeeded');
    assert.deepEqual(calledModels, [
      'gemini-4-hydrogen',
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash-lite',
    ]);
  } finally {
    clearModelCooldownsForTesting();
  }
});

test('model failover: 429 quota on primary falls back to gemini-3.5-flash-lite cleanly', async () => {
  clearModelCooldownsForTesting();
  const calledModels: string[] = [];

  try {
    const fakeAi = {
      models: {
        async generateContent(req: { model: string }) {
          calledModels.push(req.model);
          if (req.model === 'gemini-4-hydrogen') {
            throw new Error(
              '{"error":{"code":429,"message":"You exceeded your current quota (GenerateRequestsPerDay). Please retry in 15h 18m 0s.","status":"RESOURCE_EXHAUSTED"}}'
            );
          }
          return { text: 'Lite fallback succeeded' } as never;
        },
      },
    } as never;

    const res = await generateContentWithFallback({
      contents: 'Generate physics questions',
      aiClient: fakeAi,
    });
    assert.equal(res.text, 'Lite fallback succeeded');
    assert.deepEqual(calledModels, ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
  } finally {
    clearModelCooldownsForTesting();
  }
});

test('model failover: retries transient 503 UNAVAILABLE spikes across fallback attempts', async () => {
  clearModelCooldownsForTesting();
  const calledModels: string[] = [];

  try {
    let liteCalls = 0;
    const fakeAi = {
      models: {
        async generateContent(req: { model: string }) {
          calledModels.push(req.model);
          if (req.model === 'gemini-4-hydrogen') {
            throw new Error(
              '{"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}'
            );
          }
          liteCalls += 1;
          if (liteCalls === 1) {
            throw new Error(
              '{"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}'
            );
          }
          return { text: 'Recovered on lite retry' } as never;
        },
      },
    } as never;

    const res = await generateContentWithFallback({
      contents: 'Build a 5-question quiz',
      aiClient: fakeAi,
      budgetMs: 30_000,
    });
    assert.equal(res.text, 'Recovered on lite retry');
    assert.deepEqual(calledModels, [
      'gemini-4-hydrogen',
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash-lite',
    ]);
  } finally {
    clearModelCooldownsForTesting();
  }
});

test('image retrieval security: validates Wikimedia URLs, strips HTML attribution, filters junk candidates, and merges results safely', async () => {
  assert.equal(
    sanitizeImageQuery('  Mitochondria\u0000 <diagram> [labeled]  '),
    'Mitochondria diagram labeled'
  );
  assert.equal(
    stripHtmlToText('<a href="https://commons.wikimedia.org/wiki/User:Test">Mariana Ruiz Villarreal</a> (LadyofHats)'),
    'Mariana Ruiz Villarreal (LadyofHats)'
  );

  // Strict URL allowlist blocks HTTP, external hosts, SVG data URIs, and javascript: schemes
  assert.equal(
    isSafeWikimediaImageUrl('https://upload.wikimedia.org/wikipedia/commons/thumb/1/12/Mitochondrion_mini.svg/960px-Mitochondrion_mini.svg.png'),
    true
  );
  assert.equal(
    isSafeWikimediaImageUrl('https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d9/Photosynthesis_en.svg/960px-Photosynthesis_en.svg.png'),
    true
  );
  assert.equal(isSafeWikimediaImageUrl('http://upload.wikimedia.org/wikipedia/commons/a.png'), false);
  assert.equal(isSafeWikimediaImageUrl('https://evil.example/mitochondria.png'), false);
  assert.equal(isSafeWikimediaImageUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isSafeWikimediaImageUrl('javascript:alert(1)'), false);

  assert.equal(isSafeWikimediaSourceUrl('https://commons.wikimedia.org/wiki/File:Mitochondrion.svg'), true);
  assert.equal(isSafeWikimediaSourceUrl('https://en.wikipedia.org/wiki/Mitochondrion'), true);
  assert.equal(isSafeWikimediaSourceUrl('https://evil.example/wiki/Mitochondrion'), false);

  // Candidate filtering rejects non-image media, icons/flags, and tiny images
  assert.equal(isEducationalImageCandidate('File:Mitochondrion_structure.svg', 'image/svg+xml', 800, 520), true);
  assert.equal(isEducationalImageCandidate('File:Textbook.pdf', 'application/pdf', 800, 600), false);
  assert.equal(isEducationalImageCandidate('File:Commons-logo.svg', 'image/svg+xml', 400, 400), false);
  assert.equal(isEducationalImageCandidate('File:Tiny_icon.png', 'image/png', 64, 64), false);

  clearImageCacheForTesting();
  try {
    const mockFetcher: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('commons.wikimedia.org')) {
        return new Response(
          JSON.stringify({
            query: {
              pages: {
                '101': {
                  pageid: 101,
                  title: 'File:Animal_mitochondrion_diagram_en.svg',
                  imageinfo: [
                    {
                      thumburl:
                        'https://upload.wikimedia.org/wikipedia/commons/thumb/0/0c/Animal_mitochondrion_diagram_en.svg/960px-Animal_mitochondrion_diagram_en.svg.png',
                      descriptionurl:
                        'https://commons.wikimedia.org/wiki/File:Animal_mitochondrion_diagram_en.svg',
                      mime: 'image/svg+xml',
                      thumbwidth: 960,
                      thumbheight: 620,
                      extmetadata: {
                        ObjectName: { value: 'Animal mitochondrion diagram' },
                        ImageDescription: { value: 'Labeled cross-section diagram of an animal mitochondrion' },
                        Artist: { value: '<a href="https://commons.wikimedia.org">Mariana Ruiz Villarreal</a>' },
                        LicenseShortName: { value: 'Public domain' },
                      },
                    },
                  ],
                },
                '102': {
                  pageid: 102,
                  title: 'File:Untrusted_external.png',
                  imageinfo: [
                    {
                      thumburl: 'https://tracker.example.com/pixel.png',
                      descriptionurl: 'https://tracker.example.com/pixel',
                      mime: 'image/png',
                      thumbwidth: 800,
                      thumbheight: 600,
                    },
                  ],
                },
                '103': {
                  pageid: 103,
                  title: 'File:Unrelated_volcano_diagram.svg',
                  imageinfo: [
                    {
                      thumburl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/11/Volcano.svg/960px-Volcano.svg.png',
                      descriptionurl: 'https://commons.wikimedia.org/wiki/File:Volcano.svg',
                      mime: 'image/svg+xml',
                      thumbwidth: 960,
                      thumbheight: 600,
                      extmetadata: {
                        ImageDescription: { value: 'Volcano geological diagram' },
                      },
                    },
                  ],
                },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({
          query: {
            pages: {
              '201': {
                pageid: 201,
                index: 1,
                title: 'Mitochondrion',
                fullurl: 'https://en.wikipedia.org/wiki/Mitochondrion',
                pageimage: 'Animal_mitochondrion_diagram_en.svg',
                thumbnail: {
                  source:
                    'https://upload.wikimedia.org/wikipedia/commons/thumb/0/0c/Animal_mitochondrion_diagram_en.svg/600px-Animal_mitochondrion_diagram_en.svg.png',
                  width: 600,
                  height: 388,
                },
              },
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const images = await retrieveEducationalImages('mitochondria labeled diagram', {
      caption: 'মাইটোকন্ড্রিয়ার গঠন ডায়াগ্রাম',
      limit: 2,
      fetcher: mockFetcher,
    });

    assert.equal(images.length, 1);
    assert.equal(
      images[0].url,
      'https://upload.wikimedia.org/wikipedia/commons/thumb/0/0c/Animal_mitochondrion_diagram_en.svg/960px-Animal_mitochondrion_diagram_en.svg.png'
    );
    assert.equal(images[0].alt, 'Labeled cross-section diagram of an animal mitochondrion');
    assert.equal(images[0].caption, 'মাইটোকন্ড্রিয়ার গঠন ডায়াগ্রাম');
    assert.equal(images[0].attribution, 'Mariana Ruiz Villarreal / Wikimedia Commons (Public domain)');
    assert.equal(images[0].attribution.includes('<a'), false);
  } finally {
    clearImageCacheForTesting();
  }
});

test('image-search endpoint: validates query/limit and dispatches clean retrieved results', async () => {
  const limiter = createRateLimiter({
    env: {
      NODE_ENV: 'production',
      UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
      UPSTASH_REDIS_REST_TOKEN: 'test-token',
    },
    distributedBackend: createMemoryUpstashBackend(20),
  });

  const emptyQueryReq = createMockReq({ body: { query: '   ' } });
  const emptyQueryMock = createMockRes();
  await handleGeminiRequest(emptyQueryReq, emptyQueryMock.res, 'image-search', { rateLimiter: limiter });
  assert.equal(emptyQueryMock.res.statusCode, 400);

  const badLimitReq = createMockReq({ body: { query: 'chloroplast diagram', limit: 10 } });
  const badLimitMock = createMockRes();
  await handleGeminiRequest(badLimitReq, badLimitMock.res, 'image-search', { rateLimiter: limiter });
  assert.equal(badLimitMock.res.statusCode, 400);

  const oversizedReq = createMockReq({ body: { query: 'a'.repeat(201) } });
  const oversizedMock = createMockRes();
  await handleGeminiRequest(oversizedReq, oversizedMock.res, 'image-search', { rateLimiter: limiter });
  assert.equal(oversizedMock.res.statusCode, 413);

  const validReq = createMockReq({ body: { query: 'chloroplast diagram', limit: 1 } });
  const validMock = createMockRes();
  await handleGeminiRequest(validReq, validMock.res, 'image-search', {
    rateLimiter: limiter,
    dispatcher: async (endpoint, body) => {
      assert.equal(endpoint, 'image-search');
      assert.equal(body.query, 'chloroplast diagram');
      assert.equal(body.limit, 1);
      return [
        {
          id: 'commons-1',
          url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/Chloroplast_diagram.svg/960px-Chloroplast_diagram.svg.png',
          sourceUrl: 'https://commons.wikimedia.org/wiki/File:Chloroplast_diagram.svg',
          title: 'Chloroplast diagram',
          caption: 'Chloroplast diagram',
          attribution: 'Wikimedia Commons (CC BY-SA 4.0)',
        },
      ];
    },
  });
  assert.equal(validMock.res.statusCode, 200);
  const resBody = validMock.getBodyJson<{ result: Array<{ id: string; url: string }> }>();
  assert.equal(resBody.result.length, 1);
  assert.equal(resBody.result[0].id, 'commons-1');
});

// --- 8. AI Response Language Preference Tests ---

test('AI response language: classifier forces explicit language over prompt script and preserves Auto detection', () => {
  const forcedBengali = classifyStudyRequest({
    feature: 'study',
    text: 'Explain photosynthesis in 3 bullet points.',
    summaryLanguage: 'Bengali',
  });
  assert.equal(forcedBengali.languageHint, 'Bengali');
  assert.equal(forcedBengali.explicitLanguageForced, true);
  const bengaliPrefix = buildFeaturePromptPrefix(forcedBengali);
  assert.match(bengaliPrefix, /STRICT OUTPUT LANGUAGE: Write your ENTIRE response strictly in Bengali/);
  assert.match(bengaliPrefix, /EVEN IF the user's prompt/);

  const forcedEnglish = classifyStudyRequest({
    feature: 'practice',
    text: 'সালোকসংশ্লেষ কী?',
    summaryLanguage: 'English',
  });
  assert.equal(forcedEnglish.languageHint, 'English');
  assert.equal(forcedEnglish.explicitLanguageForced, true);
  const englishPrefix = buildFeaturePromptPrefix(forcedEnglish);
  assert.match(englishPrefix, /STRICT OUTPUT LANGUAGE: Write your ENTIRE response strictly in English/);

  const autoEnglish = classifyStudyRequest({
    feature: 'questions',
    text: 'Generate 5 MCQs on Newton laws',
    summaryLanguage: 'Auto',
  });
  assert.equal(autoEnglish.languageHint, 'English');
  assert.equal(autoEnglish.explicitLanguageForced, false);
});

test('AI response language: handleGeminiRequest validates, forwards, and isolates cache per language', async () => {
  const limiter = createRateLimiter({
    env: {
      NODE_ENV: 'production',
      UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
      UPSTASH_REDIS_REST_TOKEN: 'test-token',
    },
    distributedBackend: createMemoryUpstashBackend(20),
  });

  const invalidLangReq = createMockReq({
    body: { text: 'Explain cell division', language: 'Klingon<script>' },
  });
  const invalidLangMock = createMockRes();
  await handleGeminiRequest(invalidLangReq, invalidLangMock.res, 'quiz', { rateLimiter: limiter });
  assert.equal(invalidLangMock.res.statusCode, 400);

  let dispatcherCalls = 0;
  const seenLanguages: Array<unknown> = [];

  const bengaliReq = createMockReq({
    body: { text: 'Explain photosynthesis basics for exam cache test', language: 'Bengali' },
  });
  const bengaliMock = createMockRes();
  await handleGeminiRequest(bengaliReq, bengaliMock.res, 'flashcards', {
    rateLimiter: limiter,
    dispatcher: async (_endpoint, body) => {
      dispatcherCalls += 1;
      seenLanguages.push(body.language);
      return [{ front: 'সালোকসংশ্লেষ', back: 'আলোক শক্তির রাসায়নিক শক্তিতে রূপান্তর' }];
    },
  });
  assert.equal(bengaliMock.res.statusCode, 200);
  assert.equal(
    bengaliMock.getBodyJson<{ result: Array<{ front: string }> }>().result[0].front,
    'সালোকসংশ্লেষ'
  );

  // Same text with English must NOT reuse the Bengali cached entry
  const englishReq = createMockReq({
    body: { text: 'Explain photosynthesis basics for exam cache test', language: 'English' },
  });
  const englishMock = createMockRes();
  await handleGeminiRequest(englishReq, englishMock.res, 'flashcards', {
    rateLimiter: limiter,
    dispatcher: async (_endpoint, body) => {
      dispatcherCalls += 1;
      seenLanguages.push(body.language);
      return [{ front: 'Photosynthesis', back: 'Light energy converted into chemical energy' }];
    },
  });
  assert.equal(englishMock.res.statusCode, 200);
  assert.equal(
    englishMock.getBodyJson<{ result: Array<{ front: string }> }>().result[0].front,
    'Photosynthesis'
  );
  assert.equal(dispatcherCalls, 2);
  assert.deepEqual(seenLanguages, ['Bengali', 'English']);

  // Top-level Settings language overrides stale summary options.language
  const overridden = resolveSummaryOptions({ language: 'English' }, 'Bengali');
  assert.equal(overridden.language, 'Bengali');
  const autoPreserved = resolveSummaryOptions({ language: 'Same as source' }, 'Auto');
  assert.equal(autoPreserved.language, 'Same as source');
});

test('multi-image upload validation: supports up to 5 images and rejects oversized counts or invalid MIME entries', async () => {
  const limiter = createRateLimiter({
    env: {
      NODE_ENV: 'production',
      UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
      UPSTASH_REDIS_REST_TOKEN: 'test-token',
    },
    distributedBackend: createMemoryUpstashBackend(20),
  });

  const sampleImg = 'data:image/png;base64,AAAA';

  // Rejects > 5 images
  const tooManyReq = createMockReq({
    body: {
      text: '',
      imageUrls: [sampleImg, sampleImg, sampleImg, sampleImg, sampleImg, sampleImg],
    },
  });
  const tooManyMock = createMockRes();
  await handleGeminiRequest(tooManyReq, tooManyMock.res, 'summary', { rateLimiter: limiter });
  assert.equal(tooManyMock.res.statusCode, 400);

  // Rejects non-array imageUrls
  const nonArrayReq = createMockReq({
    body: {
      text: '',
      imageUrls: sampleImg,
    },
  });
  const nonArrayMock = createMockRes();
  await handleGeminiRequest(nonArrayReq, nonArrayMock.res, 'questions', { rateLimiter: limiter });
  assert.equal(nonArrayMock.res.statusCode, 400);

  // Rejects disallowed SVG inside imageUrls array
  const svgEntryReq = createMockReq({
    body: {
      text: '',
      imageUrls: [sampleImg, 'data:image/svg+xml;base64,PHN2Zz4='],
    },
  });
  const svgEntryMock = createMockRes();
  await handleGeminiRequest(svgEntryReq, svgEntryMock.res, 'practice', { rateLimiter: limiter });
  assert.equal(svgEntryMock.res.statusCode, 400);

  // Accepts 3 valid images and forwards deduplicated imageUrls array to dispatcher
  const validMultiReq = createMockReq({
    body: {
      text: 'Summarize these three pages together.',
      imageUrls: [
        'data:image/png;base64,AAAA',
        'data:image/jpeg;base64,BBBB',
        'data:image/webp;base64,CCCC',
      ],
    },
  });
  const validMultiMock = createMockRes();
  await handleGeminiRequest(validMultiReq, validMultiMock.res, 'summary', {
    rateLimiter: limiter,
    dispatcher: async (endpoint, body) => {
      assert.equal(endpoint, 'summary');
      assert.ok(Array.isArray(body.imageUrls));
      assert.equal((body.imageUrls as string[]).length, 3);
      return 'Combined summary of 3 pages.';
    },
  });
  assert.equal(validMultiMock.res.statusCode, 200);
  assert.equal(
    validMultiMock.getBodyJson<{ result: string }>().result,
    'Combined summary of 3 pages.'
  );
});

