/**
 * Demo data for Payroll & Statutory (PAY-01 … PAY-10).
 *
 *   npx ts-node-dev --transpile-only --exit-child src/scripts/seed-payroll-demo.ts
 */
import prisma from '../shared/prisma';
import { PayrollService } from '../modules/payroll/payroll.service';

async function main() {
  const tenant =
    (await prisma.tenant.findFirst({ where: { name: { contains: 'Hryantra' } } })) ||
    (await prisma.tenant.findFirst());
  if (!tenant) {
    console.error('[payroll-demo] No tenant found. Run the base seed first.');
    process.exit(1);
  }
  const admin = await prisma.user.findFirst({
    where: { tenantId: tenant.id, role: 'ADMIN' },
    select: { id: true },
  });
  const summary = await PayrollService.seedDemo(tenant.id, admin?.id);
  console.log('[payroll-demo] Done:', summary);
}

main()
  .catch((err) => {
    console.error('[payroll-demo] Failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
