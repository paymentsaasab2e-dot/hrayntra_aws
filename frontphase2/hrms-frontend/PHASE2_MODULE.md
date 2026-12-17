# HRMS UI — Phase 2 module

Vendored into `frontphase2/hrms-frontend`.

Default: served **in-process** by Phase 2 API under `/hrms-ui/hrms-app` (`HRMS_INLINE_FE=1`).
Employer shell uses same-origin `/hrms` → `/hrms-app` (no `:3002` sibling).

SSO: Phase 2 writes `hrms_token` to `localStorage`; the embed reads it (no postMessage token / URL hash).
