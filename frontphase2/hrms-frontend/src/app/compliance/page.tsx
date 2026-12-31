"use client"

import * as React from 'react'
import {
  PageHeroBanner,
  SectionCard,
  Button,
  Input,
  StatusBadge,
  ModalWrapper,
  Pagination,
} from '@hryantra/ui'
import { useClientPagination } from '@/shared/useClientPagination'
import { hrmsConfirm } from '@/shared/HrmsDialogHost'
import { api } from '@/shared/api'
import {
  CheckCircle2,
  AlertCircle,
  Plus,
  RefreshCw,
  Search,
  Eye,
  ArrowUpRight,
  Pencil,
  Trash2,
  Sparkles,
  Power,
} from 'lucide-react'

const COMPLIANCE_TYPE_PRESETS = [
  { code: 'TOS', label: 'Terms of Service (ToS)' },
  { code: 'PRIVACY_POLICY', label: 'Privacy Policy' },
  { code: 'DPA', label: 'Data Processing Agreement (DPA)' },
  { code: 'SLA', label: 'Service Level Agreement (SLA)' },
  { code: 'CM_LABOUR_CODE', label: 'Cameroon Labour Code' },
  { code: 'CNPS_TAX_NOTICE', label: 'CNPS & Tax Declaration Notice' },
  { code: 'CODE_OF_CONDUCT', label: 'Code of Conduct & Ethics' },
  { code: 'NDA_CONFIDENTIALITY', label: 'Confidentiality & NDA' },
  { code: 'HSE_SAFETY', label: 'Health, Safety & Environment (HSE)' },
  { code: 'ANTI_HARASSMENT', label: 'Anti-Harassment & Grievance' },
  { code: 'POSH_POLICY', label: 'POSH Policy (India)' },
  { code: 'IT_SECURITY', label: 'IT & Data Security Policy' },
  { code: 'CUSTOM', label: 'Custom Compliance Type…' },
]

const EMPTY_FORM = {
  presetType: 'CODE_OF_CONDUCT',
  customType: '',
  title: '',
  version: '1.0',
  effectiveDate: new Date().toISOString().slice(0, 10),
  summary: '',
  content: '',
  isMandatory: true,
  isActive: true,
}

export default function CompliancePage() {
  const [loading, setLoading] = React.useState(true)
  const [overview, setOverview] = React.useState<any>(null)
  const [documents, setDocuments] = React.useState<any[]>([])
  const [auditTrail, setAuditTrail] = React.useState<any[]>([])
  const [auditTotal, setAuditTotal] = React.useState(0)
  const [selectedDoc, setSelectedDoc] = React.useState<any>(null)
  const [viewModalOpen, setViewModalOpen] = React.useState(false)

  // Add / Edit compliance modal
  const [editorOpen, setEditorOpen] = React.useState(false)
  const [editingDoc, setEditingDoc] = React.useState<any>(null)
  const [form, setForm] = React.useState(EMPTY_FORM)
  const [saving, setSaving] = React.useState(false)
  const [seedingPack, setSeedingPack] = React.useState<string | null>(null)

  // Bump version state
  const [bumpModalOpen, setBumpModalOpen] = React.useState(false)
  const [bumpDoc, setBumpDoc] = React.useState<any>(null)
  const [newVersion, setNewVersion] = React.useState('')
  const [bumpSummary, setBumpSummary] = React.useState('')
  const [bumpContent, setBumpContent] = React.useState('')
  const [bumping, setBumping] = React.useState(false)

  // Filters
  const [searchTerm, setSearchTerm] = React.useState('')
  const [typeFilter, setTypeFilter] = React.useState<string>('ALL')
  const [docSearch, setDocSearch] = React.useState('')
  const [actionMsg, setActionMsg] = React.useState<{ text: string; type: 'success' | 'error' } | null>(null)

  const loadData = React.useCallback(async () => {
    setLoading(true)
    try {
      const [overviewRes, docsRes, auditRes] = await Promise.all([
        api.compliance.getOverview().catch(() => ({ data: null })),
        api.compliance.listDocuments().catch(() => ({ data: [] })),
        api.compliance.getAuditTrail({ limit: 100 }).catch(() => ({ data: { items: [], total: 0 } })),
      ])

      if (overviewRes?.data) setOverview(overviewRes.data)
      if (docsRes?.data) setDocuments(docsRes.data)
      if (auditRes?.data?.items) {
        setAuditTrail(auditRes.data.items)
        setAuditTotal(auditRes.data.total || 0)
      }
    } catch (err: any) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    loadData()
  }, [loadData])

  const docStatsMap = React.useMemo(() => {
    const m = new Map<string, any>()
    for (const s of overview?.documents || []) {
      m.set(s.id, s)
    }
    return m
  }, [overview])

  const allDocTypes = React.useMemo(() => {
    const set = new Set<string>(['TOS', 'PRIVACY_POLICY', 'DPA', 'SLA'])
    for (const d of documents) if (d.type) set.add(String(d.type))
    for (const a of auditTrail) if (a.documentType) set.add(String(a.documentType))
    return Array.from(set).sort()
  }, [documents, auditTrail])

  const openAddModal = () => {
    setEditingDoc(null)
    setForm(EMPTY_FORM)
    setActionMsg(null)
    setEditorOpen(true)
  }

  const openEditModal = (doc: any) => {
    setEditingDoc(doc)
    const known = COMPLIANCE_TYPE_PRESETS.some((p) => p.code === doc.type)
    setForm({
      presetType: known ? doc.type : 'CUSTOM',
      customType: known ? '' : doc.type,
      title: doc.title || '',
      version: doc.version || '1.0',
      effectiveDate: doc.effectiveDate ? String(doc.effectiveDate).slice(0, 10) : new Date().toISOString().slice(0, 10),
      summary: doc.summary || '',
      content: doc.content || '',
      isMandatory: doc.isMandatory !== false,
      isActive: doc.isActive !== false,
    })
    setActionMsg(null)
    setEditorOpen(true)
  }

  const handleSaveCompliance = async () => {
    const resolvedType =
      form.presetType === 'CUSTOM' ? form.customType.trim() : form.presetType
    if (!editingDoc && !resolvedType) {
      setActionMsg({ text: 'Please select or enter a compliance type code.', type: 'error' })
      return
    }
    if (!form.title.trim()) {
      setActionMsg({ text: 'Compliance title is required.', type: 'error' })
      return
    }
    if (!form.content.trim()) {
      setActionMsg({ text: 'Compliance policy content is required.', type: 'error' })
      return
    }
    setSaving(true)
    setActionMsg(null)
    try {
      if (editingDoc) {
        await api.compliance.updateDocument(editingDoc.id, {
          title: form.title.trim(),
          summary: form.summary.trim(),
          content: form.content.trim(),
          effectiveDate: form.effectiveDate,
          isMandatory: form.isMandatory,
          isActive: form.isActive,
        })
        setActionMsg({ text: `Updated "${form.title.trim()}".`, type: 'success' })
      } else {
        await api.compliance.createDocument({
          type: resolvedType,
          title: form.title.trim(),
          version: form.version.trim() || '1.0',
          summary: form.summary.trim(),
          content: form.content.trim(),
          effectiveDate: form.effectiveDate,
          isMandatory: form.isMandatory,
          isActive: form.isActive,
        })
        setActionMsg({
          text: `Added compliance "${form.title.trim()}"${form.isMandatory && form.isActive ? ' — active employees will be prompted to review & accept.' : '.'}`,
          type: 'success',
        })
      }
      setEditorOpen(false)
      await loadData()
    } catch (err: any) {
      setActionMsg({ text: err.message || 'Could not save compliance', type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  const handleSeedPack = async (pack: 'CM' | 'STANDARD' | 'IN') => {
    setSeedingPack(pack)
    setActionMsg(null)
    try {
      const res = await api.compliance.seedPack(pack)
      setActionMsg({
        text: res?.message || `Loaded ${pack} compliance pack.`,
        type: 'success',
      })
      await loadData()
    } catch (err: any) {
      setActionMsg({ text: err.message || `Failed to load ${pack} pack`, type: 'error' })
    } finally {
      setSeedingPack(null)
    }
  }

  const handleToggleActive = async (doc: any) => {
    try {
      await api.compliance.updateDocument(doc.id, { isActive: !doc.isActive })
      setActionMsg({
        text: `${doc.title} is now ${!doc.isActive ? 'Active' : 'Inactive'}.`,
        type: 'success',
      })
      await loadData()
    } catch (err: any) {
      setActionMsg({ text: err.message || 'Could not update status', type: 'error' })
    }
  }

  const handleDelete = async (doc: any) => {
    const ok = await hrmsConfirm(
      `Delete compliance "${doc.title}" (v${doc.version}) and its acceptance logs?`
    )
    if (!ok) return
    try {
      await api.compliance.deleteDocument(doc.id)
      setActionMsg({ text: `Deleted "${doc.title}".`, type: 'success' })
      await loadData()
    } catch (err: any) {
      setActionMsg({ text: err.message || 'Could not delete compliance', type: 'error' })
    }
  }

  const handleOpenBump = (doc: any) => {
    setBumpDoc(doc)
    const currentVer = parseFloat(doc.version || '1.0')
    const nextVer = (Number.isFinite(currentVer) ? currentVer + 1.0 : 2.0).toFixed(1)
    setNewVersion(nextVer)
    setBumpSummary(`Updated compliance clauses for version ${nextVer}.`)
    setBumpContent(doc.content || '')
    setBumpModalOpen(true)
  }

  const handlePublishNewVersion = async () => {
    if (!bumpDoc || !newVersion) return
    setBumping(true)
    setActionMsg(null)
    try {
      await api.compliance.publishNewVersion(bumpDoc.id, {
        newVersion,
        summary: bumpSummary,
        content: bumpContent,
      })
      setActionMsg({
        text: `Published version ${newVersion} for ${bumpDoc.title}! Active users will be prompted for re-acceptance.`,
        type: 'success',
      })
      setBumpModalOpen(false)
      await loadData()
    } catch (err: any) {
      setActionMsg({ text: err.message || 'Failed to publish new version', type: 'error' })
    } finally {
      setBumping(false)
    }
  }

  const filteredDocs = React.useMemo(() => {
    const q = docSearch.trim().toLowerCase()
    if (!q) return documents
    return documents.filter(
      (d) =>
        String(d.title || '').toLowerCase().includes(q) ||
        String(d.type || '').toLowerCase().includes(q) ||
        String(d.summary || '').toLowerCase().includes(q)
    )
  }, [documents, docSearch])

  const filteredAuditAll = auditTrail.filter((item) => {
    if (typeFilter !== 'ALL' && item.documentType !== typeFilter) return false
    if (searchTerm) {
      const term = searchTerm.toLowerCase()
      const empName = `${item.employee?.firstName || ''} ${item.employee?.lastName || ''}`.toLowerCase()
      const email = (item.user?.email || '').toLowerCase()
      const ip = (item.ipAddress || '').toLowerCase()
      const doc = (item.document?.title || '').toLowerCase()
      return empName.includes(term) || email.includes(term) || ip.includes(term) || doc.includes(term)
    }
    return true
  })

  const { pageItems: pagedDocuments, paginationProps: docsPagination } =
    useClientPagination(filteredDocs)
  const { pageItems: filteredAudit, paginationProps: auditPagination } =
    useClientPagination(filteredAuditAll)

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      <PageHeroBanner
        eyebrow="Tenant Compliance & Governance"
        title="Compliances, Policies & Acceptance Tracking"
        description="Add and manage all statutory, labour law, tax, safety, and internal compliance documents for your tenant. Mandatory active policies are automatically tracked across HRMS users with timestamp & IP audit logs."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={openAddModal}>
              <Plus className="size-3.5" />
              <span>Add Compliance</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={seedingPack !== null}
              onClick={() => handleSeedPack('CM')}
            >
              <Sparkles className="size-3.5" />
              <span>{seedingPack === 'CM' ? 'Loading…' : 'Cameroon Pack (6)'}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={seedingPack !== null}
              onClick={() => handleSeedPack('STANDARD')}
            >
              <span>{seedingPack === 'STANDARD' ? 'Loading…' : 'Core Legal (4)'}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={seedingPack !== null}
              onClick={() => handleSeedPack('IN')}
            >
              <span>{seedingPack === 'IN' ? 'Loading…' : 'India Pack (4)'}</span>
            </Button>
            <Button variant="outline" size="sm" onClick={loadData} disabled={loading}>
              <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
          </div>
        }
      />

      {actionMsg && (
        <div
          className={`flex items-center gap-2 rounded-xl p-3.5 text-sm ${
            actionMsg.type === 'success'
              ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {actionMsg.type === 'success' ? (
            <CheckCircle2 className="size-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="size-4 text-rose-600 shrink-0" />
          )}
          <span>{actionMsg.text}</span>
        </div>
      )}

      {/* KPI Overview Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-purple-200 bg-gradient-to-br from-purple-50 via-white to-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wider text-purple-700">Overall Compliance Rate</div>
          <div className="mt-2 text-3xl font-extrabold text-slate-900">
            {overview?.overallComplianceRatePercent ?? 100}%
          </div>
          <div className="mt-1 text-xs text-slate-500">Across active workforce</div>
        </div>

        <div className="rounded-2xl border border-blue-200 bg-gradient-to-br from-blue-50 via-white to-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wider text-blue-700">Tenant Compliances</div>
          <div className="mt-2 text-3xl font-extrabold text-slate-900">{documents.length}</div>
          <div className="mt-1 text-xs text-slate-500">
            {documents.filter((d) => d.isActive && d.isMandatory).length} mandatory active
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Total Acceptances Logged</div>
          <div className="mt-2 text-3xl font-extrabold text-slate-900">{auditTotal}</div>
          <div className="mt-1 text-xs text-slate-500">With IP address &amp; timestamp</div>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 via-white to-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wider text-amber-700">Active Workforce Users</div>
          <div className="mt-2 text-3xl font-extrabold text-slate-900">{overview?.totalUsers ?? 0}</div>
          <div className="mt-1 text-xs text-slate-500">Tracked for compliance sign-off</div>
        </div>
      </div>

      {/* Document Catalog */}
      <SectionCard
        title="Tenant Compliance & Policy Register"
        titleAction={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-slate-400" />
              <Input
                placeholder="Search compliances…"
                value={docSearch}
                onChange={(e) => setDocSearch(e.target.value)}
                className="h-8 pl-8 text-xs"
              />
            </div>
            <Button size="sm" onClick={openAddModal} className="h-8 text-xs">
              <Plus className="size-3.5" /> Add
            </Button>
          </div>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Compliance Title</th>
                <th className="py-3 px-4">Version</th>
                <th className="py-3 px-4">Acceptance</th>
                <th className="py-3 px-4">Mandatory</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredDocs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-xs text-slate-500">
                    No compliance documents added yet. Click <strong>Add Compliance</strong> or load the{' '}
                    <strong>Cameroon Pack (6)</strong> / <strong>Core Legal (4)</strong> above.
                  </td>
                </tr>
              ) : (
                pagedDocuments.map((doc) => {
                  const stat = docStatsMap.get(doc.id)
                  return (
                    <tr key={doc.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-3 px-4">
                        <span className="font-mono text-[10px] font-bold text-purple-700 bg-purple-50 px-2 py-1 rounded-md border border-purple-200">
                          {doc.type}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{doc.title}</div>
                        <div className="text-xs text-slate-500 max-w-md truncate">{doc.summary || '—'}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-slate-700 bg-slate-100 px-2 py-0.5 rounded">
                          v{doc.version}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        {stat ? (
                          <div className="w-28">
                            <div className="flex justify-between text-[10px] font-semibold text-slate-600">
                              <span>{stat.acceptedCount}/{stat.totalUsers}</span>
                              <span>{stat.complianceRatePercent}%</span>
                            </div>
                            <div className="mt-1 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-emerald-500"
                                style={{ width: `${stat.complianceRatePercent}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">Optional</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {doc.isMandatory ? (
                          <StatusBadge status="Action Required" />
                        ) : (
                          <StatusBadge status="Draft" />
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {doc.isActive ? (
                          <StatusBadge status="Active" withDot />
                        ) : (
                          <StatusBadge status="Inactive" />
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setSelectedDoc(doc)
                              setViewModalOpen(true)
                            }}
                            title="View"
                          >
                            <Eye className="size-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditModal(doc)}
                            title="Edit"
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleOpenBump(doc)}
                            title="Bump Version"
                          >
                            <ArrowUpRight className="size-3.5" />
                            <span>v+1</span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleToggleActive(doc)}
                            title={doc.isActive ? 'Deactivate' : 'Activate'}
                          >
                            <Power className={`size-3.5 ${doc.isActive ? 'text-emerald-600' : 'text-slate-400'}`} />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleDelete(doc)}
                            title="Delete"
                            className="text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
        <Pagination {...docsPagination} itemLabel="compliances" />
      </SectionCard>

      {/* Audit Trail Log */}
      <SectionCard title="Compliance Acceptance Audit Ledger">
        <div className="p-4 border-b border-slate-100 text-xs text-slate-500">
          Immutable log of employee/user acceptances with captured IP address, device agent, timestamp, and signed version.
        </div>
        <div className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="relative w-64">
              <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-slate-400" />
              <Input
                placeholder="Search user, IP, or title..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9 text-xs"
              />
            </div>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 shadow-sm focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600 focus:outline-none"
            >
              <option value="ALL">All Compliance Types</option>
              {allDocTypes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div className="text-xs text-slate-500">
            Showing {filteredAuditAll.length} of {auditTotal} recorded events
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
              <tr>
                <th className="py-2.5 px-3">Timestamp</th>
                <th className="py-2.5 px-3">Employee / User</th>
                <th className="py-2.5 px-3">Compliance Document</th>
                <th className="py-2.5 px-3">Version</th>
                <th className="py-2.5 px-3">Client IP</th>
                <th className="py-2.5 px-3">Agent / Device</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAuditAll.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    No acceptance records found matching query.
                  </td>
                </tr>
              ) : (
                filteredAudit.map((log) => {
                  const empName = log.employee
                    ? `${log.employee.firstName} ${log.employee.lastName}`
                    : log.user?.displayName || 'User'
                  return (
                    <tr key={log.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 font-mono text-slate-600">
                        {new Date(log.acceptedAt).toLocaleString('en-GB', {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900">{empName}</div>
                        <div className="text-slate-500 text-[11px]">{log.user?.email}</div>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-800">
                        {log.document?.title || log.documentType}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-mono bg-purple-50 text-purple-700 border border-purple-200 px-1.5 py-0.5 rounded text-[11px]">
                          v{log.versionAccepted}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-700">
                        {log.ipAddress || '127.0.0.1'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 max-w-xs truncate text-[11px]">
                        {log.userAgent || 'HRMS-Client'}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
        <Pagination {...auditPagination} />
      </SectionCard>

      {/* Add / Edit Compliance Modal */}
      <ModalWrapper
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingDoc ? `Edit Compliance — ${editingDoc.title}` : 'Add Tenant Compliance'}
        subtitle={
          <span className="text-xs text-slate-500">
            Stored strictly for your tenant and tracked across HRMS users
          </span>
        }
        size="lg"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setEditorOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleSaveCompliance} disabled={saving}>
              {saving ? 'Saving…' : editingDoc ? 'Save Changes' : 'Add Compliance'}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {!editingDoc && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-700">
                Compliance Type
                <select
                  value={form.presetType}
                  onChange={(e) => {
                    const val = e.target.value
                    const preset = COMPLIANCE_TYPE_PRESETS.find((p) => p.code === val)
                    setForm((prev) => ({
                      ...prev,
                      presetType: val,
                      title: !prev.title && preset && val !== 'CUSTOM' ? preset.label : prev.title,
                    }))
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  {COMPLIANCE_TYPE_PRESETS.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>

              {form.presetType === 'CUSTOM' ? (
                <label className="block text-xs font-semibold text-slate-700">
                  Custom Code *
                  <Input
                    className="mt-1 font-mono"
                    value={form.customType}
                    onChange={(e) =>
                      setForm({ ...form, customType: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_') })
                    }
                    placeholder="e.g. REMOTE_WORK_POLICY"
                  />
                </label>
              ) : (
                <label className="block text-xs font-semibold text-slate-700">
                  Version *
                  <Input
                    className="mt-1 font-mono"
                    value={form.version}
                    onChange={(e) => setForm({ ...form, version: e.target.value })}
                    placeholder="1.0"
                  />
                </label>
              )}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
            <label className="block text-xs font-semibold text-slate-700">
              Title *
              <Input
                className="mt-1"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="e.g. Workplace Safety & HSE Policy"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Effective Date
              <Input
                type="date"
                className="mt-1"
                value={form.effectiveDate}
                onChange={(e) => setForm({ ...form, effectiveDate: e.target.value })}
              />
            </label>
          </div>

          <label className="block text-xs font-semibold text-slate-700">
            Short Summary
            <Input
              className="mt-1"
              value={form.summary}
              onChange={(e) => setForm({ ...form, summary: e.target.value })}
              placeholder="Brief overview displayed to employees before sign-off"
            />
          </label>

          <label className="block text-xs font-semibold text-slate-700">
            Policy / Compliance Content *
            <textarea
              value={form.content}
              onChange={(e) => setForm({ ...form, content: e.target.value })}
              rows={9}
              placeholder="# Policy Title&#10;Write the full compliance terms, employee obligations, and statutory references..."
              className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-mono text-xs text-slate-800 focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600 focus:outline-none"
            />
          </label>

          <div className="flex flex-wrap gap-6 pt-1 text-xs font-medium text-slate-700">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isMandatory}
                onChange={(e) => setForm({ ...form, isMandatory: e.target.checked })}
                className="accent-indigo-600"
              />
              Mandatory sign-off (prompt all active HRMS users)
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                className="accent-emerald-600"
              />
              Active immediately
            </label>
          </div>
        </div>
      </ModalWrapper>

      {/* View Document Modal */}
      {selectedDoc && (
        <ModalWrapper
          open={viewModalOpen}
          onClose={() => setViewModalOpen(false)}
          title={selectedDoc.title}
          subtitle={
            <span className="text-xs bg-slate-100 px-2 py-0.5 rounded font-mono">
              {selectedDoc.type} · v{selectedDoc.version}
            </span>
          }
          size="lg"
          footer={
            <Button variant="default" size="sm" onClick={() => setViewModalOpen(false)}>
              Close
            </Button>
          }
        >
          <div className="space-y-3">
            <div className="text-xs text-slate-500">{selectedDoc.summary}</div>
            <div className="max-h-[380px] overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-700 whitespace-pre-wrap select-text">
              {selectedDoc.content}
            </div>
          </div>
        </ModalWrapper>
      )}

      {/* Bump Version Modal */}
      {bumpDoc && (
        <ModalWrapper
          open={bumpModalOpen}
          onClose={() => setBumpModalOpen(false)}
          title={`Publish New Version for ${bumpDoc.title}`}
          subtitle={<span className="text-xs text-amber-700">Triggers re-acceptance for all users</span>}
          size="lg"
          footer={
            <div className="flex items-center justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setBumpModalOpen(false)} disabled={bumping}>
                Cancel
              </Button>
              <Button variant="default" size="sm" onClick={handlePublishNewVersion} disabled={bumping || !newVersion}>
                {bumping ? 'Publishing...' : `Publish Version ${newVersion}`}
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              <strong>Compliance Notice:</strong> Publishing a new version deactivates version {bumpDoc.version}.
              Active users will be prompted to accept the updated version.
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">New Version Number</label>
              <Input
                value={newVersion}
                onChange={(e) => setNewVersion(e.target.value)}
                placeholder="e.g. 2.0"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Changelog Summary</label>
              <Input
                value={bumpSummary}
                onChange={(e) => setBumpSummary(e.target.value)}
                placeholder="Describe key statutory or policy updates..."
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Document Content</label>
              <textarea
                value={bumpContent}
                onChange={(e) => setBumpContent(e.target.value)}
                rows={8}
                className="w-full rounded-xl border border-slate-300 p-3 font-mono text-xs text-slate-800 focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600 focus:outline-none"
              />
            </div>
          </div>
        </ModalWrapper>
      )}
    </div>
  )
}
