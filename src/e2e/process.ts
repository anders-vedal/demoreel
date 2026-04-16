import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "../config.js";
import { merge } from "../pipeline/merge.js";
import { generateTtsSegments } from "../pipeline/tts.js";
import type { AudioSegment, Script, SegmentTiming } from "../types.js";
import type { MarkersFile, TestRecording } from "./markers.js";
import { parseAllNarrations, type ParsedNarration, type NarrationSection } from "./parse-narration.js";

export interface ProcessOptions {
  /** Path to narrations directory. Default: narrations/ */
  narrationsDir?: string;
  /** Path to .markers.json. Default: <narrationsDir>/.markers.json */
  markersPath?: string;
  /** Output directory. Default: demos/output/ */
  outputDir?: string;
  /** Force regenerate TTS audio */
  noCache?: boolean;
  /** Process only recordings for this spec */
  spec?: string;
}

export interface ProcessedRecording {
  testTitle: string;
  specFile: string;
  inputVideoPath: string;
  outputVideoPath: string;
}

export interface ProcessResult {
  processed: ProcessedRecording[];
  skipped: string[];
  errors: Array<{ testTitle: string; error: string }>;
}

/**
 * Find the narration section matching a test title.
 * Searches all parsed narrations, matching ## heading to test title.
 */
function findNarration(
  narrations: ParsedNarration[],
  testTitle: string,
  specFile?: string,
): { narration: ParsedNarration; section: NarrationSection } | null {
  // Try matching by spec file first
  if (specFile) {
    const bySpec = narrations.find((n) => n.specFile === specFile);
    if (bySpec) {
      const section = bySpec.sections.find((s) => s.label === testTitle);
      if (section) return { narration: bySpec, section };
    }
  }

  // Fall back to scanning all narrations
  for (const narration of narrations) {
    const section = narration.sections.find((s) => s.label === testTitle);
    if (section) return { narration, section };
  }

  return null;
}

/**
 * Build a lightweight Script adapter for merge()/subtitles.ts/chapters.ts.
 */
function buildScript(
  testTitle: string,
  description: string,
  section: NarrationSection,
): Script {
  const name = testTitle.replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase();
  return {
    meta: {
      name,
      description: description || testTitle,
      data_mode: "mock",
    },
    segments: [{
      id: section.label,
      heading: section.label,
      narration: section.narrationText,
      actions: [],
      isSetup: false,
    }],
    filePath: "",
  };
}

/**
 * Build a Script with multiple segments for a multi-marker recording.
 */
function buildMultiSegmentScript(
  testTitle: string,
  description: string,
  markers: Array<{ label: string; narrationText: string }>,
): Script {
  const name = testTitle.replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase();
  return {
    meta: {
      name,
      description: description || testTitle,
      data_mode: "mock",
    },
    segments: markers.map((m) => ({
      id: m.label,
      heading: m.label,
      narration: m.narrationText,
      actions: [],
      isSetup: false,
    })),
    filePath: "",
  };
}

/**
 * Post-process E2E test recordings into production-quality videos.
 *
 * Reads .markers.json (from flushMarkers()), matches markers to narration files,
 * generates TTS audio via ElevenLabs, then merges video + audio + subtitles + chapters
 * using the same ffmpeg pipeline as the demo script track.
 */
export async function processRecordings(options?: ProcessOptions): Promise<ProcessResult> {
  const narrationsDir = options?.narrationsDir ?? path.join(process.cwd(), "narrations");
  const markersPath = options?.markersPath ?? path.join(narrationsDir, ".markers.json");

  if (!fs.existsSync(markersPath)) {
    throw new Error(
      `No markers file found at ${markersPath}\n` +
      "Run your Playwright tests with DEMO_RECORD=1 and call flushMarkers() in teardown.",
    );
  }

  const markersFile: MarkersFile = JSON.parse(fs.readFileSync(markersPath, "utf-8"));
  const narrations = parseAllNarrations(narrationsDir);
  const config = loadConfig();
  const outputDir = options?.outputDir ?? config.paths.output;

  fs.mkdirSync(outputDir, { recursive: true });

  const result: ProcessResult = { processed: [], skipped: [], errors: [] };

  let recordings = markersFile.recordings;

  // Filter by spec if requested
  if (options?.spec) {
    recordings = recordings.filter((r) =>
      r.specFile.includes(options.spec!) ||
      r.testTitle.toLowerCase().includes(options.spec!.toLowerCase()),
    );
  }

  for (const recording of recordings) {
    // Skip recordings without a video path
    if (!recording.videoPath) {
      result.skipped.push(`${recording.testTitle} — no video path`);
      continue;
    }

    // Verify the video file exists
    if (!fs.existsSync(recording.videoPath)) {
      result.skipped.push(`${recording.testTitle} — video file not found: ${recording.videoPath}`);
      continue;
    }

    // Skip recordings with no markers
    if (recording.markers.length === 0) {
      result.skipped.push(`${recording.testTitle} — no pace markers`);
      continue;
    }

    try {
      await processOneRecording(recording, narrations, config, outputDir, options?.noCache, result);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      result.errors.push({ testTitle: recording.testTitle, error: message });
    }
  }

  return result;
}

async function processOneRecording(
  recording: TestRecording,
  narrations: ParsedNarration[],
  config: ReturnType<typeof loadConfig>,
  outputDir: string,
  noCache: boolean | undefined,
  result: ProcessResult,
): Promise<void> {
  const { testTitle, specFile, videoStartMs, markers } = recording;

  // Match markers to narration sections and collect TTS inputs
  const matchedMarkers: Array<{
    label: string;
    narrationText: string;
    timestampMs: number;
    durationMs: number;
  }> = [];

  for (const marker of markers) {
    const match = findNarration(narrations, marker.label, specFile);
    if (match) {
      matchedMarkers.push({
        label: marker.label,
        narrationText: match.section.narrationText,
        timestampMs: marker.timestampMs,
        durationMs: marker.durationMs,
      });
    }
  }

  if (matchedMarkers.length === 0) {
    result.skipped.push(`${testTitle} — no matching narrations found`);
    return;
  }

  // Generate TTS audio
  console.log(`\nProcessing: ${testTitle}`);
  const ttsInputs = matchedMarkers.map((m) => ({ id: m.label, text: m.narrationText }));

  let audioSegments: AudioSegment[] = [];
  if (config.narration) {
    audioSegments = await generateTtsSegments(ttsInputs, config, { noCache });
  }

  // Build segment timings from markers
  const segmentTimings: SegmentTiming[] = matchedMarkers.map((m) => ({
    segmentId: m.label,
    startMs: m.timestampMs,
    endMs: m.timestampMs + m.durationMs,
  }));

  // Build Script adapter for merge/subtitles/chapters
  const description = narrations.find((n) => n.specFile === specFile)?.description ?? "";
  const script = matchedMarkers.length === 1
    ? buildScript(testTitle, description, {
        label: matchedMarkers[0].label,
        narrationText: matchedMarkers[0].narrationText,
      })
    : buildMultiSegmentScript(testTitle, description, matchedMarkers);

  // Output path
  const safeName = testTitle.replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase();
  const outputPath = path.join(outputDir, `${safeName}.mp4`);

  // Run merge (videoPath is guaranteed non-null by caller's guard)
  const videoPath = recording.videoPath!;
  const mergeResult = await merge(
    videoPath,
    audioSegments,
    segmentTimings,
    videoStartMs,
    outputPath,
    config,
    script,
  );

  console.log(`  Output: ${mergeResult.outputPath}`);

  result.processed.push({
    testTitle,
    specFile,
    inputVideoPath: videoPath,
    outputVideoPath: mergeResult.outputPath,
  });
}
