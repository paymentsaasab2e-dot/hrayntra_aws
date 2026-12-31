import fs from 'fs';
import path from 'path';
import prisma from '../../shared/prisma';
import { PolicyService } from '../policies/policy.service';
import { CompensationService } from '../compensation/compensation.service';
import { DEFAULT_COMPLIANCE_PROFILES } from '../compensation/default-profiles';
import { COUNTRY_PACKS } from '../payroll/country-packs';
import { PayrollService } from '../payroll/payroll.service';
import { TenantHrRules } from '../policies/policy-rules';
import { DEFAULT_LETTER_TEMPLATES } from '../letters/letter-defaults';
import { getTenantUploadDir, removeUploadedFileByUrl, sanitizeFilename } from '../../shared/storage/upload-paths';

const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;
function toOptOid(val?: string | null): string | null {
  const s = String(val || '').trim();
  return OBJECT_ID_RE.test(s) ? s : null;
}

function isoDateDaysAgo(daysAgo: number): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d;
}

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Build a UTC Date matching a local WAT (UTC+1, Africa/Douala) wall-clock hour/minute. */
function watTimestamp(baseUtcMidnight: Date, hour: number, minute: number): Date {
  const d = new Date(baseUtcMidnight.getTime());
  // Africa/Douala is UTC+01:00 year-round (no DST)
  d.setUTCHours(hour - 1, minute, 0, 0);
  return d;
}

async function safeDeleteMany(label: string, fn: () => Promise<{ count: number }>, stats: Record<string, number>) {
  try {
    const res = await fn();
    stats[label] = res?.count || 0;
  } catch (err: any) {
    stats[label] = 0;
    console.warn(`[demo-data] skipped clearing ${label}:`, err?.message || err);
  }
}

export class DemoDataService {
  /**
   * Delete ALL HRMS records scoped to `tenantId` (never touches User login accounts
   * or CRM/Recruitment collections).
   */
  static async clearTenantHrmsData(tenantId: string) {
    const stats: Record<string, number> = {};

    const employees = await prisma.employee.findMany({
      where: { tenantId },
      select: { id: true },
    });
    const empIds = employees.map((e) => e.id);

    // 1) Payroll & compensation children
    await safeDeleteMany('payrollPayslips', () => prisma.payrollPayslip.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('payrollRuns', () => prisma.payrollRun.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('salaryHolds', () => prisma.salaryHold.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('payrollPeriodLocks', () => prisma.payrollPeriodLock.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('payrollAuditLogs', () => prisma.payrollAuditLog.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('fullAndFinalSettlements', () => prisma.fullAndFinalSettlement.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('expenseClaims', () => prisma.expenseClaim.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('employeeLoans', () => prisma.employeeLoan.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('investmentDeclarations', () => prisma.investmentDeclaration.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('salaryRevisions', () => prisma.salaryRevision.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('employeePayrollDocuments', () => prisma.employeePayrollDocument.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('employeePayrollProfiles', () => prisma.employeePayrollProfile.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('employeeCompensations', () => prisma.employeeCompensation.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('payrollComplianceProfiles', () => prisma.payrollComplianceProfile.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('overtimePayConfigs', () => prisma.overtimePayConfig.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('payslipTemplates', () => prisma.payslipTemplate.deleteMany({ where: { tenantId } }), stats);

    // 2) Attendance, leave, holidays
    await safeDeleteMany('leaveAccrualLedgers', () => prisma.leaveAccrualLedger.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('leaveEncashmentRequests', () => prisma.leaveEncashmentRequest.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('lopReversalAdjustments', () => prisma.lopReversalAdjustment.deleteMany({ where: { tenantId } }), stats);
    if (empIds.length) {
      await safeDeleteMany('leaves', () => prisma.leave.deleteMany({ where: { employeeId: { in: empIds } } }), stats);
      await safeDeleteMany('attendance', () => prisma.attendance.deleteMany({ where: { employeeId: { in: empIds } } }), stats);
    }
    await safeDeleteMany('leaveAccrualPlans', () => prisma.leaveAccrualPlan.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('attendanceImportBatches', () => prisma.attendanceImportBatch.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('holidays', () => prisma.holiday.deleteMany({ where: { tenantId } }), stats);

    // 3) Operations, assets, docs, tasks, projects, onboarding
    await safeDeleteMany('timesheetEntries', () => prisma.timesheetEntry.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('tasks', () => prisma.task.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('projects', () => prisma.project.deleteMany({ where: { tenantId } }), stats);

    const tenantAssets = await prisma.asset.findMany({ where: { tenantId }, select: { id: true } });
    const assetIds = tenantAssets.map((a) => a.id);
    if (assetIds.length) {
      await safeDeleteMany('assetAllocations', () => prisma.assetAllocation.deleteMany({ where: { assetId: { in: assetIds } } }), stats);
    } else if (empIds.length) {
      await safeDeleteMany('assetAllocations', () => prisma.assetAllocation.deleteMany({ where: { employeeId: { in: empIds } } }), stats);
    }
    await safeDeleteMany('assets', () => prisma.asset.deleteMany({ where: { tenantId } }), stats);
    const existingDocs = await prisma.document.findMany({ where: { tenantId }, select: { url: true } }).catch(() => []);
    for (const d of existingDocs) {
      if (d?.url) removeUploadedFileByUrl('documents', d.url);
    }
    await safeDeleteMany('documents', () => prisma.document.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('onboardingHires', () => prisma.onboardingHire.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('issuedLetters', () => prisma.issuedLetter.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('hrLetterTemplates', () => prisma.hrTemplate.deleteMany({ where: { tenantId, type: 'LETTER' } }), stats);
    await safeDeleteMany('tutorialProgress', () => (prisma as any).tutorialProgress?.deleteMany({ where: { tenantId } }) || Promise.resolve({ count: 0 }), stats);

    // 4) Performance, feedback, training, succession, workforce, compliance
    if (empIds.length) {
      await safeDeleteMany('performanceReviews', () => prisma.performanceReview.deleteMany({ where: { employeeId: { in: empIds } } }), stats);
    }
    await safeDeleteMany('performanceGoals', () => prisma.performanceGoal.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('performanceGoalSheets', () => prisma.performanceGoalSheet.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('performanceCompetencies', () => prisma.performanceCompetency.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('reviewTemplates', () => prisma.reviewTemplate.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('performanceCycles', () => prisma.performanceCycle.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('separationRequests', () => prisma.separationRequest.deleteMany({ where: { tenantId } }), stats);
    if (empIds.length) {
      await safeDeleteMany('fieldVisitLocationPings', () => prisma.fieldVisitLocationPing.deleteMany({ where: { employeeId: { in: empIds } } }), stats);
      await safeDeleteMany('fieldVisitAssignments', () => prisma.fieldVisitAssignment.deleteMany({ where: { employeeId: { in: empIds } } }), stats);
    }
    await safeDeleteMany('employeeChangeRequests', () => prisma.employeeChangeRequest.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('employmentHistories', () => prisma.employmentHistory.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('emergencyContacts', () => prisma.employeeEmergencyContact.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('dependents', () => prisma.employeeDependent.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('nominees', () => prisma.employeeNominee.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('celebrationWishes', () => prisma.celebrationWish.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('trainingAssignments', () => prisma.trainingAssignment.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('trainingCourses', () => prisma.trainingCourse.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('incrementRecommendations', () => prisma.employeeIncrementRecommendation.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('departmentBudgetPools', () => prisma.departmentBudgetPool.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('compensationCycles', () => prisma.compensationCycle.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('successionCandidates', () => prisma.successionCandidate.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('successionPlans', () => prisma.successionPlan.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('talentAssessments', () => prisma.talentAssessment.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('employeeSkills', () => prisma.employeeSkill.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('skillDefinitions', () => prisma.skillDefinition.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('jobRequisitions', () => prisma.jobRequisition.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('headcountPlans', () => prisma.headcountPlan.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('feedback360Assignments', () => prisma.feedback360Assignment.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('feedback360Cycles', () => prisma.feedback360Cycle.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('oneOnOnes', () => prisma.oneOnOne.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('feedbackItems', () => prisma.feedbackItem.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('approvalDelegations', () => prisma.approvalDelegation.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('approvalRequests', () => prisma.approvalRequest.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('notifications', () => prisma.notification.deleteMany({ where: { tenantId } }), stats);

    // 5) Policies, locations, org units, employees
    const policies = await prisma.policyVersion.findMany({ where: { tenantId }, select: { id: true } });
    const policyVersionIds = policies.map((p) => p.id);
    if (policyVersionIds.length) {
      await safeDeleteMany('policyAcknowledgments', () => prisma.policyAcknowledgment.deleteMany({ where: { policyVersionId: { in: policyVersionIds } } }), stats);
    }
    await safeDeleteMany('policyVersions', () => prisma.policyVersion.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('policyDocuments', () => prisma.policyDocument.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('workLocations', () => prisma.workLocation.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('orgUnits', () => prisma.orgUnit.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('employees', () => prisma.employee.deleteMany({ where: { tenantId } }), stats);

    const totalDeleted = Object.values(stats).reduce((sum, n) => sum + n, 0);
    return { totalDeleted, collections: stats };
  }

  /**
   * Populate a complete, realistic Cameroon company workspace across ALL HRMS modules
   * (Douala / Yaoundé / Kribi, Africa/Douala WAT timezone, XAF / FCFA, CNPS / IRPP / OHADA).
   */
  static async loadCameroonDemoData(tenantId: string, actorUserId?: string | null) {
    // Always start from a clean tenant slate so every HRMS tab shows consistent Cameroon data.
    const cleared = await this.clearTenantHrmsData(tenantId);
    let actorOid = toOptOid(actorUserId);
    if (!actorOid) {
      const firstUser = await prisma.user.findFirst({ where: { tenantId }, select: { id: true } }).catch(() => null);
      actorOid = toOptOid(firstUser?.id);
    }

    // 1) Cameroon Country Pack (CM — XAF / FCFA)
    const cmPack = COUNTRY_PACKS.CM;
    const cmDefaultProfile = DEFAULT_COMPLIANCE_PROFILES.find((p) => p.country === 'Cameroon')!;
    await prisma.tenantCountryPack.upsert({
      where: { tenantId_code: { tenantId, code: 'CM' } },
      create: {
        tenantId,
        code: cmPack.code,
        name: cmPack.name,
        currency: cmPack.currency,
        currencySymbol: cmPack.currencySymbol,
        payFrequency: cmPack.payFrequency,
        structureHint: cmPack.structureHint,
        documents: cmPack.documents as any,
        statutoryNotes: cmPack.statutoryNotes as any,
        bankFormats: cmPack.bankFormats as any,
        features: cmPack.features as any,
        params: cmPack.params as any,
        defaultComponents: cmDefaultProfile.components as any,
        source: 'MANUAL',
      },
      update: {
        name: cmPack.name,
        currency: cmPack.currency,
        currencySymbol: cmPack.currencySymbol,
        payFrequency: cmPack.payFrequency,
        structureHint: cmPack.structureHint,
        documents: cmPack.documents as any,
        statutoryNotes: cmPack.statutoryNotes as any,
        bankFormats: cmPack.bankFormats as any,
        features: cmPack.features as any,
        params: cmPack.params as any,
        defaultComponents: cmDefaultProfile.components as any,
      },
    });

    // 2) Cameroon HR Policy, Master Data, Timezone (Africa/Douala) & Shifts
    const cmShifts = [
      {
        code: 'CM-GS',
        name: 'Douala General Shift',
        category: 'GENERAL' as const,
        shortLabel: 'Douala HQ (08:00 - 17:00 WAT)',
        timings: '08:00 - 17:00',
        startTime: '08:00',
        endTime: '17:00',
        timeZone: 'Africa/Douala',
        gracePeriodMinutes: 15,
        halfDayHours: 4.5,
        color: '#2563eb',
        badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
        isCustom: true,
      },
      {
        code: 'CM-MS',
        name: 'Kribi Morning Field Shift',
        category: 'MORNING' as const,
        shortLabel: 'Morning (07:00 - 15:00 WAT)',
        timings: '07:00 - 15:00',
        startTime: '07:00',
        endTime: '15:00',
        timeZone: 'Africa/Douala',
        gracePeriodMinutes: 10,
        halfDayHours: 4,
        color: '#059669',
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        isCustom: true,
      },
      {
        code: 'CM-ES',
        name: 'Yaoundé Support Shift',
        category: 'EVENING' as const,
        shortLabel: 'Support (10:00 - 19:00 WAT)',
        timings: '10:00 - 19:00',
        startTime: '10:00',
        endTime: '19:00',
        timeZone: 'Africa/Douala',
        gracePeriodMinutes: 15,
        halfDayHours: 4.5,
        color: '#7c3aed',
        badgeClass: 'bg-violet-50 text-violet-700 border-violet-200',
        isCustom: true,
      },
    ];

    const employeeShiftOverrides: Record<string, { shiftCode: string }> = {
      'CM-001': { shiftCode: 'CM-GS' },
      'CM-002': { shiftCode: 'CM-GS' },
      'CM-003': { shiftCode: 'CM-GS' },
      'CM-004': { shiftCode: 'CM-GS' },
      'CM-005': { shiftCode: 'CM-ES' },
      'CM-006': { shiftCode: 'CM-GS' },
      'CM-007': { shiftCode: 'CM-ES' },
      'CM-008': { shiftCode: 'CM-MS' },
      'CM-009': { shiftCode: 'CM-MS' },
      'CM-010': { shiftCode: 'CM-GS' },
    };

    const cmRules: Partial<TenantHrRules> & Record<string, any> = {
      leave: {
        annualCasualLeave: 6,
        annualSickLeave: 15,
        annualEarnedLeave: 24,
        carryForwardLimit: 10,
        maternityLeaveDays: 98,
        paternityLeaveDays: 10,
      } as any,
      workWeek: {
        pattern: 'FIVE_DAY',
        customWeekOffDays: [0, 6],
      },
      attendance: {
        workStartTime: '08:00',
        workEndTime: '17:00',
        gracePeriodMinutes: 15,
        lateMarkAfterMinutes: 20,
        halfDayThresholdHours: 4.5,
        allowRemotePunch: true,
        requireGeofence: false,
        allowWebPunch: true,
        timeZone: 'Africa/Douala',
      } as any,
      roster: {
        workWeek: { pattern: 'FIVE_DAY', customWeekOffDays: [0, 6] },
        customShifts: cmShifts,
        employeeOverrides: employeeShiftOverrides,
      },
      masterData: {
        departments: [
          { id: 'dept-exec', code: 'EXEC', name: 'Executive', status: 'ACTIVE' },
          { id: 'dept-hr', code: 'HR', name: 'Human Resources', status: 'ACTIVE' },
          { id: 'dept-fin', code: 'FIN', name: 'Finance & CNPS', status: 'ACTIVE' },
          { id: 'dept-eng', code: 'ENG', name: 'Engineering & IT', status: 'ACTIVE' },
          { id: 'dept-sales', code: 'SLS', name: 'Sales & Distribution', status: 'ACTIVE' },
          { id: 'dept-ops', code: 'OPS', name: 'Operations & Logistics', status: 'ACTIVE' },
        ],
        designations: [
          { id: 'des-md', code: 'MD', title: 'Managing Director', status: 'ACTIVE' },
          { id: 'des-hr', code: 'HRM', title: 'HR & Admin Manager', status: 'ACTIVE' },
          { id: 'des-acc', code: 'CA', title: 'Chief Accountant', status: 'ACTIVE' },
          { id: 'des-pay', code: 'PAY', title: 'Payroll & Compliance Officer', status: 'ACTIVE' },
          { id: 'des-sse', code: 'SSE', title: 'Senior Software Engineer', status: 'ACTIVE' },
          { id: 'des-be', code: 'BE', title: 'Backend Developer', status: 'ACTIVE' },
          { id: 'des-sm', code: 'SM', title: 'Sales Manager', status: 'ACTIVE' },
          { id: 'des-ae', code: 'AE', title: 'Account Executive', status: 'ACTIVE' },
          { id: 'des-oc', code: 'OC', title: 'Operations Coordinator', status: 'ACTIVE' },
          { id: 'des-ls', code: 'LS', title: 'Logistics Supervisor', status: 'ACTIVE' },
        ],
        grades: [
          { id: 'g-exec', code: 'G5', name: 'Executive', minSalary: 1000000, maxSalary: 2500000, leaveQuota: 30, noticePeriodDays: 60, status: 'ACTIVE' },
          { id: 'g-mgr', code: 'G4', name: 'Manager', minSalary: 600000, maxSalary: 1200000, leaveQuota: 24, noticePeriodDays: 30, status: 'ACTIVE' },
          { id: 'g-sr', code: 'G3', name: 'Senior', minSalary: 450000, maxSalary: 900000, leaveQuota: 24, noticePeriodDays: 30, status: 'ACTIVE' },
          { id: 'g-mid', code: 'G2', name: 'Mid-Level', minSalary: 300000, maxSalary: 550000, leaveQuota: 21, noticePeriodDays: 30, status: 'ACTIVE' },
        ],
        costCentres: [
          { id: 'cc-dla', code: 'CC-DLA', name: 'Douala Headquarters', currency: 'XAF', annualBudget: 95000000, status: 'ACTIVE' },
          { id: 'cc-yao', code: 'CC-YAO', name: 'Yaoundé Branch', currency: 'XAF', annualBudget: 35000000, status: 'ACTIVE' },
          { id: 'cc-kbi', code: 'CC-KBI', name: 'Kribi Port Operations', currency: 'XAF', annualBudget: 40000000, status: 'ACTIVE' },
        ],
      },
      companyProfile: {
        companyName: 'Cameroon Tech & Logistics SARL',
        countryCode: 'CM',
        primaryCurrency: 'XAF',
        timeZone: 'Africa/Douala',
      },
    };
    await PolicyService.updateActiveRules(tenantId, actorOid, cmRules);

    // 3) 3-Level Org Structure (HQ -> Divisions -> Sites)
    const rootOrg = await prisma.orgUnit.create({
      data: {
        tenantId,
        levelOrder: 1,
        name: 'Cameroon Tech & Logistics SARL',
        path: 'Cameroon Tech & Logistics SARL',
        isLeaf: false,
        status: 'ACTIVE',
        createdByUserId: actorOid,
      },
    });

    const divTech = await prisma.orgUnit.create({
      data: {
        tenantId,
        parentId: rootOrg.id,
        levelOrder: 2,
        name: 'Technology & Innovation',
        path: `${rootOrg.name} / Technology & Innovation`,
        isLeaf: false,
        status: 'ACTIVE',
        createdByUserId: actorOid,
      },
    });
    const divCorp = await prisma.orgUnit.create({
      data: {
        tenantId,
        parentId: rootOrg.id,
        levelOrder: 2,
        name: 'Corporate Services & Finance',
        path: `${rootOrg.name} / Corporate Services & Finance`,
        isLeaf: false,
        status: 'ACTIVE',
        createdByUserId: actorOid,
      },
    });
    const divOps = await prisma.orgUnit.create({
      data: {
        tenantId,
        parentId: rootOrg.id,
        levelOrder: 2,
        name: 'Commercial & Port Operations',
        path: `${rootOrg.name} / Commercial & Port Operations`,
        isLeaf: false,
        status: 'ACTIVE',
        createdByUserId: actorOid,
      },
    });

    const deptParents: Array<{ name: string; parent: { id: string; path: string } }> = [
      { name: 'Executive', parent: divCorp },
      { name: 'Human Resources', parent: divCorp },
      { name: 'Finance & CNPS', parent: divCorp },
      { name: 'Engineering & IT', parent: divTech },
      { name: 'Sales & Distribution', parent: divOps },
      { name: 'Operations & Logistics', parent: divOps },
    ];
    const deptNames = deptParents.map((d) => d.name);
    const orgByDept: Record<string, string> = {};
    for (const d of deptParents) {
      const unit = await prisma.orgUnit.create({
        data: {
          tenantId,
          parentId: d.parent.id,
          levelOrder: 3,
          name: d.name,
          path: `${d.parent.path} / ${d.name}`,
          isLeaf: true,
          status: 'ACTIVE',
          createdByUserId: actorOid,
        },
      });
      orgByDept[d.name] = unit.id;
    }

    // 4) Work Locations (Douala, Yaoundé, Kribi)
    const locDouala = await prisma.workLocation.create({
      data: {
        tenantId,
        orgUnitId: rootOrg.id,
        name: 'Douala HQ — Bonanjo',
        address: 'Boulevard de la Liberté, Bonanjo, Douala, Cameroon',
        lat: 4.0435,
        lng: 9.6966,
        radiusMeters: 200,
        isActive: true,
        usage: 'BOTH',
      },
    });
    const locYaounde = await prisma.workLocation.create({
      data: {
        tenantId,
        orgUnitId: rootOrg.id,
        name: 'Yaoundé Branch — Bastos',
        address: 'Avenue Jean Paul II, Bastos, Yaoundé, Cameroon',
        lat: 3.8902,
        lng: 11.5146,
        radiusMeters: 200,
        isActive: true,
        usage: 'BOTH',
      },
    });
    const locKribi = await prisma.workLocation.create({
      data: {
        tenantId,
        orgUnitId: rootOrg.id,
        name: 'Kribi Port Logistics Hub',
        address: 'Zone Industrielle Port Autonome, Kribi, Cameroon',
        lat: 2.9373,
        lng: 9.9077,
        radiusMeters: 300,
        isActive: true,
        usage: 'BOTH',
      },
    });

    // 5) Cameroon Salary Structure Profile (XAF Monthly Gross)
    const cmProfile = await prisma.payrollComplianceProfile.create({
      data: {
        tenantId,
        name: cmDefaultProfile.name,
        country: cmDefaultProfile.country,
        currencyCode: cmDefaultProfile.currencyCode,
        anchorType: cmDefaultProfile.anchorType,
        components: cmDefaultProfile.components as any,
        isDefault: true,
      },
    });

    // 6) 10 Realistic Cameroon Employees
    const empSpecs = [
      { code: 'CM-001', first: 'Youssouf', last: 'Mohamadou', email: 'youssouf.mohamadou@camtech-cm.demo', phone: '+237 6 99 11 22 01', des: 'Managing Director', dept: 'Executive', loc: locDouala.id, gender: 'MALE', shift: 'CM-GS', gross: 1250000, joined: '2022-01-15', dob: '1984-06-12', bank: 'Afriland First Bank', acct: 'CM21100050001012345678901', cnps: '312-0145890-1' },
      { code: 'CM-002', first: 'Sonia', last: 'Mballa', email: 'sonia.mballa@camtech-cm.demo', phone: '+237 6 77 22 33 02', des: 'HR & Admin Manager', dept: 'Human Resources', loc: locDouala.id, gender: 'FEMALE', shift: 'CM-GS', gross: 650000, joined: '2022-05-01', dob: '1990-02-19', bank: 'Société Générale Cameroun', acct: 'CM21100030002023456789012', cnps: '312-0145890-2' },
      { code: 'CM-003', first: 'Jean-Luc', last: 'Kamdem', email: 'jeanluc.kamdem@camtech-cm.demo', phone: '+237 6 99 45 12 03', des: 'Chief Accountant', dept: 'Finance & CNPS', loc: locDouala.id, gender: 'MALE', shift: 'CM-GS', gross: 780000, joined: '2022-09-10', dob: '1987-11-04', bank: 'Ecobank Cameroun', acct: 'CM21100290003034567890123', cnps: '312-0145890-3' },
      { code: 'CM-004', first: 'Marie-Claire', last: 'Nguema', email: 'marie.nguema@camtech-cm.demo', phone: '+237 6 55 88 99 04', des: 'Senior Software Engineer', dept: 'Engineering & IT', loc: locDouala.id, gender: 'FEMALE', shift: 'CM-GS', gross: 850000, joined: '2023-02-01', dob: '1993-04-28', bank: 'Afriland First Bank', acct: 'CM21100050004045678901234', cnps: '312-0145890-4' },
      { code: 'CM-005', first: 'Emmanuel', last: 'Tchouassi', email: 'emmanuel.tchouassi@camtech-cm.demo', phone: '+237 6 90 44 55 05', des: 'Backend Developer', dept: 'Engineering & IT', loc: locYaounde.id, gender: 'MALE', shift: 'CM-ES', gross: 520000, joined: '2024-01-08', dob: '1996-08-14', bank: 'BICEC Cameroun', acct: 'CM21100010005056789012345', cnps: '312-0145890-5' },
      { code: 'CM-006', first: 'Aline', last: 'Fotso', email: 'aline.fotso@camtech-cm.demo', phone: '+237 6 70 12 34 06', des: 'Sales Manager', dept: 'Sales & Distribution', loc: locDouala.id, gender: 'FEMALE', shift: 'CM-GS', gross: 680000, joined: '2023-04-15', dob: '1991-12-30', bank: 'Société Générale Cameroun', acct: 'CM21100030006067890123456', cnps: '312-0145890-6' },
      { code: 'CM-007', first: 'Blaise', last: 'Njoya', email: 'blaise.njoya@camtech-cm.demo', phone: '+237 6 91 56 78 07', des: 'Account Executive', dept: 'Sales & Distribution', loc: locYaounde.id, gender: 'MALE', shift: 'CM-ES', gross: 380000, joined: '2024-07-01', dob: '1995-03-22', bank: 'Ecobank Cameroun', acct: 'CM21100290007078901234567', cnps: '312-0145890-7' },
      { code: 'CM-008', first: 'Diane', last: 'Essomba', email: 'diane.essomba@camtech-cm.demo', phone: '+237 6 56 23 45 08', des: 'Operations Coordinator', dept: 'Operations & Logistics', loc: locKribi.id, gender: 'FEMALE', shift: 'CM-MS', gross: 450000, joined: '2023-10-02', dob: '1994-09-05', bank: 'UBA Cameroon', acct: 'CM21100330008089012345678', cnps: '312-0145890-8' },
      { code: 'CM-009', first: 'Patrick', last: 'Ewodo', email: 'patrick.ewodo@camtech-cm.demo', phone: '+237 6 79 34 56 09', des: 'Logistics Supervisor', dept: 'Operations & Logistics', loc: locKribi.id, gender: 'MALE', shift: 'CM-MS', gross: 410000, joined: '2024-03-11', dob: '1992-01-17', bank: 'UBA Cameroon', acct: 'CM21100330009090123456789', cnps: '312-0145890-9' },
      { code: 'CM-010', first: 'Chantal', last: 'Abena', email: 'chantal.abena@camtech-cm.demo', phone: '+237 6 98 67 89 10', des: 'Payroll & Compliance Officer', dept: 'Finance & CNPS', loc: locDouala.id, gender: 'FEMALE', shift: 'CM-GS', gross: 490000, joined: '2025-01-06', dob: '1997-07-09', bank: 'Afriland First Bank', acct: 'CM21100050010001234567890', cnps: '312-0145890-0' },
    ];

    const createdEmps: Array<{ id: string; code: string; name: string; dept: string; gross: number; locId: string }> = [];

    for (const s of empSpecs) {
      const emp = await prisma.employee.create({
        data: {
          tenantId,
          employeeId: s.code,
          firstName: s.first,
          lastName: s.last,
          email: s.email,
          phone: s.phone,
          designation: s.des,
          department: s.dept,
          joiningDate: new Date(`${s.joined}T00:00:00.000Z`),
          dateOfBirth: new Date(`${s.dob}T00:00:00.000Z`),
          status: 'ACTIVE',
          gender: s.gender,
          locationId: s.loc,
          orgUnitId: orgByDept[s.dept] || rootOrg.id,
          totalLeaves: 24,
          customFields: {
            shiftCode: s.shift,
            timeZone: 'Africa/Douala',
            country: 'Cameroon',
            cnpsNumber: s.cnps,
            niuNumber: `P${s.dob.replace(/-/g, '')}${s.code.slice(-3)}W`,
          },
        },
      });

      createdEmps.push({ id: emp.id, code: s.code, name: `${s.first} ${s.last}`, dept: s.dept, gross: s.gross, locId: s.loc });

      await prisma.employmentHistory.create({
        data: {
          tenantId,
          employeeId: emp.id,
          changeType: 'INITIAL_HIRE',
          effectiveDate: new Date(`${s.joined}T00:00:00.000Z`),
          designation: s.des,
          department: s.dept,
          orgUnitId: orgByDept[s.dept] || rootOrg.id,
          locationId: s.loc,
          remarks: 'Joined Cameroon Tech & Logistics SARL',
        },
      });

      await prisma.employeePayrollProfile.create({
        data: {
          tenantId,
          employeeId: emp.id,
          countryCode: 'CM',
          bankName: s.bank,
          bankAccount: s.acct,
          ifsc: 'CM-DLA-001',
          ptState: 'LT',
          taxRegime: 'CM_IRPP_2026',
          taxIds: {
            cnps: s.cnps,
            niu: `P${s.dob.replace(/-/g, '')}${s.code.slice(-3)}W`,
          },
        },
      });

      await CompensationService.upsertCompensation(tenantId, {
        employeeId: emp.id,
        complianceProfileId: cmProfile.id,
        anchorType: 'MONTHLY_GROSS',
        anchorValue: s.gross,
        effectiveFrom: `${s.joined}T00:00:00.000Z`,
      });
    }

    // 7) Cameroon 2026 Public Holidays
    const cmHolidays = [
      { name: "New Year's Day (Jour de l'An)", date: '2026-01-01', type: 'Public Holiday', description: 'National statutory holiday in Cameroon' },
      { name: 'Youth Day (Fête de la Jeunesse)', date: '2026-02-11', type: 'Public Holiday', description: 'National Youth Day celebration' },
      { name: 'Eid al-Fitr (Fête du Ramadan)', date: '2026-03-20', type: 'Public Holiday', description: 'End of Ramadan observance' },
      { name: 'Good Friday (Vendredi Saint)', date: '2026-04-03', type: 'Public Holiday', description: 'Christian national holiday' },
      { name: 'Labour Day (Fête du Travail)', date: '2026-05-01', type: 'Public Holiday', description: 'International Workers Day' },
      { name: 'Ascension Day (Ascension)', date: '2026-05-14', type: 'Public Holiday', description: 'Christian national holiday' },
      { name: 'National Day (Fête Nationale)', date: '2026-05-20', type: 'Public Holiday', description: 'Cameroon Unification Day' },
      { name: 'Eid al-Adha (Fête du Mouton)', date: '2026-05-27', type: 'Public Holiday', description: 'Festival of Sacrifice' },
      { name: 'Assumption Day (Assomption)', date: '2026-08-15', type: 'Public Holiday', description: 'Catholic feast day' },
      { name: 'Christmas Day (Noël)', date: '2026-12-25', type: 'Public Holiday', description: 'Christmas Day celebration' },
    ];
    for (const h of cmHolidays) {
      await prisma.holiday.create({
        data: {
          tenantId,
          name: h.name,
          date: new Date(`${h.date}T00:00:00.000Z`),
          type: h.type,
          description: h.description,
          isActive: true,
        },
      });
    }

    // 8) Leave Accrual Plan & Realistic Leaves (current month, varied statuses including LOSS_OF_PAY)
    const demoNow = new Date();
    const demoYear = demoNow.getUTCFullYear();
    const demoMonth = demoNow.getUTCMonth(); // 0-indexed
    const demoTodayDay = demoNow.getUTCDate();
    const cmHolidayKeySet = new Set(cmHolidays.map((h) => h.date));
    const dateKeyOf = (d: Date) =>
      `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;

    // Collect weekdays in current month up to yesterday (so leaves always fall on real workdays, never holidays/weekends)
    const pastWorkdays: Date[] = [];
    for (let day = 1; day < demoTodayDay; day += 1) {
      const dt = new Date(Date.UTC(demoYear, demoMonth, day, 0, 0, 0, 0));
      const dow = dt.getUTCDay();
      if (dow === 0 || dow === 6) continue;
      if (cmHolidayKeySet.has(dateKeyOf(dt))) continue;
      pastWorkdays.push(dt);
    }
    const pickWorkday = (idxFromStart: number, fallbackDay: number) =>
      pastWorkdays[Math.min(Math.max(0, idxFromStart), Math.max(0, pastWorkdays.length - 1))] ||
      new Date(Date.UTC(demoYear, demoMonth, Math.min(fallbackDay, demoTodayDay), 0, 0, 0, 0));

    await prisma.leaveAccrualPlan.create({
      data: {
        tenantId,
        name: 'Cameroon Labour Code Standard',
        code: 'CM-STD-2026',
        frequency: 'MONTHLY',
        annualCasual: 6,
        annualSick: 15,
        annualEarned: 24,
        carryForwardLimit: 10,
        lapseUnusedCasual: true,
        lapseUnusedSick: true,
        enableEncashment: true,
        maxEncashmentDays: 12,
        minBalanceRetention: 10,
        isDefault: true,
        targetDepartments: [],
        targetGrades: ['All Levels'],
        enableProRata: true,
        proRataRounding: 'HALF_DAY',
        isActive: true,
      },
    });

    const approvedLeaveDateMap = new Map<string, Set<string>>();
    const markApprovedLeaveDays = (empId: string, start: Date, end: Date) => {
      const bucket = approvedLeaveDateMap.get(empId) || new Set<string>();
      const cur = new Date(start.getTime());
      while (cur <= end) {
        bucket.add(dateKeyOf(cur));
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
      approvedLeaveDateMap.set(empId, bucket);
    };

    const leaveSamples: Array<{
      idx: number;
      type: 'EARNED' | 'CASUAL' | 'SICK' | 'LOSS_OF_PAY';
      startDate: Date;
      endDate: Date;
      status: 'PENDING' | 'APPROVED' | 'REJECTED';
      reason: string;
    }> = [
      // Paid approved leaves (excluded from attendance logs so Calendar shows clean LEAVE tiles)
      { idx: 2, type: 'CASUAL', startDate: pickWorkday(2, 4), endDate: pickWorkday(2, 4), status: 'APPROVED', reason: 'Bank & CNPS paperwork (Douala)' },
      { idx: 3, type: 'EARNED', startDate: pickWorkday(4, 7), endDate: pickWorkday(6, 9), status: 'APPROVED', reason: 'Annual rest leave (congé payé)' },
      { idx: 5, type: 'CASUAL', startDate: pickWorkday(5, 8), endDate: pickWorkday(6, 9), status: 'APPROVED', reason: 'Client family event in Yaoundé' },
      { idx: 7, type: 'SICK', startDate: pickWorkday(3, 5), endDate: pickWorkday(4, 6), status: 'APPROVED', reason: 'Medical consultation and recovery' },
      { idx: 8, type: 'CASUAL', startDate: pickWorkday(7, 11), endDate: pickWorkday(7, 11), status: 'APPROVED', reason: 'Personal administrative appointment' },
      // Unpaid approved leaves (LOSS_OF_PAY — tests salary proration & Unpaid Days!)
      { idx: 6, type: 'LOSS_OF_PAY', startDate: pickWorkday(8, 14), endDate: pickWorkday(9, 15), status: 'APPROVED', reason: 'Unpaid personal travel (congé sans solde)' },
      { idx: 8, type: 'LOSS_OF_PAY', startDate: pickWorkday(10, 16), endDate: pickWorkday(10, 16), status: 'APPROVED', reason: 'Unpaid leave day (sans solde)' },
      // Pending & rejected requests for approvals/leaves workflow testing
      { idx: 4, type: 'EARNED', startDate: isoDateDaysAgo(-2), endDate: isoDateDaysAgo(-4), status: 'PENDING', reason: 'Family visit in Bafoussam' },
      { idx: 7, type: 'CASUAL', startDate: isoDateDaysAgo(-1), endDate: isoDateDaysAgo(-2), status: 'PENDING', reason: 'Passport renewal at Délégation' },
      { idx: 5, type: 'EARNED', startDate: pickWorkday(1, 2), endDate: pickWorkday(1, 2), status: 'REJECTED', reason: 'Overlapping end-of-month sales closing' },
    ];
    for (const lv of leaveSamples) {
      const emp = createdEmps[lv.idx];
      if (!emp) continue;
      if (lv.status === 'APPROVED') {
        markApprovedLeaveDays(emp.id, lv.startDate, lv.endDate);
      }
      await prisma.leave.create({
        data: {
          employeeId: emp.id,
          type: lv.type,
          startDate: lv.startDate,
          endDate: lv.endDate,
          reason: lv.reason,
          status: lv.status,
          appliedAt: isoDateDaysAgo(Math.max(1, Math.floor((demoNow.getTime() - lv.startDate.getTime()) / 86_400_000) + 2)),
          adminRemark:
            lv.status === 'APPROVED'
              ? lv.type === 'LOSS_OF_PAY'
                ? 'Approved unpaid leave — deducted in monthly payroll'
                : 'Approved by HR (Douala)'
              : lv.status === 'REJECTED'
                ? 'Please reschedule after closing.'
                : null,
        },
      });
    }

    // 9) Full Current Month Attendance Logs (WAT UTC+1) with varied Present / Late / Half-day / Absent
    // Skips weekends, Cameroon public holidays (e.g. Dec 25), and approved leave days cleanly.
    const lateReasons = [
      'Traffic at Pont du Wouri, Douala',
      'Heavy rain delay — Bonabéri',
      'Vehicle flat tire on Boulevard de la Liberté',
    ];
    // Per-employee realistic monthly scenarios (indexes into pastWorkdays)
    const absentIdxByEmp: Record<number, number[]> = {
      4: [9, 12], // CM-005 Emmanuel: 2 absent days
      5: [10],    // CM-006 Aline: 1 absent day
      7: [11],    // CM-008 Diane: 1 absent day
      9: [8],     // CM-010 Chantal: 1 absent day
    };
    const halfDayIdxByEmp: Record<number, number[]> = {
      1: [8],  // CM-002 Sonia: 1 half-day
      5: [13], // CM-006 Aline: 1 half-day
      9: [12], // CM-010 Chantal: 1 half-day
    };
    const lateIdxByEmp: Record<number, number[]> = {
      1: [3],       // CM-002 Sonia: 1 late
      2: [5, 11],   // CM-003 Jean-Luc: 2 late
      4: [2, 14],   // CM-005 Emmanuel: 2 late
      5: [3, 14],   // CM-006 Aline: 2 late
      6: [4],       // CM-007 Blaise: 1 late
      8: [2, 13],   // CM-009 Patrick: 2 late
      9: [5],       // CM-010 Chantal: 1 late
    };

    let attendanceCount = 0;
    const todayStart = new Date(Date.UTC(demoYear, demoMonth, demoTodayDay, 0, 0, 0, 0));
    const allMonthDates = [...pastWorkdays];
    if (
      todayStart.getUTCDay() !== 0 &&
      todayStart.getUTCDay() !== 6 &&
      !cmHolidayKeySet.has(dateKeyOf(todayStart))
    ) {
      allMonthDates.push(todayStart);
    }

    for (let dayIdx = 0; dayIdx < allMonthDates.length; dayIdx += 1) {
      const dayDate = allMonthDates[dayIdx];
      const dKey = dateKeyOf(dayDate);
      const isToday = dKey === dateKeyOf(todayStart);

      for (let i = 0; i < createdEmps.length; i += 1) {
        const emp = createdEmps[i];
        // Skip attendance if employee is on approved leave this day (so calendar shows clean LEAVE tile)
        if (approvedLeaveDateMap.get(emp.id)?.has(dKey)) continue;

        const isAbsent = !isToday && (absentIdxByEmp[i] || []).includes(dayIdx);
        const isHalfDay = !isToday && !isAbsent && (halfDayIdxByEmp[i] || []).includes(dayIdx);
        const isLate = !isToday && !isAbsent && !isHalfDay && (lateIdxByEmp[i] || []).includes(dayIdx);

        if (isAbsent) {
          await prisma.attendance.create({
            data: {
              employeeId: emp.id,
              date: dayDate,
              checkInTime: dayDate,
              checkOutTime: null,
              status: 'ABSENT',
              punchStatus: 'ACCEPTED',
              isActive: false,
              punchMode: 'MANUAL',
              rejectionReason: 'Unplanned absence (no check-in)',
            },
          });
        } else {
          const checkIn = watTimestamp(dayDate, isLate ? 8 : 7, isLate ? 28 + (i * 3) : 48 + (i % 10));
          const checkOut = isToday
            ? null
            : isHalfDay
              ? watTimestamp(dayDate, 13, 0 + (i % 15))
              : watTimestamp(dayDate, 17, 5 + (i % 20));
          await prisma.attendance.create({
            data: {
              employeeId: emp.id,
              date: dayDate,
              checkInTime: checkIn,
              checkOutTime: checkOut,
              status: isHalfDay ? 'HALFDAY' : isLate ? 'LATE' : 'PRESENT',
              punchStatus: 'ACCEPTED',
              isActive: isToday,
              punchMode: emp.locId === locKribi.id ? 'MOBILE' : 'WEB',
              rejectionReason: isLate
                ? lateReasons[(dayIdx + i) % lateReasons.length]
                : isHalfDay
                  ? 'Half-day — afternoon medical appointment'
                  : null,
            },
          });
        }
        attendanceCount += 1;
      }
    }

    // 10) Projects & Tasks
    const proj1 = await prisma.project.create({
      data: {
        tenantId,
        name: 'Douala ERP & Payroll Rollout',
        description: 'Full HRMS + CNPS/IRPP payroll deployment across Douala, Yaoundé, and Kribi.',
        status: 'ACTIVE',
        clientName: 'Cameroon Tech & Logistics SARL',
        billingType: 'INTERNAL',
      },
    });
    const proj2 = await prisma.project.create({
      data: {
        tenantId,
        name: 'CNPS & DSF Fiscal Compliance 2026',
        description: 'Monthly CNPS social security filings and annual OHADA DSF preparation.',
        status: 'ACTIVE',
        clientName: 'Internal Compliance',
        billingType: 'INTERNAL',
      },
    });

    const taskSpecs = [
      { title: 'Verify CNPS registration numbers for Kribi team', empIdx: 9, projId: proj2.id, status: 'IN_PROGRESS' as const, priority: 'HIGH' as const, dueOffset: 3 },
      { title: 'Finalize Q1 Douala enterprise sales forecast', empIdx: 5, projId: proj1.id, status: 'TODO' as const, priority: 'MEDIUM' as const, dueOffset: 5 },
      { title: 'Configure WAT shift alerts for field teams', empIdx: 3, projId: proj1.id, status: 'DONE' as const, priority: 'HIGH' as const, dueOffset: -2 },
      { title: 'Audit monthly IRPP & CAC tax bands', empIdx: 2, projId: proj2.id, status: 'IN_PROGRESS' as const, priority: 'HIGH' as const, dueOffset: 1 },
      { title: 'Collect signed contracts for new Yaoundé hires', empIdx: 1, projId: proj1.id, status: 'TODO' as const, priority: 'MEDIUM' as const, dueOffset: -1 }, // overdue for dashboard alert
      { title: 'Inspect port fleet GPS devices in Kribi', empIdx: 8, projId: proj1.id, status: 'DONE' as const, priority: 'LOW' as const, dueOffset: -4 },
    ];
    for (const ts of taskSpecs) {
      const emp = createdEmps[ts.empIdx];
      await prisma.task.create({
        data: {
          tenantId,
          title: ts.title,
          assignedTo: emp.id,
          assigneeIds: [emp.id],
          projectId: ts.projId,
          status: ts.status,
          priority: ts.priority,
          dueDate: isoDateDaysAgo(-ts.dueOffset),
          workDonePercent: ts.status === 'DONE' ? 100 : ts.status === 'IN_PROGRESS' ? 50 : 0,
          completedAt: ts.status === 'DONE' ? new Date() : null,
        },
      });
    }

    // 11) Assets & Allocations
    const assetSpecs = [
      { name: 'MacBook Pro 14" M3', type: 'Laptop', sn: 'CM-MBP-001', brand: 'Apple', model: 'MBP14-M3', assignIdx: 3 },
      { name: 'Dell Latitude 5540', type: 'Laptop', sn: 'CM-DEL-002', brand: 'Dell', model: 'Latitude 5540', assignIdx: 2 },
      { name: 'Samsung Galaxy S24', type: 'Phone', sn: 'CM-SAM-003', brand: 'Samsung', model: 'S24', assignIdx: 5 },
      { name: 'Toyota Hilux Field 4x4', type: 'Vehicle', sn: 'CM-VEH-004', brand: 'Toyota', model: 'Hilux 2025', assignIdx: 8 },
      { name: 'Lenovo ThinkPad T14', type: 'Laptop', sn: 'CM-LEN-005', brand: 'Lenovo', model: 'ThinkPad T14', assignIdx: null },
    ];
    for (const a of assetSpecs) {
      const created = await prisma.asset.create({
        data: {
          tenantId,
          name: a.name,
          type: a.type,
          serialNumber: a.sn,
          brand: a.brand,
          model: a.model,
          status: a.assignIdx != null ? 'Assigned' : 'Available',
          condition: 'Good',
          purchasedOn: '2025-03-10',
          warrantyUntil: '2028-03-10',
        },
      });
      if (a.assignIdx != null && createdEmps[a.assignIdx]) {
        await prisma.assetAllocation.create({
          data: {
            assetId: created.id,
            employeeId: createdEmps[a.assignIdx].id,
            issuedOn: '2025-03-15',
            conditionOnIssue: 'New',
            issuedBy: 'Sonia Mballa (HR Douala)',
            status: 'Active',
          },
        });
      }
    }

    // 12) Onboarding Hires (Cameroon)
    await prisma.onboardingHire.createMany({
      data: [
        {
          tenantId,
          name: 'Samuel Ndong',
          role: 'Field Logistics Officer',
          department: 'Operations & Logistics',
          email: 'samuel.ndong@camtech-cm.demo',
          phone: '+237 6 71 44 88 22',
          country: 'Cameroon',
          city: 'Kribi',
          source: 'MANUAL',
          progress: 60,
          joinDate: ymd(isoDateDaysAgo(-7)),
          status: 'In Progress',
          tasks: [
            { label: 'Collect National ID (CNI) & NIU', done: true },
            { label: 'Register with CNPS', done: true },
            { label: 'Assign Kribi Morning Shift', done: true },
            { label: 'Issue safety boots & GPS handheld', done: false },
            { label: 'Set XAF salary structure', done: false },
          ],
        },
        {
          tenantId,
          name: 'Carine Fokou',
          role: 'Junior Accountant',
          department: 'Finance & CNPS',
          email: 'carine.fokou@camtech-cm.demo',
          phone: '+237 6 95 22 11 44',
          country: 'Cameroon',
          city: 'Douala',
          source: 'MANUAL',
          progress: 20,
          joinDate: ymd(isoDateDaysAgo(-14)),
          status: 'Pending',
          tasks: [
            { label: 'Verify university degree & OHADA certificate', done: true },
            { label: 'Open Afriland / Ecobank salary account', done: false },
            { label: 'Sign employment contract', done: false },
            { label: 'Assign Douala HQ laptop', done: false },
            { label: 'Complete HR orientation', done: false },
          ],
        },
      ],
    });

    // 13) Sample Documents (real files on disk so inline preview & download work!)
    const docsDir = getTenantUploadDir('documents', tenantId);
    const docSpecs = [
      {
        name: 'Cameroon Labour Code Summary (Law 92/007)',
        filename: 'cameroon-labour-code-summary.html',
        category: 'Policy',
        uploadedBy: 'Sonia Mballa',
        tags: ['Cameroon', 'Compliance', 'Labour Code'],
        html: `<h1>Cameroon Labour Code Summary (Law No. 92/007)</h1><p><strong>Company:</strong> Cameroon Tech & Logistics SARL</p><p>Key statutory working hours (40h/week standard), annual paid leave (1.5 working days per month / 18+ days/year, enhanced to 24 days here), public holidays, and notice rules.</p>`,
      },
      {
        name: 'CNPS Monthly Declaration Guide (2026)',
        filename: 'cnps-monthly-declaration-guide-2026.html',
        category: 'Payroll',
        uploadedBy: 'Jean-Luc Kamdem',
        tags: ['CNPS', 'IRPP', 'XAF'],
        html: `<h1>CNPS & IRPP Monthly Filing Guide — 2026</h1><p>Covers Employee CNPS Pension (4.2% capped), Employer CNPS, IRPP progressive tax, CAC (10%), CFC, RAV, TDL, and FNE contributions in XAF (FCFA).</p>`,
      },
      {
        name: 'Douala HQ Employee Handbook',
        filename: 'douala-hq-employee-handbook.html',
        category: 'Onboarding',
        uploadedBy: 'Sonia Mballa',
        tags: ['Handbook', 'Douala', 'Cameroon'],
        html: `<h1>Douala HQ Employee Handbook</h1><p>Welcome to Cameroon Tech & Logistics SARL. Operating timezone: <strong>Africa/Douala (WAT, UTC+01:00)</strong>. Offices: Douala Bonanjo, Yaoundé Bastos, and Kribi Port Hub.</p>`,
      },
    ];
    for (const ds of docSpecs) {
      const diskName = `${Date.now()}-${sanitizeFilename(ds.filename)}`;
      const fullHtml = `<!doctype html><html><head><meta charset="utf-8"><title>${ds.name}</title></head><body style="font-family:Inter,system-ui,sans-serif;padding:32px;color:#0f172a;line-height:1.6;">${ds.html}</body></html>`;
      fs.writeFileSync(path.join(docsDir, diskName), fullHtml, 'utf8');
      const bytes = Buffer.byteLength(fullHtml, 'utf8');
      await prisma.document.create({
        data: {
          tenantId,
          name: ds.name,
          type: 'HTML',
          category: ds.category,
          uploadedBy: ds.uploadedBy,
          size: bytes < 1024 ? `${bytes} B` : `${Math.max(1, Math.round(bytes / 1024))} KB`,
          url: `/api/hrms/uploads/documents/${tenantId}/${diskName}`,
          status: 'Active',
          tags: ds.tags,
        },
      });
    }

    // 14) Family, Emergency Contacts & Nominees (first 4 employees)
    for (let i = 0; i < Math.min(4, createdEmps.length); i += 1) {
      const e = createdEmps[i];
      await prisma.employeeEmergencyContact.create({
        data: {
          tenantId,
          employeeId: e.id,
          name: i % 2 === 0 ? 'Aminatou Mohamadou' : 'Paul Mballa',
          relationship: i % 2 === 0 ? 'SPOUSE' : 'BROTHER',
          primaryPhone: `+237 6 91 50 40 0${i + 1}`,
          address: i === 0 ? 'Bonanjo, Douala' : 'Akwa, Douala',
          isPrimary: true,
        },
      }).catch(() => {});
      await prisma.employeeDependent.create({
        data: {
          tenantId,
          employeeId: e.id,
          fullName: i % 2 === 0 ? 'Ibrahim Mohamadou' : 'Claire Mballa',
          relationship: i % 2 === 0 ? 'SON' : 'DAUGHTER',
          gender: i % 2 === 0 ? 'MALE' : 'FEMALE',
          dateOfBirth: new Date(i % 2 === 0 ? '2016-05-12T00:00:00.000Z' : '2018-09-20T00:00:00.000Z'),
          isCoveredUnderGmc: true,
        },
      }).catch(() => {});
      await prisma.employeeNominee.create({
        data: {
          tenantId,
          employeeId: e.id,
          name: i % 2 === 0 ? 'Aminatou Mohamadou' : 'Paul Mballa',
          relationship: i % 2 === 0 ? 'SPOUSE' : 'BROTHER',
          dateOfBirth: new Date('1989-03-14T00:00:00.000Z'),
          scheme: 'GRATUITY',
          sharePercentage: 100,
        },
      }).catch(() => {});
    }

    // 15) Leave Accrual Ledger (credit history for every employee)
    for (const e of createdEmps) {
      await prisma.leaveAccrualLedger.create({
        data: {
          tenantId,
          employeeId: e.id,
          leaveType: 'EARNED',
          transactionType: 'OPENING_BALANCE',
          amount: 12,
          openingBalance: 0,
          closingBalance: 12,
          effectiveDate: new Date('2026-01-01T00:00:00.000Z'),
          description: '2026 Opening Balance (Cameroon Labour Code)',
          triggeredBy: 'System Demo Load',
        },
      }).catch(() => {});
    }

    // 16) Field Tracking (Assignments + GPS Pings in Douala, Yaoundé, Kribi)
    const todayKey = ymd(new Date());
    const fieldSpecs = [
      { idx: 5, loc: locDouala, status: 'VERIFIED' as const, time: '09:30', lat: 4.0441, lng: 9.6972, note: 'Client contract visit — Bonanjo Business District' },
      { idx: 6, loc: locYaounde, status: 'PENDING' as const, time: '14:00', lat: 3.8908, lng: 11.5152, note: 'Enterprise demo — Bastos, Yaoundé' },
      { idx: 8, loc: locKribi, status: 'VERIFIED' as const, time: '08:15', lat: 2.9378, lng: 9.9081, note: 'Container clearance check — Kribi Port Terminal' },
    ];
    for (let i = 0; i < fieldSpecs.length; i += 1) {
      const f = fieldSpecs[i];
      const emp = createdEmps[f.idx];
      if (!emp) continue;
      await prisma.fieldVisitAssignment.create({
        data: {
          dateKey: todayKey,
          employeeId: emp.id,
          locationId: f.loc.id,
          sequence: i + 1,
          plannedTime: f.time,
          status: f.status,
          verifiedAt: f.status === 'VERIFIED' ? new Date() : null,
          verifyLat: f.status === 'VERIFIED' ? f.lat : null,
          verifyLng: f.status === 'VERIFIED' ? f.lng : null,
          distanceMeters: f.status === 'VERIFIED' ? 42 : null,
          notes: f.note,
        },
      }).catch(() => {});
      await prisma.fieldVisitLocationPing.create({
        data: { employeeId: emp.id, lat: f.lat, lng: f.lng, recordedAt: new Date() },
      }).catch(() => {});
    }

    // 17) Timesheets
    let timesheetCount = 0;
    for (let dAgo = 1; dAgo <= 5; dAgo += 1) {
      for (const idx of [2, 3, 4, 8]) {
        const emp = createdEmps[idx];
        if (!emp) continue;
        await prisma.timesheetEntry.create({
          data: {
            tenantId,
            employeeId: emp.id,
            projectId: idx === 2 ? proj2.id : proj1.id,
            workDate: isoDateDaysAgo(dAgo),
            hours: dAgo % 2 === 0 ? 8 : 7.5,
            description: idx === 2 ? 'CNPS & IRPP statutory reconciliation' : 'Douala ERP module rollout & QA',
            billable: idx !== 2,
            status: dAgo <= 2 ? 'SUBMITTED' : 'APPROVED',
            submittedAt: isoDateDaysAgo(dAgo),
          },
        }).catch(() => {});
        timesheetCount += 1;
      }
    }

    // 18) Performance Cycle, Goal Sheets, Goals & Reviews
    const perfCycle = await prisma.performanceCycle.create({
      data: {
        tenantId,
        name: '2026 Annual Performance Review',
        fiscalYear: '2026',
        cycleType: 'ANNUAL',
        periodStart: new Date('2026-01-01T00:00:00.000Z'),
        periodEnd: new Date('2026-12-31T00:00:00.000Z'),
        eligibilityCutoff: new Date('2026-09-30T00:00:00.000Z'),
        goalsEnabled: true,
        status: 'ACTIVE',
        startedAt: new Date('2026-01-10T00:00:00.000Z'),
        createdByUserId: actorOid,
      },
    }).catch(() => null);
    if (perfCycle) {
      for (let i = 0; i < 6; i += 1) {
        const emp = createdEmps[i];
        const sheet = await prisma.performanceGoalSheet.create({
          data: {
            tenantId,
            cycleId: perfCycle.id,
            employeeId: emp.id,
            status: i < 3 ? 'APPROVED' : 'SUBMITTED',
            managerNote: 'Aligned with Cameroon 2026 growth plan.',
          },
        }).catch(() => null);
        if (sheet) {
          await prisma.performanceGoal.create({
            data: {
              tenantId,
              sheetId: sheet.id,
              cycleId: perfCycle.id,
              employeeId: emp.id,
              title: i === 2 ? 'Maintain 100% on-time CNPS & IRPP filings' : i === 3 ? 'Ship HRMS Douala ERP release with <1% bugs' : 'Achieve 95% department SLA compliance',
              category: 'Delivery',
              weight: 50,
              target: '95%',
              actual: '92%',
              progress: 78 + (i * 3) % 20,
              dueDate: new Date('2026-12-20T00:00:00.000Z'),
              createdByUserId: actorOid,
            },
          }).catch(() => {});
        }
        await prisma.performanceReview.create({
          data: {
            employeeId: emp.id,
            cycle: perfCycle.name,
            cycleType: 'ANNUAL',
            cycleId: perfCycle.id,
            status: i < 2 ? 'Completed' : 'In Progress',
            metrics: {
              taskScore: 92,
              attendanceScore: 96,
              leaveScore: 90,
              managerScore: 88,
              finalScore: 91.5,
              category: i < 2 ? 'Exceeds Expectations' : 'Meets Expectations',
            },
            insights: { strengths: ['Strong ownership', 'Reliable teamwork'], weaknesses: ['Cross-branch documentation'], recommendations: ['Lead Q1 mentoring'] },
            managerUserId: actorOid,
          },
        }).catch(() => {});
      }
    }

    // 19) Feedback & 1:1s
    if (actorOid) {
      await prisma.feedbackItem.createMany({
        data: [
          { tenantId, kind: 'PRAISE', visibility: 'PUBLIC', fromUserId: actorOid, toEmployeeId: createdEmps[2].id, message: 'Excellent work closing the CNPS declaration ahead of schedule!', tags: ['CNPS', 'Excellence'] },
          { tenantId, kind: 'PRAISE', visibility: 'PUBLIC', fromUserId: actorOid, toEmployeeId: createdEmps[3].id, message: 'Smooth rollout of the WAT shift rules for Douala and Kribi teams.', tags: ['Engineering', 'Impact'] },
          { tenantId, kind: 'COACHING', visibility: 'PRIVATE', fromUserId: actorOid, toEmployeeId: createdEmps[5].id, message: 'Great client feedback in Douala — focus next on enterprise pipeline hygiene.', tags: ['Sales'] },
        ],
      }).catch(() => {});
      await prisma.oneOnOne.createMany({
        data: [
          { tenantId, managerUserId: actorOid, employeeId: createdEmps[1].id, scheduledAt: isoDateDaysAgo(-2), status: 'SCHEDULED', agenda: 'Q1 Cameroon hiring plan & onboarding SLA review' },
          { tenantId, managerUserId: actorOid, employeeId: createdEmps[3].id, scheduledAt: isoDateDaysAgo(5), heldAt: isoDateDaysAgo(5), status: 'COMPLETED', agenda: 'ERP architecture & career growth', notes: 'Discussed Lead Engineer track for 2027.' },
        ],
      }).catch(() => {});
    }

    // 20) Talent, Skills, 9-Box & Succession
    const skillNames = [
      { code: 'OHADA-ACC', name: 'OHADA Accounting & CNPS', category: 'Finance' },
      { code: 'TS-NEXT', name: 'TypeScript & Next.js', category: 'Engineering' },
      { code: 'PORT-LOG', name: 'Port & Supply Chain Ops', category: 'Operations' },
      { code: 'B2B-SLS', name: 'Enterprise B2B Sales', category: 'Sales' },
    ];
    const createdSkills: string[] = [];
    for (const sk of skillNames) {
      const sDoc = await prisma.skillDefinition.create({
        data: { tenantId, code: sk.code, name: sk.name, category: sk.category, minRequiredLevel: 3, isActive: true },
      }).catch(() => null);
      if (sDoc) createdSkills.push(sDoc.id);
    }
    if (createdSkills.length) {
      await prisma.employeeSkill.create({ data: { tenantId, employeeId: createdEmps[2].id, skillId: createdSkills[0], proficiencyLevel: 5 } }).catch(() => {});
      await prisma.employeeSkill.create({ data: { tenantId, employeeId: createdEmps[3].id, skillId: createdSkills[1], proficiencyLevel: 5 } }).catch(() => {});
      await prisma.employeeSkill.create({ data: { tenantId, employeeId: createdEmps[8].id, skillId: createdSkills[2], proficiencyLevel: 4 } }).catch(() => {});
      await prisma.employeeSkill.create({ data: { tenantId, employeeId: createdEmps[5].id, skillId: createdSkills[3], proficiencyLevel: 4 } }).catch(() => {});
    }
    const nineBoxSpecs = [
      { idx: 0, perf: 3, pot: 3, grid: 'STAR', risk: 'LOW', impact: 'HIGH' },
      { idx: 2, perf: 3, pot: 2, grid: 'HIGH_PERFORMER', risk: 'LOW', impact: 'HIGH' },
      { idx: 3, perf: 3, pot: 3, grid: 'STAR', risk: 'MEDIUM', impact: 'HIGH' },
      { idx: 5, perf: 2, pot: 3, grid: 'HIGH_POTENTIAL', risk: 'LOW', impact: 'MEDIUM' },
      { idx: 8, perf: 2, pot: 2, grid: 'CORE_PLAYER', risk: 'LOW', impact: 'MEDIUM' },
    ];
    for (const nb of nineBoxSpecs) {
      await prisma.talentAssessment.create({
        data: {
          tenantId,
          employeeId: createdEmps[nb.idx].id,
          performanceLevel: nb.perf,
          potentialLevel: nb.pot,
          nineBoxGrid: nb.grid,
          flightRisk: nb.risk,
          impactOfLoss: nb.impact,
          strengths: ['Execution', 'Domain expertise'],
          developmentAreas: ['Strategic leadership'],
          assessedYear: '2026',
          assessedByUserId: actorOid,
        },
      }).catch(() => {});
    }
    await prisma.successionPlan.create({
      data: {
        tenantId,
        positionTitle: 'Chief Accountant',
        department: 'Finance & CNPS',
        currentIncumbentId: createdEmps[2].id,
        criticality: 'HIGH',
        targetReadinessDate: new Date('2027-06-30T00:00:00.000Z'),
        status: 'ACTIVE',
      },
    }).catch(() => {});

    // 21) Compensation Planning (XAF Cycle + Dept Budgets + Recommendations)
    const compCycle = await prisma.compensationCycle.create({
      data: {
        tenantId,
        name: 'FY 2026 Annual Merit Cycle (XAF)',
        code: 'COMP-2026-CM',
        fiscalYear: '2026',
        effectiveDate: new Date('2027-01-01T00:00:00.000Z'),
        status: 'PLANNING',
        totalBudgetAmount: 18000000,
        currency: 'XAF',
        overallHikePercent: 8.0,
      },
    }).catch(() => null);
    if (compCycle) {
      await prisma.departmentBudgetPool.createMany({
        data: [
          { tenantId, cycleId: compCycle.id, department: 'Engineering & IT', allocatedBudget: 7500000, spentBudget: 2100000, eligibleHeadcount: 2, averageHikePercent: 9 },
          { tenantId, cycleId: compCycle.id, department: 'Finance & CNPS', allocatedBudget: 5500000, spentBudget: 1200000, eligibleHeadcount: 2, averageHikePercent: 7.5 },
          { tenantId, cycleId: compCycle.id, department: 'Sales & Distribution', allocatedBudget: 5000000, spentBudget: 950000, eligibleHeadcount: 2, averageHikePercent: 8 },
        ],
      }).catch(() => {});
      for (const rec of [
        { idx: 3, pct: 10, rating: 4.6 },
        { idx: 2, pct: 8, rating: 4.3 },
        { idx: 5, pct: 7, rating: 4.1 },
      ]) {
        const emp = createdEmps[rec.idx];
        const annual = emp.gross * 12;
        const hike = Math.round((annual * rec.pct) / 100);
        await prisma.employeeIncrementRecommendation.create({
          data: {
            tenantId,
            cycleId: compCycle.id,
            employeeId: emp.id,
            currentCtc: annual,
            performanceRating: rec.rating,
            recommendedPercent: rec.pct,
            recommendedHikeAmount: hike,
            newProposedCtc: annual + hike,
            managerNotes: 'Consistent delivery across Cameroon operations.',
            status: 'SUBMITTED',
          },
        }).catch(() => {});
      }
    }

    // 22) Workforce Planning (Headcount Plans + Job Requisitions)
    await prisma.headcountPlan.createMany({
      data: [
        { tenantId, fiscalYear: '2026', department: 'Engineering & IT', approvedHeadcount: 4, budgetedCtcCap: 32000000, notes: 'Add 2 developers in Douala/Yaoundé' },
        { tenantId, fiscalYear: '2026', department: 'Operations & Logistics', approvedHeadcount: 4, budgetedCtcCap: 22000000, notes: 'Expand Kribi Port shift coverage' },
      ],
    }).catch(() => {});
    await prisma.jobRequisition.createMany({
      data: [
        {
          tenantId,
          requisitionNumber: 'REQ-CM-2026-001',
          title: 'Full Stack Developer (Douala)',
          department: 'Engineering & IT',
          numberOfOpenings: 1,
          budgetedMinCtc: 6000000,
          budgetedMaxCtc: 9600000,
          employmentType: 'FULL_TIME',
          justification: 'Support ERP scaling for enterprise clients.',
          status: 'APPROVED',
          currentDepartmentHeadcount: 2,
          approvedDepartmentBudget: 4,
          raisedByUserId: actorOid,
        },
        {
          tenantId,
          requisitionNumber: 'REQ-CM-2026-002',
          title: 'Kribi Field Logistics Coordinator',
          department: 'Operations & Logistics',
          numberOfOpenings: 1,
          budgetedMinCtc: 4200000,
          budgetedMaxCtc: 6000000,
          employmentType: 'FULL_TIME',
          justification: 'Morning port dispatch coverage.',
          status: 'SUBMITTED',
          currentDepartmentHeadcount: 2,
          approvedDepartmentBudget: 4,
          raisedByUserId: actorOid,
        },
      ],
    }).catch(() => {});

    // 23) Training (POSH & Safety) + Assignments
    const c1 = await prisma.trainingCourse.create({
      data: {
        tenantId,
        code: 'CM-POSH-2026',
        title: 'Workplace Respect & Anti-Harassment (POSH)',
        category: 'Compliance',
        description: 'Mandatory annual workplace dignity & reporting policy training.',
        durationMinutes: 45,
        isMandatory: true,
        targetDepartments: [],
        passScorePercent: 80,
      },
    }).catch(() => null);
    const c2 = await prisma.trainingCourse.create({
      data: {
        tenantId,
        code: 'CM-HSE-2026',
        title: 'CNPS Health & Port Safety Orientation',
        category: 'Safety',
        description: 'Occupational safety standards for Douala & Kribi field teams.',
        durationMinutes: 60,
        isMandatory: true,
        targetDepartments: ['Operations & Logistics'],
        passScorePercent: 85,
      },
    }).catch(() => null);
    if (c1) {
      for (let i = 0; i < 6; i += 1) {
        await prisma.trainingAssignment.create({
          data: {
            tenantId,
            courseId: c1.id,
            employeeId: createdEmps[i].id,
            dueDate: isoDateDaysAgo(-14),
            status: i < 3 ? 'COMPLETED' : 'IN_PROGRESS',
            completedAt: i < 3 ? isoDateDaysAgo(3) : null,
            score: i < 3 ? 92 : null,
          },
        }).catch(() => {});
      }
    }
    if (c2) {
      await prisma.trainingAssignment.create({
        data: { tenantId, courseId: c2.id, employeeId: createdEmps[8].id, dueDate: isoDateDaysAgo(-10), status: 'COMPLETED', completedAt: isoDateDaysAgo(2), score: 95 },
      }).catch(() => {});
    }

    // 24) Policy Center Documents + HR Letters (14 Templates + 2 Issued Letters) + PayslipTemplate + Expenses/Loans
    await prisma.policyDocument.createMany({
      data: [
        { tenantId, title: 'Cameroon Leave & Attendance Policy', category: 'LEAVE_ATTENDANCE', region: 'CM', source: 'MANUAL', summary: 'Mon–Fri WAT work week, 24 annual earned days, CNPS-compliant sick leave.', status: 'PUBLISHED', uploadedByUserId: actorOid },
        { tenantId, title: 'Workplace Conduct & Anti-Harassment Policy', category: 'LEAVE_ATTENDANCE', region: 'CM', source: 'MANUAL', summary: 'Zero-tolerance code of conduct across Douala, Yaoundé, and Kribi offices.', status: 'PUBLISHED', uploadedByUserId: actorOid },
      ],
    }).catch(() => {});

    for (const tpl of DEFAULT_LETTER_TEMPLATES) {
      await prisma.hrTemplate.create({
        data: {
          tenantId,
          type: 'LETTER',
          code: tpl.code,
          name: tpl.name,
          description: tpl.description,
          isDefault: tpl.isDefault,
          config: tpl.config as any,
        },
      }).catch(() => {});
    }
    await prisma.issuedLetter.createMany({
      data: [
        {
          tenantId,
          referenceNo: 'LTR-OFFER-2026-0001',
          letterType: 'OFFER',
          title: 'Offer Letter',
          subject: 'Offer of Employment - Senior Software Engineer',
          bodyHtml: `<div style="font-family:Georgia,serif;padding:24px;"><h2>Cameroon Tech & Logistics SARL</h2><p>Dear Marie-Claire,</p><p>We are pleased to offer you the position of <strong>Senior Software Engineer</strong> in Douala at <strong>850,000 XAF/month</strong>.</p></div>`,
          employeeId: createdEmps[3].id,
          employeeName: createdEmps[3].name,
          employeeCode: createdEmps[3].code,
          recipientEmail: 'marie.nguema@camtech-cm.demo',
          status: 'ISSUED',
          issuedByUserId: actorOid,
        },
        {
          tenantId,
          referenceNo: 'LTR-CONFIRMATION-2026-0002',
          letterType: 'CONFIRMATION',
          title: 'Confirmation Letter',
          subject: 'Confirmation of Employment - Chief Accountant',
          bodyHtml: `<div style="font-family:Georgia,serif;padding:24px;"><h2>Cameroon Tech & Logistics SARL</h2><p>Dear Jean-Luc,</p><p>Your employment as <strong>Chief Accountant</strong> is hereby confirmed effective immediately.</p></div>`,
          employeeId: createdEmps[2].id,
          employeeName: createdEmps[2].name,
          employeeCode: createdEmps[2].code,
          recipientEmail: 'jeanluc.kamdem@camtech-cm.demo',
          status: 'ISSUED',
          issuedByUserId: actorOid,
        },
      ],
    }).catch(() => {});

    await prisma.payslipTemplate.create({
      data: {
        tenantId,
        name: 'Cameroon XAF Payslip',
        layout: 'DETAILED',
        companyName: 'Cameroon Tech & Logistics SARL',
        showOt: true,
        showClaims: true,
        showPfEsic: true,
        showYtd: true,
        footerNote: 'Generated in XAF (FCFA) — CNPS / IRPP / CAC / CFC / RAV / TDL / FNE.',
        isDefault: true,
      },
    }).catch(() => {});

    await prisma.expenseClaim.createMany({
      data: [
        { tenantId, employeeId: createdEmps[5].id, category: 'TRAVEL', amount: 45000, claimDate: isoDateDaysAgo(3), description: 'Douala → Yaoundé client travel', status: 'PENDING' },
        { tenantId, employeeId: createdEmps[8].id, category: 'FUEL', amount: 30000, claimDate: isoDateDaysAgo(6), description: 'Kribi port fleet fuel reimbursement', status: 'APPROVED', approvedByUserId: actorOid, approvedAt: isoDateDaysAgo(4) },
      ],
    }).catch(() => {});

    const curMonthStr = `${new Date().getUTCFullYear()}-${String(new Date().getUTCMonth() + 1).padStart(2, '0')}`;
    await prisma.employeeLoan.create({
      data: {
        tenantId,
        employeeId: createdEmps[4].id,
        loanType: 'SALARY_ADVANCE',
        principal: 150000,
        emiAmount: 50000,
        tenureMonths: 3,
        remainingBalance: 100000,
        emisPaid: 1,
        startMonth: curMonthStr,
        status: 'ACTIVE',
        notes: '3-month salary advance approved by Finance Douala.',
      },
    }).catch(() => {});

    // 25) Approvals Queue
    await prisma.approvalRequest.createMany({
      data: [
        {
          tenantId,
          type: 'LEAVE',
          status: 'PENDING',
          currentLevel: 1,
          maxLevel: 2,
          requesterId: actorOid,
          orgUnitId: orgByDept['Sales & Distribution'] || rootOrg.id,
          payload: { employeeName: createdEmps[6].name, summary: 'Casual Leave (2 days) — Personal administrative appointment', department: 'Sales & Distribution' },
        },
        {
          tenantId,
          type: 'EMPLOYEE_CHANGE',
          status: 'PENDING',
          currentLevel: 1,
          maxLevel: 1,
          requesterId: actorOid,
          orgUnitId: orgByDept['Engineering & IT'] || rootOrg.id,
          payload: { employeeName: createdEmps[4].name, summary: 'Shift change request to Douala General Shift (WAT)', department: 'Engineering & IT' },
        },
      ],
    }).catch(() => {});

    // 26) Separations (1 active notice case) + Draft F&F Settlement
    const sepReq = await prisma.separationRequest.create({
      data: {
        tenantId,
        employeeId: createdEmps[7].id,
        requesterUserId: actorOid,
        orgUnitId: orgByDept['Operations & Logistics'] || rootOrg.id,
        exitType: 'RESIGNATION',
        reason: 'Relocating to Garoua for family reasons.',
        submittedAt: isoDateDaysAgo(7),
        requestedLWD: isoDateDaysAgo(-23),
        noticePeriodDays: 30,
        status: 'IN_NOTICE',
        hrRemark: 'Handover & asset recovery scheduled in Kribi.',
        checklist: [
          { label: 'Knowledge transfer complete', done: false },
          { label: 'Return company phone & badge', done: false },
          { label: 'CNPS final statement prepared', done: false },
        ],
      },
    }).catch(() => null);
    if (sepReq) {
      await prisma.fullAndFinalSettlement.create({
        data: {
          tenantId,
          employeeId: createdEmps[7].id,
          separationRequestId: sepReq.id,
          lastWorkingDay: isoDateDaysAgo(-23),
          yearsOfService: 3.2,
          pendingSalary: 450000,
          leaveEncashment: 90000,
          leaveEncashDays: 6,
          netPayable: 540000,
          status: 'DRAFT',
          notes: 'Draft Cameroon XAF F&F settlement.',
          createdByUserId: actorOid,
        },
      }).catch(() => {});
    }

    // 27) Draft Payroll Run for Current Month (with real CM IRPP/CNPS calculations)
    const now = new Date();
    const currentPeriod = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    let payrollRunCreated = false;
    try {
      await PayrollService.runMonthlyPayroll(tenantId, currentPeriod, {
        runByUserId: actorOid || undefined,
        force: true,
        notes: 'Cameroon demo payroll run (XAF — CNPS / IRPP / CAC / RAV / TDL / CFC / FNE)',
      });
      payrollRunCreated = true;
    } catch (err: any) {
      console.warn('[demo-data] skipped draft payroll run:', err?.message || err);
    }

    if (actorOid) {
      await prisma.notification.create({
        data: {
          tenantId,
          userId: actorOid,
          event: 'SYSTEM',
          type: 'system',
          title: 'Cameroon Demo Company Ready',
          description: 'All HRMS modules populated for Cameroon Tech & Logistics SARL (XAF, Africa/Douala).',
          relatedPath: '/',
          isRead: false,
        },
      }).catch(() => {});
    }

    return {
      company: 'Cameroon Tech & Logistics SARL',
      country: 'Cameroon (CM)',
      currency: 'XAF',
      timeZone: 'Africa/Douala',
      cleared: cleared.totalDeleted,
      created: {
        employees: createdEmps.length,
        locations: 3,
        divisions: 3,
        departments: deptNames.length,
        shifts: cmShifts.length,
        holidays: cmHolidays.length,
        leaves: leaveSamples.length,
        attendanceLogs: attendanceCount,
        fieldVisits: fieldSpecs.length,
        timesheets: timesheetCount,
        projects: 2,
        tasks: taskSpecs.length,
        assets: assetSpecs.length,
        onboardingHires: 2,
        documents: docSpecs.length,
        letterTemplates: DEFAULT_LETTER_TEMPLATES.length,
        issuedLetters: 2,
        policies: 2,
        courses: 2,
        approvals: 2,
        separations: sepReq ? 1 : 0,
        payrollRun: payrollRunCreated ? currentPeriod : null,
      },
    };
  }
}
