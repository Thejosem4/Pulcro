import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  CheckCircle2,
  Image as ImageIcon,
  Layers,
  Monitor,
  Moon,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Zap,
} from "lucide-react";
import { DesktopState } from "../types/ipc";

export default function Desktop() {
  const [state, setState] = useState<DesktopState | null>(null);
  const [wallpaperInput, setWallpaperInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadState = async () => {
    try {
      const s = await invoke<DesktopState>("get_desktop_state");
      setState(s);
      setWallpaperInput(s.wallpaper_path || "");
    } catch (err) {
      setError(`Error cargando configuración del escritorio: ${String(err)}`);
    }
  };

  useEffect(() => {
    loadState();
  }, []);

  const updateSetting = async (key: string, value: unknown) => {
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const next = await invoke<DesktopState>("apply_desktop_setting", {
        key,
        value,
      });
      setState(next);
      setWallpaperInput(next.wallpaper_path || "");
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const applyPreset = async (preset: "minimal" | "ultralight") => {
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const next = await invoke<DesktopState>("apply_desktop_preset", {
        preset,
      });
      setState(next);
      setStatusMsg(
        preset === "minimal"
          ? "Preset Minimalista (Launchpad) aplicado."
          : "Preset Ultraligero (Ahorro RAM/GPU) aplicado.",
      );
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const restoreOriginal = async () => {
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const next = await invoke<DesktopState>("restore_desktop_backup");
      setState(next);
      setWallpaperInput(next.wallpaper_path || "");
      setStatusMsg("Valores originales de Windows restaurados desde el respaldo.");
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const restartExplorer = async () => {
    setBusy(true);
    setError(null);
    try {
      await invoke("restart_explorer_shell");
      setStatusMsg("Explorador de Windows reiniciado.");
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2.5">
            <Monitor size={22} />
            <span>Escritorio y Barra de Tareas</span>
          </h1>
          <p className="text-sm opacity-70">
            Personalización nativa vía Registro/Win32 con respaldo automático en{" "}
            <code className="text-xs">%APPDATA%\Pulcro\desktop_backup.json</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={restartExplorer}
            disabled={busy}
            className="btn btn-secondary text-xs"
            title="Útil si alguna compilación de Windows 11 tarda en refrescar la barra"
          >
            <RefreshCw size={14} />
            <span>Reiniciar Explorador</span>
          </button>
          <button
            type="button"
            onClick={restoreOriginal}
            disabled={busy || !state?.has_backup}
            className="btn btn-secondary text-xs"
          >
            <RotateCcw size={14} />
            <span>Restaurar valores de Windows</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          className="card flex items-center gap-2.5 text-sm"
          style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
        >
          <AlertTriangle size={16} />
          <span>{error}</span>
        </div>
      )}

      {statusMsg && (
        <div
          className="card flex items-center gap-2.5 text-sm"
          style={{ borderColor: "var(--success)", color: "var(--success)" }}
        >
          <CheckCircle2 size={16} />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Presets de 1 clic */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => applyPreset("minimal")}
          disabled={busy}
          className="card text-left hover:border-blue-500/50 transition-colors cursor-pointer space-y-1"
        >
          <div className="font-semibold text-sm flex items-center gap-2">
            <Sparkles size={15} style={{ color: "var(--accent)" }} />
            <span>Estilo Minimalista (Launchpad)</span>
          </div>
          <p className="text-xs opacity-70">
            Oculta iconos del escritorio, barra centrada, búsqueda en icono, sin widgets y modo oscuro transparente.
          </p>
        </button>

        <button
          type="button"
          onClick={() => applyPreset("ultralight")}
          disabled={busy}
          className="card text-left hover:border-emerald-500/50 transition-colors cursor-pointer space-y-1"
        >
          <div className="font-semibold text-sm flex items-center gap-2">
            <Zap size={15} style={{ color: "var(--success)" }} />
            <span>Modo Ultraligero (Ahorro RAM/GPU)</span>
          </div>
          <p className="text-xs opacity-70">
            Desactiva transparencia, búsqueda/widgets y efectos visuales innecesarios.
          </p>
        </button>

        <button
          type="button"
          onClick={restoreOriginal}
          disabled={busy || !state?.has_backup}
          className="card text-left hover:border-amber-500/50 transition-colors cursor-pointer space-y-1 disabled:opacity-50"
        >
          <div className="font-semibold text-sm flex items-center gap-2">
            <RotateCcw size={15} style={{ color: "var(--warning)" }} />
            <span>Restaurar valores originales</span>
          </div>
          <p className="text-xs opacity-70">
            {state?.has_backup
              ? "Aplica exactamente el respaldo guardado antes del primer cambio."
              : "El respaldo se creará automáticamente al aplicar tu primer cambio."}
          </p>
        </button>
      </div>

      {state && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Escritorio y Tema */}
          <div className="card space-y-4">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Moon size={16} />
              <span>Escritorio y Apariencia</span>
            </h2>

            <label className="flex items-center justify-between text-sm cursor-pointer">
              <span>Ocultar iconos del escritorio</span>
              <input
                type="checkbox"
                checked={state.hide_desktop_icons}
                disabled={busy}
                onChange={(e) =>
                  updateSetting("hide_desktop_icons", e.target.checked)
                }
              />
            </label>

            <label className="flex items-center justify-between text-sm cursor-pointer">
              <span>Ocultar Papelera de reciclaje</span>
              <input
                type="checkbox"
                checked={state.hide_recycle_bin}
                disabled={busy}
                onChange={(e) =>
                  updateSetting("hide_recycle_bin", e.target.checked)
                }
              />
            </label>

            <label className="flex items-center justify-between text-sm cursor-pointer">
              <span>Ocultar carpeta de usuario en escritorio</span>
              <input
                type="checkbox"
                checked={state.hide_user_files}
                disabled={busy}
                onChange={(e) =>
                  updateSetting("hide_user_files", e.target.checked)
                }
              />
            </label>

            <label className="flex items-center justify-between text-sm cursor-pointer">
              <span>Modo oscuro en aplicaciones de Windows</span>
              <input
                type="checkbox"
                checked={state.apps_dark_mode}
                disabled={busy}
                onChange={(e) =>
                  updateSetting("apps_dark_mode", e.target.checked)
                }
              />
            </label>

            <label className="flex items-center justify-between text-sm cursor-pointer">
              <span>Modo oscuro en barra y sistema</span>
              <input
                type="checkbox"
                checked={state.system_dark_mode}
                disabled={busy}
                onChange={(e) =>
                  updateSetting("system_dark_mode", e.target.checked)
                }
              />
            </label>

            <div className="pt-2 border-t space-y-2" style={{ borderColor: "var(--border)" }}>
              <label className="text-xs font-medium opacity-80 flex items-center gap-1.5">
                <ImageIcon size={14} />
                <span>Fondo de pantalla (ruta de imagen)</span>
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={wallpaperInput}
                  onChange={(e) => setWallpaperInput(e.target.value)}
                  className="input flex-1 text-xs"
                  placeholder="C:\Windows\Web\Wallpaper\..."
                />
                <button
                  type="button"
                  onClick={() => updateSetting("wallpaper_path", wallpaperInput)}
                  disabled={busy}
                  className="btn btn-secondary text-xs"
                >
                  Aplicar
                </button>
              </div>
            </div>
          </div>

          {/* Barra de Tareas */}
          <div className="card space-y-4">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Layers size={16} />
              <span>Barra de Tareas</span>
            </h2>

            <div className="flex items-center justify-between text-sm">
              <span>Alineación de iconos</span>
              <select
                value={state.taskbar_centered ? "center" : "left"}
                disabled={busy}
                onChange={(e) =>
                  updateSetting("taskbar_centered", e.target.value === "center")
                }
                className="select text-xs"
              >
                <option value="center">Centrada</option>
                <option value="left">Izquierda</option>
              </select>
            </div>

            <div className="flex items-center justify-between text-sm">
              <span>Caja de búsqueda</span>
              <select
                value={state.searchbox_mode}
                disabled={busy}
                onChange={(e) =>
                  updateSetting("searchbox_mode", Number(e.target.value))
                }
                className="select text-xs"
              >
                <option value={0}>Oculta</option>
                <option value={1}>Solo icono</option>
                <option value={2}>Icono y etiqueta</option>
                <option value={3}>Caja completa</option>
              </select>
            </div>

            <label className="flex items-center justify-between text-sm cursor-pointer">
              <span>Mostrar botón Vista de tareas</span>
              <input
                type="checkbox"
                checked={state.show_task_view}
                disabled={busy}
                onChange={(e) =>
                  updateSetting("show_task_view", e.target.checked)
                }
              />
            </label>

            <label className="flex items-center justify-between text-sm cursor-pointer">
              <span>Mostrar Widgets</span>
              <input
                type="checkbox"
                checked={state.show_widgets}
                disabled={busy}
                onChange={(e) =>
                  updateSetting("show_widgets", e.target.checked)
                }
              />
            </label>

            <label className="flex items-center justify-between text-sm cursor-pointer">
              <span>Transparencia de Windows (Acrílico)</span>
              <input
                type="checkbox"
                checked={state.transparency_enabled}
                disabled={busy}
                onChange={(e) =>
                  updateSetting("transparency_enabled", e.target.checked)
                }
              />
            </label>

            <div
              className="pt-3 border-t space-y-3"
              style={{ borderColor: "var(--border)" }}
            >
              <label className="flex items-center justify-between text-sm cursor-pointer">
                <span>Ocultar barra automáticamente</span>
                <input
                  type="checkbox"
                  checked={state.taskbar_autohide ?? false}
                  disabled={busy}
                  onChange={(e) =>
                    updateSetting("taskbar_autohide", e.target.checked)
                  }
                />
              </label>

              <div className="flex items-center justify-between text-sm gap-2">
                <span>Combinar botones</span>
                <select
                  value={state.taskbar_glom_level ?? 0}
                  disabled={busy}
                  onChange={(e) =>
                    updateSetting("taskbar_glom_level", Number(e.target.value))
                  }
                  className="select text-xs max-w-[200px]"
                >
                  <option value={0}>Siempre</option>
                  <option value={1}>Solo si está llena</option>
                  <option value={2}>Nunca</option>
                </select>
              </div>

              <label className="flex items-center justify-between text-sm cursor-pointer">
                <span>Mostrar segundos en el reloj</span>
                <input
                  type="checkbox"
                  checked={state.show_seconds_clock ?? false}
                  disabled={busy}
                  onChange={(e) =>
                    updateSetting("show_seconds_clock", e.target.checked)
                  }
                />
              </label>

              <label className="flex items-center justify-between text-sm cursor-pointer">
                <span>“Finalizar tarea” en menú contextual</span>
                <input
                  type="checkbox"
                  checked={state.taskbar_end_task ?? false}
                  disabled={busy}
                  onChange={(e) =>
                    updateSetting("taskbar_end_task", e.target.checked)
                  }
                />
              </label>

              <label className="flex items-center justify-between text-sm cursor-pointer">
                <span>Mostrar barra en todos los monitores</span>
                <input
                  type="checkbox"
                  checked={state.mm_taskbar_enabled ?? true}
                  disabled={busy}
                  onChange={(e) =>
                    updateSetting("mm_taskbar_enabled", e.target.checked)
                  }
                />
              </label>

              <label className="flex items-center justify-between text-sm cursor-pointer">
                <span>Mostrar insignias en aplicaciones</span>
                <input
                  type="checkbox"
                  checked={state.taskbar_badges ?? true}
                  disabled={busy}
                  onChange={(e) =>
                    updateSetting("taskbar_badges", e.target.checked)
                  }
                />
              </label>

              <label className="flex items-center justify-between text-sm cursor-pointer">
                <span>Parpadear iconos con notificaciones</span>
                <input
                  type="checkbox"
                  checked={state.taskbar_flashing ?? true}
                  disabled={busy}
                  onChange={(e) =>
                    updateSetting("taskbar_flashing", e.target.checked)
                  }
                />
              </label>

              <div className="space-y-1">
                <label className="flex items-center justify-between text-sm cursor-pointer">
                  <span>Color de acento de Windows en la barra</span>
                  <input
                    type="checkbox"
                    checked={state.taskbar_color_prevalence ?? false}
                    disabled={busy}
                    onChange={(e) =>
                      updateSetting("taskbar_color_prevalence", e.target.checked)
                    }
                  />
                </label>
                {!state.system_dark_mode && (
                  <p className="text-xs opacity-65">
                    Requiere activar “Modo oscuro en barra y sistema” para que Windows muestre el color de acento.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
