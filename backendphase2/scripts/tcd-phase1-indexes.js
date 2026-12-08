// mongosh file — headquarters only. Additive TCD collection + indexes.
// Must match src/modules/candidate/tenant-candidate-directory/tcd.types.js TCD_INDEX_SPECS.
(function tcdPhase1Indexes() {
  if (db.getName() !== 'headquarters') {
    throw new Error('refusing: expected headquarters, got ' + db.getName());
  }
  if (db.getCollectionNames().indexOf('global_candidate_index') < 0) {
    throw new Error('refusing: GCI missing');
  }

  const COLLECTION = 'tenant_candidate_directory';
  const SPECS = [
    { key: { tenantDbName: 1, dedupeKey: 1 }, name: 'tcd_tenant_dedupe_unique', unique: true, background: true },
    { key: { tenantDbName: 1, visibility: 1, sortAt: -1, _id: -1 }, name: 'tcd_list_default', background: true },
    { key: { tenantDbName: 1, visibility: 1, assignedToId: 1, sortAt: -1, _id: -1 }, name: 'tcd_list_mine_assigned', background: true },
    { key: { tenantDbName: 1, visibility: 1, stage: 1, sortAt: -1, _id: -1 }, name: 'tcd_list_stage', background: true },
    { key: { tenantDbName: 1, visibility: 1, jobIds: 1, sortAt: -1, _id: -1 }, name: 'tcd_list_job', background: true },
    { key: { tenantDbName: 1, searchKeys: 1 }, name: 'tcd_search_keys', background: true },
  ];

  const existing = db.getCollectionNames();
  if (existing.indexOf(COLLECTION) < 0) {
    db.createCollection(COLLECTION);
    print('collection_created ' + COLLECTION);
  } else {
    print('collection_exists ' + COLLECTION);
  }

  const col = db.getCollection(COLLECTION);
  print('tcd_count ' + col.countDocuments());

  SPECS.forEach(function (spec) {
    const opts = { name: spec.name, background: true };
    if (spec.unique) opts.unique = true;
    const result = col.createIndex(spec.key, opts);
    print('index_ok ' + spec.name + ' -> ' + result);
  });

  print('indexes ' + col.getIndexes().map(function (i) { return i.name; }).join(','));
  print('gci_count ' + db.global_candidate_index.countDocuments());
  print('PHASE1_INDEXES_OK');
})();
