"use client"

import * as React from 'react'
import Link from 'next/link'
import { api } from '@/shared/api'

/**
 * Read-only context from Feedback / 360 / Talent for managers during a formal review.
 * Does not change the appraisal score.
 */
export function ReviewContextPanel({
  employeeId,
  employeeName,
  showOutbound = true,
}: {
  employeeId: string
  employeeName?: string
  showOutbound?: boolean
}) {
  const [loading, setLoading] = React.useState(true)
  const [feed, setFeed] = React.useState<any[]>([])
  const [ones, setOnes] = React.useState<any[]>([])
  const [box360, setBox360] = React.useState<{ avg: number | null; submitted: number; pending: number; cycle?: string } | null>(
    null
  )
  const [talent, setTalent] = React.useState<string | null>(null)

  React.useEffect(() => {
    let alive = true
    ;(async () => {
      setLoading(true)
      try {
        const [feedRes, oneRes, cyclesRes, nineRes] = await Promise.all([
          api.feedback.listFeed({ employeeId }).catch(() => ({ data: [] })),
          api.feedback.listOneOnOnes({ employeeId }).catch(() => ({ data: [] })),
          api.feedback.list360Cycles().catch(() => ({ data: [] })),
          api.talentSuccession.getNineBoxMatrix('2026').catch(() => ({ data: null })),
        ])

        if (!alive) return
        const feedRows = Array.isArray(feedRes?.data) ? feedRes.data.slice(0, 4) : []
        setFeed(feedRows)

        const oneRows = Array.isArray(oneRes?.data) ? oneRes.data.slice(0, 3) : []
        setOnes(oneRows)

        const cycles = Array.isArray(cyclesRes?.data) ? cyclesRes.data : []
        const preferred = cycles.find((c: any) => c.status === 'OPEN' || c.status === 'CLOSED') || cycles[0]
        if (preferred?.id) {
          const sum = await api.feedback.cycle360Summary(preferred.id).catch(() => ({ data: null }))
          const subjects = Array.isArray(sum?.data?.subjects) ? sum.data.subjects : []
          const mine = subjects.find((s: any) => s.employeeId === employeeId || s.employee?.id === employeeId)
          if (mine) {
            setBox360({
              avg: mine.avgRating ?? null,
              submitted: mine.submitted ?? 0,
              pending: mine.pending ?? 0,
              cycle: preferred.name,
            })
          } else {
            setBox360(null)
          }
        } else {
          setBox360(null)
        }

        const grid = nineRes?.data?.grid || {}
        let found: string | null = null
        for (const [key, cell] of Object.entries(grid) as [string, any][]) {
          const emps = cell?.employees || []
          if (emps.some((a: any) => a.employeeId === employeeId || a.employee?.id === employeeId)) {
            found = cell?.definition?.title || key
            break
          }
        }
        setTalent(found)
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [employeeId])

  if (loading) {
    return (
      <div className="rounded-lg border border-dashed border-ds-neutral-200 bg-ds-neutral-50 px-3 py-2 text-ds-caption text-ds-neutral-500">
        Loading continuous feedback context…
      </div>
    )
  }

  const empty = !feed.length && !ones.length && !box360 && !talent

  return (
    <div className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-ds-body-sm font-bold text-ds-brand-navy">Continuous context (not in score)</h4>
          <p className="text-ds-caption text-ds-neutral-600">
            {employeeName || 'Employee'} — kudos, 1:1s, 360 and 9-box for reference while you rate.
          </p>
        </div>
        {showOutbound && (
          <div className="flex flex-wrap gap-2 text-ds-caption font-semibold">
            <Link href="/feedback" className="text-sky-800 underline underline-offset-2">
              Feedback
            </Link>
            <Link href="/talent-succession" className="text-sky-800 underline underline-offset-2">
              9-Box
            </Link>
            <Link href="/compensation-planning" className="text-sky-800 underline underline-offset-2">
              Comp
            </Link>
          </div>
        )}
      </div>

      {empty ? (
        <p className="text-ds-caption text-ds-neutral-500">
          No continuous feedback or talent placement yet. Use Feedback / Load demo on Talent if needed.
        </p>
      ) : (
        <div className="grid gap-2 md:grid-cols-2">
          <div className="rounded-lg border border-white/80 bg-white p-2.5">
            <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-ds-neutral-500">Feed</p>
            {feed.length === 0 ? (
              <p className="text-ds-caption text-ds-neutral-500">No kudos / notes</p>
            ) : (
              <ul className="space-y-1.5">
                {feed.map((f) => (
                  <li key={f.id} className="text-ds-caption text-ds-neutral-700">
                    <span className="font-semibold text-ds-brand-navy">{f.kind}</span>
                    {' — '}
                    {(f.message || '').slice(0, 90)}
                    {(f.message || '').length > 90 ? '…' : ''}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-lg border border-white/80 bg-white p-2.5">
            <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-ds-neutral-500">1:1s · 360 · 9-Box</p>
            <ul className="space-y-1 text-ds-caption text-ds-neutral-700">
              <li>
                <span className="font-semibold">1:1s:</span>{' '}
                {ones.length ? `${ones.length} recent` : 'None logged'}
              </li>
              <li>
                <span className="font-semibold">360:</span>{' '}
                {box360
                  ? `${box360.cycle || 'Cycle'} — avg ${box360.avg ?? '—'} (${box360.submitted} in, ${box360.pending} pending)`
                  : 'No assignment in open cycles'}
              </li>
              <li>
                <span className="font-semibold">9-Box:</span> {talent || 'Not placed yet'}
              </li>
            </ul>
          </div>
        </div>
      )}
    </div>
  )
}
