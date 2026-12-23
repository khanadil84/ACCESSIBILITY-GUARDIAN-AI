import { useEffect, useState } from "react";
import { Button, Chip, Disclosure, EmptyState, Field, JsonBlock, KeyValues, MetricTile, Notice, PageHeader, Panel, TextInput, cx } from "../components/ui";
import { Icon } from "../components/Icons";
import { useSession } from "../session/SessionContext";
import { inspectRecovery, resumeRecovery } from "../services/api";
import type { RecoveryInspectResponse, RecoveryResumeResponse } from "../services/types";

export function RecoveryCenterPage() {
  const { token, authState, mission, missionPhase, recordActivity, navigate, requestTimeoutMs } = useSession();

  const [workflowRunId, setWorkflowRunId] = useState("");
  const [inspection, setInspection] = useState<RecoveryInspectResponse | null>(null);
  const [resume, setResume] = useState<RecoveryResumeResponse | null>(null);
  const [busy, setBusy] = useState<"inspect" | "resume" | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!workflowRunId && mission?.workflowRunId) setWorkflowRunId(mission.workflowRunId);
  }, [mission?.workflowRunId, workflowRunId]);

  const recovery = inspection?.recovery;
  const canResume = Boolean(recovery?.found && recovery.resumable);
  const authenticated = authState === "connected";
  const running = missionPhase === "submitting" || missionPhase === "running";

  const headerChip = !inspection
    ? { tone: "neutral" as const, label: "Awaiting inspection" }
    : !recovery?.found
      ? { tone: "bad" as const, label: "Checkpoint not found" }
      : canResume
        ? { tone: "warn" as const, label: "Resumable checkpoint" }
        : { tone: "good" as const, label: "Checkpoint finished" };

  async function run(action: "inspect" | "resume") {
    if (!token || !workflowRunId.trim() || busy) return;
    setBusy(action);
    setError("");
    try {
      if (action === "inspect") {
        const response = await inspectRecovery(workflowRunId.trim(), token, 30000);
        setInspection(response);
        setResume(null);
        recordActivity({
          operation: "Recovery inspection",
          workflowRunId: workflowRunId.trim(),
          outcome: response.success ? "success" : "info",
          summary: response.recovery?.message ?? "Checkpoint inspection returned.",
          payload: response
        });
      } else {
        const response = await resumeRecovery(workflowRunId.trim(), token, requestTimeoutMs);
        setResume(response);
        recordActivity({
          operation: "Recovery resume",
          workflowRunId: workflowRunId.trim(),
          outcome: response.success ? "success" : "error",
          summary: response.success
            ? `Backend reports the resumed run finished with status ${response.result?.status ?? "unknown"}.`
            : "Backend did not report a successful resume.",
          payload: response
        });
      }
    } catch (requestError) {
      const message = requestError instanceof Error ? requestError.message : "Recovery request failed.";
      setError(message);
      recordActivity({
        operation: action === "inspect" ? "Recovery inspection" : "Recovery resume",
        workflowRunId: workflowRunId.trim(),
        outcome: "error",
        summary: "Recovery request failed.",
        error: message,
        payload: { error: message }
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Durable execution"
        title="Recovery Center"
        description="Inspect Omega checkpoints on disk and resume an interrupted workflow run. Eligibility is decided by the backend, not the interface."
        status={<Chip tone={headerChip.tone}>{headerChip.label}</Chip>}
        actions={<Button variant="ghost" onClick={() => navigate("mission")}>Mission Control <Icon name="arrow" size={14} /></Button>}
      />

      <div className="split-3">
        <Panel
          id="recovery-controls"
          eyebrow="Controls"
          title="Workflow run"
          description="POST /api/recovery/inspect and POST /api/recovery/resume"
        >
          <Field
            id="recovery-workflow-id"
            label="Workflow run ID"
            hint="Use the ID returned by a mission. Inspect reads the saved checkpoint without changing anything."
          >
            <TextInput
              id="recovery-workflow-id"
              value={workflowRunId}
              onChange={event => setWorkflowRunId(event.target.value)}
              placeholder="workflow_run_…"
              spellCheck={false}
              autoComplete="off"
            />
          </Field>

          <div className="action-row">
            <Button
              variant="secondary"
              busy={busy === "inspect"}
              busyLabel="Inspecting checkpoint…"
              disabled={!authenticated || !workflowRunId.trim() || busy !== null}
              onClick={() => void run("inspect")}
              icon={<Icon name="search" size={15} />}
            >
              Inspect checkpoint
            </Button>
            <Button
              variant="primary"
              busy={busy === "resume"}
              busyLabel="Resuming workflow…"
              disabled={!authenticated || !canResume || busy !== null}
              onClick={() => void run("resume")}
              icon={<Icon name="recovery" size={15} />}
              title={canResume ? "Resume from the saved checkpoint" : "Resume is enabled only when the backend reports a resumable checkpoint"}
            >
              Resume workflow
            </Button>
          </div>

          {!authenticated && (
            <Notice tone="warn" role="status">
              Connect an operator token to call the protected recovery endpoints.
            </Notice>
          )}
          {running && (
            <Notice tone="info" role="status">
              A mission is currently running in this tab. Resuming an older run at the same time is possible but the
              results will be recorded separately.
            </Notice>
          )}
          {inspection && !canResume && (
            <Notice tone="info" role="status">
              {!recovery?.found
                ? "No checkpoint file exists for this run ID, so there is nothing to resume."
                : "This checkpoint is already finished, so the backend will not accept a resume. Resuming is only possible for runs interrupted mid-workflow."}
            </Notice>
          )}
          {error && <Notice tone="bad">{error}</Notice>}

          <div className="hint-block">
            <strong>How eligibility works</strong>
            <ul>
              <li>The backend loads the checkpoint snapshot for the run ID.</li>
              <li><code>found: false</code> means no checkpoint file exists for that ID.</li>
              <li><code>resumable: false</code> means the saved phase is already <code>finished</code>.</li>
              <li>Resume re-runs only the nodes that had not completed.</li>
            </ul>
          </div>
        </Panel>

        <Panel
          id="recovery-state"
          eyebrow="Checkpoint state"
          title="Inspection result"
          className="panel-wide"
          actions={recovery ? <Chip tone={recovery.found ? (canResume ? "warn" : "good") : "neutral"}>{recovery.found ? "found" : "not found"}</Chip> : undefined}
        >
          {!inspection ? (
            <EmptyState
              glyph={<Icon name="recovery" size={20} />}
              title="No inspection yet"
              description="Enter a workflow run ID and inspect it to see checkpoint phase, superstep, completed and pending nodes."
            />
          ) : (
            <>
              <div className="metric-strip compact">
                <MetricTile label="Checkpoint" value={recovery?.found ? "Available" : "Missing"} tone={recovery?.found ? "good" : "bad"} />
                <MetricTile label="Recovery state" value={recovery?.resumable ? "Resumable" : recovery?.found ? "Finished" : "Unknown"} tone={recovery?.resumable ? "warn" : "neutral"} />
                <MetricTile label="Phase" value={<span className="mono small">{recovery?.checkpointPhase ?? "—"}</span>} />
                <MetricTile label="Superstep" value={recovery?.superstep ?? "—"} />
              </div>

              <KeyValues
                items={[
                  { label: "Workflow run ID", value: recovery?.workflowRunId ?? "—", mono: true },
                  { label: "Workflow ID", value: recovery?.workflowId ?? "not returned", mono: true },
                  { label: "Saved at", value: recovery?.savedAt ? new Date(recovery.savedAt).toLocaleString() : "—" },
                  { label: "Message", value: recovery?.message ?? "—" }
                ]}
              />

              <div className="node-groups">
                <div className="node-group">
                  <h3>Completed nodes <span>{recovery?.completedNodeIds?.length ?? 0}</span></h3>
                  <div className="tag-row">
                    {(recovery?.completedNodeIds ?? []).map(node => <Chip key={node} tone="good">{node}</Chip>)}
                    {(!recovery?.completedNodeIds || recovery.completedNodeIds.length === 0) && <span className="muted">none reported</span>}
                  </div>
                </div>
                <div className="node-group">
                  <h3>Pending nodes <span>{recovery?.nextNodeIds?.length ?? 0}</span></h3>
                  <div className="tag-row">
                    {(recovery?.nextNodeIds ?? []).map(node => <Chip key={node} tone="warn">{node}</Chip>)}
                    {(!recovery?.nextNodeIds || recovery.nextNodeIds.length === 0) && <span className="muted">none reported</span>}
                  </div>
                </div>
              </div>

              <Disclosure summary="Raw inspection response">
                <JsonBlock value={inspection} label="POST /api/recovery/inspect" maxHeight={300} />
              </Disclosure>
            </>
          )}
        </Panel>
      </div>

      {resume && (
        <Panel
          id="recovery-resume"
          eyebrow="Resume operation"
          title="Backend recovery response"
          description="Displayed exactly as returned. Success is claimed only when the backend reports it."
          actions={<Chip tone={resume.success ? "good" : "bad"}>{resume.success ? "success: true" : "success: false"}</Chip>}
        >
          <div className="metric-strip compact">
            <MetricTile label="Backend success" value={String(resume.success)} tone={resume.success ? "good" : "bad"} />
            <MetricTile label="Resumed run status" value={<span className="mono small">{resume.result?.status ?? "not returned"}</span>} />
            <MetricTile label="Steps recorded" value={resume.result?.steps?.length ?? "—"} />
            <MetricTile label="Supersteps" value={resume.result?.supersteps ?? "—"} />
          </div>
          <Notice tone={resume.success ? "good" : "bad"} role="status">
            {resume.success
              ? "The backend reported a successful recovery. Verify the outcome in Verification Lab before treating repairs as complete."
              : "The backend did not report a successful recovery. Inspect the payload below before retrying."}
          </Notice>
          <JsonBlock value={resume} label="POST /api/recovery/resume" maxHeight={420} />
        </Panel>
      )}
    </>
  );
}
