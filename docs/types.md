# Type Reference

Complete reference for all TypeScript interfaces and types exported by demoreel.
All types are defined in `src/types.ts` and re-exported from the main package.

## Core Types

### Script

The parsed representation of a `.demo.md` file. This is the primary data structure
that flows through the entire pipeline.

```typescript
interface Script {
  meta: ScriptMeta;       // Frontmatter metadata
  segments: Segment[];    // All sections (setup + content)
  filePath: string;       // Absolute path to .demo.md file
  hooksPath?: string;     // Absolute path to companion .hooks.ts (if exists)
}
```

### ScriptMeta

Metadata parsed from YAML frontmatter.

```typescript
interface ScriptMeta {
  name: string;                    // Script identifier (required)
  app?: string;                    // App name for multi-app URL resolution
  description: string;             // Human-readable description (required)
  url?: string;                    // Explicit base URL override
  data_mode: "mock" | "live";     // Data strategy (default: "mock")
}
```

### Segment

A single section from a `.demo.md` file (one `## Heading` block).

```typescript
interface Segment {
  id: string;              // Kebab-case ID derived from heading ("Main View" → "main-view")
  heading: string;         // Raw heading text
  narration: string;       // Blockquote text (joined with spaces), empty for setup
  actions: ActionStep[];   // Parsed action items
  isSetup: boolean;        // true when narration is empty (setup-only segment)
}
```

**Setup vs Content**: A segment is setup (`isSetup: true`) when it has no narration
text. Setup segments run before recording starts (Phase 1 of the two-context pattern).
Content segments (`isSetup: false`) are recorded on video.

### ActionStep

A single parsed browser action from the action DSL.

```typescript
interface ActionStep {
  type: ActionType;        // One of 11 action types
  raw: string;             // Original line text (for error messages)
  selector?: string;       // CSS/Playwright selector (click, hover, highlight, type, scroll, wait_selector)
  path?: string;           // URL path (navigate only)
  text?: string;           // Text content (type only)
  seconds?: number;        // Duration in seconds (pause only)
  hookName?: string;       // Hook function name (run_hook only)
}
```

### ActionType

Union of all supported browser action types.

```typescript
type ActionType =
  | "navigate"       // page.goto(path)
  | "click"          // page.locator(selector).click()
  | "hover"          // page.locator(selector).hover()
  | "highlight"      // Visual overlay with blue border (2s + 300ms fade)
  | "type"           // Click + pressSequentially with 60ms delay
  | "scroll"         // scrollIntoView({ behavior: "smooth", block: "center" })
  | "wait_selector"  // page.waitForSelector(selector, { timeout: 10000 })
  | "wait_load"      // page.waitForLoadState("networkidle")
  | "pause"          // page.waitForTimeout(seconds * 1000)
  | "screenshot"     // page.screenshot({ path: "debug-<timestamp>.png" })
  | "run_hook";      // Execute named hook function from .hooks.ts
```

## Hook Types

### HookFn

A hook function receives a Playwright `Page` and returns a promise.

```typescript
type HookFn = (page: Page) => Promise<void>;
```

### HooksMap

A map of hook names to hook functions, exported from `.hooks.ts` files.

```typescript
type HooksMap = Record<string, HookFn>;
```

## Audio Types

### AudioSegment

Represents a generated TTS audio file for one segment.

```typescript
interface AudioSegment {
  segmentId: string;       // Matches Segment.id
  hash: string;            // sha256(text + voiceId + modelId)
  audioPath: string;       // Absolute path to cached .mp3 file
  durationMs: number;      // Audio duration in milliseconds
}
```

### AudioIndexEntry

A cache index entry mapping a content hash to audio metadata.

```typescript
interface AudioIndexEntry {
  text: string;            // Original narration text
  voiceId: string;         // ElevenLabs voice ID
  modelId: string;         // ElevenLabs model ID
  durationMs: number;      // Audio duration in milliseconds
  path: string;            // Relative path to .mp3 file
  createdAt: string;       // ISO-8601 timestamp
}
```

## Validation Types

### SegmentResult

Pass/fail result for a single segment during validation.

```typescript
interface SegmentResult {
  segmentId: string;       // Segment identifier
  status: "pass" | "fail";
  error?: string;          // Error message (on failure)
  failedAction?: string;   // Raw action text that failed
}
```

### ValidationResult

Aggregate validation result for an entire script.

```typescript
interface ValidationResult {
  scriptName: string;
  segments: SegmentResult[];
  allPassed: boolean;
}
```

## Recording Types

### SegmentTiming

Wall-clock timing for a recorded content segment.

```typescript
interface SegmentTiming {
  segmentId: string;
  startMs: number;         // Wall-clock timestamp when segment started
  endMs: number;           // Wall-clock timestamp when segment ended
}
```

### RecordingResult

Output of the record step.

```typescript
interface RecordingResult {
  videoPath: string;           // Path to .webm file (Playwright output)
  recordingStartMs: number;    // Wall-clock timestamp when recording began
  segments: SegmentTiming[];   // Per-segment timing data
}
```

## Merge Types

### MergeResult

Output of the merge step.

```typescript
interface MergeResult {
  outputPath: string;      // Path to final .mp4 file
  durationMs: number;      // Total video duration in milliseconds
}
```

## Pipeline Types

### StepResult

Outcome of a single pipeline step.

```typescript
interface StepResult {
  step: "validate" | "narrate" | "record" | "merge";
  status: "passed" | "skipped" | "failed";
  durationMs: number;      // Step execution time in milliseconds
  error?: string;          // Error message (on failure)
}
```

### PipelineResult

The top-level pipeline output. Returned by `runPipeline()` and written as `.result.json`.

```typescript
interface PipelineResult {
  success: boolean;
  scriptName: string;
  startedAt: string;           // ISO-8601 timestamp
  completedAt: string;         // ISO-8601 timestamp
  totalDurationMs: number;

  // Per-step tracking
  steps: StepResult[];

  // Failure details (present on failure)
  failedStep?: "validate" | "narrate" | "record" | "merge";
  error?: string;

  // Validation details (present if validate step ran)
  validation?: ValidationResult;

  // Audio statistics (present if narrate step ran)
  audio?: {
    totalSegments: number;
    totalDurationMs: number;
  };

  // Output file paths (present on success)
  output?: {
    videoPath: string;
    videoDurationMs: number;
    chaptersPath: string;
    resultPath: string;
  };
}
```

## Configuration Types

### Resolution

Video resolution preset.

```typescript
type Resolution = "1080p" | "4k";
```

### DataMode

Data strategy for demo scripts.

```typescript
type DataMode = "mock" | "live";
```

### DemoConfig

Fully resolved configuration (all fields populated, absolute paths).

```typescript
interface DemoConfig {
  elevenLabs: {
    apiKey: string;
    voiceId: string;
    modelId: string;
  };
  narration: boolean;
  subtitles: boolean;
  resolution: { width: number; height: number };
  ffmpegPath: string;
  dataMode: "mock" | "live";
  baseUrl: string;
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
```

### DemoreelUserConfig

User-facing configuration (all fields optional, relative paths).

```typescript
interface DemoreelUserConfig {
  elevenLabs?: {
    apiKey?: string;
    voiceId?: string;
    modelId?: string;
  };
  narration?: boolean;
  subtitles?: boolean;
  baseUrl?: string;
  appUrls?: Record<string, string>;
  resolution?: Resolution;
  ffmpegPath?: string;
  dataMode?: "mock" | "live";
  scripts?: string;
  output?: string;
  cache?: string;
  narrations?: {
    dir?: string;
    specsDir?: string;
  };
}
```

## E2E Marker Types

These types are used by the `demoreel/playwright` subpath export.

### PaceMarker

A timing marker recorded by `pace()`.

```typescript
interface PaceMarker {
  label: string;           // Section heading from narration
  timestampMs: number;     // Wall-clock ms when pace() was called
  durationMs: number;      // How long the pause lasted
}
```

### TestRecording

A single test's recording metadata.

```typescript
interface TestRecording {
  specFile: string;        // Spec file identifier
  testTitle: string;       // Test name
  videoStartMs: number;    // Wall-clock ms from markVideoStart()
  videoPath: string | null;// Path to Playwright video file
  markers: PaceMarker[];   // Markers from pace() calls
}
```

### MarkersFile

The top-level structure written to `.markers.json`.

```typescript
interface MarkersFile {
  createdAt: string;               // ISO-8601 timestamp
  recordings: TestRecording[];     // All test recordings
}
```

## E2E Narration Types

### NarrationSection

A single section from a `.narration.md` file.

```typescript
interface NarrationSection {
  label: string;           // ## heading text (must match test name)
  narrationText: string;   // Joined blockquote text for TTS
}
```

### ParsedNarration

A fully parsed `.narration.md` file.

```typescript
interface ParsedNarration {
  specFile: string;              // From frontmatter `spec:` field
  title: string;                 // From `# Title` heading
  description: string;           // Text between # and first ##
  sections: NarrationSection[];  // All ## sections
}
```

## E2E Process Types

### ProcessOptions

Options for the post-processing orchestrator.

```typescript
interface ProcessOptions {
  narrationsDir?: string;    // Path to narrations/ directory
  markersPath?: string;      // Path to .markers.json
  outputDir?: string;        // Output directory for polished MP4s
  noCache?: boolean;         // Force-regenerate TTS audio
  spec?: string;             // Process only recordings for this spec
}
```

### ProcessedRecording

A successfully processed recording.

```typescript
interface ProcessedRecording {
  testTitle: string;
  specFile: string;
  inputVideoPath: string;
  outputVideoPath: string;
}
```

### ProcessResult

Aggregate result of post-processing.

```typescript
interface ProcessResult {
  processed: ProcessedRecording[];
  skipped: string[];
  errors: Array<{ testTitle: string; error: string }>;
}
```

## Scaffold Types

### ParsedTarget

Result of parsing a script target name.

```typescript
interface ParsedTarget {
  group: string;           // Group name (empty string if ungrouped)
  name: string;            // Kebab-cased script name
}
```

### CreateResult

Result of scaffolding a new demo script.

```typescript
interface CreateResult {
  scriptPath: string;      // Path to created .demo.md
  hooksPath?: string;      // Path to created .hooks.ts (if --with-hooks)
  target: ParsedTarget;
  alreadyExisted: boolean;
}
```

### InitResult

Result of `demoreel init`.

```typescript
interface InitResult {
  projectRoot: string;
  created: string[];               // Items created
  skipped: string[];               // Items already existing
  playwrightDetected: boolean;
  e2eSetup: boolean;               // Whether E2E narration was set up
  skillsInstalled: boolean;        // Whether Claude skills were installed
}
```

## Error Types

### ParseError

Thrown when action parsing fails.

```typescript
class ParseError extends Error {
  line: string;            // The full action text
  lineNumber?: number;     // Line number in .demo.md file
}
```

## Check Types

### CheckResult

Result of narration staleness check.

```typescript
interface CheckResult {
  stale: string[];         // Narrations with changed spec hashes
  missing: string[];       // Specs without narrations
  upToDate: string[];      // Narrations with matching hashes
  total: number;           // Total spec count
}
```
