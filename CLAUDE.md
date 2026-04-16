# CLAUDE.md — demoscript

Open-source CLI tool that turns markdown scripts into production-quality demo videos
with AI narration (ElevenLabs TTS + Playwright recording + ffmpeg assembly).

Published as `demoscript` on npm. MIT license. Repo: `anders-vedal/demoscript`.

## Repository Structure

```
demoscript/
├── src/
│   ├── cli.ts              # Commander CLI — 11 commands (init, create, validate, narrate, record, list, clean, narration build/check)
│   ├── config.ts           # Config loading: demoscript.config.ts > .env > defaults. Walks up from cwd() to find project root.
│   ├── init.ts             # `demoscript init` — scaffolds dirs, config, gitignore, Claude skills in consuming projects
│   ├── scaffold.ts         # `demoscript create` — generates .demo.md + .hooks.ts templates
│   ├── types.ts            # All TypeScript interfaces (Script, Segment, ActionStep, DemoConfig, etc.)
│   ├── index.ts            # Public API re-exports for programmatic use
│   │
│   ├── parser/
│   │   ├── markdown.ts     # parseMarkdown() — .demo.md → Script object (gray-matter frontmatter + section parsing)
│   │   └── actions.ts      # parseAction() — regex DSL for 11 action types (navigate, click, hover, highlight, type, scroll, wait_selector, wait_load, pause, screenshot, run_hook)
│   │
│   ├── pipeline/           # The 4-step video production pipeline
│   │   ├── pipeline.ts     # runPipeline() — orchestrates validate → narrate → record → merge
│   │   ├── validate.ts     # Step 1: headless Playwright dry-run, reports pass/fail per segment
│   │   ├── narrate.ts      # Step 2: ElevenLabs TTS with SHA-256 content-addressed cache
│   │   ├── record.ts       # Step 3: two-phase Playwright recording (setup context → storageState → recording context)
│   │   ├── merge.ts        # Step 4: ffmpeg filter_complex assembly (video + audio + subtitles + chapters)
│   │   ├── subtitles.ts    # ASS subtitle generation — section title overlays + narration text
│   │   └── chapters.ts     # FFMETADATA1 chapter embedding + YouTube chapter description
│   │
│   ├── playwright/
│   │   ├── browser.ts      # Chromium launch, context creation, video recording setup
│   │   └── actions.ts      # executeAction() dispatcher + highlight/scrollTo/typeNaturally helpers
│   │
│   └── e2e/                # "demoscript/playwright" subpath export — E2E test narration integration
│       ├── index.ts        # Re-exports: pace(), buildTimings(), checkNarrations(), demoscriptRecordConfig()
│       ├── pace.ts         # pace(page, label) — pauses tests during DEMO_RECORD=1 for narration duration
│       ├── build-timings.ts  # Parses .narration.md files → .timings.json (word count → duration estimate)
│       ├── check-narrations.ts  # specHash staleness detection — flags narrations when specs change
│       └── record-config.ts     # Playwright config modifier for recording mode (timeout, workers, video)
│
├── skills/                 # Claude Code slash commands — shipped with the npm package, installed by `demoscript init`
│   ├── create-demo.md      # /create-demo — interactive .demo.md authoring (researches selectors, writes script + hooks)
│   └── create-narration.md # /create-narration — generates .narration.md for existing Playwright specs
│
├── templates/              # Files copied into consuming projects by `demoscript init`
│   ├── example.demo.md     # Starter demo script
│   └── example.hooks.ts    # Starter hooks file with route interception pattern
│
├── dist/                   # Build output (tsup, not committed)
│   ├── index.js + .d.ts    # Main entry: programmatic API
│   ├── cli.js + .d.ts      # CLI entry: bin/demoscript
│   └── e2e/index.js + .d.ts  # Subpath entry: demoscript/playwright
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
  ├─ Step 2: narrate()    For each content segment's narration text:
  │                          hash = sha256(text + voiceId + modelId)
  │                          if cache hit → skip (zero API calls)
  │                          else → ElevenLabs textToSpeech.convert() → .mp3
  │                        Returns AudioSegment[] with durations.
  │
  ├─ Step 3: record()     Two-phase Playwright session:
  │                          Phase 1 (setup, no video): runs setup segments, captures storageState
  │                          Phase 2 (content, video ON): restores state, re-applies hooks,
  │                            records with timing padded to audio duration + 1.3s per segment
  │                        Returns RecordingResult with video path + per-segment timestamps.
  │
  └─ Step 4: merge()      ffmpeg filter_complex:
                             1. Generate ASS subtitles (section titles + narration text)
                             2. Generate FFMETADATA1 chapters
                             3. Burn subtitles into video stream
                             4. Adelay each audio track to its timestamp, amix all
                             5. Embed chapter metadata into MP4 container
                           Output: polished .mp4 + YouTube .chapters.txt
```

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

- `"."` (main) — full API: `parseMarkdown`, `runPipeline`, `validate`, `narrate`, `record`, `merge`, `defineConfig`, types
- `"./playwright"` — lightweight E2E integration: `pace()`, `buildTimings()`, `checkNarrations()`, `demoscriptRecordConfig()`

The `./playwright` export has `@playwright/test` as an optional peer dependency. Projects
importing from `demoscript/playwright` already have Playwright installed.

## Key Design Decisions

- **Markdown as single source of truth**: Everything (narration, actions, chapter structure) lives in one `.demo.md` file. Nothing goes out of sync.
- **ElevenLabs only**: No TTS provider abstraction. Simpler code, best quality. Can add providers later without breaking the API.
- **Playwright as a library, not a test runner**: Demoscript uses Playwright for browser automation but never touches `playwright.config.ts` or test suites. No conflict with existing E2E setups.
- **Config file + .env**: Structural config (paths, URLs) in typed `demoscript.config.ts`. Secrets (API keys) in `.env`. Both are optional — env vars alone work fine.
- **Skills ship with the package**: Claude Code skills in `skills/` are installed by `demoscript init` into `.claude/commands/`. They're generic — no project-specific references.

## Testing

Testing requires:
- An ElevenLabs API key (for narrate step)
- ffmpeg installed (for merge step)
- A running web app (for validate/record steps)

To test the pipeline end-to-end:
```bash
# Start your dev server, then:
npm run dev -- record example --browser-visible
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
