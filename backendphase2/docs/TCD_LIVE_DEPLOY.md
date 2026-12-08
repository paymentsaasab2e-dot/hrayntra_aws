# TCD live deploy (GCI Phase 4 lesson applied to `/candidate`)

Live `backendphase2` image (23 Nov 2026, `main` `823587af`) has **no** TCD module (and had no GCI module until GCI Phase 4 inject). Setting `TCD_ENABLED=1` and restarting that image is a **no-op**.

**Do not run this during GCI soak.** GCI soak T+48h = `2026-12-01T02:28:00Z` (03:28 Africa/Lagos). Phase 4 **testing** is a different procedure (rebuild `~/apps/hrayntra_testing` only). This file is **Phase 4 live** after soak PASS + human **go Phase 4 live**.

## What Phase 4 live must do

Same inject pattern as GCI. Legacy `candidateService.getAll` **stays** behind `TCD_ENABLED`.

1. Copy `src/modules/candidate/tenant-candidate-directory/` into live source **and** the running container (module does not exist on `main` 823587af).
2. Add `TCD_ENABLED` to live `env.js` and the flag gate in `candidate.controller.js` / `getAll` (legacy merge **kept**).
3. `docker tag` previous live image `pre-tcd-phase4` (keep `pre-gci-phase4` if present).
4. `docker commit` → `hrayntra_aws-backendphase2:latest`.
5. Set live `.env` `TCD_ENABLED=1`. Leave `HQ_GCI_ENABLED=1`.
6. `docker compose up -d --force-recreate --no-build --no-deps backendphase2`  
   Recreate **API only**. Do **not** `--build`. Do **not** recreate `gci-indexer`, `frontendphase2`, `mongodb`.
7. Leave `gci-indexer` running. Confirm `docker exec backendphase2 printenv HQ_GCI_ENABLED` is `1`. Confirm `printenv TCD_ENABLED` is `1`.
8. Testing `.env` may already be `TCD_ENABLED=1` from Phase 4 testing; do not reset GCI testing flag (`HQ_GCI_ENABLED=0` on testing).

## What Phase 4 live must not do

- Flag-only restart of the 23 Nov image.
- `docker compose up --build` of live from GitHub `main`.
- Recreate `gci-indexer` or live `mongodb`.
- `mongorestore`, `prisma migrate`, `CANDIDATE_CREATE_INDEXES=1`.
- Push or merge `main` as a side effect of the inject.
- Drop `global_candidate_index` or `tenant_candidate_directory` as part of “deploy”.

## Phase 4 testing (not this inject)

```text
~/apps/hrayntra_testing   branch speed-proven-phase2
TCD_ENABLED=1             testing .env only
docker compose build + up testing backendphase2 only
URL: https://testing-employers.hryantra.com/candidate
```

List pill already measures `GET /candidates` (`cd23ec2d`). Live **employers.hryantra.com** frontend is unchanged until a separate live frontend go (not required if the API JSON shape matches).

## Testing DNS trap

Compose service named `mongodb` is `mongodb-testing` (27018). Pin testing APIs with:

```yaml
extra_hosts:
  - "mongodb:host-gateway"
```

Backfill / `tcd-indexer` **always** run from live `backendphase2` / live network (`mongodb` → 27017), same as GCI.

## Rollback after a bad live inject

1. L1: `TCD_ENABLED=0`, recreate live `backendphase2` only (`TCD_LIVE_DEPLOY` step 6 with flag 0).
2. If the commit image is broken: `docker tag pre-tcd-phase4 hrayntra_aws-backendphase2:latest` then recreate API only. Confirm `HQ_GCI_ENABLED=1` still.
3. L2/L3: `tenant-candidate-directory-ROLLBACK.md`. L3 is forbidden during GCI soak.
