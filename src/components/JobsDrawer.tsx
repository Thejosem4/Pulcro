import React from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { useJobs } from "../context/JobsContext";
import { JobItem } from "../types/ipc";

function statusLabel(job: JobItem): string {
  switch (job.status) {
    case "queued":
      return "En cola";
    case "running":
      return "Ejecutando";
    case "completed":
      return "Completado";
    case "failed":
      return "Error";
    case "cancelled":
      return "Cancelado";
  }
}

function statusColor(job: JobItem): string {
  switch (job.status) {
    case "queued":
      return "var(--text-muted)";
    case "running":
      return "var(--accent)";
    case "completed":
      return "var(--success)";
    case "failed":
      return "var(--danger)";
    case "cancelled":
      return "var(--warning)";
  }
}

export default function JobsDrawer() {
  const {
    snapshot,
    drawerExpanded,
    setDrawerExpanded,
    quitModalOpen,
    setQuitModalOpen,
    cancelJob,
    cancelAllJobs,
    clearFinishedJobs,
    forceQuitWithCancel,
    navigateToJobSource,
  } = useJobs();

  const { jobs, active_count, queued_count, completed_count } = snapshot;
  const totalActive = active_count + queued_count;

  return (
    <>
      {/* Modal de confirmación al intentar salir desde la bandeja con tareas activas */}
      {quitModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(0, 0, 0, 0.55)" }}
        >
          <div className="card max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center gap-2.5 font-semibold text-base">
              <AlertTriangle size={20} style={{ color: "var(--warning)" }} />
              <span>Hay instalaciones en curso</span>
            </div>
            <p className="text-sm opacity-80">
              Actualmente hay <strong>{totalActive}</strong> tarea(s) en segundo
              plano (en ejecución o en cola). Si sales de Pulcro Suite ahora, se
              cancelarán.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuitModalOpen(false)}
                className="btn btn-secondary text-sm"
              >
                Seguir en segundo plano
              </button>
              <button
                type="button"
                onClick={() => void forceQuitWithCancel()}
                className="btn btn-danger text-sm"
              >
                Cancelar tareas y salir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Invisible cuando no hay tareas activas ni finalizadas pendientes */}
      {jobs.length === 0 ? null : !drawerExpanded ? (
        /* Estado minimizado: píldora compacta */
        <button
          type="button"
          onClick={() => setDrawerExpanded(true)}
          className="fixed bottom-4 right-4 z-40 flex items-center gap-2.5 px-4 py-2.5 rounded-full border shadow-xl cursor-pointer transition-transform hover:scale-105"
          style={{
            background: "var(--bg-sidebar)",
            borderColor: "var(--border)",
            color: "var(--text-primary)",
          }}
          title="Expandir gestor de tareas en segundo plano"
        >
          {totalActive > 0 ? (
            <Loader2
              size={16}
              className="animate-spin"
              style={{ color: "var(--accent)" }}
            />
          ) : (
            <CheckCircle2 size={16} style={{ color: "var(--success)" }} />
          )}
          <span className="text-xs font-medium">
            {totalActive > 0
              ? `Instalando ${active_count}${queued_count > 0 ? ` · En cola ${queued_count}` : ""}`
              : `${completed_count} completada(s) · ${jobs.length} total`}
          </span>
          <ChevronUp size={15} className="opacity-70" />
        </button>
      ) : (
        /* Estado expandido: estilo gestor de descargas */
        <div
          className="fixed bottom-4 right-4 z-40 w-96 max-w-[calc(100vw-2rem)] rounded-2xl border shadow-2xl overflow-hidden flex flex-col"
          style={{
            background: "var(--bg-sidebar)",
            borderColor: "var(--border)",
            color: "var(--text-primary)",
            maxHeight: "420px",
          }}
        >
          <div
            className="px-4 py-2.5 border-b flex items-center justify-between gap-2"
            style={{ borderColor: "var(--border)", background: "var(--bg-card)" }}
          >
            <div className="flex items-center gap-2 text-xs font-semibold">
              {totalActive > 0 && (
                <Loader2
                  size={14}
                  className="animate-spin"
                  style={{ color: "var(--accent)" }}
                />
              )}
              <span>
                Tareas en segundo plano ({jobs.length})
              </span>
            </div>
            <div className="flex items-center gap-1">
              {totalActive > 0 && (
                <button
                  type="button"
                  onClick={() => void cancelAllJobs()}
                  className="btn btn-ghost text-[11px] px-2 py-1"
                  style={{ color: "var(--danger)" }}
                  title="Cancelar todas las tareas activas"
                >
                  Cancelar todo
                </button>
              )}
              {jobs.some(
                (j) =>
                  j.status === "completed" ||
                  j.status === "failed" ||
                  j.status === "cancelled",
              ) && (
                <button
                  type="button"
                  onClick={() => void clearFinishedJobs()}
                  className="p-1 rounded-lg opacity-75 hover:opacity-100 cursor-pointer"
                  title="Limpiar finalizadas"
                >
                  <Trash2 size={14} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setDrawerExpanded(false)}
                className="p-1 rounded-lg opacity-75 hover:opacity-100 cursor-pointer"
                title="Minimizar"
              >
                <ChevronDown size={15} />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y" style={{ borderColor: "var(--border)" }}>
            {jobs.map((job) => {
              const isActive =
                job.status === "queued" || job.status === "running";
              return (
                <div key={job.id} className="px-4 py-2.5 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold truncate">{job.title}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className="font-medium"
                        style={{ color: statusColor(job) }}
                      >
                        {statusLabel(job)}
                      </span>
                      <button
                        type="button"
                        onClick={() => navigateToJobSource(job)}
                        className="p-0.5 rounded opacity-65 hover:opacity-100 cursor-pointer"
                        title="Ir a su pestaña"
                      >
                        <ArrowUpRight size={13} />
                      </button>
                      {isActive && (
                        <button
                          type="button"
                          onClick={() => void cancelJob(job.id)}
                          className="p-0.5 rounded opacity-75 hover:opacity-100 cursor-pointer"
                          style={{ color: "var(--danger)" }}
                          title="Cancelar"
                        >
                          <X size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="text-[11px] opacity-70 truncate">
                    {job.error ? (
                      <span
                        className="flex items-center gap-1"
                        style={{ color: "var(--danger)" }}
                      >
                        <XCircle size={11} />
                        {job.error}
                      </span>
                    ) : (
                      job.detail
                    )}
                  </div>
                  {job.requires_reboot && (
                    <div
                      className="text-[11px] font-medium"
                      style={{ color: "var(--warning)" }}
                    >
                      Requiere reiniciar Windows
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
