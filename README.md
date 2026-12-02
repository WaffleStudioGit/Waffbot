# Waffbot

Clippy-style local assistant inspired by dog **Waffles**.

Easy intents (lights, reminders) stay on a local always-on server. Hard or unknown asks escalate to **Groq**. Home Assistant is stubbed behind an interface for now.

## Architecture

```
Client ──POST /v1/chat──▶ Waffbot server
                              │
                              ├─ Intent router (keyword/pattern)
                              │    ├─ lights     → HA stub tool
                              │    └─ reminders  → in-memory stub
                              │
                              └─ unknown / hard → Groq chat API
```

- **Cloud brain:** Groq (`GROQ_API_KEY`) — not Cursor models, not xAI Grok.
- **Local body first:** pattern router + tool stubs.
- **Gemini fallback:** later, not in this scaffold.

## Requirements

- Node.js 20+
- Optional: a Groq API key for cloud escalation

## Setup

```bash
npm install
cp .env.example .env
# edit .env and set GROQ_API_KEY if you want cloud fallback
```

### Environment variables

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `GROQ_API_KEY` | for Groq path | — | Groq API bearer token (never commit) |
| `GROQ_MODEL` | no | `llama-3.3-70b-versatile` | Chat model |
| `PORT` | no | `8787` | HTTP listen port |
| `HOST` | no | `127.0.0.1` | Bind address |
| `HA_BASE_URL` | no | — | Reserved for future HA wiring (stub ignores) |
| `HA_TOKEN` | no | — | Reserved for future HA wiring (stub ignores) |

Do not invent or commit Home Assistant credentials. The HA client is a stub.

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
  "reply": "Lights in the kitchen are on (stub). Woof — done.",
  "intent": "lights",
  "source": "local",
  "details": { "action": "on", "entityId": "light.kitchen", "stub": true }
}
```

| Intent examples | Source |
| --- | --- |
| `turn on the lights`, `lights off`, `turn off bedroom lights` | local (`lights`) |
| `remind me to …`, `set a reminder to …` | local (`reminders`) |
| everything else | Groq when `GROQ_API_KEY` is set |

## Tests & smoke

```bash
npm test
npm run smoke
```

`npm run smoke` boots an ephemeral server, checks health + local intents, and exercises Groq only when `GROQ_API_KEY` is present.

## Project layout

```
src/
  index.ts                 entrypoint
  config.ts                env loading
  persona.ts               Waffbot voice
  router/intentRouter.ts   local vs Groq routing
  tools/                   lights + reminders stubs
  clients/                 Groq + Home Assistant stub
  server/app.ts            HTTP API
tests/                     node:test suites
scripts/smoke.ts           end-to-end smoke
```

## License

MIT
