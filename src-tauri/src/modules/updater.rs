use serde::{Deserialize, Serialize};
use std::os::windows::process::CommandExt;
use std::process::Command;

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
    pub winget_available: boolean_alias,
    pub message: Option<String>,
    pub items: Vec<WingetUpdateItem>,
}

type boolean_alias = bool;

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
    let lines: Vec<&str> = stdout.lines().collect();
    let Some(sep_idx) = lines.iter().position(|l| {
        let trimmed = l.trim();
        trimmed.len() >= 10 && trimmed.chars().all(|c| c == '-')
    }) else {
        return Vec::new();
    };

    if sep_idx == 0 {
        return Vec::new();
    }

    let header = lines[sep_idx - 1];
    // Detectar posiciones de columnas por espacios dobles en la cabecera (independiente del idioma)
    let mut col_starts: Vec<usize> = Vec::new();
    let bytes = header.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        while i < bytes.len() && bytes[i] == b' ' {
            i += 1;
        }
        if i < bytes.len() {
            col_starts.push(i);
            while i < bytes.len() {
                if bytes[i] == b' ' && i + 1 < bytes.len() && bytes[i + 1] == b' ' {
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
        // Ignorar líneas de resumen final ("2 actualizaciones disponibles.", "The following packages...", etc.)
        if lower.contains("actualizacion")
            || lower.contains("upgrades available")
            || lower.contains("package(s)")
            || lower.contains("paquete(s)")
        {
            continue;
        }

        // Extraer campos usando las columnas si coinciden, o por separación de 2+ espacios
        let parts: Vec<String> = if col_starts.len() >= 4 {
            let mut cols = Vec::with_capacity(col_starts.len());
            for idx in 0..col_starts.len() {
                let start = col_starts[idx];
                if start >= line.len() {
                    cols.push(String::new());
                    continue;
                }
                let end = if idx + 1 < col_starts.len() {
                    col_starts[idx + 1].min(line.len())
                } else {
                    line.len()
                };
                // Ajustar límites a fronteras UTF-8 válidas
                let s = line
                    .char_indices()
                    .find(|&(pos, _)| pos >= start)
                    .map(|(pos, _)| pos)
                    .unwrap_or(line.len());
                let e = line
                    .char_indices()
                    .find(|&(pos, _)| pos >= end)
                    .map(|(pos, _)| pos)
                    .unwrap_or(line.len());
                if s <= e {
                    cols.push(line[s..e].trim().to_string());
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
pub async fn upgrade_winget_package(id: String) -> Result<UpgradeActionResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let trimmed = id.trim().to_string();
        if trimmed.is_empty() || trimmed.contains(char::is_whitespace) {
            return Err("ID de paquete inválido".into());
        }
        let args = [
            "upgrade",
            "--id",
            &trimmed,
            "--exact",
            "--silent",
            "--accept-package-agreements",
            "--accept-source-agreements",
        ];
        let (code, stdout, stderr) = run_hidden_capture("winget", &args)?;
        let success = code == 0;
        let msg = if success {
            "Actualizado correctamente".into()
        } else {
            let detail = if !stderr.trim().is_empty() {
                stderr.trim().to_string()
            } else {
                stdout.lines().last().unwrap_or("Error al actualizar").trim().to_string()
            };
            format!("Error ({code}): {detail}")
        };
        Ok(UpgradeActionResult {
            id: trimmed,
            success,
            message: msg,
        })
    })
    .await
    .map_err(|e| e.to_string())?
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

        let mut list = Vec::with_capacity(defs.len());
        for (id, label, bin, ver_args) in defs {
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
            list.push(DevManagerStatus {
                id: id.into(),
                label: label.into(),
                installed,
                version,
            });
        }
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
pub async fn upgrade_dev_package(
    manager: String,
    name: String,
) -> Result<UpgradeActionResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let pkg = name.trim().to_string();
        if pkg.is_empty() || pkg.contains(char::is_whitespace) {
            return Err("Nombre de paquete inválido".into());
        }
        let (code, stdout, stderr) = match manager.as_str() {
            "pip" => run_hidden_capture("pip", &["install", "--upgrade", &pkg])?,
            "npm" => {
                let spec = format!("{pkg}@latest");
                run_hidden_capture("npm.cmd", &["install", "-g", &spec])?
            }
            "scoop" => run_hidden_capture("scoop.cmd", &["update", &pkg])?,
            "choco" => run_hidden_capture("choco.exe", &["upgrade", &pkg, "-y"])?,
            _ => return Err("Gestor no soportado".into()),
        };
        let success = code == 0;
        let msg = if success {
            "Actualizado correctamente".into()
        } else {
            let detail = if !stderr.trim().is_empty() {
                stderr.trim().to_string()
            } else {
                stdout.lines().last().unwrap_or("Error").trim().to_string()
            };
            format!("Error ({code}): {detail}")
        };
        Ok(UpgradeActionResult {
            id: pkg,
            success,
            message: msg,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}
