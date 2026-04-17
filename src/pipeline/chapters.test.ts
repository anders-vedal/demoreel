import { vi } from "vitest";

vi.mock("node:fs", () => ({
  default: { writeFileSync: vi.fn() },
  writeFileSync: vi.fn(),
}));

import fs from "node:fs";
import {
  youtubeTime,
  buildChapters,
  generateFfmetadata,
  generateYouTubeChapters,
} from "./chapters.js";
import type { Script, SegmentTiming } from "../types.js";

// ─── youtubeTime ──────────────────────────────────────────────────────────────

describe("youtubeTime", () => {
  it("formats 0ms as 0:00", () => {
    expect(youtubeTime(0)).toBe("0:00");
  });

  it("formats 90000ms (1.5 min) as 1:30", () => {
    expect(youtubeTime(90000)).toBe("1:30");
  });

  it("formats 3599000ms (59:59) without hour prefix", () => {
    expect(youtubeTime(3599000)).toBe("59:59");
  });

  it("formats 3600000ms (exactly 1 hour) with hour prefix", () => {
    expect(youtubeTime(3600000)).toBe("1:00:00");
  });

  it("formats 3661000ms as 1:01:01", () => {
    expect(youtubeTime(3661000)).toBe("1:01:01");
  });

  it("truncates sub-second values via Math.floor (500ms → 0:00)", () => {
    expect(youtubeTime(500)).toBe("0:00");
  });

  it("truncates 1999ms to 1 second (not 2)", () => {
    expect(youtubeTime(1999)).toBe("0:01");
  });

  it("formats 7261000ms (2h01m01s) with hour prefix", () => {
    expect(youtubeTime(7261000)).toBe("2:01:01");
  });

  it("pads minutes and seconds in hour format", () => {
    // 1 hour, 5 minutes, 3 seconds
    expect(youtubeTime(3903000)).toBe("1:05:03");
  });

  it("does not pad minutes in non-hour format", () => {
    // 5 minutes, 3 seconds → "5:03" not "05:03"
    expect(youtubeTime(303000)).toBe("5:03");
  });
});

// ─── buildChapters ────────────────────────────────────────────────────────────

describe("buildChapters", () => {
  function makeScript(
    segments: Array<{
      id: string;
      heading: string;
      isSetup?: boolean;
    }>,
  ): Script {
    return {
      meta: {
        name: "test",
        description: "Test script",
        data_mode: "mock",
      },
      segments: segments.map((s) => ({
        id: s.id,
        heading: s.heading,
        narration: "",
        actions: [],
        isSetup: s.isSetup ?? false,
      })),
      filePath: "test.demo.md",
    };
  }

  function makeTiming(
    segmentId: string,
    startMs: number,
    endMs: number,
  ): SegmentTiming {
    return { segmentId, startMs, endMs };
  }

  it("excludes setup segments", () => {
    const script = makeScript([
      { id: "setup-1", heading: "Login", isSetup: true },
      { id: "content-1", heading: "Dashboard" },
    ]);
    const timings = [
      makeTiming("setup-1", 0, 3000),
      makeTiming("content-1", 5000, 10000),
    ];

    const chapters = buildChapters(script, timings, 0);

    expect(chapters.length).toBe(1);
    expect(chapters[0].title).toBe("Dashboard");
  });

  it("applies recordingStartMs offset to both start and end", () => {
    const script = makeScript([
      { id: "s1", heading: "First" },
      { id: "s2", heading: "Second" },
    ]);
    const timings = [
      makeTiming("s1", 10000, 18000),
      makeTiming("s2", 20000, 30000),
    ];

    const chapters = buildChapters(script, timings, 5000);

    expect(chapters[0]).toEqual({
      title: "First",
      startMs: 5000,
      endMs: 13000,
    });
    expect(chapters[1]).toEqual({
      title: "Second",
      startMs: 15000,
      endMs: 25000,
    });
  });

  it("skips segments with missing timing entries", () => {
    const script = makeScript([
      { id: "s1", heading: "Has Timing" },
      { id: "s2", heading: "No Timing" },
      { id: "s3", heading: "Also Has Timing" },
    ]);
    // Only s1 and s3 have timings
    const timings = [
      makeTiming("s1", 0, 5000),
      makeTiming("s3", 10000, 15000),
    ];

    const chapters = buildChapters(script, timings, 0);

    expect(chapters.length).toBe(2);
    expect(chapters[0].title).toBe("Has Timing");
    expect(chapters[1].title).toBe("Also Has Timing");
  });

  it("produces multiple chapters in segment order", () => {
    const script = makeScript([
      { id: "a", heading: "Alpha" },
      { id: "b", heading: "Bravo" },
      { id: "c", heading: "Charlie" },
    ]);
    const timings = [
      makeTiming("a", 0, 5000),
      makeTiming("b", 5000, 10000),
      makeTiming("c", 10000, 15000),
    ];

    const chapters = buildChapters(script, timings, 0);

    expect(chapters.map((c) => c.title)).toEqual([
      "Alpha",
      "Bravo",
      "Charlie",
    ]);
  });

  it("returns empty array when all segments are setup", () => {
    const script = makeScript([
      { id: "s1", heading: "Setup Only", isSetup: true },
    ]);
    const timings = [makeTiming("s1", 0, 5000)];

    const chapters = buildChapters(script, timings, 0);

    expect(chapters).toEqual([]);
  });
});

// ─── generateFfmetadata ──────────────────────────────────────────────────────

describe("generateFfmetadata", () => {
  const mockWriteFileSync = fs.writeFileSync as ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockWriteFileSync.mockClear();
  });

  it("output starts with ;FFMETADATA1", () => {
    generateFfmetadata([], "/out/meta.txt");

    const written = mockWriteFileSync.mock.calls[0][1] as string;
    expect(written).toMatch(/^;FFMETADATA1/);
  });

  it("writes each chapter with [CHAPTER], TIMEBASE, START, END, title", () => {
    const chapters = [
      { title: "Intro", startMs: 0, endMs: 5000 },
      { title: "Demo", startMs: 5000, endMs: 12000 },
    ];

    generateFfmetadata(chapters, "/out/meta.txt");

    const written = mockWriteFileSync.mock.calls[0][1] as string;
    const lines = written.split("\n");

    // First chapter block
    expect(lines).toContain("[CHAPTER]");
    expect(lines).toContain("TIMEBASE=1/1000");
    expect(lines).toContain("START=0");
    expect(lines).toContain("END=5000");
    expect(lines).toContain("title=Intro");

    // Second chapter block
    expect(lines).toContain("START=5000");
    expect(lines).toContain("END=12000");
    expect(lines).toContain("title=Demo");
  });

  it("rounds fractional START and END values via Math.round", () => {
    const chapters = [
      { title: "Fractional", startMs: 1234.6, endMs: 5678.4 },
    ];

    generateFfmetadata(chapters, "/out/meta.txt");

    const written = mockWriteFileSync.mock.calls[0][1] as string;
    expect(written).toContain("START=1235");
    expect(written).toContain("END=5678");
  });

  it("produces just the header for empty chapters array", () => {
    generateFfmetadata([], "/out/meta.txt");

    const written = mockWriteFileSync.mock.calls[0][1] as string;
    // Should have the header and empty line, but no [CHAPTER] blocks
    expect(written).toBe(";FFMETADATA1\n");
    expect(written).not.toContain("[CHAPTER]");
  });

  it("returns the output path", () => {
    const result = generateFfmetadata([], "/out/meta.txt");
    expect(result).toBe("/out/meta.txt");
  });

  it("writes to the correct path with utf-8 encoding", () => {
    generateFfmetadata([], "/my/path/chapters.txt");
    expect(mockWriteFileSync).toHaveBeenCalledWith(
      "/my/path/chapters.txt",
      expect.any(String),
      "utf-8",
    );
  });
});

// ─── generateYouTubeChapters ──────────────────────────────────────────────────

describe("generateYouTubeChapters", () => {
  const mockWriteFileSync = fs.writeFileSync as ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockWriteFileSync.mockClear();
  });

  it("starts with the description text", () => {
    generateYouTubeChapters([], "My awesome demo video", "/out/yt.txt");

    const written = mockWriteFileSync.mock.calls[0][1] as string;
    expect(written.startsWith("My awesome demo video")).toBe(true);
  });

  it("includes Chapters: header line", () => {
    generateYouTubeChapters([], "Description", "/out/yt.txt");

    const written = mockWriteFileSync.mock.calls[0][1] as string;
    expect(written).toContain("Chapters:");
  });

  it("formats each chapter as youtubeTime + title", () => {
    const chapters = [
      { title: "Introduction", startMs: 0, endMs: 5000 },
      { title: "Dashboard Tour", startMs: 90000, endMs: 180000 },
    ];

    generateYouTubeChapters(chapters, "Demo", "/out/yt.txt");

    const written = mockWriteFileSync.mock.calls[0][1] as string;
    expect(written).toContain("0:00 Introduction");
    expect(written).toContain("1:30 Dashboard Tour");
  });

  it("uses hour format when chapter starts at >= 1 hour", () => {
    const chapters = [
      { title: "Late Chapter", startMs: 3661000, endMs: 4000000 },
    ];

    generateYouTubeChapters(chapters, "Long video", "/out/yt.txt");

    const written = mockWriteFileSync.mock.calls[0][1] as string;
    expect(written).toContain("1:01:01 Late Chapter");
  });

  it("ends with a trailing newline", () => {
    generateYouTubeChapters([], "Desc", "/out/yt.txt");

    const written = mockWriteFileSync.mock.calls[0][1] as string;
    expect(written.endsWith("\n")).toBe(true);
  });

  it("returns the output path", () => {
    const result = generateYouTubeChapters([], "Desc", "/out/yt.txt");
    expect(result).toBe("/out/yt.txt");
  });

  it("preserves description-to-chapters structure", () => {
    const chapters = [
      { title: "Step One", startMs: 0, endMs: 30000 },
      { title: "Step Two", startMs: 30000, endMs: 60000 },
    ];

    generateYouTubeChapters(chapters, "A great demo", "/out/yt.txt");

    const written = mockWriteFileSync.mock.calls[0][1] as string;
    const lines = written.split("\n");

    // Line 0: description
    expect(lines[0]).toBe("A great demo");
    // Line 1: blank
    expect(lines[1]).toBe("");
    // Line 2: "Chapters:"
    expect(lines[2]).toBe("Chapters:");
    // Line 3+: chapter entries
    expect(lines[3]).toBe("0:00 Step One");
    expect(lines[4]).toBe("0:30 Step Two");
  });
});
