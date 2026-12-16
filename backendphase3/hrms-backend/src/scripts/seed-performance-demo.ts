/**
 * Demo data for the Performance module (goals / KRAs, templates, review cycles in every stage).
 *
 *   npm run seed:performance-demo            add demo data (skips if it already exists)
 *   npm run seed:performance-demo -- --reset remove the demo data and add it again
 *   npm run seed:performance-demo -- --clean remove the demo data only
 *
 * Everything is created through the real services, so it behaves exactly like live data.
 * Demo employees are tagged (customFields.demo = "performance") so they can be removed again.
 * All demo logins use the password: password123
 */
import bcrypt from 'bcryptjs';
import prisma from '../shared/prisma';
import { PerformanceCycleService } from '../modules/performance/performance-cycle.service';
import { PerformanceService, Viewer } from '../modules/performance/performance.service';
import { PerformanceGoalsService } from '../modules/performance/performance-goals.service';

const DEMO_TAG = 'performance';
const TASK_TAG = '[demo-performance]';
const CYCLE_PAST = 'FY 2025-26 Annual Review (Demo)';
const CYCLE_MID = 'FY 2026-27 Mid-Year Review (Demo)';
const CYCLE_GOALS = 'FY 2026-27 Annual Review (Demo)';
const CYCLE_NAMES = [CYCLE_PAST, CYCLE_MID, CYCLE_GOALS];

type Person = {
  code: string;
  first: string;
  last: string;
  email: string;
  designation: string;
  department: string;
  role: 'MANAGER' | 'EMPLOYEE';
  reportsToEmail: string;
  joined: string;
};

const NEW_PEOPLE: Person[] = [
  { code: 'EMP-101', first: 'Rohan', last: 'Desai', email: 'rohan.desai@hryantra.com', designation: 'Sales Manager', department: 'Sales', role: 'MANAGER', reportsToEmail: 'david.wallace@hryantra.com', joined: '2022-04-04' },
  { code: 'EMP-102', first: 'Aarav', last: 'Mehta', email: 'aarav.mehta@hryantra.com', designation: 'Sales Executive', department: 'Sales', role: 'EMPLOYEE', reportsToEmail: 'rohan.desai@hryantra.com', joined: '2023-06-12' },
  { code: 'EMP-103', first: 'Vikram', last: 'Singh', email: 'vikram.singh@hryantra.com', designation: 'Business Development Executive', department: 'Sales', role: 'EMPLOYEE', reportsToEmail: 'rohan.desai@hryantra.com', joined: '2023-09-01' },
  { code: 'EMP-104', first: 'Sneha', last: 'Joshi', email: 'sneha.joshi@hryantra.com', designation: 'Software Engineer', department: 'Engineering', role: 'EMPLOYEE', reportsToEmail: 'michael.c@hryantra.com', joined: '2023-01-16' },
  { code: 'EMP-105', first: 'Rohit', last: 'Patil', email: 'rohit.patil@hryantra.com', designation: 'QA Engineer', department: 'Engineering', role: 'EMPLOYEE', reportsToEmail: 'michael.c@hryantra.com', joined: '2023-03-20' },
  { code: 'EMP-106', first: 'Ananya', last: 'Kulkarni', email: 'ananya.kulkarni@hryantra.com', designation: 'UX Designer', department: 'Product', role: 'EMPLOYEE', reportsToEmail: 'michael.c@hryantra.com', joined: '2022-11-07' },
];

// Existing demo employees get reporting lines so the review chain works.
const EXISTING_LINES: Record<string, string> = {
  'priya.sharma@hryantra.com': 'michael.c@hryantra.com',
  'michael.c@hryantra.com': 'david.wallace@hryantra.com',
  'sarah.connor@hryantra.com': 'david.wallace@hryantra.com',
};

type GoalDef = { title: string; weight: number; measure?: string; target?: string; progress?: number };

const GOALS: Record<string, GoalDef[]> = {
  Engineering: [
    { title: 'Deliver the payroll integration module', weight: 40, measure: 'Features shipped', target: '12', progress: 70 },
    { title: 'Reduce production bugs by 30%', weight: 30, measure: 'Open P1/P2 bugs', target: '< 10', progress: 55 },
    { title: 'Code review turnaround under 24 hours', weight: 30, measure: 'Average review time', target: '24 hrs', progress: 80 },
  ],
  Product: [
    { title: 'Launch the redesigned onboarding flow', weight: 50, measure: 'Completion rate', target: '85%', progress: 60 },
    { title: 'Run 10 customer interviews and share insights', weight: 30, measure: 'Interviews done', target: '10', progress: 40 },
    { title: 'Maintain design system documentation', weight: 20, measure: 'Components documented', target: '40', progress: 75 },
  ],
  Sales: [
    { title: 'Achieve quarterly sales target of Rs 60 lakh', weight: 50, measure: 'Revenue closed', target: 'Rs 60 lakh', progress: 65 },
    { title: 'Add 25 new qualified leads per month', weight: 30, measure: 'Qualified leads', target: '25 / month', progress: 50 },
    { title: 'Customer retention of key accounts', weight: 20, measure: 'Accounts retained', target: '95%', progress: 90 },
  ],
  Finance: [
    { title: 'Close month-end books within 5 working days', weight: 50, measure: 'Days to close', target: '5', progress: 80 },
    { title: 'Complete GST and TDS filings on time', weight: 50, measure: 'On-time filings', target: '100%', progress: 100 },
  ],
  Managers: [
    { title: 'Deliver the team roadmap for the half-year', weight: 40, measure: 'Milestones met', target: '90%', progress: 60 },
    { title: 'Grow the team: hire and onboard 2 people', weight: 30, measure: 'Hires onboarded', target: '2', progress: 50 },
    { title: 'Run monthly one-on-ones with every report', weight: 30, measure: 'One-on-ones held', target: '100%', progress: 85 },
  ],
};

// Past-cycle outcome per person: [self rating, manager item base, manager overall]
const PAST: Record<string, { self: number; base: number; overall: number; promote?: string }> = {
  'priya.sharma@hryantra.com': { self: 4, base: 5, overall: 5, promote: 'Led the payroll module end to end and mentors two juniors. Ready for the next level.' },
  'sneha.joshi@hryantra.com': { self: 4, base: 4, overall: 4 },
  'rohit.patil@hryantra.com': { self: 3, base: 3, overall: 3 },
  'ananya.kulkarni@hryantra.com': { self: 4, base: 4, overall: 4 },
  'aarav.mehta@hryantra.com': { self: 4, base: 4, overall: 4 },
  'vikram.singh@hryantra.com': { self: 4, base: 2, overall: 2 },
  'rohan.desai@hryantra.com': { self: 4, base: 4, overall: 4 },
  'michael.c@hryantra.com': { self: 4, base: 4, overall: 4 },
  'sarah.connor@hryantra.com': { self: 3, base: 3, overall: 3 },
  'david.wallace@hryantra.com': { self: 4, base: 4, overall: 4 },
};

const clamp = (n: number) => Math.max(1, Math.min(5, n));

async function cleanDemo() {
  const cycles = await prisma.performanceCycle.findMany({ where: { name: { in: CYCLE_NAMES } }, select: { id: true } });
  const cycleIds = cycles.map((c) => c.id);
  if (cycleIds.length) {
    await prisma.task.updateMany({ where: { goalId: { not: null }, description: { startsWith: TASK_TAG } }, data: { goalId: null } });
    await prisma.performanceReview.deleteMany({ where: { cycleId: { in: cycleIds } } });
    await prisma.performanceGoal.deleteMany({ where: { cycleId: { in: cycleIds } } });
    await prisma.performanceGoalSheet.deleteMany({ where: { cycleId: { in: cycleIds } } });
    await prisma.performanceCycle.deleteMany({ where: { id: { in: cycleIds } } });
  }
  await prisma.task.deleteMany({ where: { description: { startsWith: TASK_TAG } } });

  const emails = NEW_PEOPLE.map((p) => p.email);
  const emps = await prisma.employee.findMany({ where: { email: { in: emails } }, select: { id: true } });
  const ids = emps.map((e) => e.id);
  if (ids.length) {
    await prisma.performanceReview.deleteMany({ where: { employeeId: { in: ids } } });
    await prisma.talentAssessment.deleteMany({ where: { employeeId: { in: ids } } });
    await prisma.task.deleteMany({ where: { assignedTo: { in: ids } } });
    await prisma.employee.deleteMany({ where: { id: { in: ids } } });
  }
  await prisma.user.deleteMany({ where: { email: { in: emails } } });
  await prisma.employee.updateMany({ where: { email: { in: Object.keys(EXISTING_LINES) } }, data: { reportsToUserId: null } });
  console.log('Demo performance data removed.');
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--clean')) return cleanDemo();
  if (args.includes('--reset')) await cleanDemo();

  if (await prisma.performanceCycle.findFirst({ where: { name: { in: CYCLE_NAMES } } })) {
    console.log('Demo cycles already exist. Run with --reset to rebuild them.');
    return;
  }

  const priya = await prisma.employee.findFirst({ where: { email: 'priya.sharma@hryantra.com' } });
  const sarah = await prisma.employee.findFirst({ where: { email: 'sarah.connor@hryantra.com' } });
  const michaelUser = await prisma.user.findFirst({ where: { email: 'michael.c@hryantra.com' } });
  if (!priya || !sarah || !priya.tenantId) throw new Error('Run the base seed first (npm run seed): demo employees were not found.');
  const tenantId = priya.tenantId;
  const scope: any = { tenantId, orgUnitId: null, allowedOrgUnitIds: null, scopedEmployeeIds: null, employeeSelfOnly: false, isHqAdmin: true };

  // ── 1. People ──────────────────────────────────────────────────────────
  const password = await bcrypt.hash('password123', 10);
  for (const p of NEW_PEOPLE) {
    const user = await prisma.user.create({
      data: {
        email: p.email,
        password,
        role: p.role,
        displayName: `${p.first} ${p.last}`,
        status: 'ACTIVE',
        tenantId,
        orgUnitId: michaelUser?.orgUnitId || null,
      },
    });
    await prisma.employee.create({
      data: {
        employeeId: p.code,
        firstName: p.first,
        lastName: p.last,
        email: p.email,
        designation: p.designation,
        department: p.department,
        joiningDate: new Date(p.joined),
        status: 'ACTIVE',
        tenantId,
        userId: user.id,
        locationId: priya.locationId,
        orgUnitId: priya.orgUnitId,
        customFields: { demo: DEMO_TAG },
      },
    });
  }

  const allEmps = await prisma.employee.findMany({ where: { tenantId, status: 'ACTIVE', userId: { not: null } } });
  const byEmail = new Map(allEmps.map((e) => [e.email, e]));
  const userRoles = new Map((await prisma.user.findMany({ where: { tenantId }, select: { id: true, role: true } })).map((u) => [u.id, u.role]));

  for (const p of NEW_PEOPLE) {
    const mgr = byEmail.get(p.reportsToEmail);
    await prisma.employee.update({ where: { email: p.email }, data: { reportsToUserId: mgr!.userId! } });
  }
  for (const [email, mgrEmail] of Object.entries(EXISTING_LINES)) {
    await prisma.employee.update({ where: { email }, data: { reportsToUserId: byEmail.get(mgrEmail)!.userId! } });
  }
  const emps = await prisma.employee.findMany({ where: { tenantId, status: 'ACTIVE', userId: { not: null } } });
  const E = new Map(emps.map((e) => [e.email, e]));
  const viewerOf = (email: string): Viewer => {
    const e = E.get(email)!;
    return { id: e.userId!, role: userRoles.get(e.userId!) || 'EMPLOYEE', employeeId: e.id } as Viewer;
  };
  const hr = viewerOf('sarah.connor@hryantra.com');
  const managerEmailOf = (email: string) => {
    const mgrUser = E.get(email)!.reportsToUserId;
    return mgrUser ? emps.find((x) => x.userId === mgrUser)!.email : null;
  };
  const approverOf = (email: string) => {
    const m = managerEmailOf(email);
    return m ? viewerOf(m) : hr;
  };
  const goalKey = (email: string) => {
    const e = E.get(email)!;
    if (email === 'michael.c@hryantra.com' || email === 'rohan.desai@hryantra.com') return 'Managers';
    return GOALS[e.department] ? e.department : 'Engineering';
  };

  // ── 2. Tasks (for task scores and goal links) ──────────────────────────
  const taskDefs = (period: 'past' | 'now') => {
    const base = period === 'past' ? new Date('2025-06-01') : new Date('2026-06-01');
    return [
      { title: 'Prepare weekly status report', pct: 100, offsetDays: 20 },
      { title: 'Resolve customer escalations', pct: 100, offsetDays: 60 },
      { title: 'Complete quarterly documentation update', pct: 100, offsetDays: 120 },
      { title: 'Plan next sprint backlog', pct: period === 'past' ? 100 : 60, offsetDays: 160 },
    ].map((t) => ({ ...t, base }));
  };
  const taskIdsByEmp = new Map<string, string[]>();
  for (const e of emps) {
    if (e.email === 'sarah.connor@hryantra.com' || e.email === 'david.wallace@hryantra.com') continue;
    const ids: string[] = [];
    for (const period of ['past', 'now'] as const) {
      for (const t of taskDefs(period)) {
        const created = new Date(t.base.getTime() + (t.offsetDays - 15) * 86400000);
        const due = new Date(t.base.getTime() + t.offsetDays * 86400000);
        const done = t.pct === 100;
        const task = await prisma.task.create({
          data: {
            title: t.title,
            description: `${TASK_TAG} ${period === 'past' ? 'FY 2025-26' : 'FY 2026-27'} task`,
            assignedTo: e.id,
            assigneeIds: [e.id],
            assignedBy: e.reportsToUserId || undefined,
            dueDate: due,
            status: done ? 'DONE' : 'IN_PROGRESS',
            priority: 'MEDIUM',
            workDonePercent: t.pct,
            completedAt: done ? new Date(due.getTime() - 2 * 86400000) : null,
            tenantId,
            createdAt: created,
          },
        });
        if (period === 'now') ids.push(task.id);
      }
    }
    taskIdsByEmp.set(e.email, ids);
  }

  // ── helpers over the real services ────────────────────────────────────
  const addGoals = async (cycleId: string, email: string, withTasks: boolean) => {
    const owner = viewerOf(email);
    const sheet: any = await PerformanceGoalsService.getSheet(scope, owner, cycleId, E.get(email)!.id);
    const defs = GOALS[goalKey(email)];
    const created: any[] = [];
    for (const g of defs) {
      created.push(await PerformanceGoalsService.addGoal(scope, owner, sheet.sheet.id, { title: g.title, weight: g.weight, measure: g.measure, target: g.target }));
    }
    if (withTasks && taskIdsByEmp.get(email)?.length) {
      const taskIds = taskIdsByEmp.get(email)!;
      await PerformanceGoalsService.setGoalTasks(scope, owner, created[0].id, taskIds.slice(0, 4).filter((_, i) => i < 2));
    }
    // Manual progress on goals that have no linked tasks
    for (let i = 0; i < created.length; i++) {
      await prisma.performanceGoal.update({ where: { id: created[i].id }, data: { progress: defs[i].progress ?? 0 } });
    }
    return { sheetId: sheet.sheet.id as string, owner };
  };
  const submitAndApprove = async (cycleId: string, email: string, withTasks = true) => {
    const { sheetId, owner } = await addGoals(cycleId, email, withTasks);
    await PerformanceGoalsService.submitSheet(scope, owner, sheetId);
    await PerformanceGoalsService.approveSheet(scope, approverOf(email), sheetId);
  };

  const reviewsOf = async (cycleId: string) => {
    const list: any[] = await PerformanceService.getAll(scope, { cycleId }, hr);
    const map = new Map<string, any>();
    for (const r of list) {
      const email = emps.find((e) => e.id === r.employeeId)?.email;
      if (email) map.set(email, r);
    }
    return map;
  };

  const selfText = (r: number) =>
    r >= 5
      ? 'I delivered everything I committed to and took on extra responsibilities, including mentoring teammates and unblocking other teams.'
      : 'I met my main goals this period, collaborated well with the team and kept my work on schedule. I want to improve my planning further.';
  const mgrText = (r: number) =>
    r >= 5
      ? 'Outstanding year. Consistently exceeded targets, owned the delivery end to end and raised the bar for the whole team.'
      : r <= 2
        ? 'Below expectations this period: several targets were missed and deadlines slipped. A clear improvement plan has been agreed.'
        : 'Solid and dependable performance. Met expectations on goals and showed good teamwork; growth areas are discussed in detail.';

  const doSelf = async (r: any, email: string, rating: number) => {
    const items = (r.items || []).map((i: any) => ({ refId: i.refId, rating: clamp(rating - (i.kind === 'VALUE' ? 0 : 0)), comment: '' }));
    await PerformanceService.submitSelfReview(scope, r.id, { rating, comments: selfText(rating), items }, viewerOf(email));
  };
  const doManager = async (r: any, email: string, base: number, overall: number, promote?: string) => {
    const mgr = approverOf(email);
    const items = (r.items || []).map((i: any, idx: number) => {
      const rating = clamp(base + (idx % 4 === 3 && base < 5 && base > 2 ? -1 : 0));
      return { refId: i.refId, rating, comment: rating === 5 ? 'Exceeded the target comfortably this period' : rating === 1 ? 'Did not meet the basic expectation' : '' };
    });
    await PerformanceService.submitManagerReview(
      scope,
      r.id,
      { rating: overall, feedback: mgrText(overall), items, recommendPromotion: !!promote, promotionComment: promote },
      mgr
    );
  };
  const doReviewer = async (r: any, rating: number) => {
    const rev = r.reviewerUserId ? emps.find((x) => x.userId === r.reviewerUserId) : null;
    await PerformanceService.submitReviewerReview(
      scope,
      r.id,
      { rating, comments: 'Reviewed the goals and the manager feedback. I agree with this assessment and the supporting examples.' },
      rev ? viewerOf(rev.email) : hr
    );
  };

  // ── 3. Past cycle: fully reviewed and published ───────────────────────
  console.log('Creating past cycle...');
  const past: any = await PerformanceCycleService.create(scope, hr.id, {
    name: CYCLE_PAST, cycleType: 'annual', periodStart: '2025-04-01', periodEnd: '2026-03-31', eligibilityCutoff: '2026-03-31',
    selfReviewDue: '2026-04-10', managerReviewDue: '2026-04-25', goalsEnabled: true, goalSettingDue: '2025-05-15', requireReviewer: false,
  });
  await PerformanceCycleService.openGoalSetting(scope, past.id);
  for (const e of emps) {
    if (e.email === 'sarah.connor@hryantra.com' || e.email === 'david.wallace@hryantra.com') continue;
    await submitAndApprove(past.id, e.email, false);
  }
  await PerformanceCycleService.start(scope, past.id);
  const pastReviews = await reviewsOf(past.id);
  for (const [email, plan] of Object.entries(PAST)) {
    const r = pastReviews.get(email);
    if (!r) continue;
    await doSelf(r, email, plan.self);
    await doManager(r, email, plan.base, plan.overall, plan.promote);
  }
  const sneha = pastReviews.get('sneha.joshi@hryantra.com');
  if (sneha) await PerformanceService.calibrate(scope, sneha.id, { rating: 3, reason: 'Calibrated to align with the Engineering peer group distribution.' }, hr);
  await PerformanceCycleService.publish(scope, past.id);
  const afterPublish = await reviewsOf(past.id);
  const agree = afterPublish.get('priya.sharma@hryantra.com');
  if (agree) await PerformanceService.acknowledge(scope, agree.id, { response: 'AGREE', comment: 'Thank you, happy with the feedback.' }, viewerOf('priya.sharma@hryantra.com'));
  const disagree = afterPublish.get('vikram.singh@hryantra.com');
  if (disagree) {
    await PerformanceService.acknowledge(scope, disagree.id, { response: 'DISAGREE', comment: 'I closed two large deals late in the year that are not reflected here. I would like to discuss.' }, viewerOf('vikram.singh@hryantra.com'));
  }

  // ── 4. Mid-year cycle: reviews at every stage ─────────────────────────
  console.log('Creating mid-year cycle...');
  const mid: any = await PerformanceCycleService.create(scope, hr.id, {
    name: CYCLE_MID, cycleType: 'half_yearly', periodStart: '2026-04-01', periodEnd: '2026-09-30', eligibilityCutoff: '2026-09-30',
    selfReviewDue: '2026-12-10', managerReviewDue: '2026-12-20', reviewerDue: '2026-12-28', requireReviewer: true,
    goalsEnabled: true, goalSettingDue: '2026-05-15',
  });
  await PerformanceCycleService.openGoalSetting(scope, mid.id);
  for (const e of emps) {
    if (e.email === 'sarah.connor@hryantra.com' || e.email === 'david.wallace@hryantra.com') continue; // no goals: shows the warning
    await submitAndApprove(mid.id, e.email, true);
  }
  console.log('Start mid-year:', JSON.stringify(await PerformanceCycleService.start(scope, mid.id)));
  const midReviews = await reviewsOf(mid.id);
  const step = async (email: string, upTo: 'self' | 'manager' | 'reviewer', self: number, base: number, overall: number) => {
    const r = midReviews.get(email);
    if (!r) return;
    await doSelf(r, email, self);
    if (upTo === 'self') return;
    await doManager(r, email, base, overall);
    if (upTo === 'manager') return;
    const fresh = (await reviewsOf(mid.id)).get(email);
    await doReviewer(fresh, overall);
  };
  await step('sneha.joshi@hryantra.com', 'self', 4, 0, 0); // waiting for manager
  await step('rohan.desai@hryantra.com', 'self', 4, 0, 0); // manager waiting on CFO
  await step('rohit.patil@hryantra.com', 'manager', 3, 3, 3); // waiting for reviewing manager
  await step('aarav.mehta@hryantra.com', 'manager', 4, 4, 4); // waiting for reviewing manager
  await step('ananya.kulkarni@hryantra.com', 'reviewer', 4, 4, 4); // ready for HR to calibrate / publish
  await step('vikram.singh@hryantra.com', 'reviewer', 4, 2, 2); // ready, low rating
  // Priya, Michael, Sarah and David have not started their self review

  // ── 5. Annual cycle in goal setting: sheets in different states ───────
  console.log('Creating goal-setting cycle...');
  const goals: any = await PerformanceCycleService.create(scope, hr.id, {
    name: CYCLE_GOALS, cycleType: 'annual', periodStart: '2026-04-01', periodEnd: '2027-03-31', eligibilityCutoff: '2027-03-31',
    selfReviewDue: '2027-04-10', managerReviewDue: '2027-04-25', goalsEnabled: true, goalSettingDue: '2026-12-15', requireReviewer: false,
  });
  await PerformanceCycleService.openGoalSetting(scope, goals.id);
  await submitAndApprove(goals.id, 'priya.sharma@hryantra.com', false); // approved
  await submitAndApprove(goals.id, 'vikram.singh@hryantra.com', false); // approved
  for (const email of ['sneha.joshi@hryantra.com', 'aarav.mehta@hryantra.com']) {
    const { sheetId, owner } = await addGoals(goals.id, email, false);
    await PerformanceGoalsService.submitSheet(scope, owner, sheetId); // waiting for manager approval
  }
  {
    const { sheetId, owner } = await addGoals(goals.id, 'ananya.kulkarni@hryantra.com', false);
    await PerformanceGoalsService.submitSheet(scope, owner, sheetId);
    await PerformanceGoalsService.requestChanges(scope, approverOf('ananya.kulkarni@hryantra.com'), sheetId, 'Please add a measurable target to the interviews goal and re-balance the weights.');
  }
  {
    // Draft with weights that do not total 100 yet
    const owner = viewerOf('rohit.patil@hryantra.com');
    const sheet: any = await PerformanceGoalsService.getSheet(scope, owner, goals.id, E.get('rohit.patil@hryantra.com')!.id);
    await PerformanceGoalsService.addGoal(scope, owner, sheet.sheet.id, { title: 'Automate regression test suite', weight: 50, measure: 'Coverage', target: '80%' });
    await PerformanceGoalsService.addGoal(scope, owner, sheet.sheet.id, { title: 'Reduce escaped defects', weight: 20 });
  }
  // Everyone else has not started

  console.log('\nDemo data ready.');
  console.log('Cycles: Past (published), Mid-Year (in progress, all stages), Annual (goal setting).');
  console.log('Logins (password for all: password123):');
  console.log('  HR:        sarah.connor@hryantra.com');
  console.log('  Manager:   michael.c@hryantra.com  (Engineering/Product team)');
  console.log('  Manager:   rohan.desai@hryantra.com  (Sales team)');
  console.log('  Reviewer:  david.wallace@hryantra.com  (CFO, reviews the managers)');
  console.log('  Employees: priya.sharma, sneha.joshi, rohit.patil, ananya.kulkarni, aarav.mehta, vikram.singh @hryantra.com');
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error('FAILED', e);
    process.exit(1);
  });
