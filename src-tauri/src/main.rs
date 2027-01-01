#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod modules;
mod state;

use state::{config_dir, load_config, save_config_to_disk, AppConfig, AppState};
use std::sync::atomic::{AtomicUsize, Ordering};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, State, WindowEvent,
};
use windows::core::PCWSTR;
use windows::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS, HANDLE};
use windows::Win32::Security::{GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY};
use windows::Win32::System::Threading::{CreateMutexW, GetCurrentProcess, OpenProcessToken};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

#[tauri::command]
fn get_config(state: State<'_, AppState>) -> Result<AppConfig, String> {
    let cfg = state.config.lock().map_err(|e| e.to_string())?;
    Ok(cfg.clone())
}

#[tauri::command]
fn save_config(app: tauri::AppHandle, state: State<'_, AppState>, config: AppConfig) -> Result<(), String> {
    state
        .launcher_hook_enabled
        .store(config.launcher_hook_enabled, Ordering::Relaxed);
    state
        .fn_remap_enabled
        .store(config.fn_remap_enabled, Ordering::Relaxed);
    save_config_to_disk(&config)?;
    let mut guard = state.config.lock().map_err(|e| e.to_string())?;
    *guard = config.clone();
    drop(guard);
    let _ = app.emit("config-updated", &config);
    Ok(())
}

#[tauri::command]
fn patch_config(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    patch: serde_json::Value,
) -> Result<AppConfig, String> {
    let mut guard = state.config.lock().map_err(|e| e.to_string())?;
    let mut current_val = serde_json::to_value(&*guard).map_err(|e| e.to_string())?;
    if let (Some(curr_obj), Some(patch_obj)) = (current_val.as_object_mut(), patch.as_object()) {
        for (k, v) in patch_obj {
            curr_obj.insert(k.clone(), v.clone());
        }
    }
    let updated: AppConfig = serde_json::from_value(current_val).map_err(|e| e.to_string())?;
    save_config_to_disk(&updated)?;
    state
        .launcher_hook_enabled
        .store(updated.launcher_hook_enabled, Ordering::Relaxed);
    state
        .fn_remap_enabled
        .store(updated.fn_remap_enabled, Ordering::Relaxed);
    *guard = updated.clone();
    drop(guard);
    let _ = app.emit("config-updated", &updated);
    Ok(updated)
}

static INSTANCE_MUTEX_HANDLE: AtomicUsize = AtomicUsize::new(0);

#[tauri::command]
fn check_is_admin() -> bool {
    is_process_elevated()
}

#[tauri::command]
fn elevate_self(app: tauri::AppHandle) -> Result<(), String> {
    if is_process_elevated() {
        return Ok(());
    }

    let exe = std::env::current_exe()
        .map_err(|e| format!("No se pudo obtener el ejecutable actual: {e}"))?;

    // Liberar el mutex de instancia única para que el nuevo proceso elevado pueda iniciar
    let raw_handle = INSTANCE_MUTEX_HANDLE.swap(0, Ordering::SeqCst);
    if raw_handle != 0 {
        unsafe {
            let _ = CloseHandle(HANDLE(raw_handle as *mut _));
        }
    }

    let op: Vec<u16> = "runas\0".encode_utf16().collect();
    let target: Vec<u16> = format!("{}\0", exe.to_string_lossy()).encode_utf16().collect();
    let res = unsafe {
        ShellExecuteW(
            None,
            PCWSTR(op.as_ptr()),
            PCWSTR(target.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };

    if (res.0 as isize) <= 32 {
        // Usuario canceló UAC o falló: recuperar el mutex y continuar en la sesión actual
        if let Some(h) = acquire_single_instance_mutex() {
            INSTANCE_MUTEX_HANDLE.store(h.0 as usize, Ordering::SeqCst);
        }
        return Err("No se pudo elevar a Administrador (UAC cancelado o bloqueado).".into());
    }

    app.exit(0);
    Ok(())
}

#[tauri::command]
fn open_config_folder() -> Result<(), String> {
    let dir = config_dir();
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path_str = dir.to_string_lossy().to_string();
    let op: Vec<u16> = "open\0".encode_utf16().collect();
    let target: Vec<u16> = format!("{}\0", path_str).encode_utf16().collect();
    unsafe {
        ShellExecuteW(
            None,
            PCWSTR(op.as_ptr()),
            PCWSTR(target.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        );
    }
    Ok(())
}

pub fn is_process_elevated() -> bool {
    unsafe {
        let mut token = HANDLE::default();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).is_err() {
            return false;
        }
        let mut elevation = TOKEN_ELEVATION::default();
        let mut size = std::mem::size_of::<TOKEN_ELEVATION>() as u32;
        let ok = GetTokenInformation(
            token,
            TokenElevation,
            Some(&mut elevation as *mut _ as *mut _),
            size,
            &mut size,
        )
        .is_ok();
        let _ = CloseHandle(token);
        ok && elevation.TokenIsElevated != 0
    }
}

fn acquire_single_instance_mutex() -> Option<HANDLE> {
    unsafe {
        let name: Vec<u16> = "Global\\PulcroSuiteSingleInstanceMutex\0"
            .encode_utf16()
            .collect();
        let handle = CreateMutexW(None, true, PCWSTR(name.as_ptr())).ok()?;
        if GetLastError() == ERROR_ALREADY_EXISTS {
            let _ = CloseHandle(handle);
            return None;
        }
        Some(handle)
    }
}

fn main() {
    let instance_guard = match acquire_single_instance_mutex() {
        Some(h) => h,
        None => return,
    };
    INSTANCE_MUTEX_HANDLE.store(instance_guard.0 as usize, Ordering::SeqCst);

    let start_minimized = std::env::args().any(|a| a == "--minimized");
    let initial_config = load_config();
    let app_state = AppState::new(initial_config);
    if start_minimized {
        app_state.polling_active.store(false, Ordering::Relaxed);
    }
    let launcher_flag = app_state.launcher_hook_enabled.clone();
    let fn_flag = app_state.fn_remap_enabled.clone();

    tauri::Builder::default()
        .manage(app_state)
        .setup(move |app| {
            let app_handle = app.handle().clone();
            if start_minimized {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.hide();
                }
            }
            modules::hooks::start_keyboard_hook_thread(
                app_handle.clone(),
                launcher_flag,
                fn_flag,
            );

            // System Tray ultra-ligero
            let show_i = MenuItem::with_id(app, "show", "Abrir Pulcro Suite", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "Salir", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &quit_i])?;

            let _tray = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Pulcro Suite — Sin telemetría")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                            if let Some(st) = app.try_state::<AppState>() {
                                st.polling_active.store(true, Ordering::Relaxed);
                            }
                        }
                    }
                    "quit" => {
                        let has_active = app
                            .try_state::<AppState>()
                            .map(|st| st.jobs.has_active_jobs())
                            .unwrap_or(false);
                        if has_active {
                            if let Some(win) = app.get_webview_window("main") {
                                let _ = win.show();
                                let _ = win.unminimize();
                                let _ = win.set_focus();
                            }
                            let _ = app.emit_to("main", "confirm-quit-with-jobs", ());
                        } else {
                            app.exit(0);
                        }
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                            if let Some(st) = app.try_state::<AppState>() {
                                st.polling_active.store(true, Ordering::Relaxed);
                            }
                        }
                    }
                })
                .build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            let label = window.label();
            if label == "launchpad" {
                match event {
                    WindowEvent::CloseRequested { api, .. } => {
                        let _ = window.hide();
                        api.prevent_close();
                    }
                    WindowEvent::Focused(false) => {
                        modules::hooks::note_launchpad_hidden();
                        let _ = window.hide();
                    }
                    _ => {}
                }
                return;
            }

            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    // Minimizar a la bandeja y pausar polling (0 % CPU)
                    let _ = window.hide();
                    if let Some(st) = window.try_state::<AppState>() {
                        st.polling_active.store(false, Ordering::Relaxed);
                    }
                    api.prevent_close();
                }
                WindowEvent::Focused(focused) => {
                    if let Some(st) = window.try_state::<AppState>() {
                        st.polling_active.store(*focused, Ordering::Relaxed);
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            // Core
            get_config,
            save_config,
            patch_config,
            check_is_admin,
            elevate_self,
            open_config_folder,
            // Agente 1: Monitorización
            modules::telemetry::get_system_info,
            modules::telemetry::get_live_metrics,
            modules::telemetry::free_ram,
            modules::processes::list_processes,
            modules::processes::kill_process,
            modules::processes::kill_process_tree,
            modules::processes::open_process_location,
            // Agente 2: Limpieza y Apps
            modules::cleaner::scan_junk,
            modules::cleaner::clean_junk,
            modules::apps::list_installed_apps,
            modules::apps::uninstall_app,
            modules::apps::scan_leftovers,
            modules::apps::delete_leftovers,
            // Agente 3: Privacidad y Arranque
            modules::privacy::get_privacy_status,
            modules::privacy::toggle_privacy_item,
            modules::privacy::apply_recommended_privacy,
            modules::privacy::apply_privacy_profile,
            modules::privacy::restore_privacy_backup,
            modules::privacy::get_privacy_drift,
            modules::privacy::reapply_privacy_drift,
            modules::privacy::capture_impact_snapshot,
            modules::privacy::get_impact_report,
            modules::privacy::export_privacy_profile,
            modules::privacy::import_privacy_profile,
            modules::privacy::create_restore_point,
            modules::startup::list_startup_items,
            modules::startup::toggle_startup_item,
            modules::startup::get_autostart_enabled,
            modules::startup::set_autostart_enabled,
            // Agente 4: Hooks de Sistema
            modules::hooks::get_hooks_status,
            modules::hooks::set_launcher_hook,
            modules::hooks::set_fn_remap,
            modules::hooks::list_launcher_apps,
            modules::hooks::launch_shortcut,
            modules::hooks::clear_launcher_history,
            modules::hooks::open_launchpad_overlay,
            modules::hooks::hide_launchpad_overlay,
            modules::hooks::run_system_action,
            modules::hooks::invalidate_launcher_cache,
            modules::hooks::set_launchpad_vibrancy,
            // Fase 2: Actualizador de Aplicaciones (WinGet + Dev + Tiendas)
            modules::updater::check_winget_updates,
            modules::updater::upgrade_winget_package,
            modules::updater::detect_dev_managers,
            modules::updater::scan_dev_updates,
            modules::updater::upgrade_dev_package,
            modules::updater::scan_store_updates,
            modules::updater::open_store_updates,
            // Fase 2: Gestor y Backup de Controladores
            modules::drivers::list_drivers,
            modules::drivers::export_drivers,
            modules::drivers::restore_drivers,
            modules::drivers::open_driver_folder,
            modules::drivers::search_driver_updates,
            modules::drivers::install_driver_updates,
            // Fase 3: Personalización del Escritorio
            modules::desktop::get_desktop_state,
            modules::desktop::apply_desktop_setting,
            modules::desktop::apply_desktop_preset,
            modules::desktop::restore_desktop_backup,
            modules::desktop::restart_explorer_shell,
            modules::desktop::get_wallpaper_preview,
            modules::desktop::open_taskbar_settings,
            // Fase 4: Gestor Persistente de Tareas en Segundo Plano
            modules::jobs::get_jobs_snapshot,
            modules::jobs::cancel_job,
            modules::jobs::cancel_all_jobs,
            modules::jobs::clear_finished_jobs,
            modules::jobs::force_quit_app,
        ])
        .run(tauri::generate_context!())
        .expect("Error ejecutando Pulcro Suite");
}
