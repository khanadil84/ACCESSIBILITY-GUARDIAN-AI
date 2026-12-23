export interface HealthResponse {
  status: string;
  project: string;
  timestamp: string;
}

export interface ScanSummary {
  violations: number;
  passes: number;
  incomplete: number;
  inapplicable: number;
}

export interface AffectedElement {
  target: string[];
  html: string;
  failureSummary: string | null;
}

export interface ScanViolation {
  id: string;
  impact: string | null;
  description: string;
  help: string;
  helpUrl: string;
  tags: string[];
  affectedElements: AffectedElement[];
}

export interface ScanReport {
  scanId: string;
  targetUrl: string;
  scannedAt: string;
  pageTitle: string;
  summary: ScanSummary;
  violations: ScanViolation[];
}

export interface ScanResponse {
  success: boolean;
  report: ScanReport;
}

export type WorkflowStepStatus = "succeeded" | "failed" | "skipped" | "waiting";
export type WorkflowNodeKind = "input" | "agent" | "tool" | "decision" | "wait" | "approval" | "output" | "workflow" | "map";
export type WorkflowRunStatus = "succeeded" | "failed" | "refused" | "waiting";

export interface WorkflowStepResult {
  nodeId: string;
  kind: WorkflowNodeKind;
  status: WorkflowStepStatus;
  superstep: number;
  startedAt: string;
  endedAt: string;
  input?: unknown;
  output?: unknown;
  attempts?: number;
  error?: string;
  cached?: boolean;
}

export interface WorkflowRunOutput {
  id: string;
  workflowId: string;
  traceId: string;
  status: WorkflowRunStatus;
  startedAt: string;
  endedAt: string;
  supersteps: number;
  output?: unknown;
  steps: WorkflowStepResult[];
  checkpoints?: unknown[];
  metadata?: Record<string, unknown>;
  statusReason?: string;
  stopReason?: string;
}

export interface MissionResponse {
  success: boolean;
  missionId: string;
  workflowRunId: string;
  status: WorkflowRunStatus;
  result: WorkflowRunOutput;
}

export interface LastMissionResponse {
  success: boolean;
  restored: boolean;
  message?: string;
  missionId?: string;
  workflowRunId?: string;
  status?: WorkflowRunStatus;
  workflowId?: string;
  traceId?: string;
  targetUrl?: string;
  savedAt?: string;
  counts?: {
    findings: number;
    proposals: number;
    violations: number;
  };
  result?: WorkflowRunOutput;
  scan?: ScanResponse | null;
  source?: {
    kind: string;
    file: string;
    journalRunId?: string;
  };
}

export interface RecoveryInspection {
  found: boolean;
  resumable: boolean;
  workflowRunId: string;
  workflowId?: string;
  savedAt?: string;
  checkpointPhase?: string;
  superstep?: number;
  completedNodeIds?: string[];
  nextNodeIds?: string[];
  message: string;
}

export interface RecoveryInspectResponse {
  success: boolean;
  recovery: RecoveryInspection;
}

export interface RecoveryResumeResponse {
  success: boolean;
  recovery: RecoveryInspection;
  result?: WorkflowRunOutput;
}

export interface RepairApprovalRequest {
  filePath: string;
  expectedText: string;
  replacementText: string;
  approvalReason: string;
  confirmation: "APPLY_REPAIR";
  approvedBy?: string;
}

export interface RepairApplyResult {
  success: boolean;
  result?: Record<string, unknown>;
  error?: string;
}

export interface RepairApprovalResponse {
  success: boolean;
  result: RepairApplyResult;
}

export interface VerificationEvidence {
  provenance: string;
  trusted: boolean;
  integrityProtected: boolean;
  scanId?: string;
  scannedAt?: string;
  ruleIds?: string[];
}

export interface VerificationResult {
  success: boolean;
  verificationMode: "persisted_scan_rule_comparison";
  ruleComparisonAvailable: boolean;
  targetUrl: string;
  verifiedAt: string;
  violationsBefore: number;
  violationsAfter: number;
  violationsReduced: boolean;
  zeroViolations: boolean;
  remainingViolations: string[];
  resolvedRuleIds: string[];
  remainingRuleIds: string[];
  newlyIntroducedRuleIds: string[];
  evidence: {
    baseline: VerificationEvidence;
    after: VerificationEvidence;
  };
  message: string;
}

export interface VerificationResponse {
  success: boolean;
  verification: VerificationResult;
}

export interface DetectiveFinding {
  id: string;
  impact: string | null;
  description: string;
  help: string;
  helpUrl: string;
  tags: string[];
  affectedElements: AffectedElement[];
  priority: number;
  affectedCount: number;
}

export interface DetectiveResult {
  agent: string;
  investigatedAt: string;
  totalFindings: number;
  criticalFindings: number;
  seriousFindings: number;
  findings: DetectiveFinding[];
}

export interface RepairProposal {
  planId: string;
  ruleId: string;
  impact: string | null;
  operation: string;
  affectedElements: {
    selector: string[];
    originalHtml: string;
    failureSummary: string | null;
  }[];
  repairGuidance: string;
  requiredHumanInput: string[];
  requiresHumanApproval: boolean;
  sourceModificationAuthorized: boolean;
  sourceFilePath?: string;
}

export interface EngineerResult {
  agent: string;
  generatedAt: string;
  executionMode: string;
  totalRepairPlans: number;
  proposals: RepairProposal[];
  executionPolicy?: {
    automaticSourceModification: boolean;
    explicitHumanApprovalRequired: boolean;
    backupRequired: boolean;
    postRepairVerificationRequired: boolean;
  };
}

export type AuthState = "disconnected" | "connecting" | "connected";
export type HealthState = "checking" | "online" | "offline";
export type MissionPhase = "idle" | "submitting" | "running" | "succeeded" | "failed" | "waiting";

export interface HealthSnapshot {
  state: HealthState;
  checkedAt?: string;
  project?: string;
  error?: string;
}

export type ActivityOutcome = "success" | "error" | "info";

export interface ActivityEntry {
  id: string;
  timestamp: string;
  operation: string;
  targetUrl?: string;
  missionId?: string;
  workflowRunId?: string;
  scanId?: string;
  outcome: ActivityOutcome;
  summary: string;
  error?: string;
  payload: unknown;
}
