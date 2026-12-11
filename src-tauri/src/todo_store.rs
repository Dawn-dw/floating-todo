use chrono::{Datelike, Duration, Local, NaiveDate};
use serde::{Deserialize, Serialize};
use std::collections::hash_map::DefaultHasher;
use std::collections::BTreeMap;
use std::fs;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use uuid::Uuid;

pub const DEFAULT_MCP_PORT: u16 = 21789;

fn default_true() -> bool {
    true
}
fn default_opacity() -> f64 {
    0.78
}
fn default_appearance() -> String {
    "system".to_string()
}
fn default_language() -> String {
    "zh-CN".to_string()
}
fn default_selected_day() -> String {
    "today".to_string()
}
fn default_view_mode() -> String {
    "day".to_string()
}
fn default_mcp_port() -> u16 {
    DEFAULT_MCP_PORT
}
fn now_millis() -> i64 {
    Local::now().timestamp_millis()
}

pub fn today_date() -> NaiveDate {
    Local::now().date_naive()
}

/// Canonical zero-padded ISO date string: `YYYY-MM-DD`.
pub fn format_iso_date(date: NaiveDate) -> String {
    date.format("%Y-%m-%d").to_string()
}

pub fn today_iso() -> String {
    format_iso_date(today_date())
}

pub fn parse_date_str(s: &str) -> Option<NaiveDate> {
    let trimmed = s.trim();
    let sep = if trimmed.contains('-') {
        '-'
    } else if trimmed.contains('/') {
        '/'
    } else {
        return None;
    };
    let parts: Vec<&str> = trimmed.split(sep).collect();
    if parts.len() != 3 {
        return None;
    }
    let y: i32 = parts[0].parse().ok()?;
    let m: u32 = parts[1].parse().ok()?;
    let d: u32 = parts[2].parse().ok()?;
    NaiveDate::from_ymd_opt(y, m, d)
}

pub fn same_date_str(a: Option<&str>, b: NaiveDate) -> bool {
    a.and_then(parse_date_str).map(|d| d == b).unwrap_or(false)
}

pub fn week_range_for(date: NaiveDate) -> (NaiveDate, NaiveDate) {
    let offset = date.weekday().num_days_from_monday() as i64;
    let start = date - Duration::days(offset);
    let end = start + Duration::days(6);
    (start, end)
}

pub fn month_range_for(year: i32, month: u32) -> Result<(NaiveDate, NaiveDate), String> {
    let start = NaiveDate::from_ymd_opt(year, month, 1)
        .ok_or_else(|| format!("Invalid year/month: {}-{:02}", year, month))?;
    let next_month = if month == 12 {
        NaiveDate::from_ymd_opt(year + 1, 1, 1)
    } else {
        NaiveDate::from_ymd_opt(year, month + 1, 1)
    }
    .ok_or_else(|| "Date overflow".to_string())?;
    Ok((start, next_month - Duration::days(1)))
}

pub fn add_months(date: NaiveDate, delta_months: i32) -> NaiveDate {
    let total = date.year() * 12 + (date.month() as i32 - 1) + delta_months;
    let year = total.div_euclid(12);
    let month = (total.rem_euclid(12) + 1) as u32;
    NaiveDate::from_ymd_opt(year, month, 1).unwrap_or(date)
}

pub fn weekday_zh(date: NaiveDate) -> &'static str {
    match date.weekday().num_days_from_monday() {
        0 => "周一",
        1 => "周二",
        2 => "周三",
        3 => "周四",
        4 => "周五",
        5 => "周六",
        _ => "周日",
    }
}

/// Resolves either a legacy day token (`today`/`tomorrow`/`dayAfterTomorrow`/Chinese) or a `YYYY-MM-DD` date string.
pub fn resolve_date_input(raw: &str, base_today: NaiveDate) -> Result<NaiveDate, String> {
    let trimmed = raw.trim();
    match trimmed {
        "today" | "今天" | "今日" => return Ok(base_today),
        "tomorrow" | "明天" => return Ok(base_today + Duration::days(1)),
        "dayAfterTomorrow" | "day_after_tomorrow" | "后天" => {
            return Ok(base_today + Duration::days(2))
        }
        "大后天" => return Ok(base_today + Duration::days(3)),
        _ => {}
    }
    if let Some(d) = parse_date_str(trimmed) {
        return Ok(d);
    }
    Err(format!(
        "Invalid date/day '{}'. Expected YYYY-MM-DD or one of: today, tomorrow, dayAfterTomorrow",
        raw
    ))
}

pub fn date_to_legacy_day(date: NaiveDate, base_today: NaiveDate) -> Option<&'static str> {
    match (date - base_today).num_days() {
        0 => Some("today"),
        1 => Some("tomorrow"),
        2 => Some("dayAfterTomorrow"),
        _ => None,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TodoItem {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub detail: String,
    #[serde(default)]
    pub time: Option<String>,
    #[serde(default)]
    pub completed: bool,
    #[serde(default)]
    pub notified: bool,
    #[serde(default = "now_millis")]
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RecurringItem {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub detail: String,
    #[serde(default)]
    pub time: Option<String>,
    #[serde(default)]
    pub completed: bool,
    #[serde(default)]
    pub notified: bool,
    #[serde(default)]
    pub streak: u32,
    #[serde(default)]
    pub last_done: Option<String>,
    #[serde(default = "now_millis")]
    pub created_at: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ItemsByDay {
    #[serde(default)]
    pub today: Vec<TodoItem>,
    #[serde(default)]
    pub tomorrow: Vec<TodoItem>,
    #[serde(default)]
    pub day_after_tomorrow: Vec<TodoItem>,
}

impl ItemsByDay {
    pub fn is_empty(&self) -> bool {
        self.today.is_empty() && self.tomorrow.is_empty() && self.day_after_tomorrow.is_empty()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    #[serde(default = "default_true")]
    pub always_on_top: bool,
    #[serde(default)]
    pub show_on_desktop: bool,
    #[serde(default = "default_opacity")]
    pub opacity: f64,
    #[serde(default = "default_appearance")]
    pub appearance: String,
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default)]
    pub custom_bg: Option<String>,
    #[serde(default)]
    pub memo_enabled: bool,
    #[serde(default)]
    pub click_through: bool,
    #[serde(default = "default_true")]
    pub mcp_enabled: bool,
    #[serde(default = "default_mcp_port")]
    pub mcp_port: u16,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            always_on_top: true,
            show_on_desktop: false,
            opacity: 0.78,
            appearance: "system".to_string(),
            language: "zh-CN".to_string(),
            custom_bg: None,
            memo_enabled: false,
            click_through: false,
            mcp_enabled: true,
            mcp_port: DEFAULT_MCP_PORT,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Memo {
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub expanded: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TodoState {
    #[serde(default = "default_view_mode")]
    pub view_mode: String,
    #[serde(default = "today_iso")]
    pub selected_date: String,
    #[serde(default = "default_selected_day")]
    pub selected_day: String,
    #[serde(default)]
    pub items_by_date: BTreeMap<String, Vec<TodoItem>>,
    #[serde(default)]
    pub items_by_day: ItemsByDay,
    #[serde(default)]
    pub recurring_items: Vec<RecurringItem>,
    #[serde(default)]
    pub settings: Settings,
    #[serde(default)]
    pub memo: Memo,
    #[serde(default = "today_iso")]
    pub last_active_date: String,
}

impl Default for TodoState {
    fn default() -> Self {
        Self {
            view_mode: "day".to_string(),
            selected_date: today_iso(),
            selected_day: "today".to_string(),
            items_by_date: BTreeMap::new(),
            items_by_day: ItemsByDay::default(),
            recurring_items: Vec::new(),
            settings: Settings::default(),
            memo: Memo::default(),
            last_active_date: today_iso(),
        }
    }
}

fn stable_sort_todos(items: &mut Vec<TodoItem>) {
    let mut open = Vec::with_capacity(items.len());
    let mut done = Vec::new();
    for it in items.drain(..) {
        if it.completed {
            done.push(it);
        } else {
            open.push(it);
        }
    }
    open.extend(done);
    *items = open;
}

fn stable_sort_recurring(items: &mut Vec<RecurringItem>) {
    let mut open = Vec::with_capacity(items.len());
    let mut done = Vec::new();
    for it in items.drain(..) {
        if it.completed {
            done.push(it);
        } else {
            open.push(it);
        }
    }
    open.extend(done);
    *items = open;
}

pub fn normalize_time(raw: &str) -> Result<Option<String>, String> {
    let s = raw.trim();
    if s.is_empty() {
        return Ok(None);
    }
    if let Some((hh, mm)) = s.split_once(':') {
        if let (Ok(h), Ok(m)) = (hh.trim().parse::<u32>(), mm.trim().parse::<u32>()) {
            if h <= 23 && m <= 59 {
                return Ok(Some(format!("{:02}:{:02}", h, m)));
            }
        }
    }
    if let Some(parsed) = parse_time_in_text(s) {
        return Ok(Some(parsed.time));
    }
    Err(format!(
        "Invalid time '{}'. Expected HH:MM (e.g. 15:00) or Chinese time (e.g. 下午3点半)",
        raw
    ))
}

#[derive(Debug, Clone, PartialEq)]
pub struct ParsedTime {
    pub time: String,
    pub start: usize,
    pub end: usize,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ParsedQuickInput {
    pub date: NaiveDate,
    pub time: Option<String>,
    pub title: String,
}

fn read_ascii_digits(s: &str, start: usize, max_len: usize) -> Option<(u32, usize)> {
    let bytes = s.as_bytes();
    let mut end = start;
    while end < bytes.len() && end - start < max_len && bytes[end].is_ascii_digit() {
        end += 1;
    }
    if end == start {
        return None;
    }
    let val = s[start..end].parse::<u32>().ok()?;
    Some((val, end))
}

fn skip_spaces(s: &str, mut idx: usize) -> usize {
    while idx < s.len() {
        let ch = s[idx..].chars().next().unwrap();
        if ch.is_whitespace() {
            idx += ch.len_utf8();
        } else {
            break;
        }
    }
    idx
}

/// Parses either `HH:MM` or Chinese time expressions such as `下午3点半`, `晚上8点30分`, `9点`.
pub fn parse_time_in_text(s: &str) -> Option<ParsedTime> {
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i].is_ascii_digit() {
            if let Some((h, after_h)) = read_ascii_digits(s, i, 2) {
                if after_h < bytes.len() && bytes[after_h] == b':' {
                    let m_start = after_h + 1;
                    if m_start + 2 <= bytes.len()
                        && bytes[m_start].is_ascii_digit()
                        && bytes[m_start + 1].is_ascii_digit()
                    {
                        if let Ok(m) = s[m_start..m_start + 2].parse::<u32>() {
                            let hh = h.min(23);
                            let mm = m.min(59);
                            return Some(ParsedTime {
                                time: format!("{:02}:{:02}", hh, mm),
                                start: i,
                                end: m_start + 2,
                            });
                        }
                    }
                }
            }
        }
        i += s[i..].chars().next().map(|c| c.len_utf8()).unwrap_or(1);
    }

    let periods = ["上午", "早上", "凌晨", "下午", "晚上", "中午"];
    let mut pos = 0;
    while pos < s.len() {
        let mut period: Option<&str> = None;
        let mut cursor = pos;

        for p in periods {
            if s[pos..].starts_with(p) {
                period = Some(p);
                cursor = pos + p.len();
                break;
            }
        }

        cursor = skip_spaces(s, cursor);
        if let Some((mut h, after_h)) = read_ascii_digits(s, cursor, 2) {
            let after_sp = skip_spaces(s, after_h);
            if s[after_sp..].starts_with('点') {
                let mut end = after_sp + '点'.len_utf8();
                let after_dian_sp = skip_spaces(s, end);
                let mut mm = 0u32;

                if s[after_dian_sp..].starts_with('半') {
                    mm = 30;
                    end = after_dian_sp + '半'.len_utf8();
                } else if let Some((m_val, after_m)) = read_ascii_digits(s, after_dian_sp, 2) {
                    mm = m_val.min(59);
                    end = after_m;
                }

                let after_min_sp = skip_spaces(s, end);
                if s[after_min_sp..].starts_with('分') {
                    end = after_min_sp + '分'.len_utf8();
                }

                if let Some(p) = period {
                    if (p == "下午" || p == "晚上") && h < 12 {
                        h += 12;
                    } else if p == "中午" && h < 12 {
                        h = 12;
                    } else if (p == "凌晨" || p == "早上" || p == "上午") && h == 12 {
                        h = 0;
                    }
                }

                return Some(ParsedTime {
                    time: format!("{:02}:{:02}", h.min(23), mm),
                    start: pos,
                    end,
                });
            }
        }

        pos += s[pos..].chars().next().map(|c| c.len_utf8()).unwrap_or(1);
    }

    None
}

fn collapse_whitespace(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn parse_weekday_char(ch: char) -> Option<i64> {
    match ch {
        '一' => Some(0),
        '二' => Some(1),
        '三' => Some(2),
        '四' => Some(3),
        '五' => Some(4),
        '六' => Some(5),
        '日' | '天' => Some(6),
        _ => None,
    }
}

/// Strips a leading natural-language date token if present, returning `(resolved_date, remaining_title)`.
fn strip_leading_date(text: &str, base_today: NaiveDate) -> Option<(NaiveDate, String)> {
    let s = text.trim_start();

    // 1. Relative Chinese words
    for (prefix, delta) in [
        ("大后天", 3),
        ("今天", 0),
        ("今日", 0),
        ("明天", 1),
        ("后天", 2),
    ] {
        if let Some(rest) = s.strip_prefix(prefix) {
            return Some((base_today + Duration::days(delta), rest.trim_start().to_string()));
        }
    }

    // 2. Leading YYYY-MM-DD or YYYY/MM/DD
    if let Some((y, after_y)) = read_ascii_digits(s, 0, 4) {
        if after_y == 4 && after_y < s.len() {
            let sep = s.as_bytes()[after_y];
            if sep == b'-' || sep == b'/' {
                if let Some((m, after_m)) = read_ascii_digits(s, after_y + 1, 2) {
                    if after_m < s.len() && s.as_bytes()[after_m] == sep {
                        if let Some((d, after_d)) = read_ascii_digits(s, after_m + 1, 2) {
                            if let Some(dt) = NaiveDate::from_ymd_opt(y as i32, m, d) {
                                return Some((dt, s[after_d..].trim_start().to_string()));
                            }
                        }
                    }
                }
            }
        }
    }

    // 3. Leading M月D日 / M月D号
    if let Some((m, after_m)) = read_ascii_digits(s, 0, 2) {
        if s[after_m..].starts_with('月') {
            let d_start = after_m + '月'.len_utf8();
            if let Some((d, after_d)) = read_ascii_digits(s, d_start, 2) {
                let rest = &s[after_d..];
                let trimmed_rest = rest
                    .strip_prefix('日')
                    .or_else(|| rest.strip_prefix('号'))
                    .unwrap_or(rest);
                if rest.starts_with('日') || rest.starts_with('号') {
                    let mut year = base_today.year();
                    if let Some(mut candidate) = NaiveDate::from_ymd_opt(year, m, d) {
                        if candidate < base_today && (base_today - candidate).num_days() > 180 {
                            year += 1;
                            if let Some(next_y) = NaiveDate::from_ymd_opt(year, m, d) {
                                candidate = next_y;
                            }
                        }
                        return Some((candidate, trimmed_rest.trim_start().to_string()));
                    }
                }
            }
        }
    }

    // 4. Leading 本周X / 下周X / 周X / 星期X / 下星期X / 本星期X
    for (prefix, week_shift) in [
        ("下星期", 1i64),
        ("本星期", 0i64),
        ("星期", 0i64),
        ("下周", 1i64),
        ("本周", 0i64),
        ("周", 0i64),
    ] {
        if let Some(rest) = s.strip_prefix(prefix) {
            if let Some(ch) = rest.chars().next() {
                if let Some(wd_idx) = parse_weekday_char(ch) {
                    let (monday, _) = week_range_for(base_today);
                    let mut target = monday + Duration::days(week_shift * 7 + wd_idx);
                    // Plain "周X"/"星期X" referring to an already-passed day this week rolls to next week
                    if (prefix == "周" || prefix == "星期") && target < base_today {
                        target += Duration::days(7);
                    }
                    let after = &rest[ch.len_utf8()..];
                    return Some((target, after.trim_start().to_string()));
                }
            }
        }
    }

    None
}

/// Natural language quick-input parser supporting relative days, weekdays, calendar dates, and times.
pub fn parse_quick_input_with_base(
    text: &str,
    default_date: NaiveDate,
    base_today: NaiveDate,
) -> ParsedQuickInput {
    let trimmed = text.trim();
    let (date, mut title) = match strip_leading_date(trimmed, base_today) {
        Some((d, rest)) => (d, rest),
        None => (default_date, trimmed.to_string()),
    };

    let mut time = None;
    if let Some(parsed) = parse_time_in_text(&title) {
        time = Some(parsed.time);
        let mut cleaned = String::with_capacity(title.len());
        cleaned.push_str(&title[..parsed.start]);
        cleaned.push(' ');
        cleaned.push_str(&title[parsed.end..]);
        title = collapse_whitespace(&cleaned);
    }

    ParsedQuickInput {
        date,
        time,
        title: title.trim().to_string(),
    }
}

impl TodoState {
    /// Ensures legacy `itemsByDay` snapshots are migrated into `itemsByDate`, keys are normalized to `YYYY-MM-DD`,
    /// empty date buckets are pruned, and `itemsByDay` mirrors today/tomorrow/dayAfterTomorrow.
    pub fn normalize_and_sync(&mut self, base_today: NaiveDate) {
        // 1. Migrate legacy itemsByDay if itemsByDate is empty
        if self.items_by_date.is_empty() && !self.items_by_day.is_empty() {
            let anchor = parse_date_str(&self.last_active_date).unwrap_or(base_today);
            let buckets = [
                (0i64, std::mem::take(&mut self.items_by_day.today)),
                (1i64, std::mem::take(&mut self.items_by_day.tomorrow)),
                (
                    2i64,
                    std::mem::take(&mut self.items_by_day.day_after_tomorrow),
                ),
            ];
            for (offset, items) in buckets {
                if !items.is_empty() {
                    let key = format_iso_date(anchor + Duration::days(offset));
                    self.items_by_date.entry(key).or_default().extend(items);
                }
            }
        }

        // 2. Canonicalize date keys (YYYY-M-D -> YYYY-MM-DD) & prune empty buckets
        let existing = std::mem::take(&mut self.items_by_date);
        for (raw_key, items) in existing {
            if items.is_empty() {
                continue;
            }
            let key = parse_date_str(&raw_key)
                .map(format_iso_date)
                .unwrap_or(raw_key);
            self.items_by_date.entry(key).or_default().extend(items);
        }

        // 3. Canonicalize selected_date / view_mode / last_active_date
        if !matches!(self.view_mode.as_str(), "day" | "week" | "month") {
            self.view_mode = "day".to_string();
        }
        let sel_date = parse_date_str(&self.selected_date).unwrap_or(base_today);
        self.selected_date = format_iso_date(sel_date);
        if let Some(legacy) = date_to_legacy_day(sel_date, base_today) {
            self.selected_day = legacy.to_string();
        }
        let last_act = parse_date_str(&self.last_active_date).unwrap_or(base_today);
        self.last_active_date = format_iso_date(last_act);

        // 4. Mirror today/tomorrow/dayAfterTomorrow into itemsByDay for full backward compatibility
        self.sync_legacy_items_by_day(base_today);
    }

    pub fn sync_legacy_items_by_day(&mut self, base_today: NaiveDate) {
        self.items_by_date.retain(|_, v| !v.is_empty());
        let d0 = format_iso_date(base_today);
        let d1 = format_iso_date(base_today + Duration::days(1));
        let d2 = format_iso_date(base_today + Duration::days(2));
        self.items_by_day.today = self.items_by_date.get(&d0).cloned().unwrap_or_default();
        self.items_by_day.tomorrow = self.items_by_date.get(&d1).cloned().unwrap_or_default();
        self.items_by_day.day_after_tomorrow =
            self.items_by_date.get(&d2).cloned().unwrap_or_default();
    }

    /// Rolls overdue incomplete items forward into today while preserving past completed history on their original dates.
    pub fn roll_over_if_needed_with_base(&mut self, base_today: NaiveDate) -> bool {
        self.normalize_and_sync(base_today);

        let last_date = parse_date_str(&self.last_active_date).unwrap_or(base_today);
        let delta = (base_today - last_date).num_days();
        if delta <= 0 {
            return false;
        }

        let today_key = format_iso_date(base_today);
        let yesterday = base_today - Duration::days(1);

        // Carry overdue incomplete items from past dates (< today) to the bottom of today
        let past_keys: Vec<String> = self
            .items_by_date
            .keys()
            .filter(|k| parse_date_str(k).map(|d| d < base_today).unwrap_or(false))
            .cloned()
            .collect();

        let mut overdue: Vec<TodoItem> = Vec::new();
        for key in past_keys {
            if let Some(items) = self.items_by_date.get_mut(&key) {
                let mut completed_keep = Vec::new();
                for mut it in items.drain(..) {
                    if it.completed {
                        completed_keep.push(it);
                    } else {
                        it.notified = false;
                        overdue.push(it);
                    }
                }
                *items = completed_keep;
            }
        }

        let today_list = self.items_by_date.entry(today_key.clone()).or_default();
        for it in today_list.iter_mut() {
            it.notified = false;
        }
        today_list.extend(overdue);
        stable_sort_todos(today_list);

        // Reset daily recurring items; keep streak only if done yesterday or today
        for it in &mut self.recurring_items {
            it.completed = false;
            it.notified = false;
            let keep_streak = same_date_str(it.last_done.as_deref(), yesterday)
                || same_date_str(it.last_done.as_deref(), base_today);
            if !keep_streak {
                it.streak = 0;
            }
        }

        // Advance selected_date to today if it was tracking the previous active date
        if same_date_str(Some(&self.selected_date), last_date) {
            self.selected_date = today_key.clone();
            self.selected_day = "today".to_string();
        }
        self.last_active_date = today_key;
        self.sync_legacy_items_by_day(base_today);
        true
    }

    pub fn roll_over_if_needed(&mut self) -> bool {
        self.roll_over_if_needed_with_base(today_date())
    }

    pub fn items_for_date(&self, date_key: &str) -> &[TodoItem] {
        self.items_by_date
            .get(date_key)
            .map(|v| v.as_slice())
            .unwrap_or(&[])
    }

    pub fn find_todo_date(&self, id: &str, hint: Option<&str>) -> Option<String> {
        let base_today = today_date();
        if let Some(h) = hint {
            if let Ok(d) = resolve_date_input(h, base_today) {
                let key = format_iso_date(d);
                if self
                    .items_by_date
                    .get(&key)
                    .map(|list| list.iter().any(|it| it.id == id))
                    .unwrap_or(false)
                {
                    return Some(key);
                }
            }
        }
        for (date_key, list) in &self.items_by_date {
            if list.iter().any(|it| it.id == id) {
                return Some(date_key.clone());
            }
        }
        None
    }

    pub fn add_todo(
        &mut self,
        title: Option<&str>,
        quick_input: Option<&str>,
        day_or_date: Option<&str>,
        time: Option<&str>,
        detail: Option<&str>,
    ) -> Result<(String, Option<&'static str>, TodoItem), String> {
        let base_today = today_date();
        let explicit_date = match day_or_date {
            Some(d) => Some(resolve_date_input(d, base_today)?),
            None => None,
        };
        let explicit_time = match time {
            Some(t) => normalize_time(t)?,
            None => None,
        };

        let (final_date, final_time, final_title) = if let Some(qi) = quick_input {
            let parsed = parse_quick_input_with_base(
                qi,
                explicit_date.unwrap_or(base_today),
                base_today,
            );
            let resolved_date = explicit_date.unwrap_or(parsed.date);
            let resolved_time = explicit_time.or(parsed.time);
            let resolved_title = match title.map(str::trim).filter(|s| !s.is_empty()) {
                Some(t) => t.to_string(),
                None => parsed.title,
            };
            (resolved_date, resolved_time, resolved_title)
        } else {
            let raw_title = title
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Either 'title' or 'quickInput' must be non-empty".to_string())?;
            (
                explicit_date.unwrap_or(base_today),
                explicit_time,
                raw_title.to_string(),
            )
        };

        if final_title.trim().is_empty() {
            return Err("Todo title cannot be empty".to_string());
        }

        let item = TodoItem {
            id: Uuid::new_v4().to_string(),
            title: final_title,
            detail: detail.unwrap_or("").trim().to_string(),
            time: final_time,
            completed: false,
            notified: false,
            created_at: now_millis(),
        };

        let date_key = format_iso_date(final_date);
        let list = self.items_by_date.entry(date_key.clone()).or_default();
        list.insert(0, item.clone());
        stable_sort_todos(list);
        self.sync_legacy_items_by_day(base_today);
        Ok((date_key, date_to_legacy_day(final_date, base_today), item))
    }

    pub fn update_todo(
        &mut self,
        id: &str,
        day_or_date: Option<&str>,
        title: Option<&str>,
        detail: Option<&str>,
        time: Option<Option<&str>>,
    ) -> Result<(String, Option<&'static str>, TodoItem), String> {
        let base_today = today_date();
        let resolved_key = self
            .find_todo_date(id, day_or_date)
            .ok_or_else(|| format!("Todo '{}' not found", id))?;

        let new_time = match time {
            Some(Some(t)) => Some(normalize_time(t)?),
            Some(None) => Some(None),
            None => None,
        };

        let list = self.items_by_date.get_mut(&resolved_key).unwrap();
        let item = list
            .iter_mut()
            .find(|it| it.id == id)
            .ok_or_else(|| format!("Todo '{}' not found", id))?;

        if let Some(t) = title {
            let trimmed = t.trim();
            if trimmed.is_empty() {
                return Err("Todo title cannot be empty".to_string());
            }
            item.title = trimmed.to_string();
        }
        if let Some(d) = detail {
            item.detail = d.trim().to_string();
        }
        if let Some(nt) = new_time {
            if item.time != nt {
                item.time = nt;
                item.notified = false;
            }
        }

        let cloned = item.clone();
        self.sync_legacy_items_by_day(base_today);
        let legacy = parse_date_str(&resolved_key).and_then(|d| date_to_legacy_day(d, base_today));
        Ok((resolved_key, legacy, cloned))
    }

    pub fn set_todo_completed(
        &mut self,
        id: &str,
        day_or_date: Option<&str>,
        completed: Option<bool>,
    ) -> Result<(String, Option<&'static str>, TodoItem), String> {
        let base_today = today_date();
        let resolved_key = self
            .find_todo_date(id, day_or_date)
            .ok_or_else(|| format!("Todo '{}' not found", id))?;

        let list = self.items_by_date.get_mut(&resolved_key).unwrap();
        let updated = {
            let item = list
                .iter_mut()
                .find(|it| it.id == id)
                .ok_or_else(|| format!("Todo '{}' not found", id))?;
            item.completed = completed.unwrap_or(!item.completed);
            if item.completed {
                item.notified = true;
            }
            item.clone()
        };
        stable_sort_todos(list);
        self.sync_legacy_items_by_day(base_today);
        let legacy = parse_date_str(&resolved_key).and_then(|d| date_to_legacy_day(d, base_today));
        Ok((resolved_key, legacy, updated))
    }

    pub fn move_todo(
        &mut self,
        id: &str,
        from_hint: Option<&str>,
        to_day_or_date: &str,
    ) -> Result<(String, String, Option<&'static str>, TodoItem), String> {
        let base_today = today_date();
        let target_date = resolve_date_input(to_day_or_date, base_today)?;
        let target_key = format_iso_date(target_date);
        let source_key = self
            .find_todo_date(id, from_hint)
            .ok_or_else(|| format!("Todo '{}' not found", id))?;

        if source_key == target_key {
            let item = self
                .items_by_date
                .get(&source_key)
                .unwrap()
                .iter()
                .find(|it| it.id == id)
                .cloned()
                .unwrap();
            return Ok((
                source_key,
                target_key,
                date_to_legacy_day(target_date, base_today),
                item,
            ));
        }

        let src_list = self.items_by_date.get_mut(&source_key).unwrap();
        let idx = src_list
            .iter()
            .position(|it| it.id == id)
            .ok_or_else(|| format!("Todo '{}' not found", id))?;
        let mut item = src_list.remove(idx);
        item.notified = false;

        let dst_list = self.items_by_date.entry(target_key.clone()).or_default();
        dst_list.insert(0, item.clone());
        stable_sort_todos(dst_list);
        self.sync_legacy_items_by_day(base_today);

        Ok((
            source_key,
            target_key,
            date_to_legacy_day(target_date, base_today),
            item,
        ))
    }

    pub fn delete_todo(
        &mut self,
        id: &str,
        day_or_date: Option<&str>,
    ) -> Result<(String, Option<&'static str>, TodoItem), String> {
        let base_today = today_date();
        let resolved_key = self
            .find_todo_date(id, day_or_date)
            .ok_or_else(|| format!("Todo '{}' not found", id))?;
        let list = self.items_by_date.get_mut(&resolved_key).unwrap();
        let idx = list
            .iter()
            .position(|it| it.id == id)
            .ok_or_else(|| format!("Todo '{}' not found", id))?;
        let removed = list.remove(idx);
        self.sync_legacy_items_by_day(base_today);
        let legacy = parse_date_str(&resolved_key).and_then(|d| date_to_legacy_day(d, base_today));
        Ok((resolved_key, legacy, removed))
    }

    pub fn clear_completed_todos(&mut self, target: Option<&str>) -> Result<usize, String> {
        let base_today = today_date();
        let mut removed = 0usize;
        match target {
            None | Some("all") => {
                for list in self.items_by_date.values_mut() {
                    let before = list.len();
                    list.retain(|it| !it.completed);
                    removed += before - list.len();
                }
            }
            Some(raw) => {
                let d = resolve_date_input(raw, base_today)?;
                let key = format_iso_date(d);
                if let Some(list) = self.items_by_date.get_mut(&key) {
                    let before = list.len();
                    list.retain(|it| !it.completed);
                    removed += before - list.len();
                }
            }
        }
        self.sync_legacy_items_by_day(base_today);
        Ok(removed)
    }

    pub fn add_recurring_todo(
        &mut self,
        title: &str,
        time: Option<&str>,
        detail: Option<&str>,
    ) -> Result<RecurringItem, String> {
        let raw = title.trim();
        if raw.is_empty() {
            return Err("Recurring todo title cannot be empty".to_string());
        }

        let explicit_time = match time {
            Some(t) => normalize_time(t)?,
            None => None,
        };

        let (final_title, final_time) = if explicit_time.is_some() {
            (raw.to_string(), explicit_time)
        } else if let Some(parsed) = parse_time_in_text(raw) {
            let mut cleaned = String::with_capacity(raw.len());
            cleaned.push_str(&raw[..parsed.start]);
            cleaned.push(' ');
            cleaned.push_str(&raw[parsed.end..]);
            let cleaned_title = collapse_whitespace(&cleaned);
            if cleaned_title.is_empty() {
                (raw.to_string(), None)
            } else {
                (cleaned_title, Some(parsed.time))
            }
        } else {
            (raw.to_string(), None)
        };

        let item = RecurringItem {
            id: Uuid::new_v4().to_string(),
            title: final_title,
            detail: detail.unwrap_or("").trim().to_string(),
            time: final_time,
            completed: false,
            notified: false,
            streak: 0,
            last_done: None,
            created_at: now_millis(),
        };
        self.recurring_items.insert(0, item.clone());
        Ok(item)
    }

    pub fn set_recurring_completed(
        &mut self,
        id: &str,
        completed: Option<bool>,
    ) -> Result<RecurringItem, String> {
        let base_today = today_date();
        let today = format_iso_date(base_today);
        let yesterday = base_today - Duration::days(1);
        let yesterday_str = format_iso_date(yesterday);

        let updated = {
            let item = self
                .recurring_items
                .iter_mut()
                .find(|it| it.id == id)
                .ok_or_else(|| format!("Recurring todo '{}' not found", id))?;

            let target = completed.unwrap_or(!item.completed);
            if target && !item.completed {
                item.completed = true;
                item.notified = true;
                if same_date_str(item.last_done.as_deref(), base_today) {
                    // Already counted today
                } else if same_date_str(item.last_done.as_deref(), yesterday) {
                    item.streak += 1;
                } else {
                    item.streak = 1;
                }
                item.last_done = Some(today);
            } else if !target && item.completed {
                item.completed = false;
                if same_date_str(item.last_done.as_deref(), base_today) {
                    item.streak = item.streak.saturating_sub(1);
                    item.last_done = if item.streak > 0 {
                        Some(yesterday_str)
                    } else {
                        None
                    };
                }
            }
            item.clone()
        };

        stable_sort_recurring(&mut self.recurring_items);
        Ok(updated)
    }

    pub fn update_recurring_todo(
        &mut self,
        id: &str,
        title: Option<&str>,
        detail: Option<&str>,
        time: Option<Option<&str>>,
    ) -> Result<RecurringItem, String> {
        let new_time = match time {
            Some(Some(t)) => Some(normalize_time(t)?),
            Some(None) => Some(None),
            None => None,
        };

        let item = self
            .recurring_items
            .iter_mut()
            .find(|it| it.id == id)
            .ok_or_else(|| format!("Recurring todo '{}' not found", id))?;

        if let Some(t) = title {
            let trimmed = t.trim();
            if trimmed.is_empty() {
                return Err("Recurring todo title cannot be empty".to_string());
            }
            item.title = trimmed.to_string();
        }
        if let Some(d) = detail {
            item.detail = d.trim().to_string();
        }
        if let Some(nt) = new_time {
            if item.time != nt {
                item.time = nt;
                item.notified = false;
            }
        }

        Ok(item.clone())
    }

    pub fn delete_recurring_todo(&mut self, id: &str) -> Result<RecurringItem, String> {
        let idx = self
            .recurring_items
            .iter()
            .position(|it| it.id == id)
            .ok_or_else(|| format!("Recurring todo '{}' not found", id))?;
        Ok(self.recurring_items.remove(idx))
    }

    pub fn pin_todo_as_recurring(
        &mut self,
        id: &str,
        day_or_date: Option<&str>,
    ) -> Result<RecurringItem, String> {
        let (_, _, todo) = self.delete_todo(id, day_or_date)?;
        let item = RecurringItem {
            id: todo.id,
            title: todo.title,
            detail: todo.detail,
            time: todo.time,
            completed: false,
            notified: false,
            streak: 0,
            last_done: None,
            created_at: todo.created_at,
        };
        self.recurring_items.insert(0, item.clone());
        Ok(item)
    }

    pub fn unpin_recurring_todo(&mut self, id: &str) -> Result<(String, TodoItem), String> {
        let base_today = today_date();
        let rec = self.delete_recurring_todo(id)?;
        let item = TodoItem {
            id: rec.id,
            title: rec.title,
            detail: rec.detail,
            time: rec.time,
            completed: rec.completed,
            notified: rec.notified,
            created_at: rec.created_at,
        };
        let today_key = format_iso_date(base_today);
        let list = self.items_by_date.entry(today_key.clone()).or_default();
        list.insert(0, item.clone());
        stable_sort_todos(list);
        self.sync_legacy_items_by_day(base_today);
        Ok((today_key, item))
    }

    pub fn update_memo(
        &mut self,
        text: &str,
        mode: Option<&str>,
        enable_memo: Option<bool>,
    ) -> Result<Memo, String> {
        match mode.unwrap_or("replace") {
            "replace" => {
                self.memo.text = text.to_string();
            }
            "append" => {
                if self.memo.text.is_empty() {
                    self.memo.text = text.to_string();
                } else {
                    if !self.memo.text.ends_with('\n') && !text.starts_with('\n') {
                        self.memo.text.push('\n');
                    }
                    self.memo.text.push_str(text);
                }
            }
            other => {
                return Err(format!(
                    "Invalid memo mode '{}'. Expected 'replace' or 'append'",
                    other
                ))
            }
        }
        if let Some(enable) = enable_memo {
            self.settings.memo_enabled = enable;
            if enable {
                self.memo.expanded = true;
            }
        }
        Ok(self.memo.clone())
    }
}

fn content_hash(s: &str) -> u64 {
    let mut hasher = DefaultHasher::new();
    s.hash(&mut hasher);
    hasher.finish()
}

fn write_atomic(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create data directory: {}", e))?;
    }
    let tmp_name = format!(
        ".{}.tmp.{}.{}",
        path.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("data.json"),
        std::process::id(),
        Uuid::new_v4()
    );
    let tmp_path = path.with_file_name(tmp_name);
    fs::write(&tmp_path, content).map_err(|e| format!("Failed to write temp file: {}", e))?;
    if let Err(_rename_err) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        fs::write(path, content).map_err(|e| format!("Failed to write data file: {}", e))?;
    }
    Ok(())
}

type ChangeCallback = Arc<dyn Fn(&str) + Send + Sync>;

pub struct SharedStore {
    data_path: PathBuf,
    inner: Mutex<StoreInner>,
    on_change: Mutex<Option<ChangeCallback>>,
}

struct StoreInner {
    state: TodoState,
    last_hash: Option<u64>,
}

impl SharedStore {
    pub fn new(data_path: PathBuf) -> Self {
        let (mut state, last_hash) = match fs::read_to_string(&data_path) {
            Ok(raw) => match serde_json::from_str::<TodoState>(&raw) {
                Ok(parsed) => (parsed, Some(content_hash(&raw))),
                Err(_) => (TodoState::default(), None),
            },
            Err(_) => (TodoState::default(), None),
        };
        state.normalize_and_sync(today_date());

        Self {
            data_path,
            inner: Mutex::new(StoreInner { state, last_hash }),
            on_change: Mutex::new(None),
        }
    }

    pub fn data_path(&self) -> &Path {
        &self.data_path
    }

    pub fn set_on_change<F>(&self, callback: F)
    where
        F: Fn(&str) + Send + Sync + 'static,
    {
        if let Ok(mut guard) = self.on_change.lock() {
            *guard = Some(Arc::new(callback));
        }
    }

    fn emit_change(&self, json: &str) {
        let cb = self.on_change.lock().ok().and_then(|g| g.clone());
        if let Some(callback) = cb {
            callback(json);
        }
    }

    pub fn load_raw_if_exists(&self) -> Result<Option<String>, String> {
        if !self.data_path.exists() {
            return Ok(None);
        }
        let raw = fs::read_to_string(&self.data_path)
            .map_err(|e| format!("Failed to read data file: {}", e))?;
        let mut parsed: TodoState = serde_json::from_str(&raw)
            .map_err(|e| format!("Failed to parse data file: {}", e))?;
        let before = parsed.clone();
        let rolled = parsed.roll_over_if_needed();
        let changed = rolled || parsed != before;
        let serialized = serde_json::to_string_pretty(&parsed)
            .map_err(|e| format!("Failed to serialize state: {}", e))?;
        if changed {
            write_atomic(&self.data_path, &serialized)?;
        }
        let hash = if changed {
            content_hash(&serialized)
        } else {
            content_hash(&raw)
        };
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        guard.state = parsed;
        guard.last_hash = Some(hash);
        Ok(Some(serialized))
    }

    pub fn save_from_frontend(&self, raw_json: &str) -> Result<TodoState, String> {
        let mut parsed: TodoState = serde_json::from_str(raw_json)
            .map_err(|e| format!("Invalid state JSON from frontend: {}", e))?;
        parsed.normalize_and_sync(today_date());
        let serialized = serde_json::to_string_pretty(&parsed)
            .map_err(|e| format!("Failed to serialize state: {}", e))?;
        write_atomic(&self.data_path, &serialized)?;
        let hash = content_hash(&serialized);
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        guard.state = parsed.clone();
        guard.last_hash = Some(hash);
        Ok(parsed)
    }

    pub fn current_settings(&self) -> Settings {
        self.inner
            .lock()
            .map(|g| g.state.settings.clone())
            .unwrap_or_default()
    }

    fn sync_from_disk_locked(&self, guard: &mut StoreInner) -> Result<Option<String>, String> {
        if !self.data_path.exists() {
            return Ok(None);
        }
        let raw = match fs::read_to_string(&self.data_path) {
            Ok(r) => r,
            Err(_) => return Ok(None),
        };
        let disk_hash = content_hash(&raw);
        if guard.last_hash == Some(disk_hash) {
            return Ok(None);
        }
        let mut parsed: TodoState = match serde_json::from_str(&raw) {
            Ok(p) => p,
            Err(_) => return Ok(None),
        };
        parsed.normalize_and_sync(today_date());
        let normalized = serde_json::to_string_pretty(&parsed)
            .map_err(|e| format!("Failed to serialize synced state: {}", e))?;
        guard.state = parsed;
        guard.last_hash = Some(disk_hash);
        Ok(Some(normalized))
    }

    pub fn check_external_change(&self) -> Option<String> {
        let mut guard = self.inner.lock().ok()?;
        self.sync_from_disk_locked(&mut guard).ok().flatten()
    }

    pub fn read<F, R>(&self, f: F) -> Result<R, String>
    where
        F: FnOnce(&TodoState) -> Result<R, String>,
    {
        let (result, rolled_json) = {
            let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
            let _ = self.sync_from_disk_locked(&mut guard);
            let rolled = guard.state.roll_over_if_needed();
            let mut rolled_json = None;
            if rolled {
                let serialized = serde_json::to_string_pretty(&guard.state)
                    .map_err(|e| format!("Failed to serialize state: {}", e))?;
                write_atomic(&self.data_path, &serialized)?;
                guard.last_hash = Some(content_hash(&serialized));
                rolled_json = Some(serialized);
            }
            let r = f(&guard.state)?;
            (r, rolled_json)
        };
        if let Some(json) = rolled_json {
            self.emit_change(&json);
        }
        Ok(result)
    }

    pub fn mutate<F, R>(&self, f: F) -> Result<R, String>
    where
        F: FnOnce(&mut TodoState) -> Result<R, String>,
    {
        let (result, serialized) = {
            let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
            let _ = self.sync_from_disk_locked(&mut guard);
            guard.state.roll_over_if_needed();
            let r = f(&mut guard.state)?;
            guard.state.normalize_and_sync(today_date());
            let serialized = serde_json::to_string_pretty(&guard.state)
                .map_err(|e| format!("Failed to serialize state: {}", e))?;
            write_atomic(&self.data_path, &serialized)?;
            guard.last_hash = Some(content_hash(&serialized));
            (r, serialized)
        };
        self.emit_change(&serialized);
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_quick_input_calendar() {
        let base = NaiveDate::from_ymd_opt(2026, 12, 11).unwrap(); // Friday

        let p = parse_quick_input_with_base("明天 15:00 提交方案", base, base);
        assert_eq!(p.date, NaiveDate::from_ymd_opt(2026, 12, 12).unwrap());
        assert_eq!(p.time.as_deref(), Some("15:00"));
        assert_eq!(p.title, "提交方案");

        let p2 = parse_quick_input_with_base("后天 下午3点半 开项目会", base, base);
        assert_eq!(p2.date, NaiveDate::from_ymd_opt(2026, 12, 13).unwrap());
        assert_eq!(p2.time.as_deref(), Some("15:30"));
        assert_eq!(p2.title, "开项目会");

        let p3 = parse_quick_input_with_base("2026-12-25 10:00 发新版", base, base);
        assert_eq!(p3.date, NaiveDate::from_ymd_opt(2026, 12, 25).unwrap());
        assert_eq!(p3.time.as_deref(), Some("10:00"));
        assert_eq!(p3.title, "发新版");

        let p4 = parse_quick_input_with_base("12月20日 晚上8点 复盘", base, base);
        assert_eq!(p4.date, NaiveDate::from_ymd_opt(2026, 12, 20).unwrap());
        assert_eq!(p4.time.as_deref(), Some("20:00"));
        assert_eq!(p4.title, "复盘");

        let p5 = parse_quick_input_with_base("下周三 14:30 评审", base, base);
        assert_eq!(p5.date, NaiveDate::from_ymd_opt(2026, 12, 16).unwrap());
        assert_eq!(p5.time.as_deref(), Some("14:30"));
        assert_eq!(p5.title, "评审");
    }

    #[test]
    fn test_rollover_preserves_completed_history_and_carries_overdue() {
        let base_today = NaiveDate::from_ymd_opt(2026, 12, 11).unwrap();
        let mut state = TodoState::default();
        state.last_active_date = "2026-12-09".to_string();
        state.items_by_date.insert(
            "2026-12-09".to_string(),
            vec![
                TodoItem {
                    id: "1".into(),
                    title: "未完成过期".into(),
                    detail: "".into(),
                    time: Some("10:00".into()),
                    completed: false,
                    notified: true,
                    created_at: 1,
                },
                TodoItem {
                    id: "2".into(),
                    title: "已完成历史".into(),
                    detail: "".into(),
                    time: None,
                    completed: true,
                    notified: true,
                    created_at: 2,
                },
            ],
        );
        state.items_by_date.insert(
            "2026-12-11".to_string(),
            vec![TodoItem {
                id: "3".into(),
                title: "今日原有".into(),
                detail: "".into(),
                time: None,
                completed: false,
                notified: true,
                created_at: 3,
            }],
        );

        assert!(state.roll_over_if_needed_with_base(base_today));
        assert_eq!(state.last_active_date, "2026-12-11");
        // Completed item stays on 2026-12-09 for calendar history
        assert_eq!(state.items_by_date["2026-12-09"].len(), 1);
        assert_eq!(state.items_by_date["2026-12-09"][0].id, "2");
        // Overdue incomplete item moved to 2026-12-11
        assert_eq!(state.items_by_date["2026-12-11"].len(), 2);
        assert_eq!(state.items_by_date["2026-12-11"][0].id, "3");
        assert_eq!(state.items_by_date["2026-12-11"][1].id, "1");
        assert!(!state.items_by_date["2026-12-11"][1].notified);
    }

    #[test]
    fn test_recurring_streak() {
        let mut state = TodoState::default();
        let rec = state.add_recurring_todo("喝水 09:00", None, None).unwrap();
        assert_eq!(rec.title, "喝水");
        assert_eq!(rec.time.as_deref(), Some("09:00"));

        let done = state.set_recurring_completed(&rec.id, Some(true)).unwrap();
        assert!(done.completed);
        assert_eq!(done.streak, 1);
        assert_eq!(done.last_done.as_deref(), Some(today_iso().as_str()));

        let undone = state.set_recurring_completed(&rec.id, Some(false)).unwrap();
        assert!(!undone.completed);
        assert_eq!(undone.streak, 0);
        assert_eq!(undone.last_done, None);
    }
}
