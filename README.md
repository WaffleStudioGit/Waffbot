# Waffbot

Clippy-style local assistant inspired by dog **Waffles**.

Easy intents (lights, reminders) stay on a local always-on server. Hard or unknown asks escalate to **Groq**, which can call Home Assistant tools when configured.

## Architecture

```
Client ──POST /v1/chat──▶ Waffbot server
                              │
                              ├─ Intent router (keyword/pattern)
                              │    ├─ lights     → Home Assistant REST (or WS)
                              │    └─ reminders  → in-memory stub
                              │
                              └─ unknown / hard → Groq chat + HA tools
```

- **Cloud brain:** Groq (`GROQ_API_KEY`, `GROQ_MODEL`) — not Cursor models, not xAI Grok.
- **Local body first:** pattern router for easy lights/reminders.
- **Home Assistant:** real REST client (WebSocket for auth ping / optional service calls) via `HA_URL` + `HA_TOKEN`.
- **Gemini fallback:** later.

## Requirements

- Node.js 20+
- Optional: Groq API key for cloud escalation
- Optional: Home Assistant URL + long-lived access token for lights

## Setup

```bash
npm install
cp .env.example .env
# edit .env — set GROQ_API_KEY and/or HA_URL + HA_TOKEN
```

### Environment variables

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `GROQ_API_KEY` | for Groq path | — | Groq API bearer token (never commit) |
| `GROQ_MODEL` | no | `llama-3.3-70b-versatile` | Groq chat/tool model id |
| `PORT` | no | `8787` | HTTP listen port |
| `HOST` | no | `127.0.0.1` | Bind address |
| `HA_URL` | for lights / HA tools | — | Home Assistant base URL, e.g. `http://homeassistant.local:8123` |
| `HA_TOKEN` | for lights / HA tools | — | Long-lived access token |
| `HA_BASE_URL` | alias | — | Accepted as an alias for `HA_URL` |

**Secrets:** never invent or commit real tokens. If the lights path (or a Groq HA tool) runs without `HA_URL`/`HA_TOKEN`, Waffbot fails with a clear error. Hard asks without `GROQ_API_KEY` explain that the key is missing instead of calling Groq.

### Home Assistant token

1. Open Home Assistant → your profile.
2. Create a **Long-Lived Access Token**.
3. Put the base URL in `HA_URL` and the token in `HA_TOKEN` in `.env` (gitignored).

## Run

```bash
# development (reload on change)
npm run dev

# production build
npm run build
npm start
```

Server listens on `http://127.0.0.1:8787` by default.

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
  "reply": "Lights in the kitchen are on. Woof — done.",
  "intent": "lights",
  "source": "local",
  "details": { "action": "on", "entityId": "light.kitchen", "stub": false, "transport": "rest" }
}
```

| Intent examples | Source |
| --- | --- |
| `turn on the lights`, `lights off`, `toggle kitchen lights` | local (`lights`) → HA |
| `remind me to …`, `set a reminder to …` | local (`reminders`) |
| everything else | Groq when `GROQ_API_KEY` is set (HA `control_light` tool when HA is configured) |

## Tests & smoke

```bash
npm test
npm run smoke
```

- Unit tests mock Home Assistant and Groq (no live network).
- `npm run smoke` boots an ephemeral server, checks health + local routing, and **skips** live Groq/HA calls when credentials are unset.

## Project layout

```
src/
  index.ts                 entrypoint
  config.ts                env loading
  persona.ts               Waffbot voice
  router/intentRouter.ts   local vs Groq routing
  tools/                   lights (HA), reminders, Groq HA tool defs
  clients/                 Groq + Home Assistant (REST/WS)
  server/app.ts            HTTP API
tests/                     node:test suites (mocked)
scripts/smoke.ts           end-to-end smoke (skips live without creds)
```

## License

MIT
