import path from "node:path";
import { resolveScriptPath, resolveBaseUrl, defineConfig } from "./config.js";
import type { DemoConfig, Script } from "./types.js";

// ─── helpers ────────────────────────────────────────────────────────────────

function makeConfig(overrides?: Partial<DemoConfig>): DemoConfig {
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
      root: "/project",
      scripts: "/project/demos/scripts",
      cache: "/project/demos/.cache",
      audioCache: "/project/demos/.cache/audio",
      videoCache: "/project/demos/.cache/video",
      output: "/project/demos/output",
    },
    ...overrides,
  };
}

function makeScript(metaOverrides?: Partial<Script["meta"]>): Script {
  return {
    meta: {
      name: "test-script",
      description: "A test script",
      data_mode: "mock",
      ...metaOverrides,
    },
    segments: [],
    filePath: "/project/demos/scripts/test-script.demo.md",
  };
}

// ─── defineConfig ───────────────────────────────────────────────────────────

describe("defineConfig", () => {
  it("returns the config object unchanged (identity function)", () => {
    const input = { baseUrl: "http://example.com", narration: true };
    expect(defineConfig(input)).toBe(input);
  });
});

// ─── resolveScriptPath ──────────────────────────────────────────────────────

describe("resolveScriptPath", () => {
  const config = makeConfig();

  it("returns an absolute path unchanged", () => {
    const abs = "/absolute/path/file.demo.md";
    expect(resolveScriptPath(abs, config)).toBe(abs);
  });

  it("joins a name with .demo.md suffix to the scripts dir as-is", () => {
    const result = resolveScriptPath("login.demo.md", config);
    expect(result).toBe(path.join("/project/demos/scripts", "login.demo.md"));
  });

  it("appends .demo.md to a bare name and joins to scripts dir", () => {
    const result = resolveScriptPath("login", config);
    expect(result).toBe(path.join("/project/demos/scripts", "login.demo.md"));
  });

  it("handles a name with subdirectory path component", () => {
    const result = resolveScriptPath("auth/login.demo.md", config);
    expect(result).toBe(
      path.join("/project/demos/scripts", "auth/login.demo.md"),
    );
  });

  it("appends .demo.md to a subdirectory bare name", () => {
    const result = resolveScriptPath("auth/login", config);
    expect(result).toBe(
      path.join("/project/demos/scripts", "auth/login.demo.md"),
    );
  });
});

// ─── resolveBaseUrl ─────────────────────────────────────────────────────────

describe("resolveBaseUrl", () => {
  it("returns script.meta.url when set", () => {
    const config = makeConfig({
      baseUrl: "http://localhost:3000",
      appUrls: { myapp: "http://localhost:4000" },
    });
    const script = makeScript({
      url: "http://custom-url.com",
      app: "myapp",
    });

    expect(resolveBaseUrl(script, config)).toBe("http://custom-url.com");
  });

  it("returns appUrls match when script.meta.app is in appUrls", () => {
    const config = makeConfig({
      baseUrl: "http://localhost:3000",
      appUrls: { dashboard: "http://localhost:5000" },
    });
    const script = makeScript({ app: "dashboard" });

    expect(resolveBaseUrl(script, config)).toBe("http://localhost:5000");
  });

  it("falls back to baseUrl when app is set but not in appUrls", () => {
    const config = makeConfig({
      baseUrl: "http://localhost:3000",
      appUrls: { other: "http://localhost:9000" },
    });
    const script = makeScript({ app: "unknown-app" });

    expect(resolveBaseUrl(script, config)).toBe("http://localhost:3000");
  });

  it("falls back to baseUrl when no url and no app are set", () => {
    const config = makeConfig({ baseUrl: "http://localhost:3000" });
    const script = makeScript();

    expect(resolveBaseUrl(script, config)).toBe("http://localhost:3000");
  });

  it("url takes priority over appUrls and baseUrl when all are set", () => {
    const config = makeConfig({
      baseUrl: "http://fallback:3000",
      appUrls: { myapp: "http://app:4000" },
    });
    const script = makeScript({
      url: "http://explicit:5000",
      app: "myapp",
    });

    expect(resolveBaseUrl(script, config)).toBe("http://explicit:5000");
  });

  it("appUrls takes priority over baseUrl when url is not set", () => {
    const config = makeConfig({
      baseUrl: "http://fallback:3000",
      appUrls: { myapp: "http://app:4000" },
    });
    const script = makeScript({ app: "myapp" });

    expect(resolveBaseUrl(script, config)).toBe("http://app:4000");
  });
});
