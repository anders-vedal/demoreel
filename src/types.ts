import type { Page } from "@playwright/test";

export type DataMode = "mock" | "live";

export interface ScriptMeta {
  name: string;
  app?: string;
  description: string;
  url?: string;
  data_mode: DataMode;
}

export type ActionType =
  | "navigate"
  | "click"
  | "hover"
  | "highlight"
  | "type"
  | "scroll"
  | "wait_selector"
  | "wait_load"
  | "pause"
  | "screenshot"
  | "run_hook";

export interface ActionStep {
  type: ActionType;
  raw: string;
  selector?: string;
  path?: string;
  text?: string;
  seconds?: number;
  hookName?: string;
}

export interface Segment {
  id: string;
  heading: string;
  narration: string;
  actions: ActionStep[];
  /** True when the segment has no narration — runs before video recording starts */
  isSetup: boolean;
}

export interface Script {
  meta: ScriptMeta;
  segments: Segment[];
  filePath: string;
  hooksPath?: string;
}

export type HookFn = (page: Page) => Promise<void>;
export type HooksMap = Record<string, HookFn>;

export interface AudioSegment {
  segmentId: string;
  hash: string;
  audioPath: string;
  durationMs: number;
}

export interface AudioIndexEntry {
  text: string;
  voiceId: string;
  modelId: string;
  durationMs: number;
  path: string;
  createdAt: string;
}

export interface SegmentResult {
  segmentId: string;
  status: "pass" | "fail";
  error?: string;
  failedAction?: string;
}

export interface ValidationResult {
  scriptName: string;
  segments: SegmentResult[];
  allPassed: boolean;
}

export interface SegmentTiming {
  segmentId: string;
  startMs: number;
  endMs: number;
}

export interface RecordingResult {
  videoPath: string;
  /** Wall-clock ms when video recording context was created */
  recordingStartMs: number;
  segments: SegmentTiming[];
}

export interface MergeResult {
  outputPath: string;
  durationMs: number;
  thumbnailPath?: string;
}

export interface StepResult {
  step: "validate" | "narrate" | "record" | "merge";
  status: "passed" | "skipped" | "failed";
  durationMs: number;
  error?: string;
}

export interface PipelineResult {
  success: boolean;
  scriptName: string;
  startedAt: string;
  completedAt: string;
  totalDurationMs: number;
  /** Which step failed, if any */
  failedStep?: "validate" | "narrate" | "record" | "merge";
  error?: string;
  steps: StepResult[];
  output?: {
    videoPath: string;
    videoDurationMs: number;
    chaptersPath: string;
    resultPath: string;
    thumbnailPath?: string;
  };
  audio?: {
    totalSegments: number;
    totalDurationMs: number;
  };
  validation?: ValidationResult;
}

export type Resolution = "1080p" | "4k";

export interface DemoConfig {
  elevenLabs: {
    apiKey: string;
    voiceId: string;
    modelId: string;
  };
  /** Enable TTS narration. Auto-disabled when ELEVENLABS_API_KEY is missing. */
  narration: boolean;
  /** Burn subtitles into the output video */
  subtitles: boolean;
  resolution: { width: number; height: number };
  ffmpegPath: string;
  dataMode: DataMode;
  /** Single base URL (for single-app projects) */
  baseUrl: string;
  /** Multi-app URL map (app name → URL). Falls back to baseUrl. */
  appUrls: Record<string, string>;
  paths: {
    root: string;
    scripts: string;
    cache: string;
    audioCache: string;
    videoCache: string;
    output: string;
  };
}

// ─── processVideo() types ───────────────────────────────────────────────────

export interface VideoSegmentInput {
  label: string;
  narrationText: string;
  /** Video-relative start time in milliseconds */
  startMs: number;
  /** Video-relative end time in milliseconds */
  endMs: number;
}

export interface ProcessVideoOptions {
  videoPath: string;
  segments: VideoSegmentInput[];
  outputPath: string;
  title?: string;
  description?: string;
  /** Override ElevenLabs voice */
  voiceId?: string;
  /** Enable/disable TTS narration. Defaults to config (auto-detected from API key). */
  narration?: boolean;
  /** Enable/disable subtitle burn-in. Defaults to true. */
  subtitles?: boolean;
  /** Force regenerate TTS audio (bypass cache) */
  noCache?: boolean;
  /** Extract poster frame at this timestamp (ms from video start) */
  thumbnail?: number;
}

export interface ProcessVideoResult {
  success: boolean;
  startedAt: string;
  completedAt: string;
  totalDurationMs: number;
  error?: string;
  output?: {
    videoPath: string;
    videoDurationMs: number;
    chaptersPath: string;
    thumbnailPath?: string;
  };
  audio?: {
    totalSegments: number;
    totalDurationMs: number;
  };
}

// ─── processBatch() types ─────────────────────────────────────────────────

export interface BatchVideoEntry {
  video: string;
  segments: string;
  output?: string;
  title?: string;
  description?: string;
}

export interface BatchManifest {
  voice?: string;
  narration?: boolean;
  subtitles?: boolean;
  videos: BatchVideoEntry[];
}

export interface BatchVideoResult {
  video: string;
  result: ProcessVideoResult;
}

export interface ProcessBatchResult {
  success: boolean;
  startedAt: string;
  completedAt: string;
  totalDurationMs: number;
  totalVideos: number;
  succeeded: number;
  failed: number;
  error?: string;
  results: BatchVideoResult[];
  audio?: {
    totalSegments: number;
    totalApiCalls: number;
    totalCacheHits: number;
    totalDurationMs: number;
  };
}

/** User-facing configuration for demoreel.config.ts */
export interface DemoreelUserConfig {
  elevenLabs?: {
    apiKey?: string;
    voiceId?: string;
    modelId?: string;
  };
  /** Enable TTS narration. Defaults to true when ELEVENLABS_API_KEY is set, false otherwise. */
  narration?: boolean;
  /** Burn subtitles into the output video. Defaults to true. */
  subtitles?: boolean;
  baseUrl?: string;
  appUrls?: Record<string, string>;
  resolution?: Resolution;
  ffmpegPath?: string;
  dataMode?: DataMode;
  /** Path to scripts directory, relative to project root */
  scripts?: string;
  /** Path to output directory, relative to project root */
  output?: string;
  /** Path to cache directory, relative to project root */
  cache?: string;
  /** E2E narrations configuration */
  narrations?: {
    dir?: string;
    specsDir?: string;
  };
}
