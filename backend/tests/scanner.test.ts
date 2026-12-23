import assert from "node:assert/strict";
import { test } from "node:test";
import type { Browser, BrowserContext, Route } from "playwright";
import {
  createRestrictedBrowserContext,
  scanAccessibility
} from "../src/scanner/accessibility-scanner";

test("restricted context blocks service workers and registers request filtering", async () => {
  let capturedHandler: ((route: Route) => Promise<void>) | undefined;
  let capturedPattern = "";
  let capturedOptions: unknown;

  const fakeContext = {
    route: async (pattern: string, handler: (route: Route) => Promise<void>) => {
      capturedPattern = pattern;
      capturedHandler = handler;
    }
  };

  const fakeBrowser = {
    newContext: async (options: unknown) => {
      capturedOptions = options;
      return fakeContext as unknown as BrowserContext;
    }
  } as unknown as Pick<Browser, "newContext">;

  await createRestrictedBrowserContext(
    fakeBrowser,
    "https://authorized.example"
  );

  assert.deepEqual(capturedOptions, { serviceWorkers: "block" });
  assert.equal(capturedPattern, "**/*");
  assert.equal(typeof capturedHandler, "function");
});

test("restricted context allows requests to the authorized origin", async () => {
  let handler: ((route: Route) => Promise<void>) | undefined;
  let continued = 0;
  let aborted = 0;

  const fakeBrowser = {
    newContext: async () => ({
      route: async (_pattern: string, callback: (route: Route) => Promise<void>) => {
        handler = callback;
      }
    })
  } as unknown as Pick<Browser, "newContext">;

  await createRestrictedBrowserContext(fakeBrowser, "https://authorized.example");

  const fakeRoute = {
    request: () => ({ url: () => "https://authorized.example/page" }),
    continue: async () => { continued++; },
    abort: async () => { aborted++; }
  } as unknown as Route;

  assert.ok(handler);
  await handler(fakeRoute);

  assert.equal(continued, 1);
  assert.equal(aborted, 0);
});

test("restricted context blocks cross-origin and unsafe requests", async () => {
  let handler: ((route: Route) => Promise<void>) | undefined;
  const aborted: string[] = [];
  let continued = 0;

  const fakeBrowser = {
    newContext: async () => ({
      route: async (_pattern: string, callback: (route: Route) => Promise<void>) => {
        handler = callback;
      }
    })
  } as unknown as Pick<Browser, "newContext">;

  await createRestrictedBrowserContext(fakeBrowser, "https://authorized.example");
  assert.ok(handler);

  for (const url of [
    "https://other.example/",
    "http://authorized.example/",
    "https://user:pass@authorized.example/",
    "file:///etc/passwd",
    "not-a-valid-url"
  ]) {
    const fakeRoute = {
      request: () => ({ url: () => url }),
      continue: async () => { continued++; },
      abort: async () => { aborted.push(url); }
    } as unknown as Route;

    await handler(fakeRoute);
  }

  assert.equal(continued, 0);
  assert.equal(aborted.length, 5);
});

test("scanner rejects malformed URLs before launching a browser", async () => {
  await assert.rejects(
    () => scanAccessibility("not-a-valid-url"),
    /valid HTTP or HTTPS URL/
  );
});

test("scanner rejects private and loopback targets before launching a browser", async () => {
  for (const url of [
    "http://127.0.0.1:8000/",
    "http://10.0.0.1/",
    "http://192.168.1.1/",
    "http://169.254.169.254/"
  ]) {
    await assert.rejects(
      () => scanAccessibility(url),
      /not allowed|private, reserved, or link-local/
    );
  }
});

test("scanner rejects non-HTTP protocols before launching a browser", async () => {
  await assert.rejects(
    () => scanAccessibility("file:///etc/passwd"),
    /HTTP or HTTPS/
  );
});
