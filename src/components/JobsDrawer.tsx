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
import { useI18n } from "../i18n";
import { JobItem } from "../types/ipc";

function statusLabel(
  job: JobItem,
  tr: (es: string, en: string) => string,
): string {
  switch (job.status) {
    case "queued":
      return tr("En cola", "Queued");
    case "running":
      return tr("Ejecutando", "Running");
    case "completed":
      return tr("Completado", "Completed");
    case "failed":
      return tr("Error", "Error");
    case "cancelled":
      return tr("Cancelado", "Cancelled");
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
  const { tr } = useI18n();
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
              <span>{tr("Hay instalaciones en curso", "Installations in progress")}</span>
            </div>
            <p className="text-sm opacity-80">
              {tr("Actualmente hay ", "There are currently ")}
              <strong>{totalActive}</strong>
              {tr(
                " tarea(s) en segundo plano (en ejecución o en cola). Si sales de Pulcro Suite ahora, se cancelarán.",
                " background task(s) (running or queued). If you exit Pulcro Suite now, they will be cancelled.",
              )}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuitModalOpen(false)}
                className="btn btn-secondary text-sm"
              >
                {tr("Seguir en segundo plano", "Keep running in background")}
              </button>
              <button
                type="button"
                onClick={() => void forceQuitWithCancel()}
                className="btn btn-danger text-sm"
              >
                {tr("Cancelar tareas y salir", "Cancel tasks and exit")}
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
          title={tr(
            "Expandir gestor de tareas en segundo plano",
            "Expand background tasks manager",
          )}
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
              ? tr(
                  `En curso ${active_count}${queued_count > 0 ? ` · En cola ${queued_count}` : ""}`,
                  `Running ${active_count}${queued_count > 0 ? ` · Queued ${queued_count}` : ""}`,
                )
              : tr(
                  `${completed_count} completada(s) · ${jobs.length} total`,
                  `${completed_count} completed · ${jobs.length} total`,
                )}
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
                {tr(
                  `Tareas en segundo plano (${jobs.length})`,
                  `Background tasks (${jobs.length})`,
                )}
              </span>
            </div>
            <div className="flex items-center gap-1">
              {totalActive > 0 && (
                <button
                  type="button"
                  onClick={() => void cancelAllJobs()}
                  className="btn btn-ghost text-[11px] px-2 py-1"
                  style={{ color: "var(--danger)" }}
                  title={tr(
                    "Cancelar todas las tareas activas",
                    "Cancel all active tasks",
                  )}
                >
                  {tr("Cancelar todo", "Cancel all")}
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
                  title={tr("Limpiar finalizadas", "Clear finished")}
                >
                  <Trash2 size={14} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setDrawerExpanded(false)}
                className="p-1 rounded-lg opacity-75 hover:opacity-100 cursor-pointer"
                title={tr("Minimizar", "Minimize")}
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
                        {statusLabel(job, tr)}
                      </span>
                      <button
                        type="button"
                        onClick={() => navigateToJobSource(job)}
                        className="p-0.5 rounded opacity-65 hover:opacity-100 cursor-pointer"
                        title={tr("Ir a su pestaña", "Go to its tab")}
                      >
                        <ArrowUpRight size={13} />
                      </button>
                      {isActive && (
                        <button
                          type="button"
                          onClick={() => void cancelJob(job.id)}
                          className="p-0.5 rounded opacity-75 hover:opacity-100 cursor-pointer"
                          style={{ color: "var(--danger)" }}
                          title={tr("Cancelar", "Cancel")}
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
                      {tr("Requiere reiniciar Windows", "Requires Windows restart")}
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
