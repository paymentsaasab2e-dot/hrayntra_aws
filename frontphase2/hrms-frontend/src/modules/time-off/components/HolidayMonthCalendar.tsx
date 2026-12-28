"use client"

import * as React from 'react'
import { Button } from '@hryantra/ui'
import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react'

export interface HolidayItem {
  id: string
  name: string
  date: string
  type?: string
  description?: string
}

interface HolidayMonthCalendarProps {
  holidays: HolidayItem[]
  canManage: boolean
  onSelectDateToAdd: (dateStr: string) => void
  onDeleteHoliday: (id: string) => void
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

function toDateKey(raw: string): string {
  if (!raw) return ''
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10)
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

export function HolidayMonthCalendar({
  holidays,
  canManage,
  onSelectDateToAdd,
  onDeleteHoliday,
}: HolidayMonthCalendarProps) {
  const now = React.useMemo(() => new Date(), [])
  const [year, setYear] = React.useState(now.getFullYear())
  const [month, setMonth] = React.useState(now.getMonth()) // 0-indexed

  const todayKey = React.useMemo(() => {
    const t = new Date()
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
  }, [])

  const holidaysByDate = React.useMemo(() => {
    const map = new Map<string, HolidayItem[]>()
    for (const h of holidays) {
      const key = toDateKey(h.date)
      if (!key) continue
      const existing = map.get(key) || []
      existing.push(h)
      map.set(key, existing)
    }
    return map
  }, [holidays])

  const firstDayOfWeek = new Date(year, month, 1).getDay()
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const totalCells = Math.ceil((firstDayOfWeek + daysInMonth) / 7) * 7

  const monthHolidayCount = React.useMemo(() => {
    const prefix = `${year}-${String(month + 1).padStart(2, '0')}-`
    return holidays.filter((h) => toDateKey(h.date).startsWith(prefix)).length
  }, [holidays, year, month])

  const handlePrev = () => {
    if (month === 0) {
      setYear((y) => y - 1)
      setMonth(11)
    } else {
      setMonth((m) => m - 1)
    }
  }

  const handleNext = () => {
    if (month === 11) {
      setYear((y) => y + 1)
      setMonth(0)
    } else {
      setMonth((m) => m + 1)
    }
  }

  const handleToday = () => {
    const t = new Date()
    setYear(t.getFullYear())
    setMonth(t.getMonth())
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
      {/* Calendar Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-xl border border-slate-200 bg-white px-1 py-0.5 shadow-2xs">
            <button
              type="button"
              onClick={handlePrev}
              className="rounded-lg p-1 text-slate-600 hover:bg-slate-100 cursor-pointer"
              title="Previous Month"
            >
              <ChevronLeft className="size-4" />
            </button>
            <span className="min-w-[130px] px-2 text-center text-sm font-bold text-[#101B35]">
              {MONTH_NAMES[month]} {year}
            </span>
            <button
              type="button"
              onClick={handleNext}
              className="rounded-lg p-1 text-slate-600 hover:bg-slate-100 cursor-pointer"
              title="Next Month"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
          <Button variant="outline" size="sm" onClick={handleToday} className="h-8 text-xs">
            Today
          </Button>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-600">
          <span>
            <strong className="text-purple-700">{monthHolidayCount}</strong> holiday{monthHolidayCount === 1 ? '' : 's'} this month
          </span>
          {canManage && (
            <span className="hidden sm:inline text-slate-400">
              Click any date to add a holiday
            </span>
          )}
        </div>
      </div>

      {/* Weekday Headers */}
      <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/50">
        {WEEKDAYS.map((day, idx) => (
          <div
            key={day}
            className={`px-2 py-2 text-center text-[11px] font-bold uppercase tracking-wide ${
              idx === 0 || idx === 6 ? 'text-slate-400' : 'text-slate-600'
            }`}
          >
            {day}
          </div>
        ))}
      </div>

      {/* Calendar Days Grid */}
      <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
        {Array.from({ length: totalCells }).map((_, idx) => {
          const dayNum = idx - firstDayOfWeek + 1
          const inMonth = dayNum >= 1 && dayNum <= daysInMonth
          if (!inMonth) {
            return <div key={`empty-${idx}`} className="min-h-[88px] bg-slate-50/40 p-1.5 sm:min-h-[104px]" />
          }

          const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`
          const dayHolidays = holidaysByDate.get(dateKey) || []
          const isToday = dateKey === todayKey
          const colIdx = idx % 7
          const isWeekend = colIdx === 0 || colIdx === 6

          return (
            <div
              key={dateKey}
              onClick={() => {
                if (canManage) onSelectDateToAdd(dateKey)
              }}
              className={`group relative flex min-h-[88px] flex-col gap-1 p-1.5 transition-colors sm:min-h-[104px] sm:p-2 ${
                isWeekend ? 'bg-slate-50/60' : 'bg-white'
              } ${canManage ? 'cursor-pointer hover:bg-indigo-50/40' : ''}`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                    isToday
                      ? 'bg-[#3867ff] text-white shadow-xs'
                      : dayHolidays.length > 0
                      ? 'bg-purple-100 text-purple-800'
                      : isWeekend
                      ? 'text-slate-400'
                      : 'text-slate-700'
                  }`}
                >
                  {dayNum}
                </span>
                {canManage && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      onSelectDateToAdd(dateKey)
                    }}
                    title={`Add holiday on ${dateKey}`}
                    className="rounded-md p-0.5 text-slate-400 opacity-0 transition-opacity hover:bg-indigo-100 hover:text-indigo-700 group-hover:opacity-100 cursor-pointer"
                  >
                    <Plus className="size-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-col gap-1">
                {dayHolidays.map((h) => (
                  <div
                    key={h.id}
                    onClick={(e) => e.stopPropagation()}
                    className="flex items-center justify-between gap-1 rounded-md border border-purple-200 bg-purple-100/90 px-1.5 py-0.5 text-[10px] font-semibold text-purple-900"
                    title={`${h.name}${h.type ? ` (${h.type})` : ''}`}
                  >
                    <span className="truncate">{h.name}</span>
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => onDeleteHoliday(h.id)}
                        className="shrink-0 rounded p-0.5 text-purple-700 hover:bg-purple-200 hover:text-rose-700 cursor-pointer"
                        title={`Delete ${h.name}`}
                      >
                        <Trash2 className="size-2.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
