import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { toKebabCase, validateMeta, parseSegments, parseMarkdown } from "./markdown.js";
import { ParseError } from "./actions.js";

// ---------------------------------------------------------------------------
// toKebabCase
// ---------------------------------------------------------------------------
describe("toKebabCase", () => {
  it("converts multi-word strings", () => {
    expect(toKebabCase("Dashboard Overview")).toBe("dashboard-overview");
  });

  it("collapses special characters into a single hyphen", () => {
    expect(toKebabCase("Hello & World!")).toBe("hello-world");
  });

  it("strips leading and trailing hyphens", () => {
    expect(toKebabCase("  --Leading--  ")).toBe("leading");
  });

  it("preserves numbers", () => {
    expect(toKebabCase("Step 1 Setup")).toBe("step-1-setup");
  });

  it("collapses consecutive special chars into a single hyphen", () => {
    expect(toKebabCase("foo---bar")).toBe("foo-bar");
  });

  it("returns already-kebab strings unchanged", () => {
    expect(toKebabCase("already-kebab")).toBe("already-kebab");
  });
});

// ---------------------------------------------------------------------------
// validateMeta
// ---------------------------------------------------------------------------
describe("validateMeta", () => {
  it("throws ParseError when name is missing", () => {
    expect(() => validateMeta({ description: "desc" })).toThrow(ParseError);
    expect(() => validateMeta({ description: "desc" })).toThrow(
      "Missing required frontmatter field: name",
    );
  });

  it("throws ParseError when description is missing", () => {
    expect(() => validateMeta({ name: "n" })).toThrow(ParseError);
    expect(() => validateMeta({ name: "n" })).toThrow(
      "Missing required frontmatter field: description",
    );
  });

  it("throws ParseError when name is an empty string", () => {
    expect(() => validateMeta({ name: "", description: "d" })).toThrow(ParseError);
  });

  it("throws ParseError when name is a number", () => {
    expect(() => validateMeta({ name: 42, description: "d" })).toThrow(ParseError);
  });

  it("leaves app and url undefined when not provided", () => {
    const meta = validateMeta({ name: "n", description: "d" });
    expect(meta.app).toBeUndefined();
    expect(meta.url).toBeUndefined();
  });

  it("includes app and url when they are strings", () => {
    const meta = validateMeta({
      name: "n",
      description: "d",
      app: "myapp",
      url: "https://example.com",
    });
    expect(meta.app).toBe("myapp");
    expect(meta.url).toBe("https://example.com");
  });

  it('defaults data_mode to "mock" when missing', () => {
    const meta = validateMeta({ name: "n", description: "d" });
    expect(meta.data_mode).toBe("mock");
  });

  it('defaults data_mode to "mock" for non-"live" values', () => {
    expect(validateMeta({ name: "n", description: "d", data_mode: "mock" }).data_mode).toBe("mock");
    expect(validateMeta({ name: "n", description: "d", data_mode: "other" }).data_mode).toBe("mock");
    expect(validateMeta({ name: "n", description: "d", data_mode: 123 }).data_mode).toBe("mock");
  });

  it('produces "live" only when data_mode is exactly "live"', () => {
    const meta = validateMeta({ name: "n", description: "d", data_mode: "live" });
    expect(meta.data_mode).toBe("live");
  });
});

// ---------------------------------------------------------------------------
// parseSegments
// ---------------------------------------------------------------------------
describe("parseSegments", () => {
  it("extracts narration from blockquotes with a space after >", () => {
    const segments = parseSegments("## Intro\n> Hello world");
    expect(segments).toHaveLength(1);
    expect(segments[0].narration).toBe("Hello world");
  });

  it("extracts narration from blockquotes without a space after >", () => {
    const segments = parseSegments("## Intro\n>Hello world");
    expect(segments).toHaveLength(1);
    expect(segments[0].narration).toBe("Hello world");
  });

  it("joins multi-line narration with spaces", () => {
    const segments = parseSegments("## Intro\n> Line 1\n> Line 2");
    expect(segments).toHaveLength(1);
    expect(segments[0].narration).toBe("Line 1 Line 2");
  });

  it("parses action lines into ActionStep objects", () => {
    const segments = parseSegments("## Nav\n> Some narration\n- Navigate to /dashboard");
    expect(segments).toHaveLength(1);
    expect(segments[0].actions).toHaveLength(1);
    expect(segments[0].actions[0].type).toBe("navigate");
    expect(segments[0].actions[0].path).toBe("/dashboard");
  });

  it("marks segments without narration as setup", () => {
    const segments = parseSegments("## Setup\n- Navigate to /login");
    expect(segments).toHaveLength(1);
    expect(segments[0].isSetup).toBe(true);
    expect(segments[0].narration).toBe("");
  });

  it("marks segments with narration as not setup", () => {
    const segments = parseSegments("## Demo\n> This is narration\n- Click `button`");
    expect(segments).toHaveLength(1);
    expect(segments[0].isSetup).toBe(false);
  });

  it("skips headings with no content below them", () => {
    const segments = parseSegments("## Empty\n\n## HasContent\n> words");
    expect(segments).toHaveLength(1);
    expect(segments[0].heading).toBe("HasContent");
  });

  it("parses multiple segments from multiple headings", () => {
    const content = [
      "## First",
      "> Narration one",
      "- Navigate to /a",
      "",
      "## Second",
      "> Narration two",
      "- Click `btn`",
    ].join("\n");

    const segments = parseSegments(content);
    expect(segments).toHaveLength(2);
    expect(segments[0].heading).toBe("First");
    expect(segments[1].heading).toBe("Second");
  });

  it("derives segment id from heading via kebab-case", () => {
    const segments = parseSegments("## Getting Started\n> Hello");
    expect(segments[0].id).toBe("getting-started");
  });

  it("populates both narration and actions when both are present", () => {
    const content = [
      "## Mixed",
      "> This is narration",
      "- Navigate to /home",
      "- Click `#submit`",
    ].join("\n");

    const segments = parseSegments(content);
    expect(segments).toHaveLength(1);
    expect(segments[0].narration).toBe("This is narration");
    expect(segments[0].actions).toHaveLength(2);
    expect(segments[0].actions[0].type).toBe("navigate");
    expect(segments[0].actions[1].type).toBe("click");
  });

  it("treats content before the first ## as a segment keyed by its first line", () => {
    // split(/^## /m) produces a first chunk from text before any heading.
    // That chunk's first line becomes the "heading", and blockquotes inside
    // it become narration — so it IS included (not discarded).
    const content = [
      "Some preamble text",
      "> This blockquote becomes narration",
      "",
      "## Real Section",
      "> This is the real narration",
    ].join("\n");

    const segments = parseSegments(content);
    expect(segments).toHaveLength(2);
    // The preamble is parsed as segment 0
    expect(segments[0].heading).toBe("Some preamble text");
    expect(segments[0].narration).toBe("This blockquote becomes narration");
    // The real section follows
    expect(segments[1].heading).toBe("Real Section");
    expect(segments[1].narration).toBe("This is the real narration");
  });

  it("produces no preamble segment when there is no content before the first ##", () => {
    const content = [
      "## Only Section",
      "> Narration here",
    ].join("\n");

    const segments = parseSegments(content);
    expect(segments).toHaveLength(1);
    expect(segments[0].heading).toBe("Only Section");
  });
});

// ---------------------------------------------------------------------------
// parseMarkdown (integration — uses real temp files)
// ---------------------------------------------------------------------------
describe("parseMarkdown", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "demoreel-test-"));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("parses a full .demo.md file into a Script object", () => {
    const content = [
      "---",
      "name: My Demo",
      "description: A test demo",
      "app: testapp",
      "url: https://example.com",
      "data_mode: live",
      "---",
      "",
      "## Setup",
      "- Navigate to /login",
      "",
      "## Welcome",
      "> Welcome to the app.",
      "- Click `#get-started`",
      "",
      "## Dashboard",
      "> Here is the dashboard overview.",
      "- Navigate to /dashboard",
      "- Hover over `.chart`",
    ].join("\n");

    const filePath = path.join(tmpDir, "test.demo.md");
    fs.writeFileSync(filePath, content, "utf-8");

    const script = parseMarkdown(filePath);

    expect(script.filePath).toBe(filePath);
    expect(script.hooksPath).toBeUndefined();

    // meta
    expect(script.meta.name).toBe("My Demo");
    expect(script.meta.description).toBe("A test demo");
    expect(script.meta.app).toBe("testapp");
    expect(script.meta.url).toBe("https://example.com");
    expect(script.meta.data_mode).toBe("live");

    // segments
    expect(script.segments).toHaveLength(3);

    expect(script.segments[0].heading).toBe("Setup");
    expect(script.segments[0].isSetup).toBe(true);
    expect(script.segments[0].actions[0].type).toBe("navigate");

    expect(script.segments[1].heading).toBe("Welcome");
    expect(script.segments[1].isSetup).toBe(false);
    expect(script.segments[1].narration).toBe("Welcome to the app.");

    expect(script.segments[2].heading).toBe("Dashboard");
    expect(script.segments[2].actions).toHaveLength(2);
  });

  it("throws when the file does not exist", () => {
    const bad = path.join(tmpDir, "nonexistent.demo.md");
    expect(() => parseMarkdown(bad)).toThrow("Script file not found");
  });

  it("detects a hooks file when one exists alongside the demo file", () => {
    const demoContent = [
      "---",
      "name: Hooks Test",
      "description: Testing hooks detection",
      "---",
      "",
      "## Step",
      "> Narration here",
    ].join("\n");

    const demoPath = path.join(tmpDir, "myscript.demo.md");
    const hooksPath = path.join(tmpDir, "myscript.hooks.ts");

    fs.writeFileSync(demoPath, demoContent, "utf-8");
    fs.writeFileSync(hooksPath, "export default {};", "utf-8");

    const script = parseMarkdown(demoPath);
    expect(script.hooksPath).toBe(hooksPath);
  });

  it("sets hooksPath to undefined when no hooks file exists", () => {
    const demoContent = [
      "---",
      "name: No Hooks",
      "description: No hooks file",
      "---",
      "",
      "## Step",
      "> Narration here",
    ].join("\n");

    const demoPath = path.join(tmpDir, "solo.demo.md");
    fs.writeFileSync(demoPath, demoContent, "utf-8");

    const script = parseMarkdown(demoPath);
    expect(script.hooksPath).toBeUndefined();
  });
});
