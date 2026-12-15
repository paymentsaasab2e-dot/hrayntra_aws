"use client"
import * as React from 'react'
import { Button } from '@hryantra/ui'
import type { PerformanceReview } from '../types'
import { ModalShell } from './ModalShell'
import { RatingBadge } from './RatingPicker'
import { StagePill } from './ReviewList'
import { PerformanceBreakdownPanel } from './PerformanceBreakdownPanel'
import { InfoTip } from './InfoTip'
import { ReviewContextPanel } from './ReviewContextPanel'
import Link from 'next/link'

function Assessment({ title, rating, text }: { title: string; rating: number; text: string }) {
  return (
    <div className="rounded border border-ds-neutral-100 bg-ds-neutral-50 p-3">
      <div className="mb-1 flex items-center justify-between">
        <span className="text-ds-label font-semibold">{title}</span>
        <RatingBadge rating={rating} />
      </div>
      <p className="text-ds-body-sm text-ds-neutral-600">&ldquo;{text}&rdquo;</p>
    </div>
  )
}

export function ReviewDetailModal({
  review,
  canRefresh,
  onRefresh,
  onClose,
}: {
  review: PerformanceReview
  canRefresh: boolean
  onRefresh: () => Promise<void>
  onClose: () => void
}) {
  const [refreshing, setRefreshing] = React.useState(false)
  const [error, setError] = React.useState('')

  const refresh = async () => {
    setRefreshing(true)
    setError('')
    try {
      await onRefresh()
    } catch (err: any) {
      setError(err?.message || 'Could not refresh')
    } finally {
      setRefreshing(false)
    }
  }

  const showRefresh = canRefresh && review.status !== 'Completed'

  return (
    <ModalShell
      title={`${review.employeeName || review.employeeId} — ${review.cycle}`}
      subtitle={review.designation ? `${review.designation}${review.department ? ` · ${review.department}` : ''}` : undefined}
      onClose={onClose}
      maxWidth="max-w-4xl"
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-3">
          <StagePill status={review.status} />
          {showRefresh && (
            <Button variant="outline" size="sm" onClick={refresh} disabled={refreshing}>
              {refreshing ? 'Refreshing…' : 'Refresh system scores'}
            </Button>
          )}
          {showRefresh && <InfoTip id="refreshScores" />}
          {error && <span className="text-ds-body-sm text-red-600">{error}</span>}
        </div>

        {review.resultHidden && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-ds-body-sm text-amber-800">
            Your final result is released after HR publishes this cycle. You will be notified.
          </div>
        )}

        {review.hrNote && (
          <div className="rounded-lg border border-ds-neutral-200 bg-ds-neutral-50 p-3 text-ds-body-sm text-ds-neutral-600">
            <span className="font-semibold">HR note:</span> {review.hrNote}
          </div>
        )}

        <div className="space-y-3">
          {review.selfAssessment && (
            <Assessment title="Self review" rating={review.selfAssessment.rating} text={review.selfAssessment.comments} />
          )}
          {review.managerAssessment && (
            <Assessment title="Manager review" rating={review.managerAssessment.rating} text={review.managerAssessment.feedback} />
          )}
          {review.reviewerAssessment && (
            <Assessment title="Reviewing manager" rating={review.reviewerAssessment.rating} text={review.reviewerAssessment.comments} />
          )}
          {review.acknowledgement && (
            <div className="rounded border border-ds-neutral-100 bg-ds-neutral-50 p-3 text-ds-body-sm">
              <span className="font-semibold">
                Employee response: {review.acknowledgement.response === 'AGREE' ? 'Agrees' : 'Disagrees'}
              </span>
              {review.acknowledgement.comment && (
                <p className="mt-1 text-ds-neutral-600">&ldquo;{review.acknowledgement.comment}&rdquo;</p>
              )}
            </div>
          )}
        </div>

        {review.calibration && (
          <div className="rounded-lg border border-violet-200 bg-violet-50 p-3 text-ds-body-sm text-violet-900">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              Calibrated by HR: {review.calibration.ratingBefore}/5 → {review.calibration.ratingAfter}/5
              <InfoTip id="calibratedFlag" />
            </span>
            <p className="mt-1">&ldquo;{review.calibration.reason}&rdquo;</p>
          </div>
        )}

        {review.promotionRecommended && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-ds-body-sm text-emerald-900">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              Promotion recommended
              <InfoTip id="promotionFlag" />
            </span>
            {review.promotionComment && <p className="mt-1">&ldquo;{review.promotionComment}&rdquo;</p>}
          </div>
        )}

        {review.employeeId && !review.resultHidden && (
          <ReviewContextPanel employeeId={review.employeeId} employeeName={review.employeeName} />
        )}

        {review.status === 'Completed' && (
          <div className="flex flex-wrap gap-2 rounded-lg border border-ds-neutral-200 bg-ds-neutral-50 px-3 py-2 text-ds-caption font-semibold">
            <span className="text-ds-neutral-500">Next in the track:</span>
            <Link href="/talent-succession" className="text-ds-brand-navy underline underline-offset-2">
              Open 9-Box
            </Link>
            <Link href="/compensation-planning" className="text-ds-brand-navy underline underline-offset-2">
              Open Comp Planning
            </Link>
            <Link href="/feedback" className="text-ds-brand-navy underline underline-offset-2">
              Open Feedback
            </Link>
          </div>
        )}

        {review.items && review.items.length > 0 && !review.resultHidden && (
          <div>
            <h4 className="mb-3 text-ds-heading-sm text-ds-brand-navy">
              Goals and competencies{review.templateName ? ` (${review.templateName})` : ''}
            </h4>
            <div className="overflow-x-auto rounded-lg border border-ds-neutral-200">
              <table className="w-full text-left text-ds-body-sm">
                <thead>
                  <tr className="border-b border-ds-neutral-200 bg-ds-neutral-50 text-ds-caption uppercase text-ds-neutral-500">
                    <th className="px-3 py-2 font-semibold">Item</th>
                    <th className="px-3 py-2 text-right font-semibold">Self</th>
                    <th className="px-3 py-2 text-right font-semibold">Manager</th>
                  </tr>
                </thead>
                <tbody>
                  {review.items.map((item) => (
                    <tr key={item.refId} className="border-b border-ds-neutral-100 align-top">
                      <td className="px-3 py-2">
                        <div className="font-medium">{item.title}</div>
                        <div className="text-ds-caption text-ds-neutral-500">
                          {item.kind === 'GOAL' ? `Goal - weight ${item.weight}% - progress ${item.progress ?? 0}%` : item.kind === 'VALUE' ? 'Value' : 'Competency'}
                        </div>
                        {item.managerComment && <div className="text-ds-caption text-ds-neutral-600">Manager: {item.managerComment}</div>}
                      </td>
                      <td className="px-3 py-2 text-right">{item.selfRating ? `${item.selfRating}/5` : '-'}</td>
                      <td className="px-3 py-2 text-right">{item.notApplicable ? 'N/A' : item.managerRating ? `${item.managerRating}/5` : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div>
          <h4 className="mb-3 text-ds-heading-sm text-ds-brand-navy">System data (tasks, attendance, leave)</h4>
          <PerformanceBreakdownPanel metrics={review.metrics} />
        </div>

        {review.insights && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <InsightList title="Strengths" items={review.insights.strengths} />
            <InsightList title="Areas to improve" items={review.insights.weaknesses} />
            <InsightList title="Suggestions" items={review.insights.recommendations} />
          </div>
        )}
      </div>
    </ModalShell>
  )
}

function InsightList({ title, items }: { title: string; items: string[] }) {
  if (!items?.length) return null
  return (
    <div className="rounded-lg border border-ds-neutral-200 p-4">
      <h4 className="mb-2 text-ds-label font-semibold text-ds-brand-navy">{title}</h4>
      <ul className="list-disc space-y-1 pl-5 text-ds-body-sm">
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </div>
  )
}
