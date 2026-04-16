# demoscript

Turn markdown scripts into production-quality demo videos with AI narration.

Write your demo as a `.demo.md` file with narration text and browser actions. Demoscript generates spoken audio (ElevenLabs), records the browser (Playwright), burns in subtitles and chapter markers, and outputs a polished MP4.

## Quick Start

```bash
npm install -D demoscript
npx demoscript init
# Edit demos/scripts/example.demo.md
npx demoscript validate example
npx demoscript record example
# Output: demos/output/example.mp4
```

**Requirements**: Node 18+, [ffmpeg](https://ffmpeg.org/download.html), [ElevenLabs API key](https://elevenlabs.io/)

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
| `> Blockquote` | Spoken narration (TTS) + burned-in subtitles |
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
demoscript create <targets...>   # Scaffold new .demo.md + .hooks.ts
demoscript validate <script>     # Dry-run actions (no audio/video cost)
demoscript narrate <script>      # Generate TTS audio only (cached)
demoscript record <script>       # Full pipeline → MP4
demoscript list                  # Show all scripts with status
demoscript clean                 # Clear .cache/

# E2E narrations
demoscript narration build       # Build .timings.json from word counts
demoscript narration check       # Check staleness (--update to fix hashes)

# Setup
demoscript init                  # Initialize in current project
```

## Configuration

### `demoscript.config.ts`

```typescript
import { defineConfig } from "demoscript";

export default defineConfig({
  elevenLabs: {
    apiKey: process.env.ELEVENLABS_API_KEY!,
    voiceId: "21m00Tcm4TlvDq8ikWAM",   // Rachel (default)
    modelId: "eleven_multilingual_v2",
  },
  baseUrl: "http://localhost:3000",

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

Demoscript can also annotate your existing Playwright E2E tests with narration. This is lighter than scripted demos — your tests drive the browser, and narration plays over the recording.

### Setup

```bash
npx demoscript init --e2e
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

2. Add `pace()` to your tests:

```typescript
import { pace } from "demoscript/playwright";

test("dashboard loads with metrics", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.locator("h1")).toBeVisible();
  await pace(page, "dashboard loads with metrics");
});
```

3. Wrap your Playwright config:

```typescript
import { defineConfig } from "@playwright/test";
import { demoscriptRecordConfig } from "demoscript/playwright";

export default demoscriptRecordConfig(defineConfig({
  testDir: "./e2e",
}));
```

4. Record:

```bash
npx demoscript narration build
DEMO_RECORD=1 npx playwright test --headed
```

## Claude Code Integration

Demoscript ships with Claude Code skills that `demoscript init` installs into `.claude/commands/`:

- `/create-demo` — Interactive demo script authoring. Claude researches your actual codebase for real selectors, writes the script and hooks.
- `/create-narration` — Generate narration for existing E2E specs. Claude reads your tests and writes matching narration files.

## License

MIT
