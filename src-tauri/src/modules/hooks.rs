use crate::state::{AppState, KeyboardMapping};
use once_cell::sync::OnceCell;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::Arc;
use std::thread;
use tauri::{AppHandle, Emitter, Manager, State};
use walkdir::WalkDir;
use windows::core::PCWSTR;
use windows::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP,
    VK_CONTROL, VK_F1, VK_F12, VK_LWIN, VK_MEDIA_NEXT_TRACK, VK_MEDIA_PLAY_PAUSE,
    VK_MEDIA_PREV_TRACK, VK_MENU, VK_RWIN, VK_S, VK_SHIFT, VK_SNAPSHOT, VK_VOLUME_DOWN,
    VK_VOLUME_MUTE, VK_VOLUME_UP,
};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DispatchMessageW, GetMessageW, SetWindowsHookExW, TranslateMessage,
    UnhookWindowsHookEx, KBDLLHOOKSTRUCT, LLKHF_INJECTED, MSG, SW_SHOWNORMAL, WH_KEYBOARD_LL,
    WM_KEYDOWN, WM_KEYUP, WM_SYSKEYDOWN, WM_SYSKEYUP,
};

const ACTION_NONE: u8 = 0;
const ACTION_BRIGHTNESS_DOWN: u8 = 1;
const ACTION_BRIGHTNESS_UP: u8 = 2;
const ACTION_MUTE: u8 = 3;
const ACTION_VOL_DOWN: u8 = 4;
const ACTION_VOL_UP: u8 = 5;
const ACTION_PREV: u8 = 6;
const ACTION_PLAY_PAUSE: u8 = 7;
const ACTION_NEXT: u8 = 8;
const ACTION_SCREENSHOT: u8 = 9;
const ACTION_SEARCH: u8 = 10;

// Estado estático lock-free para el callback WH_KEYBOARD_LL (cero asignaciones de heap)
static HOOK_RUNNING: AtomicBool = AtomicBool::new(false);
static LAUNCHER_PENDING: AtomicBool = AtomicBool::new(false);
static WIN_DOWN: AtomicBool = AtomicBool::new(false);
static WIN_COMBO_USED: AtomicBool = AtomicBool::new(false);
static HOOK_STARTED: AtomicBool = AtomicBool::new(false);

static LAUNCHER_FLAG: OnceCell<Arc<AtomicBool>> = OnceCell::new();
static FN_REMAP_FLAG: OnceCell<Arc<AtomicBool>> = OnceCell::new();
static DISPATCHER_THREAD: OnceCell<thread::Thread> = OnceCell::new();

// Mapeo predeterminado F1..F12 sincronizado con AppConfig::default()
static FN_ACTIONS: [AtomicU8; 12] = [
    AtomicU8::new(ACTION_BRIGHTNESS_DOWN), // F1
    AtomicU8::new(ACTION_BRIGHTNESS_UP),   // F2
    AtomicU8::new(ACTION_SEARCH),          // F3
    AtomicU8::new(ACTION_SCREENSHOT),      // F4
    AtomicU8::new(ACTION_NONE),            // F5
    AtomicU8::new(ACTION_NONE),            // F6
    AtomicU8::new(ACTION_PREV),            // F7
    AtomicU8::new(ACTION_PLAY_PAUSE),      // F8
    AtomicU8::new(ACTION_NEXT),            // F9
    AtomicU8::new(ACTION_MUTE),            // F10
    AtomicU8::new(ACTION_VOL_DOWN),        // F11
    AtomicU8::new(ACTION_VOL_UP),          // F12
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LauncherAppItem {
    pub name: String,
    pub lnk_path: String,
    pub target_category: String,
    pub hidden: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HooksStatus {
    pub hook_running: bool,
    pub launcher_hook_enabled: bool,
    pub fn_remap_enabled: bool,
}

fn action_to_code(action: &str) -> u8 {
    match action {
        "brightness_down" => ACTION_BRIGHTNESS_DOWN,
        "brightness_up" => ACTION_BRIGHTNESS_UP,
        "mute" => ACTION_MUTE,
        "vol_down" => ACTION_VOL_DOWN,
        "vol_up" => ACTION_VOL_UP,
        "prev" => ACTION_PREV,
        "play_pause" => ACTION_PLAY_PAUSE,
        "next" => ACTION_NEXT,
        "screenshot" => ACTION_SCREENSHOT,
        "search" => ACTION_SEARCH,
        _ => ACTION_NONE,
    }
}

fn sync_fn_mappings(mappings: &[KeyboardMapping]) {
    for item in mappings {
        if let Some(num_str) = item.fkey.strip_prefix('F') {
            if let Ok(idx) = num_str.parse::<usize>() {
                if (1..=12).contains(&idx) {
                    let code = if item.enabled {
                        action_to_code(&item.action)
                    } else {
                        ACTION_NONE
                    };
                    FN_ACTIONS[idx - 1].store(code, Ordering::Relaxed);
                }
            }
        }
    }
}

#[inline(always)]
fn is_key_down(vk: u16) -> bool {
    unsafe { (GetAsyncKeyState(vk as i32) as u16 & 0x8000) != 0 }
}

#[inline(always)]
fn any_modifier_down() -> bool {
    is_key_down(VK_CONTROL.0)
        || is_key_down(VK_MENU.0)
        || is_key_down(VK_SHIFT.0)
        || is_key_down(VK_LWIN.0)
        || is_key_down(VK_RWIN.0)
}

#[inline(always)]
fn make_key_input(vk: u16, key_up: bool) -> INPUT {
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: windows::Win32::UI::Input::KeyboardAndMouse::VIRTUAL_KEY(vk),
                wScan: 0,
                dwFlags: if key_up {
                    KEYEVENTF_KEYUP
                } else {
                    Default::default()
                },
                time: 0,
                dwExtraInfo: 0,
            },
        },
    }
}

#[inline(always)]
fn send_tap(vk: u16) {
    let inputs = [make_key_input(vk, false), make_key_input(vk, true)];
    unsafe {
        let _ = SendInput(&inputs, core::mem::size_of::<INPUT>() as i32);
    }
}

#[inline(always)]
fn send_combo(mod_vk: u16, key_vk: u16) {
    let inputs = [
        make_key_input(mod_vk, false),
        make_key_input(key_vk, false),
        make_key_input(key_vk, true),
        make_key_input(mod_vk, true),
    ];
    unsafe {
        let _ = SendInput(&inputs, core::mem::size_of::<INPUT>() as i32);
    }
}

#[inline(always)]
fn execute_fn_action(code: u8) -> bool {
    match code {
        ACTION_MUTE => {
            send_tap(VK_VOLUME_MUTE.0);
            true
        }
        ACTION_VOL_DOWN => {
            send_tap(VK_VOLUME_DOWN.0);
            true
        }
        ACTION_VOL_UP => {
            send_tap(VK_VOLUME_UP.0);
            true
        }
        ACTION_PREV => {
            send_tap(VK_MEDIA_PREV_TRACK.0);
            true
        }
        ACTION_PLAY_PAUSE => {
            send_tap(VK_MEDIA_PLAY_PAUSE.0);
            true
        }
        ACTION_NEXT => {
            send_tap(VK_MEDIA_NEXT_TRACK.0);
            true
        }
        ACTION_SCREENSHOT => {
            send_tap(VK_SNAPSHOT.0);
            true
        }
        ACTION_SEARCH => {
            send_combo(VK_LWIN.0, VK_S.0);
            true
        }
        ACTION_BRIGHTNESS_DOWN | ACTION_BRIGHTNESS_UP => {
            // Reservado para control futuro sin asignaciones en hook
            false
        }
        _ => false,
    }
}

unsafe extern "system" fn low_level_keyboard_proc(
    n_code: i32,
    w_param: WPARAM,
    l_param: LPARAM,
) -> LRESULT {
    if n_code >= 0 && l_param.0 != 0 {
        let kb = &*(l_param.0 as *const KBDLLHOOKSTRUCT);

        // Ignorar eventos inyectados por SendInput para evitar recursión
        if (kb.flags.0 & LLKHF_INJECTED.0) != 0 {
            return CallNextHookEx(None, n_code, w_param, l_param);
        }

        let msg = w_param.0 as u32;
        let is_down = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
        let is_up = msg == WM_KEYUP || msg == WM_SYSKEYUP;
        let vk = kb.vkCode as u16;

        let launcher_on = LAUNCHER_FLAG
            .get()
            .map(|f| f.load(Ordering::Relaxed))
            .unwrap_or(false);

        // 1. Interceptación de tecla Windows solo cuando se pulsa y suelta sola
        if vk == VK_LWIN.0 || vk == VK_RWIN.0 {
            if is_down {
                WIN_DOWN.store(true, Ordering::Relaxed);
                WIN_COMBO_USED.store(false, Ordering::Relaxed);
            } else if is_up {
                let was_down = WIN_DOWN.swap(false, Ordering::Relaxed);
                let combo_used = WIN_COMBO_USED.swap(false, Ordering::Relaxed);
                if launcher_on && was_down && !combo_used {
                    // Tecla fantasma 0xE8 para evitar abrir el menú Inicio de Windows
                    send_tap(0xE8);
                    LAUNCHER_PENDING.store(true, Ordering::Release);
                    if let Some(t) = DISPATCHER_THREAD.get() {
                        t.unpark();
                    }
                }
            }
            return CallNextHookEx(None, n_code, w_param, l_param);
        }

        // Si cualquier otra tecla se pulsa con Win abajo, es una combinación (Win+E, Win+R, etc.)
        if is_down && WIN_DOWN.load(Ordering::Relaxed) {
            WIN_COMBO_USED.store(true, Ordering::Relaxed);
        }

        // 2. Remapeo de F1..F12 sin modificadores
        let fn_on = FN_REMAP_FLAG
            .get()
            .map(|f| f.load(Ordering::Relaxed))
            .unwrap_or(false);

        if fn_on && (VK_F1.0..=VK_F12.0).contains(&vk) && !any_modifier_down() {
            let idx = (vk - VK_F1.0) as usize;
            let code = FN_ACTIONS[idx].load(Ordering::Relaxed);
            if code != ACTION_NONE && code != ACTION_BRIGHTNESS_DOWN && code != ACTION_BRIGHTNESS_UP
            {
                if is_down {
                    let _ = execute_fn_action(code);
                }
                if is_down || is_up {
                    return LRESULT(1);
                }
            }
        }
    }

    CallNextHookEx(None, n_code, w_param, l_param)
}

pub fn start_keyboard_hook_thread(
    app_handle: AppHandle,
    launcher_enabled: Arc<AtomicBool>,
    fn_remap_enabled: Arc<AtomicBool>,
) {
    if HOOK_STARTED.swap(true, Ordering::SeqCst) {
        return;
    }

    let _ = LAUNCHER_FLAG.set(launcher_enabled);
    let _ = FN_REMAP_FLAG.set(fn_remap_enabled);

    // Hilo despachador ultra-ligero (0% CPU en espera vía thread::park)
    let dispatch_handle = app_handle.clone();
    let _ = thread::Builder::new()
        .name("pulcro-hook-dispatcher".into())
        .spawn(move || {
            let _ = DISPATCHER_THREAD.set(thread::current());
            loop {
                thread::park();
                if LAUNCHER_PENDING.swap(false, Ordering::AcqRel) {
                    if let Some(win) = dispatch_handle.get_webview_window("main") {
                        let _ = win.show();
                        let _ = win.unminimize();
                        let _ = win.set_focus();
                    }
                    let _ = dispatch_handle.emit("open-launcher", ());
                }
            }
        });

    // Hilo dedicado para WH_KEYBOARD_LL con bucle de mensajes Win32
    let _ = thread::Builder::new()
        .name("pulcro-keyboard-hook".into())
        .spawn(move || unsafe {
            let h_mod = GetModuleHandleW(None).unwrap_or_default();
            let hook = match SetWindowsHookExW(
                WH_KEYBOARD_LL,
                Some(low_level_keyboard_proc),
                h_mod,
                0,
            ) {
                Ok(h) => h,
                Err(_) => {
                    HOOK_RUNNING.store(false, Ordering::Relaxed);
                    return;
                }
            };

            HOOK_RUNNING.store(true, Ordering::Relaxed);
            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }

            let _ = UnhookWindowsHookEx(hook);
            HOOK_RUNNING.store(false, Ordering::Relaxed);
        });
}

#[tauri::command]
pub fn get_hooks_status(state: State<'_, AppState>) -> Result<HooksStatus, String> {
    if let Ok(cfg) = state.config.lock() {
        sync_fn_mappings(&cfg.keyboard_mappings);
    }
    Ok(HooksStatus {
        hook_running: HOOK_RUNNING.load(Ordering::Relaxed),
        launcher_hook_enabled: state.launcher_hook_enabled.load(Ordering::Relaxed),
        fn_remap_enabled: state.fn_remap_enabled.load(Ordering::Relaxed),
    })
}

#[tauri::command]
pub fn set_launcher_hook(state: State<'_, AppState>, enabled: bool) -> Result<(), String> {
    state.launcher_hook_enabled.store(enabled, Ordering::Relaxed);
    if let Ok(mut cfg) = state.config.lock() {
        cfg.launcher_hook_enabled = enabled;
        let _ = crate::state::save_config_to_disk(&cfg);
    }
    Ok(())
}

#[tauri::command]
pub fn set_fn_remap(state: State<'_, AppState>, enabled: bool) -> Result<(), String> {
    state.fn_remap_enabled.store(enabled, Ordering::Relaxed);
    if let Ok(mut cfg) = state.config.lock() {
        cfg.fn_remap_enabled = enabled;
        sync_fn_mappings(&cfg.keyboard_mappings);
        let _ = crate::state::save_config_to_disk(&cfg);
    }
    Ok(())
}

fn categorize_shortcut(path: &Path, root: &Path) -> String {
    if let Ok(rel) = path.strip_prefix(root) {
        let mut components = rel.components();
        if let Some(first) = components.next() {
            if components.next().is_some() {
                return first.as_os_str().to_string_lossy().to_string();
            }
        }
    }
    "General".to_string()
}

#[tauri::command]
pub fn list_launcher_apps(state: State<'_, AppState>) -> Result<Vec<LauncherAppItem>, String> {
    let hidden_set: HashSet<String> = state
        .config
        .lock()
        .map(|cfg| cfg.hidden_apps.iter().cloned().collect())
        .unwrap_or_default();

    let mut roots: Vec<String> = Vec::new();
    if let Ok(pd) = std::env::var("PROGRAMDATA") {
        roots.push(format!(r"{}\Microsoft\Windows\Start Menu\Programs", pd));
    }
    if let Ok(ad) = std::env::var("APPDATA") {
        roots.push(format!(r"{}\Microsoft\Windows\Start Menu\Programs", ad));
    }

    let mut seen_names: HashSet<String> = HashSet::new();
    let mut items: Vec<LauncherAppItem> = Vec::new();

    for root_str in roots {
        let root_path = Path::new(&root_str);
        if !root_path.exists() {
            continue;
        }
        for entry in WalkDir::new(root_path).into_iter().filter_map(|e| e.ok()) {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let is_lnk = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("lnk"))
                .unwrap_or(false);
            if !is_lnk {
                continue;
            }
            let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            let lower = stem.to_lowercase();
            // Filtrar accesos directos de desinstalación y ayuda para un Launchpad limpio
            if lower.contains("uninstall")
                || lower.contains("desinstalar")
                || lower.contains("readme")
                || lower.contains("release notes")
            {
                continue;
            }
            if !seen_names.insert(lower) {
                continue;
            }

            let lnk_path = path.to_string_lossy().to_string();
            let hidden = hidden_set.contains(&lnk_path) || hidden_set.contains(stem);
            let target_category = categorize_shortcut(path, root_path);

            items.push(LauncherAppItem {
                name: stem.to_string(),
                lnk_path,
                target_category,
                hidden,
            });
        }
    }

    items.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(items)
}

#[tauri::command]
pub fn launch_shortcut(lnk_path: String, as_admin: bool) -> Result<(), String> {
    let verb = if as_admin { "runas\0" } else { "open\0" };
    let verb_w: Vec<u16> = verb.encode_utf16().collect();
    let target_w: Vec<u16> = format!("{}\0", lnk_path).encode_utf16().collect();

    unsafe {
        let res = ShellExecuteW(
            None,
            PCWSTR(verb_w.as_ptr()),
            PCWSTR(target_w.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        );
        if (res.0 as isize) <= 32 {
            return Err(format!(
                "No se pudo abrir el acceso directo (código {})",
                res.0 as isize
            ));
        }
    }
    Ok(())
}
