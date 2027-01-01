use crate::state::{AppState, KeyboardMapping};
use flate2::write::ZlibEncoder;
use flate2::Compression;
use once_cell::sync::OnceCell;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::io::Write;
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicU8, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, Position, State};
use walkdir::WalkDir;
use windows::core::{Interface, PCWSTR};
use windows::Win32::Foundation::{LPARAM, LRESULT, S_FALSE, S_OK, WPARAM};
use windows::Win32::Graphics::Gdi::{
    CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, GetObjectW, BITMAP, BITMAPINFO,
    BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HGDIOBJ,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoUninitialize, IPersistFile, CLSCTX_INPROC_SERVER,
    COINIT_APARTMENTTHREADED, STGM_READ,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::SystemInformation::GetTickCount64;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP,
    VK_CONTROL, VK_F1, VK_F12, VK_LWIN, VK_MEDIA_NEXT_TRACK, VK_MEDIA_PLAY_PAUSE,
    VK_MEDIA_PREV_TRACK, VK_MENU, VK_RWIN, VK_S, VK_SHIFT, VK_SNAPSHOT, VK_VOLUME_DOWN,
    VK_VOLUME_MUTE, VK_VOLUME_UP,
};
use windows::Win32::UI::Shell::{
    IShellLinkW, SHGetFileInfoW, ShellExecuteW, ShellLink, SHFILEINFOW, SHGFI_ICON,
    SHGFI_LARGEICON, SLGP_RAWPATH,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DestroyIcon, DispatchMessageW, GetIconInfo, GetMessageW, PrivateExtractIconsW,
    SetWindowsHookExW, TranslateMessage, UnhookWindowsHookEx, HICON, ICONINFO, KBDLLHOOKSTRUCT,
    LLKHF_INJECTED, MSG, SW_SHOWNORMAL, WH_KEYBOARD_LL, WM_KEYDOWN, WM_KEYUP, WM_SYSKEYDOWN,
    WM_SYSKEYUP,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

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
static APPS_CACHE: OnceCell<Mutex<Option<Vec<LauncherAppItem>>>> = OnceCell::new();
static LAST_HIDE_MS: AtomicU64 = AtomicU64::new(0);

pub fn note_launchpad_hidden() {
    let now = unsafe { GetTickCount64() };
    LAST_HIDE_MS.store(now, Ordering::Relaxed);
}

pub fn invalidate_cache_internal() {
    if let Some(cache) = APPS_CACHE.get() {
        if let Ok(mut guard) = cache.lock() {
            *guard = None;
        }
    }
}

pub fn apply_launchpad_vibrancy_internal(win: &tauri::WebviewWindow, acrylic: bool) {
    if acrylic {
        let _ = window_vibrancy::apply_acrylic(win, Some((18, 22, 32, 175)));
    } else {
        let _ = window_vibrancy::clear_acrylic(win);
    }
}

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
    pub icon_data_url: Option<String>,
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
        ACTION_BRIGHTNESS_DOWN | ACTION_BRIGHTNESS_UP => false,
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

        if vk == VK_LWIN.0 || vk == VK_RWIN.0 {
            if is_down {
                WIN_DOWN.store(true, Ordering::Relaxed);
                WIN_COMBO_USED.store(false, Ordering::Relaxed);
            } else if is_up {
                let was_down = WIN_DOWN.swap(false, Ordering::Relaxed);
                let combo_used = WIN_COMBO_USED.swap(false, Ordering::Relaxed);
                if launcher_on && was_down && !combo_used {
                    send_tap(0xE8);
                    LAUNCHER_PENDING.store(true, Ordering::Release);
                    if let Some(t) = DISPATCHER_THREAD.get() {
                        t.unpark();
                    }
                }
            }
            return CallNextHookEx(None, n_code, w_param, l_param);
        }

        if is_down && WIN_DOWN.load(Ordering::Relaxed) {
            WIN_COMBO_USED.store(true, Ordering::Relaxed);
        }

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

fn center_on_active_monitor(app: &AppHandle, win: &tauri::WebviewWindow) {
    if let (Ok(cursor), Ok(monitors), Ok(win_size)) = (
        app.cursor_position(),
        win.available_monitors(),
        win.outer_size(),
    ) {
        let cx = cursor.x as i32;
        let cy = cursor.y as i32;
        for m in monitors {
            let pos = m.position();
            let size = m.size();
            let right = pos.x + size.width as i32;
            let bottom = pos.y + size.height as i32;
            if cx >= pos.x && cx < right && cy >= pos.y && cy < bottom {
                let work = m.work_area();
                let x = work.position.x + ((work.size.width as i32 - win_size.width as i32) / 2);
                let margin_bottom = (20.0 * m.scale_factor()).round() as i32;
                let y_above_taskbar =
                    work.position.y + work.size.height as i32 - win_size.height as i32 - margin_bottom;
                let y = y_above_taskbar.max(work.position.y + 16);
                let _ = win.set_position(Position::Physical(PhysicalPosition { x, y }));
                return;
            }
        }
    }
    let _ = win.center();
}

fn toggle_launchpad_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("launchpad") {
        let is_visible = win.is_visible().unwrap_or(false);
        let is_focused = win.is_focused().unwrap_or(false);
        let now = unsafe { GetTickCount64() };
        let recently_hidden = now.saturating_sub(LAST_HIDE_MS.load(Ordering::Relaxed)) < 250;

        if is_visible && is_focused {
            let _ = win.hide();
        } else if !recently_hidden {
            let acrylic = app
                .try_state::<AppState>()
                .and_then(|st| st.config.lock().ok().map(|cfg| cfg.launchpad_acrylic));
            if let Some(acrylic) = acrylic {
                apply_launchpad_vibrancy_internal(&win, acrylic);
            }
            center_on_active_monitor(app, &win);
            let _ = win.show();
            let _ = win.set_focus();
            let _ = app.emit("launchpad-opened", ());
        }
    } else if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
        let _ = app.emit("open-launcher", ());
    }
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

    let dispatch_handle = app_handle.clone();
    let _ = thread::Builder::new()
        .name("pulcro-hook-dispatcher".into())
        .spawn(move || {
            let _ = DISPATCHER_THREAD.set(thread::current());
            loop {
                thread::park();
                if LAUNCHER_PENDING.swap(false, Ordering::AcqRel) {
                    toggle_launchpad_window(&dispatch_handle);
                }
            }
        });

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

// --- Codificación ligera PNG (zlib comprimido) + Base64 para iconos ---

fn crc32(data: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &b in data {
        crc ^= b as u32;
        for _ in 0..8 {
            let mask = (crc & 1).wrapping_neg();
            crc = (crc >> 1) ^ (0xEDB8_8320 & mask);
        }
    }
    !crc
}

fn write_png_chunk(out: &mut Vec<u8>, tag: &[u8; 4], payload: &[u8]) {
    out.extend_from_slice(&(payload.len() as u32).to_be_bytes());
    out.extend_from_slice(tag);
    out.extend_from_slice(payload);
    let mut crc_buf = Vec::with_capacity(4 + payload.len());
    crc_buf.extend_from_slice(tag);
    crc_buf.extend_from_slice(payload);
    out.extend_from_slice(&crc32(&crc_buf).to_be_bytes());
}

fn encode_rgba_to_png(width: u32, height: u32, rgba: &[u8]) -> Vec<u8> {
    let row_bytes = (width as usize) * 4 + 1;
    let mut raw = Vec::with_capacity(row_bytes * (height as usize));
    for y in 0..(height as usize) {
        raw.push(0); // Filter type 0 (None)
        let start = y * (width as usize) * 4;
        raw.extend_from_slice(&rgba[start..start + (width as usize) * 4]);
    }

    let mut encoder = ZlibEncoder::new(Vec::with_capacity(raw.len() / 2), Compression::fast());
    let _ = encoder.write_all(&raw);
    let zlib = encoder.finish().unwrap_or_default();

    let mut png = Vec::with_capacity(zlib.len() + 64);
    png.extend_from_slice(b"\x89PNG\r\n\x1a\n");

    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&width.to_be_bytes());
    ihdr.extend_from_slice(&height.to_be_bytes());
    ihdr.push(8); // bit depth
    ihdr.push(6); // RGBA
    ihdr.push(0);
    ihdr.push(0);
    ihdr.push(0);
    write_png_chunk(&mut png, b"IHDR", &ihdr);
    write_png_chunk(&mut png, b"IDAT", &zlib);
    write_png_chunk(&mut png, b"IEND", &[]);
    png
}

fn base64_encode(data: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        let b0 = chunk[0] as usize;
        let b1 = if chunk.len() > 1 { chunk[1] as usize } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as usize } else { 0 };
        out.push(TABLE[b0 >> 2] as char);
        out.push(TABLE[((b0 & 0x03) << 4) | (b1 >> 4)] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((b1 & 0x0F) << 2) | (b2 >> 6)] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[b2 & 0x3F] as char
        } else {
            '='
        });
    }
    out
}

pub(crate) fn expand_env_vars(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        if let Some(end) = after.find('%') {
            let var_name = &after[..end];
            if let Ok(val) = std::env::var(var_name) {
                out.push_str(&val);
            } else {
                out.push('%');
                out.push_str(var_name);
                out.push('%');
            }
            rest = &after[end + 1..];
        } else {
            out.push('%');
            rest = after;
            break;
        }
    }
    out.push_str(rest);
    out
}

fn wide_buf_to_string(buf: &[u16]) -> String {
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..end]).trim().to_string()
}

unsafe fn hicon_to_png_data_url(hicon: HICON) -> Option<String> {
    if hicon.is_invalid() {
        return None;
    }
    let mut icon_info = ICONINFO::default();
    if GetIconInfo(hicon, &mut icon_info).is_err() {
        return None;
    }

    let result = (|| {
        if icon_info.hbmColor.is_invalid() {
            return None;
        }
        let mut bmp = BITMAP::default();
        if GetObjectW(
            HGDIOBJ(icon_info.hbmColor.0),
            std::mem::size_of::<BITMAP>() as i32,
            Some(&mut bmp as *mut _ as *mut _),
        ) == 0
        {
            return None;
        }

        let w = bmp.bmWidth;
        let h = bmp.bmHeight;
        if w <= 0 || h <= 0 || w > 128 || h > 128 {
            return None;
        }

        let hdc = CreateCompatibleDC(None);
        if hdc.is_invalid() {
            return None;
        }

        let mut bmi = BITMAPINFO::default();
        bmi.bmiHeader = BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: w,
            biHeight: -h, // top-down
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        };

        let mut pixels = vec![0u8; (w as usize) * (h as usize) * 4];
        let lines = GetDIBits(
            hdc,
            icon_info.hbmColor,
            0,
            h as u32,
            Some(pixels.as_mut_ptr() as *mut _),
            &mut bmi,
            DIB_RGB_COLORS,
        );
        if lines == 0 {
            let _ = DeleteDC(hdc);
            return None;
        }

        let mut has_alpha = false;
        for px in pixels.chunks_exact_mut(4) {
            px.swap(0, 2); // BGRA -> RGBA
            if px[3] != 0 {
                has_alpha = true;
            }
        }
        if !has_alpha {
            if !icon_info.hbmMask.is_invalid() {
                let mut mask_pixels = vec![0u8; (w as usize) * (h as usize) * 4];
                let mask_lines = GetDIBits(
                    hdc,
                    icon_info.hbmMask,
                    0,
                    h as u32,
                    Some(mask_pixels.as_mut_ptr() as *mut _),
                    &mut bmi,
                    DIB_RGB_COLORS,
                );
                if mask_lines != 0 {
                    for (px, m) in pixels.chunks_exact_mut(4).zip(mask_pixels.chunks_exact(4)) {
                        px[3] = if m[0] == 0 { 255 } else { 0 };
                    }
                } else {
                    for px in pixels.chunks_exact_mut(4) {
                        if px[0] != 0 || px[1] != 0 || px[2] != 0 {
                            px[3] = 255;
                        }
                    }
                }
            } else {
                for px in pixels.chunks_exact_mut(4) {
                    if px[0] != 0 || px[1] != 0 || px[2] != 0 {
                        px[3] = 255;
                    }
                }
            }
        }
        let _ = DeleteDC(hdc);

        let png = encode_rgba_to_png(w as u32, h as u32, &pixels);
        Some(format!("data:image/png;base64,{}", base64_encode(&png)))
    })();

    if !icon_info.hbmColor.is_invalid() {
        let _ = DeleteObject(HGDIOBJ(icon_info.hbmColor.0));
    }
    if !icon_info.hbmMask.is_invalid() {
        let _ = DeleteObject(HGDIOBJ(icon_info.hbmMask.0));
    }
    result
}

pub(crate) fn png_file_to_data_url(path: &Path) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() == 0 || meta.len() > 262_144 {
        return None;
    }
    let bytes = std::fs::read(path).ok()?;
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return None;
    }
    Some(format!("data:image/png;base64,{}", base64_encode(&bytes)))
}

pub(crate) fn extract_icon_from_spec(spec: &str, size: i32) -> Option<String> {
    let trimmed = spec.trim();
    if trimmed.is_empty() {
        return None;
    }
    let (raw_path, icon_idx) = if let Some((left, right)) = trimmed.rsplit_once(',') {
        if let Ok(idx) = right.trim().parse::<i32>() {
            (left.trim(), idx)
        } else {
            (trimmed, 0)
        }
    } else {
        (trimmed, 0)
    };
    let clean_path = expand_env_vars(raw_path.trim_matches('"').trim());
    if clean_path.is_empty() || !Path::new(&clean_path).exists() {
        return None;
    }

    let mut sz_file = [0u16; 260];
    let src_w: Vec<u16> = clean_path.encode_utf16().collect();
    let copy_len = src_w.len().min(259);
    sz_file[..copy_len].copy_from_slice(&src_w[..copy_len]);

    unsafe {
        let mut hicons = [HICON::default(); 1];
        let count = PrivateExtractIconsW(
            &sz_file,
            icon_idx,
            size,
            size,
            Some(&mut hicons),
            None,
            0,
        );
        if count > 0 && !hicons[0].is_invalid() {
            let png = hicon_to_png_data_url(hicons[0]);
            let _ = DestroyIcon(hicons[0]);
            if png.is_some() {
                return png;
            }
        }

        let path_w: Vec<u16> = format!("{clean_path}\0").encode_utf16().collect();
        let mut sfi = SHFILEINFOW::default();
        let res = SHGetFileInfoW(
            PCWSTR(path_w.as_ptr()),
            Default::default(),
            Some(&mut sfi),
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | SHGFI_LARGEICON,
        );
        if res != 0 && !sfi.hIcon.is_invalid() {
            let png = hicon_to_png_data_url(sfi.hIcon);
            let _ = DestroyIcon(sfi.hIcon);
            return png;
        }
    }
    None
}

/// Resuelve el destino del .lnk con IShellLinkW y extrae un icono limpio (64x64) sin flecha de acceso directo.
/// Usa SHGetFileInfoW únicamente como fallback para accesos especiales sin archivo ejecutable directo.
pub(crate) fn extract_shortcut_icon_data_url(lnk_path: &str) -> Option<String> {
    let lnk_w: Vec<u16> = format!("{}\0", lnk_path).encode_utf16().collect();
    unsafe {
        // 1. Intentar resolver destino/icono con IShellLinkW + PrivateExtractIconsW (sin flecha de acceso directo)
        if let Ok(shell_link) =
            CoCreateInstance::<_, IShellLinkW>(&ShellLink, None, CLSCTX_INPROC_SERVER)
        {
            if let Ok(persist) = shell_link.cast::<IPersistFile>() {
                if persist.Load(PCWSTR(lnk_w.as_ptr()), STGM_READ).is_ok() {
                    let mut icon_buf = [0u16; 260];
                    let mut icon_idx: i32 = 0;
                    let _ = shell_link.GetIconLocation(&mut icon_buf, &mut icon_idx);
                    let mut icon_src = expand_env_vars(&wide_buf_to_string(&icon_buf));

                    if icon_src.is_empty() || !Path::new(&icon_src).exists() {
                        let mut target_buf = [0u16; 260];
                        if shell_link
                            .GetPath(&mut target_buf, std::ptr::null_mut(), SLGP_RAWPATH.0 as u32)
                            .is_ok()
                        {
                            let target = expand_env_vars(&wide_buf_to_string(&target_buf));
                            if !target.is_empty() && Path::new(&target).exists() {
                                icon_src = target;
                                icon_idx = 0;
                            }
                        }
                    }

                    if !icon_src.is_empty() && Path::new(&icon_src).exists() {
                        let src_w: Vec<u16> = icon_src.encode_utf16().collect();
                        let mut sz_file = [0u16; 260];
                        let copy_len = src_w.len().min(259);
                        sz_file[..copy_len].copy_from_slice(&src_w[..copy_len]);
                        let mut hicons = [HICON::default(); 1];
                        let count = PrivateExtractIconsW(
                            &sz_file,
                            icon_idx,
                            64,
                            64,
                            Some(&mut hicons),
                            None,
                            0,
                        );
                        if count > 0 && !hicons[0].is_invalid() {
                            let png = hicon_to_png_data_url(hicons[0]);
                            let _ = DestroyIcon(hicons[0]);
                            if png.is_some() {
                                return png;
                            }
                        }
                    }
                }
            }
        }

        // 2. Fallback para accesos especiales (UWP/shell) vía SHGetFileInfoW
        let mut sfi = SHFILEINFOW::default();
        let res = SHGetFileInfoW(
            PCWSTR(lnk_w.as_ptr()),
            Default::default(),
            Some(&mut sfi),
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | SHGFI_LARGEICON,
        );
        if res == 0 || sfi.hIcon.is_invalid() {
            return None;
        }
        let png = hicon_to_png_data_url(sfi.hIcon);
        let _ = DestroyIcon(sfi.hIcon);
        png
    }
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

#[tauri::command]
pub fn set_launchpad_vibrancy(app: AppHandle, acrylic: bool) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("launchpad") {
        apply_launchpad_vibrancy_internal(&win, acrylic);
    }
    Ok(())
}

#[tauri::command]
pub fn invalidate_launcher_cache() -> Result<(), String> {
    invalidate_cache_internal();
    Ok(())
}

#[tauri::command]
pub fn open_launchpad_overlay(app: AppHandle) -> Result<(), String> {
    toggle_launchpad_window(&app);
    Ok(())
}

#[tauri::command]
pub fn hide_launchpad_overlay(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("launchpad") {
        let _ = win.hide();
    }
    Ok(())
}

#[tauri::command]
pub fn run_system_action(action: String) -> Result<(), String> {
    match action.as_str() {
        "explorer" => {
            Command::new("explorer.exe")
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        "settings" => {
            Command::new("cmd.exe")
                .args(["/C", "start", "ms-settings:"])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        "taskmgr" => {
            Command::new("taskmgr.exe")
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        "terminal" => {
            let res = Command::new("wt.exe")
                .creation_flags(CREATE_NO_WINDOW)
                .spawn();
            if res.is_err() {
                Command::new("powershell.exe")
                    .spawn()
                    .map_err(|e| e.to_string())?;
            }
        }
        "lock" => {
            Command::new("rundll32.exe")
                .args(["user32.dll,LockWorkStation"])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        "sleep" => {
            Command::new("rundll32.exe")
                .args(["powrprof.dll,SetSuspendState", "0,1,0"])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        "restart" => {
            Command::new("shutdown.exe")
                .args(["/r", "/t", "0"])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        "shutdown" => {
            Command::new("shutdown.exe")
                .args(["/s", "/t", "0"])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        _ => return Err("Acción de sistema no reconocida".into()),
    }
    Ok(())
}

fn map_clean_category(name: &str, raw_folder: &str) -> String {
    let n = name.to_lowercase();
    let f = raw_folder.to_lowercase();

    if n.contains("chrome")
        || n.contains("edge")
        || n.contains("firefox")
        || n.contains("brave")
        || n.contains("opera")
        || n.contains("vivaldi")
    {
        return "Navegadores".to_string();
    }

    if n.contains("word")
        || n.contains("excel")
        || n.contains("powerpoint")
        || n.contains("outlook")
        || n.contains("onenote")
        || n.contains("access")
        || n.contains("publisher")
        || n.contains("teams")
        || n.contains("notion")
        || n.contains("obsidian")
        || n.contains("code")
        || n.contains("studio")
        || f.contains("office")
        || f.contains("libreoffice")
    {
        return "Productividad".to_string();
    }

    if f.contains("system")
        || f.contains("administrative")
        || f.contains("windows")
        || n.contains("command prompt")
        || n.contains("powershell")
        || n.contains("terminal")
        || n.contains("control panel")
        || n.contains("task manager")
        || n.contains("registry")
        || n.contains("disk cleanup")
        || n.contains("computer management")
        || n.contains("component services")
        || n.contains("character map")
    {
        return "Sistema".to_string();
    }

    "Utilidades".to_string()
}

fn categorize_shortcut(path: &Path, root: &Path, name: &str) -> String {
    let mut raw_folder = String::new();
    if let Ok(rel) = path.strip_prefix(root) {
        let mut components = rel.components();
        if let Some(first) = components.next() {
            if components.next().is_some() {
                raw_folder = first.as_os_str().to_string_lossy().to_string();
            }
        }
    }
    map_clean_category(name, &raw_folder)
}

#[tauri::command]
pub async fn list_launcher_apps(
    state: State<'_, AppState>,
    refresh: Option<bool>,
) -> Result<Vec<LauncherAppItem>, String> {
    let hidden_set: HashSet<String> = state
        .config
        .lock()
        .map(|cfg| cfg.hidden_apps.iter().cloned().collect())
        .unwrap_or_default();
    let force_refresh = refresh.unwrap_or(false);

    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<LauncherAppItem>, String> {
        let cache = APPS_CACHE.get_or_init(|| Mutex::new(None));
        if !force_refresh {
            if let Ok(guard) = cache.lock() {
                if let Some(cached) = guard.as_ref() {
                    let updated = cached
                        .iter()
                        .map(|item| {
                            let mut c = item.clone();
                            c.hidden =
                                hidden_set.contains(&c.lnk_path) || hidden_set.contains(&c.name);
                            c
                        })
                        .collect();
                    return Ok(updated);
                }
            }
        }

        let mut roots: Vec<String> = Vec::new();
        if let Ok(pd) = std::env::var("PROGRAMDATA") {
            roots.push(format!(r"{}\Microsoft\Windows\Start Menu\Programs", pd));
        }
        if let Ok(ad) = std::env::var("APPDATA") {
            roots.push(format!(r"{}\Microsoft\Windows\Start Menu\Programs", ad));
        }

        let mut seen_names: HashSet<String> = HashSet::new();
        let mut items: Vec<LauncherAppItem> = Vec::new();

        let com_hr = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
        let should_uninit = com_hr == S_OK || com_hr == S_FALSE;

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
                if !seen_names.insert(lower) {
                    continue;
                }

                let lnk_path = path.to_string_lossy().to_string();
                let hidden = hidden_set.contains(&lnk_path) || hidden_set.contains(stem);
                let target_category = categorize_shortcut(path, root_path, stem);
                let icon_data_url = extract_shortcut_icon_data_url(&lnk_path);

                items.push(LauncherAppItem {
                    name: stem.to_string(),
                    lnk_path,
                    target_category,
                    hidden,
                    icon_data_url,
                });
            }
        }

        if should_uninit {
            unsafe {
                CoUninitialize();
            }
        }

        items.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));

        if let Ok(mut guard) = cache.lock() {
            *guard = Some(items.clone());
        }

        Ok(items)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn launch_shortcut(
    app: AppHandle,
    state: State<'_, AppState>,
    lnk_path: String,
    as_admin: bool,
) -> Result<(), String> {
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

    // Registrar uso solo cuando la apertura desde Pulcro tuvo éxito
    let now_secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let updated = {
        if let Ok(mut cfg) = state.config.lock() {
            let entry = cfg.launcher_usage.entry(lnk_path).or_default();
            entry.count = entry.count.saturating_add(1);
            entry.last_used = now_secs;
            let _ = crate::state::save_config_to_disk(&cfg);
            Some(cfg.clone())
        } else {
            None
        }
    };
    if let Some(cfg) = updated {
        let _ = app.emit("config-updated", &cfg);
    }

    Ok(())
}

#[tauri::command]
pub fn clear_launcher_history(app: AppHandle, state: State<'_, AppState>) -> Result<crate::state::AppConfig, String> {
    let mut cfg = state.config.lock().map_err(|e| e.to_string())?;
    cfg.launcher_usage.clear();
    crate::state::save_config_to_disk(&cfg)?;
    let cloned = cfg.clone();
    drop(cfg);
    let _ = app.emit("config-updated", &cloned);
    Ok(cloned)
}
