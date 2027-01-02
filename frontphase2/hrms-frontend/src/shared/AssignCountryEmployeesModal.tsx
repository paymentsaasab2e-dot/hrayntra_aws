'use client'

import * as React from 'react'
import { Button, ModalWrapper } from '@hryantra/ui'
import { Globe2, Search, Users } from 'lucide-react'
import { HRMS_COUNTRY_OPTIONS, getCountryMeta } from '@/shared/countries'
import { useStore } from '@/store/StoreProvider'

export type AssignmentMode = 'ALL' | 'COUNTRY' | 'SELECTED'

export function AssignCountryEmployeesModal({
  open,
  onClose,
  entityLabel,
  title,
  initialCountry,
  initialMode,
  initialEmployeeIds,
  saving,
  onConfirm,
}: {
  open: boolean
  onClose: () => void
  entityLabel: 'Policy' | 'Compliance'
  title: string
  initialCountry?: string | null
  initialMode?: string | null
  initialEmployeeIds?: string[] | null
  saving?: boolean
  onConfirm: (payload: {
    country: string
    assignmentMode: AssignmentMode
    assignedEmployeeIds: string[]
  }) => Promise<void> | void
}) {
  const { employees } = useStore()
  const [country, setCountry] = React.useState('GLOBAL')
  const [mode, setMode] = React.useState<AssignmentMode>('ALL')
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set())
  const [search, setSearch] = React.useState('')

  React.useEffect(() => {
    if (!open) return
    setCountry(String(initialCountry || 'GLOBAL').toUpperCase())
    const m = String(initialMode || 'ALL').toUpperCase()
    setMode(m === 'COUNTRY' || m === 'SELECTED' ? m : 'ALL')
    setSelectedIds(new Set(Array.isArray(initialEmployeeIds) ? initialEmployeeIds : []))
    setSearch('')
  }, [open, initialCountry, initialMode, initialEmployeeIds])

  const validEmployees = React.useMemo(
    () => employees.filter((e) => Boolean(e.recordId)),
    [employees]
  )

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return validEmployees
    return validEmployees.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.id.toLowerCase().includes(q) ||
        e.department.toLowerCase().includes(q) ||
        e.designation.toLowerCase().includes(q)
    )
  }, [validEmployees, search])

  const allChecked =
    filtered.length > 0 && filtered.every((e) => e.recordId && selectedIds.has(e.recordId))

  const toggleAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (allChecked) {
        for (const e of filtered) if (e.recordId) next.delete(e.recordId)
      } else {
        for (const e of filtered) if (e.recordId) next.add(e.recordId)
      }
      return next
    })
  }

  const countryMeta = getCountryMeta(country)

  return (
    <ModalWrapper
      open={open}
      onClose={onClose}
      title={`Assign ${entityLabel} — ${title}`}
      subtitle={
        <span className="text-xs text-slate-500">
          Choose which employees see this {entityLabel.toLowerCase()} in their HRMS
        </span>
      }
      size="lg"
      footer={
        <div className="flex items-center justify-between gap-2 w-full">
          <span className="text-xs text-slate-500">
            {mode === 'ALL'
              ? 'Visible to all active employees'
              : mode === 'COUNTRY'
                ? `Visible only to ${countryMeta.label} employees`
                : `Visible to ${selectedIds.size} selected employee(s)`}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={saving || (mode === 'SELECTED' && selectedIds.size === 0)}
              onClick={() =>
                onConfirm({
                  country,
                  assignmentMode: mode,
                  assignedEmployeeIds: mode === 'SELECTED' ? Array.from(selectedIds) : [],
                })
              }
            >
              {saving ? 'Saving…' : 'Save Assignment'}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <label className="block text-xs font-semibold text-slate-700">
          <span className="mb-1 flex items-center gap-1.5">
            <Globe2 className="size-3.5 text-indigo-600" /> Country Tag
          </span>
          <select
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
          >
            {HRMS_COUNTRY_OPTIONS.map((c) => (
              <option key={c.code} value={c.code}>
                {c.flag} {c.label} ({c.code})
              </option>
            ))}
          </select>
        </label>

        <div>
          <p className="mb-2 text-xs font-semibold text-slate-700">Who should see this?</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {[
              { id: 'ALL' as const, title: 'All Employees', desc: 'Everyone in tenant' },
              { id: 'COUNTRY' as const, title: `Only ${countryMeta.code}`, desc: `${countryMeta.label} staff` },
              { id: 'SELECTED' as const, title: 'Selected Staff', desc: 'Pick specific people' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMode(opt.id)}
                className={`rounded-xl border p-3 text-left transition ${
                  mode === opt.id
                    ? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500/20'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="text-xs font-bold text-slate-900">{opt.title}</div>
                <div className="mt-0.5 text-[11px] text-slate-500">{opt.desc}</div>
              </button>
            ))}
          </div>
        </div>

        {mode === 'SELECTED' && (
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, code, department…"
                  className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2.5 text-xs focus:border-indigo-400 focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={toggleAll}>
                  {allChecked ? 'Clear All' : `Select All (${filtered.length})`}
                </Button>
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                  <Users className="size-3" /> {selectedIds.size}
                </span>
              </div>
            </div>
            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-400">No employees match your search.</p>
              ) : (
                filtered.map((emp) => {
                  const id = emp.recordId!
                  const checked = selectedIds.has(id)
                  return (
                    <label
                      key={id}
                      className={`flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2 text-xs transition ${
                        checked ? 'bg-indigo-50/40' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedIds((prev) => {
                              const next = new Set(prev)
                              if (next.has(id)) next.delete(id)
                              else next.add(id)
                              return next
                            })
                          }
                          className="rounded border-slate-300 accent-indigo-600"
                        />
                        <div>
                          <div className="font-semibold text-slate-900">{emp.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {emp.id} · {emp.department} · {emp.designation}
                          </div>
                        </div>
                      </div>
                    </label>
                  )
                })
              )}
            </div>
          </div>
        )}
      </div>
    </ModalWrapper>
  )
}
