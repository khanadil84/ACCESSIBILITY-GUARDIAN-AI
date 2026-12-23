import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { applyApprovedRepair } from "../src/engine/repair-engine";
import { createRepairProposals } from "../src/agents/engineer";

function withProject(run: (root: string, filePath: string) => void): void {
  const root = mkdtempSync(path.join(os.tmpdir(), "guardian-repair-test-"));
  const filePath = "demo-site/page.html";
  mkdirSync(path.join(root, "demo-site"), { recursive: true });
  writeFileSync(path.join(root, filePath), "<button>Old</button>", "utf8");
  try {
    run(root, filePath);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function request(root: string, filePath: string) {
  return {
    projectRoot: root,
    filePath,
    expectedText: "<button>Old</button>",
    replacementText: "<button aria-label=\"Save\">Old</button>",
    approved: true,
    approvedBy: "test-operator",
    approvalReason: "Provide an accessible name"
  };
}

test("Accessibility Engineer emits proposal-only, non-executable guidance", () => {
  const result = createRepairProposals([]);
  assert.equal(result.executionMode, "PROPOSAL_ONLY");
  assert.equal(result.executionPolicy.automaticSourceModification, false);
  assert.equal(result.executionPolicy.explicitHumanApprovalRequired, true);
});

test("approved repair atomically replaces the file and preserves its backup", () => {
  withProject((root, filePath) => {
    const result = applyApprovedRepair(request(root, filePath));
    assert.equal(result.success, true);
    assert.equal(result.filePath, filePath);
    assert.ok(result.backupPath);
    assert.equal(readFileSync(path.join(root, filePath), "utf8"), "<button aria-label=\"Save\">Old</button>");
    assert.equal(readFileSync(path.join(root, result.backupPath!), "utf8"), "<button>Old</button>");
  });
});

test("failed atomic replacement is not reported successful and retains original plus backup", () => {
  withProject((root, filePath) => {
    const failed = applyApprovedRepair(request(root, filePath), {
      writeTemporaryFile: (temporaryPath, content) => writeFileSync(temporaryPath, content, { encoding: "utf8", flag: "wx" }),
      replaceFile: () => { throw new Error("simulated replacement failure"); },
      removeTemporaryFile: temporaryPath => rmSync(temporaryPath, { force: true })
    });
    assert.equal(failed.success, false);
    assert.match(failed.message, /Atomic write failed/);
    assert.equal(readFileSync(path.join(root, filePath), "utf8"), "<button>Old</button>");
    assert.ok(failed.repairId);
    const backupDirectory = path.join(root, ".accessibility-guardian", "backups");
    const backups = readdirSync(backupDirectory);
    assert.equal(backups.length, 1);
    assert.equal(readFileSync(path.join(backupDirectory, backups[0]), "utf8"), "<button>Old</button>");
  });
});

test("a stale or ambiguous expected text never changes the target", () => {
  withProject((root, filePath) => {
    const stale = applyApprovedRepair({ ...request(root, filePath), expectedText: "not present" });
    assert.equal(stale.success, false);
    assert.equal(readFileSync(path.join(root, filePath), "utf8"), "<button>Old</button>");

    writeFileSync(path.join(root, filePath), "<button>Old</button><button>Old</button>", "utf8");
    const ambiguous = applyApprovedRepair(request(root, filePath));
    assert.equal(ambiguous.success, false);
    assert.equal(readFileSync(path.join(root, filePath), "utf8"), "<button>Old</button><button>Old</button>");
  });
});
