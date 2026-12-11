<div align="center">

🌐 [English](README.md) | **简体中文** | [日本語](README.ja.md) | [한국어](README.ko.md)

<img src="docs/images/banner.svg" alt="悬浮待办 · Floating Todo" width="100%" />

# 悬浮待办 · Floating Todo

**一个常驻桌面、半透明、始终置顶的跨平台悬浮待办小组件，支持天 / 周 / 月日历规划与 AI Agent MCP 原生联动**

> 🪟 **Windows 与 macOS 都能拥有的高颜值悬浮待办** —— 纯本地存储、不联网、无广告、无登录，且可由外部 AI Agent 通过 MCP 直接读写并实时同步界面。
>
> 📌 **来源说明**：本项目搬运并基于原作者开源仓库 [BUG-gao/floating-todo](https://github.com/BUG-gao/floating-todo) 进行二次开发。在保留原版轻量桌面悬浮体验的基础上，新增了 **混合双模式 MCP 服务（内嵌 Streamable HTTP + 独立零依赖 Node.js `stdio`）**、**天 / 周 / 月三视图日历规划**、**增强自然语言日期解析** 以及 **任务右键上下文菜单与一键复制任务**。

[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-2767c8)](#-下载安装)
[![Tauri](https://img.shields.io/badge/built%20with-Tauri%202-ffc131?logo=tauri&logoColor=white)](https://tauri.app)
[![MCP](https://img.shields.io/badge/MCP-Streamable%20HTTP%20%2B%20stdio-1573ff)](docs/MCP.md)
[![Release](https://img.shields.io/badge/release-v0.5.0-success)](../../releases)
[![Stars](https://img.shields.io/github/stars/Dawn-dw/floating-todo?style=social)](../../stargazers)

</div>

---

## 🚀 本版本核心新增能力（`v0.5.0`）

### 1. 🤖 面向外部 AI Agent 的混合双模式 MCP 服务（`18 Tools + 5 Resources`）

可直接接入 **Claude Desktop、Cursor、Windsurf、Antigravity（AGY）、Cline** 等任意支持 MCP 的外部 AI Agent，让 AI 帮你查看今天/本周/本月日程、自然语言速记待办、移动改期、每天习惯打卡、读写全局备忘录，并且**桌面浮窗实时刷新同步**。

- **统一本地共享数据文件（`data.json`）**：待办、每天打卡与备忘录原子化写入本地 JSON 文件（首次升级自动从旧版 `localStorage` 无感迁移）：
  - **Windows**：`%APPDATA%\com.gaopengfei.floating-todo\data.json`
  - **macOS**：`~/Library/Application Support/com.gaopengfei.floating-todo/data.json`
  - **Linux**：`~/.local/share/com.gaopengfei.floating-todo/data.json`
- **双接入模式按需选用**：
  - **内嵌 Streamable HTTP MCP**（默认开启）：随桌面浮窗自动启动于 `http://127.0.0.1:21789/mcp`（健康检查 `/health`），无需安装 Node.js；可在浮窗 **设置 → AI MCP 服务（HTTP）** 随时开关或修改端口。仅绑定本机回环 `127.0.0.1` 并内置 `Origin` 校验，安全可靠。
  - **独立零依赖 Node.js `stdio` MCP**（`mcp-server/index.js`）：浮窗运行时自动代理到内嵌 HTTP MCP（单写者无锁冲突、毫秒级界面同步）；浮窗关闭时自动回退直接读写共享 `data.json`，实现完全离线可用。

#### 快速接入配置

**Streamable HTTP 模式（推荐用于支持远程/HTTP MCP 的客户端，如 AGY）：**
```json
{
  "mcpServers": {
    "floating-todo": {
      "url": "http://127.0.0.1:21789/mcp"
    }
  }
}
```

**独立 `stdio` 模式（浮窗开/关均可用，仅需 Node.js 18+，无第三方依赖）：**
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

> 📖 完整的工具参数说明、环境变量（`FLOATING_TODO_DATA_PATH`、`FLOATING_TODO_MCP_URL`、`FLOATING_TODO_STANDALONE`）与接入指引详见 [docs/MCP.md](docs/MCP.md)。

#### 对外暴露的 MCP 能力一览

| 分类 | 工具 / 资源 |
|---|---|
| **日历日程与待办** | `list_todos`（支持 `date`、`period: day/week/month`、`startDate`/`endDate` 及兼容 `day`）、`get_week_plan`、`get_month_plan`、`add_todo`（支持自然语言 `quickInput`）、`update_todo`、`set_todo_completed`、`move_todo`（任意 `YYYY-MM-DD`）、`delete_todo`、`clear_completed_todos` |
| **每天打卡与连胜** | `list_recurring_todos`、`add_recurring_todo`、`set_recurring_completed`、`update_recurring_todo`、`delete_recurring_todo`、`pin_todo_as_recurring`、`unpin_recurring_todo` |
| **全局备忘录** | `get_memo`、`update_memo`（支持 `replace` 覆盖 / `append` 追加，可选自动开启界面展示） |
| **只读资源** | `todo://snapshot`、`todo://today`、`todo://week`、`todo://month`、`todo://memo` |

---

### 2. 🗓️ 天 / 周 / 月纯日历规划视图

浮窗顶部新增 **`天` | `周` | `月`** 视图切换栏，所有待办按精确日期 `YYYY-MM-DD`（`itemsByDate`）存储，同时保持对旧版 `itemsByDay` 备份文件的完全向下兼容。

- **天视图**：保留「今天 / 明天 / 后天」三日快捷切页，新增 `<` / `>` 前后翻天、自定义日期提示条与「回到今天」按钮；查看今天时展示「每天常驻打卡」卡片。
- **周视图**：展示 **周一至周日** 7 天日程列表，支持翻看上周/下周、查看每日完成进度徽标，并可点击任意一天右侧 `+` 直接向该日添加待办。
- **月视图**：紧凑 **7 列月历格子**（周一为首列），通过圆点区分有未完成任务/已全部完成的日期，点击任意日期立即在下方查看与操作当天议程。
- **增强自然语言速记**：自动识别相对日期（`今天`/`明天`/`后天`/`大后天`）、星期（`本周X`/`下周X`/`周X`）、具体日期（`12月25日`、`2026-12-30`）以及提醒时间（`15:00`、`下午3点半`、`晚上8点15分`）。
- **智能跨天滚动**：过期未完成任务自动顺延到今天底部，**历史已完成任务则保留在原日期**，方便在周/月视图回看完成记录。

---

### 3. 🖱️ 任务右键上下文菜单与一键复制任务

- **右键任意任务行即弹菜单**：在天/周/月视图及「每天」常驻习惯上右键，菜单直接在鼠标位置弹出，无需再寻找悬停的 `...` 按钮（原 `...` 按钮仍保留）。
- **一键「复制任务」**：自动组装任务标题、日期/提醒时间（或每天连胜信息）及完整描述写入剪贴板，并弹出「已复制任务内容」轻提示。
- **详情与改期弹窗**：支持编辑标题、描述（网址自动变为可点击链接）、提醒时间，并可通过原生日期选择器将任务改期到任意日期。

---

## 📖 项目简介

很多待办 App 太「重」：要登录、要建项目、要切窗口才能看一眼。**悬浮待办**反着来——它是一个**永远飘在桌面上、半透明、不打扰**的小浮窗，让你写文档、开会、敲代码时一眼看清今天、本周与本月的安排。

<div align="center">
<img src="docs/images/widget.svg" alt="悬浮待办界面预览" width="330" />
</div>

<div align="center">
<img src="docs/images/highlights.svg" alt="功能亮点" width="100%" />
</div>

---

## ✨ 完整功能

### 日程与待办管理
- 🗓️ **天 / 周 / 月三视图规划**，所有待办按 `YYYY-MM-DD` 精确归档。
- ⌨️ **全局快捷键秒记**：任意应用按 `⌘⇧Space`（Windows 为 `Ctrl+Shift+Space`）唤起并聚焦输入框；`Esc` 收起。
- 🗣️ **自然语言解析 + 到点本地通知**：自动识别日期与时间，到点弹出系统提醒。
- 🔁 **每天常驻习惯 + 连续打卡**：每天自动重置、累计连胜天数（`🔥`）、完成撒花鼓励。
- 🖱️ **右键菜单 + 一键复制**：复制任务全文、编辑详情/改期、设为每天或删除。
- 🗒️ **全局备忘录**：不随日期切换的常驻便签，自动保存。
- 💾 **JSON 导出 / 导入备份**：纯本地、无云端依赖，换机迁移轻松无忧。

### 窗口与外观
- 📌 始终置顶、透明度可调（`20% – 95%`）、自定义背景色、跟随系统/浅色/深色主题。
- 🪟 **Windows 桌面固定**：开启后进入桌面层，`Win+D` 显示桌面时依然可见且不遮挡全屏应用（与始终置顶互斥）。
- 🖱️ **鼠标穿透**：点击直接穿透到下层窗口，可从系统托盘随时关闭。
- 📐 四边四角拖拽缩放、缩小时自动进入紧凑模式、支持开机自启动。
- 🧭 托盘 / 菜单栏常驻，不占任务栏 / 程序坞。

---

## 📥 下载安装

前往 [**Releases**](../../releases) 下载对应平台安装包，或直接从源码构建：

| 平台 | 安装包 | 说明 |
|---|---|---|
| 🍎 macOS (Apple 芯片) | `floating-todo_x.x.x_aarch64.dmg` | M 系列芯片 |
| 🍎 macOS (Intel) | `floating-todo_x.x.x_x64.dmg` | Intel 芯片 |
| 🪟 Windows | `floating-todo_x.x.x_x64-setup.exe` | Win10 / 11 64 位 |

### ⚠️ 首次打开未签名应用提示

由于开源版本未购买付费签名证书，首次打开时系统可能弹出拦截提示：
- **macOS**：在「应用程序」右键 **悬浮待办** → **打开** → 再点一次 **打开**；或终端执行：
  ```bash
  sudo xattr -dr com.apple.quarantine "/Applications/悬浮待办.app"
  ```
- **Windows**：在 SmartScreen 提示框点击 **「更多信息」→「仍要运行」** 即可。

---

## 🛠️ 从源码构建与测试

```bash
# 前置依赖：Node.js 18+、Rust（https://rustup.rs）
# Windows 还需安装 Microsoft Visual Studio C++ Build Tools
git clone https://github.com/Dawn-dw/floating-todo.git
cd floating-todo
npm install

npm run dev                                      # 开发模式
npm run build                                    # 构建当前平台可执行文件与安装包
npm run mcp                                      # 启动独立 Node.js stdio MCP 服务
npm run test:mcp                                 # 运行 Node.js MCP 协议与存储测试
cargo test --manifest-path src-tauri/Cargo.toml  # 运行 Rust 存储与 HTTP MCP 集成测试
```

## 🧱 技术栈与目录结构

- **框架**：[Tauri 2](https://tauri.app)（Rust 后端 + 系统原生 WebView 前端）
- **前端**：原生 HTML / CSS / JavaScript（无打包构建负担）
- **持久化**：本地原子写入 `data.json`（自动迁移旧版 `localStorage`）
- **MCP 集成**：Rust 内嵌 Streamable HTTP MCP（`127.0.0.1:21789/mcp`）+ 零依赖 Node.js `stdio` MCP（`mcp-server/index.js`）

```text
floating-todo/
├─ src/                         # 前端界面（index.html / styles.css / main.js）
├─ src-tauri/
│  └─ src/
│     ├─ lib.rs                 # Tauri 命令、托盘、快捷键与文件监听同步
│     ├─ todo_store.rs          # 日历数据存储、跨天滚动、自然语言解析
│     ├─ mcp_protocol.rs        # MCP JSON-RPC 2.0 处理器（18 工具 + 5 资源）
│     ├─ mcp_http.rs            # 内嵌 Streamable HTTP MCP 服务（127.0.0.1）
│     └─ windows_desktop.rs     # Windows Win+D 桌面层固定实现
├─ mcp-server/                  # 独立零依赖 Node.js stdio MCP 服务与测试
├─ docs/MCP.md                  # MCP 接入与完整工具说明文档
└─ .github/workflows/           # macOS / Windows 跨平台发布工作流
```

---

## 🙏 致谢

- 原项目作者：[@BUG-gao/floating-todo](https://github.com/BUG-gao/floating-todo)
- 本仓库二次开发与维护：[@Dawn-dw/floating-todo](https://github.com/Dawn-dw/floating-todo)
