"use client"

import * as React from 'react'
import { Button, FormField, Select, SectionCard } from '@hryantra/ui'
import { Save, Wallet, CalendarCheck2, TrendingDown, BadgeCheck, Clock3, AlertCircle } from 'lucide-react'
import { api } from '@/shared/api'
import { notifyDataChanged } from '@/shared/events'
import { CtcCalculator } from '@/modules/compensation/components/CtcCalculator'

type Props = {
  employeeId: string
  canEdit?: boolean
}

function formatMoney(amount: number | null | undefined, currencyCode: string = 'INR'): string {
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

export function EmployeeCompensationTab({ employeeId, canEdit = true }: Props) {
  const [profiles, setProfiles] = React.useState<any[]>([])
  const [profile, setProfile] = React.useState<any | null>(null)
  const [assignedComp, setAssignedComp] = React.useState<any | null>(null)
  const [dossier, setDossier] = React.useState<any | null>(null)
  const [attendanceByPeriod, setAttendanceByPeriod] = React.useState<Record<string, any>>({})
  const [liveSnapshot, setLiveSnapshot] = React.useState<any | null>(null)
  const [anchorValue, setAnchorValue] = React.useState(0)
  const [overrides, setOverrides] = React.useState<Record<string, number>>({})
  const [loading, setLoading] = React.useState(true)
  const [saving, setSaving] = React.useState(false)
  const [message, setMessage] = React.useState('')

  const load = React.useCallback(async () => {
    setLoading(true)
    setMessage('')
    try {
      const [profileRes, compRes, dossierRes] = await Promise.all([
        api.compensation.listProfiles().catch((err: any) => {
          setMessage(err?.message || 'Could not load salary templates')
          return { data: [] }
        }),
        api.compensation.getEmployee(employeeId).catch(() => ({ data: null })),
        api.payroll.getEmployeeDossier(employeeId).catch(() => ({ data: null })),
      ])
      const list = Array.isArray(profileRes?.data) ? profileRes.data : []
      setProfiles(list)
      const comp = compRes?.data || null
      setAssignedComp(comp)
      const nextDossier = dossierRes?.data || null
      setDossier(nextDossier)

      // Build periods list: current month + every payslip month (deduped)
      const now = new Date()
      const currentPeriod = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
      const periodSet = new Set<string>([currentPeriod])
      const slips: any[] = Array.isArray(nextDossier?.payslips) ? nextDossier.payslips : []
      for (const s of slips) {
        if (s?.period && /^\d{4}-\d{2}$/.test(String(s.period))) periodSet.add(String(s.period))
      }

      // Fetch attendance/leave summary for each period in parallel (best-effort)
      const periods = Array.from(periodSet).sort((a, b) => b.localeCompare(a)).slice(0, 12)
      const musterResults = await Promise.all(
        periods.map(async (period) => {
          const [yStr, mStr] = period.split('-')
          try {
            const mRes = await api.attendance.getMusterRoll({
              year: Number(yStr),
              month: Number(mStr),
              employeeId,
            })
            const row = Array.isArray(mRes?.data?.rows) ? mRes.data.rows[0] : null
            return [period, row?.summary || null] as const
          } catch {
            return [period, null] as const
          }
        })
      )
      const attMap: Record<string, any> = {}
      for (const [period, summary] of musterResults) {
        if (summary) attMap[period] = summary
      }
      setAttendanceByPeriod(attMap)
      if (comp) {
        setAnchorValue(comp.anchorValue || 0)
        setOverrides(comp.componentOverrides || {})
        const matched = list.find((p: any) => p.id === comp.complianceProfileId) || comp.complianceProfile
        setProfile(matched || list[0] || null)
      } else {
        setProfile(list[0] || null)
        setAnchorValue(0)
        setOverrides({})
      }
    } finally {
      setLoading(false)
    }
  }, [employeeId])

  React.useEffect(() => {
    load()
  }, [load])

  const handleSave = async () => {
    if (!profile) return
    setSaving(true)
    setMessage('')
    try {
      await api.compensation.updateEmployee(employeeId, {
        complianceProfileId: profile.id,
        anchorType: profile.anchorType,
        anchorValue,
        componentOverrides: overrides,
      })
      setMessage('Compensation updated')
      notifyDataChanged('employees', { employeeId, action: 'COMPENSATION_UPDATED' })
      await load()
    } catch (e: any) {
      setMessage(e.message || 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const currentPeriodKey = React.useMemo(() => {
    const n = new Date()
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`
  }, [])

  const savedSnap = assignedComp?.computedSnapshot?.totals || null
  const savedSnapMatchesAnchor =
    savedSnap &&
    assignedComp?.computedSnapshot?.anchorValue != null &&
    Number(assignedComp.computedSnapshot.anchorValue) === Number(assignedComp?.anchorValue)
  const displaySnap = liveSnapshot?.totals || (savedSnapMatchesAnchor ? savedSnap : null)
  const currency =
    assignedComp?.currencyCode ||
    assignedComp?.complianceProfile?.currencyCode ||
    dossier?.structure?.currencyCode ||
    profile?.currencyCode ||
    'INR'
  const structureName =
    assignedComp?.complianceProfile?.name ||
    dossier?.structure?.name ||
    null
  const structureCountry =
    dossier?.payrollProfile?.countryCode ||
    assignedComp?.complianceProfile?.country ||
    dossier?.structure?.country ||
    null
  // Keep Annual Gross Salary, Monthly Gross Salary, and Annual Employer Payroll Cost strictly separate!
  const monthlyGross =
    displaySnap?.monthlyGross ??
    (assignedComp?.anchorType === 'MONTHLY_GROSS' || assignedComp?.anchorType === 'MONTHLY_CTC'
      ? assignedComp?.anchorValue ?? null
      : displaySnap?.annualGross != null
        ? displaySnap.annualGross / 12
        : assignedComp?.anchorValue != null
          ? assignedComp.anchorValue / 12
          : null)
  const annualGross =
    displaySnap?.annualGross ??
    (monthlyGross != null ? monthlyGross * 12 : null)
  const annualEmployerCost =
    displaySnap?.annualCtc ??
    dossier?.structure?.annualEmployerCost ??
    null
  const monthlyDeductions = displaySnap?.monthlyDeductions ?? null
  const monthlyNet = displaySnap?.monthlyNet ?? (monthlyGross != null && monthlyDeductions != null ? monthlyGross - monthlyDeductions : null)
  const latestSlip = Array.isArray(dossier?.payslips) && dossier.payslips.length > 0 ? dossier.payslips[0] : null

  const monthlyHistoryRows = React.useMemo(() => {
    const slips: any[] = Array.isArray(dossier?.payslips) ? dossier.payslips : []
    const byPeriod = new Map<string, any>()
    for (const s of slips) {
      if (s?.period && !byPeriod.has(s.period)) {
        byPeriod.set(s.period, s)
      }
    }
    const periods = Array.from(new Set<string>([currentPeriodKey, ...byPeriod.keys()])).sort((a, b) =>
      b.localeCompare(a)
    )
    return periods.map((period) => {
      const slip = byPeriod.get(period) || null
      const att = attendanceByPeriod[period] || null
      const isCurrent = period === currentPeriodKey
      const [y, m] = period.split('-').map(Number)
      const monthLabel =
        y && m
          ? new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
          : period

      const totalDaysInMonth = att?.totalDaysInMonth || (y && m ? new Date(y, m, 0).getDate() : 30)
      const presentDays = att?.totalPresent ?? null
      const leaveDays = att?.totalLeaves ?? null
      const weekOffDays = att?.totalWeeklyOffs ?? null
      const holidayDays = att?.totalHolidays ?? null
      const absentOrLop = slip?.lopDays ?? att?.totalAbsent ?? 0
      const payableDays = att?.payableDays ?? (totalDaysInMonth - Number(absentOrLop || 0))

      // Single source of truth: read finalized payroll deduction & net pay directly from slip (incl. CNPS / otherDeductions)
      const grossPay = slip?.monthlyGross ?? monthlyGross
      const seniorityBonus = Number(slip?.seniorityBonus || 0)
      const baseGrossBeforeVar = Math.max(
        0,
        Number(grossPay || 0) - seniorityBonus - Number(slip?.otPay || 0) - Number(slip?.arrearsAmount || 0)
      )
      const lopDeduction = Number(slip?.lopDeduction || 0)
      const emiDeduction = Number(slip?.emiDeduction || 0)
      const otherDeductions = Number(slip?.otherDeductions || 0)
      const statDeductions = slip
        ? Number(slip.professionalTax || 0) + Number(slip.lwf || 0) + Number(slip.tds || 0) + otherDeductions
        : Number(monthlyDeductions || 0)
      const totalDeductions = slip
        ? slip.totalDeductions != null
          ? Number(slip.totalDeductions)
          : lopDeduction + statDeductions + emiDeduction
        : monthlyDeductions
      const netPay = slip?.netPay ?? monthlyNet

      let statusLabel = 'Not Paid Yet'
      let statusClass = 'bg-amber-50 text-amber-800 border-amber-200'
      if (slip?.onHold) {
        statusLabel = 'On Hold'
        statusClass = 'bg-rose-50 text-rose-700 border-rose-200'
      } else if (slip?.runStatus === 'PAID' || slip?.paidAt) {
        statusLabel = 'Paid'
        statusClass = 'bg-emerald-50 text-emerald-700 border-emerald-200'
      } else if (slip?.runStatus === 'LOCKED') {
        statusLabel = 'Locked'
        statusClass = 'bg-indigo-50 text-indigo-700 border-indigo-200'
      } else if (slip?.runStatus === 'DRAFT') {
        statusLabel = 'Draft'
        statusClass = 'bg-sky-50 text-sky-700 border-sky-200'
      }

      return {
        period,
        monthLabel,
        isCurrent,
        slip,
        att,
        totalDaysInMonth,
        presentDays,
        leaveDays,
        weekOffDays,
        holidayDays,
        absentOrLop,
        payableDays,
        grossPay,
        seniorityBonus,
        baseGrossBeforeVar,
        lopDeduction,
        statDeductions,
        emiDeduction,
        totalDeductions,
        netPay,
        statusLabel,
        statusClass,
      }
    })
  }, [dossier, attendanceByPeriod, currentPeriodKey, monthlyGross, monthlyDeductions, monthlyNet])

  const currentMonthRow = monthlyHistoryRows.find((r) => r.isCurrent) || null

  if (loading) {
    return <p className="text-ds-caption text-ds-neutral-500 p-4">Loading compensation...</p>
  }

  return (
    <div className="space-y-4">
      {message && (
        <div className="rounded-lg bg-ds-neutral-50 text-ds-brand-navy text-sm p-3">{message}</div>
      )}

      {/* Assigned Salary Summary */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#3867ff] to-[#7864ff] text-white">
              <Wallet className="size-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Assigned Salary</h3>
              <p className="text-xs text-slate-500">
                {assignedComp ? (
                  <>
                    <strong className="text-slate-700">{structureName || 'Custom Structure'}</strong>
                    {structureCountry ? ` · ${structureCountry}` : ''}
                    {assignedComp.effectiveFrom
                      ? ` · Effective ${new Date(assignedComp.effectiveFrom).toLocaleDateString('en-GB', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}`
                      : ''}
                  </>
                ) : (
                  'No salary assigned yet. Pick a template below and click Save Compensation.'
                )}
              </p>
            </div>
          </div>
          {assignedComp ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
              <BadgeCheck className="size-3.5" />
              Assigned ({currency})
            </span>
          ) : (
            <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200">
              Not assigned
            </span>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Annual Gross Salary</p>
            <p className="mt-1 text-lg font-bold text-slate-900">{formatMoney(annualGross, currency)}</p>
            <p className="text-[11px] text-slate-500">
              {annualEmployerCost != null
                ? `Employer cost: ${formatMoney(annualEmployerCost, currency)} / yr`
                : `Daily: ${formatMoney((monthlyGross || 0) / 30, currency)} / day`}
            </p>
          </div>
          <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-700">Monthly Gross</p>
            <p className="mt-1 text-lg font-bold text-blue-900">{formatMoney(monthlyGross, currency)}</p>
            <p className="text-[11px] text-blue-700/80">Daily: {formatMoney((monthlyGross || 0) / 30, currency)} / day</p>
          </div>
          <div className="rounded-xl border border-rose-100 bg-rose-50/40 p-3.5">
            <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-rose-700">
              <TrendingDown className="size-3" /> Monthly Deductions
            </p>
            <p className="mt-1 text-lg font-bold text-rose-800">{formatMoney(monthlyDeductions, currency)}</p>
            <p className="text-[11px] text-rose-700/80">Statutory & taxes</p>
          </div>
          <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">Monthly Net Pay</p>
            <p className="mt-1 text-lg font-bold text-emerald-900">{formatMoney(monthlyNet, currency)}</p>
            <p className="text-[11px] text-emerald-700/80">Estimated take-home</p>
          </div>
        </div>

        {latestSlip && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-100 bg-indigo-50/50 px-3.5 py-2 text-xs text-indigo-900">
            <span className="flex items-center gap-1.5 font-semibold">
              <CalendarCheck2 className="size-3.5 text-indigo-600" />
              Latest Payslip ({latestSlip.period}): <strong>{formatMoney(latestSlip.netPay, currency)}</strong> net
            </span>
            <span className="text-[11px] font-semibold uppercase text-indigo-700">
              {latestSlip.runStatus || 'DRAFT'}
            </span>
          </div>
        )}
      </div>

      {/* Monthly Salary & Attendance Status Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Clock3 className="size-4 text-[#3867ff]" />
              Monthly Salary, Leaves & Attendance History
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Shows whether this month&apos;s salary is paid or pending, with attendance, leaves, LOP, and net pay for every month.
            </p>
          </div>
          {currentMonthRow && (
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold ${currentMonthRow.statusClass}`}>
              {currentMonthRow.statusLabel === 'Paid' ? (
                <BadgeCheck className="size-3.5" />
              ) : (
                <AlertCircle className="size-3.5" />
              )}
              {currentMonthRow.monthLabel}: {currentMonthRow.statusLabel}
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-bold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Month</th>
                <th className="px-3 py-3">Salary Status</th>
                <th className="px-3 py-3">Attendance</th>
                <th className="px-3 py-3">Leaves &amp; Attendance</th>
                <th className="px-3 py-3 text-center">Payable</th>
                <th className="px-3 py-3 text-right">Gross</th>
                <th className="px-3 py-3 text-right">Deductions</th>
                <th className="px-4 py-3 text-right">Net Pay</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {monthlyHistoryRows.map((row) => (
                <tr key={row.period} className={row.isCurrent ? 'bg-indigo-50/30' : 'hover:bg-slate-50/70'}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-slate-900">{row.monthLabel}</span>
                      {row.isCurrent && (
                        <span className="rounded bg-[#3867ff] px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
                          This Month
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-500 font-mono">
                      {row.period}{row.slip?.runCode ? ` · ${row.slip.runCode}` : ''}
                    </div>
                  </td>

                  <td className="px-3 py-3">
                    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${row.statusClass}`}>
                      {row.statusLabel}
                    </span>
                    {row.slip?.paidAt && (
                      <div className="mt-0.5 text-[10px] text-slate-500">
                        Paid {new Date(row.slip.paidAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}
                      </div>
                    )}
                    {!row.slip && (
                      <div className="mt-0.5 text-[10px] text-slate-400">Run payroll to generate</div>
                    )}
                  </td>

                  <td className="px-3 py-3">
                    {row.att ? (
                      <div className="flex flex-wrap gap-1 text-[10px] font-semibold">
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700 border border-emerald-100">
                          P: {row.presentDays}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">
                          WO: {row.weekOffDays}
                        </span>
                        <span className="rounded bg-purple-50 px-1.5 py-0.5 text-purple-700 border border-purple-100">
                          H: {row.holidayDays}
                        </span>
                      </div>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>

                  <td className="px-3 py-3">
                    <div className="flex flex-wrap gap-1 text-[10px] font-semibold">
                      <span className="rounded bg-sky-50 px-1.5 py-0.5 text-sky-700 border border-sky-100">
                        Leave: {row.leaveDays ?? 0}
                      </span>
                      <span className={`rounded px-1.5 py-0.5 border ${
                        Number(row.absentOrLop || 0) > 0
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : 'bg-slate-50 text-slate-500 border-slate-200'
                      }`}>
                        LOP/A: {row.absentOrLop ?? 0}
                      </span>
                    </div>
                    {row.slip && (row.slip.otHours > 0 || row.slip.claimsAmount > 0 || row.slip.arrearsAmount > 0) && (
                      <div className="mt-0.5 text-[10px] text-indigo-600">
                        {row.slip.otHours > 0 ? `OT: ${row.slip.otHours}h ` : ''}
                        {row.slip.claimsAmount > 0 ? `Claims: ${formatMoney(row.slip.claimsAmount, currency)} ` : ''}
                        {row.slip.arrearsAmount > 0 ? `Arrears: ${formatMoney(row.slip.arrearsAmount, currency)}` : ''}
                      </div>
                    )}
                  </td>

                  <td className="px-3 py-3 text-center font-semibold text-slate-700">
                    {row.payableDays} / {row.totalDaysInMonth}
                  </td>

                  <td className="px-3 py-3 text-right font-mono text-slate-800">
                    <div>{formatMoney(row.grossPay, currency)}</div>
                    {row.seniorityBonus > 0 && (
                      <div className="text-[10px] font-normal text-indigo-600">
                        Base {formatMoney(row.baseGrossBeforeVar, currency)} + Sen. {formatMoney(row.seniorityBonus, currency)}
                      </div>
                    )}
                  </td>

                  <td className="px-3 py-3 text-right font-mono text-rose-700">
                    <div>{formatMoney(row.totalDeductions, currency)}</div>
                    {row.lopDeduction > 0 && (
                      <div className="text-[10px] text-rose-500">
                        LOP: {formatMoney(row.lopDeduction, currency)}
                      </div>
                    )}
                  </td>

                  <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700">
                    <div>{formatMoney(row.netPay, currency)}</div>
                    {!row.slip && row.netPay != null && (
                      <div className="text-[9px] font-normal text-slate-400">estimated</div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <SectionCard title="Salary Structure" className="p-4">
        <FormField label="Salary template">
          <Select
            value={profile?.id || ''}
            onChange={(e) => setProfile(profiles.find((p) => p.id === e.target.value) || null)}
            disabled={!canEdit}
          >
            <option value="">Select profile</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>{p.name} ({p.country})</option>
            ))}
          </Select>
        </FormField>

        <div className="mt-4">
          <CtcCalculator
            profile={profile}
            anchorValue={anchorValue}
            componentOverrides={overrides}
            onAnchorChange={setAnchorValue}
            onOverrideChange={(code, value) => setOverrides((prev) => ({ ...prev, [code]: value }))}
            onSnapshot={setLiveSnapshot}
            readOnly={!canEdit}
          />
        </div>

        {canEdit && (
          <div className="mt-4 flex justify-end">
            <Button onClick={handleSave} disabled={saving || !profile}>
              <Save className="size-4 mr-2" />
              {saving ? 'Saving...' : 'Save Compensation'}
            </Button>
          </div>
        )}
      </SectionCard>
    </div>
  )
}
