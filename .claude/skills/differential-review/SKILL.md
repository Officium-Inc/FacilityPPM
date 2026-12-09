---
name: differential-review
description: "Performs security-focused differential review of code changes. Adapts analysis depth to codebase size, uses git blame for context, calculates blast radius by counting callers, checks test coverage of modified code, and generates a markdown report. Use when reviewing a PR, commit, or diff for security vulnerabilities, checking whether a change re-introduces a previously fixed bug, asking what else a change could break, or finding which modified code has no test covering it."
---

This skill is kept in `.github/skills/differential-review/` (the repo's shared skills folder, also used by other agents).
Read `.github/skills/differential-review/SKILL.md` now and follow it. Relative paths in it (references/, rules/, scripts/,
assets/) are relative to `.github/skills/differential-review/`, and `{baseDir}` means that folder, not this pointer's folder.

It is a vendored third-party skill pinned to a commit: AGENTS.md ("Agent Skills", "Notes on third-party skills")
lists its source and the project notes on using it.
