import { parseAction, ParseError } from "./actions.js";

describe("parseAction", () => {
  // ─── Navigate ────────────────────────────────────────────────────────

  describe("navigate", () => {
    it("parses a simple path", () => {
      const result = parseAction("Navigate to /dashboard");
      expect(result).toEqual({
        type: "navigate",
        path: "/dashboard",
        raw: "Navigate to /dashboard",
      });
    });

    it("preserves full URLs with query strings and fragments", () => {
      const result = parseAction(
        "Navigate to https://example.com/path?q=1&sort=asc#section",
      );
      expect(result.type).toBe("navigate");
      expect(result.path).toBe(
        "https://example.com/path?q=1&sort=asc#section",
      );
    });

    it("trims trailing whitespace from the path", () => {
      const result = parseAction("Navigate to /foo   ");
      expect(result.path).toBe("/foo");
    });
  });

  // ─── Click ───────────────────────────────────────────────────────────

  describe("click", () => {
    it("extracts the selector from backticks", () => {
      const result = parseAction("Click `button.submit`");
      expect(result).toEqual({
        type: "click",
        selector: "button.submit",
        raw: "Click `button.submit`",
      });
    });

    it("ignores descriptive text between verb and backtick", () => {
      const result = parseAction(
        'Click the big red button `[data-testid="submit"]`',
      );
      expect(result.type).toBe("click");
      expect(result.selector).toBe('[data-testid="submit"]');
    });

    it("ignores lengthy descriptive text before the selector", () => {
      const result = parseAction(
        "Click the primary call-to-action in the hero section `#cta-hero`",
      );
      expect(result.type).toBe("click");
      expect(result.selector).toBe("#cta-hero");
    });
  });

  // ─── Hover ───────────────────────────────────────────────────────────

  describe("hover", () => {
    it("extracts selector from backticks", () => {
      const result = parseAction("Hover over the nav menu `.nav-item`");
      expect(result.type).toBe("hover");
      expect(result.selector).toBe(".nav-item");
    });

    it("requires 'over' keyword", () => {
      // "Hover" alone followed by backtick should NOT match hover (regex requires "over")
      expect(() => parseAction("Hover `.nav-item`")).toThrow(ParseError);
    });
  });

  // ─── Highlight ───────────────────────────────────────────────────────

  describe("highlight", () => {
    it("extracts selector", () => {
      const result = parseAction(
        "Highlight the important section `#key-feature`",
      );
      expect(result.type).toBe("highlight");
      expect(result.selector).toBe("#key-feature");
    });
  });

  // ─── Type ────────────────────────────────────────────────────────────

  describe("type", () => {
    it("extracts both text and selector", () => {
      const result = parseAction(
        'Type "hello world" into the search field `[name="q"]`',
      );
      expect(result).toEqual({
        type: "type",
        text: "hello world",
        selector: '[name="q"]',
        raw: 'Type "hello world" into the search field `[name="q"]`',
      });
    });

    it("handles text with special characters", () => {
      const result = parseAction(
        'Type "user@example.com" into the email input `#email`',
      );
      expect(result.type).toBe("type");
      expect(result.text).toBe("user@example.com");
      expect(result.selector).toBe("#email");
    });

    it("handles descriptive text between 'into' and the backtick selector", () => {
      const result = parseAction(
        'Type "test query" into the main search box on the landing page `input.search`',
      );
      expect(result.text).toBe("test query");
      expect(result.selector).toBe("input.search");
    });
  });

  // ─── Scroll ──────────────────────────────────────────────────────────

  describe("scroll", () => {
    it("extracts selector", () => {
      const result = parseAction("Scroll to the pricing table `#pricing`");
      expect(result.type).toBe("scroll");
      expect(result.selector).toBe("#pricing");
    });
  });

  // ─── Wait patterns (ordering matters) ───────────────────────────────

  describe("wait — pattern priority", () => {
    it('"Wait for page to fully load" matches wait_load, not wait_selector', () => {
      const result = parseAction("Wait for page to fully load");
      expect(result.type).toBe("wait_load");
      // Must NOT have a selector — wait_load has no captures
      expect(result.selector).toBeUndefined();
    });

    it('"Wait for `selector`" matches wait_selector', () => {
      const result = parseAction('Wait for the modal `[role="dialog"]`');
      expect(result.type).toBe("wait_selector");
      expect(result.selector).toBe('[role="dialog"]');
    });

    it('"Wait for the animation" (no backticks) falls to catch-all pause', () => {
      const result = parseAction("Wait for the animation");
      // No backticks → cannot match wait_selector → falls through to catch-all
      expect(result.type).toBe("pause");
      expect(result.seconds).toBe(2);
    });

    it('"Wait for something to finish" (no backticks) is a 2s pause', () => {
      const result = parseAction("Wait for data to load from the API");
      expect(result.type).toBe("pause");
      expect(result.seconds).toBe(2);
    });

    it('"Wait N seconds" matches the timed pause, not the catch-all', () => {
      const result = parseAction("Wait 3 seconds");
      expect(result.type).toBe("pause");
      expect(result.seconds).toBe(3);
    });
  });

  // ─── Pause with float/singular ───────────────────────────────────────

  describe("pause — seconds parsing", () => {
    it("parses integer seconds", () => {
      const result = parseAction("Pause 5 seconds");
      expect(result.type).toBe("pause");
      expect(result.seconds).toBe(5);
    });

    it("parses float seconds without rounding", () => {
      const result = parseAction("Pause 1.5 seconds");
      expect(result.seconds).toBe(1.5);
    });

    it("parses sub-second floats", () => {
      const result = parseAction("Wait 0.3 seconds");
      expect(result.type).toBe("pause");
      expect(result.seconds).toBeCloseTo(0.3);
    });

    it('handles singular "second" (no trailing s)', () => {
      const result = parseAction("Pause 1 second");
      expect(result.type).toBe("pause");
      expect(result.seconds).toBe(1);
    });

    it('handles singular "second" with Wait syntax', () => {
      const result = parseAction("Wait 1 second");
      expect(result.type).toBe("pause");
      expect(result.seconds).toBe(1);
    });
  });

  // ─── Screenshot ──────────────────────────────────────────────────────

  describe("screenshot", () => {
    it("matches exact 'Screenshot'", () => {
      const result = parseAction("Screenshot");
      expect(result).toEqual({ type: "screenshot", raw: "Screenshot" });
    });

    it("rejects 'Screenshot now' (regex requires exact match)", () => {
      expect(() => parseAction("Screenshot now")).toThrow(ParseError);
    });

    it("rejects 'Take a Screenshot' (wrong prefix)", () => {
      expect(() => parseAction("Take a Screenshot")).toThrow(ParseError);
    });
  });

  // ─── Run hook ────────────────────────────────────────────────────────

  describe("run_hook", () => {
    it("captures the hook name", () => {
      const result = parseAction("Run hook setup-mock-data");
      expect(result).toEqual({
        type: "run_hook",
        hookName: "setup-mock-data",
        raw: "Run hook setup-mock-data",
      });
    });

    it("captures hook names with various formats", () => {
      const result = parseAction("Run hook loginAsAdmin");
      expect(result.type).toBe("run_hook");
      expect(result.hookName).toBe("loginAsAdmin");
    });
  });

  // ─── Case insensitivity ──────────────────────────────────────────────

  describe("case insensitivity", () => {
    it("handles all-uppercase", () => {
      const result = parseAction("NAVIGATE TO /foo");
      expect(result.type).toBe("navigate");
      expect(result.path).toBe("/foo");
    });

    it("handles all-lowercase", () => {
      const result = parseAction("navigate to /foo");
      expect(result.type).toBe("navigate");
    });

    it("handles mixed case", () => {
      const result = parseAction("Navigate To /foo");
      expect(result.type).toBe("navigate");
    });

    it("handles mixed case for click", () => {
      const result = parseAction("CLICK `#btn`");
      expect(result.type).toBe("click");
      expect(result.selector).toBe("#btn");
    });

    it("handles mixed case for screenshot", () => {
      const result = parseAction("screenshot");
      expect(result.type).toBe("screenshot");
    });

    it("handles mixed case for wait_load", () => {
      const result = parseAction("WAIT FOR PAGE TO FULLY LOAD");
      expect(result.type).toBe("wait_load");
    });
  });

  // ─── Input trimming ─────────────────────────────────────────────────

  describe("input trimming", () => {
    it("trims leading and trailing whitespace", () => {
      const result = parseAction("  Navigate to /foo  ");
      expect(result.type).toBe("navigate");
      expect(result.path).toBe("/foo");
      expect(result.raw).toBe("Navigate to /foo");
    });

    it("trims whitespace around click", () => {
      const result = parseAction("   Click `#btn`   ");
      expect(result.type).toBe("click");
      expect(result.selector).toBe("#btn");
    });
  });

  // ─── raw field ───────────────────────────────────────────────────────

  describe("raw field", () => {
    it("stores the trimmed input as raw", () => {
      const result = parseAction("  Click `#x`  ");
      expect(result.raw).toBe("Click `#x`");
    });

    it("raw matches the original (trimmed) text for all types", () => {
      const actions = [
        "Navigate to /home",
        "Click `.btn`",
        "Hover over the menu `.menu`",
        "Highlight `.code`",
        'Type "hi" into the box `#input`',
        "Scroll to the section `#s`",
        "Wait for page to fully load",
        "Wait for `.spinner`",
        "Wait 2 seconds",
        "Wait for something",
        "Pause 3 seconds",
        "Screenshot",
        "Run hook myHook",
      ];

      for (const action of actions) {
        const result = parseAction(action);
        expect(result.raw).toBe(action);
      }
    });
  });

  // ─── ParseError ──────────────────────────────────────────────────────

  describe("ParseError", () => {
    it("throws ParseError for unrecognized actions", () => {
      expect(() => parseAction("Dance around the screen")).toThrow(ParseError);
    });

    it("includes the line text on the error", () => {
      try {
        parseAction("Unknown command here");
        expect.fail("should have thrown");
      } catch (e) {
        expect(e).toBeInstanceOf(ParseError);
        const err = e as ParseError;
        expect(err.line).toBe("Unknown command here");
      }
    });

    it("includes the line number when provided", () => {
      try {
        parseAction("Bad line", 42);
        expect.fail("should have thrown");
      } catch (e) {
        const err = e as ParseError;
        expect(err.lineNumber).toBe(42);
      }
    });

    it("has lineNumber undefined when not provided", () => {
      try {
        parseAction("Bad line");
        expect.fail("should have thrown");
      } catch (e) {
        const err = e as ParseError;
        expect(err.lineNumber).toBeUndefined();
      }
    });

    it("has the correct error name", () => {
      try {
        parseAction("Nope");
        expect.fail("should have thrown");
      } catch (e) {
        const err = e as ParseError;
        expect(err.name).toBe("ParseError");
      }
    });

    it("message includes the unrecognized text", () => {
      try {
        parseAction("Fly to the moon");
        expect.fail("should have thrown");
      } catch (e) {
        const err = e as ParseError;
        expect(err.message).toContain("Fly to the moon");
      }
    });
  });
});
