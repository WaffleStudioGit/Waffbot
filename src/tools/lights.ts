import type { HomeAssistantClient, LightState } from "../clients/homeAssistant.js";
import { flavorLocalReply } from "../persona.js";

export type LightCommand = {
  action: LightState;
  entityId: string;
  area?: string;
};

export type LightToolResult = {
  ok: true;
  action: LightState;
  entityId: string;
  reply: string;
  stub: true;
};

const DEFAULT_ENTITY = "light.living_room";

const AREA =
  "(?:living room|bedroom|kitchen|office|hallway|bathroom|garage)";

export function parseLightCommand(text: string): LightCommand | null {
  const normalized = text.trim().toLowerCase();

  // turn/switch on|off [the] [area] light(s)
  // [area] lights on|off / lights on|off
  const on =
    new RegExp(`\\b(?:turn|switch)\\s+on\\s+(?:the\\s+)?(?:${AREA}\\s+)?lights?\\b`).test(
      normalized,
    ) ||
    new RegExp(`\\b(?:the\\s+)?(?:${AREA}\\s+)?lights?\\s+on\\b`).test(normalized) ||
    new RegExp(`\\b(?:turn|switch)\\s+(?:the\\s+)?(?:${AREA}\\s+)?lights?\\s+on\\b`).test(
      normalized,
    );

  const off =
    new RegExp(
      `\\b(?:turn|switch|shut)\\s+off\\s+(?:the\\s+)?(?:${AREA}\\s+)?lights?\\b`,
    ).test(normalized) ||
    new RegExp(`\\b(?:the\\s+)?(?:${AREA}\\s+)?lights?\\s+off\\b`).test(normalized) ||
    new RegExp(
      `\\b(?:turn|switch|shut)\\s+(?:the\\s+)?(?:${AREA}\\s+)?lights?\\s+off\\b`,
    ).test(normalized);

  if (!on && !off) return null;

  const areaMatch = normalized.match(
    /\b(living room|bedroom|kitchen|office|hallway|bathroom|garage)\b/,
  );
  const area = areaMatch?.[1];
  const entityId = area ? `light.${area.replace(/\s+/g, "_")}` : DEFAULT_ENTITY;

  return {
    action: on ? "on" : "off",
    entityId,
    area,
  };
}

export async function runLightTool(
  command: LightCommand,
  ha: HomeAssistantClient,
): Promise<LightToolResult> {
  await ha.setLight(command.entityId, command.action);
  const where = command.area ? ` in the ${command.area}` : "";
  const base =
    command.action === "on"
      ? `Lights${where} are on (stub).`
      : `Lights${where} are off (stub).`;
  return {
    ok: true,
    action: command.action,
    entityId: command.entityId,
    reply: flavorLocalReply(base),
    stub: true,
  };
}
