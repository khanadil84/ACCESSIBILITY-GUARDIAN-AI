import { useMemo, useState } from "react";
import { Button, Chip, Disclosure, EmptyState, Field, JsonBlock, Meter, MetricTile, Notice, PageHeader, Panel, TextInput, cx } from "../components/ui";
import { Icon } from "../components/Icons";
import { useSession } from "../session/SessionContext";
import type { ScanViolation } from "../services/types";
import type { Tone as UiTone } from "../components/ui";

const SEVERITIES: Array<{ id: string; label: string; tone: UiTone }> = [
  { id: "critical", label: "Critical", tone: "bad" },
  { id: "serious", label: "Serious", tone: "bad" },
  { id: "moderate", label: "Moderate", tone: "warn" },
  { id: "minor", label: "Minor", tone: "info" },
  { id: "none", label: "Unspecified", tone: "neutral" }
];

function severityOf(violation: ScanViolation): string {
  return violation.impact ?? "none";
}

function toneFor(impact: string | null | undefined): UiTone {
  switch (impact) {
    case "critical":
    case "serious":
      return "bad";
    case "moderate":
      return "warn";
    case "minor":
      return "info";
    default:
      return "neutral";
  }
}

export function IntelligencePage() {
  const { scan, navigate, scanBusy } = useSession();
  const [severityFilter, setSeverityFilter] = useState<string>("all");
  const [query, setQuery] = useState("");

  const report = scan?.report;
  const violations = useMemo(() => report?.violations ?? [], [report]);
  const total = violations.length;

  const counts = useMemo(() => {
    const map: Record<string, number> = { critical: 0, serious: 0, moderate: 0, minor: 0, none: 0 };
    for (const violation of violations) map[severityOf(violation)] += 1;
    return map;
  }, [violations]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return violations.filter(violation => {
      if (severityFilter !== "all" && severityOf(violation) !== severityFilter) return false;
      if (!needle) return true;
      const haystack = [violation.id, violation.description, violation.help, ...violation.tags].join(" ").toLowerCase();
      return haystack.includes(needle);
    });
  }, [violations, severityFilter, query]);

  const wcagTags = useMemo(() => {
    const set = new Set<string>();
    for (const violation of violations) for (const tag of violation.tags) if (tag.startsWith("wcag")) set.add(tag);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [violations]);

  if (!report) {
    return (
      <>
        <PageHeader
          eyebrow="Evidence workspace"
          title="Accessibility Intelligence"
          description="Axe-core findings, severity distribution and element-level evidence from real scans executed by the backend."
        />
        <EmptyState
          glyph={<Icon name="intelligence" size={22} />}
          title="No scan evidence in this session"
          description="Run an accessibility scan from Mission Control. The scanner launches a restricted headless browser, applies WCAG 2.0/2.1/2.2 A and AA rule tags, and persists evidence on the backend."
          action={<Button variant="primary" onClick={() => navigate("mission")}>Go to Mission Control <Icon name="arrow" size={14} /></Button>}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="Evidence workspace"
        title="Accessibility Intelligence"
        description="Rule identifiers, impact ratings, affected elements and remediation guidance returned by the live Axe scan."
        status={<Chip tone="cyan"><code>{report.scanId}</code></Chip>}
        actions={<Button variant="ghost" onClick={() => navigate("mission")}>New scan</Button>}
      />

      <div className="metric-strip">
        <MetricTile label="Violations" value={report.summary.violations} tone={report.summary.violations > 0 ? "bad" : "good"} hint="rules that failed" />
        <MetricTile label="Passed checks" value={report.summary.passes} tone="good" hint="rules that passed" />
        <MetricTile label="Incomplete" value={report.summary.incomplete} tone="warn" hint="needs human review" />
        <MetricTile label="Inapplicable" value={report.summary.inapplicable} hint="rules not evaluated here" />
      </div>

      <div className="split-2">
        <Panel eyebrow="Severity distribution" title="Impact breakdown" description="Computed from the returned violation list.">
          {total === 0 ? (
            <Notice tone="good" role="status">
              This automated scan returned zero violations for the WCAG tags requested. That is a scan result, not a
              statement of conformance â€” manual and assistive-technology testing is still required.
            </Notice>
          ) : (
            <div className="meter-list">
              {SEVERITIES.map(entry => (
                <Meter key={entry.id} label={entry.label} value={counts[entry.id]} total={total} tone={entry.tone} />
              ))}
            </div>
          )}
          {wcagTags.length > 0 && (
            <div className="tag-row">
              <span className="tag-row-label">WCAG tags applied</span>
              {wcagTags.map(tag => <Chip key={tag} tone="violet">{tag}</Chip>)}
            </div>
          )}
        </Panel>

        <Panel eyebrow="Scan provenance" title="Run metadata" description="Persisted by the backend as evidence for verification baselines.">
          <dl className="key-values">
            <div><dt>Target</dt><dd className="mono">{report.targetUrl}</dd></div>
            <div><dt>Page title</dt><dd>{report.pageTitle || "â€”"}</dd></div>
            <div><dt>Scanned at</dt><dd><time dateTime={report.scannedAt}>{new Date(report.scannedAt).toLocaleString()}</time></dd></div>
            <div><dt>Scan ID</dt><dd className="mono">{report.scanId}</dd></div>
            <div><dt>Evidence file</dt><dd className="mono">data/evidence/{report.scanId}.json</dd></div>
          </dl>
          <Notice tone="info" role="status">
            Automated checks cannot certify WCAG conformance. Colour contrast in real content, keyboard focus order,
            screen-reader experience and cognitive clarity all need human judgement.
          </Notice>
        </Panel>
      </div>

      <Panel
        id="violations"
        eyebrow="Automated findings"
        title={`Violations (${filtered.length}${filtered.length !== total ? ` of ${total}` : ""})`}
        description="Filter by impact or search rule identifiers, guidance and WCAG tags."
        actions={
          <div className="filter-row" role="group" aria-label="Filter violations by impact">
            <button type="button" className={cx("filter-chip", severityFilter === "all" && "is-active")} aria-pressed={severityFilter === "all"} onClick={() => setSeverityFilter("all")}>All</button>
            {SEVERITIES.map(entry => (
              <button
                key={entry.id}
                type="button"
                className={cx("filter-chip", severityFilter === entry.id && "is-active")}
                aria-pressed={severityFilter === entry.id}
                onClick={() => setSeverityFilter(entry.id)}
              >
                {entry.label} {counts[entry.id]}
              </button>
            ))}
          </div>
        }
      >
        <Field id="violation-search" label="Search findings" hint="Matches rule ID, description, guidance and tags.">
          <TextInput
            id="violation-search"
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="e.g. image-alt, contrast, label"
          />
        </Field>

        <div className="violation-list">
          {filtered.length === 0 ? (
            <EmptyState
              glyph={<Icon name="check" size={20} />}
              title={total === 0 ? "No violations returned by this scan" : "No violations match the current filter"}
              description={total === 0
                ? "The scanner reported no failing rules for the requested tags. Incomplete checks above may still need manual review."
                : "Clear the filter or search term to see the full returned list."}
            />
          ) : (
            filtered.map(violation => <ViolationCard key={violation.id} violation={violation} />)
          )}
        </div>

        <Disclosure summary="Raw scan response">
          <JsonBlock value={scan} label="POST /api/scan response" maxHeight={420} />
        </Disclosure>
      </Panel>

      <p className="limitation-note">
        <strong>Scope limits:</strong> the scanner reports rule-level results only. Counts for incomplete and
        inapplicable checks are returned without per-node detail, so they cannot be expanded here. Passing every
        automated rule does not demonstrate that a site is usable by people with disabilities.
      </p>
    </>
  );
}

function ViolationCard({ violation }: { violation: ScanViolation }) {
  const tone = toneFor(violation.impact);
  const elements = violation.affectedElements ?? [];
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? elements : elements.slice(0, 3);

  return (
    <article className="violation-card">
      <header className="violation-head">
        <div className="violation-title">
          <Chip tone={tone}>{violation.impact ?? "impact not provided"}</Chip>
          <h3 className="mono">{violation.id}</h3>
        </div>
        <Chip tone="neutral">automated axe-core</Chip>
      </header>

      <p className="violation-description">{violation.description}</p>
      {violation.help && <p className="violation-help"><strong>Remediation guidance:</strong> {violation.help}</p>}

      <div className="tag-row">
        {violation.tags.map(tag => <Chip key={tag} tone={tag.startsWith("wcag") ? "violet" : "neutral"}>{tag}</Chip>)}
        <a className="text-link" href={violation.helpUrl} target="_blank" rel="noreferrer">
          Axe rule documentation <Icon name="external" size={12} />
        </a>
      </div>

      <div className="affected-block">
        <div className="affected-head">
          <span><Icon name="file" size={13} /> Affected elements: {elements.length}</span>
          <Chip tone={tone}>{elements.length} node(s)</Chip>
        </div>
        {elements.length === 0 ? (
          <p className="muted">The scanner returned no node-level detail for this rule.</p>
        ) : (
          <>
            {shown.map((element, index) => (
              <div className="affected-item" key={`${element.html}-${index}`}>
                <code className="affected-selector">{(element.target ?? []).join(" â€º ") || "selector unavailable"}</code>
                <pre className="affected-html">{element.html}</pre>
                {element.failureSummary && <p className="affected-failure">{element.failureSummary}</p>}
              </div>
            ))}
            {elements.length > shown.length && (
              <Button variant="ghost" onClick={() => setExpanded(true)}>
                Show {elements.length - shown.length} more element(s)
              </Button>
            )}
            {expanded && elements.length > 3 && (
              <Button variant="ghost" onClick={() => setExpanded(false)}>Show fewer elements</Button>
            )}
          </>
        )}
      </div>
    </article>
  );
}

