use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use windows::Win32::Foundation::{S_FALSE, S_OK};
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
use winreg::enums::{RegType, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ};
use winreg::{RegKey, RegValue};

const RUN_SUBKEY: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Run";
const RUN32_SUBKEY: &str = r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run";
const APPROVED_RUN: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
const APPROVED_RUN32: &str =
    r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run32";
const APPROVED_FOLDER: &str =
    r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder";

static ICON_CACHE: Lazy<Mutex<HashMap<String, Option<String>>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));

struct ComGuard(bool);

impl ComGuard {
    fn init_apartment() -> Self {
        let hr = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
        Self(hr == S_OK || hr == S_FALSE)
    }
}

impl Drop for ComGuard {
    fn drop(&mut self) {
        if self.0 {
            unsafe {
                CoUninitialize();
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StartupItem {
    pub id: String,
    pub name: String,
    pub display_name: String,
    pub command: String,
    pub publisher: String,
    pub location: String,
    pub impact: String,
    pub enabled: bool,
    pub icon_data_url: Option<String>,
}

fn read_approved_map(root: &RegKey, subkey: &str) -> HashMap<String, bool> {
    let mut map = HashMap::new();
    if let Ok(key) = root.open_subkey_with_flags(subkey, KEY_READ) {
        for (name, value) in key.enum_values().flatten() {
            if let Some(&first) = value.bytes.first() {
                // En Windows StartupApproved: 0x02 (par) = habilitado, 0x03 (impar) = deshabilitado
                let enabled = first % 2 == 0;
                map.insert(name.to_lowercase(), enabled);
            }
        }
    }
    map
}

fn current_filetime_bytes() -> [u8; 8] {
    // 100-nanosecond intervals since 1601-01-01
    const EPOCH_DIFF_SECS: u64 = 11_644_473_600;
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let ft = secs.saturating_add(EPOCH_DIFF_SECS).saturating_mul(10_000_000);
    ft.to_le_bytes()
}

fn set_approved_state(
    root: &RegKey,
    subkey: &str,
    value_name: &str,
    enable: bool,
) -> Result<(), String> {
    let (key, _) = root.create_subkey(subkey).map_err(|e| {
        format!(
            "No se pudo modificar StartupApproved (¿ejecutando como administrador?): {}",
            e
        )
    })?;

    let mut bytes = [0u8; 12];
    if enable {
        bytes[0] = 0x02;
    } else {
        bytes[0] = 0x03;
        let ft = current_filetime_bytes();
        bytes[4..12].copy_from_slice(&ft);
    }

    let reg_val = RegValue {
        bytes: bytes.to_vec(),
        vtype: RegType::REG_BINARY,
    };

    key.set_raw_value(value_name, &reg_val)
        .map_err(|e| format!("No se pudo actualizar el estado de {}: {}", value_name, e))?;
    Ok(())
}

fn extract_command_target(command: &str) -> Option<String> {
    let expanded = crate::modules::hooks::expand_env_vars(command);
    let trimmed = expanded.trim_start();
    if trimmed.is_empty() {
        return None;
    }

    if let Some(rest) = trimmed.strip_prefix('"') {
        let end = rest.find('"')?;
        let target = rest[..end].trim();
        return if target.is_empty() {
            None
        } else {
            Some(target.to_string())
        };
    }

    let lower = trimmed.to_ascii_lowercase();
    let mut best_end: Option<usize> = None;
    for ext in [".exe", ".lnk", ".bat", ".cmd"] {
        let mut search_from = 0usize;
        while let Some(rel) = lower[search_from..].find(ext) {
            let end = search_from + rel + ext.len();
            let boundary_ok = lower
                .as_bytes()
                .get(end)
                .map(|b| matches!(b, b' ' | b'\t' | b','))
                .unwrap_or(true);
            if boundary_ok {
                best_end = Some(best_end.map_or(end, |prev| prev.min(end)));
                break;
            }
            search_from = end;
        }
    }

    best_end
        .map(|end| trimmed[..end].trim())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
}

fn is_guid_or_hash(s: &str) -> bool {
    let stripped = s.trim_matches(|c| c == '{' || c == '}');
    if stripped.len() >= 20 {
        let hex_or_dash = stripped
            .chars()
            .filter(|c| c.is_ascii_hexdigit() || *c == '-')
            .count();
        if hex_or_dash * 10 >= stripped.len() * 9 {
            return true;
        }
    }
    stripped.len() == 36 && stripped.chars().filter(|&c| c == '-').count() == 4
}

fn strip_hash_suffix(s: &str) -> &str {
    if let Some((prefix, suffix)) = s.rsplit_once('_') {
        let is_hex_suffix = suffix.len() >= 8 && suffix.chars().all(|c| c.is_ascii_hexdigit());
        if is_hex_suffix && !prefix.is_empty() {
            return prefix;
        }
    }
    s
}

fn capitalize_words(s: &str) -> String {
    s.split_whitespace()
        .map(|word| {
            let mut chars = word.chars();
            match chars.next() {
                Some(first) => {
                    let mut out = first.to_uppercase().to_string();
                    out.push_str(chars.as_str());
                    out
                }
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn friendly_display_name(raw_name: &str, command: &str, _publisher: &str) -> String {
    let raw_trimmed = raw_name.trim();
    let raw_low = raw_trimmed.to_ascii_lowercase();

    let known: &[(&str, &str)] = &[
        ("microsoftedgeautolaunch", "Microsoft Edge"),
        ("googlechromeautolaunch", "Google Chrome"),
        ("bravesoftware", "Brave Browser"),
        ("onedrivesetup", "Microsoft OneDrive"),
        ("onedrive", "Microsoft OneDrive"),
        ("discord", "Discord"),
        ("steam", "Steam"),
        ("spotify", "Spotify"),
        ("securityhealth", "Seguridad de Windows"),
        ("rtkauduservice", "Realtek Audio"),
        ("rtkhdvcpl", "Realtek Audio"),
        ("nvbackend", "NVIDIA App / GeForce"),
        ("nvidia", "NVIDIA App / GeForce"),
        ("msteams", "Microsoft Teams"),
        ("teams", "Microsoft Teams"),
        ("slack", "Slack"),
        ("zoom", "Zoom"),
        ("telegram", "Telegram"),
        ("whatsapp", "WhatsApp"),
        ("dropbox", "Dropbox"),
        ("docker", "Docker Desktop"),
        ("epicgames", "Epic Games Launcher"),
        ("ubisoft", "Ubisoft Connect"),
    ];

    for (needle, label) in known {
        if raw_low == *needle || raw_low.starts_with(needle) {
            return (*label).to_string();
        }
    }

    if is_guid_or_hash(raw_trimmed) {
        if let Some(target) = extract_command_target(command) {
            if let Some(stem) = Path::new(&target).file_stem().and_then(|s| s.to_str()) {
                let cleaned = strip_hash_suffix(stem).replace(['_', '-'], " ");
                let nice = capitalize_words(&cleaned);
                if !nice.is_empty() {
                    return nice;
                }
            }
        }
    }

    let stripped = strip_hash_suffix(raw_trimmed);
    let normalized = stripped.replace('_', " ");
    let collapsed = normalized.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.is_empty() {
        raw_trimmed.to_string()
    } else {
        collapsed
    }
}

fn extract_cached_icon(target: &str) -> Option<String> {
    let key = target.to_ascii_lowercase();
    if let Ok(cache) = ICON_CACHE.lock() {
        if let Some(cached) = cache.get(&key) {
            return cached.clone();
        }
    }

    let icon = if key.ends_with(".lnk") {
        crate::modules::hooks::extract_shortcut_icon_data_url(target)
    } else if key.ends_with(".exe") {
        crate::modules::hooks::extract_icon_from_spec(target, 32)
    } else {
        None
    };

    if let Ok(mut cache) = ICON_CACHE.lock() {
        cache.insert(key, icon.clone());
    }
    icon
}

fn guess_publisher(name: &str, command: &str) -> String {
    let hay = format!("{} {}", name, command).to_lowercase();
    let known: &[(&str, &str)] = &[
        ("microsoft", "Microsoft Corporation"),
        ("onedrive", "Microsoft Corporation"),
        ("edge", "Microsoft Corporation"),
        ("teams", "Microsoft Corporation"),
        ("windows", "Microsoft Corporation"),
        ("google", "Google LLC"),
        ("chrome", "Google LLC"),
        ("discord", "Discord Inc."),
        ("steam", "Valve Corporation"),
        ("spotify", "Spotify AB"),
        ("nvidia", "NVIDIA Corporation"),
        ("amd", "AMD"),
        ("radeon", "AMD"),
        ("intel", "Intel Corporation"),
        ("realtek", "Realtek Semiconductor"),
        ("logitech", "Logitech"),
        ("razer", "Razer Inc."),
        ("adobe", "Adobe Inc."),
        ("dropbox", "Dropbox Inc."),
        ("docker", "Docker Inc."),
        ("epicgames", "Epic Games"),
        ("ubisoft", "Ubisoft"),
        ("brave", "Brave Software"),
        ("firefox", "Mozilla"),
        ("slack", "Slack Technologies"),
        ("zoom", "Zoom Video Communications"),
        ("telegram", "Telegram FZ-LLC"),
        ("whatsapp", "Meta Platforms"),
    ];
    for (needle, pub_name) in known {
        if hay.contains(needle) {
            return (*pub_name).to_string();
        }
    }
    "Desconocido".to_string()
}

fn guess_impact(name: &str, command: &str) -> String {
    let hay = format!("{} {}", name, command).to_lowercase();
    let high = [
        "steam",
        "discord",
        "docker",
        "onedrive",
        "teams",
        "spotify",
        "adobe",
        "epicgames",
        "ubisoft",
        "chrome",
        "msedge",
        "slack",
        "zoom",
        "dropbox",
    ];
    if high.iter().any(|k| hay.contains(k)) {
        return "alto".to_string();
    }

    let medium = [
        "update",
        "updater",
        "helper",
        "launcher",
        "assistant",
        "sync",
        "tray",
        "nvidia",
        "radeon",
        "logi",
        "razer",
        "telegram",
        "whatsapp",
    ];
    if medium.iter().any(|k| hay.contains(k)) {
        return "medio".to_string();
    }

    let low = ["realtek", "audio", "hotkey", "keyboard", "security", "defender"];
    if low.iter().any(|k| hay.contains(k)) {
        return "bajo".to_string();
    }

    "desconocido".to_string()
}

fn collect_registry_run(
    out: &mut Vec<StartupItem>,
    root: &RegKey,
    run_subkey: &str,
    approved_subkey: &str,
    id_prefix: &str,
    location_label: &str,
    with_icons: bool,
) {
    let approved = read_approved_map(root, approved_subkey);
    let Ok(key) = root.open_subkey_with_flags(run_subkey, KEY_READ) else {
        return;
    };

    for (name, _) in key.enum_values().flatten() {
        let command = key.get_value::<String, _>(&name).unwrap_or_default();
        if command.trim().is_empty() {
            continue;
        }
        let enabled = *approved.get(&name.to_lowercase()).unwrap_or(&true);
        let publisher = guess_publisher(&name, &command);
        let display_name = friendly_display_name(&name, &command, &publisher);
        let icon_data_url = if with_icons {
            extract_command_target(&command).and_then(|target| extract_cached_icon(&target))
        } else {
            None
        };

        out.push(StartupItem {
            id: format!("{}|{}", id_prefix, name),
            impact: guess_impact(&name, &command),
            publisher,
            display_name,
            name,
            command,
            location: location_label.to_string(),
            enabled,
            icon_data_url,
        });
    }
}

fn collect_startup_folder(
    out: &mut Vec<StartupItem>,
    folder: PathBuf,
    approved_root: &RegKey,
    id_prefix: &str,
    location_label: &str,
    with_icons: bool,
) {
    if !folder.exists() {
        return;
    }
    let approved = read_approved_map(approved_root, APPROVED_FOLDER);
    let Ok(entries) = std::fs::read_dir(&folder) else {
        return;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let file_name = entry.file_name().to_string_lossy().to_string();
        if file_name.eq_ignore_ascii_case("desktop.ini") {
            continue;
        }
        let command = path.to_string_lossy().to_string();
        let stem = path
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| file_name.clone());
        let enabled = *approved.get(&file_name.to_lowercase()).unwrap_or(&true);
        let publisher = guess_publisher(&stem, &command);
        let display_name = friendly_display_name(&stem, &command, &publisher);
        let icon_data_url = if with_icons {
            extract_cached_icon(&command)
        } else {
            None
        };

        out.push(StartupItem {
            id: format!("{}|{}", id_prefix, file_name),
            impact: guess_impact(&stem, &command),
            publisher,
            display_name,
            name: stem,
            command,
            location: location_label.to_string(),
            enabled,
            icon_data_url,
        });
    }
}

fn collect_all_startup_items(with_icons: bool) -> Vec<StartupItem> {
    let mut items = Vec::new();
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);

    collect_registry_run(
        &mut items,
        &hkcu,
        RUN_SUBKEY,
        APPROVED_RUN,
        "hkcu_run",
        r"HKCU\...\CurrentVersion\Run",
        with_icons,
    );
    collect_registry_run(
        &mut items,
        &hklm,
        RUN_SUBKEY,
        APPROVED_RUN,
        "hklm_run",
        r"HKLM\...\CurrentVersion\Run",
        with_icons,
    );
    collect_registry_run(
        &mut items,
        &hklm,
        RUN32_SUBKEY,
        APPROVED_RUN32,
        "hklm_run32",
        r"HKLM\WOW6432Node\...\Run",
        with_icons,
    );

    if let Some(appdata) = std::env::var_os("APPDATA") {
        let user_startup = PathBuf::from(appdata)
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs")
            .join("Startup");
        collect_startup_folder(
            &mut items,
            user_startup,
            &hkcu,
            "user_folder",
            "shell:startup",
            with_icons,
        );
    }

    if let Some(programdata) = std::env::var_os("PROGRAMDATA") {
        let common_startup = PathBuf::from(programdata)
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs")
            .join("Startup");
        collect_startup_folder(
            &mut items,
            common_startup,
            &hklm,
            "common_folder",
            "shell:common startup",
            with_icons,
        );
    }

    items
}

pub fn count_enabled_startup_items() -> usize {
    collect_all_startup_items(false)
        .into_iter()
        .filter(|i| i.enabled)
        .count()
}

#[tauri::command]
pub async fn list_startup_items() -> Result<Vec<StartupItem>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let _com = ComGuard::init_apartment();
        let mut items = collect_all_startup_items(true);
        items.sort_by(|a, b| {
            a.display_name
                .to_lowercase()
                .cmp(&b.display_name.to_lowercase())
        });
        Ok(items)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn toggle_startup_item(id: String, enable: bool) -> Result<bool, String> {
    let (prefix, name) = id
        .split_once('|')
        .ok_or_else(|| format!("Identificador de arranque inválido: {}", id))?;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);

    match prefix {
        "hkcu_run" => set_approved_state(&hkcu, APPROVED_RUN, name, enable)?,
        "hklm_run" => set_approved_state(&hklm, APPROVED_RUN, name, enable)?,
        "hklm_run32" => set_approved_state(&hklm, APPROVED_RUN32, name, enable)?,
        "user_folder" => set_approved_state(&hkcu, APPROVED_FOLDER, name, enable)?,
        "common_folder" => set_approved_state(&hklm, APPROVED_FOLDER, name, enable)?,
        _ => return Err(format!("Origen de arranque desconocido: {}", prefix)),
    }

    Ok(enable)
}

const PULCRO_AUTOSTART_NAME: &str = "Pulcro Suite";

#[tauri::command]
pub fn get_autostart_enabled() -> Result<bool, String> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let Ok(run_key) = hkcu.open_subkey_with_flags(RUN_SUBKEY, KEY_READ) else {
        return Ok(false);
    };
    let val: Result<String, _> = run_key.get_value(PULCRO_AUTOSTART_NAME);
    if val.is_err() {
        return Ok(false);
    }
    let approved = read_approved_map(&hkcu, APPROVED_RUN);
    let is_approved = approved
        .get(&PULCRO_AUTOSTART_NAME.to_lowercase())
        .copied()
        .unwrap_or(true);
    Ok(is_approved)
}

#[tauri::command]
pub fn set_autostart_enabled(enabled: bool) -> Result<bool, String> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    if enabled {
        let exe = std::env::current_exe()
            .map_err(|e| format!("No se pudo obtener la ruta del ejecutable: {e}"))?;
        let cmd = format!("\"{}\" --minimized", exe.to_string_lossy());
        let (run_key, _) = hkcu
            .create_subkey(RUN_SUBKEY)
            .map_err(|e| format!("No se pudo abrir Run en el Registro: {e}"))?;
        run_key
            .set_value(PULCRO_AUTOSTART_NAME, &cmd)
            .map_err(|e| format!("No se pudo guardar la clave de inicio: {e}"))?;
        let _ = set_approved_state(&hkcu, APPROVED_RUN, PULCRO_AUTOSTART_NAME, true);
        Ok(true)
    } else {
        if let Ok(run_key) =
            hkcu.open_subkey_with_flags(RUN_SUBKEY, winreg::enums::KEY_SET_VALUE)
        {
            let _ = run_key.delete_value(PULCRO_AUTOSTART_NAME);
        }
        Ok(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extract_command_target_handles_quoted_and_unquoted_paths() {
        assert_eq!(
            extract_command_target(r#""C:\Program Files\App\MyApp.exe" --background"#),
            Some(r"C:\Program Files\App\MyApp.exe".to_string())
        );
        assert_eq!(
            extract_command_target(r"C:\Program Files\My Vendor\Tool.exe /silent"),
            Some(r"C:\Program Files\My Vendor\Tool.exe".to_string())
        );
        assert_eq!(
            extract_command_target(r"C:\Windows\System32\SecurityHealthSystray.exe"),
            Some(r"C:\Windows\System32\SecurityHealthSystray.exe".to_string())
        );
        assert_eq!(
            extract_command_target(r"C:\Users\User\AppData\Roaming\App\Launcher.lnk"),
            Some(r"C:\Users\User\AppData\Roaming\App\Launcher.lnk".to_string())
        );
        assert_eq!(extract_command_target("   "), None);
    }

    #[test]
    fn friendly_display_name_maps_known_and_normal_names() {
        assert_eq!(
            friendly_display_name(
                "MicrosoftEdgeAutoLaunch_ABCDEF123456",
                r#""C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe""#,
                "Microsoft Corporation"
            ),
            "Microsoft Edge"
        );
        assert_eq!(
            friendly_display_name(
                "GoogleChromeAutoLaunch_9876543210ABCDEF",
                r#""C:\Program Files\Google\Chrome\Application\chrome.exe""#,
                "Google LLC"
            ),
            "Google Chrome"
        );
        assert_eq!(
            friendly_display_name("SecurityHealth", "", "Microsoft Corporation"),
            "Seguridad de Windows"
        );
        assert_eq!(
            friendly_display_name("RtkAudUService", "", "Realtek Semiconductor"),
            "Realtek Audio"
        );
        assert_eq!(
            friendly_display_name("NvBackend", "", "NVIDIA Corporation"),
            "NVIDIA App / GeForce"
        );
        assert_eq!(
            friendly_display_name("Mi_Utilidad_Local", "", "Desconocido"),
            "Mi Utilidad Local"
        );
    }
}
