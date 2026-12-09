---
name: facilityppm-tenant-isolation
description: "FacilityPPM multi-tenant authorization and tenant-isolation rules for the Provider Dashboard, Admin Portal and Tenant Portal. Use when adding or reviewing API routes (app/api/**), server actions, middleware, portal layouts, Supabase clients, RLS policies or migrations (supabase/migrations/**), roles/permissions (lib/roles.ts), public token links (sign-off, costing-approval, invite), storage uploads, or when asked for a security/authz review, IDOR check, tenant-isolation audit or permission matrix for this project."
argument-hint: "Optional path or feature to review, e.g. app/api/work-orders or 'floor management'"
---

This skill is kept in `.github/skills/facilityppm-tenant-isolation/` (the repo's shared skills folder, also used by other agents).
Read `.github/skills/facilityppm-tenant-isolation/SKILL.md` now and follow it. Relative paths in it (references/, rules/, scripts/,
assets/) are relative to `.github/skills/facilityppm-tenant-isolation/`, and `{baseDir}` means that folder, not this pointer's folder.
