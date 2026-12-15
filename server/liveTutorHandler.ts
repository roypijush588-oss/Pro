import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { Duplex } from "node:stream";
import {
  Modality,
  Type,
  type LiveConnectConfig,
  type LiveServerMessage,
  type Session,
} from "@google/genai";
import { WebSocket, WebSocketServer } from "ws";
import {
  generateVisualRectify,
  getLiveAI,
  getLiveModelName,
  validateBase64ImageData,
} from "./gemini.ts";
import { PRO_GLOBAL_INSTRUCTION, PROMPT_INJECTION_DEFENSE_NOTE } from "./ai/systemInstruction.ts";
import { getClientIp, isOriginAllowed, type ApiRequest } from "./httpUtils.ts";
import { createRateLimiter } from "./rateLimiter.ts";

export const LIVE_TUTOR_WS_PATH = "/api/live-tutor";
export const MAX_WS_MESSAGE_BYTES = 512 * 1024; // 512 KB per WS frame
export const HOBBY_PLAN_MAX_DURATION_SECONDS = 300;
export const DEFAULT_VERCEL_MAX_DURATION_SECONDS = 300;
const MAX_AUDIO_BASE64_LEN = 128 * 1024;
const MAX_VIDEO_BASE64_LEN = 420 * 1024;
const MAX_QUICK_DOUBT_IMAGE_URL_LEN = 360 * 1024;
const MAX_TEXT_LEN = 4_000;
const MIN_VIDEO_INTERVAL_MS = 900;
const VISUAL_TOOL_DEDUPE_MS = 6_000;
const DEFAULT_HEARTBEAT_INTERVAL_MS = 25_000;

import { parseDataUrl } from "./gemini.ts";

const ALLOWED_VOICES = new Set(["Zephyr", "Kore", "Puck", "Charon", "Fenrir"]);
const attachedHttpServers = new WeakMap<HttpServer, WebSocketServer>();

export interface AttachLiveTutorWebSocketOptions {
  maxDurationSeconds?: number;
  connectionLifetimeMs?: number;
  heartbeatIntervalMs?: number;
}

export function calculateSafeConnectionLifetimeMs(
  maxDurationSeconds: number = DEFAULT_VERCEL_MAX_DURATION_SECONDS
): number {
  const effectiveMax =
    Number.isFinite(maxDurationSeconds) && maxDurationSeconds > 0
      ? Math.min(HOBBY_PLAN_MAX_DURATION_SECONDS, Math.floor(maxDurationSeconds))
      : 60;

  if (effectiveMax >= 300) {
    return 240_000; // Rotate smoothly at 240s ahead of the 300s Vercel Hobby Fluid Compute cap
  }

  const safetyMarginSeconds = Math.max(10, Math.min(60, Math.round(effectiveMax * 0.25)));
  return Math.max(5_000, (effectiveMax - safetyMarginSeconds) * 1000);
}

export interface LiveMemoryContextInput {
  type?: string;
  subject?: string;
  topic?: string;
  fact?: string;
}

export interface LiveQuickDoubtPayload {
  selectedText?: string;
  pageTitle?: string;
  pageRoute?: string;
  sectionTitle?: string;
  nearbyContext?: string;
  relatedImageDataUrl?: string;
  relatedImageAlt?: string;
  subjectHint?: string;
}

export interface LiveScreenMetaPayload {
  pageRoute?: string;
  pageTitle?: string;
  visibleHeading?: string;
  visibleTextSummary?: string;
}

export type LiveClientInboundMessage =
  | {
      type: "start";
      voiceName?: string;
      language?: string;
      resumptionHandle?: string;
      screenAwarenessEnabled?: boolean;
      visualExplanationsEnabled?: boolean;
      quickDoubt?: LiveQuickDoubtPayload;
      screenMeta?: LiveScreenMetaPayload;
      memories?: LiveMemoryContextInput[];
    }
  | {
      type: "audio";
      data: string;
    }
  | {
      type: "audio_end";
    }
  | {
      type: "video";
      data: string;
      mimeType?: string;
      screenMeta?: LiveScreenMetaPayload;
    }
  | {
      type: "text";
      text: string;
    }
  | {
      type: "context_update";
      screenAwarenessEnabled?: boolean;
      visualExplanationsEnabled?: boolean;
      quickDoubt?: LiveQuickDoubtPayload;
      screenMeta?: LiveScreenMetaPayload;
      memories?: LiveMemoryContextInput[];
    }
  | {
      type: "stop";
    };

function cleanBoundedText(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function sanitizeMemoriesInput(raw: unknown): LiveMemoryContextInput[] {
  if (!Array.isArray(raw)) return [];
  const out: LiveMemoryContextInput[] = [];
  for (const item of raw.slice(0, 8)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const fact = cleanBoundedText(rec.fact, 240);
    if (!fact) continue;
    out.push({
      type: cleanBoundedText(rec.type, 24) || "doubt",
      subject: cleanBoundedText(rec.subject, 60) || "General",
      topic: cleanBoundedText(rec.topic, 80) || "Study",
      fact,
    });
  }
  return out;
}

function sanitizeRelatedImageDataUrl(raw: unknown): {
  dataUrl: string;
  data: string;
  mimeType: string;
} | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_QUICK_DOUBT_IMAGE_URL_LEN) {
    return undefined;
  }
  try {
    const parsed = parseDataUrl(trimmed);
    return {
      dataUrl: `data:${parsed.mimeType};base64,${parsed.data}`,
      data: parsed.data,
      mimeType: parsed.mimeType,
    };
  } catch {
    return undefined;
  }
}

function sanitizeQuickDoubt(raw: unknown): LiveQuickDoubtPayload | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  const selectedText = cleanBoundedText(rec.selectedText, 1_400);
  const relatedImageAlt = cleanBoundedText(rec.relatedImageAlt, 180);
  let relatedImageDataUrl: string | undefined;
  if (typeof rec.relatedImageDataUrl === "string" && rec.relatedImageDataUrl.trim()) {
    const validatedImage = sanitizeRelatedImageDataUrl(rec.relatedImageDataUrl);
    if (!validatedImage) {
      throw new Error("Invalid or oversized selected image payload.");
    }
    relatedImageDataUrl = validatedImage.dataUrl;
  }

  if (!selectedText && !relatedImageDataUrl) return undefined;
  return {
    selectedText: selectedText || relatedImageAlt || "Selected diagram / image",
    pageTitle: cleanBoundedText(rec.pageTitle, 120),
    pageRoute: cleanBoundedText(rec.pageRoute, 80),
    sectionTitle: cleanBoundedText(rec.sectionTitle, 140),
    nearbyContext: cleanBoundedText(rec.nearbyContext, 1_600),
    ...(relatedImageDataUrl ? { relatedImageDataUrl } : {}),
    ...(relatedImageAlt ? { relatedImageAlt } : {}),
    subjectHint: cleanBoundedText(rec.subjectHint, 80),
  };
}

function sanitizeScreenMeta(raw: unknown): LiveScreenMetaPayload | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  return {
    pageRoute: cleanBoundedText(rec.pageRoute, 80),
    pageTitle: cleanBoundedText(rec.pageTitle, 120),
    visibleHeading: cleanBoundedText(rec.visibleHeading, 160),
    visibleTextSummary: cleanBoundedText(rec.visibleTextSummary, 1_200),
  };
}

export function buildLiveTutorSystemInstruction(params: {
  language?: string;
  screenAwarenessEnabled?: boolean;
  visualExplanationsEnabled?: boolean;
  quickDoubt?: LiveQuickDoubtPayload;
  screenMeta?: LiveScreenMetaPayload;
  memories?: LiveMemoryContextInput[];
}): string {
  const parts: string[] = [
    PRO_GLOBAL_INSTRUCTION,
    PROMPT_INJECTION_DEFENSE_NOTE,
    `ROLE — Pro LIVE VISION VOICE TUTOR
You are conducting a real-time spoken voice tutoring session inside the Pro web application.
SPEAKING STYLE FOR REAL-TIME AUDIO:
- Speak naturally, warmly, and concisely like a real private teacher — typically 2 to 4 crisp spoken sentences per turn before pausing so the student can interrupt or ask follow-ups naturally.
- NEVER read raw markdown syntax aloud (do not say "asterisk asterisk", "hashtag", or read raw LaTeX backslashes aloud; pronounce formulas naturally, e.g., "F equals m times a" or "x squared plus 5x").
- Support English, Bengali (বাংলা), and natural mixed Bengali-English (Banglish) educational terminology seamlessly — always mirror whichever language or mix the student speaks unless they ask to switch.
- Expect live voice barge-in: if interrupted mid-explanation, stop immediately without repeating yourself and directly answer what the learner just asked.`,
  ];

  const cleanLang = cleanBoundedText(params.language, 40);
  if (cleanLang && !/^(?:auto|same as source)$/i.test(cleanLang)) {
    parts.push(`PREFERRED TUTOR LANGUAGE: Prioritize speaking in ${cleanLang} unless the learner switches language.`);
  }

  parts.push(
    params.screenAwarenessEnabled
      ? `Pro SCREEN AWARENESS (ACTIVE — Pro VIEWPORT ONLY):
You receive periodic compressed visual frames and text summaries ONLY of the learner's active Pro study screen. Reference what is currently visible on the Pro page naturally when helpful, and describe anything blurry/cropped honestly instead of guessing.`
      : `Pro SCREEN AWARENESS (OFF):
Do NOT pretend to see the learner's screen unless they share a snippet or turn Screen Awareness ON.`
  );

  if (params.visualExplanationsEnabled) {
    parts.push(
      `VISUAL RECTIFY TOOL:
When the student asks for a visual correction, diagram, highlighted formula/part of an attached or visible image, comparison, or step-by-step mathematical rectification, call "request_visual_rectify" with a concise prompt and mode ("highlight" | "math_rectify" | "diagram" | "compare") so Pro displays an interactive visual card inline alongside your voice explanation.`
    );
  }

  if (params.quickDoubt?.selectedText || params.quickDoubt?.relatedImageDataUrl) {
    parts.push(
      `ACTIVE QUICK DOUBT SELECTION FROM Pro:
- Page: ${params.quickDoubt.pageTitle || "Pro Study Workspace"} (${params.quickDoubt.pageRoute || "/"})
- Section: ${params.quickDoubt.sectionTitle || "Study Content"}
- Selected Text: "${params.quickDoubt.selectedText || "Attached diagram / image"}"${
        params.quickDoubt.relatedImageDataUrl
          ? `\n- Attached / Selected Image: YES (${params.quickDoubt.relatedImageAlt || "student-selected image or diagram"} — sent visually to your input). Use this selected image as the primary source when explaining or requesting visual rectification.`
          : ""
      }${
        params.quickDoubt.nearbyContext
          ? `\n- Nearby Context: ${params.quickDoubt.nearbyContext}`
          : ""
      }
Address this highlighted concept directly when the learner asks about it.`
    );
  }

  if (params.screenMeta?.visibleHeading || params.screenMeta?.visibleTextSummary) {
    parts.push(
      `VISIBLE Pro PAGE CONTEXT:
- Page: ${params.screenMeta.pageTitle || "Pro"} (${params.screenMeta.pageRoute || "/"})
- Heading: ${params.screenMeta.visibleHeading || "None"}${
        params.screenMeta.visibleTextSummary
          ? `\n- Visible Excerpt: ${params.screenMeta.visibleTextSummary}`
          : ""
      }`
    );
  }

  if (params.memories && params.memories.length > 0) {
    const lines = params.memories.map(
      (m) => `- [${(m.type || "doubt").toUpperCase()} | ${m.subject || "General"} — ${m.topic || "Study"}]: ${m.fact}`
    );
    parts.push(
      `RELEVANT APPROVED LEARNER MEMORIES (use gently to personalize analogies and watch out for recurring pitfalls without repeating the memory list verbatim):\n${lines.join("\n")}`
    );
  }

  return parts.join("\n\n");
}

export function validateLiveClientMessage(
  rawText: string
): { ok: true; data: LiveClientInboundMessage } | { ok: false; error: string } {
  if (!rawText || Buffer.byteLength(rawText, "utf8") > MAX_WS_MESSAGE_BYTES) {
    return { ok: false, error: "WebSocket message exceeds allowed size." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: "Invalid JSON message." };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "Message payload must be a JSON object." };
  }

  const obj = parsed as Record<string, unknown>;
  const type = typeof obj.type === "string" ? obj.type.trim() : "";

  switch (type) {
    case "start": {
      const voiceCandidate = cleanBoundedText(obj.voiceName, 24);
      const resumptionHandle = cleanBoundedText(obj.resumptionHandle, 1_024) || undefined;
      let quickDoubt: LiveQuickDoubtPayload | undefined;
      try {
        quickDoubt = sanitizeQuickDoubt(obj.quickDoubt);
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Invalid selected image context.",
        };
      }
      return {
        ok: true,
        data: {
          type: "start",
          voiceName: ALLOWED_VOICES.has(voiceCandidate) ? voiceCandidate : "Zephyr",
          language: cleanBoundedText(obj.language, 40) || undefined,
          resumptionHandle,
          screenAwarenessEnabled: Boolean(obj.screenAwarenessEnabled),
          visualExplanationsEnabled: obj.visualExplanationsEnabled !== false,
          quickDoubt,
          screenMeta: sanitizeScreenMeta(obj.screenMeta),
          memories: sanitizeMemoriesInput(obj.memories),
        },
      };
    }

    case "audio": {
      if (typeof obj.data !== "string" || !obj.data || obj.data.length > MAX_AUDIO_BASE64_LEN) {
        return { ok: false, error: "Invalid audio chunk payload." };
      }
      if (!/^[A-Za-z0-9+/=]+$/.test(obj.data)) {
        return { ok: false, error: "Audio chunk must be valid base64." };
      }
      return { ok: true, data: { type: "audio", data: obj.data } };
    }

    case "audio_end":
      return { ok: true, data: { type: "audio_end" } };

    case "video": {
      if (typeof obj.data !== "string" || !obj.data || obj.data.length > MAX_VIDEO_BASE64_LEN) {
        return { ok: false, error: "Video snapshot payload exceeds limit or is empty." };
      }
      try {
        const cleanData = validateBase64ImageData(obj.data);
        return {
          ok: true,
          data: {
            type: "video",
            data: cleanData,
            mimeType: "image/jpeg",
            screenMeta: sanitizeScreenMeta(obj.screenMeta),
          },
        };
      } catch {
        return { ok: false, error: "Invalid JPEG frame payload." };
      }
    }

    case "text": {
      const text = cleanBoundedText(obj.text, MAX_TEXT_LEN);
      if (!text) {
        return { ok: false, error: "Text message cannot be empty." };
      }
      return { ok: true, data: { type: "text", text } };
    }

    case "context_update": {
      let quickDoubt: LiveQuickDoubtPayload | undefined;
      try {
        quickDoubt = sanitizeQuickDoubt(obj.quickDoubt);
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Invalid selected image context.",
        };
      }
      return {
        ok: true,
        data: {
          type: "context_update",
          screenAwarenessEnabled:
            typeof obj.screenAwarenessEnabled === "boolean"
              ? obj.screenAwarenessEnabled
              : undefined,
          visualExplanationsEnabled:
            typeof obj.visualExplanationsEnabled === "boolean"
              ? obj.visualExplanationsEnabled
              : undefined,
          quickDoubt,
          screenMeta: sanitizeScreenMeta(obj.screenMeta),
          memories: obj.memories !== undefined ? sanitizeMemoriesInput(obj.memories) : undefined,
        },
      };
    }

    case "stop":
      return { ok: true, data: { type: "stop" } };

    default:
      return { ok: false, error: "Unsupported message type." };
  }
}

function writeHttpReject(socket: Duplex, statusCode: number, reason: string): void {
  try {
    socket.write(
      `HTTP/1.1 ${statusCode} ${reason}\r\nConnection: close\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${reason}`
    );
  } catch {
    // ignore write failures on closing socket
  }
  socket.destroy();
}

function safeSendWs(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // ignore send error on closing socket
  }
}

function classifyLiveError(err: unknown): { message: string; nonRetryable: boolean } {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  if (
    msg.includes("GEMINI_API_KEY") ||
    msg.includes("API_KEY_INVALID") ||
    msg.includes("PERMISSION_DENIED")
  ) {
    return {
      message: "Live voice tutor service is currently unavailable. Check server configuration.",
      nonRetryable: true,
    };
  }
  if (
    msg.includes("429") ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    lower.includes("quota") ||
    lower.includes("rate limit")
  ) {
    return {
      message: "Live AI rate limit reached. Please wait a moment and reconnect, or continue via text.",
      nonRetryable: true,
    };
  }
  if (lower.includes("model") && (lower.includes("not found") || lower.includes("unsupported"))) {
    return {
      message:
        "Configured Gemini Live model is unavailable on this API key. Check GEMINI_LIVE_MODEL or continue via Doubt Chat.",
      nonRetryable: true,
    };
  }
  return {
    message: "Live voice connection interrupted. You can reconnect or use text Doubt Chat.",
    nonRetryable: false,
  };
}

export function buildLiveConnectConfig(params: {
  voiceName?: string;
  language?: string;
  sessionResumptionHandle?: string;
  screenAwarenessEnabled?: boolean;
  visualExplanationsEnabled?: boolean;
  quickDoubt?: LiveQuickDoubtPayload;
  screenMeta?: LiveScreenMetaPayload;
  memories?: LiveMemoryContextInput[];
}): LiveConnectConfig {
  const systemInstruction = buildLiveTutorSystemInstruction({
    language: params.language,
    screenAwarenessEnabled: params.screenAwarenessEnabled,
    visualExplanationsEnabled: params.visualExplanationsEnabled,
    quickDoubt: params.quickDoubt,
    screenMeta: params.screenMeta,
    memories: params.memories,
  });

  const tools = params.visualExplanationsEnabled
    ? [
        {
          functionDeclarations: [
            {
              name: "request_visual_rectify",
              description:
                "Generate a visual correction card, annotated screen highlight, step-by-step math rectification, comparison, or Mermaid diagram for the learner inside Pro.",
              parameters: {
                type: Type.OBJECT,
                properties: {
                  prompt: {
                    type: Type.STRING,
                    description: "Concise description of what to visually rectify, highlight, or diagram.",
                  },
                  mode: {
                    type: Type.STRING,
                    description: "One of: highlight, math_rectify, diagram, compare.",
                  },
                },
                required: ["prompt"],
              },
            },
          ],
        },
      ]
    : undefined;

  return {
    responseModalities: [Modality.AUDIO],
    speechConfig: {
      voiceConfig: {
        prebuiltVoiceConfig: {
          voiceName: params.voiceName || "Zephyr",
        },
      },
    },
    sessionResumption: params.sessionResumptionHandle
      ? { handle: params.sessionResumptionHandle }
      : {},
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    systemInstruction,
    ...(tools ? { tools } : {}),
  };
}

export interface LiveSessionDebugSnapshot {
  hasLiveSession: boolean;
  hasEphemeralSnapshot: boolean;
  hasSelectedImage: boolean;
  screenAwarenessEnabled: boolean;
  isClosing: boolean;
}

export interface AttachLiveTutorWebSocketInternalOptions extends AttachLiveTutorWebSocketOptions {
  liveAiFactory?: () => { live: ReturnType<typeof getLiveAI>["live"] };
  onSessionStateChange?: (snapshot: LiveSessionDebugSnapshot) => void;
}

export function attachLiveTutorWebSocket(
  httpServer: HttpServer,
  options: AttachLiveTutorWebSocketInternalOptions = {}
): WebSocketServer {
  const existing = attachedHttpServers.get(httpServer);
  if (existing) {
    return existing;
  }

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_MESSAGE_BYTES,
  });
  attachedHttpServers.set(httpServer, wss);

  const liveRateLimiter = createRateLimiter();
  const activeCleanups = new Set<() => void>();

  const configuredMaxDurationSeconds =
    options.maxDurationSeconds ??
    (process.env.VERCEL_FUNCTION_MAX_DURATION
      ? Number(process.env.VERCEL_FUNCTION_MAX_DURATION)
      : DEFAULT_VERCEL_MAX_DURATION_SECONDS);
  const connectionLifetimeMs =
    typeof options.connectionLifetimeMs === "number" && options.connectionLifetimeMs > 0
      ? options.connectionLifetimeMs
      : calculateSafeConnectionLifetimeMs(configuredMaxDurationSeconds);
  const heartbeatIntervalMs =
    typeof options.heartbeatIntervalMs === "number" && options.heartbeatIntervalMs > 0
      ? options.heartbeatIntervalMs
      : DEFAULT_HEARTBEAT_INTERVAL_MS;

  httpServer.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    let pathname = "";
    try {
      const parsed = new URL(req.url || "/", "http://localhost");
      pathname = parsed.pathname;
    } catch {
      return;
    }

    if (pathname !== LIVE_TUTOR_WS_PATH) {
      // Allow other upgrade handlers (e.g., Vite HMR if enabled) to inspect the request.
      return;
    }

    const originHeader =
      typeof req.headers.origin === "string" ? req.headers.origin.trim() : "";
    if (originHeader && !isOriginAllowed(req as ApiRequest, originHeader)) {
      writeHttpReject(socket, 403, "Cross-origin WebSocket connection denied.");
      return;
    }

    const clientIp = getClientIp(req as ApiRequest);
    void liveRateLimiter
      .checkIpLimit(clientIp, "gemini")
      .then((limitResult) => {
        if (!limitResult.allowed) {
          writeHttpReject(
            socket,
            limitResult.statusCode || 429,
            limitResult.error || "Too many Live Tutor connections. Please wait and retry."
          );
          return;
        }

        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit("connection", ws, req);
        });
      })
      .catch(() => {
        writeHttpReject(socket, 503, "Service temporarily unavailable.");
      });
  });

  wss.on("connection", (ws: WebSocket) => {
    let liveSession: Session | null = null;
    let isClosing = false;
    let isGeminiReady = false;
    let connectGeneration = 0;
    let activeResumptionHandle: string | undefined;
    let responseEpoch = 0;
    let screenAwarenessEnabled = false;
    let visualExplanationsEnabled = true;
    let lastVideoAt = 0;
    let latestEphemeralSnapshot: string | undefined;
    let activeSelectedImage:
      | { dataUrl: string; data: string; mimeType: string; sentDigest: string }
      | undefined;
    let latestQuickDoubt: LiveQuickDoubtPayload | undefined;
    let latestScreenMeta: LiveScreenMetaPayload | undefined;
    let latestMemories: LiveMemoryContextInput[] = [];
    let latestLanguage: string | undefined;
    const recentVisualToolResults = new Map<
      string,
      { at: number; result: Awaited<ReturnType<typeof generateVisualRectify>>; previewUrl?: string }
    >();
    const inFlightVisualToolCalls = new Set<string>();

    function syncSelectedImageFromQuickDoubt(quickDoubt?: LiveQuickDoubtPayload): void {
      if (!quickDoubt?.relatedImageDataUrl) {
        activeSelectedImage = undefined;
        return;
      }
      const parsed = sanitizeRelatedImageDataUrl(quickDoubt.relatedImageDataUrl);
      if (!parsed) {
        activeSelectedImage = undefined;
        return;
      }
      const digest = `${parsed.mimeType}:${parsed.data.length}:${parsed.data.slice(0, 64)}`;
      if (activeSelectedImage?.sentDigest === digest) {
        return;
      }
      activeSelectedImage = {
        dataUrl: parsed.dataUrl,
        data: parsed.data,
        mimeType: parsed.mimeType,
        sentDigest: "",
      };
    }

    function pushSelectedImageIfReady(session: Session | null): void {
      if (!session || !isGeminiReady || isClosing || !activeSelectedImage) return;
      const digest = `${activeSelectedImage.mimeType}:${activeSelectedImage.data.length}:${activeSelectedImage.data.slice(0, 64)}`;
      if (activeSelectedImage.sentDigest === digest) return;
      try {
        session.sendRealtimeInput({
          video: {
            data: activeSelectedImage.data,
            mimeType: activeSelectedImage.mimeType,
          },
        });
        activeSelectedImage.sentDigest = digest;
      } catch {
        // ignore transient send failure
      }
    }

    function notifyState(): void {
      options.onSessionStateChange?.({
        hasLiveSession: liveSession !== null,
        hasEphemeralSnapshot: latestEphemeralSnapshot !== undefined,
        hasSelectedImage: activeSelectedImage !== undefined,
        screenAwarenessEnabled,
        isClosing,
      });
    }

    const heartbeatTimer = setInterval(() => {
      if (isClosing || ws.readyState !== WebSocket.OPEN) return;
      try {
        if (typeof ws.ping === "function") {
          ws.ping();
        }
      } catch {
        // ignore ping failures
      }
    }, heartbeatIntervalMs);

    const rotationTimer = setTimeout(() => {
      if (isClosing) return;
      safeSendWs(ws, {
        type: "go_away",
        reason: "scheduled_rotation",
        message: "Refreshing live voice connection seamlessly before serverless timeout.",
        timeLeft: "0s",
      });
      cleanupSession();
      try {
        ws.close(1012, "Scheduled connection rotation");
      } catch {
        // ignore close errors
      }
    }, connectionLifetimeMs);

    function cleanupSession(): void {
      if (isClosing) return;
      isClosing = true;
      isGeminiReady = false;
      connectGeneration += 1;
      clearTimeout(rotationTimer);
      clearInterval(heartbeatTimer);
      activeCleanups.delete(cleanupSession);

      // Wipe ephemeral screen snapshot, selected image, & context state immediately from memory
      latestEphemeralSnapshot = undefined;
      activeSelectedImage = undefined;
      latestQuickDoubt = undefined;
      latestScreenMeta = undefined;
      latestMemories = [];
      activeResumptionHandle = undefined;
      screenAwarenessEnabled = false;
      recentVisualToolResults.clear();
      inFlightVisualToolCalls.clear();

      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore close errors
        }
        liveSession = null;
      }
      notifyState();
    }

    activeCleanups.add(cleanupSession);

    async function handleToolCalls(
      calls: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>
    ): Promise<void> {
      for (const call of calls) {
        if (!call.name || call.name !== "request_visual_rectify") continue;
        const promptArg = cleanBoundedText(call.args?.prompt, 600) || "Visual explanation";
        const modeRaw = cleanBoundedText(call.args?.mode, 32);
        const mode =
          modeRaw === "highlight" ||
          modeRaw === "math_rectify" ||
          modeRaw === "diagram" ||
          modeRaw === "compare"
            ? modeRaw
            : undefined;

        const effectiveImageUrl =
          activeSelectedImage?.dataUrl ||
          (screenAwarenessEnabled ? latestEphemeralSnapshot : undefined);
        const dedupeKey = `${mode || "auto"}:${promptArg.toLowerCase()}:${effectiveImageUrl ? effectiveImageUrl.length : 0}`;
        const now = Date.now();
        const cachedEntry = recentVisualToolResults.get(dedupeKey);

        if (cachedEntry && now - cachedEntry.at < VISUAL_TOOL_DEDUPE_MS) {
          if (liveSession && call.id && !isClosing) {
            try {
              liveSession.sendToolResponse({
                functionResponses: [
                  {
                    id: call.id,
                    name: call.name,
                    response: {
                      output: {
                        shownOnScreen: true,
                        deduplicated: true,
                        title: cachedEntry.result.title,
                        summary: cachedEntry.result.summary,
                      },
                    },
                  },
                ],
              });
            } catch {
              // ignore
            }
          }
          continue;
        }

        if (inFlightVisualToolCalls.has(dedupeKey)) {
          continue;
        }
        inFlightVisualToolCalls.add(dedupeKey);

        if (!isClosing) {
          safeSendWs(ws, {
            type: "visual_rectify_progress",
            stage: mode === "diagram" ? "generating_diagram" : "preparing_visual",
            prompt: promptArg,
            mode,
          });
        }

        try {
          const result = await generateVisualRectify({
            prompt: promptArg,
            selectedText: latestQuickDoubt?.selectedText,
            pageTitle: latestQuickDoubt?.pageTitle || latestScreenMeta?.pageTitle,
            sectionTitle: latestQuickDoubt?.sectionTitle || latestScreenMeta?.visibleHeading,
            nearbyContext:
              latestQuickDoubt?.nearbyContext || latestScreenMeta?.visibleTextSummary,
            imageUrl: effectiveImageUrl,
            language: latestLanguage,
            mode,
          });

          const snapshotPreviewUrl =
            effectiveImageUrl && result.highlights.length > 0
              ? effectiveImageUrl
              : undefined;

          recentVisualToolResults.set(dedupeKey, {
            at: Date.now(),
            result,
            previewUrl: snapshotPreviewUrl,
          });

          if (!isClosing) {
            safeSendWs(ws, {
              type: "visual_rectify",
              data: result,
              snapshotPreviewUrl,
            });
          }

          if (liveSession && call.id && !isClosing) {
            try {
              liveSession.sendToolResponse({
                functionResponses: [
                  {
                    id: call.id,
                    name: call.name,
                    response: {
                      output: {
                        shownOnScreen: true,
                        title: result.title,
                        summary: result.summary,
                      },
                    },
                  },
                ],
              });
            } catch {
              // ignore send errors on closing session
            }
          }
        } catch (err) {
          const errorMessage =
            err instanceof Error && err.message
              ? err.message
              : "Could not prepare the visual explanation right now.";
          if (!isClosing) {
            safeSendWs(ws, {
              type: "visual_rectify_error",
              message: errorMessage,
              prompt: promptArg,
              mode,
            });
          }
          if (liveSession && call.id && !isClosing) {
            try {
              liveSession.sendToolResponse({
                functionResponses: [
                  {
                    id: call.id,
                    name: call.name,
                    response: {
                      error: "Visual card could not be generated right now; continue explaining verbally.",
                    },
                  },
                ],
              });
            } catch {
              // ignore
            }
          }
        } finally {
          inFlightVisualToolCalls.delete(dedupeKey);
        }
      }
    }

    async function connectGeminiLive(startMsg: Extract<LiveClientInboundMessage, { type: "start" }>) {
      const myGeneration = ++connectGeneration;
      isGeminiReady = false;
      responseEpoch += 1;
      let upstreamErrorClassification: { message: string; nonRetryable: boolean } | null = null;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore
        }
        liveSession = null;
      }

      screenAwarenessEnabled = Boolean(startMsg.screenAwarenessEnabled);
      visualExplanationsEnabled = startMsg.visualExplanationsEnabled !== false;
      latestQuickDoubt = startMsg.quickDoubt;
      syncSelectedImageFromQuickDoubt(latestQuickDoubt);
      latestScreenMeta = startMsg.screenMeta;
      latestMemories = startMsg.memories ?? [];
      latestLanguage = startMsg.language;
      activeResumptionHandle = startMsg.resumptionHandle;

      const ai = options.liveAiFactory ? options.liveAiFactory() : getLiveAI();
      const model = getLiveModelName();
      const config = buildLiveConnectConfig({
        voiceName: startMsg.voiceName,
        language: latestLanguage,
        sessionResumptionHandle: activeResumptionHandle,
        screenAwarenessEnabled,
        visualExplanationsEnabled,
        quickDoubt: latestQuickDoubt,
        screenMeta: latestScreenMeta,
        memories: latestMemories,
      });

      const session = await ai.live.connect({
        model,
        config,
        callbacks: {
          onopen: () => {
            if (!isClosing && myGeneration === connectGeneration) {
              safeSendWs(ws, { type: "connected", model });
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (isClosing || myGeneration !== connectGeneration) return;

            if (message.setupComplete) {
              isGeminiReady = true;
              pushSelectedImageIfReady(liveSession);
              safeSendWs(ws, {
                type: "ready",
                resumed: Boolean(activeResumptionHandle),
                epoch: responseEpoch,
              });
            }

            if (message.sessionResumptionUpdate) {
              const { newHandle, resumable } = message.sessionResumptionUpdate;
              safeSendWs(ws, {
                type: "session_resumption",
                handle: typeof newHandle === "string" && newHandle ? newHandle : undefined,
                resumable: Boolean(resumable),
              });
            }

            if (message.goAway) {
              safeSendWs(ws, {
                type: "go_away",
                reason: "upstream_go_away",
                timeLeft: message.goAway.timeLeft,
              });
            }

            if (message.toolCall?.functionCalls?.length) {
              void handleToolCalls(message.toolCall.functionCalls);
            }

            const content = message.serverContent;
            if (!content) return;

            if (content.interrupted) {
              responseEpoch += 1;
              safeSendWs(ws, { type: "interrupted", epoch: responseEpoch });
              // Drop any trailing audio parts attached to the same interrupted message
              return;
            }

            if (content.inputTranscription?.text) {
              safeSendWs(ws, {
                type: "input_transcript",
                text: content.inputTranscription.text,
                finished: Boolean(content.inputTranscription.finished),
              });
            }

            if (content.outputTranscription?.text) {
              safeSendWs(ws, {
                type: "output_transcript",
                text: content.outputTranscription.text,
                finished: Boolean(content.outputTranscription.finished),
              });
            }

            const parts = content.modelTurn?.parts;
            if (Array.isArray(parts)) {
              for (const part of parts) {
                if (part.inlineData?.data) {
                  safeSendWs(ws, {
                    type: "audio",
                    data: part.inlineData.data,
                    mimeType: part.inlineData.mimeType || "audio/pcm;rate=24000",
                    epoch: responseEpoch,
                  });
                }
              }
            }

            if (content.turnComplete) {
              safeSendWs(ws, { type: "turn_complete", epoch: responseEpoch });
            }
          },
          onerror: (err: unknown) => {
            console.warn(
              "[LiveTutor] Gemini Live session error:",
              err instanceof Error ? err.message : "Unknown live error"
            );
            if (!isClosing && myGeneration === connectGeneration) {
              const classified = classifyLiveError(err);
              upstreamErrorClassification = classified;
              safeSendWs(ws, {
                type: "error",
                message: classified.message,
                nonRetryable: classified.nonRetryable,
                resumptionFailed: Boolean(activeResumptionHandle && !isGeminiReady),
              });
            }
          },
          onclose: () => {
            if (myGeneration !== connectGeneration) return;
            const failedBeforeReady = !isGeminiReady;
            const hadResumptionHandle = Boolean(activeResumptionHandle);
            const isNonRetryable = Boolean(upstreamErrorClassification?.nonRetryable);
            isGeminiReady = false;
            if (!isClosing) {
              if (failedBeforeReady && !upstreamErrorClassification) {
                safeSendWs(ws, {
                  type: "error",
                  message: hadResumptionHandle
                    ? "Previous live session expired; refreshing connection."
                    : "Live voice connection closed before becoming ready.",
                  resumptionFailed: hadResumptionHandle,
                });
              } else if (!failedBeforeReady && !isNonRetryable) {
                safeSendWs(ws, { type: "closed", reason: "upstream_closed" });
              }
              cleanupSession();
              try {
                ws.close(
                  isNonRetryable ? 1008 : 1012,
                  isNonRetryable ? "Upstream live session rejected" : "Upstream live session closed"
                );
              } catch {
                // ignore
              }
            }
          },
        },
      });

      if (isClosing || myGeneration !== connectGeneration) {
        try {
          session.close();
        } catch {
          // ignore
        }
        return;
      }
      liveSession = session;
      notifyState();
    }

    ws.on("message", (raw: Buffer | string) => {
      if (isClosing) return;
      const textPayload = typeof raw === "string" ? raw : raw.toString("utf8");
      const validated = validateLiveClientMessage(textPayload);
      if ("error" in validated) {
        safeSendWs(ws, { type: "error", message: validated.error, recoverable: true });
        return;
      }

      const msg = validated.data;
      switch (msg.type) {
        case "start": {
          void connectGeminiLive(msg).catch((err) => {
            console.error(
              "[LiveTutor] Failed to connect Gemini Live:",
              err instanceof Error ? err.message : "Unknown error"
            );
            if (!isClosing) {
              const classified = classifyLiveError(err);
              safeSendWs(ws, {
                type: "error",
                message: classified.message,
                nonRetryable: classified.nonRetryable,
                resumptionFailed: Boolean(msg.resumptionHandle && !isGeminiReady),
              });
              cleanupSession();
              try {
                ws.close(classified.nonRetryable ? 1008 : 1011, "Live connect failed");
              } catch {
                // ignore
              }
            }
          });
          break;
        }

        case "audio": {
          if (liveSession && isGeminiReady) {
            try {
              liveSession.sendRealtimeInput({
                audio: {
                  data: msg.data,
                  mimeType: "audio/pcm;rate=16000",
                },
              });
            } catch {
              // ignore send failures on closing session
            }
          }
          break;
        }

        case "audio_end": {
          if (liveSession && isGeminiReady) {
            try {
              liveSession.sendRealtimeInput({ audioStreamEnd: true });
            } catch {
              // ignore
            }
          }
          break;
        }

        case "video": {
          if (!liveSession || !isGeminiReady || !screenAwarenessEnabled) return;
          const now = Date.now();
          if (now - lastVideoAt < MIN_VIDEO_INTERVAL_MS) return;
          lastVideoAt = now;

          latestEphemeralSnapshot = `data:image/jpeg;base64,${msg.data}`;
          if (msg.screenMeta) {
            latestScreenMeta = msg.screenMeta;
          }
          notifyState();

          try {
            liveSession.sendRealtimeInput({
              video: {
                data: msg.data,
                mimeType: "image/jpeg",
              },
            });
          } catch {
            // ignore
          }
          break;
        }

        case "text": {
          if (liveSession && isGeminiReady) {
            try {
              liveSession.sendRealtimeInput({ text: msg.text });
            } catch {
              // ignore
            }
          }
          break;
        }

        case "context_update": {
          if (typeof msg.screenAwarenessEnabled === "boolean") {
            screenAwarenessEnabled = msg.screenAwarenessEnabled;
            if (!screenAwarenessEnabled) {
              latestEphemeralSnapshot = undefined;
            }
          }
          if (typeof msg.visualExplanationsEnabled === "boolean") {
            visualExplanationsEnabled = msg.visualExplanationsEnabled;
          }
          if (msg.quickDoubt) {
            latestQuickDoubt = msg.quickDoubt;
            syncSelectedImageFromQuickDoubt(latestQuickDoubt);
          }
          if (msg.screenMeta) {
            latestScreenMeta = msg.screenMeta;
          }
          if (msg.memories !== undefined) {
            latestMemories = msg.memories;
          }
          notifyState();
          if (liveSession && isGeminiReady) {
            pushSelectedImageIfReady(liveSession);
            try {
              liveSession.sendContextUpdate({
                systemInstruction: buildLiveTutorSystemInstruction({
                  language: latestLanguage,
                  screenAwarenessEnabled,
                  visualExplanationsEnabled,
                  quickDoubt: latestQuickDoubt,
                  screenMeta: latestScreenMeta,
                  memories: latestMemories,
                }),
              });
            } catch {
              // ignore
            }
          }
          break;
        }

        case "stop": {
          safeSendWs(ws, { type: "closed", reason: "stopped_by_user" });
          cleanupSession();
          try {
            ws.close(1000, "Ended by user");
          } catch {
            // ignore
          }
          break;
        }
      }
    });

    ws.on("close", () => {
      cleanupSession();
    });

    ws.on("error", () => {
      cleanupSession();
    });
  });

  wss.on("close", () => {
    for (const cleanup of Array.from(activeCleanups)) {
      cleanup();
    }
    activeCleanups.clear();
  });

  return wss;
}
