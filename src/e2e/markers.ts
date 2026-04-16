import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";

export interface PaceMarker {
  label: string;
  /** Wall-clock ms when pace() was called */
  timestampMs: number;
  /** How long the pause lasted (ms) */
  durationMs: number;
}

export interface TestRecording {
  specFile: string;
  testTitle: string;
  /** Wall-clock ms when markVideoStart() was called (approximate video start) */
  videoStartMs: number;
  /** Path to the Playwright video file, if available */
  videoPath: string | null;
  markers: PaceMarker[];
}

export interface MarkersFile {
  createdAt: string;
  recordings: TestRecording[];
}

/** Accumulated recordings for the current process */
let _recordings: TestRecording[] = [];

/**
 * Mark the start of a video recording for a test.
 *
 * Call this in `beforeEach` or at the start of each test when `DEMO_RECORD=1`.
 * Records the approximate video start time and captures the video path if available.
 */
export async function markVideoStart(page: Page, specFile: string, testTitle: string): Promise<void> {
  let videoPath: string | null = null;
  try {
    videoPath = await page.video()?.path() ?? null;
  } catch {
    // video() may not be available yet — that's fine
  }

  _recordings.push({
    specFile,
    testTitle,
    videoStartMs: Date.now(),
    videoPath,
    markers: [],
  });
}

/**
 * Record a pace marker. Called internally by pace() — not part of the public API.
 */
export function addMarker(label: string, timestampMs: number, durationMs: number): void {
  const current = _recordings[_recordings.length - 1];
  if (!current) return;
  current.markers.push({ label, timestampMs, durationMs });
}

/**
 * Update the video path for the current recording.
 *
 * Playwright may not have the video path ready at markVideoStart() time.
 * Call this before flushMarkers() (e.g. in afterEach) to capture it.
 */
export async function updateVideoPath(page: Page): Promise<void> {
  const current = _recordings[_recordings.length - 1];
  if (!current || current.videoPath) return;
  try {
    current.videoPath = await page.video()?.path() ?? null;
  } catch {
    // ignore
  }
}

/**
 * Write all accumulated recordings to a .markers.json file.
 *
 * Call this in globalTeardown or a final afterAll block.
 * Default output: narrations/.markers.json
 */
export function flushMarkers(outputDir?: string): void {
  if (_recordings.length === 0) return;

  const dir = outputDir ?? join(process.cwd(), "narrations");
  const markersFile: MarkersFile = {
    createdAt: new Date().toISOString(),
    recordings: _recordings,
  };

  writeFileSync(join(dir, ".markers.json"), JSON.stringify(markersFile, null, 2));
}

/** Clear all accumulated recordings (useful for testing) */
export function resetMarkers(): void {
  _recordings = [];
}
