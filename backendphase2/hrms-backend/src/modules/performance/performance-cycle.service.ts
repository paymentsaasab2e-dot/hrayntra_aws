import prisma from '../../shared/prisma';
import { OrgScopeContext, employeeWhereFromScope } from '../../shared/org/org-scope.service';
import { NotificationService } from '../notifications/notification.service';
import { PerformanceCalculator, type CycleType } from './performanceCalculator';
import {
  CYCLE_STATUS,
  CYCLE_TYPES,
  DEFAULT_DISTRIBUTION_GUIDE,
  REVIEW_STATUS,
  filterSegmentsByEnabled,
  normalizeEnabledSegments,
  segmentsToWeights,
  weightsToSegments,
  type RatingSegment,
} from './performance-config';
import { PerformanceLibraryService } from './performance-library.service';
import { PerformanceGoalsService } from './performance-goals.service';
import { PerformanceService } from './performance.service';
import { TalentSuccessionService } from './succession/talent-succession.service';
import { PolicyService } from '../policies/policy.service';
import { findGradeForEmployee } from '../master-data/master-data.helpers';

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;

/** Indian financial year label, e.g. April 2026 → "FY 2026-27". */
export function fiscalYearLabel(date: Date) {
  const y = date.getMonth() >= 3 ? date.getFullYear() : date.getFullYear() - 1;
  return `FY ${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}

/** Date-only strings (YYYY-MM-DD) become the start or end of that day (UTC). */
function parseDate(value: any, label: string, required = false, endOfDay = false): Date | null {
  if (value === undefined || value === null || value === '') {
    if (required) throw new Error(`${label} is required`);
    return null;
  }
  const raw = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? `${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`
    : value;
  const d = new Date(raw);
  if (isNaN(d.getTime())) throw new Error(`${label} is not a valid date`);
  return d;
}

/** Validates the target share of each rating (must total 100). Returns undefined to use the default. */
function cleanGuide(input: any): Record<string, number> | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const out: Record<string, number> = {};
  let total = 0;
  for (const k of ['5', '4', '3', '2', '1']) {
    const v = Number(input[k] ?? 0);
    if (!isFinite(v) || v < 0 || v > 100) throw new Error('Distribution guidance must be between 0 and 100 for each rating');
    out[k] = v;
    total += v;
  }
  if (Math.abs(total - 100) > 0.01) throw new Error(`Distribution guidance must total 100% (currently ${total}%)`);
  return out;
}

function requireTenant(scope: OrgScopeContext): string {
  if (!scope.tenantId) throw new Error('Tenant context is required');
  return scope.tenantId;
}

const fmt = (d?: Date | null) =>
  d ? d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';

export class PerformanceCycleService {
  private static async load(scope: OrgScopeContext, id: string) {
    const tenantId = requireTenant(scope);
    if (!OBJECT_ID.test(id)) throw new Error('Review cycle not found');
    const cycle = await prisma.performanceCycle.findFirst({ where: { id, tenantId } });
    if (!cycle) throw new Error('Review cycle not found');
    return cycle;
  }

  static async list(scope: OrgScopeContext) {
    if (!scope.tenantId) return [];
    const cycles = await prisma.performanceCycle.findMany({
      where: { tenantId: scope.tenantId },
      orderBy: { periodStart: 'desc' },
    });
    const counts = await prisma.performanceReview.groupBy({
      by: ['cycleId'],
      where: { cycleId: { in: cycles.map((c) => c.id) } },
      _count: { _all: true },
    });
    const countMap = Object.fromEntries(counts.map((c) => [c.cycleId as string, c._count._all]));
    return cycles.map((c) => ({ ...c, reviewCount: countMap[c.id] || 0 }));
  }

  static async get(scope: OrgScopeContext, id: string) {
    return this.load(scope, id);
  }

  static async create(scope: OrgScopeContext, actorUserId: string, data: any) {
    const tenantId = requireTenant(scope);
    const name = String(data.name || '').trim();
    if (name.length < 3) throw new Error('Cycle name is required (at least 3 characters)');
    if (!CYCLE_TYPES.includes(data.cycleType)) throw new Error('Choose a valid cycle type');

    const periodStart = parseDate(data.periodStart, 'Period start', true)!;
    const periodEnd = parseDate(data.periodEnd, 'Period end', true, true)!;
    if (periodEnd <= periodStart) throw new Error('Period end must be after period start');
    const eligibilityCutoff = parseDate(data.eligibilityCutoff, 'Eligibility cut-off', false, true) || periodEnd;

    const selfReviewDue = parseDate(data.selfReviewDue, 'Self review due date', false, true);
    const managerReviewDue = parseDate(data.managerReviewDue, 'Manager review due date', false, true);
    const reviewerDue = parseDate(data.reviewerDue, 'Reviewer due date', false, true);
    if (selfReviewDue && managerReviewDue && managerReviewDue < selfReviewDue) {
      throw new Error('Manager review due date cannot be before the self review due date');
    }
    if (managerReviewDue && reviewerDue && reviewerDue < managerReviewDue) {
      throw new Error('Reviewer due date cannot be before the manager review due date');
    }

    const duplicate = await prisma.performanceCycle.findFirst({ where: { tenantId, name } });
    if (duplicate) throw new Error(`A cycle named "${name}" already exists`);

    const goalsEnabled = Boolean(data.goalsEnabled);
    let enabledSegments = normalizeEnabledSegments(data.enabledSegments);
    if (!goalsEnabled) enabledSegments = enabledSegments.filter((s) => s !== 'goals');
    if (!enabledSegments.length) throw new Error('Pick at least one score segment for the automated review');

    return prisma.performanceCycle.create({
      data: {
        tenantId,
        name,
        fiscalYear: data.fiscalYear ? String(data.fiscalYear) : fiscalYearLabel(periodStart),
        cycleType: data.cycleType,
        periodStart,
        periodEnd,
        eligibilityCutoff,
        selfReviewDue,
        managerReviewDue,
        reviewerDue,
        requireReviewer: Boolean(data.requireReviewer),
        goalsEnabled,
        goalSettingDue: goalsEnabled ? parseDate(data.goalSettingDue, 'Goal setting due date', false, true) : null,
        enabledSegments,
        distributionGuide: cleanGuide(data.distributionGuide),
        status: CYCLE_STATUS.DRAFT,
        createdByUserId: actorUserId,
      },
    });
  }

  static async update(scope: OrgScopeContext, id: string, data: any) {
    const cycle = await this.load(scope, id);
    if (cycle.status === CYCLE_STATUS.CLOSED || cycle.status === CYCLE_STATUS.PUBLISHED) {
      throw new Error('A published or closed cycle can no longer be edited');
    }

    const selfReviewDue = data.selfReviewDue !== undefined ? parseDate(data.selfReviewDue, 'Self review due date', false, true) : cycle.selfReviewDue;
    const managerReviewDue =
      data.managerReviewDue !== undefined ? parseDate(data.managerReviewDue, 'Manager review due date', false, true) : cycle.managerReviewDue;
    const reviewerDue = data.reviewerDue !== undefined ? parseDate(data.reviewerDue, 'Reviewer due date', false, true) : cycle.reviewerDue;
    if (selfReviewDue && managerReviewDue && managerReviewDue < selfReviewDue) {
      throw new Error('Manager review due date cannot be before the self review due date');
    }
    if (managerReviewDue && reviewerDue && reviewerDue < managerReviewDue) {
      throw new Error('Reviewer due date cannot be before the manager review due date');
    }

    const goalSettingDue =
      data.goalSettingDue !== undefined ? parseDate(data.goalSettingDue, 'Goal setting due date', false, true) : cycle.goalSettingDue;
    const distributionGuide: any =
      (data.distributionGuide !== undefined ? cleanGuide(data.distributionGuide) : (cycle.distributionGuide as any)) ?? undefined;

    // Once goal setting or review has started, only deadlines and the guidance can change.
    if (cycle.status === CYCLE_STATUS.IN_PROGRESS || cycle.status === CYCLE_STATUS.GOAL_SETTING) {
      return prisma.performanceCycle.update({
        where: { id },
        data: { selfReviewDue, managerReviewDue, reviewerDue, goalSettingDue, distributionGuide },
      });
    }

    const name = data.name !== undefined ? String(data.name).trim() : cycle.name;
    if (name.length < 3) throw new Error('Cycle name is required (at least 3 characters)');
    if (name !== cycle.name) {
      const dup = await prisma.performanceCycle.findFirst({ where: { tenantId: cycle.tenantId, name, NOT: { id } } });
      if (dup) throw new Error(`A cycle named "${name}" already exists`);
    }
    const cycleType = data.cycleType ?? cycle.cycleType;
    if (!CYCLE_TYPES.includes(cycleType)) throw new Error('Choose a valid cycle type');
    const periodStart = data.periodStart !== undefined ? parseDate(data.periodStart, 'Period start', true)! : cycle.periodStart;
    const periodEnd = data.periodEnd !== undefined ? parseDate(data.periodEnd, 'Period end', true, true)! : cycle.periodEnd;
    if (periodEnd <= periodStart) throw new Error('Period end must be after period start');

    const goalsEnabled = data.goalsEnabled !== undefined ? Boolean(data.goalsEnabled) : cycle.goalsEnabled;
    let enabledSegments =
      data.enabledSegments !== undefined
        ? normalizeEnabledSegments(data.enabledSegments)
        : normalizeEnabledSegments((cycle as any).enabledSegments);
    if (!goalsEnabled) enabledSegments = enabledSegments.filter((s) => s !== 'goals');
    if (!enabledSegments.length) throw new Error('Pick at least one score segment for the automated review');

    return prisma.performanceCycle.update({
      where: { id },
      data: {
        name,
        cycleType,
        periodStart,
        periodEnd,
        fiscalYear: data.fiscalYear ? String(data.fiscalYear) : fiscalYearLabel(periodStart),
        eligibilityCutoff:
          data.eligibilityCutoff !== undefined
            ? parseDate(data.eligibilityCutoff, 'Eligibility cut-off', false, true) || periodEnd
            : cycle.eligibilityCutoff,
        selfReviewDue,
        managerReviewDue,
        reviewerDue,
        requireReviewer: data.requireReviewer !== undefined ? Boolean(data.requireReviewer) : cycle.requireReviewer,
        goalsEnabled,
        goalSettingDue: goalsEnabled ? goalSettingDue : null,
        enabledSegments,
        distributionGuide,
      },
    });
  }

  static async remove(scope: OrgScopeContext, id: string) {
    const cycle = await this.load(scope, id);
    if (cycle.status !== CYCLE_STATUS.DRAFT) throw new Error('Only a draft cycle can be deleted');
    return prisma.performanceCycle.delete({ where: { id } });
  }

  /** Creates one review per eligible employee and notifies whoever acts first. */
  static async start(scope: OrgScopeContext, id: string) {
    const cycle = await this.load(scope, id);
    if (cycle.status !== CYCLE_STATUS.DRAFT && cycle.status !== CYCLE_STATUS.GOAL_SETTING) {
      throw new Error('This cycle has already been started');
    }

    const employees = await prisma.employee.findMany({
      // HR starts the cycle for the whole company, so ignore org-unit scoping but keep tenant matching
      where: { status: 'ACTIVE', ...employeeWhereFromScope({ ...scope, scopedEmployeeIds: null }) },
      select: { id: true, userId: true, reportsToUserId: true, joiningDate: true, department: true, designation: true },
    });
    const eligible = employees.filter((e) => !e.joiningDate || e.joiningDate <= cycle.eligibilityCutoff);
    const notYetJoined = employees.length - eligible.length;
    if (!eligible.length) {
      throw new Error('No eligible employees found. Check the eligibility cut-off date.');
    }

    // Claim the cycle first so a double click cannot create duplicate reviews.
    const claimed = await prisma.performanceCycle.updateMany({
      where: { id, status: cycle.status },
      data: { status: CYCLE_STATUS.IN_PROGRESS, startedAt: new Date() },
    });
    if (claimed.count === 0) throw new Error('This cycle has already been started');

    // Freeze the setup: every employee gets a snapshot of their template (weights, competencies,
    // values) and approved goals, so later edits to templates never change a running cycle.
    await PerformanceLibraryService.ensureTemplates(cycle.tenantId);
    const templates = (await prisma.reviewTemplate.findMany({ where: { tenantId: cycle.tenantId, status: 'ACTIVE' } })) as any[];
    const library = await prisma.performanceCompetency.findMany({ where: { tenantId: cycle.tenantId, status: 'ACTIVE' } });
    const libraryById = new Map(library.map((l) => [l.id, l]));
    const masterData = (await PolicyService.getActiveRules(cycle.tenantId)).masterData;
    const reportingManagerIds = new Set(eligible.map((e) => e.reportsToUserId).filter(Boolean) as string[]);

    const goalStats = cycle.goalsEnabled ? await PerformanceGoalsService.lockForCycle(id) : { locked: 0, notApproved: 0 };
    const goalsByEmployee = new Map<string, any[]>();
    if (cycle.goalsEnabled) {
      const goals = await prisma.performanceGoal.findMany({
        where: { cycleId: id, sheetId: { in: (await prisma.performanceGoalSheet.findMany({ where: { cycleId: id, status: 'LOCKED' }, select: { id: true } })).map((s) => s.id) } },
        orderBy: { createdAt: 'asc' },
      });
      const progress = await PerformanceGoalsService.progressMap(goals.map((g) => g.id));
      for (const g of goals) {
        const list = goalsByEmployee.get(g.employeeId) || [];
        list.push({ ...g, progress: progress.get(g.id) ?? g.progress });
        goalsByEmployee.set(g.employeeId, list);
      }
    }
    let withoutGoals = 0;
    const templateCounts: Record<string, number> = {};

    // Reviewing manager = the manager's own manager.
    const managerUserIds = Array.from(new Set(eligible.map((e) => e.reportsToUserId).filter(Boolean))) as string[];
    const managerEmployees = managerUserIds.length
      ? await prisma.employee.findMany({
          where: { userId: { in: managerUserIds } },
          select: { userId: true, reportsToUserId: true },
        })
      : [];
    const reviewerByManager = new Map(managerEmployees.map((m) => [m.userId as string, m.reportsToUserId]));

    const window = { start: cycle.periodStart, end: cycle.periodEnd };
    const selfStageEmployeeIds: string[] = [];
    const managerPending = new Map<string, number>();
    let noManager = 0;
    let noLogin = 0;
    let failed = 0;

    const createOne = async (e: (typeof eligible)[number]) => {
      try {
        const computed = await PerformanceCalculator.compute(
          e.id,
          cycle.name,
          cycle.cycleType as CycleType,
          0,
          window
        );
        const hasLogin = !!e.userId;
        if (!hasLogin) noLogin++;
        const managerUserId = e.reportsToUserId || null;
        if (!managerUserId) noManager++;
        const reviewerUserId =
          cycle.requireReviewer && managerUserId ? reviewerByManager.get(managerUserId) || null : null;

        // Template + items snapshot (filtered by cycle.enabledSegments)
        const grade = findGradeForEmployee(masterData, e.designation, e.department);
        const template = PerformanceLibraryService.pickTemplate(templates, {
          department: e.department,
          gradeCode: grade?.code,
          hasReports: !!e.userId && reportingManagerIds.has(e.userId),
        });
        const items: any[] = [];
        let segmentSnapshot: RatingSegment[] | undefined;
        let weightSnapshot: any | undefined;
        if (template) {
          templateCounts[template.name] = (templateCounts[template.name] || 0) + 1;
          const rawSegs: RatingSegment[] =
            Array.isArray((template as any).segments) && (template as any).segments.length
              ? ((template as any).segments as RatingSegment[])
              : weightsToSegments(template.weights as any);
          let enabled = normalizeEnabledSegments((cycle as any).enabledSegments);
          if (!cycle.goalsEnabled) enabled = enabled.filter((s) => s !== 'goals');
          const segs = filterSegmentsByEnabled(rawSegs, enabled);
          const w = segmentsToWeights(segs);
          segmentSnapshot = segs;
          weightSnapshot = w;
          if (w.goals > 0) {
            for (const g of goalsByEmployee.get(e.id) || []) {
              items.push({
                kind: 'GOAL',
                refId: g.id,
                title: g.title,
                ...(g.measure || g.target ? { detail: [g.measure, g.target].filter(Boolean).join(' — ') } : {}),
                weight: g.weight,
                progress: g.progress,
              });
            }
            if (cycle.goalsEnabled && !(goalsByEmployee.get(e.id) || []).length) withoutGoals++;
          }
          for (const itemId of template.itemIds as string[]) {
            const lib = libraryById.get(itemId);
            if (!lib) continue;
            if (lib.kind === 'COMPETENCY' && w.competencies <= 0) continue;
            if (lib.kind === 'VALUE' && w.values <= 0) continue;
            items.push({ kind: lib.kind, refId: lib.id, title: lib.name, ...(lib.description ? { detail: lib.description } : {}) });
          }
          for (const seg of segs) {
            if (seg?.source === 'custom' && (seg.weight || 0) > 0) {
              items.push({
                kind: 'CUSTOM',
                refId: String(seg.id),
                title: String(seg.label || 'Custom segment'),
                ...(seg.purpose ? { detail: String(seg.purpose) } : {}),
              });
            }
          }
        }

        await prisma.performanceReview.create({
          data: {
            employeeId: e.id,
            cycle: cycle.name,
            cycleType: cycle.cycleType,
            cycleId: cycle.id,
            managerUserId,
            reviewerUserId,
            ...(template
              ? {
                  templateId: template.id,
                  templateName: template.name,
                  weights: weightSnapshot || { ...template.weights },
                  ...(segmentSnapshot ? { segments: segmentSnapshot } : {}),
                  items: items as any,
                }
              : {}),
            metrics: {
              taskScore: computed.taskScore,
              attendanceScore: computed.attendanceScore,
              leaveScore: computed.leaveScore,
              managerScore: 0,
              finalScore: computed.finalScore,
              category: computed.category,
              breakdown: computed.breakdown as any,
            },
            insights: computed.insights as any,
            status: hasLogin ? REVIEW_STATUS.SELF : REVIEW_STATUS.MANAGER,
            hrNote: hasLogin ? undefined : 'Self review skipped: employee has no login',
          },
        });

        if (hasLogin) selfStageEmployeeIds.push(e.id);
        else if (managerUserId) managerPending.set(managerUserId, (managerPending.get(managerUserId) || 0) + 1);
      } catch (err) {
        failed++;
        console.error('[PerformanceCycle] failed to create review for employee', e.id, err);
      }
    };

    for (let i = 0; i < eligible.length; i += 10) {
      await Promise.all(eligible.slice(i, i + 10).map(createOne));
    }

    const due = cycle.selfReviewDue ? ` Please finish by ${fmt(cycle.selfReviewDue)}.` : '';
    if (selfStageEmployeeIds.length) {
      void NotificationService.notify({
        tenantId: cycle.tenantId,
        event: 'PERFORMANCE_CYCLE_STARTED',
        employeeIds: selfStageEmployeeIds,
        title: `${cycle.name} has started`,
        description: `Your self review for ${cycle.name} is open.${due}`,
        relatedPath: '/performance?tab=my',
        relatedId: cycle.id,
      });
    }
    for (const [managerUserId, count] of managerPending) {
      void NotificationService.notify({
        tenantId: cycle.tenantId,
        event: 'PERFORMANCE_ACTION_PENDING',
        userIds: [managerUserId],
        title: 'Performance reviews waiting for you',
        description: `${count} team review(s) for ${cycle.name} are ready for your rating.`,
        relatedPath: '/performance?tab=team',
        relatedId: cycle.id,
      });
    }

    return {
      cycleId: cycle.id,
      created: eligible.length - failed,
      failed,
      notYetJoined,
      noManager,
      noLogin,
      withoutGoals,
      goalSheetsNotApproved: goalStats.notApproved,
      templates: templateCounts,
    };
  }

  /** Progress, overdue counts and the rating distribution for HR. */
  static async summary(scope: OrgScopeContext, id: string) {
    const cycle = await this.load(scope, id);
    const reviews = await prisma.performanceReview.findMany({
      where: { cycleId: id },
      include: { employee: { select: { department: true } } },
    });

    const now = new Date();
    const byStatus: Record<string, number> = {
      [REVIEW_STATUS.SELF]: 0,
      [REVIEW_STATUS.MANAGER]: 0,
      [REVIEW_STATUS.REVIEWER]: 0,
      [REVIEW_STATUS.HR_PUBLISH]: 0,
      [REVIEW_STATUS.COMPLETED]: 0,
    };
    const overdue = { self: 0, manager: 0, reviewer: 0 };
    const distribution: Record<string, number> = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
    const departments: Record<string, { total: number; completed: number }> = {};
    let acknowledged = 0;
    let disagreed = 0;
    let scoreSum = 0;
    let scoreCount = 0;
    let calibrated = 0;
    let promotions = 0;

    for (const r of reviews) {
      byStatus[r.status] = (byStatus[r.status] || 0) + 1;
      if (r.status === REVIEW_STATUS.SELF && cycle.selfReviewDue && now > cycle.selfReviewDue) overdue.self++;
      if (r.status === REVIEW_STATUS.MANAGER && cycle.managerReviewDue && now > cycle.managerReviewDue) overdue.manager++;
      if (r.status === REVIEW_STATUS.REVIEWER && cycle.reviewerDue && now > cycle.reviewerDue) overdue.reviewer++;

      const rating = PerformanceService.effectiveHumanRating(r);
      if (rating) {
        if (r.calibration) calibrated++;
        if (r.promotionRecommended) promotions++;
        distribution[String(Math.round(rating))] = (distribution[String(Math.round(rating))] || 0) + 1;
        const final = (r.metrics as any)?.finalScore;
        if (typeof final === 'number') {
          scoreSum += final;
          scoreCount++;
        }
      }

      const dept = r.employee?.department || 'Unassigned';
      departments[dept] = departments[dept] || { total: 0, completed: 0 };
      departments[dept].total++;
      if (r.status === REVIEW_STATUS.COMPLETED) departments[dept].completed++;

      if (r.acknowledgement) {
        acknowledged++;
        if (r.acknowledgement.response === 'DISAGREE') disagreed++;
      }
    }

    // Goal-setting progress (only when the cycle collects goals)
    let goals: { eligible: number; byStatus: Record<string, number> } | null = null;
    if (cycle.goalsEnabled) {
      const emps = await prisma.employee.findMany({
        where: { status: 'ACTIVE', ...employeeWhereFromScope({ ...scope, scopedEmployeeIds: null }) },
        select: { id: true, joiningDate: true },
      });
      const eligibleIds = emps.filter((e) => !e.joiningDate || e.joiningDate <= cycle.eligibilityCutoff).map((e) => e.id);
      const sheets = await prisma.performanceGoalSheet.findMany({ where: { cycleId: id, employeeId: { in: eligibleIds } } });
      const byStatusGoals: Record<string, number> = { NOT_STARTED: eligibleIds.length - sheets.length };
      for (const s of sheets) byStatusGoals[s.status] = (byStatusGoals[s.status] || 0) + 1;
      goals = { eligible: eligibleIds.length, byStatus: byStatusGoals };
    }

    return {
      cycle,
      goals,
      calibrated,
      promotions,
      distributionGuide: (cycle.distributionGuide as Record<string, number> | null) || DEFAULT_DISTRIBUTION_GUIDE,
      total: reviews.length,
      byStatus,
      overdue,
      distribution,
      avgFinalScore: scoreCount ? Math.round((scoreSum / scoreCount) * 10) / 10 : 0,
      departments: Object.entries(departments).map(([name, v]) => ({ name, ...v })),
      acknowledged,
      disagreed,
      withoutManager: reviews.filter((r) => !r.managerUserId).length,
    };
  }

  /** Nudges everyone who still owes an action. */
  static async remind(scope: OrgScopeContext, id: string) {
    const cycle = await this.load(scope, id);
    if (cycle.status === CYCLE_STATUS.GOAL_SETTING) return this.remindGoals(cycle);
    if (cycle.status !== CYCLE_STATUS.IN_PROGRESS) throw new Error('Reminders can only be sent while the cycle is in progress');

    const pending = await prisma.performanceReview.findMany({
      where: { cycleId: id, status: { in: [REVIEW_STATUS.SELF, REVIEW_STATUS.MANAGER, REVIEW_STATUS.REVIEWER] } },
      select: { id: true, employeeId: true, status: true, managerUserId: true, reviewerUserId: true },
    });

    const selfIds: string[] = [];
    const managers = new Map<string, number>();
    const reviewers = new Map<string, number>();
    let hrNeeded = 0;

    for (const r of pending) {
      if (r.status === REVIEW_STATUS.SELF) selfIds.push(r.employeeId);
      else if (r.status === REVIEW_STATUS.MANAGER) {
        if (r.managerUserId) managers.set(r.managerUserId, (managers.get(r.managerUserId) || 0) + 1);
        else hrNeeded++;
      } else if (r.reviewerUserId) reviewers.set(r.reviewerUserId, (reviewers.get(r.reviewerUserId) || 0) + 1);
      else hrNeeded++;
    }

    if (selfIds.length) {
      void NotificationService.notify({
        tenantId: cycle.tenantId,
        event: 'PERFORMANCE_REMINDER',
        employeeIds: selfIds,
        title: 'Reminder: complete your self review',
        description: `Your self review for ${cycle.name} is still pending.${cycle.selfReviewDue ? ` Due ${fmt(cycle.selfReviewDue)}.` : ''}`,
        relatedPath: '/performance?tab=my',
        relatedId: cycle.id,
      });
    }
    for (const [userId, count] of managers) {
      void NotificationService.notify({
        tenantId: cycle.tenantId,
        event: 'PERFORMANCE_REMINDER',
        userIds: [userId],
        title: 'Reminder: team reviews pending',
        description: `${count} review(s) for ${cycle.name} are waiting for your rating.${cycle.managerReviewDue ? ` Due ${fmt(cycle.managerReviewDue)}.` : ''}`,
        relatedPath: '/performance?tab=team',
        relatedId: cycle.id,
      });
    }
    for (const [userId, count] of reviewers) {
      void NotificationService.notify({
        tenantId: cycle.tenantId,
        event: 'PERFORMANCE_REMINDER',
        userIds: [userId],
        title: 'Reminder: reviews waiting for you',
        description: `${count} review(s) for ${cycle.name} need your confirmation.${cycle.reviewerDue ? ` Due ${fmt(cycle.reviewerDue)}.` : ''}`,
        relatedPath: '/performance?tab=team',
        relatedId: cycle.id,
      });
    }

    return {
      employeesReminded: selfIds.length,
      managersReminded: managers.size,
      reviewersReminded: reviewers.size,
      needHrAction: hrNeeded,
    };
  }

  /** Reminds employees who have not submitted goals, and managers with sheets waiting for approval. */
  private static async remindGoals(cycle: { id: string; tenantId: string; name: string; eligibilityCutoff: Date; goalSettingDue: Date | null }) {
    const emps = await prisma.employee.findMany({
      where: { status: 'ACTIVE', ...employeeWhereFromScope({ tenantId: cycle.tenantId, orgUnitId: null, allowedOrgUnitIds: null, scopedEmployeeIds: null, employeeSelfOnly: false, isHqAdmin: true }) },
      select: { id: true, userId: true, reportsToUserId: true, joiningDate: true },
    });
    const eligible = emps.filter((e) => !e.joiningDate || e.joiningDate <= cycle.eligibilityCutoff);
    const sheets = await prisma.performanceGoalSheet.findMany({ where: { cycleId: cycle.id } });
    const statusOf = (empId: string) => sheets.find((s) => s.employeeId === empId)?.status || 'NOT_STARTED';

    const needSubmit = eligible.filter((e) => ['NOT_STARTED', 'DRAFT', 'CHANGES_REQUESTED'].includes(statusOf(e.id)));
    const managers = new Map<string, number>();
    for (const e of eligible) {
      if (statusOf(e.id) === 'SUBMITTED' && e.reportsToUserId) {
        managers.set(e.reportsToUserId, (managers.get(e.reportsToUserId) || 0) + 1);
      }
    }

    const due = cycle.goalSettingDue ? ` Due ${fmt(cycle.goalSettingDue)}.` : '';
    if (needSubmit.length) {
      void NotificationService.notify({
        tenantId: cycle.tenantId,
        event: 'PERFORMANCE_REMINDER',
        employeeIds: needSubmit.map((e) => e.id),
        title: 'Reminder: set your goals',
        description: `Your goals / KRAs for ${cycle.name} are not submitted yet.${due}`,
        relatedPath: '/performance?tab=goals',
        relatedId: cycle.id,
      });
    }
    for (const [userId, count] of managers) {
      void NotificationService.notify({
        tenantId: cycle.tenantId,
        event: 'PERFORMANCE_REMINDER',
        userIds: [userId],
        title: 'Reminder: goal sheets to approve',
        description: `${count} team goal sheet(s) for ${cycle.name} are waiting for your approval.`,
        relatedPath: '/performance?tab=goals',
        relatedId: cycle.id,
      });
    }
    return { employeesReminded: needSubmit.length, managersReminded: managers.size, reviewersReminded: 0, needHrAction: 0 };
  }

  /** Opens the goal-setting window: employees can now draft and submit their goals / KRAs. */
  static async openGoalSetting(scope: OrgScopeContext, id: string) {
    const cycle = await this.load(scope, id);
    if (!cycle.goalsEnabled) throw new Error('Enable goal setting on this cycle first');
    if (cycle.status !== CYCLE_STATUS.DRAFT) throw new Error('Goal setting can only be opened on a draft cycle');

    const emps = await prisma.employee.findMany({
      where: { status: 'ACTIVE', ...employeeWhereFromScope({ ...scope, scopedEmployeeIds: null }) },
      select: { id: true, userId: true, joiningDate: true },
    });
    const eligible = emps.filter((e) => !e.joiningDate || e.joiningDate <= cycle.eligibilityCutoff);
    if (!eligible.length) throw new Error('No eligible employees found. Check the eligibility cut-off date.');

    const claimed = await prisma.performanceCycle.updateMany({
      where: { id, status: CYCLE_STATUS.DRAFT },
      data: { status: CYCLE_STATUS.GOAL_SETTING },
    });
    if (claimed.count === 0) throw new Error('Goal setting is already open');

    void NotificationService.notify({
      tenantId: cycle.tenantId,
      event: 'PERFORMANCE_CYCLE_STARTED',
      employeeIds: eligible.map((e) => e.id),
      title: `Set your goals for ${cycle.name}`,
      description: `Goal setting is open.${cycle.goalSettingDue ? ` Please submit your goals by ${fmt(cycle.goalSettingDue)}.` : ''}`,
      relatedPath: '/performance?tab=goals',
      relatedId: cycle.id,
    });
    return { eligible: eligible.length };
  }

  /** Publishes every review that has reached the HR step; the rest stay in progress. */
  static async publish(scope: OrgScopeContext, id: string) {
    const cycle = await this.load(scope, id);
    if (cycle.status !== CYCLE_STATUS.IN_PROGRESS) throw new Error('Only a cycle in progress can be published');

    const ready = await prisma.performanceReview.findMany({
      where: { cycleId: id, status: REVIEW_STATUS.HR_PUBLISH },
      select: { id: true, employeeId: true, managerAssessment: true, reviewerAssessment: true, calibration: true },
    });
    if (!ready.length) throw new Error('No reviews are ready to publish yet');

    const now = new Date();
    await prisma.performanceReview.updateMany({
      where: { id: { in: ready.map((r) => r.id) }, status: REVIEW_STATUS.HR_PUBLISH },
      data: { status: REVIEW_STATUS.COMPLETED, publishedAt: now },
    });

    const remaining = await prisma.performanceReview.count({
      where: { cycleId: id, status: { not: REVIEW_STATUS.COMPLETED } },
    });
    if (remaining === 0) {
      await prisma.performanceCycle.update({
        where: { id },
        data: { status: CYCLE_STATUS.PUBLISHED, publishedAt: now },
      });
    }

    void NotificationService.notify({
      tenantId: cycle.tenantId,
      event: 'PERFORMANCE_PUBLISHED',
      employeeIds: ready.map((r) => r.employeeId),
      title: 'Your performance review is published',
      description: `Your ${cycle.name} result is now available. Please review it and share your response.`,
      relatedPath: '/performance?tab=my',
      relatedId: cycle.id,
    });

    const nineBox = await this.feedNineBox(cycle, ready);

    return { published: ready.length, remaining, cycleCompleted: remaining === 0, nineBox };
  }

  /**
   * Feeds the 9-box performance axis from published ratings. Potential, flight risk and impact are
   * copied from the employee's latest assessment — employees never assessed for potential are skipped.
   */
  private static async feedNineBox(
    cycle: { tenantId: string; periodEnd: Date },
    reviews: { employeeId: string; managerAssessment?: any; reviewerAssessment?: any; calibration?: any }[]
  ) {
    let updated = 0;
    let skipped = 0;
    const year = String(cycle.periodEnd.getUTCFullYear());
    for (const r of reviews) {
      try {
        const rating = PerformanceService.effectiveHumanRating(r);
        const previous = await prisma.talentAssessment.findFirst({
          where: { tenantId: cycle.tenantId, employeeId: r.employeeId },
          orderBy: { createdAt: 'desc' },
        });
        if (!rating || !previous) {
          skipped++;
          continue;
        }
        const performanceLevel = rating >= 4 ? 3 : rating >= 3 ? 2 : 1;
        await TalentSuccessionService.assessEmployeeTalent(cycle.tenantId, r.employeeId, {
          performanceLevel,
          potentialLevel: previous.potentialLevel,
          flightRisk: previous.flightRisk,
          impactOfLoss: previous.impactOfLoss,
          strengths: previous.strengths,
          developmentAreas: previous.developmentAreas,
          assessedYear: year,
        });
        updated++;
      } catch (err) {
        skipped++;
        console.error('[PerformanceCycle] 9-box feed failed for', r.employeeId, err);
      }
    }
    return { updated, skipped };
  }

  static async close(scope: OrgScopeContext, id: string) {
    const cycle = await this.load(scope, id);
    if (cycle.status === CYCLE_STATUS.DRAFT) throw new Error('Start the cycle before closing it');
    if (cycle.status === CYCLE_STATUS.CLOSED) throw new Error('This cycle is already closed');
    return prisma.performanceCycle.update({ where: { id }, data: { status: CYCLE_STATUS.CLOSED } });
  }
}
