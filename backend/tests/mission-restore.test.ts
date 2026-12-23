import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApiApp } from "../src/index";
import { restoreLatestCompletedMission } from "../src/omega/mission-restore";

const validToken = "0123456789abcdef0123456789abcdef0123456789";

/** The checkpoint the dashboard must come back with after a refresh. */
const DOCUMENTED_RUN = "workflow_run_17692297-cc18-4a8c-8de8-95602fa48036";
const DOCUMENTED_MISSION = "mission-1797938987097";
const DOCUMENTED_TARGET = "http://127.0.0.1:4173/accessibility-test.html";

interface Counts {
  findings: number;
  proposals: number;
}

function makeStep(
  nodeId: string,
  kind: string,
  superstep: number,
  input: unknown,
  output?: unknown
) {
  return {
    nodeId,
    kind,
    status: "succeeded",
    superstep,
    startedAt: `2026-12-22T11:29:4${superstep}.000Z`,
    endedAt: `2026-12-22T11:29:5${superstep}.000Z`,
    input,
    ...(output !== undefined ? { output } : {})
  };
}

function toolResult(name: string, content: unknown) {
  return {
    id: `tool_call_${name}`,
    name,
    ok: true,
    content,
    metadata: {}
  };
}

function makeCheckpoint(options: {
  runId: string;
  savedAt: string;
  phase: string;
  counts: Counts;
}) {
  const { runId, savedAt, phase, counts } = options;
  const targetUrl = DOCUMENTED_TARGET;

  const report = {
    scanId: "scan-fixture",
    targetUrl,
    scannedAt: savedAt,
    pageTitle: "Fixture page",
    summary: {
      violations: counts.findings,
      passes: 9,
      incomplete: 0,
      inapplicable: 52
    },
    violations: Array.from({ length: counts.findings }, (_, index) => ({
      id: `rule-${index}`,
      impact: "critical",
      description: "Fixture violation",
      help: "Fixture help",
      helpUrl: "https://example.com/help",
      tags: ["wcag2a"],
      affectedElements: []
    }))
  };

  const detective = {
    agent: "ACCESSIBILITY DETECTIVE",
    investigatedAt: savedAt,
    totalFindings: counts.findings,
    criticalFindings: counts.findings,
    seriousFindings: 0,
    findings: Array.from({ length: counts.findings }, (_, index) => ({
      id: `finding-${index}`,
      impact: "critical",
      description: "Fixture finding",
      help: "Fixture help",
      helpUrl: "https://example.com/help",
      tags: ["wcag2a"],
      affectedElements: [],
      priority: index + 1,
      affectedCount: 1
    }))
  };

  const engineer = {
    agent: "ACCESSIBILITY ENGINEER",
    generatedAt: savedAt,
    executionMode: "PROPOSAL_ONLY",
    totalRepairPlans: counts.proposals,
    proposals: Array.from({ length: counts.proposals }, (_, index) => ({
      planId: `repair-plan-${index}`,
      ruleId: `rule-${index}`,
      impact: "critical",
      operation: "ADD_ACCESSIBLE_BUTTON_NAME",
      affectedElements: [
        {
          selector: ["button"],
          originalHtml: "<button></button>",
          failureSummary: "Fixture failure"
        }
      ],
      repairGuidance: "Fixture guidance",
      requiredHumanInput: ["reviewed replacement markup"],
      requiresHumanApproval: true,
      sourceModificationAuthorized: false,
      sourceFilePath: "demo-site/accessibility-test.html"
    })),
    executionPolicy: {
      automaticSourceModification: false,
      explicitHumanApprovalRequired: true,
      backupRequired: true,
      postRepairVerificationRequired: true
    }
  };

  return {
    workflowId: "accessibility-guardian-mission",
    workflowRunId: runId,
    journalRunId: `accessibility-${runId}`,
    traceId: `trace-${runId}`,
    savedAt,
    input: { input: { targetUrl } },
    checkpoint: {
      phase,
      superstep: 4,
      completedNodeIds: ["input", "scan", "detective", "engineer", "final"],
      nextNodeIds: [],
      state: {
        input: { targetUrl },
        nodes: {
          scan: toolResult("accessibility_scan", report),
          detective: toolResult("accessibility_detective", detective),
          engineer: toolResult("accessibility_engineer", engineer),
          final: engineer
        },
        steps: [
          makeStep("input", "input", 0, { targetUrl }, { targetUrl }),
          makeStep("scan", "tool", 1, { targetUrl }, toolResult("accessibility_scan", report)),
          makeStep("detective", "tool", 2, report, toolResult("accessibility_detective", detective)),
          makeStep("engineer", "tool", 3, detective, toolResult("accessibility_engineer", engineer)),
          makeStep("final", "output", 4, engineer, engineer)
        ]
      }
    }
  };
}

function hashTree(root: string): Record<string, string> {
  const collected: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else collected[path.relative(root, full)] = readFileSync(full, "utf8");
    }
  };
  walk(root);
  return collected;
}

test("GET /api/mission/last restores the newest finished checkpoint, read-only", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "ag-mission-restore-"));
  const checkpointDir = path.join(root, "data", "omega", "checkpoints");
  const logPath = path.join(root, "logs", "activity.jsonl");
  mkdirSync(checkpointDir, { recursive: true });
  mkdirSync(path.dirname(logPath), { recursive: true });

  writeFileSync(
    path.join(checkpointDir, "workflow-runs.json"),
    "not a checkpoint file and not matched by the pattern"
  );
  writeFileSync(path.join(checkpointDir, "workflow_run_broken.json"), "{ not json");
  writeFileSync(
    path.join(checkpointDir, "workflow_run_newer_unfinished.json"),
    JSON.stringify(makeCheckpoint({
      runId: "workflow_run_newer_unfinished",
      savedAt: "2026-12-22T12:00:00.000Z",
      phase: "after_superstep",
      counts: { findings: 9, proposals: 9 }
    }))
  );
  writeFileSync(
    path.join(checkpointDir, "workflow_run_older_finished.json"),
    JSON.stringify(makeCheckpoint({
      runId: "workflow_run_older_finished",
      savedAt: "2026-12-22T10:00:00.000Z",
      phase: "finished",
      counts: { findings: 7, proposals: 7 }
    }))
  );
  writeFileSync(
    path.join(checkpointDir, "workflow_run_fixture_complete.json"),
    JSON.stringify(makeCheckpoint({
      runId: "workflow_run_fixture_complete",
      savedAt: "2026-12-22T11:29:52.236Z",
      phase: "finished",
      counts: { findings: 4, proposals: 4 }
    }))
  );
  writeFileSync(
    logPath,
    JSON.stringify({
      timestamp: "2026-12-22T11:29:52.242Z",
      event: "OMEGA_MISSION_COMPLETED",
      missionId: "mission-fixture-complete",
      targetUrl: DOCUMENTED_TARGET,
      workflowRunId: "workflow_run_fixture_complete",
      workflowStatus: "succeeded"
    }) + "\n"
  );

  const before = hashTree(root);
  const previousCwd = process.cwd();
  process.chdir(root);

  const app = createApiApp({ token: validToken, subject: "test-operator", logger: false });
  try {
    const anonymous = await app.inject({ method: "GET", url: "/api/mission/last" });
    assert.equal(anonymous.statusCode, 401);

    const wrongToken = await app.inject({
      method: "GET",
      url: "/api/mission/last",
      headers: { authorization: `Bearer ${"x".repeat(44)}` }
    });
    assert.equal(wrongToken.statusCode, 401);
    assert.equal(wrongToken.body.includes("x".repeat(44)), false);

    const response = await app.inject({
      method: "GET",
      url: "/api/mission/last",
      headers: { authorization: `Bearer ${validToken}` }
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.includes(validToken), false);

    const body = response.json() as Record<string, any>;

    // The newest finished checkpoint wins; newer unfinished and older finished ones do not.
    assert.equal(body.restored, true);
    assert.equal(body.workflowRunId, "workflow_run_fixture_complete");
    assert.equal(body.missionId, "mission-fixture-complete");
    assert.equal(body.status, "succeeded");
    assert.equal(body.targetUrl, DOCUMENTED_TARGET);
    assert.equal(body.savedAt, "2026-12-22T11:29:52.236Z");
    assert.equal(body.source.kind, "durable_checkpoint");
    assert.equal(body.source.journalRunId, "accessibility-workflow_run_fixture_complete");

    // Workflow run output reconstructed for the dashboard.
    assert.equal(body.result.id, "workflow_run_fixture_complete");
    assert.equal(body.result.status, "succeeded");
    assert.equal(body.result.supersteps, 5);
    assert.equal(body.result.steps.length, 5);
    assert.deepEqual(
      body.result.steps.map((step: { nodeId: string }) => step.nodeId),
      ["input", "scan", "detective", "engineer", "final"]
    );

    // Scan report, four detective findings, four engineer proposals.
    assert.equal(body.result.steps[1].output.content.scanId, "scan-fixture");
    assert.equal(body.result.steps[1].output.content.summary.violations, 4);
    assert.equal(body.result.steps[2].output.content.agent, "ACCESSIBILITY DETECTIVE");
    assert.equal(body.result.steps[2].output.content.findings.length, 4);
    assert.equal(body.result.steps[4].output.agent, "ACCESSIBILITY ENGINEER");
    assert.equal(body.result.steps[4].output.proposals.length, 4);
    assert.equal(
      body.result.steps[4].output.proposals.every(
        (proposal: { requiresHumanApproval: boolean }) => proposal.requiresHumanApproval === true
      ),
      true
    );
    assert.equal(body.result.output.totalRepairPlans, 4);

    assert.equal(body.counts.findings, 4);
    assert.equal(body.counts.proposals, 4);
    assert.equal(body.counts.violations, 4);
    assert.equal(body.scan.success, true);
    assert.equal(body.scan.report.scanId, "scan-fixture");
    assert.equal(body.scan.report.summary.passes, 9);
  } finally {
    await app.close();
    process.chdir(previousCwd);
  }

  assert.deepEqual(hashTree(root), before, "restore must not write to the durable stores");
});

test("the documented checkpoint reconstructs its four findings and four proposals", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "ag-documented-restore-"));
  const checkpointDir = path.join(root, "checkpoints");
  const logPath = path.join(root, "activity.jsonl");
  mkdirSync(checkpointDir, { recursive: true });

  const savedAt = "2026-12-22T11:29:52.236Z";
  writeFileSync(
    path.join(checkpointDir, `${DOCUMENTED_RUN}.json`),
    JSON.stringify(makeCheckpoint({
      runId: DOCUMENTED_RUN,
      savedAt,
      phase: "finished",
      counts: { findings: 4, proposals: 4 }
    }))
  );

  writeFileSync(logPath, JSON.stringify({
    timestamp: savedAt,
    event: "OMEGA_MISSION_COMPLETED",
    missionId: DOCUMENTED_MISSION,
    targetUrl: DOCUMENTED_TARGET,
    workflowRunId: DOCUMENTED_RUN,
    workflowStatus: "succeeded"
  }) + "\n");

  const restored = restoreLatestCompletedMission({
    checkpointDir,
    activityLogPath: logPath
  });

  assert.equal(restored.restored, true);
  assert.equal(restored.success, true);
  assert.equal(restored.workflowRunId, DOCUMENTED_RUN);
  assert.equal(restored.missionId, DOCUMENTED_MISSION);
  assert.equal(restored.status, "succeeded");
  assert.equal(restored.targetUrl, DOCUMENTED_TARGET);
  assert.deepEqual(restored.counts, { findings: 4, proposals: 4, violations: 4 });

  const steps = restored.result?.steps ?? [];
  assert.equal(steps.length, 5);
  assert.equal(restored.result?.supersteps, 5);

  const report = restored.scan?.report as { scanId: string; summary: { violations: number } } | null;
  assert.equal(report?.scanId, "scan-fixture");
  assert.equal(report?.summary.violations, 4);

  const engineer = steps[4]?.output as {
    agent: string;
    totalRepairPlans: number;
    executionPolicy: {
      automaticSourceModification: boolean;
      explicitHumanApprovalRequired: boolean;
    };
    proposals: Array<{ requiresHumanApproval: boolean; sourceModificationAuthorized: boolean }>;
  };
  assert.equal(engineer.agent, "ACCESSIBILITY ENGINEER");
  assert.equal(engineer.totalRepairPlans, 4);
  assert.equal(engineer.proposals.length, 4);
  assert.equal(engineer.proposals.every(proposal => proposal.requiresHumanApproval === true), true);
  assert.equal(engineer.proposals.every(proposal => proposal.sourceModificationAuthorized === false), true);
  assert.deepEqual(engineer.executionPolicy, {
    automaticSourceModification: false,
    explicitHumanApprovalRequired: true,
    backupRequired: true,
    postRepairVerificationRequired: true
  });

  const detective = steps[2]?.output as {
    content: { agent: string; findings: unknown[] };
  };
  assert.equal(detective.content.agent, "ACCESSIBILITY DETECTIVE");
  assert.equal(detective.content.findings.length, 4);
});

test("restoring never writes to the preserved checkpoints or activity log", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "ag-readonly-restore-"));
  const checkpointDir = path.join(root, "checkpoints");
  const logPath = path.join(root, "activity.jsonl");
  mkdirSync(checkpointDir, { recursive: true });

  const savedAt = "2026-12-22T11:29:52.236Z";
  writeFileSync(
    path.join(checkpointDir, `${DOCUMENTED_RUN}.json`),
    JSON.stringify(makeCheckpoint({
      runId: DOCUMENTED_RUN,
      savedAt,
      phase: "finished",
      counts: { findings: 4, proposals: 4 }
    }))
  );
  writeFileSync(logPath, JSON.stringify({
    timestamp: savedAt,
    event: "OMEGA_MISSION_COMPLETED",
    missionId: DOCUMENTED_MISSION,
    targetUrl: DOCUMENTED_TARGET,
    workflowRunId: DOCUMENTED_RUN,
    workflowStatus: "succeeded"
  }) + "\n");

  const before = hashTree(root);
  const restored = restoreLatestCompletedMission({
    checkpointDir,
    activityLogPath: logPath
  });

  assert.equal(restored.restored, true);
  assert.deepEqual(hashTree(root), before, "restore must not modify checkpoints or activity log");
});
