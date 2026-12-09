# GCI rollback (post Phase 5)

**Mongo:** shared prod `mongodb:27017` (live + testing APIs after DNS pin).

## Backups (Phase 0)

| Archive | SHA256 |
|---|---|
| `/home/ubuntu/backups/hryantra-app-20261129-0058.tar.gz` | `ed50b74f3bab2f4ad82f4ff10bcd45056b2cde79626c25943f5649694388e89c` |
| `/home/ubuntu/backups/hryantra-app-20261129-1624.tar.gz` | `9d095646570c131b2e9fa4e504c1b5c3c4ca16bd06e4db429405ea642215fa64` |

Image tag retained: `hrayntra_aws-backendphase2:pre-gci-phase4`.

## L1 — gone

Phase 5 deleted the legacy portal+common merge in `hq-portal.service.js` `listAllCandidates`.
Setting `HQ_GCI_ENABLED=0` **cannot** restore the old merge. Do not treat flag-off as rollback.

To temporarily restore merge code you must redeploy an older git SHA / image that still contains the merge block (not recommended; prefer L2/L3).

## L2 — Stop worker + drop GCI (minutes)

Does **not** delete portal/common/tenant source data. Only drops the GCI collection.

```bash
docker stop gci-indexer 2>/dev/null || true
docker exec mongodb mongosh headquarters --quiet --eval 'db.global_candidate_index.drop();'
```

Rebuild (live container only):

```bash
docker exec -w /app backendphase2 node /app/scripts/backfill-global-candidate-index.mjs
# then restart gci-indexer sidecar
```

`/hq/candidates` stays broken until GCI is rebuilt (or an older merge-era image is redeployed).

## L3 — Restore from Phase 0 archive (hours — disaster only)

Preconditions: SHA256 verified. Rohit writes **run L3 mongorestore --drop** in the same message.

```bash
# Verify first
sha256sum /home/ubuntu/backups/hryantra-app-20261129-0058.tar.gz
# expect ed50b74f3bab2f4ad82f4ff10bcd45056b2cde79626c25943f5649694388e89c
```

Archive: `/home/ubuntu/backups/hryantra-app-20261129-0058.tar.gz`  
Alternate: `/home/ubuntu/backups/hryantra-app-20261129-1624.tar.gz` (`9d095646…`).

## Do not

- Drop portal / candidatecommon / tenant DBs as “GCI rollback”
- Touch TCD / TJD / dashboard_tile_cache as part of GCI L2
- Re-enable a half-deleted merge path without a full older image
