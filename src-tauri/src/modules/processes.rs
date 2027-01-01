use crate::state::AppState;
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::Command;
use std::sync::atomic::Ordering;
use std::sync::Mutex;
use sysinfo::ProcessesToUpdate;
use tauri::State;
use windows::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Threading::{
    GetCurrentProcessId, OpenProcess, TerminateProcess, PROCESS_TERMINATE,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProcessItem {
    pub pid: u32,
    pub parent_pid: u32,
    pub name: String,
    pub exe_path: String,
    pub cpu_percent: f32,
    pub memory_bytes: u64,
    pub disk_read_bytes: u64,
    pub disk_write_bytes: u64,
    pub threads: u32,
    pub icon_data_url: Option<String>,
}

static LAST_PROCESSES: Lazy<Mutex<Vec<ProcessItem>>> = Lazy::new(|| Mutex::new(Vec::new()));
static ICON_CACHE: Lazy<Mutex<HashMap<String, Option<String>>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));

fn snapshot_thread_and_parent_maps() -> (HashMap<u32, u32>, HashMap<u32, u32>) {
    let mut threads = HashMap::new();
    let mut parents = HashMap::new();
    unsafe {
        let snap = match CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) {
            Ok(h) if h != INVALID_HANDLE_VALUE => h,
            _ => return (threads, parents),
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        if Process32FirstW(snap, &mut entry).is_ok() {
            loop {
                threads.insert(entry.th32ProcessID, entry.cntThreads);
                parents.insert(entry.th32ProcessID, entry.th32ParentProcessID);
                if Process32NextW(snap, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
    }
    (threads, parents)
}

#[tauri::command]
pub async fn list_processes(state: State<'_, AppState>) -> Result<Vec<ProcessItem>, String> {
    let polling_active = state.polling_active.clone();
    let sys_arc = state.sys.clone();

    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<ProcessItem>, String> {
        if !polling_active.load(Ordering::Relaxed) {
            if let Ok(guard) = LAST_PROCESSES.lock() {
                if !guard.is_empty() {
                    return Ok(guard.clone());
                }
            }
        }

        let (thread_map, parent_map) = snapshot_thread_and_parent_maps();

        let mut sys = sys_arc.lock().map_err(|e| e.to_string())?;
        sys.refresh_processes(ProcessesToUpdate::All, true);
        let logical_cpus = sys.cpus().len().max(1) as f32;

        let mut items: Vec<ProcessItem> = sys
            .processes()
            .iter()
            .map(|(pid, proc_)| {
                let pid_u32 = pid.as_u32();
                let parent_pid = proc_
                    .parent()
                    .map(|p| p.as_u32())
                    .or_else(|| parent_map.get(&pid_u32).copied())
                    .unwrap_or(0);
                let disk = proc_.disk_usage();
                let exe_path = proc_
                    .exe()
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_default();

                ProcessItem {
                    pid: pid_u32,
                    parent_pid,
                    name: proc_.name().to_string_lossy().to_string(),
                    exe_path,
                    cpu_percent: (proc_.cpu_usage() / logical_cpus).clamp(0.0, 100.0),
                    memory_bytes: proc_.memory(),
                    disk_read_bytes: disk.total_read_bytes,
                    disk_write_bytes: disk.total_written_bytes,
                    threads: thread_map.get(&pid_u32).copied().unwrap_or(0),
                    icon_data_url: None,
                }
            })
            .collect();

        drop(sys);

        let mut uncached: HashMap<String, String> = HashMap::new();
        let mut resolved_icons: HashMap<String, Option<String>> = HashMap::new();
        if let Ok(cache) = ICON_CACHE.lock() {
            for item in &items {
                if item.exe_path.is_empty() {
                    continue;
                }
                let key = item.exe_path.to_lowercase();
                if let Some(cached) = cache.get(&key) {
                    resolved_icons.entry(key).or_insert_with(|| cached.clone());
                } else {
                    uncached.entry(key).or_insert_with(|| item.exe_path.clone());
                }
            }
        }

        if !uncached.is_empty() {
            let mut newly_extracted: Vec<(String, Option<String>)> =
                Vec::with_capacity(uncached.len());
            for (key, path) in uncached {
                let icon = crate::modules::hooks::extract_icon_from_spec(&path, 32);
                resolved_icons.insert(key.clone(), icon.clone());
                newly_extracted.push((key, icon));
            }
            if let Ok(mut cache) = ICON_CACHE.lock() {
                for (key, icon) in newly_extracted {
                    cache.insert(key, icon);
                }
            }
        }

        for item in &mut items {
            if !item.exe_path.is_empty() {
                let key = item.exe_path.to_lowercase();
                if let Some(icon) = resolved_icons.get(&key) {
                    item.icon_data_url = icon.clone();
                }
            }
        }

        items.sort_by(|a, b| b.memory_bytes.cmp(&a.memory_bytes));

        if let Ok(mut guard) = LAST_PROCESSES.lock() {
            *guard = items.clone();
        }

        Ok(items)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn kill_process(pid: u32) -> Result<(), String> {
    if pid <= 4 {
        return Err("No se puede finalizar un proceso crítico del sistema.".to_string());
    }
    let self_pid = unsafe { GetCurrentProcessId() };
    if pid == self_pid {
        return Err("No puedes finalizar Pulcro Suite desde aquí.".to_string());
    }

    unsafe {
        let handle = OpenProcess(PROCESS_TERMINATE, false, pid)
            .map_err(|_| format!("Acceso denegado o proceso {} inexistente.", pid))?;
        let res = TerminateProcess(handle, 1);
        let _ = CloseHandle(handle);
        res.map_err(|e| format!("No se pudo finalizar el proceso {}: {}", pid, e))
    }
}

#[tauri::command]
pub fn kill_process_tree(pid: u32) -> Result<u32, String> {
    if pid <= 4 {
        return Err("No se puede finalizar un proceso crítico del sistema.".to_string());
    }
    let self_pid = unsafe { GetCurrentProcessId() };
    if pid == self_pid {
        return Err("No puedes finalizar Pulcro Suite desde aquí.".to_string());
    }

    let (_, parent_map) = snapshot_thread_and_parent_maps();

    // Construir mapa padre -> hijos
    let mut children_map: HashMap<u32, Vec<u32>> = HashMap::new();
    for (&child, &parent) in &parent_map {
        children_map.entry(parent).or_default().push(child);
    }

    // BFS para recolectar todo el árbol (evitando posibles ciclos)
    let mut visited = std::collections::HashSet::new();
    let mut order: Vec<u32> = Vec::new();
    let mut queue: VecDeque<u32> = VecDeque::new();
    queue.push_back(pid);

    while let Some(current) = queue.pop_front() {
        if current <= 4 || current == self_pid || !visited.insert(current) {
            continue;
        }
        order.push(current);
        if let Some(children) = children_map.get(&current) {
            for &child in children {
                queue.push_back(child);
            }
        }
    }

    // Finalizar primero los hijos y por último el proceso padre
    order.reverse();

    let mut killed: u32 = 0;
    for target in order {
        if kill_process(target).is_ok() {
            killed += 1;
        }
    }

    if killed == 0 {
        return Err(format!(
            "No se pudo finalizar ningún proceso del árbol (PID {}).",
            pid
        ));
    }

    Ok(killed)
}

#[tauri::command]
pub fn open_process_location(exe_path: String) -> Result<(), String> {
    let trimmed = exe_path.trim();
    if trimmed.is_empty() {
        return Err("Este proceso no expone una ruta de ejecutable.".to_string());
    }
    if !Path::new(trimmed).exists() {
        return Err("La ruta del archivo no existe o no es accesible.".to_string());
    }

    Command::new("explorer.exe")
        .raw_arg(format!("/select,\"{}\"", trimmed))
        .spawn()
        .map_err(|e| format!("No se pudo abrir el Explorador: {}", e))?;

    Ok(())
}
