// Types
export type {
  Script,
  ScriptMeta,
  Segment,
  ActionStep,
  ActionType,
  HookFn,
  HooksMap,
  AudioSegment,
  AudioIndexEntry,
  SegmentResult,
  ValidationResult,
  SegmentTiming,
  RecordingResult,
  MergeResult,
  StepResult,
  PipelineResult,
  Resolution,
  DataMode,
  DemoConfig,
  DemoreelUserConfig,
  VideoSegmentInput,
  ProcessVideoOptions,
  ProcessVideoResult,
  BatchManifest,
  BatchVideoEntry,
  BatchVideoResult,
  ProcessBatchResult,
} from "./types.js";

// Config
export { defineConfig, loadConfig, loadConfigAsync, resolveScriptPath, resolveBaseUrl } from "./config.js";

// Parsing
export { parseMarkdown } from "./parser/markdown.js";
export { parseAction, ParseError } from "./parser/actions.js";

// Pipeline
export { runPipeline } from "./pipeline/pipeline.js";
export type { PipelineOptions } from "./pipeline/pipeline.js";
export { validate, printValidationReport } from "./pipeline/validate.js";
export { narrate } from "./pipeline/narrate.js";
export { generateTtsSegments } from "./pipeline/tts.js";
export type { TtsInput } from "./pipeline/tts.js";
export { record } from "./pipeline/record.js";
export { merge } from "./pipeline/merge.js";
export { generateSubtitles } from "./pipeline/subtitles.js";
export { buildChapters, generateFfmetadata, generateYouTubeChapters } from "./pipeline/chapters.js";

// Process existing video
export { processVideo } from "./pipeline/process-video.js";
export { segmentsFromPlaywrightReport } from "./pipeline/playwright-report.js";
export type { PlaywrightReportOptions } from "./pipeline/playwright-report.js";

// Batch processing
export { processBatch } from "./pipeline/process-batch.js";

// E2E post-processing
export { processRecordings } from "./e2e/process.js";
export type { ProcessOptions, ProcessResult, ProcessedRecording } from "./e2e/process.js";

// Scaffold
export { createDemo, parseTarget } from "./scaffold.js";
export type { CreateResult } from "./scaffold.js";
