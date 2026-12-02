/**
 * Real Home Assistant client: REST for services/states, WebSocket for auth ping
 * and optional service calls. Never invents tokens — fails clearly when unset.
 */
import WebSocket from "ws";

export type LightAction = "on" | "off" | "toggle";

export type HaServiceResult = {
  ok: true;
  entityId: string;
  action: LightAction;
  transport: "rest" | "websocket";
  states?: unknown;
};

export type HomeAssistantClient = {
  readonly configured: boolean;
  ping(method?: "rest" | "websocket"): Promise<{
    ok: true;
    method: "rest" | "websocket";
    message?: string;
  }>;
  getState(entityId: string): Promise<unknown>;
  callService(
    domain: string,
    service: string,
    data?: Record<string, unknown>,
  ): Promise<unknown>;
  setLight(entityId: string, action: LightAction): Promise<HaServiceResult>;
};

export type HomeAssistantOptions = {
  /** Base URL, e.g. http://homeassistant.local:8123 */
  url?: string;
  token?: string;
  fetchImpl?: typeof fetch;
  /** Prefer WebSocket for setLight/callService (default: REST). */
  preferWebSocket?: boolean;
  /** Injected for tests. */
  webSocketFactory?: (url: string) => WebSocket;
};

export class HomeAssistantConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HomeAssistantConfigError";
  }
}

function normalizeBaseUrl(url: string): string {
  return url.replace(/\/+$/, "");
}

export function toWebSocketUrl(httpBase: string): string {
  const base = normalizeBaseUrl(httpBase);
  if (base.startsWith("https://")) {
    return `wss://${base.slice("https://".length)}/api/websocket`;
  }
  if (base.startsWith("http://")) {
    return `ws://${base.slice("http://".length)}/api/websocket`;
  }
  throw new Error(`HA_URL must start with http:// or https:// (got ${httpBase})`);
}

function lightService(action: LightAction): string {
  if (action === "on") return "turn_on";
  if (action === "off") return "turn_off";
  return "toggle";
}

type HaWsMessage = {
  type?: string;
  id?: number;
  success?: boolean;
  result?: unknown;
  message?: string;
  ha_version?: string;
};

export function createHomeAssistantClient(
  options: HomeAssistantOptions = {},
): HomeAssistantClient {
  const configured = Boolean(options.url?.trim() && options.token?.trim());
  const fetchImpl = options.fetchImpl ?? fetch;
  const preferWebSocket = options.preferWebSocket ?? false;

  function requireCreds(): { baseUrl: string; token: string } {
    const baseUrl = options.url?.trim();
    const token = options.token?.trim();
    if (!baseUrl || !token) {
      throw new HomeAssistantConfigError(
        "HA_URL and HA_TOKEN are required for Home Assistant calls (set both in .env; never commit real values)",
      );
    }
    return { baseUrl: normalizeBaseUrl(baseUrl), token };
  }

  async function rest(path: string, init: RequestInit = {}): Promise<Response> {
    const { baseUrl, token } = requireCreds();
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    return fetchImpl(`${baseUrl}${path}`, { ...init, headers });
  }

  async function callServiceRest(
    domain: string,
    service: string,
    data: Record<string, unknown> = {},
  ): Promise<unknown> {
    const response = await rest(`/api/services/${domain}/${service}`, {
      method: "POST",
      body: JSON.stringify(data),
    });
    if (!response.ok) {
      const body = await response.text();
      throw new Error(
        `Home Assistant REST ${domain}.${service} failed (${response.status}): ${body.slice(0, 400)}`,
      );
    }
    if (response.status === 204) return null;
    const text = await response.text();
    return text ? (JSON.parse(text) as unknown) : null;
  }

  function openAuthenticatedSocket(
    onAuthed: (ws: WebSocket, nextId: () => number) => void,
  ): Promise<unknown> {
    const { baseUrl, token } = requireCreds();
    const wsUrl = toWebSocketUrl(baseUrl);
    const factory = options.webSocketFactory ?? ((url: string) => new WebSocket(url));
    const ws = factory(wsUrl);

    return new Promise((resolve, reject) => {
      let settled = false;
      let nextId = 1;
      const timer = setTimeout(
        () => finish(new Error("Home Assistant WebSocket timed out")),
        10_000,
      );

      function finish(err: Error | null, value?: unknown) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        ws.removeAllListeners();
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        if (err) reject(err);
        else resolve(value);
      }

      ws.on("error", (err) => finish(err instanceof Error ? err : new Error(String(err))));
      ws.on("close", () => {
        if (!settled) finish(new Error("Home Assistant WebSocket closed before completing"));
      });
      ws.on("message", (raw) => {
        let msg: HaWsMessage;
        try {
          msg = JSON.parse(String(raw)) as HaWsMessage;
        } catch {
          return;
        }

        if (msg.type === "auth_required") {
          ws.send(JSON.stringify({ type: "auth", access_token: token }));
          return;
        }
        if (msg.type === "auth_invalid") {
          finish(
            new Error(
              `Home Assistant WebSocket auth failed: ${msg.message ?? "invalid token"}`,
            ),
          );
          return;
        }
        if (msg.type === "auth_ok") {
          onAuthed(ws, () => nextId++);
          return;
        }
        if (typeof msg.id === "number") {
          if (msg.success === false) {
            finish(
              new Error(
                `Home Assistant WebSocket command failed: ${msg.message ?? "unknown"}`,
              ),
            );
          } else {
            finish(null, msg.result ?? null);
          }
        }
      });
    });
  }

  async function callServiceViaWebSocket(
    domain: string,
    service: string,
    data: Record<string, unknown> = {},
  ): Promise<unknown> {
    return openAuthenticatedSocket((ws, nextId) => {
      const id = nextId();
      const entityId = data.entity_id;
      const serviceData = { ...data };
      delete serviceData.entity_id;
      const payload: Record<string, unknown> = {
        id,
        type: "call_service",
        domain,
        service,
        service_data: serviceData,
      };
      if (typeof entityId === "string") {
        payload.target = { entity_id: entityId };
      }
      ws.send(JSON.stringify(payload));
    });
  }

  async function pingWebSocket(): Promise<{
    ok: true;
    method: "websocket";
    message?: string;
  }> {
    const { baseUrl, token } = requireCreds();
    const wsUrl = toWebSocketUrl(baseUrl);
    const factory = options.webSocketFactory ?? ((url: string) => new WebSocket(url));
    const ws = factory(wsUrl);

    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(
        () => finish(new Error("Home Assistant WebSocket ping timed out")),
        8_000,
      );

      function finish(
        err: Error | null,
        value?: { ok: true; method: "websocket"; message?: string },
      ) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        ws.removeAllListeners();
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        if (err) reject(err);
        else resolve(value!);
      }

      ws.on("error", (err) => finish(err instanceof Error ? err : new Error(String(err))));
      ws.on("close", () => {
        if (!settled) finish(new Error("Home Assistant WebSocket closed during ping"));
      });
      ws.on("message", (raw) => {
        let msg: HaWsMessage;
        try {
          msg = JSON.parse(String(raw)) as HaWsMessage;
        } catch {
          return;
        }
        if (msg.type === "auth_required") {
          ws.send(JSON.stringify({ type: "auth", access_token: token }));
          return;
        }
        if (msg.type === "auth_invalid") {
          finish(
            new Error(
              `Home Assistant WebSocket auth failed: ${msg.message ?? "invalid token"}`,
            ),
          );
          return;
        }
        if (msg.type === "auth_ok") {
          finish(null, {
            ok: true,
            method: "websocket",
            message: msg.ha_version ? `ha_version=${msg.ha_version}` : undefined,
          });
        }
      });
    });
  }

  return {
    configured,

    async ping(method = "rest") {
      if (method === "websocket") {
        return pingWebSocket();
      }
      const response = await rest("/api/", { method: "GET" });
      if (!response.ok) {
        const body = await response.text();
        throw new Error(
          `Home Assistant REST ping failed (${response.status}): ${body.slice(0, 400)}`,
        );
      }
      const data = (await response.json()) as { message?: string };
      return { ok: true, method: "rest", message: data.message };
    },

    async getState(entityId: string) {
      const response = await rest(`/api/states/${encodeURIComponent(entityId)}`, {
        method: "GET",
      });
      if (!response.ok) {
        const body = await response.text();
        throw new Error(
          `Home Assistant getState failed (${response.status}): ${body.slice(0, 400)}`,
        );
      }
      return response.json();
    },

    async callService(domain, service, data = {}) {
      if (preferWebSocket) {
        return callServiceViaWebSocket(domain, service, data);
      }
      return callServiceRest(domain, service, data);
    },

    async setLight(entityId, action) {
      const service = lightService(action);
      const transport = preferWebSocket ? "websocket" : "rest";
      const states =
        transport === "websocket"
          ? await callServiceViaWebSocket("light", service, { entity_id: entityId })
          : await callServiceRest("light", service, { entity_id: entityId });
      return { ok: true, entityId, action, transport, states };
    },
  };
}
