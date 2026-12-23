"use client"

import * as React from 'react'
import { Button } from '@hryantra/ui'
import { Download, FileSpreadsheet, Upload, X } from 'lucide-react'
import * as XLSX from 'xlsx'
import { api } from '@/shared/api'

type ImportMode = 'employees' | 'candidates'

type Props = {
  open: boolean
  onClose: () => void
  onImported: () => void
  mode?: ImportMode
}

type ImportRow = {
  name: string
  firstName: string
  lastName: string
  email: string
  employeeId: string
  role: string
  department: string
  phone: string
  joinDate: string
  country: string
  city: string
  ctc: string
}

type ParseResult = {
  rows: ImportRow[]
  headersFound: boolean
}

const EMPLOYEE_TEMPLATE_HEADERS = [
  'name',
  'email',
  'employeeId',
  'role',
  'department',
  'phone',
  'joiningDate',
]

const CANDIDATE_TEMPLATE_HEADERS = [
  'name',
  'email',
  'role',
  'department',
  'phone',
  'joiningDate',
  'country',
  'city',
  'ctc',
]

const EMPLOYEE_TEMPLATE_SAMPLE_ROWS = [
  ['Asha Mehta', 'asha.mehta.test@example.com', 'EMP-T01', 'Software Engineer', 'Engineering', '9876500001', '2026-12-01'],
  ['Rahul Iyer', 'rahul.iyer.test@example.com', 'EMP-T02', 'HR Executive', 'Human Resources', '9876500002', '2026-12-05'],
  ['Neha Kapoor', 'neha.kapoor.test@example.com', 'EMP-T03', 'Accountant', 'Finance', '9876500003', '2026-12-10'],
]

const CANDIDATE_TEMPLATE_SAMPLE_ROWS = [
  ['Asha Mehta', 'asha.mehta.test@example.com', 'Software Engineer', 'Engineering', '9876500001', '2026-12-01', 'India', 'Bengaluru', '1200000'],
  ['Rahul Iyer', 'rahul.iyer.test@example.com', 'HR Executive', 'Human Resources', '9876500002', '2026-12-05', 'India', 'Mumbai', '800000'],
  ['Neha Kapoor', 'neha.kapoor.test@example.com', 'Accountant', 'Finance', '9876500003', '2026-12-10', 'India', 'Pune', '700000'],
]

const HEADER_HINTS = new Set([
  'name',
  'fullname',
  'employeename',
  'firstname',
  'lastname',
  'email',
  'emailaddress',
  'mail',
  'employeeid',
  'employeecode',
  'empcode',
  'role',
  'designation',
  'department',
  'phone',
  'joiningdate',
  'joindate',
  'country',
  'city',
  'ctc',
])

function normalizeHeader(value: unknown) {
  return String(value || '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '')
}

function cellText(value: unknown) {
  if (value == null) return ''
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10)
  }
  return String(value).trim()
}

function excelSerialToDate(value: number) {
  const utc = Math.round((value - 25569) * 86400 * 1000)
  const date = new Date(utc)
  if (Number.isNaN(date.getTime())) return ''
  return date.toISOString().slice(0, 10)
}

function normalizeDate(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return excelSerialToDate(value)
  const text = cellText(value)
  if (!text) return new Date().toISOString().slice(0, 10)
  const parsed = new Date(text)
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10)
  return text
}

function pick(row: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    if (row[key] != null && String(row[key]).trim() !== '') return row[key]
  }
  return ''
}

function mapSheetRows(rawRows: Record<string, unknown>[]): ImportRow[] {
  return rawRows
    .map((raw) => {
      const row: Record<string, unknown> = {}
      Object.entries(raw).forEach(([key, value]) => {
        row[normalizeHeader(key)] = value
      })

      const firstName = cellText(pick(row, ['firstname', 'first']))
      const lastName = cellText(pick(row, ['lastname', 'last']))
      const name = cellText(pick(row, ['name', 'fullname', 'employeename'])) || `${firstName} ${lastName}`.trim()
      const nameParts = name.split(/\s+/).filter(Boolean)

      return {
        name,
        firstName: firstName || nameParts[0] || '',
        lastName: lastName || nameParts.slice(1).join(' ') || nameParts[0] || '',
        email: cellText(pick(row, ['email', 'emailaddress', 'mail'])).toLowerCase(),
        employeeId: cellText(pick(row, ['employeeid', 'employeecode', 'empcode', 'code'])),
        role: cellText(pick(row, ['role', 'designation', 'title', 'jobtitle'])) || 'Employee',
        department: cellText(pick(row, ['department', 'dept'])) || 'General',
        phone: cellText(pick(row, ['phone', 'mobile', 'phonenumber'])),
        joinDate: normalizeDate(pick(row, ['joiningdate', 'joindate', 'dateofjoining', 'doj'])),
        country: cellText(pick(row, ['country'])),
        city: cellText(pick(row, ['city'])),
        ctc: cellText(pick(row, ['ctc', 'annualctc', 'compensation'])),
      }
    })
    .filter((row) => row.name || row.email)
}

function findHeaderRowIndex(aoa: unknown[][]) {
  const limit = Math.min(aoa.length, 25)
  for (let index = 0; index < limit; index += 1) {
    const headers = (aoa[index] || []).map(normalizeHeader).filter(Boolean)
    const hits = headers.filter((header) => HEADER_HINTS.has(header))
    if (hits.includes('name') || hits.includes('email') || hits.includes('fullname') || hits.includes('employeename') || hits.length >= 2) {
      return index
    }
  }
  return -1
}

function aoaToObjects(aoa: unknown[][], headerIndex: number) {
  const headers = (aoa[headerIndex] || []).map((header) => String(header || '').replace(/^\uFEFF/, '').trim())
  return aoa
    .slice(headerIndex + 1)
    .filter((row) => (row || []).some((cell) => cellText(cell) !== ''))
    .map((row) => {
      const record: Record<string, unknown> = {}
      headers.forEach((header, index) => {
        if (header) record[header] = row?.[index] ?? ''
      })
      return record
    })
}

function parseAoa(aoa: unknown[][]): ParseResult {
  const headerIndex = findHeaderRowIndex(aoa)
  if (headerIndex < 0) return { rows: [], headersFound: false }
  return {
    rows: mapSheetRows(aoaToObjects(aoa, headerIndex)),
    headersFound: true,
  }
}

function splitCsvLine(line: string) {
  const cells: string[] = []
  let current = ''
  let quoted = false
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        current += '"'
        index += 1
      } else {
        quoted = !quoted
      }
      continue
    }
    if (!quoted && (char === ',' || char === ';' || char === '\t')) {
      cells.push(current.trim())
      current = ''
      continue
    }
    current += char
  }
  cells.push(current.trim())
  return cells
}

function parseCsv(text: string): ParseResult {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim())
  if (!lines.length) return { rows: [], headersFound: false }
  return parseAoa(lines.map(splitCsvLine))
}

function workbookToResult(workbook: XLSX.WorkBook): ParseResult {
  let headersFound = false
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName]
    if (!sheet) continue
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: false })
    const parsed = parseAoa(aoa)
    if (parsed.headersFound) headersFound = true
    if (parsed.rows.length) return parsed
  }
  return { rows: [], headersFound }
}

async function parseSpreadsheet(file: File): Promise<ParseResult> {
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.csv')) {
    return parseCsv(await file.text())
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  const workbook = XLSX.read(bytes, { type: 'array', cellDates: true })
  return workbookToResult(workbook)
}

function downloadTemplate(mode: ImportMode) {
  const headers = mode === 'candidates' ? CANDIDATE_TEMPLATE_HEADERS : EMPLOYEE_TEMPLATE_HEADERS
  const samples = mode === 'candidates' ? CANDIDATE_TEMPLATE_SAMPLE_ROWS : EMPLOYEE_TEMPLATE_SAMPLE_ROWS
  const lines = [headers, ...samples].map((row) =>
    row.map((cell) => {
      const value = String(cell ?? '')
      return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
    }).join(',')
  )
  const blob = new Blob([`\uFEFF${lines.join('\n')}\n`], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = mode === 'candidates' ? 'hrms-onboarding-candidate-import-template.csv' : 'hrms-employee-import-template.csv'
  link.click()
  URL.revokeObjectURL(url)
}

export function BulkImportModal({ open, onClose, onImported, mode = 'employees' }: Props) {
  const isCandidates = mode === 'candidates'
  const columnHint = isCandidates
    ? 'name, email, role, department, phone, joiningDate, country, city, ctc'
    : 'name, email, employeeId, role, department, phone, joiningDate'
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = React.useState('')
  const [rows, setRows] = React.useState<ImportRow[]>([])
  const [loading, setLoading] = React.useState(false)
  const [parsing, setParsing] = React.useState(false)
  const [error, setError] = React.useState('')
  const [result, setResult] = React.useState('')

  const resetState = () => {
    setFileName('')
    setRows([])
    setError('')
    setResult('')
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleClose = () => {
    resetState()
    onClose()
  }

  const handleFile = async (file?: File) => {
    if (!file) return
    setParsing(true)
    setError('')
    setResult('')
    try {
      const parsed = await parseSpreadsheet(file)
      if (!parsed.rows.length) {
        setRows([])
        setFileName(file.name)
        setError(
          parsed.headersFound
            ? `This file has the template columns but no ${isCandidates ? 'candidate' : 'employee'} rows. Add at least one name and email under the header row, then upload again.`
            : `No ${isCandidates ? 'candidate' : 'employee'} rows found. Use the template columns: ${columnHint}.`
        )
        return
      }
      setFileName(file.name)
      setRows(parsed.rows)
    } catch (e: any) {
      setRows([])
      setFileName('')
      setError(e.message || 'Could not read that CSV or Excel file')
    } finally {
      setParsing(false)
    }
  }

  const handleImport = async () => {
    if (!rows.length) {
      setError(`Upload a CSV or Excel file with ${isCandidates ? 'candidate' : 'employee'} rows first`)
      return
    }

    const invalid = rows.find((row) => !row.name || !row.email)
    if (invalid) {
      setError('Each row needs a name and email')
      return
    }

    setLoading(true)
    setError('')
    setResult('')
    try {
      if (mode === 'candidates') {
        const res = await api.onboarding.bulkImport(
          rows.map((row) => ({
            name: row.name,
            email: row.email,
            role: row.role,
            department: row.department,
            phone: row.phone,
            joinDate: row.joinDate,
            country: row.country || 'India',
            city: row.city || undefined,
          }))
        )
        const created = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : []
        if (!created.length) {
          setError(res?.message || 'No candidates were added')
          return
        }
        onImported()
        handleClose()
        return
      }

      const res = await api.employees.bulkCreate(
        rows.map((row) => ({
          name: row.name,
          firstName: row.firstName,
          lastName: row.lastName,
          email: row.email,
          employeeId: row.employeeId,
          designation: row.role,
          department: row.department,
          phone: row.phone,
          joiningDate: row.joinDate,
        }))
      )
      const createdCount = res?.createdCount || 0
      const errorCount = res?.errorCount || 0
      if (!createdCount) {
        setError(res?.message || res?.errors?.[0]?.message || 'No employees were added')
        return
      }
      onImported()
      if (errorCount) {
        setResult(`Added ${createdCount} employee${createdCount === 1 ? '' : 's'}. ${errorCount} row${errorCount === 1 ? '' : 's'} could not be added.`)
        setError(res.errors.map((item: any) => `Row ${item.row}: ${item.message}`).join(' · '))
        return
      }
      handleClose()
    } catch (e: any) {
      setError(e.message || 'Import failed')
    } finally {
      setLoading(false)
    }
  }

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[200] flex justify-end bg-slate-900/25"
      onClick={handleClose}
    >
      <div
        className="h-full relative w-full max-w-2xl bg-white p-6 max-h-screen border-l border-indigo-100/70 shadow-[-18px_0_40px_-24px_rgba(15,23,42,0.28)] flex flex-col overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="size-9 rounded-xl bg-indigo-50 border border-indigo-200/80 flex items-center justify-center text-indigo-600">
              <Upload className="size-4.5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 leading-tight">
                {isCandidates ? 'Bulk Import Candidates' : 'Import Employees from CSV'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {isCandidates
                  ? 'Upload a CSV or Excel file to add onboarding candidates.'
                  : 'Upload a CSV file to add employees directly to the roster.'}
              </p>
            </div>
          </div>
          <button onClick={handleClose} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors">
            <X className="size-5" />
          </button>
        </div>

        {error && <div className="mb-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs p-3 font-medium">{error}</div>}
        {result && <div className="mb-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs p-3 font-medium">{result}</div>}

        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500">
            Columns: {columnHint}. Keep the header row and put {isCandidates ? 'candidates' : 'employees'} on the rows below it.
          </p>
          <Button variant="outline" size="sm" onClick={() => downloadTemplate(mode)} className="text-xs h-8 text-slate-700 border-slate-200 hover:bg-slate-50">
            <Download className="size-3.5 mr-1.5" />
            Download CSV template
          </Button>
        </div>

        <label
          htmlFor="hrms-employee-excel-import"
          className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-200 bg-gradient-to-br from-white via-indigo-50/40 to-violet-50/30 px-4 py-8 text-center hover:border-indigo-300 hover:bg-indigo-50/40"
        >
          <input
            id="hrms-employee-excel-import"
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            className="sr-only"
            disabled={parsing || loading}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              handleFile(file)
            }}
          />
          <FileSpreadsheet className="size-8 text-indigo-500" />
          <span className="text-sm font-medium text-slate-800">
            {parsing ? 'Reading file…' : fileName || (isCandidates ? 'Click to upload CSV or Excel' : 'Click to upload CSV')}
          </span>
          <span className="text-xs text-slate-500">
            {isCandidates ? '.csv, .xlsx, or .xls with candidate rows under the header' : '.csv with employee rows under the header'}
          </span>
        </label>

        {rows.length > 0 && (
          <div className="mt-4 overflow-hidden rounded-xl border border-slate-200">
            <div className="border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600">
              {rows.length} {isCandidates ? 'candidate' : 'employee'}{rows.length === 1 ? '' : 's'} ready to add
            </div>
            <div className="max-h-48 overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-white text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Name</th>
                    <th className="px-3 py-2 font-semibold">Email</th>
                    <th className="px-3 py-2 font-semibold">Role</th>
                    <th className="px-3 py-2 font-semibold">Department</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 20).map((row, index) => (
                    <tr key={`${row.email}-${index}`} className="border-t border-slate-100">
                      <td className="px-3 py-2 text-slate-800">{row.name || '—'}</td>
                      <td className="px-3 py-2 text-slate-600">{row.email || '—'}</td>
                      <td className="px-3 py-2 text-slate-600">{row.role}</td>
                      <td className="px-3 py-2 text-slate-600">{row.department}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length > 20 && (
              <div className="border-t border-slate-100 px-3 py-2 text-[11px] text-slate-500">
                Showing first 20 of {rows.length} rows
              </div>
            )}
          </div>
        )}

        <div className="mt-4 flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
          <Button variant="outline" size="sm" onClick={handleClose} className="text-xs h-8 text-slate-700 border-slate-200 hover:bg-slate-50">
            Cancel
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={handleImport}
            disabled={loading || parsing || rows.length === 0}
            className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs h-8 shadow-xs"
          >
            <Upload className="size-3.5 mr-1.5" />
            {loading ? (isCandidates ? 'Adding candidates…' : 'Adding employees…') : (isCandidates ? 'Import Candidates' : 'Import Employees')}
          </Button>
        </div>
      </div>
    </div>
  )
}
