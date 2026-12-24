/**
 * Pure, deterministic global rule-driven payroll engine.
 * Exact formula parity with 6_HRMS_Global_Payroll_Engine (1).xlsx.
 * Zero DB calls — callers pass tables + employee + pay inputs.
 */
import { DEFAULT_ENGINE_TABLES } from './default-packs';
import {
  BandRow,
  ClientSheetResult,
  ClientSheetRow,
  CountrySetting,
  EmployeeEngineInput,
  EngineCalcLine,
  EngineCheckItem,
  EngineChecksSummary,
  EngineEmployeeResult,
  EngineTables,
  FormatRule,
  ItemRule,
  ItemRuleCode,
  LawRule,
  OvertimeHourType,
  PAY_ITEM_CODES,
  PayInput,
  PayItemCode,
  RoundMode,
  StatutoryDueRow,
} from './types';

function roundDec(value: number, decimals: number): number {
  const factor = Math.pow(10, Math.max(0, decimals));
  return Math.round((value + Number.EPSILON * (value >= 0 ? 1 : -1)) * factor) / factor;
}

/** Excel ROUND semantics (round half away from zero) */
function excelRound(value: number, decimals: number): number {
  const factor = Math.pow(10, Math.max(0, decimals));
  const scaled = value * factor;
  const rounded = scaled >= 0 ? Math.floor(scaled + 0.5 + 1e-12) : -Math.floor(-scaled + 0.5 + 1e-12);
  return rounded / factor;
}

export function roundByRule(
  raw: number,
  roundStep: number | undefined,
  roundMode: RoundMode | undefined,
  decimals: number
): number {
  const step = roundStep && roundStep > 0 ? roundStep : Math.pow(10, -decimals);
  const mode = roundMode || 'NEAREST';
  if (mode === 'UP') {
    return excelRound(Math.ceil(excelRound(raw, 4) / step - 1e-12) * step, decimals);
  }
  if (mode === 'DOWN') {
    return excelRound(Math.floor(excelRound(raw, 2) / step + 1e-12) * step, decimals);
  }
  return excelRound(excelRound(excelRound(raw, 6) / step, 0) * step, decimals);
}

/** 9-dimension specificity bitmask matching Law_Rules.strength */
export function ruleStrength(rule: LawRule): number {
  let s = 0;
  if (rule.country) s += 1;
  if (rule.region) s += 2;
  if (rule.city) s += 4;
  if (rule.company) s += 8;
  if (rule.category) s += 16;
  if (rule.profile) s += 32;
  if (rule.risk) s += 64;
  if (rule.month != null && rule.month > 0) s += 128;
  if (rule.serviceTo != null) s += 256;
  return s;
}

export function formatRuleStrength(rule: FormatRule): number {
  let s = 0;
  if (rule.country) s += 1;
  if (rule.region) s += 2;
  if (rule.city) s += 4;
  if (rule.company) s += 8;
  if (rule.category) s += 16;
  return s;
}

function normStr(v?: string | null): string {
  return String(v || '').trim().toUpperCase();
}

function parseIsoDate(v?: string | null): Date | null {
  if (!v) return null;
  const s = String(v).trim().slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

export function daysInMonthUtc(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

export function firstDayOfPeriod(period?: string | null): { year: number; month: number; iso: string; calDays: number } {
  const fallback = new Date();
  const raw = String(period || '').trim();
  const m = raw.match(/^(\d{4})-(\d{2})/);
  const year = m ? Number(m[1]) : fallback.getUTCFullYear();
  const month = m ? Number(m[2]) : fallback.getUTCMonth() + 1;
  const iso = `${year}-${String(month).padStart(2, '0')}-01`;
  return { year, month, iso, calDays: daysInMonthUtc(year, month) };
}

/** Excel DATEDIF(hire, EOMONTH(period, 0), "y") */
export function fullYearsOfService(hireDate: string | null | undefined, year: number, month: number): number {
  const hire = parseIsoDate(hireDate);
  if (!hire) return 0;
  const end = new Date(Date.UTC(year, month, 0));
  if (hire.getTime() > end.getTime()) return 0;
  let years = end.getUTCFullYear() - hire.getUTCFullYear();
  const mDiff = end.getUTCMonth() - hire.getUTCMonth();
  if (mDiff < 0 || (mDiff === 0 && end.getUTCDate() < hire.getUTCDate())) {
    years -= 1;
  }
  return Math.max(0, years);
}

/** Periods left in tax year including current month: MOD(taxYearStart - month - 1, 12) + 1 */
export function periodsLeftInTaxYear(taxYearStart: number, month: number): number {
  return ((((taxYearStart - month - 1) % 12) + 12) % 12) + 1;
}

export function matchLawRule(
  lawRules: LawRule[],
  schemeCode: string,
  ctx: {
    country: string;
    region: string;
    city: string;
    company: string;
    category: string;
    profile: string;
    risk: string;
    month: number;
    yearsOfService: number;
    periodIso: string;
  }
): LawRule | null {
  let best: LawRule | null = null;
  let bestKey = -1;

  for (const r of lawRules) {
    if (r.scheme !== schemeCode) continue;
    if (r.country && normStr(r.country) !== normStr(ctx.country)) continue;
    if (r.region && normStr(r.region) !== normStr(ctx.region)) continue;
    if (r.city && normStr(r.city) !== normStr(ctx.city)) continue;
    if (r.company && normStr(r.company) !== normStr(ctx.company)) continue;
    if (r.category && normStr(r.category) !== normStr(ctx.category)) continue;
    if (r.profile && normStr(r.profile) !== normStr(ctx.profile)) continue;
    if (r.risk && normStr(r.risk) !== normStr(ctx.risk)) continue;
    if (r.month != null && r.month > 0 && r.month !== ctx.month) continue;
    if (r.serviceTo != null) {
      const from = r.serviceFrom ?? 0;
      if (!(from <= ctx.yearsOfService && r.serviceTo > ctx.yearsOfService)) continue;
    }
    if (r.validFrom > ctx.periodIso) continue;
    if (r.validTo && r.validTo < ctx.periodIso) continue;

    const strength = ruleStrength(r);
    const key = strength * 1000 + r.rowId;
    if (key > bestKey) {
      bestKey = key;
      best = r;
    }
  }
  return best;
}

export function matchFormatRule(
  formatRules: FormatRule[],
  ctx: { country: string; region: string; city: string; company: string; category: string },
  fallbackLanguage: string
): { language: string; design: string } {
  let best: FormatRule | null = null;
  let bestStrength = -1;

  for (const r of formatRules) {
    if (r.country && normStr(r.country) !== normStr(ctx.country)) continue;
    if (r.region && normStr(r.region) !== normStr(ctx.region)) continue;
    if (r.city && normStr(r.city) !== normStr(ctx.city)) continue;
    if (r.company && normStr(r.company) !== normStr(ctx.company)) continue;
    if (r.category && normStr(r.category) !== normStr(ctx.category)) continue;
    const strength = formatRuleStrength(r);
    if (strength > bestStrength) {
      bestStrength = strength;
      best = r;
    }
  }

  return {
    language: best?.payslipLanguage || fallbackLanguage || 'EN',
    design: best?.payslipDesign || 'STANDARD',
  };
}

/** Detect two rules with identical scheme + scope (strength) and overlapping effective dates */
export function findOverlappingRules(lawRules: LawRule[]): Array<[LawRule, LawRule]> {
  const conflicts: Array<[LawRule, LawRule]> = [];
  for (let i = 0; i < lawRules.length; i++) {
    const a = lawRules[i];
    const aScope = [
      a.scheme,
      normStr(a.country),
      normStr(a.region),
      normStr(a.city),
      normStr(a.company),
      normStr(a.category),
      normStr(a.profile),
      normStr(a.risk),
      a.month ?? '',
      a.serviceFrom ?? '',
      a.serviceTo ?? '',
    ].join('|');
    const aEnd = a.validTo || '9999-12-31';

    for (let j = i + 1; j < lawRules.length; j++) {
      const b = lawRules[j];
      const bScope = [
        b.scheme,
        normStr(b.country),
        normStr(b.region),
        normStr(b.city),
        normStr(b.company),
        normStr(b.category),
        normStr(b.profile),
        normStr(b.risk),
        b.month ?? '',
        b.serviceFrom ?? '',
        b.serviceTo ?? '',
      ].join('|');
      if (aScope !== bScope) continue;
      const bEnd = b.validTo || '9999-12-31';
      if (a.validFrom <= bEnd && b.validFrom <= aEnd) {
        conflicts.push([a, b]);
      }
    }
  }
  return conflicts;
}

function getSortedBands(bands: BandRow[], tableName?: string): BandRow[] {
  if (!tableName) return [];
  return bands.filter((b) => b.bandTable === tableName).sort((a, b) => a.from - b.from);
}

export function lookupBandFixed(bands: BandRow[], tableName: string | undefined, value: number): number {
  const rows = getSortedBands(bands, tableName);
  let out = 0;
  for (const r of rows) {
    if (value >= r.from) out = r.value;
    else break;
  }
  return out;
}

export function computeProgressiveBandTax(bands: BandRow[], tableName: string | undefined, annualTaxable: number): number {
  const rows = getSortedBands(bands, tableName);
  let total = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const prevRate = i === 0 ? 0 : rows[i - 1].value;
    const step = r.value - prevRate;
    if (annualTaxable > r.from) {
      total += (annualTaxable - r.from) * step;
    }
  }
  return total;
}

function getItemRuleMap(itemRules: ItemRule[], country: string): Map<ItemRuleCode, ItemRule> {
  const map = new Map<ItemRuleCode, ItemRule>();
  for (const r of itemRules) {
    if (normStr(r.country) === normStr(country)) map.set(r.item, r);
  }
  return map;
}

export function calculateEmployeePayroll(
  employee: EmployeeEngineInput,
  payInput: PayInput,
  tables: EngineTables = DEFAULT_ENGINE_TABLES
): EngineEmployeeResult {
  const site = employee.site;
  const countryCode = normStr(site.country);
  const country = tables.countries.find((c) => normStr(c.code) === countryCode);
  if (!country) {
    throw new Error(`No country setting loaded for country code "${countryCode}"`);
  }

  const { year, month, iso: periodIso, calDays } = firstDayOfPeriod(site.period);
  const decimals = country.decimals;
  const region = site.region || '';
  const city = site.city || '';
  const risk = site.risk || '';
  const category = employee.category || '';
  const profile = employee.profile || '';
  const payBasis = site.payBasis || 'GROSS';

  const yearsOfService = fullYearsOfService(employee.hireDate, year, month);
  const effectiveDaysBasis = site.daysBasis || country.daysBasis;
  const daysBasis = effectiveDaysBasis === '30' ? 30 : calDays;
  const unpaidDays = payInput.unpaidDays || 0;
  const leaveDays = payInput.leaveDays || 0;
  const lostDays = unpaidDays + (site.leaveMode === 'SEPARATE' ? leaveDays : 0);
  const paidDays =
    lostDays === 0
      ? daysBasis
      : calDays - lostDays <= lostDays
        ? Math.max(0, calDays - lostDays)
        : daysBasis - lostDays;
  const ratio = daysBasis > 0 ? paidDays / daysBasis : 0;

  const itemRuleMap = getItemRuleMap(tables.itemRules, country.code);
  const itemFlag = (item: ItemRuleCode, field: 'taxable' | 'contributory' | 'prorated' | 'otBase' | 'oneOff') =>
    itemRuleMap.get(item)?.[field] ?? 0;

  // Step 1: Prorated earnings per item
  const earnings = {} as Record<PayItemCode, number>;
  let itemsAfterAbsence = 0;
  let otBaseMonthly = 0;
  let taxableFromItems = 0;
  let contribFromItems = 0;
  let oneOffFromItems = 0;

  for (const code of PAY_ITEM_CODES) {
    const rawVal = Number(payInput.items?.[code] || 0);
    const proratedFlag = itemFlag(code, 'prorated');
    const earned = excelRound(rawVal * (1 - proratedFlag * (1 - ratio)), decimals);
    earnings[code] = earned;
    itemsAfterAbsence += earned;
    otBaseMonthly += rawVal * itemFlag(code, 'otBase');
    taxableFromItems += earned * itemFlag(code, 'taxable');
    contribFromItems += earned * itemFlag(code, 'contributory');
    oneOffFromItems += earned * itemFlag(code, 'taxable') * itemFlag(code, 'oneOff');
  }

  const basic = Number(payInput.items?.BASE || 0);
  const senioritySet = Number(payInput.items?.SENIORITY_SET || 0);

  // Step 2: Seniority bonus (only if SENIORITY_SET == 0)
  const seniority =
    senioritySet === 0 && country.seniorityStart > 0 && yearsOfService >= country.seniorityStart
      ? excelRound(
          basic *
            (country.seniorityFirst + country.seniorityYear * (yearsOfService - country.seniorityStart)) *
            ratio,
          decimals
        )
      : 0;

  // Step 3: Hourly rate & 6-tier overtime
  const hourlyRate = country.monthlyHours > 0 ? otBaseMonthly / country.monthlyHours : 0;
  const otRulesMap = new Map(
    tables.overtimeRules.filter((r) => normStr(r.country) === country.code).map((r) => [r.hourType, r])
  );
  const hoursInput = payInput.hours || {};
  let totalHours = 0;
  let otWeighted = 0;
  for (const ht of ['OT1', 'OT2', 'OT3', 'NIGHT', 'SUNDAY', 'HOLIDAY'] as OvertimeHourType[]) {
    const hrs = Number(hoursInput[ht] || 0);
    totalHours += hrs;
    const rule = otRulesMap.get(ht);
    if (rule) otWeighted += hrs * (rule.paysNormalHour + rule.premium);
  }
  const otPack = Number(payInput.items?.OVERTIME_PACK || 0);
  const overtimePay = Math.max(0, excelRound(hourlyRate * otWeighted, decimals) - (totalHours > 0 ? otPack : 0));

  // Step 4: Gross, taxable, contributory, one-off
  const cashGross = roundDec(itemsAfterAbsence + seniority + overtimePay, decimals);
  const benefitInKind = Number(payInput.benefitInKind || 0);
  const grossWithBenefits = roundDec(cashGross + benefitInKind, decimals);

  const taxablePay = roundDec(
    taxableFromItems +
      seniority * itemFlag('SENIORITY', 'taxable') +
      overtimePay * itemFlag('OVERTIME', 'taxable') +
      benefitInKind * itemFlag('BENEFIT_KIND', 'taxable'),
    decimals
  );

  const contribRaw = roundDec(
    contribFromItems +
      seniority * itemFlag('SENIORITY', 'contributory') +
      overtimePay * itemFlag('OVERTIME', 'contributory') +
      benefitInKind * itemFlag('BENEFIT_KIND', 'contributory'),
    decimals
  );

  const contribPay = Math.max(contribRaw, excelRound(country.wageFloorPct * grossWithBenefits, decimals));
  const oneOffTaxable = roundDec(oneOffFromItems + overtimePay * itemFlag('OVERTIME', 'taxable'), decimals);
  const periodsLeft = periodsLeftInTaxYear(country.taxYearStart, month);

  // Step 5: Ordered schemes calculation
  const countrySchemes = tables.schemes
    .filter((s) => normStr(s.country) === country.code)
    .sort((a, b) => a.order - b.order);

  const calcLines: EngineCalcLine[] = [];
  const schemeAmounts = new Map<string, number>();
  let cumulativeTaxDeductible = 0;

  for (const sch of countrySchemes) {
    const rule = matchLawRule(tables.lawRules, sch.scheme, {
      country: country.code,
      region,
      city,
      company: site.company,
      category,
      profile,
      risk,
      month,
      yearsOfService,
      periodIso,
    });

    if (!rule) {
      calcLines.push({
        emp: employee.emp,
        company: site.company,
        order: sch.order,
        scheme: sch.scheme,
        nameEn: sch.nameEn,
        nameFr: sch.nameFr,
        kind: sch.kind,
        payer: sch.payer,
        authority: sch.authority,
        taxDeductible: sch.taxDeductible,
        ruleRowId: null,
        method: null,
        baseName: null,
        base: 0,
        capped: 0,
        applies: false,
        rate: 0,
        expenseDeduction: 0,
        annualTaxable: 0,
        annualTax: 0,
        rawAmount: 0,
        amount: 0,
        evidence: null,
        source: null,
        problem: sch.required ? 'NO RULE' : null,
      });
      schemeAmounts.set(sch.scheme, 0);
      continue;
    }

    const baseVal =
      rule.base === 'TAXABLE'
        ? taxablePay
        : rule.base === 'CONTRIB'
          ? contribPay
          : rule.base === 'GROSS'
            ? grossWithBenefits
            : rule.base === 'BASIC'
              ? basic
              : 0;
    const capped = rule.ceiling && rule.ceiling > 0 ? Math.min(baseVal, rule.ceiling) : baseVal;
    const eligMin = rule.eligMin ?? 0;
    const eligMax = rule.eligMax ?? 0;
    const applies =
      payBasis === 'GROSS' &&
      grossWithBenefits > 0 &&
      baseVal >= eligMin &&
      (eligMax === 0 || baseVal <= eligMax);

    let expenseDeduction = 0;
    let annualTaxable = 0;
    let annualTax = 0;
    let rawAmount = 0;

    if (rule.method === 'BAND_PROGRESSIVE_YEAR') {
      const expRate = rule.expenseRate ?? 0;
      const expCap = rule.expenseCapYear && rule.expenseCapYear > 0 ? rule.expenseCapYear / country.periods : 1e15;
      expenseDeduction = excelRound(Math.min(baseVal * expRate, expCap), decimals);
      const allowance = rule.allowanceYear ?? 0;
      const afterExpDed = baseVal - expenseDeduction - cumulativeTaxDeductible;
      annualTaxable =
        country.taxMethod === 'CUMULATIVE'
          ? Math.max(
              0,
              (payInput.ytdIncome || 0) + (afterExpDed - oneOffTaxable) * periodsLeft + oneOffTaxable - allowance
            )
          : Math.max(0, afterExpDed * country.periods - allowance);

      const baseProgTax = computeProgressiveBandTax(tables.bands, rule.bandTable, annualTaxable);
      const zeroLimit = rule.zeroTaxLimit ?? 0;
      if (zeroLimit > 0) {
        if (annualTaxable <= zeroLimit) {
          annualTax = 0;
        } else if (rule.marginalRelief === 1) {
          annualTax = Math.min(baseProgTax, annualTaxable - zeroLimit);
        } else {
          annualTax = baseProgTax;
        }
      } else {
        annualTax = baseProgTax;
      }
    }

    if (applies) {
      if (rule.method === 'PERCENT') {
        rawAmount = capped * (rule.rate ?? 0);
      } else if (rule.method === 'FIXED') {
        rawAmount = rule.fixed ?? 0;
      } else if (rule.method === 'PERCENT_OF') {
        rawAmount = (rule.rate ?? 0) * (schemeAmounts.get(rule.ofScheme || '') ?? 0);
      } else if (rule.method === 'BAND_FIXED') {
        rawAmount = lookupBandFixed(tables.bands, rule.bandTable, capped);
      } else if (rule.method === 'BAND_FIXED_YEAR') {
        rawAmount = lookupBandFixed(tables.bands, rule.bandTable, capped) / country.periods;
      } else if (rule.method === 'BAND_PROGRESSIVE_YEAR') {
        rawAmount =
          country.taxMethod === 'CUMULATIVE'
            ? Math.max(0, (annualTax - (payInput.ytdTax || 0)) / periodsLeft)
            : Math.max(0, annualTax / country.periods);
      }
    }

    const amount = roundByRule(rawAmount, rule.roundStep, rule.roundMode, decimals);
    schemeAmounts.set(sch.scheme, amount);
    if (sch.taxDeductible) cumulativeTaxDeductible += amount;

    calcLines.push({
      emp: employee.emp,
      company: site.company,
      order: sch.order,
      scheme: sch.scheme,
      nameEn: sch.nameEn,
      nameFr: sch.nameFr,
      kind: sch.kind,
      payer: sch.payer,
      authority: sch.authority,
      taxDeductible: sch.taxDeductible,
      ruleRowId: rule.rowId,
      method: rule.method,
      baseName: rule.base,
      base: baseVal,
      capped,
      applies,
      rate: rule.rate ?? 0,
      expenseDeduction,
      annualTaxable,
      annualTax,
      rawAmount,
      amount,
      evidence: rule.evidence,
      source: rule.source || null,
      problem: null,
    });
  }

  // Step 6: Totals & client billing
  const eeDeductions = roundDec(
    calcLines.filter((l) => l.payer === 'EE').reduce((s, l) => s + l.amount, 0),
    decimals
  );
  const erCharges = roundDec(
    calcLines.filter((l) => l.payer === 'ER').reduce((s, l) => s + l.amount, 0),
    decimals
  );
  const provision = roundDec(
    calcLines.filter((l) => l.payer === 'PROV').reduce((s, l) => s + l.amount, 0),
    decimals
  );

  const netSalary = roundDec(cashGross - eeDeductions, decimals);
  const advance = Number(payInput.advance || 0);
  const loan = Number(payInput.loan || 0);
  const otherDeductions = roundDec(advance + loan, decimals);
  const netToPay = roundDec(netSalary - otherDeductions, decimals);

  const flatSocial = payBasis === 'NET_FLAT' ? excelRound(netSalary * (site.flatSocial || 0), decimals) : 0;
  const flatTax = payBasis === 'NET_FLAT' ? excelRound(netSalary * (site.flatTax || 0), decimals) : 0;
  const insurance = paidDays > 0 ? Number(site.insurance || 0) : 0;

  const payrollCost = roundDec(cashGross + erCharges + flatSocial + flatTax + insurance, decimals);
  const margin = excelRound(payrollCost * (site.margin || 0), decimals);
  const vatBase = site.vatOn === 'TOTAL' ? margin + payrollCost : margin;
  const vat = excelRound(vatBase * (site.vat || 0), decimals);
  const totalPayable = roundDec(payrollCost + margin + vat, decimals);
  const clientDue = roundDec(totalPayable - advance, decimals);

  const fmt = matchFormatRule(
    tables.formatRules,
    { country: country.code, region, city, company: site.company, category },
    country.languages
  );

  return {
    emp: employee.emp,
    name: employee.name,
    site: site.site,
    company: site.company,
    companyName: site.companyName,
    siteName: site.siteName,
    country: country.code,
    region,
    city,
    risk,
    category,
    profile,
    currency: country.currency,
    decimals,
    period: periodIso,
    calDays,
    payBasis,
    yearsOfService,
    daysBasis,
    lostDays,
    paidDays,
    ratio,
    basic,
    earnings,
    itemsAfterAbsence: roundDec(itemsAfterAbsence, decimals),
    seniority,
    hourlyRate,
    overtimePay,
    cashGross,
    benefitInKind,
    grossWithBenefits,
    taxablePay,
    contribRaw,
    contribPay,
    oneOffTaxable,
    periodsLeft,
    calcLines,
    eeDeductions,
    netSalary,
    otherDeductions,
    netToPay,
    erCharges,
    flatSocial,
    flatTax,
    insurance,
    payrollCost,
    margin,
    vat,
    totalPayable,
    advance,
    clientDue,
    provision,
    payslipLanguage: fmt.language,
    payslipDesign: fmt.design,
    missingHireDate: !employee.hireDate,
    missingPayMode: !employee.payMode,
  };
}

/** 15 automated pre-approval checks matching Checks sheet */
export function runPreApprovalChecks(
  results: EngineEmployeeResult[],
  tables: EngineTables = DEFAULT_ENGINE_TABLES
): EngineChecksSummary {
  const usedCountries = new Set(results.map((r) => r.country));
  const draftCountries = tables.countries.filter(
    (c) => usedCountries.has(c.code) && c.packStatus !== 'APPROVED'
  );
  const noRuleCases = results.flatMap((r) =>
    r.calcLines.filter((l) => l.problem === 'NO RULE').map((l) => `${r.emp}: ${l.scheme}`)
  );
  const overlaps = findOverlappingRules(
    tables.lawRules.filter((lr) => !lr.country || usedCountries.has(normStr(lr.country)))
  );
  const missingCountry = results.filter((r) => !r.country || !r.site).map((r) => r.emp);
  const missingItemTreatment: string[] = [];
  for (const r of results) {
    const map = getItemRuleMap(tables.itemRules, r.country);
    for (const code of PAY_ITEM_CODES) {
      if ((r.earnings[code] || 0) > 0 && !map.has(code)) {
        missingItemTreatment.push(`${r.emp}: ${code}`);
      }
    }
  }
  const negativeNet = results.filter((r) => r.netToPay < 0).map((r) => `${r.emp}: ${r.netToPay}`);
  const paidAboveBasis = results.filter((r) => r.paidDays > r.daysBasis).map((r) => r.emp);
  const imbalance = results.filter(
    (r) => Math.abs(r.cashGross - (r.netSalary + r.eeDeductions)) > Math.pow(10, -r.decimals) + 1e-6
  );
  const expiredRules = results.flatMap((r) =>
    r.calcLines
      .filter((l) => {
        if (!l.ruleRowId) return false;
        const rule = tables.lawRules.find((x) => x.rowId === l.ruleRowId);
        return Boolean(rule?.validTo && rule.validTo < r.period);
      })
      .map((l) => `${r.emp}: ${l.scheme} (rule ${l.ruleRowId})`)
  );
  const flatRateCases = results.filter((r) => r.payBasis === 'NET_FLAT').map((r) => r.emp);
  const belowMinWage = results
    .filter((r) => {
      const c = tables.countries.find((x) => x.code === r.country);
      return c && c.minWage > 0 && r.basic > 0 && r.basic < c.minWage;
    })
    .map((r) => `${r.emp}: ${r.basic}`);
  const missingHire = results.filter((r) => r.missingHireDate).map((r) => r.emp);
  const missingPayMode = results.filter((r) => r.missingPayMode).map((r) => r.emp);
  const toConfirmRules = tables.lawRules
    .filter((lr) => lr.evidence === 'To confirm' && (!lr.country || usedCountries.has(normStr(lr.country))))
    .map((lr) => `${lr.scheme} (rule ${lr.rowId})`);
  const companyPracticeRules = tables.lawRules
    .filter((lr) => lr.evidence === 'Company practice' && (!lr.country || usedCountries.has(normStr(lr.country))))
    .map((lr) => `${lr.scheme} (rule ${lr.rowId})`);

  const items: EngineCheckItem[] = [
    {
      code: 'PACK_NOT_APPROVED',
      check: 'Country law pack not approved by a local adviser',
      casesFound: draftCountries.length,
      result: draftCountries.length > 0 ? 'STOP' : 'OK',
      action: 'Have a local adviser verify rates, then mark pack APPROVED with adviser name.',
      details: draftCountries.map((c) => `${c.code} (${c.name})`),
    },
    {
      code: 'MISSING_RULE',
      check: 'Required deduction without a rule for this employee and month',
      casesFound: noRuleCases.length,
      result: noRuleCases.length > 0 ? 'STOP' : 'OK',
      action: 'Add the missing law rule or effective-dated version.',
      details: noRuleCases,
    },
    {
      code: 'OVERLAPPING_RULE',
      check: 'Two rules with the same detail and overlapping dates',
      casesFound: overlaps.length,
      result: overlaps.length > 0 ? 'STOP' : 'OK',
      action: 'Close the old line with a validTo date before adding the replacement.',
      details: overlaps.map(([a, b]) => `${a.scheme}: row ${a.rowId} & ${b.rowId}`),
    },
    {
      code: 'MISSING_SITE_COUNTRY',
      check: 'Site with no country, or employee with no site',
      casesFound: missingCountry.length,
      result: missingCountry.length > 0 ? 'STOP' : 'OK',
      action: 'Assign site and country to every employee.',
      details: missingCountry,
    },
    {
      code: 'MISSING_ITEM_RULE',
      check: 'Pay item with no treatment in employee country',
      casesFound: missingItemTreatment.length,
      result: missingItemTreatment.length > 0 ? 'STOP' : 'OK',
      action: 'Add missing item rule in Item_Rules for the country.',
      details: missingItemTreatment,
    },
    {
      code: 'NEGATIVE_NET',
      check: 'Net pay below zero',
      casesFound: negativeNet.length,
      result: negativeNet.length > 0 ? 'STOP' : 'OK',
      action: 'Reduce advances or loan deductions.',
      details: negativeNet,
    },
    {
      code: 'PAID_DAYS_EXCEED_BASIS',
      check: 'Paid days above the days basis',
      casesFound: paidAboveBasis.length,
      result: paidAboveBasis.length > 0 ? 'STOP' : 'OK',
      action: 'Check unpaid days / leave days.',
      details: paidAboveBasis,
    },
    {
      code: 'UNBALANCED_PAYROLL',
      check: 'Payroll does not balance (gross = net + deductions)',
      casesFound: imbalance.length,
      result: imbalance.length > 0 ? 'STOP' : 'OK',
      action: 'Inspect rounding and calculation lines.',
      details: imbalance.map((r) => r.emp),
    },
    {
      code: 'EXPIRED_RULE',
      check: 'Expired rule still in use',
      casesFound: expiredRules.length,
      result: expiredRules.length > 0 ? 'STOP' : 'OK',
      action: 'Review the country pack for the new law period.',
      details: expiredRules,
    },
    {
      code: 'FLAT_RATE_CLIENT',
      check: 'Client on flat rates: legal deductions not calculated',
      casesFound: flatRateCases.length,
      result: flatRateCases.length > 0 ? 'REVIEW' : 'OK',
      action: 'Compare flat rate vs legal cost and confirm with Finance & client.',
      details: flatRateCases,
    },
    {
      code: 'BELOW_MIN_WAGE',
      check: 'Basic salary below country minimum wage',
      casesFound: belowMinWage.length,
      result: belowMinWage.length > 0 ? 'REVIEW' : 'OK',
      action: 'Confirm part-time work or adjust salary.',
      details: belowMinWage,
    },
    {
      code: 'MISSING_HIRE_DATE',
      check: 'Hire date missing',
      casesFound: missingHire.length,
      result: missingHire.length > 0 ? 'REVIEW' : 'OK',
      action: 'Needed for seniority bonus, leave accrual, and end-of-service.',
      details: missingHire,
    },
    {
      code: 'MISSING_PAY_MODE',
      check: 'Payment method missing',
      casesFound: missingPayMode.length,
      result: missingPayMode.length > 0 ? 'REVIEW' : 'OK',
      action: 'Needed for bank / mobile money / WPS payment file.',
      details: missingPayMode,
    },
    {
      code: 'RULES_TO_CONFIRM',
      check: 'Rules marked To confirm',
      casesFound: toConfirmRules.length,
      result: toConfirmRules.length > 0 ? 'REVIEW' : 'OK',
      action: 'Confirm with local tax adviser before live payout.',
      details: toConfirmRules,
    },
    {
      code: 'COMPANY_PRACTICE_RULES',
      check: 'Rules based on company practice, not on law',
      casesFound: companyPracticeRules.length,
      result: companyPracticeRules.length > 0 ? 'REVIEW' : 'OK',
      action: 'Confirm with the accountant.',
      details: companyPracticeRules,
    },
  ];

  const stopCount = items.filter((i) => i.result === 'STOP').length;
  const reviewCount = items.filter((i) => i.result === 'REVIEW').length;
  return {
    status: stopCount > 0 ? 'BLOCKED' : reviewCount > 0 ? 'READY_WITH_REVIEW' : 'READY',
    stopCount,
    reviewCount,
    items,
  };
}

/** Statutory remittance summary grouped by authority (CNPS, DGI, etc.) */
export function buildStatutoryDue(
  results: EngineEmployeeResult[],
  tables: EngineTables = DEFAULT_ENGINE_TABLES,
  companyFilter?: string
): StatutoryDueRow[] {
  const filtered = companyFilter
    ? results.filter((r) => normStr(r.company) === normStr(companyFilter))
    : results;

  const byKey = new Map<string, StatutoryDueRow>();
  for (const r of filtered) {
    const country = tables.countries.find((c) => c.code === r.country);
    const { year, month } = firstDayOfPeriod(r.period);
    const dueMonth = month === 12 ? 1 : month + 1;
    const dueYear = month === 12 ? year + 1 : year;
    const dueDay = country?.dueDay || 15;
    const dueDate = `${dueYear}-${String(dueMonth).padStart(2, '0')}-${String(dueDay).padStart(2, '0')}`;

    for (const line of r.calcLines) {
      const key = `${r.country}|${line.scheme}`;
      let row = byKey.get(key);
      if (!row) {
        row = {
          country: r.country,
          scheme: line.scheme,
          nameEn: line.nameEn,
          nameFr: line.nameFr,
          authority: line.authority,
          employeeShare: 0,
          employerShare: 0,
          totalToPay: 0,
          provision: 0,
          dueDate,
        };
        byKey.set(key, row);
      }
      if (line.payer === 'EE') row.employeeShare = roundDec(row.employeeShare + line.amount, r.decimals);
      else if (line.payer === 'ER') row.employerShare = roundDec(row.employerShare + line.amount, r.decimals);
      else if (line.payer === 'PROV') row.provision = roundDec(row.provision + line.amount, r.decimals);
      row.totalToPay = roundDec(row.employeeShare + row.employerShare, r.decimals);
    }
  }
  return Array.from(byKey.values());
}

/** Client payroll & billing sheet matching Client_Sheet */
export function buildClientSheet(
  results: EngineEmployeeResult[],
  companyFilter?: string
): ClientSheetResult {
  const filtered = companyFilter
    ? results.filter((r) => normStr(r.company) === normStr(companyFilter))
    : results;
  const first = filtered[0];
  const dec = first?.decimals ?? 0;

  const rows: ClientSheetRow[] = filtered.map((r, idx) => ({
    no: idx + 1,
    emp: r.emp,
    name: r.name,
    site: r.siteName || r.site,
    country: r.country,
    position: '',
    daysInMonth: r.calDays,
    paidDays: r.paidDays,
    grossPay: r.cashGross,
    eeDeductions: r.eeDeductions,
    netSalary: r.netSalary,
    erCharges: r.erCharges,
    flatSocial: r.flatSocial,
    flatTax: r.flatTax,
    insurance: r.insurance,
    margin: r.margin,
    vat: r.vat,
    totalPayable: r.totalPayable,
    advances: r.advance,
    clientDue: r.clientDue,
  }));

  const sum = (fn: (r: ClientSheetRow) => number) => roundDec(rows.reduce((s, r) => s + fn(r), 0), dec);

  return {
    company: first?.company || companyFilter || '',
    companyName: first?.companyName || companyFilter || '',
    period: first?.period || '',
    currency: first?.currency || 'XAF',
    decimals: dec,
    status: 'DRAFT',
    staffPaid: rows.filter((r) => r.paidDays > 0 || r.netSalary > 0).length,
    netSalaries: sum((r) => r.netSalary),
    employerChargesTaxesInsurance: sum((r) => r.erCharges + r.flatSocial + r.flatTax + r.insurance),
    marginAndVat: sum((r) => r.margin + r.vat),
    totalPayable: sum((r) => r.totalPayable),
    advances: sum((r) => r.advances),
    clientDue: sum((r) => r.clientDue),
    rows,
  };
}
