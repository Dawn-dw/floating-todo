# 悬浮待办 · MCP 接入指南

`floating-todo` 内置混合模式 **MCP（Model Context Protocol）** 支持，供 Claude Desktop、Cursor、Windsurf、Cline、Antigravity 等外部 AI Agent 直接读取和操控你的桌面待办、每天打卡习惯与全局备忘录。

## 架构说明

- **共享本地数据文件**：待办与备忘录数据统一保存在本地 `data.json`（首次升级会自动从旧版 WebView `localStorage` 迁移，不丢失原有数据）：
  - Windows：`%APPDATA%\com.gaopengfei.floating-todo\data.json`
  - macOS：`~/Library/Application Support/com.gaopengfei.floating-todo/data.json`
  - Linux：`~/.local/share/com.gaopengfei.floating-todo/data.json`
- **双接入方式（可按客户端偏好任选其一或同时使用）**：
  1. **内嵌 Streamable HTTP MCP**（默认开启）：随桌面浮窗自动启动，监听 `http://127.0.0.1:21789/mcp`，无需安装 Node.js，调用后桌面浮窗毫秒级实时刷新。可在浮窗 **设置 → AI MCP 服务（HTTP）** 中开关或修改端口。
  2. **独立 Node.js `stdio` MCP**（零第三方 npm 依赖，Node.js 18+ 即可运行）：
     - 浮窗开启时，自动代理到内嵌 HTTP MCP，实现无锁冲突与即时界面刷新；
     - 浮窗未启动时，自动回退直接读写共享 `data.json`，实现完全离线可用；
     - 浮窗后续启动或后台文件监听（每 600ms）会自动加载最新数据。

---

## 接入方式一：Streamable HTTP（推荐用于支持远程/HTTP MCP 的客户端）

确保悬浮待办桌面端已运行（默认自动监听 `21789` 端口，可先访问 `http://127.0.0.1:21789/health` 验证）：

```json
{
  "mcpServers": {
    "floating-todo": {
      "url": "http://127.0.0.1:21789/mcp"
    }
  }
}
```

> 部分客户端使用 `serverUrl` 或 `httpUrl` 字段（如部分 IDE / 插件），填入同样的 `http://127.0.0.1:21789/mcp` 即可。

---

## 接入方式二：独立 `stdio` MCP（通用，兼容所有 MCP 客户端且支持离线调用）

在 Claude Desktop / Cursor / Windsurf / Cline 等客户端的 MCP 配置文件中添加（将路径替换为你本机仓库路径）：

### Windows 示例
```json
{
  "mcpServers": {
    "floating-todo": {
      "command": "node",
      "args": ["D:/work/floating-todo/mcp-server/index.js"]
    }
  }
}
```

### macOS / Linux 示例
```json
{
  "mcpServers": {
    "floating-todo": {
      "command": "node",
      "args": ["/path/to/floating-todo/mcp-server/index.js"]
    }
  }
}
```

### 可选参数与环境变量

| 参数 / 环境变量 | 说明 |
|---|---|
| `--data-path <path>` / `FLOATING_TODO_DATA_PATH` | 自定义 `data.json` 路径（Tauri 桌面端同样支持该环境变量） |
| `--mcp-url <url>` / `FLOATING_TODO_MCP_URL` | 指定运行中的桌面端 HTTP MCP 地址 |
| `--standalone` / `FLOATING_TODO_STANDALONE=1` | 强制直接读写 `data.json`，不尝试 HTTP 代理 |

---

## 可用工具（18 Tools）

### 日历日程与待办管理（天 / 周 / 月 · `YYYY-MM-DD`）

| 工具名 | 说明 |
|---|---|
| `list_todos` | 列出待办（支持 `date: YYYY-MM-DD`、`period: day/week/month`、`startDate/endDate` 或兼容 `day: today/tomorrow/dayAfterTomorrow/all`） |
| `get_week_plan` | 获取指定日期所在周（周一至周日，或按 `weekOffset` 偏移）的完整 7 天日程与进度统计 |
| `get_month_plan` | 获取指定年月（`year`/`month` 或 `monthOffset`）的整月日程、有任务日期清单与统计 |
| `add_todo` | 新增待办，支持 `date: YYYY-MM-DD`、`day`、`time`、`detail`，或自然语言 `quickInput`（如 `"下周三 14:00 评审"`、`"12月25日 发版"`、`"2026-12-30 总结"`） |
| `update_todo` | 修改待办标题、描述或提醒时间（`time: ""` 或 `null` 可清除提醒） |
| `set_todo_completed` | 标记待办完成/取消完成（不传 `completed` 则切换状态） |
| `move_todo` | 将待办移动到任意目标日期（支持 `toDate: YYYY-MM-DD` 或 `toDay: today/tomorrow/dayAfterTomorrow`） |
| `delete_todo` | 删除指定 ID 的待办 |
| `clear_completed_todos` | 一键清除指定日期（`date` / `day`）或全部日期（`all`）的已完成待办 |

### 每天常驻打卡习惯

| 工具名 | 说明 |
|---|---|
| `list_recurring_todos` | 列出所有「每天」打卡习惯、今日完成状态与连胜天数（streak） |
| `add_recurring_todo` | 新增每天打卡习惯（支持可选提醒时间与描述） |
| `set_recurring_completed` | 打卡或取消今日打卡，自动维护连续打卡天数（streak） |
| `update_recurring_todo` | 修改每天习惯的标题、描述或提醒时间 |
| `delete_recurring_todo` | 删除每天习惯 |
| `pin_todo_as_recurring` | 将普通待办设为「每天」常驻习惯 |
| `unpin_recurring_todo` | 将每天习惯取消常驻，转为今天的普通待办 |

### 全局备忘录

| 工具名 | 说明 |
|---|---|
| `get_memo` | 读取全局备忘录内容与展示状态 |
| `update_memo` | 更新全局备忘录（支持 `mode: "replace"` 覆盖或 `"append"` 追加，可选 `enableMemo: true` 自动在浮窗显示） |

---

## 可用资源（5 Resources）

| URI | MIME Type | 说明 |
|---|---|---|
| `todo://snapshot` | `application/json` | 完整待办与备忘录数据快照 |
| `todo://today` | `application/json` | 今日待办与每天打卡汇总 |
| `todo://week` | `application/json` | 本周（周一至周日）完整日程规划与统计 |
| `todo://month` | `application/json` | 本月完整日程规划与统计 |
| `todo://memo` | `text/plain` | 全局备忘录纯文本 |

---

## 安全性

- 内嵌 HTTP MCP 仅绑定在本地回环地址 `127.0.0.1`，不向局域网暴露；
- 内置 `Origin` 校验，拒绝来自非本机网页域名的跨域调用（防范 DNS Rebinding / 恶意网页调用）；
- 独立 `stdio` MCP 仅依赖 Node.js 原生内置模块，无任何第三方 npm 运行时依赖。
