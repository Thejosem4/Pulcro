import React, { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  FolderOpen,
  HardDrive,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { DriverItem, DriverUpdateItem, JobItem } from "../types/ipc";
import { useJobs } from "../context/JobsContext";

export default function Drivers() {
  const { snapshot, cancelJob } = useJobs();
  const [drivers, setDrivers] = useState<DriverItem[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedClass, setSelectedClass] = useState("Todas");

  // Backup y restauración
  const [backupDir, setBackupDir] = useState("C:\\PulcroDriverBackup");
  const [restoreDir, setRestoreDir] = useState("C:\\PulcroDriverBackup");

  // Actualizaciones WUAPI
  const [searchingUpdates, setSearchingUpdates] = useState(false);
  const [updates, setUpdates] = useState<DriverUpdateItem[] | null>(null);
  const [selectedUpdates, setSelectedUpdates] = useState<Set<string>>(new Set());
  const [createRestorePoint, setCreateRestorePoint] = useState(true);

  const [error, setError] = useState<string | null>(null);

  const latestByKind = useMemo(() => {
    const map = new Map<string, JobItem>();
    for (const j of snapshot.jobs) {
      map.set(j.kind, j);
    }
    return map;
  }, [snapshot.jobs]);

  const exportJob = latestByKind.get("driver_export");
  const restoreJob = latestByKind.get("driver_restore");
  const installJob = latestByKind.get("driver_install");

  const isExportActive =
    exportJob?.status === "queued" || exportJob?.status === "running";
  const isRestoreActive =
    restoreJob?.status === "queued" || restoreJob?.status === "running";
  const isInstallActive =
    installJob?.status === "queued" || installJob?.status === "running";

  useEffect(() => {
    if (installJob?.status === "completed" && updates && updates.length > 0) {
      invoke<DriverUpdateItem[]>("search_driver_updates")
        .then((list) => {
          setUpdates(list);
          setSelectedUpdates(new Set(list.map((u) => u.update_id)));
        })
        .catch(() => {});
    }
  }, [installJob?.status]);

  const loadDrivers = async () => {
    setLoadingList(true);
    setError(null);
    try {
      const list = await invoke<DriverItem[]>("list_drivers");
      setDrivers(list);
    } catch (err) {
      setError(`Error cargando inventario: ${String(err)}`);
    } finally {
      setLoadingList(false);
    }
  };

  const classes = useMemo(() => {
    const set = new Set<string>();
    for (const d of drivers) {
      if (d.device_class) set.add(d.device_class);
    }
    return ["Todas", ...Array.from(set).sort()];
  }, [drivers]);

  const filteredDrivers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return drivers.filter((d) => {
      if (selectedClass !== "Todas" && d.device_class !== selectedClass) {
        return false;
      }
      if (!q) return true;
      return (
        d.device_name.toLowerCase().includes(q) ||
        d.manufacturer.toLowerCase().includes(q) ||
        d.inf_name.toLowerCase().includes(q)
      );
    });
  }, [drivers, query, selectedClass]);

  const handleExport = async () => {
    setError(null);
    try {
      await invoke<string>("export_drivers", { destDir: backupDir });
    } catch (err) {
      setError(`Error en respaldo: ${String(err)}`);
    }
  };

  const handleRestore = async () => {
    setError(null);
    try {
      await invoke<string>("restore_drivers", { sourceDir: restoreDir });
    } catch (err) {
      setError(`Error al restaurar: ${String(err)}`);
    }
  };

  const handleSearchUpdates = async () => {
    setSearchingUpdates(true);
    setError(null);
    try {
      const list = await invoke<DriverUpdateItem[]>("search_driver_updates");
      setUpdates(list);
      setSelectedUpdates(new Set(list.map((u) => u.update_id)));
    } catch (err) {
      setError(`Error buscando controladores en Windows Update: ${String(err)}`);
    } finally {
      setSearchingUpdates(false);
    }
  };

  const handleInstallUpdates = async () => {
    if (selectedUpdates.size === 0) return;
    setError(null);
    try {
      await invoke<string>("install_driver_updates", {
        updateIds: Array.from(selectedUpdates),
        createRestorePoint,
      });
    } catch (err) {
      setError(`Error instalando controladores: ${String(err)}`);
    }
  };

  return (
    <div className="p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2.5">
            <HardDrive size={22} />
            <span>Controladores y Respaldo</span>
          </h1>
          <p className="text-sm opacity-70">
            Inventario CIM/WMI, copia de seguridad con pnputil y actualizaciones firmadas vía Windows Update (100 % bajo demanda).
          </p>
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

      {/* Backup y Restauración */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="card space-y-3">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <Archive size={16} />
            <span>Copia de seguridad (Exportar drivers de terceros)</span>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={backupDir}
              onChange={(e) => setBackupDir(e.target.value)}
              className="input flex-1 text-sm"
              placeholder="C:\PulcroDriverBackup"
            />
            {isExportActive && exportJob ? (
              <button
                type="button"
                onClick={() => void cancelJob(exportJob.id)}
                className="btn btn-danger text-sm shrink-0"
              >
                <X size={14} />
                <span>Cancelar</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleExport}
                className="btn btn-primary text-sm shrink-0"
              >
                <Archive size={14} />
                <span>Exportar</span>
              </button>
            )}
          </div>
          {exportJob && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
              <span
                style={{
                  color:
                    exportJob.status === "completed"
                      ? "var(--success)"
                      : exportJob.status === "failed"
                        ? "var(--danger)"
                        : "var(--accent)",
                }}
              >
                {exportJob.error ?? exportJob.detail}
              </span>
              {exportJob.status === "completed" && (
                <button
                  type="button"
                  onClick={() =>
                    invoke("open_driver_folder", { path: exportJob.target }).catch(
                      (err) =>
                        setError(`No se pudo abrir la carpeta: ${String(err)}`),
                    )
                  }
                  className="btn btn-ghost text-xs px-2 py-1"
                >
                  <FolderOpen size={13} />
                  <span>Abrir carpeta</span>
                </button>
              )}
            </div>
          )}
        </div>

        <div className="card space-y-3">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <RotateCcw size={16} />
            <span>Restaurar / Rollback desde carpeta</span>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={restoreDir}
              onChange={(e) => setRestoreDir(e.target.value)}
              className="input flex-1 text-sm"
              placeholder="C:\PulcroDriverBackup"
            />
            {isRestoreActive && restoreJob ? (
              <button
                type="button"
                onClick={() => void cancelJob(restoreJob.id)}
                className="btn btn-danger text-sm shrink-0"
              >
                <X size={14} />
                <span>Cancelar</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleRestore}
                className="btn btn-secondary text-sm shrink-0"
              >
                <RotateCcw size={14} />
                <span>Restaurar</span>
              </button>
            )}
          </div>
          {restoreJob && (
            <div
              className="text-xs pt-1"
              style={{
                color: restoreJob.requires_reboot
                  ? "var(--warning)"
                  : restoreJob.status === "failed"
                    ? "var(--danger)"
                    : "var(--success)",
              }}
            >
              {restoreJob.error ?? restoreJob.detail}
            </div>
          )}
        </div>
      </div>

      {/* Actualizaciones seguras vía WUAPI */}
      <div className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <ShieldCheck size={16} />
              <span>Actualizaciones firmadas (Windows Update API)</span>
            </h2>
            <p className="text-xs opacity-70">
              Filtra automáticamente versiones beta/preview. Continúa en segundo plano si cambias de pestaña.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSearchUpdates}
              disabled={searchingUpdates}
              className="btn btn-secondary text-sm"
            >
              {searchingUpdates ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Search size={14} />
              )}
              <span>
                {searchingUpdates ? "Buscando..." : "Buscar actualizaciones"}
              </span>
            </button>
            {isInstallActive && installJob ? (
              <button
                type="button"
                onClick={() => void cancelJob(installJob.id)}
                className="btn btn-danger text-sm"
              >
                <X size={14} />
                <span>Cancelar instalación</span>
              </button>
            ) : (
              updates &&
              updates.length > 0 && (
                <button
                  type="button"
                  onClick={handleInstallUpdates}
                  disabled={selectedUpdates.size === 0}
                  className="btn btn-primary text-sm"
                >
                  <Download size={14} />
                  <span>Instalar ({selectedUpdates.size})</span>
                </button>
              )
            )}
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs cursor-pointer">
          <input
            type="checkbox"
            checked={createRestorePoint}
            onChange={(e) => setCreateRestorePoint(e.target.checked)}
          />
          <span>
            Crear Punto de restauración del sistema antes de instalar (recomendado)
          </span>
        </label>

        {installJob && (
          <div
            className="p-3 rounded-xl border text-xs flex items-center gap-2"
            style={{
              borderColor:
                installJob.status === "failed"
                  ? "var(--danger)"
                  : installJob.requires_reboot
                    ? "var(--warning)"
                    : "var(--accent)",
            }}
          >
            {isInstallActive ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <CheckCircle2 size={15} />
            )}
            <span>{installJob.error ?? installJob.detail}</span>
          </div>
        )}

        {updates && updates.length === 0 && (
          <p className="text-xs opacity-75">
            No hay actualizaciones de controladores pendientes en Windows Update.
          </p>
        )}

        {updates && updates.length > 0 && (
          <div className="space-y-2">
            {updates.map((u) => {
              const checked = selectedUpdates.has(u.update_id);
              return (
                <label
                  key={u.update_id}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl border text-xs cursor-pointer"
                  style={{ borderColor: "var(--border)" }}
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        setSelectedUpdates((prev) => {
                          const next = new Set(prev);
                          if (next.has(u.update_id)) next.delete(u.update_id);
                          else next.add(u.update_id);
                          return next;
                        });
                      }}
                    />
                    <div>
                      <div className="font-semibold">{u.title}</div>
                      <div className="opacity-70">
                        {u.manufacturer} · {u.driver_class} · {u.driver_date}
                      </div>
                    </div>
                  </div>
                  {u.reboot_required && (
                    <span className="badge">Requiere reinicio</span>
                  )}
                </label>
              );
            })}
          </div>
        )}
      </div>

      {/* Inventario */}
      <div className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-semibold">
            Inventario de controladores ({filteredDrivers.length})
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar dispositivo, fabricante o .inf..."
              className="input text-xs w-56"
            />
            <select
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="select text-xs"
            >
              {classes.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={loadDrivers}
              disabled={loadingList}
              className="btn btn-primary text-xs"
            >
              {loadingList ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <RefreshCw size={14} />
              )}
              <span>
                {drivers.length === 0 ? "Cargar inventario" : "Actualizar"}
              </span>
            </button>
          </div>
        </div>

        {loadingList && drivers.length === 0 ? (
          <div className="py-8 text-center text-sm opacity-65 flex items-center justify-center gap-2">
            <Loader2 size={16} className="animate-spin" />
            <span>Consultando controladores instalados...</span>
          </div>
        ) : drivers.length === 0 ? (
          <div className="py-8 text-center text-sm opacity-65">
            Pulsa <strong>Cargar inventario</strong> para consultar los controladores instalados (0 % CPU en reposo).
          </div>
        ) : (
          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="table w-full text-xs">
              <thead>
                <tr>
                  <th>Dispositivo</th>
                  <th>Clase</th>
                  <th>Fabricante</th>
                  <th>Versión</th>
                  <th>Fecha</th>
                  <th>INF</th>
                </tr>
              </thead>
              <tbody>
                {filteredDrivers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center opacity-65">
                      No se encontraron controladores con el filtro actual.
                    </td>
                  </tr>
                ) : (
                  filteredDrivers.map((d, idx) => (
                    <tr key={`${d.inf_name}-${d.device_name}-${idx}`}>
                      <td className="font-medium">{d.device_name}</td>
                      <td>{d.device_class}</td>
                      <td className="opacity-80">{d.manufacturer}</td>
                      <td className="font-mono">{d.driver_version}</td>
                      <td>{d.driver_date}</td>
                      <td className="font-mono opacity-75">{d.inf_name}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
