use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;
use windows::core::PCWSTR;
use windows::Win32::UI::Shell::{
    SHEmptyRecycleBinW, SHQueryRecycleBinW, SHERB_NOCONFIRMATION, SHERB_NOPROGRESSUI,
    SHERB_NOSOUND, SHQUERYRBINFO,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CleanerCategory {
    pub id: String,
    pub name: String,
    pub description: String,
    pub recommended: bool,
    pub size_bytes: u64,
    pub file_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CleanerResult {
    pub freed_bytes: u64,
    pub deleted_files: u64,
    pub skipped_files: u64,
    pub errors: Vec<String>,
}

enum ScanTarget {
    Dir(PathBuf),
    Files(Vec<PathBuf>),
    RecycleBin,
}

struct CategorySpec {
    id: &'static str,
    name: &'static str,
    description: &'static str,
    recommended: bool,
    targets: Vec<ScanTarget>,
}

fn env_path(var: &str) -> Option<PathBuf> {
    env::var_os(var).map(PathBuf::from).filter(|p| p.exists())
}

fn push_existing_dir(targets: &mut Vec<ScanTarget>, path: PathBuf) {
    if path.is_dir() {
        targets.push(ScanTarget::Dir(path));
    }
}

fn collect_chromium_cache_dirs(base_user_data: PathBuf, targets: &mut Vec<ScanTarget>) {
    if !base_user_data.is_dir() {
        return;
    }
    let cache_names = [
        "Cache",
        "Code Cache",
        "GPUCache",
        "DawnCache",
        "DawnGraphiteCache",
        "DawnWebGPUCache",
    ];
    if let Ok(entries) = fs::read_dir(&base_user_data) {
        for entry in entries.flatten() {
            let p = entry.path();
            if !p.is_dir() {
                continue;
            }
            let dir_name = entry.file_name().to_string_lossy().to_string();
            if dir_name == "Default" || dir_name.starts_with("Profile ") {
                for sub in &cache_names {
                    push_existing_dir(targets, p.join(sub));
                }
            }
        }
    }
}

fn collect_firefox_cache_dirs(targets: &mut Vec<ScanTarget>) {
    let Some(local) = env_path("LOCALAPPDATA") else {
        return;
    };
    let profiles_dir = local.join("Mozilla").join("Firefox").join("Profiles");
    if !profiles_dir.is_dir() {
        return;
    }
    if let Ok(entries) = fs::read_dir(profiles_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                push_existing_dir(targets, p.join("cache2"));
                push_existing_dir(targets, p.join("startupCache"));
                push_existing_dir(targets, p.join("thumbnails"));
            }
        }
    }
}

fn collect_thumbnail_files(targets: &mut Vec<ScanTarget>) {
    let Some(local) = env_path("LOCALAPPDATA") else {
        return;
    };
    let explorer_dir = local.join("Microsoft").join("Windows").join("Explorer");
    if !explorer_dir.is_dir() {
        return;
    }
    let mut files = Vec::new();
    if let Ok(entries) = fs::read_dir(explorer_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let fname = entry.file_name().to_string_lossy().to_lowercase();
            if (fname.starts_with("thumbcache_") || fname.starts_with("iconcache_"))
                && fname.ends_with(".db")
            {
                files.push(path);
            }
        }
    }
    if !files.is_empty() {
        targets.push(ScanTarget::Files(files));
    }
}

fn build_category_specs() -> Vec<CategorySpec> {
    let mut specs = Vec::new();

    // 1. %TEMP%
    let mut user_temp_targets = Vec::new();
    if let Some(temp) = env_path("TEMP") {
        push_existing_dir(&mut user_temp_targets, temp);
    }
    specs.push(CategorySpec {
        id: "user_temp",
        name: "Temporales de usuario",
        description: "Archivos temporales acumulados en %TEMP% por aplicaciones.",
        recommended: true,
        targets: user_temp_targets,
    });

    // 2. C:\Windows\Temp
    let mut win_temp_targets = Vec::new();
    push_existing_dir(&mut win_temp_targets, PathBuf::from(r"C:\Windows\Temp"));
    specs.push(CategorySpec {
        id: "win_temp",
        name: "Temporales de Windows",
        description: "Archivos temporales del sistema operativo en C:\\Windows\\Temp.",
        recommended: true,
        targets: win_temp_targets,
    });

    // 3. Papelera de reciclaje
    specs.push(CategorySpec {
        id: "recycle_bin",
        name: "Papelera de reciclaje",
        description: "Vacía de forma permanente los archivos eliminados en la papelera.",
        recommended: true,
        targets: vec![ScanTarget::RecycleBin],
    });

    // 4. Caché de miniaturas e iconos
    let mut thumb_targets = Vec::new();
    collect_thumbnail_files(&mut thumb_targets);
    specs.push(CategorySpec {
        id: "thumbnails",
        name: "Caché de miniaturas e iconos",
        description: "Archivos thumbcache e iconcache del Explorador de Windows.",
        recommended: true,
        targets: thumb_targets,
    });

    // 5. Volcados de memoria (Minidump)
    let mut dump_targets = Vec::new();
    push_existing_dir(&mut dump_targets, PathBuf::from(r"C:\Windows\Minidump"));
    specs.push(CategorySpec {
        id: "minidump",
        name: "Volcados de errores (Minidump)",
        description: "Informes de fallos del kernel guardados en C:\\Windows\\Minidump.",
        recommended: true,
        targets: dump_targets,
    });

    // 6. Descargas de Windows Update
    let mut wu_targets = Vec::new();
    push_existing_dir(
        &mut wu_targets,
        PathBuf::from(r"C:\Windows\SoftwareDistribution\Download"),
    );
    specs.push(CategorySpec {
        id: "win_update",
        name: "Caché de Windows Update",
        description: "Paquetes ya descargados en SoftwareDistribution\\Download.",
        recommended: false,
        targets: wu_targets,
    });

    // 7. Caché de navegadores (solo caché, nunca contraseñas/marcadores/cookies)
    let mut browser_targets = Vec::new();
    if let Some(local) = env_path("LOCALAPPDATA") {
        collect_chromium_cache_dirs(
            local.join("Google").join("Chrome").join("User Data"),
            &mut browser_targets,
        );
        collect_chromium_cache_dirs(
            local.join("Microsoft").join("Edge").join("User Data"),
            &mut browser_targets,
        );
    }
    collect_firefox_cache_dirs(&mut browser_targets);
    specs.push(CategorySpec {
        id: "browser_cache",
        name: "Caché de navegadores",
        description: "Caché web de Chrome, Edge y Firefox. No toca contraseñas ni marcadores.",
        recommended: true,
        targets: browser_targets,
    });

    // 8. Caché de aplicaciones (Discord, Spotify, Teams)
    let mut app_targets = Vec::new();
    if let Some(roaming) = env_path("APPDATA") {
        let discord = roaming.join("discord");
        for sub in ["Cache", "Code Cache", "GPUCache"] {
            push_existing_dir(&mut app_targets, discord.join(sub));
        }
        let teams = roaming.join("Microsoft").join("Teams");
        for sub in ["Cache", "Code Cache", "GPUCache", "blob_storage"] {
            push_existing_dir(&mut app_targets, teams.join(sub));
        }
    }
    if let Some(local) = env_path("LOCALAPPDATA") {
        let spotify = local.join("Spotify");
        push_existing_dir(&mut app_targets, spotify.join("Storage"));
        push_existing_dir(&mut app_targets, spotify.join("Browser").join("Cache"));

        // Nuevo Microsoft Teams (MSIX)
        let new_teams_cache = local
            .join("Packages")
            .join("MSTeams_8wekyb3d8bbwe")
            .join("LocalCache")
            .join("Microsoft")
            .join("MSTeams")
            .join("EBWebView")
            .join("Default");
        for sub in ["Cache", "Code Cache", "GPUCache"] {
            push_existing_dir(&mut app_targets, new_teams_cache.join(sub));
        }
    }
    specs.push(CategorySpec {
        id: "app_cache",
        name: "Caché de aplicaciones",
        description: "Archivos en caché de Discord, Spotify y Microsoft Teams.",
        recommended: true,
        targets: app_targets,
    });

    // 9. Caché de desarrollo (pip, npm)
    let mut dev_targets = Vec::new();
    if let Some(local) = env_path("LOCALAPPDATA") {
        push_existing_dir(&mut dev_targets, local.join("pip").join("Cache"));
        push_existing_dir(&mut dev_targets, local.join("npm-cache"));
    }
    if let Some(roaming) = env_path("APPDATA") {
        push_existing_dir(&mut dev_targets, roaming.join("npm-cache"));
    }
    specs.push(CategorySpec {
        id: "dev_cache",
        name: "Caché de desarrollo",
        description: "Cachés de paquetes locales de pip y npm.",
        recommended: false,
        targets: dev_targets,
    });

    specs
}

fn scan_dir_stats(dir: &Path) -> (u64, u64) {
    WalkDir::new(dir)
        .follow_links(false)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_file())
        .fold((0u64, 0u64), |(size, count), entry| {
            let file_size = entry.metadata().map(|m| m.len()).unwrap_or(0);
            (size.saturating_add(file_size), count.saturating_add(1))
        })
}

fn query_recycle_bin() -> (u64, u64) {
    unsafe {
        let mut info = SHQUERYRBINFO {
            cbSize: std::mem::size_of::<SHQUERYRBINFO>() as u32,
            i64Size: 0,
            i64NumItems: 0,
        };
        if SHQueryRecycleBinW(PCWSTR::null(), &mut info).is_ok() {
            (
                info.i64Size.max(0) as u64,
                info.i64NumItems.max(0) as u64,
            )
        } else {
            (0, 0)
        }
    }
}

fn empty_recycle_bin() -> Result<(u64, u64), String> {
    let (size_before, count_before) = query_recycle_bin();
    if count_before == 0 && size_before == 0 {
        return Ok((0, 0));
    }
    unsafe {
        let flags = SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND;
        match SHEmptyRecycleBinW(None, PCWSTR::null(), flags) {
            Ok(()) => Ok((size_before, count_before)),
            Err(err) => Err(format!(
                "No se pudo vaciar la papelera ({})",
                err.message()
            )),
        }
    }
}

fn clean_single_file(path: &Path) -> (u64, u64, u64) {
    let size = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    match fs::remove_file(path) {
        Ok(()) => (size, 1, 0),
        Err(_) => (0, 0, 1),
    }
}

fn clean_dir_contents(root: &Path) -> (u64, u64, u64) {
    let mut freed = 0u64;
    let mut deleted = 0u64;
    let mut skipped = 0u64;

    for entry in WalkDir::new(root)
        .contents_first(true)
        .follow_links(false)
        .into_iter()
        .filter_map(|e| e.ok())
    {
        let path = entry.path();
        if path == root {
            continue;
        }
        if entry.file_type().is_file() {
            let (f, d, s) = clean_single_file(path);
            freed = freed.saturating_add(f);
            deleted = deleted.saturating_add(d);
            skipped = skipped.saturating_add(s);
        } else if entry.file_type().is_dir() {
            // Solo elimina subcarpetas si quedaron vacías
            let _ = fs::remove_dir(path);
        }
    }

    (freed, deleted, skipped)
}

#[tauri::command]
pub async fn scan_junk() -> Result<Vec<CleanerCategory>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let specs = build_category_specs();

        let categories: Vec<CleanerCategory> = specs
            .into_par_iter()
            .map(|spec| {
                let (size_bytes, file_count) = spec
                    .targets
                    .par_iter()
                    .map(|target| match target {
                        ScanTarget::Dir(path) => scan_dir_stats(path),
                        ScanTarget::Files(files) => files.iter().fold((0u64, 0u64), |(s, c), f| {
                            let len = fs::metadata(f).map(|m| m.len()).unwrap_or(0);
                            (s.saturating_add(len), c.saturating_add(1))
                        }),
                        ScanTarget::RecycleBin => query_recycle_bin(),
                    })
                    .reduce(|| (0u64, 0u64), |(s1, c1), (s2, c2)| (s1 + s2, c1 + c2));

                CleanerCategory {
                    id: spec.id.to_string(),
                    name: spec.name.to_string(),
                    description: spec.description.to_string(),
                    recommended: spec.recommended,
                    size_bytes,
                    file_count,
                }
            })
            .collect();

        Ok(categories)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn clean_junk(category_ids: Vec<String>) -> Result<CleanerResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let specs = build_category_specs();
        let selected: Vec<CategorySpec> = specs
            .into_iter()
            .filter(|s| category_ids.iter().any(|id| id == s.id))
            .collect();

        let results: Vec<(u64, u64, u64, Vec<String>)> = selected
            .into_par_iter()
            .map(|spec| {
                let mut freed = 0u64;
                let mut deleted = 0u64;
                let mut skipped = 0u64;
                let mut errors = Vec::new();

                for target in &spec.targets {
                    match target {
                        ScanTarget::Dir(path) => {
                            let (f, d, s) = clean_dir_contents(path);
                            freed = freed.saturating_add(f);
                            deleted = deleted.saturating_add(d);
                            skipped = skipped.saturating_add(s);
                        }
                        ScanTarget::Files(files) => {
                            for file in files {
                                let (f, d, s) = clean_single_file(file);
                                freed = freed.saturating_add(f);
                                deleted = deleted.saturating_add(d);
                                skipped = skipped.saturating_add(s);
                            }
                        }
                        ScanTarget::RecycleBin => match empty_recycle_bin() {
                            Ok((f, d)) => {
                                freed = freed.saturating_add(f);
                                deleted = deleted.saturating_add(d);
                            }
                            Err(e) => errors.push(e),
                        },
                    }
                }

                (freed, deleted, skipped, errors)
            })
            .collect();

        let mut total = CleanerResult {
            freed_bytes: 0,
            deleted_files: 0,
            skipped_files: 0,
            errors: Vec::new(),
        };

        for (f, d, s, e) in results {
            total.freed_bytes = total.freed_bytes.saturating_add(f);
            total.deleted_files = total.deleted_files.saturating_add(d);
            total.skipped_files = total.skipped_files.saturating_add(s);
            total.errors.extend(e);
        }

        Ok(total)
    })
    .await
    .map_err(|e| e.to_string())?
}
