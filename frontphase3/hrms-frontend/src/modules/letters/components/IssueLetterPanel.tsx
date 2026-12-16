"use client"

import * as React from 'react'
import { Button, Input, Select, Textarea, SectionCard } from '@hryantra/ui'
import { AlertTriangle, CheckCircle2, Send } from 'lucide-react'
import { api } from '@/shared/api'
import { useStore } from '@/store/StoreProvider'
import { EMAIL_STATUS_LABEL, LetterTemplate } from '../types'

interface IssueLetterPanelProps {
  templates: LetterTemplate[]
  onIssued: () => void
  initialEmployeeId?: string
}

export function IssueLetterPanel({ templates, onIssued, initialEmployeeId }: IssueLetterPanelProps) {
  const { employees } = useStore()
  const activeTemplates = templates.filter((t) => t.isActive !== false)

  const [templateId, setTemplateId] = React.useState('')
  const [employeeId, setEmployeeId] = React.useState(initialEmployeeId || '')
  const [extra, setExtra] = React.useState<Record<string, string>>({})
  const [sendEmail, setSendEmail] = React.useState(true)

  const [previewHtml, setPreviewHtml] = React.useState('')
  const [previewMissing, setPreviewMissing] = React.useState<string[]>([])
  const [previewError, setPreviewError] = React.useState('')
  const [previewLoading, setPreviewLoading] = React.useState(false)

  const [issuing, setIssuing] = React.useState(false)
  const [allowMissing, setAllowMissing] = React.useState(false)
  const [result, setResult] = React.useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const template = activeTemplates.find((t) => t.id === templateId)
  const extraFields = template?.config?.extraFields || []

  const selectableEmployees = React.useMemo(
    () => employees.filter((e) => e.recordId && e.status !== 'Inactive'),
    [employees]
  )

  React.useEffect(() => {
    if (!templateId && activeTemplates.length > 0) setTemplateId(activeTemplates[0].id)
  }, [activeTemplates, templateId])

  // Reset extra values when the template changes
  React.useEffect(() => {
    setExtra({})
    setAllowMissing(false)
  }, [templateId])

  // Debounced live preview
  React.useEffect(() => {
    if (!templateId || !employeeId) {
      setPreviewHtml('')
      setPreviewMissing([])
      setPreviewError('')
      return
    }
    let cancelled = false
    setPreviewLoading(true)
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.letters.preview({ templateId, employeeId, extra })
        if (cancelled) return
        setPreviewHtml(res.data.html)
        setPreviewMissing(res.data.missing || [])
        setPreviewError('')
      } catch (e: any) {
        if (cancelled) return
        setPreviewHtml('')
        setPreviewMissing([])
        setPreviewError(e.message || 'Could not build preview')
      } finally {
        if (!cancelled) setPreviewLoading(false)
      }
    }, 400)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [templateId, employeeId, extra])

  const missingRequiredExtra = extraFields.filter((f) => f.required && !String(extra[f.key] ?? '').trim())
  const hasMissingData = previewMissing.length > 0
  const canIssue =
    !!templateId && !!employeeId && missingRequiredExtra.length === 0 && (!hasMissingData || allowMissing) && !issuing

  const handleIssue = async () => {
    setIssuing(true)
    setResult(null)
    try {
      const res = await api.letters.issue({ templateId, employeeId, extra, sendEmail, allowMissing })
      const status: string = res.data?.emailStatus || 'SKIPPED'
      setResult({
        type: 'success',
        message: `Letter ${res.data?.letter?.referenceNo || ''} issued. ${EMAIL_STATUS_LABEL[status] || ''}`.trim(),
      })
      setExtra({})
      setAllowMissing(false)
      onIssued()
    } catch (e: any) {
      setResult({ type: 'error', message: e.message || 'Could not issue letter' })
    } finally {
      setIssuing(false)
    }
  }

  if (activeTemplates.length === 0) {
    return (
      <SectionCard>
        <p className="py-8 text-center text-sm text-slate-500">
          No letter templates yet. Open the <strong>Templates</strong> tab and add the standard set to get started.
        </p>
      </SectionCard>
    )
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
      <SectionCard title="Issue a letter">
        <div className="space-y-3">
          <label className="block text-xs font-semibold text-slate-600">
            Letter template
            <Select className="mt-1" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
              {activeTemplates.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </Select>
          </label>

          <label className="block text-xs font-semibold text-slate-600">
            Employee
            <Select className="mt-1" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">Select an employee…</option>
              {selectableEmployees.map((e) => (
                <option key={e.recordId} value={e.recordId}>
                  {e.name} ({e.id}) — {e.designation || e.department}
                </option>
              ))}
            </Select>
          </label>

          {extraFields.map((f) => (
            <label key={f.key} className="block text-xs font-semibold text-slate-600">
              {f.label}{f.required ? ' *' : ''}
              {f.type === 'textarea' ? (
                <Textarea
                  className="mt-1"
                  value={extra[f.key] || ''}
                  onChange={(e) => setExtra((p) => ({ ...p, [f.key]: e.target.value }))}
                />
              ) : (
                <Input
                  className="mt-1"
                  type={f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : 'text'}
                  value={extra[f.key] || ''}
                  onChange={(e) => setExtra((p) => ({ ...p, [f.key]: e.target.value }))}
                />
              )}
            </label>
          ))}

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input type="checkbox" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} />
            Email a copy to the employee
          </label>

          {hasMissingData && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <div className="mb-1 flex items-center gap-1.5 font-bold">
                <AlertTriangle className="size-3.5" /> Missing data
              </div>
              <p>These fields are empty: <span className="font-mono">{previewMissing.join(', ')}</span>. Fix them on the employee record, or issue anyway with blanks.</p>
              <label className="mt-2 flex items-center gap-2 font-semibold">
                <input type="checkbox" checked={allowMissing} onChange={(e) => setAllowMissing(e.target.checked)} />
                Issue anyway (leave blanks)
              </label>
            </div>
          )}

          {result && (
            <div
              className={`flex items-start gap-1.5 rounded-lg border p-3 text-xs ${
                result.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-rose-200 bg-rose-50 text-rose-900'
              }`}
            >
              {result.type === 'success' ? <CheckCircle2 className="mt-0.5 size-3.5" /> : <AlertTriangle className="mt-0.5 size-3.5" />}
              <span>{result.message}</span>
            </div>
          )}

          <Button className="w-full" onClick={handleIssue} disabled={!canIssue}>
            <Send className="size-4" />
            {issuing ? 'Issuing…' : 'Issue letter'}
          </Button>
        </div>
      </SectionCard>

      <SectionCard title="Preview" bodyClassName="p-3">
        {previewError ? (
          <p className="py-16 text-center text-sm text-rose-600">{previewError}</p>
        ) : !employeeId ? (
          <p className="py-16 text-center text-sm text-slate-500">Select an employee to preview the letter.</p>
        ) : previewLoading && !previewHtml ? (
          <p className="py-16 text-center text-sm text-slate-500">Building preview…</p>
        ) : (
          <iframe
            title="Letter preview"
            srcDoc={previewHtml}
            sandbox=""
            className="h-[70vh] w-full rounded-lg border border-slate-200 bg-white"
          />
        )}
      </SectionCard>
    </div>
  )
}
