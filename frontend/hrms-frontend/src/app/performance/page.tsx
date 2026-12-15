"use client"
import * as React from 'react'
import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { PageHeroBanner, SectionCard, MetricStatCard } from '@hryantra/ui'
import { CheckCircle, ClipboardList, Hourglass, TrendingUp } from 'lucide-react'
import { useStore } from '@/store/StoreProvider'
import { api } from '@/shared/api'
import type { PerformanceReview, ReviewCycle } from '@/modules/performance/types'
import { ReviewList } from '@/modules/performance/components/ReviewList'
import { ReviewFormModal, type ReviewFormMode, type ReviewFormPayload } from '@/modules/performance/components/ReviewFormModal'
import { ReviewDetailModal } from '@/modules/performance/components/ReviewDetailModal'
import { CycleFormModal } from '@/modules/performance/components/CycleFormModal'
import { CyclesPanel } from '@/modules/performance/components/CyclesPanel'
import { GoalsPanel } from '@/modules/performance/components/GoalsPanel'
import { GuidePanel } from '@/modules/performance/components/GuidePanel'
import { WithInfo } from '@/modules/performance/components/InfoTip'
import { PerformanceSetupPanel } from '@/modules/performance/components/PerformanceSetupPanel'
import { PerformanceRelatedNav } from '@/modules/performance/components/PerformanceRelatedNav'

/** Top-level areas — Reviews vs Goals first so they never compete as sibling tabs. */
type Area = 'reviews' | 'goals' | 'cycles' | 'setup' | 'guide'
type ReviewScope = 'mine' | 'team'

function mapLegacyTab(raw: string | null): { area: Area; scope?: ReviewScope } | null {
  if (!raw) return null
  if (raw === 'my') return { area: 'reviews', scope: 'mine' }
  if (raw === 'team') return { area: 'reviews', scope: 'team' }
  if (raw === 'goals' || raw === 'cycles' || raw === 'setup' || raw === 'guide') return { area: raw }
  if (raw === 'reviews') return { area: 'reviews' }
  return null
}

export default function PerformancePage() {
  return (
    <Suspense fallback={null}>
      <PerformanceContent />
    </Suspense>
  )
}

function PerformanceContent() {
  const {
    performanceReviews,
    currentUserRole,
    activeEmployeeId,
    refreshPerformanceReviews,
    submitSelfReview,
    submitManagerReview,
    submitReviewerReview,
    calibratePerformanceReview,
    acknowledgePerformanceReview,
    skipPerformanceStage,
    refreshPerformanceReview,
  } = useStore()
  const params = useSearchParams()
  const isHr = currentUserRole === 'HR' || currentUserRole === 'Superadmin'

  const [cycles, setCycles] = React.useState<ReviewCycle[]>([])
  const [area, setArea] = React.useState<Area | null>(null)
  const [reviewScope, setReviewScope] = React.useState<ReviewScope | null>(null)
  const [notice, setNotice] = React.useState<{ type: 'success' | 'error'; message: string } | null>(null)
  const [form, setForm] = React.useState<{ review: PerformanceReview; mode: ReviewFormMode } | null>(null)
  const [detailId, setDetailId] = React.useState<string | null>(null)
  const [cycleForm, setCycleForm] = React.useState<{ cycle: ReviewCycle | null } | null>(null)
  const [loaded, setLoaded] = React.useState(false)
  const openedFromLink = React.useRef(false)

  const notify = React.useCallback((type: 'success' | 'error', message: string) => setNotice({ type, message }), [])

  const loadCycles = React.useCallback(async () => {
    try {
      const res = await api.performance.listCycles()
      setCycles(Array.isArray(res?.data) ? res.data : [])
    } catch (err) {
      console.error(err)
    }
  }, [])

  React.useEffect(() => {
    let alive = true
    Promise.all([loadCycles(), refreshPerformanceReviews()]).finally(() => alive && setLoaded(true))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const reload = React.useCallback(async () => {
    await Promise.all([loadCycles(), refreshPerformanceReviews()])
  }, [loadCycles, refreshPerformanceReviews])

  const [templatesCount, setTemplatesCount] = React.useState<number | null>(null)
  const loadTemplatesCount = React.useCallback(async () => {
    try {
      const res = await api.performance.listTemplates()
      setTemplatesCount(Array.isArray(res?.data) ? res.data.length : 0)
    } catch {
      setTemplatesCount(null)
    }
  }, [])

  const myReviews = performanceReviews.filter((r) => r.employeeId === activeEmployeeId)
  const teamReviews = performanceReviews.filter((r) => r.employeeId !== activeEmployeeId)
  const showTeam = currentUserRole !== 'Employee' || teamReviews.length > 0

  const waitingForMe = performanceReviews.filter((r) => r.viewerAction && r.viewerAction !== 'PUBLISH').length
  const myWaiting = myReviews.filter((r) => r.viewerAction).length
  const teamWaiting = teamReviews.filter((r) => r.viewerAction && r.viewerAction !== 'PUBLISH').length
  const inProgress = performanceReviews.filter((r) => r.status !== 'Completed').length
  const published = performanceReviews.filter((r) => r.status === 'Completed')
  const avgScore = published.length
    ? Math.round(published.reduce((s, r) => s + (r.metrics?.finalScore || 0), 0) / published.length)
    : 0

  const goalSettingNow = cycles.some((c) => c.goalsEnabled && c.status === 'GOAL_SETTING')

  const defaultArea: Area = isHr
    ? 'cycles'
    : waitingForMe > 0 && showTeam && teamReviews.length
      ? 'reviews'
      : waitingForMe === 0 && goalSettingNow
        ? 'goals'
        : 'reviews'

  const defaultScope: ReviewScope =
    showTeam && (teamWaiting > 0 || (waitingForMe > 0 && teamReviews.length > 0 && myWaiting === 0)) ? 'team' : 'mine'

  const fromUrl = mapLegacyTab(params.get('tab'))
  const activeArea: Area = (() => {
    const next = area ?? fromUrl?.area ?? defaultArea
    if ((next === 'cycles' || next === 'setup') && !isHr) return 'reviews'
    return next
  })()
  const activeScope: ReviewScope = (() => {
    const next = reviewScope ?? fromUrl?.scope ?? defaultScope
    if (next === 'team' && !showTeam) return 'mine'
    return next
  })()

  const jump = React.useCallback((next: Area, scope?: ReviewScope) => {
    setArea(next)
    if (scope) setReviewScope(scope)
    else if (next === 'reviews' && showTeam && teamWaiting > myWaiting) setReviewScope('team')
  }, [showTeam, teamWaiting, myWaiting])

  React.useEffect(() => {
    if (isHr && activeArea === 'cycles') loadTemplatesCount()
  }, [isHr, activeArea, loadTemplatesCount])

  React.useEffect(() => {
    const id = params.get('review')
    if (!id || !loaded || openedFromLink.current) return
    const review = performanceReviews.find((r) => r.id === id)
    if (!review) return
    openedFromLink.current = true
    setArea('reviews')
    setReviewScope(review.employeeId === activeEmployeeId ? 'mine' : 'team')
    const map: Record<string, ReviewFormMode> = { SELF: 'SELF', MANAGER: 'MANAGER', REVIEWER: 'REVIEWER', ACKNOWLEDGE: 'ACKNOWLEDGE' }
    if (review.viewerAction && map[review.viewerAction]) setForm({ review, mode: map[review.viewerAction] })
    else setDetailId(id)
  }, [params, loaded, performanceReviews, activeEmployeeId])

  const detailReview = detailId ? performanceReviews.find((r) => r.id === detailId) || null : null

  const handleSubmit = async (review: PerformanceReview, mode: ReviewFormMode, payload: ReviewFormPayload) => {
    if (mode === 'SELF') await submitSelfReview(review.id, payload.rating!, payload.comments, payload.items)
    else if (mode === 'MANAGER') {
      await submitManagerReview(review.id, payload.rating!, payload.comments, {
        items: payload.items,
        recommendPromotion: payload.recommendPromotion,
        promotionComment: payload.promotionComment,
      })
    } else if (mode === 'REVIEWER') await submitReviewerReview(review.id, payload.rating!, payload.comments)
    else if (mode === 'CALIBRATE') await calibratePerformanceReview(review.id, payload.rating!, payload.comments)
    else if (mode === 'ACKNOWLEDGE') await acknowledgePerformanceReview(review.id, payload.response!, payload.comments)
    else await skipPerformanceStage(review.id, payload.comments)
    notify(
      'success',
      mode === 'SKIP'
        ? 'Step skipped.'
        : mode === 'ACKNOWLEDGE'
          ? 'Your response was sent.'
          : mode === 'CALIBRATE'
            ? 'Rating calibrated.'
            : 'Review submitted.'
    )
  }

  const saveCycle = async (data: any) => {
    if (cycleForm?.cycle) await api.performance.updateCycle(cycleForm.cycle.id, data)
    else await api.performance.createCycle(data)
    notify('success', cycleForm?.cycle ? 'Cycle updated.' : 'Cycle created. Start it when you are ready.')
    await loadCycles()
  }

  const dateEyebrow = React.useMemo(
    () =>
      new Date()
        .toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
        .toUpperCase(),
    []
  )

  const primaryNav: { key: Area; label: string; hint: string; count?: number }[] = [
    {
      key: 'reviews',
      label: 'Reviews',
      hint: 'Automated score',
      count: waitingForMe || undefined,
    },
    {
      key: 'goals',
      label: 'Goals',
      hint: 'Assign KRAs',
    },
    ...(isHr
      ? [
          { key: 'cycles' as Area, label: 'Cycles', hint: 'Run appraisal' },
          { key: 'setup' as Area, label: 'Setup', hint: 'Templates' },
        ]
      : []),
    { key: 'guide', label: 'Help', hint: 'How it works' },
  ]

  const shownReviews = activeScope === 'team' ? teamReviews : myReviews

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5 px-6 py-6 pb-10">
      <PageHeroBanner
        compact
        eyebrow={dateEyebrow}
        title="Performance"
        description="Reviews = automated score. Goals = what managers assign. Linked to Feedback, 9-Box and Comp for one review track."
      />

      <PerformanceRelatedNav />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <WithInfo id="statWaiting">
          <MetricStatCard label="Waiting for you" value={waitingForMe} subtitle="Needs your action" tone="amber" icon={ClipboardList} />
        </WithInfo>
        <WithInfo id="statInProgress">
          <MetricStatCard label="In progress" value={inProgress} subtitle="Not published yet" tone="blue" icon={Hourglass} />
        </WithInfo>
        <WithInfo id="statPublished">
          <MetricStatCard label="Published" value={published.length} subtitle="Final results" tone="mint" icon={CheckCircle} />
        </WithInfo>
        <WithInfo id="statAvg">
          <MetricStatCard label="Avg score" value={avgScore || '—'} subtitle="Out of 100" tone="indigo" icon={TrendingUp} />
        </WithInfo>
      </div>

      {notice && (
        <div
          className={`flex items-start justify-between gap-4 rounded-lg border px-4 py-3 text-ds-body-sm ${
            notice.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          <span>{notice.message}</span>
          <button type="button" className="font-semibold" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      {/* Primary areas — Reviews vs Goals are the only day-to-day choices */}
      <div className="flex flex-wrap gap-2">
        {primaryNav.map((item) => {
          const on = activeArea === item.key
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => jump(item.key)}
              className={`rounded-xl border px-4 py-3 text-left transition-colors ${
                on
                  ? 'border-ds-brand-navy bg-ds-brand-navy text-white'
                  : 'border-ds-neutral-200 bg-white text-ds-neutral-700 hover:border-ds-brand-navy/40'
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="text-ds-body-sm font-bold">{item.label}</span>
                {item.count ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      on ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {item.count}
                  </span>
                ) : null}
              </div>
              <div className={`mt-0.5 text-ds-caption ${on ? 'text-white/80' : 'text-ds-neutral-500'}`}>{item.hint}</div>
            </button>
          )
        })}
      </div>

      {activeArea === 'reviews' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-ds-neutral-200 bg-white p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-ds-body font-bold text-ds-brand-navy">Automated reviews</h2>
                <p className="mt-1 max-w-2xl text-ds-body-sm text-ds-neutral-600">
                  Cycle score from segments HR included — typically Performance 50%, Behaviour 30%, Attendance 20%.
                  Goals you assign live under <span className="font-semibold">Goals</span>, not here.
                </p>
              </div>
              {showTeam && (
                <div className="flex rounded-lg border border-ds-neutral-200 p-1">
                  <button
                    type="button"
                    onClick={() => setReviewScope('mine')}
                    className={`rounded-md px-3 py-1.5 text-ds-body-sm font-semibold ${
                      activeScope === 'mine' ? 'bg-ds-brand-navy text-white' : 'text-ds-neutral-600 hover:text-ds-brand-navy'
                    }`}
                  >
                    Mine{myWaiting ? ` (${myWaiting})` : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewScope('team')}
                    className={`rounded-md px-3 py-1.5 text-ds-body-sm font-semibold ${
                      activeScope === 'team' ? 'bg-ds-brand-navy text-white' : 'text-ds-neutral-600 hover:text-ds-brand-navy'
                    }`}
                  >
                    Team{teamWaiting ? ` (${teamWaiting})` : ''}
                  </button>
                </div>
              )}
            </div>
          </div>

          <SectionCard title={activeScope === 'team' ? 'Team reviews' : 'My reviews'}>
            {loaded && shownReviews.length === 0 ? (
              <div className="py-8 text-center text-ds-body text-ds-neutral-500">
                {activeScope === 'team'
                  ? 'No team reviews yet. They appear when HR starts a cycle.'
                  : 'No reviews yet. They appear when HR starts a cycle.'}
              </div>
            ) : (
              <ReviewList
                reviews={shownReviews}
                showEmployee={activeScope === 'team'}
                isHr={isHr && activeScope === 'team'}
                onAction={(review, mode) => setForm({ review, mode })}
                onDetails={(review) => setDetailId(review.id)}
              />
            )}
          </SectionCard>
        </div>
      )}

      {activeArea === 'goals' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
            <h2 className="text-ds-body font-bold text-ds-brand-navy">Intentional goals</h2>
            <p className="mt-1 max-w-2xl text-ds-body-sm text-ds-neutral-700">
              Managers and PMs assign individual, team, project, sprint or quarter goals here. This is separate from the
              automated review list. When Performance is included in a cycle, these goals are rated inside that review.
            </p>
          </div>
          <GoalsPanel
            cycles={cycles}
            isHr={isHr}
            showTeamByDefault={showTeam && currentUserRole !== 'Employee'}
            onNotify={notify}
            onChanged={loadCycles}
          />
        </div>
      )}

      {activeArea === 'setup' && isHr && <PerformanceSetupPanel onNotify={notify} />}

      {activeArea === 'guide' && (
        <GuidePanel
          role={currentUserRole}
          onJump={(t) => {
            const mapped = mapLegacyTab(t)
            if (mapped) jump(mapped.area, mapped.scope)
          }}
        />
      )}

      {activeArea === 'cycles' && isHr && (
        <CyclesPanel
          cycles={cycles}
          reviews={performanceReviews}
          onCreate={() => setCycleForm({ cycle: null })}
          onEdit={(cycle) => setCycleForm({ cycle })}
          onChanged={reload}
          onNotify={notify}
          onAction={(review, mode) => setForm({ review, mode })}
          onDetails={(review) => setDetailId(review.id)}
          templatesCount={templatesCount}
          onJump={(t) => {
            const mapped = mapLegacyTab(t)
            if (mapped) jump(mapped.area, mapped.scope)
          }}
        />
      )}

      {form && (
        <ReviewFormModal
          review={form.review}
          mode={form.mode}
          onClose={() => setForm(null)}
          onSubmit={(payload) => handleSubmit(form.review, form.mode, payload)}
        />
      )}

      {detailReview && (
        <ReviewDetailModal
          review={detailReview}
          canRefresh={currentUserRole !== 'Employee'}
          onRefresh={() => refreshPerformanceReview(detailReview.id)}
          onClose={() => setDetailId(null)}
        />
      )}

      {cycleForm && (
        <CycleFormModal cycle={cycleForm.cycle} onClose={() => setCycleForm(null)} onSave={saveCycle} />
      )}
    </div>
  )
}
