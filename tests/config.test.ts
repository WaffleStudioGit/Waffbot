import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  loadConfig,
  requireGoveeApiKey,
  requireGroqApiKey,
  requireHomeAssistant,
} from "../src/config.js";

describe("loadConfig", () => {
  it("prefers HA_URL over HA_BASE_URL and reads GOVEE_API_KEY", () => {
    const config = loadConfig({
      HA_URL: "http://preferred:8123",
      HA_BASE_URL: "http://alias:8123",
      HA_TOKEN: "tok",
      GOVEE_API_KEY: "govee-test",
      GROQ_MODEL: "llama-3.3-70b-versatile",
    } as NodeJS.ProcessEnv);
    assert.equal(config.haUrl, "http://preferred:8123");
    assert.equal(config.haToken, "tok");
    assert.equal(config.goveeApiKey, "govee-test");
    assert.equal(config.groqModel, "llama-3.3-70b-versatile");
  });

  it("accepts HA_BASE_URL as alias", () => {
    const config = loadConfig({
      HA_BASE_URL: "http://alias:8123/",
      HA_TOKEN: "tok",
    } as NodeJS.ProcessEnv);
    assert.equal(config.haUrl, "http://alias:8123/");
  });

  it("require helpers fail clearly", () => {
    const empty = loadConfig({} as NodeJS.ProcessEnv);
    assert.throws(() => requireGroqApiKey(empty), /GROQ_API_KEY/);
    assert.throws(() => requireHomeAssistant(empty), /HA_URL and HA_TOKEN/);
    assert.throws(() => requireGoveeApiKey(empty), /GOVEE_API_KEY/);
  });
});
