import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const CHECKPOINT_FILE_PATTERN = /^workflow_run_.*\.json$/i;
const DETECTIVE_AGENT = "ACCESSIBILITY DETECTIVE";
const ENGINEER_AGENT = "ACCESSIBILITY ENGINEER";

export type RestoredStepStatus = "succeeded" | "failed" | "skipped" | "waiting";

export interface RestoredWorkflowStep {
  nodeId: string;
  kind: string;
  status: RestoredStepStatus;
  superstep: number;
  startedAt: string;
  endedAt: string;
  input?: unknown;
  output?: unknown;
  attempts?: number;
  error?: string;
  cached?: boolean;
}

export interface RestoredRunOutput {
  id: string;
  workflowId: string;
  traceId: string;
  status: "succeeded" | "failed";
  startedAt: string;
  endedAt: string;
  supersteps: number;
  output?: unknown;
  steps: RestoredWorkflowStep[];
}

export interface RestoredMissionCounts {
  findings: number;
  proposals: number;
  violations: number;
}

export interface RestoredMission {
  success: boolean;
  restored: boolean;
  message?: string;
  missionId?: string;
  workflowRunId?: string;
  status?: "succeeded" | "failed";
  workflowId?: string;
  traceId?: string;
  targetUrl?: string;
  savedAt?: string;
  counts?: RestoredMissionCounts;
  result?: RestoredRunOutput;
  scan?: { success: boolean; report: Record<string, unknown> | null };
  source?: {
    kind: "durable_checkpoint";
    file: string;
    journalRunId?: string;
  };
}

export interface RestoreOptions {
  checkpointDir?: string;
  activityLogPath?: string;
}

interface RawStep {
  nodeId?: unknown;
  kind?: unknown;
  status?: unknown;
  superstep?: unknown;
  startedAt?: unknown;
  endedAt?: unknown;
  input?: unknown;
  output?: unknown;
  attempts?: unknown;
  error?: unknown;
  cached?: unknown;
}

interface RawCheckpointSnapshot {
  workflowId?: unknown;
  workflowRunId?: unknown;
  journalRunId?: unknown;
  traceId?: unknown;
  savedAt?: unknown;
  input?: unknown;
  checkpoint?: {
    phase?: unknown;
    superstep?: unknown;
    state?: unknown;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function normalizeStatus(value: unknown): RestoredStepStatus {
  return value === "failed" || value === "skipped" || value === "waiting"
    ? value
    : "succeeded";
}

/** First object in the tree whose `agent` field matches, mirroring the dashboard extractor. */
function findAgentResult(
  root: unknown,
  agentName: string,
  depth = 0
): Record<string, unknown> | null {
  if (depth > 12) return null;
  if (Array.isArray(root)) {
    for (const item of root) {
      const found = findAgentResult(item, agentName, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (!isRecord(root)) return null;
  if (root.agent === agentName) return root;
  for (const child of Object.values(root)) {
    const found = findAgentResult(child, agentName, depth + 1);
    if (found) return found;
  }
  return null;
}

function countOf(result: Record<string, unknown> | null, key: string): number {
  const list = result?.[key];
  return Array.isArray(list) ? list.length : 0;
}

function readSnapshots(checkpointDir: string): RawCheckpointSnapshot[] {
  let files: string[];
  try {
    files = readdirSync(checkpointDir);
  } catch {
    return [];
  }

  const snapshots: RawCheckpointSnapshot[] = [];
  for (const file of files) {
    if (!CHECKPOINT_FILE_PATTERN.test(file)) continue;
    try {
      const parsed = JSON.parse(
        readFileSync(path.join(checkpointDir, file), "utf8")
      ) as RawCheckpointSnapshot;
      if (isRecord(parsed) && isRecord(parsed.checkpoint)) {
        snapshots.push(parsed);
      }
    } catch {
      continue;
    }
  }
  return snapshots;
}

function findMissionId(logPath: string, workflowRunId: string): string | undefined {
  let contents: string;
  try {
    contents = readFileSync(logPath, "utf8");
  } catch {
    return undefined;
  }

  const lines = contents.split(/\r?\n/);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index].trim();
    if (!line) continue;
    try {
      const entry = JSON.parse(line) as Record<string, unknown>;
      if (
        entry.event === "OMEGA_MISSION_COMPLETED" &&
        entry.workflowRunId === workflowRunId &&
        typeof entry.missionId === "string"
      ) {
        return entry.missionId;
      }
    } catch {
      continue;
    }
  }
  return undefined;
}

function toSteps(state: Record<string, unknown>): RestoredWorkflowStep[] {
  const raw = state.steps;
  if (!Array.isArray(raw)) return [];

  const steps: RestoredWorkflowStep[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const step = entry as RawStep;
    steps.push({
      nodeId: asString(step.nodeId) ?? "unknown",
      kind: asString(step.kind) ?? "unknown",
      status: normalizeStatus(step.status),
      superstep: typeof step.superstep === "number" ? step.superstep : 0,
      startedAt: asString(step.startedAt) ?? "",
      endedAt: asString(step.endedAt) ?? "",
      ...(step.input !== undefined ? { input: step.input } : {}),
      ...(step.output !== undefined ? { output: step.output } : {}),
      ...(typeof step.attempts === "number" ? { attempts: step.attempts } : {}),
      ...(typeof step.error === "string" && step.error ? { error: step.error } : {}),
      ...(typeof step.cached === "boolean" ? { cached: step.cached } : {})
    });
  }
  return steps;
}

function targetUrlOf(snapshot: RawCheckpointSnapshot, steps: RestoredWorkflowStep[]): string | undefined {
  const fromInput = isRecord(snapshot.input)
    ? isRecord(snapshot.input.input)
      ? asString(snapshot.input.input.targetUrl)
      : undefined
    : undefined;
  if (fromInput) return fromInput;

  for (const step of steps) {
    const input = isRecord(step.input) ? step.input : null;
    const output = unwrapToolOutput(step.output);
    const url = asString(input?.targetUrl) ?? asString(output?.targetUrl);
    if (url) return url;
  }
  return undefined;
}

/**
 * A tool step records `{ id, name, ok, content, metadata }`; the payload the
 * dashboard renders lives in `content`. Output nodes already hold the payload.
 */
function unwrapToolOutput(output: unknown): Record<string, unknown> | null {
  if (!isRecord(output)) return null;
  const content = output.content;
  if (isRecord(content)) return content;
  if (typeof content === "string") {
    try {
      const parsed: unknown = JSON.parse(content);
      if (isRecord(parsed)) return parsed;
    } catch {
      return output;
    }
  }
  return output;
}

function scanOf(steps: RestoredWorkflowStep[]): { success: boolean; report: Record<string, unknown> | null } | undefined {
  for (const step of steps) {
    if (step.nodeId !== "scan") continue;
    const report = unwrapToolOutput(step.output);
    if (report) return { success: true, report };
  }
  return undefined;
}

function violationCount(report: Record<string, unknown> | null): number {
  if (!report) return 0;
  if (isRecord(report.summary) && typeof report.summary.violations === "number") {
    return report.summary.violations;
  }
  return Array.isArray(report.violations) ? report.violations.length : 0;
}

/**
 * Read-only reconstruction of the last completed mission from the durable Omega
 * checkpoint files. Nothing is written, nothing is resumed: the newest checkpoint
 * with phase "finished" is turned back into the payload shape the dashboard
 * renders (workflow run output, scan report, detective findings, engineer
 * proposals) so a browser refresh can show the mission again after reconnecting.
 */
export function restoreLatestCompletedMission(options: RestoreOptions = {}): RestoredMission {
  const checkpointDir = options.checkpointDir ?? path.resolve("data/omega/checkpoints");
  const activityLogPath = options.activityLogPath ?? path.resolve("logs/activity.jsonl");

  const completed = readSnapshots(checkpointDir).filter(snapshot => {
    const checkpoint = snapshot.checkpoint;
    if (!checkpoint || checkpoint.phase !== "finished") return false;
    const state = checkpoint.state;
    if (!isRecord(state)) return false;
    return Array.isArray(state.steps) && state.steps.length > 0;
  });

  if (completed.length === 0) {
    return {
      success: false,
      restored: false,
      message: "No completed mission checkpoint found."
    };
  }

  let latest = completed[0];
  for (const snapshot of completed.slice(1)) {
    const candidate = asString(snapshot.savedAt) ?? "";
    const current = asString(latest.savedAt) ?? "";
    if (candidate.localeCompare(current) > 0) latest = snapshot;
  }

  const state = latest.checkpoint!.state as Record<string, unknown>;
  const steps = toSteps(state);
  const workflowRunId = asString(latest.workflowRunId) ?? "";
  const workflowId = asString(latest.workflowId) ?? "";
  const traceId = asString(latest.traceId) ?? "";
  const savedAt = asString(latest.savedAt) ?? "";
  const status: "succeeded" | "failed" = steps.some(step => step.status === "failed")
    ? "failed"
    : "succeeded";

  const startedAt = steps[0]?.startedAt || savedAt;
  const endedAt = steps[steps.length - 1]?.endedAt || savedAt;
  const supersteps = steps.reduce(
    (max, step) => Math.max(max, step.superstep + 1),
    0
  );

  const detective = findAgentResult(state, DETECTIVE_AGENT);
  const engineer = findAgentResult(state, ENGINEER_AGENT);
  const finalNode = isRecord(state.nodes) ? state.nodes.final : undefined;
  const scan = scanOf(steps);
  const report = scan?.report ?? null;

  const missionId =
    findMissionId(activityLogPath, workflowRunId) ?? `mission-restored-${workflowRunId || "unknown"}`;

  const result: RestoredRunOutput = {
    id: workflowRunId,
    workflowId,
    traceId,
    status,
    startedAt,
    endedAt,
    supersteps,
    ...(isRecord(finalNode) ? { output: finalNode } : {}),
    steps
  };

  return {
    success: status === "succeeded",
    restored: true,
    missionId,
    workflowRunId,
    status,
    workflowId,
    traceId,
    targetUrl: targetUrlOf(latest, steps),
    savedAt,
    counts: {
      findings: countOf(detective, "findings"),
      proposals: countOf(engineer, "proposals"),
      violations: violationCount(report)
    },
    result,
    ...(scan ? { scan } : {}),
    source: {
      kind: "durable_checkpoint",
      file: `${workflowRunId}.json`,
      ...(asString(latest.journalRunId) ? { journalRunId: asString(latest.journalRunId) } : {})
    }
  };
}
