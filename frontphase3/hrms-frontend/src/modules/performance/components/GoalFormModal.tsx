"use client"
import * as React from 'react'
import { Button, Input, Select, Textarea } from '@hryantra/ui'
import type { Goal } from '../types'
import { GOAL_TYPE_OPTIONS } from '../types'
import { ModalShell, FieldLabel } from './ModalShell'

const dateOnly = (v?: string | null) => (v ? String(v).slice(0, 10) : '')

/**
 * mode "full": add or edit a goal (title, weight, measure...).
 * mode "progress": the sheet is locked, only evidence (progress, actual result, note) can change.
 */
export function GoalFormModal({
  goal,
  mode,
  remainingWeight,
  onClose,
  onSave,
}: {
  goal: Goal | null
  mode: 'full' | 'progress'
  /** Weight not yet used by other goals on the sheet */
  remainingWeight: number
  onClose: () => void
  onSave: (data: any) => Promise<void>
}) {
  const [form, setForm] = React.useState({
    title: goal?.title || '',
    description: goal?.description || '',
    goalType: String(goal?.goalType || 'INDIVIDUAL').toUpperCase(),
    measure: goal?.measure || '',
    target: goal?.target || '',
    weight: goal ? String(goal.weight) : String(Math.max(0, Math.min(100, remainingWeight)) || ''),
    dueDate: dateOnly(goal?.dueDate),
    progress: String(goal?.progress ?? 0),
    actual: goal?.actual || '',
    progressNote: goal?.progressNote || '',
  })
  const [error, setError] = React.useState('')
  const [saving, setSaving] = React.useState(false)
  const set = (k: keyof typeof form, v: string) => setForm((p) => ({ ...p, [k]: v }))
  const fromTasks = goal?.progressSource === 'TASKS'

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (mode === 'full') {
      if (form.title.trim().length < 3) return setError('Give the goal a title (at least 3 characters)')
      const w = Number(form.weight)
      if (!isFinite(w) || w < 5 || w > 100) return setError('Weight must be between 5 and 100')
    } else {
      const p = Number(form.progress)
      if (!isFinite(p) || p < 0 || p > 100) return setError('Progress must be between 0 and 100')
    }
    setSaving(true)
    try {
      await onSave(
        mode === 'full'
          ? {
              title: form.title.trim(),
              description: form.description,
              goalType: form.goalType,
              measure: form.measure,
              target: form.target,
              weight: Number(form.weight),
              dueDate: form.dueDate || null,
            }
          : {
              ...(fromTasks ? {} : { progress: Number(form.progress) }),
              actual: form.actual,
              progressNote: form.progressNote,
            }
      )
      onClose()
    } catch (err: any) {
      setError(err?.message || 'Could not save the goal')
    } finally {
      setSaving(false)
    }
  }

  return (
    <ModalShell
      title={mode === 'progress' ? 'Update progress' : goal ? 'Edit goal' : 'Add goal'}
      subtitle={mode === 'progress' ? goal?.title : 'Intentional goal — set by employee, manager, or project manager'}
      onClose={onClose}
    >
      <form onSubmit={submit} className="space-y-4">
        {mode === 'full' ? (
          <>
            <div>
              <FieldLabel>Goal / KRA</FieldLabel>
              <Input value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Close 12 enterprise deals" />
            </div>
            <div>
              <FieldLabel>Details (optional)</FieldLabel>
              <Textarea rows={2} value={form.description} onChange={(e) => set('description', e.target.value)} />
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <FieldLabel>Goal type</FieldLabel>
                <Select value={form.goalType} onChange={(e) => set('goalType', e.target.value)}>
                  {GOAL_TYPE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
                <p className="mt-1 text-ds-caption text-ds-neutral-500">
                  Team / project / sprint / quarter goals are usually assigned by the manager or PM.
                </p>
              </div>
              <div>
                <FieldLabel>How it is measured</FieldLabel>
                <Input value={form.measure} onChange={(e) => set('measure', e.target.value)} placeholder="e.g. Deals closed" />
              </div>
              <div>
                <FieldLabel>Target</FieldLabel>
                <Input value={form.target} onChange={(e) => set('target', e.target.value)} placeholder="e.g. 12" />
              </div>
              <div>
                <FieldLabel>Weight (%)</FieldLabel>
                <Input type="number" min={5} max={100} value={form.weight} onChange={(e) => set('weight', e.target.value)} />
                <p className="mt-1 text-ds-caption text-ds-neutral-500">All goal weights on the sheet must total 100%.</p>
              </div>
              <div>
                <FieldLabel>Due date (optional)</FieldLabel>
                <Input type="date" value={form.dueDate} onChange={(e) => set('dueDate', e.target.value)} />
              </div>
            </div>
          </>
        ) : (
          <>
            <div>
              <FieldLabel>Progress (%)</FieldLabel>
              <Input
                type="number"
                min={0}
                max={100}
                value={form.progress}
                onChange={(e) => set('progress', e.target.value)}
                disabled={fromTasks}
              />
              {fromTasks && (
                <p className="mt-1 text-ds-caption text-ds-neutral-500">Progress is calculated from the linked tasks.</p>
              )}
            </div>
            <div>
              <FieldLabel>Actual result so far</FieldLabel>
              <Input
                value={form.actual}
                onChange={(e) => set('actual', e.target.value)}
                placeholder={goal?.target ? `Target: ${goal.target}` : 'e.g. 7 deals closed'}
              />
            </div>
            <div>
              <FieldLabel>Note (optional)</FieldLabel>
              <Textarea rows={3} value={form.progressNote} onChange={(e) => set('progressNote', e.target.value)} />
            </div>
          </>
        )}

        {error && <p className="text-ds-body-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="default" disabled={saving}>
            {saving ? 'Saving...' : 'Save'}
          </Button>
        </div>
      </form>
    </ModalShell>
  )
}
