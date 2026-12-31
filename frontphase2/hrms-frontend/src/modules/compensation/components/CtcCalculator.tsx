"use client"

import * as React from 'react'
import { FormField, FormFieldInput, Input, SectionCard, Select } from '@hryantra/ui'

type ComponentRule = {
  code: string
  name: string
  section: string
  calcType: string
  value: number
  baseRef?: string | null
  cap?: number | null
  order: number
}

type Profile = {
  id: string
  name: string
  country: string
  currencyCode: string
  anchorType: string
  components: ComponentRule[]
}

type BreakdownLine = {
  code: string
  name: string
  section: string
  ruleLabel: string
  isSlab: boolean
  monthly: number
  annual: number
  daily: number
  value: number
}

type Snapshot = {
  lines: { code: string; name: string; section: string; monthly: number; annual: number; value: number }[]
  totals: {
    monthlyGross: number
    annualGross: number
    monthlyDeductions: number
    annualDeductions: number
    monthlyEmployerContributions: number
    annualEmployerContributions: number
    monthlyNet: number
    annualNet: number
    monthlyCtc: number
    annualCtc: number
  }
  currencyCode: string
}

type Props = {
  profile: Profile | null
  anchorValue: number
  anchorType?: string
  componentOverrides?: Record<string, number>
  onAnchorChange: (value: number) => void
  onOverrideChange: (code: string, value: number) => void
  onSnapshot?: (snapshot: Snapshot | null) => void
  readOnly?: boolean
}

function round4(n: number) {
  return Math.round(n * 10000) / 10000
}

function formatAmount(amount: number, currencyCode: string = 'INR') {
  const code = String(currencyCode || 'INR').toUpperCase()
  const v = Number(amount || 0)
  const locale = code === 'INR' ? 'en-IN' : 'en-US'
  const abs = Math.abs(v)
  const isInt = Math.abs(v - Math.round(v)) < 1e-6
  const is2Dec = Math.abs(v * 100 - Math.round(v * 100)) < 1e-4
  let minFrac = 0
  let maxFrac = 0
  if (isInt) {
    minFrac = abs > 0 && abs < 1000 ? 2 : 0
    maxFrac = minFrac
  } else if (is2Dec) {
    minFrac = 2
    maxFrac = 2
  } else {
    minFrac = 4
    maxFrac = 4
  }
  return `${new Intl.NumberFormat(locale, {
    minimumFractionDigits: minFrac,
    maximumFractionDigits: maxFrac,
  }).format(v)} ${code}`
}

function computeLocalBreakdown(
  components: ComponentRule[],
  annualInput: number,
  anchorType: string,
  daysBasis: number,
  currency: string,
  overrides: Record<string, number>
) {
  const safeAnnual = Number.isFinite(annualInput) && annualInput > 0 ? annualInput : 0
  const safeDays = daysBasis > 0 ? daysBasis : 30
  const sorted = [...(components || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  const computedAnnual: Record<string, number> = {}
  const rows: BreakdownLine[] = []

  const resolveBase = (baseRef: string | null | undefined, grossSoFar: number) => {
    if (!baseRef || baseRef === 'ANCHOR') return safeAnnual
    if (baseRef === 'GROSS') return grossSoFar
    return computedAnnual[baseRef] ?? 0
  }

  const ruleText = (c: ComponentRule, val: number, annualVal: number, isSlab: boolean) => {
    if (isSlab) return 'Slab (in payroll run)'
    if (c.calcType === 'PERCENT_OF_ANCHOR') {
      return `${val}% of ${anchorType === 'ANNUAL_CTC' ? 'Annual Base' : 'Gross'}`
    }
    if (c.calcType === 'PERCENT_OF_GROSS') {
      return `${val}% of Gross${c.cap ? ` (cap ${formatAmount(c.cap, currency)}/mo)` : ''}`
    }
    if (c.calcType === 'PERCENT_OF_COMPONENT') {
      return `${val}% of ${c.baseRef || 'Base'}${c.cap ? ` (cap ${formatAmount(c.cap, currency)}/mo)` : ''}`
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
    const val = overrides[c.code] ?? Number(c.value || 0)
    const grossSoFar = Object.entries(computedAnnual)
      .filter(([code]) => earnings.some((e) => e.code === code))
      .reduce((s, [, v]) => s + v, 0)
    let ann = 0
    if (c.calcType === 'FIXED') ann = val * 12
    else if (c.calcType === 'PERCENT_OF_ANCHOR') ann = (safeAnnual * val) / 100
    else if (c.calcType === 'PERCENT_OF_GROSS') ann = (grossSoFar * val) / 100
    else if (c.calcType === 'PERCENT_OF_COMPONENT') ann = (resolveBase(c.baseRef, grossSoFar) * val) / 100
    // Keep full floating-point precision internally; avoid premature rounding before summing totals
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
      value: val,
    })
  }

  let grossAnnual = Object.entries(computedAnnual)
    .filter(([code]) => earnings.some((e) => e.code === code && e.calcType !== 'BALANCE_OF_GROSS'))
    .reduce((s, [, v]) => s + v, 0)

  for (const c of balances) {
    const val = overrides[c.code] ?? Number(c.value || 0)
    const ann = Math.max(0, safeAnnual - grossAnnual)
    computedAnnual[c.code] = ann
    grossAnnual += ann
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
      value: val,
    })
  }

  grossAnnual = Object.entries(computedAnnual)
    .filter(([code]) => earnings.some((e) => e.code === code))
    .reduce((s, [, v]) => s + v, 0)

  for (const sec of ['DEDUCTION', 'EMPLOYER_CONTRIBUTION'] as const) {
    for (const c of sorted.filter((x) => x.section === sec)) {
      const val = overrides[c.code] ?? Number(c.value || 0)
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
        value: val,
      })
    }
  }

  // Sum totals from full-precision internal values (no double rounding!)
  const sumExact = (sec: string) =>
    Object.entries(computedAnnual)
      .filter(([code]) => rows.some((r) => r.code === code && r.section === sec))
      .reduce((s, [, v]) => s + v, 0)

  const earnRows = rows.filter((r) => r.section === 'EARNING')
  const dedRows = rows.filter((r) => r.section === 'DEDUCTION')
  const erRows = rows.filter((r) => r.section === 'EMPLOYER_CONTRIBUTION')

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
    rows,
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

export function CtcCalculator({
  profile,
  anchorValue,
  anchorType,
  componentOverrides = {},
  onAnchorChange,
  onOverrideChange,
  onSnapshot,
  readOnly = false,
}: Props) {
  const [daysBasis, setDaysBasis] = React.useState<number>(30)
  const [annualText, setAnnualText] = React.useState<string>('')
  const [monthlyText, setMonthlyText] = React.useState<string>('')
  const lastEmittedRef = React.useRef<number | null>(null)
  const lastAnchorTypeRef = React.useRef<string>('')

  const effectiveAnchorType = anchorType || profile?.anchorType || 'MONTHLY_GROSS'
  const isAnchorMonthly = effectiveAnchorType === 'MONTHLY_GROSS' || effectiveAnchorType === 'MONTHLY_CTC'

  const formatForInput = (n: number) => {
    if (!Number.isFinite(n) || n <= 0) return ''
    const r = Math.round(n * 100) / 100
    return Number.isInteger(r) ? String(r) : String(r)
  }

  // Sync text inputs ONLY when anchorValue changes externally (initial load, employee switch, template switch)
  React.useEffect(() => {
    const val = Number(anchorValue || 0)
    const sameAsEmitted =
      lastEmittedRef.current !== null &&
      Math.abs(val - lastEmittedRef.current) < 0.0001 &&
      lastAnchorTypeRef.current === effectiveAnchorType
    if (sameAsEmitted) return

    lastEmittedRef.current = val
    lastAnchorTypeRef.current = effectiveAnchorType

    if (!(val > 0)) {
      setAnnualText('')
      setMonthlyText('')
      return
    }
    const ann = isAnchorMonthly ? val * 12 : val
    const mo = isAnchorMonthly ? val : val / 12
    setAnnualText(formatForInput(Math.round(ann * 100) / 100))
    setMonthlyText(formatForInput(Math.round(mo * 100) / 100))
  }, [anchorValue, isAnchorMonthly, effectiveAnchorType])

  const cleanNumericString = (raw: string) => {
    const stripped = raw.replace(/,/g, '').replace(/[^\d.]/g, '')
    const parts = stripped.split('.')
    if (parts.length <= 1) return stripped
    return `${parts[0]}.${parts.slice(1).join('').slice(0, 2)}`
  }

  const parsedAnnual = Number(annualText) || 0
  const parsedMonthly = Number(monthlyText) || 0
  // Exact unrounded annual base for calculations (never bounced through round2(x/12)*12)
  const annualAmount = parsedAnnual > 0 ? parsedAnnual : parsedMonthly > 0 ? parsedMonthly * 12 : 0
  const monthlyAmount = parsedMonthly > 0 && !(parsedAnnual > 0) ? parsedMonthly : annualAmount / 12
  const dailyAmount = React.useMemo(() => round4(monthlyAmount / (daysBasis || 30)), [monthlyAmount, daysBasis])

  const handleAnnualInput = (raw: string) => {
    const clean = cleanNumericString(raw)
    setAnnualText(clean)
    const ann = parseFloat(clean)
    if (!clean || !Number.isFinite(ann) || ann <= 0) {
      setMonthlyText('')
      lastEmittedRef.current = 0
      lastAnchorTypeRef.current = effectiveAnchorType
      onAnchorChange(0)
      return
    }
    const mo = ann / 12
    setMonthlyText(formatForInput(Math.round(mo * 10000) / 10000))
    // Emit full precision (rounded to 4 decimals max) so ann === mo * 12 with zero drift
    const nextAnchor = isAnchorMonthly ? Math.round(mo * 10000) / 10000 : ann
    lastEmittedRef.current = nextAnchor
    lastAnchorTypeRef.current = effectiveAnchorType
    onAnchorChange(nextAnchor)
  }

  const handleMonthlyInput = (raw: string) => {
    const clean = cleanNumericString(raw)
    setMonthlyText(clean)
    const mo = parseFloat(clean)
    if (!clean || !Number.isFinite(mo) || mo <= 0) {
      setAnnualText('')
      lastEmittedRef.current = 0
      lastAnchorTypeRef.current = effectiveAnchorType
      onAnchorChange(0)
      return
    }
    const ann = mo * 12
    setAnnualText(formatForInput(Math.round(ann * 10000) / 10000))
    const nextAnchor = isAnchorMonthly ? mo : Math.round(ann * 10000) / 10000
    lastEmittedRef.current = nextAnchor
    lastAnchorTypeRef.current = effectiveAnchorType
    onAnchorChange(nextAnchor)
  }

  const breakdown = React.useMemo(() => {
    if (!profile || !(annualAmount > 0)) return null
    return computeLocalBreakdown(
      profile.components || [],
      annualAmount,
      effectiveAnchorType,
      daysBasis,
      profile.currencyCode,
      componentOverrides
    )
  }, [profile, annualAmount, effectiveAnchorType, daysBasis, componentOverrides])

  React.useEffect(() => {
    if (!profile || !breakdown) {
      onSnapshot?.(null)
      return
    }
    onSnapshot?.({
      currencyCode: profile.currencyCode,
      lines: breakdown.rows.map((r) => ({
        code: r.code,
        name: r.name,
        section: r.section,
        monthly: r.monthly,
        annual: r.annual,
        value: r.value,
      })),
      totals: {
        monthlyGross: breakdown.totals.gross.monthly,
        annualGross: breakdown.totals.gross.annual,
        monthlyDeductions: breakdown.totals.deductions.monthly,
        annualDeductions: breakdown.totals.deductions.annual,
        monthlyEmployerContributions: breakdown.totals.employer.monthly,
        annualEmployerContributions: breakdown.totals.employer.annual,
        monthlyNet: breakdown.totals.net.monthly,
        annualNet: breakdown.totals.net.annual,
        monthlyCtc: breakdown.totals.payrollCost.monthly,
        annualCtc: breakdown.totals.payrollCost.annual,
      },
    })
  }, [profile, breakdown, onSnapshot])

  if (!profile) {
    return (
      <div className="rounded-xl border border-dashed border-ds-neutral-200 p-6 text-center text-ds-caption text-ds-neutral-500">
        Select a salary template to configure Monthly &amp; Annual salary breakdown.
      </div>
    )
  }

  const cur = profile.currencyCode
  const editableComponents = profile.components.filter((c) => c.calcType !== 'BALANCE_OF_GROSS' && c.calcType !== 'FIXED')

  const renderGroup = (
    title: string,
    badge: string,
    barClass: string,
    rowsList: BreakdownLine[],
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
            {r.isSlab ? <span className="text-[10px] text-slate-400">Run engine</span> : formatAmount(r.monthly, cur)}
          </td>
          <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900">
            {r.isSlab ? <span className="text-[10px] text-slate-400">Run engine</span> : formatAmount(r.annual, cur)}
          </td>
          <td className="px-3 py-2 text-right font-mono text-indigo-700">
            {r.isSlab ? <span className="text-[10px] text-slate-400">Run engine</span> : formatAmount(r.daily, cur)}
          </td>
        </tr>
      ))}
      {totalRow && (
        <tr className="border-t border-slate-200 bg-slate-50 font-bold text-slate-900">
          <td colSpan={2} className="px-3 py-2">
            {totalRow.label}
          </td>
          <td className="px-3 py-2 text-right font-mono">{formatAmount(totalRow.vals.monthly, cur)}</td>
          <td className="px-3 py-2 text-right font-mono">{formatAmount(totalRow.vals.annual, cur)}</td>
          <td className="px-3 py-2 text-right font-mono text-indigo-700">{formatAmount(totalRow.vals.daily, cur)}</td>
        </tr>
      )}
    </>
  )

  return (
    <div className="space-y-5">
      {/* Row 1: Currency & Daily basis */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <FormField label="Currency">
          <FormFieldInput>
            <Input value={cur} disabled />
          </FormFieldInput>
        </FormField>
        <FormField label="Daily Cost Basis">
          <Select value={String(daysBasis)} onChange={(e) => setDaysBasis(Number(e.target.value) || 30)}>
            <option value="30">30 calendar days / month</option>
            <option value="26">26 working days / month</option>
            <option value="22">22 working days / month</option>
            <option value="31">31 days / month</option>
          </Select>
        </FormField>
      </div>

      {/* Row 2: Annual, Monthly & Daily side-by-side live inputs/cards */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-600">
            Annual Salary ({cur})
            <Input
              type="text"
              inputMode="decimal"
              className="mt-1.5 bg-white text-base font-bold text-slate-900"
              value={annualText}
              onChange={(e) => handleAnnualInput(e.target.value)}
              disabled={readOnly}
              placeholder="e.g. 8160000"
            />
          </label>
          <p className="mt-1 text-[10px] text-slate-500">Yearly gross salary (Monthly × 12)</p>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
          <label className="block text-[11px] font-bold uppercase tracking-wide text-emerald-800">
            Monthly Salary ({cur})
            <Input
              type="text"
              inputMode="decimal"
              className="mt-1.5 bg-white text-base font-bold text-emerald-700"
              value={monthlyText}
              onChange={(e) => handleMonthlyInput(e.target.value)}
              disabled={readOnly}
              placeholder="e.g. 680000"
            />
          </label>
          <p className="mt-1 text-[10px] text-emerald-700/80">
            Formula: {formatAmount(annualAmount, cur)} ÷ 12 months
          </p>
        </div>

        <div className="flex flex-col justify-center rounded-xl border border-indigo-200 bg-indigo-50/60 p-3">
          <span className="text-[11px] font-bold uppercase tracking-wide text-indigo-800">
            Daily Cost ({cur} / day)
          </span>
          <p className="mt-1 text-xl font-extrabold tabular-nums text-indigo-700">
            {formatAmount(dailyAmount, cur)}
          </p>
          <p className="mt-1 text-[10px] text-indigo-700/80">
            Formula: {formatAmount(monthlyAmount, cur)} ÷ {daysBasis} days
          </p>
        </div>
      </div>

      {/* Row 3: Editable Percentages */}
      <SectionCard title="Editable Percentages">
        <div className="space-y-3">
          {editableComponents.map((comp) => (
            <div key={comp.code} className="flex items-center gap-4">
              <div className="min-w-0 flex-1">
                <p className="truncate text-ds-body-sm font-semibold text-ds-brand-navy">{comp.name}</p>
                <p className="text-ds-caption text-ds-neutral-500">
                  {comp.calcType.replace(/_/g, ' ')}
                  {comp.baseRef ? ` of ${comp.baseRef}` : ''}
                </p>
              </div>
              <div className="w-28">
                <Input
                  type="number"
                  step="0.01"
                  value={componentOverrides[comp.code] ?? comp.value}
                  onChange={(e) => onOverrideChange(comp.code, Number(e.target.value))}
                  disabled={readOnly}
                />
              </div>
              <span className="w-4 text-ds-caption text-ds-neutral-500">%</span>
            </div>
          ))}
          {editableComponents.length === 0 && (
            <p className="text-ds-caption text-ds-neutral-500">No percentage-based components in this profile.</p>
          )}
        </div>
      </SectionCard>

      {/* Row 4: Monthly, Annual & Daily Structure Breakdown */}
      <SectionCard title="Salary Structure Breakdown (Monthly · Annual · Daily)">
        {breakdown ? (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {[
                {
                  key: 'gross',
                  label: 'Gross Earnings',
                  monthly: breakdown.totals.gross.monthly,
                  annual: breakdown.totals.gross.annual,
                  accent: 'border-[#a7f3d0] bg-[#f0fdf4]',
                },
                {
                  key: 'deductions',
                  label: breakdown.hasSlabs ? 'Structure Deductions' : 'Deductions',
                  monthly: breakdown.totals.deductions.monthly,
                  annual: breakdown.totals.deductions.annual,
                  accent: 'border-[#fecdd3] bg-[#fff1f2]',
                },
                {
                  key: 'net',
                  label: breakdown.hasSlabs ? 'Est. Net (pre-slab)' : 'Est. Net Pay',
                  monthly: breakdown.totals.net.monthly,
                  annual: breakdown.totals.net.annual,
                  accent: 'border-[#bfdbfe] bg-[#eff6ff]',
                },
                {
                  key: 'cost',
                  label: 'Total Payroll Cost',
                  monthly: breakdown.totals.payrollCost.monthly,
                  annual: breakdown.totals.payrollCost.annual,
                  accent: 'border-[#ddd6fe] bg-[#f5f3ff]',
                },
              ].map((item) => (
                <div
                  key={item.key}
                  className={`flex min-h-[96px] flex-col justify-between rounded-xl border p-3.5 shadow-sm ${item.accent}`}
                >
                  <div>
                    <p className="text-[10px] font-bold uppercase leading-none tracking-wider text-[#64748b]">
                      Monthly
                    </p>
                    <p className="mt-1 text-xs font-semibold leading-tight text-[#111827]">{item.label}</p>
                  </div>
                  <div>
                    <p className="truncate text-base font-bold tabular-nums leading-tight text-[#111827]">
                      {formatAmount(item.monthly, cur)}
                    </p>
                    <p className="mt-0.5 truncate text-[10px] font-medium tabular-nums text-[#64748b]">
                      Annual: {formatAmount(item.annual, cur)}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead className="bg-slate-100 text-[10px] uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5">Component</th>
                    <th className="px-3 py-2.5">Rule / % Basis</th>
                    <th className="px-3 py-2.5 text-right">Monthly</th>
                    <th className="px-3 py-2.5 text-right">Annual</th>
                    <th className="px-3 py-2.5 text-right">Daily Cost</th>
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
                      {breakdown.hasSlabs ? 'Estimated Net (before slab taxes)' : 'Estimated Net Take-Home Pay'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">{formatAmount(breakdown.totals.net.monthly, cur)}</td>
                    <td className="px-3 py-2.5 text-right font-mono">{formatAmount(breakdown.totals.net.annual, cur)}</td>
                    <td className="px-3 py-2.5 text-right font-mono text-indigo-700">{formatAmount(breakdown.totals.net.daily, cur)}</td>
                  </tr>
                  <tr className="border-t border-slate-300 bg-slate-900 font-bold text-white">
                    <td colSpan={2} className="px-3 py-2.5">
                      Total Employee Payroll Cost (Gross + Employer)
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">{formatAmount(breakdown.totals.payrollCost.monthly, cur)}</td>
                    <td className="px-3 py-2.5 text-right font-mono">{formatAmount(breakdown.totals.payrollCost.annual, cur)}</td>
                    <td className="px-3 py-2.5 text-right font-mono text-cyan-300">{formatAmount(breakdown.totals.payrollCost.daily, cur)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {breakdown.hasSlabs && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                Slab/band statutory taxes (e.g. IRPP, CAC, RAV, TDL) are computed automatically during the monthly
                payroll run — see <strong>Monthly Salary &amp; Attendance History</strong> above for exact deducted net pay.
              </div>
            )}
          </div>
        ) : (
          <p className="text-ds-caption text-ds-neutral-500">
            Enter an Annual or Monthly salary above to see the Monthly, Annual, and Daily component breakdown.
          </p>
        )}
      </SectionCard>
    </div>
  )
}
