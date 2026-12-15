/**
 * Demo data for Timesheets & Project Billing (2 billable projects + draft/submitted/approved entries).
 *
 *   npx ts-node-dev --transpile-only --exit-child src/scripts/seed-timesheet-demo.ts
 */
import prisma from '../shared/prisma';
import { TimesheetService } from '../modules/timesheets/timesheet.service';

async function main() {
  const tenant =
    (await prisma.tenant.findFirst({ where: { name: { contains: 'Hryantra' } } })) ||
    (await prisma.tenant.findFirst());
  if (!tenant) {
    console.error('[timesheet-demo] No tenant found. Run the base seed first.');
    process.exit(1);
  }
  const admin = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' }, select: { id: true } });
  const summary = await TimesheetService.seedDemo(tenant.id, admin?.id);
  console.log('[timesheet-demo] Done:', summary);
}

main()
  .catch((err) => {
    console.error('[timesheet-demo] Failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
