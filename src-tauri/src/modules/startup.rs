use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use winreg::enums::{RegType, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ};
use winreg::{RegKey, RegValue};

const RUN_SUBKEY: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Run";
const RUN32_SUBKEY: &str = r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run";
const APPROVED_RUN: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
const APPROVED_RUN32: &str =
    r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run32";
const APPROVED_FOLDER: &str =
    r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StartupItem {
    pub id: String,
    pub name: String,
    pub command: String,
    pub publisher: String,
    pub location: String,
    pub impact: String,
    pub enabled: bool,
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
        out.push(StartupItem {
            id: format!("{}|{}", id_prefix, name),
            publisher: guess_publisher(&name, &command),
            impact: guess_impact(&name, &command),
            name,
            command,
            location: location_label.to_string(),
            enabled,
        });
    }
}

fn collect_startup_folder(
    out: &mut Vec<StartupItem>,
    folder: PathBuf,
    approved_root: &RegKey,
    id_prefix: &str,
    location_label: &str,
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
        let display_name = path
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| file_name.clone());
        let enabled = *approved.get(&file_name.to_lowercase()).unwrap_or(&true);

        out.push(StartupItem {
            id: format!("{}|{}", id_prefix, file_name),
            publisher: guess_publisher(&display_name, &command),
            impact: guess_impact(&display_name, &command),
            name: display_name,
            command,
            location: location_label.to_string(),
            enabled,
        });
    }
}

#[tauri::command]
pub fn list_startup_items() -> Result<Vec<StartupItem>, String> {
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
    );
    collect_registry_run(
        &mut items,
        &hklm,
        RUN_SUBKEY,
        APPROVED_RUN,
        "hklm_run",
        r"HKLM\...\CurrentVersion\Run",
    );
    collect_registry_run(
        &mut items,
        &hklm,
        RUN32_SUBKEY,
        APPROVED_RUN32,
        "hklm_run32",
        r"HKLM\WOW6432Node\...\Run",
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
        );
    }

    items.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(items)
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
