use crate::state::AppState;
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use sysinfo::{DiskKind, System};
use tauri::State;
use windows::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::ProcessStatus::EmptyWorkingSet;
use windows::Win32::System::SystemInformation::GetTickCount64;
use windows::Win32::System::Threading::{
    GetCurrentProcessId, OpenProcess, PROCESS_QUERY_INFORMATION, PROCESS_SET_QUOTA,
};
use winreg::enums::HKEY_LOCAL_MACHINE;
use winreg::RegKey;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SystemInfoSummary {
    pub hostname: String,
    pub os_version: String,
    pub uptime_secs: u64,
    pub cpu_model: String,
    pub cpu_cores_logical: usize,
    pub cpu_cores_physical: usize,
    pub total_ram_bytes: u64,
    pub gpu_model: String,
    pub motherboard: String,
    pub storage_summary: String,
    pub is_admin: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LiveMetrics {
    pub cpu_global: f32,
    pub cpu_per_core: Vec<f32>,
    pub cpu_freq_mhz: u64,
    pub ram_total_bytes: u64,
    pub ram_used_bytes: u64,
    pub ram_available_bytes: u64,
    pub ram_percent: f32,
    pub disk_total_bytes: u64,
    pub disk_free_bytes: u64,
    pub disk_used_percent: f32,
    pub net_rx_bytes_per_sec: f64,
    pub net_tx_bytes_per_sec: f64,
    pub process_count: u32,
    pub thread_count: u32,
    pub uptime_secs: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FreeRamResult {
    pub freed_bytes: u64,
    pub processes_trimmed: u32,
    pub ram_before_bytes: u64,
    pub ram_after_bytes: u64,
}

static LAST_NET_SAMPLE: Lazy<Mutex<Option<Instant>>> = Lazy::new(|| Mutex::new(None));
static LAST_METRICS: Lazy<Mutex<Option<LiveMetrics>>> = Lazy::new(|| Mutex::new(None));
static LAST_DISK_REFRESH_MS: AtomicU64 = AtomicU64::new(0);

fn get_uptime_secs() -> u64 {
    unsafe { GetTickCount64() / 1000 }
}

fn count_processes_and_threads() -> (u32, u32) {
    let mut proc_count: u32 = 0;
    let mut thread_count: u32 = 0;
    unsafe {
        let snap = match CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) {
            Ok(h) if h != INVALID_HANDLE_VALUE => h,
            _ => return (0, 0),
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        if Process32FirstW(snap, &mut entry).is_ok() {
            loop {
                proc_count += 1;
                thread_count = thread_count.saturating_add(entry.cntThreads);
                if Process32NextW(snap, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
    }
    (proc_count, thread_count)
}

fn detect_gpu_model() -> String {
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let base = r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}";
    let mut fallback: Option<String> = None;

    if let Ok(class_key) = hklm.open_subkey(base) {
        for idx in 0..8 {
            let sub_name = format!("{:04}", idx);
            if let Ok(sub) = class_key.open_subkey(&sub_name) {
                if let Ok(desc) = sub.get_value::<String, _>("DriverDesc") {
                    let trimmed = desc.trim().to_string();
                    if trimmed.is_empty() {
                        continue;
                    }
                    let lower = trimmed.to_lowercase();
                    if !lower.contains("microsoft basic") && !lower.contains("virtual") {
                        return trimmed;
                    }
                    if fallback.is_none() {
                        fallback = Some(trimmed);
                    }
                }
            }
        }
    }

    fallback.unwrap_or_else(|| "Adaptador gráfico estándar".to_string())
}

fn detect_motherboard() -> String {
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    if let Ok(bios) = hklm.open_subkey(r"HARDWARE\DESCRIPTION\System\BIOS") {
        let mfg: String = bios
            .get_value("BaseBoardManufacturer")
            .unwrap_or_default();
        let prod: String = bios.get_value("BaseBoardProduct").unwrap_or_default();
        let combined = format!("{} {}", mfg.trim(), prod.trim())
            .trim()
            .to_string();
        if !combined.is_empty() {
            return combined;
        }
    }
    "Desconocida".to_string()
}

fn build_storage_summary(disks: &sysinfo::Disks) -> String {
    let mut seen = HashSet::new();
    let mut total_bytes: u64 = 0;
    let mut primary_kind = "";
    let mut drive_count: u32 = 0;

    for disk in disks.list() {
        let mount = disk.mount_point().to_string_lossy().to_string();
        if !seen.insert(mount) {
            continue;
        }
        total_bytes = total_bytes.saturating_add(disk.total_space());
        drive_count += 1;
        if primary_kind.is_empty() {
            primary_kind = match disk.kind() {
                DiskKind::SSD => "SSD",
                DiskKind::HDD => "HDD",
                DiskKind::Unknown(_) => "",
            };
        }
    }

    if total_bytes == 0 {
        return "Sin información de disco".to_string();
    }

    let gb = total_bytes as f64 / (1024.0 * 1024.0 * 1024.0);
    let size_label = if gb >= 1000.0 {
        format!("{:.1} TB", gb / 1024.0)
    } else {
        format!("{:.0} GB", gb)
    };

    let unit_label = if drive_count == 1 {
        "volumen"
    } else {
        "volúmenes"
    };

    if primary_kind.is_empty() {
        format!("{} ({} {})", size_label, drive_count, unit_label)
    } else {
        format!(
            "{} {} ({} {})",
            size_label, primary_kind, drive_count, unit_label
        )
    }
}

#[tauri::command]
pub fn get_system_info(state: State<'_, AppState>) -> Result<SystemInfoSummary, String> {
    if let Ok(mut cache) = state.hw_cache.lock() {
        if let Some(ref mut cached) = *cache {
            cached.uptime_secs = get_uptime_secs();
            return Ok(cached.clone());
        }
    }

    let sys = state.sys.lock().map_err(|e| e.to_string())?;
    let disks = state.disks.lock().map_err(|e| e.to_string())?;

    let hostname = System::host_name().unwrap_or_else(|| "Equipo Windows".to_string());
    let os_version = System::long_os_version()
        .or_else(System::os_version)
        .unwrap_or_else(|| "Windows".to_string());

    let cpu_model = sys
        .cpus()
        .first()
        .map(|c| c.brand().trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Procesador desconocido".to_string());

    let cpu_cores_logical = sys.cpus().len();
    let cpu_cores_physical = sys.physical_core_count().unwrap_or(cpu_cores_logical);
    let total_ram_bytes = sys.total_memory();
    let storage_summary = build_storage_summary(&disks);

    drop(disks);
    drop(sys);

    let summary = SystemInfoSummary {
        hostname,
        os_version,
        uptime_secs: get_uptime_secs(),
        cpu_model,
        cpu_cores_logical,
        cpu_cores_physical,
        total_ram_bytes,
        gpu_model: detect_gpu_model(),
        motherboard: detect_motherboard(),
        storage_summary,
        is_admin: crate::is_process_elevated(),
    };

    if let Ok(mut cache) = state.hw_cache.lock() {
        *cache = Some(summary.clone());
    }

    Ok(summary)
}

#[tauri::command]
pub async fn get_live_metrics(state: State<'_, AppState>) -> Result<LiveMetrics, String> {
    let polling_active = state.polling_active.clone();
    let sys_arc = state.sys.clone();
    let disks_arc = state.disks.clone();
    let networks_arc = state.networks.clone();

    tauri::async_runtime::spawn_blocking(move || -> Result<LiveMetrics, String> {
        // Regla innegociable: pausar polling cuando la ventana no está enfocada o está en la bandeja
        if !polling_active.load(Ordering::Relaxed) {
            if let Ok(guard) = LAST_METRICS.lock() {
                if let Some(ref last) = *guard {
                    return Ok(last.clone());
                }
            }
        }

        let mut sys = sys_arc.lock().map_err(|e| e.to_string())?;
        sys.refresh_cpu_all();
        sys.refresh_memory();

        let cpu_global = sys.global_cpu_usage();
        let cpu_per_core: Vec<f32> = sys.cpus().iter().map(|c| c.cpu_usage()).collect();
        let cpu_freq_mhz = sys.cpus().first().map(|c| c.frequency()).unwrap_or(0);

        let ram_total_bytes = sys.total_memory();
        let ram_used_bytes = sys.used_memory();
        let ram_available_bytes = sys.available_memory();
        let ram_percent = if ram_total_bytes > 0 {
            (ram_used_bytes as f64 / ram_total_bytes as f64 * 100.0) as f32
        } else {
            0.0
        };
        drop(sys);

        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        let last_disk_ms = LAST_DISK_REFRESH_MS.load(Ordering::Relaxed);

        let mut disks = disks_arc.lock().map_err(|e| e.to_string())?;
        if last_disk_ms == 0 || now_ms.saturating_sub(last_disk_ms) >= 15_000 {
            disks.refresh(false);
            LAST_DISK_REFRESH_MS.store(now_ms, Ordering::Relaxed);
        }
        let mut seen_mounts = HashSet::new();
        let mut disk_total_bytes: u64 = 0;
        let mut disk_free_bytes: u64 = 0;
        for disk in disks.list() {
            let mount = disk.mount_point().to_string_lossy().to_string();
            if seen_mounts.insert(mount) {
                disk_total_bytes = disk_total_bytes.saturating_add(disk.total_space());
                disk_free_bytes = disk_free_bytes.saturating_add(disk.available_space());
            }
        }
        drop(disks);

        let disk_used_percent = if disk_total_bytes > 0 {
            ((disk_total_bytes.saturating_sub(disk_free_bytes)) as f64 / disk_total_bytes as f64
                * 100.0) as f32
        } else {
            0.0
        };

        let mut networks = networks_arc.lock().map_err(|e| e.to_string())?;
        networks.refresh(false);
        let mut rx_total: u64 = 0;
        let mut tx_total: u64 = 0;
        for (_name, data) in networks.iter() {
            rx_total = rx_total.saturating_add(data.received());
            tx_total = tx_total.saturating_add(data.transmitted());
        }
        drop(networks);

        let now = Instant::now();
        let (net_rx_bytes_per_sec, net_tx_bytes_per_sec) = match LAST_NET_SAMPLE.lock() {
            Ok(mut guard) => {
                let rates = if let Some(prev) = *guard {
                    let dt = now.duration_since(prev).as_secs_f64();
                    if dt > 0.05 {
                        (rx_total as f64 / dt, tx_total as f64 / dt)
                    } else {
                        (0.0, 0.0)
                    }
                } else {
                    (0.0, 0.0)
                };
                *guard = Some(now);
                rates
            }
            Err(_) => (0.0, 0.0),
        };

        let (process_count, thread_count) = count_processes_and_threads();

        let metrics = LiveMetrics {
            cpu_global,
            cpu_per_core,
            cpu_freq_mhz,
            ram_total_bytes,
            ram_used_bytes,
            ram_available_bytes,
            ram_percent,
            disk_total_bytes,
            disk_free_bytes,
            disk_used_percent,
            net_rx_bytes_per_sec,
            net_tx_bytes_per_sec,
            process_count,
            thread_count,
            uptime_secs: get_uptime_secs(),
        };

        if let Ok(mut guard) = LAST_METRICS.lock() {
            *guard = Some(metrics.clone());
        }

        Ok(metrics)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn free_ram(state: State<'_, AppState>) -> Result<FreeRamResult, String> {
    let sys_arc = state.sys.clone();

    tauri::async_runtime::spawn_blocking(move || -> Result<FreeRamResult, String> {
        let ram_before_bytes = {
            let mut sys = sys_arc.lock().map_err(|e| e.to_string())?;
            sys.refresh_memory();
            sys.used_memory()
        };

        let mut processes_trimmed: u32 = 0;
        let self_pid = unsafe { GetCurrentProcessId() };

        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
                .map_err(|e| format!("No se pudo enumerar procesos: {}", e))?;
            if snap == INVALID_HANDLE_VALUE {
                return Err("Snapshot de procesos inválido".to_string());
            }

            let mut entry = PROCESSENTRY32W {
                dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
                ..Default::default()
            };

            if Process32FirstW(snap, &mut entry).is_ok() {
                loop {
                    let pid = entry.th32ProcessID;
                    if pid > 4 && pid != self_pid {
                        if let Ok(handle) = OpenProcess(
                            PROCESS_QUERY_INFORMATION | PROCESS_SET_QUOTA,
                            false,
                            pid,
                        ) {
                            if EmptyWorkingSet(handle).is_ok() {
                                processes_trimmed += 1;
                            }
                            let _ = CloseHandle(handle);
                        }
                    }
                    if Process32NextW(snap, &mut entry).is_err() {
                        break;
                    }
                }
            }
            let _ = CloseHandle(snap);
        }

        let ram_after_bytes = {
            let mut sys = sys_arc.lock().map_err(|e| e.to_string())?;
            sys.refresh_memory();
            sys.used_memory()
        };

        let freed_bytes = ram_before_bytes.saturating_sub(ram_after_bytes);

        Ok(FreeRamResult {
            freed_bytes,
            processes_trimmed,
            ram_before_bytes,
            ram_after_bytes,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}
