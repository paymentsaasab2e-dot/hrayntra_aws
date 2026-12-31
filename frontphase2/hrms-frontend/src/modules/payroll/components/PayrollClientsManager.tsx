'use client'

import * as React from 'react'
import { Button, Input, Select } from '@hryantra/ui'
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Download,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { api } from '@/shared/api'
import { hrmsConfirm } from '@/shared/HrmsDialogHost'
import { useStore } from '@/store/StoreProvider'

export interface PayrollClient {
  id: string
  name: string
  code: string
  country: string
  currencyCode: string
  city?: string | null
  contactName?: string | null
  contactEmail?: string | null
  marginPct: number
  vatPct: number
  vatOn: 'MARGIN' | 'TOTAL'
  insurancePerPerson: number
  riskClass: 'A' | 'B' | 'C'
  payBasis: 'GROSS' | 'NET_FLAT'
  source?: 'MANUAL' | 'CRM' | 'RECRUITMENT'
  externalId?: string | null
  isActive: boolean
  assignedCount: number
  assignedEmployeeIds: string[]
}

interface ExternalClientOption {
  externalId: string
  name: string
  industry: string | null
  city: string | null
  status: string
  website: string | null
  source: 'CRM' | 'RECRUITMENT'
  alreadyImported: boolean
}

const EMPTY_FORM = {
  name: '',
  code: '',
  country: 'CM',
  currencyCode: 'XAF',
  city: '',
  contactName: '',
  contactEmail: '',
  marginPct: '10',
  vatPct: '19.25',
  vatOn: 'MARGIN' as 'MARGIN' | 'TOTAL',
  insurancePerPerson: '0',
  riskClass: 'A' as 'A' | 'B' | 'C',
  payBasis: 'GROSS' as 'GROSS' | 'NET_FLAT',
}

export function PayrollClientsManager() {
  const { employees } = useStore()
  const [clients, setClients] = React.useState<PayrollClient[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState('')
  const [notice, setNotice] = React.useState('')
  const [cardSearch, setCardSearch] = React.useState('')

  // Bulk select on imported client cards (easy cleanup)
  const [selectedCardIds, setSelectedCardIds] = React.useState<Set<string>>(new Set())
  const [bulkDeleting, setBulkDeleting] = React.useState(false)

  // Import Selector Modal (CRM / Recruitment)
  const [importSource, setImportSource] = React.useState<'CRM' | 'RECRUITMENT' | null>(null)
  const [importLoading, setImportLoading] = React.useState(false)
  const [importSubmitting, setImportSubmitting] = React.useState(false)
  const [importItems, setImportItems] = React.useState<ExternalClientOption[]>([])
  const [importSearch, setImportSearch] = React.useState('')
  const [selectedImportIds, setSelectedImportIds] = React.useState<Set<string>>(new Set())

  // Create / Edit modal
  const [formOpen, setFormOpen] = React.useState(false)
  const [editing, setEditing] = React.useState<PayrollClient | null>(null)
  const [form, setForm] = React.useState(EMPTY_FORM)
  const [saving, setSaving] = React.useState(false)

  // Assign modal
  const [assigning, setAssigning] = React.useState<PayrollClient | null>(null)
  const [selectedEmpIds, setSelectedEmpIds] = React.useState<Set<string>>(new Set())
  const [empSearch, setEmpSearch] = React.useState('')
  const [assignSaving, setAssignSaving] = React.useState(false)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await api.payroll.clients.list()
      setClients(Array.isArray(res?.data) ? res.data : [])
      setSelectedCardIds(new Set())
    } catch (e: any) {
      setError(e?.message || 'Could not load payroll clients.')
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    void load()
  }, [load])

  const openImportModal = async (source: 'CRM' | 'RECRUITMENT') => {
    setImportSource(source)
    setImportLoading(true)
    setImportItems([])
    setImportSearch('')
    setSelectedImportIds(new Set())
    setError('')
    try {
      const res = await api.payroll.clients.listImportSources(source)
      const list: ExternalClientOption[] = Array.isArray(res?.data?.items) ? res.data.items : []
      setImportItems(list)
    } catch (e: any) {
      setError(e?.message || `Could not load ${source === 'RECRUITMENT' ? 'Recruitment' : 'CRM'} clients.`)
      setImportSource(null)
    } finally {
      setImportLoading(false)
    }
  }

  const filteredImportItems = React.useMemo(() => {
    const q = importSearch.trim().toLowerCase()
    if (!q) return importItems
    return importItems.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        (i.city || '').toLowerCase().includes(q) ||
        (i.industry || '').toLowerCase().includes(q) ||
        (i.status || '').toLowerCase().includes(q)
    )
  }, [importItems, importSearch])

  const availableFilteredImport = React.useMemo(
    () => filteredImportItems.filter((i) => !i.alreadyImported),
    [filteredImportItems]
  )

  const allAvailableChecked =
    availableFilteredImport.length > 0 &&
    availableFilteredImport.every((i) => selectedImportIds.has(i.externalId))

  const toggleSelectAllImport = () => {
    setSelectedImportIds((prev) => {
      const next = new Set(prev)
      if (allAvailableChecked) {
        for (const i of availableFilteredImport) next.delete(i.externalId)
      } else {
        for (const i of availableFilteredImport) next.add(i.externalId)
      }
      return next
    })
  }

  const handleConfirmImport = async () => {
    if (!importSource || selectedImportIds.size === 0) return
    setImportSubmitting(true)
    setError('')
    try {
      const res = await api.payroll.clients.importCrm({
        source: importSource,
        externalIds: Array.from(selectedImportIds),
      })
      const count = res?.data?.imported ?? 0
      setNotice(
        `Imported ${count} selected client(s) from ${
          importSource === 'RECRUITMENT' ? 'Recruitment' : 'CRM'
        }. Click "Assign Employees" on any client card below.`
      )
      setImportSource(null)
      await load()
    } catch (e: any) {
      setError(e?.message || 'Could not import selected clients.')
    } finally {
      setImportSubmitting(false)
    }
  }

  const openCreate = () => {
    setEditing(null)
    setForm(EMPTY_FORM)
    setError('')
    setFormOpen(true)
  }

  const openEdit = (c: PayrollClient) => {
    setEditing(c)
    setForm({
      name: c.name,
      code: c.code,
      country: c.country || 'CM',
      currencyCode: c.currencyCode || 'XAF',
      city: c.city || '',
      contactName: c.contactName || '',
      contactEmail: c.contactEmail || '',
      marginPct: String(c.marginPct ?? 0),
      vatPct: String(c.vatPct ?? 0),
      vatOn: c.vatOn === 'TOTAL' ? 'TOTAL' : 'MARGIN',
      insurancePerPerson: String(c.insurancePerPerson ?? 0),
      riskClass: c.riskClass || 'A',
      payBasis: c.payBasis || 'GROSS',
    })
    setError('')
    setFormOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.name.trim()) {
      setError('Client name is required.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const payload = {
        ...form,
        marginPct: Number(form.marginPct) || 0,
        vatPct: Number(form.vatPct) || 0,
        insurancePerPerson: Number(form.insurancePerPerson) || 0,
      }
      if (editing) {
        await api.payroll.clients.update(editing.id, payload)
        setNotice(
          `Updated "${form.name}" and synced billing rates to ${editing.assignedCount} assigned employee(s).`
        )
      } else {
        await api.payroll.clients.create(payload)
        setNotice(`Created client "${form.name}". Click "Assign Employees" to link staff.`)
      }
      setFormOpen(false)
      await load()
    } catch (err: any) {
      setError(err?.message || 'Could not save client.')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (c: PayrollClient) => {
    const ok = await hrmsConfirm(
      `Delete payroll client "${c.name}"? Assigned employees (${c.assignedCount}) will be detached without deleting employee records.`
    )
    if (!ok) return
    setError('')
    try {
      await api.payroll.clients.remove(c.id)
      setNotice(`Deleted client "${c.name}".`)
      await load()
    } catch (err: any) {
      setError(err?.message || 'Could not delete client.')
    }
  }

  const handleBulkDelete = async () => {
    if (selectedCardIds.size === 0) return
    const ok = await hrmsConfirm(
      `Delete ${selectedCardIds.size} selected client(s)? Assigned employees will be detached cleanly (employee records are kept).`
    )
    if (!ok) return
    setBulkDeleting(true)
    setError('')
    try {
      const res = await api.payroll.clients.bulkDelete(Array.from(selectedCardIds))
      setNotice(`Deleted ${res?.data?.deleted ?? selectedCardIds.size} client(s).`)
      await load()
    } catch (err: any) {
      setError(err?.message || 'Could not delete selected clients.')
    } finally {
      setBulkDeleting(false)
    }
  }

  const openAssign = (c: PayrollClient) => {
    setAssigning(c)
    setSelectedEmpIds(new Set(c.assignedEmployeeIds || []))
    setEmpSearch('')
    setError('')
  }

  const handleSaveAssign = async () => {
    if (!assigning) return
    setAssignSaving(true)
    setError('')
    try {
      const res = await api.payroll.clients.assignEmployees(
        assigning.id,
        Array.from(selectedEmpIds)
      )
      setNotice(
        `Assigned ${res?.data?.assigned ?? selectedEmpIds.size} employee(s) to "${assigning.name}". Next payroll run will apply its margin, VAT, insurance & risk class.`
      )
      setAssigning(null)
      await load()
    } catch (err: any) {
      setError(err?.message || 'Could not assign employees.')
    } finally {
      setAssignSaving(false)
    }
  }

  const filteredClients = React.useMemo(() => {
    const q = cardSearch.trim().toLowerCase()
    if (!q) return clients
    return clients.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        (c.city || '').toLowerCase().includes(q)
    )
  }, [clients, cardSearch])

  const allCardsSelected =
    filteredClients.length > 0 && filteredClients.every((c) => selectedCardIds.has(c.id))

  // Map employee mongoId → current client name (for conflict awareness)
  const currentClientByEmp = React.useMemo(() => {
    const m = new Map<string, string>()
    for (const c of clients) {
      for (const id of c.assignedEmployeeIds || []) {
        m.set(id, c.name)
      }
    }
    return m
  }, [clients])

  const assignableEmployees = React.useMemo(() => {
    const q = empSearch.trim().toLowerCase()
    return employees.filter((e) => {
      if (!e.recordId) return false
      if (!q) return true
      return (
        e.name.toLowerCase().includes(q) ||
        e.id.toLowerCase().includes(q) ||
        e.department.toLowerCase().includes(q) ||
        e.designation.toLowerCase().includes(q)
      )
    })
  }, [employees, empSearch])

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-gradient-to-r from-slate-50 via-white to-indigo-50/40 p-4">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-slate-900 text-white">
            <Building2 className="size-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Payroll Clients &amp; Site Billing Rules ({clients.length})
            </h3>
            <p className="text-xs text-slate-500">
              Pick exact clients from <strong>CRM</strong> or <strong>Recruitment</strong>, set Margin %, VAT %, Insurance, and CNPS Risk Class, and assign employees.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => openImportModal('CRM')}>
            <Download className="mr-1.5 size-3.5" /> Import from CRM
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => openImportModal('RECRUITMENT')}
            className="border-indigo-200 bg-indigo-50/50 text-indigo-700 hover:bg-indigo-50"
          >
            <Download className="mr-1.5 size-3.5" /> Import from Recruitment
          </Button>
          <Button size="sm" onClick={openCreate}>
            <Plus className="mr-1.5 size-3.5" /> Add Client
          </Button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-800">
          <AlertCircle className="size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-800">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="size-4 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice('')}>
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {/* Search & Bulk Cleanup Toolbar */}
      {clients.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={allCardsSelected}
                onChange={() => {
                  setSelectedCardIds(
                    allCardsSelected ? new Set() : new Set(filteredClients.map((c) => c.id))
                  )
                }}
                className="rounded border-slate-300 accent-indigo-600"
              />
              Select All ({filteredClients.length})
            </label>
            {selectedCardIds.size > 0 && (
              <Button
                variant="outline"
                size="sm"
                disabled={bulkDeleting}
                onClick={handleBulkDelete}
                className="h-7 border-rose-200 bg-rose-50 px-2.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
              >
                <Trash2 className="mr-1 size-3" />
                {bulkDeleting ? 'Deleting…' : `Delete Selected (${selectedCardIds.size})`}
              </Button>
            )}
          </div>
          <div className="relative w-56">
            <Search className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-slate-400" />
            <input
              type="text"
              value={cardSearch}
              onChange={(e) => setCardSearch(e.target.value)}
              placeholder="Search added clients..."
              className="h-8 w-full rounded-lg border border-slate-200 pl-8 pr-2.5 text-xs focus:border-indigo-400 focus:outline-none"
            />
          </div>
        </div>
      )}

      {/* Client Cards */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-2xl border border-slate-200 bg-slate-50" />
          ))}
        </div>
      ) : filteredClients.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white py-14 text-center">
          <Building2 className="mb-3 size-10 text-slate-300" />
          <h4 className="text-sm font-bold text-slate-800">
            {clients.length === 0 ? 'No payroll clients added yet' : 'No matching clients'}
          </h4>
          <p className="mt-1 max-w-md text-xs text-slate-500">
            {clients.length === 0
              ? 'Click Import from CRM or Import from Recruitment to choose the exact clients you want here, or add one manually.'
              : 'Try clearing your search query.'}
          </p>
          {clients.length === 0 && (
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button variant="outline" size="sm" onClick={() => openImportModal('CRM')}>
                Import from CRM
              </Button>
              <Button variant="outline" size="sm" onClick={() => openImportModal('RECRUITMENT')}>
                Import from Recruitment
              </Button>
              <Button size="sm" onClick={openCreate}>
                <Plus className="mr-1.5 size-3.5" /> Add Client
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredClients.map((c) => {
            const isChecked = selectedCardIds.has(c.id)
            return (
              <div
                key={c.id}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-4 shadow-2xs transition-all hover:shadow-md ${
                  isChecked ? 'border-indigo-400 ring-1 ring-indigo-300' : 'border-slate-200'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {
                          setSelectedCardIds((prev) => {
                            const next = new Set(prev)
                            if (next.has(c.id)) next.delete(c.id)
                            else next.add(c.id)
                            return next
                          })
                        }}
                        className="mt-1 rounded border-slate-300 accent-indigo-600"
                      />
                      <div className="min-w-0">
                        <h4 className="truncate text-sm font-bold text-slate-900">{c.name}</h4>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                            {c.code}
                          </span>
                          <span>
                            {c.country} · {c.currencyCode}
                          </span>
                          {c.source && c.source !== 'MANUAL' && (
                            <span
                              className={`rounded border px-1.5 py-0 text-[9px] font-bold uppercase ${
                                c.source === 'RECRUITMENT'
                                  ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                                  : 'border-sky-200 bg-sky-50 text-sky-700'
                              }`}
                            >
                              {c.source}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                      <Users className="size-3" /> {c.assignedCount}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-slate-100 bg-slate-50/80 p-2.5 text-[11px]">
                    <div>
                      <span className="block text-[10px] font-semibold uppercase text-slate-400">Margin</span>
                      <span className="font-bold text-slate-800">{c.marginPct}%</span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-semibold uppercase text-slate-400">
                        VAT ({c.vatOn === 'TOTAL' ? 'on Total' : 'on Margin'})
                      </span>
                      <span className="font-bold text-slate-800">{c.vatPct}%</span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-semibold uppercase text-slate-400">Insurance / Emp</span>
                      <span className="font-bold text-slate-800">
                        {new Intl.NumberFormat('en-US').format(c.insurancePerPerson || 0)} {c.currencyCode}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-semibold uppercase text-slate-400">Risk Class</span>
                      <span className="font-bold text-slate-800">
                        Class {c.riskClass} ({c.riskClass === 'C' ? '5%' : c.riskClass === 'B' ? '2.5%' : '1.75%'})
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <Button size="sm" onClick={() => openAssign(c)} className="h-8 text-xs">
                    <Users className="mr-1.5 size-3.5" /> Assign Employees
                  </Button>
                  <div className="flex items-center gap-1">
                    <Button variant="outline" size="sm" onClick={() => openEdit(c)} className="h-8 px-2.5 text-xs">
                      <Pencil className="size-3.5" />
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleDelete(c)}
                      className="h-8 px-2.5 text-xs text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* ─── SELECTIVE IMPORT MODAL (CRM / RECRUITMENT) ─── */}
      {importSource && (
        <div className="fixed inset-0 z-[240] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]">
          <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Import Clients from {importSource === 'RECRUITMENT' ? 'Recruitment' : 'CRM'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Select only the clients you want to add below. Already-imported clients are skipped automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportSource(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-200"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-2.5">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-slate-400" />
                <input
                  type="text"
                  value={importSearch}
                  onChange={(e) => setImportSearch(e.target.value)}
                  placeholder="Search client name, city, industry..."
                  className="h-8 w-full rounded-lg border border-slate-200 pl-8 pr-3 text-xs focus:border-indigo-400 focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs"
                  disabled={availableFilteredImport.length === 0}
                  onClick={toggleSelectAllImport}
                >
                  {allAvailableChecked ? 'Clear All' : `Select All (${availableFilteredImport.length})`}
                </Button>
                <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700 border border-indigo-200">
                  {selectedImportIds.size} selected
                </span>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-slate-100">
              {importLoading ? (
                <div className="flex h-52 items-center justify-center text-xs text-slate-500">
                  Loading {importSource === 'RECRUITMENT' ? 'Recruitment' : 'CRM'} clients…
                </div>
              ) : filteredImportItems.length === 0 ? (
                <div className="flex h-52 flex-col items-center justify-center px-6 text-center text-xs text-slate-500">
                  <Building2 className="mb-2 size-8 text-slate-300" />
                  No {importSource === 'RECRUITMENT' ? 'Recruitment' : 'CRM'} clients found.
                </div>
              ) : (
                filteredImportItems.map((item) => {
                  const checked = selectedImportIds.has(item.externalId)
                  return (
                    <label
                      key={item.externalId}
                      className={`flex items-center justify-between gap-3 px-5 py-2.5 text-xs transition-colors ${
                        item.alreadyImported
                          ? 'bg-slate-50/70 opacity-65 cursor-not-allowed'
                          : checked
                            ? 'bg-indigo-50/40 cursor-pointer hover:bg-indigo-50/60'
                            : 'cursor-pointer hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <input
                          type="checkbox"
                          disabled={item.alreadyImported}
                          checked={item.alreadyImported ? true : checked}
                          onChange={() => {
                            if (item.alreadyImported) return
                            setSelectedImportIds((prev) => {
                              const next = new Set(prev)
                              if (next.has(item.externalId)) next.delete(item.externalId)
                              else next.add(item.externalId)
                              return next
                            })
                          }}
                          className="rounded border-slate-300 accent-indigo-600"
                        />
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-slate-900">{item.name}</div>
                          <div className="truncate text-[11px] text-slate-500">
                            {[item.industry, item.city, item.status].filter(Boolean).join(' · ') || '—'}
                          </div>
                        </div>
                      </div>
                      {item.alreadyImported ? (
                        <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                          Already Imported
                        </span>
                      ) : (
                        <span className="shrink-0 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600">
                          {item.status}
                        </span>
                      )}
                    </label>
                  )
                })
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <span className="text-[11px] text-slate-500">
                Total in {importSource === 'RECRUITMENT' ? 'Recruitment' : 'CRM'}:{' '}
                <strong>{importItems.length}</strong> · Available:{' '}
                <strong>{importItems.filter((i) => !i.alreadyImported).length}</strong>
              </span>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setImportSource(null)} disabled={importSubmitting}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={handleConfirmImport}
                  disabled={importSubmitting || selectedImportIds.size === 0}
                >
                  <Download className="mr-1.5 size-3.5" />
                  {importSubmitting ? 'Importing…' : `Import Selected (${selectedImportIds.size})`}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-[230] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleSave}
            className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {editing ? `Edit Client: ${editing.name}` : 'Add Payroll Client'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Billing rates apply automatically to all assigned employees on the next payroll run.
                </p>
              </div>
              <button type="button" onClick={() => setFormOpen(false)} className="rounded p-1 text-slate-400 hover:bg-slate-100">
                <X className="size-4" />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-5 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="font-semibold text-slate-700">
                  Client Name *
                  <Input
                    className="mt-1"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g. Africa Access Cameroon"
                    required
                  />
                </label>
                <label className="font-semibold text-slate-700">
                  Client Code
                  <Input
                    className="mt-1 font-mono"
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                    placeholder="Auto-generated if empty"
                  />
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <label className="font-semibold text-slate-700">
                  Country
                  <Select
                    className="mt-1"
                    value={form.country}
                    onChange={(e) => {
                      const cc = e.target.value
                      setForm({
                        ...form,
                        country: cc,
                        currencyCode:
                          cc === 'CM' || cc === 'TD'
                            ? 'XAF'
                            : cc === 'AE'
                              ? 'AED'
                              : cc === 'US'
                                ? 'USD'
                                : cc === 'SG'
                                  ? 'SGD'
                                  : 'INR',
                        vatPct: cc === 'CM' ? '19.25' : form.vatPct,
                      })
                    }}
                  >
                    <option value="CM">Cameroon (CM)</option>
                    <option value="TD">Chad (TD)</option>
                    <option value="IN">India (IN)</option>
                    <option value="AE">UAE (AE)</option>
                    <option value="US">USA (US)</option>
                    <option value="SG">Singapore (SG)</option>
                  </Select>
                </label>
                <label className="font-semibold text-slate-700">
                  Currency
                  <Input
                    className="mt-1 font-mono"
                    value={form.currencyCode}
                    onChange={(e) => setForm({ ...form, currencyCode: e.target.value.toUpperCase() })}
                  />
                </label>
                <label className="font-semibold text-slate-700">
                  City / Site
                  <Input
                    className="mt-1"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    placeholder="Douala"
                  />
                </label>
              </div>

              <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-2">
                <label className="font-semibold text-slate-700">
                  Agency Margin (%)
                  <Input
                    className="mt-1 bg-white"
                    type="number"
                    step="0.01"
                    value={form.marginPct}
                    onChange={(e) => setForm({ ...form, marginPct: e.target.value })}
                  />
                </label>
                <label className="font-semibold text-slate-700">
                  VAT (%)
                  <Input
                    className="mt-1 bg-white"
                    type="number"
                    step="0.01"
                    value={form.vatPct}
                    onChange={(e) => setForm({ ...form, vatPct: e.target.value })}
                  />
                </label>
                <label className="font-semibold text-slate-700">
                  VAT Basis
                  <Select
                    className="mt-1 bg-white"
                    value={form.vatOn}
                    onChange={(e) => setForm({ ...form, vatOn: e.target.value as 'MARGIN' | 'TOTAL' })}
                  >
                    <option value="MARGIN">VAT on Margin only</option>
                    <option value="TOTAL">VAT on Total Invoice</option>
                  </Select>
                </label>
                <label className="font-semibold text-slate-700">
                  Insurance / Person ({form.currencyCode})
                  <Input
                    className="mt-1 bg-white"
                    type="number"
                    step="1"
                    value={form.insurancePerPerson}
                    onChange={(e) => setForm({ ...form, insurancePerPerson: e.target.value })}
                  />
                </label>
                <label className="font-semibold text-slate-700">
                  CNPS Work Accident Risk
                  <Select
                    className="mt-1 bg-white"
                    value={form.riskClass}
                    onChange={(e) => setForm({ ...form, riskClass: e.target.value as 'A' | 'B' | 'C' })}
                  >
                    <option value="A">Class A (1.75% — Office / Admin)</option>
                    <option value="B">Class B (2.50% — Medium Risk)</option>
                    <option value="C">Class C (5.00% — Heavy / Industrial)</option>
                  </Select>
                </label>
                <label className="font-semibold text-slate-700">
                  Pay Basis
                  <Select
                    className="mt-1 bg-white"
                    value={form.payBasis}
                    onChange={(e) => setForm({ ...form, payBasis: e.target.value as 'GROSS' | 'NET_FLAT' })}
                  >
                    <option value="GROSS">Gross Salary</option>
                    <option value="NET_FLAT">Net Flat</option>
                  </Select>
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="font-semibold text-slate-700">
                  Contact Person
                  <Input
                    className="mt-1"
                    value={form.contactName}
                    onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                  />
                </label>
                <label className="font-semibold text-slate-700">
                  Contact Email
                  <Input
                    className="mt-1"
                    type="email"
                    value={form.contactEmail}
                    onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                  />
                </label>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <Button type="button" variant="outline" size="sm" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? 'Saving…' : editing ? 'Save Changes' : 'Create Client'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Assign Employees Modal */}
      {assigning && (
        <div className="fixed inset-0 z-[230] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]">
          <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Assign Employees — {assigning.name}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Selected: <strong>{selectedEmpIds.size}</strong> employee(s) · Margin {assigning.marginPct}% · VAT {assigning.vatPct}%
                </p>
              </div>
              <button type="button" onClick={() => setAssigning(null)} className="rounded p-1 text-slate-400 hover:bg-slate-100">
                <X className="size-4" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-2.5">
              <div className="relative flex-1">
                <Search className="absolute left-2.5 top-2 size-3.5 text-slate-400" />
                <input
                  type="text"
                  value={empSearch}
                  onChange={(e) => setEmpSearch(e.target.value)}
                  placeholder="Search employees by name, code, dept..."
                  className="h-8 w-full rounded-lg border border-slate-200 pl-8 pr-3 text-xs focus:border-indigo-400 focus:outline-none"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() => {
                  const ids = assignableEmployees.map((e) => e.recordId!).filter(Boolean)
                  const allChecked = ids.length > 0 && ids.every((id) => selectedEmpIds.has(id))
                  setSelectedEmpIds(allChecked ? new Set() : new Set(ids))
                }}
              >
                {assignableEmployees.length > 0 &&
                assignableEmployees.every((e) => e.recordId && selectedEmpIds.has(e.recordId))
                  ? 'Clear All'
                  : 'Select All'}
              </Button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-slate-100">
              {assignableEmployees.map((emp) => {
                const rid = emp.recordId!
                const checked = selectedEmpIds.has(rid)
                const otherClient = currentClientByEmp.get(rid)
                return (
                  <label
                    key={rid}
                    className={`flex cursor-pointer items-center justify-between gap-3 px-5 py-2.5 text-xs transition-colors hover:bg-indigo-50/40 ${
                      checked ? 'bg-indigo-50/25' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          setSelectedEmpIds((prev) => {
                            const next = new Set(prev)
                            if (next.has(rid)) next.delete(rid)
                            else next.add(rid)
                            return next
                          })
                        }}
                        className="rounded border-slate-300 accent-indigo-600"
                      />
                      <div>
                        <div className="font-semibold text-slate-900">
                          {emp.name} <span className="font-mono text-[10px] text-slate-400">{emp.id}</span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {emp.designation} · {emp.department}
                        </div>
                      </div>
                    </div>
                    {otherClient && otherClient !== assigning.name && (
                      <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                        Currently: {otherClient}
                      </span>
                    )}
                  </label>
                )
              })}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <Button variant="outline" size="sm" onClick={() => setAssigning(null)} disabled={assignSaving}>
                Cancel
              </Button>
              <Button size="sm" onClick={handleSaveAssign} disabled={assignSaving}>
                {assignSaving ? 'Saving…' : `Save Assignment (${selectedEmpIds.size})`}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
