'use client'

import * as React from 'react'
import { Button, Input, SectionCard } from '@hryantra/ui'
import { CalendarDays, CheckCircle2, Clock3, Plus, XCircle } from 'lucide-react'
import { useStore } from '@/store/StoreProvider'
import { api } from '@/shared/api'
import { hrmsAlert, hrmsConfirm } from '@/shared/HrmsDialogHost'
import type { Employee } from '../types'

type Props = {
  employee: Employee
  canEdit?: boolean
}

function calcDays(start: string, end: string, fallback = 0) {
  if (fallback > 0) return fallback
  const s = new Date(start)
  const e = new Date(end)
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return 0
  return Math.max(1, Math.floor((e.getTime() - s.getTime()) / 86_400_000) + 1)
}

function fmtDate(val?: string | null) {
  if (!val) return '—'
  const d = new Date(val)
  if (Number.isNaN(d.getTime())) return String(val).slice(0, 10)
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

const STATUS_BADGE: Record<string, string> = {
  Approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Pending: 'bg-amber-50 text-amber-700 border-amber-200',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200',
  'Modification Requested': 'bg-sky-50 text-sky-700 border-sky-200',
}

export function EmployeeLeavesTab({ employee, canEdit = false }: Props) {
  const { leaveRequests, updateLeaveStatus } = useStore()
  const [filter, setFilter] = React.useState<'ALL' | 'Pending' | 'Approved' | 'Rejected'>('ALL')
  const [modalOpen, setModalOpen] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [extraLeaves, setExtraLeaves] = React.useState<any[] | null>(null)
  const [balanceData, setBalanceData] = React.useState<any | null>(null)
  const [form, setForm] = React.useState({
    type: 'EARNED',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    reason: '',
  })

  const loadBalance = React.useCallback(async () => {
    try {
      const res = await api.leaves.getEmployeeBalance(employee.recordId || employee.id)
      if (res?.data) setBalanceData(res.data)
    } catch {
      setBalanceData(null)
    }
  }, [employee.id, employee.recordId])

  React.useEffect(() => {
    void loadBalance()
  }, [loadBalance])

  const refreshDirect = React.useCallback(async () => {
    try {
      const res = await api.leaves.getAll()
      const list = Array.isArray(res?.data) ? res.data : []
      setExtraLeaves(
        list
          .filter(
            (l: any) =>
              l.employeeId === employee.recordId ||
              l.employeeId === employee.id ||
              l.employee?.employeeId === employee.id
          )
          .map((l: any) => ({
            id: l.id,
            employeeId: l.employee?.employeeId || l.employeeId,
            type: String(l.type || 'CASUAL').replace(/_/g, ' '),
            startDate: l.startDate,
            endDate: l.endDate,
            totalDays: l.totalDays || 0,
            status:
              String(l.status || '').toUpperCase() === 'APPROVED'
                ? 'Approved'
                : String(l.status || '').toUpperCase() === 'REJECTED'
                  ? 'Rejected'
                  : String(l.status || '').toUpperCase() === 'MODIFICATION_REQUESTED'
                    ? 'Modification Requested'
                    : 'Pending',
            reason: l.reason || '',
            remarks: l.adminRemark || '',
          }))
      )
    } catch {
      setExtraLeaves(null)
    }
  }, [employee.id, employee.recordId])

  const myLeaves = React.useMemo(() => {
    const source =
      extraLeaves !== null
        ? extraLeaves
        : leaveRequests.filter(
            (r) => r.employeeId === employee.id || r.employeeId === employee.recordId
          )
    return [...source].sort((a, b) => String(b.startDate || '').localeCompare(String(a.startDate || '')))
  }, [extraLeaves, leaveRequests, employee.id, employee.recordId])

  const filtered = React.useMemo(() => {
    if (filter === 'ALL') return myLeaves
    return myLeaves.filter((r) => r.status === filter)
  }, [myLeaves, filter])

  const stats = React.useMemo(() => {
    let approvedDays = 0
    let pendingCount = 0
    let rejectedCount = 0
    let lopDays = 0
    for (const r of myLeaves) {
      const days = calcDays(r.startDate, r.endDate, r.totalDays)
      if (r.status === 'Approved') {
        approvedDays += days
        if (/LOSS|UNPAID|LOP/i.test(String(r.type || ''))) lopDays += days
      } else if (r.status === 'Pending') pendingCount++
      else if (r.status === 'Rejected') rejectedCount++
    }
    return { total: myLeaves.length, approvedDays, pendingCount, rejectedCount, lopDays }
  }, [myLeaves])

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await api.leaves.apply({
        employeeId: employee.recordId || employee.id,
        type: form.type,
        startDate: form.startDate,
        endDate: form.endDate,
        reason: form.reason.trim() || 'Requested from employee profile',
      })
      setModalOpen(false)
      setForm({
        type: 'EARNED',
        startDate: new Date().toISOString().slice(0, 10),
        endDate: new Date().toISOString().slice(0, 10),
        reason: '',
      })
      await refreshDirect()
      await loadBalance()
    } catch (err: any) {
      hrmsAlert(err?.message || 'Failed to apply leave')
    } finally {
      setSaving(false)
    }
  }

  const handleDecision = async (id: string, status: 'Approved' | 'Rejected') => {
    if (!(await hrmsConfirm(`${status === 'Approved' ? 'Approve' : 'Reject'} this leave request?`))) return
    try {
      await updateLeaveStatus(id, status)
      await refreshDirect()
      await loadBalance()
    } catch (err: any) {
      hrmsAlert(err?.message || 'Failed to update leave status')
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-indigo-800">
            <CalendarDays className="size-3.5" /> Annual Entitlement
          </div>
          <p className="mt-1 text-2xl font-black text-indigo-900">
            {balanceData?.totalEntitlement ?? '—'}
          </p>
          <p className="truncate text-[11px] text-indigo-700/80">
            {balanceData?.planName || 'Active leave plan'}
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-emerald-800">
            <CheckCircle2 className="size-3.5" /> Remaining Balance
          </div>
          <p className="mt-1 text-2xl font-black text-emerald-900">
            {balanceData?.totalRemaining ?? '—'}
          </p>
          <p className="text-[11px] text-emerald-700/80">
            {balanceData?.totalTaken ?? stats.approvedDays} paid day(s) taken
          </p>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-amber-800">
            <Clock3 className="size-3.5" /> Pending Approval
          </div>
          <p className="mt-1 text-2xl font-black text-amber-900">{balanceData?.totalPending ?? stats.pendingCount}</p>
          <p className="text-[11px] text-amber-700/80">Day(s) awaiting review</p>
        </div>

        <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-rose-800">
            <XCircle className="size-3.5" /> Unpaid (Payroll)
          </div>
          <p className="mt-1 text-2xl font-black text-rose-900">{balanceData?.unpaidDays ?? stats.lopDays}</p>
          <p className="text-[11px] text-rose-700/80">Deducted in monthly payroll</p>
        </div>
      </div>

      {/* Per-Type Entitlement / Taken / Pending / Remaining Breakdown */}
      {balanceData?.byType && Array.isArray(balanceData.byType) && (
        <SectionCard
          title={`Leave Entitlement & Balance (${balanceData.year})`}
          titleAction={
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
              Linked automatically to Monthly Payroll
            </span>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Leave Type</th>
                  <th className="px-3 py-2.5 text-center">Entitlement</th>
                  <th className="px-3 py-2.5 text-center">Taken (Approved)</th>
                  <th className="px-3 py-2.5 text-center">Pending</th>
                  <th className="px-3 py-2.5 text-center">Remaining</th>
                  <th className="px-3 py-2.5">Payroll Impact</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {balanceData.byType.map((row: any) => (
                  <tr key={row.code} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 font-semibold text-slate-900">{row.label}</td>
                    <td className="px-3 py-2.5 text-center tabular-nums text-slate-700">
                      {row.entitlement ?? '—'}
                    </td>
                    <td className="px-3 py-2.5 text-center font-bold tabular-nums text-slate-900">
                      {row.taken}
                    </td>
                    <td className="px-3 py-2.5 text-center tabular-nums text-amber-700">
                      {row.pending}
                    </td>
                    <td className="px-3 py-2.5 text-center font-bold tabular-nums text-emerald-700">
                      {row.remaining ?? '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      {row.payrollLinked ? (
                        <span className="inline-flex rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                          Deducted automatically in payroll
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                          Paid leave
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      <SectionCard
        title="Leave History"
        titleAction={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
              {(['ALL', 'Pending', 'Approved', 'Rejected'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFilter(k)}
                  className={`rounded-md px-2.5 py-1 font-semibold transition ${
                    filter === k ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {k === 'ALL' ? 'All' : k}
                </button>
              ))}
            </div>
            {canEdit && (
              <Button size="sm" onClick={() => setModalOpen(true)} className="h-8 text-xs">
                <Plus className="mr-1 size-3.5" /> Apply Leave
              </Button>
            )}
          </div>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2.5">Type</th>
                <th className="px-3 py-2.5">Start Date</th>
                <th className="px-3 py-2.5">End Date</th>
                <th className="px-3 py-2.5 text-center">Days</th>
                <th className="px-3 py-2.5">Reason</th>
                <th className="px-3 py-2.5">Status</th>
                {canEdit && <th className="px-3 py-2.5 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={canEdit ? 7 : 6} className="px-4 py-10 text-center text-slate-500">
                    No leave records found for {employee.name}.
                  </td>
                </tr>
              )}
              {filtered.map((lv) => {
                const days = calcDays(lv.startDate, lv.endDate, lv.totalDays)
                const badgeCls = STATUS_BADGE[lv.status] || 'bg-slate-100 text-slate-700 border-slate-200'
                return (
                  <tr key={lv.id} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 font-semibold text-slate-900">
                      <div>{lv.type}</div>
                      {/LOSS|UNPAID|LOP/i.test(String(lv.type || '')) && (
                        <span className="mt-0.5 inline-flex rounded border border-rose-200 bg-rose-50 px-1.5 py-0 text-[9px] font-bold text-rose-700">
                          Deducted in payroll
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-slate-700">{fmtDate(lv.startDate)}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-slate-700">{fmtDate(lv.endDate)}</td>
                    <td className="px-3 py-2.5 text-center font-bold tabular-nums text-slate-800">{days}</td>
                    <td className="px-3 py-2.5 max-w-[260px] truncate text-slate-600" title={lv.reason || ''}>
                      {lv.reason || '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${badgeCls}`}>
                        {lv.status}
                      </span>
                    </td>
                    {canEdit && (
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        {lv.status === 'Pending' ? (
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDecision(lv.id, 'Approved')}
                              className="rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-emerald-700"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDecision(lv.id, 'Rejected')}
                              className="rounded-md bg-rose-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-rose-700"
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-400">{lv.remarks || '—'}</span>
                        )}
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </SectionCard>

      {modalOpen && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/35 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <h3 className="text-sm font-bold text-slate-900">Apply Leave — {employee.name}</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-700">
                ✕
              </button>
            </div>
            <form onSubmit={handleApply} className="space-y-3.5 p-5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Leave Type</label>
                <select
                  value={form.type}
                  onChange={(e) => setForm((p) => ({ ...p, type: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="EARNED">Annual / Earned Leave</option>
                  <option value="CASUAL">Casual Leave</option>
                  <option value="SICK">Sick Leave</option>
                  <option value="LOSS_OF_PAY">Loss of Pay (Unpaid)</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">Start Date</label>
                  <Input
                    type="date"
                    required
                    value={form.startDate}
                    onChange={(e) => setForm((p) => ({ ...p, startDate: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">End Date</label>
                  <Input
                    type="date"
                    required
                    value={form.endDate}
                    onChange={(e) => setForm((p) => ({ ...p, endDate: e.target.value }))}
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Reason</label>
                <Input
                  value={form.reason}
                  onChange={(e) => setForm((p) => ({ ...p, reason: e.target.value }))}
                  placeholder="Optional note / reason"
                />
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                <Button type="button" variant="outline" onClick={() => setModalOpen(false)} disabled={saving}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? 'Submitting…' : 'Submit Leave'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
