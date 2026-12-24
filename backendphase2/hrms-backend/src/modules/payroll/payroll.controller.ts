import { Request, Response } from 'express';
import { PayrollService } from './payroll.service';
import { PayrollAdvancedService } from './payroll-advanced.service';

function tenantId(req: Request) {
  return req.orgScope?.tenantId;
}

function userId(req: Request) {
  return (req as any).user?.id as string | undefined;
}

export class PayrollController {
  static async seedDemo(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollService.seedDemo(tid, userId(req));
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async listProfiles(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollService.listPayrollProfiles(tid);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async listEmployeePayrollSummaries(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollService.listEmployeePayrollSummaries(tid);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async getEmployeePayrollDossier(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollService.getEmployeePayrollDossier(tid, req.params.employeeId as string);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(404).json({ success: false, message: error.message });
    }
  }

  static async upsertProfile(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const { employeeId, ...rest } = req.body;
      if (!employeeId) return res.status(400).json({ success: false, message: 'employeeId required' });
      const data = await PayrollService.upsertPayrollProfile(tid, employeeId, rest);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async listRevisions(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollService.listSalaryRevisions(tid, req.query.employeeId as string | undefined);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async createRevision(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollService.createSalaryRevision(tid, {
        ...req.body,
        createdByUserId: userId(req),
      });
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async listInvestments(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollService.listInvestments(tid, req.query.financialYear as string | undefined);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async upsertInvestment(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollService.upsertInvestmentDeclaration(tid, req.body);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async verifyInvestment(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollService.verifyInvestment(tid, req.params.id as string, {
        approve: Boolean(req.body.approve),
        hrNote: req.body.hrNote,
        verifiedByUserId: userId(req),
      });
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async listClaims(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollService.listExpenseClaims(tid, req.query.status as string | undefined);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async createClaim(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollService.createExpenseClaim(tid, req.body);
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async decideClaim(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollService.decideExpenseClaim(tid, req.params.id as string, {
        approve: Boolean(req.body.approve),
        approvedByUserId: userId(req),
      });
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async listLoans(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollService.listLoans(tid, req.query.status as string | undefined);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async createLoan(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollService.createLoan(tid, req.body);
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async getOtConfig(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollService.getOtConfig(tid);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async upsertOtConfig(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollService.upsertOtConfig(tid, req.body);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async checklist(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const period = (req.query.period as string) || new Date().toISOString().slice(0, 7);
      const data = await PayrollService.buildPreRunChecklist(tid, period);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async listRuns(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollService.listRuns(tid);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async getRun(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollService.getRun(tid, req.params.id as string);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(404).json({ success: false, message: error.message });
    }
  }

  static async runPayroll(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const period = req.body.period || new Date().toISOString().slice(0, 7);
      const data = await PayrollService.runMonthlyPayroll(tid, period, {
        runByUserId: userId(req),
        force: Boolean(req.body.force),
        runType: req.body.runType || 'REGULAR',
        code: req.body.code,
        notes: req.body.notes,
        bonusAmount: req.body.bonusAmount != null ? Number(req.body.bonusAmount) : undefined,
        employeeIds: req.body.employeeIds,
      });
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async markPaid(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollService.markRunPaid(tid, req.params.id as string);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  // ─── PAY-11…24 ─────────────────────────────────────────────────────

  static async listHolds(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.listHolds(tid, req.query.period as string | undefined);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async createHold(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.createHold(tid, { ...req.body, createdByUserId: userId(req) });
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async releaseHold(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.releaseHold(tid, req.params.id as string, userId(req));
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async listLocks(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.listLocks(tid);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async lockPeriod(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const period = req.body.period || new Date().toISOString().slice(0, 7);
      const data = await PayrollAdvancedService.lockPeriod(tid, period, userId(req));
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async unlockPeriod(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const period = req.body.period || new Date().toISOString().slice(0, 7);
      const data = await PayrollAdvancedService.unlockPeriod(tid, period, req.body.reason || '', userId(req));
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async listAudit(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.listAudit(tid, Number(req.query.limit) || 50);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async runOffcycle(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.runOffcycle(tid, {
        ...req.body,
        runByUserId: userId(req),
      });
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async getVariance(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.getVariance(tid, req.params.id as string);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(404).json({ success: false, message: error.message });
    }
  }

  static async getTemplate(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.getTemplate(tid);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async upsertTemplate(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.upsertTemplate(tid, req.body);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async generatePayslip(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.generatePayslipHtml(tid, req.params.id as string);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async emailPayslip(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.emailPayslip(tid, req.params.id as string);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async exportBank(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const bank = (req.query.bank as any) || req.body.bank || 'HDFC';
      const data = await PayrollAdvancedService.generateBankFile(tid, req.params.id as string, bank);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async exportPf(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.generatePfEcr(tid, req.params.id as string);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async exportEsic(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.generateEsicFile(tid, req.params.id as string);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async exportTally(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.generateTallyExport(tid, req.params.id as string);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async yearEndForms(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const fy = (req.query.financialYear as string) || req.body.financialYear || 'FY2026-27';
      const data = await PayrollAdvancedService.generateYearEndForms(tid, fy);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async exitBenefits(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.computeExitBenefits(tid, req.params.employeeId as string, {
        lastWorkingDay: req.query.lastWorkingDay as string | undefined,
        leaveEncashDays: req.query.leaveEncashDays != null ? Number(req.query.leaveEncashDays) : undefined,
      });
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async listFnf(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.listFnf(tid);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async createFnf(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.createFullAndFinal(tid, {
        ...req.body,
        createdByUserId: userId(req),
      });
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async approveFnf(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.approveFnf(tid, req.params.id as string);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  // ─── International country packs (params/docs change; workflows common) ─

  static async listCountryPacks(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      const data = tid
        ? await PayrollAdvancedService.listPacksForTenant(tid)
        : PayrollAdvancedService.listPacks();
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async getCountryPack(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      const code = String(req.params.code || '').toUpperCase();
      const packs = tid
        ? await PayrollAdvancedService.listPacksForTenant(tid)
        : PayrollAdvancedService.listPacks();
      const data = packs.find((p) => String(p.code).toUpperCase() === code);
      if (!data) return res.status(404).json({ success: false, message: 'Country pack not found' });
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(404).json({ success: false, message: error.message });
    }
  }

  static async createCountryPack(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.createCountryPack(tid, req.body || {});
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async deleteCountryPack(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.deleteCountryPack(tid, req.params.id as string);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async createCountryPackFromUpload(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const file = (req as any).file as Express.Multer.File | undefined;
      if (!file) return res.status(400).json({ success: false, message: 'Upload a PDF / Word / text policy document' });
      const body = req.body || {};
      const relativeUrl = `/uploads/country-packs/${tid}/${file.filename}`;
      const data = await PayrollAdvancedService.createCountryPack(tid, {
        code: body.code,
        name: body.name || body.code || file.originalname.replace(/\.[^.]+$/, ''),
        currency: body.currency || 'USD',
        currencySymbol: body.currencySymbol,
        cloneFrom: body.cloneFrom || body.baseEngine || 'IN',
        baseEngine: body.baseEngine || body.cloneFrom || 'IN',
        structureHint: body.structureHint || `Imported from ${file.originalname}`,
        source: 'DOCUMENT',
        documentUrl: relativeUrl,
        documentName: file.originalname,
        statutoryNotes: [
          `Created from uploaded document: ${file.originalname}`,
          'Review documents & default salary components, then create a salary structure.',
        ],
      });
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async listPayrollDocuments(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.listPayrollDocuments(
        tid,
        req.query.employeeId as string | undefined,
        req.query.countryCode as string | undefined
      );
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async upsertPayrollDocument(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.upsertPayrollDocument(tid, {
        ...req.body,
        verifiedByUserId: userId(req),
      });
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async employeeDocChecklist(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.employeeDocChecklist(tid, req.params.employeeId as string);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async enginePacks(_req: Request, res: Response) {
    try {
      const data = PayrollAdvancedService.getEnginePacks();
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async enginePreview(req: Request, res: Response) {
    try {
      const data = PayrollAdvancedService.previewRuleEngine(req.body || {});
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async runStatutoryDue(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.getRunStatutoryDue(tid, req.params.id as string);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(404).json({ success: false, message: error.message });
    }
  }

  static async runClientSheet(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.getRunClientSheet(tid, req.params.id as string);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(404).json({ success: false, message: error.message });
    }
  }

  static async runChecks(req: Request, res: Response) {
    try {
      const tid = tenantId(req);
      if (!tid) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await PayrollAdvancedService.getRunChecks(tid, req.params.id as string);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(404).json({ success: false, message: error.message });
    }
  }
}
