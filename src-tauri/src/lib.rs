use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, Position, Size,
    State,
};
use tauri_plugin_dialog::DialogExt;

mod mcp_http;
mod mcp_protocol;
mod todo_store;

#[cfg(target_os = "windows")]
mod windows_desktop;

use mcp_http::{McpServerManager, McpServerStatus};
use todo_store::{SharedStore, DEFAULT_MCP_PORT};

const ORB_LOGICAL_SIZE: f64 = 72.0;

#[derive(Clone, Copy)]
struct SavedBounds {
    size: PhysicalSize<u32>,
    position: PhysicalPosition<i32>,
}

struct AppRuntime {
    store: Arc<SharedStore>,
    mcp: Arc<McpServerManager>,
    saved_bounds: Mutex<Option<SavedBounds>>,
    collapsed: Mutex<bool>,
}

fn resolve_data_path(app: &AppHandle) -> PathBuf {
    if let Ok(custom) = std::env::var("FLOATING_TODO_DATA_PATH") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("floating-todo"))
        .join("data.json")
}

/// 显示或隐藏悬浮窗。
fn toggle_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if window.is_visible().unwrap_or(false) {
            let _ = window.hide();
        } else {
            let _ = window.show();
            let _ = window.set_focus();
        }
    }
}

/// 从本地共享数据文件加载状态（若尚无文件返回 None，由前端从 localStorage 迁移）。
#[tauri::command]
fn load_state(runtime: State<'_, AppRuntime>) -> Result<Option<String>, String> {
    runtime.store.load_raw_if_exists()
}

/// 保存前端最新状态到本地共享数据文件，并同步内嵌 MCP 服务配置。
#[tauri::command]
fn save_state(runtime: State<'_, AppRuntime>, json: String) -> Result<(), String> {
    let saved = runtime.store.save_from_frontend(&json)?;
    let port = if saved.settings.mcp_port >= 1024 {
        saved.settings.mcp_port
    } else {
        DEFAULT_MCP_PORT
    };
    let status = runtime.mcp.status();
    if status.enabled != saved.settings.mcp_enabled || status.port != port {
        runtime.mcp.reconfigure(saved.settings.mcp_enabled, port);
    }
    Ok(())
}

/// 获取内嵌 HTTP MCP 服务当前状态。
#[tauri::command]
fn get_mcp_status(runtime: State<'_, AppRuntime>) -> McpServerStatus {
    runtime.mcp.status()
}

/// 动态开关或修改内嵌 HTTP MCP 服务端口。
#[tauri::command]
fn configure_mcp_server(
    runtime: State<'_, AppRuntime>,
    enabled: bool,
    port: u16,
) -> Result<McpServerStatus, String> {
    if port < 1024 {
        return Err("MCP 端口需要在 1024 - 65535 之间".to_string());
    }
    Ok(runtime.mcp.reconfigure(enabled, port))
}

/// 折叠为悬浮球或从悬浮球恢复到折叠前的尺寸与位置。
#[tauri::command]
fn set_collapsed(
    app: AppHandle,
    runtime: State<'_, AppRuntime>,
    collapsed: bool,
) -> Result<bool, String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "main window not found".to_string())?;
    let scale = window.scale_factor().unwrap_or(1.0);
    let orb_phys = (ORB_LOGICAL_SIZE * scale).round() as i32;

    let mut is_collapsed = runtime.collapsed.lock().map_err(|e| e.to_string())?;
    if *is_collapsed == collapsed {
        return Ok(collapsed);
    }

    if collapsed {
        let cur_size = window.outer_size().map_err(|e| e.to_string())?;
        let cur_pos = window.outer_position().map_err(|e| e.to_string())?;
        {
            let mut saved = runtime.saved_bounds.lock().map_err(|e| e.to_string())?;
            *saved = Some(SavedBounds {
                size: cur_size,
                position: cur_pos,
            });
        }

        // 将悬浮球锚定在原窗口右上角附近，视觉上自然向右上角收起
        let orb_x = cur_pos.x + cur_size.width as i32 - orb_phys;
        let orb_y = cur_pos.y;

        let _ = window.set_resizable(false);
        let _ = window.set_min_size(Some(Size::Logical(LogicalSize::new(
            ORB_LOGICAL_SIZE,
            ORB_LOGICAL_SIZE,
        ))));
        window
            .set_size(Size::Logical(LogicalSize::new(
                ORB_LOGICAL_SIZE,
                ORB_LOGICAL_SIZE,
            )))
            .map_err(|e| e.to_string())?;
        let _ = window.set_position(Position::Physical(PhysicalPosition::new(orb_x, orb_y)));
        *is_collapsed = true;
    } else {
        let cur_pos = window
            .outer_position()
            .unwrap_or(PhysicalPosition::new(1100, 80));
        let saved_opt = *runtime.saved_bounds.lock().map_err(|e| e.to_string())?;

        let target_size = saved_opt
            .map(|b| b.size)
            .unwrap_or_else(|| {
                PhysicalSize::new(
                    (340.0 * scale).round() as u32,
                    (560.0 * scale).round() as u32,
                )
            });

        // 根据悬浮球当前位置反向展开（右上角对齐），并钳制在当前屏幕范围内避免越界
        let mut target_x = cur_pos.x + orb_phys - target_size.width as i32;
        let mut target_y = cur_pos.y;

        if let Some(saved) = saved_opt {
            let expected_orb_x = saved.position.x + saved.size.width as i32 - orb_phys;
            let expected_orb_y = saved.position.y;
            if (cur_pos.x - expected_orb_x).abs() <= 4 && (cur_pos.y - expected_orb_y).abs() <= 4 {
                target_x = saved.position.x;
                target_y = saved.position.y;
            }
        }

        if let Ok(Some(monitor)) = window.current_monitor() {
            let mpos = monitor.position();
            let msize = monitor.size();
            let min_x = mpos.x;
            let max_x = (mpos.x + msize.width as i32 - target_size.width as i32).max(min_x);
            let min_y = mpos.y;
            let max_y = (mpos.y + msize.height as i32 - target_size.height as i32).max(min_y);
            target_x = target_x.clamp(min_x, max_x);
            target_y = target_y.clamp(min_y, max_y);
        }

        let _ = window.set_min_size(Some(Size::Logical(LogicalSize::new(220.0, 180.0))));
        let _ = window.set_resizable(true);
        window
            .set_size(Size::Physical(target_size))
            .map_err(|e| e.to_string())?;
        let _ = window.set_position(Position::Physical(PhysicalPosition::new(
            target_x, target_y,
        )));
        *is_collapsed = false;
    }

    Ok(*is_collapsed)
}

/// 导出数据到用户选择的文件。
#[tauri::command]
async fn export_data(app: AppHandle, json: String) -> Result<bool, String> {
    let file = app
        .dialog()
        .file()
        .add_filter("JSON", &["json"])
        .set_file_name("floating-todo-backup.json")
        .blocking_save_file();
    match file {
        Some(p) => {
            let path = p.into_path().map_err(|e| e.to_string())?;
            std::fs::write(path, json).map_err(|e| e.to_string())?;
            Ok(true)
        }
        None => Ok(false),
    }
}

/// 从用户选择的文件导入数据，返回文件内容。
#[tauri::command]
async fn import_data(app: AppHandle) -> Result<Option<String>, String> {
    let file = app
        .dialog()
        .file()
        .add_filter("JSON", &["json"])
        .blocking_pick_file();
    match file {
        Some(p) => {
            let path = p.into_path().map_err(|e| e.to_string())?;
            let content = std::fs::read_to_string(path).map_err(|e| e.to_string())?;
            Ok(Some(content))
        }
        None => Ok(None),
    }
}

/// 将窗口放入 Windows 桌面层，使其在 Win+D 显示桌面后仍然可见。
#[tauri::command]
fn set_desktop_mode(app: AppHandle, enabled: bool) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let window = app
            .get_webview_window("main")
            .ok_or_else(|| "main window not found".to_string())?;
        let hwnd = window.hwnd().map_err(|error| error.to_string())?;
        windows_desktop::set_desktop_mode(hwnd, enabled)
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, enabled);
        Ok(())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init());

    #[cfg(desktop)]
    {
        builder = builder
            .plugin(tauri_plugin_global_shortcut::Builder::new().build())
            .plugin(tauri_plugin_autostart::init(
                tauri_plugin_autostart::MacosLauncher::LaunchAgent,
                Some(vec![]),
            ));
    }

    builder
        .invoke_handler(tauri::generate_handler![
            load_state,
            save_state,
            get_mcp_status,
            configure_mcp_server,
            set_collapsed,
            export_data,
            import_data,
            set_desktop_mode
        ])
        .setup(|app| {
            // macOS：作为状态栏小组件运行，不占用程序坞。
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            // 初始化共享本地存储与内嵌 Streamable HTTP MCP 服务
            let data_path = resolve_data_path(app.handle());
            let store = Arc::new(SharedStore::new(data_path));
            let initial_settings = store.current_settings();
            let initial_port = if initial_settings.mcp_port >= 1024 {
                initial_settings.mcp_port
            } else {
                DEFAULT_MCP_PORT
            };

            let emit_handle = app.handle().clone();
            store.set_on_change(move |json| {
                if let Some(win) = emit_handle.get_webview_window("main") {
                    let _ = win.emit("state-updated", json.to_string());
                }
            });

            let mcp = Arc::new(McpServerManager::new(
                store.clone(),
                initial_settings.mcp_enabled,
                initial_port,
            ));
            if initial_settings.mcp_enabled {
                mcp.reconfigure(true, initial_port);
            }

            // 后台监听外部进程（如独立 Node stdio MCP）对 data.json 的修改，实时刷新浮窗
            let watch_store = store.clone();
            let watch_handle = app.handle().clone();
            let _ = thread::Builder::new()
                .name("floating-todo-file-watcher".to_string())
                .spawn(move || loop {
                    thread::sleep(Duration::from_millis(600));
                    if let Some(updated_json) = watch_store.check_external_change() {
                        if let Some(win) = watch_handle.get_webview_window("main") {
                            let _ = win.emit("state-updated", updated_json);
                        }
                    }
                });

            app.manage(AppRuntime {
                store,
                mcp,
                saved_bounds: Mutex::new(None),
                collapsed: Mutex::new(false),
            });

            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = win.set_focus();
            }

            // 全局快捷键：CmdOrCtrl+Shift+Space 唤起并聚焦输入框（快速捕获）。
            #[cfg(desktop)]
            {
                use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
                let handle = app.handle().clone();
                let _ = app.global_shortcut().on_shortcut(
                    "CommandOrControl+Shift+Space",
                    move |_app, _shortcut, event| {
                        if event.state == ShortcutState::Pressed {
                            if let Some(win) = handle.get_webview_window("main") {
                                let _ = win.show();
                                let _ = win.set_focus();
                                let _ = win.emit("quick-capture", ());
                            }
                        }
                    },
                );
            }

            let toggle_item =
                MenuItem::with_id(app, "toggle", "显示/隐藏小组件", true, None::<&str>)?;
            #[cfg(target_os = "windows")]
            let desktop_item =
                MenuItem::with_id(app, "desktop", "切换固定在桌面", true, None::<&str>)?;
            let passthrough_item =
                MenuItem::with_id(app, "passthrough", "切换鼠标穿透", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            #[cfg(target_os = "windows")]
            let menu = Menu::with_items(
                app,
                &[&toggle_item, &desktop_item, &passthrough_item, &quit_item],
            )?;
            #[cfg(not(target_os = "windows"))]
            let menu = Menu::with_items(app, &[&toggle_item, &passthrough_item, &quit_item])?;

            let _tray = TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("悬浮待办")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "toggle" => toggle_window(app),
                    "passthrough" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.emit("toggle-passthrough", ());
                        }
                    }
                    "desktop" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.emit("toggle-desktop-mode", ());
                        }
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        toggle_window(tray.app_handle());
                    }
                })
                .build(app)?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
