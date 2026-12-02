# Unity / OpenXR path (Quest 3S APK)

Use this when you want a sideloaded APK instead of Quest Browser / WebXR.

## Fit with this repo

- Keep **all secrets on the Node server**.
- Unity client holds only `serverUrl` (ScriptableObject or `StreamingAssets/config.json`).
- Call the same HTTP API:

```http
GET  {serverUrl}/health
POST {serverUrl}/v1/chat
Content-Type: application/json

{"message":"turn on the lights"}
```

## Suggested stack

1. Unity 2022.3 LTS (or 6) + **Meta XR SDK** / OpenXR plugin targeting Android (Quest).
2. Simple world-space **Canvas** panel (Clippy mascot + InputField + Send).
3. `UnityWebRequest` wrapper mirroring [`../shared/waffbot-api.js`](../shared/waffbot-api.js).
4. Optional: voice via Meta voice SDK or Unity dictation — still send final text to `/v1/chat`.

## Project sketch

```
Assets/
  Waffbot/
    Config/WaffbotConfig.asset    // serverUrl
    Scripts/WaffbotApi.cs
    Scripts/WaffbotPanel.cs
    Art/waffbot.png               // export from clients/shared/waffbot.svg
    Prefabs/WaffbotPanel.prefab
```

`WaffbotApi.cs` responsibilities:

- `CheckHealthAsync()`
- `SendChatAsync(string message)` → parse `reply`, `intent`, `source`
- No API keys in player prefs / APK

## Build / run (Lincoln)

1. Switch platform to Android; min API level per Meta docs; IL2CPP + ARM64.
2. Enable OpenXR + Quest feature group; microphone only if you add voice.
3. Build APK / App Bundle; sideload with Meta Quest Developer Hub or `adb install`.
4. Set `serverUrl` to `http://<pc-lan-ip>:8787` before build, or ship an in-headset settings field (recommended).

## Why WebXR first

Browser + `/clients/quest/` needs no APK pipeline and validates the server contract immediately. Treat Unity as the packaging step once the floating-panel UX feels right.
