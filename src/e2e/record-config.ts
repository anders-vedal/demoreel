import type { PlaywrightTestConfig } from "@playwright/test";

/**
 * Modify a Playwright config for demo recording mode.
 *
 * When DEMO_RECORD=1 is set:
 * - Timeout is increased to 300s (accommodates pace() delays)
 * - Retries are disabled (no point retrying a recording)
 * - Workers set to 1 (sequential for clean video capture)
 * - Video recording is always on
 *
 * When DEMO_RECORD is not set, the config is returned unchanged.
 *
 * Usage in playwright.config.ts:
 * ```typescript
 * import { defineConfig } from '@playwright/test';
 * import { demoscriptRecordConfig } from 'demoscript/playwright';
 *
 * export default demoscriptRecordConfig(defineConfig({
 *   testDir: './e2e',
 *   // ... normal config
 * }));
 * ```
 */
export function demoscriptRecordConfig(
  baseConfig: PlaywrightTestConfig,
  options?: { timeout?: number },
): PlaywrightTestConfig {
  const demoRecord = process.env.DEMO_RECORD === "1";
  if (!demoRecord) return baseConfig;

  return {
    ...baseConfig,
    timeout: options?.timeout ?? 300_000,
    retries: 0,
    workers: 1,
    use: {
      ...baseConfig.use,
      video: "on",
    },
  };
}
