"use client"

import { hrmsAlert, hrmsConfirm } from '@/shared/HrmsDialogHost'
import * as React from 'react'
import {
  DataTable,
  Button,
  Avatar,
  type ColumnDef,
  type SortDirection
} from '@hryantra/ui'
import Link from 'next/link'
import { 
  Trash2, UserPlus, Users, Network, PartyPopper, Search, 
  ChevronRight, UserCheck, UserX, ShieldCheck, Sparkles, Building2,
  Mail, Phone, Upload, Link2
} from 'lucide-react'
import { Employee } from '../types'
import { OrgChartView } from '../components/OrgChartView'
import { CelebrationsDirectory } from '../components/CelebrationsDirectory'
import { Phase1SyncModal } from '../components/Phase1SyncModal'
import { PayrollClientsManager } from '@/modules/payroll/components/PayrollClientsManager'
import { BulkImportModal } from '@/modules/onboarding/components/BulkImportModal'
import { HrmsBulkBar, HrmsSelectCheckbox } from '@/shared/HrmsBulkBar'
import { HrmsPopupShell } from '@/shared/HrmsPopupShell'

import { useRouter } from 'next/navigation'

import { useStore } from '@/store/StoreProvider'
import { api } from '@/shared/api'
import { useDataSync } from '@/shared/events'
import { withEmbedQuery } from '@/shared/embedNav'
import { formatShortTimeZoneBadge } from '@/shared/timezones'

type RosterShiftInfo = {
  code: string
  name: string
  timings?: string
  timeZone?: string
  badgeClass?: string
  isTodayOverride?: boolean
}

type EmployeeSalaryInfo = {
  annualCtc: number | null
  monthlyGross: number | null
  currencyCode: string
  structureName: string | null
  countryCode: string | null
}

function formatCompactSalary(amount: number | null | undefined, currencyCode = 'INR') {
  if (amount == null || !Number.isFinite(Number(amount))) return null
  const c = String(currencyCode || 'INR').toUpperCase()
  const decimals = c === 'XAF' || c === 'XOF' || c === 'JPY' ? 0 : 0
  const formatted = new Intl.NumberFormat(c === 'INR' ? 'en-IN' : 'en-US', {
    maximumFractionDigits: decimals,
  }).format(Number(amount))
  return c === 'INR' ? `₹${formatted}` : `${formatted} ${c}`
}

export function EmployeeListPage() {
  const router = useRouter()
  const { employees, addEmployee, deleteEmployee, hasAction, refreshEmployees } = useStore()
  const canCreate = hasAction('employees_create')
  const canDelete = hasAction('employees_delete')
  const [activeViewTab, setActiveViewTab] = React.useState<'directory' | 'org-chart' | 'celebrations' | 'clients'>('directory')
  
  // Search and Filtering State
  const [searchQuery, setSearchQuery] = React.useState('')
  const [departmentFilter, setDepartmentFilter] = React.useState('ALL')
  const [statusFilter, setStatusFilter] = React.useState('ALL')
  
  const [sortColumn, setSortColumn] = React.useState<string | undefined>()
  const [sortDirection, setSortDirection] = React.useState<SortDirection>(null)
  const [page, setPage] = React.useState(1)
  const [perPage, setPerPage] = React.useState(10)

  const [isAddModalOpen, setIsAddModalOpen] = React.useState(false)
  const [isCsvImportOpen, setIsCsvImportOpen] = React.useState(false)
  const [isPhase1SyncOpen, setIsPhase1SyncOpen] = React.useState(false)
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set())
  const [bulkDeleting, setBulkDeleting] = React.useState(false)
  const [shiftByEmployee, setShiftByEmployee] = React.useState<Record<string, RosterShiftInfo>>({})
  const [salaryByEmployee, setSalaryByEmployee] = React.useState<Record<string, EmployeeSalaryInfo>>({})

  const loadEmployeeSalaries = React.useCallback(async () => {
    try {
      const res = await api.payroll.listEmployeeSummaries()
      if (!res?.success || !Array.isArray(res.data)) return
      const nextMap: Record<string, EmployeeSalaryInfo> = {}
      for (const r of res.data) {
        const monthlyGross = r.monthlyGross ?? (r.annualCtc != null ? r.annualCtc / 12 : null)
        const info: EmployeeSalaryInfo = {
          annualCtc: monthlyGross != null ? Math.round(monthlyGross * 12) : r.annualCtc ?? null,
          monthlyGross: r.monthlyGross ?? null,
          currencyCode: r.currencyCode || 'INR',
          structureName: r.structureName || null,
          countryCode: r.countryCode || null,
        }
        if (r.id) nextMap[r.id] = info
        if (r.code) nextMap[r.code] = info
      }
      setSalaryByEmployee(nextMap)
    } catch {
      // keep existing salary map on transient error / restricted role
    }
  }, [])

  const loadEmployeeShifts = React.useCallback(async () => {
    try {
      const now = new Date()
      const year = now.getFullYear()
      const month = now.getMonth() + 1
      const weekIndex = Math.floor((now.getDate() - 1) / 7)
      const todayStr = `${year}-${String(month).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
      const res = await api.leaves.getRosterGrid({ year, month, view: 'weekly', weekIndex })
      if (!res?.success || !res?.data) return

      const shiftsList: any[] = Array.isArray(res.data.shifts) ? res.data.shifts : []
      const shiftLookup = new Map<string, any>()
      shiftsList.forEach((s) => shiftLookup.set(s.code, s))

      const nextMap: Record<string, RosterShiftInfo> = {}
      const rows: any[] = Array.isArray(res.data.rows) ? res.data.rows : []
      for (const r of rows) {
        const todayCell = Array.isArray(r.cells)
          ? r.cells.find((c: any) => c.dateStr === todayStr)
          : null
        const effectiveCode =
          todayCell && todayCell.isOverride && todayCell.status !== 'WO' && todayCell.status !== 'L' && todayCell.status !== 'H'
            ? todayCell.status
            : r.assignedShift || 'GS'
        const meta = shiftLookup.get(effectiveCode)
        const info: RosterShiftInfo = {
          code: effectiveCode,
          name: meta?.name || todayCell?.label || effectiveCode,
          timings: meta?.timings,
          timeZone: meta?.timeZone,
          badgeClass: meta?.badgeClass || 'bg-slate-100 text-slate-800 border-slate-300',
          isTodayOverride: Boolean(todayCell?.isOverride && effectiveCode !== r.assignedShift),
        }
        if (r.id) nextMap[r.id] = info
        if (r.employeeId) nextMap[r.employeeId] = info
      }
      setShiftByEmployee(nextMap)
    } catch {
      // keep existing shift map on transient error
    }
  }, [])

  React.useEffect(() => {
    void loadEmployeeShifts()
    void loadEmployeeSalaries()
  }, [loadEmployeeShifts, loadEmployeeSalaries, employees.length])

  useDataSync(['roster'], () => {
    void loadEmployeeShifts()
  })

  useDataSync(['employees'], () => {
    void loadEmployeeSalaries()
  })
  const [formData, setFormData] = React.useState({
    employeeId: '',
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    designation: '',
    department: '',
    joiningDate: new Date().toISOString().split('T')[0],
    status: 'ACTIVE',
    locationId: '',
    allowWebPunch: true,
  })
  const [workLocations, setWorkLocations] = React.useState<{ id: string; name: string }[]>([])
  const [masterDepartments, setMasterDepartments] = React.useState<{ id: string; name: string; code: string }[]>([])
  const [masterDesignations, setMasterDesignations] = React.useState<{ id: string; title: string; code: string; departmentName?: string }[]>([])

  React.useEffect(() => {
    if (!isAddModalOpen) return
    api.locations.getAll(true)
      .then((res) => {
        const rows = Array.isArray(res?.data) ? res.data : []
        setWorkLocations(rows.map((loc: any) => ({ id: loc.id, name: loc.name })))
      })
      .catch(() => setWorkLocations([]))

    api.masterData.getAll()
      .then((res) => {
        if (res?.data) {
          setMasterDepartments(res.data.departments || [])
          setMasterDesignations(res.data.designations || [])
        }
      })
      .catch(() => {})
  }, [isAddModalOpen])

  // Sync tab from URL
  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search)
      const tab = params.get('tab')
      if (tab === 'org-chart' || tab === 'celebrations' || tab === 'directory') {
        setActiveViewTab(tab)
      }
    }
  }, [])

  React.useEffect(() => {
    if (typeof window === 'undefined') return
    const t = new URLSearchParams(window.location.search).get('tab')
    if (t === 'clients' || t === 'org-chart' || t === 'celebrations') {
      setActiveViewTab(t)
    }
  }, [])

  const handleTabChange = (tab: 'directory' | 'org-chart' | 'celebrations' | 'clients') => {
    setActiveViewTab(tab)
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      if (tab === 'directory') {
        url.searchParams.delete('tab')
      } else {
        url.searchParams.set('tab', tab)
      }
      window.history.replaceState({}, '', url.toString())
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await addEmployee({
        ...formData,
        locationId: formData.locationId || null,
      })
      if (formData.allowWebPunch !== undefined && formData.employeeId) {
        await api.attendance.setWebPunchPermission({
          employeeId: formData.employeeId,
          allowed: formData.allowWebPunch,
        }).catch(() => {})
      }
      setIsAddModalOpen(false)
      setFormData({
        employeeId: '',
        firstName: '',
        lastName: '',
        email: '',
        phone: '',
        designation: '',
        department: '',
        joiningDate: new Date().toISOString().split('T')[0],
        status: 'ACTIVE',
        locationId: '',
        allowWebPunch: true,
      })
    } catch (err) {
      hrmsAlert(err instanceof Error ? err.message : 'Failed to add employee')
    }
  }

  const handleDelete = async (employee: Employee, event: React.MouseEvent) => {
    event.stopPropagation()
    const confirmed = await hrmsConfirm(`Delete employee ${employee.name}?`)
    if (!confirmed) return

    try {
      await deleteEmployee(employee.id)
    } catch (err) {
      hrmsAlert(err instanceof Error ? err.message : 'Failed to delete employee')
    }
  }

  // Summary statistics
  const stats = React.useMemo(() => {
    const total = employees.length
    const active = employees.filter(e => e.status === 'Active' || e.status === 'ACTIVE').length
    const onLeave = employees.filter(e => e.status === 'On Leave' || e.status === 'ON_LEAVE').length
    const withLogin = employees.filter(e => e.hasLogin).length
    const activePct = total > 0 ? Math.round((active / total) * 100) : 0
    return { total, active, onLeave, withLogin, activePct }
  }, [employees])

  // Extract distinct departments for filtering
  const departments = React.useMemo(() => {
    const set = new Set<string>()
    employees.forEach(e => { if (e.department) set.add(e.department) })
    return Array.from(set).sort()
  }, [employees])

  // Filter employees based on search, department, and status
  const filteredEmployees = React.useMemo(() => {
    return employees.filter(emp => {
      const q = searchQuery.trim().toLowerCase()
      const matchesSearch = !q || 
        (emp.name && emp.name.toLowerCase().includes(q)) ||
        (emp.email && emp.email.toLowerCase().includes(q)) ||
        (emp.id && emp.id.toLowerCase().includes(q)) ||
        (emp.designation && emp.designation.toLowerCase().includes(q)) ||
        (emp.department && emp.department.toLowerCase().includes(q))

      const matchesDept = departmentFilter === 'ALL' || emp.department === departmentFilter
      const matchesStatus = statusFilter === 'ALL' || 
        (statusFilter === 'ACTIVE' && (emp.status === 'Active' || emp.status === 'ACTIVE')) ||
        (statusFilter === 'ON_LEAVE' && (emp.status === 'On Leave' || emp.status === 'ON_LEAVE')) ||
        (statusFilter === 'INACTIVE' && (emp.status === 'Inactive' || emp.status === 'INACTIVE'))

      return matchesSearch && matchesDept && matchesStatus
    })
  }, [employees, searchQuery, departmentFilter, statusFilter])

  // Sorting
  const sortedEmployees = React.useMemo(() => {
    if (!sortColumn || !sortDirection) return filteredEmployees
    return [...filteredEmployees].sort((a, b) => {
      const aVal = a[sortColumn as keyof Employee] ?? ''
      const bVal = b[sortColumn as keyof Employee] ?? ''
      if (typeof aVal === 'string' && typeof bVal === 'string') {
        return sortDirection === 'asc' ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal)
      }
      return 0
    })
  }, [filteredEmployees, sortColumn, sortDirection])

  const handleSort = (columnId: string, direction: SortDirection) => {
    setSortColumn(columnId)
    setSortDirection(direction)
  }

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds)
    if (!ids.length) return
    if (!await hrmsConfirm(`Delete ${ids.length} selected employee${ids.length === 1 ? '' : 's'}?`)) return
    setBulkDeleting(true)
    try {
      for (const id of ids) await deleteEmployee(id)
      setSelectedIds(new Set())
    } catch (err) {
      hrmsAlert(err instanceof Error ? err.message : 'Failed to delete selected employees')
    } finally {
      setBulkDeleting(false)
    }
  }

  // Compact, modern columns matching Attendance & Dashboard efficiency
  const columns: ColumnDef<Employee>[] = [
    {
      id: 'select',
      header: (
        <HrmsSelectCheckbox
          label="Select all employees"
          checked={sortedEmployees.length > 0 && sortedEmployees.every((row) => selectedIds.has(row.id))}
          onChange={(checked) => setSelectedIds(checked ? new Set(sortedEmployees.map((row) => row.id)) : new Set())}
        />
      ),
      className: 'w-10 pr-0',
      headerClassName: 'w-10 pr-0',
      cell: ({ row }) => (
        <HrmsSelectCheckbox
          label={`Select ${row.name || 'employee'}`}
          checked={selectedIds.has(row.id)}
          onChange={(checked) => {
            setSelectedIds((prev) => {
              const next = new Set(prev)
              if (checked) next.add(row.id)
              else next.delete(row.id)
              return next
            })
          }}
        />
      ),
    },
    {
      id: 'name',
      accessorKey: 'name',
      header: 'Employee',
      sortable: true,
      cell: ({ row }) => {
        const name = row.name || 'Unnamed'
        const initials = name
          .split(' ')
          .map(n => n.charAt(0))
          .join('')
          .substring(0, 2)
          .toUpperCase()
        const cf = (row.customFields || {}) as Record<string, any>
        const src = String(cf.syncSource || '').toUpperCase()
        const srcLabel =
          src === 'PHASE1'
            ? 'Phase 1'
            : src === 'PLACEMENT'
              ? 'Placement'
              : src === 'SELECTED_CANDIDATE'
                ? 'Selected'
                : src === 'TEAM_USER'
                  ? 'Team'
                  : src === 'OFFER_LETTER'
                    ? 'Offer Letter'
                    : null
        const srcCls =
          src === 'PHASE1'
            ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
            : src === 'PLACEMENT'
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-slate-100 text-slate-600 border-slate-200'
        return (
          <div className="flex min-w-0 items-center gap-2">
            <Avatar initials={initials} size="xs" gradient="navy" />
            <div className="min-w-0 truncate">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[13px] font-medium leading-none text-slate-900">
                  {name}
                </span>
                <span className="shrink-0 text-[11px] text-slate-500">{row.id}</span>
              </div>
              {(srcLabel || row.payrollProfile) && (
                <div className="mt-1 flex items-center gap-1">
                  {srcLabel && (
                    <span className={`inline-flex rounded border px-1.5 py-0 text-[9px] font-bold leading-4 ${srcCls}`}>
                      {srcLabel}
                    </span>
                  )}
                  {row.payrollProfile && (
                    <span className="inline-flex rounded border border-teal-200 bg-teal-50 px-1.5 py-0 text-[9px] font-bold leading-4 text-teal-700">
                      Payroll
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        )
      }
    },
    {
      id: 'role_dept',
      header: 'Role & Dept',
      cell: ({ row }) => (
        <div className="min-w-0">
          <span className="block truncate text-[13px] font-medium text-slate-800">
            {row.designation || 'Specialist'}
          </span>
          <span className="mt-0.5 inline-flex items-center rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
            {row.department || 'General'}
          </span>
        </div>
      )
    },
    {
      id: 'shift',
      header: 'Shift',
      cell: ({ row }) => {
        const shift = shiftByEmployee[row.id] || (row.recordId ? shiftByEmployee[row.recordId] : undefined)
        if (!shift) {
          return <span className="text-[12px] text-slate-400">—</span>
        }
        return (
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold border ${shift.badgeClass || 'bg-slate-100 text-slate-700 border-slate-300'}`}>
                {shift.code}
              </span>
              <span className="truncate text-[12px] font-medium text-slate-800">
                {shift.name}
              </span>
            </div>
            {shift.timings && (
              <span className="mt-0.5 block truncate text-[11px] text-slate-500">
                {shift.timings}
                {shift.timeZone ? ` · ${formatShortTimeZoneBadge(shift.timeZone)}` : ''}
              </span>
            )}
          </div>
        )
      }
    },
    {
      id: 'salary',
      header: 'Salary',
      cell: ({ row }) => {
        const sal = salaryByEmployee[row.id] || (row.recordId ? salaryByEmployee[row.recordId] : undefined)
        if (!sal || (sal.monthlyGross == null && sal.annualCtc == null)) {
          return <span className="text-[11px] font-medium text-amber-700">Not assigned</span>
        }
        const monthlyText = formatCompactSalary(sal.monthlyGross, sal.currencyCode)
        const ctcText = formatCompactSalary(sal.annualCtc, sal.currencyCode)
        return (
          <div className="min-w-0">
            <span className="block truncate text-[12px] font-bold text-slate-900">
              {monthlyText ? `${monthlyText} / mo` : `${ctcText} / yr`}
            </span>
            <span className="mt-0.5 block truncate text-[10px] text-slate-500">
              {ctcText ? `Annual ${ctcText}/yr` : ''}
              {sal.countryCode ? ` · ${sal.countryCode}` : ''}
            </span>
          </div>
        )
      }
    },
    {
      id: 'email',
      accessorKey: 'email',
      header: 'Contact',
      cell: ({ row }) => (
        <div className="min-w-0">
          <span className="block truncate text-[13px] text-slate-600">
            {row.email || '—'}
          </span>
          {row.locationName ? (
            <span className="mt-0.5 block truncate text-[11px] text-slate-400">
              {row.locationName}
            </span>
          ) : null}
        </div>
      )
    },
    {
      id: 'status',
      accessorKey: 'status',
      header: 'Status',
      sortable: true,
      cell: ({ row }) => {
        const isActive = row.status === 'Active' || row.status === 'ACTIVE'
        const isOnLeave = row.status === 'On Leave' || row.status === 'ON_LEAVE'
        return (
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ring-1 ${
            isActive
              ? 'bg-emerald-50 text-emerald-800 ring-emerald-100/80'
              : isOnLeave
              ? 'bg-amber-50 text-amber-800 ring-amber-100/80'
              : 'bg-slate-100 text-slate-600 ring-slate-200/80'
          }`}>
            <span className={`size-1.5 rounded-full ${
              isActive ? 'bg-emerald-500' : isOnLeave ? 'bg-amber-500' : 'bg-slate-400'
            }`} />
            {row.status === 'ACTIVE' ? 'Active' : row.status === 'ON_LEAVE' ? 'On Leave' : row.status}
          </span>
        )
      }
    },
    {
      id: 'login',
      header: 'HRMS Login',
      cell: ({ row }) => (
        row.hasLogin ? (
          <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 ring-1 ring-emerald-100/80">
            Active
          </span>
        ) : (
          <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-700">
            Pending
          </span>
        )
      )
    },
    {
      id: 'manager',
      accessorKey: 'manager',
      header: 'Manager',
      cell: ({ row }) => (
        <span className="text-[13px] text-slate-600">
          {row.manager || '—'}
        </span>
      )
    },
    {
      id: 'actions',
      header: 'Actions',
      headerClassName: 'text-right',
      width: 110,
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => router.push(withEmbedQuery(`/employees/${row.id}`))}
            className="h-7 px-2 text-[11px] font-semibold text-[#3867ff] hover:bg-[#eef2ff] hover:text-[#7864ff]"
          >
            View <ChevronRight className="ml-0.5 size-3" />
          </Button>
          {canDelete && (
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={(e: React.MouseEvent) => handleDelete(row, e)}
              aria-label={`Delete ${row.name}`}
              className="h-7 w-7 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
            >
              <Trash2 className="size-3.5" />
            </Button>
          )}
        </div>
      )
    }
  ]

  return (
    <div className="mx-auto flex h-full w-full max-w-[1400px] flex-col gap-3 overflow-y-auto px-2 py-2 sm:px-3 sm:py-3 md:gap-4">
      {/* ── 1. Phase 2 header: title tile + tabs + primary CTA ── */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="hry-title-icon mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-white ring-1 ring-white/30 sm:h-10 sm:w-10">
            <Users className="size-4 sm:size-5" />
          </div>
          <button
            type="button"
            onClick={() => handleTabChange('directory')}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer ${
              activeViewTab === 'directory'
                ? 'bg-gradient-to-br from-[#3867ff] to-[#7864ff] text-white shadow-[0_10px_24px_-12px_rgba(56,103,255,0.7)]'
                : 'border border-white/70 bg-white/80 text-slate-600 shadow-sm hover:border-[#7864FF]/30 hover:bg-white hover:text-[#101B35]'
            }`}
          >
            <Users className="size-3.5" />
            Employee Directory ({employees.length})
          </button>

          <button
            type="button"
            onClick={() => handleTabChange('org-chart')}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer ${
              activeViewTab === 'org-chart'
                ? 'bg-gradient-to-br from-[#3867ff] to-[#7864ff] text-white shadow-[0_10px_24px_-12px_rgba(56,103,255,0.7)]'
                : 'border border-white/70 bg-white/80 text-slate-600 shadow-sm hover:border-[#7864FF]/30 hover:bg-white hover:text-[#101B35]'
            }`}
          >
            <Network className="size-3.5" />
            Visual Org Tree
          </button>

          <button
            type="button"
            onClick={() => handleTabChange('celebrations')}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer ${
              activeViewTab === 'celebrations'
                ? 'bg-gradient-to-br from-[#3867ff] to-[#7864ff] text-white shadow-[0_10px_24px_-12px_rgba(56,103,255,0.7)]'
                : 'border border-white/70 bg-white/80 text-slate-600 shadow-sm hover:border-[#7864FF]/30 hover:bg-white hover:text-[#101B35]'
            }`}
          >
            <PartyPopper className="size-3.5" />
            Celebrations & Anniversaries
          </button>

          <button
            type="button"
            onClick={() => handleTabChange('clients')}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer ${
              activeViewTab === 'clients'
                ? 'bg-gradient-to-br from-[#3867ff] to-[#7864ff] text-white shadow-[0_10px_24px_-12px_rgba(56,103,255,0.7)]'
                : 'border border-white/70 bg-white/80 text-slate-600 shadow-sm hover:border-[#7864FF]/30 hover:bg-white hover:text-[#101B35]'
            }`}
          >
            <Building2 className="size-3.5" />
            Clients
          </button>
        </div>

        {canCreate && (
          <div className="flex items-center gap-2 shrink-0">
            <Link href="/onboarding">
              <Button variant="default" size="sm" className="h-9 px-4 text-xs font-semibold">
                <UserPlus className="size-3.5 mr-1.5" />
                New joiner
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              className="h-9 px-3 text-xs font-semibold border-indigo-200 bg-indigo-50/50 text-indigo-700 hover:bg-indigo-50"
              onClick={() => setIsPhase1SyncOpen(true)}
            >
              <Link2 className="size-3.5 mr-1.5" />
              Sync from Phase 1
            </Button>
            <Button variant="outline" size="sm" className="h-9 px-3 text-xs font-semibold" onClick={() => setIsCsvImportOpen(true)}>
              <Upload className="size-3.5 mr-1.5" />
              Import CSV
            </Button>
            <Button
              data-tour="add-employee-btn"
              variant="outline"
              size="sm"
              className="h-9 px-3 text-xs font-semibold"
              onClick={() => setIsAddModalOpen(true)}
            >
              Quick add
            </Button>
          </div>
        )}
      </div>

      {activeViewTab === 'org-chart' && <OrgChartView />}

      {activeViewTab === 'celebrations' && <CelebrationsDirectory />}

      {activeViewTab === 'clients' && (
        <div className="space-y-4">
          {/* End-to-End Client Flow Strip */}
          <div className="rounded-2xl border border-indigo-100 bg-gradient-to-r from-indigo-50/70 via-white to-emerald-50/50 p-4 shadow-2xs">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Client Workforce &amp; Billing Flow</h3>
                <p className="text-xs text-slate-500">
                  Synced with <strong>Payroll → Setup → Clients</strong> — manage all client companies and assigned employees from one place.
                </p>
              </div>
              <Link
                href="/payroll"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Open Payroll Master Sheet
                <ChevronRight className="size-3.5" />
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { step: '1', title: 'Add / Import Client', desc: 'Create manually or click Import from CRM' },
                { step: '2', title: 'Set Billing Terms', desc: 'Margin %, VAT %, Insurance & CNPS Risk Class' },
                { step: '3', title: 'Assign Employees', desc: 'Map staff to each client company & site' },
                { step: '4', title: 'Run & Filter Payroll', desc: 'Filter Master Sheet & total payable per client' },
              ].map((item) => (
                <div key={item.step} className="flex items-start gap-2.5 rounded-xl border border-slate-200/80 bg-white px-3 py-2.5">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white">
                    {item.step}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900">{item.title}</div>
                    <div className="text-[11px] text-slate-500">{item.desc}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <PayrollClientsManager />
        </div>
      )}

      {activeViewTab === 'directory' && (
        <>
          {/* ── 2. Glass KPI cards ── */}
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 sm:gap-3">
            <div className="ph2-kpi-card flex items-center justify-between p-3.5 sm:p-4">
              <div className="flex flex-col">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#3867ff]">Total Workforce</span>
                <span className="mt-0.5 text-2xl font-bold tracking-tight text-[#101B35]">{stats.total}</span>
                <span className="text-[11px] font-medium text-slate-500">Across organization</span>
              </div>
              <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#3867ff]/12 to-[#7864ff]/12 text-[#3867ff] ring-1 ring-[#3867ff]/15">
                <Users className="size-4.5" />
              </div>
            </div>

            <div className="ph2-kpi-card flex items-center justify-between p-3.5 sm:p-4">
              <div className="flex flex-col">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-600">Active Status</span>
                <span className="mt-0.5 text-2xl font-bold tracking-tight text-[#101B35]">{stats.active}</span>
                <span className="text-[11px] font-medium text-emerald-600/90">{stats.activePct}% operational</span>
              </div>
              <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100">
                <UserCheck className="size-4.5" />
              </div>
            </div>

            <div className="ph2-kpi-card flex items-center justify-between p-3.5 sm:p-4">
              <div className="flex flex-col">
                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-600">On Leave</span>
                <span className="mt-0.5 text-2xl font-bold tracking-tight text-[#101B35]">{stats.onLeave}</span>
                <span className="text-[11px] font-medium text-slate-500">Scheduled time-off</span>
              </div>
              <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 ring-1 ring-amber-100">
                <UserX className="size-4.5" />
              </div>
            </div>

            <div className="ph2-kpi-card flex items-center justify-between p-3.5 sm:p-4">
              <div className="flex flex-col">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#7864ff]">Portal Access</span>
                <span className="mt-0.5 text-2xl font-bold tracking-tight text-[#101B35]">{stats.withLogin}</span>
                <span className="text-[11px] font-medium text-slate-500">Self-service accounts</span>
              </div>
              <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-[#eef2ff] text-[#7864ff] ring-1 ring-[#7864ff]/20">
                <ShieldCheck className="size-4.5" />
              </div>
            </div>
          </div>

          {/* ── 3. Phase 2 glass filter bar ── */}
          <div className="hry-filter-bar no-scrollbar flex flex-col gap-2 overflow-x-auto p-2.5 sm:flex-row sm:items-center sm:justify-between sm:p-3">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <div className="relative min-w-[220px] max-w-sm flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-[#7864ff]" />
                <input
                  type="text"
                  placeholder="Smart search name, ID, role, email…"
                  value={searchQuery}
                  onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
                  className="ph2-toolbar-search"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => { setSearchQuery(''); setPage(1); }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer text-xs text-slate-400 hover:text-slate-600"
                  >
                    ✕
                  </button>
                )}
              </div>

              <select
                value={departmentFilter}
                onChange={(e) => { setDepartmentFilter(e.target.value); setPage(1); }}
                className="ph2-toolbar-select"
              >
                <option value="ALL">All Departments</option>
                {departments.map((dept) => (
                  <option key={dept} value={dept}>{dept}</option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                className="ph2-toolbar-select"
              >
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">Active</option>
                <option value="ON_LEAVE">On Leave</option>
                <option value="INACTIVE">Inactive</option>
              </select>

              {(searchQuery || departmentFilter !== 'ALL' || statusFilter !== 'ALL') && (
                <button
                  type="button"
                  onClick={() => { setSearchQuery(''); setDepartmentFilter('ALL'); setStatusFilter('ALL'); setPage(1); }}
                  className="cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold text-[#f43f5e] hover:bg-rose-50"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="shrink-0 self-start text-xs font-medium text-slate-500 sm:self-auto">
              Showing <strong className="text-[#101B35]">{filteredEmployees.length}</strong> of{' '}
              <strong className="text-[#101B35]">{employees.length}</strong> employees
            </div>
          </div>

          {/* ── 4. Soft ice tip ── */}
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/70 bg-white/60 px-3.5 py-2 text-xs text-slate-600 shadow-sm backdrop-blur-md">
            <div className="flex items-center gap-2">
              <span className="flex size-5 items-center justify-center rounded-full bg-[#eef2ff] text-[10px] font-bold text-[#3867ff] ring-1 ring-[#3867ff]/20">i</span>
              <span>
                <strong className="text-[#101B35]">Tip:</strong> Provision new hires via Onboarding. Link portal accounts in{' '}
                <Link href="/users" className="font-semibold text-[#3867ff] underline hover:text-[#7864ff]">
                  Users
                </Link>.
              </span>
            </div>
            {employees.some((e) => !e.hasLogin) && (
              <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-100">
                {employees.filter(e => !e.hasLogin).length} pending portal link
              </span>
            )}
          </div>

          {/* ── 5. Phase 2 table shell + pagination ── */}
          <DataTable
            data={sortedEmployees}
            columns={columns}
            keyExtractor={(row) => row.id}
            sortColumn={sortColumn}
            sortDirection={sortDirection}
            onSort={handleSort}
            onRowClick={(row) => router.push(withEmbedQuery(`/employees/${row.id}`))}
            pagination={{
              page,
              perPage,
              total: sortedEmployees.length,
              onPageChange: setPage,
              onPerPageChange: setPerPage,
              perPageOptions: [10, 25, 50, 100],
            }}
          />
        </>
      )}

      <Phase1SyncModal
        open={isPhase1SyncOpen}
        onClose={() => setIsPhase1SyncOpen(false)}
        onSynced={() => {
          void refreshEmployees()
          void loadEmployeeSalaries()
        }}
      />

      <BulkImportModal
        mode="employees"
        open={isCsvImportOpen}
        onClose={() => setIsCsvImportOpen(false)}
        onImported={() => {
          void refreshEmployees()
        }}
      />

      <HrmsPopupShell
        open={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        title="Add Employee"
        subtitle="Create a roster record and optional portal access."
        icon={UserPlus}
        size="lg"
      >
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground">Employee ID</label>
                  <input
                    type="text"
                    required
                    placeholder="Employee ID"
                    className="w-full px-3 py-2 bg-background border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                    value={formData.employeeId}
                    onChange={(e) => setFormData({ ...formData, employeeId: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-muted-foreground">Department</label>
                    {masterDepartments.length > 0 && (
                      <span className="text-[10px] text-indigo-600 font-semibold">{masterDepartments.length} in Master Data</span>
                    )}
                  </div>
                  <input
                    type="text"
                    required
                    list="master-dept-list"
                    placeholder="Engineering"
                    className="w-full px-3 py-2 bg-background border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                    value={formData.department}
                    onChange={(e) => setFormData({ ...formData, department: e.target.value })}
                  />
                  <datalist id="master-dept-list">
                    {masterDepartments.map((dept) => (
                      <option key={dept.id} value={dept.name}>
                        {dept.name} ({dept.code})
                      </option>
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground">Assigned location (auto-punch)</label>
                <select
                  className="w-full px-3 py-2 bg-background border border-border rounded-md text-sm text-foreground"
                  value={formData.locationId}
                  onChange={(e) => setFormData({ ...formData, locationId: e.target.value })}
                >
                  <option value="">None</option>
                  {workLocations.map((loc) => (
                    <option key={loc.id} value={loc.id}>{loc.name}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground">First Name</label>
                  <input
                    type="text"
                    required
                    placeholder="John"
                    className="w-full px-3 py-2 bg-background border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                    value={formData.firstName}
                    onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground">Last Name</label>
                  <input
                    type="text"
                    required
                    placeholder="Doe"
                    className="w-full px-3 py-2 bg-background border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                    value={formData.lastName}
                    onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground">Work Email</label>
                  <input
                    type="email"
                    required
                    placeholder="john.doe@company.com"
                    className="w-full px-3 py-2 bg-background border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground">Phone</label>
                  <input
                    type="tel"
                    placeholder="+91 98765 43210"
                    className="w-full px-3 py-2 bg-background border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-muted-foreground">Designation</label>
                  {masterDesignations.length > 0 && (
                    <span className="text-[10px] text-indigo-600 font-semibold">{masterDesignations.length} in Master Data</span>
                  )}
                </div>
                <input
                  type="text"
                  required
                  list="master-desig-list"
                  placeholder="Software Engineer"
                  className="w-full px-3 py-2 bg-background border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                  value={formData.designation}
                  onChange={(e) => setFormData({ ...formData, designation: e.target.value })}
                />
                <datalist id="master-desig-list">
                  {masterDesignations.map((des) => (
                    <option key={des.id} value={des.title}>
                      {des.title} ({des.code})
                    </option>
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground">Joining Date</label>
                  <input
                    type="date"
                    required
                    className="w-full px-3 py-2 bg-background border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                    value={formData.joiningDate}
                    onChange={(e) => setFormData({ ...formData, joiningDate: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground">Status</label>
                  <select
                    className="w-full px-3 py-2 bg-background border border-border rounded-md text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                  >
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="INACTIVE">INACTIVE</option>
                    <option value="ON_LEAVE">ON LEAVE</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-border">
                <span className="text-xs text-muted-foreground">Web clock-in permission</span>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    className="sr-only peer"
                    checked={formData.allowWebPunch}
                    onChange={(e) => setFormData({ ...formData, allowWebPunch: e.target.checked })}
                  />
                  <div className="w-11 h-6 bg-muted peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-background after:border-border after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
                </label>
              </div>

              <div className="pt-4 flex justify-end gap-3 border-t border-border">
                <Button 
                  type="button" 
                  variant="outline" 
                  onClick={() => setIsAddModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button 
                  type="submit" 
                  variant="default"
                >
                  Save Employee
                </Button>
              </div>
            </form>
      </HrmsPopupShell>
      {canDelete && (
        <HrmsBulkBar
          count={selectedIds.size}
          noun="employee"
          deleting={bulkDeleting}
          onDelete={handleBulkDelete}
          onClear={() => setSelectedIds(new Set())}
        />
      )}
      {!canDelete && selectedIds.size > 0 && (
        <HrmsBulkBar
          count={selectedIds.size}
          noun="employee"
          onClear={() => setSelectedIds(new Set())}
        />
      )}
    </div>
  )
}
