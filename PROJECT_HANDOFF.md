# Project Handoff

## Project Basics
- Name: floating-todo / 悬浮待办
- Purpose: Cross-platform floating desktop todo widget built with Tauri 2, extended with hybrid MCP (Streamable HTTP + Node.js stdio) support for external AI agents.
- Current stage: Personal repository at version 0.5.0.
- Main repo: https://github.com/Dawn-dw/floating-todo
- Upstream origin: Derived from https://github.com/BUG-gao/floating-todo (with hybrid MCP integration added).
- Important URLs: GitHub Releases for distribution, `docs/MCP.md` for MCP integration guide.

## Current Progress
- Completed:
  - macOS/Windows floating todo app with local-only storage, reminders, global shortcut, tray/menu bar integration, Windows desktop mode, autostart, import/export, and cross-platform release workflow.
  - Shared local `data.json` persistence with automatic one-time migration from legacy `localStorage`.
  - Embedded Streamable HTTP MCP server (`127.0.0.1:21789/mcp`, configurable in Settings) with real-time WebView UI refresh.
  - Standalone zero-dependency Node.js `stdio` MCP server (`mcp-server/index.js`) with automatic HTTP proxy when the desktop app is running and direct `data.json` offline fallback.
  - Calendar-based Day / Week (Mon-Sun) / Month grid views storing todos by exact `YYYY-MM-DD` date (`itemsByDate`) with legacy `itemsByDay` mirror and past-completed history preservation.
  - 18 MCP tools (including `get_week_plan`, `get_month_plan`, date/period/range filtering, natural-language date parsing) and 5 MCP resources (`todo://snapshot`, `todo://today`, `todo://week`, `todo://month`, `todo://memo`).
- Not started: Code signing/notarization, optional multi-device sync, custom global shortcut, richer natural language parsing.

## File Structure
- Key directories:
  - `src/`: frontend (`index.html`, `styles.css`, `main.js`)
  - `src-tauri/`: Rust/Tauri backend (`lib.rs`, `todo_store.rs`, `mcp_protocol.rs`, `mcp_http.rs`, `windows_desktop.rs`, `tauri.conf.json`)
  - `mcp-server/`: standalone zero-dependency Node.js `stdio` MCP server (`index.js`, `protocol.js`, `store.js`, `server.test.js`)
  - `docs/`: documentation (`MCP.md`) and assets
  - `.github/workflows/`: cross-platform release workflow (`release.yml`)
  - `legacy-macos-swift/`: archived reference implementation

## Environment and Deployment
- Local commands:
  - `npm install`
  - `npm run dev`
  - `npm run build`
  - `npm run mcp`
  - `npm run test:mcp`
  - `cargo test --manifest-path src-tauri/Cargo.toml`
- Deployment process: GitHub Actions builds macOS and Windows installers for `v*` tags via `.github/workflows/release.yml`.

## Verification Status
- 2026-12-11: `npm run test:mcp` passed (5/5 tests: natural language parsing, cross-day rollover, all 16 tools + 3 resources, real stdio child process handshake, hybrid HTTP proxy & offline fallback).
- 2026-12-11: `cargo test --manifest-path src-tauri/Cargo.toml` passed (6/6 tests including `mcp_http` real TCP roundtrip & Origin validation).
- 2026-12-11: `cargo build --manifest-path src-tauri/Cargo.toml` succeeded cleanly with 0 warnings.
