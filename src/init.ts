import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Resolve the templates/ directory relative to the package install location */
function getTemplatesDir(): string {
  // In dist/init.js, templates/ is at ../../templates/
  const fromDist = path.resolve(__dirname, "..", "templates");
  if (fs.existsSync(fromDist)) return fromDist;
  // In src/init.ts (dev mode with tsx), templates/ is at ../templates/
  const fromSrc = path.resolve(__dirname, "..", "templates");
  return fromSrc;
}

/** Resolve the skills/ directory relative to the package install location */
function getSkillsDir(): string {
  const fromDist = path.resolve(__dirname, "..", "skills");
  if (fs.existsSync(fromDist)) return fromDist;
  const fromSrc = path.resolve(__dirname, "..", "skills");
  return fromSrc;
}

interface InitOptions {
  yes?: boolean;
  skipE2e?: boolean;
  forceE2e?: boolean;
}

export interface InitResult {
  projectRoot: string;
  created: string[];
  skipped: string[];
  playwrightDetected: boolean;
  e2eSetup: boolean;
  skillsInstalled: boolean;
}

/**
 * Initialize demoscript in the current project.
 *
 * Creates directory structure, config files, and optionally installs
 * Claude skills and E2E narration support.
 */
export async function initProject(
  projectRoot: string,
  options: InitOptions = {},
): Promise<InitResult> {
  const created: string[] = [];
  const skipped: string[] = [];

  // --- Detect project features ---
  const hasPlaywright = fs.existsSync(path.join(projectRoot, "playwright.config.ts"))
    || fs.existsSync(path.join(projectRoot, "playwright.config.js"));
  const hasClaude = fs.existsSync(path.join(projectRoot, ".claude"));

  // --- Create demo directories ---
  const dirs = [
    "demos/scripts",
    "demos/.cache",
    "demos/output",
  ];

  for (const dir of dirs) {
    const fullPath = path.join(projectRoot, dir);
    if (!fs.existsSync(fullPath)) {
      fs.mkdirSync(fullPath, { recursive: true });
      created.push(dir + "/");
    } else {
      skipped.push(dir + "/");
    }
  }

  // --- Create demoscript.config.ts ---
  const configPath = path.join(projectRoot, "demoscript.config.ts");
  if (!fs.existsSync(configPath)) {
    // Detect a baseUrl from existing vite/playwright config
    let baseUrl = "http://localhost:3000";
    try {
      const pkgPath = path.join(projectRoot, "package.json");
      if (fs.existsSync(pkgPath)) {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8"));
        // Try to guess from scripts
        const devScript = pkg.scripts?.dev ?? "";
        const portMatch = devScript.match(/--port\s+(\d+)/);
        if (portMatch) {
          baseUrl = `http://localhost:${portMatch[1]}`;
        }
      }
    } catch { /* ignore */ }

    const configContent = `import { defineConfig } from "demoscript";

export default defineConfig({
  elevenLabs: {
    apiKey: process.env.ELEVENLABS_API_KEY!,
    // voiceId: "21m00Tcm4TlvDq8ikWAM",  // Rachel (default)
    // modelId: "eleven_multilingual_v2",
  },
  baseUrl: "${baseUrl}",

  // Multi-app URL map (optional):
  // appUrls: {
  //   dashboard: "http://localhost:5173",
  //   admin: "http://localhost:5174",
  // },

  // Paths (relative to project root, all have defaults):
  // scripts: "demos/scripts",
  // output: "demos/output",
  // cache: "demos/.cache",
});
`;
    fs.writeFileSync(configPath, configContent);
    created.push("demoscript.config.ts");
  } else {
    skipped.push("demoscript.config.ts");
  }

  // --- Update .env if it exists ---
  const envPath = path.join(projectRoot, ".env");
  if (fs.existsSync(envPath)) {
    const envContent = fs.readFileSync(envPath, "utf-8");
    if (!envContent.includes("ELEVENLABS_API_KEY")) {
      fs.appendFileSync(envPath, "\n# Demoscript TTS\nELEVENLABS_API_KEY=\n");
      created.push(".env (appended ELEVENLABS_API_KEY)");
    }
  }

  // --- Update .gitignore ---
  const gitignorePath = path.join(projectRoot, ".gitignore");
  if (fs.existsSync(gitignorePath)) {
    const gitignoreContent = fs.readFileSync(gitignorePath, "utf-8");
    const additions: string[] = [];
    if (!gitignoreContent.includes("demos/.cache")) {
      additions.push("demos/.cache/");
    }
    if (!gitignoreContent.includes("demos/output")) {
      additions.push("demos/output/");
    }
    if (additions.length > 0) {
      fs.appendFileSync(
        gitignorePath,
        "\n# Demoscript\n" + additions.join("\n") + "\n",
      );
      created.push(`.gitignore (added ${additions.join(", ")})`);
    }
  }

  // --- Create example demo script ---
  const examplePath = path.join(projectRoot, "demos/scripts/example.demo.md");
  if (!fs.existsSync(examplePath)) {
    const templatesDir = getTemplatesDir();
    const templatePath = path.join(templatesDir, "example.demo.md");
    if (fs.existsSync(templatePath)) {
      fs.copyFileSync(templatePath, examplePath);
    } else {
      // Inline fallback
      fs.writeFileSync(examplePath, `---
name: example
description: Getting started demo
data_mode: mock
---

## Intro

> Welcome! This is an example demo script.

- Navigate to /
- Wait for page to fully load
- Pause 2 seconds

## Wrap Up

> That's it! Edit this script to create your own demo.

- Pause 2 seconds
`);
    }
    created.push("demos/scripts/example.demo.md");
  }

  // --- Install Claude skills ---
  let skillsInstalled = false;
  if (hasClaude) {
    const commandsDir = path.join(projectRoot, ".claude", "commands");
    fs.mkdirSync(commandsDir, { recursive: true });

    const skillsDir = getSkillsDir();
    const skills = ["create-demo.md", "create-narration.md"];

    for (const skill of skills) {
      const destPath = path.join(commandsDir, skill);
      const srcPath = path.join(skillsDir, skill);
      if (!fs.existsSync(destPath) && fs.existsSync(srcPath)) {
        fs.copyFileSync(srcPath, destPath);
        created.push(`.claude/commands/${skill}`);
        skillsInstalled = true;
      }
    }
  }

  // --- E2E narration setup ---
  let e2eSetup = false;
  if ((hasPlaywright && !options.skipE2e) || options.forceE2e) {
    const narrationsDir = path.join(projectRoot, "narrations");
    if (!fs.existsSync(narrationsDir)) {
      fs.mkdirSync(narrationsDir, { recursive: true });
      created.push("narrations/");

      // Create .gitignore for timings
      fs.writeFileSync(
        path.join(narrationsDir, ".gitignore"),
        ".timings.json\n",
      );
      created.push("narrations/.gitignore");
      e2eSetup = true;
    }
  }

  return {
    projectRoot,
    created,
    skipped,
    playwrightDetected: hasPlaywright,
    e2eSetup,
    skillsInstalled,
  };
}
