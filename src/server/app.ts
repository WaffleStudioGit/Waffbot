import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { IntentRouterDeps } from "../router/intentRouter.js";
import { handleChat } from "../router/intentRouter.js";

export type CreateAppOptions = {
  deps: IntentRouterDeps;
};

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw) as unknown;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function notFound(res: ServerResponse): void {
  sendJson(res, 404, { error: "not_found" });
}

export function createApp(options: CreateAppOptions): Server {
  const { deps } = options;

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const method = req.method ?? "GET";

      if (method === "GET" && url.pathname === "/health") {
        sendJson(res, 200, { ok: true, service: "waffbot" });
        return;
      }

      if (method === "POST" && (url.pathname === "/v1/chat" || url.pathname === "/api/command")) {
        const body = (await readJsonBody(req)) as { message?: unknown; text?: unknown };
        const message =
          typeof body.message === "string"
            ? body.message
            : typeof body.text === "string"
              ? body.text
              : "";

        if (!message.trim()) {
          sendJson(res, 400, { error: "message_required" });
          return;
        }

        const result = await handleChat({ message }, deps);
        sendJson(res, 200, result);
        return;
      }

      notFound(res);
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown_error";
      sendJson(res, 500, { error: "internal_error", message });
    }
  });
}
