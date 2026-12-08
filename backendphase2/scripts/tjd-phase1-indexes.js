// mongosh file — headquarters only. Additive TJD collection + indexes.
// Must match src/modules/job/tenant-job-directory/tjd.types.js TJD_INDEX_SPECS.
(function tjdPhase1Indexes() {
  if (db.getName() !== 'headquarters') {
    throw new Error('refusing: expected headquarters, got ' + db.getName());
  }
  if (db.getCollectionNames().indexOf('global_candidate_index') < 0) {
    throw new Error('refusing: GCI missing — wrong HQ db');
  }
  if (db.getCollectionNames().indexOf('tenant_candidate_directory') < 0) {
    throw new Error('refusing: TCD missing — do not proceed on incomplete HQ');
  }

  const COLLECTION = 'tenant_job_directory';
  const SPECS = [
    { key: { tenantDbName: 1, dedupeKey: 1 }, name: 'tjd_tenant_dedupe_unique', unique: true, background: true },
    { key: { tenantDbName: 1, visibility: 1, sortAt: -1, _id: -1 }, name: 'tjd_list_default', background: true },
    { key: { tenantDbName: 1, visibility: 1, status: 1, sortAt: -1, _id: -1 }, name: 'tjd_list_status', background: true },
    { key: { tenantDbName: 1, visibility: 1, createdById: 1, sortAt: -1, _id: -1 }, name: 'tjd_list_mine_created', background: true },
    { key: { tenantDbName: 1, visibility: 1, visibilityKeys: 1, sortAt: -1, _id: -1 }, name: 'tjd_list_visibility_keys', background: true },
    { key: { tenantDbName: 1, searchKeys: 1 }, name: 'tjd_search_keys', background: true },
  ];

  const existing = db.getCollectionNames();
  if (existing.indexOf(COLLECTION) < 0) {
    db.createCollection(COLLECTION);
    print('collection_created ' + COLLECTION);
  } else {
    print('collection_exists ' + COLLECTION);
  }

  const col = db.getCollection(COLLECTION);
  print('tjd_count_before ' + col.countDocuments());
  print('tcd_count ' + db.tenant_candidate_directory.countDocuments());
  print('gci_count ' + db.global_candidate_index.countDocuments());

  SPECS.forEach(function (spec) {
    const opts = { name: spec.name, background: true };
    if (spec.unique) opts.unique = true;
    const result = col.createIndex(spec.key, opts);
    print('index_ok ' + spec.name + ' -> ' + result);
  });

  print('indexes ' + col.getIndexes().map(function (i) { return i.name; }).join(','));
  print('PHASE1_TJD_INDEXES_OK');
})();
