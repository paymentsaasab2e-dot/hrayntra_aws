# GCI rollout — Cursor + Devin (source of truth)

**Branch:** `speed-proven-phase2` · **Repo:** `hrayntra_aws` · **Mongo:** shared prod `mongodb:27017`.

## Five hard rules

1. Phase 0 **PASSED** — SHA256 `ed50b74f3bab2f4ad82f4ff10bcd45056b2cde79626c25943f5649694388e89c`, counts **2794** / **2852** (now 2795 / 2853).
2. **No Phase 1+** until this doc exists **and** human says **"go"** / **"start Phase N"**.
3. Phase 1 **additive only** — empty GCI + GCI indexes; `HQ_GCI_ENABLED=0`; **no** common indexes; **no** backfill.
4. Legacy merge behind flag until Phase 5 soak **48h** (24h absolute minimum) — **no** day-one delete.
5. Phases **2, 3, 4, 5-delete** each need human **"go"** — agents do not self-advance. Soak may auto-evaluate at T+48h; delete only if soak PASS.

## Current state (2026-12-09 Africa/Lagos)

| Item | Value |
|---|---|
| GCI | **4316** (grew from 3960 at Phase 4 flip) |
| Worker | `gci-indexer` Docker sidecar, Up ~9d+ |
| Live flag | **1** |
| Soak T0 | 2026-11-29T02:28:00Z |
| Soak T+48h | 2026-12-01T02:28:00Z — **PASS** (evaluated 2026-12-09; ~10d elapsed) |
| Merge delete | **DONE** (Phase 5) — `listAllCandidates` is GCI-only |
| Rollback | **L2 / L3 only** — see `global-candidate-index-ROLLBACK.md` (L1 gone) |
| `main` merge | proceed after Phase 5 delete lands |

## Phase 5 delete (done)

- Removed legacy portal+common merge block from `hq-portal.service.js` `listAllCandidates`.
- GCI collection **not** dropped.
- TCD / TJD / Dashboard / Clients / Leads / Pipeline untouched.
