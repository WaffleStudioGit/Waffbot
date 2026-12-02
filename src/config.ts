export type AppConfig = {
  port: number;
  host: string;
  groqApiKey: string | undefined;
  groqModel: string;
  haBaseUrl: string | undefined;
  haToken: string | undefined;
};

function readInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) ? value : fallback;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    port: readInt("PORT", 8787),
    host: env.HOST ?? "127.0.0.1",
    groqApiKey: env.GROQ_API_KEY || undefined,
    groqModel: env.GROQ_MODEL ?? "llama-3.3-70b-versatile",
    haBaseUrl: env.HA_BASE_URL || undefined,
    haToken: env.HA_TOKEN || undefined,
  };
}
