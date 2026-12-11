/* 悬浮待办 · 跨平台前端逻辑 (Tauri v2 + 原生 JS · 天/周/月日历规划 + 多语言 + MCP 实时同步) */

import { getMessages, LANG_LABELS, normalizeLang, SUPPORTED_LANGS } from "./i18n.js";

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
const WEEKDAY_CHAR = { 一: 0, 二: 1, 三: 2, 四: 3, 五: 4, 六: 5, 日: 6, 天: 6 };
const STORAGE_KEY = "floating-todo/snapshot";
const DEFAULT_MCP_PORT = 21789;

const L = () => getMessages(state?.settings?.language);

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
  return L().weekdays[weekdayFromMonday(d)];
}

function weekStartFor(d) {
  return addDays(d, -weekdayFromMonday(d));
}

function getWeekDates(anchorDate) {
  const start = weekStartFor(anchorDate);
  const today = toLocalDate();
  const msg = L();
  return Array.from({ length: 7 }, (_, i) => {
    const dt = addDays(start, i);
    return {
      date: dt,
      dateKey: formatIsoDate(dt),
      weekday: msg.weekdays[i],
      shortDate: `${dt.getMonth() + 1}/${dt.getDate()}`,
      label: msg.formatShortDate(dt),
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
  return L().formatShortDate(d);
}

function friendlyDateLabel(dateKey) {
  const d = parseIsoDate(dateKey);
  if (!d) return dateKey;
  const msg = L();
  const delta = dayDeltaDate(toLocalDate(), d);
  if (delta === 0) return msg.today;
  if (delta === 1) return msg.tomorrow;
  if (delta === 2) return msg.dayAfterTomorrow;
  if (delta === -1) return msg.yesterday;
  return msg.formatShortDate(d);
}

function dateOffsetKey(offset) {
  return formatIsoDate(addDays(toLocalDate(), offset));
}

function dateLabelOffset(offset) {
  return L().formatShortDate(addDays(toLocalDate(), offset));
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
      language: "zh-CN",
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

  st.settings.language = normalizeLang(st.settings.language);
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
  collapse: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>',
  orbLogo: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l2.5 2.5L17 8"/><rect x="3" y="3" width="18" height="18" rx="6"/></svg>',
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
let isCollapsed = false;
let collapseBusy = false;
const collapsedWeekDays = new Set();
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
  const msg = L();
  root.lang = msg.htmlLang;
  document.title = msg.appTitle;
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
  const msg = L();
  const badge = kind === "recurring" && compact ? `<span class="badge">${ICONS.repeat}</span>` : "";
  const detail = !compact && !dense && it.detail ? `<div class="detail">${linkify(it.detail)}</div>` : "";
  let actions = "";
  if (!compact) {
    if (kind === "recurring") {
      actions = `<div class="actions">
        <button class="icon-btn sm" data-act="unpin" data-id="${it.id}" title="${msg.dailyUnpinTooltip}">${ICONS.pinOff}</button>
        <button class="icon-btn sm" data-act="rdel" data-id="${it.id}" title="${msg.deleteTooltip}">${ICONS.trash}</button>
      </div>`;
    } else {
      actions = `<div class="actions">
        <button class="icon-btn sm" data-act="menu" data-id="${it.id}" data-date="${dateKey}" title="${msg.moreTooltip}">${ICONS.dots}</button>
        <button class="icon-btn sm" data-act="del" data-id="${it.id}" data-date="${dateKey}" title="${msg.deleteTooltip}">${ICONS.trash}</button>
      </div>`;
    }
  }
  const editAct = kind === "recurring" ? "redit" : "edit";
  const timeChip = it.time ? `<span class="time-chip">${ICONS.clock}${it.time}</span>` : "";
  const streakChip =
    kind === "recurring" && it.streak > 0
      ? `<span class="streak-chip" title="${esc(msg.streakTooltip(it.streak))}">🔥${it.streak}</span>`
      : "";
  const draggableAttr = dense && kind === "normal" && !compact ? ' draggable="true"' : "";
  return `<div class="row ${dense ? "dense" : ""} ${draggableAttr ? "draggable-row" : ""} ${it.completed ? "done" : ""}" data-row="${it.id}" data-date="${dateKey}" data-kind="${kind}"${draggableAttr}>
    <div class="check ${it.completed ? "on" : ""}" data-act="${kind === "recurring" ? "rtoggle" : "toggle"}" data-id="${it.id}" data-date="${dateKey}">${it.completed ? ICONS.check : ""}</div>
    <div class="body" data-act="${editAct}" data-id="${it.id}" data-date="${dateKey}">
      <div class="title">${esc(it.title)}${timeChip}${streakChip}</div>
      ${detail}
    </div>
    ${badge}${actions}
  </div>`;
}

function renderDayView(todayKey, selectedDate) {
  const msg = L();
  let html = "";
  const d0 = todayKey;
  const d1 = dateOffsetKey(1);
  const d2 = dateOffsetKey(2);
  const isQuickThree = selectedDate === d0 || selectedDate === d1 || selectedDate === d2;

  if (!compact) {
    html += `<div class="day-bar">
      <button class="icon-btn sm nav-arrow" data-act="shift-day" data-delta="-1" title="${msg.prevDay}">${ICONS.chevLeft}</button>
      <div class="day-picker">`;
    [
      { key: d0, title: msg.today, label: dateLabelOffset(0) },
      { key: d1, title: msg.tomorrow, label: dateLabelOffset(1) },
      { key: d2, title: msg.dayAfterTomorrow, label: dateLabelOffset(2) },
    ].forEach((seg) => {
      html += `<div class="day-seg ${selectedDate === seg.key ? "sel" : ""}" data-act="pick-date" data-date="${seg.key}">
        <span class="t">${seg.title}</span><span class="d">${seg.label}</span>
      </div>`;
    });
    html += `</div>
      <button class="icon-btn sm nav-arrow" data-act="shift-day" data-delta="1" title="${msg.nextDay}">${ICONS.chevRight}</button>
    </div>`;

    if (!isQuickThree) {
      const selDt = parseIsoDate(selectedDate);
      const label = selDt ? msg.formatFullDate(selDt, weekdayZh(selDt)) : selectedDate;
      html += `<div class="custom-date-banner">
        <span>${ICONS.calendar} ${label}</span>
        <button class="link-btn" data-act="go-today">${msg.backToToday}</button>
      </div>`;
    }
  }

  const activeDate = compact ? todayKey : selectedDate;
  const showRecurring = activeDate === todayKey && state.recurringItems.length > 0;

  if (showRecurring) {
    html += `<div class="recurring"><div class="head">
      <span class="ic">${ICONS.repeat}</span><span>${msg.dailyTitle}</span><div class="spacer"></div>`;
    if (!compact)
      html += `<button class="icon-btn sm" data-act="raddtoggle" title="${msg.dailyAddTooltip}">${ICONS.plus}</button>`;
    html += `</div>`;
    state.recurringItems.forEach((it) => (html += rowHtml(it, todayKey, "recurring")));
    if (!compact && recurringComposerOpen) {
      html += `<div class="composer sm"><span class="ic">${ICONS.repeat}</span>
        <input id="recur-input" placeholder="${esc(msg.dailyAddPlaceholder)}" value="${esc(recurDraft)}"/>
        <button class="send" data-act="raddsubmit">${ICONS.arrowUp}</button></div>`;
    }
    html += `</div>`;
  }

  const list = itemsForDate(activeDate);
  if (list.length === 0) {
    const label = friendlyDateLabel(activeDate);
    const a = showRecurring ? msg.emptyTitleWithRecurring(label) : msg.emptyTitlePlain(label);
    const b = showRecurring ? msg.emptySubWithRecurring : msg.emptySubPlain;
    html += `<div class="empty"><div class="ic">${ICONS.note}</div><div class="a">${a}</div><div class="b">${b}</div></div>`;
  } else {
    html += `<div class="list">`;
    list.forEach((it) => (html += rowHtml(it, activeDate, "normal")));
    html += `</div>`;
  }

  return html;
}

function renderWeekView(todayKey, selectedDate) {
  const msg = L();
  const selDt = parseIsoDate(selectedDate) || toLocalDate();
  const weekDays = getWeekDates(selDt);
  const currentWeekStart = formatIsoDate(weekStartFor(toLocalDate()));
  const shownWeekStart = weekDays[0].dateKey;
  const isCurrentWeek = shownWeekStart === currentWeekStart;

  const rangeTitle = `${weekDays[0].label} - ${weekDays[6].label}`;
  let html = `<div class="cal-nav">
    <button class="icon-btn sm" data-act="shift-week" data-delta="-1" title="${msg.prevWeek}">${ICONS.chevLeft}</button>
    <div class="cal-nav-title">
      <span>${rangeTitle}</span>
      ${isCurrentWeek ? `<span class="nav-pill">${msg.thisWeek}</span>` : `<button class="nav-back" data-act="go-today">${msg.backToThisWeek}</button>`}
    </div>
    <button class="icon-btn sm" data-act="shift-week" data-delta="1" title="${msg.nextWeek}">${ICONS.chevRight}</button>
  </div>`;

  html += `<div class="week-list">`;
  for (const d of weekDays) {
    const list = itemsForDate(d.dateKey);
    const openCnt = list.filter((i) => !i.completed).length;
    const isSel = d.dateKey === selectedDate;
    const isFolded = list.length > 0 && collapsedWeekDays.has(d.dateKey);
    html += `<div class="week-day ${isSel ? "sel" : ""} ${d.isToday ? "today" : ""} ${list.length === 0 ? "empty-day" : ""} ${isFolded ? "folded" : ""}" data-week-date="${d.dateKey}">
      <div class="week-day-head" data-act="toggle-week-day" data-date="${d.dateKey}">
        ${list.length > 0 ? `<span class="wd-chev ${isFolded ? "folded" : ""}">${ICONS.chevron}</span>` : ""}
        <span class="wd">${d.weekday}</span>
        <span class="dt">${d.shortDate}</span>
        ${d.isToday ? `<span class="today-tag">${msg.todayTag}</span>` : ""}
        <div class="spacer"></div>
        ${list.length > 0 ? `<span class="day-badge ${openCnt === 0 ? "all-done" : ""}">${openCnt}/${list.length}</span>` : `<span class="day-empty-hint">${msg.noSchedule}</span>`}
        <button class="icon-btn xs" data-act="quick-add-date" data-date="${d.dateKey}" title="${esc(msg.addToDayTooltip(d.weekday))}">${ICONS.plus}</button>
      </div>`;
    if (list.length > 0 && !isFolded) {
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
  const msg = L();
  const selDt = parseIsoDate(selectedDate) || toLocalDate();
  const year = selDt.getFullYear();
  const month = selDt.getMonth() + 1;
  const now = toLocalDate();
  const isCurrentMonth = year === now.getFullYear() && month === now.getMonth() + 1;

  let html = `<div class="cal-nav">
    <button class="icon-btn sm" data-act="shift-month" data-delta="-1" title="${msg.prevMonth}">${ICONS.chevLeft}</button>
    <div class="cal-nav-title">
      <span>${msg.formatMonthTitle(year, month)}</span>
      ${isCurrentMonth ? `<span class="nav-pill">${msg.thisMonth}</span>` : `<button class="nav-back" data-act="go-today">${msg.backToThisMonth}</button>`}
    </div>
    <button class="icon-btn sm" data-act="shift-month" data-delta="1" title="${msg.nextMonth}">${ICONS.chevRight}</button>
  </div>`;

  html += `<div class="month-grid">`;
  msg.weekdaysShort.forEach((w) => (html += `<div class="mg-wd">${w}</div>`));
  const cells = getMonthGrid(year, month);
  for (const c of cells) {
    const list = itemsForDate(c.dateKey);
    const openCnt = list.filter((i) => !i.completed).length;
    const isSel = c.dateKey === selectedDate;
    let dots = "";
    if (list.length > 0) {
      dots =
        openCnt > 0
          ? `<span class="mg-dot open"></span>`
          : `<span class="mg-dot done"></span>`;
    }
    html += `<button class="mg-cell ${c.inMonth ? "" : "other"} ${c.isToday ? "today" : ""} ${isSel ? "sel" : ""}" data-act="pick-date" data-date="${c.dateKey}">
      <span class="num">${c.dayNum}</span>
      ${dots}
    </button>`;
  }
  html += `</div>`;

  const selList = itemsForDate(selectedDate);
  const selOpen = selList.filter((i) => !i.completed).length;
  const selShort = formatShortZh(selectedDate);
  html += `<div class="month-agenda">
    <div class="month-agenda-head">
      <span class="ma-title">${selShort} ${weekdayZh(selDt)}</span>
      <span class="ma-count">${selList.length === 0 ? msg.noAgenda : msg.monthAgendaCount(selOpen, selList.length)}</span>
      <div class="spacer"></div>
      <button class="link-btn" data-act="open-in-day" data-date="${selectedDate}">${msg.openDayView}</button>
    </div>`;
  if (selList.length === 0) {
    html += `<div class="month-agenda-empty">${msg.monthAgendaEmpty(selShort)}</div>`;
  } else {
    html += `<div class="list dense-list">`;
    selList.forEach((it) => (html += rowHtml(it, selectedDate, "normal", true)));
    html += `</div>`;
  }
  html += `</div>`;

  return html;
}

function computeHeaderStats(todayKey, selectedDate) {
  const msg = L();
  const mode = compact ? "day" : state.viewMode;
  if (mode === "week") {
    const selDt = parseIsoDate(selectedDate) || toLocalDate();
    const days = getWeekDates(selDt);
    let open = 0;
    for (const d of days) open += incompleteCountForDate(d.dateKey);
    return {
      count: open,
      sub: open === 0 ? msg.subWeekEmpty : msg.subWeekCount(open),
    };
  }
  if (mode === "month") {
    const selDt = parseIsoDate(selectedDate) || toLocalDate();
    const prefix = `${selDt.getFullYear()}-${pad(selDt.getMonth() + 1)}-`;
    let open = 0;
    for (const [k, list] of Object.entries(state.itemsByDate)) {
      if (k.startsWith(prefix)) open += list.filter((i) => !i.completed).length;
    }
    const m = selDt.getMonth() + 1;
    return {
      count: open,
      sub: open === 0 ? msg.subMonthEmpty(m) : msg.subMonthCount(m, open),
    };
  }
  const active = compact ? todayKey : selectedDate;
  const open = incompleteCountForDate(active);
  const label = friendlyDateLabel(active);
  return {
    count: open,
    sub: open === 0 ? msg.subDayEmpty(label) : msg.subDayCount(label, open),
  };
}

function render() {
  rollOverIfNeeded();
  applyWindowChrome();

  const msg = L();
  const todayKey = todayIso();

  if (isCollapsed) {
    const todayOpen = incompleteCountForDate(todayKey);
    const badgeHtml =
      todayOpen > 0
        ? `<span class="orb-badge">${todayOpen > 99 ? "99+" : todayOpen}</span>`
        : `<span class="orb-badge done">${ICONS.check}</span>`;
    app.innerHTML = `<div class="orb-wrap">
      <div class="float-orb" id="float-orb" title="${esc(msg.orbTooltip(todayOpen))}">
        <span class="orb-ic">${ICONS.orbLogo}</span>
        ${badgeHtml}
      </div>
    </div>`;
    bindOrbInteractions();
    return;
  }

  const selectedDate = state.selectedDate || todayKey;
  const viewMode = compact ? "day" : state.viewMode || "day";
  const { count: cnt, sub } = computeHeaderStats(todayKey, selectedDate);

  let html = "";

  if (!compact) {
    html += `<div class="header">
      <div class="titles"><h1>${msg.appTitle}</h1><p>${sub}</p></div>
      <div class="spacer"></div>
      <div class="count-pill ${cnt === 0 ? "zero" : ""}">${cnt}</div>
      <button class="icon-btn" data-act="collapse" title="${msg.collapseTooltip}">${ICONS.collapse}</button>
      <button class="icon-btn" data-act="settings" title="${msg.settingsTooltip}">${ICONS.gear}</button>
    </div>`;

    html += `<div class="view-switcher">
      <button class="${viewMode === "day" ? "on" : ""}" data-act="view" data-view="day">${msg.viewDay}</button>
      <button class="${viewMode === "week" ? "on" : ""}" data-act="view" data-view="week">${msg.viewWeek}</button>
      <button class="${viewMode === "month" ? "on" : ""}" data-act="view" data-view="month">${msg.viewMonth}</button>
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
      <input id="main-input" placeholder="${esc(editing ? msg.editTodoPlaceholder : msg.addTodoPlaceholder(targetLabel))}" value="${esc(draft)}"/>
      ${editing ? `<button class="icon-btn sm" data-act="canceledit">${ICONS.x}</button>` : ""}
      <button class="send ${draft.trim() ? "" : "off"}" data-act="submit">${ICONS.arrowUp}</button>
    </div>`;

    if (state.settings.memoEnabled) {
      html += `<div class="memo"><div class="head" data-act="memotoggle">
        <span class="ic">${ICONS.note}</span><span>${msg.memoTitle}</span><div class="spacer"></div>
        <span style="transform:rotate(${state.memo.expanded ? 180 : 0}deg);transition:.2s">${ICONS.chevron}</span></div>`;
      if (state.memo.expanded) {
        html += `<textarea id="memo-input" placeholder="${esc(msg.memoPlaceholder)}">${esc(state.memo.text)}</textarea>`;
      }
      html += `</div>`;
    }
  }

  if (compact) {
    html += `<button class="icon-btn expand-btn" data-act="expand" title="${msg.expandTooltip}">${ICONS.expand}</button>`;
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
    case "toggle-week-day": {
      if (dateKey && parseIsoDate(dateKey)) {
        state.selectedDate = dateKey;
        if (itemsForDate(dateKey).length > 0) {
          if (collapsedWeekDays.has(dateKey)) collapsedWeekDays.delete(dateKey);
          else collapsedWeekDays.add(dateKey);
        }
        save();
        render();
      }
      break;
    }
    case "quick-add-date": {
      if (dateKey && parseIsoDate(dateKey)) {
        state.selectedDate = dateKey;
        collapsedWeekDays.delete(dateKey);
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
    case "collapse":
      setCollapsed(true);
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

/* 周视图（及月历格子）拖拽任务跨天改期 */
let dragPayload = null;
let currentDropTarget = null;

function clearDragState() {
  if (currentDropTarget) {
    currentDropTarget.classList.remove("drop-over");
    currentDropTarget = null;
  }
  document.querySelectorAll(".row.dragging").forEach((el) => el.classList.remove("dragging"));
  dragPayload = null;
}

app.addEventListener("dragstart", (e) => {
  if (e.target.closest(".check, button, a, input, textarea")) {
    e.preventDefault();
    return;
  }
  const row = e.target.closest(".row.draggable-row[data-row]");
  if (!row) return;
  const id = row.dataset.row;
  const fromDate = row.dataset.date;
  if (!id || !fromDate) return;

  dragPayload = { id, fromDate };
  row.classList.add("dragging");
  try {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", JSON.stringify(dragPayload));
  } catch {}
});

app.addEventListener("dragover", (e) => {
  if (!dragPayload) return;
  const target = e.target.closest(".week-day[data-week-date], .mg-cell[data-date]");
  if (!target) {
    if (currentDropTarget) {
      currentDropTarget.classList.remove("drop-over");
      currentDropTarget = null;
    }
    return;
  }
  const targetDate = target.dataset.weekDate || target.dataset.date;
  if (!targetDate) return;

  e.preventDefault();
  try {
    e.dataTransfer.dropEffect = "move";
  } catch {}

  if (currentDropTarget !== target) {
    if (currentDropTarget) currentDropTarget.classList.remove("drop-over");
    currentDropTarget = target;
    if (targetDate !== dragPayload.fromDate) {
      target.classList.add("drop-over");
    }
  }
});

app.addEventListener("drop", (e) => {
  if (!dragPayload) return;
  const target = e.target.closest(".week-day[data-week-date], .mg-cell[data-date]");
  let payload = dragPayload;
  if (!payload) {
    try {
      payload = JSON.parse(e.dataTransfer.getData("text/plain"));
    } catch {}
  }
  clearDragState();
  if (!target || !payload) return;

  const toDate = target.dataset.weekDate || target.dataset.date;
  if (!toDate || toDate === payload.fromDate) return;

  e.preventDefault();
  moveItem(payload.id, payload.fromDate, toDate);
  collapsedWeekDays.delete(toDate);
  state.selectedDate = toDate;
  save();
  render();

  const dt = parseIsoDate(toDate);
  const label = dt ? `${weekdayZh(dt)} (${formatShortZh(toDate)})` : toDate;
  showToast(L().toastMoved(label));
});

app.addEventListener("dragend", () => {
  clearDragState();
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
    collapsedWeekDays.delete(dateKey);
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
  const msg = L();
  const lines = [];
  const meta = [];
  if (kind === "recurring") {
    meta.push(msg.dailyTitle);
    if (it.time) meta.push(it.time);
    if (it.streak > 0) meta.push(msg.streakMeta(it.streak));
  } else {
    if (dateKey) meta.push(dateKey);
    if (it.time) meta.push(it.time);
  }
  lines.push(meta.length ? `${it.title} (${meta.join(" ")})` : it.title);
  if (it.detail && it.detail.trim()) {
    lines.push(it.detail.trim());
  }
  return lines.join("\n");
}

async function copyTask(it, dateKey, kind) {
  const msg = L();
  const text = formatTaskForCopy(it, dateKey, kind);
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      throw new Error("clipboard unavailable");
    }
    showToast(msg.toastCopied);
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;opacity:0;pointer-events:none";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      showToast(msg.toastCopied);
    } catch {
      showToast(msg.toastCopyFailed);
    }
  }
}

function closeMenu() {
  document.querySelector(".menu")?.remove();
  document.querySelector(".menu-mask")?.remove();
}

function openRowMenu(id, dateKey, anchorOrPoint, kind = "normal") {
  closeMenu();
  const msg = L();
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
      `<button data-m="copy">${ICONS.copy}<span>${msg.menuCopy}</span></button>` +
      `<button data-m="redit">${ICONS.pencil}<span>${msg.menuEditTitle}</span></button>` +
      `<button data-m="unpin">${ICONS.pinOff}<span>${msg.menuUnpinDaily}</span></button>` +
      `<div class="sep"></div>` +
      `<button class="danger" data-m="rdel">${ICONS.trash}<span>${msg.menuDelete}</span></button>`;
  } else {
    const quickTargets = [
      { key: dateOffsetKey(0), title: msg.today },
      { key: dateOffsetKey(1), title: msg.tomorrow },
      { key: dateOffsetKey(2), title: msg.dayAfterTomorrow },
    ].filter((t) => t.key !== dateKey);

    const curDt = parseIsoDate(dateKey) || toLocalDate();
    const nextWeekKey = formatIsoDate(addDays(curDt, 7));
    const lastWeekKey = formatIsoDate(addDays(curDt, -7));

    menu.innerHTML =
      `<button data-m="copy">${ICONS.copy}<span>${msg.menuCopy}</span></button>` +
      `<button data-m="edit">${ICONS.pencil}<span>${msg.menuEditTitle}</span></button>` +
      `<button data-m="detail">${ICONS.note}<span>${it.detail ? msg.menuEditDetail : msg.menuAddDetail}</span></button>` +
      `<button data-m="pin">${ICONS.repeat}<span>${msg.menuPinDaily}</span></button>` +
      `<div class="sep"></div>` +
      quickTargets
        .map((t) => `<button data-m="move:${t.key}">${ICONS.arrowRight}<span>${msg.menuMoveTo(t.title)}</span></button>`)
        .join("") +
      `<button data-m="move:${nextWeekKey}">${ICONS.arrowRight}<span>${msg.menuMoveNextWeek}</span></button>` +
      `<button data-m="move:${lastWeekKey}">${ICONS.arrowRight}<span>${msg.menuMoveLastWeek}</span></button>` +
      `<div class="sep"></div>` +
      `<button class="danger" data-m="del">${ICONS.trash}<span>${msg.menuDelete}</span></button>`;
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
  const msg = L();
  const overlay = document.createElement("div");
  overlay.className = "overlay";
  overlay.innerHTML = `<div class="settings" style="margin-top:34px;gap:11px">
    <h2>${msg.detailModalTitle(formatShortZh(dateKey))}</h2>
    <div><div style="font-size:11px;color:var(--text-secondary);margin-bottom:4px">${msg.fieldTitle}</div>
    <div class="composer sm"><input id="de-title" value="${esc(it.title)}"/></div></div>
    <div class="set-row" style="gap:8px">
      <div style="flex:1">
        <div style="font-size:11px;color:var(--text-secondary);margin-bottom:4px">${msg.fieldDate}</div>
        <input type="date" id="de-date" class="field-input" value="${esc(dateKey)}"/>
      </div>
      <div style="width:94px">
        <div style="font-size:11px;color:var(--text-secondary);margin-bottom:4px">${msg.fieldTime}</div>
        <input type="time" id="de-time" class="field-input" value="${esc(it.time || "")}"/>
      </div>
    </div>
    <div><div style="font-size:11px;color:var(--text-secondary);margin-bottom:4px">${msg.fieldDetail}</div>
    <div class="memo"><textarea id="de-detail" style="border-top:none">${esc(it.detail)}</textarea></div></div>
    <div class="set-row"><button class="link-btn" data-de="cancel">${msg.cancel}</button>
    <button class="link-btn" style="color:var(--accent);font-weight:600" data-de="save">${msg.saveDetail}</button></div>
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
  document.querySelector(".overlay")?.remove();
  const overlay = document.createElement("div");
  overlay.className = "overlay";
  const s = state.settings;
  const msg = L();
  const curLang = normalizeLang(s.language);
  const bgHex = s.customBg ? rgbToHex(s.customBg) : "#dceaff";
  const shortcutText = navigator.platform.includes("Mac") ? "⌘⇧Space" : "Ctrl+Shift+Space";
  overlay.innerHTML = `<div class="settings">
    <h2>${msg.settingsTitle}</h2>
    <div>
      <div style="font-size:13px;font-weight:500;margin-bottom:6px">${msg.setLanguage}</div>
      <div class="seg-control">
        ${SUPPORTED_LANGS.map((code) => `<button class="${curLang === code ? "on" : ""}" data-lang="${code}">${LANG_LABELS[code]}</button>`).join("")}
      </div>
    </div>
    <div class="set-row"><span>${msg.setAlwaysOnTop}</span><div class="switch ${s.alwaysOnTop ? "on" : ""}" data-s="alwaysOnTop"></div></div>
    ${isWindows ? `<div class="set-row"><span>${msg.setDesktopMode}</span><div class="switch ${s.showOnDesktop ? "on" : ""}" data-s="showOnDesktop"></div></div>` : ""}
    <div class="set-row"><span>${msg.setClickThrough}</span><div class="switch ${s.clickThrough ? "on" : ""}" data-s="clickThrough"></div></div>
    <div class="set-row"><span>${msg.setAutostart}</span><div class="switch" id="autostart-sw" data-s="autostart"></div></div>
    <div class="set-row"><span>${msg.setMemoEnabled}</span><div class="switch ${s.memoEnabled ? "on" : ""}" data-s="memoEnabled"></div></div>
    <div class="mcp-box">
      <div class="set-row"><span>${msg.setMcpTitle}</span><div class="switch ${s.mcpEnabled ? "on" : ""}" data-s="mcpEnabled"></div></div>
      <div class="mcp-row">
        <span style="font-size:12px;color:var(--text-secondary)">${msg.setMcpPort}</span>
        <div style="display:flex;align-items:center;gap:6px">
          <input type="number" id="mcp-port" class="port-input" min="1024" max="65535" value="${s.mcpPort || DEFAULT_MCP_PORT}"/>
          <button class="mini-btn" data-s="applyMcpPort">${msg.setMcpApply}</button>
          <button class="mini-btn" id="mcp-copy-btn" data-s="copyMcpUrl">${msg.setMcpCopy}</button>
        </div>
      </div>
      <div class="mcp-status" id="mcp-status-text">${msg.mcpChecking}</div>
    </div>
    <div>
      <div style="font-size:13px;font-weight:500;margin-bottom:6px">${msg.setAppearance}</div>
      <div class="seg-control">
        <button class="${s.appearance === "system" ? "on" : ""}" data-ap="system">${msg.themeSystem}</button>
        <button class="${s.appearance === "light" ? "on" : ""}" data-ap="light">${msg.themeLight}</button>
        <button class="${s.appearance === "dark" ? "on" : ""}" data-ap="dark">${msg.themeDark}</button>
      </div>
    </div>
    <div class="set-row"><span>${msg.setBgColor}</span>
      <div style="display:flex;align-items:center;gap:8px">
        <input type="color" id="bg-color" value="${bgHex}"/>
        <button class="link-btn" data-s="resetBg" ${s.customBg ? "" : 'style="opacity:.45"'}>${msg.resetDefault}</button>
      </div>
    </div>
    <div>
      <div class="set-row"><span>${msg.setOpacity}</span><span style="color:var(--text-secondary)">${Math.round(s.opacity * 100)}%</span></div>
      <input type="range" id="op-range" min="0.2" max="0.95" step="0.01" value="${s.opacity}"/>
    </div>
    <div class="set-row" style="gap:8px">
      <button class="data-btn" data-s="export">${ICONS.download}<span>${msg.exportBackup}</span></button>
      <button class="data-btn" data-s="import">${ICONS.upload}<span>${msg.importBackup}</span></button>
    </div>
    <div style="font-size:11px;color:var(--text-secondary);line-height:1.6">
      ${msg.tipsHtml(shortcutText)}
    </div>
    <div class="set-row" style="justify-content:flex-end"><button class="link-btn" data-s="close">${msg.done}</button></div>
  </div>`;
  document.body.appendChild(overlay);

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) {
      overlay.remove();
      return;
    }
    const langBtn = e.target.closest("[data-lang]");
    if (langBtn) {
      state.settings.language = normalizeLang(langBtn.dataset.lang);
      save();
      render();
      openSettings();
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
          if (st) st.textContent = L().mcpPortInvalid;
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
              btn.textContent = L().setMcpCopied;
              setTimeout(() => {
                btn.textContent = L().setMcpCopy;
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
  const msg = L();
  if (!info) {
    el.textContent = msg.mcpDesktopOnly;
    el.className = "mcp-status";
    return;
  }
  if (info.lastError) {
    el.textContent = msg.mcpFailed(info.lastError);
    el.className = "mcp-status err";
  } else if (info.running) {
    el.textContent = msg.mcpRunning(info.url);
    el.className = "mcp-status ok";
    el.title = msg.mcpDataPathTip(info.dataPath);
  } else {
    el.textContent = msg.mcpStopped;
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
          title: L().notifyTitle,
          body: `${it.time}　${it.title}`,
        })
      );
    }
  }
}

/* ---------------- 窗口尺寸 / 折叠为悬浮球 / 缩放 ---------------- */

async function setCollapsed(next) {
  if (collapseBusy || isCollapsed === next) return;
  collapseBusy = true;
  try {
    closeMenu();
    document.querySelector(".overlay")?.remove();
    if (next) {
      isCollapsed = true;
      document.documentElement.classList.add("collapsed");
      render();
      if (TAURI?.core?.invoke) {
        await TAURI.core.invoke("set_collapsed", { collapsed: true });
      }
    } else {
      if (TAURI?.core?.invoke) {
        await TAURI.core.invoke("set_collapsed", { collapsed: false });
      }
      isCollapsed = false;
      document.documentElement.classList.remove("collapsed");
      updateCompact();
      render();
    }
  } catch (err) {
    console.error("Failed to toggle collapsed state", err);
    isCollapsed = !next;
    document.documentElement.classList.toggle("collapsed", isCollapsed);
    render();
  } finally {
    collapseBusy = false;
  }
}

function bindOrbInteractions() {
  const orb = document.getElementById("float-orb");
  if (!orb) return;
  let pointerDown = false;
  let moved = false;
  let startX = 0;
  let startY = 0;

  const onMove = (e) => {
    if (!pointerDown || moved) return;
    if (Math.hypot(e.clientX - startX, e.clientY - startY) >= 4) {
      moved = true;
      cleanup();
      appWindow?.startDragging().catch(() => {});
    }
  };
  const onUp = () => {
    const shouldExpand = pointerDown && !moved;
    cleanup();
    if (shouldExpand) setCollapsed(false);
  };
  const cleanup = () => {
    pointerDown = false;
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", onUp);
  };

  orb.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    pointerDown = true;
    moved = false;
    startX = e.clientX;
    startY = e.clientY;
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  });
}

function expandWindow() {
  if (isCollapsed) {
    setCollapsed(false);
    return;
  }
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
  if (isCollapsed) return;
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

TAURI?.event?.listen?.("quick-capture", async () => {
  closeMenu();
  document.querySelector(".overlay")?.remove();
  if (isCollapsed) await setCollapsed(false);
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
