import React, { useEffect, useMemo, useState } from "react";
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
} from "lucide-react";
import { InstalledApp, LeftoverItem } from "../types/ipc";
import AppUpdatesTab from "../components/AppUpdatesTab";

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
  const [apps, setApps] = useState<InstalledApp[]>([]);
  const [tab, setTab] = useState<AppTab>("win32");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [uninstallingId, setUninstallingId] = useState<string | null>(null);
  const [selectedUwpIds, setSelectedUwpIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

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
    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.publisher.toLowerCase().includes(q) ||
        a.id.toLowerCase().includes(q),
    );
  }, [tab, win32Apps, uwpApps, query]);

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

  const runLeftoverScan = async (names: string[]) => {
    if (names.length === 0) return;
    setScanningLeftovers(true);
    try {
      const found = await invoke<LeftoverItem[]>("scan_leftovers", {
        appNames: names,
      });
      setLeftovers(found);
      setSelectedLeftovers(new Set(found.map((f) => f.path)));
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

    setUninstallingId(target.id);
    setError(null);
    setStatusMsg(null);
    try {
      await invoke("uninstall_app", {
        appType: target.app_type,
        id: target.id,
        uninstallString: target.uninstall_string,
      });
      if (target.app_type === "uwp") {
        setApps((prev) => prev.filter((a) => a.id !== target.id));
        setSelectedUwpIds((prev) => {
          const next = new Set(prev);
          next.delete(target.id);
          return next;
        });
        setStatusMsg(`Se desinstaló "${target.name}" correctamente.`);
      } else {
        setStatusMsg(
          `Se abrió el desinstalador de "${target.name}". Cuando termine, pulsa Actualizar o busca restos.`,
        );
      }
      const updatedRecent = Array.from(
        new Set([target.name, ...recentUninstalled]),
      ).slice(0, 8);
      setRecentUninstalled(updatedRecent);
      await runLeftoverScan([target.name]);
    } catch (err) {
      setError(String(err));
    } finally {
      setUninstallingId(null);
    }
  };

  const handleConfirmBatchUwp = async () => {
    setConfirmBatchUwp(false);
    const toRemove = uwpApps.filter((a) => selectedUwpIds.has(a.id));
    if (toRemove.length === 0) return;

    setError(null);
    setStatusMsg(null);
    setUninstallingId("__batch__");
    let removed = 0;
    const failed: string[] = [];
    const removedNames: string[] = [];

    for (const app of toRemove) {
      try {
        await invoke("uninstall_app", {
          appType: "uwp",
          id: app.id,
          uninstallString: app.uninstall_string,
        });
        removed++;
        removedNames.push(app.name);
        setApps((prev) => prev.filter((a) => a.id !== app.id));
      } catch {
        failed.push(app.name);
      }
    }

    setSelectedUwpIds(new Set());
    setUninstallingId(null);
    if (removed > 0) {
      setStatusMsg(
        `Se desinstalaron ${removed} apps UWP.${failed.length > 0 ? ` Fallaron: ${failed.length}.` : ""}`,
      );
      setRecentUninstalled((prev) =>
        Array.from(new Set([...removedNames, ...prev])).slice(0, 10),
      );
      await runLeftoverScan(removedNames);
    } else if (failed.length > 0) {
      setError(`No se pudieron desinstalar: ${failed.join(", ")}`);
    }
  };

  const handleConfirmDeleteLeftovers = async () => {
    setConfirmDeleteLeftovers(false);
    const paths = Array.from(selectedLeftovers);
    if (paths.length === 0) return;

    setDeletingLeftovers(true);
    setError(null);
    try {
      const freed = await invoke<number>("delete_leftovers", { paths });
      setLeftovers((prev) => prev.filter((item) => !selectedLeftovers.has(item.path)));
      setSelectedLeftovers(new Set());
      setStatusMsg(
        `Restos eliminados: se liberaron ${formatBytes(freed)} de forma segura.`,
      );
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
          <h1 className="view-title">Aplicaciones</h1>
          <p className="view-subtitle">
            Desinstala programas clásicos (Win32), apps de Windows (UWP) y
            limpia restos en AppData y ProgramData.
          </p>
        </div>

        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <button
            className="btn btn-secondary"
            onClick={loadApps}
            disabled={loading || uninstallingId !== null}
          >
            <RefreshCw
              size={15}
              className={loading ? "animate-spin-gpu" : undefined}
            />
            Actualizar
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
            Cerrar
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
            Cerrar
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
            Programas clásicos ({win32Apps.length})
          </button>
          <button
            className={`segmented-item ${tab === "uwp" ? "active" : ""}`}
            onClick={() => setTab("uwp")}
          >
            <Package size={15} />
            Apps Windows UWP ({uwpApps.length})
          </button>
          <button
            className={`segmented-item ${tab === "updates" ? "active" : ""}`}
            onClick={() => setTab("updates")}
          >
            <Sparkles size={15} />
            Actualizaciones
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
              placeholder="Buscar aplicación o editor..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          {suggestedUwp.length > 0 && (
            <button
              className="btn btn-secondary btn-sm"
              onClick={handleMarkSuggested}
              disabled={uninstallingId !== null}
            >
              <Sparkles size={14} style={{ color: "var(--accent-amber)" }} />
              Marcar sugeridas ({suggestedUwp.length})
            </button>
          )}

          {tab === "uwp" && selectedUwpIds.size > 0 && (
            <button
              className="btn btn-danger btn-sm"
              onClick={() => setConfirmBatchUwp(true)}
              disabled={uninstallingId !== null}
            >
              {uninstallingId === "__batch__" ? (
                <Loader2 size={14} className="animate-spin-gpu" />
              ) : (
                <Trash2 size={14} />
              )}
              Desinstalar ({selectedUwpIds.size})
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
              <th>Aplicación</th>
              <th>Editor</th>
              <th>Versión</th>
              {tab === "win32" && <th>Tamaño</th>}
              <th style={{ textAlign: "right" }}>Acción</th>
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
                  Cargando aplicaciones instaladas...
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
                  No se encontraron aplicaciones con ese filtro.
                </td>
              </tr>
            ) : (
              visibleApps.map((app) => {
                const isRemoving = uninstallingId === app.id;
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
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <span style={{ fontWeight: 550 }}>{app.name}</span>
                        {app.is_bloatware_suggested && (
                          <span className="badge badge-amber">Sugerida</span>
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
                          title="Buscar restos en AppData y ProgramData"
                          onClick={() => runLeftoverScan([app.name])}
                          disabled={scanningLeftovers}
                        >
                          <FolderSearch size={14} />
                        </button>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => setConfirmApp(app)}
                          disabled={uninstallingId !== null}
                        >
                          {isRemoving ? (
                            <Loader2 size={14} className="animate-spin-gpu" />
                          ) : (
                            <Trash2 size={14} />
                          )}
                          Desinstalar
                        </button>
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
      <div className="card">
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
                Escáner de restos (AppData / LocalAppData / ProgramData)
              </h3>
              <p className="card-description">
                Detecta carpetas residuales tras desinstalar una aplicación para
                revisarlas antes de borrarlas.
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
                Escanear recientes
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
                Eliminar restos ({formatBytes(selectedLeftoverBytes)})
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
            Buscando carpetas residuales...
          </div>
        )}

        {!scanningLeftovers && leftovers.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 40 }}></th>
                  <th>Ruta detectada</th>
                  <th>Coincidencia</th>
                  <th style={{ textAlign: "right" }}>Tamaño</th>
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
                  Confirmar desinstalación
                </h3>
              </div>
              <p
                style={{
                  fontSize: 13.5,
                  color: "var(--text-secondary)",
                  margin: "12px 0 18px",
                }}
              >
                ¿Deseas desinstalar <strong>{confirmApp.name}</strong>?
                {confirmApp.app_type === "win32"
                  ? " Se iniciará su desinstalador oficial."
                  : " Se eliminará el paquete UWP para el usuario actual."}
              </p>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
                <button
                  className="btn btn-secondary"
                  onClick={() => setConfirmApp(null)}
                >
                  Cancelar
                </button>
                <button
                  className="btn btn-danger"
                  onClick={handleConfirmUninstallSingle}
                >
                  <Trash2 size={15} />
                  Desinstalar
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
                  Desinstalar {selectedUwpIds.size} apps UWP
                </h3>
              </div>
              <p
                style={{
                  fontSize: 13.5,
                  color: "var(--text-secondary)",
                  margin: "12px 0 18px",
                }}
              >
                Se eliminarán las aplicaciones de Microsoft Store seleccionadas
                mediante <code>Remove-AppxPackage</code>. Podrás volver a
                instalarlas desde la Microsoft Store si las necesitas.
              </p>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
                <button
                  className="btn btn-secondary"
                  onClick={() => setConfirmBatchUwp(false)}
                >
                  Cancelar
                </button>
                <button
                  className="btn btn-danger"
                  onClick={handleConfirmBatchUwp}
                >
                  <Trash2 size={15} />
                  Desinstalar seleccionadas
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
                  Eliminar carpetas residuales
                </h3>
              </div>
              <p
                style={{
                  fontSize: 13.5,
                  color: "var(--text-secondary)",
                  margin: "12px 0 18px",
                }}
              >
                Se eliminarán permanentemente{" "}
                <strong>{selectedLeftovers.size}</strong> carpetas (
                <strong>{formatBytes(selectedLeftoverBytes)}</strong>). Verifica
                que ninguna pertenezca a otra aplicación que aún uses.
              </p>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
                <button
                  className="btn btn-secondary"
                  onClick={() => setConfirmDeleteLeftovers(false)}
                >
                  Cancelar
                </button>
                <button
                  className="btn btn-danger"
                  onClick={handleConfirmDeleteLeftovers}
                >
                  <Trash2 size={15} />
                  Eliminar ahora
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
