'use client'

import { hrmsPrompt } from '@/shared/HrmsDialogHost'
import * as React from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import {
  PageHeroBanner,
  Button,
  Input,
  Textarea,
  Select,
  StatusBadge,
  MetricStatCard,
  SectionCard,
  Pagination,
} from '@hryantra/ui'
import { useClientPagination } from '@/shared/useClientPagination'
import { api } from '@/shared/api'
import { useStore } from '@/store/StoreProvider'
import {
  Clock3,
  CheckSquare,
  BarChart3,
  Plus,
  RefreshCw,
  Trash2,
  Send,
  FileEdit,
  IndianRupee,
} from 'lucide-react'

type Tab = 'mine' | 'approvals' | 'utilisation'

function isoDate(d = new Date()) {
  return d.toISOString().slice(0, 10)
}

function weekRange() {
  const to = new Date()
  const from = new Date()
  from.setDate(to.getDate() - 6)
  return { from: isoDate(from), to: isoDate(to) }
}

function EmptyState({
  icon: Icon,
  title,
  steps,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>
  title: string
  steps: string[]
  action?: React.ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-ds-neutral-300 bg-gradient-to-b from-white to-ds-neutral-50 px-6 py-12 text-center">
      <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-ds-brand-navy/5 text-ds-brand-navy">
        <Icon className="size-7" />
      </div>
      <h3 className="text-base font-bold text-ds-brand-navy">{title}</h3>
      <ol className="mt-4 max-w-md space-y-2 text-left text-sm text-ds-neutral-600">
        {steps.map((s, i) => (
          <li key={i} className="flex gap-3">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-ds-brand-navy text-[11px] font-bold text-white">
              {i + 1}
            </span>
            <span className="pt-0.5">{s}</span>
          </li>
        ))}
      </ol>
      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}

export default function TimesheetsPage() {
  const { projects, tasks, currentUserRole, employees, activeEmployeeId } = useStore()
  const params = useSearchParams()
  const router = useRouter()
  const isHr = currentUserRole === 'HR' || currentUserRole === 'Superadmin'
  const isManager = isHr || currentUserRole === 'Manager'
  const tab = ((params.get('tab') as Tab) || 'mine') as Tab
  const setTab = (t: Tab) => {
    const q = new URLSearchParams(params.toString())
    q.set('tab', t)
    router.replace(`/timesheets?${q.toString()}`)
  }

  const range0 = weekRange()
  const [from, setFrom] = React.useState(range0.from)
  const [to, setTo] = React.useState(range0.to)
  const [entries, setEntries] = React.useState<any[]>([])
  const [pending, setPending] = React.useState<any[]>([])
  const [util, setUtil] = React.useState<any>(null)
  const [loading, setLoading] = React.useState(true)
  const [busy, setBusy] = React.useState(false)
  const [msg, setMsg] = React.useState<{ text: string; type: 'success' | 'error' } | null>(null)
  const [selected, setSelected] = React.useState<Set<string>>(new Set())

  const [projectId, setProjectId] = React.useState('')
  const [taskId, setTaskId] = React.useState('')
  const [workDate, setWorkDate] = React.useState(isoDate())
  const [hours, setHours] = React.useState('8')
  const [description, setDescription] = React.useState('')
  const [billable, setBillable] = React.useState(true)

  const myRecordId = React.useMemo(() => {
    const e = employees.find((x) => x.id === activeEmployeeId || x.recordId === activeEmployeeId)
    return e?.recordId || e?.id
  }, [employees, activeEmployeeId])

  const projectTasks = tasks.filter((t) => t.projectId === projectId)
  const activeProjects = projects.filter((p) => p.status === 'ACTIVE')

  const notify = (text: string, type: 'success' | 'error' = 'success') => setMsg({ text, type })

  React.useEffect(() => {
    if (!msg) return
    const t = window.setTimeout(() => setMsg(null), 4000)
    return () => window.clearTimeout(t)
  }, [msg])

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const [mineRes, utilRes] = await Promise.all([
        api.timesheets.list({ from, to }).catch(() => ({ data: [] })),
        api.timesheets.utilisation({ from, to }).catch(() => ({ data: null })),
      ])
      setEntries(Array.isArray(mineRes?.data) ? mineRes.data : [])
      setUtil(utilRes?.data || null)
      if (isManager) {
        const pend = await api.timesheets.list({ pendingApproval: true }).catch(() => ({ data: [] }))
        setPending(Array.isArray(pend?.data) ? pend.data : [])
      } else {
        setPending([])
      }
    } catch (err: any) {
      notify(err?.message || 'Could not load timesheets', 'error')
    } finally {
      setLoading(false)
    }
  }, [from, to, isManager])

  React.useEffect(() => {
    load()
  }, [load])

  React.useEffect(() => {
    const p = activeProjects.find((x) => x.id === projectId)
    if (p) setBillable(p.billingType !== 'INTERNAL')
  }, [projectId, activeProjects])

  const run = async (fn: () => Promise<string>) => {
    setBusy(true)
    try {
      notify(await fn())
      setSelected(new Set())
      await load()
    } catch (err: any) {
      notify(err?.message || 'Action failed', 'error')
    } finally {
      setBusy(false)
    }
  }

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const draftEntries = entries.filter((e) => ['DRAFT', 'REJECTED'].includes(e.status))
  const draftIds = draftEntries.filter((e) => selected.has(e.id)).map((e) => e.id)
  const myHours = entries.reduce((s, e) => s + (Number(e.hours) || 0), 0)
  const draftHours = draftEntries.reduce((s, e) => s + (Number(e.hours) || 0), 0)
  const submittedHours = entries
    .filter((e) => e.status === 'SUBMITTED')
    .reduce((s, e) => s + (Number(e.hours) || 0), 0)

  const utilPeople = util?.people || []
  const utilProjects = util?.projects || []
  const { pageItems: pagedUtilPeople, paginationProps: utilPeoplePagination } =
    useClientPagination(utilPeople)
  const { pageItems: pagedUtilProjects, paginationProps: utilProjectsPagination } =
    useClientPagination(utilProjects)
  const approvedHours = entries
    .filter((e) => e.status === 'APPROVED')
    .reduce((s, e) => s + (Number(e.hours) || 0), 0)
  const canLog = Boolean(projectId && Number(hours) > 0 && !busy)

  const tabs: { key: Tab; label: string; icon: any; count?: number; hint: string }[] = [
    { key: 'mine', label: 'My timesheet', icon: Clock3, count: entries.length, hint: 'Log hours and submit drafts for approval.' },
    ...(isManager
      ? [
          {
            key: 'approvals' as Tab,
            label: 'Approvals',
            icon: CheckSquare,
            count: pending.length,
            hint: 'Review team submissions waiting on you.',
          },
        ]
      : []),
    {
      key: 'utilisation',
      label: 'Utilisation & billing',
      icon: BarChart3,
      hint: 'See capacity use and billable amount for the range.',
    },
  ]

  const activeTabMeta = tabs.find((t) => t.key === tab)

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5 px-6 py-6 pb-10">
      <PageHeroBanner
        title="Timesheets & project billing"
        description="Log hours against projects, submit for approval, and track utilisation and billable amount."
        compact
        actions={
          <Button type="button" variant="outline" size="sm" onClick={() => load()} disabled={loading}>
            <RefreshCw className={`mr-1.5 size-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        }
      />

      {msg && (
        <div
          className={`rounded-xl px-4 py-3 text-sm font-medium ${
            msg.type === 'success'
              ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricStatCard label="Range total" value={`${Math.round(myHours * 10) / 10}h`} icon={Clock3} tone="blue" />
        <MetricStatCard label="Draft / rejected" value={`${Math.round(draftHours * 10) / 10}h`} icon={FileEdit} tone="amber" />
        <MetricStatCard label="Submitted" value={`${Math.round(submittedHours * 10) / 10}h`} icon={Send} tone="mint" />
        <MetricStatCard label="Approved" value={`${Math.round(approvedHours * 10) / 10}h`} icon={CheckSquare} tone="rose" />
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-ds-neutral-200 bg-white p-3">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ds-neutral-500">From</p>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ds-neutral-500">To</p>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              const r = weekRange()
              setFrom(r.from)
              setTo(r.to)
            }}
          >
            Last 7 days
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              const now = new Date()
              const start = new Date(now.getFullYear(), now.getMonth(), 1)
              setFrom(isoDate(start))
              setTo(isoDate(now))
            }}
          >
            This month
          </Button>
        </div>
        <p className="ml-auto text-sm text-ds-neutral-600">
          Showing <span className="font-bold text-ds-brand-navy">{from}</span>
          <span className="mx-1 text-ds-neutral-400">→</span>
          <span className="font-bold text-ds-brand-navy">{to}</span>
        </p>
      </div>

      <div>
        <div
          role="tablist"
          aria-label="Timesheet sections"
          className="flex flex-wrap gap-2 rounded-xl border border-ds-neutral-200 bg-white p-1.5"
        >
          {tabs.map((t) => {
            const active = tab === t.key
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.key)}
                className={`inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-semibold transition sm:flex-none ${
                  active
                    ? 'bg-ds-brand-navy text-white shadow-sm'
                    : 'text-ds-neutral-600 hover:bg-ds-neutral-50'
                }`}
              >
                <t.icon className="size-4" />
                {t.label}
                {typeof t.count === 'number' && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                      active
                        ? 'bg-white/20 text-white'
                        : t.count > 0
                          ? 'bg-ds-brand-navy/10 text-ds-brand-navy'
                          : 'bg-ds-neutral-100 text-ds-neutral-600'
                    }`}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            )
          })}
        </div>
        {activeTabMeta && (
          <p className="mt-2 px-1 text-sm text-ds-neutral-500">{activeTabMeta.hint}</p>
        )}
      </div>

      {tab === 'mine' && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[380px_minmax(0,1fr)]">
          <SectionCard title="Log hours" noPadding>
            <div className="space-y-4 p-4">
              <p className="text-sm text-ds-neutral-600">
                Pick a project, hours and a short description. Save as draft or submit right away.
              </p>

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ds-neutral-500">Project</p>
                <Select
                  value={projectId}
                  onChange={(e) => {
                    setProjectId(e.target.value)
                    setTaskId('')
                  }}
                >
                  <option value="">Select project…</option>
                  {activeProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.clientName ? ` · ${p.clientName}` : ''}
                    </option>
                  ))}
                </Select>
                {activeProjects.length === 0 && (
                  <p className="mt-1 text-xs text-amber-700">No active projects. Ask HR/PM to create one under Tasks.</p>
                )}
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ds-neutral-500">Task (optional)</p>
                <Select value={taskId} onChange={(e) => setTaskId(e.target.value)} disabled={!projectId}>
                  <option value="">No task</option>
                  {projectTasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ds-neutral-500">Date</p>
                  <Input type="date" value={workDate} onChange={(e) => setWorkDate(e.target.value)} />
                </div>
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ds-neutral-500">Hours</p>
                  <Input
                    type="number"
                    min={0.25}
                    max={24}
                    step={0.25}
                    value={hours}
                    onChange={(e) => setHours(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ds-neutral-500">Description</p>
                <Textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What did you work on?"
                />
              </div>

              <label className="flex items-center gap-2 rounded-lg border border-ds-neutral-200 bg-ds-neutral-50 px-3 py-2.5 text-sm text-ds-neutral-700">
                <input type="checkbox" checked={billable} onChange={(e) => setBillable(e.target.checked)} />
                <span>
                  <span className="font-semibold text-ds-brand-navy">Billable</span>
                  <span className="block text-xs text-ds-neutral-500">Counts toward project billing when approved</span>
                </span>
              </label>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={!canLog}
                  onClick={() =>
                    run(async () => {
                      if (!projectId) throw new Error('Select a project')
                      await api.timesheets.create({
                        projectId,
                        taskId: taskId || undefined,
                        workDate,
                        hours: Number(hours),
                        description,
                        billable,
                        employeeId: myRecordId,
                      })
                      setDescription('')
                      return 'Hours saved as draft.'
                    })
                  }
                >
                  <Plus className="mr-1 size-3.5" /> Save draft
                </Button>
                <Button
                  type="button"
                  variant="default"
                  className="w-full"
                  disabled={!canLog}
                  onClick={() =>
                    run(async () => {
                      if (!projectId) throw new Error('Select a project')
                      await api.timesheets.create({
                        projectId,
                        taskId: taskId || undefined,
                        workDate,
                        hours: Number(hours),
                        description,
                        billable,
                        employeeId: myRecordId,
                        submit: true,
                      })
                      setDescription('')
                      return 'Hours submitted for approval.'
                    })
                  }
                >
                  <Send className="mr-1 size-3.5" /> Save & submit
                </Button>
              </div>

              <p className="text-xs text-ds-neutral-500">
                Billing type and hourly rate are set on the project under Tasks → Manage Projects.
              </p>
            </div>
          </SectionCard>

          <div className="space-y-3">
            {draftEntries.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-ds-neutral-200 bg-white p-3">
                <p className="text-sm text-ds-neutral-600">
                  <span className="font-bold text-ds-brand-navy">{draftEntries.length}</span> draft
                  {draftEntries.length === 1 ? '' : 's'} ·{' '}
                  <span className="font-bold text-ds-brand-navy">{draftIds.length}</span> selected
                </p>
                <div className="ml-auto flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setSelected(new Set(draftEntries.map((e) => e.id)))}
                  >
                    Select all drafts
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="default"
                    disabled={busy || draftIds.length === 0}
                    onClick={() =>
                      run(async () => {
                        await api.timesheets.submit(draftIds)
                        return `Submitted ${draftIds.length} entr${draftIds.length === 1 ? 'y' : 'ies'}.`
                      })
                    }
                  >
                    <Send className="mr-1 size-3.5" /> Submit selected
                  </Button>
                </div>
              </div>
            )}

            {loading && <p className="py-8 text-center text-sm text-ds-neutral-500">Loading timesheet…</p>}

            {!loading && entries.length === 0 && (
              <EmptyState
                icon={Clock3}
                title="No hours in this range yet"
                steps={[
                  'Choose a project on the left.',
                  'Set the date and hours, then add a short description.',
                  'Save as draft, or Save & submit for approval.',
                ]}
              />
            )}

            {entries.map((e) => {
              const selectable = ['DRAFT', 'REJECTED'].includes(e.status)
              return (
                <article
                  key={e.id}
                  className={`rounded-2xl border bg-white p-4 shadow-sm ${
                    selectable && selected.has(e.id)
                      ? 'border-ds-brand-navy/40 ring-1 ring-ds-brand-navy/20'
                      : 'border-ds-neutral-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    {selectable && (
                      <input
                        type="checkbox"
                        className="size-4 accent-[var(--ds-brand-navy,#1e293b)]"
                        checked={selected.has(e.id)}
                        onChange={() => toggle(e.id)}
                        aria-label={`Select entry for ${e.projectName || e.project?.name}`}
                      />
                    )}
                    <span className="font-bold text-ds-brand-navy">{e.projectName || e.project?.name}</span>
                    <StatusBadge status={e.status} />
                    <span className="ml-auto text-sm font-bold text-ds-brand-navy">{e.hours}h</span>
                  </div>
                  <p className="mt-1 text-xs text-ds-neutral-500">
                    {new Date(e.workDate).toLocaleDateString()}
                    {e.billable ? ' · Billable' : ' · Non-billable'}
                    {e.amount != null ? ` · ₹${e.amount.toLocaleString('en-IN')}` : ''}
                    {e.task?.title ? ` · ${e.task.title}` : ''}
                  </p>
                  {e.description && (
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ds-neutral-700">{e.description}</p>
                  )}
                  {e.reviewNote && (
                    <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      Review note: {e.reviewNote}
                    </p>
                  )}
                  {selectable && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="mt-3 border-red-200 text-red-600 hover:bg-red-50"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          await api.timesheets.remove(e.id)
                          return 'Entry deleted.'
                        })
                      }
                    >
                      <Trash2 className="mr-1 size-3.5" /> Delete
                    </Button>
                  )}
                </article>
              )
            })}
          </div>
        </div>
      )}

      {tab === 'approvals' && isManager && (
        <div className="space-y-3">
          {pending.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-ds-neutral-200 bg-white p-3">
              <p className="text-sm text-ds-neutral-600">
                <span className="font-bold text-ds-brand-navy">{pending.length}</span> waiting ·{' '}
                <span className="font-bold text-ds-brand-navy">{selected.size}</span> selected
              </p>
              <div className="ml-auto flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setSelected(new Set(pending.map((e) => e.id)))}
                >
                  Select all
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="default"
                  disabled={busy || selected.size === 0}
                  onClick={() =>
                    run(async () => {
                      await api.timesheets.reviewBulk({ ids: Array.from(selected), decision: 'APPROVE' })
                      return `Approved ${selected.size} entr${selected.size === 1 ? 'y' : 'ies'}.`
                    })
                  }
                >
                  Approve selected
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy || selected.size === 0}
                  onClick={() =>
                    run(async () => {
                      const note = await hrmsPrompt('Rejection reason', 'Please correct hours / description') || ''
                      await api.timesheets.reviewBulk({ ids: Array.from(selected), decision: 'REJECT', note })
                      return `Rejected ${selected.size} entr${selected.size === 1 ? 'y' : 'ies'}.`
                    })
                  }
                >
                  Reject selected
                </Button>
              </div>
            </div>
          )}

          {loading && <p className="py-8 text-center text-sm text-ds-neutral-500">Loading approvals…</p>}

          {!loading && pending.length === 0 && (
            <EmptyState
              icon={CheckSquare}
              title="Nothing waiting for approval"
              steps={[
                'Team members submit drafts from My timesheet.',
                'Those entries show up here for you to approve or reject.',
                'Use Select all for bulk decisions when several come in.',
              ]}
            />
          )}

          {pending.map((e) => (
            <article
              key={e.id}
              className={`rounded-2xl border bg-white p-4 shadow-sm ${
                selected.has(e.id) ? 'border-ds-brand-navy/40 ring-1 ring-ds-brand-navy/20' : 'border-ds-neutral-200'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={selected.has(e.id)}
                  onChange={() => toggle(e.id)}
                  aria-label={`Select entry from ${e.employeeName}`}
                />
                <span className="font-bold text-ds-brand-navy">{e.employeeName}</span>
                <span className="text-sm text-ds-neutral-500">→ {e.projectName}</span>
                <span className="ml-auto text-sm font-bold text-ds-brand-navy">{e.hours}h</span>
              </div>
              <p className="mt-1 text-xs text-ds-neutral-500">
                {new Date(e.workDate).toLocaleDateString()}
                {e.billable ? ' · Billable' : ' · Non-billable'}
                {e.employee?.department ? ` · ${e.employee.department}` : ''}
              </p>
              {e.description && <p className="mt-2 text-sm text-ds-neutral-700">{e.description}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="default"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await api.timesheets.review(e.id, { decision: 'APPROVE' })
                      return 'Approved.'
                    })
                  }
                >
                  Approve
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const note = await hrmsPrompt('Rejection reason', 'Please correct hours / description') || ''
                      await api.timesheets.review(e.id, { decision: 'REJECT', note })
                      return 'Rejected.'
                    })
                  }
                >
                  Reject
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}

      {tab === 'utilisation' && (
        <div className="space-y-4">
          {loading && <p className="py-8 text-center text-sm text-ds-neutral-500">Loading utilisation…</p>}

          {!loading && !util && (
            <EmptyState
              icon={BarChart3}
              title="No utilisation data"
              steps={['Adjust the date range above.', 'Ensure hours are submitted or approved in that range.', 'Refresh to reload the snapshot.']}
            />
          )}

          {util && (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <MetricStatCard
                  label="Approved hours"
                  value={util.totals?.approvedHours ?? 0}
                  icon={CheckSquare}
                  tone="mint"
                  compact
                />
                <MetricStatCard
                  label="Billable hours"
                  value={util.totals?.billableHours ?? 0}
                  icon={Clock3}
                  tone="blue"
                  compact
                />
                <MetricStatCard
                  label="Billable ₹"
                  value={`₹${Number(util.totals?.billableAmount || 0).toLocaleString('en-IN')}`}
                  icon={IndianRupee}
                  tone="amber"
                  compact
                />
                <MetricStatCard
                  label="Avg utilisation"
                  value={`${util.totals?.avgUtilisationPercent ?? 0}%`}
                  icon={BarChart3}
                  tone="rose"
                  compact
                />
              </div>
              <p className="text-xs text-ds-neutral-500">
                Capacity assumes {util.capacityHoursPerPerson}h per person ({util.weekdayCount} weekdays × 8h) in this range.
              </p>

              <SectionCard title="By person" noPadding>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b bg-ds-neutral-50 text-xs uppercase tracking-wide text-ds-neutral-500">
                      <tr>
                        <th className="px-4 py-3">Person</th>
                        <th className="px-4 py-3 text-right">Approved</th>
                        <th className="px-4 py-3 text-right">Billable</th>
                        <th className="px-4 py-3 text-right">Utilisation</th>
                        <th className="px-4 py-3 text-right">₹</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedUtilPeople.map((p: any) => (
                        <tr key={p.employeeId} className="border-b border-ds-neutral-100 last:border-0">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-ds-brand-navy">{p.name}</div>
                            <div className="text-xs text-ds-neutral-500">{p.department}</div>
                          </td>
                          <td className="px-4 py-3 text-right">{p.approvedHours}h</td>
                          <td className="px-4 py-3 text-right">{p.billableHours}h</td>
                          <td className="px-4 py-3 text-right font-semibold">{p.utilisationPercent}%</td>
                          <td className="px-4 py-3 text-right">₹{Number(p.billableAmount || 0).toLocaleString('en-IN')}</td>
                        </tr>
                      ))}
                      {(util.people || []).length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-4 py-10 text-center text-ds-neutral-500">
                            No approved/submitted hours in this range.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <Pagination {...utilPeoplePagination} itemLabel="people" />
              </SectionCard>

              <SectionCard title="By project" noPadding>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b bg-ds-neutral-50 text-xs uppercase tracking-wide text-ds-neutral-500">
                      <tr>
                        <th className="px-4 py-3">Project</th>
                        <th className="px-4 py-3">Billing</th>
                        <th className="px-4 py-3 text-right">Approved</th>
                        <th className="px-4 py-3 text-right">Budget use</th>
                        <th className="px-4 py-3 text-right">₹</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedUtilProjects.map((p: any) => (
                        <tr key={p.projectId} className="border-b border-ds-neutral-100 last:border-0">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-ds-brand-navy">{p.name}</div>
                            <div className="text-xs text-ds-neutral-500">{p.clientName || '—'}</div>
                          </td>
                          <td className="px-4 py-3 text-xs">
                            {p.billingType}
                            {p.hourlyRate ? ` · ₹${p.hourlyRate}/h` : ''}
                          </td>
                          <td className="px-4 py-3 text-right">{p.approvedHours}h</td>
                          <td className="px-4 py-3 text-right">
                            {p.budgetUtilisationPercent != null ? `${p.budgetUtilisationPercent}%` : '—'}
                            {p.budgetHours ? ` of ${p.budgetHours}h` : ''}
                          </td>
                          <td className="px-4 py-3 text-right">₹{Number(p.billableAmount || 0).toLocaleString('en-IN')}</td>
                        </tr>
                      ))}
                      {(util.projects || []).length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-4 py-10 text-center text-ds-neutral-500">
                            No project billing in this range.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <Pagination {...utilProjectsPagination} itemLabel="projects" />
              </SectionCard>
            </>
          )}
        </div>
      )}
    </div>
  )
}
