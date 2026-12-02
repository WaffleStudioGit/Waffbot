# Waffbot · Meta Quest 3S

VR-friendly client path: a **Quest Browser / WebXR** floating Clippy panel that sends chat/commands to your PC’s Waffbot server.

A full Quest APK (Unity OpenXR) is heavier; this folder ships a starter Lincoln can open on-device today, plus Unity notes for a native build later ([`UNITY.md`](UNITY.md)).

## What you get

- Large-touch **2D panel** optimized for Quest Browser (primary, reliable path).
- Optional **Enter VR panel** → `immersive-vr` WebXR session with a floating chat plane (Three.js via CDN).
- Shared config: **server URL only** (no Govee/Groq/HA keys on-headset).

## Server (on your PC)

```bash
# repo root .env — listen on LAN so the headset can reach you
HOST=0.0.0.0
PORT=8787

npm run dev
```

Find your PC LAN IP (`ip a` / `ipconfig`). Example: `192.168.1.20`.

The server serves this client at:

`http://192.168.1.20:8787/clients/quest/`

(CORS is enabled for `/health` and `/v1/chat`.)

## Run on Quest 3S

1. Put the headset on the same Wi‑Fi as the PC.
2. Open **Meta Quest Browser**.
3. Visit `http://<pc-lan-ip>:8787/clients/quest/`.
4. Tap **Server** if the default URL is wrong; save `http://<pc-lan-ip>:8787`.
5. Use quick actions or the text field; optionally **Enter VR panel**.

### Local static preview (PC browser)

```bash
# from repo root, with server already running:
# open http://127.0.0.1:8787/clients/quest/
```

Or any static server pointed at `clients/quest/webxr` — then set Server URL manually.

## Smoke

1. From PC: `curl -s http://127.0.0.1:8787/clients/quest/webxr/index.html | head`
2. From PC: `curl -s http://127.0.0.1:8787/health`
3. On Quest Browser: page loads, status **Online**.
4. Send `turn on the lights` / a reminder — reply appears.
5. (Optional) Enter VR panel; controller **select** prompts for a message.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Offline on Quest | `HOST=0.0.0.0`, same Wi‑Fi, PC firewall allows port 8787 |
| VR button disabled | Use 2D panel; some Browser builds limit WebXR |
| Mixed-content blocked | Use `http://` on both sides on LAN (or terminate TLS yourself) |

## Next: native APK

See [`UNITY.md`](UNITY.md) for an OpenXR / Unity outline that reuses the same `/v1/chat` contract.
