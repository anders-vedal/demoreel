# demoreel

Turn markdown scripts into production-quality demo videos with AI narration.

Three ways to make videos:

1. **Demo scripts** — write a `.demo.md` file with narration + browser actions, demoreel records the browser and produces a polished MP4
2. **E2E narration** — add narration to your existing Playwright tests, demoreel post-processes the recordings
3. **Existing video** — bring any video file + segment metadata, demoreel adds TTS narration, subtitles, and chapters

All three tracks share the same production pipeline: ElevenLabs TTS (content-addressed cache), ffmpeg assembly, ASS subtitles, and chapter metadata.

## Quick Start

```bash
npm install -D demoreel
npx demoreel init
# Edit demos/scripts/example.demo.md
npx demoreel validate example
npx demoreel record example
# Output: demos/output/example.mp4
```

**Requirements**: Node 18+, [ffmpeg](https://ffmpeg.org/download.html). Optional: [ElevenLabs API key](https://elevenlabs.io/) for AI narration.

## Script Format

Each `.demo.md` file is the single source of truth for a demo video:

```markdown
---
name: dashboard-tour
app: myapp
description: Walk through the main dashboard
data_mode: mock
---

## Setup

- Run hook setup-mock-data

## Intro

> Welcome to the dashboard. Let's take a quick look at the key features.

- Navigate to /
- Wait for page to fully load
- Pause 1 second

## Metrics Overview

> The top section shows your key metrics at a glance.
> Coverage, freshness, and open issues are tracked in real time.

- Highlight the metrics area `[data-testid="metrics-panel"]`
- Pause 2 seconds

## Wrap Up

> That's a quick overview. Try it out yourself!

- Pause 2 seconds
```

**How it maps to video:**

| Script element | Becomes |
|---|---|
| `## Heading` | Chapter title + section overlay |
| `> Blockquote` | Spoken narration (TTS) + burned-in subtitles (when enabled) |
| `- Action` | Browser automation (clicks, highlights, navigation) |
| Section without `>` | Setup (runs before recording, not in video) |

## Supported Actions

| Pattern | What it does |
|---------|-------------|
| `Navigate to /path` | Go to URL |
| `Click ... \`selector\`` | Click element |
| `Hover over ... \`selector\`` | Hover element |
| `Highlight ... \`selector\`` | Blue outline overlay (auto-fades after 2s) |
| `Type "text" into ... \`selector\`` | Type with 60ms keystroke delay |
| `Scroll to ... \`selector\`` | Smooth scroll into view |
| `Wait for ... \`selector\`` | Wait for element (10s timeout) |
| `Wait for page to fully load` | Wait for network idle |
| `Pause N seconds` / `Wait N seconds` | Explicit pause |
| `Screenshot` | Debug screenshot |
| `Run hook <name>` | Call function from .hooks.ts |

## Hooks

For mock data or complex setup, create a `.hooks.ts` file alongside your script:

```typescript
// demos/scripts/myapp/dashboard-tour.hooks.ts
import type { Page } from "@playwright/test";

export const hooks: Record<string, (page: Page) => Promise<void>> = {
  "setup-mock-data": async (page) => {
    await page.route("**/api/dashboard", async (route) => {
      await route.fulfill({
        json: { metrics: { users: 1234, revenue: 56789 } },
      });
    });
  },
};
```

Reference hooks in your script: `- Run hook setup-mock-data`

## CLI Commands

```bash
# Demo scripts
demoreel create <targets...>   # Scaffold new .demo.md + .hooks.ts
demoreel validate <script>     # Dry-run actions (no audio/video cost)
demoreel narrate <script>      # Generate TTS audio only (cached)
demoreel record <script>       # Full pipeline → MP4
demoreel list                  # Show all scripts with status
demoreel clean                 # Clear .cache/

# Process existing video
demoreel process-video         # Add narration + subtitles + chapters to any video

# E2E narrations
demoreel narration build       # Build .timings.json from word counts
demoreel narration check       # Check staleness (--update to fix hashes)
demoreel narration process     # Post-process recordings → polished MP4

# Setup
demoreel init                  # Initialize in current project
```

### Common Options

| Flag | Commands | What it does |
|------|----------|-------------|
| `--base-url <url>` | validate, narrate, record | Override the target app URL at invocation time |
| `--voice <id>` | narrate, record, process-video | Override ElevenLabs voice |
| `--resolution <res>` | record | `1080p` (default) or `4k` |
| `--output <path>` | record, process-video | Custom output file path |
| `--no-narration` | record, process-video | Skip TTS — produce silent video |
| `--no-subtitles` | record, process-video | Skip subtitle burn-in |
| `--browser-visible` | record | Show the browser during recording |
| `--skip-validate` | record | Skip the validation step |
| `--thumbnail <ms>` | record, process-video | Extract poster frame at timestamp (ms from start) → `.thumb.jpg` |
| `--json` | record, process-video | Output result JSON to stdout (progress goes to stderr) |
| `--no-cache` | narrate, record, process-video | Force-regenerate all audio |

## Configuration

Configuration is resolved with cascading priority: **CLI flags** > **`demoreel.config.ts`** > **`.env`** > **defaults**.

For example, `--base-url` on the CLI beats `baseUrl` in the config file, which beats `BASE_URL` in `.env`.

### `demoreel.config.ts`

```typescript
import { defineConfig } from "demoreel";

export default defineConfig({
  elevenLabs: {
    apiKey: process.env.ELEVENLABS_API_KEY!,
    voiceId: "21m00Tcm4TlvDq8ikWAM",   // Rachel (default)
    modelId: "eleven_multilingual_v2",
  },
  baseUrl: "http://localhost:3000",

  // Optional: disable narration/subtitles for silent videos
  // narration: false,   // default: true when ELEVENLABS_API_KEY is set
  // subtitles: false,   // default: true

  // Multi-app URL map (optional):
  appUrls: {
    dashboard: "http://localhost:5173",
    admin: "http://localhost:5174",
  },

  // Paths (relative to project root):
  scripts: "demos/scripts",
  output: "demos/output",
  cache: "demos/.cache",
});
```

### Environment Variables

All config can also come from `.env`:

```env
ELEVENLABS_API_KEY=your-key-here
ELEVENLABS_VOICE_ID=21m00Tcm4TlvDq8ikWAM
ELEVENLABS_MODEL_ID=eleven_multilingual_v2
BASE_URL=http://localhost:3000
FFMPEG_PATH=ffmpeg
DEFAULT_RESOLUTION=1080p
```

## Audio Caching

Audio is cached by content hash: `sha256(narration text + voice ID + model ID)`.

- Edit narration → only changed segments regenerate
- Re-record video → zero ElevenLabs API calls
- Change voice/model → all segments regenerate
- Cache lives in `demos/.cache/audio/`

## E2E Narration Integration

Demoreel can also produce polished demo videos from your existing Playwright E2E tests. Your tests drive the browser, demoreel adds AI narration, subtitles, and chapter markers — the same production treatment as scripted demos.

### Setup

```bash
npx demoreel init --e2e
```

### Usage

1. Create a narration file for your spec:

```markdown
<!-- narrations/dashboard.narration.md -->
---
spec: dashboard.spec.ts
specHash: abc123...
lastUpdated: 2026-01-15
---

# Dashboard Tests

## dashboard loads with metrics

> The dashboard displays real-time health metrics.
> Coverage, freshness, and open issues update automatically.
```

2. Add `markVideoStart()` and `pace()` to your tests:

```typescript
import { pace, markVideoStart, flushMarkers } from "demoreel/playwright";

test.beforeEach(async ({ page }, testInfo) => {
  await markVideoStart(page, testInfo.titlePath[0], testInfo.title);
});

test.afterAll(() => {
  flushMarkers();  // writes narrations/.markers.json
});

test("dashboard loads with metrics", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.locator("h1")).toBeVisible();
  await pace(page, "dashboard loads with metrics");
});
```

3. Wrap your Playwright config:

```typescript
import { defineConfig } from "@playwright/test";
import { demoreelRecordConfig } from "demoreel/playwright";

export default demoreelRecordConfig(defineConfig({
  testDir: "./e2e",
}));
```

4. Record and process:

```bash
npx demoreel narration build          # word-count → .timings.json
DEMO_RECORD=1 npx playwright test     # records video + timing markers
npx demoreel narration process        # TTS + subtitles + chapters → MP4
```

Step 5 (`narration process`) takes the raw Playwright recordings and `.markers.json`, generates TTS audio from the narration files, and produces polished MP4s with burned-in subtitles and chapter metadata — the same ffmpeg pipeline used by the demo script track.

### `narration process` Options

| Flag | What it does |
|------|-------------|
| `--dir <path>` | Narrations directory (default: `narrations`) |
| `--output <path>` | Output directory for MP4 files |
| `--no-cache` | Force-regenerate TTS audio |
| `--spec <name>` | Process only recordings matching this spec |

## Processing Existing Videos

If you already have a recorded video (from any source — screen capture, CI artifact, test recording), demoreel can add AI narration, burned-in subtitles, and chapter markers to it.

### CLI

There are two ways to define segment boundaries:

**Option A: Manual segments JSON** — you specify the timing yourself:

```bash
demoreel process-video \
  --video recording.webm \
  --segments segments.json \
  --output demo.mp4
```

**Option B: Playwright JSON report** — timing auto-generated from test steps:

```bash
demoreel process-video \
  --video recording.webm \
  --playwright-report test-results.json \
  --narration-file demo.narration.md \
  --output demo.mp4
```

Option B is the recommended approach when your video comes from a Playwright test run. Run your tests with `--reporter=json` to produce the report, and demoreel extracts segment boundaries from `test.step()` calls automatically — no manual timing needed.

### Manual Segments Format

The `--segments` file is a JSON array describing what happens when in the video:

```json
[
  {
    "label": "Overview",
    "narrationText": "The dashboard now shows real-time metrics across all services.",
    "startMs": 0,
    "endMs": 5000
  },
  {
    "label": "Filtering",
    "narrationText": "Users can filter by date range and team to focus on what matters.",
    "startMs": 5200,
    "endMs": 12000
  }
]
```

The segments file also supports an object format with metadata:

```json
{
  "title": "Dashboard Metrics Panel",
  "description": "Shows the new real-time metrics panel",
  "segments": [
    { "label": "Overview", "narrationText": "...", "startMs": 0, "endMs": 5000 }
  ]
}
```

Timestamps are **video-relative** — `0` means the start of the video file.

### Playwright Report Auto-Segmentation

When using `--playwright-report`, demoreel parses the Playwright JSON reporter output and:

1. Extracts top-level `test.step()` calls (filters out Before/After Hooks)
2. Computes video-relative timing from each step's `startTime` and `duration`
3. Matches step titles to narration text (if `--narration-file` provided)

The narration file can be either a `.narration.md` file (where `## Heading` labels match step titles) or a JSON object mapping step titles to narration text:

```json
{
  "Navigate to dashboard": "Let's open the dashboard and see what's available.",
  "Verify metrics": "The metrics section shows real-time KPIs."
}
```

Steps without matching narration still produce chapter markers and section titles — just no spoken audio.

If the report contains multiple tests, use `--test-title` to select one. For best results, structure your Playwright tests with named `test.step()` calls:

```typescript
test("Dashboard overview", async ({ page }) => {
  await test.step("Navigate to dashboard", async () => {
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  });

  await test.step("Verify metrics", async () => {
    await expect(page.getByTestId("metrics-panel")).toBeVisible();
  });
});
```

### `process-video` Options

| Flag | What it does |
|------|-------------|
| `--video <path>` | Path to the input video file (required) |
| `--segments <path>` | Path to segments JSON file (mutually exclusive with `--playwright-report`) |
| `--playwright-report <path>` | Path to Playwright JSON reporter output (auto-generates segment timing) |
| `--test-title <title>` | Select a specific test when report has multiple tests |
| `--narration-file <path>` | Path to `.narration.md` or JSON narration map (used with `--playwright-report`) |
| `--output <path>` | Output MP4 path (defaults to output dir) |
| `--title <text>` | Video title for chapters/metadata |
| `--description <text>` | Video description |
| `--voice <id>` | Override ElevenLabs voice |
| `--no-narration` | Skip TTS — chapters and subtitles only |
| `--no-subtitles` | Skip subtitle burn-in |
| `--no-cache` | Force-regenerate TTS audio |
| `--thumbnail <ms>` | Extract poster frame at timestamp (ms from start) → `.thumb.jpg` |
| `--json` | Output result as JSON to stdout |

Either `--segments` or `--playwright-report` must be provided (not both).

### Programmatic API

```typescript
import { processVideo, segmentsFromPlaywrightReport } from "demoreel";

// Option A: Manual segments
const result = await processVideo({
  videoPath: "/path/to/test-recording.webm",
  title: "Dashboard metrics panel",
  description: "Shows the new real-time metrics panel",
  segments: [
    { label: "Overview",  narrationText: "The dashboard now shows real-time metrics...",  startMs: 0,     endMs: 5000  },
    { label: "Filtering", narrationText: "Users can filter by date range and team...",     startMs: 5200,  endMs: 12000 },
  ],
  outputPath: "/artifacts/dashboard-metrics.mp4",
});

// Option B: Auto-segment from Playwright report
const segments = segmentsFromPlaywrightReport({
  reportPath: "/path/to/test-results.json",
  narration: "/path/to/demo.narration.md",
});

const result2 = await processVideo({
  videoPath: "/path/to/test-recording.webm",
  segments,
  outputPath: "/artifacts/dashboard-metrics.mp4",
});

if (result.success) {
  console.log("Video:", result.output!.videoPath);
  console.log("Duration:", result.output!.videoDurationMs, "ms");
  console.log("Chapters:", result.output!.chaptersPath);
} else {
  console.error("Failed:", result.error);
}
```

The function never throws — errors are captured in the `ProcessVideoResult`:

```json
{
  "success": true,
  "startedAt": "2026-04-17T10:00:00.000Z",
  "completedAt": "2026-04-17T10:00:45.000Z",
  "totalDurationMs": 45000,
  "output": {
    "videoPath": "/artifacts/dashboard-metrics.mp4",
    "videoDurationMs": 12000,
    "chaptersPath": "/artifacts/dashboard-metrics.chapters.txt"
  },
  "audio": {
    "totalSegments": 2,
    "totalDurationMs": 9500
  }
}
```

Segments with empty `narrationText` still produce chapter markers and section title overlays — just no spoken audio for that segment.

## How the Pipeline Works

```
.demo.md file
  │
  ├─ Step 1: validate     Headless browser dry-run. Catches broken selectors.
  │                        Zero API calls. Zero cost.
  │
  ├─ Step 2: narrate      ElevenLabs TTS for each segment's narration text.
  │                        Content-addressed cache — only changed text regenerates.
  │                        Skipped when narration is disabled (--no-narration or no API key).
  │
  ├─ Step 3: record       Two-phase Playwright session:
  │                          Phase 1 (setup): login, mock data, capture state
  │                          Phase 2 (content): restore state, record video
  │                        Timing padded to match audio duration per segment.
  │                        Without audio, uses action-count-based fallback timing.
  │
  └─ Step 4: merge        ffmpeg assembly:
                             • Burn ASS subtitles (unless --no-subtitles)
                             • Timestamp-align each audio track (if narration enabled)
                             • Embed chapter metadata in MP4
                             • Generate YouTube chapter description
```

Output: `demos/output/<name>.mp4` + `<name>.chapters.txt` + `<name>.result.json` + `<name>.thumb.jpg` (when `--thumbnail` is used)

### Structured Results

Every pipeline run writes a `.result.json` file alongside the MP4 — on both success and failure:

```json
{
  "success": true,
  "scriptName": "dashboard-tour",
  "startedAt": "2026-04-16T10:00:00.000Z",
  "completedAt": "2026-04-16T10:02:30.000Z",
  "totalDurationMs": 150000,
  "steps": [
    { "step": "validate", "status": "passed", "durationMs": 5200 },
    { "step": "narrate", "status": "passed", "durationMs": 12000 },
    { "step": "record", "status": "passed", "durationMs": 95000 },
    { "step": "merge", "status": "passed", "durationMs": 37800 }
  ],
  "output": {
    "videoPath": "demos/output/dashboard-tour.mp4",
    "videoDurationMs": 45000,
    "chaptersPath": "demos/output/dashboard-tour.chapters.txt",
    "resultPath": "demos/output/dashboard-tour.result.json"
  },
  "audio": { "totalSegments": 5, "totalDurationMs": 38000 }
}
```

On failure, the result includes `failedStep`, `error`, and (for validation failures) per-segment details:

```json
{
  "success": false,
  "failedStep": "validate",
  "error": "Validation failed. Fix errors before recording.",
  "steps": [
    { "step": "validate", "status": "failed", "durationMs": 5200,
      "error": "login: Timeout waiting for selector #username" }
  ],
  "validation": { "scriptName": "dashboard-tour", "allPassed": false, "segments": ["..."] }
}
```

The CLI exits with code 1 on failure, making it safe for CI pipelines.

### Machine-Readable Output (`--json`)

For CI pipelines and automation, use `--json` to get the full `PipelineResult` on stdout:

```bash
# JSON to stdout, progress to stderr
demoreel record my-demo --json

# Capture just the video path
demoreel record my-demo --json 2>/dev/null | jq -r '.output.videoPath'

# Capture the full result
result=$(demoreel record my-demo --json 2>/dev/null)
```

When `--json` is active, progress output (`[1/4] Validating...`, etc.) is redirected to stderr so stdout contains only the JSON object. The output shape is identical to the `.result.json` file.

## Silent Videos (No Narration)

Narration and subtitles are both optional. If no `ELEVENLABS_API_KEY` is set, narration is automatically disabled and demoreel produces silent videos — no error, no setup required.

You can also disable them explicitly:

```bash
# Silent video (no TTS, no subtitles)
demoreel record my-demo --no-narration --no-subtitles

# Silent video with subtitles (section titles still appear)
demoreel record my-demo --no-narration

# Narrated video without burned-in subtitles
demoreel record my-demo --no-subtitles
```

Or in `demoreel.config.ts`:

```typescript
export default defineConfig({
  narration: false,
  subtitles: false,
});
```

When narration is disabled, recording timing falls back to action-count-based pacing (2s per action, minimum 3s per segment) instead of matching audio duration.

## Voice Configuration

Default voice: Rachel (`21m00Tcm4TlvDq8ikWAM`), model: `eleven_multilingual_v2`.

```bash
# Override per-recording
demoreel record my-demo --voice <elevenlabs-voice-id>

# Change default in .env or config
ELEVENLABS_VOICE_ID=<your-preferred-voice>
```

## Multi-Language Narration

Demoreel works in any language. The default TTS model (`eleven_multilingual_v2`) supports 29 languages and detects the language automatically from your text — just write your narration in the language you want:

```markdown
## Introduksjon

> Velkommen! Her er en rask gjennomgang av dashboardet.

- Navigate to /
- Wait for page to fully load
- Pause 1 second

## Oversikt

> Toppfeltet viser nøkkeltallene dine i sanntid.

- Highlight the metrics area `[data-testid="metrics-panel"]`
- Pause 2 seconds
```

Action lines (`Navigate to`, `Click`, etc.) stay in English — they're commands, not narration. Everything the viewer sees and hears (voice, subtitles, section titles) follows whatever language you write in.

The only extra step is picking a voice that suits the language. The default (Rachel) is English-native, so you'll want to swap it for a voice from the [ElevenLabs Voice Library](https://elevenlabs.io/voice-library):

```bash
demoreel record my-demo --voice <voice-id>

# Or set a default in .env
ELEVENLABS_VOICE_ID=<voice-id>
```

This works the same way across all three tracks — demo scripts, E2E narration files, and `process-video` segments.

## Base URL Override

By default, the target URL comes from `demoreel.config.ts`, `BASE_URL` env var, or the script's `url`/`app` frontmatter. You can override it at invocation time with `--base-url`:

```bash
# Point at a staging deployment
demoreel validate my-demo --base-url https://staging.example.com
demoreel record my-demo --base-url https://staging.example.com
```

Available ElevenLabs voices: [elevenlabs.io/voice-library](https://elevenlabs.io/voice-library)

## Selectors

Demo scripts reference UI elements via Playwright selectors. Priority order:

1. `[data-testid="specific-name"]` — most stable, preferred
2. `[role="button"][aria-label="Save"]` — accessible, semantic
3. `text=Visible Text` — Playwright text selector, readable
4. `.specific-class-name` — least stable, last resort

The `/create-demo` Claude skill searches your actual codebase for real selectors
rather than inventing them.

## Claude Code Integration

Demoreel ships with [Claude Code](https://claude.ai/claude-code) skills that `demoreel init` installs into `.claude/commands/`:

- **`/create-demo`** — Interactive demo script authoring. Claude researches your actual codebase for real `data-testid` selectors, writes the `.demo.md` script and `.hooks.ts` file, then validates.
- **`/create-narration`** — Generate narration for existing E2E specs. Claude reads your Playwright tests and writes matching `.narration.md` files with correct `## heading` mappings.

These skills work in any project — they're generic and use the project's own codebase for context.

## `demoreel init` Reference

Running `npx demoreel init` in your project:

| What it does | Condition |
|---|---|
| Creates `demos/scripts/`, `demos/.cache/`, `demos/output/` | Always |
| Creates `demoreel.config.ts` | If not present |
| Adds `ELEVENLABS_API_KEY=` to `.env` | If `.env` exists and key not present (optional — narration auto-disables without it) |
| Adds cache/output to `.gitignore` | If `.gitignore` exists |
| Creates `demos/scripts/example.demo.md` | If not present |
| Installs `/create-demo` + `/create-narration` skills | If `.claude/` directory exists |
| Creates `narrations/` directory | If Playwright detected (or `--e2e` flag) |

Flags:
- `--yes` / `-y` — accept all defaults, no prompts
- `--skip-e2e` — skip E2E narration setup even if Playwright detected
- `--e2e` — force E2E narration setup even without Playwright

## Programmatic API

Demoreel can also be used as a library:

```typescript
import { parseMarkdown, runPipeline, processVideo, processRecordings } from "demoreel";
import { pace, markVideoStart, flushMarkers, buildTimings } from "demoreel/playwright";

// Track 1: Demo script pipeline — returns PipelineResult (never throws)
const result = await runPipeline("my-demo", { resolution: "1080p" });
if (result.success) {
  console.log("Output:", result.output!.videoPath);
} else {
  console.error(`Failed at ${result.failedStep}: ${result.error}`);
}

// Track 2: E2E post-processing — after DEMO_RECORD=1 test run
const e2eResult = await processRecordings({ spec: "dashboard" });
console.log(`Processed ${e2eResult.processed.length} recordings`);

// Track 3: Process existing video — add narration to any video file
const videoResult = await processVideo({
  videoPath: "recording.webm",
  segments: [
    { label: "Intro", narrationText: "Welcome to the demo.", startMs: 0, endMs: 3000 },
  ],
  outputPath: "output.mp4",
});
console.log(videoResult.success ? videoResult.output!.videoPath : videoResult.error);
```

## Contributing

1. Fork and clone
2. `npm install`
3. Make changes in `src/`
4. `npm run typecheck` — must pass with zero errors
5. `npm run build` — must succeed
6. Test with `npm run dev -- <command>`
7. Open a PR against `main`

## License

MIT
