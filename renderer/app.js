const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const DEFAULT_SETTINGS = {
  baseUrl: "",
  apiKey: "",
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

const COMPANION_STORAGE_KEY = "moyuCompanionStateV1";
const LEVELS = [
  { level: 1, threshold: 0, title: "初识搭子" },
  { level: 2, threshold: 30, title: "工位同盟" },
  { level: 3, threshold: 80, title: "默契搭子" },
  { level: 4, threshold: 150, title: "灵魂摸鱼友" },
  { level: 5, threshold: 260, title: "终身饭搭子" }
];

const localPetAPI = {
  async getSettings() {
    try {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem("deskPetSettings") || "{}") };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  },
  async saveSettings(settings) {
    localStorage.setItem("deskPetSettings", JSON.stringify(settings));
    return settings;
  },
  async listModels() {
    const settings = await this.getSettings();
    const baseUrl = settings.baseUrl.replace(/\/+$/, "");
    if (!baseUrl) throw new Error("请先填写 API 地址");
    const response = await fetch(`${baseUrl}/models`, {
      headers: settings.apiKey ? { Authorization: `Bearer ${settings.apiKey}` } : {}
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data?.error?.message || `接口返回 ${response.status}`);
    return { models: (data?.data || []).map((item) => item.id).filter(Boolean) };
  },
  async chat() {
    throw new Error("网页预览使用本地回复；桌面模式才能安全调用 API");
  },
  setWindowMode() {},
  startWindowDrag() {},
  moveWindowDrag() {},
  endWindowDrag() {},
  async roamWindow() {
    return { moved: false };
  },
  async resetWindowPosition() {
    return { moved: false };
  },
  hideWindow() {},
  quitApp() {
    window.close();
  },
  onModeChanged() {
    return () => {};
  }
};

const bridge = window.petAPI || localPetAPI;
const isDesktop = Boolean(window.petAPI);
const petClasses = [
  "is-poked",
  "is-resting",
  "is-thinking",
  "is-listening",
  "is-talking",
  "is-comforting",
  "is-celebrating",
  "is-walking",
  "idle-hop",
  "idle-stretch",
  "idle-look"
];

let settings = { ...DEFAULT_SETTINGS };
let companion = createDefaultCompanionState();
let currentMode = "compact";
let messages = [];
let recognition;
let isSending = false;
let toastTimer;
let idleTimer;
let bubbleTimer;
let focusTimer;
let reminderTimer;
let roamTimer;
let petDrag;
let suppressPetClick = false;
let draftPetSkin = DEFAULT_SETTINGS.petSkin;
let currentToolResult = "";

const elements = {
  body: document.body,
  pet: $("#petButton"),
  petStage: $("#petStage"),
  petBubble: $("#petBubble"),
  reactionLayer: $("#reactionLayer"),
  openChat: $("#openChatButton"),
  poke: $("#pokeButton"),
  rest: $("#restButton"),
  collapse: $("#collapseButton"),
  settingsButton: $("#settingsButton"),
  toolsButton: $("#toolsButton"),
  back: $("#backButton"),
  quit: $("#quitButton"),
  composer: $("#composer"),
  input: $("#messageInput"),
  mic: $("#micButton"),
  messageList: $("#messageList"),
  typing: $("#typingIndicator"),
  toast: $("#toast"),
  settingsForm: $("#settingsForm"),
  petNameInput: $("#petNameInput"),
  voiceEnabledInput: $("#voiceEnabledInput"),
  baseUrlInput: $("#baseUrlInput"),
  apiKeyInput: $("#apiKeyInput"),
  modelInput: $("#modelInput"),
  modelOptions: $("#modelOptions"),
  extraPromptInput: $("#extraPromptInput"),
  toggleKey: $("#toggleKeyButton"),
  testApi: $("#testApiButton"),
  petNameTitle: $("#petNameTitle"),
  moodText: $("#moodText"),
  dateChip: $("#dateChip"),
  dailyLine: $("#dailyLine"),
  levelBadge: $("#levelBadge"),
  bondTitle: $("#bondTitle"),
  bondProgress: $("#bondProgress"),
  focusEntry: $("#focusEntryButton"),
  focusEntryTime: $("#focusEntryTime"),
  focusEntryLabel: $("#focusEntryLabel"),
  focusPanel: $("#focusPanel"),
  focusTime: $("#focusTime"),
  focusStatusText: $("#focusStatusText"),
  focusPresets: $("#focusPresets"),
  focusAction: $("#focusActionButton"),
  focusStop: $("#focusStopButton"),
  closeFocus: $("#closeFocusButton"),
  reportButton: $("#reportButton"),
  reportModal: $("#reportModal"),
  closeReport: $("#closeReportButton"),
  reportDate: $("#reportDate"),
  reportStamp: $("#reportStamp"),
  reportSummary: $("#reportSummary"),
  reportChats: $("#reportChats"),
  reportFocus: $("#reportFocus"),
  reportInteractions: $("#reportInteractions"),
  reportMood: $("#reportMood"),
  reportQuote: $("#reportQuote"),
  moodChoices: $("#moodChoices"),
  checkout: $("#checkoutButton"),
  toolModal: $("#toolModal"),
  closeTools: $("#closeToolsButton"),
  toolGrid: $("#toolGrid"),
  decisionInput: $("#decisionInput"),
  toolResult: $("#toolResult"),
  useToolResult: $("#useToolResultButton"),
  userNameInput: $("#userNameInput"),
  workEndTimeInput: $("#workEndTimeInput"),
  gentleRemindersInput: $("#gentleRemindersInput"),
  desktopRoamingInput: $("#desktopRoamingInput"),
  skinOptions: $("#skinOptions"),
  skinName: $("#skinName"),
  moveHint: $("#moveHint"),
  memoryList: $("#memoryList"),
  clearMemories: $("#clearMemoriesButton")
};

const idleLines = [
  "先喝口水，再和世界掰头。",
  "你工作，我负责在旁边显得很忙。",
  "今天也在工位上优雅地渡劫。",
  "别急，宇宙也不是一天建完的。",
  "摸鱼不是偷懒，是给大脑散热。",
  "周报还没写，但你已经很努力了。",
  "要不要把烦恼先寄存在我肚子里？"
];

const dailyLines = [
  "今日宜：把“马上做”翻译成“先喝口水”。",
  "今日宜：认真吃饭，敷衍一下焦虑。",
  "今日宜：完成小事，奖励自己一大口空气。",
  "今日宜：不和周一讲道理。",
  "今日宜：适度摸鱼，持续呼吸。",
  "今日宜：下班后把工位留给工位。"
];

const pokeLines = [
  "哎呀！工伤要算双倍零食。",
  "再戳一下，我就要反向汇报你了。",
  "检测到无效点击，但情绪价值已到账。",
  "你戳的是团子，弹回来的是快乐。",
  "这位同学，请尊重一下我的柔软。"
];

const restLines = [
  "好，启动两分钟合法发呆。",
  "闭眼十秒，假装自己是一块不回消息的石头。",
  "今天先不卷，卷心菜都替你累。",
  "暂停营业，灵魂正在茶水间。"
];

const greetings = [
  "我在。你负责说，我负责把事情聊得没那么沉。",
  "来了来了，今天是要吐槽、问问题，还是单纯找个搭子？",
  "在线，精神状态稳定在“还能再喝一杯”附近。"
];

const jokeReplies = [
  "同事问我为什么总盯着时钟。我说不是等下班，是在做时间管理。时钟听完都加速了。",
  "为什么程序员不喜欢户外？因为外面没有撤销键。别打我，冷笑话部门 KPI 完成了。",
  "老板说公司像家。我沉思片刻：那我下班回家，算不算回家加班？"
];

const comfortReplies = [
  "辛苦了。你现在不需要立刻振作，先把肩膀放下来，喝两口水。今天能撑到这里，已经不是小事了。",
  "累不是你不行，是今天消耗真的很大。先只处理下一件最小的事，剩下的让未来的你接班。",
  "抱一下，不收工时。你可以短暂地什么都不解决，先让自己缓一口气。"
];

const foodReplies = [
  "团子今日三选一：热乎的面、带脆皮的饭、或者一顿有菜有肉的麻辣烫。选不出就看哪家配送最快，效率也是一种命运。",
  "别让选择困难饿到你：想舒服就面，想满足就饭，想热闹就火锅。今天优先照顾胃，不照顾 KPI。",
  "随机午饭转盘启动：咖喱饭、番茄牛腩面、鸡腿饭。闭眼指一个，反悔也算你赢。"
];

const reportQuotes = [
  "今天没有白过，只是有些成果比较害羞。",
  "你不是效率机器，顺利呼吸到下班也算今日成就。",
  "待办可以跨天，你的疲惫不必继续加班。",
  "今天的你已经交卷，剩下的题明天再答。",
  "工位留在公司，生活记得随身带走。"
];

const skinLabels = {
  orange: "元气橘",
  mint: "薄荷班",
  cocoa: "可可休"
};

const lunchOptions = [
  "番茄牛腩饭：热乎、稳妥，今天不冒险。",
  "麻辣烫：蔬菜和肉都能选，假装营养均衡。",
  "鸡腿饭：交给脆皮解决一部分情绪。",
  "汤面：胃需要的是安慰，不是头脑风暴。",
  "咖喱饭：选择不多，但每一口都很明确。",
  "轻食加一份主食：健康可以，挨饿不行。"
];

const fortuneOptions = [
  "上上签：适合先做最小的一步，后面的路会自己出现。",
  "平稳签：不宜硬刚，适合礼貌地把需求问清楚。",
  "摸鱼签：大脑温度过高，建议合法散热十分钟。",
  "好运签：今天适合提交、汇报，以及准时下班。",
  "回血签：少答应一件不必要的事，运势立刻上涨。"
];

const worklineOptions = [
  "“我先确认一下目标和优先级，避免后面重复调整。”",
  "“这部分我可以接，不过需要同步调整当前任务的排期。”",
  "“我先整理一个最小可行方案，确认方向后再继续展开。”",
  "“为了保证结果一致，我们把最终口径在群里对齐一下。”",
  "“这个时间点风险比较高，我建议先保核心范围。”"
];

function nowLabel() {
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(new Date());
}

function todayKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function createDailyState() {
  return {
    date: todayKey(),
    chatCount: 0,
    focusMinutes: 0,
    focusSessions: 0,
    pokes: 0,
    rests: 0,
    toolUses: 0,
    moods: { happy: 0, tired: 0, stressed: 0, neutral: 0 },
    manualMood: null,
    checkedOut: false,
    reminderShown: false
  };
}

function createDefaultCompanionState() {
  return {
    xp: 0,
    totalChats: 0,
    totalFocusSessions: 0,
    memories: [],
    daily: createDailyState(),
    focus: {
      status: "idle",
      durationMinutes: 25,
      remainingSeconds: 25 * 60,
      endsAt: null
    }
  };
}

function loadCompanionState() {
  const fallback = createDefaultCompanionState();
  try {
    const stored = JSON.parse(localStorage.getItem(COMPANION_STORAGE_KEY) || "{}");
    const daily = stored.daily?.date === todayKey()
      ? {
          ...fallback.daily,
          ...stored.daily,
          moods: { ...fallback.daily.moods, ...stored.daily.moods }
        }
      : fallback.daily;
    const focus = { ...fallback.focus, ...stored.focus };
    if (!["idle", "running", "paused"].includes(focus.status)) {
      focus.status = "idle";
    }
    return {
      ...fallback,
      ...stored,
      memories: Array.isArray(stored.memories) ? stored.memories.slice(0, 12) : [],
      daily,
      focus
    };
  } catch {
    return fallback;
  }
}

function saveCompanionState() {
  localStorage.setItem(COMPANION_STORAGE_KEY, JSON.stringify(companion));
}

function ensureTodayState() {
  if (companion.daily.date === todayKey()) return;
  companion.daily = createDailyState();
  saveCompanionState();
}

function getLevelMeta(xp = companion.xp) {
  let index = 0;
  LEVELS.forEach((item, itemIndex) => {
    if (xp >= item.threshold) index = itemIndex;
  });
  const current = LEVELS[index];
  const next = LEVELS[index + 1] || null;
  const progress = next
    ? Math.round(((xp - current.threshold) / (next.threshold - current.threshold)) * 100)
    : 100;
  return { ...current, next, progress: Math.max(0, Math.min(100, progress)) };
}

function updateBondUI() {
  const level = getLevelMeta();
  elements.levelBadge.textContent = `LV.${level.level}`;
  elements.bondTitle.textContent = level.title;
  elements.bondProgress.style.width = `${level.progress}%`;
  elements.bondProgress.parentElement.title = level.next
    ? `距离 ${level.next.title} 还差 ${level.next.threshold - companion.xp} 点默契`
    : "默契值已经满格";
}

function gainXp(amount, reason = "") {
  const previousLevel = getLevelMeta().level;
  companion.xp += amount;
  saveCompanionState();
  updateBondUI();
  const currentLevel = getLevelMeta();
  if (currentLevel.level > previousLevel) {
    updateBubble(`升级啦！我们现在是“${currentLevel.title}”。`);
    showReaction("★");
    setPetState("is-celebrating", 1700);
    showToast(`默契升级：${currentLevel.title}${reason ? ` · ${reason}` : ""}`, 3800);
  }
}

function normalizeMemory(text) {
  return String(text || "").trim().replace(/[。！？!?]+$/, "").slice(0, 48);
}

function remember(type, text) {
  const value = normalizeMemory(text);
  if (!value) return false;
  const fingerprint = `${type}:${value}`.toLowerCase();
  if (companion.memories.some((item) => `${item.type}:${item.text}`.toLowerCase() === fingerprint)) {
    return false;
  }
  if (type === "称呼") {
    companion.memories = companion.memories.filter((item) => item.type !== "称呼");
  }
  companion.memories.unshift({
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    type,
    text: value,
    createdAt: new Date().toISOString()
  });
  companion.memories = companion.memories.slice(0, 12);
  saveCompanionState();
  renderMemories();
  return true;
}

function extractMemories(text) {
  const candidates = [];
  const nameMatch = text.match(/(?:我叫|叫我)([\u4e00-\u9fa5A-Za-z0-9_-]{1,12})/);
  const likeMatch = text.match(/我(?:很|最)?喜欢([^，。！？\n]{1,28})/);
  const dislikeMatch = text.match(/我(?:不喜欢|讨厌)([^，。！？\n]{1,28})/);
  const workMatch = text.match(/我在([^，。！？\n]{2,24})(?:工作|上班)/);
  const explicitMatch = text.match(/记住[：:，,\s]*(.{2,48})/);
  if (nameMatch) candidates.push(["称呼", nameMatch[1]]);
  if (likeMatch) candidates.push(["喜欢", likeMatch[1]]);
  if (dislikeMatch) candidates.push(["不喜欢", dislikeMatch[1]]);
  if (workMatch) candidates.push(["工作", workMatch[1]]);
  if (explicitMatch && !candidates.length) candidates.push(["重要", explicitMatch[1]]);
  const remembered = candidates.filter(([type, value]) => remember(type, value));
  if (remembered.length) {
    showToast(`团子记住了：${remembered[0][1]}`, 3000);
  }
}

function buildMemoryContext() {
  const lines = [];
  if (settings.userName) lines.push(`用户希望被称为：${settings.userName}`);
  companion.memories.forEach((item) => lines.push(`${item.type}：${item.text}`));
  lines.push(`当前陪伴关系：${getLevelMeta().title}`);
  return lines.join("\n").slice(0, 1800);
}

function preferredUserName() {
  return settings.userName
    || companion.memories.find((item) => item.type === "称呼")?.text
    || "";
}

function renderMemories() {
  elements.memoryList.innerHTML = "";
  if (!companion.memories.length) {
    const empty = document.createElement("span");
    empty.className = "empty-memory";
    empty.textContent = "还没有记忆，试试说“记住我喜欢咖啡”。";
    elements.memoryList.append(empty);
    return;
  }
  companion.memories.forEach((memory) => {
    const chip = document.createElement("span");
    chip.className = "memory-chip";
    const label = document.createElement("b");
    const remove = document.createElement("button");
    label.textContent = `${memory.type} · ${memory.text}`;
    remove.type = "button";
    remove.dataset.memoryId = memory.id;
    remove.setAttribute("aria-label", `忘记${memory.text}`);
    remove.textContent = "×";
    chip.append(label, remove);
    elements.memoryList.append(chip);
  });
}

function detectEmotion(text) {
  if (/焦虑|压力|崩|烦死|难受|委屈|害怕|担心|撑不住/.test(text)) {
    return {
      key: "stressed",
      label: "精神状态：先接住你，再处理事情",
      bubble: "先不用硬撑，我在这儿接住一点。",
      petClass: "is-comforting",
      reaction: "♥"
    };
  }
  if (/累|困|疲惫|没精神|不想动|想睡/.test(text)) {
    return {
      key: "tired",
      label: "精神状态：轻声营业，认真陪你",
      bubble: "电量不够就先充一小格，不批评自己。",
      petClass: "is-comforting",
      reaction: "♥"
    };
  }
  if (/开心|高兴|好耶|太棒|哈哈|笑死|喜欢|可爱|顺利|完成|搞定/.test(text)) {
    return {
      key: "happy",
      label: "精神状态：快乐到想原地弹一下",
      bubble: "收到快乐信号！允许原地庆祝三秒。",
      petClass: "is-celebrating",
      reaction: "★"
    };
  }
  return {
    key: "neutral",
    label: /工作|加班|老板|周报|开会/.test(text)
      ? "精神状态：对工位保持礼貌"
      : "精神状态：比周一好一点",
    bubble: "我在听，继续说。",
    petClass: "idle-look",
    reaction: null
  };
}

function applyEmotionFeedback(emotion) {
  elements.body.dataset.emotion = emotion.key;
  elements.moodText.textContent = emotion.label;
  updateBubble(emotion.bubble);
  setPetState(emotion.petClass, emotion.key === "neutral" ? 1100 : 1800);
  if (emotion.reaction) showReaction(emotion.reaction);
  companion.daily.moods[emotion.key] += 1;
}

function formatDuration(totalSeconds) {
  const safeSeconds = Math.max(0, Math.round(totalSeconds));
  const minutes = String(Math.floor(safeSeconds / 60)).padStart(2, "0");
  const seconds = String(safeSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function getFocusRemaining() {
  if (companion.focus.status === "running" && companion.focus.endsAt) {
    return Math.max(0, Math.ceil((companion.focus.endsAt - Date.now()) / 1000));
  }
  return companion.focus.remainingSeconds;
}

function updateFocusUI() {
  const focus = companion.focus;
  const remaining = getFocusRemaining();
  const timeLabel = formatDuration(remaining);
  elements.focusTime.textContent = timeLabel;
  elements.focusEntryTime.textContent = focus.status === "idle"
    ? `${focus.durationMinutes}分`
    : timeLabel;
  elements.focusEntryLabel.textContent = focus.status === "idle"
    ? "专注一下"
    : focus.status === "running" ? "陪你专注中" : "专注已暂停";
  elements.focusAction.textContent = focus.status === "running"
    ? "暂停一下"
    : focus.status === "paused" ? "继续专注" : "开始专注";
  elements.focusStop.hidden = focus.status === "idle";
  elements.focusPresets.classList.toggle("is-locked", focus.status !== "idle");
  elements.focusStatusText.textContent = focus.status === "running"
    ? "团子已进入陪伴模式，先只处理眼前这一件事。"
    : focus.status === "paused"
      ? "喘口气，剩下的时间已经替你保管好。"
      : "选一段时间，团子陪你把这件事做完。";
  $$("#focusPresets button").forEach((button) => {
    button.classList.toggle("is-selected", Number(button.dataset.minutes) === focus.durationMinutes);
  });
}

function selectFocusDuration(minutes) {
  if (companion.focus.status !== "idle") return;
  companion.focus.durationMinutes = minutes;
  companion.focus.remainingSeconds = minutes * 60;
  saveCompanionState();
  updateFocusUI();
}

function startOrToggleFocus() {
  const focus = companion.focus;
  if (focus.status === "running") {
    focus.remainingSeconds = getFocusRemaining();
    focus.status = "paused";
    focus.endsAt = null;
    updateBubble("专注暂停，休息不是逃跑。");
  } else {
    if (focus.status === "idle") {
      focus.remainingSeconds = focus.durationMinutes * 60;
    }
    focus.status = "running";
    focus.endsAt = Date.now() + focus.remainingSeconds * 1000;
    elements.body.dataset.emotion = "focus";
    updateBubble(`好，陪你专注 ${focus.durationMinutes} 分钟。`);
    showToast("专注开始，团子负责守住这段时间");
  }
  saveCompanionState();
  updateFocusUI();
}

function stopFocus() {
  companion.focus.status = "idle";
  companion.focus.endsAt = null;
  companion.focus.remainingSeconds = companion.focus.durationMinutes * 60;
  elements.body.dataset.emotion = "neutral";
  updateBubble("这轮先到这里，及时收手也很专业。");
  saveCompanionState();
  updateFocusUI();
}

function completeFocus() {
  ensureTodayState();
  const completedMinutes = companion.focus.durationMinutes;
  companion.focus.status = "idle";
  companion.focus.endsAt = null;
  companion.focus.remainingSeconds = completedMinutes * 60;
  companion.daily.focusMinutes += completedMinutes;
  companion.daily.focusSessions += 1;
  companion.totalFocusSessions += 1;
  saveCompanionState();
  gainXp(15, "完成一轮专注");
  elements.body.dataset.emotion = "happy";
  updateBubble(`完成 ${completedMinutes} 分钟专注！这轮很稳。`);
  setPetState("is-celebrating", 2200);
  showReaction("★");
  addMessage("assistant", `计时结束！你刚刚完成了 ${completedMinutes} 分钟专注。先活动一下肩膀，这轮成果已经记进今日报告。`);
  showToast(`专注完成 +15 默契`, 4200);
  if ("Notification" in window && Notification.permission === "granted") {
    new Notification(`${settings.petName}：专注完成`, {
      body: `完成 ${completedMinutes} 分钟，起来喝口水吧。`
    });
  }
  updateFocusUI();
}

function tickFocus() {
  if (companion.focus.status !== "running") return;
  companion.focus.remainingSeconds = getFocusRemaining();
  if (companion.focus.remainingSeconds <= 0) {
    completeFocus();
    return;
  }
  updateFocusUI();
}

function startFocusClock() {
  clearInterval(focusTimer);
  tickFocus();
  focusTimer = setInterval(tickFocus, 1000);
}

function dominantMood() {
  if (companion.daily.manualMood) return companion.daily.manualMood;
  const moods = companion.daily.moods;
  const key = Object.keys(moods).sort((a, b) => moods[b] - moods[a])[0];
  if (!moods[key]) return "neutral";
  return key;
}

function updateReport() {
  ensureTodayState();
  const daily = companion.daily;
  const mood = dominantMood();
  const moodLabels = {
    happy: "元气橘子色",
    tired: "需要充电蓝",
    stressed: "被温柔接住粉",
    neutral: "平稳奶油色"
  };
  const summaries = {
    happy: "今天捕捉到不少快乐信号，看来生活偷偷给你发了几颗糖。",
    tired: "今天的电量消耗有点大，能走到这里已经值得表扬。",
    stressed: "今天扛住了一些不容易的时刻，现在可以把肩膀放下来了。",
    neutral: "今天平稳完成了生活副本，普通的一天也有自己的重量。"
  };
  const date = new Date();
  elements.reportDate.textContent = `${date.getMonth() + 1}月${date.getDate()}日`;
  elements.reportStamp.textContent = daily.checkedOut ? "已下班" : daily.focusSessions ? "有进展" : "撑住了";
  elements.reportSummary.textContent = summaries[mood];
  elements.reportChats.textContent = daily.chatCount;
  elements.reportFocus.textContent = daily.focusMinutes;
  elements.reportInteractions.textContent = daily.pokes + daily.rests;
  elements.reportMood.textContent = moodLabels[mood];
  $$("#moodChoices button").forEach((button) => {
    button.classList.toggle("is-selected", button.dataset.mood === daily.manualMood);
  });
  elements.reportQuote.textContent = reportQuotes[date.getDate() % reportQuotes.length];
  elements.checkout.textContent = daily.checkedOut ? "今日已打卡，安心下班" : "完成今日下班仪式";
  elements.checkout.disabled = daily.checkedOut;
}

function openReport() {
  updateReport();
  elements.reportModal.hidden = false;
}

function closeReport() {
  elements.reportModal.hidden = true;
}

function checkoutToday() {
  if (companion.daily.checkedOut) return;
  companion.daily.checkedOut = true;
  saveCompanionState();
  gainXp(5, "完成下班仪式");
  updateReport();
  elements.body.dataset.emotion = "happy";
  updateBubble("下班打卡成功！工位留在公司，生活带走。");
  showReaction("★");
  showToast("今日已交卷，辛苦了");
}

function checkGentleReminder() {
  ensureTodayState();
  if (!settings.gentleReminders || companion.daily.reminderShown || !settings.workEndTime) return;
  const now = new Date();
  const [hour, minute] = settings.workEndTime.split(":").map(Number);
  if (now.getHours() * 60 + now.getMinutes() < hour * 60 + minute) return;
  companion.daily.reminderShown = true;
  saveCompanionState();
  updateBubble("到点啦，今日报告已经替你装订好了。");
  showToast("到下班时间了，看看今日生存报告吧", 5000);
  if ("Notification" in window && Notification.permission === "granted") {
    new Notification(`${settings.petName}提醒你收工`, {
      body: "今天已经够努力了，来完成下班仪式吧。"
    });
  }
}

function startReminderClock() {
  clearInterval(reminderTimer);
  checkGentleReminder();
  reminderTimer = setInterval(checkGentleReminder, 60000);
}

function setManualMood(mood) {
  if (!["happy", "neutral", "tired", "stressed"].includes(mood)) return;
  ensureTodayState();
  const isFirstCheckIn = !companion.daily.manualMood;
  companion.daily.manualMood = mood;
  saveCompanionState();
  if (isFirstCheckIn) gainXp(2, "完成心情打卡");
  updateReport();
  showToast("今日心情已收好，不做评判");
}

function applyPetSkin(skin) {
  const safeSkin = skinLabels[skin] ? skin : DEFAULT_SETTINGS.petSkin;
  draftPetSkin = safeSkin;
  elements.body.dataset.skin = safeSkin;
  elements.skinName.textContent = skinLabels[safeSkin];
  $$("#skinOptions button").forEach((button) => {
    button.classList.toggle("is-selected", button.dataset.skin === safeSkin);
  });
}

function openTools() {
  elements.toolModal.hidden = false;
}

function closeTools() {
  elements.toolModal.hidden = true;
}

function renderToolResult(label, result) {
  currentToolResult = result;
  elements.toolResult.classList.remove("is-changing");
  void elements.toolResult.offsetWidth;
  elements.toolResult.classList.add("is-changing");
  elements.toolResult.querySelector("span").textContent = label;
  elements.toolResult.querySelector("strong").textContent = result;
  ensureTodayState();
  companion.daily.toolUses += 1;
  if (companion.daily.toolUses <= 3) gainXp(1, "使用摸鱼工具箱");
  saveCompanionState();
}

function runTool(tool) {
  if (tool === "lunch") {
    renderToolResult("午饭转盘停在", pick(lunchOptions));
    return;
  }
  if (tool === "fortune") {
    renderToolResult("今日摸鱼签", pick(fortuneOptions));
    return;
  }
  if (tool === "workline") {
    renderToolResult("职场救场话", pick(worklineOptions));
    return;
  }
  if (tool === "decision") {
    const options = elements.decisionInput.value
      .split(/[，,、|]/)
      .map((item) => item.trim())
      .filter(Boolean);
    const candidates = options.length >= 2
      ? options
      : ["现在做五分钟", "先拆成最小一步", "喝口水再回来决定"];
    renderToolResult("团子替你拍板", `就选：${pick(candidates)}。本次决定允许反悔。`);
  }
}

function useToolResultInChat() {
  if (!currentToolResult) {
    showToast("先让工具箱算出一个结果");
    return;
  }
  closeTools();
  setMode("chat");
  addMessage("assistant", `工具箱结果：${currentToolResult}`);
  speak(currentToolResult);
}

function beginPetDrag(event) {
  if (currentMode !== "compact" || event.button !== 0) return;
  petDrag = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    moved: false
  };
  elements.pet.setPointerCapture?.(event.pointerId);
}

function movePetDrag(event) {
  if (!petDrag || petDrag.pointerId !== event.pointerId) return;
  const distance = Math.hypot(event.clientX - petDrag.startX, event.clientY - petDrag.startY);
  if (!petDrag.moved && distance >= 5) {
    petDrag.moved = true;
    clearTimeout(roamTimer);
    bridge.startWindowDrag();
    elements.pet.classList.add("is-being-dragged");
  }
  if (petDrag.moved) bridge.moveWindowDrag();
}

function endPetDrag(event) {
  if (!petDrag || petDrag.pointerId !== event.pointerId) return;
  const wasMoved = petDrag.moved;
  if (wasMoved) {
    bridge.endWindowDrag();
    suppressPetClick = true;
    elements.pet.classList.remove("is-being-dragged");
    updateBubble("新工位已就位，这块桌面我承包了。");
    setTimeout(() => {
      suppressPetClick = false;
    }, 0);
  }
  petDrag = null;
  scheduleDesktopRoaming();
}

async function roamPet() {
  if (
    !settings.desktopRoaming
    || currentMode !== "compact"
    || isSending
    || petDrag
    || companion.focus.status === "running"
  ) return { moved: false };
  setPetState("is-walking", 1700);
  const result = await bridge.roamWindow();
  if (result?.moved) {
    elements.body.dataset.walkDirection = result.direction;
    updateBubble(pick([
      "换个地方摸鱼，空气流通一点。",
      "巡视一下桌面，确认大家都在认真假装工作。",
      "短途出差结束，没有产生差旅费。"
    ]));
  }
  return result || { moved: false };
}

function scheduleDesktopRoaming() {
  clearTimeout(roamTimer);
  if (!settings.desktopRoaming) {
    elements.moveHint.textContent = "按住团子可以拖到桌面任意位置";
    return;
  }
  elements.moveHint.textContent = "按住团子可以拖动 · 偶尔会自己散步";
  roamTimer = setTimeout(async () => {
    await roamPet();
    scheduleDesktopRoaming();
  }, 22000 + Math.round(Math.random() * 16000));
}

function setMode(mode) {
  if (!["compact", "chat", "settings"].includes(mode)) return;
  currentMode = mode;
  elements.body.dataset.mode = mode;
  bridge.setWindowMode(mode);
  scheduleDesktopRoaming();
  if (mode === "chat") {
    requestAnimationFrame(() => {
      elements.messageList.scrollTop = elements.messageList.scrollHeight;
      elements.input.focus();
    });
  }
}

function clearPetState() {
  petClasses.forEach((className) => elements.pet.classList.remove(className));
}

function setPetState(className, duration = 0) {
  clearPetState();
  if (!className) return;
  elements.pet.classList.add(className);
  if (duration) {
    window.setTimeout(() => elements.pet.classList.remove(className), duration);
  }
}

function updateBubble(text) {
  elements.petBubble.classList.add("is-changing");
  window.setTimeout(() => {
    elements.petBubble.textContent = text;
    elements.petBubble.classList.remove("is-changing");
  }, 170);
}

function showReaction(symbol = "♥") {
  const reaction = document.createElement("span");
  reaction.className = "reaction";
  reaction.textContent = symbol;
  reaction.style.setProperty("--drift", `${Math.round(Math.random() * 70 - 35)}px`);
  reaction.style.color = [getComputedStyle(document.documentElement).getPropertyValue("--rose"), "#ff8a47", "#2f8f77"][Math.floor(Math.random() * 3)];
  elements.reactionLayer.append(reaction);
  reaction.addEventListener("animationend", () => reaction.remove(), { once: true });
}

function pokePet() {
  ensureTodayState();
  setPetState("is-poked", 680);
  updateBubble(pick(pokeLines));
  showReaction(Math.random() > 0.45 ? "♥" : "!");
  companion.daily.pokes += 1;
  if (companion.daily.pokes <= 5) gainXp(1, "今日互动");
  saveCompanionState();
}

function restPet() {
  ensureTodayState();
  setPetState("is-resting", 5200);
  updateBubble(pick(restLines));
  showReaction("Z");
  companion.daily.rests += 1;
  if (companion.daily.rests <= 3) gainXp(1, "陪团子休息");
  saveCompanionState();
}

function pick(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function addMessage(role, content) {
  const message = { role, content, time: nowLabel() };
  messages.push(message);

  const row = document.createElement("div");
  row.className = `message ${role}`;
  const wrapper = document.createElement("div");
  const bubble = document.createElement("div");
  const meta = document.createElement("div");

  bubble.className = "message-bubble";
  bubble.textContent = content;
  meta.className = "message-meta";
  meta.textContent = role === "user" ? message.time : `${settings.petName} · ${message.time}`;
  wrapper.append(bubble, meta);
  row.append(wrapper);
  elements.messageList.append(row);
  elements.messageList.scrollTop = elements.messageList.scrollHeight;
}

function localReply(text) {
  const normalized = text.toLowerCase();
  if (/累|困|烦|崩|难受|焦虑|委屈|压力|不开心/.test(normalized)) {
    return pick(comfortReplies);
  }
  if (/吃什么|午饭|晚饭|早餐|点外卖|饿/.test(normalized)) {
    return pick(foodReplies);
  }
  if (/笑话|段子|逗我|好笑/.test(normalized)) {
    return pick(jokeReplies);
  }
  if (/你好|在吗|嗨|hello|hi/.test(normalized)) {
    return pick(greetings);
  }
  if (/下班|加班|工作|老板|同事|周报|开会/.test(normalized)) {
    return "听起来今天的职场副本又加了难度。先告诉我最烦的是哪一段，我陪你把它拆小；实在拆不动，我们就先给它起个难听的外号。";
  }
  if (/睡不着|失眠/.test(normalized)) {
    return "先别和“必须马上睡着”较劲。把屏幕调暗，慢慢呼吸四轮，再想象把今天没做完的事装进明天的文件夹里；团子替你点一下保存。";
  }
  if (/谢谢|感谢/.test(normalized)) {
    return "客气什么，我收的是空气工资。你稍微轻松一点，就是本团子今日绩效。";
  }
  if (/再见|拜拜|晚安/.test(normalized)) {
    return "收到，今天的聊天先存档。去过你的生活吧，我在桌角继续假装很忙。";
  }
  return "这个问题我想认真接住，不过现在还没接上外部模型，所以只能先陪你聊聊。你可以换个说法，或者去设置里填公司 API，我就能从“会接梗”升级成“会答题的接梗选手”。";
}

function speak(text) {
  if (!settings.voiceEnabled || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  // Keep the voice original while giving it a soft, upbeat cartoon cadence.
  const spokenText = text
    .replace(/[（(][^）)]*[）)]/g, "")
    .replace(/。/g, "。 ")
    .replace(/！/g, "！ ");
  const utterance = new SpeechSynthesisUtterance(spokenText);
  utterance.lang = "zh-CN";
  utterance.rate = 1.12;
  utterance.pitch = 1.42;
  utterance.volume = 0.96;
  const voices = window.speechSynthesis.getVoices();
  utterance.voice = voices.find((voice) => /Tingting|Meijia|Sinji/i.test(voice.name))
    || voices.find((voice) => /^zh-CN$/i.test(voice.lang))
    || null;
  utterance.onstart = () => setPetState("is-talking");
  utterance.onend = () => clearPetState();
  utterance.onerror = () => clearPetState();
  window.speechSynthesis.speak(utterance);
}

async function sendMessage(rawText) {
  const text = String(rawText || "").trim();
  if (!text || isSending) return;
  ensureTodayState();
  isSending = true;
  addMessage("user", text);
  const emotion = detectEmotion(text);
  applyEmotionFeedback(emotion);
  companion.daily.chatCount += 1;
  companion.totalChats += 1;
  gainXp(3, "认真聊了一会儿");
  extractMemories(text);
  saveCompanionState();
  elements.input.value = "";
  resizeTextarea();
  elements.typing.hidden = false;
  setPetState("is-thinking");

  try {
    let reply;
    const hasApiConfig = settings.baseUrl && settings.model;
    if (isDesktop && hasApiConfig) {
      const result = await bridge.chat({
        messages: messages.map(({ role, content }) => ({ role, content })),
        memoryContext: buildMemoryContext()
      });
      reply = result.content;
    } else {
      await new Promise((resolve) => setTimeout(resolve, 550 + Math.random() * 500));
      reply = localReply(text);
    }
    addMessage("assistant", reply);
    speak(reply);
  } catch (error) {
    const fallback = `${localReply(text)}\n\n（接口刚才打了个喷嚏：${error.message}）`;
    addMessage("assistant", fallback);
    showToast(error.message);
  } finally {
    isSending = false;
    elements.typing.hidden = true;
    if (!window.speechSynthesis?.speaking) clearPetState();
  }
}

function resizeTextarea() {
  elements.input.style.height = "auto";
  elements.input.style.height = `${Math.min(elements.input.scrollHeight, 82)}px`;
}

function showToast(message, duration = 2600) {
  clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.hidden = false;
  toastTimer = setTimeout(() => {
    elements.toast.hidden = true;
  }, duration);
}

function setupVoiceRecognition() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) return;
  recognition = new Recognition();
  recognition.lang = "zh-CN";
  recognition.interimResults = true;
  recognition.continuous = false;

  recognition.onstart = () => {
    elements.mic.classList.add("is-listening");
    setPetState("is-listening");
    showToast("我在听，慢慢说");
  };
  recognition.onresult = (event) => {
    const transcript = [...event.results].map((result) => result[0].transcript).join("");
    elements.input.value = transcript;
    resizeTextarea();
    if (event.results[event.results.length - 1].isFinal) {
      sendMessage(transcript);
    }
  };
  recognition.onerror = (event) => {
    showToast(event.error === "not-allowed" ? "需要开启麦克风权限" : `语音识别失败：${event.error}`);
  };
  recognition.onend = () => {
    elements.mic.classList.remove("is-listening");
    if (!isSending) clearPetState();
  };
}

function startVoiceRecognition() {
  if (!recognition) {
    showToast("当前环境没有开放语音识别，可继续使用文字聊天");
    return;
  }
  try {
    recognition.start();
  } catch {
    recognition.stop();
  }
}

function runIdleAction() {
  if (currentMode !== "compact" || isSending) return;
  const actions = ["idle-hop", "idle-stretch", "idle-look"];
  const action = pick(actions);
  setPetState(action, action === "idle-look" ? 1900 : 1300);
  if (Math.random() > 0.35) updateBubble(pick(idleLines));
}

function scheduleIdle() {
  clearInterval(idleTimer);
  idleTimer = setInterval(runIdleAction, 9000);
  clearInterval(bubbleTimer);
  bubbleTimer = setInterval(() => {
    if (currentMode === "compact" && Math.random() > 0.45) {
      updateBubble(pick(idleLines));
    }
  }, 18000);
}

function fillSettingsForm() {
  elements.petNameInput.value = settings.petName;
  elements.voiceEnabledInput.checked = settings.voiceEnabled;
  elements.baseUrlInput.value = settings.baseUrl;
  elements.apiKeyInput.value = settings.apiKey;
  elements.modelInput.value = settings.model;
  elements.userNameInput.value = settings.userName;
  elements.workEndTimeInput.value = settings.workEndTime;
  elements.gentleRemindersInput.checked = settings.gentleReminders;
  elements.desktopRoamingInput.checked = settings.desktopRoaming;
  elements.extraPromptInput.value = settings.extraSystemPrompt;
  applyPetSkin(settings.petSkin);
  renderMemories();
}

function updateIdentity() {
  elements.petNameTitle.textContent = settings.petName || DEFAULT_SETTINGS.petName;
}

async function saveSettings(event) {
  event.preventDefault();
  const next = {
    petName: elements.petNameInput.value.trim() || DEFAULT_SETTINGS.petName,
    voiceEnabled: elements.voiceEnabledInput.checked,
    baseUrl: elements.baseUrlInput.value.trim().replace(/\/+$/, ""),
    apiKey: elements.apiKeyInput.value.trim(),
    model: elements.modelInput.value.trim(),
    userName: elements.userNameInput.value.trim(),
    workEndTime: elements.workEndTimeInput.value || DEFAULT_SETTINGS.workEndTime,
    gentleReminders: elements.gentleRemindersInput.checked,
    desktopRoaming: elements.desktopRoamingInput.checked,
    petSkin: draftPetSkin,
    extraSystemPrompt: elements.extraPromptInput.value.trim()
  };
  settings = { ...settings, ...await bridge.saveSettings(next) };
  updateIdentity();
  startReminderClock();
  scheduleDesktopRoaming();
  showToast("设置已保存，团子脑回路更新完成");
  setTimeout(() => setMode("chat"), 500);
}

async function testApi() {
  const draft = {
    ...settings,
    baseUrl: elements.baseUrlInput.value.trim().replace(/\/+$/, ""),
    apiKey: elements.apiKeyInput.value.trim(),
    model: elements.modelInput.value.trim()
  };
  await bridge.saveSettings(draft);
  elements.testApi.disabled = true;
  elements.testApi.textContent = "连接中";
  try {
    const result = await bridge.listModels();
    const models = result.models || [];
    elements.modelOptions.innerHTML = "";
    models.forEach((model) => {
      const option = document.createElement("option");
      option.value = model;
      elements.modelOptions.append(option);
    });
    showToast(models.length ? `连接成功，发现 ${models.length} 个模型` : "接口可访问，但没有返回模型列表");
  } catch (error) {
    showToast(error.message, 3800);
  } finally {
    elements.testApi.disabled = false;
    elements.testApi.textContent = "测试";
  }
}

function setTodayDetails() {
  const now = new Date();
  elements.dateChip.textContent = `${now.getMonth() + 1}.${now.getDate()}`;
  elements.dailyLine.textContent = dailyLines[now.getDate() % dailyLines.length];
}

function bindEvents() {
  elements.openChat.addEventListener("click", () => setMode("chat"));
  elements.pet.addEventListener("click", () => {
    if (!suppressPetClick) pokePet();
  });
  elements.pet.addEventListener("dblclick", () => setMode("chat"));
  elements.pet.addEventListener("pointerdown", beginPetDrag);
  elements.pet.addEventListener("pointermove", movePetDrag);
  elements.pet.addEventListener("pointerup", endPetDrag);
  elements.pet.addEventListener("pointercancel", endPetDrag);
  elements.poke.addEventListener("click", pokePet);
  elements.rest.addEventListener("click", restPet);
  elements.collapse.addEventListener("click", () => setMode("compact"));
  elements.settingsButton.addEventListener("click", () => {
    fillSettingsForm();
    setMode("settings");
  });
  elements.toolsButton.addEventListener("click", openTools);
  elements.back.addEventListener("click", () => setMode("chat"));
  elements.quit.addEventListener("click", () => bridge.quitApp());
  elements.composer.addEventListener("submit", (event) => {
    event.preventDefault();
    sendMessage(elements.input.value);
  });
  elements.input.addEventListener("input", resizeTextarea);
  elements.input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendMessage(elements.input.value);
    }
  });
  elements.mic.addEventListener("click", startVoiceRecognition);
  elements.settingsForm.addEventListener("submit", saveSettings);
  elements.testApi.addEventListener("click", testApi);
  elements.focusEntry.addEventListener("click", () => {
    elements.focusPanel.hidden = !elements.focusPanel.hidden;
    updateFocusUI();
  });
  elements.closeFocus.addEventListener("click", () => {
    elements.focusPanel.hidden = true;
  });
  elements.focusPresets.addEventListener("click", (event) => {
    const button = event.target.closest("[data-minutes]");
    if (button) selectFocusDuration(Number(button.dataset.minutes));
  });
  elements.focusAction.addEventListener("click", startOrToggleFocus);
  elements.focusStop.addEventListener("click", stopFocus);
  elements.reportButton.addEventListener("click", openReport);
  elements.closeReport.addEventListener("click", closeReport);
  elements.moodChoices.addEventListener("click", (event) => {
    const button = event.target.closest("[data-mood]");
    if (button) setManualMood(button.dataset.mood);
  });
  elements.checkout.addEventListener("click", checkoutToday);
  elements.reportModal.addEventListener("click", (event) => {
    if (event.target === elements.reportModal) closeReport();
  });
  elements.closeTools.addEventListener("click", closeTools);
  elements.toolModal.addEventListener("click", (event) => {
    if (event.target === elements.toolModal) closeTools();
  });
  elements.toolGrid.addEventListener("click", (event) => {
    const button = event.target.closest("[data-tool]");
    if (button) runTool(button.dataset.tool);
  });
  elements.useToolResult.addEventListener("click", useToolResultInChat);
  elements.skinOptions.addEventListener("click", (event) => {
    const button = event.target.closest("[data-skin]");
    if (button) applyPetSkin(button.dataset.skin);
  });
  elements.clearMemories.addEventListener("click", () => {
    companion.memories = [];
    saveCompanionState();
    renderMemories();
    showToast("记忆已清空，团子不会追问原因");
  });
  elements.memoryList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-memory-id]");
    if (!button) return;
    companion.memories = companion.memories.filter((item) => item.id !== button.dataset.memoryId);
    saveCompanionState();
    renderMemories();
  });
  elements.toggleKey.addEventListener("click", () => {
    const isPassword = elements.apiKeyInput.type === "password";
    elements.apiKeyInput.type = isPassword ? "text" : "password";
    elements.toggleKey.textContent = isPassword ? "隐藏" : "显示";
  });
  $$("#quickPrompts button").forEach((button) => {
    button.addEventListener("click", () => sendMessage(button.dataset.prompt));
  });
  window.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (!elements.reportModal.hidden) return closeReport();
    if (!elements.toolModal.hidden) return closeTools();
    if (currentMode !== "compact") setMode("compact");
  });
  elements.petStage.addEventListener("pointermove", (event) => {
    const rect = elements.petStage.getBoundingClientRect();
    const x = Math.max(-3, Math.min(3, ((event.clientX - rect.left) / rect.width - 0.5) * 8));
    const y = Math.max(-2, Math.min(2, ((event.clientY - rect.top) / rect.height - 0.42) * 6));
    document.documentElement.style.setProperty("--eye-x", `${x}px`);
    document.documentElement.style.setProperty("--eye-y", `${y}px`);
  });
  elements.petStage.addEventListener("pointerleave", () => {
    document.documentElement.style.setProperty("--eye-x", "0px");
    document.documentElement.style.setProperty("--eye-y", "0px");
  });
  bridge.onModeChanged((mode) => {
    currentMode = mode;
    elements.body.dataset.mode = mode;
    scheduleDesktopRoaming();
  });
}

async function init() {
  settings = { ...DEFAULT_SETTINGS, ...await bridge.getSettings() };
  companion = loadCompanionState();
  updateIdentity();
  fillSettingsForm();
  setTodayDetails();
  bindEvents();
  setupVoiceRecognition();
  scheduleIdle();
  scheduleDesktopRoaming();
  updateBondUI();
  updateFocusUI();
  startFocusClock();
  startReminderClock();
  const userName = preferredUserName();
  const greeting = userName
    ? `${userName}，${pick(greetings)}`
    : pick(greetings);
  addMessage("assistant", greeting);
  if (!isDesktop) {
    showToast("当前是网页预览，本地回复模式已开启", 3400);
  }
}

init().catch((error) => {
  console.error(error);
  showToast(`启动失败：${error.message}`, 5000);
});
