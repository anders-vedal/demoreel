import fs from "node:fs";
import path from "node:path";
import type { DemoConfig } from "./types.js";

interface CreateOptions {
  description?: string;
  withHooks?: boolean;
  dataMode?: "mock" | "live";
}

interface ParsedTarget {
  group: string;
  name: string;
}

export function parseTarget(target: string): ParsedTarget {
  const parts = target.split("/");
  if (parts.length === 2 && parts[0] && parts[1]) {
    return {
      group: parts[0],
      name: parts[1]
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, ""),
    };
  }
  if (parts.length === 1 && parts[0]) {
    const name = parts[0]
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    return { group: "", name };
  }
  throw new Error(
    `Invalid target "${target}". Expected format: <name> or <group>/<name> (e.g. onboarding-tour or myapp/dashboard-tour)`,
  );
}

function generateScript(target: ParsedTarget, options: CreateOptions): string {
  const scriptName = target.group ? `${target.group}-${target.name}` : target.name;
  const description =
    options.description ?? `Demo of ${target.name.replace(/-/g, " ")}`;
  const dataMode = options.dataMode ?? "mock";
  const displayName = target.name.replace(/-/g, " ");

  if (options.withHooks) {
    return `---
name: ${scriptName}
${target.group ? `app: ${target.group}\n` : ""}description: ${description}
data_mode: ${dataMode}
---

## Setup

- Run hook setup-mock-data

## Intro

> Welcome! Let's walk through ${displayName}.

- Navigate to /
- Wait for page to fully load
- Pause 1 second

## Overview

> Here is the main view. You can see the key metrics and navigation options.

- Highlight the main content area \`[data-testid="main-content"]\`
- Pause 2 seconds

## Detail

> Let's look at the details more closely.

- Click the first item \`[data-testid="first-item"]\`
- Wait for page to fully load
- Pause 2 seconds

## Wrap Up

> That concludes our tour. Try it out yourself!

- Pause 2 seconds
`;
  }

  return `---
name: ${scriptName}
${target.group ? `app: ${target.group}\n` : ""}description: ${description}
data_mode: ${dataMode}
---

## Intro

> Welcome! Let's walk through ${displayName}.

- Navigate to /
- Wait for page to fully load
- Pause 1 second

## Overview

> Here is the main view. You can see the key metrics and navigation options.

- Highlight the main content area \`[data-testid="main-content"]\`
- Pause 2 seconds

## Detail

> Let's look at the details more closely.

- Click the first item \`[data-testid="first-item"]\`
- Wait for page to fully load
- Pause 2 seconds

## Wrap Up

> That concludes our tour. Try it out yourself!

- Pause 2 seconds
`;
}

function generateHooks(): string {
  return `import type { Page } from "@playwright/test";

export const hooks: Record<string, (page: Page) => Promise<void>> = {
  "setup-mock-data": async (page) => {
    // Intercept API calls with mock data for the demo
    await page.route("**/api/**", async (route) => {
      // Customize mock responses here
      await route.continue();
    });
  },
};
`;
}

export interface CreateResult {
  scriptPath: string;
  hooksPath?: string;
  target: ParsedTarget;
  alreadyExisted: boolean;
}

export function createDemo(
  target: string,
  config: DemoConfig,
  options: CreateOptions = {},
): CreateResult {
  const parsed = parseTarget(target);
  const dir = parsed.group
    ? path.join(config.paths.scripts, parsed.group)
    : config.paths.scripts;
  const scriptPath = path.join(dir, `${parsed.name}.demo.md`);

  if (fs.existsSync(scriptPath)) {
    return { scriptPath, target: parsed, alreadyExisted: true };
  }

  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(scriptPath, generateScript(parsed, options));

  let hooksPath: string | undefined;
  if (options.withHooks) {
    hooksPath = path.join(dir, `${parsed.name}.hooks.ts`);
    if (!fs.existsSync(hooksPath)) {
      fs.writeFileSync(hooksPath, generateHooks());
    }
  }

  return { scriptPath, hooksPath, target: parsed, alreadyExisted: false };
}
