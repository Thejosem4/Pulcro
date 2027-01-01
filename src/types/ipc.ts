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
  | "drivers"
  | "launcher"
  | "keyboard"
  | "desktop"
  | "settings"
  | "about";

export type ThemeMode = "system" | "dark" | "light";

export type AppLanguage = "es" | "en";

export type LauncherLayout = "grid" | "compact" | "list";

export interface LauncherUsageEntry {
  count: number;
  last_used: number;
}

export interface AppConfig {
  theme: ThemeMode;
  language?: AppLanguage;
  accent_color?: string;
  launcher_hook_enabled: boolean;
  fn_remap_enabled: boolean;
  launcher_columns: number;
  launcher_rows: number;
  launcher_icon_size: number;
  hidden_apps: string[];
  pinned_apps?: string[];
  launchpad_acrylic?: boolean;
  show_filler_apps?: boolean;
  launcher_layout?: LauncherLayout;
  launcher_usage?: Record<string, LauncherUsageEntry>;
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
  icon_data_url?: string | null;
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
  icon_data_url?: string | null;
}

export interface LeftoverItem {
  path: string;
  app_hint: string;
  size_bytes: number;
}

export interface DeleteLeftoversResult {
  freed_bytes: number;
  deleted_paths: string[];
  failed_paths: string[];
}

// --- Agente 3: Privacidad y Arranque ---
export type PrivacyRisk = "bajo" | "medio" | "alto";

export interface PrivacyChangePreview {
  kind: "registry" | "service";
  target: string;
  value_name?: string | null;
  protected_value?: string | null;
  default_value?: string | null;
}

export interface PrivacyItem {
  id: string;
  group: string;
  group_en?: string;
  title: string;
  title_en?: string;
  description: string;
  description_en?: string;
  recommended: boolean;
  enabled: boolean; // true = protección activa (privacidad mejorada)
  target_type: "registry" | "service";
  risk: PrivacyRisk;
  profiles: string[];
  min_build?: number | null;
  max_build?: number | null;
  supported: boolean;
  has_backup: boolean;
  reverted: boolean;
  preview: PrivacyChangePreview;
}

export interface PrivacySummary {
  total: number;
  active: number;
  windows_build: number;
  backup_count: number;
  drifted_count: number;
  items: PrivacyItem[];
}

export interface PrivacyFailure {
  id: string;
  title: string;
  title_en?: string;
  error: string;
}

export interface PrivacyApplyResult {
  summary: PrivacySummary;
  applied_ids: string[];
  skipped_ids: string[];
  failed: PrivacyFailure[];
}

export interface PrivacyDriftItem {
  id: string;
  group: string;
  group_en?: string;
  title: string;
  title_en?: string;
  risk: PrivacyRisk;
  applied_at: number;
}

export interface ImpactSnapshot {
  label: string;
  timestamp: number;
  ram_used_mb: number;
  ram_total_mb: number;
  process_count: number;
  startup_enabled_count: number;
  disk_free_bytes: number;
  privacy_active: number;
  privacy_total: number;
}

export interface ImpactReport {
  baseline: ImpactSnapshot | null;
  current: ImpactSnapshot;
  ram_delta_mb: number;
  process_delta: number;
  startup_delta: number;
  disk_free_delta_bytes: number;
  privacy_active_delta: number;
}

export interface StartupItem {
  id: string;
  name: string;
  display_name?: string;
  command: string;
  publisher: string;
  location: string;
  impact: "alto" | "medio" | "bajo" | "desconocido";
  enabled: boolean;
  icon_data_url?: string | null;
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

// --- Fase 2: Actualizador de Aplicaciones (WinGet + Dev) ---
export interface WingetUpdateItem {
  name: string;
  id: string;
  current_version: string;
  available_version: string;
  source: string;
}

export interface WingetScanResult {
  winget_available: boolean;
  message: string | null;
  items: WingetUpdateItem[];
}

export interface UpgradeActionResult {
  id: string;
  success: boolean;
  message: string;
}

export interface DevManagerStatus {
  id: "pip" | "npm" | "scoop" | "choco";
  label: string;
  installed: boolean;
  version: string | null;
}

export interface DevPackageUpdate {
  manager: string;
  name: string;
  current_version: string;
  available_version: string;
}

// --- Fase 2: Gestor y Backup de Controladores ---
export interface DriverItem {
  device_name: string;
  manufacturer: string;
  device_class: string;
  driver_version: string;
  driver_date: string;
  inf_name: string;
}

export interface DriverBackupResult {
  dest_dir: string;
  exported_count: number;
  total_bytes: number;
  message: string;
}

export interface DriverRestoreResult {
  source_dir: string;
  added_count: number;
  reboot_required: boolean;
  message: string;
}

export interface DriverUpdateItem {
  update_id: string;
  title: string;
  driver_class: string;
  manufacturer: string;
  model: string;
  driver_date: string;
  reboot_required: boolean;
}

export interface DriverInstallResult {
  installed_count: number;
  failed_count: number;
  reboot_required: boolean;
  restore_point_created: boolean;
  message: string;
}

// --- Fase 3: Personalización del Escritorio ---
export interface DesktopState {
  has_backup: boolean;
  hide_desktop_icons: boolean;
  hide_recycle_bin: boolean;
  hide_user_files: boolean;
  hide_this_pc?: boolean;
  hide_network?: boolean;
  hide_control_panel?: boolean;
  desktop_icon_size?: number;
  desktop_align_grid?: boolean;
  apps_dark_mode: boolean;
  system_dark_mode: boolean;
  accent_color?: string;
  taskbar_centered: boolean;
  searchbox_mode: number; // 0=oculta, 1=solo icono, 2=icono+etiqueta, 3=caja completa
  show_task_view: boolean;
  show_widgets: boolean;
  transparency_enabled: boolean;
  animations_enabled?: boolean;
  shadows_enabled?: boolean;
  wallpaper_path: string;
  wallpaper_style?: "fill" | "fit" | "center";
  wallpaper_color?: string;
  show_file_extensions?: boolean;
  show_hidden_files?: boolean;
  classic_context_menu?: boolean;
  taskbar_autohide?: boolean;
  taskbar_glom_level?: number;
  show_seconds_clock?: boolean;
  taskbar_end_task?: boolean;
  mm_taskbar_enabled?: boolean;
  taskbar_badges?: boolean;
  taskbar_flashing?: boolean;
  taskbar_color_prevalence?: boolean;
}

// --- Fase 4: Gestor Persistente de Tareas en Segundo Plano ---
export type JobKind =
  | "winget_upgrade"
  | "dev_upgrade"
  | "app_uninstall"
  | "driver_install"
  | "driver_export"
  | "driver_restore";

export type JobStatus =
  | "queued"
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

export interface JobItem {
  id: string;
  kind: JobKind;
  title: string;
  target: string;
  status: JobStatus;
  detail: string;
  requires_reboot: boolean;
  created_at: number;
  finished_at: number | null;
  error: string | null;
}

export interface JobsSnapshot {
  jobs: JobItem[];
  active_count: number;
  queued_count: number;
  completed_count: number;
}

export interface StoreAppItem {
  store: "Steam" | "Epic Games";
  app_id: string;
  name: string;
  update_pending: boolean;
  status_text: string;
}

export interface StoreScanResult {
  steam_installed: boolean;
  epic_installed: boolean;
  items: StoreAppItem[];
}
