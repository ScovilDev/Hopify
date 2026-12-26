// Hopify — Tauri-оболочка: главное окно, Dynamic Island, трей, медиа-пасхалка War Thunder.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager, WindowEvent,
};
use tauri_plugin_deep_link::DeepLinkExt;

/// Позиционирует island-окно по центру верхнего края текущего монитора
/// (учитывает DPI через scale_factor и размер монитора).
fn position_island(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("island") else { return };
    let Ok(Some(monitor)) = window.current_monitor() else { return };
    let size = monitor.size();
    let scale = monitor.scale_factor();
    let width = (460.0 * scale) as i32;
    let x = ((size.width as i32) - width) / 2 + monitor.position().x;
    let y = monitor.position().y + (10.0 * scale) as i32;
    let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
}

/// Пасхалка «Пиво»: запущен ли War Thunder (Windows: tasklist, иначе pgrep).
#[tauri::command]
fn check_war_thunder() -> bool {
    #[cfg(target_os = "windows")]
    {
        use std::process::Command;
        if let Ok(out) = Command::new("tasklist").args(["/FI", "IMAGENAME eq awc_blenc_tmp.exe", "/NH"]).output()
            .or_else(|_| Command::new("tasklist").args(["/FI", "IMAGENAME eq aces.exe", "/NH"]).output())
        {
            let text = String::from_utf8_lossy(&out.stdout).to_lowercase();
            return text.contains(".exe") && !text.contains("no tasks");
        }
        false
    }
    #[cfg(target_os = "macos")]
    {
        use std::process::Command;
        if let Ok(out) = Command::new("pgrep").arg("-fl").arg("WarThunder").output() {
            return !out.stdout.is_empty();
        }
        false
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        false
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_deep_link::init())
        .setup(|app| {
            // Deep-link hopify://auth для OAuth-редиректа провайдеров
            let _ = app.deep_link().register("hopify");

            // Dynamic Island поверх экрана, по центру текущего монитора
            position_island(&app.handle());

            // Системный трей Hopify
            let show_i = MenuItem::with_id(app, "show", "Показать Hopify", true, None::<&str>)?;
            let island_i = MenuItem::with_id(app, "island", "Dynamic Island", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "Выход", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &island_i, &quit_i])?;

            TrayIconBuilder::new()
                .icon(app.default_window_icon().cloned().unwrap_or_else(|| {
                    tauri::image::Image::new(&[], 0, 0)
                }))
                .menu(&menu)
                .tooltip("Hopify")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                    "island" => position_island(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                        let app = tray.app_handle();
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                })
                .build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // Закрытие главного окна — сворачиваем в трей, остров продолжает работать
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![check_war_thunder])
        .run(tauri::generate_context!())
        .expect("error while running Hopify");
}
