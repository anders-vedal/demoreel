---
description: Prepare and publish a new release to npm
---

# Release

Prepare a new version release of demoscript.

## Steps

1. Verify clean git state: `git status` should show no uncommitted changes
2. Run type checking: `npm run typecheck`
3. Run build: `npm run build`
4. Run `npm pack --dry-run` and verify the file list looks correct:
   - dist/ with all 3 entry points (index, cli, e2e/index) + .d.ts files
   - skills/ with create-demo.md and create-narration.md
   - templates/ with example.demo.md and example.hooks.ts
   - README.md and LICENSE
   - No source maps in the pack (unless intentional)
   - No node_modules/, no .env, no .git
5. Ask the user what version bump (patch/minor/major)
6. Update version in package.json AND src/cli.ts
7. Commit: `git commit -am "chore: release v<version>"`
8. Tag: `git tag v<version>`
9. Push: `git push origin main --tags`
10. Publish: `npm publish`
11. Verify on npmjs.com that the package page looks correct
