import { Request, Response } from 'express';
import { PerformanceService, Viewer } from './performance.service';
import { PerformanceCycleService } from './performance-cycle.service';
import { PerformanceGoalsService } from './performance-goals.service';
import { PerformanceLibraryService } from './performance-library.service';
import { getPerformanceConfig } from './performance-config';
import { logger } from '../../shared/logger';

const viewerOf = (req: Request): Viewer => {
  const u = (req as any).user || {};
  return { id: u.id, role: u.role, employeeId: u.employeeId };
};

const idOf = (req: Request) => String(req.params.id);

function fail(res: Response, event: string, req: Request, error: any, status = 400) {
  logger.error(event, { reviewId: req.params?.id, actorId: (req as any).user?.id, error: error?.message });
  res.status(status).json({ success: false, message: error?.message || 'Something went wrong' });
}

export class PerformanceController {
  // ─── Config ──────────────────────────────────────────────────────────────

  static async getConfig(_req: Request, res: Response) {
    res.status(200).json({ success: true, data: getPerformanceConfig() });
  }

  // ─── Reviews ─────────────────────────────────────────────────────────────

  static async getAll(req: Request, res: Response) {
    try {
      const filters: any = {};
      if (req.query.employeeId) filters.employeeId = req.query.employeeId;
      if (req.query.status) filters.status = req.query.status;
      if (req.query.cycleType) filters.cycleType = req.query.cycleType;
      if (req.query.cycleId) filters.cycleId = req.query.cycleId;
      const reviews = await PerformanceService.getAll(req.orgScope!, filters, viewerOf(req));
      res.status(200).json({ success: true, data: reviews });
    } catch (error: any) {
      fail(res, 'performance.list.failed', req, error, 500);
    }
  }

  static async getById(req: Request, res: Response) {
    try {
      const review = await PerformanceService.getById(req.orgScope!, idOf(req), viewerOf(req));
      if (!review) return res.status(404).json({ success: false, message: 'Review not found' });
      res.status(200).json({ success: true, data: review });
    } catch (error: any) {
      fail(res, 'performance.get.failed', req, error, 500);
    }
  }

  static async compute(req: Request, res: Response) {
    try {
      const { employeeId, cycle, cycleType, managerScore } = req.body;
      if (!employeeId || !cycle) {
        return res.status(400).json({ success: false, message: 'employeeId and cycle are required' });
      }
      const result = await PerformanceService.computeForEmployee(
        req.orgScope!,
        employeeId,
        cycle,
        cycleType || 'quarterly',
        managerScore || 0
      );
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      fail(res, 'performance.compute.failed', req, error);
    }
  }

  static async refresh(req: Request, res: Response) {
    try {
      const review = await PerformanceService.refreshReview(req.orgScope!, idOf(req), viewerOf(req));
      logger.info('performance.refresh.success', { reviewId: idOf(req), actorId: (req as any).user?.id });
      res.status(200).json({ success: true, data: review, message: 'Scores refreshed' });
    } catch (error: any) {
      fail(res, 'performance.refresh.failed', req, error);
    }
  }

  static async getAnalytics(req: Request, res: Response) {
    try {
      const cycle = String(req.query.cycle || '');
      const cycleType = String(req.query.cycleType || 'quarterly');
      if (!cycle) {
        return res.status(400).json({ success: false, message: 'cycle query param is required' });
      }
      const analytics = await PerformanceService.computeTeamAnalytics(req.orgScope!, cycle, cycleType as any);
      res.status(200).json({ success: true, data: analytics });
    } catch (error: any) {
      fail(res, 'performance.analytics.failed', req, error, 500);
    }
  }

  static async getMyReviews(req: Request, res: Response) {
    try {
      const employeeId = (req as any).user?.employeeId;
      if (!employeeId) return res.status(400).json({ success: false, message: 'Employee ID required' });
      const reviews = await PerformanceService.getByEmployee(req.orgScope!, employeeId, viewerOf(req));
      res.status(200).json({ success: true, data: reviews });
    } catch (error: any) {
      fail(res, 'performance.my.failed', req, error, 500);
    }
  }

  static async create(req: Request, res: Response) {
    try {
      const review = await PerformanceService.create(req.orgScope!, req.body);
      logger.info('performance.create.success', {
        reviewId: review.id,
        employeeId: req.body?.employeeId,
        actorId: (req as any).user?.id,
      });
      res.status(201).json({ success: true, data: review });
    } catch (error: any) {
      fail(res, 'performance.create.failed', req, error);
    }
  }

  static async update(req: Request, res: Response) {
    try {
      const review = await PerformanceService.update(req.orgScope!, idOf(req), req.body);
      res.status(200).json({ success: true, data: review });
    } catch (error: any) {
      fail(res, 'performance.update.failed', req, error);
    }
  }

  static async submitSelfReview(req: Request, res: Response) {
    try {
      const review = await PerformanceService.submitSelfReview(req.orgScope!, idOf(req), req.body, viewerOf(req));
      logger.info('performance.self_review_submitted', { reviewId: idOf(req), actorId: (req as any).user?.id });
      res.status(200).json({ success: true, data: review, message: 'Self review submitted' });
    } catch (error: any) {
      fail(res, 'performance.self_review_failed', req, error);
    }
  }

  static async submitManagerReview(req: Request, res: Response) {
    try {
      const review = await PerformanceService.submitManagerReview(req.orgScope!, idOf(req), req.body, viewerOf(req));
      logger.info('performance.manager_review_submitted', {
        reviewId: idOf(req),
        managerId: (req as any).user?.id,
        rating: req.body?.rating,
      });
      res.status(200).json({ success: true, data: review, message: 'Manager review submitted' });
    } catch (error: any) {
      fail(res, 'performance.manager_review_failed', req, error);
    }
  }

  static async submitReviewerReview(req: Request, res: Response) {
    try {
      const review = await PerformanceService.submitReviewerReview(req.orgScope!, idOf(req), req.body, viewerOf(req));
      res.status(200).json({ success: true, data: review, message: 'Reviewer step submitted' });
    } catch (error: any) {
      fail(res, 'performance.reviewer_review_failed', req, error);
    }
  }

  static async skipStage(req: Request, res: Response) {
    try {
      const review = await PerformanceService.skipStage(req.orgScope!, idOf(req), req.body?.note, viewerOf(req));
      res.status(200).json({ success: true, data: review, message: 'Step skipped' });
    } catch (error: any) {
      fail(res, 'performance.skip_failed', req, error);
    }
  }

  static async acknowledge(req: Request, res: Response) {
    try {
      const review = await PerformanceService.acknowledge(req.orgScope!, idOf(req), req.body, viewerOf(req));
      res.status(200).json({ success: true, data: review, message: 'Response recorded' });
    } catch (error: any) {
      fail(res, 'performance.acknowledge_failed', req, error);
    }
  }

  static async delete(req: Request, res: Response) {
    try {
      await PerformanceService.delete(req.orgScope!, idOf(req));
      logger.info('performance.delete.success', { reviewId: idOf(req), actorId: (req as any).user?.id });
      res.status(200).json({ success: true, message: 'Review deleted' });
    } catch (error: any) {
      fail(res, 'performance.delete.failed', req, error);
    }
  }

  // ─── Cycles ──────────────────────────────────────────────────────────────

  static async listCycles(req: Request, res: Response) {
    try {
      res.status(200).json({ success: true, data: await PerformanceCycleService.list(req.orgScope!) });
    } catch (error: any) {
      fail(res, 'performance.cycles.list_failed', req, error, 500);
    }
  }

  static async createCycle(req: Request, res: Response) {
    try {
      const cycle = await PerformanceCycleService.create(req.orgScope!, (req as any).user?.id, req.body);
      res.status(201).json({ success: true, data: cycle });
    } catch (error: any) {
      fail(res, 'performance.cycles.create_failed', req, error);
    }
  }

  static async updateCycle(req: Request, res: Response) {
    try {
      res.status(200).json({ success: true, data: await PerformanceCycleService.update(req.orgScope!, idOf(req), req.body) });
    } catch (error: any) {
      fail(res, 'performance.cycles.update_failed', req, error);
    }
  }

  static async deleteCycle(req: Request, res: Response) {
    try {
      await PerformanceCycleService.remove(req.orgScope!, idOf(req));
      res.status(200).json({ success: true, message: 'Cycle deleted' });
    } catch (error: any) {
      fail(res, 'performance.cycles.delete_failed', req, error);
    }
  }

  static async startCycle(req: Request, res: Response) {
    try {
      const result = await PerformanceCycleService.start(req.orgScope!, idOf(req));
      logger.info('performance.cycles.started', { actorId: (req as any).user?.id, ...result });
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      fail(res, 'performance.cycles.start_failed', req, error);
    }
  }

  static async cycleSummary(req: Request, res: Response) {
    try {
      res.status(200).json({ success: true, data: await PerformanceCycleService.summary(req.orgScope!, idOf(req)) });
    } catch (error: any) {
      fail(res, 'performance.cycles.summary_failed', req, error);
    }
  }

  static async remindCycle(req: Request, res: Response) {
    try {
      res.status(200).json({ success: true, data: await PerformanceCycleService.remind(req.orgScope!, idOf(req)) });
    } catch (error: any) {
      fail(res, 'performance.cycles.remind_failed', req, error);
    }
  }

  static async publishCycle(req: Request, res: Response) {
    try {
      const result = await PerformanceCycleService.publish(req.orgScope!, idOf(req));
      logger.info('performance.cycles.published', { cycleId: idOf(req), actorId: (req as any).user?.id, ...result });
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      fail(res, 'performance.cycles.publish_failed', req, error);
    }
  }

  static async closeCycle(req: Request, res: Response) {
    try {
      res.status(200).json({ success: true, data: await PerformanceCycleService.close(req.orgScope!, idOf(req)) });
    } catch (error: any) {
      fail(res, 'performance.cycles.close_failed', req, error);
    }
  }

  // ─── Calibration ─────────────────────────────────────────────────────────

  static async calibrate(req: Request, res: Response) {
    try {
      const review = await PerformanceService.calibrate(req.orgScope!, idOf(req), req.body, viewerOf(req));
      logger.info('performance.calibrated', { reviewId: idOf(req), actorId: (req as any).user?.id, rating: req.body?.rating });
      res.status(200).json({ success: true, data: review, message: 'Rating calibrated' });
    } catch (error: any) {
      fail(res, 'performance.calibrate_failed', req, error);
    }
  }

  static async openGoals(req: Request, res: Response) {
    try {
      res.status(200).json({ success: true, data: await PerformanceCycleService.openGoalSetting(req.orgScope!, idOf(req)) });
    } catch (error: any) {
      fail(res, 'performance.cycles.open_goals_failed', req, error);
    }
  }

  // ─── Goals / KRAs ────────────────────────────────────────────────────────

  static async getGoalSheet(req: Request, res: Response) {
    try {
      const viewer = viewerOf(req);
      const employeeId = String(req.query.employeeId || viewer.employeeId || '');
      const data = await PerformanceGoalsService.getSheet(req.orgScope!, viewer, String(req.query.cycleId || ''), employeeId);
      res.status(200).json({ success: true, data });
    } catch (error: any) {
      fail(res, 'performance.goals.sheet_failed', req, error);
    }
  }

  static async listGoalTeam(req: Request, res: Response) {
    try {
      const data = await PerformanceGoalsService.listTeam(req.orgScope!, viewerOf(req), String(req.query.cycleId || ''));
      res.status(200).json({ success: true, data });
    } catch (error: any) {
      fail(res, 'performance.goals.team_failed', req, error);
    }
  }

  static async addGoal(req: Request, res: Response) {
    try {
      const data = await PerformanceGoalsService.addGoal(req.orgScope!, viewerOf(req), idOf(req), req.body);
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      fail(res, 'performance.goals.add_failed', req, error);
    }
  }

  static async updateGoal(req: Request, res: Response) {
    try {
      const data = await PerformanceGoalsService.updateGoal(req.orgScope!, viewerOf(req), idOf(req), req.body);
      res.status(200).json({ success: true, data });
    } catch (error: any) {
      fail(res, 'performance.goals.update_failed', req, error);
    }
  }

  static async deleteGoal(req: Request, res: Response) {
    try {
      await PerformanceGoalsService.deleteGoal(req.orgScope!, viewerOf(req), idOf(req));
      res.status(200).json({ success: true, message: 'Goal deleted' });
    } catch (error: any) {
      fail(res, 'performance.goals.delete_failed', req, error);
    }
  }

  static async linkableTasks(req: Request, res: Response) {
    try {
      res.status(200).json({ success: true, data: await PerformanceGoalsService.linkableTasks(req.orgScope!, viewerOf(req), idOf(req)) });
    } catch (error: any) {
      fail(res, 'performance.goals.tasks_failed', req, error);
    }
  }

  static async setGoalTasks(req: Request, res: Response) {
    try {
      res.status(200).json({ success: true, data: await PerformanceGoalsService.setGoalTasks(req.orgScope!, viewerOf(req), idOf(req), req.body?.taskIds) });
    } catch (error: any) {
      fail(res, 'performance.goals.link_failed', req, error);
    }
  }

  static async submitSheet(req: Request, res: Response) {
    try {
      res.status(200).json({ success: true, data: await PerformanceGoalsService.submitSheet(req.orgScope!, viewerOf(req), idOf(req)), message: 'Goals submitted' });
    } catch (error: any) {
      fail(res, 'performance.goals.submit_failed', req, error);
    }
  }

  static async approveSheet(req: Request, res: Response) {
    try {
      res.status(200).json({ success: true, data: await PerformanceGoalsService.approveSheet(req.orgScope!, viewerOf(req), idOf(req)), message: 'Goals approved' });
    } catch (error: any) {
      fail(res, 'performance.goals.approve_failed', req, error);
    }
  }

  static async requestSheetChanges(req: Request, res: Response) {
    try {
      res.status(200).json({ success: true, data: await PerformanceGoalsService.requestChanges(req.orgScope!, viewerOf(req), idOf(req), req.body?.note), message: 'Changes requested' });
    } catch (error: any) {
      fail(res, 'performance.goals.changes_failed', req, error);
    }
  }

  // ─── Competency library & review templates (HR) ─────────────────────────

  static async listLibrary(req: Request, res: Response) {
    try {
      res.status(200).json({ success: true, data: await PerformanceLibraryService.listLibrary(req.orgScope!) });
    } catch (error: any) {
      fail(res, 'performance.library.list_failed', req, error, 500);
    }
  }

  static async saveLibraryItem(req: Request, res: Response) {
    try {
      const id = req.params.id ? idOf(req) : null;
      const data = await PerformanceLibraryService.saveItem(req.orgScope!, id, req.body);
      res.status(id ? 200 : 201).json({ success: true, data });
    } catch (error: any) {
      fail(res, 'performance.library.save_failed', req, error);
    }
  }

  static async deleteLibraryItem(req: Request, res: Response) {
    try {
      await PerformanceLibraryService.deleteItem(req.orgScope!, idOf(req));
      res.status(200).json({ success: true, message: 'Item deleted' });
    } catch (error: any) {
      fail(res, 'performance.library.delete_failed', req, error);
    }
  }

  static async seedLibrary(req: Request, res: Response) {
    try {
      const tenantId = req.orgScope?.tenantId;
      if (!tenantId) return res.status(400).json({ success: false, message: 'Tenant context is required' });
      res.status(200).json({ success: true, data: await PerformanceLibraryService.seedStandard(tenantId) });
    } catch (error: any) {
      fail(res, 'performance.library.seed_failed', req, error);
    }
  }

  static async listTemplates(req: Request, res: Response) {
    try {
      res.status(200).json({ success: true, data: await PerformanceLibraryService.listTemplates(req.orgScope!) });
    } catch (error: any) {
      fail(res, 'performance.templates.list_failed', req, error, 500);
    }
  }

  static async saveTemplate(req: Request, res: Response) {
    try {
      const id = req.params.id ? idOf(req) : null;
      const data = await PerformanceLibraryService.saveTemplate(req.orgScope!, id, req.body);
      res.status(id ? 200 : 201).json({ success: true, data });
    } catch (error: any) {
      fail(res, 'performance.templates.save_failed', req, error);
    }
  }

  static async setDefaultTemplate(req: Request, res: Response) {
    try {
      res.status(200).json({ success: true, data: await PerformanceLibraryService.setDefaultTemplate(req.orgScope!, idOf(req)) });
    } catch (error: any) {
      fail(res, 'performance.templates.default_failed', req, error);
    }
  }

  static async deleteTemplate(req: Request, res: Response) {
    try {
      await PerformanceLibraryService.deleteTemplate(req.orgScope!, idOf(req));
      res.status(200).json({ success: true, message: 'Template deleted' });
    } catch (error: any) {
      fail(res, 'performance.templates.delete_failed', req, error);
    }
  }
}