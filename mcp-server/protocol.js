import http from "node:http";
import { todayIso, toLocalDate } from "./store.js";

export const SERVER_NAME = "floating-todo";
export const SERVER_VERSION = "0.5.1";
export const DEFAULT_PROTOCOL_VERSION = "2025-03-26";

export const TOOLS = [
  {
    name: "list_todos",
    description:
      "列出悬浮待办中的任务。支持按具体日期（date: YYYY-MM-DD）、日期范围（startDate/endDate）、周期（period: day/week/month）或兼容参数（day: today/tomorrow/dayAfterTomorrow/all）筛选，可包含每天打卡习惯。",
    inputSchema: {
      type: "object",
      properties: {
        day: {
          type: "string",
          description: "兼容参数：today / tomorrow / dayAfterTomorrow / all，或直接传 YYYY-MM-DD",
        },
        date: {
          type: "string",
          description: "指定单个日期或基准日期（YYYY-MM-DD，如 2026-12-25）",
        },
        period: {
          type: "string",
          enum: ["day", "week", "month"],
          description: "按天 / 周（周一到周日）/ 月查询（以 date 或今天为基准）",
        },
        startDate: {
          type: "string",
          description: "自定义范围开始日期（YYYY-MM-DD）",
        },
        endDate: {
          type: "string",
          description: "自定义范围结束日期（YYYY-MM-DD）",
        },
        includeCompleted: {
          type: "boolean",
          description: "是否包含已完成的待办，默认 true",
        },
        includeRecurring: {
          type: "boolean",
          description: "是否同时返回每天常驻打卡习惯，默认 true",
        },
      },
    },
  },
  {
    name: "get_week_plan",
    description:
      "获取某一周（周一至周日）的完整 7 天日程规划、每日任务列表与完成进度统计。",
    inputSchema: {
      type: "object",
      properties: {
        date: {
          type: "string",
          description: "可选，目标周内的任意日期（YYYY-MM-DD），默认今天",
        },
        weekOffset: {
          type: "integer",
          description: "可选，相对本周的周偏移量（0=本周，1=下周，-1=上周）",
        },
        includeCompleted: {
          type: "boolean",
          description: "是否包含已完成待办，默认 true",
        },
      },
    },
  },
  {
    name: "get_month_plan",
    description:
      "获取某一整个自然月的日程规划、有任务的日期清单及整月完成统计。",
    inputSchema: {
      type: "object",
      properties: {
        year: {
          type: "integer",
          description: "可选，年份（如 2026）",
        },
        month: {
          type: "integer",
          description: "可选，月份（1-12）",
        },
        monthOffset: {
          type: "integer",
          description: "可选，相对本月的偏移量（0=本月，1=下月，-1=上月）",
        },
        includeCompleted: {
          type: "boolean",
          description: "是否包含已完成待办，默认 true",
        },
      },
    },
  },
  {
    name: "add_todo",
    description:
      "新增一条指定日期的待办。可传入结构化参数（title/date/day/time/detail），或使用 quickInput 自然语言速记（支持“明天 15:00 提交方案”、“下周三 14:00 评审”、“12月25日 发版”、“2026-12-30 总结”）。",
    inputSchema: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: "待办标题（若使用 quickInput 可省略）",
        },
        quickInput: {
          type: "string",
          description:
            "自然语言速记，自动识别 今天/明天/后天/大后天/下周X/M月D日/YYYY-MM-DD 与时间",
        },
        date: {
          type: "string",
          description: "目标日期（YYYY-MM-DD，优先于 day）",
        },
        day: {
          type: "string",
          description: "目标日期分组（today / tomorrow / dayAfterTomorrow 或 YYYY-MM-DD），默认 today",
        },
        time: {
          type: "string",
          description: "可选提醒时间，格式 HH:MM（如 15:00）或中文时间（如 下午3点半）",
        },
        detail: {
          type: "string",
          description: "可选详细描述（其中的网址会在桌面浮窗自动变为可点击链接）",
        },
      },
    },
  },
  {
    name: "update_todo",
    description:
      "更新指定待办的标题、描述或提醒时间。传 time 为空字符串 \"\" 或 null 可清除提醒时间。",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", description: "待办 ID" },
        date: { type: "string", description: "可选，所在日期（YYYY-MM-DD）" },
        day: { type: "string", description: "可选，所在日期分组（不传会自动全局查找）" },
        title: { type: "string", description: "新标题" },
        detail: { type: "string", description: "新详细描述" },
        time: {
          type: ["string", "null"],
          description: "新提醒时间（HH:MM 或中文时间；传 \"\" 或 null 清除提醒）",
        },
      },
    },
  },
  {
    name: "set_todo_completed",
    description: "标记待办为已完成或未完成（不传 completed 时自动切换状态）。",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", description: "待办 ID" },
        date: { type: "string", description: "可选，所在日期（YYYY-MM-DD）" },
        day: { type: "string", description: "可选，所在日期分组" },
        completed: {
          type: "boolean",
          description: "true 表示完成，false 表示取消完成；不传则切换",
        },
      },
    },
  },
  {
    name: "move_todo",
    description:
      "将一条待办移动到任意目标日期（支持 toDate: YYYY-MM-DD 或 toDay: today/tomorrow/dayAfterTomorrow）。",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", description: "待办 ID" },
        fromDate: { type: "string", description: "可选，原日期（YYYY-MM-DD）" },
        fromDay: { type: "string", description: "可选，原日期分组" },
        toDate: { type: "string", description: "目标日期（YYYY-MM-DD，与 toDay 二选一）" },
        toDay: {
          type: "string",
          description: "目标日期分组（today/tomorrow/dayAfterTomorrow 或 YYYY-MM-DD）",
        },
      },
    },
  },
  {
    name: "delete_todo",
    description: "删除一条指定 ID 的待办。",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", description: "待办 ID" },
        date: { type: "string", description: "可选，所在日期（YYYY-MM-DD）" },
        day: { type: "string", description: "可选，所在日期分组" },
      },
    },
  },
  {
    name: "clear_completed_todos",
    description:
      "一键清除已完成待办（可指定 date: YYYY-MM-DD、day 或 all 清除全部日期）。",
    inputSchema: {
      type: "object",
      properties: {
        date: { type: "string", description: "指定清除某一天（YYYY-MM-DD）" },
        day: {
          type: "string",
          description: "要清除的日期分组（today/tomorrow/dayAfterTomorrow/all），默认 all",
        },
      },
    },
  },
  {
    name: "list_recurring_todos",
    description: "列出所有「每天」常驻打卡习惯及其今日完成状态、连胜天数（streak）。",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "add_recurring_todo",
    description: "新增一条「每天」常驻打卡习惯（支持可选提醒时间与描述）。",
    inputSchema: {
      type: "object",
      required: ["title"],
      properties: {
        title: {
          type: "string",
          description: "习惯标题（可直接附带时间如“喝水 09:00”）",
        },
        time: { type: "string", description: "可选提醒时间（HH:MM 或中文时间）" },
        detail: { type: "string", description: "可选描述" },
      },
    },
  },
  {
    name: "set_recurring_completed",
    description:
      "完成或取消完成一条「每天」常驻习惯打卡，自动更新连续打卡天数（streak）。",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", description: "每天习惯 ID" },
        completed: {
          type: "boolean",
          description: "true 为打卡完成，false 为取消今日打卡；不传则切换",
        },
      },
    },
  },
  {
    name: "update_recurring_todo",
    description: "修改「每天」常驻习惯的标题、描述或提醒时间。",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", description: "每天习惯 ID" },
        title: { type: "string", description: "新标题" },
        detail: { type: "string", description: "新描述" },
        time: {
          type: ["string", "null"],
          description: "新提醒时间（传 \"\" 或 null 清除提醒）",
        },
      },
    },
  },
  {
    name: "delete_recurring_todo",
    description: "删除一条「每天」常驻打卡习惯。",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", description: "每天习惯 ID" },
      },
    },
  },
  {
    name: "pin_todo_as_recurring",
    description: "将一条普通待办转为「每天」常驻习惯。",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", description: "待办 ID" },
        date: { type: "string", description: "可选，原所在日期（YYYY-MM-DD）" },
        day: { type: "string", description: "可选，原所在日期分组" },
      },
    },
  },
  {
    name: "unpin_recurring_todo",
    description: "将一条「每天」常驻习惯取消常驻，转为今天的普通待办。",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", description: "每天习惯 ID" },
      },
    },
  },
  {
    name: "get_memo",
    description: "读取全局备忘录内容及展示状态。",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "update_memo",
    description:
      "更新全局备忘录（支持覆盖 replace 或追加 append，并可自动开启界面备忘录显示）。",
    inputSchema: {
      type: "object",
      required: ["text"],
      properties: {
        text: { type: "string", description: "备忘录内容" },
        mode: {
          type: "string",
          enum: ["replace", "append"],
          description: "更新模式：replace（默认，覆盖）或 append（换行追加）",
        },
        enableMemo: {
          type: "boolean",
          description: "是否同时在浮窗界面开启并展开全局备忘录",
        },
      },
    },
  },
];

export const RESOURCES = [
  {
    uri: "todo://snapshot",
    name: "Floating Todo Full Snapshot",
    description: "完整的悬浮待办数据快照（全部日期日程、每天打卡、全局备忘录、配置）",
    mimeType: "application/json",
  },
  {
    uri: "todo://today",
    name: "Today's Todos & Daily Habits",
    description: "今天的待办事项与每天打卡习惯汇总",
    mimeType: "application/json",
  },
  {
    uri: "todo://week",
    name: "Current Week Schedule",
    description: "本周（周一至周日）完整日程规划与统计",
    mimeType: "application/json",
  },
  {
    uri: "todo://month",
    name: "Current Month Schedule",
    description: "本月完整日程规划与统计",
    mimeType: "application/json",
  },
  {
    uri: "todo://memo",
    name: "Global Memo",
    description: "悬浮待办全局备忘录纯文本内容",
    mimeType: "text/plain",
  },
];

function okResponse(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function errResponse(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function toolOk(payload) {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
}

function toolErr(message) {
  return {
    content: [{ type: "text", text: String(message) }],
    isError: true,
  };
}

function executeToolLocal(store, name, args = {}) {
  try {
    switch (name) {
      case "list_todos":
        return toolOk(store.listTodos(args));
      case "get_week_plan":
        return toolOk(store.getWeekPlan(args));
      case "get_month_plan":
        return toolOk(store.getMonthPlan(args));
      case "add_todo":
        return toolOk(store.addTodo(args));
      case "update_todo":
        return toolOk(store.updateTodo(args));
      case "set_todo_completed":
        return toolOk(store.setTodoCompleted(args));
      case "move_todo":
        return toolOk(store.moveTodo(args));
      case "delete_todo":
        return toolOk(store.deleteTodo(args));
      case "clear_completed_todos":
        return toolOk(store.clearCompletedTodos(args));
      case "list_recurring_todos":
        return toolOk(store.listRecurringTodos());
      case "add_recurring_todo":
        return toolOk(store.addRecurringTodo(args));
      case "set_recurring_completed":
        return toolOk(store.setRecurringCompleted(args));
      case "update_recurring_todo":
        return toolOk(store.updateRecurringTodo(args));
      case "delete_recurring_todo":
        return toolOk(store.deleteRecurringTodo(args));
      case "pin_todo_as_recurring":
        return toolOk(store.pinTodoAsRecurring(args));
      case "unpin_recurring_todo":
        return toolOk(store.unpinRecurringTodo(args));
      case "get_memo":
        return toolOk(store.getMemo());
      case "update_memo":
        return toolOk(store.updateMemo(args));
      default:
        return toolErr(`Unknown tool: ${name}`);
    }
  } catch (err) {
    return toolErr(err?.message || String(err));
  }
}

function readResourceLocal(store, uri) {
  const state = store.loadState();
  if (uri === "todo://snapshot") {
    return {
      contents: [
        {
          uri,
          mimeType: "application/json",
          text: JSON.stringify(state, null, 2),
        },
      ],
    };
  }
  if (uri === "todo://today") {
    const todayKey = todayIso();
    return {
      contents: [
        {
          uri,
          mimeType: "application/json",
          text: JSON.stringify(
            {
              date: todayKey,
              today: state.itemsByDate[todayKey] || [],
              recurringItems: state.recurringItems,
            },
            null,
            2
          ),
        },
      ],
    };
  }
  if (uri === "todo://week") {
    return {
      contents: [
        {
          uri,
          mimeType: "application/json",
          text: JSON.stringify(store.buildWeekPlan(state, toLocalDate(), true), null, 2),
        },
      ],
    };
  }
  if (uri === "todo://month") {
    const now = toLocalDate();
    return {
      contents: [
        {
          uri,
          mimeType: "application/json",
          text: JSON.stringify(
            store.buildMonthPlan(state, now.getFullYear(), now.getMonth() + 1, true),
            null,
            2
          ),
        },
      ],
    };
  }
  if (uri === "todo://memo") {
    return {
      contents: [
        {
          uri,
          mimeType: "text/plain",
          text: state.memo.text || "",
        },
      ],
    };
  }
  throw new Error(`Unknown resource URI: ${uri}`);
}

export function postJsonRpcHttp(urlString, message, timeoutMs = 450) {
  return new Promise((resolve, reject) => {
    let parsedUrl;
    try {
      parsedUrl = new URL(urlString);
    } catch (err) {
      reject(err);
      return;
    }

    const body = Buffer.from(JSON.stringify(message), "utf8");
    const req = http.request(
      {
        hostname: parsedUrl.hostname,
        port: parsedUrl.port || 80,
        path: parsedUrl.pathname + parsedUrl.search,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "Content-Length": body.length,
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(text ? JSON.parse(text) : null);
            } catch (e) {
              reject(e);
            }
          } else {
            reject(new Error(`HTTP ${res.statusCode}: ${text}`));
          }
        });
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error("HTTP MCP request timed out"));
    });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

function resolveProxyUrl(store, options) {
  if (options?.standalone) return null;
  if (options?.mcpUrl) return options.mcpUrl;
  if (process.env.FLOATING_TODO_STANDALONE === "1") return null;
  if (process.env.FLOATING_TODO_MCP_URL) return process.env.FLOATING_TODO_MCP_URL;
  if (options?.explicitDataPath || process.env.FLOATING_TODO_DATA_PATH) {
    return null;
  }
  const cfg = store.getMcpConfig();
  if (!cfg.enabled) return null;
  return `http://127.0.0.1:${cfg.port}/mcp`;
}

export async function handleJsonRpcMessage(store, msg, options = {}) {
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
    return errResponse(null, -32600, "Invalid Request");
  }

  const hasId = Object.prototype.hasOwnProperty.call(msg, "id");
  const id = msg.id;
  const method = msg.method;

  if (typeof method !== "string") {
    return hasId ? errResponse(id, -32600, "Missing method") : null;
  }

  if (!hasId || id === undefined) {
    return null;
  }

  const params = msg.params && typeof msg.params === "object" ? msg.params : {};

  if (method === "initialize") {
    const requested =
      typeof params.protocolVersion === "string"
        ? params.protocolVersion
        : DEFAULT_PROTOCOL_VERSION;
    const negotiated = ["2024-11-05", "2025-03-26", "2025-06-18"].includes(
      requested
    )
      ? requested
      : DEFAULT_PROTOCOL_VERSION;
    return okResponse(id, {
      protocolVersion: negotiated,
      capabilities: {
        tools: { listChanged: false },
        resources: { subscribe: false, listChanged: false },
      },
      serverInfo: {
        name: SERVER_NAME,
        version: SERVER_VERSION,
      },
      instructions:
        "Floating Todo MCP server (stdio + live desktop sync): manage calendar-based Day/Week/Month schedules (YYYY-MM-DD), daily recurring habits with streaks, and the global memo.",
    });
  }

  if (method === "ping") {
    return okResponse(id, {});
  }

  if (method === "tools/list") {
    return okResponse(id, { tools: TOOLS });
  }

  if (method === "resources/list") {
    return okResponse(id, { resources: RESOURCES });
  }

  if (method === "tools/call" || method === "resources/read") {
    const proxyUrl = resolveProxyUrl(store, options);
    if (proxyUrl) {
      try {
        const forwarded = await postJsonRpcHttp(proxyUrl, msg);
        if (forwarded && forwarded.jsonrpc === "2.0") {
          return forwarded;
        }
      } catch {
        // Desktop app not running or HTTP MCP unreachable; fall back to local data.json
      }
    }
  }

  if (method === "tools/call") {
    if (typeof params.name !== "string") {
      return errResponse(id, -32602, "Missing tool name");
    }
    const args =
      params.arguments && typeof params.arguments === "object"
        ? params.arguments
        : {};
    return okResponse(id, executeToolLocal(store, params.name, args));
  }

  if (method === "resources/read") {
    if (typeof params.uri !== "string") {
      return errResponse(id, -32602, "Missing resource uri");
    }
    try {
      return okResponse(id, readResourceLocal(store, params.uri));
    } catch (err) {
      return errResponse(id, -32602, err?.message || String(err));
    }
  }

  return errResponse(id, -32601, `Method not found: ${method}`);
}
