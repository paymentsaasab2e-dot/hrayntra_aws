import prisma from '../../shared/prisma';
import { OrgScopeContext, employeeWhereFromScope } from '../../shared/org/org-scope.service';
import { NotificationService } from '../notifications/notification.service';
import { CYCLE_STATUS, GOAL_RULES, GOAL_TYPES, MIN_COMMENT_LENGTH, type GoalType } from './performance-config';
import type { Viewer } from './performance.service';

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const HR_ROLES = ['ADMIN', 'HR', 'PLATFORM_OWNER'];
const OWNER_EDITABLE = ['DRAFT', 'CHANGES_REQUESTED'];

const EMP_SELECT = {
  id: true,
  employeeId: true,
  firstName: true,
  lastName: true,
  department: true,
  designation: true,
  userId: true,
  reportsToUserId: true,
  joiningDate: true,
  status: true,
} as const;

type Emp = {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  department: string | null;
  designation: string | null;
  userId: string | null;
  reportsToUserId: string | null;
  joiningDate: Date | null;
  status: string;
};

const nameOf = (e: { firstName: string; lastName: string }) => `${e.firstName} ${e.lastName}`.trim();

function requireTenant(scope: OrgScopeContext): string {
  if (!scope.tenantId) throw new Error('Tenant context is required');
  return scope.tenantId;
}

export class PerformanceGoalsService {
  // ─── Access helpers ──────────────────────────────────────────────────────

  private static async loadCycle(scope: OrgScopeContext, cycleId: string) {
    const tenantId = requireTenant(scope);
    if (!OBJECT_ID.test(cycleId)) throw new Error('Review cycle not found');
    const cycle = await prisma.performanceCycle.findFirst({ where: { id: cycleId, tenantId } });
    if (!cycle) throw new Error('Review cycle not found');
    if (!cycle.goalsEnabled) throw new Error('Goal setting is not enabled for this cycle');
    return cycle;
  }

  private static async loadEmployee(scope: OrgScopeContext, employeeId: string): Promise<Emp> {
    requireTenant(scope);
    if (!OBJECT_ID.test(employeeId)) throw new Error('Employee not found');
    // Tenant-only lookup: reporting managers may not have org-unit scope over their reports
    const emp = await prisma.employee.findFirst({
      where: { id: employeeId, ...employeeWhereFromScope({ ...scope, scopedEmployeeIds: null }) },
      select: EMP_SELECT,
    });
    if (!emp) throw new Error('Employee not found');
    return emp as Emp;
  }

  private static access(scope: OrgScopeContext, viewer: Viewer, emp: Emp) {
    const isOwner = !!viewer.employeeId && viewer.employeeId === emp.id;
    const hr = HR_ROLES.includes(viewer.role);
    const direct = !!emp.reportsToUserId && emp.reportsToUserId === viewer.id;
    const scoped = viewer.role === 'MANAGER' && !!scope.scopedEmployeeIds?.includes(emp.id);
    return { isOwner, canManage: !isOwner && (hr || direct || scoped), canView: isOwner || hr || direct || scoped };
  }

  private static eligible(cycle: { eligibilityCutoff: Date }, emp: Emp) {
    return emp.status === 'ACTIVE' && (!emp.joiningDate || emp.joiningDate <= cycle.eligibilityCutoff);
  }

  // ─── Progress from linked tasks ──────────────────────────────────────────

  private static async withProgress(goals: any[]) {
    if (!goals.length) return [];
    const tasks = await prisma.task.findMany({
      where: { goalId: { in: goals.map((g) => g.id) } },
      select: { id: true, title: true, status: true, workDonePercent: true, goalId: true, dueDate: true },
    });
    return goals.map((g) => {
      const linked = tasks.filter((t) => t.goalId === g.id);
      const fromTasks = linked.length
        ? Math.round(linked.reduce((s, t) => s + (t.status === 'DONE' ? 100 : t.workDonePercent || 0), 0) / linked.length)
        : null;
      return {
        ...g,
        progress: fromTasks ?? g.progress,
        progressSource: fromTasks === null ? 'MANUAL' : 'TASKS',
        linkedTasks: linked,
      };
    });
  }

  /** Live progress for goals (used to refresh review snapshots). */
  static async progressMap(goalIds: string[]) {
    const ids = goalIds.filter((x) => OBJECT_ID.test(x));
    if (!ids.length) return new Map<string, number>();
    const goals = await prisma.performanceGoal.findMany({ where: { id: { in: ids } } });
    const enriched = await this.withProgress(goals);
    return new Map(enriched.map((g) => [g.id, g.progress as number]));
  }

  // ─── Sheet view ──────────────────────────────────────────────────────────

  private static permissions(
    cycle: { status: string },
    sheet: { status: string },
    goalCount: number,
    totalWeight: number,
    access: { isOwner: boolean; canManage: boolean }
  ) {
    const cycleOpen = cycle.status === CYCLE_STATUS.GOAL_SETTING || cycle.status === CYCLE_STATUS.IN_PROGRESS;
    const settingPhase = cycle.status === CYCLE_STATUS.GOAL_SETTING;
    const actor = access.isOwner || access.canManage;
    const canEdit =
      cycleOpen &&
      actor &&
      (OWNER_EDITABLE.includes(sheet.status) ||
        (access.canManage && settingPhase && ['SUBMITTED', 'APPROVED'].includes(sheet.status)));
    return {
      canEdit,
      canSubmit: cycleOpen && actor && OWNER_EDITABLE.includes(sheet.status) && goalCount > 0,
      canApprove:
        cycleOpen &&
        access.canManage &&
        (sheet.status === 'SUBMITTED' || (sheet.status === 'DRAFT' && goalCount > 0)) &&
        Math.abs(totalWeight - GOAL_RULES.totalWeight) < 0.01,
      canRequestChanges: settingPhase && access.canManage && ['SUBMITTED', 'APPROVED'].includes(sheet.status),
      canEditProgress: cycleOpen && actor && ['APPROVED', 'LOCKED'].includes(sheet.status),
    };
  }

  static async getSheet(scope: OrgScopeContext, viewer: Viewer, cycleId: string, employeeId: string) {
    const cycle = await this.loadCycle(scope, cycleId);
    const emp = await this.loadEmployee(scope, employeeId);
    const access = this.access(scope, viewer, emp);
    if (!access.canView) throw new Error('You do not have access to this goal sheet');
    if (!this.eligible(cycle, emp)) throw new Error('This employee is not part of the review cycle');

    let sheet = await prisma.performanceGoalSheet.findFirst({ where: { cycleId, employeeId: emp.id } });
    const cycleOpen = cycle.status === CYCLE_STATUS.GOAL_SETTING || cycle.status === CYCLE_STATUS.IN_PROGRESS;
    if (!sheet && cycleOpen && (access.isOwner || access.canManage)) {
      sheet = await prisma.performanceGoalSheet.create({
        data: { tenantId: cycle.tenantId, cycleId, employeeId: emp.id, status: 'DRAFT' },
      });
    }

    const goals = sheet
      ? await this.withProgress(
          await prisma.performanceGoal.findMany({ where: { sheetId: sheet.id }, orderBy: { createdAt: 'asc' } })
        )
      : [];
    const totalWeight = goals.reduce((s, g) => s + g.weight, 0);

    return {
      cycle: {
        id: cycle.id,
        name: cycle.name,
        status: cycle.status,
        goalSettingDue: cycle.goalSettingDue,
      },
      employee: {
        id: emp.id,
        employeeId: emp.employeeId,
        name: nameOf(emp),
        department: emp.department,
        designation: emp.designation,
      },
      sheet: sheet || { id: null, status: 'NOT_STARTED' },
      goals,
      totalWeight,
      isOwner: access.isOwner,
      permissions: sheet
        ? this.permissions(cycle, sheet, goals.length, totalWeight, access)
        : { canEdit: false, canSubmit: false, canApprove: false, canRequestChanges: false, canEditProgress: false },
    };
  }

  /** People whose goal sheets the viewer manages (HR: everyone in scope). */
  static async listTeam(scope: OrgScopeContext, viewer: Viewer, cycleId: string) {
    const cycle = await this.loadCycle(scope, cycleId);
    const hr = HR_ROLES.includes(viewer.role);

    const where: any = { status: 'ACTIVE', ...employeeWhereFromScope({ ...scope, scopedEmployeeIds: hr ? null : scope.scopedEmployeeIds }) };
    let employees = (await prisma.employee.findMany({ where, select: EMP_SELECT })) as Emp[];

    if (!hr) {
      const scopedIds = viewer.role === 'MANAGER' ? scope.scopedEmployeeIds || [] : [];
      const direct = await prisma.employee.findMany({
        where: { status: 'ACTIVE', reportsToUserId: viewer.id, ...employeeWhereFromScope({ ...scope, scopedEmployeeIds: null }) },
        select: EMP_SELECT,
      });
      const map = new Map<string, Emp>();
      direct.forEach((e) => map.set(e.id, e as Emp));
      employees.filter((e) => scopedIds.includes(e.id)).forEach((e) => map.set(e.id, e));
      employees = Array.from(map.values());
    }
    employees = employees.filter((e) => e.id !== viewer.employeeId && this.eligible(cycle, e));

    const ids = employees.map((e) => e.id);
    const sheets = await prisma.performanceGoalSheet.findMany({ where: { cycleId, employeeId: { in: ids } } });
    const goals = await prisma.performanceGoal.findMany({
      where: { cycleId, employeeId: { in: ids } },
      select: { employeeId: true, weight: true },
    });

    return employees.map((e) => {
      const sheet = sheets.find((s) => s.employeeId === e.id);
      const own = goals.filter((g) => g.employeeId === e.id);
      return {
        employee: { id: e.id, employeeId: e.employeeId, name: nameOf(e), department: e.department, designation: e.designation },
        sheetStatus: sheet?.status || 'NOT_STARTED',
        goalCount: own.length,
        totalWeight: own.reduce((s, g) => s + g.weight, 0),
        hasReportingManager: !!e.reportsToUserId,
      };
    });
  }

  // ─── Goal CRUD ───────────────────────────────────────────────────────────

  private static cleanGoal(data: any, partial = false) {
    const out: any = {};
    if (!partial || data.title !== undefined) {
      const title = String(data.title || '').trim();
      if (title.length < 3) throw new Error('Goal title is required (at least 3 characters)');
      out.title = title;
    }
    if (!partial || data.weight !== undefined) {
      const weight = Number(data.weight);
      if (!isFinite(weight) || weight < GOAL_RULES.minWeight || weight > 100) {
        throw new Error(`Goal weight must be between ${GOAL_RULES.minWeight} and 100`);
      }
      out.weight = Math.round(weight * 10) / 10;
    }
    const text = (v: any) => {
      const s = String(v ?? '').trim();
      return s.length ? s : null;
    };
    if (data.description !== undefined) out.description = text(data.description);
    if (data.category !== undefined) out.category = text(data.category);
    if (!partial || data.goalType !== undefined) {
      const raw = String(data.goalType ?? 'INDIVIDUAL').toUpperCase();
      if (!(GOAL_TYPES as readonly string[]).includes(raw)) {
        throw new Error('Goal type must be Individual, Team, Project, Sprint, or Quarter');
      }
      out.goalType = raw as GoalType;
    }
    if (data.measure !== undefined) out.measure = text(data.measure);
    if (data.target !== undefined) out.target = text(data.target);
    if (data.actual !== undefined) out.actual = text(data.actual);
    if (data.progressNote !== undefined) out.progressNote = text(data.progressNote);
    if (data.progress !== undefined) {
      const p = Math.round(Number(data.progress));
      if (!isFinite(p) || p < 0 || p > 100) throw new Error('Progress must be between 0 and 100');
      out.progress = p;
    }
    if (data.dueDate !== undefined) {
      if (!data.dueDate) out.dueDate = null;
      else {
        const d = new Date(data.dueDate);
        if (isNaN(d.getTime())) throw new Error('Due date is not valid');
        out.dueDate = d;
      }
    }
    return out;
  }

  private static async loadSheetFor(scope: OrgScopeContext, viewer: Viewer, sheetId: string) {
    const tenantId = requireTenant(scope);
    if (!OBJECT_ID.test(sheetId)) throw new Error('Goal sheet not found');
    const sheet = await prisma.performanceGoalSheet.findFirst({ where: { id: sheetId, tenantId } });
    if (!sheet) throw new Error('Goal sheet not found');
    const cycle = await this.loadCycle(scope, sheet.cycleId);
    const emp = await this.loadEmployee(scope, sheet.employeeId);
    const access = this.access(scope, viewer, emp);
    if (!access.canView) throw new Error('You do not have access to this goal sheet');
    const goals = await prisma.performanceGoal.findMany({ where: { sheetId } });
    const totalWeight = goals.reduce((s, g) => s + g.weight, 0);
    return { sheet, cycle, emp, access, goals, totalWeight, perms: this.permissions(cycle, sheet, goals.length, totalWeight, access) };
  }

  static async addGoal(scope: OrgScopeContext, viewer: Viewer, sheetId: string, data: any) {
    const ctx = await this.loadSheetFor(scope, viewer, sheetId);
    if (!ctx.perms.canEdit) throw new Error('This goal sheet cannot be edited right now');
    if (ctx.goals.length >= GOAL_RULES.maxGoals) throw new Error(`A goal sheet can have at most ${GOAL_RULES.maxGoals} goals`);
    const clean = this.cleanGoal(data);
    const assignedByRole = ctx.access.isOwner
      ? 'SELF'
      : String(clean.goalType || 'INDIVIDUAL') === 'PROJECT'
        ? 'PROJECT_MANAGER'
        : 'MANAGER';
    return prisma.performanceGoal.create({
      data: {
        tenantId: ctx.sheet.tenantId,
        sheetId,
        cycleId: ctx.sheet.cycleId,
        employeeId: ctx.sheet.employeeId,
        createdByUserId: viewer.id && OBJECT_ID.test(viewer.id) ? viewer.id : undefined,
        assignedByRole,
        progress: 0,
        ...clean,
      },
    });
  }

  private static async loadGoal(scope: OrgScopeContext, viewer: Viewer, goalId: string) {
    if (!OBJECT_ID.test(goalId)) throw new Error('Goal not found');
    const goal = await prisma.performanceGoal.findUnique({ where: { id: goalId } });
    if (!goal) throw new Error('Goal not found');
    return { goal, ...(await this.loadSheetFor(scope, viewer, goal.sheetId)) };
  }

  static async updateGoal(scope: OrgScopeContext, viewer: Viewer, goalId: string, data: any) {
    const ctx = await this.loadGoal(scope, viewer, goalId);
    if (ctx.perms.canEdit) {
      return prisma.performanceGoal.update({ where: { id: goalId }, data: this.cleanGoal(data, true) });
    }
    if (ctx.perms.canEditProgress) {
      // Locked sheet: only evidence fields may change
      const clean = this.cleanGoal(
        { progress: data.progress, actual: data.actual, progressNote: data.progressNote },
        true
      );
      return prisma.performanceGoal.update({ where: { id: goalId }, data: clean });
    }
    throw new Error('This goal cannot be edited right now');
  }

  static async deleteGoal(scope: OrgScopeContext, viewer: Viewer, goalId: string) {
    const ctx = await this.loadGoal(scope, viewer, goalId);
    if (!ctx.perms.canEdit) throw new Error('This goal sheet cannot be edited right now');
    await prisma.task.updateMany({ where: { goalId }, data: { goalId: null } });
    await prisma.performanceGoal.delete({ where: { id: goalId } });
    return { deleted: true };
  }

  // ─── Task links ──────────────────────────────────────────────────────────

  static async linkableTasks(scope: OrgScopeContext, viewer: Viewer, sheetId: string) {
    const ctx = await this.loadSheetFor(scope, viewer, sheetId);
    const empId = ctx.sheet.employeeId;
    return prisma.task.findMany({
      where: { OR: [{ assignedTo: empId }, { assigneeIds: { has: empId } }] },
      select: { id: true, title: true, status: true, workDonePercent: true, goalId: true, dueDate: true },
      orderBy: { createdAt: 'desc' },
      take: 150,
    });
  }

  static async setGoalTasks(scope: OrgScopeContext, viewer: Viewer, goalId: string, taskIds: string[]) {
    const ctx = await this.loadGoal(scope, viewer, goalId);
    if (!ctx.perms.canEdit && !ctx.perms.canEditProgress) throw new Error('Tasks cannot be linked right now');
    const ids = (Array.isArray(taskIds) ? taskIds : []).filter((x) => OBJECT_ID.test(String(x)));
    const empId = ctx.sheet.employeeId;

    const valid = ids.length
      ? await prisma.task.findMany({
          where: { id: { in: ids }, OR: [{ assignedTo: empId }, { assigneeIds: { has: empId } }] },
          select: { id: true },
        })
      : [];
    const validIds = valid.map((t) => t.id);

    await prisma.task.updateMany({ where: { goalId, id: { notIn: validIds } }, data: { goalId: null } });
    if (validIds.length) await prisma.task.updateMany({ where: { id: { in: validIds } }, data: { goalId } });
    return { linked: validIds.length };
  }

  // ─── Sheet workflow ──────────────────────────────────────────────────────

  private static assertSheetReady(goals: { weight: number }[], totalWeight: number) {
    if (goals.length < GOAL_RULES.minGoals) throw new Error('Add at least one goal first');
    if (Math.abs(totalWeight - GOAL_RULES.totalWeight) > 0.01) {
      throw new Error(`Goal weights must total 100% (currently ${Math.round(totalWeight * 10) / 10}%)`);
    }
  }

  static async submitSheet(scope: OrgScopeContext, viewer: Viewer, sheetId: string) {
    const ctx = await this.loadSheetFor(scope, viewer, sheetId);
    if (!ctx.perms.canSubmit) throw new Error('This goal sheet cannot be submitted right now');
    this.assertSheetReady(ctx.goals, ctx.totalWeight);

    const sheet = await prisma.performanceGoalSheet.update({
      where: { id: sheetId },
      data: { status: 'SUBMITTED', submittedAt: new Date(), managerNote: null },
    });

    const name = nameOf(ctx.emp);
    if (ctx.emp.reportsToUserId) {
      void NotificationService.notify({
        tenantId: ctx.sheet.tenantId,
        event: 'PERFORMANCE_GOALS_PENDING',
        userIds: [ctx.emp.reportsToUserId],
        title: 'Goal sheet waiting for approval',
        description: `${name} submitted goals for ${ctx.cycle.name}. Please review and approve.`,
        relatedPath: '/performance?tab=goals',
        relatedId: sheetId,
      });
    } else {
      void NotificationService.notifyTenantHr({
        tenantId: ctx.sheet.tenantId,
        event: 'PERFORMANCE_GOALS_PENDING',
        title: 'Goal sheet needs an approver',
        description: `${name} submitted goals for ${ctx.cycle.name} but has no reporting manager.`,
        relatedPath: '/performance?tab=goals',
        relatedId: sheetId,
      });
    }
    return sheet;
  }

  static async approveSheet(scope: OrgScopeContext, viewer: Viewer, sheetId: string) {
    const ctx = await this.loadSheetFor(scope, viewer, sheetId);
    if (!ctx.perms.canApprove) {
      if (ctx.access.isOwner) throw new Error('You cannot approve your own goal sheet');
      throw new Error('This goal sheet cannot be approved right now');
    }
    this.assertSheetReady(ctx.goals, ctx.totalWeight);

    const sheet = await prisma.performanceGoalSheet.update({
      where: { id: sheetId },
      data: {
        status: 'APPROVED',
        approvedAt: new Date(),
        approvedByUserId: OBJECT_ID.test(viewer.id) ? viewer.id : undefined,
        managerNote: null,
      },
    });
    void NotificationService.notify({
      tenantId: ctx.sheet.tenantId,
      event: 'PERFORMANCE_GOALS_DECISION',
      employeeIds: [ctx.emp.id],
      title: 'Your goals were approved',
      description: `Your goal sheet for ${ctx.cycle.name} is approved. Keep your progress updated during the year.`,
      relatedPath: '/performance?tab=goals',
      relatedId: sheetId,
    });
    return sheet;
  }

  static async requestChanges(scope: OrgScopeContext, viewer: Viewer, sheetId: string, note: string) {
    const ctx = await this.loadSheetFor(scope, viewer, sheetId);
    if (!ctx.perms.canRequestChanges) throw new Error('Changes cannot be requested for this goal sheet right now');
    const text = String(note || '').trim();
    if (text.length < MIN_COMMENT_LENGTH) throw new Error(`Please explain what to change (at least ${MIN_COMMENT_LENGTH} characters)`);

    const sheet = await prisma.performanceGoalSheet.update({
      where: { id: sheetId },
      data: { status: 'CHANGES_REQUESTED', managerNote: text },
    });
    void NotificationService.notify({
      tenantId: ctx.sheet.tenantId,
      event: 'PERFORMANCE_GOALS_DECISION',
      employeeIds: [ctx.emp.id],
      title: 'Changes requested on your goals',
      description: `Your manager asked for changes to your ${ctx.cycle.name} goals: "${text}"`,
      relatedPath: '/performance?tab=goals',
      relatedId: sheetId,
    });
    return sheet;
  }

  /** Locks approved sheets when the review starts. Returns counts for the HR summary. */
  static async lockForCycle(cycleId: string) {
    const locked = await prisma.performanceGoalSheet.updateMany({
      where: { cycleId, status: 'APPROVED' },
      data: { status: 'LOCKED' },
    });
    const notApproved = await prisma.performanceGoalSheet.count({
      where: { cycleId, status: { in: ['DRAFT', 'SUBMITTED', 'CHANGES_REQUESTED'] } },
    });
    return { locked: locked.count, notApproved };
  }
}
