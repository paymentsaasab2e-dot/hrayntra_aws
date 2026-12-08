import test from 'node:test';
import assert from 'node:assert/strict';
import { TCD_COLLECTION, TCD_INDEX_SPECS } from './tcd.types.js';
import { toTcdUpsert, tcdDocToCandidateRow, normalizeTcdStage } from './tcd.mapper.js';
import {
  buildMineTcdMongoFilter,
  buildTcdVisibilityKeys,
  mineKeyFor,
  jobKeyFor,
} from './tcd.visibilityKeys.js';
import { classifyTcdSearch, tcdSearchMongoFilter } from './tcd.search.js';
import { env } from '../../../config/env.js';

test('TCD collection name is tenant_candidate_directory', () => {
  assert.equal(TCD_COLLECTION, 'tenant_candidate_directory');
});

test('Phase 1 index names cover unique, default list, Mine assigned, stage, job, search', () => {
  const names = TCD_INDEX_SPECS.map((s) => s.name);
  assert.deepEqual(names, [
    'tcd_tenant_dedupe_unique',
    'tcd_list_default',
    'tcd_list_mine_assigned',
    'tcd_list_visibility_keys',
    'tcd_list_stage',
    'tcd_list_job',
    'tcd_search_keys',
  ]);
  const unique = TCD_INDEX_SPECS.find((s) => s.name === 'tcd_tenant_dedupe_unique');
  assert.equal(unique.unique, true);
  assert.deepEqual(unique.key, { tenantDbName: 1, dedupeKey: 1 });
});

test('TCD_ENABLED defaults off unless process env is exactly 1', () => {
  assert.equal(env.TCD_ENABLED, process.env.TCD_ENABLED === '1');
  assert.equal(process.env.TCD_ENABLED === '1', false);
});

test('toTcdUpsert fails closed without tenantDbName', () => {
  assert.throws(() => toTcdUpsert({ id: 'abc' }, 'tenant', {}), /tenantDbName/);
});

test('toTcdUpsert writes tenant-scoped dedupeKey and searchKeys', () => {
  const doc = toTcdUpsert(
    {
      id: '507f1f77bcf86cd799439011',
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'Ada@Example.com',
      phone: '123',
      assignedJobs: ['job1'],
      assignedToId: 'user1',
    },
    'tenant',
    { tenantDbName: 'inf01' },
  );
  assert.equal(doc.tenantDbName, 'inf01');
  assert.equal(doc.dedupeKey, 'tenant:inf01:507f1f77bcf86cd799439011');
  assert.equal(doc.emailNormalized, 'ada@example.com');
  assert.ok(doc.searchKeys.includes('ada'));
  assert.ok(doc.searchKeys.includes('ada@example.com'));
  assert.equal(doc.visibility, 1);
  assert.ok(doc.visibilityKeys.includes('all'));
  assert.ok(doc.visibilityKeys.includes('user1'));
  assert.ok(doc.visibilityKeys.includes(mineKeyFor('user1')));
  assert.ok(doc.visibilityKeys.includes(jobKeyFor('job1')));
  assert.ok(doc.visibilityKeys.includes('crm'));
  const row = tcdDocToCandidateRow(doc);
  assert.equal(row.id, '507f1f77bcf86cd799439011');
  assert.equal(row.tenantDbName, 'inf01');
});

test('buildTcdVisibilityKeys stamps all, mine:assignee, org, jobLink', () => {
  const keys = buildTcdVisibilityKeys({
    assignedToId: 'u1',
    createdById: 'u2',
    orgUnitId: 'org9',
    assignedJobs: ['j1'],
    participantIds: ['u3'],
  });
  assert.ok(keys.includes('all'));
  assert.ok(keys.includes('mine:u1'));
  assert.ok(keys.includes('u1'));
  assert.ok(keys.includes('u2'));
  assert.ok(keys.includes('u3'));
  assert.ok(keys.includes('org:org9'));
  assert.ok(keys.includes('job:j1'));
  assert.ok(keys.includes('crm'));
  assert.equal(keys.includes('mine'), false);
});

test('single-token search is general but still matches searchKeys (legacy test → Test Candidate)', () => {
  assert.equal(classifyTcdSearch('test').kind, 'general');
  const filter = tcdSearchMongoFilter('test');
  assert.equal(filter.searchKeys, undefined);
  assert.ok(Array.isArray(filter.$or));
  assert.ok(filter.$or.some((clause) => clause.searchKeys === 'test'));
  assert.ok(filter.$or.some((clause) => clause.title));
});

test('tenant origin always stamps crm, including unlinked phase1', () => {
  const keys = buildTcdVisibilityKeys({ source: 'phase1' }, { origin: 'tenant' });
  assert.ok(keys.includes('crm'));
  assert.equal(keys.includes('common'), false);
});

test('common origin stamps common, not crm', () => {
  const keys = buildTcdVisibilityKeys({ source: 'phase1' }, { origin: 'common' });
  assert.ok(keys.includes('common'));
  assert.equal(keys.includes('crm'), false);
});

test('normalizeTcdStage maps New to NEW for stage=NEW filters', () => {
  assert.equal(normalizeTcdStage('New'), 'NEW');
  assert.equal(normalizeTcdStage('NEW'), 'NEW');
  assert.equal(normalizeTcdStage('Applied'), 'Applied');
});

test('two-token name search uses searchKeys after visibility', () => {
  assert.equal(classifyTcdSearch('Ada Lovelace').kind, 'name');
  assert.deepEqual(tcdSearchMongoFilter('Ada Lovelace'), {
    searchKeys: { $all: ['ada', 'lovelace'] },
  });
});

test('Mine TCD filter uses user keys + jobIds, not job: visibilityKeys', () => {
  const empty = buildMineTcdMongoFilter('');
  assert.deepEqual(empty, { _id: { $in: [] } });

  const userOnly = buildMineTcdMongoFilter('u1', []);
  assert.deepEqual(userOnly, {
    visibilityKeys: { $in: ['u1', mineKeyFor('u1')] },
  });

  const withJobs = buildMineTcdMongoFilter('u1', ['j1', 'j2', 'j1']);
  assert.deepEqual(withJobs, {
    $or: [
      { visibilityKeys: { $in: ['u1', mineKeyFor('u1')] } },
      { jobIds: { $in: ['j1', 'j2'] } },
    ],
  });
  assert.equal(JSON.stringify(withJobs).includes('job:j1'), false);
});
