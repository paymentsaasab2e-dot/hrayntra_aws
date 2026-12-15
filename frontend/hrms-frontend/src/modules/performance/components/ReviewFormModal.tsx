"use client"
import * as React from 'react'
import { Button, Textarea } from '@hryantra/ui'
import { RATING_LABELS, type PerformanceReview, type ReviewItem } from '../types'
import { ModalShell, FieldLabel } from './ModalShell'
import { RatingPicker, RatingBadge } from './RatingPicker'
import { InfoTip } from './InfoTip'
import { ReviewContextPanel } from './ReviewContextPanel'

export type ReviewFormMode = 'SELF' | 'MANAGER' | 'REVIEWER' | 'CALIBRATE' | 'ACKNOWLEDGE' | 'SKIP'

export interface ReviewFormPayload {
  rating?: number
  comments: string
  response?: 'AGREE' | 'DISAGREE'
  items?: { refId: string; rating?: number; comment?: string; notApplicable?: boolean }[]
  recommendPromotion?: boolean
  promotionComment?: string
}

const MIN = 10
const EXTREME = 40

const COPY: Record<ReviewFormMode, { title: string; hint: string; button: string; label: string }> = {
  SELF: {
    title: 'Self review',
    hint: 'Rate yourself on each goal and competency, then give an overall rating with examples. Your manager will see this.',
    button: 'Submit self review',
    label: 'Your overall comments',
  },
  MANAGER: {
    title: 'Manager review',
    hint: 'Rate each item, then give the overall rating based on the whole cycle. System data is shown for reference.',
    button: 'Submit manager review',
    label: 'Your overall feedback',
  },
  REVIEWER: {
    title: 'Reviewing manager',
    hint: 'Confirm or adjust the rating. Your rating becomes the final one if it differs.',
    button: 'Submit review',
    label: 'Your comments',
  },
  CALIBRATE: {
    title: 'Calibrate rating',
    hint: 'HR can adjust the final rating after comparing across the team. The reason is recorded. The employee will not see this note.',
    button: 'Save calibrated rating',
    label: 'Reason for change',
  },
  ACKNOWLEDGE: {
    title: 'Your response',
    hint: 'Let HR know whether you agree with this result.',
    button: 'Send response',
    label: 'Comment',
  },
  SKIP: {
    title: 'Skip this step',
    hint: 'Move the review forward without this step. The reason is recorded on the review.',
    button: 'Skip step',
    label: 'Reason',
  },
}

const KIND_LABEL: Record<ReviewItem['kind'], string> = {
  GOAL: 'Goals / KRAs (Performance)',
  COMPETENCY: 'Behaviour / Competencies',
  VALUE: 'Values',
  CUSTOM: 'Custom segments',
}

interface ItemDraft {
  rating: number
  comment: string
  notApplicable: boolean
}

function currentRating(review: PerformanceReview) {
  const c = review.calibration?.ratingAfter
  return c || review.reviewerAssessment?.rating || review.managerAssessment?.rating || 0
}

export function ReviewFormModal({
  review,
  mode,
  onClose,
  onSubmit,
}: {
  review: PerformanceReview
  mode: ReviewFormMode
  onClose: () => void
  /** Return normally on success; throw to show the message. */
  onSubmit: (payload: ReviewFormPayload) => Promise<void>
}) {
  const copy = COPY[mode]
  const needsRating = mode === 'SELF' || mode === 'MANAGER' || mode === 'REVIEWER' || mode === 'CALIBRATE'
  const ratesItems = (mode === 'SELF' || mode === 'MANAGER') && (review.items?.length || 0) > 0
  const [rating, setRating] = React.useState(
    mode === 'REVIEWER' ? review.managerAssessment?.rating || 0 : mode === 'CALIBRATE' ? currentRating(review) : 0
  )
  const [response, setResponse] = React.useState<'AGREE' | 'DISAGREE'>('AGREE')
  const [comments, setComments] = React.useState('')
  const [promotion, setPromotion] = React.useState(false)
  const [promotionComment, setPromotionComment] = React.useState('')
  const [error, setError] = React.useState('')
  const [saving, setSaving] = React.useState(false)

  const [drafts, setDrafts] = React.useState<Record<string, ItemDraft>>(() => {
    const out: Record<string, ItemDraft> = {}
    for (const item of review.items || []) {
      out[item.refId] =
        mode === 'SELF'
          ? { rating: item.selfRating || 0, comment: item.selfComment || '', notApplicable: false }
          : { rating: item.managerRating || 0, comment: item.managerComment || '', notApplicable: !!item.notApplicable }
    }
    return out
  })
  const setDraft = (refId: string, patch: Partial<ItemDraft>) =>
    setDrafts((prev) => ({ ...prev, [refId]: { ...prev[refId], ...patch } }))

  const commentOptional = mode === 'ACKNOWLEDGE' && response === 'AGREE'
  const extreme = needsRating && mode !== 'CALIBRATE' && (rating === 1 || rating === 5)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    const text = comments.trim()
    if (needsRating && !rating) return setError('Choose a rating from 1 to 5')

    let items: ReviewFormPayload['items']
    if (ratesItems) {
      items = []
      for (const item of review.items || []) {
        const d = drafts[item.refId]
        if (mode === 'MANAGER' && item.kind === 'GOAL' && d.notApplicable) {
          if (d.comment.trim().length < MIN) return setError(`Explain why "${item.title}" is not applicable`)
          items.push({ refId: item.refId, notApplicable: true, comment: d.comment.trim() })
          continue
        }
        if (!d.rating) return setError(`Rate "${item.title}" from 1 to 5`)
        if ((d.rating === 1 || d.rating === 5) && mode === 'MANAGER' && d.comment.trim().length < MIN) {
          return setError(`Add a short comment for the rating of ${d.rating} on "${item.title}"`)
        }
        items.push({ refId: item.refId, rating: d.rating, comment: d.comment.trim() })
      }
    }

    if (!commentOptional && text.length < MIN) return setError(`Please write at least ${MIN} characters`)
    if (extreme && text.length < EXTREME) {
      return setError(`A rating of ${rating} needs a detailed justification (at least ${EXTREME} characters)`)
    }
    if (mode === 'MANAGER' && promotion && promotionComment.trim().length < MIN) {
      return setError('Give a reason for the promotion recommendation (at least 10 characters)')
    }

    setSaving(true)
    try {
      await onSubmit({
        rating: needsRating ? rating : undefined,
        comments: text,
        response: mode === 'ACKNOWLEDGE' ? response : undefined,
        items,
        ...(mode === 'MANAGER'
          ? { recommendPromotion: promotion, promotionComment: promotion ? promotionComment.trim() : undefined }
          : {}),
      })
      onClose()
    } catch (err: any) {
      setError(err?.message || 'Could not save. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const metrics = review.metrics
  const taskNA = metrics?.breakdown?.taskApplicable === false
  const kinds = (['GOAL', 'COMPETENCY', 'VALUE', 'CUSTOM'] as const).filter((k) => (review.items || []).some((i) => i.kind === k))

  return (
    <ModalShell
      title={copy.title}
      subtitle={`${review.employeeName || review.employeeId} - ${review.cycle}`}
      onClose={onClose}
    >
      <form onSubmit={submit} className="space-y-4">
        <p className="text-ds-body-sm text-ds-neutral-600">{copy.hint}</p>

        {(mode === 'MANAGER' || mode === 'REVIEWER' || mode === 'CALIBRATE') && review.employeeId && (
          <ReviewContextPanel employeeId={review.employeeId} employeeName={review.employeeName} />
        )}

        {(mode === 'MANAGER' || mode === 'REVIEWER' || mode === 'CALIBRATE') && (
          <div className="rounded-lg border border-ds-neutral-200 bg-ds-neutral-50 p-3 space-y-2">
            <div className="grid grid-cols-3 gap-2 text-center">
              <Stat label="Tasks" value={taskNA ? 'N/A' : metrics?.taskScore} />
              <Stat label="Attendance" value={metrics?.attendanceScore} />
              <Stat label="System score" value={metrics?.breakdown?.provisionalScore ?? metrics?.finalScore} />
            </div>
            {review.selfAssessment && (
              <div className="text-ds-body-sm">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Employee self review</span>
                  <RatingBadge rating={review.selfAssessment.rating} />
                </div>
                <p className="text-ds-neutral-600 mt-1">&ldquo;{review.selfAssessment.comments}&rdquo;</p>
              </div>
            )}
            {(mode === 'REVIEWER' || mode === 'CALIBRATE') && review.managerAssessment && (
              <div className="text-ds-body-sm border-t pt-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Manager review</span>
                  <RatingBadge rating={review.managerAssessment.rating} />
                </div>
                <p className="text-ds-neutral-600 mt-1">&ldquo;{review.managerAssessment.feedback}&rdquo;</p>
                {review.promotionRecommended && (
                  <p className="mt-1 text-ds-caption text-emerald-700">
                    Promotion recommended: {review.promotionComment}
                  </p>
                )}
              </div>
            )}
            {mode === 'CALIBRATE' && review.reviewerAssessment && (
              <div className="text-ds-body-sm border-t pt-2 flex items-center justify-between">
                <span className="font-semibold">Reviewing manager</span>
                <RatingBadge rating={review.reviewerAssessment.rating} />
              </div>
            )}
          </div>
        )}

        {ratesItems &&
          kinds.map((kind) => (
            <div key={kind}>
              <FieldLabel>
                <span className="inline-flex items-center gap-1.5">
                  {KIND_LABEL[kind]}
                  <InfoTip id="itemRating" />
                </span>
              </FieldLabel>
              <div className="space-y-2">
                {(review.items || [])
                  .filter((i) => i.kind === kind)
                  .map((item) => {
                    const d = drafts[item.refId]
                    const na = mode === 'MANAGER' && item.kind === 'GOAL' && d.notApplicable
                    return (
                      <div key={item.refId} className="rounded-lg border border-ds-neutral-200 p-3 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-ds-body-sm font-semibold">{item.title}</div>
                            {item.detail && <div className="text-ds-caption text-ds-neutral-500">{item.detail}</div>}
                          </div>
                          {item.kind === 'GOAL' && (
                            <div className="text-right text-ds-caption text-ds-neutral-500 shrink-0">
                              <div>Weight {item.weight}%</div>
                              <div>Progress {item.progress ?? 0}%</div>
                            </div>
                          )}
                        </div>
                        {mode === 'MANAGER' && item.selfRating ? (
                          <div className="text-ds-caption text-ds-neutral-600">
                            Self: {item.selfRating}/5 {item.selfComment ? `- ${item.selfComment}` : ''}
                          </div>
                        ) : null}
                        {!na && <MiniRating value={d.rating} onChange={(v) => setDraft(item.refId, { rating: v })} disabled={saving} />}
                        {mode === 'MANAGER' && item.kind === 'GOAL' && (
                          <label className="flex items-center gap-2 text-ds-caption text-ds-neutral-600">
                            <input
                              type="checkbox"
                              checked={d.notApplicable}
                              onChange={(e) => setDraft(item.refId, { notApplicable: e.target.checked })}
                              disabled={saving}
                            />
                            Not applicable (goal dropped or changed during the year)
                            <InfoTip id="notApplicable" />
                          </label>
                        )}
                        <input
                          value={d.comment}
                          onChange={(e) => setDraft(item.refId, { comment: e.target.value })}
                          disabled={saving}
                          placeholder={
                            na
                              ? 'Why is this not applicable?'
                              : mode === 'MANAGER' && (d.rating === 1 || d.rating === 5)
                                ? 'Comment required for 1 or 5'
                                : 'Comment (optional)'
                          }
                          className="w-full rounded-md border border-ds-neutral-200 px-2 py-1.5 text-ds-body-sm"
                        />
                      </div>
                    )
                  })}
              </div>
            </div>
          ))}

        {needsRating && (
          <div>
            <FieldLabel>
              <span className="inline-flex items-center gap-1.5">
                {mode === 'CALIBRATE' ? 'Final rating' : ratesItems ? 'Overall rating' : 'Rating'}
                <InfoTip id={mode === 'CALIBRATE' ? 'calibrate' : 'overallRating'} />
              </span>
            </FieldLabel>
            <RatingPicker value={rating} onChange={setRating} disabled={saving} />
          </div>
        )}

        {mode === 'MANAGER' && (
          <div className="rounded-lg border border-ds-neutral-200 p-3 space-y-2">
            <label className="flex items-center gap-2 text-ds-body-sm font-medium">
              <input type="checkbox" checked={promotion} onChange={(e) => setPromotion(e.target.checked)} disabled={saving} />
              Recommend for promotion
              <InfoTip id="recommendPromotion" />
            </label>
            {promotion && (
              <Textarea
                rows={2}
                value={promotionComment}
                onChange={(e) => setPromotionComment(e.target.value)}
                disabled={saving}
                placeholder="Why is this person ready for the next level? (visible to HR only)"
              />
            )}
          </div>
        )}

        {mode === 'ACKNOWLEDGE' && (
          <div className="flex gap-2">
            {(['AGREE', 'DISAGREE'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setResponse(r)}
                className={`flex-1 rounded-lg border px-3 py-2 text-ds-body-sm font-semibold ${
                  response === r
                    ? 'border-ds-brand-navy bg-ds-brand-navy text-white'
                    : 'border-ds-neutral-200 bg-white text-ds-neutral-700'
                }`}
              >
                {r === 'AGREE' ? 'I agree' : 'I disagree'}
              </button>
            ))}
          </div>
        )}

        <div>
          <FieldLabel>
            {copy.label}
            {commentOptional ? ' (optional)' : ''}
          </FieldLabel>
          <Textarea
            rows={4}
            value={comments}
            onChange={(e) => setComments(e.target.value)}
            disabled={saving}
            placeholder={extreme ? 'Give specific examples to justify this rating' : 'Write a few lines...'}
          />
          {extreme && (
            <p className="text-ds-caption text-amber-700 mt-1">
              Ratings of 1 or 5 need at least {EXTREME} characters of justification.
            </p>
          )}
        </div>

        {error && <p className="text-ds-body-sm text-red-600">{error}</p>}

        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="default" disabled={saving}>
            {saving ? 'Saving...' : copy.button}
          </Button>
        </div>
      </form>
    </ModalShell>
  )
}

function MiniRating({ value, onChange, disabled }: { value: number; onChange: (v: number) => void; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          disabled={disabled}
          onClick={() => onChange(n)}
          title={RATING_LABELS[n]}
          className={`rounded-md border px-2.5 py-1 text-ds-caption font-semibold transition-colors ${
            value === n
              ? 'border-ds-brand-navy bg-ds-brand-navy text-white'
              : 'border-ds-neutral-200 bg-white text-ds-neutral-700 hover:border-ds-brand-navy/40'
          } disabled:opacity-50`}
        >
          {n} <span className="font-normal hidden sm:inline">{RATING_LABELS[n]}</span>
        </button>
      ))}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <div className="text-lg font-bold text-ds-brand-navy">{value ?? '-'}</div>
      <div className="text-[10px] uppercase tracking-wide text-ds-neutral-500">{label}</div>
    </div>
  )
}
