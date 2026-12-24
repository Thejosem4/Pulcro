import React, { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  PackageCheck,
  RefreshCw,
  Terminal,
} from "lucide-react";
import {
  DevManagerStatus,
  DevPackageUpdate,
  UpgradeActionResult,
  WingetScanResult,
} from "../types/ipc";

export default function AppUpdatesTab() {
  const [includeUnknown, setIncludeUnknown] = useState(false);
  const [includePinned, setIncludePinned] = useState(false);
  const [scanningWinget, setScanningWinget] = useState(false);
  const [wingetResult, setWingetResult] = useState<WingetScanResult | null>(null);
  const [upgradingIds, setUpgradingIds] = useState<Set<string>>(new Set());
  const [results, setResults] = useState<Record<string, UpgradeActionResult>>({});
  const [error, setError] = useState<string | null>(null);

  // Extra opcional: gestores de desarrollo (100 % bajo demanda)
  const [detectingDev, setDetectingDev] = useState(false);
  const [devManagers, setDevManagers] = useState<DevManagerStatus[] | null>(null);
  const [scanningDevId, setScanningDevId] = useState<string | null>(null);
  const [devUpdates, setDevUpdates] = useState<Record<string, DevPackageUpdate[]>>({});
  const [devResults, setDevResults] = useState<Record<string, UpgradeActionResult>>({});

  const handleScanWinget = async () => {
    setScanningWinget(true);
    setError(null);
    setResults({});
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

  const handleUpgradeOne = async (id: string) => {
    setUpgradingIds((prev) => new Set(prev).add(id));
    try {
      const res = await invoke<UpgradeActionResult>("upgrade_winget_package", { id });
      setResults((prev) => ({ ...prev, [id]: res }));
    } catch (err) {
      setResults((prev) => ({
        ...prev,
        [id]: { id, success: false, message: String(err) },
      }));
    } finally {
      setUpgradingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleUpgradeAllWinget = async () => {
    if (!wingetResult?.items.length) return;
    for (const item of wingetResult.items) {
      if (results[item.id]?.success) continue;
      await handleUpgradeOne(item.id);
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
    const key = `${manager}:${name}`;
    setUpgradingIds((prev) => new Set(prev).add(key));
    try {
      const res = await invoke<UpgradeActionResult>("upgrade_dev_package", {
        manager,
        name,
      });
      setDevResults((prev) => ({ ...prev, [key]: res }));
    } catch (err) {
      setDevResults((prev) => ({
        ...prev,
        [key]: { id: name, success: false, message: String(err) },
      }));
    } finally {
      setUpgradingIds((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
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
              Consulta bajo demanda sin procesos residentes en segundo plano.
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
                disabled={upgradingIds.size > 0}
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
                  const busy = upgradingIds.has(item.id);
                  const res = results[item.id];
                  return (
                    <tr key={item.id}>
                      <td className="font-medium">{item.name}</td>
                      <td className="font-mono text-xs opacity-75">{item.id}</td>
                      <td>{item.current_version}</td>
                      <td className="font-semibold" style={{ color: "var(--accent)" }}>
                        {item.available_version}
                      </td>
                      <td className="text-xs opacity-75">{item.source}</td>
                      <td className="text-right">
                        {res ? (
                          <span
                            className="text-xs font-medium"
                            style={{
                              color: res.success ? "var(--success)" : "var(--danger)",
                            }}
                          >
                            {res.success ? "OK" : res.message}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleUpgradeOne(item.id)}
                            disabled={busy}
                            className="btn btn-secondary text-xs px-2.5 py-1"
                          >
                            {busy ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <Download size={13} />
                            )}
                            <span>{busy ? "Actualizando..." : "Actualizar"}</span>
                          </button>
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
              <div key={mgr} className="pt-2 border-t space-y-2" style={{ borderColor: "var(--border)" }}>
                <div className="text-xs font-semibold uppercase opacity-75">
                  {mgr} — {pkgs.length} desactualizados
                </div>
                {pkgs.length === 0 ? (
                  <p className="text-xs opacity-70">Todo al día en {mgr}.</p>
                ) : (
                  <div className="space-y-1.5">
                    {pkgs.map((pkg) => {
                      const key = `${mgr}:${pkg.name}`;
                      const busy = upgradingIds.has(key);
                      const res = devResults[key];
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
                          {res ? (
                            <span
                              style={{
                                color: res.success ? "var(--success)" : "var(--danger)",
                              }}
                            >
                              {res.success ? "OK" : res.message}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleUpgradeDev(mgr, pkg.name)}
                              disabled={busy}
                              className="btn btn-secondary text-xs px-2 py-1"
                            >
                              {busy ? "Actualizando..." : "Actualizar"}
                            </button>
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
