import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  FolderOpen,
  GitFork,
  Search,
  Trash2,
} from "lucide-react";
import { useI18n } from "../i18n";
import { ProcessItem } from "../types/ipc";

type SortKey =
  | "name"
  | "pid"
  | "cpu_percent"
  | "memory_bytes"
  | "io"
  | "threads";

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

export default function Processes() {
  const { tr } = useI18n();
  const [processes, setProcesses] = useState<ProcessItem[]>([]);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [sortKey, setSortKey] = useState<SortKey>("memory_bytes");
  const [sortAsc, setSortAsc] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busyPid, setBusyPid] = useState<number | null>(null);
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);

  const load = useCallback(async () => {
    if (document.hidden || inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const list = await invoke<ProcessItem[]>("list_processes");
      if (mountedRef.current) {
        setProcesses(list);
      }
    } catch {
      // Silencioso en modo navegador sin backend
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    const timer = window.setInterval(load, 2000);
    const onVisibility = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      mountedRef.current = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [load]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((v) => !v);
    } else {
      setSortKey(key);
      setSortAsc(key === "name" || key === "pid");
    }
  };

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const base = q
      ? processes.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            String(p.pid).includes(q) ||
            p.exe_path.toLowerCase().includes(q),
        )
      : processes;

    const sorted = [...base].sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case "name":
          cmp = a.name.localeCompare(b.name);
          break;
        case "pid":
          cmp = a.pid - b.pid;
          break;
        case "cpu_percent":
          cmp = a.cpu_percent - b.cpu_percent;
          break;
        case "memory_bytes":
          cmp = a.memory_bytes - b.memory_bytes;
          break;
        case "io":
          cmp =
            a.disk_read_bytes +
            a.disk_write_bytes -
            (b.disk_read_bytes + b.disk_write_bytes);
          break;
        case "threads":
          cmp = a.threads - b.threads;
          break;
      }
      return sortAsc ? cmp : -cmp;
    });

    return sorted;
  }, [processes, deferredQuery, sortKey, sortAsc]);

  const handleOpenLocation = async (proc: ProcessItem) => {
    try {
      await invoke("open_process_location", { exePath: proc.exe_path });
    } catch (err) {
      setStatusMsg(String(err));
    }
  };

  const handleKill = async (proc: ProcessItem) => {
    setBusyPid(proc.pid);
    setStatusMsg(null);
    try {
      await invoke("kill_process", { pid: proc.pid });
      setStatusMsg(
        tr(
          `Proceso finalizado: ${proc.name} (PID ${proc.pid}).`,
          `Process terminated: ${proc.name} (PID ${proc.pid}).`,
        ),
      );
      await load();
    } catch (err) {
      setStatusMsg(String(err));
    } finally {
      setBusyPid(null);
    }
  };

  const handleKillTree = async (proc: ProcessItem) => {
    setBusyPid(proc.pid);
    setStatusMsg(null);
    try {
      const count = await invoke<number>("kill_process_tree", { pid: proc.pid });
      setStatusMsg(
        tr(
          `Árbol finalizado: ${count} procesos cerrados (${proc.name}).`,
          `Process tree terminated: ${count} processes closed (${proc.name}).`,
        ),
      );
      await load();
    } catch (err) {
      setStatusMsg(String(err));
    } finally {
      setBusyPid(null);
    }
  };

  const sortIndicator = (key: SortKey) =>
    sortKey === key ? (sortAsc ? " ▲" : " ▼") : "";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, padding: 24, height: "100%" }}>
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
            {tr("Procesos", "Processes")}
          </h1>
          <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--text-secondary)" }}>
            {tr(
              `${filtered.length} de ${processes.length} procesos activos (actualización cada 2 s).`,
              `${filtered.length} of ${processes.length} active processes (updates every 2 s).`,
            )}
          </p>
        </div>

        <div
          style={{
            position: "relative",
            width: 280,
            maxWidth: "100%",
          }}
        >
          <Search
            size={15}
            style={{
              position: "absolute",
              left: 11,
              top: "50%",
              transform: "translateY(-50%)",
              color: "var(--text-secondary)",
              pointerEvents: "none",
            }}
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr("Buscar por nombre, PID o ruta…", "Search by name, PID, or path…")}
            style={{
              width: "100%",
              padding: "8px 12px 8px 34px",
              borderRadius: 10,
              border: "1px solid var(--border)",
              background: "var(--bg-card)",
              color: "var(--text-primary)",
              fontSize: 13,
              outline: "none",
            }}
          />
        </div>
      </div>

      {statusMsg && (
        <div
          style={{
            padding: "9px 14px",
            borderRadius: 10,
            background: "var(--bg-card)",
            border: "1px solid var(--border)",
            fontSize: 13,
            color: "var(--text-primary)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span>{statusMsg}</span>
          <button
            onClick={() => setStatusMsg(null)}
            style={{
              background: "transparent",
              border: "none",
              color: "var(--text-secondary)",
              cursor: "pointer",
              fontSize: 12,
            }}
          >
            {tr("Cerrar", "Close")}
          </button>
        </div>
      )}

      {/* Tabla */}
      <div
        style={{
          background: "var(--bg-card)",
          border: "1px solid var(--border)",
          borderRadius: 16,
          overflow: "auto",
          flex: 1,
        }}
      >
        <table
          style={{
            width: "100%",
            borderCollapse: "collapse",
            fontSize: 13,
            minWidth: 760,
          }}
        >
          <thead>
            <tr
              style={{
                borderBottom: "1px solid var(--border)",
                color: "var(--text-secondary)",
                textAlign: "left",
                fontSize: 12,
                position: "sticky",
                top: 0,
                background: "var(--bg-card)",
                zIndex: 1,
              }}
            >
              <Th onClick={() => handleSort("name")}>{tr("Proceso", "Process")}{sortIndicator("name")}</Th>
              <Th align="right" onClick={() => handleSort("pid")}>PID{sortIndicator("pid")}</Th>
              <Th align="right" onClick={() => handleSort("cpu_percent")}>CPU{sortIndicator("cpu_percent")}</Th>
              <Th align="right" onClick={() => handleSort("memory_bytes")}>{tr("Memoria", "Memory")}{sortIndicator("memory_bytes")}</Th>
              <Th align="right" onClick={() => handleSort("io")}>{tr("E/S Disco", "Disk I/O")}{sortIndicator("io")}</Th>
              <Th align="right" onClick={() => handleSort("threads")}>{tr("Hilos", "Threads")}{sortIndicator("threads")}</Th>
              <Th align="right">{tr("Acciones", "Actions")}</Th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((proc) => {
              const totalIo = proc.disk_read_bytes + proc.disk_write_bytes;
              const isBusy = busyPid === proc.pid;
              return (
                <tr
                  key={proc.pid}
                  style={{
                    borderBottom: "1px solid var(--border)",
                    color: "var(--text-primary)",
                    contentVisibility: "auto",
                    containIntrinsicSize: "0 36px",
                  }}
                >
                  <td style={{ padding: "10px 14px", maxWidth: 280 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                      {proc.icon_data_url ? (
                        <img
                          src={proc.icon_data_url}
                          alt=""
                          width={24}
                          height={24}
                          loading="lazy"
                          decoding="async"
                          style={{
                            width: 24,
                            height: 24,
                            objectFit: "contain",
                            flexShrink: 0,
                            borderRadius: 4,
                          }}
                        />
                      ) : (
                        <div
                          aria-hidden="true"
                          style={{
                            width: 24,
                            height: 24,
                            flexShrink: 0,
                            borderRadius: 6,
                            background: "var(--bg-active)",
                            color: "var(--accent-blue)",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: 11,
                            fontWeight: 700,
                            userSelect: "none",
                          }}
                        >
                          {(proc.name || "P").charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            fontWeight: 500,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                          title={proc.exe_path || proc.name}
                        >
                          {proc.name || `PID ${proc.pid}`}
                        </div>
                        {proc.exe_path && (
                          <div
                            style={{
                              fontSize: 11,
                              color: "var(--text-secondary)",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                            title={proc.exe_path}
                          >
                            {proc.exe_path}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td style={{ padding: "10px 12px", textAlign: "right", color: "var(--text-secondary)", fontVariantNumeric: "tabular-nums" }}>
                    {proc.pid}
                  </td>
                  <td style={{ padding: "10px 12px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                    {proc.cpu_percent.toFixed(1)}%
                  </td>
                  <td style={{ padding: "10px 12px", textAlign: "right", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
                    {formatBytes(proc.memory_bytes)}
                  </td>
                  <td style={{ padding: "10px 12px", textAlign: "right", color: "var(--text-secondary)", fontVariantNumeric: "tabular-nums" }}>
                    {formatBytes(totalIo)}
                  </td>
                  <td style={{ padding: "10px 12px", textAlign: "right", color: "var(--text-secondary)", fontVariantNumeric: "tabular-nums" }}>
                    {proc.threads}
                  </td>
                  <td style={{ padding: "10px 14px", textAlign: "right", whiteSpace: "nowrap" }}>
                    <div style={{ display: "inline-flex", gap: 6 }}>
                      <ActionButton
                        title={tr("Abrir ubicación del archivo", "Open file location")}
                        disabled={!proc.exe_path || isBusy}
                        onClick={() => handleOpenLocation(proc)}
                      >
                        <FolderOpen size={14} />
                      </ActionButton>
                      <ActionButton
                        title={tr("Finalizar árbol de procesos", "End process tree")}
                        disabled={proc.pid <= 4 || isBusy}
                        danger
                        onClick={() => handleKillTree(proc)}
                      >
                        <GitFork size={14} />
                      </ActionButton>
                      <ActionButton
                        title={tr("Finalizar tarea", "End task")}
                        disabled={proc.pid <= 4 || isBusy}
                        danger
                        onClick={() => handleKill(proc)}
                      >
                        <Trash2 size={14} />
                      </ActionButton>
                    </div>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td
                  colSpan={7}
                  style={{
                    padding: 28,
                    textAlign: "center",
                    color: "var(--text-secondary)",
                  }}
                >
                  {tr(
                    "No se encontraron procesos que coincidan con la búsqueda.",
                    "No processes found matching your search.",
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Th({
  children,
  align = "left",
  onClick,
}: {
  children: React.ReactNode;
  align?: "left" | "right";
  onClick?: () => void;
}) {
  return (
    <th
      onClick={onClick}
      style={{
        padding: "11px 14px",
        textAlign: align,
        fontWeight: 600,
        cursor: onClick ? "pointer" : "default",
        userSelect: "none",
        whiteSpace: "nowrap",
      }}
    >
      {children}
    </th>
  );
}

function ActionButton({
  children,
  title,
  onClick,
  disabled,
  danger,
}: {
  children: React.ReactNode;
  title: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      title={title}
      disabled={disabled}
      onClick={onClick}
      style={{
        width: 28,
        height: 28,
        borderRadius: 7,
        border: "1px solid var(--border)",
        background: "transparent",
        color: danger ? "#ef4444" : "var(--text-secondary)",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.35 : 1,
      }}
    >
      {children}
    </button>
  );
}
