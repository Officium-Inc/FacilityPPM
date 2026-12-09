---
name: "security-threat-model"
description: "Repository-grounded threat modeling that enumerates trust boundaries, assets, attacker capabilities, abuse paths, and mitigations, and writes a concise Markdown threat model. Trigger only when the user explicitly asks to threat model a codebase or path, enumerate threats/abuse paths, or perform AppSec threat modeling. Do not trigger for general architecture summaries, code review, or non-security design work."
---

This skill is kept in `.github/skills/security-threat-model/` (the repo's shared skills folder, also used by other agents).
Read `.github/skills/security-threat-model/SKILL.md` now and follow it. Relative paths in it (references/, rules/, scripts/,
assets/) are relative to `.github/skills/security-threat-model/`, and `{baseDir}` means that folder, not this pointer's folder.

It is a vendored third-party skill pinned to a commit: AGENTS.md ("Agent Skills", "Notes on third-party skills")
lists its source and the project notes on using it.
