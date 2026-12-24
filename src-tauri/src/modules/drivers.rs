use serde::{Deserialize, Serialize};
use std::fs;
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::Command;
use walkdir::WalkDir;
use windows::core::PCWSTR;
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DriverItem {
    pub device_name: String,
    pub manufacturer: String,
    pub device_class: String,
    pub driver_version: String,
    pub driver_date: String,
    pub inf_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DriverBackupResult {
    pub dest_dir: String,
    pub exported_count: u64,
    pub total_bytes: u64,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DriverRestoreResult {
    pub source_dir: String,
    pub added_count: u64,
    pub reboot_required: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DriverUpdateItem {
    pub update_id: String,
    pub title: String,
    pub driver_class: String,
    pub manufacturer: String,
    pub model: String,
    pub driver_date: String,
    pub reboot_required: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DriverInstallResult {
    pub installed_count: u64,
    pub failed_count: u64,
    pub reboot_required: bool,
    pub restore_point_created: bool,
    pub message: String,
}

fn format_cim_date(raw: &str) -> String {
    // Win32_PnPSignedDriver.DriverDate puede venir como "/Date(1700000000000)/" o ISO
    if let Some(inner) = raw.strip_prefix("/Date(").and_then(|s| s.strip_suffix(")/")) {
        if let Ok(ms) = inner.parse::<i64>() {
            let secs = ms / 1000;
            // Conversión simple YYYY-MM-DD sin crate chrono
            let days = secs.div_euclid(86400) + 719468;
            let era = if days >= 0 { days } else { days - 146096 } / 146097;
            let doe = days - era * 146097;
            let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
            let y = yoe + era * 400;
            let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
            let mp = (5 * doy + 2) / 153;
            let d = doy - (153 * mp + 2) / 5 + 1;
            let m = mp + if mp < 10 { 3 } else { -9 };
            let year = y + if m <= 2 { 1 } else { 0 };
            return format!("{year:04}-{m:02}-{d:02}");
        }
    }
    raw.chars().take(10).collect()
}

fn run_ps_json(script: &str) -> Result<String, String> {
    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-WindowStyle",
            "Hidden",
            "-Command",
            script,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Error ejecutando PowerShell: {e}"))?;

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if err.is_empty() {
            "Error en consulta de controladores".into()
        } else {
            err
        });
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

#[tauri::command]
pub async fn list_drivers() -> Result<Vec<DriverItem>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let script = "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Get-CimInstance Win32_PnPSignedDriver | Where-Object { $_.DeviceName } | Select-Object DeviceName, Manufacturer, DeviceClass, DriverVersion, DriverDate, InfName | ConvertTo-Json -Compress";
        let raw = run_ps_json(script)?;
        if raw.is_empty() {
            return Ok(Vec::new());
        }

        let val: serde_json::Value =
            serde_json::from_str(&raw).map_err(|e| format!("JSON inválido: {e}"))?;
        let arr = match val {
            serde_json::Value::Array(a) => a,
            obj @ serde_json::Value::Object(_) => vec![obj],
            _ => Vec::new(),
        };

        let mut list: Vec<DriverItem> = arr
            .into_iter()
            .filter_map(|v| {
                let name = v.get("DeviceName")?.as_str()?.trim().to_string();
                if name.is_empty() {
                    return None;
                }
                let raw_date = v
                    .get("DriverDate")
                    .and_then(|x| x.as_str())
                    .unwrap_or("");
                Some(DriverItem {
                    device_name: name,
                    manufacturer: v
                        .get("Manufacturer")
                        .and_then(|x| x.as_str())
                        .unwrap_or("Desconocido")
                        .to_string(),
                    device_class: v
                        .get("DeviceClass")
                        .and_then(|x| x.as_str())
                        .unwrap_or("Otros")
                        .to_string(),
                    driver_version: v
                        .get("DriverVersion")
                        .and_then(|x| x.as_str())
                        .unwrap_or("—")
                        .to_string(),
                    driver_date: if raw_date.is_empty() {
                        "—".into()
                    } else {
                        format_cim_date(raw_date)
                    },
                    inf_name: v
                        .get("InfName")
                        .and_then(|x| x.as_str())
                        .unwrap_or("—")
                        .to_string(),
                })
            })
            .collect();

        list.sort_by(|a, b| {
            a.device_class
                .cmp(&b.device_class)
                .then(a.device_name.cmp(&b.device_name))
        });
        Ok(list)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn export_drivers(dest_dir: String) -> Result<DriverBackupResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let trimmed = dest_dir.trim();
        if trimmed.is_empty() {
            return Err("Debes indicar una carpeta de destino válida.".into());
        }
        let dest_path = Path::new(trimmed);
        fs::create_dir_all(dest_path)
            .map_err(|e| format!("No se pudo crear la carpeta destino: {e}"))?;

        let output = Command::new("pnputil.exe")
            .args(["/export-driver", "*", trimmed])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("No se pudo ejecutar pnputil: {e}"))?;

        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let out = String::from_utf8_lossy(&output.stdout).trim().to_string();
            return Err(if !err.is_empty() { err } else { out });
        }

        let mut total_bytes = 0u64;
        let mut inf_count = 0u64;
        for entry in WalkDir::new(dest_path).into_iter().filter_map(|e| e.ok()) {
            let p = entry.path();
            if p.is_file() {
                total_bytes += entry.metadata().map(|m| m.len()).unwrap_or(0);
                if p.extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.eq_ignore_ascii_case("inf"))
                    .unwrap_or(false)
                {
                    inf_count += 1;
                }
            }
        }

        Ok(DriverBackupResult {
            dest_dir: trimmed.to_string(),
            exported_count: inf_count,
            total_bytes,
            message: format!("Respaldo completado: {inf_count} paquetes de controladores exportados."),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn restore_drivers(source_dir: String) -> Result<DriverRestoreResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !crate::is_process_elevated() {
            return Err("Se requieren permisos de administrador para restaurar controladores.".into());
        }
        let trimmed = source_dir.trim();
        let src_path = Path::new(trimmed);
        if trimmed.is_empty() || !src_path.exists() {
            return Err("La carpeta de respaldo indicada no existe.".into());
        }

        let pattern = format!(r"{}\*.inf", trimmed.trim_end_matches(['\\', '/']));
        let output = Command::new("pnputil.exe")
            .args(["/add-driver", &pattern, "/subdirs", "/install"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("No se pudo ejecutar pnputil: {e}"))?;

        let code = output.status.code().unwrap_or(-1);
        let stdout = String::from_utf8_lossy(&output.stdout).to_string();
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();
        let reboot_required = code == 3010
            || stdout.to_lowercase().contains("reboot")
            || stdout.to_lowercase().contains("reinic");

        if code != 0 && code != 3010 {
            return Err(if !stderr.trim().is_empty() {
                stderr.trim().to_string()
            } else {
                stdout.trim().to_string()
            });
        }

        let added_count = WalkDir::new(src_path)
            .into_iter()
            .filter_map(|e| e.ok())
            .filter(|e| {
                e.path().is_file()
                    && e.path()
                        .extension()
                        .and_then(|x| x.to_str())
                        .map(|x| x.eq_ignore_ascii_case("inf"))
                        .unwrap_or(false)
            })
            .count() as u64;

        Ok(DriverRestoreResult {
            source_dir: trimmed.to_string(),
            added_count,
            reboot_required,
            message: if reboot_required {
                "Controladores restaurados. Windows requiere reiniciar para completar los cambios.".into()
            } else {
                "Controladores restaurados correctamente.".into()
            },
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn open_driver_folder(path: String) -> Result<(), String> {
    let target_path = Path::new(path.trim());
    if !target_path.exists() {
        fs::create_dir_all(target_path).map_err(|e| e.to_string())?;
    }
    let op: Vec<u16> = "open\0".encode_utf16().collect();
    let target: Vec<u16> = format!("{}\0", path.trim()).encode_utf16().collect();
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

#[tauri::command]
pub async fn search_driver_updates() -> Result<Vec<DriverUpdateItem>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let script = r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$session = New-Object -ComObject Microsoft.Update.Session
$searcher = $session.CreateUpdateSearcher()
$res = $searcher.Search("Type='Driver' and IsInstalled=0")
$list = @()
foreach ($u in $res.Updates) {
    if ($u.IsBeta) { continue }
    $title = [string]$u.Title
    if ($title -match '(?i)\b(beta|preview|insider)\b') { continue }
    $list += [PSCustomObject]@{
        update_id = [string]$u.Identity.UpdateID
        title = $title
        driver_class = [string]$u.DriverClass
        manufacturer = [string]$u.DriverManufacturer
        model = [string]$u.DriverModel
        driver_date = if ($u.DriverVerDate) { $u.DriverVerDate.ToString('yyyy-MM-dd') } else { '—' }
        reboot_required = [bool]$u.RebootRequired
    }
}
$list | ConvertTo-Json -Compress
"#;
        let raw = run_ps_json(script)?;
        if raw.is_empty() || raw == "null" {
            return Ok(Vec::new());
        }
        let val: serde_json::Value =
            serde_json::from_str(&raw).map_err(|e| format!("JSON WUAPI inválido: {e}"))?;
        let arr = match val {
            serde_json::Value::Array(a) => a,
            obj @ serde_json::Value::Object(_) => vec![obj],
            _ => Vec::new(),
        };
        Ok(arr
            .into_iter()
            .filter_map(|v| serde_json::from_value::<DriverUpdateItem>(v).ok())
            .collect())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn install_driver_updates(
    update_ids: Vec<String>,
    create_restore_point: bool,
) -> Result<DriverInstallResult, String> {
    if !crate::is_process_elevated() {
        return Err("Se requieren permisos de administrador para instalar controladores.".into());
    }
    if update_ids.is_empty() {
        return Err("No hay controladores seleccionados para instalar.".into());
    }

    let mut restore_point_created = false;
    if create_restore_point {
        crate::modules::privacy::create_restore_point()?;
        restore_point_created = true;
    }

    tauri::async_runtime::spawn_blocking(move || {
        // Sanitizar UpdateIDs (solo GUID/alfanuméricos/guiones)
        let safe_ids: Vec<String> = update_ids
            .into_iter()
            .filter(|id| !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'))
            .collect();
        if safe_ids.is_empty() {
            return Err("IDs de actualización inválidos.".into());
        }
        let ids_joined = safe_ids
            .iter()
            .map(|id| format!("'{id}'"))
            .collect::<Vec<_>>()
            .join(",");

        let script = format!(
            r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$targetIds = @({ids_joined})
$session = New-Object -ComObject Microsoft.Update.Session
$searcher = $session.CreateUpdateSearcher()
$res = $searcher.Search("Type='Driver' and IsInstalled=0")
$toInstall = New-Object -ComObject Microsoft.Update.UpdateColl
foreach ($u in $res.Updates) {{
    if ($targetIds -contains [string]$u.Identity.UpdateID) {{
        [void]$toInstall.Add($u)
    }}
}}
if ($toInstall.Count -eq 0) {{
    [PSCustomObject]@{{ installed_count = 0; failed_count = 0; reboot_required = $false; message = 'No se encontraron los controladores seleccionados.' }} | ConvertTo-Json -Compress
    exit 0
}}
$downloader = $session.CreateUpdateDownloader()
$downloader.Updates = $toInstall
[void]$downloader.Download()
$installer = $session.CreateUpdateInstaller()
$installer.Updates = $toInstall
$installRes = $installer.Install()
$ok = 0; $fail = 0
for ($i = 0; $i -lt $toInstall.Count; $i++) {{
    $r = $installRes.GetUpdateResult($i)
    if ($r.ResultCode -eq 2) {{ $ok++ }} else {{ $fail++ }}
}}
[PSCustomObject]@{{
    installed_count = $ok
    failed_count = $fail
    reboot_required = [bool]$installRes.RebootRequired
    message = "Instalados: $ok, Fallidos: $fail"
}} | ConvertTo-Json -Compress
"#
        );

        let raw = run_ps_json(&script)?;
        let parsed: serde_json::Value =
            serde_json::from_str(&raw).map_err(|e| format!("Respuesta WUAPI inválida: {e}"))?;
        let installed_count = parsed
            .get("installed_count")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        let failed_count = parsed
            .get("failed_count")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        let reboot_required = parsed
            .get("reboot_required")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let message = parsed
            .get("message")
            .and_then(|v| v.as_str())
            .unwrap_or("Proceso finalizado")
            .to_string();

        Ok(DriverInstallResult {
            installed_count,
            failed_count,
            reboot_required,
            restore_point_created,
            message,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}
