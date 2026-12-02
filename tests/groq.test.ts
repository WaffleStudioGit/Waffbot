import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createGroqClient } from "../src/clients/groq.js";

describe("Groq client", () => {
  it("rejects empty api keys", () => {
    assert.throws(() => createGroqClient({ apiKey: "", model: "llama-3.3-70b-versatile" }), /GROQ_API_KEY/);
  });

  it("posts chat completions and returns content", async () => {
    let body: Record<string, unknown> | undefined;
    const client = createGroqClient({
      apiKey: "gsk_test",
      model: "llama-3.3-70b-versatile",
      fetchImpl: (async (_url, init) => {
        body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            choices: [{ message: { role: "assistant", content: "  Hello from Groq.  " } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }) as typeof fetch,
    });

    const reply = await client.chat("hi");
    assert.equal(reply, "Hello from Groq.");
    assert.equal(body?.model, "llama-3.3-70b-versatile");
    assert.ok(Array.isArray(body?.messages));
  });

  it("runs a tool-call round trip", async () => {
    let round = 0;
    const client = createGroqClient({
      apiKey: "gsk_test",
      model: "llama-3.3-70b-versatile",
      fetchImpl: (async () => {
        round += 1;
        if (round === 1) {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  finish_reason: "tool_calls",
                  message: {
                    role: "assistant",
                    content: null,
                    tool_calls: [
                      {
                        id: "call_1",
                        type: "function",
                        function: {
                          name: "control_light",
                          arguments: JSON.stringify({
                            entity_id: "light.kitchen",
                            action: "on",
                          }),
                        },
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: "assistant",
                  content: "Kitchen lights are on.",
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }) as typeof fetch,
    });

    const toolArgs: Array<{ name: string; args: Record<string, unknown> }> = [];
    const reply = await client.chat("please enable kitchen illumination somehow", {
      tools: [
        {
          type: "function",
          function: {
            name: "control_light",
            description: "Control lights",
            parameters: { type: "object", properties: {} },
          },
        },
      ],
      executeTool: async (name, args) => {
        toolArgs.push({ name, args });
        return JSON.stringify({ ok: true });
      },
    });

    assert.equal(reply, "Kitchen lights are on.");
    assert.equal(toolArgs.length, 1);
    assert.equal(toolArgs[0]!.name, "control_light");
    assert.equal(toolArgs[0]!.args.entity_id, "light.kitchen");
  });

  it("surfaces Groq HTTP errors", async () => {
    const client = createGroqClient({
      apiKey: "gsk_test",
      model: "llama-3.3-70b-versatile",
      fetchImpl: (async () =>
        new Response("nope", { status: 401 })) as typeof fetch,
    });
    await assert.rejects(() => client.chat("hi"), /Groq API error 401/);
  });
});
