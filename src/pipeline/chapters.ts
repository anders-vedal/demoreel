import fs from "node:fs";
import type { Script, SegmentTiming } from "../types.js";

/**
 * Format milliseconds as YouTube chapter timestamp: M:SS or H:MM:SS
 */
export function youtubeTime(ms: number): string {
  const totalSecs = Math.floor(ms / 1000);
  const s = totalSecs % 60;
  const totalMins = Math.floor(totalSecs / 60);
  const m = totalMins % 60;
  const h = Math.floor(totalMins / 60);
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

export interface ChapterEntry {
  title: string;
  startMs: number;
  endMs: number;
}

/**
 * Build chapter entries from script segments + recording timings.
 */
export function buildChapters(
  script: Script,
  segmentTimings: SegmentTiming[],
  recordingStartMs: number,
): ChapterEntry[] {
  const timingMap = new Map(
    segmentTimings.map((t) => [t.segmentId, { start: t.startMs - recordingStartMs, end: t.endMs - recordingStartMs }]),
  );

  const contentSegments = script.segments.filter((s) => !s.isSetup);
  const chapters: ChapterEntry[] = [];

  for (const segment of contentSegments) {
    const timing = timingMap.get(segment.id);
    if (!timing) continue;
    chapters.push({
      title: segment.heading,
      startMs: timing.start,
      endMs: timing.end,
    });
  }

  return chapters;
}

/**
 * Generate FFMETADATA1 chapter file for embedding in MP4.
 */
export function generateFfmetadata(chapters: ChapterEntry[], outputPath: string): string {
  const lines = [";FFMETADATA1", ""];

  for (const ch of chapters) {
    lines.push("[CHAPTER]");
    lines.push("TIMEBASE=1/1000");
    lines.push(`START=${Math.round(ch.startMs)}`);
    lines.push(`END=${Math.round(ch.endMs)}`);
    lines.push(`title=${ch.title}`);
    lines.push("");
  }

  const content = lines.join("\n");
  fs.writeFileSync(outputPath, content, "utf-8");
  return outputPath;
}

/**
 * Generate YouTube-compatible chapter description.
 *
 * Paste into the YouTube video description to get automatic
 * chapter markers in the progress bar.
 */
export function generateYouTubeChapters(
  chapters: ChapterEntry[],
  scriptDescription: string,
  outputPath: string,
): string {
  const lines: string[] = [];

  lines.push(scriptDescription);
  lines.push("");
  lines.push("Chapters:");

  for (const ch of chapters) {
    lines.push(`${youtubeTime(ch.startMs)} ${ch.title}`);
  }

  const content = lines.join("\n") + "\n";
  fs.writeFileSync(outputPath, content, "utf-8");
  return outputPath;
}
