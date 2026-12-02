import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { loadConfig } from "../src/config.js";
import { planFirstBoot, runFirstBoot, type FirstBootIo } from "../src/setup/firstBoot.js";

const temps: string[] = [];

afterEach(() => {
  while (temps.length > 0) {
    const dir = temps.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function tempEnvPath(): string {
  const dir = mkdtempSync(join(tmpdir(), "waffbot-boot-"));
  temps.push(dir);
  return join(dir, ".env");
}

describe("planFirstBoot", () => {
  it("skips when all keys present", () => {
    const plan = planFirstBoot(
      loadConfig({
        GOVEE_API_KEY: "g",
        GROQ_API_KEY: "r",
        HA_URL: "http://ha",
        HA_TOKEN: "t",
      } as NodeJS.ProcessEnv),
    );
    assert.equal(plan.shouldPrompt, false);
    assert.deepEqual(plan.missing, []);
  });

  it("flags missing Govee and Groq", () => {
    const plan = planFirstBoot(loadConfig({} as NodeJS.ProcessEnv));
    assert.equal(plan.shouldPrompt, true);
    assert.deepEqual(plan.missing, ["GOVEE_API_KEY", "GROQ_API_KEY"]);
    assert.equal(plan.haIncomplete, true);
  });

  it("prompts when HA is only half-configured", () => {
    const plan = planFirstBoot(
      loadConfig({
        GOVEE_API_KEY: "g",
        GROQ_API_KEY: "r",
        HA_URL: "http://ha",
      } as NodeJS.ProcessEnv),
    );
    assert.equal(plan.shouldPrompt, true);
    assert.equal(plan.haIncomplete, true);
  });
});

describe("runFirstBoot", () => {
  it("no-ops when skipSetup is set", async () => {
    const envPath = tempEnvPath();
    const messages: string[] = [];
    const io: FirstBootIo = {
      isInteractive: true,
      skipSetup: true,
      envPath,
      say: (m) => messages.push(m),
      ask: async () => {
        throw new Error("should not ask");
      },
    };
    const result = await runFirstBoot(loadConfig({} as NodeJS.ProcessEnv), io, {});
    assert.equal(result.ran, false);
    assert.deepEqual(result.wrote, []);
    assert.deepEqual(messages, []);
  });

  it("writes prompted keys to .env without echoing secrets in say()", async () => {
    const envPath = tempEnvPath();
    const messages: string[] = [];
    const answers = [
      "govee-test-key",
      "groq-test-key",
      "y",
      "http://homeassistant.local:8123",
      "ha-token-test",
    ];
    const io: FirstBootIo = {
      isInteractive: true,
      skipSetup: false,
      envPath,
      say: (m) => messages.push(m),
      ask: async () => answers.shift() ?? "",
    };
    const env: NodeJS.ProcessEnv = {};
    const result = await runFirstBoot(loadConfig(env), io, env);

    assert.equal(result.ran, true);
    assert.ok(result.wrote.includes("GOVEE_API_KEY"));
    assert.ok(result.wrote.includes("GROQ_API_KEY"));
    assert.ok(result.wrote.includes("HA_URL"));
    assert.ok(result.wrote.includes("HA_TOKEN"));
    assert.equal(result.config.goveeApiKey, "govee-test-key");
    assert.equal(result.config.groqApiKey, "groq-test-key");

    const file = readFileSync(envPath, "utf8");
    assert.match(file, /GOVEE_API_KEY=govee-test-key/);
    assert.match(file, /GROQ_API_KEY=groq-test-key/);
    assert.match(file, /HA_TOKEN=ha-token-test/);

    const dumped = messages.join("\n");
    assert.doesNotMatch(dumped, /govee-test-key/);
    assert.doesNotMatch(dumped, /groq-test-key/);
    assert.doesNotMatch(dumped, /ha-token-test/);
  });

  it("explains non-interactive missing keys without writing", async () => {
    const envPath = tempEnvPath();
    const messages: string[] = [];
    const io: FirstBootIo = {
      isInteractive: false,
      skipSetup: false,
      envPath,
      say: (m) => messages.push(m),
      ask: async () => {
        throw new Error("should not ask");
      },
    };
    const result = await runFirstBoot(loadConfig({} as NodeJS.ProcessEnv), io, {});
    assert.equal(result.ran, false);
    assert.match(messages.join("\n"), /first-boot|terminal|\.env/i);
  });
});
