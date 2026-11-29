const tcd = db.getSiblingDB('headquarters').tenant_candidate_directory;
['e88ae8a87cfb5f6078c743e9', '2eb82ad33eef95655fd83e42'].forEach((id) => {
  const row = tcd.findOne({ tenantDbName: 'tes01', sourceId: id, origin: 'tenant' });
  printjson({
    sourceId: id,
    assignedToId: row && row.assignedToId,
    createdById: row && row.createdById,
    visibilityKeys: row && row.visibilityKeys,
    stage: row && row.stage,
    name: row && row.name,
  });
});
