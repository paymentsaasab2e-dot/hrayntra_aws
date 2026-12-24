import prisma from '../../shared/prisma';
import { logger } from '../../shared/logger';
import { computeLeaveEncashment, pfEmployeeShare, pfEmployerShare, esicEmployeeShare, esicEmployerShare } from './statutory';
import { computeCountryExitBenefit, getCountryPack, listCountryPacks, normalizeCountryCode } from './country-engine';
import { getDefaultComponentsForPack } from './pack-defaults';
import { PayrollService } from './payroll.service';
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

  // ─── PAY-16 Payslip HTML (+ password hint PAN/DOB) ──────────────────

  static async generatePayslipHtml(tenantId: string, payslipId: string) {
    const slip = await prisma.payrollPayslip.findFirst({
      where: { id: payslipId, tenantId },
      include: {
        employee: true,
        run: true,
      },
    });
    if (!slip) throw new Error('Payslip not found');
    const profile = await prisma.employeePayrollProfile.findUnique({ where: { employeeId: slip.employeeId } });
    const template = await this.getTemplate(tenantId);
    const emp = slip.employee;
    const countryCode = normalizeCountryCode((profile as any)?.countryCode || 'IN');
    const pack = getCountryPack(countryCode);
    const isIndia = countryCode === 'IN';
    const isFrancophone = countryCode === 'CM' || countryCode === 'TD';
    const decimals = isFrancophone ? 0 : 2;
    const currencyLabel = pack.currency === 'INR' ? '₹' : pack.currency;
    const fmt = (n: number) =>
      isIndia
        ? `₹${Number(n || 0).toLocaleString('en-IN')}`
        : `${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })} ${pack.currency}`;

    const taxIds = ((profile as any)?.taxIds || {}) as Record<string, any>;
    const pan = profile?.pan || 'XXXXX0000X';
    const dob = emp.dateOfBirth ? new Date(emp.dateOfBirth).toISOString().slice(0, 10).replace(/-/g, '') : '01011990';
    const passwordHint = isIndia
      ? `Password = PAN (first 5) + DOB(ddmmyyyy) → e.g. ${pan.slice(0, 5)}${dob.slice(6, 8)}${dob.slice(4, 6)}${dob.slice(0, 4)}`
      : `${pack.name} (${pack.currency}) · ${isFrancophone ? 'Bulletin provisoire / DRAFT until local adviser sign-off' : 'Confidential employee payslip'}`;

    const lines = Array.isArray(slip.lines) ? (slip.lines as any[]) : [];
    const visible = lines.filter((l) => {
      if (!template.showOt && l.code === 'OT') return false;
      if (!template.showClaims && l.code === 'CLAIM') return false;
      return true;
    });

    const layoutClass = template.layout === 'COMPACT' ? 'compact' : template.layout === 'DETAILED' ? 'detailed' : 'standard';
    const metaRow = isIndia
      ? `PAN ${pan} · UAN ${profile?.uan || '—'} · Regime ${slip.taxRegime}`
      : isFrancophone
        ? `NIU ${taxIds.niu || '—'} · CNPS ${taxIds.cnpsNumber || '—'} · ${countryCode} · ${slip.taxRegime}`
        : `${countryCode} · ${pack.currency} · ${slip.taxRegime}`;
    const docTitle = isFrancophone ? `Bulletin de paie / Payslip ${slip.period}` : `Payslip ${slip.period}`;
    const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"/><title>${docTitle} — ${emp.firstName} ${emp.lastName}</title>
<style>
body{font-family:Georgia,serif;color:#0f172a;margin:24px;background:#f8fafc}
.card{max-width:760px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:24px}
.header{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #0f172a;padding-bottom:12px}
.logo{font-size:20px;font-weight:700}
table{width:100%;border-collapse:collapse;margin-top:16px;font-size:13px}
th,td{padding:8px;border-bottom:1px solid #e2e8f0;text-align:left}
th.num,td.num{text-align:right;font-variant-numeric:tabular-nums}
.compact table{font-size:12px}
.detailed .meta{font-size:12px;color:#64748b}
.net{font-size:18px;font-weight:700;color:#047857}
.hold{color:#b91c1c;font-weight:700}
.footer{margin-top:20px;font-size:11px;color:#64748b}
.lock{background:#fef3c7;border:1px solid #f59e0b;padding:8px;border-radius:8px;font-size:12px;margin-top:12px}
</style></head><body>
<div class="card ${layoutClass}">
  <div class="header">
    <div>
      ${template.logoUrl ? `<img src="${template.logoUrl}" alt="logo" height="40"/>` : ''}
      <div class="logo">${template.companyName || 'Company'}</div>
    </div>
    <div style="text-align:right">
      <div><strong>${isFrancophone ? 'Bulletin de paie / Payslip' : 'Payslip'}</strong> · ${slip.period}</div>
      <div class="meta">${slip.run?.code || ''} · ${slip.run?.runType || 'REGULAR'} · ${pack.currency}</div>
    </div>
  </div>
  <p><strong>${emp.firstName} ${emp.lastName}</strong> (${emp.employeeId}) · ${emp.department} · ${emp.designation}</p>
  <p class="meta">${metaRow}${slip.onHold ? ' · <span class="hold">ON HOLD</span>' : ''}</p>
  <table>
    <thead><tr><th>${isFrancophone ? 'Rubrique / Component' : 'Component'}</th><th>Section</th><th class="num">${isFrancophone ? `Montant / Amount (${currencyLabel})` : `Amount (${currencyLabel})`}</th></tr></thead>
    <tbody>
      ${visible
        .map(
          (l) =>
            `<tr><td>${l.name}</td><td>${l.section}</td><td class="num">${fmt(Number(l.amount || 0))}</td></tr>`
        )
        .join('')}
    </tbody>
  </table>
  <p class="net">${isFrancophone ? 'Net à payer / Net pay' : 'Net pay'}: ${fmt(Number(slip.netPay))}</p>
  <div class="lock">${passwordHint}${isIndia ? '<br/>Protected download: use this password when opening the payslip package.' : ''}</div>
  <div class="footer">${template.footerNote || ''}</div>
</div></body></html>`;

    await prisma.payrollPayslip.update({
      where: { id: slip.id },
      data: { payslipHtml: html },
    });

    return {
      payslipId: slip.id,
      passwordHint,
      passwordExample: `${pan.slice(0, 5)}${dob.slice(6, 8)}${dob.slice(4, 6)}${dob.slice(0, 4)}`,
      html,
      employeeEmail: emp.email,
    };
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
