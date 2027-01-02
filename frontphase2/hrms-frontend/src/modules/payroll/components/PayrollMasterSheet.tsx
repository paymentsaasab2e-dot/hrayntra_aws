'use client'

import * as React from 'react'
import { Download, Printer, FileText } from 'lucide-react'
import { Button } from '@hryantra/ui'

export interface MasterSheetRow {
  sn: number
  payslipId: string
  employeeId: string
  employeeCode: string
  name: string
  nationality: string
  location: string
  designation: string
  dateOfIncrease: string | null
  previousSalary: number
  increaseAmount: number
  monthlySalary: number
  allowancesBonuses: number
  daysInMonth: number
  presentDays: number
  absentDays: number
  lopDays: number
  annualLeaveDays: number
  extraDays: number
  paidSalaryDays: number
  extraPay: number
  grossPay: number
  netSalary: number
  cnpsEe: number
  cnpsEr: number
  cnpsTotal: number
  taxesAndFunds: number
  insuranceAmount: number
  payrollCost: number
  marginAmount: number
  vatAmount: number
  totalPayable: number
  advancesDeducted: number
  netToPayEmployee: number
  remarks: string
  onHold: boolean
  currency: string
  clientId?: string | null
  clientName?: string | null
  breakdown?: {
    basicSalary: number
    additionalSalary: number
    transportAllowance: number
    seniorityBonus: number
    otherEarnings: number
    cnpsPensionEe: number
    irpp: number
    cac: number
    cfcEe: number
    rav: number
    tdl: number
    otherEe: number
    totalEeDeductions: number
    cnpsPensionEr: number
    cnpsFamilyEr: number
    workAccidentEr: number
    cfcEr: number
    fneEr: number
    otherEr: number
    totalErContributions: number
  }
}

export interface MasterSheetData {
  companyName: string
  period: string
  currency: string
  status: string
  daysInMonth: number
  rows: MasterSheetRow[]
}

function fmtNum(value: number, currency: string) {
  const c = String(currency || 'INR').toUpperCase()
  const decimals = c === 'XAF' || c === 'XOF' || c === 'JPY' || c === 'INR' ? 0 : 2
  const n = Number(value || 0)
  if (n === 0) return '—'
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
}

function fmtNumAlways(value: number, currency: string) {
  const c = String(currency || 'INR').toUpperCase()
  const decimals = c === 'XAF' || c === 'XOF' || c === 'JPY' || c === 'INR' ? 0 : 2
  return Number(value || 0).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
}

function fmtDateShort(iso?: string | null) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' })
}

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
]
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

function chunkToWords(n: number): string {
  if (n === 0) return ''
  if (n < 20) return ONES[n]
  if (n < 100) return `${TENS[Math.floor(n / 10)]}${n % 10 ? ' ' + ONES[n % 10] : ''}`
  return `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ' ' + chunkToWords(n % 100) : ''}`
}

function numberToEnglishWords(value: number): string {
  let n = Math.round(Math.abs(Number(value) || 0))
  if (n === 0) return 'Zero'
  const scales = ['', 'Thousand', 'Million', 'Billion']
  const parts: string[] = []
  let idx = 0
  while (n > 0) {
    const chunk = n % 1000
    if (chunk > 0) {
      parts.unshift(`${chunkToWords(chunk)}${scales[idx] ? ' ' + scales[idx] : ''}`)
    }
    n = Math.floor(n / 1000)
    idx += 1
  }
  return parts.join(' ').trim()
}

function currencyLabel(cur: string) {
  const c = String(cur || 'XAF').toUpperCase()
  if (c === 'XAF' || c === 'XOF') return 'FCFA'
  return c
}

function currencyWordsLabel(cur: string) {
  const c = String(cur || 'XAF').toUpperCase()
  if (c === 'XAF' || c === 'XOF') return 'CFA francs'
  if (c === 'INR') return 'Rupees'
  return c
}

export function PayrollMasterSheet({
  sheet,
  runCode,
  onOpenPayslip,
  viewMode = 'monthly',
  initialClientFilter,
}: {
  sheet: MasterSheetData
  runCode?: string
  onOpenPayslip?: (payslipId: string) => void
  viewMode?: 'monthly' | 'annual'
  initialClientFilter?: string
}) {
  const isAnnual = viewMode === 'annual'
  const mult = isAnnual ? 12 : 1
  const modeLabel = isAnnual ? 'Annual' : 'Monthly'
  const [clientFilter, setClientFilter] = React.useState(initialClientFilter || 'ALL')
  React.useEffect(() => {
    if (initialClientFilter) setClientFilter(initialClientFilter)
  }, [initialClientFilter])
  const [sheetMode, setSheetMode] = React.useState<'summary' | 'detailed'>('summary')

  const availableClients = React.useMemo(() => {
    const map = new Map<string, string>()
    for (const r of sheet?.rows || []) {
      const key = r.clientId || (r.clientName ? `name:${r.clientName}` : '')
      if (key && r.clientName) map.set(key, r.clientName)
    }
    return Array.from(map.entries()).map(([key, name]) => ({ key, name }))
  }, [sheet?.rows])

  const rows = React.useMemo(() => {
    const rawAll = sheet?.rows || []
    const raw =
      clientFilter === 'ALL'
        ? rawAll
        : clientFilter === 'UNASSIGNED'
          ? rawAll.filter((r) => !r.clientId && !r.clientName)
          : rawAll.filter(
              (r) => r.clientId === clientFilter || `name:${r.clientName}` === clientFilter
            )
    if (!isAnnual) return raw
    return raw.map((r) => ({
      ...r,
      previousSalary: r.previousSalary * mult,
      increaseAmount: r.increaseAmount * mult,
      monthlySalary: r.monthlySalary * mult,
      allowancesBonuses: r.allowancesBonuses * mult,
      extraPay: r.extraPay * mult,
      netSalary: r.netSalary * mult,
      cnpsEe: r.cnpsEe * mult,
      cnpsEr: r.cnpsEr * mult,
      cnpsTotal: r.cnpsTotal * mult,
      taxesAndFunds: r.taxesAndFunds * mult,
      insuranceAmount: r.insuranceAmount * mult,
      payrollCost: r.payrollCost * mult,
      marginAmount: r.marginAmount * mult,
      vatAmount: r.vatAmount * mult,
      totalPayable: r.totalPayable * mult,
      advancesDeducted: r.advancesDeducted * mult,
      netToPayEmployee: r.netToPayEmployee * mult,
    }))
  }, [sheet?.rows, isAnnual, mult, clientFilter])
  const currency = String(sheet?.currency || 'XAF').toUpperCase()
  const curBadge = currencyLabel(currency)
  const [yr, mo] = String(sheet?.period || '').split('-')
  const periodLabel = yr && mo ? `${mo}/${yr}` : sheet?.period || ''
  const salaryColLabel = isAnnual ? 'Annual salary' : 'Monthly salary'
  const modeSubLabel = isAnnual ? 'Annualized (×12 from monthly)' : 'Monthly basis'

  const totals = React.useMemo(() => {
    const sum = (fn: (r: MasterSheetRow) => number) =>
      rows.reduce((acc, r) => acc + Number(fn(r) || 0), 0)
    return {
      staffPaid: rows.filter((r) => !r.onHold && (r.paidSalaryDays > 0 || r.netToPayEmployee > 0)).length,
      previousSalary: sum((r) => r.previousSalary),
      increaseAmount: sum((r) => r.increaseAmount),
      monthlySalary: sum((r) => r.monthlySalary),
      allowancesBonuses: sum((r) => r.allowancesBonuses),
      extraPay: sum((r) => r.extraPay),
      netSalary: sum((r) => r.netSalary),
      cnpsTotal: sum((r) => r.cnpsTotal),
      taxesAndFunds: sum((r) => r.taxesAndFunds),
      insuranceAmount: sum((r) => r.insuranceAmount),
      payrollCost: sum((r) => r.payrollCost),
      marginAmount: sum((r) => r.marginAmount),
      vatAmount: sum((r) => r.vatAmount),
      totalPayable: sum((r) => r.totalPayable),
      advancesDeducted: sum((r) => r.advancesDeducted),
      netToPayEmployee: sum((r) => r.netToPayEmployee),
      statutoryAndIns: sum((r) => r.cnpsTotal + r.taxesAndFunds + r.insuranceAmount),
      marginAndVat: sum((r) => r.marginAmount + r.vatAmount),
    }
  }, [rows])

  const handleExportCsv = () => {
    const headers = [
      'S/N', 'Name', 'Nationality', 'Location', 'Designation',
      'Date of increase', 'Previous salary', 'Increase', salaryColLabel, 'Allowances, bonuses',
      'Days in month', 'Absent', 'Unpaid days', 'Annual leave', 'Extra days', 'Paid salary days',
      'Extra pay', 'NET SALARY',
      'CNPS', 'Taxes and funds', 'Insurance', 'PAYROLL COST', 'Margin', 'VAT', 'TOTAL PAYABLE',
      'Advances deducted', 'NET TO PAY EMPLOYEE', 'Remarks',
    ]
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const csvRows = rows.map((r) =>
      [
        r.sn, r.name, r.nationality, r.location, r.designation,
        r.dateOfIncrease || '', r.previousSalary, r.increaseAmount, r.monthlySalary, r.allowancesBonuses,
        r.daysInMonth, r.absentDays, r.lopDays, r.annualLeaveDays, r.extraDays, r.paidSalaryDays,
        r.extraPay, r.netSalary,
        r.cnpsTotal, r.taxesAndFunds, r.insuranceAmount, r.payrollCost, r.marginAmount, r.vatAmount, r.totalPayable,
        r.advancesDeducted, r.netToPayEmployee, r.remarks,
      ].map(esc).join(',')
    )
    const totalLine = [
      '', `TOTAL (${curBadge})`, '', '', '',
      '', totals.previousSalary, totals.increaseAmount, totals.monthlySalary, totals.allowancesBonuses,
      '', '', '', '', '', '',
      totals.extraPay, totals.netSalary,
      totals.cnpsTotal, totals.taxesAndFunds, totals.insuranceAmount, totals.payrollCost, totals.marginAmount, totals.vatAmount, totals.totalPayable,
      totals.advancesDeducted, totals.netToPayEmployee, '',
    ].map(esc).join(',')
    const content = [headers.map(esc).join(','), ...csvRows, totalLine].join('\n')
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `payroll-${sheet.period}-${viewMode}-${currency}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handlePrintPdf = () => {
    const trs = rows
      .map(
        (r) => `
      <tr>
        <td style="text-align:center">${r.sn}</td>
        <td style="font-weight:600;white-space:nowrap">${r.name}</td>
        <td>${r.nationality}</td>
        <td>${r.location}</td>
        <td>${r.designation}</td>
        <td style="text-align:center">${fmtDateShort(r.dateOfIncrease)}</td>
        <td class="num">${fmtNum(r.previousSalary, currency)}</td>
        <td class="num">${fmtNum(r.increaseAmount, currency)}</td>
        <td class="num"><strong>${fmtNumAlways(r.monthlySalary, currency)}</strong></td>
        <td class="num">${fmtNum(r.allowancesBonuses, currency)}</td>
        <td class="num">${r.daysInMonth}</td>
        <td class="num">${r.absentDays || '—'}</td>
        <td class="num">${r.lopDays || '—'}</td>
        <td class="num">${r.annualLeaveDays || '—'}</td>
        <td class="num">${r.extraDays || '—'}</td>
        <td class="num"><strong>${r.paidSalaryDays}</strong></td>
        <td class="num">${fmtNum(r.extraPay, currency)}</td>
        <td class="num"><strong>${fmtNumAlways(r.netSalary, currency)}</strong></td>
        <td class="num">${fmtNumAlways(r.cnpsTotal, currency)}</td>
        <td class="num">${fmtNumAlways(r.taxesAndFunds, currency)}</td>
        <td class="num">${fmtNum(r.insuranceAmount, currency)}</td>
        <td class="num"><strong>${fmtNumAlways(r.payrollCost, currency)}</strong></td>
        <td class="num">${fmtNum(r.marginAmount, currency)}</td>
        <td class="num">${fmtNum(r.vatAmount, currency)}</td>
        <td class="num"><strong>${fmtNumAlways(r.totalPayable, currency)}</strong></td>
        <td class="num">${fmtNum(r.advancesDeducted, currency)}</td>
        <td class="num"><strong>${fmtNumAlways(r.netToPayEmployee, currency)}</strong></td>
        <td>${r.remarks || ''}</td>
      </tr>`
      )
      .join('')

    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${sheet.companyName} — Payroll ${periodLabel}</title>
<style>
  @page { size: landscape A3; margin: 10mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 0; font-size: 9px; }
  .banner { background: #133c4c; color: #fff; padding: 10px 14px; }
  .banner h1 { margin: 0; font-size: 15px; letter-spacing: 0.4px; }
  .banner p { margin: 3px 0 0; font-size: 9.5px; color: #cbd5e1; }
  .kpis { display: grid; grid-template-columns: repeat(7, 1fr); margin: 8px 0; border: 1px solid #cbd5e1; }
  .kpi { padding: 8px 10px; text-align: center; border-right: 1px solid #e2e8f0; background: #f8fafc; }
  .kpi:last-child { border-right: 0; background: #133c4c; color: #fff; }
  .kpi .lbl { font-size: 8px; color: #64748b; text-transform: uppercase; }
  .kpi:last-child .lbl { color: #cbd5e1; }
  .kpi .val { font-size: 13px; font-weight: 800; margin-top: 2px; }
  .words { font-size: 9px; margin: 6px 0 10px; color: #334155; }
  table { width: 100%; border-collapse: collapse; font-size: 8px; }
  th, td { border: 1px solid #cbd5e1; padding: 4px 5px; }
  .grp th { color: #fff; font-size: 8px; text-transform: uppercase; letter-spacing: 0.3px; text-align: left; }
  .sub th { background: #164e63; color: #fff; font-weight: 600; text-align: center; vertical-align: bottom; }
  .num { text-align: right; white-space: nowrap; }
  tbody tr:nth-child(even) { background: #f8fafc; }
  tfoot td { background: #133c4c; color: #fff; font-weight: 700; }
  .sigs { display: flex; justify-content: space-between; margin-top: 18px; font-size: 9.5px; font-weight: 600; }
</style>
</head>
<body>
  <div class="banner">
    <h1>${sheet.companyName.toUpperCase()} — PAYROLL ${periodLabel} (${modeLabel.toUpperCase()})</h1>
    <p>Run: ${runCode || sheet.period} &nbsp;|&nbsp; Status: ${sheet.status} &nbsp;|&nbsp; ${modeSubLabel} &nbsp;|&nbsp; Amounts in ${curBadge}</p>
  </div>
  <div class="kpis">
    <div class="kpi"><div class="lbl">Staff paid</div><div class="val">${totals.staffPaid}</div></div>
    <div class="kpi"><div class="lbl">Net salaries to pay</div><div class="val">${fmtNumAlways(totals.netToPayEmployee, currency)}</div></div>
    <div class="kpi"><div class="lbl">CNPS, taxes, insurance</div><div class="val">${fmtNumAlways(totals.statutoryAndIns, currency)}</div></div>
    <div class="kpi"><div class="lbl">Payroll cost</div><div class="val">${fmtNumAlways(totals.payrollCost, currency)}</div></div>
    <div class="kpi"><div class="lbl">Margin and VAT</div><div class="val">${fmtNumAlways(totals.marginAndVat, currency)}</div></div>
    <div class="kpi"><div class="lbl">Advances deducted</div><div class="val">${fmtNumAlways(totals.advancesDeducted, currency)}</div></div>
    <div class="kpi"><div class="lbl">TO PAY BY CLIENT</div><div class="val">${fmtNumAlways(totals.totalPayable, currency)}</div></div>
  </div>
  <div class="words">
    <div><strong>Net salaries in words:</strong> ${numberToEnglishWords(totals.netToPayEmployee)} ${currencyWordsLabel(currency)}</div>
    <div><strong>To pay by client in words:</strong> ${numberToEnglishWords(totals.totalPayable)} ${currencyWordsLabel(currency)}</div>
  </div>
  <table>
    <thead>
      <tr class="grp">
        <th colspan="5" style="background:#0f293a">EMPLOYEE</th>
        <th colspan="5" style="background:#0f766e">SALARY</th>
        <th colspan="6" style="background:#166534">DAYS</th>
        <th colspan="2" style="background:#a16207">PAY</th>
        <th colspan="7" style="background:#5b21b6">COST FOR THE CLIENT</th>
        <th colspan="3" style="background:#9f1239">EMPLOYEE PAYMENT</th>
      </tr>
      <tr class="sub">
        <th>S/N</th><th>Name</th><th>Nationality</th><th>Location</th><th>Designation</th>
        <th>Date of increase</th><th>Previous salary</th><th>Increase</th><th>${salaryColLabel}</th><th>Allowances, bonuses</th>
        <th>Days in month</th><th>Absent</th><th>Unpaid days</th><th>Annual leave</th><th>Extra days</th><th>Paid salary days</th>
        <th>Extra pay</th><th>NET SALARY</th>
        <th>CNPS</th><th>Taxes and funds</th><th>Insurance</th><th>PAYROLL COST</th><th>Margin</th><th>VAT</th><th>TOTAL PAYABLE</th>
        <th>Advances deducted</th><th>NET TO PAY EMPLOYEE</th><th>Remarks</th>
      </tr>
    </thead>
    <tbody>${trs}</tbody>
    <tfoot>
      <tr>
        <td colspan="6">TOTAL (${curBadge})</td>
        <td class="num">${fmtNumAlways(totals.previousSalary, currency)}</td>
        <td class="num">${fmtNumAlways(totals.increaseAmount, currency)}</td>
        <td class="num">${fmtNumAlways(totals.monthlySalary, currency)}</td>
        <td class="num">${fmtNumAlways(totals.allowancesBonuses, currency)}</td>
        <td></td><td></td><td></td><td></td><td></td><td></td>
        <td class="num">${fmtNumAlways(totals.extraPay, currency)}</td>
        <td class="num">${fmtNumAlways(totals.netSalary, currency)}</td>
        <td class="num">${fmtNumAlways(totals.cnpsTotal, currency)}</td>
        <td class="num">${fmtNumAlways(totals.taxesAndFunds, currency)}</td>
        <td class="num">${fmtNumAlways(totals.insuranceAmount, currency)}</td>
        <td class="num">${fmtNumAlways(totals.payrollCost, currency)}</td>
        <td class="num">${fmtNumAlways(totals.marginAmount, currency)}</td>
        <td class="num">${fmtNumAlways(totals.vatAmount, currency)}</td>
        <td class="num">${fmtNumAlways(totals.totalPayable, currency)}</td>
        <td class="num">${fmtNumAlways(totals.advancesDeducted, currency)}</td>
        <td class="num">${fmtNumAlways(totals.netToPayEmployee, currency)}</td>
        <td></td>
      </tr>
    </tfoot>
  </table>
  <div class="sigs">
    <span>Prepared by, date: _______________________</span>
    <span>Approved by, date: _______________________</span>
    <span>Client confirmation, date and stamp: _______________________</span>
  </div>
  <script>window.onload = () => setTimeout(() => window.print(), 250);</script>
</body>
</html>`
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
    const blobUrl = URL.createObjectURL(blob)
    const win = window.open(blobUrl, '_blank', 'noopener,noreferrer')
    if (win) setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000)
  }

  return (
    <div className="space-y-3">
      {/* Dark-Teal Executive Banner matching Africa Access PDF */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#133c4c] px-4 py-3 text-white">
          <div>
            <h4 className="text-sm font-extrabold tracking-wide uppercase">
              {sheet.companyName} — PAYROLL {periodLabel}
              <span className="ml-2 rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wider">
                {modeLabel}
              </span>
            </h4>
            <p className="mt-0.5 text-[11px] text-slate-200">
              Run: <strong>{runCode || sheet.period}</strong> · Status: <strong>{sheet.status}</strong> ·{' '}
              <strong>{modeSubLabel}</strong> · Amounts in <strong>{curBadge}</strong>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-white/25 bg-white/10 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setSheetMode('summary')}
                className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                  sheetMode === 'summary' ? 'bg-white text-slate-900' : 'text-white/85 hover:text-white'
                }`}
              >
                Summary (28 cols)
              </button>
              <button
                type="button"
                onClick={() => setSheetMode('detailed')}
                className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                  sheetMode === 'detailed' ? 'bg-white text-slate-900' : 'text-white/85 hover:text-white'
                }`}
              >
                Detailed (All Components)
              </button>
            </div>
            {availableClients.length > 0 && (
              <select
                value={clientFilter}
                onChange={(e) => setClientFilter(e.target.value)}
                aria-label="Filter by client"
                className="h-8 rounded-lg border border-white/25 bg-white/10 px-2.5 text-xs font-semibold text-white focus:outline-none [&>option]:text-slate-900"
              >
                <option value="ALL">All Clients ({sheet?.rows?.length || 0})</option>
                {availableClients.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.name}
                  </option>
                ))}
                <option value="UNASSIGNED">Unassigned</option>
              </select>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={handleExportCsv}
              className="h-8 border-white/25 bg-white/10 text-xs font-semibold text-white hover:bg-white/20"
            >
              <Download className="mr-1 size-3.5" /> CSV
            </Button>
            <Button
              size="sm"
              onClick={handlePrintPdf}
              className="h-8 bg-emerald-500 text-xs font-bold text-white hover:bg-emerald-600"
            >
              <Printer className="mr-1 size-3.5" /> Print / PDF Sheet
            </Button>
          </div>
        </div>

        {/* 7-block KPI Summary Bar */}
        <div className="grid grid-cols-2 border-b border-slate-200 sm:grid-cols-4 lg:grid-cols-7">
          <div className="border-b border-r border-slate-200 bg-slate-50/80 px-3 py-2.5 text-center lg:border-b-0">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Staff paid</div>
            <div className="mt-0.5 text-lg font-extrabold text-slate-900">{totals.staffPaid}</div>
          </div>
          <div className="border-b border-r border-slate-200 bg-slate-50/80 px-3 py-2.5 text-center lg:border-b-0">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Net salaries to pay</div>
            <div className="mt-0.5 text-base font-extrabold text-slate-900">{fmtNumAlways(totals.netToPayEmployee, currency)}</div>
          </div>
          <div className="border-b border-r border-slate-200 bg-slate-50/80 px-3 py-2.5 text-center lg:border-b-0">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">CNPS, taxes, insurance</div>
            <div className="mt-0.5 text-base font-extrabold text-slate-900">{fmtNumAlways(totals.statutoryAndIns, currency)}</div>
          </div>
          <div className="border-b border-r border-slate-200 bg-slate-50/80 px-3 py-2.5 text-center lg:border-b-0">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Payroll cost</div>
            <div className="mt-0.5 text-base font-extrabold text-slate-900">{fmtNumAlways(totals.payrollCost, currency)}</div>
          </div>
          <div className="border-b border-r border-slate-200 bg-slate-50/80 px-3 py-2.5 text-center lg:border-b-0">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Margin and VAT</div>
            <div className="mt-0.5 text-base font-extrabold text-slate-900">{fmtNumAlways(totals.marginAndVat, currency)}</div>
          </div>
          <div className="border-b border-r border-slate-200 bg-slate-50/80 px-3 py-2.5 text-center lg:border-b-0">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Advances deducted</div>
            <div className="mt-0.5 text-base font-extrabold text-slate-900">{fmtNumAlways(totals.advancesDeducted, currency)}</div>
          </div>
          <div className="bg-[#133c4c] px-3 py-2.5 text-center text-white">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-200">TO PAY BY CLIENT</div>
            <div className="mt-0.5 text-base font-extrabold text-white">{fmtNumAlways(totals.totalPayable, currency)}</div>
          </div>
        </div>

        {/* Amounts in words */}
        <div className="border-b border-slate-100 bg-white px-4 py-2 text-[11px] text-slate-600">
          <div>
            <strong className="text-slate-800">Net salaries in words:</strong>{' '}
            {numberToEnglishWords(totals.netToPayEmployee)} {currencyWordsLabel(currency)}
          </div>
          <div>
            <strong className="text-slate-800">To pay by client in words:</strong>{' '}
            {numberToEnglishWords(totals.totalPayable)} {currencyWordsLabel(currency)}
          </div>
        </div>

        {/* Full Grouped Register Table (Summary 28 cols OR Detailed All Components) */}
        {sheetMode === 'detailed' ? (
          <div className="overflow-x-auto">
            <table className="min-w-[2050px] w-full border-collapse text-[11px]">
              <thead>
                <tr className="text-[10px] font-bold uppercase tracking-wider text-white">
                  <th colSpan={3} className="border-r border-white/20 bg-[#133c4c] px-2 py-1.5 text-left">Employee</th>
                  <th colSpan={6} className="border-r border-white/20 bg-emerald-700 px-2 py-1.5 text-center">Earnings Breakdown</th>
                  <th colSpan={8} className="border-r border-white/20 bg-rose-700 px-2 py-1.5 text-center">Employee Deductions (EE)</th>
                  <th colSpan={6} className="border-r border-white/20 bg-indigo-700 px-2 py-1.5 text-center">Employer Contributions (ER)</th>
                  <th colSpan={4} className="bg-purple-800 px-2 py-1.5 text-center">Net Pay &amp; Client Total</th>
                </tr>
                <tr className="bg-[#1b4b5e] text-[10px] font-semibold text-white">
                  <th className="sticky left-0 z-20 w-9 border border-white/15 bg-[#1b4b5e] px-2 py-2 text-center">#</th>
                  <th className="sticky left-9 z-20 min-w-[170px] border border-white/15 bg-[#1b4b5e] px-2.5 py-2 text-left">Employee</th>
                  <th className="border border-white/15 px-2 py-2 text-left">Client</th>
                  <th className="border border-white/15 px-2 py-2">Basic</th>
                  <th className="border border-white/15 px-2 py-2">Additional</th>
                  <th className="border border-white/15 px-2 py-2">Transport</th>
                  <th className="border border-white/15 px-2 py-2">Seniority</th>
                  <th className="border border-white/15 px-2 py-2">Other</th>
                  <th className="border border-white/15 bg-emerald-900/60 px-2 py-2">Gross Pay</th>
                  <th className="border border-white/15 px-2 py-2">CNPS EE</th>
                  <th className="border border-white/15 px-2 py-2">IRPP / Tax</th>
                  <th className="border border-white/15 px-2 py-2">CAC</th>
                  <th className="border border-white/15 px-2 py-2">CFC EE</th>
                  <th className="border border-white/15 px-2 py-2">RAV</th>
                  <th className="border border-white/15 px-2 py-2">TDL</th>
                  <th className="border border-white/15 px-2 py-2">Adv/Other</th>
                  <th className="border border-white/15 bg-rose-900/60 px-2 py-2">Total EE</th>
                  <th className="border border-white/15 px-2 py-2">CNPS Pen.</th>
                  <th className="border border-white/15 px-2 py-2">Family Ben.</th>
                  <th className="border border-white/15 px-2 py-2">Work Acc.</th>
                  <th className="border border-white/15 px-2 py-2">CFC ER</th>
                  <th className="border border-white/15 px-2 py-2">FNE</th>
                  <th className="border border-white/15 bg-indigo-900/60 px-2 py-2">Total ER</th>
                  <th className="border border-white/15 bg-emerald-900/70 px-2 py-2">Net Pay</th>
                  <th className="border border-white/15 px-2 py-2">Cost</th>
                  <th className="border border-white/15 px-2 py-2">Margin+VAT</th>
                  <th className="border border-white/15 bg-purple-950/70 px-2 py-2">Total Payable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {rows.map((r, i) => {
                  const b = r.breakdown || {
                    basicSalary: 0, additionalSalary: 0, transportAllowance: 0, seniorityBonus: 0, otherEarnings: 0,
                    cnpsPensionEe: 0, irpp: 0, cac: 0, cfcEe: 0, rav: 0, tdl: 0, otherEe: 0, totalEeDeductions: 0,
                    cnpsPensionEr: 0, cnpsFamilyEr: 0, workAccidentEr: 0, cfcEr: 0, fneEr: 0, otherEr: 0, totalErContributions: 0,
                  }
                  const m = isAnnual ? 12 : 1
                  return (
                    <tr
                      key={r.payslipId}
                      onClick={() => onOpenPayslip?.(r.payslipId)}
                      className={`cursor-pointer transition-colors hover:bg-indigo-50/50 ${i % 2 === 1 ? 'bg-slate-50/60' : 'bg-white'}`}
                    >
                      <td className="sticky left-0 z-10 border-r border-slate-200 bg-inherit px-2 py-2 text-center font-semibold text-slate-600">{r.sn}</td>
                      <td className="sticky left-9 z-10 border-r border-slate-200 bg-inherit px-2.5 py-2 font-bold text-slate-900 whitespace-nowrap">{r.name}</td>
                      <td className="border-r border-slate-200 px-2 py-2 text-slate-600 whitespace-nowrap">{r.clientName || '—'}</td>
                      <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums">{fmtNum(b.basicSalary * m, currency)}</td>
                      <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums">{fmtNum(b.additionalSalary * m, currency)}</td>
                      <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums">{fmtNum(b.transportAllowance * m, currency)}</td>
                      <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums">{fmtNum(b.seniorityBonus * m, currency)}</td>
                      <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums">{fmtNum(b.otherEarnings * m, currency)}</td>
                      <td className="border-r border-slate-200 bg-emerald-50/60 px-2 py-2 text-right font-bold tabular-nums text-emerald-900">{fmtNumAlways(r.grossPay * m, currency)}</td>
                      <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums">{fmtNum(b.cnpsPensionEe * m, currency)}</td>
                      <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums">{fmtNum(b.irpp * m, currency)}</td>
                      <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums">{fmtNum(b.cac * m, currency)}</td>
                      <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums">{fmtNum(b.cfcEe * m, currency)}</td>
                      <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums">{fmtNum(b.rav * m, currency)}</td>
                      <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums">{fmtNum(b.tdl * m, currency)}</td>
                      <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums">{fmtNum((b.otherEe * m) + r.advancesDeducted, currency)}</td>
                      <td className="border-r border-slate-200 bg-rose-50/60 px-2 py-2 text-right font-bold tabular-nums text-rose-800">{fmtNumAlways(b.totalEeDeductions * m, currency)}</td>
                      <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums">{fmtNum(b.cnpsPensionEr * m, currency)}</td>
                      <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums">{fmtNum(b.cnpsFamilyEr * m, currency)}</td>
                      <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums">{fmtNum(b.workAccidentEr * m, currency)}</td>
                      <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums">{fmtNum(b.cfcEr * m, currency)}</td>
                      <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums">{fmtNum(b.fneEr * m, currency)}</td>
                      <td className="border-r border-slate-200 bg-indigo-50/60 px-2 py-2 text-right font-bold tabular-nums text-indigo-900">{fmtNumAlways(b.totalErContributions * m, currency)}</td>
                      <td className="border-r border-slate-200 bg-emerald-50 px-2 py-2 text-right font-extrabold tabular-nums text-emerald-700">{fmtNumAlways(r.netToPayEmployee, currency)}</td>
                      <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums font-semibold">{fmtNumAlways(r.payrollCost, currency)}</td>
                      <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums">{fmtNum(r.marginAmount + r.vatAmount, currency)}</td>
                      <td className="bg-purple-50/60 px-2 py-2 text-right font-extrabold tabular-nums text-purple-900">{fmtNumAlways(r.totalPayable, currency)}</td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr className="bg-[#133c4c] font-bold text-white">
                  <td colSpan={3} className="sticky left-0 z-10 border-r border-white/15 bg-[#133c4c] px-2.5 py-2.5">
                    TOTAL ({curBadge})
                  </td>
                  {(() => {
                    const m = isAnnual ? 12 : 1
                    const sumB = (fn: (b: NonNullable<MasterSheetRow['breakdown']>) => number) =>
                      rows.reduce((acc, r) => acc + (r.breakdown ? fn(r.breakdown) * m : 0), 0)
                    return (
                      <>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(sumB((b) => b.basicSalary), currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(sumB((b) => b.additionalSalary), currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(sumB((b) => b.transportAllowance), currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(sumB((b) => b.seniorityBonus), currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(sumB((b) => b.otherEarnings), currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(rows.reduce((a, r) => a + r.grossPay * m, 0), currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(sumB((b) => b.cnpsPensionEe), currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(sumB((b) => b.irpp), currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(sumB((b) => b.cac), currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(sumB((b) => b.cfcEe), currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(sumB((b) => b.rav), currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(sumB((b) => b.tdl), currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(sumB((b) => b.otherEe) + totals.advancesDeducted, currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(sumB((b) => b.totalEeDeductions), currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(sumB((b) => b.cnpsPensionEr), currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(sumB((b) => b.cnpsFamilyEr), currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(sumB((b) => b.workAccidentEr), currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(sumB((b) => b.cfcEr), currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(sumB((b) => b.fneEr), currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(sumB((b) => b.totalErContributions), currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(totals.netToPayEmployee, currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(totals.payrollCost, currency)}</td>
                        <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(totals.marginAndVat, currency)}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums">{fmtNumAlways(totals.totalPayable, currency)}</td>
                      </>
                    )
                  })()}
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
        <div className="overflow-x-auto">
          <table className="min-w-[1850px] w-full border-collapse text-[11px]">
            <thead>
              <tr className="text-left text-[10px] font-extrabold uppercase tracking-wider text-white">
                <th colSpan={5} className="border-r border-white/20 bg-[#0f293a] px-2 py-1.5">
                  EMPLOYEE
                </th>
                <th colSpan={5} className="border-r border-white/20 bg-[#0f766e] px-2 py-1.5">
                  SALARY
                </th>
                <th colSpan={6} className="border-r border-white/20 bg-[#166534] px-2 py-1.5">
                  DAYS
                </th>
                <th colSpan={2} className="border-r border-white/20 bg-[#a16207] px-2 py-1.5">
                  PAY
                </th>
                <th colSpan={7} className="border-r border-white/20 bg-[#5b21b6] px-2 py-1.5">
                  COST FOR THE CLIENT
                </th>
                <th colSpan={3} className="bg-[#9f1239] px-2 py-1.5">
                  EMPLOYEE PAYMENT
                </th>
              </tr>
              <tr className="bg-[#164e63] text-center text-[10px] font-semibold leading-tight text-white">
                <th className="sticky left-0 z-20 w-9 border border-white/15 bg-[#164e63] px-2 py-2">S/N</th>
                <th className="sticky left-9 z-20 min-w-[175px] border border-white/15 bg-[#164e63] px-2.5 py-2 text-left">
                  Name
                </th>
                <th className="border border-white/15 px-2 py-2">Nationality</th>
                <th className="border border-white/15 px-2 py-2">Location</th>
                <th className="border border-white/15 px-2 py-2">Designation</th>
                <th className="border border-white/15 px-2 py-2">Date of increase</th>
                <th className="border border-white/15 px-2 py-2">Previous salary</th>
                <th className="border border-white/15 px-2 py-2">Increase</th>
                <th className="border border-white/15 px-2 py-2">{salaryColLabel}</th>
                <th className="border border-white/15 px-2 py-2">Allowances, bonuses</th>
                <th className="border border-white/15 px-2 py-2">Days in month</th>
                <th className="border border-white/15 px-2 py-2">Absent</th>
                <th className="border border-white/15 px-2 py-2">Unpaid days</th>
                <th className="border border-white/15 px-2 py-2">Annual leave</th>
                <th className="border border-white/15 px-2 py-2">Extra days</th>
                <th className="border border-white/15 px-2 py-2">Paid salary days</th>
                <th className="border border-white/15 px-2 py-2">Extra pay</th>
                <th className="border border-white/15 px-2 py-2">NET SALARY</th>
                <th className="border border-white/15 px-2 py-2">CNPS</th>
                <th className="border border-white/15 px-2 py-2">Taxes and funds</th>
                <th className="border border-white/15 px-2 py-2">Insurance</th>
                <th className="border border-white/15 px-2 py-2">PAYROLL COST</th>
                <th className="border border-white/15 px-2 py-2">Margin</th>
                <th className="border border-white/15 px-2 py-2">VAT</th>
                <th className="border border-white/15 px-2 py-2">TOTAL PAYABLE</th>
                <th className="border border-white/15 px-2 py-2">Advances deducted</th>
                <th className="border border-white/15 px-2 py-2">NET TO PAY EMPLOYEE</th>
                <th className="min-w-[160px] border border-white/15 px-2 py-2 text-left">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {rows.length === 0 && (
                <tr>
                  <td colSpan={28} className="px-4 py-10 text-center text-xs text-slate-500">
                    No employees in this payroll run.
                  </td>
                </tr>
              )}
              {rows.map((r, i) => (
                <tr
                  key={r.payslipId}
                  onClick={() => onOpenPayslip?.(r.payslipId)}
                  className={`cursor-pointer transition-colors hover:bg-indigo-50/50 ${
                    i % 2 === 1 ? 'bg-slate-50/60' : 'bg-white'
                  }`}
                >
                  <td className="sticky left-0 z-10 border-r border-slate-200 bg-inherit px-2 py-2 text-center font-semibold text-slate-600">
                    {r.sn}
                  </td>
                  <td className="sticky left-9 z-10 border-r border-slate-200 bg-inherit px-2.5 py-2 font-bold text-slate-900">
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate">{r.name}</span>
                      <FileText className="size-3 shrink-0 text-indigo-400" />
                    </div>
                  </td>
                  <td className="border-r border-slate-100 px-2 py-2 text-slate-700">{r.nationality}</td>
                  <td className="border-r border-slate-100 px-2 py-2 text-slate-700 whitespace-nowrap">{r.location}</td>
                  <td className="border-r border-slate-200 px-2 py-2 text-slate-700 whitespace-nowrap">{r.designation}</td>

                  <td className="border-r border-slate-100 px-2 py-2 text-center text-slate-600 whitespace-nowrap">
                    {fmtDateShort(r.dateOfIncrease)}
                  </td>
                  <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums text-slate-700">
                    {fmtNum(r.previousSalary, currency)}
                  </td>
                  <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums text-emerald-700">
                    {fmtNum(r.increaseAmount, currency)}
                  </td>
                  <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums font-bold text-slate-900">
                    {fmtNumAlways(r.monthlySalary, currency)}
                  </td>
                  <td className="border-r border-slate-200 px-2 py-2 text-right tabular-nums text-slate-700">
                    {fmtNum(r.allowancesBonuses, currency)}
                  </td>

                  <td className="border-r border-slate-100 px-2 py-2 text-center tabular-nums text-slate-700">
                    {r.daysInMonth}
                  </td>
                  <td className="border-r border-slate-100 px-2 py-2 text-center tabular-nums text-rose-600">
                    {r.absentDays || '—'}
                  </td>
                  <td className="border-r border-slate-100 px-2 py-2 text-center tabular-nums text-rose-600">
                    {r.lopDays || '—'}
                  </td>
                  <td className="border-r border-slate-100 px-2 py-2 text-center tabular-nums text-indigo-700">
                    {r.annualLeaveDays || '—'}
                  </td>
                  <td className="border-r border-slate-100 px-2 py-2 text-center tabular-nums text-emerald-700">
                    {r.extraDays || '—'}
                  </td>
                  <td className="border-r border-slate-200 px-2 py-2 text-center tabular-nums font-bold text-slate-900">
                    {r.paidSalaryDays}
                  </td>

                  <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums text-slate-700">
                    {fmtNum(r.extraPay, currency)}
                  </td>
                  <td className="border-r border-slate-200 px-2 py-2 text-right tabular-nums font-bold text-slate-900">
                    {fmtNumAlways(r.netSalary, currency)}
                  </td>

                  <td
                    className="border-r border-slate-100 px-2 py-2 text-right tabular-nums text-slate-700"
                    title={`Employee: ${fmtNumAlways(r.cnpsEe, currency)} | Employer: ${fmtNumAlways(r.cnpsEr, currency)}`}
                  >
                    {fmtNumAlways(r.cnpsTotal, currency)}
                  </td>
                  <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums text-slate-700">
                    {fmtNumAlways(r.taxesAndFunds, currency)}
                  </td>
                  <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums text-slate-700">
                    {fmtNum(r.insuranceAmount, currency)}
                  </td>
                  <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums font-bold text-slate-900">
                    {fmtNumAlways(r.payrollCost, currency)}
                  </td>
                  <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums text-slate-700">
                    {fmtNum(r.marginAmount, currency)}
                  </td>
                  <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums text-slate-700">
                    {fmtNum(r.vatAmount, currency)}
                  </td>
                  <td className="border-r border-slate-200 px-2 py-2 text-right tabular-nums font-bold text-purple-900">
                    {fmtNumAlways(r.totalPayable, currency)}
                  </td>

                  <td className="border-r border-slate-100 px-2 py-2 text-right tabular-nums text-rose-700">
                    {fmtNum(r.advancesDeducted, currency)}
                  </td>
                  <td className="border-r border-slate-200 px-2 py-2 text-right tabular-nums font-extrabold text-emerald-700">
                    {fmtNumAlways(r.netToPayEmployee, currency)}
                  </td>
                  <td className="px-2 py-2 text-[10px] text-slate-600">{r.remarks || ''}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-[#133c4c] font-bold text-white">
                <td colSpan={6} className="sticky left-0 z-10 border-r border-white/15 bg-[#133c4c] px-2.5 py-2.5">
                  TOTAL ({curBadge})
                </td>
                <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">
                  {fmtNumAlways(totals.previousSalary, currency)}
                </td>
                <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">
                  {fmtNumAlways(totals.increaseAmount, currency)}
                </td>
                <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">
                  {fmtNumAlways(totals.monthlySalary, currency)}
                </td>
                <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">
                  {fmtNumAlways(totals.allowancesBonuses, currency)}
                </td>
                <td colSpan={6} className="border-r border-white/15" />
                <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">
                  {fmtNumAlways(totals.extraPay, currency)}
                </td>
                <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">
                  {fmtNumAlways(totals.netSalary, currency)}
                </td>
                <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">
                  {fmtNumAlways(totals.cnpsTotal, currency)}
                </td>
                <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">
                  {fmtNumAlways(totals.taxesAndFunds, currency)}
                </td>
                <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">
                  {fmtNumAlways(totals.insuranceAmount, currency)}
                </td>
                <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">
                  {fmtNumAlways(totals.payrollCost, currency)}
                </td>
                <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">
                  {fmtNumAlways(totals.marginAmount, currency)}
                </td>
                <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">
                  {fmtNumAlways(totals.vatAmount, currency)}
                </td>
                <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">
                  {fmtNumAlways(totals.totalPayable, currency)}
                </td>
                <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">
                  {fmtNumAlways(totals.advancesDeducted, currency)}
                </td>
                <td className="border-r border-white/15 px-2 py-2.5 text-right tabular-nums">
                  {fmtNumAlways(totals.netToPayEmployee, currency)}
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
        )}

        {/* Footer Signature Hint */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-4 py-2 text-[10px] text-slate-500">
          <span>Tip: Click any employee row to open their full itemized payslip. Hover CNPS to view Employee vs Employer split.</span>
          <span>Prepared by · Approved by · Client confirmation (included in PDF print)</span>
        </div>
      </div>
    </div>
  )
}
