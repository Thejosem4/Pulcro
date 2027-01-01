import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { AppConfig, ThemeMode, ViewId } from "./types/ipc";
import { JobsProvider } from "./context/JobsContext";
import { DEFAULT_APP_LANGUAGE, I18nProvider } from "./i18n";
import JobsDrawer from "./components/JobsDrawer";
import Sidebar from "./components/Sidebar";
import Dashboard from "./views/Dashboard";
import Performance from "./views/Performance";
import Processes from "./views/Processes";
import Cleaner from "./views/Cleaner";
import Privacy from "./views/Privacy";
import Applications from "./views/Applications";
import Startup from "./views/Startup";
import Drivers from "./views/Drivers";
import Launcher from "./views/Launcher";
import LaunchpadOverlay from "./views/LaunchpadOverlay";
import Keyboard from "./views/Keyboard";
import Desktop from "./views/Desktop";
import Settings from "./views/Settings";
import About from "./views/About";

const DEFAULT_CONFIG: AppConfig = {
  theme: "system",
  language: DEFAULT_APP_LANGUAGE,
  accent_color: "#3b82f6",
  launcher_hook_enabled: false,
  fn_remap_enabled: false,
  launcher_columns: 6,
  launcher_rows: 4,
  launcher_icon_size: 48,
  hidden_apps: [],
  pinned_apps: [],
  launchpad_acrylic: true,
  show_filler_apps: false,
  launcher_layout: "grid",
  launcher_usage: {},
  keyboard_mappings: [],
};

function resolveTheme(mode: ThemeMode): "dark" | "light" {
  if (mode === "system") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }
  return mode;
}

function normalizeHexColor(hex?: string): string {
  if (!hex) return "#3b82f6";
  const cleaned = hex.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(cleaned)) {
    return cleaned.toLowerCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(cleaned)) {
    const r = cleaned[1];
    const g = cleaned[2];
    const b = cleaned[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return "#3b82f6";
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function shiftColor(hex: string, factor: number): string {
  const [r, g, b] = hexToRgb(hex);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const nr = clamp(r * factor);
  const ng = clamp(g * factor);
  const nb = clamp(b * factor);
  return `#${nr.toString(16).padStart(2, "0")}${ng.toString(16).padStart(2, "0")}${nb.toString(16).padStart(2, "0")}`;
}

function getReadableContrast(hex: string): "#0f172a" | "#ffffff" {
  const [r, g, b] = hexToRgb(hex);
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return lum > 0.42 ? "#0f172a" : "#ffffff";
}

function applyAccentVariables(rawHex: string | undefined, resolved: "dark" | "light") {
  const hex = normalizeHexColor(rawHex);
  const [r, g, b] = hexToRgb(hex);
  const isLight = resolved === "light";
  const hover = shiftColor(hex, isLight ? 0.84 : 0.88);
  const softAlpha = isLight ? 0.11 : 0.15;
  const borderAlpha = isLight ? 0.4 : 0.48;
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty("--accent-blue", hex);
  rootStyle.setProperty("--accent-blue-hover", hover);
  rootStyle.setProperty("--accent-blue-soft", `rgba(${r}, ${g}, ${b}, ${softAlpha})`);
  rootStyle.setProperty("--bg-active", `rgba(${r}, ${g}, ${b}, ${softAlpha})`);
  rootStyle.setProperty("--border-accent", `rgba(${r}, ${g}, ${b}, ${borderAlpha})`);
  rootStyle.setProperty("--accent-contrast", getReadableContrast(hex));
}

function getWindowLabel(): string {
  try {
    return getCurrentWebviewWindow().label;
  } catch {
    return "main";
  }
}

export default function App() {
  const [windowLabel] = useState<string>(getWindowLabel);
  const [activeView, setActiveView] = useState<ViewId>("dashboard");
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);

  useEffect(() => {
    invoke<AppConfig>("get_config")
      .then((cfg) => setConfig(cfg))
      .catch(() => {});

    // Sincronización en vivo entre ventana "main" y "launchpad"
    const unlistenUpdated = listen<AppConfig>("config-updated", (event) => {
      if (event.payload) {
        setConfig(event.payload);
      }
    });

    if (windowLabel === "launchpad") {
      document.documentElement.style.background = "transparent";
      document.body.style.background = "transparent";
      const unlistenCfg = listen("launchpad-opened", () => {
        invoke<AppConfig>("get_config")
          .then((cfg) => setConfig(cfg))
          .catch(() => {});
      });
      return () => {
        unlistenUpdated.then((u) => u());
        unlistenCfg.then((u) => u());
      };
    }

    invoke<boolean>("check_is_admin")
      .then((admin) => setIsAdmin(admin))
      .catch(() => {});

    const unlistenPromise = listen("open-launcher", () => {
      setActiveView("launcher");
    });

    return () => {
      unlistenUpdated.then((u) => u());
      unlistenPromise.then((u) => u());
    };
  }, [windowLabel]);

  useEffect(() => {
    const apply = () => {
      const resolved = resolveTheme(config.theme);
      document.documentElement.setAttribute("data-theme", resolved);
      applyAccentVariables(config.accent_color, resolved);
    };
    apply();

    if (config.theme === "system") {
      const media = window.matchMedia("(prefers-color-scheme: dark)");
      media.addEventListener("change", apply);
      return () => media.removeEventListener("change", apply);
    }
  }, [config.theme, config.accent_color]);

  const handleUpdateConfig = async (patch: Partial<AppConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
    try {
      const updated = await invoke<AppConfig>("patch_config", { patch });
      setConfig(updated);
    } catch {
      // Silencioso en modo navegador sin backend
    }
  };

  if (windowLabel === "launchpad") {
    return (
      <I18nProvider language={config.language}>
        <LaunchpadOverlay config={config} onUpdateConfig={handleUpdateConfig} />
      </I18nProvider>
    );
  }

  const renderView = () => {
    switch (activeView) {
      case "dashboard":
        return <Dashboard onNavigate={setActiveView} />;
      case "performance":
        return <Performance />;
      case "processes":
        return <Processes />;
      case "cleaner":
        return <Cleaner />;
      case "privacy":
        return <Privacy />;
      case "apps":
        return <Applications />;
      case "startup":
        return <Startup />;
      case "drivers":
        return <Drivers />;
      case "launcher":
        return (
          <Launcher config={config} onUpdateConfig={handleUpdateConfig} />
        );
      case "keyboard":
        return (
          <Keyboard config={config} onUpdateConfig={handleUpdateConfig} />
        );
      case "desktop":
        return <Desktop />;
      case "settings":
        return (
          <Settings
            config={config}
            isAdmin={isAdmin}
            onUpdateConfig={handleUpdateConfig}
          />
        );
      case "about":
        return <About isAdmin={isAdmin} />;
    }
  };

  return (
    <I18nProvider language={config.language}>
      <JobsProvider onNavigate={setActiveView}>
        <div className="app-shell">
          <Sidebar
            activeView={activeView}
            onSelect={setActiveView}
            isAdmin={isAdmin}
          />
          <main className="app-content">{renderView()}</main>
          <JobsDrawer />
        </div>
      </JobsProvider>
    </I18nProvider>
  );
}
