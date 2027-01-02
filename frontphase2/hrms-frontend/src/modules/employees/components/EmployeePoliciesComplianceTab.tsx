'use client'

import * as React from 'react'
import { Button, StatusBadge } from '@hryantra/ui'
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  FileText,
  Globe2,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react'
import { api } from '@/shared/api'
import { formatAssignmentLabel, getCountryMeta } from '@/shared/countries'
import type { Employee } from '../types'

interface Props {
  employee: Employee
  canEdit: boolean
}

function docMatchesEmployee(doc: any, recordId: string, countryCode: string | null, isPolicy: boolean): boolean {
  const mode = String(doc?.assignmentMode || 'ALL').toUpperCase()
  const docCountry = String((isPolicy ? doc?.region : doc?.country) || 'GLOBAL').toUpperCase()
  const ids: string[] = Array.isArray(doc?.assignedEmployeeIds) ? doc.assignedEmployeeIds : []

  if (mode === 'SELECTED') {
    return Boolean(recordId && ids.includes(recordId))
  }
  if (mode === 'COUNTRY') {
    if (docCountry === 'GLOBAL') return true
    return Boolean(countryCode && docCountry === countryCode)
  }
  // ALL
  if (docCountry === 'GLOBAL' || !countryCode) return true
  return docCountry === countryCode
}

export function EmployeePoliciesComplianceTab({ employee, canEdit }: Props) {
  const recordId = employee.recordId || ''
  const [loading, setLoading] = React.useState(true)
  const [countryCode, setCountryCode] = React.useState<string | null>(null)
  const [allPolicies, setAllPolicies] = React.useState<any[]>([])
  const [allCompliances, setAllCompliances] = React.useState<any[]>([])
  const [showManagePolicies, setShowManagePolicies] = React.useState(false)
  const [showManageCompliances, setShowManageCompliances] = React.useState(false)
  const [savingId, setSavingId] = React.useState<string | null>(null)
  const [msg, setMsg] = React.useState<{ text: string; type: 'success' | 'error' } | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const [compRes, polRes, compDocsRes] = await Promise.all([
        recordId ? api.compensation.getEmployee(recordId).catch(() => ({ data: null })) : Promise.resolve({ data: null }),
        (canEdit ? api.policies.list('ALL') : api.policies.listMine()).catch(() => ({ data: [] })),
        api.compliance.listDocuments().catch(() => ({ data: [] })),
      ])
      const detectedCountry =
        compRes?.data?.complianceProfile?.countryCode ||
        compRes?.data?.countryCode ||
        null
      setCountryCode(detectedCountry ? String(detectedCountry).toUpperCase() : null)
      setAllPolicies(Array.isArray(polRes?.data) ? polRes.data : [])
      setAllCompliances(Array.isArray(compDocsRes?.data) ? compDocsRes.data : [])
    } finally {
      setLoading(false)
    }
  }, [recordId, canEdit])

  React.useEffect(() => {
    void load()
  }, [load])

  const assignedPolicies = React.useMemo(
    () => allPolicies.filter((p) => docMatchesEmployee(p, recordId, countryCode, true)),
    [allPolicies, recordId, countryCode]
  )

  const assignedCompliances = React.useMemo(
    () => allCompliances.filter((c) => docMatchesEmployee(c, recordId, countryCode, false)),
    [allCompliances, recordId, countryCode]
  )

  const togglePolicyAssign = async (policy: any) => {
    if (!recordId) return
    setSavingId(policy.id)
    setMsg(null)
    try {
      const existing: string[] = Array.isArray(policy.assignedEmployeeIds) ? policy.assignedEmployeeIds : []
      const isSelectedMode = String(policy.assignmentMode || '').toUpperCase() === 'SELECTED'
      const currentlyIn = existing.includes(recordId)
      const nextIds = currentlyIn ? existing.filter((id) => id !== recordId) : [...existing, recordId]
      await api.policies.assign(policy.id, {
        country: policy.region || 'GLOBAL',
        assignmentMode: isSelectedMode || !currentlyIn ? 'SELECTED' : policy.assignmentMode || 'ALL',
        assignedEmployeeIds: nextIds,
      })
      setMsg({
        text: currentlyIn
          ? `Removed "${policy.title}" from ${employee.name}.`
          : `Assigned "${policy.title}" to ${employee.name}.`,
        type: 'success',
      })
      await load()
    } catch (err: any) {
      setMsg({ text: err?.message || 'Could not update policy assignment', type: 'error' })
    } finally {
      setSavingId(null)
    }
  }

  const toggleComplianceAssign = async (doc: any) => {
    if (!recordId) return
    setSavingId(doc.id)
    setMsg(null)
    try {
      const existing: string[] = Array.isArray(doc.assignedEmployeeIds) ? doc.assignedEmployeeIds : []
      const currentlyIn = existing.includes(recordId)
      const nextIds = currentlyIn ? existing.filter((id) => id !== recordId) : [...existing, recordId]
      await api.compliance.assignDocument(doc.id, {
        country: doc.country || 'GLOBAL',
        assignmentMode: 'SELECTED',
        assignedEmployeeIds: nextIds,
      })
      setMsg({
        text: currentlyIn
          ? `Removed "${doc.title}" from ${employee.name}.`
          : `Assigned "${doc.title}" to ${employee.name}.`,
        type: 'success',
      })
      await load()
    } catch (err: any) {
      setMsg({ text: err?.message || 'Could not update compliance assignment', type: 'error' })
    } finally {
      setSavingId(null)
    }
  }

  const cMeta = getCountryMeta(countryCode || 'GLOBAL')

  return (
    <div className="space-y-5">
      {/* Header Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-gradient-to-r from-indigo-50/60 via-white to-emerald-50/40 p-4">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-indigo-600 text-white">
            <ShieldCheck className="size-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Policies &amp; Compliances for {employee.name}
            </h3>
            <p className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-white px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                <Globe2 className="size-3" /> {cMeta.flag} {countryCode ? cMeta.label : 'No country set (showing Global)'}
              </span>
              <span>· {assignedPolicies.length} policy(s)</span>
              <span>· {assignedCompliances.length} compliance(s)</span>
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`mr-1.5 size-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </Button>
      </div>

      {msg && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
            msg.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {msg.text}
        </div>
      )}

      {/* HR Policies Section */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileText className="size-4 text-indigo-600" />
            <h4 className="text-sm font-bold text-slate-900">
              Assigned HR Policies ({assignedPolicies.length})
            </h4>
          </div>
          {canEdit && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowManagePolicies((v) => !v)}
              className="h-8 text-xs"
            >
              <Plus className="mr-1 size-3.5" />
              {showManagePolicies ? 'Done' : 'Assign / Change Policies'}
            </Button>
          )}
        </div>

        {loading ? (
          <p className="py-6 text-center text-xs text-slate-400">Loading policies…</p>
        ) : showManagePolicies && canEdit ? (
          <div className="space-y-2">
            {allPolicies.length === 0 ? (
              <p className="text-xs text-slate-400">No policies created yet. Add one under Policy Centre.</p>
            ) : (
              allPolicies.map((p) => {
                const pm = getCountryMeta(p.region)
                const matched = docMatchesEmployee(p, recordId, countryCode, true)
                return (
                  <div
                    key={p.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                      matched ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-full border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                          {pm.flag} {pm.code}
                        </span>
                        <span className="font-bold text-slate-900">{p.title}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {formatAssignmentLabel(p.assignmentMode, p.region, p.assignedEmployeeIds)}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant={matched ? 'outline' : 'default'}
                      disabled={savingId === p.id}
                      onClick={() => togglePolicyAssign(p)}
                      className="h-7 text-[11px]"
                    >
                      {savingId === p.id ? 'Saving…' : matched ? 'Assigned (Remove)' : 'Assign'}
                    </Button>
                  </div>
                )
              })
            )}
          </div>
        ) : assignedPolicies.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
            No HR policies assigned to this employee yet.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {assignedPolicies.map((p) => {
              const pm = getCountryMeta(p.region)
              const r = p.draftRules || p.versions?.[0]?.rules
              return (
                <div key={p.id} className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                      {pm.flag} {pm.label === 'Global (All Countries)' ? 'Global' : pm.label}
                    </span>
                    <StatusBadge status={p.status === 'PUBLISHED' ? 'Approved' : 'Draft'} />
                  </div>
                  <h5 className="mt-2 text-sm font-bold text-slate-900">{p.title}</h5>
                  {r && (
                    <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="size-3 text-emerald-600" />
                        {(r.leave?.annualEarnedLeave ?? 0) + (r.leave?.annualCasualLeave ?? 0) + (r.leave?.annualSickLeave ?? 0)} leave days/yr
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="size-3 text-blue-600" />
                        {r.attendance?.workStartTime || '09:00'}–{r.attendance?.workEndTime || '18:00'}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <LogOut className="size-3 text-indigo-600" />
                        {r.exit?.standardNoticeDays ?? 30}d notice
                      </span>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Compliances Section */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-emerald-600" />
            <h4 className="text-sm font-bold text-slate-900">
              Assigned Compliances ({assignedCompliances.length})
            </h4>
          </div>
          {canEdit && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowManageCompliances((v) => !v)}
              className="h-8 text-xs"
            >
              <Users className="mr-1 size-3.5" />
              {showManageCompliances ? 'Done' : 'Assign / Change Compliances'}
            </Button>
          )}
        </div>

        {loading ? (
          <p className="py-6 text-center text-xs text-slate-400">Loading compliances…</p>
        ) : showManageCompliances && canEdit ? (
          <div className="space-y-2">
            {allCompliances.length === 0 ? (
              <p className="text-xs text-slate-400">No compliances added yet. Add one under Compliance.</p>
            ) : (
              allCompliances.map((c) => {
                const cm = getCountryMeta(c.country)
                const matched = docMatchesEmployee(c, recordId, countryCode, false)
                return (
                  <div
                    key={c.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                      matched ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-full border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                          {cm.flag} {cm.code}
                        </span>
                        <span className="font-bold text-slate-900">{c.title}</span>
                        <span className="font-mono text-[10px] text-slate-500">v{c.version}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {formatAssignmentLabel(c.assignmentMode, c.country, c.assignedEmployeeIds)}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant={matched ? 'outline' : 'default'}
                      disabled={savingId === c.id}
                      onClick={() => toggleComplianceAssign(c)}
                      className="h-7 text-[11px]"
                    >
                      {savingId === c.id ? 'Saving…' : matched ? 'Assigned (Remove)' : 'Assign'}
                    </Button>
                  </div>
                )
              })
            )}
          </div>
        ) : assignedCompliances.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
            No compliances assigned to this employee yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {assignedCompliances.map((c) => {
              const cm = getCountryMeta(c.country)
              return (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                        {cm.flag} {cm.code}
                      </span>
                      <span className="font-bold text-slate-900">{c.title}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                        v{c.version}
                      </span>
                      {c.isMandatory && (
                        <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-700">
                          Mandatory
                        </span>
                      )}
                    </div>
                    {c.summary && <p className="mt-0.5 text-[11px] text-slate-500">{c.summary}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    {c.isAccepted ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                        <CheckCircle2 className="size-3" /> Accepted
                      </span>
                    ) : (
                      <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold text-amber-700">
                        Pending
                      </span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
