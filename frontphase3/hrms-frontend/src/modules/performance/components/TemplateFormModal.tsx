"use client"
import * as React from 'react'
import { Button, Input, Select, Textarea } from '@hryantra/ui'
import { Plus, Trash2 } from 'lucide-react'
import {
  BASIC_SEGMENTS,
  SECTION_LABELS,
  SOURCE_PURPOSE,
  templateSegments,
  type LibraryItem,
  type RatingSegment,
  type ReviewTemplate,
  type SectionKey,
  type SegmentSource,
} from '../types'
import { ModalShell, FieldLabel } from './ModalShell'
import { InfoTip } from './InfoTip'

const BUILTIN_SOURCES: SectionKey[] = ['goals', 'competencies', 'values', 'tasks', 'attendance', 'overall']

const SOURCE_OPTION_LABEL: Record<SegmentSource, string> = {
  goals: 'Performance — Goals / KRAs (manager rates goals)',
  competencies: 'Behaviour — Competencies (library items)',
  values: 'Values (library items)',
  tasks: 'Task delivery (system score)',
  attendance: 'Attendance (system score)',
  overall: 'Manager judgment (single 1–5)',
  custom: 'Custom segment (you name it, manager rates 1–5)',
}

const PRESETS: { key: string; label: string; hint: string; build: () => RatingSegment[] }[] = [
  {
    key: 'basic',
    label: 'Basic 3',
    hint: 'Performance, Behaviour, Attendance',
    build: () => BASIC_SEGMENTS.map((s) => ({ ...s })),
  },
  {
    key: 'office',
    label: 'Office style',
    hint: 'Goals + behaviour + values + tasks + judgment',
    build: () => [
      { id: 'performance', label: 'Performance', purpose: SOURCE_PURPOSE.goals, source: 'goals', weight: 45 },
      { id: 'behaviour', label: 'Behaviour', purpose: SOURCE_PURPOSE.competencies, source: 'competencies', weight: 20 },
      { id: 'values', label: 'Values', purpose: SOURCE_PURPOSE.values, source: 'values', weight: 5 },
      { id: 'tasks', label: 'Task delivery', purpose: SOURCE_PURPOSE.tasks, source: 'tasks', weight: 10 },
      { id: 'overall', label: 'Manager judgment', purpose: SOURCE_PURPOSE.overall, source: 'overall', weight: 20 },
    ],
  },
  {
    key: 'managers',
    label: 'Managers style',
    hint: 'More weight on judgment and leadership behaviours',
    build: () => [
      { id: 'performance', label: 'Performance', purpose: SOURCE_PURPOSE.goals, source: 'goals', weight: 40 },
      { id: 'behaviour', label: 'Behaviour & leadership', purpose: SOURCE_PURPOSE.competencies, source: 'competencies', weight: 25 },
      { id: 'values', label: 'Values', purpose: SOURCE_PURPOSE.values, source: 'values', weight: 5 },
      { id: 'overall', label: 'Manager judgment', purpose: SOURCE_PURPOSE.overall, source: 'overall', weight: 30 },
    ],
  },
  {
    key: 'sales',
    label: 'Sales style',
    hint: 'Target-heavy goals',
    build: () => [
      { id: 'performance', label: 'Performance (targets)', purpose: SOURCE_PURPOSE.goals, source: 'goals', weight: 60 },
      { id: 'behaviour', label: 'Behaviour', purpose: SOURCE_PURPOSE.competencies, source: 'competencies', weight: 15 },
      { id: 'values', label: 'Values', purpose: SOURCE_PURPOSE.values, source: 'values', weight: 5 },
      { id: 'overall', label: 'Manager judgment', purpose: SOURCE_PURPOSE.overall, source: 'overall', weight: 20 },
    ],
  },
]

const AUDIENCE_LABEL: Record<ReviewTemplate['audience'], string> = {
  office: 'Office / knowledge staff',
  manager: 'Managers',
  sales: 'Sales',
  custom: 'Custom',
}

const list = (v: string) =>
  v
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)

let customSeq = 0
function newCustomId() {
  customSeq += 1
  return `custom-${Date.now()}-${customSeq}`
}

export function TemplateFormModal({
  template,
  library,
  onClose,
  onSave,
}: {
  template: ReviewTemplate | null
  library: LibraryItem[]
  onClose: () => void
  onSave: (data: any) => Promise<void>
}) {
  const [name, setName] = React.useState(template?.name || '')
  const [description, setDescription] = React.useState(template?.description || '')
  const [audience, setAudience] = React.useState<ReviewTemplate['audience']>(template?.audience || 'custom')
  const [status, setStatus] = React.useState<'ACTIVE' | 'INACTIVE'>(template?.status || 'ACTIVE')
  const [segments, setSegments] = React.useState<RatingSegment[]>(() =>
    template ? templateSegments(template).map((s) => ({ ...s })) : BASIC_SEGMENTS.map((s) => ({ ...s }))
  )
  const [itemIds, setItemIds] = React.useState<Set<string>>(new Set(template?.itemIds || []))
  const [grades, setGrades] = React.useState((template?.grades || []).join(', '))
  const [departments, setDepartments] = React.useState((template?.departments || []).join(', '))
  const [error, setError] = React.useState('')
  const [saving, setSaving] = React.useState(false)

  const total = segments.reduce((s, x) => s + (Number(x.weight) || 0), 0)
  const balanced = Math.abs(total - 100) < 0.01
  const needsCompetencies = segments.some((s) => s.source === 'competencies' && s.weight > 0)
  const needsValues = segments.some((s) => s.source === 'values' && s.weight > 0)
  const usedBuiltin = new Set(segments.filter((s) => s.source !== 'custom').map((s) => s.source))
  const active = library.filter((l) => l.status === 'ACTIVE' || itemIds.has(l.id))
  const competencies = active.filter((l) => l.kind === 'COMPETENCY')
  const values = active.filter((l) => l.kind === 'VALUE')

  const toggle = (id: string) =>
    setItemIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const updateSeg = (id: string, patch: Partial<RatingSegment>) => {
    setSegments((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s
        const next = { ...s, ...patch }
        if (patch.source && patch.source !== 'custom') {
          next.purpose = patch.purpose ?? SOURCE_PURPOSE[patch.source]
          if (!patch.label) next.label = SECTION_LABELS[patch.source as SectionKey] || next.label
        }
        return next
      })
    )
  }

  const addSegment = (source: SegmentSource = 'custom') => {
    if (source !== 'custom' && usedBuiltin.has(source)) {
      setError(`"${SECTION_LABELS[source]}" is already in the list. Change its weight instead.`)
      return
    }
    setError('')
    const id = source === 'custom' ? newCustomId() : source
    setSegments((prev) => [
      ...prev,
      {
        id,
        label: source === 'custom' ? 'New segment' : SECTION_LABELS[source],
        purpose: SOURCE_PURPOSE[source],
        source,
        weight: 0,
      },
    ])
  }

  const removeSegment = (id: string) => setSegments((prev) => prev.filter((s) => s.id !== id))

  const applyPreset = (key: string) => {
    const preset = PRESETS.find((p) => p.key === key)
    if (!preset) return
    setSegments(preset.build())
    setError('')
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (name.trim().length < 3) return setError('Give the template a name')
    if (!balanced) return setError(`Segment weights must total 100% (currently ${Math.round(total * 10) / 10}%)`)
    if (needsCompetencies && ![...itemIds].some((id) => competencies.some((c) => c.id === id))) {
      return setError('Pick at least one competency for Behaviour, or remove that segment')
    }
    if (needsValues && ![...itemIds].some((id) => values.some((c) => c.id === id))) {
      return setError('Pick at least one value, or remove the Values segment')
    }
    for (const s of segments) {
      if (s.source === 'custom' && s.label.trim().length < 2) return setError('Give every custom segment a name')
    }
    setSaving(true)
    try {
      await onSave({
        name: name.trim(),
        description,
        audience,
        status,
        segments: segments.map((s) => ({
          id: s.id,
          label: s.label.trim(),
          purpose: s.purpose.trim() || SOURCE_PURPOSE[s.source],
          source: s.source,
          weight: Number(s.weight) || 0,
        })),
        itemIds: Array.from(itemIds),
        grades: list(grades),
        departments: list(departments),
      })
      onClose()
    } catch (err: any) {
      setError(err?.message || 'Could not save the template')
    } finally {
      setSaving(false)
    }
  }

  const group = (title: string, items: LibraryItem[]) =>
    items.length > 0 && (
      <div>
        <FieldLabel>{title}</FieldLabel>
        <div className="grid grid-cols-1 gap-1 md:grid-cols-2">
          {items.map((i) => (
            <label key={i.id} className="flex cursor-pointer items-start gap-2 rounded px-2 py-1 hover:bg-ds-neutral-50">
              <input type="checkbox" className="mt-1" checked={itemIds.has(i.id)} onChange={() => toggle(i.id)} />
              <span className="text-ds-body-sm">
                {i.name}
                {i.group ? <span className="ml-1 text-ds-caption text-ds-neutral-500">({i.group})</span> : null}
              </span>
            </label>
          ))}
        </div>
      </div>
    )

  return (
    <ModalShell
      title={template ? 'Edit review template' : 'New review template'}
      subtitle="Start from Basic 3 (Performance / Behaviour / Attendance), or load a richer preset. Add your own segments with weights. Changes apply to future cycles only."
      onClose={onClose}
      maxWidth="max-w-3xl"
    >
      <form onSubmit={submit} className="space-y-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <FieldLabel>Template name</FieldLabel>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Basic field staff" />
          </div>
          <div>
            <FieldLabel>For</FieldLabel>
            <Select value={audience} onChange={(e) => setAudience(e.target.value as ReviewTemplate['audience'])}>
              {(Object.keys(AUDIENCE_LABEL) as ReviewTemplate['audience'][]).map((a) => (
                <option key={a} value={a}>
                  {AUDIENCE_LABEL[a]}
                </option>
              ))}
            </Select>
          </div>
          <div className="md:col-span-2">
            <FieldLabel>Description (optional)</FieldLabel>
            <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </div>

        <div>
          <FieldLabel>
            <span className="inline-flex items-center gap-1.5">
              Rating segments (must total 100%)
              <InfoTip id="templateWeights" />
            </span>
          </FieldLabel>
          <div className="mb-3 flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <Button key={p.key} type="button" variant="outline" size="sm" onClick={() => applyPreset(p.key)} title={p.hint}>
                Start from {p.label}
              </Button>
            ))}
          </div>

          <div className="space-y-3">
            {segments.map((s, idx) => (
              <div key={s.id} className="rounded-lg border border-ds-neutral-200 bg-ds-neutral-50/60 p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-ds-caption font-semibold uppercase tracking-wide text-ds-neutral-500">Segment {idx + 1}</span>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 text-ds-caption text-red-600 hover:underline disabled:opacity-40"
                    onClick={() => removeSegment(s.id)}
                    disabled={segments.length <= 1}
                  >
                    <Trash2 className="size-3.5" /> Remove
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-6">
                  <div className="md:col-span-2">
                    <div className="mb-1 text-ds-caption text-ds-neutral-600">Name</div>
                    <Input value={s.label} onChange={(e) => updateSeg(s.id, { label: e.target.value })} />
                  </div>
                  <div className="md:col-span-3">
                    <div className="mb-1 text-ds-caption text-ds-neutral-600">What feeds this score</div>
                    <Select
                      value={s.source}
                      onChange={(e) => {
                        const next = e.target.value as SegmentSource
                        if (next !== 'custom' && usedBuiltin.has(next) && next !== s.source) {
                          setError(`"${SECTION_LABELS[next]}" is already used`)
                          return
                        }
                        updateSeg(s.id, {
                          source: next,
                          id: next === 'custom' ? (s.source === 'custom' ? s.id : newCustomId()) : next,
                          purpose: SOURCE_PURPOSE[next],
                          label: next === 'custom' ? s.label : SECTION_LABELS[next as SectionKey],
                        })
                      }}
                    >
                      {BUILTIN_SOURCES.filter((src) => src === s.source || !usedBuiltin.has(src)).map((src) => (
                        <option key={src} value={src}>
                          {SOURCE_OPTION_LABEL[src]}
                        </option>
                      ))}
                      <option value="custom">{SOURCE_OPTION_LABEL.custom}</option>
                    </Select>
                  </div>
                  <div>
                    <div className="mb-1 text-ds-caption text-ds-neutral-600">Weight %</div>
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      value={s.weight}
                      onChange={(e) => updateSeg(s.id, { weight: Number(e.target.value) || 0 })}
                    />
                  </div>
                  <div className="md:col-span-6">
                    <div className="mb-1 text-ds-caption text-ds-neutral-600">Purpose (shown on score breakdown)</div>
                    <Textarea rows={2} value={s.purpose} onChange={(e) => updateSeg(s.id, { purpose: e.target.value })} />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => addSegment('custom')}>
              <Plus className="mr-1 size-3.5" /> Add custom segment
            </Button>
            {BUILTIN_SOURCES.filter((src) => !usedBuiltin.has(src)).slice(0, 3).map((src) => (
              <Button key={src} type="button" variant="outline" size="sm" onClick={() => addSegment(src)}>
                + {SECTION_LABELS[src]}
              </Button>
            ))}
            <p className={`ml-auto text-ds-caption ${balanced ? 'text-emerald-700' : 'text-red-600'}`}>Total {Math.round(total * 10) / 10}%</p>
          </div>
          <p className="mt-1 text-ds-caption text-ds-neutral-500">
            A segment with no data in a review (for example no goals yet) is left out and the other weights are scaled up.
          </p>
        </div>

        <div className="space-y-3">
          {needsCompetencies && group('Competencies used for Behaviour', competencies)}
          {needsValues && group('Values in this template', values)}
          {library.length === 0 && (
            <p className="text-ds-body-sm text-ds-neutral-500">The library is empty. Load the standard library first.</p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <FieldLabel>
              <span className="inline-flex items-center gap-1.5">
                Grade codes (optional)
                <InfoTip id="templateAssign" />
              </span>
            </FieldLabel>
            <Input value={grades} onChange={(e) => setGrades(e.target.value)} placeholder="e.g. L3, L4" />
            <p className="mt-1 text-ds-caption text-ds-neutral-500">Employees in these master-data grades get this template.</p>
          </div>
          <div>
            <FieldLabel>Departments (optional)</FieldLabel>
            <Input value={departments} onChange={(e) => setDepartments(e.target.value)} placeholder="e.g. Sales, Business Development" />
          </div>
          <div>
            <FieldLabel>Status</FieldLabel>
            <Select value={status} onChange={(e) => setStatus(e.target.value as 'ACTIVE' | 'INACTIVE')}>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </Select>
          </div>
        </div>

        {error && <p className="text-ds-body-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="default" disabled={saving}>
            {saving ? 'Saving...' : 'Save template'}
          </Button>
        </div>
      </form>
    </ModalShell>
  )
}
