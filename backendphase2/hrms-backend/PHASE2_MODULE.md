# HRMS API — Phase 2 module

Vendored into `backendphase2/hrms-backend` so a normal Phase 2 deploy
includes HRMS like CRM.

Default: mounted **in-process** under `/api/hrms` (`HRMS_INLINE=1`) — no `:5002` child.
Keep `/api/v1/hrms-proxy` as a gateway alias. Prisma stays on `.prisma/hrms-client`
(separate from CRM — do not merge schemas casually).
