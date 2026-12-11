/* 悬浮待办 · 跨平台前端逻辑 (Tauri v2 + 原生 JS · 天/周/月日历规划 + MCP 实时同步) */

const TAURI = window.__TAURI__;
const appWindow = TAURI?.window?.getCurrentWindow?.();
const isWindows = /Windows/i.test(navigator.userAgent);

async function openExternal(url) {
  try {
    if (TAURI?.opener?.openUrl) await TAURI.opener.openUrl(url);
    else await TAURI.core.invoke("plugin:opener|open_url", { url });
  } catch (e) {
    window.open(url, "_blank");
  }
}

/* ---------------- 日期工具 ---------------- */

const DAYS = ["today", "tomorrow", "dayAfterTomorrow"];
const DAY_TITLE = { today: "今天", tomorrow: "明天", dayAfterTomorrow: "后天" };
const WEEKDAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const WEEKDAY_SHORT = ["一", "二", "三", "四", "五", "六", "日"];
const WEEKDAY_CHAR = { 一: 0, 二: 1, 三: 2, 四: 3, 五: 4, 六: 5, 日: 6, 天: 6 };
const STORAGE_KEY = "floating-todo/snapshot";
const DEFAULT_MCP_PORT = 21789;

const uid = () =>
  crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random());

const pad = (n) => String(n).padStart(2, "0");

function toLocalDate(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function formatIsoDate(d = new Date()) {
  const x = toLocalDate(d);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

function todayIso(now = new Date()) {
  return formatIsoDate(now);
}

function parseIsoDate(raw) {
  if (!raw || typeof raw !== "string") return null;
  const m = raw.trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const da = Number(m[3]);
  const dt = new Date(y, mo - 1, da);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== da) return null;
  return dt;
}

function addDays(d, delta) {
  const x = toLocalDate(d);
  x.setDate(x.getDate() + delta);
  return x;
}

function addMonths(d, delta) {
  return new Date(d.getFullYear(), d.getMonth() + delta, 1);
}

function dayDeltaDate(a, b) {
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86400000);
}

function sameDateStr(raw, targetDate) {
  const p = parseIsoDate(raw);
  return p ? dayDeltaDate(p, targetDate) === 0 : false;
}

function weekdayFromMonday(d) {
  return (d.getDay() + 6) % 7;
}

function weekdayZh(d) {
  return WEEKDAYS[weekdayFromMonday(d)];
}

function weekStartFor(d) {
  return addDays(d, -weekdayFromMonday(d));
}

function getWeekDates(anchorDate) {
  const start = weekStartFor(anchorDate);
  const today = toLocalDate();
  return Array.from({ length: 7 }, (_, i) => {
    const dt = addDays(start, i);
    return {
      date: dt,
      dateKey: formatIsoDate(dt),
      weekday: WEEKDAYS[i],
      shortDate: `${dt.getMonth() + 1}/${dt.getDate()}`,
      label: `${dt.getMonth() + 1}月${dt.getDate()}日`,
      isToday: dayDeltaDate(dt, today) === 0,
    };
  });
}

function getMonthGrid(year, month) {
  const first = new Date(year, month - 1, 1);
  const startOffset = weekdayFromMonday(first);
  const gridStart = addDays(first, -startOffset);
  const daysInMonth = new Date(year, month, 0).getDate();
  const totalCells = startOffset + daysInMonth > 35 ? 42 : 35;
  const today = toLocalDate();

  return Array.from({ length: totalCells }, (_, i) => {
    const dt = addDays(gridStart, i);
    return {
      date: dt,
      dateKey: formatIsoDate(dt),
      dayNum: dt.getDate(),
      inMonth: dt.getMonth() === month - 1 && dt.getFullYear() === year,
      isToday: dayDeltaDate(dt, today) === 0,
    };
  });
}

function formatShortZh(dateKey) {
  const d = parseIsoDate(dateKey);
  if (!d) return dateKey;
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

function friendlyDateLabel(dateKey) {
  const d = parseIsoDate(dateKey);
  if (!d) return dateKey;
  const delta = dayDeltaDate(toLocalDate(), d);
  if (delta === 0) return "今天";
  if (delta === 1) return "明天";
  if (delta === 2) return "后天";
  if (delta === -1) return "昨天";
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

function dateOffsetKey(offset) {
  return formatIsoDate(addDays(toLocalDate(), offset));
}

function dateLabelOffset(offset) {
  const d = addDays(toLocalDate(), offset);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

function nowHHMM() {
  const d = new Date();
  return pad(d.getHours()) + ":" + pad(d.getMinutes());
}

/* ---------------- 自然语言时间/日期解析 ---------------- */

function parseTime(s) {
  let m = s.match(/(\d{1,2}):(\d{2})/);
  if (m) {
    return { time: pad(Math.min(23, +m[1])) + ":" + pad(Math.min(59, +m[2])), match: m[0] };
  }
  m = s.match(/(上午|早上|凌晨|下午|晚上|中午)?\s*(\d{1,2})\s*点\s*(半|\d{1,2})?\s*分?/);
  if (m && (m[1] || m[3] !== undefined || /点/.test(m[0]))) {
    let h = +m[2];
    let mm = 0;
    if (m[3] === "半") mm = 30;
    else if (m[3]) mm = Math.min(59, +m[3]);
    const p = m[1];
    if ((p === "下午" || p === "晚上") && h < 12) h += 12;
    if (p === "中午" && h < 12) h = 12;
    if ((p === "凌晨" || p === "早上" || p === "上午") && h === 12) h = 0;
    return { time: pad(Math.min(23, h)) + ":" + pad(mm), match: m[0] };
  }
  return null;
}

function stripLeadingDate(text, baseToday = toLocalDate()) {
  const s = text.trimStart();

  let m = s.match(/^(大后天|今天|今日|明天|后天)\s*/);
  if (m) {
    const map = { 今天: 0, 今日: 0, 明天: 1, 后天: 2, 大后天: 3 };
    return { date: addDays(baseToday, map[m[1]]), rest: s.slice(m[0].length) };
  }

  m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})\s*/);
  if (m) {
    const dt = parseIsoDate(`${m[1]}-${m[2]}-${m[3]}`);
    if (dt) return { date: dt, rest: s.slice(m[0].length) };
  }

  m = s.match(/^(\d{1,2})月(\d{1,2})[日号]\s*/);
  if (m) {
    const y = baseToday.getFullYear();
    const mo = Number(m[1]);
    const da = Number(m[2]);
    let dt = parseIsoDate(`${y}-${mo}-${da}`);
    if (dt) {
      if (dayDeltaDate(dt, baseToday) > 180) {
        const nextY = parseIsoDate(`${y + 1}-${mo}-${da}`);
        if (nextY) dt = nextY;
      }
      return { date: dt, rest: s.slice(m[0].length) };
    }
  }

  m = s.match(/^(下星期|本星期|星期|下周|本周|周)([一二三四五六日天])\s*/);
  if (m) {
    const prefix = m[1];
    const wd = WEEKDAY_CHAR[m[2]];
    const weekShift = prefix.startsWith("下") ? 1 : 0;
    const monday = weekStartFor(baseToday);
    let target = addDays(monday, weekShift * 7 + wd);
    if ((prefix === "周" || prefix === "星期") && dayDeltaDate(baseToday, target) < 0) {
      target = addDays(target, 7);
    }
    return { date: target, rest: s.slice(m[0].length) };
  }

  return null;
}

function parseQuickInput(text, defaultDateKey) {
  const baseToday = toLocalDate();
  const trimmed = text.trim();
  const stripped = stripLeadingDate(trimmed, baseToday);
  const dateKey = stripped ? formatIsoDate(stripped.date) : defaultDateKey;
  let title = stripped ? stripped.rest : trimmed;

  let time = null;
  const t = parseTime(title);
  if (t) {
    time = t.time;
    title = title.replace(t.match, " ").replace(/\s+/g, " ").trim();
  }
  return { dateKey, time, title: title.trim() };
}

/* ---------------- 数据模型与持久化 ---------------- */

function defaultState() {
  const today = todayIso();
  return {
    viewMode: "day",
    selectedDate: today,
    selectedDay: "today",
    itemsByDate: {},
    itemsByDay: { today: [], tomorrow: [], dayAfterTomorrow: [] },
    recurringItems: [],
    settings: {
      alwaysOnTop: true,
      showOnDesktop: false,
      opacity: 0.78,
      appearance: "system",
      customBg: null,
      memoEnabled: false,
      clickThrough: false,
      mcpEnabled: true,
      mcpPort: DEFAULT_MCP_PORT,
    },
    memo: { text: "", expanded: false },
    lastActiveDate: today,
  };
}

function normalizeAndSyncState(st) {
  const baseToday = toLocalDate();
  if (!st.itemsByDate || typeof st.itemsByDate !== "object") st.itemsByDate = {};

  const hasDateBuckets = Object.values(st.itemsByDate).some(
    (arr) => Array.isArray(arr) && arr.length > 0
  );
  const legacyHasItems =
    st.itemsByDay &&
    DAYS.some((d) => Array.isArray(st.itemsByDay[d]) && st.itemsByDay[d].length > 0);

  if (!hasDateBuckets && legacyHasItems) {
    const anchor = parseIsoDate(st.lastActiveDate) || baseToday;
    const offsets = { today: 0, tomorrow: 1, dayAfterTomorrow: 2 };
    for (const d of DAYS) {
      const list = Array.isArray(st.itemsByDay[d]) ? st.itemsByDay[d] : [];
      if (list.length > 0) {
        const key = formatIsoDate(addDays(anchor, offsets[d]));
        st.itemsByDate[key] = [...(st.itemsByDate[key] || []), ...list];
      }
    }
  }

  const normalized = {};
  for (const [rawKey, list] of Object.entries(st.itemsByDate)) {
    if (!Array.isArray(list) || list.length === 0) continue;
    const dt = parseIsoDate(rawKey);
    const key = dt ? formatIsoDate(dt) : rawKey;
    normalized[key] = [...(normalized[key] || []), ...list];
  }
  const ordered = {};
  for (const k of Object.keys(normalized).sort()) ordered[k] = normalized[k];
  st.itemsByDate = ordered;

  if (!["day", "week", "month"].includes(st.viewMode)) st.viewMode = "day";
  const selDt = parseIsoDate(st.selectedDate) || baseToday;
  st.selectedDate = formatIsoDate(selDt);
  const delta = dayDeltaDate(baseToday, selDt);
  if (delta === 0) st.selectedDay = "today";
  else if (delta === 1) st.selectedDay = "tomorrow";
  else if (delta === 2) st.selectedDay = "dayAfterTomorrow";

  const lastDt = parseIsoDate(st.lastActiveDate) || baseToday;
  st.lastActiveDate = formatIsoDate(lastDt);

  const d0 = formatIsoDate(baseToday);
  const d1 = formatIsoDate(addDays(baseToday, 1));
  const d2 = formatIsoDate(addDays(baseToday, 2));
  st.itemsByDay = {
    today: [...(st.itemsByDate[d0] || [])],
    tomorrow: [...(st.itemsByDate[d1] || [])],
    dayAfterTomorrow: [...(st.itemsByDate[d2] || [])],
  };

  if (isWindows && st.settings.showOnDesktop) st.settings.alwaysOnTop = false;
  return st;
}

function mergeState(s) {
  const base = defaultState();
  if (!s) return base;
  const merged = {
    ...base,
    ...s,
    itemsByDate: s.itemsByDate && typeof s.itemsByDate === "object" ? { ...s.itemsByDate } : {},
    itemsByDay: { ...base.itemsByDay, ...(s.itemsByDay || {}) },
    settings: { ...base.settings, ...(s.settings || {}) },
    memo: { ...base.memo, ...(s.memo || {}) },
    recurringItems: Array.isArray(s.recurringItems) ? s.recurringItems : [],
    lastActiveDate: s.lastActiveDate || todayIso(),
  };
  return normalizeAndSyncState(merged);
}

function load() {
  let s;
  try {
    s = JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch (e) {
    s = null;
  }
  return mergeState(s);
}

let state = load();
let backendSaveQueue = Promise.resolve();
let skipBackendSave = false;

function save() {
  normalizeAndSyncState(state);
  const json = JSON.stringify(state);
  localStorage.setItem(STORAGE_KEY, json);
  if (!skipBackendSave && TAURI?.core?.invoke) {
    backendSaveQueue = backendSaveQueue
      .then(() => TAURI.core.invoke("save_state", { json }))
      .catch((err) => console.error("Failed to sync state to backend", err));
  }
}

async function hydrateFromBackend() {
  if (!TAURI?.core?.invoke) return;
  try {
    const raw = await TAURI.core.invoke("load_state");
    if (raw) {
      const parsed = JSON.parse(raw);
      state = mergeState(parsed);
      skipBackendSave = true;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      skipBackendSave = false;
      applyWindowChrome();
      render();
    } else {
      save();
    }
  } catch (err) {
    console.error("Failed to hydrate state from backend", err);
  }
}

/* ---------------- 跨天滚动 ---------------- */

const stableSort = (arr) => [
  ...arr.filter((i) => !i.completed),
  ...arr.filter((i) => i.completed),
];

function rollOverIfNeeded() {
  const baseToday = toLocalDate();
  const todayKey = formatIsoDate(baseToday);
  const lastDate = parseIsoDate(state.lastActiveDate) || baseToday;
  const delta = dayDeltaDate(lastDate, baseToday);
  if (delta <= 0) return;

  const yesterday = addDays(baseToday, -1);
  const overdue = [];

  for (const key of Object.keys(state.itemsByDate)) {
    const dt = parseIsoDate(key);
    if (!dt || dayDeltaDate(dt, baseToday) <= 0) continue;
    const list = state.itemsByDate[key] || [];
    const completedKeep = [];
    for (const it of list) {
      if (it.completed) completedKeep.push(it);
      else overdue.push({ ...it, notified: false });
    }
    if (completedKeep.length > 0) state.itemsByDate[key] = completedKeep;
    else delete state.itemsByDate[key];
  }

  const todayList = (state.itemsByDate[todayKey] || []).map((it) => ({
    ...it,
    notified: false,
  }));
  const merged = stableSort([...todayList, ...overdue]);
  if (merged.length > 0) state.itemsByDate[todayKey] = merged;

  state.recurringItems = state.recurringItems.map((it) => {
    const reset = { ...it, completed: false, notified: false };
    const keepStreak = sameDateStr(it.lastDone, yesterday) || sameDateStr(it.lastDone, baseToday);
    if (!keepStreak) reset.streak = 0;
    return reset;
  });

  if (sameDateStr(state.selectedDate, lastDate)) {
    state.selectedDate = todayKey;
    state.selectedDay = "today";
  }
  state.lastActiveDate = todayKey;
  save();
}

/* ---------------- 业务操作（按具体日期 YYYY-MM-DD） ---------------- */

function itemsForDate(dateKey = state.selectedDate) {
  return state.itemsByDate[dateKey] || [];
}

function incompleteCountForDate(dateKey = state.selectedDate) {
  return itemsForDate(dateKey).filter((i) => !i.completed).length;
}

function completedCountForDate(dateKey = state.selectedDate) {
  return itemsForDate(dateKey).filter((i) => i.completed).length;
}

function addItem(title, dateKey = state.selectedDate, time = null) {
  const t = title.trim();
  if (!t) return null;
  const it = {
    id: uid(),
    title: t,
    detail: "",
    time,
    completed: false,
    notified: false,
    createdAt: Date.now(),
  };
  const arr = state.itemsByDate[dateKey] || [];
  arr.unshift(it);
  state.itemsByDate[dateKey] = stableSort(arr);
  save();
  return it;
}

function toggleItem(id, dateKey) {
  const arr = state.itemsByDate[dateKey];
  if (!arr) return;
  const it = arr.find((i) => i.id === id);
  if (!it) return;
  it.completed = !it.completed;
  if (it.completed) it.notified = true;
  state.itemsByDate[dateKey] = stableSort(arr);
  save();
}

function deleteItem(id, dateKey) {
  const arr = state.itemsByDate[dateKey];
  if (!arr) return;
  state.itemsByDate[dateKey] = arr.filter((i) => i.id !== id);
  if (state.itemsByDate[dateKey].length === 0) delete state.itemsByDate[dateKey];
  save();
}

function updateItem(id, dateKey, title, detail, time, targetDateKey) {
  const arr = state.itemsByDate[dateKey];
  if (!arr) return;
  const idx = arr.findIndex((i) => i.id === id);
  if (idx < 0) return;
  const it = arr[idx];
  if (title !== undefined && title.trim()) it.title = title.trim();
  if (detail !== undefined) it.detail = detail.trim();
  if (time !== undefined) {
    const cleanTime = time ? time.trim() : null;
    if (it.time !== cleanTime) {
      it.time = cleanTime || null;
      it.notified = false;
    }
  }
  if (targetDateKey && targetDateKey !== dateKey && parseIsoDate(targetDateKey)) {
    arr.splice(idx, 1);
    if (arr.length === 0) delete state.itemsByDate[dateKey];
    it.notified = false;
    const dst = state.itemsByDate[targetDateKey] || [];
    dst.unshift(it);
    state.itemsByDate[targetDateKey] = stableSort(dst);
  }
  save();
}

function moveItem(id, fromDateKey, toDateKey) {
  if (!toDateKey || fromDateKey === toDateKey) return;
  const arr = state.itemsByDate[fromDateKey];
  if (!arr) return;
  const idx = arr.findIndex((i) => i.id === id);
  if (idx < 0) return;
  const [it] = arr.splice(idx, 1);
  if (arr.length === 0) delete state.itemsByDate[fromDateKey];
  it.notified = false;
  const dst = state.itemsByDate[toDateKey] || [];
  dst.unshift(it);
  state.itemsByDate[toDateKey] = stableSort(dst);
  save();
}

function clearCompleted(dateKey) {
  const arr = state.itemsByDate[dateKey];
  if (!arr) return;
  state.itemsByDate[dateKey] = arr.filter((i) => !i.completed);
  if (state.itemsByDate[dateKey].length === 0) delete state.itemsByDate[dateKey];
  save();
}

/* 常驻「每天」待办 */
function addRecurring(title, time = null) {
  const t = title.trim();
  if (!t) return;
  state.recurringItems.unshift({
    id: uid(),
    title: t,
    detail: "",
    time,
    completed: false,
    notified: false,
    streak: 0,
    lastDone: null,
    createdAt: Date.now(),
  });
  save();
}

function toggleRecurring(id) {
  const it = state.recurringItems.find((i) => i.id === id);
  if (!it) return;
  const baseToday = toLocalDate();
  const today = formatIsoDate(baseToday);
  const yesterday = addDays(baseToday, -1);
  const yesterdayKey = formatIsoDate(yesterday);

  if (!it.completed) {
    it.completed = true;
    it.notified = true;
    if (sameDateStr(it.lastDone, baseToday)) {
      // 今天已计入连胜
    } else if (sameDateStr(it.lastDone, yesterday)) {
      it.streak = (it.streak || 0) + 1;
    } else {
      it.streak = 1;
    }
    it.lastDone = today;
  } else {
    it.completed = false;
    if (sameDateStr(it.lastDone, baseToday)) {
      it.streak = Math.max(0, (it.streak || 0) - 1);
      it.lastDone = it.streak > 0 ? yesterdayKey : null;
    }
  }
  state.recurringItems = stableSort(state.recurringItems);
  save();
}

function deleteRecurring(id) {
  state.recurringItems = state.recurringItems.filter((i) => i.id !== id);
  save();
}

function updateRecurringTitle(id, title) {
  const it = state.recurringItems.find((i) => i.id === id);
  if (it && title.trim()) it.title = title.trim();
  save();
}

function pinAsRecurring(id, fromDateKey) {
  const arr = state.itemsByDate[fromDateKey];
  if (!arr) return;
  const idx = arr.findIndex((i) => i.id === id);
  if (idx < 0) return;
  const [it] = arr.splice(idx, 1);
  if (arr.length === 0) delete state.itemsByDate[fromDateKey];
  state.recurringItems.unshift({
    ...it,
    completed: false,
    notified: false,
    streak: 0,
    lastDone: null,
  });
  save();
}

function unpinRecurring(id) {
  const idx = state.recurringItems.findIndex((i) => i.id === id);
  if (idx < 0) return;
  const [it] = state.recurringItems.splice(idx, 1);
  const todayKey = todayIso();
  const arr = state.itemsByDate[todayKey] || [];
  arr.unshift({
    id: it.id,
    title: it.title,
    detail: it.detail || "",
    time: it.time || null,
    completed: !!it.completed,
    notified: !!it.notified,
    createdAt: it.createdAt || Date.now(),
  });
  state.itemsByDate[todayKey] = stableSort(arr);
  save();
}

/* ---------------- 工具与图标 ---------------- */

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}
function linkify(s) {
  const escaped = esc(s);
  return escaped.replace(/(https?:\/\/[^\s<]+)/g, '<a data-link="$1">$1</a>');
}

const ICONS = {
  gear: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>',
  dots: '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  arrowUp: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="8 12 12 8 16 12"/><line x1="12" y1="8" x2="12" y2="16"/></svg>',
  x: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
  repeat: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
  note: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
  pencil: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  expand: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>',
  chevLeft: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="15 18 9 12 15 6"/></svg>',
  chevRight: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="9 18 15 12 9 6"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
  pinOff: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><line x1="2" y1="2" x2="22" y2="22"/><path d="M12 17v5"/><path d="M9 9v1.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h11"/><path d="M15 9.34V6h1a2 2 0 0 0 0-4H7.89"/></svg>',
  arrowRight: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>',
  clock: '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:-1px;margin-right:2px"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>',
  copy: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  download: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
  upload: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
};

/* ---------------- 渲染 ---------------- */

const app = document.getElementById("app");
let compact = false;
let appliedWindowMode = null;
let pendingWindowMode = null;
let windowModeTask = Promise.resolve();

function applyWindowMode() {
  if (!appWindow) return;

  const requestedMode =
    isWindows && state.settings.showOnDesktop
      ? "desktop"
      : state.settings.alwaysOnTop
        ? "topmost"
        : "normal";
  if (appliedWindowMode === requestedMode || pendingWindowMode === requestedMode) return;

  pendingWindowMode = requestedMode;
  windowModeTask = windowModeTask
    .then(async () => {
      if (pendingWindowMode !== requestedMode) return;

      if (requestedMode === "desktop") {
        await appWindow.setAlwaysOnTop(false);
        await TAURI.core.invoke("set_desktop_mode", { enabled: true });
      } else {
        if (isWindows) await TAURI.core.invoke("set_desktop_mode", { enabled: false });
        await appWindow.setAlwaysOnTop(requestedMode === "topmost");
      }

      appliedWindowMode = requestedMode;
      if (pendingWindowMode === requestedMode) pendingWindowMode = null;
    })
    .catch((error) => {
      console.error("Failed to update window mode", error);
      if (pendingWindowMode === requestedMode) pendingWindowMode = null;
      appliedWindowMode = null;
      if (requestedMode === "desktop" && state.settings.showOnDesktop) {
        state.settings.showOnDesktop = false;
        save();
        render();
      }
    });
}

function applyWindowChrome() {
  const root = document.documentElement;
  root.dataset.theme = state.settings.appearance;
  root.style.setProperty("--opacity", state.settings.opacity);
  if (state.settings.customBg) {
    root.style.setProperty("--panel-top", state.settings.customBg);
    root.style.setProperty("--panel-bottom", state.settings.customBg);
  } else {
    root.style.removeProperty("--panel-top");
    root.style.removeProperty("--panel-bottom");
  }
  if (appWindow) {
    appWindow.setIgnoreCursorEvents(!!state.settings.clickThrough).catch(() => {});
  }
  applyWindowMode();
}

function rowHtml(it, dateKey, kind, dense = false) {
  const badge = kind === "recurring" && compact ? `<span class="badge">${ICONS.repeat}</span>` : "";
  const detail = !compact && !dense && it.detail ? `<div class="detail">${linkify(it.detail)}</div>` : "";
  let actions = "";
  if (!compact) {
    if (kind === "recurring") {
      actions = `<div class="actions">
        <button class="icon-btn sm" data-act="unpin" data-id="${it.id}" title="取消每天">${ICONS.pinOff}</button>
        <button class="icon-btn sm" data-act="rdel" data-id="${it.id}" title="删除">${ICONS.trash}</button>
      </div>`;
    } else {
      actions = `<div class="actions">
        <button class="icon-btn sm" data-act="menu" data-id="${it.id}" data-date="${dateKey}" title="更多">${ICONS.dots}</button>
        <button class="icon-btn sm" data-act="del" data-id="${it.id}" data-date="${dateKey}" title="删除">${ICONS.trash}</button>
      </div>`;
    }
  }
  const editAct = kind === "recurring" ? "redit" : "edit";
  const timeChip = it.time ? `<span class="time-chip">${ICONS.clock}${it.time}</span>` : "";
  const streakChip =
    kind === "recurring" && it.streak > 0
      ? `<span class="streak-chip" title="已连续 ${it.streak} 天">🔥${it.streak}</span>`
      : "";
  return `<div class="row ${dense ? "dense" : ""} ${it.completed ? "done" : ""}" data-row="${it.id}" data-date="${dateKey}" data-kind="${kind}">
    <div class="check ${it.completed ? "on" : ""}" data-act="${kind === "recurring" ? "rtoggle" : "toggle"}" data-id="${it.id}" data-date="${dateKey}">${it.completed ? ICONS.check : ""}</div>
    <div class="body" data-act="${editAct}" data-id="${it.id}" data-date="${dateKey}">
      <div class="title">${esc(it.title)}${timeChip}${streakChip}</div>
      ${detail}
    </div>
    ${badge}${actions}
  </div>`;
}

function renderDayView(todayKey, selectedDate) {
  let html = "";
  const d0 = todayKey;
  const d1 = dateOffsetKey(1);
  const d2 = dateOffsetKey(2);
  const isQuickThree = selectedDate === d0 || selectedDate === d1 || selectedDate === d2;

  if (!compact) {
    html += `<div class="day-bar">
      <button class="icon-btn sm nav-arrow" data-act="shift-day" data-delta="-1" title="前一天">${ICONS.chevLeft}</button>
      <div class="day-picker">`;
    [
      { key: d0, title: "今天", label: dateLabelOffset(0) },
      { key: d1, title: "明天", label: dateLabelOffset(1) },
      { key: d2, title: "后天", label: dateLabelOffset(2) },
    ].forEach((seg) => {
      html += `<div class="day-seg ${selectedDate === seg.key ? "sel" : ""}" data-act="pick-date" data-date="${seg.key}">
        <span class="t">${seg.title}</span><span class="d">${seg.label}</span>
      </div>`;
    });
    html += `</div>
      <button class="icon-btn sm nav-arrow" data-act="shift-day" data-delta="1" title="后一天">${ICONS.chevRight}</button>
    </div>`;

    if (!isQuickThree) {
      const selDt = parseIsoDate(selectedDate);
      const label = selDt
        ? `${selDt.getFullYear()}年${selDt.getMonth() + 1}月${selDt.getDate()}日 ${weekdayZh(selDt)}`
        : selectedDate;
      html += `<div class="custom-date-banner">
        <span>${ICONS.calendar} ${label}</span>
        <button class="link-btn" data-act="go-today">回到今天</button>
      </div>`;
    }
  }

  const activeDate = compact ? todayKey : selectedDate;
  const showRecurring = activeDate === todayKey && state.recurringItems.length > 0;

  if (showRecurring) {
    html += `<div class="recurring"><div class="head">
      <span class="ic">${ICONS.repeat}</span><span>每天</span><div class="spacer"></div>`;
    if (!compact)
      html += `<button class="icon-btn sm" data-act="raddtoggle" title="添加每天常驻待办">${ICONS.plus}</button>`;
    html += `</div>`;
    state.recurringItems.forEach((it) => (html += rowHtml(it, todayKey, "recurring")));
    if (!compact && recurringComposerOpen) {
      html += `<div class="composer sm"><span class="ic">${ICONS.repeat}</span>
        <input id="recur-input" placeholder="添加每天常驻待办" value="${esc(recurDraft)}"/>
        <button class="send" data-act="raddsubmit">${ICONS.arrowUp}</button></div>`;
    }
    html += `</div>`;
  }

  const list = itemsForDate(activeDate);
  if (list.length === 0) {
    const label = friendlyDateLabel(activeDate);
    const a = showRecurring ? `${label}没有临时待办` : `${label}还没有待办`;
    const b = showRecurring ? "上方是每天常驻的事" : "写下一件真正要推进的事";
    html += `<div class="empty"><div class="ic">${ICONS.note}</div><div class="a">${a}</div><div class="b">${b}</div></div>`;
  } else {
    html += `<div class="list">`;
    list.forEach((it) => (html += rowHtml(it, activeDate, "normal")));
    html += `</div>`;
  }

  if (!compact && completedCountForDate(activeDate) > 0) {
    html += `<div class="clear-bar"><button data-act="clear" data-date="${activeDate}">${ICONS.trash}<span>清除已完成（${completedCountForDate(activeDate)}）</span></button></div>`;
  }

  return html;
}

function renderWeekView(todayKey, selectedDate) {
  const selDt = parseIsoDate(selectedDate) || toLocalDate();
  const weekDays = getWeekDates(selDt);
  const currentWeekStart = formatIsoDate(weekStartFor(toLocalDate()));
  const shownWeekStart = weekDays[0].dateKey;
  const isCurrentWeek = shownWeekStart === currentWeekStart;

  const rangeTitle = `${weekDays[0].label} - ${weekDays[6].label}`;
  let html = `<div class="cal-nav">
    <button class="icon-btn sm" data-act="shift-week" data-delta="-1" title="上一周">${ICONS.chevLeft}</button>
    <div class="cal-nav-title">
      <span>${rangeTitle}</span>
      ${isCurrentWeek ? `<span class="nav-pill">本周</span>` : `<button class="nav-back" data-act="go-today">回本周</button>`}
    </div>
    <button class="icon-btn sm" data-act="shift-week" data-delta="1" title="下一周">${ICONS.chevRight}</button>
  </div>`;

  html += `<div class="week-list">`;
  for (const d of weekDays) {
    const list = itemsForDate(d.dateKey);
    const openCnt = list.filter((i) => !i.completed).length;
    const isSel = d.dateKey === selectedDate;
    html += `<div class="week-day ${isSel ? "sel" : ""} ${d.isToday ? "today" : ""} ${list.length === 0 ? "empty-day" : ""}">
      <div class="week-day-head" data-act="pick-date" data-date="${d.dateKey}">
        <span class="wd">${d.weekday}</span>
        <span class="dt">${d.shortDate}</span>
        ${d.isToday ? `<span class="today-tag">今</span>` : ""}
        <div class="spacer"></div>
        ${list.length > 0 ? `<span class="day-badge ${openCnt === 0 ? "all-done" : ""}">${openCnt}/${list.length}</span>` : `<span class="day-empty-hint">无安排</span>`}
        <button class="icon-btn xs" data-act="quick-add-date" data-date="${d.dateKey}" title="添加到${d.weekday}">${ICONS.plus}</button>
      </div>`;
    if (list.length > 0) {
      html += `<div class="week-day-items">`;
      list.forEach((it) => (html += rowHtml(it, d.dateKey, "normal", true)));
      html += `</div>`;
    }
    html += `</div>`;
  }
  html += `</div>`;
  return html;
}

function renderMonthView(todayKey, selectedDate) {
  const selDt = parseIsoDate(selectedDate) || toLocalDate();
  const year = selDt.getFullYear();
  const month = selDt.getMonth() + 1;
  const now = toLocalDate();
  const isCurrentMonth = year === now.getFullYear() && month === now.getMonth() + 1;

  let html = `<div class="cal-nav">
    <button class="icon-btn sm" data-act="shift-month" data-delta="-1" title="上个月">${ICONS.chevLeft}</button>
    <div class="cal-nav-title">
      <span>${year}年 ${month}月</span>
      ${isCurrentMonth ? `<span class="nav-pill">本月</span>` : `<button class="nav-back" data-act="go-today">回本月</button>`}
    </div>
    <button class="icon-btn sm" data-act="shift-month" data-delta="1" title="下个月">${ICONS.chevRight}</button>
  </div>`;

  // 7列紧凑月历格子
  html += `<div class="month-grid">`;
  WEEKDAY_SHORT.forEach((w) => (html += `<div class="mg-wd">${w}</div>`));
  const cells = getMonthGrid(year, month);
  for (const c of cells) {
    const list = itemsForDate(c.dateKey);
    const openCnt = list.filter((i) => !i.completed).length;
    const isSel = c.dateKey === selectedDate;
    let dots = "";
    if (list.length > 0) {
      dots =
        openCnt > 0
          ? `<span class="mg-dot open" title="${openCnt}项未完成"></span>`
          : `<span class="mg-dot done" title="已全部完成"></span>`;
    }
    html += `<button class="mg-cell ${c.inMonth ? "" : "other"} ${c.isToday ? "today" : ""} ${isSel ? "sel" : ""}" data-act="pick-date" data-date="${c.dateKey}">
      <span class="num">${c.dayNum}</span>
      ${dots}
    </button>`;
  }
  html += `</div>`;

  // 选中日期的日程详情区
  const selList = itemsForDate(selectedDate);
  const selOpen = selList.filter((i) => !i.completed).length;
  html += `<div class="month-agenda">
    <div class="month-agenda-head">
      <span class="ma-title">${formatShortZh(selectedDate)} ${weekdayZh(selDt)}</span>
      <span class="ma-count">${selList.length === 0 ? "暂无安排" : `${selOpen} 项未完成 / 共 ${selList.length} 项`}</span>
      <div class="spacer"></div>
      <button class="link-btn" data-act="open-in-day" data-date="${selectedDate}">天视图</button>
    </div>`;
  if (selList.length === 0) {
    html += `<div class="month-agenda-empty">在下方输入框直接添加 ${formatShortZh(selectedDate)} 的待办</div>`;
  } else {
    html += `<div class="list dense-list">`;
    selList.forEach((it) => (html += rowHtml(it, selectedDate, "normal", true)));
    html += `</div>`;
  }
  html += `</div>`;

  return html;
}

function computeHeaderStats(todayKey, selectedDate) {
  const mode = compact ? "day" : state.viewMode;
  if (mode === "week") {
    const selDt = parseIsoDate(selectedDate) || toLocalDate();
    const days = getWeekDates(selDt);
    let open = 0;
    for (const d of days) open += incompleteCountForDate(d.dateKey);
    return {
      count: open,
      sub: open === 0 ? "这一周已经清空" : `本周还有 ${open} 件事`,
    };
  }
  if (mode === "month") {
    const selDt = parseIsoDate(selectedDate) || toLocalDate();
    const prefix = `${selDt.getFullYear()}-${pad(selDt.getMonth() + 1)}-`;
    let open = 0;
    for (const [k, list] of Object.entries(state.itemsByDate)) {
      if (k.startsWith(prefix)) open += list.filter((i) => !i.completed).length;
    }
    return {
      count: open,
      sub: open === 0 ? `${selDt.getMonth() + 1}月已经清空` : `${selDt.getMonth() + 1}月还有 ${open} 件事`,
    };
  }
  const active = compact ? todayKey : selectedDate;
  const open = incompleteCountForDate(active);
  const label = friendlyDateLabel(active);
  return {
    count: open,
    sub: open === 0 ? `${label}已经清空` : `${label}还有 ${open} 件事`,
  };
}

function render() {
  rollOverIfNeeded();
  applyWindowChrome();

  const todayKey = todayIso();
  const selectedDate = state.selectedDate || todayKey;
  const viewMode = compact ? "day" : state.viewMode || "day";
  const { count: cnt, sub } = computeHeaderStats(todayKey, selectedDate);

  let html = "";

  if (!compact) {
    html += `<div class="header">
      <div class="titles"><h1>悬浮待办</h1><p>${sub}</p></div>
      <div class="spacer"></div>
      <div class="count-pill ${cnt === 0 ? "zero" : ""}">${cnt}</div>
      <button class="icon-btn" data-act="settings" title="设置">${ICONS.gear}</button>
    </div>`;

    html += `<div class="view-switcher">
      <button class="${viewMode === "day" ? "on" : ""}" data-act="view" data-view="day">天</button>
      <button class="${viewMode === "week" ? "on" : ""}" data-act="view" data-view="week">周</button>
      <button class="${viewMode === "month" ? "on" : ""}" data-act="view" data-view="month">月</button>
    </div>`;
  }

  if (viewMode === "week") {
    html += renderWeekView(todayKey, selectedDate);
  } else if (viewMode === "month") {
    html += renderMonthView(todayKey, selectedDate);
  } else {
    html += renderDayView(todayKey, selectedDate);
  }

  if (!compact) {
    const editing = composerEditId;
    const targetLabel = friendlyDateLabel(selectedDate);
    html += `<div class="composer">
      <span class="ic">${editing ? ICONS.pencil : ICONS.plus}</span>
      <input id="main-input" placeholder="${editing ? "编辑待办标题" : "添加" + targetLabel + "待办（支持 明天/下周三/12月25日）"}" value="${esc(draft)}"/>
      ${editing ? `<button class="icon-btn sm" data-act="canceledit">${ICONS.x}</button>` : ""}
      <button class="send ${draft.trim() ? "" : "off"}" data-act="submit">${ICONS.arrowUp}</button>
    </div>`;

    if (state.settings.memoEnabled) {
      html += `<div class="memo"><div class="head" data-act="memotoggle">
        <span class="ic">${ICONS.note}</span><span>全局备忘录</span><div class="spacer"></div>
        <span style="transform:rotate(${state.memo.expanded ? 180 : 0}deg);transition:.2s">${ICONS.chevron}</span></div>`;
      if (state.memo.expanded) {
        html += `<textarea id="memo-input" placeholder="记录临时想法、链接、会议号">${esc(state.memo.text)}</textarea>`;
      }
      html += `</div>`;
    }
  }

  if (compact) {
    html += `<button class="icon-btn expand-btn" data-act="expand" title="放大">${ICONS.expand}</button>`;
  }

  app.innerHTML = html;

  const header = app.querySelector(".header");
  if (header) header.addEventListener("mousedown", onDragStart);

  if (focusMain) {
    const mi = document.getElementById("main-input");
    if (mi) {
      mi.focus();
      mi.setSelectionRange(mi.value.length, mi.value.length);
    }
    focusMain = false;
  }
  if (focusRecur) {
    const ri = document.getElementById("recur-input");
    if (ri) ri.focus();
    focusRecur = false;
  }
}

/* ---------------- 交互状态 ---------------- */

let draft = "";
let composerEditId = null;
let composerEditDate = null;
let recurDraft = "";
let recurringComposerOpen = false;
let recurEditId = null;
let focusMain = false;
let focusRecur = false;

function onDragStart(e) {
  if (e.target.closest("button")) return;
  appWindow?.startDragging().catch(() => {});
}

app.addEventListener("click", (e) => {
  const link = e.target.closest("a[data-link]");
  if (link) {
    e.preventDefault();
    openExternal(link.dataset.link);
    return;
  }

  const el = e.target.closest("[data-act]");
  if (!el) return;
  const act = el.dataset.act;
  const id = el.dataset.id;
  const dateKey = el.dataset.date;

  switch (act) {
    case "view": {
      const v = el.dataset.view;
      if (["day", "week", "month"].includes(v)) {
        state.viewMode = v;
        save();
        render();
      }
      break;
    }
    case "pick-date": {
      if (dateKey && parseIsoDate(dateKey)) {
        state.selectedDate = dateKey;
        save();
        render();
      }
      break;
    }
    case "open-in-day": {
      if (dateKey && parseIsoDate(dateKey)) state.selectedDate = dateKey;
      state.viewMode = "day";
      save();
      render();
      break;
    }
    case "quick-add-date": {
      if (dateKey && parseIsoDate(dateKey)) {
        state.selectedDate = dateKey;
        focusMain = true;
        save();
        render();
      }
      break;
    }
    case "go-today": {
      state.selectedDate = todayIso();
      save();
      render();
      break;
    }
    case "shift-day": {
      const delta = Number(el.dataset.delta || 0);
      const cur = parseIsoDate(state.selectedDate) || toLocalDate();
      state.selectedDate = formatIsoDate(addDays(cur, delta));
      save();
      render();
      break;
    }
    case "shift-week": {
      const delta = Number(el.dataset.delta || 0);
      const cur = parseIsoDate(state.selectedDate) || toLocalDate();
      state.selectedDate = formatIsoDate(addDays(cur, delta * 7));
      save();
      render();
      break;
    }
    case "shift-month": {
      const delta = Number(el.dataset.delta || 0);
      const cur = parseIsoDate(state.selectedDate) || toLocalDate();
      const next = addMonths(cur, delta);
      state.selectedDate = formatIsoDate(next);
      save();
      render();
      break;
    }
    case "toggle": {
      const wasOpen = !itemsForDate(dateKey).find((i) => i.id === id)?.completed;
      toggleItem(id, dateKey);
      if (wasOpen) celebrate(el);
      render();
      break;
    }
    case "rtoggle": {
      const wasOpen = !state.recurringItems.find((i) => i.id === id)?.completed;
      toggleRecurring(id);
      if (wasOpen) celebrate(el);
      render();
      break;
    }
    case "del":
      deleteItem(id, dateKey);
      render();
      break;
    case "rdel":
      deleteRecurring(id);
      render();
      break;
    case "unpin":
      unpinRecurring(id);
      render();
      break;
    case "clear":
      clearCompleted(dateKey);
      render();
      break;
    case "edit":
      startEdit(id, dateKey);
      break;
    case "redit":
      startRecurEdit(id);
      break;
    case "submit":
      commitMain();
      break;
    case "canceledit":
      cancelEdit();
      break;
    case "raddtoggle":
      recurringComposerOpen = !recurringComposerOpen;
      focusRecur = recurringComposerOpen;
      render();
      break;
    case "raddsubmit":
      commitRecur();
      break;
    case "expand":
      expandWindow();
      break;
    case "settings":
      openSettings();
      break;
    case "memotoggle":
      state.memo.expanded = !state.memo.expanded;
      save();
      render();
      break;
    case "menu":
      openRowMenu(id, dateKey, el, "normal");
      break;
  }
});

/* 右键任务弹出上下文菜单 */
app.addEventListener("contextmenu", (e) => {
  if (e.target.closest("input, textarea")) return;
  const row = e.target.closest(".row[data-row]");
  if (!row) return;
  e.preventDefault();
  const id = row.dataset.row;
  const dateKey = row.dataset.date;
  const kind = row.dataset.kind || "normal";
  openRowMenu(id, dateKey, { x: e.clientX, y: e.clientY }, kind);
});

app.addEventListener("input", (e) => {
  if (e.target.id === "main-input") {
    draft = e.target.value;
    const send = app.querySelector('[data-act="submit"]');
    if (send) send.classList.toggle("off", !draft.trim());
  } else if (e.target.id === "recur-input") {
    recurDraft = e.target.value;
  } else if (e.target.id === "memo-input") {
    state.memo.text = e.target.value;
    save();
  }
});

app.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    if (e.target.id === "main-input") {
      e.preventDefault();
      commitMain();
    } else if (e.target.id === "recur-input") {
      e.preventDefault();
      commitRecur();
    }
  }
  if (e.key === "Escape" && e.target.id === "main-input") {
    if (composerEditId) cancelEdit();
    else {
      draft = "";
      appWindow?.hide().catch(() => {});
    }
  }
});

function commitMain() {
  const t = draft.trim();
  if (!t) return;
  if (composerEditId) {
    updateItem(composerEditId, composerEditDate, t, undefined);
    composerEditId = null;
    composerEditDate = null;
  } else {
    const { dateKey, time, title } = parseQuickInput(t, state.selectedDate || todayIso());
    if (!title) return;
    addItem(title, dateKey, time);
    if (dateKey !== state.selectedDate) state.selectedDate = dateKey;
  }
  draft = "";
  focusMain = true;
  render();
}

function startEdit(id, dateKey) {
  const it = itemsForDate(dateKey).find((i) => i.id === id);
  if (!it) return;
  state.selectedDate = dateKey;
  composerEditId = id;
  composerEditDate = dateKey;
  draft = it.title;
  focusMain = true;
  render();
}

function cancelEdit() {
  composerEditId = null;
  composerEditDate = null;
  draft = "";
  focusMain = true;
  render();
}

function commitRecur() {
  const t = recurDraft.trim();
  if (!t) return;
  if (recurEditId) {
    updateRecurringTitle(recurEditId, t);
    recurEditId = null;
  } else {
    const parsed = parseTime(t);
    const time = parsed ? parsed.time : null;
    const title = parsed ? t.replace(parsed.match, " ").replace(/\s+/g, " ").trim() : t;
    if (title) addRecurring(title, time);
  }
  recurDraft = "";
  focusRecur = true;
  render();
}

function startRecurEdit(id) {
  const it = state.recurringItems.find((i) => i.id === id);
  if (!it) return;
  recurringComposerOpen = true;
  recurEditId = id;
  recurDraft = it.title;
  focusRecur = true;
  render();
}

/* ---------------- 行浮层菜单与复制 ---------------- */

let toastTimer = null;
function showToast(msg) {
  document.querySelector(".toast")?.remove();
  clearTimeout(toastTimer);
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = msg;
  document.body.appendChild(el);
  toastTimer = setTimeout(() => el.remove(), 1500);
}

function formatTaskForCopy(it, dateKey, kind) {
  const lines = [];
  const meta = [];
  if (kind === "recurring") {
    meta.push("每天");
    if (it.time) meta.push(it.time);
    if (it.streak > 0) meta.push(`连续${it.streak}天`);
  } else {
    if (dateKey) meta.push(dateKey);
    if (it.time) meta.push(it.time);
  }
  lines.push(meta.length ? `${it.title}（${meta.join(" ")}）` : it.title);
  if (it.detail && it.detail.trim()) {
    lines.push(it.detail.trim());
  }
  return lines.join("\n");
}

async function copyTask(it, dateKey, kind) {
  const text = formatTaskForCopy(it, dateKey, kind);
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      throw new Error("clipboard unavailable");
    }
    showToast("已复制任务内容");
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;opacity:0;pointer-events:none";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      showToast("已复制任务内容");
    } catch {
      showToast("复制失败");
    }
  }
}

function closeMenu() {
  document.querySelector(".menu")?.remove();
  document.querySelector(".menu-mask")?.remove();
}

function openRowMenu(id, dateKey, anchorOrPoint, kind = "normal") {
  closeMenu();
  const isRecurring = kind === "recurring";
  const it = isRecurring
    ? state.recurringItems.find((i) => i.id === id)
    : itemsForDate(dateKey).find((i) => i.id === id);
  if (!it) return;

  const mask = document.createElement("div");
  mask.className = "menu-mask";
  mask.style.cssText = "position:absolute;inset:0;z-index:55";
  mask.addEventListener("click", closeMenu);
  mask.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    closeMenu();
  });
  document.body.appendChild(mask);

  const menu = document.createElement("div");
  menu.className = "menu";

  if (isRecurring) {
    menu.innerHTML =
      `<button data-m="copy">${ICONS.copy}<span>复制任务</span></button>` +
      `<button data-m="redit">${ICONS.pencil}<span>编辑标题</span></button>` +
      `<button data-m="unpin">${ICONS.pinOff}<span>取消每天</span></button>` +
      `<div class="sep"></div>` +
      `<button class="danger" data-m="rdel">${ICONS.trash}<span>删除</span></button>`;
  } else {
    const quickTargets = [
      { key: dateOffsetKey(0), title: "今天" },
      { key: dateOffsetKey(1), title: "明天" },
      { key: dateOffsetKey(2), title: "后天" },
    ].filter((t) => t.key !== dateKey);

    menu.innerHTML =
      `<button data-m="copy">${ICONS.copy}<span>复制任务</span></button>` +
      `<button data-m="edit">${ICONS.pencil}<span>编辑标题</span></button>` +
      `<button data-m="detail">${ICONS.note}<span>${it.detail ? "编辑详情/日期" : "详情与改期"}</span></button>` +
      `<button data-m="pin">${ICONS.repeat}<span>设为每天</span></button>` +
      `<div class="sep"></div>` +
      quickTargets
        .map((t) => `<button data-m="move:${t.key}">${ICONS.arrowRight}<span>移到${t.title}</span></button>`)
        .join("") +
      `<div class="sep"></div>` +
      `<button class="danger" data-m="del">${ICONS.trash}<span>删除</span></button>`;
  }

  document.body.appendChild(menu);

  const mw = Math.max(156, menu.offsetWidth || 160);
  const mh = menu.offsetHeight || 200;
  let left;
  let top;

  if (anchorOrPoint && typeof anchorOrPoint.getBoundingClientRect === "function") {
    const r = anchorOrPoint.getBoundingClientRect();
    left = Math.min(r.right - mw, window.innerWidth - mw - 8);
    top = r.bottom + 6;
    if (top + mh > window.innerHeight - 8) top = r.top - mh - 6;
  } else {
    const pt = anchorOrPoint || { x: 20, y: 20 };
    left = Math.min(pt.x, window.innerWidth - mw - 8);
    top = Math.min(pt.y, window.innerHeight - mh - 8);
  }
  left = Math.max(8, left);
  top = Math.max(8, top);
  menu.style.left = left + "px";
  menu.style.top = top + "px";

  menu.addEventListener("click", (e) => {
    const b = e.target.closest("[data-m]");
    if (!b) return;
    const m = b.dataset.m;
    closeMenu();
    if (m === "copy") copyTask(it, dateKey, kind);
    else if (m === "edit") startEdit(id, dateKey);
    else if (m === "redit") startRecurEdit(id);
    else if (m === "detail") openDetailEditor(id, dateKey);
    else if (m === "pin") {
      pinAsRecurring(id, dateKey);
      render();
    } else if (m === "unpin") {
      unpinRecurring(id);
      render();
    } else if (m === "del") {
      deleteItem(id, dateKey);
      render();
    } else if (m === "rdel") {
      deleteRecurring(id);
      render();
    } else if (m.startsWith("move:")) {
      moveItem(id, dateKey, m.slice(5));
      render();
    }
  });
}

/* 详情 / 改期 / 提醒时间编辑弹窗 */
function openDetailEditor(id, dateKey) {
  const it = itemsForDate(dateKey).find((i) => i.id === id);
  if (!it) return;
  const overlay = document.createElement("div");
  overlay.className = "overlay";
  overlay.innerHTML = `<div class="settings" style="margin-top:34px;gap:11px">
    <h2>待办详情 · ${formatShortZh(dateKey)}</h2>
    <div><div style="font-size:11px;color:var(--text-secondary);margin-bottom:4px">标题</div>
    <div class="composer sm"><input id="de-title" value="${esc(it.title)}"/></div></div>
    <div class="set-row" style="gap:8px">
      <div style="flex:1">
        <div style="font-size:11px;color:var(--text-secondary);margin-bottom:4px">日期</div>
        <input type="date" id="de-date" class="field-input" value="${esc(dateKey)}"/>
      </div>
      <div style="width:94px">
        <div style="font-size:11px;color:var(--text-secondary);margin-bottom:4px">提醒时间</div>
        <input type="time" id="de-time" class="field-input" value="${esc(it.time || "")}"/>
      </div>
    </div>
    <div><div style="font-size:11px;color:var(--text-secondary);margin-bottom:4px">描述</div>
    <div class="memo"><textarea id="de-detail" style="border-top:none">${esc(it.detail)}</textarea></div></div>
    <div class="set-row"><button class="link-btn" data-de="cancel">取消</button>
    <button class="link-btn" style="color:var(--accent);font-weight:600" data-de="save">保存详情</button></div>
  </div>`;
  document.body.appendChild(overlay);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) overlay.remove();
    const b = e.target.closest("[data-de]");
    if (!b) return;
    if (b.dataset.de === "cancel") overlay.remove();
    else {
      const nextDate = overlay.querySelector("#de-date").value || dateKey;
      const nextTime = overlay.querySelector("#de-time").value || "";
      updateItem(
        id,
        dateKey,
        overlay.querySelector("#de-title").value,
        overlay.querySelector("#de-detail").value,
        nextTime,
        nextDate
      );
      if (nextDate && parseIsoDate(nextDate)) state.selectedDate = nextDate;
      overlay.remove();
      render();
    }
  });
  overlay.querySelector("#de-title")?.focus();
}

/* ---------------- 设置面板 ---------------- */

function openSettings() {
  const overlay = document.createElement("div");
  overlay.className = "overlay";
  const s = state.settings;
  const bgHex = s.customBg ? rgbToHex(s.customBg) : "#dceaff";
  overlay.innerHTML = `<div class="settings">
    <h2>小组件设置</h2>
    <div class="set-row"><span>始终置顶</span><div class="switch ${s.alwaysOnTop ? "on" : ""}" data-s="alwaysOnTop"></div></div>
    ${isWindows ? `<div class="set-row"><span>固定在桌面（Win+D 后仍显示）</span><div class="switch ${s.showOnDesktop ? "on" : ""}" data-s="showOnDesktop"></div></div>` : ""}
    <div class="set-row"><span>鼠标穿透（点击落到下层）</span><div class="switch ${s.clickThrough ? "on" : ""}" data-s="clickThrough"></div></div>
    <div class="set-row"><span>开机自启动</span><div class="switch" id="autostart-sw" data-s="autostart"></div></div>
    <div class="set-row"><span>开启备忘录</span><div class="switch ${s.memoEnabled ? "on" : ""}" data-s="memoEnabled"></div></div>
    <div class="mcp-box">
      <div class="set-row"><span>AI MCP 服务（HTTP）</span><div class="switch ${s.mcpEnabled ? "on" : ""}" data-s="mcpEnabled"></div></div>
      <div class="mcp-row">
        <span style="font-size:12px;color:var(--text-secondary)">端口</span>
        <div style="display:flex;align-items:center;gap:6px">
          <input type="number" id="mcp-port" class="port-input" min="1024" max="65535" value="${s.mcpPort || DEFAULT_MCP_PORT}"/>
          <button class="mini-btn" data-s="applyMcpPort">应用</button>
          <button class="mini-btn" id="mcp-copy-btn" data-s="copyMcpUrl">复制地址</button>
        </div>
      </div>
      <div class="mcp-status" id="mcp-status-text">检查中...</div>
    </div>
    <div>
      <div style="font-size:13px;font-weight:500;margin-bottom:6px">外观</div>
      <div class="seg-control">
        <button class="${s.appearance === "system" ? "on" : ""}" data-ap="system">跟随系统</button>
        <button class="${s.appearance === "light" ? "on" : ""}" data-ap="light">浅色</button>
        <button class="${s.appearance === "dark" ? "on" : ""}" data-ap="dark">深色</button>
      </div>
    </div>
    <div class="set-row"><span>背景色</span>
      <div style="display:flex;align-items:center;gap:8px">
        <input type="color" id="bg-color" value="${bgHex}"/>
        <button class="link-btn" data-s="resetBg" ${s.customBg ? "" : 'style="opacity:.45"'}>恢复默认</button>
      </div>
    </div>
    <div>
      <div class="set-row"><span>透明度</span><span style="color:var(--text-secondary)">${Math.round(s.opacity * 100)}%</span></div>
      <input type="range" id="op-range" min="0.2" max="0.95" step="0.01" value="${s.opacity}"/>
    </div>
    <div class="set-row" style="gap:8px">
      <button class="data-btn" data-s="export">${ICONS.download}<span>导出备份</span></button>
      <button class="data-btn" data-s="import">${ICONS.upload}<span>导入备份</span></button>
    </div>
    <div style="font-size:11px;color:var(--text-secondary);line-height:1.6">
      💡 全局快捷键 <b>${navigator.platform.includes("Mac") ? "⌘⇧Space" : "Ctrl+Shift+Space"}</b> 可在任意应用中唤起并聚焦输入框。<br>
      📅 顶部支持切换 <b>天 / 周 / 月</b> 规划视图；输入「下周三 14:00 评审」「12月25日 发版」会自动归档到对应日期。<br>
      🖱️ 开启鼠标穿透后可从<b>托盘菜单「切换鼠标穿透」</b>关回来。
    </div>
    <div class="set-row" style="justify-content:flex-end"><button class="link-btn" data-s="close">完成</button></div>
  </div>`;
  document.body.appendChild(overlay);

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) {
      overlay.remove();
      return;
    }
    const sw = e.target.closest("[data-s]");
    if (sw) {
      const key = sw.dataset.s;
      if (key === "alwaysOnTop") {
        state.settings.alwaysOnTop = !state.settings.alwaysOnTop;
        if (state.settings.alwaysOnTop) state.settings.showOnDesktop = false;
        sw.classList.toggle("on", state.settings.alwaysOnTop);
        overlay.querySelector('[data-s="showOnDesktop"]')?.classList.toggle("on", state.settings.showOnDesktop);
      } else if (key === "showOnDesktop") {
        state.settings.showOnDesktop = !state.settings.showOnDesktop;
        if (state.settings.showOnDesktop) state.settings.alwaysOnTop = false;
        sw.classList.toggle("on", state.settings.showOnDesktop);
        overlay.querySelector('[data-s="alwaysOnTop"]')?.classList.toggle("on", state.settings.alwaysOnTop);
      } else if (key === "memoEnabled") {
        state.settings.memoEnabled = !state.settings.memoEnabled;
        if (state.settings.memoEnabled) state.memo.expanded = true;
        sw.classList.toggle("on");
      } else if (key === "mcpEnabled") {
        state.settings.mcpEnabled = !state.settings.mcpEnabled;
        sw.classList.toggle("on", state.settings.mcpEnabled);
        save();
        applyMcpSettings(overlay);
        return;
      } else if (key === "applyMcpPort") {
        const rawPort = parseInt(overlay.querySelector("#mcp-port")?.value, 10);
        if (Number.isInteger(rawPort) && rawPort >= 1024 && rawPort <= 65535) {
          state.settings.mcpPort = rawPort;
          save();
          applyMcpSettings(overlay);
        } else {
          const st = overlay.querySelector("#mcp-status-text");
          if (st) st.textContent = "端口需在 1024 - 65535 之间";
        }
        return;
      } else if (key === "copyMcpUrl") {
        const port = state.settings.mcpPort || DEFAULT_MCP_PORT;
        const url = `http://127.0.0.1:${port}/mcp`;
        navigator.clipboard
          ?.writeText(url)
          .then(() => {
            const btn = overlay.querySelector("#mcp-copy-btn");
            if (btn) {
              btn.textContent = "已复制";
              setTimeout(() => {
                btn.textContent = "复制地址";
              }, 1200);
            }
          })
          .catch(() => {});
        return;
      } else if (key === "resetBg") {
        state.settings.customBg = null;
        overlay.remove();
        save();
        render();
        openSettings();
        return;
      } else if (key === "clickThrough") {
        state.settings.clickThrough = !state.settings.clickThrough;
        sw.classList.toggle("on");
        save();
        if (state.settings.clickThrough) overlay.remove();
        applyWindowChrome();
        return;
      } else if (key === "autostart") {
        toggleAutostart(sw);
        return;
      } else if (key === "export") {
        exportBackup();
        return;
      } else if (key === "import") {
        importBackup(overlay);
        return;
      } else if (key === "close") {
        overlay.remove();
      }
      save();
      applyWindowChrome();
      render();
    }
    const ap = e.target.closest("[data-ap]");
    if (ap) {
      state.settings.appearance = ap.dataset.ap;
      overlay.querySelectorAll("[data-ap]").forEach((b) => b.classList.toggle("on", b === ap));
      save();
      applyWindowChrome();
    }
  });
  overlay.querySelector("#op-range").addEventListener("input", (e) => {
    state.settings.opacity = parseFloat(e.target.value);
    e.target.previousElementSibling.querySelector("span:last-child").textContent =
      Math.round(state.settings.opacity * 100) + "%";
    applyWindowChrome();
    save();
  });
  overlay.querySelector("#bg-color").addEventListener("input", (e) => {
    state.settings.customBg = hexToRgb(e.target.value);
    applyWindowChrome();
    save();
  });
  (async () => {
    try {
      const on = await TAURI?.autostart?.isEnabled();
      overlay.querySelector("#autostart-sw")?.classList.toggle("on", !!on);
    } catch (e) {}
    refreshMcpStatus(overlay);
  })();
}

function renderMcpStatusText(overlay, info) {
  const el = overlay?.querySelector("#mcp-status-text");
  if (!el) return;
  if (!info) {
    el.textContent = "仅在桌面端运行";
    el.className = "mcp-status";
    return;
  }
  if (info.lastError) {
    el.textContent = `启动失败：${info.lastError}`;
    el.className = "mcp-status err";
  } else if (info.running) {
    el.textContent = `运行中 · ${info.url}`;
    el.className = "mcp-status ok";
    el.title = `数据文件：${info.dataPath}`;
  } else {
    el.textContent = "已关闭（独立 stdio MCP 仍可离线读写数据）";
    el.className = "mcp-status";
  }
}

async function refreshMcpStatus(overlay) {
  if (!TAURI?.core?.invoke) {
    renderMcpStatusText(overlay, null);
    return;
  }
  try {
    const info = await TAURI.core.invoke("get_mcp_status");
    renderMcpStatusText(overlay, info);
  } catch (e) {
    renderMcpStatusText(overlay, { lastError: String(e) });
  }
}

async function applyMcpSettings(overlay) {
  if (!TAURI?.core?.invoke) return;
  try {
    const info = await TAURI.core.invoke("configure_mcp_server", {
      enabled: !!state.settings.mcpEnabled,
      port: state.settings.mcpPort || DEFAULT_MCP_PORT,
    });
    renderMcpStatusText(overlay, info);
  } catch (e) {
    renderMcpStatusText(overlay, { lastError: String(e) });
  }
}

async function toggleAutostart(sw) {
  try {
    const on = await TAURI.autostart.isEnabled();
    if (on) await TAURI.autostart.disable();
    else await TAURI.autostart.enable();
    sw.classList.toggle("on", !on);
  } catch (e) {}
}

async function exportBackup() {
  try {
    await TAURI.core.invoke("export_data", { json: JSON.stringify(state, null, 2) });
  } catch (e) {}
}

async function importBackup(overlay) {
  try {
    const content = await TAURI.core.invoke("import_data");
    if (!content) return;
    const parsed = JSON.parse(content);
    if (!parsed || (!parsed.itemsByDate && !parsed.itemsByDay)) return;
    state = mergeState(parsed);
    save();
    overlay?.remove();
    applyWindowChrome();
    render();
  } catch (e) {}
}

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}
function rgbToHex(rgb) {
  const [r, g, b] = rgb.split(",").map((x) => parseInt(x.trim()));
  return "#" + [r, g, b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/* ---------------- 完成撒花 ---------------- */

const CONFETTI_COLORS = ["#1573ff", "#29ab56", "#ffb020", "#ff5d8f", "#7c5cff"];
function celebrate(anchorEl) {
  const r = anchorEl.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  for (let i = 0; i < 14; i++) {
    const p = document.createElement("div");
    p.className = "confetti";
    p.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
    p.style.left = cx + "px";
    p.style.top = cy + "px";
    const ang = (Math.PI * 2 * i) / 14 + Math.random() * 0.6;
    const dist = 26 + Math.random() * 30;
    p.style.setProperty("--dx", Math.cos(ang) * dist + "px");
    p.style.setProperty("--dy", Math.sin(ang) * dist - 18 + "px");
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 700);
  }
}

/* ---------------- 提醒通知 ---------------- */

async function ensureNotifyPermission() {
  try {
    const n = TAURI?.notification;
    if (!n) return false;
    let granted = await n.isPermissionGranted();
    if (!granted) granted = (await n.requestPermission()) === "granted";
    return granted;
  } catch (e) {
    return false;
  }
}

async function checkReminders() {
  const now = nowHHMM();
  const due = [];
  let changed = false;
  const scan = (it) => {
    if (it.time && !it.completed && !it.notified && it.time <= now) {
      it.notified = true;
      due.push(it);
      changed = true;
    }
  };
  itemsForDate(todayIso()).forEach(scan);
  state.recurringItems.forEach(scan);
  if (changed) save();
  if (due.length) {
    const ok = await ensureNotifyPermission();
    if (ok) {
      due.forEach((it) =>
        TAURI.notification.sendNotification({
          title: "悬浮待办 · 到点提醒",
          body: `${it.time}　${it.title}`,
        })
      );
    }
  }
}

/* ---------------- 窗口尺寸 / 缩放 ---------------- */

function expandWindow() {
  if (!appWindow || !TAURI?.window?.LogicalSize) return;
  appWindow.setSize(new TAURI.window.LogicalSize(340, 560)).catch(() => {});
}

document.querySelectorAll(".resize").forEach((h) => {
  h.addEventListener("mousedown", (e) => {
    e.preventDefault();
    appWindow?.startResizeDragging(h.dataset.dir).catch(() => {});
  });
});

function updateCompact() {
  const w = window.innerWidth;
  const hh = window.innerHeight;
  const c = w < 300 || hh < 280;
  if (c !== compact) {
    compact = c;
    document.documentElement.classList.toggle("compact", c);
    render();
  } else {
    document.documentElement.classList.toggle("compact", c);
  }
}
window.addEventListener("resize", updateCompact);

/* ---------------- 全局事件与外部同步 ---------------- */

TAURI?.event?.listen?.("quick-capture", () => {
  closeMenu();
  document.querySelector(".overlay")?.remove();
  if (compact) expandWindow();
  focusMain = true;
  render();
  setTimeout(() => {
    const mi = document.getElementById("main-input");
    if (mi) {
      mi.focus();
      mi.select();
    }
  }, 60);
});

TAURI?.event?.listen?.("toggle-passthrough", () => {
  state.settings.clickThrough = !state.settings.clickThrough;
  save();
  applyWindowChrome();
});

TAURI?.event?.listen?.("toggle-desktop-mode", () => {
  if (!isWindows) return;
  state.settings.showOnDesktop = !state.settings.showOnDesktop;
  if (state.settings.showOnDesktop) state.settings.alwaysOnTop = false;
  save();
  render();
});

TAURI?.event?.listen?.("state-updated", (event) => {
  try {
    const raw = typeof event.payload === "string" ? event.payload : JSON.stringify(event.payload);
    if (!raw) return;
    const incoming = mergeState(JSON.parse(raw));
    // 保留用户当前停留的视图与选中日期，避免外部 MCP 调用打断浏览
    incoming.viewMode = state.viewMode || incoming.viewMode;
    incoming.selectedDate = state.selectedDate || incoming.selectedDate;
    state = incoming;
    skipBackendSave = true;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    skipBackendSave = false;
    applyWindowChrome();
    render();
  } catch (err) {
    console.error("Failed to apply external state update", err);
  }
});

/* ---------------- 启动 ---------------- */

updateCompact();
render();
applyWindowChrome();
hydrateFromBackend();

setInterval(() => render(), 5 * 60 * 1000);
setInterval(checkReminders, 30 * 1000);
checkReminders();
