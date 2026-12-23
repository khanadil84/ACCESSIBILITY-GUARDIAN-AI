import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

export interface ActiveAutonomousCycle {
  cycleNumber: number;
  startedAt: string;
  attempt: number;
  workflowRunId?: string;
}

export interface AutonomousRunMetadata {
  version: 1;
  runId: string;
  targetUrl: string;
  startTime: string;
  endTime: string;
  intervalMs: number;
  cycleNumber: number;
  lastWorkflowRunId?: string;
  lastCycleStartedAt?: string;
  lastCycleStatus?: string;
  activeCycle?: ActiveAutonomousCycle;
  status: "running" | "completed";
  completionReason?: string;
}

export interface AutonomousCheckpointCandidate {
  workflowRunId: string;
  journalRunId: string;
  savedAt: string;
  phase: string;
}

export class CorruptAutonomousMetadataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CorruptAutonomousMetadataError";
  }
}

export class AutonomousRunLockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AutonomousRunLockError";
  }
}

function validIso(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function validateMetadata(value: unknown): AutonomousRunMetadata {
  if (!value || typeof value !== "object") {
    throw new CorruptAutonomousMetadataError("Autonomous run metadata is not an object.");
  }
  const metadata = value as Partial<AutonomousRunMetadata>;
  if (metadata.version !== 1 || typeof metadata.runId !== "string" || !metadata.runId ||
      typeof metadata.targetUrl !== "string" || !metadata.targetUrl ||
      !validIso(metadata.startTime) || !validIso(metadata.endTime) ||
      !Number.isFinite(metadata.intervalMs) || metadata.intervalMs! <= 0 ||
      !Number.isInteger(metadata.cycleNumber) || metadata.cycleNumber! < 0 ||
      (metadata.status !== "running" && metadata.status !== "completed")) {
    throw new CorruptAutonomousMetadataError("Autonomous run metadata failed validation.");
  }
  if (metadata.activeCycle && (!Number.isInteger(metadata.activeCycle.cycleNumber) ||
      metadata.activeCycle.cycleNumber < 1 || !validIso(metadata.activeCycle.startedAt) ||
      !Number.isInteger(metadata.activeCycle.attempt) || metadata.activeCycle.attempt < 1 ||
      (metadata.activeCycle.workflowRunId !== undefined && typeof metadata.activeCycle.workflowRunId !== "string"))) {
    throw new CorruptAutonomousMetadataError("Autonomous active-cycle metadata failed validation.");
  }
  return metadata as AutonomousRunMetadata;
}

export function loadAutonomousRun(filePath: string): AutonomousRunMetadata | null {
  if (!existsSync(filePath)) return null;
  try {
    return validateMetadata(JSON.parse(readFileSync(filePath, "utf8")));
  } catch (error) {
    if (error instanceof CorruptAutonomousMetadataError) throw error;
    throw new CorruptAutonomousMetadataError("Autonomous run metadata could not be parsed.");
  }
}

export function saveAutonomousRun(filePath: string, metadata: AutonomousRunMetadata): void {
  validateMetadata(metadata);
  mkdirSync(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  writeFileSync(temporary, JSON.stringify(metadata, null, 2), { encoding: "utf8", flag: "wx" });
  renameSync(temporary, filePath);
}

export function createAutonomousRun(
  targetUrl: string,
  durationMs: number,
  intervalMs: number,
  now = Date.now(),
  runId = `guardian-${randomUUID()}`
): AutonomousRunMetadata {
  if (!Number.isFinite(durationMs) || durationMs <= 0 ||
      !Number.isFinite(intervalMs) || intervalMs <= 0) {
    throw new Error("Autonomous duration and interval must be positive numbers.");
  }
  return {
    version: 1,
    runId,
    targetUrl,
    startTime: new Date(now).toISOString(),
    endTime: new Date(now + durationMs).toISOString(),
    intervalMs,
    cycleNumber: 0,
    status: "running"
  };
}

export function getAutonomousRestartDisposition(
  metadata: AutonomousRunMetadata,
  now = Date.now()
): "resume" | "expired" | "completed" {
  if (metadata.status === "completed") return "completed";
  return Date.parse(metadata.endTime) <= now ? "expired" : "resume";
}

export function finishAutonomousCycle(
  metadata: AutonomousRunMetadata,
  workflowRunId: string,
  workflowStatus: string
): AutonomousRunMetadata {
  if (!metadata.activeCycle) {
    throw new Error("Cannot finish an autonomous cycle that is not active.");
  }
  return {
    ...metadata,
    cycleNumber: metadata.activeCycle.cycleNumber,
    lastWorkflowRunId: workflowRunId,
    lastCycleStartedAt: metadata.activeCycle.startedAt,
    lastCycleStatus: workflowStatus,
    activeCycle: undefined
  };
}

function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function acquireAutonomousRunLock(lockPath: string): () => void {
  mkdirSync(path.dirname(lockPath), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const descriptor = openSync(lockPath, "wx");
      const owner = { pid: process.pid, ownerId: randomUUID(), acquiredAt: new Date().toISOString() };
      writeFileSync(descriptor, JSON.stringify(owner), "utf8");
      let released = false;
      return () => {
        if (released) return;
        released = true;
        closeSync(descriptor);
        try {
          const current = JSON.parse(readFileSync(lockPath, "utf8")) as { ownerId?: string };
          if (current.ownerId === owner.ownerId) unlinkSync(lockPath);
        } catch {
          // A replaced or already-removed lock must not be deleted by this owner.
        }
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      let owner: { pid?: number };
      try {
        owner = JSON.parse(readFileSync(lockPath, "utf8")) as { pid?: number };
      } catch {
        throw new AutonomousRunLockError("Autonomous runner lock exists but is unreadable; inspect it before removing it.");
      }
      if (!Number.isInteger(owner.pid) || processIsAlive(owner.pid!)) {
        throw new AutonomousRunLockError("Another autonomous runner is already active.");
      }
      unlinkSync(lockPath);
    }
  }
  throw new AutonomousRunLockError("Unable to acquire the autonomous runner lock.");
}

export function autonomousJournalRunId(runId: string, cycleNumber: number): string {
  if (!runId || !Number.isInteger(cycleNumber) || cycleNumber < 1) {
    throw new Error("An autonomous run ID and positive cycle number are required.");
  }
  return `guardian-autonomous-${runId}-cycle-${cycleNumber}`;
}

export function findActiveWorkflowCheckpoint(
  checkpointDirectory: string,
  targetUrl: string,
  activeCycle: ActiveAutonomousCycle,
  expectedJournalRunId: string
): AutonomousCheckpointCandidate | null {
  if (!expectedJournalRunId) {
    throw new Error("An expected autonomous journalRunId is required for checkpoint discovery.");
  }
  let files: string[];
  try {
    files = readdirSync(checkpointDirectory);
  } catch {
    return null;
  }

  const candidates: AutonomousCheckpointCandidate[] = [];
  for (const fileName of files.filter(name => name.endsWith(".json"))) {
    try {
      const snapshot = JSON.parse(readFileSync(path.join(checkpointDirectory, fileName), "utf8")) as {
        workflowRunId?: string;
        journalRunId?: string;
        savedAt?: string;
        input?: { input?: { targetUrl?: string } };
        checkpoint?: { phase?: string };
      };
      if (!snapshot.workflowRunId || snapshot.journalRunId !== expectedJournalRunId ||
          !validIso(snapshot.savedAt) ||
          Date.parse(snapshot.savedAt) < Date.parse(activeCycle.startedAt) ||
          snapshot.input?.input?.targetUrl !== targetUrl ||
          typeof snapshot.checkpoint?.phase !== "string" ||
          (activeCycle.workflowRunId && snapshot.workflowRunId !== activeCycle.workflowRunId)) {
        continue;
      }
      candidates.push({
        workflowRunId: snapshot.workflowRunId,
        journalRunId: snapshot.journalRunId,
        savedAt: snapshot.savedAt,
        phase: snapshot.checkpoint.phase
      });
    } catch {
      continue;
    }
  }
  candidates.sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt));
  return candidates[0] ?? null;
}

export async function recoverPendingAutonomousCycle(
  metadata: AutonomousRunMetadata,
  checkpoint: AutonomousCheckpointCandidate,
  recovery: {
    inspectRecovery: (workflowRunId: string) => { found: boolean; resumable: boolean };
    recoverWorkflow: (workflowRunId: string) => Promise<{ success: boolean; result?: { status?: string } }>;
  }
): Promise<{
  outcome: "recovered" | "failed" | "already_finished" | "missing";
  metadata: AutonomousRunMetadata;
}> {
  const inspection = recovery.inspectRecovery(checkpoint.workflowRunId);
  if (!inspection.found) return { outcome: "missing", metadata };
  if (!metadata.activeCycle) throw new Error("Checkpoint recovery requires an active cycle.");

  if (!inspection.resumable) {
    return {
      outcome: "already_finished",
      metadata: finishAutonomousCycle(metadata, checkpoint.workflowRunId, "finished_status_unknown")
    };
  }

  const result = await recovery.recoverWorkflow(checkpoint.workflowRunId);
  const status = result.result?.status ?? (result.success ? "succeeded" : "failed");
  return {
    outcome: result.success ? "recovered" : "failed",
    metadata: finishAutonomousCycle(metadata, checkpoint.workflowRunId, status)
  };
}
