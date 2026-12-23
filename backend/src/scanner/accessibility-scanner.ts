import { chromium, type Browser, type BrowserContext, type Route } from "playwright";
import { AxeBuilder } from "@axe-core/playwright";
import { mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import path from "node:path";
import {
  authorizeScanTarget,
  isAllowedBrowserRequest
} from "../security/network-policy";

export async function createRestrictedBrowserContext(
  browser: Pick<Browser, "newContext">,
  authorizedOrigin: string
): Promise<BrowserContext> {
  const context = await browser.newContext({ serviceWorkers: "block" });
  await context.route("**/*", async (route: Route) => {
    if (isAllowedBrowserRequest(route.request().url(), authorizedOrigin)) {
      await route.continue();
    } else {
      await route.abort("blockedbyclient");
    }
  });
  return context;
}

export async function scanAccessibility(targetUrl: string) {
  const authorizedTarget = await authorizeScanTarget(targetUrl);
  const browser = await chromium.launch({
    headless: true,
    args: authorizedTarget.chromiumArgs
  });

  try {
    const context = await createRestrictedBrowserContext(browser, authorizedTarget.origin);
    const page = await context.newPage();
    await page.goto(authorizedTarget.url.toString(), {
      waitUntil: "domcontentloaded",
      timeout: 30000
    });

    const results = await new AxeBuilder({ page })
      .withTags([
        "wcag2a",
        "wcag2aa",
        "wcag21a",
        "wcag21aa",
        "wcag22aa"
      ])
      .analyze();

    const report = {
      scanId: `scan-${Date.now()}`,
      targetUrl,
      scannedAt: new Date().toISOString(),
      pageTitle: await page.title(),
      summary: {
        violations: results.violations.length,
        passes: results.passes.length,
        incomplete: results.incomplete.length,
        inapplicable: results.inapplicable.length
      },
      violations: results.violations.map((item) => ({
        id: item.id,
        impact: item.impact,
        description: item.description,
        help: item.help,
        helpUrl: item.helpUrl,
        tags: item.tags,
        affectedElements: item.nodes.map((node) => ({
          target: node.target,
          html: node.html,
          failureSummary: node.failureSummary
        }))
      }))
    };

    const evidenceDir = path.resolve("data/evidence");
    const logsDir = path.resolve("logs");

    mkdirSync(evidenceDir, { recursive: true });
    mkdirSync(logsDir, { recursive: true });

    writeFileSync(
      path.join(evidenceDir, `${report.scanId}.json`),
      JSON.stringify(report, null, 2)
    );

    appendFileSync(
      path.join(logsDir, "activity.jsonl"),
      JSON.stringify({
        timestamp: new Date().toISOString(),
        event: "ACCESSIBILITY_SCAN_COMPLETED",
        scanId: report.scanId,
        targetUrl,
        summary: report.summary
      }) + "\n"
    );

    return report;
  } finally {
    await browser.close();
  }
}

if (require.main === module) {
  const targetUrl = process.argv[2];

  if (!targetUrl) {
    console.error("Usage: npm run scan -- https://your-authorized-website.com");
    process.exitCode = 1;
  } else {
    scanAccessibility(targetUrl)
      .then((report) => console.log(JSON.stringify(report, null, 2)))
      .catch((error) => {
        console.error("Scan failed:", error);
        process.exitCode = 1;
      });
  }
}

