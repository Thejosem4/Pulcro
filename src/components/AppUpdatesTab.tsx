import React, { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Gamepad2,
  Loader2,
  Package,
  RefreshCw,
  Terminal,
  X,
} from "lucide-react";
import {
  DevManagerStatus,
  JobItem,
  StoreScanResult,
  WingetScanResult,
} from "../types/ipc";
import { useJobs } from "../context/JobsContext";

type UpdateChannel = "winget" | "pip" | "npm" | "scoop" | "choco" | "stores";

export default function AppUpdatesTab() {
  const {
    snapshot,
    cancelJob,
    wingetResult,
    setWingetResult,
    devManagers,
    setDevManagers,
    devUpdates,
    setDevUpdates,
    storeResult,
    setStoreResult,
  } = useJobs();

  const [channel, setChannel] = useState<UpdateChannel>("winget");
  const [includeUnknown, setIncludeUnknown] = useState(false);
  const [includePinned, setIncludePinned] = useState(false);
  const [scanningWinget, setScanningWinget] = useState(false);
  const [detectingDev, setDetectingDev] = useState(false);
  const [scanningDevId, setScanningDevId] = useState<string | null>(null);
  const [scanningStores, setScanningStores] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Detectar gestores instalados una sola vez al abrir la pestaña (sin polling)
  useEffect(() => {
    if (devManagers !== null) return;
    setDetectingDev(true);
    invoke<DevManagerStatus[]>("detect_dev_managers")
      .then((list) => setDevManagers(list.filter((m) => m.installed)))
      .catch(() => setDevManagers([]))
      .finally(() => setDetectingDev(false));
  }, [devManagers, setDevManagers]);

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

  const handleRedetectDev = async () => {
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
      const list = await invoke<
        Array<{
          manager: string;
          name: string;
          current_version: string;
          available_version: string;
        }>
      >("scan_dev_updates", { manager: managerId });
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

  const handleUpgradeAllDev = async (manager: string) => {
    const pkgs = devUpdates[manager] ?? [];
    for (const pkg of pkgs) {
      const key = `${manager}:${pkg.name}`;
      const existing = latestJobByTarget.get(key);
      if (
        existing &&
        (existing.status === "queued" ||
          existing.status === "running" ||
          existing.status === "completed")
      ) {
        continue;
      }
      await handleUpgradeDev(manager, pkg.name);
    }
  };

  const handleScanStores = async () => {
    setScanningStores(true);
    setError(null);
    try {
      const res = await invoke<StoreScanResult>("scan_store_updates");
      setStoreResult(res);
    } catch (err) {
      setError(`Error escaneando tiendas: ${String(err)}`);
    } finally {
      setScanningStores(false);
    }
  };

  const handleOpenStore = async (store: string) => {
    try {
      await invoke("open_store_updates", { store });
    } catch (err) {
      setError(String(err));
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

  const activeDevManager = devManagers?.find((m) => m.id === channel);
  const activeDevList = devUpdates[channel];

  return (
    <div className="space-y-4">
      {error && (
        <div
          className="card flex items-center gap-2.5 text-sm"
          style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
        >
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* Selector de flujo de actualización */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setChannel("winget")}
            className={`btn text-xs ${channel === "winget" ? "btn-primary" : "btn-secondary"}`}
          >
            <Package size={14} />
            <span>WinGet (Windows)</span>
          </button>

          {devManagers?.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setChannel(m.id as UpdateChannel)}
              className={`btn text-xs ${channel === m.id ? "btn-primary" : "btn-secondary"}`}
            >
              <Terminal size={14} />
              <span>{m.id === "pip" ? "Python (pip)" : m.id === "npm" ? "Node (npm)" : m.label}</span>
            </button>
          ))}

          <button
            type="button"
            onClick={() => setChannel("stores")}
            className={`btn text-xs ${channel === "stores" ? "btn-primary" : "btn-secondary"}`}
          >
            <Gamepad2 size={14} />
            <span>Tiendas (Steam / Epic)</span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleRedetectDev}
          disabled={detectingDev}
          className="btn btn-ghost text-xs"
          title="Volver a comprobar qué gestores están instalados en el PATH"
        >
          <RefreshCw size={13} className={detectingDev ? "animate-spin" : ""} />
          <span>{detectingDev ? "Detectando..." : "Redetectar entorno"}</span>
        </button>
      </div>

      {/* Apartado 1: WinGet */}
      {channel === "winget" && (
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
      )}

      {/* Apartado 2: Gestor de desarrollo seleccionado (pip / npm / scoop / choco) */}
      {channel !== "winget" && channel !== "stores" && activeDevManager && (
        <div className="card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">
                Paquetes de {activeDevManager.label}
              </h2>
              <p className="text-xs opacity-70">
                Versión detectada: {activeDevManager.version ?? "Disponible"} ·
                Escaneo y actualización 100 % bajo demanda.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleScanDev(activeDevManager.id)}
                disabled={scanningDevId === activeDevManager.id}
                className="btn btn-primary text-sm"
              >
                {scanningDevId === activeDevManager.id ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <RefreshCw size={15} />
                )}
                <span>
                  {scanningDevId === activeDevManager.id
                    ? "Buscando..."
                    : "Buscar actualizaciones"}
                </span>
              </button>
              {activeDevList && activeDevList.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleUpgradeAllDev(activeDevManager.id)}
                  className="btn btn-secondary text-sm"
                >
                  <Download size={15} />
                  <span>Actualizar todas ({activeDevList.length})</span>
                </button>
              )}
            </div>
          </div>

          {!activeDevList ? (
            <div className="py-6 text-center text-sm opacity-65">
              Pulsa <strong>Buscar actualizaciones</strong> para listar paquetes desactualizados en{" "}
              <strong>{activeDevManager.id}</strong>.
            </div>
          ) : activeDevList.length === 0 ? (
            <div className="p-4 rounded-xl border flex items-center gap-2.5 text-sm">
              <CheckCircle2 size={17} style={{ color: "var(--success)" }} />
              <span>Todos los paquetes de {activeDevManager.id} están al día.</span>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="table w-full text-sm">
                <thead>
                  <tr>
                    <th>Paquete</th>
                    <th>Versión actual</th>
                    <th>Disponible</th>
                    <th className="text-right">Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {activeDevList.map((pkg) => {
                    const key = `${activeDevManager.id}:${pkg.name}`;
                    const job = latestJobByTarget.get(key);
                    return (
                      <tr key={key}>
                        <td className="font-medium">{pkg.name}</td>
                        <td>{pkg.current_version}</td>
                        <td
                          className="font-semibold"
                          style={{ color: "var(--accent)" }}
                        >
                          {pkg.available_version}
                        </td>
                        <td className="text-right">
                          {renderJobControl(
                            job,
                            () => handleUpgradeDev(activeDevManager.id, pkg.name),
                            true,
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
      )}

      {/* Apartado 3: Tiendas (Steam / Epic Games) */}
      {channel === "stores" && (
        <div className="card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">
                Juegos y Tiendas (Steam / Epic Games)
              </h2>
              <p className="text-xs opacity-70">
                Lee manifiestos locales de Steam (`appmanifest_*.acf`) sin procesos residentes y permite abrir el gestor de descargas.
              </p>
            </div>
            <button
              type="button"
              onClick={handleScanStores}
              disabled={scanningStores}
              className="btn btn-primary text-sm"
            >
              {scanningStores ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <RefreshCw size={15} />
              )}
              <span>
                {scanningStores ? "Buscando..." : "Buscar actualizaciones"}
              </span>
            </button>
          </div>

          {!storeResult ? (
            <div className="py-6 text-center text-sm opacity-65">
              Pulsa <strong>Buscar actualizaciones</strong> para comprobar Steam y Epic Games en tu equipo.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {storeResult.steam_installed && (
                  <button
                    type="button"
                    onClick={() => handleOpenStore("steam")}
                    className="btn btn-secondary text-xs"
                  >
                    <ExternalLink size={13} />
                    <span>Abrir descargas de Steam</span>
                  </button>
                )}
                {storeResult.epic_installed && (
                  <button
                    type="button"
                    onClick={() => handleOpenStore("epic")}
                    className="btn btn-secondary text-xs"
                  >
                    <ExternalLink size={13} />
                    <span>Abrir Epic Games Launcher</span>
                  </button>
                )}
                {!storeResult.steam_installed && !storeResult.epic_installed && (
                  <p className="text-sm opacity-70">
                    No se detectaron Steam ni Epic Games Launcher instalados.
                  </p>
                )}
              </div>

              {storeResult.steam_installed &&
                (storeResult.items.length === 0 ? (
                  <div className="p-4 rounded-xl border flex items-center gap-2.5 text-sm">
                    <CheckCircle2 size={17} style={{ color: "var(--success)" }} />
                    <span>
                      No hay actualizaciones pendientes marcadas en los manifiestos locales de Steam.
                    </span>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="table w-full text-sm">
                      <thead>
                        <tr>
                          <th>Juego / App</th>
                          <th>Tienda</th>
                          <th>Estado</th>
                          <th className="text-right">Acción</th>
                        </tr>
                      </thead>
                      <tbody>
                        {storeResult.items.map((item) => (
                          <tr key={`${item.store}-${item.app_id}`}>
                            <td className="font-medium">{item.name}</td>
                            <td className="text-xs opacity-75">{item.store}</td>
                            <td className="text-xs" style={{ color: "var(--warning)" }}>
                              {item.status_text}
                            </td>
                            <td className="text-right">
                              <button
                                type="button"
                                onClick={() => handleOpenStore(item.store)}
                                className="btn btn-secondary text-xs px-2.5 py-1"
                              >
                                <ExternalLink size={13} />
                                <span>Actualizar en {item.store}</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
