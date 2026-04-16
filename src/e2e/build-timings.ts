import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const WORDS_PER_SECOND = 2.5; // ~150 wpm — natural narration pace
const BUFFER_MS = 1500; // breathing room per section
const MIN_PACE_MS = 2000; // minimum pause even for short narrations

interface SectionTiming {
  label: string;
  wordCount: number;
  durationMs: number;
}

function parseNarration(content: string): { spec: string; sections: SectionTiming[] } {
  // Extract spec from frontmatter
  const fmMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  let spec = "";
  if (fmMatch) {
    const specLine = fmMatch[1].split(/\r?\n/).find((l) => l.startsWith("spec:"));
    spec = specLine?.split(":").slice(1).join(":").trim() ?? "";
  }

  const sections: SectionTiming[] = [];
  let currentLabel = "";
  let currentWords: string[] = [];

  const flushSection = () => {
    if (currentLabel && currentWords.length > 0) {
      const wordCount = currentWords.length;
      const speakingMs = Math.round((wordCount / WORDS_PER_SECOND) * 1000);
      const durationMs = Math.max(MIN_PACE_MS, speakingMs + BUFFER_MS);
      sections.push({ label: currentLabel, wordCount, durationMs });
    }
    currentWords = [];
  };

  // Skip frontmatter
  const body = fmMatch ? content.slice(fmMatch[0].length) : content;

  for (const line of body.split(/\r?\n/)) {
    if (line.startsWith("## ")) {
      flushSection();
      currentLabel = line.slice(3).trim();
      continue;
    }
    if (line.startsWith("> ")) {
      const text = line.slice(2).trim();
      currentWords.push(...text.split(/\s+/).filter(Boolean));
    }
  }
  flushSection();

  return { spec, sections };
}

/**
 * Build .timings.json from narration files.
 *
 * Estimates speaking duration from word count (~150 wpm).
 * Returns the timings map and optionally writes to outputPath.
 */
export function buildTimings(
  narrationsDir: string,
  outputPath?: string,
  options?: { quiet?: boolean },
): Record<string, Record<string, number>> {
  const narrationFiles = readdirSync(narrationsDir).filter((f) =>
    f.endsWith(".narration.md"),
  );

  const timings: Record<string, Record<string, number>> = {};

  for (const file of narrationFiles) {
    const content = readFileSync(join(narrationsDir, file), "utf8");
    const parsed = parseNarration(content);
    const specKey = file.replace(".narration.md", "");

    const sectionMap: Record<string, number> = {};
    for (const s of parsed.sections) {
      sectionMap[s.label] = s.durationMs;
    }
    timings[specKey] = sectionMap;

    if (!options?.quiet) {
      const totalMs = parsed.sections.reduce((sum, s) => sum + s.durationMs, 0);
      console.log(
        `  ${file}  ${parsed.sections.length} sections, ${(totalMs / 1000).toFixed(1)}s total`,
      );
    }
  }

  if (outputPath) {
    writeFileSync(outputPath, JSON.stringify(timings, null, 2) + "\n", "utf8");
    if (!options?.quiet) {
      console.log(`\nWrote ${outputPath}`);
    }
  }

  return timings;
}
