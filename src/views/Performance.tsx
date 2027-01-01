import React, { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { HardDrive, Zap } from "lucide-react";
import LiveChart from "../components/LiveChart";
import { FreeRamResult, LiveMetrics } from "../types/ipc";

const RING_SIZE = 60;

function pushRing(prev: number[], nextVal: number): number[] {
  const next = [...prev, nextVal];
  return next.length > RING_SIZE ? next.slice(next.length - RING_SIZE) : next;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
}

function formatSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return "0 KB/s";
  const mb = bps / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(2)} MB/s`;
  return `${(bps / 1024).toFixed(0)} KB/s`;
}

export default function Performance() {
  const [metrics, setMetrics] = useState<LiveMetrics | null>(null);
  const [cpuHistory, setCpuHistory] = useState<number[]>(() => new Array(RING_SIZE).fill(0));
  const [ramHistory, setRamHistory] = useState<number[]>(() => new Array(RING_SIZE).fill(0));
  const [rxHistory, setRxHistory] = useState<number[]>(() => new Array(RING_SIZE).fill(0));
  const [txHistory, setTxHistory] = useState<number[]>(() => new Array(RING_SIZE).fill(0));
  const [freeing, setFreeing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);

  const poll = useCallback(async () => {
    if (document.hidden || inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const m = await invoke<LiveMetrics>("get_live_metrics");
      if (!mountedRef.current) return;
      setMetrics(m);
      setCpuHistory((prev) => pushRing(prev, m.cpu_global));
      setRamHistory((prev) => pushRing(prev, m.ram_percent));
      setRxHistory((prev) => pushRing(prev, m.net_rx_bytes_per_sec / 1024)); // KB/s
      setTxHistory((prev) => pushRing(prev, m.net_tx_bytes_per_sec / 1024)); // KB/s
    } catch {
      // Silencioso en modo navegador sin backend
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void poll();
    const timer = window.setInterval(poll, 1000);
    const onVisibility = () => {
      if (!document.hidden) void poll();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      mountedRef.current = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [poll]);

  const handleFreeRam = async () => {
    setFreeing(true);
    setFeedback(null);
    try {
      const res = await invoke<FreeRamResult>("free_ram");
      const mb = (res.freed_bytes / (1024 * 1024)).toFixed(0);
      setFeedback(`Liberados ${mb} MB en ${res.processes_trimmed} procesos.`);
      await poll();
    } catch (err) {
      setFeedback(`Error: ${String(err)}`);
    } finally {
      setFreeing(false);
    }
  };

  const cores = metrics?.cpu_per_core ?? [];
  const diskUsedBytes = metrics
    ? Math.max(0, metrics.disk_total_bytes - metrics.disk_free_bytes)
    : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, padding: 24 }}>
      {/* Cabecera */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, color: "var(--text-primary)" }}>
            Rendimiento
          </h1>
          <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--text-secondary)" }}>
            Histórico en vivo de los últimos 60 segundos (1 Hz). Se pausa automáticamente al ocultar la ventana.
          </p>
        </div>

        <button
          onClick={handleFreeRam}
          disabled={freeing}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            padding: "9px 16px",
            borderRadius: 10,
            border: "none",
            background: "var(--accent, #3b82f6)",
            color: "#ffffff",
            fontSize: 13,
            fontWeight: 600,
            cursor: freeing ? "wait" : "pointer",
          }}
        >
          <Zap size={15} />
          {freeing ? "Liberando…" : "Liberar memoria"}
        </button>
      </div>

      {feedback && (
        <div
          style={{
            padding: "10px 14px",
            borderRadius: 10,
            background: "var(--bg-card)",
            border: "1px solid var(--border)",
            fontSize: 13,
            color: "var(--text-primary)",
          }}
        >
          {feedback}
        </div>
      )}

      {/* Gráficas en vivo */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          gap: 16,
        }}
      >
        <LiveChart
          title="CPU Global"
          valueLabel={`${(metrics?.cpu_global ?? 0).toFixed(1)}% · ${metrics?.cpu_freq_mhz ? `${(metrics.cpu_freq_mhz / 1000).toFixed(2)} GHz` : "—"}`}
          data={cpuHistory}
          maxValue={100}
          color="var(--accent, #3b82f6)"
        />
        <LiveChart
          title="Memoria RAM"
          valueLabel={
            metrics
              ? `${(metrics.ram_percent).toFixed(1)}% (${formatBytes(metrics.ram_used_bytes)} / ${formatBytes(metrics.ram_total_bytes)})`
              : "—"
          }
          data={ramHistory}
          maxValue={100}
          color="#8b5cf6"
        />
      </div>

      <LiveChart
        title="Tráfico de Red"
        valueLabel={`↓ ${formatSpeed(metrics?.net_rx_bytes_per_sec ?? 0)}   ↑ ${formatSpeed(metrics?.net_tx_bytes_per_sec ?? 0)}`}
        data={rxHistory}
        secondaryData={txHistory}
        color="#10b981"
        secondaryColor="#f59e0b"
        primaryLegend="Descarga (RX)"
        secondaryLegend="Subida (TX)"
        height={160}
      />

      {/* Uso por núcleo lógico */}
      <div
        style={{
          background: "var(--bg-card)",
          border: "1px solid var(--border)",
          borderRadius: 16,
          padding: 18,
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: "var(--text-primary)" }}>
            Uso por núcleo lógico
          </h2>
          <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
            {cores.length} núcleos detectados
          </span>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(130px, 1fr))",
            gap: 10,
          }}
        >
          {cores.map((usage, idx) => (
            <div
              key={idx}
              style={{
                padding: "10px 12px",
                borderRadius: 10,
                background: "var(--bg-hover, rgba(148,163,184,0.08))",
                display: "flex",
                flexDirection: "column",
                gap: 6,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                <span style={{ color: "var(--text-secondary)" }}>Núcleo {idx}</span>
                <span style={{ color: "var(--text-primary)", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
                  {usage.toFixed(0)}%
                </span>
              </div>
              <div
                style={{
                  height: 6,
                  borderRadius: 99,
                  background: "var(--border)",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    height: "100%",
                    width: "100%",
                    transform: `scaleX(${Math.max(0, Math.min(100, usage)) / 100})`,
                    transformOrigin: "left",
                    background: usage > 80 ? "#ef4444" : "var(--accent, #3b82f6)",
                    transition: "transform 300ms ease",
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Barra de almacenamiento */}
      <div
        style={{
          background: "var(--bg-card)",
          border: "1px solid var(--border)",
          borderRadius: 16,
          padding: 18,
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <HardDrive size={16} style={{ color: "#10b981" }} />
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: "var(--text-primary)" }}>
              Almacenamiento total
            </h2>
          </div>
          <span style={{ fontSize: 13, color: "var(--text-secondary)", fontVariantNumeric: "tabular-nums" }}>
            {metrics
              ? `${formatBytes(diskUsedBytes)} usados de ${formatBytes(metrics.disk_total_bytes)} (${metrics.disk_used_percent.toFixed(1)}%)`
              : "—"}
          </span>
        </div>

        <div
          style={{
            height: 12,
            borderRadius: 99,
            background: "var(--border)",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              height: "100%",
              width: "100%",
              transform: `scaleX(${Math.max(0, Math.min(100, metrics?.disk_used_percent ?? 0)) / 100})`,
              transformOrigin: "left",
              background: (metrics?.disk_used_percent ?? 0) > 90 ? "#ef4444" : "#10b981",
              transition: "transform 300ms ease",
            }}
          />
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--text-secondary)" }}>
          <span>Espacio ocupado</span>
          <span>{metrics ? `${formatBytes(metrics.disk_free_bytes)} disponibles` : "—"}</span>
        </div>
      </div>
    </div>
  );
}
