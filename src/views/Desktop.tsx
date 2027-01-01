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
import { useI18n } from "../i18n";

export default function Desktop() {
  const { tr } = useI18n();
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
      setError(
        tr(
          `Error cargando configuración del escritorio: ${String(err)}`,
          `Error loading desktop settings: ${String(err)}`,
        ),
      );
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
          ? tr(
              "Preset Minimalista (Launchpad) aplicado.",
              "Minimalist (Launchpad) preset applied.",
            )
          : tr(
              "Preset Ultraligero (Ahorro RAM/GPU) aplicado.",
              "Ultralight (RAM/GPU Saver) preset applied.",
            ),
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
      setStatusMsg(
        tr(
          "Valores originales de Windows restaurados desde el respaldo.",
          "Original Windows values restored from backup.",
        ),
      );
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
      setStatusMsg(
        tr("Explorador de Windows reiniciado.", "Windows Explorer restarted."),
      );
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
            <span>{tr("Escritorio y Barra de Tareas", "Desktop & Taskbar")}</span>
          </h1>
          <p className="text-sm opacity-70">
            {tr(
              "Personalización nativa vía Registro/Win32 con respaldo automático en",
              "Native customization via Registry/Win32 with automatic backup in",
            )}{" "}
            <code className="text-xs">%APPDATA%\Pulcro\desktop_backup.json</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={restartExplorer}
            disabled={busy}
            className="btn btn-secondary text-xs"
            title={tr(
              "Útil si alguna compilación de Windows 11 tarda en refrescar la barra",
              "Useful if a Windows 11 build takes time to refresh the taskbar",
            )}
          >
            <RefreshCw size={14} />
            <span>{tr("Reiniciar Explorador", "Restart Explorer")}</span>
          </button>
          <button
            type="button"
            onClick={restoreOriginal}
            disabled={busy || !state?.has_backup}
            className="btn btn-secondary text-xs"
          >
            <RotateCcw size={14} />
            <span>{tr("Restaurar valores de Windows", "Restore Windows defaults")}</span>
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
            <span>{tr("Estilo Minimalista (Launchpad)", "Minimalist Style (Launchpad)")}</span>
          </div>
          <p className="text-xs opacity-70">
            {tr(
              "Oculta iconos del escritorio, barra centrada, búsqueda en icono, sin widgets y modo oscuro transparente.",
              "Hides desktop icons, centers taskbar, sets search to icon, disables widgets and enables transparent dark mode.",
            )}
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
            <span>{tr("Modo Ultraligero (Ahorro RAM/GPU)", "Ultralight Mode (RAM/GPU Saver)")}</span>
          </div>
          <p className="text-xs opacity-70">
            {tr(
              "Desactiva transparencia, búsqueda/widgets y efectos visuales innecesarios.",
              "Disables transparency, search/widgets and unnecessary visual effects.",
            )}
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
            <span>{tr("Restaurar valores originales", "Restore original values")}</span>
          </div>
          <p className="text-xs opacity-70">
            {state?.has_backup
              ? tr(
                  "Aplica exactamente el respaldo guardado antes del primer cambio.",
                  "Applies the exact backup saved before your first change.",
                )
              : tr(
                  "El respaldo se creará automáticamente al aplicar tu primer cambio.",
                  "A backup will be created automatically when you apply your first change.",
                )}
          </p>
        </button>
      </div>

      {state && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Escritorio y Tema */}
          <div className="card space-y-4">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Moon size={16} />
              <span>{tr("Escritorio y Apariencia", "Desktop & Appearance")}</span>
            </h2>

            <label className="flex items-center justify-between text-sm cursor-pointer">
              <span>{tr("Ocultar iconos del escritorio", "Hide desktop icons")}</span>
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
              <span>{tr("Ocultar Papelera de reciclaje", "Hide Recycle Bin")}</span>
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
              <span>{tr("Ocultar carpeta de usuario en escritorio", "Hide user folder on desktop")}</span>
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
              <span>{tr("Modo oscuro en aplicaciones de Windows", "Dark mode for Windows apps")}</span>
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
              <span>{tr("Modo oscuro en barra y sistema", "Dark mode for taskbar & system")}</span>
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
                <span>{tr("Fondo de pantalla (ruta de imagen)", "Wallpaper (image path)")}</span>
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
                  {tr("Aplicar", "Apply")}
                </button>
              </div>
            </div>
          </div>

          {/* Barra de Tareas */}
          <div className="card space-y-4">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Layers size={16} />
              <span>{tr("Barra de Tareas", "Taskbar")}</span>
            </h2>

            <div className="flex items-center justify-between text-sm">
              <span>{tr("Alineación de iconos", "Icon alignment")}</span>
              <select
                value={state.taskbar_centered ? "center" : "left"}
                disabled={busy}
                onChange={(e) =>
                  updateSetting("taskbar_centered", e.target.value === "center")
                }
                className="select text-xs"
              >
                <option value="center">{tr("Centrada", "Centered")}</option>
                <option value="left">{tr("Izquierda", "Left")}</option>
              </select>
            </div>

            <div className="flex items-center justify-between text-sm">
              <span>{tr("Caja de búsqueda", "Search box")}</span>
              <select
                value={state.searchbox_mode}
                disabled={busy}
                onChange={(e) =>
                  updateSetting("searchbox_mode", Number(e.target.value))
                }
                className="select text-xs"
              >
                <option value={0}>{tr("Oculta", "Hidden")}</option>
                <option value={1}>{tr("Solo icono", "Icon only")}</option>
                <option value={2}>{tr("Icono y etiqueta", "Icon and label")}</option>
                <option value={3}>{tr("Caja completa", "Full box")}</option>
              </select>
            </div>

            <label className="flex items-center justify-between text-sm cursor-pointer">
              <span>{tr("Mostrar botón Vista de tareas", "Show Task View button")}</span>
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
              <span>{tr("Mostrar Widgets", "Show Widgets")}</span>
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
              <span>{tr("Transparencia de Windows (Acrílico)", "Windows transparency (Acrylic)")}</span>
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
                <span>{tr("Ocultar barra automáticamente", "Auto-hide taskbar")}</span>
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
                <span>{tr("Combinar botones", "Combine buttons")}</span>
                <select
                  value={state.taskbar_glom_level ?? 0}
                  disabled={busy}
                  onChange={(e) =>
                    updateSetting("taskbar_glom_level", Number(e.target.value))
                  }
                  className="select text-xs max-w-[200px]"
                >
                  <option value={0}>{tr("Siempre", "Always")}</option>
                  <option value={1}>{tr("Solo si está llena", "When full")}</option>
                  <option value={2}>{tr("Nunca", "Never")}</option>
                </select>
              </div>

              <label className="flex items-center justify-between text-sm cursor-pointer">
                <span>{tr("Mostrar segundos en el reloj", "Show seconds in clock")}</span>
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
                <span>{tr("“Finalizar tarea” en menú contextual", "“End task” in context menu")}</span>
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
                <span>{tr("Mostrar barra en todos los monitores", "Show taskbar on all monitors")}</span>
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
                <span>{tr("Mostrar insignias en aplicaciones", "Show badges on apps")}</span>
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
                <span>{tr("Parpadear iconos con notificaciones", "Flash icons on notifications")}</span>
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
                  <span>{tr("Color de acento de Windows en la barra", "Windows accent color on taskbar")}</span>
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
                    {tr(
                      "Requiere activar “Modo oscuro en barra y sistema” para que Windows muestre el color de acento.",
                      "Requires enabling “Dark mode for taskbar & system” for Windows to show the accent color.",
                    )}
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
