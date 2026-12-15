/**
 * India statutory helpers — PT (PAY-09), LWF + Bonus (PAY-10), TDS regimes (PAY-11).
 */

/** Monthly Professional Tax by state. February often has a higher MH slab. */
export function professionalTaxForMonth(state: string, monthlyGross: number, month: number): number {
  const s = (state || 'MH').toUpperCase();
  if (monthlyGross <= 0) return 0;

  if (s === 'MH' || s === 'MAHARASHTRA') {
    if (monthlyGross <= 7500) return 0;
    if (monthlyGross <= 10000) return 175;
    return month === 2 ? 300 : 200;
  }

  if (s === 'KA' || s === 'KARNATAKA') {
    if (monthlyGross <= 15000) return 0;
    return 200;
  }

  if (s === 'WB' || s === 'WEST BENGAL') {
    if (monthlyGross <= 10000) return 0;
    if (monthlyGross <= 15000) return 110;
    if (monthlyGross <= 25000) return 130;
    if (monthlyGross <= 40000) return 150;
    return 200;
  }

  if (s === 'TN' || s === 'TAMIL NADU') {
    if (monthlyGross <= 21000) return 0;
    return 209;
  }

  if (monthlyGross <= 15000) return 0;
  return 200;
}

export function lwfForMonth(state: string, month: number): number {
  const s = (state || 'MH').toUpperCase();
  if (s === 'MH' || s === 'MAHARASHTRA') {
    if (month === 6 || month === 12) return 25;
    return 0;
  }
  if (s === 'KA' || s === 'KARNATAKA') {
    if (month === 12) return 20;
    return 0;
  }
  if (s === 'TN' || s === 'TAMIL NADU') {
    if (month === 1 || month === 7) return 20;
    return 0;
  }
  return 0;
}

export function statutoryBonusMonthly(monthlyBasic: number, bonusPercent = 8.33): number {
  if (monthlyBasic <= 0) return 0;
  const pct = Math.max(8.33, bonusPercent);
  return Math.round(((monthlyBasic * pct) / 100) * 100) / 100;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/** FY start April → month index 0=Apr … 11=Mar */
export function fyMonthIndex(year: number, month: number): { fyStartYear: number; monthsElapsed: number; monthsRemaining: number } {
  const fyStartYear = month >= 4 ? year : year - 1;
  const monthsElapsed = month >= 4 ? month - 3 : month + 9; // 1..12
  const monthsRemaining = Math.max(1, 12 - monthsElapsed + 1);
  return { fyStartYear, monthsElapsed, monthsRemaining };
}

/**
 * PAY-11: Project annual tax under OLD vs NEW regime, spread over remaining months.
 * Mid-year joiners: pass joiningDate so projection uses months from DOJ.
 */
export function estimateMonthlyTds(input: {
  monthlyGross: number;
  annualRelief?: number;
  regime?: 'OLD' | 'NEW';
  year: number;
  month: number;
  joiningDate?: Date | null;
  tdsAlreadyDeductedYtd?: number;
}): number {
  const regime = (input.regime || 'NEW').toUpperCase() === 'OLD' ? 'OLD' : 'NEW';
  const monthlyGross = Math.max(0, input.monthlyGross || 0);
  if (monthlyGross <= 0) return 0;

  const { fyStartYear, monthsRemaining } = fyMonthIndex(input.year, input.month);

  let monthsWorkedProjection = 12;
  if (input.joiningDate) {
    const jy = input.joiningDate.getUTCFullYear();
    const jm = input.joiningDate.getUTCMonth() + 1;
    const joinFyStart = jm >= 4 ? jy : jy - 1;
    if (joinFyStart === fyStartYear) {
      const joinIndex = jm >= 4 ? jm - 3 : jm + 9;
      monthsWorkedProjection = Math.max(1, 13 - joinIndex);
    }
  }

  const projectedAnnual = monthlyGross * monthsWorkedProjection;
  const stdDeduction = regime === 'NEW' ? 75000 : 50000;
  const chapterVia = regime === 'OLD' ? Math.max(0, input.annualRelief || 0) : 0; // new regime: no 80C etc.
  const taxable = Math.max(0, projectedAnnual - stdDeduction - chapterVia);

  let annualTax = 0;
  if (regime === 'NEW') {
    // Simplified new regime FY25-26 style slabs (demo)
    const bands: [number, number][] = [
      [300000, 0],
      [700000, 0.05],
      [1000000, 0.1],
      [1200000, 0.15],
      [1500000, 0.2],
      [Infinity, 0.3],
    ];
    let prev = 0;
    for (const [upto, rate] of bands) {
      if (taxable <= prev) break;
      const slice = Math.min(taxable, upto) - prev;
      annualTax += slice * rate;
      prev = upto;
    }
    // rebate u/s 87A demo under 7L
    if (taxable <= 700000) annualTax = 0;
  } else {
    const bands: [number, number][] = [
      [250000, 0],
      [500000, 0.05],
      [1000000, 0.2],
      [Infinity, 0.3],
    ];
    let prev = 0;
    for (const [upto, rate] of bands) {
      if (taxable <= prev) break;
      const slice = Math.min(taxable, upto) - prev;
      annualTax += slice * rate;
      prev = upto;
    }
    if (taxable <= 500000) annualTax = Math.max(0, annualTax - 12500);
  }

  const cess = annualTax * 0.04;
  const totalTax = annualTax + cess;
  const already = Math.max(0, input.tdsAlreadyDeductedYtd || 0);
  const remainingTax = Math.max(0, totalTax - already);
  return round2(remainingTax / monthsRemaining);
}

/** Legacy helper used by older call sites */
export function estimateMonthlyTdsSimple(monthlyGross: number, annualRelief: number): number {
  return estimateMonthlyTds({
    monthlyGross,
    annualRelief,
    regime: 'OLD',
    year: new Date().getFullYear(),
    month: new Date().getMonth() + 1,
  });
}

/** PAY-23 Gratuity: (15/26) × last drawn basic × years (rounded) after 5 years */
export function computeGratuity(lastBasicMonthly: number, yearsOfService: number): number {
  if (yearsOfService < 5) return 0;
  const years = Math.floor(yearsOfService) + (yearsOfService % 1 >= 0.5 ? 1 : 0); // 5y 3m → 5; 5y 6m → 6 common practice; use completed years + half-year round
  const y = yearsOfService >= 5 ? Math.round(yearsOfService * 2) / 2 : 0; // round to nearest 0.5 year for demo
  const yearsForCalc = Math.max(5, y);
  return round2((15 / 26) * lastBasicMonthly * yearsForCalc);
}

/** Leave encashment amount */
export function computeLeaveEncashment(perDayRate: number, days: number): number {
  return round2(Math.max(0, perDayRate) * Math.max(0, days));
}

/** PF employee share demo (~12% of basic, capped wage 15k) */
export function pfEmployeeShare(monthlyBasic: number): number {
  const wage = Math.min(monthlyBasic, 15000);
  return round2(wage * 0.12);
}

export function pfEmployerShare(monthlyBasic: number): number {
  const wage = Math.min(monthlyBasic, 15000);
  return round2(wage * 0.12);
}

/** ESIC employee 0.75% if gross <= 21,000 */
export function esicEmployeeShare(monthlyGross: number): number {
  if (monthlyGross > 21000) return 0;
  return round2(monthlyGross * 0.0075);
}

export function esicEmployerShare(monthlyGross: number): number {
  if (monthlyGross > 21000) return 0;
  return round2(monthlyGross * 0.0325);
}
