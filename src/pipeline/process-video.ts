import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "../config.js";
import type {
  AudioSegment,
  ProcessVideoOptions,
  ProcessVideoResult,
  Script,
  SegmentTiming,
} from "../types.js";
import { generateTtsSegments } from "./tts.js";
import { merge } from "./merge.js";

/**
 * Process an existing video with TTS narration, subtitles, and chapters.
 *
 * This is the "third track" — it bypasses the markdown parser and Playwright
 * recorder entirely, accepting a pre-recorded video + segment metadata and
 * feeding them directly into the narrate→merge pipeline.
 *
 * Segment timestamps are video-relative (0 = start of video).
 */
export async function processVideo(
  options: ProcessVideoOptions,
): Promise<ProcessVideoResult> {
  const startedAt = new Date();

  const { videoPath, segments, outputPath, title, description } = options;

  // Validate inputs
  if (!fs.existsSync(videoPath)) {
    return failResult(startedAt, `Video file not found: ${videoPath}`);
  }
  if (segments.length === 0) {
    return failResult(startedAt, "No segments provided");
  }

  const config = loadConfig({
    voiceId: options.voiceId,
    narration: options.narration,
    subtitles: options.subtitles,
  });

  try {
    // Step 1: Generate TTS audio (if narration enabled)
    let audioSegments: AudioSegment[] = [];
    if (config.narration) {
      const ttsInputs = segments
        .filter((s) => s.narrationText)
        .map((s) => ({ id: s.label, text: s.narrationText }));

      if (ttsInputs.length > 0) {
        console.log(`Generating audio for ${ttsInputs.length} segment(s)...`);
        audioSegments = await generateTtsSegments(ttsInputs, config, {
          noCache: options.noCache,
        });
      }
    }

    // Step 2: Build segment timings (video-relative, so recordingStartMs = 0)
    const segmentTimings: SegmentTiming[] = segments.map((s) => ({
      segmentId: s.label,
      startMs: s.startMs,
      endMs: s.endMs,
    }));

    // Step 3: Build synthetic Script for subtitles/chapters
    const scriptName = (title ?? path.basename(videoPath, path.extname(videoPath)))
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .toLowerCase();

    const script: Script = {
      meta: {
        name: scriptName,
        description: description ?? title ?? "",
        data_mode: "mock",
      },
      segments: segments.map((s) => ({
        id: s.label,
        heading: s.label,
        narration: s.narrationText,
        actions: [],
        isSetup: false,
      })),
      filePath: "",
    };

    // Step 4: Merge
    const parts = [
      "video",
      config.narration && audioSegments.length > 0 ? "audio" : null,
      config.subtitles ? "subtitles" : null,
    ].filter(Boolean).join(" + ");
    console.log(`Merging ${parts}...`);

    const mergeResult = await merge(
      videoPath,
      audioSegments,
      segmentTimings,
      0, // timestamps are already video-relative
      outputPath,
      config,
      script,
      { thumbnail: options.thumbnail },
    );

    console.log(`Output: ${mergeResult.outputPath}`);

    const totalAudioMs = audioSegments.reduce((sum, s) => sum + s.durationMs, 0);
    const completedAt = new Date();
    return {
      success: true,
      startedAt: startedAt.toISOString(),
      completedAt: completedAt.toISOString(),
      totalDurationMs: completedAt.getTime() - startedAt.getTime(),
      output: {
        videoPath: mergeResult.outputPath,
        videoDurationMs: mergeResult.durationMs,
        chaptersPath: outputPath.replace(/\.mp4$/i, ".chapters.txt"),
        thumbnailPath: mergeResult.thumbnailPath,
      },
      audio: audioSegments.length > 0
        ? { totalSegments: audioSegments.length, totalDurationMs: totalAudioMs }
        : undefined,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return failResult(startedAt, message);
  }
}

function failResult(startedAt: Date, error: string): ProcessVideoResult {
  const completedAt = new Date();
  return {
    success: false,
    startedAt: startedAt.toISOString(),
    completedAt: completedAt.toISOString(),
    totalDurationMs: completedAt.getTime() - startedAt.getTime(),
    error,
  };
}
