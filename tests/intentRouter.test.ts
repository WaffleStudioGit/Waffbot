import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { createGoveeClient, type GoveeClient, type GoveeDevice } from "../src/clients/govee.js";
import { createHomeAssistantClient } from "../src/clients/homeAssistant.js";
import { classifyIntent, handleChat } from "../src/router/intentRouter.js";
import {
  clearRemindersForTests,
  parseLightCommand,
  parseReminderCommand,
} from "../src/tools/index.js";

const kitchenLight: GoveeDevice = {
  sku: "H605C",
  device: "AA:BB:CC:DD:EE:FF:00:11",
  deviceName: "Kitchen Strip",
  type: "devices.types.light",
  capabilities: [
    { type: "devices.capabilities.on_off", instance: "powerSwitch" },
    { type: "devices.capabilities.range", instance: "brightness" },
  ],
};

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

function mockGovee(overrides?: {
  configured?: boolean;
  devices?: GoveeDevice[];
  setPower?: GoveeClient["setPower"];
  toggle?: GoveeClient["toggle"];
  setBrightness?: GoveeClient["setBrightness"];
}): GoveeClient {
  const configured = overrides?.configured ?? true;
  const devices = overrides?.devices ?? [kitchenLight];
  return {
    configured,
    async listDevices() {
      return devices;
    },
    async getDeviceState(device) {
      return {
        ...device,
        deviceName: "deviceName" in device ? String(device.deviceName) : "Light",
        capabilities: [
          {
            type: "devices.capabilities.on_off",
            instance: "powerSwitch",
            state: { value: 1 },
          },
        ],
      };
    },
    async setPower(device, on) {
      if (overrides?.setPower) return overrides.setPower(device, on);
      return {
        ok: true as const,
        sku: device.sku,
        device: device.device,
        deviceName: device.deviceName,
        action: on ? ("on" as const) : ("off" as const),
      };
    },
    async toggle(device) {
      if (overrides?.toggle) return overrides.toggle(device);
      return {
        ok: true as const,
        sku: device.sku,
        device: device.device,
        deviceName: device.deviceName,
        action: "off" as const,
      };
    },
    async setBrightness(device, brightness) {
      if (overrides?.setBrightness) return overrides.setBrightness(device, brightness);
      return {
        ok: true as const,
        sku: device.sku,
        device: device.device,
        deviceName: device.deviceName,
        action: "brightness" as const,
        brightness,
      };
    },
    async findLights(query) {
      const name = query?.name?.toLowerCase();
      const room = query?.room?.toLowerCase();
      if (!name && !room) return devices;
      return devices.filter((d) => {
        const label = d.deviceName.toLowerCase();
        if (name && label.includes(name)) return true;
        if (room && label.includes(room)) return true;
        return false;
      });
    },
  };
}

describe("intent classification", () => {
  it("routes light phrases locally", () => {
    assert.equal(classifyIntent("turn on the lights"), "lights");
    assert.equal(classifyIntent("Lights off"), "lights");
    assert.equal(classifyIntent("turn off the bedroom lights"), "lights");
    assert.equal(classifyIntent("toggle the kitchen lights"), "lights");
    assert.equal(classifyIntent("set bedroom lights to 40%"), "lights");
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

  it("extracts brightness", () => {
    const cmd = parseLightCommand("set bedroom lights to 40%");
    assert.ok(cmd);
    assert.equal(cmd.area, "bedroom");
    assert.equal(cmd.brightness, 40);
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

  it("handles lights locally via Govee without calling Groq", async () => {
    let groqCalled = false;
    let powered: { name: string; on: boolean } | undefined;
    const result = await handleChat(
      { message: "turn off the kitchen lights" },
      {
        govee: mockGovee({
          setPower: async (device, on) => {
            powered = { name: device.deviceName, on };
            return {
              ok: true,
              sku: device.sku,
              device: device.device,
              deviceName: device.deviceName,
              action: on ? "on" : "off",
            };
          },
        }),
        ha: mockHa({ configured: false }),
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
    assert.equal(powered?.on, false);
    assert.equal(powered?.name, "Kitchen Strip");
    assert.equal(result.details?.backend, "govee");
    assert.equal(result.details?.stub, false);
    assert.match(result.reply, /kitchen strip|govee/i);
  });

  it("routes Govee on / off / toggle locally", async () => {
    const actions: string[] = [];
    const govee = mockGovee({
      setPower: async (device, on) => {
        actions.push(on ? "on" : "off");
        return {
          ok: true,
          sku: device.sku,
          device: device.device,
          deviceName: device.deviceName,
          action: on ? "on" : "off",
        };
      },
      toggle: async (device) => {
        actions.push("toggle");
        return {
          ok: true,
          sku: device.sku,
          device: device.device,
          deviceName: device.deviceName,
          action: "off",
        };
      },
    });
    const deps = { govee, ha: mockHa({ configured: false }), groq: null };

    for (const [message, expect] of [
      ["turn on the kitchen lights", "on"],
      ["turn off the kitchen lights", "off"],
      ["toggle the kitchen lights", "toggle"],
    ] as const) {
      const result = await handleChat({ message }, deps);
      assert.equal(result.intent, "lights");
      assert.equal(result.source, "local");
      assert.equal(result.details?.backend, "govee");
      assert.ok(actions.includes(expect), `missing action ${expect}`);
      assert.match(result.reply, /woof|on it|waffles|tail wag/i);
    }
  });

  it("falls back to HA when Govee is not configured", async () => {
    let lightCalled: { entityId: string; action: string } | undefined;
    const result = await handleChat(
      { message: "turn off the lights" },
      {
        govee: mockGovee({ configured: false }),
        ha: mockHa({
          setLight: async (entityId, action) => {
            lightCalled = { entityId, action };
            return { ok: true, entityId, action, transport: "rest" };
          },
        }),
        groq: null,
      },
    );

    assert.equal(result.intent, "lights");
    assert.equal(result.details?.backend, "home_assistant");
    assert.equal(lightCalled?.action, "off");
  });

  it("returns a clear error when lights are requested without Govee or HA", async () => {
    const result = await handleChat(
      { message: "turn on the lights" },
      {
        govee: createGoveeClient(),
        ha: createHomeAssistantClient(),
        groq: null,
      },
    );

    assert.equal(result.intent, "lights");
    assert.equal(result.source, "local");
    assert.match(result.reply, /GOVEE_API_KEY/);
  });

  it("handles reminders without calling Groq", async () => {
    const result = await handleChat(
      { message: "remind me to water the plants" },
      {
        govee: mockGovee({ configured: false }),
        ha: mockHa({ configured: false }),
        groq: null,
      },
    );

    assert.equal(result.intent, "reminders");
    assert.equal(result.source, "local");
    assert.match(result.reply, /water the plants/i);
  });

  it("escalates unknown requests to Groq with Govee + HA tools when configured", async () => {
    let sawTools = false;
    const result = await handleChat(
      { message: "explain quantum foam briefly" },
      {
        govee: mockGovee(),
        ha: mockHa(),
        groq: {
          async chat(message, options) {
            assert.match(message, /quantum foam/i);
            const names = options?.tools?.map((t) => t.function.name) ?? [];
            assert.ok(names.includes("control_govee_light"));
            assert.ok(names.includes("control_light"));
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
        govee: mockGovee({ configured: false }),
        ha: mockHa({ configured: false }),
        groq: null,
      },
    );

    assert.equal(result.source, "local");
    assert.match(result.reply, /GROQ_API_KEY/i);
  });
});
