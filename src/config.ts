import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import dotenv from "dotenv";
import type { DemoConfig, DemoreelUserConfig, Resolution, Script } from "./types.js";

const RESOLUTION_PRESETS: Record<Resolution, { width: number; height: number }> = {
  "1080p": { width: 1920, height: 1080 },
  "4k": { width: 3840, height: 2160 },
};

/** Identity function that provides type-safe config authoring in demoreel.config.ts */
export function defineConfig(config: DemoreelUserConfig): DemoreelUserConfig {
  return config;
}

/**
 * Walk up from startDir looking for a file by name.
 * Returns the full path if found, undefined otherwise.
 */
function findUp(fileName: string, startDir: string): string | undefined {
  let dir = startDir;
  while (true) {
    const candidate = path.join(dir, fileName);
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/**
 * Find the project root by looking for demoreel.config.ts/.js/.mjs,
 * or falling back to the nearest package.json.
 */
function findProjectRoot(): string {
  const cwd = process.cwd();
  const configNames = ["demoreel.config.ts", "demoreel.config.js", "demoreel.config.mjs"];

  for (const name of configNames) {
    const found = findUp(name, cwd);
    if (found) return path.dirname(found);
  }

  // Fall back to nearest package.json
  const pkg = findUp("package.json", cwd);
  if (pkg) return path.dirname(pkg);

  return cwd;
}

/**
 * Try to load demoreel.config.ts/.js/.mjs from the project root.
 */
async function loadUserConfig(projectRoot: string): Promise<DemoreelUserConfig> {
  const configNames = ["demoreel.config.ts", "demoreel.config.js", "demoreel.config.mjs"];

  for (const name of configNames) {
    const configPath = path.join(projectRoot, name);
    if (fs.existsSync(configPath)) {
      try {
        const mod = await import(pathToFileURL(configPath).href);
        return (mod.default ?? mod) as DemoreelUserConfig;
      } catch {
        // Config file exists but couldn't be loaded — fall through to env vars
      }
    }
  }

  return {};
}

/**
 * Load configuration with cascading priority:
 * 1. CLI overrides (passed as argument)
 * 2. demoreel.config.ts (typed config file)
 * 3. .env file
 * 4. Defaults
 */
export function loadConfig(overrides?: {
  resolution?: Resolution;
  voiceId?: string;
  baseUrl?: string;
  narration?: boolean;
  subtitles?: boolean;
}): DemoConfig {
  const projectRoot = findProjectRoot();

  // Load .env from project root
  dotenv.config({ path: path.join(projectRoot, ".env") });

  const resolution = overrides?.resolution ?? (process.env.DEFAULT_RESOLUTION as Resolution) ?? "1080p";

  // Build appUrls from any <NAME>_URL env vars
  const appUrls: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (key.endsWith("_URL") && key !== "BASE_URL" && value) {
      const appName = key.slice(0, -4).toLowerCase();
      appUrls[appName] = value;
    }
  }

  // Default paths relative to project root
  const scriptsDir = process.env.DEMOREEL_SCRIPTS_DIR ?? "demos/scripts";
  const cacheDir = process.env.DEMOREEL_CACHE_DIR ?? "demos/.cache";
  const outputDir = process.env.DEMOREEL_OUTPUT_DIR ?? "demos/output";

  const apiKey = process.env.ELEVENLABS_API_KEY ?? "";
  const narration = overrides?.narration ?? !!apiKey;
  const subtitles = overrides?.subtitles ?? true;

  return {
    elevenLabs: {
      apiKey,
      voiceId: overrides?.voiceId ?? process.env.ELEVENLABS_VOICE_ID ?? "21m00Tcm4TlvDq8ikWAM",
      modelId: process.env.ELEVENLABS_MODEL_ID ?? "eleven_multilingual_v2",
    },
    narration,
    subtitles,
    resolution: RESOLUTION_PRESETS[resolution] ?? RESOLUTION_PRESETS["1080p"],
    ffmpegPath: process.env.FFMPEG_PATH ?? "ffmpeg",
    dataMode: (process.env.DATA_MODE as "mock" | "live") ?? "mock",
    baseUrl: overrides?.baseUrl ?? process.env.BASE_URL ?? "http://localhost:3000",
    appUrls,
    paths: {
      root: projectRoot,
      scripts: path.resolve(projectRoot, scriptsDir),
      cache: path.resolve(projectRoot, cacheDir),
      audioCache: path.resolve(projectRoot, cacheDir, "audio"),
      videoCache: path.resolve(projectRoot, cacheDir, "video"),
      output: path.resolve(projectRoot, outputDir),
    },
  };
}

/**
 * Load config asynchronously — supports demoreel.config.ts with dynamic imports.
 * The sync loadConfig() is kept for backwards compatibility with the CLI.
 */
export async function loadConfigAsync(overrides?: {
  resolution?: Resolution;
  voiceId?: string;
  baseUrl?: string;
  narration?: boolean;
  subtitles?: boolean;
}): Promise<DemoConfig> {
  const projectRoot = findProjectRoot();

  // Load .env first
  dotenv.config({ path: path.join(projectRoot, ".env") });

  // Load user config file (overrides env vars)
  const userConfig = await loadUserConfig(projectRoot);

  const resolution =
    overrides?.resolution ??
    userConfig.resolution ??
    (process.env.DEFAULT_RESOLUTION as Resolution) ??
    "1080p";

  // Merge appUrls: env vars + user config
  const appUrls: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (key.endsWith("_URL") && key !== "BASE_URL" && value) {
      appUrls[key.slice(0, -4).toLowerCase()] = value;
    }
  }
  if (userConfig.appUrls) {
    Object.assign(appUrls, userConfig.appUrls);
  }

  const scriptsDir = userConfig.scripts ?? process.env.DEMOREEL_SCRIPTS_DIR ?? "demos/scripts";
  const cacheDir = userConfig.cache ?? process.env.DEMOREEL_CACHE_DIR ?? "demos/.cache";
  const outputDir = userConfig.output ?? process.env.DEMOREEL_OUTPUT_DIR ?? "demos/output";

  const apiKey = userConfig.elevenLabs?.apiKey ?? process.env.ELEVENLABS_API_KEY ?? "";
  const narration = overrides?.narration ?? userConfig.narration ?? !!apiKey;
  const subtitles = overrides?.subtitles ?? userConfig.subtitles ?? true;

  return {
    elevenLabs: {
      apiKey,
      voiceId:
        overrides?.voiceId ??
        userConfig.elevenLabs?.voiceId ??
        process.env.ELEVENLABS_VOICE_ID ??
        "21m00Tcm4TlvDq8ikWAM",
      modelId:
        userConfig.elevenLabs?.modelId ??
        process.env.ELEVENLABS_MODEL_ID ??
        "eleven_multilingual_v2",
    },
    narration,
    subtitles,
    resolution: RESOLUTION_PRESETS[resolution] ?? RESOLUTION_PRESETS["1080p"],
    ffmpegPath: userConfig.ffmpegPath ?? process.env.FFMPEG_PATH ?? "ffmpeg",
    dataMode: userConfig.dataMode ?? (process.env.DATA_MODE as "mock" | "live") ?? "mock",
    baseUrl: overrides?.baseUrl ?? userConfig.baseUrl ?? process.env.BASE_URL ?? "http://localhost:3000",
    appUrls,
    paths: {
      root: projectRoot,
      scripts: path.resolve(projectRoot, scriptsDir),
      cache: path.resolve(projectRoot, cacheDir),
      audioCache: path.resolve(projectRoot, cacheDir, "audio"),
      videoCache: path.resolve(projectRoot, cacheDir, "video"),
      output: path.resolve(projectRoot, outputDir),
    },
  };
}

export function resolveScriptPath(scriptName: string, config: DemoConfig): string {
  if (path.isAbsolute(scriptName)) return scriptName;
  if (scriptName.endsWith(".demo.md")) {
    return path.join(config.paths.scripts, scriptName);
  }
  return path.join(config.paths.scripts, `${scriptName}.demo.md`);
}

/** Resolve the base URL for a script: script.meta.url > appUrls[app] > baseUrl */
export function resolveBaseUrl(script: Script, config: DemoConfig): string {
  if (script.meta.url) return script.meta.url;
  if (script.meta.app && config.appUrls[script.meta.app]) {
    return config.appUrls[script.meta.app];
  }
  return config.baseUrl;
}
