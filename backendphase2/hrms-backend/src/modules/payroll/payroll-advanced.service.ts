import prisma from '../../shared/prisma';
import { logger } from '../../shared/logger';
import { computeLeaveEncashment, pfEmployeeShare, pfEmployerShare, esicEmployeeShare, esicEmployerShare } from './statutory';
import { computeCountryExitBenefit, getCountryPack, listCountryPacks, normalizeCountryCode } from './country-engine';
import { getDefaultComponentsForPack } from './pack-defaults';
import { PayrollService } from './payroll.service';
import { calculateCompensation, type SalaryComponentRule } from '../compensation/salary-calculator';
import {
  buildClientSheet,
  buildStatutoryDue,
  calculateEmployeePayroll,
  DEFAULT_ENGINE_TABLES,
  runPreApprovalChecks,
  type SiteConfig,
} from './engine';

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function periodFromDate(d: Date) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

async function audit(
  tenantId: string,
  action: string,
  opts?: { period?: string; entityId?: string; actorId?: string; detail?: any }
) {
  await prisma.payrollAuditLog.create({
    data: {
      tenantId,
      action,
      period: opts?.period,
      entityId: opts?.entityId,
      actorId: opts?.actorId,
      detail: opts?.detail || {},
    },
  });
}

/** Assert period is not locked (PAY-14) — used by Attendance / Leave / Salary edits */
export async function assertPayrollPeriodUnlocked(tenantId: string, dateOrPeriod: Date | string) {
  const period =
    typeof dateOrPeriod === 'string' && /^\d{4}-\d{2}$/.test(dateOrPeriod)
      ? dateOrPeriod
      : periodFromDate(new Date(dateOrPeriod));
  const lock = await prisma.payrollPeriodLock.findUnique({
    where: { tenantId_period: { tenantId, period } },
  });
  if (lock && lock.status === 'LOCKED') {
    throw new Error(
      `Payroll period ${period} is locked. Unlock from Payroll (with reason) before editing attendance, leave, or salary.`
    );
  }
}

export class PayrollAdvancedService {
  // ─── PAY-12 Salary hold ─────────────────────────────────────────────

  static async createHold(
    tenantId: string,
    input: { employeeId: string; period: string; reason: string; createdByUserId?: string }
  ) {
    if (!input.reason?.trim()) throw new Error('Hold reason required');
    const hold = await prisma.salaryHold.upsert({
      where: {
        tenantId_employeeId_period: {
          tenantId,
          employeeId: input.employeeId,
          period: input.period,
        },
      },
      create: {
        tenantId,
        employeeId: input.employeeId,
        period: input.period,
        reason: input.reason,
        status: 'ACTIVE',
        createdByUserId: input.createdByUserId,
      },
      update: {
        reason: input.reason,
        status: 'ACTIVE',
        releasedAt: null,
      },
    });
    await audit(tenantId, 'HOLD', {
      period: input.period,
      entityId: hold.id,
      actorId: input.createdByUserId,
      detail: { employeeId: input.employeeId, reason: input.reason },
    });
    return hold;
  }

  static async releaseHold(tenantId: string, id: string, actorId?: string) {
    const hold = await prisma.salaryHold.findFirst({ where: { id, tenantId } });
    if (!hold) throw new Error('Hold not found');
    const updated = await prisma.salaryHold.update({
      where: { id },
      data: { status: 'RELEASED', releasedAt: new Date() },
    });
    await audit(tenantId, 'RELEASE', { period: hold.period, entityId: id, actorId });
    return updated;
  }

  static async listHolds(tenantId: string, period?: string) {
    return prisma.salaryHold.findMany({
      where: { tenantId, ...(period ? { period } : {}) },
      include: {
        employee: { select: { id: true, firstName: true, lastName: true, employeeId: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ─── PAY-14 Lock / unlock ───────────────────────────────────────────

  static async lockPeriod(tenantId: string, period: string, actorId?: string) {
    const lock = await prisma.payrollPeriodLock.upsert({
      where: { tenantId_period: { tenantId, period } },
      create: {
        tenantId,
        period,
        status: 'LOCKED',
        lockedByUserId: actorId,
        lockedAt: new Date(),
      },
      update: {
        status: 'LOCKED',
        lockedByUserId: actorId,
        lockedAt: new Date(),
        unlockedAt: null,
        unlockedByUserId: null,
        unlockReason: null,
      },
    });
    await audit(tenantId, 'LOCK', { period, entityId: lock.id, actorId });
    return lock;
  }

  static async unlockPeriod(tenantId: string, period: string, reason: string, actorId?: string) {
    if (!reason?.trim()) throw new Error('Unlock reason is required and will be audited');
    const existing = await prisma.payrollPeriodLock.findUnique({
      where: { tenantId_period: { tenantId, period } },
    });
    if (!existing) throw new Error('Period was never locked');
    const lock = await prisma.payrollPeriodLock.update({
      where: { id: existing.id },
      data: {
        status: 'UNLOCKED',
        unlockedByUserId: actorId,
        unlockedAt: new Date(),
        unlockReason: reason,
      },
    });
    await audit(tenantId, 'UNLOCK', {
      period,
      entityId: lock.id,
      actorId,
      detail: { reason },
    });
    return lock;
  }

  static async listLocks(tenantId: string) {
    return prisma.payrollPeriodLock.findMany({
      where: { tenantId },
      orderBy: { period: 'desc' },
    });
  }

  static async listAudit(tenantId: string, limit = 50) {
    return prisma.payrollAuditLog.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  // ─── PAY-13 Off-cycle / bonus run ───────────────────────────────────

  static async runOffcycle(
    tenantId: string,
    input: {
      period: string;
      runType?: 'OFFCYCLE' | 'BONUS' | 'SUPPLEMENTARY';
      bonusAmount?: number;
      employeeIds?: string[];
      notes?: string;
      runByUserId?: string;
    }
  ) {
    return PayrollService.runMonthlyPayroll(tenantId, input.period, {
      runType: input.runType || 'BONUS',
      bonusAmount: input.bonusAmount,
      employeeIds: input.employeeIds,
      notes: input.notes || 'Off-cycle / bonus run — main REGULAR payslips unchanged',
      runByUserId: input.runByUserId,
      force: true,
    });
  }

  // ─── PAY-15 Variance (also computed on run; re-check endpoint) ──────

  static async getVariance(tenantId: string, runId: string) {
    const run = await prisma.payrollRun.findFirst({
      where: { id: runId, tenantId },
      include: {
        payslips: {
          include: { employee: { select: { firstName: true, lastName: true, employeeId: true } } },
        },
      },
    });
    if (!run) throw new Error('Run not found');
    return run.varianceReport || { flagCount: 0, flags: [] };
  }

  // ─── PAY-17 Payslip template ────────────────────────────────────────

  static async upsertTemplate(
    tenantId: string,
    input: {
      name?: string;
      layout?: string;
      logoUrl?: string;
      companyName?: string;
      showOt?: boolean;
      showClaims?: boolean;
      showPfEsic?: boolean;
      showYtd?: boolean;
      footerNote?: string;
    }
  ) {
    const existing = await prisma.payslipTemplate.findFirst({ where: { tenantId, isDefault: true } });
    if (existing) {
      return prisma.payslipTemplate.update({
        where: { id: existing.id },
        data: { ...input, isDefault: true },
      });
    }
    return prisma.payslipTemplate.create({
      data: {
        tenantId,
        name: input.name || 'Default',
        layout: input.layout || 'STANDARD',
        logoUrl: input.logoUrl,
        companyName: input.companyName || 'Hryantra HRMS',
        showOt: input.showOt ?? true,
        showClaims: input.showClaims ?? true,
        showPfEsic: input.showPfEsic ?? true,
        showYtd: input.showYtd ?? false,
        footerNote: input.footerNote || 'This is a computer-generated payslip.',
        isDefault: true,
      },
    });
  }

  static async getTemplate(tenantId: string) {
    return (
      (await prisma.payslipTemplate.findFirst({ where: { tenantId, isDefault: true } })) ||
      this.upsertTemplate(tenantId, {})
    );
  }

  // ─── PAY-16 Payslip HTML (salary-structure breakdown + attendance + print) ──

  static async generatePayslipHtml(tenantId: string, payslipId: string) {
    const slip = await prisma.payrollPayslip.findFirst({
      where: { id: payslipId, tenantId },
      include: {
        employee: {
          include: {
            location: { select: { name: true } },
            compensation: {
              include: { complianceProfile: true },
            },
          },
        },
        run: true,
      },
    });
    if (!slip) throw new Error('Payslip not found');

    const [profile, template, tenantDoc] = await Promise.all([
      prisma.employeePayrollProfile.findUnique({ where: { employeeId: slip.employeeId } }),
      this.getTemplate(tenantId),
      prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }).catch(() => null),
    ]);

    const emp = slip.employee as any;
    const cf = (emp.customFields || {}) as Record<string, any>;
    const comp = emp.compensation || null;
    const compProfile = comp?.complianceProfile || null;
    const runSummary = ((slip.run as any)?.summary || {}) as Record<string, any>;
    const eng = ((runSummary.engineByEmployee || {}) as Record<string, any>)[slip.employeeId] || {};

    const structCountryRaw = String(compProfile?.country || '');
    const countryCode = normalizeCountryCode(
      (profile as any)?.countryCode || eng.country || structCountryRaw || 'IN'
    );
    const pack = getCountryPack(countryCode);
    const isIndia = countryCode === 'IN';
    const isCfa = countryCode === 'CM' || countryCode === 'TD';
    // Always render payslip labels in pure English (no French text)
    const isFrancophone = false;
    const isRuleEngine = pack.params.taxEngine === 'RULE_ENGINE';
    const decimals = eng.decimals !== undefined ? Number(eng.decimals) : isCfa ? 0 : 2;
    const englishOnlyName = (raw: any) =>
      String(raw ?? '')
        .split(' / ')[0]
        .replace(/\s*\((?:Salaire de base|Sursalaire|Indemnité de transport|Prime d'ancienneté|Crédit Foncier)\)/gi, '')
        .trim();
    const currencyCode = comp?.currencyCode || eng.currency || pack.currency;
    const currencyLabel = currencyCode === 'INR' ? '₹' : currencyCode;

    const roundDec = (n: number) => {
      const f = Math.pow(10, decimals);
      return Math.round((Number(n) || 0) * f) / f;
    };
    const esc = (s: any) =>
      String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    const fmt = (n: number) =>
      currencyCode === 'INR'
        ? `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`
        : `${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })} ${currencyCode}`;

    // Real period attendance & approved leaves for the days strip
    const [ys, ms] = String(slip.period || '').split('-');
    const pYear = Number(ys) || new Date().getUTCFullYear();
    const pMonth = Number(ms) || new Date().getUTCMonth() + 1;
    const calDays = new Date(Date.UTC(pYear, pMonth, 0)).getUTCDate();
    const monthStart = new Date(Date.UTC(pYear, pMonth - 1, 1, 0, 0, 0, 0));
    const monthEnd = new Date(Date.UTC(pYear, pMonth, 0, 23, 59, 59, 999));

    const [attendanceRows, leaveRows, holidayRows] = await Promise.all([
      prisma.attendance
        .findMany({
          where: { employeeId: slip.employeeId, date: { gte: monthStart, lte: monthEnd } },
          select: { status: true },
        })
        .catch(() => [] as any[]),
      prisma.leave
        .findMany({
          where: {
            employeeId: slip.employeeId,
            status: 'APPROVED',
            startDate: { lte: monthEnd },
            endDate: { gte: monthStart },
          },
        })
        .catch(() => [] as any[]),
      prisma.holiday
        .findMany({
          where: { tenantId, date: { gte: monthStart, lte: monthEnd } },
          select: { date: true },
        })
        .catch(() => [] as any[]),
    ]);

    const holidayKeys = new Set<string>();
    for (const h of holidayRows) {
      const hd = new Date(h.date);
      holidayKeys.add(`${hd.getUTCFullYear()}-${String(hd.getUTCMonth() + 1).padStart(2, '0')}-${String(hd.getUTCDate()).padStart(2, '0')}`);
    }
    let workingDaysCount = 0;
    for (let d = 1; d <= calDays; d++) {
      const dt = new Date(Date.UTC(pYear, pMonth - 1, d));
      const dow = dt.getUTCDay();
      const key = `${pYear}-${String(pMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (dow !== 0 && dow !== 6 && !holidayKeys.has(key)) workingDaysCount++;
    }

    let presentDays = 0;
    let lateDays = 0;
    let halfDays = 0;
    let absentDays = 0;
    for (const a of attendanceRows) {
      const st = String(a.status || '').toUpperCase();
      if (st === 'ABSENT') absentDays += 1;
      else if (st === 'PRESENT') presentDays += 1;
      else if (st === 'LATE') {
        presentDays += 1;
        lateDays += 1;
      } else if (st === 'HALFDAY') {
        presentDays += 0.5;
        halfDays += 1;
      }
    }

    let annualLeaveDays = 0;
    let unpaidLeaveDays = 0;
    const leaveNotes: string[] = [];
    const fmtShortDate = (d: Date) =>
      `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
    for (const lv of leaveRows) {
      const s = lv.startDate > monthStart ? lv.startDate : monthStart;
      const e = lv.endDate < monthEnd ? lv.endDate : monthEnd;
      const overlap = Math.max(0, Math.floor((e.getTime() - s.getTime()) / 86_400_000) + 1);
      const t = String(lv.type || '').toUpperCase();
      if (t === 'LOSS_OF_PAY') {
        unpaidLeaveDays += overlap;
      } else {
        annualLeaveDays += overlap;
        leaveNotes.push(
          `${t === 'EARNED' ? 'Annual leave' : t === 'SICK' ? 'Sick leave' : 'Leave'} (${fmtShortDate(lv.startDate)} – ${fmtShortDate(lv.endDate)})`
        );
      }
    }

    const daysBasis = Number(eng.daysBasis || pack.params.workingDaysPerMonth || calDays);
    const lopDays = roundDec(Math.max(Number(slip.lopDays || 0), unpaidLeaveDays));
    const otHours = Number(slip.otHours || 0);
    const extraDays = otHours >= 8 ? Math.round((otHours / 8) * 100) / 100 : 0;
    const paidSalaryDays =
      eng.paidDays !== undefined && eng.paidDays !== null
        ? Math.round((Number(eng.paidDays) + extraDays) * 100) / 100
        : Math.max(0, Math.round((daysBasis - absentDays - lopDays + extraDays) * 100) / 100);

    // Employee identifiers (read both payrollProfile.taxIds and employee.customFields)
    const taxIds = ((profile as any)?.taxIds || {}) as Record<string, any>;
    const pan = profile?.pan || cf.pan || '—';
    const cnpsNum = taxIds.cnps || taxIds.cnpsNumber || cf.cnpsNumber || cf.cnps || profile?.uan || '—';
    const niuNum = taxIds.niu || taxIds.niuNumber || cf.niuNumber || cf.niu || profile?.pan || '—';
    const bankName = profile?.bankName || cf.bankName || '—';
    const bankAccount = profile?.bankAccount || cf.bankAccount || cf.rib || '—';
    const locationName = emp.location?.name || eng.siteName || '—';
    const joiningDate = emp.joiningDate
      ? new Date(emp.joiningDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
      : '—';
    const nationality =
      cf.nationality ||
      (countryCode === 'CM'
        ? 'Cameroonian'
        : countryCode === 'TD'
          ? 'Chadian'
          : countryCode === 'IN'
            ? 'Indian'
            : cf.country || countryCode);

    const dob = emp.dateOfBirth ? new Date(emp.dateOfBirth).toISOString().slice(0, 10).replace(/-/g, '') : '01011990';
    const passwordHint = isIndia
      ? `Password = PAN (first 5) + DOB(ddmmyyyy) → e.g. ${String(pan === '—' ? 'XXXXX0000X' : pan).slice(0, 5)}${dob.slice(6, 8)}${dob.slice(4, 6)}${dob.slice(0, 4)}`
      : `${pack.name} (${currencyCode}) · ${isCfa ? 'Draft payslip until local adviser sign-off' : 'Confidential employee payslip'}`;

    const companyName =
      template.companyName && template.companyName !== 'Company'
        ? template.companyName
        : tenantDoc?.name || runSummary.companyName || template.companyName || 'Company';

    // Slip lines from payroll run
    const slipLines = Array.isArray(slip.lines) ? (slip.lines as any[]) : [];
    const visibleSlipLines = slipLines.filter((l) => {
      if (!template.showOt && l.code === 'OT') return false;
      if (!template.showClaims && l.code === 'CLAIM') return false;
      return true;
    });

    // Reconstruct assigned Salary Structure earning components (exact match to Compensation tab)
    const rawStructureComponents: SalaryComponentRule[] = Array.isArray(compProfile?.components)
      ? (compProfile.components as SalaryComponentRule[])
      : [];
    const anchorType = (comp?.anchorType || compProfile?.anchorType || 'MONTHLY_GROSS') as
      | 'ANNUAL_CTC'
      | 'MONTHLY_CTC'
      | 'MONTHLY_GROSS';
    const anchorLabel =
      anchorType === 'MONTHLY_GROSS'
        ? isFrancophone
          ? 'Salaire brut mensuel'
          : 'Monthly Gross'
        : isFrancophone
          ? 'Base mensuelle'
          : 'Monthly Base';

    let computedSnapshot: any = null;
    if (comp && rawStructureComponents.length > 0 && Number(comp.anchorValue || 0) > 0) {
      try {
        computedSnapshot = calculateCompensation({
          anchorType,
          anchorValue: Number(comp.anchorValue),
          currencyCode,
          components: rawStructureComponents,
          componentOverrides: (comp.componentOverrides as Record<string, number>) || undefined,
        });
      } catch {
        computedSnapshot = comp.computedSnapshot || null;
      }
    } else if (comp?.computedSnapshot) {
      computedSnapshot = comp.computedSnapshot;
    }

    const rawStructureName = compProfile?.name || (isFrancophone ? `${countryCode} Standard Monthly` : 'Standard Monthly Structure');
    const structureName = String(rawStructureName).replace(/\s*\bCTC\b\s*/gi, ' Monthly ').replace(/\s+/g, ' ').trim();
    const structEarningLines: any[] = Array.isArray(computedSnapshot?.lines)
      ? computedSnapshot.lines.filter((l: any) => l.section === 'EARNING' && Number(l.monthly || 0) > 0)
      : [];
    const contractMonthlyGross = roundDec(
      structEarningLines.reduce((s, l) => s + Number(l.monthly || 0), 0) ||
        Number(computedSnapshot?.totals?.monthlyGross ?? computedSnapshot?.monthlyGross ?? slip.monthlyGross ?? 0)
    );

    const ruleTextFor = (l: any, grossRef: number): string => {
      const ct = String(l.calcType || '').toUpperCase();
      const val = Number(l.value || 0);
      if (ct === 'PERCENT_OF_ANCHOR') return `${val}% of ${anchorLabel}`;
      if (ct === 'PERCENT_OF_COMPONENT') return `${val}% of ${l.baseRef || 'Base'}`;
      if (ct === 'PERCENT_OF_GROSS') return `${val}% of Gross`;
      if (ct === 'FIXED') return isFrancophone ? 'Fixe / Fixed' : 'Fixed / mo';
      if (ct === 'BALANCE_OF_GROSS') {
        const pct = grossRef > 0 ? Math.round((Number(l.monthly || 0) / grossRef) * 1000) / 10 : 0;
        return pct > 0 ? `Balance (${pct}%)` : 'Balance';
      }
      return '—';
    };

    // Determine exact earned structure total so Earnings table matches Gross Pay EXACTLY.
    // For rule-engine (CM/TD): engineResult.cashGross INCLUDES seniority + otPay + arrearsAmount.
    // For non-rule-engine (IN/AE/US/SG): slip.monthlyGross is the base monthly gross (variable lines are separate).
    const slipSeniority = Number(
      eng.seniority ??
        visibleSlipLines.find((l) => l.code === 'SENIORITY')?.amount ??
        0
    );
    const slipOtPay = Number(slip.otPay || 0);
    const slipClaims = Number(slip.claimsAmount || 0);
    const slipArrears = Number(slip.arrearsAmount || 0);
    const slipBonus = Number(slip.statutoryBonus || 0);
    const isOffcycleBonus = String((slip.run as any)?.runType || 'REGULAR').toUpperCase() !== 'REGULAR' && slipBonus > 0 && Number(slip.monthlyGross || 0) === slipBonus;

    const targetStructureEarned = isOffcycleBonus
      ? 0
      : isRuleEngine
        ? roundDec(Math.max(0, Number(slip.monthlyGross || 0) - slipSeniority - slipOtPay - slipArrears))
        : roundDec(Number(slip.monthlyGross || 0));

    type DisplayEarningRow = { name: string; rule: string; contractAmt: number | null; earnedAmt: number; isVariable?: boolean };
    const earningRows: DisplayEarningRow[] = [];

    if (!isOffcycleBonus && structEarningLines.length > 0 && targetStructureEarned > 0 && contractMonthlyGross > 0) {
      const ratio = targetStructureEarned / contractMonthlyGross;
      let runningSum = 0;
      structEarningLines.forEach((l, i) => {
        const fullAmt = roundDec(Number(l.monthly || 0));
        const isLast = i === structEarningLines.length - 1;
        const earned = isLast
          ? roundDec(Math.max(0, targetStructureEarned - runningSum))
          : roundDec(fullAmt * ratio);
        runningSum = roundDec(runningSum + earned);
        earningRows.push({
          name: englishOnlyName(l.name || l.code),
          rule: ruleTextFor(l, contractMonthlyGross),
          contractAmt: fullAmt,
          earnedAmt: earned,
        });
      });
    } else if (!isOffcycleBonus && targetStructureEarned > 0) {
      earningRows.push({
        name: isFrancophone ? 'Gross pay / Salaire brut' : 'Monthly Gross Salary',
        rule: `${paidSalaryDays}/${daysBasis} d`,
        contractAmt: contractMonthlyGross || targetStructureEarned,
        earnedAmt: targetStructureEarned,
      });
    }

    // Add variable earnings (never duplicate GROSS)
    const variableCodeSeen = new Set<string>();
    for (const l of visibleSlipLines) {
      if (l.section !== 'EARNING') continue;
      const code = String(l.code || '').toUpperCase();
      if (code === 'GROSS') continue;
      const amt = roundDec(Number(l.amount || 0));
      if (amt <= 0) continue;
      variableCodeSeen.add(code);
      const label =
        code === 'SENIORITY'
          ? isFrancophone
            ? "Seniority bonus / Prime d'ancienneté"
            : 'Seniority Bonus'
          : l.name || code;
      earningRows.push({
        name: label,
        rule: code === 'OT' ? `${otHours}h OT` : code === 'SENIORITY' ? (isFrancophone ? 'Statutaire' : 'Statutory') : 'Variable',
        contractAmt: null,
        earnedAmt: amt,
        isVariable: true,
      });
    }
    if (!variableCodeSeen.has('SENIORITY') && slipSeniority > 0) {
      earningRows.push({
        name: isFrancophone ? "Seniority bonus / Prime d'ancienneté" : 'Seniority Bonus',
        rule: isFrancophone ? 'Statutaire' : 'Statutory',
        contractAmt: null,
        earnedAmt: roundDec(slipSeniority),
        isVariable: true,
      });
    }
    if (isOffcycleBonus && !variableCodeSeen.has('BONUS') && slipBonus > 0) {
      earningRows.push({
        name: `${(slip.run as any)?.runType || 'BONUS'} payout`,
        rule: 'Off-cycle',
        contractAmt: null,
        earnedAmt: roundDec(slipBonus),
        isVariable: true,
      });
    }
    if (!variableCodeSeen.has('CLAIM') && template.showClaims && slipClaims > 0) {
      earningRows.push({
        name: isFrancophone ? 'Approved reimbursements / Remboursements' : 'Approved Reimbursements',
        rule: 'Claims',
        contractAmt: null,
        earnedAmt: roundDec(slipClaims),
        isVariable: true,
      });
    }
    if (!variableCodeSeen.has('ARREARS') && slipArrears > 0) {
      earningRows.push({
        name: isFrancophone ? 'Salary revision arrears / Rappel de salaire' : 'Salary Revision Arrears',
        rule: 'Arrears',
        contractAmt: null,
        earnedAmt: roundDec(slipArrears),
        isVariable: true,
      });
    }

    // Deductions (employee) — include configured % hint when matching profile component exists
    const profileRuleByCode = new Map<string, SalaryComponentRule>();
    for (const c of rawStructureComponents) {
      profileRuleByCode.set(String(c.code || '').toUpperCase(), c);
    }
    const formatLineRate = (code: string): string => {
      const c = String(code || '').toUpperCase();
      const matched =
        profileRuleByCode.get(c) ||
        (c === 'CNPS_EE' || c === 'PVID_EE' ? profileRuleByCode.get('CM_PVID_EE') : undefined) ||
        (c === 'CNPS_ER' || c === 'PVID_ER' ? profileRuleByCode.get('CM_PVID_ER') : undefined) ||
        (c === 'CFC_EE' ? profileRuleByCode.get('CM_CFC_EE') : undefined) ||
        (c === 'CFC_ER' ? profileRuleByCode.get('CM_CFC_ER') : undefined) ||
        (c === 'FNE' ? profileRuleByCode.get('CM_FNE') : undefined) ||
        (c === 'PF' ? profileRuleByCode.get('CM_PF') : undefined) ||
        (c === 'AT' ? profileRuleByCode.get('CM_AT') : undefined);
      if (!matched) return 'Statutory';
      if (matched.calcType === 'PERCENT_OF_GROSS' || matched.calcType === 'PERCENT_OF_ANCHOR') {
        return `${matched.value}%${matched.cap ? ` (cap ${fmt(matched.cap)})` : ''}`;
      }
      if (matched.calcType === 'PERCENT_OF_COMPONENT') {
        return `${matched.value}% of ${matched.baseRef || 'Base'}`;
      }
      return 'Slab / Band';
    };

    const deductionRows = visibleSlipLines
      .filter((l) => l.section === 'DEDUCTION' && Number(l.amount || 0) > 0)
      .map((l) => ({
        name: englishOnlyName(l.name || l.code),
        rate:
          String(l.code || '').toUpperCase() === 'LOP'
            ? `${lopDays} day(s)`
            : String(l.code || '').toUpperCase() === 'EMI'
              ? 'Loan / Advance'
              : formatLineRate(l.code),
        amount: roundDec(Number(l.amount || 0)),
      }));

    const employerRows = visibleSlipLines
      .filter((l) => l.section === 'EMPLOYER_CONTRIBUTION' && Number(l.amount || 0) > 0)
      .map((l) => ({
        name: englishOnlyName(l.name || l.code),
        rate: formatLineRate(l.code),
        amount: roundDec(Number(l.amount || 0)),
      }));

    const provisionRows = visibleSlipLines
      .filter((l) => l.section === 'PROVISION' && Number(l.amount || 0) > 0)
      .map((l) => ({
        name: englishOnlyName(l.name || l.code),
        rate: 'Provision',
        amount: roundDec(Number(l.amount || 0)),
      }));

    const totalEarnings = roundDec(earningRows.reduce((s, r) => s + r.earnedAmt, 0));
    const totalContractEarnings = roundDec(
      earningRows.filter((r) => !r.isVariable && r.contractAmt !== null).reduce((s, r) => s + Number(r.contractAmt || 0), 0)
    );
    const totalDeductions = roundDec(deductionRows.reduce((s, r) => s + r.amount, 0));
    const totalEmployer = roundDec(employerRows.reduce((s, r) => s + r.amount, 0));
    const totalProvision = roundDec(provisionRows.reduce((s, r) => s + r.amount, 0));
    const netPay = roundDec(Number(slip.netPay || 0));
    const insuranceAmt = roundDec(Number(eng.insurance || 0));
    const totalCostToCompany = roundDec(
      eng.payrollCost && Number(eng.payrollCost) > 0
        ? Number(eng.payrollCost)
        : totalEarnings + totalEmployer + totalProvision + insuranceAmt
    );
    const clientMargin = roundDec(Number(eng.margin || 0));
    const clientVat = roundDec(Number(eng.vat || 0));
    const clientTotalPayable = roundDec(Number(eng.totalPayable || eng.clientDue || 0));

    // Amount in English words helper
    const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
      'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    const chunkWords = (n: number): string => {
      if (n < 20) return ones[n];
      if (n < 100) return `${tens[Math.floor(n / 10)]}${n % 10 ? '-' + ones[n % 10] : ''}`;
      return `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ' ' + chunkWords(n % 100) : ''}`;
    };
    const toWords = (val: number): string => {
      let n = Math.round(Math.abs(val || 0));
      if (n === 0) return 'Zero';
      const scales = ['', 'Thousand', 'Million', 'Billion'];
      const parts: string[] = [];
      let idx = 0;
      while (n > 0) {
        const chunk = n % 1000;
        if (chunk > 0) parts.unshift(`${chunkWords(chunk)}${scales[idx] ? ' ' + scales[idx] : ''}`);
        n = Math.floor(n / 1000);
        idx++;
      }
      return (val < 0 ? 'Minus ' : '') + parts.join(' ');
    };
    const wordsCurrency =
      currencyCode === 'XAF'
        ? 'CFA Francs (XAF)'
        : currencyCode === 'INR'
          ? 'Indian Rupees'
          : currencyCode === 'USD'
            ? 'US Dollars'
            : currencyCode === 'AED'
              ? 'UAE Dirhams'
              : currencyCode === 'SGD'
                ? 'Singapore Dollars'
                : currencyCode;

    const monthLabel = new Date(Date.UTC(pYear, pMonth - 1, 1)).toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
    const docTitle = isFrancophone ? `Bulletin de paie / Payslip — ${slip.period}` : `Payslip — ${slip.period}`;
    const layoutClass = template.layout === 'COMPACT' ? 'compact' : template.layout === 'DETAILED' ? 'detailed' : 'standard';

    const remarksArr = [...leaveNotes];
    if (slip.onHold) remarksArr.push(`ON HOLD${slip.holdReason ? `: ${slip.holdReason}` : ''}`);
    if (Number(slip.emiDeduction || 0) > 0) remarksArr.push('Loan / Advance EMI deducted');
    if (lopDays > 0) remarksArr.push(`${lopDays} unpaid day(s) applied`);
    const remarksText = remarksArr.join(' · ');

    const html = `<!DOCTYPE html>
<html lang="${isFrancophone ? 'fr' : 'en'}"><head><meta charset="utf-8"/>
<title>${esc(docTitle)} — ${esc(emp.firstName)} ${esc(emp.lastName)}</title>
<style>
*{box-sizing:border-box}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;margin:0;padding:24px;background:#eef2f7;font-size:12px;line-height:1.45}
.toolbar{max-width:860px;margin:0 auto 12px;display:flex;justify-content:space-between;align-items:center}
.toolbar-info{color:#475569;font-size:12px}
.btn-print{background:#0f4c5c;color:#fff;border:none;border-radius:8px;padding:8px 16px;font-size:12px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:6px}
.btn-print:hover{background:#0b3a46}
.card{max-width:860px;margin:0 auto;background:#fff;border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;box-shadow:0 6px 24px rgba(15,23,42,.06)}
.banner{background:linear-gradient(135deg,#0f4c5c 0%,#134e4a 100%);color:#fff;padding:20px 26px;display:flex;justify-content:space-between;align-items:center;gap:16px}
.brand{display:flex;align-items:center;gap:12px}
.brand img{max-height:42px;border-radius:6px;background:#fff;padding:2px}
.logo{font-size:19px;font-weight:700;letter-spacing:-.01em}
.sub-brand{font-size:11px;opacity:.85;margin-top:2px}
.period-box{text-align:right}
.period-title{font-size:15px;font-weight:700;letter-spacing:.01em}
.period-meta{font-size:11px;opacity:.88;margin-top:3px}
.hold-pill{display:inline-block;background:#dc2626;color:#fff;font-size:10px;font-weight:700;padding:2px 8px;border-radius:999px;margin-top:4px}
.body{padding:20px 26px 24px}
.info-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px 18px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px 14px;margin-bottom:14px}
.info-item label{display:block;font-size:10px;text-transform:uppercase;letter-spacing:.04em;color:#64748b;font-weight:600;margin-bottom:1px}
.info-item span{font-size:12px;font-weight:600;color:#0f172a;word-break:break-word}
.days-strip{display:grid;grid-template-columns:repeat(10,minmax(0,1fr));border:1px solid #cbd5e1;border-radius:8px;overflow:hidden;margin-bottom:16px;text-align:center}
.day-cell{padding:7px 4px;border-right:1px solid #e2e8f0;background:#fff}
.day-cell:last-child{border-right:none}
.day-cell .k{font-size:9px;text-transform:uppercase;color:#64748b;font-weight:600}
.day-cell .v{font-size:13px;font-weight:700;color:#0f172a;margin-top:2px;font-variant-numeric:tabular-nums}
.day-cell.hi{background:#ecfdf5}
.day-cell.hi .v{color:#047857}
.day-cell.warn{background:#fef2f2}
.day-cell.warn .v{color:#b91c1c}
.section-bar{display:flex;justify-content:space-between;align-items:center;padding:6px 10px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;border-radius:6px 6px 0 0;margin-top:14px}
.sec-earn{background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0;border-bottom:none}
.sec-ded{background:#fef2f2;color:#991b1b;border:1px solid #fecaca;border-bottom:none}
.sec-er{background:#eff6ff;color:#1e40af;border:1px solid #bfdbfe;border-bottom:none}
table{width:100%;border-collapse:collapse;border:1px solid #cbd5e1;font-size:11.5px}
th{background:#f1f5f9;color:#334155;font-size:10px;text-transform:uppercase;letter-spacing:.03em;padding:7px 10px;border-bottom:1px solid #cbd5e1;text-align:left}
td{padding:6.5px 10px;border-bottom:1px solid #e2e8f0;vertical-align:middle}
tr:last-child td{border-bottom:none}
th.num,td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.rule-tag{font-size:10.5px;color:#475569;background:#f1f5f9;padding:2px 6px;border-radius:4px;white-space:nowrap}
.var-row td{background:#fafaf9}
.subtotal td{background:#f8fafc;font-weight:700;border-top:1.5px solid #94a3b8;color:#0f172a}
.cols-2{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:2px}
.net-panel{margin-top:16px;background:linear-gradient(135deg,#ecfdf5 0%,#f0fdf4 100%);border:1.5px solid #10b981;border-radius:10px;padding:14px 18px;display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap}
.net-label{font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:#065f46;font-weight:700}
.net-amount{font-size:22px;font-weight:800;color:#047857;font-variant-numeric:tabular-nums;margin-top:2px}
.net-words{font-size:11px;color:#065f46;margin-top:3px}
.cost-box{text-align:right;font-size:11px;color:#334155}
.cost-box strong{color:#0f172a;font-variant-numeric:tabular-nums}
.cost-big{font-size:14px;font-weight:700;color:#0f4c5c}
.remarks{margin-top:12px;font-size:11px;color:#334155;background:#f8fafc;border-left:3px solid #0f4c5c;padding:7px 10px;border-radius:0 6px 6px 0}
.notice{background:#fffbeb;border:1px solid #f59e0b;color:#92400e;padding:8px 12px;border-radius:8px;font-size:11px;margin-top:12px}
.sigs{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:28px;padding-top:10px}
.sig-line{border-top:1px solid #94a3b8;padding-top:6px;font-size:10.5px;color:#475569;display:flex;justify-content:space-between}
.footer{margin-top:16px;padding-top:10px;border-top:1px dashed #cbd5e1;font-size:10.5px;color:#64748b;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px}
.compact .body{padding:14px 18px}.compact td,.compact th{padding:5px 7px}
@media print{
  body{background:#fff;padding:0}
  .toolbar{display:none!important}
  .card{box-shadow:none;border:none;border-radius:0;max-width:none}
  @page{size:A4 portrait;margin:10mm}
}
@media (max-width:720px){
  .info-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .days-strip{grid-template-columns:repeat(4,minmax(0,1fr))}
  .cols-2{grid-template-columns:1fr}
}
</style></head><body>
<div class="toolbar">
  <div class="toolbar-info"><strong>${esc(emp.firstName)} ${esc(emp.lastName)}</strong> (${esc(emp.employeeId)}) · ${esc(structureName)}</div>
  <button class="btn-print" onclick="window.print()">&#128424; ${isFrancophone ? 'Imprimer / Save PDF' : 'Print / Save PDF'}</button>
</div>

<div class="card ${layoutClass}">
  <div class="banner">
    <div class="brand">
      ${template.logoUrl ? `<img src="${esc(template.logoUrl)}" alt="logo"/>` : ''}
      <div>
        <div class="logo">${esc(companyName)}</div>
        <div class="sub-brand">${esc(pack.name)} · ${esc(currencyCode)} · ${esc(structureName)}</div>
      </div>
    </div>
    <div class="period-box">
      <div class="period-title">${isFrancophone ? 'BULLETIN DE PAIE / PAYSLIP' : 'PAYSLIP'}</div>
      <div class="period-meta">${esc(monthLabel)} (${esc(slip.period)}) · ${esc(slip.run?.code || '')} · ${esc(slip.run?.runType || 'REGULAR')}</div>
      ${slip.onHold ? `<div class="hold-pill">ON HOLD${slip.holdReason ? `: ${esc(slip.holdReason)}` : ''}</div>` : ''}
    </div>
  </div>

  <div class="body">
    <div class="info-grid">
      <div class="info-item"><label>${isFrancophone ? 'Nom / Employee Name' : 'Employee Name'}</label><span>${esc(emp.firstName)} ${esc(emp.lastName)}</span></div>
      <div class="info-item"><label>${isFrancophone ? 'Matricule / Employee ID' : 'Employee ID'}</label><span>${esc(emp.employeeId)}</span></div>
      <div class="info-item"><label>${isFrancophone ? 'Poste / Designation' : 'Designation'}</label><span>${esc(emp.designation || '—')}</span></div>

      <div class="info-item"><label>${isFrancophone ? 'Département / Department' : 'Department'}</label><span>${esc(emp.department || '—')}</span></div>
      <div class="info-item"><label>${isFrancophone ? 'Site / Location' : 'Location'}</label><span>${esc(locationName)}</span></div>
      <div class="info-item"><label>${isFrancophone ? "Date d'embauche / DOJ" : 'Date of Joining'}</label><span>${esc(joiningDate)}</span></div>

      <div class="info-item"><label>${isFrancophone ? 'Structure salariale / Template' : 'Salary Structure'}</label><span>${esc(structureName)}</span></div>
      <div class="info-item"><label>${isFrancophone ? 'Nationalité / Nationality' : 'Nationality'}</label><span>${esc(nationality)}</span></div>
      <div class="info-item"><label>${isFrancophone ? 'Régime fiscal / Tax Regime' : 'Tax Regime'}</label><span>${esc(slip.taxRegime || '—')}</span></div>

      ${isIndia
        ? `<div class="info-item"><label>PAN</label><span>${esc(pan)}</span></div>
           <div class="info-item"><label>UAN / PF No.</label><span>${esc(profile?.uan || '—')}</span></div>
           <div class="info-item"><label>Bank / Account</label><span>${esc(bankName)}${bankAccount !== '—' ? ` · ${esc(bankAccount)}` : ''}</span></div>`
        : `<div class="info-item"><label>${isFrancophone ? 'N° NIU / Tax ID' : 'Tax ID'}</label><span>${esc(niuNum)}</span></div>
           <div class="info-item"><label>${isFrancophone ? 'N° CNPS / Social ID' : 'Social Security ID'}</label><span>${esc(cnpsNum)}</span></div>
           <div class="info-item"><label>${isFrancophone ? 'Banque / RIB / Account' : 'Bank / Account'}</label><span>${esc(bankName)}${bankAccount !== '—' ? ` · ${esc(bankAccount)}` : ''}</span></div>`}
    </div>

    <div class="days-strip">
      <div class="day-cell"><div class="k">${isFrancophone ? 'Jours / Mois' : 'Days in Mo.'}</div><div class="v">${calDays}</div></div>
      <div class="day-cell"><div class="k">${isFrancophone ? 'Ouvrés' : 'Working'}</div><div class="v">${workingDaysCount}</div></div>
      <div class="day-cell hi"><div class="k">${isFrancophone ? 'Présent' : 'Present'}</div><div class="v">${presentDays}</div></div>
      <div class="day-cell ${lateDays > 0 ? 'warn' : ''}"><div class="k">${isFrancophone ? 'Retards' : 'Late Marks'}</div><div class="v">${lateDays}</div></div>
      <div class="day-cell"><div class="k">${isFrancophone ? 'Demi-j.' : 'Half-day'}</div><div class="v">${halfDays}</div></div>
      <div class="day-cell"><div class="k">${isFrancophone ? 'Congés' : 'Leaves'}</div><div class="v">${annualLeaveDays}</div></div>
      <div class="day-cell ${absentDays > 0 ? 'warn' : ''}"><div class="k">${isFrancophone ? 'Absent' : 'Absent'}</div><div class="v">${absentDays}</div></div>
      <div class="day-cell"><div class="k">${isFrancophone ? 'Fériés' : 'Holidays'}</div><div class="v">${holidayKeys.size}</div></div>
      <div class="day-cell ${lopDays > 0 ? 'warn' : ''}"><div class="k">${isFrancophone ? 'Sans solde' : 'Unpaid'}</div><div class="v">${lopDays}</div></div>
      <div class="day-cell"><div class="k">OT Hrs</div><div class="v">${otHours}</div></div>
    </div>

    <div class="section-bar sec-earn">
      <span>1. ${isFrancophone ? 'GAINS & STRUCTURE SALARIALE / EARNINGS & SALARY STRUCTURE' : 'EARNINGS & SALARY STRUCTURE BREAKDOWN'}</span>
      <span>${esc(currencyLabel)}</span>
    </div>
    <table>
      <thead>
        <tr>
          <th style="width:42%">${isFrancophone ? 'Rubrique / Component' : 'Component'}</th>
          <th style="width:24%">${isFrancophone ? 'Base / Rule' : 'Structure Rule / Basis'}</th>
          <th class="num" style="width:17%">${isFrancophone ? 'Contrat / Contract' : 'Monthly Contract'}</th>
          <th class="num" style="width:17%">${isFrancophone ? 'Acquis / Earned' : 'Earned Amount'}</th>
        </tr>
      </thead>
      <tbody>
        ${earningRows.length > 0
          ? earningRows
              .map(
                (r) => `<tr class="${r.isVariable ? 'var-row' : ''}">
                  <td><strong>${esc(r.name)}</strong></td>
                  <td><span class="rule-tag">${esc(r.rule)}</span></td>
                  <td class="num">${r.contractAmt !== null ? esc(fmt(r.contractAmt)) : '—'}</td>
                  <td class="num"><strong>${esc(fmt(r.earnedAmt))}</strong></td>
                </tr>`
              )
              .join('')
          : `<tr><td colspan="4" style="text-align:center;color:#64748b">No earning components recorded</td></tr>`}
        <tr class="subtotal">
          <td colspan="2">${isFrancophone ? 'Total Salaire Brut Mensuel / Total Monthly Gross' : 'Total Monthly Gross Earnings'}</td>
          <td class="num">${totalContractEarnings > 0 ? esc(fmt(totalContractEarnings)) : '—'}</td>
          <td class="num">${esc(fmt(totalEarnings))}</td>
        </tr>
      </tbody>
    </table>

    <div class="cols-2">
      <div>
        <div class="section-bar sec-ded">
          <span>2. ${isFrancophone ? 'RETENUES SALARIALES / DEDUCTIONS' : 'EMPLOYEE DEDUCTIONS'}</span>
          <span>EE</span>
        </div>
        <table>
          <thead>
            <tr>
              <th>${isFrancophone ? 'Retenue / Deduction' : 'Deduction'}</th>
              <th>${isFrancophone ? 'Taux' : 'Rate'}</th>
              <th class="num">${isFrancophone ? 'Montant' : 'Amount'}</th>
            </tr>
          </thead>
          <tbody>
            ${deductionRows.length > 0
              ? deductionRows
                  .map(
                    (r) => `<tr>
                      <td>${esc(r.name)}</td>
                      <td><span class="rule-tag">${esc(r.rate)}</span></td>
                      <td class="num">${esc(fmt(r.amount))}</td>
                    </tr>`
                  )
                  .join('')
              : `<tr><td colspan="3" style="text-align:center;color:#64748b">${isFrancophone ? 'Aucune retenue' : 'No deductions'}</td></tr>`}
            <tr class="subtotal">
              <td colspan="2">${isFrancophone ? 'Total Retenues / Deductions' : 'Total Deductions'}</td>
              <td class="num">${esc(fmt(totalDeductions))}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div>
        <div class="section-bar sec-er">
          <span>3. ${isFrancophone ? 'CHARGES PATRONALES / EMPLOYER' : 'EMPLOYER CONTRIBUTIONS'}</span>
          <span>ER</span>
        </div>
        <table>
          <thead>
            <tr>
              <th>${isFrancophone ? 'Charge / Contribution' : 'Contribution'}</th>
              <th>${isFrancophone ? 'Taux' : 'Rate'}</th>
              <th class="num">${isFrancophone ? 'Montant' : 'Amount'}</th>
            </tr>
          </thead>
          <tbody>
            ${employerRows.length > 0
              ? employerRows
                  .map(
                    (r) => `<tr>
                      <td>${esc(r.name)}</td>
                      <td><span class="rule-tag">${esc(r.rate)}</span></td>
                      <td class="num">${esc(fmt(r.amount))}</td>
                    </tr>`
                  )
                  .join('')
              : `<tr><td colspan="3" style="text-align:center;color:#64748b">${isFrancophone ? 'Aucune charge employeur' : 'None'}</td></tr>`}
            ${provisionRows
              .map(
                (r) => `<tr class="var-row">
                  <td>${esc(r.name)}</td>
                  <td><span class="rule-tag">${esc(r.rate)}</span></td>
                  <td class="num">${esc(fmt(r.amount))}</td>
                </tr>`
              )
              .join('')}
            <tr class="subtotal">
              <td colspan="2">${isFrancophone ? 'Total Charges Patronales' : 'Total Employer Cost'}</td>
              <td class="num">${esc(fmt(totalEmployer + totalProvision))}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="net-panel">
      <div>
        <div class="net-label">${isFrancophone ? 'Net à payer mensuel / Monthly Net Pay' : 'Monthly Net Take-Home Pay'}</div>
        <div class="net-amount">${esc(fmt(netPay))}</div>
        <div class="net-words"><em>${esc(toWords(netPay))} ${esc(wordsCurrency)} only</em></div>
      </div>
      <div class="cost-box">
        <div>${isFrancophone ? 'Brut Mensuel / Monthly Gross' : 'Monthly Gross'}: <strong>${esc(fmt(totalEarnings))}</strong></div>
        <div>${isFrancophone ? 'Retenues / Employee Deductions' : 'Employee Deductions'}: <strong>− ${esc(fmt(totalDeductions))}</strong></div>
        <div>${isFrancophone ? 'Charges Patronales / Employer' : 'Employer Contributions'}: <strong>+ ${esc(fmt(totalEmployer + totalProvision))}</strong></div>
        <div class="cost-big" style="margin-top:4px">${isFrancophone ? 'Coût Mensuel Total / Monthly Total Cost' : 'Total Monthly Payroll Cost'}: ${esc(fmt(totalCostToCompany))}</div>
        ${clientTotalPayable > 0 && (clientMargin > 0 || clientVat > 0)
          ? `<div style="margin-top:2px;color:#0f4c5c">${isFrancophone ? 'Total Mensuel Client' : 'Monthly Client Total Due'}: <strong>${esc(fmt(clientTotalPayable))}</strong></div>`
          : ''}
      </div>
    </div>

    ${remarksText ? `<div class="remarks"><strong>${isFrancophone ? 'Remarques / Remarks' : 'Remarks'}:</strong> ${esc(remarksText)}</div>` : ''}

    <div class="notice">${esc(passwordHint)}${isIndia ? '<br/>Protected download: use this password when opening the payslip package.' : ''}</div>

    <div class="sigs">
      <div class="sig-line"><span>${isFrancophone ? 'Signature Employeur / Employer' : 'Authorized Signatory (Employer)'}</span><span>${esc(slip.period)}</span></div>
      <div class="sig-line"><span>${isFrancophone ? 'Signature Employé / Employee' : 'Employee Signature'}</span><span>${esc(emp.employeeId)}</span></div>
    </div>

    <div class="footer">
      <span>${esc(template.footerNote || 'This is a computer-generated payslip.')}</span>
      <span>${esc(slip.run?.code || '')} · ${esc(slip.run?.status || '')}</span>
    </div>
  </div>
</div></body></html>`;

    await prisma.payrollPayslip.update({
      where: { id: slip.id },
      data: { payslipHtml: html },
    });

    return {
      payslipId: slip.id,
      passwordHint,
      passwordExample: `${String(pan === '—' ? 'XXXXX0000X' : pan).slice(0, 5)}${dob.slice(6, 8)}${dob.slice(4, 6)}${dob.slice(0, 4)}`,
      html,
      employeeEmail: emp.email,
      employeeName: `${emp.firstName || ''} ${emp.lastName || ''}`.trim(),
      employeeCode: emp.employeeId || '',
      period: slip.period,
      monthlyGross: totalEarnings,
      netPay,
      currencyCode,
    };
  }

  static async generateAllPayslipsForRun(tenantId: string, runId: string) {
    const run = await prisma.payrollRun.findFirst({
      where: { id: runId, tenantId },
      include: { payslips: { orderBy: { createdAt: 'asc' } } },
    });
    if (!run) throw new Error('Payroll run not found');

    let generated = 0;
    const errors: Array<{ payslipId: string; message: string }> = [];
    for (const slip of run.payslips) {
      try {
        await this.generatePayslipHtml(tenantId, slip.id);
        generated++;
      } catch (e: any) {
        errors.push({ payslipId: slip.id, message: e?.message || 'Failed to generate' });
      }
    }
    const summary = { ...((run.summary as Record<string, any>) || {}), payslipsGenerated: generated, payslipsReady: generated === run.payslips.length };
    await prisma.payrollRun.update({ where: { id: run.id }, data: { summary } });
    return { runId: run.id, total: run.payslips.length, generated, errors };
  }

  static async getCombinedPayslipsHtml(tenantId: string, runId: string) {
    const run = await prisma.payrollRun.findFirst({
      where: { id: runId, tenantId },
      include: {
        payslips: {
          where: { onHold: false },
          orderBy: { createdAt: 'asc' },
          include: { employee: { select: { firstName: true, lastName: true, employeeId: true } } },
        },
      },
    });
    if (!run) throw new Error('Payroll run not found');

    let headStyles = '';
    const pages: string[] = [];
    for (const slip of run.payslips) {
      const gen = await this.generatePayslipHtml(tenantId, slip.id);
      const rawHtml = String(gen.html || '');
      if (!headStyles) {
        const styleMatch = rawHtml.match(/<style[^>]*>([\s\S]*?)<\/style>/i);
        if (styleMatch) headStyles = styleMatch[1];
      }
      const bodyMatch = rawHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
      const inner = bodyMatch ? bodyMatch[1] : rawHtml;
      pages.push(`<section class="slip-page">${inner}</section>`);
    }

    const combined = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Payslips — ${run.code} (${run.period})</title><style>${headStyles}
      body { margin: 0; background: #f1f5f9; }
      .bulk-bar { position: sticky; top: 0; z-index: 50; background: #0f172a; color: #fff; padding: 10px 20px; display: flex; align-items: center; justify-content: space-between; font-family: system-ui, sans-serif; font-size: 13px; }
      .bulk-bar button { background: #10b981; color: #fff; border: 0; padding: 7px 14px; border-radius: 6px; font-weight: 700; cursor: pointer; }
      .slip-page { padding: 18px 0; page-break-after: always; break-after: page; }
      .slip-page:last-child { page-break-after: auto; break-after: auto; }
      @media print {
        body { background: #fff; }
        .bulk-bar { display: none !important; }
        .slip-page { padding: 0; margin: 0; }
      }
    </style></head><body>
      <div class="bulk-bar">
        <span><strong>${run.code}</strong> · ${run.period} · ${pages.length} payslip(s) ready</span>
        <button onclick="window.print()">Print / Save All as PDF</button>
      </div>
      ${pages.join('\n')}
    </body></html>`;

    return { runId: run.id, code: run.code, period: run.period, count: pages.length, html: combined };
  }

  static async emailPayslip(tenantId: string, payslipId: string) {
    const gen = await this.generatePayslipHtml(tenantId, payslipId);
    // Persist emailedAt; actual Resend send is best-effort if configured
    await prisma.payrollPayslip.update({
      where: { id: payslipId },
      data: { emailedAt: new Date() },
    });
    await audit(tenantId, 'EMAIL_PAYSLIP', {
      entityId: payslipId,
      detail: { to: gen.employeeEmail, passwordHint: gen.passwordHint },
    });
    return {
      ...gen,
      emailed: true,
      note: 'Payslip marked emailed. Configure Resend for live delivery; password = PAN+DOB as hinted.',
    };
  }

  // ─── PAY-18 Bank batch files ────────────────────────────────────────

  static async generateBankFile(tenantId: string, runId: string, bank: 'HDFC' | 'ICICI' | 'SBI' | 'AXIS' = 'HDFC') {
    const run = await prisma.payrollRun.findFirst({
      where: { id: runId, tenantId },
      include: {
        payslips: {
          where: { onHold: false },
          include: {
            employee: { select: { firstName: true, lastName: true, employeeId: true, email: true } },
          },
        },
      },
    });
    if (!run) throw new Error('Run not found');

    const profiles = await prisma.employeePayrollProfile.findMany({ where: { tenantId } });
    const byEmp = new Map(profiles.map((p) => [p.employeeId, p]));

    const rows: string[] = [];
    if (bank === 'HDFC') {
      rows.push('Transaction Type,Beneficiary Code,Beneficiary Account Number,Instrument Amount,Beneficiary Name,IFSC,Email,Remarks');
      for (const s of run.payslips) {
        const p = byEmp.get(s.employeeId);
        if (!p?.bankAccount) continue;
        rows.push(
          [
            'N',
            s.employee.employeeId,
            p.bankAccount,
            s.netPay.toFixed(2),
            `"${s.employee.firstName} ${s.employee.lastName}"`,
            p.ifsc || '',
            s.employee.email,
            `Salary ${run.period}`,
          ].join(',')
        );
      }
    } else if (bank === 'ICICI') {
      rows.push('Payment Type,Account Number,Amount,IFSC,Beneficiary Name,Narration');
      for (const s of run.payslips) {
        const p = byEmp.get(s.employeeId);
        if (!p?.bankAccount) continue;
        rows.push(
          ['NEFT', p.bankAccount, s.netPay.toFixed(2), p.ifsc || '', `${s.employee.firstName} ${s.employee.lastName}`, `SAL-${run.period}`].join(',')
        );
      }
    } else if (bank === 'SBI') {
      rows.push('Account Number|IFSC|Amount|Name|Remark');
      for (const s of run.payslips) {
        const p = byEmp.get(s.employeeId);
        if (!p?.bankAccount) continue;
        rows.push([p.bankAccount, p.ifsc || '', s.netPay.toFixed(2), `${s.employee.firstName} ${s.employee.lastName}`, `SAL ${run.period}`].join('|'));
      }
    } else {
      // AXIS
      rows.push('Debit Account,Beneficiary Account,IFSC,Amount,Beneficiary Name,Payment Details');
      for (const s of run.payslips) {
        const p = byEmp.get(s.employeeId);
        if (!p?.bankAccount) continue;
        rows.push(['CORPORATE', p.bankAccount, p.ifsc || '', s.netPay.toFixed(2), `${s.employee.firstName} ${s.employee.lastName}`, `Salary ${run.period}`].join(','));
      }
    }

    const content = rows.join('\n');
    const held = run.heldEmployeeIds?.length || 0;
    await audit(tenantId, 'EXPORT_BANK', {
      period: run.period,
      entityId: runId,
      detail: { bank, rows: rows.length - 1, heldExcluded: held },
    });
    return {
      bank,
      filename: `${bank}_salary_${run.period}_${run.code}.csv`,
      content,
      mime: 'text/csv',
      employeeCount: rows.length - 1,
      heldExcluded: held,
      note: 'Employees on salary hold are excluded from the bank file.',
    };
  }

  // ─── PAY-19 PF ECR ──────────────────────────────────────────────────

  static async generatePfEcr(tenantId: string, runId: string) {
    const run = await prisma.payrollRun.findFirst({
      where: { id: runId, tenantId },
      include: {
        payslips: { include: { employee: { select: { firstName: true, lastName: true, employeeId: true } } } },
      },
    });
    if (!run) throw new Error('Run not found');
    const profiles = await prisma.employeePayrollProfile.findMany({ where: { tenantId } });
    const byEmp = new Map(profiles.map((p) => [p.employeeId, p]));

    // EPFO ECR-style pipe-delimited (simplified TRRN upload row set)
    const lines: string[] = [];
    for (const s of run.payslips) {
      if (s.onHold) continue;
      const p = byEmp.get(s.employeeId);
      const uan = p?.uan || '000000000000';
      const basic = round2(s.monthlyGross * 0.4);
      const ee = pfEmployeeShare(basic);
      const er = pfEmployerShare(basic);
      const eps = round2(Math.min(basic, 15000) * 0.0833);
      const erf = round2(er - eps);
      lines.push(
        [
          uan,
          `${s.employee.firstName} ${s.employee.lastName}`.toUpperCase(),
          Math.round(Math.min(basic, 15000)),
          Math.round(Math.min(basic, 15000)),
          Math.round(Math.min(basic, 15000)),
          Math.round(ee),
          Math.round(eps),
          Math.round(erf),
          0,
          0,
          'A', // present days proxy
        ].join('#~#')
      );
    }
    const content = lines.join('\n');
    await audit(tenantId, 'EXPORT_PF_ECR', { period: run.period, entityId: runId, detail: { rows: lines.length } });
    return {
      filename: `PF_ECR_${run.period}.txt`,
      content,
      mime: 'text/plain',
      rows: lines.length,
      note: 'Pipe/#~# delimited ECR-style file for EPFO validator demo.',
    };
  }

  // ─── PAY-20 ESIC ────────────────────────────────────────────────────

  static async generateEsicFile(tenantId: string, runId: string) {
    const run = await prisma.payrollRun.findFirst({
      where: { id: runId, tenantId },
      include: {
        payslips: { include: { employee: { select: { firstName: true, lastName: true, employeeId: true } } } },
      },
    });
    if (!run) throw new Error('Run not found');
    const profiles = await prisma.employeePayrollProfile.findMany({ where: { tenantId } });
    const byEmp = new Map(profiles.map((p) => [p.employeeId, p]));

    const rows = ['IP Number,Name,Days,Wages,Employee Contribution,Employer Contribution'];
    for (const s of run.payslips) {
      if (s.onHold) continue;
      const ee = esicEmployeeShare(s.monthlyGross);
      const er = esicEmployerShare(s.monthlyGross);
      if (ee === 0 && er === 0) continue;
      const p = byEmp.get(s.employeeId);
      rows.push(
        [
          p?.esicNumber || `ESIC${s.employee.employeeId}`,
          `${s.employee.firstName} ${s.employee.lastName}`,
          26,
          s.monthlyGross.toFixed(2),
          ee.toFixed(2),
          er.toFixed(2),
        ].join(',')
      );
    }
    const content = rows.join('\n');
    await audit(tenantId, 'EXPORT_ESIC', { period: run.period, entityId: runId, detail: { rows: rows.length - 1 } });
    return {
      filename: `ESIC_${run.period}.csv`,
      content,
      mime: 'text/csv',
      rows: rows.length - 1,
    };
  }

  // ─── PAY-21 Tally journal ───────────────────────────────────────────

  static async generateTallyExport(tenantId: string, runId: string) {
    const run = await prisma.payrollRun.findFirst({ where: { id: runId, tenantId } });
    if (!run) throw new Error('Run not found');
    const summary: any = run.summary || {};
    const date = `${run.period}-28`;
    const xml = `<?xml version="1.0"?>
<ENVELOPE>
 <HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>
 <BODY>
  <IMPORTDATA>
   <REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME></REQUESTDESC>
   <REQUESTDATA>
    <TALLYMESSAGE>
     <VOUCHER VCHTYPE="Journal" ACTION="Create">
      <DATE>${date.replace(/-/g, '')}</DATE>
      <NARRATION>Payroll ${run.code} ${run.period}</NARRATION>
      <ALLLEDGERENTRIES.LIST>
       <LEDGERNAME>Salary Expense</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
       <AMOUNT>-${run.totalGross.toFixed(2)}</AMOUNT>
      </ALLLEDGERENTRIES.LIST>
      <ALLLEDGERENTRIES.LIST>
       <LEDGERNAME>Salary Payable</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
       <AMOUNT>${run.totalNet.toFixed(2)}</AMOUNT>
      </ALLLEDGERENTRIES.LIST>
      <ALLLEDGERENTRIES.LIST>
       <LEDGERNAME>TDS Payable</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
       <AMOUNT>${Number(summary.tdsTotal || 0).toFixed(2)}</AMOUNT>
      </ALLLEDGERENTRIES.LIST>
      <ALLLEDGERENTRIES.LIST>
       <LEDGERNAME>PT Payable</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
       <AMOUNT>${Number(summary.ptTotal || 0).toFixed(2)}</AMOUNT>
      </ALLLEDGERENTRIES.LIST>
     </VOUCHER>
    </TALLYMESSAGE>
   </REQUESTDATA>
  </IMPORTDATA>
 </BODY>
</ENVELOPE>`;
    await audit(tenantId, 'EXPORT_TALLY', { period: run.period, entityId: runId });
    return { filename: `Tally_Payroll_${run.period}.xml`, content: xml, mime: 'application/xml' };
  }

  // ─── PAY-22 Form 16 / 24Q / 12BA ─────────────────────────────────────

  static async generateYearEndForms(tenantId: string, financialYear: string) {
    // FY2026-27 → periods 2026-04 .. 2027-03
    const m = financialYear.match(/FY(\d{4})-(\d{2})/i);
    if (!m) throw new Error('financialYear must look like FY2026-27');
    const startY = Number(m[1]);
    const endY = startY + 1;
    const periods: string[] = [];
    for (let mo = 4; mo <= 12; mo++) periods.push(`${startY}-${String(mo).padStart(2, '0')}`);
    for (let mo = 1; mo <= 3; mo++) periods.push(`${endY}-${String(mo).padStart(2, '0')}`);

    const slips = await prisma.payrollPayslip.findMany({
      where: { tenantId, period: { in: periods }, onHold: false },
      include: { employee: { select: { id: true, firstName: true, lastName: true, employeeId: true, email: true } } },
    });

    const byEmp = new Map<string, any>();
    for (const s of slips) {
      const cur = byEmp.get(s.employeeId) || {
        employeeId: s.employeeId,
        code: s.employee.employeeId,
        name: `${s.employee.firstName} ${s.employee.lastName}`,
        email: s.employee.email,
        gross: 0,
        tds: 0,
        months: 0,
      };
      cur.gross += s.monthlyGross;
      cur.tds += s.tds;
      cur.months += 1;
      byEmp.set(s.employeeId, cur);
    }

    const employees = [...byEmp.values()].slice(0, 20);
    const form16 = employees.map((e) => ({
      partA: {
        employerTan: 'AHMH12345A',
        employee: e.name,
        employeeCode: e.code,
        financialYear,
        taxDeducted: round2(e.tds),
      },
      partB: {
        grossSalary: round2(e.gross),
        standardDeduction: 75000,
        taxableIncome: round2(Math.max(0, e.gross - 75000)),
        taxOnIncome: round2(e.tds),
      },
    }));

    const form24Q = {
      financialYear,
      quarterSummary: [
        { quarter: 'Q1', periods: periods.slice(0, 3) },
        { quarter: 'Q2', periods: periods.slice(3, 6) },
        { quarter: 'Q3', periods: periods.slice(6, 9) },
        { quarter: 'Q4', periods: periods.slice(9, 12) },
      ],
      deductees: employees.map((e) => ({
        name: e.name,
        pan: 'XXXXX0000X',
        taxDeducted: round2(e.tds),
        salaryPaid: round2(e.gross),
      })),
    };

    const form12BA = employees.map((e) => ({
      employee: e.name,
      perquisites: [],
      totalPerquisites: 0,
      note: 'No perquisites reported in demo payroll',
    }));

    await audit(tenantId, 'EXPORT_YEAR_END', {
      detail: { financialYear, employees: employees.length },
    });

    return {
      financialYear,
      employeeCount: employees.length,
      form16,
      form24Q,
      form12BA,
      note: 'Demo certificates from run data — CA review recommended before filing.',
    };
  }

  // ─── PAY-23 Gratuity + leave encashment ─────────────────────────────

  static async computeExitBenefits(
    tenantId: string,
    employeeId: string,
    opts?: { lastWorkingDay?: string; leaveEncashDays?: number }
  ) {
    const emp = await prisma.employee.findFirst({
      where: { id: employeeId, tenantId },
      include: { compensation: true, payrollProfile: true },
    });
    if (!emp) throw new Error('Employee not found');
    const countryCode = normalizeCountryCode((emp.payrollProfile as any)?.countryCode || 'IN');
    const pack = getCountryPack(countryCode);
    const lwd = opts?.lastWorkingDay ? new Date(opts.lastWorkingDay) : new Date();
    const years = Math.max(0, (lwd.getTime() - emp.joiningDate.getTime()) / (365.25 * 24 * 3600 * 1000));
    const monthlyGross = round2((emp.compensation?.anchorValue || 600000) / 12);
    const lastBasic = round2(monthlyGross * pack.params.basicPercentOfGross);
    const exit = computeCountryExitBenefit({
      countryCode,
      lastBasicMonthly: lastBasic,
      yearsOfService: years,
    });
    const perDay = round2(lastBasic / (pack.params.workingDaysPerMonth || 26));
    const leaveEncashDays = opts?.leaveEncashDays ?? 10;
    const leaveEncashment = computeLeaveEncashment(perDay, leaveEncashDays);
    return {
      employeeId,
      countryCode,
      packName: pack.name,
      yearsOfService: round2(years),
      lastBasic,
      gratuityAmount: exit.amount,
      exitLabel: exit.label,
      exitNote: exit.note,
      leaveEncashDays,
      leaveEncashment,
      eligibleForGratuity: exit.eligible,
    };
  }

  static listPacks() {
    return listCountryPacks().map((p) => ({
      code: p.code,
      name: p.name,
      currency: p.currency,
      currencySymbol: p.currencySymbol,
      payFrequency: p.payFrequency,
      structureHint: p.structureHint,
      features: p.features,
      documents: p.documents,
      bankFormats: p.bankFormats,
      statutoryNotes: p.statutoryNotes,
      params: p.params,
      builtin: true,
      source: 'BUILTIN' as const,
      defaultComponents: getDefaultComponentsForPack(p.code),
      commonWorkflows: [
        'Salary revision + arrears',
        'Claims / reimbursements',
        'Loans & EMI',
        'OT hours from attendance',
        'Pre-run checklist',
        'Monthly / off-cycle run',
        'Salary hold',
        'Period lock + audit',
        'Variance checks',
        'Payslip + template',
        'F&F shell (exit formula by country)',
      ],
    }));
  }

  static async listPacksForTenant(tenantId: string) {
    const builtin = this.listPacks();
    let custom: any[] = [];
    try {
      // Guard: Prisma client may lag behind schema until server restart / generate
      if (typeof (prisma as any).tenantCountryPack?.findMany === 'function') {
        custom = await (prisma as any).tenantCountryPack.findMany({
          where: { tenantId },
          orderBy: { name: 'asc' },
        });
      }
    } catch (err: any) {
      logger.warn('tenantCountryPack list skipped', { message: err?.message });
      custom = [];
    }
    const hiddenBuiltinCodes = new Set(
      custom.filter((row) => row.source === 'HIDDEN').map((row) => String(row.code || '').toUpperCase()),
    );
    const builtinCodeSet = new Set(builtin.map((b) => String(b.code).toUpperCase()));
    const customByCode = new Map(
      custom
        .filter((row) => row.source !== 'HIDDEN')
        .map((row) => [String(row.code || '').toUpperCase(), row]),
    );
    const visibleBuiltin = builtin
      .filter((pack) => !hiddenBuiltinCodes.has(String(pack.code).toUpperCase()))
      .map((pack) => {
        const legacyRow = customByCode.get(String(pack.code).toUpperCase());
        if (!legacyRow) return pack;
        return {
          ...pack,
          id: legacyRow.id,
          documentUrl: legacyRow.documentUrl || undefined,
          documentName: legacyRow.documentName || undefined,
        };
      });
    const mapped = custom
      .filter(
        (row) =>
          row.source !== 'HIDDEN' &&
          !builtinCodeSet.has(String(row.code || '').toUpperCase()),
      )
      .map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      currency: row.currency,
      currencySymbol: row.currencySymbol || row.currency,
      payFrequency: row.payFrequency || 'MONTHLY',
      structureHint: row.structureHint || `${row.name} salary structure`,
      features: (row.features as any) || {},
      documents: (row.documents as any) || [],
      bankFormats: (row.bankFormats as any) || [],
      statutoryNotes: (row.statutoryNotes as any) || [],
      params: (row.params as any) || getCountryPack(row.baseEngine || 'IN').params,
      builtin: false,
      source: row.source || 'MANUAL',
      documentUrl: row.documentUrl,
      documentName: row.documentName,
      baseEngine: row.baseEngine || 'IN',
      defaultComponents: Array.isArray(row.defaultComponents)
        ? row.defaultComponents
        : getDefaultComponentsForPack(row.baseEngine || 'IN'),
      commonWorkflows: builtin[0]?.commonWorkflows || [],
    }));
    return [...visibleBuiltin, ...mapped];
  }

  static async createCountryPack(
    tenantId: string,
    input: {
      code: string;
      name: string;
      currency: string;
      currencySymbol?: string;
      payFrequency?: string;
      structureHint?: string;
      documents?: any[];
      statutoryNotes?: string[];
      bankFormats?: string[];
      defaultComponents?: any[];
      baseEngine?: string;
      source?: string;
      documentUrl?: string;
      documentName?: string;
      cloneFrom?: string;
    }
  ) {
    const code = String(input.code || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 8);
    if (!code || code.length < 2) throw new Error('Country code must be 2–8 letters (e.g. GB, DE, CA)');
    const model = (prisma as any).tenantCountryPack;
    if (!model?.create) {
      throw new Error('Custom country packs need a backend restart (Prisma client outdated). Built-in IN/AE/US/SG still work for salary structures.');
    }
    if (['IN', 'AE', 'US', 'SG', 'CM', 'TD'].includes(code)) {
      const hidden = await model.findFirst({ where: { tenantId, code, source: 'HIDDEN' } });
      if (hidden) {
        await model.delete({ where: { id: hidden.id } });
        const restored = this.listPacks().find((pack) => pack.code === code);
        return restored || hidden;
      }
      throw new Error(`${code} is a built-in pack — edit salary structures for that country instead`);
    }
    const existing = await model.findFirst({ where: { tenantId, code } });
    if (existing) throw new Error(`Country pack ${code} already exists`);

    const cloneFrom = String(input.cloneFrom || input.baseEngine || 'IN').toUpperCase();
    const base = getCountryPack(cloneFrom);
    const components =
      Array.isArray(input.defaultComponents) && input.defaultComponents.length
        ? input.defaultComponents
        : getDefaultComponentsForPack(cloneFrom);

    const docs =
      Array.isArray(input.documents) && input.documents.length
        ? input.documents
        : [
            { code: 'TAX_ID', label: 'National tax / ID number', severity: 'BLOCKER', hint: 'Required for payroll' },
            { code: 'BANK', label: 'Bank account', severity: 'BLOCKER', profileField: 'bankAccount' },
          ];

    return model.create({
      data: {
        tenantId,
        code,
        name: input.name?.trim() || code,
        currency: (input.currency || base.currency).toUpperCase(),
        currencySymbol: input.currencySymbol || input.currency || base.currencySymbol,
        payFrequency: input.payFrequency || 'MONTHLY',
        structureHint: input.structureHint || base.structureHint,
        documents: docs,
        statutoryNotes: input.statutoryNotes || [`Custom pack based on ${cloneFrom} engine`],
        bankFormats: input.bankFormats || base.bankFormats,
        features: base.features,
        params: base.params as any,
        defaultComponents: components,
        source: input.source === 'DOCUMENT' ? 'DOCUMENT' : 'MANUAL',
        documentUrl: input.documentUrl || null,
        documentName: input.documentName || null,
        baseEngine: ['IN', 'AE', 'US', 'SG', 'CM', 'TD'].includes(cloneFrom) ? cloneFrom : 'IN',
      },
    });
  }

  static async deleteCountryPack(tenantId: string, id: string) {
    const model = (prisma as any).tenantCountryPack;
    if (!model?.findFirst) throw new Error('Custom country packs need a backend restart (Prisma client outdated).');
    const key = String(id || '').trim();
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(key);

    if (isObjectId) {
      const row = await model.findFirst({ where: { id: key, tenantId } });
      if (!row) throw new Error('Country pack not found');
      await model.delete({ where: { id: key } });
      return { deleted: true, code: row.code };
    }

    const code = key.toUpperCase();
    const existing = await model.findFirst({ where: { tenantId, code } });
    if (existing && existing.source !== 'HIDDEN') {
      await model.delete({ where: { id: existing.id } });
      return { deleted: true, code };
    }

    if (['IN', 'AE', 'US', 'SG', 'CM', 'TD'].includes(code)) {
      if (existing?.source === 'HIDDEN') return { deleted: true, code };
      const builtin = getCountryPack(code);
      await model.create({
        data: {
          tenantId,
          code,
          name: builtin.name || code,
          currency: builtin.currency || 'INR',
          currencySymbol: builtin.currencySymbol || builtin.currency || '',
          source: 'HIDDEN',
          baseEngine: code,
        },
      });
      return { deleted: true, code, hidden: true };
    }

    throw new Error('Country pack not found');
  }

  // ─── Global rule-engine endpoints (CM / TD / IN / AE) ──────────────

  static getEnginePacks() {
    return DEFAULT_ENGINE_TABLES.countries.map((c) => ({
      ...c,
      schemes: DEFAULT_ENGINE_TABLES.schemes.filter((s) => s.country === c.code),
      lawRules: DEFAULT_ENGINE_TABLES.lawRules.filter((r) => r.country === c.code),
      itemRules: DEFAULT_ENGINE_TABLES.itemRules.filter((i) => i.country === c.code),
      overtimeRules: DEFAULT_ENGINE_TABLES.overtimeRules.filter((o) => o.country === c.code),
      formatRules: DEFAULT_ENGINE_TABLES.formatRules.filter((f) => f.country === c.code),
      approvalRules: (DEFAULT_ENGINE_TABLES.approvalRules || []).filter(
        (a) => a.country === '*' || a.country === c.code
      ),
      bandTables: Array.from(
        new Set(
          DEFAULT_ENGINE_TABLES.lawRules
            .filter((r) => r.country === c.code && r.bandTable)
            .map((r) => r.bandTable as string)
        )
      ),
    }));
  }

  static async getRunStatutoryDue(tenantId: string, runId: string) {
    const run = await prisma.payrollRun.findFirst({ where: { id: runId, tenantId } });
    if (!run) throw new Error('Run not found');
    const summary = (run.summary || {}) as Record<string, any>;
    return {
      runId: run.id,
      period: run.period,
      code: run.code,
      rows: Array.isArray(summary.engineStatutoryDue) ? summary.engineStatutoryDue : [],
    };
  }

  static async getRunClientSheet(tenantId: string, runId: string) {
    const run = await prisma.payrollRun.findFirst({ where: { id: runId, tenantId } });
    if (!run) throw new Error('Run not found');
    const summary = (run.summary || {}) as Record<string, any>;
    return summary.engineClientSheet || null;
  }

  static async getRunChecks(tenantId: string, runId: string) {
    const run = await prisma.payrollRun.findFirst({ where: { id: runId, tenantId } });
    if (!run) throw new Error('Run not found');
    const summary = (run.summary || {}) as Record<string, any>;
    return summary.engineChecks || { status: 'READY', stopCount: 0, reviewCount: 0, items: [] };
  }

  static previewRuleEngine(input: {
    country?: string;
    period?: string;
    company?: string;
    companyName?: string;
    siteName?: string;
    region?: string;
    city?: string;
    risk?: string;
    category?: string;
    profile?: string;
    hireDate?: string | null;
    payBasis?: 'GROSS' | 'NET_FLAT';
    leaveMode?: 'SEPARATE' | 'CONTINUE';
    margin?: number;
    vat?: number;
    vatOn?: 'MARGIN' | 'TOTAL';
    flatSocial?: number;
    flatTax?: number;
    insurance?: number;
    items?: Record<string, number>;
    unpaidDays?: number;
    leaveDays?: number;
    hours?: Record<string, number>;
    benefitInKind?: number;
    advance?: number;
    loan?: number;
    ytdIncome?: number;
    ytdTax?: number;
  }) {
    const country = String(input.country || 'CM').toUpperCase();
    const period = input.period && /^\d{4}-\d{2}/.test(input.period)
      ? `${input.period.slice(0, 7)}-01`
      : `${new Date().toISOString().slice(0, 7)}-01`;
    const site: SiteConfig = {
      site: `${country}-PREVIEW`,
      company: input.company || 'PREVIEW',
      companyName: input.companyName || 'Preview Client',
      siteName: input.siteName || country,
      country,
      region: input.region || '',
      city: input.city || '',
      risk: input.risk || 'A',
      period,
      payBasis: input.payBasis || 'GROSS',
      leaveMode: input.leaveMode || 'CONTINUE',
      margin: Number(input.margin ?? 0),
      vat: Number(input.vat ?? 0),
      vatOn: input.vatOn || 'MARGIN',
      flatSocial: Number(input.flatSocial ?? 0),
      flatTax: Number(input.flatTax ?? 0),
      insurance: Number(input.insurance ?? 0),
      status: 'DRAFT',
    };
    const res = calculateEmployeePayroll(
      {
        emp: 'PREVIEW-1',
        name: 'Preview Employee',
        site,
        category: input.category || 'EMPLOYEE',
        profile: input.profile || '',
        hireDate: input.hireDate || null,
      },
      {
        items: (input.items || { BASE: 200000 }) as any,
        unpaidDays: Number(input.unpaidDays || 0),
        leaveDays: Number(input.leaveDays || 0),
        hours: (input.hours || {}) as any,
        benefitInKind: Number(input.benefitInKind || 0),
        advance: Number(input.advance || 0),
        loan: Number(input.loan || 0),
        ytdIncome: Number(input.ytdIncome || 0),
        ytdTax: Number(input.ytdTax || 0),
      },
      DEFAULT_ENGINE_TABLES
    );
    return {
      result: res,
      checks: runPreApprovalChecks([res], DEFAULT_ENGINE_TABLES),
      statutoryDue: buildStatutoryDue([res], DEFAULT_ENGINE_TABLES),
      clientSheet: buildClientSheet([res]),
    };
  }

  static async upsertPayrollDocument(
    tenantId: string,
    input: {
      employeeId: string;
      documentCode: string;
      countryCode?: string;
      label?: string;
      fileUrl?: string;
      status?: string;
      notes?: string;
      verifiedByUserId?: string;
    }
  ) {
    const countryCode = normalizeCountryCode(input.countryCode || 'IN');
    const pack = getCountryPack(countryCode);
    const def = pack.documents.find((d) => d.code === input.documentCode);
    return prisma.employeePayrollDocument.upsert({
      where: {
        tenantId_employeeId_documentCode: {
          tenantId,
          employeeId: input.employeeId,
          documentCode: input.documentCode,
        },
      },
      create: {
        tenantId,
        employeeId: input.employeeId,
        countryCode,
        documentCode: input.documentCode,
        label: input.label || def?.label || input.documentCode,
        fileUrl: input.fileUrl,
        status: input.status || (input.fileUrl ? 'UPLOADED' : 'MISSING'),
        notes: input.notes,
      },
      update: {
        countryCode,
        label: input.label || def?.label,
        fileUrl: input.fileUrl,
        status: input.status,
        notes: input.notes,
        ...(input.status === 'VERIFIED'
          ? { verifiedAt: new Date(), verifiedByUserId: input.verifiedByUserId }
          : {}),
      },
    });
  }

  static async listPayrollDocuments(tenantId: string, employeeId?: string, countryCode?: string) {
    return prisma.employeePayrollDocument.findMany({
      where: {
        tenantId,
        ...(employeeId ? { employeeId } : {}),
        ...(countryCode ? { countryCode: normalizeCountryCode(countryCode) } : {}),
      },
      include: {
        employee: { select: { id: true, firstName: true, lastName: true, employeeId: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  static async employeeDocChecklist(tenantId: string, employeeId: string) {
    const profile = await prisma.employeePayrollProfile.findUnique({ where: { employeeId } });
    const countryCode = normalizeCountryCode(profile?.countryCode || 'IN');
    const pack = getCountryPack(countryCode);
    const docs = await prisma.employeePayrollDocument.findMany({
      where: { tenantId, employeeId },
    });
    const byCode = new Map(docs.map((d) => [d.documentCode, d]));
    const { readProfileDocValue } = await import('./country-packs');
    return {
      countryCode,
      packName: pack.name,
      currency: pack.currency,
      items: pack.documents.map((d) => {
        const row = byCode.get(d.code);
        const profileVal = readProfileDocValue(profile as any, d.profileField);
        const status =
          row?.status ||
          (profileVal ? 'UPLOADED' : 'MISSING');
        return {
          ...d,
          status,
          fileUrl: row?.fileUrl || null,
          profileValue: profileVal,
        };
      }),
    };
  }

  // ─── PAY-24 Full & Final ────────────────────────────────────────────

  static async createFullAndFinal(
    tenantId: string,
    input: {
      employeeId: string;
      lastWorkingDay: string;
      pendingSalary?: number;
      noticeRecovery?: number;
      leaveEncashDays?: number;
      assetRecovery?: number;
      otherDeductions?: number;
      otherEarnings?: number;
      separationRequestId?: string;
      notes?: string;
      createdByUserId?: string;
    }
  ) {
    const benefits = await this.computeExitBenefits(tenantId, input.employeeId, {
      lastWorkingDay: input.lastWorkingDay,
      leaveEncashDays: input.leaveEncashDays ?? 10,
    });

    const pendingSalary = round2(input.pendingSalary ?? 0);
    const noticeRecovery = round2(input.noticeRecovery ?? 0);
    const assetRecovery = round2(input.assetRecovery ?? 0);
    const otherDeductions = round2(input.otherDeductions ?? 0);
    const otherEarnings = round2(input.otherEarnings ?? 0);

    const netPayable = round2(
      pendingSalary +
        benefits.leaveEncashment +
        benefits.gratuityAmount +
        otherEarnings -
        noticeRecovery -
        assetRecovery -
        otherDeductions
    );

    const lines = [
      { code: 'PENDING_SAL', name: 'Pending / unpaid salary', amount: pendingSalary },
      { code: 'EL_ENCASH', name: `Leave encashment (${benefits.leaveEncashDays} days)`, amount: benefits.leaveEncashment },
      { code: 'GRATUITY', name: `Gratuity (15/26 × basic × ${benefits.yearsOfService}y)`, amount: benefits.gratuityAmount },
      { code: 'OTHER_EARN', name: 'Other earnings', amount: otherEarnings },
      { code: 'NOTICE', name: 'Notice period recovery', amount: -noticeRecovery },
      { code: 'ASSET', name: 'Asset recovery (e.g. laptop)', amount: -assetRecovery },
      { code: 'OTHER_DED', name: 'Other deductions', amount: -otherDeductions },
      { code: 'NET', name: 'Net F&F payable', amount: netPayable },
    ];

    const fnf = await prisma.fullAndFinalSettlement.create({
      data: {
        tenantId,
        employeeId: input.employeeId,
        separationRequestId: input.separationRequestId,
        lastWorkingDay: new Date(input.lastWorkingDay),
        yearsOfService: benefits.yearsOfService,
        pendingSalary,
        noticeRecovery,
        leaveEncashment: benefits.leaveEncashment,
        leaveEncashDays: benefits.leaveEncashDays,
        gratuityAmount: benefits.gratuityAmount,
        assetRecovery,
        otherDeductions,
        otherEarnings,
        netPayable,
        lines,
        status: 'DRAFT',
        notes: input.notes,
        createdByUserId: input.createdByUserId,
      },
      include: {
        employee: { select: { id: true, firstName: true, lastName: true, employeeId: true } },
      },
    });

    await audit(tenantId, 'FNF', {
      entityId: fnf.id,
      actorId: input.createdByUserId,
      detail: { netPayable, years: benefits.yearsOfService },
    });
    return fnf;
  }

  static async listFnf(tenantId: string) {
    return prisma.fullAndFinalSettlement.findMany({
      where: { tenantId },
      include: {
        employee: { select: { id: true, firstName: true, lastName: true, employeeId: true, department: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  static async approveFnf(tenantId: string, id: string) {
    const row = await prisma.fullAndFinalSettlement.findFirst({ where: { id, tenantId } });
    if (!row) throw new Error('F&F not found');
    return prisma.fullAndFinalSettlement.update({
      where: { id },
      data: { status: 'APPROVED', approvedAt: new Date() },
    });
  }

  // ─── Extended demo for PAY-11…24 ────────────────────────────────────

  static async seedAdvancedDemo(tenantId: string, actorUserId?: string) {
    await this.upsertTemplate(tenantId, {
      name: 'Hryantra Standard',
      layout: 'DETAILED',
      companyName: 'Hryantra Demo Pvt Ltd',
      footerNote: 'Confidential — password protected (PAN + DOB).',
      showOt: true,
      showClaims: true,
      showPfEsic: true,
    });

    const employees = await prisma.employee.findMany({
      where: { tenantId, status: 'ACTIVE' },
      include: { compensation: true, payrollProfile: true },
      orderBy: { firstName: 'asc' },
      take: 10,
    });
    if (employees.length < 2) throw new Error('Need employees — run base payroll seed first');

    // Preserve country packs from main seed; only fill gaps (don't force everyone back to IN)
    for (let i = 0; i < employees.length; i++) {
      const prev = employees[i].payrollProfile as any;
      const countryCode = normalizeCountryCode(prev?.countryCode || 'IN');
      await PayrollService.upsertPayrollProfile(tenantId, employees[i].id, {
        countryCode,
        pan: prev?.pan || (countryCode === 'IN' ? `ABCDE${2000 + i}F` : undefined),
        uan: prev?.uan || (countryCode === 'IN' ? `20000000000${i}` : undefined),
        esicNumber: prev?.esicNumber || (countryCode === 'IN' ? `ESI${100000 + i}` : undefined),
        bankAccount: prev?.bankAccount || `50100${2000000 + i}`,
        ifsc: prev?.ifsc || 'HDFC0001234',
        bankName: prev?.bankName || 'HDFC Bank',
        ptState: prev?.ptState || 'MH',
        taxRegime: prev?.taxRegime || (countryCode === 'IN' ? (i % 2 === 0 ? 'NEW' : 'OLD') : 'DEFAULT'),
        taxIds: prev?.taxIds || undefined,
      });
    }

    const now = new Date();
    const period = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

    // PAY-12 hold second employee
    await this.createHold(tenantId, {
      employeeId: employees[1].id,
      period,
      reason: 'Pending asset clearance',
      createdByUserId: actorUserId,
    });

    // Ensure regular run exists with holds
    const regular = await PayrollService.runMonthlyPayroll(tenantId, period, {
      runByUserId: actorUserId,
      force: true,
      runType: 'REGULAR',
      code: `REG-${period}`,
    });

    // PAY-13 off-cycle bonus — main unchanged conceptually (separate code)
    const bonus = await this.runOffcycle(tenantId, {
      period,
      runType: 'BONUS',
      bonusAmount: 25000,
      employeeIds: [employees[0].id, employees[2]?.id || employees[0].id],
      notes: 'Festive bonus off-cycle',
      runByUserId: actorUserId,
    });

    // PAY-14 lock
    await this.lockPeriod(tenantId, period, actorUserId);

    // PAY-16 generate payslip for first non-held
    const slip = await prisma.payrollPayslip.findFirst({
      where: { runId: regular.id, onHold: false },
    });
    let payslip = null;
    if (slip) payslip = await this.generatePayslipHtml(tenantId, slip.id);

    // Exports
    const bank = await this.generateBankFile(tenantId, regular.id, 'HDFC');
    const pf = await this.generatePfEcr(tenantId, regular.id);
    const esic = await this.generateEsicFile(tenantId, regular.id);
    const tally = await this.generateTallyExport(tenantId, regular.id);
    const forms = await this.generateYearEndForms(tenantId, 'FY2026-27');

    // PAY-23/24 F&F for long-tenured employee (simulate 5y3m by using earliest joiner)
    const senior = [...employees].sort(
      (a, b) => a.joiningDate.getTime() - b.joiningDate.getTime()
    )[0];
    // Force years via lastWorkingDay far enough if needed
    let lwd = new Date(senior.joiningDate);
    lwd.setFullYear(lwd.getFullYear() + 5);
    lwd.setMonth(lwd.getMonth() + 3);
    const benefits = await this.computeExitBenefits(tenantId, senior.id, {
      lastWorkingDay: lwd.toISOString(),
      leaveEncashDays: 10,
    });
    const fnf = await this.createFullAndFinal(tenantId, {
      employeeId: senior.id,
      lastWorkingDay: lwd.toISOString().slice(0, 10),
      pendingSalary: round2((senior.compensation?.anchorValue || 600000) / 24),
      noticeRecovery: 0,
      leaveEncashDays: 10,
      assetRecovery: 35000,
      notes: 'Exit demo — 10 EL + unreturned laptop (₹35,000)',
      createdByUserId: actorUserId,
    });

    return {
      period,
      regularRunId: regular.id,
      bonusRunId: bonus.id,
      heldEmployee: employees[1].employeeId,
      bankFileRows: bank.employeeCount,
      bankHeldExcluded: bank.heldExcluded,
      pfRows: pf.rows,
      esicRows: esic.rows,
      payslipPasswordExample: payslip?.passwordExample,
      form16Count: forms.employeeCount,
      gratuity: benefits.gratuityAmount,
      yearsOfService: benefits.yearsOfService,
      fnfId: fnf.id,
      fnfNet: fnf.netPayable,
      varianceFlags: (regular.varianceReport as any)?.flagCount ?? 0,
      locked: true,
    };
  }
}
