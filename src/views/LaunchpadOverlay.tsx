import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Lock,
  Moon,
  Pin,
  Power,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Terminal,
  X,
} from "lucide-react";
import { AppConfig, LauncherAppItem } from "../types/ipc";
import { useI18n } from "../i18n";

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

export default function LaunchpadOverlay({
  config,
  onUpdateConfig,
}: {
  config: AppConfig;
  onUpdateConfig: (patch: Partial<AppConfig>) => void;
}) {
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
  const [apps, setApps] = useState<LauncherAppItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("Todas");
  const [page, setPage] = useState(0);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [confirmPower, setConfirmPower] = useState<"restart" | "shutdown" | null>(
    null,
  );
  const inputRef = useRef<HTMLInputElement>(null);
  const gridScrollRef = useRef<HTMLDivElement>(null);
  const hasLoadedRef = useRef(false);
  const loadingRef = useRef(false);

  const cols = Math.max(4, Math.min(8, config.launcher_columns || 6));
  const rows = Math.max(2, Math.min(5, config.launcher_rows || 4));
  const iconSize = Math.max(40, Math.min(64, config.launcher_icon_size || 48));
  const layout = config.launcher_layout ?? "grid";
  const perPage = layout === "list" ? Math.max(6, rows * 2) : cols * rows;
  const acrylicOn = config.launchpad_acrylic ?? true;

  const loadApps = useCallback(async (forceRefresh = false) => {
    if (loadingRef.current && !forceRefresh) return;
    loadingRef.current = true;
    if (forceRefresh) setRefreshing(true);
    try {
      if (forceRefresh) {
        await invoke("invalidate_launcher_cache");
      }
      const list = await invoke<LauncherAppItem[]>("list_launcher_apps", {
        refresh: forceRefresh,
      });
      hasLoadedRef.current = true;
      setApps(list);
    } catch {
      // Silencioso
    } finally {
      loadingRef.current = false;
      if (forceRefresh) setRefreshing(false);
    }
  }, []);

  const hideOverlay = useCallback(() => {
    setConfirmPower(null);
    invoke("hide_launchpad_overlay").catch(() => {});
  }, []);

  useEffect(() => {
    const unlisten = listen("launchpad-opened", () => {
      setQuery("");
      setCategory("Todas");
      setPage(0);
      setSelectedIdx(0);
      setConfirmPower(null);
      if (!hasLoadedRef.current && !loadingRef.current) {
        void loadApps(false);
      }
      window.setTimeout(() => inputRef.current?.focus(), 30);
    });
    return () => {
      unlisten.then((u) => u());
    };
  }, [loadApps]);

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
    const showFiller = config.show_filler_apps ?? false;
    const base = apps.filter((app) => {
      if (app.hidden || hiddenSet.has(app.lnk_path) || hiddenSet.has(app.name)) {
        return false;
      }
      if (!showFiller && !q && isFillerApp(app.name)) {
        return false;
      }
      if (category === "Fijadas") {
        if (!pinnedSet.has(app.lnk_path)) return false;
      } else if (category === "Frecuentes") {
        if ((usageMap[app.lnk_path]?.count ?? 0) <= 0) return false;
      } else if (category === "Recientes") {
        if ((usageMap[app.lnk_path]?.last_used ?? 0) <= 0) return false;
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
          return (ub?.count ?? 0) - (ua?.count ?? 0) || (ub?.last_used ?? 0) - (ua?.last_used ?? 0);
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
  }, [apps, hiddenSet, pinnedSet, usageMap, category, query, config.show_filler_apps, perPage]);

  const totalPages = Math.max(1, Math.ceil(filteredApps.length / perPage));
  const safePage = Math.min(page, totalPages - 1);
  const pageApps = useMemo(() => {
    const start = safePage * perPage;
    return filteredApps.slice(start, start + perPage);
  }, [filteredApps, perPage, safePage]);

  useEffect(() => {
    setPage(0);
    setSelectedIdx(0);
  }, [query, category]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [safePage]);

  const safeSelectedIdx = Math.min(
    selectedIdx,
    Math.max(0, pageApps.length - 1),
  );

  const togglePin = (e: React.MouseEvent, app: LauncherAppItem) => {
    e.stopPropagation();
    const next = new Set(config.pinned_apps ?? []);
    if (next.has(app.lnk_path)) next.delete(app.lnk_path);
    else next.add(app.lnk_path);
    onUpdateConfig({ pinned_apps: Array.from(next) });
  };

  const launchApp = useCallback(
    async (app: LauncherAppItem, asAdmin = false) => {
      hideOverlay();
      try {
        await invoke("launch_shortcut", { lnkPath: app.lnk_path, asAdmin });
      } catch {
        // Silencioso
      }
    },
    [hideOverlay],
  );

  const runSystem = useCallback(
    async (action: string) => {
      if (
        (action === "restart" || action === "shutdown") &&
        confirmPower !== action
      ) {
        setConfirmPower(action);
        return;
      }
      hideOverlay();
      try {
        await invoke("run_system_action", { action });
      } catch {
        // Silencioso
      }
    },
    [confirmPower, hideOverlay],
  );

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (query) {
        setQuery("");
      } else {
        hideOverlay();
      }
      return;
    }
    if (pageApps.length === 0) return;

    const step = layout === "list" ? 1 : cols;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setSelectedIdx(Math.min(pageApps.length - 1, safeSelectedIdx + 1));
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setSelectedIdx(Math.max(0, safeSelectedIdx - 1));
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIdx(Math.min(pageApps.length - 1, safeSelectedIdx + step));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIdx(Math.max(0, safeSelectedIdx - step));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = pageApps[safeSelectedIdx] ?? pageApps[0];
      if (target) launchApp(target, e.ctrlKey && e.shiftKey);
    }
  };

  return (
    <div
      className="w-screen h-screen flex flex-col rounded-2xl border overflow-hidden select-none"
      style={{
        background: acrylicOn
          ? "var(--launchpad-bg-acrylic)"
          : "var(--bg-sidebar)",
        borderColor: acrylicOn ? "var(--launchpad-border)" : "var(--border)",
        color: "var(--text-primary)",
        boxShadow: "var(--launchpad-shadow)",
      }}
      onKeyDown={handleKeyDown}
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
      {/* Buscador superior */}
      <div className="shrink-0 px-6 pt-4 pb-2.5 flex items-center gap-2.5">
        <div
          className="flex-1 flex items-center px-4 py-2.5 rounded-xl border"
          style={{
            background: acrylicOn ? "var(--launchpad-surface)" : "var(--bg-card)",
            borderColor: acrylicOn ? "var(--launchpad-border)" : "var(--border)",
          }}
        >
          <Search size={17} className="opacity-65 mr-3 shrink-0" />
          <input
            ref={inputRef}
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr(
              "Buscar aplicaciones... (Enter para abrir, Esc para cerrar)",
              "Search apps... (Enter to open, Esc to close)",
            )}
            className="w-full bg-transparent outline-none text-sm placeholder:opacity-60"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="opacity-60 hover:opacity-100 cursor-pointer ml-2"
            >
              <X size={15} />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => loadApps(true)}
          className="p-2.5 rounded-xl border opacity-75 hover:opacity-100 transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
          style={{
            background: acrylicOn ? "var(--launchpad-surface)" : "var(--bg-card)",
            borderColor: acrylicOn ? "var(--launchpad-border)" : "var(--border)",
          }}
          title={tr("Recargar iconos y aplicaciones", "Reload icons and apps")}
        >
          <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
        </button>
        <button
          type="button"
          onClick={hideOverlay}
          className="p-2.5 rounded-xl border opacity-75 hover:opacity-100 transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
          style={{
            background: acrylicOn ? "var(--launchpad-surface)" : "var(--bg-card)",
            borderColor: acrylicOn ? "var(--launchpad-border)" : "var(--border)",
          }}
          title={tr("Cerrar (Esc)", "Close (Esc)")}
        >
          <X size={15} />
        </button>
      </div>

      {/* Pestañas minimalistas sin bordes pesados */}
      <div
        className="shrink-0 px-6 pb-2 flex items-center gap-1 border-b overflow-x-auto"
        style={{
          borderColor: acrylicOn ? "var(--launchpad-border)" : "var(--border)",
        }}
      >
        {CATEGORIES.map((cat) => {
          const active = cat === category;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className="relative px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer shrink-0 rounded-lg hover:bg-[var(--bg-hover)]"
              style={{
                color: active ? "var(--accent-blue)" : "var(--text-secondary)",
              }}
            >
              {categoryLabel(cat)}
              {active && (
                <span
                  className="absolute left-2 right-2 bottom-0 h-0.5 rounded-full"
                  style={{ background: "var(--accent-blue)" }}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Cuadrícula / Compacta / Lista con iconos nítidos */}
      <div ref={gridScrollRef} className="flex-1 min-h-0 overflow-y-auto px-6 py-3">
        {pageApps.length === 0 ? (
          <div className="h-full flex items-center justify-center text-sm text-center px-6 opacity-65">
            {category === "Fijadas"
              ? tr(
                  "Aún no tienes aplicaciones fijadas. Pasa el cursor sobre una app y pulsa el pin.",
                  "You have no pinned apps yet. Hover over an app and click the pin.",
                )
              : category === "Frecuentes"
                ? tr(
                    "Todavía no hay aplicaciones frecuentes. Abre apps desde el Launchpad para verlas aquí.",
                    "No frequent apps yet. Open apps from Launchpad to see them here.",
                  )
                : category === "Recientes"
                  ? tr(
                      "Todavía no hay historial reciente. Abre apps desde el Launchpad para verlas aquí.",
                      "No recent history yet. Open apps from Launchpad to see them here.",
                    )
                  : tr(
                      `No se encontraron aplicaciones para "${query}".`,
                      `No apps found for "${query}".`,
                    )}
          </div>
        ) : layout === "list" ? (
          <div className="flex flex-col gap-1">
            {pageApps.map((app, idx) => {
              const isSelected = idx === safeSelectedIdx;
              const isPinned = pinnedSet.has(app.lnk_path);
              const listIcon = Math.max(24, Math.min(36, Math.round(iconSize * 0.62)));
              return (
                <div
                  key={app.lnk_path}
                  onClick={() => launchApp(app, false)}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  className="group flex items-center gap-3 px-3 py-2 rounded-xl transition-all cursor-pointer hover:bg-[var(--bg-hover)]"
                  style={{
                    background: isSelected ? "var(--bg-active)" : "transparent",
                    boxShadow: isSelected
                      ? "inset 0 0 0 1px var(--border-accent)"
                      : "none",
                  }}
                  title={app.name}
                >
                  {app.icon_data_url ? (
                    <img
                      src={app.icon_data_url}
                      alt={app.name}
                      loading="lazy"
                      decoding="async"
                      style={{ width: listIcon, height: listIcon }}
                      className="object-contain shrink-0 pointer-events-none"
                      draggable={false}
                    />
                  ) : (
                    <div
                      className="rounded-lg flex items-center justify-center text-white font-bold text-xs shrink-0"
                      style={{
                        width: listIcon,
                        height: listIcon,
                        background: getGradientForName(app.name),
                      }}
                    >
                      {getInitials(app.name)}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium truncate">{app.name}</div>
                    <div className="text-[11px] opacity-60 truncate">
                      {categoryLabel(app.target_category)}
                      {(usageMap[app.lnk_path]?.count ?? 0) > 0
                        ? tr(
                            ` · ${usageMap[app.lnk_path].count} apertura(s)`,
                            ` · ${usageMap[app.lnk_path].count} launch(es)`,
                          )
                        : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => togglePin(e, app)}
                    className={`p-1.5 rounded-lg transition-opacity cursor-pointer ${
                      isPinned
                        ? "opacity-90"
                        : "opacity-0 group-hover:opacity-65 hover:!opacity-100"
                    }`}
                    style={isPinned ? { color: "var(--accent-blue)" } : undefined}
                    title={isPinned ? tr("Desfijar", "Unpin") : tr("Fijar en Favoritas", "Pin to Favorites")}
                  >
                    <Pin size={13} />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div
            className={`grid ${layout === "compact" ? "gap-1.5" : "gap-2"}`}
            style={{
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            }}
          >
            {pageApps.map((app, idx) => {
              const isSelected = idx === safeSelectedIdx;
              const isPinned = pinnedSet.has(app.lnk_path);
              const renderedIcon =
                layout === "compact"
                  ? Math.max(28, Math.round(iconSize * 0.68))
                  : iconSize;
              return (
                <div
                  key={app.lnk_path}
                  onClick={() => launchApp(app, false)}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  className={`group relative flex flex-col items-center ${
                    layout === "compact" ? "gap-1 p-1.5" : "gap-1.5 p-2"
                  } rounded-2xl transition-all cursor-pointer hover:bg-[var(--bg-hover)]`}
                  style={{
                    background: isSelected ? "var(--bg-active)" : "transparent",
                    boxShadow: isSelected
                      ? "inset 0 0 0 1px var(--border-accent)"
                      : "none",
                  }}
                  title={app.name}
                >
                  <button
                    type="button"
                    onClick={(e) => togglePin(e, app)}
                    className={`absolute top-1.5 right-1.5 p-1 rounded-md transition-opacity cursor-pointer ${
                      isPinned
                        ? "opacity-90"
                        : "opacity-0 group-hover:opacity-65 hover:!opacity-100"
                    }`}
                    style={isPinned ? { color: "var(--accent-blue)" } : undefined}
                    title={isPinned ? tr("Desfijar", "Unpin") : tr("Fijar en Favoritas", "Pin to Favorites")}
                  >
                    <Pin size={12} />
                  </button>

                  {app.icon_data_url ? (
                    <div
                      className="rounded-2xl flex items-center justify-center"
                      style={{
                        width: renderedIcon,
                        height: renderedIcon,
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
                        width: renderedIcon,
                        height: renderedIcon,
                        fontSize: `${Math.max(11, Math.round(renderedIcon * 0.32))}px`,
                        background: getGradientForName(app.name),
                      }}
                    >
                      {getInitials(app.name)}
                    </div>
                  )}
                  <span
                    className={`${
                      layout === "compact" ? "text-[11px] line-clamp-1" : "text-xs line-clamp-2"
                    } font-medium text-center leading-tight w-full`}
                  >
                    {app.name}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Barra rápida del sistema + paginación + botones de energía de alto contraste */}
      <div
        className="shrink-0 px-5 py-2.5 border-t flex flex-wrap items-center justify-between gap-3"
        style={{
          background: acrylicOn ? "var(--launchpad-bar-acrylic)" : "var(--bg-card)",
          borderColor: acrylicOn ? "var(--launchpad-border)" : "var(--border)",
        }}
      >
        {/* Accesos rápidos */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => runSystem("explorer")}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
            title={tr("Abrir Explorador de archivos", "Open File Explorer")}
          >
            <FolderOpen size={14} />
            <span>{tr("Archivos", "Files")}</span>
          </button>
          <button
            type="button"
            onClick={() => runSystem("terminal")}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
            title={tr("Abrir Terminal", "Open Terminal")}
          >
            <Terminal size={14} />
            <span>Terminal</span>
          </button>
          <button
            type="button"
            onClick={() => runSystem("taskmgr")}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
            title={tr("Administrador de tareas", "Task Manager")}
          >
            <Activity size={14} />
            <span>{tr("Tareas", "Tasks")}</span>
          </button>
          <button
            type="button"
            onClick={() => runSystem("settings")}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
            title={tr("Configuración de Windows", "Windows Settings")}
          >
            <Settings size={14} />
            <span>Windows</span>
          </button>
        </div>

        {/* Paginación */}
        {totalPages > 1 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="p-1 rounded-lg disabled:opacity-30 cursor-pointer hover:bg-[var(--bg-hover)]"
            >
              <ChevronLeft size={15} />
            </button>
            <div className="flex items-center gap-1.5">
              {Array.from({ length: totalPages }).map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setPage(idx)}
                  className="h-1.5 rounded-full transition-all cursor-pointer"
                  style={{
                    width: idx === safePage ? "16px" : "6px",
                    background:
                      idx === safePage
                        ? "var(--accent-blue)"
                        : "var(--launchpad-dot)",
                  }}
                />
              ))}
            </div>
            <button
              type="button"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="p-1 rounded-lg disabled:opacity-30 cursor-pointer hover:bg-[var(--bg-hover)]"
            >
              <ChevronRight size={15} />
            </button>
          </div>
        )}

        {/* Energía con alto contraste */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => runSystem("lock")}
            className="p-2 rounded-lg transition-colors cursor-pointer text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            title={tr("Bloquear equipo", "Lock PC")}
          >
            <Lock size={15} />
          </button>
          <button
            type="button"
            onClick={() => runSystem("sleep")}
            className="p-2 rounded-lg transition-colors cursor-pointer text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            title={tr("Suspender", "Sleep")}
          >
            <Moon size={15} />
          </button>
          <button
            type="button"
            onClick={() => runSystem("restart")}
            className="flex items-center gap-1 px-2 py-2 rounded-lg text-xs transition-colors cursor-pointer text-[var(--accent-red)] hover:bg-[var(--accent-red-soft)]"
            title={
              confirmPower === "restart"
                ? tr(
                    "Clic de nuevo para confirmar reinicio",
                    "Click again to confirm restart",
                  )
                : tr("Reiniciar", "Restart")
            }
          >
            <RotateCcw size={15} />
            {confirmPower === "restart" && <span>{tr("¿Reiniciar?", "Restart?")}</span>}
          </button>
          <button
            type="button"
            onClick={() => runSystem("shutdown")}
            className="flex items-center gap-1 px-2 py-2 rounded-lg text-xs transition-colors cursor-pointer text-[var(--accent-red)] hover:bg-[var(--accent-red-soft)]"
            title={
              confirmPower === "shutdown"
                ? tr(
                    "Clic de nuevo para confirmar apagado",
                    "Click again to confirm shutdown",
                  )
                : tr("Apagar", "Shut down")
            }
          >
            <Power size={15} />
            {confirmPower === "shutdown" && <span>{tr("¿Apagar?", "Shut down?")}</span>}
          </button>
        </div>
      </div>
    </div>
  );
}
