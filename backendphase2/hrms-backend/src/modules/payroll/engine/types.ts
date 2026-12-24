/**
 * Pure data structures for the global rule-driven payroll engine.
 * Mirrors Field_Map in 6_HRMS_Global_Payroll_Engine (1).xlsx.
 * Zero DB dependencies — all country laws live purely in table rows.
 */

export type TaxMethod = 'ANNUALISE' | 'CUMULATIVE';
export type DaysBasisType = '30' | 'CALENDAR';
export type PayBasisType = 'GROSS' | 'NET_FLAT';
export type LeaveMode = 'SEPARATE' | 'CONTINUE';
export type VatOnType = 'MARGIN' | 'TOTAL';
export type SchemeKind = 'SOCIAL' | 'TAX' | 'FEE' | 'PROVISION';
export type SchemePayer = 'EE' | 'ER' | 'PROV';
export type LawRuleMethod =
  | 'PERCENT'
  | 'PERCENT_OF'
  | 'FIXED'
  | 'BAND_FIXED'
  | 'BAND_FIXED_YEAR'
  | 'BAND_PROGRESSIVE_YEAR';
export type LawRuleBase = 'CONTRIB' | 'TAXABLE' | 'GROSS' | 'BASIC' | 'NONE';
export type RoundMode = 'NEAREST' | 'UP' | 'DOWN';
export type BandType = 'RATE' | 'AMOUNT';
export type EvidenceLevel = 'Official text' | 'Secondary' | 'Company practice' | 'To confirm';
export type PackStatus = 'DRAFT' | 'APPROVED';
export type OvertimeHourType = 'OT1' | 'OT2' | 'OT3' | 'NIGHT' | 'SUNDAY' | 'HOLIDAY';

export const PAY_ITEM_CODES = [
  'BASE',
  'ADDITIONAL',
  'SENIORITY_SET',
  'OVERTIME_PACK',
  'PERFORMANCE',
  'TARGET',
  'DIRTY',
  'SAFETY',
  'TRANSPORT',
  'SUPERVISORY',
  'RESPONSIBILITY',
  'PRIVACY',
  'HOUSING',
  'REPRESENTATION',
  'LEAVE_AGREED',
  'LEAVE_REMINDER',
  'SALARY_REMINDER',
  'BONUS_13',
  'SPECIAL',
  'CUSTOM_1',
] as const;

export type PayItemCode = (typeof PAY_ITEM_CODES)[number];
export type ItemRuleCode = PayItemCode | 'SENIORITY' | 'OVERTIME' | 'BENEFIT_KIND';

export interface CountrySetting {
  code: string;
  name: string;
  currency: string;
  decimals: number;
  taxYearStart: number; // 1..12
  periods: number; // usually 12
  taxMethod: TaxMethod;
  wageFloorPct: number; // e.g. 0 or 0.5
  daysBasis: DaysBasisType;
  weeklyHours: number;
  monthlyHours: number;
  restDay: string;
  languages: string; // e.g. FR+EN | FR | EN
  payDay: number;
  dueDay: number;
  minWage: number;
  leavePerMonth: number;
  seniorityStart: number; // years
  seniorityFirst: number; // e.g. 0.04
  seniorityYear: number; // e.g. 0.02
  packStatus: PackStatus;
  approvedBy?: string;
  note?: string;
}

export interface SiteConfig {
  site: string;
  company: string;
  companyName: string;
  siteName: string;
  country: string;
  region?: string;
  city?: string;
  risk?: string; // A | B | C
  period?: string; // YYYY-MM-DD (first day of month)
  payBasis: PayBasisType;
  daysBasis?: DaysBasisType | '';
  leaveMode: LeaveMode;
  margin: number; // e.g. 0.07
  vat: number; // e.g. 0.1925
  vatOn: VatOnType;
  flatSocial: number; // e.g. 0.2281
  flatTax: number; // e.g. 0.092
  insurance: number; // fixed per person
  status: PackStatus;
}

export interface SchemeDef {
  country: string;
  order: number;
  scheme: string;
  nameEn: string;
  nameFr: string;
  kind: SchemeKind;
  payer: SchemePayer;
  taxDeductible: boolean;
  authority: string;
  required: boolean;
}

export interface LawRule {
  rowId: number;
  scheme: string;
  country?: string;
  region?: string;
  city?: string;
  company?: string;
  category?: string;
  profile?: string;
  risk?: string;
  month?: number; // 1..12
  serviceFrom?: number;
  serviceTo?: number;
  method: LawRuleMethod;
  rate?: number;
  base: LawRuleBase;
  ceiling?: number;
  eligMin?: number;
  eligMax?: number;
  bandTable?: string;
  fixed?: number;
  ofScheme?: string;
  expenseRate?: number;
  expenseCapYear?: number;
  allowanceYear?: number;
  zeroTaxLimit?: number;
  marginalRelief?: number; // 1 | 0
  roundStep?: number;
  roundMode?: RoundMode;
  validFrom: string; // YYYY-MM-DD
  validTo?: string; // YYYY-MM-DD
  source?: string;
  evidence: EvidenceLevel;
}

export interface BandRow {
  bandTable: string;
  type: BandType;
  from: number;
  value: number; // rate for RATE, amount for AMOUNT
}

export interface ItemRule {
  country: string;
  item: ItemRuleCode;
  nameEn: string;
  nameFr: string;
  taxable: number; // 1 | 0 | share
  contributory: number; // 1 | 0 | share
  prorated: number; // 1 | 0 | share
  otBase: number; // 1 | 0 | share
  oneOff: number; // 1 | 0
}

export interface OvertimeRule {
  country: string;
  hourType: OvertimeHourType;
  premium: number; // e.g. 0.20
  paysNormalHour: number; // 1 | 0
  source?: string;
}

export interface FormatRule {
  country?: string;
  region?: string;
  city?: string;
  company?: string;
  category?: string;
  payslipLanguage: string;
  payslipDesign: string;
  note?: string;
}

export interface ApprovalRule {
  country: string; // '*' or country code
  company: string; // '*' or company code
  request: string;
  meaning: string;
  levels: string[];
  replyHours: number;
  escalateTo: string;
}

export interface EngineTables {
  countries: CountrySetting[];
  schemes: SchemeDef[];
  lawRules: LawRule[];
  bands: BandRow[];
  itemRules: ItemRule[];
  overtimeRules: OvertimeRule[];
  formatRules: FormatRule[];
  approvalRules?: ApprovalRule[];
}

export interface EmployeeEngineInput {
  emp: string;
  name: string;
  site: SiteConfig;
  category?: string;
  profile?: string;
  title?: string;
  hireDate?: string | null; // YYYY-MM-DD
  payMode?: string | null;
  bank?: string | null;
  account?: string | null;
}

export interface PayInput {
  items: Partial<Record<PayItemCode, number>>;
  unpaidDays?: number;
  leaveDays?: number;
  hours?: Partial<Record<OvertimeHourType, number>>;
  benefitInKind?: number;
  ytdIncome?: number;
  ytdTax?: number;
  advance?: number;
  loan?: number;
}

export interface EngineCalcLine {
  emp: string;
  company: string;
  order: number;
  scheme: string;
  nameEn: string;
  nameFr: string;
  kind: SchemeKind;
  payer: SchemePayer;
  authority: string;
  taxDeductible: boolean;
  ruleRowId: number | null;
  method: LawRuleMethod | null;
  baseName: LawRuleBase | null;
  base: number;
  capped: number;
  applies: boolean;
  rate: number;
  expenseDeduction: number;
  annualTaxable: number;
  annualTax: number;
  rawAmount: number;
  amount: number;
  evidence: EvidenceLevel | null;
  source: string | null;
  problem: string | null;
}

export interface EngineEmployeeResult {
  emp: string;
  name: string;
  site: string;
  company: string;
  companyName: string;
  siteName: string;
  country: string;
  region: string;
  city: string;
  risk: string;
  category: string;
  profile: string;
  currency: string;
  decimals: number;
  period: string; // YYYY-MM-01
  calDays: number;
  payBasis: PayBasisType;
  yearsOfService: number;
  daysBasis: number;
  lostDays: number;
  paidDays: number;
  ratio: number;
  basic: number;
  earnings: Record<PayItemCode, number>;
  itemsAfterAbsence: number;
  seniority: number;
  hourlyRate: number;
  overtimePay: number;
  cashGross: number;
  benefitInKind: number;
  grossWithBenefits: number;
  taxablePay: number;
  contribRaw: number;
  contribPay: number;
  oneOffTaxable: number;
  periodsLeft: number;
  calcLines: EngineCalcLine[];
  eeDeductions: number;
  netSalary: number;
  otherDeductions: number; // advance + loan
  netToPay: number;
  erCharges: number;
  flatSocial: number;
  flatTax: number;
  insurance: number;
  payrollCost: number;
  margin: number;
  vat: number;
  totalPayable: number;
  advance: number;
  clientDue: number;
  provision: number;
  payslipLanguage: string;
  payslipDesign: string;
  missingHireDate: boolean;
  missingPayMode: boolean;
}

export interface EngineCheckItem {
  code: string;
  check: string;
  casesFound: number;
  result: 'STOP' | 'REVIEW' | 'OK';
  action: string;
  details?: string[];
}

export interface EngineChecksSummary {
  status: 'BLOCKED' | 'READY_WITH_REVIEW' | 'READY';
  stopCount: number;
  reviewCount: number;
  items: EngineCheckItem[];
}

export interface StatutoryDueRow {
  country: string;
  scheme: string;
  nameEn: string;
  nameFr: string;
  authority: string;
  employeeShare: number;
  employerShare: number;
  totalToPay: number;
  provision: number;
  dueDate: string; // YYYY-MM-DD
}

export interface ClientSheetRow {
  no: number;
  emp: string;
  name: string;
  site: string;
  country: string;
  position: string;
  daysInMonth: number;
  paidDays: number;
  grossPay: number;
  eeDeductions: number;
  netSalary: number;
  erCharges: number;
  flatSocial: number;
  flatTax: number;
  insurance: number;
  margin: number;
  vat: number;
  totalPayable: number;
  advances: number;
  clientDue: number;
}

export interface ClientSheetResult {
  company: string;
  companyName: string;
  period: string;
  currency: string;
  decimals: number;
  status: PackStatus;
  staffPaid: number;
  netSalaries: number;
  employerChargesTaxesInsurance: number;
  marginAndVat: number;
  totalPayable: number;
  advances: number;
  clientDue: number;
  rows: ClientSheetRow[];
}
