#!/usr/bin/env node
/**
 * Phase 5 soak sample. GCI reads + source counts only. No source writes.
 * Times a GCI list query (same index as /hq/candidates). Exits after close.
 */
import { MongoClient } from 'mongodb';
import fs from 'fs';

const OUT = process.env.GCI_SOAK_LOG || '/var/log/gci/gci-soak.jsonl';

function str(v) {
  return String(v || '').trim();
}
function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}
function pct(sorted, p) {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

async function main() {
  const hqUrl = str(process.env.HEADQUARTERS_DATABASE_URL);
  const portalUrl = str(process.env.JOB_PORTAL_DATABASE_URL || process.env.DATABASE_URL);
  const commonUrl = str(process.env.CANDIDATE_COMMON_DATABASE_URL);
  if (hostOf(hqUrl) !== 'mongodb') throw new Error('not live mongodb host');

  const hq = new MongoClient(hqUrl);
  const portal = new MongoClient(portalUrl);
  const common = new MongoClient(commonUrl);
  await Promise.all([hq.connect(), portal.connect(), common.connect()]);
  const gci = hq.db('headquarters').collection('global_candidate_index');
  const wm = hq.db('headquarters').collection('global_candidate_index_watermarks');
  const portalCol = portal.db('jobportal_phase2').collection('candidates');
  const commonCol = common.db('candidatecommon').collection('candidate_commons');

  const times = [];
  for (let i = 0; i < 3; i += 1) {
    await gci.find({ visibility: 1 }).sort({ sortAt: -1, _id: -1 }).limit(50).toArray();
  }
  for (let i = 0; i < 25; i += 1) {
    const t0 = Date.now();
    await gci.find({ visibility: 1 }).sort({ sortAt: -1, _id: -1 }).limit(50).toArray();
    times.push(Date.now() - t0);
  }
  times.sort((a, b) => a - b);

  const [gciCount, commons, portalN, watermarks] = await Promise.all([
    gci.countDocuments(),
    commonCol.countDocuments(),
    portalCol.countDocuments(),
    wm.find().toArray(),
  ]);

  const row = {
    t: new Date().toISOString(),
    gci: gciCount,
    commons,
    portal: portalN,
    p50_ms: pct(times, 50),
    p95_ms: pct(times, 95),
    watermarks: watermarks.map((w) => ({
      _id: w._id,
      ts: w.watermark?.ts,
      id: w.watermark?.id,
      updatedAt: w.updatedAt,
    })),
    HQ_GCI_ENABLED: process.env.HQ_GCI_ENABLED || '',
  };
  const line = JSON.stringify(row);
  console.log(line);
  try {
    fs.mkdirSync(OUT.slice(0, OUT.lastIndexOf('/')), { recursive: true });
    fs.appendFileSync(OUT, `${line}\n`);
  } catch (e) {
    console.error(String(e.message || e));
  }
  await Promise.all([hq.close(), portal.close(), common.close()]);
}

main().catch((e) => {
  console.error(String(e?.stack || e));
  process.exit(1);
});
