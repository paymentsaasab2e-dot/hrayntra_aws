import { tcdRepository } from '../src/modules/candidate/tenant-candidate-directory/tcd.repository.js';

const times = [];
for (let i = 0; i < 25; i += 1) {
  const t0 = Date.now();
  await tcdRepository.list({ tenantDbName: 'inf01', filter: { origin: 'tenant' }, limit: 25 });
  times.push(Date.now() - t0);
}
times.sort((a, b) => a - b);
const p95 = times[Math.min(times.length - 1, Math.round(0.95 * (times.length - 1)))];
console.log(JSON.stringify({ min: times[0], p95, max: times[times.length - 1], n: times.length, times }));
process.exit(0);
