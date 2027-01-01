import React, { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Monitor,
  Moon,
  Sun,
  FolderOpen,
  ShieldCheck,
  ShieldAlert,
  Keyboard,
  LayoutGrid,
  Lock,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Power,
  Trash2,
  Globe,
  type LucideIcon,
} from "lucide-react";
import { useI18n, type AppLanguage } from "../i18n";
import type { AppConfig, HooksStatus, ThemeMode } from "../types/ipc";

interface SettingsProps {
  config: AppConfig;
  isAdmin: boolean;
  onUpdateConfig: (patch: Partial<AppConfig>) => void;
}

const THEME_OPTIONS: {
  id: ThemeMode;
  labelEs: string;
  labelEn: string;
  descEs: string;
  descEn: string;
  icon: LucideIcon;
}[] = [
  {
    id: "system",
    labelEs: "Sistema",
    labelEn: "System",
    descEs: "Sigue la preferencia de color de Windows automáticamente.",
    descEn: "Automatically follows your Windows color preference.",
    icon: Monitor,
  },
  {
    id: "dark",
    labelEs: "Oscuro",
    labelEn: "Dark",
    descEs: "Superficies oscuras de alto contraste para reducir la fatiga visual.",
    descEn: "High-contrast dark surfaces to reduce eye strain.",
    icon: Moon,
  },
  {
    id: "light",
    labelEs: "Claro",
    labelEn: "Light",
    descEs: "Aspecto luminoso y nítido ideal para entornos bien iluminados.",
    descEn: "Bright, crisp appearance ideal for well-lit environments.",
    icon: Sun,
  },
];

const ACCENT_PRESETS: { nameEs: string; nameEn: string; hex: string }[] = [
  { nameEs: "Azul", nameEn: "Blue", hex: "#3b82f6" },
  { nameEs: "Índigo", nameEn: "Indigo", hex: "#6366f1" },
  { nameEs: "Violeta", nameEn: "Violet", hex: "#8b5cf6" },
  { nameEs: "Esmeralda", nameEn: "Emerald", hex: "#10b981" },
  { nameEs: "Ámbar", nameEn: "Amber", hex: "#f59e0b" },
  { nameEs: "Rosa", nameEn: "Pink", hex: "#ec4899" },
];

const LANGUAGE_OPTIONS: { id: AppLanguage; label: string }[] = [
  { id: "es", label: "Español" },
  { id: "en", label: "English" },
];

export default function Settings({
  config,
  isAdmin,
  onUpdateConfig,
}: SettingsProps) {
  const { lang, tr } = useI18n();
  const activeAccent = (config.accent_color || "#3b82f6").toLowerCase();
  const [accentPreview, setAccentPreview] = useState(activeAccent);
  const accentTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setAccentPreview(activeAccent);
  }, [activeAccent]);

  useEffect(() => {
    return () => {
      if (accentTimerRef.current !== null) {
        window.clearTimeout(accentTimerRef.current);
      }
    };
  }, []);
  const [openingFolder, setOpeningFolder] = useState(false);
  const [folderFeedback, setFolderFeedback] = useState<{
    type: "ok" | "error";
    message: string;
  } | null>(null);

  const [hooksStatus, setHooksStatus] = useState<HooksStatus>({
    hook_running: false,
    launcher_hook_enabled: config.launcher_hook_enabled,
    fn_remap_enabled: config.fn_remap_enabled,
  });
  const [loadingHooks, setLoadingHooks] = useState(false);

  const [autostartEnabled, setAutostartEnabled] = useState(false);
  const [autostartBusy, setAutostartBusy] = useState(false);
  const [autostartError, setAutostartError] = useState<string | null>(null);

  const [clearingHistory, setClearingHistory] = useState(false);
  const [historyFeedback, setHistoryFeedback] = useState<{
    type: "ok" | "error";
    message: string;
  } | null>(null);

  const usageCount = Object.keys(config.launcher_usage ?? {}).length;

  const handleClearLauncherHistory = async () => {
    setClearingHistory(true);
    setHistoryFeedback(null);
    try {
      await invoke("clear_launcher_history");
      onUpdateConfig({ launcher_usage: {} });
      setHistoryFeedback({
        type: "ok",
        message: tr(
          "Historial de frecuentes y recientes borrado correctamente.",
          "Frequent and recent history cleared successfully.",
        ),
      });
    } catch (err) {
      setHistoryFeedback({
        type: "error",
        message:
          typeof err === "string"
            ? err
            : tr(
                "No se pudo borrar el historial del Launchpad.",
                "Could not clear Launchpad history.",
              ),
      });
    } finally {
      setClearingHistory(false);
    }
  };

  useEffect(() => {
    invoke<boolean>("get_autostart_enabled")
      .then((val) => setAutostartEnabled(val))
      .catch(() => {});
  }, []);

  const handleToggleAutostart = async () => {
    const next = !autostartEnabled;
    setAutostartBusy(true);
    setAutostartError(null);
    try {
      const saved = await invoke<boolean>("set_autostart_enabled", {
        enabled: next,
      });
      setAutostartEnabled(saved);
    } catch (err) {
      setAutostartError(
        typeof err === "string"
          ? err
          : tr(
              "No se pudo cambiar el inicio automático.",
              "Could not change automatic startup setting.",
            ),
      );
    } finally {
      setAutostartBusy(false);
    }
  };

  const loadHooksStatus = async () => {
    setLoadingHooks(true);
    try {
      const status = await invoke<HooksStatus>("get_hooks_status");
      setHooksStatus(status);
    } catch {
      setHooksStatus({
        hook_running:
          config.launcher_hook_enabled || config.fn_remap_enabled,
        launcher_hook_enabled: config.launcher_hook_enabled,
        fn_remap_enabled: config.fn_remap_enabled,
      });
    } finally {
      setLoadingHooks(false);
    }
  };

  useEffect(() => {
    loadHooksStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.launcher_hook_enabled, config.fn_remap_enabled]);

  const handleOpenConfigFolder = async () => {
    setOpeningFolder(true);
    setFolderFeedback(null);
    try {
      await invoke("open_config_folder");
      setFolderFeedback({
        type: "ok",
        message: tr(
          "Carpeta de configuración abierta en el Explorador.",
          "Configuration folder opened in Explorer.",
        ),
      });
    } catch (err) {
      setFolderFeedback({
        type: "error",
        message:
          typeof err === "string"
            ? err
            : tr(
                "No se pudo abrir %APPDATA%\\Pulcro en este entorno.",
                "Could not open %APPDATA%\\Pulcro in this environment.",
              ),
      });
    } finally {
      setOpeningFolder(false);
    }
  };

  return (
    <div className="animate-fade-in mx-auto max-w-4xl space-y-5">
      <div className="view-header">
        <div>
          <h1 className="view-title">{tr("Ajustes", "Settings")}</h1>
          <p className="view-subtitle">
            {tr(
              "Preferencias de apariencia, almacenamiento local, permisos y estado de los ganchos del sistema.",
              "Appearance preferences, local storage, permissions, and system hook status.",
            )}
          </p>
        </div>
        <span className="badge badge-emerald">
          <Lock size={12} />
          {tr("Sin telemetría · 100% local", "No telemetry · 100% local")}
        </span>
      </div>

      {/* Selector de tema */}
      <section className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="card-title">{tr("Apariencia y tema", "Appearance & theme")}</h2>
            <p className="card-description">
              {tr(
                "Elige cómo se muestra Pulcro Suite. Los cambios se aplican al instante y se guardan localmente.",
                "Choose how Pulcro Suite looks. Changes apply instantly and are saved locally.",
              )}
            </p>
          </div>
          <div className="segmented" role="radiogroup" aria-label={tr("Selector de tema", "Theme selector")}>
            {THEME_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = config.theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`segmented-item${active ? " active" : ""}`}
                  onClick={() => onUpdateConfig({ theme: opt.id })}
                >
                  <Icon size={14} />
                  <span>{tr(opt.labelEs, opt.labelEn)}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {THEME_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = config.theme === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onUpdateConfig({ theme: opt.id })}
                className="flex flex-col items-start gap-1.5 rounded-xl border p-3.5 text-left transition-colors"
                style={{
                  backgroundColor: active
                    ? "var(--accent-blue-soft)"
                    : "var(--bg-subtle)",
                  borderColor: active
                    ? "var(--border-accent)"
                    : "var(--border-color)",
                  cursor: "pointer",
                }}
              >
                <div className="flex w-full items-center justify-between">
                  <span
                    className="flex h-7 w-7 items-center justify-center rounded-lg"
                    style={{
                      backgroundColor: active
                        ? "var(--accent-blue)"
                        : "var(--bg-elevated)",
                      color: active ? "var(--accent-contrast)" : "var(--text-secondary)",
                    }}
                  >
                    <Icon size={15} />
                  </span>
                  {active && (
                    <span className="badge badge-blue">{tr("Activo", "Active")}</span>
                  )}
                </div>
                <div
                  className="text-sm font-semibold"
                  style={{ color: "var(--text-primary)" }}
                >
                  {tr(opt.labelEs, opt.labelEn)}
                </div>
                <div
                  className="text-xs leading-snug"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {tr(opt.descEs, opt.descEn)}
                </div>
              </button>
            );
          })}
        </div>

        <div
          className="pt-3 border-t flex flex-wrap items-center justify-between gap-4"
          style={{ borderColor: "var(--border-color)" }}
        >
          <div>
            <h3
              className="text-sm font-semibold"
              style={{ color: "var(--text-primary)" }}
            >
              {tr("Color de acento", "Accent color")}
            </h3>
            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
              {tr(
                "Se aplica al instante en la ventana principal y en el Launchpad.",
                "Applies instantly to the main window and the Launchpad.",
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {ACCENT_PRESETS.map((preset) => {
              const selected = activeAccent === preset.hex.toLowerCase();
              const presetName = tr(preset.nameEs, preset.nameEn);
              return (
                <button
                  key={preset.hex}
                  type="button"
                  onClick={() => {
                    if (accentTimerRef.current !== null) {
                      window.clearTimeout(accentTimerRef.current);
                      accentTimerRef.current = null;
                    }
                    setAccentPreview(preset.hex.toLowerCase());
                    onUpdateConfig({ accent_color: preset.hex });
                  }}
                  className="flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer"
                  style={{
                    backgroundColor: selected
                      ? "var(--accent-blue-soft)"
                      : "var(--bg-subtle)",
                    borderColor: selected
                      ? "var(--border-accent)"
                      : "var(--border-color)",
                    color: selected
                      ? "var(--accent-blue)"
                      : "var(--text-secondary)",
                  }}
                  title={presetName}
                >
                  <span
                    className="h-3.5 w-3.5 rounded-full shrink-0"
                    style={{ backgroundColor: preset.hex }}
                  />
                  <span>{presetName}</span>
                </button>
              );
            })}

            <label
              className="flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium cursor-pointer"
              style={{
                backgroundColor: "var(--bg-subtle)",
                borderColor: "var(--border-color)",
                color: "var(--text-primary)",
              }}
              title={tr("Elegir color personalizado", "Choose custom color")}
            >
              <input
                type="color"
                value={/^#[0-9a-f]{6}$/i.test(accentPreview) ? accentPreview : "#3b82f6"}
                onChange={(e) => {
                  const nextColor = e.target.value;
                  setAccentPreview(nextColor.toLowerCase());
                  if (accentTimerRef.current !== null) {
                    window.clearTimeout(accentTimerRef.current);
                  }
                  accentTimerRef.current = window.setTimeout(() => {
                    accentTimerRef.current = null;
                    onUpdateConfig({ accent_color: nextColor });
                  }, 150);
                }}
                className="h-4 w-4 cursor-pointer rounded border-0 bg-transparent p-0"
              />
              <span>{tr("Personalizado", "Custom")}</span>
            </label>
          </div>
        </div>

        <div
          className="pt-3 border-t flex flex-wrap items-center justify-between gap-4"
          style={{ borderColor: "var(--border-color)" }}
        >
          <div className="flex items-center gap-2.5">
            <Globe size={16} style={{ color: "var(--accent-blue)" }} />
            <div>
              <h3
                className="text-sm font-semibold"
                style={{ color: "var(--text-primary)" }}
              >
                {tr("Idioma", "Language")}
              </h3>
              <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                {tr(
                  "Cambia el idioma de la interfaz al instante.",
                  "Switch the interface language instantly.",
                )}
              </p>
            </div>
          </div>

          <div
            className="segmented"
            role="radiogroup"
            aria-label={tr("Selector de idioma", "Language selector")}
          >
            {LANGUAGE_OPTIONS.map((opt) => {
              const active = lang === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`segmented-item${active ? " active" : ""}`}
                  onClick={() => onUpdateConfig({ language: opt.id })}
                >
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Inicio con Windows */}
      <section className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: autostartEnabled
                  ? "var(--accent-blue-soft)"
                  : "var(--bg-subtle)",
                color: autostartEnabled
                  ? "var(--accent-blue)"
                  : "var(--text-muted)",
              }}
            >
              <Power size={19} />
            </div>
            <div className="min-w-0">
              <h2 className="card-title">{tr("Inicio con Windows", "Start with Windows")}</h2>
              <p className="card-description">
                {tr(
                  "Inicia Pulcro Suite automáticamente al encender el equipo, minimizado en la bandeja del sistema (0 % CPU en reposo) para mantener activos el Launchpad y los atajos F1–F12.",
                  "Launch Pulcro Suite automatically when your PC starts, minimized to the system tray (0% CPU at idle) to keep the Launchpad and F1–F12 shortcuts active.",
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={autostartEnabled}
            data-checked={autostartEnabled}
            disabled={autostartBusy}
            onClick={handleToggleAutostart}
            className="toggle shrink-0"
            aria-label={tr(
              "Activar inicio automático con Windows",
              "Enable automatic startup with Windows",
            )}
          />
        </div>

        {autostartError && (
          <div
            className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs"
            style={{
              backgroundColor: "var(--accent-red-soft)",
              color: "var(--accent-red)",
            }}
          >
            <AlertCircle size={14} />
            <span>{autostartError}</span>
          </div>
        )}
      </section>

      {/* Historial del Launchpad */}
      <section className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: "var(--accent-blue-soft)",
                color: "var(--accent-blue)",
              }}
            >
              <LayoutGrid size={19} />
            </div>
            <div className="min-w-0">
              <h2 className="card-title">{tr("Historial del Launchpad", "Launchpad history")}</h2>
              <p className="card-description">
                {tr(
                  "Elimina el conteo de aperturas y las fechas de uso usadas en las categorías ",
                  "Clears open counts and usage timestamps used in the ",
                )}
                <strong>{tr("Frecuentes", "Frequent")}</strong>
                {tr(" y ", " and ")}
                <strong>{tr("Recientes", "Recent")}</strong>
                {tr(".", " categories.")}
                {usageCount > 0
                  ? tr(
                      ` Actualmente hay ${usageCount} ${usageCount === 1 ? "aplicación registrada" : "aplicaciones registradas"}.`,
                      ` Currently ${usageCount} ${usageCount === 1 ? "application recorded" : "applications recorded"}.`,
                    )
                  : tr(
                      " Actualmente no hay historial guardado.",
                      " Currently there is no saved history.",
                    )}
              </p>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-secondary shrink-0"
            onClick={handleClearLauncherHistory}
            disabled={clearingHistory || usageCount === 0}
          >
            <Trash2 size={15} />
            <span>
              {clearingHistory
                ? tr("Borrando...", "Clearing...")
                : tr("Borrar historial", "Clear history")}
            </span>
          </button>
        </div>

        {historyFeedback && (
          <div
            className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs"
            style={{
              backgroundColor:
                historyFeedback.type === "ok"
                  ? "var(--accent-emerald-soft)"
                  : "var(--accent-red-soft)",
              color:
                historyFeedback.type === "ok"
                  ? "var(--accent-emerald)"
                  : "var(--accent-red)",
            }}
          >
            {historyFeedback.type === "ok" ? (
              <CheckCircle2 size={14} />
            ) : (
              <AlertCircle size={14} />
            )}
            <span>{historyFeedback.message}</span>
          </div>
        )}
      </section>

      {/* Datos y configuración local */}
      <section className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="card-title">{tr("Configuración local", "Local configuration")}</h2>
            <p className="card-description">
              {tr(
                "Todas tus preferencias, reglas de privacidad y mapeos de teclado se almacenan únicamente en tu equipo en ",
                "All your preferences, privacy rules, and keyboard mappings are stored solely on your device in ",
              )}
              <code
                className="rounded px-1.5 py-0.5 text-xs"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  color: "var(--text-primary)",
                }}
              >
                %APPDATA%\Pulcro\config.json
              </code>
              .
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleOpenConfigFolder}
            disabled={openingFolder}
          >
            <FolderOpen size={15} />
            <span>
              {openingFolder
                ? tr("Abriendo...", "Opening...")
                : tr("Abrir %APPDATA%\\Pulcro", "Open %APPDATA%\\Pulcro")}
            </span>
          </button>
        </div>

        {folderFeedback && (
          <div
            className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs"
            style={{
              backgroundColor:
                folderFeedback.type === "ok"
                  ? "var(--accent-emerald-soft)"
                  : "var(--accent-red-soft)",
              color:
                folderFeedback.type === "ok"
                  ? "var(--accent-emerald)"
                  : "var(--accent-red)",
            }}
          >
            {folderFeedback.type === "ok" ? (
              <CheckCircle2 size={14} />
            ) : (
              <AlertCircle size={14} />
            )}
            <span>{folderFeedback.message}</span>
          </div>
        )}
      </section>

      {/* Permisos de administrador */}
      <section className="card space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: isAdmin
                  ? "var(--accent-emerald-soft)"
                  : "var(--accent-amber-soft)",
                color: isAdmin ? "var(--accent-emerald)" : "var(--accent-amber)",
              }}
            >
              {isAdmin ? <ShieldCheck size={20} /> : <ShieldAlert size={20} />}
            </div>
            <div>
              <h2 className="card-title">{tr("Permisos de la sesión", "Session permissions")}</h2>
              <p className="card-description">
                {isAdmin
                  ? tr(
                      "Pulcro Suite se ejecuta con privilegios de administrador. Todas las operaciones de limpieza, registro y servicios están disponibles.",
                      "Pulcro Suite is running with administrator privileges. All cleaning, registry, and service operations are available.",
                    )
                  : tr(
                      "Pulcro Suite se ejecuta como usuario estándar. La mayoría de funciones operan con normalidad; las acciones del sistema requieren elevación.",
                      "Pulcro Suite is running as a standard user. Most features work normally; system actions require elevation.",
                    )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`badge ${isAdmin ? "badge-emerald" : "badge-amber"}`}
            >
              {isAdmin
                ? tr("Administrador", "Administrator")
                : tr("Usuario estándar", "Standard user")}
            </span>
            {!isAdmin && (
              <button
                type="button"
                onClick={() => void invoke("elevate_self").catch(() => {})}
                className="btn btn-primary btn-sm"
              >
                <ShieldCheck size={14} />
                <span>{tr("Elevar ahora (UAC)", "Elevate now (UAC)")}</span>
              </button>
            )}
          </div>
        </div>

        <div
          className="grid gap-3 rounded-xl border p-3.5 sm:grid-cols-2"
          style={{
            backgroundColor: "var(--bg-subtle)",
            borderColor: "var(--border-color)",
          }}
        >
          <div className="space-y-1 text-xs">
            <div
              className="font-semibold"
              style={{ color: "var(--text-primary)" }}
            >
              {tr("Disponible sin elevación", "Available without elevation")}
            </div>
            <p style={{ color: "var(--text-secondary)", margin: 0 }}>
              {tr(
                "Monitorización en tiempo real, listado de procesos, temporales de usuario, cachés de navegador, inicio HKCU, lanzador y tema.",
                "Real-time monitoring, process list, user temp files, browser caches, HKCU startup, launcher, and theme.",
              )}
            </p>
          </div>
          <div className="space-y-1 text-xs">
            <div
              className="font-semibold"
              style={{ color: "var(--text-primary)" }}
            >
              {tr("Requiere administrador", "Requires administrator")}
            </div>
            <p style={{ color: "var(--text-secondary)", margin: 0 }}>
              {tr(
                "Temporales de Windows, caché de actualizaciones, claves HKLM, servicios de telemetría del sistema y liberación agresiva de RAM.",
                "Windows temp files, update cache, HKLM keys, system telemetry services, and aggressive RAM freeing.",
              )}
            </p>
          </div>
        </div>
      </section>

      {/* Estado de hooks del sistema */}
      <section className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="card-title">{tr("Estado de hooks de teclado", "Keyboard hook status")}</h2>
            <p className="card-description">
              {tr("El hook global ", "The global ")}
              <code
                className="rounded px-1 py-0.5 text-xs"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  color: "var(--text-primary)",
                }}
              >
                WH_KEYBOARD_LL
              </code>{" "}
              {tr(
                "corre en un hilo dedicado en Rust sin asignaciones de heap en el callback.",
                "hook runs on a dedicated Rust thread with zero heap allocations in the callback.",
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`badge ${
                hooksStatus.hook_running ? "badge-emerald" : "badge-amber"
              }`}
            >
              {hooksStatus.hook_running
                ? tr("Hilo activo", "Thread active")
                : tr("Inactivo (0% CPU)", "Inactive (0% CPU)")}
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={loadHooksStatus}
              disabled={loadingHooks}
              aria-label={tr("Actualizar estado de hooks", "Refresh hook status")}
            >
              <RefreshCw
                size={13}
                className={loadingHooks ? "animate-spin-gpu" : undefined}
              />
              <span>{tr("Actualizar", "Refresh")}</span>
            </button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div
            className="flex items-center justify-between gap-3 rounded-xl border p-3.5"
            style={{
              backgroundColor: "var(--bg-subtle)",
              borderColor: "var(--border-color)",
            }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <LayoutGrid
                size={16}
                style={{ color: "var(--accent-blue)", flexShrink: 0 }}
              />
              <div className="min-w-0">
                <div
                  className="truncate text-sm font-medium"
                  style={{ color: "var(--text-primary)" }}
                >
                  {tr("Hook del Lanzador", "Launcher hook")}
                </div>
                <div
                  className="truncate text-xs"
                  style={{ color: "var(--text-muted)" }}
                >
                  {tr("Apertura rápida por atajo global", "Quick open via global hotkey")}
                </div>
              </div>
            </div>
            <span
              className={`badge ${
                hooksStatus.launcher_hook_enabled ? "badge-blue" : ""
              }`}
            >
              {hooksStatus.launcher_hook_enabled
                ? tr("Activado", "Enabled")
                : tr("Desactivado", "Disabled")}
            </span>
          </div>

          <div
            className="flex items-center justify-between gap-3 rounded-xl border p-3.5"
            style={{
              backgroundColor: "var(--bg-subtle)",
              borderColor: "var(--border-color)",
            }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Keyboard
                size={16}
                style={{ color: "var(--accent-violet)", flexShrink: 0 }}
              />
              <div className="min-w-0">
                <div
                  className="truncate text-sm font-medium"
                  style={{ color: "var(--text-primary)" }}
                >
                  {tr("Remapeo de teclas Fn", "Fn key remapping")}
                </div>
                <div
                  className="truncate text-xs"
                  style={{ color: "var(--text-muted)" }}
                >
                  {tr("Atajos multimedia en F1–F12", "Media shortcuts on F1–F12")}
                </div>
              </div>
            </div>
            <span
              className={`badge ${
                hooksStatus.fn_remap_enabled ? "badge-violet" : ""
              }`}
            >
              {hooksStatus.fn_remap_enabled
                ? tr("Activado", "Enabled")
                : tr("Desactivado", "Disabled")}
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
