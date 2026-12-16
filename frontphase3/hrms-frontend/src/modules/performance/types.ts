export type PerformanceCycle = 'monthly' | 'quarterly' | 'half_yearly' | 'annual'

export interface TaskBreakdown {
  assigned: number
  completed: number
  onTime: number
  early: number
  lateCompleted: number
  overdueOpen: number
  completionRate: number
  onTimeRate: number
  earlyRate: number
  overduePenaltyRate: number
  avgCycleTimeDays: number
  avgDelayDays: number
  approvalPassRate: number
  projectCompletedRate: number
  urgentOverdueRate: number
}

export interface AttendanceBreakdown {
  workingDays: number
  presentDays: number
  lateDays: number
  absentDays: number
  rejectedPunches: number
  avgDurationMinutes: number
  attendanceRate: number
  punctualityRate: number
}

export interface LeaveBreakdown {
  totalRequests: number
  approvedDays: number
  rejectedCount: number
  pendingCount: number
  unplannedSickDays: number
  planningScore: number
  stabilityScore: number
}

export interface PerformanceBreakdown {
  task: TaskBreakdown
  attendance: AttendanceBreakdown
  leave: LeaveBreakdown
  weights: { task: number; attendance: number; leave: number; manager: number }
  /** Present when the review uses a template: how each section contributed */
  sections?: SectionResult[]
  templateName?: string
  cycleWindow: { start: string; end: string }
  provisionalScore: number
  taskApplicable?: boolean
}

export type SegmentSource = SectionKey | 'custom'

export interface RatingSegment {
  id: string
  label: string
  purpose: string
  source: SegmentSource
  weight: number
}

export interface PerformanceMetrics {
  taskScore: number
  attendanceScore: number
  leaveScore: number
  managerScore: number
  finalScore: number
  category: 'Needs Improvement' | 'Meets Expectations' | 'Exceeds Expectations' | 'Outstanding'
  breakdown?: PerformanceBreakdown
}

export interface EmployeeInsights {
  strengths: string[]
  weaknesses: string[]
  recommendations: string[]
}

export interface PerformanceReview {
  id: string
  employeeId: string
  cycle: string
  cycleType: PerformanceCycle
  metrics: PerformanceMetrics
  insights: EmployeeInsights
  selfAssessment?: {
    submittedAt: string
    rating: number
    comments: string
  }
  managerAssessment?: {
    submittedAt: string
    managerId: string
    rating: number
    feedback: string
  }
  reviewerAssessment?: {
    submittedAt: string
    reviewerId: string
    rating: number
    comments: string
  }
  status: ReviewStatus
  /** Set when the review belongs to a formal cycle */
  cycleId?: string
  cycleStatus?: CycleStatus
  hrNote?: string
  publishedAt?: string
  acknowledgement?: {
    respondedAt: string
    response: 'AGREE' | 'DISAGREE'
    comment?: string
  }
  /** What the logged-in user can do on this review right now */
  viewerAction?: ViewerAction
  templateName?: string
  weights?: SectionWeights
  segments?: RatingSegment[]
  items?: ReviewItem[]
  calibration?: { byUserId: string; at: string; ratingBefore: number; ratingAfter: number; reason: string }
  promotionRecommended?: boolean
  promotionComment?: string
  /** True when the final result is held back until HR publishes */
  resultHidden?: boolean
  employeeName?: string
  department?: string
  designation?: string
}

export type ReviewStatus =
  | 'Pending Self Review'
  | 'Pending Manager Review'
  | 'Pending Reviewer Review'
  | 'Pending HR Publish'
  | 'Completed'

export type CycleStatus = 'DRAFT' | 'GOAL_SETTING' | 'IN_PROGRESS' | 'PUBLISHED' | 'CLOSED'

export type ViewerAction = 'SELF' | 'MANAGER' | 'REVIEWER' | 'PUBLISH' | 'ACKNOWLEDGE' | null

export type SectionKey = 'goals' | 'competencies' | 'values' | 'tasks' | 'attendance' | 'overall'
export type SectionWeights = Record<SectionKey, number>

export interface ReviewItem {
  kind: 'GOAL' | 'COMPETENCY' | 'VALUE' | 'CUSTOM'
  refId: string
  title: string
  detail?: string
  weight?: number
  progress?: number
  selfRating?: number
  selfComment?: string
  managerRating?: number
  managerComment?: string
  notApplicable?: boolean
}

export interface SectionResult {
  key: string
  label: string
  purpose?: string
  source?: string
  weight: number
  score: number | null
  effectiveWeight: number
  contribution?: number | null
  note?: string
}

export interface ReviewCycle {
  id: string
  name: string
  fiscalYear?: string
  cycleType: PerformanceCycle
  periodStart: string
  periodEnd: string
  eligibilityCutoff: string
  selfReviewDue?: string | null
  managerReviewDue?: string | null
  reviewerDue?: string | null
  requireReviewer: boolean
  goalsEnabled?: boolean
  goalSettingDue?: string | null
  /** Automated review segments included for this cycle, e.g. goals / competencies / attendance */
  enabledSegments?: string[] | null
  distributionGuide?: Record<string, number> | null
  status: CycleStatus
  startedAt?: string | null
  publishedAt?: string | null
  reviewCount?: number
}

export interface CycleSummary {
  cycle: ReviewCycle
  total: number
  byStatus: Record<string, number>
  overdue: { self: number; manager: number; reviewer: number }
  distribution: Record<string, number>
  avgFinalScore: number
  departments: { name: string; total: number; completed: number }[]
  acknowledged: number
  disagreed: number
  withoutManager: number
  calibrated: number
  promotions: number
  distributionGuide: Record<string, number>
  goals: { eligible: number; byStatus: Record<string, number> } | null
}

export const RATING_LABELS: Record<number, string> = {
  5: 'Outstanding',
  4: 'Exceeds Expectations',
  3: 'Meets Expectations',
  2: 'Needs Improvement',
  1: 'Unsatisfactory',
}

export interface PerformanceAnalyticsSummary {
  employeeCount: number
  avgFinalScore: number
  avgOnTimeRate: number
  totalOverdueOpen: number
  atRiskCount: number
}

export type GoalSheetStatus = 'NOT_STARTED' | 'DRAFT' | 'SUBMITTED' | 'CHANGES_REQUESTED' | 'APPROVED' | 'LOCKED'

export interface LinkedTask {
  id: string
  title: string
  status: string
  workDonePercent: number
  goalId?: string | null
  dueDate?: string | null
}

export type GoalType = 'INDIVIDUAL' | 'TEAM' | 'PROJECT' | 'SPRINT' | 'QUARTER'

export interface Goal {
  id: string
  title: string
  description?: string | null
  category?: string | null
  goalType?: GoalType | string | null
  assignedByRole?: 'SELF' | 'MANAGER' | 'PROJECT_MANAGER' | string | null
  weight: number
  measure?: string | null
  target?: string | null
  actual?: string | null
  progress: number
  progressSource?: 'TASKS' | 'MANUAL'
  progressNote?: string | null
  dueDate?: string | null
  linkedTasks?: LinkedTask[]
}

export const GOAL_TYPE_OPTIONS: { value: GoalType; label: string }[] = [
  { value: 'INDIVIDUAL', label: 'Individual' },
  { value: 'TEAM', label: 'Team goal' },
  { value: 'PROJECT', label: 'Project goal' },
  { value: 'SPRINT', label: 'Sprint goal' },
  { value: 'QUARTER', label: 'Quarter goal' },
]

export interface GoalSheetView {
  cycle: { id: string; name: string; status: CycleStatus; goalSettingDue?: string | null }
  employee: { id: string; employeeId: string; name: string; department?: string | null; designation?: string | null }
  sheet: { id: string | null; status: GoalSheetStatus; managerNote?: string | null }
  goals: Goal[]
  totalWeight: number
  isOwner: boolean
  permissions: {
    canEdit: boolean
    canSubmit: boolean
    canApprove: boolean
    canRequestChanges: boolean
    canEditProgress: boolean
  }
}

export interface GoalTeamRow {
  employee: { id: string; employeeId: string; name: string; department?: string | null; designation?: string | null }
  sheetStatus: GoalSheetStatus
  goalCount: number
  totalWeight: number
  hasReportingManager: boolean
}

export interface LibraryItem {
  id: string
  kind: 'COMPETENCY' | 'VALUE'
  name: string
  description?: string | null
  group?: string | null
  status: 'ACTIVE' | 'INACTIVE'
}

export interface ReviewTemplate {
  id: string
  name: string
  description?: string | null
  audience: 'office' | 'manager' | 'sales' | 'custom'
  status: 'ACTIVE' | 'INACTIVE'
  isDefault: boolean
  weights: SectionWeights
  segments?: RatingSegment[] | null
  itemIds: string[]
  grades: string[]
  departments: string[]
}

export const SECTION_LABELS: Record<SectionKey, string> = {
  goals: 'Goals / KRAs',
  competencies: 'Competencies',
  values: 'Values',
  tasks: 'Task delivery (system)',
  attendance: 'Attendance (system)',
  overall: 'Overall manager rating',
}

export const SOURCE_PURPOSE: Record<SegmentSource, string> = {
  goals: 'What the person delivered against agreed goals and KRAs. Manager rates each goal.',
  competencies: 'How the person works — skills and behaviours from your competency library.',
  values: 'How well they live company values.',
  tasks: 'System score from assigned tasks in the review period. No manual rating.',
  attendance: 'System score from attendance (presence and punctuality). No manual rating.',
  overall: 'Manager’s single judgment rating (1–5) for the whole review.',
  custom: 'A segment you named. Manager gives one 1–5 rating for this segment.',
}

export const BASIC_SEGMENTS: RatingSegment[] = [
  { id: 'performance', label: 'Performance', purpose: SOURCE_PURPOSE.goals, source: 'goals', weight: 50 },
  { id: 'behaviour', label: 'Behaviour', purpose: SOURCE_PURPOSE.competencies, source: 'competencies', weight: 30 },
  { id: 'attendance', label: 'Attendance', purpose: SOURCE_PURPOSE.attendance, source: 'attendance', weight: 20 },
]

export function weightsToSegments(weights: SectionWeights): RatingSegment[] {
  return (Object.keys(SECTION_LABELS) as SectionKey[])
    .filter((k) => (weights[k] || 0) > 0)
    .map((k) => ({ id: k, label: SECTION_LABELS[k], purpose: SOURCE_PURPOSE[k], source: k, weight: weights[k] }))
}

export function templateSegments(t: Pick<ReviewTemplate, 'weights' | 'segments'>): RatingSegment[] {
  if (Array.isArray(t.segments) && t.segments.length) return t.segments.filter((s) => (s.weight || 0) > 0)
  return weightsToSegments(t.weights)
}