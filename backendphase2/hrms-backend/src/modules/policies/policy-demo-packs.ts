import { DEFAULT_HR_RULES, TenantHrRules } from './policy-rules';

export type PolicyRegion = 'CM' | 'IN' | 'AE' | 'US' | 'EU' | 'SG' | 'GLOBAL' | string;

export const POLICY_REGIONS: { code: PolicyRegion; label: string; hint: string }[] = [
  { code: 'CM', label: 'Cameroon', hint: 'Law No. 92/007 — 40h/wk, 24 annual days, CNPS' },
  { code: 'IN', label: 'India', hint: 'Shops Act / Factories Act flavoured leave & attendance' },
  { code: 'AE', label: 'UAE', hint: 'Labour Law leave, Friday–Saturday weekend norms' },
  { code: 'US', label: 'United States', hint: 'PTO-style accrual, FLSA-oriented hours' },
  { code: 'EU', label: 'European Union', hint: 'Working Time Directive style leave floors' },
  { code: 'SG', label: 'Singapore', hint: 'Employment Act leave & notice patterns' },
  { code: 'GLOBAL', label: 'Global baseline', hint: 'Neutral starter when region is mixed' },
];

export type DemoRegulation = {
  code: string;
  title: string;
  region: PolicyRegion;
  authority: string;
  summary: string;
  content: string;
};

export type DemoPolicyPack = {
  key: string;
  region: PolicyRegion;
  title: string;
  summary: string;
  regulationCodes: string[];
  /** Partial overrides merged onto DEFAULT_HR_RULES */
  rules: Partial<TenantHrRules>;
};

export const DEMO_REGULATIONS: DemoRegulation[] = [
  {
    code: 'CM-LABOUR-92-007',
    title: 'Cameroon Labour Code (Law No. 92/007)',
    region: 'CM',
    authority: 'Ministry of Labour and Social Security (MINTSS)',
    summary: '40h/week baseline, 24 paid annual leave days/year, rest periods, and notice rules.',
    content:
      'Summary: Standard working week is 40 hours (or sector equivalent). Paid annual leave accrues at 2 working days/month (24 working days/year), with statutory CNPS social security registration.',
  },
  {
    code: 'CM-CNPS',
    title: 'CNPS Social Security Obligations',
    region: 'CM',
    authority: 'Caisse Nationale de Prévoyance Sociale (CNPS)',
    summary: 'Employer and employee pension, family benefits, and work-accident coverage.',
    content:
      'Summary: Employees must provide valid CNPS numbers and NIU for monthly statutory declarations and benefits coverage.',
  },
  {
    code: 'IN-SHOPS-ACT',
    title: 'Shops and Establishments Act (state model)',
    region: 'IN',
    authority: 'State Labour Department',
    summary: 'Governs working hours, weekly offs, leave and overtime for commercial establishments.',
    content:
      'Demo summary: Establishments must grant earned leave, weekly holidays, and limit daily hours. Exact entitlements vary by state; this pack uses a common Indian corporate baseline.',
  },
  {
    code: 'IN-MATERNITY',
    title: 'Maternity Benefit Act, 1961',
    region: 'IN',
    authority: 'Ministry of Labour & Employment',
    summary: '26 weeks maternity leave for eligible employees; related protections.',
    content: 'Demo summary: Maternity leave entitlement and job protection for covered women employees.',
  },
  {
    code: 'IN-POSH',
    title: 'POSH Act, 2013',
    region: 'IN',
    authority: 'Ministry of Women & Child Development',
    summary: 'Prevention of Sexual Harassment — ICC, awareness, and redressal duties.',
    content: 'Demo summary: Employers must constitute an Internal Committee and run awareness programs.',
  },
  {
    code: 'AE-LABOUR-2021',
    title: 'UAE Labour Law (Federal Decree-Law No. 33 of 2021)',
    region: 'AE',
    authority: 'Ministry of Human Resources & Emiratisation',
    summary: 'Employment contracts, leave, working time and end-of-service norms for private sector.',
    content: 'Demo summary: Annual leave, sick leave, and notice periods under UAE private-sector labour law.',
  },
  {
    code: 'US-FLSA',
    title: 'Fair Labor Standards Act (FLSA)',
    region: 'US',
    authority: 'U.S. Department of Labor',
    summary: 'Federal overtime, minimum wage, and recordkeeping framework.',
    content: 'Demo summary: Non-exempt overtime after 40 hours/week; PTO remains employer policy.',
  },
  {
    code: 'US-FMLA',
    title: 'Family and Medical Leave Act (FMLA)',
    region: 'US',
    authority: 'U.S. Department of Labor',
    summary: 'Unpaid job-protected leave for qualifying family/medical reasons (eligible employers).',
    content: 'Demo summary: Up to 12 weeks unpaid leave for eligible employees at covered employers.',
  },
  {
    code: 'EU-WTD',
    title: 'Working Time Directive 2003/88/EC',
    region: 'EU',
    authority: 'European Union',
    summary: 'Minimum rest, weekly working time ceilings, and paid annual leave floors.',
    content: 'Demo summary: At least 4 weeks paid annual leave; average weekly hours limits with rest periods.',
  },
  {
    code: 'EU-GDPR-HR',
    title: 'GDPR — HR data processing duties',
    region: 'EU',
    authority: 'EU / national DPAs',
    summary: 'Lawful basis, retention, and employee data rights for HR processing.',
    content: 'Demo summary: Process employee data with a lawful basis; honour access/erasure where applicable.',
  },
  {
    code: 'SG-EA',
    title: 'Singapore Employment Act',
    region: 'SG',
    authority: 'Ministry of Manpower',
    summary: 'Statutory leave, rest days, and notice for covered employees.',
    content: 'Demo summary: Annual leave scales with service; sick leave and notice periods are statutory.',
  },
  {
    code: 'GLOBAL-ILO',
    title: 'ILO core labour principles (baseline)',
    region: 'GLOBAL',
    authority: 'International Labour Organization',
    summary: 'Non-binding baseline for multinational starters before localising.',
    content: 'Demo summary: Fair working time, rest, and non-discrimination principles as a starter pack.',
  },
];

function leaveAttendanceExit(
  leave: Partial<TenantHrRules['leave']>,
  attendance: Partial<TenantHrRules['attendance']>,
  exit: Partial<TenantHrRules['exit']>
): Partial<TenantHrRules> {
  return { leave: leave as any, attendance: attendance as any, exit: exit as any };
}

export const DEMO_POLICY_PACKS: DemoPolicyPack[] = [
  {
    key: 'CM-LEAVE-2026',
    region: 'CM',
    title: 'Cameroon — Leave & Attendance 2026',
    summary: 'Cameroon Labour Code baseline: 24 annual leave days, 40h/week WAT schedule, and 30-day notice.',
    regulationCodes: ['CM-LABOUR-92-007', 'CM-CNPS'],
    rules: leaveAttendanceExit(
      {
        annualCasualLeave: 6,
        annualSickLeave: 10,
        annualEarnedLeave: 24,
        leaveAdvanceNoticeDays: 5,
        maxConsecutiveLeaveDays: 24,
      },
      {
        workStartTime: '08:00',
        workEndTime: '17:00',
        gracePeriodMinutes: 15,
        allowRemotePunch: false,
      },
      {
        standardNoticeDays: 30,
        probationNoticeDays: 15,
        probationMonths: 3,
        allowLeaveDuringNotice: false,
      }
    ),
  },
  {
    key: 'IN-LEAVE-2026',
    region: 'IN',
    title: 'India — Leave & Attendance 2026',
    summary: 'Casual / sick / earned leave with alternate-Saturday style week and 30-day notice.',
    regulationCodes: ['IN-SHOPS-ACT', 'IN-MATERNITY', 'IN-POSH'],
    rules: leaveAttendanceExit(
      {
        annualCasualLeave: 12,
        annualSickLeave: 12,
        annualEarnedLeave: 15,
        leaveAdvanceNoticeDays: 3,
        maxConsecutiveLeaveDays: 15,
      },
      {
        workStartTime: '09:30',
        workEndTime: '18:30',
        gracePeriodMinutes: 15,
        allowRemotePunch: true,
      },
      {
        standardNoticeDays: 30,
        probationNoticeDays: 15,
        probationMonths: 6,
        allowLeaveDuringNotice: false,
      }
    ),
  },
  {
    key: 'AE-LEAVE-2026',
    region: 'AE',
    title: 'UAE — Leave & Attendance 2026',
    summary: 'Labour-law oriented annual leave, Friday–Saturday offs, 30-day notice.',
    regulationCodes: ['AE-LABOUR-2021'],
    rules: leaveAttendanceExit(
      {
        annualCasualLeave: 5,
        annualSickLeave: 15,
        annualEarnedLeave: 30,
        leaveAdvanceNoticeDays: 5,
        maxConsecutiveLeaveDays: 30,
      },
      {
        workStartTime: '09:00',
        workEndTime: '18:00',
        gracePeriodMinutes: 10,
        allowRemotePunch: false,
      },
      {
        standardNoticeDays: 30,
        probationNoticeDays: 14,
        probationMonths: 6,
        allowLeaveDuringNotice: true,
      }
    ),
  },
  {
    key: 'US-PTO-2026',
    region: 'US',
    title: 'United States — PTO & Hours 2026',
    summary: 'Flexible PTO-style bucket with FLSA-aware attendance defaults.',
    regulationCodes: ['US-FLSA', 'US-FMLA'],
    rules: leaveAttendanceExit(
      {
        annualCasualLeave: 10,
        annualSickLeave: 5,
        annualEarnedLeave: 15,
        leaveAdvanceNoticeDays: 2,
        maxConsecutiveLeaveDays: 20,
      },
      {
        workStartTime: '09:00',
        workEndTime: '17:00',
        gracePeriodMinutes: 5,
        allowRemotePunch: true,
      },
      {
        standardNoticeDays: 14,
        probationNoticeDays: 7,
        probationMonths: 3,
        allowLeaveDuringNotice: true,
      }
    ),
  },
  {
    key: 'EU-LEAVE-2026',
    region: 'EU',
    title: 'EU — Working Time & Leave 2026',
    summary: 'Directive-aligned annual leave floor and stricter working-time defaults.',
    regulationCodes: ['EU-WTD', 'EU-GDPR-HR'],
    rules: leaveAttendanceExit(
      {
        annualCasualLeave: 5,
        annualSickLeave: 10,
        annualEarnedLeave: 20,
        leaveAdvanceNoticeDays: 5,
        maxConsecutiveLeaveDays: 20,
      },
      {
        workStartTime: '09:00',
        workEndTime: '17:30',
        gracePeriodMinutes: 10,
        allowRemotePunch: true,
      },
      {
        standardNoticeDays: 30,
        probationNoticeDays: 14,
        probationMonths: 6,
        allowLeaveDuringNotice: true,
      }
    ),
  },
  {
    key: 'SG-LEAVE-2026',
    region: 'SG',
    title: 'Singapore — Employment Act Leave 2026',
    summary: 'Employment Act style annual leave and rest-day oriented attendance.',
    regulationCodes: ['SG-EA'],
    rules: leaveAttendanceExit(
      {
        annualCasualLeave: 0,
        annualSickLeave: 14,
        annualEarnedLeave: 14,
        leaveAdvanceNoticeDays: 3,
        maxConsecutiveLeaveDays: 14,
      },
      {
        workStartTime: '09:00',
        workEndTime: '18:00',
        gracePeriodMinutes: 10,
        allowRemotePunch: false,
      },
      {
        standardNoticeDays: 30,
        probationNoticeDays: 14,
        probationMonths: 3,
        allowLeaveDuringNotice: false,
      }
    ),
  },
  {
    key: 'GLOBAL-BASE-2026',
    region: 'GLOBAL',
    title: 'Global baseline — Leave & Attendance 2026',
    summary: 'Neutral starter pack before you localise to a customer region.',
    regulationCodes: ['GLOBAL-ILO'],
    rules: {
      leave: DEFAULT_HR_RULES.leave,
      attendance: DEFAULT_HR_RULES.attendance,
      exit: DEFAULT_HR_RULES.exit,
    },
  },
];

export function getPack(key: string) {
  return DEMO_POLICY_PACKS.find((p) => p.key === key) || null;
}

export function packsForRegion(region?: string) {
  if (!region || region === 'ALL') return DEMO_POLICY_PACKS;
  return DEMO_POLICY_PACKS.filter((p) => p.region === region);
}
