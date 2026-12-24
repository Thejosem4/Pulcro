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

  const cols = Math.max(4, Math.min(8, config.launcher_columns || 6));
  const rows = Math.max(2, Math.min(5, config.launcher_rows || 4));
  const perPage = cols * rows;
  const acrylicOn = config.launchpad_acrylic ?? true;

  const loadApps = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) setRefreshing(true);
    try {
      if (forceRefresh) {
        await invoke("invalidate_launcher_cache");
      }
      const list = await invoke<LauncherAppItem[]>("list_launcher_apps", {
        refresh: forceRefresh,
      });
      setApps(list);
    } catch {
      // Silencioso
    } finally {
      if (forceRefresh) setRefreshing(false);
    }
  }, []);

  const hideOverlay = useCallback(() => {
    setConfirmPower(null);
    invoke("hide_launchpad_overlay").catch(() => {});
  }, []);

  useEffect(() => {
    loadApps(false);
    const unlisten = listen("launchpad-opened", () => {
      setQuery("");
      setCategory("Todas");
      setPage(0);
      setSelectedIdx(0);
      setConfirmPower(null);
      setApps((prev) => {
        if (prev.length === 0) {
          void loadApps(false);
        }
        return prev;
      });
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

  const filteredApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    const showFiller = config.show_filler_apps ?? false;
    return apps.filter((app) => {
      if (app.hidden || hiddenSet.has(app.lnk_path) || hiddenSet.has(app.name)) {
        return false;
      }
      if (!showFiller && !q && isFillerApp(app.name)) {
        return false;
      }
      if (category === "Fijadas") {
        if (!pinnedSet.has(app.lnk_path)) return false;
      } else if (category !== "Todas" && app.target_category !== category) {
        return false;
      }
      if (!q) return true;
      return (
        app.name.toLowerCase().includes(q) ||
        app.target_category.toLowerCase().includes(q)
      );
    });
  }, [apps, hiddenSet, pinnedSet, category, query, config.show_filler_apps]);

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

    if (e.key === "ArrowRight") {
      e.preventDefault();
      setSelectedIdx((i) => Math.min(pageApps.length - 1, i + 1));
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setSelectedIdx((i) => Math.max(0, i - 1));
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIdx((i) => Math.min(pageApps.length - 1, i + cols));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIdx((i) => Math.max(0, i - cols));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = pageApps[selectedIdx] ?? pageApps[0];
      if (target) launchApp(target, e.ctrlKey && e.shiftKey);
    }
  };

  return (
    <div
      className="w-screen h-screen flex flex-col rounded-2xl border border-white/10 overflow-hidden select-none"
      style={{
        background: acrylicOn
          ? "rgba(17, 21, 31, 0.72)"
          : "var(--bg-sidebar)",
        color: acrylicOn ? "#f3f4f6" : "var(--text-primary)",
        boxShadow: "0 24px 64px rgba(0, 0, 0, 0.55)",
      }}
      onKeyDown={handleKeyDown}
      onWheel={(e) => {
        if (Math.abs(e.deltaY) < 12) return;
        if (e.deltaY > 0 && safePage < totalPages - 1) setPage(safePage + 1);
        if (e.deltaY < 0 && safePage > 0) setPage(safePage - 1);
      }}
    >
      {/* Buscador superior */}
      <div className="shrink-0 px-6 pt-4 pb-2.5 flex items-center gap-2.5">
        <div
          className="flex-1 flex items-center px-4 py-2.5 rounded-xl border border-white/10"
          style={{
            background: acrylicOn ? "rgba(255, 255, 255, 0.06)" : "var(--bg-card)",
          }}
        >
          <Search size={17} className="opacity-65 mr-3 shrink-0" />
          <input
            ref={inputRef}
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar aplicaciones... (Enter para abrir, Esc para cerrar)"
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
          className="p-2.5 rounded-xl border border-white/10 opacity-75 hover:opacity-100 hover:bg-white/10 transition-colors cursor-pointer"
          style={{
            background: acrylicOn ? "rgba(255, 255, 255, 0.05)" : "var(--bg-card)",
          }}
          title="Recargar iconos y aplicaciones"
        >
          <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
        </button>
        <button
          type="button"
          onClick={hideOverlay}
          className="p-2.5 rounded-xl border border-white/10 opacity-75 hover:opacity-100 hover:bg-white/10 transition-colors cursor-pointer"
          style={{
            background: acrylicOn ? "rgba(255, 255, 255, 0.05)" : "var(--bg-card)",
          }}
          title="Cerrar (Esc)"
        >
          <X size={15} />
        </button>
      </div>

      {/* Pestañas minimalistas sin bordes pesados */}
      <div className="shrink-0 px-6 pb-2 flex items-center gap-1 border-b border-white/10 overflow-x-auto">
        {CATEGORIES.map((cat) => {
          const active = cat === category;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className="relative px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer shrink-0 rounded-lg hover:bg-white/5"
              style={{
                color: active ? "#60a5fa" : "rgba(229, 231, 235, 0.7)",
              }}
            >
              {cat}
              {active && (
                <span
                  className="absolute left-2 right-2 bottom-0 h-0.5 rounded-full"
                  style={{ background: "#3b82f6" }}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Cuadrícula compacta con iconos nítidos */}
      <div className="flex-1 min-h-0 overflow-y-auto px-6 py-3">
        {pageApps.length === 0 ? (
          <div className="h-full flex items-center justify-center text-sm opacity-65">
            {category === "Fijadas"
              ? "Aún no tienes aplicaciones fijadas. Pasa el cursor sobre una app y pulsa el pin."
              : `No se encontraron aplicaciones para "${query}".`}
          </div>
        ) : (
          <div
            className="grid gap-2"
            style={{
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            }}
          >
            {pageApps.map((app, idx) => {
              const isSelected = idx === selectedIdx;
              const isPinned = pinnedSet.has(app.lnk_path);
              return (
                <div
                  key={app.lnk_path}
                  onClick={() => launchApp(app, false)}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  className="group relative flex flex-col items-center gap-1.5 p-2 rounded-2xl transition-all hover:bg-white/10 cursor-pointer"
                  style={{
                    background: isSelected ? "rgba(59, 130, 246, 0.14)" : "transparent",
                    boxShadow: isSelected
                      ? "inset 0 0 0 1px rgba(96, 165, 250, 0.45)"
                      : "none",
                  }}
                  title={app.name}
                >
                  <button
                    type="button"
                    onClick={(e) => togglePin(e, app)}
                    className={`absolute top-1.5 right-1.5 p-1 rounded-md transition-opacity cursor-pointer ${
                      isPinned
                        ? "opacity-90 text-blue-400"
                        : "opacity-0 group-hover:opacity-65 hover:!opacity-100"
                    }`}
                    title={isPinned ? "Desfijar" : "Fijar en Favoritas"}
                  >
                    <Pin size={12} />
                  </button>

                  {app.icon_data_url ? (
                    <div className="w-12 h-12 rounded-2xl flex items-center justify-center">
                      <img
                        src={app.icon_data_url}
                        alt={app.name}
                        className="w-11 h-11 object-contain pointer-events-none drop-shadow"
                        draggable={false}
                      />
                    </div>
                  ) : (
                    <div
                      className="w-11 h-11 rounded-2xl flex items-center justify-center text-white font-bold text-sm shadow-md"
                      style={{ background: getGradientForName(app.name) }}
                    >
                      {getInitials(app.name)}
                    </div>
                  )}
                  <span className="text-xs font-medium text-center leading-tight line-clamp-2 w-full">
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
        className="shrink-0 px-5 py-2.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-3"
        style={{
          background: acrylicOn ? "rgba(12, 15, 23, 0.55)" : "var(--bg-card)",
        }}
      >
        {/* Accesos rápidos */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => runSystem("explorer")}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs hover:bg-white/10 transition-colors cursor-pointer"
            title="Abrir Explorador de archivos"
          >
            <FolderOpen size={14} />
            <span>Archivos</span>
          </button>
          <button
            type="button"
            onClick={() => runSystem("terminal")}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs hover:bg-white/10 transition-colors cursor-pointer"
            title="Abrir Terminal"
          >
            <Terminal size={14} />
            <span>Terminal</span>
          </button>
          <button
            type="button"
            onClick={() => runSystem("taskmgr")}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs hover:bg-white/10 transition-colors cursor-pointer"
            title="Administrador de tareas"
          >
            <Activity size={14} />
            <span>Tareas</span>
          </button>
          <button
            type="button"
            onClick={() => runSystem("settings")}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs hover:bg-white/10 transition-colors cursor-pointer"
            title="Configuración de Windows"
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
              className="p-1 rounded-lg disabled:opacity-30 hover:bg-white/10 cursor-pointer"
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
                      idx === safePage ? "#3b82f6" : "rgba(255,255,255,0.28)",
                  }}
                />
              ))}
            </div>
            <button
              type="button"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="p-1 rounded-lg disabled:opacity-30 hover:bg-white/10 cursor-pointer"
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
            className="p-2 rounded-lg text-gray-200 hover:bg-white/15 hover:text-white transition-colors cursor-pointer"
            title="Bloquear equipo"
          >
            <Lock size={15} />
          </button>
          <button
            type="button"
            onClick={() => runSystem("sleep")}
            className="p-2 rounded-lg text-gray-200 hover:bg-white/15 hover:text-white transition-colors cursor-pointer"
            title="Suspender"
          >
            <Moon size={15} />
          </button>
          <button
            type="button"
            onClick={() => runSystem("restart")}
            className="flex items-center gap-1 px-2 py-2 rounded-lg text-xs text-rose-300 hover:bg-rose-500/20 hover:text-rose-200 transition-colors cursor-pointer"
            title={
              confirmPower === "restart"
                ? "Clic de nuevo para confirmar reinicio"
                : "Reiniciar"
            }
          >
            <RotateCcw size={15} />
            {confirmPower === "restart" && <span>¿Reiniciar?</span>}
          </button>
          <button
            type="button"
            onClick={() => runSystem("shutdown")}
            className="flex items-center gap-1 px-2 py-2 rounded-lg text-xs text-rose-300 hover:bg-rose-500/25 hover:text-rose-100 transition-colors cursor-pointer"
            title={
              confirmPower === "shutdown"
                ? "Clic de nuevo para confirmar apagado"
                : "Apagar"
            }
          >
            <Power size={15} />
            {confirmPower === "shutdown" && <span>¿Apagar?</span>}
          </button>
        </div>
      </div>
    </div>
  );
}
