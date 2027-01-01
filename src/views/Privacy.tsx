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
import { useI18n } from "../i18n";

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

function formatTimestamp(ts: number, locale = "es-ES"): string {
  if (!ts) return "—";
  const ms = ts < 1_000_000_000_000 ? ts * 1000 : ts;
  return new Date(ms).toLocaleString(locale, {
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
  const { tr, isEn } = useI18n();
  const locale = isEn ? "en-US" : "es-ES";
  const filterLabel = (key: FilterKey): string => {
    switch (key) {
      case "all":
        return tr("Todos", "All");
      case "recommended":
        return tr("Recomendados", "Recommended");
      case "active":
        return tr("Activos", "Active");
      case "inactive":
        return tr("Inactivos", "Inactive");
      case "backed_up":
        return tr("Respaldados", "Backed up");
      case "reverted":
        return tr("Revertidos", "Reverted");
    }
  };
  const profileLabel = (key: ProfileKey): string => {
    if (key === "basico") return tr("Básico", "Basic");
    if (key === "juegos") return tr("Juegos", "Gaming");
    return tr("Trabajo", "Work");
  };
  const profileDesc = (key: ProfileKey): string => {
    if (key === "basico")
      return tr(
        "Privacidad esencial sin alterar funciones comunes",
        "Essential privacy without altering common features",
      );
    if (key === "juegos")
      return tr(
        "Reduce telemetría y tareas en segundo plano al jugar",
        "Reduces telemetry and background tasks while gaming",
      );
    return tr(
      "Protección equilibrada y estable para entornos de oficina",
      "Balanced and stable protection for office environments",
    );
  };
  const riskLabel = (risk: PrivacyRisk): string => {
    if (risk === "bajo") return tr("Riesgo bajo", "Low risk");
    if (risk === "medio") return tr("Riesgo medio", "Medium risk");
    return tr("Riesgo alto", "High risk");
  };
  const riskShort = (risk: PrivacyRisk): string => {
    if (risk === "bajo") return tr("bajo", "low");
    if (risk === "medio") return tr("medio", "medium");
    return tr("alto", "high");
  };
  const buildCompatibilityText = (item: PrivacyItem): string => {
    if (item.min_build && item.max_build) {
      return `Windows build ${item.min_build}–${item.max_build}`;
    }
    if (item.min_build) {
      return tr(
        `Windows build ${item.min_build} o superior`,
        `Windows build ${item.min_build} or later`,
      );
    }
    if (item.max_build) {
      return tr(
        `Hasta Windows build ${item.max_build}`,
        `Up to Windows build ${item.max_build}`,
      );
    }
    return tr(
      "Todas las compilaciones compatibles",
      "All builds supported",
    );
  };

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
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [elevating, setElevating] = useState(false);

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
        text: tr(
          `No se pudo leer el estado de privacidad: ${String(err)}`,
          `Could not read privacy status: ${String(err)}`,
        ),
      });
    } finally {
      setLoading(false);
    }
  }, [tr]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    let active = true;
    invoke<boolean>("check_is_admin")
      .then((admin) => {
        if (active) setIsAdmin(admin);
      })
      .catch(() => {
        if (active) setIsAdmin(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleElevate = async () => {
    setElevating(true);
    try {
      await invoke<void>("elevate_self");
    } catch (err) {
      setFeedback({
        type: "error",
        text: tr(
          `No se pudo reiniciar Pulcro como administrador: ${String(err)}`,
          `Could not restart Pulcro as administrator: ${String(err)}`,
        ),
      });
      setElevating(false);
    }
  };

  const applyBatchResult = useCallback(
    async (actionLabel: string, result: PrivacyApplyResult) => {
      setSummary(result.summary);
      await refreshDriftAndImpact();

      const applied = result.applied_ids.length;
      const skipped = result.skipped_ids.length;
      const failedCount = result.failed.length;
      const countsText = tr(
        `${applied} aplicado${applied === 1 ? "" : "s"}, ${skipped} omitido${skipped === 1 ? "" : "s"}${failedCount > 0 ? `, ${failedCount} con error` : ""}`,
        `${applied} applied, ${skipped} skipped${failedCount > 0 ? `, ${failedCount} failed` : ""}`,
      );

      if (failedCount > 0) {
        setFeedback({
          type: applied > 0 ? "warning" : "error",
          text: tr(
            `${actionLabel}: ${countsText}. Revisa los elementos que no se pudieron modificar.`,
            `${actionLabel}: ${countsText}. Review the items that could not be modified.`,
          ),
          failures: result.failed,
        });
      } else {
        setFeedback({
          type: "success",
          text: `${actionLabel}: ${countsText}.`,
        });
      }
    },
    [refreshDriftAndImpact, tr],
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

      const localizedTitle = isEn && item.title_en ? item.title_en : item.title;
      setFeedback({
        type: "success",
        text: actual
          ? tr(
              `Protección activada: ${localizedTitle}`,
              `Protection enabled: ${localizedTitle}`,
            )
          : tr(
              `Configuración restaurada: ${localizedTitle}`,
              `Setting restored: ${localizedTitle}`,
            ),
      });
    } catch (err) {
      const localizedTitle = isEn && item.title_en ? item.title_en : item.title;
      setFeedback({
        type: "error",
        text: tr(
          `No se pudo cambiar "${localizedTitle}": ${String(err)}`,
          `Could not change "${localizedTitle}": ${String(err)}`,
        ),
      });
      try {
        setSummary(await invoke<PrivacySummary>("get_privacy_status"));
      } catch {
        // Conservamos el último estado visible si la lectura de verificación falla.
      }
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
      await applyBatchResult(
        tr("Protecciones recomendadas", "Recommended protections"),
        result,
      );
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
      await applyBatchResult(
        tr(`Perfil «${label}»`, `Profile “${label}”`),
        result,
      );
    } catch (err) {
      setFeedback({
        type: "error",
        text: tr(
          `No se pudo aplicar el perfil «${label}»: ${String(err)}`,
          `Could not apply profile “${label}”: ${String(err)}`,
        ),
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
      await applyBatchResult(
        tr("Reaplicación de ajustes revertidos", "Reapply reverted settings"),
        result,
      );
    } catch (err) {
      setFeedback({
        type: "error",
        text: tr(
          `No se pudieron reaplicar los ajustes revertidos: ${String(err)}`,
          `Could not reapply reverted settings: ${String(err)}`,
        ),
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
            ? tr(
                `Respaldo restaurado correctamente (${nextSummary.active} de ${nextSummary.total} protecciones activas).`,
                `Backup restored successfully (${nextSummary.active} of ${nextSummary.total} protections active).`,
              )
            : tr(
                `Respaldo restaurado parcialmente: quedan ${nextSummary.backup_count} entradas pendientes en el respaldo.`,
                `Backup partially restored: ${nextSummary.backup_count} entries remain in the backup.`,
              ),
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: tr(
          `No se pudo restaurar el respaldo: ${String(err)}`,
          `Could not restore backup: ${String(err)}`,
        ),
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
          ? tr(
              "Perfil exportado y copiado al portapapeles.",
              "Profile exported and copied to clipboard.",
            )
          : tr(
              "Perfil exportado como archivo JSON.",
              "Profile exported as JSON file.",
            ),
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: tr(
          `No se pudo exportar el perfil: ${String(err)}`,
          `Could not export profile: ${String(err)}`,
        ),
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
      await applyBatchResult(
        tr("Importación de perfil", "Profile import"),
        result,
      );
    } catch (err) {
      setFeedback({
        type: "error",
        text: tr(
          `No se pudo importar el perfil: ${String(err)}`,
          `Could not import profile: ${String(err)}`,
        ),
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
        label: tr("Antes de optimizar", "Before optimizing"),
      });
      const report = await invoke<ImpactReport>("get_impact_report");
      setImpactReport(report);
      setFeedback({
        type: "success",
        text: tr(
          "Línea base capturada con las métricas actuales del sistema.",
          "Baseline captured with current system metrics.",
        ),
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: tr(
          `No se pudo capturar la línea base: ${String(err)}`,
          `Could not capture baseline: ${String(err)}`,
        ),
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
        text: tr(
          `No se pudo medir el informe actual: ${String(err)}`,
          `Could not measure current report: ${String(err)}`,
        ),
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
          item.title_en ?? "",
          item.description,
          item.description_en ?? "",
          item.group,
          item.group_en ?? "",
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
      const groupName = isEn && item.group_en ? item.group_en : item.group;
      const list = map.get(groupName) ?? [];
      list.push(item);
      map.set(groupName, list);
    }
    return map;
  }, [filteredItems, isEn]);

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
            {tr("Privacidad y Telemetría", "Privacy & Telemetry")}
          </h1>
          <p className="view-subtitle">
            {tr(
              "Control local y reversible de registro y servicios de Windows. Cero envío de datos.",
              "Local and reversible control of Windows registry and services. Zero data sent.",
            )}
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
            title={tr(
              "Volver a comprobar el estado real del registro, servicios, cambios revertidos e impacto",
              "Recheck the actual status of registry, services, reverted changes and impact",
            )}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? "animate-spin-gpu" : ""}`}
            />
            {tr("Actualizar", "Refresh")}
          </button>

          <button
            type="button"
            onClick={handleCreateRestorePoint}
            disabled={creatingRestore}
            className="btn btn-secondary btn-sm"
            title={tr(
              "Crea un punto de restauración de Windows independiente de los perfiles",
              "Creates a Windows restore point independent of profiles",
            )}
          >
            <History
              className={`w-3.5 h-3.5 ${creatingRestore ? "animate-spin-gpu" : ""}`}
            />
            {creatingRestore
              ? tr("Creando punto...", "Creating point...")
              : tr("Punto de restauración", "Restore point")}
          </button>

          <button
            type="button"
            onClick={() => setConfirmRestore((v) => !v)}
            disabled={busy || backupCount === 0}
            className="btn btn-secondary btn-sm"
            title={
              backupCount > 0
                ? tr(
                    `Revertir ${backupCount} ajuste${backupCount === 1 ? "" : "s"} a su estado original exacto`,
                    `Revert ${backupCount} setting${backupCount === 1 ? "" : "s"} to their exact original state`,
                  )
                : tr(
                    "No hay ajustes respaldados para restaurar",
                    "No backed-up settings to restore",
                  )
            }
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {tr("Restaurar respaldo", "Restore backup")}
            {backupCount > 0 ? ` (${backupCount})` : ""}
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
              ? tr("Aplicando...", "Applying...")
              : tr("Aplicar recomendadas", "Apply recommended")}
          </button>
        </div>
      </div>

      {isAdmin === false &&
        summary?.items.some((item) => item.preview.target.startsWith("HKLM\\")) && (
          <div
            className="rounded-xl px-4 py-3 border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            style={{
              backgroundColor: "var(--accent-amber-soft)",
              borderColor: "var(--accent-amber)",
            }}
            role="status"
          >
            <div className="flex items-start gap-2.5 text-sm">
              <ShieldAlert
                className="w-4 h-4 mt-0.5 shrink-0"
                style={{ color: "var(--accent-amber)" }}
              />
              <span style={{ color: "var(--text-primary)" }}>
                {tr(
                  "Algunos ajustes de Privacidad escriben en HKLM y requieren permisos de administrador. Después de elevar Pulcro, vuelve a aplicar el ajuste.",
                  "Some Privacy settings write to HKLM and require administrator access. After elevating Pulcro, apply the setting again.",
                )}
              </span>
            </div>
            <button
              type="button"
              onClick={handleElevate}
              disabled={elevating}
              className="btn btn-sm shrink-0"
              style={{
                backgroundColor: "var(--accent-amber)",
                color: "var(--accent-contrast)",
              }}
            >
              <Shield className="w-3.5 h-3.5" />
              {elevating
                ? tr("Reiniciando...", "Restarting...")
                : tr("Reiniciar como administrador", "Restart as administrator")}
            </button>
          </div>
        )}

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
              {tr("Se revertirán", "This will revert")}{" "}
              <strong>{backupCount}</strong>{" "}
              {tr(
                `ajuste${backupCount === 1 ? "" : "s"} a su estado original exacto guardado antes de la primera modificación.`,
                `setting${backupCount === 1 ? "" : "s"} to the exact original state saved before the first change.`,
              )}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmRestore(false)}
              className="btn btn-ghost btn-sm"
            >
              {tr("Cancelar", "Cancel")}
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
              {tr("Confirmar restauración", "Confirm restore")}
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
            {tr("Perfiles", "Profiles")}
          </span>
          {PROFILE_OPTIONS.map((profile) => {
            const Icon = profile.icon;
            const isApplying = batchBusy === `profile:${profile.key}`;
            const label = profileLabel(profile.key);
            return (
              <button
                key={profile.key}
                type="button"
                disabled={busy}
                onClick={() => handleApplyProfile(profile.key, label)}
                className="btn btn-secondary btn-sm"
                title={profileDesc(profile.key)}
              >
                <Icon className="w-3.5 h-3.5" />
                {isApplying ? tr("Aplicando...", "Applying...") : label}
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
            title={tr(
              "Exportar configuración actual a JSON",
              "Export current configuration to JSON",
            )}
          >
            <Download className="w-3.5 h-3.5" />
            {batchBusy === "export"
              ? tr("Exportando...", "Exporting...")
              : tr("Exportar", "Export")}
          </button>
          <button
            type="button"
            onClick={() => setShowImportPanel((v) => !v)}
            disabled={busy}
            className="btn btn-ghost btn-sm"
            title={tr("Importar un perfil JSON", "Import a JSON profile")}
          >
            <Upload className="w-3.5 h-3.5" />
            {tr("Importar", "Import")}
          </button>
        </div>
      </div>

      {/* Panel inline de importación */}
      {showImportPanel && (
        <div className="card space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="card-title">
                {tr("Importar perfil de privacidad", "Import privacy profile")}
              </h2>
              <p className="card-description">
                {tr(
                  "Carga un archivo JSON exportado por Pulcro Suite o pega su contenido aquí.",
                  "Load a JSON file exported by Pulcro Suite or paste its contents here.",
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowImportPanel(false)}
              className="btn btn-ghost btn-sm"
              aria-label={tr("Cerrar panel de importación", "Close import panel")}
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
              {tr("Seleccionar archivo .json", "Choose .json file")}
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
              {tr("Cancelar", "Cancel")}
            </button>
            <button
              type="button"
              onClick={handleImportProfile}
              disabled={busy || !importJson.trim()}
              className="btn btn-primary btn-sm"
            >
              {batchBusy === "import"
                ? tr("Importando...", "Importing...")
                : tr("Aplicar perfil JSON", "Apply JSON profile")}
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
                  {tr(
                    `Windows Update o el sistema revirtió ${driftedCount} ajuste${driftedCount === 1 ? "" : "s"}`,
                    `Windows Update or the system reverted ${driftedCount} setting${driftedCount === 1 ? "" : "s"}`,
                  )}
                </p>
                <p
                  className="text-xs mt-0.5"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {tr(
                    "Estos ajustes estaban protegidos pero volvieron a su valor predeterminado.",
                    "These settings were protected but returned to their default value.",
                  )}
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
              {batchBusy === "drift"
                ? tr("Aplicando...", "Applying...")
                : tr("Volver a aplicar", "Reapply")}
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
                  title={tr(
                    `${item.group} · Aplicado: ${formatTimestamp(item.applied_at, locale)}`,
                    `${item.group_en || item.group} · Applied: ${formatTimestamp(item.applied_at, locale)}`,
                  )}
                >
                  <span>{isEn && item.title_en ? item.title_en : item.title}</span>
                  <span className={getRiskBadgeClass(item.risk)}>
                    {riskShort(item.risk)}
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
              {tr(
                `${active} de ${total} protecciones activas`,
                `${active} of ${total} protections active`,
              )}
            </span>
            {backupCount > 0 && (
              <span className="badge badge-blue">
                {tr(
                  `${backupCount} respaldada${backupCount === 1 ? "" : "s"}`,
                  `${backupCount} backed up`,
                )}
              </span>
            )}
          </div>
          <p className="card-description">
            {tr(
              "Algunas claves HKLM y servicios (DiagTrack, dmwappushservice) requieren ejecutar Pulcro Suite como administrador.",
              "Some HKLM keys and services (DiagTrack, dmwappushservice) require running Pulcro Suite as administrator.",
            )}
          </p>
        </div>

        <div className="w-full sm:w-56 space-y-1.5">
          <div className="flex justify-between text-xs font-medium">
            <span style={{ color: "var(--text-secondary)" }}>
              {tr("Nivel de privacidad", "Privacy level")}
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
            <span className="card-title !m-0">
              {tr("Informe antes y después", "Before & after report")}
            </span>
            <span
              className="text-xs"
              style={{ color: "var(--text-muted)" }}
            >
              {impactReport?.baseline
                ? tr(
                    `Base: ${impactReport.baseline.label} (${formatTimestamp(impactReport.baseline.timestamp, locale)})`,
                    `Baseline: ${impactReport.baseline.label} (${formatTimestamp(impactReport.baseline.timestamp, locale)})`,
                  )
                : tr("Sin línea base", "No baseline")}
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
              {capturingBaseline
                ? tr("Capturando...", "Capturing...")
                : tr("Capturar línea base", "Capture baseline")}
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
              {tr("Medir ahora", "Measure now")}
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
                  label: tr("RAM usada", "Used RAM"),
                  value: current
                    ? formatMbToGb(current.ram_used_mb)
                    : "—",
                  sub: current
                    ? tr(
                        `de ${formatMbToGb(current.ram_total_mb)}`,
                        `of ${formatMbToGb(current.ram_total_mb)}`,
                      )
                    : "",
                  delta: ramDelta,
                },
                {
                  label: tr("Procesos", "Processes"),
                  value: current ? String(current.process_count) : "—",
                  sub: tr("activos", "active"),
                  delta: procDelta,
                },
                {
                  label: tr("Arranque activo", "Active startup"),
                  value: current
                    ? String(current.startup_enabled_count)
                    : "—",
                  sub: tr("elementos", "items"),
                  delta: startupDelta,
                },
                {
                  label: tr("Espacio libre", "Free space"),
                  value: current
                    ? formatBytesToGb(current.disk_free_bytes)
                    : "—",
                  sub: tr("en disco", "on disk"),
                  delta: diskDelta,
                },
                {
                  label: tr("Protecciones activas", "Active protections"),
                  value: current
                    ? `${current.privacy_active}/${current.privacy_total}`
                    : `${active}/${total}`,
                  sub: tr("privacidad", "privacy"),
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
                        {tr("Sin línea base", "No baseline")}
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
              aria-label={tr("Cerrar notificación", "Dismiss notification")}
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
                  <strong>{isEn && f.title_en ? f.title_en : f.title}:</strong> {f.error}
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
              placeholder={tr(
                "Buscar por nombre, descripción, grupo, clave de registro o servicio...",
                "Search by name, description, group, registry key or service...",
              )}
              className="input !pl-9 !pr-8"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 bg-transparent border-0 p-0.5 cursor-pointer"
                style={{ color: "var(--text-muted)" }}
                aria-label={tr("Limpiar búsqueda", "Clear search")}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value as RiskFilter)}
            className="select md:w-52"
            aria-label={tr("Filtrar por nivel de riesgo", "Filter by risk level")}
          >
            <option value="all">{tr("Todos los riesgos", "All risks")}</option>
            <option value="bajo">{tr("Bajo", "Low")}</option>
            <option value="medio">{tr("Medio", "Medium")}</option>
            <option value="alto">{tr("Alto", "High")}</option>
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
                {filterLabel(opt.key)}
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
          {tr(
            "Analizando registro y servicios de Windows...",
            "Analyzing Windows registry and services...",
          )}
        </div>
      ) : !summary ? (
        <div className="card p-8 text-center space-y-3">
          <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
            {tr(
              "No se pudo cargar el estado de privacidad.",
              "Could not load privacy status.",
            )}
          </p>
          <button
            type="button"
            onClick={loadAll}
            className="btn btn-secondary btn-sm"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {tr("Reintentar", "Retry")}
          </button>
        </div>
      ) : grouped.size === 0 ? (
        <div className="card p-8 text-center space-y-2">
          <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
            {tr(
              "No hay ajustes que coincidan con los filtros actuales.",
              "No settings match the current filters.",
            )}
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
            {tr("Limpiar filtros", "Clear filters")}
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
                    {tr(
                      `${groupActive}/${items.length} activas`,
                      `${groupActive}/${items.length} active`,
                    )}
                  </span>
                </div>

                <div
                  className="divide-y"
                  style={{ borderColor: "var(--border-color)" }}
                >
                  {items.map((item) => {
                    const isExpanded = expandedIds.has(item.id);
                    const isRowBusy = busy || busyId === item.id;
                    const buildNote = buildCompatibilityText(item);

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
                                {isEn && item.title_en ? item.title_en : item.title}
                              </span>
                              {item.recommended && (
                                <span className="badge badge-emerald">
                                  {tr("Recomendado", "Recommended")}
                                </span>
                              )}
                              <span className={getRiskBadgeClass(item.risk)}>
                                {riskLabel(item.risk)}
                              </span>
                              <span className="badge">
                                {item.target_type === "service" ? (
                                  <>
                                    <Server className="w-2.5 h-2.5" />
                                    {tr("Servicio", "Service")}
                                  </>
                                ) : (
                                  <>
                                    <KeyRound className="w-2.5 h-2.5" />
                                    {tr("Registro", "Registry")}
                                  </>
                                )}
                              </span>
                              {item.has_backup && (
                                <span className="badge badge-blue">
                                  {tr("Respaldado", "Backed up")}
                                </span>
                              )}
                              {item.reverted && (
                                <span className="badge badge-amber">
                                  {tr("Revertido", "Reverted")}
                                </span>
                              )}
                              {!item.supported && (
                                <span
                                  className="badge badge-violet"
                                  title={buildNote}
                                >
                                  {tr("No compatible", "Not supported")}
                                </span>
                              )}
                            </div>

                            <p
                              className="text-xs leading-relaxed"
                              style={{ color: "var(--text-secondary)" }}
                            >
                              {isEn && item.description_en
                                ? item.description_en
                                : item.description}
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
                              {tr("Vista previa", "Preview")}
                            </button>
                          </div>

                          <button
                            type="button"
                            role="switch"
                            aria-checked={item.enabled}
                            aria-label={
                              isEn && item.title_en ? item.title_en : item.title
                            }
                            disabled={isRowBusy || !item.supported}
                            onClick={() => handleToggle(item)}
                            title={
                              !item.supported
                                ? tr(
                                    `No compatible con esta compilación de Windows (${buildNote})`,
                                    `Not supported on this Windows build (${buildNote})`,
                                  )
                                : item.enabled
                                  ? tr("Desactivar protección", "Disable protection")
                                  : tr("Activar protección", "Enable protection")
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
                                  ? tr("Servicio de Windows", "Windows service")
                                  : tr("Clave de registro", "Registry key")}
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
                                {tr("Valor protegido", "Protected value")}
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
                                {tr("Valor predeterminado", "Default value")}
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
                                {tr(
                                  "Compatibilidad de compilación",
                                  "Build compatibility",
                                )}
                              </div>
                              <span style={{ color: "var(--text-secondary)" }}>
                                {buildNote}
                                {summary.windows_build
                                  ? tr(
                                      ` (sistema actual: ${summary.windows_build})`,
                                      ` (current system: ${summary.windows_build})`,
                                    )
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
