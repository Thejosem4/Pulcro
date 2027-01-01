import React, { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Activity,
  Cpu,
  HardDrive,
  Monitor,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import CircularGauge from "../components/CircularGauge";
import { useI18n } from "../i18n";
import {
  FreeRamResult,
  LiveMetrics,
  ProcessItem,
  SystemInfoSummary,
  ViewId,
} from "../types/ipc";

interface DashboardProps {
  onNavigate: (view: ViewId) => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
}

function formatUptime(secs: number): string {
  const days = Math.floor(secs / 86400);
  const hrs = Math.floor((secs % 86400) / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  if (days > 0) return `${days}d ${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m`;
}

function getGreeting(tr: (es: string, en: string) => string): string {
  const h = new Date().getHours();
  if (h < 12) return tr("Buenos días", "Good morning");
  if (h < 20) return tr("Buenas tardes", "Good afternoon");
  return tr("Buenas noches", "Good evening");
}

export default function Dashboard({ onNavigate }: DashboardProps) {
  const { tr } = useI18n();
  const [sysInfo, setSysInfo] = useState<SystemInfoSummary | null>(null);
  const [metrics, setMetrics] = useState<LiveMetrics | null>(null);
  const [topProcesses, setTopProcesses] = useState<ProcessItem[]>([]);
  const [freeing, setFreeing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const metricsInFlightRef = useRef(false);
  const procsInFlightRef = useRef(false);
  const mountedRef = useRef(true);

  const fetchMetrics = useCallback(async () => {
    if (document.hidden || metricsInFlightRef.current) return;
    metricsInFlightRef.current = true;
    try {
      const m = await invoke<LiveMetrics>("get_live_metrics");
      if (mountedRef.current) {
        setMetrics(m);
      }
    } catch {
      // Silencioso en modo navegador sin backend
    } finally {
      metricsInFlightRef.current = false;
    }
  }, []);

  const fetchProcesses = useCallback(async () => {
    if (document.hidden || procsInFlightRef.current) return;
    procsInFlightRef.current = true;
    try {
      const list = await invoke<ProcessItem[]>("list_processes");
      if (mountedRef.current) {
        setTopProcesses(list.slice(0, 5));
      }
    } catch {
      // Silencioso en modo navegador sin backend
    } finally {
      procsInFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    mountedRef.current = true;

    invoke<SystemInfoSummary>("get_system_info")
      .then((info) => {
        if (!cancelled) setSysInfo(info);
      })
      .catch(() => {});

    void fetchMetrics();
    void fetchProcesses();

    const metricsTimer = window.setInterval(fetchMetrics, 1000);
    const procTimer = window.setInterval(fetchProcesses, 2000);

    const onVisibility = () => {
      if (!document.hidden) {
        void fetchMetrics();
        void fetchProcesses();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      mountedRef.current = false;
      window.clearInterval(metricsTimer);
      window.clearInterval(procTimer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [fetchMetrics, fetchProcesses]);

  const handleFreeRam = async () => {
    setFreeing(true);
    setFeedback(null);
    try {
      const res = await invoke<FreeRamResult>("free_ram");
      const mb = (res.freed_bytes / (1024 * 1024)).toFixed(0);
      setFeedback(
        tr(
          `Memoria optimizada: ${mb} MB liberados en ${res.processes_trimmed} procesos.`,
          `Memory optimized: ${mb} MB freed across ${res.processes_trimmed} processes.`,
        ),
      );
      await fetchMetrics();
    } catch (err) {
      setFeedback(
        tr(
          `No se pudo liberar memoria: ${String(err)}`,
          `Could not free memory: ${String(err)}`,
        ),
      );
    } finally {
      setFreeing(false);
    }
  };

  const cpuVal = metrics?.cpu_global ?? 0;
  const ramVal = metrics?.ram_percent ?? 0;
  const diskVal = metrics?.disk_used_percent ?? 0;

  const isHealthy = cpuVal < 80 && ramVal < 85 && diskVal < 90;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, padding: 24 }}>
      {/* Encabezado y saludo */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div>
          <h1
            style={{
              margin: 0,
              fontSize: 26,
              fontWeight: 700,
              color: "var(--text-primary)",
            }}
          >
            {getGreeting(tr)}
            {sysInfo?.hostname ? `, ${sysInfo.hostname}` : ""}
          </h1>
          <p
            style={{
              margin: "4px 0 0",
              fontSize: 13,
              color: "var(--text-secondary)",
            }}
          >
            {tr(
              "Estado general y monitorización local en tiempo real, sin telemetría.",
              "Overall status and real-time local monitoring, with no telemetry.",
            )}
          </p>
        </div>

        <div style={{ display: "flex", gap: 10 }}>
          <button
            onClick={handleFreeRam}
            disabled={freeing}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              padding: "9px 14px",
              borderRadius: 10,
              border: "1px solid var(--border)",
              background: "var(--bg-card)",
              color: "var(--text-primary)",
              fontSize: 13,
              fontWeight: 600,
              cursor: freeing ? "wait" : "pointer",
            }}
          >
            <Zap size={15} />
            {freeing ? tr("Liberando…", "Freeing…") : tr("Liberar RAM", "Free RAM")}
          </button>

          <button
            onClick={() => onNavigate("cleaner")}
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
              cursor: "pointer",
            }}
          >
            <Sparkles size={15} />
            {tr("Limpieza inteligente", "Smart clean")}
          </button>
        </div>
      </div>

      {/* Banner de estado */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          padding: "14px 18px",
          borderRadius: 14,
          background: "var(--bg-card)",
          border: `1px solid ${isHealthy ? "rgba(16, 185, 129, 0.35)" : "rgba(245, 158, 11, 0.45)"}`,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              background: isHealthy
                ? "rgba(16, 185, 129, 0.14)"
                : "rgba(245, 158, 11, 0.14)",
              color: isHealthy ? "#10b981" : "#f59e0b",
            }}
          >
            <ShieldCheck size={20} />
          </div>
          <div>
            <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text-primary)" }}>
              {isHealthy
                ? tr("Tu equipo está funcionando con fluidez", "Your PC is running smoothly")
                : tr("Carga elevada detectada en el sistema", "High system load detected")}
            </div>
            <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
              {feedback ??
                tr(
                  `${metrics?.process_count ?? "—"} procesos · ${metrics?.thread_count ?? "—"} hilos · Activo hace ${formatUptime(metrics?.uptime_secs ?? sysInfo?.uptime_secs ?? 0)}`,
                  `${metrics?.process_count ?? "—"} processes · ${metrics?.thread_count ?? "—"} threads · Uptime ${formatUptime(metrics?.uptime_secs ?? sysInfo?.uptime_secs ?? 0)}`,
                )}
            </div>
          </div>
        </div>
        <button
          onClick={() => onNavigate("performance")}
          style={{
            background: "transparent",
            border: "none",
            color: "var(--accent, #3b82f6)",
            fontSize: 12,
            fontWeight: 600,
            cursor: "pointer",
            whiteSpace: "nowrap",
          }}
        >
          {tr("Ver rendimiento →", "View performance →")}
        </button>
      </div>

      {/* 3 anillos SVG en vivo */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
          gap: 16,
        }}
      >
        <CircularGauge
          label="CPU"
          value={cpuVal}
          subtitle={metrics?.cpu_freq_mhz ? `${(metrics.cpu_freq_mhz / 1000).toFixed(2)} GHz` : undefined}
          detail={
            sysInfo
              ? tr(
                  `${sysInfo.cpu_cores_physical} núcleos / ${sysInfo.cpu_cores_logical} hilos`,
                  `${sysInfo.cpu_cores_physical} cores / ${sysInfo.cpu_cores_logical} threads`,
                )
              : tr("Monitorizando", "Monitoring")
          }
          color={cpuVal > 80 ? "#ef4444" : "var(--accent, #3b82f6)"}
        />
        <CircularGauge
          label={tr("Memoria RAM", "RAM Memory")}
          value={ramVal}
          subtitle={metrics ? formatBytes(metrics.ram_used_bytes) : undefined}
          detail={
            metrics
              ? tr(
                  `${formatBytes(metrics.ram_available_bytes)} libres de ${formatBytes(metrics.ram_total_bytes)}`,
                  `${formatBytes(metrics.ram_available_bytes)} free of ${formatBytes(metrics.ram_total_bytes)}`,
                )
              : tr("Monitorizando", "Monitoring")
          }
          color={ramVal > 85 ? "#f59e0b" : "#8b5cf6"}
        />
        <CircularGauge
          label={tr("Almacenamiento", "Storage")}
          value={diskVal}
          subtitle={metrics ? formatBytes(metrics.disk_free_bytes) : undefined}
          detail={
            metrics
              ? tr(
                  `Libres de ${formatBytes(metrics.disk_total_bytes)}`,
                  `Free of ${formatBytes(metrics.disk_total_bytes)}`,
                )
              : tr("Monitorizando", "Monitoring")
          }
          color={diskVal > 90 ? "#ef4444" : "#10b981"}
        />
      </div>

      {/* Tarjeta Tu equipo + Top 5 procesos */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
          gap: 16,
        }}
      >
        {/* Tu equipo */}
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
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Monitor size={17} style={{ color: "var(--accent, #3b82f6)" }} />
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: "var(--text-primary)" }}>
              {tr("Tu equipo", "Your PC")}
            </h2>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 9, fontSize: 13 }}>
            <InfoRow
              label={tr("Sistema operativo", "Operating system")}
              value={sysInfo?.os_version ?? tr("Cargando…", "Loading…")}
            />
            <InfoRow
              label={tr("Procesador", "Processor")}
              value={sysInfo?.cpu_model ?? tr("Cargando…", "Loading…")}
            />
            <InfoRow
              label={tr("Memoria total", "Total memory")}
              value={sysInfo ? formatBytes(sysInfo.total_ram_bytes) : tr("Cargando…", "Loading…")}
            />
            <InfoRow
              label={tr("Gráficos", "Graphics")}
              value={sysInfo?.gpu_model ?? tr("Cargando…", "Loading…")}
            />
            <InfoRow
              label={tr("Placa base", "Motherboard")}
              value={sysInfo?.motherboard ?? tr("Cargando…", "Loading…")}
            />
            <InfoRow
              label={tr("Almacenamiento", "Storage")}
              value={sysInfo?.storage_summary ?? tr("Cargando…", "Loading…")}
              icon={<HardDrive size={13} />}
            />
            <InfoRow
              label={tr("Privilegios", "Privileges")}
              value={
                sysInfo?.is_admin
                  ? tr("Administrador", "Administrator")
                  : tr("Usuario estándar", "Standard user")
              }
            />
          </div>
        </div>

        {/* Top 5 procesos */}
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
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Activity size={17} style={{ color: "var(--accent, #3b82f6)" }} />
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: "var(--text-primary)" }}>
                {tr("Top 5 procesos por RAM", "Top 5 processes by RAM")}
              </h2>
            </div>
            <button
              onClick={() => onNavigate("processes")}
              style={{
                background: "transparent",
                border: "none",
                color: "var(--accent, #3b82f6)",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {tr("Ver todos →", "View all →")}
            </button>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {topProcesses.length === 0 ? (
              <div style={{ fontSize: 13, color: "var(--text-secondary)", padding: "16px 0" }}>
                {tr("Esperando lectura de procesos…", "Waiting for process list…")}
              </div>
            ) : (
              topProcesses.map((proc) => (
                <div
                  key={proc.pid}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    padding: "8px 10px",
                    borderRadius: 10,
                    background: "var(--bg-hover, rgba(148,163,184,0.08))",
                    fontSize: 13,
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        color: "var(--text-primary)",
                        fontWeight: 500,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {proc.name || `PID ${proc.pid}`}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                      PID {proc.pid}
                    </div>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 14,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        fontSize: 12,
                        color: "var(--text-secondary)",
                      }}
                    >
                      <Cpu size={12} />
                      {proc.cpu_percent.toFixed(1)}%
                    </span>
                    <span style={{ fontWeight: 600, color: "var(--text-primary)", minWidth: 64, textAlign: "right" }}>
                      {formatBytes(proc.memory_bytes)}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function InfoRow({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon?: React.ReactNode;
}) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 12,
        paddingBottom: 7,
        borderBottom: "1px solid var(--border)",
      }}
    >
      <span style={{ color: "var(--text-secondary)", display: "inline-flex", alignItems: "center", gap: 6 }}>
        {icon}
        {label}
      </span>
      <span
        style={{
          color: "var(--text-primary)",
          fontWeight: 500,
          textAlign: "right",
          maxWidth: "60%",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
        title={value}
      >
        {value}
      </span>
    </div>
  );
}
