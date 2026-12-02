import type { HomeAssistantClient, LightAction } from "../clients/homeAssistant.js";
import { flavorLocalReply } from "../persona.js";

export type LightCommand = {
  action: LightAction;
  entityId: string;
  area?: string;
};

export type LightToolResult = {
  ok: true;
  action: LightAction;
  entityId: string;
  reply: string;
  stub: false;
  transport: "rest" | "websocket";
};

const DEFAULT_ENTITY = "light.living_room";

const AREA =
  "(?:living room|bedroom|kitchen|office|hallway|bathroom|garage)";

export function parseLightCommand(text: string): LightCommand | null {
  const normalized = text.trim().toLowerCase();

  const toggle =
    new RegExp(`\\btoggle\\s+(?:the\\s+)?(?:${AREA}\\s+)?lights?\\b`).test(normalized) ||
    new RegExp(`\\b(?:the\\s+)?(?:${AREA}\\s+)?lights?\\s+toggle\\b`).test(normalized) ||
    new RegExp(`\\b(?:turn|switch)\\s+(?:the\\s+)?(?:${AREA}\\s+)?lights?\\s+toggle\\b`).test(
      normalized,
    );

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

  if (!on && !off && !toggle) return null;

  const areaMatch = normalized.match(
    /\b(living room|bedroom|kitchen|office|hallway|bathroom|garage)\b/,
  );
  const area = areaMatch?.[1];
  const entityId = area ? `light.${area.replace(/\s+/g, "_")}` : DEFAULT_ENTITY;

  let action: LightAction = "on";
  if (toggle) action = "toggle";
  else if (off) action = "off";

  return {
    action,
    entityId,
    area,
  };
}

export async function runLightTool(
  command: LightCommand,
  ha: HomeAssistantClient,
): Promise<LightToolResult> {
  if (!ha.configured) {
    throw new Error(
      "HA_URL and HA_TOKEN are required to control lights (Home Assistant is not configured)",
    );
  }

  const result = await ha.setLight(command.entityId, command.action);
  const where = command.area ? ` in the ${command.area}` : "";
  const verb =
    command.action === "on"
      ? "on"
      : command.action === "off"
        ? "off"
        : "toggled";
  const base =
    command.action === "toggle"
      ? `Lights${where} toggled via Home Assistant.`
      : `Lights${where} are ${verb}.`;

  return {
    ok: true,
    action: command.action,
    entityId: command.entityId,
    reply: flavorLocalReply(base),
    stub: false,
    transport: result.transport,
  };
}
