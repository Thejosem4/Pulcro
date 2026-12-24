use crate::state::config_dir;
use serde::{Deserialize, Serialize};
use std::fs;
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::Command;
use windows::core::PCWSTR;
use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
use windows::Win32::UI::Shell::{SHChangeNotify, SHCNE_ASSOCCHANGED, SHCNF_IDLIST};
use windows::Win32::UI::WindowsAndMessaging::{
    FindWindowExW, FindWindowW, IsWindowVisible, SendMessageTimeoutW, SendMessageW,
    SystemParametersInfoW, HWND_BROADCAST, SMTO_ABORTIFHUNG, SPIF_SENDCHANGE,
    SPIF_UPDATEINIFILE, SPI_GETDESKWALLPAPER, SPI_SETDESKWALLPAPER, WM_COMMAND,
    WM_SETTINGCHANGE,
};
use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_WRITE};
use winreg::RegKey;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const ADV_PATH: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced";
const DESKTOP_ICONS_PATH: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Explorer\HideDesktopIcons\NewStartPanel";
const PERSONALIZE_PATH: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";
const SEARCH_PATH: &str = r"Software\Microsoft\Windows\CurrentVersion\Search";
const VISUAL_FX_PATH: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Explorer\VisualEffects";

const CLSID_RECYCLE_BIN: &str = "{645FF040-5081-101B-9F08-00AA002F954E}";
const CLSID_USER_FILES: &str = "{59031a47-3f72-44a7-89c5-5595fe6b30ee}";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesktopState {
    pub has_backup: bool,
    pub hide_desktop_icons: bool,
    pub hide_recycle_bin: bool,
    pub hide_user_files: bool,
    pub apps_dark_mode: bool,
    pub system_dark_mode: bool,
    pub taskbar_centered: bool,
    pub searchbox_mode: u32,
    pub show_task_view: bool,
    pub show_widgets: bool,
    pub transparency_enabled: bool,
    pub wallpaper_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct DesktopBackup {
    hide_icons: u32,
    hide_recycle_bin: u32,
    hide_user_files: u32,
    apps_use_light_theme: u32,
    system_uses_light_theme: u32,
    enable_transparency: u32,
    taskbar_al: u32,
    searchbox_taskbar_mode: u32,
    show_task_view_button: u32,
    taskbar_da: u32,
    visual_fx_setting: Option<u32>,
    wallpaper_path: String,
}

fn backup_path() -> PathBuf {
    config_dir().join("desktop_backup.json")
}

fn read_hkcu_u32(subkey: &str, name: &str, default: u32) -> u32 {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    hkcu.open_subkey_with_flags(subkey, KEY_READ)
        .ok()
        .and_then(|k| k.get_value::<u32, _>(name).ok())
        .unwrap_or(default)
}

fn write_hkcu_u32(subkey: &str, name: &str, val: u32) -> Result<(), String> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let (key, _) = hkcu
        .create_subkey_with_flags(subkey, KEY_WRITE)
        .map_err(|e| format!("No se pudo abrir {subkey}: {e}"))?;
    key.set_value(name, &val)
        .map_err(|e| format!("No se pudo escribir {name}: {e}"))
}

fn get_current_wallpaper() -> String {
    let mut buf = [0u16; 260];
    unsafe {
        if SystemParametersInfoW(
            SPI_GETDESKWALLPAPER,
            buf.len() as u32,
            Some(buf.as_mut_ptr() as *mut _),
            Default::default(),
        )
        .is_ok()
        {
            let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
            return String::from_utf16_lossy(&buf[..end]);
        }
    }
    String::new()
}

fn set_wallpaper_internal(path: &str) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    if !std::path::Path::new(trimmed).exists() {
        return Err("El archivo de fondo de pantalla no existe.".into());
    }
    let path_w: Vec<u16> = format!("{trimmed}\0").encode_utf16().collect();
    unsafe {
        SystemParametersInfoW(
            SPI_SETDESKWALLPAPER,
            0,
            Some(path_w.as_ptr() as *mut _),
            SPIF_UPDATEINIFILE | SPIF_SENDCHANGE,
        )
        .map_err(|e| format!("No se pudo cambiar el fondo de pantalla: {e}"))?;
    }
    Ok(())
}

unsafe fn get_desktop_listview() -> Option<(HWND, HWND)> {
    let progman_cls: Vec<u16> = "Progman\0".encode_utf16().collect();
    let defview_cls: Vec<u16> = "SHELLDLL_DefView\0".encode_utf16().collect();
    let listview_cls: Vec<u16> = "SysListView32\0".encode_utf16().collect();

    if let Ok(progman) = FindWindowW(PCWSTR(progman_cls.as_ptr()), PCWSTR::null()) {
        if !progman.is_invalid() {
            if let Ok(defview) =
                FindWindowExW(progman, None, PCWSTR(defview_cls.as_ptr()), PCWSTR::null())
            {
                if !defview.is_invalid() {
                    if let Ok(lv) = FindWindowExW(
                        defview,
                        None,
                        PCWSTR(listview_cls.as_ptr()),
                        PCWSTR::null(),
                    ) {
                        if !lv.is_invalid() {
                            return Some((defview, lv));
                        }
                    }
                }
            }
        }
    }

    let worker_cls: Vec<u16> = "WorkerW\0".encode_utf16().collect();
    let mut worker = HWND::default();
    loop {
        worker = FindWindowExW(None, worker, PCWSTR(worker_cls.as_ptr()), PCWSTR::null())
            .unwrap_or_default();
        if worker.is_invalid() {
            break;
        }
        if let Ok(defview) =
            FindWindowExW(worker, None, PCWSTR(defview_cls.as_ptr()), PCWSTR::null())
        {
            if !defview.is_invalid() {
                if let Ok(lv) = FindWindowExW(
                    defview,
                    None,
                    PCWSTR(listview_cls.as_ptr()),
                    PCWSTR::null(),
                ) {
                    if !lv.is_invalid() {
                        return Some((defview, lv));
                    }
                }
            }
        }
    }
    None
}

fn sync_desktop_icons_visibility(hide: bool) {
    unsafe {
        if let Some((defview, listview)) = get_desktop_listview() {
            let currently_visible = IsWindowVisible(listview).as_bool();
            let should_be_visible = !hide;
            if currently_visible != should_be_visible {
                // 0x7402 = comando interno de SHELLDLL_DefView para mostrar/ocultar iconos del escritorio
                let _ = SendMessageW(defview, WM_COMMAND, WPARAM(0x7402), LPARAM(0));
            }
        }
    }
}

fn refresh_desktop_view() {
    unsafe {
        if let Some((defview, _)) = get_desktop_listview() {
            // 0x7103 = FCIDM_SHVIEW_REFRESH
            let _ = SendMessageW(defview, WM_COMMAND, WPARAM(0x7103), LPARAM(0));
        }
    }
}

fn notify_shell_changed() {
    unsafe {
        SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None);
        let env_w: Vec<u16> = "Environment\0".encode_utf16().collect();
        let imm_w: Vec<u16> = "ImmersiveColorSet\0".encode_utf16().collect();
        let mut res = 0usize;
        let _ = SendMessageTimeoutW(
            HWND_BROADCAST,
            WM_SETTINGCHANGE,
            WPARAM(0),
            LPARAM(env_w.as_ptr() as isize),
            SMTO_ABORTIFHUNG,
            250,
            Some(&mut res),
        );
        let _ = SendMessageTimeoutW(
            HWND_BROADCAST,
            WM_SETTINGCHANGE,
            WPARAM(0),
            LPARAM(imm_w.as_ptr() as isize),
            SMTO_ABORTIFHUNG,
            250,
            Some(&mut res),
        );
    }
}

fn capture_current_backup() -> DesktopBackup {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let visual_fx_setting = hkcu
        .open_subkey_with_flags(VISUAL_FX_PATH, KEY_READ)
        .ok()
        .and_then(|k| k.get_value::<u32, _>("VisualFXSetting").ok());

    DesktopBackup {
        hide_icons: read_hkcu_u32(ADV_PATH, "HideIcons", 0),
        hide_recycle_bin: read_hkcu_u32(DESKTOP_ICONS_PATH, CLSID_RECYCLE_BIN, 0),
        hide_user_files: read_hkcu_u32(DESKTOP_ICONS_PATH, CLSID_USER_FILES, 1),
        apps_use_light_theme: read_hkcu_u32(PERSONALIZE_PATH, "AppsUseLightTheme", 1),
        system_uses_light_theme: read_hkcu_u32(PERSONALIZE_PATH, "SystemUsesLightTheme", 1),
        enable_transparency: read_hkcu_u32(PERSONALIZE_PATH, "EnableTransparency", 1),
        taskbar_al: read_hkcu_u32(ADV_PATH, "TaskbarAl", 1),
        searchbox_taskbar_mode: read_hkcu_u32(SEARCH_PATH, "SearchboxTaskbarMode", 1),
        show_task_view_button: read_hkcu_u32(ADV_PATH, "ShowTaskViewButton", 1),
        taskbar_da: read_hkcu_u32(ADV_PATH, "TaskbarDa", 1),
        visual_fx_setting,
        wallpaper_path: get_current_wallpaper(),
    }
}

fn ensure_backup_exists() -> Result<(), String> {
    let p = backup_path();
    if p.exists() {
        return Ok(());
    }
    fs::create_dir_all(config_dir()).map_err(|e| e.to_string())?;
    let snap = capture_current_backup();
    let json = serde_json::to_string_pretty(&snap).map_err(|e| e.to_string())?;
    fs::write(p, json).map_err(|e| e.to_string())
}

fn read_state_internal() -> DesktopState {
    DesktopState {
        has_backup: backup_path().exists(),
        hide_desktop_icons: read_hkcu_u32(ADV_PATH, "HideIcons", 0) == 1,
        hide_recycle_bin: read_hkcu_u32(DESKTOP_ICONS_PATH, CLSID_RECYCLE_BIN, 0) == 1,
        hide_user_files: read_hkcu_u32(DESKTOP_ICONS_PATH, CLSID_USER_FILES, 1) == 1,
        apps_dark_mode: read_hkcu_u32(PERSONALIZE_PATH, "AppsUseLightTheme", 1) == 0,
        system_dark_mode: read_hkcu_u32(PERSONALIZE_PATH, "SystemUsesLightTheme", 1) == 0,
        taskbar_centered: read_hkcu_u32(ADV_PATH, "TaskbarAl", 1) == 1,
        searchbox_mode: read_hkcu_u32(SEARCH_PATH, "SearchboxTaskbarMode", 1),
        show_task_view: read_hkcu_u32(ADV_PATH, "ShowTaskViewButton", 1) == 1,
        show_widgets: read_hkcu_u32(ADV_PATH, "TaskbarDa", 1) == 1,
        transparency_enabled: read_hkcu_u32(PERSONALIZE_PATH, "EnableTransparency", 1) == 1,
        wallpaper_path: get_current_wallpaper(),
    }
}

#[tauri::command]
pub fn get_desktop_state() -> Result<DesktopState, String> {
    Ok(read_state_internal())
}

#[tauri::command]
pub fn apply_desktop_setting(key: String, value: serde_json::Value) -> Result<DesktopState, String> {
    ensure_backup_exists()?;

    match key.as_str() {
        "hide_desktop_icons" => {
            let hide = value.as_bool().unwrap_or(false);
            let v = if hide { 1 } else { 0 };
            write_hkcu_u32(ADV_PATH, "HideIcons", v)?;
            sync_desktop_icons_visibility(hide);
        }
        "hide_recycle_bin" => {
            let v = if value.as_bool().unwrap_or(false) { 1 } else { 0 };
            write_hkcu_u32(DESKTOP_ICONS_PATH, CLSID_RECYCLE_BIN, v)?;
            refresh_desktop_view();
        }
        "hide_user_files" => {
            let v = if value.as_bool().unwrap_or(false) { 1 } else { 0 };
            write_hkcu_u32(DESKTOP_ICONS_PATH, CLSID_USER_FILES, v)?;
            refresh_desktop_view();
        }
        "apps_dark_mode" => {
            let light = if value.as_bool().unwrap_or(true) { 0 } else { 1 };
            write_hkcu_u32(PERSONALIZE_PATH, "AppsUseLightTheme", light)?;
        }
        "system_dark_mode" => {
            let light = if value.as_bool().unwrap_or(true) { 0 } else { 1 };
            write_hkcu_u32(PERSONALIZE_PATH, "SystemUsesLightTheme", light)?;
        }
        "taskbar_centered" => {
            let v = if value.as_bool().unwrap_or(true) { 1 } else { 0 };
            write_hkcu_u32(ADV_PATH, "TaskbarAl", v)?;
        }
        "searchbox_mode" => {
            let mode = value.as_u64().unwrap_or(1).min(3) as u32;
            write_hkcu_u32(SEARCH_PATH, "SearchboxTaskbarMode", mode)?;
        }
        "show_task_view" => {
            let v = if value.as_bool().unwrap_or(true) { 1 } else { 0 };
            write_hkcu_u32(ADV_PATH, "ShowTaskViewButton", v)?;
        }
        "show_widgets" => {
            let v = if value.as_bool().unwrap_or(true) { 1 } else { 0 };
            // En algunas compilaciones de Win11 TaskbarDa puede estar bloqueado por políticas; manejar con gracia
            if let Err(e) = write_hkcu_u32(ADV_PATH, "TaskbarDa", v) {
                return Err(format!("Windows 11 restringió el cambio de Widgets ({e})"));
            }
        }
        "transparency_enabled" => {
            let v = if value.as_bool().unwrap_or(true) { 1 } else { 0 };
            write_hkcu_u32(PERSONALIZE_PATH, "EnableTransparency", v)?;
        }
        "wallpaper_path" => {
            let path = value.as_str().unwrap_or("");
            set_wallpaper_internal(path)?;
        }
        _ => return Err("Ajuste de escritorio no reconocido".into()),
    }

    notify_shell_changed();
    Ok(read_state_internal())
}

#[tauri::command]
pub fn apply_desktop_preset(preset: String) -> Result<DesktopState, String> {
    ensure_backup_exists()?;

    match preset.as_str() {
        "minimal" => {
            write_hkcu_u32(ADV_PATH, "HideIcons", 1)?;
            sync_desktop_icons_visibility(true);
            write_hkcu_u32(ADV_PATH, "TaskbarAl", 1)?;
            write_hkcu_u32(SEARCH_PATH, "SearchboxTaskbarMode", 1)?;
            write_hkcu_u32(ADV_PATH, "ShowTaskViewButton", 0)?;
            let _ = write_hkcu_u32(ADV_PATH, "TaskbarDa", 0);
            write_hkcu_u32(PERSONALIZE_PATH, "AppsUseLightTheme", 0)?;
            write_hkcu_u32(PERSONALIZE_PATH, "SystemUsesLightTheme", 0)?;
            write_hkcu_u32(PERSONALIZE_PATH, "EnableTransparency", 1)?;
        }
        "ultralight" => {
            write_hkcu_u32(SEARCH_PATH, "SearchboxTaskbarMode", 0)?;
            write_hkcu_u32(ADV_PATH, "ShowTaskViewButton", 0)?;
            let _ = write_hkcu_u32(ADV_PATH, "TaskbarDa", 0);
            write_hkcu_u32(PERSONALIZE_PATH, "EnableTransparency", 0)?;
            let _ = write_hkcu_u32(VISUAL_FX_PATH, "VisualFXSetting", 2);
        }
        _ => return Err("Preset de escritorio desconocido".into()),
    }

    notify_shell_changed();
    Ok(read_state_internal())
}

#[tauri::command]
pub fn restore_desktop_backup() -> Result<DesktopState, String> {
    let p = backup_path();
    if !p.exists() {
        return Err("Aún no existe un respaldo original de Windows.".into());
    }
    let raw = fs::read_to_string(&p).map_err(|e| e.to_string())?;
    let b: DesktopBackup = serde_json::from_str(&raw).map_err(|e| e.to_string())?;

    write_hkcu_u32(ADV_PATH, "HideIcons", b.hide_icons)?;
    sync_desktop_icons_visibility(b.hide_icons == 1);
    write_hkcu_u32(DESKTOP_ICONS_PATH, CLSID_RECYCLE_BIN, b.hide_recycle_bin)?;
    write_hkcu_u32(DESKTOP_ICONS_PATH, CLSID_USER_FILES, b.hide_user_files)?;
    refresh_desktop_view();
    write_hkcu_u32(PERSONALIZE_PATH, "AppsUseLightTheme", b.apps_use_light_theme)?;
    write_hkcu_u32(
        PERSONALIZE_PATH,
        "SystemUsesLightTheme",
        b.system_uses_light_theme,
    )?;
    write_hkcu_u32(PERSONALIZE_PATH, "EnableTransparency", b.enable_transparency)?;
    write_hkcu_u32(ADV_PATH, "TaskbarAl", b.taskbar_al)?;
    write_hkcu_u32(SEARCH_PATH, "SearchboxTaskbarMode", b.searchbox_taskbar_mode)?;
    write_hkcu_u32(ADV_PATH, "ShowTaskViewButton", b.show_task_view_button)?;
    let _ = write_hkcu_u32(ADV_PATH, "TaskbarDa", b.taskbar_da);
    if let Some(vfx) = b.visual_fx_setting {
        let _ = write_hkcu_u32(VISUAL_FX_PATH, "VisualFXSetting", vfx);
    }
    if !b.wallpaper_path.is_empty() && std::path::Path::new(&b.wallpaper_path).exists() {
        let _ = set_wallpaper_internal(&b.wallpaper_path);
    }

    notify_shell_changed();
    Ok(read_state_internal())
}

#[tauri::command]
pub fn restart_explorer_shell() -> Result<(), String> {
    let _ = Command::new("taskkill.exe")
        .args(["/IM", "explorer.exe", "/F"])
        .creation_flags(CREATE_NO_WINDOW)
        .status();
    Command::new("explorer.exe")
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("No se pudo reiniciar Explorer: {e}"))?;
    Ok(())
}
