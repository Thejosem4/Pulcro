import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { AppConfig, ThemeMode, ViewId } from "./types/ipc";
import Sidebar from "./components/Sidebar";
import Dashboard from "./views/Dashboard";
import Performance from "./views/Performance";
import Processes from "./views/Processes";
import Cleaner from "./views/Cleaner";
import Privacy from "./views/Privacy";
import Applications from "./views/Applications";
import Startup from "./views/Startup";
import Launcher from "./views/Launcher";
import Keyboard from "./views/Keyboard";
import Settings from "./views/Settings";
import About from "./views/About";

const DEFAULT_CONFIG: AppConfig = {
  theme: "system",
  launcher_hook_enabled: false,
  fn_remap_enabled: false,
  launcher_columns: 6,
  launcher_rows: 4,
  launcher_icon_size: 64,
  hidden_apps: [],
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

export default function App() {
  const [activeView, setActiveView] = useState<ViewId>("dashboard");
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);

  useEffect(() => {
    invoke<AppConfig>("get_config")
      .then((cfg) => setConfig(cfg))
      .catch(() => {});

    invoke<boolean>("check_is_admin")
      .then((admin) => setIsAdmin(admin))
      .catch(() => {});

    const unlistenPromise = listen("open-launcher", () => {
      setActiveView("launcher");
    });

    return () => {
      unlistenPromise.then((u) => u());
    };
  }, []);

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
    const next = { ...config, ...patch };
    setConfig(next);
    try {
      await invoke("save_config", { config: next });
    } catch {
      // Silencioso en modo navegador sin backend
    }
  };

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
      case "launcher":
        return (
          <Launcher config={config} onUpdateConfig={handleUpdateConfig} />
        );
      case "keyboard":
        return (
          <Keyboard config={config} onUpdateConfig={handleUpdateConfig} />
        );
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
    <div className="app-shell">
      <Sidebar activeView={activeView} onSelect={setActiveView} />
      <main className="app-content">{renderView()}</main>
    </div>
  );
}
