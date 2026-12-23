import { Button, Chip, Disclosure, EmptyState, JsonBlock, PageHeader, Panel, cx } from "../components/ui";
import { Icon } from "../components/Icons";
import { useSession } from "../session/SessionContext";
import type { ActivityEntry } from "../services/types";

const OUTCOME_TONE = {
  success: "good",
  error: "bad",
  info: "neutral"
} as const;

export function ActivityPage() {
  const { activity, clearActivity, navigate } = useSession();

  const counts = activity.reduce(
    (accumulator, entry) => {
      accumulator[entry.outcome] += 1;
      return accumulator;
    },
    { success: 0, error: 0, info: 0 }
  );

  return (
    <>
      <PageHeader
        eyebrow="Session record"
        title="Mission Activity"
        description="Every backend response received during this tab session, with timestamps, identifiers and errors. There is no server-side history API, so this log lives only in memory."
        status={<Chip tone="neutral">{activity.length} entries</Chip>}
        actions={
          <>
            <Button variant="ghost" disabled={activity.length === 0} onClick={clearActivity}>Clear session log</Button>
            <Button variant="secondary" onClick={() => navigate("mission")}>New operation</Button>
          </>
        }
      />

      <div className="metric-strip">
        <div className="metric-tile metric-good"><span className="metric-label">Successful responses</span><strong className="metric-value">{counts.success}</strong><span className="metric-hint">backend confirmed the operation</span></div>
        <div className="metric-tile metric-bad"><span className="metric-label">Failed operations</span><strong className="metric-value">{counts.error}</strong><span className="metric-hint">error returned or thrown</span></div>
        <div className="metric-tile metric-neutral"><span className="metric-label">Informational</span><strong className="metric-value">{counts.info}</strong><span className="metric-hint">no pass/fail semantics</span></div>
        <div className="metric-tile metric-neutral"><span className="metric-label">Storage</span><strong className="metric-value">Memory</strong><span className="metric-hint">cleared on tab close</span></div>
      </div>

      <Panel
        id="activity-log"
        eyebrow="Operations"
        title="Session activity log"
        description="Newest first. Expand any entry to read the exact payload returned by the API."
      >
        {activity.length === 0 ? (
          <EmptyState
            glyph={<Icon name="activity" size={20} />}
            title="Nothing recorded yet"
            description="Scans, missions, recovery calls, repair approvals and verifications appear here as soon as the backend answers."
            action={<Button variant="primary" onClick={() => navigate("mission")}>Go to Mission Control</Button>}
          />
        ) : (
          <ol className="activity-log">
            {activity.map(entry => <ActivityRow key={entry.id} entry={entry} />)}
          </ol>
        )}
      </Panel>
    </>
  );
}

function ActivityRow({ entry }: { entry: ActivityEntry }) {
  return (
    <li className="activity-row">
      <span className={cx("activity-rail", entry.outcome)} aria-hidden="true" />
      <div className="activity-content">
        <div className="activity-topline">
          <div className="activity-title">
            <Chip tone={OUTCOME_TONE[entry.outcome]}>{entry.outcome}</Chip>
            <strong>{entry.operation}</strong>
            <time dateTime={entry.timestamp}>{new Date(entry.timestamp).toLocaleString()}</time>
          </div>
        </div>

        <p className="activity-summary">{entry.summary}</p>
        {entry.error && <p className="activity-error"><Icon name="alert" size={13} /> {entry.error}</p>}

        <div className="activity-meta-grid">
          {entry.targetUrl && <span><b>Target</b><code>{entry.targetUrl}</code></span>}
          {entry.scanId && <span><b>Scan</b><code>{entry.scanId}</code></span>}
          {entry.missionId && <span><b>Mission</b><code>{entry.missionId}</code></span>}
          {entry.workflowRunId && <span><b>Workflow</b><code>{entry.workflowRunId}</code></span>}
          <span><b>Recorded</b><code>{new Date(entry.timestamp).toISOString()}</code></span>
        </div>

        <Disclosure summary="Raw response payload">
          <JsonBlock value={entry.payload} label={`${entry.operation} payload`} maxHeight={320} />
        </Disclosure>
      </div>
    </li>
  );
}
