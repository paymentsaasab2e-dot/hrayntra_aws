import prisma from '../../shared/prisma';
import { OrgScopeContext } from '../../shared/org/org-scope.service';
import { NotificationService } from '../notifications/notification.service';

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const isHr = (role?: string) => ['ADMIN', 'HR', 'SUPERADMIN'].includes(String(role || '').toUpperCase());
const isManagerRole = (role?: string) => isHr(role) || String(role || '').toUpperCase() === 'MANAGER';

function requireTenant(scope: OrgScopeContext) {
  if (!scope.tenantId) throw new Error('Tenant context is required');
  return scope.tenantId;
}

async function employeeOfUser(tenantId: string, userId: string) {
  return prisma.employee.findFirst({
    where: { tenantId, userId, status: 'ACTIVE' },
    select: { id: true, firstName: true, lastName: true, department: true, userId: true, reportsToUserId: true },
  });
}

async function assertEmployeeInTenant(tenantId: string, employeeId: string) {
  if (!OBJECT_ID.test(employeeId)) throw new Error('Employee not found');
  const emp = await prisma.employee.findFirst({
    where: { id: employeeId, tenantId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      department: true,
      userId: true,
      reportsToUserId: true,
      status: true,
    },
  });
  if (!emp) throw new Error('Employee not found');
  return emp;
}

function nameOf(e: { firstName?: string | null; lastName?: string | null } | null) {
  if (!e) return 'Someone';
  return `${e.firstName || ''} ${e.lastName || ''}`.trim() || 'Someone';
}

export class FeedbackService {
  // ─── Feed: kudos / peer / notes ──────────────────────────────────────────

  static async listFeed(
    scope: OrgScopeContext,
    viewer: { id: string; role?: string },
    filters?: { kind?: string; employeeId?: string; mine?: boolean }
  ) {
    const tenantId = requireTenant(scope);
    const me = await employeeOfUser(tenantId, viewer.id);
    const hr = isHr(viewer.role);

    const where: any = { tenantId };
    if (filters?.kind) where.kind = filters.kind;
    if (filters?.employeeId) where.toEmployeeId = filters.employeeId;
    if (filters?.mine && me) where.toEmployeeId = me.id;

    const rows = await prisma.feedbackItem.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    // Visibility: PUBLIC everyone; MANAGER = subject + their manager + HR; PRIVATE = author + subject + HR
    const visible = rows.filter((r) => {
      if (hr) return true;
      if (r.fromUserId === viewer.id) return true;
      if (r.visibility === 'PUBLIC') return true;
      if (me && r.toEmployeeId === me.id) return true;
      return false;
    });

    // Enrich names (batch)
    const empIds = Array.from(new Set(visible.map((r) => r.toEmployeeId)));
    const userIds = Array.from(new Set(visible.map((r) => r.fromUserId)));
    const [emps, users] = await Promise.all([
      prisma.employee.findMany({
        where: { id: { in: empIds } },
        select: { id: true, firstName: true, lastName: true, department: true, userId: true, reportsToUserId: true },
      }),
      prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } }),
    ]);
    const empMap = new Map(emps.map((e) => [e.id, e]));
    const userMap = new Map(users.map((u) => [u.id, u]));

    const filtered = visible.filter((r) => {
      if (hr || r.visibility === 'PUBLIC' || r.fromUserId === viewer.id) return true;
      const subject = empMap.get(r.toEmployeeId);
      if (me && r.toEmployeeId === me.id) return true;
      if (r.visibility === 'MANAGER' && subject?.reportsToUserId === viewer.id) return true;
      return false;
    });

    return filtered.map((r) => {
      const to = empMap.get(r.toEmployeeId);
      const from = userMap.get(r.fromUserId);
      return {
        ...r,
        fromName: from?.name || from?.email || 'Colleague',
        toName: nameOf(to || null),
        toDepartment: to?.department || null,
      };
    });
  }

  static async createFeedItem(
    scope: OrgScopeContext,
    viewer: { id: string; role?: string },
    input: { kind: string; toEmployeeId: string; message: string; visibility?: string; tags?: string[] }
  ) {
    const tenantId = requireTenant(scope);
    const kind = String(input.kind || '').toUpperCase();
    if (!['KUDOS', 'PEER', 'NOTE'].includes(kind)) throw new Error('Kind must be KUDOS, PEER or NOTE');
    const message = String(input.message || '').trim();
    if (message.length < 5) throw new Error('Write at least a short message (5+ characters)');

    const to = await assertEmployeeInTenant(tenantId, input.toEmployeeId);
    if (to.userId === viewer.id) throw new Error('You cannot send feedback to yourself');

    let visibility = String(input.visibility || (kind === 'NOTE' ? 'MANAGER' : 'PUBLIC')).toUpperCase();
    if (!['PUBLIC', 'MANAGER', 'PRIVATE'].includes(visibility)) visibility = 'PUBLIC';
    if (kind === 'KUDOS') visibility = 'PUBLIC';
    if (kind === 'NOTE' && !isManagerRole(viewer.role) && to.reportsToUserId !== viewer.id) {
      throw new Error('Only the reporting manager or HR can leave a private note');
    }

    const tags = Array.from(
      new Set((Array.isArray(input.tags) ? input.tags : []).map((t) => String(t).trim()).filter(Boolean))
    ).slice(0, 8);

    const row = await prisma.feedbackItem.create({
      data: {
        tenantId,
        kind,
        visibility,
        fromUserId: viewer.id,
        toEmployeeId: to.id,
        message,
        tags,
      },
    });

    if (to.userId) {
      const label = kind === 'KUDOS' ? 'kudos' : kind === 'PEER' ? 'peer feedback' : 'a note';
      await NotificationService.notify({
        tenantId,
        event: 'FEEDBACK_RECEIVED',
        userIds: [to.userId],
        excludeUserIds: [viewer.id],
        title: `You received ${label}`,
        description: message.slice(0, 140),
        relatedPath: '/feedback',
        relatedId: row.id,
      });
    }

    return row;
  }

  // ─── 1:1s ───────────────────────────────────────────────────────────────

  static async listOneOnOnes(
    scope: OrgScopeContext,
    viewer: { id: string; role?: string },
    filters?: { employeeId?: string; status?: string }
  ) {
    const tenantId = requireTenant(scope);
    const me = await employeeOfUser(tenantId, viewer.id);
    const hr = isHr(viewer.role);

    const where: any = { tenantId };
    if (filters?.status) where.status = filters.status;
    if (filters?.employeeId) where.employeeId = filters.employeeId;

    if (!hr) {
      where.OR = [{ managerUserId: viewer.id }, ...(me ? [{ employeeId: me.id }] : [])];
    }

    const rows = await prisma.oneOnOne.findMany({
      where,
      orderBy: { scheduledAt: 'desc' },
      take: 100,
    });

    const empIds = Array.from(new Set(rows.map((r) => r.employeeId)));
    const emps = await prisma.employee.findMany({
      where: { id: { in: empIds } },
      select: { id: true, firstName: true, lastName: true, department: true },
    });
    const empMap = new Map(emps.map((e) => [e.id, e]));

    return rows.map((r) => ({
      ...r,
      employeeName: nameOf(empMap.get(r.employeeId) || null),
      department: empMap.get(r.employeeId)?.department || null,
      isManagerView: r.managerUserId === viewer.id || hr,
    }));
  }

  static async scheduleOneOnOne(
    scope: OrgScopeContext,
    viewer: { id: string; role?: string },
    input: { employeeId: string; scheduledAt: string; agenda?: string }
  ) {
    const tenantId = requireTenant(scope);
    if (!isManagerRole(viewer.role)) throw new Error('Only managers or HR can schedule a 1:1');
    const emp = await assertEmployeeInTenant(tenantId, input.employeeId);
    if (!isHr(viewer.role) && emp.reportsToUserId && emp.reportsToUserId !== viewer.id) {
      throw new Error('You can only schedule 1:1s with your direct reports');
    }
    const when = new Date(input.scheduledAt);
    if (Number.isNaN(when.getTime())) throw new Error('Pick a valid date and time');

    const row = await prisma.oneOnOne.create({
      data: {
        tenantId,
        managerUserId: viewer.id,
        employeeId: emp.id,
        scheduledAt: when,
        status: 'SCHEDULED',
        agenda: String(input.agenda || '').trim() || null,
      },
    });

    if (emp.userId) {
      await NotificationService.notify({
        tenantId,
        event: 'ONE_ON_ONE_SCHEDULED',
        userIds: [emp.userId],
        excludeUserIds: [viewer.id],
        title: '1:1 scheduled',
        description: `Your manager scheduled a 1:1 for ${when.toLocaleString()}`,
        relatedPath: '/feedback?tab=oneones',
        relatedId: row.id,
      });
    }
    return row;
  }

  static async updateOneOnOne(
    scope: OrgScopeContext,
    viewer: { id: string; role?: string },
    id: string,
    input: {
      status?: string;
      agenda?: string;
      notes?: string;
      employeeNotes?: string;
      actionItems?: any;
      heldAt?: string;
      nextMeetingAt?: string;
    }
  ) {
    const tenantId = requireTenant(scope);
    if (!OBJECT_ID.test(id)) throw new Error('1:1 not found');
    const existing = await prisma.oneOnOne.findFirst({ where: { id, tenantId } });
    if (!existing) throw new Error('1:1 not found');

    const me = await employeeOfUser(tenantId, viewer.id);
    const hr = isHr(viewer.role);
    const isMgr = existing.managerUserId === viewer.id || hr;
    const isEmp = !!me && me.id === existing.employeeId;
    if (!isMgr && !isEmp) throw new Error('Not allowed');

    const data: any = {};
    if (isEmp && !isMgr) {
      if (input.employeeNotes !== undefined) data.employeeNotes = String(input.employeeNotes || '').trim() || null;
    } else {
      if (input.agenda !== undefined) data.agenda = String(input.agenda || '').trim() || null;
      if (input.notes !== undefined) data.notes = String(input.notes || '').trim() || null;
      if (input.employeeNotes !== undefined) data.employeeNotes = String(input.employeeNotes || '').trim() || null;
      if (input.actionItems !== undefined) data.actionItems = input.actionItems;
      if (input.status && ['SCHEDULED', 'COMPLETED', 'CANCELLED'].includes(input.status)) data.status = input.status;
      if (input.heldAt) {
        const d = new Date(input.heldAt);
        if (!Number.isNaN(d.getTime())) data.heldAt = d;
      }
      if (input.nextMeetingAt) {
        const d = new Date(input.nextMeetingAt);
        if (!Number.isNaN(d.getTime())) data.nextMeetingAt = d;
      }
      if (data.status === 'COMPLETED' && !data.heldAt && !existing.heldAt) data.heldAt = new Date();
    }

    return prisma.oneOnOne.update({ where: { id }, data });
  }

  // ─── 360 ────────────────────────────────────────────────────────────────

  static async list360Cycles(scope: OrgScopeContext) {
    const tenantId = requireTenant(scope);
    const cycles = await prisma.feedback360Cycle.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { assignments: true } } },
    });
    return cycles.map((c) => ({
      ...c,
      assignmentCount: c._count.assignments,
      _count: undefined,
    }));
  }

  static async create360Cycle(
    scope: OrgScopeContext,
    viewer: { id: string; role?: string },
    input: { name: string; description?: string; dueAt?: string }
  ) {
    const tenantId = requireTenant(scope);
    if (!isHr(viewer.role)) throw new Error('Only HR can create a 360 cycle');
    const name = String(input.name || '').trim();
    if (name.length < 3) throw new Error('Give the cycle a name');
    const dueAt = input.dueAt ? new Date(input.dueAt) : null;
    return prisma.feedback360Cycle.create({
      data: {
        tenantId,
        name,
        description: String(input.description || '').trim() || null,
        status: 'DRAFT',
        dueAt: dueAt && !Number.isNaN(dueAt.getTime()) ? dueAt : null,
        createdByUserId: viewer.id,
      },
    });
  }

  static async open360Cycle(scope: OrgScopeContext, viewer: { id: string; role?: string }, cycleId: string) {
    const tenantId = requireTenant(scope);
    if (!isHr(viewer.role)) throw new Error('Only HR can open a 360 cycle');
    const cycle = await prisma.feedback360Cycle.findFirst({ where: { id: cycleId, tenantId } });
    if (!cycle) throw new Error('Cycle not found');
    if (cycle.status === 'CLOSED') throw new Error('This cycle is closed');
    const pending = await prisma.feedback360Assignment.findMany({
      where: { tenantId, cycleId, status: 'PENDING' },
      select: { raterUserId: true },
    });
    const updated = await prisma.feedback360Cycle.update({ where: { id: cycleId }, data: { status: 'OPEN' } });
    const raterIds = Array.from(new Set(pending.map((p) => p.raterUserId)));
    if (raterIds.length) {
      await NotificationService.notify({
        tenantId,
        event: 'FEEDBACK_360_PENDING',
        userIds: raterIds,
        title: `360 feedback open: ${cycle.name}`,
        description: 'Please complete your assigned 360 feedback forms.',
        relatedPath: '/feedback?tab=360',
        relatedId: cycle.id,
      });
    }
    return updated;
  }

  static async close360Cycle(scope: OrgScopeContext, viewer: { id: string; role?: string }, cycleId: string) {
    const tenantId = requireTenant(scope);
    if (!isHr(viewer.role)) throw new Error('Only HR can close a 360 cycle');
    const cycle = await prisma.feedback360Cycle.findFirst({ where: { id: cycleId, tenantId } });
    if (!cycle) throw new Error('Cycle not found');
    return prisma.feedback360Cycle.update({ where: { id: cycleId }, data: { status: 'CLOSED' } });
  }

  static async add360Assignments(
    scope: OrgScopeContext,
    viewer: { id: string; role?: string },
    cycleId: string,
    input: {
      subjectEmployeeId: string;
      raters: { userId: string; relationship?: string }[];
    }
  ) {
    const tenantId = requireTenant(scope);
    if (!isHr(viewer.role) && String(viewer.role || '').toUpperCase() !== 'MANAGER') {
      throw new Error('Only HR or managers can nominate raters');
    }
    const cycle = await prisma.feedback360Cycle.findFirst({ where: { id: cycleId, tenantId } });
    if (!cycle) throw new Error('Cycle not found');
    if (cycle.status === 'CLOSED') throw new Error('Cycle is closed');
    const subject = await assertEmployeeInTenant(tenantId, input.subjectEmployeeId);
    if (!isHr(viewer.role) && subject.reportsToUserId !== viewer.id) {
      throw new Error('Managers can only nominate raters for their direct reports');
    }

    const raters = Array.isArray(input.raters) ? input.raters : [];
    if (!raters.length) throw new Error('Add at least one rater');

    const created = [];
    for (const r of raters) {
      if (!OBJECT_ID.test(String(r.userId))) continue;
      const relationship = String(r.relationship || 'PEER').toUpperCase();
      const rel = ['SELF', 'MANAGER', 'PEER', 'DIRECT_REPORT', 'OTHER'].includes(relationship)
        ? relationship
        : 'PEER';
      try {
        const row = await prisma.feedback360Assignment.create({
          data: {
            tenantId,
            cycleId,
            subjectEmployeeId: subject.id,
            raterUserId: r.userId,
            relationship: rel,
            status: 'PENDING',
            dueAt: cycle.dueAt,
          },
        });
        created.push(row);
      } catch {
        // unique collision — skip
      }
    }

    if (cycle.status === 'OPEN' && created.length) {
      await NotificationService.notify({
        tenantId,
        event: 'FEEDBACK_360_PENDING',
        userIds: created.map((c) => c.raterUserId),
        title: `360 feedback: ${cycle.name}`,
        description: `Please rate ${nameOf(subject)}.`,
        relatedPath: '/feedback?tab=360',
        relatedId: cycle.id,
      });
    }

    return { created: created.length, assignments: created };
  }

  static async my360Assignments(scope: OrgScopeContext, viewer: { id: string }) {
    const tenantId = requireTenant(scope);
    const rows = await prisma.feedback360Assignment.findMany({
      where: { tenantId, raterUserId: viewer.id },
      orderBy: { createdAt: 'desc' },
      include: { cycle: { select: { id: true, name: true, status: true, dueAt: true } } },
    });
    const empIds = Array.from(new Set(rows.map((r) => r.subjectEmployeeId)));
    const emps = await prisma.employee.findMany({
      where: { id: { in: empIds } },
      select: { id: true, firstName: true, lastName: true, department: true },
    });
    const empMap = new Map(emps.map((e) => [e.id, e]));
    return rows.map((r) => ({
      ...r,
      subjectName: nameOf(empMap.get(r.subjectEmployeeId) || null),
      subjectDepartment: empMap.get(r.subjectEmployeeId)?.department || null,
      // Hide others' free text until cycle closes? For MVP show only own response content to rater.
      response: r.status === 'SUBMITTED' ? r.response : undefined,
    }));
  }

  static async submit360Response(
    scope: OrgScopeContext,
    viewer: { id: string },
    assignmentId: string,
    input: { overallRating?: number; strengths?: string; improvements?: string; comments?: string }
  ) {
    const tenantId = requireTenant(scope);
    if (!OBJECT_ID.test(assignmentId)) throw new Error('Assignment not found');
    const row = await prisma.feedback360Assignment.findFirst({
      where: { id: assignmentId, tenantId, raterUserId: viewer.id },
      include: { cycle: true },
    });
    if (!row) throw new Error('Assignment not found');
    if (row.cycle.status !== 'OPEN') throw new Error('This 360 cycle is not open for responses');
    if (row.status === 'SUBMITTED') throw new Error('Already submitted');

    const overall = Number(input.overallRating);
    if (!Number.isInteger(overall) || overall < 1 || overall > 5) {
      throw new Error('Overall rating must be 1 to 5');
    }
    const strengths = String(input.strengths || '').trim();
    const improvements = String(input.improvements || '').trim();
    if (strengths.length < 10) throw new Error('Share at least a short note on strengths (10+ characters)');

    return prisma.feedback360Assignment.update({
      where: { id: assignmentId },
      data: {
        status: 'SUBMITTED',
        submittedAt: new Date(),
        response: {
          overallRating: overall,
          strengths,
          improvements: improvements || null,
          comments: String(input.comments || '').trim() || null,
        },
      },
    });
  }

  static async cycle360Summary(scope: OrgScopeContext, viewer: { id: string; role?: string }, cycleId: string) {
    const tenantId = requireTenant(scope);
    if (!isHr(viewer.role) && String(viewer.role || '').toUpperCase() !== 'MANAGER') {
      throw new Error('Only HR or managers can view 360 summaries');
    }
    const cycle = await prisma.feedback360Cycle.findFirst({ where: { id: cycleId, tenantId } });
    if (!cycle) throw new Error('Cycle not found');

    const assignments = await prisma.feedback360Assignment.findMany({ where: { tenantId, cycleId } });
    const bySubject = new Map<string, typeof assignments>();
    for (const a of assignments) {
      const list = bySubject.get(a.subjectEmployeeId) || [];
      list.push(a);
      bySubject.set(a.subjectEmployeeId, list);
    }

    const empIds = Array.from(bySubject.keys());
    const emps = await prisma.employee.findMany({
      where: { id: { in: empIds } },
      select: { id: true, firstName: true, lastName: true, department: true, reportsToUserId: true },
    });

    const subjects = emps
      .filter((e) => isHr(viewer.role) || e.reportsToUserId === viewer.id)
      .map((e) => {
        const list = bySubject.get(e.id) || [];
        const submitted = list.filter((a) => a.status === 'SUBMITTED');
        const ratings = submitted
          .map((a) => Number((a.response as any)?.overallRating || 0))
          .filter((n) => n >= 1 && n <= 5);
        const avg = ratings.length ? Math.round((ratings.reduce((s, n) => s + n, 0) / ratings.length) * 10) / 10 : null;
        return {
          employeeId: e.id,
          name: nameOf(e),
          department: e.department,
          total: list.length,
          submitted: submitted.length,
          pending: list.filter((a) => a.status === 'PENDING').length,
          avgRating: avg,
          // Detailed free text only after close, or for HR always once submitted
          responses:
            cycle.status === 'CLOSED' || isHr(viewer.role)
              ? submitted.map((a) => ({
                  relationship: a.relationship,
                  overallRating: (a.response as any)?.overallRating,
                  strengths: (a.response as any)?.strengths,
                  improvements: (a.response as any)?.improvements,
                  comments: (a.response as any)?.comments,
                }))
              : undefined,
        };
      });

    return {
      cycle,
      totals: {
        assignments: assignments.length,
        submitted: assignments.filter((a) => a.status === 'SUBMITTED').length,
        pending: assignments.filter((a) => a.status === 'PENDING').length,
        subjects: subjects.length,
      },
      subjects,
    };
  }

  /**
   * Demo pack: kudos, peer feedback, continuous notes, 1:1s with action items, and an open 360 cycle.
   * Safe to re-run — replaces existing feedback demo rows for the tenant.
   */
  static async seedDemo(tenantId: string, actorUserId?: string) {
    const employees = await prisma.employee.findMany({
      where: { tenantId, status: 'ACTIVE' },
      select: { id: true, firstName: true, lastName: true, userId: true },
      orderBy: { firstName: 'asc' },
      take: 6,
    });
    if (employees.length < 2) throw new Error('Need at least 2 active employees to seed feedback demo');

    const fallbackUser = await prisma.user.findFirst({ where: { tenantId }, select: { id: true } });
    const actorId =
      (actorUserId && OBJECT_ID.test(actorUserId) ? actorUserId : null) ||
      employees.find((e) => e.userId)?.userId ||
      fallbackUser?.id;
    if (!actorId) throw new Error('No user found to author demo feedback');

    await prisma.feedback360Assignment.deleteMany({ where: { tenantId } });
    await prisma.feedback360Cycle.deleteMany({ where: { tenantId } });
    await prisma.oneOnOne.deleteMany({ where: { tenantId } });
    await prisma.feedbackItem.deleteMany({ where: { tenantId } });

    const [e0, e1, e2] = [employees[0], employees[1], employees[2] || employees[0]];

    // 1. Continuous feed (Kudos, Peer, Note)
    const feedDefs = [
      {
        kind: 'KUDOS',
        toEmployeeId: e0.id,
        fromUserId: e1.userId || actorId,
        visibility: 'PUBLIC',
        message: 'Huge thanks for unblocking the release pipeline before the client demo.',
        tags: ['Ownership', 'Teamwork'],
      },
      {
        kind: 'PEER',
        toEmployeeId: e1.id,
        fromUserId: actorId,
        visibility: 'MANAGER',
        message: 'Clear PR reviews this sprint — calling out edge cases early saved a full day of QA.',
        tags: ['Quality', 'Communication'],
      },
      {
        kind: 'NOTE',
        toEmployeeId: e2.id,
        fromUserId: actorId,
        visibility: 'PRIVATE',
        message: 'Strong growth on stakeholder updates; next quarter focus on delegating routine triage.',
        tags: ['Coaching'],
      },
      {
        kind: 'KUDOS',
        toEmployeeId: e1.id,
        fromUserId: e0.userId || actorId,
        visibility: 'PUBLIC',
        message: 'Stepped in to help onboard the new hire and documented the setup steps.',
        tags: ['Mentorship'],
      },
    ];
    for (const f of feedDefs) {
      await prisma.feedbackItem.create({ data: { tenantId, ...f } });
    }

    // 2. 1:1 notes with action items
    const nextWeek = new Date();
    nextWeek.setDate(nextWeek.getDate() + 4);
    const lastWeek = new Date();
    lastWeek.setDate(lastWeek.getDate() - 7);

    await prisma.oneOnOne.create({
      data: {
        tenantId,
        employeeId: e1.id,
        managerUserId: actorId,
        scheduledAt: nextWeek,
        status: 'SCHEDULED',
        agenda: 'Q4 priorities, sprint workload, and growth plan for next half.',
        notes: 'Reviewing module ownership and upcoming client milestones.',
        employeeNotes: 'Looking forward to leading the next release.',
        actionItems: [
          { text: 'Share draft rollout checklist by Thursday', owner: 'EMPLOYEE', done: false },
          { text: 'Confirm training budget approval', owner: 'MANAGER', done: true },
        ],
      },
    });

    await prisma.oneOnOne.create({
      data: {
        tenantId,
        employeeId: e0.id,
        managerUserId: actorId,
        scheduledAt: lastWeek,
        status: 'COMPLETED',
        agenda: 'Sprint retrospective and cross-team handoffs.',
        notes: 'Agreed to automate weekly status summary and reduce ad-hoc pings.',
        actionItems: [
          { text: 'Set up weekly status template', owner: 'EMPLOYEE', done: true },
          { text: 'Align with Product on Q1 scope', owner: 'MANAGER', done: true },
        ],
      },
    });

    // 3. 360 Feedback cycle (OPEN) with submitted + pending assignments
    const dueAt = new Date();
    dueAt.setDate(dueAt.getDate() + 14);
    const cycle = await prisma.feedback360Cycle.create({
      data: {
        tenantId,
        name: 'Q4 360 Peer & Manager Feedback (Demo)',
        description: 'Multi-rater peer and manager feedback for Q4.',
        status: 'OPEN',
        dueAt,
        createdByUserId: actorId,
      },
    });

    // Submitted response so Summary has real numbers immediately
    await prisma.feedback360Assignment.create({
      data: {
        tenantId,
        cycleId: cycle.id,
        subjectEmployeeId: e0.id,
        raterUserId: e1.userId || actorId,
        relationship: 'PEER',
        status: 'SUBMITTED',
        submittedAt: new Date(),
        response: {
          overallRating: 4,
          strengths: 'Reliable delivery, calm under pressure, and helpful in code reviews.',
          improvements: 'Share architectural decisions a bit earlier with the wider team.',
          comments: 'Great partner across the last two releases.',
        },
      },
    });

    // Pending response for the current actor so "Pending for you" works immediately
    await prisma.feedback360Assignment.create({
      data: {
        tenantId,
        cycleId: cycle.id,
        subjectEmployeeId: e1.id,
        raterUserId: actorId,
        relationship: 'MANAGER',
        status: 'PENDING',
      },
    });

    return {
      feedItems: feedDefs.length,
      oneOnOnes: 2,
      cycleName: cycle.name,
      assignments: 2,
    };
  }
}
