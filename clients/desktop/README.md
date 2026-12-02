# Waffbot desktop (Ubuntu + Windows)

Clippy-style floating panel with system tray. Talks to `POST /v1/chat` on your Waffbot server.

## Requirements

- Node.js 20+
- Ubuntu 22.04+ **or** Windows 10/11
- Running Waffbot server (repo root)

On Ubuntu you may need Electron OS deps (typical):

```bash
sudo apt-get install -y libgtk-3-0 libnotify4 libnss3 libxss1 libxtst6 xdg-utils libatspi2.0-0 libuuid1 libsecret-1-0
```

## Setup

```bash
cd clients/desktop
npm install
```

Optional: copy [`../shared/config.example.json`](../shared/config.example.json) mentally — the app stores `serverUrl` under Electron `userData` (tray menu → Open config folder). Defaults to `http://127.0.0.1:8787`.

## Run

```bash
# terminal 1 — repo root
npm run dev

# terminal 2
cd clients/desktop
npm start
```

- Close (×) hides to tray (does not quit).
- Tray → **Quit** exits.
- Tray → **Toggle always on top**.
- Quick buttons: lights on/off, reminder.
- **Mic** uses the Web Speech API when the OS/browser stack provides it (stub/no-op otherwise).
- Speech reply uses `speechSynthesis` when available.

### Browser fallback (no Electron)

Serve or open the renderer via the Waffbot server:

`http://127.0.0.1:8787/clients/desktop/renderer/`

Config then lives in `localStorage`. Tray / always-on-top need Electron.

## Smoke

1. Server healthy: `curl -s http://127.0.0.1:8787/health`
2. Launch desktop client; status shows **Online**.
3. Click **Lights on** (or type a reminder).
4. Confirm a Waffbot reply appears; intent/source meta shows under the bubble when present.
5. Change Server URL in the panel, Save, confirm status updates.

API keys are **not** configured in this client.
