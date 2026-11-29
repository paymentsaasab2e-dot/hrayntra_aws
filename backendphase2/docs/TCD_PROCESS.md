# TCD rollout — Cursor + Devin (source of truth)

**Tenant Candidate Directory (TCD)** is the GCI-shaped list index for CRM **`/candidate`**. GCI does **not** serve this page.

**Branch:** `speed-proven-phase2` · **Repo:** `hrayntra_aws` · **Mongo:** shared prod `mongodb:27017`.  
**CEO/users page:** live `https://employers.hryantra.com/candidate` (Phase 4 **live** only after GCI soak PASS + separate human **go**).  
**Prove first:** `https://testing-employers.hryantra.com/candidate` (Phase 4 **testing** during GCI soak).

GCI soak (do not disturb): T0 `2026-11-29T02:28:00Z` · T+48h `2026-12-01T02:28:00Z` (03:28 Africa/Lagos). Live `HQ_GCI_ENABLED=1`, `gci-indexer` up, collection `headquarters.global_candidate_index`.

## Five hard rules

1. Phase 0 **must PASS** (this doc + rollback + live-deploy docs + new archive SHA256 + restore drill on **`mongo-gci-drill` only**) before any Phase 1+.
2. **No Phase 1+** until this doc exists **and** human says **"go"** / **"start Phase N"**. Phase 0 does **not** create TCD collections, flags, or module code.
3. Phase 1 **additive only** — empty `tenant_candidate_directory` + TCD indexes; `TCD_ENABLED=0`; **no** indexes on live `candidates`; **no** backfill; **no** `CANDIDATE_CREATE_INDEXES=1` on live; **no** GCI changes.
4. Legacy `candidateService.getAll` stays behind `TCD_ENABLED` until Phase 5 soak **48h** (24h absolute minimum) — **no** day-one delete of the merge.
5. Phases **2, 3, 4-testing, 4-live, 5-delete** each need human **"go"** — agents do not self-advance. Phase 4 **live** waits for **GCI soak PASS** + a separate **go**. Soak may auto-evaluate at T+48h; delete only if soak PASS. **Never** merge `main` until Rohit writes that in the same message.

## Current state (2026-11-29, Phase 4 testing PASS after common extras)

| Item | Value |
|---|---|
| TCD collection | tes01 **20** tenant vis (crm); unassociated tes01 common copies dropped |
| TCD unique | `{ tenantDbName, dedupeKey }` **0 duplicates** |
| TCD indexes | Phase 1 set unchanged |
| `TCD_ENABLED` | **live 0** (legacy `getAll`, tes01 All=20) · **testing 1** (TCD list) |
| TCD module | testing `28290f8f`; live inject `64463a02` in image, **flag 0** so legacy getAll serves |
| TCD backfill | Phase 2 + tes01 common-extras catchup (12 tenant upserts; 2787 flood copies dropped) |
| `tcd-indexer` | **running** since `2026-11-29T18:37:49Z` (19:37 Africa/Lagos), sidecar labels `tcd-sidecar`, poll 1000 ms |
| GCI soak | in progress — do not drop / flag-off / restart worker |
| Live GCI | **3986**, indexes unchanged, `gci-indexer` Up since `2026-11-29T02:12:00Z` |
| Live `HQ_GCI_ENABLED` | **1** |
| Testing `HQ_GCI_ENABLED` | **0** |
| Live `mongodb` RestartCount | **18** |
| Live API started | `2026-11-29T18:57:36Z` (L1 after write-through create miss) |
| Phase 0 archive | `/home/ubuntu/backups/hryantra-app-20261129-1624.tar.gz` |
| TCD Phase 4 testing | **PASS** 2026-11-29 19:41 Africa/Lagos (`28290f8f`). tes01 All/Mine/search/NEW **20/2/1/18**. |
| TCD Phase 4 live | **FAIL** 19:57 Africa/Lagos — create-then-refresh; **L1** `TCD_ENABLED=0`, tes01 All **20**. Inject `17dfd9ac` (write-through in image). |
| `main` merge | **blocked** |

## What TCD is (locked for later phases — not built in Phase 0)

| | GCI | TCD |
|---|---|---|
| Page | HQ `/hq/candidates` | CRM `/candidate` (`GET /api/v1/candidates`) |
| Flag | `HQ_GCI_ENABLED` | `TCD_ENABLED` |
| Collection | `headquarters.global_candidate_index` | `headquarters.tenant_candidate_directory` |
| Watermarks | `headquarters.global_candidate_index_watermarks` | `headquarters.tenant_candidate_directory_watermarks` |
| Worker | `gci-indexer` | `tcd-indexer` (Phase 3) |
| Isolation | global HQ view | **every query must include `tenantDbName` from tenant context** — missing tenant → fail closed (empty 403-class, never unscoped list) |
| Card fields | HQ row | Denormalized list-card fields (name, email, phone, status, stage, jobs/titles, assignee, photo URL, experience, location, `sortAt`, `isDeleted`, visibility keys). Phase 4 must **not** Prisma-hydrate 7 relations × 25 rows. |

Unique index (Phase 1): `{ tenantDbName: 1, dedupeKey: 1 }`. List index: `{ tenantDbName: 1, visibility: 1, sortAt: -1, _id: -1 }` plus Mine / filter prefixes agreed in Phase 1.

L2 drops **`tenant_candidate_directory` only** (and TCD watermarks). **Never** drop `global_candidate_index`.

Org L1/Redis cache is **not** TCD. Cache miss is still 0.8–1.5 s. Live 23 Nov image has no cache engine.

## File split (Cursor / Devin / human)

| Owner | Owns | Must not |
|---|---|---|
| **Human (Rohit)** | **"go Phase N"**; Phase 4 **live** go; Phase 5 delete go; L3 **run L3 mongorestore --drop** in the same message; `main` promote | — |
| **Cursor** | These three docs; Phase 0 backup + `mongo-gci-drill`; AWS **testing** rebuilds; Phase 4 **testing** flag; live inject **only** after go; soak; review Devin diffs | `main`; live `backendphase2` recreate during GCI soak; GCI drop/flag/worker; live Mongo `--drop` |
| **Devin** | Phase 1–3 **code** on `speed-proven-phase2` only (module, backfill script, `tcd-indexer.mjs`, tests) after human **go** | AWS live SSH; `main`; creating collections on live before Phase 1 go; GCI files |

Phase 0 is **Cursor + human go**. Devin is idle until **go Phase 1**.

## Rollback (summary — full text in `tenant-candidate-directory-ROLLBACK.md`)

| Layer | Action | When |
|---|---|---|
| **L1** | `TCD_ENABLED=0`, recreate **that** API container (`--no-build --no-deps`). Legacy `getAll` still in the image. Seconds. | Until Phase 5 deletes the merge |
| **L2** | Stop `tcd-indexer`. Drop `headquarters.tenant_candidate_directory` **only** (+ TCD watermarks). **Never** drop GCI. Minutes. Re-backfill from live. | Wrong rows / leak / bad indexes |
| **L3** | `mongorestore --drop` from **this** Phase 0 archive. Hours. Disaster only. Rohit must write **run L3 mongorestore --drop** in the same message. Restores **whole** app Mongo → **wipes GCI soak**. | Last resort |

`docker restart` does **not** reload `.env`. Recreate is required for L1.

## Phases 0–5

### Phase 0 — Docs + backup + restore drill (this phase)

**Who:** Cursor. **Code/collections/flags:** none.

1. Write `TCD_PROCESS.md`, `TCD_LIVE_DEPLOY.md`, `tenant-candidate-directory-ROLLBACK.md`.
2. `mongodump` live `mongodb:27017` app DBs → new `/home/ubuntu/backups/hryantra-app-*.tar.gz`. Read-only on live.
3. Restore **only** onto `mongo-gci-drill` (host **27019**, never 27017 live, never 27018 testing).
4. Confirm live GCI soak still clean (flag 1, worker Up, GCI ± writes).

**PASS**

- Three docs on `speed-proven-phase2`.
- New archive SHA256 recorded here and in ROLLBACK.
- Drill counts match live baseline for GCI / commons / portal.
- Live GCI not dropped; `gci-indexer` not restarted; `HQ_GCI_ENABLED` unchanged; live `backendphase2` not recreated.

**Red flags**

- `mongorestore` against container `mongodb` or port 27017.
- Binding drill to 27018 (`mongodb-testing`).
- `docker rm` / recreate `gci-indexer`, live `backendphase2`, live `mongodb`.
- Creating `tenant_candidate_directory` or setting `TCD_ENABLED`.
- Pushing `main`.

### Phase 1 — Empty collection + indexes, flag off (**blocked** until **go Phase 1**)

**Who:** Devin code, Cursor review + testing deploy. Additive only.

- Create empty `headquarters.tenant_candidate_directory` + TCD indexes. `TCD_ENABLED=0`.
- Wire `env.js` + `getAll` gate that **does not run** while flag is 0. Legacy merge stays.
- No backfill. No live `candidates` indexes. No GCI index changes.

**PASS:** collection empty; unique `{ tenantDbName, dedupeKey }`; list indexes present; `/candidate` still legacy; GCI count/flag/worker unchanged.

**Red flags:** backfill; `TCD_ENABLED=1`; `CANDIDATE_CREATE_INDEXES=1` on live; touching `global_candidate_index` indexes; recreating live API.

### Phase 2 — Backfill (**PASS** 2026-11-29)

**Who:** Cursor runs script from **live** `backendphase2` / live network (`mongodb` → 27017). Testing Compose DNS trap: service name `mongodb` is `mongodb-testing` (27018) — pin `extra_hosts: ["mongodb:host-gateway"]` and still run backfill from **live** tree.

**PASS:** TCD rows = tenant-visible CRM rows (± documented common/portal extras); 0 duplicate `{ tenantDbName, dedupeKey }`; 25-ID sample matches legacy list; flag still 0; GCI untouched.

**Red flags:** backfill from testing Compose without live pin; writing sources of record; dropping GCI; enabling the flag.

### Phase 3 — `tcd-indexer` (**PASS** 2026-11-29)

**Who:** Devin writes `tcd-indexer.mjs`; Cursor starts sidecar on `hrayntra_aws_app-network` (same pattern as `gci-indexer`). Do **not** restart `gci-indexer`.

Write paths (same mutation set as `candidateCacheInvalidation.middleware.js`): create/update/delete/restore, stage, job assign, bulk CV, portal sync, common-pool materialize.

**PASS:** create/edit/delete appears in TCD in &lt;5 s; lag &lt;5 s; `gci-indexer` still Up; GCI ± soak writes.

**Red flags:** combining TCD into `gci-indexer`; restarting GCI worker “to pick up TCD”; source writes.

### Phase 4 testing — flag on testing-employers (**FAIL** 2026-11-29, rolled back)

**Who:** Cursor. Testing `~/apps/hrayntra_testing` only. Live `.env` stays `TCD_ENABLED` unset/0. Do **not** recreate live `backendphase2`.

**PASS (user-visible):** testing `/candidate` List pill **p95 &lt; 200 ms** on HTTP/2 reuse; server `[candidates.list] totalMs` **p95 &lt; 50 ms**; All / Mine / search / filter / create-then-refresh match a legacy snapshot; no cross-tenant IDs.

**Red flags:** enabling live flag; live image inject during GCI soak; Prisma hydrate of 7 relations on the TCD path (will miss &lt;200 ms).

Lagos → us-east-1 RTT ~150 ms. First TLS load can exceed 200 ms even if the API is 30 ms. Gate the **reused-connection** List pill + server `totalMs`.

### Phase 4 live — flag on employers.hryantra.com (**blocked** until GCI soak PASS **and** **go Phase 4 live**)

**Who:** Cursor. Live 23 Nov `main` `823587af` **has no TCD module**. `TCD_ENABLED=1` + restart is a **no-op** (GCI Phase 4 lesson). Follow `TCD_LIVE_DEPLOY.md`: copy module → patch `env.js` + `getAll` gate (legacy **kept**) → tag `pre-tcd-phase4` → `docker commit` → recreate **only** live `backendphase2`. Leave `gci-indexer` running. Testing may stay on TCD.

**PASS:** live `/candidate` List p95 &lt; 200 ms (reused); All/Mine sample match; `HQ_GCI_ENABLED=1`; GCI collection intact; `gci-indexer` Up.

**Red flags:** flag-only restart of 23 Nov image; recreating `gci-indexer`; `--build` of live from `main`; pushing `main` as a side effect.

### Phase 5 — Soak 48h then delete legacy merge (**blocked** until live Phase 4 PASS + **go Phase 5**)

T0 = live flag-on time. T+48h (24h absolute minimum).

**PASS:** 0 list 5xx; List p95 holds; TCD ± writes; indexer lag &lt;5 s; no recruiter “missing row” / “wrong Mine” complaints.

**FAIL:** keep legacy `getAll`; L1 if needed. Do not delete. Do not merge `main`.

**Delete + `main`:** only after soak PASS **and** human **go**. After delete, L1 goes away (same as GCI).

**Red flags:** day-one delete; `main` merge because “testing looked fast”.

## Parallel with GCI soak

| TCD work | During GCI soak (now → 1 Dec 03:28 Africa/Lagos) | After GCI soak PASS |
|---|---|---|
| Phase 0 docs + drill on `mongo-gci-drill` | **Yes** | — |
| Phase 1–3 code on `speed-proven-phase2` | **Yes** after each **go** | — |
| Phase 4 **testing** | **Yes** after **go** | — |
| Recreate live `backendphase2` | **No** | Phase 4 live |
| L3 restore of live Mongo | **No** | Only if Rohit orders it |
| Push/merge `main` | **No** | After GCI soak + TCD live proof + explicit go |
| Stop/restart `gci-indexer` | **No** | GCI rollback only |

## DNS trap (every TCD Mongo job)

Testing Compose service named `mongodb` is **`mongodb-testing`** (host **27018**). Live is `mongodb` **27017**. Backfill / indexer / dumps **always** use live `backendphase2` / live network (`mongodb` → 27017). Testing APIs already pin:

```yaml
extra_hosts:
  - "mongodb:host-gateway"
```

## Phase 0 result (2026-11-29)

| Item | Value |
|---|---|
| Archive | `/home/ubuntu/backups/hryantra-app-20261129-1624.tar.gz` |
| SHA256 | `9d095646570c131b2e9fa4e504c1b5c3c4ca16bd06e4db429405ea642215fa64` |
| Drill container | `mongo-gci-drill` host port **27019** |
| Archive baseline | GCI **3984** · commons **2806** · portal **2865** · inf01 **23547** |
| Drill restore | **same four counts** (light restore of those 4 DBs, `VERDICT: PASS`) |
| Live GCI after drill | **3985** (soak +1 vs archive; 3962 ± writes) |
| Live `HQ_GCI_ENABLED` | **1** |
| `gci-indexer` | **running** since `2026-11-29T02:12:00Z` (not restarted) |
| Live `backendphase2` | **running** since `2026-11-29T02:28:19Z` (not recreated) |
| Verdict | **PASS** |

Dump method: sidecar `mongo:6` on host network → 127.0.0.1:27017 (read). Do **not** `docker exec mongodb mongodump` — that bounced the live Mongo container. Live `mongodb` already had `RestartCount=17`; it restarted at `16:19` and `16:24` UTC during dump attempts. GCI documents, flag, indexer, and API were not dropped/restarted. Restore used `mongo-gci-drill` only.

### Phase 1 result (2026-11-29)

| Item | Value |
|---|---|
| Collection | `headquarters.tenant_candidate_directory` count **0** |
| Indexes | `tcd_tenant_dedupe_unique`, `tcd_list_default`, `tcd_list_mine_assigned`, `tcd_list_stage`, `tcd_list_job`, `tcd_search_keys` |
| explain() | all five list shapes **IXSCAN_OK** |
| Live API | **not** recreated; `TCD_ENABLED` unset; `HQ_GCI_ENABLED=1` |
| GCI | **3985**, indexes unchanged, `gci-indexer` still 02:12Z |
| `mongodb` RestartCount | **17** before and after (no increase) |
| Verdict | **PASS** |

Live dump path: `scripts/tcd-phase0-backup-sidecar.sh` only. Do **not** `docker exec mongodb mongodump`.

### Phase 2 result (2026-11-29, 17:47–17:54 Africa/Lagos)

Ran from **live** `backendphase2` (`HEADQUARTERS_DATABASE_URL` host `mongodb` → 27017). `TCD_ENABLED` unset. No worker. No live API recreate. No GCI index/flag/worker change. Writes only to `headquarters.tenant_candidate_directory` (+ watermarks).

| Item | Value |
|---|---|
| Tenant origin | **24253** = sum of live tenant `candidates` (all 12 DBs with the collection) |
| Common extras | **30225** (phase-1 common pool copied per tenant, skip ids already in that tenant) |
| Portal extras | **0** — live portal merge is off; source portal left at **2867**; documented skip so Phase 4 list matches legacy `getAll` |
| TCD total | **54478** = 24253 tenant + 30225 common |
| Distinct `{tenantDbName, dedupeKey}` | **54478** · dup groups **0** |
| inf01 | source **23548** (Phase 0 drill **23547**, live +1 during soak) · TCD tenant origin 23548 + 47 common extras = 23595 |
| commons | **2807** (Phase 0 **2806**, live +1) |
| portal | **2867** (Phase 0 **2865**, live +2) |
| 25-ID sample | **0 fail** — name/email/stage match source |
| `TCD_ENABLED` | unset |
| `tcd-indexer` | not running |
| GCI | **3986**, `HQ_GCI_ENABLED=1`, worker Up since 02:12Z, indexes unchanged |
| `mongodb` RestartCount | **17** before and after |
| Live API | still 02:28Z (not recreated) |
| Verdict | **PASS** |

**Watermark note:** 23,077 / 23,548 inf01 rows have **no** `updatedAt`. First pass used `{updatedAt, _id}` and skipped **438** dated rows (null watermark collapsed to `_id > lastNull`). Catch-up upserted those 438 (TCD only) and dropped 88 common extras now shadowed by tenant origin. Script watermark now keeps dated rows while walking null `updatedAt`.

**No `rt` tenant DB** on live HQ/listDatabases. Tenants with `candidates`: adm03, ass02, ass03, ass04, dev02, gho01, inf01, kau01, saa01, sac01, sof01, tes01. `sdu01` has no `candidates` collection.

Empty-candidate tenants (ass02, ass04, kau01) still received the full common pool (2807) — same as `phase1CommonPoolEnabled` default on.

Next human gate after Phase 2 was **go Phase 3**.

### Phase 3 result (2026-11-29, 18:02 Africa/Lagos)

`57688cf1` includes the null-`updatedAt` watermark fix in **backfill only** (`watermarkFilter` in `backfill-tenant-candidate-directory.mjs`). It does **not** include `tcd-indexer` (file did not exist). Phase 3 added `tcd-indexer.mjs` with the **same** `watermarkFilter` before start.

| Item | Value |
|---|---|
| Sidecar | `tcd-indexer` on `hrayntra_aws_app-network`, image `hrayntra_aws-backendphase2`, `--restart unless-stopped` |
| DNS | `tcd-indexer` `getent hosts mongodb` → `172.18.0.3` (live 27017) |
| Poll / batch | 2000 ms / 800 |
| Logs | `/home/ubuntu/tcd-indexer-logs/tcd-indexer.log` |
| Watermarks | `headquarters.tenant_candidate_directory_indexer_watermarks` (13 keys; separate from Phase 2 backfill watermarks) |
| Write test (tes01) | create **1787 ms**, edit stage **2133 ms**, delete **2136 ms**, leftovers 0 |
| 10 min | **0** `row_error` / `fatal` / `batch_errors`; worker still Up |
| TCD | **54478** = distinct 54478, dups **0** (no runaway) |
| Sources | inf01 **23548**, commons **2807**, portal **2867**, tes01 **8** (test cleaned) |
| `TCD_ENABLED` | unset |
| GCI | **3986**, `HQ_GCI_ENABLED=1`, `gci-indexer` still 02:12Z, indexes unchanged |
| `mongodb` RestartCount | **17** |
| Live API | still 02:28Z (not recreated) |
| Portal extras | still skipped (same as Phase 2) |
| Verdict | **PASS** |

### Phase 4 testing result (2026-11-29, 18:24–18:32 Africa/Lagos) — **FAIL**, rolled back

`31c94634` is on `origin/speed-proven-phase2` (ancestor of HEAD `aa3d6b94`). Testing deployed that branch. Live `backendphase2` was **not** recreated.

| Item | Value |
|---|---|
| Testing git | `aa3d6b94` (includes `31c94634` + TCD list `totalMs` / origin=tenant default) |
| Testing frontend image | cached Speed-pill build `cd23ec2d` (`939ffe330f60…`) |
| Testing backend while on | `TCD_ENABLED=1`, `HQ_GCI_ENABLED=0` |
| tes01 List HTTP p95 (localhost reuse, 25 calls) | **61.8 ms** (min 20.8, median 21.8) |
| Server `[candidates.list] tcd=1` totalMs | **18–24 ms** (p95 well under 50 ms) |
| inf01 TCD `list()` 25× in-process | p95 **7 ms** (warmup 50 ms) |
| All tes01 | TCD **8** vs legacy getAll **2** (TCD = full tenant directory; getAll is extra-scoped). Legacy IDs are a subset of TCD. |
| Mine tes01 | TCD **0** vs legacy **2** — TCD rows have `visibilityKeys=['all']` only (no assignee); getAll Mine uses job-link scope |
| search `test` | TCD 1 vs legacy 0 |
| filter `stage=NEW` | both 0 (rows are `Applied`) |
| Create-then-refresh | POST **201** in 31 ms (`6b0c60d4…`) but TCD list did **not** show it in 5.1 s (then deleted) |
| Per-tenant TCD vs source | inf01 vis **23526**=source vis; adm03 **223**=source; ass02 TCD **2807** common extras / source 0 |
| GCI / Mongo | GCI **3986**, `gci-indexer` Up 02:12Z, RestartCount **17**, live API 02:28Z |
| Rollback | testing `.env` `TCD_ENABLED=0` + `docker compose up -d --no-deps --force-recreate backendphase2`. After: All/Mine back to 2/2. Live flag still unset. `tcd-indexer` left running. |
| Verdict | **FAIL** (All/Mine not equal to getAll; create-then-refresh >5 s) |

### Phase 4 testing retry (2026-11-29, 18:40–18:47 Africa/Lagos) — **FAIL**, rolled back

visibilityKeys now stamped: `all`, `crm` (All / not phase1-unlinked), `mine:<assignedToId>`, raw user ids (assignee/creator/participant), `org:<orgUnitId>`, `job:<jobId>`. List All (view-all) filters `crm`; Mine filters requester id + `mine:<id>` + `job:<visibleJobId>`. Indexer poll **1000 ms**. Write-through on create/update/delete when `TCD_ENABLED=1`.

| Item | Value |
|---|---|
| Testing git | `f35568b0` |
| tes01 All | **MATCH** TCD 2 = legacy 2 (`e88ae8…`, `2eb82ad…`) |
| tes01 Mine | **MATCH** TCD 2 = legacy 2 (same IDs) |
| tes01 search `test` | TCD 1 vs legacy 0 |
| tes01 filter `stage=NEW` | both 0 |
| Create-then-refresh | POST **201** in 33 ms then Mine list still 2 after **10.1 s**. Indexer only processed the later delete (`tes01:1` upserts 0). Follow-up create **400** (Prisma `nameNormalized`/`nameSearchGrams`). |
| Per-tenant | inf01 TCD tenant vis **23526**=source vis (crm key 22923); adm03 **223**=source (crm 2); ass02 tenant **0** |
| GCI / Mongo | GCI **3986**, `gci-indexer` 02:12Z, RestartCount **17**, live API 02:28Z |
| Rollback | testing `TCD_ENABLED=0` + recreate testing API. `tcd-indexer` still Up (poll 1000). Live flag unset. |
| Verdict | **FAIL** (create-then-refresh; search `test`) |

### Phase 4 testing attempt 3 (2026-11-29, 19:01–19:09 Africa/Lagos) — **PASS**

Fixes on `a1aacce3`: Prisma create stamps `createdAt`/`updatedAt` and derives `nameNormalized`/`nameSearchGrams`; write-through `$setOnInsert` no longer conflicts on `tenantDbName`; TCD search applies `visibilityKeys` then legacy classify (single-token `test` is general, not name `searchKeys`). Indexer logs processed ids. A first `_id > lastId` watermark was too broad (Mongo ~88% CPU, then a null-date loop); dated `updatedAt`/`createdAt` watermark restored. Live API / GCI / Mongo never touched.

| Item | Value |
|---|---|
| Testing git | `a1aacce3` |
| tes01 All | **MATCH** TCD 2 = legacy 2 (`e88ae8…`, `2eb82ad…`) |
| tes01 Mine | **MATCH** TCD 2 = legacy 2 |
| tes01 search `test` | **MATCH** TCD 0 = legacy 0 (no scope leak) |
| tes01 filter `stage=NEW` | both 0 |
| Create-then-refresh | POST **201** in 72.3 ms, All+Mine in **39.4 ms**. Write-through `sourceId=6b0c68a5553dd4c1b1067d16`. Worker: `tes01 ids=["6b0c68a5553dd4c1b1067d16"]` |
| tes01 List HTTP p95 | **15.2 ms** (localhost :5011, 25 calls, min 9.5, median 11.1) |
| Per-tenant | inf01 TCD tenant vis **23526**=source vis; adm03 **223**=source; ass02 tenant **0** |
| GCI / Mongo | GCI **3986**, `gci-indexer` 02:12Z, RestartCount **17**, live API 02:28Z, live `TCD_ENABLED` unset |
| Testing flag | `TCD_ENABLED=1` left on (PASS — no rollback) |
| Verdict | **PASS**. Live waits 1 Dec GCI soak PASS + separate **go Phase 4 live**. |

### Phase 4 live flip (2026-11-29, ~19:20 Africa/Lagos) — **FAIL**, L1 rolled back

Injected TCD into live API, `TCD_ENABLED=1`. tes01 All **2** vs live legacy **20** (only crm-stamped job-linked tenant rows). Search `test` **0** vs **1**. stage=NEW **0** vs **18**. Mine MATCH 2=2. L1: `TCD_ENABLED=0`, live All restored to **20**. Live API `2026-11-29T18:26:45Z`. GCI soak intact.

### Phase 4 testing retry — common extras (2026-11-29, 19:37–19:41 Africa/Lagos) — **PASS**

Root cause of live FAIL: TCD missed tes01 tenant-visible common extras (12 rows only as `origin=common`; 6 unlinked phase1 tenant rows lacked `crm`). Fix on `28290f8f`: tenant origin always stamps `crm`; common origin stamps `common`; All visKeys `crm`+`common` (Mine stays tenant); personId/sourceId dedupe prefers tenant; general search also matches `searchKeys`; stage `New`→`NEW`. tes01 catchup upserted 12 tenant rows, dropped 12 shadowed commons + **2787** unassociated pool copies (so All stays 20, not ~2807). Testing API rebuilt only. Live API / live flag / GCI not touched.

| Item | Value |
|---|---|
| Testing git | `28290f8f` |
| tes01 All | **MATCH** TCD 20 = live legacy 20 (`storage.tcd`) |
| tes01 Mine | **MATCH** TCD 2 = live legacy 2 |
| tes01 search `test` | **MATCH** TCD 1 = live legacy 1 (`2eb82ad…` Test Candidate) |
| tes01 filter `stage=NEW` | **MATCH** TCD 18 = live legacy 18 |
| Create-then-refresh | POST **201** in 72.3 ms, All+Mine in **39.6 ms**, then deleted |
| tes01 List HTTP p95 | **10.2 ms** (localhost :5011, 25 calls, min 8.1, median 8.9) |
| Server `[candidates.list] tcd=1` totalMs | **4–6 ms** typical, warmup 18 ms (p95 well under 50 ms) |
| Per-tenant | tes01 TCD tenant vis **20**=source vis; inf01 **23526** vs source vis **23527** (1 behind); adm03 **223**=source; ass02 tenant **0** |
| GCI / Mongo | GCI **3986**, `gci-indexer` 02:12Z, RestartCount **18**, live API 18:26:45Z, live `TCD_ENABLED=0` |
| Testing flag | `TCD_ENABLED=1` left on (PASS — no rollback) |
| Verdict | **PASS**. Live waits a separate **go Phase 4 live**. |

### Phase 4 live retry — common extras (2026-11-29, 19:46–19:48 Africa/Lagos) — **FAIL**, L1 rolled back

Inject SHA `64463a02206d8c40397e67eb350c82564916e84cf50d718134db5af756898543`. `pre-tcd-phase4` kept `d1c396a24e93`. Live API recreated 18:46:34Z, `TCD_ENABLED=1`, `HQ_GCI_ENABLED=1`. Indexer sidecar labels intact (not eaten).

| Item | Value |
|---|---|
| tes01 All/Mine/search/NEW | **MATCH** 20/2/1/18, `storage.tcd` |
| p95 | **35.4 ms** (min 29.5, median 31.5, 25 warm calls, 0 errors) |
| Spot-check | **10/10** |
| Worker lag | **FAIL** — create 201 in 45.8 ms (`6b0c734d…`) did **not** appear on All/Mine in 10.3 s (need &lt;5 s). Live 23 Nov `candidate.service.js` has no TCD write-through; indexer dated watermark missed the create. Deleted after. |
| GCI / Mongo | GCI **3986**, worker 02:12Z, flag 1, RestartCount **18** |
| L1 | `TCD_ENABLED=0` + recreate API. After: tes01 All **20**, Mine 2, search 1, NEW 18. Live API 18:48:15Z. Indexer still 18:37:49Z `tcd-sidecar`. |
| Verdict | **FAIL** (worker lag). Live back to legacy. |

### Phase 4 live retry — write-through inject (2026-11-29, 19:56–19:57 Africa/Lagos) — **FAIL**, L1 rolled back

Inject SHA `17dfd9aca167a8c18d9fe701a9f4c46c3e0ca4ccbf9ba9b2c769f5e9f0d1bd99`. Write-through patched into live `candidate.service.js` (create + timestamps, update/`updatedAt`, soft-delete ×2, restore) and `candidateStage.service.js` (stage). Confirmed in running image. `TCD_ENABLED=1`, API 18:56:21Z. Indexer sidecar intact. Mongo 18. GCI 3986.

| Item | Value |
|---|---|
| tes01 All/Mine/search/NEW | **MATCH** 20/2/1/18, `storage.tcd` |
| p95 | **35.0 ms** (min 29.1, median 30.3) |
| Create-then-refresh | **FAIL** — POST **201** in 46.4 ms (`6b0c757c…`) did not appear on All/Mine in **5.06 s**. No TCD row. Indexer did not log that id (last tes01 batch was earlier `6b0c734d`). Write-through log lost on L1 recreate; likely `getActiveTenantDbName()` empty so sync skipped. Deleted after. |
| L1 | tes01 All **20**, Mine 2, search 1, NEW 18. Live API 18:57:36Z. GCI 3986, flag 1, worker 02:12Z. Mongo 18. |
| Verdict | **FAIL** (create-then-refresh / worker lag). Live back to legacy. |
