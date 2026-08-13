const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("petAPI", {
  getSettings: () => ipcRenderer.invoke("settings:get"),
  saveSettings: (settings) => ipcRenderer.invoke("settings:save", settings),
  chat: (payload) => ipcRenderer.invoke("chat:complete", payload),
  listModels: () => ipcRenderer.invoke("models:list"),
  setWindowMode: (mode) => ipcRenderer.send("window:set-mode", mode),
  startWindowDrag: () => ipcRenderer.send("window:drag-start"),
  moveWindowDrag: () => ipcRenderer.send("window:drag-move"),
  endWindowDrag: () => ipcRenderer.send("window:drag-end"),
  roamWindow: () => ipcRenderer.invoke("window:roam"),
  resetWindowPosition: () => ipcRenderer.invoke("window:reset-position"),
  hideWindow: () => ipcRenderer.send("window:hide"),
  quitApp: () => ipcRenderer.send("app:quit"),
  onModeChanged: (callback) => {
    const listener = (_event, mode) => callback(mode);
    ipcRenderer.on("window:mode-changed", listener);
    return () => ipcRenderer.removeListener("window:mode-changed", listener);
  }
});
