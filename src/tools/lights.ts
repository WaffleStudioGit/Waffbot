import type { GoveeClient, GoveeDevice } from "../clients/govee.js";
import type { HomeAssistantClient, LightAction } from "../clients/homeAssistant.js";
import { flavorLocalReply } from "../persona.js";

export type LightCommand = {
  action: LightAction;
  /** HA entity id when using Home Assistant backend. */
  entityId: string;
  area?: string;
  /** Optional device name hint (for Govee / Groq). */
  name?: string;
  brightness?: number;
};

export type LightBackend = "govee" | "home_assistant";

export type LightToolResult = {
  ok: true;
  action: LightAction | "brightness";
  entityId: string;
  reply: string;
  stub: false;
  backend: LightBackend;
  transport: "rest" | "websocket" | "govee";
  devices?: Array<{ deviceName: string; sku: string; device: string }>;
  brightness?: number;
};

export type LightToolDeps = {
  govee: GoveeClient;
  ha: HomeAssistantClient;
};

const DEFAULT_ENTITY = "light.living_room";

const AREA =
  "(?:living room|bedroom|kitchen|office|hallway|bathroom|garage)";

export function parseLightCommand(text: string): LightCommand | null {
  const normalized = text.trim().toLowerCase();

  const brightnessMatch =
    normalized.match(
      new RegExp(
        `\\b(?:set|dim|brighten)\\s+(?:the\\s+)?(?:(${AREA})\\s+)?lights?(?:\\s+to)?\\s+(\\d{1,3})\\s*%?\\b`,
      ),
    ) ||
    normalized.match(
      new RegExp(`\\b(?:(?:${AREA})\\s+)?lights?\\s+(?:to\\s+|at\\s+)?(\\d{1,3})\\s*%\\b`),
    );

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

  const areaMatch = normalized.match(
    /\b(living room|bedroom|kitchen|office|hallway|bathroom|garage)\b/,
  );
  const area = areaMatch?.[1];
  const entityId = area ? `light.${area.replace(/\s+/g, "_")}` : DEFAULT_ENTITY;

  if (brightnessMatch) {
    // First pattern: [area?, pct]; second pattern: [pct] (area already from areaMatch).
    const pctRaw = brightnessMatch[2] ?? brightnessMatch[1] ?? "";
    const brightness = Number.parseInt(pctRaw, 10);
    if (Number.isFinite(brightness) && brightness >= 0 && brightness <= 100) {
      return {
        action: brightness === 0 ? "off" : "on",
        entityId,
        area,
        brightness: brightness === 0 ? undefined : Math.max(1, brightness),
      };
    }
  }

  if (!on && !off && !toggle) return null;

  let action: LightAction = "on";
  if (toggle) action = "toggle";
  else if (off) action = "off";

  return {
    action,
    entityId,
    area,
  };
}

function summarizeDevices(devices: GoveeDevice[]): string {
  return devices.map((d) => d.deviceName).join(", ");
}

async function runGoveeLightTool(
  command: LightCommand,
  govee: GoveeClient,
): Promise<LightToolResult> {
  const matches = await govee.findLights({
    name: command.name,
    room: command.area,
  });

  if (matches.length === 0) {
    const all = await govee.listDevices();
    const lights = all.filter(
      (d) =>
        d.type === "devices.types.light" ||
        d.capabilities.some(
          (c) =>
            c.type === "devices.capabilities.on_off" && c.instance === "powerSwitch",
        ),
    );
    const hint =
      lights.length > 0
        ? ` Available lights: ${summarizeDevices(lights)}.`
        : " No controllable Govee lights were found on this account.";
    const target = command.name || command.area || "requested lights";
    throw new Error(`No Govee light matched "${target}".${hint}`);
  }

  const controlled: GoveeDevice[] = [];
  let brightness: number | undefined;

  for (const device of matches) {
    if (command.brightness != null) {
      const result = await govee.setBrightness(device, command.brightness);
      brightness = result.brightness;
      // Brightness often implies on; also ensure power is on for non-zero.
      if (command.brightness > 0) {
        await govee.setPower(device, true);
      }
    } else if (command.action === "toggle") {
      await govee.toggle(device);
    } else {
      await govee.setPower(device, command.action === "on");
    }
    controlled.push(device);
  }

  const where = command.area
    ? ` in the ${command.area}`
    : command.name
      ? ` (${command.name})`
      : "";
  const names = summarizeDevices(controlled);
  let base: string;
  if (command.brightness != null) {
    base = `Set ${names}${where} to ${command.brightness}% via Govee.`;
  } else if (command.action === "toggle") {
    base = `Toggled ${names}${where} via Govee.`;
  } else {
    base = `Turned ${command.action} ${names}${where} via Govee.`;
  }

  return {
    ok: true,
    action: command.brightness != null ? "brightness" : command.action,
    entityId: command.entityId,
    reply: flavorLocalReply(base),
    stub: false,
    backend: "govee",
    transport: "govee",
    brightness,
    devices: controlled.map((d) => ({
      deviceName: d.deviceName,
      sku: d.sku,
      device: d.device,
    })),
  };
}

async function runHaLightTool(
  command: LightCommand,
  ha: HomeAssistantClient,
): Promise<LightToolResult> {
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
    backend: "home_assistant",
    transport: result.transport,
  };
}

/**
 * Prefer Govee when GOVEE_API_KEY is set (Lincoln's primary lights backend).
 * Fall back to Home Assistant when Govee is unset but HA is configured.
 */
export async function runLightTool(
  command: LightCommand,
  deps: LightToolDeps,
): Promise<LightToolResult> {
  if (deps.govee.configured) {
    return runGoveeLightTool(command, deps.govee);
  }
  if (deps.ha.configured) {
    return runHaLightTool(command, deps.ha);
  }
  throw new Error(
    "No light backend configured. Set GOVEE_API_KEY (preferred) or HA_URL + HA_TOKEN in .env — `npm run dev` will prompt on first boot",
  );
}
