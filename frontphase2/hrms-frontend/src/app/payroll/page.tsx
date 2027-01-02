'use client'

import * as React from 'react'
import Link from 'next/link'
import { useSearchParams, useRouter } from 'next/navigation'
import {
  PageHeroBanner,
  Button,
  Input,
  StatusBadge,
  ModalWrapper,
  Pagination,
} from '@hryantra/ui'
import { useClientPagination } from '@/shared/useClientPagination'
import { api } from '@/shared/api'
import { hrmsConfirm } from '@/shared/HrmsDialogHost'
import { ComplianceProfileEditor } from '@/modules/compensation/components/ComplianceProfileEditor'
import { CountryPackManager } from '@/modules/payroll/components/CountryPackManager'
import { EmployeePayrollPanel } from '@/modules/payroll/components/EmployeePayrollPanel'
import { PayrollMasterSheet } from '@/modules/payroll/components/PayrollMasterSheet'
import { PayrollClientsManager } from '@/modules/payroll/components/PayrollClientsManager'
import {
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Play,
  FileSpreadsheet,
  Clock3,
  ShieldCheck,
  ArrowRight,
  Plus,
  RotateCcw,
  Eye,
  Wallet,
  Lock,
  Download,
  Printer,
} from 'lucide-react'

type MainTab = 'runs' | 'setup' | 'inputs' | 'governance' | 'outputs'

const MAIN_TABS: {
  key: MainTab
  label: string
  hint: string
  subs: { key: string; label: string }[]
}[] = [
  {
    key: 'runs',
    label: 'Payroll runs',
    hint: 'Monthly cycle',
    subs: [
      { key: 'register', label: 'Run register' },
      { key: 'checklist', label: 'Pre-run checklist' },
    ],
  },
  {
    key: 'setup',
    label: 'Setup',
    hint: 'Structure · country',
    subs: [
      { key: 'countries', label: 'Countries' },
      { key: 'clients', label: 'Clients' },
      { key: 'structures', label: 'Salary structures' },
      { key: 'profiles', label: 'Employee pay' },
      { key: 'ot', label: 'OT rules' },
    ],
  },
  {
    key: 'inputs',
    label: 'Pay inputs',
    hint: 'Before the run',
    subs: [
      { key: 'revisions', label: 'Revisions' },
      { key: 'investments', label: 'Investments' },
      { key: 'claims', label: 'Claims' },
      { key: 'loans', label: 'Loans' },
    ],
  },
  {
    key: 'governance',
    label: 'Governance',
    hint: 'Hold · lock',
    subs: [
      { key: 'holds', label: 'Salary holds' },
      { key: 'lock', label: 'Period lock' },
      { key: 'audit', label: 'Audit trail' },
    ],
  },
  {
    key: 'outputs',
    label: 'Outputs',
    hint: 'Files · F&F',
    subs: [
      { key: 'exports', label: 'Bank & statutory' },
      { key: 'fnf', label: 'Full & final' },
      { key: 'template', label: 'Payslip template' },
    ],
  },
]

function inr(n: number) {
  return `₹${Number(n || 0).toLocaleString('en-IN')}`
}

function fmtMoney(n: number, currency?: string | null) {
  const c = String(currency || 'INR').toUpperCase()
  if (c === 'INR') return inr(n)
  const decimals = c === 'XAF' || c === 'XOF' || c === 'JPY' ? 0 : 2
  return `${Number(n || 0).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} ${c}`
}

function runStatusTone(status: string): 'Active' | 'Pending' | 'Inactive' {
  const s = String(status || '').toUpperCase()
  if (s === 'PAID' || s === 'LOCKED') return 'Active'
  if (s === 'DRAFT' || s === 'PROCESSING') return 'Pending'
  return 'Inactive'
}

export default function PayrollPage() {
  return (
    <React.Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading payroll…</div>}>
      <PayrollPageInner />
    </React.Suspense>
  )
}

function PayrollPageInner() {
  const searchParams = useSearchParams()
  const router = useRouter()

  const initialMain = (searchParams.get('main') as MainTab) || 'runs'
  let initialSub =
    searchParams.get('sub') ||
    MAIN_TABS.find((t) => t.key === initialMain)?.subs[0]?.key ||
    'register'
  const [main, setMain] = React.useState<MainTab>(
    MAIN_TABS.some((t) => t.key === initialMain) ? initialMain : 'runs'
  )
  const [sub, setSub] = React.useState(initialSub)

  const switchMain = (key: MainTab) => {
    const tab = MAIN_TABS.find((t) => t.key === key)!
    setMain(key)
    setSub(tab.subs[0].key)
    router.replace(`/payroll?main=${key}&sub=${tab.subs[0].key}`)
  }

  const switchSub = (key: string) => {
    setSub(key)
    router.replace(`/payroll?main=${main}&sub=${key}`)
  }

  const [loading, setLoading] = React.useState(true)
  const [msg, setMsg] = React.useState<{ text: string; type: 'success' | 'error' } | null>(null)
  const [payPeriodMode, setPayPeriodMode] = React.useState<'monthly' | 'annual'>('monthly')
  const isAnnualView = payPeriodMode === 'annual'
  const payMult = isAnnualView ? 12 : 1
  const fmtPay = (n: number, currency?: string | null) =>
    fmtMoney(Number(n || 0) * payMult, currency)
  const prevAnnualViewRef = React.useRef(isAnnualView)
  React.useEffect(() => {
    if (prevAnnualViewRef.current === isAnnualView) return
    prevAnnualViewRef.current = isAnnualView
    setRevCtc((prev) => {
      const n = parseFloat(prev)
      if (!Number.isFinite(n) || n <= 0) return prev
      return String(Math.round(isAnnualView ? n * 12 : n / 12))
    })
  }, [isAnnualView])

  const initialClientParam = searchParams.get('client') || ''
  const initialPeriodParam = searchParams.get('period') || ''
  const initialRunIdParam = searchParams.get('runId') || ''
  const initialOpenSheet = searchParams.get('openSheet') === '1'
  const deepLinkOpenedRef = React.useRef(false)
  const [period, setPeriod] = React.useState(
    () => initialPeriodParam || new Date().toISOString().slice(0, 7)
  )
  const [checklist, setChecklist] = React.useState<any>(null)
  const [runs, setRuns] = React.useState<any[]>([])
  const [selectedRun, setSelectedRun] = React.useState<any>(null)
  const [revisions, setRevisions] = React.useState<any[]>([])
  const [investments, setInvestments] = React.useState<any[]>([])
  const [claims, setClaims] = React.useState<any[]>([])
  const [loans, setLoans] = React.useState<any[]>([])
  const [otConfig, setOtConfig] = React.useState<any>(null)
  const [profiles, setProfiles] = React.useState<any[]>([])
  const [employees, setEmployees] = React.useState<any[]>([])
  const [running, setRunning] = React.useState(false)

  const [revModal, setRevModal] = React.useState(false)
  const [revEmp, setRevEmp] = React.useState('')
  const [revCtc, setRevCtc] = React.useState('60000')
  const [revFrom, setRevFrom] = React.useState('2026-10-01')
  const [revArrears, setRevArrears] = React.useState('2')
  const [revReason, setRevReason] = React.useState('Mid-year revision')

  const [claimModal, setClaimModal] = React.useState(false)
  const [claimEmp, setClaimEmp] = React.useState('')
  const [claimAmt, setClaimAmt] = React.useState('2500')
  const [claimCat, setClaimCat] = React.useState('TRAVEL')
  const [claimDesc, setClaimDesc] = React.useState('')

  const [loanModal, setLoanModal] = React.useState(false)
  const [loanEmp, setLoanEmp] = React.useState('')
  const [loanPrincipal, setLoanPrincipal] = React.useState('60000')
  const [loanTenure, setLoanTenure] = React.useState('12')
  const [loanStart, setLoanStart] = React.useState('2026-01')

  const [otMult, setOtMult] = React.useState('2')
  const [holds, setHolds] = React.useState<any[]>([])
  const [locks, setLocks] = React.useState<any[]>([])
  const [audit, setAudit] = React.useState<any[]>([])
  const [fnfList, setFnfList] = React.useState<any[]>([])

  const tenantCurrency = React.useMemo(() => {
    const fromRun = selectedRun?.summary?.primaryCurrency || runs?.[0]?.summary?.primaryCurrency
    if (fromRun) return String(fromRun).toUpperCase()
    const fromComp = employees?.find((e: any) => e?.compensation?.currencyCode)?.compensation?.currencyCode
    if (fromComp) return String(fromComp).toUpperCase()
    const fromProf = profiles?.find((p: any) => p?.countryCode === 'CM' || p?.countryCode === 'TD')
    return fromProf ? 'XAF' : 'INR'
  }, [selectedRun, runs, employees, profiles])
  const [template, setTemplate] = React.useState<any>(null)
  const [exportPreview, setExportPreview] = React.useState('')
  const [bonusAmt, setBonusAmt] = React.useState('25000')
  const [unlockReason, setUnlockReason] = React.useState('')
  const [holdEmp, setHoldEmp] = React.useState('')
  const [holdReason, setHoldReason] = React.useState('Pending clearance')
  const [fnfEmp, setFnfEmp] = React.useState('')
  const [fnfAsset, setFnfAsset] = React.useState('35000')
  const [fnfElDays, setFnfElDays] = React.useState('10')
  const [bankCode, setBankCode] = React.useState('HDFC')
  const [variance, setVariance] = React.useState<any>(null)
  const [runEngineView, setRunEngineView] = React.useState<'sheet' | 'payslips' | 'statutory' | 'client' | 'checks'>('sheet')
  const [statutoryDue, setStatutoryDue] = React.useState<any[]>([])
  const [clientSheet, setClientSheet] = React.useState<any>(null)
  const [runChecks, setRunChecks] = React.useState<any>(null)

  const { pageItems: pagedRuns, paginationProps: runsPagination } = useClientPagination(runs)
  const payslipList = selectedRun?.payslips || []
  const { pageItems: pagedPayslips, paginationProps: payslipsPagination } =
    useClientPagination(payslipList)

  const downloadText = (filename: string, content: string, mime = 'text/plain') => {
    const blob = new Blob([content], { type: mime })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    URL.revokeObjectURL(url)
  }

  const openRun = async (id: string) => {
    try {
      const [res, varRes, dueRes, csRes, chkRes] = await Promise.all([
        api.payroll.getRun(id),
        api.payroll.getVariance(id).catch(() => ({ data: null })),
        api.payroll.runStatutoryDue(id).catch(() => ({ data: { rows: [] } })),
        api.payroll.runClientSheet(id).catch(() => ({ data: null })),
        api.payroll.runChecks(id).catch(() => ({ data: null })),
      ])
      setSelectedRun(res?.data || null)
      setVariance(varRes?.data || null)
      setStatutoryDue(Array.isArray(dueRes?.data?.rows) ? dueRes.data.rows : [])
      setClientSheet(csRes?.data || null)
      setRunChecks(chkRes?.data || null)
      setRunEngineView('sheet')
      if (main !== 'runs') switchMain('runs')
      else if (sub !== 'register') switchSub('register')
    } catch (err: any) {
      setMsg({ text: err?.message || 'Could not open run', type: 'error' })
    }
  }

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const [
        chk,
        runRes,
        revRes,
        invRes,
        clRes,
        loanRes,
        otRes,
        profRes,
        empRes,
        holdRes,
        lockRes,
        auditRes,
        fnfRes,
        tplRes,
      ] = await Promise.all([
        api.payroll.checklist(period).catch(() => ({ data: null })),
        api.payroll.listRuns().catch(() => ({ data: [] })),
        api.payroll.listRevisions().catch(() => ({ data: [] })),
        api.payroll.listInvestments().catch(() => ({ data: [] })),
        api.payroll.listClaims().catch(() => ({ data: [] })),
        api.payroll.listLoans().catch(() => ({ data: [] })),
        api.payroll.getOtConfig().catch(() => ({ data: null })),
        api.payroll.listProfiles().catch(() => ({ data: [] })),
        api.employees.getAll().catch(() => ({ data: [] })),
        api.payroll.listHolds(period).catch(() => ({ data: [] })),
        api.payroll.listLocks().catch(() => ({ data: [] })),
        api.payroll.listAudit(30).catch(() => ({ data: [] })),
        api.payroll.listFnf().catch(() => ({ data: [] })),
        api.payroll.getTemplate().catch(() => ({ data: null })),
      ])
      setChecklist(chk?.data || null)
      const runList = Array.isArray(runRes?.data) ? runRes.data : []
      setRuns(runList)
      setRevisions(Array.isArray(revRes?.data) ? revRes.data : [])
      setInvestments(Array.isArray(invRes?.data) ? invRes.data : [])
      setClaims(Array.isArray(clRes?.data) ? clRes.data : [])
      setLoans(Array.isArray(loanRes?.data) ? loanRes.data : [])
      setOtConfig(otRes?.data || null)
      if (otRes?.data?.rateMultiplier) setOtMult(String(otRes.data.rateMultiplier))
      setProfiles(Array.isArray(profRes?.data) ? profRes.data : [])
      setHolds(Array.isArray(holdRes?.data) ? holdRes.data : [])
      setLocks(Array.isArray(lockRes?.data) ? lockRes.data : [])
      setAudit(Array.isArray(auditRes?.data) ? auditRes.data : [])
      setFnfList(Array.isArray(fnfRes?.data) ? fnfRes.data : [])
      setTemplate(tplRes?.data || null)
      const emps = Array.isArray(empRes?.data) ? empRes.data : Array.isArray(empRes) ? empRes : []
      setEmployees(emps)
      if (!revEmp && emps[0]) setRevEmp(emps[0].id)
      if (!claimEmp && emps[0]) setClaimEmp(emps[0].id)
      if (!loanEmp && emps[1]?.id) setLoanEmp(emps[1].id)
      else if (!loanEmp && emps[0]) setLoanEmp(emps[0].id)
      if (!holdEmp && emps[1]?.id) setHoldEmp(emps[1].id)
      else if (!holdEmp && emps[0]) setHoldEmp(emps[0].id)
      if (!fnfEmp && emps[0]) setFnfEmp(emps[0].id)

      // Keep selected run in sync with register
      if (runList.length) {
        const keepId = selectedRun?.id
        const stillThere = keepId && runList.some((r: any) => r.id === keepId)
        if (stillThere) {
          const fresh = await api.payroll.getRun(keepId).catch(() => null)
          if (fresh?.data) setSelectedRun(fresh.data)
        } else if (!selectedRun) {
          const latest = runList[0]
          const detail = await api.payroll.getRun(latest.id).catch(() => null)
          if (detail?.data) setSelectedRun(detail.data)
        }
      }
    } catch (err: any) {
      setMsg({ text: err?.message || 'Failed to load payroll', type: 'error' })
    } finally {
      setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period])

  React.useEffect(() => {
    load()
  }, [load])

  React.useEffect(() => {
    if (!initialOpenSheet || deepLinkOpenedRef.current || runs.length === 0) return
    const target =
      (initialRunIdParam && runs.find((r: any) => r.id === initialRunIdParam)) ||
      (initialPeriodParam && runs.find((r: any) => r.period === initialPeriodParam)) ||
      runs[0]
    if (target?.id) {
      deepLinkOpenedRef.current = true
      void openRun(target.id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runs, initialOpenSheet, initialRunIdParam, initialPeriodParam])

  React.useEffect(() => {
    if (!msg) return
    const t = window.setTimeout(() => setMsg(null), 5000)
    return () => window.clearTimeout(t)
  }, [msg])

  const processRegularRun = async (force = false) => {
    setRunning(true)
    setMsg(null)
    try {
      const res = await api.payroll.runPayroll(period, force, {
        runType: 'REGULAR',
        code: `REG-${period}`,
      })
      const genCount = res?.data?.payslipsGenerated
      setMsg({
        text: `${force ? 'Revised' : 'Processed'} ${period}: ${res?.data?.employeeCount || 0} employees · net ${fmtMoney(res?.data?.totalNet || 0, res?.data?.summary?.primaryCurrency || tenantCurrency)}${genCount ? ` · ${genCount} payslips auto-generated` : ''}`,
        type: 'success',
      })
      await load()
      if (res?.data?.id) await openRun(res.data.id)
    } catch (err: any) {
      setMsg({ text: err?.message || 'Run failed', type: 'error' })
    } finally {
      setRunning(false)
    }
  }

  const handleForceRunWithConfirm = async () => {
    const count = checklist?.blockers ?? 0
    const ok = await hrmsConfirm(
      `Pre-run checklist has ${count} blocker${count === 1 ? '' : 's'} (missing bank details, statutory IDs, or salary structure). Run ${period} as a draft anyway? Employees without an assigned salary structure will need compensation updated before locking or paying.`,
      {
        title: 'Run Draft Payroll Anyway',
        tone: 'warning',
        confirmLabel: 'Run Draft Anyway',
      }
    )
    if (!ok) return
    await processRegularRun(true)
  }

  const currentMain = MAIN_TABS.find((t) => t.key === main)!

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-6 pb-12">
      <PageHeroBanner
        eyebrow="Payroll operations"
        title="Payroll"
        description={
          isAnnualView
            ? 'Annualized view (×12 from monthly payroll runs). Switch to Monthly for day-to-day salary calculations.'
            : 'Monthly payroll basis: set structures & countries → capture inputs → run / revise the monthly cycle → lock, export, and settle exits.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Salary calculation basis"
              className="inline-flex items-center rounded-xl border border-slate-200 bg-white/90 p-0.5 shadow-xs"
            >
              <button
                type="button"
                onClick={() => setPayPeriodMode('monthly')}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  payPeriodMode === 'monthly'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setPayPeriodMode('annual')}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  payPeriodMode === 'annual'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Annual
              </button>
            </div>
            <Button variant="outline" size="sm" onClick={() => load()} disabled={loading}>
              <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
          </div>
        }
      />

      {!loading && runs.length === 0 && profiles.length === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
          <span>No payroll cycle data yet. Add employees and salary structures, then process a run.</span>
        </div>
      )}

      {msg && (
        <div
          className={`flex items-center gap-2 rounded-xl p-3.5 text-sm ${
            msg.type === 'success'
              ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {msg.type === 'success' ? <CheckCircle2 className="size-4" /> : <AlertCircle className="size-4" />}
          <span>{msg.text}</span>
        </div>
      )}

      {/* Main tabs */}
      <div className="flex flex-wrap gap-1 rounded-2xl border border-slate-200 bg-slate-50 p-1.5">
        {MAIN_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => switchMain(t.key)}
            className={`min-w-[7.5rem] flex-1 rounded-xl px-3 py-2.5 text-left transition ${
              main === t.key ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-white'
            }`}
          >
            <span className="block text-xs font-bold">{t.label}</span>
            <span className={`block text-[10px] ${main === t.key ? 'text-white/65' : 'text-slate-400'}`}>{t.hint}</span>
          </button>
        ))}
      </div>

      {/* Sub tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {currentMain.subs.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => switchSub(s.key)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              sub === s.key ? 'bg-indigo-600 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* ── RUNS ─────────────────────────────────────────────── */}
      {main === 'runs' && sub === 'register' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <FileSpreadsheet className="size-4" /> Payroll run register
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                Same flow used in corporate payroll: draft → lock → pay. Revise re-processes the period with latest inputs.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-[11px] font-semibold uppercase text-slate-500">
                Period
                <Input value={period} onChange={(e) => setPeriod(e.target.value)} className="mt-1 h-9 w-36 text-xs" placeholder="YYYY-MM" />
              </label>
              <Button size="sm" disabled={running} onClick={() => processRegularRun(false)}>
                <Play className="size-3.5" />
                {running ? 'Processing…' : 'Process run'}
              </Button>
              {checklist && !checklist.ready && (
                <Button size="sm" variant="outline" disabled={running} onClick={handleForceRunWithConfirm}>
                  Run draft anyway ({checklist.blockers} blockers)
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={running}
                onClick={async () => {
                  setRunning(true)
                  try {
                    const res = await api.payroll.runOffcycle({
                      period,
                      runType: 'BONUS',
                      bonusAmount: parseFloat(bonusAmt) || 25000,
                    })
                    setMsg({ text: `Off-cycle ${res?.data?.code}: net ${fmtMoney(res?.data?.totalNet || 0, tenantCurrency)}`, type: 'success' })
                    await load()
                    if (res?.data?.id) await openRun(res.data.id)
                  } catch (err: any) {
                    setMsg({ text: err?.message || 'Off-cycle failed', type: 'error' })
                  } finally {
                    setRunning(false)
                  }
                }}
              >
                Off-cycle bonus
              </Button>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Period</th>
                  <th className="px-3 py-3">Run</th>
                  <th className="px-3 py-3">Type</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3 text-right">Employees</th>
                  <th className="px-3 py-3 text-right">{isAnnualView ? 'Gross (Annual)' : 'Gross (Monthly)'}</th>
                  <th className="px-3 py-3 text-right">{isAnnualView ? 'Net pay (Annual)' : 'Net pay (Monthly)'}</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {runs.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-12 text-center text-sm text-slate-500">
                      No payroll runs yet. Process a run for {period}.
                    </td>
                  </tr>
                )}
                {pagedRuns.map((r) => {
                  const active = selectedRun?.id === r.id
                  return (
                    <tr
                      key={r.id}
                      className={`border-t border-slate-100 ${active ? 'bg-indigo-50/60' : 'hover:bg-slate-50'}`}
                    >
                      <td className="px-4 py-3 font-semibold text-slate-900">{r.period}</td>
                      <td className="px-3 py-3 font-mono text-slate-700">{r.code || '—'}</td>
                      <td className="px-3 py-3">{r.runType || 'REGULAR'}</td>
                      <td className="px-3 py-3">
                        <StatusBadge status={runStatusTone(r.status)} withDot />
                        <span className="ml-1.5 text-slate-600">{r.status}</span>
                        {(r.heldEmployeeIds || []).length > 0 && (
                          <span className="ml-2 text-rose-600">{r.heldEmployeeIds.length} held</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right">{r.employeeCount || r._count?.payslips || 0}</td>
                      <td className="px-3 py-3 text-right">{fmtPay(r.totalGross, r.summary?.primaryCurrency)}</td>
                      <td className="px-3 py-3 text-right font-bold text-emerald-700">{fmtPay(r.totalNet, r.summary?.primaryCurrency)}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <Button size="sm" variant="outline" onClick={() => openRun(r.id)}>
                            <Eye className="size-3.5" />
                            Open
                          </Button>
                          {String(r.runType || 'REGULAR') === 'REGULAR' && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={running || String(r.status).toUpperCase() === 'PAID'}
                              onClick={async () => {
                                setPeriod(r.period)
                                await processRegularRun(true)
                              }}
                            >
                              <RotateCcw className="size-3.5" />
                              Revise
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <Pagination {...runsPagination} itemLabel="runs" />

          {selectedRun && (() => {
            const runCur = selectedRun.summary?.primaryCurrency || 'INR'
            const hasEngine = statutoryDue.length > 0 || Boolean(clientSheet) || (runChecks?.items?.length || 0) > 0
            return (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {selectedRun.code || selectedRun.period} · {selectedRun.runType || 'REGULAR'}
                    {runCur !== 'INR' && (
                      <span className="ml-2 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                        {runCur}
                      </span>
                    )}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Status <strong>{selectedRun.status}</strong> · {isAnnualView ? 'Annualized (×12)' : 'Monthly basis'} · Gross {fmtPay(selectedRun.totalGross, runCur)} · Deductions{' '}
                    {fmtPay(selectedRun.totalDeductions, runCur)} · Net {fmtPay(selectedRun.totalNet, runCur)}
                    {selectedRun.summary?.employerChargesTotal > 0 && (
                      <> · Employer charges {fmtPay(selectedRun.summary.employerChargesTotal, runCur)}</>
                    )}
                    {selectedRun.summary?.clientDueTotal > 0 && (
                      <> · Client due <strong>{fmtPay(selectedRun.summary.clientDueTotal, runCur)}</strong></>
                    )}
                    {variance?.flagCount != null && <> · Variance flags {variance.flagCount}</>}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {String(selectedRun.status).toUpperCase() === 'LOCKED' && (
                    <Button
                      size="sm"
                      onClick={async () => {
                        await api.payroll.markPaid(selectedRun.id)
                        setMsg({ text: 'Run marked as paid', type: 'success' })
                        await load()
                        await openRun(selectedRun.id)
                      }}
                    >
                      Mark paid
                    </Button>
                  )}
                  {String(selectedRun.runType || 'REGULAR') === 'REGULAR' &&
                    String(selectedRun.status).toUpperCase() !== 'PAID' && (
                      <Button size="sm" variant="outline" disabled={running} onClick={() => processRegularRun(true)}>
                        <RotateCcw className="size-3.5" />
                        Revise &amp; re-run
                      </Button>
                    )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const slip = (selectedRun.payslips || []).find((p: any) => !p.onHold)
                      if (!slip) return setMsg({ text: 'No payslip available', type: 'error' })
                      const base =
                        typeof window !== 'undefined' && window.location.pathname.startsWith('/hrms-app')
                          ? '/hrms-app'
                          : ''
                      window.open(`${base}/payroll/payslip/${encodeURIComponent(slip.id)}`, '_blank', 'noopener,noreferrer')
                    }}
                  >
                    Sample payslip
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-emerald-200 bg-emerald-50/60 text-emerald-800 hover:bg-emerald-50"
                    onClick={async () => {
                      try {
                        setMsg({ text: 'Preparing all payslips for printing…', type: 'success' })
                        const res = await api.payroll.combinedPayslipsHtml(selectedRun.id)
                        const html = String(res?.data?.html || '')
                        if (!html) {
                          setMsg({ text: 'No non-held payslips found in this run.', type: 'error' })
                          return
                        }
                        const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
                        const url = URL.createObjectURL(blob)
                        window.open(url, '_blank', 'noopener,noreferrer')
                        setTimeout(() => URL.revokeObjectURL(url), 60_000)
                        setMsg({ text: `${res?.data?.count ?? 0} payslip(s) ready to print / save as PDF.`, type: 'success' })
                      } catch (e: any) {
                        setMsg({ text: e?.message || 'Could not load combined payslips', type: 'error' })
                      }
                    }}
                  >
                    <Printer className="size-3.5" />
                    Print All Payslips ({(selectedRun.payslips || []).filter((s: any) => !s.onHold).length})
                  </Button>
                  <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
                    {(selectedRun.payslips || []).filter((s: any) => Boolean(s.payslipHtml)).length || selectedRun.summary?.payslipsGenerated || 0}/{(selectedRun.payslips || []).length} Payslips Ready
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setMain('outputs')
                      setSub('exports')
                      router.replace('/payroll?main=outputs&sub=exports')
                    }}
                  >
                    <Download className="size-3.5" />
                    Exports
                  </Button>
                </div>
              </div>

              {selectedRun.summary && (
                <div className="flex flex-wrap gap-2 text-[11px] font-semibold text-slate-600">
                  <span className="rounded-lg bg-slate-50 px-2 py-1">LOP {fmtPay(selectedRun.summary.lopTotal, runCur)}</span>
                  <span className="rounded-lg bg-slate-50 px-2 py-1">OT {fmtPay(selectedRun.summary.otTotal, runCur)}</span>
                  <span className="rounded-lg bg-slate-50 px-2 py-1">Claims {fmtPay(selectedRun.summary.claimsTotal, runCur)}</span>
                  <span className="rounded-lg bg-slate-50 px-2 py-1">EMI {fmtPay(selectedRun.summary.emiTotal, runCur)}</span>
                  <span className="rounded-lg bg-slate-50 px-2 py-1">Fees/PT {fmtPay(selectedRun.summary.ptTotal, runCur)}</span>
                  <span className="rounded-lg bg-slate-50 px-2 py-1">Tax {fmtPay(selectedRun.summary.tdsTotal, runCur)}</span>
                  {selectedRun.summary.employerChargesTotal > 0 && (
                    <span className="rounded-lg bg-indigo-50 px-2 py-1 text-indigo-700">
                      ER Charges {fmtPay(selectedRun.summary.employerChargesTotal, runCur)}
                    </span>
                  )}
                </div>
              )}

              {hasEngine && (
                <div className="flex flex-wrap gap-2 border-b border-slate-100 pb-2 text-xs">
                  {(
                    [
                      { k: 'sheet', label: 'Master Sheet (Full)' },
                      { k: 'payslips', label: 'Payslips (Compact)' },
                      { k: 'statutory', label: `Statutory Due (${statutoryDue.length})` },
                      { k: 'client', label: 'Client Summary' },
                      {
                        k: 'checks',
                        label: `Rule Checks (STOP ${runChecks?.stopCount || 0} · REVIEW ${runChecks?.reviewCount || 0})`,
                      },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.k}
                      type="button"
                      onClick={() => setRunEngineView(tab.k)}
                      className={`rounded-lg px-2.5 py-1 font-semibold ${
                        runEngineView === tab.k
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              )}

              {runEngineView === 'sheet' && selectedRun.masterSheet && (
                <PayrollMasterSheet
                  sheet={selectedRun.masterSheet}
                  runCode={selectedRun.code}
                  viewMode={payPeriodMode}
                  initialClientFilter={initialClientParam || undefined}
                  onOpenPayslip={(payslipId) => {
                    const base =
                      typeof window !== 'undefined' && window.location.pathname.startsWith('/hrms-app')
                        ? '/hrms-app'
                        : ''
                    window.open(`${base}/payroll/payslip/${encodeURIComponent(payslipId)}`, '_blank', 'noopener,noreferrer')
                  }}
                />
              )}

              {(runEngineView === 'payslips' || (runEngineView === 'sheet' && !selectedRun.masterSheet)) && (
                <>
                  <div className="max-h-80 overflow-auto rounded-xl border border-slate-100">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-slate-50 text-slate-500">
                        <tr>
                          <th className="px-3 py-2">Employee</th>
                          <th className="px-3 py-2">Gross</th>
                          <th className="px-3 py-2">Unpaid Days</th>
                          <th className="px-3 py-2">OT</th>
                          <th className="px-3 py-2">Fees/PT</th>
                          <th className="px-3 py-2">Tax</th>
                          <th className="px-3 py-2">Net</th>
                          <th className="px-3 py-2">Hold</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedPayslips.map((p: any) => {
                          const empMeta = selectedRun.summary?.engineByEmployee?.[p.employeeId]
                          const pCur = empMeta?.currency || runCur
                          return (
                            <tr key={p.id} className="border-t border-slate-100">
                              <td className="px-3 py-2 font-medium text-slate-800">
                                <button
                                  type="button"
                                  className="text-left hover:text-indigo-700 hover:underline"
                                  title="Open monthly payslip"
                                  onClick={() => {
                                    const base =
                                      typeof window !== 'undefined' && window.location.pathname.startsWith('/hrms-app')
                                        ? '/hrms-app'
                                        : ''
                                    window.open(`${base}/payroll/payslip/${encodeURIComponent(p.id)}`, '_blank', 'noopener,noreferrer')
                                  }}
                                >
                                  {p.employee?.firstName} {p.employee?.lastName}
                                </button>
                                {empMeta?.country && (
                                  <span className="ml-1.5 rounded bg-slate-100 px-1 text-[10px] text-slate-600">
                                    {empMeta.country}
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2">{fmtPay(p.monthlyGross, pCur)}</td>
                              <td className="px-3 py-2">
                                {p.lopDays}d / {fmtPay(p.lopDeduction, pCur)}
                              </td>
                              <td className="px-3 py-2">
                                {p.otHours}h / {fmtPay(p.otPay, pCur)}
                              </td>
                              <td className="px-3 py-2">{fmtPay(p.professionalTax, pCur)}</td>
                              <td className="px-3 py-2">{fmtPay(p.tds, pCur)}</td>
                              <td className="px-3 py-2 font-bold text-emerald-700">{fmtPay(p.netPay, pCur)}</td>
                              <td className="px-3 py-2">{p.onHold ? <span className="text-rose-600 font-semibold">ON HOLD</span> : '—'}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  {(selectedRun.payslips || []).length > 0 && (
                    <Pagination {...payslipsPagination} itemLabel="payslips" />
                  )}
                </>
              )}

              {runEngineView === 'statutory' && (
                <div className="max-h-80 overflow-auto rounded-xl border border-slate-100">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Country</th>
                        <th className="px-3 py-2">Contribution / Tax</th>
                        <th className="px-3 py-2">Authority</th>
                        <th className="px-3 py-2">Employee</th>
                        <th className="px-3 py-2">Employer</th>
                        <th className="px-3 py-2">Total Due</th>
                        <th className="px-3 py-2">Due Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {statutoryDue.map((row: any) => (
                        <tr key={`${row.country}-${row.scheme}`} className="border-t border-slate-100">
                          <td className="px-3 py-2 font-semibold">{row.country}</td>
                          <td className="px-3 py-2">{row.nameEn} <span className="text-slate-400">/ {row.nameFr}</span></td>
                          <td className="px-3 py-2">{row.authority}</td>
                          <td className="px-3 py-2">{fmtPay(row.employeeShare, runCur)}</td>
                          <td className="px-3 py-2">{fmtPay(row.employerShare, runCur)}</td>
                          <td className="px-3 py-2 font-bold">{fmtPay(row.totalToPay, runCur)}</td>
                          <td className="px-3 py-2">{row.dueDate}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {runEngineView === 'client' && clientSheet && (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-3 text-xs text-slate-600">
                    <span>Staff paid: <strong>{clientSheet.staffPaid}</strong></span>
                    <span>Net salaries: <strong>{fmtPay(clientSheet.netSalaries, clientSheet.currency)}</strong></span>
                    <span>ER charges/taxes/ins: <strong>{fmtPay(clientSheet.employerChargesTaxesInsurance, clientSheet.currency)}</strong></span>
                    <span>Margin &amp; VAT: <strong>{fmtPay(clientSheet.marginAndVat, clientSheet.currency)}</strong></span>
                    <span>To pay by client: <strong className="text-emerald-700">{fmtPay(clientSheet.clientDue, clientSheet.currency)}</strong></span>
                  </div>
                  <div className="max-h-72 overflow-auto rounded-xl border border-slate-100">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-slate-50 text-slate-500">
                        <tr>
                          <th className="px-3 py-2">Emp</th>
                          <th className="px-3 py-2">Paid Days</th>
                          <th className="px-3 py-2">Gross</th>
                          <th className="px-3 py-2">EE Ded</th>
                          <th className="px-3 py-2">Net</th>
                          <th className="px-3 py-2">ER Charges</th>
                          <th className="px-3 py-2">Margin+VAT</th>
                          <th className="px-3 py-2">Client Due</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(clientSheet.rows || []).map((r: any) => (
                          <tr key={r.emp} className="border-t border-slate-100">
                            <td className="px-3 py-2 font-medium">{r.name}</td>
                            <td className="px-3 py-2">{r.paidDays}</td>
                            <td className="px-3 py-2">{fmtPay(r.grossPay, clientSheet.currency)}</td>
                            <td className="px-3 py-2">{fmtPay(r.eeDeductions, clientSheet.currency)}</td>
                            <td className="px-3 py-2">{fmtPay(r.netSalary, clientSheet.currency)}</td>
                            <td className="px-3 py-2">{fmtPay(r.erCharges + r.flatSocial + r.flatTax + r.insurance, clientSheet.currency)}</td>
                            <td className="px-3 py-2">{fmtPay(r.margin + r.vat, clientSheet.currency)}</td>
                            <td className="px-3 py-2 font-bold text-emerald-700">{fmtPay(r.clientDue, clientSheet.currency)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {runEngineView === 'checks' && runChecks && (
                <div className="max-h-72 overflow-auto rounded-xl border border-slate-100">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Result</th>
                        <th className="px-3 py-2">Check</th>
                        <th className="px-3 py-2">Cases</th>
                        <th className="px-3 py-2">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(runChecks.items || []).map((c: any) => (
                        <tr key={c.code} className="border-t border-slate-100">
                          <td className="px-3 py-2">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                c.result === 'STOP'
                                  ? 'bg-rose-100 text-rose-700'
                                  : c.result === 'REVIEW'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-emerald-50 text-emerald-700'
                              }`}
                            >
                              {c.result}
                            </span>
                          </td>
                          <td className="px-3 py-2 font-medium text-slate-800">{c.check}</td>
                          <td className="px-3 py-2">{c.casesFound}</td>
                          <td className="px-3 py-2 text-slate-500">{c.action}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            )
          })()}
        </div>
      )}

      {main === 'runs' && sub === 'checklist' && (
        <div className="max-w-3xl space-y-4 rounded-2xl border border-slate-200 bg-white p-4">
          <h3 className="flex items-center gap-2 text-sm font-bold">
            <ShieldCheck className="size-4" /> Pre-run checklist
          </h3>
          <p className="text-xs text-slate-500">
            Validates country documents, salary structures, joiners/exits, and attendance before you process the register.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Input value={period} onChange={(e) => setPeriod(e.target.value)} className="h-9 max-w-[10rem] text-xs" />
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                const res = await api.payroll.checklist(period)
                setChecklist(res?.data || null)
              }}
            >
              Re-check
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setMain('setup')
                setSub('profiles')
                router.replace('/payroll?main=setup&sub=profiles')
              }}
            >
              Fix employee pay
            </Button>
            <Button size="sm" disabled={running || (checklist && !checklist.ready)} onClick={() => processRegularRun(false)}>
              <Play className="size-3.5" />
              Process if ready
            </Button>
            {checklist && !checklist.ready && (
              <Button size="sm" variant="outline" disabled={running} onClick={handleForceRunWithConfirm}>
                Run draft anyway
              </Button>
            )}
          </div>
          {checklist ? (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2 text-xs">
                <StatusBadge status={checklist.ready ? 'Active' : 'Pending'} withDot />
                <span className="rounded-lg bg-rose-50 px-2 py-1 font-semibold text-rose-700">{checklist.blockers} blockers</span>
                <span className="rounded-lg bg-amber-50 px-2 py-1 font-semibold text-amber-700">{checklist.warnings} warnings</span>
              </div>
              <ul className="max-h-72 space-y-1 overflow-auto text-xs text-slate-600">
                {(checklist.flags || []).map((f: any, i: number) => (
                  <li key={`${f.employeeId}-${i}`} className="rounded-lg border border-slate-100 px-2 py-1.5">
                    <span className={`font-bold ${f.severity === 'BLOCKER' ? 'text-rose-600' : 'text-amber-600'}`}>
                      {f.severity}
                    </span>{' '}
                    {f.code} {f.name} — {f.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <Empty hint="Run checklist for the selected period" />
          )}
        </div>
      )}

      {/* ── SETUP ────────────────────────────────────────────── */}
      {main === 'setup' && sub === 'countries' && <CountryPackManager />}

      {main === 'setup' && sub === 'clients' && <PayrollClientsManager />}

      {main === 'setup' && sub === 'structures' && <ComplianceProfileEditor />}

      {main === 'setup' && sub === 'profiles' && <EmployeePayrollPanel viewMode={payPeriodMode} />}

      {main === 'setup' && sub === 'ot' && (
        <div className="max-w-lg space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
          <h3 className="flex items-center gap-2 text-sm font-bold">
            <Clock3 className="size-4" /> Overtime pay rules
          </h3>
          <p className="text-xs text-slate-500">
            Hours come from Attendance. Pay = hours × (monthly gross ÷ working days ÷ hours/day) × multiplier.
          </p>
          <label className="block text-xs font-semibold text-slate-600">
            Rate multiplier
            <Input className="mt-1" value={otMult} onChange={(e) => setOtMult(e.target.value)} />
          </label>
          <p className="text-xs text-slate-500">
            Current: {otConfig?.rateMultiplier ?? '—'}x · {otConfig?.workingDays ?? 26} days · {otConfig?.hoursPerDay ?? 8}h/day
          </p>
          <Button
            size="sm"
            onClick={async () => {
              await api.payroll.upsertOtConfig({ rateMultiplier: parseFloat(otMult) || 2 })
              setMsg({ text: 'OT rules saved', type: 'success' })
              load()
            }}
          >
            Save OT rules
          </Button>
          <Link href="/attendance" className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700">
            Open Attendance <ArrowRight className="size-3" />
          </Link>
        </div>
      )}

      {/* ── INPUTS ───────────────────────────────────────────── */}
      {main === 'inputs' && sub === 'revisions' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm text-slate-600">
              Effective-dated {isAnnualView ? 'annual' : 'monthly'} salary revisions. Arrears feed the next monthly payroll run.
            </p>
            <Button size="sm" onClick={() => setRevModal(true)}>
              <Plus className="size-3.5" /> New revision
            </Button>
          </div>
          {revisions.map((r) => (
            <div key={r.id} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-slate-900">
                    {r.employee?.firstName} {r.employee?.lastName}
                  </p>
                  <p className="text-xs text-slate-500">
                    {isAnnualView
                      ? `${fmtMoney(r.previousCtc, tenantCurrency)} → ${fmtMoney(r.newCtc, tenantCurrency)} / yr`
                      : `${fmtMoney((r.previousCtc || 0) / 12, tenantCurrency)} → ${fmtMoney((r.newCtc || 0) / 12, tenantCurrency)} / mo`}{' '}
                    · from {String(r.effectiveFrom).slice(0, 10)} · {r.arrearsMonths} mo arrears
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-bold text-indigo-700">{fmtMoney(r.arrearsAmount, tenantCurrency)}</p>
                  <p className="text-[11px] text-slate-400">diff/mo {fmtMoney(r.monthlyDiff, tenantCurrency)}</p>
                </div>
              </div>
            </div>
          ))}
          {revisions.length === 0 && <Empty hint="No revisions yet" />}
        </div>
      )}

      {main === 'inputs' && sub === 'investments' && (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">Verified declarations reduce monthly TDS in the payroll run.</p>
          {investments.map((inv) => (
            <div key={inv.id} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-bold">
                    {inv.employee?.firstName} {inv.employee?.lastName} · {inv.financialYear}
                  </p>
                  <p className="text-xs text-slate-500">
                    Relief {fmtMoney(inv.tdsReliefAnnual, tenantCurrency)} · status {inv.status}
                  </p>
                </div>
                {inv.status === 'SUBMITTED' && (
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        await api.payroll.verifyInvestment(inv.id, true, 'Verified')
                        setMsg({ text: 'Investment verified — feeds TDS', type: 'success' })
                        load()
                      }}
                    >
                      Verify
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        await api.payroll.verifyInvestment(inv.id, false, 'Incomplete proofs')
                        load()
                      }}
                    >
                      Reject
                    </Button>
                  </div>
                )}
              </div>
            </div>
          ))}
          {investments.length === 0 && <Empty hint="No declarations yet" />}
        </div>
      )}

      {main === 'inputs' && sub === 'claims' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm text-slate-600">Approved claims become earnings on the next payroll run.</p>
            <Button size="sm" onClick={() => setClaimModal(true)}>
              <Plus className="size-3.5" /> New claim
            </Button>
          </div>
          {claims.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
              <div>
                <p className="font-bold">
                  {c.employee?.firstName} {c.employee?.lastName} · {c.category}
                </p>
                <p className="text-xs text-slate-500">
                  {fmtMoney(c.amount, tenantCurrency)} · {c.status}
                </p>
              </div>
              {c.status === 'PENDING' && (
                <div className="flex gap-2">
                  <Button size="sm" onClick={async () => { await api.payroll.decideClaim(c.id, true); load() }}>
                    Approve
                  </Button>
                  <Button size="sm" variant="outline" onClick={async () => { await api.payroll.decideClaim(c.id, false); load() }}>
                    Reject
                  </Button>
                </div>
              )}
            </div>
          ))}
          {claims.length === 0 && <Empty hint="No expense claims" />}
        </div>
      )}

      {main === 'inputs' && sub === 'loans' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm text-slate-600">EMI auto-deducts each run until balance hits zero.</p>
            <Button size="sm" onClick={() => setLoanModal(true)}>
              <Plus className="size-3.5" /> New loan
            </Button>
          </div>
          {loans.map((l) => (
            <div key={l.id} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
              <p className="font-bold">
                {l.employee?.firstName} {l.employee?.lastName} · {l.loanType}
              </p>
              <p className="text-xs text-slate-500">
                Principal {fmtMoney(l.principal, tenantCurrency)} · EMI {fmtMoney(l.emiAmount, tenantCurrency)} · paid {l.emisPaid}/{l.tenureMonths} · balance{' '}
                {fmtMoney(l.remainingBalance, tenantCurrency)} · {l.status}
              </p>
            </div>
          ))}
          {loans.length === 0 && <Empty hint="No loans / advances" />}
        </div>
      )}

      {/* ── GOVERNANCE ───────────────────────────────────────── */}
      {main === 'governance' && sub === 'holds' && (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">Held employees stay on the payslip but are excluded from the bank file.</p>
          <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-3">
            <select className="rounded-xl border border-slate-300 px-3 py-2 text-sm" value={holdEmp} onChange={(e) => setHoldEmp(e.target.value)}>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.firstName} {e.lastName}
                </option>
              ))}
            </select>
            <Input value={holdReason} onChange={(e) => setHoldReason(e.target.value)} placeholder="Reason" className="max-w-xs" />
            <Button
              size="sm"
              onClick={async () => {
                await api.payroll.createHold({ employeeId: holdEmp, period, reason: holdReason })
                setMsg({ text: 'Hold placed for ' + period, type: 'success' })
                load()
              }}
            >
              Place hold
            </Button>
          </div>
          {holds.map((h) => (
            <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
              <div>
                <p className="font-bold">
                  {h.employee?.firstName} {h.employee?.lastName} · {h.period}
                </p>
                <p className="text-xs text-slate-500">
                  {h.reason} · {h.status}
                </p>
              </div>
              {h.status === 'ACTIVE' && (
                <Button size="sm" variant="outline" onClick={async () => { await api.payroll.releaseHold(h.id); load() }}>
                  Release
                </Button>
              )}
            </div>
          ))}
          {holds.length === 0 && <Empty hint="No holds this period" />}
        </div>
      )}

      {main === 'governance' && sub === 'lock' && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">Locked period blocks attendance punch and leave apply. Unlock requires a reason (audited).</p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={async () => {
                await api.payroll.lockPeriod(period)
                setMsg({ text: `Locked ${period}`, type: 'success' })
                load()
              }}
            >
              <Lock className="size-3.5" />
              Lock {period}
            </Button>
            <Input value={unlockReason} onChange={(e) => setUnlockReason(e.target.value)} placeholder="Unlock reason" className="max-w-sm" />
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                await api.payroll.unlockPeriod(period, unlockReason)
                setMsg({ text: `Unlocked ${period}`, type: 'success' })
                load()
              }}
            >
              Unlock
            </Button>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <h4 className="text-xs font-bold uppercase text-slate-500">Locks</h4>
            {locks.map((l) => (
              <p key={l.id} className="mt-2 text-sm">
                {l.period} · <strong>{l.status}</strong>
                {l.unlockReason ? ` · ${l.unlockReason}` : ''}
              </p>
            ))}
            {locks.length === 0 && <p className="mt-2 text-xs text-slate-400">None</p>}
          </div>
        </div>
      )}

      {main === 'governance' && sub === 'audit' && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h4 className="text-xs font-bold uppercase text-slate-500">Audit trail</h4>
          <ul className="mt-2 max-h-96 space-y-1 overflow-auto text-xs text-slate-600">
            {audit.map((a) => (
              <li key={a.id} className="rounded border border-slate-100 px-2 py-1.5">
                {String(a.createdAt).slice(0, 19)} · {a.action} · {a.period || '—'}
              </li>
            ))}
          </ul>
          {audit.length === 0 && <Empty hint="No audit entries" />}
        </div>
      )}

      {/* ── OUTPUTS ──────────────────────────────────────────── */}
      {main === 'outputs' && sub === 'exports' && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Exports use the selected run from the register (or the latest). Held employees are excluded from bank files.
          </p>
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap gap-2 items-center">
              <Wallet className="size-4 text-slate-500" />
              <select className="rounded-xl border px-3 py-2 text-sm" value={bankCode} onChange={(e) => setBankCode(e.target.value)}>
                {['HDFC', 'ICICI', 'SBI', 'AXIS'].map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
              {(
                [
                  ['Bank file', async (id: string) => api.payroll.exportBank(id, bankCode)],
                  ['PF ECR', async (id: string) => api.payroll.exportPf(id)],
                  ['ESIC', async (id: string) => api.payroll.exportEsic(id)],
                  ['Tally XML', async (id: string) => api.payroll.exportTally(id)],
                ] as const
              ).map(([label, fn]) => (
                <Button
                  key={label}
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    const id = selectedRun?.id || runs[0]?.id
                    if (!id) return setMsg({ text: 'No run available — open Run register first', type: 'error' })
                    const res = await fn(id)
                    downloadText(res?.data?.filename || `${label}.txt`, res?.data?.content || '', res?.data?.mime)
                    setExportPreview((res?.data?.content || '').slice(0, 600))
                    setMsg({
                      text: `${label} downloaded${res?.data?.heldExcluded != null ? ` · held excluded ${res.data.heldExcluded}` : ''}`,
                      type: 'success',
                    })
                  }}
                >
                  {label}
                </Button>
              ))}
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  const res = await api.payroll.yearEndForms('FY2026-27')
                  setExportPreview(JSON.stringify(res?.data?.form16?.slice(0, 2) || {}, null, 2))
                  setMsg({ text: `Form 16/24Q/12BA for ${res?.data?.employeeCount || 0} employees`, type: 'success' })
                }}
              >
                Form 16 / 24Q / 12BA
              </Button>
            </div>
            {exportPreview && (
              <pre className="max-h-48 overflow-auto rounded-lg bg-slate-900 p-3 text-[11px] text-emerald-200">{exportPreview}</pre>
            )}
          </div>
        </div>
      )}

      {main === 'outputs' && sub === 'fnf' && (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">Gratuity / EL encashment / asset recovery in one F&amp;F statement (formula follows country pack).</p>
          <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-3">
            <select className="rounded-xl border px-3 py-2 text-sm" value={fnfEmp} onChange={(e) => setFnfEmp(e.target.value)}>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.firstName} {e.lastName}
                </option>
              ))}
            </select>
            <Input value={fnfElDays} onChange={(e) => setFnfElDays(e.target.value)} placeholder="EL days" className="w-24" />
            <Input value={fnfAsset} onChange={(e) => setFnfAsset(e.target.value)} placeholder="Asset recovery" className="w-36" />
            <Button
              size="sm"
              onClick={async () => {
                const emp = employees.find((e) => e.id === fnfEmp)
                const join = emp?.joiningDate ? new Date(emp.joiningDate) : new Date('2019-01-01')
                const lwd = new Date(join)
                lwd.setFullYear(lwd.getFullYear() + 5)
                lwd.setMonth(lwd.getMonth() + 3)
                const res = await api.payroll.createFnf({
                  employeeId: fnfEmp,
                  lastWorkingDay: lwd.toISOString().slice(0, 10),
                  leaveEncashDays: parseInt(fnfElDays, 10) || 10,
                  assetRecovery: parseFloat(fnfAsset) || 0,
                  pendingSalary: 25000,
                  notes: 'Exit — EL encash + asset recovery',
                })
                setMsg({
                  text: `F&F draft · gratuity ${fmtMoney(res?.data?.gratuityAmount || 0, tenantCurrency)} · net ${fmtMoney(res?.data?.netPayable || 0, tenantCurrency)}`,
                  type: 'success',
                })
                load()
              }}
            >
              Create F&amp;F
            </Button>
          </div>
          {fnfList.map((f) => (
            <div key={f.id} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-bold">
                    {f.employee?.firstName} {f.employee?.lastName} · {f.status}
                  </p>
                  <p className="text-xs text-slate-500">
                    {f.yearsOfService}y · EL {f.leaveEncashDays}d {fmtMoney(f.leaveEncashment, tenantCurrency)} · gratuity {fmtMoney(f.gratuityAmount, tenantCurrency)} · net{' '}
                    {fmtMoney(f.netPayable, tenantCurrency)}
                  </p>
                </div>
                {f.status === 'DRAFT' && (
                  <Button size="sm" variant="outline" onClick={async () => { await api.payroll.approveFnf(f.id); load() }}>
                    Approve
                  </Button>
                )}
              </div>
            </div>
          ))}
          {fnfList.length === 0 && <Empty hint="No F&F settlements yet" />}
        </div>
      )}

      {main === 'outputs' && sub === 'template' && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <h4 className="text-sm font-bold">Payslip template</h4>
          <p className="text-xs text-slate-500">
            Current: {template?.name || '—'} · layout {template?.layout || 'STANDARD'} · {template?.companyName || ''}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                await api.payroll.upsertTemplate({
                  layout: 'DETAILED',
                  companyName: 'Hryantra Demo Pvt Ltd',
                  showOt: true,
                  showClaims: true,
                  footerNote: 'Password = PAN + DOB',
                })
                setMsg({ text: 'Template updated to DETAILED', type: 'success' })
                load()
              }}
            >
              Set DETAILED
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                await api.payroll.upsertTemplate({ layout: 'COMPACT' })
                setMsg({ text: 'Template updated to COMPACT', type: 'success' })
                load()
              }}
            >
              Set COMPACT
            </Button>
          </div>
        </div>
      )}

      {/* Modals */}
      <ModalWrapper open={revModal} onClose={() => setRevModal(false)} title="Salary revision + arrears">
        <div className="space-y-3 p-1">
          <select className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" value={revEmp} onChange={(e) => setRevEmp(e.target.value)}>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.firstName} {e.lastName}
              </option>
            ))}
          </select>
          <Input
            value={revCtc}
            onChange={(e) => setRevCtc(e.target.value)}
            placeholder={isAnnualView ? 'New annual salary' : 'New monthly salary'}
          />
          <p className="text-[11px] text-slate-500">
            {isAnnualView
              ? `Monthly equivalent: ${fmtMoney((parseFloat(revCtc) || 0) / 12, tenantCurrency)} / mo`
              : `Annual equivalent: ${fmtMoney((parseFloat(revCtc) || 0) * 12, tenantCurrency)} / yr`}
          </p>
          <Input type="date" value={revFrom} onChange={(e) => setRevFrom(e.target.value)} />
          <Input value={revArrears} onChange={(e) => setRevArrears(e.target.value)} placeholder="Arrears months" />
          <Input value={revReason} onChange={(e) => setRevReason(e.target.value)} placeholder="Reason" />
          <Button
            onClick={async () => {
              const rawVal = parseFloat(revCtc) || 0
              const newAnnualVal = isAnnualView ? rawVal : rawVal * 12
              await api.payroll.createRevision({
                employeeId: revEmp,
                newCtc: newAnnualVal,
                effectiveFrom: revFrom,
                arrearsMonths: parseInt(revArrears, 10) || 0,
                reason: revReason,
              })
              setRevModal(false)
              setMsg({ text: 'Revision applied with arrears', type: 'success' })
              load()
            }}
          >
            Apply revision
          </Button>
        </div>
      </ModalWrapper>

      <ModalWrapper open={claimModal} onClose={() => setClaimModal(false)} title="Expense claim">
        <div className="space-y-3 p-1">
          <select className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" value={claimEmp} onChange={(e) => setClaimEmp(e.target.value)}>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.firstName} {e.lastName}
              </option>
            ))}
          </select>
          <select className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" value={claimCat} onChange={(e) => setClaimCat(e.target.value)}>
            {['TRAVEL', 'MEDICAL', 'INTERNET', 'FOOD', 'OTHER'].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <Input value={claimAmt} onChange={(e) => setClaimAmt(e.target.value)} placeholder="Amount" />
          <Input value={claimDesc} onChange={(e) => setClaimDesc(e.target.value)} placeholder="Description" />
          <Button
            onClick={async () => {
              await api.payroll.createClaim({
                employeeId: claimEmp,
                category: claimCat,
                amount: parseFloat(claimAmt),
                description: claimDesc,
                receiptUrl: '',
              })
              setClaimModal(false)
              load()
            }}
          >
            Submit claim
          </Button>
        </div>
      </ModalWrapper>

      <ModalWrapper open={loanModal} onClose={() => setLoanModal(false)} title="Loan / salary advance">
        <div className="space-y-3 p-1">
          <select className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" value={loanEmp} onChange={(e) => setLoanEmp(e.target.value)}>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.firstName} {e.lastName}
              </option>
            ))}
          </select>
          <Input value={loanPrincipal} onChange={(e) => setLoanPrincipal(e.target.value)} placeholder="Principal" />
          <Input value={loanTenure} onChange={(e) => setLoanTenure(e.target.value)} placeholder="Tenure months" />
          <Input value={loanStart} onChange={(e) => setLoanStart(e.target.value)} placeholder="Start YYYY-MM" />
          <Button
            onClick={async () => {
              await api.payroll.createLoan({
                employeeId: loanEmp,
                principal: parseFloat(loanPrincipal),
                tenureMonths: parseInt(loanTenure, 10) || 12,
                startMonth: loanStart,
              })
              setLoanModal(false)
              load()
            }}
          >
            Create loan
          </Button>
        </div>
      </ModalWrapper>
    </div>
  )
}

function Empty({ hint }: { hint: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-sm text-slate-500">{hint}</div>
  )
}
