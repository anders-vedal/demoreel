---
description: Generate narration files for existing Playwright E2E specs
argument-hint: Spec file path, e.g. "e2e/specs/dashboard.spec.ts"
model: opus
---

# Create E2E Narration

You are helping a developer create narration files (`.narration.md`) for existing Playwright E2E test specs. These narration files provide voiceover text that plays over recorded test runs.

User's request: $ARGUMENTS

## How This Works

The E2E narration system works alongside existing Playwright tests:
1. `.narration.md` files contain voiceover text for each test
2. `markVideoStart()` records the video start time; `pace()` pauses for narration and records timing markers
3. `DEMO_RECORD=1` enables recording mode (video on, increased timeouts)
4. `flushMarkers()` writes `.markers.json` with timing data at test suite end
5. `demoreel narration process` post-processes recordings: generates TTS audio, burns subtitles, adds chapters → polished MP4

## Your Process

### 1. Find the Spec File

If the user provided a spec file path, read it. If they described a feature, search the project's test directory for matching spec files.

### 2. Read and Understand the Spec

Read the full spec file. For each `test("...", ...)` block, understand:
- What feature is being tested
- What assertions are made
- What the user flow looks like
- What the viewer would see on screen

### 3. Create the Narration File

Create `narrations/<spec-name>.narration.md` (matching the spec file name without `.spec.ts`).

#### Format

```markdown
---
spec: <spec-filename>.spec.ts
specHash: <sha256 of spec file content>
lastUpdated: <today's date YYYY-MM-DD>
---

# Suite Title

Brief overview of what this test suite covers (1-2 sentences).

## exact test name from test("...")

> Narration text that explains what is happening on screen.
> 2-4 sentences per test, conversational but professional.
> Focus on the "why" and "what you're seeing", not the test mechanics.
```

**Critical**: The `## headings` must **exactly** match the test name strings passed to `test("...")` in the spec file. This is how the timing system maps narrations to tests.

### 4. Compute specHash

Calculate the SHA-256 hash of the spec file content:
```bash
sha256sum <spec-file>
```

Put this in the frontmatter's `specHash` field. This enables staleness detection — when the spec changes, `demoreel narration check` will flag the narration as needing review.

### 5. Suggest pace() Integration

Show the developer exactly where to add `markVideoStart()`, `pace()`, and `flushMarkers()` calls. `pace()` should go after primary assertions, when the screen is in a clean visible state:

```typescript
import { pace, markVideoStart, flushMarkers } from 'demoreel/playwright';

test.beforeEach(async ({ page }, testInfo) => {
  await markVideoStart(page, testInfo.titlePath[0], testInfo.title);
});

test.afterAll(() => {
  flushMarkers();
});

test('dashboard loads with metrics', async ({ page }) => {
  await page.goto('/dashboard');
  await expect(page.locator('h1')).toBeVisible();
  // ... assertions ...
  await pace(page, 'dashboard loads with metrics');
});
```

### 6. Build Timings

After creating the narration file, run:
```bash
npx demoreel narration build
```

This generates `.timings.json` from word counts, which `pace()` reads at runtime.

## Narration Writing Guidelines

- **Explain the business value**, not the test mechanics
  - Good: "The dashboard shows real-time health metrics for your documentation."
  - Bad: "This test asserts that the h1 element is visible."
- **2-4 sentences per test** — enough for 5-15 seconds of speech
- **Connect to what's visible** — the viewer sees the test running
- **Professional but approachable** — imagine narrating for a prospect
- **Use present tense** — "The system validates..." not "The system will validate..."

## Present the Result

Show the user:
- The narration file path
- Number of sections created
- Estimated total narration duration
- Where to add `markVideoStart()`, `pace()`, and `flushMarkers()` calls (with line numbers)
- Next steps: `demoreel narration build` → `DEMO_RECORD=1 npx playwright test` → `demoreel narration process`
