import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
  Search,
  ChevronDown,
  ChevronRight,
  Download,
  Upload,
  History,
  Activity,
  Camera,
  SlidersHorizontal,
  X,
  Info,
  Gamepad2,
  Briefcase,
  Shield,
  Undo2,
} from "lucide-react";
import {
  ImpactReport,
  ImpactSnapshot,
  PrivacyApplyResult,
  PrivacyDriftItem,
  PrivacyFailure,
  PrivacyItem,
  PrivacyRisk,
  PrivacySummary,
} from "../types/ipc";

type FilterKey =
  | "all"
  | "recommended"
  | "active"
  | "inactive"
  | "backed_up"
  | "reverted";

type RiskFilter = "all" | PrivacyRisk;
type ProfileKey = "basico" | "juegos" | "trabajo";

type Feedback = {
  type: "success" | "warning" | "error" | "info";
  text: string;
  failures?: PrivacyFailure[];
} | null;

const FILTER_OPTIONS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "Todos" },
  { key: "recommended", label: "Recomendados" },
  { key: "active", label: "Activos" },
  { key: "inactive", label: "Inactivos" },
  { key: "backed_up", label: "Respaldados" },
  { key: "reverted", label: "Revertidos" },
];

const PROFILE_OPTIONS: {
  key: ProfileKey;
  label: string;
  description: string;
  icon: typeof Shield;
}[] = [
  {
    key: "basico",
    label: "Básico",
    description: "Privacidad esencial sin alterar funciones comunes",
    icon: Shield,
  },
  {
    key: "juegos",
    label: "Juegos",
    description: "Reduce telemetría y tareas en segundo plano al jugar",
    icon: Gamepad2,
  },
  {
    key: "trabajo",
    label: "Trabajo",
    description: "Protección equilibrada y estable para entornos de oficina",
    icon: Briefcase,
  },
];

function formatBytesToGb(bytes: number): string {
  const gb = bytes / (1024 * 1024 * 1024);
  return `${gb.toFixed(1)} GB`;
}

function formatMbToGb(mb: number): string {
  if (Math.abs(mb) >= 1024) {
    return `${(mb / 1024).toFixed(2)} GB`;
  }
  return `${Math.round(mb)} MB`;
}

function formatSignedDelta(
  value: number,
  unit: string,
  invertGood = false,
): { text: string; color: string } {
  if (value === 0) {
    return { text: `0 ${unit}`.trim(), color: "var(--text-muted)" };
  }
  const sign = value > 0 ? "+" : "";
  const isGood = invertGood ? value < 0 : value > 0;
  return {
    text: `${sign}${value} ${unit}`.trim(),
    color: isGood ? "var(--accent-emerald)" : "var(--accent-amber)",
  };
}

function formatDiskDelta(bytes: number): { text: string; color: string } {
  const mb = bytes / (1024 * 1024);
  if (Math.abs(mb) < 1) {
    return { text: "0 MB", color: "var(--text-muted)" };
  }
  const sign = bytes > 0 ? "+" : "";
  const label =
    Math.abs(mb) >= 1024
      ? `${sign}${(mb / 1024).toFixed(2)} GB`
      : `${sign}${Math.round(mb)} MB`;
  return {
    text: label,
    color: bytes > 0 ? "var(--accent-emerald)" : "var(--accent-amber)",
  };
}

function formatTimestamp(ts: number): string {
  if (!ts) return "—";
  const ms = ts < 1_000_000_000_000 ? ts * 1000 : ts;
  return new Date(ms).toLocaleString("es-ES", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

function getRiskLabel(risk: PrivacyRisk): string {
  if (risk === "bajo") return "Riesgo bajo";
  if (risk === "medio") return "Riesgo medio";
  return "Riesgo alto";
}

function getRiskBadgeClass(risk: PrivacyRisk): string {
  if (risk === "bajo") return "badge badge-emerald";
  if (risk === "medio") return "badge badge-amber";
  return "badge badge-red";
}

function getBuildCompatibilityText(item: PrivacyItem): string {
  if (item.min_build && item.max_build) {
    return `Windows build ${item.min_build}–${item.max_build}`;
  }
  if (item.min_build) {
    return `Windows build ${item.min_build} o superior`;
  }
  if (item.max_build) {
    return `Hasta Windows build ${item.max_build}`;
  }
  return "Todas las compilaciones compatibles";
}

export default function Privacy() {
  const [summary, setSummary] = useState<PrivacySummary | null>(null);
  const [driftItems, setDriftItems] = useState<PrivacyDriftItem[]>([]);
  const [impactReport, setImpactReport] = useState<ImpactReport | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState<string | null>(null);
  const [creatingRestore, setCreatingRestore] = useState<boolean>(false);
  const [capturingBaseline, setCapturingBaseline] = useState<boolean>(false);
  const [measuringImpact, setMeasuringImpact] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  // Confirmación de restauración
  const [confirmRestore, setConfirmRestore] = useState<boolean>(false);

  // Panel de importación
  const [showImportPanel, setShowImportPanel] = useState<boolean>(false);
  const [importJson, setImportJson] = useState<string>("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Impacto expandible
  const [showImpactDetails, setShowImpactDetails] = useState<boolean>(true);

  // Búsqueda y filtros
  const [searchQuery, setSearchQuery] = useState<string>("");
  const deferredSearch = useDeferredValue(searchQuery);
  const [filterKey, setFilterKey] = useState<FilterKey>("all");
  const [riskFilter, setRiskFilter] = useState<RiskFilter>("all");

  // Filas con vista previa expandida
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  const busy = loading || batchBusy !== null || busyId !== null;

  const refreshDriftAndImpact = useCallback(async () => {
    const [driftRes, impactRes] = await Promise.allSettled([
      invoke<PrivacyDriftItem[]>("get_privacy_drift"),
      invoke<ImpactReport>("get_impact_report"),
    ]);

    if (driftRes.status === "fulfilled") {
      setDriftItems(driftRes.value);
    }
    if (impactRes.status === "fulfilled") {
      setImpactReport(impactRes.value);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [statusData, driftRes, impactRes] = await Promise.all([
        invoke<PrivacySummary>("get_privacy_status"),
        invoke<PrivacyDriftItem[]>("get_privacy_drift").catch(() => []),
        invoke<ImpactReport>("get_impact_report").catch(() => null),
      ]);
      setSummary(statusData);
      setDriftItems(driftRes);
      if (impactRes) {
        setImpactReport(impactRes);
      }
    } catch (err) {
      setFeedback({
        type: "error",
        text: `No se pudo leer el estado de privacidad: ${String(err)}`,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const applyBatchResult = useCallback(
    async (actionLabel: string, result: PrivacyApplyResult) => {
      setSummary(result.summary);
      await refreshDriftAndImpact();

      const applied = result.applied_ids.length;
      const skipped = result.skipped_ids.length;
      const failedCount = result.failed.length;
      const countsText = `${applied} aplicado${applied === 1 ? "" : "s"}, ${skipped} omitido${skipped === 1 ? "" : "s"}${failedCount > 0 ? `, ${failedCount} con error` : ""}`;

      if (failedCount > 0) {
        setFeedback({
          type: applied > 0 ? "warning" : "error",
          text: `${actionLabel}: ${countsText}. Revisa los elementos que no se pudieron modificar.`,
          failures: result.failed,
        });
      } else {
        setFeedback({
          type: "success",
          text: `${actionLabel}: ${countsText}.`,
        });
      }
    },
    [refreshDriftAndImpact],
  );

  const handleToggle = async (item: PrivacyItem) => {
    if (!item.supported || busy) return;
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
          it.id === item.id
            ? {
                ...it,
                enabled: actual,
                reverted: actual ? false : it.reverted,
              }
            : it,
        );
        return {
          ...prev,
          active: items.filter((it) => it.enabled).length,
          items,
        };
      });
      // Sincronizar respaldos, drift e impacto reales desde el backend
      try {
        const refreshed = await invoke<PrivacySummary>("get_privacy_status");
        setSummary(refreshed);
      } catch {
        // Si falla la recarga silenciosa, conservamos el estado optimista actualizado
      }
      await refreshDriftAndImpact();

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
    if (busy) return;
    setBatchBusy("recommended");
    setFeedback(null);
    try {
      const result = await invoke<PrivacyApplyResult>(
        "apply_recommended_privacy",
      );
      await applyBatchResult("Protecciones recomendadas", result);
    } catch (err) {
      setFeedback({ type: "error", text: String(err) });
    } finally {
      setBatchBusy(null);
    }
  };

  const handleApplyProfile = async (profile: ProfileKey, label: string) => {
    if (busy) return;
    setBatchBusy(`profile:${profile}`);
    setFeedback(null);
    try {
      const result = await invoke<PrivacyApplyResult>("apply_privacy_profile", {
        profile,
      });
      await applyBatchResult(`Perfil «${label}»`, result);
    } catch (err) {
      setFeedback({
        type: "error",
        text: `No se pudo aplicar el perfil «${label}»: ${String(err)}`,
      });
    } finally {
      setBatchBusy(null);
    }
  };

  const handleReapplyDrift = async () => {
    if (busy) return;
    setBatchBusy("drift");
    setFeedback(null);
    try {
      const result = await invoke<PrivacyApplyResult>("reapply_privacy_drift");
      await applyBatchResult("Reaplicación de ajustes revertidos", result);
    } catch (err) {
      setFeedback({
        type: "error",
        text: `No se pudieron reaplicar los ajustes revertidos: ${String(err)}`,
      });
    } finally {
      setBatchBusy(null);
    }
  };

  const handleRestoreBackup = async () => {
    if (busy) return;
    setConfirmRestore(false);
    setBatchBusy("restore");
    setFeedback(null);
    try {
      const nextSummary = await invoke<PrivacySummary>("restore_privacy_backup");
      setSummary(nextSummary);
      await refreshDriftAndImpact();
      setFeedback({
        type: "success",
        text:
          nextSummary.backup_count === 0
            ? `Respaldo restaurado correctamente (${nextSummary.active} de ${nextSummary.total} protecciones activas).`
            : `Respaldo restaurado parcialmente: quedan ${nextSummary.backup_count} entradas pendientes en el respaldo.`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: `No se pudo restaurar el respaldo: ${String(err)}`,
      });
    } finally {
      setBatchBusy(null);
    }
  };

  const handleCreateRestorePoint = async () => {
    if (creatingRestore) return;
    setCreatingRestore(true);
    setFeedback(null);
    try {
      const msg = await invoke<string>("create_restore_point");
      const lowered = msg.toLowerCase();
      const isSkipped =
        lowered.includes("24") ||
        lowered.includes("omitid") ||
        lowered.includes("reciente");
      setFeedback({
        type: isSkipped ? "info" : "success",
        text: msg,
      });
    } catch (err) {
      setFeedback({ type: "error", text: String(err) });
    } finally {
      setCreatingRestore(false);
    }
  };

  const handleExportProfile = async () => {
    if (busy) return;
    setBatchBusy("export");
    setFeedback(null);
    try {
      const json = await invoke<string>("export_privacy_profile");
      const blob = new Blob([json], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `pulcro-privacidad-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      let copied = false;
      try {
        await navigator.clipboard.writeText(json);
        copied = true;
      } catch {
        copied = false;
      }

      setFeedback({
        type: "success",
        text: copied
          ? "Perfil exportado y copiado al portapapeles."
          : "Perfil exportado como archivo JSON.",
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: `No se pudo exportar el perfil: ${String(err)}`,
      });
    } finally {
      setBatchBusy(null);
    }
  };

  const handleImportFileChange = (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setImportJson(reader.result);
      }
    };
    reader.readAsText(file, "utf-8");
    event.target.value = "";
  };

  const handleImportProfile = async () => {
    const trimmed = importJson.trim();
    if (!trimmed || busy) return;
    setBatchBusy("import");
    setFeedback(null);
    try {
      const result = await invoke<PrivacyApplyResult>(
        "import_privacy_profile",
        { json: trimmed },
      );
      setShowImportPanel(false);
      setImportJson("");
      await applyBatchResult("Importación de perfil", result);
    } catch (err) {
      setFeedback({
        type: "error",
        text: `No se pudo importar el perfil: ${String(err)}`,
      });
    } finally {
      setBatchBusy(null);
    }
  };

  const handleCaptureBaseline = async () => {
    if (capturingBaseline) return;
    setCapturingBaseline(true);
    try {
      await invoke<ImpactSnapshot>("capture_impact_snapshot", {
        label: "Antes de optimizar",
      });
      const report = await invoke<ImpactReport>("get_impact_report");
      setImpactReport(report);
      setFeedback({
        type: "success",
        text: "Línea base capturada con las métricas actuales del sistema.",
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: `No se pudo capturar la línea base: ${String(err)}`,
      });
    } finally {
      setCapturingBaseline(false);
    }
  };

  const handleMeasureImpact = async () => {
    if (measuringImpact) return;
    setMeasuringImpact(true);
    try {
      const report = await invoke<ImpactReport>("get_impact_report");
      setImpactReport(report);
    } catch (err) {
      setFeedback({
        type: "error",
        text: `No se pudo medir el informe actual: ${String(err)}`,
      });
    } finally {
      setMeasuringImpact(false);
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const filteredItems = useMemo(() => {
    if (!summary) return [];
    const needle = deferredSearch.trim().toLowerCase();

    return summary.items.filter((item) => {
      if (filterKey === "recommended" && !item.recommended) return false;
      if (filterKey === "active" && !item.enabled) return false;
      if (filterKey === "inactive" && item.enabled) return false;
      if (filterKey === "backed_up" && !item.has_backup) return false;
      if (filterKey === "reverted" && !item.reverted) return false;

      if (riskFilter !== "all" && item.risk !== riskFilter) return false;

      if (needle) {
        const haystack = [
          item.title,
          item.description,
          item.group,
          item.preview.target,
          item.preview.value_name ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(needle)) return false;
      }

      return true;
    });
  }, [summary, deferredSearch, filterKey, riskFilter]);

  const grouped = useMemo(() => {
    const map = new Map<string, PrivacyItem[]>();
    for (const item of filteredItems) {
      const list = map.get(item.group) ?? [];
      list.push(item);
      map.set(item.group, list);
    }
    return map;
  }, [filteredItems]);

  const filterCounts = useMemo(() => {
    const items = summary?.items ?? [];
    return {
      all: items.length,
      recommended: items.filter((i) => i.recommended).length,
      active: items.filter((i) => i.enabled).length,
      inactive: items.filter((i) => !i.enabled).length,
      backed_up: items.filter((i) => i.has_backup).length,
      reverted: items.filter((i) => i.reverted).length,
    };
  }, [summary]);

  const total = summary?.total ?? 0;
  const active = summary?.active ?? 0;
  const backupCount = summary?.backup_count ?? 0;
  const driftedCount = summary?.drifted_count ?? driftItems.length;
  const progressPct = total > 0 ? Math.round((active / total) * 100) : 0;

  return (
    <div className="max-w-6xl mx-auto space-y-5 animate-fade-in">
      {/* Encabezado y acciones principales */}
      <div className="view-header !mb-0">
        <div>
          <h1 className="view-title flex items-center gap-2.5">
            <ShieldCheck
              className="w-6 h-6 shrink-0"
              style={{ color: "var(--accent-emerald)" }}
            />
            Privacidad y Telemetría
          </h1>
          <p className="view-subtitle">
            Control local y reversible de registro y servicios de Windows. Cero
            envío de datos.
            {summary?.windows_build
              ? ` · Build ${summary.windows_build}`
              : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadAll}
            disabled={busy}
            className="btn btn-secondary btn-sm"
            title="Volver a comprobar el estado real del registro, servicios, cambios revertidos e impacto"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? "animate-spin-gpu" : ""}`}
            />
            Actualizar
          </button>

          <button
            type="button"
            onClick={handleCreateRestorePoint}
            disabled={creatingRestore}
            className="btn btn-secondary btn-sm"
            title="Crea un punto de restauración de Windows independiente de los perfiles"
          >
            <History
              className={`w-3.5 h-3.5 ${creatingRestore ? "animate-spin-gpu" : ""}`}
            />
            {creatingRestore ? "Creando punto..." : "Punto de restauración"}
          </button>

          <button
            type="button"
            onClick={() => setConfirmRestore((v) => !v)}
            disabled={busy || backupCount === 0}
            className="btn btn-secondary btn-sm"
            title={
              backupCount > 0
                ? `Revertir ${backupCount} ajuste${backupCount === 1 ? "" : "s"} a su estado original exacto`
                : "No hay ajustes respaldados para restaurar"
            }
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restaurar respaldo{backupCount > 0 ? ` (${backupCount})` : ""}
          </button>

          <button
            type="button"
            onClick={handleApplyRecommended}
            disabled={busy}
            className="btn btn-sm"
            style={{
              backgroundColor: "var(--accent-emerald)",
              color: "var(--accent-contrast)",
            }}
          >
            <Sparkles
              className={`w-3.5 h-3.5 ${batchBusy === "recommended" ? "animate-pulse-gpu" : ""}`}
            />
            {batchBusy === "recommended"
              ? "Aplicando..."
              : "Aplicar recomendadas"}
          </button>
        </div>
      </div>

      {/* Confirmación inline de restauración */}
      {confirmRestore && (
        <div
          className="rounded-xl px-4 py-3 border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          style={{
            backgroundColor: "var(--accent-amber-soft)",
            borderColor: "var(--accent-amber)",
          }}
        >
          <div className="flex items-start gap-2.5 text-sm">
            <AlertTriangle
              className="w-4 h-4 mt-0.5 shrink-0"
              style={{ color: "var(--accent-amber)" }}
            />
            <span style={{ color: "var(--text-primary)" }}>
              Se revertirán <strong>{backupCount}</strong> ajuste
              {backupCount === 1 ? "" : "s"} a su estado original exacto
              guardado antes de la primera modificación.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmRestore(false)}
              className="btn btn-ghost btn-sm"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleRestoreBackup}
              disabled={busy}
              className="btn btn-sm"
              style={{
                backgroundColor: "var(--accent-amber)",
                color: "var(--accent-contrast)",
              }}
            >
              <Undo2 className="w-3.5 h-3.5" />
              Confirmar restauración
            </button>
          </div>
        </div>
      )}

      {/* Barra de perfiles y exportar/importar */}
      <div className="card !py-3 !px-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="text-xs font-semibold uppercase tracking-wider mr-1 inline-flex items-center gap-1.5"
            style={{ color: "var(--text-muted)" }}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Perfiles
          </span>
          {PROFILE_OPTIONS.map((profile) => {
            const Icon = profile.icon;
            const isApplying = batchBusy === `profile:${profile.key}`;
            return (
              <button
                key={profile.key}
                type="button"
                disabled={busy}
                onClick={() => handleApplyProfile(profile.key, profile.label)}
                className="btn btn-secondary btn-sm"
                title={profile.description}
              >
                <Icon className="w-3.5 h-3.5" />
                {isApplying ? "Aplicando..." : profile.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportProfile}
            disabled={busy}
            className="btn btn-ghost btn-sm"
            title="Exportar configuración actual a JSON"
          >
            <Download className="w-3.5 h-3.5" />
            {batchBusy === "export" ? "Exportando..." : "Exportar"}
          </button>
          <button
            type="button"
            onClick={() => setShowImportPanel((v) => !v)}
            disabled={busy}
            className="btn btn-ghost btn-sm"
            title="Importar un perfil JSON"
          >
            <Upload className="w-3.5 h-3.5" />
            Importar
          </button>
        </div>
      </div>

      {/* Panel inline de importación */}
      {showImportPanel && (
        <div className="card space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="card-title">Importar perfil de privacidad</h2>
              <p className="card-description">
                Carga un archivo JSON exportado por Pulcro Suite o pega su
                contenido aquí.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowImportPanel(false)}
              className="btn btn-ghost btn-sm"
              aria-label="Cerrar panel de importación"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn btn-secondary btn-sm"
            >
              <Upload className="w-3.5 h-3.5" />
              Seleccionar archivo .json
            </button>
          </div>

          <textarea
            value={importJson}
            onChange={(e) => setImportJson(e.target.value)}
            rows={5}
            placeholder='{"items": [...]}'
            className="input font-mono text-xs resize-y"
          />

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowImportPanel(false);
                setImportJson("");
              }}
              className="btn btn-ghost btn-sm"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleImportProfile}
              disabled={busy || !importJson.trim()}
              className="btn btn-primary btn-sm"
            >
              {batchBusy === "import" ? "Importando..." : "Aplicar perfil JSON"}
            </button>
          </div>
        </div>
      )}

      {/* Detector de deriva (ajustes revertidos por Windows Update / sistema) */}
      {driftedCount > 0 && (
        <div
          className="rounded-xl p-4 border space-y-3"
          style={{
            backgroundColor: "var(--accent-amber-soft)",
            borderColor: "var(--accent-amber)",
          }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle
                className="w-5 h-5 mt-0.5 shrink-0"
                style={{ color: "var(--accent-amber)" }}
              />
              <div>
                <p
                  className="text-sm font-semibold"
                  style={{ color: "var(--text-primary)" }}
                >
                  Windows Update o el sistema revirtió {driftedCount} ajuste
                  {driftedCount === 1 ? "" : "s"}
                </p>
                <p
                  className="text-xs mt-0.5"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Estos ajustes estaban protegidos pero volvieron a su valor
                  predeterminado.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleReapplyDrift}
              disabled={busy}
              className="btn btn-sm shrink-0"
              style={{
                backgroundColor: "var(--accent-amber)",
                color: "var(--accent-contrast)",
              }}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${batchBusy === "drift" ? "animate-spin-gpu" : ""}`}
              />
              {batchBusy === "drift" ? "Aplicando..." : "Volver a aplicar"}
            </button>
          </div>

          {driftItems.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {driftItems.map((item) => (
                <span
                  key={item.id}
                  className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    borderColor: "var(--border-color)",
                    color: "var(--text-primary)",
                  }}
                  title={`${item.group} · Aplicado: ${formatTimestamp(item.applied_at)}`}
                >
                  <span>{item.title}</span>
                  <span className={getRiskBadgeClass(item.risk)}>
                    {item.risk}
                  </span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tarjeta resumen / progreso */}
      <div className="card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            {active >= Math.round(total * 0.7) && total > 0 ? (
              <ShieldCheck
                className="w-5 h-5"
                style={{ color: "var(--accent-emerald)" }}
              />
            ) : (
              <ShieldAlert
                className="w-5 h-5"
                style={{ color: "var(--accent-amber)" }}
              />
            )}
            <span
              className="text-lg font-semibold"
              style={{ color: "var(--text-primary)" }}
            >
              {active} de {total} protecciones activas
            </span>
            {backupCount > 0 && (
              <span className="badge badge-blue">
                {backupCount} respaldada{backupCount === 1 ? "" : "s"}
              </span>
            )}
          </div>
          <p className="card-description">
            Algunas claves HKLM y servicios (DiagTrack, dmwappushservice)
            requieren ejecutar Pulcro Suite como administrador.
          </p>
        </div>

        <div className="w-full sm:w-56 space-y-1.5">
          <div className="flex justify-between text-xs font-medium">
            <span style={{ color: "var(--text-secondary)" }}>
              Nivel de privacidad
            </span>
            <span style={{ color: "var(--accent-emerald)" }}>
              {progressPct}%
            </span>
          </div>
          <div
            className="h-2 rounded-full overflow-hidden"
            style={{ backgroundColor: "var(--bg-hover)" }}
          >
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${progressPct}%`,
                backgroundColor: "var(--accent-emerald)",
              }}
            />
          </div>
        </div>
      </div>

      {/* Informe antes y después */}
      <div className="card space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => setShowImpactDetails((v) => !v)}
            className="inline-flex items-center gap-2 text-left bg-transparent border-0 p-0 cursor-pointer"
          >
            {showImpactDetails ? (
              <ChevronDown
                className="w-4 h-4"
                style={{ color: "var(--text-muted)" }}
              />
            ) : (
              <ChevronRight
                className="w-4 h-4"
                style={{ color: "var(--text-muted)" }}
              />
            )}
            <Activity
              className="w-4 h-4"
              style={{ color: "var(--accent-blue)" }}
            />
            <span className="card-title !m-0">Informe antes y después</span>
            <span
              className="text-xs"
              style={{ color: "var(--text-muted)" }}
            >
              {impactReport?.baseline
                ? `Base: ${impactReport.baseline.label} (${formatTimestamp(impactReport.baseline.timestamp)})`
                : "Sin línea base"}
            </span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCaptureBaseline}
              disabled={capturingBaseline}
              className="btn btn-secondary btn-sm"
            >
              <Camera className="w-3.5 h-3.5" />
              {capturingBaseline ? "Capturando..." : "Capturar línea base"}
            </button>
            <button
              type="button"
              onClick={handleMeasureImpact}
              disabled={measuringImpact}
              className="btn btn-ghost btn-sm"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${measuringImpact ? "animate-spin-gpu" : ""}`}
              />
              Medir ahora
            </button>
          </div>
        </div>

        {showImpactDetails && (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5 pt-1">
            {(() => {
              const hasBaseline = Boolean(impactReport?.baseline);
              const current = impactReport?.current;
              const ramDelta =
                hasBaseline && impactReport
                  ? formatSignedDelta(
                      Math.round(impactReport.ram_delta_mb),
                      "MB",
                      true,
                    )
                  : null;
              const procDelta =
                hasBaseline && impactReport
                  ? formatSignedDelta(impactReport.process_delta, "", true)
                  : null;
              const startupDelta =
                hasBaseline && impactReport
                  ? formatSignedDelta(impactReport.startup_delta, "", true)
                  : null;
              const diskDelta =
                hasBaseline && impactReport
                  ? formatDiskDelta(impactReport.disk_free_delta_bytes)
                  : null;
              const privacyDelta =
                hasBaseline && impactReport
                  ? formatSignedDelta(
                      impactReport.privacy_active_delta,
                      "",
                      false,
                    )
                  : null;

              const metrics = [
                {
                  label: "RAM usada",
                  value: current
                    ? formatMbToGb(current.ram_used_mb)
                    : "—",
                  sub: current
                    ? `de ${formatMbToGb(current.ram_total_mb)}`
                    : "",
                  delta: ramDelta,
                },
                {
                  label: "Procesos",
                  value: current ? String(current.process_count) : "—",
                  sub: "activos",
                  delta: procDelta,
                },
                {
                  label: "Arranque activo",
                  value: current
                    ? String(current.startup_enabled_count)
                    : "—",
                  sub: "elementos",
                  delta: startupDelta,
                },
                {
                  label: "Espacio libre",
                  value: current
                    ? formatBytesToGb(current.disk_free_bytes)
                    : "—",
                  sub: "en disco",
                  delta: diskDelta,
                },
                {
                  label: "Protecciones activas",
                  value: current
                    ? `${current.privacy_active}/${current.privacy_total}`
                    : `${active}/${total}`,
                  sub: "privacidad",
                  delta: privacyDelta,
                },
              ];

              return metrics.map((m) => (
                <div
                  key={m.label}
                  className="rounded-lg px-3 py-2.5 border space-y-0.5"
                  style={{
                    backgroundColor: "var(--bg-subtle)",
                    borderColor: "var(--border-color)",
                  }}
                >
                  <div
                    className="text-[11px] font-medium"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {m.label}
                  </div>
                  <div
                    className="text-base font-semibold tabular-nums"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {m.value}
                  </div>
                  <div className="flex items-center justify-between gap-1 text-[11px]">
                    <span style={{ color: "var(--text-muted)" }}>{m.sub}</span>
                    {m.delta ? (
                      <span
                        className="font-semibold tabular-nums"
                        style={{ color: m.delta.color }}
                      >
                        {m.delta.text}
                      </span>
                    ) : (
                      <span style={{ color: "var(--text-muted)" }}>
                        Sin línea base
                      </span>
                    )}
                  </div>
                </div>
              ));
            })()}
          </div>
        )}
      </div>

      {/* Mensaje de estado y fallos parciales */}
      {feedback && (
        <div
          className="rounded-xl px-4 py-3 text-sm border space-y-2"
          style={
            feedback.type === "success"
              ? {
                  backgroundColor: "var(--accent-emerald-soft)",
                  borderColor: "var(--accent-emerald)",
                  color: "var(--accent-emerald)",
                }
              : feedback.type === "warning"
                ? {
                    backgroundColor: "var(--accent-amber-soft)",
                    borderColor: "var(--accent-amber)",
                    color: "var(--accent-amber)",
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
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5">
              {feedback.type === "success" ? (
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
              ) : feedback.type === "info" ? (
                <Info className="w-4 h-4 mt-0.5 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="bg-transparent border-0 p-0.5 cursor-pointer opacity-75 hover:opacity-100"
              style={{ color: "inherit" }}
              aria-label="Cerrar notificación"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {feedback.failures && feedback.failures.length > 0 && (
            <ul
              className="mt-2 pt-2 border-t space-y-1 text-xs"
              style={{
                borderColor: "var(--border-strong)",
                color: "var(--text-primary)",
              }}
            >
              {feedback.failures.map((f) => (
                <li key={f.id} className="selectable">
                  <strong>{f.title}:</strong> {f.error}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Búsqueda y filtros */}
      <div className="card !py-3 !px-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center gap-2.5">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: "var(--text-muted)" }}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por nombre, descripción, grupo, clave de registro o servicio..."
              className="input !pl-9 !pr-8"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 bg-transparent border-0 p-0.5 cursor-pointer"
                style={{ color: "var(--text-muted)" }}
                aria-label="Limpiar búsqueda"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value as RiskFilter)}
            className="select md:w-52"
            aria-label="Filtrar por nivel de riesgo"
          >
            <option value="all">Todos los riesgos</option>
            <option value="bajo">Bajo</option>
            <option value="medio">Medio</option>
            <option value="alto">Alto</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_OPTIONS.map((opt) => {
            const isActive = filterKey === opt.key;
            const count = filterCounts[opt.key];
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setFilterKey(opt.key)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border cursor-pointer transition-colors"
                style={
                  isActive
                    ? {
                        backgroundColor: "var(--accent-blue-soft)",
                        borderColor: "var(--border-accent)",
                        color: "var(--accent-blue)",
                      }
                    : {
                        backgroundColor: "var(--bg-subtle)",
                        borderColor: "var(--border-color)",
                        color: "var(--text-secondary)",
                      }
                }
              >
                {opt.label}
                <span
                  className="text-[10.5px] opacity-80 tabular-nums"
                  style={{ color: isActive ? "inherit" : "var(--text-muted)" }}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Grupos de protecciones */}
      {loading && !summary ? (
        <div
          className="text-center py-12 text-sm"
          style={{ color: "var(--text-secondary)" }}
        >
          Analizando registro y servicios de Windows...
        </div>
      ) : !summary ? (
        <div className="card p-8 text-center space-y-3">
          <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
            No se pudo cargar el estado de privacidad.
          </p>
          <button
            type="button"
            onClick={loadAll}
            className="btn btn-secondary btn-sm"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Reintentar
          </button>
        </div>
      ) : grouped.size === 0 ? (
        <div className="card p-8 text-center space-y-2">
          <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
            No hay ajustes que coincidan con los filtros actuales.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery("");
              setFilterKey("all");
              setRiskFilter("all");
            }}
            className="btn btn-secondary btn-sm"
          >
            Limpiar filtros
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {Array.from(grouped.entries()).map(([groupName, items]) => {
            const groupActive = items.filter((i) => i.enabled).length;
            return (
              <section
                key={groupName}
                className="rounded-xl border overflow-hidden"
                style={{
                  backgroundColor: "var(--bg-card)",
                  borderColor: "var(--border-color)",
                }}
              >
                <div
                  className="px-5 py-3 border-b flex items-center justify-between"
                  style={{
                    borderColor: "var(--border-color)",
                    backgroundColor: "var(--bg-subtle)",
                  }}
                >
                  <h2
                    className="text-sm font-semibold tracking-wide"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {groupName}
                  </h2>
                  <span
                    className="text-xs px-2 py-0.5 rounded-full font-medium tabular-nums"
                    style={{
                      backgroundColor: "var(--bg-hover)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    {groupActive}/{items.length} activas
                  </span>
                </div>

                <div
                  className="divide-y"
                  style={{ borderColor: "var(--border-color)" }}
                >
                  {items.map((item) => {
                    const isExpanded = expandedIds.has(item.id);
                    const isRowBusy = busy || busyId === item.id;
                    const buildNote = getBuildCompatibilityText(item);

                    return (
                      <div
                        key={item.id}
                        className="px-5 py-3.5 space-y-2.5"
                        style={{
                          borderColor: "var(--border-color)",
                          opacity: item.supported ? 1 : 0.72,
                        }}
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="space-y-1.5 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className="text-sm font-medium"
                                style={{ color: "var(--text-primary)" }}
                              >
                                {item.title}
                              </span>
                              {item.recommended && (
                                <span className="badge badge-emerald">
                                  Recomendado
                                </span>
                              )}
                              <span className={getRiskBadgeClass(item.risk)}>
                                {getRiskLabel(item.risk)}
                              </span>
                              <span className="badge">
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
                              {item.has_backup && (
                                <span className="badge badge-blue">
                                  Respaldado
                                </span>
                              )}
                              {item.reverted && (
                                <span className="badge badge-amber">
                                  Revertido
                                </span>
                              )}
                              {!item.supported && (
                                <span
                                  className="badge badge-violet"
                                  title={buildNote}
                                >
                                  No compatible
                                </span>
                              )}
                            </div>

                            <p
                              className="text-xs leading-relaxed"
                              style={{ color: "var(--text-secondary)" }}
                            >
                              {item.description}
                              {!item.supported ? ` (${buildNote})` : ""}
                            </p>

                            <button
                              type="button"
                              onClick={() => toggleExpand(item.id)}
                              className="inline-flex items-center gap-1 text-[11.5px] font-medium bg-transparent border-0 p-0 cursor-pointer hover:underline"
                              style={{ color: "var(--accent-blue)" }}
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                              Vista previa
                            </button>
                          </div>

                          <button
                            type="button"
                            role="switch"
                            aria-checked={item.enabled}
                            aria-label={item.title}
                            disabled={isRowBusy || !item.supported}
                            onClick={() => handleToggle(item)}
                            title={
                              !item.supported
                                ? `No compatible con esta compilación de Windows (${buildNote})`
                                : item.enabled
                                  ? "Desactivar protección"
                                  : "Activar protección"
                            }
                            className="relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed mt-0.5"
                            style={{
                              backgroundColor: item.enabled
                                ? "var(--accent-emerald)"
                                : "var(--border-strong)",
                            }}
                          >
                            <span
                              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
                                item.enabled ? "translate-x-5" : "translate-x-0"
                              }`}
                            />
                          </button>
                        </div>

                        {isExpanded && (
                          <div
                            className="rounded-lg border px-3.5 py-2.5 text-xs grid grid-cols-1 md:grid-cols-2 gap-2.5 selectable"
                            style={{
                              backgroundColor: "var(--bg-subtle)",
                              borderColor: "var(--border-color)",
                            }}
                          >
                            <div className="space-y-0.5 min-w-0 md:col-span-2">
                              <div
                                className="text-[10.5px] uppercase tracking-wider font-semibold"
                                style={{ color: "var(--text-muted)" }}
                              >
                                {item.preview.kind === "service"
                                  ? "Servicio de Windows"
                                  : "Clave de registro"}
                              </div>
                              <code
                                className="font-mono text-[11.5px] break-all"
                                style={{ color: "var(--text-primary)" }}
                              >
                                {item.preview.target}
                                {item.preview.value_name
                                  ? ` → ${item.preview.value_name}`
                                  : ""}
                              </code>
                            </div>

                            <div className="space-y-0.5">
                              <div
                                className="text-[10.5px] uppercase tracking-wider font-semibold"
                                style={{ color: "var(--text-muted)" }}
                              >
                                Valor protegido
                              </div>
                              <code
                                className="font-mono text-[11.5px]"
                                style={{ color: "var(--accent-emerald)" }}
                              >
                                {item.preview.protected_value ?? "—"}
                              </code>
                            </div>

                            <div className="space-y-0.5">
                              <div
                                className="text-[10.5px] uppercase tracking-wider font-semibold"
                                style={{ color: "var(--text-muted)" }}
                              >
                                Valor predeterminado
                              </div>
                              <code
                                className="font-mono text-[11.5px]"
                                style={{ color: "var(--text-secondary)" }}
                              >
                                {item.preview.default_value ?? "—"}
                              </code>
                            </div>

                            <div className="space-y-0.5 md:col-span-2">
                              <div
                                className="text-[10.5px] uppercase tracking-wider font-semibold"
                                style={{ color: "var(--text-muted)" }}
                              >
                                Compatibilidad de compilación
                              </div>
                              <span style={{ color: "var(--text-secondary)" }}>
                                {buildNote}
                                {summary.windows_build
                                  ? ` (sistema actual: ${summary.windows_build})`
                                  : ""}
                              </span>
                            </div>
                          </div>
                        )}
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
