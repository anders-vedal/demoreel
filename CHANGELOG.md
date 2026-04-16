# Changelog

## Unreleased

### Features

- **E2E post-processing pipeline**: `demoreel narration process` takes raw Playwright recordings and produces polished MP4s with TTS audio, burned-in subtitles, and chapter metadata — the same production treatment as scripted demos. The E2E track is now a full alternative to demo scripts for generating demo videos.
- **Timing markers**: `pace()` now records `Date.now()` timestamps during `DEMO_RECORD=1` runs. New helpers `markVideoStart()`, `flushMarkers()`, and `updateVideoPath()` bridge the gap between test execution and post-processing.
- **Narration file parser**: `parseNarrationFile()` and `parseAllNarrations()` extract full narration text from `.narration.md` files (exported from `demoreel/playwright`).
- **Shared TTS core**: `generateTtsSegments()` extracted from `narrate()` into `tts.ts` — reusable by both demo script and E2E tracks, with the same content-addressed cache.
- **Structured pipeline results**: `runPipeline()` now returns a `PipelineResult` object and writes a `.result.json` file alongside the output MP4. The result includes success/failure status, per-step timing, error details (including which step failed), output paths, and audio stats. Written on both success and failure for CI/automation consumption.
- **`--json` flag on `record`**: Prints the full `PipelineResult` to stdout with progress redirected to stderr, enabling machine-readable output for CI pipelines and automation (`demoreel record my-demo --json 2>/dev/null | jq -r '.output.videoPath'`).
- **New exported types**: `PipelineResult`, `StepResult`, `ProcessResult`, `TtsInput` are now part of the public API.
- **Optional narration**: TTS narration is no longer required. When `ELEVENLABS_API_KEY` is not set, narration auto-disables and demoreel produces silent videos. Use `--no-narration` to explicitly skip TTS even when the key is available.
- **Optional subtitles**: Subtitle burn-in can be disabled with `--no-subtitles` for clean video output without text overlays.
- **Config options**: `narration` and `subtitles` booleans in `DemoConfig` / `DemoreelUserConfig` / `demoreel.config.ts`.

### Breaking Changes

- `runPipeline()` returns `PipelineResult` instead of `MergeResult`. It no longer throws on failure — check `result.success` instead.

### Bug Fixes

- Fixed `loadConfig()` clearing `apiKey` when `--voice` override was passed, which made `demoreel narrate --voice <id>` always fail.

## 1.0.0 (2026-04-16)

Initial release.

### Features

- **4-step video pipeline**: validate → narrate → record → merge
- **Markdown script format** (`.demo.md`): narration, actions, chapters from one file
- **11 browser actions**: navigate, click, hover, highlight, type, scroll, wait_selector, wait_load, pause, screenshot, run_hook
- **Hook system**: `.hooks.ts` companion files for mock data and route interception
- **ElevenLabs TTS**: AI narration with content-addressed caching (SHA-256)
- **ASS subtitles**: section title overlays + narration text burned into video
- **Chapter markers**: MP4 embedded chapters + YouTube chapter description file
- **E2E narration integration** (`demoreel/playwright`):
  - `pace()` — pauses tests during recording for narration duration
  - `buildTimings()` — generates timing data from narration word counts
  - `checkNarrations()` — staleness detection via specHash comparison
  - `demoreelRecordConfig()` — Playwright config modifier for recording mode
- **`demoreel init`**: project scaffolding with config, directories, gitignore, Claude skills
- **Claude Code skills**: `/create-demo` and `/create-narration` installed automatically
- **Two-phase recording**: setup context (login/mock) → storageState transfer → recording context
