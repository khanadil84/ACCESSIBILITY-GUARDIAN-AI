import { useState } from "react";
import { Button, Chip, Disclosure, Field, JsonBlock, KeyValues, Notice, PageHeader, Panel, TextInput, cx } from "../components/ui";
import { Icon } from "../components/Icons";
import { useSession } from "../session/SessionContext";

const ENDPOINTS: Array<{ method: string; path: string; auth: boolean; purpose: string }> = [
  { method: "GET", path: "/health", auth: false, purpose: "Liveness and project identity" },
  { method: "POST", path: "/api/scan", auth: true, purpose: "Single Axe scan with persisted evidence" },
  { method: "POST", path: "/api/mission", auth: true, purpose: "Omega scan → detective → engineer workflow" },
  { method: "GET", path: "/api/mission/last", auth: true, purpose: "Read-only restore of the last completed mission" },
  { method: "POST", path: "/api/recovery/inspect", auth: true, purpose: "Read a workflow checkpoint" },
  { method: "POST", path: "/api/recovery/resume", auth: true, purpose: "Resume from a checkpoint" },
  { method: "POST", path: "/api/repair/approve", auth: true, purpose: "Apply one human-approved repair" },
  { method: "POST", path: "/api/repair/verify", auth: true, purpose: "Compare a fresh scan with a baseline" }
];

const POLL_OPTIONS = [5000, 15000, 30000, 60000];
const TIMEOUT_OPTIONS = [30000, 60000, 180000, 300000, 600000];

export function SettingsPage() {
  const {
    authState, authMessage, authError, connect, disconnect, token,
    health, refreshHealth, healthPollMs, setHealthPollMs,
    requestTimeoutMs, setRequestTimeoutMs, resetSession, activity, scan, mission, recordActivity
  } = useSession();

  const [candidate, setCandidate] = useState("");
  const [localMessage, setLocalMessage] = useState("");

  const authenticated = authState === "connected";

  async function onConnect() {
    setLocalMessage("");
    const ok = await connect(candidate);
    if (ok) {
      setCandidate("");
      setLocalMessage("Token accepted. It is held in memory for this tab only.");
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Operator and connection"
        title="System Settings"
        description="Manage the operator session, request behaviour and dashboard state. Secrets never leave the browser memory."
        status={<Chip tone={authenticated ? "cyan" : "neutral"}>{authenticated ? "Operator linked" : "No operator token"}</Chip>}
      />

      <div className="split-2">
        <Panel
          id="operator-session"
          eyebrow="Authentication"
          title="Operator token"
          description="All endpoints except /health require Bearer authentication."
        >
          <Field
            id="operator-token"
            label="Bearer token"
            hint="Held in React state only. Never written to localStorage, sessionStorage, URLs or logs."
            error={authError || undefined}
          >
            <TextInput
              id="operator-token"
              type="password"
              autoComplete="new-password"
              spellCheck={false}
              value={candidate}
              onChange={event => {
                setCandidate(event.target.value);
                setLocalMessage("");
              }}
              placeholder="Paste the operator token issued by the backend"
              disabled={authenticated}
            />
          </Field>

          <div className="action-row">
            {authenticated ? (
              <Button variant="secondary" onClick={disconnect} icon={<Icon name="close" size={15} />}>Disconnect</Button>
            ) : (
              <Button variant="primary" busy={authState === "connecting"} busyLabel="Verifying token…" disabled={!candidate.trim()} onClick={() => void onConnect()} icon={<Icon name="lock" size={15} />}>
                Connect
              </Button>
            )}
            <Button variant="ghost" onClick={() => void refreshHealth()}>Check backend health</Button>
          </div>

          {(authMessage || localMessage) && <Notice tone={authenticated ? "good" : "warn"} role="status">{authMessage || localMessage}</Notice>}

          <ul className="assurance-list">
            <li><Icon name="check" size={14} /> Session-only storage in component memory</li>
            <li><Icon name="check" size={14} /> Authorization header attached per request</li>
            <li><Icon name="check" size={14} /> Rejected tokens are cleared automatically on 401</li>
            <li><Icon name="check" size={14} /> No token in build output, URLs or console logs</li>
          </ul>

          <KeyValues
            items={[
              { label: "Session state", value: authState },
              { label: "Token length", value: token ? `${token.length} characters` : "not set" },
              { label: "Backend principal", value: authenticated ? "resolved server-side from Bearer token" : "—" }
            ]}
          />
        </Panel>

        <Panel
          id="connection-settings"
          eyebrow="Transport"
          title="Connection and timing"
          description="Vite proxies /api and /health to the Fastify backend on port 8000 during development."
        >
          <div className="metric-strip compact">
            <div className={cx("metric-tile", health.state === "online" ? "metric-good" : health.state === "offline" ? "metric-bad" : "metric-neutral")}>
              <span className="metric-label">Backend</span>
              <strong className="metric-value">{health.state}</strong>
              <span className="metric-hint">{health.checkedAt ? new Date(health.checkedAt).toLocaleTimeString() : "not checked yet"}</span>
            </div>
            <div className="metric-tile metric-neutral">
              <span className="metric-label">Project</span>
              <strong className="metric-value small-value">{health.project ?? "—"}</strong>
              <span className="metric-hint">GET /health</span>
            </div>
          </div>

          {health.error && <Notice tone="bad">{health.error}</Notice>}

          <Field id="health-poll" label="Health poll interval" hint="How often the dashboard re-checks GET /health.">
            <select
              id="health-poll"
              className="input select"
              value={healthPollMs}
              onChange={event => setHealthPollMs(Number(event.target.value))}
            >
              {POLL_OPTIONS.map(option => (
                <option key={option} value={option}>{option / 1000} seconds</option>
              ))}
            </select>
          </Field>

          <Field id="request-timeout" label="Request timeout" hint="Applied to scan, mission, resume and verification calls before the client aborts.">
            <select
              id="request-timeout"
              className="input select"
              value={requestTimeoutMs}
              onChange={event => setRequestTimeoutMs(Number(event.target.value))}
            >
              {TIMEOUT_OPTIONS.map(option => (
                <option key={option} value={option}>{option >= 60000 ? `${option / 60000} minutes` : `${option / 1000} seconds`}</option>
              ))}
            </select>
          </Field>

          <Notice tone="info" role="status">
            Aborting a timed-out request does not stop backend work. If a mission exceeds the timeout, inspect its
            workflow run in the Recovery Center instead of resubmitting.
          </Notice>
        </Panel>
      </div>

      <Panel
        id="endpoint-reference"
        eyebrow="API surface"
        title="Endpoint reference"
        description="Exact routes implemented by the Fastify backend."
      >
        <div className="table-wrap">
          <table className="data-table">
            <caption className="sr-only">Backend endpoints, authentication requirement and purpose</caption>
            <thead>
              <tr>
                <th scope="col">Method</th>
                <th scope="col">Path</th>
                <th scope="col">Auth</th>
                <th scope="col">Purpose</th>
              </tr>
            </thead>
            <tbody>
              {ENDPOINTS.map(endpoint => (
                <tr key={`${endpoint.method} ${endpoint.path}`}>
                  <td><Chip tone={endpoint.method === "GET" ? "neutral" : "cyan"}>{endpoint.method}</Chip></td>
                  <th scope="row" className="mono">{endpoint.path}</th>
                  <td>{endpoint.auth ? <Chip tone="violet">Bearer</Chip> : <Chip tone="good">public</Chip>}</td>
                  <td><span className="muted">{endpoint.purpose}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="split-2">
        <Panel eyebrow="Session data" title="Stored dashboard state" description="Everything below lives in memory for this tab.">
          <KeyValues
            items={[
              { label: "Activity entries", value: String(activity.length) },
              { label: "Latest scan", value: scan?.report?.scanId ?? "none" , mono: true},
              { label: "Latest mission", value: mission?.missionId ?? "none", mono: true },
              { label: "Target URL", value: scan?.report?.targetUrl ?? "—", mono: true }
            ]}
          />
          <div className="action-row">
            <Button
              variant="danger"
              onClick={() => {
                resetSession();
                setCandidate("");
                recordActivity({
                  operation: "Session reset",
                  outcome: "info",
                  summary: "Operator cleared in-memory dashboard state.",
                  payload: { cleared: ["token", "scan", "mission", "activity"] }
                });
              }}
              icon={<Icon name="close" size={15} />}
            >
              Clear session state
            </Button>
          </div>
          <p className="field-hint">Removes the token, scan, mission and activity log from this tab. Backend files, evidence and checkpoints are untouched.</p>
        </Panel>

        <Panel eyebrow="Product" title="About this build" description="Accessibility Guardian AI — Mission Control.">
          <ul className="assurance-list">
            <li><Icon name="shield" size={14} /> Real Fastify API, Playwright + axe-core scanner</li>
            <li><Icon name="pulse" size={14} /> Durable Omega workflow with checkpoints</li>
            <li><Icon name="lock" size={14} /> Human approval gate on every repair</li>
            <li><Icon name="verification" size={14} /> Evidence-based verification, no self-certification</li>
          </ul>
          <p className="page-lede">
            Making the digital world accessible, one night at a time.
          </p>
          <Disclosure summary="Honest limitations">
            <ul className="bullet-list">
              <li>Automated scans cover rule-based checks only; they never certify WCAG conformance.</li>
              <li>There is no mission-history list API: only the last completed mission is restored from its durable checkpoint after you reconnect, so the activity log stays session-scoped.</li>
              <li>Agent panels show results of completed runs; they do not stream a live agent thought process.</li>
              <li>Repairs touch project HTML files only — never merges, deployments or CI.</li>
            </ul>
            <JsonBlock
              value={{
                frontend: "React 18 + TypeScript + Vite 6",
                apiBase: import.meta.env.VITE_API_BASE_URL ?? "same-origin (Vite proxy)",
                backendPort: 8000,
                healthPollMs,
                requestTimeoutMs
              }}
              label="Runtime configuration"
              maxHeight={240}
            />
          </Disclosure>
        </Panel>
      </div>
    </>
  );
}
