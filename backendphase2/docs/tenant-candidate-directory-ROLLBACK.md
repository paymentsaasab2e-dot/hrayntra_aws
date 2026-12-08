# TCD rollback

**Mongo:** shared prod `mongodb:27017` (live + testing APIs after DNS pin).  
**Do not use this to roll back GCI.** GCI has its own doc: `global-candidate-index-ROLLBACK.md`.

**Phase 0 archive:** `/home/ubuntu/backups/hryantra-app-20261129-1624.tar.gz`  
**SHA256:** `9d095646570c131b2e9fa4e504c1b5c3c4ca16bd06e4db429405ea642215fa64`

GCI soak until `2026-12-01T02:28:00Z` (03:28 Africa/Lagos): **do not run L3 on live**. L3 `--drop` restores whole app Mongo and **wipes GCI**.

## During TCD Phase 5 soak (until merge code is deleted)

L1 is available only after Phase 4 has put a `TCD_ENABLED` gate in the running image with legacy `getAll` **kept**. Before Phase 4 live, there is no TCD flag to flip — live `/candidate` is still legacy.

### L1 — Flag off (seconds)

```bash
# live only — after Phase 4 live has set the flag
grep TCD_ENABLED /home/ubuntu/apps/hrayntra_aws/backendphase2/.env
# set TCD_ENABLED=0 then:
cd /home/ubuntu/apps/hrayntra_aws
docker compose up -d --force-recreate --no-build --no-deps backendphase2
docker exec backendphase2 printenv TCD_ENABLED   # expect 0
docker exec backendphase2 printenv HQ_GCI_ENABLED  # must stay 1 during GCI soak
```

`docker restart` does **not** reload `.env`. Recreate is required.

**Do not** restart `gci-indexer`. **Do not** restart `tcd-indexer` for L1 (flag off is enough). Testing may keep its own `TCD_ENABLED`.

### L2 — Stop worker + drop TCD only (minutes)

Drops **`tenant_candidate_directory` only**. Never `global_candidate_index`. Never tenant `candidates` source collections.

```bash
docker stop tcd-indexer 2>/dev/null || true
docker exec mongodb mongosh headquarters --quiet --eval '
  db.tenant_candidate_directory.drop();
  db.tenant_candidate_directory_watermarks.drop();
  print("TCD_DROPPED", db.getCollectionNames().filter(n => n.indexOf("tenant_candidate") === 0).join(",") || "(none)");
  print("GCI_STILL", db.global_candidate_index.countDocuments());
'
```

Confirm `GCI_STILL` is the soak count (3962 ± writes). If GCI count is 0, **stop** — that is not L2.

Rebuild TCD later with `scripts/backfill-tenant-candidate-directory.mjs` from **live** `backendphase2` only (Phase 2+). That script does not exist in Phase 0.

### L3 — Restore from Phase 0 archive (hours — disaster only)

Preconditions:

1. SHA256 of the archive matches this file.
2. Rohit writes **run L3 mongorestore --drop** in the **same** message.
3. GCI soak is **not** in progress, or Rohit has explicitly accepted that L3 **wipes GCI**.

Archive path is filled after Phase 0 drill. Restore target is live `mongodb:27017` **only** under that order. The Phase 0 **drill** used `mongo-gci-drill` on host **27019** — that is not L3.

## After Phase 5 merge deletion (not done)

L1 **goes away**. Flag off cannot restore legacy `getAll` because the merge block is gone. Rollback is L2 (drop TCD, redeploy merge from git history) or L3.

Do not update this section until TCD soak PASS + merge deletion land.

## Forbidden (every layer)

- Drop `headquarters.global_candidate_index`.
- Stop or recreate `gci-indexer` as part of TCD rollback.
- `mongorestore --drop` onto live during GCI soak.
- `CANDIDATE_CREATE_INDEXES=1` on live.
- Binding anything TCD to host **27018** (`mongodb-testing`).
