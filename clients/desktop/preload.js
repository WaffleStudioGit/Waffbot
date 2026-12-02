const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("waffbotDesktop", {
  getConfig: () => ipcRenderer.invoke("waffbot:get-config"),
  setConfig: (config) => ipcRenderer.invoke("waffbot:set-config", config),
  minimize: () => ipcRenderer.invoke("waffbot:window-minimize"),
  hideToTray: () => ipcRenderer.invoke("waffbot:window-hide"),
  platform: () => ipcRenderer.invoke("waffbot:platform"),
});
