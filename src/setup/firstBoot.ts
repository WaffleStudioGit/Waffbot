import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import type { AppConfig } from "../config.js";
import { defaultEnvPath, upsertEnvFile, type EnvMap } from "../envFile.js";

export type FirstBootPrompt = {
  key: "GOVEE_API_KEY" | "GROQ_API_KEY" | "HA_URL" | "HA_TOKEN";
  label: string;
  required: boolean;
  hint: string;
};

export type FirstBootPlan = {
  /** True when we should run interactive prompts. */
  shouldPrompt: boolean;
  /** Keys we will ask for (before optional HA branch). */
  missing: Array<"GOVEE_API_KEY" | "GROQ_API_KEY">;
  /** Whether HA pair is incomplete (prompt optional configure). */
  haIncomplete: boolean;
  reason: string;
};

export type FirstBootIo = {
  isInteractive: boolean;
  ask: (question: string) => Promise<string>;
  say: (message: string) => void;
  envPath: string;
  skipSetup: boolean;
};

export function planFirstBoot(config: AppConfig): FirstBootPlan {
  const missing: Array<"GOVEE_API_KEY" | "GROQ_API_KEY"> = [];
  if (!config.goveeApiKey) missing.push("GOVEE_API_KEY");
  if (!config.groqApiKey) missing.push("GROQ_API_KEY");
  const haIncomplete = !config.haUrl || !config.haToken;

  if (missing.length === 0 && !haIncomplete) {
    return {
      shouldPrompt: false,
      missing,
      haIncomplete: false,
      reason: "all_keys_present",
    };
  }

  // Still prompt when core keys missing, or when HA is half-set (help finish).
  const shouldPrompt =
    missing.length > 0 || Boolean(config.haUrl) !== Boolean(config.haToken);

  return {
    shouldPrompt,
    missing,
    haIncomplete,
    reason: shouldPrompt ? "missing_or_partial_keys" : "optional_ha_only",
  };
}

function createDefaultIo(envPath: string = defaultEnvPath()): FirstBootIo {
  const skipSetup =
    process.env.WAFFBOT_SKIP_SETUP === "1" ||
    process.env.CI === "true" ||
    process.env.CI === "1";

  return {
    isInteractive: Boolean(input.isTTY && output.isTTY),
    skipSetup,
    envPath,
    say(message: string) {
      console.info(message);
    },
    async ask(question: string) {
      const rl = createInterface({ input, output, terminal: true });
      try {
        const answer = await rl.question(question);
        return answer.trim();
      } finally {
        rl.close();
      }
    },
  };
}

function applyUpdatesToEnv(updates: EnvMap, env: NodeJS.ProcessEnv = process.env): void {
  for (const [key, value] of Object.entries(updates)) {
    env[key] = value;
  }
}

/**
 * Interactive first-boot: prompt for missing API keys and write `.env`.
 * Never logs secret values. No-ops when non-interactive, skipped, or complete.
 */
export async function runFirstBoot(
  config: AppConfig,
  io: FirstBootIo = createDefaultIo(),
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ ran: boolean; wrote: string[]; config: AppConfig }> {
  const plan = planFirstBoot(config);

  if (io.skipSetup) {
    return { ran: false, wrote: [], config };
  }

  if (!plan.shouldPrompt) {
    return { ran: false, wrote: [], config };
  }

  if (!io.isInteractive) {
    io.say(
      "Waffbot: some API keys are missing. Re-run in a terminal (`npm run dev`) for first-boot prompts, or copy `.env.example` → `.env`.",
    );
    return { ran: false, wrote: [], config };
  }

  io.say("");
  io.say("── Waffbot first-boot setup ──");
  io.say("I'll save keys to .env (gitignored). Never paste secrets into chat.");
  io.say("Press Enter to skip any prompt you want to fill in later.");
  io.say("");

  const updates: EnvMap = {};

  if (plan.missing.includes("GOVEE_API_KEY")) {
    const value = await io.ask(
      "GOVEE_API_KEY (Govee Home app → Developer API key, preferred lights): ",
    );
    if (value) updates.GOVEE_API_KEY = value;
  }

  if (plan.missing.includes("GROQ_API_KEY")) {
    const value = await io.ask("GROQ_API_KEY (console.groq.com — hard asks / tools): ");
    if (value) updates.GROQ_API_KEY = value;
  }

  const wantHa =
    Boolean(config.haUrl) !== Boolean(config.haToken)
      ? true
      : plan.haIncomplete
        ? /^(y|yes)$/i.test(
            await io.ask("Configure Home Assistant lights fallback too? [y/N] "),
          )
        : false;

  if (wantHa) {
    if (!config.haUrl) {
      const url = await io.ask("HA_URL (e.g. http://homeassistant.local:8123): ");
      if (url) updates.HA_URL = url;
    }
    if (!config.haToken) {
      const token = await io.ask("HA_TOKEN (HA long-lived access token): ");
      if (token) updates.HA_TOKEN = token;
    }
  }

  const wrote = Object.keys(updates);
  if (wrote.length === 0) {
    io.say("No keys entered — continuing with whatever is already configured.");
    io.say("");
    return { ran: true, wrote: [], config };
  }

  upsertEnvFile(io.envPath, updates);
  applyUpdatesToEnv(updates, env);

  // Reload config from updated env (no secret logging).
  const { loadConfig } = await import("../config.js");
  const next = loadConfig(env);

  io.say(`Saved ${wrote.join(", ")} to .env. Tail wag — you're set.`);
  io.say("");
  return { ran: true, wrote, config: next };
}
