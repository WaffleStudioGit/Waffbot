export type AppConfig = {
  port: number;
  host: string;
  groqApiKey: string | undefined;
  groqModel: string;
  haUrl: string | undefined;
  haToken: string | undefined;
  goveeApiKey: string | undefined;
};

function readInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) ? value : fallback;
}

function readOptional(env: NodeJS.ProcessEnv, ...names: string[]): string | undefined {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    port: readInt("PORT", 8787),
    host: env.HOST ?? "127.0.0.1",
    groqApiKey: readOptional(env, "GROQ_API_KEY"),
    groqModel: env.GROQ_MODEL?.trim() || "llama-3.3-70b-versatile",
    // HA_URL is preferred; HA_BASE_URL kept as alias from the scaffold.
    haUrl: readOptional(env, "HA_URL", "HA_BASE_URL"),
    haToken: readOptional(env, "HA_TOKEN"),
    goveeApiKey: readOptional(env, "GOVEE_API_KEY"),
  };
}

export function requireGroqApiKey(config: AppConfig): string {
  if (!config.groqApiKey) {
    throw new Error(
      "GROQ_API_KEY is required for the Groq chat/tool path (set via first-boot or .env; never commit real keys)",
    );
  }
  return config.groqApiKey;
}

export function requireHomeAssistant(config: AppConfig): { url: string; token: string } {
  if (!config.haUrl || !config.haToken) {
    throw new Error(
      "HA_URL and HA_TOKEN are required for Home Assistant light/service calls (HA_BASE_URL also accepted as an alias for HA_URL; set via first-boot or .env)",
    );
  }
  return { url: config.haUrl, token: config.haToken };
}

export function requireGoveeApiKey(config: AppConfig): string {
  if (!config.goveeApiKey) {
    throw new Error(
      "GOVEE_API_KEY is required for Govee light control (set via first-boot or .env; never commit real keys)",
    );
  }
  return config.goveeApiKey;
}
