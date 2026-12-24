import React, { useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  PackageCheck,
  RefreshCw,
  Terminal,
  X,
} from "lucide-react";
import {
  DevManagerStatus,
  DevPackageUpdate,
  JobItem,
  WingetScanResult,
} from "../types/ipc";
import { useJobs } from "../context/JobsContext";

export default function AppUpdatesTab() {
  const { snapshot, cancelJob } = useJobs();
  const [includeUnknown, setIncludeUnknown] = useState(false);
  const [includePinned, setIncludePinned] = useState(false);
  const [scanningWinget, setScanningWinget] = useState(false);
  const [wingetResult, setWingetResult] = useState<WingetScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Extra opcional: gestores de desarrollo (100 % bajo demanda)
  const [detectingDev, setDetectingDev] = useState(false);
  const [devManagers, setDevManagers] = useState<DevManagerStatus[] | null>(null);
  const [scanningDevId, setScanningDevId] = useState<string | null>(null);
  const [devUpdates, setDevUpdates] = useState<Record<string, DevPackageUpdate[]>>({});

  // Mapa rápido del último trabajo por target ("wingetId" o "mgr:pkg")
  const latestJobByTarget = useMemo(() => {
    const map = new Map<string, JobItem>();
    for (const j of snapshot.jobs) {
      if (j.kind === "winget_upgrade" || j.kind === "dev_upgrade") {
        map.set(j.target, j);
      }
    }
    return map;
  }, [snapshot.jobs]);

  const handleScanWinget = async () => {
    setScanningWinget(true);
    setError(null);
    try {
      const res = await invoke<WingetScanResult>("check_winget_updates", {
        includeUnknown,
        includePinned,
      });
      setWingetResult(res);
    } catch (err) {
      setError(`Error al consultar WinGet: ${String(err)}`);
    } finally {
      setScanningWinget(false);
    }
  };

  const handleUpgradeOne = async (id: string, name: string) => {
    setError(null);
    try {
      await invoke<string>("upgrade_winget_package", { id, name });
    } catch (err) {
      setError(`No se pudo encolar ${name}: ${String(err)}`);
    }
  };

  const handleUpgradeAllWinget = async () => {
    if (!wingetResult?.items.length) return;
    for (const item of wingetResult.items) {
      const existing = latestJobByTarget.get(item.id);
      if (
        existing &&
        (existing.status === "queued" ||
          existing.status === "running" ||
          existing.status === "completed")
      ) {
        continue;
      }
      await handleUpgradeOne(item.id, item.name);
    }
  };

  const handleDetectDev = async () => {
    setDetectingDev(true);
    setError(null);
    try {
      const list = await invoke<DevManagerStatus[]>("detect_dev_managers");
      setDevManagers(list.filter((m) => m.installed));
    } catch (err) {
      setError(`Error detectando gestores: ${String(err)}`);
    } finally {
      setDetectingDev(false);
    }
  };

  const handleScanDev = async (managerId: string) => {
    setScanningDevId(managerId);
    setError(null);
    try {
      const list = await invoke<DevPackageUpdate[]>("scan_dev_updates", {
        manager: managerId,
      });
      setDevUpdates((prev) => ({ ...prev, [managerId]: list }));
    } catch (err) {
      setError(`Error escaneando ${managerId}: ${String(err)}`);
    } finally {
      setScanningDevId(null);
    }
  };

  const handleUpgradeDev = async (manager: string, name: string) => {
    setError(null);
    try {
      await invoke<string>("upgrade_dev_package", { manager, name });
    } catch (err) {
      setError(`No se pudo encolar ${name}: ${String(err)}`);
    }
  };

  const renderJobControl = (
    job: JobItem | undefined,
    onStart: () => void,
    compact = false,
  ) => {
    if (job && (job.status === "queued" || job.status === "running")) {
      return (
        <div className="inline-flex items-center gap-2">
          <span
            className="inline-flex items-center gap-1 text-xs font-medium"
            style={{ color: "var(--accent)" }}
          >
            <Loader2 size={12} className="animate-spin" />
            {job.status === "queued" ? "En cola" : "Instalando..."}
          </span>
          <button
            type="button"
            onClick={() => void cancelJob(job.id)}
            className="btn btn-ghost text-xs px-2 py-1"
            style={{ color: "var(--danger)" }}
            title="Cancelar"
          >
            <X size={12} />
            <span>Cancelar</span>
          </button>
        </div>
      );
    }
    if (job && job.status === "completed") {
      return (
        <span className="text-xs font-medium" style={{ color: "var(--success)" }}>
          OK
        </span>
      );
    }
    return (
      <div className="inline-flex items-center gap-2">
        {job && (job.status === "failed" || job.status === "cancelled") && (
          <span
            className="text-xs"
            style={{
              color:
                job.status === "failed" ? "var(--danger)" : "var(--warning)",
            }}
            title={job.error ?? job.detail}
          >
            {job.status === "failed" ? "Error" : "Cancelado"}
          </span>
        )}
        <button
          type="button"
          onClick={onStart}
          className={`btn btn-secondary text-xs ${compact ? "px-2 py-1" : "px-2.5 py-1"}`}
        >
          <Download size={13} />
          <span>{job ? "Reintentar" : "Actualizar"}</span>
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {error && (
        <div
          className="card flex items-center gap-2.5 text-sm"
          style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
        >
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* WinGet principal */}
      <div className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">
              Actualizaciones de aplicaciones (WinGet)
            </h2>
            <p className="text-xs opacity-70">
              Las instalaciones continúan en segundo plano aunque cambies de pestaña o minimices a la bandeja.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleScanWinget}
              disabled={scanningWinget}
              className="btn btn-primary text-sm"
            >
              {scanningWinget ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <RefreshCw size={15} />
              )}
              <span>
                {scanningWinget ? "Buscando..." : "Buscar actualizaciones"}
              </span>
            </button>
            {wingetResult && wingetResult.items.length > 0 && (
              <button
                type="button"
                onClick={handleUpgradeAllWinget}
                className="btn btn-secondary text-sm"
              >
                <Download size={15} />
                <span>Actualizar todas ({wingetResult.items.length})</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-5 text-xs">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={includeUnknown}
              onChange={(e) => setIncludeUnknown(e.target.checked)}
            />
            <span>Incluir versiones desconocidas (--include-unknown)</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={includePinned}
              onChange={(e) => setIncludePinned(e.target.checked)}
            />
            <span>Incluir paquetes fijados (--include-pinned)</span>
          </label>
        </div>

        {!wingetResult ? (
          <div className="py-6 text-center text-sm opacity-65">
            Pulsa <strong>Buscar actualizaciones</strong> para comprobar paquetes con WinGet.
          </div>
        ) : !wingetResult.winget_available ? (
          <div className="p-4 rounded-xl border text-sm opacity-80">
            {wingetResult.message}
          </div>
        ) : wingetResult.items.length === 0 ? (
          <div className="p-4 rounded-xl border flex items-center gap-2.5 text-sm">
            <CheckCircle2 size={17} style={{ color: "var(--success)" }} />
            <span>
              {wingetResult.message ?? "Todas las aplicaciones están actualizadas."}
            </span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table w-full text-sm">
              <thead>
                <tr>
                  <th>Aplicación</th>
                  <th>ID del paquete</th>
                  <th>Actual</th>
                  <th>Disponible</th>
                  <th>Origen</th>
                  <th className="text-right">Acción</th>
                </tr>
              </thead>
              <tbody>
                {wingetResult.items.map((item) => {
                  const job = latestJobByTarget.get(item.id);
                  return (
                    <tr key={item.id}>
                      <td className="font-medium">{item.name}</td>
                      <td className="font-mono text-xs opacity-75">{item.id}</td>
                      <td>{item.current_version}</td>
                      <td
                        className="font-semibold"
                        style={{ color: "var(--accent)" }}
                      >
                        {item.available_version}
                      </td>
                      <td className="text-xs opacity-75">{item.source}</td>
                      <td className="text-right">
                        {renderJobControl(job, () =>
                          handleUpgradeOne(item.id, item.name),
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Extra opcional para desarrollo */}
      <div className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold flex items-center gap-2">
              <Terminal size={16} />
              <span>Gestores de desarrollo (opcional)</span>
            </h2>
            <p className="text-xs opacity-70">
              Detecta y consulta pip, npm global, Scoop o Chocolatey solo cuando tú lo solicites.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDetectDev}
            disabled={detectingDev}
            className="btn btn-secondary text-sm"
          >
            {detectingDev ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <PackageCheck size={15} />
            )}
            <span>
              {devManagers === null ? "Detectar gestores" : "Redetectar gestores"}
            </span>
          </button>
        </div>

        {devManagers !== null && devManagers.length === 0 && (
          <p className="text-sm opacity-70">
            No se detectaron gestores de desarrollo (pip, npm, scoop, choco) en el PATH.
          </p>
        )}

        {devManagers && devManagers.length > 0 && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {devManagers.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleScanDev(m.id)}
                  disabled={scanningDevId === m.id}
                  className="btn btn-secondary text-xs"
                >
                  {scanningDevId === m.id ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <RefreshCw size={13} />
                  )}
                  <span>
                    Escanear {m.label}
                    {m.version ? ` (${m.version.split(" ")[0]})` : ""}
                  </span>
                </button>
              ))}
            </div>

            {Object.entries(devUpdates).map(([mgr, pkgs]) => (
              <div
                key={mgr}
                className="pt-2 border-t space-y-2"
                style={{ borderColor: "var(--border)" }}
              >
                <div className="text-xs font-semibold uppercase opacity-75">
                  {mgr} — {pkgs.length} desactualizados
                </div>
                {pkgs.length === 0 ? (
                  <p className="text-xs opacity-70">Todo al día en {mgr}.</p>
                ) : (
                  <div className="space-y-1.5">
                    {pkgs.map((pkg) => {
                      const key = `${mgr}:${pkg.name}`;
                      const job = latestJobByTarget.get(key);
                      return (
                        <div
                          key={key}
                          className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl border text-xs"
                          style={{ borderColor: "var(--border)" }}
                        >
                          <div>
                            <span className="font-semibold">{pkg.name}</span>{" "}
                            <span className="opacity-70">
                              {pkg.current_version} → {pkg.available_version}
                            </span>
                          </div>
                          {renderJobControl(
                            job,
                            () => handleUpgradeDev(mgr, pkg.name),
                            true,
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
