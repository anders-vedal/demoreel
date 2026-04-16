import { pathToFileURL } from "node:url";
import type { DemoConfig, HooksMap, Script, SegmentResult, ValidationResult } from "../types.js";
import { resolveBaseUrl } from "../config.js";
import { launchBrowser, closeBrowser } from "../playwright/browser.js";
import { executeAction } from "../playwright/actions.js";

async function loadHooks(script: Script): Promise<HooksMap | undefined> {
  if (!script.hooksPath) return undefined;
  const mod = await import(pathToFileURL(script.hooksPath).href);
  return mod.hooks as HooksMap;
}

export async function validate(script: Script, config: DemoConfig): Promise<ValidationResult> {
  const baseUrl = resolveBaseUrl(script, config);
  const session = await launchBrowser({
    headless: true,
    resolution: config.resolution,
    recordVideo: false,
    baseURL: baseUrl,
  });

  const hooks = await loadHooks(script);
  const results: SegmentResult[] = [];

  try {
    await session.page.goto(baseUrl);

    for (const segment of script.segments) {
      try {
        for (const action of segment.actions) {
          await executeAction(session.page, action, hooks);
        }
        results.push({ segmentId: segment.id, status: "pass" });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        results.push({
          segmentId: segment.id,
          status: "fail",
          error: message,
          failedAction: segment.actions.find(() => true)?.raw,
        });
      }
    }
  } finally {
    await closeBrowser(session);
  }

  return {
    scriptName: script.meta.name,
    segments: results,
    allPassed: results.every((r) => r.status === "pass"),
  };
}

export function printValidationReport(result: ValidationResult): void {
  const total = result.segments.length;
  const passed = result.segments.filter((r) => r.status === "pass").length;

  console.log(`\nValidating: ${result.scriptName} (${total} segments)\n`);

  for (const seg of result.segments) {
    if (seg.status === "pass") {
      console.log(`  ✓ ${seg.segmentId}: passed`);
    } else {
      console.log(`  ✗ ${seg.segmentId}: failed`);
      if (seg.error) console.log(`    → ${seg.error}`);
    }
  }

  console.log(`\nResult: ${passed}/${total} segments passed`);
}
