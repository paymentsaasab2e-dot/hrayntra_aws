# GCI rollout — Cursor + Devin (source of truth)

**Branch:** `speed-proven-phase2` · **Repo:** `hrayntra_aws` · **Mongo:** shared prod `mongodb:27017`.

## Five hard rules

1. Phase 0 **PASSED** — SHA256 `ed50b74f3bab2f4ad82f4ff10bcd45056b2cde79626c25943f5649694388e89c`, counts **2794** / **2852** (now 2795 / 2853).
2. **No Phase 1+** until this doc exists **and** human says **"go"** / **"start Phase N"**.
3. Phase 1 **additive only** — empty GCI + GCI indexes; `HQ_GCI_ENABLED=0`; **no** common indexes; **no** backfill.
4. Legacy merge behind flag until Phase 5 soak **48h** (24h absolute minimum) — **no** day-one delete.
5. Phases **2, 3, 4, 5-delete** each need human **"go"** — agents do not self-advance. Soak may auto-evaluate at T+48h; delete only if soak PASS.

## Current state (2026-11-29)

| Item | Value |
|---|---|
| GCI | 3960 |
| Sources | commons 2795, portal 2853 |
| Worker | `gci-indexer` Docker sidecar, live network |
| Live flag | **1** (Phase 4 PASS 2026-11-29 02:28 UTC) |
| Testing flag | **0** |
| Soak T0 | 2026-11-29T02:28:00Z |
| Soak T+48h | 2026-12-01T02:28:00Z |
| Merge delete | **blocked** until soak PASS |
| `main` merge | **blocked** until soak PASS + merge delete |

## Phase 5 soak (in progress)

Monitor: `/home/ubuntu/gci-indexer-logs/gci-soak.log` + cron every 6h.
PASS: 0 HQ errors, p95 < 200 ms every 6h, GCI 3960 ± test writes, worker lag < 5s on new writes, sources 2795/2853, no HQ complaints.
FAIL → keep merge, L1 if needed. Do not delete. Do not merge `main`.
