import prisma from '../../shared/prisma';

type MonthBucket = { key: string; label: string; start: Date; end: Date };

function monthBuckets(months: number): MonthBucket[] {
  const now = new Date();
  const buckets: MonthBucket[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 0, 23, 59, 59, 999);
    const key = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}`;
    const label = start.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
    buckets.push({ key, label, start, end });
  }
  return buckets;
}

function annualCtc(comp: { anchorType: string; anchorValue: number } | null | undefined): number {
  if (!comp) return 0;
  if (comp.anchorType === 'ANNUAL_CTC') return Number(comp.anchorValue) || 0;
  return (Number(comp.anchorValue) || 0) * 12;
}

function empName(e: { firstName?: string; lastName?: string; employeeId?: string }) {
  return `${e.firstName || ''} ${e.lastName || ''}`.trim() || e.employeeId || 'Employee';
}

function ageYears(dob: Date | null | undefined): number | null {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age -= 1;
  return age;
}

function tenureYears(joining: Date): number {
  const ms = Date.now() - new Date(joining).getTime();
  return Math.max(0, ms / (365.25 * 24 * 60 * 60 * 1000));
}

function ageBand(age: number | null): string {
  if (age == null) return 'Unknown';
  if (age < 25) return '<25';
  if (age < 35) return '25–34';
  if (age < 45) return '35–44';
  if (age < 55) return '45–54';
  return '55+';
}

function tenureBand(years: number): string {
  if (years < 1) return '<1 yr';
  if (years < 3) return '1–3 yrs';
  if (years < 5) return '3–5 yrs';
  if (years < 10) return '5–10 yrs';
  return '10+ yrs';
}

export class AnalyticsService {
  /**
   * People analytics: attrition, headcount, cost, diversity — with monthly trends + filters.
   */
  static async getPeopleDashboard(
    tenantId: string,
    opts: { department?: string; months?: number } = {}
  ) {
    const months = Math.min(24, Math.max(3, Number(opts.months) || 12));
    const department = (opts.department || '').trim();
    const buckets = monthBuckets(months);
    const rangeStart = buckets[0].start;

    const empWhere: any = { tenantId };
    if (department && department !== 'All') empWhere.department = department;

    const [employees, separations, headcountSnapshot] = await Promise.all([
      prisma.employee.findMany({
        where: empWhere,
        include: { compensation: true },
      }),
      prisma.separationRequest.findMany({
        where: {
          tenantId,
          status: { in: ['COMPLETED', 'ACCEPTED', 'IN_NOTICE', 'CLEARANCE_PENDING'] },
          OR: [
            { completedAt: { gte: rangeStart } },
            { approvedLWD: { gte: rangeStart } },
            { requestedLWD: { gte: rangeStart } },
          ],
          ...(department && department !== 'All'
            ? { employee: { department } }
            : {}),
        },
        include: {
          employee: { select: { id: true, firstName: true, lastName: true, department: true, gender: true } },
        },
      }),
      prisma.headcountPlan.findMany({
        where: { tenantId, isActive: true },
        orderBy: { department: 'asc' },
      }),
    ]);

    const active = employees.filter((e) => e.status === 'ACTIVE' || e.status === 'ON_LEAVE');
    const exited = employees.filter((e) => e.status === 'TERMINATED' || e.status === 'INACTIVE');

    // ── Attrition ──
    const exitsInRange = separations.filter((s) => {
      const when = s.completedAt || s.approvedLWD || s.requestedLWD;
      return when && when >= rangeStart;
    });

    const attritionTrend = buckets.map((b) => {
      const exits = exitsInRange.filter((s) => {
        const when = new Date(s.completedAt || s.approvedLWD || s.requestedLWD!);
        return when >= b.start && when <= b.end;
      }).length;
      const joins = employees.filter((e) => {
        const j = new Date(e.joiningDate);
        return j >= b.start && j <= b.end;
      }).length;
      // Approximate opening headcount = current active - joins in/after month + exits in/after month
      const joinsAfterStart = employees.filter((e) => new Date(e.joiningDate) >= b.start).length;
      const exitsAfterStart = exitsInRange.filter((s) => {
        const when = new Date(s.completedAt || s.approvedLWD || s.requestedLWD!);
        return when >= b.start;
      }).length;
      const opening = Math.max(1, active.length - joinsAfterStart + exitsAfterStart);
      const rate = Math.round((exits / opening) * 1000) / 10;
      return { month: b.key, label: b.label, exits, joins, rate, openingHeadcount: opening };
    });

    const attritionByDept: Record<string, number> = {};
    const attritionByReason: Record<string, number> = {};
    for (const s of exitsInRange) {
      const dept = s.employee?.department || 'General';
      attritionByDept[dept] = (attritionByDept[dept] || 0) + 1;
      const reason = (s.exitType || 'OTHER').replace(/_/g, ' ');
      attritionByReason[reason] = (attritionByReason[reason] || 0) + 1;
    }

    const avgOpening =
      attritionTrend.reduce((s, t) => s + t.openingHeadcount, 0) / Math.max(1, attritionTrend.length);
    const totalExits = exitsInRange.length;
    const attritionRate = Math.round((totalExits / Math.max(1, avgOpening)) * 1000) / 10;

    // ── Headcount ──
    const headcountTrend = buckets.map((b) => {
      const joins = employees.filter((e) => {
        const j = new Date(e.joiningDate);
        return j >= b.start && j <= b.end;
      }).length;
      const exits = exitsInRange.filter((s) => {
        const when = new Date(s.completedAt || s.approvedLWD || s.requestedLWD!);
        return when >= b.start && when <= b.end;
      }).length;
      const joinsAfterEnd = employees.filter((e) => new Date(e.joiningDate) > b.end).length;
      const exitsAfterEnd = exitsInRange.filter((s) => {
        const when = new Date(s.completedAt || s.approvedLWD || s.requestedLWD!);
        return when > b.end;
      }).length;
      const headcount = Math.max(0, active.length - joinsAfterEnd + exitsAfterEnd);
      return { month: b.key, label: b.label, headcount, joins, exits };
    });

    const byDepartment: Record<string, number> = {};
    for (const e of active) {
      const d = e.department || 'General';
      byDepartment[d] = (byDepartment[d] || 0) + 1;
    }

    const planByDept: Record<string, number> = {};
    for (const p of headcountSnapshot) {
      if (department && department !== 'All' && p.department !== department) continue;
      planByDept[p.department] = p.approvedHeadcount;
    }

    const headcountByDept = Object.keys({ ...byDepartment, ...planByDept })
      .sort()
      .map((dept) => ({
        department: dept,
        actual: byDepartment[dept] || 0,
        approved: planByDept[dept] ?? null,
        variance: planByDept[dept] != null ? planByDept[dept] - (byDepartment[dept] || 0) : null,
      }));

    // ── Cost ──
    let totalAnnualCtc = 0;
    let withComp = 0;
    const costByDept: Record<string, { headcount: number; annualCtc: number }> = {};
    for (const e of active) {
      const ctc = annualCtc(e.compensation);
      if (ctc > 0) withComp += 1;
      const use = ctc > 0 ? ctc : 600000; // fallback average when missing
      totalAnnualCtc += use;
      const d = e.department || 'General';
      if (!costByDept[d]) costByDept[d] = { headcount: 0, annualCtc: 0 };
      costByDept[d].headcount += 1;
      costByDept[d].annualCtc += use;
    }

    const costTrend = buckets.map((b, idx) => {
      // Scale current payroll by headcount trend ratio for a lightweight trend
      const hc = headcountTrend[idx]?.headcount || active.length;
      const ratio = active.length > 0 ? hc / active.length : 1;
      const annual = Math.round(totalAnnualCtc * ratio);
      return {
        month: b.key,
        label: b.label,
        annualCtc: annual,
        monthlyBurn: Math.round(annual / 12),
      };
    });

    const budgetedCtc = headcountSnapshot
      .filter((p) => !department || department === 'All' || p.department === department)
      .reduce((s, p) => s + (p.budgetedCtcCap || 0), 0);

    // ── Diversity ──
    const genderCounts: Record<string, number> = { MALE: 0, FEMALE: 0, OTHER: 0, UNKNOWN: 0 };
    const ageBands: Record<string, number> = {
      '<25': 0,
      '25–34': 0,
      '35–44': 0,
      '45–54': 0,
      '55+': 0,
      Unknown: 0,
    };
    const tenureBands: Record<string, number> = {
      '<1 yr': 0,
      '1–3 yrs': 0,
      '3–5 yrs': 0,
      '5–10 yrs': 0,
      '10+ yrs': 0,
    };

    for (const e of active) {
      const g = (e.gender || 'UNKNOWN').toUpperCase();
      if (g === 'MALE' || g === 'FEMALE' || g === 'OTHER') genderCounts[g] += 1;
      else genderCounts.UNKNOWN += 1;
      ageBands[ageBand(ageYears(e.dateOfBirth))] += 1;
      tenureBands[tenureBand(tenureYears(e.joiningDate))] += 1;
    }

    const departments = Array.from(
      new Set(employees.map((e) => e.department || 'General').filter(Boolean))
    ).sort();

    return {
      filters: {
        department: department || 'All',
        months,
        departments: ['All', ...departments],
      },
      generatedAt: new Date().toISOString(),
      attrition: {
        ratePercent: attritionRate,
        exits: totalExits,
        joins: employees.filter((e) => new Date(e.joiningDate) >= rangeStart).length,
        avgOpeningHeadcount: Math.round(avgOpening),
        trend: attritionTrend,
        byDepartment: Object.entries(attritionByDept)
          .map(([name, value]) => ({ name, value }))
          .sort((a, b) => b.value - a.value),
        byReason: Object.entries(attritionByReason)
          .map(([name, value]) => ({ name, value }))
          .sort((a, b) => b.value - a.value),
        recentExits: exitsInRange
          .slice()
          .sort((a, b) => {
            const da = new Date(a.completedAt || a.approvedLWD || a.requestedLWD!).getTime();
            const db = new Date(b.completedAt || b.approvedLWD || b.requestedLWD!).getTime();
            return db - da;
          })
          .slice(0, 8)
          .map((s) => ({
            id: s.id,
            name: empName(s.employee || {}),
            department: s.employee?.department || '—',
            exitType: s.exitType,
            date: s.completedAt || s.approvedLWD || s.requestedLWD,
          })),
      },
      headcount: {
        active: active.length,
        onLeave: employees.filter((e) => e.status === 'ON_LEAVE').length,
        inactive: exited.length,
        trend: headcountTrend,
        byDepartment: headcountByDept,
      },
      cost: {
        totalAnnualCtc: Math.round(totalAnnualCtc),
        monthlyBurn: Math.round(totalAnnualCtc / 12),
        avgCtc: active.length ? Math.round(totalAnnualCtc / active.length) : 0,
        employeesWithCompensation: withComp,
        budgetedCtcCap: budgetedCtc || null,
        budgetUtilizationPercent:
          budgetedCtc > 0 ? Math.round((totalAnnualCtc / budgetedCtc) * 100) : null,
        trend: costTrend,
        byDepartment: Object.entries(costByDept)
          .map(([department, v]) => ({
            department,
            headcount: v.headcount,
            annualCtc: Math.round(v.annualCtc),
            avgCtc: v.headcount ? Math.round(v.annualCtc / v.headcount) : 0,
          }))
          .sort((a, b) => b.annualCtc - a.annualCtc),
      },
      diversity: {
        gender: Object.entries(genderCounts).map(([name, value]) => ({ name, value })),
        ageBands: Object.entries(ageBands).map(([name, value]) => ({ name, value })),
        tenureBands: Object.entries(tenureBands).map(([name, value]) => ({ name, value })),
        femalePercent:
          active.length > 0
            ? Math.round((genderCounts.FEMALE / active.length) * 1000) / 10
            : 0,
        genderKnownPercent:
          active.length > 0
            ? Math.round(((active.length - genderCounts.UNKNOWN) / active.length) * 1000) / 10
            : 0,
      },
    };
  }

  /**
   * Lightweight home pulse for My Day / Manager dashboards.
   */
  static async getHomePulse(tenantId: string, viewer: { id: string; role: string }) {
    const today = new Date();
    const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const todayEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
    const in30 = new Date(todayStart);
    in30.setDate(in30.getDate() + 30);
    const in7 = new Date(todayStart);
    in7.setDate(in7.getDate() + 7);

    const me = await prisma.employee.findFirst({
      where: { tenantId, userId: viewer.id },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        department: true,
        userId: true,
        employeeId: true,
      },
    });

    const leaveEmployeeScope = { employee: { tenantId } };

    const [holidays, leavesToday, upcomingLeaves, celebrations, pendingApprovals, myTasks, teamEmployees] =
      await Promise.all([
        prisma.holiday.findMany({
          where: {
            OR: [{ tenantId }, { tenantId: null }],
            isActive: true,
            date: { gte: todayStart, lte: in30 },
          },
          orderBy: { date: 'asc' },
          take: 8,
        }),
        prisma.leave.findMany({
          where: {
            ...leaveEmployeeScope,
            status: 'APPROVED',
            startDate: { lte: todayEnd },
            endDate: { gte: todayStart },
          },
          include: {
            employee: {
              select: { id: true, firstName: true, lastName: true, department: true, designation: true },
            },
          },
          take: 40,
        }),
        prisma.leave.findMany({
          where: {
            ...leaveEmployeeScope,
            status: 'APPROVED',
            startDate: { gt: todayEnd, lte: in7 },
          },
          include: {
            employee: {
              select: { id: true, firstName: true, lastName: true, department: true },
            },
          },
          take: 20,
        }),
        prisma.employee.findMany({
          where: { tenantId, status: { in: ['ACTIVE', 'ON_LEAVE'] }, dateOfBirth: { not: null } },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            department: true,
            dateOfBirth: true,
            reportsToUserId: true,
            userId: true,
          },
        }),
        prisma.leave.count({
          where: {
            ...leaveEmployeeScope,
            status: 'PENDING',
          },
        }),
        me
          ? prisma.task.findMany({
              where: {
                OR: [{ tenantId }, { tenantId: null }],
                assignedTo: me.id,
                status: { not: 'DONE' },
              },
              orderBy: { dueDate: 'asc' },
              take: 8,
            })
          : Promise.resolve([]),
        viewer.role === 'MANAGER' || viewer.role === 'ADMIN' || viewer.role === 'HR'
          ? prisma.employee.findMany({
              where: {
                tenantId,
                status: { in: ['ACTIVE', 'ON_LEAVE'] },
                ...(viewer.role === 'MANAGER' ? { reportsToUserId: viewer.id } : {}),
              },
              select: {
                id: true,
                firstName: true,
                lastName: true,
                department: true,
                designation: true,
                status: true,
                reportsToUserId: true,
              },
              take: 80,
            })
          : Promise.resolve([]),
      ]);

    const birthdayWindowDays = 14;
    const birthdays = celebrations
      .map((e) => {
        const dob = e.dateOfBirth!;
        const next = new Date(today.getFullYear(), dob.getMonth(), dob.getDate());
        if (next < todayStart) next.setFullYear(today.getFullYear() + 1);
        const daysUntil = Math.round((next.getTime() - todayStart.getTime()) / 86400000);
        return {
          id: e.id,
          name: empName(e),
          department: e.department,
          date: next.toISOString().slice(0, 10),
          daysUntil,
          isToday: daysUntil === 0,
          reportsToUserId: e.reportsToUserId,
        };
      })
      .filter((b) => b.daysUntil <= birthdayWindowDays)
      .sort((a, b) => a.daysUntil - b.daysUntil)
      .slice(0, 10);

    const onLeaveToday = leavesToday.map((l) => ({
      id: l.id,
      employeeId: l.employeeId,
      name: empName(l.employee || {}),
      department: l.employee?.department || '—',
      designation: l.employee?.designation || '—',
      type: l.type || 'Leave',
      startDate: l.startDate,
      endDate: l.endDate,
    }));

    const teamIds = new Set(teamEmployees.map((e) => e.id));
    const teamOnLeave = onLeaveToday.filter((l) => teamIds.has(l.employeeId));
    const teamBirthdays =
      viewer.role === 'MANAGER'
        ? birthdays.filter((b) => b.reportsToUserId === viewer.id || teamIds.has(b.id))
        : birthdays;

    // Presence for team: not on leave = assumed present (lightweight; live punch is on Attendance)
    const teamPresence = teamEmployees.map((e) => {
      const onLeave = teamOnLeave.some((l) => l.employeeId === e.id);
      return {
        id: e.id,
        name: empName(e),
        department: e.department,
        designation: e.designation,
        status: onLeave ? 'ON_LEAVE' : e.status === 'ON_LEAVE' ? 'ON_LEAVE' : 'PRESENT',
      };
    });

    return {
      me: me
        ? { id: me.id, name: empName(me), department: me.department, employeeId: me.employeeId }
        : null,
      holidays: holidays.map((h) => ({
        id: h.id,
        name: h.name,
        date: h.date,
        type: (h as any).type || 'PUBLIC',
      })),
      onLeaveToday,
      upcomingLeaves: upcomingLeaves.map((l) => ({
        id: l.id,
        name: empName(l.employee || {}),
        department: l.employee?.department || '—',
        startDate: l.startDate,
        endDate: l.endDate,
      })),
      myTasks: myTasks.map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        dueDate: t.dueDate,
        priority: t.priority || 'MEDIUM',
      })),
      pendingApprovalsCount: pendingApprovals,
      birthdays: teamBirthdays.length ? teamBirthdays : birthdays.slice(0, 8),
      teamPresence,
      teamSize: teamEmployees.length,
      teamOnLeaveCount: teamOnLeave.length,
      teamPresentCount: Math.max(0, teamEmployees.length - teamOnLeave.length),
    };
  }
}
