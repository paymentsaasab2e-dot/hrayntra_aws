const hq = db.getSiblingDB('headquarters');
const tcd = hq.tenant_candidate_directory;
const gci = hq.global_candidate_index;
print('TCD', tcd.countDocuments());
print('GCI', gci.countDocuments());
print('COMMONS', db.getSiblingDB('candidatecommon').candidate_commons.countDocuments());
print('PORTAL', db.getSiblingDB('jobportal_phase2').candidates.countDocuments());
print('INF01', db.getSiblingDB('inf01').candidates.countDocuments());
print('TES01', db.getSiblingDB('tes01').candidates.countDocuments());
const dups = tcd
  .aggregate([
    { $group: { _id: { t: '$tenantDbName', d: '$dedupeKey' }, n: { $sum: 1 } } },
    { $match: { n: { $gt: 1 } } },
    { $count: 'dups' },
  ])
  .toArray();
const distinct = tcd
  .aggregate([{ $group: { _id: { t: '$tenantDbName', d: '$dedupeKey' } } }, { $count: 'n' }])
  .toArray();
print('DISTINCT', distinct[0] ? distinct[0].n : 0);
print('DUPS', dups[0] ? dups[0].dups : 0);
print('TEST_LEFTOVER', tcd.countDocuments({ email: 'tcd-phase3-test@hryantra.invalid' }));
print('INDEXER_WMS', hq.tenant_candidate_directory_indexer_watermarks.countDocuments());
print('GCI_INDEXES');
gci.getIndexes().forEach((ix) => print(ix.name, JSON.stringify(ix.key), ix.unique ? 'unique' : '', ix.sparse ? 'sparse' : ''));
print('TCD_INDEXES');
tcd.getIndexes().forEach((ix) => print(ix.name));
