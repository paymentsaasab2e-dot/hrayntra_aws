"use client"
import * as React from 'react'
import { Button, Pagination } from '@hryantra/ui'
import { useClientPagination } from '@/shared/useClientPagination'
import type { PerformanceReview, ViewerAction } from '../types'
import type { ReviewFormMode } from './ReviewFormModal'
import { InfoTip } from './InfoTip'

const STAGE: Record<string, { label: string; cls: string }> = {
  'Pending Self Review': { label: 'Self review', cls: 'bg-[#fef3c7] text-[#92400e]' },
  'Pending Manager Review': { label: 'Manager review', cls: 'bg-[#dbeafe] text-[#1d4ed8]' },
  'Pending Reviewer Review': { label: 'Reviewing manager', cls: 'bg-[#e0e7ff] text-[#4338ca]' },
  'Pending HR Publish': { label: 'Ready to publish', cls: 'bg-[#f5f3ff] text-[#6d28d9]' },
  Completed: { label: 'Published', cls: 'bg-[#ecfdf5] text-[#047857]' },
}

export function StagePill({ status }: { status: string }) {
  const s = STAGE[status] || { label: status, cls: 'bg-[#f1f5f9] text-[#475569]' }
  return (
    <span className={`inline-flex rounded-lg px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide whitespace-nowrap ${s.cls}`}>
      {s.label}
    </span>
  )
}

export function humanRating(review: PerformanceReview) {
  return review.calibration?.ratingAfter ?? review.reviewerAssessment?.rating ?? review.managerAssessment?.rating ?? 0
}

const ACTION_LABEL: Record<Exclude<ViewerAction, null | 'PUBLISH'>, { label: string; mode: ReviewFormMode }> = {
  SELF: { label: 'Write self review', mode: 'SELF' },
  MANAGER: { label: 'Rate now', mode: 'MANAGER' },
  REVIEWER: { label: 'Review now', mode: 'REVIEWER' },
  ACKNOWLEDGE: { label: 'Respond', mode: 'ACKNOWLEDGE' },
}

function ScoreCell({ review }: { review: PerformanceReview }) {
  if (review.resultHidden) {
    return <span className="text-ds-caption text-ds-neutral-500">Shown after HR publishes</span>
  }
  const m = review.metrics
  const done = review.status === 'Completed'
  const score = done ? m.finalScore : m.breakdown?.provisionalScore ?? m.finalScore
  const rating = humanRating(review)
  return (
    <div className="flex flex-col items-end">
      <span className="text-ds-body font-bold text-ds-brand-green">{score}</span>
      <span className="text-[10px] font-medium text-ds-neutral-500">
        {done ? m.category : 'System score'}
        {rating ? ` · Rated ${rating}/5` : ''}
      </span>
    </div>
  )
}

export function ReviewList({
  reviews,
  showEmployee,
  isHr,
  onAction,
  onDetails,
}: {
  reviews: PerformanceReview[]
  showEmployee: boolean
  isHr?: boolean
  onAction: (review: PerformanceReview, mode: ReviewFormMode) => void
  onDetails: (review: PerformanceReview) => void
}) {
  const { pageItems: pagedReviews, paginationProps } = useClientPagination(reviews)

  if (reviews.length === 0) {
    return <div className="py-8 text-center text-ds-body text-ds-neutral-500">Nothing here yet.</div>
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-ds-neutral-200 text-ds-label text-ds-neutral-500">
            {showEmployee ? (
              <th className="px-4 py-3 font-semibold uppercase">Employee</th>
            ) : (
              <th className="px-4 py-3 font-semibold uppercase">Cycle</th>
            )}
            <th className="px-4 py-3 font-semibold uppercase"><span className="inline-flex items-center gap-1.5">Stage<InfoTip id="colStage" /></span></th>
            <th className="px-4 py-3 text-right font-semibold uppercase"><span className="inline-flex items-center gap-1.5">Score<InfoTip id="colScore" /></span></th>
            <th className="px-4 py-3 text-right font-semibold uppercase">Actions</th>
          </tr>
        </thead>
        <tbody>
          {pagedReviews.map((review) => {
            const act = review.viewerAction && review.viewerAction !== 'PUBLISH' ? ACTION_LABEL[review.viewerAction] : null
            const canCalibrate = isHr && review.status === 'Pending HR Publish'
            const canSkip = isHr && review.cycleId && (review.status === 'Pending Self Review' || review.status === 'Pending Reviewer Review')
            return (
              <tr key={review.id} className="border-b border-ds-neutral-100 transition-colors hover:bg-ds-neutral-50">
                <td className="px-4 py-3">
                  {showEmployee ? (
                    <div className="flex items-center gap-3">
                      <div className="flex size-8 items-center justify-center rounded-full bg-ds-brand-navy text-xs font-bold text-white">
                        {(review.employeeName || review.employeeId)
                          .split(' ')
                          .map((n) => n[0])
                          .slice(0, 2)
                          .join('')}
                      </div>
                      <div className="flex flex-col">
                        <span className="text-ds-body-sm font-semibold text-ds-brand-navy">
                          {review.employeeName || review.employeeId}
                        </span>
                        <span className="text-ds-caption text-ds-neutral-500">
                          {[review.department, review.designation].filter(Boolean).join(' · ') || review.employeeId}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col">
                      <span className="text-ds-body-sm font-semibold text-ds-brand-navy">{review.cycle}</span>
                      <span className="text-ds-caption capitalize text-ds-neutral-500">
                        {review.cycleType.replace('_', '-')}
                      </span>
                    </div>
                  )}
                </td>
                <td className="px-4 py-3">
                  <StagePill status={review.status} />
                  {isHr && review.calibration && <div className="mt-1 flex items-center gap-1 text-[10px] text-violet-700">Calibrated by HR<InfoTip id="calibratedFlag" /></div>}
                  {isHr && review.promotionRecommended && <div className="mt-1 flex items-center gap-1 text-[10px] text-emerald-700">Promotion recommended<InfoTip id="promotionFlag" /></div>}
                  {review.acknowledgement && (
                    <div className="mt-1 text-[10px] text-ds-neutral-500">
                      Employee {review.acknowledgement.response === 'AGREE' ? 'agreed' : 'disagreed'}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3 text-right">
                  <ScoreCell review={review} />
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {act && (
                      <Button variant="default" size="sm" onClick={() => onAction(review, act.mode)}>
                        {act.label}
                      </Button>
                    )}
                    {canCalibrate && (
                      <Button variant="outline" size="sm" onClick={() => onAction(review, 'CALIBRATE')}>
                        Calibrate
                      </Button>
                    )}
                    {canCalibrate && (
                      <InfoTip id="calibrate" />
                    )}
                    {canSkip && (
                      <Button variant="outline" size="sm" onClick={() => onAction(review, 'SKIP')}>
                        Skip step
                      </Button>
                    )}
                    {canSkip && (
                      <InfoTip id="skipStep" />
                    )}
                    <Button variant="outline" size="sm" onClick={() => onDetails(review)}>
                      Details
                    </Button>
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <Pagination {...paginationProps} itemLabel="reviews" />
    </div>
  )
}
