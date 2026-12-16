"use client"
import * as React from 'react'
import { Target, Gauge } from 'lucide-react'

type TabKey = 'my' | 'goals' | 'team' | 'cycles' | 'setup' | 'guide'

/**
 * First thing on Performance: two clear paths so the page does not feel like one giant workflow.
 */
export function PerformanceHomeSplit({
  onJump,
  showTeam,
  isHr,
  waitingReviews,
  goalCyclesOpen,
}: {
  onJump: (tab: TabKey) => void
  showTeam: boolean
  isHr: boolean
  waitingReviews: number
  goalCyclesOpen: boolean
}) {
  const reviewTab: TabKey = isHr ? 'cycles' : showTeam ? 'team' : 'my'

  return (
    <section className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <button
        type="button"
        onClick={() => onJump(reviewTab)}
        className="group rounded-xl border border-ds-neutral-200 bg-white p-4 text-left transition-colors hover:border-ds-brand-navy/40"
      >
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-800">
            <Gauge className="size-5" />
          </span>
          <div className="min-w-0">
            <div className="text-ds-body font-bold text-ds-brand-navy">Automated review</div>
            <p className="mt-1 text-ds-body-sm text-ds-neutral-600">
              Score from selected segments — typically Performance 50%, Behaviour 30%, Attendance 20%. Include or exclude
              segments when HR creates the cycle.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-ds-caption font-semibold text-sky-800">
              <span>Open {isHr ? 'Review cycles' : showTeam ? 'Team reviews' : 'My reviews'}</span>
              {waitingReviews > 0 && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">{waitingReviews} waiting</span>
              )}
            </div>
          </div>
        </div>
      </button>

      <button
        type="button"
        onClick={() => onJump('goals')}
        className="group rounded-xl border border-ds-neutral-200 bg-white p-4 text-left transition-colors hover:border-ds-brand-navy/40"
      >
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-800">
            <Target className="size-5" />
          </span>
          <div className="min-w-0">
            <div className="text-ds-body font-bold text-ds-brand-navy">Intentional Goals</div>
            <p className="mt-1 text-ds-body-sm text-ds-neutral-600">
              Managers and PMs assign individual, team, project, sprint or quarter goals. Separate from the automated
              score until Performance is included in the cycle.
            </p>
            <div className="mt-2 text-ds-caption font-semibold text-emerald-800">
              {goalCyclesOpen ? 'Open Goals tab' : 'Open Goals — open goal setting on a cycle first (HR)'}
            </div>
          </div>
        </div>
      </button>
    </section>
  )
}
