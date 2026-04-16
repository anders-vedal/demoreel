---
description: Test demoscript init in a fresh temporary project
---

# Test Init

Test the `demoscript init` command in an isolated temporary directory to verify it works correctly for new users.

## Steps

1. Create a fresh temp directory at `/tmp/demoscript-test-<timestamp>`
2. Run `npm init -y` in it
3. Create a `.gitignore` and `.claude/` directory (to simulate a real project)
4. Optionally create a `playwright.config.ts` to test E2E detection
5. Run `node <path-to-demoscript>/dist/cli.js init --yes`
6. Verify all expected files were created:
   - `demoscript.config.ts`
   - `demos/scripts/example.demo.md`
   - `demos/.cache/` directory
   - `demos/output/` directory
   - `.claude/commands/create-demo.md`
   - `.claude/commands/create-narration.md`
   - `.gitignore` entries for `demos/.cache/` and `demos/output/`
7. Run `node <path-to-demoscript>/dist/cli.js list` and verify the example script parses
8. Clean up the temp directory
9. Report pass/fail for each check
