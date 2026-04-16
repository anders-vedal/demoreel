import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

function sha256(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

function parseFrontmatter(content: string): {
  meta: Record<string, string>;
  body: string;
} {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { meta: {}, body: content };

  const meta: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx > 0) {
      meta[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
  }
  return { meta, body: match[2] };
}

function replaceFrontmatterField(
  content: string,
  field: string,
  value: string,
): string {
  const match = content.match(/^(---\r?\n)([\s\S]*?)(\r?\n---)/);
  if (!match) return content;

  const lines = match[2].split(/\r?\n/);
  let found = false;
  const updated = lines.map((line) => {
    if (line.startsWith(`${field}:`)) {
      found = true;
      return `${field}: ${value}`;
    }
    return line;
  });
  if (!found) updated.push(`${field}: ${value}`);

  return `${match[1]}${updated.join("\n")}${match[3]}${content.slice(match[0].length)}`;
}

export interface CheckResult {
  stale: string[];
  missing: string[];
  upToDate: string[];
  total: number;
}

/**
 * Check narration files for staleness against their spec files.
 * Returns lists of stale, missing, and up-to-date narrations.
 */
export function checkNarrations(
  narrationsDir: string,
  specsDir: string,
  options?: { quiet?: boolean },
): CheckResult {
  const specs = readdirSync(specsDir).filter((f) => f.endsWith(".spec.ts"));
  const narrations = existsSync(narrationsDir)
    ? readdirSync(narrationsDir).filter((f) => f.endsWith(".narration.md"))
    : [];

  const narrationMap = new Map(
    narrations.map((n) => [n.replace(".narration.md", ""), n]),
  );

  const stale: string[] = [];
  const missing: string[] = [];
  const upToDate: string[] = [];

  for (const specFile of specs) {
    const specName = specFile.replace(".spec.ts", "");
    const narrationFile = narrationMap.get(specName);

    if (!narrationFile) {
      if (!options?.quiet) {
        console.log(`  MISSING   ${specFile}  — no narration file`);
      }
      missing.push(specFile);
      continue;
    }

    const specContent = readFileSync(join(specsDir, specFile), "utf8");
    const currentHash = sha256(specContent);

    const narrationPath = join(narrationsDir, narrationFile);
    const narrationContent = readFileSync(narrationPath, "utf8");
    const { meta } = parseFrontmatter(narrationContent);
    const storedHash = meta.specHash || "";

    if (storedHash !== currentHash) {
      if (!options?.quiet) {
        console.log(
          `  STALE     ${narrationFile}  — spec changed, narration needs review`,
        );
      }
      stale.push(narrationFile);
    } else {
      if (!options?.quiet) {
        console.log(`  OK        ${narrationFile}`);
      }
      upToDate.push(narrationFile);
    }

    narrationMap.delete(specName);
  }

  return { stale, missing, upToDate, total: specs.length };
}

/**
 * Update all specHash values in narration files.
 */
export function updateHashes(
  narrationsDir: string,
  specsDir: string,
  options?: { quiet?: boolean },
): { updated: string[]; unchanged: string[] } {
  const specs = readdirSync(specsDir).filter((f) => f.endsWith(".spec.ts"));
  const narrations = existsSync(narrationsDir)
    ? readdirSync(narrationsDir).filter((f) => f.endsWith(".narration.md"))
    : [];

  const narrationMap = new Map(
    narrations.map((n) => [n.replace(".narration.md", ""), n]),
  );

  const updated: string[] = [];
  const unchanged: string[] = [];

  for (const specFile of specs) {
    const specName = specFile.replace(".spec.ts", "");
    const narrationFile = narrationMap.get(specName);
    if (!narrationFile) continue;

    const specContent = readFileSync(join(specsDir, specFile), "utf8");
    const currentHash = sha256(specContent);

    const narrationPath = join(narrationsDir, narrationFile);
    const narrationContent = readFileSync(narrationPath, "utf8");
    const { meta } = parseFrontmatter(narrationContent);
    const storedHash = meta.specHash || "";

    if (storedHash !== currentHash) {
      let content = replaceFrontmatterField(narrationContent, "specHash", currentHash);
      content = replaceFrontmatterField(
        content,
        "lastUpdated",
        new Date().toISOString().slice(0, 10),
      );
      writeFileSync(narrationPath, content, "utf8");
      if (!options?.quiet) {
        console.log(`  UPDATED   ${narrationFile}`);
      }
      updated.push(narrationFile);
    } else {
      if (!options?.quiet) {
        console.log(`  OK        ${narrationFile}`);
      }
      unchanged.push(narrationFile);
    }
  }

  return { updated, unchanged };
}
