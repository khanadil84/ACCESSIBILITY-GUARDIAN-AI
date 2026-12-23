import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { runAccessibilityWorkflow } from "./workflow";
import { inspectRecovery, recoverWorkflow } from "../recovery/recovery-manager";
import {
  acquireAutonomousRunLock,
  autonomousJournalRunId,
  createAutonomousRun,
  findActiveWorkflowCheckpoint,
  finishAutonomousCycle,
  getAutonomousRestartDisposition,
  loadAutonomousRun,
  recoverPendingAutonomousCycle,
  saveAutonomousRun,
  type AutonomousRunMetadata
} from "./autonomous-state";

const dataDirectory = path.resolve("data/omega");
const metadataPath = path.join(dataDirectory, "autonomous-run.json");
const lockPath = path.join(dataDirectory, "autonomous-run.lock");
const checkpointDirectory = path.join(dataDirectory, "checkpoints");

function positiveEnvironmentNumber(name: string, defaultValue: number): number {
  const parsed = Number(process.env[name] || defaultValue);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive number.`);
  }
  return parsed;
}

function writeEvent(metadata: AutonomousRunMetadata, event: string, details: Record<string, unknown> = {}): void {
  const logDirectory = path.resolve("logs");
  mkdirSync(logDirectory, { recursive: true });
  const filePath = path.join(logDirectory, `autonomous-${metadata.runId}.jsonl`);
  const record = {
    timestamp: new Date().toISOString(),
    runId: metadata.runId,
    event,
    ...details
  };
  appendFileSync(filePath, JSON.stringify(record) + "\n", "utf8");
  console.log(JSON.stringify(record));
}

function deadline(metadata: AutonomousRunMetadata): number {
  return Date.parse(metadata.endTime);
}

function completeCycle(metadata: AutonomousRunMetadata, workflowRunId: string, status: string): AutonomousRunMetadata {
  return finishAutonomousCycle(metadata, workflowRunId, status);
}

export async function runAutonomousRunner(): Promise<void> {
  mkdirSync(dataDirectory, { recursive: true });
  const releaseLock = acquireAutonomousRunLock(lockPath);
  let metadata: AutonomousRunMetadata | null = null;
  let stopping = false;
  let wakeSleep: (() => void) | undefined;

  const requestStop = (signal: string) => {
    if (stopping) return;
    stopping = true;
    if (metadata) writeEvent(metadata, "shutdown_requested", { signal });
    wakeSleep?.();
  };
  const onSigint = () => requestStop("SIGINT");
  const onSigterm = () => requestStop("SIGTERM");
  process.on("SIGINT", onSigint);
  process.on("SIGTERM", onSigterm);

  try {
    const existing = loadAutonomousRun(metadataPath);
    const now = Date.now();
    if (existing && getAutonomousRestartDisposition(existing, now) === "expired") {
      metadata = { ...existing, status: "completed", completionReason: "deadline_reached" };
      saveAutonomousRun(metadataPath, metadata);
      writeEvent(metadata, "startup", { resumed: true, expired: true });
      return;
    }

    const resumed = existing !== null && getAutonomousRestartDisposition(existing, now) === "resume";
    if (resumed) {
      metadata = existing;
    } else {
      const targetUrl = process.env.AUTONOMOUS_TARGET_URL;
      if (!targetUrl) throw new Error("Set AUTONOMOUS_TARGET_URL to a website you are authorized to scan.");
      const parsedTarget = new URL(targetUrl);
      if (parsedTarget.protocol !== "http:" && parsedTarget.protocol !== "https:") {
        throw new Error("Only HTTP and HTTPS targets are supported.");
      }
      const durationMs = positiveEnvironmentNumber("AUTONOMOUS_DURATION_MS", 21600000);
      const intervalMs = positiveEnvironmentNumber("AUTONOMOUS_INTERVAL_MS", 600000);
      metadata = createAutonomousRun(targetUrl, durationMs, intervalMs);
      saveAutonomousRun(metadataPath, metadata);
    }

    if (!metadata) throw new Error("Autonomous run metadata was not initialized.");
    writeEvent(metadata, "startup", {
      resumed,
      targetUrl: metadata.targetUrl,
      startTime: metadata.startTime,
      endTime: metadata.endTime,
      intervalMs: metadata.intervalMs,
      cycleNumber: metadata.cycleNumber,
      lastWorkflowRunId: metadata.lastWorkflowRunId
    });

    while (!stopping && Date.now() < deadline(metadata)) {
      if (!metadata.activeCycle) {
        metadata = {
          ...metadata,
          activeCycle: {
            cycleNumber: metadata.cycleNumber + 1,
            startedAt: new Date().toISOString(),
            attempt: 1
          }
        };
        saveAutonomousRun(metadataPath, metadata);
      }

      const activeCycleState: NonNullable<AutonomousRunMetadata["activeCycle"]> = metadata.activeCycle!;
      if (!activeCycleState) throw new Error("Autonomous cycle state was not initialized.");
      const journalRunId = autonomousJournalRunId(metadata.runId, activeCycleState.cycleNumber);
      const checkpoint = findActiveWorkflowCheckpoint(
        checkpointDirectory,
        metadata.targetUrl,
        activeCycleState,
        journalRunId
      );

      if (checkpoint) {
        const recoveryMetadata: AutonomousRunMetadata = {
          ...metadata,
          activeCycle: { ...activeCycleState, workflowRunId: checkpoint.workflowRunId }
        };
        metadata = recoveryMetadata;
        saveAutonomousRun(metadataPath, recoveryMetadata);
        writeEvent(metadata, "recovery_started", {
          cycle: activeCycleState.cycleNumber,
          workflowRunId: checkpoint.workflowRunId,
          checkpointPhase: checkpoint.phase
        });

        const recoveryResult = await recoverPendingAutonomousCycle(recoveryMetadata, checkpoint, {
          inspectRecovery,
          recoverWorkflow
        });
        metadata = recoveryResult.metadata;
        saveAutonomousRun(metadataPath, metadata);

        if (recoveryResult.outcome === "recovered") {
          writeEvent(metadata, "recovery_completed", {
            workflowRunId: checkpoint.workflowRunId,
            success: true
          });
          writeEvent(metadata, "cycle_completed", {
            cycle: metadata.cycleNumber,
            workflowRunId: checkpoint.workflowRunId,
            recovered: true,
            status: metadata.lastCycleStatus
          });
        } else if (recoveryResult.outcome === "failed") {
          writeEvent(metadata, "cycle_failed", {
            cycle: metadata.cycleNumber,
            workflowRunId: checkpoint.workflowRunId,
            recovered: false,
            recoveryAttempted: true,
            status: metadata.lastCycleStatus
          });
        } else if (recoveryResult.outcome === "already_finished") {
          writeEvent(metadata, "cycle_completed", {
            cycle: metadata.cycleNumber,
            workflowRunId: checkpoint.workflowRunId,
            recovered: false,
            status: "checkpoint_finished_status_unknown"
          });
        } else {
          metadata = {
            ...metadata,
            activeCycle: {
              cycleNumber: activeCycleState.cycleNumber,
              startedAt: activeCycleState.startedAt,
              attempt: activeCycleState.attempt
            }
          };
          saveAutonomousRun(metadataPath, metadata);
        }
      } else {
        const activeCycle: NonNullable<AutonomousRunMetadata["activeCycle"]> = metadata.activeCycle!;
        if (activeCycle.workflowRunId) {
          metadata = {
            ...metadata,
            activeCycle: {
              cycleNumber: activeCycle.cycleNumber,
              startedAt: activeCycle.startedAt,
              attempt: activeCycle.attempt
            }
          };
          saveAutonomousRun(metadataPath, metadata);
        }
        writeEvent(metadata, "cycle_started", {
          cycle: activeCycle.cycleNumber,
          attempt: activeCycle.attempt,
          targetUrl: metadata.targetUrl
        });

        try {
          const journalRunId = autonomousJournalRunId(metadata.runId, activeCycle.cycleNumber);
          const result = await runAccessibilityWorkflow(metadata.targetUrl, journalRunId);
          metadata = completeCycle(metadata, result.id, result.status);
          saveAutonomousRun(metadataPath, metadata);
          if (result.status === "succeeded") {
            writeEvent(metadata, "cycle_completed", {
              cycle: metadata.cycleNumber,
              workflowRunId: result.id,
              status: result.status,
              supersteps: result.supersteps
            });
          } else {
            writeEvent(metadata, "cycle_failed", {
              cycle: metadata.cycleNumber,
              workflowRunId: result.id,
              status: result.status
            });
          }
        } catch (error) {
          writeEvent(metadata, "cycle_failed", {
            cycle: activeCycle.cycleNumber,
            attempt: activeCycle.attempt,
            error: error instanceof Error ? error.message : String(error)
          });
          metadata = {
            ...metadata,
            activeCycle: { ...activeCycle, attempt: activeCycle.attempt + 1 }
          };
          saveAutonomousRun(metadataPath, metadata);
        }
      }

      const cycleStartedAt = Date.parse(metadata.activeCycle?.startedAt ?? metadata.lastCycleStartedAt ?? new Date().toISOString());
      const remaining = Math.min(cycleStartedAt + metadata.intervalMs - Date.now(), deadline(metadata) - Date.now());
      if (!stopping && remaining > 0) {
        await new Promise<void>(resolve => {
          const timer = setTimeout(() => {
            wakeSleep = undefined;
            resolve();
          }, remaining);
          wakeSleep = () => {
            clearTimeout(timer);
            wakeSleep = undefined;
            resolve();
          };
        });
      }
    }

    if (Date.now() >= deadline(metadata)) {
      metadata = { ...metadata, status: "completed", completionReason: "deadline_reached" };
      saveAutonomousRun(metadataPath, metadata);
    }
  } catch (error) {
    if (metadata) {
      writeEvent(metadata, "runner_failed", {
        error: error instanceof Error ? error.message : String(error)
      });
    }
    throw error;
  } finally {
    process.removeListener("SIGINT", onSigint);
    process.removeListener("SIGTERM", onSigterm);
    if (metadata) writeEvent(metadata, "shutdown", { shutdownRequested: stopping });
    releaseLock();
  }
}

if (require.main === module) {
  runAutonomousRunner().catch(error => {
    console.error("Autonomous runner failed:", error);
    process.exitCode = 1;
  });
}
