import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { parseTarget, createDemo } from "./scaffold.js";
import type { DemoConfig } from "./types.js";

// ─── parseTarget ────────────────────────────────────────────────────────────

describe("parseTarget", () => {
  it("parses a simple hyphenated name", () => {
    expect(parseTarget("my-demo")).toEqual({ group: "", name: "my-demo" });
  });

  it("parses group/name format", () => {
    expect(parseTarget("auth/login-flow")).toEqual({
      group: "auth",
      name: "login-flow",
    });
  });

  it("normalizes name to lowercase with hyphens", () => {
    expect(parseTarget("My Demo")).toEqual({ group: "", name: "my-demo" });
  });

  it("normalizes the name but NOT the group", () => {
    const result = parseTarget("MyApp/Dashboard Tour");
    expect(result.group).toBe("MyApp");
    expect(result.name).toBe("dashboard-tour");
  });

  it("replaces special characters with hyphens in name", () => {
    expect(parseTarget("hello@world!")).toEqual({
      group: "",
      name: "hello-world",
    });
  });

  it("throws on empty string", () => {
    expect(() => parseTarget("")).toThrow(/Invalid target/);
  });

  it("throws on slash-only input", () => {
    // "/".split("/") → ["", ""] — length 2 but both parts are empty strings (falsy)
    expect(() => parseTarget("/")).toThrow(/Invalid target/);
  });

  it("throws on three-part path like a/b/c", () => {
    // "a/b/c".split("/") → ["a","b","c"] — length 3, not 2 or 1 → falls through to throw
    expect(() => parseTarget("a/b/c")).toThrow(/Invalid target/);
  });

  it("strips leading and trailing hyphens from the normalized name", () => {
    expect(parseTarget("--my-demo--")).toEqual({ group: "", name: "my-demo" });
  });

  it("normalizes consecutive special characters to a single hyphen", () => {
    expect(parseTarget("hello---world")).toEqual({
      group: "",
      name: "hello-world",
    });
  });

  it("strips leading/trailing hyphens from name in group/name format", () => {
    expect(parseTarget("app/--test--")).toEqual({
      group: "app",
      name: "test",
    });
  });
});

// ─── createDemo ─────────────────────────────────────────────────────────────

describe("createDemo", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "demoreel-test-"));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function makeConfig(scriptsDir: string): DemoConfig {
    return {
      elevenLabs: { apiKey: "", voiceId: "", modelId: "" },
      narration: false,
      subtitles: true,
      resolution: { width: 1920, height: 1080 },
      ffmpegPath: "ffmpeg",
      dataMode: "mock",
      baseUrl: "http://localhost:3000",
      appUrls: {},
      paths: {
        root: scriptsDir,
        scripts: scriptsDir,
        cache: path.join(scriptsDir, ".cache"),
        audioCache: path.join(scriptsDir, ".cache", "audio"),
        videoCache: path.join(scriptsDir, ".cache", "video"),
        output: path.join(scriptsDir, "output"),
      },
    };
  }

  it("creates a script file at the expected path", () => {
    const config = makeConfig(tmpDir);
    const result = createDemo("my-demo", config);

    expect(result.alreadyExisted).toBe(false);
    expect(result.scriptPath).toBe(path.join(tmpDir, "my-demo.demo.md"));
    expect(fs.existsSync(result.scriptPath)).toBe(true);
  });

  it("creates a subdirectory when target has a group", () => {
    const config = makeConfig(tmpDir);
    const result = createDemo("myapp/dashboard", config);

    expect(result.target.group).toBe("myapp");
    expect(result.scriptPath).toBe(
      path.join(tmpDir, "myapp", "dashboard.demo.md"),
    );
    expect(fs.existsSync(result.scriptPath)).toBe(true);
  });

  it("creates both script and hooks files when withHooks is true", () => {
    const config = makeConfig(tmpDir);
    const result = createDemo("my-demo", config, { withHooks: true });

    expect(result.scriptPath).toBe(path.join(tmpDir, "my-demo.demo.md"));
    expect(result.hooksPath).toBe(path.join(tmpDir, "my-demo.hooks.ts"));
    expect(fs.existsSync(result.scriptPath)).toBe(true);
    expect(fs.existsSync(result.hooksPath!)).toBe(true);
  });

  it("returns alreadyExisted=true and does NOT overwrite an existing file", () => {
    const config = makeConfig(tmpDir);
    const scriptPath = path.join(tmpDir, "existing.demo.md");
    const originalContent = "original content";
    fs.writeFileSync(scriptPath, originalContent);

    const result = createDemo("existing", config);

    expect(result.alreadyExisted).toBe(true);
    expect(fs.readFileSync(scriptPath, "utf-8")).toBe(originalContent);
  });

  it("generates script with correct frontmatter fields", () => {
    const config = makeConfig(tmpDir);
    createDemo("my-demo", config);

    const content = fs.readFileSync(
      path.join(tmpDir, "my-demo.demo.md"),
      "utf-8",
    );
    expect(content).toContain("name: my-demo");
    expect(content).toContain("description: Demo of my demo");
    expect(content).toContain("data_mode: mock");
  });

  it("includes app field in frontmatter when target has a group", () => {
    const config = makeConfig(tmpDir);
    createDemo("myapp/feature", config);

    const content = fs.readFileSync(
      path.join(tmpDir, "myapp", "feature.demo.md"),
      "utf-8",
    );
    expect(content).toContain("app: myapp");
    // name should be group-name format
    expect(content).toContain("name: myapp-feature");
  });

  it("uses custom description instead of auto-generated one", () => {
    const config = makeConfig(tmpDir);
    createDemo("my-demo", config, {
      description: "A custom description",
    });

    const content = fs.readFileSync(
      path.join(tmpDir, "my-demo.demo.md"),
      "utf-8",
    );
    expect(content).toContain("description: A custom description");
    expect(content).not.toContain("Demo of my demo");
  });

  it("passes dataMode option into generated frontmatter", () => {
    const config = makeConfig(tmpDir);
    createDemo("my-demo", config, { dataMode: "live" });

    const content = fs.readFileSync(
      path.join(tmpDir, "my-demo.demo.md"),
      "utf-8",
    );
    expect(content).toContain("data_mode: live");
  });

  it("generates a Setup section with hook action when withHooks is true", () => {
    const config = makeConfig(tmpDir);
    createDemo("my-demo", config, { withHooks: true });

    const content = fs.readFileSync(
      path.join(tmpDir, "my-demo.demo.md"),
      "utf-8",
    );
    expect(content).toContain("## Setup");
    expect(content).toContain("Run hook setup-mock-data");
  });

  it("does NOT generate a Setup section when withHooks is false", () => {
    const config = makeConfig(tmpDir);
    createDemo("my-demo", config);

    const content = fs.readFileSync(
      path.join(tmpDir, "my-demo.demo.md"),
      "utf-8",
    );
    expect(content).not.toContain("## Setup");
  });
});
