/**
 * Demo data for Feedback & 1:1s / 360 (kudos, peer feedback, notes, 1:1s, open 360 cycle).
 *
 *   npx ts-node-dev --transpile-only --exit-child src/scripts/seed-feedback-demo.ts
 */
import prisma from '../shared/prisma';
import { FeedbackService } from '../modules/feedback/feedback.service';

async function main() {
  const tenant =
    (await prisma.tenant.findFirst({ where: { name: { contains: 'Hryantra' } } })) ||
    (await prisma.tenant.findFirst());
  if (!tenant) {
    console.error('[feedback-demo] No tenant found. Run the base seed first.');
    process.exit(1);
  }
  const admin = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' }, select: { id: true } });
  const summary = await FeedbackService.seedDemo(tenant.id, admin?.id);
  console.log('[feedback-demo] Done:', summary);
}

main()
  .catch((err) => {
    console.error('[feedback-demo] Failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
