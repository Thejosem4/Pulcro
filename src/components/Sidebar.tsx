import React, { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Home,
  Activity,
  Cpu,
  Trash2,
  ShieldCheck,
  ShieldAlert,
  Package,
  Rocket,
  LayoutGrid,
  Keyboard,
  HardDrive,
  Monitor,
  Settings,
  Info,
  Sparkles,
  Lock,
  type LucideIcon,
} from "lucide-react";
import type { ViewId } from "../types/ipc";

interface SidebarProps {
  activeView: ViewId;
  onSelect: (view: ViewId) => void;
  isAdmin?: boolean;
}

interface NavItem {
  id: ViewId;
  label: string;
  icon: LucideIcon;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

const SECTIONS: NavSection[] = [
  {
    title: "General",
    items: [
      { id: "dashboard", label: "Inicio", icon: Home },
      { id: "performance", label: "Rendimiento", icon: Activity },
      { id: "processes", label: "Procesos", icon: Cpu },
    ],
  },
  {
    title: "Mantenimiento",
    items: [
      { id: "cleaner", label: "Limpieza", icon: Trash2 },
      { id: "privacy", label: "Privacidad", icon: ShieldCheck },
      { id: "apps", label: "Aplicaciones", icon: Package },
      { id: "startup", label: "Arranque", icon: Rocket },
      { id: "drivers", label: "Controladores", icon: HardDrive },
    ],
  },
  {
    title: "Personalización",
    items: [
      { id: "launcher", label: "Lanzador", icon: LayoutGrid },
      { id: "keyboard", label: "Teclado", icon: Keyboard },
      { id: "desktop", label: "Escritorio", icon: Monitor },
    ],
  },
];

const FOOTER_ITEMS: NavItem[] = [
  { id: "settings", label: "Ajustes", icon: Settings },
  { id: "about", label: "Acerca de", icon: Info },
];

export default function Sidebar({
  activeView,
  onSelect,
  isAdmin = true,
}: SidebarProps) {
  const [elevating, setElevating] = useState(false);

  const handleElevate = async () => {
    setElevating(true);
    try {
      await invoke("elevate_self");
    } catch {
      setElevating(false);
    }
  };

  return (
    <aside className="sidebar" aria-label="Navegación principal">
      {/* Marca */}
      <div className="flex items-center gap-2.5 px-2.5 pt-1 pb-3">
        <div
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
          style={{
            background: "linear-gradient(135deg, var(--accent-blue), var(--accent-emerald))",
            color: "#ffffff",
            boxShadow: "var(--shadow-sm)",
          }}
        >
          <Sparkles size={16} strokeWidth={2.2} />
        </div>
        <div className="min-w-0 leading-tight">
          <div
            className="truncate text-sm font-semibold tracking-tight"
            style={{ color: "var(--text-primary)" }}
          >
            Pulcro Suite
          </div>
          <div
            className="truncate text-[11px]"
            style={{ color: "var(--text-muted)" }}
          >
            Optimización para Windows
          </div>
        </div>
      </div>

      {/* Distintivo de privacidad */}
      <div className="px-2 pb-2">
        <div
          className="badge badge-emerald w-full justify-center"
          style={{ fontSize: "11px", padding: "4px 8px" }}
        >
          <Lock size={11} strokeWidth={2.4} />
          <span>Sin telemetría · 100% local</span>
        </div>

        {!isAdmin && (
          <button
            type="button"
            onClick={handleElevate}
            disabled={elevating}
            className="mt-2 w-full flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer"
            style={{
              backgroundColor: "var(--accent-amber-soft)",
              color: "var(--accent-amber)",
              border: "1px solid rgba(245, 158, 11, 0.35)",
            }}
            title="Relanzar Pulcro Suite con privilegios de Administrador (UAC)"
          >
            <ShieldAlert size={12} />
            <span>
              {elevating ? "Solicitando UAC..." : "Elevar a Administrador"}
            </span>
          </button>
        )}
      </div>

      {/* Secciones principales */}
      <nav className="flex-1 space-y-1 pt-1">
        {SECTIONS.map((section) => (
          <div key={section.title}>
            <div className="sidebar-section-label">{section.title}</div>
            <div className="space-y-0.5">
              {section.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`sidebar-item${isActive ? " active" : ""}`}
                    aria-current={isActive ? "page" : undefined}
                    onClick={() => onSelect(item.id)}
                  >
                    <Icon size={16} strokeWidth={isActive ? 2.2 : 1.9} />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Pie de navegación */}
      <div
        className="mt-3 space-y-0.5 pt-2.5"
        style={{ borderTop: "1px solid var(--border-color)" }}
      >
        {FOOTER_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`sidebar-item${isActive ? " active" : ""}`}
              aria-current={isActive ? "page" : undefined}
              onClick={() => onSelect(item.id)}
            >
              <Icon size={16} strokeWidth={isActive ? 2.2 : 1.9} />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>
    </aside>
  );
}
