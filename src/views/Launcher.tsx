import React, { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Play,
  RefreshCw,
  Search,
  Shield,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { AppConfig, HooksStatus, LauncherAppItem } from "../types/ipc";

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
  "linear-gradient(135deg, #f43f5e 0%, #e11d48 100%)",
  "linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)",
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

export default function Launcher({ config, onUpdateConfig }: LauncherProps) {
  const [apps, setApps] = useState<LauncherAppItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<HooksStatus>({
    hook_running: false,
    launcher_hook_enabled: config.launcher_hook_enabled,
    fn_remap_enabled: config.fn_remap_enabled,
  });
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    app: LauncherAppItem;
  } | null>(null);

  const cols = Math.max(3, Math.min(10, config.launcher_columns || 6));
  const rows = Math.max(2, Math.min(6, config.launcher_rows || 4));
  const iconSize = Math.max(44, Math.min(96, config.launcher_icon_size || 64));
  const perPage = cols * rows;

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2400);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [appList, hookStatus] = await Promise.all([
        invoke<LauncherAppItem[]>("list_launcher_apps"),
        invoke<HooksStatus>("get_hooks_status"),
      ]);
      setApps(appList);
      setStatus(hookStatus);
    } catch (err) {
      notify(`Error al cargar accesos directos: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadData();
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

  const filteredApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    return apps.filter((app) => {
      const isHidden = app.hidden || hiddenSet.has(app.lnk_path) || hiddenSet.has(app.name);
      if (!showHidden && isHidden) return false;
      if (!q) return true;
      return (
        app.name.toLowerCase().includes(q) ||
        app.target_category.toLowerCase().includes(q)
      );
    });
  }, [apps, hiddenSet, query, showHidden]);

  const totalPages = Math.max(1, Math.ceil(filteredApps.length / perPage));
  const safePage = Math.min(page, totalPages - 1);

  useEffect(() => {
    setPage(0);
  }, [query, cols, rows, showHidden]);

  const pageApps = useMemo(() => {
    const start = safePage * perPage;
    return filteredApps.slice(start, start + perPage);
  }, [filteredApps, perPage, safePage]);

  const handleToggleHook = async () => {
    const next = !status.launcher_hook_enabled;
    try {
      await invoke("set_launcher_hook", { enabled: next });
      setStatus((prev) => ({ ...prev, launcher_hook_enabled: next }));
      onUpdateConfig({ launcher_hook_enabled: next });
      notify(
        next
          ? "Hook de tecla Windows activado (solo al pulsarla sola)"
          : "Hook de tecla Windows desactivado",
      );
    } catch (err) {
      notify(`No se pudo cambiar el hook: ${String(err)}`);
    }
  };

  const handleLaunch = async (app: LauncherAppItem, asAdmin: boolean) => {
    setCtxMenu(null);
    try {
      await invoke("launch_shortcut", { lnkPath: app.lnk_path, asAdmin });
      notify(asAdmin ? `Abriendo ${app.name} como administrador` : `Abriendo ${app.name}`);
    } catch (err) {
      notify(`Error al abrir ${app.name}: ${String(err)}`);
    }
  };

  const handleToggleHide = (app: LauncherAppItem) => {
    setCtxMenu(null);
    const current = new Set(config.hidden_apps ?? []);
    const isHidden = current.has(app.lnk_path) || current.has(app.name);
    if (isHidden) {
      current.delete(app.lnk_path);
      current.delete(app.name);
      notify(`${app.name} ahora es visible`);
    } else {
      current.add(app.lnk_path);
      notify(`${app.name} ocultado del Launchpad`);
    }
    onUpdateConfig({ hidden_apps: Array.from(current) });
  };

  const handleContextMenu = (e: React.MouseEvent, app: LauncherAppItem) => {
    e.preventDefault();
    e.stopPropagation();
    const x = Math.min(e.clientX, window.innerWidth - 220);
    const y = Math.min(e.clientY, window.innerHeight - 150);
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
        if (e.deltaY > 0 && safePage < totalPages - 1) setPage(safePage + 1);
        if (e.deltaY < 0 && safePage > 0) setPage(safePage - 1);
      }}
    >
      {/* Cabecera */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Launchpad</h1>
          <p className="text-sm opacity-70">
            {filteredApps.length} aplicaciones indexadas
            {hiddenCount > 0 ? ` · ${hiddenCount} ocultas` : ""}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {/* Toggle Hook tecla Windows */}
          <button
            type="button"
            onClick={handleToggleHook}
            className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-sm font-medium border transition-all cursor-pointer"
            style={{
              backgroundColor: status.launcher_hook_enabled
                ? "rgba(59, 130, 246, 0.16)"
                : "var(--card-bg, rgba(128,128,128,0.08))",
              borderColor: status.launcher_hook_enabled
                ? "rgba(59, 130, 246, 0.5)"
                : "var(--border-color, rgba(128,128,128,0.22))",
            }}
            title="Intercepta la tecla Windows solo cuando se pulsa y suelta sin combinar"
          >
            <span
              className="w-2 h-2 rounded-full"
              style={{
                backgroundColor: status.launcher_hook_enabled
                  ? "#3b82f6"
                  : "#9ca3af",
              }}
            />
            <span>Tecla Win → Launchpad</span>
            <span
              className="text-xs px-1.5 py-0.5 rounded-md font-semibold"
              style={{
                backgroundColor: status.launcher_hook_enabled
                  ? "#3b82f6"
                  : "rgba(128,128,128,0.22)",
                color: status.launcher_hook_enabled ? "#ffffff" : "inherit",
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
                ? "rgba(59, 130, 246, 0.15)"
                : "var(--card-bg, rgba(128,128,128,0.08))",
              borderColor: "var(--border-color, rgba(128,128,128,0.22))",
            }}
            title="Ajustes de cuadrícula"
          >
            <SlidersHorizontal size={18} />
          </button>

          <button
            type="button"
            onClick={loadData}
            className="p-2 rounded-xl border transition-colors cursor-pointer"
            style={{
              backgroundColor: "var(--card-bg, rgba(128,128,128,0.08))",
              borderColor: "var(--border-color, rgba(128,128,128,0.22))",
            }}
            title="Reescanear accesos directos"
          >
            <RefreshCw size={18} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {/* Panel de ajustes */}
      {showSettings && (
        <div
          className="mb-4 p-4 rounded-2xl border grid grid-cols-1 md:grid-cols-4 gap-4 text-sm"
          style={{
            backgroundColor: "var(--card-bg, rgba(128,128,128,0.07))",
            borderColor: "var(--border-color, rgba(128,128,128,0.2))",
          }}
        >
          <label className="flex flex-col gap-1.5">
            <span className="opacity-75">Columnas: {cols}</span>
            <input
              type="range"
              min={4}
              max={10}
              value={cols}
              onChange={(e) =>
                onUpdateConfig({ launcher_columns: Number(e.target.value) })
              }
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="opacity-75">Filas: {rows}</span>
            <input
              type="range"
              min={2}
              max={6}
              value={rows}
              onChange={(e) =>
                onUpdateConfig({ launcher_rows: Number(e.target.value) })
              }
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="opacity-75">Tamaño de icono: {iconSize} px</span>
            <input
              type="range"
              min={44}
              max={96}
              step={4}
              value={iconSize}
              onChange={(e) =>
                onUpdateConfig({ launcher_icon_size: Number(e.target.value) })
              }
            />
          </label>
          <div className="flex items-center justify-between md:justify-end">
            <button
              type="button"
              onClick={() => setShowHidden((v) => !v)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg border cursor-pointer"
              style={{
                borderColor: "var(--border-color, rgba(128,128,128,0.25))",
                backgroundColor: showHidden
                  ? "rgba(59, 130, 246, 0.14)"
                  : "transparent",
              }}
            >
              {showHidden ? <Eye size={15} /> : <EyeOff size={15} />}
              <span>{showHidden ? "Mostrando ocultas" : "Ver ocultas"}</span>
            </button>
          </div>
        </div>
      )}

      {/* Buscador estilo macOS */}
      <div className="flex justify-center mb-6">
        <div
          className="relative w-full max-w-md flex items-center px-3.5 py-2 rounded-2xl border"
          style={{
            backgroundColor: "var(--card-bg, rgba(128,128,128,0.09))",
            borderColor: "var(--border-color, rgba(128,128,128,0.22))",
          }}
        >
          <Search size={16} className="opacity-60 mr-2.5 shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar aplicaciones o categorías..."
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
      </div>

      {/* Cuadrícula paginable */}
      <div className="relative flex-1 flex items-center justify-center min-h-0">
        {totalPages > 1 && (
          <button
            type="button"
            disabled={safePage === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            className="absolute left-0 z-10 p-2 rounded-full border disabled:opacity-25 transition-opacity cursor-pointer"
            style={{
              backgroundColor: "var(--card-bg, rgba(128,128,128,0.12))",
              borderColor: "var(--border-color, rgba(128,128,128,0.25))",
            }}
            title="Página anterior"
          >
            <ChevronLeft size={20} />
          </button>
        )}

        {loading ? (
          <div className="text-sm opacity-70">Indexando aplicaciones...</div>
        ) : pageApps.length === 0 ? (
          <div className="text-sm opacity-70">
            No se encontraron aplicaciones que coincidan con tu búsqueda.
          </div>
        ) : (
          <div
            className="grid gap-y-5 gap-x-4 w-full max-w-5xl px-10"
            style={{
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            }}
          >
            {pageApps.map((app) => {
              const isHidden =
                app.hidden || hiddenSet.has(app.lnk_path) || hiddenSet.has(app.name);
              return (
                <button
                  key={app.lnk_path}
                  type="button"
                  onClick={() => handleLaunch(app, false)}
                  onContextMenu={(e) => handleContextMenu(e, app)}
                  className="group flex flex-col items-center gap-2 p-2 rounded-2xl transition-transform hover:scale-105 cursor-pointer"
                  style={{ opacity: isHidden ? 0.45 : 1 }}
                  title={`${app.name}\nCategoría: ${app.target_category}\nClic derecho para más opciones`}
                >
                  <div
                    className="flex items-center justify-center rounded-2xl shadow-md text-white font-semibold tracking-wide transition-shadow group-hover:shadow-lg"
                    style={{
                      width: iconSize,
                      height: iconSize,
                      fontSize: Math.max(16, Math.round(iconSize * 0.34)),
                      background: getGradientForName(app.name),
                    }}
                  >
                    {getInitials(app.name)}
                  </div>
                  <span className="text-xs font-medium text-center leading-tight line-clamp-2 max-w-full px-1">
                    {app.name}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {totalPages > 1 && (
          <button
            type="button"
            disabled={safePage >= totalPages - 1}
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            className="absolute right-0 z-10 p-2 rounded-full border disabled:opacity-25 transition-opacity cursor-pointer"
            style={{
              backgroundColor: "var(--card-bg, rgba(128,128,128,0.12))",
              borderColor: "var(--border-color, rgba(128,128,128,0.25))",
            }}
            title="Página siguiente"
          >
            <ChevronRight size={20} />
          </button>
        )}
      </div>

      {/* Paginación con puntos */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 pt-4">
          {Array.from({ length: totalPages }).map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setPage(i)}
              className="rounded-full transition-all cursor-pointer"
              style={{
                width: i === safePage ? 18 : 7,
                height: 7,
                backgroundColor:
                  i === safePage ? "#3b82f6" : "rgba(128,128,128,0.35)",
              }}
              aria-label={`Ir a página ${i + 1}`}
            />
          ))}
        </div>
      )}

      {/* Menú contextual */}
      {ctxMenu && (
        <div
          className="fixed z-50 w-52 rounded-xl border shadow-xl p-1.5 text-sm backdrop-blur-md"
          style={{
            left: ctxMenu.x,
            top: ctxMenu.y,
            backgroundColor: "var(--panel-bg, rgba(28, 28, 32, 0.94))",
            borderColor: "var(--border-color, rgba(128,128,128,0.28))",
            color: "var(--text-primary, inherit)",
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => handleLaunch(ctxMenu.app, false)}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-blue-500/20 text-left cursor-pointer"
          >
            <Play size={14} />
            <span>Abrir</span>
          </button>
          <button
            type="button"
            onClick={() => handleLaunch(ctxMenu.app, true)}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-blue-500/20 text-left cursor-pointer"
          >
            <Shield size={14} />
            <span>Abrir como admin</span>
          </button>
          <div className="my-1 border-t border-white/10" />
          <button
            type="button"
            onClick={() => handleToggleHide(ctxMenu.app)}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-blue-500/20 text-left cursor-pointer"
          >
            {hiddenSet.has(ctxMenu.app.lnk_path) ||
            hiddenSet.has(ctxMenu.app.name) ||
            ctxMenu.app.hidden ? (
              <>
                <Eye size={14} />
                <span>Mostrar en Launchpad</span>
              </>
            ) : (
              <>
                <EyeOff size={14} />
                <span>Ocultar</span>
              </>
            )}
          </button>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl border text-xs font-medium shadow-lg backdrop-blur-md"
          style={{
            backgroundColor: "var(--panel-bg, rgba(28, 28, 32, 0.92))",
            borderColor: "var(--border-color, rgba(128,128,128,0.28))",
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
