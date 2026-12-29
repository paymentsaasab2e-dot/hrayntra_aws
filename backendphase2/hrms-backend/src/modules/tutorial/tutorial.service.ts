import prisma from '../../shared/prisma';

const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;

export type LiveStepCheck = {
  verified: boolean;
  count: number;
  detail: string;
};

async function safeCount(fn: () => Promise<number>): Promise<number> {
  try {
    return await fn();
  } catch {
    return 0;
  }
}

export class TutorialService {
  /**
   * Compute REAL verification state from tenant MongoDB collections.
   * Never trusts client-claimed completion for data-backed workflow steps.
   */
  static async computeLiveChecks(tenantId: string): Promise<{
    checks: Record<string, LiveStepCheck>;
    countryCode: string;
    currency: string;
    timeZone: string;
  }> {
    const [
      policyVersion,
      countryPacks,
      orgUnits,
      locations,
      holidays,
      users,
      onboardingHires,
      employees,
      linkedUsers,
      salaryProfiles,
      compensations,
      documents,
      realUploadedDocs,
      assets,
      assetAllocations,
      attendance,
      leaves,
      tasks,
      timesheets,
      approvals,
      goals,
      reviews,
      trainings,
      policies,
      payrollRuns,
      issuedLetters,
      letterTemplates,
      separations,
      settlements,
    ] = await Promise.all([
      prisma.policyVersion
        .findFirst({ where: { tenantId, isActive: true }, select: { rules: true } })
        .catch(() => null),
      prisma.tenantCountryPack
        .findMany({ where: { tenantId }, select: { code: true, currency: true }, orderBy: { createdAt: 'desc' } })
        .catch(() => [] as Array<{ code: string; currency: string }>),
      safeCount(() => prisma.orgUnit.count({ where: { tenantId } })),
      safeCount(() => prisma.workLocation.count({ where: { tenantId } })),
      safeCount(() => prisma.holiday.count({ where: { tenantId } })),
      safeCount(() => prisma.user.count({ where: { tenantId } })),
      safeCount(() => prisma.onboardingHire.count({ where: { tenantId } })),
      safeCount(() => prisma.employee.count({ where: { tenantId } })),
      safeCount(() => prisma.employee.count({ where: { tenantId, userId: { not: null } } })),
      safeCount(() => prisma.payrollComplianceProfile.count({ where: { tenantId } })),
      safeCount(() => prisma.employeeCompensation.count({ where: { tenantId } })),
      safeCount(() => prisma.document.count({ where: { tenantId } })),
      safeCount(() =>
        prisma.document.count({
          where: { tenantId, url: { contains: '/uploads/documents/' } },
        })
      ),
      safeCount(() => prisma.asset.count({ where: { tenantId } })),
      safeCount(() =>
        prisma.assetAllocation.count({
          where: { asset: { tenantId } },
        })
      ),
      safeCount(() => prisma.attendance.count({ where: { employee: { tenantId } } })),
      safeCount(() => prisma.leave.count({ where: { employee: { tenantId } } })),
      safeCount(() => prisma.task.count({ where: { tenantId } })),
      safeCount(() => prisma.timesheetEntry.count({ where: { tenantId } })),
      safeCount(() => prisma.approvalRequest.count({ where: { tenantId } })),
      safeCount(() => prisma.performanceGoal.count({ where: { tenantId } })),
      safeCount(() => prisma.performanceReview.count({ where: { employee: { tenantId } } })),
      safeCount(() => prisma.trainingCourse.count({ where: { tenantId } })),
      safeCount(() => prisma.policyDocument.count({ where: { tenantId } })),
      safeCount(() => prisma.payrollRun.count({ where: { tenantId } })),
      safeCount(() => prisma.issuedLetter.count({ where: { tenantId } })),
      safeCount(() => prisma.hrTemplate.count({ where: { tenantId, type: 'LETTER' } })),
      safeCount(() => prisma.separationRequest.count({ where: { tenantId } })),
      safeCount(() => prisma.fullAndFinalSettlement.count({ where: { tenantId } })),
    ]);

    const rules = (policyVersion?.rules as Record<string, any>) || {};
    const shiftList = Array.isArray(rules?.roster?.customShifts) ? rules.roster.customShifts : [];
    const primaryPack = countryPacks[0] || null;
    const countryCode =
      primaryPack?.code ||
      rules?.companyProfile?.countryCode ||
      'IN';
    const currency =
      primaryPack?.currency ||
      rules?.companyProfile?.primaryCurrency ||
      (countryCode === 'CM' ? 'XAF' : 'INR');
    const timeZone =
      rules?.companyProfile?.timeZone ||
      rules?.attendance?.timeZone ||
      (countryCode === 'CM' ? 'Africa/Douala' : 'UTC');

    const hasCompanySetup = Boolean(
      rules?.companyProfile?.companyName || primaryPack || shiftList.length > 0 || rules?.attendance?.timeZone
    );

    const checks: Record<string, LiveStepCheck> = {
      'company-setup': {
        verified: hasCompanySetup,
        count: hasCompanySetup ? 1 : 0,
        detail: hasCompanySetup
          ? `Configured (${countryCode} · ${currency} · ${timeZone})`
          : 'Open Settings to save company profile, currency & timezone.',
      },
      'org-structure': {
        verified: orgUnits > 0,
        count: orgUnits,
        detail: orgUnits > 0 ? `${orgUnits} org unit(s) created` : 'Create Headquarters / Division / Site.',
      },
      locations: {
        verified: locations > 0,
        count: locations,
        detail: locations > 0 ? `${locations} geofenced location(s)` : 'Add at least one office location.',
      },
      'holidays-shifts': {
        verified: holidays > 0 || shiftList.length > 0,
        count: holidays + shiftList.length,
        detail: `${holidays} holiday(s), ${shiftList.length} custom shift(s)`,
      },
      permissions: {
        verified: users > 0,
        count: users,
        detail: `${users} HRMS user account(s)`,
      },
      preboarding: {
        verified: onboardingHires > 0,
        count: onboardingHires,
        detail: onboardingHires > 0 ? `${onboardingHires} preboarding/onboarding hire(s)` : 'Add a candidate or sync from Placement.',
      },
      onboarding: {
        verified: onboardingHires > 0 || employees > 0,
        count: onboardingHires,
        detail: `${onboardingHires} active hire record(s)`,
      },
      'employee-create': {
        verified: employees > 0,
        count: employees,
        detail: employees > 0 ? `${employees} employee(s) active` : 'Add your first real employee.',
      },
      'employee-login': {
        verified: linkedUsers > 0,
        count: linkedUsers,
        detail: linkedUsers > 0 ? `${linkedUsers} employee(s) linked to login` : 'Create login and assign EMPLOYEE role.',
      },
      'salary-structure': {
        verified: salaryProfiles > 0,
        count: salaryProfiles,
        detail: salaryProfiles > 0 ? `${salaryProfiles} salary structure(s) (${countryCode})` : `Create a ${countryCode} salary structure.`,
      },
      'salary-assigned': {
        verified: compensations > 0,
        count: compensations,
        detail: compensations > 0 ? `${compensations} employee compensation record(s)` : 'Assign compensation on an employee profile.',
      },
      documents: {
        verified: realUploadedDocs > 0,
        count: realUploadedDocs,
        detail:
          realUploadedDocs > 0
            ? `${realUploadedDocs} uploaded file(s) (${documents} total)`
            : 'Upload at least one real PDF/image document.',
      },
      assets: {
        verified: assets > 0 || assetAllocations > 0,
        count: assets,
        detail: `${assets} asset(s), ${assetAllocations} allocation(s)`,
      },
      attendance: {
        verified: attendance > 0,
        count: attendance,
        detail: attendance > 0 ? `${attendance} attendance log(s)` : 'Clock in or record attendance.',
      },
      leave: {
        verified: leaves > 0,
        count: leaves,
        detail: leaves > 0 ? `${leaves} leave request(s)` : 'Apply for or review leave.',
      },
      'tasks-timesheets': {
        verified: tasks > 0 || timesheets > 0,
        count: tasks + timesheets,
        detail: `${tasks} task(s), ${timesheets} timesheet entry(ies)`,
      },
      approvals: {
        verified: approvals > 0,
        count: approvals,
        detail: `${approvals} approval request(s)`,
      },
      performance: {
        verified: goals > 0 || reviews > 0,
        count: goals + reviews,
        detail: `${goals} goal(s), ${reviews} review(s)`,
      },
      'training-policies': {
        verified: trainings > 0 || policies > 0,
        count: trainings + policies,
        detail: `${policies} policy doc(s), ${trainings} training course(s)`,
      },
      payroll: {
        verified: payrollRuns > 0,
        count: payrollRuns,
        detail: payrollRuns > 0 ? `${payrollRuns} payroll run(s)` : 'Run your first monthly payroll.',
      },
      'payslips-letters': {
        verified: issuedLetters > 0 || payrollRuns > 0,
        count: issuedLetters,
        detail: `${letterTemplates} template(s), ${issuedLetters} issued letter(s)`,
      },
      reports: {
        verified: employees > 0 && (attendance > 0 || payrollRuns > 0),
        count: employees > 0 ? 1 : 0,
        detail: employees > 0 ? 'Live reports ready to review' : 'Add employees to populate reports.',
      },
      exit: {
        verified: separations > 0 || settlements > 0,
        count: separations + settlements,
        detail: `${separations} separation(s), ${settlements} F&F settlement(s)`,
      },
    };

    return { checks, countryCode, currency, timeZone };
  }

  static async getProgress(tenantId: string, userId: string, track = 'full-workflow') {
    const live = await this.computeLiveChecks(tenantId);
    let saved: any = null;
    const tp = (prisma as any).tutorialProgress;
    if (tp && OBJECT_ID_RE.test(userId) && OBJECT_ID_RE.test(tenantId)) {
      try {
        saved = await tp.findUnique({
          where: { tenantId_userId_track: { tenantId, userId, track } },
        });
      } catch {
        saved = null;
      }
    }

    const verifiedStepIds = Object.entries(live.checks)
      .filter(([, v]) => v.verified)
      .map(([k]) => k);

    const savedCompleted = Array.isArray(saved?.completedSteps) ? saved.completedSteps : [];
    // Only consider steps verified by live DB state as truly complete.
    const completedSteps = Array.from(new Set(verifiedStepIds));

    return {
      track,
      lang: saved?.lang === 'fr' ? 'fr' : 'en',
      currentStepId: saved?.currentStepId || null,
      completedSteps,
      savedCompletedSteps: savedCompleted,
      skippedSteps: Array.isArray(saved?.skippedSteps) ? saved.skippedSteps : [],
      dismissed: Boolean(saved?.dismissed),
      checks: live.checks,
      countryCode: live.countryCode,
      currency: live.currency,
      timeZone: live.timeZone,
      totalSteps: Object.keys(live.checks).length,
      completedCount: completedSteps.length,
    };
  }

  static async saveProgress(
    tenantId: string,
    userId: string,
    payload: {
      track?: string;
      lang?: string;
      currentStepId?: string | null;
      skippedSteps?: string[];
      dismissed?: boolean;
    }
  ) {
    const track = String(payload.track || 'full-workflow').slice(0, 64);
    const lang = payload.lang === 'fr' ? 'fr' : 'en';
    const live = await this.computeLiveChecks(tenantId);
    const verifiedIds = Object.entries(live.checks)
      .filter(([, v]) => v.verified)
      .map(([k]) => k);

    const tp = (prisma as any).tutorialProgress;
    if (tp && OBJECT_ID_RE.test(userId) && OBJECT_ID_RE.test(tenantId)) {
      await tp.upsert({
        where: { tenantId_userId_track: { tenantId, userId, track } },
        create: {
          tenantId,
          userId,
          track,
          lang,
          currentStepId: payload.currentStepId || null,
          completedSteps: verifiedIds,
          skippedSteps: Array.isArray(payload.skippedSteps) ? payload.skippedSteps.map(String) : [],
          dismissed: Boolean(payload.dismissed),
          lastUpdatedAt: new Date(),
        },
        update: {
          lang,
          ...(payload.currentStepId !== undefined ? { currentStepId: payload.currentStepId } : {}),
          completedSteps: verifiedIds,
          ...(Array.isArray(payload.skippedSteps) ? { skippedSteps: payload.skippedSteps.map(String) } : {}),
          ...(payload.dismissed !== undefined ? { dismissed: Boolean(payload.dismissed) } : {}),
          lastUpdatedAt: new Date(),
        },
      });
    }

    return this.getProgress(tenantId, userId, track);
  }

  static async verifyStep(tenantId: string, userId: string, stepId: string, track = 'full-workflow') {
    const progress = await this.getProgress(tenantId, userId, track);
    const check = progress.checks[stepId];
    if (!check) {
      return { verified: false, stepId, message: 'Unknown tutorial step', progress };
    }
    const tp = (prisma as any).tutorialProgress;
    if (check.verified && tp && OBJECT_ID_RE.test(userId) && OBJECT_ID_RE.test(tenantId)) {
      await tp.upsert({
        where: { tenantId_userId_track: { tenantId, userId, track } },
        create: {
          tenantId,
          userId,
          track,
          completedSteps: progress.completedSteps,
          skippedSteps: progress.skippedSteps.filter((s: string) => s !== stepId),
          lastUpdatedAt: new Date(),
        },
        update: {
          completedSteps: progress.completedSteps,
          skippedSteps: progress.skippedSteps.filter((s: string) => s !== stepId),
          lastUpdatedAt: new Date(),
        },
      });
    }
    return {
      verified: check.verified,
      stepId,
      detail: check.detail,
      count: check.count,
      progress,
    };
  }

  static async resetProgress(tenantId: string, userId: string, track = 'full-workflow') {
    const tp = (prisma as any).tutorialProgress;
    if (tp && OBJECT_ID_RE.test(userId) && OBJECT_ID_RE.test(tenantId)) {
      await tp.deleteMany({
        where: { tenantId, userId, track },
      });
    }
    return this.getProgress(tenantId, userId, track);
  }
}
