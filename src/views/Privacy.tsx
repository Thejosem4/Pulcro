import React, { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ShieldCheck,
  ShieldAlert,
  RotateCcw,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Server,
  KeyRound,
} from "lucide-react";
import { PrivacyItem, PrivacySummary } from "../types/ipc";

type Feedback = {
  type: "success" | "error" | "info";
  text: string;
} | null;

export default function Privacy() {
  const [summary, setSummary] = useState<PrivacySummary | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [applyingRec, setApplyingRec] = useState<boolean>(false);
  const [creatingRestore, setCreatingRestore] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const loadStatus = async () => {
    setLoading(true);
    try {
      const data = await invoke<PrivacySummary>("get_privacy_status");
      setSummary(data);
    } catch (err) {
      setFeedback({
        type: "error",
        text: `No se pudo leer el estado de privacidad: ${String(err)}`,
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  const grouped = useMemo(() => {
    const map = new Map<string, PrivacyItem[]>();
    if (!summary) return map;
    for (const item of summary.items) {
      const list = map.get(item.group) ?? [];
      list.push(item);
      map.set(item.group, list);
    }
    return map;
  }, [summary]);

  const handleToggle = async (item: PrivacyItem) => {
    const next = !item.enabled;
    setBusyId(item.id);
    setFeedback(null);
    try {
      const actual = await invoke<boolean>("toggle_privacy_item", {
        id: item.id,
        enable: next,
      });
      setSummary((prev) => {
        if (!prev) return prev;
        const items = prev.items.map((it) =>
          it.id === item.id ? { ...it, enabled: actual } : it,
        );
        return {
          total: items.length,
          active: items.filter((it) => it.enabled).length,
          items,
        };
      });
      setFeedback({
        type: "success",
        text: actual
          ? `Protección activada: ${item.title}`
          : `Configuración restaurada: ${item.title}`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: `No se pudo cambiar "${item.title}": ${String(err)}`,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleApplyRecommended = async () => {
    setApplyingRec(true);
    setFeedback(null);
    try {
      const data = await invoke<PrivacySummary>("apply_recommended_privacy");
      setSummary(data);
      setFeedback({
        type: "success",
        text: `Protecciones recomendadas aplicadas (${data.active} de ${data.total} activas).`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: String(err),
      });
    } finally {
      setApplyingRec(false);
    }
  };

  const handleCreateRestorePoint = async () => {
    setCreatingRestore(true);
    setFeedback(null);
    try {
      const msg = await invoke<string>("create_restore_point");
      setFeedback({ type: "success", text: msg });
    } catch (err) {
      setFeedback({ type: "error", text: String(err) });
    } finally {
      setCreatingRestore(false);
    }
  };

  const total = summary?.total ?? 23;
  const active = summary?.active ?? 0;
  const progressPct = total > 0 ? Math.round((active / total) * 100) : 0;

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      {/* Encabezado */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1
            className="text-2xl font-semibold tracking-tight flex items-center gap-2.5"
            style={{ color: "var(--text-primary, #f4f4f5)" }}
          >
            <ShieldCheck className="w-6 h-6 text-emerald-500" />
            Privacidad y Telemetría
          </h1>
          <p
            className="text-sm mt-1"
            style={{ color: "var(--text-secondary, #a1a1aa)" }}
          >
            Control local y reversible de registro y servicios de Windows. Cero
            envío de datos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={loadStatus}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium border transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer"
            style={{
              backgroundColor: "var(--bg-card, rgba(255,255,255,0.04))",
              borderColor: "var(--border-color, rgba(255,255,255,0.1))",
              color: "var(--text-primary, #f4f4f5)",
            }}
            title="Volver a comprobar el estado real del registro y servicios"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            Actualizar
          </button>

          <button
            onClick={handleCreateRestorePoint}
            disabled={creatingRestore}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium border transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer"
            style={{
              backgroundColor: "var(--bg-card, rgba(255,255,255,0.04))",
              borderColor: "var(--border-color, rgba(255,255,255,0.1))",
              color: "var(--text-primary, #f4f4f5)",
            }}
          >
            <RotateCcw
              className={`w-4 h-4 ${creatingRestore ? "animate-spin" : ""}`}
            />
            {creatingRestore
              ? "Creando punto..."
              : "Punto de restauración"}
          </button>

          <button
            onClick={handleApplyRecommended}
            disabled={applyingRec || loading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-500 transition-colors disabled:opacity-50 cursor-pointer shadow-sm"
          >
            <Sparkles className={`w-4 h-4 ${applyingRec ? "animate-pulse" : ""}`} />
            {applyingRec ? "Aplicando..." : "Aplicar recomendados"}
          </button>
        </div>
      </div>

      {/* Tarjeta resumen / progreso */}
      <div
        className="rounded-2xl p-5 border flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        style={{
          backgroundColor: "var(--bg-card, rgba(255,255,255,0.04))",
          borderColor: "var(--border-color, rgba(255,255,255,0.08))",
        }}
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            {active >= Math.round(total * 0.7) ? (
              <ShieldCheck className="w-5 h-5 text-emerald-500" />
            ) : (
              <ShieldAlert className="w-5 h-5 text-amber-500" />
            )}
            <span
              className="text-lg font-semibold"
              style={{ color: "var(--text-primary, #f4f4f5)" }}
            >
              {active} de {total} protecciones activas
            </span>
          </div>
          <p
            className="text-xs"
            style={{ color: "var(--text-secondary, #a1a1aa)" }}
          >
            Algunas claves HKLM y servicios (DiagTrack, dmwappushservice)
            requieren ejecutar Pulcro Suite como administrador.
          </p>
        </div>

        <div className="w-full sm:w-56 space-y-1.5">
          <div className="flex justify-between text-xs font-medium">
            <span style={{ color: "var(--text-secondary, #a1a1aa)" }}>
              Nivel de privacidad
            </span>
            <span className="text-emerald-500">{progressPct}%</span>
          </div>
          <div
            className="h-2 rounded-full overflow-hidden"
            style={{
              backgroundColor: "var(--bg-hover, rgba(255,255,255,0.08))",
            }}
          >
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Mensaje de estado */}
      {feedback && (
        <div
          className="rounded-xl px-4 py-3 text-sm flex items-start gap-2.5 border"
          style={
            feedback.type === "success"
              ? {
                  backgroundColor: "var(--accent-emerald-soft)",
                  borderColor: "var(--accent-emerald)",
                  color: "var(--accent-emerald)",
                }
              : feedback.type === "error"
                ? {
                    backgroundColor: "var(--accent-red-soft)",
                    borderColor: "var(--accent-red)",
                    color: "var(--accent-red)",
                  }
                : {
                    backgroundColor: "var(--accent-blue-soft)",
                    borderColor: "var(--accent-blue)",
                    color: "var(--accent-blue)",
                  }
          }
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Grupos de protecciones */}
      {loading && !summary ? (
        <div
          className="text-center py-12 text-sm"
          style={{ color: "var(--text-secondary, #a1a1aa)" }}
        >
          Analizando registro y servicios de Windows...
        </div>
      ) : !summary ? (
        <div
          className="rounded-2xl border p-8 text-center space-y-3"
          style={{
            backgroundColor: "var(--bg-card, rgba(255,255,255,0.03))",
            borderColor: "var(--border-color, rgba(255,255,255,0.08))",
          }}
        >
          <p
            className="text-sm"
            style={{ color: "var(--text-secondary, #a1a1aa)" }}
          >
            No se pudo cargar el estado de privacidad.
          </p>
          <button
            type="button"
            onClick={loadStatus}
            className="btn btn-secondary btn-sm"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Reintentar
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {Array.from(grouped.entries()).map(([groupName, items]) => {
            const groupActive = items.filter((i) => i.enabled).length;
            return (
              <section
                key={groupName}
                className="rounded-2xl border overflow-hidden"
                style={{
                  backgroundColor: "var(--bg-card, rgba(255,255,255,0.03))",
                  borderColor: "var(--border-color, rgba(255,255,255,0.08))",
                }}
              >
                <div
                  className="px-5 py-3.5 border-b flex items-center justify-between"
                  style={{
                    borderColor: "var(--border-color, rgba(255,255,255,0.07))",
                  }}
                >
                  <h2
                    className="text-sm font-semibold tracking-wide"
                    style={{ color: "var(--text-primary, #f4f4f5)" }}
                  >
                    {groupName}
                  </h2>
                  <span
                    className="text-xs px-2 py-0.5 rounded-full font-medium"
                    style={{
                      backgroundColor:
                        "var(--bg-hover, rgba(255,255,255,0.07))",
                      color: "var(--text-secondary, #a1a1aa)",
                    }}
                  >
                    {groupActive}/{items.length} activas
                  </span>
                </div>

                <div className="divide-y divide-[var(--border-color)]">
                  {items.map((item) => {
                    const isBusy = busyId === item.id;
                    return (
                      <div
                        key={item.id}
                        className="px-5 py-3.5 flex items-center justify-between gap-4 transition-colors"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className="text-sm font-medium"
                              style={{ color: "var(--text-primary, #f4f4f5)" }}
                            >
                              {item.title}
                            </span>
                            {item.recommended && (
                              <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500 font-semibold">
                                Recomendado
                              </span>
                            )}
                            <span
                              className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded font-medium"
                              style={{
                                backgroundColor:
                                  "var(--bg-hover, rgba(255,255,255,0.07))",
                                color: "var(--text-secondary, #a1a1aa)",
                              }}
                            >
                              {item.target_type === "service" ? (
                                <>
                                  <Server className="w-2.5 h-2.5" />
                                  Servicio
                                </>
                              ) : (
                                <>
                                  <KeyRound className="w-2.5 h-2.5" />
                                  Registro
                                </>
                              )}
                            </span>
                          </div>
                          <p
                            className="text-xs leading-relaxed"
                            style={{ color: "var(--text-secondary, #a1a1aa)" }}
                          >
                            {item.description}
                          </p>
                        </div>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={item.enabled}
                          aria-label={item.title}
                          disabled={isBusy}
                          onClick={() => handleToggle(item)}
                          className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 cursor-pointer disabled:opacity-50 ${
                            item.enabled ? "bg-emerald-500" : "bg-zinc-600/60"
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
                              item.enabled ? "translate-x-5" : "translate-x-0"
                            }`}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
