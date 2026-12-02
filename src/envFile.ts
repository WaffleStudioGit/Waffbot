import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export type EnvMap = Record<string, string>;

/** Absolute path to the project `.env` (cwd-relative). */
export function defaultEnvPath(cwd: string = process.cwd()): string {
  return resolve(cwd, ".env");
}

/**
 * Parse a dotenv-style file into a map.
 * Supports simple KEY=VALUE / KEY="VALUE" / KEY='VALUE' lines.
 * Does not expand variables or interpolate.
 */
export function parseEnvFile(contents: string): EnvMap {
  const result: EnvMap = {};
  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

export function readEnvFile(path: string): EnvMap {
  if (!existsSync(path)) return {};
  return parseEnvFile(readFileSync(path, "utf8"));
}

/**
 * Load `.env` into `process.env` without overwriting existing vars.
 * Never logs values.
 */
export function loadEnvFile(
  path: string = defaultEnvPath(),
  env: NodeJS.ProcessEnv = process.env,
): EnvMap {
  const parsed = readEnvFile(path);
  for (const [key, value] of Object.entries(parsed)) {
    if (env[key] === undefined) {
      env[key] = value;
    }
  }
  return parsed;
}

function escapeEnvValue(value: string): string {
  if (/[\s#"']/.test(value) || value === "") {
    return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  }
  return value;
}

/**
 * Merge keys into an existing `.env` file (or create one).
 * Preserves unrelated lines/comments when possible; replaces matching KEY= lines.
 * Never logs secret values.
 */
export function upsertEnvFile(path: string, updates: EnvMap): void {
  const keys = Object.keys(updates);
  if (keys.length === 0) return;

  const existing = existsSync(path) ? readFileSync(path, "utf8") : "";
  const lines = existing.length > 0 ? existing.split(/\r?\n/) : [];
  const seen = new Set<string>();
  const next: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      next.push(line);
      continue;
    }
    const eq = trimmed.indexOf("=");
    if (eq <= 0) {
      next.push(line);
      continue;
    }
    const key = trimmed.slice(0, eq).trim();
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      next.push(`${key}=${escapeEnvValue(updates[key]!)}`);
      seen.add(key);
    } else {
      next.push(line);
    }
  }

  const missing = keys.filter((k) => !seen.has(k));
  if (missing.length > 0) {
    if (next.length > 0 && next[next.length - 1] !== "") {
      next.push("");
    }
    if (!existing.includes("Waffbot first-boot")) {
      next.push("# Added by Waffbot first-boot setup (never commit real keys)");
    }
    for (const key of missing) {
      next.push(`${key}=${escapeEnvValue(updates[key]!)}`);
    }
  }

  const body = `${next.join("\n").replace(/\n+$/, "")}\n`;
  writeFileSync(path, body, { encoding: "utf8", mode: 0o600 });
}
