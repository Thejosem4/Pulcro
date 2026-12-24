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
  Power,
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

export default function LaunchpadOverlay({ config }: { config: AppConfig }) {
  const [apps, setApps] = useState<LauncherAppItem[]>([]);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Todas");
  const [page, setPage] = useState(0);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [confirmPower, setConfirmPower] = useState<"restart" | "shutdown" | null>(
    null,
  );
  const inputRef = useRef<HTMLInputElement>(null);

  const cols = Math.max(4, Math.min(8, config.launcher_columns || 6));
  const rows = Math.max(2, Math.min(5, config.launcher_rows || 4));
  const perPage = cols * rows;

  const loadApps = useCallback(async () => {
    try {
      const list = await invoke<LauncherAppItem[]>("list_launcher_apps", {
        refresh: false,
      });
      setApps(list);
    } catch {
      // Silencioso
    }
  }, []);

  const hideOverlay = useCallback(() => {
    setConfirmPower(null);
    invoke("hide_launchpad_overlay").catch(() => {});
  }, []);

  useEffect(() => {
    loadApps();
    const unlisten = listen("launchpad-opened", () => {
      setQuery("");
      setCategory("Todas");
      setPage(0);
      setSelectedIdx(0);
      setConfirmPower(null);
      setApps((prev) => {
        if (prev.length === 0) {
          void loadApps();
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

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of apps) {
      if (a.hidden || hiddenSet.has(a.lnk_path) || hiddenSet.has(a.name)) {
        continue;
      }
      counts.set(a.target_category, (counts.get(a.target_category) ?? 0) + 1);
    }
    const top = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([cat]) => cat);
    return ["Todas", ...top];
  }, [apps, hiddenSet]);

  const filteredApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    return apps.filter((app) => {
      if (app.hidden || hiddenSet.has(app.lnk_path) || hiddenSet.has(app.name)) {
        return false;
      }
      if (category !== "Todas" && app.target_category !== category) {
        return false;
      }
      if (!q) return true;
      return (
        app.name.toLowerCase().includes(q) ||
        app.target_category.toLowerCase().includes(q)
      );
    });
  }, [apps, hiddenSet, category, query]);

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
      className="w-screen h-screen flex flex-col rounded-2xl border overflow-hidden select-none"
      style={{
        background: "var(--bg-sidebar)",
        borderColor: "var(--border)",
        color: "var(--text-primary)",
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
      <div className="shrink-0 px-6 pt-5 pb-3 flex items-center gap-3">
        <div
          className="flex-1 flex items-center px-4 py-2.5 rounded-xl border"
          style={{
            background: "var(--bg-card)",
            borderColor: "var(--border)",
          }}
        >
          <Search size={17} className="opacity-60 mr-3 shrink-0" />
          <input
            ref={inputRef}
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Escribe para buscar aplicaciones... (Enter para abrir, Esc para cerrar)"
            className="w-full bg-transparent outline-none text-sm"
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
          onClick={hideOverlay}
          className="p-2.5 rounded-xl border opacity-75 hover:opacity-100 cursor-pointer"
          style={{
            background: "var(--bg-card)",
            borderColor: "var(--border)",
          }}
          title="Cerrar (Esc)"
        >
          <X size={16} />
        </button>
      </div>

      {/* Categorías rápidas */}
      <div className="shrink-0 px-6 pb-3 flex items-center gap-2 overflow-x-auto">
        {categories.map((cat) => {
          const active = cat === category;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className="px-3 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer shrink-0"
              style={{
                background: active ? "var(--accent)" : "var(--bg-card)",
                borderColor: active ? "var(--accent)" : "var(--border)",
                color: active ? "#ffffff" : "var(--text-secondary)",
              }}
            >
              {cat}
            </button>
          );
        })}
      </div>

      {/* Cuadrícula de aplicaciones sin solapamientos */}
      <div className="flex-1 min-h-0 overflow-y-auto px-6 py-2">
        {pageApps.length === 0 ? (
          <div className="h-full flex items-center justify-center text-sm opacity-65">
            No se encontraron aplicaciones que coincidan con "{query}".
          </div>
        ) : (
          <div
            className="grid gap-3"
            style={{
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            }}
          >
            {pageApps.map((app, idx) => {
              const isSelected = idx === selectedIdx;
              return (
                <button
                  key={app.lnk_path}
                  type="button"
                  onClick={() => launchApp(app, false)}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  className="flex flex-col items-center gap-2 p-2.5 rounded-2xl transition-transform hover:scale-105 cursor-pointer"
                  style={{
                    background: isSelected ? "var(--bg-card-hover)" : "transparent",
                    outline: isSelected ? "1px solid var(--accent)" : "none",
                  }}
                  title={`${app.name} (${app.target_category})`}
                >
                  {app.icon_data_url ? (
                    <div
                      className="w-12 h-12 rounded-2xl flex items-center justify-center p-1.5"
                      style={{
                        background: "var(--bg-card)",
                        border: "1px solid var(--border)",
                      }}
                    >
                      <img
                        src={app.icon_data_url}
                        alt={app.name}
                        className="w-9 h-9 object-contain pointer-events-none"
                        draggable={false}
                      />
                    </div>
                  ) : (
                    <div
                      className="w-12 h-12 rounded-2xl flex items-center justify-center text-white font-bold text-sm shadow-md"
                      style={{ background: getGradientForName(app.name) }}
                    >
                      {getInitials(app.name)}
                    </div>
                  )}
                  <span className="text-xs font-medium text-center leading-tight line-clamp-2 w-full">
                    {app.name}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Paginación + Barra rápida del sistema */}
      <div
        className="shrink-0 px-6 py-3 border-t flex flex-wrap items-center justify-between gap-3"
        style={{
          background: "var(--bg-card)",
          borderColor: "var(--border)",
        }}
      >
        {/* Accesos rápidos de sistema */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => runSystem("explorer")}
            className="btn btn-ghost text-xs px-2.5 py-1.5"
            title="Abrir Explorador de archivos"
          >
            <FolderOpen size={14} />
            <span>Archivos</span>
          </button>
          <button
            type="button"
            onClick={() => runSystem("terminal")}
            className="btn btn-ghost text-xs px-2.5 py-1.5"
            title="Abrir Terminal"
          >
            <Terminal size={14} />
            <span>Terminal</span>
          </button>
          <button
            type="button"
            onClick={() => runSystem("taskmgr")}
            className="btn btn-ghost text-xs px-2.5 py-1.5"
            title="Administrador de tareas"
          >
            <Activity size={14} />
            <span>Tareas</span>
          </button>
          <button
            type="button"
            onClick={() => runSystem("settings")}
            className="btn btn-ghost text-xs px-2.5 py-1.5"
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
              className="p-1 rounded-lg disabled:opacity-30 cursor-pointer"
            >
              <ChevronLeft size={16} />
            </button>
            <div className="flex items-center gap-1.5">
              {Array.from({ length: totalPages }).map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setPage(idx)}
                  className="h-2 rounded-full transition-all cursor-pointer"
                  style={{
                    width: idx === safePage ? "16px" : "8px",
                    background:
                      idx === safePage ? "var(--accent)" : "var(--text-muted)",
                  }}
                />
              ))}
            </div>
            <button
              type="button"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="p-1 rounded-lg disabled:opacity-30 cursor-pointer"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        )}

        {/* Energía */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => runSystem("lock")}
            className="btn btn-ghost text-xs px-2 py-1.5"
            title="Bloquear equipo"
          >
            <Lock size={14} />
          </button>
          <button
            type="button"
            onClick={() => runSystem("sleep")}
            className="btn btn-ghost text-xs px-2 py-1.5"
            title="Suspender"
          >
            <Moon size={14} />
          </button>
          <button
            type="button"
            onClick={() => runSystem("restart")}
            className="btn btn-ghost text-xs px-2 py-1.5"
            style={
              confirmPower === "restart"
                ? { color: "var(--warning)", borderColor: "var(--warning)" }
                : undefined
            }
            title={
              confirmPower === "restart"
                ? "Clic de nuevo para confirmar reinicio"
                : "Reiniciar"
            }
          >
            <RotateCcw size={14} />
            {confirmPower === "restart" && <span>¿Reiniciar?</span>}
          </button>
          <button
            type="button"
            onClick={() => runSystem("shutdown")}
            className="btn btn-ghost text-xs px-2 py-1.5"
            style={
              confirmPower === "shutdown"
                ? { color: "var(--danger)", borderColor: "var(--danger)" }
                : undefined
            }
            title={
              confirmPower === "shutdown"
                ? "Clic de nuevo para confirmar apagado"
                : "Apagar"
            }
          >
            <Power size={14} />
            {confirmPower === "shutdown" && <span>¿Apagar?</span>}
          </button>
        </div>
      </div>
    </div>
  );
}
