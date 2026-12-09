---
name: "security-best-practices"
description: "Perform language and framework specific security best-practice reviews and suggest improvements. Trigger only when the user explicitly requests security best practices guidance, a security review/report, or secure-by-default coding help. Trigger only for supported languages (python, javascript/typescript, go). Do not trigger for general code review, debugging, or non-security tasks."
---

This skill is kept in `.github/skills/security-best-practices/` (the repo's shared skills folder, also used by other agents).
Read `.github/skills/security-best-practices/SKILL.md` now and follow it. Relative paths in it (references/, rules/, scripts/,
assets/) are relative to `.github/skills/security-best-practices/`, and `{baseDir}` means that folder, not this pointer's folder.

It is a vendored third-party skill pinned to a commit: AGENTS.md ("Agent Skills", "Notes on third-party skills")
lists its source and the project notes on using it.
