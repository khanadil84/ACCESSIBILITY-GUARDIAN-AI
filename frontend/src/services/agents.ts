import { asArray, asRecord, findAgentResult } from "./extract";
import type { DetectiveFinding, DetectiveResult, EngineerResult, RepairProposal } from "./types";

export function collectDetective(mission: unknown): DetectiveResult | null {
  if (!asRecord(mission)) return null;
  return findAgentResult(mission, "ACCESSIBILITY DETECTIVE") as unknown as DetectiveResult | null;
}

export function collectEngineer(mission: unknown): EngineerResult | null {
  if (!asRecord(mission)) return null;
  return findAgentResult(mission, "ACCESSIBILITY ENGINEER") as unknown as EngineerResult | null;
}

export function collectProposals(mission: unknown): RepairProposal[] {
  const engineer = collectEngineer(mission);
  return Array.isArray(engineer?.proposals) ? engineer.proposals : [];
}

export function collectFindings(mission: unknown): DetectiveFinding[] {
  const detective = collectDetective(mission);
  return Array.isArray(detective?.findings) ? detective.findings : [];
}

export function impactTone(impact: string | null | undefined): "bad" | "warn" | "info" | "neutral" {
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

export function elementsOf(finding: { affectedElements?: unknown }): unknown[] {
  return asArray(finding.affectedElements);
}
