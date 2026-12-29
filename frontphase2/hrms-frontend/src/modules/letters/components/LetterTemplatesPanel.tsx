"use client"

import * as React from 'react'
import { Button, Input, ModalWrapper, SectionCard, Select, Textarea } from '@hryantra/ui'
import { Eye, Pencil, Plus, Trash2 } from 'lucide-react'
import { api } from '@/shared/api'
import { useStore } from '@/store/StoreProvider'
import {
  LetterCatalog,
  LetterExtraField,
  LetterTemplate,
  LetterTemplateConfig,
  LetterTypeKey,
} from '../types'

interface LetterTemplatesPanelProps {
  templates: LetterTemplate[]
  catalog: LetterCatalog | null
  loading: boolean
  onChanged: () => void
}

interface EditorState {
  id?: string
  name: string
  code: string
  description: string
  isActive: boolean
  config: LetterTemplateConfig
}

const EMPTY_EDITOR: EditorState = {
  name: '',
  code: '',
  description: '',
  isActive: true,
  config: {
    letterType: 'CUSTOM',
    subject: '',
    body: '',
    signatoryName: '',
    signatoryTitle: '',
    footer: '',
    extraFields: [],
  },
}

export function LetterTemplatesPanel({ templates, catalog, loading, onChanged }: LetterTemplatesPanelProps) {
  const { employees } = useStore()
  const [editor, setEditor] = React.useState<EditorState | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState('')
  const [notice, setNotice] = React.useState('')

  const [previewEmployeeId, setPreviewEmployeeId] = React.useState('')
  const [previewHtml, setPreviewHtml] = React.useState('')
  const [previewing, setPreviewing] = React.useState(false)

  const bodyRef = React.useRef<HTMLTextAreaElement>(null)

  const selectableEmployees = React.useMemo(() => employees.filter((e) => e.recordId), [employees])

  const openNew = () => {
    setEditor({ ...EMPTY_EDITOR, config: { ...EMPTY_EDITOR.config, extraFields: [] } })
    setError('')
    setPreviewHtml('')
  }

  const openEdit = (tpl: LetterTemplate) => {
    setEditor({
      id: tpl.id,
      name: tpl.name,
      code: tpl.code,
      description: tpl.description || '',
      isActive: tpl.isActive !== false,
      config: {
        ...tpl.config,
        signatoryName: tpl.config.signatoryName || '',
        signatoryTitle: tpl.config.signatoryTitle || '',
        footer: tpl.config.footer || '',
        extraFields: tpl.config.extraFields || [],
      },
    })
    setError('')
    setPreviewHtml('')
  }

  const patchConfig = (patch: Partial<LetterTemplateConfig>) =>
    setEditor((prev) => (prev ? { ...prev, config: { ...prev.config, ...patch } } : prev))

  const insertField = (key: string) => {
    const token = `{{${key}}}`
    const el = bodyRef.current
    if (!editor) return
    if (!el) {
      patchConfig({ body: `${editor.config.body}${token}` })
      return
    }
    const start = el.selectionStart ?? editor.config.body.length
    const end = el.selectionEnd ?? start
    const next = editor.config.body.slice(0, start) + token + editor.config.body.slice(end)
    patchConfig({ body: next })
    window.requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(start + token.length, start + token.length)
    })
  }

  const updateExtra = (index: number, patch: Partial<LetterExtraField>) => {
    if (!editor) return
    const list = [...(editor.config.extraFields || [])]
    list[index] = { ...list[index], ...patch }
    patchConfig({ extraFields: list })
  }

  const handleSave = async () => {
    if (!editor) return
    setSaving(true)
    setError('')
    try {
      const config: LetterTemplateConfig = {
        ...editor.config,
        extraFields: (editor.config.extraFields || []).filter((f) => f.key.trim() && f.label.trim()),
      }
      const payload = {
        name: editor.name,
        code: editor.code,
        description: editor.description,
        isActive: editor.isActive,
        config,
      }
      if (editor.id) await api.letters.updateTemplate(editor.id, payload)
      else await api.letters.createTemplate(payload)
      setEditor(null)
      onChanged()
    } catch (e: any) {
      setError(e.message || 'Could not save template')
    } finally {
      setSaving(false)
    }
  }

  const handlePreview = async () => {
    if (!editor || !previewEmployeeId) return
    setPreviewing(true)
    setError('')
    try {
      // Sample values for extra fields so the preview reads naturally
      const extra: Record<string, string> = {}
      for (const f of editor.config.extraFields || []) extra[f.key] = `[${f.label}]`
      const res = await api.letters.preview({ draft: editor.config, employeeId: previewEmployeeId, extra })
      setPreviewHtml(res.data.html)
    } catch (e: any) {
      setError(e.message || 'Could not build preview')
    } finally {
      setPreviewing(false)
    }
  }

  const groupedFields = React.useMemo(() => {
    const groups = new Map<string, { key: string; label: string }[]>()
    for (const f of catalog?.mergeFields || []) {
      const list = groups.get(f.group) || []
      list.push(f)
      groups.set(f.group, list)
    }
    return Array.from(groups.entries())
  }, [catalog])

  const handleSeedStandards = async () => {
    setError('')
    setNotice('')
    try {
      const res = await api.letters.seedTemplates()
      setNotice(`Sample templates synced (${res?.data?.added ?? 0} added, ${res?.data?.total ?? 14} total available). Editable examples — not legal advice.`)
      onChanged()
    } catch (e: any) {
      setError(e.message || 'Could not load sample templates')
    }
  }

  return (
    <SectionCard
      title="Letter & Document Templates"
      titleAction={
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/hrms/payroll"
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Salary Slips (Payroll)
          </a>
          <Button variant="outline" size="sm" onClick={handleSeedStandards}>
            Load 14 Sample Templates
          </Button>
          <Button size="sm" onClick={openNew}>
            <Plus className="size-3.5" /> New template
          </Button>
        </div>
      }
      noPadding
    >
      <div className="border-b border-amber-100 bg-amber-50/70 px-4 py-2 text-[11px] font-medium text-amber-900">
        Editable sample templates — customize wording, statutory references, and signatories for your country (not legally approved advice). Both dotted <code className="font-mono">{'{{employee.name}}'}</code> and flat <code className="font-mono">{'{{employee_name}}'}</code> placeholders are supported.
      </div>
      {notice && <div className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs text-slate-700">{notice}</div>}
      {loading ? (
        <p className="py-12 text-center text-sm text-slate-500">Loading…</p>
      ) : templates.length === 0 ? (
        <p className="py-12 text-center text-sm text-slate-500">
          No templates yet. Create a letter template to get started.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {templates.map((tpl) => (
            <li key={tpl.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-semibold text-slate-900">{tpl.name}</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">{tpl.code}</span>
                  {tpl.isActive === false && (
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">Inactive</span>
                  )}
                </div>
                <p className="line-clamp-1 text-xs text-slate-500">{tpl.description || tpl.config?.subject}</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => openEdit(tpl)}>
                <Pencil className="size-3.5" /> Edit
              </Button>
            </li>
          ))}
        </ul>
      )}

      <ModalWrapper
        open={!!editor}
        onClose={() => setEditor(null)}
        title={editor?.id ? 'Edit letter template' : 'New letter template'}
        size="full"
        disableBackdropClose
        footer={
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setEditor(null)}>Cancel</Button>
            <Button size="sm" onClick={handleSave} disabled={saving}>{saving ? 'Saving…' : 'Save template'}</Button>
          </div>
        }
      >
        {editor && (
          <div className="space-y-4">
            {error && <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800">{error}</div>}

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-xs font-semibold text-slate-600">
                Name *
                <Input className="mt-1" value={editor.name} onChange={(e) => setEditor({ ...editor, name: e.target.value })} />
              </label>
              <label className="text-xs font-semibold text-slate-600">
                Code *
                <Input
                  className="mt-1 font-mono"
                  value={editor.code}
                  disabled={!!editor.id}
                  placeholder="LTR-MY-LETTER"
                  onChange={(e) => setEditor({ ...editor, code: e.target.value.toUpperCase() })}
                />
              </label>
              <label className="text-xs font-semibold text-slate-600">
                Letter type
                <Select
                  className="mt-1"
                  value={editor.config.letterType}
                  onChange={(e) => patchConfig({ letterType: e.target.value as LetterTypeKey })}
                >
                  {(catalog?.letterTypes || [{ key: 'CUSTOM', label: 'Custom Letter' }]).map((t) => (
                    <option key={t.key} value={t.key}>{t.label}</option>
                  ))}
                </Select>
              </label>
            </div>

            <label className="block text-xs font-semibold text-slate-600">
              Description
              <Input className="mt-1" value={editor.description} onChange={(e) => setEditor({ ...editor, description: e.target.value })} />
            </label>

            <label className="block text-xs font-semibold text-slate-600">
              Subject *
              <Input className="mt-1" value={editor.config.subject} onChange={(e) => patchConfig({ subject: e.target.value })} />
            </label>

            <div>
              <div className="mb-1 text-xs font-semibold text-slate-600">Insert merge field (click to add at cursor)</div>
              <div className="max-h-28 space-y-1.5 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2">
                {groupedFields.map(([group, fields]) => (
                  <div key={group} className="flex flex-wrap items-center gap-1">
                    <span className="mr-1 text-[10px] font-bold uppercase text-slate-400">{group}</span>
                    {fields.map((f) => (
                      <button
                        key={f.key}
                        type="button"
                        title={f.label}
                        onClick={() => insertField(f.key)}
                        className="rounded-md border border-indigo-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-indigo-700 hover:bg-indigo-50"
                      >
                        {f.key}
                      </button>
                    ))}
                  </div>
                ))}
                {(editor.config.extraFields || []).length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="mr-1 text-[10px] font-bold uppercase text-slate-400">Asked at issue</span>
                    {(editor.config.extraFields || []).filter((f) => f.key).map((f) => (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() => insertField(`extra.${f.key}`)}
                        className="rounded-md border border-emerald-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-emerald-700 hover:bg-emerald-50"
                      >
                        extra.{f.key}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <label className="block text-xs font-semibold text-slate-600">
              Body * <span className="font-normal text-slate-400">— use **bold**, “# Heading”, and blank lines for paragraphs</span>
              <Textarea
                ref={bodyRef}
                className="mt-1 min-h-[220px] font-mono text-xs"
                value={editor.config.body}
                onChange={(e) => patchConfig({ body: e.target.value })}
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-slate-600">
                Signatory name
                <Input className="mt-1" value={editor.config.signatoryName || ''} onChange={(e) => patchConfig({ signatoryName: e.target.value })} />
              </label>
              <label className="text-xs font-semibold text-slate-600">
                Signatory title
                <Input className="mt-1" value={editor.config.signatoryTitle || ''} onChange={(e) => patchConfig({ signatoryTitle: e.target.value })} />
              </label>
            </div>

            <label className="block text-xs font-semibold text-slate-600">
              Footer
              <Input className="mt-1" value={editor.config.footer || ''} onChange={(e) => patchConfig({ footer: e.target.value })} />
            </label>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">Extra fields asked when issuing</span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    patchConfig({
                      extraFields: [...(editor.config.extraFields || []), { key: '', label: '', type: 'text', required: false }],
                    })
                  }
                >
                  <Plus className="size-3.5" /> Add field
                </Button>
              </div>
              <div className="space-y-2">
                {(editor.config.extraFields || []).map((f, i) => (
                  <div key={i} className="grid grid-cols-[1fr_1fr_110px_auto_auto] items-center gap-2">
                    <Input placeholder="key (e.g. newCtc)" value={f.key} onChange={(e) => updateExtra(i, { key: e.target.value.replace(/[^a-zA-Z0-9_]/g, '_') })} />
                    <Input placeholder="Label" value={f.label} onChange={(e) => updateExtra(i, { label: e.target.value })} />
                    <Select value={f.type || 'text'} onChange={(e) => updateExtra(i, { type: e.target.value as LetterExtraField['type'] })}>
                      <option value="text">Text</option>
                      <option value="date">Date</option>
                      <option value="number">Number</option>
                      <option value="textarea">Long text</option>
                    </Select>
                    <label className="flex items-center gap-1 text-xs text-slate-600">
                      <input type="checkbox" checked={!!f.required} onChange={(e) => updateExtra(i, { required: e.target.checked })} />
                      Required
                    </label>
                    <button
                      type="button"
                      className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      onClick={() => patchConfig({ extraFields: (editor.config.extraFields || []).filter((_, idx) => idx !== i) })}
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input type="checkbox" checked={editor.isActive} onChange={(e) => setEditor({ ...editor, isActive: e.target.checked })} />
              Template is active (available for issuing)
            </label>

            <div className="rounded-xl border border-slate-200 p-3">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-600">Preview with employee</span>
                <Select className="max-w-xs" value={previewEmployeeId} onChange={(e) => setPreviewEmployeeId(e.target.value)}>
                  <option value="">Select…</option>
                  {selectableEmployees.map((e) => (
                    <option key={e.recordId} value={e.recordId}>{e.name} ({e.id})</option>
                  ))}
                </Select>
                <Button variant="outline" size="sm" onClick={handlePreview} disabled={!previewEmployeeId || previewing}>
                  <Eye className="size-3.5" /> {previewing ? 'Rendering…' : 'Preview'}
                </Button>
              </div>
              {previewHtml && (
                <iframe title="Template preview" srcDoc={previewHtml} sandbox="" className="h-[50vh] w-full rounded-lg border border-slate-200 bg-white" />
              )}
            </div>
          </div>
        )}
      </ModalWrapper>
    </SectionCard>
  )
}
