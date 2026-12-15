"use client"
import * as React from 'react'
import { Button, Input, Select } from '@hryantra/ui'
import type { PerformanceCycle, ReviewCycle } from '../types'
import { ModalShell, FieldLabel } from './ModalShell'
import { InfoTip } from './InfoTip'

const pad = (n: number) => String(n).padStart(2, '0')
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
const dateOnly = (v?: string | null) => (v ? String(v).slice(0, 10) : '')

/** Indian financial year starts 1 April. */
function currentFyStart() {
  const now = new Date()
  return now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1
}

const fyLabel = (y: number) => `FY ${y}-${pad((y + 1) % 100)}`

function presets() {
  const y = currentFyStart()
  return [
    {
      label: `${fyLabel(y)} Annual (Apr–Mar)`,
      values: {
        name: `${fyLabel(y)} Annual Review`,
        cycleType: 'annual' as PerformanceCycle,
        periodStart: ymd(y, 4, 1),
        periodEnd: ymd(y + 1, 3, 31),
        eligibilityCutoff: ymd(y + 1, 3, 31),
        selfReviewDue: ymd(y + 1, 4, 10),
        managerReviewDue: ymd(y + 1, 4, 25),
        reviewerDue: ymd(y + 1, 5, 5),
      },
    },
    {
      label: `${fyLabel(y)} Mid-year (Apr–Sep)`,
      values: {
        name: `${fyLabel(y)} Mid-Year Review`,
        cycleType: 'half_yearly' as PerformanceCycle,
        periodStart: ymd(y, 4, 1),
        periodEnd: ymd(y, 9, 30),
        eligibilityCutoff: ymd(y, 9, 30),
        selfReviewDue: ymd(y, 10, 10),
        managerReviewDue: ymd(y, 10, 25),
        reviewerDue: ymd(y, 11, 5),
      },
    },
    {
      label: `${fyLabel(y)} H2 (Oct–Mar)`,
      values: {
        name: `${fyLabel(y)} H2 Review`,
        cycleType: 'half_yearly' as PerformanceCycle,
        periodStart: ymd(y, 10, 1),
        periodEnd: ymd(y + 1, 3, 31),
        eligibilityCutoff: ymd(y + 1, 3, 31),
        selfReviewDue: ymd(y + 1, 4, 10),
        managerReviewDue: ymd(y + 1, 4, 25),
        reviewerDue: ymd(y + 1, 5, 5),
      },
    },
  ]
}

type FormState = {
  name: string
  cycleType: PerformanceCycle
  periodStart: string
  periodEnd: string
  eligibilityCutoff: string
  selfReviewDue: string
  managerReviewDue: string
  reviewerDue: string
  requireReviewer: boolean
  goalsEnabled: boolean
  goalSettingDue: string
  enabledSegments: string[]
  guide: Record<string, string>
}

const DEFAULT_GUIDE: Record<string, number> = { '5': 5, '4': 20, '3': 50, '2': 20, '1': 5 }

/** Automated review segments — toggle per cycle. Weights re-scale from the template when reviews start. */
const SEGMENT_OPTIONS: { source: string; label: string; hint: string; basic?: boolean }[] = [
  { source: 'goals', label: 'Performance (Goals / KRAs)', hint: '50% typical — manager ratings on intentional goals', basic: true },
  { source: 'competencies', label: 'Behaviour (Competencies)', hint: '30% typical — average of competency ratings', basic: true },
  { source: 'attendance', label: 'Attendance (system)', hint: '20% typical — from attendance in the period', basic: true },
  { source: 'values', label: 'Values', hint: 'Optional company-values ratings' },
  { source: 'tasks', label: 'Task delivery (system)', hint: 'From assigned tasks in the period' },
  { source: 'overall', label: 'Manager judgment', hint: 'Single overall 1–5 from the manager' },
]

const DEFAULT_ENABLED = ['goals', 'competencies', 'attendance']

export function CycleFormModal({
  cycle,
  onClose,
  onSave,
}: {
  cycle: ReviewCycle | null
  onClose: () => void
  onSave: (data: any) => Promise<void>
}) {
  const started = cycle && cycle.status !== 'DRAFT'
  const [form, setForm] = React.useState<FormState>(() => ({
    name: cycle?.name || '',
    cycleType: cycle?.cycleType || 'annual',
    periodStart: dateOnly(cycle?.periodStart),
    periodEnd: dateOnly(cycle?.periodEnd),
    eligibilityCutoff: dateOnly(cycle?.eligibilityCutoff),
    selfReviewDue: dateOnly(cycle?.selfReviewDue),
    managerReviewDue: dateOnly(cycle?.managerReviewDue),
    reviewerDue: dateOnly(cycle?.reviewerDue),
    requireReviewer: cycle?.requireReviewer ?? false,
    goalsEnabled: cycle?.goalsEnabled ?? true,
    goalSettingDue: dateOnly(cycle?.goalSettingDue),
    enabledSegments: Array.isArray(cycle?.enabledSegments) && cycle.enabledSegments.length
      ? [...cycle.enabledSegments]
      : [...DEFAULT_ENABLED],
    guide: Object.fromEntries(Object.entries(cycle?.distributionGuide || DEFAULT_GUIDE).map(([k, v]) => [k, String(v)])),
  }))
  const [error, setError] = React.useState('')
  const [saving, setSaving] = React.useState(false)

  const guideTotal = ['1', '2', '3', '4', '5'].reduce((s, k) => s + (Number(form.guide[k]) || 0), 0)
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((p) => ({ ...p, [key]: value }))

  const toggleSegment = (source: string) => {
    setForm((p) => {
      const on = p.enabledSegments.includes(source)
      const next = on ? p.enabledSegments.filter((s) => s !== source) : [...p.enabledSegments, source]
      return { ...p, enabledSegments: next }
    })
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (form.name.trim().length < 3) return setError('Give the cycle a name')
    if (!form.periodStart || !form.periodEnd) return setError('Choose the review period')
    if (form.periodEnd <= form.periodStart) return setError('Period end must be after period start')
    if (Math.abs(guideTotal - 100) > 0.01) return setError('Rating guidance must total 100%')
    let enabled = form.enabledSegments
    if (!form.goalsEnabled) enabled = enabled.filter((s) => s !== 'goals')
    if (!enabled.length) return setError('Include at least one automated score segment')
    setSaving(true)
    try {
      const { guide, ...rest } = form
      await onSave({
        ...rest,
        name: form.name.trim(),
        enabledSegments: enabled,
        distributionGuide: Object.fromEntries(Object.entries(guide).map(([k, v]) => [k, Number(v) || 0])),
      })
      onClose()
    } catch (err: any) {
      setError(err?.message || 'Could not save the cycle')
    } finally {
      setSaving(false)
    }
  }

  return (
    <ModalShell
      title={cycle ? 'Edit review cycle' : 'New review cycle'}
      subtitle={started ? 'This cycle has started — only deadlines can be changed.' : undefined}
      onClose={onClose}
      maxWidth="max-w-2xl"
    >
      <form onSubmit={submit} className="space-y-4">
        {!cycle && (
          <div>
            <FieldLabel>Quick fill (Indian financial year)</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {presets().map((p) => (
                <Button
                  key={p.label}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setForm((prev) => ({ ...prev, ...p.values }))}
                >
                  {p.label}
                </Button>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <FieldLabel>Cycle name</FieldLabel>
            <Input value={form.name} onChange={(e) => set('name', e.target.value)} disabled={!!started} placeholder="e.g. FY 2026-27 Annual Review" />
          </div>
          <div>
            <FieldLabel>Cycle type</FieldLabel>
            <Select value={form.cycleType} onChange={(e) => set('cycleType', e.target.value as PerformanceCycle)} disabled={!!started}>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="half_yearly">Half-yearly</option>
              <option value="annual">Annual</option>
            </Select>
          </div>
          <div>
            <FieldLabel>
              <span className="inline-flex items-center gap-1.5">
                Eligible if joined on or before
                <InfoTip id="eligibility" />
              </span>
            </FieldLabel>
            <Input type="date" value={form.eligibilityCutoff} onChange={(e) => set('eligibilityCutoff', e.target.value)} disabled={!!started} />
          </div>
          <div>
            <FieldLabel>Period start</FieldLabel>
            <Input type="date" value={form.periodStart} onChange={(e) => set('periodStart', e.target.value)} disabled={!!started} />
          </div>
          <div>
            <FieldLabel>Period end</FieldLabel>
            <Input type="date" value={form.periodEnd} onChange={(e) => set('periodEnd', e.target.value)} disabled={!!started} />
          </div>
          <div>
            <FieldLabel>Self review due</FieldLabel>
            <Input type="date" value={form.selfReviewDue} onChange={(e) => set('selfReviewDue', e.target.value)} />
          </div>
          <div>
            <FieldLabel>Manager review due</FieldLabel>
            <Input type="date" value={form.managerReviewDue} onChange={(e) => set('managerReviewDue', e.target.value)} />
          </div>
          <div>
            <FieldLabel>Reviewing manager due</FieldLabel>
            <Input type="date" value={form.reviewerDue} onChange={(e) => set('reviewerDue', e.target.value)} disabled={!form.requireReviewer} />
          </div>
          <label className="flex items-center gap-2 self-end pb-2 text-ds-body-sm text-ds-neutral-700">
            <input
              type="checkbox"
              checked={form.requireReviewer}
              onChange={(e) => set('requireReviewer', e.target.checked)}
              disabled={!!started}
            />
            Add a reviewing manager step (manager&apos;s manager)
            <InfoTip id="reviewerStep" />
          </label>
          <label className="flex items-center gap-2 text-ds-body-sm text-ds-neutral-700">
            <input
              type="checkbox"
              checked={form.goalsEnabled}
              onChange={(e) => {
                const on = e.target.checked
                setForm((p) => ({
                  ...p,
                  goalsEnabled: on,
                  enabledSegments: on
                    ? p.enabledSegments.includes('goals')
                      ? p.enabledSegments
                      : [...p.enabledSegments, 'goals']
                    : p.enabledSegments.filter((s) => s !== 'goals'),
                }))
              }}
              disabled={!!started}
            />
            Open intentional Goals tab (team / project / sprint / quarter goals)
            <InfoTip id="goalsToggle" />
          </label>
          <div>
            <FieldLabel>Goal setting due</FieldLabel>
            <Input
              type="date"
              value={form.goalSettingDue}
              onChange={(e) => set('goalSettingDue', e.target.value)}
              disabled={!form.goalsEnabled}
            />
          </div>
        </div>

        <div>
          <FieldLabel>
            <span className="inline-flex items-center gap-1.5">
              Automated review segments (include / exclude)
              <InfoTip id="enabledSegments" />
            </span>
          </FieldLabel>
          <p className="mb-2 text-ds-caption text-ds-neutral-500">
            Typical Basic 3: Performance 50% · Behaviour 30% · Attendance 20%. Unchecked segments are dropped and remaining weights re-scale when reviews start.
          </p>
          <div className="space-y-2 rounded-lg border border-ds-neutral-200 p-3">
            {SEGMENT_OPTIONS.map((opt) => {
              const checked = form.enabledSegments.includes(opt.source)
              const disabled = !!started || (opt.source === 'goals' && !form.goalsEnabled)
              return (
                <label
                  key={opt.source}
                  className={`flex items-start gap-2 text-ds-body-sm ${disabled ? 'opacity-50' : 'text-ds-neutral-700'}`}
                >
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={checked && !disabled}
                    disabled={disabled}
                    onChange={() => toggleSegment(opt.source)}
                  />
                  <span>
                    <span className="font-medium">
                      {opt.label}
                      {opt.basic ? ' · Basic' : ''}
                    </span>
                    <span className="block text-ds-caption text-ds-neutral-500">{opt.hint}</span>
                  </span>
                </label>
              )
            })}
          </div>
        </div>

        <div>
          <FieldLabel>
            <span className="inline-flex items-center gap-1.5">
              Expected rating spread (guidance for HR, must total 100%)
              <InfoTip id="ratingSpread" />
            </span>
          </FieldLabel>
          <div className="grid grid-cols-5 gap-2">
            {['5', '4', '3', '2', '1'].map((k) => (
              <div key={k}>
                <div className="mb-1 text-center text-ds-caption text-ds-neutral-500">Rating {k}</div>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={form.guide[k]}
                  onChange={(e) => setForm((p) => ({ ...p, guide: { ...p.guide, [k]: e.target.value } }))}
                />
              </div>
            ))}
          </div>
          <p className={`mt-1 text-ds-caption ${Math.abs(guideTotal - 100) > 0.01 ? 'text-red-600' : 'text-ds-neutral-500'}`}>
            Total {guideTotal}%. Used only to compare with the actual spread. Nobody is forced into a rating.
          </p>
        </div>

        <p className="text-ds-caption text-ds-neutral-500">
          Flow: {form.goalsEnabled ? 'Goal setting → ' : ''}Self review → Manager review{form.requireReviewer ? ' → Reviewing manager' : ''} → HR publishes. Employees see
          their result only after HR publishes.
        </p>

        {error && <p className="text-ds-body-sm text-red-600">{error}</p>}

        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="default" disabled={saving}>
            {saving ? 'Saving…' : cycle ? 'Save changes' : 'Create cycle'}
          </Button>
        </div>
      </form>
    </ModalShell>
  )
}
