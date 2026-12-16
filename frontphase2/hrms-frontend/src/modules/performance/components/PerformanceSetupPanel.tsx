"use client"
import * as React from 'react'
import { Button, Input, Select, Textarea } from '@hryantra/ui'
import { api } from '@/shared/api'
import { templateSegments, type LibraryItem, type ReviewTemplate } from '../types'
import { ModalShell, FieldLabel } from './ModalShell'
import { TemplateFormModal } from './TemplateFormModal'
import { InfoTip } from './InfoTip'

const BAR_COLORS = ['bg-ds-brand-navy', 'bg-blue-500', 'bg-indigo-400', 'bg-emerald-500', 'bg-amber-400', 'bg-violet-500']

const AUDIENCE_LABEL: Record<ReviewTemplate['audience'], string> = {
  office: 'Office / knowledge staff',
  manager: 'Managers',
  sales: 'Sales',
  custom: 'Custom',
}

export function PerformanceSetupPanel({ onNotify }: { onNotify: (type: 'success' | 'error', message: string) => void }) {
  const [library, setLibrary] = React.useState<LibraryItem[]>([])
  const [templates, setTemplates] = React.useState<ReviewTemplate[]>([])
  const [loaded, setLoaded] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [tplForm, setTplForm] = React.useState<{ template: ReviewTemplate | null } | null>(null)
  const [itemForm, setItemForm] = React.useState<{ item: LibraryItem | null } | null>(null)

  const load = React.useCallback(async () => {
    try {
      const [lib, tpl] = await Promise.all([api.performance.listLibrary(), api.performance.listTemplates()])
      setLibrary(Array.isArray(lib?.data) ? lib.data : [])
      setTemplates(Array.isArray(tpl?.data) ? tpl.data : [])
    } catch (err: any) {
      onNotify('error', err?.message || 'Could not load review setup')
    } finally {
      setLoaded(true)
    }
  }, [onNotify])

  React.useEffect(() => {
    load()
  }, [load])

  const run = async (fn: () => Promise<string | void>) => {
    setBusy(true)
    try {
      const msg = await fn()
      if (msg) onNotify('success', msg)
      await load()
    } catch (err: any) {
      onNotify('error', err?.message || 'Action failed')
    } finally {
      setBusy(false)
    }
  }

  const competencies = library.filter((l) => l.kind === 'COMPETENCY')
  const values = library.filter((l) => l.kind === 'VALUE')

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-ds-heading-sm font-bold text-ds-brand-navy">
              Review templates
              <InfoTip id="templates" />
            </h3>
            <p className="text-ds-body-sm text-ds-neutral-500">
              Start from Basic 3 (Performance / Behaviour / Attendance), edit the sample templates, or add your own segments with
              weights. Weights lock into each review when a cycle starts.
            </p>
          </div>
          <Button variant="default" onClick={() => setTplForm({ template: null })}>
            New template
          </Button>
        </div>

        {loaded && templates.length === 0 && (
          <div className="rounded-xl border border-dashed border-ds-neutral-300 py-8 text-center text-ds-body-sm text-ds-neutral-500">
            No templates yet. Load the standard library (creates Basic + Office + Managers + Sales), or create your own.
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {templates.map((t) => {
            const segs = templateSegments(t)
            return (
            <div key={t.id} className="rounded-xl border border-ds-neutral-200 bg-white p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-ds-body font-bold text-ds-brand-navy">{t.name}</span>
                <span className="rounded bg-ds-neutral-100 px-2 py-0.5 text-[11px] font-semibold">{AUDIENCE_LABEL[t.audience]}</span>
                {t.isDefault && (
                  <>
                    <span className="rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">Default</span>
                    <InfoTip id="templateDefault" />
                  </>
                )}
                {t.status === 'INACTIVE' && <span className="rounded bg-ds-neutral-200 px-2 py-0.5 text-[11px] font-semibold">Inactive</span>}
              </div>
              {t.description && <p className="mt-1 text-ds-body-sm text-ds-neutral-600">{t.description}</p>}
              <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-ds-neutral-100">
                {segs.map((s, i) => (
                  <div
                    key={s.id}
                    title={`${s.label} ${s.weight}% — ${s.purpose}`}
                    style={{ width: `${s.weight}%` }}
                    className={BAR_COLORS[i % BAR_COLORS.length]}
                  />
                ))}
              </div>
              <p className="mt-2 text-ds-caption text-ds-neutral-600">
                {segs.map((s) => `${s.label} ${s.weight}%`).join('  |  ')}
              </p>
              <p className="mt-1 text-ds-caption text-ds-neutral-500">
                {t.itemIds.length} competencies / values
                {t.grades.length ? ` - Grades: ${t.grades.join(', ')}` : ''}
                {t.departments.length ? ` - Departments: ${t.departments.join(', ')}` : ''}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => setTplForm({ template: t })}>
                  Edit
                </Button>
                {!t.isDefault && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await api.performance.setDefaultTemplate(t.id)
                        return `${t.name} is now the default template.`
                      })
                    }
                  >
                    Make default
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  className="border-red-200 text-red-600 hover:bg-red-50"
                  disabled={busy}
                  onClick={() => {
                    if (!window.confirm(`Delete template "${t.name}"?`)) return
                    run(async () => {
                      await api.performance.deleteTemplate(t.id)
                      return 'Template deleted.'
                    })
                  }}
                >
                  Delete
                </Button>
              </div>
            </div>
            )
          })}
        </div>
        <p className="flex items-center gap-1.5 text-ds-caption text-ds-neutral-500">
          Which template an employee gets: grade match first, then department, then managers (people with reports), then the default.
          <InfoTip id="templateAssign" />
        </p>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-ds-heading-sm font-bold text-ds-brand-navy">
              Competencies and values
              <InfoTip id="library" />
            </h3>
            <p className="text-ds-body-sm text-ds-neutral-500">The library that templates pick from. Employees are rated 1 to 5 on each item.</p>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const res = await api.performance.seedLibrary()
                  const d = res?.data || res
                  return d?.itemsCreated || d?.templatesCreated
                    ? `Added ${d.itemsCreated} item(s) and ${d.templatesCreated} template(s).`
                    : 'The standard library is already loaded.'
                })
              }
            >
              Load standard library
            </Button>
            <InfoTip id="seedLibrary" className="self-center" />
            <Button variant="default" onClick={() => setItemForm({ item: null })}>
              Add item
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {[
            { title: 'Competencies', rows: competencies },
            { title: 'Values', rows: values },
          ].map((col) => (
            <div key={col.title} className="rounded-xl border border-ds-neutral-200 bg-white p-4">
              <h4 className="mb-2 text-ds-label font-semibold uppercase text-ds-neutral-500">{col.title}</h4>
              {col.rows.length === 0 ? (
                <p className="text-ds-body-sm text-ds-neutral-500">None yet.</p>
              ) : (
                <ul className="divide-y divide-ds-neutral-100">
                  {col.rows.map((i) => (
                    <li key={i.id} className="flex items-start justify-between gap-3 py-2">
                      <div>
                        <div className={`text-ds-body-sm font-medium ${i.status === 'INACTIVE' ? 'text-ds-neutral-400' : ''}`}>
                          {i.name}
                          {i.group ? <span className="ml-2 text-ds-caption text-ds-neutral-500">{i.group}</span> : null}
                          {i.status === 'INACTIVE' ? <span className="ml-2 text-ds-caption">(inactive)</span> : null}
                        </div>
                        {i.description && <div className="text-ds-caption text-ds-neutral-500">{i.description}</div>}
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <Button variant="outline" size="sm" onClick={() => setItemForm({ item: i })}>
                          Edit
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="border-red-200 text-red-600 hover:bg-red-50"
                          disabled={busy}
                          onClick={() => {
                            if (!window.confirm(`Delete "${i.name}"?`)) return
                            run(async () => {
                              await api.performance.deleteLibraryItem(i.id)
                              return 'Item deleted.'
                            })
                          }}
                        >
                          Delete
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </section>

      {tplForm && (
        <TemplateFormModal
          template={tplForm.template}
          library={library}
          onClose={() => setTplForm(null)}
          onSave={async (data) => {
            await api.performance.saveTemplate(tplForm.template?.id || null, data)
            onNotify('success', 'Template saved.')
            await load()
          }}
        />
      )}

      {itemForm && (
        <LibraryItemModal
          item={itemForm.item}
          onClose={() => setItemForm(null)}
          onSave={async (data) => {
            await api.performance.saveLibraryItem(itemForm.item?.id || null, data)
            onNotify('success', 'Saved.')
            await load()
          }}
        />
      )}
    </div>
  )
}

function LibraryItemModal({
  item,
  onClose,
  onSave,
}: {
  item: LibraryItem | null
  onClose: () => void
  onSave: (data: any) => Promise<void>
}) {
  const [kind, setKind] = React.useState<'COMPETENCY' | 'VALUE'>(item?.kind || 'COMPETENCY')
  const [name, setName] = React.useState(item?.name || '')
  const [description, setDescription] = React.useState(item?.description || '')
  const [group, setGroup] = React.useState(item?.group || '')
  const [status, setStatus] = React.useState<'ACTIVE' | 'INACTIVE'>(item?.status || 'ACTIVE')
  const [error, setError] = React.useState('')
  const [saving, setSaving] = React.useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (name.trim().length < 2) return setError('Give the item a name')
    setSaving(true)
    try {
      await onSave({ kind, name: name.trim(), description, group, status })
      onClose()
    } catch (err: any) {
      setError(err?.message || 'Could not save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <ModalShell title={item ? 'Edit item' : 'Add competency or value'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <FieldLabel>Type</FieldLabel>
            <Select value={kind} onChange={(e) => setKind(e.target.value as 'COMPETENCY' | 'VALUE')} disabled={!!item}>
              <option value="COMPETENCY">Competency</option>
              <option value="VALUE">Value</option>
            </Select>
          </div>
          <div>
            <FieldLabel>Group (optional)</FieldLabel>
            <Input value={group} onChange={(e) => setGroup(e.target.value)} placeholder="Core, Leadership, Sales" />
          </div>
          <div className="md:col-span-2">
            <FieldLabel>Name</FieldLabel>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Ownership" />
          </div>
          <div className="md:col-span-2">
            <FieldLabel>What good looks like (optional)</FieldLabel>
            <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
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
            {saving ? 'Saving...' : 'Save'}
          </Button>
        </div>
      </form>
    </ModalShell>
  )
}
