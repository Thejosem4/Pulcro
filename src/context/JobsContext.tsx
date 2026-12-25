import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  DevManagerStatus,
  DevPackageUpdate,
  JobItem,
  JobsSnapshot,
  StoreScanResult,
  ViewId,
  WingetScanResult,
} from "../types/ipc";

interface JobsContextValue {
  snapshot: JobsSnapshot;
  drawerExpanded: boolean;
  setDrawerExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  quitModalOpen: boolean;
  setQuitModalOpen: (open: boolean) => void;
  wingetResult: WingetScanResult | null;
  setWingetResult: React.Dispatch<React.SetStateAction<WingetScanResult | null>>;
  devManagers: DevManagerStatus[] | null;
  setDevManagers: React.Dispatch<React.SetStateAction<DevManagerStatus[] | null>>;
  devUpdates: Record<string, DevPackageUpdate[]>;
  setDevUpdates: React.Dispatch<React.SetStateAction<Record<string, DevPackageUpdate[]>>>;
  storeResult: StoreScanResult | null;
  setStoreResult: React.Dispatch<React.SetStateAction<StoreScanResult | null>>;
  refreshSnapshot: () => Promise<void>;
  cancelJob: (jobId: string) => Promise<void>;
  cancelAllJobs: () => Promise<void>;
  clearFinishedJobs: () => Promise<void>;
  forceQuitWithCancel: () => Promise<void>;
  navigateToJobSource: (job: JobItem) => void;
}

const EMPTY_SNAPSHOT: JobsSnapshot = {
  jobs: [],
  active_count: 0,
  queued_count: 0,
  completed_count: 0,
};

const JobsContext = createContext<JobsContextValue | null>(null);

export function JobsProvider({
  onNavigate,
  children,
}: {
  onNavigate: (view: ViewId) => void;
  children: React.ReactNode;
}) {
  const [snapshot, setSnapshot] = useState<JobsSnapshot>(EMPTY_SNAPSHOT);
  const [drawerExpanded, setDrawerExpanded] = useState(false);
  const [quitModalOpen, setQuitModalOpen] = useState(false);
  const [wingetResult, setWingetResult] = useState<WingetScanResult | null>(null);
  const [devManagers, setDevManagers] = useState<DevManagerStatus[] | null>(null);
  const [devUpdates, setDevUpdates] = useState<Record<string, DevPackageUpdate[]>>({});
  const [storeResult, setStoreResult] = useState<StoreScanResult | null>(null);

  const refreshSnapshot = useCallback(async () => {
    try {
      const s = await invoke<JobsSnapshot>("get_jobs_snapshot");
      setSnapshot(s);
    } catch {
      // Silencioso sin backend
    }
  }, []);

  useEffect(() => {
    void refreshSnapshot();

    const unlistenJobs = listen<JobsSnapshot>("jobs-updated", (event) => {
      setSnapshot(event.payload);
    });

    const unlistenLine = listen<{ id: string; line: string }>(
      "job-progress-line",
      (event) => {
        const { id, line } = event.payload;
        setSnapshot((prev) => ({
          ...prev,
          jobs: prev.jobs.map((j) =>
            j.id === id && j.status === "running" ? { ...j, detail: line } : j,
          ),
        }));
      },
    );

    const unlistenQuit = listen("confirm-quit-with-jobs", () => {
      setQuitModalOpen(true);
    });

    const onVisibility = () => {
      if (!document.hidden) {
        void refreshSnapshot();
      }
    };
    window.addEventListener("focus", onVisibility);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      unlistenJobs.then((u) => u());
      unlistenLine.then((u) => u());
      unlistenQuit.then((u) => u());
      window.removeEventListener("focus", onVisibility);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refreshSnapshot]);

  const cancelJob = useCallback(async (jobId: string) => {
    await invoke("cancel_job", { jobId });
  }, []);

  const cancelAllJobs = useCallback(async () => {
    await invoke("cancel_all_jobs");
  }, []);

  const clearFinishedJobs = useCallback(async () => {
    await invoke("clear_finished_jobs");
  }, []);

  const forceQuitWithCancel = useCallback(async () => {
    await invoke("force_quit_app");
  }, []);

  const navigateToJobSource = useCallback(
    (job: JobItem) => {
      if (
        job.kind === "winget_upgrade" ||
        job.kind === "dev_upgrade" ||
        job.kind === "app_uninstall"
      ) {
        onNavigate("apps");
      } else {
        onNavigate("drivers");
      }
    },
    [onNavigate],
  );

  return (
    <JobsContext.Provider
      value={{
        snapshot,
        drawerExpanded,
        setDrawerExpanded,
        quitModalOpen,
        setQuitModalOpen,
        wingetResult,
        setWingetResult,
        devManagers,
        setDevManagers,
        devUpdates,
        setDevUpdates,
        storeResult,
        setStoreResult,
        refreshSnapshot,
        cancelJob,
        cancelAllJobs,
        clearFinishedJobs,
        forceQuitWithCancel,
        navigateToJobSource,
      }}
    >
      {children}
    </JobsContext.Provider>
  );
}

export function useJobs() {
  const ctx = useContext(JobsContext);
  if (!ctx) {
    throw new Error("useJobs debe usarse dentro de JobsProvider");
  }
  return ctx;
}
