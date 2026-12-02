import { checkHealth, sendChat, parseClientConfig } from "../../shared/waffbot-api.js";

const STORAGE_KEY = "waffbot.quest.config";

const els = {
  status: document.getElementById("status"),
  log: document.getElementById("log"),
  composer: document.getElementById("composer"),
  message: document.getElementById("message"),
  btnXr: document.getElementById("btn-xr"),
  btnSettings: document.getElementById("btn-settings"),
  settings: document.getElementById("settings"),
  serverUrl: document.getElementById("server-url"),
  settingsForm: document.getElementById("settings-form"),
  canvas: document.getElementById("xr-canvas"),
};

/** @type {{ serverUrl: string }} */
let config = loadConfig();
let busy = false;

/** @type {null | { end: () => void }} */
let xrSessionHandle = null;

function loadConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return parseClientConfig(JSON.parse(raw));
  } catch {
    /* ignore */
  }
  // When served from the Waffbot server itself, default to same origin.
  if (typeof location !== "undefined" && /^https?:$/i.test(location.protocol)) {
    return { serverUrl: location.origin };
  }
  return { serverUrl: "http://127.0.0.1:8787" };
}

function saveConfig(next) {
  config = parseClientConfig(next);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
}

function setStatus(text, kind) {
  els.status.textContent = text;
  els.status.classList.toggle("ok", kind === "ok");
  els.status.classList.toggle("bad", kind === "bad");
}

function appendMessage(role, text, meta) {
  const div = document.createElement("div");
  div.className = `msg ${role}`;
  div.textContent = text;
  if (meta) {
    const m = document.createElement("span");
    m.className = "meta";
    m.textContent = meta;
    div.appendChild(m);
  }
  els.log.appendChild(div);
  els.log.scrollTop = els.log.scrollHeight;
  paintPanelTexture();
}

async function refreshHealth() {
  try {
    const health = await checkHealth(config.serverUrl, { signal: AbortSignal.timeout(4000) });
    if (health.ok) {
      setStatus(`Online · ${config.serverUrl}`, "ok");
      return true;
    }
    setStatus("Server returned an unexpected health payload", "bad");
    return false;
  } catch {
    setStatus(`Offline · ${config.serverUrl}`, "bad");
    return false;
  }
}

async function ask(message) {
  const text = String(message || "").trim();
  if (!text || busy) return;
  busy = true;
  appendMessage("user", text);
  els.message.value = "";
  try {
    const result = await sendChat(config.serverUrl, text, { signal: AbortSignal.timeout(60000) });
    const reply = result.reply || "(no reply)";
    const meta = [result.intent, result.source].filter(Boolean).join(" · ");
    appendMessage("bot", reply, meta || undefined);
    setStatus(`Online · ${config.serverUrl}`, "ok");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    appendMessage("bot", `Could not reach Waffbot: ${msg}`);
    setStatus(`Offline · ${config.serverUrl}`, "bad");
  } finally {
    busy = false;
  }
}

/** @type {HTMLCanvasElement | null} */
let panelCanvas = null;
/** @type {CanvasRenderingContext2D | null} */
let panelCtx = null;
/** @type {import('three').CanvasTexture | null} */
let panelTexture = null;

function ensurePanelCanvas() {
  if (panelCanvas && panelCtx) return;
  panelCanvas = document.createElement("canvas");
  panelCanvas.width = 1024;
  panelCanvas.height = 768;
  panelCtx = panelCanvas.getContext("2d");
  paintPanelTexture();
}

function paintPanelTexture() {
  ensurePanelCanvas();
  if (!panelCtx || !panelCanvas) return;
  const ctx = panelCtx;
  const w = panelCanvas.width;
  const h = panelCanvas.height;

  ctx.fillStyle = "#1c1410";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#3a2a1c";
  ctx.fillRect(0, 0, w, 96);

  ctx.fillStyle = "#f7ecda";
  ctx.font = "bold 48px sans-serif";
  ctx.fillText("Waffbot", 40, 64);

  ctx.fillStyle = "#bba58c";
  ctx.font = "28px sans-serif";
  ctx.fillText(els.status.textContent || "", 40, 140);

  const lines = [];
  for (const node of els.log.querySelectorAll(".msg")) {
    const role = node.classList.contains("user") ? "You" : "Waffbot";
    lines.push(`${role}: ${node.childNodes[0]?.textContent ?? ""}`);
  }
  const recent = lines.slice(-8);
  ctx.fillStyle = "#f7ecda";
  ctx.font = "32px sans-serif";
  let y = 200;
  for (const line of recent) {
    const wrapped = wrapText(ctx, line, w - 80);
    for (const part of wrapped) {
      ctx.fillText(part, 40, y);
      y += 40;
      if (y > h - 40) break;
    }
    y += 12;
    if (y > h - 40) break;
  }

  if (panelTexture) panelTexture.needsUpdate = true;
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} maxWidth
 */
function wrapText(ctx, text, maxWidth) {
  const words = text.split(/\s+/);
  const lines = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

async function startXr() {
  if (!navigator.xr) {
    setStatus("WebXR not available in this browser", "bad");
    return;
  }
  const supported = await navigator.xr.isSessionSupported("immersive-vr");
  if (!supported) {
    setStatus("immersive-vr not supported — use the 2D panel in Quest Browser", "bad");
    return;
  }

  ensurePanelCanvas();

  const THREE = await import("https://esm.sh/three@0.170.0");
  const { Scene, PerspectiveCamera, WebGLRenderer, PlaneGeometry, MeshBasicMaterial, Mesh, CanvasTexture, Color, Vector3, Group } =
    THREE;

  const scene = new Scene();
  scene.background = new Color(0x0d0a08);
  const camera = new PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.01, 50);
  const renderer = new WebGLRenderer({
    canvas: els.canvas,
    antialias: true,
    alpha: false,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.xr.enabled = true;

  panelTexture = new CanvasTexture(panelCanvas);
  const panel = new Mesh(
    new PlaneGeometry(1.4, 1.05),
    new MeshBasicMaterial({ map: panelTexture }),
  );
  panel.position.set(0, 1.35, -1.6);

  const mascot = new Mesh(
    new PlaneGeometry(0.35, 0.35),
    new MeshBasicMaterial({ color: 0xe0a45a }),
  );
  mascot.position.set(-0.55, 1.95, -1.55);

  const root = new Group();
  root.add(panel);
  root.add(mascot);
  scene.add(root);

  // Reference space origin follows player; keep panel in front on session start.
  const session = await navigator.xr.requestSession("immersive-vr", {
    optionalFeatures: ["local-floor", "bounded-floor", "hand-tracking"],
  });
  await renderer.xr.setSession(session);
  document.body.classList.add("xr-active");
  paintPanelTexture();

  const clockBump = () => {
    mascot.position.y = 1.95 + Math.sin(performance.now() / 450) * 0.03;
  };

  renderer.setAnimationLoop(() => {
    clockBump();
    renderer.render(scene, camera);
  });

  // Simple select: when user squeezes/trigger, focus message via prompt fallback.
  session.addEventListener("select", () => {
    const text = window.prompt("Message for Waffbot");
    if (text) ask(text);
  });

  const end = () => {
    renderer.setAnimationLoop(null);
    session.end().catch(() => {});
    document.body.classList.remove("xr-active");
    xrSessionHandle = null;
    panelTexture = null;
  };

  session.addEventListener("end", () => {
    document.body.classList.remove("xr-active");
    renderer.setAnimationLoop(null);
    xrSessionHandle = null;
  });

  xrSessionHandle = { end };
  // Keep unused THREE helpers referenced for clarity / future raycasters.
  void Vector3;
}

async function initXrButton() {
  if (!navigator.xr) {
    els.btnXr.textContent = "VR unavailable — use 2D panel";
    els.btnXr.disabled = true;
    return;
  }
  try {
    const ok = await navigator.xr.isSessionSupported("immersive-vr");
    els.btnXr.disabled = !ok;
    els.btnXr.textContent = ok ? "Enter VR panel" : "VR unsupported — use 2D panel";
  } catch {
    els.btnXr.disabled = true;
    els.btnXr.textContent = "VR check failed — use 2D panel";
  }
}

els.composer.addEventListener("submit", (ev) => {
  ev.preventDefault();
  ask(els.message.value);
});

document.querySelectorAll("[data-cmd]").forEach((btn) => {
  btn.addEventListener("click", () => ask(btn.getAttribute("data-cmd")));
});

els.btnSettings.addEventListener("click", () => {
  els.serverUrl.value = config.serverUrl;
  els.settings.showModal();
});

els.settingsForm.addEventListener("submit", (ev) => {
  const submitter = ev.submitter;
  if (submitter && submitter.id === "btn-save") {
    saveConfig({ serverUrl: els.serverUrl.value });
    refreshHealth();
  }
});

els.btnXr.addEventListener("click", () => {
  if (xrSessionHandle) xrSessionHandle.end();
  else startXr().catch((err) => {
    const msg = err instanceof Error ? err.message : String(err);
    setStatus(`VR start failed: ${msg}`, "bad");
  });
});

els.serverUrl.value = config.serverUrl;
initXrButton();
refreshHealth();
setInterval(refreshHealth, 15000);
appendMessage("bot", "Woof — Quest client ready. Point Server at your PC if needed.");
