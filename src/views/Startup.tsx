import React, { useDeferredValue, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Rocket,
  RefreshCw,
  Search,
  CheckCircle2,
  AlertTriangle,
  FolderOpen,
} from "lucide-react";
import { StartupItem } from "../types/ipc";
import { useI18n } from "../i18n";

type Feedback = {
  type: "success" | "error";
  text: string;
} | null;

const IMPACT_META: Record<
  StartupItem["impact"],
  { label: string; className: string }
> = {
  alto: {
    label: "Alto",
    className: "badge badge-red",
  },
  medio: {
    label: "Medio",
    className: "badge badge-amber",
  },
  bajo: {
    label: "Bajo",
    className: "badge badge-emerald",
  },
  desconocido: {
    label: "Desconocido",
    className: "badge",
  },
};

export default function Startup() {
  const { tr } = useI18n();
  const [items, setItems] = useState<StartupItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [query, setQuery] = useState<string>("");
  const deferredQuery = useDeferredValue(query);
  const [filterEnabled, setFilterEnabled] = useState<
    "all" | "enabled" | "disabled"
  >("all");
  const [feedback, setFeedback] = useState<Feedback>(null);

  const loadItems = async () => {
    setLoading(true);
    try {
      const data = await invoke<StartupItem[]>("list_startup_items");
      setItems(data);
    } catch (err) {
      setFeedback({
        type: "error",
        text: tr(
          `No se pudieron leer los elementos de arranque: ${String(err)}`,
          `Could not read startup items: ${String(err)}`,
        ),
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadItems();
  }, []);

  const handleToggle = async (item: StartupItem) => {
    const next = !item.enabled;
    setBusyId(item.id);
    setFeedback(null);
    const label = item.display_name || item.name;
    try {
      const actual = await invoke<boolean>("toggle_startup_item", {
        id: item.id,
        enable: next,
      });
      setItems((prev) =>
        prev.map((it) => (it.id === item.id ? { ...it, enabled: actual } : it)),
      );
      setFeedback({
        type: "success",
        text: actual
          ? tr(
              `"${label}" habilitado en el inicio.`,
              `"${label}" enabled at startup.`,
            )
          : tr(
              `"${label}" deshabilitado sin borrar su entrada.`,
              `"${label}" disabled without deleting its entry.`,
            ),
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: tr(
          `No se pudo modificar "${label}": ${String(err)}`,
          `Could not modify "${label}": ${String(err)}`,
        ),
      });
    } finally {
      setBusyId(null);
    }
  };

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return items.filter((it) => {
      if (filterEnabled === "enabled" && !it.enabled) return false;
      if (filterEnabled === "disabled" && it.enabled) return false;
      if (!q) return true;
      return (
        (it.display_name?.toLowerCase().includes(q) ?? false) ||
        it.name.toLowerCase().includes(q) ||
        it.publisher.toLowerCase().includes(q) ||
        it.command.toLowerCase().includes(q) ||
        it.location.toLowerCase().includes(q)
      );
    });
  }, [items, deferredQuery, filterEnabled]);

  const enabledCount = items.filter((i) => i.enabled).length;

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      {/* Encabezado */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1
            className="text-2xl font-semibold tracking-tight flex items-center gap-2.5"
            style={{ color: "var(--text-primary, #f4f4f5)" }}
          >
            <Rocket className="w-6 h-6 text-sky-500" />
            {tr("Programas de Arranque", "Startup Programs")}
          </h1>
          <p
            className="text-sm mt-1"
            style={{ color: "var(--text-secondary, #a1a1aa)" }}
          >
            {tr(
              "Habilita o deshabilita aplicaciones de inicio mediante",
              "Enable or disable startup apps using",
            )}{" "}
            <code className="text-xs opacity-80">StartupApproved</code>{" "}
            {tr(
              "sin eliminarlas del sistema.",
              "without removing them from the system.",
            )}
          </p>
        </div>

        <button
          onClick={loadItems}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium border transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer self-start"
          style={{
            backgroundColor: "var(--bg-card, rgba(255,255,255,0.04))",
            borderColor: "var(--border-color, rgba(255,255,255,0.1))",
            color: "var(--text-primary, #f4f4f5)",
          }}
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          {tr("Actualizar", "Refresh")}
        </button>
      </div>

      {/* Filtros y contador */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search
            className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: "var(--text-secondary, #a1a1aa)" }}
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr(
              "Buscar por nombre, editor o ruta...",
              "Search by name, publisher or path...",
            )}
            className="w-full pl-9 pr-3 py-2 rounded-lg text-sm border outline-none focus:ring-2 focus:ring-sky-500/40"
            style={{
              backgroundColor: "var(--bg-card, rgba(255,255,255,0.04))",
              borderColor: "var(--border-color, rgba(255,255,255,0.1))",
              color: "var(--text-primary, #f4f4f5)",
            }}
          />
        </div>

        <div className="flex items-center gap-2">
          {(["all", "enabled", "disabled"] as const).map((mode) => (
            <button
              key={mode}
              onClick={() => setFilterEnabled(mode)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer"
              style={
                filterEnabled === mode
                  ? {
                      backgroundColor: "var(--bg-active)",
                      borderColor: "var(--border-accent)",
                      color: "var(--accent-blue)",
                    }
                  : {
                      backgroundColor: "var(--bg-card, rgba(255,255,255,0.03))",
                      borderColor: "var(--border-color, rgba(255,255,255,0.08))",
                      color: "var(--text-secondary, #a1a1aa)",
                    }
              }
            >
              {mode === "all"
                ? tr(`Todos (${items.length})`, `All (${items.length})`)
                : mode === "enabled"
                  ? tr(`Activos (${enabledCount})`, `Enabled (${enabledCount})`)
                  : tr(
                      `Inactivos (${items.length - enabledCount})`,
                      `Disabled (${items.length - enabledCount})`,
                    )}
            </button>
          ))}
        </div>
      </div>

      {/* Feedback */}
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
              : {
                  backgroundColor: "var(--accent-red-soft)",
                  borderColor: "var(--accent-red)",
                  color: "var(--accent-red)",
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

      {/* Tabla */}
      <div
        className="rounded-2xl border overflow-hidden"
        style={{
          backgroundColor: "var(--bg-card, rgba(255,255,255,0.03))",
          borderColor: "var(--border-color, rgba(255,255,255,0.08))",
        }}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr
                className="border-b text-xs uppercase tracking-wider"
                style={{
                  borderColor: "var(--border-color, rgba(255,255,255,0.08))",
                  color: "var(--text-secondary, #a1a1aa)",
                }}
              >
                <th className="py-3 px-4 font-semibold">{tr("Nombre", "Name")}</th>
                <th className="py-3 px-4 font-semibold">{tr("Ruta / Comando", "Path / Command")}</th>
                <th className="py-3 px-4 font-semibold">{tr("Editor", "Publisher")}</th>
                <th className="py-3 px-4 font-semibold">{tr("Impacto", "Impact")}</th>
                <th className="py-3 px-4 font-semibold text-right">{tr("Estado", "Status")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)] text-sm">
              {loading ? (
                <tr>
                  <td
                    colSpan={5}
                    className="py-10 text-center text-sm"
                    style={{ color: "var(--text-secondary, #a1a1aa)" }}
                  >
                    {tr("Cargando elementos de arranque...", "Loading startup items...")}
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="py-10 text-center text-sm"
                    style={{ color: "var(--text-secondary, #a1a1aa)" }}
                  >
                    {tr(
                      "No se encontraron elementos de arranque con el filtro actual.",
                      "No startup items found matching the current filter.",
                    )}
                  </td>
                </tr>
              ) : (
                filtered.map((item) => {
                  const meta = IMPACT_META[item.impact] ?? IMPACT_META.desconocido;
                  const isBusy = busyId === item.id;
                  const displayName = item.display_name || item.name;
                  const initial = displayName.trim().charAt(0).toUpperCase() || "?";
                  return (
                    <tr
                      key={item.id}
                      className="transition-colors hover:bg-[var(--bg-hover)]"
                      style={{
                        contentVisibility: "auto",
                        containIntrinsicSize: "0 56px",
                      }}
                    >
                      <td className="py-3.5 px-4 align-top">
                        <div className="flex items-start gap-3">
                          <div
                            className="w-8 h-8 rounded-lg shrink-0 flex items-center justify-center border overflow-hidden"
                            style={{
                              backgroundColor: item.icon_data_url
                                ? "var(--bg-card, rgba(255,255,255,0.04))"
                                : "var(--bg-active)",
                              borderColor:
                                "var(--border-color, rgba(255,255,255,0.08))",
                              color: "var(--accent-blue)",
                            }}
                          >
                            {item.icon_data_url ? (
                              <img
                                src={item.icon_data_url}
                                alt=""
                                className="w-6 h-6 object-contain"
                                loading="lazy"
                                decoding="async"
                              />
                            ) : (
                              <span className="text-xs font-semibold">
                                {initial}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div
                              className="font-medium truncate"
                              style={{ color: "var(--text-primary, #f4f4f5)" }}
                            >
                              {displayName}
                            </div>
                            {item.display_name &&
                              item.display_name !== item.name && (
                                <div
                                  className="text-[11px] opacity-60 truncate"
                                  style={{
                                    color: "var(--text-secondary, #a1a1aa)",
                                  }}
                                >
                                  {item.name}
                                </div>
                              )}
                            <div
                              className="inline-flex items-center gap-1 text-[11px] mt-0.5"
                              style={{ color: "var(--text-secondary, #a1a1aa)" }}
                            >
                              <FolderOpen className="w-3 h-3 shrink-0" />
                              {item.location}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 align-top max-w-xs">
                        <code
                          className="text-xs break-all line-clamp-2"
                          title={item.command}
                          style={{ color: "var(--text-secondary, #a1a1aa)" }}
                        >
                          {item.command}
                        </code>
                      </td>
                      <td
                        className="py-3.5 px-4 align-top text-xs whitespace-nowrap"
                        style={{ color: "var(--text-primary, #e4e4e7)" }}
                      >
                        {item.publisher}
                      </td>
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <span className={meta.className}>
                          {item.impact === "alto"
                            ? tr("Alto", "High")
                            : item.impact === "medio"
                              ? tr("Medio", "Medium")
                              : item.impact === "bajo"
                                ? tr("Bajo", "Low")
                                : tr("Desconocido", "Unknown")}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={item.enabled}
                          aria-label={tr(`Alternar ${displayName}`, `Toggle ${displayName}`)}
                          disabled={isBusy}
                          onClick={() => handleToggle(item)}
                          className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 cursor-pointer disabled:opacity-50 ${
                            item.enabled ? "bg-sky-500" : "bg-zinc-600/60"
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
                              item.enabled ? "translate-x-5" : "translate-x-0"
                            }`}
                          />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
