import prisma from '../../shared/prisma';
import { logger } from '../../shared/logger';
import { PolicyService } from '../policies/policy.service';
import {
  computeCountryStatutory,
  getCountryPack,
  normalizeCountryCode,
} from './country-engine';
import { readProfileDocValue } from './country-packs';
import {
  buildClientSheet,
  buildStatutoryDue,
  calculateEmployeePayroll,
  DEFAULT_ENGINE_TABLES,
  PAY_ITEM_CODES,
  runPreApprovalChecks,
  type EngineEmployeeResult,
  type PayItemCode,
  type SiteConfig,
} from './engine';

function periodParts(period: string) {
  const [ys, ms] = period.split('-');
  const year = Number(ys);
  const month = Number(ms);
  if (!year || !month || month < 1 || month > 12) throw new Error('period must be YYYY-MM');
  return { year, month };
}

function daysInMonth(year: number, month: number) {
  return new Date(year, month, 0).getDate();
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function monthKey(d: Date) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export class PayrollService {
  // ─── Employee payroll profile (PAY-06 inputs) ───────────────────────

  static async upsertPayrollProfile(
    tenantId: string,
    employeeId: string,
    data: {
      countryCode?: string;
      pan?: string;
      uan?: string;
      esicNumber?: string;
      bankAccount?: string;
      ifsc?: string;
      bankName?: string;
      ptState?: string;
      taxRegime?: string;
      taxIds?: Record<string, any>;
    }
  ) {
    const countryCode = normalizeCountryCode(data.countryCode || 'IN');
    const pack = getCountryPack(countryCode);
    const regime =
      data.taxRegime ||
      pack.params.defaultTaxRegime ||
      (countryCode === 'IN' ? 'NEW' : 'DEFAULT');

    return prisma.employeePayrollProfile.upsert({
      where: { employeeId },
      create: {
        tenantId,
        employeeId,
        countryCode,
        pan: data.pan,
        uan: data.uan,
        esicNumber: data.esicNumber,
        bankAccount: data.bankAccount,
        ifsc: data.ifsc,
        bankName: data.bankName,
        ptState: data.ptState || 'MH',
        taxRegime: regime,
        taxIds: data.taxIds || {},
      },
      update: {
        ...(data.countryCode ? { countryCode } : {}),
        pan: data.pan,
        uan: data.uan,
        esicNumber: data.esicNumber,
        bankAccount: data.bankAccount,
        ifsc: data.ifsc,
        bankName: data.bankName,
        ...(data.ptState ? { ptState: data.ptState } : {}),
        ...(data.taxRegime ? { taxRegime: data.taxRegime } : {}),
        ...(data.taxIds ? { taxIds: data.taxIds } : {}),
      },
    });
  }

  static async listPayrollProfiles(tenantId: string) {
    return prisma.employeePayrollProfile.findMany({
      where: { tenantId },
      include: {
        employee: { select: { id: true, firstName: true, lastName: true, employeeId: true, department: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  // ─── PAY-01 Salary revision + arrears ───────────────────────────────

  static async createSalaryRevision(
    tenantId: string,
    input: {
      employeeId: string;
      newCtc: number;
      effectiveFrom: string | Date;
      arrearsMonths?: number;
      reason?: string;
      applyToCompensation?: boolean;
      createdByUserId?: string;
    }
  ) {
    const { assertPayrollPeriodUnlocked } = await import('./payroll-advanced.service');
    await assertPayrollPeriodUnlocked(tenantId, input.effectiveFrom);

    const emp = await prisma.employee.findFirst({
      where: { id: input.employeeId, tenantId },
      include: { compensation: true },
    });
    if (!emp) throw new Error('Employee not found');

    const previousCtc = emp.compensation?.anchorValue || 0;
    const newCtc = Number(input.newCtc);
    if (!(newCtc > 0)) throw new Error('newCtc must be positive');

    const effectiveFrom = new Date(input.effectiveFrom);
    const monthlyDiff = round2((newCtc - previousCtc) / 12);
    const arrearsMonths = Math.max(0, Number(input.arrearsMonths || 0));
    // Success metric: arrears = difference × months (monthly CTC difference)
    const arrearsAmount = round2(monthlyDiff * arrearsMonths);

    const revision = await prisma.salaryRevision.create({
      data: {
        tenantId,
        employeeId: emp.id,
        previousCtc,
        newCtc,
        monthlyDiff,
        effectiveFrom,
        arrearsMonths,
        arrearsAmount,
        reason: input.reason,
        status: 'APPLIED',
        createdByUserId: input.createdByUserId,
      },
    });

    if (input.applyToCompensation !== false) {
      const { CompensationService } = await import('../compensation/compensation.service');
      const targetProfileId =
        emp.compensation?.complianceProfileId ||
        (
          await prisma.payrollComplianceProfile.findFirst({
            where: { tenantId },
            select: { id: true },
          })
        )?.id;
      if (targetProfileId) {
        const nextAnchorType = (emp.compensation?.anchorType as any) || 'ANNUAL_CTC';
        const nextAnchorValue =
          nextAnchorType === 'MONTHLY_GROSS' || nextAnchorType === 'MONTHLY_CTC'
            ? round2(newCtc / 12)
            : newCtc;
        await CompensationService.upsertCompensation(tenantId, {
          employeeId: emp.id,
          complianceProfileId: targetProfileId,
          anchorType: nextAnchorType,
          anchorValue: nextAnchorValue,
          componentOverrides: (emp.compensation?.componentOverrides as Record<string, number>) || undefined,
          effectiveFrom: effectiveFrom.toISOString(),
        });
      }
    }

    logger.info('payroll.revision.created', {
      tenantId,
      employeeId: emp.id,
      previousCtc,
      newCtc,
      arrearsMonths,
      arrearsAmount,
    });

    return revision;
  }

  static async listSalaryRevisions(tenantId: string, employeeId?: string) {
    return prisma.salaryRevision.findMany({
      where: { tenantId, ...(employeeId ? { employeeId } : {}) },
      include: {
        employee: { select: { id: true, firstName: true, lastName: true, employeeId: true, department: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ─── PAY-02 Investment declaration ──────────────────────────────────

  static async upsertInvestmentDeclaration(
    tenantId: string,
    input: {
      employeeId: string;
      financialYear: string;
      declared: {
        section80C?: number;
        section80D?: number;
        hra?: number;
        homeLoanInterest?: number;
        other?: number;
      };
      proofs?: Array<{ name: string; section: string; url?: string; notes?: string }>;
      status?: string;
    }
  ) {
    const declared = input.declared || {};
    const relief =
      (declared.section80C || 0) +
      (declared.section80D || 0) +
      (declared.hra || 0) +
      (declared.homeLoanInterest || 0) +
      (declared.other || 0);

    return prisma.investmentDeclaration.upsert({
      where: {
        tenantId_employeeId_financialYear: {
          tenantId,
          employeeId: input.employeeId,
          financialYear: input.financialYear,
        },
      },
      create: {
        tenantId,
        employeeId: input.employeeId,
        financialYear: input.financialYear,
        declared,
        proofs: input.proofs || [],
        status: input.status || 'SUBMITTED',
        tdsReliefAnnual: relief,
      },
      update: {
        declared,
        proofs: input.proofs || [],
        status: input.status || 'SUBMITTED',
        tdsReliefAnnual: relief,
        verifiedAt: null,
        verifiedByUserId: null,
        hrNote: null,
      },
    });
  }

  static async verifyInvestment(
    tenantId: string,
    id: string,
    input: { approve: boolean; hrNote?: string; verifiedByUserId?: string }
  ) {
    const row = await prisma.investmentDeclaration.findFirst({ where: { id, tenantId } });
    if (!row) throw new Error('Declaration not found');
    return prisma.investmentDeclaration.update({
      where: { id },
      data: {
        status: input.approve ? 'VERIFIED' : 'REJECTED',
        hrNote: input.hrNote,
        verifiedByUserId: input.verifiedByUserId,
        verifiedAt: new Date(),
      },
    });
  }

  static async listInvestments(tenantId: string, financialYear?: string) {
    return prisma.investmentDeclaration.findMany({
      where: { tenantId, ...(financialYear ? { financialYear } : {}) },
      include: {
        employee: { select: { id: true, firstName: true, lastName: true, employeeId: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  // ─── PAY-03 Reimbursements ──────────────────────────────────────────

  static async createExpenseClaim(
    tenantId: string,
    input: {
      employeeId: string;
      category: string;
      amount: number;
      claimDate?: string | Date;
      description?: string;
      receiptUrl?: string;
    }
  ) {
    if (!(input.amount > 0)) throw new Error('amount must be positive');
    return prisma.expenseClaim.create({
      data: {
        tenantId,
        employeeId: input.employeeId,
        category: input.category || 'OTHER',
        amount: round2(input.amount),
        claimDate: input.claimDate ? new Date(input.claimDate) : new Date(),
        description: input.description,
        receiptUrl: input.receiptUrl,
        status: 'PENDING',
      },
    });
  }

  static async decideExpenseClaim(
    tenantId: string,
    id: string,
    input: { approve: boolean; approvedByUserId?: string }
  ) {
    const row = await prisma.expenseClaim.findFirst({ where: { id, tenantId } });
    if (!row) throw new Error('Claim not found');
    if (row.status !== 'PENDING') throw new Error('Claim is not pending');
    return prisma.expenseClaim.update({
      where: { id },
      data: {
        status: input.approve ? 'APPROVED' : 'REJECTED',
        approvedByUserId: input.approvedByUserId,
        approvedAt: new Date(),
      },
    });
  }

  static async listExpenseClaims(tenantId: string, status?: string) {
    return prisma.expenseClaim.findMany({
      where: { tenantId, ...(status ? { status } : {}) },
      include: {
        employee: { select: { id: true, firstName: true, lastName: true, employeeId: true, department: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ─── PAY-04 Loans / EMI ─────────────────────────────────────────────

  static async createLoan(
    tenantId: string,
    input: {
      employeeId: string;
      loanType?: string;
      principal: number;
      tenureMonths: number;
      startMonth: string;
      notes?: string;
    }
  ) {
    const principal = Number(input.principal);
    const tenureMonths = Math.max(1, Number(input.tenureMonths));
    if (!(principal > 0)) throw new Error('principal must be positive');
    const emiAmount = round2(principal / tenureMonths);
    return prisma.employeeLoan.create({
      data: {
        tenantId,
        employeeId: input.employeeId,
        loanType: input.loanType || 'SALARY_ADVANCE',
        principal,
        emiAmount,
        tenureMonths,
        remainingBalance: principal,
        emisPaid: 0,
        startMonth: input.startMonth,
        status: 'ACTIVE',
        notes: input.notes,
      },
    });
  }

  static async listLoans(tenantId: string, status?: string) {
    return prisma.employeeLoan.findMany({
      where: { tenantId, ...(status ? { status } : {}) },
      include: {
        employee: { select: { id: true, firstName: true, lastName: true, employeeId: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** Apply one EMI for a period; auto-close when balance hits zero (PAY-04 success). */
  static async applyLoanEmi(loanId: string, period: string) {
    const loan = await prisma.employeeLoan.findUnique({ where: { id: loanId } });
    if (!loan || loan.status !== 'ACTIVE') return null;
    if (period < loan.startMonth) return null;

    const deduct = Math.min(loan.emiAmount, loan.remainingBalance);
    const remainingBalance = round2(loan.remainingBalance - deduct);
    const emisPaid = loan.emisPaid + 1;
    const status = remainingBalance <= 0 || emisPaid >= loan.tenureMonths ? 'CLOSED' : 'ACTIVE';

    await prisma.employeeLoan.update({
      where: { id: loanId },
      data: {
        remainingBalance: Math.max(0, remainingBalance),
        emisPaid,
        status,
      },
    });

    return { loanId, deduct, remainingBalance: Math.max(0, remainingBalance), status };
  }

  // ─── PAY-05 Overtime pay rules ──────────────────────────────────────

  static async upsertOtConfig(
    tenantId: string,
    input?: { name?: string; rateMultiplier?: number; workingDays?: number; hoursPerDay?: number }
  ) {
    const existing = await prisma.overtimePayConfig.findFirst({
      where: { tenantId, isActive: true },
    });
    if (existing) {
      return prisma.overtimePayConfig.update({
        where: { id: existing.id },
        data: {
          name: input?.name ?? existing.name,
          rateMultiplier: input?.rateMultiplier ?? existing.rateMultiplier,
          workingDays: input?.workingDays ?? existing.workingDays,
          hoursPerDay: input?.hoursPerDay ?? existing.hoursPerDay,
        },
      });
    }
    return prisma.overtimePayConfig.create({
      data: {
        tenantId,
        name: input?.name || 'Standard OT',
        rateMultiplier: input?.rateMultiplier ?? 2,
        workingDays: input?.workingDays ?? 26,
        hoursPerDay: input?.hoursPerDay ?? 8,
        isActive: true,
      },
    });
  }

  static async getOtConfig(tenantId: string) {
    return (
      (await prisma.overtimePayConfig.findFirst({ where: { tenantId, isActive: true } })) ||
      this.upsertOtConfig(tenantId)
    );
  }

  /** Parse OT hours from Attendance.rejectionReason notes for a month. */
  static async collectOtHours(tenantId: string, employeeId: string, year: number, month: number) {
    const start = new Date(Date.UTC(year, month - 1, 1));
    const end = new Date(Date.UTC(year, month, 0, 23, 59, 59));
    const rows = await prisma.attendance.findMany({
      where: {
        employeeId,
        date: { gte: start, lte: end },
        employee: { tenantId },
      },
      select: { rejectionReason: true },
    });
    let hours = 0;
    for (const r of rows) {
      const m = String(r.rejectionReason || '').match(/OT:\s*([\d.]+)h/i);
      if (m) hours += parseFloat(m[1]) || 0;
    }
    return round2(hours);
  }

  // ─── PAY-08 LOP days from Leave + muster absences ───────────────────

  static async collectLopDays(employeeId: string, year: number, month: number) {
    const start = new Date(Date.UTC(year, month - 1, 1));
    const end = new Date(Date.UTC(year, month, 0, 23, 59, 59));
    const leaves = await prisma.leave.findMany({
      where: {
        employeeId,
        status: 'APPROVED',
        type: 'LOSS_OF_PAY',
        startDate: { lte: end },
        endDate: { gte: start },
      },
    });
    let days = 0;
    for (const l of leaves) {
      const cur = new Date(Math.max(l.startDate.getTime(), start.getTime()));
      const last = new Date(Math.min(l.endDate.getTime(), end.getTime()));
      while (cur <= last) {
        const dow = cur.getUTCDay();
        if (dow !== 0 && dow !== 6) days += 1;
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
    }
    return days;
  }

  // ─── PAY-06 Pre-run checklist ───────────────────────────────────────

  static async buildPreRunChecklist(tenantId: string, period: string) {
    const { year, month } = periodParts(period);
    const employees = await prisma.employee.findMany({
      where: { tenantId, status: 'ACTIVE' },
      include: {
        payrollProfile: true,
        compensation: {
          include: {
            complianceProfile: { select: { country: true, currencyCode: true } },
          },
        },
        user: { select: { id: true } },
      },
      orderBy: { firstName: 'asc' },
    });

    const start = new Date(Date.UTC(year, month - 1, 1));
    const end = new Date(Date.UTC(year, month, 0, 23, 59, 59));

    const exits = await prisma.separationRequest.findMany({
      where: {
        tenantId,
        status: { in: ['ACCEPTED', 'IN_NOTICE', 'CLEARANCE_PENDING', 'COMPLETED'] },
        OR: [
          { approvedLWD: { gte: start, lte: end } },
          { requestedLWD: { gte: start, lte: end } },
          { createdAt: { gte: start, lte: end } },
        ],
      },
      select: { employeeId: true, status: true },
    });
    const exitSet = new Set(exits.map((e) => e.employeeId));

    const flags: Array<{
      employeeId: string;
      code: string;
      name: string;
      severity: 'BLOCKER' | 'WARN';
      message: string;
    }> = [];

    for (const emp of employees) {
      const code = emp.employeeId;
      const name = `${emp.firstName} ${emp.lastName}`;
      const p = emp.payrollProfile as any;
      const structCountry = (emp.compensation as any)?.complianceProfile?.country || '';
      const pack = getCountryPack(p?.countryCode || structCountry || 'IN');

      // Country-pack document requirements (IN PAN/UAN, AE Emirates ID, US SSN, …)
      for (const doc of pack.documents) {
        const value = readProfileDocValue(p, doc.profileField);
        // BANK doc: need account; IFSC/routing required only when profileField is bankAccount and country uses ifsc
        if (doc.code === 'BANK' || doc.profileField === 'bankAccount') {
          if (!p?.bankAccount) {
            flags.push({
              employeeId: emp.id,
              code,
              name,
              severity: doc.severity,
              message: `Missing ${doc.label} (${pack.code})`,
            });
          } else if (pack.code === 'IN' && !p?.ifsc) {
            flags.push({
              employeeId: emp.id,
              code,
              name,
              severity: 'BLOCKER',
              message: 'Missing IFSC',
            });
          } else if (pack.code === 'US' && !p?.ifsc) {
            flags.push({
              employeeId: emp.id,
              code,
              name,
              severity: 'BLOCKER',
              message: 'Missing ABA routing number',
            });
          }
          continue;
        }
        if (!value) {
          flags.push({
            employeeId: emp.id,
            code,
            name,
            severity: doc.severity,
            message: `Missing ${doc.label} (${pack.code})`,
          });
        }
      }

      if (!emp.compensation) {
        flags.push({ employeeId: emp.id, code, name, severity: 'BLOCKER', message: 'No CTC / compensation snapshot' });
      }
      const joinedThisMonth =
        emp.joiningDate >= start && emp.joiningDate <= end;
      if (joinedThisMonth) {
        flags.push({
          employeeId: emp.id,
          code,
          name,
          severity: 'WARN',
          message: 'New joiner this period — pro-rate check',
        });
      }
      if (exitSet.has(emp.id)) {
        flags.push({
          employeeId: emp.id,
          code,
          name,
          severity: 'WARN',
          message: 'Exit / notice in this period',
        });
      }
    }

    // Rejected punches or open check-ins (no checkout) this month
    const rejectedAttendance = await prisma.attendance.count({
      where: {
        date: { gte: start, lte: end },
        punchStatus: 'REJECTED',
        employee: { tenantId },
      },
    });
    const openCheckins = await prisma.attendance.count({
      where: {
        date: { gte: start, lte: end },
        checkOutTime: null,
        isActive: true,
        employee: { tenantId },
      },
    });
    if (rejectedAttendance > 0) {
      flags.push({
        employeeId: '',
        code: 'ATT',
        name: 'Attendance',
        severity: 'WARN',
        message: `${rejectedAttendance} rejected punch(es) this month`,
      });
    }
    if (openCheckins > 0) {
      flags.push({
        employeeId: '',
        code: 'ATT',
        name: 'Attendance',
        severity: 'WARN',
        message: `${openCheckins} open check-in(s) without checkout`,
      });
    }

    const blockers = flags.filter((f) => f.severity === 'BLOCKER').length;
    const warnings = flags.filter((f) => f.severity === 'WARN').length;

    return {
      period,
      employeeCount: employees.length,
      blockers,
      warnings,
      ready: blockers === 0,
      flags,
    };
  }

  // ─── PAY-07 / PAY-13 Monthly or off-cycle payroll run ───────────────

  static async runMonthlyPayroll(
    tenantId: string,
    period: string,
    opts?: {
      runByUserId?: string;
      force?: boolean;
      runType?: 'REGULAR' | 'OFFCYCLE' | 'BONUS' | 'SUPPLEMENTARY';
      code?: string;
      notes?: string;
      /** Bonus / off-cycle: flat earning amount per employee (or map) */
      bonusAmount?: number;
      employeeIds?: string[];
    }
  ) {
    const { year, month } = periodParts(period);
    const dim = daysInMonth(year, month);
    const runType = opts?.runType || 'REGULAR';
    const code =
      opts?.code ||
      (runType === 'REGULAR'
        ? `REG-${period}`
        : `${runType.slice(0, 3)}-${period}-${Date.now().toString(36).slice(-4).toUpperCase()}`);

    const checklist = await this.buildPreRunChecklist(tenantId, period);
    if (runType === 'REGULAR' && !checklist.ready && !opts?.force) {
      throw new Error(
        `Pre-run checklist has ${checklist.blockers} blocker(s) (missing required country docs, bank details, or CTC). Open Pre-run checklist to fix or run draft anyway.`
      );
    }

    let run = await prisma.payrollRun.findUnique({
      where: { tenantId_code: { tenantId, code } },
    });
    if (run && (run.status === 'LOCKED' || run.status === 'PAID') && !opts?.force) {
      throw new Error(`Payroll run ${code} is already ${run.status}`);
    }

    if (!run) {
      run = await prisma.payrollRun.create({
        data: {
          tenantId,
          code,
          period,
          runType,
          status: 'DRAFT',
          checklist,
          notes: opts?.notes,
        },
      });
    } else {
      await prisma.payrollPayslip.deleteMany({ where: { runId: run.id } });
      run = await prisma.payrollRun.update({
        where: { id: run.id },
        data: { status: 'DRAFT', checklist, notes: opts?.notes, runType },
      });
    }

    const holds = await prisma.salaryHold.findMany({
      where: { tenantId, period, status: 'ACTIVE' },
    });
    const holdMap = new Map(holds.map((h) => [h.employeeId, h.reason]));
    const heldEmployeeIds = [...holdMap.keys()];

    const otConfig = await this.getOtConfig(tenantId);
    const empWhere: any = { tenantId, status: 'ACTIVE' };
    if (opts?.employeeIds?.length) empWhere.id = { in: opts.employeeIds };

    const employees = await prisma.employee.findMany({
      where: empWhere,
      include: {
        compensation: {
          include: {
            complianceProfile: { select: { id: true, name: true, country: true, currencyCode: true, anchorType: true } },
          },
        },
        payrollProfile: true,
      },
    });

    const fy = month >= 4 ? `FY${year}-${String(year + 1).slice(-2)}` : `FY${year - 1}-${String(year).slice(-2)}`;
    const isOffcycleBonus = runType === 'BONUS' || runType === 'OFFCYCLE' || runType === 'SUPPLEMENTARY';

    let totalGross = 0;
    let totalDeductions = 0;
    let totalNet = 0;
    const summary: Record<string, any> = {
      lopTotal: 0,
      otTotal: 0,
      claimsTotal: 0,
      emiTotal: 0,
      ptTotal: 0,
      lwfTotal: 0,
      bonusTotal: 0,
      arrearsTotal: 0,
      tdsTotal: 0,
      employerChargesTotal: 0,
      provisionTotal: 0,
      clientDueTotal: 0,
      heldCount: heldEmployeeIds.length,
      runType,
      currencies: [] as string[],
      primaryCurrency: 'INR',
      engineChecks: null,
      engineStatutoryDue: [] as any[],
      engineClientSheet: null,
      engineByEmployee: {} as Record<string, any>,
    };
    const currencySet = new Set<string>();
    const engineResults: EngineEmployeeResult[] = [];
    const varianceFlags: any[] = [];
    const accountSeen = new Map<string, string>();

    for (const emp of employees) {
      const profileMeta = ((emp.payrollProfile as any)?.taxIds || {}) as Record<string, any>;
      const structCountryRaw = (emp.compensation as any)?.complianceProfile?.country || '';
      const countryCode = normalizeCountryCode(
        (emp.payrollProfile as any)?.countryCode || structCountryRaw || 'IN'
      );
      const pack = getCountryPack(countryCode);
      const isRuleEngine = pack.params.taxEngine === 'RULE_ENGINE';
      currencySet.add(emp.compensation?.currencyCode || pack.currency);
      const anchorType = emp.compensation?.anchorType || 'ANNUAL_CTC';
      const anchorVal = Number(emp.compensation?.anchorValue || 0);
      const snapObj = (emp.compensation?.computedSnapshot as any) || null;
      const snapMonthlyGross = Number(
        snapObj?.monthlyGross ?? snapObj?.totals?.monthlyGross ?? 0
      );
      const monthlyGrossBase =
        snapMonthlyGross > 0
          ? round2(snapMonthlyGross)
          : anchorVal > 0
            ? anchorType === 'MONTHLY_GROSS' || anchorType === 'MONTHLY_CTC'
              ? round2(anchorVal)
              : round2(anchorVal / 12)
            : 0;
      const monthlyBasic = round2(monthlyGrossBase * pack.params.basicPercentOfGross);
      const daysBasis = pack.params.workingDaysPerMonth || dim;
      const perDayRate = round2(monthlyGrossBase / daysBasis);
      const onHold = holdMap.has(emp.id);
      const holdReason = holdMap.get(emp.id) || null;
      const taxRegime = emp.payrollProfile?.taxRegime || pack.params.defaultTaxRegime || 'NEW';

      let monthlyGross = monthlyGrossBase;
      let lopDays = 0;
      let lopDeduction = 0;
      let otHours = 0;
      let otPay = 0;
      let claimsAmount = 0;
      let arrearsAmount = 0;
      let emiDeduction = 0;
      let professionalTax = 0;
      let lwf = 0;
      let statutoryBonus = 0;
      let tds = 0;
      let socialEmployee = 0;
      let employerCharges = 0;
      let provisionAmount = 0;
      let claims: any[] = [];
      let countryLines: Array<{ code: string; name: string; section: string; amount: number }> = [];
      let engineResultForEmp: EngineEmployeeResult | null = null;
      let earnings = 0;
      let deductions = 0;
      let netPay = 0;

      if (isOffcycleBonus) {
        // PAY-13: separate bonus/off-cycle — does not disturb main REGULAR run
        monthlyGross = 0;
        statutoryBonus = round2(opts?.bonusAmount ?? monthlyGrossBase * 0.0833);
        const offStat = computeCountryStatutory({
          countryCode,
          monthlyGross: statutoryBonus,
          year,
          month,
          joiningDate: emp.joiningDate,
          taxRegime,
          includeStatutoryBonus: false,
        });
        tds = offStat.incomeTax;
        professionalTax = offStat.localLevy;
        socialEmployee = offStat.socialEmployee;
        employerCharges = offStat.socialEmployer;
        countryLines = offStat.lines;
        earnings = round2(statutoryBonus);
        deductions = round2(professionalTax + tds + socialEmployee);
        netPay = round2(Math.max(0, earnings - deductions));
      } else if (isRuleEngine) {
        lopDays = await this.collectLopDays(emp.id, year, month);
        otHours = await this.collectOtHours(tenantId, emp.id, year, month);

        claims = await prisma.expenseClaim.findMany({
          where: { tenantId, employeeId: emp.id, status: 'APPROVED' },
        });
        claimsAmount = round2(claims.reduce((s, c) => s + c.amount, 0));

        const revisions = await prisma.salaryRevision.findMany({
          where: { tenantId, employeeId: emp.id, status: 'APPLIED', arrearsAmount: { gt: 0 } },
        });
        for (const rev of revisions) {
          const revMonth = monthKey(rev.effectiveFrom);
          if (revMonth === period || (rev.arrearsMonths > 0 && revMonth <= period)) {
            const prior = await prisma.payrollPayslip.findFirst({
              where: { tenantId, employeeId: emp.id, arrearsAmount: { gt: 0 }, period: { lt: period } },
            });
            if (!prior && revMonth <= period) {
              arrearsAmount = round2(arrearsAmount + rev.arrearsAmount);
            }
          }
        }

        const loans = await prisma.employeeLoan.findMany({
          where: { tenantId, employeeId: emp.id, status: 'ACTIVE' },
        });
        for (const loan of loans) {
          if (period >= loan.startMonth) {
            const applied = await this.applyLoanEmi(loan.id, period);
            if (applied) emiDeduction = round2(emiDeduction + applied.deduct);
          }
        }

        const site: SiteConfig = {
          site: String(profileMeta.siteCode || `${countryCode}-DEFAULT`),
          company: String(profileMeta.companyCode || 'DEFAULT'),
          companyName: String(profileMeta.companyName || emp.department || 'Company'),
          siteName: String(profileMeta.siteName || pack.name),
          country: countryCode,
          region: String(profileMeta.region || ''),
          city: String(profileMeta.city || ''),
          risk: String(profileMeta.riskClass || 'A'),
          period: `${period}-01`,
          payBasis: profileMeta.payBasis === 'NET_FLAT' ? 'NET_FLAT' : 'GROSS',
          leaveMode: profileMeta.leaveMode === 'SEPARATE' ? 'SEPARATE' : 'CONTINUE',
          margin: Number(profileMeta.marginPct ?? 0),
          vat: Number(profileMeta.vatPct ?? 0),
          vatOn: profileMeta.vatOn === 'TOTAL' ? 'TOTAL' : 'MARGIN',
          flatSocial: Number(profileMeta.flatSocialRate ?? 0),
          flatTax: Number(profileMeta.flatTaxRate ?? 0),
          insurance: Number(profileMeta.insurancePerPerson ?? 0),
          status: 'DRAFT',
        };

        // Pass each assigned salary structure earning component individually (never lump ADDITIONAL into TRANSPORT)
        const engineItems: Partial<Record<PayItemCode, number>> = {};
        const validItemSet = new Set<string>(PAY_ITEM_CODES as readonly string[]);
        const mapToEngineCode = (rawCode: string): PayItemCode => {
          const c = rawCode.toUpperCase();
          if (validItemSet.has(c)) return c as PayItemCode;
          if (c === 'BASIC') return 'BASE';
          if (c === 'SURSALAIRE' || c === 'SPECIAL' || c === 'ALLOWANCE') return 'ADDITIONAL';
          if (c === 'CONVEYANCE') return 'TRANSPORT';
          if (c === 'HRA') return 'HOUSING';
          return 'ADDITIONAL';
        };
        const snapLines = Array.isArray(snapObj?.lines) ? (snapObj.lines as any[]) : [];
        const snapEarnings = snapLines.filter((l) => l?.section === 'EARNING' && Number(l?.monthly || 0) > 0);
        if (snapEarnings.length > 0) {
          for (const sl of snapEarnings) {
            const code = mapToEngineCode(String(sl.code || ''));
            engineItems[code] = round2(Number(engineItems[code] || 0) + Number(sl.monthly || 0));
          }
          if (Number(profileMeta.basicAmount || 0) > 0) {
            engineItems.BASE = Number(profileMeta.basicAmount);
          }
        } else {
          const basicFromMeta = Number(profileMeta.basicAmount || 0);
          const baseVal = basicFromMeta > 0 ? basicFromMeta : monthlyBasic;
          const transportVal = Math.max(0, round2(monthlyGrossBase - baseVal));
          engineItems.BASE = baseVal;
          if (transportVal > 0) engineItems.TRANSPORT = transportVal;
        }
        if (arrearsAmount > 0) {
          engineItems.SALARY_REMINDER = round2(Number(engineItems.SALARY_REMINDER || 0) + arrearsAmount);
        }

        engineResultForEmp = calculateEmployeePayroll(
          {
            emp: emp.employeeId,
            name: `${emp.firstName} ${emp.lastName}`.trim(),
            site,
            category: String(profileMeta.category || 'EMPLOYEE'),
            profile: String(profileMeta.profileGroup || ''),
            title: emp.designation || '',
            hireDate: emp.joiningDate ? emp.joiningDate.toISOString().slice(0, 10) : null,
            payMode: profileMeta.payMode || (emp.payrollProfile?.bankAccount ? 'BANK' : null),
            bank: emp.payrollProfile?.bankName || null,
            account: emp.payrollProfile?.bankAccount || null,
          },
          {
            items: engineItems,
            unpaidDays: lopDays,
            hours: otHours > 0 ? { OT1: otHours } : undefined,
            benefitInKind: Number(profileMeta.benefitInKind || 0),
            loan: emiDeduction,
          },
          DEFAULT_ENGINE_TABLES
        );
        engineResults.push(engineResultForEmp);

        monthlyGross = engineResultForEmp.cashGross;
        lopDeduction = round2(Math.max(0, monthlyGrossBase - (engineResultForEmp.itemsAfterAbsence - arrearsAmount)));
        otPay = engineResultForEmp.overtimePay;
        employerCharges = engineResultForEmp.erCharges;
        provisionAmount = engineResultForEmp.provision;

        for (const cl of engineResultForEmp.calcLines) {
          if (cl.payer === 'EE') {
            if (cl.kind === 'TAX') tds = round2(tds + cl.amount);
            else if (cl.kind === 'FEE') professionalTax = round2(professionalTax + cl.amount);
            else if (cl.kind === 'SOCIAL') socialEmployee = round2(socialEmployee + cl.amount);
            countryLines.push({
              code: cl.scheme,
              name: `${cl.nameEn} / ${cl.nameFr}`,
              section: 'DEDUCTION',
              amount: cl.amount,
            });
          } else if (cl.payer === 'ER') {
            countryLines.push({
              code: cl.scheme,
              name: `${cl.nameEn} / ${cl.nameFr}`,
              section: 'EMPLOYER_CONTRIBUTION',
              amount: cl.amount,
            });
          } else if (cl.payer === 'PROV') {
            countryLines.push({
              code: cl.scheme,
              name: `${cl.nameEn} / ${cl.nameFr}`,
              section: 'PROVISION',
              amount: cl.amount,
            });
          }
        }

        earnings = round2(engineResultForEmp.cashGross + claimsAmount);
        deductions = round2(engineResultForEmp.eeDeductions + emiDeduction);
        netPay = round2(Math.max(0, earnings - deductions));

        summary.engineByEmployee[emp.id] = {
          country: engineResultForEmp.country,
          currency: engineResultForEmp.currency,
          decimals: engineResultForEmp.decimals,
          payslipLanguage: engineResultForEmp.payslipLanguage,
          paidDays: engineResultForEmp.paidDays,
          daysBasis: engineResultForEmp.daysBasis,
          seniority: engineResultForEmp.seniority,
          taxablePay: engineResultForEmp.taxablePay,
          contribPay: engineResultForEmp.contribPay,
          erCharges: engineResultForEmp.erCharges,
          flatSocial: engineResultForEmp.flatSocial,
          flatTax: engineResultForEmp.flatTax,
          insurance: engineResultForEmp.insurance,
          payrollCost: engineResultForEmp.payrollCost,
          margin: engineResultForEmp.margin,
          vat: engineResultForEmp.vat,
          totalPayable: engineResultForEmp.totalPayable,
          clientDue: engineResultForEmp.clientDue,
          provision: engineResultForEmp.provision,
          payrollClientId: profileMeta.payrollClientId || null,
          payrollClientName: profileMeta.payrollClientName || profileMeta.companyName || null,
          companyName: site.companyName,
          siteName: site.siteName,
          calcLines: engineResultForEmp.calcLines,
        };
      } else {
        if (pack.features.lop !== 'N/A') {
          lopDays = await this.collectLopDays(emp.id, year, month);
          lopDeduction = round2(perDayRate * lopDays);
        }

        if (pack.features.otPay !== 'N/A') {
          otHours = await this.collectOtHours(tenantId, emp.id, year, month);
          const hourly = monthlyGrossBase / (otConfig.workingDays * otConfig.hoursPerDay);
          otPay = round2(otHours * hourly * otConfig.rateMultiplier);
        }

        claims = await prisma.expenseClaim.findMany({
          where: { tenantId, employeeId: emp.id, status: 'APPROVED' },
        });
        claimsAmount = round2(claims.reduce((s, c) => s + c.amount, 0));

        const revisions = await prisma.salaryRevision.findMany({
          where: { tenantId, employeeId: emp.id, status: 'APPLIED', arrearsAmount: { gt: 0 } },
        });
        for (const rev of revisions) {
          const revMonth = monthKey(rev.effectiveFrom);
          if (revMonth === period || (rev.arrearsMonths > 0 && revMonth <= period)) {
            const prior = await prisma.payrollPayslip.findFirst({
              where: { tenantId, employeeId: emp.id, arrearsAmount: { gt: 0 }, period: { lt: period } },
            });
            if (!prior && revMonth <= period) {
              arrearsAmount = round2(arrearsAmount + rev.arrearsAmount);
            }
          }
        }

        const loans = await prisma.employeeLoan.findMany({
          where: { tenantId, employeeId: emp.id, status: 'ACTIVE' },
        });
        for (const loan of loans) {
          if (period >= loan.startMonth) {
            const applied = await this.applyLoanEmi(loan.id, period);
            if (applied) emiDeduction = round2(emiDeduction + applied.deduct);
          }
        }

        const inv = await prisma.investmentDeclaration.findFirst({
          where: { tenantId, employeeId: emp.id, financialYear: fy, status: 'VERIFIED' },
        });
        const ytdTds = await prisma.payrollPayslip.aggregate({
          where: {
            tenantId,
            employeeId: emp.id,
            period: { gte: `${month >= 4 ? year : year - 1}-04`, lt: period },
          },
          _sum: { tds: true },
        });

        const stat = computeCountryStatutory({
          countryCode,
          monthlyGross: monthlyGrossBase,
          year,
          month,
          joiningDate: emp.joiningDate,
          taxRegime,
          annualRelief: inv?.tdsReliefAnnual || 0,
          tdsAlreadyDeductedYtd: ytdTds._sum.tds || 0,
          ptState: emp.payrollProfile?.ptState || 'MH',
          includeStatutoryBonus: true,
        });
        professionalTax = stat.localLevy;
        lwf = stat.lwf;
        statutoryBonus = stat.statutoryBonus;
        tds = stat.incomeTax;
        socialEmployee = stat.socialEmployee;
        employerCharges = stat.socialEmployer;
        countryLines = stat.lines;

        earnings = round2(monthlyGross + otPay + claimsAmount + arrearsAmount + statutoryBonus);
        deductions = round2(lopDeduction + emiDeduction + professionalTax + lwf + tds + socialEmployee);
        netPay = round2(Math.max(0, earnings - deductions));
      }

      // PAY-15 anomalies (common)
      if (netPay === 0 && !onHold) {
        varianceFlags.push({
          type: 'ZERO_NET',
          employeeId: emp.id,
          name: `${emp.firstName} ${emp.lastName}`,
          message: 'Zero net pay',
        });
      }
      const acct = emp.payrollProfile?.bankAccount;
      if (acct) {
        if (accountSeen.has(acct)) {
          varianceFlags.push({
            type: 'DUPLICATE_ACCOUNT',
            employeeId: emp.id,
            name: `${emp.firstName} ${emp.lastName}`,
            message: `Duplicate bank account with ${accountSeen.get(acct)}`,
          });
        } else {
          accountSeen.set(acct, emp.employeeId);
        }
      }
      const priorSlip = await prisma.payrollPayslip.findFirst({
        where: { tenantId, employeeId: emp.id, period: { lt: period }, onHold: false },
        orderBy: { period: 'desc' },
      });
      if (priorSlip && priorSlip.netPay > 0 && netPay > priorSlip.netPay * 1.5) {
        varianceFlags.push({
          type: 'BIG_JUMP',
          employeeId: emp.id,
          name: `${emp.firstName} ${emp.lastName}`,
          message: `Net pay jumped >50% vs ${priorSlip.period} (${priorSlip.netPay} → ${netPay})`,
          priorNet: priorSlip.netPay,
          netPay,
        });
      }

      const lines = isRuleEngine && engineResultForEmp
        ? [
            {
              code: 'COUNTRY',
              name: `Country pack ${pack.code} · ${engineResultForEmp.currency} · ${engineResultForEmp.payslipLanguage}`,
              section: 'INFO',
              amount: 0,
            },
            { code: 'GROSS', name: 'Gross pay / Salaire brut', section: 'EARNING', amount: engineResultForEmp.cashGross },
            ...(engineResultForEmp.seniority > 0
              ? [{ code: 'SENIORITY', name: "Seniority bonus / Prime d'ancienneté", section: 'EARNING', amount: engineResultForEmp.seniority }]
              : []),
            ...(otPay > 0
              ? [{ code: 'OT', name: `Overtime (${otHours}h)`, section: 'EARNING', amount: otPay }]
              : []),
            ...(claimsAmount > 0
              ? [{ code: 'CLAIM', name: 'Approved reimbursements / Remboursements', section: 'EARNING', amount: claimsAmount }]
              : []),
            ...(emiDeduction > 0
              ? [{ code: 'EMI', name: 'Loan / advance EMI / Avance & prêt', section: 'DEDUCTION', amount: emiDeduction }]
              : []),
            ...countryLines,
            { code: 'NET', name: onHold ? 'Net pay (ON HOLD)' : 'Net to pay / Net à payer', section: 'NET', amount: netPay },
          ]
        : [
            {
              code: 'COUNTRY',
              name: `Country pack ${pack.code} · ${pack.currency}`,
              section: 'INFO',
              amount: 0,
            },
            { code: 'GROSS', name: 'Monthly gross (from CTC)', section: 'EARNING', amount: isOffcycleBonus ? 0 : monthlyGross },
            { code: 'OT', name: `Overtime (${otHours}h × ${otConfig.rateMultiplier}x)`, section: 'EARNING', amount: otPay },
            { code: 'CLAIM', name: 'Approved reimbursements', section: 'EARNING', amount: claimsAmount },
            { code: 'ARREARS', name: 'Salary revision arrears', section: 'EARNING', amount: arrearsAmount },
            ...(isOffcycleBonus
              ? [
                  {
                    code: 'BONUS',
                    name: `${runType} payout`,
                    section: 'EARNING',
                    amount: statutoryBonus,
                  },
                ]
              : []),
            { code: 'LOP', name: `LOP / unpaid days (${lopDays})`, section: 'DEDUCTION', amount: lopDeduction },
            { code: 'EMI', name: 'Loan / advance EMI', section: 'DEDUCTION', amount: emiDeduction },
            ...countryLines,
            { code: 'NET', name: onHold ? 'Net pay (ON HOLD)' : 'Net pay', section: 'NET', amount: netPay },
          ];

      await prisma.payrollPayslip.create({
        data: {
          tenantId,
          runId: run.id,
          employeeId: emp.id,
          period,
          monthlyGross: isOffcycleBonus ? statutoryBonus : monthlyGross,
          lopDays,
          lopDeduction,
          otHours,
          otPay,
          claimsAmount,
          arrearsAmount,
          emiDeduction,
          professionalTax,
          lwf,
          statutoryBonus,
          tds,
          taxRegime,
          otherDeductions: socialEmployee,
          netPay,
          onHold,
          holdReason,
          lines,
        },
      });

      if (!isOffcycleBonus && claims.length) {
        await prisma.expenseClaim.updateMany({
          where: { id: { in: claims.map((c) => c.id) } },
          data: { status: 'PAID', payrollRunId: run.id, payrollMonth: period },
        });
      }

      if (!onHold) {
        totalGross = round2(totalGross + earnings);
        totalDeductions = round2(totalDeductions + deductions);
        totalNet = round2(totalNet + netPay);
      }
      summary.lopTotal = round2(summary.lopTotal + lopDeduction);
      summary.otTotal = round2(summary.otTotal + otPay);
      summary.claimsTotal = round2(summary.claimsTotal + claimsAmount);
      summary.emiTotal = round2(summary.emiTotal + emiDeduction);
      summary.ptTotal = round2(summary.ptTotal + professionalTax);
      summary.lwfTotal = round2(summary.lwfTotal + lwf);
      summary.bonusTotal = round2(summary.bonusTotal + statutoryBonus);
      summary.arrearsTotal = round2(summary.arrearsTotal + arrearsAmount);
      summary.tdsTotal = round2(summary.tdsTotal + tds);
      summary.employerChargesTotal = round2(summary.employerChargesTotal + employerCharges);
      summary.provisionTotal = round2(summary.provisionTotal + provisionAmount);
      if (engineResultForEmp) {
        summary.clientDueTotal = round2(summary.clientDueTotal + engineResultForEmp.clientDue);
      }
    }

    summary.currencies = Array.from(currencySet);
    summary.primaryCurrency = summary.currencies.length === 1 ? summary.currencies[0] : (summary.currencies[0] || 'INR');
    if (engineResults.length > 0) {
      summary.engineChecks = runPreApprovalChecks(engineResults, DEFAULT_ENGINE_TABLES);
      summary.engineStatutoryDue = buildStatutoryDue(engineResults, DEFAULT_ENGINE_TABLES);
      summary.engineClientSheet = buildClientSheet(engineResults);
    }

    const varianceReport = {
      flagCount: varianceFlags.length,
      flags: varianceFlags,
      checkedAt: new Date().toISOString(),
    };

    run = await prisma.payrollRun.update({
      where: { id: run.id },
      data: {
        status: 'LOCKED',
        checklist,
        varianceReport,
        heldEmployeeIds,
        employeeCount: employees.length,
        totalGross,
        totalDeductions,
        totalNet,
        summary,
        runByUserId: opts?.runByUserId,
        runAt: new Date(),
      },
      include: {
        payslips: {
          include: {
            employee: {
              select: { id: true, firstName: true, lastName: true, employeeId: true, department: true },
            },
          },
        },
      },
    });

    // Item 6: Auto-generate & store full printable HTML payslip for every employee in the run
    let payslipsGenerated = 0;
    const runSlips: any[] = Array.isArray((run as any).payslips) ? (run as any).payslips : [];
    try {
      const { PayrollAdvancedService } = await import('./payroll-advanced.service');
      for (const slip of runSlips) {
        try {
          await PayrollAdvancedService.generatePayslipHtml(tenantId, slip.id);
          payslipsGenerated++;
        } catch (err: any) {
          logger.warn('payroll.payslip.autogen_failed', { tenantId, runId: run.id, payslipId: slip.id, error: err?.message });
        }
      }
      if (payslipsGenerated > 0) {
        summary.payslipsGenerated = payslipsGenerated;
        summary.payslipsReady = payslipsGenerated === runSlips.length;
        await prisma.payrollRun.update({
          where: { id: run.id },
          data: { summary },
        });
      }
    } catch (err: any) {
      logger.warn('payroll.payslip.autogen_batch_failed', { tenantId, runId: run.id, error: err?.message });
    }

    await prisma.payrollAuditLog.create({
      data: {
        tenantId,
        action: 'RUN',
        period,
        entityId: run.id,
        actorId: opts?.runByUserId,
        detail: {
          code,
          runType,
          employeeCount: employees.length,
          payslipsGenerated,
          totalNet,
          held: heldEmployeeIds.length,
        },
      },
    });

    logger.info('payroll.run.completed', {
      tenantId,
      period,
      code,
      runType,
      employees: employees.length,
      payslipsGenerated,
      totalNet,
    });
    return { ...run, payslipsGenerated };
  }

  static async listRuns(tenantId: string) {
    return prisma.payrollRun.findMany({
      where: { tenantId },
      orderBy: { period: 'desc' },
      include: { _count: { select: { payslips: true } } },
    });
  }

  static async getRun(tenantId: string, runId: string) {
    const run = await prisma.payrollRun.findFirst({
      where: { id: runId, tenantId },
      include: {
        payslips: {
          include: {
            employee: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                employeeId: true,
                department: true,
                designation: true,
                joiningDate: true,
                customFields: true,
                location: { select: { name: true } },
                compensation: { select: { anchorType: true, anchorValue: true } },
              },
            },
          },
          orderBy: { netPay: 'desc' },
        },
      },
    });
    if (!run) throw new Error('Payroll run not found');

    // Enrich each payslip with full Africa Access-style register columns (real DB data).
    const [year, month] = periodParts(run.period).year
      ? [periodParts(run.period).year, periodParts(run.period).month]
      : [new Date().getUTCFullYear(), new Date().getUTCMonth() + 1];
    const calDays = daysInMonth(year, month);
    const monthStart = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
    const monthEnd = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));
    const empIds = run.payslips.map((p) => p.employeeId).filter(Boolean);

    const [tenantDoc, revisions, leaves, attendance] = await Promise.all([
      prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }).catch(() => null),
      empIds.length
        ? prisma.salaryRevision
            .findMany({
              where: { tenantId, employeeId: { in: empIds } },
              orderBy: { effectiveFrom: 'desc' },
            })
            .catch(() => [] as any[])
        : Promise.resolve([] as any[]),
      empIds.length
        ? prisma.leave
            .findMany({
              where: {
                employeeId: { in: empIds },
                status: 'APPROVED',
                startDate: { lte: monthEnd },
                endDate: { gte: monthStart },
              },
            })
            .catch(() => [] as any[])
        : Promise.resolve([] as any[]),
      empIds.length
        ? prisma.attendance
            .findMany({
              where: {
                employeeId: { in: empIds },
                date: { gte: monthStart, lte: monthEnd },
              },
              select: { employeeId: true, status: true },
            })
            .catch(() => [] as any[])
        : Promise.resolve([] as any[]),
    ]);

    const latestRevByEmp = new Map<string, any>();
    for (const r of revisions) {
      if (!latestRevByEmp.has(r.employeeId)) latestRevByEmp.set(r.employeeId, r);
    }

    const absentByEmp = new Map<string, number>();
    const presentByEmp = new Map<string, number>();
    for (const a of attendance) {
      const st = String(a.status || '').toUpperCase();
      if (st === 'ABSENT') {
        absentByEmp.set(a.employeeId, (absentByEmp.get(a.employeeId) || 0) + 1);
      } else if (st === 'PRESENT' || st === 'LATE' || st === 'HALFDAY') {
        presentByEmp.set(a.employeeId, (presentByEmp.get(a.employeeId) || 0) + (st === 'HALFDAY' ? 0.5 : 1));
      }
    }

    const leaveDaysByEmp = new Map<string, { annual: number; unpaid: number; notes: string[] }>();
    const fmtShortDate = (d: Date) =>
      `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
    for (const lv of leaves) {
      const s = lv.startDate > monthStart ? lv.startDate : monthStart;
      const e = lv.endDate < monthEnd ? lv.endDate : monthEnd;
      const overlap = Math.max(0, Math.floor((e.getTime() - s.getTime()) / 86_400_000) + 1);
      const bucket = leaveDaysByEmp.get(lv.employeeId) || { annual: 0, unpaid: 0, notes: [] };
      const t = String(lv.type || '').toUpperCase();
      if (t === 'LOSS_OF_PAY') {
        bucket.unpaid += overlap;
      } else {
        bucket.annual += overlap;
        bucket.notes.push(
          `${t === 'EARNED' ? 'Annual leave' : t === 'SICK' ? 'Sick leave' : 'Leave'} from ${fmtShortDate(lv.startDate)} to ${fmtShortDate(lv.endDate)}.`
        );
      }
      leaveDaysByEmp.set(lv.employeeId, bucket);
    }

    const summary = (run.summary || {}) as Record<string, any>;
    const engineByEmp = (summary.engineByEmployee || {}) as Record<string, any>;
    const payrollProfilesForRun = await prisma.employeePayrollProfile
      .findMany({
        where: { tenantId },
        select: { employeeId: true, taxIds: true },
      })
      .catch(() => []);
    const clientByEmp = new Map<string, { id: string | null; name: string | null }>();
    for (const pr of payrollProfilesForRun as any[]) {
      const m = (pr.taxIds || {}) as Record<string, any>;
      clientByEmp.set(pr.employeeId, {
        id: m.payrollClientId || null,
        name: m.payrollClientName || m.companyName || null,
      });
    }

    const masterRows = run.payslips.map((p: any, idx: number) => {
      const emp = p.employee || {};
      const cf = (emp.customFields || {}) as Record<string, any>;
      const eng = engineByEmp[p.employeeId] || {};
      const rev = latestRevByEmp.get(p.employeeId) || null;
      const lvInfo = leaveDaysByEmp.get(p.employeeId) || { annual: 0, unpaid: 0, notes: [] };
      const absentDays = absentByEmp.get(p.employeeId) || 0;
      const presentDays = presentByEmp.get(p.employeeId) || 0;

      // Determine contract monthly salary vs previous salary / increase
      const comp = emp.compensation;
      const contractMonthly = comp
        ? comp.anchorType === 'ANNUAL_CTC'
          ? round2(comp.anchorValue / 12)
          : round2(comp.anchorValue)
        : round2(p.monthlyGross || 0);
      const previousSalary = rev ? round2((rev.previousCtc || 0) / 12) : 0;
      const increaseAmount = rev ? round2(rev.monthlyDiff || 0) : 0;

      // Separate social/CNPS vs taxes & funds using real payslip breakdown lines
      const lines = Array.isArray(p.lines) ? p.lines : [];
      let cnpsEe = 0;
      let cnpsEr = 0;
      let otherTaxAndFunds = 0;
      for (const l of lines) {
        const code = String(l?.code || '').toUpperCase();
        const name = String(l?.name || '').toUpperCase();
        const amt = Number(l?.amount || 0);
        const sec = String(l?.section || '').toUpperCase();
        if (sec === 'DEDUCTION' || sec === 'EMPLOYER_CONTRIBUTION') {
          const isCnps = /CNPS|PF|PENSION|SOCIAL|EPF|ESIC|RPS/.test(code) || /CNPS|PENSION|SOCIAL|EPF|ESIC/.test(name);
          if (isCnps) {
            if (sec === 'EMPLOYER_CONTRIBUTION') cnpsEr = round2(cnpsEr + amt);
            else cnpsEe = round2(cnpsEe + amt);
          } else {
            otherTaxAndFunds = round2(otherTaxAndFunds + amt);
          }
        }
      }

      // Fallback if older slip had no tagged section lines
      if (lines.length === 0 || (cnpsEe === 0 && cnpsEr === 0 && otherTaxAndFunds === 0)) {
        cnpsEr = round2(Number(eng.erCharges || 0) + Number(eng.flatSocial || 0));
        otherTaxAndFunds = round2(
          Number(p.tds || 0) + Number(p.professionalTax || 0) + Number(p.lwf || 0) + Number(eng.flatTax || 0)
        );
      }

      const insuranceAmount = round2(Number(eng.insurance || 0));
      const marginAmount = round2(Number(eng.margin || 0));
      const vatAmount = round2(Number(eng.vat || 0));
      const allowancesBonuses = round2(Number(p.statutoryBonus || 0) + Number(p.claimsAmount || 0) + Number(p.arrearsAmount || 0));
      const extraPay = round2(Number(p.otPay || 0) + Number(p.claimsAmount || 0) + Number(p.arrearsAmount || 0));
      const extraDays = Number(p.otHours || 0) >= 8 ? round2(Number(p.otHours) / 8) : 0;
      const lopDays = round2(Math.max(Number(p.lopDays || 0), lvInfo.unpaid));
      const daysBasis = Number(eng.daysBasis || calDays);
      const paidSalaryDays =
        eng.paidDays !== undefined && eng.paidDays !== null
          ? round2(Number(eng.paidDays) + extraDays)
          : round2(Math.max(0, daysBasis - absentDays - lopDays + extraDays));

      const cnpsTotal = round2(cnpsEe + cnpsEr);
      const advancesDeducted = round2(Number(p.emiDeduction || 0));
      const netSalary = round2(Number(p.netPay || 0));
      const payrollCost = round2(
        eng.payrollCost && Number(eng.payrollCost) > 0
          ? Number(eng.payrollCost)
          : netSalary + cnpsTotal + otherTaxAndFunds + insuranceAmount
      );
      const totalPayable = round2(payrollCost + marginAmount + vatAmount);
      const nationality =
        cf.nationality ||
        (cf.country === 'Cameroon' || eng.country === 'CM'
          ? 'Cameroonian'
          : cf.country === 'Chad' || eng.country === 'TD'
            ? 'Chadian'
            : cf.country === 'India' || eng.country === 'IN'
              ? 'Indian'
              : cf.country || eng.country || '—');
      const locationName = emp.location?.name || eng.siteName || '—';
      const remarksParts = [...lvInfo.notes];
      if (p.onHold) remarksParts.push(`ON HOLD${p.holdReason ? `: ${p.holdReason}` : ''}`);
      if (advancesDeducted > 0) remarksParts.push(`Advance/EMI deducted`);

      const snapLinesArr = Array.isArray((comp?.computedSnapshot as any)?.lines)
        ? ((comp?.computedSnapshot as any).lines as any[])
        : [];
      const findEarning = (re: RegExp) =>
        round2(
          snapLinesArr
            .filter((l: any) => l?.section === 'EARNING' && re.test(`${l?.code || ''} ${l?.name || ''}`))
            .reduce((acc: number, l: any) => acc + Number(l?.monthly || 0), 0)
        );
      const basicSalary = findEarning(/\b(BASE|BASIC|SALAIRE DE BASE)\b/i);
      const additionalSalary = findEarning(/\b(ADDITIONAL|SURSALAIRE|SPECIAL)\b/i);
      const transportAllowance = findEarning(/\b(TRANSPORT|CONVEYANCE)\b/i);
      const seniorityBonus = round2(
        Number(
          eng.seniority ??
            lines.find((l: any) => String(l?.code || '').toUpperCase() === 'SENIORITY')?.amount ??
            0
        )
      );

      let cnpsPensionEe = 0;
      let irpp = 0;
      let cac = 0;
      let cfcEe = 0;
      let rav = 0;
      let tdl = 0;
      let otherEe = 0;
      let cnpsPensionEr = 0;
      let cnpsFamilyEr = 0;
      let workAccidentEr = 0;
      let cfcEr = 0;
      let fneEr = 0;
      let otherEr = 0;

      for (const l of lines) {
        const c = String(l?.code || '').toUpperCase();
        const nm = String(l?.name || '').toUpperCase();
        const amt = round2(Number(l?.amount || 0));
        const sec = String(l?.section || '').toUpperCase();
        if (sec === 'DEDUCTION') {
          if (/CM_PVID|CNPS_EE|PVID_EE/.test(c) || /CNPS PENSION/.test(nm)) cnpsPensionEe = round2(cnpsPensionEe + amt);
          else if (/IRPP|TDS/.test(c) || /IRPP|INCOME TAX/.test(nm)) irpp = round2(irpp + amt);
          else if (/CAC/.test(c) || /COUNCIL SURCHARGE|\bCAC\b/.test(nm)) cac = round2(cac + amt);
          else if (/CFC/.test(c) || /CREDIT FONCIER|CRÉDIT FONCIER/.test(nm)) cfcEe = round2(cfcEe + amt);
          else if (/RAV/.test(c) || /AUDIOVISUAL|\bRAV\b/.test(nm)) rav = round2(rav + amt);
          else if (/TDL/.test(c) || /LOCAL DEVELOPMENT|\bTDL\b/.test(nm)) tdl = round2(tdl + amt);
          else if (!/EMI|LOAN|LOP/.test(c)) otherEe = round2(otherEe + amt);
        } else if (sec === 'EMPLOYER_CONTRIBUTION') {
          if (/PVID|CNPS_ER|PENSION/.test(c) || /CNPS PENSION/.test(nm)) cnpsPensionEr = round2(cnpsPensionEr + amt);
          else if (/CM_PF|\bPF\b|FAMILY/.test(c) || /FAMILY BENEFIT/.test(nm)) cnpsFamilyEr = round2(cnpsFamilyEr + amt);
          else if (/CM_AT|\bAT\b|ACCIDENT/.test(c) || /WORK ACCIDENT/.test(nm)) workAccidentEr = round2(workAccidentEr + amt);
          else if (/CFC/.test(c) || /CREDIT FONCIER|CRÉDIT FONCIER/.test(nm)) cfcEr = round2(cfcEr + amt);
          else if (/FNE/.test(c) || /EMPLOYMENT FUND|\bFNE\b/.test(nm)) fneEr = round2(fneEr + amt);
          else otherEr = round2(otherEr + amt);
        }
      }
      const totalEeDeductions = round2(cnpsPensionEe + irpp + cac + cfcEe + rav + tdl + otherEe + advancesDeducted);
      const totalErContributions = round2(cnpsPensionEr + cnpsFamilyEr + workAccidentEr + cfcEr + fneEr + otherEr);
      const otherEarnings = round2(
        Math.max(0, Number(p.monthlyGross || 0) - basicSalary - additionalSalary - transportAllowance - seniorityBonus)
      );

      return {
        sn: idx + 1,
        payslipId: p.id,
        employeeId: p.employeeId,
        employeeCode: emp.employeeId || '',
        name: `${emp.firstName || ''} ${emp.lastName || ''}`.trim() || 'Employee',
        nationality,
        location: locationName,
        designation: emp.designation || emp.department || '—',
        dateOfIncrease: rev?.effectiveFrom ? new Date(rev.effectiveFrom).toISOString().slice(0, 10) : null,
        previousSalary,
        increaseAmount,
        monthlySalary: contractMonthly,
        allowancesBonuses,
        daysInMonth: daysBasis,
        presentDays,
        absentDays,
        lopDays,
        annualLeaveDays: lvInfo.annual,
        extraDays,
        paidSalaryDays,
        extraPay,
        grossPay: round2(Number(p.monthlyGross || 0)),
        netSalary,
        cnpsEe,
        cnpsEr,
        cnpsTotal,
        taxesAndFunds: otherTaxAndFunds,
        insuranceAmount,
        payrollCost,
        marginAmount,
        vatAmount,
        totalPayable,
        advancesDeducted,
        netToPayEmployee: netSalary,
        remarks: remarksParts.join(' '),
        onHold: Boolean(p.onHold),
        currency: eng.currency || summary.primaryCurrency || 'INR',
        clientId: eng.payrollClientId || clientByEmp.get(p.employeeId)?.id || null,
        clientName: eng.payrollClientName || clientByEmp.get(p.employeeId)?.name || eng.companyName || null,
        breakdown: {
          basicSalary,
          additionalSalary,
          transportAllowance,
          seniorityBonus,
          otherEarnings,
          cnpsPensionEe,
          irpp,
          cac,
          cfcEe,
          rav,
          tdl,
          otherEe,
          totalEeDeductions,
          cnpsPensionEr,
          cnpsFamilyEr,
          workAccidentEr,
          cfcEr,
          fneEr,
          otherEr,
          totalErContributions,
        },
      };
    });

    return {
      ...run,
      companyName: tenantDoc?.name || summary.companyName || 'Company',
      masterSheet: {
        companyName: tenantDoc?.name || summary.companyName || 'Company',
        period: run.period,
        currency: summary.primaryCurrency || 'INR',
        status: run.status,
        daysInMonth: calDays,
        rows: masterRows,
      },
    };
  }

  static async markRunPaid(tenantId: string, runId: string) {
    const run = await prisma.payrollRun.findFirst({ where: { id: runId, tenantId } });
    if (!run) throw new Error('Payroll run not found');
    return prisma.payrollRun.update({
      where: { id: runId },
      data: { status: 'PAID', paidAt: new Date() },
    });
  }

  /** Per-employee payroll dossier: structure, payslip timeline, current vs last month */
  static async getEmployeePayrollDossier(tenantId: string, employeeId: string) {
    const employee = await prisma.employee.findFirst({
      where: { id: employeeId, tenantId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        employeeId: true,
        department: true,
        designation: true,
        joiningDate: true,
        status: true,
        email: true,
      },
    });
    if (!employee) throw new Error('Employee not found');

    const [compensation, payrollProfile, payslips, revisions, loans, claims, holds] = await Promise.all([
      prisma.employeeCompensation.findFirst({
        where: { employeeId, tenantId },
        include: { complianceProfile: true },
      }),
      prisma.employeePayrollProfile.findFirst({ where: { employeeId, tenantId } }),
      prisma.payrollPayslip.findMany({
        where: { tenantId, employeeId },
        include: {
          run: {
            select: {
              id: true,
              code: true,
              period: true,
              runType: true,
              status: true,
              paidAt: true,
              runAt: true,
            },
          },
        },
        orderBy: [{ period: 'desc' }, { createdAt: 'desc' }],
      }),
      prisma.salaryRevision.findMany({
        where: { tenantId, employeeId },
        orderBy: { effectiveFrom: 'desc' },
      }),
      prisma.employeeLoan.findMany({
        where: { tenantId, employeeId },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.expenseClaim.findMany({
        where: { tenantId, employeeId },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      prisma.salaryHold.findMany({
        where: { tenantId, employeeId },
        orderBy: { period: 'desc' },
      }),
    ]);

    const regularSlips = payslips.filter((p) => (p.run?.runType || 'REGULAR') === 'REGULAR');
    const current = regularSlips[0] || payslips[0] || null;
    const previous =
      regularSlips.find((p) => current && p.id !== current.id && p.period !== current.period) ||
      payslips.find((p) => current && p.id !== current.id) ||
      null;

    const comparison = current
      ? {
          currentPeriod: current.period,
          previousPeriod: previous?.period || null,
          netPay: {
            current: current.netPay,
            previous: previous?.netPay ?? null,
            delta: previous ? round2(current.netPay - previous.netPay) : null,
          },
          gross: {
            current: current.monthlyGross,
            previous: previous?.monthlyGross ?? null,
            delta: previous ? round2(current.monthlyGross - previous.monthlyGross) : null,
          },
          deductions: {
            current: round2(
              (current.lopDeduction || 0) +
                (current.emiDeduction || 0) +
                (current.professionalTax || 0) +
                (current.lwf || 0) +
                (current.tds || 0) +
                (current.otherDeductions || 0)
            ),
            previous: previous
              ? round2(
                  (previous.lopDeduction || 0) +
                    (previous.emiDeduction || 0) +
                    (previous.professionalTax || 0) +
                    (previous.lwf || 0) +
                    (previous.tds || 0) +
                    (previous.otherDeductions || 0)
                )
              : null,
          },
          lopDays: { current: current.lopDays, previous: previous?.lopDays ?? null },
          otPay: { current: current.otPay, previous: previous?.otPay ?? null },
          runStatus: current.run?.status || null,
          paidAt: current.run?.paidAt || null,
          onHold: current.onHold,
        }
      : null;

    const paidSlips = payslips.filter(
      (p) => !p.onHold && (p.run?.status === 'PAID' || Boolean(p.run?.paidAt))
    );
    const ytdNetPayable = round2(
      payslips.filter((p) => !p.onHold).reduce((s, p) => s + (p.netPay || 0), 0)
    );
    const ytdNetCredited = round2(
      paidSlips.reduce((s, p) => s + (p.netPay || 0), 0)
    );
    const ytdGross = round2(payslips.reduce((s, p) => s + (p.monthlyGross || 0), 0));
    const creditedCount = paidSlips.length;
    const processedCount = payslips.length;

    const timeline: Array<{
      at: string;
      type: string;
      title: string;
      amount?: number | null;
      meta?: string;
      status?: string;
    }> = [];

    for (const p of payslips) {
      timeline.push({
        at: p.run?.paidAt?.toISOString() || p.run?.runAt?.toISOString() || p.createdAt.toISOString(),
        type: 'PAYSLIP',
        title: `${p.run?.runType || 'REGULAR'} · ${p.period}`,
        amount: p.netPay,
        meta: `Gross ${p.monthlyGross} · LOP ${p.lopDays}d · OT ${p.otHours}h${p.onHold ? ' · ON HOLD' : ''}`,
        status: p.run?.status || 'DRAFT',
      });
    }
    for (const r of revisions) {
      timeline.push({
        at: (r.effectiveFrom || r.createdAt).toISOString(),
        type: 'REVISION',
        title: `CTC revision · ${r.previousCtc} → ${r.newCtc}`,
        amount: r.arrearsAmount,
        meta: r.reason || `${r.arrearsMonths || 0} mo arrears`,
        status: 'APPLIED',
      });
    }
    timeline.sort((a, b) => String(b.at).localeCompare(String(a.at)));

    const snapshot = (compensation?.computedSnapshot || null) as any;

    // Enrich each monthly payslip with real working days, attendance, late marks, leaves & holidays
    const validPeriods = Array.from(
      new Set(payslips.map((p) => String(p.period || '')).filter((p) => /^\d{4}-\d{2}$/.test(p)))
    );
    const [attAll, lvAll, holAll] = validPeriods.length
      ? await Promise.all([
          prisma.attendance
            .findMany({
              where: { employeeId },
              select: { date: true, status: true },
            })
            .catch(() => [] as any[]),
          prisma.leave
            .findMany({
              where: { employeeId, status: 'APPROVED' },
              select: { startDate: true, endDate: true, type: true },
            })
            .catch(() => [] as any[]),
          prisma.holiday
            .findMany({
              where: { tenantId },
              select: { date: true },
            })
            .catch(() => [] as any[]),
        ])
      : [[] as any[], [] as any[], [] as any[]];

    const buildPeriodAttSummary = (period: string, fallbackUnpaid: number) => {
      if (!/^\d{4}-\d{2}$/.test(period)) {
        return {
          daysInMonth: 30,
          workingDays: 22,
          presentDays: 0,
          lateDays: 0,
          halfDays: 0,
          absentDays: 0,
          leaveDays: 0,
          unpaidDays: fallbackUnpaid,
          holidays: 0,
          payableDays: 0,
        };
      }
      const [ys, ms] = period.split('-');
      const yr = Number(ys);
      const mo = Number(ms);
      const dim = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
      const mStart = new Date(Date.UTC(yr, mo - 1, 1, 0, 0, 0, 0));
      const mEnd = new Date(Date.UTC(yr, mo, 0, 23, 59, 59, 999));

      const holKeys = new Set<string>();
      for (const h of holAll) {
        const hd = new Date(h.date);
        if (hd >= mStart && hd <= mEnd) {
          holKeys.add(`${hd.getUTCFullYear()}-${String(hd.getUTCMonth() + 1).padStart(2, '0')}-${String(hd.getUTCDate()).padStart(2, '0')}`);
        }
      }
      let workingDays = 0;
      for (let d = 1; d <= dim; d++) {
        const dt = new Date(Date.UTC(yr, mo - 1, d));
        const dow = dt.getUTCDay();
        const key = `${yr}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        if (dow !== 0 && dow !== 6 && !holKeys.has(key)) workingDays++;
      }

      let presentDays = 0;
      let lateDays = 0;
      let halfDays = 0;
      let absentDays = 0;
      for (const a of attAll) {
        const ad = new Date(a.date);
        if (ad < mStart || ad > mEnd) continue;
        const st = String(a.status || '').toUpperCase();
        if (st === 'PRESENT') presentDays += 1;
        else if (st === 'LATE') {
          presentDays += 1;
          lateDays += 1;
        } else if (st === 'HALFDAY') {
          presentDays += 0.5;
          halfDays += 1;
        } else if (st === 'ABSENT') {
          absentDays += 1;
        }
      }

      let leaveDays = 0;
      let unpaidLeaveDays = 0;
      for (const lv of lvAll) {
        const s = lv.startDate > mStart ? lv.startDate : mStart;
        const e = lv.endDate < mEnd ? lv.endDate : mEnd;
        if (e < s) continue;
        const overlap = Math.floor((e.getTime() - s.getTime()) / 86_400_000) + 1;
        if (String(lv.type || '').toUpperCase() === 'LOSS_OF_PAY') unpaidLeaveDays += overlap;
        else leaveDays += overlap;
      }

      const unpaidDays = Math.max(unpaidLeaveDays, Number(fallbackUnpaid || 0));
      const payableDays = Math.max(0, workingDays - absentDays - unpaidDays);
      return {
        daysInMonth: dim,
        workingDays,
        presentDays: round2(presentDays),
        lateDays,
        halfDays,
        absentDays,
        leaveDays,
        unpaidDays,
        holidays: holKeys.size,
        payableDays: round2(payableDays),
      };
    };

    return {
      employee,
      structure: compensation
        ? {
            id: compensation.id,
            complianceProfileId: compensation.complianceProfileId,
            structureName: compensation.complianceProfile?.name || null,
            country: compensation.complianceProfile?.country || null,
            currencyCode: compensation.currencyCode,
            anchorType: compensation.anchorType,
            anchorValue: compensation.anchorValue,
            annualGross:
              snapshot?.annualGross ??
              snapshot?.totals?.annualGross ??
              (compensation.anchorType === 'MONTHLY_GROSS' || compensation.anchorType === 'MONTHLY_CTC'
                ? round2((compensation.anchorValue || 0) * 12)
                : compensation.anchorValue),
            annualCtc:
              snapshot?.annualCtc ??
              snapshot?.totals?.annualCtc ??
              (compensation.anchorType === 'MONTHLY_GROSS' || compensation.anchorType === 'MONTHLY_CTC'
                ? round2((compensation.anchorValue || 0) * 12)
                : compensation.anchorValue),
            annualEmployerCost:
              snapshot?.annualCtc ??
              snapshot?.totals?.annualCtc ??
              null,
            monthlyEmployerCost:
              snapshot?.monthlyCtc ??
              snapshot?.totals?.monthlyCtc ??
              null,
            monthlyGross:
              snapshot?.monthlyGross ??
              snapshot?.totals?.monthlyGross ??
              (compensation.anchorType === 'MONTHLY_GROSS' || compensation.anchorType === 'MONTHLY_CTC'
                ? compensation.anchorValue
                : round2((compensation.anchorValue || 0) / 12)),
            monthlyNet: snapshot?.monthlyNet ?? snapshot?.totals?.monthlyNet ?? null,
            monthlyDeductions: snapshot?.monthlyDeductions ?? snapshot?.totals?.monthlyDeductions ?? null,
            components: snapshot?.components || compensation.complianceProfile?.components || [],
            effectiveFrom: compensation.effectiveFrom,
          }
        : null,
      payrollProfile,
      comparison,
      ytd: {
        net: ytdNetPayable,
        netPayable: ytdNetPayable,
        netCredited: ytdNetCredited,
        gross: ytdGross,
        creditedCount,
        processedCount,
      },
      timeline: timeline.slice(0, 40),
      payslips: payslips.map((p) => {
        const lines = Array.isArray(p.lines) ? (p.lines as any[]) : [];
        const dedLinesSum = lines
          .filter((l) => l?.section === 'DEDUCTION')
          .reduce((s, l) => s + Number(l?.amount || 0), 0);
        const fallbackDed =
          Number(p.lopDeduction || 0) +
          Number(p.emiDeduction || 0) +
          Number(p.professionalTax || 0) +
          Number(p.lwf || 0) +
          Number(p.tds || 0) +
          Number((p as any).otherDeductions || 0);
        const totalDeductions = round2(dedLinesSum > 0 ? dedLinesSum : fallbackDed);
        const employerCharges = round2(
          lines
            .filter((l) => l?.section === 'EMPLOYER_CONTRIBUTION')
            .reduce((s, l) => s + Number(l?.amount || 0), 0)
        );
        const seniorityBonus = round2(
          lines
            .filter((l) => String(l?.code || '').toUpperCase() === 'SENIORITY')
            .reduce((s, l) => s + Number(l?.amount || 0), 0)
        );
        return {
          id: p.id,
          period: p.period,
          runId: p.runId,
          runCode: p.run?.code,
          runType: p.run?.runType,
          runStatus: p.run?.status,
          paidAt: p.run?.paidAt,
          monthlyGross: p.monthlyGross,
          seniorityBonus,
          otherDeductions: Number((p as any).otherDeductions || 0),
          totalDeductions,
          employerCharges,
          netPay: p.netPay,
          lopDays: p.lopDays,
          lopDeduction: p.lopDeduction,
          otHours: p.otHours,
          otPay: p.otPay,
          claimsAmount: p.claimsAmount,
          arrearsAmount: p.arrearsAmount,
          emiDeduction: p.emiDeduction,
          professionalTax: p.professionalTax,
          lwf: p.lwf,
          tds: p.tds,
          onHold: p.onHold,
          lines: p.lines,
          attendanceSummary: buildPeriodAttSummary(String(p.period || ''), Number(p.lopDays || 0)),
        };
      }),
      revisions,
      loans,
      claims,
      holds,
    };
  }

  static async listEmployeePayrollSummaries(tenantId: string) {
    const employees = await prisma.employee.findMany({
      where: { tenantId, status: { in: ['ACTIVE', 'ON_LEAVE'] } },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        employeeId: true,
        department: true,
        designation: true,
        status: true,
        compensation: {
          select: {
            anchorType: true,
            anchorValue: true,
            currencyCode: true,
            complianceProfile: { select: { id: true, name: true, country: true } },
            computedSnapshot: true,
          },
        },
        payrollProfile: { select: { countryCode: true, taxRegime: true, bankAccount: true } },
      },
      orderBy: { firstName: 'asc' },
    });

    const slips = await prisma.payrollPayslip.findMany({
      where: { tenantId, employeeId: { in: employees.map((e) => e.id) } },
      include: { run: { select: { status: true, runType: true, paidAt: true } } },
      orderBy: { period: 'desc' },
    });

    const latestByEmp = new Map<string, (typeof slips)[0]>();
    for (const s of slips) {
      if (!latestByEmp.has(s.employeeId)) latestByEmp.set(s.employeeId, s);
    }

    return employees.map((e) => {
      const snap = e.compensation?.computedSnapshot as any;
      const latest = latestByEmp.get(e.id);
      const anchorType = (e.compensation as any)?.anchorType || 'ANNUAL_CTC';
      const anchorValue = e.compensation?.anchorValue ?? null;
      const annualCtc =
        snap?.annualCtc ??
        snap?.totals?.annualCtc ??
        (anchorValue != null
          ? anchorType === 'MONTHLY_GROSS' || anchorType === 'MONTHLY_CTC'
            ? round2(anchorValue * 12)
            : anchorValue
          : null);
      const monthlyGross =
        snap?.monthlyGross ??
        snap?.totals?.monthlyGross ??
        (anchorValue != null
          ? anchorType === 'MONTHLY_GROSS' || anchorType === 'MONTHLY_CTC'
            ? anchorValue
            : round2(anchorValue / 12)
          : null);
      const monthlyNet = snap?.monthlyNet ?? snap?.totals?.monthlyNet ?? null;
      const structCountry = e.compensation?.complianceProfile?.country || null;
      return {
        id: e.id,
        name: `${e.firstName || ''} ${e.lastName || ''}`.trim(),
        code: e.employeeId,
        department: e.department,
        designation: e.designation,
        status: e.status,
        structureName: e.compensation?.complianceProfile?.name || null,
        structureCountry: structCountry,
        anchorType,
        annualCtc,
        monthlyGross,
        monthlyNet,
        currencyCode: e.compensation?.currencyCode || 'INR',
        countryCode: e.payrollProfile?.countryCode || (structCountry ? normalizeCountryCode(structCountry) : null),
        latestPeriod: latest?.period || null,
        latestNet: latest?.netPay ?? null,
        latestStatus: latest?.run?.status || null,
        credited: Boolean(latest?.run?.paidAt || latest?.run?.status === 'PAID'),
        hasStructure: Boolean(e.compensation?.complianceProfile),
      };
    });
  }

  // ─── Demo seed ──────────────────────────────────────────────────────

  static async seedDemo(tenantId: string, actorUserId?: string) {
    const employees = await prisma.employee.findMany({
      where: { tenantId, status: 'ACTIVE' },
      include: { compensation: true },
      orderBy: { firstName: 'asc' },
      take: 12,
    });
    if (employees.length < 2) throw new Error('Need at least 2 active employees for payroll demo');

    await this.upsertOtConfig(tenantId, { rateMultiplier: 2, workingDays: 26, hoursPerDay: 8 });

    const states = ['MH', 'KA', 'MH', 'TN', 'WB', 'MH'];
    // Mix countries so international packs are demo-visible; most stay IN
    const countries = ['IN', 'IN', 'IN', 'IN', 'IN', 'IN', 'AE', 'US', 'SG', 'IN'];
    for (let i = 0; i < employees.length; i++) {
      const e = employees[i];
      const countryCode = countries[i % countries.length];
      const base = {
        countryCode,
        bankAccount: `50100${1000000 + i}`,
        bankName: countryCode === 'AE' ? 'Emirates NBD' : countryCode === 'US' ? 'Chase' : countryCode === 'SG' ? 'DBS' : 'HDFC Bank',
        ifsc: countryCode === 'US' ? '021000021' : countryCode === 'IN' ? 'HDFC0001234' : countryCode === 'AE' ? 'EBILAEAD' : 'DBSSSGSG',
      };
      if (countryCode === 'IN') {
        await this.upsertPayrollProfile(tenantId, e.id, {
          ...base,
          pan: `ABCDE${1000 + i}F`,
          uan: `10000000000${i}`,
          esicNumber: `ESI${100000 + i}`,
          ptState: states[i % states.length],
          taxRegime: i % 2 === 0 ? 'NEW' : 'OLD',
          taxIds: { aadhaar: `XXXX-XXXX-${1000 + i}` },
        });
      } else if (countryCode === 'AE') {
        await this.upsertPayrollProfile(tenantId, e.id, {
          ...base,
          taxRegime: 'NONE',
          taxIds: {
            emiratesId: `784-1990-${1000000 + i}-1`,
            passport: `P${900000 + i}`,
            labourCard: `LC${800000 + i}`,
          },
        });
      } else if (countryCode === 'US') {
        await this.upsertPayrollProfile(tenantId, e.id, {
          ...base,
          taxRegime: 'SINGLE',
          taxIds: { ssn: `***-**-${1000 + i}`, w4OnFile: true },
        });
      } else {
        await this.upsertPayrollProfile(tenantId, e.id, {
          ...base,
          taxRegime: 'RESIDENT',
          taxIds: { nric: `S90${1000 + i}A`, cpfType: 'ORDINARY' },
        });
      }
      if (!e.compensation) {
        const profile = await prisma.payrollComplianceProfile.findFirst({
          where: { tenantId },
          select: { id: true },
        });
        if (profile) {
          const ctc = 600000 + i * 50000;
          await prisma.employeeCompensation.create({
            data: {
              tenantId,
              employeeId: e.id,
              complianceProfileId: profile.id,
              anchorType: 'ANNUAL_CTC',
              anchorValue: ctc,
              currencyCode: 'INR',
              effectiveFrom: new Date('2026-01-01'),
              computedSnapshot: { annualCtc: ctc, monthlyGross: round2(ctc / 12) },
            },
          });
        }
      }
    }

    // PAY-01 sample revision with 2 months arrears
    const target = employees[0];
    const prev = target.compensation?.anchorValue || 600000;
    const revision = await this.createSalaryRevision(tenantId, {
      employeeId: target.id,
      newCtc: prev + 120000,
      effectiveFrom: '2026-10-01',
      arrearsMonths: 2,
      reason: 'Demo mid-year revision',
      createdByUserId: actorUserId,
    });

    const fy = 'FY2026-27';
    await this.upsertInvestmentDeclaration(tenantId, {
      employeeId: employees[0].id,
      financialYear: fy,
      declared: { section80C: 150000, section80D: 25000, hra: 60000, homeLoanInterest: 100000 },
      proofs: [
        { name: 'ELSS statement', section: '80C', url: '/uploads/demo-80c.pdf' },
        { name: 'Health premium', section: '80D', url: '/uploads/demo-80d.pdf' },
      ],
      status: 'SUBMITTED',
    });
    const inv = await prisma.investmentDeclaration.findFirst({
      where: { tenantId, employeeId: employees[0].id, financialYear: fy },
    });
    if (inv) {
      await this.verifyInvestment(tenantId, inv.id, {
        approve: true,
        hrNote: 'Proofs verified (demo)',
        verifiedByUserId: actorUserId,
      });
    }

    await this.createExpenseClaim(tenantId, {
      employeeId: employees[1].id,
      category: 'TRAVEL',
      amount: 4500,
      description: 'Client visit — Mumbai',
      receiptUrl: '/uploads/demo-receipt.pdf',
    });
    const claim = await prisma.expenseClaim.findFirst({
      where: { tenantId, employeeId: employees[1].id, status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
    });
    if (claim) {
      await this.decideExpenseClaim(tenantId, claim.id, { approve: true, approvedByUserId: actorUserId });
    }

    // 12-month EMI loan — deducts until balance zero
    await this.createLoan(tenantId, {
      employeeId: employees[1].id,
      loanType: 'SALARY_ADVANCE',
      principal: 60000,
      tenureMonths: 12,
      startMonth: '2026-01',
      notes: 'Demo advance — EMI auto-stops after 12 months',
    });

    const now = new Date();
    const period = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    const checklist = await this.buildPreRunChecklist(tenantId, period);
    const run = await this.runMonthlyPayroll(tenantId, period, {
      runByUserId: actorUserId,
      force: true,
      runType: 'REGULAR',
      code: `REG-${period}`,
    });

    const { PayrollAdvancedService } = await import('./payroll-advanced.service');
    const advanced = await PayrollAdvancedService.seedAdvancedDemo(tenantId, actorUserId);

    return {
      profiles: employees.length,
      revisionId: revision.id,
      arrearsAmount: revision.arrearsAmount,
      arrearsCheck: revision.arrearsAmount === round2(revision.monthlyDiff * 2),
      period,
      checklistReady: checklist.ready,
      runId: run.id,
      payslips: run.employeeCount,
      totalNet: run.totalNet,
      advanced,
    };
  }
}
