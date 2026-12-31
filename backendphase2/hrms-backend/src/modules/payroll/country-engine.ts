/**
 * Country-parameterized statutory calculations.
 * Common payroll run still calls these — only engines/params change per pack.
 */
import {
  CountryPack,
  getCountryPack,
  normalizeCountryCode,
} from './country-packs';
import {
  estimateMonthlyTds,
  professionalTaxForMonth,
  lwfForMonth,
  statutoryBonusMonthly,
  pfEmployeeShare,
  esicEmployeeShare,
  computeGratuity,
} from './statutory';
import {
  calculateEmployeePayroll,
  DEFAULT_ENGINE_TABLES,
  type SiteConfig,
} from './engine';

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export interface CountryStatutoryInput {
  countryCode?: string | null;
  monthlyGross: number;
  year: number;
  month: number;
  joiningDate?: Date | null;
  taxRegime?: string | null;
  annualRelief?: number;
  tdsAlreadyDeductedYtd?: number;
  ptState?: string | null;
  /** Skip Indian statutory bonus accrual on off-cycle handled by caller */
  includeStatutoryBonus?: boolean;
  /** Optional rule-engine overrides (CM / TD / custom sites) */
  category?: string;
  profileGroup?: string;
  riskClass?: string;
  region?: string;
  city?: string;
  companyCode?: string;
  companyName?: string;
  siteName?: string;
  payBasis?: 'GROSS' | 'NET_FLAT';
  leaveMode?: 'SEPARATE' | 'CONTINUE';
  basicAmount?: number;
  marginPct?: number;
  vatPct?: number;
  vatOn?: 'MARGIN' | 'TOTAL';
  flatSocialRate?: number;
  flatTaxRate?: number;
  insurancePerPerson?: number;
  unpaidDays?: number;
  leaveDays?: number;
  benefitInKind?: number;
  advance?: number;
  loan?: number;
}

export interface CountryStatutoryResult {
  countryCode: string;
  currency: string;
  packName: string;
  basic: number;
  incomeTax: number;
  localLevy: number;
  localLevyLabel: string | null;
  lwf: number;
  socialEmployee: number;
  socialEmployer: number;
  socialLabel: string;
  statutoryBonus: number;
  taxEngine: string;
  socialEngine: string;
  lines: Array<{ code: string; name: string; section: string; amount: number }>;
}

export function computeCountryStatutory(input: CountryStatutoryInput): CountryStatutoryResult {
  const pack = getCountryPack(input.countryCode);
  const basic = round2(input.monthlyGross * pack.params.basicPercentOfGross);
  let incomeTax = 0;
  let localLevy = 0;
  let lwfAmt = 0;
  let socialEmployee = 0;
  let socialEmployer = 0;
  let statutoryBonus = 0;
  let socialLabel = 'Social contribution';
  const lines: CountryStatutoryResult['lines'] = [];

  switch (pack.params.taxEngine) {
    case 'RULE_ENGINE': {
      const periodIso = `${input.year}-${String(input.month).padStart(2, '0')}-01`;
      const site: SiteConfig = {
        site: `${pack.code}-DEFAULT`,
        company: input.companyCode || 'DEFAULT',
        companyName: input.companyName || 'Company',
        siteName: input.siteName || pack.name,
        country: pack.code,
        region: input.region || '',
        city: input.city || '',
        risk: input.riskClass || 'A',
        period: periodIso,
        payBasis: input.payBasis || 'GROSS',
        leaveMode: input.leaveMode || 'CONTINUE',
        margin: input.marginPct ?? 0,
        vat: input.vatPct ?? 0,
        vatOn: input.vatOn || 'MARGIN',
        flatSocial: input.flatSocialRate ?? 0,
        flatTax: input.flatTaxRate ?? 0,
        insurance: input.insurancePerPerson ?? 0,
        status: 'DRAFT',
      };
      const base = input.basicAmount != null && input.basicAmount > 0 ? input.basicAmount : basic;
      const transport = Math.max(0, round2(input.monthlyGross - base));
      const res = calculateEmployeePayroll(
        {
          emp: 'EMP',
          name: 'Employee',
          site,
          category: input.category || 'EMPLOYEE',
          profile: input.profileGroup || '',
          hireDate: input.joiningDate ? input.joiningDate.toISOString().slice(0, 10) : null,
        },
        {
          items: { BASE: base, ...(transport > 0 ? { TRANSPORT: transport } : {}) },
          unpaidDays: input.unpaidDays || 0,
          leaveDays: input.leaveDays || 0,
          benefitInKind: input.benefitInKind || 0,
          advance: input.advance || 0,
          loan: input.loan || 0,
        },
        DEFAULT_ENGINE_TABLES
      );

      for (const cl of res.calcLines) {
        if (cl.payer === 'EE') {
          if (cl.kind === 'TAX') incomeTax = round2(incomeTax + cl.amount);
          else if (cl.kind === 'FEE') localLevy = round2(localLevy + cl.amount);
          else if (cl.kind === 'SOCIAL') socialEmployee = round2(socialEmployee + cl.amount);
          lines.push({
            code: cl.scheme,
            name: `${cl.nameEn} (${cl.nameFr})`,
            section: 'DEDUCTION',
            amount: cl.amount,
          });
        } else if (cl.payer === 'ER') {
          socialEmployer = round2(socialEmployer + cl.amount);
          lines.push({
            code: cl.scheme,
            name: `${cl.nameEn} (${cl.nameFr})`,
            section: 'EMPLOYER_CONTRIBUTION',
            amount: cl.amount,
          });
        } else if (cl.payer === 'PROV') {
          lines.push({
            code: cl.scheme,
            name: `${cl.nameEn} (${cl.nameFr})`,
            section: 'PROVISION',
            amount: cl.amount,
          });
        }
      }

      socialLabel = `${pack.code} Social (CNPS)`;
      return {
        countryCode: pack.code,
        currency: res.currency,
        packName: pack.name,
        basic: res.basic,
        incomeTax,
        localLevy,
        localLevyLabel: pack.params.localLevyLabel || null,
        lwf: 0,
        socialEmployee,
        socialEmployer,
        socialLabel,
        statutoryBonus: 0,
        taxEngine: pack.params.taxEngine,
        socialEngine: pack.params.socialEngine,
        lines,
      };
    }
    case 'IN_TDS':
      incomeTax = estimateMonthlyTds({
        monthlyGross: input.monthlyGross,
        annualRelief: input.annualRelief || 0,
        regime: (input.taxRegime || 'NEW').toUpperCase() === 'OLD' ? 'OLD' : 'NEW',
        year: input.year,
        month: input.month,
        joiningDate: input.joiningDate,
        tdsAlreadyDeductedYtd: input.tdsAlreadyDeductedYtd || 0,
      });
      lines.push({
        code: 'TDS',
        name: `TDS (${input.taxRegime || 'NEW'} regime)`,
        section: 'DEDUCTION',
        amount: incomeTax,
      });
      break;
    case 'US_WITHHOLDING': {
      // Demo federal ~12% + state ~5% of gross, spread simply
      const fed = round2(input.monthlyGross * 0.12);
      const state = round2(input.monthlyGross * 0.05);
      incomeTax = round2(fed + state);
      localLevy = state;
      lines.push({ code: 'FED_TAX', name: 'Federal withholding (est.)', section: 'DEDUCTION', amount: fed });
      lines.push({ code: 'STATE_TAX', name: 'State withholding (est.)', section: 'DEDUCTION', amount: state });
      break;
    }
    case 'SG_IRAS':
      // Demo: light monthly IRAS withholding stub ~5% above threshold
      incomeTax = input.monthlyGross > 3000 ? round2((input.monthlyGross - 3000) * 0.05) : 0;
      lines.push({ code: 'IRAS', name: 'IRAS withholding (est.)', section: 'DEDUCTION', amount: incomeTax });
      break;
    case 'NONE':
    default:
      break;
  }

  if (pack.features.professionalTax === 'SUPPORTED') {
    localLevy = professionalTaxForMonth(input.ptState || 'MH', input.monthlyGross, input.month);
    lines.push({
      code: 'PT',
      name: pack.params.localLevyLabel || 'Professional Tax',
      section: 'DEDUCTION',
      amount: localLevy,
    });
  }

  if (pack.features.lwf === 'SUPPORTED') {
    lwfAmt = lwfForMonth(input.ptState || 'MH', input.month);
    if (lwfAmt) {
      lines.push({ code: 'LWF', name: 'Labour Welfare Fund', section: 'DEDUCTION', amount: lwfAmt });
    }
  }

  switch (pack.params.socialEngine) {
    case 'IN_PF_ESIC': {
      const pf = pfEmployeeShare(basic);
      const esi = esicEmployeeShare(input.monthlyGross);
      socialEmployee = round2(pf + esi);
      socialLabel = 'PF + ESIC (employee)';
      if (pf) lines.push({ code: 'PF_EE', name: 'Employee PF', section: 'DEDUCTION', amount: pf });
      if (esi) lines.push({ code: 'ESI_EE', name: 'Employee ESI', section: 'DEDUCTION', amount: esi });
      break;
    }
    case 'AE_GPSSA': {
      // Demo GPSSA on basic for eligible — applied lightly for all demo employees
      socialEmployee = round2(basic * 0.05);
      socialEmployer = round2(basic * 0.125);
      socialLabel = 'GPSSA';
      lines.push({ code: 'GPSSA_EE', name: 'GPSSA employee', section: 'DEDUCTION', amount: socialEmployee });
      break;
    }
    case 'US_FICA': {
      const ss = round2(input.monthlyGross * 0.062);
      const med = round2(input.monthlyGross * 0.0145);
      socialEmployee = round2(ss + med);
      socialLabel = 'FICA (SS + Medicare)';
      lines.push({ code: 'FICA_SS', name: 'Social Security', section: 'DEDUCTION', amount: ss });
      lines.push({ code: 'FICA_MED', name: 'Medicare', section: 'DEDUCTION', amount: med });
      break;
    }
    case 'SG_CPF': {
      socialEmployee = round2(input.monthlyGross * 0.2);
      socialEmployer = round2(input.monthlyGross * 0.17);
      socialLabel = 'CPF employee';
      lines.push({ code: 'CPF_EE', name: 'CPF employee', section: 'DEDUCTION', amount: socialEmployee });
      break;
    }
    default:
      break;
  }

  if (pack.features.statutoryBonus === 'SUPPORTED' && input.includeStatutoryBonus !== false) {
    statutoryBonus = statutoryBonusMonthly(basic, 8.33);
    lines.push({
      code: 'BONUS',
      name: 'Statutory bonus accrual (8.33%)',
      section: 'EARNING',
      amount: statutoryBonus,
    });
  }

  return {
    countryCode: pack.code,
    currency: pack.currency,
    packName: pack.name,
    basic,
    incomeTax,
    localLevy,
    localLevyLabel: pack.params.localLevyLabel || null,
    lwf: lwfAmt,
    socialEmployee,
    socialEmployer,
    socialLabel,
    statutoryBonus,
    taxEngine: pack.params.taxEngine,
    socialEngine: pack.params.socialEngine,
    lines,
  };
}

/** Exit / F&F benefit amount — formula changes by pack; F&F workflow stays common */
export function computeCountryExitBenefit(input: {
  countryCode?: string | null;
  lastBasicMonthly: number;
  yearsOfService: number;
}): { amount: number; label: string; eligible: boolean; note: string } {
  const pack = getCountryPack(input.countryCode);
  switch (pack.params.exitEngine) {
    case 'IN_GRATUITY': {
      const amount = computeGratuity(input.lastBasicMonthly, input.yearsOfService);
      return {
        amount,
        label: 'Gratuity (Payment of Gratuity Act)',
        eligible: input.yearsOfService >= 5,
        note: '15/26 × last basic × years after 5 years',
      };
    }
    case 'AE_EOS': {
      // Simplified UAE EOS: 21 days/year first 5y, 30 days after — on basic
      const y = input.yearsOfService;
      let days = 0;
      if (y >= 1) {
        const first = Math.min(y, 5);
        days += first * 21;
        if (y > 5) days += (y - 5) * 30;
      }
      const amount = round2((input.lastBasicMonthly / 30) * days);
      return {
        amount,
        label: 'End-of-service gratuity (EOS)',
        eligible: y >= 1,
        note: 'Demo: 21 days/yr (1–5) then 30 days/yr on basic',
      };
    }
    case 'CM_SEVERANCE': {
      // Cameroon Labour Code severance / indemnité de licenciement (DRAFT — confirm exact collective agreement base):
      // Eligible after 2 years continuous service. Tiered % of average monthly salary per year:
      // Years 1-5: 20%, Years 6-10: 25%, Years 11-15: 30%, Years 16-20: 35%, Years 21+: 40%.
      const y = Math.floor(Math.max(0, Number(input.yearsOfService || 0)));
      if (y < 2) {
        return {
          amount: 0,
          label: 'Cameroon Severance / Gratuity (DRAFT)',
          eligible: false,
          note: 'Requires at least 2 years of continuous service (confirm collective agreement terms)',
        };
      }
      const monthlyBase = Number(input.lastBasicMonthly || 0);
      let pctTotal = 0;
      const tiers: Array<[number, number]> = [
        [5, 0.2],
        [5, 0.25],
        [5, 0.3],
        [5, 0.35],
        [Infinity, 0.4],
      ];
      let remaining = y;
      for (const [span, rate] of tiers) {
        if (remaining <= 0) break;
        const yrs = Math.min(remaining, span);
        pctTotal += yrs * rate;
        remaining -= yrs;
      }
      const amount = round2(monthlyBase * pctTotal);
      return {
        amount,
        label: 'Cameroon Severance / Gratuity (DRAFT)',
        eligible: true,
        note: `Tiered Labour Code formula (${(pctTotal * 100).toFixed(0)}% of monthly base for ${y}y) — confirm base with local adviser`,
      };
    }
    default:
      return {
        amount: 0,
        label: 'No statutory exit gratuity',
        eligible: false,
        note: `Country pack ${pack.code} — use leave encashment / accrued PTO only`,
      };
  }
}

export function packWorkingDays(countryCode?: string | null): number {
  return getCountryPack(countryCode).params.workingDaysPerMonth;
}

export { getCountryPack, normalizeCountryCode, listCountryPacks } from './country-packs';
export type { CountryPack };
