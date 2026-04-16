---
description: Test script parsing against demo files
---

# Test Parse

Verify that the markdown parser handles various `.demo.md` formats correctly.

## Steps

1. Build the project: `npm run build`
2. Create test scripts in a temp directory covering edge cases:
   - Minimal script (just frontmatter + one section)
   - Script with setup section (no narration)
   - Script with hooks reference
   - Script with all 11 action types
   - Script with multi-line narration
   - Script with missing required frontmatter (should error)
   - Script with unknown action (should error)
3. Run `node dist/cli.js list` against the temp scripts directory
4. Verify each script parses correctly or errors as expected
5. Report results
