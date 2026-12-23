import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { createApiApp } from "../src/index";
import { createRestrictedBrowserContext } from "../src/scanner/accessibility-scanner";
import type { Browser, BrowserContext, Route } from "playwright";
import { authenticateBearer } from "../src/security/api-auth";
import {
  compareViolationRuleIds,
  persistedBaselineEvidence
} from "../src/verification/verification";
import {
  authorizeScanTarget,
  isAllowedBrowserRequest
} from "../src/security/network-policy";

const validToken = "0123456789abcdef0123456789abcdef0123456789";

test("health remains public while sensitive API routes require Bearer auth", async () => {
  const app = createApiApp({ token: validToken, subject: "test-operator", logger: false });
  try {
    const health = await app.inject({ method: "GET", url: "/health" });
    assert.equal(health.statusCode, 200);

    const scan = await app.inject({ method: "POST", url: "/api/scan", payload: { url: "https://example.com" } });
    assert.equal(scan.statusCode, 401);

    const repair = await app.inject({
      method: "POST",
      url: "/api/repair/approve",
      payload: { approvedBy: "forged-operator", confirmation: "APPLY_REPAIR" }
    });
    assert.equal(repair.statusCode, 401);
    assert.equal(repair.body.includes(validToken), false);
  } finally {
    await app.close();
  }
});

test("invalid Bearer tokens are rejected and not reflected", async () => {
  const app = createApiApp({ token: validToken, logger: false });
  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/mission",
      headers: { authorization: `Bearer ${"x".repeat(44)}` },
      payload: { url: "https://example.com" }
    });
    assert.equal(response.statusCode, 401);
    assert.equal(response.body.includes("x".repeat(44)), false);
  } finally {
    await app.close();
  }
});

test("caller-supplied approver text is not the authenticated principal", () => {
  const auth = authenticateBearer(`Bearer ${validToken}`, validToken, "server-operator");
  assert.deepEqual(auth, { ok: true, principal: "server-operator" });
});

test("missing or malformed server token configuration fails closed", () => {
  assert.deepEqual(authenticateBearer(undefined, undefined, undefined), {
    ok: false,
    reason: "misconfigured"
  });
  assert.deepEqual(authenticateBearer(undefined, "short", undefined), {
    ok: false,
    reason: "misconfigured"
  });
});

test("private, reserved, link-local, loopback, and metadata targets are rejected", async () => {
  const targets = [
    "http://127.0.0.1:8000/",
    "http://10.0.0.1/",
    "http://172.16.0.1/",
    "http://192.168.1.1/",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]:8000/",
    "http://metadata.google.internal/"
  ];
  for (const target of targets) {
    await assert.rejects(() => authorizeScanTarget(target, { NODE_ENV: "production" }));
  }
});

test("DNS rebinding answers containing a private address are rejected", async () => {
  await assert.rejects(() => authorizeScanTarget(
    "https://rebind.example/",
    { NODE_ENV: "production" },
    async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "127.0.0.1", family: 4 }
    ]
  ));
});

test("public DNS is pinned and cross-origin redirects or requests are blocked", async () => {
  const target = await authorizeScanTarget(
    "https://site.example/path",
    { NODE_ENV: "production" },
    async () => [{ address: "93.184.216.34", family: 4 }]
  );
  assert.equal(target.pinnedAddress, "93.184.216.34");
  assert.ok(target.chromiumArgs.some(arg => arg.includes("MAP site.example 93.184.216.34")));
  assert.equal(isAllowedBrowserRequest("https://site.example/next", target.origin), true);
  assert.equal(isAllowedBrowserRequest("http://169.254.169.254/latest/meta-data/", target.origin), false);
  assert.equal(isAllowedBrowserRequest("https://other.example/", target.origin), false);
});

test("scanner blocks service workers and context-wide routing covers pages and popups", async () => {
  let contextOptions: unknown;
  let routePattern: string | undefined;
  let installedHandler: ((route: Route) => Promise<void>) | undefined;
  let pageCreatedAfterRoute = false;

  const fakeContext = {
    route: async (pattern: string, handler: (route: Route) => Promise<void>) => {
      routePattern = pattern;
      installedHandler = handler;
    },
    newPage: async () => {
      pageCreatedAfterRoute = installedHandler !== undefined;
      return {};
    }
  } as unknown as BrowserContext;
  const fakeBrowser = {
    newContext: async (options: unknown) => {
      contextOptions = options;
      return fakeContext;
    }
  } as unknown as Pick<Browser, "newContext">;

  const context = await createRestrictedBrowserContext(fakeBrowser, "https://site.example");
  await context.newPage();

  assert.deepEqual(contextOptions, { serviceWorkers: "block" });
  assert.equal(routePattern, "**/*");
  assert.equal(pageCreatedAfterRoute, true);
  assert.ok(installedHandler);

  const decide = async (url: string) => {
    let action = "";
    await installedHandler!({
      request: () => ({ url: () => url }),
      continue: async () => { action = "continued"; },
      abort: async () => { action = "aborted"; }
    } as unknown as Route);
    return action;
  };

  assert.equal(await decide("https://site.example/page-resource"), "continued");
  assert.equal(await decide("https://evil.example/page-redirect"), "aborted");
  assert.equal(await decide("http://169.254.169.254/latest/meta-data/"), "aborted");
  // Popup requests use the same context route rather than a page-local handler.
  assert.equal(await decide("https://evil.example/popup-resource"), "aborted");
});

test("count-only verification requests cannot establish success", async () => {
  const app = createApiApp({ token: validToken, logger: false });
  try {
    for (const payload of [
      { targetUrl: "https://example.com", violationsBefore: 100 },
      { targetUrl: "https://example.com", baselineScanId: "scan-123", violationsBefore: 100 },
      { targetUrl: "https://example.com" }
    ]) {
      const response = await app.inject({
        method: "POST",
        url: "/api/repair/verify",
        headers: { authorization: `Bearer ${validToken}` },
        payload
      });
      assert.equal(response.statusCode, 400);
      assert.equal(JSON.parse(response.body).success, false);
    }
  } finally {
    await app.close();
  }
});

test("missing persisted baseline is explicitly returned as unverified", async () => {
  const app = createApiApp({ token: validToken, logger: false });
  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/repair/verify",
      headers: { authorization: `Bearer ${validToken}` },
      payload: { targetUrl: "https://example.com", baselineScanId: "scan-9999999999999999" }
    });
    assert.equal(response.statusCode, 400);
    assert.deepEqual(JSON.parse(response.body), {
      success: false,
      verified: false,
      error: "Verification not completed: a valid persisted baseline is required."
    });
  } finally {
    await app.close();
  }
});

test("repair apply is disabled and arbitrary changes never modify source files", async () => {
  const sourceFile = path.resolve("demo-site/accessibility-test.html");
  const before = readFileSync(sourceFile, "utf8");
  const app = createApiApp({ token: validToken, logger: false });
  try {
    for (const payload of [
      {
        filePath: "demo-site/accessibility-test.html",
        expectedText: "<title>Accessibility Test Page — Accessibility Guardian AI</title>",
        replacementText: "<title>Changed by arbitrary request</title>",
        approvalReason: "Test-only request",
        confirmation: "APPLY_REPAIR"
      },
      { confirmation: "APPLY_REPAIR", replacementText: "arbitrary" },
      { replacementText: "arbitrary" }
    ]) {
      const repair = await app.inject({
        method: "POST",
        url: "/api/repair/approve",
        headers: { authorization: `Bearer ${validToken}` },
        payload
      });
      assert.equal(repair.statusCode, 409);
      assert.deepEqual(JSON.parse(repair.body), {
        success: false,
        error: "Repair application is unavailable: the proposal-bound approval contract is not implemented."
      });
      assert.equal(readFileSync(sourceFile, "utf8"), before);
    }

    const recovery = await app.inject({
      method: "POST",
      url: "/api/recovery/resume",
      headers: { authorization: `Bearer ${validToken}` },
      payload: { workflowRunId: "missing-workflow" }
    });
    assert.equal(recovery.statusCode, 400);
    assert.deepEqual(JSON.parse(recovery.body), { success: false, error: "Recovery request failed." });
  } finally {
    await app.close();
  }
});

test("API scan failures hide internal scanner diagnostics", async () => {
  const app = createApiApp({ token: validToken, logger: false });
  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/scan",
      headers: { authorization: `Bearer ${validToken}` },
      payload: { url: "http://127.0.0.1:8000/" }
    });
    assert.equal(response.statusCode, 500);
    assert.deepEqual(JSON.parse(response.body), { success: false, error: "Scan failed." });
  } finally {
    await app.close();
  }
});

test("persisted local baseline response never claims tamper protection", () => {
  const evidence = persistedBaselineEvidence({
    scanId: "scan-123",
    scannedAt: "2026-01-01T00:00:00.000Z"
  }, ["image-alt"]);
  assert.equal(evidence.provenance, "persisted_local_json");
  assert.equal(evidence.integrityProtected, false);
  assert.equal(evidence.trusted, false);
});

test("verification reports fully resolved baseline rule IDs", () => {
  assert.deepEqual(compareViolationRuleIds(["image-alt", "button-name"], []), {
    baselineRuleIds: ["button-name", "image-alt"],
    currentRuleIds: [],
    resolvedRuleIds: ["button-name", "image-alt"],
    remainingRuleIds: [],
    newlyIntroducedRuleIds: []
  });
});

test("verification reports partially resolved baseline rule IDs", () => {
  const result = compareViolationRuleIds(["image-alt", "button-name"], ["button-name"]);
  assert.deepEqual(result.resolvedRuleIds, ["image-alt"]);
  assert.deepEqual(result.remainingRuleIds, ["button-name"]);
  assert.deepEqual(result.newlyIntroducedRuleIds, []);
});

test("verification reports newly introduced rule IDs", () => {
  const result = compareViolationRuleIds(["image-alt"], ["image-alt", "color-contrast"]);
  assert.deepEqual(result.remainingRuleIds, ["image-alt"]);
  assert.deepEqual(result.newlyIntroducedRuleIds, ["color-contrast"]);
});

test("verification reports unchanged rule IDs", () => {
  const result = compareViolationRuleIds(["image-alt"], ["image-alt"]);
  assert.deepEqual(result.resolvedRuleIds, []);
  assert.deepEqual(result.remainingRuleIds, ["image-alt"]);
  assert.deepEqual(result.newlyIntroducedRuleIds, []);
});

test("verification rejects invalid baseline rule IDs and API baseline input", async () => {
  assert.throws(() => compareViolationRuleIds(["image-alt", ""], []), /baseline rule IDs/);

  const app = createApiApp({ token: validToken, logger: false });
  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/repair/verify",
      headers: { authorization: `Bearer ${validToken}` },
      payload: { targetUrl: "https://example.com", baselineScanId: "../outside" }
    });
    assert.equal(response.statusCode, 400);
  } finally {
    await app.close();
  }
});

test("local demo is authorized only by an exact development allowlist entry", async () => {
  const environment = {
    NODE_ENV: "development",
    AG_LOCAL_DEMO_ORIGINS: "http://127.0.0.1:4173"
  };
  const target = await authorizeScanTarget("http://127.0.0.1:4173/", environment);
  assert.equal(target.localDemo, true);
  assert.equal(target.pinnedAddress, "127.0.0.1");

  await assert.rejects(() => authorizeScanTarget("http://127.0.0.1:4174/", environment));
  await assert.rejects(() => authorizeScanTarget("http://127.0.0.1:4173/", {
    ...environment,
    NODE_ENV: "production"
  }));
});
