# Changelog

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
- **E2E narration integration** (`demoscript/playwright`):
  - `pace()` — pauses tests during recording for narration duration
  - `buildTimings()` — generates timing data from narration word counts
  - `checkNarrations()` — staleness detection via specHash comparison
  - `demoscriptRecordConfig()` — Playwright config modifier for recording mode
- **`demoscript init`**: project scaffolding with config, directories, gitignore, Claude skills
- **Claude Code skills**: `/create-demo` and `/create-narration` installed automatically
- **Two-phase recording**: setup context (login/mock) → storageState transfer → recording context
