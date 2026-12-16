import prisma from '../../shared/prisma';
import { OrgScopeContext, employeeWhereFromScope } from '../../shared/org/org-scope.service';
import { requireTenantId, tenantWhereFromScope } from '../../shared/tenant/tenant-scope';
import { NotificationService } from '../notifications/notification.service';

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const isHr = (role?: string) => ['ADMIN', 'HR', 'SUPERADMIN'].includes(String(role || '').toUpperCase());
const isManagerRole = (role?: string) => isHr(role) || String(role || '').toUpperCase() === 'MANAGER';

type Viewer = { id: string; role?: string };

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function parseDate(value: any, label = 'Date') {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new Error(`${label} is invalid`);
  return startOfDay(d);
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function empName(e: { firstName?: string | null; lastName?: string | null } | null | undefined) {
  if (!e) return 'Employee';
  return `${e.firstName || ''} ${e.lastName || ''}`.trim() || 'Employee';
}

export class TimesheetService {
  private static async myEmployee(scope: OrgScopeContext, userId: string) {
    const tenantId = scope.tenantId;
    return prisma.employee.findFirst({
      where: { userId, ...(tenantId ? { tenantId } : {}), ...employeeWhereFromScope(scope) },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        department: true,
        userId: true,
        reportsToUserId: true,
      },
    });
  }

  private static async assertProject(scope: OrgScopeContext, projectId: string) {
    if (!OBJECT_ID.test(projectId)) throw new Error('Project not found');
    const project = await prisma.project.findFirst({
      where: { id: projectId, ...tenantWhereFromScope(scope) },
    });
    if (!project) throw new Error('Project not found');
    if (project.status !== 'ACTIVE') throw new Error('Project is not active');
    return project;
  }

  private static async canReview(
    scope: OrgScopeContext,
    viewer: Viewer,
    entry: { employeeId: string; projectId: string }
  ) {
    if (isHr(viewer.role)) return true;
    const emp = await prisma.employee.findFirst({
      where: { id: entry.employeeId, ...employeeWhereFromScope(scope) },
      select: { reportsToUserId: true },
    });
    if (emp?.reportsToUserId === viewer.id) return true;
    const project = await prisma.project.findFirst({
      where: { id: entry.projectId, ...tenantWhereFromScope(scope) },
      select: { projectHeadId: true },
    });
    if (project?.projectHeadId) {
      const head = await prisma.employee.findFirst({
        where: { id: project.projectHeadId },
        select: { userId: true },
      });
      if (head?.userId === viewer.id) return true;
    }
    return false;
  }

  static async list(
    scope: OrgScopeContext,
    viewer: Viewer,
    filters?: {
      from?: string;
      to?: string;
      status?: string;
      projectId?: string;
      employeeId?: string;
      pendingApproval?: boolean;
    }
  ) {
    const me = await this.myEmployee(scope, viewer.id);
    const where: any = { ...tenantWhereFromScope(scope) };

    if (filters?.from || filters?.to) {
      where.workDate = {};
      if (filters.from) where.workDate.gte = parseDate(filters.from, 'From date');
      if (filters.to) {
        const to = parseDate(filters.to, 'To date');
        to.setHours(23, 59, 59, 999);
        where.workDate.lte = to;
      }
    }
    if (filters?.status) where.status = filters.status;
    if (filters?.projectId) where.projectId = filters.projectId;

    if (filters?.pendingApproval) {
      where.status = 'SUBMITTED';
      if (!isHr(viewer.role)) {
        // Managers / project heads: filter after fetch (Mongo can't easily OR across relations)
      }
    } else if (filters?.employeeId) {
      if (!isManagerRole(viewer.role) && me?.id !== filters.employeeId) {
        throw new Error('Not allowed to view another employee\'s timesheet');
      }
      where.employeeId = filters.employeeId;
    } else if (!isManagerRole(viewer.role)) {
      if (!me) return [];
      where.employeeId = me.id;
    }

    const include = {
      employee: { select: { id: true, firstName: true, lastName: true, department: true, reportsToUserId: true, userId: true } },
      project: {
        select: {
          id: true,
          name: true,
          projectHeadId: true,
          billingType: true,
          hourlyRate: true,
          clientName: true,
          budgetHours: true,
        },
      },
    } as const;

    let rows = await prisma.timesheetEntry.findMany({
      where,
      orderBy: [{ workDate: 'desc' }, { createdAt: 'desc' }],
      take: 300,
      include,
    });

    if (filters?.pendingApproval && !isHr(viewer.role)) {
      const headIds = Array.from(new Set(rows.map((r) => r.project.projectHeadId).filter(Boolean))) as string[];
      const heads = headIds.length
        ? await prisma.employee.findMany({ where: { id: { in: headIds } }, select: { id: true, userId: true } })
        : [];
      const myHeadEmpIds = new Set(heads.filter((h) => h.userId === viewer.id).map((h) => h.id));
      rows = rows.filter(
        (r) => r.employee.reportsToUserId === viewer.id || (r.project.projectHeadId && myHeadEmpIds.has(r.project.projectHeadId))
      );
    }

    return rows.map((r) => ({
      ...r,
      employeeName: empName(r.employee),
      projectName: r.project.name,
      amount:
        r.billable && r.project.hourlyRate && (r.status === 'APPROVED' || r.status === 'SUBMITTED')
          ? round2(r.hours * r.project.hourlyRate)
          : null,
    }));
  }

  static async create(
    scope: OrgScopeContext,
    viewer: Viewer,
    input: {
      projectId: string;
      taskId?: string;
      workDate: string;
      hours: number;
      description?: string;
      billable?: boolean;
      employeeId?: string;
      submit?: boolean;
    }
  ) {
    const tenantId = requireTenantId(scope);
    const me = await this.myEmployee(scope, viewer.id);
    if (!me && !isHr(viewer.role)) throw new Error('Your user is not linked to an employee record');

    let employeeId = me?.id;
    if (input.employeeId && input.employeeId !== me?.id) {
      if (!isManagerRole(viewer.role)) throw new Error('Not allowed to log hours for another person');
      const emp = await prisma.employee.findFirst({
        where: { id: input.employeeId, ...employeeWhereFromScope(scope) },
        select: { id: true },
      });
      if (!emp) throw new Error('Employee not found');
      employeeId = emp.id;
    }
    if (!employeeId) throw new Error('Employee is required');

    const project = await this.assertProject(scope, input.projectId);
    const hours = Number(input.hours);
    if (!isFinite(hours) || hours <= 0 || hours > 24) throw new Error('Hours must be between 0.25 and 24');
    const workDate = parseDate(input.workDate, 'Work date');

    if (input.taskId) {
      if (!OBJECT_ID.test(input.taskId)) throw new Error('Task not found');
      const task = await prisma.task.findFirst({
        where: { id: input.taskId, projectId: project.id, ...tenantWhereFromScope(scope) },
        select: { id: true },
      });
      if (!task) throw new Error('Task not found on this project');
    }

    const billable =
      input.billable === undefined
        ? project.billingType !== 'INTERNAL'
        : Boolean(input.billable);

    const submit = Boolean(input.submit);
    const row = await prisma.timesheetEntry.create({
      data: {
        tenantId,
        employeeId,
        projectId: project.id,
        taskId: input.taskId || null,
        workDate,
        hours: round2(hours),
        description: String(input.description || '').trim() || null,
        billable,
        status: submit ? 'SUBMITTED' : 'DRAFT',
        submittedAt: submit ? new Date() : null,
      },
    });

    if (submit) await this.notifyApprovers(scope, row.id);
    return row;
  }

  static async update(
    scope: OrgScopeContext,
    viewer: Viewer,
    id: string,
    input: {
      projectId?: string;
      taskId?: string | null;
      workDate?: string;
      hours?: number;
      description?: string;
      billable?: boolean;
    }
  ) {
    const existing = await prisma.timesheetEntry.findFirst({
      where: { id, ...tenantWhereFromScope(scope) },
    });
    if (!existing) throw new Error('Timesheet entry not found');
    if (!['DRAFT', 'REJECTED'].includes(existing.status)) {
      throw new Error('Only draft or rejected entries can be edited');
    }

    const me = await this.myEmployee(scope, viewer.id);
    if (!isHr(viewer.role) && existing.employeeId !== me?.id) {
      throw new Error('Not allowed to edit this entry');
    }

    const data: any = {};
    if (input.projectId) {
      await this.assertProject(scope, input.projectId);
      data.projectId = input.projectId;
    }
    if (input.taskId !== undefined) data.taskId = input.taskId || null;
    if (input.workDate) data.workDate = parseDate(input.workDate, 'Work date');
    if (input.hours !== undefined) {
      const hours = Number(input.hours);
      if (!isFinite(hours) || hours <= 0 || hours > 24) throw new Error('Hours must be between 0.25 and 24');
      data.hours = round2(hours);
    }
    if (input.description !== undefined) data.description = String(input.description || '').trim() || null;
    if (input.billable !== undefined) data.billable = Boolean(input.billable);
    if (existing.status === 'REJECTED') {
      data.status = 'DRAFT';
      data.reviewNote = null;
      data.reviewedAt = null;
      data.reviewedByUserId = null;
    }

    return prisma.timesheetEntry.update({ where: { id }, data });
  }

  static async delete(scope: OrgScopeContext, viewer: Viewer, id: string) {
    const existing = await prisma.timesheetEntry.findFirst({
      where: { id, ...tenantWhereFromScope(scope) },
    });
    if (!existing) throw new Error('Timesheet entry not found');
    if (!['DRAFT', 'REJECTED'].includes(existing.status)) {
      throw new Error('Only draft or rejected entries can be deleted');
    }
    const me = await this.myEmployee(scope, viewer.id);
    if (!isHr(viewer.role) && existing.employeeId !== me?.id) throw new Error('Not allowed');
    await prisma.timesheetEntry.delete({ where: { id } });
    return { ok: true };
  }

  static async submit(scope: OrgScopeContext, viewer: Viewer, ids: string[]) {
    const me = await this.myEmployee(scope, viewer.id);
    if (!me && !isHr(viewer.role)) throw new Error('Employee record required');
    const list = Array.isArray(ids) ? ids.filter((id) => OBJECT_ID.test(id)) : [];
    if (!list.length) throw new Error('Select at least one entry to submit');

    const rows = await prisma.timesheetEntry.findMany({
      where: { id: { in: list }, ...tenantWhereFromScope(scope) },
    });
    if (!rows.length) throw new Error('No entries found');

    for (const r of rows) {
      if (!isHr(viewer.role) && r.employeeId !== me?.id) throw new Error('You can only submit your own entries');
      if (!['DRAFT', 'REJECTED'].includes(r.status)) throw new Error('Only draft or rejected entries can be submitted');
    }

    await prisma.timesheetEntry.updateMany({
      where: { id: { in: rows.map((r) => r.id) } },
      data: { status: 'SUBMITTED', submittedAt: new Date(), reviewNote: null, reviewedAt: null, reviewedByUserId: null },
    });

    for (const r of rows) await this.notifyApprovers(scope, r.id);
    return { submitted: rows.length };
  }

  private static async notifyApprovers(scope: OrgScopeContext, entryId: string) {
    const row = await prisma.timesheetEntry.findFirst({
      where: { id: entryId },
      include: {
        employee: { select: { firstName: true, lastName: true, reportsToUserId: true } },
        project: { select: { name: true, projectHeadId: true } },
      },
    });
    if (!row) return;
    const userIds = new Set<string>();
    if (row.employee.reportsToUserId) userIds.add(row.employee.reportsToUserId);
    if (row.project.projectHeadId) {
      const head = await prisma.employee.findFirst({
        where: { id: row.project.projectHeadId },
        select: { userId: true },
      });
      if (head?.userId) userIds.add(head.userId);
    }
    if (!userIds.size && scope.tenantId) {
      await NotificationService.notifyTenantHr({
        tenantId: scope.tenantId,
        event: 'TIMESHEET_SUBMITTED',
        title: 'Timesheet submitted',
        description: `${empName(row.employee)} submitted ${row.hours}h on ${row.project.name}`,
        relatedPath: '/timesheets?tab=approvals',
        relatedId: row.id,
      });
      return;
    }
    await NotificationService.notify({
      tenantId: scope.tenantId,
      event: 'TIMESHEET_SUBMITTED',
      userIds: Array.from(userIds),
      title: 'Timesheet submitted',
      description: `${empName(row.employee)} submitted ${row.hours}h on ${row.project.name}`,
      relatedPath: '/timesheets?tab=approvals',
      relatedId: row.id,
    });
  }

  static async review(
    scope: OrgScopeContext,
    viewer: Viewer,
    id: string,
    input: { decision: 'APPROVE' | 'REJECT'; note?: string }
  ) {
    if (!isManagerRole(viewer.role)) throw new Error('Only managers or HR can review timesheets');
    const existing = await prisma.timesheetEntry.findFirst({
      where: { id, ...tenantWhereFromScope(scope) },
      include: { employee: { select: { userId: true, firstName: true, lastName: true } }, project: { select: { name: true } } },
    });
    if (!existing) throw new Error('Timesheet entry not found');
    if (existing.status !== 'SUBMITTED') throw new Error('Only submitted entries can be reviewed');
    if (!(await this.canReview(scope, viewer, existing))) throw new Error('Not allowed to review this entry');

    const decision = String(input.decision || '').toUpperCase();
    if (!['APPROVE', 'REJECT'].includes(decision)) throw new Error('Decision must be APPROVE or REJECT');
    const note = String(input.note || '').trim();
    if (decision === 'REJECT' && note.length < 5) throw new Error('Add a short reason when rejecting');

    const updated = await prisma.timesheetEntry.update({
      where: { id },
      data: {
        status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
        reviewedByUserId: viewer.id,
        reviewedAt: new Date(),
        reviewNote: note || null,
      },
    });

    if (existing.employee.userId) {
      await NotificationService.notify({
        tenantId: scope.tenantId,
        event: 'TIMESHEET_DECISION',
        userIds: [existing.employee.userId],
        excludeUserIds: [viewer.id],
        title: decision === 'APPROVE' ? 'Timesheet approved' : 'Timesheet rejected',
        description:
          decision === 'APPROVE'
            ? `${existing.hours}h on ${existing.project.name} was approved.`
            : `${existing.hours}h on ${existing.project.name} was rejected${note ? `: ${note}` : '.'}`,
        relatedPath: '/timesheets',
        relatedId: id,
      });
    }

    return updated;
  }

  static async reviewBulk(
    scope: OrgScopeContext,
    viewer: Viewer,
    input: { ids: string[]; decision: 'APPROVE' | 'REJECT'; note?: string }
  ) {
    const ids = Array.isArray(input.ids) ? input.ids : [];
    let ok = 0;
    for (const id of ids) {
      await this.review(scope, viewer, id, { decision: input.decision, note: input.note });
      ok++;
    }
    return { reviewed: ok };
  }

  /**
   * Utilisation & billing snapshot for a date range.
   * Capacity default = 8h × weekdays in range (per person).
   */
  static async utilisation(
    scope: OrgScopeContext,
    viewer: Viewer,
    filters?: { from?: string; to?: string; projectId?: string }
  ) {
    const to = filters?.to ? parseDate(filters.to, 'To date') : startOfDay(new Date());
    const from = filters?.from
      ? parseDate(filters.from, 'From date')
      : (() => {
          const d = new Date(to);
          d.setDate(d.getDate() - 6);
          return startOfDay(d);
        })();
    const toEnd = new Date(to);
    toEnd.setHours(23, 59, 59, 999);

    const me = await this.myEmployee(scope, viewer.id);
    const entryWhere: any = {
      ...tenantWhereFromScope(scope),
      workDate: { gte: from, lte: toEnd },
      status: { in: ['SUBMITTED', 'APPROVED'] },
    };
    if (filters?.projectId) entryWhere.projectId = filters.projectId;
    if (!isManagerRole(viewer.role)) {
      if (!me) {
        return { from, to, capacityHoursPerPerson: 0, people: [], projects: [], totals: emptyTotals() };
      }
      entryWhere.employeeId = me.id;
    } else if (!isHr(viewer.role) && me) {
      // Managers: own + direct reports (project-head filtered later for project rollup is fine)
      const reports = await prisma.employee.findMany({
        where: { reportsToUserId: viewer.id, ...employeeWhereFromScope(scope) },
        select: { id: true },
      });
      entryWhere.employeeId = { in: [me.id, ...reports.map((r) => r.id)] };
    }

    const entries = await prisma.timesheetEntry.findMany({
      where: entryWhere,
      include: {
        employee: { select: { id: true, firstName: true, lastName: true, department: true } },
        project: {
          select: {
            id: true,
            name: true,
            clientName: true,
            billingType: true,
            hourlyRate: true,
            budgetHours: true,
          },
        },
      },
    });

    const weekdayCount = countWeekdays(from, to);
    const capacity = weekdayCount * 8;

    const byPerson = new Map<string, any>();
    const byProject = new Map<string, any>();

    for (const e of entries) {
      const person = byPerson.get(e.employeeId) || {
        employeeId: e.employeeId,
        name: empName(e.employee),
        department: e.employee.department,
        loggedHours: 0,
        approvedHours: 0,
        billableHours: 0,
        billableAmount: 0,
      };
      person.loggedHours = round2(person.loggedHours + e.hours);
      if (e.status === 'APPROVED') person.approvedHours = round2(person.approvedHours + e.hours);
      if (e.billable && e.status === 'APPROVED') {
        person.billableHours = round2(person.billableHours + e.hours);
        if (e.project.hourlyRate) person.billableAmount = round2(person.billableAmount + e.hours * e.project.hourlyRate);
      }
      byPerson.set(e.employeeId, person);

      const proj = byProject.get(e.projectId) || {
        projectId: e.projectId,
        name: e.project.name,
        clientName: e.project.clientName,
        billingType: e.project.billingType,
        hourlyRate: e.project.hourlyRate,
        budgetHours: e.project.budgetHours,
        loggedHours: 0,
        approvedHours: 0,
        billableHours: 0,
        billableAmount: 0,
      };
      proj.loggedHours = round2(proj.loggedHours + e.hours);
      if (e.status === 'APPROVED') proj.approvedHours = round2(proj.approvedHours + e.hours);
      if (e.billable && e.status === 'APPROVED') {
        proj.billableHours = round2(proj.billableHours + e.hours);
        if (e.project.hourlyRate) proj.billableAmount = round2(proj.billableAmount + e.hours * e.project.hourlyRate);
      }
      byProject.set(e.projectId, proj);
    }

    const people = Array.from(byPerson.values())
      .map((p) => ({
        ...p,
        capacityHours: capacity,
        utilisationPercent: capacity > 0 ? Math.round((p.approvedHours / capacity) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.approvedHours - a.approvedHours);

    const projects = Array.from(byProject.values())
      .map((p) => ({
        ...p,
        budgetUtilisationPercent:
          p.budgetHours && p.budgetHours > 0 ? Math.round((p.approvedHours / p.budgetHours) * 1000) / 10 : null,
      }))
      .sort((a, b) => b.approvedHours - a.approvedHours);

    const totals = {
      loggedHours: round2(people.reduce((s, p) => s + p.loggedHours, 0)),
      approvedHours: round2(people.reduce((s, p) => s + p.approvedHours, 0)),
      billableHours: round2(people.reduce((s, p) => s + p.billableHours, 0)),
      billableAmount: round2(people.reduce((s, p) => s + p.billableAmount, 0)),
      avgUtilisationPercent:
        people.length > 0
          ? Math.round((people.reduce((s, p) => s + p.utilisationPercent, 0) / people.length) * 10) / 10
          : 0,
    };

    return {
      from: from.toISOString(),
      to: to.toISOString(),
      weekdayCount,
      capacityHoursPerPerson: capacity,
      people,
      projects,
      totals,
    };
  }

  /**
   * Demo pack: 2 billable projects + Draft, Submitted, and Approved entries across the last 5 weekdays.
   * Safe to re-run — replaces existing timesheet entries for the tenant.
   */
  static async seedDemo(tenantId: string, actorUserId?: string) {
    const employees = await prisma.employee.findMany({
      where: { tenantId, status: 'ACTIVE' },
      select: { id: true, firstName: true, lastName: true, userId: true },
      orderBy: { firstName: 'asc' },
      take: 6,
    });
    if (!employees.length) throw new Error('Need at least 1 active employee to seed timesheets');

    let projects = await prisma.project.findMany({
      where: { tenantId, status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
      take: 2,
    });

    if (!projects.length) {
      const p1 = await prisma.project.create({
        data: {
          tenant: { connect: { id: tenantId } },
          name: 'HRMS Rollout',
          description: 'Core HRMS implementation and migration',
          status: 'ACTIVE',
          billingType: 'HOURLY',
          hourlyRate: 2500,
          clientName: 'Acme Corp',
          budgetHours: 160,
          projectHeadId: employees[0].id,
        },
      });
      projects = [p1];
    } else {
      const p0 = await prisma.project.update({
        where: { id: projects[0].id },
        data: {
          billingType: 'HOURLY',
          hourlyRate: projects[0].hourlyRate || 2500,
          clientName: projects[0].clientName || 'Acme Corp',
          budgetHours: projects[0].budgetHours || 160,
        },
      });
      projects[0] = p0;
    }

    if (projects.length < 2) {
      const p2 = await prisma.project.create({
        data: {
          tenant: { connect: { id: tenantId } },
          name: 'Mobile App Redesign',
          description: 'Employee self-service mobile app',
          status: 'ACTIVE',
          billingType: 'HOURLY',
          hourlyRate: 3200,
          clientName: 'Northwind Retail',
          budgetHours: 120,
          projectHeadId: employees[Math.min(1, employees.length - 1)].id,
        },
      });
      projects.push(p2);
    }

    // Clear prior entries so re-running stays clean
    await prisma.timesheetEntry.deleteMany({ where: { tenantId } });

    // Last 5 weekdays ending today
    const days: Date[] = [];
    const cur = startOfDay(new Date());
    while (days.length < 5) {
      const dow = cur.getDay();
      if (dow !== 0 && dow !== 6) days.push(new Date(cur));
      cur.setDate(cur.getDate() - 1);
    }
    days.reverse();

    const reviewerId = actorUserId && OBJECT_ID.test(actorUserId) ? actorUserId : employees[0].userId || undefined;
    const notes = [
      'API integration and unit tests',
      'UI polish and sprint review',
      'Client requirements workshop',
      'Bug fixes and deployment checks',
      'Documentation and handoff',
    ];

    let created = 0;
    for (let ei = 0; ei < employees.length; ei++) {
      const emp = employees[ei];
      for (let di = 0; di < days.length; di++) {
        const proj = projects[(ei + di) % projects.length];
        const status = di < 3 ? 'APPROVED' : di === 3 ? 'SUBMITTED' : 'DRAFT';
        const billable = !(di === 4 && ei % 2 === 1);
        const hours = di === 4 ? 6 : 8;

        await prisma.timesheetEntry.create({
          data: {
            tenantId,
            employeeId: emp.id,
            projectId: proj.id,
            workDate: days[di],
            hours,
            billable,
            description: notes[(ei + di) % notes.length],
            status,
            submittedAt: status !== 'DRAFT' ? new Date() : null,
            reviewedAt: status === 'APPROVED' ? new Date() : null,
            reviewedByUserId: status === 'APPROVED' ? reviewerId : null,
          },
        });
        created++;
      }
    }

    return {
      projects: projects.length,
      employees: employees.length,
      entries: created,
    };
  }
}

function emptyTotals() {
  return { loggedHours: 0, approvedHours: 0, billableHours: 0, billableAmount: 0, avgUtilisationPercent: 0 };
}

function countWeekdays(from: Date, to: Date) {
  let n = 0;
  const d = new Date(from);
  while (d <= to) {
    const day = d.getDay();
    if (day !== 0 && day !== 6) n++;
    d.setDate(d.getDate() + 1);
  }
  return Math.max(n, 1);
}
