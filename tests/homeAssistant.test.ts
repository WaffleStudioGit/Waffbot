import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { describe, it } from "node:test";
import {
  createHomeAssistantClient,
  HomeAssistantConfigError,
  toWebSocketUrl,
} from "../src/clients/homeAssistant.js";

describe("Home Assistant client", () => {
  it("maps http(s) URLs to websocket endpoints", () => {
    assert.equal(
      toWebSocketUrl("http://homeassistant.local:8123"),
      "ws://homeassistant.local:8123/api/websocket",
    );
    assert.equal(
      toWebSocketUrl("https://ha.example/"),
      "wss://ha.example/api/websocket",
    );
  });

  it("fails clearly when credentials are missing", async () => {
    const ha = createHomeAssistantClient();
    assert.equal(ha.configured, false);
    await assert.rejects(
      () => ha.setLight("light.kitchen", "on"),
      (err: unknown) => {
        assert.ok(err instanceof HomeAssistantConfigError);
        assert.match(String(err), /HA_URL and HA_TOKEN/);
        return true;
      },
    );
  });

  it("calls light.turn_on over REST with bearer auth", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const ha = createHomeAssistantClient({
      url: "http://ha.local:8123",
      token: "test-token",
      fetchImpl: (async (input, init) => {
        calls.push({ url: String(input), init: init ?? {} });
        return new Response(JSON.stringify([{ entity_id: "light.kitchen", state: "on" }]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch,
    });

    const result = await ha.setLight("light.kitchen", "on");
    assert.equal(result.ok, true);
    assert.equal(result.transport, "rest");
    assert.equal(result.action, "on");
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.url, "http://ha.local:8123/api/services/light/turn_on");
    assert.equal(
      (calls[0]!.init.headers as Headers).get("Authorization"),
      "Bearer test-token",
    );
    assert.equal(calls[0]!.init.body, JSON.stringify({ entity_id: "light.kitchen" }));
  });

  it("calls light.toggle over REST", async () => {
    const ha = createHomeAssistantClient({
      url: "http://ha.local:8123",
      token: "test-token",
      fetchImpl: (async () =>
        new Response("[]", {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })) as typeof fetch,
    });
    const result = await ha.setLight("light.office", "toggle");
    assert.equal(result.action, "toggle");
  });

  it("pings REST /api/", async () => {
    const ha = createHomeAssistantClient({
      url: "http://ha.local:8123",
      token: "test-token",
      fetchImpl: (async (input) => {
        assert.equal(String(input), "http://ha.local:8123/api/");
        return new Response(JSON.stringify({ message: "API running." }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch,
    });
    const ping = await ha.ping("rest");
    assert.equal(ping.ok, true);
    assert.equal(ping.method, "rest");
    assert.equal(ping.message, "API running.");
  });

  it("authenticates over WebSocket for ping", async () => {
    class FakeWs extends EventEmitter {
      readyState = 1;
      send(data: string) {
        const msg = JSON.parse(data) as { type: string; access_token?: string };
        if (msg.type === "auth") {
          assert.equal(msg.access_token, "test-token");
          queueMicrotask(() =>
            this.emit("message", Buffer.from(JSON.stringify({ type: "auth_ok", ha_version: "2024.1" }))),
          );
        }
      }
      close() {
        this.readyState = 3;
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      removeAllListeners(): this {
        return super.removeAllListeners() as this;
      }
    }

    const ha = createHomeAssistantClient({
      url: "http://ha.local:8123",
      token: "test-token",
      webSocketFactory: () => {
        const ws = new FakeWs();
        queueMicrotask(() =>
          ws.emit("message", Buffer.from(JSON.stringify({ type: "auth_required" }))),
        );
        return ws as unknown as import("ws").default;
      },
    });

    const ping = await ha.ping("websocket");
    assert.equal(ping.ok, true);
    assert.equal(ping.method, "websocket");
    assert.match(String(ping.message), /2024\.1/);
  });
});
