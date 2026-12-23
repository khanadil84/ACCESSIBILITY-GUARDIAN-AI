import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";
import {
  getBackendHealth,
  probeAuthentication,
  runScan,
  launchMission,
  fetchLastMission,
  setUnauthorizedHandler
} from "../services/api";
import type {
  ActivityEntry,
  AuthState,
  HealthSnapshot,
  MissionPhase,
  MissionResponse,
  ScanResponse
} from "../services/types";

export type PageId =
  | "mission"
  | "intelligence"
  | "agents"
  | "repair"
  | "recovery"
  | "verification"
  | "activity"
  | "settings";

interface MissionTiming {
  startedAt: string;
  endedAt?: string;
  durationMs?: number;
}

interface SessionValue {
  page: PageId;
  navigate: (page: PageId) => void;

  token: string;
  authState: AuthState;
  authMessage: string;
  authError: string;
  connect: (candidate: string) => Promise<boolean>;
  disconnect: () => void;

  health: HealthSnapshot;
  refreshHealth: () => Promise<void>;
  healthPollMs: number;
  setHealthPollMs: (value: number) => void;

  targetUrl: string;
  setTargetUrl: (value: string) => void;

  scan: ScanResponse | null;
  scanBusy: boolean;
  scanError: string;
  executeScan: (url: string) => Promise<void>;

  mission: MissionResponse | null;
  missionPhase: MissionPhase;
  missionError: string;
  missionTiming: MissionTiming | null;
  executeMission: (url: string) => Promise<void>;

  activity: ActivityEntry[];
  recordActivity: (entry: Omit<ActivityEntry, "id" | "timestamp">) => void;
  clearActivity: () => void;

  requestTimeoutMs: number;
  setRequestTimeoutMs: (value: number) => void;

  resetSession: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

let activitySequence = 0;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [page, setPage] = useState<PageId>("mission");
  const [token, setToken] = useState("");
  const [authState, setAuthState] = useState<AuthState>("disconnected");
  const [authMessage, setAuthMessage] = useState("");
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [health, setHealth] = useState<HealthSnapshot>({ state: "checking" });
  const [healthPollMs, setHealthPollMs] = useState(15000);
  const [targetUrl, setTargetUrl] = useState("http://127.0.0.1:4173/");
  const [scan, setScan] = useState<ScanResponse | null>(null);
  const [scanBusy, setScanBusy] = useState(false);
  const [scanError, setScanError] = useState("");
  const [mission, setMission] = useState<MissionResponse | null>(null);
  const [missionPhase, setMissionPhase] = useState<MissionPhase>("idle");
  const [missionError, setMissionError] = useState("");
  const [missionTiming, setMissionTiming] = useState<MissionTiming | null>(null);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [requestTimeoutMs, setRequestTimeoutMs] = useState(300000);

  const tokenRef = useRef("");
  tokenRef.current = token;
  const authStateRef = useRef<AuthState>("disconnected");
  authStateRef.current = authState;
  const missionRef = useRef<MissionResponse | null>(null);
  missionRef.current = mission;

  const recordActivity = useCallback((entry: Omit<ActivityEntry, "id" | "timestamp">) => {
    activitySequence += 1;
    const record: ActivityEntry = {
      ...entry,
      id: `activity-${Date.now()}-${activitySequence}`,
      timestamp: new Date().toISOString()
    };
    setActivity(previous => [record, ...previous].slice(0, 60));
  }, []);

  /**
   * Reads the last completed mission back from the backend's durable checkpoint.
   * Runs right after a successful connect so a page refresh does not lose the
   * mission, its scan, the detective findings or the engineer proposals.
   * Read-only: it never launches, resumes or writes anything.
   */
  const restoreMission = useCallback(async (activeToken: string): Promise<boolean> => {
    if (missionRef.current) return false;
    try {
      const restored = await fetchLastMission(activeToken, Math.min(requestTimeoutMs, 15000));
      if (!restored.restored || !restored.result || !restored.missionId || !restored.workflowRunId) {
        return false;
      }
      if (missionRef.current) return false;

      const response: MissionResponse = {
        success: restored.success,
        missionId: restored.missionId,
        workflowRunId: restored.workflowRunId,
        status: restored.status ?? "succeeded",
        result: restored.result
      };

      setMission(response);
      setMissionPhase(
        response.status === "succeeded" ? "succeeded" : response.status === "waiting" ? "waiting" : "failed"
      );
      if (restored.scan) setScan(restored.scan);
      if (restored.targetUrl) setTargetUrl(restored.targetUrl);

      const durationMs = Date.parse(response.result.endedAt) - Date.parse(response.result.startedAt);
      setMissionTiming({
        startedAt: response.result.startedAt,
        endedAt: response.result.endedAt,
        ...(Number.isFinite(durationMs) && durationMs >= 0 ? { durationMs } : {})
      });

      const counts = restored.counts;
      recordActivity({
        operation: "Mission restore",
        targetUrl: restored.targetUrl,
        missionId: response.missionId,
        workflowRunId: response.workflowRunId,
        scanId: restored.scan?.report?.scanId,
        outcome: "info",
        summary: `Restored the last completed mission from the durable checkpoint: ${counts?.findings ?? "?"} finding(s), ${counts?.proposals ?? "?"} repair proposal(s), ${counts?.violations ?? "?"} violation rule(s).`,
        payload: restored
      });
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Mission restore failed.";
      recordActivity({
        operation: "Mission restore",
        outcome: "error",
        summary: "The last completed mission could not be restored from the backend.",
        error: message,
        payload: { error: message }
      });
      return false;
    }
  }, [recordActivity, requestTimeoutMs]);

  const refreshHealth = useCallback(async () => {
    try {
      const response = await getBackendHealth();
      setHealth({
        state: response.status === "healthy" ? "online" : "offline",
        checkedAt: new Date().toISOString(),
        project: response.project
      });
    } catch (error) {
      setHealth({
        state: "offline",
        checkedAt: new Date().toISOString(),
        error: error instanceof Error ? error.message : "Health check failed"
      });
    }
  }, []);

  useEffect(() => {
    void refreshHealth();
    const interval = window.setInterval(() => void refreshHealth(), healthPollMs);
    return () => window.clearInterval(interval);
  }, [refreshHealth, healthPollMs]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (authStateRef.current !== "connected") return;
      setToken("");
      setAuthState("disconnected");
      setAuthMessage("The backend rejected the stored operator token. It has been cleared from this tab.");
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const connect = useCallback(async (candidate: string) => {
    const trimmed = candidate.trim();
    if (!trimmed) {
      setAuthError("Enter the operator Bearer token issued by the backend.");
      return false;
    }
    setAuthBusy(true);
    setAuthState("connecting");
    setAuthError("");
    setAuthMessage("");
    try {
      await probeAuthentication(trimmed);
      setToken(trimmed);
      setAuthState("connected");
      recordActivity({
        operation: "Operator authentication",
        outcome: "success",
        summary: "Bearer token accepted by the protected API.",
        payload: { status: "authenticated" }
      });
      const restored = await restoreMission(trimmed);
      setAuthMessage(
        restored
          ? "Operator token verified for this tab session. The last completed mission was restored from the durable checkpoint."
          : "Operator token verified against the protected API for this tab session."
      );

      return true;
    } catch (error) {
      setAuthState("disconnected");
      setToken("");
      const message = error instanceof Error ? error.message : "Authentication failed.";
      setAuthError(message);
      recordActivity({
        operation: "Operator authentication",
        outcome: "error",
        summary: "Credential probe rejected.",
        error: message,
        payload: { status: "rejected" }
      });
      return false;
    } finally {
      setAuthBusy(false);
    }
  }, [recordActivity, restoreMission]);

  const disconnect = useCallback(() => {
    setToken("");
    setAuthState("disconnected");
    setAuthMessage("Operator token cleared from dashboard memory. Nothing was persisted.");
    setAuthError("");
  }, []);

  const executeScan = useCallback(async (url: string) => {
    const activeToken = tokenRef.current;
    setScanBusy(true);
    setScanError("");
    try {
      const response = await runScan(url, activeToken, requestTimeoutMs);
      setScan(response);
      recordActivity({
        operation: "Accessibility scan",
        targetUrl: url,
        scanId: response.report?.scanId,
        outcome: "success",
        summary: `Axe scan returned ${response.report?.summary?.violations ?? "?"} violation rule(s), ${response.report?.summary?.passes ?? "?"} passing check(s).`,
        payload: response
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Scan failed.";
      setScanError(message);
      recordActivity({
        operation: "Accessibility scan",
        targetUrl: url,
        outcome: "error",
        summary: "Scan request failed.",
        error: message,
        payload: { error: message }
      });
    } finally {
      setScanBusy(false);
    }
  }, [recordActivity, requestTimeoutMs]);

  const executeMission = useCallback(async (url: string) => {
    const activeToken = tokenRef.current;
    const startedAt = new Date().toISOString();
    const mark = performance.now();
    setMissionPhase("submitting");
    setMissionError("");
    setMissionTiming({ startedAt });
    try {
      const response = await launchMission(url, activeToken, requestTimeoutMs);
      const endedAt = new Date().toISOString();
      setMission(response);
      setMissionPhase(
        response.status === "succeeded" ? "succeeded" : response.status === "waiting" ? "waiting" : "failed"
      );
      setMissionTiming({ startedAt, endedAt, durationMs: Math.round(performance.now() - mark) });
      recordActivity({
        operation: "Omega mission",
        targetUrl: url,
        missionId: response.missionId,
        workflowRunId: response.workflowRunId,
        outcome: response.success ? "success" : "error",
        summary: `Workflow ${response.status} with ${response.result?.steps?.length ?? 0} recorded step(s).`,
        payload: response
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Mission failed.";
      const endedAt = new Date().toISOString();
      setMissionError(message);
      setMissionPhase("failed");
      setMissionTiming({ startedAt, endedAt, durationMs: Math.round(performance.now() - mark) });
      recordActivity({
        operation: "Omega mission",
        targetUrl: url,
        outcome: "error",
        summary: "Mission request failed before a workflow result was returned.",
        error: message,
        payload: { error: message }
      });
    }
  }, [recordActivity, requestTimeoutMs]);

  const clearActivity = useCallback(() => setActivity([]), []);

  const resetSession = useCallback(() => {
    setToken("");
    setAuthState("disconnected");
    setAuthMessage("Session state cleared.");
    setAuthError("");
    setScan(null);
    setScanError("");
    setMission(null);
    setMissionError("");
    setMissionPhase("idle");
    setMissionTiming(null);
    setActivity([]);
  }, []);

  const navigate = useCallback((next: PageId) => {
    setPage(next);
    window.scrollTo({ top: 0, behavior: "auto" });
  }, []);

  const value = useMemo<SessionValue>(() => ({
    page,
    navigate,
    token,
    authState,
    authMessage,
    authError,
    connect,
    disconnect,
    health,
    refreshHealth,
    healthPollMs,
    setHealthPollMs,
    targetUrl,
    setTargetUrl,
    scan,
    scanBusy,
    scanError,
    executeScan,
    mission,
    missionPhase,
    missionError,
    missionTiming,
    executeMission,
    activity,
    recordActivity,
    clearActivity,
    requestTimeoutMs,
    setRequestTimeoutMs,
    resetSession
  }), [
    page, navigate, token, authState, authMessage, authError, connect, disconnect, health, refreshHealth,
    healthPollMs, setHealthPollMs, targetUrl, scan, scanBusy, scanError, executeScan, mission, missionPhase, missionError,
    missionTiming, executeMission, activity, recordActivity, clearActivity, requestTimeoutMs, resetSession
  ]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const context = useContext(SessionContext);
  if (!context) throw new Error("useSession must be used inside a SessionProvider.");
  return context;
}
