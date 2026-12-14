import { createServer, type Server as HttpServer } from "node:http";
import { attachLiveTutorWebSocket, LIVE_TUTOR_WS_PATH } from "../server/liveTutorHandler.ts";
import {
  applyApiSecurityHeaders,
  handleCorsAndPreflight,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from "../server/httpUtils.ts";

// Vercel Hobby + Fluid Compute maximum function duration (300 seconds)
export const maxDuration = 300;

export async function handleLiveTutorHttpRequest(
  req: ApiRequest,
  res: ApiResponse
): Promise<void> {
  try {
    if (handleCorsAndPreflight(req, res, "json")) return;
    applyApiSecurityHeaders(res);

    sendJson(res, 426, {
      ok: false,
      code: 426,
      websocketPath: LIVE_TUTOR_WS_PATH,
      error: "WebSocket upgrade is required for Pro Gemini Live Tutor (/api/live-tutor).",
    });
  } catch (err) {
    console.error(
      "[LiveTutor] Unexpected HTTP handler error:",
      err instanceof Error ? err.message : "Unknown error"
    );
    if (!res.headersSent && !res.writableEnded) {
      sendJson(res, 500, {
        ok: false,
        code: 500,
        error: "Live Tutor HTTP service error.",
      });
    }
  }
}

export const liveTutorServer: HttpServer = createServer((req, res) => {
  void handleLiveTutorHttpRequest(req as ApiRequest, res as ApiResponse);
});

attachLiveTutorWebSocket(liveTutorServer, {
  maxDurationSeconds: maxDuration,
});

export default liveTutorServer;
