"use client"

import * as React from 'react'
import { Button } from '@hryantra/ui'
import {
  AlertCircle,
  CheckCircle2,
  Link2,
  RefreshCw,
  Search,
  Sparkles,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import { api } from '@/shared/api'
import { notifyDataChanged } from '@/shared/events'

type SyncSourceType = 'PHASE1' | 'PLACEMENT' | 'SELECTED_CANDIDATE' | 'TEAM_USER'

interface SyncCandidateItem {
  sourceKey: string
  sourceType: SyncSourceType
  sourceLabel: string
  name: string
  email: string
  phone?: string | null
  designation: string
  department: string
  clientName?: string | null
  joiningDate: string
  salaryOffered: number
  currencyCode: string
  statusLabel: string
  alreadySynced: boolean
  existingEmployeeCode?: string | null
  hasPayrollProfile: boolean
  hasCompensation: boolean
}

const SOURCE_BADGE: Record<SyncSourceType, { label: string; cls: string }> = {
  PHASE1: { label: 'Phase 1', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  PLACEMENT: { label: 'Placement', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  SELECTED_CANDIDATE: { label: 'Selected', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  TEAM_USER: { label: 'Team Member', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
}

interface Phase1SyncModalProps {
  open: boolean
  onClose: () => void
  onSynced?: () => void
}

export function Phase1SyncModal({ open, onClose, onSynced }: Phase1SyncModalProps) {
  const [loading, setLoading] = React.useState(false)
  const [syncing, setSyncing] = React.useState(false)
  const [error, setError] = React.useState('')
  const [resultMsg, setResultMsg] = React.useState('')
  const [items, setItems] = React.useState<SyncCandidateItem[]>([])
  const [summary, setSummary] = React.useState<any>(null)
  const [defaults, setDefaults] = React.useState({ countryCode: 'CM', currencyCode: 'XAF' })
  const [filterType, setFilterType] = React.useState<'ALL' | SyncSourceType>('ALL')
  const [search, setSearch] = React.useState('')
  const [selected, setSelected] = React.useState<Set<string>>(new Set())
  const [backfillPayroll, setBackfillPayroll] = React.useState(true)

  const loadSources = React.useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await api.employees.getSyncSources()
      const data = res?.data || res
      const list: SyncCandidateItem[] = Array.isArray(data?.items) ? data.items : []
      setItems(list)
      setSummary(data?.summary || null)
      setDefaults({
        countryCode: data?.defaultCountryCode || 'CM',
        currencyCode: data?.defaultCurrencyCode || 'XAF',
      })
      // Auto-select every person not yet fully synced to EMS + Payroll
      setSelected(
        new Set(
          list
            .filter((i) => !i.alreadySynced || !i.hasPayrollProfile)
            .map((i) => i.sourceKey)
        )
      )
    } catch (e: any) {
      setError(e?.message || 'Could not load Phase 1 / Recruitment records.')
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    if (!open) return
    setResultMsg('')
    void loadSources()
  }, [open, loadSources])

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return items.filter((item) => {
      if (filterType !== 'ALL' && item.sourceType !== filterType) return false
      if (!q) return true
      return (
        item.name.toLowerCase().includes(q) ||
        item.email.toLowerCase().includes(q) ||
        item.designation.toLowerCase().includes(q) ||
        (item.clientName || '').toLowerCase().includes(q)
      )
    })
  }, [items, filterType, search])

  const toggleItem = (key: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const toggleAllVisible = () => {
    const visibleKeys = filtered.map((i) => i.sourceKey)
    const allSelected = visibleKeys.length > 0 && visibleKeys.every((k) => selected.has(k))
    setSelected((prev) => {
      const next = new Set(prev)
      for (const k of visibleKeys) {
        if (allSelected) next.delete(k)
        else next.add(k)
      }
      return next
    })
  }

  const handleSync = async () => {
    setSyncing(true)
    setError('')
    setResultMsg('')
    try {
      const res = await api.employees.syncFromPhase1({
        sourceKeys: Array.from(selected),
        backfillPayrollProfiles: backfillPayroll,
        updateExisting: false,
      })
      const d = res?.data || {}
      setResultMsg(
        `Synced successfully — ${d.created ?? 0} created, ${d.linked ?? 0} linked, ${d.payrollCreated ?? 0} payroll profile(s) connected${
          d.compensationsCreated ? `, ${d.compensationsCreated} salary structure(s) initialized` : ''
        }.`
      )
      notifyDataChanged('employees', { action: 'PHASE1_SYNC' })
      onSynced?.()
      await loadSources()
    } catch (e: any) {
      setError(e?.message || 'Sync failed.')
    } finally {
      setSyncing(false)
    }
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[230] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]">
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-indigo-50/80 via-white to-emerald-50/60 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
              <Link2 className="size-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Connect Phase 1 ↔ EMS ↔ Payroll
              </h3>
              <p className="text-xs text-slate-500">
                One shared employee record across Phase 1, Recruitment Placements, EMS, and Payroll — zero duplicates.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="size-5" />
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 gap-3 border-b border-slate-100 bg-slate-50/70 px-6 py-3.5 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Ready to Sync
            </div>
            <div className="mt-0.5 text-xl font-black text-indigo-700">
              {summary?.readyToSync ?? 0}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Already Shared
            </div>
            <div className="mt-0.5 text-xl font-black text-emerald-700">
              {summary?.alreadySynced ?? 0}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Missing Payroll Link
            </div>
            <div className="mt-0.5 text-xl font-black text-amber-700">
              {summary?.employeesMissingPayroll ?? 0}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Default Payroll Pack
            </div>
            <div className="mt-0.5 text-lg font-black text-slate-900">
              {defaults.countryCode} · {defaults.currencyCode}
            </div>
          </div>
        </div>

        {/* Alerts */}
        {(error || resultMsg) && (
          <div className="space-y-2 px-6 pt-3">
            {error && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-800">
                <AlertCircle className="size-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {resultMsg && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800">
                <CheckCircle2 className="size-4 shrink-0" />
                <span>{resultMsg}</span>
              </div>
            )}
          </div>
        )}

        {/* Filter & Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'ALL', label: `All (${items.length})` },
                { key: 'PHASE1', label: `Phase 1 (${summary?.bySource?.PHASE1 ?? 0})` },
                { key: 'PLACEMENT', label: `Placements (${summary?.bySource?.PLACEMENT ?? 0})` },
                { key: 'SELECTED_CANDIDATE', label: `Selected (${summary?.bySource?.SELECTED_CANDIDATE ?? 0})` },
                { key: 'TEAM_USER', label: `Team (${summary?.bySource?.TEAM_USER ?? 0})` },
              ] as { key: 'ALL' | SyncSourceType; label: string }[]
            ).map((pill) => (
              <button
                key={pill.key}
                type="button"
                onClick={() => setFilterType(pill.key)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                  filterType === pill.key
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="absolute left-2.5 top-2 size-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, email, role..."
                className="h-8 w-52 rounded-lg border border-slate-200 pl-8 pr-2.5 text-xs focus:border-indigo-400 focus:outline-none"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={loadSources}
              disabled={loading}
              className="h-8"
            >
              <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
            </Button>
          </div>
        </div>

        {/* Table */}
        <div className="min-h-0 flex-1 overflow-auto border-t border-slate-100">
          {loading ? (
            <div className="flex h-56 items-center justify-center text-xs text-slate-500">
              Scanning Phase 1, Recruitment Placements, Candidates &amp; Team records…
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex h-56 flex-col items-center justify-center text-center px-6">
              <Users className="mb-2 size-8 text-slate-300" />
              <p className="text-sm font-bold text-slate-700">No records found in this view</p>
              <p className="mt-1 text-xs text-slate-500">
                Candidates from Phase 1, Placements, or Selected Applications appear here automatically.
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="w-10 px-4 py-2.5">
                    <input
                      type="checkbox"
                      checked={filtered.length > 0 && filtered.every((i) => selected.has(i.sourceKey))}
                      onChange={toggleAllVisible}
                      className="rounded border-slate-300 accent-indigo-600"
                    />
                  </th>
                  <th className="px-3 py-2.5">Person</th>
                  <th className="px-3 py-2.5">Source</th>
                  <th className="px-3 py-2.5">Role / Dept</th>
                  <th className="px-3 py-2.5">Salary Offered</th>
                  <th className="px-3 py-2.5">Shared Record Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((item) => {
                  const badge = SOURCE_BADGE[item.sourceType]
                  const checked = selected.has(item.sourceKey)
                  return (
                    <tr
                      key={item.sourceKey}
                      onClick={() => toggleItem(item.sourceKey)}
                      className={`cursor-pointer transition-colors hover:bg-indigo-50/40 ${
                        checked ? 'bg-indigo-50/25' : ''
                      }`}
                    >
                      <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleItem(item.sourceKey)}
                          className="rounded border-slate-300 accent-indigo-600"
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-900">{item.name}</div>
                        <div className="text-[11px] text-slate-500">{item.email}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                        {item.clientName && (
                          <div className="mt-0.5 text-[10px] text-slate-500">{item.clientName}</div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-slate-800">{item.designation}</div>
                        <div className="text-[11px] text-slate-500">{item.department}</div>
                      </td>
                      <td className="px-3 py-2.5 font-medium text-slate-700">
                        {item.salaryOffered > 0
                          ? `${new Intl.NumberFormat('en-US').format(item.salaryOffered)} ${item.currencyCode}`
                          : '—'}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.alreadySynced ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="size-3" />
                              EMS {item.existingEmployeeCode ? `(${item.existingEmployeeCode})` : ''}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 border border-indigo-200">
                              <Sparkles className="size-3" />
                              New → EMS
                            </span>
                          )}
                          {item.hasPayrollProfile ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-700 border border-teal-200">
                              <Wallet className="size-3" />
                              Payroll
                            </span>
                          ) : (
                            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 border border-amber-200">
                              + Payroll
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={backfillPayroll}
              onChange={(e) => setBackfillPayroll(e.target.checked)}
              className="rounded border-slate-300 accent-indigo-600"
            />
            Also connect existing EMS employees missing a Payroll profile
          </label>

          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={syncing}>
              Close
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleSync}
              disabled={syncing || (selected.size === 0 && (!backfillPayroll || !(summary?.employeesMissingPayroll > 0)))}
              className="bg-indigo-600 text-white hover:bg-indigo-700"
            >
              <Link2 className="mr-1.5 size-3.5" />
              {syncing
                ? 'Syncing…'
                : selected.size > 0
                  ? `Sync ${selected.size} to EMS & Payroll`
                  : 'Connect Payroll Profiles'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
