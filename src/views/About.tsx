import React from "react";
import {
  Sparkles,
  Lock,
  Cpu,
  Layers,
  ShieldCheck,
  ShieldAlert,
  Activity,
  Trash2,
  Package,
  Rocket,
  LayoutGrid,
  Keyboard,
  HardDrive,
  Monitor,
} from "lucide-react";
import { useI18n } from "../i18n";

interface AboutProps {
  isAdmin: boolean;
}

const STACK_ITEMS = [
  { labelEs: "Núcleo nativo", labelEn: "Native core", valueEs: "Tauri v2 + Rust", valueEn: "Tauri v2 + Rust" },
  { labelEs: "Motor de interfaz", labelEn: "UI engine", valueEs: "Microsoft Edge WebView2", valueEn: "Microsoft Edge WebView2" },
  { labelEs: "Frontend", labelEn: "Frontend", valueEs: "React 18 + TypeScript + Vite", valueEn: "React 18 + TypeScript + Vite" },
  { labelEs: "Estilos e iconos", labelEn: "Styles & icons", valueEs: "Tailwind CSS v4 + Lucide React", valueEn: "Tailwind CSS v4 + Lucide React" },
  { labelEs: "Integración SO", labelEn: "OS integration", valueEs: "Win32 API + Registro + Servicios", valueEn: "Win32 API + Registry + Services" },
  { labelEs: "Almacenamiento", labelEn: "Storage", valueEs: "%APPDATA%\\Pulcro\\config.json", valueEn: "%APPDATA%\\Pulcro\\config.json" },
];

const MODULES = [
  {
    nameEs: "Inicio y Rendimiento",
    nameEn: "Home & Performance",
    descEs: "Métricas de CPU, RAM, disco y red con polling dinámico (0% CPU minimizado).",
    descEn: "CPU, RAM, disk, and network metrics with dynamic polling (0% CPU when minimized).",
    icon: Activity,
    color: "var(--accent-blue)",
    soft: "var(--accent-blue-soft)",
  },
  {
    nameEs: "Procesos",
    nameEn: "Processes",
    descEs: "Listado optimizado a 0.5 Hz con inspección de memoria, hilos y control básico.",
    descEn: "Optimized 0.5 Hz listing with memory, thread inspection, and basic control.",
    icon: Cpu,
    color: "var(--accent-violet)",
    soft: "var(--accent-violet-soft)",
  },
  {
    nameEs: "Limpieza",
    nameEn: "Cleaner",
    descEs: "Eliminación segura de temporales, cachés de navegador y residuos obsoletos.",
    descEn: "Safe removal of temp files, browser caches, and obsolete leftovers.",
    icon: Trash2,
    color: "var(--accent-emerald)",
    soft: "var(--accent-emerald-soft)",
  },
  {
    nameEs: "Privacidad",
    nameEn: "Privacy",
    descEs: "Ajustes transparentes de telemetría de Windows mediante registro y servicios.",
    descEn: "Transparent Windows telemetry tweaks via registry and services.",
    icon: ShieldCheck,
    color: "var(--accent-emerald)",
    soft: "var(--accent-emerald-soft)",
  },
  {
    nameEs: "Aplicaciones y Actualizaciones",
    nameEn: "Applications & Updates",
    descEs: "Inventario Win32/UWP, escáner de restos y actualizador bajo demanda con WinGet, pip, npm, Scoop y Chocolatey.",
    descEn: "Win32/UWP inventory, leftover scanner, and on-demand updater with WinGet, pip, npm, Scoop, and Chocolatey.",
    icon: Package,
    color: "var(--accent-amber)",
    soft: "var(--accent-amber-soft)",
  },
  {
    nameEs: "Arranque",
    nameEn: "Startup",
    descEs: "Control de elementos de inicio automático y evaluación de su impacto.",
    descEn: "Control of autostart entries and impact assessment.",
    icon: Rocket,
    color: "var(--accent-blue)",
    soft: "var(--accent-blue-soft)",
  },
  {
    nameEs: "Controladores y Respaldo",
    nameEn: "Drivers & Backup",
    descEs: "Inventario CIM/WMI, copia de seguridad y restauración con pnputil, y actualizaciones firmadas vía Windows Update.",
    descEn: "CIM/WMI inventory, pnputil backup and restore, and signed updates via Windows Update.",
    icon: HardDrive,
    color: "var(--accent-emerald)",
    soft: "var(--accent-emerald-soft)",
  },
  {
    nameEs: "Lanzador (Launchpad)",
    nameEn: "Launcher (Launchpad)",
    descEs: "Reemplazo flotante acrílico de Inicio con iconos limpios, búsqueda instantánea, apps fijadas y acciones de energía.",
    descEn: "Floating acrylic Start replacement with crisp icons, instant search, pinned apps, and power actions.",
    icon: LayoutGrid,
    color: "var(--accent-violet)",
    soft: "var(--accent-violet-soft)",
  },
  {
    nameEs: "Teclado",
    nameEn: "Keyboard",
    descEs: "Remapeo multimedia de teclas F1–F12 ejecutado en hilo dedicado WH_KEYBOARD_LL.",
    descEn: "Media remapping for F1–F12 keys running on a dedicated WH_KEYBOARD_LL thread.",
    icon: Keyboard,
    color: "var(--accent-amber)",
    soft: "var(--accent-amber-soft)",
  },
  {
    nameEs: "Escritorio y Barra de Tareas",
    nameEn: "Desktop & Taskbar",
    descEs: "Personalización nativa de iconos, barra de tareas, tema y transparencia con respaldo automático de Windows.",
    descEn: "Native customization of icons, taskbar, theme, and transparency with automatic Windows backup.",
    icon: Monitor,
    color: "var(--accent-blue)",
    soft: "var(--accent-blue-soft)",
  },
];

export default function About({ isAdmin }: AboutProps) {
  const { tr } = useI18n();
  return (
    <div className="animate-fade-in mx-auto max-w-4xl space-y-5">
      <div className="view-header">
        <div>
          <h1 className="view-title">{tr("Acerca de Pulcro Suite", "About Pulcro Suite")}</h1>
          <p className="view-subtitle">
            {tr(
              "Información de versión, arquitectura técnica y compromiso de privacidad.",
              "Version info, technical architecture, and privacy commitment.",
            )}
          </p>
        </div>
        <span className="badge badge-blue">{tr("Versión 1.1.0", "Version 1.1.0")}</span>
      </div>

      {/* Hero */}
      <section className="card">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl"
              style={{
                background:
                  "linear-gradient(135deg, var(--accent-blue), var(--accent-emerald))",
                color: "#ffffff",
                boxShadow: "var(--shadow-md)",
              }}
            >
              <Sparkles size={26} strokeWidth={2.2} />
            </div>
            <div>
              <h2
                className="text-lg font-semibold tracking-tight"
                style={{ color: "var(--text-primary)", margin: 0 }}
              >
                {tr("Pulcro Suite para Windows", "Pulcro Suite for Windows")}
              </h2>
              <p
                className="mt-0.5 text-sm"
                style={{ color: "var(--text-secondary)", margin: "2px 0 8px" }}
              >
                {tr(
                  "Suite ligera de monitorización, limpieza, privacidad y personalización construida con Tauri v2 + Rust + WebView2.",
                  "Lightweight monitoring, cleaning, privacy, and customization suite built with Tauri v2 + Rust + WebView2.",
                )}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <span className="badge badge-emerald">
                  <Lock size={11} />
                  {tr("Sin telemetría · 100% local", "No telemetry · 100% local")}
                </span>
                <span
                  className={`badge ${
                    isAdmin ? "badge-emerald" : "badge-amber"
                  }`}
                >
                  {isAdmin ? (
                    <ShieldCheck size={11} />
                  ) : (
                    <ShieldAlert size={11} />
                  )}
                  {isAdmin
                    ? tr("Sesión elevada (Admin)", "Elevated session (Admin)")
                    : tr("Sesión estándar", "Standard session")}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Garantía de privacidad */}
      <section
        className="card"
        style={{
          borderColor: "var(--accent-emerald)",
          backgroundColor: "var(--accent-emerald-soft)",
        }}
      >
        <div className="flex items-start gap-3">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
            style={{
              backgroundColor: "var(--accent-emerald)",
              color: "#ffffff",
            }}
          >
            <Lock size={18} />
          </div>
          <div className="space-y-1">
            <h2
              className="text-sm font-semibold"
              style={{ color: "var(--text-primary)", margin: 0 }}
            >
              {tr(
                "Garantía de cero telemetría y ejecución local",
                "Zero telemetry and local execution guarantee",
              )}
            </h2>
            <p
              className="text-xs leading-relaxed"
              style={{ color: "var(--text-secondary)", margin: 0 }}
            >
              {tr(
                "Pulcro Suite no contiene rastreadores, analíticas ni conexiones salientes en segundo plano. Todas las métricas se leen localmente desde el sistema operativo y toda la configuración se guarda en tu propio equipo. Al minimizarse a la bandeja del sistema, el polling de telemetría se detiene por completo (0% CPU).",
                "Pulcro Suite contains no trackers, analytics, or background outbound connections. All metrics are read locally from the operating system and all settings are stored on your device. When minimized to the system tray, telemetry polling stops completely (0% CPU).",
              )}
            </p>
          </div>
        </div>
      </section>

      {/* Arquitectura y stack */}
      <section className="card space-y-3">
        <div className="flex items-center gap-2">
          <Layers size={16} style={{ color: "var(--accent-blue)" }} />
          <h2 className="card-title" style={{ margin: 0 }}>
            {tr("Arquitectura y stack tecnológico", "Architecture & tech stack")}
          </h2>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {STACK_ITEMS.map((item) => (
            <div
              key={item.labelEs}
              className="rounded-xl border px-3.5 py-2.5"
              style={{
                backgroundColor: "var(--bg-subtle)",
                borderColor: "var(--border-color)",
              }}
            >
              <div
                className="text-[11px] font-medium uppercase tracking-wide"
                style={{ color: "var(--text-muted)" }}
              >
                {tr(item.labelEs, item.labelEn)}
              </div>
              <div
                className="mt-0.5 text-sm font-semibold selectable"
                style={{ color: "var(--text-primary)" }}
              >
                {tr(item.valueEs, item.valueEn)}
              </div>
            </div>
          ))}
        </div>

        <div
          className="flex items-center gap-2 pt-1 text-xs"
          style={{ color: "var(--text-muted)" }}
        >
          <HardDrive size={13} />
          <span>
            {tr(
              "Objetivo de huella en reposo: ~25–45 MB de RAM y < 1% de CPU en segundo plano.",
              "Idle footprint target: ~25–45 MB RAM and < 1% CPU in the background.",
            )}
          </span>
        </div>
      </section>

      {/* Módulos incluidos */}
      <section className="card space-y-3">
        <h2 className="card-title" style={{ margin: 0 }}>
          {tr("Módulos incluidos", "Included modules")}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {MODULES.map((mod) => {
            const Icon = mod.icon;
            return (
              <div
                key={mod.nameEs}
                className="flex items-start gap-3 rounded-xl border p-3"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  borderColor: "var(--border-color)",
                }}
              >
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                  style={{
                    backgroundColor: mod.soft,
                    color: mod.color,
                  }}
                >
                  <Icon size={16} />
                </span>
                <div className="min-w-0">
                  <div
                    className="text-sm font-semibold"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {tr(mod.nameEs, mod.nameEn)}
                  </div>
                  <div
                    className="text-xs leading-snug"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {tr(mod.descEs, mod.descEn)}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
