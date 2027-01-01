use crate::modules::jobs::JobTask;
use crate::state::AppState;
use once_cell::sync::Lazy;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::env;
use std::fs;
use std::os::windows::process::CommandExt;
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use tauri::{AppHandle, State};
use walkdir::WalkDir;
use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ};
use winreg::RegKey;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

static APP_SIZE_CACHE: Lazy<Mutex<HashMap<String, u64>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));

fn normalize_path_key(path: &Path) -> String {
    path.to_string_lossy()
        .trim_end_matches(['\\', '/'])
        .to_ascii_lowercase()
}

fn is_safe_app_folder(path: &Path) -> bool {
    let raw = path.as_os_str().to_string_lossy();
    let trimmed = raw.trim().trim_end_matches(['\\', '/']);
    if trimmed.is_empty() {
        return false;
    }

    if let Ok(home) = env::var("USERPROFILE").or_else(|_| env::var("HOME")) {
        let home_norm = home.trim().trim_end_matches(['\\', '/']).to_ascii_lowercase();
        if !home_norm.is_empty() && trimmed.to_ascii_lowercase() == home_norm {
            return false;
        }
    }

    let normals: Vec<String> = path
        .components()
        .filter_map(|c| match c {
            Component::Normal(os) => Some(os.to_string_lossy().to_ascii_lowercase()),
            _ => None,
        })
        .collect();

    // Rechazar raíces de unidad y rutas con menos de 2 componentes normales
    if normals.len() < 2 {
        return false;
    }

    let first = normals[0].as_str();
    if matches!(first, "windows" | "system32" | "syswow64") {
        return false;
    }

    // Rechazar exacto C:\Users\<Usuario>
    if first == "users" && normals.len() == 2 {
        return false;
    }

    true
}

fn folder_size_capped(dir: &Path, max_files: usize, max_depth: usize) -> u64 {
    let mut total = 0u64;
    let mut files = 0usize;
    for entry in WalkDir::new(dir)
        .follow_links(false)
        .max_depth(max_depth)
        .into_iter()
        .flatten()
    {
        if entry.file_type().is_file() {
            if let Ok(meta) = entry.metadata() {
                total = total.saturating_add(meta.len());
            }
            files += 1;
            if files >= max_files {
                break;
            }
        }
    }
    total
}

fn cached_folder_size_kb(dir: &Path, max_files: usize, max_depth: usize) -> u64 {
    let key = normalize_path_key(dir);
    if let Ok(cache) = APP_SIZE_CACHE.lock() {
        if let Some(&kb) = cache.get(&key) {
            return kb;
        }
    }

    let kb = folder_size_capped(dir, max_files, max_depth) / 1024;
    if let Ok(mut cache) = APP_SIZE_CACHE.lock() {
        cache.insert(key, kb);
    }
    kb
}

fn extract_exe_parent_dir(icon_spec: &str) -> Option<PathBuf> {
    let trimmed = icon_spec.trim();
    if trimmed.is_empty() {
        return None;
    }
    let raw_path = if let Some((left, right)) = trimmed.rsplit_once(',') {
        if right.trim().parse::<i32>().is_ok() {
            left.trim()
        } else {
            trimmed
        }
    } else {
        trimmed
    };
    let clean = crate::modules::hooks::expand_env_vars(raw_path.trim_matches('"').trim());
    if !clean.to_ascii_lowercase().ends_with(".exe") {
        return None;
    }
    let parent = Path::new(&clean).parent()?;
    Some(parent.to_path_buf())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstalledApp {
    pub id: String,
    pub name: String,
    pub publisher: String,
    pub version: String,
    pub app_type: String, // "win32" | "uwp"
    pub install_location: String,
    pub uninstall_string: String,
    pub size_kb: u64,
    pub is_bloatware_suggested: bool,
    pub icon_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LeftoverItem {
    pub path: String,
    pub app_hint: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeleteLeftoversResult {
    pub freed_bytes: u64,
    pub deleted_paths: Vec<String>,
    pub failed_paths: Vec<String>,
}

const BLOATWARE_PATTERNS: &[&str] = &[
    "microsoft.549981c3f5f10", // Cortana
    "microsoft.bingnews",
    "microsoft.bingweather",
    "microsoft.bingfinance",
    "microsoft.bingsports",
    "microsoft.gethelp",
    "microsoft.getstarted",
    "microsoft.microsoft3dviewer",
    "microsoft.microsoftofficehub",
    "microsoft.microsoftsolitairecollection",
    "microsoft.mixedreality.portal",
    "microsoft.people",
    "microsoft.powerautomatedesktop",
    "microsoft.skypeapp",
    "microsoft.todos",
    "microsoft.windowsfeedbackhub",
    "microsoft.windowsmaps",
    "microsoft.xboxapp",
    "microsoft.xboxgameoverlay",
    "microsoft.xboxgamingoverlay",
    "microsoft.xboxspeechtotextoverlay",
    "microsoft.xbox.tcui",
    "microsoft.yourphone",
    "microsoft.zunemusic",
    "microsoft.zunevideo",
    "clipchamp.clipchamp",
    "king.com.",
    "candycrush",
    "tiktok",
    "disney",
    "facebook",
    "instagram",
    "spotifyab.spotifymusic",
    "primevideo",
    "netflix",
    "dolby",
    "quickassist",
];

fn is_bloatware(package_name: &str, display_name: &str) -> bool {
    let p_low = package_name.to_lowercase();
    let d_low = display_name.to_lowercase();
    BLOATWARE_PATTERNS
        .iter()
        .any(|pat| p_low.contains(pat) || d_low.contains(pat))
}

fn read_reg_string(key: &RegKey, name: &str) -> String {
    key.get_value::<String, _>(name)
        .unwrap_or_default()
        .trim()
        .to_string()
}

fn read_reg_u32(key: &RegKey, name: &str) -> u32 {
    key.get_value::<u32, _>(name).unwrap_or(0)
}

fn collect_win32_from_hive(
    hive: winreg::HKEY,
    hive_tag: &str,
    subkey_path: &str,
    out: &mut Vec<(InstalledApp, String)>,
) {
    let root = RegKey::predef(hive);
    let Ok(uninstall) = root.open_subkey_with_flags(subkey_path, KEY_READ) else {
        return;
    };

    for sub_name in uninstall.enum_keys().flatten() {
        let Ok(app_key) = uninstall.open_subkey_with_flags(&sub_name, KEY_READ) else {
            continue;
        };

        let sys_comp = read_reg_u32(&app_key, "SystemComponent");
        if sys_comp == 1 {
            continue;
        }

        let name = read_reg_string(&app_key, "DisplayName");
        if name.is_empty() {
            continue;
        }

        let release_type = read_reg_string(&app_key, "ReleaseType");
        if release_type.eq_ignore_ascii_case("Security Update")
            || release_type.eq_ignore_ascii_case("Update")
            || release_type.eq_ignore_ascii_case("Hotfix")
        {
            continue;
        }

        let uninstall_string = {
            let s = read_reg_string(&app_key, "UninstallString");
            if s.is_empty() {
                read_reg_string(&app_key, "QuietUninstallString")
            } else {
                s
            }
        };

        if uninstall_string.is_empty() {
            continue;
        }

        let publisher = read_reg_string(&app_key, "Publisher");
        let version = read_reg_string(&app_key, "DisplayVersion");
        let install_location = read_reg_string(&app_key, "InstallLocation");
        let display_icon = read_reg_string(&app_key, "DisplayIcon");
        let size_kb = read_reg_u32(&app_key, "EstimatedSize") as u64;

        let icon_spec = if !display_icon.is_empty() {
            display_icon
        } else {
            let trimmed = uninstall_string.trim();
            let exe = if let Some(rest) = trimmed.strip_prefix('"') {
                rest.split('"').next().unwrap_or("").to_string()
            } else {
                trimmed.split_whitespace().next().unwrap_or("").to_string()
            };
            let low = exe.to_lowercase();
            if low.ends_with("msiexec.exe") || low == "msiexec" || low.ends_with("cmd.exe") {
                String::new()
            } else {
                exe
            }
        };

        out.push((
            InstalledApp {
                id: format!("win32:{}:{}", hive_tag, sub_name),
                name,
                publisher,
                version,
                app_type: "win32".to_string(),
                install_location,
                uninstall_string,
                size_kb,
                is_bloatware_suggested: false,
                icon_data_url: None,
            },
            icon_spec,
        ));
    }
}

#[derive(Deserialize)]
struct AppxRaw {
    #[serde(rename = "Name")]
    name: Option<String>,
    #[serde(rename = "PackageFullName")]
    package_full_name: Option<String>,
    #[serde(rename = "DisplayName")]
    display_name: Option<String>,
    #[serde(rename = "Publisher")]
    publisher: Option<String>,
    #[serde(rename = "Version")]
    version: Option<String>,
    #[serde(rename = "InstallLocation")]
    install_location: Option<String>,
    #[serde(rename = "LogoPath")]
    logo_path: Option<String>,
}

fn clean_publisher(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some(rest) = trimmed.strip_prefix("CN=") {
        return rest
            .split(',')
            .next()
            .unwrap_or(rest)
            .trim()
            .trim_matches('"')
            .to_string();
    }
    trimmed.to_string()
}

fn resolve_uwp_logo(install_location: &str, rel_logo: &str) -> Option<String> {
    if install_location.is_empty() || rel_logo.is_empty() {
        return None;
    }
    let clean_rel = rel_logo.trim().replace('/', "\\");
    let direct = Path::new(install_location).join(&clean_rel);
    if let Some(url) = crate::modules::hooks::png_file_to_data_url(&direct) {
        return Some(url);
    }
    // Buscar variantes .scale-100.png / .scale-125.png / .scale-150.png / .scale-200.png
    let stem = direct.file_stem()?.to_str()?;
    let parent = direct.parent()?;
    for suffix in [
        ".scale-100.png",
        ".scale-125.png",
        ".scale-150.png",
        ".scale-200.png",
        ".targetsize-48.png",
        ".targetsize-32.png",
    ] {
        let candidate = parent.join(format!("{stem}{suffix}"));
        if let Some(url) = crate::modules::hooks::png_file_to_data_url(&candidate) {
            return Some(url);
        }
    }
    None
}

fn collect_uwp_apps() -> Vec<InstalledApp> {
    let script = r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$startMap = @{}
try {
    foreach ($sa in (Get-StartApps)) {
        if ($sa.AppID -match '^([^!]+)!') {
            $fam = $matches[1]
            if (-not $startMap.ContainsKey($fam)) { $startMap[$fam] = $sa.Name }
        }
    }
} catch {}
Get-AppxPackage | Where-Object { -not $_.IsFramework -and $_.SignatureKind -ne 'System' } | ForEach-Object {
    $disp = $startMap[$_.PackageFamilyName]
    $logo = ''
    try {
        $manifest = Join-Path $_.InstallLocation 'AppxManifest.xml'
        if (Test-Path $manifest) {
            [xml]$xml = Get-Content -Path $manifest -Raw -ErrorAction SilentlyContinue
            $logo = [string]$xml.Package.Properties.Logo
            if (-not $disp) {
                $dn = [string]$xml.Package.Properties.DisplayName
                if ($dn -and -not $dn.StartsWith('ms-resource:')) { $disp = $dn }
            }
        }
    } catch {}
    [PSCustomObject]@{
        Name = $_.Name
        PackageFullName = $_.PackageFullName
        DisplayName = $disp
        Publisher = $_.Publisher
        Version = $_.Version
        InstallLocation = $_.InstallLocation
        LogoPath = $logo
    }
} | ConvertTo-Json -Compress
"#;
    let output = Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-WindowStyle",
            "Hidden",
            "-Command",
            script,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    let Ok(out) = output else {
        return Vec::new();
    };
    if !out.status.success() {
        return Vec::new();
    }

    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if text.is_empty() {
        return Vec::new();
    }

    let raw_list: Vec<AppxRaw> = if text.starts_with('[') {
        serde_json::from_str(&text).unwrap_or_default()
    } else if text.starts_with('{') {
        serde_json::from_str::<AppxRaw>(&text)
            .map(|item| vec![item])
            .unwrap_or_default()
    } else {
        Vec::new()
    };

    raw_list
        .into_par_iter()
        .filter_map(|item| {
            let pkg_name = item.name?.trim().to_string();
            let full_name = item.package_full_name?.trim().to_string();
            if pkg_name.is_empty() || full_name.is_empty() {
                return None;
            }
            let nice_name = item
                .display_name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty() && !s.starts_with("ms-resource:"))
                .map(|s| s.to_string())
                .unwrap_or_else(|| {
                    let tail = pkg_name.split('.').last().unwrap_or(&pkg_name);
                    if tail.len() >= 3 {
                        tail.to_string()
                    } else {
                        pkg_name.clone()
                    }
                });
            let publisher = clean_publisher(item.publisher.as_deref().unwrap_or(""));
            let version = item.version.unwrap_or_default();
            let install_location = item.install_location.unwrap_or_default();
            let logo_rel = item.logo_path.unwrap_or_default();
            let icon_data_url = resolve_uwp_logo(&install_location, &logo_rel);
            let bloat = is_bloatware(&pkg_name, &nice_name);
            let size_kb = if !install_location.is_empty() {
                let dir = Path::new(&install_location);
                if is_safe_app_folder(dir) && dir.is_dir() {
                    cached_folder_size_kb(dir, 10_000, 6)
                } else {
                    0
                }
            } else {
                0
            };

            Some(InstalledApp {
                id: full_name.clone(),
                name: nice_name,
                publisher,
                version,
                app_type: "uwp".to_string(),
                install_location,
                uninstall_string: full_name,
                size_kb,
                is_bloatware_suggested: bloat,
                icon_data_url,
            })
        })
        .collect()
}

#[tauri::command]
pub async fn list_installed_apps() -> Result<Vec<InstalledApp>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut win32_raw: Vec<(InstalledApp, String)> = Vec::new();

        collect_win32_from_hive(
            HKEY_LOCAL_MACHINE,
            "hklm",
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
            &mut win32_raw,
        );
        collect_win32_from_hive(
            HKEY_LOCAL_MACHINE,
            "wow",
            r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
            &mut win32_raw,
        );
        collect_win32_from_hive(
            HKEY_CURRENT_USER,
            "hkcu",
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
            &mut win32_raw,
        );

        // Deduplicar entradas Win32 por nombre + versión
        let mut seen = HashSet::new();
        win32_raw.retain(|(a, _)| {
            let key = format!("{}|{}", a.name.to_lowercase(), a.version.to_lowercase());
            seen.insert(key)
        });

        let mut apps: Vec<InstalledApp> = win32_raw
            .into_par_iter()
            .map(|(mut app, icon_spec)| {
                if !icon_spec.is_empty() {
                    app.icon_data_url =
                        crate::modules::hooks::extract_icon_from_spec(&icon_spec, 32);
                }
                if app.size_kb == 0 {
                    let candidate = if !app.install_location.trim().is_empty() {
                        Some(PathBuf::from(app.install_location.trim()))
                    } else {
                        extract_exe_parent_dir(&icon_spec)
                    };
                    if let Some(dir) = candidate {
                        if is_safe_app_folder(&dir) && dir.is_dir() {
                            app.size_kb = cached_folder_size_kb(&dir, 15_000, 8);
                        }
                    }
                }
                app
            })
            .collect();

        // Añadir apps UWP (con nombres reales de Get-StartApps y logos del manifiesto)
        apps.extend(collect_uwp_apps());

        // Garantizar que ningún id se repita (evita colisiones de key en React)
        let mut seen_ids: HashSet<String> = HashSet::with_capacity(apps.len());
        for app in &mut apps {
            if !seen_ids.insert(app.id.clone()) {
                let base = app.id.clone();
                let mut n = 2usize;
                loop {
                    let candidate = format!("{base}#{n}");
                    if seen_ids.insert(candidate.clone()) {
                        app.id = candidate;
                        break;
                    }
                    n += 1;
                }
            }
        }

        apps.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        Ok(apps)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Comprueba si una aplicación Win32 sigue registrada en HKLM/WOW6432Node/HKCU Uninstall.
pub fn is_win32_app_still_installed(uninstall_string: &str, app_name: &str) -> bool {
    let mut apps = Vec::new();
    collect_win32_from_hive(
        HKEY_LOCAL_MACHINE,
        "hklm",
        r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
        &mut apps,
    );
    collect_win32_from_hive(
        HKEY_LOCAL_MACHINE,
        "wow",
        r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
        &mut apps,
    );
    collect_win32_from_hive(
        HKEY_CURRENT_USER,
        "hkcu",
        r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
        &mut apps,
    );

    let target_cmd = uninstall_string.trim().to_lowercase();
    let target_name = app_name.trim().to_lowercase();
    apps.iter().any(|(a, _)| {
        (!target_cmd.is_empty() && a.uninstall_string.trim().to_lowercase() == target_cmd)
            || (!target_name.is_empty() && a.name.trim().to_lowercase() == target_name)
    })
}

#[tauri::command]
pub fn uninstall_app(
    app: AppHandle,
    state: State<'_, AppState>,
    app_type: String,
    id: String,
    name: Option<String>,
    uninstall_string: String,
) -> Result<String, String> {
    if app_type.eq_ignore_ascii_case("uwp") {
        let pkg = if !id.trim().is_empty() {
            id.trim()
        } else {
            uninstall_string.trim()
        };
        if pkg.is_empty() {
            return Err("Identificador de paquete UWP vacío.".to_string());
        }
    } else if uninstall_string.trim().is_empty() {
        return Err("Cadena de desinstalación vacía.".to_string());
    }

    let display_name = name
        .filter(|n| !n.trim().is_empty())
        .unwrap_or_else(|| id.clone());
    let target_key = id.clone();

    let job_id = state.jobs.enqueue_installer(
        &app,
        "app_uninstall",
        format!("Desinstalar {display_name}"),
        target_key,
        move |jid| JobTask::AppUninstall {
            job_id: jid,
            app_type,
            app_id: id,
            app_name: display_name,
            uninstall_string,
        },
    );
    Ok(job_id)
}

fn normalize_app_tokens(names: &[String]) -> Vec<(String, String)> {
    let stop_words = [
        "microsoft",
        "windows",
        "corporation",
        "inc",
        "llc",
        "ltd",
        "the",
        "for",
        "and",
        "x64",
        "x86",
        "64-bit",
        "32-bit",
        "setup",
        "installer",
        "update",
        "updater",
        "runtime",
        "redistributable",
        "desktop",
        "client",
        "server",
        "software",
        "app",
        "apps",
        "pro",
        "free",
        "edition",
    ];

    let mut tokens = Vec::new();
    let mut seen = HashSet::new();

    for raw in names {
        let lower = raw.to_lowercase();
        let cleaned: String = lower
            .chars()
            .map(|c| {
                if c.is_alphanumeric() || c == ' ' {
                    c
                } else {
                    ' '
                }
            })
            .collect();

        let words: Vec<&str> = cleaned
            .split_whitespace()
            .filter(|w| w.len() >= 3)
            .filter(|w| !stop_words.contains(w))
            .filter(|w| !w.chars().all(|c| c.is_ascii_digit()))
            .collect();

        let primary = words
            .iter()
            .copied()
            .find(|w| w.len() >= 4)
            .or_else(|| words.first().copied());

        if let Some(first) = primary {
            let tok = first.to_string();
            if seen.insert(tok.clone()) {
                tokens.push((tok, raw.clone()));
            }
        }
        if words.len() >= 2 {
            let joined = words[..2].join(" ");
            if joined.len() >= 6 && seen.insert(joined.clone()) {
                tokens.push((joined, raw.clone()));
            }
        }
    }

    tokens
}

fn allowed_leftover_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    for var in ["APPDATA", "LOCALAPPDATA", "PROGRAMDATA"] {
        if let Some(p) = env::var_os(var).map(PathBuf::from) {
            if p.is_dir() {
                roots.push(p);
            }
        }
    }
    roots
}

fn is_protected_dir(name_lower: &str) -> bool {
    matches!(
        name_lower,
        "microsoft"
            | "windows"
            | "packages"
            | "temp"
            | "programs"
            | "pulcro"
            | "package cache"
            | "application data"
            | "local settings"
            | "history"
            | "temporary internet files"
            | "connecteddevicesplatform"
            | "comms"
            | "virtualstore"
            | "d3dscache"
            | "iconcache.db"
            | "usecache"
            | "usoshared"
    )
}

fn folder_size(dir: &Path) -> u64 {
    WalkDir::new(dir)
        .follow_links(false)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_file())
        .map(|e| e.metadata().map(|m| m.len()).unwrap_or(0))
        .sum()
}

#[tauri::command]
pub async fn scan_leftovers(app_names: Vec<String>) -> Result<Vec<LeftoverItem>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if app_names.is_empty() {
            return Ok(Vec::new());
        }

        let tokens = normalize_app_tokens(&app_names);
        if tokens.is_empty() {
            return Ok(Vec::new());
        }

        let roots = allowed_leftover_roots();
        let mut candidates: Vec<(PathBuf, String)> = Vec::new();
        let mut seen_paths = HashSet::new();

        for root in roots {
            let Ok(entries) = fs::read_dir(&root) else {
                continue;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_dir() {
                    continue;
                }
                let dir_name = entry.file_name().to_string_lossy().to_string();
                let dir_lower = dir_name.to_lowercase();

                // Escanear también subcarpetas dentro de %LOCALAPPDATA%\Programs y %LOCALAPPDATA%\Packages
                if dir_lower == "programs" || dir_lower == "packages" {
                    if let Ok(sub_entries) = fs::read_dir(&path) {
                        for sub in sub_entries.flatten() {
                            let sub_path = sub.path();
                            if !sub_path.is_dir() {
                                continue;
                            }
                            let sub_lower = sub.file_name().to_string_lossy().to_lowercase();
                            if is_protected_dir(&sub_lower) {
                                continue;
                            }
                            for (tok, hint) in &tokens {
                                if sub_lower.contains(tok) {
                                    let key = sub_path.to_string_lossy().to_lowercase();
                                    if seen_paths.insert(key) {
                                        candidates.push((sub_path, hint.clone()));
                                    }
                                    break;
                                }
                            }
                        }
                    }
                    continue;
                }

                if is_protected_dir(&dir_lower) {
                    continue;
                }
                for (tok, hint) in &tokens {
                    if dir_lower.contains(tok) {
                        let key = path.to_string_lossy().to_lowercase();
                        if seen_paths.insert(key) {
                            candidates.push((path, hint.clone()));
                        }
                        break;
                    }
                }
            }
        }

        let mut items: Vec<LeftoverItem> = candidates
            .into_par_iter()
            .map(|(path, app_hint)| {
                let size_bytes = folder_size(&path);
                LeftoverItem {
                    path: path.to_string_lossy().to_string(),
                    app_hint,
                    size_bytes,
                }
            })
            .collect();

        items.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
        Ok(items)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn remove_path_best_effort(path: &Path) -> Result<u64, String> {
    if path.is_file() {
        let size = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
        if let Ok(meta) = fs::metadata(path) {
            let mut perms = meta.permissions();
            if perms.readonly() {
                perms.set_readonly(false);
                let _ = fs::set_permissions(path, perms);
            }
        }
        fs::remove_file(path).map_err(|e| e.to_string())?;
        return Ok(size);
    }

    let size_before = folder_size(path);
    if fs::remove_dir_all(path).is_ok() && !path.exists() {
        return Ok(size_before);
    }

    // Fallback: quitar atributo readonly y borrar elemento a elemento para limpiar todo lo posible
    for entry in WalkDir::new(path).contents_first(true).into_iter().flatten() {
        let p = entry.path();
        if let Ok(meta) = fs::metadata(p) {
            let mut perms = meta.permissions();
            if perms.readonly() {
                perms.set_readonly(false);
                let _ = fs::set_permissions(p, perms);
            }
        }
        if p.is_file() {
            let _ = fs::remove_file(p);
        } else if p.is_dir() {
            let _ = fs::remove_dir(p);
        }
    }

    if !path.exists() {
        Ok(size_before)
    } else {
        let remaining = folder_size(path);
        let freed = size_before.saturating_sub(remaining);
        if let Err(err) = fs::remove_dir_all(path) {
            Err(format!("{err} (liberados parcialmente {freed} bytes)"))
        } else {
            Ok(size_before)
        }
    }
}

#[tauri::command]
pub async fn delete_leftovers(paths: Vec<String>) -> Result<DeleteLeftoversResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let allowed_roots: Vec<PathBuf> = allowed_leftover_roots()
            .into_iter()
            .filter_map(|p| fs::canonicalize(p).ok())
            .collect();

        let mut freed_bytes = 0u64;
        let mut deleted_paths = Vec::new();
        let mut failed_paths = Vec::new();

        for raw in paths {
            let p = PathBuf::from(&raw);
            let Ok(canon) = fs::canonicalize(&p) else {
                if !p.exists() {
                    deleted_paths.push(raw);
                } else {
                    failed_paths.push(format!("{raw}: No se pudo resolver la ruta"));
                }
                continue;
            };

            // Seguridad: solo permitir eliminar subcarpetas dentro de AppData/LocalAppData/ProgramData
            let is_safe = allowed_roots
                .iter()
                .any(|root| canon.starts_with(root) && canon != *root);
            if !is_safe {
                failed_paths.push(format!("{raw}: Ruta fuera de los directorios permitidos"));
                continue;
            }

            if let Some(name) = canon.file_name().map(|n| n.to_string_lossy().to_lowercase()) {
                if is_protected_dir(&name) {
                    failed_paths.push(format!("{raw}: Carpeta protegida del sistema"));
                    continue;
                }
            }

            match remove_path_best_effort(&canon) {
                Ok(freed) => {
                    freed_bytes = freed_bytes.saturating_add(freed);
                    deleted_paths.push(raw);
                }
                Err(reason) => {
                    failed_paths.push(format!("{raw}: {reason}"));
                }
            }
        }

        Ok(DeleteLeftoversResult {
            freed_bytes,
            deleted_paths,
            failed_paths,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn is_safe_app_folder_filters_system_roots() {
        assert!(!is_safe_app_folder(Path::new("")));
        assert!(!is_safe_app_folder(Path::new(r"C:\")));
        assert!(!is_safe_app_folder(Path::new(r"C:\Windows")));
        assert!(!is_safe_app_folder(Path::new(r"C:\Windows\System32")));
        assert!(!is_safe_app_folder(Path::new(r"C:\Windows\SysWOW64")));
        assert!(!is_safe_app_folder(Path::new(r"C:\Program Files")));
        assert!(!is_safe_app_folder(Path::new(r"C:\Program Files (x86)")));
        assert!(!is_safe_app_folder(Path::new(r"C:\ProgramData")));
        assert!(!is_safe_app_folder(Path::new(r"C:\Users\User")));

        assert!(is_safe_app_folder(Path::new(r"C:\Program Files\MyApp")));
        assert!(is_safe_app_folder(Path::new(
            r"C:\Users\User\AppData\Local\Discord"
        )));
    }
}
