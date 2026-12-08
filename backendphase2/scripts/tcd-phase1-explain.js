// mongosh — explain() winning plan must be IXSCAN for each TCD list shape.
(function tcdPhase1Explain() {
  if (db.getName() !== 'headquarters') {
    throw new Error('refusing: expected headquarters');
  }
  const col = db.tenant_candidate_directory;
  function winningIndex(explain) {
    function walk(node) {
      if (!node) return null;
      if (node.stage === 'IXSCAN') return node.indexName;
      if (node.inputStage) return walk(node.inputStage);
      if (node.inputStages) {
        for (let i = 0; i < node.inputStages.length; i += 1) {
          const hit = walk(node.inputStages[i]);
          if (hit) return hit;
        }
      }
      return null;
    }
    const qp = explain.queryPlanner || {};
    return walk(qp.winningPlan);
  }

  const cases = [
    {
      name: 'default_list',
      expect: 'tcd_list_default',
      cursor: col.find({ tenantDbName: 'inf01', visibility: 1 }).sort({ sortAt: -1, _id: -1 }),
    },
    {
      name: 'mine_assigned',
      expect: 'tcd_list_mine_assigned',
      cursor: col.find({ tenantDbName: 'inf01', visibility: 1, assignedToId: 'user1' }).sort({ sortAt: -1, _id: -1 }),
    },
    {
      name: 'stage',
      expect: 'tcd_list_stage',
      cursor: col.find({ tenantDbName: 'inf01', visibility: 1, stage: 'Interview' }).sort({ sortAt: -1, _id: -1 }),
    },
    {
      name: 'job',
      expect: 'tcd_list_job',
      cursor: col.find({ tenantDbName: 'inf01', visibility: 1, jobIds: 'job1' }).sort({ sortAt: -1, _id: -1 }),
    },
    {
      name: 'search',
      expect: 'tcd_search_keys',
      cursor: col.find({ tenantDbName: 'inf01', searchKeys: 'ada' }),
    },
  ];

  let fail = 0;
  cases.forEach(function (c) {
    const expl = c.cursor.explain();
    const idx = winningIndex(expl);
    const ok = idx === c.expect;
    print((ok ? 'IXSCAN_OK' : 'IXSCAN_FAIL') + ' ' + c.name + ' index=' + idx + ' expect=' + c.expect);
    if (!ok) fail += 1;
  });

  print('tcd_count ' + col.countDocuments());
  print('gci_count ' + db.global_candidate_index.countDocuments());
  if (fail) {
    throw new Error('explain IXSCAN failures: ' + fail);
  }
  print('PHASE1_EXPLAIN_OK');
})();
