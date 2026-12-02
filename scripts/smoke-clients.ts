/**
 * Client packaging smoke — no secrets, no Electron launch required.
 * Verifies client files + that the server serves Quest/desktop static files with CORS.
 */
process.env.WAFFBOT_SKIP_SETUP ??= "1";

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { GoveeClient } from "../src/clients/govee.js";
import type { HomeAssistantClient } from "../src/clients/homeAssistant.js";
import { createApp } from "../src/server/app.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const requiredFiles = [
  "clients/README.md",
  "clients/shared/waffbot-api.js",
  "clients/shared/config.example.json",
  "clients/shared/waffbot.svg",
  "clients/desktop/README.md",
  "clients/desktop/package.json",
  "clients/desktop/main.js",
  "clients/desktop/preload.js",
  "clients/desktop/renderer/index.html",
  "clients/desktop/renderer/app.js",
  "clients/desktop/renderer/styles.css",
  "clients/quest/README.md",
  "clients/quest/UNITY.md",
  "clients/quest/webxr/index.html",
  "clients/quest/webxr/app.js",
  "clients/quest/webxr/styles.css",
];

for (const rel of requiredFiles) {
  const full = path.join(root, rel);
  assert.ok(existsSync(full), `missing ${rel}`);
}

const govee: GoveeClient = {
  configured: false,
  async listDevices() {
    return [];
  },
  async getDeviceState(device) {
    return { ...device, deviceName: "n/a", capabilities: [] };
  },
  async setPower() {
    throw new Error("unused");
  },
  async toggle() {
    throw new Error("unused");
  },
  async setBrightness() {
    throw new Error("unused");
  },
  async findLights() {
    return [];
  },
};

const ha: HomeAssistantClient = {
  configured: false,
  async ping() {
    throw new Error("unused");
  },
  async getState() {
    throw new Error("unused");
  },
  async callService() {
    throw new Error("unused");
  },
  async setLight() {
    throw new Error("unused");
  },
};

const server = createApp({
  deps: { govee, ha, groq: null },
  clientsRoot: path.join(root, "clients"),
});

await new Promise<void>((resolve, reject) => {
  server.listen(0, "127.0.0.1", () => resolve());
  server.on("error", reject);
});

const addr = server.address();
assert.ok(addr && typeof addr === "object");
const base = `http://127.0.0.1:${addr.port}`;

const health = await fetch(`${base}/health`);
assert.equal(health.status, 200);
assert.equal(health.headers.get("access-control-allow-origin"), "*");
const healthBody = (await health.json()) as { ok?: boolean };
assert.equal(healthBody.ok, true);

const corsProbe = await fetch(`${base}/health`, { method: "OPTIONS" });
assert.equal(corsProbe.status, 204);
assert.equal(corsProbe.headers.get("access-control-allow-origin"), "*");

const quest = await fetch(`${base}/clients/quest/webxr/index.html`);
assert.equal(quest.status, 200);
assert.match(await quest.text(), /Waffbot/i);

const questAlias = await fetch(`${base}/clients/quest`);
assert.equal(questAlias.status, 200);

const desktop = await fetch(`${base}/clients/desktop/renderer/index.html`);
assert.equal(desktop.status, 200);
assert.match(await desktop.text(), /Waffbot/);

const sharedApi = await fetch(`${base}/clients/shared/waffbot-api.js`);
assert.equal(sharedApi.status, 200);
assert.match(await sharedApi.text(), /sendChat/);

const chatRes = await fetch(`${base}/v1/chat`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ message: "remind me to run client smoke" }),
});
assert.equal(chatRes.status, 200);
const chat = (await chatRes.json()) as { reply?: string; intent?: string };
assert.ok(typeof chat.reply === "string" && chat.reply.length > 0);
assert.equal(chat.intent, "reminders");

server.close();
console.info("smoke:clients OK");
console.info(`  served Quest + desktop static files from ${base}`);
console.info("  CORS + reminder chat OK");
console.info("  (Electron / Quest headset launches are manual — see clients/*/README.md)");
