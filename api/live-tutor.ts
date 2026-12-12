import type { IncomingMessage, Server as HttpServer } from "node:http";
import { attachLiveTutorWebSocket, LIVE_TUTOR_WS_PATH } from "../server/liveTutorHandler.ts";
import {
  applyApiSecurityHeaders,
  handleCorsAndPreflight,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from "../server/httpUtils.ts";

export function ensureLiveTutorServerAttached(req: IncomingMessage): void {
  const socketWithServer = req.socket as
    | (IncomingMessage["socket"] & { server?: HttpServer })
    | undefined;
  const httpServer = socketWithServer?.server;
  if (httpServer && typeof httpServer.on === "function") {
    attachLiveTutorWebSocket(httpServer);
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (handleCorsAndPreflight(req, res, "json")) return;
  applyApiSecurityHeaders(res);

  ensureLiveTutorServerAttached(req);

  const upgradeHeader =
    typeof req.headers.upgrade === "string" ? req.headers.upgrade.toLowerCase() : "";
  if (upgradeHeader === "websocket") {
    // When running behind a Node HTTP server that routes upgrades after attaching,
    // wait for the upgrade handler attached on httpServer rather than closing early.
    return;
  }

  sendJson(res, 426, {
    ok: false,
    code: 426,
    websocketPath: LIVE_TUTOR_WS_PATH,
    error: "WebSocket upgrade is required for PRO Gemini Live Tutor (/api/live-tutor).",
  });
}
