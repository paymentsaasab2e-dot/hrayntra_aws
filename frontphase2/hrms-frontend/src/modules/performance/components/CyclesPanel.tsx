"use client"
import { hrmsConfirm } from '@/shared/HrmsDialogHost'
import * as React from 'react'
import Link from 'next/link'
import { Button } from '@hryantra/ui'
import { api } from '@/shared/api'
import type { CycleSummary, PerformanceReview, ReviewCycle } from '../types'
import { RATING_LABELS } from '../types'
import { ReviewList } from './ReviewList'
import type { ReviewFormMode } from './ReviewFormModal'
import { InfoTip } from './InfoTip'
import { SetupChecklist } from './SetupChecklist'
import type { HelpId } from '../help'

/** One plain sentence telling HR what to do next for this cycle. */
function nextStep(c: ReviewCycle, cycleReviews: PerformanceReview[]): string {
  const count = (s: string) => cycleReviews.filter((r) => r.status === s).length
  switch (c.status) {
    case 'DRAFT':
      return c.goalsEnabled
        ? 'Next: click "Open goal setting" so employees can write their goals. (You can also skip goals and start reviews right away.)'
        : 'Next: click "Start cycle" to create a review for every eligible employee.'
    case 'GOAL_SETTING':
      return 'Goal setting is open. Use "Send goal reminders" for people who have not submitted. When goals are approved, click "Start reviews". Goals that are not approved by then are left out.'
    case 'IN_PROGRESS': {
      const ready = count('Pending HR Publish')
      const waiting = cycleReviews.length - ready - count('Completed')
      if (!cycleReviews.length) return 'Reviews are in progress. Click "View progress" to see where each one is.'
      if (waiting > 0) {
        return `${waiting} review(s) are still with employees or managers: use "Send reminders". ${ready} are ready for you: open "View progress", calibrate if needed, then "Publish results".`
      }
      return ready > 0
        ? `All ${ready} review(s) are ready. Open "View progress", calibrate if needed, then click "Publish results".`
        : 'Everything is published. Click "Close cycle" when employee responses are in.'
    }
    case 'PUBLISHED':
      return 'Results are out. Employees can agree or disagree. Next on the track: refresh 9-Box placements and generate Comp merit recommendations, then Close cycle when responses are in.'
    default:
      return 'This cycle is closed. Nothing more to do.'
  }
}

const STATUS_HELP: Record<string, HelpId> = {
  DRAFT: 'cycleDraft',
  GOAL_SETTING: 'cycleGoalSetting',
  IN_PROGRESS: 'cycleInProgress',
  PUBLISHED: 'cyclePublished',
  CLOSED: 'cycleClosed',
}

const STATUS_STYLE: Record<string, string> = {
  DRAFT: 'bg-[#f1f5f9] text-[#475569]',
  GOAL_SETTING: 'bg-[#fef3c7] text-[#92400e]',
  IN_PROGRESS: 'bg-[#dbeafe] text-[#1d4ed8]',
  PUBLISHED: 'bg-[#ecfdf5] text-[#047857]',
  CLOSED: 'bg-[#f1f5f9] text-[#475569]',
}
const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'Draft',
  GOAL_SETTING: 'Goal setting',
  IN_PROGRESS: 'In progress',
  PUBLISHED: 'Published',
  CLOSED: 'Closed',
}

const GOAL_STATUS_ROWS = [
  { key: 'NOT_STARTED', label: 'Not started', tone: 'bg-ds-neutral-300' },
  { key: 'DRAFT', label: 'Drafting', tone: 'bg-amber-400' },
  { key: 'SUBMITTED', label: 'Awaiting approval', tone: 'bg-blue-500' },
  { key: 'CHANGES_REQUESTED', label: 'Changes requested', tone: 'bg-red-400' },
  { key: 'APPROVED', label: 'Approved', tone: 'bg-emerald-500' },
  { key: 'LOCKED', label: 'Locked (cycle started)', tone: 'bg-emerald-700' },
]

const fmtDate = (v?: string | null) =>
  v ? new Date(v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—'

function Bar({ label, value, total, tone = 'bg-ds-brand-navy' }: { label: string; value: number; total: number; tone?: string }) {
  const pct = total ? Math.round((value / total) * 100) : 0
  return (
    <div className="flex items-center gap-3 text-ds-body-sm">
      <span className="w-40 shrink-0 text-ds-neutral-600">{label}</span>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-ds-neutral-100">
        <div className={`h-full ${tone}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="w-12 text-right font-semibold text-ds-brand-navy">{value}</span>
    </div>
  )
}

function GoalSheetBars({ summary }: { summary: CycleSummary }) {
  if (!summary.goals) return null
  const goals = summary.goals
  return (
    <>
      <h4 className="flex items-center gap-1.5 text-ds-label font-semibold uppercase text-ds-neutral-500">
        Goal sheets ({goals.eligible} employees)
        <InfoTip id="goalSheets" />
      </h4>
      {GOAL_STATUS_ROWS.map((row) => (
        <Bar key={row.key} label={row.label} value={goals.byStatus[row.key] || 0} total={Math.max(1, goals.eligible)} tone={row.tone} />
      ))}
    </>
  )
}

export function CyclesPanel({
  cycles,
  reviews,
  onEdit,
  onCreate,
  onChanged,
  onNotify,
  onAction,
  onDetails,
  templatesCount,
  onJump,
}: {
  templatesCount: number | null
  onJump: (tab: 'setup' | 'cycles' | 'goals' | 'guide') => void
  cycles: ReviewCycle[]
  reviews: PerformanceReview[]
  onEdit: (cycle: ReviewCycle) => void
  onCreate: () => void
  onChanged: () => Promise<void>
  onNotify: (type: 'success' | 'error', message: string) => void
  onAction: (review: PerformanceReview, mode: ReviewFormMode) => void
  onDetails: (review: PerformanceReview) => void
}) {
  const [openId, setOpenId] = React.useState<string | null>(null)
  const [summary, setSummary] = React.useState<CycleSummary | null>(null)
  const [busy, setBusy] = React.useState<string | null>(null)

  const loadSummary = React.useCallback(async (id: string) => {
    try {
      const res = await api.performance.cycleSummary(id)
      setSummary(res?.data || res)
    } catch (err: any) {
      onNotify('error', err?.message || 'Could not load cycle progress')
    }
  }, [onNotify])

  React.useEffect(() => {
    if (openId) loadSummary(openId)
    else setSummary(null)
  }, [openId, loadSummary, reviews])

  const run = async (key: string, fn: () => Promise<string>) => {
    setBusy(key)
    try {
      const message = await fn()
      onNotify('success', message)
      await onChanged()
    } catch (err: any) {
      onNotify('error', err?.message || 'Action failed')
    } finally {
      setBusy(null)
    }
  }

  const openGoals = async (c: ReviewCycle) => {
    if (!await hrmsConfirm(`Open goal setting for "${c.name}"? Employees will be asked to draft and submit their goals / KRAs.`)) return
    run(`goals-${c.id}`, async () => {
      const res = await api.performance.openGoalSetting(c.id)
      const d = res?.data || res
      return `Goal setting opened for ${d.eligible} employee(s).`
    })
  }

  const startCycle = async (c: ReviewCycle) => {
    const warn = c.goalsEnabled && c.status === 'DRAFT' ? ' Goal setting was skipped, so reviews will start without Goals / KRAs.' : ''
    if (!await hrmsConfirm(`Start "${c.name}"? Reviews will be created for all eligible employees and they will be notified. Goals and rating weights are frozen once started.${warn}`)) return
    run(`start-${c.id}`, async () => {
      const res = await api.performance.startCycle(c.id)
      const d = res?.data || res
      const notes = [
        d.withoutGoals ? `${d.withoutGoals} without approved goals` : '',
        d.goalSheetsNotApproved ? `${d.goalSheetsNotApproved} goal sheet(s) were not approved` : '',
        d.noManager ? `${d.noManager} without a reporting manager` : '',
        d.noLogin ? `${d.noLogin} without a login (self review skipped)` : '',
        d.notYetJoined ? `${d.notYetJoined} skipped (joined after cut-off)` : '',
        d.failed ? `${d.failed} failed` : '',
      ].filter(Boolean)
      return `Cycle started — ${d.created} reviews created${notes.length ? `. ${notes.join('; ')}.` : '.'}`
    })
  }

  const remind = (c: ReviewCycle) =>
    run(`remind-${c.id}`, async () => {
      const res = await api.performance.remindCycle(c.id)
      const d = res?.data || res
      return `Reminders sent to ${d.employeesReminded} employee(s), ${d.managersReminded} manager(s), ${d.reviewersReminded} reviewer(s).`
    })

  const publish = async (c: ReviewCycle, ready: number) => {
    if (!await hrmsConfirm(`Publish ${ready} completed review(s)? Employees will see their results and be notified. This cannot be undone.`)) return
    run(`publish-${c.id}`, async () => {
      const res = await api.performance.publishCycle(c.id)
      const d = res?.data || res
      const nb = d.nineBox?.updated ? ` ${d.nineBox.updated} 9-box performance score(s) updated.` : ''
      return `Published ${d.published} review(s).${d.remaining ? ` ${d.remaining} still in progress.` : ' Cycle complete.'}${nb} Next: open 9-Box / Comp Planning from the track strip.`
    })
  }

  const closeCycle = async (c: ReviewCycle) => {
    if (!await hrmsConfirm(`Close "${c.name}"? No further changes or employee responses will be accepted.`)) return
    run(`close-${c.id}`, async () => {
      await api.performance.closeCycle(c.id)
      return 'Cycle closed.'
    })
  }

  const deleteCycle = async (c: ReviewCycle) => {
    if (!await hrmsConfirm(`Delete draft cycle "${c.name}"?`)) return
    run(`delete-${c.id}`, async () => {
      await api.performance.deleteCycle(c.id)
      return 'Draft cycle deleted.'
    })
  }

  return (
    <div className="space-y-4">
      <SetupChecklist cycles={cycles} templatesCount={templatesCount} onCreate={onCreate} onJump={onJump} />

      <div className="flex items-center justify-between">
        <p className="text-ds-body-sm text-ds-neutral-500">Your review cycles. The dark button on each card is the next step.</p>
        <Button variant="default" onClick={onCreate}>
          New review cycle
        </Button>
      </div>

      {cycles.length === 0 && (
        <div className="rounded-xl border border-dashed border-ds-neutral-300 py-12 text-center text-ds-body text-ds-neutral-500">
          No review cycles yet. Create your first cycle (for example, FY annual review) to begin.
        </div>
      )}

      {cycles.map((c) => {
        const cycleReviews = reviews.filter((r) => r.cycleId === c.id)
        const ready = cycleReviews.filter((r) => r.status === 'Pending HR Publish').length
        const open = openId === c.id
        return (
          <div key={c.id} className="rounded-xl border border-ds-neutral-200 bg-white">
            <div className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-ds-heading-sm font-bold text-ds-brand-navy">{c.name}</h3>
                  <span className={`rounded-lg px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ${STATUS_STYLE[c.status]}`}>
                    {STATUS_LABEL[c.status]}
                  </span>
                  <InfoTip id={STATUS_HELP[c.status]} />
                </div>
                <p className="mt-1 text-ds-body-sm text-ds-neutral-500">
                  {c.fiscalYear ? `${c.fiscalYear} · ` : ''}
                  <span className="capitalize">{c.cycleType.replace('_', '-')}</span> · {fmtDate(c.periodStart)} – {fmtDate(c.periodEnd)}
                  {c.reviewCount ? ` · ${c.reviewCount} reviews` : ''}
                </p>
                <p className="text-ds-caption text-ds-neutral-500">
                  Due: self {fmtDate(c.selfReviewDue)} · manager {fmtDate(c.managerReviewDue)}
                  {c.requireReviewer ? ` · reviewer ${fmtDate(c.reviewerDue)}` : ''}
                </p>
                <p className="mt-2 max-w-2xl rounded-md bg-ds-neutral-50 px-3 py-2 text-ds-caption text-ds-neutral-700">
                  {nextStep(c, cycleReviews)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {c.status === 'DRAFT' && (
                  <>
                    <Button variant="outline" size="sm" onClick={() => onEdit(c)}>
                      Edit
                    </Button>
                    <Button variant="outline" size="sm" className="border-red-200 text-red-600 hover:bg-red-50" disabled={!!busy} onClick={() => deleteCycle(c)}>
                      Delete
                    </Button>
                    {c.goalsEnabled && (
                      <>
                        <Button variant="default" size="sm" disabled={!!busy} onClick={() => openGoals(c)}>
                          {busy === `goals-${c.id}` ? 'Opening…' : 'Open goal setting'}
                        </Button>
                        <InfoTip id="openGoals" />
                      </>
                    )}
                    <Button variant={c.goalsEnabled ? 'outline' : 'default'} size="sm" disabled={!!busy} onClick={() => startCycle(c)}>
                      {busy === `start-${c.id}` ? 'Starting…' : c.goalsEnabled ? 'Skip goals and start' : 'Start cycle'}
                    </Button>
                    <InfoTip id={c.goalsEnabled ? 'skipGoals' : 'startCycle'} />
                  </>
                )}
                {c.status === 'GOAL_SETTING' && (
                  <>
                    <Button variant="outline" size="sm" onClick={() => onEdit(c)}>
                      Edit deadlines
                    </Button>
                    <InfoTip id="editDeadlines" />
                    <Button variant="outline" size="sm" disabled={!!busy} onClick={() => remind(c)}>
                      {busy === `remind-${c.id}` ? 'Sending…' : 'Send goal reminders'}
                    </Button>
                    <InfoTip id="remind" />
                    <Button variant="default" size="sm" disabled={!!busy} onClick={() => startCycle(c)}>
                      {busy === `start-${c.id}` ? 'Starting…' : 'Start reviews'}
                    </Button>
                    <InfoTip id="startReviews" />
                  </>
                )}
                {c.status === 'IN_PROGRESS' && (
                  <>
                    <Button variant="outline" size="sm" onClick={() => onEdit(c)}>
                      Edit deadlines
                    </Button>
                    <InfoTip id="editDeadlines" />
                    <Button variant="outline" size="sm" disabled={!!busy} onClick={() => remind(c)}>
                      {busy === `remind-${c.id}` ? 'Sending…' : 'Send reminders'}
                    </Button>
                    <InfoTip id="remind" />
                    <Button variant="default" size="sm" disabled={!!busy || ready === 0} onClick={() => publish(c, ready)}>
                      {busy === `publish-${c.id}` ? 'Publishing…' : `Publish results (${ready})`}
                    </Button>
                    <InfoTip id="publish" />
                  </>
                )}
                {c.status === 'PUBLISHED' && (
                  <div className="flex flex-wrap items-center gap-2 text-ds-caption font-semibold">
                    <Link href="/talent-succession" className="rounded-lg border border-ds-neutral-200 bg-ds-neutral-50 px-2.5 py-1.5 text-ds-brand-navy hover:border-ds-brand-navy/40">
                      Open 9-Box
                    </Link>
                    <Link href="/compensation-planning" className="rounded-lg border border-ds-neutral-200 bg-ds-neutral-50 px-2.5 py-1.5 text-ds-brand-navy hover:border-ds-brand-navy/40">
                      Open Comp Planning
                    </Link>
                  </div>
                )}
                {(c.status === 'IN_PROGRESS' || c.status === 'PUBLISHED' || c.status === 'GOAL_SETTING') && (
                  <>
                    <Button variant="outline" size="sm" disabled={!!busy} onClick={() => closeCycle(c)}>
                      Close cycle
                    </Button>
                    <InfoTip id="closeCycle" />
                  </>
                )}
                {c.status !== 'DRAFT' && (
                  <>
                    <Button variant="outline" size="sm" onClick={() => setOpenId(open ? null : c.id)}>
                      {open ? 'Hide progress' : 'View progress'}
                    </Button>
                    <InfoTip id="viewProgress" />
                  </>
                )}
              </div>
            </div>

            {open && (
              <div className="space-y-6 border-t border-ds-neutral-100 p-4">
                {summary && summary.cycle.id === c.id && summary.total === 0 ? (
                  <div className="space-y-4">
                    {summary.goals && (
                      <div className="max-w-md space-y-2">
                        <GoalSheetBars summary={summary} />
                      </div>
                    )}
                    <p className="rounded-md bg-ds-neutral-50 px-3 py-2 text-ds-body-sm text-ds-neutral-600">
                      No reviews exist yet. Reviews are created when you click &quot;Start reviews&quot;, so the review steps, rating spread and department
                      charts will appear after that.
                    </p>
                  </div>
                ) : summary && summary.cycle.id === c.id ? (
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                    <div className="space-y-2">
                      {summary.goals && (
                        <div className="mb-4 space-y-2">
                          <GoalSheetBars summary={summary} />
                        </div>
                      )}
                      <h4 className="flex items-center gap-1.5 text-ds-label font-semibold uppercase text-ds-neutral-500">
                        Where reviews are
                        <InfoTip id="whereReviews" />
                      </h4>
                      <Bar label="Self review" value={summary.byStatus['Pending Self Review'] || 0} total={summary.total} tone="bg-amber-400" />
                      <Bar label="Manager review" value={summary.byStatus['Pending Manager Review'] || 0} total={summary.total} tone="bg-blue-500" />
                      {c.requireReviewer && (
                        <Bar label="Reviewing manager" value={summary.byStatus['Pending Reviewer Review'] || 0} total={summary.total} tone="bg-indigo-500" />
                      )}
                      <Bar label="Ready to publish" value={summary.byStatus['Pending HR Publish'] || 0} total={summary.total} tone="bg-violet-500" />
                      <Bar label="Published" value={summary.byStatus['Completed'] || 0} total={summary.total} tone="bg-emerald-500" />
                      {(summary.overdue.self > 0 || summary.overdue.manager > 0 || summary.overdue.reviewer > 0) && (
                        <p className="flex items-center gap-1.5 pt-1 text-ds-caption text-red-600">
                          <InfoTip id="overdue" />
                          Overdue: {summary.overdue.self} self · {summary.overdue.manager} manager · {summary.overdue.reviewer} reviewer
                        </p>
                      )}
                      {summary.withoutManager > 0 && (
                        <p className="text-ds-caption text-amber-700">
                          {summary.withoutManager} employee(s) have no reporting manager — HR must rate them.
                        </p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <h4 className="flex items-center gap-1.5 text-ds-label font-semibold uppercase text-ds-neutral-500">
                        Rating distribution (avg system score {summary.avgFinalScore || '—'})
                        <InfoTip id="distribution" />
                      </h4>
                      {[5, 4, 3, 2, 1].map((n) => {
                        const rated = Math.max(1, Object.values(summary.distribution).reduce((a, b) => a + b, 0))
                        const count = summary.distribution[String(n)] || 0
                        const actualPct = Math.round((count / rated) * 100)
                        const guide = summary.distributionGuide?.[String(n)]
                        const off = guide !== undefined && Object.values(summary.distribution).some((v) => v > 0) && Math.abs(actualPct - guide) > 15
                        return (
                          <div key={n}>
                            <Bar label={`${n} · ${RATING_LABELS[n]}`} value={count} total={rated} />
                            {guide !== undefined && (
                              <p className={`pl-[10.5rem] text-[11px] ${off ? 'text-amber-700' : 'text-ds-neutral-400'}`}>
                                Actual {actualPct}% vs guide {guide}%
                              </p>
                            )}
                          </div>
                        )
                      })}
                      <p className="text-ds-caption text-ds-neutral-500">
                        Counts only reviews where a manager has rated (calibrated ratings included).
                        {summary.calibrated > 0 ? ` ${summary.calibrated} calibrated.` : ''}
                        {summary.promotions > 0 ? ` ${summary.promotions} promotion recommendation(s).` : ''}
                      </p>
                    </div>
                    <div className="space-y-2">
                      <h4 className="flex items-center gap-1.5 text-ds-label font-semibold uppercase text-ds-neutral-500">
                        By department
                        <InfoTip id="byDepartment" />
                      </h4>
                      {summary.departments.map((d) => (
                        <Bar key={d.name} label={d.name} value={d.completed} total={d.total} tone="bg-emerald-500" />
                      ))}
                      {summary.acknowledged > 0 && (
                        <p className="pt-1 text-ds-caption text-ds-neutral-500">
                          {summary.acknowledged} employee response(s), {summary.disagreed} disagreement(s)
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-ds-body-sm text-ds-neutral-500">Loading progress…</p>
                )}

                <ReviewList reviews={cycleReviews} showEmployee isHr onAction={onAction} onDetails={onDetails} />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
