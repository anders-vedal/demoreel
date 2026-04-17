# CLI Reference

Complete reference for the `demoreel` command-line interface. All commands are
implemented in `src/cli.ts` using Commander.

## Commands Overview

```
demoreel <command> [options]

Demo Scripts:
  init                  Initialize demoreel in current project
  create <targets...>   Scaffold new demo script(s)
  validate <script>     Dry-run actions — reports pass/fail per segment
  narrate <script>      Generate TTS audio only
  record <script>       Full pipeline → polished MP4
  list                  Show all demo scripts with status
  clean                 Clear cache directory

Video Processing:
  process-video         Add narration, subtitles, and chapters to an existing video

E2E Narrations:
  narration build       Build .timings.json from narration word counts
  narration check       Check narration staleness against spec files
  narration process     Post-process E2E recordings → polished MP4
```

## `demoreel init`

Initialize demoreel in the current project. Creates directories, config file,
example script, and optionally sets up E2E narration integration.

```bash
demoreel init [options]
```

| Flag | Description |
|---|---|
| `-y, --yes` | Accept all defaults without prompting |
| `--skip-e2e` | Skip E2E narration setup even if Playwright detected |
| `--e2e` | Force E2E narration setup even without Playwright |

**What it creates**:

| Item | Condition |
|---|---|
| `demos/scripts/` directory | Always |
| `demos/.cache/` directory | Always |
| `demos/output/` directory | Always |
| `demoreel.config.ts` | If not present |
| `ELEVENLABS_API_KEY=` in `.env` | If `.env` exists and key not present |
| Cache/output in `.gitignore` | If `.gitignore` exists |
| `demos/scripts/example.demo.md` | If not present |
| `.claude/commands/create-demo.md` | If `.claude/` directory exists |
| `.claude/commands/create-narration.md` | If `.claude/` directory exists |
| `narrations/` directory | If Playwright detected or `--e2e` flag |
| `narrations/.gitignore` | If Playwright detected or `--e2e` flag |

**Playwright detection**: Checks for `playwright.config.ts` or `playwright.config.js`
in the project root.

**Base URL auto-detection**: Scans `package.json` scripts for `--port` flags to
guess the dev server URL (e.g., `"dev": "vite --port 5173"` → `http://localhost:5173`).

---

## `demoreel create <targets...>`

Scaffold one or more new demo scripts with optional companion hooks files.

```bash
demoreel create <targets...> [options]
```

| Flag | Description |
|---|---|
| `-d, --description <text>` | Description for the demo |
| `--with-hooks` | Also generate a companion `.hooks.ts` file |
| `--data-mode <mode>` | `mock` or `live` (default: `mock`) |

**Target format**:
- `my-demo` → creates `demos/scripts/my-demo.demo.md`
- `myapp/dashboard` → creates `demos/scripts/myapp/dashboard.demo.md`

Names are normalized to kebab-case. Groups create subdirectories.

**Generated script** includes 4 starter sections: Intro, Overview, Detail, Wrap Up
with placeholder selectors and narration text. If `--with-hooks`, also generates a
`.hooks.ts` with an example route interception pattern.

---

## `demoreel validate <script>`

Dry-run all actions in a script against the target application. Reports pass/fail
per segment. No API calls, no video recording.

```bash
demoreel validate <script> [options]
```

| Flag | Description |
|---|---|
| `--base-url <url>` | Override base URL for the target app |

**Script resolution**: `example` → `demos/scripts/example.demo.md`

Launches headless Chromium, navigates to the base URL, executes every action in
every segment (including setup segments), and reports results:

```
Validating: dashboard-tour (5 segments)

  ✓ intro: passed
  ✓ overview: passed
  ✗ detail: failed
    → Timeout waiting for selector [data-testid="missing"]
  ✓ metrics: passed
  ✓ wrap-up: passed

Result: 4/5 segments passed
```

Exits with code 0 if all passed, 1 if any failed.

---

## `demoreel narrate <script>`

Generate TTS audio only (no video recording). Useful for pre-caching audio before
a full recording run.

```bash
demoreel narrate <script> [options]
```

| Flag | Description |
|---|---|
| `--voice <id>` | Override ElevenLabs voice ID |
| `--base-url <url>` | Override base URL |
| `--no-cache` | Force-regenerate all audio (ignore cache) |

Outputs cached `.mp3` files to `demos/.cache/audio/`. Skipped segments (setup-only)
are not narrated.

---

## `demoreel record <script>`

Run the full 4-step pipeline: validate → narrate → record → merge.

```bash
demoreel record <script> [options]
```

| Flag | Description |
|---|---|
| `--resolution <res>` | `1080p` (default) or `4k` |
| `--voice <id>` | Override ElevenLabs voice ID |
| `--base-url <url>` | Override base URL |
| `--output <path>` | Custom output file path |
| `--no-cache` | Force-regenerate all audio |
| `--no-narration` | Skip TTS — produce silent video |
| `--no-subtitles` | Skip subtitle burn-in |
| `--browser-visible` | Show browser during recording |
| `--skip-validate` | Skip the validation step |
| `--json` | Output `PipelineResult` JSON to stdout |

**Output**: `demos/output/<name>.mp4` + `<name>.chapters.txt` + `<name>.result.json`

**`--json` mode**: Progress output is redirected to stderr. Only the `PipelineResult`
JSON is written to stdout, making it safe for piping:

```bash
demoreel record my-demo --json 2>/dev/null | jq -r '.output.videoPath'
```

Exits with code 0 on success, 1 on failure.

---

## `demoreel list`

Show all `.demo.md` scripts found in the scripts directory with basic metadata.

```bash
demoreel list
```

No flags. Recursively scans `demos/scripts/` (or configured scripts directory) for
`.demo.md` files. For each script, displays:
- Script name and path
- Segment count (content vs setup)
- Action count
- `[hooks]` label if a companion `.hooks.ts` exists
- `[parse error]` label if the script can't be parsed

---

## `demoreel clean`

Remove the cache directory and all cached audio/video files.

```bash
demoreel clean
```

No flags. Removes `demos/.cache/` (or configured cache directory) recursively.
Safe to run — cache is rebuilt on the next `narrate` or `record` run.

---

## `demoreel process-video`

Add narration, subtitles, and chapters to an existing video. Segments can be
provided manually via a JSON file, or auto-generated from a Playwright JSON
reporter output.

```bash
# Manual segments
demoreel process-video --video recording.webm --segments segments.json

# Auto-segment from Playwright report
demoreel process-video --video recording.webm --playwright-report results.json
```

| Flag | Description |
|---|---|
| `--video <path>` | Path to the input video file (required) |
| `--segments <path>` | Path to segments JSON file |
| `--playwright-report <path>` | Path to Playwright JSON reporter output (auto-generates segment timing from `test.step()` calls) |
| `--test-title <title>` | Select a specific test when report contains multiple tests |
| `--narration-file <path>` | Path to `.narration.md` or JSON narration map (used with `--playwright-report`) |
| `--output <path>` | Output MP4 path (defaults to output dir) |
| `--title <text>` | Video title for chapters/metadata |
| `--description <text>` | Video description |
| `--voice <id>` | Override ElevenLabs voice ID |
| `--no-narration` | Skip TTS — chapters and subtitles only |
| `--no-subtitles` | Skip subtitle burn-in |
| `--no-cache` | Force-regenerate TTS audio |
| `--thumbnail <ms>` | Extract poster frame at timestamp (ms from start) |
| `--json` | Output `ProcessVideoResult` JSON to stdout |

Either `--segments` or `--playwright-report` is required (mutually exclusive).

**Playwright report mode**: Parses `--reporter=json` output from Playwright, extracts
top-level `test.step()` calls (hooks are filtered out), and computes video-relative
timing from each step's `startTime` and `duration`. Step titles are matched against
narration labels. Steps without narration still produce chapters and section titles.

**Narration sources** (with `--playwright-report`):
- `.narration.md` file: `## Heading` labels must match step titles exactly
- JSON file: object mapping step titles to narration text (`{ "Step Title": "narration..." }`)
- Omitted: all segments get chapters but no spoken narration

Exits with code 0 on success, 1 on failure.

---

## `demoreel narration build`

Build `.timings.json` from narration word counts. This file tells `pace()` how
long to pause during recording mode.

```bash
demoreel narration build [options]
```

| Flag | Description |
|---|---|
| `--dir <path>` | Narrations directory (default: `narrations`) |

**Output**: `<dir>/.timings.json` with per-spec, per-test timing data:

```json
{
  "dashboard": {
    "dashboard loads with metrics": 5200,
    "user can filter by date range": 4800
  }
}
```

Duration formula: `max(2000, ceil(words / 2.5 * 1000) + 1500)` ms.

---

## `demoreel narration check`

Check whether narration files are stale relative to their spec files.

```bash
demoreel narration check [options]
```

| Flag | Description |
|---|---|
| `--dir <path>` | Narrations directory (default: `narrations`) |
| `--specs <path>` | Specs directory (default: `e2e/specs`) |
| `--update` | Update `specHash` values instead of just checking |

**Check mode** (default): Compares SHA-256 hash of each spec file against the
`specHash` stored in the narration frontmatter. Reports stale, missing, and
up-to-date counts. Exits with code 1 if any stale or missing.

**Update mode** (`--update`): Recalculates all spec hashes and rewrites the
narration frontmatter in place. Also updates `lastUpdated` to today's date.

---

## `demoreel narration process`

Post-process Playwright E2E recordings with TTS audio, subtitles, and chapters.

```bash
demoreel narration process [options]
```

| Flag | Description |
|---|---|
| `--dir <path>` | Narrations directory (default: `narrations`) |
| `--output <path>` | Output directory for polished MP4 files |
| `--no-cache` | Force-regenerate TTS audio |
| `--spec <name>` | Process only recordings matching this spec |

**Prerequisites**:
1. `.markers.json` exists (from a `DEMO_RECORD=1` test run)
2. `.narration.md` files exist for the specs being processed
3. Video recordings (`.webm`) exist at the paths recorded in markers

For each recording: matches markers to narration sections, generates TTS, and runs
the same ffmpeg merge pipeline used by demo scripts.

Exits with code 1 if any errors occurred or no recordings were processed.

---

## Exit Codes

| Code | Meaning |
|---|---|
| 0 | Success |
| 1 | Failure (validation failed, pipeline error, stale narrations, etc.) |

All commands that can fail use exit code 1 for any error, making them safe for
CI pipelines and shell scripts.
