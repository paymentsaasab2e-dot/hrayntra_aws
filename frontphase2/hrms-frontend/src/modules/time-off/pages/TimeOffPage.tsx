"use client"

import { hrmsConfirm } from '@/shared/HrmsDialogHost'
import * as React from 'react'
import { Button, DataTable, MetricStatCard } from '@hryantra/ui'
import { useStore } from '@/store/StoreProvider'
import { notifyDataChanged } from '@/shared/events'
import { CalendarDays, CalendarRange, List, MapPin, Plus, Trash2, Copy, Upload, X } from 'lucide-react'
import { CopyHolidayCalendarModal } from '../components/CopyHolidayCalendarModal'
import { HolidayMonthCalendar } from '../components/HolidayMonthCalendar'
import { UploadHolidayCalendarModal } from '../components/UploadHolidayCalendarModal'

export function TimeOffPage() {
  const { holidays, addHoliday, deleteHoliday, refreshHolidays, hasAction, hasTab } = useStore()
  const canManageHolidays = hasAction('holidays_manage')
  const [viewMode, setViewMode] = React.useState<'calendar' | 'list'>('calendar')
  const [isHolidayModalOpen, setIsHolidayModalOpen] = React.useState(false)
  const [isCopyModalOpen, setIsCopyModalOpen] = React.useState(false)
  const [isUploadModalOpen, setIsUploadModalOpen] = React.useState(false)
  const [holidayForm, setHolidayForm] = React.useState({
    name: '',
    date: '',
    type: 'Public Holiday',
    description: '',
  })
  const [holidayError, setHolidayError] = React.useState<string | null>(null)
  const [page, setPage] = React.useState(1)
  const [perPage, setPerPage] = React.useState(10)

  React.useEffect(() => {
    refreshHolidays()
  }, [refreshHolidays])

  const publicHolidays = React.useMemo(() => {
    return (holidays || []).map((holiday: { id: string; name: string; date: string; type?: string }) => ({
      id: holiday.id,
      name: holiday.name,
      date: holiday.date,
      type: holiday.type || 'Public Holiday',
    }))
  }, [holidays])

  const existingHolidayDates = React.useMemo(() => {
    const set = new Set<string>()
    for (const h of publicHolidays) {
      if (h.date) set.add(String(h.date).slice(0, 10))
    }
    return set
  }, [publicHolidays])

  const upcomingHoliday = React.useMemo(() => {
    const today = new Date()
    return publicHolidays
      .filter(holiday => new Date(holiday.date) >= today)
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())[0]
  }, [publicHolidays])

  const handleHolidaySave = async () => {
    if (!holidayForm.name || !holidayForm.date) {
      setHolidayError('Holiday name and date are required.')
      return
    }
    setHolidayError(null)
    try {
      await addHoliday({
        name: holidayForm.name,
        date: holidayForm.date,
        type: holidayForm.type || undefined,
        description: holidayForm.description || undefined,
      })
      setHolidayForm({ name: '', date: '', type: 'Public Holiday', description: '' })
      setIsHolidayModalOpen(false)
    } catch (err) {
      setHolidayError(err instanceof Error ? err.message : 'Failed to save holiday')
    }
  }

  const handleHolidayDelete = async (id: string) => {
    if (!await hrmsConfirm('Delete this public holiday?')) return
    try {
      await deleteHoliday(id)
    } catch (err) {
      setHolidayError(err instanceof Error ? err.message : 'Failed to delete holiday')
    }
  }

  const openAddHolidayForDate = React.useCallback((dateStr: string = '') => {
    setHolidayError(null)
    setHolidayForm({
      name: '',
      date: dateStr,
      type: 'Public Holiday',
      description: '',
    })
    setIsHolidayModalOpen(true)
  }, [])

  if (!hasTab('timeOff')) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] p-6 text-center max-w-lg mx-auto">
        <CalendarRange className="size-12 text-ds-neutral-300 mb-4" />
        <h2 className="text-lg font-semibold text-ds-brand-navy">Holidays not available</h2>
        <p className="text-sm text-ds-neutral-500 mt-2">You do not have access to configure company holidays.</p>
      </div>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl min-h-0 flex-col gap-3 px-2 py-2 sm:px-3 sm:py-3 md:gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <div className="hry-title-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-white ring-1 ring-white/30">
            <CalendarRange className="size-4" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-[#101B35] sm:text-[1.4rem]">Holidays</h1>
            <span className="text-xs font-medium text-slate-500">
              Company statutory & observed ({publicHolidays.length})
            </span>
          </div>
        </div>

        {canManageHolidays && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setIsUploadModalOpen(true)}>
              <Upload className="size-3.5 mr-1.5" />
              Upload Calendar
            </Button>
            <Button variant="outline" size="sm" onClick={() => setIsCopyModalOpen(true)}>
              <Copy className="size-3.5 mr-1.5" />
              Copy From Last Year
            </Button>
            <Button variant="default" size="sm" onClick={() => openAddHolidayForDate('')}>
              <Plus className="size-3.5 mr-1.5" />
              Add Holiday
            </Button>
          </div>
        )}
      </div>

      {/* ── Gradient Highlight Stat Cards ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <MetricStatCard
          label="Next Holiday"
          value={upcomingHoliday ? upcomingHoliday.name : 'None Scheduled'}
          subtitle={
            upcomingHoliday
              ? new Date(upcomingHoliday.date).toLocaleDateString('en-GB', {
                  weekday: 'long',
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                })
              : 'All configured holidays passed'
          }
          tone="indigo"
          icon={MapPin}
        />

        <MetricStatCard
          label="Total Configured"
          value={`${publicHolidays.length} holiday${publicHolidays.length === 1 ? '' : 's'}`}
          subtitle="Annual calendar roster"
          tone="mint"
          icon={CalendarRange}
        />
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#111827]">
            Public Holidays Calendar
            <span className="ml-2 text-xs font-medium text-slate-500">(scoped to your organization)</span>
          </h2>
          <div className="flex items-center rounded-xl border border-slate-200 bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'calendar'
                  ? 'bg-white text-[#101B35] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarDays className="size-3.5" />
              <span>Calendar</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-white text-[#101B35] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <List className="size-3.5" />
              <span>List</span>
            </button>
          </div>
        </div>

        {viewMode === 'calendar' ? (
          <HolidayMonthCalendar
            holidays={publicHolidays}
            canManage={canManageHolidays}
            onSelectDateToAdd={openAddHolidayForDate}
            onDeleteHoliday={handleHolidayDelete}
          />
        ) : (
          <DataTable
            data={publicHolidays}
            columns={[
              { id: 'name', accessorKey: 'name', header: 'Holiday Name', sortable: true },
              {
                id: 'date',
                accessorKey: 'date',
                header: 'Date',
                sortable: true,
                cell: ({ row }) =>
                  new Date(row.date).toLocaleDateString('en-GB', {
                    weekday: 'short',
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  }),
              },
              { id: 'type', accessorKey: 'type', header: 'Type' },
              ...(canManageHolidays
                ? [{
                    id: 'actions',
                    header: '',
                    cell: ({ row }: { row: { id: string } }) => (
                      <Button variant="destructive-outline" size="sm" onClick={() => handleHolidayDelete(row.id)}>
                        <Trash2 className="size-4" />
                        Delete
                      </Button>
                    ),
                  }]
                : []),
            ]}
            keyExtractor={(r) => r.id}
            emptyTitle="No holidays configured"
            emptyDescription="Add public holidays so they appear across the organization calendar."
            pagination={{
              page,
              perPage,
              total: publicHolidays.length,
              onPageChange: setPage,
              onPerPageChange: setPerPage,
              perPageOptions: [10, 25, 50, 100],
            }}
          />
        )}
      </div>

      {!canManageHolidays && (
        <p className="text-sm text-ds-neutral-500 text-center">
          View-only access. Contact HR to add or update holidays.
        </p>
      )}

      {isHolidayModalOpen && canManageHolidays && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/50 p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setIsHolidayModalOpen(false)
          }}
        >
          <div className="flex w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 bg-gradient-to-r from-[#3867ff] to-[#7864ff] px-5 py-4 text-white">
              <div>
                <h3 className="text-base font-bold">Add Public Holiday</h3>
                <p className="text-[11px] text-white/80">Applies only to your tenant/organization</p>
              </div>
              <button
                type="button"
                onClick={() => setIsHolidayModalOpen(false)}
                className="rounded-lg p-1.5 text-white/80 hover:bg-white/15 hover:text-white cursor-pointer"
                aria-label="Close"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-3.5 px-5 py-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Holiday Name *</label>
                <input
                  type="text"
                  placeholder="e.g. National Day"
                  value={holidayForm.name}
                  onChange={(e) => setHolidayForm(prev => ({ ...prev, name: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#3867ff] focus:ring-1 focus:ring-[#3867ff]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Date *</label>
                <input
                  type="date"
                  value={holidayForm.date}
                  onChange={(e) => setHolidayForm(prev => ({ ...prev, date: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#3867ff] focus:ring-1 focus:ring-[#3867ff]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Type</label>
                <select
                  value={holidayForm.type}
                  onChange={(e) => setHolidayForm(prev => ({ ...prev, type: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#3867ff] focus:ring-1 focus:ring-[#3867ff]"
                >
                  <option value="Public Holiday">Public Holiday</option>
                  <option value="National Holiday">National Holiday</option>
                  <option value="Company Holiday">Company Holiday</option>
                  <option value="Optional Holiday">Optional Holiday</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Description (optional)</label>
                <input
                  type="text"
                  placeholder="Short note"
                  value={holidayForm.description}
                  onChange={(e) => setHolidayForm(prev => ({ ...prev, description: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#3867ff] focus:ring-1 focus:ring-[#3867ff]"
                />
              </div>

              {holidayError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {holidayError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setIsHolidayModalOpen(false)}>Cancel</Button>
                <Button variant="default" onClick={handleHolidaySave}>Save Holiday</Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {canManageHolidays && (
        <>
          <CopyHolidayCalendarModal
            isOpen={isCopyModalOpen}
            onClose={() => setIsCopyModalOpen(false)}
            onSuccess={() => {
              refreshHolidays()
              notifyDataChanged('roster', { action: 'HOLIDAY_COPIED' })
              notifyDataChanged('attendance', { action: 'HOLIDAY_COPIED' })
            }}
          />
          <UploadHolidayCalendarModal
            isOpen={isUploadModalOpen}
            onClose={() => setIsUploadModalOpen(false)}
            existingDates={existingHolidayDates}
            onSuccess={() => {
              refreshHolidays()
              notifyDataChanged('roster', { action: 'HOLIDAY_UPLOADED' })
              notifyDataChanged('attendance', { action: 'HOLIDAY_UPLOADED' })
            }}
          />
        </>
      )}
    </div>
  )
}
