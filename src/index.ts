import { loadConfig } from "./config.js";
import { createGoveeClient } from "./clients/govee.js";
import { createGroqClient } from "./clients/groq.js";
import { createHomeAssistantClient } from "./clients/homeAssistant.js";
import { createApp } from "./server/app.js";

async function main(): Promise<void> {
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
    server.listen(config.port, config.host, () => resolve());
  });

  console.info(
    `Waffbot listening on http://${config.host}:${config.port} (groq=${groq ? "enabled" : "disabled"}, govee=${govee.configured ? "enabled" : "disabled"}, ha=${ha.configured ? "enabled" : "disabled"}, model=${config.groqModel})`,
  );
  console.info('POST /v1/chat  { "message": "turn on the lights" }');
  console.info("GET  /health");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
