use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use sysinfo::{Disks, Networks, System};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeyboardMapping {
    pub fkey: String,
    pub action: String,
    pub label: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct LauncherUsageEntry {
    pub count: u32,
    pub last_used: u64,
}

fn default_true() -> bool {
    true
}

fn default_launcher_layout() -> String {
    "grid".to_string()
}

fn default_accent_color() -> String {
    "#3b82f6".to_string()
}

fn default_language() -> String {
    if option_env!("PULCRO_DEFAULT_LANG") == Some("en") {
        "en".to_string()
    } else {
        "es".to_string()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    pub theme: String,
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default = "default_accent_color")]
    pub accent_color: String,
    pub launcher_hook_enabled: bool,
    pub fn_remap_enabled: bool,
    pub launcher_columns: u32,
    pub launcher_rows: u32,
    pub launcher_icon_size: u32,
    pub hidden_apps: Vec<String>,
    #[serde(default)]
    pub pinned_apps: Vec<String>,
    #[serde(default = "default_true")]
    pub launchpad_acrylic: bool,
    #[serde(default)]
    pub show_filler_apps: bool,
    #[serde(default = "default_launcher_layout")]
    pub launcher_layout: String,
    #[serde(default)]
    pub launcher_usage: HashMap<String, LauncherUsageEntry>,
    pub keyboard_mappings: Vec<KeyboardMapping>,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            theme: "system".to_string(),
            language: default_language(),
            accent_color: default_accent_color(),
            launcher_hook_enabled: false,
            fn_remap_enabled: false,
            launcher_columns: 6,
            launcher_rows: 4,
            launcher_icon_size: 48,
            hidden_apps: Vec::new(),
            pinned_apps: Vec::new(),
            launchpad_acrylic: true,
            show_filler_apps: false,
            launcher_layout: default_launcher_layout(),
            launcher_usage: HashMap::new(),
            keyboard_mappings: vec![
                KeyboardMapping { fkey: "F1".into(), action: "brightness_down".into(), label: "Bajar brillo".into(), enabled: true },
                KeyboardMapping { fkey: "F2".into(), action: "brightness_up".into(), label: "Subir brillo".into(), enabled: true },
                KeyboardMapping { fkey: "F3".into(), action: "search".into(), label: "Buscar".into(), enabled: true },
                KeyboardMapping { fkey: "F4".into(), action: "screenshot".into(), label: "Captura de pantalla".into(), enabled: true },
                KeyboardMapping { fkey: "F5".into(), action: "none".into(), label: "Sin acción".into(), enabled: false },
                KeyboardMapping { fkey: "F6".into(), action: "none".into(), label: "Sin acción".into(), enabled: false },
                KeyboardMapping { fkey: "F7".into(), action: "prev".into(), label: "Pista anterior".into(), enabled: true },
                KeyboardMapping { fkey: "F8".into(), action: "play_pause".into(), label: "Reproducir / Pausar".into(), enabled: true },
                KeyboardMapping { fkey: "F9".into(), action: "next".into(), label: "Siguiente pista".into(), enabled: true },
                KeyboardMapping { fkey: "F10".into(), action: "mute".into(), label: "Silenciar".into(), enabled: true },
                KeyboardMapping { fkey: "F11".into(), action: "vol_down".into(), label: "Bajar volumen".into(), enabled: true },
                KeyboardMapping { fkey: "F12".into(), action: "vol_up".into(), label: "Subir volumen".into(), enabled: true },
            ],
        }
    }
}

pub fn config_dir() -> PathBuf {
    let appdata = std::env::var("APPDATA").unwrap_or_else(|_| ".".to_string());
    PathBuf::from(appdata).join("Pulcro")
}

pub fn config_path() -> PathBuf {
    config_dir().join("config.json")
}

pub fn load_config() -> AppConfig {
    let path = config_path();
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(cfg) = serde_json::from_str::<AppConfig>(&raw) {
            return cfg;
        }
    }
    AppConfig::default()
}

pub fn save_config_to_disk(cfg: &AppConfig) -> Result<(), String> {
    let dir = config_dir();
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    fs::write(config_path(), json).map_err(|e| e.to_string())
}

pub struct AppState {
    pub polling_active: Arc<AtomicBool>,
    pub launcher_hook_enabled: Arc<AtomicBool>,
    pub fn_remap_enabled: Arc<AtomicBool>,
    pub sys: Arc<Mutex<System>>,
    pub disks: Arc<Mutex<Disks>>,
    pub networks: Arc<Mutex<Networks>>,
    pub config: Mutex<AppConfig>,
    pub hw_cache: Arc<Mutex<Option<crate::modules::telemetry::SystemInfoSummary>>>,
    pub jobs: Arc<crate::modules::jobs::JobsManager>,
}

impl AppState {
    pub fn new(initial_config: AppConfig) -> Self {
        let sys = System::new_all();
        let disks = Disks::new_with_refreshed_list();
        let networks = Networks::new_with_refreshed_list();

        Self {
            polling_active: Arc::new(AtomicBool::new(true)),
            launcher_hook_enabled: Arc::new(AtomicBool::new(initial_config.launcher_hook_enabled)),
            fn_remap_enabled: Arc::new(AtomicBool::new(initial_config.fn_remap_enabled)),
            sys: Arc::new(Mutex::new(sys)),
            disks: Arc::new(Mutex::new(disks)),
            networks: Arc::new(Mutex::new(networks)),
            config: Mutex::new(initial_config),
            hw_cache: Arc::new(Mutex::new(None)),
            jobs: Arc::new(crate::modules::jobs::JobsManager::new()),
        }
    }
}
