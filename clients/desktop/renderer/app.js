import { checkHealth, sendChat, voice } from "../../shared/waffbot-api.js";

const els = {
  chat: document.getElementById("chat"),
  composer: document.getElementById("composer"),
  message: document.getElementById("message"),
  status: document.getElementById("status"),
  bubble: document.getElementById("bubble"),
  clippy: document.getElementById("clippy"),
  serverUrl: document.getElementById("server-url"),
  saveConfig: document.getElementById("btn-save-config"),
  mic: document.getElementById("btn-mic"),
  min: document.getElementById("btn-min"),
  hide: document.getElementById("btn-hide"),
};

/** @type {{ serverUrl: string }} */
let config = { serverUrl: "http://127.0.0.1:8787" };
let busy = false;

function setStatus(text, kind) {
  els.status.textContent = text;
  els.status.classList.toggle("ok", kind === "ok");
  els.status.classList.toggle("bad", kind === "bad");
}

function setBubble(text) {
  els.bubble.textContent = text;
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
  els.chat.appendChild(div);
  els.chat.scrollTop = els.chat.scrollHeight;
}

async function refreshHealth() {
  try {
    const health = await checkHealth(config.serverUrl, { signal: AbortSignal.timeout(4000) });
    if (health.ok) {
      setStatus(`Online · ${config.serverUrl}`, "ok");
      return true;
    }
    setStatus("Server replied oddly", "bad");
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
  els.clippy.classList.add("talking");
  appendMessage("user", text);
  els.message.value = "";
  setBubble("Sniffing that out…");
  try {
    const result = await sendChat(config.serverUrl, text, { signal: AbortSignal.timeout(60000) });
    const reply = result.reply || "(no reply)";
    const meta = [result.intent, result.source].filter(Boolean).join(" · ");
    appendMessage("bot", reply, meta || undefined);
    setBubble(reply.length > 90 ? `${reply.slice(0, 87)}…` : reply);
    voice.speak(reply);
    setStatus(`Online · ${config.serverUrl}`, "ok");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    appendMessage("bot", `Could not reach Waffbot: ${msg}`);
    setBubble("Tail droop — server unreachable.");
    setStatus(`Offline · ${config.serverUrl}`, "bad");
  } finally {
    busy = false;
    els.clippy.classList.remove("talking");
  }
}

async function init() {
  if (window.waffbotDesktop) {
    config = await window.waffbotDesktop.getConfig();
    els.min?.addEventListener("click", () => window.waffbotDesktop.minimize());
    els.hide?.addEventListener("click", () => window.waffbotDesktop.hideToTray());
  } else {
    // Browser fallback (useful for smoke / Ubuntu without Electron rebuild)
    try {
      const saved = localStorage.getItem("waffbot.desktop.config");
      if (saved) config = JSON.parse(saved);
    } catch {
      /* ignore */
    }
    els.min?.addEventListener("click", () => window.blur());
    els.hide?.addEventListener("click", () => {
      document.body.style.opacity = "0.35";
    });
  }

  els.serverUrl.value = config.serverUrl;
  els.saveConfig.addEventListener("click", async () => {
    const next = { serverUrl: els.serverUrl.value.trim() || "http://127.0.0.1:8787" };
    if (window.waffbotDesktop) {
      config = await window.waffbotDesktop.setConfig(next);
    } else {
      config = next;
      localStorage.setItem("waffbot.desktop.config", JSON.stringify(config));
    }
    els.serverUrl.value = config.serverUrl;
    setBubble("Got the new kennel address.");
    await refreshHealth();
  });

  els.composer.addEventListener("submit", (ev) => {
    ev.preventDefault();
    ask(els.message.value);
  });

  document.querySelectorAll("[data-cmd]").forEach((btn) => {
    btn.addEventListener("click", () => ask(btn.getAttribute("data-cmd")));
  });

  els.mic.addEventListener("click", async () => {
    if (!voice.canListen()) {
      setBubble("Voice stub: this browser has no SpeechRecognition.");
      return;
    }
    setBubble("Listening…");
    const heard = await voice.listenOnce();
    if (heard) {
      els.message.value = heard;
      await ask(heard);
    } else {
      setBubble("Didn't catch that — try typing.");
    }
  });

  if (!voice.canListen()) {
    els.mic.title = "Voice stub unavailable in this environment";
    els.mic.disabled = true;
  }

  await refreshHealth();
  setInterval(refreshHealth, 15000);
  els.message.focus();
}

init();
