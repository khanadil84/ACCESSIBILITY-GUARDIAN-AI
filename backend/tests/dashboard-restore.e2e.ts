import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright";

const DASHBOARD_ORIGIN = "http://127.0.0.1:5173";
const API_ORIGIN = "http://127.0.0.1:8000";

/** The completed mission the dashboard has to come back with after a refresh. */
const DOCUMENTED_RUN = "workflow_run_17692297-cc18-4a8c-8de8-95602fa48036";

interface ExpectedCounts {
  findings: number;
  proposals: number;
  violations: number;
  stages: number;
}

interface LastMissionBody {
  success: boolean;
  restored: boolean;
  message?: string;
  missionId?: string;
  workflowRunId?: string;
  status?: string;
  targetUrl?: string;
  counts?: { findings: number; proposals: number; violations: number };
  result?: { steps?: unknown[] };
}

function readToken(): string {
  const contents = readFileSync(path.resolve(".env"), "utf8");
  const match = contents.match(/^AG_API_TOKEN=(.*)$/m);
  const token = match?.[1]?.trim() ?? "";
  if (!token) throw new Error("AG_API_TOKEN is missing from .env");
  return token;
}

async function assertReachable(url: string, label: string): Promise<void> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  } catch (error) {
    throw new Error(
      `${label} is not reachable at ${url} (${error instanceof Error ? error.message : error}). ` +
      `Start it before running this test.`
    );
  }
}

async function fetchLastMission(token: string): Promise<LastMissionBody> {
  const response = await fetch(`${API_ORIGIN}/api/mission/last`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15000)
  });
  if (response.status === 401) throw new Error("The backend rejected the operator token.");
  if (!response.ok) throw new Error(`GET /api/mission/last failed with HTTP ${response.status}`);
  return await response.json() as LastMissionBody;
}

async function nav(page: Page, label: string): Promise<void> {
  await page.locator(".side-nav button", { hasText: label }).first().click();
  await page.waitForTimeout(300);
}

async function connect(page: Page, token: string): Promise<void> {
  await nav(page, "System Settings");
  await page.fill("#operator-token", token);
  await page.locator("button:has-text('Connect')").last().click();
  await page.waitForSelector("text=Operator linked", { timeout: 20000 });
}

/**
 * Asserts the whole restored mission is on screen: workflow status and stages,
 * the scan report, the detective findings and the engineer proposals with the
 * human approval gate still closed.
 */
async function assertMissionVisible(page: Page, expected: ExpectedCounts): Promise<void> {
  await nav(page, "Mission Control");
  await page.locator(".metric-strip").getByText("Workflow succeeded").waitFor({ timeout: 25000 });
  await page.waitForSelector("#mission-stages .data-table tbody tr", { timeout: 25000 });
  assert.equal(
    await page.locator("#mission-stages .data-table tbody tr").count(),
    expected.stages,
    "restored mission should show every recorded workflow stage"
  );

  await nav(page, "Accessibility Intelligence");
  if (expected.violations > 0) {
    await page.waitForSelector(".violation-card", { timeout: 25000 });
  } else {
    await page.getByText("No violations returned by this scan").waitFor({ timeout: 25000 });
  }
  assert.equal(
    await page.locator(".violation-card").count(),
    expected.violations,
    "restored mission should show the expected scan violations"
  );

  await nav(page, "Agent Operations");
  await page.locator("#detective").waitFor({ state: "visible", timeout: 25000 });

  const detectiveMetrics = page.locator("#detective .metric-strip");
  if (expected.findings > 0) {
    await detectiveMetrics.waitFor({ timeout: 25000 });
  } else {
    const hasMetrics = await detectiveMetrics.count();
    if (hasMetrics === 0) {
      await page.getByText("No detective output yet").waitFor({ timeout: 25000 });
    }
  }

  assert.equal(
    await page.locator("#detective .finding-row").count(),
    expected.findings,
    "restored mission should show the expected detective findings"
  );

  await nav(page, "Repair Engineering");
  if (expected.proposals > 0) {
    await page.waitForSelector("#proposal-list .proposal-index-item", { timeout: 25000 });
    assert.equal(
      await page.locator("#proposal-list .proposal-index-item").count(),
      expected.proposals,
      "restored mission should show its engineer repair proposals"
    );
    await page.waitForSelector(".approval", { timeout: 25000 });
    assert.equal(
      await page.locator("button:has-text('Apply this approved repair')").isEnabled(),
      false,
      "the human approval gate must stay closed until the operator confirms"
    );
  } else {
    await page.getByText("No repair proposals in this session").waitFor({ timeout: 25000 });
    assert.equal(
      await page.locator("#proposal-list .proposal-index-item").count(),
      0,
      "a mission without findings should not invent repair proposals"
    );
  }
}

async function assertRestoreActivity(page: Page): Promise<void> {
  await nav(page, "Mission Activity");
  await page.waitForSelector(".activity-row", { timeout: 25000 });
  const first = await page.locator(".activity-row").first().innerText();
  assert.match(first, /Mission restore/, "reconnect should record the mission restore");
}

(async () => {
  const token = readToken();
  await assertReachable(`${DASHBOARD_ORIGIN}/`, "The Vite dashboard");
  await assertReachable(`${API_ORIGIN}/health`, "The Fastify backend");

  const restored = await fetchLastMission(token);
  assert.equal(restored.restored, true, restored.message ?? "no completed mission checkpoint found");

  const expected: ExpectedCounts = {
    findings: restored.counts?.findings ?? 0,
    proposals: restored.counts?.proposals ?? 0,
    violations: restored.counts?.violations ?? 0,
    stages: restored.result?.steps?.length ?? 0
  };
  if (restored.workflowRunId === DOCUMENTED_RUN) {
    assert.deepEqual(
      restored.counts,
      { findings: 4, proposals: 4, violations: 4 },
      "the documented checkpoint must restore four findings and four proposals"
    );
    assert.equal(expected.stages, 5);
  }

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
  const problems: string[] = [];
  page.on("console", message => {
    if (message.type() === "error") problems.push(`console: ${message.text()}`);
  });
  page.on("pageerror", error => problems.push(`pageerror: ${error.message}`));

  try {
    await page.goto(DASHBOARD_ORIGIN, { waitUntil: "networkidle" });

    // Fresh dashboard: nothing in memory yet, then connect -> mission restored.
    await connect(page, token);
    await assertMissionVisible(page, expected);
    await assertRestoreActivity(page);

    // The regression: a full page reload must bring the mission back too.
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(
      await page.locator(".metric-strip").getByText("Workflow succeeded").count(),
      0,
      "a fresh load must not show a mission before reconnecting"
    );

    await connect(page, token);
    await assertMissionVisible(page, expected);
    await assertRestoreActivity(page);

    // Secrets stay out of the page, storage and URL.
    const html = await page.content();
    assert.equal(html.includes(token), false, "the token must never appear in the DOM");
    const storage = await page.evaluate(() => ({
      local: Object.keys(window.localStorage),
      session: Object.keys(window.sessionStorage),
      url: window.location.href
    }));
    assert.deepEqual(storage.local, [], "nothing may be written to localStorage");
    assert.deepEqual(storage.session, [], "nothing may be written to sessionStorage");
    assert.equal(storage.url.includes(token), false, "the token must never appear in the URL");

    assert.deepEqual(problems, [], "the dashboard should log no console errors");

    console.log(JSON.stringify({
      workflowRunId: restored.workflowRunId,
      missionId: restored.missionId,
      restoredAfterReload: true,
      expected,
      tokenInDom: false,
      storageKeys: 0,
      consoleProblems: problems.length
    }, null, 2));
  } finally {
    await browser.close();
  }

  // Exit explicitly so lingering undici/socket handles cannot alter the exit code.
  process.exit(0);
})().catch(error => {
  console.error("DASHBOARD RESTORE TEST FAILED");
  console.error(error instanceof Error && error.stack ? error.stack : error);
  process.exit(1);
});
