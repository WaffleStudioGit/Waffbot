/**
 * Smoke / checklist:
 * 1) Always: mocked Govee lights on / off / toggle routing (no network).
 * 2) Always: ephemeral server health + reminder + missing-config lights path.
 * 3) Optional live: Govee / HA / Groq only when credentials are set.
 *
 * Never invents credentials. Set WAFFBOT_SKIP_SETUP=1 (defaulted here).
 */
process.env.WAFFBOT_SKIP_SETUP ??= "1";

import { loadEnvFile } from "../src/envFile.js";
import { loadConfig } from "../src/config.js";
import { createGoveeClient, type GoveeClient, type GoveeDevice } from "../src/clients/govee.js";
import { createGroqClient } from "../src/clients/groq.js";
import { createHomeAssistantClient } from "../src/clients/homeAssistant.js";
import { handleChat } from "../src/router/intentRouter.js";
import { createApp } from "../src/server/app.js";

loadEnvFile();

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

function mockGovee(): { client: GoveeClient; actions: string[] } {
  const actions: string[] = [];
  const client: GoveeClient = {
    configured: true,
    async listDevices() {
      return [kitchenLight];
    },
    async getDeviceState(device) {
      return {
        ...device,
        deviceName: kitchenLight.deviceName,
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
      actions.push(on ? "on" : "off");
      return {
        ok: true,
        sku: device.sku,
        device: device.device,
        deviceName: device.deviceName,
        action: on ? "on" : "off",
      };
    },
    async toggle(device) {
      actions.push("toggle");
      return {
        ok: true,
        sku: device.sku,
        device: device.device,
        deviceName: device.deviceName,
        action: "off",
      };
    },
    async setBrightness(device, brightness) {
      actions.push(`brightness:${brightness}`);
      return {
        ok: true,
        sku: device.sku,
        device: device.device,
        deviceName: device.deviceName,
        action: "brightness",
        brightness,
      };
    },
    async findLights(query) {
      const room = query?.room?.toLowerCase();
      if (!room || kitchenLight.deviceName.toLowerCase().includes(room)) {
        return [kitchenLight];
      }
      return [];
    },
  };
  return { client, actions };
}

async function postJson(baseUrl: string, path: string, body: unknown) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await response.json()) as Record<string, unknown>;
  return { status: response.status, json };
}

async function runMockedLightsChecklist(): Promise<void> {
  console.info("── Mocked lights checklist ──");
  const { client, actions } = mockGovee();
  const ha = createHomeAssistantClient();
  const cases: Array<{ message: string; expect: string }> = [
    { message: "turn on the kitchen lights", expect: "on" },
    { message: "turn off the kitchen lights", expect: "off" },
    { message: "toggle the kitchen lights", expect: "toggle" },
  ];

  for (const c of cases) {
    const result = await handleChat(
      { message: c.message },
      { govee: client, ha, groq: null },
    );
    if (result.intent !== "lights" || result.source !== "local") {
      throw new Error(`checklist failed for "${c.message}": ${JSON.stringify(result)}`);
    }
    if (result.details?.error) {
      throw new Error(`checklist error for "${c.message}": ${JSON.stringify(result)}`);
    }
    if (!actions.includes(c.expect)) {
      throw new Error(
        `expected Govee action "${c.expect}" for "${c.message}", got [${actions.join(", ")}]`,
      );
    }
    console.info(`✓ mocked ${c.expect}`, result.reply);
  }

  // HA fallback routing
  let haAction: string | undefined;
  const haOnly = await handleChat(
    { message: "turn on the lights" },
    {
      govee: createGoveeClient(),
      ha: {
        configured: true,
        async ping() {
          return { ok: true as const, method: "rest" as const };
        },
        async getState() {
          return {};
        },
        async callService() {
          return null;
        },
        async setLight(entityId, action) {
          haAction = action;
          return { ok: true as const, entityId, action, transport: "rest" as const };
        },
      },
      groq: null,
    },
  );
  if (haOnly.details?.backend !== "home_assistant" || haAction !== "on") {
    throw new Error(`HA fallback checklist failed: ${JSON.stringify(haOnly)}`);
  }
  console.info("✓ mocked HA fallback routing", haOnly.reply);

  // Groq escalation path (mocked)
  const groq = await handleChat(
    { message: "what is a biscuit in one word?" },
    {
      govee: createGoveeClient(),
      ha: createHomeAssistantClient(),
      groq: {
        async chat() {
          return "Treat. Woof.";
        },
      },
    },
  );
  if (groq.source !== "groq") {
    throw new Error(`Groq routing checklist failed: ${JSON.stringify(groq)}`);
  }
  console.info("✓ mocked Groq escalation", groq.reply);
}

async function main(): Promise<void> {
  await runMockedLightsChecklist();

  console.info("── Server smoke ──");
  const config = loadConfig();
  const govee = createGoveeClient({ apiKey: config.goveeApiKey });
  const ha = createHomeAssistantClient({
    url: config.haUrl,
    token: config.haToken,
  });
  const groq = config.groqApiKey
    ? createGroqClient({ apiKey: config.groqApiKey, model: config.groqModel })
    : null;

  const server = createApp({ deps: { govee, ha, groq } });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Failed to bind ephemeral port");
  }
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const health = await fetch(`${baseUrl}/health`);
    if (!health.ok) throw new Error(`health failed: ${health.status}`);
    console.info("✓ GET /health");

    if (govee.configured) {
      const devices = await govee.listDevices();
      console.info(`✓ live Govee list devices (${devices.length})`);

      for (const message of [
        "turn on the lights",
        "turn off the lights",
        "toggle the lights",
      ]) {
        const lights = await postJson(baseUrl, "/v1/chat", { message });
        if (
          lights.status !== 200 ||
          lights.json.source !== "local" ||
          lights.json.intent !== "lights"
        ) {
          throw new Error(`live lights "${message}" failed: ${JSON.stringify(lights)}`);
        }
        const details = lights.json.details as Record<string, unknown> | undefined;
        if (details?.error) {
          throw new Error(`live lights "${message}" error: ${JSON.stringify(lights)}`);
        }
        console.info(`✓ live Govee ${message}`, lights.json.reply);
      }
    } else if (ha.configured) {
      const ping = await ha.ping("rest");
      if (!ping.ok) throw new Error("HA REST ping failed");
      console.info("✓ live Home Assistant REST ping", ping.message ?? "");

      const lights = await postJson(baseUrl, "/v1/chat", {
        message: "turn on the lights",
      });
      if (
        lights.status !== 200 ||
        lights.json.source !== "local" ||
        lights.json.intent !== "lights"
      ) {
        throw new Error(`lights intent failed: ${JSON.stringify(lights)}`);
      }
      const details = lights.json.details as Record<string, unknown> | undefined;
      if (details?.error) {
        throw new Error(`lights HA call failed: ${JSON.stringify(lights)}`);
      }
      console.info("✓ live HA lights intent", lights.json.reply);
    } else {
      console.info("• skipping live lights check (GOVEE_API_KEY and HA creds unset)");

      const lights = await postJson(baseUrl, "/v1/chat", {
        message: "turn on the lights",
      });
      if (lights.status !== 200 || lights.json.intent !== "lights") {
        throw new Error(`lights missing-config path failed: ${JSON.stringify(lights)}`);
      }
      const reply = String(lights.json.reply);
      if (!reply.includes("GOVEE_API_KEY") && !reply.includes("HA_URL")) {
        throw new Error(`expected clear light config error, got: ${JSON.stringify(lights)}`);
      }
      console.info("✓ lights path fails clearly without Govee/HA credentials");
    }

    const reminder = await postJson(baseUrl, "/api/command", {
      message: "remind me to check the oven in 20 minutes",
    });
    if (
      reminder.status !== 200 ||
      reminder.json.source !== "local" ||
      reminder.json.intent !== "reminders"
    ) {
      throw new Error(`reminder intent failed: ${JSON.stringify(reminder)}`);
    }
    console.info("✓ local reminder intent", reminder.json.reply);

    if (groq) {
      const hard = await postJson(baseUrl, "/v1/chat", {
        message: "In one short sentence, what is Waffbot?",
      });
      if (hard.status !== 200 || hard.json.source !== "groq") {
        throw new Error(`groq escalation failed: ${JSON.stringify(hard)}`);
      }
      console.info("✓ live groq escalation", hard.json.reply);
    } else {
      console.info("• skipping live Groq check (GROQ_API_KEY unset)");
    }

    console.info("Smoke OK");
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

main().catch((error) => {
  console.error("Smoke failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
