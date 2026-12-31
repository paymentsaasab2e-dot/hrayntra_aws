'use client'

import * as React from 'react'
import { Button, SectionCard, StatusBadge } from '@hryantra/ui'
import { Banknote, FileText, Landmark, Receipt, RefreshCw, TrendingUp } from 'lucide-react'
import { api } from '@/shared/api'
import type { Employee } from '../types'

type Props = {
  employee: Employee
  onOpenCompensation?: () => void
}

function fmtMoney(amount: number | null | undefined, currencyCode: string = 'INR'): string {
  if (amount == null || !Number.isFinite(Number(amount))) return '—'
  const code = String(currencyCode || 'INR').toUpperCase()
  const v = Number(amount)
  const abs = Math.abs(v)
  const isInt = Math.abs(v - Math.round(v)) < 1e-6
  const is2Dec = Math.abs(v * 100 - Math.round(v * 100)) < 1e-4
  const minFrac = isInt ? (abs > 0 && abs < 1000 ? 2 : 0) : is2Dec ? 2 : 4
  const locale = code === 'INR' ? 'en-IN' : 'en-US'
  return `${new Intl.NumberFormat(locale, {
    minimumFractionDigits: minFrac,
    maximumFractionDigits: minFrac,
  }).format(v)} ${code}`
}

function statusTone(status?: string | null): 'Active' | 'Pending' | 'Inactive' {
  const s = String(status || '').toUpperCase()
  if (s === 'PAID' || s === 'LOCKED' || s === 'APPROVED' || s === 'APPLIED') return 'Active'
  if (s === 'DRAFT' || s === 'PENDING') return 'Pending'
  return 'Inactive'
}

export function EmployeeSalaryTab({ employee, onOpenCompensation }: Props) {
  const empId = employee.recordId || employee.id
  const [dossier, setDossier] = React.useState<any>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState('')

  const load = React.useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await api.payroll.getEmployeeDossier(empId)
      setDossier(res?.data || null)
    } catch (err: any) {
      setError(err?.message || 'Could not load salary & payslip records.')
      setDossier(null)
    } finally {
      setLoading(false)
    }
  }, [empId])

  React.useEffect(() => {
    void load()
  }, [load])

  const openPayslip = (payslipId: string) => {
    const base =
      typeof window !== 'undefined' && window.location.pathname.startsWith('/hrms-app')
        ? '/hrms-app'
        : ''
    window.open(`${base}/payroll/payslip/${encodeURIComponent(payslipId)}`, '_blank', 'noopener,noreferrer')
  }

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
        Loading salary &amp; payslip history…
      </div>
    )
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        {error}
      </div>
    )
  }

  const currency = dossier?.structure?.currencyCode || 'XAF'
  const structure = dossier?.structure || null
  const monthlySalary = structure
    ? structure.anchorType === 'MONTHLY_GROSS' || structure.anchorType === 'MONTHLY_CTC'
      ? Number(structure.anchorValue || structure.monthlyGross || 0)
      : Number(structure.monthlyGross || (structure.annualGross ? structure.annualGross / 12 : 0))
    : 0
  const annualSalary = Number(structure?.annualGross ?? monthlySalary * 12)
  const annualEmployerCost =
    structure?.annualEmployerCost != null ? Number(structure.annualEmployerCost) : null
  const dailyCost = monthlySalary / 30
  const payslips: any[] = Array.isArray(dossier?.payslips) ? dossier.payslips : []
  const revisions: any[] = Array.isArray(dossier?.revisions) ? dossier.revisions : []
  const loans: any[] = Array.isArray(dossier?.loans) ? dossier.loans : []
  const claims: any[] = Array.isArray(dossier?.claims) ? dossier.claims : []
  const latestSlip = payslips[0] || null
  const ytd = dossier?.ytd || { gross: 0, net: 0, creditedCount: 0, processedCount: 0 }

  return (
    <div className="flex flex-col gap-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Monthly Gross Salary</p>
          <p className="mt-1 text-lg font-black tabular-nums text-slate-900">{fmtMoney(monthlySalary, currency)}</p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Annual Gross: {fmtMoney(annualSalary, currency)} · Daily: {fmtMoney(dailyCost, currency)}
          </p>
          {annualEmployerCost != null && (
            <p className="mt-0.5 text-[10px] text-slate-400">
              Employer Cost: {fmtMoney(annualEmployerCost, currency)} / yr
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">Latest Net Pay</p>
          <p className="mt-1 text-lg font-black tabular-nums text-emerald-800">
            {latestSlip ? fmtMoney(latestSlip.netPay, currency) : '—'}
          </p>
          <p className="mt-0.5 text-[11px] text-emerald-700/80">
            {latestSlip ? `${latestSlip.period} · ${latestSlip.runStatus || 'DRAFT'}` : 'No payslip run yet'}
          </p>
        </div>

        <div className="rounded-2xl border border-blue-200 bg-blue-50/60 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wide text-blue-800">YTD Gross</p>
          <p className="mt-1 text-lg font-black tabular-nums text-blue-900">{fmtMoney(ytd.gross, currency)}</p>
          <p className="mt-0.5 text-[11px] text-blue-700/80">{ytd.processedCount} payroll run(s)</p>
        </div>

        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wide text-indigo-800">YTD Net Credited</p>
          <p className="mt-1 text-lg font-black tabular-nums text-indigo-900">
            {fmtMoney(ytd.netCredited ?? 0, currency)}
          </p>
          <p className="mt-0.5 text-[11px] text-indigo-700/80">
            {ytd.creditedCount}/{ytd.processedCount} marked paid · Payable: {fmtMoney(ytd.netPayable ?? ytd.net ?? 0, currency)}
          </p>
        </div>
      </div>

      {/* Monthly Payslips */}
      <SectionCard
        title="Monthly Payslips"
        titleAction={
          <div className="flex flex-wrap items-center gap-2">
            {onOpenCompensation && (
              <Button size="sm" variant="outline" onClick={onOpenCompensation} className="h-8 text-xs">
                <Banknote className="mr-1 size-3.5" /> Edit Salary Structure
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => load()} className="h-8 text-xs">
              <RefreshCw className="mr-1 size-3.5" /> Refresh
            </Button>
          </div>
        }
      >
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full min-w-[1080px] text-left text-xs">
            <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2.5">Period</th>
                <th className="px-3 py-2.5">Run</th>
                <th className="px-2.5 py-2.5 text-center">Working Days</th>
                <th className="px-2.5 py-2.5 text-center">Present</th>
                <th className="px-2.5 py-2.5 text-center">Late Marks</th>
                <th className="px-2.5 py-2.5 text-center">Half-day</th>
                <th className="px-2.5 py-2.5 text-center">Leaves</th>
                <th className="px-2.5 py-2.5 text-center">Absent</th>
                <th className="px-2.5 py-2.5 text-center">Holidays</th>
                <th className="px-2.5 py-2.5 text-center">Unpaid Days</th>
                <th className="px-2.5 py-2.5 text-center">OT</th>
                <th className="px-3 py-2.5 text-right">Gross</th>
                <th className="px-3 py-2.5 text-right">Deductions</th>
                <th className="px-3 py-2.5 text-right">Net Pay</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Payslip</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {payslips.length === 0 && (
                <tr>
                  <td colSpan={16} className="px-4 py-10 text-center text-slate-500">
                    No monthly payslips generated yet for {employee.name}.
                  </td>
                </tr>
              )}
              {payslips.map((p) => {
                const ded =
                  p.totalDeductions != null
                    ? Number(p.totalDeductions)
                    : Math.max(0, Number(p.monthlyGross || 0) + Number(p.claimsAmount || 0) - Number(p.netPay || 0))
                const att = p.attendanceSummary || {}
                return (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 font-bold text-slate-900 whitespace-nowrap">{p.period}</td>
                    <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                      {p.runCode || '—'} <span className="text-[10px] text-slate-400">· {p.runType || 'REGULAR'}</span>
                    </td>
                    <td className="px-2.5 py-2.5 text-center font-semibold tabular-nums text-slate-800">
                      {att.workingDays ?? '—'}
                    </td>
                    <td className="px-2.5 py-2.5 text-center tabular-nums">
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-700">
                        {att.presentDays ?? 0}
                      </span>
                    </td>
                    <td className="px-2.5 py-2.5 text-center tabular-nums">
                      <span
                        className={`rounded px-1.5 py-0.5 font-semibold ${
                          (att.lateDays || 0) > 0 ? 'bg-amber-50 text-amber-700' : 'text-slate-400'
                        }`}
                      >
                        {att.lateDays ?? 0}
                      </span>
                    </td>
                    <td className="px-2.5 py-2.5 text-center tabular-nums text-slate-600">{att.halfDays ?? 0}</td>
                    <td className="px-2.5 py-2.5 text-center tabular-nums">
                      <span
                        className={`rounded px-1.5 py-0.5 font-semibold ${
                          (att.leaveDays || 0) > 0 ? 'bg-violet-50 text-violet-700' : 'text-slate-400'
                        }`}
                      >
                        {att.leaveDays ?? 0}
                      </span>
                    </td>
                    <td className="px-2.5 py-2.5 text-center tabular-nums">
                      <span
                        className={`rounded px-1.5 py-0.5 font-semibold ${
                          (att.absentDays || 0) > 0 ? 'bg-rose-50 text-rose-700' : 'text-slate-400'
                        }`}
                      >
                        {att.absentDays ?? 0}
                      </span>
                    </td>
                    <td className="px-2.5 py-2.5 text-center tabular-nums">
                      <span
                        className={`rounded px-1.5 py-0.5 font-semibold ${
                          (att.holidays || 0) > 0 ? 'bg-indigo-50 text-indigo-700' : 'text-slate-400'
                        }`}
                      >
                        {att.holidays ?? 0}
                      </span>
                    </td>
                    <td className="px-2.5 py-2.5 text-center tabular-nums">
                      <span
                        className={`rounded px-1.5 py-0.5 font-semibold ${
                          (att.unpaidDays || 0) > 0 ? 'bg-rose-50 text-rose-700' : 'text-slate-400'
                        }`}
                      >
                        {att.unpaidDays ?? 0}
                      </span>
                    </td>
                    <td className="px-2.5 py-2.5 text-center tabular-nums text-slate-600">{p.otHours || 0}h</td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-800 whitespace-nowrap">
                      {fmtMoney(p.monthlyGross, currency)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-rose-700 whitespace-nowrap">
                      {fmtMoney(ded, currency)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                      {fmtMoney(p.netPay, currency)}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <StatusBadge status={statusTone(p.runStatus)} withDot />
                      <span className="ml-1 text-[11px] text-slate-600">{p.runStatus || 'DRAFT'}</span>
                      {p.onHold && <span className="ml-1.5 text-[10px] font-bold text-rose-600">HOLD</span>}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <Button size="sm" variant="outline" onClick={() => openPayslip(p.id)} className="h-7 text-[11px]">
                        <FileText className="mr-1 size-3" /> View Payslip
                      </Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </SectionCard>

      {/* Revisions */}
      <SectionCard
        title="Salary Revisions & Arrears"
        titleAction={<TrendingUp className="size-4 text-slate-400" />}
      >
        {revisions.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-500">No salary revisions recorded.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {revisions.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                <div>
                  <p className="font-semibold text-slate-900">
                    {fmtMoney((r.previousCtc || 0) / 12, currency)} → {fmtMoney((r.newCtc || 0) / 12, currency)} / mo
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Annual: {fmtMoney(r.previousCtc, currency)} → {fmtMoney(r.newCtc, currency)} · Effective{' '}
                    {String(r.effectiveFrom).slice(0, 10)} · {r.reason || 'Revision'}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-bold text-indigo-700">Arrears: {fmtMoney(r.arrearsAmount, currency)}</p>
                  <p className="text-[10px] text-slate-500">Diff/mo: {fmtMoney(r.monthlyDiff, currency)}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      {/* Loans & Expense Claims */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard title="Loans & Advances" titleAction={<Landmark className="size-4 text-slate-400" />}>
          {loans.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-500">No active or past loans.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {loans.map((ln) => (
                <div key={ln.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <div>
                    <p className="font-semibold text-slate-900">{fmtMoney(ln.principal, currency)}</p>
                    <p className="text-[11px] text-slate-500">
                      EMI {fmtMoney(ln.emiAmount, currency)}/mo · Start {ln.startMonth} · {ln.tenureMonths} mo
                    </p>
                  </div>
                  <StatusBadge status={statusTone(ln.status)} withDot />
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard title="Expense Claims" titleAction={<Receipt className="size-4 text-slate-400" />}>
          {claims.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-500">No expense claims submitted.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {claims.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {c.category || 'Claim'} — {fmtMoney(c.amount, currency)}
                    </p>
                    <p className="text-[11px] text-slate-500">{c.description || c.payrollMonth || '—'}</p>
                  </div>
                  <StatusBadge status={statusTone(c.status)} withDot />
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  )
}
