'use client'

import * as React from 'react'
import { Button, Select } from '@hryantra/ui'
import { AlertCircle, CheckCircle2, FileSignature, Printer, Send, X } from 'lucide-react'
import { api } from '@/shared/api'
import type { Employee } from '../types'

type Props = {
  open: boolean
  employee: Employee
  onClose: () => void
  onIssued?: () => void
}

export function GenerateOfferLetterModal({ open, employee, onClose, onIssued }: Props) {
  const [templates, setTemplates] = React.useState<any[]>([])
  const [templateId, setTemplateId] = React.useState('')
  const [previewHtml, setPreviewHtml] = React.useState('')
  const [subject, setSubject] = React.useState('')
  const [loading, setLoading] = React.useState(false)
  const [issuing, setIssuing] = React.useState(false)
  const [error, setError] = React.useState('')
  const [successMsg, setSuccessMsg] = React.useState('')

  const empId = employee.recordId || employee.id

  React.useEffect(() => {
    if (!open) return
    setError('')
    setSuccessMsg('')
    setLoading(true)
    api.letters
      .listTemplates()
      .then((res: any) => {
        const list = Array.isArray(res?.data) ? res.data : []
        setTemplates(list)
        const offerTpl =
          list.find((t: any) => String(t.code || '').toUpperCase() === 'LTR-OFFER') ||
          list.find((t: any) => /offer/i.test(String(t.name || ''))) ||
          list[0]
        if (offerTpl?.id) setTemplateId(offerTpl.id)
      })
      .catch((err: any) => setError(err?.message || 'Could not load letter templates.'))
      .finally(() => setLoading(false))
  }, [open])

  React.useEffect(() => {
    if (!open || !templateId || !empId) return
    let cancelled = false
    setLoading(true)
    setError('')
    api.letters
      .preview({ templateId, employeeId: empId })
      .then((res: any) => {
        if (cancelled) return
        const d = res?.data || res
        setPreviewHtml(String(d?.html || ''))
        setSubject(String(d?.subject || 'Offer Letter'))
      })
      .catch((err: any) => {
        if (!cancelled) {
          setPreviewHtml('')
          setError(err?.message || 'Could not preview letter.')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, templateId, empId])

  if (!open) return null

  const handlePrintPdf = () => {
    if (!previewHtml) return
    const printable = previewHtml.includes('window.print')
      ? previewHtml
      : previewHtml.replace(
          '</body>',
          `<script>window.onload=()=>setTimeout(()=>window.print(),250);</script></body>`
        )
    const blob = new Blob([printable], { type: 'text/html;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const win = window.open(url, '_blank', 'noopener,noreferrer')
    if (win) setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  const handleIssue = async (sendEmail = false) => {
    if (!templateId) return
    setIssuing(true)
    setError('')
    setSuccessMsg('')
    try {
      const res = await api.letters.issue({
        templateId,
        employeeId: empId,
        allowMissing: true,
        sendEmail,
      })
      const issuedHtml = res?.data?.html || previewHtml
      if (issuedHtml) setPreviewHtml(issuedHtml)
      setSuccessMsg(
        sendEmail
          ? 'Letter issued, saved to Documents, and queued for email delivery.'
          : 'Letter generated & saved to this employee’s Documents tab.'
      )
      onIssued?.()
    } catch (err: any) {
      setError(err?.message || 'Could not issue letter.')
    } finally {
      setIssuing(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[220] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-indigo-50/80 via-white to-blue-50/50 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <FileSignature className="size-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Generate Offer Letter — {employee.name}</h3>
              <p className="text-[11px] text-slate-500">
                Auto-fills employee details &amp; assigned salary structure · Save to Documents or Print PDF
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X className="size-4" />
          </button>
        </div>

        {/* Template selector bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-600">Template:</span>
            <Select
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
              className="h-8 min-w-[240px] bg-white text-xs"
            >
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.code})
                </option>
              ))}
            </Select>
          </div>
          <a
            href="/hrms/letters"
            className="text-xs font-semibold text-indigo-700 hover:underline"
          >
            Edit / manage templates →
          </a>
        </div>

        {/* Messages */}
        {(error || successMsg) && (
          <div className="px-5 pt-3">
            {error && (
              <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                <AlertCircle className="size-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {successMsg && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                <CheckCircle2 className="size-3.5 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}
          </div>
        )}

        {/* Live Preview */}
        <div className="min-h-[380px] flex-1 overflow-auto bg-slate-100 p-4">
          {loading ? (
            <div className="flex h-64 items-center justify-center text-xs text-slate-500">
              Generating preview for {employee.name}…
            </div>
          ) : previewHtml ? (
            <iframe
              title={subject || 'Offer Letter Preview'}
              srcDoc={previewHtml}
              className="h-[520px] w-full rounded-xl border border-slate-200 bg-white shadow-sm"
            />
          ) : (
            <div className="flex h-64 items-center justify-center text-xs text-slate-500">
              Select a template to preview the generated letter.
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-white px-5 py-3.5">
          <Button type="button" variant="outline" size="sm" onClick={handlePrintPdf} disabled={!previewHtml}>
            <Printer className="mr-1.5 size-3.5" /> Print / Save PDF
          </Button>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Close
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => handleIssue(true)} disabled={issuing || !templateId}>
              <Send className="mr-1.5 size-3.5" /> Issue &amp; Email
            </Button>
            <Button type="button" size="sm" onClick={() => handleIssue(false)} disabled={issuing || !templateId}>
              <FileSignature className="mr-1.5 size-3.5" />
              {issuing ? 'Saving…' : 'Issue & Save to Documents'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
