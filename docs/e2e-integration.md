# E2E Narration Integration

Demoreel can produce polished demo videos from existing Playwright E2E test suites.
Your tests drive the browser normally; demoreel adds AI narration, subtitles, and
chapter markers in post-processing.

This document describes the full E2E integration system — the test-time helpers,
the narration file format, the marker collection system, and the post-processing pipeline.

## Overview

```
                  Author Time                     Test Time                    Post-Processing
                  ───────────                     ─────────                    ───────────────

              .narration.md                  DEMO_RECORD=1               demoreel narration process
              (narration text                npx playwright test           │
               per test)                          │                        ├─ Read .markers.json
                   │                              │                        ├─ Read .narration.md files
                   ▼                              ▼                        ├─ Generate TTS audio
              demoreel                    Tests run normally               ├─ Align audio to markers
              narration build             with pace() pauses              ├─ Generate subtitles
                   │                              │                        ├─ Generate chapters
                   ▼                              ▼                        └─ ffmpeg merge → MP4
              .timings.json              .markers.json + .webm
              (word-count →               (timing data + raw
               pause durations)            video recordings)
```

## File Relationships

```
project/
├── e2e/
│   └── specs/
│       └── dashboard.spec.ts        Playwright test file
│
├── narrations/
│   ├── dashboard.narration.md       Narration text (authored)
│   ├── .timings.json                Generated: word-count → duration map
│   └── .markers.json                Generated: video timing markers
│
├── test-results/                    Playwright video recordings (.webm)
│
└── demos/
    └── output/
        └── dashboard-loads.mp4      Final polished video
```

## Step-by-Step Workflow

### 1. Create Narration Files

Write a `.narration.md` file for each Playwright spec. Section headings (`##`) must
match test names exactly:

```markdown
---
spec: dashboard.spec.ts
specHash: a1b2c3d4e5f6...
lastUpdated: 2026-04-17
---

# Dashboard Tests

Overview of the dashboard test suite.

## dashboard loads with metrics

> The dashboard displays real-time health metrics.
> Coverage, freshness, and open issues update automatically.

## user can filter by date range

> Date filtering narrows the metrics view to a specific period.
> The chart and summary cards update immediately.
```

**Frontmatter fields**:
- `spec` — The spec file name (used to match recordings to narrations)
- `specHash` — SHA-256 hash of the spec file (for staleness detection)
- `lastUpdated` — ISO date when narration was last updated

**Section format**:
- `# Title` — Suite description (text between `#` and first `##` is the description)
- `## exact test name` — Must match the string in `test("...")` exactly
- `> Narration text` — Blockquote lines are the TTS input (joined with spaces)

### 2. Build Timing Data

```bash
npx demoreel narration build --dir narrations
```

This parses all `.narration.md` files and computes pause durations from word counts:

```
speakingMs = ceil((wordCount / WORDS_PER_SECOND) * 1000)
durationMs = max(MIN_PACE_MS, speakingMs + BUFFER_MS)

Where:
  WORDS_PER_SECOND = 2.5  (~150 words per minute, natural narration pace)
  BUFFER_MS        = 1500  (breathing room)
  MIN_PACE_MS      = 2000  (minimum pause even for short narrations)
```

**Output** (`.timings.json`):
```json
{
  "dashboard": {
    "dashboard loads with metrics": 5200,
    "user can filter by date range": 4800
  }
}
```

Indexed by spec key (filename without `.narration.md`) and test name.

### 3. Instrument Tests

Add demoreel markers to your Playwright tests:

```typescript
import { pace, markVideoStart, flushMarkers } from "demoreel/playwright";

test.describe("Dashboard", () => {
  test.beforeEach(async ({ page }, testInfo) => {
    // Record video start timestamp for this test
    await markVideoStart(page, testInfo.titlePath[0], testInfo.title);
  });

  test.afterAll(() => {
    // Write all markers to .markers.json
    flushMarkers();
  });

  test("dashboard loads with metrics", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page.locator("h1")).toContainText("Dashboard");
    await expect(page.locator("[data-testid='metrics']")).toBeVisible();

    // Pause for narration (no-op when DEMO_RECORD is not set)
    await pace(page, "dashboard loads with metrics");
  });

  test("user can filter by date range", async ({ page }) => {
    await page.goto("/dashboard");
    await page.locator("[data-testid='date-picker']").click();
    await page.locator("text=Last 7 days").click();
    await expect(page.locator("[data-testid='chart']")).toBeVisible();

    await pace(page, "user can filter by date range");
  });
});
```

### 4. Configure Playwright for Recording

Wrap your Playwright config with `demoreelRecordConfig()`:

```typescript
// playwright.config.ts
import { defineConfig } from "@playwright/test";
import { demoreelRecordConfig } from "demoreel/playwright";

export default demoreelRecordConfig(
  defineConfig({
    testDir: "./e2e",
    use: {
      baseURL: "http://localhost:3000",
    },
  })
);
```

When `DEMO_RECORD=1` is set, this modifier applies:
- `timeout`: 300,000ms (5 minutes — accommodates long pace() pauses)
- `retries`: 0 (no point retrying a recording)
- `workers`: 1 (sequential execution for clean video capture)
- `video`: "on" (always record)

When `DEMO_RECORD` is not set, the config passes through unchanged — tests run normally.

### 5. Record

```bash
DEMO_RECORD=1 npx playwright test
```

This runs tests with:
- Video recording enabled (Playwright captures `.webm` files)
- `pace()` calls actually pause (reading durations from `.timings.json`)
- `markVideoStart()` records wall-clock timestamps
- `flushMarkers()` writes `.markers.json` at the end

### 6. Post-Process

```bash
npx demoreel narration process --dir narrations
```

The post-processor reads markers, generates TTS, and runs the merge pipeline:

```
For each recording in .markers.json:

  1. Find the matching .narration.md file (by spec name)
  2. Match marker labels to narration sections
  3. Generate TTS audio for each matched section (cached)
  4. Build segment timings from marker timestamps
  5. Run merge(): video + audio + subtitles + chapters → MP4
```

## Component Reference

### `pace(page, label, options?)`

The core test-time helper. Pauses test execution during recording mode to create
windows for narration audio.

```typescript
async function pace(
  page: Page,
  label: string,
  options?: {
    specKey?: string;        // Spec name for timing lookup
    timingsPath?: string;    // Path to .timings.json
  }
): Promise<void>
```

**Behavior**:
- When `DEMO_RECORD !== "1"`: Returns immediately (no-op). Tests run at full speed.
- When `DEMO_RECORD === "1"`:
  1. Load `.timings.json` (cached after first call)
  2. Look up duration for this label:
     - If `specKey` provided: look up `timings[specKey][label]`
     - Otherwise: scan all specs for first match
  3. Fallback: 3000ms if label not found
  4. Wait for the computed duration
  5. Record a marker via `addMarker(label, startMs, durationMs)`

**Placement**: Call `pace()` after assertions, when the screen shows the state you want
narrated. The pause creates a window where the narration audio will play in the final video.

### `markVideoStart(page, specFile, testTitle)`

Records the start of a video-recorded test.

```typescript
async function markVideoStart(
  page: Page,
  specFile: string,
  testTitle: string
): Promise<void>
```

Call in `beforeEach`. Creates a new `TestRecording` entry with:
- Wall-clock timestamp (`Date.now()`)
- Spec file identifier
- Test title
- Empty markers array (populated by subsequent `pace()` calls)

Attempts to capture the Playwright video path (may not be available yet — see
`updateVideoPath()`).

### `updateVideoPath(page)`

Captures the Playwright video path after recording is complete.

```typescript
async function updateVideoPath(page: Page): Promise<void>
```

Call in `afterEach`. Playwright may not have the video path ready when `markVideoStart()`
runs (the video file is finalized when the context closes). This function updates the
last recording entry with the actual path.

### `flushMarkers(outputDir?)`

Writes all collected markers to disk.

```typescript
function flushMarkers(outputDir?: string): void
```

Call in `afterAll` or `globalTeardown`. Writes a `MarkersFile` to
`narrations/.markers.json` (or the specified output directory).

**Output format** (`.markers.json`):
```json
{
  "createdAt": "2026-04-17T10:00:00.000Z",
  "recordings": [
    {
      "specFile": "Dashboard",
      "testTitle": "dashboard loads with metrics",
      "videoStartMs": 1713351600000,
      "videoPath": "test-results/dashboard-loads/video.webm",
      "markers": [
        {
          "label": "dashboard loads with metrics",
          "timestampMs": 1713351602500,
          "durationMs": 5200
        }
      ]
    }
  ]
}
```

### `buildTimings(narrationsDir, outputPath?, options?)`

Generates timing data from narration word counts.

```typescript
function buildTimings(
  narrationsDir: string,
  outputPath?: string,
  options?: { quiet?: boolean }
): Record<string, Record<string, number>>
```

Parses all `.narration.md` files in the directory, computes pause duration per section
based on word count, and optionally writes to a JSON file.

### `checkNarrations(narrationsDir, specsDir, options?)`

Detects stale narrations by comparing spec file hashes.

```typescript
function checkNarrations(
  narrationsDir: string,
  specsDir: string,
  options?: { quiet?: boolean }
): CheckResult

interface CheckResult {
  stale: string[];      // Narrations with changed specs
  missing: string[];    // Specs without narrations
  upToDate: string[];   // Fresh narrations
  total: number;        // Total spec count
}
```

Compares the `specHash` in each narration's frontmatter against the current SHA-256
hash of the spec file. If the spec has changed, the narration is flagged as stale.

### `updateHashes(narrationsDir, specsDir, options?)`

Updates `specHash` and `lastUpdated` in narration frontmatter.

```typescript
function updateHashes(
  narrationsDir: string,
  specsDir: string,
  options?: { quiet?: boolean }
): { updated: string[]; unchanged: string[] }
```

Recalculates SHA-256 hashes for all spec files and updates the corresponding
narration files' frontmatter in place.

### `demoreelRecordConfig(baseConfig, options?)`

Wraps a Playwright config for recording mode.

```typescript
function demoreelRecordConfig(
  baseConfig: PlaywrightTestConfig,
  options?: { timeout?: number }
): PlaywrightTestConfig
```

When `DEMO_RECORD=1`: Overrides timeout, retries, workers, and video settings.
Otherwise: Returns the base config unchanged.

### `parseNarrationFile(filePath)` / `parseAllNarrations(dir)`

Parse `.narration.md` files into structured objects.

```typescript
function parseNarrationFile(filePath: string): ParsedNarration

interface ParsedNarration {
  specFile: string;              // From frontmatter
  title: string;                 // From # heading
  description: string;           // Text between # and first ##
  sections: NarrationSection[];
}

interface NarrationSection {
  label: string;          // ## heading text
  narrationText: string;  // Joined blockquote text
}
```

## Post-Processing Pipeline Detail

The `processRecordings()` function orchestrates the E2E post-processing:

```
processRecordings(options)
  │
  ├─ Read .markers.json
  │    └─ Contains: recordings[] with videoPath, markers[], timestamps
  │
  ├─ Parse all .narration.md files
  │    └─ Contains: sections[] with labels + narration text
  │
  ├─ Load demoreel config (for TTS settings, paths)
  │
  └─ For each recording:
       │
       ├─ Validate: videoPath exists and file is found
       ├─ Validate: recording has markers
       │
       ├─ Match markers to narration sections:
       │    For each marker.label:
       │      1. Search narration for matching specFile first
       │      2. Search all narrations if not found
       │      └─ Collect { marker, narrationText } pairs
       │
       ├─ Generate TTS audio:
       │    generateTtsSegments(matched narration texts, config)
       │    └─ Uses same content-addressed cache as demo scripts
       │
       ├─ Build segment timings:
       │    For each marker:
       │      startMs = marker.timestampMs - videoStartMs
       │      endMs   = startMs + marker.durationMs
       │
       ├─ Create Script adapter:
       │    Wraps markers as Script segments for merge()
       │
       └─ Run merge():
            merge(videoPath, audioSegments, timings, videoStartMs, outputPath, config, script)
            └─ Same ffmpeg pipeline as demo scripts:
               subtitles + audio delay + chapter metadata → MP4
```

## Staleness Detection Flow

```
spec file changed?
       │
       ├── YES → sha256(spec) ≠ specHash in narration frontmatter
       │         → checkNarrations() reports "stale"
       │         → Developer reviews and updates narration
       │         → demoreel narration check --update (rewrites specHash)
       │
       └── NO  → sha256(spec) === specHash
                → checkNarrations() reports "up-to-date"
                → No action needed
```

This prevents narrations from drifting out of sync with the tests they describe.
The `specHash` acts as a content-based dirty flag.

## Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `DEMO_RECORD` | unset | When `"1"`, enables pace() pauses and recording config overrides |
| `ELEVENLABS_API_KEY` | — | Required for TTS in post-processing |

## Timing Constants

| Constant | Value | Purpose |
|---|---|---|
| `WORDS_PER_SECOND` | 2.5 | ~150 wpm narration speed for duration estimation |
| `BUFFER_MS` | 1500 | Extra padding per section in timing calculation |
| `MIN_PACE_MS` | 2000 | Minimum pause duration even for short narrations |
| `DEFAULT_PACE_MS` | 3000 | Fallback when label not found in timings |

## Integration Diagram

```
┌─────────────────────────────────────────────────────────────────────┐
│                     Normal Test Run                                  │
│                    (DEMO_RECORD unset)                               │
│                                                                      │
│   pace() → no-op                                                     │
│   markVideoStart() → no-op                                           │
│   flushMarkers() → no-op                                             │
│   demoreelRecordConfig() → passthrough                               │
│                                                                      │
│   Tests run at full speed, no side effects                           │
└─────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────┐
│                    Recording Test Run                                 │
│                    (DEMO_RECORD=1)                                    │
│                                                                      │
│   demoreelRecordConfig() → timeout=300s, workers=1, video=on         │
│   markVideoStart() → records wall-clock start per test               │
│   pace() → reads .timings.json, pauses, records markers              │
│   flushMarkers() → writes .markers.json                              │
│                                                                      │
│   Tests run slowly (pace pauses), produce video + timing data        │
└─────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────┐
│                      Post-Processing                                 │
│                  (demoreel narration process)                         │
│                                                                      │
│   .markers.json + .narration.md → TTS → merge → polished MP4        │
│                                                                      │
│   Same pipeline as demo scripts (shared TTS cache + ffmpeg merge)    │
└─────────────────────────────────────────────────────────────────────┘
```
