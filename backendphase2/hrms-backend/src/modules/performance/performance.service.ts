import prisma from '../../shared/prisma';
import { OrgScopeContext, employeeWhereFromScope } from '../../shared/org/org-scope.service';
import { NotificationService } from '../notifications/notification.service';
import { PerformanceCalculator, categoryFromScore, type CycleType } from './performanceCalculator';
import { CYCLE_STATUS, MIN_COMMENT_LENGTH, REVIEW_STATUS, validateRatingInput } from './performance-config';
import { computeSections } from './performance-scoring';
import { PerformanceGoalsService } from './performance-goals.service';

/** Prisma composite fields reject null, so drop empty keys before saving a review item. */
const compact = (item: Record<string, any>) =>
  Object.fromEntries(Object.entries(item).filter(([, v]) => v !== null && v !== undefined));

export type Viewer = { id: string; role: string; employeeId?: string | null };
export type ViewerAction = 'SELF' | 'MANAGER' | 'REVIEWER' | 'PUBLISH' | 'ACKNOWLEDGE' | null;

const HR_ROLES = ['ADMIN', 'HR', 'PLATFORM_OWNER'];
const OBJECT_ID = /^[0-9a-fA-F]{24}$/;

const EMPLOYEE_SELECT = {
  id: true,
  employeeId: true,
  firstName: true,
  lastName: true,
  department: true,
  designation: true,
  userId: true,
} as const;

export const isHrRole = (role?: string) => HR_ROLES.includes(String(role));

export class PerformanceService {
  // ─── Helpers ─────────────────────────────────────────────────────────────

  static async resolveEmployeeId(employeeId: string, scope?: OrgScopeContext): Promise<string> {
    if (!employeeId) throw new Error('Employee ID is required');
    const whereBase = scope ? employeeWhereFromScope(scope) : {};
    if (OBJECT_ID.test(employeeId)) {
      const emp = await prisma.employee.findFirst({ where: { id: employeeId, ...whereBase } });
      if (!emp) throw new Error(`Employee ${employeeId} not found`);
      return emp.id;
    }
    const emp = await prisma.employee.findFirst({ where: { employeeId, ...whereBase } });
    if (!emp) throw new Error(`Employee ${employeeId} not found`);
    return emp.id;
  }

  private static async cycleWindow(cycleId?: string | null) {
    if (!cycleId) return undefined;
    const cycle = await prisma.performanceCycle.findUnique({ where: { id: cycleId } });
    return cycle ? { start: cycle.periodStart, end: cycle.periodEnd } : undefined;
  }

  /** What (if anything) the viewer can do on this review right now. */
  static computeViewerAction(
    review: {
      employeeId: string;
      status: string;
      cycleId?: string | null;
      managerUserId?: string | null;
      reviewerUserId?: string | null;
      acknowledgement?: any;
    },
    viewer: Viewer,
    cycleStatus?: string
  ): ViewerAction {
    const isOwn = !!viewer.employeeId && viewer.employeeId === review.employeeId;
    const hr = isHrRole(viewer.role);
    const cycleOpen = !review.cycleId || cycleStatus === CYCLE_STATUS.IN_PROGRESS;

    if (review.status === REVIEW_STATUS.SELF && isOwn && cycleOpen) return 'SELF';
    if (review.status === REVIEW_STATUS.MANAGER && !isOwn && cycleOpen) {
      if (review.managerUserId === viewer.id) return 'MANAGER';
      if (!review.cycleId && (hr || viewer.role === 'MANAGER')) return 'MANAGER'; // ad-hoc reviews
      if (hr && !review.managerUserId) return 'MANAGER'; // no reporting manager → HR steps in
    }
    if (review.status === REVIEW_STATUS.REVIEWER && !isOwn && cycleOpen) {
      if (review.reviewerUserId === viewer.id) return 'REVIEWER';
    }
    if (review.status === REVIEW_STATUS.HR_PUBLISH && hr && cycleOpen) return 'PUBLISH';
    if (
      review.status === REVIEW_STATUS.COMPLETED &&
      review.cycleId &&
      isOwn &&
      !review.acknowledgement &&
      cycleStatus !== CYCLE_STATUS.CLOSED
    ) {
      return 'ACKNOWLEDGE';
    }
    return null;
  }

  /** Adds viewerAction and hides unpublished manager / final results from the employee themself. */
  private static shape(review: any, viewer: Viewer, cycleStatusById: Record<string, string>) {
    const cycleStatus = review.cycleId ? cycleStatusById[review.cycleId] : undefined;
    const viewerAction = this.computeViewerAction(review, viewer, cycleStatus);

    const isOwn = !!viewer.employeeId && viewer.employeeId === review.employeeId;
    const isStaff =
      isHrRole(viewer.role) || review.managerUserId === viewer.id || review.reviewerUserId === viewer.id;
    const hideResult = !!review.cycleId && review.status !== REVIEW_STATUS.COMPLETED && isOwn && !isStaff;

    // Calibration reasons and promotion notes are HR / management only — never shown to the employee.
    const internal = isOwn && !isStaff ? { calibration: undefined, promotionRecommended: undefined, promotionComment: undefined } : {};

    if (!hideResult) return { ...review, ...internal, viewerAction, cycleStatus, resultHidden: false };

    const metrics = review.metrics || {};
    const provisional = metrics.breakdown?.provisionalScore ?? metrics.finalScore ?? 0;
    const { sections: _sections, ...breakdownRest } = metrics.breakdown || {};
    return {
      ...review,
      ...internal,
      managerAssessment: undefined,
      reviewerAssessment: undefined,
      hrNote: undefined,
      // Employees keep their own ratings but not the manager's until publish
      items: (review.items || []).map((i: any) => ({
        ...i,
        managerRating: undefined,
        managerComment: undefined,
        notApplicable: undefined,
      })),
      metrics: {
        ...metrics,
        managerScore: 0,
        finalScore: provisional,
        category: categoryFromScore(provisional),
        breakdown: metrics.breakdown ? breakdownRest : undefined,
      },
      viewerAction,
      cycleStatus,
      resultHidden: true,
    };
  }

  private static async cycleStatusMap(reviews: { cycleId?: string | null }[]) {
    const ids = Array.from(new Set(reviews.map((r) => r.cycleId).filter(Boolean))) as string[];
    if (!ids.length) return {};
    const cycles = await prisma.performanceCycle.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } });
    return Object.fromEntries(cycles.map((c) => [c.id, c.status])) as Record<string, string>;
  }

  private static displayName(emp: { firstName: string; lastName: string }) {
    return `${emp.firstName} ${emp.lastName}`.trim();
  }

  // ─── Reads ───────────────────────────────────────────────────────────────

  static async getAll(scope: OrgScopeContext, filters: any = {}, viewer?: Viewer) {
    if (!scope.tenantId) return [];

    const visibleEmployees = await prisma.employee.findMany({
      where: employeeWhereFromScope(scope),
      select: { id: true },
    });
    const visibleIds = visibleEmployees.map((e) => e.id);

    const access: any[] = [{ employeeId: { in: visibleIds } }];
    if (viewer?.id) access.push({ managerUserId: viewer.id }, { reviewerUserId: viewer.id });

    const and: any[] = [{ OR: access }];
    if (filters.employeeId) {
      const empId = await this.resolveEmployeeId(filters.employeeId, scope).catch(() => null);
      if (!empId) return [];
      and.push({ employeeId: empId });
    }
    if (filters.status) and.push({ status: filters.status });
    if (filters.cycleType) and.push({ cycleType: filters.cycleType });
    if (filters.cycleId && OBJECT_ID.test(filters.cycleId)) and.push({ cycleId: filters.cycleId });
    if (filters.cycleId === 'none') and.push({ cycleId: null });

    const reviews = await prisma.performanceReview.findMany({
      where: { AND: and },
      include: { employee: { select: EMPLOYEE_SELECT } },
      orderBy: { createdAt: 'desc' },
    });

    const v: Viewer = viewer || { id: '', role: 'ADMIN' };
    const cycleMap = await this.cycleStatusMap(reviews);
    return reviews.map((r) => this.shape(r, v, cycleMap));
  }

  private static async loadAccessible(scope: OrgScopeContext, id: string, viewer?: Viewer) {
    if (!scope.tenantId || !OBJECT_ID.test(id)) return null;
    const review = await prisma.performanceReview.findUnique({
      where: { id },
      include: { employee: { select: EMPLOYEE_SELECT } },
    });
    if (!review) return null;
    if (viewer?.id && (review.managerUserId === viewer.id || review.reviewerUserId === viewer.id)) return review;
    const visible = await prisma.employee.findFirst({
      where: { id: review.employeeId, ...employeeWhereFromScope(scope) },
      select: { id: true },
    });
    return visible ? review : null;
  }

  static async getById(scope: OrgScopeContext, id: string, viewer?: Viewer) {
    const review = await this.loadAccessible(scope, id, viewer);
    if (!review) return null;
    const cycleMap = await this.cycleStatusMap([review]);
    return this.shape(review, viewer || { id: '', role: 'ADMIN' }, cycleMap);
  }

  static async getByEmployee(scope: OrgScopeContext, employeeId: string, viewer?: Viewer) {
    const empId = await this.resolveEmployeeId(employeeId, scope);
    const reviews = await prisma.performanceReview.findMany({
      where: { employeeId: empId },
      include: { employee: { select: EMPLOYEE_SELECT } },
      orderBy: { createdAt: 'desc' },
    });
    const cycleMap = await this.cycleStatusMap(reviews);
    const v: Viewer = viewer || { id: '', role: 'ADMIN' };
    return reviews.map((r) => this.shape(r, v, cycleMap));
  }

  // ─── Compute ─────────────────────────────────────────────────────────────

  static async computeForEmployee(
    scope: OrgScopeContext,
    employeeId: string,
    cycle: string,
    cycleType: CycleType,
    managerScore = 0
  ) {
    const empId = await this.resolveEmployeeId(employeeId, scope);
    return PerformanceCalculator.compute(empId, cycle, cycleType, managerScore);
  }

  static async computeTeamAnalytics(scope: OrgScopeContext, cycle: string, cycleType: CycleType) {
    if (!scope.tenantId) {
      return {
        cycle,
        cycleType,
        summary: { employeeCount: 0, avgFinalScore: 0, avgOnTimeRate: 0, totalOverdueOpen: 0, atRiskCount: 0 },
        employees: [],
      };
    }
    const visible = await prisma.employee.findMany({
      where: { status: 'ACTIVE', ...employeeWhereFromScope(scope) },
      select: { id: true },
    });
    return PerformanceCalculator.computeTeamAnalytics(
      cycle,
      cycleType,
      visible.map((e) => e.id)
    );
  }

  private static buildMetrics(computed: Awaited<ReturnType<typeof PerformanceCalculator.compute>>) {
    return {
      taskScore: computed.taskScore,
      attendanceScore: computed.attendanceScore,
      leaveScore: computed.leaveScore,
      managerScore: computed.managerScore,
      finalScore: computed.finalScore,
      category: computed.category,
      breakdown: computed.breakdown,
    };
  }

  /** The rating that drives the score: HR calibration > reviewing manager > reporting manager. */
  static effectiveHumanRating(review: { managerAssessment?: any; reviewerAssessment?: any; calibration?: any }) {
    return review.calibration?.ratingAfter ?? review.reviewerAssessment?.rating ?? review.managerAssessment?.rating ?? 0;
  }

  /**
   * Recomputes system data and, when the review has a template, blends the sections
   * (goals, competencies, values, tasks, attendance, overall) into the final score.
   */
  private static async scoreReview(
    review: {
      employeeId: string;
      cycle: string;
      cycleType: string;
      weights?: any;
      segments?: any;
      templateName?: string | null;
    },
    opts: { items: any[]; overallRating: number; window?: { start: Date; end: Date } }
  ) {
    const computed = await PerformanceCalculator.compute(
      review.employeeId,
      review.cycle,
      review.cycleType as CycleType,
      opts.overallRating * 20,
      opts.window
    );
    const metrics: any = this.buildMetrics(computed);
    if (review.weights) {
      const result = computeSections({
        weights: review.weights,
        segments: Array.isArray(review.segments) ? review.segments : null,
        items: opts.items,
        taskScore: computed.taskScore,
        taskApplicable: (computed.breakdown as any).taskApplicable !== false,
        attendanceScore: computed.attendanceScore,
        overallRating: opts.overallRating,
      });
      metrics.finalScore = result.finalScore;
      metrics.category = categoryFromScore(result.finalScore);
      metrics.breakdown = {
        ...computed.breakdown,
        sections: result.sections,
        templateName: review.templateName || undefined,
      };
    }
    return { computed, metrics };
  }

  /** Keeps each goal's progress snapshot in sync with the live goal / linked tasks. */
  private static async refreshGoalProgress(items: any[]) {
    const goalIds = items.filter((i) => i.kind === 'GOAL').map((i) => i.refId);
    if (!goalIds.length) return items;
    const progress = await PerformanceGoalsService.progressMap(goalIds);
    return items.map((i) => (i.kind === 'GOAL' && progress.has(i.refId) ? { ...i, progress: progress.get(i.refId) } : i));
  }

  private static ratingOf(value: any, title: string) {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > 5) throw new Error(`Rate "${title}" from 1 to 5`);
    return n;
  }

  private static mergeSelfItems(existing: any[], input: any) {
    if (!existing.length) return existing;
    const byId = new Map((Array.isArray(input) ? input : []).map((i: any) => [String(i.refId), i]));
    return existing.map((item) => {
      const given: any = byId.get(item.refId) || {};
      return compact({
        ...item,
        selfRating: this.ratingOf(given.rating, item.title),
        selfComment: String(given.comment || '').trim() || undefined,
      });
    });
  }

  private static applyManagerItems(existing: any[], input: any) {
    if (!existing.length) return existing;
    const byId = new Map((Array.isArray(input) ? input : []).map((i: any) => [String(i.refId), i]));
    return existing.map((item) => {
      const given: any = byId.get(item.refId) || {};
      const comment = String(given.comment || '').trim();
      if (item.kind === 'GOAL' && given.notApplicable === true) {
        if (comment.length < MIN_COMMENT_LENGTH) {
          throw new Error(`Explain why "${item.title}" is not applicable (at least ${MIN_COMMENT_LENGTH} characters)`);
        }
        return compact({ ...item, managerRating: undefined, notApplicable: true, managerComment: comment });
      }
      const rating = this.ratingOf(given.rating, item.title);
      if ((rating === 1 || rating === 5) && comment.length < MIN_COMMENT_LENGTH) {
        throw new Error(`Add a short comment for the rating of ${rating} on "${item.title}"`);
      }
      return compact({ ...item, managerRating: rating, notApplicable: undefined, managerComment: comment || undefined });
    });
  }

  static async refreshReview(scope: OrgScopeContext, id: string, viewer?: Viewer) {
    const existing = await this.loadAccessible(scope, id, viewer);
    if (!existing) throw new Error('Review not found');
    if (existing.cycleId && existing.status === REVIEW_STATUS.COMPLETED) {
      throw new Error('Published reviews are locked and cannot be recalculated');
    }

    const items = await this.refreshGoalProgress(existing.items.map((i) => compact(i)));
    const human = this.effectiveHumanRating(existing) || ((existing.metrics as any)?.managerScore || 0) / 20;
    const { computed, metrics } = await this.scoreReview(existing, {
      items,
      overallRating: human,
      window: await this.cycleWindow(existing.cycleId),
    });

    const updated = await prisma.performanceReview.update({
      where: { id },
      data: { metrics, insights: computed.insights, ...(items.length ? { items: items as any } : {}) },
      include: { employee: { select: EMPLOYEE_SELECT } },
    });
    const cycleMap = await this.cycleStatusMap([updated]);
    return this.shape(updated, viewer || { id: '', role: 'ADMIN' }, cycleMap);
  }

  // ─── Ad-hoc create / update (reviews that are not part of a cycle) ───────

  static async create(scope: OrgScopeContext, data: any) {
    const empId = await this.resolveEmployeeId(data.employeeId, scope);
    const cycleType = (data.cycleType || 'quarterly') as CycleType;
    const computed = await PerformanceCalculator.compute(empId, data.cycle, cycleType, 0);

    return prisma.performanceReview.create({
      data: {
        employeeId: empId,
        cycle: data.cycle,
        cycleType,
        metrics: this.buildMetrics(computed),
        insights: computed.insights,
        status: REVIEW_STATUS.SELF,
      },
      include: { employee: { select: EMPLOYEE_SELECT } },
    });
  }

  static async update(scope: OrgScopeContext, id: string, data: any) {
    const existing = await this.loadAccessible(scope, id);
    if (!existing) throw new Error('Review not found');
    if (existing.cycleId) {
      throw new Error('Cycle reviews are updated through their review steps, not edited directly');
    }

    const nextMetrics = data.metrics ? { ...(existing.metrics as any), ...data.metrics } : (existing.metrics as any);

    return prisma.performanceReview.update({
      where: { id },
      data: {
        cycle: data.cycle ?? existing.cycle,
        cycleType: data.cycleType ?? existing.cycleType,
        metrics: nextMetrics,
        insights: data.insights ? { ...(existing.insights as any), ...data.insights } : (existing.insights as any),
        status: data.status ?? existing.status,
      },
    });
  }

  // ─── Review steps ────────────────────────────────────────────────────────

  private static async requireOpenCycle(cycleId?: string | null) {
    if (!cycleId) return null;
    const cycle = await prisma.performanceCycle.findUnique({ where: { id: cycleId } });
    if (!cycle) throw new Error('Review cycle not found');
    if (cycle.status !== CYCLE_STATUS.IN_PROGRESS) {
      throw new Error(`This review cycle is ${cycle.status.toLowerCase().replace('_', ' ')} — changes are locked`);
    }
    return cycle;
  }

  static async submitSelfReview(scope: OrgScopeContext, id: string, data: any, viewer: Viewer) {
    const review = await this.loadAccessible(scope, id, viewer);
    if (!review) throw new Error('Review not found');
    if (!viewer.employeeId || viewer.employeeId !== review.employeeId) {
      throw new Error('Only the employee can submit their own self review');
    }
    if (review.status !== REVIEW_STATUS.SELF) throw new Error('Self review has already been submitted');
    await this.requireOpenCycle(review.cycleId);

    const input = validateRatingInput(data.rating, data.comments, 'Self review');
    const existingItems = review.items.map((i) => compact(i));
    const items = this.mergeSelfItems(existingItems, data.items);

    const updated = await prisma.performanceReview.update({
      where: { id },
      data: {
        selfAssessment: {
          submittedAt: new Date().toISOString(),
          rating: input.rating,
          comments: input.comments,
        },
        ...(items.length ? { items: items as any } : {}),
        status: REVIEW_STATUS.MANAGER,
      },
      include: { employee: { select: EMPLOYEE_SELECT } },
    });

    const name = this.displayName(updated.employee);
    if (updated.managerUserId) {
      void NotificationService.notify({
        tenantId: scope.tenantId,
        event: 'PERFORMANCE_ACTION_PENDING',
        userIds: [updated.managerUserId],
        title: 'Performance review waiting for you',
        description: `${name} has submitted their self review for ${updated.cycle}. Please add your rating.`,
        relatedPath: '/performance?tab=team',
        relatedId: updated.id,
      });
    } else {
      void NotificationService.notifyTenantHr({
        tenantId: scope.tenantId,
        event: 'PERFORMANCE_ACTION_PENDING',
        title: 'Review needs a reviewer',
        description: `${name} has no reporting manager. Please complete the manager review for ${updated.cycle}.`,
        relatedPath: '/performance?tab=team',
        relatedId: updated.id,
      });
    }

    const cycleMap = await this.cycleStatusMap([updated]);
    return this.shape(updated, viewer, cycleMap);
  }

  static async submitManagerReview(scope: OrgScopeContext, id: string, data: any, viewer: Viewer) {
    const review = await this.loadAccessible(scope, id, viewer);
    if (!review) throw new Error('Review not found');

    const cycle = await this.requireOpenCycle(review.cycleId);
    const cycleStatus = cycle?.status;
    const action = this.computeViewerAction(review, viewer, cycleStatus);
    const legacyAllowed = !review.cycleId && review.status !== REVIEW_STATUS.COMPLETED && (isHrRole(viewer.role) || viewer.role === 'MANAGER');
    if (action !== 'MANAGER' && !legacyAllowed) {
      if (viewer.employeeId && viewer.employeeId === review.employeeId) {
        throw new Error('You cannot submit the manager review for your own appraisal');
      }
      throw new Error('This review is not waiting for your manager rating');
    }

    const input = validateRatingInput(data.rating, data.feedback ?? data.comments, 'Manager');
    const items = await this.refreshGoalProgress(
      this.applyManagerItems(review.items.map((i) => compact(i)), data.items)
    );
    const { computed, metrics } = await this.scoreReview(review, {
      items,
      overallRating: input.rating,
      window: cycle ? { start: cycle.periodStart, end: cycle.periodEnd } : undefined,
    });
    const promotion = data.recommendPromotion === true;
    const promotionComment = String(data.promotionComment || '').trim();
    if (promotion && promotionComment.length < MIN_COMMENT_LENGTH) {
      throw new Error('Please give a reason for the promotion recommendation (at least 10 characters)');
    }

    // Ad-hoc reviews finish immediately; cycle reviews continue through the chain.
    let nextStatus: string = REVIEW_STATUS.COMPLETED;
    if (cycle) {
      nextStatus =
        cycle.requireReviewer && review.reviewerUserId ? REVIEW_STATUS.REVIEWER : REVIEW_STATUS.HR_PUBLISH;
    }

    const updated = await prisma.performanceReview.update({
      where: { id },
      data: {
        managerAssessment: {
          submittedAt: new Date().toISOString(),
          managerId: viewer.id,
          rating: input.rating,
          feedback: input.comments,
        },
        ...(items.length ? { items: items as any } : {}),
        promotionRecommended: promotion,
        promotionComment: promotion ? promotionComment : null,
        metrics,
        insights: computed.insights,
        status: nextStatus,
        ...(cycle ? {} : { publishedAt: new Date() }),
      },
      include: { employee: { select: EMPLOYEE_SELECT } },
    });

    const name = this.displayName(updated.employee);
    if (nextStatus === REVIEW_STATUS.REVIEWER && updated.reviewerUserId) {
      void NotificationService.notify({
        tenantId: scope.tenantId,
        event: 'PERFORMANCE_ACTION_PENDING',
        userIds: [updated.reviewerUserId],
        title: 'Performance review waiting for you',
        description: `The manager has rated ${name} for ${updated.cycle}. Please review and confirm.`,
        relatedPath: '/performance?tab=team',
        relatedId: updated.id,
      });
    } else if (nextStatus === REVIEW_STATUS.HR_PUBLISH) {
      void NotificationService.notifyTenantHr({
        tenantId: scope.tenantId,
        event: 'PERFORMANCE_ACTION_PENDING',
        title: 'Review ready to publish',
        description: `${name}'s review for ${updated.cycle} is complete and ready for HR to publish.`,
        relatedPath: '/performance?tab=cycles',
        relatedId: updated.id,
      });
    }

    const cycleMap = await this.cycleStatusMap([updated]);
    return this.shape(updated, viewer, cycleMap);
  }

  static async submitReviewerReview(scope: OrgScopeContext, id: string, data: any, viewer: Viewer) {
    const review = await this.loadAccessible(scope, id, viewer);
    if (!review) throw new Error('Review not found');
    const cycle = await this.requireOpenCycle(review.cycleId);
    if (!cycle || review.status !== REVIEW_STATUS.REVIEWER) {
      throw new Error('This review is not waiting for a reviewing manager');
    }
    if (review.reviewerUserId !== viewer.id) {
      throw new Error('Only the assigned reviewing manager can submit this step');
    }

    const input = validateRatingInput(data.rating, data.comments, 'Reviewer');
    const { computed, metrics } = await this.scoreReview(review, {
      items: review.items.map((i) => compact(i)),
      overallRating: input.rating,
      window: { start: cycle.periodStart, end: cycle.periodEnd },
    });

    const updated = await prisma.performanceReview.update({
      where: { id },
      data: {
        reviewerAssessment: {
          submittedAt: new Date().toISOString(),
          reviewerId: viewer.id,
          rating: input.rating,
          comments: input.comments,
        },
        metrics,
        insights: computed.insights,
        status: REVIEW_STATUS.HR_PUBLISH,
      },
      include: { employee: { select: EMPLOYEE_SELECT } },
    });

    void NotificationService.notifyTenantHr({
      tenantId: scope.tenantId,
      event: 'PERFORMANCE_ACTION_PENDING',
      title: 'Review ready to publish',
      description: `${this.displayName(updated.employee)}'s review for ${updated.cycle} is complete and ready for HR to publish.`,
      relatedPath: '/performance?tab=cycles',
      relatedId: updated.id,
    });

    const cycleMap = await this.cycleStatusMap([updated]);
    return this.shape(updated, viewer, cycleMap);
  }

  /** HR can move a stuck review forward by skipping the self or reviewer step. */
  static async skipStage(scope: OrgScopeContext, id: string, note: string, viewer: Viewer) {
    if (!isHrRole(viewer.role)) throw new Error('Only HR can skip a review step');
    const review = await this.loadAccessible(scope, id, viewer);
    if (!review || !review.cycleId) throw new Error('Review not found');
    await this.requireOpenCycle(review.cycleId);

    const reason = String(note || '').trim();
    if (reason.length < MIN_COMMENT_LENGTH) throw new Error('Please give a reason for skipping this step');

    let next: string;
    let label: string;
    if (review.status === REVIEW_STATUS.SELF) {
      next = REVIEW_STATUS.MANAGER;
      label = 'Self review skipped';
    } else if (review.status === REVIEW_STATUS.REVIEWER) {
      next = REVIEW_STATUS.HR_PUBLISH;
      label = 'Reviewer step skipped';
    } else {
      throw new Error('Only the self-review and reviewer steps can be skipped');
    }

    const updated = await prisma.performanceReview.update({
      where: { id },
      data: {
        status: next,
        hrNote: [review.hrNote, `${label}: ${reason}`].filter(Boolean).join(' | '),
      },
      include: { employee: { select: EMPLOYEE_SELECT } },
    });

    if (next === REVIEW_STATUS.MANAGER && updated.managerUserId) {
      void NotificationService.notify({
        tenantId: scope.tenantId,
        event: 'PERFORMANCE_ACTION_PENDING',
        userIds: [updated.managerUserId],
        title: 'Performance review waiting for you',
        description: `${this.displayName(updated.employee)}'s review for ${updated.cycle} is ready for your rating.`,
        relatedPath: '/performance?tab=team',
        relatedId: updated.id,
      });
    }

    const cycleMap = await this.cycleStatusMap([updated]);
    return this.shape(updated, viewer, cycleMap);
  }

  /** HR changes the final overall rating before publishing (calibration). The reason is recorded. */
  static async calibrate(scope: OrgScopeContext, id: string, data: any, viewer: Viewer) {
    if (!isHrRole(viewer.role)) throw new Error('Only HR can calibrate ratings');
    const review = await this.loadAccessible(scope, id, viewer);
    if (!review || !review.cycleId) throw new Error('Review not found');
    const cycle = await this.requireOpenCycle(review.cycleId);
    if (review.status !== REVIEW_STATUS.HR_PUBLISH) {
      throw new Error('Only reviews that are ready to publish can be calibrated');
    }

    const rating = Number(data.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new Error('Rating must be a whole number from 1 to 5');
    const reason = String(data.reason || '').trim();
    if (reason.length < MIN_COMMENT_LENGTH) throw new Error('Please record the reason for this change (at least 10 characters)');

    const before = this.effectiveHumanRating(review);
    if (rating === before) throw new Error('The rating is already ' + rating);

    const items = await this.refreshGoalProgress(review.items.map((i) => compact(i)));
    const { computed, metrics } = await this.scoreReview(review, {
      items,
      overallRating: rating,
      window: { start: cycle!.periodStart, end: cycle!.periodEnd },
    });

    const updated = await prisma.performanceReview.update({
      where: { id },
      data: {
        calibration: {
          byUserId: viewer.id,
          at: new Date().toISOString(),
          ratingBefore: before,
          ratingAfter: rating,
          reason,
        },
        metrics,
        insights: computed.insights,
        ...(items.length ? { items: items as any } : {}),
      },
      include: { employee: { select: EMPLOYEE_SELECT } },
    });
    const cycleMap = await this.cycleStatusMap([updated]);
    return this.shape(updated, viewer, cycleMap);
  }

  static async acknowledge(scope: OrgScopeContext, id: string, data: any, viewer: Viewer) {
    const review = await this.loadAccessible(scope, id, viewer);
    if (!review || !review.cycleId) throw new Error('Review not found');
    if (!viewer.employeeId || viewer.employeeId !== review.employeeId) {
      throw new Error('Only the employee can respond to their own result');
    }
    if (review.status !== REVIEW_STATUS.COMPLETED) throw new Error('The result has not been published yet');
    if (review.acknowledgement) throw new Error('You have already responded to this result');

    const cycle = await prisma.performanceCycle.findUnique({ where: { id: review.cycleId } });
    if (cycle?.status === CYCLE_STATUS.CLOSED) throw new Error('This review cycle is closed');

    const response = String(data.response || '').toUpperCase();
    if (!['AGREE', 'DISAGREE'].includes(response)) throw new Error('Response must be AGREE or DISAGREE');
    const comment = String(data.comment || '').trim();
    if (response === 'DISAGREE' && comment.length < MIN_COMMENT_LENGTH) {
      throw new Error('Please explain why you disagree (at least 10 characters)');
    }

    const updated = await prisma.performanceReview.update({
      where: { id },
      data: {
        acknowledgement: {
          respondedAt: new Date().toISOString(),
          response,
          comment: comment || undefined,
        },
      },
      include: { employee: { select: EMPLOYEE_SELECT } },
    });

    const name = this.displayName(updated.employee);
    void NotificationService.notifyTenantHr({
      tenantId: scope.tenantId,
      event: 'PERFORMANCE_ACKNOWLEDGED',
      title: response === 'AGREE' ? 'Result acknowledged' : 'Employee disagrees with result',
      description:
        response === 'AGREE'
          ? `${name} acknowledged the ${updated.cycle} result.`
          : `${name} disagrees with the ${updated.cycle} result: "${comment}"`,
      relatedPath: '/performance?tab=cycles',
      relatedId: updated.id,
      extraUserIds: updated.managerUserId ? [updated.managerUserId] : [],
    });

    const cycleMap = await this.cycleStatusMap([updated]);
    return this.shape(updated, viewer, cycleMap);
  }

  static async delete(scope: OrgScopeContext, id: string) {
    const existing = await this.loadAccessible(scope, id);
    if (!existing) throw new Error('Review not found');
    if (existing.cycleId && existing.status === REVIEW_STATUS.COMPLETED) {
      throw new Error('Published cycle reviews cannot be deleted');
    }
    return prisma.performanceReview.delete({ where: { id } });
  }
}
