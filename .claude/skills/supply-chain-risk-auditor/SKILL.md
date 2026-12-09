---
name: supply-chain-risk-auditor
description: "Audits a project's dependencies for supply-chain risk: version-matched advisories for direct dependencies and the full lockfile tree, abandoned or archived upstreams, npm publisher concentration, and install-time script execution. Use when asked to audit dependencies, assess supply-chain or third-party package risk, or review a dependency tree before an engagement."
---

This skill is kept in `.github/skills/supply-chain-risk-auditor/` (the repo's shared skills folder, also used by other agents).
Read `.github/skills/supply-chain-risk-auditor/SKILL.md` now and follow it. Relative paths in it (references/, rules/, scripts/,
assets/) are relative to `.github/skills/supply-chain-risk-auditor/`, and `{baseDir}` means that folder, not this pointer's folder.

It is a vendored third-party skill pinned to a commit: AGENTS.md ("Agent Skills", "Notes on third-party skills")
lists its source and the project notes on using it.
