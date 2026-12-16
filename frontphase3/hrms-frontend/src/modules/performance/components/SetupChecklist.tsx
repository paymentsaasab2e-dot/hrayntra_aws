"use client"
import * as React from 'react'
import { Button } from '@hryantra/ui'
import { Check } from 'lucide-react'
import type { ReviewCycle } from '../types'

type Jump = 'setup' | 'cycles' | 'goals' | 'guide'

/** HR checklist: what is done, and the one thing to do next. */
export function SetupChecklist({
  cycles,
  templatesCount,
  onCreate,
  onJump,
}: {
  cycles: ReviewCycle[]
  templatesCount: number | null
  onCreate: () => void
  onJump: (tab: Jump) => void
}) {
  const started = (c: ReviewCycle) => ['IN_PROGRESS', 'PUBLISHED', 'CLOSED'].includes(c.status)
  const items: { key: string; title: string; hint: string; done: boolean; action?: { label: string; run: () => void } }[] = [
    {
      key: 'templates',
      title: 'Choose what gets rated',
      hint: 'Competencies, values and a template with weights.',
      done: (templatesCount ?? 0) > 0,
      action: { label: 'Open Templates & library', run: () => onJump('setup') },
    },
    {
      key: 'cycle',
      title: 'Create a review cycle',
      hint: 'A period such as FY 2026-27 Annual, with deadlines.',
      done: cycles.length > 0,
      action: { label: 'New review cycle', run: onCreate },
    },
    {
      key: 'goals',
      title: 'Collect goals',
      hint: 'Open goal setting; employees write goals, managers approve.',
      done: cycles.some((c) => c.goalsEnabled && (c.status === 'GOAL_SETTING' || started(c))) || (cycles.length > 0 && cycles.every((c) => !c.goalsEnabled)),
      action: { label: 'Go to your cycles', run: () => onJump('cycles') },
    },
    {
      key: 'run',
      title: 'Run the reviews',
      hint: 'Start reviews, send reminders until self and manager ratings are in.',
      done: cycles.some(started),
    },
    {
      key: 'publish',
      title: 'Calibrate and publish',
      hint: 'Check the rating spread, calibrate if needed, then publish.',
      done: cycles.some((c) => c.status === 'PUBLISHED' || c.status === 'CLOSED'),
    },
  ]
  const nextIndex = items.findIndex((i) => !i.done)

  return (
    <div className="rounded-xl border border-ds-neutral-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-ds-body font-bold text-ds-brand-navy">HR checklist</h3>
          <p className="text-ds-caption text-ds-neutral-500">
            {nextIndex === -1 ? 'Everything is done for at least one cycle.' : `Next: ${items[nextIndex].title}`}
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => onJump('guide')}>
          Open the full guide
        </Button>
      </div>
      <ol className="grid grid-cols-1 gap-2 md:grid-cols-5">
        {items.map((i, idx) => {
          const isNext = idx === nextIndex
          return (
            <li
              key={i.key}
              className={`rounded-lg border p-3 ${
                i.done ? 'border-emerald-200 bg-emerald-50' : isNext ? 'border-ds-brand-navy bg-white ring-1 ring-ds-brand-navy/20' : 'border-ds-neutral-200 bg-ds-neutral-50'
              }`}
            >
              <div className="flex items-center gap-2">
                <span
                  className={`flex size-5 items-center justify-center rounded-full text-[11px] font-bold ${
                    i.done ? 'bg-emerald-600 text-white' : 'bg-ds-brand-navy text-white'
                  }`}
                >
                  {i.done ? <Check className="size-3" /> : idx + 1}
                </span>
                <span className="text-ds-body-sm font-semibold text-ds-brand-navy">{i.title}</span>
              </div>
              <p className="mt-1 text-ds-caption text-ds-neutral-600">{i.hint}</p>
              {isNext && i.action && (
                <Button type="button" variant="default" size="sm" className="mt-2" onClick={i.action.run}>
                  {i.action.label}
                </Button>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
