import { createHash } from "node:crypto";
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
  parseDataUrl,
  validateBase64ImageData,
} from "./gemini.ts";
import { PRO_GLOBAL_INSTRUCTION, PROMPT_INJECTION_DEFENSE_NOTE } from "./ai/systemInstruction.ts";
import { getClientIp, isOriginAllowed, type ApiRequest } from "./httpUtils.ts";
import { createRateLimiter } from "./rateLimiter.ts";

export const LIVE_TUTOR_WS_PATH = "/api/live-tutor";
export const MAX_WS_MESSAGE_BYTES = 512 * 1024; // 512 KB per WS frame
export const HOBBY_PLAN_MAX_DURATION_SECONDS = 300;
export const DEFAULT_VERCEL_MAX_DURATION_SECONDS = 300;
export const MAX_LIVE_ATTACHMENTS = 5;
export const MAX_LIVE_ATTACHMENTS_TOTAL_CHARS = 1_800_000;
const MAX_AUDIO_BASE64_LEN = 128 * 1024;
const MAX_VIDEO_BASE64_LEN = 420 * 1024;
const MAX_QUICK_DOUBT_IMAGE_URL_LEN = 360 * 1024;
const MAX_TEXT_LEN = 4_000;
const MIN_VIDEO_INTERVAL_MS = 900;
const MIN_ATTACHMENT_PUSH_INTERVAL_MS = 250;
const VISUAL_TOOL_DEDUPE_MS = 6_000;
const MAX_VISUAL_TOOL_CACHE_ENTRIES = 64;
const DEFAULT_HEARTBEAT_INTERVAL_MS = 25_000;

export function computeImageDigest(mimeType: string, base64Data: string): string {
  return createHash("sha256").update(`${mimeType}\0`).update(base64Data).digest("hex");
}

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

export interface LiveAttachmentMetaPayload {
  id: string;
  alt?: string;
}

export interface LiveQuickDoubtPayload {
  selectedText?: string;
  pageTitle?: string;
  pageRoute?: string;
  sectionTitle?: string;
  nearbyContext?: string;
  relatedImageDataUrl?: string;
  relatedImageAlt?: string;
  attachmentsMeta?: LiveAttachmentMetaPayload[];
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
      quickDoubt?: LiveQuickDoubtPayload | null;
      screenMeta?: LiveScreenMetaPayload | null;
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
      type: "attachment_upsert";
      id: string;
      alt?: string;
      dataUrl: string;
      replaceAll?: boolean;
    }
  | {
      type: "attachment_remove";
      id: string;
    }
  | {
      type: "attachment_clear";
    }
  | {
      type: "text";
      text: string;
    }
  | {
      type: "context_update";
      screenAwarenessEnabled?: boolean;
      visualExplanationsEnabled?: boolean;
      quickDoubt?: LiveQuickDoubtPayload | null;
      screenMeta?: LiveScreenMetaPayload | null;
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

function sanitizeAttachmentsMeta(raw: unknown): LiveAttachmentMetaPayload[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: LiveAttachmentMetaPayload[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, MAX_LIVE_ATTACHMENTS)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const id = cleanBoundedText(rec.id, 80);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const alt = cleanBoundedText(rec.alt, 220);
    out.push({ id, ...(alt ? { alt } : {}) });
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeQuickDoubt(raw: unknown): LiveQuickDoubtPayload | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  const selectedText = cleanBoundedText(rec.selectedText, 1_400);
  const relatedImageAlt = cleanBoundedText(rec.relatedImageAlt, 180);
  const attachmentsMeta = sanitizeAttachmentsMeta(rec.attachmentsMeta);
  let relatedImageDataUrl: string | undefined;
  if (typeof rec.relatedImageDataUrl === "string" && rec.relatedImageDataUrl.trim()) {
    const validatedImage = sanitizeRelatedImageDataUrl(rec.relatedImageDataUrl);
    if (!validatedImage) {
      throw new Error("Invalid or oversized selected image payload.");
    }
    relatedImageDataUrl = validatedImage.dataUrl;
  }

  if (!selectedText && !relatedImageDataUrl && !attachmentsMeta?.length) return undefined;
  return {
    selectedText: selectedText || relatedImageAlt || "Selected diagram / image",
    pageTitle: cleanBoundedText(rec.pageTitle, 120),
    pageRoute: cleanBoundedText(rec.pageRoute, 80),
    sectionTitle: cleanBoundedText(rec.sectionTitle, 140),
    nearbyContext: cleanBoundedText(rec.nearbyContext, 1_600),
    ...(relatedImageDataUrl ? { relatedImageDataUrl } : {}),
    ...(relatedImageAlt ? { relatedImageAlt } : {}),
    ...(attachmentsMeta ? { attachmentsMeta } : {}),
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
  quickDoubt?: LiveQuickDoubtPayload | null;
  screenMeta?: LiveScreenMetaPayload | null;
  memories?: LiveMemoryContextInput[];
  attachmentsMeta?: LiveAttachmentMetaPayload[];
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

  const effectiveAttachmentsMeta =
    params.attachmentsMeta && params.attachmentsMeta.length > 0
      ? params.attachmentsMeta
      : params.quickDoubt?.attachmentsMeta && params.quickDoubt.attachmentsMeta.length > 0
        ? params.quickDoubt.attachmentsMeta
        : params.quickDoubt?.relatedImageDataUrl
          ? [{ id: "primary", alt: params.quickDoubt.relatedImageAlt || "student-selected image or diagram" }]
          : [];

  if (
    params.quickDoubt?.selectedText ||
    params.quickDoubt?.relatedImageDataUrl ||
    effectiveAttachmentsMeta.length > 0
  ) {
    const attachmentSummary =
      effectiveAttachmentsMeta.length > 0
        ? `\n- Attached / Selected Images (${effectiveAttachmentsMeta.length}, sent visually in order):\n${effectiveAttachmentsMeta
            .map((a, idx) => `  * Image ${idx + 1} (id: ${a.id})${a.alt ? ` — ${a.alt}` : ""}`)
            .join("\n")}\n  Reference ALL relevant attached images accurately when explaining or requesting visual rectification.`
        : "";
    parts.push(
      `ACTIVE QUICK DOUBT SELECTION FROM Pro:
- Page: ${params.quickDoubt?.pageTitle || "Pro Study Workspace"} (${params.quickDoubt?.pageRoute || "/"})
- Section: ${params.quickDoubt?.sectionTitle || "Study Content"}
- Selected Text: "${params.quickDoubt?.selectedText || "Attached diagram / image"}"${attachmentSummary}${
        params.quickDoubt?.nearbyContext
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

    case "attachment_upsert": {
      const id = cleanBoundedText(obj.id, 80);
      if (!id) {
        return { ok: false, error: "Attachment id is required." };
      }
      const alt = cleanBoundedText(obj.alt, 220) || undefined;
      const validatedImage = sanitizeRelatedImageDataUrl(obj.dataUrl);
      if (!validatedImage) {
        return { ok: false, error: "Invalid or oversized attachment image payload." };
      }
      return {
        ok: true,
        data: {
          type: "attachment_upsert",
          id,
          ...(alt ? { alt } : {}),
          dataUrl: validatedImage.dataUrl,
          replaceAll: Boolean(obj.replaceAll),
        },
      };
    }

    case "attachment_remove": {
      const id = cleanBoundedText(obj.id, 80);
      if (!id) {
        return { ok: false, error: "Attachment id is required." };
      }
      return { ok: true, data: { type: "attachment_remove", id } };
    }

    case "attachment_clear":
      return { ok: true, data: { type: "attachment_clear" } };

    case "text": {
      const text = cleanBoundedText(obj.text, MAX_TEXT_LEN);
      if (!text) {
        return { ok: false, error: "Text message cannot be empty." };
      }
      return { ok: true, data: { type: "text", text } };
    }

    case "context_update": {
      const hasQuickDoubtKey = Object.prototype.hasOwnProperty.call(obj, "quickDoubt");
      const hasScreenMetaKey = Object.prototype.hasOwnProperty.call(obj, "screenMeta");

      let quickDoubt: LiveQuickDoubtPayload | null | undefined;
      if (hasQuickDoubtKey && obj.quickDoubt === null) {
        quickDoubt = null;
      } else if (hasQuickDoubtKey && obj.quickDoubt !== undefined) {
        try {
          quickDoubt = sanitizeQuickDoubt(obj.quickDoubt);
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : "Invalid selected image context.",
          };
        }
      }

      const screenMeta: LiveScreenMetaPayload | null | undefined =
        hasScreenMetaKey && obj.screenMeta === null
          ? null
          : hasScreenMetaKey && obj.screenMeta !== undefined
            ? sanitizeScreenMeta(obj.screenMeta)
            : undefined;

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
          ...(hasQuickDoubtKey ? { quickDoubt } : {}),
          ...(hasScreenMetaKey ? { screenMeta } : {}),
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
  quickDoubt?: LiveQuickDoubtPayload | null;
  screenMeta?: LiveScreenMetaPayload | null;
  memories?: LiveMemoryContextInput[];
  attachmentsMeta?: LiveAttachmentMetaPayload[];
}): LiveConnectConfig {
  const systemInstruction = buildLiveTutorSystemInstruction({
    language: params.language,
    screenAwarenessEnabled: params.screenAwarenessEnabled,
    visualExplanationsEnabled: params.visualExplanationsEnabled,
    quickDoubt: params.quickDoubt,
    screenMeta: params.screenMeta,
    memories: params.memories,
    attachmentsMeta: params.attachmentsMeta,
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
  attachmentCount: number;
  attachmentIds: string[];
  hasQuickDoubt: boolean;
  hasScreenMeta: boolean;
  screenAwarenessEnabled: boolean;
  visualExplanationsEnabled: boolean;
  declaredVisualToolEnabled: boolean;
  isClosing: boolean;
}

export interface AttachLiveTutorWebSocketInternalOptions extends AttachLiveTutorWebSocketOptions {
  liveAiFactory?: () => { live: ReturnType<typeof getLiveAI>["live"] };
  visualRectifyGenerator?: typeof generateVisualRectify;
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
    let declaredVisualToolEnabled = true;
    let lastVideoAt = 0;
    let latestEphemeralSnapshot: string | undefined;
    interface StoredLiveAttachment {
      id: string;
      alt?: string;
      dataUrl: string;
      data: string;
      mimeType: string;
      digest: string;
      sentDigest: string;
    }
    let activeAttachments: StoredLiveAttachment[] = [];
    let attachmentPushTimer: ReturnType<typeof setTimeout> | null = null;
    let lastAttachmentPushAt = 0;
    let latestQuickDoubt: LiveQuickDoubtPayload | undefined;
    let latestScreenMeta: LiveScreenMetaPayload | undefined;
    let latestMemories: LiveMemoryContextInput[] = [];
    let latestLanguage: string | undefined;

    type VisualRectifySuccessOutcome = {
      ok: true;
      result: Awaited<ReturnType<typeof generateVisualRectify>>;
      snapshotPreviewUrl?: string;
      attachmentIds: string[];
      attachmentsMeta: LiveAttachmentMetaPayload[];
      usedScreenSnapshot: boolean;
    };
    type VisualRectifyErrorOutcome = {
      ok: false;
      errorMessage: string;
      attachmentIds: string[];
      attachmentsMeta: LiveAttachmentMetaPayload[];
      usedScreenSnapshot: boolean;
    };
    type VisualToolOutcome = VisualRectifySuccessOutcome | VisualRectifyErrorOutcome;

    const recentVisualToolResults = new Map<
      string,
      { at: number; outcome: VisualRectifySuccessOutcome }
    >();
    const inFlightVisualToolCalls = new Map<string, Promise<VisualToolOutcome>>();
    const runVisualRectify = options.visualRectifyGenerator ?? generateVisualRectify;

    function getAttachmentsMeta(): LiveAttachmentMetaPayload[] {
      return activeAttachments.map((att) => ({
        id: att.id,
        ...(att.alt ? { alt: att.alt } : {}),
      }));
    }

    function sendAttachmentsSynced(): void {
      safeSendWs(ws, {
        type: "attachments_synced",
        ids: activeAttachments.map((a) => a.id),
        count: activeAttachments.length,
      });
    }

    function clearAttachmentPushTimer(): void {
      if (attachmentPushTimer) {
        clearTimeout(attachmentPushTimer);
        attachmentPushTimer = null;
      }
    }

    function sendContextInstructionUpdate(): void {
      if (!liveSession || !isGeminiReady || isClosing) return;
      try {
        liveSession.sendContextUpdate({
          systemInstruction: buildLiveTutorSystemInstruction({
            language: latestLanguage,
            screenAwarenessEnabled,
            visualExplanationsEnabled,
            quickDoubt: latestQuickDoubt,
            screenMeta: latestScreenMeta,
            memories: latestMemories,
            attachmentsMeta: getAttachmentsMeta(),
          }),
        });
      } catch {
        // ignore transient context update failure
      }
    }

    function upsertActiveAttachment(input: {
      id: string;
      alt?: string;
      dataUrl: string;
      replaceAll?: boolean;
    }): { ok: true } | { ok: false; error: string } {
      const parsed = sanitizeRelatedImageDataUrl(input.dataUrl);
      if (!parsed) {
        return { ok: false, error: "Invalid or oversized attachment image payload." };
      }
      const digest = computeImageDigest(parsed.mimeType, parsed.data);
      const nextList = input.replaceAll ? [] : [...activeAttachments];
      const existingIdx = nextList.findIndex((a) => a.id === input.id);
      const totalCharsWithoutExisting = nextList.reduce(
        (sum, a, idx) => (idx === existingIdx ? sum : sum + a.dataUrl.length),
        0
      );

      if (existingIdx === -1 && nextList.length >= MAX_LIVE_ATTACHMENTS) {
        return {
          ok: false,
          error: `A maximum of ${MAX_LIVE_ATTACHMENTS} attached images is allowed.`,
        };
      }
      if (totalCharsWithoutExisting + parsed.dataUrl.length > MAX_LIVE_ATTACHMENTS_TOTAL_CHARS) {
        return {
          ok: false,
          error: "Combined attached images exceed the live session budget. Remove an image first.",
        };
      }

      const prevSentDigest =
        existingIdx !== -1 && nextList[existingIdx].digest === digest
          ? nextList[existingIdx].sentDigest
          : "";
      const record: StoredLiveAttachment = {
        id: input.id,
        ...(input.alt ? { alt: input.alt } : {}),
        dataUrl: parsed.dataUrl,
        data: parsed.data,
        mimeType: parsed.mimeType,
        digest,
        sentDigest: prevSentDigest,
      };
      if (existingIdx !== -1) {
        nextList[existingIdx] = record;
      } else {
        nextList.push(record);
      }
      activeAttachments = nextList;
      return { ok: true };
    }

    function syncSelectedImageFromQuickDoubt(quickDoubt?: LiveQuickDoubtPayload | null): void {
      if (!quickDoubt) {
        activeAttachments = [];
        clearAttachmentPushTimer();
        return;
      }
      if (quickDoubt.relatedImageDataUrl) {
        const metaFirst = quickDoubt.attachmentsMeta?.[0];
        const primaryId = metaFirst?.id || "primary";
        const primaryAlt = metaFirst?.alt || quickDoubt.relatedImageAlt;
        // Upsert primary without wiping any secondary attachments already transferred.
        const parsed = sanitizeRelatedImageDataUrl(quickDoubt.relatedImageDataUrl);
        if (!parsed) return;
        const digest = computeImageDigest(parsed.mimeType, parsed.data);
        const existingIdx = activeAttachments.findIndex(
          (a) => a.id === primaryId || a.digest === digest
        );
        if (existingIdx === -1) {
          upsertActiveAttachment({
            id: primaryId,
            alt: primaryAlt,
            dataUrl: parsed.dataUrl,
            replaceAll: activeAttachments.length === 0,
          });
        } else if (primaryAlt && !activeAttachments[existingIdx].alt) {
          activeAttachments[existingIdx] = {
            ...activeAttachments[existingIdx],
            alt: primaryAlt,
          };
        }
      } else if (!quickDoubt.attachmentsMeta?.length) {
        // Quick doubt explicitly has no images.
        activeAttachments = [];
        clearAttachmentPushTimer();
      } else {
        // Keep only attachments still referenced by attachmentsMeta when metadata list is provided.
        const allowedIds = new Set(quickDoubt.attachmentsMeta.map((a) => a.id));
        activeAttachments = activeAttachments.filter((a) => allowedIds.has(a.id));
      }
    }

    function pushNextPendingAttachment(): void {
      clearAttachmentPushTimer();
      if (!liveSession || !isGeminiReady || isClosing) return;
      const nextUnsent = activeAttachments.find((att) => att.sentDigest !== att.digest);
      if (!nextUnsent) return;

      const elapsed = Date.now() - lastAttachmentPushAt;
      if (lastAttachmentPushAt > 0 && elapsed < MIN_ATTACHMENT_PUSH_INTERVAL_MS) {
        attachmentPushTimer = setTimeout(() => {
          pushNextPendingAttachment();
        }, MIN_ATTACHMENT_PUSH_INTERVAL_MS - elapsed);
        return;
      }

      try {
        liveSession.sendRealtimeInput({
          video: {
            data: nextUnsent.data,
            mimeType: nextUnsent.mimeType,
          },
        });
        nextUnsent.sentDigest = nextUnsent.digest;
        lastAttachmentPushAt = Date.now();
      } catch {
        // ignore transient send failure
        return;
      }

      if (activeAttachments.some((att) => att.sentDigest !== att.digest)) {
        attachmentPushTimer = setTimeout(() => {
          pushNextPendingAttachment();
        }, MIN_ATTACHMENT_PUSH_INTERVAL_MS);
      }
    }

    function pruneVisualToolCache(now: number): void {
      for (const [key, entry] of recentVisualToolResults.entries()) {
        if (now - entry.at >= VISUAL_TOOL_DEDUPE_MS) {
          recentVisualToolResults.delete(key);
        }
      }
      while (recentVisualToolResults.size > MAX_VISUAL_TOOL_CACHE_ENTRIES) {
        const oldestKey = recentVisualToolResults.keys().next().value;
        if (!oldestKey) break;
        recentVisualToolResults.delete(oldestKey);
      }
    }

    function sendToolResponseSafe(
      callId: string | undefined,
      callName: string,
      response: Record<string, unknown>
    ): void {
      if (!liveSession || !callId || isClosing) return;
      try {
        liveSession.sendToolResponse({
          functionResponses: [
            {
              id: callId,
              name: callName,
              response,
            },
          ],
        });
      } catch {
        // ignore send errors on closing session
      }
    }

    function notifyState(): void {
      options.onSessionStateChange?.({
        hasLiveSession: liveSession !== null,
        hasEphemeralSnapshot: latestEphemeralSnapshot !== undefined,
        hasSelectedImage: activeAttachments.length > 0,
        attachmentCount: activeAttachments.length,
        attachmentIds: activeAttachments.map((a) => a.id),
        hasQuickDoubt: latestQuickDoubt !== undefined,
        hasScreenMeta: latestScreenMeta !== undefined,
        screenAwarenessEnabled,
        visualExplanationsEnabled,
        declaredVisualToolEnabled,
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
      clearAttachmentPushTimer();
      activeCleanups.delete(cleanupSession);

      // Wipe ephemeral screen snapshot, attached images, & context state immediately from memory
      latestEphemeralSnapshot = undefined;
      activeAttachments = [];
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
      const tasks = calls.map(async (call) => {
        if (!call.name || call.name !== "request_visual_rectify") return;
        const promptArg = cleanBoundedText(call.args?.prompt, 600) || "Visual explanation";
        const modeRaw = cleanBoundedText(call.args?.mode, 32);
        const mode =
          modeRaw === "highlight" ||
          modeRaw === "math_rectify" ||
          modeRaw === "diagram" ||
          modeRaw === "compare"
            ? modeRaw
            : undefined;

        // Hard server-side enforcement: never execute visual generation when disabled mid-session.
        if (!visualExplanationsEnabled) {
          sendToolResponseSafe(call.id, call.name, {
            output: {
              shownOnScreen: false,
              disabled: true,
              message:
                "Visual explanations are currently disabled by the student. Continue explaining verbally without generating a visual card.",
            },
          });
          return;
        }

        const hasAttachments = activeAttachments.length > 0;
        const usedScreenSnapshot = !hasAttachments && Boolean(screenAwarenessEnabled && latestEphemeralSnapshot);
        const effectiveImageUrls = hasAttachments
          ? activeAttachments.map((a) => a.dataUrl)
          : usedScreenSnapshot && latestEphemeralSnapshot
            ? [latestEphemeralSnapshot]
            : [];
        const effectiveAttachmentsMeta = hasAttachments ? getAttachmentsMeta() : [];
        const effectiveAttachmentIds = hasAttachments ? activeAttachments.map((a) => a.id) : [];
        const imageDigests = hasAttachments
          ? activeAttachments.map((a) => a.digest)
          : usedScreenSnapshot && latestEphemeralSnapshot
            ? [computeImageDigest("image/jpeg", latestEphemeralSnapshot.split(",")[1] || "")]
            : [];

        const selectedText = latestQuickDoubt?.selectedText;
        const pageTitle = latestQuickDoubt?.pageTitle || latestScreenMeta?.pageTitle;
        const sectionTitle = latestQuickDoubt?.sectionTitle || latestScreenMeta?.visibleHeading;
        const nearbyContext =
          latestQuickDoubt?.nearbyContext || latestScreenMeta?.visibleTextSummary;

        const dedupeKey = createHash("sha256")
          .update(
            JSON.stringify({
              mode: mode || "auto",
              prompt: promptArg.toLowerCase(),
              selectedText: selectedText || "",
              pageTitle: pageTitle || "",
              sectionTitle: sectionTitle || "",
              nearbyContext: nearbyContext || "",
              language: latestLanguage || "",
              usedScreenSnapshot,
              imageDigests,
            })
          )
          .digest("hex");

        const now = Date.now();
        pruneVisualToolCache(now);

        const cachedEntry = recentVisualToolResults.get(dedupeKey);
        if (cachedEntry && now - cachedEntry.at < VISUAL_TOOL_DEDUPE_MS) {
          recentVisualToolResults.delete(dedupeKey);
          recentVisualToolResults.set(dedupeKey, cachedEntry);
          sendToolResponseSafe(call.id, call.name, {
            output: {
              shownOnScreen: true,
              deduplicated: true,
              title: cachedEntry.outcome.result.title,
              summary: cachedEntry.outcome.result.summary,
            },
          });
          return;
        }

        const existingFlight = inFlightVisualToolCalls.get(dedupeKey);
        if (existingFlight) {
          // Await the shared execution and always return a distinct tool response for this call.id.
          const outcome = await existingFlight;
          if (outcome.ok) {
            sendToolResponseSafe(call.id, call.name, {
              output: {
                shownOnScreen: true,
                deduplicated: true,
                title: outcome.result.title,
                summary: outcome.result.summary,
              },
            });
          } else {
            sendToolResponseSafe(call.id, call.name, {
              error: "Visual card could not be generated right now; continue explaining verbally.",
            });
          }
          return;
        }

        if (!isClosing) {
          safeSendWs(ws, {
            type: "visual_rectify_progress",
            stage: mode === "diagram" ? "generating_diagram" : "preparing_visual",
            prompt: promptArg,
            mode,
          });
        }

        const workPromise: Promise<VisualToolOutcome> = (async () => {
          try {
            const result = await runVisualRectify({
              prompt: promptArg,
              selectedText,
              pageTitle,
              sectionTitle,
              nearbyContext,
              imageUrl: effectiveImageUrls[0],
              imageUrls: effectiveImageUrls.length > 0 ? effectiveImageUrls : undefined,
              attachmentsMeta:
                effectiveAttachmentsMeta.length > 0 ? effectiveAttachmentsMeta : undefined,
              language: latestLanguage,
              mode,
            });

            const snapshotPreviewUrl =
              effectiveImageUrls[0] && result.highlights.length > 0
                ? effectiveImageUrls[0]
                : undefined;

            const outcome: VisualRectifySuccessOutcome = {
              ok: true,
              result,
              snapshotPreviewUrl,
              attachmentIds: effectiveAttachmentIds,
              attachmentsMeta: effectiveAttachmentsMeta,
              usedScreenSnapshot,
            };

            pruneVisualToolCache(Date.now());
            recentVisualToolResults.set(dedupeKey, {
              at: Date.now(),
              outcome,
            });
            pruneVisualToolCache(Date.now());

            if (!isClosing) {
              safeSendWs(ws, {
                type: "visual_rectify",
                data: result,
                snapshotPreviewUrl,
                attachmentIds: effectiveAttachmentIds,
                attachmentsMeta: effectiveAttachmentsMeta,
                usedScreenSnapshot,
              });
            }
            return outcome;
          } catch (err) {
            const errorMessage =
              err instanceof Error && err.message
                ? err.message
                : "Could not prepare the visual explanation right now.";
            const outcome: VisualRectifyErrorOutcome = {
              ok: false,
              errorMessage,
              attachmentIds: effectiveAttachmentIds,
              attachmentsMeta: effectiveAttachmentsMeta,
              usedScreenSnapshot,
            };
            if (!isClosing) {
              safeSendWs(ws, {
                type: "visual_rectify_error",
                message: errorMessage,
                prompt: promptArg,
                mode,
                attachmentIds: effectiveAttachmentIds,
                attachmentsMeta: effectiveAttachmentsMeta,
                selectedText,
                pageTitle,
                sectionTitle,
                nearbyContext,
                usedScreenSnapshot,
                stage: "retry_required",
              });
            }
            return outcome;
          } finally {
            inFlightVisualToolCalls.delete(dedupeKey);
          }
        })();

        inFlightVisualToolCalls.set(dedupeKey, workPromise);
        const outcome = await workPromise;
        if (outcome.ok) {
          sendToolResponseSafe(call.id, call.name, {
            output: {
              shownOnScreen: true,
              title: outcome.result.title,
              summary: outcome.result.summary,
            },
          });
        } else {
          sendToolResponseSafe(call.id, call.name, {
            error: "Visual card could not be generated right now; continue explaining verbally.",
          });
        }
      });

      await Promise.all(tasks);
    }

    async function connectGeminiLive(startMsg: Extract<LiveClientInboundMessage, { type: "start" }>) {
      const myGeneration = ++connectGeneration;
      isGeminiReady = false;
      responseEpoch += 1;
      clearAttachmentPushTimer();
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
      declaredVisualToolEnabled = visualExplanationsEnabled;
      if (startMsg.quickDoubt === null) {
        latestQuickDoubt = undefined;
        activeAttachments = [];
      } else {
        latestQuickDoubt = startMsg.quickDoubt;
        syncSelectedImageFromQuickDoubt(latestQuickDoubt);
      }
      latestScreenMeta = startMsg.screenMeta === null ? undefined : startMsg.screenMeta;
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
        attachmentsMeta: getAttachmentsMeta(),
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
              pushNextPendingAttachment();
              safeSendWs(ws, {
                type: "ready",
                resumed: Boolean(activeResumptionHandle),
                epoch: responseEpoch,
                visualExplanationsEnabled,
                declaredVisualToolEnabled,
                attachmentIds: activeAttachments.map((a) => a.id),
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

        case "attachment_upsert": {
          const result = upsertActiveAttachment({
            id: msg.id,
            alt: msg.alt,
            dataUrl: msg.dataUrl,
            replaceAll: msg.replaceAll,
          });
          if (result.ok === false) {
            safeSendWs(ws, { type: "error", message: result.error, recoverable: true });
            return;
          }
          notifyState();
          sendAttachmentsSynced();
          pushNextPendingAttachment();
          sendContextInstructionUpdate();
          break;
        }

        case "attachment_remove": {
          const before = activeAttachments.length;
          activeAttachments = activeAttachments.filter((a) => a.id !== msg.id);
          if (activeAttachments.length !== before) {
            notifyState();
            sendAttachmentsSynced();
            sendContextInstructionUpdate();
          }
          break;
        }

        case "attachment_clear": {
          clearAttachmentPushTimer();
          if (activeAttachments.length > 0) {
            activeAttachments = [];
            notifyState();
            sendAttachmentsSynced();
            sendContextInstructionUpdate();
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
          let visualToggleChanged = false;
          if (typeof msg.screenAwarenessEnabled === "boolean") {
            screenAwarenessEnabled = msg.screenAwarenessEnabled;
            if (!screenAwarenessEnabled) {
              latestEphemeralSnapshot = undefined;
            }
          }
          if (typeof msg.visualExplanationsEnabled === "boolean") {
            visualToggleChanged = visualExplanationsEnabled !== msg.visualExplanationsEnabled;
            visualExplanationsEnabled = msg.visualExplanationsEnabled;
          }
          if (Object.prototype.hasOwnProperty.call(msg, "quickDoubt")) {
            if (msg.quickDoubt === null) {
              latestQuickDoubt = undefined;
              activeAttachments = [];
              clearAttachmentPushTimer();
              sendAttachmentsSynced();
            } else if (msg.quickDoubt) {
              latestQuickDoubt = msg.quickDoubt;
              syncSelectedImageFromQuickDoubt(latestQuickDoubt);
              sendAttachmentsSynced();
            }
          }
          if (Object.prototype.hasOwnProperty.call(msg, "screenMeta")) {
            if (msg.screenMeta === null) {
              latestScreenMeta = undefined;
            } else if (msg.screenMeta) {
              latestScreenMeta = msg.screenMeta;
            }
          }
          if (msg.memories !== undefined) {
            latestMemories = msg.memories;
          }
          notifyState();
          if (visualToggleChanged) {
            safeSendWs(ws, {
              type: "visual_settings_synced",
              visualExplanationsEnabled,
              toolsDeclared: declaredVisualToolEnabled,
              reconnectRecommended: declaredVisualToolEnabled !== visualExplanationsEnabled,
            });
          }
          if (liveSession && isGeminiReady) {
            pushNextPendingAttachment();
            sendContextInstructionUpdate();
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
