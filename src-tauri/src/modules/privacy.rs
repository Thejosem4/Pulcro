use crate::state::config_dir;
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};
use sysinfo::{Disks, ProcessesToUpdate, System};
use winreg::enums::{
    HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_SET_VALUE, KEY_WRITE,
};
use winreg::RegKey;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const CATALOG_JSON: &str = include_str!("privacy_catalog.json");

static CATALOG: Lazy<Result<Vec<CatalogEntry>, String>> = Lazy::new(|| {
    serde_json::from_str::<Vec<CatalogEntry>>(CATALOG_JSON)
        .map_err(|e| format!("Error al cargar el catálogo de privacidad: {}", e))
});

#[derive(Debug, Clone, Deserialize)]
struct CatalogEntry {
    id: String,
    group: String,
    #[serde(default)]
    group_en: Option<String>,
    title: String,
    #[serde(default)]
    title_en: Option<String>,
    description: String,
    #[serde(default)]
    description_en: Option<String>,
    recommended: bool,
    risk: String,
    #[serde(default)]
    profiles: Vec<String>,
    #[serde(default)]
    min_build: Option<u32>,
    #[serde(default)]
    max_build: Option<u32>,
    kind: String,
    #[serde(default)]
    hive: Option<String>,
    #[serde(default)]
    subkey: Option<String>,
    #[serde(default)]
    value_name: Option<String>,
    #[serde(default)]
    protected_value: Option<u32>,
    #[serde(default)]
    default_value: Option<u32>,
    #[serde(default)]
    service_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrivacyChangePreview {
    pub kind: String,
    pub target: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub protected_value: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_value: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrivacyItem {
    pub id: String,
    pub group: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group_en: Option<String>,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title_en: Option<String>,
    pub description: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description_en: Option<String>,
    pub recommended: bool,
    pub enabled: bool,
    pub target_type: String,
    pub risk: String,
    pub profiles: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub min_build: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_build: Option<u32>,
    pub supported: bool,
    pub has_backup: bool,
    pub reverted: bool,
    pub preview: PrivacyChangePreview,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrivacySummary {
    pub total: usize,
    pub active: usize,
    pub windows_build: u32,
    pub backup_count: usize,
    pub drifted_count: usize,
    pub items: Vec<PrivacyItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrivacyFailure {
    pub id: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title_en: Option<String>,
    pub error: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrivacyApplyResult {
    pub summary: PrivacySummary,
    pub applied_ids: Vec<String>,
    pub skipped_ids: Vec<String>,
    pub failed: Vec<PrivacyFailure>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrivacyDriftItem {
    pub id: String,
    pub group: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group_en: Option<String>,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title_en: Option<String>,
    pub risk: String,
    pub applied_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImpactSnapshot {
    pub label: String,
    pub timestamp: u64,
    pub ram_used_mb: u64,
    pub ram_total_mb: u64,
    pub process_count: usize,
    pub startup_enabled_count: usize,
    pub disk_free_bytes: u64,
    pub privacy_active: usize,
    pub privacy_total: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImpactReport {
    pub baseline: Option<ImpactSnapshot>,
    pub current: ImpactSnapshot,
    pub ram_delta_mb: i64,
    pub process_delta: i64,
    pub startup_delta: i64,
    pub disk_free_delta_bytes: i64,
    pub privacy_active_delta: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct PrivacyBackup {
    #[serde(default)]
    entries: HashMap<String, BackupEntry>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct BackupEntry {
    #[serde(default)]
    registry: Option<RegistryBackup>,
    #[serde(default)]
    service: Option<ServiceBackup>,
    #[serde(default)]
    applied_at: Option<u64>,
    #[serde(default)]
    expected_enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct RegistryBackup {
    existed: bool,
    #[serde(default)]
    value: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ServiceBackup {
    start_type: String,
    #[serde(default)]
    was_running: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ExportedPrivacyProfile {
    #[serde(default = "default_profile_version")]
    version: u32,
    #[serde(default)]
    name: String,
    #[serde(default)]
    created_at: u64,
    #[serde(default)]
    windows_build: u32,
    active_ids: Vec<String>,
}

fn default_profile_version() -> u32 {
    1
}

#[derive(Clone, Copy)]
enum HiveKind {
    Hkcu,
    Hklm,
}

impl HiveKind {
    fn from_str_opt(raw: Option<&str>) -> Option<Self> {
        match raw.map(|s| s.to_ascii_lowercase()).as_deref() {
            Some("hkcu") => Some(Self::Hkcu),
            Some("hklm") => Some(Self::Hklm),
            _ => None,
        }
    }

    fn label(self) -> &'static str {
        match self {
            Self::Hkcu => "HKCU",
            Self::Hklm => "HKLM",
        }
    }

    fn root_key(self) -> RegKey {
        match self {
            Self::Hkcu => RegKey::predef(HKEY_CURRENT_USER),
            Self::Hklm => RegKey::predef(HKEY_LOCAL_MACHINE),
        }
    }
}

fn catalog_entries() -> Result<&'static [CatalogEntry], String> {
    CATALOG
        .as_ref()
        .map(|v| v.as_slice())
        .map_err(|e| e.clone())
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn backup_path() -> PathBuf {
    config_dir().join("privacy_backup.json")
}

fn baseline_path() -> PathBuf {
    config_dir().join("privacy_baseline.json")
}

fn load_backup() -> PrivacyBackup {
    let path = backup_path();
    let Ok(raw) = fs::read_to_string(path) else {
        return PrivacyBackup::default();
    };
    serde_json::from_str::<PrivacyBackup>(&raw).unwrap_or_default()
}

fn save_backup(backup: &PrivacyBackup) -> Result<(), String> {
    let dir = config_dir();
    fs::create_dir_all(&dir)
        .map_err(|e| format!("No se pudo crear la carpeta de configuración: {}", e))?;
    let json = serde_json::to_string_pretty(backup)
        .map_err(|e| format!("No se pudo serializar el respaldo de privacidad: {}", e))?;
    fs::write(backup_path(), json)
        .map_err(|e| format!("No se pudo guardar el respaldo de privacidad: {}", e))
}

fn load_baseline() -> Option<ImpactSnapshot> {
    let raw = fs::read_to_string(baseline_path()).ok()?;
    serde_json::from_str::<ImpactSnapshot>(&raw).ok()
}

fn save_baseline(snapshot: &ImpactSnapshot) -> Result<(), String> {
    let dir = config_dir();
    fs::create_dir_all(&dir)
        .map_err(|e| format!("No se pudo crear la carpeta de configuración: {}", e))?;
    let json = serde_json::to_string_pretty(snapshot)
        .map_err(|e| format!("No se pudo serializar la instantánea de impacto: {}", e))?;
    fs::write(baseline_path(), json)
        .map_err(|e| format!("No se pudo guardar la instantánea de impacto: {}", e))
}

fn detect_windows_build() -> u32 {
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let Ok(key) = hklm.open_subkey_with_flags(
        r"SOFTWARE\Microsoft\Windows NT\CurrentVersion",
        KEY_READ,
    ) else {
        return 0;
    };

    if let Ok(raw) = key.get_value::<String, _>("CurrentBuildNumber") {
        if let Ok(parsed) = raw.trim().parse::<u32>() {
            return parsed;
        }
    }
    if let Ok(raw) = key.get_value::<String, _>("CurrentBuild") {
        if let Ok(parsed) = raw.trim().parse::<u32>() {
            return parsed;
        }
    }
    0
}

fn build_supported(build: u32, min_build: Option<u32>, max_build: Option<u32>) -> bool {
    let min_ok = min_build.is_none_or(|min| build == 0 || build >= min);
    let max_ok = max_build.is_none_or(|max| build == 0 || build <= max);
    min_ok && max_ok
}

fn read_registry_state(hive: HiveKind, subkey: &str, value_name: &str) -> RegistryBackup {
    let root = hive.root_key();
    match root.open_subkey_with_flags(subkey, KEY_READ) {
        Ok(key) => match key.get_value::<u32, _>(value_name) {
            Ok(val) => RegistryBackup {
                existed: true,
                value: Some(val),
            },
            Err(_) => RegistryBackup {
                existed: false,
                value: None,
            },
        },
        Err(_) => RegistryBackup {
            existed: false,
            value: None,
        },
    }
}

fn write_registry_value(
    hive: HiveKind,
    subkey: &str,
    value_name: &str,
    value: u32,
) -> Result<(), String> {
    let root = hive.root_key();
    let (key, _) = root.create_subkey_with_flags(subkey, KEY_WRITE).map_err(|e| {
        if e.kind() == std::io::ErrorKind::PermissionDenied || e.raw_os_error() == Some(5) {
            format!(
                "Permiso denegado al acceder a {}: ejecuta Pulcro como Administrador (botón de escudo en la barra lateral) para aplicar este ajuste. ({})",
                value_name, e
            )
        } else {
            format!(
                "No se pudo abrir/crear la clave de registro (¿ejecutando como administrador?): {}",
                e
            )
        }
    })?;
    key.set_value(value_name, &value).map_err(|e| {
        if e.kind() == std::io::ErrorKind::PermissionDenied || e.raw_os_error() == Some(5) {
            format!(
                "Permiso denegado al escribir {}: Windows bloquea este cambio sin privilegios de Administrador (ejecuta Pulcro como Administrador). ({})",
                value_name, e
            )
        } else {
            format!("No se pudo escribir {}: {}", value_name, e)
        }
    })?;
    Ok(())
}

fn delete_registry_value(hive: HiveKind, subkey: &str, value_name: &str) -> Result<(), String> {
    let root = hive.root_key();
    let key = match root.open_subkey_with_flags(subkey, KEY_SET_VALUE) {
        Ok(key) => key,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e)
            if e.kind() == std::io::ErrorKind::PermissionDenied || e.raw_os_error() == Some(5) =>
        {
            return Err(format!(
                "Permiso denegado al restaurar {}: ejecuta Pulcro como Administrador (botón de escudo en la barra lateral). ({})",
                value_name, e
            ));
        }
        Err(e) => {
            return Err(format!(
                "No se pudo abrir la clave para restaurar {}: {}",
                value_name, e
            ));
        }
    };
    match key.delete_value(value_name) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!(
            "No se pudo eliminar {} (¿ejecutando como administrador?): {}",
            value_name, e
        )),
    }
}

fn parse_service_start_type(sc_qc_output: &str) -> String {
    let upper = sc_qc_output.to_uppercase();
    if upper.contains("DISABLED") || upper.contains("DESHABILITADO") {
        return "disabled".to_string();
    }
    if upper.contains("AUTO_START") || upper.contains("INICIO_AUTOMATICO") {
        if upper.contains("DELAYED") || upper.contains("RETRASADO") {
            return "delayed-auto".to_string();
        }
        return "auto".to_string();
    }
    if upper.contains("DEMAND_START") || upper.contains("MANUAL") {
        return "demand".to_string();
    }
    "unknown".to_string()
}

fn query_service_backup(service_name: &str) -> ServiceBackup {
    let qc_out = Command::new("sc.exe")
        .args(["qc", service_name])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    let start_type = match qc_out {
        Ok(out) => parse_service_start_type(&String::from_utf8_lossy(&out.stdout)),
        Err(_) => "unknown".to_string(),
    };

    let query_out = Command::new("sc.exe")
        .args(["query", service_name])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    let was_running = match query_out {
        Ok(out) => {
            let text = String::from_utf8_lossy(&out.stdout).to_uppercase();
            text.contains("RUNNING") || text.contains("EN_EJECUCION")
        }
        Err(_) => false,
    };

    ServiceBackup {
        start_type,
        was_running,
    }
}

fn is_service_disabled(service_name: &str) -> bool {
    let output = Command::new("sc.exe")
        .args(["qc", service_name])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    match output {
        Ok(out) => parse_service_start_type(&String::from_utf8_lossy(&out.stdout)) == "disabled",
        Err(_) => false,
    }
}

fn set_service_start_type(
    service_name: &str,
    start_type: &str,
    start_after: bool,
) -> Result<(), String> {
    let normalized = match start_type {
        "auto" => "auto",
        "delayed-auto" => "delayed-auto",
        "disabled" => "disabled",
        _ => "demand",
    };

    if normalized == "disabled" {
        let _ = Command::new("sc.exe")
            .args(["stop", service_name])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
    }

    let out = Command::new("sc.exe")
        .args(["config", service_name, "start=", normalized])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Error ejecutando sc.exe: {}", e))?;

    if !out.status.success() {
        let msg = String::from_utf8_lossy(&out.stdout);
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(format!(
            "No se pudo configurar el servicio {} en '{}' (requiere administrador). {} {}",
            service_name,
            normalized,
            msg.trim(),
            err.trim()
        ));
    }

    if start_after && normalized != "disabled" {
        let _ = Command::new("sc.exe")
            .args(["start", service_name])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
    }

    Ok(())
}

fn build_preview(entry: &CatalogEntry) -> PrivacyChangePreview {
    if entry.kind == "service" {
        let svc = entry.service_name.as_deref().unwrap_or_default();
        return PrivacyChangePreview {
            kind: "service".to_string(),
            target: format!("Servicio: {}", svc),
            value_name: None,
            protected_value: Some("disabled".to_string()),
            default_value: Some("estado original".to_string()),
        };
    }

    let hive_label = HiveKind::from_str_opt(entry.hive.as_deref())
        .map(HiveKind::label)
        .unwrap_or("HKCU");
    let subkey = entry.subkey.as_deref().unwrap_or_default();
    PrivacyChangePreview {
        kind: "registry".to_string(),
        target: format!(r"{}\{}", hive_label, subkey),
        value_name: entry.value_name.clone(),
        protected_value: entry.protected_value.map(|v| v.to_string()),
        default_value: entry.default_value.map(|v| v.to_string()),
    }
}

fn eval_entry_enabled(entry: &CatalogEntry) -> bool {
    if entry.kind == "service" {
        return entry
            .service_name
            .as_deref()
            .map(is_service_disabled)
            .unwrap_or(false);
    }

    let (Some(hive), Some(subkey), Some(value_name), Some(protected_value)) = (
        HiveKind::from_str_opt(entry.hive.as_deref()),
        entry.subkey.as_deref(),
        entry.value_name.as_deref(),
        entry.protected_value,
    ) else {
        return false;
    };

    let state = read_registry_state(hive, subkey, value_name);
    state.existed && state.value == Some(protected_value)
}

fn eval_entry(entry: &CatalogEntry, build: u32, backup: &PrivacyBackup) -> PrivacyItem {
    let supported = build_supported(build, entry.min_build, entry.max_build);
    let enabled = if supported {
        eval_entry_enabled(entry)
    } else {
        false
    };
    let bk_entry = backup.entries.get(&entry.id);
    let has_backup = bk_entry.is_some();
    let reverted = supported
        && bk_entry.is_some_and(|b| b.expected_enabled && !enabled);

    PrivacyItem {
        id: entry.id.clone(),
        group: entry.group.clone(),
        group_en: entry.group_en.clone(),
        title: entry.title.clone(),
        title_en: entry.title_en.clone(),
        description: entry.description.clone(),
        description_en: entry.description_en.clone(),
        recommended: entry.recommended,
        enabled,
        target_type: if entry.kind == "service" {
            "service".to_string()
        } else {
            "registry".to_string()
        },
        risk: entry.risk.clone(),
        profiles: entry.profiles.clone(),
        min_build: entry.min_build,
        max_build: entry.max_build,
        supported,
        has_backup,
        reverted,
        preview: build_preview(entry),
    }
}

fn apply_entry_enable(entry: &CatalogEntry, backup: &mut PrivacyBackup) -> Result<(), String> {
    if entry.kind == "service" {
        let svc = entry
            .service_name
            .as_deref()
            .ok_or_else(|| format!("Servicio no definido para {}", entry.id))?;
        let existing_bk = backup.entries.get(&entry.id).and_then(|b| b.service.clone());
        let original = existing_bk.unwrap_or_else(|| query_service_backup(svc));

        set_service_start_type(svc, "disabled", false)?;
        backup.entries.insert(
            entry.id.clone(),
            BackupEntry {
                registry: None,
                service: Some(original),
                applied_at: Some(now_unix_secs()),
                expected_enabled: true,
            },
        );
        return Ok(());
    }

    let hive = HiveKind::from_str_opt(entry.hive.as_deref())
        .ok_or_else(|| format!("Colmena de registro inválida para {}", entry.id))?;
    let subkey = entry
        .subkey
        .as_deref()
        .ok_or_else(|| format!("Subclave no definida para {}", entry.id))?;
    let value_name = entry
        .value_name
        .as_deref()
        .ok_or_else(|| format!("Nombre de valor no definido para {}", entry.id))?;
    let protected_value = entry
        .protected_value
        .ok_or_else(|| format!("Valor protegido no definido para {}", entry.id))?;

    let existing_bk = backup.entries.get(&entry.id).and_then(|b| b.registry.clone());
    let original = existing_bk.unwrap_or_else(|| read_registry_state(hive, subkey, value_name));

    write_registry_value(hive, subkey, value_name, protected_value)?;
    backup.entries.insert(
        entry.id.clone(),
        BackupEntry {
            registry: Some(original),
            service: None,
            applied_at: Some(now_unix_secs()),
            expected_enabled: true,
        },
    );
    Ok(())
}

fn restore_entry_from_backup(
    entry: &CatalogEntry,
    bk_entry: Option<&BackupEntry>,
) -> Result<(), String> {
    if entry.kind == "service" {
        let svc = entry
            .service_name
            .as_deref()
            .ok_or_else(|| format!("Servicio no definido para {}", entry.id))?;
        if let Some(svc_bk) = bk_entry.and_then(|b| b.service.as_ref()) {
            let start = if svc_bk.start_type == "unknown" {
                "demand"
            } else {
                svc_bk.start_type.as_str()
            };
            let start_after = svc_bk.was_running && start != "disabled";
            return set_service_start_type(svc, start, start_after);
        }
        return set_service_start_type(svc, "demand", false);
    }

    let hive = HiveKind::from_str_opt(entry.hive.as_deref())
        .ok_or_else(|| format!("Colmena de registro inválida para {}", entry.id))?;
    let subkey = entry
        .subkey
        .as_deref()
        .ok_or_else(|| format!("Subclave no definida para {}", entry.id))?;
    let value_name = entry
        .value_name
        .as_deref()
        .ok_or_else(|| format!("Nombre de valor no definido para {}", entry.id))?;
    let default_value = entry.default_value.unwrap_or(0);

    if let Some(reg_bk) = bk_entry.and_then(|b| b.registry.as_ref()) {
        if !reg_bk.existed {
            return delete_registry_value(hive, subkey, value_name);
        }
        return write_registry_value(
            hive,
            subkey,
            value_name,
            reg_bk.value.unwrap_or(default_value),
        );
    }

    write_registry_value(hive, subkey, value_name, default_value)
}

fn get_privacy_status_sync() -> Result<PrivacySummary, String> {
    let entries = catalog_entries()?;
    let build = detect_windows_build();
    let backup = load_backup();
    let items: Vec<PrivacyItem> = entries
        .iter()
        .map(|entry| eval_entry(entry, build, &backup))
        .collect();
    let total = items.len();
    let active = items.iter().filter(|i| i.enabled).count();
    let drifted_count = items.iter().filter(|i| i.reverted).count();
    let backup_count = backup.entries.len();

    Ok(PrivacySummary {
        total,
        active,
        windows_build: build,
        backup_count,
        drifted_count,
        items,
    })
}

fn apply_entries_batch(
    targets: &[&CatalogEntry],
    initial_skipped: Vec<String>,
) -> Result<PrivacyApplyResult, String> {
    let build = detect_windows_build();
    let mut backup = load_backup();
    let mut applied_ids = Vec::new();
    let mut skipped_ids = initial_skipped;
    let mut failed = Vec::new();

    for entry in targets {
        if !build_supported(build, entry.min_build, entry.max_build) {
            skipped_ids.push(entry.id.clone());
            continue;
        }
        match apply_entry_enable(entry, &mut backup) {
            Ok(()) => applied_ids.push(entry.id.clone()),
            Err(error) => failed.push(PrivacyFailure {
                id: entry.id.clone(),
                title: entry.title.clone(),
                title_en: entry.title_en.clone(),
                error,
            }),
        }
    }

    if !applied_ids.is_empty() {
        if let Err(e) = save_backup(&backup) {
            failed.push(PrivacyFailure {
                id: "backup".to_string(),
                title: "Respaldo de privacidad".to_string(),
                title_en: Some("Privacy backup".to_string()),
                error: e,
            });
        }
    }

    let summary = get_privacy_status_sync()?;
    Ok(PrivacyApplyResult {
        summary,
        applied_ids,
        skipped_ids,
        failed,
    })
}

#[tauri::command]
pub async fn get_privacy_status() -> Result<PrivacySummary, String> {
    tauri::async_runtime::spawn_blocking(get_privacy_status_sync)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn toggle_privacy_item(id: String, enable: bool) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let entries = catalog_entries()?;
        let entry = entries
            .iter()
            .find(|e| e.id == id)
            .ok_or_else(|| format!("Protección de privacidad desconocida: {}", id))?;

        let mut backup = load_backup();
        if enable {
            apply_entry_enable(entry, &mut backup)?;
            save_backup(&backup).map_err(|e| {
                format!(
                    "El ajuste se aplicó, pero no se pudo guardar su respaldo reversible: {}",
                    e
                )
            })?;
        } else {
            let existing = backup.entries.get(&entry.id).cloned();
            restore_entry_from_backup(entry, existing.as_ref())?;
            if existing.is_some() {
                backup.entries.remove(&entry.id);
                save_backup(&backup).map_err(|e| {
                    format!(
                        "El ajuste se restauró, pero no se pudo actualizar el archivo de respaldo: {}",
                        e
                    )
                })?;
            }
        }

        Ok(eval_entry_enabled(entry))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn apply_recommended_privacy() -> Result<PrivacyApplyResult, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let entries = catalog_entries()?;
        let targets: Vec<&CatalogEntry> = entries.iter().filter(|e| e.recommended).collect();
        apply_entries_batch(&targets, Vec::new())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn apply_privacy_profile(profile: String) -> Result<PrivacyApplyResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let normalized = profile.trim().to_ascii_lowercase();
        let entries = catalog_entries()?;
        let targets: Vec<&CatalogEntry> = match normalized.as_str() {
            "recomendadas" => entries.iter().filter(|e| e.recommended).collect(),
            "basico" | "juegos" | "trabajo" => entries
                .iter()
                .filter(|e| e.profiles.iter().any(|p| p.eq_ignore_ascii_case(&normalized)))
                .collect(),
            _ => {
                return Err(format!(
                    "Perfil de privacidad desconocido: '{}'. Usa basico, juegos, trabajo o recomendadas.",
                    profile
                ))
            }
        };
        apply_entries_batch(&targets, Vec::new())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn restore_privacy_backup() -> Result<PrivacySummary, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let entries = catalog_entries()?;
        let entry_map: HashMap<&str, &CatalogEntry> =
            entries.iter().map(|e| (e.id.as_str(), e)).collect();

        let mut backup = load_backup();
        let keys: Vec<String> = backup.entries.keys().cloned().collect();
        let mut errors = Vec::new();

        for id in keys {
            let Some(bk_entry) = backup.entries.get(&id).cloned() else {
                continue;
            };
            let Some(entry) = entry_map.get(id.as_str()).copied() else {
                // Entrada ya no existe en el catálogo; limpiarla del respaldo
                backup.entries.remove(&id);
                continue;
            };
            match restore_entry_from_backup(entry, Some(&bk_entry)) {
                Ok(()) => {
                    backup.entries.remove(&id);
                }
                Err(e) => {
                    errors.push(format!("{}: {}", entry.title, e));
                }
            }
        }

        save_backup(&backup)?;

        let summary = get_privacy_status_sync()?;
        if !errors.is_empty() {
            return Err(format!(
                "Se restauraron los cambios posibles, pero fallaron {} elemento(s): {}",
                errors.len(),
                errors.join(" | ")
            ));
        }
        Ok(summary)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_privacy_drift() -> Result<Vec<PrivacyDriftItem>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let entries = catalog_entries()?;
        let build = detect_windows_build();
        let backup = load_backup();
        let mut drifted = Vec::new();

        for entry in entries {
            if !build_supported(build, entry.min_build, entry.max_build) {
                continue;
            }
            let Some(bk_entry) = backup.entries.get(&entry.id) else {
                continue;
            };
            if !bk_entry.expected_enabled {
                continue;
            }
            if !eval_entry_enabled(entry) {
                drifted.push(PrivacyDriftItem {
                    id: entry.id.clone(),
                    group: entry.group.clone(),
                    group_en: entry.group_en.clone(),
                    title: entry.title.clone(),
                    title_en: entry.title_en.clone(),
                    risk: entry.risk.clone(),
                    applied_at: bk_entry.applied_at.unwrap_or(0),
                });
            }
        }

        Ok(drifted)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn reapply_privacy_drift() -> Result<PrivacyApplyResult, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let entries = catalog_entries()?;
        let build = detect_windows_build();
        let backup = load_backup();
        let mut targets = Vec::new();

        for entry in entries {
            if !build_supported(build, entry.min_build, entry.max_build) {
                continue;
            }
            if let Some(bk_entry) = backup.entries.get(&entry.id) {
                if bk_entry.expected_enabled && !eval_entry_enabled(entry) {
                    targets.push(entry);
                }
            }
        }

        apply_entries_batch(&targets, Vec::new())
    })
    .await
    .map_err(|e| e.to_string())?
}

fn system_drive_free_bytes() -> u64 {
    let sys_drive = std::env::var("SystemDrive")
        .unwrap_or_else(|_| "C:".to_string())
        .to_ascii_uppercase();
    let disks = Disks::new_with_refreshed_list();
    for disk in disks.list() {
        let mount = disk.mount_point().to_string_lossy().to_ascii_uppercase();
        if mount.starts_with(&sys_drive) {
            return disk.available_space();
        }
    }
    disks
        .list()
        .first()
        .map(|d| d.available_space())
        .unwrap_or(0)
}

fn capture_snapshot_sync(label: String) -> Result<ImpactSnapshot, String> {
    let mut sys = System::new();
    sys.refresh_memory();
    sys.refresh_processes(ProcessesToUpdate::All, true);

    let ram_used_mb = sys.used_memory() / (1024 * 1024);
    let ram_total_mb = sys.total_memory() / (1024 * 1024);
    let process_count = sys.processes().len();
    let startup_enabled_count = crate::modules::startup::count_enabled_startup_items();
    let disk_free_bytes = system_drive_free_bytes();
    let summary = get_privacy_status_sync()?;

    Ok(ImpactSnapshot {
        label,
        timestamp: now_unix_secs(),
        ram_used_mb,
        ram_total_mb,
        process_count,
        startup_enabled_count,
        disk_free_bytes,
        privacy_active: summary.active,
        privacy_total: summary.total,
    })
}

fn compute_impact_deltas(
    baseline: Option<&ImpactSnapshot>,
    current: &ImpactSnapshot,
) -> (i64, i64, i64, i64, i64) {
    let Some(base) = baseline else {
        return (0, 0, 0, 0, 0);
    };
    let ram_delta = current.ram_used_mb as i64 - base.ram_used_mb as i64;
    let process_delta = current.process_count as i64 - base.process_count as i64;
    let startup_delta = current.startup_enabled_count as i64 - base.startup_enabled_count as i64;
    let disk_free_delta = current.disk_free_bytes as i64 - base.disk_free_bytes as i64;
    let privacy_active_delta = current.privacy_active as i64 - base.privacy_active as i64;
    (
        ram_delta,
        process_delta,
        startup_delta,
        disk_free_delta,
        privacy_active_delta,
    )
}

#[tauri::command]
pub async fn capture_impact_snapshot(label: Option<String>) -> Result<ImpactSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let final_label = label
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Punto de referencia".to_string());
        let snapshot = capture_snapshot_sync(final_label)?;
        save_baseline(&snapshot)?;
        Ok(snapshot)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_impact_report() -> Result<ImpactReport, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let baseline = load_baseline();
        let current = capture_snapshot_sync("Actual".to_string())?;
        let (
            ram_delta_mb,
            process_delta,
            startup_delta,
            disk_free_delta_bytes,
            privacy_active_delta,
        ) = compute_impact_deltas(baseline.as_ref(), &current);

        Ok(ImpactReport {
            baseline,
            current,
            ram_delta_mb,
            process_delta,
            startup_delta,
            disk_free_delta_bytes,
            privacy_active_delta,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn export_privacy_profile(name: Option<String>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let summary = get_privacy_status_sync()?;
        let active_ids: Vec<String> = summary
            .items
            .into_iter()
            .filter(|i| i.enabled)
            .map(|i| i.id)
            .collect();
        let profile = ExportedPrivacyProfile {
            version: 1,
            name: name
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Perfil Pulcro".to_string()),
            created_at: now_unix_secs(),
            windows_build: summary.windows_build,
            active_ids,
        };
        serde_json::to_string_pretty(&profile)
            .map_err(|e| format!("No se pudo exportar el perfil: {}", e))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn parse_import_profile_json(json: &str) -> Result<Vec<String>, String> {
    let trimmed = json.trim();
    if trimmed.is_empty() {
        return Err("El archivo JSON del perfil está vacío.".to_string());
    }
    let parsed: ExportedPrivacyProfile = serde_json::from_str(trimmed)
        .map_err(|e| format!("Formato de perfil JSON inválido: {}", e))?;

    let mut seen = HashSet::new();
    let mut ids = Vec::new();
    for raw_id in parsed.active_ids {
        let clean = raw_id.trim();
        if !clean.is_empty() && seen.insert(clean.to_string()) {
            ids.push(clean.to_string());
        }
    }
    Ok(ids)
}

#[tauri::command]
pub async fn import_privacy_profile(json: String) -> Result<PrivacyApplyResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let requested_ids = parse_import_profile_json(&json)?;
        let entries = catalog_entries()?;
        let entry_map: HashMap<&str, &CatalogEntry> =
            entries.iter().map(|e| (e.id.as_str(), e)).collect();

        let mut targets = Vec::new();
        let mut skipped_ids = Vec::new();
        for id in requested_ids {
            if let Some(entry) = entry_map.get(id.as_str()).copied() {
                targets.push(entry);
            } else {
                skipped_ids.push(id);
            }
        }

        apply_entries_batch(&targets, skipped_ids)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn query_latest_restore_point_seq() -> Option<u32> {
    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "try { $rp = Get-ComputerRestorePoint -ErrorAction Stop | Sort-Object SequenceNumber -Descending | Select-Object -First 1; if ($rp) { $rp.SequenceNumber } } catch {}",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;

    if !output.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    stdout.trim().parse::<u32>().ok()
}

pub fn create_restore_point_sync() -> Result<String, String> {
    let before_seq = query_latest_restore_point_seq();

    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Checkpoint-Computer -Description \"Pulcro Backup\" -RestorePointType \"MODIFY_SETTINGS\"",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("No se pudo ejecutar PowerShell: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let detail = if !stderr.is_empty() { stderr } else { stdout };
        return Err(format!(
            "No se pudo crear el punto de restauración (requiere permisos de administrador y Protección del sistema activa). {}",
            detail
        ));
    }

    let after_seq = query_latest_restore_point_seq();
    match (before_seq, after_seq) {
        (Some(before), Some(after)) if after > before => Ok(format!(
            "Punto de restauración \"Pulcro Backup\" creado y verificado (#{}).",
            after
        )),
        (None, Some(after)) => Ok(format!(
            "Punto de restauración \"Pulcro Backup\" creado y verificado (#{}).",
            after
        )),
        (Some(before), Some(after)) if after == before => Err(format!(
            "Windows omitió la creación de un nuevo punto de restauración (el más reciente sigue siendo #{}). Por defecto, Windows solo permite crear uno cada 24 horas (SystemRestorePointCreationFrequency).",
            after
        )),
        _ => Err(
            "Windows ejecutó Checkpoint-Computer sin error, pero no se pudo verificar un nuevo punto de restauración. Puede haberse omitido por el límite de 24 horas o falta de permisos de administrador."
                .to_string(),
        ),
    }
}

#[tauri::command]
pub async fn create_restore_point() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(create_restore_point_sync)
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    const ORIGINAL_23_IDS: &[&str] = &[
        "telemetry_allow",
        "telemetry_max_allowed",
        "feedback_frequency",
        "ceip_enabled",
        "svc_diagtrack",
        "svc_dmwappush",
        "advertising_id",
        "tailored_experiences",
        "suggested_apps_silent",
        "system_pane_suggestions",
        "subscribed_tips",
        "copilot_policy",
        "copilot_taskbar",
        "windows_recall",
        "bing_search_box",
        "bing_search_enabled",
        "cortana_consent",
        "widgets_disable",
        "taskbar_widgets_button",
        "typing_harvest",
        "implicit_ink_collection",
        "implicit_text_collection",
        "activity_history_publish",
    ];

    #[test]
    fn catalog_parses_and_has_unique_ids() {
        let entries = match catalog_entries() {
            Ok(e) => e,
            Err(err) => panic!("El catálogo falló al parsear: {}", err),
        };
        assert!(
            entries.len() >= 35,
            "Se esperaban al menos 35 entradas, hay {}",
            entries.len()
        );
        let mut seen = HashSet::new();
        for entry in entries {
            assert!(
                seen.insert(entry.id.as_str()),
                "ID duplicado en catálogo: {}",
                entry.id
            );
        }
    }

    #[test]
    fn catalog_entries_are_valid() {
        let entries = match catalog_entries() {
            Ok(e) => e,
            Err(err) => panic!("El catálogo falló al parsear: {}", err),
        };
        let valid_risks = ["bajo", "medio", "alto"];
        let valid_profiles = ["basico", "juegos", "trabajo"];

        for entry in entries {
            assert!(
                valid_risks.contains(&entry.risk.as_str()),
                "Riesgo inválido '{}' en {}",
                entry.risk,
                entry.id
            );
            for p in &entry.profiles {
                assert!(
                    valid_profiles.contains(&p.as_str()),
                    "Perfil inválido '{}' en {}",
                    p,
                    entry.id
                );
            }
            assert!(
                entry.kind == "registry" || entry.kind == "service",
                "kind inválido '{}' en {}",
                entry.kind,
                entry.id
            );
            if entry.kind == "registry" {
                assert!(entry.hive.is_some(), "Falta hive en {}", entry.id);
                assert!(entry.subkey.is_some(), "Falta subkey en {}", entry.id);
                assert!(entry.value_name.is_some(), "Falta value_name en {}", entry.id);
                assert!(
                    entry.protected_value.is_some(),
                    "Falta protected_value en {}",
                    entry.id
                );
                assert!(
                    entry.default_value.is_some(),
                    "Falta default_value en {}",
                    entry.id
                );
            } else {
                assert!(
                    entry.service_name.is_some(),
                    "Falta service_name en {}",
                    entry.id
                );
            }
            if let (Some(min), Some(max)) = (entry.min_build, entry.max_build) {
                assert!(
                    min <= max,
                    "min_build ({}) > max_build ({}) en {}",
                    min,
                    max,
                    entry.id
                );
            }
        }
    }

    #[test]
    fn original_23_ids_are_preserved() {
        let entries = match catalog_entries() {
            Ok(e) => e,
            Err(err) => panic!("El catálogo falló al parsear: {}", err),
        };
        let ids: HashSet<&str> = entries.iter().map(|e| e.id.as_str()).collect();
        for orig in ORIGINAL_23_IDS {
            assert!(ids.contains(orig), "Falta el ID original: {}", orig);
        }
    }

    #[test]
    fn build_supported_edge_cases() {
        assert!(build_supported(0, Some(26100), None));
        assert!(build_supported(26100, Some(26100), None));
        assert!(build_supported(26200, Some(26100), None));
        assert!(!build_supported(22621, Some(26100), None));
        assert!(build_supported(22621, Some(22000), Some(26100)));
        assert!(!build_supported(26200, Some(22000), Some(26100)));
        assert!(build_supported(19045, None, None));
    }

    #[test]
    fn backup_serialization_backwards_compatible() {
        let empty: PrivacyBackup = match serde_json::from_str("{}") {
            Ok(v) => v,
            Err(e) => panic!("Error parseando backup vacío: {}", e),
        };
        assert!(empty.entries.is_empty());

        let mut bk = PrivacyBackup::default();
        bk.entries.insert(
            "telemetry_allow".to_string(),
            BackupEntry {
                registry: Some(RegistryBackup {
                    existed: false,
                    value: None,
                }),
                service: None,
                applied_at: Some(1_700_000_000),
                expected_enabled: true,
            },
        );
        let serialized = match serde_json::to_string(&bk) {
            Ok(s) => s,
            Err(e) => panic!("Error serializando backup: {}", e),
        };
        let parsed: PrivacyBackup = match serde_json::from_str(&serialized) {
            Ok(p) => p,
            Err(e) => panic!("Error deserializando backup: {}", e),
        };
        let item = match parsed.entries.get("telemetry_allow") {
            Some(i) => i,
            None => panic!("Falta entrada telemetry_allow"),
        };
        assert!(item.expected_enabled);
        assert_eq!(item.applied_at, Some(1_700_000_000));
    }

    #[test]
    fn impact_deltas_signed_arithmetic() {
        let base = ImpactSnapshot {
            label: "Antes".to_string(),
            timestamp: 100,
            ram_used_mb: 8000,
            ram_total_mb: 16000,
            process_count: 150,
            startup_enabled_count: 12,
            disk_free_bytes: 50_000_000_000,
            privacy_active: 5,
            privacy_total: 46,
        };
        let current = ImpactSnapshot {
            label: "Después".to_string(),
            timestamp: 200,
            ram_used_mb: 7200,
            ram_total_mb: 16000,
            process_count: 140,
            startup_enabled_count: 8,
            disk_free_bytes: 55_000_000_000,
            privacy_active: 30,
            privacy_total: 46,
        };
        let (ram_d, proc_d, start_d, disk_d, priv_d) =
            compute_impact_deltas(Some(&base), &current);
        assert_eq!(ram_d, -800);
        assert_eq!(proc_d, -10);
        assert_eq!(start_d, -4);
        assert_eq!(disk_d, 5_000_000_000);
        assert_eq!(priv_d, 25);

        assert_eq!(compute_impact_deltas(None, &current), (0, 0, 0, 0, 0));
    }

    #[test]
    fn parse_service_start_type_en_and_es() {
        assert_eq!(
            parse_service_start_type("START_TYPE : 2 AUTO_START"),
            "auto"
        );
        assert_eq!(
            parse_service_start_type("START_TYPE : 2 AUTO_START (DELAYED)"),
            "delayed-auto"
        );
        assert_eq!(
            parse_service_start_type("START_TYPE : 3 DEMAND_START"),
            "demand"
        );
        assert_eq!(
            parse_service_start_type("TIPO_INICIO : 3 MANUAL"),
            "demand"
        );
        assert_eq!(
            parse_service_start_type("START_TYPE : 4 DISABLED"),
            "disabled"
        );
        assert_eq!(
            parse_service_start_type("TIPO_INICIO : 4 DESHABILITADO"),
            "disabled"
        );
        assert_eq!(parse_service_start_type("UNKNOWN OUTPUT"), "unknown");
    }

    #[test]
    fn parse_import_profile_json_validation() {
        assert!(parse_import_profile_json("").is_err());
        assert!(parse_import_profile_json("{not json").is_err());
        assert!(parse_import_profile_json("{\"name\":\"bad\"}").is_err());

        let valid = r#"{"version":1,"name":"Mi Perfil","active_ids":["telemetry_allow","  telemetry_allow ","svc_diagtrack",""]}"#;
        let ids = match parse_import_profile_json(valid) {
            Ok(v) => v,
            Err(e) => panic!("JSON válido rechazado: {}", e),
        };
        assert_eq!(ids, vec!["telemetry_allow", "svc_diagtrack"]);
    }
}
