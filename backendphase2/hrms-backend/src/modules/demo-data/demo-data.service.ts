import prisma from '../../shared/prisma';
import { PolicyService } from '../policies/policy.service';
import { CompensationService } from '../compensation/compensation.service';
import { DEFAULT_COMPLIANCE_PROFILES } from '../compensation/default-profiles';
import { COUNTRY_PACKS } from '../payroll/country-packs';
import { PayrollService } from '../payroll/payroll.service';
import { TenantHrRules } from '../policies/policy-rules';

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
    await safeDeleteMany('documents', () => prisma.document.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('onboardingHires', () => prisma.onboardingHire.deleteMany({ where: { tenantId } }), stats);
    await safeDeleteMany('issuedLetters', () => prisma.issuedLetter.deleteMany({ where: { tenantId } }), stats);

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
    const actorOid = toOptOid(actorUserId);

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

    // 3) Org Structure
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

    const deptNames = ['Executive', 'Human Resources', 'Finance & CNPS', 'Engineering & IT', 'Sales & Distribution', 'Operations & Logistics'];
    const orgByDept: Record<string, string> = {};
    for (const dName of deptNames) {
      const unit = await prisma.orgUnit.create({
        data: {
          tenantId,
          parentId: rootOrg.id,
          levelOrder: 2,
          name: dName,
          path: `${rootOrg.name} / ${dName}`,
          isLeaf: true,
          status: 'ACTIVE',
          createdByUserId: actorOid,
        },
      });
      orgByDept[dName] = unit.id;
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

    // 8) Leave Accrual Plan & Sample Leaves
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

    const leaveSamples = [
      { idx: 4, type: 'EARNED' as const, startOffset: 2, endOffset: 5, status: 'PENDING' as const, reason: 'Family visit in Bafoussam' },
      { idx: 6, type: 'CASUAL' as const, startOffset: 1, endOffset: 2, status: 'PENDING' as const, reason: 'Personal administrative appointment' },
      { idx: 3, type: 'EARNED' as const, startOffset: -6, endOffset: -4, status: 'APPROVED' as const, reason: 'Annual rest leave (congé payé)' },
      { idx: 7, type: 'SICK' as const, startOffset: -9, endOffset: -8, status: 'APPROVED' as const, reason: 'Medical consultation and recovery' },
      { idx: 8, type: 'CASUAL' as const, startOffset: -3, endOffset: -3, status: 'APPROVED' as const, reason: 'Bank & CNPS paperwork' },
      { idx: 5, type: 'EARNED' as const, startOffset: -12, endOffset: -10, status: 'REJECTED' as const, reason: 'Overlapping end-of-month sales closing' },
    ];
    for (const lv of leaveSamples) {
      const emp = createdEmps[lv.idx];
      if (!emp) continue;
      await prisma.leave.create({
        data: {
          employeeId: emp.id,
          type: lv.type,
          startDate: isoDateDaysAgo(-lv.startOffset),
          endDate: isoDateDaysAgo(-lv.endOffset),
          reason: lv.reason,
          status: lv.status,
          appliedAt: isoDateDaysAgo(Math.max(1, -lv.startOffset + 2)),
          adminRemark: lv.status === 'APPROVED' ? 'Approved by HR (Douala)' : lv.status === 'REJECTED' ? 'Please reschedule after closing.' : null,
        },
      });
    }

    // 9) Attendance Logs (Last 10 working days + today, WAT UTC+1)
    let attendanceCount = 0;
    for (let dAgo = 14; dAgo >= 0; dAgo -= 1) {
      const dayDate = isoDateDaysAgo(dAgo);
      const dow = dayDate.getUTCDay();
      if (dow === 0 || dow === 6) continue; // Mon-Fri working week
      for (let i = 0; i < createdEmps.length; i += 1) {
        const emp = createdEmps[i];
        const isToday = dAgo === 0;
        const isLate = (dAgo + i) % 9 === 0;
        const checkIn = watTimestamp(dayDate, isLate ? 8 : 7, isLate ? 32 : 48 + (i % 10));
        const checkOut = isToday ? null : watTimestamp(dayDate, 17, 5 + (i % 20));
        await prisma.attendance.create({
          data: {
            employeeId: emp.id,
            date: dayDate,
            checkInTime: checkIn,
            checkOutTime: checkOut,
            status: isLate ? 'LATE' : 'PRESENT',
            punchStatus: 'ACCEPTED',
            isActive: isToday,
            punchMode: emp.locId === locKribi.id ? 'MOBILE' : 'WEB',
            rejectionReason: isLate ? 'Traffic at Pont du Wouri, Douala' : null,
          },
        });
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

    // 13) Sample Documents
    await prisma.document.createMany({
      data: [
        {
          tenantId,
          name: 'Cameroon Labour Code Summary (Law 92/007)',
          type: 'PDF',
          category: 'Policy',
          uploadedBy: 'Sonia Mballa',
          size: '240 KB',
          url: '/policies',
          status: 'Active',
          tags: ['Cameroon', 'Compliance', 'Labour Code'],
        },
        {
          tenantId,
          name: 'CNPS Monthly Declaration Guide (2026)',
          type: 'PDF',
          category: 'Payroll',
          uploadedBy: 'Jean-Luc Kamdem',
          size: '180 KB',
          url: '/payroll',
          status: 'Active',
          tags: ['CNPS', 'IRPP', 'XAF'],
        },
        {
          tenantId,
          name: 'Douala HQ Employee Handbook',
          type: 'PDF',
          category: 'Onboarding',
          uploadedBy: 'Sonia Mballa',
          size: '310 KB',
          url: '/policies',
          status: 'Active',
          tags: ['Handbook', 'Douala', 'Cameroon'],
        },
      ],
    });

    // 14) Draft Payroll Run for Current Month (with real CM IRPP/CNPS calculations)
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

    return {
      company: 'Cameroon Tech & Logistics SARL',
      country: 'Cameroon (CM)',
      currency: 'XAF',
      timeZone: 'Africa/Douala',
      cleared: cleared.totalDeleted,
      created: {
        employees: createdEmps.length,
        locations: 3,
        departments: deptNames.length,
        shifts: cmShifts.length,
        holidays: cmHolidays.length,
        leaves: leaveSamples.length,
        attendanceLogs: attendanceCount,
        projects: 2,
        tasks: taskSpecs.length,
        assets: assetSpecs.length,
        onboardingHires: 2,
        documents: 3,
        payrollRun: payrollRunCreated ? currentPeriod : null,
      },
    };
  }
}
