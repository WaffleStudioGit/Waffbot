import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { IntentRouterDeps } from "../router/intentRouter.js";
import { handleChat } from "../router/intentRouter.js";

export type CreateAppOptions = {
  deps: IntentRouterDeps;
  /** Absolute path to repo `clients/` folder. Defaults to ../../clients from this file. */
  clientsRoot?: string;
};

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".map": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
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

function applyCors(res: ServerResponse): void {
  // Clients (Quest Browser / Electron / LAN) talk to /v1/chat; secrets stay on the server.
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  applyCors(res);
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

function defaultClientsRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // src/server → ../../clients (dev) or dist/server → ../../clients (build)
  return path.resolve(here, "..", "..", "clients");
}

function safeClientFile(clientsRoot: string, urlPath: string): string | null {
  if (!urlPath.startsWith("/clients/")) return null;
  const rel = decodeURIComponent(urlPath.slice("/clients/".length));
  if (!rel || rel.includes("\0")) return null;
  const resolved = path.resolve(clientsRoot, rel);
  const root = path.resolve(clientsRoot);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) return null;
  return resolved;
}

function tryServeClients(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  clientsRoot: string,
): boolean {
  if ((req.method ?? "GET") !== "GET") return false;

  let filePath = safeClientFile(clientsRoot, url.pathname);
  if (!filePath) return false;

  if (existsSync(filePath) && statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, "index.html");
  }

  // Friendly Quest entry: /clients/quest → webxr/
  if (!existsSync(filePath)) {
    const questIndex = path.join(clientsRoot, "quest", "webxr", "index.html");
    if (
      (url.pathname === "/clients/quest" || url.pathname === "/clients/quest/") &&
      existsSync(questIndex)
    ) {
      filePath = questIndex;
    } else {
      return false;
    }
  }

  if (!existsSync(filePath) || !statSync(filePath).isFile()) return false;

  const ext = path.extname(filePath).toLowerCase();
  applyCors(res);
  res.writeHead(200, { "Content-Type": MIME[ext] ?? "application/octet-stream" });
  createReadStream(filePath).pipe(res);
  return true;
}

export function createApp(options: CreateAppOptions): Server {
  const { deps } = options;
  const clientsRoot = options.clientsRoot ?? defaultClientsRoot();

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const method = req.method ?? "GET";

      applyCors(res);

      if (method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }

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

      if (tryServeClients(req, res, url, clientsRoot)) {
        return;
      }

      notFound(res);
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown_error";
      sendJson(res, 500, { error: "internal_error", message });
    }
  });
}
