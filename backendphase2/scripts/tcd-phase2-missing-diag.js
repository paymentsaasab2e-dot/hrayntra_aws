const inf = db.getSiblingDB('inf01').candidates;
const tcd = db.getSiblingDB('headquarters').tenant_candidate_directory;
print('inf01_all', inf.countDocuments());
print('tcd_inf01_tenant', tcd.countDocuments({ tenantDbName: 'inf01', origin: 'tenant' }));
print('updatedAt_types');
inf.aggregate([{ $group: { _id: { $type: '$updatedAt' }, n: { $sum: 1 } } }]).forEach((r) => printjson(r));
print('id_types');
inf.aggregate([{ $group: { _id: { $type: '$id' }, n: { $sum: 1 } } }]).forEach((r) => printjson(r));
print('distinct_id', inf.distinct('id').length);
const have = new Set(tcd.distinct('sourceId', { tenantDbName: 'inf01', origin: 'tenant' }));
print('tcd_distinct_sourceId', have.size);
let missing = 0;
let missingNoId = 0;
const samples = [];
inf.find({}, { id: 1, updatedAt: 1, firstName: 1, lastName: 1, email: 1 }).forEach((d) => {
  const sid = String(d.id || d._id);
  if (!have.has(sid) && !have.has(String(d._id))) {
    missing += 1;
    if (!d.id) missingNoId += 1;
    if (samples.length < 8) {
      samples.push({
        _id: String(d._id),
        id: d.id || null,
        updatedAt: d.updatedAt || null,
        t: d.updatedAt ? typeof d.updatedAt : 'missing',
      });
    }
  }
});
print('missing', missing, 'missingNoId', missingNoId);
printjson(samples);
