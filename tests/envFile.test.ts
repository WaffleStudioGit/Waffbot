import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import {
  loadEnvFile,
  parseEnvFile,
  readEnvFile,
  upsertEnvFile,
} from "../src/envFile.js";

const temps: string[] = [];

afterEach(() => {
  while (temps.length > 0) {
    const dir = temps.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "waffbot-env-"));
  temps.push(dir);
  return dir;
}

describe("parseEnvFile", () => {
  it("parses keys, quotes, and ignores comments", () => {
    const parsed = parseEnvFile(`
# comment
GOVEE_API_KEY=abc123
GROQ_API_KEY="quoted value"
EMPTY=
HA_URL='http://ha.local:8123'
`);
    assert.equal(parsed.GOVEE_API_KEY, "abc123");
    assert.equal(parsed.GROQ_API_KEY, "quoted value");
    assert.equal(parsed.EMPTY, "");
    assert.equal(parsed.HA_URL, "http://ha.local:8123");
  });
});

describe("loadEnvFile / upsertEnvFile", () => {
  it("loads into env without overwriting existing values", () => {
    const dir = tempDir();
    const path = join(dir, ".env");
    writeFileSync(path, "GOVEE_API_KEY=from-file\nGROQ_API_KEY=file-groq\n");
    const env: NodeJS.ProcessEnv = { GROQ_API_KEY: "already-set" };
    loadEnvFile(path, env);
    assert.equal(env.GOVEE_API_KEY, "from-file");
    assert.equal(env.GROQ_API_KEY, "already-set");
  });

  it("upserts keys while preserving unrelated lines", () => {
    const dir = tempDir();
    const path = join(dir, ".env");
    writeFileSync(
      path,
      "# keep me\nPORT=8787\nGOVEE_API_KEY=old\n",
      "utf8",
    );
    upsertEnvFile(path, {
      GOVEE_API_KEY: "new-secret",
      GROQ_API_KEY: "groq-secret",
    });
    const text = readFileSync(path, "utf8");
    assert.match(text, /# keep me/);
    assert.match(text, /PORT=8787/);
    assert.match(text, /GOVEE_API_KEY=new-secret/);
    assert.match(text, /GROQ_API_KEY=groq-secret/);
    const map = readEnvFile(path);
    assert.equal(map.GOVEE_API_KEY, "new-secret");
    assert.equal(map.GROQ_API_KEY, "groq-secret");
  });
});
