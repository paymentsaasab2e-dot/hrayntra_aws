export type SalaryComponentSection = 'EARNING' | 'DEDUCTION' | 'EMPLOYER_CONTRIBUTION';
export type SalaryCalcType =
  | 'PERCENT_OF_ANCHOR'
  | 'PERCENT_OF_COMPONENT'
  | 'PERCENT_OF_GROSS'
  | 'FIXED'
  | 'BALANCE_OF_GROSS';
export type SalaryAnchorType = 'ANNUAL_CTC' | 'MONTHLY_CTC' | 'MONTHLY_GROSS';

export interface SalaryComponentRule {
  code: string;
  name: string;
  section: SalaryComponentSection;
  calcType: SalaryCalcType;
  value: number;
  baseRef?: string | null;
  cap?: number | null;
  order: number;
}

export interface ComputedLine {
  code: string;
  name: string;
  section: SalaryComponentSection;
  annual: number;
  monthly: number;
  calcType: SalaryCalcType;
  value: number;
  baseRef?: string | null;
}

export interface CompensationSnapshot {
  anchorType: SalaryAnchorType;
  anchorValue: number;
  currencyCode: string;
  lines: ComputedLine[];
  totals: {
    annualGross: number;
    monthlyGross: number;
    annualDeductions: number;
    monthlyDeductions: number;
    annualEmployerContributions: number;
    monthlyEmployerContributions: number;
    annualNet: number;
    monthlyNet: number;
    annualCtc: number;
    monthlyCtc: number;
  };
}

function round4(n: number) {
  return Math.round(n * 10000) / 10000;
}

function anchorToAnnual(anchorType: SalaryAnchorType, anchorValue: number) {
  if (anchorType === 'ANNUAL_CTC') return anchorValue;
  if (anchorType === 'MONTHLY_CTC') return anchorValue * 12;
  return anchorValue * 12;
}

function anchorToMonthly(anchorType: SalaryAnchorType, anchorValue: number) {
  if (anchorType === 'ANNUAL_CTC') return anchorValue / 12;
  if (anchorType === 'MONTHLY_CTC') return anchorValue;
  return anchorValue;
}

function resolveBaseAnnual(
  baseRef: string | null | undefined,
  anchorAnnual: number,
  computed: Record<string, number>,
  grossAnnual: number
) {
  if (!baseRef || baseRef === 'ANCHOR') return anchorAnnual;
  if (baseRef === 'GROSS') return grossAnnual;
  return computed[baseRef] ?? 0;
}

export function calculateCompensation(input: {
  anchorType: SalaryAnchorType;
  anchorValue: number;
  currencyCode?: string;
  components: SalaryComponentRule[];
  componentOverrides?: Record<string, number>;
}): CompensationSnapshot {
  const sorted = [...input.components].sort((a, b) => a.order - b.order);
  const overrides = input.componentOverrides || {};
  const anchorAnnual = anchorToAnnual(input.anchorType, input.anchorValue);
  const computedAnnual: Record<string, number> = {};
  const lines: ComputedLine[] = [];

  const earnings = sorted.filter((c) => c.section === 'EARNING');
  const nonBalanceEarnings = earnings.filter((c) => c.calcType !== 'BALANCE_OF_GROSS');
  const balanceEarnings = earnings.filter((c) => c.calcType === 'BALANCE_OF_GROSS');

  for (const comp of nonBalanceEarnings) {
    const value = overrides[comp.code] ?? comp.value;
    let annual = 0;
    const grossSoFar = Object.entries(computedAnnual)
      .filter(([code]) => earnings.some((e) => e.code === code))
      .reduce((sum, [, v]) => sum + v, 0);

    if (comp.calcType === 'FIXED') {
      annual = value * 12;
    } else if (comp.calcType === 'PERCENT_OF_ANCHOR') {
      annual = (anchorAnnual * value) / 100;
    } else if (comp.calcType === 'PERCENT_OF_GROSS') {
      annual = (grossSoFar * value) / 100;
    } else if (comp.calcType === 'PERCENT_OF_COMPONENT') {
      const base = resolveBaseAnnual(comp.baseRef, anchorAnnual, computedAnnual, grossSoFar);
      annual = (base * value) / 100;
    }

    // Maintain full floating-point precision internally; round only final output to 4 decimals
    computedAnnual[comp.code] = annual;
    lines.push({
      code: comp.code,
      name: comp.name,
      section: comp.section,
      annual: round4(annual),
      monthly: round4(annual / 12),
      calcType: comp.calcType,
      value,
      baseRef: comp.baseRef,
    });
  }

  let grossAnnual = Object.entries(computedAnnual)
    .filter(([code]) => earnings.some((e) => e.code === code && e.calcType !== 'BALANCE_OF_GROSS'))
    .reduce((sum, [, v]) => sum + v, 0);

  for (const comp of balanceEarnings) {
    const targetGross = anchorAnnual;
    const annual = Math.max(0, targetGross - grossAnnual);
    computedAnnual[comp.code] = annual;
    grossAnnual += annual;
    lines.push({
      code: comp.code,
      name: comp.name,
      section: comp.section,
      annual: round4(annual),
      monthly: round4(annual / 12),
      calcType: comp.calcType,
      value: overrides[comp.code] ?? comp.value,
      baseRef: comp.baseRef,
    });
  }

  grossAnnual = Object.entries(computedAnnual)
    .filter(([code]) => earnings.some((e) => e.code === code))
    .reduce((sum, [, v]) => sum + v, 0);

  const deductions = sorted.filter((c) => c.section === 'DEDUCTION');
  for (const comp of deductions) {
    const value = overrides[comp.code] ?? comp.value;
    let annual = 0;
    if (comp.calcType === 'FIXED') {
      annual = value * 12;
    } else if (comp.calcType === 'PERCENT_OF_ANCHOR') {
      annual = (anchorAnnual * value) / 100;
    } else if (comp.calcType === 'PERCENT_OF_GROSS') {
      annual = (grossAnnual * value) / 100;
    } else if (comp.calcType === 'PERCENT_OF_COMPONENT') {
      const base = resolveBaseAnnual(comp.baseRef, anchorAnnual, computedAnnual, grossAnnual);
      annual = (base * value) / 100;
    }
    const monthlyCap = comp.cap ?? null;
    if (monthlyCap != null) {
      annual = Math.min(annual, monthlyCap * 12);
    }
    computedAnnual[comp.code] = annual;
    lines.push({
      code: comp.code,
      name: comp.name,
      section: comp.section,
      annual: round4(annual),
      monthly: round4(annual / 12),
      calcType: comp.calcType,
      value,
      baseRef: comp.baseRef,
    });
  }

  const employer = sorted.filter((c) => c.section === 'EMPLOYER_CONTRIBUTION');
  for (const comp of employer) {
    const value = overrides[comp.code] ?? comp.value;
    let annual = 0;
    if (comp.calcType === 'FIXED') {
      annual = value * 12;
    } else if (comp.calcType === 'PERCENT_OF_ANCHOR') {
      annual = (anchorAnnual * value) / 100;
    } else if (comp.calcType === 'PERCENT_OF_GROSS') {
      annual = (grossAnnual * value) / 100;
    } else if (comp.calcType === 'PERCENT_OF_COMPONENT') {
      const base = resolveBaseAnnual(comp.baseRef, anchorAnnual, computedAnnual, grossAnnual);
      annual = (base * value) / 100;
    }
    const monthlyCap = comp.cap ?? null;
    if (monthlyCap != null) {
      annual = Math.min(annual, monthlyCap * 12);
    }
    computedAnnual[comp.code] = annual;
    lines.push({
      code: comp.code,
      name: comp.name,
      section: comp.section,
      annual: round4(annual),
      monthly: round4(annual / 12),
      calcType: comp.calcType,
      value,
      baseRef: comp.baseRef,
    });
  }

  const annualDeductions = Object.entries(computedAnnual)
    .filter(([code]) => deductions.some((d) => d.code === code))
    .reduce((s, [, v]) => s + v, 0);
  const annualEmployer = Object.entries(computedAnnual)
    .filter(([code]) => employer.some((e) => e.code === code))
    .reduce((s, [, v]) => s + v, 0);
  const annualNet = grossAnnual - annualDeductions;
  const annualCtc = grossAnnual + annualEmployer;

  return {
    anchorType: input.anchorType,
    anchorValue: input.anchorValue,
    currencyCode: input.currencyCode || 'INR',
    lines,
    totals: {
      annualGross: round4(grossAnnual),
      monthlyGross: round4(grossAnnual / 12),
      annualDeductions: round4(annualDeductions),
      monthlyDeductions: round4(annualDeductions / 12),
      annualEmployerContributions: round4(annualEmployer),
      monthlyEmployerContributions: round4(annualEmployer / 12),
      annualNet: round4(annualNet),
      monthlyNet: round4(annualNet / 12),
      annualCtc: round4(annualCtc),
      monthlyCtc: round4(annualCtc / 12),
    },
  };
}

export function applyComponentOverrides(
  components: SalaryComponentRule[],
  overrides?: Record<string, number> | null
): SalaryComponentRule[] {
  if (!overrides) return components;
  return components.map((c) => ({
    ...c,
    value: overrides[c.code] ?? c.value,
  }));
}
