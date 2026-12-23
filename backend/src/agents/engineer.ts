import type { Finding } from "./detective";

function createRepairPlan(finding: Finding, index: number) {
  const operations: Record<string, {
    operation: string;
    requiredHumanInput: string[];
    guidance: string;
  }> = {
    "image-alt": {
      operation: "ADD_ALT_ATTRIBUTE",
      requiredHumanInput: ["sourceFilePath", "meaningfulAltText"],
      guidance: "Provide meaningful alternative text describing the informative image."
    },
    "button-name": {
      operation: "ADD_ACCESSIBLE_BUTTON_NAME",
      requiredHumanInput: ["sourceFilePath", "buttonPurpose"],
      guidance: "Give the button an accessible name describing its action."
    },
    "link-name": {
      operation: "ADD_ACCESSIBLE_LINK_NAME",
      requiredHumanInput: ["sourceFilePath", "linkPurpose"],
      guidance: "Give the link a meaningful accessible name."
    },
    "label": {
      operation: "ADD_FORM_LABEL",
      requiredHumanInput: ["sourceFilePath", "fieldPurpose"],
      guidance: "Associate the form control with a meaningful programmatic label."
    },
    "color-contrast": {
      operation: "REVIEW_COLOR_CONTRAST",
      requiredHumanInput: ["sourceFilePath", "approvedForeground", "approvedBackground"],
      guidance: "Choose colors that satisfy the applicable contrast requirement."
    },
    "html-has-lang": {
      operation: "ADD_DOCUMENT_LANGUAGE",
      requiredHumanInput: ["sourceFilePath", "documentLanguage"],
      guidance: "Set the correct language for the document."
    },
    "document-title": {
      operation: "ADD_DOCUMENT_TITLE",
      requiredHumanInput: ["sourceFilePath", "documentTitle"],
      guidance: "Provide a descriptive page title."
    }
  };

  const plan = operations[finding.id] ?? {
    operation: "MANUAL_ACCESSIBILITY_REVIEW",
    requiredHumanInput: ["sourceFilePath", "repairInstructions"],
    guidance: "Review the affected HTML and determine a safe, rule-specific correction."
  };

  return {
    planId: `repair-plan-${index + 1}`,
    ruleId: finding.id,
    impact: finding.impact,
    operation: plan.operation,
    affectedElements: finding.affectedElements.map(element => ({
      selector: element.target,
      originalHtml: element.html,
      failureSummary: element.failureSummary
    })),
    repairGuidance: plan.guidance,
    requiredHumanInput: plan.requiredHumanInput,
    requiresHumanApproval: true,
    sourceModificationAuthorized: false
  };
}

export function createRepairProposals(findings: Finding[]) {
  const plans = findings.flatMap((finding, index) =>
    createRepairPlan(finding, index).affectedElements.map((element, elementIndex) => ({
      ...createRepairPlan(finding, index),
      planId: `repair-plan-${index + 1}-${elementIndex + 1}`,
      affectedElements: [element]
    }))
  );

  return {
    agent: "ACCESSIBILITY ENGINEER",
    generatedAt: new Date().toISOString(),
    executionMode: "PROPOSAL_ONLY",
    totalRepairPlans: plans.length,
    proposals: plans,
    executionPolicy: {
      automaticSourceModification: false,
      explicitHumanApprovalRequired: true,
      backupRequired: true,
      postRepairVerificationRequired: true
    }
  };
}
