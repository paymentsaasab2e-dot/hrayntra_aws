import test from 'node:test';
import assert from 'node:assert/strict';
import { TCD_COLLECTION, TCD_INDEX_SPECS } from './tcd.types.js';
import { toTcdUpsert, tcdDocToCandidateRow } from './tcd.mapper.js';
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
  assert.deepEqual(doc.visibilityKeys, ['all', 'user1']);
  const row = tcdDocToCandidateRow(doc);
  assert.equal(row.id, '507f1f77bcf86cd799439011');
  assert.equal(row.tenantDbName, 'inf01');
});
