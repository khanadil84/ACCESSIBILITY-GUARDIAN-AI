import {
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import type {
  AgentWorkflowCheckpoint,
  AgentWorkflowRunInput
} from "@future-agi/omega-core" with { "resolution-mode": "import" };

export interface CheckpointSnapshot {
  workflowId: string;
  workflowRunId: string;
  journalRunId?: string;
  traceId: string;
  savedAt: string;
  input: AgentWorkflowRunInput;
  checkpoint: AgentWorkflowCheckpoint;
}

const checkpointDir = path.resolve("data/omega/checkpoints");

export function saveCheckpoint(snapshot: CheckpointSnapshot): void {
  mkdirSync(checkpointDir, { recursive: true });

  const safeId = snapshot.workflowRunId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const destination = path.join(checkpointDir, `${safeId}.json`);
  const temporary = `${destination}.tmp`;

  writeFileSync(temporary, JSON.stringify(snapshot, null, 2), "utf8");
  renameSync(temporary, destination);
}

export function loadCheckpoint(
  workflowRunId: string
): CheckpointSnapshot | null {
  const safeId = workflowRunId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const file = path.join(checkpointDir, `${safeId}.json`);

  try {
    return JSON.parse(readFileSync(file, "utf8")) as CheckpointSnapshot;
  } catch {
    return null;
  }
}

export function loadLatestCheckpoint(): CheckpointSnapshot | null {
  try {
    const files = readdirSync(checkpointDir)
      .filter(file => file.endsWith(".json"))
      .map(file => path.join(checkpointDir, file))
      .sort((a, b) => b.localeCompare(a));

    for (const file of files) {
      try {
        return JSON.parse(
          readFileSync(file, "utf8")
        ) as CheckpointSnapshot;
      } catch {
        continue;
      }
    }
  } catch {
    return null;
  }

  return null;
}


