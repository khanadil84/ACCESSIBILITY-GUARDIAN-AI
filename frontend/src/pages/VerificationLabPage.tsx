import { useEffect, useState } from "react";
import { Button, Chip, Disclosure, EmptyState, Field, JsonBlock, KeyValues, MetricTile, Notice, PageHeader, Panel, TextInput, cx } from "../components/ui";
import { Icon } from "../components/Icons";
import { useSession } from "../session/SessionContext";
import { verifyRepair } from "../services/api";
import type { VerificationResponse } from "../services/types";

export function VerificationLabPage() {
  const { token, authState, scan, targetUrl, recordActivity, navigate, requestTimeoutMs } = useSession();

  const [verificationUrl, setVerificationUrl] = useState(targetUrl);
  const [baselineScanId, setBaselineScanId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [response, setResponse] = useState<VerificationResponse | null>(null);

  useEffect(() => {
    if (scan?.report?.scanId) setBaselineScanId(scan.report.scanId);
    if (scan?.report?.targetUrl) setVerificationUrl(scan.report.targetUrl);
  }, [scan]);

  const authenticated = authState === "connected";
  const ready = authenticated && verificationUrl.trim().length > 0 && baselineScanId.trim().length > 0;

  async function run() {
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await verifyRepair({
        targetUrl: verificationUrl.trim(),
        baselineScanId: baselineScanId.trim()
      }, token, requestTimeoutMs);
      setResponse(result);
      recordActivity({
        operation: "Repair verification",
        targetUrl: verificationUrl.trim(),
        scanId: result.verification?.evidence?.after?.scanId,
        outcome: result.success ? "success" : "info",
        summary: result.verification
          ? `${result.verification.success ? "Verified" : "Not yet verified"} — baseline ${result.verification.violationsBefore}, after scan ${result.verification.violationsAfter}. ${result.verification.message}`
          : "Verification response received.",
        payload: result
      });
    } catch (requestError) {
      const message = requestError instanceof Error ? requestError.message : "Verification request failed.";
      setError(message);
      recordActivity({
        operation: "Repair verification",
        targetUrl: verificationUrl.trim(),
        outcome: "error",
        summary: "POST /api/repair/verify failed.",
        error: message,
        payload: { error: message }
      });
    } finally {
      setBusy(false);
    }
  }

  const verification = response?.verification;

  return (
    <>
      <PageHeader
        eyebrow="Post-repair evidence"
        title="Verification Lab"
        description="Re-scan the target and compare the result against a baseline the backend stored as evidence. Nothing here is inferred by the interface."
        status={<Chip tone="violet"><Icon name="verification" size={12} /> Persisted rule-ID comparison</Chip>}
        actions={<Button variant="ghost" onClick={() => navigate("intelligence")}>Scan findings <Icon name="arrow" size={14} /></Button>}
      />

      <div className="split-3">
        <Panel
          id="verification-controls"
          eyebrow="Configuration"
          title="Baseline and target"
          description="POST /api/repair/verify accepts exactly one baseline form."
        >
          <Field id="verification-url" label="Target URL" hint="Must match the URL recorded in the baseline evidence.">
            <TextInput
              id="verification-url"
              type="url"
              value={verificationUrl}
              onChange={event => setVerificationUrl(event.target.value)}
              placeholder="http://127.0.0.1:4173/"
              spellCheck={false}
            />
          </Field>

          <Field
            id="verification-baseline"
            label="Baseline scan ID"
            hint="Returned by a scan and persisted by the backend as evidence."
          >
            <div className="input-action-row">
              <TextInput
                id="verification-baseline"
                value={baselineScanId}
                onChange={event => setBaselineScanId(event.target.value)}
                placeholder="scan-…"
                spellCheck={false}
              />
              <Button
                variant="ghost"
                disabled={!scan?.report?.scanId}
                onClick={() => scan?.report?.scanId && setBaselineScanId(scan.report.scanId)}
              >
                Use latest
              </Button>
            </div>
          </Field>

          <div className="action-row">
            <Button
              variant="primary"
              busy={busy}
              busyLabel="Scanning and comparing…"
              disabled={!ready}
              onClick={() => void run()}
              icon={<Icon name="verification" size={15} />}
            >
              Run verification
            </Button>
          </div>

          {!authenticated && (
            <Notice tone="warn" role="status">Connect an operator token to run verification.</Notice>
          )}
          {error && <Notice tone="bad">{error}</Notice>}

          <div className="hint-block">
            <strong>Mode differences</strong>
            <ul>
              <li>The backend requires persisted scan evidence, compares rule ID sets, and reports resolved, remaining and newly introduced rules.</li>
              <li>Missing or invalid baseline evidence is rejected as unverified; a caller-supplied count cannot establish success.</li>
            </ul>
          </div>
        </Panel>

        <Panel
          id="verification-result"
          eyebrow="Result"
          title="Comparison outcome"
          className="panel-wide"
          actions={verification ? <Chip tone={verification.success ? "good" : "bad"}>{verification.success ? "success" : "not clean"}</Chip> : undefined}
        >
          {!verification ? (
            <EmptyState
              glyph={<Icon name="verification" size={20} />}
              title="No verification run yet"
              description="Choose a baseline and run a verification to receive resolved, remaining and newly introduced rule IDs from a fresh scan."
            />
          ) : (
            <>
              <div className="mode-banner">
                <Chip tone="good">
                  {verification.verificationMode}
                </Chip>
                <p className="muted">{verification.message}</p>
              </div>

              <div className="metric-strip compact">
                <MetricTile label="Violations before" value={verification.violationsBefore} />
                <MetricTile label="Violations after" value={verification.violationsAfter} tone={verification.violationsAfter === 0 ? "good" : verification.violationsAfter > verification.violationsBefore ? "bad" : "warn"} />
                <MetricTile label="Resolved rules" value={verification.resolvedRuleIds.length} tone="good" />
                <MetricTile label="New rules" value={verification.newlyIntroducedRuleIds.length} tone={verification.newlyIntroducedRuleIds.length ? "bad" : "good"} />
              </div>

              <div className="rule-columns">
                <RuleColumn title="Baseline violations" tone="neutral" ids={verification.evidence.baseline.ruleIds ?? []} />
                <RuleColumn title="Resolved" tone="good" ids={verification.resolvedRuleIds} />
                <RuleColumn title="Remaining" tone="warn" ids={verification.remainingRuleIds} />
                <RuleColumn title="Newly introduced" tone="bad" ids={verification.newlyIntroducedRuleIds} />
              </div>

              <KeyValues
                items={[
                  {
                    label: "Baseline evidence",
                    value: `${verification.evidence.baseline.scanId} · ${verification.evidence.baseline.scannedAt ? new Date(verification.evidence.baseline.scannedAt).toLocaleString() : "time unknown"} · persisted local JSON · ${verification.evidence.baseline.integrityProtected ? "tamper-protected" : "not tamper-protected"}`,
                    mono: true
                  },
                  { label: "Post-repair scan", value: `${verification.evidence.after.scanId} · ${verification.evidence.after.scannedAt ? new Date(verification.evidence.after.scannedAt).toLocaleString() : "—"}`, mono: true },
                  { label: "Rule comparison available", value: String(verification.ruleComparisonAvailable) },
                  { label: "Verified at", value: new Date(verification.verifiedAt).toLocaleString() }
                ]}
              />

              <Disclosure summary="Structured verification evidence">
                <JsonBlock value={response} label="POST /api/repair/verify response" maxHeight={420} />
              </Disclosure>
            </>
          )}
        </Panel>
      </div>

      <p className="limitation-note">
        <strong>Limitations:</strong> verification compares automated Axe rule IDs. It does not prove that each
        affected node, user journey or assistive-technology path is repaired, and
        it is not a WCAG certification. Manual review remains mandatory.
      </p>
    </>
  );
}

function RuleColumn({ title, tone, ids }: { title: string; tone: "neutral" | "good" | "warn" | "bad"; ids: string[] }) {
  return (
    <div className={cx("rule-column", `rule-column-${tone}`)}>
      <h3>{title}<span>{ids.length}</span></h3>
      {ids.length === 0 ? (
        <p className="muted">none</p>
      ) : (
        <ul>
          {ids.map(id => <li key={id}><code>{id}</code></li>)}
        </ul>
      )}
    </div>
  );
}
