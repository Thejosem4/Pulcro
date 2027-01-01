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
  type LucideIcon,
} from "lucide-react";
import type { AppConfig, HooksStatus, ThemeMode } from "../types/ipc";

interface SettingsProps {
  config: AppConfig;
  isAdmin: boolean;
  onUpdateConfig: (patch: Partial<AppConfig>) => void;
}

const THEME_OPTIONS: {
  id: ThemeMode;
  label: string;
  description: string;
  icon: LucideIcon;
}[] = [
  {
    id: "system",
    label: "Sistema",
    description: "Sigue la preferencia de color de Windows automáticamente.",
    icon: Monitor,
  },
  {
    id: "dark",
    label: "Oscuro",
    description: "Superficies oscuras de alto contraste para reducir la fatiga visual.",
    icon: Moon,
  },
  {
    id: "light",
    label: "Claro",
    description: "Aspecto luminoso y nítido ideal para entornos bien iluminados.",
    icon: Sun,
  },
];

const ACCENT_PRESETS: { name: string; hex: string }[] = [
  { name: "Azul", hex: "#3b82f6" },
  { name: "Índigo", hex: "#6366f1" },
  { name: "Violeta", hex: "#8b5cf6" },
  { name: "Esmeralda", hex: "#10b981" },
  { name: "Ámbar", hex: "#f59e0b" },
  { name: "Rosa", hex: "#ec4899" },
];

export default function Settings({
  config,
  isAdmin,
  onUpdateConfig,
}: SettingsProps) {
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
        message: "Historial de frecuentes y recientes borrado correctamente.",
      });
    } catch (err) {
      setHistoryFeedback({
        type: "error",
        message:
          typeof err === "string"
            ? err
            : "No se pudo borrar el historial del Launchpad.",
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
        typeof err === "string" ? err : "No se pudo cambiar el inicio automático.",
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
        message: "Carpeta de configuración abierta en el Explorador.",
      });
    } catch (err) {
      setFolderFeedback({
        type: "error",
        message:
          typeof err === "string"
            ? err
            : "No se pudo abrir %APPDATA%\\Pulcro en este entorno.",
      });
    } finally {
      setOpeningFolder(false);
    }
  };

  return (
    <div className="animate-fade-in mx-auto max-w-4xl space-y-5">
      <div className="view-header">
        <div>
          <h1 className="view-title">Ajustes</h1>
          <p className="view-subtitle">
            Preferencias de apariencia, almacenamiento local, permisos y estado
            de los ganchos del sistema.
          </p>
        </div>
        <span className="badge badge-emerald">
          <Lock size={12} />
          Sin telemetría · 100% local
        </span>
      </div>

      {/* Selector de tema */}
      <section className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="card-title">Apariencia y tema</h2>
            <p className="card-description">
              Elige cómo se muestra Pulcro Suite. Los cambios se aplican al
              instante y se guardan localmente.
            </p>
          </div>
          <div className="segmented" role="radiogroup" aria-label="Selector de tema">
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
                  <span>{opt.label}</span>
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
                    <span className="badge badge-blue">Activo</span>
                  )}
                </div>
                <div
                  className="text-sm font-semibold"
                  style={{ color: "var(--text-primary)" }}
                >
                  {opt.label}
                </div>
                <div
                  className="text-xs leading-snug"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {opt.description}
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
              Color de acento
            </h3>
            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
              Se aplica al instante en la ventana principal y en el Launchpad.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {ACCENT_PRESETS.map((preset) => {
              const selected = activeAccent === preset.hex.toLowerCase();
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
                  title={preset.name}
                >
                  <span
                    className="h-3.5 w-3.5 rounded-full shrink-0"
                    style={{ backgroundColor: preset.hex }}
                  />
                  <span>{preset.name}</span>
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
              title="Elegir color personalizado"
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
              <span>Personalizado</span>
            </label>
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
              <h2 className="card-title">Inicio con Windows</h2>
              <p className="card-description">
                Inicia Pulcro Suite automáticamente al encender el equipo,
                minimizado en la bandeja del sistema (0 % CPU en reposo) para
                mantener activos el Launchpad y los atajos F1–F12.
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
            aria-label="Activar inicio automático con Windows"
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
              <h2 className="card-title">Historial del Launchpad</h2>
              <p className="card-description">
                Elimina el conteo de aperturas y las fechas de uso usadas en las
                categorías <strong>Frecuentes</strong> y{" "}
                <strong>Recientes</strong>.
                {usageCount > 0
                  ? ` Actualmente hay ${usageCount} ${usageCount === 1 ? "aplicación registrada" : "aplicaciones registradas"}.`
                  : " Actualmente no hay historial guardado."}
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
              {clearingHistory ? "Borrando..." : "Borrar historial"}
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
            <h2 className="card-title">Configuración local</h2>
            <p className="card-description">
              Todas tus preferencias, reglas de privacidad y mapeos de teclado
              se almacenan únicamente en tu equipo en{" "}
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
              {openingFolder ? "Abriendo..." : "Abrir %APPDATA%\\Pulcro"}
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
              <h2 className="card-title">Permisos de la sesión</h2>
              <p className="card-description">
                {isAdmin
                  ? "Pulcro Suite se ejecuta con privilegios de administrador. Todas las operaciones de limpieza, registro y servicios están disponibles."
                  : "Pulcro Suite se ejecuta como usuario estándar. La mayoría de funciones operan con normalidad; las acciones del sistema requieren elevación."}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`badge ${isAdmin ? "badge-emerald" : "badge-amber"}`}
            >
              {isAdmin ? "Administrador" : "Usuario estándar"}
            </span>
            {!isAdmin && (
              <button
                type="button"
                onClick={() => void invoke("elevate_self").catch(() => {})}
                className="btn btn-primary btn-sm"
              >
                <ShieldCheck size={14} />
                <span>Elevar ahora (UAC)</span>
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
              Disponible sin elevación
            </div>
            <p style={{ color: "var(--text-secondary)", margin: 0 }}>
              Monitorización en tiempo real, listado de procesos, temporales de
              usuario, cachés de navegador, inicio HKCU, lanzador y tema.
            </p>
          </div>
          <div className="space-y-1 text-xs">
            <div
              className="font-semibold"
              style={{ color: "var(--text-primary)" }}
            >
              Requiere administrador
            </div>
            <p style={{ color: "var(--text-secondary)", margin: 0 }}>
              Temporales de Windows, caché de actualizaciones, claves HKLM,
              servicios de telemetría del sistema y liberación agresiva de RAM.
            </p>
          </div>
        </div>
      </section>

      {/* Estado de hooks del sistema */}
      <section className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="card-title">Estado de hooks de teclado</h2>
            <p className="card-description">
              El hook global{" "}
              <code
                className="rounded px-1 py-0.5 text-xs"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  color: "var(--text-primary)",
                }}
              >
                WH_KEYBOARD_LL
              </code>{" "}
              corre en un hilo dedicado en Rust sin asignaciones de heap en el
              callback.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`badge ${
                hooksStatus.hook_running ? "badge-emerald" : "badge-amber"
              }`}
            >
              {hooksStatus.hook_running ? "Hilo activo" : "Inactivo (0% CPU)"}
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={loadHooksStatus}
              disabled={loadingHooks}
              aria-label="Actualizar estado de hooks"
            >
              <RefreshCw
                size={13}
                className={loadingHooks ? "animate-spin-gpu" : undefined}
              />
              <span>Actualizar</span>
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
                  Hook del Lanzador
                </div>
                <div
                  className="truncate text-xs"
                  style={{ color: "var(--text-muted)" }}
                >
                  Apertura rápida por atajo global
                </div>
              </div>
            </div>
            <span
              className={`badge ${
                hooksStatus.launcher_hook_enabled ? "badge-blue" : ""
              }`}
            >
              {hooksStatus.launcher_hook_enabled ? "Activado" : "Desactivado"}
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
                  Remapeo de teclas Fn
                </div>
                <div
                  className="truncate text-xs"
                  style={{ color: "var(--text-muted)" }}
                >
                  Atajos multimedia en F1–F12
                </div>
              </div>
            </div>
            <span
              className={`badge ${
                hooksStatus.fn_remap_enabled ? "badge-violet" : ""
              }`}
            >
              {hooksStatus.fn_remap_enabled ? "Activado" : "Desactivado"}
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
