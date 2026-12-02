# Waffbot clients

Always-on / easy-launch UIs that talk to the existing Waffbot server (`POST /v1/chat`).

| Platform | Path | Run |
| --- | --- | --- |
| **Ubuntu + Windows** | [`desktop/`](desktop/) | Electron tray + Clippy overlay |
| **Meta Quest 3S** | [`quest/`](quest/) | WebXR / Quest Browser panel |
| Shared API | [`shared/waffbot-api.js`](shared/waffbot-api.js) | `serverUrl` only |

**Secrets stay on the server.** Clients never need `GROQ_API_KEY`, `GOVEE_API_KEY`, or HA tokens — only the server URL.

## Shared config

Copy [`shared/config.example.json`](shared/config.example.json):

```json
{ "serverUrl": "http://127.0.0.1:8787" }
```

For Quest (or any other device on your LAN), bind the server for LAN access:

```bash
# in repo root .env
HOST=0.0.0.0
PORT=8787
```

Then set the client `serverUrl` to `http://<your-pc-lan-ip>:8787`.

The server also serves this folder at `/clients/…` (CORS enabled), so Quest can open:

`http://<pc-lan-ip>:8787/clients/quest/`

## Smoke notes

From repo root (server deps installed):

```bash
npm run smoke:clients
```

Manual checklist:

1. Start server: `npm run dev` (with `HOST=0.0.0.0` for Quest).
2. `curl -s http://127.0.0.1:8787/health` → `{"ok":true,...}`.
3. Desktop: see [`desktop/README.md`](desktop/README.md).
4. Quest: see [`quest/README.md`](quest/README.md).
5. Send `turn on the lights` from a client — reply comes from the server (Govee/HA keys never leave the server).
