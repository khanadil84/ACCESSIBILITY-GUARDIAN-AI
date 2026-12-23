import { randomUUID } from "node:crypto";
import path from "node:path";

import type {
  AgentWorkflowRunInput,
  ToolDefinition,
  AgentWorkflowCheckpoint
} from "@future-agi/omega-core" with { "resolution-mode": "import" };

import {
  investigateFindings,
  type Finding
} from "../agents/detective";

import { createRepairProposals } from "../agents/engineer";
import { scanAccessibility } from "../scanner/accessibility-scanner";
import { loadCheckpoint, saveCheckpoint } from "./checkpoint";

async function createAccessibilityWorkflow() {
  const {
    AgentWorkflowRunner,
    OmegaRuntime,
    ToolRegistry,
    FileWorkflowRunStore,
    workflowRunStoreToolJournal,
    defineWorkflow,
    toolStep
  } = await import("@future-agi/omega-core");

  const scanTool: ToolDefinition = {
    name: "accessibility_scan",
    description: "Scan an authorized website for accessibility issues.",
    inputSchema: {
      type: "object",
      properties: {
        targetUrl: { type: "string" }
      },
      required: ["targetUrl"]
    },
    execute: async (input) => {
      const report = await scanAccessibility(String(input.targetUrl));
      return JSON.parse(JSON.stringify(report));
    }
  };

  const detectiveTool: ToolDefinition = {
    name: "accessibility_detective",
    description: "Investigate and prioritize accessibility scan findings.",
    inputSchema: {
      type: "object",
      properties: {
        violations: { type: "array" }
      },
      required: ["violations"]
    },
    execute: async (input) => {
      const scan = input as unknown as { violations: Finding[] };
      return JSON.parse(JSON.stringify(investigateFindings(scan.violations)));
    }
  };

  const engineerTool: ToolDefinition = {
    name: "accessibility_engineer",
    description: "Generate proposal-only accessibility repair guidance.",
    inputSchema: {
      type: "object",
      properties: {
        findings: { type: "array" }
      },
      required: ["findings"]
    },
    execute: async (input) => {
      const result = input as unknown as { findings: Finding[] };
      return JSON.parse(JSON.stringify(createRepairProposals(result.findings)));
    }
  };

  const workflow = defineWorkflow({
    id: "accessibility-guardian-mission",
    name: "Accessibility Guardian Mission",
    description: "Scan, investigate, and prepare safe accessibility repair proposals.",
    steps: [
      toolStep("scan", scanTool, {
        label: "Accessibility Scan",
        inputFrom: "input",
        retry: { maxAttempts: 2, backoffMs: 1000 }
      }),
      toolStep("detective", detectiveTool, {
        label: "Investigate Findings",
        inputFrom: "nodes.scan.content"
      }),
      toolStep("engineer", engineerTool, {
        label: "Prepare Repair Proposals",
        inputFrom: "nodes.detective.content"
      })
    ]
  });

  const registry = new ToolRegistry({ validateInput: true });

  for (const tool of workflow.tools) {
    registry.register(tool);
  }

  const runtime = new OmegaRuntime({ tools: registry });

  const runStore = new FileWorkflowRunStore(
    path.resolve("data/omega/workflow-runs.json")
  );

  return {
    AgentWorkflowRunner,
    workflow,
    runtime,
    runStore,
    workflowRunStoreToolJournal
  };
}

function createRunner(
  AgentWorkflowRunner: any,
  runtime: any,
  runStore: any,
  workflowRunStoreToolJournal: any,
  input: AgentWorkflowRunInput,
  journalRunId: string
) {
  const runStoreJournal = workflowRunStoreToolJournal(
    runStore,
    journalRunId
  );

  if (!runStoreJournal) {
    throw new Error("Omega durable tool journal could not be initialized.");
  }

  return new AgentWorkflowRunner({
    runtime,
    durability: "sync",
    runStoreJournal,

    onCheckpoint: async (
      checkpoint: AgentWorkflowCheckpoint,
      context: {
        workflowId: string;
        workflowRunId: string;
        traceId: string;
      }
    ) => {
      saveCheckpoint({
        workflowId: context.workflowId,
        workflowRunId: context.workflowRunId,
        journalRunId,
        traceId: context.traceId,
        savedAt: new Date().toISOString(),
        input,
        checkpoint
      });

      const pauseAfterSuperstep = Number(
        process.env.OMEGA_TEST_PAUSE_AFTER_SUPERSTEP
      );
      const pauseMs = Number(
        process.env.OMEGA_TEST_CHECKPOINT_PAUSE_MS ?? "0"
      );

      if (
        checkpoint.phase === "after_superstep" &&
        Number.isInteger(pauseAfterSuperstep) &&
        checkpoint.superstep === pauseAfterSuperstep &&
        Number.isFinite(pauseMs) &&
        pauseMs > 0
      ) {
        console.log(
          `[TEST ONLY] Checkpoint saved. Pausing after superstep ${checkpoint.superstep} for ${pauseMs}ms. WorkflowRunId: ${context.workflowRunId}`
        );

        await new Promise<void>(resolve => setTimeout(resolve, pauseMs));
      }
    }
  });
}

export async function runAccessibilityWorkflow(targetUrl: string, journalRunId?: string) {
  const input: AgentWorkflowRunInput = {
    input: { targetUrl }
  };

  const effectiveJournalRunId = journalRunId ?? `accessibility-${randomUUID()}`;

  const {
    AgentWorkflowRunner,
    workflow,
    runtime,
    runStore,
    workflowRunStoreToolJournal
  } = await createAccessibilityWorkflow();

  const runner = createRunner(
    AgentWorkflowRunner,
    runtime,
    runStore,
    workflowRunStoreToolJournal,
    input,
    effectiveJournalRunId
  );

  return runner.run(workflow.workflow, input);
}

export async function resumeAccessibilityWorkflow(workflowRunId: string) {
  const snapshot = loadCheckpoint(workflowRunId);

  if (!snapshot) {
    throw new Error(`No saved checkpoint found for run: ${workflowRunId}`);
  }

  const journalRunId =
    snapshot.journalRunId ?? `legacy-${snapshot.workflowRunId}`;

  const {
    AgentWorkflowRunner,
    workflow,
    runtime,
    runStore,
    workflowRunStoreToolJournal
  } = await createAccessibilityWorkflow();

  const runner = createRunner(
    AgentWorkflowRunner,
    runtime,
    runStore,
    workflowRunStoreToolJournal,
    snapshot.input,
    journalRunId
  );

  return runner.resume(
    workflow.workflow,
    snapshot.input,
    { checkpoint: snapshot.checkpoint }
  );
}
