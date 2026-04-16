import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export interface NarrationSection {
  /** ## heading — must match the test name exactly */
  label: string;
  /** Joined blockquote text (narration content for TTS) */
  narrationText: string;
}

export interface ParsedNarration {
  /** From frontmatter `spec:` field */
  specFile: string;
  /** From `# Title` heading */
  title: string;
  /** Text between # title and first ## section */
  description: string;
  sections: NarrationSection[];
}

/**
 * Parse a single .narration.md file into structured narration data.
 *
 * Extracts frontmatter spec reference, title, description, and per-section
 * narration text from blockquotes. Section headings (##) must match test names.
 */
export function parseNarrationFile(filePath: string): ParsedNarration {
  const content = readFileSync(filePath, "utf8");

  // Extract frontmatter
  const fmMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  let specFile = "";
  if (fmMatch) {
    const specLine = fmMatch[1].split(/\r?\n/).find((l) => l.startsWith("spec:"));
    specFile = specLine?.split(":").slice(1).join(":").trim() ?? "";
  }

  const body = fmMatch ? content.slice(fmMatch[0].length) : content;
  const lines = body.split(/\r?\n/);

  let title = "";
  let description = "";
  let inDescription = false;
  const descLines: string[] = [];

  const sections: NarrationSection[] = [];
  let currentLabel = "";
  let currentNarration: string[] = [];

  const flushSection = () => {
    if (currentLabel && currentNarration.length > 0) {
      sections.push({
        label: currentLabel,
        narrationText: currentNarration.join(" "),
      });
    }
    currentNarration = [];
  };

  for (const line of lines) {
    // # Title (h1)
    if (!title && line.startsWith("# ") && !line.startsWith("## ")) {
      title = line.slice(2).trim();
      inDescription = true;
      continue;
    }

    // ## Section heading
    if (line.startsWith("## ")) {
      if (inDescription) {
        description = descLines.join(" ").trim();
        inDescription = false;
      }
      flushSection();
      currentLabel = line.slice(3).trim();
      continue;
    }

    // Description text (between # and first ##)
    if (inDescription) {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith(">")) {
        descLines.push(trimmed);
      }
      continue;
    }

    // Blockquote narration text
    if (line.startsWith("> ")) {
      const text = line.slice(2).trim();
      if (text) currentNarration.push(text);
    }
  }

  // Flush last section
  if (inDescription) {
    description = descLines.join(" ").trim();
  }
  flushSection();

  return { specFile, title, description, sections };
}

/**
 * Parse all .narration.md files in a directory.
 */
export function parseAllNarrations(narrationsDir: string): ParsedNarration[] {
  const files = readdirSync(narrationsDir).filter((f) => f.endsWith(".narration.md"));
  return files.map((f) => parseNarrationFile(join(narrationsDir, f)));
}
