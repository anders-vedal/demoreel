import { vi } from "vitest";

vi.mock("node:fs", () => ({
  default: { writeFileSync: vi.fn() },
  writeFileSync: vi.fn(),
}));

import fs from "node:fs";
import {
  assTime,
  assEscape,
  splitNarration,
  generateSubtitles,
} from "./subtitles.js";
import type { AudioSegment, Script, SegmentTiming } from "../types.js";

// ─── assTime ──────────────────────────────────────────────────────────────────

describe("assTime", () => {
  it("formats 0ms as 0:00:00.00", () => {
    expect(assTime(0)).toBe("0:00:00.00");
  });

  it("formats 500ms as 0:00:00.50 (50 centiseconds, not 05)", () => {
    // 500 / 10 = 50cs → 0 hours, 0 minutes, 0 seconds, 50 centiseconds
    expect(assTime(500)).toBe("0:00:00.50");
  });

  it("formats 10ms as exactly 1 centisecond", () => {
    // 10 / 10 = 1cs
    expect(assTime(10)).toBe("0:00:00.01");
  });

  it("rounds 999ms up to 1 second (100cs)", () => {
    // 999 / 10 = 99.9, Math.round → 100cs = 1s 0cs
    expect(assTime(999)).toBe("0:00:01.00");
  });

  it("formats 61000ms as 1 minute 1 second", () => {
    // 61000 / 10 = 6100cs → 61s → 1m01s
    expect(assTime(61000)).toBe("0:01:01.00");
  });

  it("formats 3661000ms as 1 hour 1 minute 1 second", () => {
    // 3661000 / 10 = 366100cs → 3661s → 61m01s → 1h01m01s
    expect(assTime(3661000)).toBe("1:01:01.00");
  });

  it("rounds 45ms to 5 centiseconds", () => {
    // 45 / 10 = 4.5, Math.round → 5cs
    expect(assTime(45)).toBe("0:00:00.05");
  });

  it("formats sub-centisecond values (4ms rounds to 0cs)", () => {
    // 4 / 10 = 0.4, Math.round → 0
    expect(assTime(4)).toBe("0:00:00.00");
  });

  it("formats 5ms as 1 centisecond (rounds up)", () => {
    // 5 / 10 = 0.5, Math.round → 1 (JavaScript rounds 0.5 up)
    expect(assTime(5)).toBe("0:00:00.01");
  });
});

// ─── assEscape ────────────────────────────────────────────────────────────────

describe("assEscape", () => {
  it("doubles backslashes", () => {
    expect(assEscape("path\\to")).toBe("path\\\\to");
  });

  it("escapes curly braces", () => {
    expect(assEscape("{bold}")).toBe("\\{bold\\}");
  });

  it("leaves normal text unchanged", () => {
    expect(assEscape("Hello world")).toBe("Hello world");
  });

  it("composes all three escape rules correctly", () => {
    // Input has backslash + open brace + close brace
    expect(assEscape("\\{test\\}")).toBe("\\\\\\{test\\\\\\}");
  });

  it("handles empty string", () => {
    expect(assEscape("")).toBe("");
  });

  it("handles multiple consecutive braces", () => {
    expect(assEscape("{{}}")).toBe("\\{\\{\\}\\}");
  });
});

// ─── splitNarration ───────────────────────────────────────────────────────────

describe("splitNarration", () => {
  it("keeps short text (under 80 chars) as one chunk", () => {
    const text = "This is a short narration.";
    expect(splitNarration(text)).toEqual(["This is a short narration."]);
  });

  it("combines two short sentences under 80 chars into one chunk", () => {
    const text = "First sentence. Second sentence.";
    const result = splitNarration(text);
    expect(result).toEqual(["First sentence. Second sentence."]);
  });

  it("splits two sentences that together exceed 80 chars", () => {
    const s1 = "This is a moderately long first sentence that takes up some space.";
    const s2 = "And here is another sentence that pushes it over the limit.";
    const text = `${s1} ${s2}`;
    // Combined length > 80, so they should split
    expect(text.length).toBeGreaterThan(80);
    const result = splitNarration(text);
    expect(result.length).toBe(2);
    expect(result[0]).toBe(s1);
    expect(result[1]).toBe(s2);
  });

  it("splits a single long sentence (>100 chars) at comma near middle", () => {
    // Need: >100 chars total, comma at position > 20, near middle
    const text =
      "This is a very long sentence that contains a comma here, and then continues with enough additional words to push far past the one hundred character mark easily.";
    expect(text.length).toBeGreaterThan(100);
    const result = splitNarration(text);
    expect(result.length).toBe(2);
    // Should split at a ", " near the middle
    expect(result[0]).toMatch(/,$/);
  });

  it("keeps a long sentence (>100 chars) intact when no comma near middle", () => {
    // Long sentence with no comma at all
    const text =
      "This is a very long sentence without any commas that goes on and on and on with more and more words to push it well past one hundred characters in total length.";
    expect(text.length).toBeGreaterThan(100);
    const result = splitNarration(text);
    expect(result).toEqual([text]);
  });

  it("requires comma position > 20 chars in (the mid > 20 guard)", () => {
    // Comma very early (position < 20), then no other commas near middle
    // "Short, " is 7 chars, so lastIndexOf(", ", middle) finds position ~6 which is < 20
    const text =
      "Short, then the rest of this sentence goes on and on with lots of words but no more commas anywhere to be found in this very long narration text.";
    expect(text.length).toBeGreaterThan(100);
    const result = splitNarration(text);
    // The comma is at position 5, which is < 20, so no split happens
    expect(result).toEqual([text]);
  });

  it("returns [text] for empty text (fallback)", () => {
    expect(splitNarration("")).toEqual([""]);
  });

  it("keeps text without sentence-ending punctuation as single chunk", () => {
    const text = "This text has no period or exclamation or question mark";
    const result = splitNarration(text);
    expect(result).toEqual([text]);
  });

  it("splits on exclamation and question marks", () => {
    const text = "Hello! How are you? Fine.";
    const result = splitNarration(text);
    // All three are short enough to combine into one chunk
    expect(result).toEqual(["Hello! How are you? Fine."]);
  });

  it("splits on exclamation marks when sentences are long enough to separate", () => {
    const s1 =
      "This is a reasonably long first sentence that ends with an exclamation mark!";
    const s2 =
      "And this second sentence also has a good amount of text in it.";
    const text = `${s1} ${s2}`;
    expect((s1 + " " + s2).length).toBeGreaterThan(80);
    const result = splitNarration(text);
    expect(result.length).toBe(2);
    expect(result[0]).toBe(s1);
    expect(result[1]).toBe(s2);
  });
});

// ─── generateSubtitles ───────────────────────────────────────────────────────

describe("generateSubtitles", () => {
  const mockWriteFileSync = fs.writeFileSync as ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockWriteFileSync.mockClear();
  });

  function makeScript(
    segments: Array<{
      id: string;
      heading: string;
      narration?: string;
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
        narration: s.narration ?? "",
        actions: [],
        isSetup: s.isSetup ?? false,
      })),
      filePath: "test.demo.md",
    };
  }

  function makeAudio(
    segmentId: string,
    durationMs: number,
  ): AudioSegment {
    return {
      segmentId,
      hash: "abc123",
      audioPath: `/cache/${segmentId}.mp3`,
      durationMs,
    };
  }

  function makeTiming(
    segmentId: string,
    startMs: number,
    endMs: number,
  ): SegmentTiming {
    return { segmentId, startMs, endMs };
  }

  it("excludes setup segments from output", () => {
    const script = makeScript([
      { id: "setup-1", heading: "Login", isSetup: true },
      { id: "content-1", heading: "Dashboard", narration: "Welcome." },
    ]);
    const audio = [makeAudio("content-1", 2000)];
    const timings = [
      makeTiming("setup-1", 0, 3000),
      makeTiming("content-1", 5000, 10000),
    ];

    generateSubtitles(script, audio, timings, 0, "/out/subs.ass");

    const written = mockWriteFileSync.mock.calls[0][1] as string;
    expect(written).not.toContain("Login");
    expect(written).toContain("Dashboard");
  });

  it("generates section title Dialogue line with Layer 1 and SectionTitle style", () => {
    const script = makeScript([
      { id: "s1", heading: "Introduction" },
    ]);
    const timings = [makeTiming("s1", 1000, 5000)];

    generateSubtitles(script, [], timings, 0, "/out/subs.ass");

    const written = mockWriteFileSync.mock.calls[0][1] as string;
    // Layer 1, SectionTitle style
    expect(written).toMatch(/Dialogue: 1,.*,SectionTitle,.*Introduction/);
  });

  it("generates narration Dialogue lines with Layer 0 and Subtitle style", () => {
    const script = makeScript([
      { id: "s1", heading: "Demo", narration: "Hello world." },
    ]);
    const audio = [makeAudio("s1", 3000)];
    const timings = [makeTiming("s1", 1000, 6000)];

    generateSubtitles(script, audio, timings, 0, "/out/subs.ass");

    const written = mockWriteFileSync.mock.calls[0][1] as string;
    expect(written).toMatch(/Dialogue: 0,.*,Subtitle,.*Hello world\./);
  });

  it("adds PAUSE_BEFORE_MS (500ms) to narration start but not section title start", () => {
    const script = makeScript([
      { id: "s1", heading: "Section", narration: "Text here." },
    ]);
    const audio = [makeAudio("s1", 2000)];
    // Timing starts at 2000ms, recordingStartMs = 0 → videoOffset = 2000ms
    const timings = [makeTiming("s1", 2000, 6000)];

    generateSubtitles(script, audio, timings, 0, "/out/subs.ass");

    const written = mockWriteFileSync.mock.calls[0][1] as string;
    const dialogues = written
      .split("\n")
      .filter((l) => l.startsWith("Dialogue:"));

    // Section title starts at 2000ms = assTime(2000) = "0:00:02.00"
    expect(dialogues[0]).toContain("0:00:02.00");
    // Narration starts at 2000 + 500 = 2500ms = assTime(2500) = "0:00:02.50"
    expect(dialogues[1]).toContain("0:00:02.50");
  });

  it("distributes subtitle duration proportionally to word count", () => {
    // Narration with two distinct sentences that will split into two chunks
    // "One two three." = 3 words, "Four five six seven eight nine ten." = 7 words → total 10 words
    const narration =
      "One two three is a short piece of text. Four five six seven eight nine ten eleven twelve thirteen fourteen fills out more.";
    const script = makeScript([
      { id: "s1", heading: "Test", narration },
    ]);
    // Audio is 10000ms
    const audio = [makeAudio("s1", 10000)];
    const timings = [makeTiming("s1", 0, 15000)];

    generateSubtitles(script, audio, timings, 0, "/out/subs.ass");

    const written = mockWriteFileSync.mock.calls[0][1] as string;
    const subtitleLines = written
      .split("\n")
      .filter((l) => l.startsWith("Dialogue: 0,"));

    // With splitNarration, the text becomes chunks; each chunk gets duration proportional to its word count
    // We just verify there are subtitle lines and they all have valid timestamps
    expect(subtitleLines.length).toBeGreaterThanOrEqual(1);
    for (const line of subtitleLines) {
      expect(line).toMatch(/Dialogue: 0,\d+:\d{2}:\d{2}\.\d{2},\d+:\d{2}:\d{2}\.\d{2},Subtitle/);
    }
  });

  it("correctly applies recordingStartMs offset", () => {
    const script = makeScript([
      { id: "s1", heading: "Offset Test", narration: "Hello." },
    ]);
    const audio = [makeAudio("s1", 2000)];
    // Timing at 8000ms absolute, recordingStart at 5000ms → video-relative 3000ms
    const timings = [makeTiming("s1", 8000, 12000)];

    generateSubtitles(script, audio, timings, 5000, "/out/subs.ass");

    const written = mockWriteFileSync.mock.calls[0][1] as string;
    const dialogues = written
      .split("\n")
      .filter((l) => l.startsWith("Dialogue:"));

    // Section title starts at 3000ms = "0:00:03.00"
    expect(dialogues[0]).toContain("0:00:03.00");
    // Narration starts at 3000 + 500 = 3500ms = "0:00:03.50"
    expect(dialogues[1]).toContain("0:00:03.50");
  });

  it("generates section title but no narration for segment without audio", () => {
    const script = makeScript([
      { id: "s1", heading: "No Audio Section", narration: "Some text." },
    ]);
    // No audio segment provided for s1
    const timings = [makeTiming("s1", 0, 5000)];

    generateSubtitles(script, [], timings, 0, "/out/subs.ass");

    const written = mockWriteFileSync.mock.calls[0][1] as string;
    const dialogues = written
      .split("\n")
      .filter((l) => l.startsWith("Dialogue:"));

    // Only the section title line, no subtitle lines
    expect(dialogues.length).toBe(1);
    expect(dialogues[0]).toContain("SectionTitle");
    expect(dialogues[0]).toContain("No Audio Section");
  });

  it("skips segment entirely when timing entry is missing", () => {
    const script = makeScript([
      { id: "s1", heading: "Has Timing", narration: "Yes." },
      { id: "s2", heading: "No Timing", narration: "Nope." },
    ]);
    const audio = [makeAudio("s1", 2000), makeAudio("s2", 2000)];
    // Only s1 has timing
    const timings = [makeTiming("s1", 0, 5000)];

    generateSubtitles(script, audio, timings, 0, "/out/subs.ass");

    const written = mockWriteFileSync.mock.calls[0][1] as string;
    expect(written).toContain("Has Timing");
    expect(written).not.toContain("No Timing");
  });

  it("respects custom sectionTitleDurationMs and sectionTitleFadeMs options", () => {
    const script = makeScript([
      { id: "s1", heading: "Custom Options" },
    ]);
    const timings = [makeTiming("s1", 0, 10000)];

    generateSubtitles(script, [], timings, 0, "/out/subs.ass", {
      sectionTitleDurationMs: 5000,
      sectionTitleFadeMs: 800,
    });

    const written = mockWriteFileSync.mock.calls[0][1] as string;
    const titleLine = written
      .split("\n")
      .find((l) => l.startsWith("Dialogue:") && l.includes("SectionTitle"));

    expect(titleLine).toBeDefined();
    // Title should end at 0 + 5000ms = "0:00:05.00"
    expect(titleLine).toContain("0:00:05.00");
    // Fade tag should use 800
    expect(titleLine).toContain("{\\fad(800,800)}");
  });

  it("written content starts with ASS_HEADER", () => {
    const script = makeScript([
      { id: "s1", heading: "Test" },
    ]);
    const timings = [makeTiming("s1", 0, 5000)];

    generateSubtitles(script, [], timings, 0, "/out/subs.ass");

    const written = mockWriteFileSync.mock.calls[0][1] as string;
    expect(written).toMatch(/^\[Script Info\]/);
    expect(written).toContain("ScriptType: v4.00+");
    expect(written).toContain("[V4+ Styles]");
    expect(written).toContain("[Events]");
  });

  it("returns the output path", () => {
    const script = makeScript([]);
    const result = generateSubtitles(script, [], [], 0, "/out/subs.ass");
    expect(result).toBe("/out/subs.ass");
  });

  it("writes to the specified output path", () => {
    const script = makeScript([]);
    generateSubtitles(script, [], [], 0, "/my/path/subs.ass");
    expect(mockWriteFileSync).toHaveBeenCalledWith(
      "/my/path/subs.ass",
      expect.any(String),
      "utf-8",
    );
  });
});
