use crate::todo_store::{
    add_months, date_to_legacy_day, format_iso_date, month_range_for, parse_date_str,
    resolve_date_input, today_date, today_iso, week_range_for, weekday_zh, SharedStore, TodoState,
};
use chrono::{Datelike, Duration, NaiveDate};
use serde_json::{json, Value};

pub const SERVER_NAME: &str = "floating-todo";
pub const SERVER_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const DEFAULT_PROTOCOL_VERSION: &str = "2025-03-26";

fn ok_response(id: Value, result: Value) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": result
    })
}

fn err_response(id: Value, code: i64, message: impl Into<String>) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": {
            "code": code,
            "message": message.into()
        }
    })
}

fn tool_ok(payload: Value) -> Value {
    let text = serde_json::to_string_pretty(&payload).unwrap_or_else(|_| payload.to_string());
    json!({
        "content": [
            {
                "type": "text",
                "text": text
            }
        ],
        "structuredContent": payload
    })
}

fn tool_err(message: impl Into<String>) -> Value {
    json!({
        "content": [
            {
                "type": "text",
                "text": message.into()
            }
        ],
        "isError": true
    })
}

pub fn list_tools_schema() -> Value {
    json!({
        "tools": [
            {
                "name": "list_todos",
                "description": "列出悬浮待办中的任务。支持按具体日期（date: YYYY-MM-DD）、日期范围（startDate/endDate）、周期（period: day/week/month）或兼容参数（day: today/tomorrow/dayAfterTomorrow/all）筛选，可包含每天打卡习惯。",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "day": {
                            "type": "string",
                            "description": "兼容参数：today / tomorrow / dayAfterTomorrow / all，或直接传 YYYY-MM-DD"
                        },
                        "date": {
                            "type": "string",
                            "description": "指定单个日期或基准日期（YYYY-MM-DD，如 2026-12-25）"
                        },
                        "period": {
                            "type": "string",
                            "enum": ["day", "week", "month"],
                            "description": "按天 / 周（周一到周日）/ 月查询（以 date 或今天为基准）"
                        },
                        "startDate": {
                            "type": "string",
                            "description": "自定义范围开始日期（YYYY-MM-DD）"
                        },
                        "endDate": {
                            "type": "string",
                            "description": "自定义范围结束日期（YYYY-MM-DD）"
                        },
                        "includeCompleted": {
                            "type": "boolean",
                            "description": "是否包含已完成的待办，默认 true"
                        },
                        "includeRecurring": {
                            "type": "boolean",
                            "description": "是否同时返回每天常驻打卡习惯，默认 true"
                        }
                    }
                }
            },
            {
                "name": "get_week_plan",
                "description": "获取某一周（周一至周日）的完整 7 天日程规划、每日任务列表与完成进度统计。",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "date": {
                            "type": "string",
                            "description": "可选，目标周内的任意日期（YYYY-MM-DD），默认今天"
                        },
                        "weekOffset": {
                            "type": "integer",
                            "description": "可选，相对本周的周偏移量（0=本周，1=下周，-1=上周）"
                        },
                        "includeCompleted": {
                            "type": "boolean",
                            "description": "是否包含已完成待办，默认 true"
                        }
                    }
                }
            },
            {
                "name": "get_month_plan",
                "description": "获取某一整个自然月的日程规划、有任务的日期清单及整月完成统计。",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "year": {
                            "type": "integer",
                            "description": "可选，年份（如 2026）"
                        },
                        "month": {
                            "type": "integer",
                            "description": "可选，月份（1-12）"
                        },
                        "monthOffset": {
                            "type": "integer",
                            "description": "可选，相对本月的偏移量（0=本月，1=下月，-1=上月）"
                        },
                        "includeCompleted": {
                            "type": "boolean",
                            "description": "是否包含已完成待办，默认 true"
                        }
                    }
                }
            },
            {
                "name": "add_todo",
                "description": "新增一条指定日期的待办。可传入结构化参数（title/date/day/time/detail），或使用 quickInput 自然语言速记（支持“明天 15:00 提交方案”、“下周三 14:00 评审”、“12月25日 发版”、“2026-12-30 总结”）。",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "title": {
                            "type": "string",
                            "description": "待办标题（若使用 quickInput 可省略）"
                        },
                        "quickInput": {
                            "type": "string",
                            "description": "自然语言速记，自动识别 今天/明天/后天/大后天/下周X/M月D日/YYYY-MM-DD 与时间"
                        },
                        "date": {
                            "type": "string",
                            "description": "目标日期（YYYY-MM-DD，优先于 day）"
                        },
                        "day": {
                            "type": "string",
                            "description": "目标日期分组（today / tomorrow / dayAfterTomorrow 或 YYYY-MM-DD），默认 today"
                        },
                        "time": {
                            "type": "string",
                            "description": "可选提醒时间，格式 HH:MM（如 15:00）或中文时间（如 下午3点半）"
                        },
                        "detail": {
                            "type": "string",
                            "description": "可选详细描述（其中的网址会在桌面浮窗自动变为可点击链接）"
                        }
                    }
                }
            },
            {
                "name": "update_todo",
                "description": "更新指定待办的标题、描述或提醒时间。传 time 为空字符串 \"\" 或 null 可清除提醒时间。",
                "inputSchema": {
                    "type": "object",
                    "required": ["id"],
                    "properties": {
                        "id": { "type": "string", "description": "待办 ID" },
                        "date": { "type": "string", "description": "可选，所在日期（YYYY-MM-DD）" },
                        "day": { "type": "string", "description": "可选，所在日期分组（不传会自动全局查找）" },
                        "title": { "type": "string", "description": "新标题" },
                        "detail": { "type": "string", "description": "新详细描述" },
                        "time": {
                            "type": ["string", "null"],
                            "description": "新提醒时间（HH:MM 或中文时间；传 \"\" 或 null 清除提醒）"
                        }
                    }
                }
            },
            {
                "name": "set_todo_completed",
                "description": "标记待办为已完成或未完成（不传 completed 时自动切换状态）。",
                "inputSchema": {
                    "type": "object",
                    "required": ["id"],
                    "properties": {
                        "id": { "type": "string", "description": "待办 ID" },
                        "date": { "type": "string", "description": "可选，所在日期（YYYY-MM-DD）" },
                        "day": { "type": "string", "description": "可选，所在日期分组" },
                        "completed": {
                            "type": "boolean",
                            "description": "true 表示完成，false 表示取消完成；不传则切换"
                        }
                    }
                }
            },
            {
                "name": "move_todo",
                "description": "将一条待办移动到任意目标日期（支持 toDate: YYYY-MM-DD 或 toDay: today/tomorrow/dayAfterTomorrow）。",
                "inputSchema": {
                    "type": "object",
                    "required": ["id"],
                    "properties": {
                        "id": { "type": "string", "description": "待办 ID" },
                        "fromDate": { "type": "string", "description": "可选，原日期（YYYY-MM-DD）" },
                        "fromDay": { "type": "string", "description": "可选，原日期分组" },
                        "toDate": { "type": "string", "description": "目标日期（YYYY-MM-DD，与 toDay 二选一）" },
                        "toDay": { "type": "string", "description": "目标日期分组（today/tomorrow/dayAfterTomorrow 或 YYYY-MM-DD）" }
                    }
                }
            },
            {
                "name": "delete_todo",
                "description": "删除一条指定 ID 的待办。",
                "inputSchema": {
                    "type": "object",
                    "required": ["id"],
                    "properties": {
                        "id": { "type": "string", "description": "待办 ID" },
                        "date": { "type": "string", "description": "可选，所在日期（YYYY-MM-DD）" },
                        "day": { "type": "string", "description": "可选，所在日期分组" }
                    }
                }
            },
            {
                "name": "clear_completed_todos",
                "description": "一键清除已完成待办（可指定 date: YYYY-MM-DD、day 或 all 清除全部日期）。",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "date": { "type": "string", "description": "指定清除某一天（YYYY-MM-DD）" },
                        "day": { "type": "string", "description": "要清除的日期分组（today/tomorrow/dayAfterTomorrow/all），默认 all" }
                    }
                }
            },
            {
                "name": "list_recurring_todos",
                "description": "列出所有「每天」常驻打卡习惯及其今日完成状态、连胜天数（streak）。",
                "inputSchema": {
                    "type": "object",
                    "properties": {}
                }
            },
            {
                "name": "add_recurring_todo",
                "description": "新增一条「每天」常驻打卡习惯（支持可选提醒时间与描述）。",
                "inputSchema": {
                    "type": "object",
                    "required": ["title"],
                    "properties": {
                        "title": { "type": "string", "description": "习惯标题（可直接附带时间如“喝水 09:00”）" },
                        "time": { "type": "string", "description": "可选提醒时间（HH:MM 或中文时间）" },
                        "detail": { "type": "string", "description": "可选描述" }
                    }
                }
            },
            {
                "name": "set_recurring_completed",
                "description": "完成或取消完成一条「每天」常驻习惯打卡，自动更新连续打卡天数（streak）。",
                "inputSchema": {
                    "type": "object",
                    "required": ["id"],
                    "properties": {
                        "id": { "type": "string", "description": "每天习惯 ID" },
                        "completed": {
                            "type": "boolean",
                            "description": "true 为打卡完成，false 为取消今日打卡；不传则切换"
                        }
                    }
                }
            },
            {
                "name": "update_recurring_todo",
                "description": "修改「每天」常驻习惯的标题、描述或提醒时间。",
                "inputSchema": {
                    "type": "object",
                    "required": ["id"],
                    "properties": {
                        "id": { "type": "string", "description": "每天习惯 ID" },
                        "title": { "type": "string", "description": "新标题" },
                        "detail": { "type": "string", "description": "新描述" },
                        "time": {
                            "type": ["string", "null"],
                            "description": "新提醒时间（传 \"\" 或 null 清除提醒）"
                        }
                    }
                }
            },
            {
                "name": "delete_recurring_todo",
                "description": "删除一条「每天」常驻打卡习惯。",
                "inputSchema": {
                    "type": "object",
                    "required": ["id"],
                    "properties": {
                        "id": { "type": "string", "description": "每天习惯 ID" }
                    }
                }
            },
            {
                "name": "pin_todo_as_recurring",
                "description": "将一条普通待办转为「每天」常驻习惯。",
                "inputSchema": {
                    "type": "object",
                    "required": ["id"],
                    "properties": {
                        "id": { "type": "string", "description": "待办 ID" },
                        "date": { "type": "string", "description": "可选，原所在日期（YYYY-MM-DD）" },
                        "day": { "type": "string", "description": "可选，原所在日期分组" }
                    }
                }
            },
            {
                "name": "unpin_recurring_todo",
                "description": "将一条「每天」常驻习惯取消常驻，转为今天的普通待办。",
                "inputSchema": {
                    "type": "object",
                    "required": ["id"],
                    "properties": {
                        "id": { "type": "string", "description": "每天习惯 ID" }
                    }
                }
            },
            {
                "name": "get_memo",
                "description": "读取全局备忘录内容及展示状态。",
                "inputSchema": {
                    "type": "object",
                    "properties": {}
                }
            },
            {
                "name": "update_memo",
                "description": "更新全局备忘录（支持覆盖 replace 或追加 append，并可自动开启界面备忘录显示）。",
                "inputSchema": {
                    "type": "object",
                    "required": ["text"],
                    "properties": {
                        "text": { "type": "string", "description": "备忘录内容" },
                        "mode": {
                            "type": "string",
                            "enum": ["replace", "append"],
                            "description": "更新模式：replace（默认，覆盖）或 append（换行追加）"
                        },
                        "enableMemo": {
                            "type": "boolean",
                            "description": "是否同时在浮窗界面开启并展开全局备忘录"
                        }
                    }
                }
            }
        ]
    })
}

pub fn list_resources_schema() -> Value {
    json!({
        "resources": [
            {
                "uri": "todo://snapshot",
                "name": "Floating Todo Full Snapshot",
                "description": "完整的悬浮待办数据快照（全部日期日程、每天打卡、全局备忘录、配置）",
                "mimeType": "application/json"
            },
            {
                "uri": "todo://today",
                "name": "Today's Todos & Daily Habits",
                "description": "今天的待办事项与每天打卡习惯汇总",
                "mimeType": "application/json"
            },
            {
                "uri": "todo://week",
                "name": "Current Week Schedule",
                "description": "本周（周一至周日）完整日程规划与统计",
                "mimeType": "application/json"
            },
            {
                "uri": "todo://month",
                "name": "Current Month Schedule",
                "description": "本月完整日程规划与统计",
                "mimeType": "application/json"
            },
            {
                "uri": "todo://memo",
                "name": "Global Memo",
                "description": "悬浮待办全局备忘录纯文本内容",
                "mimeType": "text/plain"
            }
        ]
    })
}

fn str_arg<'a>(args: &'a Value, key: &str) -> Option<&'a str> {
    args.get(key).and_then(|v| v.as_str())
}

fn bool_arg(args: &Value, key: &str) -> Option<bool> {
    args.get(key).and_then(|v| v.as_bool())
}

fn i64_arg(args: &Value, key: &str) -> Option<i64> {
    args.get(key).and_then(|v| v.as_i64())
}

fn optional_nullable_str_arg<'a>(args: &'a Value, key: &str) -> Option<Option<&'a str>> {
    let val = args.get(key)?;
    if val.is_null() {
        Some(None)
    } else {
        val.as_str().map(Some)
    }
}

fn build_week_plan_payload(
    state: &TodoState,
    anchor: NaiveDate,
    include_completed: bool,
) -> Value {
    let base_today = today_date();
    let (start, end) = week_range_for(anchor);
    let mut days = Vec::with_capacity(7);
    let mut total = 0usize;
    let mut incomplete = 0usize;

    for i in 0..7 {
        let d = start + Duration::days(i);
        let key = format_iso_date(d);
        let all = state.items_for_date(&key);
        let day_total = all.len();
        let day_incomplete = all.iter().filter(|it| !it.completed).count();
        total += day_total;
        incomplete += day_incomplete;

        let filtered: Vec<_> = all
            .iter()
            .filter(|it| include_completed || !it.completed)
            .cloned()
            .collect();

        days.push(json!({
            "date": key,
            "weekday": weekday_zh(d),
            "isToday": d == base_today,
            "total": day_total,
            "incomplete": day_incomplete,
            "completed": day_total - day_incomplete,
            "items": filtered
        }));
    }

    json!({
        "today": format_iso_date(base_today),
        "startDate": format_iso_date(start),
        "endDate": format_iso_date(end),
        "summary": {
            "total": total,
            "incomplete": incomplete,
            "completed": total - incomplete
        },
        "days": days
    })
}

fn build_month_plan_payload(
    state: &TodoState,
    year: i32,
    month: u32,
    include_completed: bool,
) -> Result<Value, String> {
    let base_today = today_date();
    let (start, end) = month_range_for(year, month)?;
    let total_days = (end - start).num_days() + 1;

    let mut total = 0usize;
    let mut incomplete = 0usize;
    let mut items_by_date = serde_json::Map::new();
    let mut calendar_days = Vec::with_capacity(total_days as usize);

    for i in 0..total_days {
        let d = start + Duration::days(i);
        let key = format_iso_date(d);
        let all = state.items_for_date(&key);
        let day_total = all.len();
        let day_incomplete = all.iter().filter(|it| !it.completed).count();
        total += day_total;
        incomplete += day_incomplete;

        if day_total > 0 {
            let filtered: Vec<_> = all
                .iter()
                .filter(|it| include_completed || !it.completed)
                .cloned()
                .collect();
            if !filtered.is_empty() {
                items_by_date.insert(key.clone(), json!(filtered));
            }
            calendar_days.push(json!({
                "date": key,
                "weekday": weekday_zh(d),
                "isToday": d == base_today,
                "total": day_total,
                "incomplete": day_incomplete,
                "completed": day_total - day_incomplete
            }));
        }
    }

    Ok(json!({
        "today": format_iso_date(base_today),
        "year": year,
        "month": month,
        "startDate": format_iso_date(start),
        "endDate": format_iso_date(end),
        "daysInMonth": total_days,
        "summary": {
            "total": total,
            "incomplete": incomplete,
            "completed": total - incomplete,
            "activeDays": calendar_days.len()
        },
        "activeDays": calendar_days,
        "itemsByDate": Value::Object(items_by_date)
    }))
}

fn build_list_todos_payload(
    state: &TodoState,
    args: &Value,
) -> Result<Value, String> {
    let base_today = today_date();
    let include_completed = bool_arg(args, "includeCompleted").unwrap_or(true);
    let include_recurring = bool_arg(args, "includeRecurring").unwrap_or(true);
    let period = str_arg(args, "period");
    let start_arg = str_arg(args, "startDate");
    let end_arg = str_arg(args, "endDate");
    let date_arg = str_arg(args, "date");
    let day_arg = str_arg(args, "day");

    // 1. Explicit period = week / month / day
    if let Some(p) = period {
        let anchor = match date_arg.or(day_arg.filter(|&d| d != "all")) {
            Some(raw) => resolve_date_input(raw, base_today)?,
            None => base_today,
        };
        let mut payload = match p {
            "week" => build_week_plan_payload(state, anchor, include_completed),
            "month" => build_month_plan_payload(
                state,
                anchor.year(),
                anchor.month(),
                include_completed,
            )?,
            "day" => {
                let key = format_iso_date(anchor);
                let all = state.items_for_date(&key);
                let filtered: Vec<_> = all
                    .iter()
                    .filter(|it| include_completed || !it.completed)
                    .cloned()
                    .collect();
                let incomplete = all.iter().filter(|it| !it.completed).count();
                let mut by_date = serde_json::Map::new();
                by_date.insert(key.clone(), json!(filtered));
                json!({
                    "date": key,
                    "weekday": weekday_zh(anchor),
                    "itemsByDate": Value::Object(by_date),
                    "summary": {
                        "total": all.len(),
                        "incomplete": incomplete,
                        "completed": all.len() - incomplete
                    }
                })
            }
            other => {
                return Err(format!(
                    "Invalid period '{}'. Expected day, week, or month",
                    other
                ))
            }
        };
        if include_recurring {
            let recurring: Vec<_> = state
                .recurring_items
                .iter()
                .filter(|it| include_completed || !it.completed)
                .cloned()
                .collect();
            payload["recurringItems"] = json!(recurring);
        }
        return Ok(payload);
    }

    // 2. Explicit startDate / endDate range
    if start_arg.is_some() || end_arg.is_some() {
        let start = match start_arg {
            Some(s) => resolve_date_input(s, base_today)?,
            None => base_today,
        };
        let end = match end_arg {
            Some(e) => resolve_date_input(e, base_today)?,
            None => start,
        };
        if end < start {
            return Err("endDate must be on or after startDate".to_string());
        }
        let mut by_date = serde_json::Map::new();
        let mut total = 0usize;
        let mut incomplete = 0usize;

        for (k, list) in &state.items_by_date {
            if let Some(d) = parse_date_str(k) {
                if d >= start && d <= end {
                    let inc = list.iter().filter(|it| !it.completed).count();
                    total += list.len();
                    incomplete += inc;
                    let filtered: Vec<_> = list
                        .iter()
                        .filter(|it| include_completed || !it.completed)
                        .cloned()
                        .collect();
                    if !filtered.is_empty() {
                        by_date.insert(k.clone(), json!(filtered));
                    }
                }
            }
        }
        let mut payload = json!({
            "date": today_iso(),
            "startDate": format_iso_date(start),
            "endDate": format_iso_date(end),
            "itemsByDate": Value::Object(by_date),
            "summary": {
                "total": total,
                "incomplete": incomplete,
                "completed": total - incomplete
            }
        });
        if include_recurring {
            let recurring: Vec<_> = state
                .recurring_items
                .iter()
                .filter(|it| include_completed || !it.completed)
                .cloned()
                .collect();
            payload["recurringItems"] = json!(recurring);
        }
        return Ok(payload);
    }

    // 3. Single date or legacy day filter / all
    let single_target = date_arg.or(day_arg.filter(|&d| d != "all"));
    let mut items_by_date = serde_json::Map::new();
    let mut items_by_day = serde_json::Map::new();
    let mut summary = serde_json::Map::new();

    if let Some(raw) = single_target {
        let target = resolve_date_input(raw, base_today)?;
        let key = format_iso_date(target);
        let all = state.items_for_date(&key);
        let filtered: Vec<_> = all
            .iter()
            .filter(|it| include_completed || !it.completed)
            .cloned()
            .collect();
        let inc = all.iter().filter(|it| !it.completed).count();
        items_by_date.insert(key.clone(), json!(filtered));
        let stat = json!({
            "total": all.len(),
            "incomplete": inc,
            "completed": all.len() - inc
        });
        if let Some(legacy) = date_to_legacy_day(target, base_today) {
            items_by_day.insert(legacy.to_string(), json!(filtered));
            summary.insert(legacy.to_string(), stat);
        } else {
            summary.insert(key, stat);
        }
    } else {
        // Default "all": return all dates in itemsByDate + legacy 3-day itemsByDay mirror
        for (k, list) in &state.items_by_date {
            let filtered: Vec<_> = list
                .iter()
                .filter(|it| include_completed || !it.completed)
                .cloned()
                .collect();
            if !filtered.is_empty() {
                items_by_date.insert(k.clone(), json!(filtered));
            }
        }
        for (offset, name) in [(0i64, "today"), (1i64, "tomorrow"), (2i64, "dayAfterTomorrow")] {
            let key = format_iso_date(base_today + Duration::days(offset));
            let all = state.items_for_date(&key);
            let filtered: Vec<_> = all
                .iter()
                .filter(|it| include_completed || !it.completed)
                .cloned()
                .collect();
            let inc = all.iter().filter(|it| !it.completed).count();
            items_by_day.insert(name.to_string(), json!(filtered));
            summary.insert(
                name.to_string(),
                json!({
                    "total": all.len(),
                    "incomplete": inc,
                    "completed": all.len() - inc
                }),
            );
        }
    }

    let mut payload = json!({
        "date": today_iso(),
        "itemsByDate": Value::Object(items_by_date),
        "itemsByDay": Value::Object(items_by_day),
        "summary": Value::Object(summary)
    });

    if include_recurring {
        let recurring: Vec<_> = state
            .recurring_items
            .iter()
            .filter(|it| include_completed || !it.completed)
            .cloned()
            .collect();
        payload["recurringItems"] = json!(recurring);
    }

    Ok(payload)
}

fn execute_tool(store: &SharedStore, name: &str, args: &Value) -> Value {
    let res: Result<Value, String> = match name {
        "list_todos" => store.read(|state| build_list_todos_payload(state, args)),
        "get_week_plan" => {
            let base_today = today_date();
            let include_completed = bool_arg(args, "includeCompleted").unwrap_or(true);
            let anchor_res: Result<NaiveDate, String> = match str_arg(args, "date") {
                Some(raw) => resolve_date_input(raw, base_today),
                None => Ok(base_today),
            };
            let week_offset = i64_arg(args, "weekOffset").unwrap_or(0);
            anchor_res.and_then(|d| {
                let target = d + Duration::days(week_offset * 7);
                store.read(|state| Ok(build_week_plan_payload(state, target, include_completed)))
            })
        }
        "get_month_plan" => {
            let base_today = today_date();
            let include_completed = bool_arg(args, "includeCompleted").unwrap_or(true);
            let month_offset = i64_arg(args, "monthOffset").unwrap_or(0) as i32;
            let shifted = add_months(base_today, month_offset);
            let year = i64_arg(args, "year")
                .map(|v| v as i32)
                .unwrap_or_else(|| shifted.year());
            let month = i64_arg(args, "month")
                .map(|v| v as u32)
                .unwrap_or_else(|| shifted.month());
            store.read(|state| build_month_plan_payload(state, year, month, include_completed))
        }
        "add_todo" => {
            let title = str_arg(args, "title");
            let quick_input = str_arg(args, "quickInput");
            let target = str_arg(args, "date").or_else(|| str_arg(args, "day"));
            let time = str_arg(args, "time");
            let detail = str_arg(args, "detail");
            store.mutate(|state| {
                let (date_key, legacy_day, item) =
                    state.add_todo(title, quick_input, target, time, detail)?;
                Ok(json!({
                    "date": date_key,
                    "day": legacy_day.unwrap_or(&date_key),
                    "item": item
                }))
            })
        }
        "update_todo" => {
            let Some(id) = str_arg(args, "id") else {
                return tool_err("Missing required argument: id");
            };
            let hint = str_arg(args, "date").or_else(|| str_arg(args, "day"));
            let title = str_arg(args, "title");
            let detail = str_arg(args, "detail");
            let time = optional_nullable_str_arg(args, "time");
            store.mutate(|state| {
                let (date_key, legacy_day, item) =
                    state.update_todo(id, hint, title, detail, time)?;
                Ok(json!({
                    "date": date_key,
                    "day": legacy_day.unwrap_or(&date_key),
                    "item": item
                }))
            })
        }
        "set_todo_completed" => {
            let Some(id) = str_arg(args, "id") else {
                return tool_err("Missing required argument: id");
            };
            let hint = str_arg(args, "date").or_else(|| str_arg(args, "day"));
            let completed = bool_arg(args, "completed");
            store.mutate(|state| {
                let (date_key, legacy_day, item) =
                    state.set_todo_completed(id, hint, completed)?;
                Ok(json!({
                    "date": date_key,
                    "day": legacy_day.unwrap_or(&date_key),
                    "item": item
                }))
            })
        }
        "move_todo" => {
            let Some(id) = str_arg(args, "id") else {
                return tool_err("Missing required argument: id");
            };
            let Some(target) = str_arg(args, "toDate").or_else(|| str_arg(args, "toDay")) else {
                return tool_err("Missing required argument: toDate or toDay");
            };
            let from_hint = str_arg(args, "fromDate").or_else(|| str_arg(args, "fromDay"));
            store.mutate(|state| {
                let (from_key, to_key, legacy_to, item) =
                    state.move_todo(id, from_hint, target)?;
                Ok(json!({
                    "fromDate": from_key,
                    "toDate": to_key,
                    "toDay": legacy_to.unwrap_or(&to_key),
                    "item": item
                }))
            })
        }
        "delete_todo" => {
            let Some(id) = str_arg(args, "id") else {
                return tool_err("Missing required argument: id");
            };
            let hint = str_arg(args, "date").or_else(|| str_arg(args, "day"));
            store.mutate(|state| {
                let (date_key, legacy_day, removed) = state.delete_todo(id, hint)?;
                Ok(json!({
                    "date": date_key,
                    "day": legacy_day.unwrap_or(&date_key),
                    "deleted": removed
                }))
            })
        }
        "clear_completed_todos" => {
            let target = str_arg(args, "date").or_else(|| str_arg(args, "day"));
            store.mutate(|state| {
                let count = state.clear_completed_todos(target)?;
                Ok(json!({
                    "target": target.unwrap_or("all"),
                    "removedCount": count
                }))
            })
        }
        "list_recurring_todos" => store.read(|state| {
            let total = state.recurring_items.len();
            let completed = state.recurring_items.iter().filter(|i| i.completed).count();
            Ok(json!({
                "date": today_iso(),
                "total": total,
                "completed": completed,
                "incomplete": total - completed,
                "recurringItems": state.recurring_items
            }))
        }),
        "add_recurring_todo" => {
            let Some(title) = str_arg(args, "title") else {
                return tool_err("Missing required argument: title");
            };
            let time = str_arg(args, "time");
            let detail = str_arg(args, "detail");
            store.mutate(|state| {
                let item = state.add_recurring_todo(title, time, detail)?;
                Ok(json!({ "item": item }))
            })
        }
        "set_recurring_completed" => {
            let Some(id) = str_arg(args, "id") else {
                return tool_err("Missing required argument: id");
            };
            let completed = bool_arg(args, "completed");
            store.mutate(|state| {
                let item = state.set_recurring_completed(id, completed)?;
                Ok(json!({ "item": item }))
            })
        }
        "update_recurring_todo" => {
            let Some(id) = str_arg(args, "id") else {
                return tool_err("Missing required argument: id");
            };
            let title = str_arg(args, "title");
            let detail = str_arg(args, "detail");
            let time = optional_nullable_str_arg(args, "time");
            store.mutate(|state| {
                let item = state.update_recurring_todo(id, title, detail, time)?;
                Ok(json!({ "item": item }))
            })
        }
        "delete_recurring_todo" => {
            let Some(id) = str_arg(args, "id") else {
                return tool_err("Missing required argument: id");
            };
            store.mutate(|state| {
                let deleted = state.delete_recurring_todo(id)?;
                Ok(json!({ "deleted": deleted }))
            })
        }
        "pin_todo_as_recurring" => {
            let Some(id) = str_arg(args, "id") else {
                return tool_err("Missing required argument: id");
            };
            let hint = str_arg(args, "date").or_else(|| str_arg(args, "day"));
            store.mutate(|state| {
                let item = state.pin_todo_as_recurring(id, hint)?;
                Ok(json!({ "item": item }))
            })
        }
        "unpin_recurring_todo" => {
            let Some(id) = str_arg(args, "id") else {
                return tool_err("Missing required argument: id");
            };
            store.mutate(|state| {
                let (date_key, item) = state.unpin_recurring_todo(id)?;
                Ok(json!({ "date": date_key, "day": "today", "item": item }))
            })
        }
        "get_memo" => store.read(|state| {
            Ok(json!({
                "text": state.memo.text,
                "expanded": state.memo.expanded,
                "memoEnabled": state.settings.memo_enabled
            }))
        }),
        "update_memo" => {
            let Some(text) = str_arg(args, "text") else {
                return tool_err("Missing required argument: text");
            };
            let mode = str_arg(args, "mode");
            let enable_memo = bool_arg(args, "enableMemo");
            store.mutate(|state| {
                let memo = state.update_memo(text, mode, enable_memo)?;
                Ok(json!({
                    "memo": memo,
                    "memoEnabled": state.settings.memo_enabled
                }))
            })
        }
        other => Err(format!("Unknown tool: {}", other)),
    };

    match res {
        Ok(val) => tool_ok(val),
        Err(msg) => tool_err(msg),
    }
}

fn read_resource(store: &SharedStore, uri: &str) -> Result<Value, String> {
    match uri {
        "todo://snapshot" => store.read(|state| {
            let text = serde_json::to_string_pretty(state).map_err(|e| e.to_string())?;
            Ok(json!({
                "contents": [{
                    "uri": uri,
                    "mimeType": "application/json",
                    "text": text
                }]
            }))
        }),
        "todo://today" => store.read(|state| {
            let today_key = today_iso();
            let payload = json!({
                "date": today_key,
                "today": state.items_for_date(&today_key),
                "recurringItems": state.recurring_items
            });
            let text = serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())?;
            Ok(json!({
                "contents": [{
                    "uri": uri,
                    "mimeType": "application/json",
                    "text": text
                }]
            }))
        }),
        "todo://week" => store.read(|state| {
            let payload = build_week_plan_payload(state, today_date(), true);
            let text = serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())?;
            Ok(json!({
                "contents": [{
                    "uri": uri,
                    "mimeType": "application/json",
                    "text": text
                }]
            }))
        }),
        "todo://month" => store.read(|state| {
            let now = today_date();
            let payload = build_month_plan_payload(state, now.year(), now.month(), true)?;
            let text = serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())?;
            Ok(json!({
                "contents": [{
                    "uri": uri,
                    "mimeType": "application/json",
                    "text": text
                }]
            }))
        }),
        "todo://memo" => store.read(|state| {
            Ok(json!({
                "contents": [{
                    "uri": uri,
                    "mimeType": "text/plain",
                    "text": state.memo.text
                }]
            }))
        }),
        other => Err(format!("Unknown resource URI: {}", other)),
    }
}

/// Processes a single JSON-RPC 2.0 message. Returns `None` for notifications (messages without `id`).
pub fn handle_jsonrpc_message(store: &SharedStore, msg: Value) -> Option<Value> {
    let Some(obj) = msg.as_object() else {
        return Some(err_response(Value::Null, -32600, "Invalid Request"));
    };

    let id = obj.get("id").cloned();
    let method = match obj.get("method").and_then(|m| m.as_str()) {
        Some(m) => m,
        None => {
            return id.map(|req_id| err_response(req_id, -32600, "Missing method"));
        }
    };

    let Some(req_id) = id else {
        return None;
    };

    let params = obj.get("params").cloned().unwrap_or_else(|| json!({}));

    match method {
        "initialize" => {
            let requested = params
                .get("protocolVersion")
                .and_then(|v| v.as_str())
                .unwrap_or(DEFAULT_PROTOCOL_VERSION);
            let negotiated = match requested {
                "2024-11-05" | "2025-03-26" | "2025-06-18" => requested,
                _ => DEFAULT_PROTOCOL_VERSION,
            };
            Some(ok_response(
                req_id,
                json!({
                    "protocolVersion": negotiated,
                    "capabilities": {
                        "tools": { "listChanged": false },
                        "resources": { "subscribe": false, "listChanged": false }
                    },
                    "serverInfo": {
                        "name": SERVER_NAME,
                        "version": SERVER_VERSION
                    },
                    "instructions": "Floating Todo MCP server: manage calendar-based Day/Week/Month schedules (YYYY-MM-DD), daily recurring habits with streaks, and the global memo. Changes sync live with the Floating Todo desktop widget."
                }),
            ))
        }
        "ping" => Some(ok_response(req_id, json!({}))),
        "tools/list" => Some(ok_response(req_id, list_tools_schema())),
        "tools/call" => {
            let Some(tool_name) = params.get("name").and_then(|v| v.as_str()) else {
                return Some(err_response(req_id, -32602, "Missing tool name"));
            };
            let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            Some(ok_response(req_id, execute_tool(store, tool_name, &args)))
        }
        "resources/list" => Some(ok_response(req_id, list_resources_schema())),
        "resources/read" => {
            let Some(uri) = params.get("uri").and_then(|v| v.as_str()) else {
                return Some(err_response(req_id, -32602, "Missing resource uri"));
            };
            match read_resource(store, uri) {
                Ok(res) => Some(ok_response(req_id, res)),
                Err(e) => Some(err_response(req_id, -32602, e)),
            }
        }
        other => Some(err_response(
            req_id,
            -32601,
            format!("Method not found: {}", other),
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;
    use uuid::Uuid;

    fn temp_store() -> SharedStore {
        let p = env::temp_dir().join(format!("floating-todo-test-{}.json", Uuid::new_v4()));
        SharedStore::new(p)
    }

    #[test]
    fn test_initialize_and_calendar_tools_flow() {
        let store = temp_store();
        let init = handle_jsonrpc_message(
            &store,
            json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": { "protocolVersion": "2025-03-26" }
            }),
        )
        .unwrap();
        assert_eq!(init["result"]["serverInfo"]["name"], "floating-todo");

        let add = handle_jsonrpc_message(
            &store,
            json!({
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": {
                    "name": "add_todo",
                    "arguments": { "quickInput": "2026-12-25 15:00 圣诞发版" }
                }
            }),
        )
        .unwrap();
        let structured = &add["result"]["structuredContent"];
        assert_eq!(structured["date"], "2026-12-25");
        assert_eq!(structured["item"]["title"], "圣诞发版");
        assert_eq!(structured["item"]["time"], "15:00");

        let month_plan = handle_jsonrpc_message(
            &store,
            json!({
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": {
                    "name": "get_month_plan",
                    "arguments": { "year": 2026, "month": 12 }
                }
            }),
        )
        .unwrap();
        assert_eq!(month_plan["result"]["structuredContent"]["summary"]["total"], 1);
        assert_eq!(
            month_plan["result"]["structuredContent"]["itemsByDate"]["2026-12-25"][0]["title"],
            "圣诞发版"
        );

        let week_plan = handle_jsonrpc_message(
            &store,
            json!({
                "jsonrpc": "2.0",
                "id": 4,
                "method": "tools/call",
                "params": {
                    "name": "get_week_plan",
                    "arguments": { "date": "2026-12-25" }
                }
            }),
        )
        .unwrap();
        assert_eq!(week_plan["result"]["structuredContent"]["summary"]["total"], 1);
        assert_eq!(week_plan["result"]["structuredContent"]["days"].as_array().unwrap().len(), 7);

        let _ = std::fs::remove_file(store.data_path());
    }
}
