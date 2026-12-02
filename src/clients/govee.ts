/**
 * Govee Open API client (https://openapi.api.govee.com).
 * List devices, turn on/off/toggle, set brightness. Never invents keys —
 * fails clearly when GOVEE_API_KEY is unset.
 */
import { randomUUID } from "node:crypto";

export type GoveeCapability = {
  type: string;
  instance: string;
  parameters?: unknown;
  state?: { value?: unknown };
};

export type GoveeDevice = {
  sku: string;
  device: string;
  deviceName: string;
  type?: string;
  capabilities: GoveeCapability[];
};

export type GoveeControlResult = {
  ok: true;
  sku: string;
  device: string;
  deviceName: string;
  action: "on" | "off" | "toggle" | "brightness";
  brightness?: number;
};

export type GoveeClient = {
  readonly configured: boolean;
  listDevices(): Promise<GoveeDevice[]>;
  getDeviceState(device: Pick<GoveeDevice, "sku" | "device">): Promise<GoveeDevice>;
  setPower(
    device: Pick<GoveeDevice, "sku" | "device" | "deviceName">,
    on: boolean,
  ): Promise<GoveeControlResult>;
  toggle(
    device: Pick<GoveeDevice, "sku" | "device" | "deviceName">,
  ): Promise<GoveeControlResult>;
  setBrightness(
    device: Pick<GoveeDevice, "sku" | "device" | "deviceName">,
    brightness: number,
  ): Promise<GoveeControlResult>;
  findLights(query?: { name?: string; room?: string }): Promise<GoveeDevice[]>;
};

export type GoveeClientOptions = {
  apiKey?: string;
  fetchImpl?: typeof fetch;
  /** Override base URL (tests). Default: https://openapi.api.govee.com */
  baseUrl?: string;
};

export class GoveeConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GoveeConfigError";
  }
}

const DEFAULT_BASE = "https://openapi.api.govee.com";

type GoveeApiEnvelope = {
  code?: number;
  message?: string;
  msg?: string;
  data?: unknown;
  payload?: unknown;
  requestId?: string;
};

function isLightDevice(device: GoveeDevice): boolean {
  if (device.type === "devices.types.light") return true;
  // If Govee reports a non-light type, do not treat it as a light.
  if (device.type && device.type.startsWith("devices.types.")) return false;
  return device.capabilities.some(
    (cap) =>
      cap.type === "devices.capabilities.on_off" && cap.instance === "powerSwitch",
  );
}

function normalizeQuery(value: string): string {
  return value.trim().toLowerCase();
}

export function matchGoveeDevices(
  devices: GoveeDevice[],
  query?: { name?: string; room?: string },
): GoveeDevice[] {
  const lights = devices.filter(isLightDevice);
  const name = query?.name ? normalizeQuery(query.name) : undefined;
  const room = query?.room ? normalizeQuery(query.room) : undefined;

  if (!name && !room) return lights;

  return lights.filter((device) => {
    const label = normalizeQuery(device.deviceName || "");
    if (name && (label === name || label.includes(name) || name.includes(label))) {
      return true;
    }
    if (room && label.includes(room)) return true;
    return false;
  });
}

export function createGoveeClient(options: GoveeClientOptions = {}): GoveeClient {
  const configured = Boolean(options.apiKey?.trim());
  const fetchImpl = options.fetchImpl ?? fetch;
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE).replace(/\/+$/, "");

  function requireApiKey(): string {
    const key = options.apiKey?.trim();
    if (!key) {
      throw new GoveeConfigError(
        "GOVEE_API_KEY is required for Govee light control (set it in .env; never commit real values)",
      );
    }
    return key;
  }

  async function request(
    method: string,
    path: string,
    body?: Record<string, unknown>,
  ): Promise<GoveeApiEnvelope> {
    const apiKey = requireApiKey();
    const headers: Record<string, string> = {
      "Govee-API-Key": apiKey,
      Accept: "application/json",
    };
    if (body) headers["Content-Type"] = "application/json";

    const response = await fetchImpl(`${baseUrl}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });

    const text = await response.text();
    let envelope: GoveeApiEnvelope = {};
    if (text) {
      try {
        envelope = JSON.parse(text) as GoveeApiEnvelope;
      } catch {
        throw new Error(
          `Govee API returned non-JSON (${response.status}): ${text.slice(0, 400)}`,
        );
      }
    }

    if (!response.ok) {
      const detail = envelope.message ?? envelope.msg ?? text.slice(0, 400);
      throw new Error(`Govee API ${method} ${path} failed (${response.status}): ${detail}`);
    }

    const code = envelope.code;
    if (typeof code === "number" && code !== 200) {
      throw new Error(
        `Govee API ${method} ${path} failed (code ${code}): ${envelope.message ?? envelope.msg ?? "unknown"}`,
      );
    }

    return envelope;
  }

  function parseDeviceList(data: unknown): GoveeDevice[] {
    const raw = Array.isArray(data)
      ? data
      : data && typeof data === "object" && Array.isArray((data as { devices?: unknown }).devices)
        ? (data as { devices: unknown[] }).devices
        : [];

    const devices: GoveeDevice[] = [];
    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const sku = typeof row.sku === "string" ? row.sku : "";
      const device = typeof row.device === "string" ? row.device : "";
      if (!sku || !device) continue;
      const parsed: GoveeDevice = {
        sku,
        device,
        deviceName:
          typeof row.deviceName === "string" && row.deviceName.trim()
            ? row.deviceName
            : `${sku} ${device}`,
        capabilities: Array.isArray(row.capabilities)
          ? (row.capabilities as GoveeCapability[])
          : [],
      };
      if (typeof row.type === "string") parsed.type = row.type;
      devices.push(parsed);
    }
    return devices;
  }

  async function controlCapability(
    device: Pick<GoveeDevice, "sku" | "device">,
    capability: { type: string; instance: string; value: number },
  ): Promise<void> {
    await request("POST", "/router/api/v1/device/control", {
      requestId: randomUUID(),
      payload: {
        sku: device.sku,
        device: device.device,
        capability,
      },
    });
  }

  return {
    configured,

    async listDevices() {
      const envelope = await request("GET", "/router/api/v1/user/devices");
      return parseDeviceList(envelope.data);
    },

    async getDeviceState(device) {
      const envelope = await request("POST", "/router/api/v1/device/state", {
        requestId: randomUUID(),
        payload: { sku: device.sku, device: device.device },
      });
      const payload = envelope.payload;
      if (!payload || typeof payload !== "object") {
        throw new Error("Govee device state response missing payload");
      }
      const row = payload as Record<string, unknown>;
      return {
        sku: typeof row.sku === "string" ? row.sku : device.sku,
        device: typeof row.device === "string" ? row.device : device.device,
        deviceName:
          typeof row.deviceName === "string" && row.deviceName.trim()
            ? row.deviceName
            : `${device.sku} ${device.device}`,
        type: typeof row.type === "string" ? row.type : undefined,
        capabilities: Array.isArray(row.capabilities)
          ? (row.capabilities as GoveeCapability[])
          : [],
      };
    },

    async setPower(device, on) {
      await controlCapability(device, {
        type: "devices.capabilities.on_off",
        instance: "powerSwitch",
        value: on ? 1 : 0,
      });
      return {
        ok: true,
        sku: device.sku,
        device: device.device,
        deviceName: device.deviceName,
        action: on ? "on" : "off",
      };
    },

    async toggle(device) {
      const state = await this.getDeviceState(device);
      const power = state.capabilities.find(
        (cap) =>
          cap.type === "devices.capabilities.on_off" && cap.instance === "powerSwitch",
      );
      const current = power?.state?.value;
      const isOn = current === 1 || current === true || current === "on";
      return this.setPower(device, !isOn);
    },

    async setBrightness(device, brightness) {
      const value = Math.round(brightness);
      if (!Number.isFinite(value) || value < 1 || value > 100) {
        throw new Error("Govee brightness must be an integer from 1 to 100");
      }
      await controlCapability(device, {
        type: "devices.capabilities.range",
        instance: "brightness",
        value,
      });
      return {
        ok: true,
        sku: device.sku,
        device: device.device,
        deviceName: device.deviceName,
        action: "brightness",
        brightness: value,
      };
    },

    async findLights(query) {
      const devices = await this.listDevices();
      return matchGoveeDevices(devices, query);
    },
  };
}
