import "dotenv/config";
import Fastify from "fastify";
import { z } from "zod";
import { scanAccessibility } from "./scanner/accessibility-scanner";
import { investigateFindings } from "./agents/detective";
import { createRepairProposals } from "./agents/engineer";
import { runAccessibilityWorkflow } from "./omega/workflow";
import {
  inspectRecovery,
  recoverWorkflow
} from "./recovery/recovery-manager";
import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import {
  InvalidVerificationBaselineError,
  verifyAccessibilityRepair
} from "./verification/verification";
import { authenticateBearer } from "./security/api-auth";
import { restoreLatestCompletedMission } from "./omega/mission-restore";

interface ApiAppOptions {
  token?: string;
  subject?: string;
  logger?: boolean;
}

export function createApiApp(options: ApiAppOptions = {}) {
  const app = Fastify({ logger: options.logger ?? true });
  const apiToken = options.token ?? process.env.AG_API_TOKEN;
  const apiTokenSubject = options.subject ?? process.env.AG_API_TOKEN_SUBJECT;
  app.addHook("preHandler", async (request, reply) => {
    if (request.routeOptions.url === "/health") return;

    const authentication = authenticateBearer(
      request.headers.authorization,
      apiToken,
      apiTokenSubject
    );
    if (!authentication.ok) {
      if (authentication.reason === "misconfigured") {
        return reply.code(503).send({ success: false, error: "API authentication is not configured." });
      }
      reply.header("WWW-Authenticate", "Bearer");
      return reply.code(401).send({ success: false, error: "Bearer authentication required." });
    }

  });

const scanSchema = z.object({
  url: z.string().url()
});

app.get("/health", async () => ({
  status: "healthy",
  project: "ACCESSIBILITY GUARDIAN AI",
  timestamp: new Date().toISOString()
}));

app.post("/api/scan", async (request, reply) => {
  const parsed = scanSchema.safeParse(request.body);

  if (!parsed.success) {
    return reply.code(400).send({
      error: "Invalid request",
      details: parsed.error.flatten()
    });
  }

  try {
    const report = await scanAccessibility(parsed.data.url);
    return { success: true, report };
  } catch (error) {
    request.log.error(error);
    return reply.code(500).send({
      success: false,
      error: "Scan failed."
    });
  }
});


app.post("/api/mission", async (request, reply) => {
  const parsed = scanSchema.safeParse(request.body);

  if (!parsed.success) {
    return reply.code(400).send({
      success: false,
      error: "Invalid URL",
      details: parsed.error.flatten()
    });
  }

  const missionId = `mission-${Date.now()}`;

  try {
    request.log.info({ missionId }, "Omega mission started");

    const result = await runAccessibilityWorkflow(parsed.data.url);

    mkdirSync("logs", { recursive: true });
    appendFileSync(
      "logs/activity.jsonl",
      JSON.stringify({
        timestamp: new Date().toISOString(),
        event: "OMEGA_MISSION_COMPLETED",
        missionId,
        targetUrl: parsed.data.url,
        workflowRunId: result.id,
        workflowStatus: result.status
      }) + "\n"
    );

    return {
      success: result.status === "succeeded",
      missionId,
      workflowRunId: result.id,
      status: result.status,
      result
    };
  } catch (error) {
    request.log.error({ missionId, error }, "Omega mission failed");

    mkdirSync("logs", { recursive: true });
    appendFileSync(
      "logs/activity.jsonl",
      JSON.stringify({
        timestamp: new Date().toISOString(),
        event: "OMEGA_MISSION_FAILED",
        missionId,
        targetUrl: parsed.data.url,
        error: error instanceof Error ? error.message : "Mission failed"
      }) + "\n"
    );

    return reply.code(500).send({
      success: false,
      missionId,
      error: "Mission failed."
    });
  }
});

// READ-ONLY RESTORE OF THE LAST COMPLETED MISSION (survives a dashboard refresh)
app.get("/api/mission/last", async () => restoreLatestCompletedMission());

const recoverySchema = z.object({
  workflowRunId: z.string().min(1)
});
app.post("/api/recovery/inspect", async (request, reply) => {
  const parsed = recoverySchema.safeParse(request.body);

  if (!parsed.success) {
    return reply.code(400).send({
      success: false,
      error: "Invalid workflowRunId",
      details: parsed.error.flatten()
    });
  }

  const recovery = inspectRecovery(parsed.data.workflowRunId);

  return {
    success: recovery.found,
    recovery
  };
});

app.post("/api/recovery/resume", async (request, reply) => {
  const parsed = recoverySchema.safeParse(request.body);

  if (!parsed.success) {
    return reply.code(400).send({
      success: false,
      error: "Invalid workflowRunId",
      details: parsed.error.flatten()
    });
  }

  try {
    const result = await recoverWorkflow(parsed.data.workflowRunId);

    return result;
  } catch (error) {
    request.log.error(error);

    return reply.code(400).send({
      success: false,
      error: "Recovery request failed."
    });
  }
});

// REPAIR APPLICATION IS FAIL-CLOSED UNTIL PROPOSAL-BOUND APPROVAL IS IMPLEMENTED.
app.post("/api/repair/approve", async (_request, reply) => {
  return reply.code(409).send({
    success: false,
    error: "Repair application is unavailable: the proposal-bound approval contract is not implemented."
  });
});

// AUTOMATED ACCESSIBILITY VERIFICATION
const repairVerificationSchema = z.object({
  targetUrl: z.string().url(),
  baselineScanId: z.string().regex(/^scan-\d+$/)
}).strict();

app.post("/api/repair/verify", async (request, reply) => {
  const parsed = repairVerificationSchema.safeParse(request.body);

  if (!parsed.success) {
    return reply.code(400).send({
      success: false,
      error: "Invalid verification request",
      details: parsed.error.flatten()
    });
  }

  try {
    const result = await verifyAccessibilityRepair(
      parsed.data.targetUrl,
      { baselineScanId: parsed.data.baselineScanId }
    );

    return {
      success: result.success,
      verification: result
    };
  } catch (error) {
    request.log.error({ error }, "Repair verification failed");
    if (error instanceof InvalidVerificationBaselineError) {
      return reply.code(400).send({
        success: false,
        verified: false,
        error: "Verification not completed: a valid persisted baseline is required."
      });
    }

    return reply.code(500).send({
      success: false,
      verified: false,
      error: "Verification failed."
    });
  }
  });
  return app;
}

const start = async () => {
  const app = createApiApp();
  try {
    const port = Number(process.env.PORT || 8000);
    const host = process.env.HOST || "127.0.0.1";

    await app.listen({ port, host });
    console.log(`Accessibility Guardian API running at http://${host}:${port}`);
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }
};

if (require.main === module) {
  void start();
}





