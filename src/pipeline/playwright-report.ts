import { readFileSync } from "node:fs";
import { parseNarrationFile } from "../e2e/parse-narration.js";
import type { VideoSegmentInput } from "../types.js";

// ─── Playwright JSON Report Types (local, no @playwright/test dependency) ────

interface PWJsonReport {
  suites: PWJsonSuite[];
}

interface PWJsonSuite {
  title: string;
  file: string;
  specs: PWJsonSpec[];
  suites: PWJsonSuite[];
}

interface PWJsonSpec {
  title: string;
  tests: PWJsonTest[];
}

interface PWJsonTest {
  status: string;
  results: PWJsonTestResult[];
}

interface PWJsonTestResult {
  status: string;
  startTime: string;
  duration: number;
  steps: PWJsonTestStep[];
}

interface PWJsonTestStep {
  title: string;
  startTime: string;
  duration: number;
  steps: PWJsonTestStep[];
}

// ─── Public API ──────────────────────────────────────────────────────────────

export interface PlaywrightReportOptions {
  /** Path to the Playwright JSON reporter output file */
  reportPath: string;
  /** Filter to a specific test by title (required when report contains multiple tests) */
  testTitle?: string;
  /** Narration source: path to .narration.md file, or a label→text map */
  narration?: string | Record<string, string>;
}

interface FlatTest {
  specTitle: string;
  result: PWJsonTestResult;
}

/**
 * Parse a Playwright JSON reporter output and produce VideoSegmentInput[]
 * for use with processVideo(). Each top-level test.step() becomes a segment
 * with video-relative timing derived from the report timestamps.
 */
export function segmentsFromPlaywrightReport(
  options: PlaywrightReportOptions,
): VideoSegmentInput[] {
  const { reportPath, testTitle, narration } = options;

  // Read and parse report
  let reportJson: unknown;
  try {
    reportJson = JSON.parse(readFileSync(reportPath, "utf8"));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to read Playwright report: ${msg}`);
  }

  const report = reportJson as PWJsonReport;
  if (!report.suites || !Array.isArray(report.suites)) {
    throw new Error("Invalid Playwright report: missing 'suites' array");
  }

  // Flatten nested suites to collect all test results
  const flatTests = flattenSuites(report.suites);

  if (flatTests.length === 0) {
    throw new Error("Playwright report contains no test results");
  }

  // Select the target test
  let selected: FlatTest;
  if (flatTests.length === 1) {
    selected = flatTests[0];
  } else if (testTitle) {
    const match = flatTests.find((t) => t.specTitle === testTitle);
    if (!match) {
      const available = flatTests.map((t) => `  - "${t.specTitle}"`).join("\n");
      throw new Error(
        `Test "${testTitle}" not found in report. Available tests:\n${available}`,
      );
    }
    selected = match;
  } else {
    const available = flatTests.map((t) => `  - "${t.specTitle}"`).join("\n");
    throw new Error(
      `Report contains ${flatTests.length} tests. Use --test-title to select one:\n${available}`,
    );
  }

  const result = selected.result;
  const baseTime = Date.parse(result.startTime);

  // Extract top-level steps, filtering out hooks
  const steps = result.steps.filter(
    (s) => !s.title.startsWith("Before Hooks") && !s.title.startsWith("After Hooks"),
  );

  if (steps.length === 0) {
    throw new Error(
      `Test "${selected.specTitle}" has no content steps (only hooks found)`,
    );
  }

  // Load narration source
  const narrationMap = resolveNarration(narration);

  // Build segments
  return steps.map((step) => {
    const startMs = Date.parse(step.startTime) - baseTime;
    const endMs = startMs + step.duration;
    const label = step.title;

    let narrationText = "";
    if (narrationMap) {
      const match = narrationMap.get(label);
      if (match) {
        narrationText = match;
      } else {
        console.warn(`No narration found for step: "${label}"`);
      }
    }

    return { label, narrationText, startMs, endMs };
  });
}

// ─── Internal Helpers ────────────────────────────────────────────────────────

function flattenSuites(suites: PWJsonSuite[]): FlatTest[] {
  const tests: FlatTest[] = [];

  for (const suite of suites) {
    for (const spec of suite.specs) {
      for (const test of spec.tests) {
        // Take the first result (retries produce additional results)
        const result = test.results[0];
        if (result) {
          tests.push({ specTitle: spec.title, result });
        }
      }
    }
    // Recurse into nested suites (describe blocks)
    tests.push(...flattenSuites(suite.suites));
  }

  return tests;
}

function resolveNarration(
  narration: string | Record<string, string> | undefined,
): Map<string, string> | null {
  if (!narration) return null;

  if (typeof narration === "object") {
    return new Map(Object.entries(narration));
  }

  // String path — detect format by extension
  if (narration.endsWith(".narration.md")) {
    const parsed = parseNarrationFile(narration);
    return new Map(parsed.sections.map((s) => [s.label, s.narrationText]));
  }

  // Assume JSON file with label→text mapping
  try {
    const raw = JSON.parse(readFileSync(narration, "utf8"));
    if (typeof raw === "object" && raw !== null && !Array.isArray(raw)) {
      return new Map(Object.entries(raw as Record<string, string>));
    }
    throw new Error("Narration JSON must be an object mapping labels to narration text");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to load narration file: ${msg}`);
  }
}
