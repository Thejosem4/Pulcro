use crate::state::AppState;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read};
use std::os::windows::process::CommandExt;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, State};

use windows::core::PCWSTR;
use windows::Win32::Foundation::{CloseHandle, WAIT_OBJECT_0};
use windows::Win32::System::Threading::{GetExitCodeProcess, WaitForSingleObject};
use windows::Win32::UI::Shell::{
    ShellExecuteExW, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW,
};
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JobItem {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub target: String,
    pub status: String, // "queued" | "running" | "completed" | "failed" | "cancelled"
    pub detail: String,
    pub requires_reboot: bool,
    pub created_at: u64,
    pub finished_at: Option<u64>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JobsSnapshot {
    pub jobs: Vec<JobItem>,
    pub active_count: usize,
    pub queued_count: usize,
    pub completed_count: usize,
}

#[derive(Clone)]
pub enum JobTask {
    WingetUpgrade {
        job_id: String,
        package_id: String,
    },
    DevUpgrade {
        job_id: String,
        manager: String,
        package_name: String,
    },
    AppUninstall {
        job_id: String,
        app_type: String,
        app_id: String,
        app_name: String,
        uninstall_string: String,
    },
    DriverExport {
        job_id: String,
        dest_dir: String,
    },
    DriverRestore {
        job_id: String,
        source_dir: String,
    },
    DriverInstall {
        job_id: String,
        update_ids: Vec<String>,
        create_restore_point: bool,
    },
}

struct JobControl {
    cancel_flag: Arc<AtomicBool>,
    child_pid: Arc<AtomicU32>,
}

struct JobsInner {
    jobs: Vec<JobItem>,
    controls: HashMap<String, JobControl>,
    installer_tx: Option<mpsc::Sender<(JobTask, AppHandle)>>,
    driver_tx: Option<mpsc::Sender<(JobTask, AppHandle)>>,
}

pub struct JobsManager {
    inner: Mutex<JobsInner>,
    seq: AtomicU64,
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn kill_pid_tree(pid: u32) {
    if pid == 0 {
        return;
    }
    let pid_str = pid.to_string();
    let _ = Command::new("taskkill.exe")
        .args(["/PID", &pid_str, "/T", "/F"])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
}

impl JobsManager {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(JobsInner {
                jobs: Vec::new(),
                controls: HashMap::new(),
                installer_tx: None,
                driver_tx: None,
            }),
            seq: AtomicU64::new(1),
        }
    }

    pub fn snapshot(&self) -> JobsSnapshot {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        Self::build_snapshot(&guard.jobs)
    }

    fn build_snapshot(jobs: &[JobItem]) -> JobsSnapshot {
        let active_count = jobs.iter().filter(|j| j.status == "running").count();
        let queued_count = jobs.iter().filter(|j| j.status == "queued").count();
        let completed_count = jobs.iter().filter(|j| j.status == "completed").count();
        JobsSnapshot {
            jobs: jobs.to_vec(),
            active_count,
            queued_count,
            completed_count,
        }
    }

    fn emit_snapshot(&self, app: &AppHandle) {
        let snap = self.snapshot();
        let _ = app.emit_to("main", "jobs-updated", snap);
    }

    pub fn has_active_jobs(&self) -> bool {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard
            .jobs
            .iter()
            .any(|j| j.status == "queued" || j.status == "running")
    }

    fn enqueue_in_lane(
        self: &Arc<Self>,
        app: &AppHandle,
        is_driver_lane: bool,
        kind: &str,
        title: String,
        target: String,
        task_builder: impl FnOnce(String) -> JobTask,
    ) -> String {
        let job_id = format!("job-{}", self.seq.fetch_add(1, Ordering::Relaxed));
        let task = task_builder(job_id.clone());

        let tx = {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            guard.jobs.push(JobItem {
                id: job_id.clone(),
                kind: kind.to_string(),
                title,
                target,
                status: "queued".into(),
                detail: "En cola...".into(),
                requires_reboot: false,
                created_at: now_secs(),
                finished_at: None,
                error: None,
            });
            guard.controls.insert(
                job_id.clone(),
                JobControl {
                    cancel_flag: Arc::new(AtomicBool::new(false)),
                    child_pid: Arc::new(AtomicU32::new(0)),
                },
            );

            let slot = if is_driver_lane {
                &mut guard.driver_tx
            } else {
                &mut guard.installer_tx
            };

            if let Some(existing) = slot.as_ref() {
                existing.clone()
            } else {
                let (tx, rx) = mpsc::channel::<(JobTask, AppHandle)>();
                *slot = Some(tx.clone());
                let mgr = Arc::clone(self);
                let thread_name = if is_driver_lane {
                    "pulcro-driver-queue"
                } else {
                    "pulcro-installer-queue"
                };
                let _ = thread::Builder::new()
                    .name(thread_name.into())
                    .spawn(move || {
                        while let Ok((t, h)) = rx.recv() {
                            mgr.execute_task(t, &h);
                        }
                    });
                tx
            }
        };

        self.emit_snapshot(app);
        let _ = tx.send((task, app.clone()));
        job_id
    }

    pub fn enqueue_installer(
        self: &Arc<Self>,
        app: &AppHandle,
        kind: &str,
        title: String,
        target: String,
        task_builder: impl FnOnce(String) -> JobTask,
    ) -> String {
        self.enqueue_in_lane(app, false, kind, title, target, task_builder)
    }

    pub fn enqueue_driver(
        self: &Arc<Self>,
        app: &AppHandle,
        kind: &str,
        title: String,
        target: String,
        task_builder: impl FnOnce(String) -> JobTask,
    ) -> String {
        self.enqueue_in_lane(app, true, kind, title, target, task_builder)
    }

    fn get_control(&self, job_id: &str) -> Option<(Arc<AtomicBool>, Arc<AtomicU32>)> {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard
            .controls
            .get(job_id)
            .map(|c| (c.cancel_flag.clone(), c.child_pid.clone()))
    }

    fn update_job(&self, app: &AppHandle, job_id: &str, f: impl FnOnce(&mut JobItem)) {
        {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(j) = guard.jobs.iter_mut().find(|x| x.id == job_id) {
                f(j);
            }
        }
        self.emit_snapshot(app);
    }

    pub fn cancel_job(&self, app: &AppHandle, job_id: &str) -> bool {
        let mut changed = false;
        let mut pid_to_kill = 0u32;
        {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(ctrl) = guard.controls.get(job_id) {
                ctrl.cancel_flag.store(true, Ordering::SeqCst);
                pid_to_kill = ctrl.child_pid.load(Ordering::SeqCst);
            }
            if let Some(j) = guard.jobs.iter_mut().find(|x| x.id == job_id) {
                if j.status == "queued" || j.status == "running" {
                    j.status = "cancelled".into();
                    j.detail = "Cancelado por el usuario".into();
                    j.finished_at = Some(now_secs());
                    changed = true;
                }
            }
        }
        if pid_to_kill != 0 {
            kill_pid_tree(pid_to_kill);
        }
        if changed {
            self.emit_snapshot(app);
        }
        changed
    }

    pub fn cancel_all(&self, app: &AppHandle) -> u32 {
        let mut count = 0u32;
        let mut pids = Vec::new();
        {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            for ctrl in guard.controls.values() {
                ctrl.cancel_flag.store(true, Ordering::SeqCst);
                let pid = ctrl.child_pid.load(Ordering::SeqCst);
                if pid != 0 {
                    pids.push(pid);
                }
            }
            let now = now_secs();
            for j in guard.jobs.iter_mut() {
                if j.status == "queued" || j.status == "running" {
                    j.status = "cancelled".into();
                    j.detail = "Cancelado por el usuario".into();
                    j.finished_at = Some(now);
                    count += 1;
                }
            }
        }
        for pid in pids {
            kill_pid_tree(pid);
        }
        if count > 0 {
            self.emit_snapshot(app);
        }
        count
    }

    pub fn clear_finished(&self, app: &AppHandle) {
        {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            let active_ids: std::collections::HashSet<String> = guard
                .jobs
                .iter()
                .filter(|j| j.status == "queued" || j.status == "running")
                .map(|j| j.id.clone())
                .collect();
            guard
                .jobs
                .retain(|j| j.status == "queued" || j.status == "running");
            guard.controls.retain(|id, _| active_ids.contains(id));
        }
        self.emit_snapshot(app);
    }

    fn run_cancellable_command(
        &self,
        app: &AppHandle,
        job_id: &str,
        program: &str,
        args: &[&str],
        cancel_flag: &Arc<AtomicBool>,
        child_pid: &Arc<AtomicU32>,
    ) -> Result<(i32, String), String> {
        let mut cmd = Command::new(program);
        cmd.args(args);
        self.run_cancellable_spawn(app, job_id, program, cmd, cancel_flag, child_pid)
    }

    fn split_exe_and_args(raw: &str) -> (String, String) {
        let trimmed = raw.trim();
        if let Some(rest) = trimmed.strip_prefix('"') {
            if let Some(end_q) = rest.find('"') {
                let exe = rest[..end_q].trim().to_string();
                let args = rest[end_q + 1..].trim().to_string();
                return (exe, args);
            }
        }
        if std::path::Path::new(trimmed).exists() {
            return (trimmed.to_string(), String::new());
        }
        if let Some(idx) = trimmed.find(char::is_whitespace) {
            let exe = trimmed[..idx].trim().to_string();
            let args = trimmed[idx..].trim().to_string();
            (exe, args)
        } else {
            (trimmed.to_string(), String::new())
        }
    }

    fn needs_elevation_for_uninstall(raw: &str, exe: &str) -> bool {
        if crate::is_process_elevated() {
            return false;
        }
        let low_raw = raw.to_lowercase();
        let low_exe = exe.to_lowercase();
        low_raw.contains("--system-level")
            || low_raw.contains("/allusers")
            || low_exe.contains("\\program files")
            || low_exe.contains("\\windows\\")
            || low_exe.ends_with("msiexec.exe")
            || low_exe == "msiexec"
    }

    fn run_cancellable_elevated(
        &self,
        exe: &str,
        args: &str,
        cancel_flag: &Arc<AtomicBool>,
        child_pid: &Arc<AtomicU32>,
    ) -> Result<(i32, String), String> {
        let verb_w: Vec<u16> = "runas\0".encode_utf16().collect();
        let file_w: Vec<u16> = format!("{exe}\0").encode_utf16().collect();
        let params_w: Vec<u16> = format!("{args}\0").encode_utf16().collect();

        unsafe {
            let mut sei = SHELLEXECUTEINFOW {
                cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
                fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC,
                lpVerb: PCWSTR(verb_w.as_ptr()),
                lpFile: PCWSTR(file_w.as_ptr()),
                lpParameters: if args.is_empty() {
                    PCWSTR::null()
                } else {
                    PCWSTR(params_w.as_ptr())
                },
                nShow: SW_SHOWNORMAL.0,
                ..Default::default()
            };

            ShellExecuteExW(&mut sei)
                .map_err(|e| format!("No se pudo solicitar elevación UAC ({e})"))?;

            if sei.hProcess.is_invalid() {
                return Ok((0, String::new()));
            }

            let pid = windows::Win32::System::Threading::GetProcessId(sei.hProcess);
            child_pid.store(pid, Ordering::SeqCst);

            loop {
                if cancel_flag.load(Ordering::SeqCst) {
                    kill_pid_tree(pid);
                    let _ = CloseHandle(sei.hProcess);
                    child_pid.store(0, Ordering::SeqCst);
                    return Err("CANCELLED".into());
                }
                let wait = WaitForSingleObject(sei.hProcess, 200);
                if wait == WAIT_OBJECT_0 {
                    let mut exit_code: u32 = 0;
                    let _ = GetExitCodeProcess(sei.hProcess, &mut exit_code);
                    let _ = CloseHandle(sei.hProcess);
                    child_pid.store(0, Ordering::SeqCst);
                    return Ok((exit_code as i32, String::new()));
                }
            }
        }
    }

    fn run_cancellable_raw_cmd(
        &self,
        app: &AppHandle,
        job_id: &str,
        raw_uninstall: &str,
        cancel_flag: &Arc<AtomicBool>,
        child_pid: &Arc<AtomicU32>,
    ) -> Result<(i32, String), String> {
        let trimmed = raw_uninstall.trim();
        let (exe, args) = Self::split_exe_and_args(trimmed);

        if Self::needs_elevation_for_uninstall(trimmed, &exe) {
            return self.run_cancellable_elevated(&exe, &args, cancel_flag, child_pid);
        }

        let normalized = if !trimmed.starts_with('"') && std::path::Path::new(trimmed).exists() {
            format!("\"{trimmed}\"")
        } else {
            trimmed.to_string()
        };
        let mut cmd = Command::new("cmd.exe");
        // En Windows, cmd.exe /C "..." elimina solo las comillas exteriores y respeta comillas internas intactas
        cmd.raw_arg(format!("/C \"{normalized}\""));
        let res = self.run_cancellable_spawn(app, job_id, "cmd.exe", cmd, cancel_flag, child_pid);

        // Si falló por falta de privilegios (19 = Chromium/Copilot elevation required, 740 = ERROR_ELEVATION_REQUIRED, 5 = Access Denied), reintentar con UAC
        if let Ok((code, _)) = &res {
            if !crate::is_process_elevated() && (*code == 19 || *code == 740 || *code == 5) {
                return self.run_cancellable_elevated(&exe, &args, cancel_flag, child_pid);
            }
        }
        res
    }

    fn run_cancellable_spawn(
        &self,
        app: &AppHandle,
        job_id: &str,
        program: &str,
        mut cmd: Command,
        cancel_flag: &Arc<AtomicBool>,
        child_pid: &Arc<AtomicU32>,
    ) -> Result<(i32, String), String> {
        let mut child = cmd
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("No se pudo iniciar {program}: {e}"))?;

        let pid = child.id();
        child_pid.store(pid, Ordering::SeqCst);

        let last_line = Arc::new(Mutex::new(String::new()));
        let last_err = Arc::new(Mutex::new(String::new()));
        if let Some(mut stdout) = child.stdout.take() {
            let ll = Arc::clone(&last_line);
            let app_c = app.clone();
            let jid = job_id.to_string();
            thread::spawn(move || {
                let mut buf = [0u8; 1024];
                let mut line_buf = Vec::with_capacity(256);
                while let Ok(n) = stdout.read(&mut buf) {
                    if n == 0 {
                        break;
                    }
                    for &b in &buf[..n] {
                        if b == b'\n' || b == b'\r' {
                            if !line_buf.is_empty() {
                                let text = String::from_utf8_lossy(&line_buf).trim().to_string();
                                line_buf.clear();
                                // Filtrar spinners de un carácter (-, \, |, /)
                                if text.len() > 2 && text.len() <= 140 {
                                    if let Ok(mut g) = ll.lock() {
                                        *g = text.clone();
                                    }
                                    let _ = app_c.emit_to(
                                        "main",
                                        "job-progress-line",
                                        serde_json::json!({ "id": jid, "line": text }),
                                    );
                                }
                            }
                        } else if line_buf.len() < 512 {
                            line_buf.push(b);
                        }
                    }
                }
            });
        }
        // Drenar stderr en hilo separado para evitar deadlock si supera el buffer del pipe
        if let Some(stderr) = child.stderr.take() {
            let le = Arc::clone(&last_err);
            thread::spawn(move || {
                let reader = BufReader::new(stderr);
                for line in reader.lines().flatten() {
                    let trimmed = line.trim();
                    if !trimmed.is_empty() && trimmed.len() <= 180 {
                        if let Ok(mut g) = le.lock() {
                            *g = trimmed.to_string();
                        }
                    }
                }
            });
        }

        loop {
            if cancel_flag.load(Ordering::SeqCst) {
                kill_pid_tree(pid);
                let _ = child.wait();
                child_pid.store(0, Ordering::SeqCst);
                return Err("CANCELLED".into());
            }
            match child.try_wait() {
                Ok(Some(status)) => {
                    child_pid.store(0, Ordering::SeqCst);
                    let code = status.code().unwrap_or(-1);
                    let out_detail = last_line
                        .lock()
                        .map(|g| g.clone())
                        .unwrap_or_default();
                    let err_detail = last_err
                        .lock()
                        .map(|g| g.clone())
                        .unwrap_or_default();
                    let detail = if !out_detail.is_empty() {
                        out_detail
                    } else {
                        err_detail
                    };
                    return Ok((code, detail));
                }
                Ok(None) => {
                    thread::sleep(Duration::from_millis(200));
                }
                Err(e) => {
                    child_pid.store(0, Ordering::SeqCst);
                    return Err(e.to_string());
                }
            }
        }
    }

    fn execute_task(&self, task: JobTask, app: &AppHandle) {
        let job_id = match &task {
            JobTask::WingetUpgrade { job_id, .. }
            | JobTask::DevUpgrade { job_id, .. }
            | JobTask::AppUninstall { job_id, .. }
            | JobTask::DriverExport { job_id, .. }
            | JobTask::DriverRestore { job_id, .. }
            | JobTask::DriverInstall { job_id, .. } => job_id.clone(),
        };

        let Some((cancel_flag, child_pid)) = self.get_control(&job_id) else {
            return;
        };
        if cancel_flag.load(Ordering::SeqCst) {
            return;
        }

        self.update_job(app, &job_id, |j| {
            j.status = "running".into();
            j.detail = "Ejecutando...".into();
        });

        match task {
            JobTask::WingetUpgrade { package_id, .. } => {
                let args = [
                    "upgrade",
                    "--id",
                    package_id.as_str(),
                    "--exact",
                    "--silent",
                    "--accept-package-agreements",
                    "--accept-source-agreements",
                ];
                match self.run_cancellable_command(
                    app,
                    &job_id,
                    "winget",
                    &args,
                    &cancel_flag,
                    &child_pid,
                ) {
                    Ok((code, _)) if code == 0 || code == 3010 => {
                        let reboot = code == 3010;
                        crate::modules::hooks::invalidate_cache_internal();
                        self.update_job(app, &job_id, |j| {
                            j.status = "completed".into();
                            j.requires_reboot = reboot;
                            j.detail = if reboot {
                                "Actualizado (requiere reiniciar)".into()
                            } else {
                                "Actualizado correctamente".into()
                            };
                            j.finished_at = Some(now_secs());
                        });
                    }
                    Ok((code, detail)) => {
                        self.update_job(app, &job_id, |j| {
                            j.status = "failed".into();
                            j.detail = format!("Error ({code})");
                            j.error = Some(if detail.is_empty() {
                                format!("WinGet devolvió código {code}")
                            } else {
                                detail
                            });
                            j.finished_at = Some(now_secs());
                        });
                    }
                    Err(e) if e == "CANCELLED" => {}
                    Err(e) => {
                        self.update_job(app, &job_id, |j| {
                            j.status = "failed".into();
                            j.detail = "Error".into();
                            j.error = Some(e);
                            j.finished_at = Some(now_secs());
                        });
                    }
                }
            }
            JobTask::DevUpgrade {
                manager,
                package_name,
                ..
            } => {
                let npm_spec = format!("{package_name}@latest");
                let (prog, args): (&str, Vec<&str>) = match manager.as_str() {
                    "pip" => ("pip", vec!["install", "--upgrade", package_name.as_str()]),
                    "npm" => ("npm.cmd", vec!["install", "-g", npm_spec.as_str()]),
                    "scoop" => ("scoop.cmd", vec!["update", package_name.as_str()]),
                    "choco" => ("choco.exe", vec!["upgrade", package_name.as_str(), "-y"]),
                    _ => {
                        self.update_job(app, &job_id, |j| {
                            j.status = "failed".into();
                            j.error = Some("Gestor no soportado".into());
                            j.finished_at = Some(now_secs());
                        });
                        return;
                    }
                };
                match self.run_cancellable_command(
                    app,
                    &job_id,
                    prog,
                    &args,
                    &cancel_flag,
                    &child_pid,
                ) {
                    Ok((code, _)) if code == 0 || code == 3010 => {
                        let reboot = code == 3010;
                        crate::modules::hooks::invalidate_cache_internal();
                        self.update_job(app, &job_id, |j| {
                            j.status = "completed".into();
                            j.requires_reboot = reboot;
                            j.detail = if reboot {
                                "Actualizado (requiere reiniciar)".into()
                            } else {
                                "Actualizado correctamente".into()
                            };
                            j.finished_at = Some(now_secs());
                        });
                    }
                    Ok((code, detail)) => {
                        self.update_job(app, &job_id, |j| {
                            j.status = "failed".into();
                            j.detail = format!("Error ({code})");
                            j.error = Some(detail);
                            j.finished_at = Some(now_secs());
                        });
                    }
                    Err(e) if e == "CANCELLED" => {}
                    Err(e) => {
                        self.update_job(app, &job_id, |j| {
                            j.status = "failed".into();
                            j.detail = "Error".into();
                            j.error = Some(e);
                            j.finished_at = Some(now_secs());
                        });
                    }
                }
            }
            JobTask::AppUninstall {
                app_type,
                app_id,
                app_name,
                uninstall_string,
                ..
            } => {
                let res = if app_type.eq_ignore_ascii_case("uwp") {
                    let pkg = if !app_id.trim().is_empty() {
                        app_id.trim()
                    } else {
                        uninstall_string.trim()
                    };
                    let escaped = pkg.replace('\'', "''");
                    let ps_cmd = format!("Remove-AppxPackage -Package '{escaped}'");
                    self.run_cancellable_command(
                        app,
                        &job_id,
                        "powershell.exe",
                        &[
                            "-NoProfile",
                            "-NonInteractive",
                            "-WindowStyle",
                            "Hidden",
                            "-Command",
                            &ps_cmd,
                        ],
                        &cancel_flag,
                        &child_pid,
                    )
                } else {
                    self.run_cancellable_raw_cmd(
                        app,
                        &job_id,
                        &uninstall_string,
                        &cancel_flag,
                        &child_pid,
                    )
                };

                match res {
                    Ok((code, _)) if code == 0 || code == 3010 => {
                        let reboot = code == 3010;
                        crate::modules::hooks::invalidate_cache_internal();
                        self.update_job(app, &job_id, |j| {
                            j.status = "completed".into();
                            j.requires_reboot = reboot;
                            j.detail = if reboot {
                                format!("{app_name} desinstalado (requiere reiniciar)")
                            } else {
                                format!("{app_name} desinstalado")
                            };
                            j.finished_at = Some(now_secs());
                        });
                    }
                    Ok((code, detail)) => {
                        let still_installed = !app_type.eq_ignore_ascii_case("uwp")
                            && crate::modules::apps::is_win32_app_still_installed(
                                &uninstall_string,
                                &app_name,
                            );
                        if !app_type.eq_ignore_ascii_case("uwp") && !still_installed {
                            crate::modules::hooks::invalidate_cache_internal();
                            self.update_job(app, &job_id, |j| {
                                j.status = "completed".into();
                                j.detail = format!("{app_name} desinstalado");
                                j.finished_at = Some(now_secs());
                            });
                        } else {
                            self.update_job(app, &job_id, |j| {
                                j.status = "failed".into();
                                j.detail = format!("Código {code}");
                                j.error = Some(if detail.is_empty() {
                                    format!(
                                        "El desinstalador finalizó con código {code} (cancelado o requiere finalizar manualmente)."
                                    )
                                } else {
                                    detail
                                });
                                j.finished_at = Some(now_secs());
                            });
                        }
                    }
                    Err(e) if e == "CANCELLED" => {}
                    Err(e) => {
                        self.update_job(app, &job_id, |j| {
                            j.status = "failed".into();
                            j.detail = "Error".into();
                            j.error = Some(e);
                            j.finished_at = Some(now_secs());
                        });
                    }
                }
            }
            JobTask::DriverExport { dest_dir, .. } => {
                if let Err(e) = std::fs::create_dir_all(&dest_dir) {
                    self.update_job(app, &job_id, |j| {
                        j.status = "failed".into();
                        j.error = Some(e.to_string());
                        j.finished_at = Some(now_secs());
                    });
                    return;
                }
                match self.run_cancellable_command(
                    app,
                    &job_id,
                    "pnputil.exe",
                    &["/export-driver", "*", dest_dir.as_str()],
                    &cancel_flag,
                    &child_pid,
                ) {
                    Ok((0, _)) => {
                        self.update_job(app, &job_id, |j| {
                            j.status = "completed".into();
                            j.detail = format!("Exportado en {dest_dir}");
                            j.finished_at = Some(now_secs());
                        });
                    }
                    Ok((code, detail)) => {
                        self.update_job(app, &job_id, |j| {
                            j.status = "failed".into();
                            j.detail = format!("Error ({code})");
                            j.error = Some(detail);
                            j.finished_at = Some(now_secs());
                        });
                    }
                    Err(e) if e == "CANCELLED" => {}
                    Err(e) => {
                        self.update_job(app, &job_id, |j| {
                            j.status = "failed".into();
                            j.error = Some(e);
                            j.finished_at = Some(now_secs());
                        });
                    }
                }
            }
            JobTask::DriverRestore { source_dir, .. } => {
                let pattern = format!(r"{}\*.inf", source_dir.trim_end_matches(['\\', '/']));
                match self.run_cancellable_command(
                    app,
                    &job_id,
                    "pnputil.exe",
                    &["/add-driver", pattern.as_str(), "/subdirs", "/install"],
                    &cancel_flag,
                    &child_pid,
                ) {
                    Ok((code, _)) if code == 0 || code == 3010 => {
                        let reboot = code == 3010;
                        self.update_job(app, &job_id, |j| {
                            j.status = "completed".into();
                            j.requires_reboot = reboot;
                            j.detail = if reboot {
                                "Restaurado (requiere reiniciar)".into()
                            } else {
                                "Controladores restaurados".into()
                            };
                            j.finished_at = Some(now_secs());
                        });
                    }
                    Ok((code, detail)) => {
                        self.update_job(app, &job_id, |j| {
                            j.status = "failed".into();
                            j.detail = format!("Error ({code})");
                            j.error = Some(detail);
                            j.finished_at = Some(now_secs());
                        });
                    }
                    Err(e) if e == "CANCELLED" => {}
                    Err(e) => {
                        self.update_job(app, &job_id, |j| {
                            j.status = "failed".into();
                            j.error = Some(e);
                            j.finished_at = Some(now_secs());
                        });
                    }
                }
            }
            JobTask::DriverInstall {
                update_ids,
                create_restore_point,
                ..
            } => {
                if create_restore_point {
                    self.update_job(app, &job_id, |j| {
                        j.detail = "Creando punto de restauración...".into();
                    });
                    if let Err(e) = crate::modules::privacy::create_restore_point_sync() {
                        self.update_job(app, &job_id, |j| {
                            j.status = "failed".into();
                            j.detail = "Error en punto de restauración".into();
                            j.error = Some(e);
                            j.finished_at = Some(now_secs());
                        });
                        return;
                    }
                }
                if cancel_flag.load(Ordering::SeqCst) {
                    return;
                }
                self.update_job(app, &job_id, |j| {
                    j.detail = "Descargando e instalando vía Windows Update...".into();
                });

                let safe_ids: Vec<String> = update_ids
                    .into_iter()
                    .filter(|id| {
                        !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
                    })
                    .collect();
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
    if ($targetIds -contains [string]$u.Identity.UpdateID) {{ [void]$toInstall.Add($u) }}
}}
if ($toInstall.Count -eq 0) {{ Write-Output 'NONE'; exit 0 }}
$downloader = $session.CreateUpdateDownloader()
$downloader.Updates = $toInstall
[void]$downloader.Download()
$installer = $session.CreateUpdateInstaller()
$installer.Updates = $toInstall
$installRes = $installer.Install()
$ok = 0; $fail = 0
for ($i = 0; $i -lt $toInstall.Count; $i++) {{
    if ($installRes.GetUpdateResult($i).ResultCode -eq 2) {{ $ok++ }} else {{ $fail++ }}
}}
Write-Output ("RESULT|" + $ok + "|" + $fail + "|" + [bool]$installRes.RebootRequired)
"#
                );

                match self.run_cancellable_command(
                    app,
                    &job_id,
                    "powershell.exe",
                    &[
                        "-NoProfile",
                        "-NonInteractive",
                        "-WindowStyle",
                        "Hidden",
                        "-Command",
                        &script,
                    ],
                    &cancel_flag,
                    &child_pid,
                ) {
                    Ok((0, detail)) => {
                        let reboot = detail.to_lowercase().ends_with("true");
                        if !detail.starts_with("RESULT|0|") {
                            crate::modules::drivers::mark_drivers_installed(&safe_ids);
                        }
                        self.update_job(app, &job_id, |j| {
                            j.status = "completed".into();
                            j.requires_reboot = reboot;
                            j.detail = if reboot {
                                "Controladores instalados (requiere reiniciar para ocultar pendientes)".into()
                            } else {
                                "Controladores instalados correctamente".into()
                            };
                            j.finished_at = Some(now_secs());
                        });
                    }
                    Ok((code, detail)) => {
                        self.update_job(app, &job_id, |j| {
                            j.status = "failed".into();
                            j.detail = format!("Error ({code})");
                            j.error = Some(detail);
                            j.finished_at = Some(now_secs());
                        });
                    }
                    Err(e) if e == "CANCELLED" => {}
                    Err(e) => {
                        self.update_job(app, &job_id, |j| {
                            j.status = "failed".into();
                            j.error = Some(e);
                            j.finished_at = Some(now_secs());
                        });
                    }
                }
            }
        }
    }
}

#[tauri::command]
pub fn get_jobs_snapshot(state: State<'_, AppState>) -> Result<JobsSnapshot, String> {
    Ok(state.jobs.snapshot())
}

#[tauri::command]
pub async fn cancel_job(
    app: AppHandle,
    state: State<'_, AppState>,
    job_id: String,
) -> Result<bool, String> {
    let jobs = state.jobs.clone();
    tauri::async_runtime::spawn_blocking(move || jobs.cancel_job(&app, &job_id))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cancel_all_jobs(app: AppHandle, state: State<'_, AppState>) -> Result<u32, String> {
    let jobs = state.jobs.clone();
    tauri::async_runtime::spawn_blocking(move || jobs.cancel_all(&app))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn clear_finished_jobs(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.jobs.clear_finished(&app);
    Ok(())
}

#[tauri::command]
pub fn force_quit_app(app: AppHandle, state: State<'_, AppState>) {
    state.jobs.cancel_all(&app);
    app.exit(0);
}
