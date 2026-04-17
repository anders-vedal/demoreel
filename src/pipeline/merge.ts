import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import ffmpeg from "fluent-ffmpeg";
import type { AudioSegment, DemoConfig, MergeResult, Script, SegmentTiming } from "../types.js";
import { generateSubtitles } from "./subtitles.js";
import { buildChapters, generateFfmetadata, generateYouTubeChapters } from "./chapters.js";

function checkFfmpeg(ffmpegPath: string): void {
  try {
    execSync(`"${ffmpegPath}" -version`, { stdio: "pipe" });
  } catch {
    throw new Error(
      `ffmpeg not found at "${ffmpegPath}". Install it: https://ffmpeg.org/download.html\n` +
      `Or set FFMPEG_PATH in .env`,
    );
  }
}

const PAUSE_BEFORE_MS = 500;

function extractThumbnail(
  videoPath: string,
  timestampMs: number | undefined,
  ffmpegPath: string,
): string | undefined {
  if (timestampMs == null) return undefined;
  const out = videoPath.replace(/\.mp4$/i, ".thumb.jpg");
  const seconds = (timestampMs / 1000).toFixed(3);
  execSync(
    `"${ffmpegPath}" -ss ${seconds} -i "${videoPath}" -vframes 1 -q:v 2 -y "${out}"`,
    { stdio: "pipe" },
  );
  return out;
}

/**
 * Probe the actual duration of a video file using ffprobe.
 * Returns duration in milliseconds, or 0 if probing fails.
 */
function probeVideoDurationMs(videoPath: string, ffmpegPath: string): number {
  const ffprobePath = ffmpegPath.replace(/ffmpeg(\.exe)?$/i, "ffprobe$1");
  try {
    const output = execSync(
      `"${ffprobePath}" -v error -show_entries format=duration -of csv=p=0 "${videoPath}"`,
      { stdio: "pipe", encoding: "utf-8" },
    );
    const seconds = parseFloat(output.trim());
    return Number.isFinite(seconds) ? Math.round(seconds * 1000) : 0;
  } catch {
    return 0;
  }
}

/**
 * Merge video + audio with burned-in subtitles and embedded chapters.
 *
 * Produces:
 * - MP4 with timestamp-aligned audio, subtitles, and chapter metadata
 * - YouTube chapter description file (.chapters.txt) alongside the MP4
 */
export async function merge(
  videoPath: string,
  audioSegments: AudioSegment[],
  segmentTimings: SegmentTiming[],
  recordingStartMs: number,
  outputPath: string,
  config: DemoConfig,
  script: Script,
  options?: { thumbnail?: number },
): Promise<MergeResult> {
  checkFfmpeg(config.ffmpegPath);
  ffmpeg.setFfmpegPath(config.ffmpegPath);

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  // Generate subtitle file (only when subtitles are enabled)
  let subsFilterPath: string | undefined;
  if (config.subtitles) {
    const subsPath = path.join(config.paths.cache, `${script.meta.name}.ass`);
    generateSubtitles(script, audioSegments, segmentTimings, recordingStartMs, subsPath);
    subsFilterPath = subsPath.replace(/\\/g, "/").replace(/:/g, "\\:");
  }

  // Generate chapter metadata
  const chapters = buildChapters(script, segmentTimings, recordingStartMs);
  const metadataPath = path.join(config.paths.cache, `${script.meta.name}.ffmeta`);
  generateFfmetadata(chapters, metadataPath);

  // Generate YouTube chapter description alongside the output
  const ytPath = outputPath.replace(/\.mp4$/i, ".chapters.txt");
  generateYouTubeChapters(chapters, script.meta.description, ytPath);

  // Video-only path: no audio to mix in
  if (audioSegments.length === 0) {
    return new Promise((resolve, reject) => {
      const cmd = ffmpeg(videoPath)
        .input(metadataPath).inputOptions(["-f", "ffmetadata"]);
      if (subsFilterPath) {
        cmd.videoFilters(`ass='${subsFilterPath}'`);
      }
      cmd
        .outputOptions([
          "-map_metadata", "1",
          "-c:v", "libx264", "-pix_fmt", "yuv420p", "-y",
        ])
        .output(outputPath)
        .on("end", () => {
          const thumbnailPath = extractThumbnail(outputPath, options?.thumbnail, config.ffmpegPath);
          resolve({
            outputPath,
            durationMs: probeVideoDurationMs(outputPath, config.ffmpegPath),
            thumbnailPath,
          });
        })
        .on("error", reject)
        .run();
    });
  }

  // Build timing map: segmentId → video offset (ms from recording start)
  const timingMap = new Map(
    segmentTimings.map((t) => [t.segmentId, t.startMs - recordingStartMs]),
  );

  // Collect audio segments that have matching timing data
  const aligned: { seg: AudioSegment; delayMs: number }[] = [];
  for (const seg of audioSegments) {
    const videoOffsetMs = timingMap.get(seg.segmentId);
    if (videoOffsetMs == null) continue;
    aligned.push({ seg, delayMs: Math.max(0, videoOffsetMs + PAUSE_BEFORE_MS) });
  }

  if (aligned.length === 0) {
    return new Promise((resolve, reject) => {
      const cmd = ffmpeg(videoPath)
        .input(metadataPath).inputOptions(["-f", "ffmetadata"]);
      if (subsFilterPath) {
        cmd.videoFilters(`ass='${subsFilterPath}'`);
      }
      cmd
        .outputOptions([
          "-map_metadata", "1",
          "-c:v", "libx264", "-pix_fmt", "yuv420p", "-y",
        ])
        .output(outputPath)
        .on("end", () => {
          const thumbnailPath = extractThumbnail(outputPath, options?.thumbnail, config.ffmpegPath);
          resolve({
            outputPath,
            durationMs: probeVideoDurationMs(outputPath, config.ffmpegPath),
            thumbnailPath,
          });
        })
        .on("error", reject)
        .run();
    });
  }

  const filterParts: string[] = [];
  if (subsFilterPath) {
    filterParts.push(`[0:v]ass='${subsFilterPath}'[vsub]`);
  }

  const metadataInputIndex = aligned.length + 1;

  for (let i = 0; i < aligned.length; i++) {
    const { delayMs } = aligned[i];
    filterParts.push(`[${i + 1}]adelay=${delayMs}|${delayMs}[a${i}]`);
  }
  const mixLabels = aligned.map((_, i) => `[a${i}]`).join("");
  filterParts.push(`${mixLabels}amix=inputs=${aligned.length}:normalize=0[aout]`);

  const videoMapLabel = subsFilterPath ? "[vsub]" : "0:v";

  return new Promise((resolve, reject) => {
    const cmd = ffmpeg().input(videoPath);
    for (const { seg } of aligned) {
      cmd.input(seg.audioPath);
    }
    cmd.input(metadataPath).inputOptions(["-f", "ffmetadata"]);

    cmd
      .complexFilter(filterParts.join("; "))
      .outputOptions([
        "-map", videoMapLabel,
        "-map", "[aout]",
        "-map_metadata", String(metadataInputIndex),
        "-c:v", "libx264",
        "-c:a", "aac",
        "-pix_fmt", "yuv420p",
        "-shortest",
        "-y",
      ])
      .output(outputPath)
      .on("end", () => {
        const thumbnailPath = extractThumbnail(outputPath, options?.thumbnail, config.ffmpegPath);
        resolve({
          outputPath,
          durationMs: probeVideoDurationMs(outputPath, config.ffmpegPath),
          thumbnailPath,
        });
      })
      .on("error", (err: Error) => reject(err))
      .run();
  });
}
