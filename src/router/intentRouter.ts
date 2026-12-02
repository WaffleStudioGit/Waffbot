import type { GoveeClient } from "../clients/govee.js";
import type { HomeAssistantClient } from "../clients/homeAssistant.js";
import type { GroqClient } from "../clients/groq.js";
import { flavorErrorReply } from "../persona.js";
import { groqLightTools } from "../tools/lightTools.js";
import {
  parseLightCommand,
  parseReminderCommand,
  runLightTool,
  runReminderTool,
} from "../tools/index.js";

export type IntentName = "lights" | "reminders" | "unknown";
export type ReplySource = "local" | "groq";

export type ChatRequest = {
  message: string;
};

export type ChatResponse = {
  reply: string;
  intent: IntentName;
  source: ReplySource;
  details?: Record<string, unknown>;
};

export type IntentRouterDeps = {
  govee: GoveeClient;
  ha: HomeAssistantClient;
  groq: GroqClient | null;
};

export function classifyIntent(message: string): IntentName {
  if (parseLightCommand(message)) return "lights";
  if (parseReminderCommand(message)) return "reminders";
  return "unknown";
}

export async function handleChat(
  request: ChatRequest,
  deps: IntentRouterDeps,
): Promise<ChatResponse> {
  const message = request.message?.trim() ?? "";
  if (!message) {
    return {
      reply:
        "Woof — say something and I'll chase it: lights, reminders, or a harder ask for Groq.",
      intent: "unknown",
      source: "local",
    };
  }

  const light = parseLightCommand(message);
  if (light) {
    try {
      const result = await runLightTool(light, { govee: deps.govee, ha: deps.ha });
      return {
        reply: result.reply,
        intent: "lights",
        source: "local",
        details: {
          action: result.action,
          entityId: result.entityId,
          stub: false,
          backend: result.backend,
          transport: result.transport,
          devices: result.devices,
          brightness: result.brightness,
        },
      };
    } catch (error) {
      const errMessage = error instanceof Error ? error.message : String(error);
      return {
        reply: flavorErrorReply(`Couldn't flip those lights — ${errMessage}`),
        intent: "lights",
        source: "local",
        details: {
          action: light.action,
          entityId: light.entityId,
          stub: false,
          error: errMessage,
        },
      };
    }
  }

  const reminder = parseReminderCommand(message);
  if (reminder) {
    const result = await runReminderTool(reminder);
    return {
      reply: result.reply,
      intent: "reminders",
      source: "local",
      details: { reminder: result.reminder, stub: true },
    };
  }

  if (!deps.groq) {
    return {
      reply: flavorErrorReply(
        "That one's above my local tricks, and GROQ_API_KEY isn't set. Add it via first-boot (`npm run dev`) or `.env`.",
      ),
      intent: "unknown",
      source: "local",
      details: { escalated: false, reason: "missing_groq_api_key" },
    };
  }

  const { tools, executeTool } = groqLightTools({ govee: deps.govee, ha: deps.ha });
  const reply = await deps.groq.chat(message, {
    tools,
    executeTool: tools.length > 0 ? executeTool : undefined,
  });

  return {
    reply,
    intent: "unknown",
    source: "groq",
    details: {
      escalated: true,
      toolsEnabled: tools.map((t) => t.function.name),
    },
  };
}
