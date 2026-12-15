import type { PerformanceReview } from './types'

/** Maps a backend review record to the frontend shape. employeeId is the employee CODE. */
export function mapPerformanceReview(p: any): PerformanceReview {
  const emp = p.employee || {}
  const name = `${emp.firstName || ''} ${emp.lastName || ''}`.trim()
  return {
    id: p.id,
    employeeId: emp.employeeId || p.employeeId,
    cycle: p.cycle,
    cycleType: p.cycleType,
    metrics: p.metrics,
    insights: p.insights,
    selfAssessment: p.selfAssessment || undefined,
    managerAssessment: p.managerAssessment || undefined,
    reviewerAssessment: p.reviewerAssessment || undefined,
    status: p.status,
    cycleId: p.cycleId || undefined,
    cycleStatus: p.cycleStatus || undefined,
    hrNote: p.hrNote || undefined,
    publishedAt: p.publishedAt || undefined,
    acknowledgement: p.acknowledgement || undefined,
    viewerAction: p.viewerAction ?? null,
    resultHidden: Boolean(p.resultHidden),
    templateName: p.templateName || undefined,
    weights: p.weights || undefined,
    segments: Array.isArray(p.segments) ? p.segments : undefined,
    items: Array.isArray(p.items) ? p.items : undefined,
    calibration: p.calibration || undefined,
    promotionRecommended: p.promotionRecommended || undefined,
    promotionComment: p.promotionComment || undefined,
    employeeName: name || undefined,
    department: emp.department || undefined,
    designation: emp.designation || undefined,
  }
}
