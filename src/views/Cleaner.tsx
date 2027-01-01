import React, { useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Cpu,
  DownloadCloud,
  FileWarning,
  Globe,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { CleanerCategory, CleanerResult } from "../types/ipc";
import { useI18n } from "../i18n";

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

function getCategoryIcon(id: string) {
  switch (id) {
    case "user_temp":
    case "win_temp":
      return <HardDrive size={18} />;
    case "recycle_bin":
      return <Trash2 size={18} />;
    case "thumbnails":
      return <ImageIcon size={18} />;
    case "minidump":
      return <FileWarning size={18} />;
    case "win_update":
      return <DownloadCloud size={18} />;
    case "browser_cache":
      return <Globe size={18} />;
    case "app_cache":
      return <Cpu size={18} />;
    case "dev_cache":
      return <Code2 size={18} />;
    default:
      return <Sparkles size={18} />;
  }
}

type Preset = "recommended" | "all" | "none" | "custom";

export default function Cleaner() {
  const { tr } = useI18n();
  const [categories, setCategories] = useState<CleanerCategory[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [preset, setPreset] = useState<Preset>("recommended");
  const [scanning, setScanning] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CleanerResult | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [hasScanned, setHasScanned] = useState(false);

  const selectedCategories = useMemo(
    () => categories.filter((c) => selectedIds.has(c.id)),
    [categories, selectedIds],
  );

  const totalFoundBytes = useMemo(
    () => categories.reduce((acc, c) => acc + c.size_bytes, 0),
    [categories],
  );

  const selectedBytes = useMemo(
    () => selectedCategories.reduce((acc, c) => acc + c.size_bytes, 0),
    [selectedCategories],
  );

  const selectedFiles = useMemo(
    () => selectedCategories.reduce((acc, c) => acc + c.file_count, 0),
    [selectedCategories],
  );

  const applyPreset = (nextPreset: Preset, list = categories) => {
    setPreset(nextPreset);
    if (nextPreset === "all") {
      setSelectedIds(new Set(list.map((c) => c.id)));
    } else if (nextPreset === "none") {
      setSelectedIds(new Set());
    } else if (nextPreset === "recommended") {
      setSelectedIds(new Set(list.filter((c) => c.recommended).map((c) => c.id)));
    }
  };

  const handleScan = async () => {
    setScanning(true);
    setError(null);
    setResult(null);
    try {
      const data = await invoke<CleanerCategory[]>("scan_junk");
      setCategories(data);
      setHasScanned(true);
      const next = preset === "custom" ? "recommended" : preset;
      applyPreset(next, data);
    } catch (err) {
      setError(String(err));
    } finally {
      setScanning(false);
    }
  };

  const toggleCategory = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
    setPreset("custom");
  };

  const handleConfirmClean = async () => {
    setConfirmOpen(false);
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;

    setCleaning(true);
    setError(null);
    try {
      const res = await invoke<CleanerResult>("clean_junk", {
        categoryIds: ids,
      });
      setResult(res);
      const refreshed = await invoke<CleanerCategory[]>("scan_junk");
      setCategories(refreshed);
    } catch (err) {
      setError(String(err));
    } finally {
      setCleaning(false);
    }
  };

  const isBusy = scanning || cleaning;

  return (
    <div className="animate-fade-in" style={{ maxWidth: 1080, margin: "0 auto" }}>
      <div className="view-header">
        <div>
          <h1 className="view-title">{tr("Limpieza de sistema", "System Cleanup")}</h1>
          <p className="view-subtitle">
            {tr(
              "Elimina cachés y temporales seguros. No toca contraseñas, marcadores ni documentos personales.",
              "Removes safe caches and temporary files. Does not touch passwords, bookmarks, or personal documents.",
            )}
          </p>
        </div>

        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <button
            className="btn btn-secondary"
            onClick={handleScan}
            disabled={isBusy}
          >
            {scanning ? (
              <Loader2 size={16} className="animate-spin-gpu" />
            ) : (
              <Search size={16} />
            )}
            {scanning
              ? tr("Analizando...", "Scanning...")
              : hasScanned
                ? tr("Reanalizar", "Rescan")
                : tr("Analizar", "Scan")}
          </button>

          <button
            className="btn btn-primary"
            onClick={() => setConfirmOpen(true)}
            disabled={isBusy || !hasScanned || selectedIds.size === 0}
          >
            {cleaning ? (
              <Loader2 size={16} className="animate-spin-gpu" />
            ) : (
              <Trash2 size={16} />
            )}
            {cleaning
              ? tr("Limpiando...", "Cleaning...")
              : tr(
                  `Limpiar (${formatBytes(selectedBytes)})`,
                  `Clean (${formatBytes(selectedBytes)})`,
                )}
          </button>
        </div>
      </div>

      {/* Estado de error */}
      {error && (
        <div
          className="card"
          style={{
            marginBottom: 16,
            borderColor: "var(--accent-red)",
            backgroundColor: "var(--accent-red-soft)",
            display: "flex",
            alignItems: "center",
            gap: 10,
            color: "var(--accent-red)",
          }}
        >
          <AlertTriangle size={18} />
          <span style={{ fontSize: 13 }}>{error}</span>
        </div>
      )}

      {/* Resumen tras limpiar */}
      {result && (
        <div
          className="card"
          style={{
            marginBottom: 16,
            borderColor: "var(--accent-emerald)",
            backgroundColor: "var(--accent-emerald-soft)",
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: 16,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
            <CheckCircle2
              size={22}
              style={{ color: "var(--accent-emerald)", marginTop: 2 }}
            />
            <div>
              <div
                style={{
                  fontWeight: 650,
                  fontSize: 15,
                  color: "var(--text-primary)",
                }}
              >
                {tr(
                  `Limpieza completada: ${formatBytes(result.freed_bytes)} liberados`,
                  `Cleanup complete: ${formatBytes(result.freed_bytes)} freed`,
                )}
              </div>
              <div
                style={{
                  fontSize: 12.5,
                  color: "var(--text-secondary)",
                  marginTop: 2,
                }}
              >
                {tr(
                  `${result.deleted_files.toLocaleString("es-ES")} archivos eliminados · ${result.skipped_files.toLocaleString("es-ES")} omitidos por estar en uso o protegidos.`,
                  `${result.deleted_files.toLocaleString("en-US")} files deleted · ${result.skipped_files.toLocaleString("en-US")} skipped (in use or protected).`,
                )}
              </div>
              {result.errors.length > 0 && (
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--accent-amber)",
                    marginTop: 6,
                  }}
                >
                  {tr("Avisos", "Warnings")}: {result.errors.join(" · ")}
                </div>
              )}
            </div>
          </div>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => setResult(null)}
          >
            {tr("Ocultar", "Hide")}
          </button>
        </div>
      )}

      {/* Barra de progreso mientras escanea o limpia */}
      {isBusy && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: 10,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <RefreshCw
                size={16}
                className="animate-spin-gpu"
                style={{ color: "var(--accent-blue)" }}
              />
              <span style={{ fontWeight: 550, fontSize: 13.5 }}>
                {scanning
                  ? tr(
                      "Analizando carpetas temporales y cachés en paralelo...",
                      "Scanning temporary folders and caches in parallel...",
                    )
                  : tr(
                      "Eliminando archivos seleccionados de forma segura...",
                      "Safely removing selected files...",
                    )}
              </span>
            </div>
            <span className="badge badge-blue">{tr("En curso", "In progress")}</span>
          </div>
          <div
            style={{
              height: 6,
              borderRadius: 999,
              backgroundColor: "var(--bg-subtle)",
              overflow: "hidden",
            }}
          >
            <div
              className="animate-pulse-gpu"
              style={{
                height: "100%",
                width: scanning ? "65%" : "85%",
                borderRadius: 999,
                backgroundColor: "var(--accent-blue)",
                transition: "width 250ms ease",
              }}
            />
          </div>
        </div>
      )}

      {/* Estado inicial */}
      {!hasScanned && !scanning && (
        <div
          className="card"
          style={{
            textAlign: "center",
            padding: "56px 28px",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 14,
          }}
        >
          <div
            style={{
              width: 60,
              height: 60,
              borderRadius: 16,
              backgroundColor: "var(--accent-blue-soft)",
              color: "var(--accent-blue)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Sparkles size={28} />
          </div>
          <div>
            <h2
              style={{
                fontSize: 18,
                fontWeight: 650,
                margin: "0 0 6px",
                color: "var(--text-primary)",
              }}
            >
              {tr("Recupera espacio sin riesgos", "Reclaim space safely")}
            </h2>
            <p
              style={{
                fontSize: 13.5,
                color: "var(--text-secondary)",
                maxWidth: 460,
                margin: 0,
              }}
            >
              {tr(
                "Pulcro analiza archivos temporales, papelera, miniaturas, volcados de errores y cachés de navegadores, aplicaciones y desarrollo en paralelo.",
                "Pulcro scans temporary files, recycle bin, thumbnails, crash dumps, and browser, app, and developer caches in parallel.",
              )}
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
            <span className="badge badge-emerald">
              <ShieldCheck size={13} /> {tr("100% local", "100% local")}
            </span>
            <span className="badge badge-blue">
              {tr("Sin tocar contraseñas", "Never touches passwords")}
            </span>
          </div>
          <button
            className="btn btn-primary btn-lg"
            style={{ marginTop: 8 }}
            onClick={handleScan}
          >
            <Search size={18} />
            {tr("Analizar ahora", "Scan now")}
          </button>
        </div>
      )}

      {/* Resultados del análisis */}
      {hasScanned && (
        <>
          {/* Resumen superior + Presets */}
          <div
            className="card"
            style={{
              marginBottom: 16,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 16,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", gap: 28, flexWrap: "wrap" }}>
              <div>
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  {tr("Total detectado", "Total detected")}
                </div>
                <div
                  style={{
                    fontSize: 22,
                    fontWeight: 700,
                    color: "var(--text-primary)",
                  }}
                >
                  {formatBytes(totalFoundBytes)}
                </div>
              </div>
              <div>
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  {tr("Seleccionado para limpiar", "Selected to clean")}
                </div>
                <div
                  style={{
                    fontSize: 22,
                    fontWeight: 700,
                    color: "var(--accent-blue)",
                  }}
                >
                  {formatBytes(selectedBytes)}
                </div>
              </div>
              <div>
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  {tr("Archivos seleccionados", "Selected files")}
                </div>
                <div
                  style={{
                    fontSize: 22,
                    fontWeight: 700,
                    color: "var(--text-primary)",
                  }}
                >
                  {tr(
                    selectedFiles.toLocaleString("es-ES"),
                    selectedFiles.toLocaleString("en-US"),
                  )}
                </div>
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                {tr("Preajuste:", "Preset:")}
              </span>
              <div className="segmented">
                <button
                  className={`segmented-item ${preset === "recommended" ? "active" : ""}`}
                  onClick={() => applyPreset("recommended")}
                  disabled={isBusy}
                >
                  {tr("Recomendado", "Recommended")}
                </button>
                <button
                  className={`segmented-item ${preset === "all" ? "active" : ""}`}
                  onClick={() => applyPreset("all")}
                  disabled={isBusy}
                >
                  {tr("Todo", "All")}
                </button>
                <button
                  className={`segmented-item ${preset === "none" ? "active" : ""}`}
                  onClick={() => applyPreset("none")}
                  disabled={isBusy}
                >
                  {tr("Nada", "None")}
                </button>
              </div>
            </div>
          </div>

          {/* Grid de categorías */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))",
              gap: 12,
            }}
          >
            {categories.map((cat) => {
              const checked = selectedIds.has(cat.id);
              return (
                <label
                  key={cat.id}
                  className="card card-interactive"
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 12,
                    cursor: isBusy ? "not-allowed" : "pointer",
                    borderColor: checked
                      ? "var(--border-accent)"
                      : "var(--border-color)",
                    backgroundColor: checked
                      ? "var(--bg-card-hover)"
                      : "var(--bg-card)",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={isBusy}
                    onChange={() => toggleCategory(cat.id)}
                    style={{
                      marginTop: 4,
                      width: 16,
                      height: 16,
                      accentColor: "var(--accent-blue)",
                      cursor: "pointer",
                    }}
                  />
                  <div
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 10,
                      backgroundColor: checked
                        ? "var(--accent-blue-soft)"
                        : "var(--bg-subtle)",
                      color: checked
                        ? "var(--accent-blue)"
                        : "var(--text-secondary)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    {getCategoryIcon(cat.id)}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                      }}
                    >
                      <span
                        style={{
                          fontWeight: 600,
                          fontSize: 13.5,
                          color: "var(--text-primary)",
                        }}
                      >
                        {cat.name}
                      </span>
                      <span
                        style={{
                          fontWeight: 650,
                          fontSize: 13,
                          color:
                            cat.size_bytes > 0
                              ? "var(--text-primary)"
                              : "var(--text-muted)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {formatBytes(cat.size_bytes)}
                      </span>
                    </div>
                    <p
                      className="card-description"
                      style={{ marginTop: 4, lineHeight: 1.4 }}
                    >
                      {cat.description}
                    </p>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        marginTop: 8,
                      }}
                    >
                      {cat.recommended ? (
                        <span className="badge badge-emerald">
                          {tr("Recomendado", "Recommended")}
                        </span>
                      ) : (
                        <span className="badge badge-amber">
                          {tr("Opcional", "Optional")}
                        </span>
                      )}
                      <span
                        style={{ fontSize: 11.5, color: "var(--text-muted)" }}
                      >
                        {tr(
                          cat.file_count.toLocaleString("es-ES"),
                          cat.file_count.toLocaleString("en-US"),
                        )}{" "}
                        {cat.file_count === 1
                          ? tr("elemento", "item")
                          : tr("elementos", "items")}
                      </span>
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </>
      )}

      {/* Modal de confirmación */}
      {confirmOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(0, 0, 0, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 100,
            padding: 20,
          }}
        >
          <div
            className="card animate-fade-in"
            style={{
              maxWidth: 460,
              width: "100%",
              boxShadow: "var(--shadow-lg)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <AlertTriangle size={22} style={{ color: "var(--accent-amber)" }} />
              <h3
                style={{
                  margin: 0,
                  fontSize: 16.5,
                  fontWeight: 650,
                  color: "var(--text-primary)",
                }}
              >
                {tr("Confirmar limpieza", "Confirm cleanup")}
              </h3>
            </div>
            <p
              style={{
                fontSize: 13.5,
                color: "var(--text-secondary)",
                margin: "12px 0",
              }}
            >
              {tr("Se eliminarán de forma permanente los archivos de", "Files will be permanently deleted from")}{" "}
              <strong>{selectedCategories.length}</strong>{" "}
              {selectedCategories.length === 1
                ? tr("categoría", "category")
                : tr("categorías", "categories")}{" "}
              (<strong>{formatBytes(selectedBytes)}</strong>{" "}
              {tr("aproximados). Los archivos en uso por el sistema se omitirán automáticamente.", "approx.). Files in use by the system will be skipped automatically.")}
            </p>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 6,
                marginBottom: 18,
              }}
            >
              {selectedCategories.map((c) => (
                <span key={c.id} className="badge badge-blue">
                  {c.name}
                </span>
              ))}
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: 10,
              }}
            >
              <button
                className="btn btn-secondary"
                onClick={() => setConfirmOpen(false)}
              >
                {tr("Cancelar", "Cancel")}
              </button>
              <button className="btn btn-danger" onClick={handleConfirmClean}>
                <Trash2 size={15} />
                {tr("Sí, limpiar ahora", "Yes, clean now")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
