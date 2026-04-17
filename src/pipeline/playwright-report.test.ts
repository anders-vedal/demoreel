import { vi, describe, it, expect, beforeEach } from "vitest";
import type { VideoSegmentInput } from "../types.js";

// Mock fs so we control what readFileSync returns
vi.mock("node:fs", () => ({
  default: { readFileSync: vi.fn(), writeFileSync: vi.fn() },
  readFileSync: vi.fn(),
  writeFileSync: vi.fn(),
  readdirSync: vi.fn(() => []),
}));

import { readFileSync } from "node:fs";
import { segmentsFromPlaywrightReport } from "./playwright-report.js";

const mockedReadFile = vi.mocked(readFileSync);

// ─── Fixtures ────────────────────────────────────────────────────────────────

const BASE_TIME = "2026-04-17T10:00:00.000Z";

function makeReport(specs: { title: string; steps: { title: string; offsetMs: number; durationMs: number }[] }[]) {
  return {
    suites: [{
      title: "test.spec.ts",
      file: "test.spec.ts",
      specs: specs.map((spec) => ({
        title: spec.title,
        tests: [{
          status: "expected",
          results: [{
            status: "passed",
            startTime: BASE_TIME,
            duration: 10000,
            steps: [
              { title: "Before Hooks", startTime: BASE_TIME, duration: 100, steps: [] },
              ...spec.steps.map((s) => ({
                title: s.title,
                startTime: new Date(Date.parse(BASE_TIME) + s.offsetMs).toISOString(),
                duration: s.durationMs,
                steps: [],
              })),
              { title: "After Hooks", startTime: new Date(Date.parse(BASE_TIME) + 9000).toISOString(), duration: 100, steps: [] },
            ],
          }],
        }],
      })),
      suites: [],
    }],
  };
}

const SINGLE_TEST_REPORT = makeReport([{
  title: "Dashboard overview",
  steps: [
    { title: "Navigate to dashboard", offsetMs: 200, durationMs: 2000 },
    { title: "Verify metrics", offsetMs: 2500, durationMs: 3000 },
    { title: "Check sidebar", offsetMs: 6000, durationMs: 1500 },
  ],
}]);

const MULTI_TEST_REPORT = makeReport([
  {
    title: "Login flow",
    steps: [{ title: "Enter credentials", offsetMs: 100, durationMs: 1000 }],
  },
  {
    title: "Dashboard overview",
    steps: [{ title: "Navigate to dashboard", offsetMs: 200, durationMs: 2000 }],
  },
]);

// ─── Tests ───────────────────────────────────────────────────────────────────

beforeEach(() => {
  vi.resetAllMocks();
});

describe("segmentsFromPlaywrightReport", () => {
  it("extracts segments with video-relative timing from a single-test report", () => {
    mockedReadFile.mockReturnValueOnce(JSON.stringify(SINGLE_TEST_REPORT));

    const segments = segmentsFromPlaywrightReport({ reportPath: "report.json" });

    expect(segments).toHaveLength(3);
    expect(segments[0]).toEqual<VideoSegmentInput>({
      label: "Navigate to dashboard",
      narrationText: "",
      startMs: 200,
      endMs: 2200,
    });
    expect(segments[1]).toEqual<VideoSegmentInput>({
      label: "Verify metrics",
      narrationText: "",
      startMs: 2500,
      endMs: 5500,
    });
    expect(segments[2]).toEqual<VideoSegmentInput>({
      label: "Check sidebar",
      narrationText: "",
      startMs: 6000,
      endMs: 7500,
    });
  });

  it("filters out Before Hooks and After Hooks steps", () => {
    mockedReadFile.mockReturnValueOnce(JSON.stringify(SINGLE_TEST_REPORT));
    const segments = segmentsFromPlaywrightReport({ reportPath: "report.json" });

    const labels = segments.map((s) => s.label);
    expect(labels).not.toContain("Before Hooks");
    expect(labels).not.toContain("After Hooks");
  });

  it("throws when report contains multiple tests and no testTitle given", () => {
    mockedReadFile.mockReturnValueOnce(JSON.stringify(MULTI_TEST_REPORT));

    expect(() =>
      segmentsFromPlaywrightReport({ reportPath: "report.json" }),
    ).toThrow(/contains 2 tests.*--test-title/);
  });

  it("selects correct test when testTitle is provided", () => {
    mockedReadFile.mockReturnValueOnce(JSON.stringify(MULTI_TEST_REPORT));

    const segments = segmentsFromPlaywrightReport({
      reportPath: "report.json",
      testTitle: "Login flow",
    });

    expect(segments).toHaveLength(1);
    expect(segments[0].label).toBe("Enter credentials");
  });

  it("throws when testTitle does not match any test", () => {
    mockedReadFile.mockReturnValueOnce(JSON.stringify(MULTI_TEST_REPORT));

    expect(() =>
      segmentsFromPlaywrightReport({
        reportPath: "report.json",
        testTitle: "Nonexistent test",
      }),
    ).toThrow(/not found.*Available tests/);
  });

  it("throws on empty report (no suites)", () => {
    mockedReadFile.mockReturnValueOnce(JSON.stringify({ suites: [] }));

    expect(() =>
      segmentsFromPlaywrightReport({ reportPath: "report.json" }),
    ).toThrow("no test results");
  });

  it("throws on invalid report structure", () => {
    mockedReadFile.mockReturnValueOnce(JSON.stringify({ wrong: true }));

    expect(() =>
      segmentsFromPlaywrightReport({ reportPath: "report.json" }),
    ).toThrow("missing 'suites' array");
  });

  it("throws when report file cannot be read", () => {
    mockedReadFile.mockImplementationOnce(() => {
      throw new Error("ENOENT: no such file");
    });

    expect(() =>
      segmentsFromPlaywrightReport({ reportPath: "missing.json" }),
    ).toThrow("Failed to read Playwright report");
  });

  it("matches narration from a Record<string, string> map", () => {
    mockedReadFile.mockReturnValueOnce(JSON.stringify(SINGLE_TEST_REPORT));

    const segments = segmentsFromPlaywrightReport({
      reportPath: "report.json",
      narration: {
        "Navigate to dashboard": "Here we navigate to the main dashboard view.",
        "Verify metrics": "The metrics panel shows key performance indicators.",
      },
    });

    expect(segments[0].narrationText).toBe("Here we navigate to the main dashboard view.");
    expect(segments[1].narrationText).toBe("The metrics panel shows key performance indicators.");
    expect(segments[2].narrationText).toBe(""); // no match for "Check sidebar"
  });

  it("warns on unmatched narration labels", () => {
    mockedReadFile.mockReturnValueOnce(JSON.stringify(SINGLE_TEST_REPORT));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    segmentsFromPlaywrightReport({
      reportPath: "report.json",
      narration: { "Navigate to dashboard": "Some text" },
    });

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("Verify metrics"));
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("Check sidebar"));
    warnSpy.mockRestore();
  });

  it("loads narration from a .narration.md file path", () => {
    // First call: report file, second call: narration file (via parseNarrationFile)
    mockedReadFile
      .mockReturnValueOnce(JSON.stringify(SINGLE_TEST_REPORT))
      .mockReturnValueOnce([
        "---",
        "spec: test.spec.ts",
        "---",
        "# Dashboard Demo",
        "",
        "Overview of the dashboard.",
        "",
        "## Navigate to dashboard",
        "",
        "> Let's open the dashboard and see what's available.",
        "",
        "## Verify metrics",
        "",
        "> The metrics section shows real-time KPIs.",
        "",
      ].join("\n"));

    const segments = segmentsFromPlaywrightReport({
      reportPath: "report.json",
      narration: "demo.narration.md",
    });

    expect(segments[0].narrationText).toBe("Let's open the dashboard and see what's available.");
    expect(segments[1].narrationText).toBe("The metrics section shows real-time KPIs.");
    expect(segments[2].narrationText).toBe(""); // no narration for "Check sidebar"
  });

  it("loads narration from a JSON file path", () => {
    mockedReadFile
      .mockReturnValueOnce(JSON.stringify(SINGLE_TEST_REPORT))
      .mockReturnValueOnce(JSON.stringify({
        "Navigate to dashboard": "Opening the dashboard.",
      }));

    const segments = segmentsFromPlaywrightReport({
      reportPath: "report.json",
      narration: "narration.json",
    });

    expect(segments[0].narrationText).toBe("Opening the dashboard.");
  });

  it("handles nested suites (describe blocks)", () => {
    const report = {
      suites: [{
        title: "outer.spec.ts",
        file: "outer.spec.ts",
        specs: [],
        suites: [{
          title: "Nested describe",
          file: "outer.spec.ts",
          specs: [{
            title: "Inner test",
            tests: [{
              status: "expected",
              results: [{
                status: "passed",
                startTime: BASE_TIME,
                duration: 5000,
                steps: [{
                  title: "Do something",
                  startTime: new Date(Date.parse(BASE_TIME) + 500).toISOString(),
                  duration: 1000,
                  steps: [],
                }],
              }],
            }],
          }],
          suites: [],
        }],
      }],
    };

    mockedReadFile.mockReturnValueOnce(JSON.stringify(report));
    const segments = segmentsFromPlaywrightReport({ reportPath: "report.json" });

    expect(segments).toHaveLength(1);
    expect(segments[0].label).toBe("Do something");
    expect(segments[0].startMs).toBe(500);
  });
});
