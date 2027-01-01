import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  Flame,
  Grid3X3,
  LayoutGrid,
  List,
  Pin,
  Play,
  RefreshCw,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { AppConfig, HooksStatus, LauncherAppItem, LauncherLayout } from "../types/ipc";
import { useI18n } from "../i18n";

interface LauncherProps {
  config: AppConfig;
  onUpdateConfig: (patch: Partial<AppConfig>) => void;
}

const ICON_GRADIENTS = [
  "linear-gradient(135deg, #3b82f6 0%, #2563eb 100%)",
  "linear-gradient(135deg, #8b5cf6 0%, #6d28d9 100%)",
  "linear-gradient(135deg, #ec4899 0%, #db2777 100%)",
  "linear-gradient(135deg, #10b981 0%, #059669 100%)",
  "linear-gradient(135deg, #f59e0b 0%, #d97706 100%)",
  "linear-gradient(135deg, #06b6d4 0%, #0891b2 100%)",
];

const FILLER_PATTERNS = [
  "desinstalador",
  "uninstall",
  "ayuda",
  "help",
  "manual",
  "readme",
  "acerca de",
  "about",
  "comprobar actualizaciones",
  "actualización de software",
  "actualizacion de software",
  "window spy",
  "character map",
  "release notes",
  "ahk2exe",
];

function isFillerApp(name: string): boolean {
  const low = name.toLowerCase();
  return FILLER_PATTERNS.some((p) => low.includes(p));
}

function getGradientForName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return ICON_GRADIENTS[Math.abs(hash) % ICON_GRADIENTS.length];
}

function getInitials(name: string): string {
  const parts = name
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

const CATEGORIES = [
  "Todas",
  "Fijadas",
  "Frecuentes",
  "Recientes",
  "Productividad",
  "Navegadores",
  "Sistema",
  "Utilidades",
] as const;

const LAYOUT_OPTIONS: { id: LauncherLayout; label: string; icon: typeof LayoutGrid }[] = [
  { id: "grid", label: "Cuadrícula", icon: LayoutGrid },
  { id: "compact", label: "Compacta", icon: Grid3X3 },
  { id: "list", label: "Lista", icon: List },
];

export default function Launcher({ config, onUpdateConfig }: LauncherProps) {
  const { tr } = useI18n();
  const categoryLabel = (cat: string): string => {
    switch (cat) {
      case "Todas":
        return tr("Todas", "All");
      case "Fijadas":
        return tr("Fijadas", "Pinned");
      case "Frecuentes":
        return tr("Frecuentes", "Frequent");
      case "Recientes":
        return tr("Recientes", "Recent");
      case "Productividad":
        return tr("Productividad", "Productivity");
      case "Navegadores":
        return tr("Navegadores", "Browsers");
      case "Sistema":
        return tr("Sistema", "System");
      case "Utilidades":
        return tr("Utilidades", "Utilities");
      default:
        return cat;
    }
  };
  const layoutLabel = (id: LauncherLayout): string => {
    if (id === "compact") return tr("Compacta", "Compact");
    if (id === "list") return tr("Lista", "List");
    return tr("Cuadrícula", "Grid");
  };
  const [apps, setApps] = useState<LauncherAppItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<HooksStatus>({
    hook_running: false,
    launcher_hook_enabled: config.launcher_hook_enabled,
    fn_remap_enabled: config.fn_remap_enabled,
  });
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("Todas");
  const [page, setPage] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    app: LauncherAppItem;
  } | null>(null);
  const gridScrollRef = useRef<HTMLDivElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const sliderTimersRef = useRef<{
    cols: number | null;
    rows: number | null;
    iconSize: number | null;
  }>({ cols: null, rows: null, iconSize: null });

  const layout: LauncherLayout =
    config.launcher_layout === "compact" || config.launcher_layout === "list"
      ? config.launcher_layout
      : "grid";
  const cfgCols = Math.max(4, Math.min(8, config.launcher_columns || 6));
  const cfgRows = Math.max(2, Math.min(5, config.launcher_rows || 4));
  const cfgIconSize = Math.max(40, Math.min(64, config.launcher_icon_size || 48));

  const [cols, setCols] = useState(cfgCols);
  const [rows, setRows] = useState(cfgRows);
  const [iconSize, setIconSize] = useState(cfgIconSize);

  useEffect(() => {
    setCols(cfgCols);
  }, [cfgCols]);

  useEffect(() => {
    setRows(cfgRows);
  }, [cfgRows]);

  useEffect(() => {
    setIconSize(cfgIconSize);
  }, [cfgIconSize]);

  useEffect(() => {
    const timers = sliderTimersRef.current;
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (timers.cols !== null) window.clearTimeout(timers.cols);
      if (timers.rows !== null) window.clearTimeout(timers.rows);
      if (timers.iconSize !== null) window.clearTimeout(timers.iconSize);
    };
  }, []);

  const scheduleSliderUpdate = useCallback(
    (
      key: "cols" | "rows" | "iconSize",
      patch: Partial<AppConfig>,
    ) => {
      const timers = sliderTimersRef.current;
      if (timers[key] !== null) {
        window.clearTimeout(timers[key]!);
      }
      timers[key] = window.setTimeout(() => {
        timers[key] = null;
        onUpdateConfig(patch);
      }, 150);
    },
    [onUpdateConfig],
  );

  const perPage = layout === "list" ? Math.max(6, rows * 3) : cols * rows;
  const acrylicOn = config.launchpad_acrylic ?? true;
  const showFiller = config.show_filler_apps ?? false;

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

  const loadData = useCallback(
    async (refresh = false) => {
      setLoading(true);
      try {
        if (refresh) {
          await invoke("invalidate_launcher_cache");
        }
        const [appList, hookStatus] = await Promise.all([
          invoke<LauncherAppItem[]>("list_launcher_apps", { refresh }),
          invoke<HooksStatus>("get_hooks_status"),
        ]);
        setApps(appList);
        setStatus(hookStatus);
      } catch (err) {
        notify(
          tr(
            `Error al cargar accesos directos: ${String(err)}`,
            `Error loading shortcuts: ${String(err)}`,
          ),
        );
      } finally {
        setLoading(false);
      }
    },
    [notify],
  );

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  useEffect(() => {
    const closeMenu = () => setCtxMenu(null);
    window.addEventListener("click", closeMenu);
    window.addEventListener("contextmenu", closeMenu);
    return () => {
      window.removeEventListener("click", closeMenu);
      window.removeEventListener("contextmenu", closeMenu);
    };
  }, []);

  const hiddenSet = useMemo(
    () => new Set(config.hidden_apps ?? []),
    [config.hidden_apps],
  );
  const pinnedSet = useMemo(
    () => new Set(config.pinned_apps ?? []),
    [config.pinned_apps],
  );

  const usageMap = useMemo(
    () => config.launcher_usage ?? {},
    [config.launcher_usage],
  );

  const filteredApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = apps.filter((app) => {
      const isHidden =
        app.hidden || hiddenSet.has(app.lnk_path) || hiddenSet.has(app.name);
      if (!showHidden && isHidden) return false;
      if (!showFiller && !q && isFillerApp(app.name)) return false;
      if (category === "Fijadas") {
        if (!pinnedSet.has(app.lnk_path)) return false;
      } else if (category === "Frecuentes") {
        const entry = usageMap[app.lnk_path];
        if (!entry || entry.count <= 0) return false;
      } else if (category === "Recientes") {
        const entry = usageMap[app.lnk_path];
        if (!entry || entry.last_used <= 0) return false;
      } else if (category !== "Todas" && app.target_category !== category) {
        return false;
      }
      if (!q) return true;
      return (
        app.name.toLowerCase().includes(q) ||
        app.target_category.toLowerCase().includes(q)
      );
    });

    if (category === "Frecuentes") {
      return [...base]
        .sort((a, b) => {
          const ua = usageMap[a.lnk_path];
          const ub = usageMap[b.lnk_path];
          const diff = (ub?.count ?? 0) - (ua?.count ?? 0);
          if (diff !== 0) return diff;
          return (ub?.last_used ?? 0) - (ua?.last_used ?? 0);
        })
        .slice(0, perPage);
    }

    if (category === "Recientes") {
      return [...base]
        .sort(
          (a, b) =>
            (usageMap[b.lnk_path]?.last_used ?? 0) -
            (usageMap[a.lnk_path]?.last_used ?? 0),
        )
        .slice(0, perPage);
    }

    return base;
  }, [apps, hiddenSet, pinnedSet, usageMap, query, showHidden, showFiller, category, perPage]);

  const totalPages = Math.max(1, Math.ceil(filteredApps.length / perPage));
  const safePage = Math.min(page, totalPages - 1);

  useEffect(() => {
    setPage(0);
    setActiveIndex(0);
  }, [query, cols, rows, layout, showHidden, showFiller, category]);

  const pageApps = useMemo(() => {
    const start = safePage * perPage;
    return filteredApps.slice(start, start + perPage);
  }, [filteredApps, perPage, safePage]);

  useEffect(() => {
    if (activeIndex >= pageApps.length) {
      setActiveIndex(Math.max(0, pageApps.length - 1));
    }
  }, [activeIndex, pageApps.length]);

  const handleToggleHook = async () => {
    const next = !status.launcher_hook_enabled;
    try {
      await invoke("set_launcher_hook", { enabled: next });
      setStatus((prev) => ({ ...prev, launcher_hook_enabled: next }));
      onUpdateConfig({ launcher_hook_enabled: next });
      notify(
        next
          ? tr(
              "Tecla Windows ahora abre el Launchpad flotante (Ctrl+Esc conserva el menú nativo)",
              "Windows key now opens the floating Launchpad (Ctrl+Esc keeps the native menu)",
            )
          : tr(
              "Hook de tecla Windows desactivado",
              "Windows key hook disabled",
            ),
      );
    } catch (err) {
      notify(
        tr(
          `No se pudo cambiar el hook: ${String(err)}`,
          `Could not toggle hook: ${String(err)}`,
        ),
      );
    }
  };

  const handleToggleAcrylic = async () => {
    const next = !acrylicOn;
    onUpdateConfig({ launchpad_acrylic: next });
    try {
      await invoke("set_launchpad_vibrancy", { acrylic: next });
    } catch {
      // Silencioso
    }
  };

  const handleOpenOverlay = async () => {
    try {
      await invoke("open_launchpad_overlay");
    } catch (err) {
      notify(
        tr(
          `Error al abrir Launchpad: ${String(err)}`,
          `Error opening Launchpad: ${String(err)}`,
        ),
      );
    }
  };

  const handleLaunch = useCallback(
    async (app: LauncherAppItem, asAdmin: boolean) => {
      setCtxMenu(null);
      try {
        await invoke("launch_shortcut", { lnkPath: app.lnk_path, asAdmin });
        notify(
          asAdmin
            ? tr(
                `Abriendo ${app.name} como administrador`,
                `Opening ${app.name} as administrator`,
              )
            : tr(`Abriendo ${app.name}`, `Opening ${app.name}`),
        );
      } catch (err) {
        notify(
          tr(
            `Error al abrir ${app.name}: ${String(err)}`,
            `Error opening ${app.name}: ${String(err)}`,
          ),
        );
      }
    },
    [notify, tr],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") {
        return;
      }
      if (pageApps.length === 0) return;

      const step = layout === "list" ? 1 : cols;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        setActiveIndex((prev) => Math.min(pageApps.length - 1, prev + 1));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setActiveIndex((prev) => Math.max(0, prev - 1));
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((prev) => Math.min(pageApps.length - 1, prev + step));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((prev) => Math.max(0, prev - step));
      } else if (e.key === "Enter" && pageApps[activeIndex]) {
        e.preventDefault();
        void handleLaunch(pageApps[activeIndex], false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, cols, handleLaunch, layout, pageApps]);

  const handleTogglePin = (app: LauncherAppItem) => {
    setCtxMenu(null);
    const current = new Set(config.pinned_apps ?? []);
    if (current.has(app.lnk_path)) {
      current.delete(app.lnk_path);
      notify(tr(`${app.name} desfijado`, `${app.name} unpinned`));
    } else {
      current.add(app.lnk_path);
      notify(
        tr(
          `${app.name} fijado en Favoritas`,
          `${app.name} pinned to Favorites`,
        ),
      );
    }
    onUpdateConfig({ pinned_apps: Array.from(current) });
  };

  const handleToggleHide = (app: LauncherAppItem) => {
    setCtxMenu(null);
    const current = new Set(config.hidden_apps ?? []);
    const isHidden = current.has(app.lnk_path) || current.has(app.name);
    if (isHidden) {
      current.delete(app.lnk_path);
      current.delete(app.name);
      notify(tr(`${app.name} ahora es visible`, `${app.name} is now visible`));
    } else {
      current.add(app.lnk_path);
      notify(
        tr(
          `${app.name} ocultado del Launchpad`,
          `${app.name} hidden from Launchpad`,
        ),
      );
    }
    onUpdateConfig({ hidden_apps: Array.from(current) });
  };

  const handleContextMenu = (e: React.MouseEvent, app: LauncherAppItem) => {
    e.preventDefault();
    e.stopPropagation();
    const x = Math.min(e.clientX, window.innerWidth - 220);
    const y = Math.min(e.clientY, window.innerHeight - 170);
    setCtxMenu({ x, y, app });
  };

  const hiddenCount = apps.filter(
    (a) => a.hidden || hiddenSet.has(a.lnk_path) || hiddenSet.has(a.name),
  ).length;

  return (
    <div
      className="flex flex-col h-full p-6 select-none overflow-hidden"
      onWheel={(e) => {
        if (Math.abs(e.deltaY) < 12) return;
        const el = gridScrollRef.current;
        if (el && el.scrollHeight > el.clientHeight + 2) {
          const atTop = el.scrollTop <= 1;
          const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
          if ((e.deltaY > 0 && !atBottom) || (e.deltaY < 0 && !atTop)) {
            return;
          }
        }
        if (e.deltaY > 0 && safePage < totalPages - 1) setPage(safePage + 1);
        if (e.deltaY < 0 && safePage > 0) setPage(safePage - 1);
      }}
    >
      {/* Cabecera */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-4 mb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Launchpad</h1>
          <p className="text-sm opacity-70">
            {tr(
              `${filteredApps.length} aplicaciones visibles`,
              `${filteredApps.length} visible apps`,
            )}
            {hiddenCount > 0
              ? tr(` · ${hiddenCount} ocultas`, ` · ${hiddenCount} hidden`)
              : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleOpenOverlay}
            className="btn btn-primary text-sm"
            title={tr(
              "Abrir ventana flotante del Launchpad",
              "Open floating Launchpad window",
            )}
          >
            <ExternalLink size={15} />
            <span>{tr("Abrir Launchpad", "Open Launchpad")}</span>
          </button>

          <button
            type="button"
            onClick={handleToggleHook}
            className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-sm font-medium border transition-all cursor-pointer"
            style={{
              backgroundColor: status.launcher_hook_enabled
                ? "var(--accent-blue-soft)"
                : "var(--bg-card)",
              borderColor: status.launcher_hook_enabled
                ? "var(--border-accent)"
                : "var(--border)",
            }}
            title={tr(
              "Intercepta la tecla Windows solo cuando se pulsa y suelta sin combinar",
              "Intercepts the Windows key only when pressed and released alone",
            )}
          >
            <span
              className="w-2 h-2 rounded-full"
              style={{
                backgroundColor: status.launcher_hook_enabled
                  ? "var(--accent-blue)"
                  : "#9ca3af",
              }}
            />
            <span>{tr("Tecla Win → Launchpad", "Win Key → Launchpad")}</span>
            <span
              className="text-xs px-1.5 py-0.5 rounded-md font-semibold"
              style={{
                backgroundColor: status.launcher_hook_enabled
                  ? "var(--accent-blue)"
                  : "rgba(128,128,128,0.22)",
                color: status.launcher_hook_enabled
                  ? "var(--accent-contrast)"
                  : "inherit",
              }}
            >
              {status.launcher_hook_enabled ? "ON" : "OFF"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            className="p-2 rounded-xl border transition-colors cursor-pointer"
            style={{
              backgroundColor: showSettings
                ? "var(--accent-blue-soft)"
                : "var(--bg-card)",
              borderColor: "var(--border)",
            }}
            title={tr(
              "Ajustes de cuadrícula y apariencia",
              "Grid & appearance settings",
            )}
          >
            <SlidersHorizontal size={18} />
          </button>

          <button
            type="button"
            onClick={() => loadData(true)}
            className="p-2 rounded-xl border transition-colors cursor-pointer"
            style={{
              backgroundColor: "var(--bg-card)",
              borderColor: "var(--border)",
            }}
            title={tr(
              "Reescanear accesos directos e iconos",
              "Rescan shortcuts and icons",
            )}
          >
            <RefreshCw size={18} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {/* Panel de ajustes */}
      {showSettings && (
        <div
          className="shrink-0 mb-4 p-4 rounded-2xl border grid grid-cols-1 md:grid-cols-6 gap-4 text-xs"
          style={{
            backgroundColor: "var(--bg-card)",
            borderColor: "var(--border)",
          }}
        >
          <div className="flex flex-col gap-1.5">
            <span className="opacity-75">{tr("Diseño", "Layout")}</span>
            <div className="flex items-center gap-1">
              {LAYOUT_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = layout === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateConfig({ launcher_layout: opt.id })}
                    className="flex-1 flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border transition-colors cursor-pointer"
                    style={{
                      backgroundColor: active
                        ? "var(--accent-blue-soft)"
                        : "var(--bg-subtle)",
                      borderColor: active
                        ? "var(--border-accent)"
                        : "var(--border)",
                      color: active ? "var(--accent-blue)" : "var(--text-secondary)",
                    }}
                    title={layoutLabel(opt.id)}
                  >
                    <Icon size={13} />
                  </button>
                );
              })}
            </div>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="opacity-75">{tr(`Columnas: ${cols}`, `Columns: ${cols}`)}</span>
            <input
              type="range"
              min={4}
              max={8}
              value={cols}
              onChange={(e) => {
                const next = Number(e.target.value);
                setCols(next);
                scheduleSliderUpdate("cols", { launcher_columns: next });
              }}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="opacity-75">{tr(`Filas: ${rows}`, `Rows: ${rows}`)}</span>
            <input
              type="range"
              min={2}
              max={5}
              value={rows}
              onChange={(e) => {
                const next = Number(e.target.value);
                setRows(next);
                scheduleSliderUpdate("rows", { launcher_rows: next });
              }}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="opacity-75">
              {tr(`Tamaño icono: ${iconSize} px`, `Icon size: ${iconSize} px`)}
            </span>
            <input
              type="range"
              min={40}
              max={64}
              step={4}
              value={iconSize}
              onChange={(e) => {
                const next = Number(e.target.value);
                setIconSize(next);
                scheduleSliderUpdate("iconSize", { launcher_icon_size: next });
              }}
            />
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={acrylicOn}
              onChange={handleToggleAcrylic}
            />
            <Sparkles size={14} />
            <span>{tr("Acrílico Win11", "Win11 Acrylic")}</span>
          </label>
          <div className="flex flex-col gap-1.5">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={showFiller}
                onChange={(e) =>
                  onUpdateConfig({ show_filler_apps: e.target.checked })
                }
              />
              <span>{tr("Mostrar utilidades y desinstaladores", "Show utilities & uninstallers")}</span>
            </label>
            <button
              type="button"
              onClick={() => setShowHidden((v) => !v)}
              className="flex items-center gap-1.5 opacity-80 hover:opacity-100 cursor-pointer text-left"
            >
              {showHidden ? <Eye size={13} /> : <EyeOff size={13} />}
              <span>
                {showHidden
                  ? tr("Ocultar escondidas", "Hide hidden apps")
                  : tr("Ver apps ocultas", "Show hidden apps")}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Buscador + Categorías minimalistas */}
      <div className="shrink-0 flex flex-col items-center gap-2.5 mb-3">
        <div
          className="relative w-full max-w-md flex items-center px-3.5 py-2 rounded-xl border"
          style={{
            backgroundColor: "var(--bg-card)",
            borderColor: "var(--border)",
          }}
        >
          <Search size={16} className="opacity-60 mr-2.5 shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr(
              "Buscar aplicaciones o categorías...",
              "Search apps or categories...",
            )}
            className="w-full bg-transparent outline-none text-sm"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="opacity-60 hover:opacity-100 cursor-pointer ml-1"
            >
              <X size={15} />
            </button>
          )}
        </div>

        <div
          className="flex flex-wrap justify-center gap-1 border-b w-full max-w-3xl pb-1"
          style={{ borderColor: "var(--border)" }}
        >
          {CATEGORIES.map((cat) => {
            const active = cat === category;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className="relative px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer rounded-lg"
                style={{
                  color: active ? "var(--accent)" : "var(--text-secondary)",
                }}
              >
                {categoryLabel(cat)}
                {active && (
                  <span
                    className="absolute left-2 right-2 bottom-0 h-0.5 rounded-full"
                    style={{ background: "var(--accent)" }}
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Cuadrícula */}
      <div className="relative flex-1 min-h-0 flex items-stretch gap-2">
        {totalPages > 1 && (
          <div className="shrink-0 flex items-center">
            <button
              type="button"
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="p-2 rounded-full border disabled:opacity-25 transition-opacity cursor-pointer"
              style={{
                backgroundColor: "var(--bg-card)",
                borderColor: "var(--border)",
              }}
              title={tr("Página anterior", "Previous page")}
            >
              <ChevronLeft size={20} />
            </button>
          </div>
        )}

        <div ref={gridScrollRef} className="flex-1 min-h-0 overflow-y-auto py-1.5 px-2">
          {loading ? (
            <div className="h-full flex items-center justify-center text-sm opacity-70">
              {tr(
                "Indexando aplicaciones e iconos limpios...",
                "Indexing apps and clean icons...",
              )}
            </div>
          ) : pageApps.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center gap-2 text-center px-6 opacity-75">
              {category === "Frecuentes" ? (
                <>
                  <Flame size={22} className="opacity-60" />
                  <p className="text-sm font-medium">
                    {tr("Aún no hay aplicaciones frecuentes", "No frequent apps yet")}
                  </p>
                  <p className="text-xs opacity-75 max-w-sm">
                    {tr(
                      "Abre aplicaciones desde el Launchpad o esta vista para que aparezcan aquí ordenadas por uso.",
                      "Open apps from Launchpad or this view to see them sorted by usage here.",
                    )}
                  </p>
                </>
              ) : category === "Recientes" ? (
                <>
                  <Clock size={22} className="opacity-60" />
                  <p className="text-sm font-medium">
                    {tr("Aún no hay aplicaciones recientes", "No recent apps yet")}
                  </p>
                  <p className="text-xs opacity-75 max-w-sm">
                    {tr(
                      "Las últimas aplicaciones abiertas desde Pulcro aparecerán aquí automáticamente.",
                      "Apps recently opened from Pulcro will appear here automatically.",
                    )}
                  </p>
                </>
              ) : (
                <p className="text-sm">
                  {tr(
                    "No se encontraron aplicaciones para esta vista.",
                    "No apps found for this view.",
                  )}
                </p>
              )}
            </div>
          ) : layout === "list" ? (
            <div className="flex flex-col gap-1.5 w-full max-w-3xl mx-auto">
              {pageApps.map((app, idx) => {
                const isHidden =
                  app.hidden ||
                  hiddenSet.has(app.lnk_path) ||
                  hiddenSet.has(app.name);
                const isPinned = pinnedSet.has(app.lnk_path);
                const isActive = idx === activeIndex;
                const listIconSize = Math.min(36, Math.max(28, Math.round(iconSize * 0.68)));
                const usage = usageMap[app.lnk_path];
                return (
                  <div
                    key={app.lnk_path}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleLaunch(app, false)}
                    onContextMenu={(e) => handleContextMenu(e, app)}
                    className="group flex items-center gap-3 px-3 py-2 rounded-xl border transition-colors cursor-pointer"
                    style={{
                      opacity: isHidden ? 0.45 : 1,
                      backgroundColor: isActive
                        ? "var(--bg-active)"
                        : "var(--bg-card)",
                      borderColor: isActive
                        ? "var(--border-accent)"
                        : "var(--border)",
                    }}
                    title={app.name}
                  >
                    {app.icon_data_url ? (
                      <div
                        className="shrink-0 rounded-lg flex items-center justify-center"
                        style={{
                          width: `${listIconSize}px`,
                          height: `${listIconSize}px`,
                        }}
                      >
                        <img
                          src={app.icon_data_url}
                          alt={app.name}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-contain pointer-events-none"
                          draggable={false}
                        />
                      </div>
                    ) : (
                      <div
                        className="shrink-0 rounded-lg flex items-center justify-center text-white font-bold"
                        style={{
                          width: `${listIconSize}px`,
                          height: `${listIconSize}px`,
                          fontSize: `${Math.round(listIconSize * 0.36)}px`,
                          background: getGradientForName(app.name),
                        }}
                      >
                        {getInitials(app.name)}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">{app.name}</div>
                      <div className="text-xs opacity-60 truncate">
                        {categoryLabel(app.target_category)}
                        {usage && usage.count > 0
                          ? tr(
                              ` · ${usage.count} ${usage.count === 1 ? "apertura" : "aperturas"}`,
                              ` · ${usage.count} ${usage.count === 1 ? "launch" : "launches"}`,
                            )
                          : ""}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleTogglePin(app);
                      }}
                      className={`p-1.5 rounded-lg transition-opacity cursor-pointer ${
                        isPinned
                          ? "opacity-90"
                          : "opacity-0 group-hover:opacity-65 hover:!opacity-100"
                      }`}
                      style={isPinned ? { color: "var(--accent-blue)" } : undefined}
                      title={isPinned ? tr("Desfijar", "Unpin") : tr("Fijar", "Pin")}
                    >
                      <Pin size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div
              className={`grid w-full max-w-5xl mx-auto ${
                layout === "compact" ? "gap-y-1.5 gap-x-2" : "gap-y-2.5 gap-x-3"
              }`}
              style={{
                gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              }}
            >
              {pageApps.map((app, idx) => {
                const isHidden =
                  app.hidden ||
                  hiddenSet.has(app.lnk_path) ||
                  hiddenSet.has(app.name);
                const isPinned = pinnedSet.has(app.lnk_path);
                const isActive = idx === activeIndex;
                const renderIconSize =
                  layout === "compact"
                    ? Math.max(32, Math.round(iconSize * 0.8))
                    : iconSize;
                return (
                  <div
                    key={app.lnk_path}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleLaunch(app, false)}
                    onContextMenu={(e) => handleContextMenu(e, app)}
                    className={`group relative flex flex-col items-center rounded-2xl border transition-transform hover:scale-105 cursor-pointer ${
                      layout === "compact" ? "gap-1 p-1.5" : "gap-1.5 p-2"
                    }`}
                    style={{
                      opacity: isHidden ? 0.45 : 1,
                      backgroundColor: isActive
                        ? "var(--bg-active)"
                        : "transparent",
                      borderColor: isActive
                        ? "var(--border-accent)"
                        : "transparent",
                    }}
                    title={app.name}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleTogglePin(app);
                      }}
                      className={`absolute top-1.5 right-1.5 p-1 rounded-md transition-opacity cursor-pointer ${
                        isPinned
                          ? "opacity-90"
                          : "opacity-0 group-hover:opacity-65 hover:!opacity-100"
                      }`}
                      style={isPinned ? { color: "var(--accent-blue)" } : undefined}
                      title={isPinned ? tr("Desfijar", "Unpin") : tr("Fijar", "Pin")}
                    >
                      <Pin size={12} />
                    </button>

                    {app.icon_data_url ? (
                      <div
                        className="rounded-2xl flex items-center justify-center"
                        style={{
                          width: `${renderIconSize}px`,
                          height: `${renderIconSize}px`,
                        }}
                      >
                        <img
                          src={app.icon_data_url}
                          alt={app.name}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-contain pointer-events-none"
                          draggable={false}
                        />
                      </div>
                    ) : (
                      <div
                        className="rounded-2xl flex items-center justify-center text-white font-bold shadow-md"
                        style={{
                          width: `${renderIconSize}px`,
                          height: `${renderIconSize}px`,
                          fontSize: `${Math.round(renderIconSize * 0.34)}px`,
                          background: getGradientForName(app.name),
                        }}
                      >
                        {getInitials(app.name)}
                      </div>
                    )}
                    <span
                      className={`font-medium text-center leading-tight w-full ${
                        layout === "compact" ? "text-[11px] truncate" : "text-xs line-clamp-2"
                      }`}
                    >
                      {app.name}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {totalPages > 1 && (
          <div className="shrink-0 flex items-center">
            <button
              type="button"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="p-2 rounded-full border disabled:opacity-25 transition-opacity cursor-pointer"
              style={{
                backgroundColor: "var(--bg-card)",
                borderColor: "var(--border)",
              }}
              title={tr("Página siguiente", "Next page")}
            >
              <ChevronRight size={20} />
            </button>
          </div>
        )}
      </div>

      {/* Puntos de paginación + nota Ctrl+Esc */}
      <div className="shrink-0 flex flex-col items-center gap-1.5 pt-2">
        {totalPages > 1 && (
          <div className="flex items-center gap-2">
            {Array.from({ length: totalPages }).map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setPage(idx)}
                className="h-1.5 rounded-full transition-all cursor-pointer"
                style={{
                  width: idx === safePage ? "16px" : "6px",
                  backgroundColor:
                    idx === safePage
                      ? "var(--accent-blue)"
                      : "rgba(128,128,128,0.35)",
                }}
                aria-label={tr(`Ir a página ${idx + 1}`, `Go to page ${idx + 1}`)}
              />
            ))}
          </div>
        )}
        <p className="text-xs opacity-60">
          {tr("Pulsa", "Press")} <strong>{tr("Tecla Win", "Win Key")}</strong>{" "}
          {tr(
            "para abrir el Launchpad flotante ·",
            "to open the floating Launchpad ·",
          )}{" "}
          <strong>Ctrl + Esc</strong>{" "}
          {tr(
            "abre el menú Inicio de Windows.",
            "opens the Windows Start menu.",
          )}
        </p>
      </div>

      {/* Menú contextual */}
      {ctxMenu && (
        <div
          className="fixed z-50 w-52 rounded-xl border shadow-xl py-1.5 text-sm"
          style={{
            left: ctxMenu.x,
            top: ctxMenu.y,
            backgroundColor: "var(--bg-sidebar)",
            borderColor: "var(--border)",
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => handleLaunch(ctxMenu.app, false)}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-[var(--bg-hover)] text-left cursor-pointer"
          >
            <Play size={14} />
            <span>{tr("Abrir", "Open")}</span>
          </button>
          <button
            type="button"
            onClick={() => handleLaunch(ctxMenu.app, true)}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-[var(--bg-hover)] text-left cursor-pointer"
          >
            <Shield size={14} />
            <span>{tr("Abrir como administrador", "Run as administrator")}</span>
          </button>
          <button
            type="button"
            onClick={() => handleTogglePin(ctxMenu.app)}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-[var(--bg-hover)] text-left cursor-pointer"
          >
            <Pin size={14} />
            <span>
              {pinnedSet.has(ctxMenu.app.lnk_path)
                ? tr("Desfijar de Favoritas", "Unpin from Favorites")
                : tr("Fijar en Favoritas", "Pin to Favorites")}
            </span>
          </button>
          <button
            type="button"
            onClick={() => handleToggleHide(ctxMenu.app)}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-[var(--bg-hover)] text-left cursor-pointer"
          >
            {hiddenSet.has(ctxMenu.app.lnk_path) ? (
              <>
                <Eye size={14} />
                <span>{tr("Mostrar en Launchpad", "Show in Launchpad")}</span>
              </>
            ) : (
              <>
                <EyeOff size={14} />
                <span>{tr("Ocultar del Launchpad", "Hide from Launchpad")}</span>
              </>
            )}
          </button>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm shadow-lg border border-white/10">
          {toast}
        </div>
      )}
    </div>
  );
}
