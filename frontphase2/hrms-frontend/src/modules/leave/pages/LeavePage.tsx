"use client"

import * as React from 'react'
import Link from 'next/link'
import { Button } from '@hryantra/ui'
import { LeaveApplicationDrawer } from '../components/LeaveApplicationDrawer'
import { LeaveRequestsTable } from '../components/LeaveRequestsTable'
import { LeaveHistoryTable } from '../components/LeaveHistoryTable'
import { AccrualEngineConsole } from '../components/AccrualEngineConsole'
import { TeamCalendarView } from '../components/TeamCalendarView'
import { useStore } from '@/store/StoreProvider'
import {
  Clock,
  Download,
  FileText,
  CalendarDays,
  Grid,
  Zap,
} from 'lucide-react'

export function LeavePage() {
  const { leaveRequests, activeEmployeeId, hasAction, employees } = useStore()
  const [isApplyOpen, setIsApplyOpen] = React.useState(false)
  const [activeTab, setActiveTab] = React.useState<'requests' | 'history' | 'accrual' | 'calendar'>('requests')

  const canApply = hasAction('leaves_apply')
  const canApprove = hasAction('leaves_approve')

  const safeLeaveRequests = React.useMemo(
    () => (Array.isArray(leaveRequests) ? leaveRequests : []),
    [leaveRequests]
  )
  const safeEmployees = React.useMemo(
    () => (Array.isArray(employees) ? employees : []),
    [employees]
  )

  const currentUser = safeEmployees.find((e) => e.id === activeEmployeeId)
  const firstName = currentUser?.name?.split(' ')[0] || 'Team'

  const greeting = React.useMemo(() => {
    const hour = new Date().getHours()
    if (hour < 12) return 'Good morning'
    if (hour < 18) return 'Good afternoon'
    return 'Good evening'
  }, [])

  const dateEyebrow = React.useMemo(
    () =>
      new Date().toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
      }).toUpperCase(),
    []
  )

  const visibleRequests = React.useMemo(() => {
    if (canApprove) return safeLeaveRequests
    return safeLeaveRequests.filter((r) => r.employeeId === activeEmployeeId)
  }, [activeEmployeeId, canApprove, safeLeaveRequests])

  const myLeaves = React.useMemo(
    () => safeLeaveRequests.filter((r) => r.employeeId === activeEmployeeId),
    [activeEmployeeId, safeLeaveRequests]
  )

  const handleExport = () => {
    const rows = visibleRequests.map((r: any) => {
      const emp = safeEmployees.find((e) => e.id === r.employeeId)
      return {
        employee: emp?.name || r.employeeId,
        type: r.type,
        start: r.startDate,
        end: r.endDate,
        status: r.status,
        reason: String(r.reason || '').replace(/"/g, '""'),
      }
    })
    const header = 'Employee,Type,Start,End,Status,Reason'
    const body = rows
      .map((r) => `"${r.employee}","${r.type}","${r.start}","${r.end}","${r.status}","${r.reason}"`)
      .join('\n')
    const blob = new Blob([`${header}\n${body}`], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `leave-export-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const stats = React.useMemo(() => {
    const source = canApprove ? safeLeaveRequests : myLeaves
    return {
      total: source.length,
      pending: source.filter((r) => r.status === 'Pending').length,
      approved: source.filter((r) => r.status === 'Approved').length,
      rejected: source.filter((r) => r.status === 'Rejected').length,
    }
  }, [canApprove, safeLeaveRequests, myLeaves])

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-3 px-2 py-2 sm:px-3 sm:py-3 md:gap-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="hry-title-icon mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-white ring-1 ring-white/30">
            <CalendarDays className="size-4" />
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('requests')}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'requests'
                ? 'bg-gradient-to-br from-[#3867ff] to-[#7864ff] text-white shadow-[0_10px_24px_-12px_rgba(56,103,255,0.7)]'
                : 'border border-white/70 bg-white/80 text-slate-600 shadow-sm hover:border-[#7864FF]/30 hover:bg-white'
            }`}
          >
            <FileText className="size-3.5" />
            <span>Leave Applications & Requests</span>
            {stats.pending > 0 && (
              <span className="rounded-full bg-amber-500 px-1.5 py-0.2 text-[10px] text-white font-bold">
                {stats.pending}
              </span>
            )}
          </button>

          {canApply && myLeaves.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'history'
                  ? 'bg-gradient-to-br from-[#3867ff] to-[#7864ff] text-white shadow-[0_10px_24px_-12px_rgba(56,103,255,0.7)]'
                  : 'border border-white/70 bg-white/80 text-slate-600 shadow-sm hover:border-[#7864FF]/30 hover:bg-white'
              }`}
            >
              <Clock className="size-3.5" />
              <span>My Leave History</span>
            </button>
          )}

          {canApprove && (
            <button
              type="button"
              onClick={() => setActiveTab('accrual')}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'accrual'
                  ? 'bg-gradient-to-br from-[#3867ff] to-[#7864ff] text-white shadow-[0_10px_24px_-12px_rgba(56,103,255,0.7)]'
                  : 'border border-white/70 bg-white/80 text-slate-600 shadow-sm hover:border-[#7864FF]/30 hover:bg-white'
              }`}
            >
              <Zap className="size-3.5" />
              <span>Accrual Engine & Plans</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('calendar')}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'calendar'
                ? 'bg-gradient-to-br from-[#3867ff] to-[#7864ff] text-white shadow-[0_10px_24px_-12px_rgba(56,103,255,0.7)]'
                : 'border border-white/70 bg-white/80 text-slate-600 shadow-sm hover:border-[#7864FF]/30 hover:bg-white'
            }`}
          >
            <CalendarDays className="size-3.5" />
            <span>Team Calendar</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <Link
            href="/roster"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/70 bg-white/80 px-3 text-xs font-semibold text-emerald-700 shadow-sm transition-all hover:bg-white"
          >
            <Grid className="size-3.5" />
            <span>Roster & Shifts</span>
          </Link>
          {activeTab === 'requests' && (
            <Button variant="outline" size="sm" onClick={handleExport} className="h-9 text-xs">
              <Download className="size-3.5 mr-1" />
              Export
            </Button>
          )}
          {canApply && (
            <Button variant="default" size="sm" onClick={() => setIsApplyOpen(true)} className="h-9 text-xs font-semibold">
              Apply for Leave
            </Button>
          )}
        </div>
      </div>

      {activeTab === 'requests' && (
        <div className="hry-filter-bar flex flex-wrap items-center gap-3 px-4 py-2.5 text-xs text-slate-600">
          <span className="font-bold text-[#101B35]">Application Summary</span>
          <span>Total: <strong className="text-[#101B35]">{stats.total}</strong></span>
          <span className="text-slate-300">•</span>
          <span className="font-medium text-amber-700">Pending: <strong>{stats.pending}</strong></span>
          <span className="text-slate-300">•</span>
          <span className="font-medium text-emerald-700">Approved: <strong>{stats.approved}</strong></span>
          <span className="text-slate-300">•</span>
          <span className="font-medium text-rose-600">Rejected: <strong>{stats.rejected}</strong></span>
        </div>
      )}

      {activeTab === 'requests' ? (
        <LeaveRequestsTable requests={visibleRequests} showActions={canApprove} />
      ) : activeTab === 'history' ? (
        <LeaveHistoryTable requests={myLeaves} />
      ) : activeTab === 'calendar' ? (
        <TeamCalendarView />
      ) : (
        <AccrualEngineConsole />
      )}

      {canApply && <LeaveApplicationDrawer open={isApplyOpen} onClose={() => setIsApplyOpen(false)} />}
    </div>
  )
}

