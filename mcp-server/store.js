import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const APP_IDENTIFIER = "com.gaopengfei.floating-todo";
export const DEFAULT_MCP_PORT = 21789;
export const DAYS = ["today", "tomorrow", "dayAfterTomorrow"];

export function resolveDataPath(explicitPath) {
  const custom = explicitPath || process.env.FLOATING_TODO_DATA_PATH;
  if (custom && custom.trim()) {
    return path.resolve(custom.trim());
  }
  const platform = process.platform;
  if (platform === "win32") {
    const appData =
      process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
    return path.join(appData, APP_IDENTIFIER, "data.json");
  }
  if (platform === "darwin") {
    return path.join(
      os.homedir(),
      "Library",
      "Application Support",
      APP_IDENTIFIER,
      "data.json"
    );
  }
  const xdg =
    process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share");
  return path.join(xdg, APP_IDENTIFIER, "data.json");
}

const pad = (n) => String(n).padStart(2, "0");

export function toLocalDate(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function formatIsoDate(d = new Date()) {
  const x = toLocalDate(d);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

export function todayIso(now = new Date()) {
  return formatIsoDate(now);
}

export function addDays(d, delta) {
  const x = toLocalDate(d);
  x.setDate(x.getDate() + delta);
  return x;
}

export function addMonths(d, delta) {
  return new Date(d.getFullYear(), d.getMonth() + delta, 1);
}

export function parseDateStr(raw) {
  if (!raw || typeof raw !== "string") return null;
  const s = raw.trim();
  const m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const da = Number(m[3]);
  const dt = new Date(y, mo - 1, da);
  if (
    dt.getFullYear() !== y ||
    dt.getMonth() !== mo - 1 ||
    dt.getDate() !== da
  ) {
    return null;
  }
  return dt;
}

export function dayDeltaDate(a, b) {
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86400000);
}

export function sameDateStr(raw, targetDate) {
  const parsed = parseDateStr(raw);
  return parsed ? dayDeltaDate(parsed, targetDate) === 0 : false;
}

export function weekdayFromMonday(d) {
  return (d.getDay() + 6) % 7; // Mon=0 .. Sun=6
}

export function weekdayZh(d) {
  return ["周一", "周二", "周三", "周四", "周五", "周六", "周日"][
    weekdayFromMonday(d)
  ];
}

export function weekRangeFor(d) {
  const start = addDays(d, -weekdayFromMonday(d));
  const end = addDays(start, 6);
  return { start, end };
}

export function monthRangeFor(year, month) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error(`Invalid year/month: ${year}-${month}`);
  }
  const start = new Date(year, month - 1, 1);
  const end = new Date(year, month, 0);
  return { start, end };
}

export function resolveDateInput(raw, baseToday = toLocalDate()) {
  const s = String(raw || "").trim();
  if (s === "today" || s === "今天" || s === "今日") return toLocalDate(baseToday);
  if (s === "tomorrow" || s === "明天") return addDays(baseToday, 1);
  if (s === "dayAfterTomorrow" || s === "day_after_tomorrow" || s === "后天") {
    return addDays(baseToday, 2);
  }
  if (s === "大后天") return addDays(baseToday, 3);
  const parsed = parseDateStr(s);
  if (parsed) return parsed;
  throw new Error(
    `Invalid date/day '${raw}'. Expected YYYY-MM-DD or one of: today, tomorrow, dayAfterTomorrow`
  );
}

export function dateToLegacyDay(date, baseToday = toLocalDate()) {
  const delta = dayDeltaDate(baseToday, date);
  if (delta === 0) return "today";
  if (delta === 1) return "tomorrow";
  if (delta === 2) return "dayAfterTomorrow";
  return null;
}

export function parseTime(s) {
  let m = s.match(/(\d{1,2}):(\d{2})/);
  if (m) {
    return {
      time: pad(Math.min(23, +m[1])) + ":" + pad(Math.min(59, +m[2])),
      match: m[0],
    };
  }
  m = s.match(
    /(上午|早上|凌晨|下午|晚上|中午)?\s*(\d{1,2})\s*点\s*(半|\d{1,2})?\s*分?/
  );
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

export function normalizeTime(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const hhmm = s.match(/^(\d{1,2}):(\d{1,2})$/);
  if (hhmm) {
    const h = Number(hhmm[1]);
    const m = Number(hhmm[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${pad(h)}:${pad(m)}`;
    }
  }
  const parsed = parseTime(s);
  if (parsed) return parsed.time;
  throw new Error(
    `Invalid time '${raw}'. Expected HH:MM (e.g. 15:00) or Chinese time (e.g. 下午3点半)`
  );
}

const WEEKDAY_CHAR = { 一: 0, 二: 1, 三: 2, 四: 3, 五: 4, 六: 5, 日: 6, 天: 6 };

function stripLeadingDate(text, baseToday) {
  const s = text.trimStart();

  let m = s.match(/^(大后天|今天|今日|明天|后天)\s*/);
  if (m) {
    const map = { 今天: 0, 今日: 0, 明天: 1, 后天: 2, 大后天: 3 };
    return { date: addDays(baseToday, map[m[1]]), rest: s.slice(m[0].length) };
  }

  m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})\s*/);
  if (m) {
    const dt = parseDateStr(`${m[1]}-${m[2]}-${m[3]}`);
    if (dt) return { date: dt, rest: s.slice(m[0].length) };
  }

  m = s.match(/^(\d{1,2})月(\d{1,2})[日号]\s*/);
  if (m) {
    let y = baseToday.getFullYear();
    const mo = Number(m[1]);
    const da = Number(m[2]);
    let candidate = parseDateStr(`${y}-${mo}-${da}`);
    if (candidate) {
      if (dayDeltaDate(candidate, baseToday) > 180) {
        const nextY = parseDateStr(`${y + 1}-${mo}-${da}`);
        if (nextY) candidate = nextY;
      }
      return { date: candidate, rest: s.slice(m[0].length) };
    }
  }

  m = s.match(/^(下星期|本星期|星期|下周|本周|周)([一二三四五六日天])\s*/);
  if (m) {
    const prefix = m[1];
    const wd = WEEKDAY_CHAR[m[2]];
    const weekShift = prefix.startsWith("下") ? 1 : 0;
    const { start: monday } = weekRangeFor(baseToday);
    let target = addDays(monday, weekShift * 7 + wd);
    if ((prefix === "周" || prefix === "星期") && dayDeltaDate(baseToday, target) < 0) {
      target = addDays(target, 7);
    }
    return { date: target, rest: s.slice(m[0].length) };
  }

  return null;
}

export function parseQuickInput(
  text,
  defaultDate = toLocalDate(),
  baseToday = toLocalDate()
) {
  const def =
    typeof defaultDate === "string"
      ? resolveDateInput(defaultDate, baseToday)
      : toLocalDate(defaultDate);
  const trimmed = String(text || "").trim();
  const stripped = stripLeadingDate(trimmed, baseToday);
  let date = stripped ? stripped.date : def;
  let title = stripped ? stripped.rest : trimmed;

  let time = null;
  const t = parseTime(title);
  if (t) {
    time = t.time;
    title = title.replace(t.match, " ").replace(/\s+/g, " ").trim();
  }
  const dateKey = formatIsoDate(date);
  return {
    date: dateKey,
    day: dateToLegacyDay(date, baseToday) || dateKey,
    time,
    title: title.trim(),
  };
}

export function defaultState(now = new Date()) {
  const today = formatIsoDate(now);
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

const stableSort = (arr) => [
  ...arr.filter((i) => !i.completed),
  ...arr.filter((i) => i.completed),
];

export function normalizeAndSyncState(state, now = new Date()) {
  const baseToday = toLocalDate(now);
  const todayKey = formatIsoDate(baseToday);

  if (!state.itemsByDate || typeof state.itemsByDate !== "object") {
    state.itemsByDate = {};
  }

  const hasDateBuckets = Object.values(state.itemsByDate).some(
    (arr) => Array.isArray(arr) && arr.length > 0
  );
  const legacyHasItems =
    state.itemsByDay &&
    DAYS.some(
      (d) => Array.isArray(state.itemsByDay[d]) && state.itemsByDay[d].length > 0
    );

  // Migrate legacy itemsByDay -> itemsByDate
  if (!hasDateBuckets && legacyHasItems) {
    const anchor = parseDateStr(state.lastActiveDate) || baseToday;
    const offsets = { today: 0, tomorrow: 1, dayAfterTomorrow: 2 };
    for (const d of DAYS) {
      const list = Array.isArray(state.itemsByDay[d]) ? state.itemsByDay[d] : [];
      if (list.length > 0) {
        const key = formatIsoDate(addDays(anchor, offsets[d]));
        state.itemsByDate[key] = [...(state.itemsByDate[key] || []), ...list];
      }
    }
  }

  // Canonicalize keys & prune empty buckets
  const sortedEntries = {};
  for (const [rawKey, items] of Object.entries(state.itemsByDate)) {
    if (!Array.isArray(items) || items.length === 0) continue;
    const dt = parseDateStr(rawKey);
    const key = dt ? formatIsoDate(dt) : rawKey;
    sortedEntries[key] = [...(sortedEntries[key] || []), ...items];
  }
  const ordered = {};
  for (const k of Object.keys(sortedEntries).sort()) {
    ordered[k] = sortedEntries[k];
  }
  state.itemsByDate = ordered;

  if (!["day", "week", "month"].includes(state.viewMode)) {
    state.viewMode = "day";
  }
  const selDt = parseDateStr(state.selectedDate) || baseToday;
  state.selectedDate = formatIsoDate(selDt);
  const legacySel = dateToLegacyDay(selDt, baseToday);
  if (legacySel) state.selectedDay = legacySel;

  const lastDt = parseDateStr(state.lastActiveDate) || baseToday;
  state.lastActiveDate = formatIsoDate(lastDt);

  // Mirror legacy itemsByDay
  const d0 = todayKey;
  const d1 = formatIsoDate(addDays(baseToday, 1));
  const d2 = formatIsoDate(addDays(baseToday, 2));
  state.itemsByDay = {
    today: [...(state.itemsByDate[d0] || [])],
    tomorrow: [...(state.itemsByDate[d1] || [])],
    dayAfterTomorrow: [...(state.itemsByDate[d2] || [])],
  };

  return state;
}

export function mergeState(raw, now = new Date()) {
  const base = defaultState(now);
  if (!raw || typeof raw !== "object") return base;
  const merged = {
    ...base,
    ...raw,
    itemsByDate:
      raw.itemsByDate && typeof raw.itemsByDate === "object"
        ? { ...raw.itemsByDate }
        : {},
    itemsByDay: {
      ...base.itemsByDay,
      ...(raw.itemsByDay || {}),
      today: Array.isArray(raw.itemsByDay?.today) ? raw.itemsByDay.today : [],
      tomorrow: Array.isArray(raw.itemsByDay?.tomorrow) ? raw.itemsByDay.tomorrow : [],
      dayAfterTomorrow: Array.isArray(raw.itemsByDay?.dayAfterTomorrow)
        ? raw.itemsByDay.dayAfterTomorrow
        : [],
    },
    settings: { ...base.settings, ...(raw.settings || {}) },
    memo: { ...base.memo, ...(raw.memo || {}) },
    recurringItems: Array.isArray(raw.recurringItems) ? raw.recurringItems : [],
    lastActiveDate: raw.lastActiveDate || formatIsoDate(now),
  };
  return normalizeAndSyncState(merged, now);
}

export function rollOverIfNeeded(state, now = new Date()) {
  const baseToday = toLocalDate(now);
  normalizeAndSyncState(state, baseToday);

  const lastDate = parseDateStr(state.lastActiveDate) || baseToday;
  const delta = dayDeltaDate(lastDate, baseToday);
  if (delta <= 0) return false;

  const todayKey = formatIsoDate(baseToday);
  const yesterday = addDays(baseToday, -1);

  const overdue = [];
  for (const key of Object.keys(state.itemsByDate)) {
    const dt = parseDateStr(key);
    if (!dt || dayDeltaDate(dt, baseToday) <= 0) continue;
    const list = state.itemsByDate[key] || [];
    const completedKeep = [];
    for (const it of list) {
      if (it.completed) {
        completedKeep.push(it);
      } else {
        overdue.push({ ...it, notified: false });
      }
    }
    if (completedKeep.length > 0) state.itemsByDate[key] = completedKeep;
    else delete state.itemsByDate[key];
  }

  const todayList = (state.itemsByDate[todayKey] || []).map((it) => ({
    ...it,
    notified: false,
  }));
  const mergedToday = stableSort([...todayList, ...overdue]);
  if (mergedToday.length > 0) state.itemsByDate[todayKey] = mergedToday;

  state.recurringItems = state.recurringItems.map((it) => {
    const reset = { ...it, completed: false, notified: false };
    const keepStreak =
      sameDateStr(it.lastDone, yesterday) || sameDateStr(it.lastDone, baseToday);
    if (!keepStreak) reset.streak = 0;
    return reset;
  });

  if (sameDateStr(state.selectedDate, lastDate)) {
    state.selectedDate = todayKey;
    state.selectedDay = "today";
  }
  state.lastActiveDate = todayKey;
  normalizeAndSyncState(state, baseToday);
  return true;
}

function writeAtomic(filePath, content) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(
    dir,
    `.${path.basename(filePath)}.tmp.${process.pid}.${crypto.randomUUID()}`
  );
  fs.writeFileSync(tmpPath, content, "utf8");
  try {
    fs.renameSync(tmpPath, filePath);
  } catch {
    try {
      fs.unlinkSync(tmpPath);
    } catch {}
    fs.writeFileSync(filePath, content, "utf8");
  }
}

export class FileTodoStore {
  constructor(dataPath) {
    this.dataPath = resolveDataPath(dataPath);
  }

  loadState() {
    let state = defaultState();
    let existed = false;
    if (fs.existsSync(this.dataPath)) {
      existed = true;
      const raw = fs.readFileSync(this.dataPath, "utf8");
      state = mergeState(JSON.parse(raw));
    }
    const rolled = rollOverIfNeeded(state);
    if (rolled && existed) {
      this.saveState(state);
    }
    return state;
  }

  saveState(state) {
    normalizeAndSyncState(state);
    writeAtomic(this.dataPath, JSON.stringify(state, null, 2));
  }

  getMcpConfig() {
    try {
      if (fs.existsSync(this.dataPath)) {
        const raw = JSON.parse(fs.readFileSync(this.dataPath, "utf8"));
        const settings = { ...defaultState().settings, ...(raw?.settings || {}) };
        return {
          enabled: !!settings.mcpEnabled,
          port:
            Number.isInteger(settings.mcpPort) && settings.mcpPort >= 1024
              ? settings.mcpPort
              : DEFAULT_MCP_PORT,
        };
      }
    } catch {}
    return { enabled: true, port: DEFAULT_MCP_PORT };
  }

  findTodoDate(state, id, hint) {
    const baseToday = toLocalDate();
    if (hint) {
      try {
        const key = formatIsoDate(resolveDateInput(hint, baseToday));
        if ((state.itemsByDate[key] || []).some((it) => it.id === id)) return key;
      } catch {}
    }
    for (const [key, list] of Object.entries(state.itemsByDate)) {
      if (list.some((it) => it.id === id)) return key;
    }
    return null;
  }

  buildWeekPlan(state, anchorDate, includeCompleted = true) {
    const baseToday = toLocalDate();
    const { start, end } = weekRangeFor(anchorDate);
    const days = [];
    let total = 0;
    let incomplete = 0;

    for (let i = 0; i < 7; i++) {
      const d = addDays(start, i);
      const key = formatIsoDate(d);
      const all = state.itemsByDate[key] || [];
      const dayInc = all.filter((it) => !it.completed).length;
      total += all.length;
      incomplete += dayInc;

      days.push({
        date: key,
        weekday: weekdayZh(d),
        isToday: dayDeltaDate(d, baseToday) === 0,
        total: all.length,
        incomplete: dayInc,
        completed: all.length - dayInc,
        items: includeCompleted ? all : all.filter((it) => !it.completed),
      });
    }

    return {
      today: formatIsoDate(baseToday),
      startDate: formatIsoDate(start),
      endDate: formatIsoDate(end),
      summary: { total, incomplete, completed: total - incomplete },
      days,
    };
  }

  buildMonthPlan(state, year, month, includeCompleted = true) {
    const baseToday = toLocalDate();
    const { start, end } = monthRangeFor(year, month);
    const daysInMonth = dayDeltaDate(start, end) + 1;

    let total = 0;
    let incomplete = 0;
    const activeDays = [];
    const itemsByDate = {};

    for (let i = 0; i < daysInMonth; i++) {
      const d = addDays(start, i);
      const key = formatIsoDate(d);
      const all = state.itemsByDate[key] || [];
      const dayInc = all.filter((it) => !it.completed).length;
      total += all.length;
      incomplete += dayInc;

      if (all.length > 0) {
        const filtered = includeCompleted ? all : all.filter((it) => !it.completed);
        if (filtered.length > 0) itemsByDate[key] = filtered;
        activeDays.push({
          date: key,
          weekday: weekdayZh(d),
          isToday: dayDeltaDate(d, baseToday) === 0,
          total: all.length,
          incomplete: dayInc,
          completed: all.length - dayInc,
        });
      }
    }

    return {
      today: formatIsoDate(baseToday),
      year,
      month,
      startDate: formatIsoDate(start),
      endDate: formatIsoDate(end),
      daysInMonth,
      summary: {
        total,
        incomplete,
        completed: total - incomplete,
        activeDays: activeDays.length,
      },
      activeDays,
      itemsByDate,
    };
  }

  getWeekPlan({ date, weekOffset = 0, includeCompleted = true } = {}) {
    const state = this.loadState();
    const baseToday = toLocalDate();
    const anchor = date ? resolveDateInput(date, baseToday) : baseToday;
    const shifted = addDays(anchor, Number(weekOffset || 0) * 7);
    return this.buildWeekPlan(state, shifted, includeCompleted);
  }

  getMonthPlan({ year, month, monthOffset = 0, includeCompleted = true } = {}) {
    const state = this.loadState();
    const baseToday = toLocalDate();
    const shifted = addMonths(baseToday, Number(monthOffset || 0));
    const targetYear = year !== undefined ? Number(year) : shifted.getFullYear();
    const targetMonth = month !== undefined ? Number(month) : shifted.getMonth() + 1;
    return this.buildMonthPlan(state, targetYear, targetMonth, includeCompleted);
  }

  listTodos({
    day,
    date,
    period,
    startDate,
    endDate,
    includeCompleted = true,
    includeRecurring = true,
  } = {}) {
    const state = this.loadState();
    const baseToday = toLocalDate();
    const attachRecurring = (payload) => {
      if (includeRecurring) {
        payload.recurringItems = includeCompleted
          ? state.recurringItems
          : state.recurringItems.filter((it) => !it.completed);
      }
      return payload;
    };

    if (period) {
      const anchorRaw = date || (day && day !== "all" ? day : null);
      const anchor = anchorRaw ? resolveDateInput(anchorRaw, baseToday) : baseToday;
      if (period === "week") {
        return attachRecurring(this.buildWeekPlan(state, anchor, includeCompleted));
      }
      if (period === "month") {
        return attachRecurring(
          this.buildMonthPlan(
            state,
            anchor.getFullYear(),
            anchor.getMonth() + 1,
            includeCompleted
          )
        );
      }
      if (period === "day") {
        const key = formatIsoDate(anchor);
        const all = state.itemsByDate[key] || [];
        const filtered = includeCompleted ? all : all.filter((it) => !it.completed);
        const inc = all.filter((it) => !it.completed).length;
        return attachRecurring({
          date: key,
          weekday: weekdayZh(anchor),
          itemsByDate: { [key]: filtered },
          summary: { total: all.length, incomplete: inc, completed: all.length - inc },
        });
      }
      throw new Error(`Invalid period '${period}'. Expected day, week, or month`);
    }

    if (startDate || endDate) {
      const start = startDate ? resolveDateInput(startDate, baseToday) : baseToday;
      const end = endDate ? resolveDateInput(endDate, baseToday) : start;
      if (dayDeltaDate(start, end) < 0) {
        throw new Error("endDate must be on or after startDate");
      }
      const itemsByDate = {};
      let total = 0;
      let incomplete = 0;
      for (const [k, list] of Object.entries(state.itemsByDate)) {
        const d = parseDateStr(k);
        if (d && dayDeltaDate(start, d) >= 0 && dayDeltaDate(d, end) >= 0) {
          const inc = list.filter((it) => !it.completed).length;
          total += list.length;
          incomplete += inc;
          const filtered = includeCompleted ? list : list.filter((it) => !it.completed);
          if (filtered.length > 0) itemsByDate[k] = filtered;
        }
      }
      return attachRecurring({
        date: todayIso(),
        startDate: formatIsoDate(start),
        endDate: formatIsoDate(end),
        itemsByDate,
        summary: { total, incomplete, completed: total - incomplete },
      });
    }

    const singleTarget = date || (day && day !== "all" ? day : null);
    const itemsByDate = {};
    const itemsByDay = {};
    const summary = {};

    if (singleTarget) {
      const target = resolveDateInput(singleTarget, baseToday);
      const key = formatIsoDate(target);
      const all = state.itemsByDate[key] || [];
      const filtered = includeCompleted ? all : all.filter((it) => !it.completed);
      const inc = all.filter((it) => !it.completed).length;
      itemsByDate[key] = filtered;
      const stat = { total: all.length, incomplete: inc, completed: all.length - inc };
      const legacy = dateToLegacyDay(target, baseToday);
      if (legacy) {
        itemsByDay[legacy] = filtered;
        summary[legacy] = stat;
      } else {
        summary[key] = stat;
      }
    } else {
      for (const [k, list] of Object.entries(state.itemsByDate)) {
        const filtered = includeCompleted ? list : list.filter((it) => !it.completed);
        if (filtered.length > 0) itemsByDate[k] = filtered;
      }
      for (const [offset, name] of [
        [0, "today"],
        [1, "tomorrow"],
        [2, "dayAfterTomorrow"],
      ]) {
        const key = formatIsoDate(addDays(baseToday, offset));
        const all = state.itemsByDate[key] || [];
        const filtered = includeCompleted ? all : all.filter((it) => !it.completed);
        const inc = all.filter((it) => !it.completed).length;
        itemsByDay[name] = filtered;
        summary[name] = { total: all.length, incomplete: inc, completed: all.length - inc };
      }
    }

    return attachRecurring({
      date: todayIso(),
      itemsByDate,
      itemsByDay,
      summary,
    });
  }

  addTodo({ title, quickInput, date, day, time, detail } = {}) {
    const state = this.loadState();
    const baseToday = toLocalDate();
    const explicitTarget = date || day;
    const explicitDate = explicitTarget
      ? resolveDateInput(explicitTarget, baseToday)
      : null;
    const explicitTime = time !== undefined ? normalizeTime(time) : null;

    let finalDateKey;
    let finalTime;
    let finalTitle;

    if (typeof quickInput === "string" && quickInput.trim()) {
      const parsed = parseQuickInput(quickInput, explicitDate || baseToday, baseToday);
      finalDateKey = explicitDate ? formatIsoDate(explicitDate) : parsed.date;
      finalTime = explicitTime || parsed.time;
      finalTitle =
        typeof title === "string" && title.trim() ? title.trim() : parsed.title;
    } else {
      if (typeof title !== "string" || !title.trim()) {
        throw new Error("Either 'title' or 'quickInput' must be non-empty");
      }
      finalDateKey = formatIsoDate(explicitDate || baseToday);
      finalTime = explicitTime;
      finalTitle = title.trim();
    }

    if (!finalTitle) throw new Error("Todo title cannot be empty");

    const item = {
      id: crypto.randomUUID(),
      title: finalTitle,
      detail: typeof detail === "string" ? detail.trim() : "",
      time: finalTime,
      completed: false,
      notified: false,
      createdAt: Date.now(),
    };
    const list = state.itemsByDate[finalDateKey] || [];
    list.unshift(item);
    state.itemsByDate[finalDateKey] = stableSort(list);
    this.saveState(state);
    const legacy = dateToLegacyDay(parseDateStr(finalDateKey), baseToday);
    return { date: finalDateKey, day: legacy || finalDateKey, item };
  }

  updateTodo({ id, date, day, title, detail, time } = {}) {
    if (!id) throw new Error("Missing required argument: id");
    const state = this.loadState();
    const baseToday = toLocalDate();
    const resolvedKey = this.findTodoDate(state, id, date || day);
    if (!resolvedKey) throw new Error(`Todo '${id}' not found`);

    const item = state.itemsByDate[resolvedKey].find((it) => it.id === id);
    if (title !== undefined) {
      const trimmed = String(title).trim();
      if (!trimmed) throw new Error("Todo title cannot be empty");
      item.title = trimmed;
    }
    if (detail !== undefined) item.detail = String(detail).trim();
    if (time !== undefined) {
      const nt = normalizeTime(time);
      if (item.time !== nt) {
        item.time = nt;
        item.notified = false;
      }
    }
    this.saveState(state);
    const legacy = dateToLegacyDay(parseDateStr(resolvedKey), baseToday);
    return { date: resolvedKey, day: legacy || resolvedKey, item };
  }

  setTodoCompleted({ id, date, day, completed } = {}) {
    if (!id) throw new Error("Missing required argument: id");
    const state = this.loadState();
    const baseToday = toLocalDate();
    const resolvedKey = this.findTodoDate(state, id, date || day);
    if (!resolvedKey) throw new Error(`Todo '${id}' not found`);

    const arr = state.itemsByDate[resolvedKey];
    const item = arr.find((it) => it.id === id);
    item.completed = completed !== undefined ? !!completed : !item.completed;
    if (item.completed) item.notified = true;
    state.itemsByDate[resolvedKey] = stableSort(arr);
    this.saveState(state);
    const legacy = dateToLegacyDay(parseDateStr(resolvedKey), baseToday);
    return { date: resolvedKey, day: legacy || resolvedKey, item };
  }

  moveTodo({ id, fromDate, fromDay, toDate, toDay } = {}) {
    if (!id) throw new Error("Missing required argument: id");
    const targetRaw = toDate || toDay;
    if (!targetRaw) throw new Error("Missing required argument: toDate or toDay");
    const state = this.loadState();
    const baseToday = toLocalDate();
    const targetDate = resolveDateInput(targetRaw, baseToday);
    const targetKey = formatIsoDate(targetDate);
    const sourceKey = this.findTodoDate(state, id, fromDate || fromDay);
    if (!sourceKey) throw new Error(`Todo '${id}' not found`);

    if (sourceKey === targetKey) {
      const item = state.itemsByDate[sourceKey].find((it) => it.id === id);
      const legacy = dateToLegacyDay(targetDate, baseToday);
      return { fromDate: sourceKey, toDate: targetKey, toDay: legacy || targetKey, item };
    }

    const srcArr = state.itemsByDate[sourceKey];
    const idx = srcArr.findIndex((it) => it.id === id);
    const [item] = srcArr.splice(idx, 1);
    item.notified = false;
    const dstArr = state.itemsByDate[targetKey] || [];
    dstArr.unshift(item);
    state.itemsByDate[targetKey] = stableSort(dstArr);
    this.saveState(state);
    const legacy = dateToLegacyDay(targetDate, baseToday);
    return { fromDate: sourceKey, toDate: targetKey, toDay: legacy || targetKey, item };
  }

  deleteTodo({ id, date, day } = {}) {
    if (!id) throw new Error("Missing required argument: id");
    const state = this.loadState();
    const baseToday = toLocalDate();
    const resolvedKey = this.findTodoDate(state, id, date || day);
    if (!resolvedKey) throw new Error(`Todo '${id}' not found`);
    const arr = state.itemsByDate[resolvedKey];
    const idx = arr.findIndex((it) => it.id === id);
    const [deleted] = arr.splice(idx, 1);
    this.saveState(state);
    const legacy = dateToLegacyDay(parseDateStr(resolvedKey), baseToday);
    return { date: resolvedKey, day: legacy || resolvedKey, deleted };
  }

  clearCompletedTodos({ date, day } = {}) {
    const state = this.loadState();
    const baseToday = toLocalDate();
    const target = date || day;
    let removedCount = 0;

    if (!target || target === "all") {
      for (const key of Object.keys(state.itemsByDate)) {
        const before = state.itemsByDate[key].length;
        state.itemsByDate[key] = state.itemsByDate[key].filter((it) => !it.completed);
        removedCount += before - state.itemsByDate[key].length;
      }
    } else {
      const key = formatIsoDate(resolveDateInput(target, baseToday));
      const arr = state.itemsByDate[key] || [];
      const before = arr.length;
      state.itemsByDate[key] = arr.filter((it) => !it.completed);
      removedCount += before - state.itemsByDate[key].length;
    }

    this.saveState(state);
    return { target: target || "all", removedCount };
  }

  listRecurringTodos() {
    const state = this.loadState();
    const total = state.recurringItems.length;
    const completed = state.recurringItems.filter((i) => i.completed).length;
    return {
      date: todayIso(),
      total,
      completed,
      incomplete: total - completed,
      recurringItems: state.recurringItems,
    };
  }

  addRecurringTodo({ title, time, detail } = {}) {
    const raw = String(title || "").trim();
    if (!raw) throw new Error("Recurring todo title cannot be empty");

    const state = this.loadState();
    const explicitTime = time !== undefined ? normalizeTime(time) : null;
    let finalTitle = raw;
    let finalTime = explicitTime;

    if (!finalTime) {
      const parsed = parseTime(raw);
      if (parsed) {
        const cleaned = raw.replace(parsed.match, " ").replace(/\s+/g, " ").trim();
        if (cleaned) {
          finalTitle = cleaned;
          finalTime = parsed.time;
        }
      }
    }

    const item = {
      id: crypto.randomUUID(),
      title: finalTitle,
      detail: typeof detail === "string" ? detail.trim() : "",
      time: finalTime,
      completed: false,
      notified: false,
      streak: 0,
      lastDone: null,
      createdAt: Date.now(),
    };
    state.recurringItems.unshift(item);
    this.saveState(state);
    return { item };
  }

  setRecurringCompleted({ id, completed } = {}) {
    if (!id) throw new Error("Missing required argument: id");
    const state = this.loadState();
    const item = state.recurringItems.find((it) => it.id === id);
    if (!item) throw new Error(`Recurring todo '${id}' not found`);

    const baseToday = toLocalDate();
    const today = formatIsoDate(baseToday);
    const yesterday = addDays(baseToday, -1);
    const yesterdayStr = formatIsoDate(yesterday);
    const target = completed !== undefined ? !!completed : !item.completed;

    if (target && !item.completed) {
      item.completed = true;
      item.notified = true;
      if (sameDateStr(item.lastDone, baseToday)) {
        // already counted today
      } else if (sameDateStr(item.lastDone, yesterday)) {
        item.streak = (item.streak || 0) + 1;
      } else {
        item.streak = 1;
      }
      item.lastDone = today;
    } else if (!target && item.completed) {
      item.completed = false;
      if (sameDateStr(item.lastDone, baseToday)) {
        item.streak = Math.max(0, (item.streak || 0) - 1);
        item.lastDone = item.streak > 0 ? yesterdayStr : null;
      }
    }

    state.recurringItems = stableSort(state.recurringItems);
    this.saveState(state);
    return { item };
  }

  updateRecurringTodo({ id, title, detail, time } = {}) {
    if (!id) throw new Error("Missing required argument: id");
    const state = this.loadState();
    const item = state.recurringItems.find((it) => it.id === id);
    if (!item) throw new Error(`Recurring todo '${id}' not found`);

    if (title !== undefined) {
      const trimmed = String(title).trim();
      if (!trimmed) throw new Error("Recurring todo title cannot be empty");
      item.title = trimmed;
    }
    if (detail !== undefined) item.detail = String(detail).trim();
    if (time !== undefined) {
      const nt = normalizeTime(time);
      if (item.time !== nt) {
        item.time = nt;
        item.notified = false;
      }
    }
    this.saveState(state);
    return { item };
  }

  deleteRecurringTodo({ id } = {}) {
    if (!id) throw new Error("Missing required argument: id");
    const state = this.loadState();
    const idx = state.recurringItems.findIndex((it) => it.id === id);
    if (idx < 0) throw new Error(`Recurring todo '${id}' not found`);
    const [deleted] = state.recurringItems.splice(idx, 1);
    this.saveState(state);
    return { deleted };
  }

  pinTodoAsRecurring({ id, date, day } = {}) {
    if (!id) throw new Error("Missing required argument: id");
    const state = this.loadState();
    const resolvedKey = this.findTodoDate(state, id, date || day);
    if (!resolvedKey) throw new Error(`Todo '${id}' not found`);
    const arr = state.itemsByDate[resolvedKey];
    const idx = arr.findIndex((it) => it.id === id);
    const [todo] = arr.splice(idx, 1);
    const item = {
      id: todo.id,
      title: todo.title,
      detail: todo.detail || "",
      time: todo.time || null,
      completed: false,
      notified: false,
      streak: 0,
      lastDone: null,
      createdAt: todo.createdAt || Date.now(),
    };
    state.recurringItems.unshift(item);
    this.saveState(state);
    return { item };
  }

  unpinRecurringTodo({ id } = {}) {
    if (!id) throw new Error("Missing required argument: id");
    const state = this.loadState();
    const idx = state.recurringItems.findIndex((it) => it.id === id);
    if (idx < 0) throw new Error(`Recurring todo '${id}' not found`);
    const [rec] = state.recurringItems.splice(idx, 1);
    const item = {
      id: rec.id,
      title: rec.title,
      detail: rec.detail || "",
      time: rec.time || null,
      completed: !!rec.completed,
      notified: !!rec.notified,
      createdAt: rec.createdAt || Date.now(),
    };
    const todayKey = todayIso();
    const arr = state.itemsByDate[todayKey] || [];
    arr.unshift(item);
    state.itemsByDate[todayKey] = stableSort(arr);
    this.saveState(state);
    return { date: todayKey, day: "today", item };
  }

  getMemo() {
    const state = this.loadState();
    return {
      text: state.memo.text,
      expanded: state.memo.expanded,
      memoEnabled: state.settings.memoEnabled,
    };
  }

  updateMemo({ text, mode = "replace", enableMemo } = {}) {
    if (text === undefined || text === null) {
      throw new Error("Missing required argument: text");
    }
    const state = this.loadState();
    const val = String(text);
    if (mode === "replace") {
      state.memo.text = val;
    } else if (mode === "append") {
      if (!state.memo.text) {
        state.memo.text = val;
      } else {
        const sep =
          !state.memo.text.endsWith("\n") && !val.startsWith("\n") ? "\n" : "";
        state.memo.text = `${state.memo.text}${sep}${val}`;
      }
    } else {
      throw new Error(`Invalid memo mode '${mode}'. Expected 'replace' or 'append'`);
    }
    if (enableMemo !== undefined) {
      state.settings.memoEnabled = !!enableMemo;
      if (state.settings.memoEnabled) state.memo.expanded = true;
    }
    this.saveState(state);
    return { memo: state.memo, memoEnabled: state.settings.memoEnabled };
  }
}
