'use client'

import * as React from 'react'
import { Button, Input, Select, StatusBadge, Pagination } from '@hryantra/ui'
import { useClientPagination } from '@/shared/useClientPagination'
import { ArrowLeft, RefreshCw, Save, Wallet } from 'lucide-react'
import { api } from '@/shared/api'
import { notifyDataChanged, useDataSync } from '@/shared/events'
import { HrmsCountryPicker } from '@/shared/HrmsCountryPicker'

function inr(n: number | null | undefined, currency = 'INR') {
  const v = Number(n || 0)
  const c = String(currency || 'INR').toUpperCase()
  const abs = Math.abs(v)
  const isInt = Math.abs(v - Math.round(v)) < 1e-6
  const is2Dec = Math.abs(v * 100 - Math.round(v * 100)) < 1e-4
  const minFrac = isInt ? (abs > 0 && abs < 1000 ? 2 : 0) : is2Dec ? 2 : 4
  const maxFrac = minFrac
  if (c === 'INR') {
    return `₹${v.toLocaleString('en-IN', { minimumFractionDigits: minFrac, maximumFractionDigits: maxFrac })}`
  }
  return `${v.toLocaleString('en-US', { minimumFractionDigits: minFrac, maximumFractionDigits: maxFrac })} ${c}`
}

function inferCountryCodeFromName(name?: string | null): string | null {
  const n = String(name || '').trim().toLowerCase()
  if (!n) return null
  if (n === 'cm' || n.includes('cameroon') || n.includes('cameroun')) return 'CM'
  if (n === 'td' || n.includes('chad') || n.includes('tchad')) return 'TD'
  if (n === 'in' || n.includes('india')) return 'IN'
  if (n === 'ae' || n === 'uae' || n.includes('emirates')) return 'AE'
  if (n === 'us' || n === 'usa' || n.includes('united states')) return 'US'
  if (n === 'sg' || n.includes('singapore')) return 'SG'
  return null
}

function statusTone(status?: string | null): 'Active' | 'Pending' | 'Inactive' {
  const s = String(status || '').toUpperCase()
  if (s === 'PAID' || s === 'LOCKED' || s === 'APPLIED') return 'Active'
  if (s === 'DRAFT' || s === 'CHECKLIST' || s === 'PENDING') return 'Pending'
  return 'Inactive'
}

type CalcRule = {
  code: string
  name: string
  section: 'EARNING' | 'DEDUCTION' | 'EMPLOYER_CONTRIBUTION'
  calcType: 'PERCENT_OF_ANCHOR' | 'PERCENT_OF_COMPONENT' | 'PERCENT_OF_GROSS' | 'FIXED' | 'BALANCE_OF_GROSS'
  value: number
  baseRef?: string | null
  cap?: number | null
  order?: number
}

type ComputedBreakLine = {
  code: string
  name: string
  section: 'EARNING' | 'DEDUCTION' | 'EMPLOYER_CONTRIBUTION'
  ruleLabel: string
  isSlab: boolean
  monthly: number
  annual: number
  daily: number
}

function round4(n: number) {
  return Math.round(n * 10000) / 10000
}

function computeStructureBreakdown(
  components: CalcRule[],
  annualInput: number,
  anchorType: string,
  daysBasis: number,
  currency: string,
  overrides?: Record<string, number> | null
) {
  const safeAnnual = Number.isFinite(annualInput) && annualInput > 0 ? annualInput : 0
  const safeDays = daysBasis > 0 ? daysBasis : 30
  const sorted = [...(components || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  const computedAnnual: Record<string, number> = {}
  const rows: ComputedBreakLine[] = []
  const ov = overrides || {}

  const resolveBase = (baseRef: string | null | undefined, grossSoFar: number) => {
    if (!baseRef || baseRef === 'ANCHOR') return safeAnnual
    if (baseRef === 'GROSS') return grossSoFar
    return computedAnnual[baseRef] ?? 0
  }

  const ruleText = (c: CalcRule, value: number, annualVal: number, isSlab: boolean) => {
    if (isSlab) return 'Slab (in payroll run)'
    if (c.calcType === 'PERCENT_OF_ANCHOR') {
      return `${value}% of ${anchorType === 'ANNUAL_CTC' ? 'Annual Base' : 'Gross'}`
    }
    if (c.calcType === 'PERCENT_OF_GROSS') {
      return `${value}% of Gross${c.cap ? ` (cap ${inr(c.cap, currency)}/mo)` : ''}`
    }
    if (c.calcType === 'PERCENT_OF_COMPONENT') {
      return `${value}% of ${c.baseRef || 'Base'}${c.cap ? ` (cap ${inr(c.cap, currency)}/mo)` : ''}`
    }
    if (c.calcType === 'FIXED') return 'Fixed / month'
    if (c.calcType === 'BALANCE_OF_GROSS') {
      const pct = safeAnnual > 0 ? Math.round((annualVal / safeAnnual) * 1000) / 10 : 0
      return pct > 0 ? `Balance (${pct}%)` : 'Balance'
    }
    return '—'
  }

  const earnings = sorted.filter((c) => c.section === 'EARNING')
  const nonBalance = earnings.filter((c) => c.calcType !== 'BALANCE_OF_GROSS')
  const balances = earnings.filter((c) => c.calcType === 'BALANCE_OF_GROSS')

  for (const c of nonBalance) {
    const val = ov[c.code] ?? Number(c.value || 0)
    const grossSoFar = Object.entries(computedAnnual)
      .filter(([code]) => earnings.some((e) => e.code === code))
      .reduce((s, [, v]) => s + v, 0)
    let ann = 0
    if (c.calcType === 'FIXED') ann = val * 12
    else if (c.calcType === 'PERCENT_OF_ANCHOR') ann = (safeAnnual * val) / 100
    else if (c.calcType === 'PERCENT_OF_GROSS') ann = (grossSoFar * val) / 100
    else if (c.calcType === 'PERCENT_OF_COMPONENT') ann = (resolveBase(c.baseRef, grossSoFar) * val) / 100
    // Keep full decimal precision internally; do not round individual components before summing totals
    computedAnnual[c.code] = ann
    const mo = ann / 12
    rows.push({
      code: c.code,
      name: c.name,
      section: c.section,
      ruleLabel: ruleText(c, val, ann, false),
      isSlab: false,
      monthly: round4(mo),
      annual: round4(ann),
      daily: round4(mo / safeDays),
    })
  }

  let grossAnnual = Object.entries(computedAnnual)
    .filter(([code]) => earnings.some((e) => e.code === code && e.calcType !== 'BALANCE_OF_GROSS'))
    .reduce((s, [, v]) => s + v, 0)

  for (const c of balances) {
    const ann = Math.max(0, safeAnnual - grossAnnual)
    computedAnnual[c.code] = ann
    grossAnnual += ann
    const mo = ann / 12
    rows.push({
      code: c.code,
      name: c.name,
      section: c.section,
      ruleLabel: ruleText(c, Number(ov[c.code] ?? c.value ?? 0), ann, false),
      isSlab: false,
      monthly: round4(mo),
      annual: round4(ann),
      daily: round4(mo / safeDays),
    })
  }

  grossAnnual = Object.entries(computedAnnual)
    .filter(([code]) => earnings.some((e) => e.code === code))
    .reduce((s, [, v]) => s + v, 0)

  for (const sec of ['DEDUCTION', 'EMPLOYER_CONTRIBUTION'] as const) {
    for (const c of sorted.filter((x) => x.section === sec)) {
      const val = ov[c.code] ?? Number(c.value || 0)
      const isSlab = c.calcType === 'FIXED' && val === 0
      let ann = 0
      if (!isSlab) {
        if (c.calcType === 'FIXED') ann = val * 12
        else if (c.calcType === 'PERCENT_OF_ANCHOR') ann = (safeAnnual * val) / 100
        else if (c.calcType === 'PERCENT_OF_GROSS') ann = (grossAnnual * val) / 100
        else if (c.calcType === 'PERCENT_OF_COMPONENT') ann = (resolveBase(c.baseRef, grossAnnual) * val) / 100
        if (c.cap != null && c.cap > 0) ann = Math.min(ann, c.cap * 12)
      }
      computedAnnual[c.code] = ann
      const mo = ann / 12
      rows.push({
        code: c.code,
        name: c.name,
        section: c.section,
        ruleLabel: ruleText(c, val, ann, isSlab),
        isSlab,
        monthly: round4(mo),
        annual: round4(ann),
        daily: round4(mo / safeDays),
      })
    }
  }

  const earnRows = rows.filter((r) => r.section === 'EARNING')
  const dedRows = rows.filter((r) => r.section === 'DEDUCTION')
  const erRows = rows.filter((r) => r.section === 'EMPLOYER_CONTRIBUTION')
  const sumExact = (sec: string) =>
    Object.entries(computedAnnual)
      .filter(([code]) => rows.some((r) => r.code === code && r.section === sec))
      .reduce((s, [, v]) => s + v, 0)

  const totalGrossAnn = sumExact('EARNING')
  const totalDedAnn = sumExact('DEDUCTION')
  const totalErAnn = sumExact('EMPLOYER_CONTRIBUTION')
  const estNetAnn = Math.max(0, totalGrossAnn - totalDedAnn)
  const totalCostAnn = totalGrossAnn + totalErAnn
  const hasSlabs = dedRows.some((r) => r.isSlab)

  const packTotal = (ann: number) => {
    const mo = ann / 12
    return { annual: round4(ann), monthly: round4(mo), daily: round4(mo / safeDays) }
  }

  return {
    earnRows,
    dedRows,
    erRows,
    hasSlabs,
    totals: {
      gross: packTotal(totalGrossAnn),
      deductions: packTotal(totalDedAnn),
      employer: packTotal(totalErAnn),
      net: packTotal(estNetAnn),
      payrollCost: packTotal(totalCostAnn),
    },
  }
}

export function EmployeePayrollPanel({ viewMode = 'monthly' }: { viewMode?: 'monthly' | 'annual' } = {}) {
  void viewMode
  const [rows, setRows] = React.useState<any[]>([])
  const [structures, setStructures] = React.useState<any[]>([])
  const [loading, setLoading] = React.useState(true)
  const [selectedId, setSelectedId] = React.useState('')
  const [dossier, setDossier] = React.useState<any>(null)
  const [detailLoading, setDetailLoading] = React.useState(false)
  const [msg, setMsg] = React.useState('')
  const [search, setSearch] = React.useState('')

  const [structureId, setStructureId] = React.useState('')
  const [annualSalary, setAnnualSalary] = React.useState('600000')
  const [daysBasis, setDaysBasis] = React.useState<number>(30)
  const [countryCode, setCountryCode] = React.useState('IN')
  const [saving, setSaving] = React.useState(false)

  const loadList = React.useCallback(async () => {
    setLoading(true)
    try {
      const [sumRes, structRes] = await Promise.all([
        api.payroll.listEmployeeSummaries(),
        api.compensation.listProfiles(),
      ])
      setRows(Array.isArray(sumRes?.data) ? sumRes.data : [])
      setStructures(Array.isArray(structRes?.data) ? structRes.data : [])
    } catch (e: any) {
      setMsg(e?.message || 'Failed to load employees')
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    loadList().catch(() => undefined)
  }, [loadList])

  useDataSync(['employees'], () => {
    loadList().catch(() => undefined)
  })

  const openEmployee = async (id: string) => {
    setSelectedId(id)
    setDetailLoading(true)
    setMsg('')
    try {
      const res = await api.payroll.getEmployeeDossier(id)
      const d = res?.data
      setDossier(d || null)
      setStructureId(d?.structure?.complianceProfileId || structures[0]?.id || '')
      const aType = d?.structure?.anchorType
      const annualBase =
        aType === 'MONTHLY_GROSS' || aType === 'MONTHLY_CTC'
          ? Math.round(Number(d?.structure?.anchorValue || 0) * 12)
          : Math.round(Number(d?.structure?.annualCtc || d?.structure?.anchorValue || 0))
      setAnnualSalary(String(annualBase > 0 ? annualBase : 600000))
      setCountryCode(d?.payrollProfile?.countryCode || 'IN')
    } catch (e: any) {
      setMsg(e?.message || 'Could not load employee payroll')
      setDossier(null)
    } finally {
      setDetailLoading(false)
    }
  }

  const assignStructure = async () => {
    if (!selectedId || !structureId) return
    setSaving(true)
    setMsg('')
    try {
      const structure = structures.find((s) => s.id === structureId)
      const anchorType = structure?.anchorType || 'MONTHLY_GROSS'
      const structureCountry = inferCountryCodeFromName(structure?.country)
      const resolvedCountry = structureCountry || countryCode || 'IN'
      const annualVal = parseFloat(annualSalary) || 600000
      const isStructureMonthly = anchorType === 'MONTHLY_GROSS' || anchorType === 'MONTHLY_CTC'
      const anchorValue = isStructureMonthly ? round4(annualVal / 12) : annualVal
      await api.compensation.updateEmployee(selectedId, {
        complianceProfileId: structureId,
        anchorType,
        anchorValue,
      })
      const existingProfile = dossier?.payrollProfile || {}
      await api.payroll.upsertProfile({
        employeeId: selectedId,
        countryCode: resolvedCountry,
        ...(existingProfile.bankAccount ? { bankAccount: existingProfile.bankAccount } : {}),
        ...(existingProfile.bankName ? { bankName: existingProfile.bankName } : {}),
        ...(existingProfile.ifsc ? { ifsc: existingProfile.ifsc } : {}),
        taxRegime: existingProfile.taxRegime || (resolvedCountry === 'IN' ? 'NEW' : resolvedCountry === 'CM' ? 'CM_IRPP_2026' : 'DEFAULT'),
      })
      notifyDataChanged('employees', { employeeId: selectedId, action: 'COMPENSATION_UPDATED' })
      setMsg('Salary structure assigned')
      await openEmployee(selectedId)
      await loadList()
    } catch (e: any) {
      setMsg(e?.message || 'Assign failed')
    } finally {
      setSaving(false)
    }
  }

  const filtered = rows.filter((r) => {
    const q = search.trim().toLowerCase()
    if (!q) return true
    return (
      r.name?.toLowerCase().includes(q) ||
      r.code?.toLowerCase().includes(q) ||
      r.department?.toLowerCase().includes(q) ||
      r.structureName?.toLowerCase().includes(q)
    )
  })

  const { pageItems: pagedRows, paginationProps: rowsPagination } = useClientPagination(filtered)

  // ── DETAIL ──────────────────────────────────────────────────────────
  if (selectedId) {
    const d = dossier
    const currency = d?.structure?.currencyCode || 'INR'
    const cmp = d?.comparison

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedId('')
              setDossier(null)
              setMsg('')
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="size-3.5" />
            Back to employee list
          </button>
          <Button size="sm" variant="outline" onClick={() => openEmployee(selectedId)} disabled={detailLoading}>
            <RefreshCw className={`size-3.5 ${detailLoading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>

        {msg && <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800">{msg}</div>}

        {detailLoading && !d ? (
          <p className="text-sm text-slate-500 py-8 text-center">Loading employee payroll…</p>
        ) : d ? (
          <>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {d.employee.firstName} {d.employee.lastName}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {d.employee.employeeId} · {d.employee.designation || '—'} · {d.employee.department || '—'}
                  </p>
                </div>
                <div className="text-right text-xs text-slate-600">
                  <p>
                    YTD credited / processed:{' '}
                    <strong>
                      {d.ytd.creditedCount}/{d.ytd.processedCount}
                    </strong>
                  </p>
                  <p>
                    YTD credited <strong>{inr(d.ytd.netCredited ?? 0, currency)}</strong> · payable{' '}
                    <strong>{inr(d.ytd.netPayable ?? d.ytd.net ?? 0, currency)}</strong> · gross {inr(d.ytd.gross, currency)}
                  </p>
                </div>
              </div>
            </div>

            {/* Assign structure + Annual / Monthly / Daily live calculator */}
            {(() => {
              const picked = structures.find((s) => s.id === structureId) || null
              const cur = picked?.currencyCode || currency
              const annualNum = Math.max(0, parseFloat(annualSalary) || 0)
              const monthlyNum = round4(annualNum / 12)
              const dailyNum = round4(annualNum / 12 / (daysBasis || 30))
              const compList: CalcRule[] =
                Array.isArray(picked?.components) && picked.components.length > 0
                  ? picked.components
                  : Array.isArray(d.structure?.components)
                    ? d.structure.components
                    : []
              const breakdown =
                compList.length > 0 && annualNum > 0
                  ? computeStructureBreakdown(
                      compList,
                      annualNum,
                      picked?.anchorType || d.structure?.anchorType || 'MONTHLY_GROSS',
                      daysBasis || 30,
                      cur
                    )
                  : null

              const renderGroup = (
                title: string,
                badge: string,
                barClass: string,
                rowsList: ComputedBreakLine[],
                totalRow?: { label: string; vals: { monthly: number; annual: number; daily: number } }
              ) => (
                <>
                  <tr className={barClass}>
                    <td colSpan={5} className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider">
                      {title} <span className="ml-1 opacity-75">({badge})</span>
                    </td>
                  </tr>
                  {rowsList.map((r) => (
                    <tr key={`${r.section}-${r.code}`} className="border-t border-slate-100 hover:bg-slate-50/70">
                      <td className="px-3 py-2 font-medium text-slate-800">{r.name}</td>
                      <td className="px-3 py-2">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                          {r.ruleLabel}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-slate-800">
                        {r.isSlab ? <span className="text-[10px] text-slate-400">Run engine</span> : inr(r.monthly, cur)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900">
                        {r.isSlab ? <span className="text-[10px] text-slate-400">Run engine</span> : inr(r.annual, cur)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-indigo-700">
                        {r.isSlab ? <span className="text-[10px] text-slate-400">Run engine</span> : inr(r.daily, cur)}
                      </td>
                    </tr>
                  ))}
                  {totalRow && (
                    <tr className="border-t border-slate-200 bg-slate-50 font-bold text-slate-900">
                      <td colSpan={2} className="px-3 py-2">
                        {totalRow.label}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">{inr(totalRow.vals.monthly, cur)}</td>
                      <td className="px-3 py-2 text-right font-mono">{inr(totalRow.vals.annual, cur)}</td>
                      <td className="px-3 py-2 text-right font-mono text-indigo-700">{inr(totalRow.vals.daily, cur)}</td>
                    </tr>
                  )}
                </>
              )

              return (
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-slate-900">Assign salary structure</h4>
                    {d.structure ? (
                      <p className="text-xs text-slate-500">
                        Saved: <strong className="text-slate-700">{d.structure.structureName}</strong>
                      </p>
                    ) : (
                      <p className="text-xs font-semibold text-amber-700">No structure assigned yet</p>
                    )}
                  </div>

                  {/* Row 1: Structure, Country, Daily basis */}
                  <div className="grid gap-3 md:grid-cols-4">
                    <label className="text-xs font-semibold text-slate-600 md:col-span-2">
                      Structure
                      <Select
                        className="mt-1"
                        value={structureId}
                        onChange={(e) => {
                          const nextId = e.target.value
                          setStructureId(nextId)
                          const nextStruct = structures.find((s) => s.id === nextId)
                          const inferred = inferCountryCodeFromName(nextStruct?.country)
                          if (inferred) setCountryCode(inferred)
                        }}
                      >
                        <option value="">Select structure…</option>
                        {structures.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} · {s.country} · {s.currencyCode}
                          </option>
                        ))}
                      </Select>
                    </label>
                    <label className="text-xs font-semibold text-slate-600">
                      Country pack
                      <div className="mt-1">
                        <HrmsCountryPicker
                          value={countryCode}
                          valueMode="code"
                          onChange={(code) => setCountryCode(code)}
                          placeholder="Search country name"
                        />
                      </div>
                    </label>
                    <label className="text-xs font-semibold text-slate-600">
                      Daily cost basis
                      <Select
                        className="mt-1"
                        value={String(daysBasis)}
                        onChange={(e) => setDaysBasis(Number(e.target.value) || 30)}
                      >
                        <option value="30">30 calendar days / mo</option>
                        <option value="26">26 working days / mo</option>
                        <option value="22">22 working days / mo</option>
                        <option value="31">31 days / mo</option>
                      </Select>
                    </label>
                  </div>

                  {/* Row 2: Annual input beside Monthly & Daily cost cards */}
                  <div className="grid gap-3 md:grid-cols-3">
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                      <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-600">
                        Annual Salary ({cur})
                        <Input
                          type="number"
                          min="0"
                          className="mt-1.5 bg-white text-base font-bold text-slate-900"
                          value={annualSalary}
                          onChange={(e) => setAnnualSalary(e.target.value)}
                          placeholder="e.g. 8160000"
                        />
                      </label>
                      <p className="mt-1 text-[10px] text-slate-500">Enter yearly salary — Monthly &amp; Daily update live</p>
                    </div>

                    <div className="flex flex-col justify-center rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">
                        Monthly Salary ({cur})
                      </span>
                      <p className="mt-1 text-xl font-extrabold tabular-nums text-emerald-700">
                        {inr(monthlyNum, cur)}
                      </p>
                      <p className="mt-1 text-[10px] text-emerald-700/80">
                        Formula: {inr(annualNum, cur)} ÷ 12 months
                      </p>
                    </div>

                    <div className="flex flex-col justify-center rounded-xl border border-indigo-200 bg-indigo-50/60 p-3">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-indigo-800">
                        Daily Cost ({cur} / day)
                      </span>
                      <p className="mt-1 text-xl font-extrabold tabular-nums text-indigo-700">
                        {inr(dailyNum, cur)}
                      </p>
                      <p className="mt-1 text-[10px] text-indigo-700/80">
                        Formula: {inr(monthlyNum, cur)} ÷ {daysBasis} days
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <Button size="sm" onClick={assignStructure} disabled={saving || !structureId}>
                      <Save className="size-3.5" />
                      {saving ? 'Saving…' : 'Save assignment'}
                    </Button>
                    <p className="text-xs text-slate-600">
                      Summary: <strong>{inr(annualNum, cur)}</strong> / yr ·{' '}
                      <strong>{inr(monthlyNum, cur)}</strong> / mo ·{' '}
                      <strong className="text-indigo-700">{inr(dailyNum, cur)}</strong> / day
                    </p>
                  </div>

                  {/* Row 3: Live Salary Structure Breakdown Table (Monthly, Annual & Daily Columns) */}
                  {breakdown ? (
                    <div className="overflow-hidden rounded-xl border border-slate-200">
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900 px-3 py-2 text-white">
                        <span className="text-xs font-bold">
                          Salary Structure Breakdown — {picked?.name || d.structure?.structureName}
                        </span>
                        <span className="text-[10px] text-slate-300">
                          Currency: {cur} · Daily basis: {daysBasis} days/mo
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-100 text-[10px] uppercase tracking-wide text-slate-600">
                            <tr>
                              <th className="px-3 py-2">Component</th>
                              <th className="px-3 py-2">Rule / % Basis</th>
                              <th className="px-3 py-2 text-right">Monthly</th>
                              <th className="px-3 py-2 text-right">Annual</th>
                              <th className="px-3 py-2 text-right">Daily Cost</th>
                            </tr>
                          </thead>
                          <tbody>
                            {renderGroup(
                              '1. Earnings',
                              'Structure Components',
                              'bg-emerald-50 text-emerald-800',
                              breakdown.earnRows,
                              { label: 'Total Gross Earnings', vals: breakdown.totals.gross }
                            )}
                            {breakdown.dedRows.length > 0 &&
                              renderGroup(
                                '2. Employee Deductions',
                                'EE',
                                'bg-rose-50 text-rose-800',
                                breakdown.dedRows,
                                {
                                  label: breakdown.hasSlabs
                                    ? 'Structure Deductions (excl. slab taxes)'
                                    : 'Total Employee Deductions',
                                  vals: breakdown.totals.deductions,
                                }
                              )}
                            {breakdown.erRows.length > 0 &&
                              renderGroup(
                                '3. Employer Contributions',
                                'ER',
                                'bg-blue-50 text-blue-800',
                                breakdown.erRows,
                                { label: 'Total Employer Contributions', vals: breakdown.totals.employer }
                              )}
                            <tr className="border-t-2 border-emerald-300 bg-emerald-50/80 font-bold text-emerald-900">
                              <td colSpan={2} className="px-3 py-2.5">
                                {breakdown.hasSlabs
                                  ? 'Estimated Net (before slab taxes)'
                                  : 'Estimated Net Take-Home Pay'}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono">
                                {inr(breakdown.totals.net.monthly, cur)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono">
                                {inr(breakdown.totals.net.annual, cur)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono text-indigo-700">
                                {inr(breakdown.totals.net.daily, cur)}
                              </td>
                            </tr>
                            <tr className="border-t border-slate-300 bg-slate-900 font-bold text-white">
                              <td colSpan={2} className="px-3 py-2.5">
                                Total Employee Payroll Cost (Gross + Employer)
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono">
                                {inr(breakdown.totals.payrollCost.monthly, cur)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono">
                                {inr(breakdown.totals.payrollCost.annual, cur)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono text-cyan-300">
                                {inr(breakdown.totals.payrollCost.daily, cur)}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                      {breakdown.hasSlabs && (
                        <div className="border-t border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                          Slab/band statutory taxes (e.g. IRPP, CAC, RAV, TDL) are calculated automatically during the
                          monthly payroll run — see <strong>Latest slip breakdown</strong> below for exact deducted net pay.
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                      Select a salary structure and enter an annual salary to preview Monthly, Annual, and Daily component breakdown.
                    </div>
                  )}
                </div>
              )
            })()}

            {/* Current vs last */}
            <div className="grid gap-3 md:grid-cols-3">
              <Metric
                label="Current period"
                value={cmp ? inr(cmp.netPay.current, currency) : '—'}
                sub={cmp ? `${cmp.currentPeriod} · ${cmp.runStatus || '—'}${cmp.onHold ? ' · HOLD' : ''}` : 'No payslip yet'}
              />
              <Metric
                label="Previous period"
                value={cmp?.netPay.previous != null ? inr(cmp.netPay.previous, currency) : '—'}
                sub={cmp?.previousPeriod || '—'}
              />
              <Metric
                label="Net change"
                value={
                  cmp?.netPay.delta != null
                    ? `${cmp.netPay.delta >= 0 ? '+' : ''}${inr(cmp.netPay.delta, currency)}`
                    : '—'
                }
                sub={
                  cmp
                    ? `Gross Δ ${cmp.gross.delta != null ? inr(cmp.gross.delta, currency) : '—'} · Unpaid ${cmp.lopDays.current}d`
                    : '—'
                }
                tone={cmp?.netPay.delta != null ? (cmp.netPay.delta >= 0 ? 'up' : 'down') : undefined}
              />
            </div>

            {cmp && (
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                <div className="border-b border-slate-100 px-4 py-3 text-sm font-bold text-slate-900">Period tally</div>
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2">Item</th>
                      <th className="px-3 py-2 text-right">{cmp.currentPeriod}</th>
                      <th className="px-3 py-2 text-right">{cmp.previousPeriod || 'Prior'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(
                      [
                        ['Gross', cmp.gross.current, cmp.gross.previous],
                        ['Net pay', cmp.netPay.current, cmp.netPay.previous],
                        ['Deductions (LOP+EMI+PT+LWF+TDS)', cmp.deductions.current, cmp.deductions.previous],
                        ['OT pay', cmp.otPay.current, cmp.otPay.previous],
                      ] as const
                    ).map(([label, cur, prev]) => (
                      <tr key={label} className="border-t border-slate-100">
                        <td className="px-4 py-2 font-medium text-slate-800">{label}</td>
                        <td className="px-3 py-2 text-right font-semibold">{inr(cur, currency)}</td>
                        <td className="px-3 py-2 text-right text-slate-500">
                          {prev != null ? inr(prev, currency) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Latest slip lines */}
            {d.payslips?.[0]?.lines && Array.isArray(d.payslips[0].lines) && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <h4 className="text-sm font-bold text-slate-900 mb-2">
                  Latest slip breakdown · {d.payslips[0].period}
                </h4>
                <div className="grid gap-1 sm:grid-cols-2 text-xs">
                  {d.payslips[0].lines.map((line: any, i: number) => (
                    <div key={`${line.code || i}`} className="flex justify-between rounded border border-slate-100 px-2 py-1.5">
                      <span className="text-slate-600">
                        {line.name || line.code}{' '}
                        <span className="text-slate-400">({line.section || '—'})</span>
                      </span>
                      <span className="font-semibold">{inr(line.amount, currency)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Timeline */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <h4 className="text-sm font-bold text-slate-900 mb-3">Pay timeline</h4>
              {(!d.timeline || d.timeline.length === 0) && (
                <p className="text-xs text-slate-500">No payroll history yet. Process a run to see payslips.</p>
              )}
              <ul className="space-y-2">
                {(d.timeline || []).map((t: any, i: number) => (
                  <li key={`${t.type}-${t.at}-${i}`} className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-slate-100 px-3 py-2 text-xs">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {t.type === 'REVISION' ? 'Revision' : 'Payslip'} · {t.title}
                      </p>
                      <p className="text-slate-500">
                        {String(t.at).slice(0, 10)} {t.meta ? `· ${t.meta}` : ''}
                      </p>
                    </div>
                    <div className="text-right">
                      {t.amount != null && <p className="font-bold text-emerald-700">{inr(t.amount, currency)}</p>}
                      <StatusBadge status={statusTone(t.status)} withDot />
                      <span className="ml-1 text-slate-500">{t.status}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            {/* Payslip register */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="border-b border-slate-100 px-4 py-3 text-sm font-bold text-slate-900 flex items-center gap-2">
                <Wallet className="size-4" /> Monthly Payslips
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[980px] text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5">Period</th>
                      <th className="px-2.5 py-2.5">Run</th>
                      <th className="px-2 py-2.5 text-center">Working Days</th>
                      <th className="px-2 py-2.5 text-center">Present</th>
                      <th className="px-2 py-2.5 text-center">Late Marks</th>
                      <th className="px-2 py-2.5 text-center">Leaves</th>
                      <th className="px-2 py-2.5 text-center">Absent</th>
                      <th className="px-2 py-2.5 text-center">Holidays</th>
                      <th className="px-2 py-2.5 text-center">Unpaid Days</th>
                      <th className="px-2 py-2.5 text-center">OT</th>
                      <th className="px-3 py-2.5 text-right">Gross</th>
                      <th className="px-3 py-2.5 text-right">Deductions</th>
                      <th className="px-3 py-2.5 text-right">Net</th>
                      <th className="px-3 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(d.payslips || []).length === 0 && (
                      <tr>
                        <td colSpan={14} className="px-4 py-8 text-center text-slate-500">
                          No payslips for this employee
                        </td>
                      </tr>
                    )}
                    {(d.payslips || []).map((p: any) => {
                      const att = p.attendanceSummary || {}
                      const ded =
                        p.totalDeductions != null
                          ? Number(p.totalDeductions)
                          : Math.max(0, Number(p.monthlyGross || 0) - Number(p.netPay || 0))
                      return (
                        <tr key={p.id} className="border-t border-slate-100 hover:bg-slate-50/70">
                          <td className="px-3 py-2 font-semibold whitespace-nowrap">
                            <button
                              type="button"
                              className="text-indigo-700 hover:underline"
                              onClick={() => {
                                const base =
                                  typeof window !== 'undefined' && window.location.pathname.startsWith('/hrms-app')
                                    ? '/hrms-app'
                                    : ''
                                window.open(`${base}/payroll/payslip/${encodeURIComponent(p.id)}`, '_blank', 'noopener,noreferrer')
                              }}
                            >
                              {p.period}
                            </button>
                          </td>
                          <td className="px-2.5 py-2 whitespace-nowrap">
                            {p.runCode || '—'} · {p.runType || 'REGULAR'}
                          </td>
                          <td className="px-2 py-2 text-center font-semibold tabular-nums">{att.workingDays ?? '—'}</td>
                          <td className="px-2 py-2 text-center tabular-nums text-emerald-700 font-semibold">{att.presentDays ?? 0}</td>
                          <td className="px-2 py-2 text-center tabular-nums text-amber-700">{att.lateDays ?? 0}</td>
                          <td className="px-2 py-2 text-center tabular-nums text-violet-700">{att.leaveDays ?? 0}</td>
                          <td className="px-2 py-2 text-center tabular-nums text-rose-700">{att.absentDays ?? 0}</td>
                          <td className="px-2 py-2 text-center tabular-nums text-indigo-700">{att.holidays ?? 0}</td>
                          <td className="px-2 py-2 text-center tabular-nums text-rose-700">{att.unpaidDays ?? 0}</td>
                          <td className="px-2 py-2 text-center tabular-nums text-slate-600">{p.otHours || 0}h</td>
                          <td className="px-3 py-2 text-right font-mono whitespace-nowrap">{inr(p.monthlyGross, currency)}</td>
                          <td className="px-3 py-2 text-right font-mono text-rose-700 whitespace-nowrap">{inr(ded, currency)}</td>
                          <td className="px-3 py-2 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">{inr(p.netPay, currency)}</td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <StatusBadge status={statusTone(p.runStatus)} withDot />
                            <span className="ml-1">{p.runStatus}</span>
                            {p.onHold ? <span className="ml-1 text-rose-600 font-semibold">HOLD</span> : null}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        ) : null}
      </div>
    )
  }

  // ── LIST ────────────────────────────────────────────────────────────
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
        <p className="font-bold text-slate-900">Employee pay</p>
        <p className="mt-1 text-xs text-slate-500">
          Open anyone to assign a salary structure, see current vs last month, payslip timeline, and period tally.
        </p>
      </div>

      {msg && <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm">{msg}</div>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, code, department…"
          className="max-w-sm h-9 text-xs"
        />
        <Button size="sm" variant="outline" onClick={() => loadList()} disabled={loading}>
          <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Employee</th>
              <th className="px-3 py-3">Structure</th>
              <th className="px-3 py-3 text-right">Annual salary</th>
              <th className="px-3 py-3 text-right">Monthly salary</th>
              <th className="px-3 py-3 text-right">Daily cost</th>
              <th className="px-3 py-3">Latest period</th>
              <th className="px-3 py-3 text-right">Latest net</th>
              <th className="px-3 py-3">Status</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                  Loading…
                </td>
              </tr>
            )}
            {!loading && filtered.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                  No employees yet. Add staff to start payroll.
                </td>
              </tr>
            )}
            {!loading &&
              pagedRows.map((r) => (
                <tr key={r.id} className="border-t border-slate-100 hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900">{r.name}</p>
                    <p className="text-[11px] text-slate-400">
                      {r.code} · {r.department || '—'}
                    </p>
                  </td>
                  <td className="px-3 py-3">
                    {r.structureName ? (
                      <span>
                        {r.structureName}
                        {r.structureCountry ? (
                          <span className="ml-1 rounded bg-slate-900 px-1 py-0.5 text-[10px] text-white">
                            {r.countryCode || r.structureCountry}
                          </span>
                        ) : null}
                      </span>
                    ) : (
                      <span className="text-amber-700 font-semibold">Not assigned</span>
                    )}
                  </td>
                  {(() => {
                    const monthlyVal =
                      r.monthlyGross != null
                        ? Number(r.monthlyGross)
                        : r.annualCtc != null
                          ? Number(r.annualCtc) / 12
                          : null
                    const annualVal = monthlyVal != null ? monthlyVal * 12 : null
                    const dailyVal = monthlyVal != null ? monthlyVal / (daysBasis || 30) : null
                    return (
                      <>
                        <td className="px-3 py-3 text-right font-mono font-semibold text-slate-900">
                          {annualVal != null ? inr(annualVal, r.currencyCode) : '—'}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-emerald-700">
                          {monthlyVal != null ? inr(monthlyVal, r.currencyCode) : '—'}
                        </td>
                        <td
                          className="px-3 py-3 text-right font-mono text-indigo-700"
                          title={`Monthly ÷ ${daysBasis || 30} days`}
                        >
                          {dailyVal != null ? inr(dailyVal, r.currencyCode) : '—'}
                        </td>
                      </>
                    )
                  })()}
                  <td className="px-3 py-3">{r.latestPeriod || '—'}</td>
                  <td className="px-3 py-3 text-right font-semibold text-emerald-700">
                    {r.latestNet != null ? inr(Number(r.latestNet), r.currencyCode) : '—'}
                  </td>
                  <td className="px-3 py-3">
                    {r.latestStatus ? (
                      <>
                        <StatusBadge status={statusTone(r.latestStatus)} withDot />
                        <span className="ml-1">{r.credited ? 'Paid' : r.latestStatus}</span>
                      </>
                    ) : (
                      <span className="text-slate-400">No run</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button size="sm" variant="outline" onClick={() => openEmployee(r.id)}>
                      Open
                    </Button>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {!loading && filtered.length > 0 && (
        <Pagination {...rowsPagination} itemLabel="employees" />
      )}
    </div>
  )
}

function Metric({
  label,
  value,
  sub,
  tone,
}: {
  label: string
  value: string
  sub: string
  tone?: 'up' | 'down'
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
      <p
        className={`mt-1 text-lg font-bold ${
          tone === 'up' ? 'text-emerald-700' : tone === 'down' ? 'text-rose-700' : 'text-slate-900'
        }`}
      >
        {value}
      </p>
      <p className="mt-0.5 text-xs text-slate-500">{sub}</p>
    </div>
  )
}
