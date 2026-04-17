import fs from "node:fs";
import path from "node:path";
import type { AudioSegment, PipelineResult, Resolution, StepResult } from "../types.js";
import { loadConfig, resolveScriptPath, resolveBaseUrl } from "../config.js";
import { parseMarkdown } from "../parser/markdown.js";
import { validate, printValidationReport } from "./validate.js";
import { narrate } from "./narrate.js";
import { record } from "./record.js";
import { merge } from "./merge.js";

export interface PipelineOptions {
  resolution?: Resolution;
  voiceId?: string;
  baseUrl?: string;
  outputPath?: string;
  noCache?: boolean;
  browserVisible?: boolean;
  skipValidate?: boolean;
  narration?: boolean;
  subtitles?: boolean;
  thumbnail?: number;
}

export async function runPipeline(
  scriptName: string,
  options: PipelineOptions = {},
): Promise<PipelineResult> {
  const startedAt = new Date();
  const steps: StepResult[] = [];

  const config = loadConfig({
    resolution: options.resolution,
    voiceId: options.voiceId,
    baseUrl: options.baseUrl,
    narration: options.narration,
    subtitles: options.subtitles,
  });
  const scriptPath = resolveScriptPath(scriptName, config);
  const script = parseMarkdown(scriptPath);
  const baseUrl = resolveBaseUrl(script, config);

  const setupCount = script.segments.filter((s) => s.isSetup).length;
  const contentCount = script.segments.filter((s) => !s.isSetup).length;
  const totalActions = script.segments.reduce((sum, s) => sum + s.actions.length, 0);
  console.log(
    `\nPipeline: ${script.meta.name} (${contentCount} content + ${setupCount} setup segments, ${totalActions} actions)\n`,
  );

  const outputFile =
    options.outputPath ??
    path.join(config.paths.output, `${script.meta.name}.mp4`);
  const resultPath = outputFile.replace(/\.mp4$/i, ".result.json");

  function buildResult(overrides: Partial<PipelineResult>): PipelineResult {
    const completedAt = new Date();
    return {
      success: false,
      scriptName: script.meta.name,
      startedAt: startedAt.toISOString(),
      completedAt: completedAt.toISOString(),
      totalDurationMs: completedAt.getTime() - startedAt.getTime(),
      steps,
      ...overrides,
    };
  }

  function writeResult(result: PipelineResult): void {
    fs.mkdirSync(path.dirname(resultPath), { recursive: true });
    fs.writeFileSync(resultPath, JSON.stringify(result, null, 2));
  }

  // Step 1: Validate
  let stepStart = Date.now();
  if (!options.skipValidate) {
    console.log("[1/4] Validating actions...");
    try {
      const validationResult = await validate(script, config);
      steps.push({
        step: "validate",
        status: validationResult.allPassed ? "passed" : "failed",
        durationMs: Date.now() - stepStart,
        ...(!validationResult.allPassed && {
          error: validationResult.segments
            .filter((s) => s.status === "fail")
            .map((s) => `${s.segmentId}: ${s.error}`)
            .join("; "),
        }),
      });

      if (!validationResult.allPassed) {
        printValidationReport(validationResult);
        const result = buildResult({
          failedStep: "validate",
          error: "Validation failed. Fix errors before recording.",
          validation: validationResult,
        });
        writeResult(result);
        return result;
      }
      console.log("[1/4] Validating actions... done");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      steps.push({ step: "validate", status: "failed", durationMs: Date.now() - stepStart, error: message });
      const result = buildResult({ failedStep: "validate", error: message });
      writeResult(result);
      return result;
    }
  } else {
    steps.push({ step: "validate", status: "skipped", durationMs: 0 });
    console.log("[1/4] Skipping validation (--skip-validate)");
  }

  // Step 2: Narrate
  stepStart = Date.now();
  let audioSegments: AudioSegment[];
  if (config.narration) {
    console.log("[2/4] Generating/checking audio...");
    try {
      audioSegments = await narrate(script, config, {
        noCache: options.noCache,
      });
      const totalAudioMs = audioSegments.reduce((sum, s) => sum + s.durationMs, 0);
      steps.push({ step: "narrate", status: "passed", durationMs: Date.now() - stepStart });
      console.log(`[2/4] Audio ready: ${(totalAudioMs / 1000).toFixed(1)}s total`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      steps.push({ step: "narrate", status: "failed", durationMs: Date.now() - stepStart, error: message });
      const result = buildResult({ failedStep: "narrate", error: message });
      writeResult(result);
      return result;
    }
  } else {
    audioSegments = [];
    steps.push({ step: "narrate", status: "skipped", durationMs: 0 });
    console.log("[2/4] Skipping narration (disabled)");
  }

  // Step 3: Record
  stepStart = Date.now();
  console.log("[3/4] Recording video...");
  if (setupCount > 0) {
    console.log(`  Setup: ${setupCount} segment(s) (not recorded)`);
  }
  console.log(`  Content: ${contentCount} segment(s) (recorded)`);
  let recording;
  try {
    recording = await record(script, audioSegments, config, {
      headless: !options.browserVisible,
      baseUrl,
    });
    steps.push({ step: "record", status: "passed", durationMs: Date.now() - stepStart });
    console.log("[3/4] Recording complete");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    steps.push({ step: "record", status: "failed", durationMs: Date.now() - stepStart, error: message });
    const result = buildResult({ failedStep: "record", error: message });
    writeResult(result);
    return result;
  }

  // Step 4: Merge
  stepStart = Date.now();
  const mergeParts = ["video", config.narration ? "audio" : null, config.subtitles ? "subtitles" : null].filter(Boolean).join(" + ");
  console.log(`[4/4] Merging ${mergeParts}...`);
  try {
    const mergeResult = await merge(
      recording.videoPath,
      audioSegments,
      recording.segments,
      recording.recordingStartMs,
      outputFile,
      config,
      script,
      { thumbnail: options.thumbnail },
    );
    steps.push({ step: "merge", status: "passed", durationMs: Date.now() - stepStart });
    console.log(`[4/4] Done\n\nOutput: ${mergeResult.outputPath}\n`);

    const totalAudioMs = audioSegments.reduce((sum, s) => sum + s.durationMs, 0);
    const chaptersPath = outputFile.replace(/\.mp4$/i, ".chapters.txt");
    const result = buildResult({
      success: true,
      output: {
        videoPath: mergeResult.outputPath,
        videoDurationMs: mergeResult.durationMs,
        chaptersPath,
        resultPath,
        thumbnailPath: mergeResult.thumbnailPath,
      },
      audio: {
        totalSegments: audioSegments.length,
        totalDurationMs: totalAudioMs,
      },
    });
    writeResult(result);
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    steps.push({ step: "merge", status: "failed", durationMs: Date.now() - stepStart, error: message });
    const result = buildResult({ failedStep: "merge", error: message });
    writeResult(result);
    return result;
  }
}
