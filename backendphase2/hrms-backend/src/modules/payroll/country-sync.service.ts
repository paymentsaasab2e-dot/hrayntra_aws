import prisma from '../../shared/prisma';
import { getCountryPack, normalizeCountryCode } from './country-packs';
import { getDefaultComponentsForPack } from './pack-defaults';
import { PayrollAdvancedService } from './payroll-advanced.service';

const HOLIDAYS_2026: Record<string, Array<{ date: string; name: string; type: string }>> = {
  CM: [
    { date: '2026-01-01', name: "New Year's Day", type: 'Public Holiday' },
    { date: '2026-02-11', name: 'Youth Day (Fête de la Jeunesse)', type: 'Public Holiday' },
    { date: '2026-03-20', name: 'Eid al-Fitr (End of Ramadan)', type: 'Public Holiday' },
    { date: '2026-04-03', name: 'Good Friday', type: 'Public Holiday' },
    { date: '2026-05-01', name: 'Labour Day (Fête du Travail)', type: 'Public Holiday' },
    { date: '2026-05-14', name: 'Ascension Day', type: 'Public Holiday' },
    { date: '2026-05-20', name: 'National Day (Fête Nationale)', type: 'Public Holiday' },
    { date: '2026-05-27', name: 'Eid al-Adha (Tabaski)', type: 'Public Holiday' },
    { date: '2026-08-15', name: 'Assumption of Mary', type: 'Public Holiday' },
    { date: '2026-12-25', name: 'Christmas Day', type: 'Public Holiday' },
  ],
  TD: [
    { date: '2026-01-01', name: "New Year's Day", type: 'Public Holiday' },
    { date: '2026-03-08', name: "International Women's Day", type: 'Public Holiday' },
    { date: '2026-04-06', name: 'Easter Monday', type: 'Public Holiday' },
    { date: '2026-05-01', name: 'Labour Day', type: 'Public Holiday' },
    { date: '2026-08-11', name: 'Independence Day', type: 'Public Holiday' },
    { date: '2026-11-28', name: 'Republic Day', type: 'Public Holiday' },
    { date: '2026-12-01', name: 'Freedom and Democracy Day', type: 'Public Holiday' },
    { date: '2026-12-25', name: 'Christmas Day', type: 'Public Holiday' },
  ],
  IN: [
    { date: '2026-01-26', name: 'Republic Day', type: 'Public Holiday' },
    { date: '2026-03-04', name: 'Holi', type: 'Public Holiday' },
    { date: '2026-04-03', name: 'Good Friday', type: 'Public Holiday' },
    { date: '2026-08-15', name: 'Independence Day', type: 'Public Holiday' },
    { date: '2026-10-02', name: 'Mahatma Gandhi Jayanti', type: 'Public Holiday' },
    { date: '2026-10-20', name: 'Dussehra', type: 'Public Holiday' },
    { date: '2026-11-08', name: 'Diwali', type: 'Public Holiday' },
    { date: '2026-12-25', name: 'Christmas Day', type: 'Public Holiday' },
  ],
  AE: [
    { date: '2026-01-01', name: "New Year's Day", type: 'Public Holiday' },
    { date: '2026-03-20', name: 'Eid al-Fitr', type: 'Public Holiday' },
    { date: '2026-05-27', name: 'Eid al-Adha', type: 'Public Holiday' },
    { date: '2026-12-02', name: 'UAE National Day', type: 'Public Holiday' },
  ],
  US: [
    { date: '2026-01-01', name: "New Year's Day", type: 'Public Holiday' },
    { date: '2026-05-25', name: 'Memorial Day', type: 'Public Holiday' },
    { date: '2026-07-04', name: 'Independence Day', type: 'Public Holiday' },
    { date: '2026-09-07', name: 'Labor Day', type: 'Public Holiday' },
    { date: '2026-11-26', name: 'Thanksgiving Day', type: 'Public Holiday' },
    { date: '2026-12-25', name: 'Christmas Day', type: 'Public Holiday' },
  ],
  SG: [
    { date: '2026-01-01', name: "New Year's Day", type: 'Public Holiday' },
    { date: '2026-02-17', name: 'Chinese New Year', type: 'Public Holiday' },
    { date: '2026-04-03', name: 'Good Friday', type: 'Public Holiday' },
    { date: '2026-05-01', name: 'Labour Day', type: 'Public Holiday' },
    { date: '2026-08-09', name: 'National Day', type: 'Public Holiday' },
    { date: '2026-12-25', name: 'Christmas Day', type: 'Public Holiday' },
  ],
};

const LEAVE_DEFAULTS: Record<string, { annual: number; sick: number; casual: number; carry: number; name: string }> = {
  CM: { annual: 24, sick: 15, casual: 6, carry: 12, name: 'Cameroon Labour Code Leave Plan (24/15/6)' },
  TD: { annual: 24, sick: 10, casual: 5, carry: 12, name: 'Chad Statutory Leave Plan (24/10/5)' },
  IN: { annual: 18, sick: 6, casual: 6, carry: 15, name: 'India Corporate Leave Plan (18/6/6)' },
  AE: { annual: 30, sick: 15, casual: 0, carry: 15, name: 'UAE Labour Law Leave Plan (30/15)' },
  US: { annual: 15, sick: 7, casual: 0, carry: 5, name: 'USA PTO & Sick Leave Plan (15/7)' },
  SG: { annual: 14, sick: 14, casual: 0, carry: 7, name: 'Singapore Employment Act Plan (14/14)' },
};

export class CountrySyncService {
  /**
   * One-click auto-sync of statutory salary structure, 2026 public holidays,
   * and baseline leave policy for any built-in or custom country pack.
   */
  static async autoSyncCountry(tenantId: string, rawCode: string) {
    const code = String(rawCode || '').trim().toUpperCase();
    const allPacks = await PayrollAdvancedService.listPacksForTenant(tenantId).catch(() => []);
    const matched = (Array.isArray(allPacks) ? allPacks : []).find(
      (p: any) => String(p?.code || '').toUpperCase() === code
    );
    const pack = matched || getCountryPack(normalizeCountryCode(code));
    const packCode = String(pack.code || code).toUpperCase();
    const countryName = pack.name || packCode;
    const currencyCode = pack.currency || 'XAF';

    // 1. Ensure default Salary Structure (PayrollComplianceProfile) exists for this country
    let structureCreated = false;
    const existingStruct = await prisma.payrollComplianceProfile.findFirst({
      where: {
        tenantId,
        country: { equals: countryName, mode: 'insensitive' },
      },
      select: { id: true, name: true },
    });

    if (!existingStruct) {
      const components =
        Array.isArray((pack as any).defaultComponents) && (pack as any).defaultComponents.length > 0
          ? (pack as any).defaultComponents
          : getDefaultComponentsForPack((pack as any).baseEngine || packCode);
      await prisma.payrollComplianceProfile.create({
        data: {
          tenantId,
          name: `${countryName} — Standard Monthly`,
          country: countryName,
          currencyCode,
          anchorType: packCode === 'CM' || packCode === 'TD' ? 'MONTHLY_GROSS' : 'ANNUAL_CTC',
          components: components as any,
          isDefault: true,
        },
      });
      structureCreated = true;
    }

    // 2. Sync official 2026 public holidays (idempotent, never overwrites existing dates)
    const holidayList = HOLIDAYS_2026[packCode] || [];
    let holidaysAdded = 0;
    for (const h of holidayList) {
      const d = new Date(`${h.date}T00:00:00.000Z`);
      const existing = await prisma.holiday.findFirst({
        where: { tenantId, date: d },
        select: { id: true },
      });
      if (existing) continue;
      try {
        await prisma.holiday.create({
          data: {
            tenantId,
            name: h.name,
            date: d,
            type: h.type,
            description: `Auto-synced from ${countryName} (${packCode}) statutory calendar`,
            isActive: true,
          },
        });
        holidaysAdded++;
      } catch {
        // Ignore unique index race condition
      }
    }

    // 3. Ensure baseline LeaveAccrualPlan exists for this country
    const lvDef = LEAVE_DEFAULTS[packCode] || {
      annual: 20,
      sick: 10,
      casual: 5,
      carry: 10,
      name: `${countryName} Standard Leave Plan`,
    };
    const planCode = `LV-${packCode}-STD`;
    let leavePlanSynced = false;
    const existingPlan = await prisma.leaveAccrualPlan.findFirst({
      where: { tenantId, code: planCode },
      select: { id: true },
    });
    if (!existingPlan) {
      await prisma.leaveAccrualPlan.create({
        data: {
          tenantId,
          code: planCode,
          name: lvDef.name,
          frequency: 'MONTHLY',
          annualEarned: lvDef.annual,
          annualSick: lvDef.sick,
          annualCasual: lvDef.casual,
          carryForwardLimit: lvDef.carry,
          lapseUnusedCasual: true,
          lapseUnusedSick: true,
          enableEncashment: true,
          maxEncashmentDays: 10,
          minBalanceRetention: 0,
          isDefault: false,
        },
      });
      leavePlanSynced = true;
    }

    return {
      countryCode: packCode,
      countryName,
      currencyCode,
      structureCreated,
      holidaysAdded,
      holidaysAvailable: holidayList.length,
      leavePlanSynced,
      leavePlanCode: planCode,
      statutoryNotes: pack.statutoryNotes || [],
    };
  }
}
