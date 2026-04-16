import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Page } from "@playwright/test";
import type { AudioSegment, DemoConfig, HooksMap, RecordingResult, Script, SegmentTiming } from "../types.js";
import { launch, createContext, closeContext } from "../playwright/browser.js";
import { executeAction } from "../playwright/actions.js";

const PAUSE_BEFORE_MS = 500;
const PAUSE_AFTER_MS = 800;

async function loadHooks(script: Script): Promise<HooksMap | undefined> {
  if (!script.hooksPath) return undefined;
  const mod = await import(pathToFileURL(script.hooksPath).href);
  return mod.hooks as HooksMap;
}

/**
 * Collect hook names invoked by setup segments so we can re-apply
 * route interceptions on the recording context.
 */
function getSetupHookNames(script: Script): string[] {
  return script.segments
    .filter((s) => s.isSetup)
    .flatMap((s) => s.actions)
    .filter((a) => a.type === "run_hook" && a.hookName)
    .map((a) => a.hookName!);
}

async function reapplyHooks(
  page: Page,
  hooks: HooksMap | undefined,
  hookNames: string[],
): Promise<void> {
  if (!hooks) return;
  for (const name of hookNames) {
    if (hooks[name]) {
      await hooks[name](page);
    }
  }
}

export async function record(
  script: Script,
  audioSegments: AudioSegment[],
  config: DemoConfig,
  options?: { headless?: boolean; baseUrl?: string },
): Promise<RecordingResult> {
  const timestamp = Date.now();
  const videoDir = path.join(config.paths.videoCache, script.meta.name, String(timestamp));
  fs.mkdirSync(videoDir, { recursive: true });

  const baseUrl = options?.baseUrl ?? config.baseUrl;
  const hooks = await loadHooks(script);
  const audioMap = new Map(audioSegments.map((a) => [a.segmentId, a]));

  const setupSegments = script.segments.filter((s) => s.isSetup);
  const contentSegments = script.segments.filter((s) => !s.isSetup);
  const setupHookNames = getSetupHookNames(script);

  const headless = options?.headless ?? true;
  const browser = await launch(headless);
  const segmentTimings: SegmentTiming[] = [];
  let recordingStartMs = 0;
  let videoPath = "";

  try {
    // --- Phase 1: Setup (no video recording) ---
    if (setupSegments.length > 0) {
      const setup = await createContext(browser, {
        resolution: config.resolution,
        recordVideo: false,
        baseURL: baseUrl,
      });

      await setup.page.goto(baseUrl);
      await setup.page.waitForLoadState("networkidle");

      for (const segment of setupSegments) {
        for (const action of segment.actions) {
          await executeAction(setup.page, action, hooks);
        }
      }

      const state = await setup.context.storageState();
      await closeContext(setup.context);

      // --- Phase 2: Content (video recording ON) ---
      const recording = await createContext(browser, {
        resolution: config.resolution,
        recordVideo: true,
        videoDir,
        baseURL: baseUrl,
        storageState: state,
      });

      await recording.page.goto(baseUrl, { waitUntil: "domcontentloaded" });
      await reapplyHooks(recording.page, hooks, setupHookNames);

      recordingStartMs = Date.now();
      await recording.page.goto(baseUrl);
      await recording.page.waitForLoadState("networkidle");

      for (const segment of contentSegments) {
        const segmentStart = Date.now();
        const audio = audioMap.get(segment.id);
        const targetDuration = audio
          ? audio.durationMs + PAUSE_BEFORE_MS + PAUSE_AFTER_MS
          : Math.max(segment.actions.length * 2000, 3000);

        await recording.page.waitForTimeout(PAUSE_BEFORE_MS);

        for (const action of segment.actions) {
          await executeAction(recording.page, action, hooks);
        }

        const elapsed = Date.now() - segmentStart;
        const remaining = targetDuration - elapsed;
        if (remaining > 0) {
          await recording.page.waitForTimeout(remaining);
        }

        segmentTimings.push({
          segmentId: segment.id,
          startMs: segmentStart,
          endMs: Date.now(),
        });
      }

      await closeContext(recording.context);
    } else {
      // --- No setup segments — single-phase recording ---
      const session = await createContext(browser, {
        resolution: config.resolution,
        recordVideo: true,
        videoDir,
        baseURL: baseUrl,
      });

      recordingStartMs = Date.now();
      await session.page.goto(baseUrl);
      await session.page.waitForLoadState("networkidle");

      for (const segment of contentSegments) {
        const segmentStart = Date.now();
        const audio = audioMap.get(segment.id);
        const targetDuration = audio
          ? audio.durationMs + PAUSE_BEFORE_MS + PAUSE_AFTER_MS
          : Math.max(segment.actions.length * 2000, 3000);

        await session.page.waitForTimeout(PAUSE_BEFORE_MS);

        for (const action of segment.actions) {
          await executeAction(session.page, action, hooks);
        }

        const elapsed = Date.now() - segmentStart;
        const remaining = targetDuration - elapsed;
        if (remaining > 0) {
          await session.page.waitForTimeout(remaining);
        }

        segmentTimings.push({
          segmentId: segment.id,
          startMs: segmentStart,
          endMs: Date.now(),
        });
      }

      await closeContext(session.context);
    }
  } finally {
    await browser.close();
  }

  const videoFiles = fs.readdirSync(videoDir).filter((f) => f.endsWith(".webm"));
  if (videoFiles.length === 0) {
    throw new Error("No video file produced. Check Playwright video recording setup.");
  }
  videoPath = path.join(videoDir, videoFiles[0]);

  return {
    videoPath,
    recordingStartMs,
    segments: segmentTimings,
  };
}
