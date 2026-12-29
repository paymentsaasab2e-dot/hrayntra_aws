"use client"

import { hrmsAlert, hrmsConfirm } from '@/shared/HrmsDialogHost'
import * as React from 'react'
import { Input, Select, Button, FilterDrawer, FilterTriggerButton, FilterField, FILTER_INPUT_CLASS, Pagination } from '@hryantra/ui'
import { CheckCircle2, XCircle, Eye, Check, X, Calendar, ChevronRight } from 'lucide-react'
import { useStore } from '@/store/StoreProvider'
import { LeaveRequest, LeaveStatus } from '../types'
import { LeaveDetailDrawer } from './LeaveDetailDrawer'
import { api } from '@/shared/api'
import { HrmsBulkBar } from '@/shared/HrmsBulkBar'

const formatDate = (d: string) =>
  new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

const formatAppliedDate = (d: string) =>
  new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase()

const STATUS_OPTIONS = ['All Status', 'Pending', 'Approved', 'Rejected'] as const

function avatarGradient(name: string) {
  const palette = [
    'from-slate-700 to-slate-900',
    'from-cyan-500 to-blue-600',
    'from-slate-600 to-slate-800',
    'from-slate-500 to-slate-700',
  ]
  let hash = 0
  for (let i = 0; i < name.length; i += 1) hash = name.charCodeAt(i) + ((hash << 5) - hash)
  return palette[Math.abs(hash) % palette.length]
}

function StatusPill({ status }: { status: LeaveStatus }) {
  const styles: Record<string, { bg: string; text: string; border: string; dot: string }> = {
    Pending: { bg: 'bg-amber-50', text: 'text-amber-800', border: 'border-amber-200/80', dot: 'bg-amber-500' },
    Approved: { bg: 'bg-emerald-50', text: 'text-emerald-800', border: 'border-emerald-200/80', dot: 'bg-emerald-500' },
    Rejected: { bg: 'bg-rose-50', text: 'text-rose-800', border: 'border-rose-200/80', dot: 'bg-rose-500' },
    'Modification Requested': { bg: 'bg-blue-50', text: 'text-blue-800', border: 'border-blue-200/80', dot: 'bg-blue-500' },
    Cancelled: { bg: 'bg-slate-50', text: 'text-slate-600', border: 'border-slate-200/80', dot: 'bg-slate-400' },
  }
  const s = styles[status] || styles.Pending

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${s.bg} ${s.text} ${s.border} shadow-2xs`}
    >
      <span className={`size-1.5 rounded-full ${s.dot}`} />
      <span>{status}</span>
    </span>
  )
}

interface LeaveRequestsTableProps {
  requests: LeaveRequest[]
  showActions?: boolean
}

export function LeaveRequestsTable({ requests, showActions = false }: LeaveRequestsTableProps) {
  const { employees, updateLeaveStatus, hasAction } = useStore()
  const [search, setSearch] = React.useState('')
  const [statusFilter, setStatusFilter] = React.useState<(typeof STATUS_OPTIONS)[number]>('All Status')
  const [loadingId, setLoadingId] = React.useState<string | null>(null)
  const [isFilterOpen, setIsFilterOpen] = React.useState(false)
  const [draftSearch, setDraftSearch] = React.useState('')
  const [draftStatus, setDraftStatus] = React.useState<(typeof STATUS_OPTIONS)[number]>('All Status')
  const [selectedRequest, setSelectedRequest] = React.useState<LeaveRequest | null>(null)
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set())
  const [bulkDeleting, setBulkDeleting] = React.useState(false)
  const [page, setPage] = React.useState(1)
  const [perPage, setPerPage] = React.useState(10)

  const activeFilterCount =
    (search.trim() ? 1 : 0) + (statusFilter !== 'All Status' ? 1 : 0)

  const openFilters = () => {
    setDraftSearch(search)
    setDraftStatus(statusFilter)
    setIsFilterOpen(true)
  }

  const applyFilters = () => {
    setSearch(draftSearch)
    setStatusFilter(draftStatus)
    setPage(1)
    setIsFilterOpen(false)
  }

  const clearFilters = () => {
    setDraftSearch('')
    setDraftStatus('All Status')
    setSearch('')
    setStatusFilter('All Status')
    setPage(1)
    setIsFilterOpen(false)
  }

  const canApprove = showActions && hasAction('leaves_approve')

  const safeRequests = React.useMemo(
    () => (Array.isArray(requests) ? requests : []),
    [requests]
  )
  const safeEmployees = React.useMemo(
    () => (Array.isArray(employees) ? employees : []),
    [employees]
  )

  const filtered = React.useMemo(() => {
    return safeRequests
      .filter((req) => {
        const emp = safeEmployees.find((e) => e.id === req.employeeId || e.recordId === req.employeeId)
        const haystack = `${emp?.name || ''} ${emp?.email || ''} ${req.reason}`.toLowerCase()
        const matchesSearch = !search.trim() || haystack.includes(search.trim().toLowerCase())
        const matchesStatus = statusFilter === 'All Status' || req.status === statusFilter
        return matchesSearch && matchesStatus
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
  }, [safeEmployees, safeRequests, search, statusFilter])

  const paginated = React.useMemo(() => {
    const start = (page - 1) * perPage
    return filtered.slice(start, start + perPage)
  }, [filtered, page, perPage])

  const toggleSelectAll = () => {
    if (selectedIds.size === paginated.length && paginated.every((r) => selectedIds.has(r.id))) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(paginated.map((r) => r.id)))
    }
  }

  const toggleSelect = (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    const next = new Set(selectedIds)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelectedIds(next)
  }

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds)
    if (!ids.length) return
    if (!await hrmsConfirm(`Delete ${ids.length} selected leave request${ids.length === 1 ? '' : 's'}?`)) return
    setBulkDeleting(true)
    try {
      for (const id of ids) await api.leaves.cancel(id)
      setSelectedIds(new Set())
      window.location.reload()
    } catch (err) {
      hrmsAlert(err instanceof Error ? err.message : 'Failed to delete selected leave requests')
    } finally {
      setBulkDeleting(false)
    }
  }

  const handleAction = async (id: string, action: 'Approved' | 'Rejected', remark?: string) => {
    try {
      setLoadingId(id)
      await updateLeaveStatus(id, action, remark || (action === 'Approved' ? 'Approved by approver' : 'Rejected by approver'))
    } catch (err) {
      console.error(err)
    } finally {
      setLoadingId(null)
    }
  }

  return (
    <>
      <div className="hry-table-shell overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-indigo-100/50 bg-gradient-to-r from-slate-50/95 via-indigo-50/40 to-white p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
          <div>
            <h3 className="text-sm font-bold text-[#101B35]">Leave Applications & Requests</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              {filtered.length} request(s) • Click a row to review timeline
            </p>
          </div>
          <div className="flex items-center gap-2">
            <FilterTriggerButton activeCount={activeFilterCount} onClick={openFilters} />
          </div>
        </div>

        {/* Table Content */}
        <div className="overflow-x-auto">
          <table className="min-w-full text-left border-collapse" style={{ fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif' }}>
            <thead>
              <tr className="border-b border-slate-200/80 bg-gradient-to-r from-slate-50/95 via-slate-50/60 to-white text-[0.6875rem] font-bold uppercase tracking-[0.06em] text-slate-500">
                <th className="w-10 px-3 py-2.5 text-center first:pl-4">
                  <input
                    type="checkbox"
                    checked={paginated.length > 0 && paginated.every((r) => selectedIds.has(r.id))}
                    onChange={toggleSelectAll}
                    aria-label="Select all"
                    className="size-3.5 rounded border-slate-300 text-rose-500 focus:ring-0 cursor-pointer"
                  />
                </th>
                <th className="px-3 py-2.5 sm:px-4">Employee</th>
                <th className="px-3 py-2.5 sm:px-4">Leave Type</th>
                <th className="px-3 py-2.5 sm:px-4">Duration</th>
                <th className="px-3 py-2.5 sm:px-4">Reason / Justification</th>
                <th className="px-3 py-2.5 sm:px-4">Status</th>
                <th className="px-3 py-2.5 text-right sm:px-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100/80 bg-white">
              {paginated.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-[13px] text-slate-500">
                    No leave requests match your criteria.
                  </td>
                </tr>
              )}
              {paginated.map((req) => {
                const emp = safeEmployees.find((e) => e.id === req.employeeId || e.recordId === req.employeeId)
                const name = emp?.name || req.employeeId
                const email = emp?.email || ''
                const designation = emp?.designation || 'Staff Member'
                const isLoading = loadingId === req.id
                const isPending = req.status === 'Pending'
                const isSelected = selectedIds.has(req.id)

                return (
                  <tr
                    key={req.id}
                    onClick={() => setSelectedRequest(req)}
                    className={`transition-colors cursor-pointer group ${
                      isSelected ? 'bg-rose-50/50 hover:bg-rose-50/70' : 'hover:bg-slate-50/80'
                    }`}
                  >
                    <td className="px-3 py-2 text-center first:pl-4 sm:px-4 sm:py-2.5" onClick={(e) => toggleSelect(req.id, e)}>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => {}}
                        aria-label={`Select ${name}`}
                        className="size-3.5 rounded border-slate-300 text-rose-500 focus:ring-0 cursor-pointer"
                      />
                    </td>

                    <td className="px-3 py-2 sm:px-4 sm:py-2.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <div
                          className={`flex size-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-[10px] font-semibold text-white ${avatarGradient(
                            name
                          )}`}
                        >
                          {name.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0 truncate">
                          <span className="text-[13px] font-medium leading-none text-slate-900">{name}</span>
                          <span className="ml-1.5 text-[11px] text-slate-500">{designation}</span>
                        </div>
                      </div>
                    </td>

                    <td className="px-3 py-2 sm:px-4 sm:py-2.5">
                      <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700 ring-1 ring-slate-200/80">
                        {req.type}
                      </span>
                    </td>

                    <td className="whitespace-nowrap px-3 py-2 sm:px-4 sm:py-2.5">
                      <div className="text-[13px] font-medium text-slate-800">
                        {formatDate(req.startDate)} – {formatDate(req.endDate)}
                      </div>
                      <div className="mt-0.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
                        Applied {formatAppliedDate(req.createdAt)}
                      </div>
                    </td>

                    <td className="max-w-xs px-3 py-2 sm:px-4 sm:py-2.5">
                      <span className="line-clamp-1 text-[13px] text-slate-600" title={req.reason}>
                        {req.reason}
                      </span>
                    </td>

                    <td className="whitespace-nowrap px-3 py-2 sm:px-4 sm:py-2.5">
                      <StatusPill status={req.status} />
                    </td>

                    <td className="whitespace-nowrap px-3 py-2 text-right sm:px-4 sm:py-2.5" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1">
                        {canApprove && isPending && (
                          <>
                            <button
                              type="button"
                              disabled={isLoading}
                              onClick={() => handleAction(req.id, 'Approved')}
                              title="1-Click Approve"
                              className="flex size-7 items-center justify-center rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-700 shadow-2xs transition-all hover:border-emerald-400 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
                            >
                              <Check className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isLoading}
                              onClick={() => handleAction(req.id, 'Rejected')}
                              title="Reject Request"
                              className="flex size-7 items-center justify-center rounded-lg border border-rose-300 bg-rose-50 text-rose-700 shadow-2xs transition-all hover:border-rose-400 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                            >
                              <X className="size-3.5" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedRequest(req)}
                          title="View Details & Audit Trail"
                          className="flex size-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-2xs transition-all hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                        >
                          <Eye className="size-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        <Pagination
          total={filtered.length}
          page={page}
          perPage={perPage}
          onPageChange={setPage}
          onPerPageChange={setPerPage}
          perPageOptions={[10, 25, 50, 100]}
          itemLabel="requests"
        />
      </div>

      {/* Filter Drawer */}
      <FilterDrawer
        open={isFilterOpen}
        onClose={() => setIsFilterOpen(false)}
        onApply={applyFilters}
        onClear={clearFilters}
      >
        <FilterField label="Search" htmlFor="leave-filter-search">
          <Input
            id="leave-filter-search"
            placeholder="Name or reason..."
            value={draftSearch}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDraftSearch(e.target.value)}
            className={FILTER_INPUT_CLASS}
          />
        </FilterField>
        <FilterField label="Status" htmlFor="leave-filter-status">
          <Select
            id="leave-filter-status"
            value={draftStatus}
            onChange={(e) => setDraftStatus(e.target.value as typeof draftStatus)}
            className={FILTER_INPUT_CLASS}
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </Select>
        </FilterField>
      </FilterDrawer>

      {/* Slide-over Detail Drawer */}
      <LeaveDetailDrawer
        open={Boolean(selectedRequest)}
        request={selectedRequest}
        onClose={() => setSelectedRequest(null)}
        onApprove={(id, remark) => handleAction(id, 'Approved', remark)}
        onReject={(id, remark) => handleAction(id, 'Rejected', remark)}
        canApprove={canApprove}
      />
      <HrmsBulkBar
        count={selectedIds.size}
        noun="request"
        deleting={bulkDeleting}
        onDelete={handleBulkDelete}
        onClear={() => setSelectedIds(new Set())}
      />
    </>
  )
}
