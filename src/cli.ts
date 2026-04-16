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
import type { Resolution } from "./types.js";

const pkg = { version: "1.0.0" };

const program = new Command()
  .name("demoscript")
  .description("Turn markdown scripts into production-quality demo videos with AI narration")
  .version(pkg.version);

// ─── Init ────────────────────────────────────────────────────────────────────

program
  .command("init")
  .description("Initialize demoscript in the current project")
  .option("-y, --yes", "Accept all defaults")
  .option("--skip-e2e", "Skip E2E narration setup even if Playwright detected")
  .option("--e2e", "Force E2E narration setup")
  .action(async (opts: { yes?: boolean; skipE2e?: boolean; e2e?: boolean }) => {
    const result = await initProject(process.cwd(), {
      yes: opts.yes,
      skipE2e: opts.skipE2e,
      forceE2e: opts.e2e,
    });

    console.log("\ndemoscript initialized!\n");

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
      "  1. Add your ELEVENLABS_API_KEY to .env\n" +
      "  2. Edit demos/scripts/example.demo.md\n" +
      "  3. Run: npx demoscript validate example\n" +
      "  4. Run: npx demoscript record example\n",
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
        "  2. Run: demoscript validate <script>   (dry-run actions)\n" +
        "  3. Run: demoscript narrate <script>    (generate audio)\n" +
        "  4. Run: demoscript record <script>     (full pipeline)\n",
      );
    },
  );

// ─── Validate ────────────────────────────────────────────────────────────────

program
  .command("validate <script>")
  .description("Dry-run all actions — reports pass/fail per segment")
  .action(async (scriptName: string) => {
    const config = loadConfig();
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
  .option("--no-cache", "Force regenerate all audio")
  .action(async (scriptName: string, opts: { voice?: string; cache: boolean }) => {
    const config = loadConfig({ voiceId: opts.voice });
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
  .option("--output <path>", "Output file path")
  .option("--no-cache", "Force regenerate audio")
  .option("--browser-visible", "Show browser for debugging")
  .option("--skip-validate", "Skip validation step")
  .action(
    async (
      scriptName: string,
      opts: {
        resolution: string;
        voice?: string;
        output?: string;
        cache: boolean;
        browserVisible?: boolean;
        skipValidate?: boolean;
      },
    ) => {
      await runPipeline(scriptName, {
        resolution: opts.resolution as Resolution,
        voiceId: opts.voice,
        outputPath: opts.output,
        noCache: !opts.cache,
        browserVisible: opts.browserVisible,
        skipValidate: opts.skipValidate,
      });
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
      console.log("No scripts directory found. Run: demoscript init");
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
      console.error("Run: demoscript init --e2e");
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

program.parse();
