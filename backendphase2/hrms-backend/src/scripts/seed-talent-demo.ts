/**
 * Demo data for Talent 9-Box / skills / succession.
 *
 *   npx ts-node-dev --transpile-only --exit-child src/scripts/seed-talent-demo.ts
 *
 * Hooked from scripts/dev-with-db.mjs after the performance demo (unless SKIP_TALENT_DEMO=1).
 */
import prisma from '../shared/prisma';
import { TalentSuccessionService } from '../modules/performance/succession/talent-succession.service';

async function main() {
  const tenant =
    (await prisma.tenant.findFirst({ where: { name: { contains: 'Hryantra' } } })) ||
    (await prisma.tenant.findFirst());
  if (!tenant) {
    console.error('[talent-demo] No tenant found. Run the base seed first.');
    process.exit(1);
  }

  const year = process.env.TALENT_DEMO_YEAR || '2026';
  console.log(`[talent-demo] Seeding for tenant ${tenant.name} (${tenant.id}), year ${year}...`);
  const summary = await TalentSuccessionService.seedTalentDemo(tenant.id, year);
  console.log('[talent-demo] Done:', {
    year: summary.year,
    skills: summary.skills,
    assessments: summary.assessments,
    hiPo: summary.hiPoCount,
    risks: summary.riskCount,
    plans: summary.plans,
  });
}

main()
  .catch((err) => {
    console.error('[talent-demo] Failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
