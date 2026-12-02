# Waffbot

Clippy-style local assistant inspired by dog **Waffles**.

Easy intents (lights, reminders) stay on a local always-on server. Hard or unknown asks escalate to **Groq**, which can call Govee and/or Home Assistant tools when configured.

## Architecture

```
Desktop / Quest clients ──POST /v1/chat──▶ Waffbot server
                                              │
                                              ├─ Intent router (keyword/pattern)
                                              │    ├─ lights     → Govee Open API (preferred) or HA
                                              │    └─ reminders  → in-memory stub
                                              │
                                              └─ unknown / hard → Groq chat + light tools
```

Platform clients (Ubuntu, Windows, Meta Quest 3S) live under [`clients/`](clients/) — they only need the server URL; API keys stay on the server.

- **Cloud brain:** Groq (`GROQ_API_KEY`, `GROQ_MODEL`) — not Cursor models, not xAI Grok.
- **Local body first:** pattern router for easy lights/reminders.
- **Govee:** first-class light backend via Open API (`GOVEE_API_KEY`) — list devices, on/off/toggle, brightness; match by device name / room.
- **Home Assistant:** still supported (REST + optional WebSocket) via `HA_URL` + `HA_TOKEN` when Govee is unset or for Groq `control_light`.
- **Gemini fallback:** later.

## Requirements

- Node.js 20+
- Optional: Groq API key for cloud escalation
- Optional: Govee API key for smart lights (preferred)
- Optional: Home Assistant URL + long-lived access token for HA lights

## First run (recommended)

```bash
npm install
npm run dev
```

On first boot in a terminal, Waffbot interactively prompts for missing keys (`GOVEE_API_KEY`, `GROQ_API_KEY`, and optionally Home Assistant) and writes them to **`.env`** (gitignored). Press Enter to skip any prompt.

- Never paste API keys into chat.
- Secrets are never logged.
- Set `WAFFBOT_SKIP_SETUP=1` to skip prompts (CI / automation).

You can still copy the template instead of using prompts:

```bash
cp .env.example .env
# edit .env — set GOVEE_API_KEY and/or HA_URL + HA_TOKEN, plus GROQ_API_KEY for hard asks
```

### Environment variables

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `GROQ_API_KEY` | for Groq path | — | Groq API bearer token (never commit) |
| `GROQ_MODEL` | no | `llama-3.3-70b-versatile` | Groq chat/tool model id |
| `PORT` | no | `8787` | HTTP listen port |
| `HOST` | no | `127.0.0.1` | Bind address (`0.0.0.0` for Quest / LAN clients) |
| `GOVEE_API_KEY` | for Govee lights | — | Govee Open API key (never commit) |
| `HA_URL` | for HA lights / HA tools | — | Home Assistant base URL, e.g. `http://homeassistant.local:8123` |
| `HA_TOKEN` | for HA lights / HA tools | — | Long-lived access token |
| `HA_BASE_URL` | alias | — | Accepted as an alias for `HA_URL` |
| `WAFFBOT_SKIP_SETUP` | no | — | Set to `1` to skip interactive first-boot prompts |

**Secrets:** never invent or commit real tokens. Put keys only in `.env` (gitignored).

- Lights prefer **Govee** when `GOVEE_API_KEY` is set.
- If Govee is unset, lights use **Home Assistant** when `HA_URL` + `HA_TOKEN` are set.
- If neither light backend is configured, the lights path fails with a clear Waffbot-voiced error naming `GOVEE_API_KEY` / `HA_URL` + `HA_TOKEN`.
- Hard asks without `GROQ_API_KEY` explain that the key is missing instead of calling Groq.

### Govee API key

1. Open the **Govee Home** app → profile / settings.
2. Apply for a **Developer API key** (sent to your account email).
3. Enter it at the first-boot prompt, or put it in `GOVEE_API_KEY` in `.env` (gitignored). Do not paste the key into chat.

### Home Assistant token

1. Open Home Assistant → your profile.
2. Create a **Long-Lived Access Token**.
3. Enter URL + token at the first-boot HA prompt, or put them in `HA_URL` / `HA_TOKEN` in `.env` (gitignored).

## Run

```bash
# development (reload on change; first-boot prompts when keys missing)
npm run dev

# production build
npm run build
npm start
```

Server listens on `http://127.0.0.1:8787` by default.

## Clients (Ubuntu · Windows · Quest 3S)

| Platform | Docs | Quick start |
| --- | --- | --- |
| Ubuntu + Windows | [`clients/desktop/README.md`](clients/desktop/README.md) | `cd clients/desktop && npm install && npm start` |
| Meta Quest 3S | [`clients/quest/README.md`](clients/quest/README.md) | Set `HOST=0.0.0.0`, open `http://<pc-lan-ip>:8787/clients/quest/` in Quest Browser |
| Overview | [`clients/README.md`](clients/README.md) | `npm run smoke:clients` |

The HTTP server serves `clients/` at `/clients/…` and sends CORS headers so headset / browser UIs can call `/v1/chat`.

## HTTP API

### `GET /health`

```json
{ "ok": true, "service": "waffbot" }
```

### `POST /v1/chat` (alias: `POST /api/command`)

```bash
curl -s http://127.0.0.1:8787/v1/chat \
  -H 'content-type: application/json' \
  -d '{"message":"turn on the kitchen lights"}'
```

Response shape:

```json
{
  "reply": "Turned on Kitchen Strip in the kitchen via Govee. Woof — done.",
  "intent": "lights",
  "source": "local",
  "details": {
    "action": "on",
    "entityId": "light.kitchen",
    "stub": false,
    "backend": "govee",
    "transport": "govee"
  }
}
```

| Intent examples | Source |
| --- | --- |
| `turn on the lights`, `lights off`, `toggle kitchen lights`, `set bedroom lights to 40%` | local (`lights`) → Govee (or HA) |
| `remind me to …`, `set a reminder to …` | local (`reminders`) |
| everything else | Groq when `GROQ_API_KEY` is set (`control_govee_light` and/or HA `control_light` when configured) |

## Tests & smoke

```bash
npm test
npm run smoke
npm run smoke:clients
```

- Unit tests mock Govee, Home Assistant, and Groq (no live network).
- `npm run smoke` always runs a **mocked lights checklist** (on / off / toggle), boots an ephemeral server for health + local routing, and **skips** live Groq/Govee/HA calls when credentials are unset.
- `npm run smoke:clients` checks client files, CORS, static `/clients/…` hosting, and a reminder via the shared browser API helper.
- Optional live smoke: set `GOVEE_API_KEY` and/or `HA_URL`+`HA_TOKEN` and/or `GROQ_API_KEY` in `.env`, then `npm run smoke`.

## Project layout

```
src/
  index.ts                 entrypoint (loads .env, first-boot prompts)
  config.ts                env loading
  envFile.ts               .env parse / upsert (never logs secrets)
  setup/firstBoot.ts       interactive first-run key prompts
  persona.ts               Waffbot voice
  router/intentRouter.ts   local vs Groq routing
  tools/                   lights (Govee/HA), reminders, Groq light tool defs
  clients/                 Groq + Govee Open API + Home Assistant (server-side)
  server/app.ts            HTTP API (+ CORS + /clients static)
clients/                   Ubuntu/Windows Electron + Quest WebXR UIs
tests/                     node:test suites (mocked)
scripts/smoke.ts           checklist + e2e smoke (live gated on env)
scripts/smoke-clients.ts   client packaging smoke
```

## License

MIT
