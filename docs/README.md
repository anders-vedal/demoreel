# Demoreel Documentation

Internal documentation for the demoreel codebase — architecture, design decisions,
all subsystems, and complete API/type references.

## Documents

| Document | What it covers |
|---|---|
| [Architecture Overview](./architecture.md) | System diagram, module map, two product tracks, design decisions, data flow, external dependencies, build system |
| [Pipeline Architecture](./pipeline.md) | The 4-step pipeline (validate → narrate → record → merge), two-context recording pattern, timing calculations, ffmpeg filter assembly, subtitle/chapter generation |
| [Action DSL Reference](./action-dsl.md) | All 11 action types with syntax, regex patterns, examples, pattern matching order, selector format |
| [E2E Narration Integration](./e2e-integration.md) | Narration file format, marker collection, pace/timing system, post-processing pipeline, staleness detection |
| [Configuration Reference](./configuration.md) | Cascading precedence, all config options, env vars, multi-app URL resolution, config file format |
| [CLI Reference](./cli.md) | All 12 commands with flags, behavior, exit codes |
| [Type Reference](./types.md) | Every TypeScript interface and type with field descriptions |

## Reading Order

For a first-time reader wanting to understand the full system:

1. **[Architecture Overview](./architecture.md)** — Start here for the big picture: what demoreel does, how the pieces fit together, why key decisions were made.

2. **[Pipeline Architecture](./pipeline.md)** — The core of the system. Understand the 4-step pipeline, especially the two-context recording pattern (the most architecturally interesting part).

3. **[Action DSL Reference](./action-dsl.md)** — How the human-readable action syntax maps to Playwright operations.

4. **[Configuration Reference](./configuration.md)** — How config is resolved from multiple sources.

5. **[E2E Narration Integration](./e2e-integration.md)** — The second product track: adding narration to existing Playwright tests.

6. **[CLI Reference](./cli.md)** and **[Type Reference](./types.md)** — Reference material for specific commands or types.

## Key Concepts

**Two product tracks**: Demoreel serves two use cases through a shared pipeline:
1. **Demo scripts** (`.demo.md`) — demoreel controls the browser
2. **E2E narration** (`.narration.md`) — existing Playwright tests control the browser, demoreel adds narration

**Content-addressed caching**: TTS audio is cached by `sha256(text + voiceId + modelId)`. Changing text regenerates only the affected segment. Changing voice regenerates all. Re-recording video reuses cached audio.

**Two-context recording**: Setup actions (login, mock data) run in a non-recording browser context. State is captured via `storageState()` and restored in a fresh recording context. Route interceptions are re-applied via `reapplyHooks()`.

**Narration is optional**: No API key → narration auto-disables. No error, no setup friction. Recording timing falls back to action-count-based pacing.
