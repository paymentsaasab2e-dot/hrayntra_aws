"use client"
import * as React from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type { PerformanceReview, ReviewCycle } from '../types'
import { InfoTip } from './InfoTip'

type TabKey = 'my' | 'goals' | 'team' | 'cycles' | 'setup' | 'guide'

interface Step {
  key: string
  title: string
  owner: string
  desc: string
  count: number
  mine: number
  tab: TabKey | null
}

/** Compact stage strip — collapsed by default so the page is not overwhelming. */
export function WorkflowGuide({
  reviews,
  cycles,
  role,
  onJump,
}: {
  reviews: PerformanceReview[]
  cycles: ReviewCycle[]
  role: string
  onJump: (tab: TabKey) => void
}) {
  const [open, setOpen] = React.useState(false)

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem('perf-stages-open')
      if (saved !== null) setOpen(saved === '1')
    } catch {
      /* ignore */
    }
  }, [])

  const toggle = () =>
    setOpen((o) => {
      try {
        window.localStorage.setItem('perf-stages-open', o ? '0' : '1')
      } catch {
        /* ignore */
      }
      return !o
    })

  const by = (status: string) => reviews.filter((r) => r.status === status).length
  const mineBy = (action: string) => reviews.filter((r) => r.viewerAction === action).length
  const goalCycles = cycles.filter((c) => c.status === 'GOAL_SETTING').length
  const isHr = role === 'HR' || role === 'Superadmin'

  const steps: Step[] = [
    {
      key: 'setup',
      title: 'Set up',
      owner: 'HR',
      desc: 'Templates + cycle segments',
      count: cycles.filter((c) => c.status === 'DRAFT').length,
      mine: 0,
      tab: isHr ? 'setup' : null,
    },
    {
      key: 'goals',
      title: 'Goals',
      owner: 'Manager / PM',
      desc: 'Intentional KRAs',
      count: goalCycles,
      mine: 0,
      tab: 'goals',
    },
    {
      key: 'self',
      title: 'Self',
      owner: 'Employee',
      desc: 'Automated review',
      count: by('Pending Self Review'),
      mine: mineBy('SELF'),
      tab: 'my',
    },
    {
      key: 'manager',
      title: 'Manager',
      owner: 'Manager',
      desc: 'Rate included segments',
      count: by('Pending Manager Review'),
      mine: mineBy('MANAGER'),
      tab: 'team',
    },
    {
      key: 'hr',
      title: 'Publish',
      owner: 'HR',
      desc: 'Calibrate & release',
      count: by('Pending HR Publish'),
      mine: mineBy('PUBLISH'),
      tab: isHr ? 'cycles' : null,
    },
  ]

  const waiting = steps.reduce((s, x) => s + x.mine, 0)

  return (
    <section className="rounded-xl border border-ds-neutral-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-2">
          <h2 className="text-ds-body font-bold text-ds-brand-navy">Review stages</h2>
          <InfoTip id="workflow" />
          {waiting > 0 && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
              {waiting} for you
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onJump('guide')}
            className="text-ds-caption font-semibold text-ds-brand-navy underline underline-offset-2"
          >
            Full guide
          </button>
          <button
            type="button"
            onClick={toggle}
            className="inline-flex items-center gap-1 text-ds-caption font-semibold text-ds-neutral-500 hover:text-ds-brand-navy"
          >
            {open ? 'Hide' : 'Show stages'}
            {open ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
          </button>
        </div>
      </div>

      {open && (
        <div className="border-t border-ds-neutral-100 px-4 py-3">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            {steps.map((s, i) => {
              const clickable = !!s.tab
              const Tag: 'button' | 'div' = clickable ? 'button' : 'div'
              return (
                <Tag
                  key={s.key}
                  {...(clickable ? { type: 'button' as const, onClick: () => onJump(s.tab as TabKey) } : {})}
                  className={`rounded-lg border p-3 text-left ${
                    s.mine > 0 ? 'border-amber-300 bg-amber-50' : 'border-ds-neutral-200 bg-ds-neutral-50'
                  } ${clickable ? 'transition-colors hover:border-ds-brand-navy/40' : ''}`}
                >
                  <div className="flex items-center justify-between">
                    <span className="flex size-5 items-center justify-center rounded-full bg-ds-brand-navy text-[10px] font-bold text-white">
                      {i + 1}
                    </span>
                    {s.count > 0 && (
                      <span className="text-[11px] font-bold text-ds-brand-navy">{s.count}</span>
                    )}
                  </div>
                  <div className="mt-1.5 text-ds-body-sm font-semibold text-ds-brand-navy">{s.title}</div>
                  <div className="text-[11px] text-ds-neutral-500">{s.desc}</div>
                  {s.mine > 0 && <div className="mt-1 text-[11px] font-bold text-amber-800">{s.mine} yours</div>}
                </Tag>
              )
            })}
          </div>
        </div>
      )}
    </section>
  )
}
