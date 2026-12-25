use crate::modules::jobs::JobTask;
use crate::state::AppState;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, State};
use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ};
use winreg::RegKey;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WingetUpdateItem {
    pub name: String,
    pub id: String,
    pub current_version: String,
    pub available_version: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WingetScanResult {
    pub winget_available: bool,
    pub message: Option<String>,
    pub items: Vec<WingetUpdateItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpgradeActionResult {
    pub id: String,
    pub success: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DevManagerStatus {
    pub id: String,
    pub label: String,
    pub installed: bool,
    pub version: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DevPackageUpdate {
    pub manager: String,
    pub name: String,
    pub current_version: String,
    pub available_version: String,
}

fn command_exists(cmd: &str) -> bool {
    Command::new("where.exe")
        .arg(cmd)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

fn run_hidden_capture(program: &str, args: &[&str]) -> Result<(i32, String, String), String> {
    let output = Command::new(program)
        .args(args)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("No se pudo ejecutar {program}: {e}"))?;
    let code = output.status.code().unwrap_or(-1);
    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    Ok((code, stdout, stderr))
}

fn parse_winget_table(stdout: &str) -> Vec<WingetUpdateItem> {
    let lines: Vec<&str> = stdout
        .lines()
        .map(|l| l.rsplit('\r').next().unwrap_or(l))
        .collect();
    let Some(sep_idx) = lines.iter().position(|l| {
        let trimmed = l.trim();
        trimmed.len() >= 10 && trimmed.chars().all(|c| c == '-')
    }) else {
        return Vec::new();
    };

    if sep_idx == 0 {
        return Vec::new();
    }

    let header_chars: Vec<char> = lines[sep_idx - 1].chars().collect();
    // Detectar posiciones de columnas en caracteres (evita desfase con tildes como "Versión")
    let mut col_starts: Vec<usize> = Vec::new();
    let mut i = 0usize;
    while i < header_chars.len() {
        while i < header_chars.len() && header_chars[i] == ' ' {
            i += 1;
        }
        if i < header_chars.len() {
            col_starts.push(i);
            while i < header_chars.len() {
                if header_chars[i] == ' '
                    && i + 1 < header_chars.len()
                    && header_chars[i + 1] == ' '
                {
                    break;
                }
                i += 1;
            }
        }
    }

    let mut items = Vec::new();
    for &raw_line in lines.iter().skip(sep_idx + 1) {
        let line = raw_line.trim_end();
        if line.is_empty() {
            continue;
        }
        let lower = line.to_lowercase();
        if lower.contains("actualizacion")
            || lower.contains("upgrades available")
            || lower.contains("package(s)")
            || lower.contains("paquete(s)")
        {
            continue;
        }

        let line_chars: Vec<char> = line.chars().collect();
        let parts: Vec<String> = if col_starts.len() >= 4 {
            let mut cols = Vec::with_capacity(col_starts.len());
            for idx in 0..col_starts.len() {
                let start = col_starts[idx];
                if start >= line_chars.len() {
                    cols.push(String::new());
                    continue;
                }
                let end = if idx + 1 < col_starts.len() {
                    col_starts[idx + 1].min(line_chars.len())
                } else {
                    line_chars.len()
                };
                if start <= end {
                    let s: String = line_chars[start..end].iter().collect();
                    cols.push(s.trim().to_string());
                } else {
                    cols.push(String::new());
                }
            }
            cols
        } else {
            line.split("  ")
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect()
        };

        if parts.len() >= 4 && !parts[1].is_empty() && !parts[1].contains(' ') {
            items.push(WingetUpdateItem {
                name: parts[0].clone(),
                id: parts[1].clone(),
                current_version: parts[2].clone(),
                available_version: parts[3].clone(),
                source: parts.get(4).cloned().unwrap_or_else(|| "winget".into()),
            });
        }
    }

    items
}

#[tauri::command]
pub async fn check_winget_updates(
    include_unknown: bool,
    include_pinned: bool,
) -> Result<WingetScanResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !command_exists("winget") {
            return Ok(WingetScanResult {
                winget_available: false,
                message: Some("WinGet no está instalado o no está en el PATH del sistema.".into()),
                items: Vec::new(),
            });
        }

        let mut args = vec![
            "upgrade",
            "--disable-interactivity",
            "--accept-source-agreements",
        ];
        if include_unknown {
            args.push("--include-unknown");
        }
        if include_pinned {
            args.push("--include-pinned");
        }

        let (code, stdout, stderr) = run_hidden_capture("winget", &args)?;
        let items = parse_winget_table(&stdout);

        let message = if items.is_empty() {
            if code != 0 && !stderr.trim().is_empty() {
                Some(stderr.trim().to_string())
            } else {
                Some("Todas las aplicaciones compatibles están actualizadas.".into())
            }
        } else {
            None
        };

        Ok(WingetScanResult {
            winget_available: true,
            message,
            items,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn upgrade_winget_package(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    name: Option<String>,
) -> Result<String, String> {
    let trimmed = id.trim().to_string();
    if trimmed.is_empty() || trimmed.contains(char::is_whitespace) {
        return Err("ID de paquete inválido".into());
    }
    let title = name.unwrap_or_else(|| trimmed.clone());
    let job_id = state.jobs.enqueue_installer(
        &app,
        "winget_upgrade",
        format!("Actualizar {title}"),
        trimmed.clone(),
        move |jid| JobTask::WingetUpgrade {
            job_id: jid,
            package_id: trimmed,
        },
    );
    Ok(job_id)
}

#[tauri::command]
pub async fn detect_dev_managers() -> Result<Vec<DevManagerStatus>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let defs = [
            ("pip", "Python (pip)", "pip", &["--version"][..]),
            ("npm", "Node.js (npm global)", "npm.cmd", &["--version"][..]),
            ("scoop", "Scoop", "scoop.cmd", &["--version"][..]),
            ("choco", "Chocolatey", "choco.exe", &["--version"][..]),
        ];

        let list: Vec<DevManagerStatus> = defs
            .into_par_iter()
            .map(|(id, label, bin, ver_args)| {
                let installed = command_exists(bin) || command_exists(id);
                let version = if installed {
                    run_hidden_capture(bin, ver_args)
                        .ok()
                        .and_then(|(c, out, _)| {
                            if c == 0 {
                                out.lines().next().map(|l| l.trim().to_string())
                            } else {
                                None
                            }
                        })
                } else {
                    None
                };
                DevManagerStatus {
                    id: id.into(),
                    label: label.into(),
                    installed,
                    version,
                }
            })
            .collect();
        Ok(list)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn scan_dev_updates(manager: String) -> Result<Vec<DevPackageUpdate>, String> {
    tauri::async_runtime::spawn_blocking(move || match manager.as_str() {
        "pip" => {
            let (code, stdout, stderr) =
                run_hidden_capture("pip", &["list", "--outdated", "--format=json"])?;
            if code != 0 && stdout.trim().is_empty() {
                return Err(stderr.trim().to_string());
            }
            let parsed: Vec<serde_json::Value> =
                serde_json::from_str(&stdout).unwrap_or_default();
            Ok(parsed
                .into_iter()
                .filter_map(|v| {
                    Some(DevPackageUpdate {
                        manager: "pip".into(),
                        name: v.get("name")?.as_str()?.to_string(),
                        current_version: v.get("version")?.as_str()?.to_string(),
                        available_version: v.get("latest_version")?.as_str()?.to_string(),
                    })
                })
                .collect())
        }
        "npm" => {
            // npm outdated -g --json devuelve código 1 cuando hay paquetes desactualizados
            let (_code, stdout, _stderr) =
                run_hidden_capture("npm.cmd", &["outdated", "-g", "--json"])?;
            if stdout.trim().is_empty() {
                return Ok(Vec::new());
            }
            let parsed: serde_json::Map<String, serde_json::Value> =
                serde_json::from_str(&stdout).unwrap_or_default();
            Ok(parsed
                .into_iter()
                .filter_map(|(name, v)| {
                    Some(DevPackageUpdate {
                        manager: "npm".into(),
                        name,
                        current_version: v
                            .get("current")
                            .and_then(|x| x.as_str())
                            .unwrap_or("?")
                            .to_string(),
                        available_version: v
                            .get("latest")
                            .and_then(|x| x.as_str())
                            .unwrap_or("?")
                            .to_string(),
                    })
                })
                .collect())
        }
        "scoop" => {
            let (_code, stdout, _stderr) = run_hidden_capture("scoop.cmd", &["status"])?;
            let mut items = Vec::new();
            for line in stdout.lines() {
                let trimmed = line.trim();
                if trimmed.is_empty()
                    || trimmed.starts_with("Name")
                    || trimmed.starts_with("----")
                    || trimmed.starts_with("Everything is ok")
                    || trimmed.starts_with("WARN")
                {
                    continue;
                }
                let cols: Vec<&str> = trimmed.split_whitespace().collect();
                if cols.len() >= 3 {
                    items.push(DevPackageUpdate {
                        manager: "scoop".into(),
                        name: cols[0].to_string(),
                        current_version: cols[1].to_string(),
                        available_version: cols[2].to_string(),
                    });
                }
            }
            Ok(items)
        }
        "choco" => {
            let (_code, stdout, _stderr) =
                run_hidden_capture("choco.exe", &["outdated", "-r"])?;
            let mut items = Vec::new();
            for line in stdout.lines() {
                let cols: Vec<&str> = line.trim().split('|').collect();
                if cols.len() >= 3 {
                    items.push(DevPackageUpdate {
                        manager: "choco".into(),
                        name: cols[0].to_string(),
                        current_version: cols[1].to_string(),
                        available_version: cols[2].to_string(),
                    });
                }
            }
            Ok(items)
        }
        _ => Err("Gestor no soportado".into()),
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn upgrade_dev_package(
    app: AppHandle,
    state: State<'_, AppState>,
    manager: String,
    name: String,
) -> Result<String, String> {
    let pkg = name.trim().to_string();
    if pkg.is_empty() || pkg.contains(char::is_whitespace) {
        return Err("Nombre de paquete inválido".into());
    }
    let mgr = manager.clone();
    let job_id = state.jobs.enqueue_installer(
        &app,
        "dev_upgrade",
        format!("Actualizar {pkg} ({mgr})"),
        format!("{mgr}:{pkg}"),
        move |jid| JobTask::DevUpgrade {
            job_id: jid,
            manager: mgr,
            package_name: pkg,
        },
    );
    Ok(job_id)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoreAppItem {
    pub store: String,
    pub app_id: String,
    pub name: String,
    pub update_pending: bool,
    pub status_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoreScanResult {
    pub steam_installed: bool,
    pub epic_installed: bool,
    pub items: Vec<StoreAppItem>,
}

fn extract_vdf_value(line: &str, key: &str) -> Option<String> {
    let parts: Vec<&str> = line.split('"').collect();
    // Formato típico VDF: \t"Key"\t\t"Value" -> parts[1] = key, parts[3] = value
    if parts.len() >= 4 && parts[1].eq_ignore_ascii_case(key) {
        return Some(parts[3].to_string());
    }
    None
}

fn collect_steam_libraries(steam_root: &Path) -> Vec<PathBuf> {
    let mut libs = HashSet::new();
    let main_steamapps = steam_root.join("steamapps");
    if main_steamapps.is_dir() {
        libs.insert(main_steamapps.clone());
    }
    let vdf = main_steamapps.join("libraryfolders.vdf");
    if let Ok(content) = fs::read_to_string(&vdf) {
        for line in content.lines() {
            if let Some(p) = extract_vdf_value(line, "path") {
                let candidate = PathBuf::from(p.replace("\\\\", "\\")).join("steamapps");
                if candidate.is_dir() {
                    libs.insert(candidate);
                }
            }
        }
    }
    libs.into_iter().collect()
}

#[tauri::command]
pub async fn scan_store_updates() -> Result<StoreScanResult, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);

        let steam_path = hkcu
            .open_subkey_with_flags(r"Software\Valve\Steam", KEY_READ)
            .ok()
            .and_then(|k| k.get_value::<String, _>("SteamPath").ok())
            .or_else(|| {
                hklm.open_subkey_with_flags(r"SOFTWARE\WOW6432Node\Valve\Steam", KEY_READ)
                    .ok()
                    .and_then(|k| k.get_value::<String, _>("InstallPath").ok())
            });

        let epic_installed = hklm
            .open_subkey_with_flags(
                r"SOFTWARE\WOW6432Node\Epic Games\EpicGamesLauncher",
                KEY_READ,
            )
            .is_ok()
            || hklm
                .open_subkey_with_flags(r"SOFTWARE\Epic Games\EpicGamesLauncher", KEY_READ)
                .is_ok();

        let mut items = Vec::new();
        let steam_installed = steam_path.as_ref().is_some_and(|p| Path::new(p).exists());

        if let Some(ref sp) = steam_path {
            for lib in collect_steam_libraries(Path::new(sp)) {
                let Ok(entries) = fs::read_dir(&lib) else {
                    continue;
                };
                for entry in entries.flatten() {
                    let path = entry.path();
                    let fname = entry.file_name().to_string_lossy().to_lowercase();
                    if !fname.starts_with("appmanifest_") || !fname.ends_with(".acf") {
                        continue;
                    }
                    let Ok(raw) = fs::read_to_string(&path) else {
                        continue;
                    };
                    let mut app_id = String::new();
                    let mut name = String::new();
                    let mut flags: u32 = 0;
                    for line in raw.lines() {
                        if let Some(v) = extract_vdf_value(line, "appid") {
                            app_id = v;
                        } else if let Some(v) = extract_vdf_value(line, "name") {
                            name = v;
                        } else if let Some(v) = extract_vdf_value(line, "StateFlags") {
                            flags = v.parse::<u32>().unwrap_or(0);
                        }
                    }
                    if app_id.is_empty() || name.is_empty() {
                        continue;
                    }
                    // En Steam StateFlags: bit 2 (2) o 256/512/1024 indican actualización/descarga requerida o en curso
                    let update_pending = (flags & (2 | 256 | 512 | 1024)) != 0;
                    if update_pending {
                        items.push(StoreAppItem {
                            store: "Steam".into(),
                            app_id,
                            name,
                            update_pending: true,
                            status_text: "Actualización pendiente en Steam".into(),
                        });
                    }
                }
            }
        }

        items.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        Ok(StoreScanResult {
            steam_installed,
            epic_installed,
            items,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn open_store_updates(store: String) -> Result<(), String> {
    let target = match store.to_lowercase().as_str() {
        "steam" => "steam://open/downloads",
        "epic" | "epic games" => "com.epicgames.launcher://store",
        _ => return Err("Tienda no soportada".into()),
    };
    Command::new("cmd.exe")
        .args(["/C", "start", "", target])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("No se pudo abrir {store}: {e}"))?;
    Ok(())
}
