"use client"
import * as React from 'react'
import { Button } from '@hryantra/ui'
import { api } from '@/shared/api'
import type { GoalTeamRow, ReviewCycle } from '../types'
import { GoalSheetEditor, SheetPill } from './GoalSheetEditor'
import { ModalShell } from './ModalShell'
import { InfoTip } from './InfoTip'

export function GoalsPanel({
  cycles,
  isHr,
  showTeamByDefault,
  onNotify,
  onChanged,
}: {
  cycles: ReviewCycle[]
  isHr: boolean
  showTeamByDefault: boolean
  onNotify: (type: 'success' | 'error', message: string) => void
  onChanged?: () => void
}) {
  // Cycles where goals exist: goal setting or running or finished, with goals switched on.
  const goalCycles = cycles.filter((c) => c.goalsEnabled && c.status !== 'DRAFT')
  const [cycleId, setCycleId] = React.useState<string>('')
  const [view, setView] = React.useState<'my' | 'team'>(showTeamByDefault ? 'team' : 'my')
  const [team, setTeam] = React.useState<GoalTeamRow[]>([])
  const [teamLoaded, setTeamLoaded] = React.useState(false)
  const [open, setOpen] = React.useState<GoalTeamRow | null>(null)
  const [filter, setFilter] = React.useState('')

  React.useEffect(() => {
    if (!cycleId && goalCycles.length) {
      const preferred = goalCycles.find((c) => c.status === 'GOAL_SETTING') || goalCycles.find((c) => c.status === 'IN_PROGRESS') || goalCycles[0]
      setCycleId(preferred.id)
    }
  }, [goalCycles, cycleId])

  const loadTeam = React.useCallback(async () => {
    if (!cycleId) return
    try {
      const res = await api.performance.getGoalTeam(cycleId)
      setTeam(Array.isArray(res?.data) ? res.data : [])
    } catch {
      setTeam([])
    } finally {
      setTeamLoaded(true)
    }
  }, [cycleId])

  React.useEffect(() => {
    setTeamLoaded(false)
    loadTeam()
  }, [loadTeam])

  const hasTeam = team.length > 0 || isHr
  const selected = goalCycles.find((c) => c.id === cycleId)
  const shown = team.filter((r) => !filter || r.employee.name.toLowerCase().includes(filter.toLowerCase()))
  const pending = team.filter((r) => r.sheetStatus === 'SUBMITTED').length

  if (goalCycles.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-ds-neutral-300 py-12 text-center text-ds-body text-ds-neutral-500">
        No intentional goal setting is open right now.{' '}
        {isHr
          ? 'Create a review cycle, turn on the Goals tab, and open goal setting. Automated reviews (Performance / Behaviour / Attendance) live under Review cycles + My/Team reviews.'
          : 'HR will open goal setting before the next review cycle. Automated reviews are under My reviews / Team reviews.'}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-lg border border-ds-neutral-200 bg-white p-1">
          <Button variant={view === 'my' ? 'default' : 'ghost'} size="sm" onClick={() => setView('my')}>
            My goals
          </Button>
          {hasTeam && (
            <Button variant={view === 'team' ? 'default' : 'ghost'} size="sm" onClick={() => setView('team')}>
              Team goals{pending > 0 ? ` · ${pending} to approve` : ''}
            </Button>
          )}
          <InfoTip id="tabGoals" />
        </div>
        {goalCycles.length > 1 && (
          <select
            value={cycleId}
            onChange={(e) => setCycleId(e.target.value)}
            className="rounded-md border border-ds-neutral-200 bg-white px-3 py-1.5 text-ds-body-sm"
          >
            {goalCycles.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {view === 'my' && cycleId && (
        <div className="rounded-xl border border-ds-neutral-200 bg-white p-5">
          <GoalSheetEditor key={cycleId} cycleId={cycleId} onNotify={onNotify} onChanged={() => { loadTeam(); onChanged?.() }} />
        </div>
      )}

      {view === 'team' && (
        <div className="rounded-xl border border-ds-neutral-200 bg-white p-4">
          {selected && (
            <p className="mb-3 text-ds-caption text-ds-neutral-500">
              {selected.name}: assign or approve intentional goals (team / project / sprint / quarter). Weights must total 100%.
            </p>
          )}
          {team.length > 8 && (
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Search by name"
              className="mb-3 w-full max-w-xs rounded-md border border-ds-neutral-200 px-3 py-1.5 text-ds-body-sm"
            />
          )}
          {teamLoaded && team.length === 0 ? (
            <div className="py-8 text-center text-ds-body-sm text-ds-neutral-500">No one reports to you in this cycle.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-ds-neutral-200 text-ds-label text-ds-neutral-500">
                    <th className="px-4 py-3 font-semibold uppercase">Employee</th>
                    <th className="px-4 py-3 font-semibold uppercase">Goals</th>
                    <th className="px-4 py-3 font-semibold uppercase">Weight</th>
                    <th className="px-4 py-3 font-semibold uppercase">Status</th>
                    <th className="px-4 py-3 text-right font-semibold uppercase">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.employee.id} className="border-b border-ds-neutral-100 hover:bg-ds-neutral-50">
                      <td className="px-4 py-3">
                        <div className="text-ds-body-sm font-semibold text-ds-brand-navy">{r.employee.name}</div>
                        <div className="text-ds-caption text-ds-neutral-500">
                          {[r.employee.department, r.employee.designation].filter(Boolean).join(' - ')}
                          {!r.hasReportingManager ? ' - no reporting manager' : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-ds-body-sm">{r.goalCount}</td>
                      <td className="px-4 py-3 text-ds-body-sm">{r.totalWeight}%</td>
                      <td className="px-4 py-3">
                        <SheetPill status={r.sheetStatus} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          variant={r.sheetStatus === 'SUBMITTED' ? 'default' : 'outline'}
                          size="sm"
                          onClick={() => setOpen(r)}
                        >
                          {r.sheetStatus === 'SUBMITTED' ? 'Review' : 'Open'}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {open && (
        <ModalShell title={open.employee.name} subtitle={selected?.name} onClose={() => setOpen(null)} maxWidth="max-w-3xl">
          <GoalSheetEditor
            cycleId={cycleId}
            employeeId={open.employee.id}
            onNotify={onNotify}
            onChanged={() => {
              loadTeam()
              onChanged?.()
            }}
          />
        </ModalShell>
      )}
    </div>
  )
}
