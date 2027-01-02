"use client"

import * as React from 'react'
import {
  PageHeroBanner,
  SectionCard,
  Button,
  Input,
  FormGrid,
  FormField,
  FormFieldInput,
  MetricStatCard,
  StatusBadge,
} from '@hryantra/ui'
import { useStore } from '@/store/StoreProvider'
import { api } from '@/shared/api'
import { hrmsConfirm } from '@/shared/HrmsDialogHost'
import { HRMS_COUNTRY_OPTIONS, formatAssignmentLabel, getCountryMeta } from '@/shared/countries'
import { DuplicateToCountryModal } from '@/shared/DuplicateToCountryModal'
import { AssignCountryEmployeesModal, type AssignmentMode } from '@/shared/AssignCountryEmployeesModal'
import {
  FileText,
  Shield,
  CheckCircle2,
  CalendarDays,
  Clock,
  LogOut,
  FileUp,
  ScrollText,
  Globe2,
  Sparkles,
  Plus,
  Copy,
  Users,
  Trash2,
  Search,
  Eye,
} from 'lucide-react'

type HrRules = {
  leave: Record<string, number>
  attendance: Record<string, number | string | boolean>
  exit: Record<string, number | boolean>
}

function docStatusBadge(status: string) {
  const map: Record<string, 'Approved' | 'Pending' | 'Draft' | 'Rejected'> = {
    PUBLISHED: 'Approved',
    DRAFT: 'Draft',
    ARCHIVED: 'Rejected',
  }
  return map[status] || 'Pending'
}

export default function PoliciesPage() {
  const { hasTab, currentUserRole, employees } = useStore()
  const canManage =
    currentUserRole === 'HR' ||
    currentUserRole === 'Superadmin' ||
    currentUserRole === 'Admin' ||
    hasTab('settings')

  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [success, setSuccess] = React.useState<string | null>(null)
  const [tab, setTab] = React.useState<'list' | 'create' | 'packs'>('list')
  const [countryFilter, setCountryFilter] = React.useState('ALL')
  const [searchTerm, setSearchTerm] = React.useState('')

  const [documents, setDocuments] = React.useState<any[]>([])
  const [active, setActive] = React.useState<{ rules: HrRules; version: any } | null>(null)
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [selectedDoc, setSelectedDoc] = React.useState<any>(null)
  const [rules, setRules] = React.useState<HrRules | null>(null)

  const [packs, setPacks] = React.useState<any[]>([])
  const [regulations, setRegulations] = React.useState<any[]>([])

  // Create form
  const [newTitle, setNewTitle] = React.useState('')
  const [newCountry, setNewCountry] = React.useState('CM')
  const [newMode, setNewMode] = React.useState<AssignmentMode>('COUNTRY')
  const [newEmpIds, setNewEmpIds] = React.useState<Set<string>>(new Set())
  const [newEmpSearch, setNewEmpSearch] = React.useState('')
  const [newSummary, setNewSummary] = React.useState('')
  const [uploadFile, setUploadFile] = React.useState<File | null>(null)
  const [selectedRegIds, setSelectedRegIds] = React.useState<string[]>([])
  const [saving, setSaving] = React.useState(false)
  const [applyingPack, setApplyingPack] = React.useState<string | null>(null)

  // Duplicate & Assign modals
  const [dupDoc, setDupDoc] = React.useState<any>(null)
  const [duplicating, setDuplicating] = React.useState(false)
  const [assignDoc, setAssignDoc] = React.useState<any>(null)
  const [assigning, setAssigning] = React.useState(false)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      if (canManage) {
        const [activeRes, listRes, packsRes, regsRes] = await Promise.all([
          api.policies.getActive().catch(() => ({ data: null })),
          api.policies.list('ALL').catch(() => ({ data: [] })),
          api.policies.listPacks('ALL').catch(() => ({ data: [] })),
          api.policies.listRegulations().catch(() => ({ data: [] })),
        ])
        setActive(activeRes?.data || null)
        setRules((prev) => prev || activeRes?.data?.rules || null)
        setDocuments(Array.isArray(listRes?.data) ? listRes.data : [])
        setPacks(Array.isArray(packsRes?.data) ? packsRes.data : [])
        setRegulations(Array.isArray(regsRes?.data) ? regsRes.data : [])
      } else {
        const [activeRes, mineRes] = await Promise.all([
          api.policies.getActive().catch(() => ({ data: null })),
          api.policies.listMine().catch(() => ({ data: [] })),
        ])
        setActive(activeRes?.data || null)
        setDocuments(Array.isArray(mineRes?.data) ? mineRes.data : [])
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load policies')
    } finally {
      setLoading(false)
    }
  }, [canManage])

  React.useEffect(() => {
    void load()
  }, [load])

  const openDoc = async (id: string) => {
    try {
      const res = await api.policies.getById(id)
      setSelectedId(id)
      setSelectedDoc(res?.data)
      setRules(res?.data?.draftRules || active?.rules || null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load document')
    }
  }

  const countryCounts = React.useMemo(() => {
    const m = new Map<string, number>()
    for (const d of documents) {
      const c = String(d.region || 'GLOBAL').toUpperCase()
      m.set(c, (m.get(c) || 0) + 1)
    }
    return m
  }, [documents])

  const filterCountryCodes = React.useMemo(() => {
    const set = new Set<string>(['CM', 'IN', 'GLOBAL'])
    for (const c of countryCounts.keys()) set.add(c)
    return Array.from(set)
  }, [countryCounts])

  const filteredDocs = React.useMemo(() => {
    const q = searchTerm.trim().toLowerCase()
    return documents.filter((d) => {
      const dc = String(d.region || 'GLOBAL').toUpperCase()
      if (countryFilter !== 'ALL' && dc !== countryFilter) return false
      if (!q) return true
      return (
        String(d.title || '').toLowerCase().includes(q) ||
        String(d.summary || '').toLowerCase().includes(q) ||
        dc.toLowerCase().includes(q)
      )
    })
  }, [documents, countryFilter, searchTerm])

  const filteredPacks = React.useMemo(() => {
    if (countryFilter === 'ALL') return packs
    return packs.filter((p) => String(p.region || '').toUpperCase() === countryFilter)
  }, [packs, countryFilter])

  const regsForNew = React.useMemo(
    () => regulations.filter((r) => r.region === newCountry || r.region === 'GLOBAL'),
    [regulations, newCountry]
  )

  const handleApplyPack = async (packKey: string, publish = false) => {
    setApplyingPack(packKey)
    setError(null)
    try {
      const res = await api.policies.applyPack(packKey, publish)
      setSuccess(
        publish
          ? 'Country policy pack published and active.'
          : 'Country policy pack added as draft — review rules and publish.'
      )
      await load()
      setTab('list')
      const id = res?.data?.id || res?.data?.document?.id
      if (id) await openDoc(id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not apply pack')
    } finally {
      setApplyingPack(null)
    }
  }

  const handleCreate = async (publishNow = false) => {
    if (!newTitle.trim() || newTitle.trim().length < 3) {
      setError('Please enter a policy title (at least 3 characters).')
      return
    }
    if (newMode === 'SELECTED' && newEmpIds.size === 0) {
      setError('Please select at least one employee (or choose All / Country).')
      return
    }
    setSaving(true)
    setError(null)
    const assignedEmployeeIds = newMode === 'SELECTED' ? Array.from(newEmpIds) : []
    try {
      let id: string | undefined
      if (uploadFile) {
        const res = await api.policies.upload(newTitle.trim(), uploadFile, {
          region: newCountry,
          regulationIds: selectedRegIds,
        })
        id = res?.data?.id
        if (id) {
          await api.policies.assign(id, {
            country: newCountry,
            assignmentMode: newMode,
            assignedEmployeeIds,
          })
          if (publishNow) await api.policies.publish(id)
        }
        setUploadFile(null)
      } else {
        const res = await api.policies.createIntentional({
          title: newTitle.trim(),
          region: newCountry,
          assignmentMode: newMode,
          assignedEmployeeIds,
          summary: newSummary.trim() || undefined,
          regulationIds: selectedRegIds,
          publish: publishNow,
        })
        id = res?.data?.id || res?.data?.document?.id
      }
      setSuccess(
        publishNow
          ? `Policy "${newTitle.trim()}" created for ${newCountry} and published.`
          : `Draft policy "${newTitle.trim()}" created for ${newCountry}.`
      )
      setNewTitle('')
      setNewSummary('')
      setNewEmpIds(new Set())
      setNewEmpSearch('')
      setSelectedRegIds([])
      setCountryFilter(newCountry)
      setTab('list')
      await load()
      if (id) await openDoc(id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create policy')
    } finally {
      setSaving(false)
    }
  }

  const handleDuplicateConfirm = async (payload: { targetCountry: string; title: string }) => {
    if (!dupDoc) return
    setDuplicating(true)
    setError(null)
    try {
      const res = await api.policies.duplicate(dupDoc.id, payload)
      setSuccess(`Duplicated "${dupDoc.title}" to ${payload.targetCountry}. Review rules and publish when ready.`)
      setDupDoc(null)
      setCountryFilter(payload.targetCountry)
      await load()
      if (res?.data?.id) await openDoc(res.data.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not duplicate policy')
    } finally {
      setDuplicating(false)
    }
  }

  const handleAssignConfirm = async (payload: {
    country: string
    assignmentMode: AssignmentMode
    assignedEmployeeIds: string[]
  }) => {
    if (!assignDoc) return
    setAssigning(true)
    setError(null)
    try {
      await api.policies.assign(assignDoc.id, payload)
      setSuccess(`Updated assignment for "${assignDoc.title}".`)
      setAssignDoc(null)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update assignment')
    } finally {
      setAssigning(false)
    }
  }

  const handleDelete = async (doc: any) => {
    const ok = await hrmsConfirm(`Delete policy "${doc.title}"?`)
    if (!ok) return
    setError(null)
    try {
      await api.policies.remove(doc.id)
      if (selectedId === doc.id) {
        setSelectedId(null)
        setSelectedDoc(null)
      }
      setSuccess(`Deleted policy "${doc.title}".`)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete policy')
    }
  }

  const saveDraftRules = async () => {
    if (!selectedId || !rules) return
    setSaving(true)
    try {
      await api.policies.updateRules(selectedId, rules)
      setSuccess('Policy rules saved.')
      await openDoc(selectedId)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const publish = async () => {
    if (!selectedId) return
    setSaving(true)
    try {
      await api.policies.publish(selectedId)
      setSuccess('Policy published and active for matching employees.')
      setSelectedId(null)
      setSelectedDoc(null)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Publish failed')
    } finally {
      setSaving(false)
    }
  }

  const updateRule = (section: keyof HrRules, key: string, value: string | number | boolean) => {
    if (!rules) return
    setRules({ ...rules, [section]: { ...rules[section], [key]: value } })
  }

  const stats = React.useMemo(
    () => ({
      total: documents.length,
      published: documents.filter((d) => d.status === 'PUBLISHED').length,
      drafts: documents.filter((d) => d.status === 'DRAFT').length,
      countries: countryCounts.size,
    }),
    [documents, countryCounts]
  )

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5 px-6 py-6 pb-12">
      <PageHeroBanner
        compact
        eyebrow="Country-Based Policy Governance"
        title={canManage ? 'HR Policy Centre' : 'My HR Policies'}
        description={
          canManage
            ? 'Create leave, attendance, and exit policies per country, duplicate them to new countries in one click, and assign them to employees.'
            : 'Policies applicable to your country and role.'
        }
        actions={
          canManage ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                onClick={() => {
                  setNewCountry(countryFilter !== 'ALL' ? countryFilter : 'CM')
                  setTab('create')
                }}
              >
                <Plus className="mr-1.5 size-3.5" /> New Policy
              </Button>
              <Button variant="outline" size="sm" onClick={() => setTab('packs')}>
                <Sparkles className="mr-1.5 size-3.5" /> Country Packs
              </Button>
            </div>
          ) : undefined
        }
      />

      {canManage && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricStatCard label="Total Policies" value={stats.total} subtitle="Across countries" tone="blue" icon={FileText} />
          <MetricStatCard label="Published" value={stats.published} subtitle="Live for employees" tone="mint" icon={CheckCircle2} />
          <MetricStatCard label="Drafts" value={stats.drafts} subtitle="Ready to review" tone="amber" icon={ScrollText} />
          <MetricStatCard label="Countries" value={stats.countries} subtitle="Active regions" tone="indigo" icon={Globe2} />
        </div>
      )}

      {success && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
          {success}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
          {error}
        </div>
      )}

      {/* Country Filter Bar + Clean Tabs */}
      {canManage && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-2xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <Globe2 className="size-3.5 text-indigo-600" /> Country:
            </span>
            <button
              type="button"
              onClick={() => setCountryFilter('ALL')}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                countryFilter === 'ALL'
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              All ({documents.length})
            </button>
            {filterCountryCodes.map((code) => {
              const meta = getCountryMeta(code)
              const count = countryCounts.get(code) || 0
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => setCountryFilter(code)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                    countryFilter === code
                      ? 'bg-indigo-600 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:border-indigo-300'
                  }`}
                >
                  {meta.flag} {meta.label === 'Global (All Countries)' ? 'Global' : meta.label} ({count})
                </button>
              )
            })}
          </div>

          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
            {[
              { id: 'list' as const, label: `Policies (${filteredDocs.length})` },
              { id: 'create' as const, label: 'Create Policy' },
              { id: 'packs' as const, label: 'Country Packs' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                  tab === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* TAB 1: Policies List */}
      {(!canManage || tab === 'list') && (
        <SectionCard
          title={canManage ? 'Policies by Country' : 'Assigned Policies'}
          titleAction={
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-slate-400" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search policies…"
                className="h-8 pl-8 text-xs"
              />
            </div>
          }
        >
          {loading ? (
            <p className="py-8 text-center text-sm text-slate-500">Loading policies…</p>
          ) : filteredDocs.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 py-12 text-center">
              <FileText className="mb-3 size-10 text-slate-300" />
              <p className="text-sm font-semibold text-slate-700">
                {countryFilter !== 'ALL'
                  ? `No policies for ${getCountryMeta(countryFilter).label} yet`
                  : 'No policies created yet'}
              </p>
              {canManage && (
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <Button size="sm" onClick={() => setTab('create')}>
                    <Plus className="mr-1.5 size-3.5" /> Create Policy
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setTab('packs')}>
                    <Sparkles className="mr-1.5 size-3.5" /> Load Country Pack
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {filteredDocs.map((d) => {
                const cMeta = getCountryMeta(d.region)
                const assignLabel = formatAssignmentLabel(d.assignmentMode, d.region, d.assignedEmployeeIds)
                const latestRules = d.draftRules || d.versions?.[0]?.rules || active?.rules
                return (
                  <div
                    key={d.id}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-indigo-300 hover:shadow-sm"
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                            {cMeta.flag} {cMeta.label === 'Global (All Countries)' ? 'Global' : cMeta.label}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                            <Users className="size-3" /> {assignLabel}
                          </span>
                        </div>
                        <StatusBadge status={docStatusBadge(d.status)} />
                      </div>

                      <h4 className="mt-2.5 text-sm font-bold text-slate-900">{d.title}</h4>
                      {d.summary && (
                        <p className="mt-1 line-clamp-2 text-xs text-slate-500">{d.summary}</p>
                      )}

                      {latestRules && (
                        <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl border border-slate-100 bg-slate-50/80 p-2.5 text-[11px]">
                          <div>
                            <span className="flex items-center gap-1 text-[10px] font-semibold uppercase text-slate-400">
                              <CalendarDays className="size-3" /> Leave
                            </span>
                            <span className="font-bold text-slate-800">
                              {(latestRules.leave?.annualEarnedLeave ?? 0) +
                                (latestRules.leave?.annualCasualLeave ?? 0) +
                                (latestRules.leave?.annualSickLeave ?? 0)}{' '}
                              days/yr
                            </span>
                          </div>
                          <div>
                            <span className="flex items-center gap-1 text-[10px] font-semibold uppercase text-slate-400">
                              <Clock className="size-3" /> Hours
                            </span>
                            <span className="font-bold text-slate-800">
                              {latestRules.attendance?.workStartTime || '09:00'}–{latestRules.attendance?.workEndTime || '18:00'}
                            </span>
                          </div>
                          <div>
                            <span className="flex items-center gap-1 text-[10px] font-semibold uppercase text-slate-400">
                              <LogOut className="size-3" /> Notice
                            </span>
                            <span className="font-bold text-slate-800">
                              {latestRules.exit?.standardNoticeDays ?? 30}d
                            </span>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                      <Button variant="outline" size="sm" onClick={() => openDoc(d.id)} className="h-8 text-xs">
                        <Eye className="mr-1.5 size-3.5" /> {canManage ? 'Edit Rules' : 'View'}
                      </Button>
                      {canManage && (
                        <div className="flex items-center gap-1">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setDupDoc(d)}
                            title="Duplicate to another country"
                            className="h-8 px-2.5 text-xs"
                          >
                            <Copy className="mr-1 size-3" /> Duplicate
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setAssignDoc(d)}
                            title="Assign to employees"
                            className="h-8 px-2.5 text-xs"
                          >
                            <Users className="mr-1 size-3" /> Assign
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleDelete(d)}
                            className="h-8 px-2 text-rose-600 hover:bg-rose-50"
                            title="Delete"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </SectionCard>
      )}

      {/* TAB 2: Create Policy */}
      {canManage && tab === 'create' && (
        <SectionCard title="Create Country Policy">
          <FormGrid cols={2}>
            <FormField label="Policy Title *" labelVariant="default" className="md:col-span-2">
              <FormFieldInput>
                <Input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Cameroon Leave & Attendance Policy 2026"
                  className="rounded-xl"
                />
              </FormFieldInput>
            </FormField>
            <FormField label="Country *" labelVariant="default">
              <FormFieldInput>
                <select
                  value={newCountry}
                  onChange={(e) => {
                    const code = e.target.value
                    setNewCountry(code)
                    setNewMode(code === 'GLOBAL' ? 'ALL' : 'COUNTRY')
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium"
                >
                  {HRMS_COUNTRY_OPTIONS.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.flag} {c.label} ({c.code})
                    </option>
                  ))}
                </select>
              </FormFieldInput>
            </FormField>
            <FormField label="Who Sees This?" labelVariant="default">
              <FormFieldInput>
                <select
                  value={newMode}
                  onChange={(e) => setNewMode(e.target.value as AssignmentMode)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium"
                >
                  <option value="ALL">All Employees</option>
                  <option value="COUNTRY">Only {getCountryMeta(newCountry).label} Employees</option>
                  <option value="SELECTED">Selected Employees</option>
                </select>
              </FormFieldInput>
            </FormField>
            {newMode === 'SELECTED' && (() => {
              const validEmps = employees.filter((e) => Boolean(e.recordId))
              const q = newEmpSearch.trim().toLowerCase()
              const filtered = q
                ? validEmps.filter(
                    (e) =>
                      e.name.toLowerCase().includes(q) ||
                      e.id.toLowerCase().includes(q) ||
                      e.department.toLowerCase().includes(q)
                  )
                : validEmps
              const allChecked = filtered.length > 0 && filtered.every((e) => e.recordId && newEmpIds.has(e.recordId))
              return (
                <div className="md:col-span-2 overflow-hidden rounded-xl border border-indigo-200 bg-indigo-50/20">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 bg-indigo-50/60 px-3 py-2">
                    <div className="relative min-w-[180px] flex-1">
                      <Search className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-slate-400" />
                      <input
                        type="text"
                        value={newEmpSearch}
                        onChange={(e) => setNewEmpSearch(e.target.value)}
                        placeholder="Search employees to assign…"
                        className="h-7 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2.5 text-xs focus:border-indigo-400 focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setNewEmpIds((prev) => {
                            const next = new Set(prev)
                            if (allChecked) {
                              for (const e of filtered) if (e.recordId) next.delete(e.recordId)
                            } else {
                              for (const e of filtered) if (e.recordId) next.add(e.recordId)
                            }
                            return next
                          })
                        }
                        className="rounded-md border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50"
                      >
                        {allChecked ? 'Clear All' : `Select All (${filtered.length})`}
                      </button>
                      <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        {newEmpIds.size} selected
                      </span>
                    </div>
                  </div>
                  <div className="max-h-44 divide-y divide-slate-100 overflow-y-auto bg-white">
                    {filtered.length === 0 ? (
                      <p className="py-5 text-center text-xs text-slate-400">No employees found.</p>
                    ) : (
                      filtered.map((emp) => {
                        const id = emp.recordId!
                        const checked = newEmpIds.has(id)
                        return (
                          <label
                            key={id}
                            className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-xs ${
                              checked ? 'bg-indigo-50/40' : 'hover:bg-slate-50'
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setNewEmpIds((prev) => {
                                    const next = new Set(prev)
                                    if (next.has(id)) next.delete(id)
                                    else next.add(id)
                                    return next
                                  })
                                }
                                className="accent-indigo-600"
                              />
                              <span className="font-semibold text-slate-900">{emp.name}</span>
                              <span className="text-[11px] text-slate-500">
                                {emp.id} · {emp.department}
                              </span>
                            </span>
                          </label>
                        )
                      })
                    )}
                  </div>
                </div>
              )
            })()}
            <FormField label="Summary (optional)" labelVariant="default" className="md:col-span-2">
              <FormFieldInput>
                <Input
                  value={newSummary}
                  onChange={(e) => setNewSummary(e.target.value)}
                  placeholder="Short description of leave, attendance & notice rules"
                  className="rounded-xl"
                />
              </FormFieldInput>
            </FormField>
            <FormField label="Upload PDF / Word Document (optional)" labelVariant="default" className="md:col-span-2">
              <FormFieldInput>
                <Input
                  type="file"
                  accept=".pdf,.doc,.docx,.txt"
                  onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                  className="rounded-xl"
                />
              </FormFieldInput>
            </FormField>
          </FormGrid>

          {regsForNew.length > 0 && (
            <div className="mt-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Link Regulations ({regsForNew.length})
              </p>
              <div className="grid gap-2 md:grid-cols-2">
                {regsForNew.map((r) => {
                  const on = selectedRegIds.includes(r.id)
                  return (
                    <label
                      key={r.id}
                      className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-xs ${
                        on ? 'border-indigo-500 bg-indigo-50/70' : 'border-slate-200 bg-white'
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5 accent-indigo-600"
                        checked={on}
                        onChange={() =>
                          setSelectedRegIds((prev) =>
                            prev.includes(r.id) ? prev.filter((x) => x !== r.id) : [...prev, r.id]
                          )
                        }
                      />
                      <span>
                        <span className="block font-bold text-slate-900">{r.title}</span>
                        <span className="block text-slate-500">
                          {r.code} · {r.authority}
                        </span>
                      </span>
                    </label>
                  )
                })}
              </div>
            </div>
          )}

          <div className="mt-5 flex flex-wrap gap-2">
            <Button onClick={() => handleCreate(false)} disabled={saving}>
              {uploadFile ? <FileUp className="mr-1.5 size-4" /> : <Plus className="mr-1.5 size-4" />}
              {saving ? 'Saving…' : 'Create Draft'}
            </Button>
            <Button variant="outline" onClick={() => handleCreate(true)} disabled={saving}>
              <CheckCircle2 className="mr-1.5 size-4" /> Create &amp; Publish
            </Button>
          </div>
        </SectionCard>
      )}

      {/* TAB 3: Country Starter Packs */}
      {canManage && tab === 'packs' && (
        <SectionCard title="Quick-Start Country Policy Packs">
          <p className="mb-4 text-xs text-slate-500">
            Load ready-made leave, attendance &amp; notice rules for a country — then edit or duplicate to another country anytime.
          </p>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {filteredPacks.map((p) => {
              const cMeta = getCountryMeta(p.region)
              return (
                <div key={p.key} className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                        {cMeta.flag} {cMeta.label}
                      </span>
                      <h4 className="mt-2 text-sm font-bold text-slate-900">{p.title}</h4>
                    </div>
                    <Sparkles className="size-4 shrink-0 text-indigo-500" />
                  </div>
                  <p className="mt-2 flex-1 text-xs leading-relaxed text-slate-500">{p.summary}</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={Boolean(applyingPack)}
                      onClick={() => handleApplyPack(p.key, false)}
                    >
                      {applyingPack === p.key ? 'Adding…' : 'Add as Draft'}
                    </Button>
                    <Button
                      size="sm"
                      disabled={Boolean(applyingPack)}
                      onClick={() => handleApplyPack(p.key, true)}
                    >
                      Add &amp; Publish
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        </SectionCard>
      )}

      {/* Selected Policy Rules Drawer / Panel */}
      {selectedDoc && rules && (
        <SectionCard
          title={`${getCountryMeta(selectedDoc.region).flag} ${selectedDoc.title}`}
          titleAction={
            <div className="flex items-center gap-2">
              {canManage && (
                <>
                  <Button variant="outline" size="sm" onClick={() => setDupDoc(selectedDoc)}>
                    <Copy className="mr-1.5 size-3.5" /> Duplicate to Country
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setAssignDoc(selectedDoc)}>
                    <Users className="mr-1.5 size-3.5" /> Assign
                  </Button>
                </>
              )}
              <Button variant="ghost" size="sm" onClick={() => { setSelectedDoc(null); setSelectedId(null) }}>
                Close
              </Button>
            </div>
          }
        >
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <h4 className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-900">
                <ScrollText className="size-4 text-indigo-600" /> Policy Details
              </h4>
              <p className="text-xs text-slate-600 mb-3">
                Country: <strong>{getCountryMeta(selectedDoc.region).label}</strong> · Applies to:{' '}
                <strong>{formatAssignmentLabel(selectedDoc.assignmentMode, selectedDoc.region, selectedDoc.assignedEmployeeIds)}</strong>
              </p>
              <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-white p-3 text-xs leading-relaxed text-slate-700">
                {selectedDoc.extractedText || selectedDoc.summary || 'Configure structured rules on the right.'}
              </pre>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <h4 className="mb-4 text-sm font-bold text-slate-900">Structured Rules</h4>
              <FormGrid cols={2}>
                {[
                  ['leaveAdvanceNoticeDays', 'Leave advance notice (days)'],
                  ['maxConsecutiveLeaveDays', 'Max consecutive leave'],
                  ['annualCasualLeave', 'Annual casual leave'],
                  ['annualSickLeave', 'Annual sick leave'],
                  ['annualEarnedLeave', 'Annual earned leave'],
                ].map(([key, label]) => (
                  <FormField key={key} label={label} labelVariant="default">
                    <FormFieldInput>
                      <Input
                        type="number"
                        disabled={!canManage}
                        value={Number(rules.leave?.[key] ?? 0)}
                        onChange={(e) => updateRule('leave', key, Number(e.target.value))}
                        className="rounded-xl"
                      />
                    </FormFieldInput>
                  </FormField>
                ))}
                <FormField label="Work start" labelVariant="default">
                  <FormFieldInput>
                    <Input
                      disabled={!canManage}
                      value={String(rules.attendance?.workStartTime || '')}
                      onChange={(e) => updateRule('attendance', 'workStartTime', e.target.value)}
                      className="rounded-xl"
                    />
                  </FormFieldInput>
                </FormField>
                <FormField label="Work end" labelVariant="default">
                  <FormFieldInput>
                    <Input
                      disabled={!canManage}
                      value={String(rules.attendance?.workEndTime || '')}
                      onChange={(e) => updateRule('attendance', 'workEndTime', e.target.value)}
                      className="rounded-xl"
                    />
                  </FormFieldInput>
                </FormField>
                <FormField label="Grace period (min)" labelVariant="default">
                  <FormFieldInput>
                    <Input
                      type="number"
                      disabled={!canManage}
                      value={Number(rules.attendance?.gracePeriodMinutes ?? 0)}
                      onChange={(e) => updateRule('attendance', 'gracePeriodMinutes', Number(e.target.value))}
                      className="rounded-xl"
                    />
                  </FormFieldInput>
                </FormField>
                <FormField label="Standard notice (days)" labelVariant="default">
                  <FormFieldInput>
                    <Input
                      type="number"
                      disabled={!canManage}
                      value={Number(rules.exit?.standardNoticeDays ?? 0)}
                      onChange={(e) => updateRule('exit', 'standardNoticeDays', Number(e.target.value))}
                      className="rounded-xl"
                    />
                  </FormFieldInput>
                </FormField>
              </FormGrid>

              {canManage && (
                <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-200 pt-4">
                  <Button variant="outline" onClick={saveDraftRules} disabled={saving}>
                    Save Draft Rules
                  </Button>
                  <Button onClick={publish} disabled={saving}>
                    <CheckCircle2 className="mr-1.5 size-4" /> Publish Policy
                  </Button>
                </div>
              )}
            </div>
          </div>
        </SectionCard>
      )}

      {/* Duplicate to Country Modal */}
      <DuplicateToCountryModal
        open={Boolean(dupDoc)}
        onClose={() => setDupDoc(null)}
        entityLabel="Policy"
        sourceTitle={dupDoc?.title || ''}
        sourceCountry={dupDoc?.region}
        saving={duplicating}
        onConfirm={handleDuplicateConfirm}
      />

      {/* Assign Employees / Country Modal */}
      <AssignCountryEmployeesModal
        open={Boolean(assignDoc)}
        onClose={() => setAssignDoc(null)}
        entityLabel="Policy"
        title={assignDoc?.title || ''}
        initialCountry={assignDoc?.region}
        initialMode={assignDoc?.assignmentMode}
        initialEmployeeIds={assignDoc?.assignedEmployeeIds}
        saving={assigning}
        onConfirm={handleAssignConfirm}
      />
    </div>
  )
}
