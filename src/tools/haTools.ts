import type { GroqToolDefinition, GroqToolExecutor } from "../clients/groq.js";
import type { HomeAssistantClient, LightAction } from "../clients/homeAssistant.js";

export const HA_LIGHT_TOOL_NAME = "control_light";

export const haLightToolDefinition: GroqToolDefinition = {
  type: "function",
  function: {
    name: HA_LIGHT_TOOL_NAME,
    description:
      "Control a Home Assistant light entity: turn on, turn off, or toggle. Use when the user asks about lights in a way the local router did not already handle.",
    parameters: {
      type: "object",
      properties: {
        entity_id: {
          type: "string",
          description:
            'Home Assistant entity id, e.g. "light.kitchen" or "light.living_room"',
        },
        action: {
          type: "string",
          enum: ["on", "off", "toggle"],
          description: "Desired light action",
        },
      },
      required: ["entity_id", "action"],
    },
  },
};

export function createHaToolExecutor(ha: HomeAssistantClient): GroqToolExecutor {
  return async (name, args) => {
    if (name !== HA_LIGHT_TOOL_NAME) {
      return JSON.stringify({ ok: false, error: `Unknown tool: ${name}` });
    }

    if (!ha.configured) {
      return JSON.stringify({
        ok: false,
        error:
          "HA_URL and HA_TOKEN are required for Home Assistant light control",
      });
    }

    const entityId = typeof args.entity_id === "string" ? args.entity_id.trim() : "";
    const action = args.action;
    if (!entityId) {
      return JSON.stringify({ ok: false, error: "entity_id is required" });
    }
    if (action !== "on" && action !== "off" && action !== "toggle") {
      return JSON.stringify({
        ok: false,
        error: 'action must be "on", "off", or "toggle"',
      });
    }

    const result = await ha.setLight(entityId, action as LightAction);
    return JSON.stringify({
      ok: true,
      entity_id: result.entityId,
      action: result.action,
      transport: result.transport,
    });
  };
}

export function groqHaTools(ha: HomeAssistantClient): {
  tools: GroqToolDefinition[];
  executeTool: GroqToolExecutor;
} {
  return {
    tools: ha.configured ? [haLightToolDefinition] : [],
    executeTool: createHaToolExecutor(ha),
  };
}
