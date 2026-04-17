# Configuration Reference

Demoreel configuration is resolved through a cascading precedence system.
This document describes every configuration option, its resolution order,
and how the config system works internally.

## Precedence Cascade

```
CLI flags          (highest priority — always wins)
    │
    ▼
demoreel.config.ts (project-level config file)
    │
    ▼
.env file          (environment variables)
    │
    ▼
Defaults           (lowest priority — hardcoded fallbacks)
```

Every config field follows this precedence. For example, `--base-url` on the CLI
beats `baseUrl` in `demoreel.config.ts`, which beats `BASE_URL` in `.env`,
which beats the default `http://localhost:3000`.

## Config File (`demoreel.config.ts`)

The config file uses `defineConfig()` for type safety:

```typescript
import { defineConfig } from "demoreel";

export default defineConfig({
  // TTS configuration
  elevenLabs: {
    apiKey: process.env.ELEVENLABS_API_KEY!,
    voiceId: "21m00Tcm4TlvDq8ikWAM",
    modelId: "eleven_multilingual_v2",
  },

  // Feature toggles
  narration: true,       // Enable TTS narration
  subtitles: true,       // Burn subtitles into video

  // Target application
  baseUrl: "http://localhost:3000",
  appUrls: {
    dashboard: "http://localhost:5173",
    admin: "http://localhost:5174",
  },

  // Video settings
  resolution: "1080p",   // or "4k"
  ffmpegPath: "ffmpeg",
  dataMode: "mock",      // or "live"

  // Paths (relative to project root)
  scripts: "demos/scripts",
  output: "demos/output",
  cache: "demos/.cache",

  // E2E narration paths
  narrations: {
    dir: "narrations",
    specsDir: "e2e/specs",
  },
});
```

`defineConfig()` is an identity function — it returns the config object unchanged.
Its sole purpose is providing TypeScript type checking and autocompletion.

### Config File Resolution

The config file is found by walking up from `process.cwd()`:

1. Look for `demoreel.config.ts`, `demoreel.config.js`, or `demoreel.config.mjs`
2. If not found, fall back to nearest `package.json` directory as project root
3. Load `.env` from project root via `dotenv.config()`

The project root (where the config file or `package.json` is found) anchors all
relative paths.

### Sync vs Async Loading

| Function | Config file? | Use case |
|---|---|---|
| `loadConfig(overrides)` | No — `.env` + overrides only | CLI commands (sync) |
| `loadConfigAsync(overrides)` | Yes — dynamic imports `demoreel.config.ts` | Programmatic API |

The CLI uses `loadConfig()` (synchronous) which does NOT load `demoreel.config.ts` —
it only reads from `.env` and applies CLI flag overrides. The programmatic API uses
`loadConfigAsync()` which dynamically imports the config file.

## All Configuration Options

### ElevenLabs TTS

| Option | Config key | Env var | Default |
|---|---|---|---|
| API key | `elevenLabs.apiKey` | `ELEVENLABS_API_KEY` | — (narration disabled without it) |
| Voice ID | `elevenLabs.voiceId` | `ELEVENLABS_VOICE_ID` | `21m00Tcm4TlvDq8ikWAM` (Rachel) |
| Model ID | `elevenLabs.modelId` | `ELEVENLABS_MODEL_ID` | `eleven_multilingual_v2` |
| CLI override | `--voice <id>` | — | — |

### Feature Toggles

| Option | Config key | Env var | Default | CLI flag |
|---|---|---|---|---|
| Narration | `narration` | — | `true` if API key set | `--no-narration` |
| Subtitles | `subtitles` | — | `true` | `--no-subtitles` |

When `narration` is `false`:
- TTS generation is skipped entirely (zero API calls)
- Recording timing falls back to action-count-based pacing
- Audio-related subtitle tracks are omitted
- Section title subtitles still appear (if `subtitles` is `true`)

### Video Settings

| Option | Config key | Env var | Default | CLI flag |
|---|---|---|---|---|
| Resolution | `resolution` | `DEFAULT_RESOLUTION` | `1080p` | `--resolution <res>` |
| ffmpeg path | `ffmpegPath` | `FFMPEG_PATH` | `ffmpeg` | — |

**Resolution presets**:
- `1080p`: 1920 x 1080 pixels
- `4k`: 3840 x 2160 pixels

### Target Application

| Option | Config key | Env var | Default | CLI flag |
|---|---|---|---|---|
| Base URL | `baseUrl` | `BASE_URL` | `http://localhost:3000` | `--base-url <url>` |
| App URLs | `appUrls` | `<NAME>_URL` env vars | `{}` | — |
| Data mode | `dataMode` | `DATA_MODE` | `mock` | `--data-mode <mode>` (on `create`) |

**Base URL resolution** for a specific script:

```
1. script.meta.url              (explicit URL in frontmatter)
2. config.appUrls[script.meta.app]  (app name → URL mapping)
3. config.baseUrl               (global fallback)
```

**App URLs** are built from two sources:
- Environment variables matching `<NAME>_URL` (e.g., `DASHBOARD_URL=http://localhost:5173`)
- The `appUrls` config object

Both are merged, with config file values overriding env vars for the same key.

### Paths

| Option | Config key | Env var | Default |
|---|---|---|---|
| Scripts dir | `scripts` | `DEMOREEL_SCRIPTS_DIR` | `demos/scripts` |
| Output dir | `output` | `DEMOREEL_OUTPUT_DIR` | `demos/output` |
| Cache dir | `cache` | `DEMOREEL_CACHE_DIR` | `demos/.cache` |
| Narrations dir | `narrations.dir` | — | `narrations` |
| Specs dir | `narrations.specsDir` | — | `e2e/specs` |

All paths are relative to the project root (where `demoreel.config.ts` or
`package.json` is found).

**Derived paths** (not directly configurable):
- `audioCache`: `<cache>/audio/` — content-addressed MP3 files
- `videoCache`: `<cache>/video/` — temporary video recordings

## Resolved DemoConfig Shape

After loading and merging all sources, the config is a flat `DemoConfig` object:

```typescript
interface DemoConfig {
  elevenLabs: {
    apiKey: string;
    voiceId: string;
    modelId: string;
  };
  narration: boolean;
  subtitles: boolean;
  resolution: { width: number; height: number };
  ffmpegPath: string;
  dataMode: "mock" | "live";
  baseUrl: string;
  appUrls: Record<string, string>;
  paths: {
    root: string;         // Project root (absolute)
    scripts: string;      // Scripts directory (absolute)
    cache: string;        // Cache directory (absolute)
    audioCache: string;   // Audio cache subdirectory (absolute)
    videoCache: string;   // Video cache subdirectory (absolute)
    output: string;       // Output directory (absolute)
  };
}
```

Note: The user-facing `DemoreelUserConfig` has all fields optional and uses
relative paths. The resolved `DemoConfig` has all fields populated and uses
absolute paths.

## User Config Interface

```typescript
interface DemoreelUserConfig {
  elevenLabs?: {
    apiKey?: string;
    voiceId?: string;
    modelId?: string;
  };
  narration?: boolean;
  subtitles?: boolean;
  baseUrl?: string;
  appUrls?: Record<string, string>;
  resolution?: "1080p" | "4k";
  ffmpegPath?: string;
  dataMode?: "mock" | "live";
  scripts?: string;           // Relative to project root
  output?: string;            // Relative to project root
  cache?: string;             // Relative to project root
  narrations?: {
    dir?: string;
    specsDir?: string;
  };
}
```

## Script Frontmatter

Each `.demo.md` file has YAML frontmatter that provides script-level metadata:

```yaml
---
name: dashboard-tour        # Required: script identifier
description: Main dashboard  # Required: human-readable description
app: myapp                   # Optional: app name (resolves via appUrls)
url: http://localhost:5173   # Optional: explicit base URL override
data_mode: mock              # Optional: "mock" or "live" (default: "mock")
---
```

The `app` field connects to `config.appUrls` for multi-app projects. The `url` field
provides a direct override that takes precedence over everything else.

## Environment File (`.env`)

```env
# TTS (optional — narration auto-disables without API key)
ELEVENLABS_API_KEY=your-key-here
ELEVENLABS_VOICE_ID=21m00Tcm4TlvDq8ikWAM
ELEVENLABS_MODEL_ID=eleven_multilingual_v2

# Target application
BASE_URL=http://localhost:3000
DASHBOARD_URL=http://localhost:5173
ADMIN_URL=http://localhost:5174

# Video
DEFAULT_RESOLUTION=1080p
FFMPEG_PATH=ffmpeg

# Data
DATA_MODE=mock

# Paths
DEMOREEL_SCRIPTS_DIR=demos/scripts
DEMOREEL_OUTPUT_DIR=demos/output
DEMOREEL_CACHE_DIR=demos/.cache
```

All values are optional. Missing values fall back to hardcoded defaults.

## Multi-App URL Resolution

For projects with multiple frontend apps, demoreel resolves the target URL per script:

```
Script frontmatter:           Config:
┌────────────────────┐        ┌──────────────────────────┐
│ name: metrics-tour │        │ appUrls:                 │
│ app: dashboard     │───────►│   dashboard: :5173       │
│                    │        │   admin: :5174           │
└────────────────────┘        └──────────────────────────┘
                                        │
                              Resolves to: http://localhost:5173

Resolution order:
  1. script.meta.url          (direct URL override)
  2. config.appUrls["dashboard"]  (app name mapping)
  3. config.baseUrl           (global fallback)
```

This allows a single project to have demo scripts targeting different frontend apps
without changing the global base URL.
