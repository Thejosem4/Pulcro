use crate::state::config_dir;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::Command;
use windows::core::PCWSTR;
use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
use windows::Win32::UI::Shell::{
    SHAppBarMessage, SHChangeNotify, ABM_GETSTATE, ABM_SETSTATE, ABS_ALWAYSONTOP, ABS_AUTOHIDE,
    APPBARDATA, SHCNE_ASSOCCHANGED, SHCNF_IDLIST,
};
use windows::Win32::UI::WindowsAndMessaging::{
    FindWindowExW, FindWindowW, IsWindowVisible, SendMessageTimeoutW, SystemParametersInfoW,
    HWND_BROADCAST, SMTO_ABORTIFHUNG, SPIF_SENDCHANGE, SPIF_UPDATEINIFILE, SPI_GETDESKWALLPAPER,
    SPI_SETDESKWALLPAPER, WM_COMMAND, WM_SETTINGCHANGE,
};
use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_WRITE};
use winreg::RegKey;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const ADV_PATH: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced";
const TASKBAR_DEV_PATH: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced\TaskbarDeveloperSettings";
const DESKTOP_ICONS_PATH: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Explorer\HideDesktopIcons\NewStartPanel";
const PERSONALIZE_PATH: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";
const SEARCH_PATH: &str = r"Software\Microsoft\Windows\CurrentVersion\Search";
const VISUAL_FX_PATH: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Explorer\VisualEffects";

const CLSID_RECYCLE_BIN: &str = "{645FF040-5081-101B-9F08-00AA002F954E}";
const CLSID_USER_FILES: &str = "{59031a47-3f72-44a7-89c5-5595fe6b30ee}";
const CLSID_THIS_PC: &str = "{20D04FE0-3AEA-1069-A2D8-08002B30309D}";
const CLSID_NETWORK: &str = "{F02C1A0D-BE21-4350-88B0-7367FC96EF3C}";
const CLSID_CONTROL_PANEL: &str = "{5399E694-6CE5-4D6C-8FCE-1D8870FDCBA0}";

const DESKTOP_BAGS_PATH: &str = r"Software\Microsoft\Windows\Shell\Bags\1\Desktop";
const DWM_PATH: &str = r"SOFTWARE\Microsoft\Windows\DWM";
const CONTROL_PANEL_DESKTOP_PATH: &str = r"Control Panel\Desktop";
const CONTROL_PANEL_COLORS_PATH: &str = r"Control Panel\Colors";
const CLASSIC_MENU_PARENT_PATH: &str =
    r"Software\Classes\CLSID\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}";
const CLASSIC_MENU_CLSID_PATH: &str =
    r"Software\Classes\CLSID\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\InprocServer32";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesktopState {
    pub has_backup: bool,
    pub hide_desktop_icons: bool,
    pub hide_recycle_bin: bool,
    pub hide_user_files: bool,
    pub hide_this_pc: bool,
    pub hide_network: bool,
    pub hide_control_panel: bool,
    pub desktop_icon_size: u32,
    pub desktop_align_grid: bool,
    pub apps_dark_mode: bool,
    pub system_dark_mode: bool,
    pub accent_color: String,
    pub animations_enabled: bool,
    pub shadows_enabled: bool,
    pub taskbar_centered: bool,
    pub searchbox_mode: u32,
    pub show_task_view: bool,
    pub show_widgets: bool,
    pub transparency_enabled: bool,
    pub wallpaper_path: String,
    pub wallpaper_style: String,
    pub wallpaper_color: String,
    pub show_file_extensions: bool,
    pub show_hidden_files: bool,
    pub classic_context_menu: bool,
    pub taskbar_autohide: bool,
    pub taskbar_glom_level: u32, // 0=siempre, 1=si está llena, 2=nunca
    pub show_seconds_clock: bool,
    pub taskbar_end_task: bool,
    pub mm_taskbar_enabled: bool,
    pub taskbar_badges: bool,
    pub taskbar_flashing: bool,
    pub taskbar_color_prevalence: bool,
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
    #[serde(default)]
    taskbar_autohide: Option<bool>,
    #[serde(default)]
    extra_reg: HashMap<String, Option<u32>>,
}

fn backup_path() -> PathBuf {
    config_dir().join("desktop_backup.json")
}

fn read_hkcu_u32_opt(subkey: &str, name: &str) -> Option<u32> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    hkcu.open_subkey_with_flags(subkey, KEY_READ)
        .ok()
        .and_then(|k| k.get_value::<u32, _>(name).ok())
}

fn read_hkcu_u32(subkey: &str, name: &str, default: u32) -> u32 {
    read_hkcu_u32_opt(subkey, name).unwrap_or(default)
}

fn write_hkcu_u32(subkey: &str, name: &str, val: u32) -> Result<(), String> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let (key, _) = hkcu
        .create_subkey_with_flags(subkey, KEY_WRITE)
        .map_err(|e| format!("No se pudo abrir {subkey}: {e}"))?;
    key.set_value(name, &val)
        .map_err(|e| format!("No se pudo escribir {name}: {e}"))
}


fn set_taskbar_widgets(enabled: bool) -> Result<(), String> {
    let value = if enabled { 1u32 } else { 0u32 };

    // Primer intento: escritura directa mediante winreg.
    if write_hkcu_u32(ADV_PATH, "TaskbarDa", value).is_ok()
        && read_hkcu_u32(ADV_PATH, "TaskbarDa", 1) == value
    {
        return Ok(());
    }

    // Segundo intento: ejecutar una copia de reg.exe con otro nombre.
    let system_root = std::env::var("SystemRoot")
        .map_err(|e| format!("No se encontró SystemRoot: {e}"))?;

    let original_reg = PathBuf::from(system_root)
        .join("System32")
        .join("reg.exe");

    if !original_reg.exists() {
        return Err("No se encontró reg.exe en System32.".into());
    }

    let temp_reg = std::env::temp_dir().join(format!(
        "taskbar-reg-{}-{}.exe",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    ));

    let result = (|| -> Result<(), String> {
        fs::copy(&original_reg, &temp_reg)
            .map_err(|e| format!("No se pudo copiar reg.exe: {e}"))?;

        let data = value.to_string();

        let status = Command::new(&temp_reg)
            .args([
                "add",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced",
                "/v",
                "TaskbarDa",
                "/t",
                "REG_DWORD",
                "/d",
                data.as_str(),
                "/f",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| format!("No se pudo ejecutar reg.exe: {e}"))?;

        if !status.success() {
            return Err(format!(
                "La operación de registro terminó con código {:?}.",
                status.code()
            ));
        }

        // Verificar que Windows guardó realmente el valor.
        if read_hkcu_u32(ADV_PATH, "TaskbarDa", 1) != value {
            return Err("Windows no confirmó el cambio de TaskbarDa.".into());
        }

        Ok(())
    })();

    // Limpieza del ejecutable temporal.
    let _ = fs::remove_file(&temp_reg);

    result
}


fn delete_hkcu_value(subkey: &str, name: &str) {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    if let Ok(key) = hkcu.open_subkey_with_flags(subkey, KEY_WRITE) {
        let _ = key.delete_value(name);
    }
}

fn read_hkcu_string(subkey: &str, name: &str, default: &str) -> String {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    hkcu.open_subkey_with_flags(subkey, KEY_READ)
        .ok()
        .and_then(|k| k.get_value::<String, _>(name).ok())
        .unwrap_or_else(|| default.to_string())
}

fn write_hkcu_string(subkey: &str, name: &str, val: &str) -> Result<(), String> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let (key, _) = hkcu
        .create_subkey_with_flags(subkey, KEY_WRITE)
        .map_err(|e| format!("No se pudo abrir {subkey}: {e}"))?;
    key.set_value(name, &val)
        .map_err(|e| format!("No se pudo escribir {name}: {e}"))
}

fn abgr_to_hex(abgr: u32) -> String {
    let r = abgr & 0xFF;
    let g = (abgr >> 8) & 0xFF;
    let b = (abgr >> 16) & 0xFF;
    format!("#{r:02x}{g:02x}{b:02x}")
}

fn hex_to_rgb(hex: &str) -> Result<(u8, u8, u8), String> {
    let clean = hex.trim().trim_start_matches('#');
    if clean.len() != 6 {
        return Err("Color inválido; usa formato #rrggbb.".into());
    }
    let r = u8::from_str_radix(&clean[0..2], 16)
        .map_err(|_| "Componente rojo inválido en color.".to_string())?;
    let g = u8::from_str_radix(&clean[2..4], 16)
        .map_err(|_| "Componente verde inválido en color.".to_string())?;
    let b = u8::from_str_radix(&clean[4..6], 16)
        .map_err(|_| "Componente azul inválido en color.".to_string())?;
    Ok((r, g, b))
}

fn hex_to_abgr(hex: &str) -> Result<u32, String> {
    let (r, g, b) = hex_to_rgb(hex)?;
    Ok(0xFF00_0000 | ((b as u32) << 16) | ((g as u32) << 8) | (r as u32))
}

fn rgb_str_to_hex(rgb: &str) -> String {
    let mut parts = rgb.split_whitespace();
    let r = parts.next().and_then(|s| s.parse::<u8>().ok()).unwrap_or(0);
    let g = parts.next().and_then(|s| s.parse::<u8>().ok()).unwrap_or(0);
    let b = parts.next().and_then(|s| s.parse::<u8>().ok()).unwrap_or(0);
    format!("#{r:02x}{g:02x}{b:02x}")
}

fn read_wallpaper_style() -> String {
    match read_hkcu_string(CONTROL_PANEL_DESKTOP_PATH, "WallpaperStyle", "10").as_str() {
        "6" => "fit".to_string(),
        "0" => "center".to_string(),
        _ => "fill".to_string(),
    }
}

fn is_classic_context_menu_enabled() -> bool {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    hkcu.open_subkey_with_flags(CLASSIC_MENU_CLSID_PATH, KEY_READ)
        .ok()
        .and_then(|k| k.get_value::<String, _>("").ok())
        .map(|s| s.is_empty())
        .unwrap_or(false)
}

fn set_classic_context_menu(enable: bool) -> Result<(), String> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    if enable {
        let (key, _) = hkcu
            .create_subkey_with_flags(CLASSIC_MENU_CLSID_PATH, KEY_WRITE)
            .map_err(|e| format!("No se pudo habilitar menú contextual clásico: {e}"))?;
        key.set_value("", &"")
            .map_err(|e| format!("No se pudo escribir InprocServer32: {e}"))?;
    } else {
        let _ = hkcu.delete_subkey_all(CLASSIC_MENU_PARENT_PATH);
    }
    Ok(())
}

fn get_taskbar_autohide() -> bool {
    let tray_cls: Vec<u16> = "Shell_TrayWnd\0".encode_utf16().collect();
    let tray_hwnd = unsafe {
        FindWindowW(PCWSTR(tray_cls.as_ptr()), PCWSTR::null()).unwrap_or_default()
    };
    if tray_hwnd.is_invalid() {
        return false;
    }
    let mut abd = APPBARDATA {
        cbSize: std::mem::size_of::<APPBARDATA>() as u32,
        hWnd: tray_hwnd,
        ..Default::default()
    };
    let state = unsafe { SHAppBarMessage(ABM_GETSTATE, &mut abd) };
    (state as u32 & ABS_AUTOHIDE) != 0
}

fn set_taskbar_autohide(enable: bool) -> Result<(), String> {
    let tray_cls: Vec<u16> = "Shell_TrayWnd\0".encode_utf16().collect();
    let tray_hwnd = unsafe {
        FindWindowW(PCWSTR(tray_cls.as_ptr()), PCWSTR::null()).unwrap_or_default()
    };
    if tray_hwnd.is_invalid() {
        return Err("No se encontró la barra de tareas de Windows (Shell_TrayWnd).".into());
    }
    let mut abd = APPBARDATA {
        cbSize: std::mem::size_of::<APPBARDATA>() as u32,
        hWnd: tray_hwnd,
        lParam: LPARAM(if enable {
            (ABS_AUTOHIDE | ABS_ALWAYSONTOP) as isize
        } else {
            ABS_ALWAYSONTOP as isize
        }),
        ..Default::default()
    };
    unsafe {
        SHAppBarMessage(ABM_SETSTATE, &mut abd);
    }
    Ok(())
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
                let _ = SendMessageTimeoutW(
                    defview,
                    WM_COMMAND,
                    WPARAM(0x7402),
                    LPARAM(0),
                    SMTO_ABORTIFHUNG,
                    500,
                    None,
                );
            }
        }
    }
}

fn refresh_desktop_view() {
    unsafe {
        if let Some((defview, _)) = get_desktop_listview() {
            // 0x7103 = FCIDM_SHVIEW_REFRESH
            let _ = SendMessageTimeoutW(
                defview,
                WM_COMMAND,
                WPARAM(0x7103),
                LPARAM(0),
                SMTO_ABORTIFHUNG,
                500,
                None,
            );
        }
    }
}

fn notify_shell_changed() {
    unsafe {
        SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None);
        let env_w: Vec<u16> = "Environment\0".encode_utf16().collect();
        let imm_w: Vec<u16> = "ImmersiveColorSet\0".encode_utf16().collect();
        let tray_w: Vec<u16> = "TraySettings\0".encode_utf16().collect();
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
        let _ = SendMessageTimeoutW(
            HWND_BROADCAST,
            WM_SETTINGCHANGE,
            WPARAM(0),
            LPARAM(tray_w.as_ptr() as isize),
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
        taskbar_autohide: None,
        extra_reg: HashMap::new(),
    }
}

fn load_backup() -> Result<DesktopBackup, String> {
    let p = backup_path();
    let raw = fs::read_to_string(&p).map_err(|e| e.to_string())?;
    serde_json::from_str::<DesktopBackup>(&raw).map_err(|e| e.to_string())
}

fn save_backup(b: &DesktopBackup) -> Result<(), String> {
    fs::create_dir_all(config_dir()).map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(b).map_err(|e| e.to_string())?;
    fs::write(backup_path(), json).map_err(|e| e.to_string())
}

fn ensure_backup_exists() -> Result<(), String> {
    let p = backup_path();
    if p.exists() {
        return Ok(());
    }
    let snap = capture_current_backup();
    save_backup(&snap)
}

fn record_extra_reg_if_missing(backup_key: &str, subkey: &str, name: &str) -> Result<(), String> {
    let mut b = load_backup()?;
    if !b.extra_reg.contains_key(backup_key) {
        let original = read_hkcu_u32_opt(subkey, name);
        b.extra_reg.insert(backup_key.to_string(), original);
        save_backup(&b)?;
    }
    Ok(())
}

fn record_autohide_if_missing() -> Result<(), String> {
    let mut b = load_backup()?;
    if b.taskbar_autohide.is_none() {
        b.taskbar_autohide = Some(get_taskbar_autohide());
        save_backup(&b)?;
    }
    Ok(())
}

fn read_state_internal() -> DesktopState {
    let fflags = read_hkcu_u32(DESKTOP_BAGS_PATH, "FFlags", 0);
    let accent_abgr = read_hkcu_u32(DWM_PATH, "AccentColor", 0xFFD4_7800);
    let bg_rgb = read_hkcu_string(CONTROL_PANEL_COLORS_PATH, "Background", "0 0 0");

    DesktopState {
        has_backup: backup_path().exists(),
        hide_desktop_icons: read_hkcu_u32(ADV_PATH, "HideIcons", 0) == 1,
        hide_recycle_bin: read_hkcu_u32(DESKTOP_ICONS_PATH, CLSID_RECYCLE_BIN, 0) == 1,
        hide_user_files: read_hkcu_u32(DESKTOP_ICONS_PATH, CLSID_USER_FILES, 1) == 1,
        hide_this_pc: read_hkcu_u32(DESKTOP_ICONS_PATH, CLSID_THIS_PC, 1) == 1,
        hide_network: read_hkcu_u32(DESKTOP_ICONS_PATH, CLSID_NETWORK, 1) == 1,
        hide_control_panel: read_hkcu_u32(DESKTOP_ICONS_PATH, CLSID_CONTROL_PANEL, 1) == 1,
        desktop_icon_size: read_hkcu_u32(DESKTOP_BAGS_PATH, "IconSize", 48),
        desktop_align_grid: (fflags & 0x0000_0004) != 0,
        apps_dark_mode: read_hkcu_u32(PERSONALIZE_PATH, "AppsUseLightTheme", 1) == 0,
        system_dark_mode: read_hkcu_u32(PERSONALIZE_PATH, "SystemUsesLightTheme", 1) == 0,
        accent_color: abgr_to_hex(accent_abgr),
        animations_enabled: read_hkcu_u32(ADV_PATH, "TaskbarAnimations", 1) == 1,
        shadows_enabled: read_hkcu_u32(ADV_PATH, "ListviewShadow", 1) == 1,
        taskbar_centered: read_hkcu_u32(ADV_PATH, "TaskbarAl", 1) == 1,
        searchbox_mode: read_hkcu_u32(SEARCH_PATH, "SearchboxTaskbarMode", 1),
        show_task_view: read_hkcu_u32(ADV_PATH, "ShowTaskViewButton", 1) == 1,
        show_widgets: read_hkcu_u32(ADV_PATH, "TaskbarDa", 1) == 1,
        transparency_enabled: read_hkcu_u32(PERSONALIZE_PATH, "EnableTransparency", 1) == 1,
        wallpaper_path: get_current_wallpaper(),
        wallpaper_style: read_wallpaper_style(),
        wallpaper_color: rgb_str_to_hex(&bg_rgb),
        show_file_extensions: read_hkcu_u32(ADV_PATH, "HideFileExt", 1) == 0,
        show_hidden_files: read_hkcu_u32(ADV_PATH, "Hidden", 2) == 1,
        classic_context_menu: is_classic_context_menu_enabled(),
        taskbar_autohide: get_taskbar_autohide(),
        taskbar_glom_level: read_hkcu_u32(ADV_PATH, "TaskbarGlomLevel", 0).min(2),
        show_seconds_clock: read_hkcu_u32(ADV_PATH, "ShowSecondsInSystemClock", 0) == 1,
        taskbar_end_task: read_hkcu_u32(TASKBAR_DEV_PATH, "TaskbarEndTask", 0) == 1,
        mm_taskbar_enabled: read_hkcu_u32(ADV_PATH, "MMTaskbarEnabled", 1) == 1,
        taskbar_badges: read_hkcu_u32(ADV_PATH, "TaskbarBadges", 1) == 1,
        taskbar_flashing: read_hkcu_u32(ADV_PATH, "TaskbarFlashing", 1) == 1,
        taskbar_color_prevalence: read_hkcu_u32(PERSONALIZE_PATH, "ColorPrevalence", 0) == 1,
    }
}

#[tauri::command]
pub async fn get_desktop_state() -> Result<DesktopState, String> {
    tauri::async_runtime::spawn_blocking(read_state_internal)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn apply_desktop_setting(
    key: String,
    value: serde_json::Value,
) -> Result<DesktopState, String> {
    tauri::async_runtime::spawn_blocking(move || {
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
            "hide_this_pc" => {
                let v = if value.as_bool().unwrap_or(false) { 1 } else { 0 };
                record_extra_reg_if_missing("hide_this_pc", DESKTOP_ICONS_PATH, CLSID_THIS_PC)?;
                write_hkcu_u32(DESKTOP_ICONS_PATH, CLSID_THIS_PC, v)?;
                refresh_desktop_view();
            }
            "hide_network" => {
                let v = if value.as_bool().unwrap_or(false) { 1 } else { 0 };
                record_extra_reg_if_missing("hide_network", DESKTOP_ICONS_PATH, CLSID_NETWORK)?;
                write_hkcu_u32(DESKTOP_ICONS_PATH, CLSID_NETWORK, v)?;
                refresh_desktop_view();
            }
            "hide_control_panel" => {
                let v = if value.as_bool().unwrap_or(false) { 1 } else { 0 };
                record_extra_reg_if_missing(
                    "hide_control_panel",
                    DESKTOP_ICONS_PATH,
                    CLSID_CONTROL_PANEL,
                )?;
                write_hkcu_u32(DESKTOP_ICONS_PATH, CLSID_CONTROL_PANEL, v)?;
                refresh_desktop_view();
            }
            "desktop_icon_size" => {
                let size = value.as_u64().unwrap_or(48).clamp(16, 256) as u32;
                record_extra_reg_if_missing("desktop_icon_size", DESKTOP_BAGS_PATH, "IconSize")?;
                write_hkcu_u32(DESKTOP_BAGS_PATH, "IconSize", size)?;
                refresh_desktop_view();
            }
            "desktop_align_grid" => {
                let enable = value.as_bool().unwrap_or(true);
                record_extra_reg_if_missing("desktop_fflags", DESKTOP_BAGS_PATH, "FFlags")?;
                let mut fflags = read_hkcu_u32(DESKTOP_BAGS_PATH, "FFlags", 0);
                if enable {
                    fflags |= 0x0000_0004;
                } else {
                    fflags &= !0x0000_0004;
                }
                write_hkcu_u32(DESKTOP_BAGS_PATH, "FFlags", fflags)?;
                refresh_desktop_view();
            }
            "accent_color" => {
                let hex = value.as_str().unwrap_or("#0078d4");
                let abgr = hex_to_abgr(hex)?;
                record_extra_reg_if_missing("accent_color", DWM_PATH, "AccentColor")?;
                write_hkcu_u32(DWM_PATH, "AccentColor", abgr)?;
            }
            "animations_enabled" => {
                let v = if value.as_bool().unwrap_or(true) { 1 } else { 0 };
                record_extra_reg_if_missing("animations_enabled", ADV_PATH, "TaskbarAnimations")?;
                write_hkcu_u32(ADV_PATH, "TaskbarAnimations", v)?;
            }
            "shadows_enabled" => {
                let v = if value.as_bool().unwrap_or(true) { 1 } else { 0 };
                record_extra_reg_if_missing("shadows_enabled", ADV_PATH, "ListviewShadow")?;
                write_hkcu_u32(ADV_PATH, "ListviewShadow", v)?;
            }
            "wallpaper_style" => {
                let style = value.as_str().unwrap_or("fill");
                let reg_val = match style {
                    "fit" => "6",
                    "center" => "0",
                    _ => "10",
                };
                write_hkcu_string(CONTROL_PANEL_DESKTOP_PATH, "WallpaperStyle", reg_val)?;
                write_hkcu_string(CONTROL_PANEL_DESKTOP_PATH, "TileWallpaper", "0")?;
                let current = get_current_wallpaper();
                if !current.is_empty() && std::path::Path::new(&current).exists() {
                    let _ = set_wallpaper_internal(&current);
                }
            }
            "wallpaper_color" => {
                let hex = value.as_str().unwrap_or("#000000");
                let (r, g, b) = hex_to_rgb(hex)?;
                write_hkcu_string(
                    CONTROL_PANEL_COLORS_PATH,
                    "Background",
                    &format!("{r} {g} {b}"),
                )?;
            }
            "show_file_extensions" => {
                let hide = if value.as_bool().unwrap_or(false) { 0 } else { 1 };
                record_extra_reg_if_missing("hide_file_ext", ADV_PATH, "HideFileExt")?;
                write_hkcu_u32(ADV_PATH, "HideFileExt", hide)?;
            }
            "show_hidden_files" => {
                let hidden = if value.as_bool().unwrap_or(false) { 1 } else { 2 };
                record_extra_reg_if_missing("hidden_files", ADV_PATH, "Hidden")?;
                write_hkcu_u32(ADV_PATH, "Hidden", hidden)?;
            }
            "classic_context_menu" => {
                let enable = value.as_bool().unwrap_or(false);
                set_classic_context_menu(enable)?;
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
                let enabled = value.as_bool().unwrap_or(true);
                set_taskbar_widgets(enabled)?;
            }
            "transparency_enabled" => {
                let v = if value.as_bool().unwrap_or(true) { 1 } else { 0 };
                write_hkcu_u32(PERSONALIZE_PATH, "EnableTransparency", v)?;
            }
            "wallpaper_path" => {
                let path = value.as_str().unwrap_or("");
                set_wallpaper_internal(path)?;
            }
            "taskbar_autohide" => {
                let enable = value.as_bool().unwrap_or(false);
                record_autohide_if_missing()?;
                set_taskbar_autohide(enable)?;
            }
            "taskbar_glom_level" => {
                let level = value.as_u64().unwrap_or(0).min(2) as u32;
                record_extra_reg_if_missing("taskbar_glom_level", ADV_PATH, "TaskbarGlomLevel")?;
                write_hkcu_u32(ADV_PATH, "TaskbarGlomLevel", level)?;
            }
            "show_seconds_clock" => {
                let v = if value.as_bool().unwrap_or(false) { 1 } else { 0 };
                record_extra_reg_if_missing(
                    "show_seconds_clock",
                    ADV_PATH,
                    "ShowSecondsInSystemClock",
                )?;
                write_hkcu_u32(ADV_PATH, "ShowSecondsInSystemClock", v)?;
            }
            "taskbar_end_task" => {
                let v = if value.as_bool().unwrap_or(false) { 1 } else { 0 };
                record_extra_reg_if_missing(
                    "taskbar_end_task",
                    TASKBAR_DEV_PATH,
                    "TaskbarEndTask",
                )?;
                write_hkcu_u32(TASKBAR_DEV_PATH, "TaskbarEndTask", v)?;
            }
            "mm_taskbar_enabled" => {
                let v = if value.as_bool().unwrap_or(true) { 1 } else { 0 };
                record_extra_reg_if_missing("mm_taskbar_enabled", ADV_PATH, "MMTaskbarEnabled")?;
                write_hkcu_u32(ADV_PATH, "MMTaskbarEnabled", v)?;
            }
            "taskbar_badges" => {
                let v = if value.as_bool().unwrap_or(true) { 1 } else { 0 };
                record_extra_reg_if_missing("taskbar_badges", ADV_PATH, "TaskbarBadges")?;
                write_hkcu_u32(ADV_PATH, "TaskbarBadges", v)?;
            }
            "taskbar_flashing" => {
                let v = if value.as_bool().unwrap_or(true) { 1 } else { 0 };
                record_extra_reg_if_missing("taskbar_flashing", ADV_PATH, "TaskbarFlashing")?;
                write_hkcu_u32(ADV_PATH, "TaskbarFlashing", v)?;
            }
            "taskbar_color_prevalence" => {
                let v = if value.as_bool().unwrap_or(false) { 1 } else { 0 };
                record_extra_reg_if_missing(
                    "taskbar_color_prevalence",
                    PERSONALIZE_PATH,
                    "ColorPrevalence",
                )?;
                write_hkcu_u32(PERSONALIZE_PATH, "ColorPrevalence", v)?;
            }
            _ => return Err("Ajuste de escritorio no reconocido".into()),
        }

        notify_shell_changed();
        Ok(read_state_internal())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn apply_desktop_preset(preset: String) -> Result<DesktopState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        ensure_backup_exists()?;

        let widgets_err = match preset.as_str() {
            "minimal" => {
                write_hkcu_u32(ADV_PATH, "HideIcons", 1)?;
                sync_desktop_icons_visibility(true);
                write_hkcu_u32(ADV_PATH, "TaskbarAl", 1)?;
                write_hkcu_u32(SEARCH_PATH, "SearchboxTaskbarMode", 1)?;
                write_hkcu_u32(ADV_PATH, "ShowTaskViewButton", 0)?;
                write_hkcu_u32(PERSONALIZE_PATH, "AppsUseLightTheme", 0)?;
                write_hkcu_u32(PERSONALIZE_PATH, "SystemUsesLightTheme", 0)?;
                write_hkcu_u32(PERSONALIZE_PATH, "EnableTransparency", 1)?;
                set_taskbar_widgets(false).err()
            }
            "ultralight" => {
                write_hkcu_u32(SEARCH_PATH, "SearchboxTaskbarMode", 0)?;
                write_hkcu_u32(ADV_PATH, "ShowTaskViewButton", 0)?;
                write_hkcu_u32(PERSONALIZE_PATH, "EnableTransparency", 0)?;
                let _ = write_hkcu_u32(ADV_PATH, "TaskbarAnimations", 0);
                let _ = write_hkcu_u32(ADV_PATH, "ListviewShadow", 0);
                let _ = write_hkcu_u32(VISUAL_FX_PATH, "VisualFXSetting", 2);
                set_taskbar_widgets(false).err()
            }
            _ => return Err("Preset de escritorio desconocido".into()),
        };

        notify_shell_changed();
        if let Some(e) = widgets_err {
            return Err(format!("Perfil aplicado parcialmente. {e}"));
        }
        Ok(read_state_internal())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn restore_desktop_backup() -> Result<DesktopState, String> {
    tauri::async_runtime::spawn_blocking(|| {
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
        let widgets_err = set_taskbar_widgets(b.taskbar_da == 1).err();
        if let Some(vfx) = b.visual_fx_setting {
            let _ = write_hkcu_u32(VISUAL_FX_PATH, "VisualFXSetting", vfx);
        }
        if !b.wallpaper_path.is_empty() && std::path::Path::new(&b.wallpaper_path).exists() {
            let _ = set_wallpaper_internal(&b.wallpaper_path);
        }
        if let Some(autohide) = b.taskbar_autohide {
            let _ = set_taskbar_autohide(autohide);
        }

        let extra_targets: [(&str, &str, &str); 18] = [
            ("taskbar_glom_level", ADV_PATH, "TaskbarGlomLevel"),
            ("show_seconds_clock", ADV_PATH, "ShowSecondsInSystemClock"),
            ("taskbar_end_task", TASKBAR_DEV_PATH, "TaskbarEndTask"),
            ("mm_taskbar_enabled", ADV_PATH, "MMTaskbarEnabled"),
            ("taskbar_badges", ADV_PATH, "TaskbarBadges"),
            ("taskbar_flashing", ADV_PATH, "TaskbarFlashing"),
            ("taskbar_color_prevalence", PERSONALIZE_PATH, "ColorPrevalence"),
            ("hide_this_pc", DESKTOP_ICONS_PATH, CLSID_THIS_PC),
            ("hide_network", DESKTOP_ICONS_PATH, CLSID_NETWORK),
            ("hide_control_panel", DESKTOP_ICONS_PATH, CLSID_CONTROL_PANEL),
            ("desktop_icon_size", DESKTOP_BAGS_PATH, "IconSize"),
            ("desktop_fflags", DESKTOP_BAGS_PATH, "FFlags"),
            ("accent_color", DWM_PATH, "AccentColor"),
            ("animations_enabled", ADV_PATH, "TaskbarAnimations"),
            ("shadows_enabled", ADV_PATH, "ListviewShadow"),
            ("hide_file_ext", ADV_PATH, "HideFileExt"),
            ("hidden_files", ADV_PATH, "Hidden"),
            ("visual_fx_setting", VISUAL_FX_PATH, "VisualFXSetting"),
        ];
        for (backup_key, subkey, name) in extra_targets {
            if let Some(orig) = b.extra_reg.get(backup_key) {
                match orig {
                    Some(val) => {
                        let _ = write_hkcu_u32(subkey, name, *val);
                    }
                    None => delete_hkcu_value(subkey, name),
                }
            }
        }

        notify_shell_changed();
        if let Some(e) = widgets_err {
            return Err(format!("Respaldo restaurado parcialmente. {e}"));
        }
        Ok(read_state_internal())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn restart_explorer_shell() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(|| {
        let _ = Command::new("taskkill.exe")
            .args(["/IM", "explorer.exe", "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .status();
        Command::new("explorer.exe")
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("No se pudo reiniciar Explorer: {e}"))?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

fn base64_encode_bytes(data: &[u8]) -> String {
    const CHARS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((data.len() + 2) / 3 * 4);
    for chunk in data.chunks(3) {
        let b0 = chunk[0] as usize;
        let b1 = if chunk.len() > 1 { chunk[1] as usize } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as usize } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(CHARS[(n >> 18) & 0x3f] as char);
        out.push(CHARS[(n >> 12) & 0x3f] as char);
        if chunk.len() > 1 {
            out.push(CHARS[(n >> 6) & 0x3f] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(CHARS[n & 0x3f] as char);
        } else {
            out.push('=');
        }
    }
    out
}

#[tauri::command]
pub async fn get_wallpaper_preview(path: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let trimmed = path.trim();
        if trimmed.is_empty() {
            return Ok(None);
        }
        let p = PathBuf::from(trimmed);
        let ext = p
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();
        let mime = match ext.as_str() {
            "jpg" | "jpeg" => "image/jpeg",
            "png" => "image/png",
            "webp" => "image/webp",
            "bmp" => "image/bmp",
            "gif" => "image/gif",
            _ => return Ok(None),
        };
        let meta = match fs::metadata(&p) {
            Ok(m) if m.is_file() => m,
            _ => return Ok(None),
        };
        // Límite de 10 MB para evitar inflar la memoria / IPC
        if meta.len() == 0 || meta.len() > 10 * 1024 * 1024 {
            return Ok(None);
        }
        let bytes = fs::read(&p).map_err(|e| format!("No se pudo leer el fondo: {e}"))?;
        let encoded = base64_encode_bytes(&bytes);
        Ok(Some(format!("data:{mime};base64,{encoded}")))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn open_taskbar_settings() -> Result<(), String> {
    Command::new("cmd.exe")
        .args(["/C", "start", "", "ms-settings:taskbar"])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("No se pudo abrir la configuración de Windows: {e}"))?;
    Ok(())
}
