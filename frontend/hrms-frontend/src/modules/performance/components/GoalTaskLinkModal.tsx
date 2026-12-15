"use client"
import * as React from 'react'
import { Button } from '@hryantra/ui'
import { api } from '@/shared/api'
import type { Goal, LinkedTask } from '../types'
import { ModalShell } from './ModalShell'

export function GoalTaskLinkModal({
  sheetId,
  goal,
  onClose,
  onSaved,
}: {
  sheetId: string
  goal: Goal
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [tasks, setTasks] = React.useState<LinkedTask[] | null>(null)
  const [selected, setSelected] = React.useState<Set<string>>(new Set())
  const [error, setError] = React.useState('')
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    let alive = true
    api.performance
      .getLinkableTasks(sheetId)
      .then((res: any) => {
        if (!alive) return
        const list: LinkedTask[] = Array.isArray(res?.data) ? res.data : []
        setTasks(list)
        setSelected(new Set(list.filter((t) => t.goalId === goal.id).map((t) => t.id)))
      })
      .catch((err: any) => alive && setError(err?.message || 'Could not load tasks'))
    return () => {
      alive = false
    }
  }, [sheetId, goal.id])

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const save = async () => {
    setSaving(true)
    setError('')
    try {
      await api.performance.setGoalTasks(goal.id, Array.from(selected))
      await onSaved()
      onClose()
    } catch (err: any) {
      setError(err?.message || 'Could not link tasks')
    } finally {
      setSaving(false)
    }
  }

  return (
    <ModalShell title="Link tasks" subtitle={`Goal progress follows the linked tasks - ${goal.title}`} onClose={onClose}>
      <div className="space-y-3">
        {tasks === null && !error && <p className="text-ds-body-sm text-ds-neutral-500">Loading tasks...</p>}
        {tasks && tasks.length === 0 && (
          <p className="text-ds-body-sm text-ds-neutral-500">No tasks are assigned to this employee yet.</p>
        )}
        {tasks && tasks.length > 0 && (
          <div className="max-h-80 space-y-1 overflow-y-auto rounded-lg border border-ds-neutral-200 p-2">
            {tasks.map((t) => {
              const other = t.goalId && t.goalId !== goal.id
              return (
                <label key={t.id} className="flex cursor-pointer items-start gap-2 rounded px-2 py-1.5 hover:bg-ds-neutral-50">
                  <input type="checkbox" className="mt-1" checked={selected.has(t.id)} onChange={() => toggle(t.id)} />
                  <span className="text-ds-body-sm">
                    <span className="font-medium">{t.title}</span>
                    <span className="block text-ds-caption text-ds-neutral-500">
                      {t.status} - {t.status === 'DONE' ? 100 : t.workDonePercent || 0}% done
                      {other ? ' - already linked to another goal (will move here)' : ''}
                    </span>
                  </span>
                </label>
              )
            })}
          </div>
        )}
        {error && <p className="text-ds-body-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="button" variant="default" onClick={save} disabled={saving || tasks === null}>
            {saving ? 'Saving...' : 'Save links'}
          </Button>
        </div>
      </div>
    </ModalShell>
  )
}
