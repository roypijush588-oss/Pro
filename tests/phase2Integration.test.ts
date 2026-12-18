import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createServer, type Server as HttpServer } from 'node:http';
import test from 'node:test';
import { WebSocket } from 'ws';
import {
  clearImageCacheForTesting,
  retrieveEducationalImages,
  setDefaultBengaliQueryTranslator,
} from '../server/ai/imageRetrieval.ts';
import { handleGeminiRequest, MAX_AGGREGATE_IMAGE_CHARS } from '../server/geminiHandler.ts';
import type { ApiRequest, ApiResponse } from '../server/httpUtils.ts';
import {
  attachLiveTutorWebSocket,
  buildLiveTutorSystemInstruction,
  computeImageDigest,
  LIVE_TUTOR_WS_PATH,
  MAX_LIVE_ATTACHMENTS,
  MAX_LIVE_ATTACHMENTS_TOTAL_CHARS,
  MAX_WS_MESSAGE_BYTES,
  validateLiveClientMessage,
  type LiveSessionDebugSnapshot,
} from '../server/liveTutorHandler.ts';
import {
  buildUnifiedAskProTimeline,
  extractAttachmentMeta,
  formatVisualProgressLabel,
  MAX_QUICK_DOUBT_ATTACHMENTS,
  normalizeQuickDoubtAttachments,
} from '../src/lib/liveTutorHelpers.ts';
import type { LiveTranscriptMessage, VisualRectifyResult } from '../src/types/liveTutor.ts';

function makePngDataUrl(seed: string, padLength = 40): string {
  // Valid minimal PNG header + deterministic varying suffix so SHA-256 differs even with same prefix/length.
  const body = `PNGSEED_${seed}_${'A'.repeat(padLength)}`;
  const encoded = Buffer.from(body, 'utf8').toString('base64');
  return `data:image/png;base64,${encoded}`;
}

function makeFakeVisualResult(title: string): VisualRectifyResult {
  return {
    title,
    summary: `Explained: ${title}`,
    visualType: 'concept_diagram',
    highlights: [],
    arrows: [],
    labels: [],
    mathSteps: [{ stepNumber: 1, label: 'Overview', expression: 'a -> b', note: 'Inspect the diagram.' }],
    diagramMermaid: 'flowchart LR\n  A[Input] --> B[Output]',
  };
}

function createMockReq(options: {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
}): ApiRequest {
  const emitter = new EventEmitter() as ApiRequest;
  emitter.method = options.method ?? 'POST';
  emitter.headers = Object.fromEntries(
    Object.entries(options.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])
  );
  emitter.socket = { remoteAddress: '203.0.113.77' } as ApiRequest['socket'];
  if (options.body !== undefined) {
    emitter.body = options.body;
  }
  return emitter;
}

function createMockRes() {
  const headers = new Map<string, string>();
  let endedBody: Buffer | string | undefined;

  const res = {
    statusCode: 200,
    headersSent: false,
    writableEnded: false,
    setHeader(name: string, value: string | number | readonly string[]) {
      headers.set(name.toLowerCase(), Array.isArray(value) ? value.join(', ') : String(value));
      return res;
    },
    getHeader(name: string) {
      return headers.get(name.toLowerCase());
    },
    end(chunk?: Buffer | string) {
      endedBody = chunk;
      (res as unknown as { headersSent: boolean; writableEnded: boolean }).headersSent = true;
      (res as unknown as { headersSent: boolean; writableEnded: boolean }).writableEnded = true;
      return res;
    },
  } as unknown as ApiResponse;

  return {
    res,
    getJson: () => JSON.parse(String(endedBody ?? '{}')) as Record<string, unknown>,
  };
}

interface FakeLiveHarness {
  httpServer: HttpServer;
  wsUrl: string;
  close: () => Promise<void>;
  sentRealtimeInputs: Array<Record<string, unknown>>;
  sentToolResponses: Array<Record<string, unknown>>;
  capturedConfigs: Array<Record<string, unknown>>;
  triggerServerMessage: (msg: Record<string, unknown>) => void;
  getLatestSnapshot: () => LiveSessionDebugSnapshot | null;
}

async function createLiveWsHarness(options: {
  visualRectifyGenerator?: (input: Record<string, unknown>) => Promise<VisualRectifyResult>;
} = {}): Promise<FakeLiveHarness> {
  const sentRealtimeInputs: Array<Record<string, unknown>> = [];
  const sentToolResponses: Array<Record<string, unknown>> = [];
  const capturedConfigs: Array<Record<string, unknown>> = [];
  let callbacks: {
    onopen?: () => void;
    onmessage?: (msg: unknown) => void;
    onerror?: (err: unknown) => void;
    onclose?: (ev: unknown) => void;
  } = {};
  let latestSnapshot: LiveSessionDebugSnapshot | null = null;

  const fakeSession = {
    sendRealtimeInput(payload: Record<string, unknown>) {
      sentRealtimeInputs.push(payload);
    },
    sendClientContent() {
      // no-op
    },
    sendToolResponse(payload: Record<string, unknown>) {
      sentToolResponses.push(payload);
    },
    close() {
      // no-op
    },
  };

  const httpServer = createServer();
  const wss = attachLiveTutorWebSocket(httpServer, {
    heartbeatIntervalMs: 60_000,
    connectionLifetimeMs: 60_000,
    liveAiFactory: () => ({
      live: {
        async connect(params: { config: Record<string, unknown>; callbacks: typeof callbacks }) {
          capturedConfigs.push(params.config);
          callbacks = params.callbacks;
          setImmediate(() => {
            callbacks.onopen?.();
            callbacks.onmessage?.({ setupComplete: {} });
          });
          return fakeSession as never;
        },
      } as never,
    }),
    visualRectifyGenerator: options.visualRectifyGenerator as never,
    onSessionStateChange: (snapshot) => {
      latestSnapshot = snapshot;
    },
  });

  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const address = httpServer.address();
  assert(address && typeof address === 'object');
  const wsUrl = `ws://127.0.0.1:${address.port}${LIVE_TUTOR_WS_PATH}`;

  return {
    httpServer,
    wsUrl,
    sentRealtimeInputs,
    sentToolResponses,
    capturedConfigs,
    triggerServerMessage: (msg) => callbacks.onmessage?.(msg),
    getLatestSnapshot: () => latestSnapshot,
    close: async () => {
      for (const client of wss.clients) {
        client.terminate();
      }
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      httpServer.closeAllConnections?.();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    },
  };
}

function connectClient(wsUrl: string, origin?: string): Promise<{
  ws: WebSocket;
  messages: Array<Record<string, unknown>>;
  waitFor: (predicate: (msg: Record<string, unknown>) => boolean, timeoutMs?: number) => Promise<Record<string, unknown>>;
}> {
  const effectiveOrigin = origin ?? new URL(wsUrl).origin.replace(/^ws/, 'http');
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl, { headers: { Origin: effectiveOrigin } });
    const messages: Array<Record<string, unknown>> = [];
    const waiters: Array<{
      predicate: (msg: Record<string, unknown>) => boolean;
      resolve: (msg: Record<string, unknown>) => void;
    }> = [];

    ws.on('message', (raw) => {
      const parsed = JSON.parse(String(raw)) as Record<string, unknown>;
      messages.push(parsed);
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].predicate(parsed)) {
          const w = waiters.splice(i, 1)[0];
          w.resolve(parsed);
        }
      }
    });

    ws.once('open', () => {
      resolve({
        ws,
        messages,
        waitFor: (predicate, timeoutMs = 4_000) => {
          const existing = messages.find(predicate);
          if (existing) return Promise.resolve(existing);
          return new Promise((res, rej) => {
            const timer = setTimeout(() => {
              rej(new Error(`Timed out waiting for WS message. Seen: ${messages.map((m) => m.type).join(', ')}`));
            }, timeoutMs);
            waiters.push({
              predicate,
              resolve: (msg) => {
                clearTimeout(timer);
                res(msg);
              },
            });
          });
        },
      });
    });

    ws.once('error', reject);
  });
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('1 & 2. Single and multiple image attachments normalize, preserve IDs/alts, and sync sequentially under 512 KB', async () => {
  const img1 = makePngDataUrl('one');
  const img2 = makePngDataUrl('two');
  const img3 = makePngDataUrl('three');

  // Single image fallback from legacy relatedImageDataUrl
  const single = normalizeQuickDoubtAttachments({
    id: 'qd-single',
    relatedImageDataUrl: img1,
    relatedImageAlt: 'Heart diagram',
  });
  assert.equal(single.length, 1);
  assert.equal(single[0].alt, 'Heart diagram');

  // Multiple images preserve IDs & descriptions up to MAX_QUICK_DOUBT_ATTACHMENTS
  const many = Array.from({ length: 7 }, (_, i) => ({
    id: `att-${i + 1}`,
    dataUrl: makePngDataUrl(`idx-${i + 1}`),
    alt: `Diagram ${i + 1}`,
  }));
  const normalizedMany = normalizeQuickDoubtAttachments({ id: 'qd-many', attachments: many });
  assert.equal(normalizedMany.length, MAX_QUICK_DOUBT_ATTACHMENTS);
  assert.deepEqual(
    extractAttachmentMeta(normalizedMany).map((m) => m.id),
    ['att-1', 'att-2', 'att-3', 'att-4', 'att-5']
  );

  // Verify sequential attachment_upsert frames sync all attachments and reject > MAX_LIVE_ATTACHMENTS
  const harness = await createLiveWsHarness();
  try {
    const client = await connectClient(harness.wsUrl);
    client.ws.send(
      JSON.stringify({
        type: 'start',
        screenAwarenessEnabled: false,
        visualExplanationsEnabled: true,
        quickDoubt: {
          selectedText: 'Compare these diagrams',
          attachmentsMeta: [
            { id: 'img-a', alt: 'Circuit A' },
            { id: 'img-b', alt: 'Circuit B' },
            { id: 'img-c', alt: 'Circuit C' },
          ],
        },
      })
    );
    await client.waitFor((m) => m.type === 'ready');

    for (const [id, dataUrl, alt] of [
      ['img-a', img1, 'Circuit A'],
      ['img-b', img2, 'Circuit B'],
      ['img-c', img3, 'Circuit C'],
    ]) {
      const frame = JSON.stringify({ type: 'attachment_upsert', id, dataUrl, alt });
      assert(Buffer.byteLength(frame, 'utf8') < MAX_WS_MESSAGE_BYTES);
      client.ws.send(frame);
    }

    await client.waitFor(
      (m) => m.type === 'attachments_synced' && Array.isArray(m.ids) && m.ids.length === 3
    );
    assert.equal(harness.getLatestSnapshot()?.attachmentCount, 3);
    assert.deepEqual(harness.getLatestSnapshot()?.attachmentIds, ['img-a', 'img-b', 'img-c']);

    // Wait briefly for staggered sequential video pushes to start
    await delay(320);
    const videoPushes = harness.sentRealtimeInputs.filter((p) => 'video' in p);
    assert(videoPushes.length >= 1, 'Expected at least first attachment pushed as realtime video');

    // Attempt exceeding MAX_LIVE_ATTACHMENTS
    client.ws.send(JSON.stringify({ type: 'attachment_upsert', id: 'img-d', dataUrl: makePngDataUrl('d') }));
    client.ws.send(JSON.stringify({ type: 'attachment_upsert', id: 'img-e', dataUrl: makePngDataUrl('e') }));
    await client.waitFor(
      (m) => m.type === 'attachments_synced' && Array.isArray(m.ids) && m.ids.length === MAX_LIVE_ATTACHMENTS
    );
    client.ws.send(JSON.stringify({ type: 'attachment_upsert', id: 'img-f', dataUrl: makePngDataUrl('f') }));
    const errMsg = await client.waitFor((m) => m.type === 'error');
    assert.match(String(errMsg.message), /maximum of 5/i);

    client.ws.close();
  } finally {
    await harness.close();
  }
});

test('3, 4 & 5. Attachment removal, Voice AI multi-image context, and selected images without Screen Awareness', async () => {
  let receivedVisualInput: Record<string, unknown> | null = null;
  const harness = await createLiveWsHarness({
    visualRectifyGenerator: async (input) => {
      receivedVisualInput = input;
      return makeFakeVisualResult('Multi-Image Explanation');
    },
  });

  try {
    // Check system instruction lists all attached images with ID & description
    const sysInstruction = buildLiveTutorSystemInstruction({
      screenAwarenessEnabled: false,
      visualExplanationsEnabled: true,
      quickDoubt: {
        selectedText: 'Compare lens diagrams',
        attachmentsMeta: [
          { id: 'lens-1', alt: 'Convex lens ray diagram' },
          { id: 'lens-2', alt: 'Concave lens ray diagram' },
        ],
      },
    });
    assert.match(sysInstruction, /lens-1/);
    assert.match(sysInstruction, /Convex lens ray diagram/);
    assert.match(sysInstruction, /lens-2/);
    assert.match(sysInstruction, /Concave lens ray diagram/);

    const client = await connectClient(harness.wsUrl);
    client.ws.send(
      JSON.stringify({
        type: 'start',
        screenAwarenessEnabled: false,
        visualExplanationsEnabled: true,
        quickDoubt: {
          selectedText: 'Compare my 3 uploaded images',
          attachmentsMeta: [
            { id: 'a1', alt: 'First' },
            { id: 'a2', alt: 'Second' },
            { id: 'a3', alt: 'Third' },
          ],
        },
      })
    );
    await client.waitFor((m) => m.type === 'ready');

    client.ws.send(JSON.stringify({ type: 'attachment_upsert', id: 'a1', alt: 'First', dataUrl: makePngDataUrl('a1') }));
    client.ws.send(JSON.stringify({ type: 'attachment_upsert', id: 'a2', alt: 'Second', dataUrl: makePngDataUrl('a2') }));
    client.ws.send(JSON.stringify({ type: 'attachment_upsert', id: 'a3', alt: 'Third', dataUrl: makePngDataUrl('a3') }));
    await client.waitFor((m) => m.type === 'attachments_synced' && Array.isArray(m.ids) && m.ids.length === 3);

    // Remove only middle attachment (a2)
    client.ws.send(JSON.stringify({ type: 'attachment_remove', id: 'a2' }));
    const syncedAfterRemove = await client.waitFor(
      (m) =>
        m.type === 'attachments_synced' &&
        Array.isArray(m.ids) &&
        m.ids.length === 2 &&
        !m.ids.includes('a2')
    );
    assert.deepEqual(syncedAfterRemove.ids, ['a1', 'a3']);

    // Invoke visual rectify while Screen Awareness is OFF — remaining 2 images must still be forwarded
    harness.triggerServerMessage({
      toolCall: {
        functionCalls: [
          {
            id: 'call-multi-1',
            name: 'request_visual_rectify',
            args: { prompt: 'Compare a1 and a3', mode: 'compare' },
          },
        ],
      },
    });

    const cardEvent = await client.waitFor((m) => m.type === 'visual_rectify');
    assert.deepEqual(cardEvent.attachmentIds, ['a1', 'a3']);
    assert.equal(cardEvent.usedScreenSnapshot, false);
    assert(receivedVisualInput);
    const inputRec = receivedVisualInput as Record<string, unknown>;
    assert(Array.isArray(inputRec.imageUrls) && inputRec.imageUrls.length === 2);
    assert(Array.isArray(inputRec.attachmentsMeta) && inputRec.attachmentsMeta.length === 2);

    client.ws.close();
  } finally {
    await harness.close();
  }
});

test('6. Explicit context clearing distinguishes null vs omitted and wipes ephemeral state on OFF and stop', async () => {
  // Validation distinguishes omitted vs explicit null
  const omitted = validateLiveClientMessage(JSON.stringify({ type: 'context_update' }));
  assert.equal(omitted.ok, true);
  assert(omitted.ok && omitted.data.type === 'context_update');
  assert.equal(Object.prototype.hasOwnProperty.call(omitted.data, 'quickDoubt'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(omitted.data, 'screenMeta'), false);

  const cleared = validateLiveClientMessage(
    JSON.stringify({ type: 'context_update', quickDoubt: null, screenMeta: null })
  );
  assert.equal(cleared.ok, true);
  assert(cleared.ok && cleared.data.type === 'context_update');
  assert.equal(Object.prototype.hasOwnProperty.call(cleared.data, 'quickDoubt'), true);
  assert.equal(cleared.data.quickDoubt, null);
  assert.equal(Object.prototype.hasOwnProperty.call(cleared.data, 'screenMeta'), true);
  assert.equal(cleared.data.screenMeta, null);

  const harness = await createLiveWsHarness();
  try {
    const client = await connectClient(harness.wsUrl);
    client.ws.send(
      JSON.stringify({
        type: 'start',
        screenAwarenessEnabled: true,
        visualExplanationsEnabled: true,
        quickDoubt: { selectedText: 'Initial doubt', attachmentsMeta: [{ id: 'sel-1', alt: 'Sel' }] },
        screenMeta: { pageRoute: '/study', pageTitle: 'Study' },
      })
    );
    await client.waitFor((m) => m.type === 'ready');

    client.ws.send(JSON.stringify({ type: 'attachment_upsert', id: 'sel-1', alt: 'Sel', dataUrl: makePngDataUrl('sel-1') }));
    await client.waitFor((m) => m.type === 'attachments_synced' && Array.isArray(m.ids) && m.ids.length === 1);

    // Send viewport snapshot
    client.ws.send(
      JSON.stringify({
        type: 'video',
        mimeType: 'image/jpeg',
        data: Buffer.from('fake-jpeg-frame-bytes', 'utf8').toString('base64'),
      })
    );
    await delay(80);
    assert.equal(harness.getLatestSnapshot()?.hasEphemeralSnapshot, true);

    // Explicit quickDoubt: null clears quick doubt & attachments, keeps screenMeta & snapshot
    client.ws.send(JSON.stringify({ type: 'context_update', quickDoubt: null }));
    await client.waitFor((m) => m.type === 'attachments_synced' && Array.isArray(m.ids) && m.ids.length === 0);
    assert.equal(harness.getLatestSnapshot()?.hasQuickDoubt, false);
    assert.equal(harness.getLatestSnapshot()?.attachmentCount, 0);
    assert.equal(harness.getLatestSnapshot()?.hasScreenMeta, true);

    // Turning Screen Awareness OFF wipes ephemeral viewport snapshot
    client.ws.send(
      JSON.stringify({
        type: 'context_update',
        screenAwarenessEnabled: false,
        screenMeta: null,
      })
    );
    await delay(80);
    assert.equal(harness.getLatestSnapshot()?.hasEphemeralSnapshot, false);
    assert.equal(harness.getLatestSnapshot()?.hasScreenMeta, false);

    // Stop wipes session state completely
    client.ws.send(JSON.stringify({ type: 'stop' }));
    await client.waitFor((m) => m.type === 'closed');
    assert.equal(harness.getLatestSnapshot()?.hasLiveSession, false);
    assert.equal(harness.getLatestSnapshot()?.attachmentCount, 0);
  } finally {
    await harness.close();
  }
});

test('7 & 8. SHA-256 visual dedupe distinguishes same-length images and Promise-dedupes simultaneous calls with distinct responses', async () => {
  // Full SHA-256 digest differs even when prefix and length match identically
  const prefix = 'A'.repeat(200);
  const digestA = computeImageDigest('image/png', `${prefix}1111`);
  const digestB = computeImageDigest('image/png', `${prefix}2222`);
  assert.notEqual(digestA, digestB);
  assert.equal(digestA.length, 64);

  let generatorCalls = 0;
  const harness = await createLiveWsHarness({
    visualRectifyGenerator: async (input) => {
      generatorCalls += 1;
      await delay(100);
      return makeFakeVisualResult(String(input.prompt || 'Card'));
    },
  });

  try {
    const client = await connectClient(harness.wsUrl);
    client.ws.send(
      JSON.stringify({
        type: 'start',
        screenAwarenessEnabled: false,
        visualExplanationsEnabled: true,
      })
    );
    await client.waitFor((m) => m.type === 'ready');

    // Two identical simultaneous calls + one different simultaneous call
    harness.triggerServerMessage({
      toolCall: {
        functionCalls: [
          { id: 'dup-1', name: 'request_visual_rectify', args: { prompt: 'Draw water cycle', mode: 'diagram' } },
          { id: 'dup-2', name: 'request_visual_rectify', args: { prompt: 'Draw water cycle', mode: 'diagram' } },
          { id: 'diff-1', name: 'request_visual_rectify', args: { prompt: 'Solve x^2 = 9', mode: 'math_rectify' } },
        ],
      },
    });

    await delay(260);
    // Generator should run only TWICE (once for duplicate pair, once for different call)
    assert.equal(generatorCalls, 2);

    // Every single valid call MUST receive its own distinct tool response
    const allResponses = harness.sentToolResponses.flatMap((entry) => {
      const list = entry.functionResponses;
      return Array.isArray(list) ? (list as Array<{ id?: string; name?: string; response?: Record<string, unknown> }>) : [];
    });
    const ids = allResponses.map((r) => r.id).sort();
    assert.deepEqual(ids, ['diff-1', 'dup-1', 'dup-2']);
    const dupResponses = allResponses.filter((r) => r.id === 'dup-1' || r.id === 'dup-2');
    assert.equal(dupResponses.length, 2);
    assert(dupResponses.some((r) => r.response?.output && (r.response.output as { deduplicated?: boolean }).deduplicated === true));

    client.ws.close();
  } finally {
    await harness.close();
  }
});

test('9. Dynamic Visual Explanations toggle enforces server-side block and emits reconnect recommendation', async () => {
  let generatorCalls = 0;
  const harness = await createLiveWsHarness({
    visualRectifyGenerator: async () => {
      generatorCalls += 1;
      return makeFakeVisualResult('Should Not Run');
    },
  });

  try {
    const client = await connectClient(harness.wsUrl);
    client.ws.send(
      JSON.stringify({
        type: 'start',
        screenAwarenessEnabled: false,
        visualExplanationsEnabled: true,
      })
    );
    await client.waitFor((m) => m.type === 'ready');
    assert.equal(harness.getLatestSnapshot()?.declaredVisualToolEnabled, true);

    // Toggle OFF mid-session
    client.ws.send(
      JSON.stringify({
        type: 'context_update',
        visualExplanationsEnabled: false,
      })
    );
    const syncEvent = await client.waitFor((m) => m.type === 'visual_settings_synced');
    assert.equal(syncEvent.visualExplanationsEnabled, false);
    assert.equal(syncEvent.toolsDeclared, true);
    assert.equal(syncEvent.reconnectRecommended, true);

    // Even if Gemini tries to invoke the declared tool, server must block execution and respond cleanly
    harness.triggerServerMessage({
      toolCall: {
        functionCalls: [
          { id: 'blocked-1', name: 'request_visual_rectify', args: { prompt: 'Draw heart', mode: 'diagram' } },
        ],
      },
    });
    await delay(100);
    assert.equal(generatorCalls, 0);
    const blockedResponse = harness.sentToolResponses
      .flatMap((e) => (Array.isArray(e.functionResponses) ? (e.functionResponses as Array<{ id?: string; response?: { output?: Record<string, unknown> } }>) : []))
      .find((r) => r.id === 'blocked-1');
    assert(blockedResponse);
    assert.equal(blockedResponse.response?.output?.shownOnScreen, false);
    assert.equal(blockedResponse.response?.output?.disabled, true);

    client.ws.close();
  } finally {
    await harness.close();
  }
});

test('10. Bengali-only image search translates out-of-dictionary queries, caches, preserves technical terms, falls back safely, and rejects unsafe URLs', async () => {
  clearImageCacheForTesting();
  let translateCalls = 0;
  const requestedUrls: string[] = [];

  setDefaultBengaliQueryTranslator(async (q) => {
    translateCalls += 1;
    if (q.includes('অসমোসিস') || q.includes('ATP')) {
      return 'osmosis semipermeable membrane ATP diagram';
    }
    return null;
  });

  const makeMockFetcher = (returnUnsafeUrl = false): typeof fetch => {
    return (async (input: string | URL | Request) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes('commons.wikimedia.org')) {
        return new Response(
          JSON.stringify({
            query: {
              pages: {
                101: {
                  pageid: 101,
                  title: 'File:Osmosis_diagram.svg',
                  imageinfo: [
                    {
                      url: returnUnsafeUrl
                        ? 'https://evil.example.com/fake.png'
                        : 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/Osmosis_diagram.svg/800px-Osmosis_diagram.svg.png',
                      thumburl: returnUnsafeUrl
                        ? 'https://evil.example.com/fake.png'
                        : 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/Osmosis_diagram.svg/800px-Osmosis_diagram.svg.png',
                      width: 800,
                      height: 600,
                      descriptionurl: 'https://commons.wikimedia.org/wiki/File:Osmosis_diagram.svg',
                    },
                  ],
                },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ query: { pages: {} } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;
  };

  try {
    // Long Bengali-only out-of-dictionary query with technical term ATP
    const query = 'কোষের পর্দার মধ্য দিয়ে অসমোসিস প্রক্রিয়া এবং ATP ব্যবহারের চিত্র দেখাও';
    const results = await retrieveEducationalImages(query, {
      limit: 2,
      fetcher: makeMockFetcher(false),
      verifyReachable: false,
    });
    assert.equal(translateCalls, 1);
    assert(results.length >= 1);
    assert.match(results[0].url, /^https:\/\/upload\.wikimedia\.org\//);
    assert(requestedUrls.some((u) => u.includes('osmosis')));

    // Repeat call hits image cache without re-translating
    await retrieveEducationalImages(query, {
      limit: 2,
      fetcher: makeMockFetcher(false),
      verifyReachable: false,
    });
    assert.equal(translateCalls, 1);

    // Unsafe external URL must be rejected
    clearImageCacheForTesting();
    const unsafeResults = await retrieveEducationalImages(query, {
      limit: 2,
      fetcher: makeMockFetcher(true),
      verifyReachable: false,
    });
    assert.equal(unsafeResults.length, 0);

    // When translator returns null, search falls back to original Bengali query
    clearImageCacheForTesting();
    const fallbackUrls: string[] = [];
    const fallbackResults = await retrieveEducationalImages('তরঙ্গ দৈর্ঘ্য এবং কম্পাঙ্ক সম্পর্ক দেখাও দয়া করে', {
      limit: 1,
      queryTranslator: async () => null,
      verifyReachable: false,
      fetcher: (async (input: string | URL | Request) => {
        fallbackUrls.push(String(input));
        return new Response(JSON.stringify({ query: { pages: {} } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch,
    });
    assert.equal(fallbackResults.length, 0);
    assert(fallbackUrls.some((u) => decodeURIComponent(u).includes('তরঙ্গ')));
  } finally {
    setDefaultBengaliQueryTranslator(null);
    clearImageCacheForTesting();
  }
});

test('11. Visual error recovery preserves prompt, mode, attachments, page context, and Retry required label', async () => {
  assert.equal(formatVisualProgressLabel('preparing_visual'), 'Preparing visual explanation');
  assert.equal(formatVisualProgressLabel('generating_diagram'), 'Generating diagram');
  assert.equal(formatVisualProgressLabel('ready'), 'Visual explanation ready');
  assert.equal(formatVisualProgressLabel('retry_required'), 'Retry required');

  const harness = await createLiveWsHarness({
    visualRectifyGenerator: async () => {
      throw new Error('Temporary diagram timeout');
    },
  });

  try {
    const client = await connectClient(harness.wsUrl);
    client.ws.send(
      JSON.stringify({
        type: 'start',
        screenAwarenessEnabled: false,
        visualExplanationsEnabled: true,
        quickDoubt: {
          selectedText: '2x + 4 = 10',
          pageTitle: 'Algebra Chapter 3',
          sectionTitle: 'Linear Equations',
          nearbyContext: 'Isolate the variable x.',
          attachmentsMeta: [{ id: 'eq-img', alt: 'Handwritten equation' }],
        },
      })
    );
    await client.waitFor((m) => m.type === 'ready');
    client.ws.send(
      JSON.stringify({
        type: 'attachment_upsert',
        id: 'eq-img',
        alt: 'Handwritten equation',
        dataUrl: makePngDataUrl('eq-img'),
      })
    );
    await client.waitFor((m) => m.type === 'attachments_synced' && Array.isArray(m.ids) && m.ids.length === 1);

    harness.triggerServerMessage({
      toolCall: {
        functionCalls: [
          {
            id: 'err-call-1',
            name: 'request_visual_rectify',
            args: { prompt: 'Rectify step 2 sign error', mode: 'math_rectify' },
          },
        ],
      },
    });

    const errEvent = await client.waitFor((m) => m.type === 'visual_rectify_error');
    assert.equal(errEvent.prompt, 'Rectify step 2 sign error');
    assert.equal(errEvent.mode, 'math_rectify');
    assert.deepEqual(errEvent.attachmentIds, ['eq-img']);
    assert.equal(errEvent.selectedText, '2x + 4 = 10');
    assert.equal(errEvent.pageTitle, 'Algebra Chapter 3');
    assert.equal(errEvent.sectionTitle, 'Linear Equations');
    assert.equal(errEvent.nearbyContext, 'Isolate the variable x.');
    assert.equal(errEvent.usedScreenSnapshot, false);
    assert.equal(errEvent.stage, 'retry_required');

    client.ws.close();
  } finally {
    await harness.close();
  }
});

test('12. Unified Ask PRO timeline isolates sessions, merges partial-to-final turns, and keeps visual cards clean', () => {
  const miniChatMessages: LiveTranscriptMessage[] = [
    {
      id: 'm1',
      role: 'user',
      source: 'text',
      text: 'Hello from session A',
      timestamp: 100,
      miniChatSessionId: 'session-A',
    },
    {
      id: 'm-foreign',
      role: 'model',
      source: 'text',
      text: 'Leak from session B',
      timestamp: 110,
      miniChatSessionId: 'session-B',
    },
    {
      id: 'v1',
      role: 'model',
      source: 'voice',
      text: 'Partial',
      timestamp: 120,
      isPartial: true,
      miniChatSessionId: 'session-A',
      visualError: {
        message: 'Failed once',
        prompt: 'Draw cell',
        mode: 'diagram',
        stage: 'retry_required',
      },
    },
  ];

  const liveTranscript: LiveTranscriptMessage[] = [
    {
      id: 'v1',
      role: 'model',
      source: 'voice',
      text: 'Finalized explanation text',
      timestamp: 125,
      isPartial: false,
      miniChatSessionId: 'session-A',
      visualRectify: makeFakeVisualResult('Cell Diagram'),
    },
    {
      id: 'v-other',
      role: 'model',
      source: 'voice',
      text: 'Belongs to study page voice session',
      timestamp: 130,
      miniChatSessionId: 'session-C',
    },
  ];

  const timeline = buildUnifiedAskProTimeline(miniChatMessages, liveTranscript, 'session-A');
  assert.deepEqual(timeline.map((m) => m.id), ['m1', 'v1']);
  assert.equal(timeline[1].text, 'Finalized explanation text');
  assert.equal(timeline[1].isPartial, false);
  assert.equal(timeline[1].visualRectify?.title, 'Cell Diagram');
  assert.equal(timeline[1].visualError, undefined);
});

test('13. Existing security protections reject oversized WS frames, invalid MIME, cross-origin WS, and oversized aggregate HTTP images', async () => {
  // Oversized WS message > 512 KB rejected
  const oversized = JSON.stringify({ type: 'text', text: 'x'.repeat(MAX_WS_MESSAGE_BYTES + 10) });
  const oversizedRes = validateLiveClientMessage(oversized);
  assert.equal(oversizedRes.ok, false);

  // Invalid MIME / non-image data URL rejected for attachment_upsert
  const badMimeRes = validateLiveClientMessage(
    JSON.stringify({
      type: 'attachment_upsert',
      id: 'bad-mime',
      dataUrl: 'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
    })
  );
  assert.equal(badMimeRes.ok, false);

  // Aggregate HTTP image payload budget returns 413
  const bigChunk = Buffer.alloc(Math.ceil((MAX_AGGREGATE_IMAGE_CHARS * 0.45) / 1.34), 0x41).toString('base64');
  const req = createMockReq({
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
    body: {
      question: 'Explain these images',
      imageUrls: [
        `data:image/png;base64,${bigChunk}`,
        `data:image/png;base64,${bigChunk}`,
        `data:image/png;base64,${bigChunk}`,
      ],
    },
  });
  const mockRes = createMockRes();
  await handleGeminiRequest(req, mockRes.res, 'live-doubt');
  assert.equal(mockRes.res.statusCode, 413);
  assert.match(String(mockRes.getJson().error ?? ''), /combined attached images|too large|payload/i);

  // Cross-origin WS upgrade rejected
  const harness = await createLiveWsHarness();
  try {
    await assert.rejects(() => connectClient(harness.wsUrl, 'https://evil-attacker.example'));
  } finally {
    await harness.close();
  }

  // Sanity check aggregate live WS budget constant stays well-bounded
  assert(MAX_LIVE_ATTACHMENTS_TOTAL_CHARS <= 2_000_000);
});
