import { Router } from 'express';
import multer from 'multer';
import { PayrollController } from './payroll.controller';
import { authMiddleware, authorize } from '../../shared/middleware/auth';
import { orgScopeMiddleware } from '../../shared/middleware/org-scope';
import { resolveTenantId } from '../../shared/tenant/resolve-tenant';
import {
  getBucketUploadRoot,
  getTenantUploadDir,
  sanitizeFilename,
} from '../../shared/storage/upload-paths';

const router = Router();

const countryPackUploadRoot = getBucketUploadRoot('country-packs');
const countryPackStorage = multer.diskStorage({
  destination: async (req, _file, cb) => {
    try {
      const user = (req as any).user;
      const tenantId = (await resolveTenantId(user)) || 'default';
      cb(null, getTenantUploadDir('country-packs', tenantId));
    } catch (err: any) {
      cb(err, countryPackUploadRoot);
    }
  },
  filename: (_req, file, cb) => {
    cb(null, `${Date.now()}-${sanitizeFilename(file.originalname)}`);
  },
});
const countryPackUpload = multer({
  storage: countryPackStorage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = [
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'text/plain',
    ];
    if (allowed.includes(file.mimetype) || /\.(pdf|docx?|txt)$/i.test(file.originalname)) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF, Word, or text files are allowed'));
    }
  },
});

router.use(authMiddleware, orgScopeMiddleware);

router.post('/demo/seed', authorize(['ADMIN', 'HR']), PayrollController.seedDemo);

// PAY-06 profile inputs
router.get('/profiles', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.listProfiles);
router.put('/profiles', authorize(['ADMIN', 'HR']), PayrollController.upsertProfile);
router.get('/employee-summaries', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.listEmployeePayrollSummaries);
router.get(
  '/employees/:employeeId/dossier',
  authorize(['ADMIN', 'HR', 'MANAGER']),
  PayrollController.getEmployeePayrollDossier
);

// PAY-01 revisions + arrears
router.get('/revisions', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.listRevisions);
router.post('/revisions', authorize(['ADMIN', 'HR']), PayrollController.createRevision);

// PAY-02 investments → TDS
router.get('/investments', authorize(['ADMIN', 'HR', 'MANAGER', 'EMPLOYEE']), PayrollController.listInvestments);
router.post('/investments', authorize(['ADMIN', 'HR', 'MANAGER', 'EMPLOYEE']), PayrollController.upsertInvestment);
router.post('/investments/:id/verify', authorize(['ADMIN', 'HR']), PayrollController.verifyInvestment);

// PAY-03 claims
router.get('/claims', authorize(['ADMIN', 'HR', 'MANAGER', 'EMPLOYEE']), PayrollController.listClaims);
router.post('/claims', authorize(['ADMIN', 'HR', 'MANAGER', 'EMPLOYEE']), PayrollController.createClaim);
router.post('/claims/:id/decide', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.decideClaim);

// PAY-04 loans
router.get('/loans', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.listLoans);
router.post('/loans', authorize(['ADMIN', 'HR']), PayrollController.createLoan);

// PAY-05 OT rules
router.get('/ot-config', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.getOtConfig);
router.put('/ot-config', authorize(['ADMIN', 'HR']), PayrollController.upsertOtConfig);

// Payroll Clients (per-client billing, margin, VAT & employee assignment)
router.get('/clients', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.listClients);
router.get('/clients/import-sources', authorize(['ADMIN', 'HR']), PayrollController.listClientImportSources);
router.post('/clients', authorize(['ADMIN', 'HR']), PayrollController.createClient);
router.post('/clients/import-crm', authorize(['ADMIN', 'HR']), PayrollController.importCrmClients);
router.post('/clients/bulk-delete', authorize(['ADMIN', 'HR']), PayrollController.bulkDeleteClients);
router.put('/clients/:id', authorize(['ADMIN', 'HR']), PayrollController.updateClient);
router.delete('/clients/:id', authorize(['ADMIN', 'HR']), PayrollController.deleteClient);
router.post('/clients/:id/assign-employees', authorize(['ADMIN', 'HR']), PayrollController.assignClientEmployees);

// PAY-06 checklist + PAY-07 / PAY-13 runs
router.get('/checklist', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.checklist);
router.get('/runs', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.listRuns);
router.post('/runs', authorize(['ADMIN', 'HR']), PayrollController.runPayroll);
router.post('/runs/offcycle', authorize(['ADMIN', 'HR']), PayrollController.runOffcycle);
router.get('/runs/:id', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.getRun);
router.get('/runs/:id/variance', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.getVariance);
router.post('/runs/:id/mark-paid', authorize(['ADMIN', 'HR']), PayrollController.markPaid);

// PAY-12 holds
router.get('/holds', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.listHolds);
router.post('/holds', authorize(['ADMIN', 'HR']), PayrollController.createHold);
router.post('/holds/:id/release', authorize(['ADMIN', 'HR']), PayrollController.releaseHold);

// PAY-14 lock / audit
router.get('/locks', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.listLocks);
router.post('/locks/lock', authorize(['ADMIN', 'HR']), PayrollController.lockPeriod);
router.post('/locks/unlock', authorize(['ADMIN', 'HR']), PayrollController.unlockPeriod);
router.get('/audit', authorize(['ADMIN', 'HR']), PayrollController.listAudit);

// PAY-16 / 17 payslip + template
router.get('/payslip-template', authorize(['ADMIN', 'HR']), PayrollController.getTemplate);
router.put('/payslip-template', authorize(['ADMIN', 'HR']), PayrollController.upsertTemplate);
router.get('/runs/:id/payslips/combined-html', authorize(['ADMIN', 'HR']), PayrollController.combinedPayslipsHtml);
router.post('/runs/:id/payslips/generate-all', authorize(['ADMIN', 'HR']), PayrollController.generateAllPayslips);
router.post('/payslips/:id/generate', authorize(['ADMIN', 'HR', 'MANAGER', 'EMPLOYEE']), PayrollController.generatePayslip);
router.post('/payslips/:id/email', authorize(['ADMIN', 'HR']), PayrollController.emailPayslip);

// PAY-18…21 statutory / bank / tally exports
router.get('/runs/:id/bank-file', authorize(['ADMIN', 'HR']), PayrollController.exportBank);
router.get('/runs/:id/pf-ecr', authorize(['ADMIN', 'HR']), PayrollController.exportPf);
router.get('/runs/:id/esic', authorize(['ADMIN', 'HR']), PayrollController.exportEsic);
router.get('/runs/:id/tally', authorize(['ADMIN', 'HR']), PayrollController.exportTally);

// PAY-22 year-end
router.get('/year-end-forms', authorize(['ADMIN', 'HR']), PayrollController.yearEndForms);

// PAY-23 / 24 exit benefits + F&F
router.get('/exit-benefits/:employeeId', authorize(['ADMIN', 'HR']), PayrollController.exitBenefits);
router.get('/fnf', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.listFnf);
router.post('/fnf', authorize(['ADMIN', 'HR']), PayrollController.createFnf);
router.post('/fnf/:id/approve', authorize(['ADMIN', 'HR']), PayrollController.approveFnf);

// International country packs — common workflows; params/docs per country
router.get('/country-packs', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.listCountryPacks);
router.post('/country-packs', authorize(['ADMIN', 'HR']), PayrollController.createCountryPack);
router.post(
  '/country-packs/from-document',
  authorize(['ADMIN', 'HR']),
  countryPackUpload.single('file'),
  PayrollController.createCountryPackFromUpload
);
router.delete('/country-packs/:id', authorize(['ADMIN', 'HR']), PayrollController.deleteCountryPack);
router.post('/country-packs/:code/auto-sync', authorize(['ADMIN', 'HR']), PayrollController.autoSyncCountryPack);
router.get('/country-packs/:code', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.getCountryPack);
router.get('/documents', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.listPayrollDocuments);
router.post('/documents', authorize(['ADMIN', 'HR']), PayrollController.upsertPayrollDocument);
router.get(
  '/employees/:employeeId/doc-checklist',
  authorize(['ADMIN', 'HR', 'MANAGER', 'EMPLOYEE']),
  PayrollController.employeeDocChecklist
);

// Global rule-driven engine (Cameroon CM / Chad TD / IN / AE)
router.get('/engine/packs', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.enginePacks);
router.post('/engine/preview', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.enginePreview);
router.get('/runs/:id/statutory-due', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.runStatutoryDue);
router.get('/runs/:id/client-sheet', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.runClientSheet);
router.get('/runs/:id/checks', authorize(['ADMIN', 'HR', 'MANAGER']), PayrollController.runChecks);

export default router;
