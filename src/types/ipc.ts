// Contrato IPC único entre el backend Rust (Tauri v2) y el frontend React.
// Todos los subagentes deben respetar exactamente estos nombres y estructuras.

export type ViewId =
  | "dashboard"
  | "performance"
  | "processes"
  | "cleaner"
  | "privacy"
  | "apps"
  | "startup"
  | "launcher"
  | "keyboard"
  | "settings"
  | "about";

export type ThemeMode = "system" | "dark" | "light";

export interface AppConfig {
  theme: ThemeMode;
  launcher_hook_enabled: boolean;
  fn_remap_enabled: boolean;
  launcher_columns: number;
  launcher_rows: number;
  launcher_icon_size: number;
  hidden_apps: string[];
  keyboard_mappings: KeyboardMapping[];
}

export interface KeyboardMapping {
  fkey: string; // "F1".."F12"
  action: string; // "brightness_down" | "brightness_up" | "mute" | "vol_down" | "vol_up" | "prev" | "play_pause" | "next" | "screenshot" | "search" | "none"
  label: string;
  enabled: boolean;
}

export interface SystemInfoSummary {
  hostname: string;
  os_version: string;
  uptime_secs: number;
  cpu_model: string;
  cpu_cores_logical: number;
  cpu_cores_physical: number;
  total_ram_bytes: number;
  gpu_model: string;
  motherboard: string;
  storage_summary: string;
  is_admin: boolean;
}

// --- Agente 1: Monitorización ---
export interface LiveMetrics {
  cpu_global: number;
  cpu_per_core: number[];
  cpu_freq_mhz: number;
  ram_total_bytes: number;
  ram_used_bytes: number;
  ram_available_bytes: number;
  ram_percent: number;
  disk_total_bytes: number;
  disk_free_bytes: number;
  disk_used_percent: number;
  net_rx_bytes_per_sec: number;
  net_tx_bytes_per_sec: number;
  process_count: number;
  thread_count: number;
  uptime_secs: number;
}

export interface ProcessItem {
  pid: number;
  parent_pid: number;
  name: string;
  exe_path: string;
  cpu_percent: number;
  memory_bytes: number;
  disk_read_bytes: number;
  disk_write_bytes: number;
  threads: number;
}

export interface FreeRamResult {
  freed_bytes: number;
  processes_trimmed: number;
  ram_before_bytes: number;
  ram_after_bytes: number;
}

// --- Agente 2: Limpieza y Apps ---
export interface CleanerCategory {
  id: string;
  name: string;
  description: string;
  recommended: boolean;
  size_bytes: number;
  file_count: number;
}

export interface CleanerResult {
  freed_bytes: number;
  deleted_files: number;
  skipped_files: number;
  errors: string[];
}

export interface InstalledApp {
  id: string;
  name: string;
  publisher: string;
  version: string;
  app_type: "win32" | "uwp";
  install_location: string;
  uninstall_string: string;
  size_kb: number;
  is_bloatware_suggested: boolean;
}

export interface LeftoverItem {
  path: string;
  app_hint: string;
  size_bytes: number;
}

// --- Agente 3: Privacidad y Arranque ---
export interface PrivacyItem {
  id: string;
  group: string;
  title: string;
  description: string;
  recommended: boolean;
  enabled: boolean; // true = protección activa (privacidad mejorada)
  target_type: "registry" | "service";
}

export interface PrivacySummary {
  total: number;
  active: number;
  items: PrivacyItem[];
}

export interface StartupItem {
  id: string;
  name: string;
  command: string;
  publisher: string;
  location: string;
  impact: "alto" | "medio" | "bajo" | "desconocido";
  enabled: boolean;
}

// --- Agente 4: Hooks de Sistema ---
export interface LauncherAppItem {
  name: string;
  lnk_path: string;
  target_category: string;
  hidden: boolean;
  icon_data_url?: string | null;
}

export interface HooksStatus {
  hook_running: boolean;
  launcher_hook_enabled: boolean;
  fn_remap_enabled: boolean;
}
