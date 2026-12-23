import { loadCheckpoint } from "../omega/checkpoint";
import { resumeAccessibilityWorkflow } from "../omega/workflow";

export function inspectRecovery(workflowRunId: string) {
  const snapshot = loadCheckpoint(workflowRunId);

  if (!snapshot) {
    return {
      found: false,
      resumable: false,
      workflowRunId,
      message: "No checkpoint found"
    };
  }

  const checkpoint = snapshot.checkpoint;
  const resumable = checkpoint.phase !== "finished";

  return {
    found: true,
    resumable,
    workflowId: snapshot.workflowId,
    workflowRunId: snapshot.workflowRunId,
    savedAt: snapshot.savedAt,
    checkpointPhase: checkpoint.phase,
    superstep: checkpoint.superstep,
    completedNodeIds: checkpoint.completedNodeIds,
    nextNodeIds: checkpoint.nextNodeIds,
    message: resumable
      ? "Workflow can be resumed from its checkpoint"
      : "Workflow has already finished"
  };
}

export async function recoverWorkflow(workflowRunId: string) {
  const recovery = inspectRecovery(workflowRunId);

  if (!recovery.found) {
    throw new Error("No checkpoint found for this workflow");
  }

  if (!recovery.resumable) {
    throw new Error("Workflow is already finished; recovery is unnecessary");
  }

  const result = await resumeAccessibilityWorkflow(workflowRunId);

  return {
    success: result.status === "succeeded",
    recovery,
    result
  };
}
