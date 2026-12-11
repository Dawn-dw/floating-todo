<div align="center">

🌐 **English** | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [한국어](README.ko.md)

<img src="docs/images/banner.svg" alt="Floating Todo · 悬浮待办" width="100%" />

# Floating Todo · 悬浮待办

**A translucent, always-on-top cross-platform desktop todo widget with Day / Week / Month calendar planning and built-in AI Agent MCP support**

> 🪟 **A polished floating todo widget for both Windows & macOS** — pure local storage, zero cloud lock-in, zero ads, open-source, and natively controllable by AI agents via MCP.
>
> 📌 **Upstream Attribution**: This repository is derived from and built upon [BUG-gao/floating-todo](https://github.com/BUG-gao/floating-todo). On top of the original lightweight desktop floating widget, this edition introduces a **Hybrid MCP Server (Streamable HTTP + Node.js `stdio`)**, **Day / Week / Month calendar planning views**, **enhanced natural-language date parsing**, and **right-click context menus with one-click task copy**.

[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-2767c8)](#-download--install)
[![Tauri](https://img.shields.io/badge/built%20with-Tauri%202-ffc131?logo=tauri&logoColor=white)](https://tauri.app)
[![MCP](https://img.shields.io/badge/MCP-Streamable%20HTTP%20%2B%20stdio-1573ff)](docs/MCP.md)
[![Release](https://img.shields.io/badge/release-v0.5.0-success)](../../releases)
[![Stars](https://img.shields.io/github/stars/Dawn-dw/floating-todo?style=social)](../../stargazers)

</div>

---

## 🚀 What's New in This Edition (`v0.5.0`)

### 1. 🤖 Hybrid MCP Server for External AI Agents (`18 Tools + 5 Resources`)

Connect **Claude Desktop, Cursor, Windsurf, Antigravity (AGY), Cline**, or any MCP-compatible AI agent directly to your desktop widget so your AI can read your schedule, plan your week/month, add reminders, check off daily habits, and update your global memo — with **real-time UI synchronization**.

- **Shared Local Data File (`data.json`)**: All tasks, habits, and memos are atomically persisted to a shared local JSON file (with seamless one-time auto-migration from legacy `localStorage`):
  - **Windows**: `%APPDATA%\com.gaopengfei.floating-todo\data.json`
  - **macOS**: `~/Library/Application Support/com.gaopengfei.floating-todo/data.json`
  - **Linux**: `~/.local/share/com.gaopengfei.floating-todo/data.json`
- **Dual Transport Modes**:
  - **Embedded Streamable HTTP MCP** (enabled by default): Starts automatically with the desktop widget at `http://127.0.0.1:21789/mcp` (health check at `/health`). No Node.js required; toggle on/off or change the port in **Settings → AI MCP Service (HTTP)**. Localhost-only (`127.0.0.1`) with strict `Origin` header validation.
  - **Standalone Zero-Dependency Node.js `stdio` MCP** (`mcp-server/index.js`): Automatically proxies to the running desktop widget's HTTP MCP for lock-free instant UI refresh, and seamlessly falls back to direct `data.json` read/write when the widget is closed (full offline support).

#### Quick AI Agent Integration

**Streamable HTTP (when the desktop widget is running):**
```json
{
  "mcpServers": {
    "floating-todo": {
      "url": "http://127.0.0.1:21789/mcp"
    }
  }
}
```

**Standalone `stdio` (works whether the desktop widget is open or closed, Node.js 18+):**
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

> 📖 Full tool schemas, environment variables (`FLOATING_TODO_DATA_PATH`, `FLOATING_TODO_MCP_URL`, `FLOATING_TODO_STANDALONE`), and client guides are available in [docs/MCP.md](docs/MCP.md).

#### Exposed MCP Capabilities

| Category | Tools / Resources |
|---|---|
| **Calendar & Todos** | `list_todos` (filter by `date`, `period: day/week/month`, `startDate`/`endDate`, or legacy `day`), `get_week_plan`, `get_month_plan`, `add_todo` (supports natural-language `quickInput`), `update_todo`, `set_todo_completed`, `move_todo` (any `YYYY-MM-DD`), `delete_todo`, `clear_completed_todos` |
| **Daily Habits & Streaks** | `list_recurring_todos`, `add_recurring_todo`, `set_recurring_completed`, `update_recurring_todo`, `delete_recurring_todo`, `pin_todo_as_recurring`, `unpin_recurring_todo` |
| **Global Memo** | `get_memo`, `update_memo` (`replace` or `append`, optionally auto-expanding the memo drawer) |
| **Read-Only Resources** | `todo://snapshot`, `todo://today`, `todo://week`, `todo://month`, `todo://memo` |

---

### 2. 🗓️ Day / Week / Month Calendar Planning Views

Switch effortlessly between **Day**, **Week**, and **Month** views from the segmented bar at the top of the widget. All todos are stored by exact calendar date (`YYYY-MM-DD` in `itemsByDate`) while preserving full backward compatibility with legacy `itemsByDay` backups.

- **Day View**: Keeps the fast **Today / Tomorrow / Day After Tomorrow** tabs plus `<` / `>` day navigation arrows, custom-date banner, and the **Daily Recurring Habits** card on Today.
- **Week View**: Displays a scannable **Monday – Sunday** 7-day stacked schedule with week navigation, per-day completion badges, and `+` quick-add buttons for any weekday.
- **Month View**: Compact 7-column calendar grid (Monday-first) with subtle status dots (accent for incomplete tasks, green for all completed) and an interactive selected-day agenda right underneath.
- **Enhanced Natural-Language Quick Input**: Automatically parses relative days (`今天`/`明天`/`后天`/`大后天`), weekdays (`本周X`/`下周X`/`周X`), calendar dates (`12月25日`, `2026-12-30`), and reminder times (`15:00`, `下午3点半`, `晚上8点15分`).
- **Smart Cross-Day Rollover**: Overdue incomplete tasks automatically roll forward to Today, while **completed tasks remain on their original dates** so you can review past accomplishments in Week and Month views.

---

### 3. 🖱️ Right-Click Context Menu & One-Click Task Copy

- **Right-click any task row** (in Day, Week, Month views, and Daily Habits) to pop up the context menu directly at your cursor — no need to hunt for the hover `...` button.
- **Copy Task**: One click copies the task's full structured text (title, date/reminder time or daily streak info, and full description) to your clipboard with a clean toast confirmation.
- **Detail & Reschedule Modal**: Edit title, description (URLs automatically become clickable links), reminder time, and reschedule to any calendar date with a native date picker.

---

## 📖 Overview

Most todo apps feel too heavy — forcing logins, complex project trees, and constant window switching. **Floating Todo** takes the opposite approach: an unobtrusive, translucent glassmorphic floating widget that stays right at the corner of your screen so your plan for today, this week, and this month is always one glance away.

<div align="center">
<img src="docs/images/widget.svg" alt="Floating Todo Widget Preview" width="330" />
</div>

<div align="center">
<img src="docs/images/highlights.svg" alt="Feature Highlights" width="100%" />
</div>

---

## ✨ Full Feature List

### Planning & Task Management
- 🗓️ **Day / Week / Month views** backed by exact `YYYY-MM-DD` calendar dates.
- ⌨️ **Global Quick Capture**: Press `⌘⇧Space` (macOS) or `Ctrl+Shift+Space` (Windows) from any app to summon the widget and focus the input bar; press `Esc` to hide.
- 🗣️ **Natural-Language Parsing & Local Notifications**: Auto-detects dates and times and fires native OS reminder notifications when due.
- 🔁 **Daily Recurring Habits + Streak Tracking**: Auto-resets daily, tracks consecutive streaks (`🔥`), and celebrates completions with confetti.
- 🖱️ **Right-Click Context Menu & Copy Task**: Copy full task details, edit, reschedule to any date, pin as daily habit, or delete.
- 🗒️ **Global Memo Drawer**: Persistent scratchpad for links, meeting IDs, and quick notes.
- 💾 **JSON Backup Export / Import**: Purely local, easy migration across machines.

### Window & Appearance
- 📌 Always-on-top mode with adjustable translucency (`20% – 95%`), custom background color, and System / Light / Dark themes.
- 🪟 **Windows Desktop Mode**: Pin the widget to the desktop layer so it stays visible even after `Win+D` without covering fullscreen apps (mutually exclusive with Always-on-Top).
- 🖱️ **Click-Through Mode**: Pass mouse clicks straight through to windows underneath; toggle back anytime from the system tray menu.
- 📐 Resizable from all edges/corners, auto-switches to **Compact Mode** when shrunk, and includes **Launch at Startup**.
- 🧭 Runs quietly in the menu bar / system tray without cluttering the Dock / Taskbar.

---

## 📥 Download & Install

Grab the installer for your platform from [**Releases**](../../releases), or build locally from source:

| Platform | Package | Notes |
|---|---|---|
| 🍎 macOS (Apple Silicon) | `floating-todo_x.x.x_aarch64.dmg` | M-series Macs |
| 🍎 macOS (Intel) | `floating-todo_x.x.x_x64.dmg` | Intel Macs |
| 🪟 Windows | `floating-todo_x.x.x_x64-setup.exe` | Windows 10 / 11 64-bit |

### ⚠️ First-Launch Security Prompt (Unsigned App)

Because this open-source build does not use a paid code-signing certificate, macOS Gatekeeper or Windows SmartScreen may warn on first launch:
- **macOS**: Right-click the app in Applications → **Open** → **Open**, or run:
  ```bash
  sudo xattr -dr com.apple.quarantine "/Applications/悬浮待办.app"
  ```
- **Windows**: Click **More info** → **Run anyway** in the SmartScreen prompt.

---

## 🛠️ Build from Source & Testing

```bash
# Prerequisites: Node.js 18+, Rust (https://rustup.rs)
# Windows also requires Microsoft Visual Studio C++ Build Tools
git clone https://github.com/Dawn-dw/floating-todo.git
cd floating-todo
npm install

npm run dev                                   # Run in development mode
npm run build                                 # Build native desktop executable & installer
npm run mcp                                   # Run standalone Node.js stdio MCP server
npm run test:mcp                              # Run Node.js MCP protocol & store tests
cargo test --manifest-path src-tauri/Cargo.toml  # Run Rust store & HTTP MCP integration tests
```

## 🧱 Tech Stack & Project Structure

- **Framework**: [Tauri 2](https://tauri.app) (Rust backend + native OS WebView frontend)
- **Frontend**: Vanilla HTML / CSS / JavaScript (zero bundler overhead)
- **Persistence**: Atomic local `data.json` (auto-migrated from legacy `localStorage`)
- **MCP Integration**: Embedded pure-Rust Streamable HTTP MCP (`127.0.0.1:21789/mcp`) + zero-dependency Node.js `stdio` MCP (`mcp-server/index.js`)

```text
floating-todo/
├─ src/                         # Frontend UI (index.html / styles.css / main.js)
├─ src-tauri/
│  └─ src/
│     ├─ lib.rs                 # Tauri commands, tray, shortcut, live file watcher
│     ├─ todo_store.rs          # Calendar data store, rollover, NL date/time parser
│     ├─ mcp_protocol.rs        # MCP JSON-RPC 2.0 handler (18 tools + 5 resources)
│     ├─ mcp_http.rs            # Embedded Streamable HTTP MCP server (127.0.0.1)
│     └─ windows_desktop.rs     # Windows Win+D desktop-layer integration
├─ mcp-server/                  # Standalone zero-dependency Node.js stdio MCP + tests
├─ docs/MCP.md                  # Detailed MCP integration & tool reference
└─ .github/workflows/           # Cross-platform macOS & Windows release workflow
```

---

## 🙏 Credits

- Original project by [@BUG-gao](https://github.com/BUG-gao/floating-todo)
- Extended and maintained at [@Dawn-dw/floating-todo](https://github.com/Dawn-dw/floating-todo)
