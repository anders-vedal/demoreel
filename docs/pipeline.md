# Pipeline Architecture

The demoreel pipeline transforms a parsed `Script` object into a polished MP4 video
through four sequential steps. This document describes each step in detail, including
timing calculations, the two-context recording pattern, and the ffmpeg filter assembly.

## Pipeline Overview

```
                              runPipeline()
                            (pipeline.ts)
                                  │
           ┌──────────────────────┼──────────────────────┐
           │                      │                      │
           ▼                      ▼                      │
    ┌─────────────┐      ┌──────────────┐                │
    │ loadConfig  │      │parseMarkdown │                │
    │ (async)     │      │ .demo.md →   │                │
    │             │      │ Script       │                │
    └──────┬──────┘      └──────┬───────┘                │
           │                    │                         │
           └────────┬───────────┘                         │
                    │                                     │
                    ▼                                     │
    ┌───────────────────────────┐                         │
    │   Step 1: validate()      │   Headless dry-run     │
    │   Can break the pipeline  │   No API calls         │
    │   on failure              │   No video recording   │
    └───────────┬───────────────┘                         │
                │ (if all passed)                         │
                ▼                                         │
    ┌───────────────────────────┐                         │
    │   Step 2: narrate()       │   ElevenLabs TTS       │
    │   Skipped if narration    │   Content-addressed    │
    │   is disabled             │   cache                │
    └───────────┬───────────────┘                         │
                │ AudioSegment[]                          │
                ▼                                         │
    ┌───────────────────────────┐                         │
    │   Step 3: record()        │   Playwright video     │
    │   Two-phase pattern       │   .webm output         │
    │   Setup → Content         │   Timing markers       │
    └───────────┬───────────────┘                         │
                │ RecordingResult                          │
                ▼                                         │
    ┌───────────────────────────┐                         │
    │   Step 4: merge()         │   ffmpeg assembly      │
    │   filter_complex          │   .mp4 + .chapters.txt │
    │   subtitles + chapters    │   + .result.json       │
    └───────────┬───────────────┘                         │
                │                                         │
                ▼                                         │
         PipelineResult ◄─────────────────────────────────┘
         (always returned,       .result.json written
          never throws)          on both success & failure
```

## Step 1: Validate

**Purpose**: Catch broken selectors, missing routes, and action errors before spending
time on TTS and recording. Zero API calls, zero cost.

**How it works**:

1. Launch headless Chromium (no video recording)
2. Navigate to the resolved base URL
3. Load hooks from the script's `.hooks.ts` file (if it exists)
4. Execute every action in every segment sequentially
5. Record pass/fail per segment

```
validate(script, config) → ValidationResult
                              │
                              ├─ scriptName: string
                              ├─ allPassed: boolean
                              └─ segments: SegmentResult[]
                                   ├─ segmentId: string
                                   ├─ status: "pass" | "fail"
                                   ├─ error?: string
                                   └─ failedAction?: string (raw text)
```

If any segment fails, the pipeline stops — narrate, record, and merge are not attempted.
The failure details are captured in `PipelineResult.validation`.

**CLI output** (`printValidationReport()`):
```
Validating: dashboard-tour (5 segments)

  ✓ intro: passed
  ✓ overview: passed
  ✗ detail: failed
    → Timeout waiting for selector [data-testid="missing-element"]
  ✓ metrics: passed
  ✓ wrap-up: passed

Result: 4/5 segments passed
```

## Step 2: Narrate

**Purpose**: Generate spoken audio for each content segment's narration text.

**How it works**:

1. Filter out setup segments (no narration)
2. Map each content segment to a `TtsInput`: `{ id: segmentId, text: narrationText }`
3. Call `generateTtsSegments()` (the shared TTS engine)

**Skipped when**: `config.narration === false` (auto-disabled without API key, or `--no-narration`)

Returns `AudioSegment[]` (empty array when skipped).

### TTS Engine Detail (`tts.ts`)

The TTS engine implements content-addressed caching with ElevenLabs:

```
For each segment:

  hash = sha256(text + "|" + voiceId + "|" + modelId)
                      │
              ┌───────┴───────┐
              │               │
         Cache hit?      Cache miss
              │               │
              ▼               ▼
    Return cached        ElevenLabs API call
    AudioSegment         textToSpeech.convert()
                              │
                              ▼
                         Write .mp3 to
                         .cache/audio/<hash>.mp3
                              │
                              ▼
                         Parse MP3 duration
                         (music-metadata)
                              │
                              ▼
                         Update audio-index.json
                              │
                              ▼
                         Return AudioSegment
```

**Cache structure**:
```
demos/.cache/
├── audio-index.json          Index: hash → {text, voiceId, modelId, durationMs, path, createdAt}
└── audio/
    ├── a1b2c3d4e5...mp3      Content-addressed MP3 files
    ├── f6g7h8i9j0...mp3
    └── ...
```

**ElevenLabs API call**:
```typescript
const client = new ElevenLabsClient({ apiKey });
const stream = await client.textToSpeech.convert(voiceId, {
  text,
  model_id: modelId,
  output_format: "mp3_44100_128",  // 44.1kHz, 128kbps
});
```

The stream is collected into a `Uint8Array`, written to disk, then parsed for duration.

**Why content-addressing**: The hash includes the voice ID and model ID, so changing
voices regenerates all audio. But editing one segment's text only regenerates that one
MP3. Re-recording video (step 3) uses cached audio with zero API calls.

## Step 3: Record

**Purpose**: Record a browser session as video, synchronized to audio timing.

This is the most complex step due to the **two-context recording pattern**.

### Two-Context Recording Pattern

```
Problem:
  Playwright route interceptions (page.route()) are registered on a BrowserContext.
  Video recording starts when a context is created with recordVideo: true.
  Setup actions (login, mock data) must run BEFORE recording starts.
  But route interceptions don't survive context destruction.

Solution:
  Phase 1: Setup context (no recording) → execute setup → capture storageState
  Phase 2: Recording context (with video) → restore state → re-apply hooks → record

┌──────────────────────────────────────────────────────────────────┐
│  Phase 1: Setup Context                                          │
│  ┌─────────────────────────────────────────────────────────────┐ │
│  │  recordVideo: false                                         │ │
│  │                                                             │ │
│  │  1. Navigate to baseUrl                                     │ │
│  │  2. Wait for network idle                                   │ │
│  │  3. Execute all setup segment actions:                      │ │
│  │     - Run hook setup-mock-data (registers page.route)       │ │
│  │     - Run hook setup-auth (sets cookies)                    │ │
│  │     - Navigate to /login                                    │ │
│  │     - Type "admin" into username                            │ │
│  │     - etc.                                                  │ │
│  │  4. Capture storageState() → { cookies, localStorage }     │ │
│  │  5. Close context (route interceptions are lost)            │ │
│  └─────────────────────────────────────────────────────────────┘ │
│                           │                                      │
│                   storageState + setupHookNames                   │
│                           │                                      │
│                           ▼                                      │
│  Phase 2: Recording Context                                      │
│  ┌─────────────────────────────────────────────────────────────┐ │
│  │  recordVideo: true, storageState: <from Phase 1>            │ │
│  │                                                             │ │
│  │  1. Navigate to baseUrl (with restored cookies/storage)     │ │
│  │  2. Re-apply setup hooks on new page:                       │ │
│  │     reapplyHooks(page, hooks, setupHookNames)               │ │
│  │     (This re-registers page.route() interceptions)          │ │
│  │  3. Navigate again (now with route handlers active)         │ │
│  │  4. recordingStartMs = Date.now()                           │ │
│  │  5. For each content segment:                               │ │
│  │     a. Wait 500ms (PAUSE_BEFORE_MS — visual breathing room)│ │
│  │     b. Execute all actions in segment                       │ │
│  │     c. Pad remaining time to match audio duration           │ │
│  │     d. Record segment timing (startMs, endMs)               │ │
│  │  6. Close context → extract .webm video path                │ │
│  └─────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────┘
```

**Why two phases?**: Playwright's `context.storageState()` captures cookies and
localStorage, which persist across contexts. But `page.route()` interceptions
are tied to the specific `BrowserContext` instance. When the setup context is
closed, the route handlers are lost. `reapplyHooks()` re-registers them on
the new recording context by calling the same hook functions again.

**Helper functions**:
- `getSetupHookNames(script)`: Extracts hook names from setup segments' `run_hook` actions
- `reapplyHooks(page, hooks, hookNames)`: Calls each named hook function on the new page

### Segment Timing Calculation

Each content segment's recording duration is calculated to match its audio:

```
WITH audio:
  targetDuration = audio.durationMs + PAUSE_BEFORE_MS(500) + PAUSE_AFTER_MS(800)

WITHOUT audio (fallback):
  targetDuration = max(actions.length × 2000ms, 3000ms)

Recording timeline per segment:
  ├─ 500ms pre-pause ─┤─ actions execute ─┤─ remaining padding ─┤
  │  PAUSE_BEFORE_MS   │  (variable)       │  fills to target    │
  │                     │                   │  duration           │
  start ────────────────────────────────────────────────────── end
```

The `remaining padding` ensures the video for each segment is exactly as long as
the audio (plus margins), even if actions complete faster than the narration.

### Output

```typescript
RecordingResult {
  videoPath: string          // Path to .webm file (Playwright output)
  recordingStartMs: number   // Wall-clock timestamp when Phase 2 started
  segments: SegmentTiming[]  // Per-segment start/end timestamps
}
```

Playwright outputs video as `.webm` (VP8). The merge step converts to `.mp4` (H.264).

## Step 4: Merge

**Purpose**: Compose the final video with audio, subtitles, and chapter metadata using ffmpeg.

### FFmpeg Filter Assembly

The merge step builds an ffmpeg `filter_complex` that processes multiple inputs:

```
Input 0:  Video (.webm from Playwright)
Input 1:  Audio segment 1 (.mp3)
Input 2:  Audio segment 2 (.mp3)
  ...
Input N:  Audio segment N (.mp3)
Input N+1: FFMETADATA1 (chapter metadata)

filter_complex:

  ┌──────────────────────────────────────────────────────────┐
  │                                                          │
  │  [0:v] ──► ass='subtitles.ass' ──► [vsub]              │
  │                (burn-in subtitles, if enabled)           │
  │                                                          │
  │  [1] ──► adelay=1200|1200 ──► [a0]                     │
  │  [2] ──► adelay=8500|8500 ──► [a1]                     │
  │  [3] ──► adelay=16000|16000 ──► [a2]                   │
  │  ...                                                     │
  │                                                          │
  │  [a0][a1][a2]... ──► amix=inputs=N:normalize=0 ──► [aout]│
  │                                                          │
  └──────────────────────────────────────────────────────────┘

Output mapping:
  -map [vsub]           (video with subtitles)
  -map [aout]           (mixed audio)
  -map_metadata N+1     (chapter metadata)

Encoding:
  -c:v libx264          (H.264 video)
  -c:a aac              (AAC audio)
  -pix_fmt yuv420p      (standard color format)
  -shortest             (trim to shortest stream)
```

### Audio Delay Calculation

Each audio segment is delayed to match its corresponding video segment:

```
delayMs = (segmentTiming.startMs - recordingStartMs) + PAUSE_BEFORE_MS

Where:
  segmentTiming.startMs  = wall-clock time when segment recording started
  recordingStartMs       = wall-clock time when Phase 2 started
  PAUSE_BEFORE_MS        = 500ms (so audio starts after the visual pre-pause)
```

The `adelay` filter shifts each audio track by `delayMs` milliseconds (applied to
both stereo channels: `adelay=delayMs|delayMs`).

The `amix` filter with `normalize=0` combines all delayed audio tracks without
volume normalization (preserving the original ElevenLabs output levels).

### No-Audio Path

When narration is disabled, the merge step is simpler:

```
Input 0:  Video (.webm)
Input 1:  FFMETADATA1 (chapters)

  [0:v] ──► ass='subtitles.ass' ──► output  (if subtitles enabled)
  OR
  [0:v] ──► output                           (if subtitles disabled)

  -map_metadata 1
  -c:v libx264
  -pix_fmt yuv420p
```

No `amix`, no `adelay`, no audio codec. Just video re-encoding with optional subtitles.

### Subtitle Generation (ASS Format)

The subtitle system generates two types of overlays per segment:

```
Section Title (Layer 1):
  ┌────────────────────────────────────────────────────┐
  │  Style: SectionTitle — 52pt Arial, white, centered │
  │  Duration: 2.8 seconds                             │
  │  Fade: 400ms in, 400ms out                         │
  │  Starts at: video segment offset                   │
  └────────────────────────────────────────────────────┘

Narration Subtitles (Layer 0):
  ┌────────────────────────────────────────────────────┐
  │  Style: Subtitle — 38pt Arial, white, 2.5pt outline│
  │  Narration text split into readable chunks         │
  │  Timing: proportional to word count within audio   │
  │  Starts at: video offset + 500ms (post pre-pause)  │
  └────────────────────────────────────────────────────┘
```

**Subtitle text splitting algorithm**:
1. Split narration on sentence boundaries (`.`, `!`, `?` followed by space)
2. Accumulate sentences until a chunk would exceed 80 characters
3. If a chunk exceeds 100 characters, split on the last comma near midpoint
4. Each chunk gets a proportional share of the audio duration based on word count

### Chapter Metadata

Two chapter formats are generated:

**FFMETADATA1** (embedded in MP4 container):
```
;FFMETADATA1

[CHAPTER]
TIMEBASE=1/1000
START=0
END=5000
title=Intro

[CHAPTER]
TIMEBASE=1/1000
START=5000
END=12000
title=Overview
```

**YouTube chapters** (`.chapters.txt` for video description):
```
Walk through the main dashboard

Chapters:
0:00 Intro
0:05 Overview
0:12 Detail
0:20 Wrap Up
```

Chapter timings are derived from `SegmentTiming` (wall-clock timestamps relative to
`recordingStartMs`).

## Result Structure

Every pipeline run writes a `.result.json` — on both success and failure:

```
PipelineResult {
  success: boolean
  scriptName: string
  startedAt: ISO8601
  completedAt: ISO8601
  totalDurationMs: number

  // Per-step tracking
  steps: StepResult[]
    step: "validate" | "narrate" | "record" | "merge"
    status: "passed" | "skipped" | "failed"
    durationMs: number
    error?: string

  // Failure details
  failedStep?: "validate" | "narrate" | "record" | "merge"
  error?: string

  // Validation details (always present if validate ran)
  validation?: ValidationResult

  // Audio stats (present if narrate ran)
  audio?: {
    totalSegments: number
    totalDurationMs: number
  }

  // Output paths (present on success)
  output?: {
    videoPath: string
    videoDurationMs: number
    chaptersPath: string
    resultPath: string
  }
}
```

The result is written after each step completes (incrementally updated), so even
if the pipeline crashes mid-step, the last-written result reflects progress up to
that point.

## Pipeline Timing Diagram

```
Time ─────────────────────────────────────────────────────────────────►

Step 1: Validate
├── Launch headless browser
├── Execute all actions (setup + content)
├── Report pass/fail
└── Close browser
     │
     ▼
Step 2: Narrate
├── For each content segment:
│   ├── Compute hash
│   ├── Check cache
│   └── API call (if miss) ─── costs money
└── Return AudioSegment[]
     │
     ▼
Step 3: Record
├── Phase 1 (setup, no video)
│   ├── Execute setup actions
│   └── Capture storageState
├── Phase 2 (content, video ON)
│   ├── Restore state + re-apply hooks
│   └── For each content segment:
│       ├── 500ms pre-pause
│       ├── Execute actions
│       └── Pad to audio duration + 800ms
└── Close context → .webm
     │
     ▼
Step 4: Merge
├── Generate ASS subtitles
├── Generate FFMETADATA1 + YouTube chapters
├── Build filter_complex
└── Run ffmpeg → .mp4
     │
     ▼
Write .result.json + return PipelineResult
```
