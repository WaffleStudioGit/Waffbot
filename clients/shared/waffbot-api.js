/**
 * Tiny shared client for Waffbot HTTP API.
 * Clients only need the server URL — never Govee/Groq/HA secrets.
 *
 * Works in browsers, Electron renderer, and Node (global fetch).
 */

/**
 * @typedef {object} WaffbotChatResult
 * @property {string} reply
 * @property {string} [intent]
 * @property {string} [source]
 * @property {unknown} [details]
 * @property {string} [error]
 * @property {string} [message]
 */

/**
 * @param {string} serverUrl
 * @returns {string}
 */
export function normalizeServerUrl(serverUrl) {
  return String(serverUrl || "http://127.0.0.1:8787").replace(/\/+$/, "");
}

/**
 * @param {string} serverUrl
 * @param {{ signal?: AbortSignal }} [opts]
 * @returns {Promise<{ ok: boolean, service?: string }>}
 */
export async function checkHealth(serverUrl, opts = {}) {
  const base = normalizeServerUrl(serverUrl);
  const res = await fetch(`${base}/health`, {
    method: "GET",
    signal: opts.signal,
  });
  if (!res.ok) {
    throw new Error(`health_failed_${res.status}`);
  }
  return /** @type {{ ok: boolean, service?: string }} */ (await res.json());
}

/**
 * @param {string} serverUrl
 * @param {string} message
 * @param {{ signal?: AbortSignal }} [opts]
 * @returns {Promise<WaffbotChatResult>}
 */
export async function sendChat(serverUrl, message, opts = {}) {
  const base = normalizeServerUrl(serverUrl);
  const trimmed = String(message ?? "").trim();
  if (!trimmed) {
    throw new Error("message_required");
  }

  const res = await fetch(`${base}/v1/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: trimmed }),
    signal: opts.signal,
  });

  /** @type {WaffbotChatResult} */
  let body;
  try {
    body = await res.json();
  } catch {
    throw new Error(`bad_response_${res.status}`);
  }

  if (!res.ok) {
    const detail = body?.message || body?.error || `http_${res.status}`;
    throw new Error(String(detail));
  }

  return body;
}

/**
 * Load config from localStorage / Electron store / JSON object.
 * @param {unknown} raw
 * @returns {{ serverUrl: string }}
 */
export function parseClientConfig(raw) {
  if (raw && typeof raw === "object" && "serverUrl" in raw) {
    const url = /** @type {{ serverUrl?: unknown }} */ (raw).serverUrl;
    if (typeof url === "string" && url.trim()) {
      return { serverUrl: normalizeServerUrl(url) };
    }
  }
  return { serverUrl: normalizeServerUrl("http://127.0.0.1:8787") };
}

/**
 * Stub voice helpers — Web Speech API when available.
 */
export const voice = {
  /** @returns {boolean} */
  canListen() {
    return typeof window !== "undefined" && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  },
  /** @returns {boolean} */
  canSpeak() {
    return typeof window !== "undefined" && !!window.speechSynthesis;
  },
  /**
   * One-shot speech recognition. Resolves with transcript or null.
   * @param {{ lang?: string, timeoutMs?: number }} [opts]
   * @returns {Promise<string | null>}
   */
  listenOnce(opts = {}) {
    return new Promise((resolve) => {
      const Ctor = typeof window !== "undefined"
        ? window.SpeechRecognition || window.webkitSpeechRecognition
        : null;
      if (!Ctor) {
        resolve(null);
        return;
      }
      const rec = new Ctor();
      rec.lang = opts.lang ?? "en-US";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      let done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        try {
          rec.stop();
        } catch {
          /* ignore */
        }
        resolve(value);
      };
      const timer = setTimeout(() => finish(null), opts.timeoutMs ?? 8000);
      rec.onresult = (ev) => {
        clearTimeout(timer);
        const text = ev.results?.[0]?.[0]?.transcript ?? null;
        finish(text ? String(text).trim() : null);
      };
      rec.onerror = () => {
        clearTimeout(timer);
        finish(null);
      };
      rec.onend = () => {
        clearTimeout(timer);
        if (!done) finish(null);
      };
      try {
        rec.start();
      } catch {
        clearTimeout(timer);
        finish(null);
      }
    });
  },
  /**
   * Speak text with speechSynthesis (no-op if unavailable).
   * @param {string} text
   * @param {{ rate?: number }} [opts]
   */
  speak(text, opts = {}) {
    if (!this.canSpeak() || !text) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(String(text));
      u.rate = opts.rate ?? 1.05;
      window.speechSynthesis.speak(u);
    } catch {
      /* stub — ignore */
    }
  },
};
