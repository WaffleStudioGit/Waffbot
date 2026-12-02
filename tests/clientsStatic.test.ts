import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import type { GoveeClient } from "../src/clients/govee.js";
import type { HomeAssistantClient } from "../src/clients/homeAssistant.js";
import { createApp } from "../src/server/app.js";

const clientsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "clients");

describe("client static hosting + CORS", () => {
  it("serves Quest WebXR entry and CORS headers", async () => {
    const server = createApp({
      deps: { govee: stubGovee(), ha: stubHa(), groq: null },
      clientsRoot,
    });

    await listen(server);
    const { port } = server.address() as { port: number };
    const base = `http://127.0.0.1:${port}`;

    try {
      const health = await fetch(`${base}/health`);
      assert.equal(health.status, 200);
      assert.equal(health.headers.get("access-control-allow-origin"), "*");

      const preflight = await fetch(`${base}/v1/chat`, {
        method: "OPTIONS",
        headers: {
          Origin: "http://example.test",
          "Access-Control-Request-Method": "POST",
        },
      });
      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get("access-control-allow-origin"), "*");

      const page = await fetch(`${base}/clients/quest/`);
      assert.equal(page.status, 200);
      assert.match(await page.text(), /Enter VR panel/);

      const api = await fetch(`${base}/clients/shared/waffbot-api.js`);
      assert.equal(api.status, 200);
      assert.match(api.headers.get("content-type") ?? "", /javascript/);
    } finally {
      server.close();
    }
  });
});

function stubGovee(): GoveeClient {
  return {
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
}

function stubHa(): HomeAssistantClient {
  return {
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
}

function listen(server: ReturnType<typeof createApp>): Promise<void> {
  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => resolve());
    server.on("error", reject);
  });
}
