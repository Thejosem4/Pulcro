import React, { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Camera,
  Info,
  Keyboard as KeyboardIcon,
  Play,
  RotateCcw,
  Search,
  SkipBack,
  SkipForward,
  Sun,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { AppConfig, HooksStatus, KeyboardMapping } from "../types/ipc";
import { useI18n } from "../i18n";

interface KeyboardProps {
  config: AppConfig;
  onUpdateConfig: (patch: Partial<AppConfig>) => void | Promise<void>;
}

const ACTION_OPTIONS: { value: string; label: string }[] = [
  { value: "brightness_down", label: "Bajar brillo" },
  { value: "brightness_up", label: "Subir brillo" },
  { value: "search", label: "Buscar (Win+S)" },
  { value: "screenshot", label: "Captura de pantalla" },
  { value: "prev", label: "Pista anterior" },
  { value: "play_pause", label: "Reproducir / Pausar" },
  { value: "next", label: "Siguiente pista" },
  { value: "mute", label: "Silenciar" },
  { value: "vol_down", label: "Bajar volumen" },
  { value: "vol_up", label: "Subir volumen" },
  { value: "none", label: "Sin acción (normal)" },
];

const DEFAULT_MAPPINGS: KeyboardMapping[] = [
  { fkey: "F1", action: "brightness_down", label: "Bajar brillo", enabled: true },
  { fkey: "F2", action: "brightness_up", label: "Subir brillo", enabled: true },
  { fkey: "F3", action: "search", label: "Buscar", enabled: true },
  { fkey: "F4", action: "screenshot", label: "Captura de pantalla", enabled: true },
  { fkey: "F5", action: "none", label: "Sin acción", enabled: false },
  { fkey: "F6", action: "none", label: "Sin acción", enabled: false },
  { fkey: "F7", action: "prev", label: "Pista anterior", enabled: true },
  { fkey: "F8", action: "play_pause", label: "Reproducir / Pausar", enabled: true },
  { fkey: "F9", action: "next", label: "Siguiente pista", enabled: true },
  { fkey: "F10", action: "mute", label: "Silenciar", enabled: true },
  { fkey: "F11", action: "vol_down", label: "Bajar volumen", enabled: true },
  { fkey: "F12", action: "vol_up", label: "Subir volumen", enabled: true },
];

function getActionIcon(action: string) {
  switch (action) {
    case "brightness_down":
    case "brightness_up":
      return <Sun size={15} className="opacity-80" />;
    case "search":
      return <Search size={15} className="opacity-80" />;
    case "screenshot":
      return <Camera size={15} className="opacity-80" />;
    case "prev":
      return <SkipBack size={15} className="opacity-80" />;
    case "play_pause":
      return <Play size={15} className="opacity-80" />;
    case "next":
      return <SkipForward size={15} className="opacity-80" />;
    case "mute":
      return <VolumeX size={15} className="opacity-80" />;
    case "vol_down":
      return <Volume1 size={15} className="opacity-80" />;
    case "vol_up":
      return <Volume2 size={15} className="opacity-80" />;
    default:
      return <KeyboardIcon size={15} className="opacity-50" />;
  }
}

export default function Keyboard({ config, onUpdateConfig }: KeyboardProps) {
  const { tr } = useI18n();
  const [status, setStatus] = useState<HooksStatus>({
    hook_running: false,
    launcher_hook_enabled: config.launcher_hook_enabled,
    fn_remap_enabled: config.fn_remap_enabled,
  });
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const mappings =
    config.keyboard_mappings && config.keyboard_mappings.length === 12
      ? config.keyboard_mappings
      : DEFAULT_MAPPINGS;

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast((prev) => (prev === msg ? null : prev));
    }, 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    invoke<HooksStatus>("get_hooks_status")
      .then(setStatus)
      .catch(() => {});
  }, []);

  const syncBackend = useCallback(async (enabled: boolean) => {
    try {
      await invoke("set_fn_remap", { enabled });
    } catch {
      // Ignorar en modo navegador sin backend
    }
  }, []);

  const actionLabel = (action: string, fallback?: string): string => {
    switch (action) {
      case "brightness_down":
        return tr("Bajar brillo", "Brightness down");
      case "brightness_up":
        return tr("Subir brillo", "Brightness up");
      case "search":
        return tr("Buscar (Win+S)", "Search (Win+S)");
      case "screenshot":
        return tr("Captura de pantalla", "Screenshot");
      case "prev":
        return tr("Pista anterior", "Previous track");
      case "play_pause":
        return tr("Reproducir / Pausar", "Play / Pause");
      case "next":
        return tr("Siguiente pista", "Next track");
      case "mute":
        return tr("Silenciar", "Mute");
      case "vol_down":
        return tr("Bajar volumen", "Volume down");
      case "vol_up":
        return tr("Subir volumen", "Volume up");
      case "none":
        return tr("Sin acción (normal)", "No action (normal)");
      default:
        return fallback ?? action;
    }
  };

  const handleToggleGlobal = async () => {
    const next = !status.fn_remap_enabled;
    try {
      await invoke("set_fn_remap", { enabled: next });
      setStatus((prev) => ({ ...prev, fn_remap_enabled: next }));
      onUpdateConfig({ fn_remap_enabled: next });
      notify(
        next
          ? tr(
              "Remapeo multimedia F1-F12 activado",
              "F1-F12 media remapping enabled",
            )
          : tr(
              "Teclas F1-F12 restauradas al modo normal",
              "F1-F12 keys restored to normal mode",
            ),
      );
    } catch (err) {
      notify(
        tr(
          `Error al cambiar remapeo: ${String(err)}`,
          `Error changing remapping: ${String(err)}`,
        ),
      );
    }
  };

  const handleActionChange = async (fkey: string, action: string) => {
    const option = ACTION_OPTIONS.find((o) => o.value === action);
    const updated = mappings.map((m) =>
      m.fkey === fkey
        ? {
            ...m,
            action,
            label: option ? option.label : m.label,
            enabled: action !== "none",
          }
        : m,
    );
    await Promise.resolve(onUpdateConfig({ keyboard_mappings: updated }));
    await syncBackend(status.fn_remap_enabled);
  };

  const handleToggleRow = async (fkey: string) => {
    const updated = mappings.map((m) =>
      m.fkey === fkey ? { ...m, enabled: !m.enabled } : m,
    );
    await Promise.resolve(onUpdateConfig({ keyboard_mappings: updated }));
    await syncBackend(status.fn_remap_enabled);
  };

  const handleRestoreDefaults = async () => {
    const fresh = DEFAULT_MAPPINGS.map((m) => ({ ...m }));
    await Promise.resolve(onUpdateConfig({ keyboard_mappings: fresh }));
    await syncBackend(status.fn_remap_enabled);
    notify(
      tr(
        "Asignaciones F1-F12 restauradas a los valores predeterminados",
        "F1-F12 assignments restored to defaults",
      ),
    );
  };

  return (
    <div className="flex flex-col h-full p-6 overflow-y-auto">
      {/* Cabecera */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {tr("Teclado multimedia (F1–F12)", "Media Keyboard (F1–F12)")}
          </h1>
          <p className="text-sm opacity-70">
            {tr(
              "Remapea las teclas de función sin modificadores a controles rápidos estilo macOS.",
              "Remap unmodified function keys to macOS-style quick controls.",
            )}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleRestoreDefaults}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm border transition-colors cursor-pointer"
            style={{
              backgroundColor: "var(--bg-card)",
              borderColor: "var(--border-color)",
            }}
          >
            <RotateCcw size={15} />
            <span>{tr("Restaurar predeterminados", "Restore defaults")}</span>
          </button>

          <button
            type="button"
            onClick={handleToggleGlobal}
            className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-sm font-medium border transition-all cursor-pointer"
            style={{
              backgroundColor: status.fn_remap_enabled
                ? "rgba(16, 185, 129, 0.16)"
                : "var(--bg-card)",
              borderColor: status.fn_remap_enabled
                ? "rgba(16, 185, 129, 0.5)"
                : "var(--border-color)",
            }}
          >
            <span
              className="w-2 h-2 rounded-full"
              style={{
                backgroundColor: status.fn_remap_enabled ? "#10b981" : "#9ca3af",
              }}
            />
            <span>{tr("Remapeo F1–F12", "F1–F12 Remap")}</span>
            <span
              className="text-xs px-1.5 py-0.5 rounded-md font-semibold"
              style={{
                backgroundColor: status.fn_remap_enabled
                  ? "#10b981"
                  : "rgba(128,128,128,0.22)",
                color: status.fn_remap_enabled ? "#ffffff" : "inherit",
              }}
            >
              {status.fn_remap_enabled ? "ON" : "OFF"}
            </span>
          </button>
        </div>
      </div>

      {/* Nota de seguridad */}
      <div
        className="flex items-start gap-3 p-3.5 rounded-2xl border mb-5 text-xs leading-relaxed"
        style={{
          backgroundColor: "var(--accent-blue-soft)",
          borderColor: "var(--border-accent)",
        }}
      >
        <Info size={16} className="shrink-0 mt-0.5 text-blue-500" />
        <div className="opacity-85">
          <strong>{tr("Hook aislado y seguro:", "Isolated & safe hook:")}</strong>{" "}
          {tr("el controlador", "the")} <code>WH_KEYBOARD_LL</code>{" "}
          {tr(
            "se ejecuta en un hilo dedicado sin asignaciones de memoria. Las combinaciones con modificadores (",
            "handler runs on a dedicated thread with zero heap allocations. Modifier shortcuts (",
          )}
          <code>Alt+F4</code>, <code>Ctrl+F5</code>, <code>Shift+F10</code>
          {tr(
            ", etc.) siempre se entregan a Windows normalmente. Estado del hilo:",
            ", etc.) are always passed through to Windows normally. Thread status:",
          )}{" "}
          <span className="font-semibold">
            {status.hook_running
              ? tr("activo", "active")
              : tr("inactivo", "inactive")}
          </span>
          .
        </div>
      </div>

      {/* Tabla editable de teclas F1-F12 */}
      <div
        className="rounded-2xl border overflow-hidden"
        style={{
          backgroundColor: "var(--bg-card)",
          borderColor: "var(--border-color)",
        }}
      >
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr
              className="text-left text-xs uppercase tracking-wider opacity-65 border-b"
              style={{ borderColor: "var(--border-color, rgba(128,128,128,0.18))" }}
            >
              <th className="py-3 px-4 w-24">{tr("Tecla", "Key")}</th>
              <th className="py-3 px-4">{tr("Acción asignada", "Assigned action")}</th>
              <th className="py-3 px-4 hidden sm:table-cell">{tr("Descripción", "Description")}</th>
              <th className="py-3 px-4 text-right w-28">{tr("Activa", "Active")}</th>
            </tr>
          </thead>
          <tbody>
            {mappings.map((item) => {
              const isBright =
                item.action === "brightness_down" || item.action === "brightness_up";
              return (
                <tr
                  key={item.fkey}
                  className="border-b last:border-b-0 transition-colors"
                  style={{
                    borderColor: "var(--border-color, rgba(128,128,128,0.12))",
                    opacity: item.enabled ? 1 : 0.55,
                  }}
                >
                  <td className="py-2.5 px-4">
                    <span
                      className="inline-flex items-center justify-center min-w-[44px] px-2.5 py-1 rounded-lg border font-mono text-xs font-semibold shadow-xs"
                      style={{
                        backgroundColor: "var(--bg-elevated)",
                        borderColor: "var(--border-strong)",
                      }}
                    >
                      {item.fkey}
                    </span>
                  </td>
                  <td className="py-2.5 px-4">
                    <div className="flex items-center gap-2.5">
                      {getActionIcon(item.action)}
                      <select
                        value={item.action}
                        onChange={(e) =>
                          handleActionChange(item.fkey, e.target.value)
                        }
                        className="px-2.5 py-1.5 rounded-lg border bg-transparent text-sm outline-none cursor-pointer"
                        style={{
                          borderColor: "var(--border-color, rgba(128,128,128,0.28))",
                        }}
                      >
                        {ACTION_OPTIONS.map((opt) => (
                          <option
                            key={opt.value}
                            value={opt.value}
                            style={{ color: "#111827", backgroundColor: "#ffffff" }}
                          >
                            {actionLabel(opt.value, opt.label)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </td>
                  <td className="py-2.5 px-4 text-xs opacity-75 hidden sm:table-cell">
                    {actionLabel(item.action, item.label)}
                    {isBright && (
                      <span className="ml-2 opacity-60">
                        {tr(
                          "(requiere soporte de monitor compatible)",
                          "(requires compatible monitor support)",
                        )}
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleRow(item.fkey)}
                      className="relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer"
                      style={{
                        backgroundColor: item.enabled
                          ? "#3b82f6"
                          : "rgba(128,128,128,0.32)",
                      }}
                      aria-label={tr(
                        `Activar o desactivar ${item.fkey}`,
                        `Enable or disable ${item.fkey}`,
                      )}
                    >
                      <span
                        className="inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform"
                        style={{
                          transform: item.enabled
                            ? "translateX(18px)"
                            : "translateX(3px)",
                        }}
                      />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Toast */}
      {toast && (
        <div
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl border text-xs font-medium shadow-lg"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-strong)",
            color: "var(--text-primary)",
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
