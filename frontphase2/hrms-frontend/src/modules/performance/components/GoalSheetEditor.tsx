"use client"
import { hrmsConfirm } from '@/shared/HrmsDialogHost'
import * as React from 'react'
import { Button, Textarea } from '@hryantra/ui'
import { api } from '@/shared/api'
import type { Goal, GoalSheetStatus, GoalSheetView } from '../types'
import { GoalFormModal } from './GoalFormModal'
import { GoalTaskLinkModal } from './GoalTaskLinkModal'
import { InfoTip } from './InfoTip'

export const SHEET_STATUS: Record<GoalSheetStatus, { label: string; cls: string }> = {
  NOT_STARTED: { label: 'Not started', cls: 'bg-[#f1f5f9] text-[#475569]' },
  DRAFT: { label: 'Draft', cls: 'bg-[#fef3c7] text-[#92400e]' },
  SUBMITTED: { label: 'Awaiting approval', cls: 'bg-[#dbeafe] text-[#1d4ed8]' },
  CHANGES_REQUESTED: { label: 'Changes requested', cls: 'bg-[#fee2e2] text-[#b91c1c]' },
  APPROVED: { label: 'Approved', cls: 'bg-[#ecfdf5] text-[#047857]' },
  LOCKED: { label: 'Locked for review', cls: 'bg-[#e0e7ff] text-[#4338ca]' },
}

export function SheetPill({ status }: { status: GoalSheetStatus }) {
  const s = SHEET_STATUS[status] || SHEET_STATUS.NOT_STARTED
  return (
    <span className={`inline-flex rounded-lg px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide whitespace-nowrap ${s.cls}`}>
      {s.label}
    </span>
  )
}

const fmtDate = (v?: string | null) =>
  v ? new Date(v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : ''

export function GoalSheetEditor({
  cycleId,
  employeeId,
  onChanged,
  onNotify,
}: {
  cycleId: string
  /** Employee Mongo id; omit for your own sheet */
  employeeId?: string
  onChanged?: () => void
  onNotify: (type: 'success' | 'error', message: string) => void
}) {
  const [view, setView] = React.useState<GoalSheetView | null>(null)
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [goalForm, setGoalForm] = React.useState<{ goal: Goal | null; mode: 'full' | 'progress' } | null>(null)
  const [linkGoal, setLinkGoal] = React.useState<Goal | null>(null)
  const [changesNote, setChangesNote] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    try {
      const res = await api.performance.getGoalSheet(cycleId, employeeId)
      setView(res?.data || res)
      setError('')
    } catch (err: any) {
      setView(null)
      setError(err?.message || 'Could not load goals')
    }
  }, [cycleId, employeeId])

  React.useEffect(() => {
    setView(null)
    load()
  }, [load])

  const run = async (fn: () => Promise<string | void>) => {
    setBusy(true)
    try {
      const msg = await fn()
      if (msg) onNotify('success', msg)
      await load()
      onChanged?.()
    } catch (err: any) {
      onNotify('error', err?.message || 'Action failed')
    } finally {
      setBusy(false)
    }
  }

  if (error) return <p className="py-6 text-center text-ds-body-sm text-red-600">{error}</p>
  if (!view) return <p className="py-6 text-center text-ds-body-sm text-ds-neutral-500">Loading goals...</p>

  const { sheet, goals, permissions: p } = view
  const sheetId = sheet.id
  const total = Math.round(view.totalWeight * 10) / 10
  const balanced = Math.abs(total - 100) < 0.01
  const status = sheet.status

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-ds-heading-sm font-bold text-ds-brand-navy">
              {view.isOwner ? 'My goals / KRAs' : `${view.employee.name} - goals / KRAs`}
            </h3>
            <SheetPill status={status} />
            <InfoTip id="goalStatus" />
          </div>
          <p className="text-ds-caption text-ds-neutral-500">
            {view.cycle.name}
            {view.cycle.goalSettingDue ? ` - goals due ${fmtDate(view.cycle.goalSettingDue)}` : ''}
          </p>
        </div>
        <div className="text-right">
          <div className={`text-lg font-bold ${balanced ? 'text-emerald-700' : 'text-amber-700'}`}>{total}% / 100%</div>
          <div className="flex items-center justify-end gap-1.5 text-ds-caption text-ds-neutral-500">Total weight<InfoTip id="goalWeight" /></div>
        </div>
      </div>

      {status === 'CHANGES_REQUESTED' && sheet.managerNote && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-ds-body-sm text-red-800">
          <span className="font-semibold">Changes requested:</span> {sheet.managerNote}
        </div>
      )}
      {status === 'LOCKED' && (
        <div className="rounded-lg border border-ds-neutral-200 bg-ds-neutral-50 p-3 text-ds-body-sm text-ds-neutral-600">
          <span className="inline-flex items-center gap-1.5">The review cycle has started, so goals and weights are frozen. You can still update progress and the actual result.<InfoTip id="goalLocked" /></span>
        </div>
      )}
      {status === 'NOT_STARTED' && (
        <div className="rounded-lg border border-ds-neutral-200 bg-ds-neutral-50 p-3 text-ds-body-sm text-ds-neutral-600">
          Goal setting has not been opened for this cycle yet.
        </div>
      )}

      {goals.length === 0 && status !== 'NOT_STARTED' && (
        <div className="rounded-xl border border-dashed border-ds-neutral-300 py-8 text-center text-ds-body-sm text-ds-neutral-500">
          No goals yet. Add 3 to 7 goals (KRAs) with weights that add up to 100%.
        </div>
      )}

      <div className="space-y-2">
        {goals.map((g) => (
          <div key={g.id} className="rounded-xl border border-ds-neutral-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-ds-body font-semibold text-ds-brand-navy">{g.title}</span>
                  <span className="rounded bg-ds-neutral-100 px-2 py-0.5 text-[11px] font-bold">{g.weight}%</span>
                  {g.goalType && String(g.goalType).toUpperCase() !== 'INDIVIDUAL' && (
                    <span className="rounded bg-sky-50 px-2 py-0.5 text-[11px] font-semibold capitalize text-sky-800">
                      {String(g.goalType).toLowerCase()}
                    </span>
                  )}
                  {g.assignedByRole && g.assignedByRole !== 'SELF' && (
                    <span className="rounded bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                      {g.assignedByRole === 'PROJECT_MANAGER' ? 'Set by PM' : 'Set by manager'}
                    </span>
                  )}
                </div>
                {g.description && <p className="mt-1 text-ds-body-sm text-ds-neutral-600">{g.description}</p>}
                <p className="mt-1 text-ds-caption text-ds-neutral-500">
                  {[g.measure && `Measure: ${g.measure}`, g.target && `Target: ${g.target}`, g.actual && `Actual: ${g.actual}`, g.dueDate && `Due ${fmtDate(g.dueDate)}`]
                    .filter(Boolean)
                    .join('  |  ') || 'No measure or target added'}
                </p>
                {g.linkedTasks && g.linkedTasks.length > 0 && (
                  <p className="mt-1 text-ds-caption text-ds-neutral-500">
                    {g.linkedTasks.length} linked task(s): {g.linkedTasks.map((t) => t.title).slice(0, 3).join(', ')}
                    {g.linkedTasks.length > 3 ? '...' : ''}
                  </p>
                )}
                <div className="mt-2 flex items-center gap-3">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-ds-neutral-100">
                    <div className="h-full bg-ds-brand-navy" style={{ width: `${g.progress}%` }} />
                  </div>
                  <span className="text-ds-caption font-semibold text-ds-brand-navy">
                    {g.progress}% {g.progressSource === 'TASKS' ? '(from tasks)' : ''}
                  </span>
                  <InfoTip id="goalProgress" />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {p.canEdit && (
                  <>
                    <Button variant="outline" size="sm" disabled={busy} onClick={() => setGoalForm({ goal: g, mode: 'full' })}>
                      Edit
                    </Button>
                    <Button variant="outline" size="sm" disabled={busy} onClick={() => setLinkGoal(g)}>
                      Link tasks
                    </Button>
                    <InfoTip id="linkTasks" />
                    <Button
                      variant="outline"
                      size="sm"
                      className="border-red-200 text-red-600 hover:bg-red-50"
                      disabled={busy}
                      onClick={async () => {
                        if (!await hrmsConfirm(`Delete goal "${g.title}"?`)) return
                        run(async () => {
                          await api.performance.deleteGoal(g.id)
                        })
                      }}
                    >
                      Delete
                    </Button>
                  </>
                )}
                {!p.canEdit && p.canEditProgress && (
                  <>
                    <Button variant="outline" size="sm" disabled={busy} onClick={() => setGoalForm({ goal: g, mode: 'progress' })}>
                      Update progress
                    </Button>
                    <Button variant="outline" size="sm" disabled={busy} onClick={() => setLinkGoal(g)}>
                      Link tasks
                    </Button>
                    <InfoTip id="linkTasks" />
                  </>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {changesNote !== null && (
        <div className="space-y-2 rounded-lg border border-ds-neutral-200 p-3">
          <Textarea rows={2} value={changesNote} onChange={(e) => setChangesNote(e.target.value)} placeholder="What should be changed?" />
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setChangesNote(null)}>
              Cancel
            </Button>
            <Button
              variant="default"
              size="sm"
              disabled={busy || changesNote.trim().length < 5}
              onClick={() =>
                run(async () => {
                  await api.performance.requestGoalChanges(sheetId!, changesNote.trim())
                  setChangesNote(null)
                  return 'Changes requested.'
                })
              }
            >
              Send
            </Button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        {p.canEdit && sheetId && (
          <Button variant="outline" disabled={busy} onClick={() => setGoalForm({ goal: null, mode: 'full' })}>
            Add goal
          </Button>
        )}
        {p.canRequestChanges && (
          <Button variant="outline" disabled={busy} onClick={() => setChangesNote('')}>
            Request changes
          </Button>
        )}
        {p.canRequestChanges && <InfoTip id="requestChanges" />}
        {p.canSubmit && sheetId && (
          <Button
            variant="default"
            disabled={busy || !balanced}
            title={balanced ? undefined : 'Weights must total 100%'}
            onClick={() =>
              run(async () => {
                await api.performance.submitGoalSheet(sheetId)
                return view.isOwner ? 'Goals submitted for approval.' : 'Goals submitted.'
              })
            }
          >
            {view.isOwner ? 'Submit for approval' : 'Submit'}
          </Button>
        )}
        {p.canSubmit && sheetId && <InfoTip id="submitGoals" />}
        {p.canApprove && sheetId && (
          <Button
            variant="default"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await api.performance.approveGoalSheet(sheetId)
                return 'Goals approved.'
              })
            }
          >
            Approve goals
          </Button>
        )}
        {p.canApprove && sheetId && <InfoTip id="approveGoals" />}
      </div>

      {goalForm && (
        <GoalFormModal
          goal={goalForm.goal}
          mode={goalForm.mode}
          remainingWeight={Math.max(0, 100 - total)}
          onClose={() => setGoalForm(null)}
          onSave={async (data) => {
            if (goalForm.goal) await api.performance.updateGoal(goalForm.goal.id, data)
            else await api.performance.addGoal(sheetId!, data)
            await load()
            onChanged?.()
          }}
        />
      )}

      {linkGoal && sheetId && (
        <GoalTaskLinkModal
          sheetId={sheetId}
          goal={linkGoal}
          onClose={() => setLinkGoal(null)}
          onSaved={async () => {
            await load()
            onChanged?.()
          }}
        />
      )}
    </div>
  )
}
