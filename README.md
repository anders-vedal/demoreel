# demoreel

Turn markdown scripts into production-quality demo videos with AI narration.

Write your demo as a `.demo.md` file with narration text and browser actions. Demoreel generates spoken audio (ElevenLabs), records the browser (Playwright), burns in subtitles and chapter markers, and outputs a polished MP4.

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
| `--voice <id>` | narrate, record | Override ElevenLabs voice |
| `--resolution <res>` | record | `1080p` (default) or `4k` |
| `--output <path>` | record | Custom output file path |
| `--no-narration` | record | Skip TTS — produce silent video |
| `--no-subtitles` | record | Skip subtitle burn-in |
| `--browser-visible` | record | Show the browser during recording |
| `--skip-validate` | record | Skip the validation step |
| `--json` | record | Output `PipelineResult` JSON to stdout (progress goes to stderr) |
| `--no-cache` | narrate, record | Force-regenerate all audio |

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

Output: `demos/output/<name>.mp4` + `<name>.chapters.txt` + `<name>.result.json`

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
import { parseMarkdown, runPipeline, processRecordings } from "demoreel";
import { pace, markVideoStart, flushMarkers, buildTimings } from "demoreel/playwright";

// Demo script pipeline — returns PipelineResult (never throws)
const result = await runPipeline("my-demo", { resolution: "1080p" });
if (result.success) {
  console.log("Output:", result.output!.videoPath);
} else {
  console.error(`Failed at ${result.failedStep}: ${result.error}`);
}

// E2E post-processing — after DEMO_RECORD=1 test run
const e2eResult = await processRecordings({ spec: "dashboard" });
console.log(`Processed ${e2eResult.processed.length} recordings`);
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
