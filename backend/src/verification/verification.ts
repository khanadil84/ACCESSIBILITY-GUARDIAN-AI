import { readFileSync } from "node:fs";
import path from "node:path";
import { scanAccessibility } from "../scanner/accessibility-scanner";

export class InvalidVerificationBaselineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidVerificationBaselineError";
  }
}

export interface VerificationBaselineReference {
  baselineScanId: string;
}

interface StoredScanEvidence {
  scanId: string;
  targetUrl: string;
  scannedAt: string;
  violations: Array<{ id: string }>;
}

export function persistedBaselineEvidence(
  baseline: Pick<StoredScanEvidence, "scanId" | "scannedAt">,
  ruleIds: string[]
) {
  return {
    provenance: "persisted_local_json",
    trusted: false,
    integrityProtected: false,
    scanId: baseline.scanId,
    scannedAt: baseline.scannedAt,
    ruleIds
  };
}

function loadStoredBaseline(scanId: string, targetUrl: string): StoredScanEvidence {
  if (!/^scan-\d+$/.test(scanId)) {
    throw new InvalidVerificationBaselineError("baselineScanId is invalid.");
  }

  const file = path.resolve("data/evidence", `${scanId}.json`);
  let evidence: unknown;
  try {
    evidence = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw new InvalidVerificationBaselineError("The referenced baseline scan was not found or could not be read.");
  }

  if (!evidence || typeof evidence !== "object") {
    throw new InvalidVerificationBaselineError("The referenced baseline scan evidence is invalid.");
  }
  const candidate = evidence as Partial<StoredScanEvidence>;
  if (candidate.scanId !== scanId || candidate.targetUrl !== targetUrl ||
      typeof candidate.scannedAt !== "string" ||
      !Number.isFinite(Date.parse(candidate.scannedAt)) ||
      !Array.isArray(candidate.violations) ||
      !candidate.violations.every(item => item && typeof item.id === "string" && item.id.length > 0)) {
    throw new InvalidVerificationBaselineError("The referenced baseline scan does not match this target or has invalid evidence.");
  }
  return candidate as StoredScanEvidence;
}

function normalizeRuleIds(value: unknown, field: string): string[] {
  if (!Array.isArray(value) ||
      !value.every(id => typeof id === "string" && id.trim().length > 0)) {
    throw new InvalidVerificationBaselineError(`${field} must be an array of non-empty rule IDs.`);
  }
  return [...new Set(value as string[])].sort((a, b) => a.localeCompare(b));
}

export function compareViolationRuleIds(before: unknown, after: unknown) {
  const beforeIds = normalizeRuleIds(before, "baseline rule IDs");
  const afterIds = normalizeRuleIds(after, "current rule IDs");
  const beforeSet = new Set(beforeIds);
  const afterSet = new Set(afterIds);

  return {
    baselineRuleIds: beforeIds,
    currentRuleIds: afterIds,
    resolvedRuleIds: beforeIds.filter(id => !afterSet.has(id)),
    remainingRuleIds: beforeIds.filter(id => afterSet.has(id)),
    newlyIntroducedRuleIds: afterIds.filter(id => !beforeSet.has(id))
  };
}

export async function verifyAccessibilityRepair(
  targetUrl: string,
  baseline: VerificationBaselineReference
) {
  const storedBaseline = loadStoredBaseline(baseline.baselineScanId, targetUrl);
  const baselineRuleIds = storedBaseline.violations.map(violation => violation.id);

  const report = await scanAccessibility(targetUrl);
  const currentRuleIds = report.violations.map(violation => violation.id);
  const comparison = compareViolationRuleIds(baselineRuleIds, currentRuleIds);
  const violationsBefore = baselineRuleIds.length;
  const violationsAfter = report.summary.violations;
  const violationsReduced = violationsAfter < violationsBefore;
  const zeroViolations = violationsAfter === 0;
  const success = comparison.remainingRuleIds.length === 0 &&
    comparison.newlyIntroducedRuleIds.length === 0;

  return {
    success,
    verificationMode: "persisted_scan_rule_comparison" as const,
    ruleComparisonAvailable: true,
    targetUrl,
    verifiedAt: new Date().toISOString(),
    violationsBefore,
    violationsAfter,
    violationsReduced,
    zeroViolations,
    remainingViolations: [...new Set(currentRuleIds)].sort(),
    resolvedRuleIds: comparison.resolvedRuleIds,
    remainingRuleIds: comparison.remainingRuleIds,
    newlyIntroducedRuleIds: comparison.newlyIntroducedRuleIds,
    evidence: {
      baseline: persistedBaselineEvidence(storedBaseline, comparison.baselineRuleIds),
      after: {
        provenance: "live_scan",
        trusted: true,
        integrityProtected: false,
        scanId: report.scanId,
        scannedAt: report.scannedAt,
        ruleIds: comparison.currentRuleIds
      }
    },
    message: success
      ? "All baseline Axe rule IDs were resolved and no new rule IDs were detected."
      : "Baseline Axe rule IDs remain or new rule IDs were introduced."
  };
}

