/**
 * Reference parity test suite verifying all 37 employees + 2 company totals
 * from 6_HRMS_Global_Payroll_Engine (1).xlsx (sheet Test_Results).
 * Run with: npx ts-node-dev --transpile-only --exit-child src/modules/payroll/engine/__tests__/workbook-parity.test.ts
 */
import {
  calculateEmployeePayroll,
  DEFAULT_ENGINE_TABLES,
  EmployeeEngineInput,
  PayInput,
  runPreApprovalChecks,
  SiteConfig,
  buildClientSheet,
  buildStatutoryDue,
} from '../index';

const SITES: Record<string, SiteConfig> = {
  'MOI-YDE': { site: 'MOI-YDE', company: 'MOI', companyName: 'MOI Foods Cameroon Ltd SA', siteName: 'Yaoundé', country: 'CM', region: 'Centre', city: 'Yaoundé', risk: 'C', period: '2026-11-01', payBasis: 'GROSS', leaveMode: 'SEPARATE', margin: 0.07, vat: 0.1925, vatOn: 'MARGIN', flatSocial: 0, flatTax: 0, insurance: 0, status: 'DRAFT' },
  'MOI-DLA': { site: 'MOI-DLA', company: 'MOI', companyName: 'MOI Foods Cameroon Ltd SA', siteName: 'Douala', country: 'CM', region: 'Littoral', city: 'Douala', risk: 'C', period: '2026-11-01', payBasis: 'GROSS', leaveMode: 'SEPARATE', margin: 0.07, vat: 0.1925, vatOn: 'MARGIN', flatSocial: 0, flatTax: 0, insurance: 0, status: 'DRAFT' },
  'AA-DLA': { site: 'AA-DLA', company: 'AFRICA-ACCESS', companyName: 'Africa Access Cameroon SARL', siteName: 'Douala', country: 'CM', region: 'Littoral', city: 'Douala', risk: 'A', period: '2026-12-01', payBasis: 'NET_FLAT', daysBasis: 'CALENDAR', leaveMode: 'CONTINUE', margin: 0, vat: 0.1925, vatOn: 'MARGIN', flatSocial: 0.2281, flatTax: 0.092, insurance: 25000, status: 'DRAFT' },
  'AA-TD': { site: 'AA-TD', company: 'AFRICA-ACCESS', companyName: 'Africa Access Cameroon SARL', siteName: 'Chad', country: 'TD', period: '2026-12-01', risk: 'A', payBasis: 'NET_FLAT', daysBasis: 'CALENDAR', leaveMode: 'CONTINUE', margin: 0, vat: 0.1925, vatOn: 'MARGIN', flatSocial: 0.2281, flatTax: 0.092, insurance: 25000, status: 'DRAFT' },
  'DEMO-NDJ': { site: 'DEMO-NDJ', company: 'DEMO-TD', companyName: 'Demo client Chad', siteName: "N'Djamena", country: 'TD', region: "N'Djamena", city: "N'Djamena", risk: 'A', period: '2026-12-01', payBasis: 'GROSS', leaveMode: 'CONTINUE', margin: 0.07, vat: 0, vatOn: 'MARGIN', flatSocial: 0, flatTax: 0, insurance: 0, status: 'DRAFT' },
  'DEMO-MUM': { site: 'DEMO-MUM', company: 'DEMO-IN', companyName: 'Demo client India', siteName: 'Mumbai', country: 'IN', region: 'Maharashtra', city: 'Mumbai', risk: 'A', period: '2026-12-01', payBasis: 'GROSS', leaveMode: 'CONTINUE', margin: 0.05, vat: 0.18, vatOn: 'TOTAL', flatSocial: 0, flatTax: 0, insurance: 0, status: 'DRAFT' },
  'DEMO-HIS': { site: 'DEMO-HIS', company: 'DEMO-IN', companyName: 'Demo client India', siteName: 'Hisar', country: 'IN', region: 'Haryana', city: 'Hisar', risk: 'A', period: '2026-12-01', payBasis: 'GROSS', leaveMode: 'CONTINUE', margin: 0.05, vat: 0.18, vatOn: 'TOTAL', flatSocial: 0, flatTax: 0, insurance: 0, status: 'DRAFT' },
  'DEMO-DXB': { site: 'DEMO-DXB', company: 'DEMO-AE', companyName: 'Demo client UAE', siteName: 'Dubai', country: 'AE', region: 'Dubai', city: 'Dubai', risk: 'A', period: '2026-12-01', payBasis: 'GROSS', leaveMode: 'CONTINUE', margin: 0.05, vat: 0.05, vatOn: 'MARGIN', flatSocial: 0, flatTax: 0, insurance: 0, status: 'DRAFT' },
};

interface TestCase {
  emp: EmployeeEngineInput;
  pay: PayInput;
  expGross: number;
  expNetToPay: number;
  expClientDue: number;
  tol?: number;
}

const CASES: TestCase[] = [
  // MOI Foods Yaoundé (9)
  { emp: { emp: 'MOI-Y01', name: 'Staff Y01', site: SITES['MOI-YDE'], category: 'WORKER' }, pay: { items: { BASE: 49900, ADDITIONAL: 9554, SENIORITY_SET: 1861, TRANSPORT: 35563, LEAVE_AGREED: 96878, LEAVE_REMINDER: 96878 }, leaveDays: 26 }, expGross: 208286, expNetToPay: 183893, expClientDue: 267041 },
  { emp: { emp: 'MOI-Y02', name: 'Staff Y02', site: SITES['MOI-YDE'], category: 'WORKER' }, pay: { items: { BASE: 102105, ADDITIONAL: 15268, SENIORITY_SET: 1861, OVERTIME_PACK: 25339, TRANSPORT: 40000 }, advance: 52500 }, expGross: 184573, expNetToPay: 112500, expClientDue: 177857 },
  { emp: { emp: 'MOI-Y03', name: 'Staff Y03', site: SITES['MOI-YDE'], category: 'EMPLOYEE' }, pay: { items: { BASE: 135495, ADDITIONAL: 22843, PERFORMANCE: 52132, DIRTY: 35370 } }, expGross: 245840, expNetToPay: 220000, expClientDue: 309964 },
  { emp: { emp: 'MOI-Y04', name: 'Staff Y04', site: SITES['MOI-YDE'], category: 'EMPLOYEE' }, pay: { items: { BASE: 135495, ADDITIONAL: 22842, TRANSPORT: 40000, PRIVACY: 27980 } }, expGross: 226317, expNetToPay: 200000, expClientDue: 284042 },
  { emp: { emp: 'MOI-Y05', name: 'Staff Y05', site: SITES['MOI-YDE'], category: 'EMPLOYEE' }, pay: { items: { BASE: 135495, ADDITIONAL: 22842, TRANSPORT: 40000, PRIVACY: 27980 } }, expGross: 226317, expNetToPay: 200000, expClientDue: 284042 },
  { emp: { emp: 'MOI-Y06', name: 'Staff Y06', site: SITES['MOI-YDE'], category: 'EMPLOYEE' }, pay: { items: { BASE: 135495, ADDITIONAL: 22831, PERFORMANCE: 52132, RESPONSIBILITY: 40402 } }, expGross: 250860, expNetToPay: 220000, expClientDue: 322627 },
  { emp: { emp: 'MOI-Y07', name: 'Staff Y07', site: SITES['MOI-YDE'], category: 'EMPLOYEE' }, pay: { items: { BASE: 102105, ADDITIONAL: 17129, TRANSPORT: 40000, PRIVACY: 25339 } }, expGross: 184573, expNetToPay: 165000, expClientDue: 230357 },
  { emp: { emp: 'MOI-Y08', name: 'Staff Y08', site: SITES['MOI-YDE'], category: 'EMPLOYEE' }, pay: { items: { BASE: 135495, ADDITIONAL: 22843, PERFORMANCE: 52132, DIRTY: 35370 } }, expGross: 245840, expNetToPay: 220000, expClientDue: 309964 },
  { emp: { emp: 'MOI-Y09', name: 'Staff Y09', site: SITES['MOI-YDE'], category: 'EMPLOYEE' }, pay: { items: { BASE: 135495, ADDITIONAL: 22832, PERFORMANCE: 45650, DIRTY: 41051 }, advance: 50000 }, expGross: 245028, expNetToPay: 170000, expClientDue: 257921 },
  // MOI Foods Douala (11)
  { emp: { emp: 'MOI-D01', name: 'Staff D01', site: SITES['MOI-DLA'], category: 'WORKER' }, pay: { items: { BASE: 102105, ADDITIONAL: 17128, OVERTIME_PACK: 18141, TRANSPORT: 25000 } }, expGross: 162374, expNetToPay: 144999, expClientDue: 204440 },
  { emp: { emp: 'MOI-D02', name: 'Staff D02', site: SITES['MOI-DLA'], category: 'WORKER' }, pay: { items: { BASE: 105965, ADDITIONAL: 85286, SENIORITY_SET: 1861, OVERTIME_PACK: 40000, DIRTY: 30378, SAFETY: 30000, TRANSPORT: 40000 } }, expGross: 333490, expNetToPay: 297690, expClientDue: 411278 },
  { emp: { emp: 'MOI-D03', name: 'Staff D03', site: SITES['MOI-DLA'], category: 'WORKER' }, pay: { items: { BASE: 102105, ADDITIONAL: 17130, DIRTY: 25885, TRANSPORT: 25000 } }, expGross: 170120, expNetToPay: 155000, expClientDue: 209857 },
  { emp: { emp: 'MOI-D04', name: 'Staff D04', site: SITES['MOI-DLA'], category: 'WORKER' }, pay: { items: { BASE: 200196, ADDITIONAL: 23197, TRANSPORT: 50000, HOUSING: 55000, REPRESENTATION: 30834 }, unpaidDays: 30 }, expGross: 0, expNetToPay: 0, expClientDue: 0 },
  { emp: { emp: 'MOI-D05', name: 'Staff D05', site: SITES['MOI-DLA'], category: 'EMPLOYEE' }, pay: { items: { BASE: 135495, ADDITIONAL: 22842, DIRTY: 44500, TRANSPORT: 40000 } }, expGross: 242837, expNetToPay: 220000, expClientDue: 297478 },
  { emp: { emp: 'MOI-D06', name: 'Staff D06', site: SITES['MOI-DLA'], category: 'WORKER' }, pay: { items: { BASE: 102105, ADDITIONAL: 17128, OVERTIME_PACK: 29557, TRANSPORT: 25000 } }, expGross: 173790, expNetToPay: 155000, expClientDue: 219121 },
  { emp: { emp: 'MOI-D07', name: 'Staff D07', site: SITES['MOI-DLA'], category: 'WORKER' }, pay: { items: { BASE: 60473, ADDITIONAL: 11426, TRANSPORT: 25418 } }, expGross: 97317, expNetToPay: 89999, expClientDue: 120697 },
  { emp: { emp: 'MOI-D08', name: 'Staff D08', site: SITES['MOI-DLA'], category: 'WORKER' }, pay: { items: { BASE: 73884, TARGET: 29159, TRANSPORT: 30000 } }, expGross: 133043, expNetToPay: 120000, expClientDue: 165838 },
  { emp: { emp: 'MOI-D09', name: 'Staff D09', site: SITES['MOI-DLA'], category: 'WORKER' }, pay: { items: { BASE: 60473, TRANSPORT: 25418 } }, expGross: 85891, expNetToPay: 80000, expClientDue: 106001 },
  { emp: { emp: 'MOI-D10', name: 'Staff D10', site: SITES['MOI-DLA'], category: 'EMPLOYEE' }, pay: { items: { BASE: 73884, TARGET: 29159, TRANSPORT: 30000 } }, expGross: 133043, expNetToPay: 120000, expClientDue: 165838 },
  { emp: { emp: 'MOI-D11', name: 'Staff D11', site: SITES['MOI-DLA'], category: 'WORKER' }, pay: { items: { BASE: 73884, TARGET: 29159, TRANSPORT: 30000 } }, expGross: 133043, expNetToPay: 120000, expClientDue: 165838 },
  // Africa Access (8 — anonymized codes)
  { emp: { emp: 'AA-01', name: 'Staff A01', site: SITES['AA-DLA'], category: 'EMPLOYEE' }, pay: { items: { BASE: 400000 } }, expGross: 400000, expNetToPay: 400000, expClientDue: 553040 },
  { emp: { emp: 'AA-02', name: 'Staff A02', site: SITES['AA-TD'], category: 'EMPLOYEE' }, pay: { items: { BASE: 500000 } }, expGross: 500000, expNetToPay: 500000, expClientDue: 685050 },
  { emp: { emp: 'AA-03', name: 'Staff A03', site: SITES['AA-TD'], category: 'EMPLOYEE' }, pay: { items: { BASE: 360000 } }, expGross: 360000, expNetToPay: 360000, expClientDue: 500236 },
  { emp: { emp: 'AA-04', name: 'Staff A04', site: SITES['AA-DLA'], category: 'EMPLOYEE' }, pay: { items: { BASE: 175000 } }, expGross: 175000, expNetToPay: 175000, expClientDue: 256018 },
  { emp: { emp: 'AA-05', name: 'Staff A05', site: SITES['AA-DLA'], category: 'EMPLOYEE' }, pay: { items: { BASE: 500000 } }, expGross: 500000, expNetToPay: 500000, expClientDue: 685050 },
  { emp: { emp: 'AA-06', name: 'Staff A06', site: SITES['AA-DLA'], category: 'EMPLOYEE' }, pay: { items: { BASE: 285000 } }, expGross: 285000, expNetToPay: 285000, expClientDue: 401229 },
  { emp: { emp: 'AA-07', name: 'Staff A07', site: SITES['AA-DLA'], category: 'EMPLOYEE' }, pay: { items: { BASE: 175000 } }, expGross: 175000, expNetToPay: 175000, expClientDue: 256018 },
  { emp: { emp: 'AA-08', name: 'Staff A08', site: SITES['AA-DLA'], category: 'EMPLOYEE' }, pay: { items: { BASE: 750000 }, leaveDays: 14 }, expGross: 750000, expNetToPay: 750000, expClientDue: 1015075 },
  // Chad (2)
  { emp: { emp: 'TD-01', name: 'Example Chad 1', site: SITES['DEMO-NDJ'], category: 'EMPLOYEE', hireDate: '2024-03-01' }, pay: { items: { BASE: 400000, TRANSPORT: 40000 } }, expGross: 440000, expNetToPay: 388234, expClientDue: 547070 },
  { emp: { emp: 'TD-02', name: 'Example Chad 2', site: SITES['DEMO-NDJ'], category: 'MANAGER', hireDate: '2022-01-10' }, pay: { items: { BASE: 900000, HOUSING: 200000 } }, expGross: 1100000, expNetToPay: 905972, expClientDue: 1279399 },
  // India (4)
  { emp: { emp: 'IN-01', name: 'Example India 1', site: SITES['DEMO-MUM'], category: 'EMPLOYEE', profile: 'MALE', hireDate: '2025-06-01' }, pay: { items: { BASE: 30000, HOUSING: 15000, SPECIAL: 10000 }, ytdIncome: 440000 }, expGross: 55000, expNetToPay: 51775, expClientDue: 72264 },
  { emp: { emp: 'IN-02', name: 'Example India 2', site: SITES['DEMO-MUM'], category: 'WORKER', profile: 'FEMALE', hireDate: '2025-09-01' }, pay: { items: { BASE: 10000, HOUSING: 5000, SPECIAL: 4000 }, ytdIncome: 152000 }, expGross: 19000, expNetToPay: 17700, expClientDue: 25647 },
  { emp: { emp: 'IN-03', name: 'Example India 3', site: SITES['DEMO-MUM'], category: 'MANAGER', profile: 'MALE', hireDate: '2021-04-01' }, pay: { items: { BASE: 120000, HOUSING: 48000, SPECIAL: 32000 }, ytdIncome: 1600000, ytdTax: 187504 }, expGross: 200000, expNetToPay: 172401, expClientDue: 251919 },
  { emp: { emp: 'IN-04', name: 'Example India 4', site: SITES['DEMO-HIS'], category: 'EMPLOYEE', profile: 'MALE', hireDate: '2026-01-05' }, pay: { items: { BASE: 12000, HOUSING: 18000 }, unpaidDays: 2, ytdIncome: 240000 }, expGross: 28065, expNetToPay: 26275, expClientDue: 37598 },
  // UAE (3)
  { emp: { emp: 'AE-01', name: 'Example UAE 1', site: SITES['DEMO-DXB'], category: 'EMPLOYEE', profile: 'EXPAT', hireDate: '2023-05-01' }, pay: { items: { BASE: 8000, TRANSPORT: 1000, HOUSING: 4000 }, hours: { OT1: 10 } }, expGross: 13416.67, expNetToPay: 13416.67, expClientDue: 14121.04, tol: 0.01 },
  { emp: { emp: 'AE-02', name: 'Example UAE 2', site: SITES['DEMO-DXB'], category: 'EMPLOYEE', profile: 'NATIONAL_NEW', hireDate: '2024-02-01' }, pay: { items: { BASE: 12000, HOUSING: 6000 } }, expGross: 18000, expNetToPay: 16020, expClientDue: 21313.13, tol: 0.01 },
  { emp: { emp: 'AE-03', name: 'Example UAE 3', site: SITES['DEMO-DXB'], category: 'MANAGER', profile: 'EXPAT', hireDate: '2019-01-15' }, pay: { items: { BASE: 15000, TRANSPORT: 2000, HOUSING: 8000 } }, expGross: 25000, expNetToPay: 25000, expClientDue: 26312.5, tol: 0.01 },
];

let failed = 0;
const results = [];
for (const tc of CASES) {
  const res = calculateEmployeePayroll(tc.emp, tc.pay, DEFAULT_ENGINE_TABLES);
  results.push(res);
  const tol = tc.tol ?? 1;
  const gOk = Math.abs(res.cashGross - tc.expGross) <= tol;
  const nOk = Math.abs(res.netToPay - tc.expNetToPay) <= tol;
  const dOk = Math.abs(res.clientDue - tc.expClientDue) <= tol;
  if (!gOk || !nOk || !dOk) {
    failed += 1;
    console.error(
      `FAIL ${tc.emp.emp}: gross ${res.cashGross} (exp ${tc.expGross}) | net ${res.netToPay} (exp ${tc.expNetToPay}) | due ${res.clientDue} (exp ${tc.expClientDue})`
    );
  }
}

const moiSheet = buildClientSheet(results, 'MOI');
const aaSheet = buildClientSheet(results, 'AFRICA-ACCESS');
const checks = runPreApprovalChecks(results, DEFAULT_ENGINE_TABLES);
const statDue = buildStatutoryDue(results, DEFAULT_ENGINE_TABLES, 'MOI');

const moiTotalOk = moiSheet.clientDue === 4510201;
const aaTotalOk = aaSheet.clientDue === 4351716;
if (!moiTotalOk) {
  failed += 1;
  console.error(`FAIL MOI total: got ${moiSheet.clientDue}, exp 4510201`);
}
if (!aaTotalOk) {
  failed += 1;
  console.error(`FAIL Africa Access total: got ${aaSheet.clientDue}, exp 4351716`);
}

console.log(`Parity tests run: ${CASES.length} employees + 2 company totals`);
console.log(`MOI Foods total client due: ${moiSheet.clientDue} (exp 4510201)`);
console.log(`Africa Access total client due: ${aaSheet.clientDue} (exp 4351716)`);
console.log(`Checks status: ${checks.status} (STOP: ${checks.stopCount}, REVIEW: ${checks.reviewCount})`);
console.log(`MOI Statutory Due rows: ${statDue.length} (CNPS+DGI)`);
console.log(`Tests failed: ${failed}`);

if (failed > 0) process.exit(1);
