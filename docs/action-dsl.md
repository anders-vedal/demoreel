# Action DSL Reference

Demoreel uses a natural-language action DSL in `.demo.md` files. Each action is a
markdown list item (`- `) that describes a browser operation. Actions are parsed by
`src/parser/actions.ts` using sequential regex matching.

## Syntax Overview

Actions appear as list items under `## Section` headings:

```markdown
## My Section

> Narration text here.

- Navigate to /dashboard
- Wait for page to fully load
- Click the save button `[data-testid="save-btn"]`
- Pause 2 seconds
```

## All Action Types

### Navigate

Go to a URL path.

| | |
|---|---|
| **Syntax** | `Navigate to <path>` |
| **Example** | `Navigate to /dashboard/settings` |
| **Regex** | `/^Navigate to\s+(.+)/i` |
| **Captures** | `path` — everything after "Navigate to" |
| **Playwright** | `page.goto(path)` |

The path is appended to the resolved base URL. Can be absolute (`/dashboard`) or
include query strings (`/search?q=test`).

---

### Click

Click an element identified by a selector.

| | |
|---|---|
| **Syntax** | `Click <description> \`<selector>\`` |
| **Example** | `Click the submit button \`button[type="submit"]\`` |
| **Regex** | `/^Click\s+.*\`([^\`]+)\`/i` |
| **Captures** | `selector` — content between backticks |
| **Playwright** | `page.locator(selector).click()` |

The description text between "Click" and the backticks is for readability only —
it's ignored by the parser. Only the selector in backticks matters.

---

### Hover

Hover over an element.

| | |
|---|---|
| **Syntax** | `Hover over <description> \`<selector>\`` |
| **Example** | `Hover over the user menu \`[data-testid="user-menu"]\`` |
| **Regex** | `/^Hover\s+over\s+.*\`([^\`]+)\`/i` |
| **Captures** | `selector` — content between backticks |
| **Playwright** | `page.locator(selector).hover()` |

Requires the `over` keyword after "Hover".

---

### Highlight

Show a visual highlight overlay on an element. The overlay is a blue-bordered
translucent box that appears for 2 seconds with a fade-out animation.

| | |
|---|---|
| **Syntax** | `Highlight <description> \`<selector>\`` |
| **Example** | `Highlight the metrics panel \`[data-testid="metrics-panel"]\`` |
| **Regex** | `/^Highlight\s+.*\`([^\`]+)\`/i` |
| **Captures** | `selector` — content between backticks |
| **Duration** | 2000ms display + 300ms fade-out |

**Visual effect** (injected via `page.evaluate()`):

```
┌──────────────────────────────────────┐
│ 3px solid #3b82f6 border             │
│ rgba(59, 130, 246, 0.08) background  │
│ 4px padding around element           │
│ 8px border-radius                    │
│ z-index: 99999                       │
│ pointer-events: none (clickthrough)  │
│                                      │
│ Fades out over 300ms after 2 seconds │
└──────────────────────────────────────┘
```

This is the primary tool for drawing attention to UI areas in demo videos.

---

### Type

Type text into an input field with a realistic keystroke delay.

| | |
|---|---|
| **Syntax** | `Type "<text>" into <description> \`<selector>\`` |
| **Example** | `Type "hello@example.com" into the email field \`input[type="email"]\`` |
| **Regex** | `/^Type\s+"([^"]+)"\s+into\s+.*\`([^\`]+)\`/i` |
| **Captures** | `text` — quoted string; `selector` — backtick content |
| **Playwright** | `page.locator(selector).click()` then `page.locator(selector).pressSequentially(text, { delay: 60 })` |

Text must be in double quotes. The element is clicked first to ensure focus, then
characters are typed one-by-one with a 60ms delay between keystrokes for a natural
typing appearance in the video.

---

### Scroll

Smooth-scroll to bring an element into the center of the viewport.

| | |
|---|---|
| **Syntax** | `Scroll to <description> \`<selector>\`` |
| **Example** | `Scroll to the footer section \`footer\`` |
| **Regex** | `/^Scroll\s+to\s+.*\`([^\`]+)\`/i` |
| **Captures** | `selector` — content between backticks |
| **Playwright** | `element.scrollIntoView({ behavior: "smooth", block: "center" })` via `page.evaluate()` |
| **Wait** | 800ms after scroll for animation to complete |

---

### Wait for Page Load

Wait until the page has fully loaded (network idle).

| | |
|---|---|
| **Syntax** | `Wait for page to fully load` |
| **Regex** | `/^Wait\s+for\s+page\s+to\s+fully\s+load/i` |
| **Playwright** | `page.waitForLoadState("networkidle")` |

Exact phrase match (case-insensitive). No parameters. Blocks until there are no
network connections for at least 500ms (Playwright's "networkidle" definition).

---

### Wait for Selector

Wait for an element to appear in the DOM.

| | |
|---|---|
| **Syntax** | `Wait for <description> \`<selector>\`` |
| **Example** | `Wait for the results list \`[data-testid="results"]\`` |
| **Regex** | `/^Wait\s+for\s+.*\`([^\`]+)\`/i` |
| **Captures** | `selector` — content between backticks |
| **Playwright** | `page.waitForSelector(selector, { timeout: 10_000 })` |
| **Timeout** | 10 seconds |

This pattern only matches if the line contains backticks AND doesn't match "Wait for
page to fully load" (which is checked first in the parser's pattern order).

---

### Pause / Wait (Duration)

Explicitly pause for a specified number of seconds.

| | |
|---|---|
| **Syntax** | `Pause <N> second(s)` or `Wait <N> second(s)` |
| **Example** | `Pause 2 seconds` / `Wait 1.5 seconds` |
| **Regex (Pause)** | `/^Pause\s+(\d+(?:\.\d+)?)\s+seconds?/i` |
| **Regex (Wait)** | `/^Wait\s+(\d+(?:\.\d+)?)\s+seconds?/i` |
| **Captures** | `seconds` — numeric value (supports decimals) |
| **Playwright** | `page.waitForTimeout(seconds * 1000)` |

Both `Pause` and `Wait` with a number produce the same `{ type: "pause", seconds }` action.
Both accept singular ("second") and plural ("seconds"). Decimal values (e.g., `1.5`) are supported.

**Fallback**: `Wait for <anything without backticks>` (e.g., `Wait for animation to complete`)
defaults to a 2-second pause.

---

### Screenshot

Take a debug screenshot.

| | |
|---|---|
| **Syntax** | `Screenshot` |
| **Regex** | `/^Screenshot$/i` |
| **Playwright** | `page.screenshot({ path: "debug-<timestamp>.png" })` |

Exact word match (case-insensitive). Screenshots are saved as `debug-<Date.now()>.png`
in the working directory. Useful for debugging failing actions.

---

### Run Hook

Execute a named function from the companion `.hooks.ts` file.

| | |
|---|---|
| **Syntax** | `Run hook <hookName>` |
| **Example** | `Run hook setup-mock-data` |
| **Regex** | `/^Run\s+hook\s+(\S+)/i` |
| **Captures** | `hookName` — single word (no spaces) |

The hook name must match a key in the `HooksMap` exported from the companion
`.hooks.ts` file. If the hook name is not found, an error is thrown listing
available hook names.

Hook functions receive the Playwright `Page` object and return a `Promise<void>`:

```typescript
type HookFn = (page: Page) => Promise<void>;
type HooksMap = Record<string, HookFn>;
```

## Pattern Matching Order

The parser tests patterns in a specific order. This matters because some patterns
overlap (e.g., "Wait for..." could match multiple rules):

```
1.  Navigate to ...
2.  Type "..." into ... `...`
3.  Click ... `...`
4.  Hover over ... `...`
5.  Highlight ... `...`
6.  Scroll to ... `...`
7.  Wait for page to fully load       ← exact phrase, checked before generic Wait
8.  Wait for ... `...`                 ← selector in backticks
9.  Wait <N> second(s)                 ← numeric duration
10. Wait for ...                       ← generic fallback (2s pause)
11. Pause <N> second(s)
12. Screenshot
13. Run hook ...
14. → ParseError("Unknown action")     ← no match
```

**Key ordering**: "Wait for page to fully load" (rule 7) is tested before the generic
"Wait for ... `selector`" (rule 8), which is tested before "Wait N seconds" (rule 9).
This ensures exact phrases take precedence over parametric patterns.

## Selector Format

Selectors use Playwright's selector syntax. They appear in backticks:

```markdown
- Click the button `[data-testid="save"]`
- Highlight the panel `.metrics-panel`
- Wait for the heading `h1`
- Type "hello" into the input `#search-input`
```

**Recommended priority**:
1. `[data-testid="name"]` — most stable, won't break on refactors
2. `[role="button"][aria-label="Save"]` — accessible, semantic
3. `text=Visible Text` — Playwright text selector, readable
4. `.specific-class` — less stable, may change

## Error Handling

If no pattern matches, the parser throws a `ParseError`:

```typescript
class ParseError extends Error {
  line: string;           // The full action text
  lineNumber?: number;    // Line number in .demo.md file (if available)
}
```

This error includes the raw line text and optional line number for debugging.

## ActionStep Interface

Every parsed action produces an `ActionStep` object:

```typescript
interface ActionStep {
  type: ActionType;       // One of the 11 action types
  raw: string;            // Original unparsed line text
  selector?: string;      // CSS/Playwright selector
  path?: string;          // URL path (navigate only)
  text?: string;          // Text to type (type only)
  seconds?: number;       // Duration in seconds (pause only)
  hookName?: string;      // Hook function name (run_hook only)
}
```

Fields are populated based on the action type — only relevant fields are set.

## Examples

A complete segment with varied actions:

```markdown
## Dashboard Overview

> The dashboard shows real-time metrics for your organization.
> Coverage, freshness, and open issues update automatically.

- Navigate to /dashboard
- Wait for page to fully load
- Highlight the metrics panel `[data-testid="metrics-overview"]`
- Pause 1.5 seconds
- Scroll to the recent activity section `[data-testid="activity-feed"]`
- Click the first activity item `[data-testid="activity-item"]:first-child`
- Wait for the detail view `[data-testid="detail-panel"]`
- Type "Reviewed" into the comment field `textarea[name="comment"]`
- Screenshot
- Pause 2 seconds
```
