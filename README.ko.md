<div align="center">

🌐 [English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | **한국어**

<img src="docs/images/banner.svg" alt="Floating Todo · 悬浮待办" width="100%" />

# Floating Todo · 悬浮待办

**일간 / 주간 / 월간 캘린더 일정 관리와 AI 에이전트용 MCP 서버를 내장한 반투명·항상 위 크로스 플랫폼 데스크톱 할 일 위젯**

> 🪟 **Windows와 macOS 모두를 위한 깔끔한 플로팅 할 일 위젯** —— 100% 로컬 저장, 로그인 없음, 광고 없음, 오픈소스이며 MCP를 통해 외부 AI 에이전트가 실시간으로 일정을 읽고 관리할 수 있습니다.
>
> 📌 **출처 안내**: 본 저장소는 오픈소스 프로젝트 [BUG-gao/floating-todo](https://github.com/BUG-gao/floating-todo)를 기반으로 확장 개발되었습니다. 기존의 가벼운 데스크톱 플로팅 위젯 경험 위에 **하이브리드 MCP 서버(내장 Streamable HTTP + 독립 Node.js `stdio`)**, **일간 / 주간 / 월간 캘린더 뷰**, **향상된 자연어 날짜 파싱**, 그리고 **작업 우클릭 컨텍스트 메뉴 및 원클릭 복사 기능**을 새롭게 추가했습니다.

[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-2767c8)](#-다운로드-및-설치)
[![Tauri](https://img.shields.io/badge/built%20with-Tauri%202-ffc131?logo=tauri&logoColor=white)](https://tauri.app)
[![MCP](https://img.shields.io/badge/MCP-Streamable%20HTTP%20%2B%20stdio-1573ff)](docs/MCP.md)
[![Release](https://img.shields.io/badge/release-v0.5.0-success)](../../releases)
[![Stars](https://img.shields.io/github/stars/Dawn-dw/floating-todo?style=social)](../../stargazers)

</div>

---

## 🚀 이번 버전의 핵심 신규 기능 (`v0.5.0`)

### 1. 🤖 외부 AI 에이전트를 위한 하이브리드 MCP 서버 (`18 Tools + 5 Resources`)

**Claude Desktop, Cursor, Windsurf, Antigravity(AGY), Cline** 등 MCP를 지원하는 AI 에이전트를 데스크톱 위젯에 바로 연결할 수 있습니다. AI가 오늘/이번 주/이번 달 일정을 조회하고, 할 일을 추가·이동하고, 매일 습관을 체크하거나 글로벌 메모를 수정하면 **데스크톱 위젯 화면이 실시간으로 동기화**됩니다.

- **공유 로컬 데이터 파일 (`data.json`)**: 모든 할 일·습관·메모가 로컬 JSON 파일에 원자적으로 저장됩니다(기존 `localStorage` 데이터 자동 마이그레이션 지원):
  - **Windows**: `%APPDATA%\com.gaopengfei.floating-todo\data.json`
  - **macOS**: `~/Library/Application Support/com.gaopengfei.floating-todo/data.json`
  - **Linux**: `~/.local/share/com.gaopengfei.floating-todo/data.json`
- **듀얼 전송 모드 (하이브리드 아키텍처)**:
  - **내장 Streamable HTTP MCP** (기본 활성화): 앱 실행 시 `http://127.0.0.1:21789/mcp`에서 자동 시작됩니다(상태 확인 `/health`). Node.js 설치가 필요 없으며 **설정 → AI MCP 서비스(HTTP)**에서 켜기/끄기 및 포트 변경이 가능합니다. 로컬 루프백(`127.0.0.1`) 전용 바인딩과 `Origin` 헤더 검증으로 안전합니다.
  - **무의존성 독립 Node.js `stdio` MCP** (`mcp-server/index.js`): 데스크톱 위젯이 실행 중이면 내장 HTTP MCP로 자동 프록시하여 충돌 없이 즉시 UI를 갱신하고, 위젯이 꺼져 있으면 공유 `data.json`을 직접 읽고 쓰는 오프라인 모드로 자동 전환됩니다.

#### 빠른 AI 에이전트 연동 설정

**Streamable HTTP 모드 (위젯 실행 중 사용, AGY 등에 권장):**
```json
{
  "mcpServers": {
    "floating-todo": {
      "url": "http://127.0.0.1:21789/mcp"
    }
  }
}
```

**독립 `stdio` 모드 (위젯 실행 여부와 무관하게 오프라인에서도 동작, Node.js 18+):**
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

> 📖 전체 도구 스키마, 환경 변수(`FLOATING_TODO_DATA_PATH`, `FLOATING_TODO_MCP_URL`, `FLOATING_TODO_STANDALONE`) 및 클라이언트별 상세 가이드는 [docs/MCP.md](docs/MCP.md)를 참고하세요.

#### 제공되는 MCP 도구 및 리소스

| 분류 | 도구 / 리소스 |
|---|---|
| **캘린더 & 할 일** | `list_todos` (`date`, `period: day/week/month`, `startDate`/`endDate`, 호환 `day` 필터 지원), `get_week_plan`, `get_month_plan`, `add_todo` (자연어 `quickInput` 지원), `update_todo`, `set_todo_completed`, `move_todo` (임의의 `YYYY-MM-DD` 이동), `delete_todo`, `clear_completed_todos` |
| **매일 습관 & 연속 기록** | `list_recurring_todos`, `add_recurring_todo`, `set_recurring_completed`, `update_recurring_todo`, `delete_recurring_todo`, `pin_todo_as_recurring`, `unpin_recurring_todo` |
| **글로벌 메모** | `get_memo`, `update_memo` (`replace` 덮어쓰기 / `append` 추가, 위젯 메모 영역 자동 펼치기 옵션) |
| **읽기 전용 리소스** | `todo://snapshot`, `todo://today`, `todo://week`, `todo://month`, `todo://memo` |

---

### 2. 🗓️ 일간 / 주간 / 월간 캘린더 일정 뷰

위젯 상단 전환 바에서 **일간(天) · 주간(周) · 월간(月)** 뷰를 자유롭게 전환할 수 있습니다. 모든 할 일은 정확한 날짜(`YYYY-MM-DD`, `itemsByDate`) 기준으로 저장되며, 기존 `itemsByDay` 백업 포맷과도 완벽히 호환됩니다.

- **일간 뷰**: 기존의 「오늘 / 내일 / 모레」 빠른 탭과 `<` / `>` 날짜 이동 버튼, 임의 날짜 배너, 오늘 화면의 매일 습관 카드를 제공합니다.
- **주간 뷰**: **월요일 ~ 일요일** 7일 일정을 한눈에 보여줍니다. 이전/다음 주 이동, 요일별 완료 배지, 각 요일 우측 `+` 버튼으로 해당 날짜에 바로 추가할 수 있습니다.
- **월간 뷰**: 월요일 시작 **7열 컴팩트 월력 그리드**로 미완료/완료 상태를 점(dot)으로 표시하며, 원하는 날짜를 클릭하면 하단에서 해당 날짜 일정을 바로 조회·편집할 수 있습니다.
- **강화된 자연어 빠른 입력**: 상대 날짜(`今天`/`明天`/`后天`/`大后天`), 요일(`本周X`/`下周X`/`周X`), 특정 날짜(`12月25日`, `2026-12-30`), 시간(`15:00`, `下午3点半`)을 자동 파싱해 해당 날짜에 등록합니다.
- **스마트 날짜 롤오버**: 지난 날짜의 미완료 항목은 자동으로 오늘 목록 하단으로 이월되며, **완료된 항목은 원래 날짜에 기록으로 보존**되어 주간/월간 뷰에서 지난 성과를 돌아볼 수 있습니다.

---

### 3. 🖱️ 작업 우클릭 컨텍스트 메뉴 & 원클릭 복사

- **작업 항목 우클릭 메뉴**: 일간/주간/월간 뷰 및 매일 습관 항목 어디서나 마우스 우클릭만으로 커서 위치에 메뉴가 즉시 열립니다(기존 `...` 버튼도 그대로 유지).
- **작업 복사**: 제목, 날짜/알림 시간(또는 연속 달성 일수), 상세 설명 전체를 깔끔하게 조합해 클립보드로 복사하며 토스트 알림으로 확인을 제공합니다.
- **상세 편집 및 일정 변경 모달**: 제목, 설명(URL은 클릭 가능한 링크로 자동 변환), 알림 시간, 캘린더 날짜 선택기를 통한 일정 이동을 한 번에 처리할 수 있습니다.

---

## 📖 프로젝트 소개

대부분의 할 일 앱은 로그인, 복잡한 프로젝트 구조, 잦은 창 전환 때문에 무겁게 느껴집니다. **Floating Todo**는 화면 한켠에 반투명으로 조용히 떠 있으면서 작업 흐름을 방해하지 않고 오늘·이번 주·이번 달의 계획을 한눈에 확인할 수 있게 해줍니다.

<div align="center">
<img src="docs/images/widget.svg" alt="Floating Todo 위젯 미리보기" width="330" />
</div>

<div align="center">
<img src="docs/images/highlights.svg" alt="주요 기능 하이라이트" width="100%" />
</div>

---

## ✨ 전체 기능

### 일정 및 할 일 관리
- 🗓️ **`YYYY-MM-DD` 기반 일간 / 주간 / 월간 뷰**.
- ⌨️ **글로벌 단축키 빠른 기록**: 어느 앱에서나 `⌘⇧Space`(Windows: `Ctrl+Shift+Space`)로 즉시 호출·입력 포커스, `Esc`로 숨김.
- 🗣️ **자연어 파싱 + 로컬 시스템 알림**: 지정한 시간에 OS 알림 팝업 표시.
- 🔁 **매일 습관 & 연속 기록(Streak)**: 매일 자동 초기화, 연속 달성일(`🔥`) 집계, 완료 시 컨페티 애니메이션.
- 🖱️ **우클릭 메뉴 + 원클릭 복사**: 전체 내용 복사, 편집/일정 변경, 매일 습관 고정, 삭제.
- 🗒️ **글로벌 메모**: 날짜와 무관하게 유지되는 자동 저장 메모장.
- 💾 **JSON 백업 내보내기 / 가져오기**: 완전 로컬 방식으로 기기 이전 간편.

### 창 제어 및 외관
- 📌 항상 위 고정, 투명도 조절(`20% – 95%`), 사용자 지정 배경색, 시스템/라이트/다크 테마.
- 🪟 **Windows 바탕화면 고정 모드**: `Win+D`로 바탕화면을 표시해도 위젯이 유지되며 전체 화면 앱을 가리지 않습니다(항상 위 모드와 상호 배타적).
- 🖱️ **마우스 클릭 통과 모드**: 위젯 아래 창을 그대로 클릭할 수 있으며 시스템 트레이 메뉴에서 언제든 해제할 수 있습니다.
- 📐 모든 테두리/모서리 크기 조절, 축소 시 자동 컴팩트 모드 전환, OS 시작 시 자동 실행 지원.
- 🧭 메뉴 막대 / 시스템 트레이 상주(Dock·작업 표시줄 미점유).

---

## 📥 다운로드 및 설치

[**Releases**](../../releases) 페이지에서 OS에 맞는 설치 파일을 다운로드하거나 소스에서 직접 빌드하세요:

| 플랫폼 | 패키지 | 비고 |
|---|---|---|
| 🍎 macOS (Apple Silicon) | `floating-todo_x.x.x_aarch64.dmg` | M 시리즈 Mac |
| 🍎 macOS (Intel) | `floating-todo_x.x.x_x64.dmg` | Intel Mac |
| 🪟 Windows | `floating-todo_x.x.x_x64-setup.exe` | Windows 10 / 11 64-bit |

### ⚠️ 서명되지 않은 앱 최초 실행 안내

유료 코드 서명 인증서를 사용하지 않으므로 최초 실행 시 OS 보안 경고가 표시될 수 있습니다:
- **macOS**: 응용 프로그램 폴더에서 우클릭 → **열기** → 다시 **열기** 클릭, 또는 터미널에서 실행:
  ```bash
  sudo xattr -dr com.apple.quarantine "/Applications/悬浮待办.app"
  ```
- **Windows**: SmartScreen 창에서 **추가 정보 → 실행**을 클릭하세요.

---

## 🛠️ 소스 빌드 및 테스트

```bash
# 사전 요구 사항: Node.js 18+, Rust (https://rustup.rs)
# Windows에서는 Microsoft Visual Studio C++ Build Tools가 필요합니다
git clone https://github.com/Dawn-dw/floating-todo.git
cd floating-todo
npm install

npm run dev                                      # 개발 모드 실행
npm run build                                    # 실행 파일 및 설치 프로그램 빌드
npm run mcp                                      # 독립 Node.js stdio MCP 서버 실행
npm run test:mcp                                 # Node.js MCP 프로토콜 및 스토어 테스트
cargo test --manifest-path src-tauri/Cargo.toml  # Rust 스토어 및 HTTP MCP 통합 테스트
```

## 🧱 기술 스택 및 프로젝트 구조

- **프레임워크**: [Tauri 2](https://tauri.app) (Rust 백엔드 + OS 네이티브 WebView)
- **프론트엔드**: 순수 HTML / CSS / JavaScript (번들러 없음)
- **데이터 저장**: 로컬 `data.json` 원자적 저장 (기존 `localStorage` 자동 마이그레이션)
- **MCP 통합**: Rust 내장 Streamable HTTP MCP (`127.0.0.1:21789/mcp`) + 무의존성 Node.js `stdio` MCP (`mcp-server/index.js`)

```text
floating-todo/
├─ src/                         # 프론트엔드 UI (index.html / styles.css / main.js)
├─ src-tauri/
│  └─ src/
│     ├─ lib.rs                 # Tauri 커맨드, 트레이, 단축키, 외부 파일 감시
│     ├─ todo_store.rs          # 캘린더 데이터 저장소, 롤오버, 자연어 파서
│     ├─ mcp_protocol.rs        # MCP JSON-RPC 2.0 핸들러 (18 Tools + 5 Resources)
│     ├─ mcp_http.rs            # 내장 Streamable HTTP MCP 서버 (127.0.0.1)
│     └─ windows_desktop.rs     # Windows Win+D 바탕화면 고정 레이어
├─ mcp-server/                  # 독립 Node.js stdio MCP 서버 및 테스트
├─ docs/MCP.md                  # MCP 연동 및 도구 상세 문서
└─ .github/workflows/           # macOS / Windows 크로스 플랫폼 릴리스 워크플로
```

---

## 🙏 크레딧

- 원본 프로젝트: [@BUG-gao/floating-todo](https://github.com/BUG-gao/floating-todo)
- 확장 개발 및 유지보수: [@Dawn-dw/floating-todo](https://github.com/Dawn-dw/floating-todo)
