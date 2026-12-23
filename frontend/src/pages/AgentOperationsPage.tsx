import { useMemo } from "react";
import { Button, Chip, Disclosure, EmptyState, JsonBlock, MetricTile, Notice, PageHeader, Panel, cx } from "../components/ui";
import { Icon } from "../components/Icons";
import { useSession } from "../session/SessionContext";
import { asArray } from "../services/extract";
import { collectDetective, collectEngineer, impactTone } from "../services/agents";
import type { DetectiveFinding, DetectiveResult, EngineerResult } from "../services/types";

export function AgentOperationsPage() {
  const { mission, missionPhase, navigate } = useSession();

  const detective = useMemo<DetectiveResult | null>(() => collectDetective(mission), [mission]);
  const engineer = useMemo<EngineerResult | null>(() => collectEngineer(mission), [mission]);

  const running = missionPhase === "submitting" || missionPhase === "running";
  const findings = detective?.findings ?? [];
  const proposals = engineer?.proposals ?? [];

  return (
    <>
      <PageHeader
        eyebrow="Autonomous agents"
        title="Agent Operations"
        description={<>Results returned by the two agents inside the Omega workflow. The agents are not background daemons — these are the exact outputs of the last completed run in this tab.</>}
        status={<Chip tone={running ? "cyan" : mission ? "good" : "neutral"}>{running ? "Mission running" : mission ? `Run ${mission.status}` : "Idle"}</Chip>}
        actions={<Button variant="ghost" onClick={() => navigate("mission")}>Launch a mission <Icon name="arrow" size={14} /></Button>}
      />

      {!mission && !running && (
        <Notice tone="info" role="status">
          No Omega mission has completed in this session. Launch one from Mission Control to receive real detective
          and engineer output — this page never invents agent activity.
        </Notice>
      )}

      <div className="split-2">
        <Panel
          id="detective"
          eyebrow="Agent 01"
          title="Accessibility Detective"
          description="Inspects scan findings, investigates barriers, prioritizes by impact, collects evidence and identifies affected elements."
          actions={<Chip tone="cyan">detective</Chip>}
        >
          {!detective ? (
            <EmptyState
              glyph={<Icon name="search" size={20} />}
              title="No detective output yet"
              description={running ? "The workflow is still executing. Stage results appear when the run returns." : "Run an Omega mission to receive ranked investigation findings."}
            />
          ) : (
            <>
              <div className="metric-strip compact">
                <MetricTile label="Findings investigated" value={detective.totalFindings} tone="cyan" />
                <MetricTile label="Critical" value={detective.criticalFindings} tone={detective.criticalFindings ? "bad" : "good"} />
                <MetricTile label="Serious" value={detective.seriousFindings} tone={detective.seriousFindings ? "warn" : "good"} />
                <MetricTile label="Investigated at" value={<span className="mono small">{new Date(detective.investigatedAt).toLocaleTimeString()}</span>} />
              </div>

              <ol className="finding-list">
                {findings.map((finding, index) => <FindingRow key={`${finding.id}-${index}`} finding={finding} rank={index + 1} />)}
              </ol>

              <Disclosure summary="Raw detective output">
                <JsonBlock value={detective} label="accessibility_detective tool result" maxHeight={360} />
              </Disclosure>
            </>
          )}
        </Panel>

        <Panel
          id="engineer"
          eyebrow="Agent 02"
          title="Accessibility Engineer"
          description="Analyzes accessibility problems, proposes repairs, explains expected changes, requests human approval and never applies anything on its own."
          actions={<Chip tone="violet">engineer</Chip>}
        >
          {!engineer ? (
            <EmptyState
              glyph={<Icon name="repair" size={20} />}
              title="No engineer output yet"
              description={running ? "The workflow is still executing. Repair proposals appear when the run returns." : "Run an Omega mission to receive proposal-only repair plans."}
            />
          ) : (
            <>
              <div className="metric-strip compact">
                <MetricTile label="Repair plans" value={engineer.totalRepairPlans} tone="violet" />
                <MetricTile
                  label="Execution mode"
                  value={<span className="mono small" title={engineer.executionMode}>{engineer.executionMode.replace(/_/g, " ")}</span>}
                />
                <MetricTile label="Generated at" value={<span className="mono small">{new Date(engineer.generatedAt).toLocaleTimeString()}</span>} />
                <MetricTile label="Human approval" value="Required" tone="warn" />
              </div>

              {engineer.executionPolicy ? (
  <div className="policy-grid">
    <PolicyItem ok={!engineer.executionPolicy.automaticSourceModification} label="No automatic source modification" />
    <PolicyItem ok={engineer.executionPolicy.explicitHumanApprovalRequired} label="Explicit human approval required" />
    <PolicyItem ok={engineer.executionPolicy.backupRequired} label="Backup written before apply" />
    <PolicyItem ok={engineer.executionPolicy.postRepairVerificationRequired} label="Post-repair verification required" />
  </div>
) : (
  <div className="policy-grid" role="status">
    <p>Execution policy unavailable in this restored checkpoint. No repair authorization can be inferred. Run a fresh mission to obtain a verifiable execution policy.</p>
  </div>
)}

              <ul className="proposal-preview-list">
                {proposals.slice(0, 6).map((proposal, index) => (
                  <li key={`${proposal.planId}-${index}`}>
                    <div className="proposal-preview-head">
                      <Chip tone={impactTone(proposal.impact)}>{proposal.impact ?? "impact n/a"}</Chip>
                      <span className="mono">{proposal.ruleId}</span>
                      <span className="muted">{proposal.operation}</span>
                    </div>
                    <p className="muted">{proposal.repairGuidance}</p>
                  </li>
                ))}
              </ul>
              {proposals.length > 6 && <p className="muted">+ {proposals.length - 6} more plan(s) in Repair Engineering.</p>}

              <div className="action-row">
                <Button variant="primary" onClick={() => navigate("repair")}>
                  Open Repair Engineering <Icon name="arrow" size={14} />
                </Button>
              </div>

              <Disclosure summary="Raw engineer output">
                <JsonBlock value={engineer} label="accessibility_engineer tool result" maxHeight={360} />
              </Disclosure>
            </>
          )}
        </Panel>
      </div>

      {mission && (
        <Panel eyebrow="Workflow record" title="Run identifiers" description="Identifiers returned by POST /api/mission.">
          <dl className="key-values">
            <div><dt>Mission ID</dt><dd className="mono">{mission.missionId}</dd></div>
            <div><dt>Workflow run ID</dt><dd className="mono">{mission.workflowRunId}</dd></div>
            <div><dt>Status</dt><dd><Chip tone={mission.status === "succeeded" ? "good" : mission.status === "waiting" ? "warn" : "bad"}>{mission.status}</Chip></dd></div>
            <div><dt>Trace ID</dt><dd className="mono">{mission.result?.traceId ?? "—"}</dd></div>
          </dl>
          <Disclosure summary="Full mission payload">
            <JsonBlock value={mission} label="POST /api/mission response" maxHeight={400} />
          </Disclosure>
        </Panel>
      )}
    </>
  );
}

function PolicyItem({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div className={cx("policy-item", ok ? "is-on" : "is-off")}>
      <Icon name={ok ? "check" : "close"} size={14} />
      <span>{label}</span>
    </div>
  );
}

function FindingRow({ finding, rank }: { finding: DetectiveFinding; rank: number }) {
  const elements = asArray(finding.affectedElements);
  return (
    <li className="finding-row">
      <div className="finding-head">
        <span className="finding-rank" aria-hidden="true">{String(rank).padStart(2, "0")}</span>
        <Chip tone={impactTone(finding.impact)}>{finding.impact ?? "impact n/a"}</Chip>
        <h3 className="mono">{finding.id}</h3>
        <Chip tone="neutral">{finding.affectedCount ?? elements.length} element(s)</Chip>
      </div>
      <p className="muted">{finding.description}</p>
      {finding.help && <p className="finding-help">{finding.help}</p>}
      <div className="tag-row">
        {finding.tags?.map(tag => <Chip key={tag} tone={tag.startsWith("wcag") ? "violet" : "neutral"}>{tag}</Chip>)}
        {finding.priority !== undefined && <Chip tone="neutral">priority {finding.priority}</Chip>}
      </div>
    </li>
  );
}
