import type { ActionStep } from "../types.js";

interface ActionPattern {
  regex: RegExp;
  toAction: (match: RegExpMatchArray, raw: string) => ActionStep;
}

const patterns: ActionPattern[] = [
  {
    regex: /^Navigate to\s+(.+)/i,
    toAction: (m, raw) => ({ type: "navigate", path: m[1].trim(), raw }),
  },
  {
    regex: /^Type\s+"([^"]+)"\s+into\s+.*`([^`]+)`/i,
    toAction: (m, raw) => ({ type: "type", text: m[1], selector: m[2], raw }),
  },
  {
    regex: /^Click\s+.*`([^`]+)`/i,
    toAction: (m, raw) => ({ type: "click", selector: m[1], raw }),
  },
  {
    regex: /^Hover\s+over\s+.*`([^`]+)`/i,
    toAction: (m, raw) => ({ type: "hover", selector: m[1], raw }),
  },
  {
    regex: /^Highlight\s+.*`([^`]+)`/i,
    toAction: (m, raw) => ({ type: "highlight", selector: m[1], raw }),
  },
  {
    regex: /^Scroll\s+to\s+.*`([^`]+)`/i,
    toAction: (m, raw) => ({ type: "scroll", selector: m[1], raw }),
  },
  {
    regex: /^Wait\s+for\s+page\s+to\s+fully\s+load/i,
    toAction: (_, raw) => ({ type: "wait_load", raw }),
  },
  {
    regex: /^Wait\s+for\s+.*`([^`]+)`/i,
    toAction: (m, raw) => ({ type: "wait_selector", selector: m[1], raw }),
  },
  {
    regex: /^Wait\s+(\d+(?:\.\d+)?)\s+seconds?/i,
    toAction: (m, raw) => ({ type: "pause", seconds: parseFloat(m[1]), raw }),
  },
  {
    regex: /^Wait\s+for\s+.+/i,
    toAction: (_, raw) => ({ type: "pause", seconds: 2, raw }),
  },
  {
    regex: /^Pause\s+(\d+(?:\.\d+)?)\s+seconds?/i,
    toAction: (m, raw) => ({ type: "pause", seconds: parseFloat(m[1]), raw }),
  },
  {
    regex: /^Screenshot$/i,
    toAction: (_, raw) => ({ type: "screenshot", raw }),
  },
  {
    regex: /^Run\s+hook\s+(\S+)/i,
    toAction: (m, raw) => ({ type: "run_hook", hookName: m[1], raw }),
  },
];

export class ParseError extends Error {
  constructor(
    message: string,
    public readonly line: string,
    public readonly lineNumber?: number,
  ) {
    super(message);
    this.name = "ParseError";
  }
}

export function parseAction(line: string, lineNumber?: number): ActionStep {
  const trimmed = line.trim();
  for (const { regex, toAction } of patterns) {
    const match = trimmed.match(regex);
    if (match) return toAction(match, trimmed);
  }
  throw new ParseError(
    `Unknown action: "${trimmed}"`,
    trimmed,
    lineNumber,
  );
}
