import type {
  HealthResponse,
  LastMissionResponse,
  MissionResponse,
  RecoveryInspectResponse,
  RecoveryResumeResponse,
  RepairApprovalRequest,
  RepairApprovalResponse,
  ScanResponse,
  VerificationResponse
} from "./types";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "";

export type ApiFailureKind = "timeout" | "network" | "auth" | "server" | "client";

export interface ApiRequestOptions {
  method?: "GET" | "POST";
  token?: string;
  body?: unknown;
  timeoutMs?: number;
}

export class ApiRequestError extends Error {
  readonly status?: number;
  readonly kind: ApiFailureKind;

  constructor(message: string, kind: ApiFailureKind, status?: number) {
    super(message);
    this.name = "ApiRequestError";
    this.kind = kind;
    this.status = status;
  }
}

type UnauthorizedHandler = () => void;

let unauthorizedHandler: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

function failureMessage(payload: unknown, status: number): { message: string; kind: ApiFailureKind } {
  const record = payload !== null && typeof payload === "object" && !Array.isArray(payload)
    ? payload as Record<string, unknown>
    : null;
  const raw = typeof record?.error === "string"
    ? record.error
    : typeof record?.message === "string"
      ? record.message
      : "";

  if (status === 401) {
    return { message: raw || "Bearer authentication required. Reconnect the operator token.", kind: "auth" };
  }
  if (status === 400) {
    const details = record?.details;
    let detailText = "";
    if (details !== null && typeof details === "object" && !Array.isArray(details)) {
      const fields = details as Record<string, unknown>;
      const issues = Object.entries(fields)
        .flatMap(([key, value]) => Array.isArray(value) ? value.map(item => `${key}: ${String(item)}`) : [])
        .slice(0, 4);
      if (issues.length) detailText = ` ${issues.join(" · ")}`;
    }
    return { message: `${raw || `Request rejected (${status}).`}${detailText}`, kind: "client" };
  }
  return { message: raw || `Request failed (${status}).`, kind: status >= 500 ? "server" : "client" };
}

export async function apiRequest<T>(endpoint: string, options: ApiRequestOptions = {}): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), options.timeoutMs ?? 30000);
  const headers = new Headers();
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  if (options.token) headers.set("Authorization", `Bearer ${options.token}`);

  try {
    const response = await fetch(`${API_BASE}${endpoint}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal
    });
    const text = await response.text();
    let payload: unknown;
    try {
      payload = text ? JSON.parse(text) : {};
    } catch {
      payload = { error: text };
    }

    if (!response.ok) {
      const failure = failureMessage(payload, response.status);
      if (response.status === 401) unauthorizedHandler?.();
      throw new ApiRequestError(failure.message, failure.kind, response.status);
    }
    return payload as T;
  } catch (error) {
    if (error instanceof ApiRequestError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiRequestError(
        "Request timed out. The backend may still be processing; check mission or recovery state before retrying.",
        "timeout"
      );
    }
    throw new ApiRequestError(
      error instanceof Error && error.message ? error.message : "Network request failed. Verify the backend is running.",
      "network"
    );
  } finally {
    window.clearTimeout(timeout);
  }
}

export function getBackendHealth(timeoutMs = 8000): Promise<HealthResponse> {
  return apiRequest<HealthResponse>("/health", { timeoutMs });
}

export function runScan(url: string, token: string, timeoutMs: number): Promise<ScanResponse> {
  return apiRequest<ScanResponse>("/api/scan", { method: "POST", token, body: { url }, timeoutMs });
}

export function launchMission(url: string, token: string, timeoutMs: number): Promise<MissionResponse> {
  return apiRequest<MissionResponse>("/api/mission", { method: "POST", token, body: { url }, timeoutMs });
}

/**
 * Read-only: reads the last completed mission back from the backend's durable
 * checkpoint so a dashboard refresh does not lose the mission, scan, findings
 * or repair proposals. Never writes or resumes anything.
 */
export function fetchLastMission(token: string, timeoutMs = 15000): Promise<LastMissionResponse> {
  return apiRequest<LastMissionResponse>("/api/mission/last", { token, timeoutMs });
}

export function inspectRecovery(workflowRunId: string, token: string, timeoutMs = 30000): Promise<RecoveryInspectResponse> {
  return apiRequest<RecoveryInspectResponse>("/api/recovery/inspect", {
    method: "POST",
    token,
    body: { workflowRunId },
    timeoutMs
  });
}

export function resumeRecovery(workflowRunId: string, token: string, timeoutMs: number): Promise<RecoveryResumeResponse> {
  return apiRequest<RecoveryResumeResponse>("/api/recovery/resume", {
    method: "POST",
    token,
    body: { workflowRunId },
    timeoutMs
  });
}

export function approveRepair(request: RepairApprovalRequest, token: string, timeoutMs = 30000): Promise<RepairApprovalResponse> {
  return apiRequest<RepairApprovalResponse>("/api/repair/approve", {
    method: "POST",
    token,
    body: request,
    timeoutMs
  });
}

export function verifyRepair(
  body: { targetUrl: string; baselineScanId: string },
  token: string,
  timeoutMs: number
): Promise<VerificationResponse> {
  return apiRequest<VerificationResponse>("/api/repair/verify", { method: "POST", token, body, timeoutMs });
}

/**
 * Credential probe: the recovery inspect endpoint is protected and cheap. A 200 means the
 * presented Bearer token is accepted by the backend; a 401 means it is not. No state is changed.
 */
export function probeAuthentication(token: string, timeoutMs = 10000): Promise<RecoveryInspectResponse> {
  return apiRequest<RecoveryInspectResponse>("/api/recovery/inspect", {
    method: "POST",
    token,
    body: { workflowRunId: "mission-control-session-probe" },
    timeoutMs
  });
}
