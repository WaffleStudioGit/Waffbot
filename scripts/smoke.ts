/**
 * Smoke script: boots an ephemeral server, hits health + local intents,
 * and optionally Groq if GROQ_API_KEY is present.
 */
import { loadConfig } from "../src/config.js";
import { createGroqClient } from "../src/clients/groq.js";
import { createHomeAssistantClient } from "../src/clients/homeAssistant.js";
import { createApp } from "../src/server/app.js";

async function postJson(baseUrl: string, path: string, body: unknown) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await response.json()) as Record<string, unknown>;
  return { status: response.status, json };
}

async function main(): Promise<void> {
  const config = loadConfig();
  const ha = createHomeAssistantClient({
    baseUrl: config.haBaseUrl,
    token: config.haToken,
  });
  const groq = config.groqApiKey
    ? createGroqClient({ apiKey: config.groqApiKey, model: config.groqModel })
    : null;

  const server = createApp({ deps: { ha, groq } });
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

    const lights = await postJson(baseUrl, "/v1/chat", { message: "turn on the lights" });
    if (lights.status !== 200 || lights.json.source !== "local" || lights.json.intent !== "lights") {
      throw new Error(`lights intent failed: ${JSON.stringify(lights)}`);
    }
    console.info("✓ local lights intent", lights.json.reply);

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
      console.info("✓ groq escalation", hard.json.reply);
    } else {
      console.info("• skipping Groq check (GROQ_API_KEY unset)");
    }

    console.info("Smoke OK");
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

main().catch((error) => {
  console.error("Smoke failed:", error);
  process.exitCode = 1;
});
