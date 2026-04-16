import path from "node:path";
import type { MergeResult, Resolution } from "../types.js";
import { loadConfig, resolveScriptPath, resolveBaseUrl } from "../config.js";
import { parseMarkdown } from "../parser/markdown.js";
import { validate, printValidationReport } from "./validate.js";
import { narrate } from "./narrate.js";
import { record } from "./record.js";
import { merge } from "./merge.js";

export interface PipelineOptions {
  resolution?: Resolution;
  voiceId?: string;
  outputPath?: string;
  noCache?: boolean;
  browserVisible?: boolean;
  skipValidate?: boolean;
}

export async function runPipeline(
  scriptName: string,
  options: PipelineOptions = {},
): Promise<MergeResult> {
  const config = loadConfig({
    resolution: options.resolution,
    voiceId: options.voiceId,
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

  // Step 1: Validate
  if (!options.skipValidate) {
    console.log("[1/4] Validating actions...");
    const result = await validate(script, config);
    if (!result.allPassed) {
      printValidationReport(result);
      throw new Error("Validation failed. Fix errors before recording.");
    }
    console.log("[1/4] Validating actions... done");
  } else {
    console.log("[1/4] Skipping validation (--skip-validate)");
  }

  // Step 2: Narrate
  console.log("[2/4] Generating/checking audio...");
  const audioSegments = await narrate(script, config, {
    noCache: options.noCache,
  });
  const totalAudioMs = audioSegments.reduce((sum, s) => sum + s.durationMs, 0);
  console.log(`[2/4] Audio ready: ${(totalAudioMs / 1000).toFixed(1)}s total`);

  // Step 3: Record
  console.log("[3/4] Recording video...");
  if (setupCount > 0) {
    console.log(`  Setup: ${setupCount} segment(s) (not recorded)`);
  }
  console.log(`  Content: ${contentCount} segment(s) (recorded)`);
  const recording = await record(script, audioSegments, config, {
    headless: !options.browserVisible,
    baseUrl,
  });
  console.log("[3/4] Recording complete");

  // Step 4: Merge
  console.log("[4/4] Merging audio + video + subtitles...");
  const outputFile =
    options.outputPath ??
    path.join(config.paths.output, `${script.meta.name}.mp4`);
  const result = await merge(
    recording.videoPath,
    audioSegments,
    recording.segments,
    recording.recordingStartMs,
    outputFile,
    config,
    script,
  );
  console.log(`[4/4] Done\n\nOutput: ${result.outputPath}\n`);

  return result;
}
