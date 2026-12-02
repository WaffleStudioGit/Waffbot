import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { createHomeAssistantClient } from "../src/clients/homeAssistant.js";
import { classifyIntent, handleChat } from "../src/router/intentRouter.js";
import { clearRemindersForTests, parseLightCommand, parseReminderCommand } from "../src/tools/index.js";

describe("intent classification", () => {
  it("routes light phrases locally", () => {
    assert.equal(classifyIntent("turn on the lights"), "lights");
    assert.equal(classifyIntent("Lights off"), "lights");
    assert.equal(classifyIntent("turn off the bedroom lights"), "lights");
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

  it("handles lights without calling Groq", async () => {
    let groqCalled = false;
    const result = await handleChat(
      { message: "turn off the lights" },
      {
        ha: createHomeAssistantClient(),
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
    assert.match(result.reply, /off/i);
  });

  it("handles reminders without calling Groq", async () => {
    const result = await handleChat(
      { message: "remind me to water the plants" },
      {
        ha: createHomeAssistantClient(),
        groq: null,
      },
    );

    assert.equal(result.intent, "reminders");
    assert.equal(result.source, "local");
    assert.match(result.reply, /water the plants/i);
  });

  it("escalates unknown requests to Groq when configured", async () => {
    const result = await handleChat(
      { message: "explain quantum foam briefly" },
      {
        ha: createHomeAssistantClient(),
        groq: {
          async chat(message) {
            assert.match(message, /quantum foam/i);
            return "Tiny bark-sized answer from Groq.";
          },
        },
      },
    );

    assert.equal(result.intent, "unknown");
    assert.equal(result.source, "groq");
    assert.equal(result.reply, "Tiny bark-sized answer from Groq.");
  });

  it("explains missing Groq key instead of failing hard", async () => {
    const result = await handleChat(
      { message: "write a haiku about biscuits" },
      {
        ha: createHomeAssistantClient(),
        groq: null,
      },
    );

    assert.equal(result.source, "local");
    assert.match(result.reply, /GROQ_API_KEY/i);
  });
});
