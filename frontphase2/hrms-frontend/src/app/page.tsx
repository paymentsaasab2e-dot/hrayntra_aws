'use client'
import * as React from 'react'
import { SectionCard, SeverityBadge, Button, DataTable } from '@hryantra/ui'
import { useClientPagination } from '@/shared/useClientPagination'
import { useStore } from '@/store/StoreProvider'
import { useRouter } from 'next/navigation'
import {
  Users2,
  CheckSquare,
  AlertTriangle,
  Target,
  ArrowUpRight,
  Bell,
  FileText,
  UserCheck,
  UserX,
  Inbox,
  Calendar,
  Sparkles,
  ChevronRight,
  Cake,
  Palmtree,
  ClipboardList,
  Zap,
  Trash2,
  Database,
  PlayCircle,
  Loader2,
} from 'lucide-react'
import { CelebrationsDashboardWidget } from '@/modules/employees/components/CelebrationsDashboardWidget'
import { api } from '@/shared/api'
import { hrmsAlert, hrmsConfirm } from '@/shared/HrmsDialogHost'
import { openHrmsTutorialHub } from '@/shared/HrmsTutorial'

const formatDate = (dateStr: string) =>
  new Date(dateStr).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })

function isLeaveOverlappingToday(start: string, end: string, today: string) {
  return start <= today && end >= today
}

export default function HomePage() {
  const {
    tasks,
    employees,
    performanceReviews,
    attendanceRecords,
    leaveRequests,
    remoteRequests,
    currentUserRole,
    activeEmployeeId,
    notifications,
  } = useStore()
  const router = useRouter()
  const { paginationProps: workforcePagination } = useClientPagination(employees)
  const currentUser = employees.find((employee) => employee.id === activeEmployeeId)
  const isAdminRole = currentUserRole === 'HR' || currentUserRole === 'Superadmin'
  const isManager = currentUserRole === 'Manager'
  const isEmployee = !isAdminRole && !isManager

  const today = new Date().toISOString().split('T')[0]
  const isTaskComplete = React.useCallback((status: string) => {
    return status === 'done' || status === 'completed' || status === 'DONE' || status === 'COMPLETED'
  }, [])

  const [pulse, setPulse] = React.useState<any>(null)
  const [setupProgress, setSetupProgress] = React.useState<{ completedCount: number; totalSteps: number; countryCode: string } | null>(null)
  const [demoBusy, setDemoBusy] = React.useState<'clear' | 'load' | null>(null)

  React.useEffect(() => {
    if (!isAdminRole) return
    let mounted = true
    api.tutorial
      .getProgress('full-workflow')
      .then((res) => {
        if (mounted && res?.success && res?.data) {
          setSetupProgress({
            completedCount: res.data.completedCount || 0,
            totalSteps: res.data.totalSteps || 23,
            countryCode: res.data.countryCode || 'CM',
          })
        }
      })
      .catch(() => {})
    return () => {
      mounted = false
    }
  }, [isAdminRole])

  const handleClearHrmsData = async () => {
    const ok = await hrmsConfirm(
      'Clear all HRMS testing data for this workspace (employees, payroll, attendance, leaves, holidays, tasks, assets, onboarding)? Your login accounts and CRM/Recruitment data will NOT be touched.'
    )
    if (!ok) return
    setDemoBusy('clear')
    try {
      const res = await api.demoData.clear()
      await hrmsAlert(res?.message || 'HRMS data cleared successfully.')
      window.location.reload()
    } catch (err: any) {
      await hrmsAlert(err?.message || 'Failed to clear HRMS data.')
    } finally {
      setDemoBusy(null)
    }
  }

  const handleLoadCameroonData = async () => {
    const ok = await hrmsConfirm(
      'Load Cameroon company demo data? This replaces current HRMS records with Cameroon Tech & Logistics SARL (10 Cameroon employees, Africa/Douala WAT shifts, 2026 Cameroon holidays, leaves, attendance, assets, and XAF CNPS/IRPP payroll).'
    )
    if (!ok) return
    setDemoBusy('load')
    try {
      const res = await api.demoData.loadCameroon()
      await hrmsAlert(
        res?.message ||
          'Cameroon demo data loaded! All HRMS tabs now reflect Douala/Yaoundé/Kribi operations in XAF.'
      )
      window.location.reload()
    } catch (err: any) {
      await hrmsAlert(err?.message || 'Failed to load Cameroon demo data.')
    } finally {
      setDemoBusy(null)
    }
  }
  React.useEffect(() => {
    let mounted = true
    api.analytics
      .homePulse()
      .then((res) => {
        if (mounted && res?.success) setPulse(res.data)
      })
      .catch(() => {})
    return () => {
      mounted = false
    }
  }, [])

  const isPendingStatus = (status: string) =>
    String(status || '').toLowerCase() === 'pending'

  const pendingApprovalsCount =
    leaveRequests.filter((r) => isPendingStatus(r.status)).length +
    remoteRequests.filter((r) => isPendingStatus(r.status)).length

  const todayAttendance = attendanceRecords.filter((r) => r.date === today)
  const presentTodayIds = new Set(todayAttendance.filter((r) => r.checkIn).map((r) => r.employeeId))
  const presentCount = presentTodayIds.size
  const absentCount = Math.max(employees.length - presentCount, 0)
  const pendingLeaveCount = leaveRequests.filter((r) => isPendingStatus(r.status)).length
  const attendanceRate = employees.length > 0 ? Math.round((presentCount / employees.length) * 100) : 0

  const myTasks = tasks.filter((t) => t.assignee?.id === activeEmployeeId)
  const myOpenTasks = myTasks.filter((t) => !isTaskComplete(t.status))
  const completedTasksCount = tasks.filter((t) => isTaskComplete(t.status)).length
  const taskCompletionRate = tasks.length > 0 ? Math.round((completedTasksCount / tasks.length) * 100) : 0
  const completedReviews = performanceReviews.filter((r) => r.status === 'Completed')
  const myLatestCompletedReview = [...performanceReviews]
    .filter((review) => review.employeeId === activeEmployeeId && review.status === 'Completed')
    .sort(
      (a, b) =>
        new Date(b.managerAssessment?.submittedAt || b.selfAssessment?.submittedAt || b.cycle).getTime() -
        new Date(a.managerAssessment?.submittedAt || a.selfAssessment?.submittedAt || a.cycle).getTime()
    )[0]
  const myTodayAttendance = attendanceRecords.some(
    (record) => record.employeeId === activeEmployeeId && record.date === today && !!record.checkIn
  )

  // Manager team: reports by manager name, else same department
  const teamMembers = React.useMemo(() => {
    if (!isManager || !currentUser) return employees
    const byReports = employees.filter(
      (e) =>
        e.reportsToUserId &&
        (e.reportsToUserId === (currentUser as any).userId || e.reportsToUserId === currentUser.id)
    )
    if (byReports.length > 0) return byReports
    const byManagerName = employees.filter(
      (e) => e.manager && currentUser.name && e.manager.toLowerCase() === currentUser.name.toLowerCase()
    )
    if (byManagerName.length > 0) return byManagerName
    return employees.filter((e) => e.department && e.department === currentUser.department)
  }, [isManager, currentUser, employees])

  const teamPresent = teamMembers.filter((e) => presentTodayIds.has(e.id)).length
  const onLeaveTodayFromStore = leaveRequests.filter(
    (r) =>
      (r.status === 'Approved' || r.status === 'APPROVED') &&
      isLeaveOverlappingToday(r.startDate, r.endDate, today)
  )
  const teamOnLeave = onLeaveTodayFromStore.filter((r) => teamMembers.some((e) => e.id === r.employeeId))

  const pulseOnLeave = pulse?.onLeaveToday || []
  const pulseHolidays = pulse?.holidays || []
  const pulseBirthdays = pulse?.birthdays || []
  const pulseTasks = pulse?.myTasks?.length ? pulse.myTasks : myOpenTasks.slice(0, 8)
  const pulseTeamPresence = pulse?.teamPresence?.length
    ? pulse.teamPresence
    : teamMembers.slice(0, 12).map((e) => ({
        id: e.id,
        name: e.name || `${e.firstName || ''} ${e.lastName || ''}`.trim(),
        department: e.department,
        designation: e.designation,
        status: teamOnLeave.some((l) => l.employeeId === e.id)
          ? 'ON_LEAVE'
          : presentTodayIds.has(e.id)
            ? 'PRESENT'
            : 'ABSENT',
      }))

  const greeting = React.useMemo(() => {
    const hour = new Date().getHours()
    if (hour < 12) return 'Good Morning'
    if (hour < 18) return 'Good Afternoon'
    return 'Good Evening'
  }, [])

  const alerts = React.useMemo(() => {
    const items: { id: string; type: string; title: string; severity: string; date: string }[] = []
    const overdue = tasks.filter((t) => !isTaskComplete(t.status) && !!t.dueDate && new Date(t.dueDate) < new Date())
    overdue.forEach((t) => items.push({ id: t.id, type: 'Task', title: `Overdue: ${t.title}`, severity: 'High', date: t.dueDate }))
    if (currentUserRole !== 'Employee') {
      const pendingLeave = leaveRequests.filter((r) => isPendingStatus(r.status))
      pendingLeave.forEach((r) =>
        items.push({ id: r.id, type: 'Leave', title: `Pending Approval: ${r.type}`, severity: 'Medium', date: r.createdAt })
      )
    }
    return items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 5)
  }, [tasks, leaveRequests, currentUserRole, isTaskComplete])

  const dateEyebrow = React.useMemo(
    () =>
      new Date().toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }),
    []
  )

  const roleLabel = isAdminRole ? 'HQ Operations' : isManager ? 'Manager Dashboard' : 'My Day'
  const roleHint = isAdminRole
    ? 'Real-time workforce activity & operational controls'
    : isManager
      ? 'Team presence, approvals & celebrations'
      : 'Your tasks, holidays, leave around you & quick actions'

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-4 px-4 py-4 md:px-6 md:py-5">
      {isAdminRole && setupProgress && setupProgress.completedCount < setupProgress.totalSteps && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50 via-white to-violet-50 px-4 py-2.5 shadow-2xs">
          <div className="flex min-w-[200px] flex-1 items-center gap-3">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <Sparkles className="size-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-900">
                <span>HRMS Setup Progress ({setupProgress.countryCode})</span>
                <span className="text-indigo-700">
                  {setupProgress.completedCount} / {setupProgress.totalSteps} verified
                </span>
              </div>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-indigo-100">
                <div
                  className="h-full rounded-full bg-indigo-600 transition-all"
                  style={{ width: `${Math.round((setupProgress.completedCount / Math.max(1, setupProgress.totalSteps)) * 100)}%` }}
                />
              </div>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => openHrmsTutorialHub('full-workflow')}
            className="h-7 border-indigo-300 bg-white px-3 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
          >
            Resume Setup Guide
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-3 border-b border-slate-200/80 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 text-white shadow-xs">
            <Sparkles className="size-4" />
          </div>
          <div className="flex min-w-0 flex-col">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-slate-900">
                {greeting}
                {currentUser?.name ? `, ${currentUser.name.split(' ')[0]}` : ''}
              </span>
              <span className="rounded-full border border-indigo-200/60 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                {roleLabel}
              </span>
            </div>
            <span className="truncate text-[11px] font-medium text-slate-500">
              {dateEyebrow} · {roleHint}
            </span>
          </div>
        </div>

        <div
          data-tour="dashboard-controls"
          className="flex flex-wrap shrink-0 items-center gap-2 self-start sm:self-auto"
        >
          {isAdminRole && (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={demoBusy !== null}
                onClick={handleClearHrmsData}
                className="h-8 border-rose-200 bg-white px-3 text-xs font-semibold text-rose-600 shadow-2xs hover:border-rose-300 hover:bg-rose-50"
              >
                {demoBusy === 'clear' ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                ) : (
                  <Trash2 className="mr-1.5 size-3.5" />
                )}
                <span>Clear HRMS Data</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={demoBusy !== null}
                onClick={handleLoadCameroonData}
                className="h-8 border-emerald-200 bg-emerald-50/80 px-3 text-xs font-semibold text-emerald-700 shadow-2xs hover:border-emerald-300 hover:bg-emerald-100"
              >
                {demoBusy === 'load' ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                ) : (
                  <Database className="mr-1.5 size-3.5" />
                )}
                <span>Load Cameroon Data</span>
              </Button>
            </>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => openHrmsTutorialHub('full-workflow')}
            className="h-8 border-indigo-200 bg-indigo-50/80 px-3 text-xs font-semibold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100"
          >
            <PlayCircle className="mr-1.5 size-3.5" />
            <span>Tutorial / Help &amp; Guide</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => router.push('/notifications')}
            className="h-8 px-3 text-xs font-semibold text-slate-700 shadow-2xs"
          >
            <Bell className="mr-1.5 size-3.5 text-slate-500" />
            <span>{notifications.filter((n) => !n.isRead).length} Alerts</span>
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={() =>
              router.push(isAdminRole ? '/employees' : isManager ? '/approvals' : '/tasks')
            }
            className="h-8 bg-indigo-600 px-3.5 text-xs font-semibold text-white shadow-2xs hover:bg-indigo-700"
          >
            <span>{isAdminRole ? 'Employee Directory' : isManager ? 'Approvals' : 'My Tasks'}</span>
            <ArrowUpRight className="ml-1 size-3.5" />
          </Button>
        </div>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {isAdminRole ? (
          <>
            <KpiCard tone="blue" label="Total Workforce" value={employees.length} sub="Across organization" icon={Users2} />
            <KpiCard tone="emerald" label="Present Today" value={presentCount} sub={`${attendanceRate}% attendance rate`} icon={UserCheck} />
            <KpiCard tone="rose" label="Absent / On Leave" value={absentCount} sub={`${pendingLeaveCount} pending leave(s)`} icon={UserX} />
            <KpiCard
              tone="amber"
              label="Pending Actions"
              value={pendingApprovalsCount + alerts.length}
              sub={`${alerts.length} action item(s)`}
              icon={Inbox}
            />
          </>
        ) : isManager ? (
          <>
            <KpiCard
              tone="blue"
              label="Team Members"
              value={pulse?.teamSize || teamMembers.length}
              sub="Direct / department team"
              icon={Users2}
            />
            <KpiCard
              tone="emerald"
              label="Team Present"
              value={pulse?.teamPresentCount ?? teamPresent}
              sub={`${pulse?.teamOnLeaveCount ?? teamOnLeave.length} on leave`}
              icon={UserCheck}
            />
            <KpiCard
              tone="amber"
              label="Pending Approvals"
              value={pulse?.pendingApprovalsCount ?? pendingApprovalsCount}
              sub={`${pendingLeaveCount} leave request(s)`}
              icon={Inbox}
            />
            <KpiCard
              tone="rose"
              label="Birthdays (14d)"
              value={pulseBirthdays.length}
              sub={pulseBirthdays[0]?.isToday ? `${pulseBirthdays[0].name} today` : 'Upcoming celebrations'}
              icon={Cake}
            />
          </>
        ) : (
          <>
            <KpiCard
              tone="indigo"
              label="Pending Tasks"
              value={myOpenTasks.length}
              sub="Assigned to you"
              icon={CheckSquare}
            />
            <KpiCard
              tone="emerald"
              label="Attendance Today"
              value={myTodayAttendance ? 'Marked' : 'Pending'}
              sub={myTodayAttendance ? 'Checked in today' : 'Not punched yet'}
              icon={UserCheck}
            />
            <KpiCard
              tone="amber"
              label="Upcoming Holidays"
              value={pulseHolidays.length}
              sub={pulseHolidays[0] ? pulseHolidays[0].name : 'Next 30 days'}
              icon={Palmtree}
            />
            <KpiCard
              tone="rose"
              label="On Leave Today"
              value={pulseOnLeave.length || onLeaveTodayFromStore.length}
              sub="Colleagues out today"
              icon={UserX}
            />
          </>
        )}
      </div>

      {/* ── Employee My Day ── */}
      {isEmployee && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="flex flex-col gap-5 lg:col-span-8">
            <SectionCard
              title="Pending tasks"
              titleAction={
                <Button variant="link" size="sm" className="h-auto p-0 text-xs font-semibold text-indigo-600" onClick={() => router.push('/tasks')}>
                  View all <ArrowUpRight className="ml-1 size-3.5" />
                </Button>
              }
            >
              <div className="divide-y divide-slate-100">
                {pulseTasks.length === 0 ? (
                  <p className="py-6 text-center text-xs font-medium text-slate-400">No open tasks — you are clear for today.</p>
                ) : (
                  pulseTasks.slice(0, 6).map((t: any) => (
                    <div key={t.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-900">{t.title}</p>
                        <p className="text-[11px] text-slate-400">
                          {t.dueDate ? `Due ${formatDate(t.dueDate)}` : 'No due date'} · {String(t.status || '').replace(/_/g, ' ')}
                        </p>
                      </div>
                      <SeverityBadge
                        level={
                          String(t.priority || 'Medium').charAt(0).toUpperCase() +
                          String(t.priority || 'medium').slice(1).toLowerCase()
                        }
                      />
                    </div>
                  ))
                )}
              </div>
            </SectionCard>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <SectionCard title="Holidays coming up">
                <div className="space-y-2.5">
                  {pulseHolidays.length === 0 ? (
                    <p className="py-4 text-center text-xs text-slate-400">No holidays in the next 30 days.</p>
                  ) : (
                    pulseHolidays.map((h: any) => (
                      <div key={h.id} className="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2.5">
                        <div className="flex size-9 shrink-0 flex-col items-center justify-center rounded-lg bg-white text-[10px] font-bold text-indigo-700 shadow-2xs">
                          <span>{new Date(h.date).toLocaleDateString('en-GB', { day: '2-digit' })}</span>
                          <span className="uppercase text-slate-400">
                            {new Date(h.date).toLocaleDateString('en-GB', { month: 'short' })}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-slate-900">{h.name}</p>
                          <p className="text-[11px] text-slate-500">{h.type || 'Holiday'}</p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </SectionCard>

              <SectionCard title="Who is on leave">
                <div className="space-y-2.5">
                  {(pulseOnLeave.length ? pulseOnLeave : onLeaveTodayFromStore.map((r) => ({
                    id: r.id,
                    name: employees.find((e) => e.id === r.employeeId)?.name || 'Employee',
                    department: employees.find((e) => e.id === r.employeeId)?.department || '—',
                    type: r.type,
                  }))).length === 0 ? (
                    <p className="py-4 text-center text-xs text-slate-400">Everyone is in today.</p>
                  ) : (
                    (pulseOnLeave.length
                      ? pulseOnLeave
                      : onLeaveTodayFromStore.map((r) => ({
                          id: r.id,
                          name: employees.find((e) => e.id === r.employeeId)?.name || 'Employee',
                          department: employees.find((e) => e.id === r.employeeId)?.department || '—',
                          type: r.type,
                        }))
                    ).slice(0, 6).map((l: any) => (
                      <div key={l.id} className="flex items-center justify-between gap-2 rounded-xl border border-amber-100 bg-amber-50/50 px-3 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-slate-900">{l.name}</p>
                          <p className="truncate text-[11px] text-slate-500">{l.department}</p>
                        </div>
                        <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-amber-700">
                          {l.type}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </SectionCard>
            </div>
          </div>

          <div className="flex flex-col gap-5 lg:col-span-4">
            <SectionCard title="Quick actions">
              <div className="grid grid-cols-2 gap-2">
                <QuickAction icon={Calendar} label="Apply leave" href="/leave" color="text-indigo-600" onClick={() => router.push('/leave')} />
                <QuickAction icon={UserCheck} label="Attendance" href="/attendance" color="text-emerald-600" onClick={() => router.push('/attendance')} />
                <QuickAction icon={CheckSquare} label="My tasks" href="/tasks" color="text-blue-600" onClick={() => router.push('/tasks')} />
                <QuickAction icon={FileText} label="Documents" href="/documents" color="text-slate-600" onClick={() => router.push('/documents')} />
                <QuickAction icon={Target} label="Performance" href="/performance" color="text-violet-600" onClick={() => router.push('/performance')} />
                <QuickAction icon={ClipboardList} label="Timesheets" href="/timesheets" color="text-amber-600" onClick={() => router.push('/timesheets')} />
              </div>
            </SectionCard>

            <CelebrationsDashboardWidget />

            <SectionCard title="Today at a glance">
              <div className="space-y-2 text-xs text-slate-600">
                <div className="flex justify-between">
                  <span>Review score</span>
                  <span className="font-bold text-slate-900">{myLatestCompletedReview?.metrics?.finalScore ?? '—'}%</span>
                </div>
                <div className="flex justify-between">
                  <span>Unread alerts</span>
                  <span className="font-bold text-slate-900">{notifications.filter((n) => !n.isRead).length}</span>
                </div>
                <div className="flex justify-between">
                  <span>Attendance</span>
                  <span className="font-bold text-slate-900">{myTodayAttendance ? 'Checked in' : 'Not yet'}</span>
                </div>
              </div>
            </SectionCard>
          </div>
        </div>
      )}

      {/* ── Manager dashboard ── */}
      {isManager && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="flex flex-col gap-5 lg:col-span-8">
            <SectionCard
              title="Team presence"
              titleAction={
                <span className="text-xs font-semibold text-slate-500">
                  {pulse?.teamPresentCount ?? teamPresent} present · {pulse?.teamOnLeaveCount ?? teamOnLeave.length} leave
                </span>
              }
            >
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {pulseTeamPresence.length === 0 ? (
                  <p className="col-span-full py-6 text-center text-xs text-slate-400">No team members mapped yet.</p>
                ) : (
                  pulseTeamPresence.slice(0, 10).map((m: any) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-white px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-900">{m.name}</p>
                        <p className="truncate text-[11px] text-slate-500">
                          {m.designation || '—'} · {m.department || '—'}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          m.status === 'PRESENT'
                            ? 'bg-emerald-50 text-emerald-700'
                            : m.status === 'ON_LEAVE'
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {m.status === 'ON_LEAVE' ? 'On leave' : m.status === 'PRESENT' ? 'Present' : 'Away'}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </SectionCard>

            <SectionCard
              title="Pending approvals"
              titleAction={
                <Button variant="link" size="sm" className="h-auto p-0 text-xs font-semibold text-indigo-600" onClick={() => router.push('/approvals')}>
                  Open inbox <ArrowUpRight className="ml-1 size-3.5" />
                </Button>
              }
            >
              <div className="divide-y divide-slate-100">
                {alerts.length === 0 ? (
                  <p className="py-6 text-center text-xs font-medium text-slate-400">No pending approvals right now.</p>
                ) : (
                  alerts.map((alert) => (
                    <div key={alert.id} className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0">
                      <div className="flex min-w-0 items-center gap-3">
                        <div
                          className={`flex size-7 shrink-0 items-center justify-center rounded-lg ${
                            alert.severity === 'High'
                              ? 'border border-rose-100 bg-rose-50 text-rose-600'
                              : 'border border-amber-100 bg-amber-50 text-amber-600'
                          }`}
                        >
                          <AlertTriangle className="size-3.5" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-slate-900">{alert.title}</p>
                          <p className="text-[11px] text-slate-400">
                            {alert.type} · {formatDate(alert.date)}
                          </p>
                        </div>
                      </div>
                      <Button
                        variant="outline"
                        size="xs"
                        className="ml-3 h-7 shrink-0 px-2.5 text-[11px]"
                        onClick={() => router.push(alert.type === 'Leave' ? '/leave' : '/approvals')}
                      >
                        Review
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </SectionCard>
          </div>

          <div className="flex flex-col gap-5 lg:col-span-4">
            <SectionCard title="Team birthdays">
              <div className="space-y-2.5">
                {pulseBirthdays.length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate-400">No birthdays in the next 14 days.</p>
                ) : (
                  pulseBirthdays.map((b: any) => (
                    <div
                      key={b.id}
                      className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${
                        b.isToday ? 'border-pink-200 bg-gradient-to-r from-pink-50 to-amber-50' : 'border-slate-100 bg-slate-50/70'
                      }`}
                    >
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white text-pink-600 shadow-2xs">
                        <Cake className="size-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-900">{b.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {b.isToday ? 'Today' : b.daysUntil === 1 ? 'Tomorrow' : `In ${b.daysUntil} days`}
                          {b.department ? ` · ${b.department}` : ''}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </SectionCard>

            <CelebrationsDashboardWidget />

            <SectionCard title="Quick actions">
              <div className="grid grid-cols-2 gap-2">
                <QuickAction icon={Inbox} label="Approvals" color="text-amber-600" onClick={() => router.push('/approvals')} />
                <QuickAction icon={Users2} label="Team" color="text-indigo-600" onClick={() => router.push('/employees')} />
                <QuickAction icon={BarLinkIcon} label="Reports" color="text-emerald-600" onClick={() => router.push('/reports')} />
                <QuickAction icon={Zap} label="Performance" color="text-violet-600" onClick={() => router.push('/performance')} />
              </div>
            </SectionCard>
          </div>
        </div>
      )}

      {/* ── HR / Admin (existing layout preserved) ── */}
      {isAdminRole && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="flex flex-col gap-5 lg:col-span-8">
            <SectionCard
              title="Priority Actions & Approvals"
              titleAction={
                <span className="text-xs font-semibold text-slate-500">
                  {alerts.length} actionable item{alerts.length === 1 ? '' : 's'}
                </span>
              }
            >
              <div className="flex flex-col divide-y divide-slate-100">
                {alerts.length === 0 ? (
                  <div className="py-6 text-center text-xs font-medium text-slate-400">
                    ✓ All systems clear. No urgent action items pending.
                  </div>
                ) : (
                  alerts.map((alert) => (
                    <div key={alert.id} className="group flex items-center justify-between py-2.5 first:pt-0 last:pb-0">
                      <div className="flex min-w-0 items-center gap-3">
                        <div
                          className={`flex size-7 shrink-0 items-center justify-center rounded-lg ${
                            alert.severity === 'High'
                              ? 'border border-rose-100 bg-rose-50 text-rose-600'
                              : 'border border-amber-100 bg-amber-50 text-amber-600'
                          }`}
                        >
                          <AlertTriangle className="size-3.5" />
                        </div>
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate text-xs font-bold text-slate-900">{alert.title}</span>
                          <span className="text-[11px] text-slate-400">
                            {alert.type} · Due {formatDate(alert.date)}
                          </span>
                        </div>
                      </div>
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => router.push(alert.type === 'Leave' ? '/leave' : '/tasks')}
                        className="ml-3 h-7 shrink-0 px-2.5 text-[11px]"
                      >
                        Review
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </SectionCard>

            <SectionCard
              title="Active Workforce Snapshot"
              noPadding
              titleAction={
                <Button
                  variant="link"
                  size="sm"
                  onClick={() => router.push('/employees')}
                  className="h-auto p-0 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                >
                  View All Employees <ArrowUpRight className="ml-1 size-3.5" />
                </Button>
              }
            >
              <DataTable<any>
                data={employees}
                columns={[
                  {
                    id: 'employee',
                    accessorKey: 'name',
                    header: 'Employee',
                    cell: ({ row }) => {
                      const name = row.name || `${row.firstName || ''} ${row.lastName || ''}`.trim() || 'Employee'
                      const initials = name
                        .split(' ')
                        .map((n: string) => n[0])
                        .join('')
                        .substring(0, 2)
                        .toUpperCase()
                      return (
                        <div className="flex items-center gap-2.5 py-1">
                          <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 text-xs font-bold text-white shadow-2xs">
                            {initials}
                          </div>
                          <div className="flex min-w-0 flex-col">
                            <span className="truncate text-xs font-bold text-slate-900">{name}</span>
                            <span className="truncate text-[11px] font-medium text-slate-400">{row.email || row.id}</span>
                          </div>
                        </div>
                      )
                    },
                  },
                  {
                    id: 'designation',
                    accessorKey: 'designation',
                    header: 'Role & Dept',
                    cell: ({ row }) => (
                      <div className="flex min-w-0 flex-col">
                        <span className="truncate text-xs font-semibold text-slate-800">{row.designation || 'Specialist'}</span>
                        <span className="truncate text-[11px] font-medium text-slate-400">{row.department || 'General'}</span>
                      </div>
                    ),
                  },
                  {
                    id: 'status',
                    accessorKey: 'status',
                    header: 'Status',
                    cell: ({ row }) => (
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          row.status === 'Active' || row.status === 'ACTIVE'
                            ? 'border border-emerald-200/80 bg-emerald-50 text-emerald-700'
                            : row.status === 'On Leave' || row.status === 'ON_LEAVE'
                              ? 'border border-amber-200/80 bg-amber-50 text-amber-700'
                              : 'border border-slate-200 bg-slate-100 text-slate-600'
                        }`}
                      >
                        <span
                          className={`size-1.5 rounded-full ${
                            row.status === 'Active' || row.status === 'ACTIVE'
                              ? 'bg-emerald-500'
                              : row.status === 'On Leave' || row.status === 'ON_LEAVE'
                                ? 'bg-amber-500'
                                : 'bg-slate-400'
                          }`}
                        />
                        {row.status}
                      </span>
                    ),
                  },
                  {
                    id: 'actions',
                    header: '',
                    width: 70,
                    cell: ({ row }) => (
                      <div className="flex items-center justify-end pr-2">
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => router.push(`/employees/${row.id}`)}
                          className="h-7 px-2 text-[11px] font-semibold text-indigo-600 hover:bg-indigo-50/60 hover:text-indigo-800"
                        >
                          View <ChevronRight className="ml-0.5 size-3" />
                        </Button>
                      </div>
                    ),
                  },
                ]}
                keyExtractor={(r) => r.id}
                pagination={{
                  page: workforcePagination.page,
                  perPage: workforcePagination.perPage,
                  total: workforcePagination.total,
                  onPageChange: workforcePagination.onPageChange,
                  onPerPageChange: workforcePagination.onPerPageChange,
                  perPageOptions: workforcePagination.perPageOptions,
                }}
              />
            </SectionCard>

            <SectionCard
              title="People analytics"
              titleAction={
                <Button variant="link" size="sm" className="h-auto p-0 text-xs font-semibold text-indigo-600" onClick={() => router.push('/reports')}>
                  Open dashboards <ArrowUpRight className="ml-1 size-3.5" />
                </Button>
              }
            >
              <p className="mb-3 text-xs text-slate-600">
                Attrition, headcount, cost and diversity trend charts with department filters live under Reports → People
                Analytics.
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Button variant="outline" size="sm" className="justify-start text-xs" onClick={() => router.push('/reports')}>
                  Attrition
                </Button>
                <Button variant="outline" size="sm" className="justify-start text-xs" onClick={() => router.push('/reports')}>
                  Headcount
                </Button>
                <Button variant="outline" size="sm" className="justify-start text-xs" onClick={() => router.push('/reports')}>
                  Cost
                </Button>
                <Button variant="outline" size="sm" className="justify-start text-xs" onClick={() => router.push('/reports')}>
                  Diversity
                </Button>
              </div>
            </SectionCard>
          </div>

          <div className="flex flex-col gap-5 lg:col-span-4">
            <CelebrationsDashboardWidget />

            <SectionCard title="Operational Health">
              <div className="flex flex-col gap-3.5">
                <div className="flex flex-col gap-1.5 border-b border-slate-100 pb-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-600">Daily Attendance Rate</span>
                    <span className="font-bold text-slate-900">{attendanceRate}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${attendanceRate}%` }} />
                  </div>
                </div>
                <div className="flex flex-col gap-1.5 border-b border-slate-100 pb-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-600">Task Completion Rate</span>
                    <span className="font-bold text-slate-900">{taskCompletionRate}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-indigo-500 transition-all" style={{ width: `${taskCompletionRate}%` }} />
                  </div>
                </div>
                <div className="flex items-center justify-between pt-0.5 text-xs">
                  <span className="font-semibold text-slate-600">Completed Performance Reviews</span>
                  <span className="font-bold text-slate-900">{completedReviews.length}</span>
                </div>
              </div>
            </SectionCard>

            <SectionCard title="Quick Actions">
              <div className="grid grid-cols-2 gap-2">
                <QuickAction icon={Calendar} label="Apply Leave" color="text-indigo-600" onClick={() => router.push('/leave')} />
                <QuickAction icon={UserCheck} label="Time Logs" color="text-emerald-600" onClick={() => router.push('/attendance')} />
                <QuickAction icon={FileText} label="Documents" color="text-blue-600" onClick={() => router.push('/documents')} />
                <QuickAction icon={Users2} label="Org Chart" color="text-purple-600" onClick={() => router.push('/org-chart')} />
              </div>
            </SectionCard>
          </div>
        </div>
      )}
    </div>
  )
}

function KpiCard({
  tone,
  label,
  value,
  sub,
  icon: Icon,
}: {
  tone: 'blue' | 'emerald' | 'rose' | 'amber' | 'indigo'
  label: string
  value: string | number
  sub: string
  icon: React.ComponentType<{ className?: string }>
}) {
  const card = {
    blue: 'from-blue-50/90 via-white to-blue-50/40 border-blue-200/80',
    emerald: 'from-emerald-50/90 via-white to-teal-50/40 border-emerald-200/80',
    rose: 'from-rose-50/90 via-white to-pink-50/40 border-rose-200/80',
    amber: 'from-amber-50/90 via-white to-orange-50/40 border-amber-200/80',
    indigo: 'from-indigo-50/90 via-white to-indigo-50/40 border-indigo-200/80',
  }[tone]
  const labelColor = {
    blue: 'text-blue-700',
    emerald: 'text-emerald-800',
    rose: 'text-rose-800',
    amber: 'text-amber-800',
    indigo: 'text-indigo-700',
  }[tone]
  const iconColor = {
    blue: 'text-blue-600 border-blue-100',
    emerald: 'text-emerald-600 border-emerald-100',
    rose: 'text-rose-600 border-rose-100',
    amber: 'text-amber-600 border-amber-100',
    indigo: 'text-indigo-600 border-indigo-100',
  }[tone]
  const subColor = {
    blue: 'text-blue-600/90',
    emerald: 'text-emerald-700/90',
    rose: 'text-rose-700/90',
    amber: 'text-amber-700/90',
    indigo: 'text-indigo-600/90',
  }[tone]

  return (
    <div className={`flex items-center justify-between rounded-2xl border bg-gradient-to-br p-4 shadow-2xs ${card}`}>
      <div className="flex flex-col">
        <span className={`text-[11px] font-bold uppercase tracking-wider ${labelColor}`}>{label}</span>
        <span className="mt-0.5 text-2xl font-black text-slate-900">{value}</span>
        <span className={`text-[11px] font-medium ${subColor}`}>{sub}</span>
      </div>
      <div className={`flex size-11 shrink-0 items-center justify-center rounded-2xl border bg-white/95 shadow-2xs ${iconColor}`}>
        <Icon className="size-5" />
      </div>
    </div>
  )
}

function QuickAction({
  icon: Icon,
  label,
  color,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>
  label: string
  color: string
  href?: string
  onClick: () => void
}) {
  return (
    <Button variant="outline" size="sm" onClick={onClick} className="h-8.5 justify-start text-xs font-semibold">
      <Icon className={`mr-1.5 size-3.5 ${color}`} />
      {label}
    </Button>
  )
}

function BarLinkIcon({ className }: { className?: string }) {
  return <Target className={className} />
}
