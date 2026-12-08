# GCI rollback

**Mongo:** shared prod `mongodb:27017` (live + testing APIs after DNS pin).
**Phase 0 archive:** `/home/ubuntu/backups/hryantra-app-20261129-0058.tar.gz`
**SHA256:** `ed50b74f3bab2f4ad82f4ff10bcd45056b2cde79626c25943f5649694388e89c`

## During Phase 5 soak (until merge code is deleted)

L1 is still available. Old merge stays in `hq-portal.service.js` behind `HQ_GCI_ENABLED`.

### L1 — Flag off (seconds)

```bash
# live only
grep HQ_GCI_ENABLED /home/ubuntu/apps/hrayntra_aws/backendphase2/.env
# set HQ_GCI_ENABLED=0 then:
cd /home/ubuntu/apps/hrayntra_aws
docker compose up -d --force-recreate --no-build --no-deps backendphase2
docker exec backendphase2 printenv HQ_GCI_ENABLED   # expect 0
```

`docker restart` does **not** reload `.env`. Recreate is required.
Do **not** restart `gci-indexer`. Testing stays `HQ_GCI_ENABLED=0`.

### L2 — Stop worker + drop GCI (minutes)

```bash
docker stop gci-indexer 2>/dev/null || true
docker exec mongodb mongosh headquarters --quiet --eval 'db.global_candidate_index.drop();'
```

Rebuild with `scripts/backfill-global-candidate-index.mjs` from live `backendphase2` only.

### L3 — Restore from Phase 0 archive (hours — disaster only)

Preconditions: SHA256 verified. Rohit writes **run L3 mongorestore --drop** in the same message.
Archive: `/home/ubuntu/backups/hryantra-app-20261129-0058.tar.gz`

## After Phase 5 merge deletion (not done yet)

L1 **goes away**. Flag off cannot restore the old merge because the merge block is gone.
Rollback is L2 (drop GCI, restore flag-off only if merge is redeployed from git history) or L3.

Do not update this section until soak PASS + merge deletion land.
