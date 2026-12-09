---
name: sharp-edges
description: "Identifies error-prone APIs, dangerous configurations, and footgun designs that enable security mistakes. Use when reviewing API designs, configuration schemas, cryptographic library ergonomics, or evaluating whether code follows 'secure by default' and 'pit of success' principles. Triggers: footgun, misuse-resistant, secure defaults, API usability, dangerous configuration."
---

This skill is kept in `.github/skills/sharp-edges/` (the repo's shared skills folder, also used by other agents).
Read `.github/skills/sharp-edges/SKILL.md` now and follow it. Relative paths in it (references/, rules/, scripts/,
assets/) are relative to `.github/skills/sharp-edges/`, and `{baseDir}` means that folder, not this pointer's folder.

It is a vendored third-party skill pinned to a commit: AGENTS.md ("Agent Skills", "Notes on third-party skills")
lists its source and the project notes on using it.
