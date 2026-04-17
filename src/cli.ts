#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { Command } from "commander";
import { loadConfig, resolveScriptPath } from "./config.js";
import { parseMarkdown } from "./parser/markdown.js";
import { validate, printValidationReport } from "./pipeline/validate.js";
import { narrate } from "./pipeline/narrate.js";
import { runPipeline } from "./pipeline/pipeline.js";
import { createDemo } from "./scaffold.js";
import { initProject } from "./init.js";
import { buildTimings } from "./e2e/build-timings.js";
import { checkNarrations, updateHashes } from "./e2e/check-narrations.js";
import { processRecordings } from "./e2e/process.js";
import { processVideo } from "./pipeline/process-video.js";
import { processBatch } from "./pipeline/process-batch.js";
import type { BatchManifest, Resolution, VideoSegmentInput } from "./types.js";

const pkg = { version: "1.0.0" };

const program = new Command()
  .name("demoreel")
  .description("Turn markdown scripts into production-quality demo videos with AI narration")
  .version(pkg.version);

// ─── Init ────────────────────────────────────────────────────────────────────

program
  .command("init")
  .description("Initialize demoreel in the current project")
  .option("-y, --yes", "Accept all defaults")
  .option("--skip-e2e", "Skip E2E narration setup even if Playwright detected")
  .option("--e2e", "Force E2E narration setup")
  .action(async (opts: { yes?: boolean; skipE2e?: boolean; e2e?: boolean }) => {
    const result = await initProject(process.cwd(), {
      yes: opts.yes,
      skipE2e: opts.skipE2e,
      forceE2e: opts.e2e,
    });

    console.log("\ndemoreel initialized!\n");

    if (result.created.length > 0) {
      console.log("Created:");
      for (const item of result.created) {
        console.log(`  + ${item}`);
      }
    }

    if (result.skipped.length > 0) {
      console.log("\nAlready exists:");
      for (const item of result.skipped) {
        console.log(`  - ${item}`);
      }
    }

    if (result.playwrightDetected) {
      console.log("\nPlaywright detected.");
      if (result.e2eSetup) {
        console.log("  E2E narration support added (narrations/ directory).");
      }
    }

    if (result.skillsInstalled) {
      console.log("\nClaude skills installed:");
      console.log("  /create-demo     — Create demo scripts interactively");
      console.log("  /create-narration — Generate narration for E2E specs");
    }

    console.log(
      "\nNext steps:\n" +
      "  1. Edit demos/scripts/example.demo.md\n" +
      "  2. Run: npx demoreel validate example\n" +
      "  3. Run: npx demoreel record example\n" +
      "     (Add ELEVENLABS_API_KEY to .env for AI narration, or use --no-narration for silent video)\n",
    );
  });

// ─── Create ──────────────────────────────────────────────────────────────────

program
  .command("create <targets...>")
  .description("Scaffold new demo script(s)")
  .option("-d, --description <text>", "Description for the demo")
  .option("--with-hooks", "Also generate a companion .hooks.ts file")
  .option("--data-mode <mode>", "mock or live", "mock")
  .action(
    async (
      targets: string[],
      opts: { description?: string; withHooks?: boolean; dataMode?: string },
    ) => {
      const config = loadConfig();
      console.log();

      for (const target of targets) {
        try {
          const result = createDemo(target, config, {
            description: opts.description,
            withHooks: opts.withHooks,
            dataMode: opts.dataMode as "mock" | "live",
          });

          if (result.alreadyExisted) {
            console.log(`  exists  ${target}  (${result.scriptPath})`);
          } else {
            console.log(`  created ${target}`);
            console.log(`    script: ${result.scriptPath}`);
            if (result.hooksPath) {
              console.log(`    hooks:  ${result.hooksPath}`);
            }
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error(`  error   ${target}: ${message}`);
        }
      }

      console.log(
        "\nNext steps:\n" +
        "  1. Edit the .demo.md script — update narration and actions\n" +
        "  2. Run: demoreel validate <script>   (dry-run actions)\n" +
        "  3. Run: demoreel narrate <script>    (generate audio)\n" +
        "  4. Run: demoreel record <script>     (full pipeline)\n",
      );
    },
  );

// ─── Validate ────────────────────────────────────────────────────────────────

program
  .command("validate <script>")
  .description("Dry-run all actions — reports pass/fail per segment")
  .option("--base-url <url>", "Override base URL for the target app")
  .action(async (scriptName: string, opts: { baseUrl?: string }) => {
    const config = loadConfig({ baseUrl: opts.baseUrl });
    const scriptPath = resolveScriptPath(scriptName, config);
    const script = parseMarkdown(scriptPath);
    const result = await validate(script, config);
    printValidationReport(result);
    process.exit(result.allPassed ? 0 : 1);
  });

// ─── Narrate ─────────────────────────────────────────────────────────────────

program
  .command("narrate <script>")
  .description("Generate audio only from blockquotes")
  .option("--voice <id>", "Override ElevenLabs voice")
  .option("--base-url <url>", "Override base URL for the target app")
  .option("--no-cache", "Force regenerate all audio")
  .action(async (scriptName: string, opts: { voice?: string; baseUrl?: string; cache: boolean }) => {
    const config = loadConfig({ voiceId: opts.voice, baseUrl: opts.baseUrl });
    const scriptPath = resolveScriptPath(scriptName, config);
    const script = parseMarkdown(scriptPath);
    console.log(`\nNarrating: ${script.meta.name}\n`);
    await narrate(script, config, { noCache: !opts.cache });
    console.log("\nDone.\n");
  });

// ─── Record ──────────────────────────────────────────────────────────────────

program
  .command("record <script>")
  .description("Full pipeline: validate -> narrate -> record -> merge")
  .option("--resolution <res>", "1080p or 4k", "1080p")
  .option("--voice <id>", "Override ElevenLabs voice")
  .option("--base-url <url>", "Override base URL for the target app")
  .option("--output <path>", "Output file path")
  .option("--no-cache", "Force regenerate audio")
  .option("--no-narration", "Skip TTS narration — produce silent video")
  .option("--no-subtitles", "Skip subtitle burn-in")
  .option("--browser-visible", "Show browser for debugging")
  .option("--skip-validate", "Skip validation step")
  .option("--thumbnail <ms>", "Extract poster frame at timestamp (ms from start)")
  .option("--json", "Output result as JSON to stdout (progress goes to stderr)")
  .action(
    async (
      scriptName: string,
      opts: {
        resolution: string;
        voice?: string;
        baseUrl?: string;
        output?: string;
        cache: boolean;
        narration: boolean;
        subtitles: boolean;
        browserVisible?: boolean;
        skipValidate?: boolean;
        thumbnail?: string;
        json?: boolean;
      },
    ) => {
      if (opts.json) {
        const util = await import("node:util");
        console.log = (...args: unknown[]) => {
          process.stderr.write(util.format(...args) + "\n");
        };
      }

      const result = await runPipeline(scriptName, {
        resolution: opts.resolution as Resolution,
        voiceId: opts.voice,
        baseUrl: opts.baseUrl,
        outputPath: opts.output,
        noCache: !opts.cache,
        narration: opts.narration === false ? false : undefined,
        subtitles: opts.subtitles === false ? false : undefined,
        browserVisible: opts.browserVisible,
        skipValidate: opts.skipValidate,
        thumbnail: opts.thumbnail ? Number(opts.thumbnail) : undefined,
      });

      if (opts.json) {
        process.stdout.write(JSON.stringify(result, null, 2) + "\n");
      }

      if (!result.success) {
        process.exit(1);
      }
    },
  );

// ─── Process Video ──────────────────────────────────────────────────────────

program
  .command("process-video")
  .description("Add narration, subtitles, and chapters to an existing video")
  .requiredOption("--video <path>", "Path to the input video file")
  .option("--segments <path>", "Path to segments JSON file (mutually exclusive with --playwright-report)")
  .option("--playwright-report <path>", "Path to Playwright JSON reporter output (auto-generates segment timing from test steps)")
  .option("--test-title <title>", "Select a specific test by title (when report contains multiple tests)")
  .option("--narration-file <path>", "Path to .narration.md or JSON narration map (used with --playwright-report)")
  .option("--output <path>", "Output file path (default: <video-name>.mp4 in output dir)")
  .option("--title <text>", "Video title (for chapters/metadata)")
  .option("--description <text>", "Video description")
  .option("--voice <id>", "Override ElevenLabs voice")
  .option("--no-narration", "Skip TTS narration — produce silent video with chapters only")
  .option("--no-subtitles", "Skip subtitle burn-in")
  .option("--no-cache", "Force regenerate TTS audio")
  .option("--thumbnail <ms>", "Extract poster frame at timestamp (ms from start)")
  .option("--json", "Output result as JSON to stdout (progress goes to stderr)")
  .action(
    async (opts: {
      video: string;
      segments?: string;
      playwrightReport?: string;
      testTitle?: string;
      narrationFile?: string;
      output?: string;
      title?: string;
      description?: string;
      voice?: string;
      narration: boolean;
      subtitles: boolean;
      cache: boolean;
      thumbnail?: string;
      json?: boolean;
    }) => {
      if (opts.json) {
        const util = await import("node:util");
        console.log = (...args: unknown[]) => {
          process.stderr.write(util.format(...args) + "\n");
        };
      }

      // Validate mutual exclusivity
      if (opts.segments && opts.playwrightReport) {
        console.error("Cannot use both --segments and --playwright-report");
        process.exit(1);
      }
      if (!opts.segments && !opts.playwrightReport) {
        console.error("Either --segments or --playwright-report is required");
        process.exit(1);
      }
      if (opts.testTitle && !opts.playwrightReport) {
        console.error("--test-title can only be used with --playwright-report");
        process.exit(1);
      }
      if (opts.narrationFile && !opts.playwrightReport) {
        console.error("--narration-file can only be used with --playwright-report");
        process.exit(1);
      }

      const videoPath = path.resolve(process.cwd(), opts.video);

      let segments: VideoSegmentInput[];
      let fileTitle: string | undefined;
      let fileDescription: string | undefined;

      if (opts.playwrightReport) {
        // ── Playwright report path ──
        const { segmentsFromPlaywrightReport } = await import("./pipeline/playwright-report.js");
        try {
          segments = segmentsFromPlaywrightReport({
            reportPath: path.resolve(process.cwd(), opts.playwrightReport),
            testTitle: opts.testTitle,
            narration: opts.narrationFile
              ? path.resolve(process.cwd(), opts.narrationFile)
              : undefined,
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error(`Failed to parse Playwright report: ${message}`);
          process.exit(1);
        }
      } else {
        // ── Segments JSON path ──
        const segmentsPath = path.resolve(process.cwd(), opts.segments!);

        if (!fs.existsSync(segmentsPath)) {
          console.error(`Segments file not found: ${segmentsPath}`);
          process.exit(1);
        }

        try {
          const raw = JSON.parse(fs.readFileSync(segmentsPath, "utf-8"));
          if (Array.isArray(raw)) {
            segments = raw;
          } else if (raw.segments && Array.isArray(raw.segments)) {
            segments = raw.segments;
            fileTitle = raw.title;
            fileDescription = raw.description;
          } else {
            console.error("Segments file must be a JSON array or an object with a 'segments' array");
            process.exit(1);
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error(`Failed to parse segments file: ${message}`);
          process.exit(1);
        }
      }

      // CLI flags override file-level title/description
      const title = opts.title ?? fileTitle;
      const description = opts.description ?? fileDescription;

      // Default output path
      const outputPath = opts.output
        ? path.resolve(process.cwd(), opts.output)
        : undefined;
      const finalOutput = outputPath ?? path.join(
        loadConfig().paths.output,
        `${(title ?? path.basename(videoPath, path.extname(videoPath))).replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase()}.mp4`,
      );

      console.log(`\nProcessing: ${path.basename(videoPath)} (${segments.length} segment(s))\n`);

      const result = await processVideo({
        videoPath,
        segments,
        outputPath: finalOutput,
        title,
        description,
        voiceId: opts.voice,
        narration: opts.narration === false ? false : undefined,
        subtitles: opts.subtitles === false ? false : undefined,
        noCache: !opts.cache,
        thumbnail: opts.thumbnail ? Number(opts.thumbnail) : undefined,
      });

      if (opts.json) {
        process.stdout.write(JSON.stringify(result, null, 2) + "\n");
      }

      if (!result.success) {
        if (!opts.json) {
          console.error(`\nFailed: ${result.error}\n`);
        }
        process.exit(1);
      }

      if (!opts.json) {
        console.log();
      }
    },
  );

// ─── Process Batch ──────────────────────────────────────────────────────────

program
  .command("process-batch")
  .description("Process multiple videos from a manifest file (shared config + warm TTS cache)")
  .requiredOption("--manifest <path>", "Path to batch manifest JSON file")
  .option("--no-narration", "Skip TTS narration for all videos")
  .option("--no-subtitles", "Skip subtitle burn-in for all videos")
  .option("--no-cache", "Force regenerate TTS audio")
  .option("--json", "Output result as JSON to stdout (progress goes to stderr)")
  .action(
    async (opts: {
      manifest: string;
      narration: boolean;
      subtitles: boolean;
      cache: boolean;
      json?: boolean;
    }) => {
      if (opts.json) {
        const util = await import("node:util");
        console.log = (...args: unknown[]) => {
          process.stderr.write(util.format(...args) + "\n");
        };
      }

      const manifestPath = path.resolve(process.cwd(), opts.manifest);
      if (!fs.existsSync(manifestPath)) {
        console.error(`Manifest file not found: ${manifestPath}`);
        process.exit(1);
      }

      let manifest: BatchManifest;
      try {
        manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`Failed to parse manifest file: ${message}`);
        process.exit(1);
      }

      if (!manifest.videos || !Array.isArray(manifest.videos)) {
        console.error("Manifest must have a 'videos' array");
        process.exit(1);
      }

      // CLI flags override manifest-level defaults
      if (opts.narration === false) manifest.narration = false;
      if (opts.subtitles === false) manifest.subtitles = false;

      console.log(`\nBatch processing ${manifest.videos.length} video(s)...\n`);

      const result = await processBatch(manifest, {
        noCache: !opts.cache,
      });

      if (opts.json) {
        process.stdout.write(JSON.stringify(result, null, 2) + "\n");
      } else {
        console.log(`\nBatch complete: ${result.succeeded}/${result.totalVideos} succeeded`);
        if (result.failed > 0) {
          for (const r of result.results) {
            if (!r.result.success) {
              console.error(`  Failed: ${r.video} — ${r.result.error}`);
            }
          }
        }
      }

      if (!result.success) {
        process.exit(1);
      }
    },
  );

// ─── List ────────────────────────────────────────────────────────────────────

program
  .command("list")
  .description("Show all .demo.md scripts with status")
  .action(async () => {
    const config = loadConfig();
    const scriptsDir = config.paths.scripts;

    if (!fs.existsSync(scriptsDir)) {
      console.log("No scripts directory found. Run: demoreel init");
      return;
    }

    console.log("\nDemo scripts:\n");

    function walk(dir: string, prefix = ""): void {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(fullPath, `${prefix}${entry.name}/`);
        } else if (entry.name.endsWith(".demo.md")) {
          try {
            const script = parseMarkdown(fullPath);
            const setupCount = script.segments.filter((s) => s.isSetup).length;
            const contentCount = script.segments.filter((s) => !s.isSetup).length;
            const actionCount = script.segments.reduce(
              (sum, s) => sum + s.actions.length,
              0,
            );
            const scriptId = `${prefix}${entry.name.replace(".demo.md", "")}`;
            const hasHooks = script.hooksPath ? " [hooks]" : "";
            const setupLabel = setupCount > 0 ? `, ${setupCount} setup` : "";
            console.log(
              `  ${scriptId}  (${contentCount} content${setupLabel}, ${actionCount} actions)${hasHooks}`,
            );
            console.log(`    ${script.meta.description}`);
          } catch {
            const scriptId = `${prefix}${entry.name}`;
            console.log(`  ${scriptId}  - parse error`);
          }
        }
      }
    }

    walk(scriptsDir);
    console.log();
  });

// ─── Clean ───────────────────────────────────────────────────────────────────

program
  .command("clean")
  .description("Clear .cache/ directory")
  .action(async () => {
    const config = loadConfig();
    if (fs.existsSync(config.paths.cache)) {
      fs.rmSync(config.paths.cache, { recursive: true, force: true });
      console.log("Cache cleared.");
    } else {
      console.log("No cache to clear.");
    }
  });

// ─── Narration Commands ──────────────────────────────────────────────────────

const narrationCmd = program
  .command("narration")
  .description("E2E narration tools");

narrationCmd
  .command("build")
  .description("Build .timings.json from narration word counts")
  .option("--dir <path>", "Narrations directory", "narrations")
  .action((opts: { dir: string }) => {
    const narrationsDir = path.resolve(process.cwd(), opts.dir);
    if (!fs.existsSync(narrationsDir)) {
      console.error(`Narrations directory not found: ${narrationsDir}`);
      console.error("Run: demoreel init --e2e");
      process.exit(1);
    }
    const outputPath = path.join(narrationsDir, ".timings.json");
    console.log("\nBuilding narration timings...\n");
    buildTimings(narrationsDir, outputPath);
  });

narrationCmd
  .command("check")
  .description("Check narration staleness against spec files")
  .option("--dir <path>", "Narrations directory", "narrations")
  .option("--specs <path>", "Specs directory", "e2e/specs")
  .option("--update", "Update specHash values instead of just checking")
  .action((opts: { dir: string; specs: string; update?: boolean }) => {
    const narrationsDir = path.resolve(process.cwd(), opts.dir);
    const specsDir = path.resolve(process.cwd(), opts.specs);

    if (!fs.existsSync(narrationsDir)) {
      console.error(`Narrations directory not found: ${narrationsDir}`);
      process.exit(1);
    }
    if (!fs.existsSync(specsDir)) {
      console.error(`Specs directory not found: ${specsDir}`);
      process.exit(1);
    }

    console.log("\nChecking narrations...\n");

    if (opts.update) {
      updateHashes(narrationsDir, specsDir);
    } else {
      const result = checkNarrations(narrationsDir, specsDir);
      console.log(
        `\n${result.upToDate.length} up-to-date, ${result.stale.length} stale, ${result.missing.length} missing (${result.total} specs total)`,
      );
      if (result.stale.length > 0 || result.missing.length > 0) {
        process.exit(1);
      }
    }
  });

narrationCmd
  .command("process")
  .description("Post-process E2E recordings with TTS audio, subtitles, and chapters")
  .option("--dir <path>", "Narrations directory", "narrations")
  .option("--output <path>", "Output directory")
  .option("--no-cache", "Force regenerate TTS audio")
  .option("--spec <name>", "Process only recordings for this spec")
  .action(
    async (opts: { dir: string; output?: string; cache: boolean; spec?: string }) => {
      const narrationsDir = path.resolve(process.cwd(), opts.dir);
      if (!fs.existsSync(narrationsDir)) {
        console.error(`Narrations directory not found: ${narrationsDir}`);
        console.error("Run: demoreel init --e2e");
        process.exit(1);
      }

      console.log("\nPost-processing E2E recordings...\n");

      const result = await processRecordings({
        narrationsDir,
        outputDir: opts.output ? path.resolve(process.cwd(), opts.output) : undefined,
        noCache: !opts.cache,
        spec: opts.spec,
      });

      if (result.processed.length > 0) {
        console.log(`\nProcessed ${result.processed.length} recording(s):`);
        for (const r of result.processed) {
          console.log(`  ${r.testTitle} → ${r.outputVideoPath}`);
        }
      }

      if (result.skipped.length > 0) {
        console.log(`\nSkipped ${result.skipped.length}:`);
        for (const s of result.skipped) {
          console.log(`  ${s}`);
        }
      }

      if (result.errors.length > 0) {
        console.log(`\nErrors (${result.errors.length}):`);
        for (const e of result.errors) {
          console.log(`  ${e.testTitle}: ${e.error}`);
        }
        process.exit(1);
      }

      if (result.processed.length === 0) {
        console.log("No recordings processed. Make sure you ran tests with DEMO_RECORD=1.");
        process.exit(1);
      }

      console.log();
    },
  );

program.parse();
