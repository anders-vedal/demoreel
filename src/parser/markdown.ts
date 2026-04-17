import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import type { Script, ScriptMeta, Segment } from "../types.js";
import { parseAction, ParseError } from "./actions.js";

export function toKebabCase(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function validateMeta(data: Record<string, unknown>): ScriptMeta {
  if (!data.name || typeof data.name !== "string") {
    throw new ParseError("Missing required frontmatter field: name", "", undefined);
  }
  if (!data.description || typeof data.description !== "string") {
    throw new ParseError("Missing required frontmatter field: description", "", undefined);
  }
  return {
    name: data.name as string,
    app: typeof data.app === "string" ? data.app : undefined,
    description: data.description as string,
    url: typeof data.url === "string" ? data.url : undefined,
    data_mode: data.data_mode === "live" ? "live" : "mock",
  };
}

export function parseSegments(content: string): Segment[] {
  const segments: Segment[] = [];
  const parts = content.split(/^## /m);

  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;

    const lines = trimmed.split("\n");
    const heading = lines[0].trim();
    const id = toKebabCase(heading);

    const narrationLines: string[] = [];
    const actionLines: { text: string; lineNum: number }[] = [];

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (line.startsWith("> ")) {
        narrationLines.push(line.slice(2).trim());
      } else if (line.startsWith(">")) {
        narrationLines.push(line.slice(1).trim());
      } else if (line.startsWith("- ")) {
        actionLines.push({ text: line.slice(2).trim(), lineNum: i + 1 });
      }
    }

    const narration = narrationLines.join(" ").trim();
    const actions = actionLines.map(({ text, lineNum }) => parseAction(text, lineNum));

    if (!narration && actions.length === 0) continue;

    segments.push({
      id,
      heading,
      narration,
      actions,
      isSetup: !narration,
    });
  }

  return segments;
}

export function parseMarkdown(filePath: string): Script {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Script file not found: ${filePath}`);
  }

  const raw = fs.readFileSync(filePath, "utf-8");
  const { data, content } = matter(raw);
  const meta = validateMeta(data as Record<string, unknown>);
  const segments = parseSegments(content);

  const dir = path.dirname(filePath);
  const base = path.basename(filePath, ".demo.md");
  const hooksFile = path.join(dir, `${base}.hooks.ts`);
  const hooksPath = fs.existsSync(hooksFile) ? hooksFile : undefined;

  return { meta, segments, filePath, hooksPath };
}
