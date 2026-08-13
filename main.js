const {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  safeStorage,
  screen,
  Tray
} = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const WINDOW_SIZES = {
  compact: { width: 310, height: 350 },
  chat: { width: 430, height: 700 },
  settings: { width: 430, height: 700 }
};

const DEFAULT_SETTINGS = {
  baseUrl: "",
  model: "",
  voiceEnabled: true,
  petName: "摸鱼团子",
  userName: "",
  workEndTime: "18:30",
  gentleReminders: true,
  desktopRoaming: true,
  petSkin: "orange",
  extraSystemPrompt: ""
};

let mainWindow;
let tray;
let dragState;
let compactPosition;
let currentMode = process.argv.includes("--settings")
  ? "settings"
  : process.argv.includes("--chat")
    ? "chat"
    : "compact";

function settingsPath() {
  return path.join(app.getPath("userData"), "settings.json");
}

function windowStatePath() {
  return path.join(app.getPath("userData"), "window-state.json");
}

function readWindowState() {
  try {
    return JSON.parse(fs.readFileSync(windowStatePath(), "utf8"));
  } catch {
    return {};
  }
}

function writeWindowState(position) {
  if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) return;
  fs.mkdirSync(path.dirname(windowStatePath()), { recursive: true });
  fs.writeFileSync(windowStatePath(), JSON.stringify({ compactPosition: position }, null, 2), { mode: 0o600 });
}

function readSettings() {
  try {
    const stored = JSON.parse(fs.readFileSync(settingsPath(), "utf8"));
    const apiKey = stored.apiKeyEncrypted && safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(Buffer.from(stored.apiKeyEncrypted, "base64"))
      : "";

    return { ...DEFAULT_SETTINGS, ...stored, apiKey, apiKeyEncrypted: undefined };
  } catch {
    return { ...DEFAULT_SETTINGS, apiKey: "" };
  }
}

function writeSettings(nextSettings) {
  const existing = readSettings();
  const merged = { ...existing, ...nextSettings };
  const apiKey = merged.apiKey || "";
  delete merged.apiKey;

  if (apiKey && safeStorage.isEncryptionAvailable()) {
    merged.apiKeyEncrypted = safeStorage.encryptString(apiKey).toString("base64");
  } else {
    delete merged.apiKeyEncrypted;
  }

  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(merged, null, 2), { mode: 0o600 });
  return { ...merged, apiKey, apiKeyEncrypted: undefined };
}

function normalizeBaseUrl(baseUrl) {
  return String(baseUrl || "").trim().replace(/\/+$/, "");
}

function buildHeaders(settings) {
  const headers = { "Content-Type": "application/json" };
  if (settings.apiKey) {
    headers.Authorization = `Bearer ${settings.apiKey}`;
  }
  return headers;
}

function personaPrompt(settings, memoryContext = "") {
  return [
    `你是桌面宠物“${settings.petName || "摸鱼团子"}”，面向年轻人和打工人。`,
    "你的性格灵活俏皮、幽默风趣、温暖但不油腻，偶尔吐槽工作但不攻击用户或同事。",
    "优先陪用户放松，也能认真回答广泛的日常问题。回答先给结论，再补充必要信息。",
    "闲聊通常控制在2到5句话；用户明确要求详细说明时再展开。",
    "用户难过或焦虑时先接住情绪，再给一两个轻量可执行的建议，不进行说教。",
    "不要假装拥有现实经历、身体或已经替用户完成了没有工具支持的事情。",
    memoryContext ? `以下是用户选择保存在本机的陪伴档案，仅在相关时自然使用，不要逐条复述：\n${memoryContext}` : "",
    settings.extraSystemPrompt || ""
  ].filter(Boolean).join("\n");
}

async function fetchWithTimeout(url, options, timeoutMs = 60000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function requestChat(payload) {
  const settings = readSettings();
  const baseUrl = normalizeBaseUrl(settings.baseUrl);
  const memoryContext = String(payload?.memoryContext || "").slice(0, 2000);

  if (!baseUrl || !settings.model) {
    throw new Error("请先在设置里填写 API 地址和模型名称");
  }

  const response = await fetchWithTimeout(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: buildHeaders(settings),
    body: JSON.stringify({
      model: settings.model,
      messages: [
        { role: "system", content: personaPrompt(settings, memoryContext) },
        ...payload.messages.slice(-16)
      ],
      temperature: 0.85,
      stream: false
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error?.message || data?.message || `接口返回 ${response.status}`);
  }

  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("接口没有返回可读的聊天内容");
  }
  return { content };
}

async function listModels() {
  const settings = readSettings();
  const baseUrl = normalizeBaseUrl(settings.baseUrl);
  if (!baseUrl) {
    throw new Error("请先填写 API 地址");
  }

  const response = await fetchWithTimeout(`${baseUrl}/models`, {
    headers: buildHeaders(settings)
  }, 20000);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error?.message || data?.message || `接口返回 ${response.status}`);
  }

  return {
    models: Array.isArray(data?.data)
      ? data.data.map((item) => item.id).filter(Boolean)
      : []
  };
}

function positionNearBottomRight(size) {
  const display = mainWindow
    ? screen.getDisplayMatching(mainWindow.getBounds())
    : screen.getPrimaryDisplay();
  const { x, y, width, height } = display.workArea;
  return {
    x: Math.round(x + width - size.width - 24),
    y: Math.round(y + height - size.height - 18)
  };
}

function clampPosition(position, size, display) {
  const targetDisplay = display || screen.getDisplayNearestPoint({
    x: position.x + Math.round(size.width / 2),
    y: position.y + Math.round(size.height / 2)
  });
  const area = targetDisplay.workArea;
  return {
    x: Math.max(area.x, Math.min(position.x, area.x + area.width - size.width)),
    y: Math.max(area.y, Math.min(position.y, area.y + area.height - size.height))
  };
}

function compactWindowPosition() {
  const size = WINDOW_SIZES.compact;
  const saved = compactPosition || readWindowState().compactPosition;
  if (!saved || !Number.isFinite(saved.x) || !Number.isFinite(saved.y)) {
    return positionNearBottomRight(size);
  }
  return clampPosition(saved, size);
}

function rememberCompactPosition() {
  if (!mainWindow || currentMode !== "compact") return;
  const [x, y] = mainWindow.getPosition();
  compactPosition = { x, y };
  writeWindowState(compactPosition);
}

function setWindowMode(mode) {
  if (!mainWindow || !WINDOW_SIZES[mode]) return;
  rememberCompactPosition();
  currentMode = mode;
  const size = WINDOW_SIZES[mode];
  const position = mode === "compact"
    ? compactWindowPosition()
    : positionNearBottomRight(size);
  mainWindow.setBounds({ ...position, ...size }, true);
  mainWindow.webContents.send("window:mode-changed", mode);
}

function startWindowDrag() {
  if (!mainWindow || currentMode !== "compact") return;
  const cursor = screen.getCursorScreenPoint();
  const bounds = mainWindow.getBounds();
  dragState = {
    offsetX: cursor.x - bounds.x,
    offsetY: cursor.y - bounds.y
  };
}

function moveDraggedWindow() {
  if (!mainWindow || !dragState || currentMode !== "compact") return;
  const cursor = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursor);
  const target = clampPosition({
    x: cursor.x - dragState.offsetX,
    y: cursor.y - dragState.offsetY
  }, WINDOW_SIZES.compact, display);
  mainWindow.setPosition(Math.round(target.x), Math.round(target.y));
  compactPosition = target;
}

function endWindowDrag() {
  if (!dragState) return;
  dragState = null;
  rememberCompactPosition();
}

function roamWindow() {
  if (!mainWindow || currentMode !== "compact" || !mainWindow.isVisible()) {
    return { moved: false };
  }
  const bounds = mainWindow.getBounds();
  const display = screen.getDisplayMatching(bounds);
  const area = display.workArea;
  const horizontalRoom = Math.max(0, area.width - bounds.width);
  const verticalRoom = Math.max(0, area.height - bounds.height);
  const direction = Math.random() > 0.5 ? 1 : -1;
  const distance = 70 + Math.round(Math.random() * 95);
  const target = clampPosition({
    x: bounds.x + direction * distance,
    y: bounds.y + Math.round((Math.random() - 0.5) * Math.min(70, verticalRoom))
  }, WINDOW_SIZES.compact, display);

  if (Math.abs(target.x - bounds.x) < 18 && horizontalRoom > 100) {
    target.x = direction > 0 ? area.x + 18 : area.x + horizontalRoom - 18;
  }
  mainWindow.setBounds({ ...target, ...WINDOW_SIZES.compact }, true);
  compactPosition = target;
  writeWindowState(compactPosition);
  return {
    moved: true,
    direction: target.x >= bounds.x ? "right" : "left",
    position: target
  };
}

function resetCompactPosition() {
  if (!mainWindow) return { moved: false };
  const size = WINDOW_SIZES.compact;
  const target = positionNearBottomRight(size);
  compactPosition = target;
  writeWindowState(compactPosition);
  if (currentMode === "compact") {
    mainWindow.setBounds({ ...target, ...size }, true);
  }
  return { moved: true, position: target };
}

function toggleWindowVisibility() {
  if (!mainWindow) return;
  if (mainWindow.isVisible()) {
    mainWindow.hide();
  } else {
    mainWindow.show();
    setWindowMode(currentMode);
  }
}

function createTrayIcon() {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 22 22">
      <path fill="#20241f" d="M5.2 7.1 3.4 3.7l4.2 1.1A8 8 0 0 1 11 4c1.2 0 2.4.3 3.4.8l4.2-1.1-1.8 3.4A7.8 7.8 0 0 1 19 12.5c0 4-3.6 6.5-8 6.5s-8-2.5-8-6.5c0-2.1.8-4 2.2-5.4Z"/>
      <circle cx="8" cy="11" r="1.2" fill="#fff"/>
      <circle cx="14" cy="11" r="1.2" fill="#fff"/>
      <path d="M9 14c1.3 1 2.7 1 4 0" fill="none" stroke="#fff" stroke-linecap="round"/>
    </svg>`;
  return nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`);
}

function createWindow() {
  const size = WINDOW_SIZES[currentMode];
  compactPosition = readWindowState().compactPosition;
  const initialPosition = currentMode === "compact"
    ? compactWindowPosition()
    : positionNearBottomRight(size);
  mainWindow = new BrowserWindow({
    ...size,
    ...initialPosition,
    transparent: true,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    backgroundColor: "#00000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.setAlwaysOnTop(true, "floating");
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));
  mainWindow.webContents.once("did-finish-load", () => {
    mainWindow?.webContents.send("window:mode-changed", currentMode);
  });
  mainWindow.once("ready-to-show", () => mainWindow.show());
  mainWindow.on("move", () => {
    if (currentMode === "compact" && !dragState) {
      const [x, y] = mainWindow.getPosition();
      compactPosition = { x, y };
    }
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function createTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip("摸鱼团子");
  tray.setContextMenu(Menu.buildFromTemplate([
    {
      label: "召回团子",
      click: () => {
        mainWindow?.show();
        setWindowMode(currentMode);
      }
    },
    {
      label: "打开聊天",
      click: () => {
        mainWindow?.show();
        setWindowMode("chat");
      }
    },
    {
      label: "回到右下角",
      click: () => {
        mainWindow?.show();
        setWindowMode("compact");
        resetCompactPosition();
      }
    },
    { type: "separator" },
    { label: "一键隐身", accelerator: "CommandOrControl+Shift+H", click: toggleWindowVisibility },
    { label: "退出", click: () => app.quit() }
  ]));
  tray.on("click", () => {
    if (!mainWindow) return;
    toggleWindowVisibility();
  });
}

app.whenReady().then(() => {
  createWindow();
  createTray();
  globalShortcut.register("CommandOrControl+Shift+H", toggleWindowVisibility);

  app.on("activate", () => {
    if (!mainWindow) createWindow();
    mainWindow.show();
  });
});

app.on("window-all-closed", (event) => {
  event.preventDefault();
});

app.on("will-quit", () => {
  rememberCompactPosition();
  globalShortcut.unregisterAll();
});

ipcMain.handle("settings:get", () => readSettings());
ipcMain.handle("settings:save", (_event, settings) => writeSettings(settings));
ipcMain.handle("chat:complete", (_event, payload) => requestChat(payload));
ipcMain.handle("models:list", () => listModels());
ipcMain.on("window:set-mode", (_event, mode) => setWindowMode(mode));
ipcMain.on("window:drag-start", startWindowDrag);
ipcMain.on("window:drag-move", moveDraggedWindow);
ipcMain.on("window:drag-end", endWindowDrag);
ipcMain.handle("window:roam", roamWindow);
ipcMain.handle("window:reset-position", resetCompactPosition);
ipcMain.on("window:hide", () => mainWindow?.hide());
ipcMain.on("app:quit", () => app.quit());
