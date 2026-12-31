"use client"

import * as React from 'react'
import { Button, SectionCard } from '@hryantra/ui'
import { Pencil, Plus } from 'lucide-react'
import { api } from '@/shared/api'
import { LetterCatalog, LetterTemplate, SYSTEM_LETTER_CODES } from '../types'
import { LetterTemplateEditorModal } from './LetterTemplateEditorModal'

interface LetterTemplatesPanelProps {
  templates: LetterTemplate[]
  catalog: LetterCatalog | null
  loading: boolean
  onChanged: () => void
}

export function LetterTemplatesPanel({ templates, catalog, loading, onChanged }: LetterTemplatesPanelProps) {
  const [editorOpen, setEditorOpen] = React.useState(false)
  const [editingTemplate, setEditingTemplate] = React.useState<LetterTemplate | null>(null)
  const [error, setError] = React.useState('')
  const [notice, setNotice] = React.useState('')

  const openNew = () => {
    setEditingTemplate(null)
    setEditorOpen(true)
    setError('')
  }

  const openEdit = (tpl: LetterTemplate) => {
    setEditingTemplate(tpl)
    setEditorOpen(true)
    setError('')
  }

  const handleSeedStandards = async () => {
    setError('')
    setNotice('')
    try {
      const res = await api.letters.seedTemplates()
      setNotice(`System default templates synced (${res?.data?.added ?? 0} added, ${res?.data?.total ?? 14} total available). Editable per organization.`)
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
            Sync 14 Default Templates
          </Button>
          <Button size="sm" onClick={openNew}>
            <Plus className="size-3.5" /> New template
          </Button>
        </div>
      }
      noPadding
    >
      <div className="border-b border-amber-100 bg-amber-50/70 px-4 py-2 text-[11px] font-medium text-amber-900">
        All 14 standard templates are editable per organization and used everywhere across HR Letters &amp; Generate Offer Letter (editable examples — not legally approved advice). Both dotted <code className="font-mono">{'{{employee.name}}'}</code> and flat <code className="font-mono">{'{{employee_name}}'}</code> placeholders are supported.
      </div>
      {error && <div className="border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">{error}</div>}
      {notice && <div className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs text-slate-700">{notice}</div>}
      {loading ? (
        <p className="py-12 text-center text-sm text-slate-500">Loading…</p>
      ) : templates.length === 0 ? (
        <p className="py-12 text-center text-sm text-slate-500">
          No templates yet. Create a letter template to get started.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {templates.map((tpl) => {
            const isSystem = SYSTEM_LETTER_CODES.has(String(tpl.code || '').toUpperCase())
            return (
              <li key={tpl.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-semibold text-slate-900">{tpl.name}</span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">{tpl.code}</span>
                    {isSystem && (
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 border border-emerald-200">System Default</span>
                    )}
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
            )
          })}
        </ul>
      )}

      <LetterTemplateEditorModal
        open={editorOpen}
        template={editingTemplate}
        catalog={catalog}
        onClose={() => setEditorOpen(false)}
        onSaved={(msg) => {
          setNotice(msg)
          onChanged()
        }}
      />
    </SectionCard>
  )
}
