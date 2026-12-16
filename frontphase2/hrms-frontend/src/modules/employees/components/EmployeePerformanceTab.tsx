import * as React from 'react'
import { useParams } from 'next/navigation'
import { useStore } from '@/store/StoreProvider'
import { SectionCard, Button } from '@hryantra/ui'
import { Target, Clock, TrendingUp, CheckCircle, AlertTriangle } from 'lucide-react'
import { PerformanceBreakdownPanel } from '@/modules/performance/components/PerformanceBreakdownPanel'
import { StagePill } from '@/modules/performance/components/ReviewList'
import { RatingBadge } from '@/modules/performance/components/RatingPicker'
import { ReviewFormModal, type ReviewFormMode, type ReviewFormPayload } from '@/modules/performance/components/ReviewFormModal'

const ACTION_MODE: Record<string, { mode: ReviewFormMode; label: string }> = {
  SELF: { mode: 'SELF', label: 'Write self review' },
  MANAGER: { mode: 'MANAGER', label: 'Add manager rating' },
  REVIEWER: { mode: 'REVIEWER', label: 'Add reviewer rating' },
  ACKNOWLEDGE: { mode: 'ACKNOWLEDGE', label: 'Respond to result' },
}

export function EmployeePerformanceTab() {
  const params = useParams()
  const employeeId = params.id as string
  const {
    performanceReviews,
    currentUserRole,
    submitSelfReview,
    submitManagerReview,
    submitReviewerReview,
    acknowledgePerformanceReview,
    refreshPerformanceReview,
  } = useStore()

  const [form, setForm] = React.useState<ReviewFormMode | null>(null)
  const [error, setError] = React.useState('')

  const reviews = performanceReviews.filter((pr) => pr.employeeId === employeeId)

  if (reviews.length === 0) {
    return (
      <SectionCard>
        <div className="py-12 flex flex-col items-center justify-center text-center">
          <Target className="size-12 text-ds-neutral-300 mb-4" />
          <h3 className="text-ds-heading-sm text-ds-brand-navy mb-1">No Performance Data</h3>
          <p className="text-ds-body text-ds-neutral-500">There are no performance reviews generated for this employee yet.</p>
        </div>
      </SectionCard>
    )
  }

  // Most recent review (the list is newest first)
  const currentReview = reviews[0]
  const metrics = currentReview.metrics
  const taskNA = metrics.breakdown?.taskApplicable === false
  const action = currentReview.viewerAction ? ACTION_MODE[currentReview.viewerAction] : undefined
  const canRefresh = currentUserRole !== 'Employee' && currentReview.status !== 'Completed'

  const submit = async (payload: ReviewFormPayload) => {
    if (form === 'SELF') await submitSelfReview(currentReview.id, payload.rating!, payload.comments, payload.items)
    else if (form === 'MANAGER') {
      await submitManagerReview(currentReview.id, payload.rating!, payload.comments, {
        items: payload.items,
        recommendPromotion: payload.recommendPromotion,
        promotionComment: payload.promotionComment,
      })
    }
    else if (form === 'REVIEWER') await submitReviewerReview(currentReview.id, payload.rating!, payload.comments)
    else if (form === 'ACKNOWLEDGE') await acknowledgePerformanceReview(currentReview.id, payload.response!, payload.comments)
  }

  const refresh = async () => {
    setError('')
    try {
      await refreshPerformanceReview(currentReview.id)
    } catch (err: any) {
      setError(err?.message || 'Could not refresh scores')
    }
  }

  return (
    <div className="space-y-6">
      <SectionCard>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <h3 className="text-ds-heading text-ds-brand-navy">Cycle: {currentReview.cycle}</h3>
            <p className="text-ds-body text-ds-neutral-500 capitalize">Performance type: {currentReview.cycleType.replace('_', '-')}</p>
          </div>
          <div className="flex items-center gap-2">
            <StagePill status={currentReview.status} />
            {action && (
              <Button size="sm" onClick={() => setForm(action.mode)}>
                {action.label}
              </Button>
            )}
            {canRefresh && (
              <Button variant="outline" size="sm" onClick={refresh}>
                Refresh Scores
              </Button>
            )}
          </div>
        </div>
        {error && <p className="mb-4 text-ds-body-sm text-red-600">{error}</p>}

        {currentReview.resultHidden && (
          <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-3 text-ds-body-sm text-amber-800">
            The final result is released after HR publishes this cycle.
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
          <div className="bg-ds-brand-navy-light/5 border border-ds-neutral-200 rounded-lg p-4 flex flex-col justify-between">
            <span className="text-ds-label text-ds-neutral-500 flex items-center gap-2"><Target className="size-4" /> Tasks & Delivery</span>
            <span className="text-3xl font-bold text-ds-brand-navy mt-2">{taskNA ? 'N/A' : metrics.taskScore}</span>
            {taskNA && <span className="text-ds-caption text-ds-neutral-500">No tasks assigned this cycle</span>}
          </div>
          <div className="bg-ds-brand-navy-light/5 border border-ds-neutral-200 rounded-lg p-4 flex flex-col justify-between">
            <span className="text-ds-label text-ds-neutral-500 flex items-center gap-2"><Clock className="size-4" /> Attendance</span>
            <span className="text-3xl font-bold text-ds-brand-navy mt-2">{metrics.attendanceScore}</span>
          </div>
          <div className="bg-ds-brand-navy-light/5 border border-ds-neutral-200 rounded-lg p-4 flex flex-col justify-between">
            <span className="text-ds-label text-ds-neutral-500 flex items-center gap-2"><TrendingUp className="size-4" /> {currentReview.status === 'Completed' ? 'Final Score' : 'System Score'}</span>
            <div className="flex flex-col mt-2">
              <span className="text-3xl font-bold text-ds-brand-green">
                {currentReview.status === 'Completed' ? metrics.finalScore : metrics.breakdown?.provisionalScore ?? metrics.finalScore}
              </span>
              <span className="text-ds-caption font-semibold text-ds-brand-green">
                {currentReview.status === 'Completed' ? metrics.category : 'Before manager rating'}
              </span>
            </div>
          </div>
        </div>

        <div className="mb-8">
          <h4 className="text-ds-heading-sm mb-3 text-ds-brand-navy">Detailed Breakdown</h4>
          <PerformanceBreakdownPanel metrics={metrics} />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="border border-ds-neutral-200 rounded-lg p-5">
            <h4 className="text-ds-heading-sm mb-4 border-b pb-2">Insights</h4>
            <div className="space-y-4">
              <div>
                <span className="text-ds-label-upper text-ds-success-dark flex items-center gap-2 mb-2"><CheckCircle className="size-4" /> Strengths</span>
                <ul className="list-disc pl-5 text-ds-body-sm space-y-1">
                  {currentReview.insights.strengths.map((s, i) => <li key={i}>{s}</li>)}
                </ul>
              </div>
              <div>
                <span className="text-ds-label-upper text-ds-danger-dark flex items-center gap-2 mb-2"><AlertTriangle className="size-4" /> Areas for Improvement</span>
                <ul className="list-disc pl-5 text-ds-body-sm space-y-1">
                  {currentReview.insights.weaknesses.map((w, i) => <li key={i}>{w}</li>)}
                </ul>
              </div>
            </div>
          </div>

          <div className="border border-ds-neutral-200 rounded-lg p-5 flex flex-col h-full">
            <h4 className="text-ds-heading-sm mb-4 border-b pb-2">Evaluations</h4>

            <div className="space-y-3 flex-1">
              {currentReview.selfAssessment ? (
                <Evaluation title="Self Review" rating={currentReview.selfAssessment.rating} text={currentReview.selfAssessment.comments} />
              ) : (
                <Pending text="Self review pending" />
              )}

              {currentReview.managerAssessment ? (
                <Evaluation title="Manager Review" rating={currentReview.managerAssessment.rating} text={currentReview.managerAssessment.feedback} />
              ) : currentReview.resultHidden ? (
                <Pending text="Manager review is private until HR publishes" />
              ) : (
                <Pending text="Manager review pending" />
              )}

              {currentReview.reviewerAssessment && (
                <Evaluation title="Reviewing Manager" rating={currentReview.reviewerAssessment.rating} text={currentReview.reviewerAssessment.comments} />
              )}
            </div>
          </div>
        </div>
      </SectionCard>

      {form && (
        <ReviewFormModal review={currentReview} mode={form} onClose={() => setForm(null)} onSubmit={submit} />
      )}
    </div>
  )
}

function Evaluation({ title, rating, text }: { title: string; rating: number; text: string }) {
  return (
    <div className="bg-ds-neutral-50 p-3 rounded border border-ds-neutral-100">
      <div className="flex justify-between items-center mb-1">
        <span className="text-ds-label font-semibold">{title}</span>
        <RatingBadge rating={rating} />
      </div>
      <p className="text-ds-body-sm text-ds-neutral-600">&ldquo;{text}&rdquo;</p>
    </div>
  )
}

function Pending({ text }: { text: string }) {
  return (
    <div className="bg-amber-50 p-3 rounded border border-amber-100">
      <span className="text-ds-label text-amber-800">{text}</span>
    </div>
  )
}
