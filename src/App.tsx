import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { AppConfig, ThemeMode, ViewId } from "./types/ipc";
import { JobsProvider } from "./context/JobsContext";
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
      document.documentElement.setAttribute(
        "data-theme",
        resolveTheme(config.theme),
      );
    };
    apply();

    if (config.theme === "system") {
      const media = window.matchMedia("(prefers-color-scheme: dark)");
      media.addEventListener("change", apply);
      return () => media.removeEventListener("change", apply);
    }
  }, [config.theme]);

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
      <LaunchpadOverlay config={config} onUpdateConfig={handleUpdateConfig} />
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
  );
}
