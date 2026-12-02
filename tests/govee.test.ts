import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createGoveeClient,
  GoveeConfigError,
  matchGoveeDevices,
  type GoveeDevice,
} from "../src/clients/govee.js";

const sampleDevices: GoveeDevice[] = [
  {
    sku: "H605C",
    device: "AA:BB:CC:DD:EE:FF:00:11",
    deviceName: "Kitchen Strip",
    type: "devices.types.light",
    capabilities: [
      {
        type: "devices.capabilities.on_off",
        instance: "powerSwitch",
      },
      {
        type: "devices.capabilities.range",
        instance: "brightness",
      },
    ],
  },
  {
    sku: "H6001",
    device: "11:22:33:44:55:66:77:88",
    deviceName: "Bedroom Lamp",
    type: "devices.types.light",
    capabilities: [
      {
        type: "devices.capabilities.on_off",
        instance: "powerSwitch",
      },
    ],
  },
  {
    sku: "H7143",
    device: "99:88:77:66:55:44:33:22",
    deviceName: "Basement Humidifier",
    type: "devices.types.humidifier",
    capabilities: [
      {
        type: "devices.capabilities.on_off",
        instance: "powerSwitch",
      },
    ],
  },
];

describe("matchGoveeDevices", () => {
  it("returns light-typed devices when no query", () => {
    const matched = matchGoveeDevices(sampleDevices);
    assert.equal(matched.length, 2);
    assert.ok(matched.every((d) => d.type === "devices.types.light"));
    assert.ok(matched.some((d) => d.deviceName === "Kitchen Strip"));
  });

  it("filters by room/name substring", () => {
    const kitchen = matchGoveeDevices(sampleDevices, { room: "kitchen" });
    assert.equal(kitchen.length, 1);
    assert.equal(kitchen[0]!.deviceName, "Kitchen Strip");

    const bedroom = matchGoveeDevices(sampleDevices, { name: "bedroom" });
    assert.equal(bedroom.length, 1);
    assert.equal(bedroom[0]!.deviceName, "Bedroom Lamp");
  });
});

describe("Govee Open API client", () => {
  it("fails clearly when API key is missing", async () => {
    const govee = createGoveeClient();
    assert.equal(govee.configured, false);
    await assert.rejects(
      () => govee.listDevices(),
      (err: unknown) => {
        assert.ok(err instanceof GoveeConfigError);
        assert.match(String(err), /GOVEE_API_KEY/);
        return true;
      },
    );
  });

  it("lists devices with Govee-API-Key header", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const govee = createGoveeClient({
      apiKey: "test-govee-key",
      fetchImpl: (async (input, init) => {
        calls.push({ url: String(input), init: init ?? {} });
        return new Response(
          JSON.stringify({ code: 200, message: "success", data: sampleDevices }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }) as typeof fetch,
    });

    const devices = await govee.listDevices();
    assert.equal(devices.length, 3);
    assert.equal(calls.length, 1);
    assert.equal(
      calls[0]!.url,
      "https://openapi.api.govee.com/router/api/v1/user/devices",
    );
    assert.equal(
      (calls[0]!.init.headers as Record<string, string>)["Govee-API-Key"],
      "test-govee-key",
    );
  });

  it("turns a device on via powerSwitch capability", async () => {
    const bodies: unknown[] = [];
    const govee = createGoveeClient({
      apiKey: "test-govee-key",
      fetchImpl: (async (_input, init) => {
        if (init?.body) bodies.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ code: 200, message: "success" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch,
    });

    const result = await govee.setPower(sampleDevices[0]!, true);
    assert.equal(result.ok, true);
    assert.equal(result.action, "on");
    const body = bodies[0] as {
      payload: { sku: string; capability: { instance: string; value: number } };
    };
    assert.equal(body.payload.sku, "H605C");
    assert.equal(body.payload.capability.instance, "powerSwitch");
    assert.equal(body.payload.capability.value, 1);
  });

  it("toggles by reading state then flipping power", async () => {
    const calls: string[] = [];
    const govee = createGoveeClient({
      apiKey: "test-govee-key",
      fetchImpl: (async (input, init) => {
        const url = String(input);
        calls.push(url);
        if (url.endsWith("/router/api/v1/device/state")) {
          return new Response(
            JSON.stringify({
              code: 200,
              msg: "success",
              payload: {
                sku: "H605C",
                device: sampleDevices[0]!.device,
                deviceName: "Kitchen Strip",
                capabilities: [
                  {
                    type: "devices.capabilities.on_off",
                    instance: "powerSwitch",
                    state: { value: 1 },
                  },
                ],
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.endsWith("/router/api/v1/device/control")) {
          const body = JSON.parse(String(init?.body)) as {
            payload: { capability: { value: number } };
          };
          assert.equal(body.payload.capability.value, 0);
          return new Response(JSON.stringify({ code: 200, message: "success" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        throw new Error(`unexpected url ${url}`);
      }) as typeof fetch,
    });

    const result = await govee.toggle(sampleDevices[0]!);
    assert.equal(result.action, "off");
    assert.ok(calls.some((u) => u.includes("/device/state")));
    assert.ok(calls.some((u) => u.includes("/device/control")));
  });

  it("sets brightness 1-100", async () => {
    const govee = createGoveeClient({
      apiKey: "test-govee-key",
      fetchImpl: (async (_input, init) => {
        const body = JSON.parse(String(init?.body)) as {
          payload: { capability: { instance: string; value: number } };
        };
        assert.equal(body.payload.capability.instance, "brightness");
        assert.equal(body.payload.capability.value, 40);
        return new Response(JSON.stringify({ code: 200, message: "success" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch,
    });

    const result = await govee.setBrightness(sampleDevices[0]!, 40);
    assert.equal(result.action, "brightness");
    assert.equal(result.brightness, 40);

    await assert.rejects(() => govee.setBrightness(sampleDevices[0]!, 0), /1 to 100/);
  });

  it("findLights matches room names from listed devices", async () => {
    const govee = createGoveeClient({
      apiKey: "test-govee-key",
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({ code: 200, message: "success", data: sampleDevices }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        )) as typeof fetch,
    });

    const kitchen = await govee.findLights({ room: "kitchen" });
    assert.equal(kitchen.length, 1);
    assert.equal(kitchen[0]!.deviceName, "Kitchen Strip");
  });
});
