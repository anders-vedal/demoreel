# Architecture Overview

Demoreel is a CLI tool and library that turns markdown scripts (`.demo.md`) into
production-quality demo videos with AI narration, subtitles, and chapter markers.

This document describes the full system architecture, the major subsystems, and the
design decisions behind them.

## System Diagram

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              demoreel CLI                                   │
│                         (Commander, src/cli.ts)                             │
│                                                                             │
│  init  create  validate  narrate  record  list  clean  narration {build|   │
│                                                         check|process}     │
└────────┬────────────────────────────────────────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                         Configuration Layer                                 │
│                          (src/config.ts)                                    │
│                                                                             │
│   CLI flags  ───►  demoreel.config.ts  ───►  .env  ───►  Defaults          │
│   (highest)                                                (lowest)         │
└────────┬────────────────────────────────────────────────────────────────────┘
         │
    ┌────┴────────────────────────┐
    │                             │
    ▼                             ▼
┌──────────────┐     ┌──────────────────────────────────────────────────────┐
│    Parser    │     │              4-Step Pipeline                         │
│  (src/parser)│     │           (src/pipeline/)                            │
│              │     │                                                      │
│ .demo.md ──► │     │  ┌──────────┐  ┌────────┐  ┌────────┐  ┌────────┐  │
│   Script     │────►│  │ Validate │─►│Narrate │─►│ Record │─►│ Merge  │  │
│   object     │     │  └──────────┘  └────────┘  └────────┘  └────────┘  │
│              │     │                                                      │
└──────────────┘     └──────────────────────────────────────────────────────┘
                              │             │             │
                              ▼             ▼             ▼
                     ┌──────────────┐ ┌──────────┐ ┌──────────────┐
                     │  Playwright  │ │ElevenLabs│ │    ffmpeg     │
                     │  (browser)   │ │  (TTS)   │ │  (compose)   │
                     └──────────────┘ └──────────┘ └──────────────┘
```

## Three Product Tracks

Demoreel has three distinct usage tracks that all converge on the same narrate→merge backend:

```
Track 1: Demo Scripts (.demo.md)     Track 2: E2E Narration         Track 3: Existing Video
─────────────────────────────────   ───────────────────────────    ─────────────────────────────
Author writes .demo.md file         Author writes .narration.md    Pre-recorded video from
  with narration + actions            alongside Playwright spec      any source (CI, screen cap)

demoreel record <script>            DEMO_RECORD=1 npx playwright   demoreel process-video
  ↓                                   test                           --video recording.webm
  validate → narrate →                ↓                              --playwright-report results.json
    record → merge                  Tests run + record + markers     (or --segments segments.json)
  ↓                                   ↓                              ↓
  Polished MP4                      demoreel narration process     Auto-segment → TTS → merge
                                      ↓                              ↓
                                    TTS + merge → Polished MP4     Polished MP4
```

**Track 1** is self-contained — demoreel controls the browser via its own action DSL.

**Track 2** integrates with an existing Playwright test suite — the tests drive the browser,
demoreel adds narration, subtitles, and chapters in post-processing. The `demoreel/playwright`
subpath export provides lightweight test-time helpers (`pace()`, `markVideoStart()`, etc.)
that record timing markers without affecting test behavior in normal (non-recording) mode.

**Track 3** accepts a pre-recorded video and adds narration, subtitles, and chapters without
any Playwright involvement at runtime. Segments can be defined manually (`--segments` JSON
with explicit timing) or auto-generated from a Playwright JSON reporter output
(`--playwright-report`), which extracts `test.step()` timing and matches step titles to
narration text. The Playwright report approach bridges the gap between "one blob narration
over the whole video" and "precisely timed segments per action" without requiring `pace()`
markers in tests.

All three tracks share:
- The TTS engine (`src/pipeline/tts.ts`) with content-addressed caching
- The merge step (`src/pipeline/merge.ts`) with ffmpeg filter assembly
- The subtitle generator (`src/pipeline/subtitles.ts`)
- The chapter generator (`src/pipeline/chapters.ts`)

## Package Exports

The npm package has two subpath exports, deliberately split by dependency weight:

```
package.json "exports":

"."  ──────────► dist/index.js     Full API: parser, pipeline, config, scaffold
                                   Pulls in: ffmpeg, elevenlabs, gray-matter, etc.

"./playwright" ► dist/e2e/index.js Lightweight test-time helpers only
                                   Pulls in: nothing heavy (Playwright is a peer dep)
```

This split means a project importing `demoreel/playwright` in its test files doesn't
pull ffmpeg or ElevenLabs into its test dependency tree. The heavy processing imports
(`processRecordings`) are in the main `"."` export and only needed at post-processing time.

## Module Map

```
src/
├── cli.ts                  Commander CLI entry point (12 commands)
├── config.ts               Config loading with cascading precedence
├── init.ts                 Project scaffolding (demoreel init)
├── scaffold.ts             Demo script scaffolding (demoreel create)
├── types.ts                All TypeScript interfaces
├── index.ts                Main export barrel
│
├── parser/
│   ├── markdown.ts         .demo.md → Script object
│   └── actions.ts          Action DSL → ActionStep objects
│
├── pipeline/
│   ├── pipeline.ts             4-step orchestrator (runPipeline)
│   ├── tts.ts                  TTS engine with content-addressed cache
│   ├── validate.ts             Headless Playwright dry-run
│   ├── narrate.ts              Thin wrapper mapping Script → TTS inputs
│   ├── record.ts               Two-phase Playwright recording
│   ├── merge.ts                ffmpeg filter_complex assembly
│   ├── subtitles.ts            ASS subtitle generation
│   ├── chapters.ts             FFMETADATA1 + YouTube chapters
│   └── playwright-report.ts    Playwright JSON report → VideoSegmentInput[]
│
├── playwright/
│   ├── browser.ts          Chromium launch, context management
│   └── actions.ts          Action dispatcher + visual effects
│
└── e2e/
    ├── index.ts            Subpath export barrel (demoreel/playwright)
    ├── pace.ts             pace() — recording-mode pauses with timing lookup
    ├── markers.ts          Marker collection for video timing
    ├── parse-narration.ts  .narration.md parser
    ├── process.ts          Post-processing orchestrator
    ├── build-timings.ts    Word-count → duration estimation
    ├── check-narrations.ts specHash staleness detection
    └── record-config.ts    Playwright config modifier for recording mode
```

## Key Design Decisions

### Markdown as Single Source of Truth

Everything about a demo — narration text, browser actions, chapter structure, pacing —
lives in one `.demo.md` file. There's no external timeline editor, no separate audio
script, no action sequence file. This eliminates sync bugs between media and automation.

The markdown format was chosen because:
- It's human-readable and diffable in PRs
- YAML frontmatter (via `gray-matter`) provides typed metadata
- Blockquotes (`>`) naturally represent narration
- List items (`-`) naturally represent sequential actions
- Headings (`##`) naturally represent chapters/sections

### ElevenLabs Only (No TTS Provider Abstraction)

There's deliberately no `TTSProvider` interface. ElevenLabs is the only supported TTS
provider. Adding a provider abstraction would mean:
- Testing the abstraction
- Handling different audio formats and quality levels
- Managing provider-specific voice IDs
- Normalizing output for consistent subtitle timing

The simpler code path (one provider, one format) is worth the lock-in trade-off for
a tool focused on production quality. A provider abstraction can be added later without
breaking the public API — `generateTtsSegments()` already takes opaque voice/model IDs.

### Narration Is Optional

The tool works without an ElevenLabs API key. Narration auto-disables when no key is
configured, producing silent videos with action-count-based timing. This means:
- Zero-cost evaluation: `demoreel record my-demo --no-narration` requires no API keys
- CI environments don't need TTS credentials for validation-only runs
- The recording timing system has two modes: audio-synced and fallback

### Playwright as a Library, Not a Test Runner

Demoreel uses Playwright's `chromium.launch()` and `page.goto()` directly — it never
touches `playwright.config.ts`, test fixtures, or the test runner. This means:
- No conflict with existing E2E setups in consuming projects
- No test framework coupling
- The `@playwright/test` peer dependency is optional

### Content-Addressed Audio Caching

TTS audio is cached by `sha256(text + voiceId + modelId)`. This means:
- Editing one segment's narration only regenerates that one MP3
- Changing voice/model regenerates all (different hash)
- Re-recording video uses cached audio (zero API calls)
- Cache is shareable across machines (content-addressed, not path-dependent)

### Two-Context Recording Pattern

Playwright route interceptions (mock data, auth bypass) are registered on a
`BrowserContext` and don't persist across contexts. But video recording must start
on a clean context. The solution is a two-phase approach detailed in
[Pipeline Architecture](./pipeline.md#two-context-recording-pattern).

### Structured Results

Every pipeline run writes a `.result.json` file — on both success and failure. This
enables CI integration (exit code 1 on failure) and post-processing automation (parse
the result to extract video path, duration, error details). The `--json` flag outputs
the same structure to stdout.

## Data Flow Through the System

```
User creates:                              Demoreel produces:
─────────────                              ──────────────────

.demo.md ──┐
            ├── parseMarkdown() ──► Script object
.hooks.ts ─┘                           │
                                        │
                              ┌─────────┴──────────────────────────┐
                              │                                     │
                    ┌─────────┴──────────┐              ┌──────────┴─────────┐
                    │   Setup Segments   │              │  Content Segments  │
                    │   (isSetup: true)  │              │  (isSetup: false)  │
                    └─────────┬──────────┘              └──────────┬─────────┘
                              │                                     │
                              │                            ┌────────┼────────┐
                              │                            │        │        │
                              ▼                            ▼        ▼        ▼
                        storageState               TTS audio   Actions   Headings
                        (cookies,                  (.mp3s)     (clicks,  (chapters)
                         localStorage)                          etc.)
                              │                            │        │        │
                              │                            ▼        ▼        │
                              │                     ┌──────────────────┐     │
                              └────────────────────►│   Video (.webm)  │     │
                                                    │   via Playwright │     │
                                                    └────────┬─────────┘     │
                                                             │               │
                                                    ┌────────┼───────────────┤
                                                    │        │               │
                                                    ▼        ▼               ▼
                                              ┌──────────────────────────────────┐
                                              │     ffmpeg filter_complex        │
                                              │                                  │
                                              │  video + audio + subtitles +     │
                                              │  chapter metadata                │
                                              └──────────────┬───────────────────┘
                                                             │
                                                    ┌────────┼────────┐
                                                    │        │        │
                                                    ▼        ▼        ▼
                                              .mp4      .chapters   .result
                                              (final     .txt       .json
                                              video)    (YouTube)   (metadata)
```

## External Dependencies

| Dependency | Role | Required? |
|---|---|---|
| **Playwright** (`@playwright/test`) | Browser automation, video recording | Yes (peer dep) |
| **ElevenLabs** (`elevenlabs`) | Text-to-speech API | No (narration auto-disables) |
| **ffmpeg** (system binary) | Video/audio composition | Only for merge step |
| **gray-matter** | YAML frontmatter parsing | Yes |
| **music-metadata** | MP3 duration measurement | Yes |
| **fluent-ffmpeg** | ffmpeg Node.js wrapper | Yes |
| **Commander** | CLI argument parsing | Yes |
| **dotenv** | .env file loading | Yes |

## Build System

```
tsup.config.ts defines 3 entry points:

  src/index.ts ──────► dist/index.js + dist/index.d.ts      (main export)
  src/cli.ts ────────► dist/cli.js + dist/cli.d.ts          (CLI binary)
  src/e2e/index.ts ──► dist/e2e/index.js + dist/e2e/index.d.ts  (playwright export)

  Format: ESM only
  Target: Node 18
  DTS:    Yes (TypeScript declarations)
  Source maps: Yes
```

The CLI is registered as `bin.demoreel` in `package.json`, pointing to `dist/cli.js`.
