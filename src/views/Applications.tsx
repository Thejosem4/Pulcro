import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  AppWindow,
  CheckCircle2,
  FolderSearch,
  Loader2,
  Package,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  DeleteLeftoversResult,
  InstalledApp,
  JobItem,
  LeftoverItem,
} from "../types/ipc";
import { useJobs } from "../context/JobsContext";
import AppUpdatesTab from "../components/AppUpdatesTab";
import { useI18n } from "../i18n";

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

function formatSizeKb(kb: number): string {
  if (!kb || kb <= 0) return "—";
  return formatBytes(kb * 1024);
}

type AppTab = "win32" | "uwp" | "updates";

export default function Applications() {
  const { tr } = useI18n();
  const { snapshot, cancelJob } = useJobs();
  const [apps, setApps] = useState<InstalledApp[]>([]);
  const [tab, setTab] = useState<AppTab>("win32");
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [loading, setLoading] = useState(false);
  const [selectedUwpIds, setSelectedUwpIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const handledUninstallsRef = useRef<Set<string>>(new Set());

  const uninstallJobByTarget = useMemo(() => {
    const map = new Map<string, JobItem>();
    for (const j of snapshot.jobs) {
      if (j.kind === "app_uninstall") {
        map.set(j.target, j);
      }
    }
    return map;
  }, [snapshot.jobs]);

  // Confirmación de desinstalación
  const [confirmApp, setConfirmApp] = useState<InstalledApp | null>(null);
  const [confirmBatchUwp, setConfirmBatchUwp] = useState(false);

  // Escáner de restos
  const [leftovers, setLeftovers] = useState<LeftoverItem[]>([]);
  const [selectedLeftovers, setSelectedLeftovers] = useState<Set<string>>(
    new Set(),
  );
  const [scanningLeftovers, setScanningLeftovers] = useState(false);
  const [deletingLeftovers, setDeletingLeftovers] = useState(false);
  const [confirmDeleteLeftovers, setConfirmDeleteLeftovers] = useState(false);
  const [recentUninstalled, setRecentUninstalled] = useState<string[]>([]);

  const loadApps = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await invoke<InstalledApp[]>("list_installed_apps");
      setApps(list);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadApps();
  }, []);

  useEffect(() => {
    const newlyCompleted = snapshot.jobs.filter(
      (j) =>
        j.kind === "app_uninstall" &&
        j.status === "completed" &&
        !handledUninstallsRef.current.has(j.id),
    );
    if (newlyCompleted.length === 0) return;

    const removedIds = new Set<string>();
    const namesToScan: string[] = [];
    for (const job of newlyCompleted) {
      handledUninstallsRef.current.add(job.id);
      removedIds.add(job.target);
      const cleanName = job.title.replace(/^Desinstalar\s+/i, "").trim();
      if (cleanName) namesToScan.push(cleanName);
    }

    setApps((prev) => prev.filter((a) => !removedIds.has(a.id)));
    setSelectedUwpIds((prev) => {
      const next = new Set(prev);
      removedIds.forEach((id) => next.delete(id));
      return next;
    });

    if (namesToScan.length > 0) {
      setRecentUninstalled((prev) =>
        Array.from(new Set([...namesToScan, ...prev])).slice(0, 10),
      );
      void runLeftoverScan(namesToScan);
    }
  }, [snapshot.jobs]);

  const win32Apps = useMemo(
    () => apps.filter((a) => a.app_type === "win32"),
    [apps],
  );
  const uwpApps = useMemo(
    () => apps.filter((a) => a.app_type === "uwp"),
    [apps],
  );

  const visibleApps = useMemo(() => {
    const base = tab === "win32" ? win32Apps : uwpApps;
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter((a) => {
      if (
        a.name.toLowerCase().includes(q) ||
        a.publisher.toLowerCase().includes(q)
      ) {
        return true;
      }
      if (a.app_type === "uwp") {
        // Buscar también por nombre del paquete UWP (sin prefijo interno ni sufijo de versión/arquitectura)
        const pkgName = (a.id.split("_")[0] || a.id).toLowerCase();
        return pkgName.includes(q);
      }
      return false;
    });
  }, [tab, win32Apps, uwpApps, deferredQuery]);

  const suggestedUwp = useMemo(
    () => uwpApps.filter((a) => a.is_bloatware_suggested),
    [uwpApps],
  );

  const handleMarkSuggested = () => {
    setTab("uwp");
    setSelectedUwpIds(new Set(suggestedUwp.map((a) => a.id)));
  };

  const toggleUwpSelection = (id: string) => {
    setSelectedUwpIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const runLeftoverScan = async (names: string[], manualTrigger = false) => {
    if (names.length === 0) return;
    setScanningLeftovers(true);
    try {
      const found = await invoke<LeftoverItem[]>("scan_leftovers", {
        appNames: names,
      });
      setLeftovers(found);
      setSelectedLeftovers(new Set(found.map((f) => f.path)));
      if (manualTrigger) {
        setStatusMsg(
          found.length > 0
            ? tr(
                `Se encontraron ${found.length} carpeta(s) residual(es) para "${names[0]}".`,
                `Found ${found.length} leftover folder(s) for "${names[0]}".`,
              )
            : tr(
                `No se encontraron carpetas residuales para "${names[0]}" en AppData, LocalAppData ni ProgramData.`,
                `No leftover folders found for "${names[0]}" in AppData, LocalAppData, or ProgramData.`,
              ),
        );
        window.setTimeout(() => {
          document
            .getElementById("leftovers-panel")
            ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }, 60);
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setScanningLeftovers(false);
    }
  };

  const handleConfirmUninstallSingle = async () => {
    const target = confirmApp;
    setConfirmApp(null);
    if (!target) return;

    setError(null);
    setStatusMsg(null);
    try {
      await invoke<string>("uninstall_app", {
        appType: target.app_type,
        id: target.id,
        name: target.name,
        uninstallString: target.uninstall_string,
      });
      setStatusMsg(
        tr(
          `Desinstalación de "${target.name}" añadida a la cola en segundo plano.`,
          `Uninstall of "${target.name}" queued in the background.`,
        ),
      );
    } catch (err) {
      setError(String(err));
    }
  };

  const handleConfirmBatchUwp = async () => {
    setConfirmBatchUwp(false);
    const toRemove = uwpApps.filter((a) => selectedUwpIds.has(a.id));
    if (toRemove.length === 0) return;

    setError(null);
    setStatusMsg(null);
    let queued = 0;
    for (const app of toRemove) {
      try {
        await invoke<string>("uninstall_app", {
          appType: "uwp",
          id: app.id,
          name: app.name,
          uninstallString: app.uninstall_string,
        });
        queued++;
      } catch {
        // Ignorar individual si falta
      }
    }
    setSelectedUwpIds(new Set());
    if (queued > 0) {
      setStatusMsg(
        tr(
          `Se encolaron ${queued} desinstalaciones UWP en segundo plano.`,
          `Queued ${queued} UWP uninstall(s) in the background.`,
        ),
      );
    }
  };

  const handleConfirmDeleteLeftovers = async () => {
    setConfirmDeleteLeftovers(false);
    const paths = Array.from(selectedLeftovers);
    if (paths.length === 0) return;

    setDeletingLeftovers(true);
    setError(null);
    try {
      const res = await invoke<DeleteLeftoversResult>("delete_leftovers", {
        paths,
      });
      const deletedSet = new Set(res.deleted_paths);
      setLeftovers((prev) => prev.filter((item) => !deletedSet.has(item.path)));
      setSelectedLeftovers((prev) => {
        const next = new Set(prev);
        deletedSet.forEach((p) => next.delete(p));
        return next;
      });
      if (res.deleted_paths.length > 0) {
        setStatusMsg(
          tr(
            `Restos eliminados: ${res.deleted_paths.length} carpeta(s) borrada(s), se liberaron ${formatBytes(res.freed_bytes)}.`,
            `Leftovers removed: ${res.deleted_paths.length} folder(s) deleted, ${formatBytes(res.freed_bytes)} freed.`,
          ),
        );
      }
      if (res.failed_paths.length > 0) {
        setError(
          tr(
            `No se pudieron eliminar ${res.failed_paths.length} carpeta(s) (en uso o requieren permisos de Administrador): ${res.failed_paths[0]}`,
            `Could not delete ${res.failed_paths.length} folder(s) (in use or require Administrator privileges): ${res.failed_paths[0]}`,
          ),
        );
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setDeletingLeftovers(false);
    }
  };

  const selectedLeftoverBytes = useMemo(
    () =>
      leftovers
        .filter((l) => selectedLeftovers.has(l.path))
        .reduce((sum, l) => sum + l.size_bytes, 0),
    [leftovers, selectedLeftovers],
  );

  return (
    <div className="animate-fade-in" style={{ maxWidth: 1120, margin: "0 auto" }}>
      <div className="view-header">
        <div>
          <h1 className="view-title">{tr("Aplicaciones", "Applications")}</h1>
          <p className="view-subtitle">
            {tr(
              "Desinstala programas clásicos (Win32), apps de Windows (UWP) y limpia restos en AppData y ProgramData.",
              "Uninstall classic desktop programs (Win32), Windows apps (UWP), and remove leftovers in AppData and ProgramData.",
            )}
          </p>
        </div>

        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <button
            className="btn btn-secondary"
            onClick={loadApps}
            disabled={loading}
          >
            <RefreshCw
              size={15}
              className={loading ? "animate-spin-gpu" : undefined}
            />
            {tr("Actualizar", "Refresh")}
          </button>
        </div>
      </div>

      {/* Avisos */}
      {error && (
        <div
          className="card"
          style={{
            marginBottom: 14,
            borderColor: "var(--accent-red)",
            backgroundColor: "var(--accent-red-soft)",
            color: "var(--accent-red)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <AlertTriangle size={17} />
            <span style={{ fontSize: 13 }}>{error}</span>
          </div>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => setError(null)}
          >
            {tr("Cerrar", "Close")}
          </button>
        </div>
      )}

      {statusMsg && (
        <div
          className="card"
          style={{
            marginBottom: 14,
            borderColor: "var(--accent-emerald)",
            backgroundColor: "var(--accent-emerald-soft)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <CheckCircle2
              size={18}
              style={{ color: "var(--accent-emerald)" }}
            />
            <span style={{ fontSize: 13, color: "var(--text-primary)" }}>
              {statusMsg}
            </span>
          </div>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => setStatusMsg(null)}
          >
            {tr("Cerrar", "Close")}
          </button>
        </div>
      )}

      {/* Barra de pestañas y búsqueda */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
          marginBottom: 14,
        }}
      >
        <div className="segmented">
          <button
            className={`segmented-item ${tab === "win32" ? "active" : ""}`}
            onClick={() => setTab("win32")}
          >
            <AppWindow size={15} />
            {tr("Programas clásicos", "Classic programs")} ({win32Apps.length})
          </button>
          <button
            className={`segmented-item ${tab === "uwp" ? "active" : ""}`}
            onClick={() => setTab("uwp")}
          >
            <Package size={15} />
            {tr("Apps Windows UWP", "Windows UWP apps")} ({uwpApps.length})
          </button>
          <button
            className={`segmented-item ${tab === "updates" ? "active" : ""}`}
            onClick={() => setTab("updates")}
          >
            <Sparkles size={15} />
            {tr("Actualizaciones", "Updates")}
          </button>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            flex: 1,
            justifyContent: "flex-end",
            minWidth: 240,
            flexWrap: "wrap",
          }}
        >
          <div style={{ position: "relative", minWidth: 240, maxWidth: 320, flex: 1 }}>
            <Search
              size={15}
              style={{
                position: "absolute",
                left: 11,
                top: "50%",
                transform: "translateY(-50%)",
                color: "var(--text-muted)",
                pointerEvents: "none",
              }}
            />
            <input
              className="input"
              style={{ paddingLeft: 34 }}
              placeholder={tr(
                "Buscar aplicación o editor...",
                "Search app or publisher...",
              )}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          {suggestedUwp.length > 0 && (
            <button
              className="btn btn-secondary btn-sm"
              onClick={handleMarkSuggested}
            >
              <Sparkles size={14} style={{ color: "var(--accent-amber)" }} />
              {tr("Marcar sugeridas", "Select suggested")} ({suggestedUwp.length})
            </button>
          )}

          {tab === "uwp" && selectedUwpIds.size > 0 && (
            <button
              className="btn btn-danger btn-sm"
              onClick={() => setConfirmBatchUwp(true)}
            >
              <Trash2 size={14} />
              {tr("Desinstalar", "Uninstall")} ({selectedUwpIds.size})
            </button>
          )}
        </div>
      </div>

      {/* Contenido de pestaña */}
      {tab === "updates" ? (
        <AppUpdatesTab />
      ) : (
      <div className="table-wrap" style={{ marginBottom: 20 }}>
        <table className="table">
          <thead>
            <tr>
              {tab === "uwp" && <th style={{ width: 42 }}></th>}
              <th>{tr("Aplicación", "Application")}</th>
              <th>{tr("Editor", "Publisher")}</th>
              <th>{tr("Versión", "Version")}</th>
              {tab === "win32" && <th>{tr("Tamaño", "Size")}</th>}
              <th style={{ textAlign: "right" }}>{tr("Acción", "Action")}</th>
            </tr>
          </thead>
          <tbody>
            {loading && visibleApps.length === 0 ? (
              <tr>
                <td
                  colSpan={tab === "uwp" ? 5 : 5}
                  style={{
                    textAlign: "center",
                    padding: "36px 16px",
                    color: "var(--text-secondary)",
                  }}
                >
                  <Loader2
                    size={20}
                    className="animate-spin-gpu"
                    style={{ margin: "0 auto 8px", display: "block" }}
                  />
                  {tr(
                    "Cargando aplicaciones instaladas...",
                    "Loading installed applications...",
                  )}
                </td>
              </tr>
            ) : visibleApps.length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  style={{
                    textAlign: "center",
                    padding: "36px 16px",
                    color: "var(--text-muted)",
                  }}
                >
                  {tr(
                    "No se encontraron aplicaciones con ese filtro.",
                    "No applications found matching that filter.",
                  )}
                </td>
              </tr>
            ) : (
              visibleApps.map((app) => {
                const job = uninstallJobByTarget.get(app.id);
                const isJobActive =
                  job?.status === "queued" || job?.status === "running";
                return (
                  <tr key={app.id}>
                    {tab === "uwp" && (
                      <td>
                        <input
                          type="checkbox"
                          checked={selectedUwpIds.has(app.id)}
                          onChange={() => toggleUwpSelection(app.id)}
                          style={{
                            width: 15,
                            height: 15,
                            accentColor: "var(--accent-blue)",
                            cursor: "pointer",
                          }}
                        />
                      </td>
                    )}
                    <td>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          flexWrap: "wrap",
                        }}
                      >
                        {app.icon_data_url ? (
                          <img
                            src={app.icon_data_url}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            style={{
                              width: 26,
                              height: 26,
                              objectFit: "contain",
                              borderRadius: 6,
                              flexShrink: 0,
                            }}
                            draggable={false}
                          />
                        ) : (
                          <div
                            style={{
                              width: 26,
                              height: 26,
                              borderRadius: 6,
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              backgroundColor: "var(--bg-subtle)",
                              color: "var(--text-muted)",
                              flexShrink: 0,
                            }}
                          >
                            {app.app_type === "uwp" ? (
                              <Package size={14} />
                            ) : (
                              <AppWindow size={14} />
                            )}
                          </div>
                        )}
                        <span style={{ fontWeight: 550 }}>{app.name}</span>
                        {app.is_bloatware_suggested && (
                          <span className="badge badge-amber">
                            {tr("Sugerida", "Suggested")}
                          </span>
                        )}
                      </div>
                    </td>
                    <td style={{ color: "var(--text-secondary)" }}>
                      {app.publisher || "—"}
                    </td>
                    <td style={{ color: "var(--text-muted)", fontSize: 12.5 }}>
                      {app.version || "—"}
                    </td>
                    {tab === "win32" && (
                      <td style={{ color: "var(--text-secondary)" }}>
                        {formatSizeKb(app.size_kb)}
                      </td>
                    )}
                    <td style={{ textAlign: "right" }}>
                      <div
                        style={{
                          display: "inline-flex",
                          gap: 6,
                          alignItems: "center",
                        }}
                      >
                        <button
                          className="btn btn-ghost btn-sm"
                          title={tr(
                            "Buscar restos en AppData y ProgramData",
                            "Search leftovers in AppData and ProgramData",
                          )}
                          onClick={() => runLeftoverScan([app.name], true)}
                          disabled={scanningLeftovers}
                        >
                          <FolderSearch size={14} />
                        </button>
                        {isJobActive && job ? (
                          <div className="inline-flex items-center gap-1.5">
                            <span
                              className="inline-flex items-center gap-1 text-xs font-medium"
                              style={{ color: "var(--accent)" }}
                            >
                              <Loader2 size={12} className="animate-spin-gpu" />
                              {job.status === "queued"
                                ? tr("En cola", "Queued")
                                : tr("Desinstalando...", "Uninstalling...")}
                            </span>
                            <button
                              className="btn btn-ghost btn-sm"
                              style={{ color: "var(--danger)" }}
                              onClick={() => void cancelJob(job.id)}
                              title={tr(
                                "Cancelar desinstalación",
                                "Cancel uninstall",
                              )}
                            >
                              <X size={13} />
                              {tr("Cancelar", "Cancel")}
                            </button>
                          </div>
                        ) : (
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => setConfirmApp(app)}
                          >
                            <Trash2 size={14} />
                            {job?.status === "failed" ||
                            job?.status === "cancelled"
                              ? tr("Reintentar", "Retry")
                              : tr("Desinstalar", "Uninstall")}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      )}

      {/* Escáner de restos */}
      <div id="leftovers-panel" className="card">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
            marginBottom: leftovers.length > 0 ? 12 : 0,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <FolderSearch size={20} style={{ color: "var(--accent-blue)" }} />
            <div>
              <h3 className="card-title" style={{ margin: 0 }}>
                {tr(
                  "Escáner de restos (AppData / LocalAppData / ProgramData)",
                  "Leftover scanner (AppData / LocalAppData / ProgramData)",
                )}
              </h3>
              <p className="card-description">
                {tr(
                  "Detecta carpetas residuales tras desinstalar una aplicación para revisarlas antes de borrarlas.",
                  "Detects residual folders after uninstalling an app so you can review them before deleting.",
                )}
              </p>
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {recentUninstalled.length > 0 && (
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => runLeftoverScan(recentUninstalled)}
                disabled={scanningLeftovers}
              >
                {scanningLeftovers ? (
                  <Loader2 size={14} className="animate-spin-gpu" />
                ) : (
                  <Search size={14} />
                )}
                {tr("Escanear recientes", "Scan recent")}
              </button>
            )}
            {leftovers.length > 0 && selectedLeftovers.size > 0 && (
              <button
                className="btn btn-danger btn-sm"
                onClick={() => setConfirmDeleteLeftovers(true)}
                disabled={deletingLeftovers}
              >
                {deletingLeftovers ? (
                  <Loader2 size={14} className="animate-spin-gpu" />
                ) : (
                  <Trash2 size={14} />
                )}
                {tr("Eliminar restos", "Remove leftovers")} (
                {formatBytes(selectedLeftoverBytes)})
              </button>
            )}
          </div>
        </div>

        {scanningLeftovers && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              color: "var(--text-secondary)",
              fontSize: 13,
              marginTop: 10,
            }}
          >
            <Loader2 size={15} className="animate-spin-gpu" />
            {tr("Buscando carpetas residuales...", "Searching for leftover folders...")}
          </div>
        )}

        {!scanningLeftovers && leftovers.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 40 }}></th>
                  <th>{tr("Ruta detectada", "Detected path")}</th>
                  <th>{tr("Coincidencia", "Match")}</th>
                  <th style={{ textAlign: "right" }}>{tr("Tamaño", "Size")}</th>
                </tr>
              </thead>
              <tbody>
                {leftovers.map((item) => (
                  <tr key={item.path}>
                    <td>
                      <input
                        type="checkbox"
                        checked={selectedLeftovers.has(item.path)}
                        onChange={() => {
                          setSelectedLeftovers((prev) => {
                            const next = new Set(prev);
                            if (next.has(item.path)) next.delete(item.path);
                            else next.add(item.path);
                            return next;
                          });
                        }}
                        style={{
                          width: 15,
                          height: 15,
                          accentColor: "var(--accent-blue)",
                          cursor: "pointer",
                        }}
                      />
                    </td>
                    <td
                      style={{
                        fontFamily: "monospace",
                        fontSize: 12,
                        wordBreak: "break-all",
                      }}
                    >
                      {item.path}
                    </td>
                    <td>
                      <span className="badge badge-blue">{item.app_hint}</span>
                    </td>
                    <td style={{ textAlign: "right", fontWeight: 550 }}>
                      {formatBytes(item.size_bytes)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal confirmar desinstalación individual */}
      {confirmApp &&
        createPortal(
          <div
            style={{
              position: "fixed",
              inset: 0,
              backgroundColor: "rgba(0, 0, 0, 0.55)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 100,
              padding: 20,
            }}
          >
            <div
              className="card animate-fade-in"
              style={{
                maxWidth: 460,
                width: "100%",
                boxShadow: "var(--shadow-lg)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <AlertTriangle size={22} style={{ color: "var(--accent-amber)" }} />
                <h3 style={{ margin: 0, fontSize: 16.5, fontWeight: 650 }}>
                  {tr("Confirmar desinstalación", "Confirm uninstall")}
                </h3>
              </div>
              <p
                style={{
                  fontSize: 13.5,
                  color: "var(--text-secondary)",
                  margin: "12px 0 18px",
                }}
              >
                {tr("¿Deseas desinstalar", "Do you want to uninstall")}{" "}
                <strong>{confirmApp.name}</strong>?{" "}
                {confirmApp.app_type === "win32"
                  ? tr(
                      "Se iniciará su desinstalador oficial.",
                      "Its official uninstaller will launch.",
                    )
                  : tr(
                      "Se eliminará el paquete UWP para el usuario actual.",
                      "The UWP package will be removed for the current user.",
                    )}
              </p>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
                <button
                  className="btn btn-secondary"
                  onClick={() => setConfirmApp(null)}
                >
                  {tr("Cancelar", "Cancel")}
                </button>
                <button
                  className="btn btn-danger"
                  onClick={handleConfirmUninstallSingle}
                >
                  <Trash2 size={15} />
                  {tr("Desinstalar", "Uninstall")}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Modal confirmar desinstalación por lotes UWP */}
      {confirmBatchUwp &&
        createPortal(
          <div
            style={{
              position: "fixed",
              inset: 0,
              backgroundColor: "rgba(0, 0, 0, 0.55)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 100,
              padding: 20,
            }}
          >
            <div
              className="card animate-fade-in"
              style={{
                maxWidth: 480,
                width: "100%",
                boxShadow: "var(--shadow-lg)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <AlertTriangle size={22} style={{ color: "var(--accent-amber)" }} />
                <h3 style={{ margin: 0, fontSize: 16.5, fontWeight: 650 }}>
                  {tr(
                    `Desinstalar ${selectedUwpIds.size} apps UWP`,
                    `Uninstall ${selectedUwpIds.size} UWP apps`,
                  )}
                </h3>
              </div>
              <p
                style={{
                  fontSize: 13.5,
                  color: "var(--text-secondary)",
                  margin: "12px 0 18px",
                }}
              >
                {tr(
                  "Se eliminarán las aplicaciones de Microsoft Store seleccionadas mediante",
                  "The selected Microsoft Store apps will be removed using",
                )}{" "}
                <code>Remove-AppxPackage</code>.{" "}
                {tr(
                  "Podrás volver a instalarlas desde la Microsoft Store si las necesitas.",
                  "You can reinstall them from the Microsoft Store if needed.",
                )}
              </p>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
                <button
                  className="btn btn-secondary"
                  onClick={() => setConfirmBatchUwp(false)}
                >
                  {tr("Cancelar", "Cancel")}
                </button>
                <button
                  className="btn btn-danger"
                  onClick={handleConfirmBatchUwp}
                >
                  <Trash2 size={15} />
                  {tr("Desinstalar seleccionadas", "Uninstall selected")}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Modal confirmar borrado de restos */}
      {confirmDeleteLeftovers &&
        createPortal(
          <div
            style={{
              position: "fixed",
              inset: 0,
              backgroundColor: "rgba(0, 0, 0, 0.55)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 100,
              padding: 20,
            }}
          >
            <div
              className="card animate-fade-in"
              style={{
                maxWidth: 480,
                width: "100%",
                boxShadow: "var(--shadow-lg)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <AlertTriangle size={22} style={{ color: "var(--accent-red)" }} />
                <h3 style={{ margin: 0, fontSize: 16.5, fontWeight: 650 }}>
                  {tr("Eliminar carpetas residuales", "Delete leftover folders")}
                </h3>
              </div>
              <p
                style={{
                  fontSize: 13.5,
                  color: "var(--text-secondary)",
                  margin: "12px 0 18px",
                }}
              >
                {tr("Se eliminarán permanentemente", "Permanently delete")}{" "}
                <strong>{selectedLeftovers.size}</strong>{" "}
                {tr("carpetas", "folders")} (
                <strong>{formatBytes(selectedLeftoverBytes)}</strong>).{" "}
                {tr(
                  "Verifica que ninguna pertenezca a otra aplicación que aún uses.",
                  "Make sure none belong to another app you still use.",
                )}
              </p>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
                <button
                  className="btn btn-secondary"
                  onClick={() => setConfirmDeleteLeftovers(false)}
                >
                  {tr("Cancelar", "Cancel")}
                </button>
                <button
                  className="btn btn-danger"
                  onClick={handleConfirmDeleteLeftovers}
                >
                  <Trash2 size={15} />
                  {tr("Eliminar ahora", "Delete now")}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
