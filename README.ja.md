<div align="center">

🌐 [English](README.md) | [简体中文](README.zh-CN.md) | **日本語** | [한국어](README.ko.md)

<img src="docs/images/banner.svg" alt="Floating Todo · 悬浮待办" width="100%" />

# Floating Todo · 悬浮待办

**日・週・月のカレンダー計画と AI Agent 向け MCP サーバーを内蔵した、半透明・最前面表示のクロスプラットフォーム・デスクトップ ToDo ウィジェット**

> 🪟 **Windows・macOS 両対応の洗練されたフローティング ToDo ウィジェット** —— 完全ローカル保存・クラウド不要・広告なし・オープンソース。さらに MCP 経由で外部 AI エージェントから直接操作できます。
>
> 📌 **派生元クレジット**：本リポジトリは [BUG-gao/floating-todo](https://github.com/BUG-gao/floating-todo) をベースに機能拡張したものです。オリジナルの軽量なデスクトップ常駐体験を活かしつつ、**ハイブリッド MCP サーバー（内蔵 Streamable HTTP + 独立 Node.js `stdio`）**、**日・週・月のカレンダー計画ビュー**、**拡張された自然言語日付解析**、および **タスクの右クリックメニューとワンクリックコピー機能** を追加しています。

[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-2767c8)](#-ダウンロードとインストール)
[![Tauri](https://img.shields.io/badge/built%20with-Tauri%202-ffc131?logo=tauri&logoColor=white)](https://tauri.app)
[![MCP](https://img.shields.io/badge/MCP-Streamable%20HTTP%20%2B%20stdio-1573ff)](docs/MCP.md)
[![Release](https://img.shields.io/badge/release-v0.5.0-success)](../../releases)
[![Stars](https://img.shields.io/github/stars/Dawn-dw/floating-todo?style=social)](../../stargazers)

</div>

---

## 🚀 本エディションの主な新機能（`v0.5.0`）

### 1. 🤖 外部 AI エージェント向けハイブリッド MCP サーバー（`18 Tools + 5 Resources`）

**Claude Desktop、Cursor、Windsurf、Antigravity（AGY）、Cline** など MCP 対応の AI エージェントとデスクトップウィジェットを直接連携できます。AI が今日・今週・今月の予定確認、タスク追加・日程変更、毎日の習慣チェック、グローバルメモ更新を行うと、**デスクトップ画面にリアルタイム反映**されます。

- **共有ローカルデータファイル（`data.json`）**：すべてのタスク・習慣・メモをローカルの JSON ファイルにアトミック保存します（旧版 `localStorage` からの自動移行にも対応）：
  - **Windows**：`%APPDATA%\com.gaopengfei.floating-todo\data.json`
  - **macOS**：`~/Library/Application Support/com.gaopengfei.floating-todo/data.json`
  - **Linux**：`~/.local/share/com.gaopengfei.floating-todo/data.json`
- **2 つの接続方式（ハイブリッド構成）**：
  - **内蔵 Streamable HTTP MCP**（デフォルト有効）：アプリ起動と同時に `http://127.0.0.1:21789/mcp` で待ち受け（ヘルスチェック `/health`）。Node.js 不要で、**設定 → AI MCP サービス（HTTP）** から ON/OFF やポート変更が可能です。ローカルループバック（`127.0.0.1`）限定＋`Origin` 検証で安全性も確保しています。
  - **依存関係ゼロの独立 Node.js `stdio` MCP**（`mcp-server/index.js`）：アプリ起動中は内蔵 HTTP MCP に自動プロキシして即時同期し、アプリ終了時は共有 `data.json` を直接読み書きするオフライン動作に自動フォールバックします。

#### クイック接続設定

**Streamable HTTP 方式（アプリ起動時に利用、AGY などに最適）：**
```json
{
  "mcpServers": {
    "floating-todo": {
      "url": "http://127.0.0.1:21789/mcp"
    }
  }
}
```

**独立 `stdio` 方式（アプリの起動状態に関わらず利用可能、Node.js 18+）：**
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

> 📖 全ツールのスキーマ、環境変数（`FLOATING_TODO_DATA_PATH`、`FLOATING_TODO_MCP_URL`、`FLOATING_TODO_STANDALONE`）、クライアント別ガイドの詳細は [docs/MCP.md](docs/MCP.md) をご覧ください。

#### 提供する MCP ツール・リソース一覧

| カテゴリ | ツール / リソース |
|---|---|
| **カレンダー & タスク** | `list_todos`（`date`、`period: day/week/month`、`startDate`/`endDate`、互換 `day` 指定対応）、`get_week_plan`、`get_month_plan`、`add_todo`（自然言語 `quickInput` 対応）、`update_todo`、`set_todo_completed`、`move_todo`（任意の `YYYY-MM-DD` へ移動）、`delete_todo`、`clear_completed_todos` |
| **毎日の習慣 & 連続記録** | `list_recurring_todos`、`add_recurring_todo`、`set_recurring_completed`、`update_recurring_todo`、`delete_recurring_todo`、`pin_todo_as_recurring`、`unpin_recurring_todo` |
| **グローバルメモ** | `get_memo`、`update_memo`（`replace` 上書き / `append` 追記、自動表示切替オプション対応） |
| **読み取り専用リソース** | `todo://snapshot`、`todo://today`、`todo://week`、`todo://month`、`todo://memo` |

---

### 2. 🗓️ 日・週・月のカレンダー計画ビュー

ウィジェット上部のスイッチャーから **日（天）・週（周）・月（月）** をワンクリックで切り替えられます。すべてのタスクは正確な日付キー（`YYYY-MM-DD` / `itemsByDate`）で管理され、旧版 `itemsByDay` バックアップとの後方互換性も維持されています。

- **日ビュー**：定番の「今日・明日・明後日」クイックタブに加え、`<` / `>` での前後日移動、任意日付バナー、「今日」表示時の毎日習慣カードを備えています。
- **週ビュー**：**月曜〜日曜**の 7 日間スケジュールを一覧表示。前週・次週への切り替え、日ごとの完了バッジ、各曜日の `+` ボタンからの即時追加に対応します。
- **月ビュー**：月曜始まりの **7 列コンパクト月間カレンダー**。未完了／全完了をドットで可視化し、日付をクリックすると下部にその日の予定一覧を即座に表示します。
- **自然言語クイック入力の強化**：相対日（`今天`/`明天`/`后天`/`大后天`）、曜日（`本周X`/`下周X`/`周X`）、日付（`12月25日`、`2026-12-30`）、時刻（`15:00`、`下午3点半`）を自動認識して該当日に振り分けます。
- **スマートな日付繰り越し**：過去の未完了タスクは自動的に今日の末尾へ繰り越され、**過去の完了済みタスクは元の記録日に残る**ため、週・月ビューで達成履歴を振り返れます。

---

### 3. 🖱️ タスク右クリックメニュー & ワンクリックコピー

- **タスク行を右クリックして即メニュー表示**：日・週・月ビューおよび毎日の習慣アイテムのどこでも右クリックするだけで、カーソル位置にコンテキストメニューが表示されます（従来の `...` ボタンも引き続き利用可能）。
- **タスクをコピー**：タイトル・日付／リマインダー時刻（または連続達成日数）・詳細説明を整形してクリップボードへ一括コピーし、トースト通知でフィードバックします。
- **詳細・日程変更ダイアログ**：タイトル、詳細（URL はクリック可能リンクに自動変換）、リマインダー時刻、および任意の日付への変更をまとめて行えます。

---

## 📖 概要

多くの ToDo アプリはログインや複雑なプロジェクト管理が必要で重くなりがちです。**Floating Todo** は画面の隅に半透明で静かに常駐し、作業を邪魔することなく今日・今週・今月の予定を一目で確認・更新できる軽量ウィジェットです。

<div align="center">
<img src="docs/images/widget.svg" alt="Floating Todo プレビュー" width="330" />
</div>

<div align="center">
<img src="docs/images/highlights.svg" alt="主なハイライト" width="100%" />
</div>

---

## ✨ 機能一覧

### スケジュール・タスク管理
- 🗓️ **`YYYY-MM-DD` ベースの 日 / 週 / 月 ビュー**。
- ⌨️ **グローバルショートカットで即入力**：任意のアプリから `⌘⇧Space`（Windows は `Ctrl+Shift+Space`）で即起動・入力欄フォーカス、`Esc` で格納。
- 🗣️ **自然言語解析 & ローカル通知リマインダー**：指定時刻になると OS 標準通知でお知らせ。
- 🔁 **毎日の常駐習慣 & 連続記録（Streak）**：毎日自動リセット、連続日数カウント（`🔥`）、完了時の紙吹雪アニメーション。
- 🖱️ **右クリックメニュー & タスク全文コピー**：コピー・編集・日程変更・毎日習慣化・削除をすばやく操作。
- 🗒️ **グローバルメモ**：日付に縛られない常設メモ帳（自動保存）。
- 💾 **JSON エクスポート / インポート**：完全ローカルで他端末への移行も簡単。

### ウィンドウ・外観
- 📌 最前面表示、透明度調整（`20% – 95%`）、カスタム背景色、システム連動／ライト／ダークテーマ。
- 🪟 **Windows デスクトップ固定モード**：`Win+D` でデスクトップ表示してもウィジェットが残る専用レイヤーモード（最前面表示とは排他）。
- 🖱️ **クリック透過モード**：ウィジェット越しの操作が可能（タスクトレイメニューからいつでも解除可能）。
- 📐 四辺・四隅のドラッグリサイズ、縮小時の自動コンパクトモード、OS 起動時の自動起動に対応。
- 🧭 メニューバー／システムトレイ常駐で Dock やタスクバーを占有しません。

---

## 📥 ダウンロードとインストール

[**Releases**](../../releases) から対応プラットフォームのインストーラーをダウンロードするか、ソースからビルドしてください：

| プラットフォーム | パッケージ | 備考 |
|---|---|---|
| 🍎 macOS (Apple Silicon) | `floating-todo_x.x.x_aarch64.dmg` | M シリーズ Mac |
| 🍎 macOS (Intel) | `floating-todo_x.x.x_x64.dmg` | Intel Mac |
| 🪟 Windows | `floating-todo_x.x.x_x64-setup.exe` | Windows 10 / 11 64-bit |

### ⚠️ 未署名アプリの初回起動について

有料のコード署名証明書を使用していないため、初回起動時に OS の警告が表示される場合があります：
- **macOS**：「アプリケーション」フォルダで右クリック → **開く** → 再度 **開く** を選択するか、以下を実行してください：
  ```bash
  sudo xattr -dr com.apple.quarantine "/Applications/悬浮待办.app"
  ```
- **Windows**：SmartScreen の画面で **「詳細情報」→「実行」** をクリックしてください。

---

## 🛠️ ソースからのビルドとテスト

```bash
# 必要環境: Node.js 18+, Rust (https://rustup.rs)
# Windows では Microsoft Visual Studio C++ Build Tools が必要です
git clone https://github.com/Dawn-dw/floating-todo.git
cd floating-todo
npm install

npm run dev                                      # 開発モード起動
npm run build                                    # 実行ファイル & インストーラーのビルド
npm run mcp                                      # 独立 Node.js stdio MCP サーバー起動
npm run test:mcp                                 # Node.js MCP プロトコル・ストアテスト
cargo test --manifest-path src-tauri/Cargo.toml  # Rust ストア & HTTP MCP 統合テスト
```

## 🧱 技術スタックとディレクトリ構成

- **フレームワーク**：[Tauri 2](https://tauri.app)（Rust バックエンド + OS ネイティブ WebView）
- **フロントエンド**：Vanilla HTML / CSS / JavaScript（バンドラー不要）
- **データ永続化**：ローカル `data.json` へのアトミック書き込み（旧 `localStorage` から自動移行）
- **MCP 連携**：Rust 内蔵 Streamable HTTP MCP（`127.0.0.1:21789/mcp`）+ 依存ゼロ Node.js `stdio` MCP（`mcp-server/index.js`）

```text
floating-todo/
├─ src/                         # フロントエンド UI (index.html / styles.css / main.js)
├─ src-tauri/
│  └─ src/
│     ├─ lib.rs                 # Tauri コマンド、トレイ、ショートカット、ファイル監視
│     ├─ todo_store.rs          # カレンダーデータ管理、日付繰り越し、自然言語解析
│     ├─ mcp_protocol.rs        # MCP JSON-RPC 2.0 ハンドラー (18 Tools + 5 Resources)
│     ├─ mcp_http.rs            # 内蔵 Streamable HTTP MCP サーバー (127.0.0.1)
│     └─ windows_desktop.rs     # Windows Win+D デスクトップ固定機能
├─ mcp-server/                  # 独立 Node.js stdio MCP サーバー & テスト
├─ docs/MCP.md                  # MCP 連携・ツール詳細ドキュメント
└─ .github/workflows/           # macOS / Windows クロスプラットフォームビルド設定
```

---

## 🙏 クレジット

- オリジナルプロジェクト：[@BUG-gao/floating-todo](https://github.com/BUG-gao/floating-todo)
- 本拡張版のメンテナンス：[@Dawn-dw/floating-todo](https://github.com/Dawn-dw/floating-todo)
