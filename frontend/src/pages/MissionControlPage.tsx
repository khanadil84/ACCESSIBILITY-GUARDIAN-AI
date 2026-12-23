import { useMemo, useState } from "react";
import { Button, Chip, Disclosure, EmptyState, Field, JsonBlock, MetricTile, Notice, PageHeader, Panel, TextInput, cx } from "../components/ui";
import { Icon } from "../components/Icons";
import { useSession } from "../session/SessionContext";
import type { MissionPhase, WorkflowStepResult } from "../services/types";

const PHASE_LABEL: Record<MissionPhase, string> = {
  idle: "No mission in this session",
  submitting: "Submitting to backend",
  running: "Workflow running",
  succeeded: "Workflow succeeded",
  failed: "Workflow failed",
  waiting: "Workflow waiting"
};

const PHASE_TONE: Record<MissionPhase, "neutral" | "cyan" | "good" | "bad" | "warn"> = {
  idle: "neutral",
  submitting: "cyan",
  running: "cyan",
  succeeded: "good",
  failed: "bad",
  waiting: "warn"
};

function formatDuration(ms?: number): string {
  if (ms === undefined || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${ms} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${(seconds - minutes * 60).toFixed(0)}s`;
}

function stepDuration(step: WorkflowStepResult): string {
  const start = Date.parse(step.startedAt);
  const end = Date.parse(step.endedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return "—";
  return formatDuration(end - start);
}

export function MissionControlPage() {
  const {
    health, targetUrl, setTargetUrl, scan, scanBusy, scanError, executeScan,
    mission, missionPhase, missionError, missionTiming, executeMission,
    activity, navigate, authState, requestTimeoutMs
  } = useSession();
  const [urlError, setUrlError] = useState("");

  const steps = useMemo(() => mission?.result?.steps ?? [], [mission]);
  const requiresOperator = authState !== "connected";

  function validate(): boolean {
    try {
      const parsed = new URL(targetUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error();
      setUrlError("");
      return true;
    } catch {
      setUrlError("Enter an absolute http:// or https:// URL.");
      return false;
    }
  }

  async function onScan() {
    if (!validate()) return;
    await executeScan(targetUrl);
  }

  async function onMission() {
    if (!validate()) return;
    await executeMission(targetUrl);
  }

  const running = scanBusy || missionPhase === "submitting" || missionPhase === "running";
  const summary = scan?.report?.summary;

  return (
    <>
      <PageHeader
        eyebrow="Autonomous accessibility engineering"
        title="Mission Control"
        description={<>Command real scans and Omega missions against an authorized target. Every value below is returned by the live backend — nothing is simulated.</>}
        status={
          <div className="health-readout">
            <span className={cx("status-dot", health.state)} aria-hidden="true" />
            <span>
              <strong>{health.state === "online" ? "Backend online" : health.state === "offline" ? "Backend unreachable" : "Checking backend"}</strong>
              <small>{health.project ?? "GET /health"}{health.checkedAt ? ` · checked ${new Date(health.checkedAt).toLocaleTimeString()}` : ""}</small>
            </span>
          </div>
        }
      />

      <div className="metric-strip">
        <MetricTile label="Mission status" value={<Chip tone={PHASE_TONE[missionPhase]}>{PHASE_LABEL[missionPhase]}</Chip>} tone={PHASE_TONE[missionPhase]} />
        <MetricTile label="Mission ID" value={<span className="mono truncate">{mission?.missionId ?? "—"}</span>} hint={mission ? `target ${mission.result?.workflowId ?? "accessibility-guardian-mission"}` : "assigned on launch"} />
        <MetricTile label="Omega workflow run" value={<span className="mono truncate">{mission?.workflowRunId ?? "—"}</span>} hint={mission ? `${steps.length} step(s) recorded` : "returned by POST /api/mission"} />
        <MetricTile label="Execution duration" value={formatDuration(missionTiming?.durationMs)} hint={missionTiming?.endedAt ? `ended ${new Date(missionTiming.endedAt).toLocaleTimeString()}` : "client-measured round trip"} />
      </div>

      <div className="split-2">
        <Panel
          id="launch-console"
          eyebrow="Launch console"
          title="Target and execution"
          description="POST /api/scan runs a single Axe scan. POST /api/mission runs the durable scan → detective → engineer workflow."
        >
          <Field
            id="mission-target-url"
            label="Mission URL"
            hint="Only scan targets you are authorized to assess. The local demo origin is allowed by the backend development allowlist."
            error={urlError}
          >
            <div className="input-icon-row">
              <Icon name="external" size={15} className="input-icon" />
              <TextInput
                id="mission-target-url"
                type="url"
                inputMode="url"
                autoComplete="url"
                spellCheck={false}
                value={targetUrl}
                onChange={event => setTargetUrl(event.target.value)}
                placeholder="https://your-authorized-site.example"
                aria-describedby="mission-target-url-hint"
              />
            </div>
          </Field>

          <div className="action-row">
            <Button
              variant="secondary"
              icon={<Icon name="search" size={15} />}
              busy={scanBusy}
              busyLabel="Scanning target…"
              disabled={running || !targetUrl}
              onClick={() => void onScan()}
            >
              Run accessibility scan
            </Button>
            <Button
              variant="primary"
              icon={<Icon name="mission" size={15} />}
              busy={missionPhase === "submitting" || missionPhase === "running"}
              busyLabel="Mission running…"
              disabled={running || !targetUrl}
              onClick={() => void onMission()}
            >
              Launch Omega mission
            </Button>
          </div>

          {requiresOperator && (
            <Notice tone="warn" role="status">
              Protected endpoints require a Bearer token. Connect an operator token in{" "}
              <button type="button" className="link-button" onClick={() => navigate("settings")}>System Settings</button>{" "}
              before launching work.
            </Notice>
          )}

          {scanBusy && (
            <p className="inline-status" role="status">
              Backend is driving a headless browser against the target. Keep this tab open; the request times out after {Math.round(requestTimeoutMs / 1000)}s.
            </p>
          )}
          {(missionPhase === "submitting" || missionPhase === "running") && (
            <p className="inline-status" role="status">
              Omega is executing the workflow with durable checkpoints. Keep this tab open until the run returns.
            </p>
          )}

          {scanError && <Notice tone="bad">{scanError}</Notice>}
          {missionError && <Notice tone="bad">{missionError}</Notice>}

          {scan && (
            <div className="inline-result">
              <div className="inline-result-head">
                <Chip tone="cyan">Scan complete</Chip>
                <span className="mono">{scan.report?.scanId}</span>
                <span className="muted">{scan.report?.targetUrl}</span>
              </div>
              <div className="mini-metrics">
                <span><strong className="bad-text">{summary?.violations ?? "—"}</strong> violations</span>
                <span><strong className="good-text">{summary?.passes ?? "—"}</strong> passes</span>
                <span><strong className="warn-text">{summary?.incomplete ?? "—"}</strong> incomplete</span>
                <span><strong>{summary?.inapplicable ?? "—"}</strong> inapplicable</span>
              </div>
              <Button variant="ghost" onClick={() => navigate("intelligence")}>
                Open Accessibility Intelligence <Icon name="arrow" size={14} />
              </Button>
            </div>
          )}
        </Panel>

        <Panel
          id="mission-stages"
          eyebrow="Omega workflow"
          title="Recorded stages"
          description="Step records exactly as returned in the workflow run output."
          actions={mission ? <Chip tone={PHASE_TONE[missionPhase]}>{mission.status}</Chip> : undefined}
        >
          {steps.length === 0 ? (
            <EmptyState
              glyph={<Icon name="terminal" size={20} />}
              title="No workflow stages yet"
              description="Launch a mission to receive the real stage records: scan, detective and engineer, each with status, superstep and timing."
              action={<Button variant="ghost" onClick={() => document.getElementById("mission-target-url")?.focus()}>Set a target URL</Button>}
            />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <caption className="sr-only">Workflow stages returned by the Omega mission</caption>
                <thead>
                  <tr>
                    <th scope="col">Stage</th>
                    <th scope="col">Kind</th>
                    <th scope="col">Status</th>
                    <th scope="col">Superstep</th>
                    <th scope="col">Duration</th>
                  </tr>
                </thead>
                <tbody>
                  {steps.map(step => (
                    <tr key={`${step.nodeId}-${step.superstep}`}>
                      <th scope="row" className="mono">{step.nodeId}</th>
                      <td><span className="muted">{step.kind}</span></td>
                      <td>
                        <Chip tone={step.status === "succeeded" ? "good" : step.status === "failed" ? "bad" : step.status === "waiting" ? "warn" : "neutral"}>
                          {step.status}
                        </Chip>
                        {step.error && <span className="cell-note">{step.error}</span>}
                      </td>
                      <td className="mono">{step.superstep}</td>
                      <td className="mono">{stepDuration(step)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {mission && (
            <div className="stage-meta">
              <span>Started <time dateTime={mission.result.startedAt}>{new Date(mission.result.startedAt).toLocaleString()}</time></span>
              <span>Ended <time dateTime={mission.result.endedAt}>{new Date(mission.result.endedAt).toLocaleString()}</time></span>
              <span>Supersteps {mission.result.supersteps}</span>
              <span>Trace <code>{mission.result.traceId}</code></span>
            </div>
          )}

          {mission && (
            <Disclosure summary="Raw mission response">
              <JsonBlock value={mission} label="POST /api/mission response" maxHeight={340} />
            </Disclosure>
          )}
        </Panel>
      </div>

      <Panel
        id="recent-activity"
        eyebrow="Session activity"
        title="Recent operations"
        description="Responses received during this tab session only. Nothing is persisted by the dashboard."
        actions={<Button variant="ghost" onClick={() => navigate("activity")}>Full log <Icon name="arrow" size={14} /></Button>}
      >
        {activity.length === 0 ? (
          <EmptyState
            glyph={<Icon name="activity" size={20} />}
            title="No operations recorded yet"
            description="Run a scan or launch a mission and the real backend responses will be listed here with timestamps and identifiers."
          />
        ) : (
          <ul className="activity-mini">
            {activity.slice(0, 5).map(entry => (
              <li key={entry.id}>
                <span className={cx("activity-dot", entry.outcome)} aria-hidden="true" />
                <div className="activity-mini-body">
                  <div className="activity-mini-head">
                    <strong>{entry.operation}</strong>
                    <time dateTime={entry.timestamp}>{new Date(entry.timestamp).toLocaleTimeString()}</time>
                  </div>
                  <p className="muted">{entry.summary}</p>
                  <div className="activity-mini-tags">
                    {entry.scanId && <Chip tone="neutral"><code>{entry.scanId}</code></Chip>}
                    {entry.missionId && <Chip tone="neutral"><code>{entry.missionId}</code></Chip>}
                    {entry.workflowRunId && <Chip tone="violet"><code>{entry.workflowRunId}</code></Chip>}
                    {entry.error && <Chip tone="bad">error</Chip>}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
