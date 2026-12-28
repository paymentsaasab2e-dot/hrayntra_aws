"use client"

import * as React from 'react'
import * as XLSX from 'xlsx'
import { Button, Spinner } from '@hryantra/ui'
import { api } from '@/shared/api'
import {
  Upload,
  Download,
  FileSpreadsheet,
  CalendarDays,
  X,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react'

interface ParsedHolidayRow {
  key: string
  name: string
  date: string // YYYY-MM-DD
  type: string
  description: string
  selected: boolean
  isExisting: boolean
}

interface UploadHolidayCalendarModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
  existingDates: Set<string>
}

function normalizeDateString(raw: unknown): string {
  if (raw == null || raw === '') return ''
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Excel serial date
    const parsed = XLSX.SSF.parse_date_code(raw)
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`
    }
  }
  const str = String(raw).trim()
  if (!str) return ''

  // YYYY-MM-DD (or ISO string)
  const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/)
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/)
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`
  }

  // ICS compact date YYYYMMDD
  const icsMatch = str.match(/^(\d{4})(\d{2})(\d{2})/)
  if (icsMatch) {
    return `${icsMatch[1]}-${icsMatch[2]}-${icsMatch[3]}`
  }

  const parsed = new Date(str)
  if (!Number.isNaN(parsed.getTime())) {
    return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`
  }
  return ''
}

function pickField(row: Record<string, any>, aliases: string[]): unknown {
  const keys = Object.keys(row)
  for (const alias of aliases) {
    const match = keys.find((k) => k.trim().toLowerCase().replace(/[\s_-]+/g, '') === alias)
    if (match && row[match] !== undefined && row[match] !== null && String(row[match]).trim() !== '') {
      return row[match]
    }
  }
  return ''
}

function parseIcsContent(text: string): Array<{ name: string; date: string; type: string; description: string }> {
  // Unfold folded ICS lines (RFC 5545)
  const unfolded = text.replace(/\r?\n[ \t]/g, '')
  const events: Array<{ name: string; date: string; type: string; description: string }> = []
  const blocks = unfolded.split(/BEGIN:VEVENT/i).slice(1)

  for (const block of blocks) {
    const body = block.split(/END:VEVENT/i)[0] || ''
    const lines = body.split(/\r?\n/)
    let summary = ''
    let dtStart = ''
    let description = ''
    let categories = ''

    for (const line of lines) {
      const idx = line.indexOf(':')
      if (idx < 0) continue
      const key = line.slice(0, idx).split(';')[0].trim().toUpperCase()
      const val = line.slice(idx + 1).trim()
        .replace(/\\n/gi, ' ')
        .replace(/\\,/g, ',')
        .replace(/\\;/g, ';')
        .replace(/\\\\/g, '\\')

      if (key === 'SUMMARY') summary = val
      else if (key === 'DTSTART') dtStart = val
      else if (key === 'DESCRIPTION') description = val
      else if (key === 'CATEGORIES') categories = val
    }

    const date = normalizeDateString(dtStart)
    if (summary && date) {
      events.push({
        name: summary,
        date,
        type: categories || 'Public Holiday',
        description,
      })
    }
  }

  return events
}

export function UploadHolidayCalendarModal({
  isOpen,
  onClose,
  onSuccess,
  existingDates,
}: UploadHolidayCalendarModalProps) {
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = React.useState('')
  const [rows, setRows] = React.useState<ParsedHolidayRow[]>([])
  const [error, setError] = React.useState<string | null>(null)
  const [resultMsg, setResultMsg] = React.useState<string | null>(null)
  const [importing, setImporting] = React.useState(false)

  React.useEffect(() => {
    if (!isOpen) {
      setFileName('')
      setRows([])
      setError(null)
      setResultMsg(null)
    }
  }, [isOpen])

  if (!isOpen) return null

  const handleDownloadTemplate = () => {
    const year = new Date().getFullYear()
    const sample = [
      { name: "New Year's Day", date: `${year}-01-01`, type: 'Public Holiday', description: 'Statutory public holiday' },
      { name: 'Labour Day', date: `${year}-05-01`, type: 'National Holiday', description: 'International Workers Day' },
      { name: 'National Day', date: `${year}-05-20`, type: 'National Holiday', description: 'National Unity Day' },
    ]
    const ws = XLSX.utils.json_to_sheet(sample)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Holidays')
    XLSX.writeFile(wb, `hrms-holiday-calendar-${year}.xlsx`)
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setError(null)
    setResultMsg(null)
    setFileName(file.name)

    try {
      const lower = file.name.toLowerCase()
      let parsed: Array<{ name: string; date: string; type: string; description: string }> = []

      if (lower.endsWith('.ics')) {
        const text = await file.text()
        parsed = parseIcsContent(text)
      } else {
        const buffer = await file.arrayBuffer()
        const wb = XLSX.read(buffer, { type: 'array' })
        const sheetName = wb.SheetNames[0]
        if (!sheetName) throw new Error('The uploaded file has no sheets.')
        const sheet = wb.Sheets[sheetName]
        const json = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: '' })

        parsed = json
          .map((row) => {
            const name = String(
              pickField(row, ['name', 'holiday', 'holidayname', 'title', 'event', 'occasion']) || ''
            ).trim()
            const rawDate = pickField(row, ['date', 'holidaydate', 'startdate', 'day'])
            const date = normalizeDateString(rawDate)
            const type = String(pickField(row, ['type', 'category', 'holidaytype']) || 'Public Holiday').trim()
            const description = String(pickField(row, ['description', 'notes', 'note', 'remarks', 'remark']) || '').trim()
            return { name, date, type, description }
          })
          .filter((item) => item.name && item.date)
      }

      if (parsed.length === 0) {
        setRows([])
        setError('No valid holiday rows found. Ensure columns include "name" and "date" (YYYY-MM-DD or DD/MM/YYYY), or upload a valid .ics calendar file.')
        return
      }

      // Deduplicate by date inside the same file (keep latest)
      const byDate = new Map<string, ParsedHolidayRow>()
      parsed.forEach((item, idx) => {
        byDate.set(item.date, {
          key: `${item.date}-${idx}`,
          ...item,
          selected: true,
          isExisting: existingDates.has(item.date),
        })
      })

      setRows(Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date)))
    } catch (err: any) {
      setRows([])
      setError(err?.message || 'Failed to parse calendar file.')
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const selectedRows = rows.filter((r) => r.selected)
  const allSelected = rows.length > 0 && selectedRows.length === rows.length

  const toggleAll = (checked: boolean) => {
    setRows((prev) => prev.map((r) => ({ ...r, selected: checked })))
  }

  const toggleRow = (key: string) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, selected: !r.selected } : r)))
  }

  const handleImport = async () => {
    if (selectedRows.length === 0) return
    setImporting(true)
    setError(null)
    try {
      const res = await api.holidays.bulkCreate(
        selectedRows.map((r) => ({
          name: r.name,
          date: r.date,
          type: r.type || 'Public Holiday',
          description: r.description || undefined,
        }))
      )
      const data = res?.data || {}
      const created = data.createdCount ?? selectedRows.length
      const updated = data.updatedCount ?? 0
      setResultMsg(
        `Imported ${created + updated} holiday${created + updated === 1 ? '' : 's'} (${created} new, ${updated} updated).`
      )
      onSuccess()
      setTimeout(() => onClose(), 800)
    } catch (err: any) {
      setError(err?.message || 'Failed to import holidays.')
    } finally {
      setImporting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/50 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !importing) onClose()
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between bg-gradient-to-r from-[#3867ff] to-[#7864ff] px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15">
              <CalendarDays className="size-5" />
            </div>
            <div>
              <h3 className="text-base font-bold">Upload Holiday Calendar</h3>
              <p className="text-[11px] text-white/80">
                Import .xlsx, .xls, .csv, or .ics calendar files into your organization&apos;s holidays
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={importing}
            className="rounded-lg p-1.5 text-white/80 hover:bg-white/15 hover:text-white cursor-pointer"
            aria-label="Close"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="size-4 text-emerald-600 shrink-0" />
              <span>
                Columns: <strong>name</strong>, <strong>date</strong>, <strong>type</strong> (optional), <strong>description</strong> (optional) — or any <strong>.ics</strong> file.
              </span>
            </div>
            <Button variant="outline" size="sm" onClick={handleDownloadTemplate} className="h-7 text-xs">
              <Download className="mr-1 size-3.5" />
              Template
            </Button>
          </div>

          <div
            onClick={() => fileInputRef.current?.click()}
            className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-white px-4 py-6 text-center transition-colors hover:border-[#3867ff] hover:bg-indigo-50/30"
          >
            <Upload className="size-6 text-[#3867ff]" />
            <div className="text-sm font-semibold text-slate-800">
              {fileName ? `Selected: ${fileName}` : 'Click to choose a calendar file'}
            </div>
            <div className="text-[11px] text-slate-500">
              Supports Excel (.xlsx, .xls), CSV (.csv), and iCalendar (.ics)
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,.ics"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {resultMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
              <span>{resultMsg}</span>
            </div>
          )}

          {rows.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-slate-200">
              <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={(e) => toggleAll(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>{selectedRows.length} of {rows.length} holidays selected</span>
                </label>
                <span className="text-[11px] text-slate-500">
                  Existing dates will be updated automatically
                </span>
              </div>
              <div className="max-h-60 overflow-y-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 bg-slate-50 text-[10px] font-bold uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="w-8 px-3 py-2"></th>
                      <th className="px-2 py-2">Date</th>
                      <th className="px-2 py-2">Holiday Name</th>
                      <th className="px-2 py-2">Type</th>
                      <th className="px-3 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((r) => (
                      <tr key={r.key} className="hover:bg-slate-50/70">
                        <td className="px-3 py-1.5">
                          <input
                            type="checkbox"
                            checked={r.selected}
                            onChange={() => toggleRow(r.key)}
                            className="rounded border-slate-300"
                          />
                        </td>
                        <td className="px-2 py-1.5 font-mono text-[11px] text-slate-700">{r.date}</td>
                        <td className="px-2 py-1.5 font-medium text-slate-900">{r.name}</td>
                        <td className="px-2 py-1.5 text-slate-500">{r.type}</td>
                        <td className="px-3 py-1.5 text-right">
                          {r.isExisting ? (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                              Update
                            </span>
                          ) : (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                              New
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/50 px-5 py-3">
          <Button variant="outline" size="sm" onClick={onClose} disabled={importing}>
            Cancel
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={handleImport}
            disabled={importing || selectedRows.length === 0}
          >
            {importing && <Spinner className="mr-1.5 size-3.5" />}
            <span>Import {selectedRows.length || ''} Holiday{selectedRows.length === 1 ? '' : 's'}</span>
          </Button>
        </div>
      </div>
    </div>
  )
}
