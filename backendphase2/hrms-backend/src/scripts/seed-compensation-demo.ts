/**
 * Demo data for Compensation Planning (merit cycle + recommendations from published reviews).
 *
 *   npx ts-node-dev --transpile-only --exit-child src/scripts/seed-compensation-demo.ts
 */
import prisma from '../shared/prisma';
import { CompensationPlanningService } from '../modules/compensation/planning/compensation-planning.service';

async function main() {
  const tenant =
    (await prisma.tenant.findFirst({ where: { name: { contains: 'Hryantra' } } })) ||
    (await prisma.tenant.findFirst());
  if (!tenant) {
    console.error('[compensation-demo] No tenant found. Run the base seed first.');
    process.exit(1);
  }
  const summary = await CompensationPlanningService.seedDemo(tenant.id);
  console.log('[compensation-demo] Done:', summary);
}

main()
  .catch((err) => {
    console.error('[compensation-demo] Failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
