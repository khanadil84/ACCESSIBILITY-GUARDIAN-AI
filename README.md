<div align="center">

# ACCESSIBILITY GUARDIAN AI

### Making the Digital World Accessible, One Night at a Time.

**An autonomous accessibility investigation, remediation and verification platform.**

Not a scanner that prints a PDF and walks away — a two-agent system that finds the
defects, explains them, proposes a safe repair, waits for a human to approve it, applies
it with a backup, and then re-scans to prove the fix actually worked.

![Node.js 24.x](https://img.shields.io/badge/Node.js-24.x-339933?logo=nodedotjs&logoColor=white)
![TypeScript 5.7](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)
![Fastify 5](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white)
![React 18](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![Backend tests 33/33 passing](https://img.shields.io/badge/backend%20tests-33%2F33%20passing-brightgreen)
![axe-core rule tags WCAG 2.2 A/AA](https://img.shields.io/badge/axe--core%20rule%20tags-WCAG%202.2%20A%2FAA-blue)
![SonarQube Cloud OIDC configured](https://img.shields.io/badge/SonarQube%20Cloud-OIDC%20configured-informational)
![Human approval required](https://img.shields.io/badge/repairs-human%20approval%20required-orange)

[The Problem](#the-problem) · [Solution](#solution-overview) · [Architecture](#architecture) ·
[Agents](#the-two-agents) · [Autonomy](#omega-orchestration-and-durable-execution) ·
[Evidence](#six-hour-autonomous-execution) · [Setup](#installation-windows-powershell) ·
[Tests](#testing-and-verification) · [Roadmap](#limitations-and-roadmap)

</div>

---

## Contents

| | | |
|---|---|---|
| [60-second summary](#60-second-summary) | [The problem](#the-problem) | [Solution overview](#solution-overview) |
| [Architecture](#architecture) | [The two agents](#the-two-agents) | [Omega orchestration](#omega-orchestration-and-durable-execution) |
| [Quality analysis](#quality-analysis-sonarqube-cloud-and-tirion) | [Mission lifecycle](#end-to-end-mission-lifecycle) | [Human approval gates](#human-approval-and-safety-gates) |
| [Pull-the-plug recovery](#pull-the-plug-recovery) | [Six-hour run](#six-hour-autonomous-execution) | [Before / after results](#real-before-and-after-repair-results) |
| [Technology stack](#technology-stack) | [Screenshots](#screenshots-and-demo-video) | [Installation](#installation-windows-powershell) |
| [Environment](#environment-configuration) | [API](#api-overview) | [npm commands](#npm-commands) |
| [Testing](#testing-and-verification) | [CI / SonarQube](#github-actions-and-sonarqube-quality-gate) | [Security](#security-model) |
| [Limitations](#limitations-and-roadmap) | [Impact](#hackathon-impact-statement) | |

---

## 60-second summary

| Question | Answer |
|---|---|
| **What is broken?** | Accessibility tooling stops at detection. Teams get a list of 400 violations, no prioritised investigation, no repair, and no proof that a repair worked. |
| **What does this do instead?** | A full mission: **scan → investigate → propose → human-approve → repair with backup → re-verify against a persisted baseline**, executed as a durable workflow. |
| **Is it really autonomous?** | Yes. A scheduler ran **36 complete missions over 6 hours** (10-minute cadence) with no operator in the loop — and an interrupted cycle is recovered from its checkpoint on the next start instead of being lost. |
| **Is it safe?** | The Engineer agent is **proposal-only**: every plan ships `requiresHumanApproval: true` and `sourceModificationAuthorized: false`. No file is touched without an explicit `APPLY_REPAIR` confirmation from an authenticated operator. |
| **Is it resilient?** | Checkpoints are written atomically every superstep, the tool journal is durable, an exclusive lock prevents split-brain, and corrupt run metadata fails closed instead of starting a new run. |
| **What is the proof?** | **33/33 backend tests pass**, a live dashboard reload regression passes (`tokenInDom: false`, `stages: 5`), and a demo page went from **4 axe violations to 0** across `button-name`, `color-contrast`, `image-alt`, `label`. |

> **Honesty note.** This project is *not* WCAG-certified and does not claim to be. It runs
> axe-core automated checks (WCAG 2.x A/AA rule tags) and reports exactly what those checks
> found. Human accessibility review is still required — the system is built to support it,
> never to replace it.

---

## The problem

Roughly **one in six people** worldwide lives with a disability, and the open web is still
riddled with barriers: buttons a screen reader cannot name, form fields with no labels,
text that fails contrast, images with no alternative text. Regulations (ADA, EAA, EN 301 549)
and WCAG 2.2 set the bar — but compliance work stalls in the same place every time:

1. **Detection is commoditised, remediation is not.** Scanners are fast and cheap. Turning a
   violation list into a merged, reviewed, re-tested code change is manual, slow and expensive.
2. **Findings arrive without judgement.** A raw dump of 400 axe violations does not tell an
   engineer what to fix first, which defects block real users, or what "fixed" means.
3. **Nobody trusts the "after" screenshot.** Even when someone patches the markup, there is
   rarely a persisted baseline proving that the same rules are now clean and that no *new*
   violations were introduced.
4. **Accessibility work is episodic.** It happens during an audit sprint, regresses the next
   release, and is re-audited a year later.

The result: the gap between *knowing* and *being accessible* never closes.

---

## Solution overview

ACCESSIBILITY GUARDIAN AI is an **autonomous investigation, remediation and verification
platform** built around one durable mission workflow.

```text
   scan  ──►  investigate  ──►  propose  ──►  HUMAN APPROVAL  ──►  repair + backup  ──►  verify
 (axe-core)   (Detective)      (Engineer)        (gate)            (repair engine)     (re-scan vs baseline)
```

### Key differentiators

| Differentiator | What it means in practice |
|---|---|
| **Closed loop, not a report** | The mission does not end at detection. It ends with an approved repair and a re-scan that proves the baseline rules are resolved. |
| **Two specialised agents** | The **Detective** ranks and triages findings by impact; the **Engineer** converts them into rule-specific, human-input-scoped repair plans. Separate responsibilities, separate outputs, both inspectable in the dashboard. |
| **Proposal-only by construction** | The Engineer never writes to disk. `executionMode: "HUMAN_APPROVAL_REQUIRED"`, `automaticSourceModification: false`, `postRepairVerificationRequired: true` are part of its output contract. |
| **Durable, resumable execution** | Every superstep checkpoints atomically. Kill the process mid-run and the next start resumes the interrupted cycle instead of losing it. |
| **Evidence-grade verification** | Verification compares a live re-scan against a **persisted baseline scan file** (`scanId` + `targetUrl` must match). Success requires *all* baseline rule IDs resolved **and** no new rule IDs introduced. A caller-supplied count is explicitly labelled `untrusted`. |
| **Six-hour autonomous operation** | A lock-protected scheduler with deterministic per-cycle journal IDs ran 36 missions unattended. |
| **Safety at every boundary** | Bearer auth on every route except `/health`, SSRF-hardened scan targets, path-sandboxed repairs, unique expected-text matching, backup-before-write. |

---

## Architecture

```mermaid
%%{init: {"theme":"dark","themeVariables":{"fontSize":"13px","primaryColor":"#1B2432","primaryTextColor":"#E6EDF3","lineColor":"#7D8590"}}}%%
flowchart TB
    OP["<b>Operator</b><br/>Bearer token · approves repairs"]

    subgraph DASH["Mission Control dashboard — React 18 + Vite (:5173)"]
        direction LR
        P1["Mission Control"] --- P2["Accessibility Intelligence"] --- P3["Agent Operations"] --- P4["Repair Engineering"]
        P5["Recovery Center"] --- P6["Verification Lab"] --- P7["Mission Activity"] --- P8["System Settings"]
    end

    subgraph APIG["Fastify API (:8000)"]
        AUTH{"<b>authenticateBearer</b><br/>SHA-256 · timing-safe<br/>all routes except /health"}
        R1["POST /api/scan"]
        R2["POST /api/mission"]
        R3["GET /api/mission/last"]
        R4["POST /api/recovery/inspect · /resume"]
        R5["POST /api/repair/approve · /verify"]
        AUTH --> R1 & R2 & R3 & R4 & R5
    end

    subgraph OMEGA["Omega durable runtime — @future-agi/omega-core"]
        RUN["AgentWorkflowRunner<br/>durability: sync · onCheckpoint"]
        JRN[("Tool journal<br/>per-run, per-cycle")]
        CKP[("Checkpoints<br/>atomic tmp → rename")]
        RUN --> JRN
        RUN --> CKP
    end

    subgraph TOOLS["Registered tools"]
        T1["accessibility_scan<br/>Playwright + axe-core"]
        T2["accessibility_detective<br/>rank by impact"]
        T3["accessibility_engineer<br/>proposal-only plans"]
    end

    subgraph STORAGE["Durable local stores"]
        S1["data/omega/checkpoints"]
        S2["data/evidence/scan-*.json"]
        S3["logs/activity.jsonl"]
        S4[".accessibility-guardian/backups"]
    end

    subgraph SAFE["Safety layer"]
        NP["network-policy<br/>DNS pinning · private-range block<br/>origin-pinned browser"]
        RE["repair-engine<br/>path sandbox · unique match<br/>backup · approval identity"]
        VF["verification<br/>persisted baseline comparison"]
    end

    AR["<b>Autonomous runner</b><br/>deadline + interval · exclusive lock<br/>cycle recovery"] --> RUN

    OP --> DASH --> APIG --> OMEGA
    RUN --> TOOLS
    T1 --> NP
    T3 --> RE
    R5 --> RE
    R5 --> VF
    T1 --> S2
    RUN --> S1
    APIG --> S3
    RE --> S4
```

**Design rules visible in the diagram:** the agents are pure functions over findings (no
direct I/O), every write to disk goes through either the checkpoint writer or the repair
engine, and the only path from a proposal to a modified file crosses the approval gate.

---

## The two agents

### ACCESSIBILITY DETECTIVE — investigate and prioritise

`backend/src/agents/detective.ts`

The Detective takes raw axe violations and produces a triage, not a re-listing:

- Scores each finding by **impact** (`critical 4 · serious 3 · moderate 2 · minor 1`) and
  counts affected elements.
- Sorts by priority so the operator sees the highest-user-impact defects first.
- Emits summary counters (`criticalFindings`, `seriousFindings`, `totalFindings`) that the
  dashboard renders as metrics.

```jsonc
{
  "agent": "ACCESSIBILITY DETECTIVE",
  "totalFindings": 4,
  "criticalFindings": 2,
  "seriousFindings": 2,
  "findings": [ /* ranked, with priority + affectedCount */ ]
}
```

### ACCESSIBILITY ENGINEER — propose, never mutate

`backend/src/agents/engineer.ts`

The Engineer maps each rule ID to a **rule-specific repair plan** with an explicit list of
what a human must supply:

| Rule ID | Operation | Required human input |
|---|---|---|
| `image-alt` | `ADD_ALT_ATTRIBUTE` | `sourceFilePath`, `meaningfulAltText` |
| `button-name` | `ADD_ACCESSIBLE_BUTTON_NAME` | `sourceFilePath`, `buttonPurpose` |
| `link-name` | `ADD_ACCESSIBLE_LINK_NAME` | `sourceFilePath`, `linkPurpose` |
| `label` | `ADD_FORM_LABEL` | `sourceFilePath`, `fieldPurpose` |
| `color-contrast` | `REVIEW_COLOR_CONTRAST` | `sourceFilePath`, `approvedForeground`, `approvedBackground` |
| `html-has-lang` | `ADD_DOCUMENT_LANGUAGE` | `sourceFilePath`, `documentLanguage` |
| `document-title` | `ADD_DOCUMENT_TITLE` | `sourceFilePath`, `documentTitle` |
| *anything else* | `MANUAL_ACCESSIBILITY_REVIEW` | `sourceFilePath`, `repairInstructions` |

Unknown rules degrade safely to `MANUAL_ACCESSIBILITY_REVIEW` instead of guessing.

Every plan carries the same non-negotiable envelope:

```jsonc
"requiresHumanApproval": true,
"sourceModificationAuthorized": false,
"executionPolicy": {
  "automaticSourceModification": false,
  "explicitHumanApprovalRequired": true,
  "backupRequired": true,
  "postRepairVerificationRequired": true
}
```

---

## Omega orchestration and durable execution

`backend/src/omega/` — built on `@future-agi/omega-core`.

### The workflow

`backend/src/omega/workflow.ts` defines one workflow, `accessibility-guardian-mission`,
as three registered tool steps with typed data flow between them:

```mermaid
%%{init: {"theme":"dark"}}%%
flowchart LR
    IN["input<br/>targetUrl"] --> S["scan<br/>inputFrom: input<br/>retry 2 × 1s backoff"]
    S --> D["detective<br/>inputFrom: nodes.scan.content"]
    D --> E["engineer<br/>inputFrom: nodes.detective.content"]
    E --> OUT["final output<br/>HUMAN_APPROVAL_REQUIRED"]
```

Tools are validated by a `ToolRegistry({ validateInput: true })`, so malformed tool input
fails at the boundary rather than inside an agent.

### Persistence: checkpoints, journal, memory

| Mechanism | Where | What it guarantees |
|---|---|---|
| **Checkpoint** | `backend/src/omega/checkpoint.ts` → `data/omega/checkpoints/<runId>.json` | Written on **every** `onCheckpoint` callback, via `writeFileSync(tmp)` + `renameSync` — a crash can never leave a half-written checkpoint. Stores workflow id, run id, journal run id, trace id, input, and the full superstep state. |
| **Tool journal** | `workflowRunStoreToolJournal(runStore, journalRunId)` | Durable record of each tool call under a **deterministic** journal ID. For autonomous cycles: `guardian-autonomous-<runId>-cycle-<n>`, so a restarted process can find *its own* cycle's history and never latch onto a newer run against the same URL. |
| **Run store** | `FileWorkflowRunStore(data/omega/workflow-runs.json)` | Persisted run records and step outputs (`input`, `output`, `superstep`, `status`, `cached`). |
| **Mission restore** | `backend/src/omega/mission-restore.ts` → `GET /api/mission/last` | **Read-only** reconstruction of the newest *finished* checkpoint for the dashboard: workflow status, 5 stages, scan report, Detective findings, Engineer proposals. A test hashes the checkpoint directory and activity log before/after to prove restore never writes. |
| **Activity log** | `logs/activity.jsonl` | Append-only event stream (`ACCESSIBILITY_SCAN_COMPLETED`, `OMEGA_MISSION_COMPLETED`, …). |
| **Autonomous state** | `backend/src/omega/autonomous-state.ts` | Run metadata, active-cycle bookkeeping, restart disposition (`resume` / `completed` / `expired`), exclusive file lock, corrupt-metadata fail-closed. |

> **Important: journal replay is not fresh execution.** When a run is resumed, tool steps
> already recorded in the durable journal are **restored from the journal**, not re-executed —
> run steps can be flagged `cached`. A resumed mission therefore continues from durable
> evidence; it does not pretend to have re-scanned the target. Fresh scans only happen when a
> new workflow run actually executes the `scan` tool.

### Recovery

`backend/src/recovery/recovery-manager.ts` exposes two operations used by both the API and
the autonomous runner:

- `inspectRecovery(runId)` → `{ found, resumable, checkpointPhase, superstep, completedNodeIds, nextNodeIds }`.
  `resumable` is false when `phase === "finished"`.
- `recoverWorkflow(runId)` → refuses if not found, refuses if already finished, otherwise
  calls `resumeAccessibilityWorkflow(runId)` which rebuilds the runner and passes the saved
  checkpoint into `runner.resume(...)`.

---

## Quality analysis: SonarQube Cloud and Tirion

### SonarQube Cloud — configured, OIDC-authenticated

`.github/workflows/build.yml`

| Setting | Value |
|---|---|
| Triggers | `push` to `main`, `pull_request` opened / synchronize / reopened |
| Permissions | `contents: read`, **`id-token: write`** (OIDC — no long-lived secret in CI) |
| Runtime | Node 24 with npm cache, `npm ci`, then `npm test` (build + all suites) |
| Auth | `SonarSource/sonarqube-auth-action@v1.2` → emits `organization` and `project-key` |
| Scan | `SonarSource/sonarqube-scan-action@v8.5.1`, `SONAR_HOST_URL: https://sonarcloud.io` |
| Gate | `-Dsonar.qualitygate.wait=true`, timeout 300 s — the job **fails** if the quality gate fails |

> **Status — read this before citing it.** The workflow is *configured* and ready to run.
> Its quality-gate result is **not yet evaluated**: it will be reported by the first GitHub
> Actions analysis after the repository is pushed with this workflow. No "gate passed" claim
> is made here until that run says so.

### Tirion — reserved integration slot (not yet wired)

- `.env.example` reserves `TIRION_API_KEY=` and the repository keeps a `.tirion/` workspace
  directory for future integration artifacts.
- **No runtime client calls Tirion yet** — no Tirion import exists in `backend/` or
  `frontend/`. Treat this as a planned integration point, not a shipped feature.

---

## End-to-end mission lifecycle

```mermaid
%%{init: {"theme":"dark","themeVariables":{"fontSize":"13px"}}}%%
flowchart LR
    A["POST /api/mission<br/>{ url }"] --> B["superstep 0<br/>input"]
    B --> C["superstep 1<br/>accessibility_scan<br/>Playwright + axe-core<br/>WCAG 2.x A/AA tags"]
    C --> D["superstep 2<br/>ACCESSIBILITY DETECTIVE<br/>rank by impact"]
    D --> E["superstep 3<br/>ACCESSIBILITY ENGINEER<br/>proposal-only plans"]
    E --> F["superstep 4<br/>final output<br/>5 stages total"]
    F --> G[("checkpoint + journal<br/>durable")]
    G --> H{"Operator reviews<br/>in Repair Engineering"}
    H -->|"declined / no approval"| I["<b>No file is modified</b>"]
    H -->|"POST /api/repair/approve<br/>confirmation: APPLY_REPAIR"| J["backup written first<br/>then exact-match replace"]
    J --> K["POST /api/repair/verify<br/>live re-scan"]
    K --> L{"All baseline rule IDs resolved<br/>and no new rule IDs?"}
    L -->|"yes"| M["<b>Verified</b> · evidence recorded"]
    L -->|"no"| N["remaining / newly introduced<br/>rule IDs reported"]
```

**Stage semantics (5 recorded stages):** `input → scan → detective → engineer → final`.
This is exactly what `GET /api/mission/last` reconstructs and what the dashboard's
Mission Control stage table renders after a refresh.

---

## Human approval and safety gates

Six independent gates stand between a detected defect and a modified file.

| # | Gate | Enforced by | Behaviour |
|---|---|---|---|
| 1 | **Scan authorisation** | `backend/src/security/network-policy.ts` | Rejects non-HTTP(S) URLs, embedded credentials, reserved/cloud-metadata hosts, private/reserved/link-local addresses (IPv4 block list + non-global IPv6), and DNS answers that resolve to private ranges. Public targets are **DNS-pinned** into Chromium (`--host-resolver-rules`), and every browser request outside the authorised origin is aborted. Loopback targets are allowed **only** in `NODE_ENV=development` via an exact `AG_LOCAL_DEMO_ORIGINS` allowlist entry. Service workers are blocked; context-wide routing covers popups. |
| 2 | **API authentication** | `backend/src/security/api-auth.ts` | Every route except `/health` requires `Authorization: Bearer <token>`. Token must be 32–512 chars; comparison is SHA-256 + `timingSafeEqual`; a missing/short/malformed server token **fails closed** with `503`. Invalid tokens are never echoed back in the response body. |
| 3 | **Proposal-only repair** | `backend/src/agents/engineer.ts` | Plans are output, not actions. `sourceModificationAuthorized: false` on every plan. |
| 4 | **Explicit human approval** | `POST /api/repair/approve` | Requires the literal `confirmation: "APPLY_REPAIR"`, a non-empty `approvalReason`, and rejects `approved !== true`. The recorded approver is the **authenticated principal**, never caller-supplied text. |
| 5 | **Filesystem sandbox** | `backend/src/engine/repair-engine.ts` | Rejects absolute paths, `..` segments, `.git`, `node_modules`, `.accessibility-guardian`, non-`.html/.htm` files, missing files, and any path that escapes the project root after `realpathSync`. The `expectedText` must occur **exactly once** — an ambiguous match changes nothing. A backup is copied to `.accessibility-guardian/backups/` *before* the write; a failed write preserves the backup. |
| 6 | **Post-repair verification** | `backend/src/verification/verification.ts` | Re-scans and compares against a **persisted** baseline file whose `scanId` and `targetUrl` must match. `success` = every baseline rule ID resolved **and** zero newly introduced rule IDs. The legacy count-only mode is returned as `verificationMode: "legacy_count_only_untrusted"`. |

**Fail-closed behaviours:** corrupt autonomous-run metadata raises
`CorruptAutonomousMetadataError` instead of silently starting a new run; an exclusive file
lock rejects a duplicate runner; a finished checkpoint refuses recovery; restore is read-only.

---

## Pull-the-plug recovery

**The claim:** an interrupted mission is not lost — the next start finds the checkpoint,
resumes the exact cycle, and finishes it.

**How it works**

1. Every superstep writes a checkpoint atomically (`tmp` + `rename`) under
   `data/omega/checkpoints/`.
2. The autonomous runner records an `activeCycle` (cycle number, start, attempt) in
   `data/omega/autonomous-run.json` *before* launching the workflow.
3. On restart the runner: acquires the exclusive lock → validates metadata (fails closed if
   corrupt) → looks up the checkpoint by **exact journal ID** (`findActiveWorkflowCheckpoint`)
   → `inspectRecovery` → `recoverWorkflow` → `runner.resume(...)` from the saved state →
   completes the cycle and only then advances the counter.
4. Finished checkpoints are consumed without repeating the cycle; a checkpoint from a
   different journal ID (or a legacy one with no journal ID) is rejected rather than guessed at.

**What the test suite proves** (`backend/tests/autonomous-runner.test.ts`):

| Test | Guarantee |
|---|---|
| `interrupted workflow checkpoints are discovered and recovered before cycle completion` | An `after_superstep` checkpoint is found, resumed, and the cycle is marked completed with `activeCycle` cleared. |
| `checkpoint lookup selects the exact journal ID, not a newer same-URL workflow` | Recovery never hijacks another run's checkpoint. |
| `same-URL checkpoints with a different or missing journal ID are rejected` | Ambiguous ownership fails safe. |
| `finished checkpoints are consumed without repeating the completed cycle` | No duplicate work after a crash at completion. |
| `failed checkpoint recovery is not reported as resumed` | Failures are surfaced, not disguised as success. |
| `exclusive runner lock rejects a duplicate process and can be reacquired after release` | No split-brain schedulers. |
| `corrupted autonomous metadata fails closed instead of starting a new run` | No silent state loss. |
| `restart restores the same run and preserves its original deadline and interval` | The 6-hour deadline survives restarts. |

**Reproduce the demonstration yourself** (test hooks are built into the workflow):

```powershell
# Terminal 1 — pause the workflow after superstep 2 so you can kill it mid-flight
$env:OMEGA_TEST_PAUSE_AFTER_SUPERSTEP = "2"
$env:OMEGA_TEST_CHECKPOINT_PAUSE_MS   = "60000"
npm run autonomous
# ... during the 60s pause, press Ctrl+C (or kill the process) ...

# Terminal 2 — restart; the runner logs recovery_started → recovery_completed
npm run autonomous
```

The same mechanism backs the dashboard: a full browser refresh re-fetches
`GET /api/mission/last` and rebuilds the mission from the durable checkpoint —
**read-only**, verified by `npm run test:dashboard`.

> The six-hour run itself was *not* interrupted (its log ends with a clean `shutdown` at the
> deadline). Interruption recovery is proven by the automated tests above, not by that run.

---

## Six-hour autonomous execution

`npm run autonomous` — `backend/src/omega/autonomous-runner.ts`

| Property | Value |
|---|---|
| Run ID | `guardian-e32ea25a-0490-40ca-a2eb-f741f7e9e838` |
| Window | `2026-12-21T15:52:45Z` → `2026-12-21T21:52:45Z` (**exactly 6 hours**) |
| Cadence | `intervalMs: 600000` (one full mission every 10 minutes) |
| Target | `http://127.0.0.1:4173/` (loopback demo origin, explicitly allowlisted) |
| **Cycles completed** | **36 / 36 `cycle_completed` events, all `status: succeeded`** |
| Workflow shape | **5 supersteps** on every cycle (min = max = 5) |
| First / last cycle | cycle 1 at `15:53:04Z`, cycle 36 at `21:42:47Z` |
| Termination | `completionReason: deadline_reached`, `status: completed` |
| Operator input during run | **None** — lock-protected scheduler, self-recovering |

Event ledger for the run: `1 startup · 36 cycle_started · 36 cycle_completed · 1 shutdown`
(74 records). The local evidence bundle lives in `evidence/autonomous-6-hour/` and
`logs/autonomous-guardian-*.jsonl`; both are **excluded from Git by `.gitignore`** as private
runtime data, so the numbers above are reproducible from your own run rather than copied
from a committed artefact.

---

## Real before-and-after repair results

Target: `demo-site/accessibility-test.html` — a self-contained fixture originally shipped with
four deliberate defects (unlabelled image, unlabelled input, unnamed button, failing contrast).

### Recorded scan progression (local `data/evidence/`)

| Stage | Scan ID | Timestamp (UTC) | Violations | Rule IDs present |
|---|---|---|---|---|
| Baseline | `scan-1797938991873` | 2026-12-22 11:29:51 | **4** | `button-name`, `color-contrast`, `image-alt`, `label` |
| After first repair | `scan-1797939399870` | 2026-12-22 11:36:39 | **3** | `color-contrast`, `image-alt`, `label` |
| Final | `scan-1797947248156` | 2026-12-22 13:47:28 | **0** | — |
| Re-check | `scan-1797947349517` | 2026-12-22 13:49:09 | **0** | — |

**Result: 4 → 0 violations. Resolved rule IDs: `button-name`, `color-contrast`, `image-alt`, `label`.**

The fixture file now ships the repairs (`alt` on the image, an associated `<label>`,
`aria-label` on the button, and `#595959` body text that clears the 4.5:1 ratio), with the
pre-repair copies preserved under `.accessibility-guardian/backups/`.

### Curated verification artefacts (local, gitignored)

| File | Recorded result |
|---|---|
| `data/complete-repair-verification.json` | `violationsBefore: 3` → `violationsAfter: 0`, `zeroViolations: true` |
| `data/demo-validation.json` | baseline `3 violations / 11 passes` → improved `0 violations / 14 passes`, `result: ZERO_AUTOMATED_VIOLATIONS` |
| `data/final-accessibility-scan.json` | `violations: 0`, `passes: 12`, `incomplete: 0`, `inapplicable: 52` |
| `data/real-repair-verification.json` | `violationsBefore: 1` → `violationsAfter: 0`, `zeroViolations: true` |

> These artefacts are runtime outputs kept out of Git on purpose (`.gitignore` excludes
> `/data/`, `/evidence/`, `logs/`). Re-running the flow regenerates them locally.

---

## Technology stack

| Layer | Choice | Why |
|---|---|---|
| Runtime | **Node.js 24** (matches CI) | Native `node:test`, modern ESM/CJS interop |
| Language | **TypeScript 5.7** (`strict`) | One type system across API, agents, tests, dashboard |
| API | **Fastify 5** + **Zod 4** | Schema-validated bodies, inject()-based tests |
| Workflow engine | **@future-agi/omega-core 1.8.3** | Durable `AgentWorkflowRunner`, tool registry, checkpoints, tool journal |
| Browser / a11y engine | **Playwright 1.57** + **@axe-core/playwright 4.14** | Headless Chromium under a network policy; axe rules tagged `wcag2a/2aa/21a/21aa/22aa` |
| Dashboard | **React 18** + **Vite 6** | 8-page Mission Control, dev proxy `/api` → `:8000` |
| Styling | Hand-written CSS design tokens (`frontend/src/styles/`) | Dark theme, accessible focus states, skip link |
| Tests | **`node:test`** + Playwright E2E | 33 unit/integration tests + a live dashboard regression |
| CI / quality | **GitHub Actions** → **SonarQube Cloud** (OIDC) | Build, full test suite, quality-gate wait |
| Persistence | JSON files + JSONL activity log | Zero-dependency, inspectable, diff-able evidence |

---

## Screenshots and demo video

> **Placeholders — replace before submission.** No screenshots are committed yet; this
> section intentionally shows labelled placeholders instead of stock imagery.

**Capture procedure**

1. `npm ci`, `npx playwright install chromium`, configure `.env` (see below).
2. Terminal 1: `npx --yes http-server demo-site -p 4173 -a 127.0.0.1`
3. Terminal 2: `npm run dev` (API on `:8000`)
4. Terminal 3: `npm run dev:frontend` (dashboard on `:5173`)
5. Open `http://127.0.0.1:5173`, paste your operator token in **System Settings → Connect**.
6. Run a mission against `http://127.0.0.1:4173/`, then capture at **1600 × 1100**.
7. Save files as `docs/screenshots/<name>.png` and swap each placeholder below for
   `![<name>](docs/screenshots/<name>.png)`.

| # | Screenshot | What judges should see |
|---|---|---|
| 1 | `docs/screenshots/mission-control.png` | **Mission Control** — workflow succeeded, 5-stage table, metrics |
| 2 | `docs/screenshots/intelligence.png` | **Accessibility Intelligence** — violation cards with axe rule IDs and impact |
| 3 | `docs/screenshots/agent-operations.png` | **Agent Operations** — Detective ranking beside Engineer proposals |
| 4 | `docs/screenshots/repair-approval.png` | **Repair Engineering** — approval workspace with `APPLY_REPAIR` gate *closed* |
| 5 | `docs/screenshots/recovery-center.png` | **Recovery Center** — checkpoint inspection (`found`, `resumable`, `superstep`) |
| 6 | `docs/screenshots/verification-lab.png` | **Verification Lab** — Resolved / Remaining / Newly introduced rule columns |
| 7 | `docs/screenshots/after-repair-0-violations.png` | Re-scan of the fixture reporting **0 violations** |

```text
┌──────────────────────────────────────────────────────────────────────────┐
│  DEMO VIDEO PLACEHOLDER                                                  │
│  Suggested 90-second cut:                                                 │
│   0:00  4-violation baseline scan of the fixture                          │
│   0:15  Mission launched — Detective ranks, Engineer proposes              │
│   0:35  Approval gate: reason + APPLY_REPAIR, backup written              │
│   0:55  Re-scan → 0 violations, resolved rule IDs listed                  │
│   1:10  Refresh the dashboard — mission restored from checkpoint          │
│  Save as docs/demo.mp4 and embed:  ![demo](docs/demo.mp4)                 │
└──────────────────────────────────────────────────────────────────────────┘
```

---

## Installation (Windows PowerShell)

**Prerequisites:** Node.js **24.x**, npm 11+, Windows PowerShell 5.1+, Chromium via Playwright.

```powershell
# 1. Clone and enter the repository
git clone <repository-url>
Set-Location ACCESSIBILITY-GUARDIAN-AI

# 2. Install dependencies (exact lockfile versions)
npm ci

# 3. Install the Chromium build Playwright drives
npx playwright install chromium

# 4. Create your local environment file from the template
Copy-Item .env.example .env

# 5. Generate a strong 48-character operator token (API accepts 32-512) and write it into .env
$chars = 48..57 + 97..122
$token = -join ((1..48) | ForEach-Object { [char]($chars | Get-Random) })
(Get-Content .env) -replace '^AG_API_TOKEN=.*', "AG_API_TOKEN=$token" | Set-Content .env

# 6. Authorise the loopback demo origin used by the dashboard default target
(Get-Content .env) -replace '^AG_LOCAL_DEMO_ORIGINS=.*', 'AG_LOCAL_DEMO_ORIGINS=http://127.0.0.1:4173' | Set-Content .env

# 7. Build everything (backend + frontend typecheck + bundle) and run the suite
npm test
```

**Run it — three terminals:**

```powershell
# Terminal 1 — demo target site (fixture pages) on :4173
npx --yes http-server demo-site -p 4173 -a 127.0.0.1

# Terminal 2 — Fastify API on :8000
npm run dev

# Terminal 3 — Mission Control dashboard on :5173
npm run dev:frontend
```

Open **<http://127.0.0.1:5173>**, go to **System Settings**, paste your token from `.env`,
and press **Connect**. The dashboard probes a protected endpoint, confirms the credential, and
restores the last completed mission from its durable checkpoint.

> Never commit `.env`. It is excluded by `.gitignore`, and only the placeholder
> `.env.example` belongs in the repository.

---

## Environment configuration

`.env.example` — copy to `.env` and fill in what you need.

| Variable | Required | Purpose |
|---|---|---|
| `PORT` / `HOST` | no | API bind address (defaults `8000` / `127.0.0.1`) |
| `NODE_ENV` | yes for scans | `development` enables the explicit loopback demo allowlist |
| `AG_API_TOKEN` | **yes** | Operator Bearer token, 32–512 chars. Missing/short ⇒ every protected route returns `503` (fail closed) |
| `AG_API_TOKEN_SUBJECT` | no | Label recorded as the approval identity (≤ 120 chars) |
| `AG_LOCAL_DEMO_ORIGINS` | dev only | Exact loopback origin(s) allowed for demo scans, e.g. `http://127.0.0.1:4173` |
| `AUTONOMOUS_TARGET_URL` | for `npm run autonomous` | Authorised target; must be `http(s)` — the runner refuses to start without it |
| `AUTONOMOUS_DURATION_MS` | no | Run length (default `21600000` = 6 h) |
| `AUTONOMOUS_INTERVAL_MS` | no | Cadence (default `600000` = 10 min) |
| `OMEGA_TEST_PAUSE_AFTER_SUPERSTEP` / `OMEGA_TEST_CHECKPOINT_PAUSE_MS` | test only | Deterministic pause used by the pull-the-plug demonstration |
| `TIRION_API_KEY` | planned | Reserved for the future Tirion integration (not read at runtime yet) |
| `GITHUB_TOKEN` | planned | Reserved for a future GitHub integration (service module not implemented yet) |
| `SONAR_TOKEN` / `SONAR_PROJECT_KEY` | CI | Reserved for local Sonar scans; CI authenticates by **OIDC** instead |

---

## API overview

Base URL `http://127.0.0.1:8000`. All routes except `/health` require
`Authorization: Bearer <AG_API_TOKEN>`.

| Method | Route | Body | Returns |
|---|---|---|---|
| `GET` | `/health` | — | `{ status, project, timestamp }` (public) |
| `POST` | `/api/scan` | `{ url }` | `{ success, report }` — persisted scan report |
| `POST` | `/api/mission` | `{ url }` | Runs the full 5-stage workflow → `{ missionId, workflowRunId, status, result }` |
| `GET` | `/api/mission/last` | — | **Read-only** restore of the newest finished checkpoint (survives a dashboard refresh) |
| `POST` | `/api/recovery/inspect` | `{ workflowRunId }` | `{ found, resumable, checkpointPhase, superstep, completedNodeIds, nextNodeIds }` |
| `POST` | `/api/recovery/resume` | `{ workflowRunId }` | Resumes a resumable checkpoint; refuses finished runs |
| `POST` | `/api/repair/approve` | `{ filePath, expectedText, replacementText, approvalReason, confirmation: "APPLY_REPAIR", approvedBy? }` | Sandboxed, backed-up, exact-match HTML repair |
| `POST` | `/api/repair/verify` | `{ targetUrl, baselineScanId }` **or** `{ targetUrl, violationsBefore }` | Rule-level comparison: `resolvedRuleIds`, `remainingRuleIds`, `newlyIntroducedRuleIds` |

---

## npm commands

| Command | What it does |
|---|---|
| `npm run dev` | Backend in watch mode (`tsx watch`) on `:8000` |
| `npm run dev:frontend` | Vite dev server for Mission Control on `:5173` (proxies `/api`, `/health` → `:8000`) |
| `npm run build` | `tsc` (backend) + `tsc -p frontend/tsconfig.json` + `vite build` |
| `npm start` | Run the compiled API (`dist/backend/src/index.js`) |
| `npm run scan -- <url>` | One-shot scan; prints and persists the report |
| `npm run autonomous` | Six-hour (configurable) autonomous mission loop |
| `npm test` | **Build, then run all 4 backend suites** (33 tests) |
| `npm run test:dashboard` | Live dashboard reload regression (needs API + dashboard running) |

---

## Testing and verification

### Backend suite — 33 / 33 passing

```powershell
npm test
```

| Suite | File | Tests | Result |
|---|---|---|---|
| Security & policy | `backend/tests/security.test.ts` | 14 | pass |
| Scanner & restricted browser | `backend/tests/scanner.test.ts` | 6 | pass |
| Mission restore (read-only) | `backend/tests/mission-restore.test.ts` | 3 | pass |
| Autonomous runner & recovery | `backend/tests/autonomous-runner.test.ts` | 10 | pass |
| **Total** | | **33** | **33 pass · 0 fail** |

Representative coverage: Bearer auth on every sensitive route (and no token reflection),
fail-closed token configuration, SSRF/DNS-rebinding/metadata-endpoint rejection, origin-pinned
browser routing with service workers blocked, verification rule-ID comparisons (full, partial,
newly introduced, unchanged, invalid), read-only restore proven by directory hashing, the
documented 4-finding/4-proposal checkpoint, journal-ID ownership, interrupted-cycle recovery,
exclusive locking, and corrupt-metadata fail-closed.

### Dashboard reload regression — passing

```powershell
npm run test:dashboard      # requires :8000 (API) and :5173 (dashboard)
```

Observed result:

```json
{
  "restoredAfterReload": true,
  "expected": { "findings": 0, "proposals": 0, "violations": 0, "stages": 5 },
  "tokenInDom": false,
  "storageKeys": 0,
  "consoleProblems": 0
}
```

What that proves: a full page reload brings the mission back from the durable checkpoint
(**5 stages**), the approval gate stays closed until the operator confirms, **the operator
token never appears in the DOM**, nothing is written to `localStorage`/`sessionStorage` or
the URL, and the dashboard logs zero console errors. (When the documented checkpoint
`workflow_run_17692297-…` is the newest finished run, the same test additionally asserts
`{ findings: 4, proposals: 4, violations: 4 }` and `stages: 5`.)

---

## GitHub Actions and SonarQube quality gate

`.github/workflows/build.yml`

```yaml
permissions:
  contents: read
  id-token: write          # OIDC — no stored SonarQube secret

jobs:
  quality:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4        # fetch-depth: 0 — full history for new-code detection
      - uses: actions/setup-node@v4      # node 24, npm cache
      - run: npm ci
      - run: npm test                    # build + all 33 tests must pass first
      - uses: SonarSource/sonarqube-auth-action@v1.2     # OIDC → organization, project-key
      - uses: SonarSource/sonarqube-scan-action@v8.5.1   # sonarcloud.io, qualitygate.wait=true
```

**To activate it**

1. Create the project in **SonarQube Cloud** and enable **GitHub OIDC** authentication for
   the repository (no PAT to paste into GitHub secrets).
2. Push `main` (or open a PR) — the job installs, builds, runs the full suite, then scans.
3. `-Dsonar.qualitygate.wait=true` blocks up to 300 s and **fails the job** if the gate fails,
   so the badge in the PR is trustworthy.

> The workflow is configured but has **not yet run**; the quality-gate outcome is pending the
> first GitHub Actions analysis. This README will not claim a passing gate before that.

---

## Security model

| Surface | Control |
|---|---|
| **Credentials** | `.env` gitignored; only `.env.example` (empty placeholders) is committed. Tokens are compared via SHA-256 + `timingSafeEqual` and are never echoed in response bodies, the dashboard DOM, browser storage or URLs. |
| **Dashboard token handling** | Held in React memory for the tab session only; cleared on disconnect/401; asserted by the E2E test (`tokenInDom: false`, `storageKeys: 0`). |
| **Scan targets** | URL validation, credential rejection, reserved/metadata host blocking, private & link-local IPv4/IPv6 blocking, DNS-rebinding defence by pinning the resolved address into Chromium, context-wide request routing, service-worker blocking, loopback only via an exact development allowlist. |
| **File writes** | Approval identity from the authenticated principal, literal `APPLY_REPAIR` confirmation, reason required, project-relative HTML only, path-escape rejection after `realpath`, unique expected-text match, backup before write. |
| **Execution state** | Atomic checkpoint writes, exclusive runner lock, deterministic per-cycle journal IDs, corrupt-metadata fail-closed, read-only restore. |
| **Evidence integrity** | Verification trusts only persisted scan evidence matching `scanId` + `targetUrl`; caller-supplied counts are marked `untrusted`. |
| **CI secrets** | SonarQube Cloud authenticates via GitHub OIDC (`id-token: write`) — no long-lived scanner token in repository secrets. |
| **Privacy** | `data/`, `evidence/`, `logs/`, `.accessibility-guardian/` are excluded from Git so local run artefacts, backups and scans never leak into the repository. |

---

## Limitations and roadmap

### Completed and verified

- Two-agent mission workflow (Detective + Engineer) with durable checkpoints and tool journal
- Sandboxed, human-approved, backed-up HTML repair with rule-specific plans
- Persisted-baseline verification with rule-level resolved / remaining / new comparison
- Checkpoint restore for the dashboard (`GET /api/mission/last`, read-only)
- Autonomous six-hour runner: 36/36 successful cycles, lock, recovery, fail-closed metadata
- Security hardening: Bearer auth, SSRF policy, restricted browser context
- 33/33 backend tests + passing dashboard reload regression
- GitHub Actions build/test workflow with SonarQube Cloud OIDC scan configured

### Honest limitations

- **Automated checks only.** axe-core covers a defined rule set; it cannot judge cognitive
  load, meaningful focus order across a whole app, or real screen-reader experience. Nothing
  here is a WCAG certification or a substitute for human audit.
- **Repairs are HTML-only and exact-match.** The engine edits `.html`/`.htm` files inside the
  project with a unique text match — component refactors, CSS strategy changes and non-HTML
  assets remain human work (the Engineer emits `MANUAL_ACCESSIBILITY_REVIEW` for them).
- **Single-operator auth.** One shared Bearer token per deployment; no per-user RBAC or
  centralised audit database (the activity log is the local audit trail).
- **Local-first storage.** File-backed checkpoints and JSONL logs — no clustered or cloud
  persistence yet.
- **SonarQube Cloud gate not yet evaluated** (workflow configured; first run pending).
- **Tirion not wired** — reserved credential and workspace only.
- **GitHub PR integration not implemented** — `backend/src/github/github-service.ts` is an
  empty placeholder.
- **`omega-memory` / `omega-sdk` are declared dependencies but not yet imported** by the
  runtime; durable state today comes from `omega-core`'s run store, tool journal and the
  local checkpoint files.

### Roadmap

| Item | Status |
|---|---|
| Autonomous investigate → propose → verify loop | **Done** |
| Human approval gate, backups, path sandbox | **Done** |
| Checkpoint restore + pull-the-plug recovery | **Done** |
| Six-hour unattended operation | **Done** |
| SonarQube Cloud quality gate in CI | Configured — awaiting first run |
| Tirion quality integration | Planned (slot reserved) |
| GitHub issue/PR opening for approved repairs | Planned (`github-service.ts` stub) |
| `omega-memory` long-term mission memory | Planned |
| Multi-file and CSS repair operations | Planned |
| Per-user roles and a queryable audit store | Planned |
| Screen-reader / keyboard interaction verification | Planned |

---

## Hackathon impact statement

**Accessibility is the only area of software quality where the tooling stops before the work
starts.** Linters fix style, scanners find security holes and CI blocks broken builds — but
for the 15% of people who navigate the web with assistive technology, the pipeline ends with a
PDF of violations nobody has time to action.

ACCESSIBILITY GUARDIAN AI closes that loop autonomously and safely:

- **Investigation instead of a dump.** A Detective agent turns raw axe output into a ranked,
  impact-ordered queue an engineer can act on immediately.
- **Repairs that a human still owns.** The Engineer proposes; a person approves with a reason;
  the system writes a backup first. Autonomy where it is safe, a human where it matters.
- **Proof, not promises.** Every repair is re-verified against a persisted baseline at rule
  level — resolved, remaining and newly-introduced rule IDs are all reported.
- **It keeps working while you sleep.** 36 complete missions over six hours with every cycle
  checkpointed and auditable, plus tested recovery when a run is interrupted.
- **It defends itself.** SSRF-hardened scanning, timing-safe auth, path-sandboxed writes,
  fail-closed state handling — an autonomous system is only trustworthy if its failure modes
  are boring.

The demo page went from **four axe violations to zero**. The same loop, pointed at a
production site with an operator's approval, is what standing accessibility compliance looks
like: continuous, evidenced, and reversible.

---

<div align="center">

**ACCESSIBILITY GUARDIAN AI**
*Making the Digital World Accessible, One Night at a Time.*

Automated evidence supports — never replaces — human accessibility review.

[The Problem](#the-problem) · [Architecture](#architecture) · [Evidence](#six-hour-autonomous-execution) · [Setup](#installation-windows-powershell) · [Tests](#testing-and-verification)

</div>
