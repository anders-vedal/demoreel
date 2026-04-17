# CLAUDE.md — demoreel

Open-source CLI tool that turns markdown scripts into production-quality demo videos
with AI narration (ElevenLabs TTS + Playwright recording + ffmpeg assembly).

Published as `demoreel` on npm. MIT license. Repo: `anders-vedal/demoreel`.

## Repository Structure

```
demoreel/
├── src/
│   ├── cli.ts              # Commander CLI — 14 commands (init, create, validate, narrate, record, process-video, process-batch, list, clean, narration build/check/process). --base-url flag on validate/narrate/record.
│   ├── config.ts           # Config loading: CLI flags > demoreel.config.ts > .env > defaults. Walks up from cwd() to find project root.
│   ├── init.ts             # `demoreel init` — scaffolds dirs, config, gitignore, Claude skills in consuming projects
│   ├── scaffold.ts         # `demoreel create` — generates .demo.md + .hooks.ts templates
│   ├── types.ts            # All TypeScript interfaces (Script, Segment, ActionStep, DemoConfig, PipelineResult, ProcessVideoOptions/Result, etc.)
│   ├── index.ts            # Public API re-exports for programmatic use
│   │
│   ├── parser/
│   │   ├── markdown.ts     # parseMarkdown() — .demo.md → Script object (gray-matter frontmatter + section parsing)
│   │   └── actions.ts      # parseAction() — regex DSL for 11 action types (navigate, click, hover, highlight, type, scroll, wait_selector, wait_load, pause, screenshot, run_hook)
│   │
│   ├── pipeline/           # The 4-step video production pipeline + process-video third track
│   │   ├── pipeline.ts     # runPipeline() — orchestrates validate → narrate → record → merge, writes .result.json
│   │   ├── process-video.ts # processVideo() — third track: existing video + segments → narrate → merge (no Playwright)
│   │   ├── playwright-report.ts # segmentsFromPlaywrightReport() — parses Playwright JSON reporter output → VideoSegmentInput[] (auto-generates segment timing from test steps)
│   │   ├── process-batch.ts # processBatch() — batch mode: manifest → single TTS pass → per-video merge
│   │   ├── tts.ts          # Shared TTS core: generateTtsSegments() with content-addressed cache (used by all 3 tracks)
│   │   ├── validate.ts     # Step 1: headless Playwright dry-run, reports pass/fail per segment
│   │   ├── narrate.ts      # Step 2: thin wrapper over tts.ts — maps Script segments → TTS inputs
│   │   ├── record.ts       # Step 3: two-phase Playwright recording (setup context → storageState → recording context)
│   │   ├── merge.ts        # Step 4: ffmpeg filter_complex assembly (video + audio + subtitles + chapters)
│   │   ├── subtitles.ts    # ASS subtitle generation — section title overlays + narration text
│   │   └── chapters.ts     # FFMETADATA1 chapter embedding + YouTube chapter description
│   │
│   ├── playwright/
│   │   ├── browser.ts      # Chromium launch, context creation, video recording setup
│   │   └── actions.ts      # executeAction() dispatcher + highlight/scrollTo/typeNaturally helpers
│   │
│   └── e2e/                # "demoreel/playwright" subpath export — E2E test narration integration
│       ├── index.ts        # Re-exports for test-time helpers + marker collection + narration parsing
│       ├── pace.ts         # pace(page, label) — pauses tests during DEMO_RECORD=1, records timing markers
│       ├── markers.ts      # Marker collection: markVideoStart(), addMarker(), flushMarkers() — bridges test execution to post-processing
│       ├── parse-narration.ts  # Full-text parser for .narration.md files (narration text extraction, not just word counts)
│       ├── process.ts      # Post-processing orchestrator: markers + TTS + merge → polished MP4 from E2E recordings
│       ├── build-timings.ts  # Parses .narration.md files → .timings.json (word count → duration estimate)
│       ├── check-narrations.ts  # specHash staleness detection — flags narrations when specs change
│       └── record-config.ts     # Playwright config modifier for recording mode (timeout, workers, video)
│
├── skills/                 # Claude Code slash commands — shipped with the npm package, installed by `demoreel init`
│   ├── create-demo.md      # /create-demo — interactive .demo.md authoring (researches selectors, writes script + hooks)
│   └── create-narration.md # /create-narration — generates .narration.md for existing Playwright specs
│
├── templates/              # Files copied into consuming projects by `demoreel init`
│   ├── example.demo.md     # Starter demo script
│   └── example.hooks.ts    # Starter hooks file with route interception pattern
│
├── dist/                   # Build output (tsup, not committed)
│   ├── index.js + .d.ts    # Main entry: programmatic API
│   ├── cli.js + .d.ts      # CLI entry: bin/demoreel
│   └── e2e/index.js + .d.ts  # Subpath entry: demoreel/playwright
│
├── package.json            # Subpath exports: "." and "./playwright"
├── tsup.config.ts          # Build config — 3 entry points, ESM, dts, sourcemaps
└── tsconfig.json           # ES2022, bundler resolution, strict
```

## Commands

```bash
npm install              # Install dependencies
npm run build            # Build with tsup (outputs to dist/)
npm run typecheck        # Type-check without emitting
npm run dev              # Run CLI via tsx (no build needed)
npm pack --dry-run       # Preview what npm publish would include
```

## Architecture

### The 4-Step Pipeline

```
.demo.md file
  │
  ├─ parseMarkdown() ────────────────────────────────────────→ Script object
  │
  ├─ Step 1: validate()   Headless Playwright, runs all actions, reports pass/fail
  │                        No API calls, no video. Catches broken selectors early.
  │
  ├─ Step 2: narrate()    Skipped when config.narration=false (auto if no API key).
  │                        For each content segment's narration text:
  │                          hash = sha256(text + voiceId + modelId)
  │                          if cache hit → skip (zero API calls)
  │                          else → ElevenLabs textToSpeech.convert() → .mp3
  │                        Returns AudioSegment[] with durations (empty [] when skipped).
  │
  ├─ Step 3: record()     Two-phase Playwright session:
  │                          Phase 1 (setup, no video): runs setup segments, captures storageState
  │                          Phase 2 (content, video ON): restores state, re-applies hooks,
  │                            records with timing padded to audio duration + 1.3s per segment
  │                        Without audio: fallback timing of max(actions*2s, 3s) per segment.
  │                        Returns RecordingResult with video path + per-segment timestamps.
  │
  └─ Step 4: merge()      ffmpeg filter_complex:
                             1. Generate ASS subtitles (skipped when config.subtitles=false)
                             2. Generate FFMETADATA1 chapters
                             3. Burn subtitles into video stream (if enabled)
                             4. Adelay each audio track to its timestamp, amix all (if audio exists)
                             5. Embed chapter metadata into MP4 container
                             6. Extract poster-frame thumbnail (when --thumbnail <ms> is set)
                           Output: polished .mp4 + YouTube .chapters.txt + optional .thumb.jpg

runPipeline() returns a PipelineResult (not MergeResult) and writes a .result.json alongside the
output MP4. The result captures success/failure, per-step status and timing, error details (including
which step failed and why), output paths, and audio stats. Written on both success and failure so
CI/automation can always read a structured outcome. The CLI exits with code 1 on failure.
```

### Three Tracks

Demoreel has three distinct entry paths that all converge on the same narrate→merge backend:

```
Track 1 — Demo Scripts (runPipeline / `demoreel record`)
  .demo.md → parseMarkdown → validate → narrate → record → merge → MP4

Track 2 — E2E Post-Processing (processRecordings / `demoreel narration process`)
  Playwright tests + .narration.md → markers + TTS → merge → MP4

Track 3 — Existing Video (processVideo / `demoreel process-video`)
  Pre-recorded video + segments JSON → TTS → merge → MP4
  OR: Pre-recorded video + Playwright JSON report → auto-segment → TTS → merge → MP4
```

Track 3 (`processVideo()`) bypasses both the markdown parser and Playwright entirely. The caller
provides a video file + segment metadata (label, narrationText, startMs, endMs) and demoreel
feeds them into `generateTtsSegments()` → `merge()`. It builds a synthetic `Script` object for
subtitles/chapters and passes `recordingStartMs = 0` since timestamps are already video-relative.

Segments can be provided manually via `--segments` JSON, or auto-generated from a Playwright JSON
reporter output via `--playwright-report`. The latter parses `test.step()` timing from the report
and matches step titles to narration text (from `.narration.md` or a JSON label→text map). This
eliminates manual timing estimation — `segmentsFromPlaywrightReport()` in `playwright-report.ts`
handles the conversion.

Key design: all three tracks share `tts.ts` (content-addressed cache), `merge.ts` (ffmpeg),
`subtitles.ts`, and `chapters.ts` — zero duplication of the production pipeline.

### Batch Processing

`processBatch()` / `demoreel process-batch` processes multiple videos in a single invocation.
It wraps Track 3 with three optimizations: config loaded once, a single `generateTtsSegments()`
call across all videos (warm cache + cross-video dedup), and per-video merge in sequence.

Manifest format (`batch.json`):
```json
{
  "voice": "optional-voice-id",
  "narration": true,
  "subtitles": true,
  "videos": [
    {
      "video": "recordings/test-login.webm",
      "segments": "recordings/test-login.segments.json",
      "output": "output/test-login.mp4",
      "title": "Login Flow"
    }
  ]
}
```

Batch-level `voice`/`narration`/`subtitles` are defaults inherited by all entries. Segments files
use the same format as `process-video` (bare array or `{title?, description?, segments: []}`).

**Fail-forward**: if one video's segments file is missing or its merge fails, the batch continues
processing remaining videos. `ProcessBatchResult.success` is `true` only when all videos succeed.
Per-video errors are captured in `results[]`.

**TTS deduplication**: all segment text from all videos is collected with compound IDs
(`videoIndex:label`) and passed to one `generateTtsSegments()` call. Identical narration text
across different videos results in a single API call — the content-addressed cache handles the rest.

### Two-Context Recording Pattern

The key architectural insight in `record.ts`: Playwright route interceptions are registered on
a `BrowserContext` and don't persist across contexts. But the recording context can't share the
setup context because video recording must start clean. The solution:

1. Setup context: run login/mock hooks, capture `storageState()` (localStorage + cookies)
2. Close setup context
3. Recording context: restore `storageState`, navigate to base URL, **re-apply hooks** on the new page
4. Navigate again (now with all route handlers in place) and start recording

This is why `getSetupHookNames()` and `reapplyHooks()` exist — they bridge the context boundary.

### Audio Caching

Content-addressed by `sha256(narrationText + voiceId + modelId)`:
- Cache index: `.cache/audio-index.json` (hash → metadata + path)
- Audio files: `.cache/audio/<hash>.mp3`
- Editing one segment's narration only regenerates that one MP3
- Changing voice/model regenerates all (different hash)
- Re-recording video uses cached audio (zero API calls)

### Package Exports

Two subpath exports in package.json:

- `"."` (main) — full API: `parseMarkdown`, `runPipeline`, `validate`, `narrate`, `generateTtsSegments`, `record`, `merge`, `processVideo`, `processBatch`, `processRecordings`, `defineConfig`, types
- `"./playwright"` — lightweight E2E test-time helpers: `pace()`, `markVideoStart()`, `flushMarkers()`, `buildTimings()`, `checkNarrations()`, `demoreelRecordConfig()`, `parseNarrationFile()`

The `./playwright` export has `@playwright/test` as an optional peer dependency. Projects
importing from `demoreel/playwright` already have Playwright installed. Heavy deps (ffmpeg,
elevenlabs) are only pulled in by `processRecordings` from the main `"."` export — the
`./playwright` subpath stays lightweight for test-time imports.

## Key Design Decisions

- **Markdown as single source of truth**: Everything (narration, actions, chapter structure) lives in one `.demo.md` file. Nothing goes out of sync.
- **ElevenLabs only**: No TTS provider abstraction. Simpler code, best quality. Can add providers later without breaking the API.
- **Narration is optional**: No API key → narration auto-disables, producing silent videos. `--no-narration` and `--no-subtitles` flags give explicit control. Recording falls back to action-count-based timing when no audio is available.
- **Thumbnail extraction**: `--thumbnail <ms>` extracts a single poster frame from the output MP4 at the given millisecond offset using ffmpeg (`-ss` seeking, `-vframes 1`). Output is `{name}.thumb.jpg` alongside the video. Available on both `record` and `process-video` commands. Useful for GitHub PR previews and dashboard thumbnails where `<img>` renders better than `<video>`.
- **Playwright as a library, not a test runner**: Demoreel uses Playwright for browser automation but never touches `playwright.config.ts` or test suites. No conflict with existing E2E setups.
- **Config file + .env**: Structural config (paths, URLs) in typed `demoreel.config.ts`. Secrets (API keys) in `.env`. Both are optional — env vars alone work fine.
- **Skills ship with the package**: Claude Code skills in `skills/` are installed by `demoreel init` into `.claude/commands/`. They're generic — no project-specific references.

## Testing

Testing requires:
- ffmpeg installed (for merge step)
- A running web app (for validate/record steps)
- An ElevenLabs API key (only for narrate step — use `--no-narration` to skip)

To test the pipeline end-to-end:
```bash
# Start your dev server, then:
npm run dev -- record example --browser-visible

# Without narration (no API key needed):
npm run dev -- record example --no-narration --browser-visible
```

To test batch processing:
```bash
# Create a manifest, then:
npm run dev -- process-batch --manifest batch.json --no-narration --json
```

To test just parsing/config (no external deps):
```bash
npm run dev -- list
npm run dev -- init --yes  # in a temp directory
```

## Dependencies

| Package | Purpose |
|---------|---------|
| `commander` | CLI argument parsing |
| `dotenv` | .env file loading |
| `elevenlabs` | TTS API client |
| `fluent-ffmpeg` | ffmpeg wrapper for merge step |
| `gray-matter` | YAML frontmatter parsing in .demo.md |
| `music-metadata` | MP3 duration measurement |
| `@playwright/test` | Browser automation (peer dep, optional) |
| `tsup` | Build tool (dev dep) |

## Contributing

1. Fork and clone
2. `npm install`
3. Make changes in `src/`
4. `npm run typecheck` — must pass
5. `npm run build` — must succeed
6. Test with `npm run dev -- <command>`
7. PR against `main`
