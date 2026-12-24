'use client'

import { hrmsAlert, hrmsConfirm } from '@/shared/HrmsDialogHost'
import * as React from 'react'
import { AttendanceLogsTable } from '../../attendance/components/AttendanceLogsTable'
import { useStore } from '@/store/StoreProvider'
import { SectionCard, Button, Input } from '@hryantra/ui'
import { Laptop, Plus } from 'lucide-react'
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

export function EmployeeAttendanceTab({ employeeId }: EmployeeAttendanceTabProps) {
  const { attendanceRecords, currentUserRole, hasAction, refreshAttendance } = useStore()
  const canEdit = currentUserRole === 'HR' || currentUserRole === 'Superadmin' || currentUserRole === 'Manager' || hasAction('employees_edit')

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

  const openCreate = () => {
    setEditing(null)
    setForm({
      date: new Date().toISOString().slice(0, 10),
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
          canEdit ? (
            <Button size="sm" onClick={openCreate} className="text-xs h-8">
              <Plus className="size-3.5 mr-1" /> Add Record
            </Button>
          ) : undefined
        }
      >
        <AttendanceLogsTable
          records={userLogs}
          onEdit={canEdit ? openEdit : undefined}
          onDelete={canEdit ? handleDelete : undefined}
        />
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
