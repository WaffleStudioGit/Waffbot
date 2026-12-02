import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { createHomeAssistantClient } from "../src/clients/homeAssistant.js";
import { classifyIntent, handleChat } from "../src/router/intentRouter.js";
import {
  clearRemindersForTests,
  parseLightCommand,
  parseReminderCommand,
} from "../src/tools/index.js";

function mockHa(overrides?: {
  configured?: boolean;
  setLight?: (
    entityId: string,
    action: "on" | "off" | "toggle",
  ) => Promise<{
    ok: true;
    entityId: string;
    action: "on" | "off" | "toggle";
    transport: "rest" | "websocket";
  }>;
}) {
  const configured = overrides?.configured ?? true;
  return {
    configured,
    async ping() {
      return { ok: true as const, method: "rest" as const };
    },
    async getState() {
      return {};
    },
    async callService() {
      return null;
    },
    async setLight(entityId: string, action: "on" | "off" | "toggle") {
      if (overrides?.setLight) return overrides.setLight(entityId, action);
      return { ok: true as const, entityId, action, transport: "rest" as const };
    },
  };
}

describe("intent classification", () => {
  it("routes light phrases locally", () => {
    assert.equal(classifyIntent("turn on the lights"), "lights");
    assert.equal(classifyIntent("Lights off"), "lights");
    assert.equal(classifyIntent("turn off the bedroom lights"), "lights");
    assert.equal(classifyIntent("toggle the kitchen lights"), "lights");
  });

  it("routes reminder phrases locally", () => {
    assert.equal(classifyIntent("remind me to take out the trash"), "reminders");
    assert.equal(classifyIntent("set a reminder to call mom tomorrow"), "reminders");
  });

  it("marks unknown phrases for Groq escalation", () => {
    assert.equal(classifyIntent("what's the weather like on Mars?"), "unknown");
  });
});

describe("parsers", () => {
  it("extracts light area and action", () => {
    const cmd = parseLightCommand("please turn on the kitchen lights");
    assert.ok(cmd);
    assert.equal(cmd.action, "on");
    assert.equal(cmd.entityId, "light.kitchen");
  });

  it("extracts toggle action", () => {
    const cmd = parseLightCommand("toggle the office lights");
    assert.ok(cmd);
    assert.equal(cmd.action, "toggle");
    assert.equal(cmd.entityId, "light.office");
  });

  it("extracts reminder text and when hint", () => {
    const cmd = parseReminderCommand("remind me to stretch in 10 minutes");
    assert.ok(cmd);
    assert.match(cmd.text, /stretch/i);
    assert.equal(cmd.whenHint, "in 10 minutes");
  });
});

describe("handleChat", () => {
  beforeEach(() => {
    clearRemindersForTests();
  });

  it("handles lights locally via HA without calling Groq", async () => {
    let groqCalled = false;
    let lightCalled: { entityId: string; action: string } | undefined;
    const result = await handleChat(
      { message: "turn off the lights" },
      {
        ha: mockHa({
          setLight: async (entityId, action) => {
            lightCalled = { entityId, action };
            return { ok: true, entityId, action, transport: "rest" };
          },
        }),
        groq: {
          async chat() {
            groqCalled = true;
            return "should not run";
          },
        },
      },
    );

    assert.equal(result.intent, "lights");
    assert.equal(result.source, "local");
    assert.equal(groqCalled, false);
    assert.equal(lightCalled?.action, "off");
    assert.equal(result.details?.stub, false);
    assert.match(result.reply, /off/i);
  });

  it("returns a clear error when lights are requested without HA config", async () => {
    const result = await handleChat(
      { message: "turn on the lights" },
      {
        ha: createHomeAssistantClient(),
        groq: null,
      },
    );

    assert.equal(result.intent, "lights");
    assert.equal(result.source, "local");
    assert.match(result.reply, /HA_URL and HA_TOKEN/);
  });

  it("handles reminders without calling Groq", async () => {
    const result = await handleChat(
      { message: "remind me to water the plants" },
      {
        ha: mockHa({ configured: false }),
        groq: null,
      },
    );

    assert.equal(result.intent, "reminders");
    assert.equal(result.source, "local");
    assert.match(result.reply, /water the plants/i);
  });

  it("escalates unknown requests to Groq with HA tools when configured", async () => {
    let sawTools = false;
    const result = await handleChat(
      { message: "explain quantum foam briefly" },
      {
        ha: mockHa(),
        groq: {
          async chat(message, options) {
            assert.match(message, /quantum foam/i);
            assert.ok(options?.tools?.some((t) => t.function.name === "control_light"));
            sawTools = true;
            return "Tiny bark-sized answer from Groq.";
          },
        },
      },
    );

    assert.equal(result.intent, "unknown");
    assert.equal(result.source, "groq");
    assert.equal(sawTools, true);
    assert.equal(result.reply, "Tiny bark-sized answer from Groq.");
  });

  it("explains missing Groq key instead of failing hard", async () => {
    const result = await handleChat(
      { message: "write a haiku about biscuits" },
      {
        ha: mockHa({ configured: false }),
        groq: null,
      },
    );

    assert.equal(result.source, "local");
    assert.match(result.reply, /GROQ_API_KEY/i);
  });
});
