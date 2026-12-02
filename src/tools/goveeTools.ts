import type { GoveeClient } from "../clients/govee.js";
import type { GroqToolDefinition, GroqToolExecutor } from "../clients/groq.js";

export const GOVEE_LIGHT_TOOL_NAME = "control_govee_light";

export const goveeLightToolDefinition: GroqToolDefinition = {
  type: "function",
  function: {
    name: GOVEE_LIGHT_TOOL_NAME,
    description:
      "Control Govee smart lights by device name and/or room: turn on, turn off, toggle, or set brightness (1-100). Prefer this when the user names a Govee light or room.",
    parameters: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "Govee device name as shown in the Govee Home app (partial match OK)",
        },
        room: {
          type: "string",
          description:
            'Room/area hint, e.g. "kitchen", "living room", "bedroom" (matched against device names)',
        },
        action: {
          type: "string",
          enum: ["on", "off", "toggle"],
          description: "Desired power action (ignored when brightness is set)",
        },
        brightness: {
          type: "number",
          description: "Optional brightness percent from 1 to 100",
        },
      },
      required: [],
    },
  },
};

function parseBrightness(raw: unknown): number | undefined {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return Math.max(1, Math.min(100, Math.round(raw)));
  }
  if (typeof raw === "string" && raw.trim()) {
    const value = Number.parseFloat(raw);
    if (Number.isFinite(value)) return Math.max(1, Math.min(100, Math.round(value)));
  }
  return undefined;
}

export function createGoveeToolExecutor(govee: GoveeClient): GroqToolExecutor {
  return async (name, args) => {
    if (name !== GOVEE_LIGHT_TOOL_NAME) {
      return JSON.stringify({ ok: false, error: `Unknown tool: ${name}` });
    }

    if (!govee.configured) {
      return JSON.stringify({
        ok: false,
        error: "GOVEE_API_KEY is required for Govee light control",
      });
    }

    const deviceName = typeof args.name === "string" ? args.name.trim() : undefined;
    const room = typeof args.room === "string" ? args.room.trim() : undefined;
    const brightness = parseBrightness(args.brightness);
    const action = args.action;

    if (
      brightness == null &&
      action !== "on" &&
      action !== "off" &&
      action !== "toggle"
    ) {
      return JSON.stringify({
        ok: false,
        error: 'action must be "on", "off", or "toggle" (or provide brightness)',
      });
    }

    try {
      const matches = await govee.findLights({ name: deviceName, room });
      if (matches.length === 0) {
        const lights = await govee.findLights();
        return JSON.stringify({
          ok: false,
          error: `No Govee light matched name=${deviceName ?? ""} room=${room ?? ""}`,
          available: lights.map((d) => d.deviceName),
        });
      }

      const controlled = [];
      for (const device of matches) {
        if (brightness != null) {
          await govee.setBrightness(device, brightness);
          await govee.setPower(device, true);
          controlled.push({
            deviceName: device.deviceName,
            sku: device.sku,
            device: device.device,
            action: "brightness",
            brightness,
          });
        } else if (action === "toggle") {
          const result = await govee.toggle(device);
          controlled.push({
            deviceName: device.deviceName,
            sku: device.sku,
            device: device.device,
            action: result.action,
          });
        } else {
          const result = await govee.setPower(device, action === "on");
          controlled.push({
            deviceName: device.deviceName,
            sku: device.sku,
            device: device.device,
            action: result.action,
          });
        }
      }

      return JSON.stringify({ ok: true, backend: "govee", devices: controlled });
    } catch (error) {
      return JSON.stringify({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };
}
