/**
 * Waffbot desktop shell — system tray + always-on-top Clippy panel.
 * Works on Ubuntu (Linux) and Windows via Electron.
 */
const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const CONFIG_PATH = path.join(app.getPath("userData"), "config.json");
const DEFAULT_CONFIG = { serverUrl: "http://127.0.0.1:8787" };

let mainWindow = null;
let tray = null;
let isQuitting = false;

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
      if (raw && typeof raw.serverUrl === "string" && raw.serverUrl.trim()) {
        return { serverUrl: raw.serverUrl.trim().replace(/\/+$/, "") };
      }
    }
  } catch {
    /* fall through */
  }
  return { ...DEFAULT_CONFIG };
}

function saveConfig(config) {
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), "utf8");
}

function trayIcon() {
  const svgPath = path.join(__dirname, "..", "shared", "waffbot.svg");
  if (fs.existsSync(svgPath)) {
    const img = nativeImage.createFromPath(svgPath);
    if (!img.isEmpty()) return img.resize({ width: 32, height: 32 });
  }
  // 16x16 amber fallback
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = (y * size + x) * 4;
      const dx = x - 7.5;
      const dy = y - 7.5;
      const inside = dx * dx + dy * dy < 49;
      buf[i] = inside ? 212 : 0;
      buf[i + 1] = inside ? 161 : 0;
      buf[i + 2] = inside ? 90 : 0;
      buf[i + 3] = inside ? 255 : 0;
    }
  }
  return nativeImage.createFromBuffer(buf, { width: size, height: size });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 380,
    height: 560,
    minWidth: 320,
    minHeight: 420,
    show: false,
    frame: false,
    transparent: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    backgroundColor: "#1c1410",
    title: "Waffbot",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));

  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
  });

  mainWindow.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function buildTray() {
  tray = new Tray(trayIcon());
  tray.setToolTip("Waffbot");
  const menu = Menu.buildFromTemplate([
    {
      label: "Show Waffbot",
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: "Toggle always on top",
      click: () => {
        if (!mainWindow) return;
        const next = !mainWindow.isAlwaysOnTop();
        mainWindow.setAlwaysOnTop(next);
      },
    },
    { type: "separator" },
    {
      label: "Open config folder",
      click: () => shell.openPath(app.getPath("userData")),
    },
    {
      label: "Quit",
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  tray.on("click", () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible()) mainWindow.hide();
    else {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

ipcMain.handle("waffbot:get-config", () => loadConfig());
ipcMain.handle("waffbot:set-config", (_event, config) => {
  const next = {
    serverUrl: String(config?.serverUrl || DEFAULT_CONFIG.serverUrl).trim().replace(/\/+$/, ""),
  };
  saveConfig(next);
  return next;
});
ipcMain.handle("waffbot:window-minimize", () => {
  mainWindow?.minimize();
});
ipcMain.handle("waffbot:window-hide", () => {
  mainWindow?.hide();
});
ipcMain.handle("waffbot:platform", () => process.platform);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    createWindow();
    buildTray();
  });

  app.on("before-quit", () => {
    isQuitting = true;
  });

  app.on("window-all-closed", () => {
    // Keep tray alive on all platforms until Quit.
  });
}
