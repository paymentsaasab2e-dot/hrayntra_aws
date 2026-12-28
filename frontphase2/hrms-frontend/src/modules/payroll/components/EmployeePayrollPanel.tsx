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
  if (c === 'INR') return `₹${v.toLocaleString('en-IN')}`
  const decimals = c === 'XAF' || c === 'XOF' || c === 'JPY' ? 0 : 2
  return `${v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })} ${c}`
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

export function EmployeePayrollPanel() {
  const [rows, setRows] = React.useState<any[]>([])
  const [structures, setStructures] = React.useState<any[]>([])
  const [loading, setLoading] = React.useState(true)
  const [selectedId, setSelectedId] = React.useState('')
  const [dossier, setDossier] = React.useState<any>(null)
  const [detailLoading, setDetailLoading] = React.useState(false)
  const [msg, setMsg] = React.useState('')
  const [search, setSearch] = React.useState('')

  const [structureId, setStructureId] = React.useState('')
  const [ctc, setCtc] = React.useState('600000')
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
      setCtc(
        String(
          aType === 'MONTHLY_GROSS' || aType === 'MONTHLY_CTC'
            ? d?.structure?.anchorValue || 200000
            : d?.structure?.annualCtc || d?.structure?.anchorValue || 600000
        )
      )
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
      const anchorType = structure?.anchorType || 'ANNUAL_CTC'
      const structureCountry = inferCountryCodeFromName(structure?.country)
      const resolvedCountry = structureCountry || countryCode || 'IN'
      await api.compensation.updateEmployee(selectedId, {
        complianceProfileId: structureId,
        anchorType,
        anchorValue: parseFloat(ctc) || (anchorType === 'MONTHLY_GROSS' || anchorType === 'MONTHLY_CTC' ? 200000 : 600000),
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
                    YTD net <strong>{inr(d.ytd.net, currency)}</strong> · gross {inr(d.ytd.gross, currency)}
                  </p>
                </div>
              </div>
            </div>

            {/* Assign structure */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
              <h4 className="text-sm font-bold text-slate-900">Assign salary structure</h4>
              <div className="grid gap-3 md:grid-cols-4">
                <label className="text-xs font-semibold text-slate-600 md:col-span-2">
                  Structure
                  <Select
                    className="mt-1"
                    value={structureId}
                    onChange={(e) => {
                      const nextId = e.target.value
                      setStructureId(nextId)
                      const picked = structures.find((s) => s.id === nextId)
                      const inferred = inferCountryCodeFromName(picked?.country)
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
                {(() => {
                  const picked = structures.find((s) => s.id === structureId)
                  const aType = picked?.anchorType || 'ANNUAL_CTC'
                  const label =
                    aType === 'MONTHLY_GROSS'
                      ? `Monthly gross (${picked?.currencyCode || currency})`
                      : aType === 'MONTHLY_CTC'
                        ? `Monthly CTC (${picked?.currencyCode || currency})`
                        : `Annual CTC (${picked?.currencyCode || currency})`
                  return (
                    <label className="text-xs font-semibold text-slate-600">
                      {label}
                      <Input className="mt-1" value={ctc} onChange={(e) => setCtc(e.target.value)} />
                    </label>
                  )
                })()}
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
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button size="sm" onClick={assignStructure} disabled={saving || !structureId}>
                  <Save className="size-3.5" />
                  {saving ? 'Saving…' : 'Save assignment'}
                </Button>
                {d.structure ? (
                  <p className="text-xs text-slate-600">
                    Current: <strong>{d.structure.structureName}</strong> ·{' '}
                    {d.structure.anchorType === 'MONTHLY_GROSS'
                      ? `${inr(d.structure.anchorValue || d.structure.monthlyGross, currency)} / month gross`
                      : d.structure.anchorType === 'MONTHLY_CTC'
                        ? `${inr(d.structure.anchorValue, currency)} / month CTC`
                        : `${inr(d.structure.annualCtc, currency)} CTC · monthly gross ~${inr(d.structure.monthlyGross, currency)}`}
                  </p>
                ) : (
                  <p className="text-xs text-amber-700">No structure assigned yet</p>
                )}
              </div>
            </div>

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
                    ? `Gross Δ ${cmp.gross.delta != null ? inr(cmp.gross.delta, currency) : '—'} · LOP ${cmp.lopDays.current}d`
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
                <Wallet className="size-4" /> Payslip register
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Period</th>
                    <th className="px-3 py-2">Run</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Gross</th>
                    <th className="px-3 py-2 text-right">Net</th>
                    <th className="px-3 py-2 text-right">LOP / OT</th>
                  </tr>
                </thead>
                <tbody>
                  {(d.payslips || []).length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No payslips for this employee
                      </td>
                    </tr>
                  )}
                  {(d.payslips || []).map((p: any) => (
                    <tr key={p.id} className="border-t border-slate-100">
                      <td className="px-4 py-2 font-semibold">{p.period}</td>
                      <td className="px-3 py-2">
                        {p.runCode || '—'} · {p.runType || 'REGULAR'}
                      </td>
                      <td className="px-3 py-2">
                        <StatusBadge status={statusTone(p.runStatus)} withDot />
                        <span className="ml-1">{p.runStatus}</span>
                        {p.onHold ? <span className="ml-1 text-rose-600 font-semibold">HOLD</span> : null}
                      </td>
                      <td className="px-3 py-2 text-right">{inr(p.monthlyGross, currency)}</td>
                      <td className="px-3 py-2 text-right font-bold text-emerald-700">{inr(p.netPay, currency)}</td>
                      <td className="px-3 py-2 text-right text-slate-500">
                        {p.lopDays}d / {p.otHours}h
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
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
              <th className="px-3 py-3 text-right">CTC</th>
              <th className="px-3 py-3">Latest period</th>
              <th className="px-3 py-3 text-right">Latest net</th>
              <th className="px-3 py-3">Status</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                  Loading…
                </td>
              </tr>
            )}
            {!loading && filtered.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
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
                  <td className="px-3 py-3 text-right font-mono">
                    {r.annualCtc != null ? inr(r.annualCtc, r.currencyCode) : '—'}
                  </td>
                  <td className="px-3 py-3">{r.latestPeriod || '—'}</td>
                  <td className="px-3 py-3 text-right font-semibold text-emerald-700">
                    {r.latestNet != null ? inr(r.latestNet, r.currencyCode) : '—'}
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
