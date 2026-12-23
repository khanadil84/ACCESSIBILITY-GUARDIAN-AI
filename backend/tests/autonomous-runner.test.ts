import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  acquireAutonomousRunLock,
  autonomousJournalRunId,
  CorruptAutonomousMetadataError,
  createAutonomousRun,
  findActiveWorkflowCheckpoint,
  getAutonomousRestartDisposition,
  loadAutonomousRun,
  recoverPendingAutonomousCycle,
  saveAutonomousRun
} from "../src/omega/autonomous-state";

function withTempDirectory(run: (directory: string) => void): void {
  const directory = mkdtempSync(path.join(os.tmpdir(), "guardian-autonomous-test-"));
  try {
    run(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("restart restores the same run and preserves its original deadline and interval", () => {
  withTempDirectory(directory => {
    const file = path.join(directory, "autonomous-run.json");
    const original = createAutonomousRun("https://example.com", 21600000, 600000, 1000, "guardian-fixed");
    saveAutonomousRun(file, original);

    const restored = loadAutonomousRun(file);
    assert.ok(restored);
    assert.equal(restored.runId, "guardian-fixed");
    assert.equal(restored.targetUrl, original.targetUrl);
    assert.equal(restored.startTime, original.startTime);
    assert.equal(restored.endTime, original.endTime);
    assert.equal(restored.intervalMs, 600000);
    assert.equal(getAutonomousRestartDisposition(restored, 2000), "resume");
  });
});

test("completed runs are not resumed", () => {
  const completed = {
    ...createAutonomousRun("https://example.com", 1000, 100, 1000, "guardian-done"),
    status: "completed" as const,
    completionReason: "deadline_reached"
  };
  assert.equal(getAutonomousRestartDisposition(completed, 1500), "completed");
});

test("autonomous journal IDs are deterministic and cycle-specific", () => {
  assert.equal(autonomousJournalRunId("guardian-run", 2), "guardian-autonomous-guardian-run-cycle-2");
  assert.notEqual(autonomousJournalRunId("guardian-run", 2), autonomousJournalRunId("guardian-run", 3));
});

test("checkpoint lookup selects the exact journal ID, not a newer same-URL workflow", () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "guardian-checkpoint-owner-"));
  try {
    const activeCycle = { cycleNumber: 1, startedAt: new Date(1000).toISOString(), attempt: 1 };
    const expectedJournalRunId = "guardian-autonomous-owner-cycle-1";
    const writeCheckpoint = (name: string, journalRunId: string, savedAt: number) => {
      writeFileSync(path.join(directory, `${name}.json`), JSON.stringify({
        workflowRunId: name,
        journalRunId,
        savedAt: new Date(savedAt).toISOString(),
        input: { input: { targetUrl: "https://example.com" } },
        checkpoint: { phase: "after_superstep" }
      }));
    };
    writeCheckpoint("exact-owner", expectedJournalRunId, 1200);
    writeCheckpoint("unrelated-newer", "other-journal-id", 1400);

    const candidate = findActiveWorkflowCheckpoint(
      directory,
      "https://example.com",
      activeCycle,
      expectedJournalRunId
    );
    assert.equal(candidate?.workflowRunId, "exact-owner");
    assert.equal(candidate?.journalRunId, expectedJournalRunId);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("same-URL checkpoints with a different or missing journal ID are rejected", () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "guardian-checkpoint-owner-"));
  try {
    const activeCycle = { cycleNumber: 1, startedAt: new Date(1000).toISOString(), attempt: 1 };
    const writeCheckpoint = (name: string, fields: Record<string, unknown>) => {
      writeFileSync(path.join(directory, `${name}.json`), JSON.stringify({
        workflowRunId: name,
        savedAt: new Date(1200).toISOString(),
        input: { input: { targetUrl: "https://example.com" } },
        checkpoint: { phase: "after_superstep" },
        ...fields
      }));
    };
    writeCheckpoint("wrong-journal", { journalRunId: "different-journal" });
    assert.equal(findActiveWorkflowCheckpoint(
      directory,
      "https://example.com",
      activeCycle,
      "guardian-autonomous-expected-cycle-1"
    ), null);

    writeCheckpoint("legacy-no-journal", {});
    assert.equal(findActiveWorkflowCheckpoint(
      directory,
      "https://example.com",
      activeCycle,
      "guardian-autonomous-expected-cycle-1"
    ), null);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("interrupted workflow checkpoints are discovered and recovered before cycle completion", async () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "guardian-autonomous-test-"));
  try {
    const checkpoints = path.join(directory, "checkpoints");
    mkdirSync(checkpoints);
    const run = {
      ...createAutonomousRun("https://example.com", 21600000, 600000, 1000, "guardian-restart"),
      activeCycle: {
        cycleNumber: 1,
        startedAt: new Date(1100).toISOString(),
        attempt: 1
      }
    };
    const journalRunId = autonomousJournalRunId(run.runId, run.activeCycle.cycleNumber);
    const checkpoint = {
      workflowRunId: "workflow-run-pending",
      journalRunId,
      savedAt: new Date(1200).toISOString(),
      input: { input: { targetUrl: "https://example.com" } },
      checkpoint: { phase: "after_superstep" }
    };
    writeFileSync(path.join(checkpoints, "workflow-run-pending.json"), JSON.stringify(checkpoint));

    const candidate = findActiveWorkflowCheckpoint(checkpoints, run.targetUrl, run.activeCycle, journalRunId);
    assert.equal(candidate?.workflowRunId, "workflow-run-pending");
    assert.equal(candidate?.journalRunId, journalRunId);
    assert.equal(candidate?.phase, "after_superstep");

    let recoveredId = "";
    const result = await recoverPendingAutonomousCycle(run, candidate!, {
      inspectRecovery: workflowRunId => ({ found: workflowRunId === candidate!.workflowRunId, resumable: true }),
      recoverWorkflow: async workflowRunId => {
        recoveredId = workflowRunId;
        return { success: true, result: { status: "succeeded" } };
      }
    });
    assert.equal(recoveredId, "workflow-run-pending");
    assert.equal(result.outcome, "recovered");
    assert.equal(result.metadata.cycleNumber, 1);
    assert.equal(result.metadata.lastWorkflowRunId, "workflow-run-pending");
    assert.equal(result.metadata.activeCycle, undefined);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("finished checkpoints are consumed without repeating the completed cycle", async () => {
  const run = {
    ...createAutonomousRun("https://example.com", 21600000, 600000, 1000, "guardian-finished-checkpoint"),
    activeCycle: { cycleNumber: 3, startedAt: new Date(1100).toISOString(), attempt: 1 }
  };
  let recoveryCalled = false;
  const result = await recoverPendingAutonomousCycle(run, {
    workflowRunId: "workflow-run-finished",
    journalRunId: "guardian-autonomous-run-cycle-3",
    savedAt: new Date(1200).toISOString(),
    phase: "finished"
  }, {
    inspectRecovery: () => ({ found: true, resumable: false }),
    recoverWorkflow: async () => {
      recoveryCalled = true;
      return { success: true };
    }
  });
  assert.equal(result.outcome, "already_finished");
  assert.equal(recoveryCalled, false);
  assert.equal(result.metadata.cycleNumber, 3);
  assert.equal(result.metadata.lastWorkflowRunId, "workflow-run-finished");
  assert.equal(result.metadata.activeCycle, undefined);
});

test("failed checkpoint recovery is not reported as resumed", async () => {
  const run = {
    ...createAutonomousRun("https://example.com", 21600000, 600000, 1000, "guardian-failed-recovery"),
    activeCycle: { cycleNumber: 1, startedAt: new Date(1100).toISOString(), attempt: 1 }
  };
  const result = await recoverPendingAutonomousCycle(run, {
    workflowRunId: "workflow-run-failed",
    journalRunId: "guardian-autonomous-run-cycle-1",
    savedAt: new Date(1200).toISOString(),
    phase: "after_superstep"
  }, {
    inspectRecovery: () => ({ found: true, resumable: true }),
    recoverWorkflow: async () => ({ success: false, result: { status: "failed" } })
  });
  assert.equal(result.outcome, "failed");
  assert.equal(result.metadata.lastCycleStatus, "failed");
});

test("exclusive runner lock rejects a duplicate process and can be reacquired after release", () => {
  withTempDirectory(directory => {
    const lockPath = path.join(directory, "autonomous-run.lock");
    const release = acquireAutonomousRunLock(lockPath);
    assert.throws(() => acquireAutonomousRunLock(lockPath), /already active/);
    release();
    const releaseAgain = acquireAutonomousRunLock(lockPath);
    releaseAgain();
  });
});

test("corrupted autonomous metadata fails closed instead of starting a new run", () => {
  withTempDirectory(directory => {
    const file = path.join(directory, "autonomous-run.json");
    writeFileSync(file, "{not-json");
    assert.throws(() => loadAutonomousRun(file), CorruptAutonomousMetadataError);
  });
});
