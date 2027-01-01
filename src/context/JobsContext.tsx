import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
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
  const pendingLinesRef = useRef<Map<string, string>>(new Map());
  const flushTimerRef = useRef<number | null>(null);

  const flushPendingLines = useCallback((baseSnapshot?: JobsSnapshot) => {
    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }

    const pending = pendingLinesRef.current;
    if (pending.size === 0) {
      if (baseSnapshot) {
        setSnapshot(baseSnapshot);
      }
      return;
    }

    const entries = new Map(pending);
    pending.clear();

    const mergeLines = (prev: JobsSnapshot): JobsSnapshot => {
      let changed = false;
      const jobs = prev.jobs.map((j) => {
        const line = entries.get(j.id);
        if (line !== undefined && j.status === "running" && j.detail !== line) {
          changed = true;
          return { ...j, detail: line };
        }
        return j;
      });
      return changed ? { ...prev, jobs } : prev;
    };

    if (baseSnapshot) {
      setSnapshot(mergeLines(baseSnapshot));
    } else {
      setSnapshot(mergeLines);
    }
  }, []);

  const refreshSnapshot = useCallback(async () => {
    try {
      const s = await invoke<JobsSnapshot>("get_jobs_snapshot");
      flushPendingLines(s);
    } catch {
      // Silencioso sin backend
    }
  }, [flushPendingLines]);

  useEffect(() => {
    void refreshSnapshot();

    const unlistenJobs = listen<JobsSnapshot>("jobs-updated", (event) => {
      flushPendingLines(event.payload);
    });

    const unlistenLine = listen<{ id: string; line: string }>(
      "job-progress-line",
      (event) => {
        const { id, line } = event.payload;
        pendingLinesRef.current.set(id, line);
        if (flushTimerRef.current === null) {
          flushTimerRef.current = window.setTimeout(() => {
            flushTimerRef.current = null;
            flushPendingLines();
          }, 250);
        }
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
      if (flushTimerRef.current !== null) {
        window.clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
      pendingLinesRef.current.clear();
      unlistenJobs.then((u) => u());
      unlistenLine.then((u) => u());
      unlistenQuit.then((u) => u());
      window.removeEventListener("focus", onVisibility);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refreshSnapshot, flushPendingLines]);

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

  const contextValue = useMemo<JobsContextValue>(
    () => ({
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
    }),
    [
      snapshot,
      drawerExpanded,
      quitModalOpen,
      wingetResult,
      devManagers,
      devUpdates,
      storeResult,
      refreshSnapshot,
      cancelJob,
      cancelAllJobs,
      clearFinishedJobs,
      forceQuitWithCancel,
      navigateToJobSource,
    ],
  );

  return (
    <JobsContext.Provider value={contextValue}>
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
