import express, { Request, Response } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import authRoutes from './modules/auth/auth.routes';
import employeeRoutes from './modules/employees/employee.routes';
import attendanceRoutes from './modules/attendance/attendance.routes';
import leaveRoutes from './modules/leave/leave.routes';
import taskRoutes from './modules/tasks/task.routes';
import projectRoutes from './modules/projects/project.routes';
import holidayRoutes from './modules/holiday/holiday.routes';
import assetRoutes from './modules/assets/asset.routes';
import documentRoutes from './modules/documents/document.routes';
import performanceRoutes from './modules/performance/performance.routes';
import onboardingRoutes from './modules/onboarding/onboarding.routes';
import userRoutes from './modules/users/user.routes';
import locationRoutes from './modules/locations/location.routes';
import orgUnitRoutes from './modules/org-units/org-unit.routes';
import approvalRoutes from './modules/approvals/approval.routes';
import platformRoutes from './modules/platform/platform.routes';
import policyRoutes from './modules/policies/policy.routes';
import separationRoutes from './modules/separation/separation.routes';
import compensationRoutes from './modules/compensation/compensation.routes';
import fieldVisitRoutes from './modules/field-visits/field-visit.routes';
import masterDataRoutes from './modules/master-data/master-data.routes';
import customFieldRoutes from './modules/employees/custom-field.routes';
import templateRoutes from './modules/templates/template.routes';
import complianceRoutes from './modules/compliance/compliance.routes';
import trainingRoutes from './modules/training/training.routes';
import compensationPlanningRoutes from './modules/compensation/planning/compensation-planning.routes';
import talentSuccessionRoutes from './modules/performance/succession/talent-succession.routes';
import workforcePlanningRoutes from './modules/onboarding/workforce/workforce-planning.routes';
import feedbackRoutes from './modules/feedback/feedback.routes';
import timesheetRoutes from './modules/timesheets/timesheet.routes';
import notificationRoutes from './modules/notifications/notification.routes';
import letterRoutes from './modules/letters/letter.routes';
import analyticsRoutes from './modules/analytics/analytics.routes';
import payrollRoutes from './modules/payroll/payroll.routes';
import demoDataRoutes from './modules/demo-data/demo-data.routes';
import tutorialRoutes from './modules/tutorial/tutorial.routes';
import { AttendanceService } from './modules/attendance/attendance.service';
import prisma from './shared/prisma';
import { logger } from './shared/logger';
import { tenantContextMiddleware } from './shared/middleware/tenant-context';

dotenv.config();

/** Build the HRMS Express app (no listen). Safe to mount inside Phase 2. */
export function createHrmsApp() {
  const app = express();

  app.use(cors());
  app.use((req: Request, res: Response, next) => {
    const r = req as any;
    if (r._body || r.readable === false || r.readableEnded) {
      return next();
    }
    return express.json()(req, res, next);
  });
  // Prefer package-local uploads when mounted in-process (cwd may be backendphase2).
  app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));
  app.use(tenantContextMiddleware);

  app.use((req: Request, res: Response, next) => {
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const start = Date.now();
    const actorId = (req as any).user?.id;

    logger.info('http.request.started', {
      requestId,
      method: req.method,
      path: req.originalUrl,
      actorId,
    });

    res.on('finish', () => {
      logger.info('http.request.completed', {
        requestId,
        method: req.method,
        path: req.originalUrl,
        statusCode: res.statusCode,
        durationMs: Date.now() - start,
        actorId: (req as any).user?.id,
      });
    });

    next();
  });

  app.get('/health', (req: Request, res: Response) => {
    res.status(200).json({ status: 'OK', message: 'HRMS Backend is running' });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/employees', employeeRoutes);
  app.use('/api/attendance', attendanceRoutes);
  app.use('/api/leaves', leaveRoutes);
  app.use('/api/tasks', taskRoutes);
  app.use('/api/projects', projectRoutes);
  app.use('/api/holidays', holidayRoutes);
  app.use('/api/assets', assetRoutes);
  app.use('/api/documents', documentRoutes);
  app.use('/api/performance', performanceRoutes);
  app.use('/api/onboarding', onboardingRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/locations', locationRoutes);
  app.use('/api/org-units', orgUnitRoutes);
  app.use('/api/approvals', approvalRoutes);
  app.use('/api/platform', platformRoutes);
  app.use('/api/policies', policyRoutes);
  app.use('/api/separation', separationRoutes);
  app.use('/api/compensation', compensationRoutes);
  app.use('/api/field-visits', fieldVisitRoutes);
  app.use('/api/master-data', masterDataRoutes);
  app.use('/api/custom-fields', customFieldRoutes);
  app.use('/api/templates', templateRoutes);
  app.use('/api/compliance', complianceRoutes);
  app.use('/api/training', trainingRoutes);
  app.use('/api/compensation/planning', compensationPlanningRoutes);
  app.use('/api/performance/succession', talentSuccessionRoutes);
  app.use('/api/workforce', workforcePlanningRoutes);
  app.use('/api/feedback', feedbackRoutes);
  app.use('/api/timesheets', timesheetRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/letters', letterRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/payroll', payrollRoutes);
  app.use('/api/demo-data', demoDataRoutes);
  app.use('/api/tutorial', tutorialRoutes);

  // Terminate unmatched HRMS routes here so Express 5 never leaks a consumed
  // request stream back to Phase 2's Express 4 body parser ("stream is not readable").
  app.use((_req: Request, res: Response) => {
    res.status(404).json({ success: false, message: 'HRMS route not found' });
  });

  return app;
}

let schedulerStarted = false;

/** Daily attendance closure — start once (standalone or when Phase 2 mounts inline). */
export function startAttendanceScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;
  const CLOSURE_INTERVAL_MS = 15 * 60 * 1000;
  setInterval(async () => {
    try {
      const tenants = await prisma.tenant.findMany({ select: { id: true } });
      for (const t of tenants) {
        await AttendanceService.runDailyAttendanceClosure(t.id).catch((err) => {
          logger.error('scheduler.attendance_closure.failed', { tenantId: t.id, error: err?.message });
        });
      }
    } catch (err: any) {
      logger.error('scheduler.attendance_closure.fatal', { error: err?.message });
    }
  }, CLOSURE_INTERVAL_MS);
}

const app = createHrmsApp();
export default app;

// Standalone process only (Phase 2 imports this module without listening).
if (require.main === module) {
  const PORT = process.env.PORT || 5002;
  app.listen(PORT, () => {
    logger.info('server.started', {
      port: PORT,
      env: process.env.NODE_ENV || 'development',
    });
    startAttendanceScheduler();
  });
}
