export interface Finding {
  id: string;
  impact: string | null;
  description: string;
  help: string;
  helpUrl: string;
  tags: string[];
  affectedElements: {
    target: string[];
    html: string;
    failureSummary: string | null;
  }[];
}

const severity: Record<string, number> = {
  critical: 4,
  serious: 3,
  moderate: 2,
  minor: 1
};

export function investigateFindings(findings: Finding[]) {
  const ranked = findings.map((finding) => ({
    ...finding,
    priority: severity[finding.impact ?? ""] ?? 0,
    affectedCount: finding.affectedElements.length
  })).sort((a, b) => b.priority - a.priority);

  return {
    agent: "ACCESSIBILITY DETECTIVE",
    investigatedAt: new Date().toISOString(),
    totalFindings: ranked.length,
    criticalFindings: ranked.filter(x => x.impact === "critical").length,
    seriousFindings: ranked.filter(x => x.impact === "serious").length,
    findings: ranked
  };
}
