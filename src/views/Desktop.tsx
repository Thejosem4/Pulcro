import React, { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Monitor,
  Palette,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Zap,
} from "lucide-react";
import { DesktopState } from "../types/ipc";
import { useI18n } from "../i18n";

type PresetId = "minimal" | "ultralight";

type ProfileStatus = "active" | "custom" | "inactive";

interface ProfileDiffItem {
  label: string;
  current: string;
  target: string;
  changed: boolean;
}

export default function Desktop() {
  const { tr } = useI18n();
  const [state, setState] = useState<DesktopState | null>(null);
  const [wallpaperInput, setWallpaperInput] = useState("");
  const [accentInput, setAccentInput] = useState("#0078d4");
  const [bgColorInput, setBgColorInput] = useState("#000000");
  const [previewPreset, setPreviewPreset] = useState<PresetId | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [wallpaperPreview, setWallpaperPreview] = useState<string | null>(null);
  const [imgError, setImgError] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    const path = state?.wallpaper_path ?? "";
    if (!path) {
      setWallpaperPreview(null);
      return;
    }
    invoke<string | null>("get_wallpaper_preview", { path })
      .then((dataUrl) => {
        if (!cancelled) {
          setWallpaperPreview(dataUrl);
          setImgError(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setWallpaperPreview(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [state?.wallpaper_path]);

  const openWindowsTaskbarSettings = async () => {
    try {
      await invoke("open_taskbar_settings");
    } catch (err) {
      setError(String(err));
    }
  };

  const loadState = async () => {
    try {
      const s = await invoke<DesktopState>("get_desktop_state");
      setState(s);
      setWallpaperInput(s.wallpaper_path || "");
      setAccentInput(s.accent_color || "#0078d4");
      setBgColorInput(s.wallpaper_color || "#000000");
      setImgError(false);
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
      if (next.accent_color) setAccentInput(next.accent_color);
      if (next.wallpaper_color) setBgColorInput(next.wallpaper_color);
      setImgError(false);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const applyPreset = async (preset: PresetId) => {
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const next = await invoke<DesktopState>("apply_desktop_preset", {
        preset,
      });
      setState(next);
      setPreviewPreset(null);
      setStatusMsg(
        preset === "minimal"
          ? tr(
              "Perfil Minimalista (Launchpad) aplicado.",
              "Minimalist (Launchpad) profile applied.",
            )
          : tr(
              "Perfil Ultraligero aplicado (efectos visuales reducidos).",
              "Ultralight profile applied (reduced visual effects).",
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
      if (next.accent_color) setAccentInput(next.accent_color);
      if (next.wallpaper_color) setBgColorInput(next.wallpaper_color);
      setPreviewPreset(null);
      setImgError(false);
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

  const handleBrowseWallpaper = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // In Tauri/WebView2, File may expose a native path on some setups; otherwise inform user.
    const maybePath = (file as File & { path?: string }).path;
    if (maybePath) {
      setWallpaperInput(maybePath);
      setImgError(false);
    } else {
      setStatusMsg(
        tr(
          `Archivo seleccionado: "${file.name}". Pega la ruta completa en el campo si el navegador no la expone automáticamente.`,
          `Selected file: "${file.name}". Paste the full path in the field if the browser does not expose it automatically.`,
        ),
      );
    }
    e.target.value = "";
  };

  const profileDiffs = useMemo(() => {
    if (!state) return null;
    const onOff = (v: boolean) => (v ? tr("activado", "on") : tr("desactivado", "off"));
    const visHid = (hide: boolean) => (hide ? tr("ocultos", "hidden") : tr("visibles", "visible"));
    const searchLabel = (m: number) => {
      if (m === 0) return tr("oculta", "hidden");
      if (m === 1) return tr("solo icono", "icon only");
      if (m === 2) return tr("icono y etiqueta", "icon & label");
      return tr("caja completa", "full box");
    };

    const minimal: ProfileDiffItem[] = [
      {
        label: tr("Iconos del escritorio", "Desktop icons"),
        current: visHid(state.hide_desktop_icons),
        target: tr("ocultos", "hidden"),
        changed: !state.hide_desktop_icons,
      },
      {
        label: tr("Barra de tareas", "Taskbar alignment"),
        current: state.taskbar_centered ? tr("centrada", "centered") : tr("izquierda", "left"),
        target: tr("centrada", "centered"),
        changed: !state.taskbar_centered,
      },
      {
        label: tr("Caja de búsqueda", "Search box"),
        current: searchLabel(state.searchbox_mode),
        target: tr("solo icono", "icon only"),
        changed: state.searchbox_mode !== 1,
      },
      {
        label: tr("Vista de tareas", "Task View"),
        current: onOff(state.show_task_view),
        target: tr("desactivado", "off"),
        changed: state.show_task_view,
      },
      {
        label: tr("Widgets", "Widgets"),
        current: onOff(state.show_widgets),
        target: tr("desactivado", "off"),
        changed: state.show_widgets,
      },
      {
        label: tr("Modo oscuro (apps)", "Dark mode (apps)"),
        current: onOff(state.apps_dark_mode),
        target: tr("activado", "on"),
        changed: !state.apps_dark_mode,
      },
      {
        label: tr("Modo oscuro (sistema)", "Dark mode (system)"),
        current: onOff(state.system_dark_mode),
        target: tr("activado", "on"),
        changed: !state.system_dark_mode,
      },
      {
        label: tr("Transparencia", "Transparency"),
        current: onOff(state.transparency_enabled),
        target: tr("activado", "on"),
        changed: !state.transparency_enabled,
      },
    ];

    const ultralight: ProfileDiffItem[] = [
      {
        label: tr("Caja de búsqueda", "Search box"),
        current: searchLabel(state.searchbox_mode),
        target: tr("oculta", "hidden"),
        changed: state.searchbox_mode !== 0,
      },
      {
        label: tr("Vista de tareas", "Task View"),
        current: onOff(state.show_task_view),
        target: tr("desactivado", "off"),
        changed: state.show_task_view,
      },
      {
        label: tr("Widgets", "Widgets"),
        current: onOff(state.show_widgets),
        target: tr("desactivado", "off"),
        changed: state.show_widgets,
      },
      {
        label: tr("Transparencia", "Transparency"),
        current: onOff(state.transparency_enabled),
        target: tr("desactivado", "off"),
        changed: state.transparency_enabled,
      },
      {
        label: tr("Animaciones", "Animations"),
        current: onOff(state.animations_enabled ?? true),
        target: tr("desactivado", "off"),
        changed: state.animations_enabled ?? true,
      },
      {
        label: tr("Sombras", "Shadows"),
        current: onOff(state.shadows_enabled ?? true),
        target: tr("desactivado", "off"),
        changed: state.shadows_enabled ?? true,
      },
    ];

    const statusOf = (items: ProfileDiffItem[]): ProfileStatus => {
      const changedCount = items.filter((i) => i.changed).length;
      if (changedCount === 0) return "active";
      if (changedCount < items.length) return "custom";
      return "inactive";
    };

    return {
      minimal: { items: minimal, status: statusOf(minimal) },
      ultralight: { items: ultralight, status: statusOf(ultralight) },
    };
  }, [state, tr]);

  const statusBadge = (status: ProfileStatus) => {
    if (status === "active") {
      return (
        <span
          className="text-[10px] font-medium px-2 py-0.5 rounded-full"
          style={{
            background: "rgba(34,197,94,0.16)",
            color: "var(--success)",
          }}
        >
          {tr("Activo", "Active")}
        </span>
      );
    }
    if (status === "custom") {
      return (
        <span
          className="text-[10px] font-medium px-2 py-0.5 rounded-full"
          style={{
            background: "rgba(245,158,11,0.16)",
            color: "var(--warning)",
          }}
        >
          {tr("Personalizado", "Custom")}
        </span>
      );
    }
    return (
      <span className="text-[10px] font-medium px-2 py-0.5 rounded-full opacity-60 border" style={{ borderColor: "var(--border)" }}>
        {tr("No aplicado", "Not applied")}
      </span>
    );
  };

  const restartBadge = (
    <span
      className="text-[10px] px-1.5 py-0.5 rounded border opacity-75 ml-2"
      style={{ borderColor: "var(--border)" }}
    >
      {tr("Requiere reiniciar Explorador", "Requires Explorer restart")}
    </span>
  );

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
              "Útil para aplicar cambios del menú contextual clásico o refrescar la barra de tareas",
              "Useful to apply classic context menu changes or refresh the taskbar",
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

      {/* 1. Perfiles rápidos con estado real y vista previa */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div
          className="card text-left space-y-2 transition-colors"
          style={
            profileDiffs?.minimal.status === "active"
              ? { borderColor: "var(--success)" }
              : previewPreset === "minimal"
                ? { borderColor: "var(--accent)" }
                : undefined
          }
        >
          <div className="flex items-center justify-between gap-2">
            <div className="font-semibold text-sm flex items-center gap-2">
              <Sparkles size={15} style={{ color: "var(--accent)" }} />
              <span>{tr("Minimalista (Launchpad)", "Minimalist (Launchpad)")}</span>
            </div>
            {profileDiffs && statusBadge(profileDiffs.minimal.status)}
          </div>
          <p className="text-xs opacity-70">
            {tr(
              "Oculta iconos del escritorio, barra centrada, búsqueda en icono, sin widgets y modo oscuro transparente.",
              "Hides desktop icons, centers taskbar, sets search to icon, disables widgets and enables transparent dark mode.",
            )}
          </p>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                setPreviewPreset(previewPreset === "minimal" ? null : "minimal")
              }
              className="btn btn-secondary text-xs"
            >
              {tr("Vista previa", "Preview")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => applyPreset("minimal")}
              className="btn btn-primary text-xs"
            >
              {tr("Aplicar perfil", "Apply profile")}
            </button>
          </div>
        </div>

        <div
          className="card text-left space-y-2 transition-colors"
          style={
            profileDiffs?.ultralight.status === "active"
              ? { borderColor: "var(--success)" }
              : previewPreset === "ultralight"
                ? { borderColor: "var(--accent)" }
                : undefined
          }
        >
          <div className="flex items-center justify-between gap-2">
            <div className="font-semibold text-sm flex items-center gap-2">
              <Zap size={15} style={{ color: "var(--success)" }} />
              <span>{tr("Modo Ultraligero", "Ultralight Mode")}</span>
            </div>
            {profileDiffs && statusBadge(profileDiffs.ultralight.status)}
          </div>
          <p className="text-xs opacity-70">
            {tr(
              "Desactiva animaciones, sombras, transparencia, búsqueda y widgets para una interfaz más directa.",
              "Turns off animations, shadows, transparency, search and widgets for a simpler interface.",
            )}
          </p>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                setPreviewPreset(
                  previewPreset === "ultralight" ? null : "ultralight",
                )
              }
              className="btn btn-secondary text-xs"
            >
              {tr("Vista previa", "Preview")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => applyPreset("ultralight")}
              className="btn btn-primary text-xs"
            >
              {tr("Aplicar perfil", "Apply profile")}
            </button>
          </div>
        </div>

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

      {/* Panel de vista previa de cambios */}
      {previewPreset && profileDiffs && (
        <div className="card space-y-3" style={{ borderColor: "var(--accent)" }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              {previewPreset === "minimal"
                ? tr(
                    "Vista previa: Perfil Minimalista (Launchpad)",
                    "Preview: Minimalist (Launchpad) Profile",
                  )
                : tr(
                    "Vista previa: Modo Ultraligero",
                    "Preview: Ultralight Mode",
                  )}
            </h3>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setPreviewPreset(null)}
                className="btn btn-secondary text-xs"
              >
                {tr("Cancelar", "Cancel")}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => applyPreset(previewPreset)}
                className="btn btn-primary text-xs"
              >
                {tr("Aplicar perfil", "Apply profile")}
              </button>
            </div>
          </div>

          <ul className="space-y-1.5 text-xs">
            {profileDiffs[previewPreset].items.map((item) => (
              <li
                key={item.label}
                className="flex items-center justify-between gap-3 py-1 border-b last:border-b-0"
                style={{ borderColor: "var(--border)" }}
              >
                <span className="font-medium">{item.label}</span>
                <span className={item.changed ? "opacity-100" : "opacity-55"}>
                  {item.changed
                    ? `${item.current} → ${item.target}`
                    : `${item.current} (${tr("sin cambios", "no change")})`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {state && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* 2. Apariencia */}
          <div className="card space-y-4">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Palette size={16} />
              <span>{tr("Apariencia", "Appearance")}</span>
            </h2>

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

            <div className="flex items-center justify-between text-sm gap-2">
              <span>{tr("Color de acento de Windows", "Windows accent color")}</span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={accentInput}
                  disabled={busy}
                  onChange={(e) => setAccentInput(e.target.value)}
                  className="w-8 h-7 rounded cursor-pointer border bg-transparent"
                  style={{ borderColor: "var(--border)" }}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => updateSetting("accent_color", accentInput)}
                  className="btn btn-secondary text-xs"
                >
                  {tr("Aplicar", "Apply")}
                </button>
              </div>
            </div>

            <div className="pt-2 border-t space-y-3" style={{ borderColor: "var(--border)" }}>
              <div className="text-xs font-medium opacity-70">
                {tr("Efectos visuales", "Visual effects")}
              </div>
              <label className="flex items-center justify-between text-sm cursor-pointer">
                <span>{tr("Animaciones", "Animations")}</span>
                <input
                  type="checkbox"
                  checked={state.animations_enabled ?? true}
                  disabled={busy}
                  onChange={(e) =>
                    updateSetting("animations_enabled", e.target.checked)
                  }
                />
              </label>

              <label className="flex items-center justify-between text-sm cursor-pointer">
                <span>{tr("Sombras en iconos y listas", "Shadows on icons & lists")}</span>
                <input
                  type="checkbox"
                  checked={state.shadows_enabled ?? true}
                  disabled={busy}
                  onChange={(e) =>
                    updateSetting("shadows_enabled", e.target.checked)
                  }
                />
              </label>
            </div>
          </div>

          {/* 3. Fondo de escritorio */}
          <div className="card space-y-4">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <ImageIcon size={16} />
              <span>{tr("Fondo de escritorio", "Wallpaper")}</span>
            </h2>

            <div className="space-y-2">
              <label className="text-xs font-medium opacity-80">
                {tr("Ruta de la imagen", "Image path")}
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={wallpaperInput}
                  onChange={(e) => {
                    setWallpaperInput(e.target.value);
                    setImgError(false);
                  }}
                  className="input flex-1 text-xs"
                  placeholder="C:\Windows\Web\Wallpaper\..."
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleBrowseWallpaper}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => fileInputRef.current?.click()}
                  className="btn btn-secondary text-xs flex items-center gap-1"
                >
                  <FolderOpen size={13} />
                  <span>{tr("Examinar", "Browse")}</span>
                </button>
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

            {/* Miniatura o color sólido */}
            <div
              className="rounded-lg overflow-hidden border h-28 flex items-center justify-center"
              style={{
                borderColor: "var(--border)",
                background: bgColorInput,
              }}
            >
              {wallpaperPreview && !imgError ? (
                <img
                  src={wallpaperPreview}
                  alt={tr("Vista previa del fondo", "Wallpaper preview")}
                  className={
                    state.wallpaper_style === "fit"
                      ? "w-full h-full object-contain"
                      : state.wallpaper_style === "center"
                        ? "w-full h-full object-none"
                        : "w-full h-full object-cover"
                  }
                  onError={() => setImgError(true)}
                />
              ) : (
                <span className="text-xs px-2 py-1 rounded bg-black/40 text-white">
                  {state.wallpaper_path
                    ? tr("Vista previa no disponible", "Preview unavailable")
                    : tr("Color sólido actual", "Current solid color")}
                </span>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="whitespace-nowrap shrink-0">
                {tr("Tipo de ajuste", "Fit style")}
              </span>
              <select
                value={state.wallpaper_style ?? "fill"}
                disabled={busy}
                onChange={(e) =>
                  updateSetting("wallpaper_style", e.target.value)
                }
                className="select text-xs w-44 shrink-0"
              >
                <option value="fill">{tr("Rellenar", "Fill")}</option>
                <option value="fit">{tr("Ajustar", "Fit")}</option>
                <option value="center">{tr("Centrar", "Center")}</option>
              </select>
            </div>

            <div className="flex items-center justify-between text-sm gap-2">
              <span>{tr("Color sólido de fondo", "Solid background color")}</span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={bgColorInput}
                  disabled={busy}
                  onChange={(e) => setBgColorInput(e.target.value)}
                  className="w-8 h-7 rounded cursor-pointer border bg-transparent"
                  style={{ borderColor: "var(--border)" }}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => updateSetting("wallpaper_color", bgColorInput)}
                  className="btn btn-secondary text-xs"
                >
                  {tr("Aplicar", "Apply")}
                </button>
              </div>
            </div>
          </div>

          {/* 4. Escritorio (Iconos y cuadrícula) */}
          <div className="card space-y-4">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <LayoutGrid size={16} />
              <span>{tr("Escritorio", "Desktop")}</span>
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
              <span>{tr("Ocultar archivos de usuario", "Hide user files")}</span>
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
              <span>{tr("Ocultar Este equipo", "Hide This PC")}</span>
              <input
                type="checkbox"
                checked={state.hide_this_pc ?? true}
                disabled={busy}
                onChange={(e) =>
                  updateSetting("hide_this_pc", e.target.checked)
                }
              />
            </label>

            <label className="flex items-center justify-between text-sm cursor-pointer">
              <span>{tr("Ocultar Red", "Hide Network")}</span>
              <input
                type="checkbox"
                checked={state.hide_network ?? true}
                disabled={busy}
                onChange={(e) =>
                  updateSetting("hide_network", e.target.checked)
                }
              />
            </label>

            <label className="flex items-center justify-between text-sm cursor-pointer">
              <span>{tr("Ocultar Panel de control", "Hide Control Panel")}</span>
              <input
                type="checkbox"
                checked={state.hide_control_panel ?? true}
                disabled={busy}
                onChange={(e) =>
                  updateSetting("hide_control_panel", e.target.checked)
                }
              />
            </label>

            <div className="pt-2 border-t space-y-3" style={{ borderColor: "var(--border)" }}>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="whitespace-nowrap shrink-0">
                  {tr("Tamaño de iconos", "Icon size")}
                </span>
                <select
                  value={
                    (state.desktop_icon_size ?? 48) <= 32
                      ? 32
                      : (state.desktop_icon_size ?? 48) >= 96
                        ? 96
                        : 48
                  }
                  disabled={busy}
                  onChange={(e) =>
                    updateSetting("desktop_icon_size", Number(e.target.value))
                  }
                  className="select text-xs w-44 shrink-0"
                >
                  <option value={32}>{tr("Pequeño", "Small")}</option>
                  <option value={48}>{tr("Mediano", "Medium")}</option>
                  <option value={96}>{tr("Grande", "Large")}</option>
                </select>
              </div>

              <label className="flex items-center justify-between text-sm cursor-pointer">
                <span>{tr("Alinear iconos a la cuadrícula", "Align icons to grid")}</span>
                <input
                  type="checkbox"
                  checked={state.desktop_align_grid ?? true}
                  disabled={busy}
                  onChange={(e) =>
                    updateSetting("desktop_align_grid", e.target.checked)
                  }
                />
              </label>
            </div>
          </div>

          {/* 5. Explorador de archivos */}
          <div className="card space-y-4">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <FolderOpen size={16} />
              <span>{tr("Explorador de archivos", "File Explorer")}</span>
            </h2>

            <label className="flex items-center justify-between text-sm cursor-pointer">
              <span>{tr("Mostrar extensiones de archivo", "Show file extensions")}</span>
              <input
                type="checkbox"
                checked={state.show_file_extensions ?? false}
                disabled={busy}
                onChange={(e) =>
                  updateSetting("show_file_extensions", e.target.checked)
                }
              />
            </label>

            <label className="flex items-center justify-between text-sm cursor-pointer">
              <span>{tr("Mostrar archivos ocultos", "Show hidden files")}</span>
              <input
                type="checkbox"
                checked={state.show_hidden_files ?? false}
                disabled={busy}
                onChange={(e) =>
                  updateSetting("show_hidden_files", e.target.checked)
                }
              />
            </label>

            <label className="flex items-center justify-between text-sm cursor-pointer">
              <span className="flex items-center flex-wrap">
                {tr("Menú contextual clásico (Windows 11)", "Classic context menu (Windows 11)")}
                {restartBadge}
              </span>
              <input
                type="checkbox"
                checked={state.classic_context_menu ?? false}
                disabled={busy}
                onChange={(e) =>
                  updateSetting("classic_context_menu", e.target.checked)
                }
              />
            </label>
          </div>

          {/* 6. Barra de Tareas */}
          <div className="card space-y-4 lg:col-span-2">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Layers size={16} />
              <span>{tr("Barra de Tareas", "Taskbar")}</span>
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="whitespace-nowrap shrink-0">
                  {tr("Alineación de iconos", "Icon alignment")}
                </span>
                <select
                  value={state.taskbar_centered ? "center" : "left"}
                  disabled={busy}
                  onChange={(e) =>
                    updateSetting("taskbar_centered", e.target.value === "center")
                  }
                  className="select text-xs w-44 shrink-0"
                >
                  <option value="center">{tr("Centrada", "Centered")}</option>
                  <option value="left">{tr("Izquierda", "Left")}</option>
                </select>
              </div>

              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="whitespace-nowrap shrink-0">
                  {tr("Caja de búsqueda", "Search box")}
                </span>
                <select
                  value={state.searchbox_mode}
                  disabled={busy}
                  onChange={(e) =>
                    updateSetting("searchbox_mode", Number(e.target.value))
                  }
                  className="select text-xs w-44 shrink-0"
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

              <div className="flex items-center justify-between gap-2 text-sm">
                <div className="flex items-center gap-2 min-w-0">
                  <span>{tr("Mostrar Widgets", "Show Widgets")}</span>
                  <button
                    type="button"
                    onClick={openWindowsTaskbarSettings}
                    className="inline-flex items-center justify-center rounded p-1 border-0 bg-transparent cursor-pointer opacity-70 hover:opacity-100"
                    style={{ color: "var(--accent-blue)" }}
                    title={tr(
                      "Abrir Configuración de Windows → Barra de tareas (Windows 11 protege TaskbarDa)",
                      "Open Windows Settings → Taskbar (Windows 11 protects TaskbarDa)",
                    )}
                    aria-label={tr(
                      "Abrir configuración de barra de tareas en Windows",
                      "Open Windows taskbar settings",
                    )}
                  >
                    <ExternalLink size={13} />
                  </button>
                </div>
                <input
                  type="checkbox"
                  checked={state.show_widgets}
                  disabled={busy}
                  onChange={(e) =>
                    updateSetting("show_widgets", e.target.checked)
                  }
                />
              </div>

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

              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="whitespace-nowrap shrink-0">
                  {tr("Combinar botones", "Combine buttons")}
                </span>
                <select
                  value={state.taskbar_glom_level ?? 0}
                  disabled={busy}
                  onChange={(e) =>
                    updateSetting("taskbar_glom_level", Number(e.target.value))
                  }
                  className="select text-xs w-44 shrink-0"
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
