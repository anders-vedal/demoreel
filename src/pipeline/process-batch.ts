import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "../config.js";
import type {
  AudioSegment,
  BatchManifest,
  BatchVideoResult,
  ProcessBatchResult,
  ProcessVideoResult,
  Script,
  SegmentTiming,
  VideoSegmentInput,
} from "../types.js";
import type { TtsInput } from "./tts.js";
import { generateTtsSegments } from "./tts.js";
import { merge } from "./merge.js";

interface ParsedVideo {
  index: number;
  videoPath: string;
  outputPath: string;
  title?: string;
  description?: string;
  segments: VideoSegmentInput[];
}

/**
 * Process multiple videos in a single invocation with shared config and warm TTS cache.
 *
 * All TTS inputs are collected across all videos and generated in a single pass,
 * so identical narration text across videos results in one API call (content-addressed
 * cache deduplication). Each video is then merged sequentially.
 */
export async function processBatch(
  manifest: BatchManifest,
  options?: { noCache?: boolean },
): Promise<ProcessBatchResult> {
  const batchStart = new Date();

  if (!manifest.videos || manifest.videos.length === 0) {
    return failBatchResult(batchStart, "No videos in manifest");
  }

  // Load config once for the entire batch
  const config = loadConfig({
    voiceId: manifest.voice,
    narration: manifest.narration,
    subtitles: manifest.subtitles,
  });

  // Phase 1: Parse all segment files and validate all video paths upfront
  const parsed: ParsedVideo[] = [];
  const parseErrors: BatchVideoResult[] = [];

  for (let i = 0; i < manifest.videos.length; i++) {
    const entry = manifest.videos[i];
    const videoPath = path.resolve(process.cwd(), entry.video);

    if (!fs.existsSync(videoPath)) {
      parseErrors.push({
        video: entry.video,
        result: makeFailResult(batchStart, `Video file not found: ${videoPath}`),
      });
      continue;
    }

    const segmentsPath = path.resolve(process.cwd(), entry.segments);
    if (!fs.existsSync(segmentsPath)) {
      parseErrors.push({
        video: entry.video,
        result: makeFailResult(batchStart, `Segments file not found: ${segmentsPath}`),
      });
      continue;
    }

    let segments: VideoSegmentInput[];
    let fileTitle: string | undefined;
    let fileDescription: string | undefined;

    try {
      const raw = JSON.parse(fs.readFileSync(segmentsPath, "utf-8"));
      if (Array.isArray(raw)) {
        segments = raw;
      } else if (raw.segments && Array.isArray(raw.segments)) {
        segments = raw.segments;
        fileTitle = raw.title;
        fileDescription = raw.description;
      } else {
        parseErrors.push({
          video: entry.video,
          result: makeFailResult(batchStart, "Segments file must be a JSON array or object with 'segments' array"),
        });
        continue;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      parseErrors.push({
        video: entry.video,
        result: makeFailResult(batchStart, `Failed to parse segments file: ${message}`),
      });
      continue;
    }

    if (segments.length === 0) {
      parseErrors.push({
        video: entry.video,
        result: makeFailResult(batchStart, "No segments provided"),
      });
      continue;
    }

    const title = entry.title ?? fileTitle;
    const description = entry.description ?? fileDescription;
    const outputPath = entry.output
      ? path.resolve(process.cwd(), entry.output)
      : path.join(
          config.paths.output,
          `${(title ?? path.basename(videoPath, path.extname(videoPath))).replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase()}.mp4`,
        );

    parsed.push({ index: i, videoPath, outputPath, title, description, segments });
  }

  // If nothing parsed successfully, return early with all errors
  if (parsed.length === 0) {
    return buildBatchResult(batchStart, parseErrors);
  }

  // Phase 2: Single TTS pass across all videos
  let allAudio: AudioSegment[] = [];

  if (config.narration) {
    const allTtsInputs: TtsInput[] = [];
    for (const v of parsed) {
      for (const seg of v.segments) {
        if (seg.narrationText) {
          allTtsInputs.push({ id: `${v.index}:${seg.label}`, text: seg.narrationText });
        }
      }
    }

    if (allTtsInputs.length > 0) {
      console.log(`\nGenerating audio for ${allTtsInputs.length} segment(s) across ${parsed.length} video(s)...`);
      try {
        allAudio = await generateTtsSegments(allTtsInputs, config, {
          noCache: options?.noCache,
        });
      } catch (err) {
        // TTS failure is fatal for the whole batch when narration is enabled
        const message = err instanceof Error ? err.message : String(err);
        const allResults = [
          ...parseErrors,
          ...parsed.map((v) => ({
            video: manifest.videos[v.index].video,
            result: makeFailResult(batchStart, `TTS generation failed: ${message}`),
          })),
        ];
        return buildBatchResult(batchStart, allResults);
      }
    }
  }

  // Build audio lookup: videoIndex → AudioSegment[]
  const audioByVideo = new Map<number, AudioSegment[]>();
  for (const seg of allAudio) {
    const colonIdx = seg.segmentId.indexOf(":");
    const videoIdx = Number(seg.segmentId.substring(0, colonIdx));
    const originalId = seg.segmentId.substring(colonIdx + 1);

    if (!audioByVideo.has(videoIdx)) {
      audioByVideo.set(videoIdx, []);
    }
    audioByVideo.get(videoIdx)!.push({
      ...seg,
      segmentId: originalId, // restore original segment ID for merge
    });
  }

  // Phase 3: Merge each video sequentially
  const mergeResults: BatchVideoResult[] = [];

  for (const v of parsed) {
    const entryName = manifest.videos[v.index].video;
    console.log(`\nProcessing: ${path.basename(v.videoPath)} (${v.segments.length} segment(s))`);

    try {
      const audioSegments = audioByVideo.get(v.index) ?? [];
      const segmentTimings: SegmentTiming[] = v.segments.map((s) => ({
        segmentId: s.label,
        startMs: s.startMs,
        endMs: s.endMs,
      }));

      const scriptName = (v.title ?? path.basename(v.videoPath, path.extname(v.videoPath)))
        .replace(/[^a-zA-Z0-9]+/g, "-")
        .toLowerCase();

      const script: Script = {
        meta: {
          name: scriptName,
          description: v.description ?? v.title ?? "",
          data_mode: "mock",
        },
        segments: v.segments.map((s) => ({
          id: s.label,
          heading: s.label,
          narration: s.narrationText,
          actions: [],
          isSetup: false,
        })),
        filePath: "",
      };

      const parts = [
        "video",
        config.narration && audioSegments.length > 0 ? "audio" : null,
        config.subtitles ? "subtitles" : null,
      ].filter(Boolean).join(" + ");
      console.log(`  Merging ${parts}...`);

      const mergeResult = await merge(
        v.videoPath,
        audioSegments,
        segmentTimings,
        0,
        v.outputPath,
        config,
        script,
      );

      console.log(`  Output: ${mergeResult.outputPath}`);

      const totalAudioMs = audioSegments.reduce((sum, s) => sum + s.durationMs, 0);
      const completedAt = new Date();

      mergeResults.push({
        video: entryName,
        result: {
          success: true,
          startedAt: batchStart.toISOString(),
          completedAt: completedAt.toISOString(),
          totalDurationMs: completedAt.getTime() - batchStart.getTime(),
          output: {
            videoPath: mergeResult.outputPath,
            videoDurationMs: mergeResult.durationMs,
            chaptersPath: v.outputPath.replace(/\.mp4$/i, ".chapters.txt"),
          },
          audio: audioSegments.length > 0
            ? { totalSegments: audioSegments.length, totalDurationMs: totalAudioMs }
            : undefined,
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      mergeResults.push({
        video: entryName,
        result: makeFailResult(batchStart, message),
      });
    }
  }

  return buildBatchResult(batchStart, [...parseErrors, ...mergeResults], allAudio);
}

function makeFailResult(startedAt: Date, error: string): ProcessVideoResult {
  const completedAt = new Date();
  return {
    success: false,
    startedAt: startedAt.toISOString(),
    completedAt: completedAt.toISOString(),
    totalDurationMs: completedAt.getTime() - startedAt.getTime(),
    error,
  };
}

function buildBatchResult(
  startedAt: Date,
  results: BatchVideoResult[],
  allAudio?: AudioSegment[],
): ProcessBatchResult {
  const completedAt = new Date();
  const succeeded = results.filter((r) => r.result.success).length;
  const failed = results.length - succeeded;

  const totalAudioMs = allAudio
    ? allAudio.reduce((sum, s) => sum + s.durationMs, 0)
    : 0;

  return {
    success: failed === 0 && results.length > 0,
    startedAt: startedAt.toISOString(),
    completedAt: completedAt.toISOString(),
    totalDurationMs: completedAt.getTime() - startedAt.getTime(),
    totalVideos: results.length,
    succeeded,
    failed,
    results,
    audio: allAudio && allAudio.length > 0
      ? {
          totalSegments: allAudio.length,
          totalApiCalls: 0, // logged by generateTtsSegments
          totalCacheHits: 0,
          totalDurationMs: totalAudioMs,
        }
      : undefined,
  };
}

function failBatchResult(startedAt: Date, error: string): ProcessBatchResult {
  const completedAt = new Date();
  return {
    success: false,
    startedAt: startedAt.toISOString(),
    completedAt: completedAt.toISOString(),
    totalDurationMs: completedAt.getTime() - startedAt.getTime(),
    totalVideos: 0,
    succeeded: 0,
    failed: 0,
    results: [],
    error,
  };
}
