import type { GoveeClient } from "../clients/govee.js";
import type { GroqToolDefinition, GroqToolExecutor } from "../clients/groq.js";
import type { HomeAssistantClient } from "../clients/homeAssistant.js";
import {
  createGoveeToolExecutor,
  GOVEE_LIGHT_TOOL_NAME,
  goveeLightToolDefinition,
} from "./goveeTools.js";
import {
  createHaToolExecutor,
  HA_LIGHT_TOOL_NAME,
  haLightToolDefinition,
} from "./haTools.js";

/**
 * Groq tools for lights: Govee first when configured, HA kept when configured.
 */
export function groqLightTools(deps: {
  govee: GoveeClient;
  ha: HomeAssistantClient;
}): {
  tools: GroqToolDefinition[];
  executeTool: GroqToolExecutor;
} {
  const tools: GroqToolDefinition[] = [];
  if (deps.govee.configured) tools.push(goveeLightToolDefinition);
  if (deps.ha.configured) tools.push(haLightToolDefinition);

  const goveeExec = createGoveeToolExecutor(deps.govee);
  const haExec = createHaToolExecutor(deps.ha);

  const executeTool: GroqToolExecutor = async (name, args) => {
    if (name === GOVEE_LIGHT_TOOL_NAME) return goveeExec(name, args);
    if (name === HA_LIGHT_TOOL_NAME) return haExec(name, args);
    return JSON.stringify({ ok: false, error: `Unknown tool: ${name}` });
  };

  return { tools, executeTool };
}
