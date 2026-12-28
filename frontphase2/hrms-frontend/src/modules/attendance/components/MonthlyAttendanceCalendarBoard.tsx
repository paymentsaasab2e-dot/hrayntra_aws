"use client"

import * as React from 'react'
import { Button, Spinner } from '@hryantra/ui'
import { api } from '@/shared/api'
import { useStore } from '@/store/StoreProvider'
import { useDataSync } from '@/shared/events'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  RefreshCw,
  Search,
  AlertCircle,
  X,
} from 'lucide-react'

interface DayHeader {
  day: number
  dateStr: string
  dayName: string
  isSunday: boolean
  isSaturday: boolean
  isHoliday: boolean
  holidayName: string | null
}

interface MusterCell {
  dateStr: string
  statusCode: string
  label: string
  isWorked: boolean
}

interface MusterRow {
  id: string
  employeeId: string
  name: string
  department: string
  designation: string
  cells: MusterCell[]
  summary: {
    totalDaysInMonth: number
    totalPresent: number
    totalWfh: number
    totalOd: number
    totalLeaves: number
    totalWeeklyOffs: number
    totalHolidays: number
    totalAbsent: number
    payableDays: number
  }
}

interface MusterData {
  year: number
  month: number
  monthLabel: string
  daysInMonth: number
  daysHeader: DayHeader[]
  rows: MusterRow[]
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

const STATUS_STYLES: Record<string, string> = {
  P: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  Lt: 'bg-amber-100 text-amber-800 border-amber-200',
  HD: 'bg-orange-100 text-orange-800 border-orange-200',
  A: 'bg-rose-100 text-rose-700 border-rose-200',
  WFH: 'bg-cyan-100 text-cyan-800 border-cyan-200',
  OD: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  WO: 'bg-slate-100 text-slate-500 border-slate-200',
  H: 'bg-purple-100 text-purple-800 border-purple-200',
  '-': 'bg-white text-slate-300 border-slate-100',
}

function getCellStyle(code: string) {
  if (STATUS_STYLES[code]) return STATUS_STYLES[code]
  // Leave codes like CL, SL, EL, L, etc.
  if (code.startsWith('L') || ['CL', 'SL', 'EL', 'ML', 'PL', 'LOP'].includes(code)) {
    return 'bg-sky-100 text-sky-800 border-sky-200'
  }
  return 'bg-slate-50 text-slate-700 border-slate-200'
}

const LEGEND_ITEMS = [
  { code: 'P', label: 'Present' },
  { code: 'Lt', label: 'Late' },
  { code: 'HD', label: 'Half Day' },
  { code: 'A', label: 'Absent' },
  { code: 'WFH', label: 'WFH' },
  { code: 'OD', label: 'On Duty' },
  { code: 'L', label: 'Leave' },
  { code: 'WO', label: 'Week Off' },
  { code: 'H', label: 'Holiday' },
]

export function MonthlyAttendanceCalendarBoard() {
  const { attendanceRecords, holidays: storeHolidays } = useStore()
  const now = React.useMemo(() => new Date(), [])
  const [selectedYear, setSelectedYear] = React.useState(now.getFullYear())
  const [selectedMonth, setSelectedMonth] = React.useState(now.getMonth() + 1)
  const [departmentFilter, setDepartmentFilter] = React.useState('ALL')
  const [searchQuery, setSearchQuery] = React.useState('')

  const [data, setData] = React.useState<MusterData | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [selectedCell, setSelectedCell] = React.useState<{
    row: MusterRow
    cell: MusterCell
  } | null>(null)

  const todayStr = React.useMemo(() => {
    const t = new Date()
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
  }, [])

  const fetchMuster = React.useCallback(async () => {
    try {
      setLoading(true)
      setError(null)
      const res = await api.attendance.getMusterRoll({
        year: selectedYear,
        month: selectedMonth,
        department: departmentFilter !== 'ALL' ? departmentFilter : undefined,
      })
      if (res?.success && res.data) {
        setData(res.data)
      } else {
        throw new Error(res?.message || 'Failed to load monthly attendance calendar')
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load monthly attendance calendar')
    } finally {
      setLoading(false)
    }
  }, [selectedYear, selectedMonth, departmentFilter])

  React.useEffect(() => {
    void fetchMuster()
  }, [fetchMuster])

  useDataSync(['attendance', 'leave', 'roster'], () => {
    void fetchMuster()
  })

  const handlePrevMonth = () => {
    if (selectedMonth === 1) {
      setSelectedYear((y) => y - 1)
      setSelectedMonth(12)
    } else {
      setSelectedMonth((m) => m - 1)
    }
    setSelectedCell(null)
  }

  const handleNextMonth = () => {
    if (selectedMonth === 12) {
      setSelectedYear((y) => y + 1)
      setSelectedMonth(1)
    } else {
      setSelectedMonth((m) => m + 1)
    }
    setSelectedCell(null)
  }

  const handleToday = () => {
    const t = new Date()
    setSelectedYear(t.getFullYear())
    setSelectedMonth(t.getMonth() + 1)
    setSelectedCell(null)
  }

  const departments = React.useMemo(() => {
    const set = new Set<string>()
    ;(data?.rows || []).forEach((r) => {
      if (r.department) set.add(r.department)
    })
    return Array.from(set).sort()
  }, [data])

  const filteredRows = React.useMemo(() => {
    const rows = data?.rows || []
    const q = searchQuery.trim().toLowerCase()
    if (!q) return rows
    return rows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.employeeId.toLowerCase().includes(q) ||
        (r.department || '').toLowerCase().includes(q) ||
        (r.designation || '').toLowerCase().includes(q)
    )
  }, [data, searchQuery])

  const totals = React.useMemo(() => {
    return filteredRows.reduce(
      (acc, row) => {
        acc.present += row.summary.totalPresent || 0
        acc.absent += row.summary.totalAbsent || 0
        acc.leaves += row.summary.totalLeaves || 0
        acc.wfhOd += (row.summary.totalWfh || 0) + (row.summary.totalOd || 0)
        acc.holidays += row.summary.totalHolidays || 0
        return acc
      },
      { present: 0, absent: 0, leaves: 0, wfhOd: 0, holidays: 0 }
    )
  }, [filteredRows])

  const monthHolidays = React.useMemo(() => {
    const map = new Map<string, string>()
    ;(data?.daysHeader || []).forEach((d) => {
      if (d.isHoliday && d.holidayName) map.set(d.dateStr, d.holidayName)
    })
    const prefix = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-`
    ;(storeHolidays || []).forEach((h: any) => {
      const key = String(h?.date || '').slice(0, 10)
      if (key.startsWith(prefix) && h?.name && !map.has(key)) {
        map.set(key, h.name)
      }
    })
    return Array.from(map.entries())
      .map(([dateStr, name]) => ({ dateStr, name }))
      .sort((a, b) => a.dateStr.localeCompare(b.dateStr))
  }, [data, storeHolidays, selectedYear, selectedMonth])

  const selectedPunch = React.useMemo(() => {
    if (!selectedCell) return null
    return attendanceRecords.find(
      (rec) =>
        (rec.employeeId === selectedCell.row.employeeId || rec.employeeId === selectedCell.row.id) &&
        rec.date === selectedCell.cell.dateStr
    ) || null
  }, [selectedCell, attendanceRecords])

  const handleExportCsv = () => {
    if (!data || !filteredRows.length) return
    const headers = [
      'Employee',
      'Employee ID',
      'Department',
      ...data.daysHeader.map((d) => `${d.dateStr} (${d.dayName})`),
      'Present',
      'Absent',
      'Leaves',
      'Week Offs',
      'Holidays',
      'Payable Days',
    ]
    const lines = filteredRows.map((r) => [
      `"${r.name}"`,
      `"${r.employeeId}"`,
      `"${r.department || ''}"`,
      ...r.cells.map((c) => `"${c.statusCode}"`),
      r.summary.totalPresent,
      r.summary.totalAbsent,
      r.summary.totalLeaves,
      r.summary.totalWeeklyOffs,
      r.summary.totalHolidays,
      r.summary.payableDays,
    ].join(','))
    const blob = new Blob([[headers.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `attendance-calendar-${selectedYear}-${String(selectedMonth).padStart(2, '0')}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Header & Controls */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-[#101B35]">
              <CalendarDays className="size-5 text-[#3867ff]" />
              <span>Monthly Attendance Calendar</span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Full-month daily attendance view for every employee. Click any day cell for punch details.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Month Stepper */}
            <div className="flex items-center rounded-xl border border-slate-200 bg-white px-1.5 py-1 shadow-2xs">
              <button
                type="button"
                onClick={handlePrevMonth}
                className="rounded-lg p-1 text-slate-600 hover:bg-slate-100 cursor-pointer"
                title="Previous Month"
              >
                <ChevronLeft className="size-4" />
              </button>
              <span className="min-w-[130px] px-2 text-center text-xs font-bold text-[#101B35]">
                {MONTH_NAMES[selectedMonth - 1]} {selectedYear}
              </span>
              <button
                type="button"
                onClick={handleNextMonth}
                className="rounded-lg p-1 text-slate-600 hover:bg-slate-100 cursor-pointer"
                title="Next Month"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>

            <Button variant="outline" size="sm" onClick={handleToday} className="h-8 text-xs">
              Today
            </Button>
            <Button variant="outline" size="sm" onClick={handleExportCsv} disabled={!filteredRows.length} className="h-8 text-xs">
              <Download className="mr-1 size-3.5" />
              Export CSV
            </Button>
            <button
              type="button"
              onClick={fetchMuster}
              className="rounded-xl border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
              title="Refresh"
            >
              <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Filters & Legend */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-52">
              <Search className="absolute left-2.5 top-2 size-3.5 text-slate-400" />
              <input
                type="text"
                placeholder="Search employee or ID..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#3867ff] focus:outline-none"
              />
            </div>

            <select
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 focus:border-[#3867ff] focus:outline-none"
            >
              <option value="ALL">All Departments</option>
              {departments.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
            {LEGEND_ITEMS.map((item) => (
              <span
                key={item.code}
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-semibold ${getCellStyle(item.code)}`}
              >
                <span className="font-bold">{item.code}</span>
                <span className="opacity-80">{item.label}</span>
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Summary Strip */}
      {data && (
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700 shadow-2xs">
          <span>Employees: <strong className="text-[#101B35]">{filteredRows.length}</strong></span>
          <span className="text-emerald-700">Present Days: <strong>{totals.present}</strong></span>
          <span className="text-cyan-700">WFH / OD: <strong>{totals.wfhOd}</strong></span>
          <span className="text-sky-700">Leave Days: <strong>{totals.leaves}</strong></span>
          <span className="text-purple-700">Holidays: <strong>{monthHolidays.length}</strong></span>
          <span className="text-rose-700">Absent Days: <strong>{totals.absent}</strong></span>
        </div>
      )}

      {/* Holidays in this Month */}
      {monthHolidays.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-purple-200 bg-purple-50/70 px-4 py-2.5 text-xs text-purple-900">
          <span className="font-bold">Holidays this month:</span>
          {monthHolidays.map((h) => (
            <span
              key={h.dateStr}
              className="inline-flex items-center gap-1.5 rounded-full border border-purple-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-purple-800"
            >
              <span className="font-mono text-[10px] text-purple-600">{h.dateStr.slice(8, 10)}</span>
              <span>{h.name}</span>
            </span>
          ))}
        </div>
      )}

      {/* Selected Cell Details Bar */}
      {selectedCell && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/80 px-4 py-2.5 text-xs text-indigo-950">
          <div className="flex flex-wrap items-center gap-3">
            <span className={`inline-flex items-center rounded border px-2 py-0.5 font-bold ${getCellStyle(selectedCell.cell.statusCode)}`}>
              {selectedCell.cell.statusCode}
            </span>
            <span className="font-bold">{selectedCell.row.name}</span>
            <span className="text-indigo-700">{selectedCell.row.employeeId}</span>
            <span>•</span>
            <span>{selectedCell.cell.dateStr}</span>
            <span>•</span>
            <span className="font-semibold">{selectedCell.cell.label}</span>
            {selectedPunch && (
              <>
                <span>•</span>
                <span>
                  In: <strong>{selectedPunch.checkIn ? new Date(selectedPunch.checkIn).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) : '—'}</strong>
                  {' / '}
                  Out: <strong>{selectedPunch.checkOut ? new Date(selectedPunch.checkOut).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) : '—'}</strong>
                </span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSelectedCell(null)}
            className="rounded-md p-1 text-indigo-700 hover:bg-indigo-100 cursor-pointer"
            aria-label="Close detail"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          <AlertCircle className="size-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Calendar Matrix Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {loading && !data ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-slate-500">
            <Spinner className="size-6 text-[#3867ff]" />
            <span className="text-xs font-semibold">Loading monthly attendance calendar…</span>
          </div>
        ) : !data || filteredRows.length === 0 ? (
          <div className="py-16 text-center text-xs text-slate-500">
            No employees found for {MONTH_NAMES[selectedMonth - 1]} {selectedYear}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                  <th className="sticky left-0 z-20 min-w-[200px] border-r border-slate-200 bg-slate-50 px-3 py-2.5 text-[11px] font-bold">
                    Employee
                  </th>
                  {data.daysHeader.map((d) => {
                    const isToday = d.dateStr === todayStr
                    const isWeekend = d.isSunday || d.isSaturday
                    return (
                      <th
                        key={d.dateStr}
                        title={d.holidayName || d.dateStr}
                        className={`min-w-[34px] border-r border-slate-100 px-1 py-2 text-center font-semibold ${
                          isToday
                            ? 'bg-[#3867ff] text-white'
                            : d.isHoliday
                            ? 'bg-purple-50 text-purple-800'
                            : isWeekend
                            ? 'bg-slate-100/80 text-slate-500'
                            : 'text-slate-700'
                        }`}
                      >
                        <div className="text-[11px] font-bold leading-none">{d.day}</div>
                        <div className={`mt-0.5 text-[9px] font-medium leading-none ${isToday ? 'text-white/90' : 'opacity-70'}`}>
                          {d.dayName.slice(0, 2)}
                        </div>
                      </th>
                    )
                  })}
                  <th className="min-w-[38px] border-l border-slate-200 bg-emerald-50/70 px-1.5 py-2 text-center font-bold text-emerald-800" title="Present Days">P</th>
                  <th className="min-w-[38px] bg-rose-50/70 px-1.5 py-2 text-center font-bold text-rose-700" title="Absent Days">A</th>
                  <th className="min-w-[38px] bg-sky-50/70 px-1.5 py-2 text-center font-bold text-sky-800" title="Leave Days">L</th>
                  <th className="min-w-[38px] bg-purple-50/70 px-1.5 py-2 text-center font-bold text-purple-800" title="Holidays">H</th>
                  <th className="min-w-[44px] bg-slate-100 px-1.5 py-2 text-center font-bold text-slate-700" title="Weekly Offs">WO</th>
                  <th className="min-w-[54px] bg-indigo-50/80 px-2 py-2 text-center font-bold text-indigo-800" title="Payable Days">Payable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/60">
                    <td className="sticky left-0 z-10 border-r border-slate-200 bg-white px-3 py-2">
                      <div className="font-semibold text-slate-900 leading-tight">{row.name}</div>
                      <div className="text-[10px] text-slate-500">
                        {row.employeeId}{row.department ? ` · ${row.department}` : ''}
                      </div>
                    </td>
                    {row.cells.map((cell) => {
                      const isToday = cell.dateStr === todayStr
                      const isSelected =
                        selectedCell?.row.id === row.id && selectedCell?.cell.dateStr === cell.dateStr
                      return (
                        <td
                          key={cell.dateStr}
                          className={`border-r border-slate-100 p-0.5 text-center ${
                            isToday ? 'bg-[#eef2ff]' : ''
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedCell({ row, cell })}
                            title={`${row.name} · ${cell.dateStr}: ${cell.label}`}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-md border text-[10px] font-bold transition-transform hover:scale-105 cursor-pointer ${getCellStyle(cell.statusCode)} ${
                              isSelected ? 'ring-2 ring-[#3867ff] ring-offset-1' : ''
                            }`}
                          >
                            {cell.statusCode === 'WFH' ? 'W' : cell.statusCode}
                          </button>
                        </td>
                      )
                    })}
                    <td className="border-l border-slate-200 bg-emerald-50/40 px-1.5 py-2 text-center font-bold text-emerald-800">
                      {row.summary.totalPresent}
                    </td>
                    <td className="bg-rose-50/40 px-1.5 py-2 text-center font-bold text-rose-700">
                      {row.summary.totalAbsent}
                    </td>
                    <td className="bg-sky-50/40 px-1.5 py-2 text-center font-bold text-sky-800">
                      {row.summary.totalLeaves}
                    </td>
                    <td className="bg-purple-50/40 px-1.5 py-2 text-center font-bold text-purple-800">
                      {row.summary.totalHolidays}
                    </td>
                    <td className="bg-slate-50 px-1.5 py-2 text-center font-semibold text-slate-600">
                      {row.summary.totalWeeklyOffs}
                    </td>
                    <td className="bg-indigo-50/50 px-2 py-2 text-center font-extrabold text-indigo-900">
                      {row.summary.payableDays}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
