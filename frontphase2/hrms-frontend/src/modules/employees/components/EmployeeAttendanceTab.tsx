'use client'

import { hrmsAlert, hrmsConfirm } from '@/shared/HrmsDialogHost'
import * as React from 'react'
import { AttendanceLogsTable } from '../../attendance/components/AttendanceLogsTable'
import { useStore } from '@/store/StoreProvider'
import { SectionCard, Button, Input } from '@hryantra/ui'
import { Laptop, Plus, CalendarDays, List, ChevronLeft, ChevronRight } from 'lucide-react'
import { api } from '@/shared/api'
import { AttendanceRecord, AttendanceStatus } from '../../attendance/types'

interface EmployeeAttendanceTabProps {
  employeeId: string
}

const STATUS_TO_API: Record<AttendanceStatus, string> = {
  Present: 'PRESENT',
  Late: 'LATE',
  'Half-day': 'HALFDAY',
  Absent: 'ABSENT',
  'On Leave': 'ABSENT',
}

function toLocalInput(iso?: string | null) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function pad2(n: number) {
  return String(n).padStart(2, '0')
}

function toDateKey(d: Date) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

function fmtShortTime(iso?: string | null) {
  if (!iso) return '--'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '--'
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
}

const STATUS_CELL_STYLES: Record<string, { cell: string; badge: string; label: string }> = {
  Present: { cell: 'bg-emerald-50/70 border-emerald-200', badge: 'bg-emerald-100 text-emerald-800', label: 'PRESENT' },
  Late: { cell: 'bg-amber-50/80 border-amber-200', badge: 'bg-amber-100 text-amber-800', label: 'LATE' },
  'Half-day': { cell: 'bg-sky-50/80 border-sky-200', badge: 'bg-sky-100 text-sky-800', label: 'HALF-DAY' },
  Absent: { cell: 'bg-rose-50/80 border-rose-200', badge: 'bg-rose-100 text-rose-800', label: 'ABSENT' },
  'On Leave': { cell: 'bg-violet-50/80 border-violet-200', badge: 'bg-violet-100 text-violet-800', label: 'LEAVE' },
  Holiday: { cell: 'bg-indigo-50/60 border-indigo-200', badge: 'bg-indigo-100 text-indigo-800', label: 'HOLIDAY' },
}

export function EmployeeAttendanceTab({ employeeId }: EmployeeAttendanceTabProps) {
  const { attendanceRecords, holidays, leaveRequests, currentUserRole, hasAction, refreshAttendance } = useStore()
  const canEdit = currentUserRole === 'HR' || currentUserRole === 'Superadmin' || currentUserRole === 'Manager' || hasAction('employees_edit')

  const [viewMode, setViewMode] = React.useState<'calendar' | 'list'>('calendar')
  const [calMonth, setCalMonth] = React.useState<Date>(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), 1)
  })

  const [webPunchAllowed, setWebPunchAllowed] = React.useState<boolean>(true)
  const [loading, setLoading] = React.useState<boolean>(true)
  const [updating, setUpdating] = React.useState<boolean>(false)
  const [toast, setToast] = React.useState<string | null>(null)
  const [editorOpen, setEditorOpen] = React.useState(false)
  const [editing, setEditing] = React.useState<AttendanceRecord | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [form, setForm] = React.useState({
    date: new Date().toISOString().slice(0, 10),
    checkIn: '',
    checkOut: '',
    status: 'Present' as AttendanceStatus,
    remark: '',
  })

  React.useEffect(() => {
    let mounted = true
    api.attendance.getWebPunchPermission(employeeId)
      .then((res: any) => {
        if (mounted && res?.data) {
          setWebPunchAllowed(Boolean(res.data.allowed))
        }
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setLoading(false)
      })
    return () => {
      mounted = false
    }
  }, [employeeId])

  const handleToggle = async () => {
    if (!canEdit || updating) return
    const nextState = !webPunchAllowed
    setWebPunchAllowed(nextState)
    setUpdating(true)
    setToast(null)

    try {
      await api.attendance.setWebPunchPermission({
        employeeId,
        allowed: nextState,
      })
      setToast(`Web Clock-In ${nextState ? 'ENABLED' : 'RESTRICTED'} for this employee`)
      setTimeout(() => setToast(null), 3000)
    } catch {
      setWebPunchAllowed(!nextState)
      setToast('Failed to update permission')
      setTimeout(() => setToast(null), 3000)
    } finally {
      setUpdating(false)
    }
  }

  const userLogs = React.useMemo(() => {
    return attendanceRecords.filter(r => r.employeeId === employeeId)
  }, [attendanceRecords, employeeId])

  const logsByDate = React.useMemo(() => {
    const map = new Map<string, AttendanceRecord>()
    for (const r of userLogs) {
      const key = String(r.date || '').slice(0, 10)
      if (key && !map.has(key)) map.set(key, r)
    }
    return map
  }, [userLogs])

  const holidaysByDate = React.useMemo(() => {
    const map = new Map<string, any>()
    for (const h of holidays || []) {
      const key = String(h?.date || '').slice(0, 10)
      if (key && !map.has(key)) map.set(key, h)
    }
    return map
  }, [holidays])

  const leavesByDate = React.useMemo(() => {
    const map = new Map<string, any>()
    for (const lv of leaveRequests || []) {
      if (lv.employeeId !== employeeId) continue
      const st = String(lv.status || '').toUpperCase()
      if (st !== 'APPROVED') continue
      const s = new Date(lv.startDate)
      const e = new Date(lv.endDate)
      if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) continue
      const cur = new Date(s.getFullYear(), s.getMonth(), s.getDate())
      const end = new Date(e.getFullYear(), e.getMonth(), e.getDate())
      let guard = 0
      while (cur <= end && guard < 120) {
        map.set(toDateKey(cur), lv)
        cur.setDate(cur.getDate() + 1)
        guard++
      }
    }
    return map
  }, [leaveRequests, employeeId])

  const calData = React.useMemo(() => {
    const year = calMonth.getFullYear()
    const month = calMonth.getMonth()
    const firstDay = new Date(year, month, 1).getDay()
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const cells: Array<{ dateKey: string | null; day: number | null; isWeekend: boolean }> = []
    for (let i = 0; i < firstDay; i++) cells.push({ dateKey: null, day: null, isWeekend: false })
    for (let d = 1; d <= daysInMonth; d++) {
      const dt = new Date(year, month, d)
      const dow = dt.getDay()
      cells.push({ dateKey: toDateKey(dt), day: d, isWeekend: dow === 0 || dow === 6 })
    }
    while (cells.length % 7 !== 0) cells.push({ dateKey: null, day: null, isWeekend: false })

    const counts = { Present: 0, Late: 0, 'Half-day': 0, Absent: 0, Leave: 0, Holiday: 0 }
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${year}-${pad2(month + 1)}-${pad2(d)}`
      const rec = logsByDate.get(key)
      if (rec) {
        if (rec.status === 'Present') counts.Present++
        else if (rec.status === 'Late') counts.Late++
        else if (rec.status === 'Half-day') counts['Half-day']++
        else if (rec.status === 'Absent') counts.Absent++
        else if (rec.status === 'On Leave') counts.Leave++
      } else if (leavesByDate.has(key)) {
        counts.Leave++
      } else if (holidaysByDate.has(key)) {
        counts.Holiday++
      }
    }
    return { cells, counts, daysInMonth }
  }, [calMonth, logsByDate, leavesByDate, holidaysByDate])

  const todayKey = toDateKey(new Date())

  const openCreate = (prefillDate?: string) => {
    setEditing(null)
    setForm({
      date: prefillDate || new Date().toISOString().slice(0, 10),
      checkIn: '',
      checkOut: '',
      status: 'Present',
      remark: '',
    })
    setEditorOpen(true)
  }

  const openEdit = (record: AttendanceRecord) => {
    setEditing(record)
    setForm({
      date: record.date,
      checkIn: toLocalInput(record.checkIn),
      checkOut: toLocalInput(record.checkOut),
      status: record.status,
      remark: record.approvalRemark || '',
    })
    setEditorOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const payload = {
        date: form.date,
        checkInTime: form.checkIn ? new Date(form.checkIn).toISOString() : undefined,
        checkOutTime: form.checkOut ? new Date(form.checkOut).toISOString() : null,
        status: STATUS_TO_API[form.status] || 'PRESENT',
        rejectionReason: form.remark || null,
        punchMode: 'manual',
      }
      if (editing) {
        await api.attendance.correctRecord(editing.id, payload)
      } else {
        await api.attendance.createManual({ employeeId, ...payload })
      }
      await refreshAttendance()
      setEditorOpen(false)
    } catch (err: any) {
      hrmsAlert(err?.message || 'Failed to save attendance record')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (record: AttendanceRecord) => {
    if (!await hrmsConfirm(`Delete attendance for ${record.date}?`)) return
    try {
      await api.attendance.deleteRecord(record.id)
      await refreshAttendance()
    } catch (err: any) {
      hrmsAlert(err?.message || 'Failed to delete attendance record')
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <SectionCard title="Web Clock-In Access & Punch Policy">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-1">
          <div className="flex items-start gap-3">
            <div className="size-10 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center shrink-0 mt-0.5 border border-purple-200">
              <Laptop className="size-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-bold text-slate-900">
                  Browser Web Punch Permission
                </h4>
                <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold border ${
                  webPunchAllowed
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-slate-100 text-slate-700 border-slate-200'
                }`}>
                  <span className={`size-1.5 rounded-full ${webPunchAllowed ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                  {loading ? 'Checking...' : webPunchAllowed ? 'Allowed' : 'Restricted'}
                </span>
                {toast && (
                  <span className="text-xs font-semibold text-purple-700 animate-in fade-in">
                    {toast}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-1 max-w-xl">
                Allow this employee to punch daily attendance, lunch, and tea breaks directly from their web browser on authorized office IP or GPS radius.
              </p>
            </div>
          </div>

          {canEdit && (
            <div className="flex items-center gap-2.5 shrink-0 sm:self-center">
              <button
                type="button"
                role="switch"
                aria-checked={webPunchAllowed}
                disabled={updating || loading}
                onClick={handleToggle}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden disabled:opacity-50 ${
                  webPunchAllowed ? 'bg-purple-600' : 'bg-slate-300'
                }`}
                title={`Click to ${webPunchAllowed ? 'restrict' : 'enable'} web clock-in`}
              >
                <span
                  className={`pointer-events-none inline-block size-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                    webPunchAllowed ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
              <span className="text-xs font-semibold text-slate-700">
                {webPunchAllowed ? 'Enabled' : 'Disabled'}
              </span>
            </div>
          )}
        </div>
      </SectionCard>

      <SectionCard
        title="Attendance Logs"
        titleAction={
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Attendance view mode"
              className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5"
            >
              <button
                type="button"
                onClick={() => setViewMode('calendar')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                  viewMode === 'calendar'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CalendarDays className="size-3.5" /> Calendar
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                  viewMode === 'list'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <List className="size-3.5" /> List
              </button>
            </div>
            {canEdit && (
              <Button size="sm" onClick={() => openCreate()} className="text-xs h-8">
                <Plus className="size-3.5 mr-1" /> Add Record
              </Button>
            )}
          </div>
        }
      >
        {viewMode === 'calendar' ? (
          <div className="space-y-4">
            {/* Month Toolbar + Summary Badges */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCalMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))}
                  className="inline-flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  title="Previous month"
                >
                  <ChevronLeft className="size-4" />
                </button>
                <span className="min-w-[140px] text-center text-sm font-bold text-slate-900">
                  {calMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                </span>
                <button
                  type="button"
                  onClick={() => setCalMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))}
                  className="inline-flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  title="Next month"
                >
                  <ChevronRight className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date()
                    setCalMonth(new Date(now.getFullYear(), now.getMonth(), 1))
                  }}
                  className="ml-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Today
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-emerald-800">
                  Present: {calData.counts.Present}
                </span>
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-amber-800">
                  Late: {calData.counts.Late}
                </span>
                <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-sky-800">
                  Half-day: {calData.counts['Half-day']}
                </span>
                <span className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-rose-800">
                  Absent: {calData.counts.Absent}
                </span>
                <span className="rounded-full border border-violet-200 bg-violet-50 px-2.5 py-0.5 text-violet-800">
                  Leave: {calData.counts.Leave}
                </span>
                <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-indigo-800">
                  Holiday: {calData.counts.Holiday}
                </span>
              </div>
            </div>

            {/* 7-column Calendar Grid */}
            <div className="overflow-x-auto">
              <div className="min-w-[680px]">
                <div className="grid grid-cols-7 gap-1.5 mb-1.5 text-center text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                    <div key={d} className="py-1">{d}</div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1.5">
                  {calData.cells.map((cell, idx) => {
                    if (!cell.dateKey || cell.day === null) {
                      return <div key={`empty-${idx}`} className="min-h-[82px] rounded-xl bg-slate-50/50 border border-dashed border-slate-100" />
                    }
                    const rec = logsByDate.get(cell.dateKey)
                    const hol = holidaysByDate.get(cell.dateKey)
                    const lv = leavesByDate.get(cell.dateKey)
                    const isToday = cell.dateKey === todayKey

                    const effectiveStatus = rec
                      ? rec.status
                      : lv
                        ? 'On Leave'
                        : hol
                          ? 'Holiday'
                          : null
                    const style = effectiveStatus ? STATUS_CELL_STYLES[effectiveStatus] : null
                    const isPending = rec?.approvalStatus === 'Pending'

                    return (
                      <button
                        key={cell.dateKey}
                        type="button"
                        onClick={() => {
                          if (!canEdit) return
                          if (rec) openEdit(rec)
                          else openCreate(cell.dateKey!)
                        }}
                        title={
                          rec
                            ? `${rec.status} · ${fmtShortTime(rec.checkIn)} – ${fmtShortTime(rec.checkOut)}${rec.approvalRemark ? ` · ${rec.approvalRemark}` : ''}`
                            : hol
                              ? `Holiday: ${hol.name}`
                              : lv
                                ? `Approved Leave: ${lv.type || 'Leave'}`
                                : canEdit
                                  ? `Click to add attendance for ${cell.dateKey}`
                                  : cell.dateKey
                        }
                        className={`flex min-h-[82px] flex-col justify-between rounded-xl border p-2 text-left transition ${
                          style
                            ? style.cell
                            : cell.isWeekend
                              ? 'border-slate-100 bg-slate-50/80'
                              : 'border-slate-200/80 bg-white'
                        } ${isToday ? 'ring-2 ring-indigo-500 ring-offset-1' : ''} ${
                          canEdit ? 'cursor-pointer hover:shadow-sm hover:border-indigo-300' : 'cursor-default'
                        }`}
                      >
                        <div className="flex w-full items-center justify-between gap-1">
                          <span
                            className={`inline-flex size-5 items-center justify-center rounded-full text-[11px] font-bold ${
                              isToday ? 'bg-indigo-600 text-white' : 'text-slate-700'
                            }`}
                          >
                            {cell.day}
                          </span>
                          {isPending && (
                            <span
                              className="rounded bg-amber-200 px-1 py-0.2 text-[8px] font-bold text-amber-900"
                              title="Approval pending"
                            >
                              PEND
                            </span>
                          )}
                        </div>

                        <div className="mt-1 space-y-0.5">
                          {style && (
                            <span className={`inline-block rounded px-1.5 py-0.5 text-[9px] font-bold tracking-wide ${style.badge}`}>
                              {style.label}
                            </span>
                          )}
                          {rec ? (
                            <p className="truncate text-[10px] font-medium tabular-nums text-slate-600">
                              {fmtShortTime(rec.checkIn)} – {fmtShortTime(rec.checkOut)}
                            </p>
                          ) : lv ? (
                            <p className="truncate text-[10px] text-violet-700 font-medium">{lv.type || 'Leave'}</p>
                          ) : hol ? (
                            <p className="truncate text-[10px] text-indigo-700 font-medium">{hol.name}</p>
                          ) : cell.isWeekend ? (
                            <p className="text-[9px] text-slate-400">Weekend</p>
                          ) : null}
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>

            <p className="text-[11px] text-slate-500">
              {canEdit
                ? 'Click any date to edit an existing log or add a new attendance record.'
                : 'Showing monthly attendance, approved leaves, and company holidays.'}
            </p>
          </div>
        ) : (
          <AttendanceLogsTable
            records={userLogs}
            onEdit={canEdit ? openEdit : undefined}
            onDelete={canEdit ? handleDelete : undefined}
          />
        )}
      </SectionCard>

      {editorOpen && (
        <div className="fixed inset-0 z-[200] flex justify-end bg-slate-900/25">
          <div className="h-full w-full max-w-md bg-white shadow-xl flex flex-col overflow-hidden border-l border-indigo-100/70">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <h3 className="text-base font-bold text-slate-900">{editing ? 'Edit attendance' : 'Add attendance'}</h3>
              <button type="button" className="text-slate-400 hover:text-slate-700" onClick={() => setEditorOpen(false)}>✕</button>
            </div>
            <form onSubmit={handleSave} className="flex flex-col gap-4 p-5 overflow-y-auto">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-500">Date</label>
                <Input type="date" required value={form.date} onChange={(e) => setForm((p) => ({ ...p, date: e.target.value }))} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-500">Check in</label>
                <Input type="datetime-local" value={form.checkIn} onChange={(e) => setForm((p) => ({ ...p, checkIn: e.target.value }))} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-500">Check out</label>
                <Input type="datetime-local" value={form.checkOut} onChange={(e) => setForm((p) => ({ ...p, checkOut: e.target.value }))} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-500">Status</label>
                <select
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  value={form.status}
                  onChange={(e) => setForm((p) => ({ ...p, status: e.target.value as AttendanceStatus }))}
                >
                  <option value="Present">Present</option>
                  <option value="Late">Late</option>
                  <option value="Half-day">Half-day</option>
                  <option value="Absent">Absent</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-500">Remark</label>
                <Input value={form.remark} onChange={(e) => setForm((p) => ({ ...p, remark: e.target.value }))} />
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <Button type="button" variant="outline" onClick={() => setEditorOpen(false)} disabled={saving}>Cancel</Button>
                <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save record'}</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
