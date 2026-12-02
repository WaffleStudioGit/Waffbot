/**
 * Stub Home Assistant client.
 * Real credentials are not required for the scaffold — methods log intent only.
 */
export type LightState = "on" | "off";

export type HomeAssistantClient = {
  setLight(entityId: string, state: LightState): Promise<{ ok: true; stub: true; entityId: string; state: LightState }>;
  ping(): Promise<{ ok: true; stub: true; configured: boolean }>;
};

export type HomeAssistantOptions = {
  baseUrl?: string;
  token?: string;
};

export function createHomeAssistantClient(options: HomeAssistantOptions = {}): HomeAssistantClient {
  const configured = Boolean(options.baseUrl && options.token);

  return {
    async ping() {
      return { ok: true, stub: true, configured };
    },
    async setLight(entityId, state) {
      // Intentionally stubbed — no network call, no fake secrets.
      console.info(`[ha-stub] setLight ${entityId} -> ${state} (configured=${configured})`);
      return { ok: true, stub: true, entityId, state };
    },
  };
}
