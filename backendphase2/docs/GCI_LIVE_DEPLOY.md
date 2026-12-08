# GCI live deploy (Phase 4 lesson)

Live `backendphase2` image (23 Nov 2026, `main` `823587af`) had **no** GCI module.
Setting `HQ_GCI_ENABLED=1` and restarting that image is a **no-op**.

## What Phase 4 actually did

1. Copy `src/modules/hq/global-candidate-index/` into live source + running container.
2. Add `HQ_GCI_ENABLED` to live `env.js` and the flag gate in `hq-portal.service.js` (legacy merge **kept**).
3. `docker tag` previous image `pre-gci-phase4`.
4. `docker commit` → `hrayntra_aws-backendphase2:latest`.
5. Set live `.env` `HQ_GCI_ENABLED=1`.
6. `docker compose up -d --force-recreate --no-build --no-deps backendphase2`.
7. Leave `gci-indexer` running. Testing flag stays `0`.

Script: `scripts/deploy-gci-list-to-live.sh`

Testing DNS trap: Compose service named `mongodb` is `mongodb-testing` (27018). Pin testing APIs with:

```yaml
extra_hosts:
  - "mongodb:host-gateway"
```

Backfill / indexer **always** run from live `backendphase2` / live network (`mongodb` → 27017).
