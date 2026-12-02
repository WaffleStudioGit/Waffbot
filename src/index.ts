import { loadConfig } from "./config.js";
import { loadEnvFile } from "./envFile.js";
import { createGoveeClient } from "./clients/govee.js";
import { createGroqClient } from "./clients/groq.js";
import { createHomeAssistantClient } from "./clients/homeAssistant.js";
import { createApp } from "./server/app.js";
import { runFirstBoot } from "./setup/firstBoot.js";

async function main(): Promise<void> {
  loadEnvFile();
  let config = loadConfig();
  const boot = await runFirstBoot(config);
  config = boot.config;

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
    server.listen(config.port, config.host, () => resolve());
  });

  const backends = [
    `groq=${groq ? "on" : "off"}`,
    `govee=${govee.configured ? "on" : "off"}`,
    `ha=${ha.configured ? "on" : "off"}`,
  ].join(", ");

  console.info(`Waffbot listening on http://${config.host}:${config.port} (${backends})`);
  console.info('POST /v1/chat  { "message": "turn on the lights" }');
  console.info("GET  /health");
  console.info(`Clients: http://${config.host}:${config.port}/clients/quest/  (desktop: …/clients/desktop/renderer/)`);
  if (config.host === "127.0.0.1" || config.host === "localhost") {
    console.info("Tip: set HOST=0.0.0.0 for Quest / LAN clients.");
  }
  if (!govee.configured && !ha.configured) {
    console.info(
      "Tip: lights need GOVEE_API_KEY (preferred) or HA_URL + HA_TOKEN — re-run for first-boot prompts if you skipped them.",
    );
  }
  if (!groq) {
    console.info("Tip: set GROQ_API_KEY to escalate hard asks to Groq.");
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  // Never dump objects that might contain secrets from mis-wired clients.
  console.error(`Waffbot failed to start: ${message}`);
  process.exitCode = 1;
});
