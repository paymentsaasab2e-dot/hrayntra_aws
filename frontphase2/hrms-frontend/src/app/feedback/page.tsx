"use client"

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
} from '@hryantra/ui'
import { api } from '@/shared/api'
import { useStore } from '@/store/StoreProvider'
import {
  MessageSquareHeart,
  CalendarClock,
  Users,
  Plus,
  RefreshCw,
  Send,
  Search,
  Sparkles,
  ClipboardList,
  CheckCircle2,
  Circle,
  Star,
} from 'lucide-react'
import { PerformanceRelatedNav } from '@/modules/performance/components/PerformanceRelatedNav'

type Tab = 'feed' | 'oneones' | '360'
type FeedFilter = 'ALL' | 'KUDOS' | 'PEER' | 'NOTE'

function empLabel(e: any) {
  return `${e.firstName || ''} ${e.lastName || ''}`.trim() || e.name || e.email || e.id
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

function EmployeePicker({
  employees,
  value,
  onChange,
  placeholder = 'Search name or department…',
}: {
  employees: any[]
  value: string
  onChange: (id: string) => void
  placeholder?: string
}) {
  const [q, setQ] = React.useState('')
  const selected = employees.find((e) => e.id === value)
  const filtered = React.useMemo(() => {
    const term = q.trim().toLowerCase()
    if (!term) return employees.slice(0, 40)
    return employees
      .filter((e) => {
        const hay = `${empLabel(e)} ${e.department || ''} ${e.email || ''}`.toLowerCase()
        return hay.includes(term)
      })
      .slice(0, 40)
  }, [employees, q])

  return (
    <div className="space-y-2">
      {selected ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-ds-brand-navy/20 bg-ds-brand-navy/5 px-3 py-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-ds-brand-navy">{empLabel(selected)}</p>
            <p className="truncate text-xs text-ds-neutral-500">{selected.department || selected.email}</p>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => onChange('')}>
            Change
          </Button>
        </div>
      ) : (
        <>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-ds-neutral-400" />
            <Input className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} />
          </div>
          <div className="max-h-44 overflow-y-auto rounded-lg border border-ds-neutral-200">
            {filtered.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-ds-neutral-500">No matches</p>
            ) : (
              filtered.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => {
                    onChange(e.id)
                    setQ('')
                  }}
                  className="flex w-full flex-col items-start border-b border-ds-neutral-100 px-3 py-2 text-left last:border-0 hover:bg-ds-neutral-50"
                >
                  <span className="text-sm font-medium text-ds-brand-navy">{empLabel(e)}</span>
                  <span className="text-xs text-ds-neutral-500">
                    {[e.department, e.designation].filter(Boolean).join(' · ') || e.email}
                  </span>
                </button>
              ))
            )}
          </div>
        </>
      )}
    </div>
  )
}

function RatingPicker({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onChange(n)}
          className={`inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-sm font-semibold transition ${
            value === n
              ? 'border-ds-brand-navy bg-ds-brand-navy text-white'
              : 'border-ds-neutral-200 bg-white text-ds-neutral-600 hover:border-ds-brand-navy/40'
          }`}
        >
          <Star className={`size-3.5 ${value === n ? 'fill-current' : ''}`} />
          {n}
        </button>
      ))}
    </div>
  )
}

export default function FeedbackPage() {
  const { currentUserRole } = useStore()
  const params = useSearchParams()
  const router = useRouter()
  const isHr = currentUserRole === 'HR' || currentUserRole === 'Superadmin'
  const isManager = isHr || currentUserRole === 'Manager'
  const tab = ((params.get('tab') as Tab) || 'feed') as Tab

  const setTab = (t: Tab) => {
    const q = new URLSearchParams(params.toString())
    q.set('tab', t)
    router.replace(`/feedback?${q.toString()}`)
  }

  const [employees, setEmployees] = React.useState<any[]>([])
  const [users, setUsers] = React.useState<any[]>([])
  const [feed, setFeed] = React.useState<any[]>([])
  const [oneOnes, setOneOnes] = React.useState<any[]>([])
  const [cycles, setCycles] = React.useState<any[]>([])
  const [my360, setMy360] = React.useState<any[]>([])
  const [summary, setSummary] = React.useState<any>(null)
  const [loading, setLoading] = React.useState(true)
  const [msg, setMsg] = React.useState<{ text: string; type: 'success' | 'error' } | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [feedFilter, setFeedFilter] = React.useState<FeedFilter>('ALL')
  const [feedSearch, setFeedSearch] = React.useState('')

  const [kind, setKind] = React.useState<'KUDOS' | 'PEER' | 'NOTE'>('KUDOS')
  const [toEmployeeId, setToEmployeeId] = React.useState('')
  const [message, setMessage] = React.useState('')
  const [ooEmployeeId, setOoEmployeeId] = React.useState('')
  const [ooWhen, setOoWhen] = React.useState('')
  const [ooAgenda, setOoAgenda] = React.useState('')
  const [cycleName, setCycleName] = React.useState('FY mid-year 360')
  const [cycleDue, setCycleDue] = React.useState('')
  const [assignCycleId, setAssignCycleId] = React.useState('')
  const [subjectId, setSubjectId] = React.useState('')
  const [raterUserId, setRaterUserId] = React.useState('')
  const [raterSearch, setRaterSearch] = React.useState('')
  const [relationship, setRelationship] = React.useState('PEER')
  const [respondId, setRespondId] = React.useState<string | null>(null)
  const [overall, setOverall] = React.useState(3)
  const [strengths, setStrengths] = React.useState('')
  const [improvements, setImprovements] = React.useState('')

  const notify = (text: string, type: 'success' | 'error' = 'success') => setMsg({ text, type })

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const [feedRes, ooRes, empRes, mineRes] = await Promise.all([
        api.feedback.listFeed().catch(() => ({ data: [] })),
        api.feedback.listOneOnOnes().catch(() => ({ data: [] })),
        api.employees.getAll().catch(() => ({ data: [] })),
        api.feedback.my360Assignments().catch(() => ({ data: [] })),
      ])
      setFeed(Array.isArray(feedRes?.data) ? feedRes.data : [])
      setOneOnes(Array.isArray(ooRes?.data) ? ooRes.data : [])
      setEmployees(Array.isArray(empRes?.data) ? empRes.data : Array.isArray(empRes) ? empRes : [])
      setMy360(Array.isArray(mineRes?.data) ? mineRes.data : [])

      if (isManager) {
        const [cyc, usersRes] = await Promise.all([
          api.feedback.list360Cycles().catch(() => ({ data: [] })),
          api.users.getAll().catch(() => ({ data: [] })),
        ])
        setCycles(Array.isArray(cyc?.data) ? cyc.data : [])
        const u = usersRes?.data
        setUsers(Array.isArray(u) ? u : [])
      }
    } catch (err: any) {
      notify(err?.message || 'Could not load feedback', 'error')
    } finally {
      setLoading(false)
    }
  }, [isManager])

  React.useEffect(() => {
    load()
  }, [load])

  const run = async (fn: () => Promise<string>) => {
    setBusy(true)
    try {
      const text = await fn()
      notify(text)
      await load()
    } catch (err: any) {
      notify(err?.message || 'Action failed', 'error')
    } finally {
      setBusy(false)
    }
  }

  const pending360 = my360.filter((a) => a.status === 'PENDING' && a.cycle?.status === 'OPEN')
  const upcomingOnes = oneOnes.filter((m) => m.status === 'SCHEDULED')
  const kudosCount = feed.filter((f) => f.kind === 'KUDOS').length

  const visibleFeed = feed.filter((item) => {
    if (feedFilter !== 'ALL' && item.kind !== feedFilter) return false
    if (!feedSearch.trim()) return true
    const hay = `${item.fromName} ${item.toName} ${item.message}`.toLowerCase()
    return hay.includes(feedSearch.trim().toLowerCase())
  })

  const filteredRaters = React.useMemo(() => {
    const term = raterSearch.trim().toLowerCase()
    const list = !term
      ? users
      : users.filter((u) => `${u.name || ''} ${u.email || ''}`.toLowerCase().includes(term))
    return list.slice(0, 40)
  }, [users, raterSearch])

  const canSend = Boolean(toEmployeeId && message.trim().length >= 5 && !busy)
  const kindHint =
    kind === 'KUDOS'
      ? 'Visible to the team. Best for public recognition.'
      : kind === 'PEER'
        ? 'Constructive peer input the person and managers can see.'
        : 'Private coaching note — only you, the person and HR see this.'

  const tabs: { key: Tab; label: string; icon: any; count?: number; hint: string; emphasize?: boolean }[] = [
    {
      key: 'feed',
      label: 'Feed & kudos',
      icon: MessageSquareHeart,
      count: feed.length,
      hint: 'Send public kudos, peer feedback, or private coaching notes.',
    },
    {
      key: 'oneones',
      label: '1:1 meetings',
      icon: CalendarClock,
      count: upcomingOnes.length,
      hint: 'Schedule and complete one-on-ones outside the annual review.',
    },
    {
      key: '360',
      label: '360 feedback',
      icon: Users,
      count: pending360.length,
      hint: 'Respond to open 360 forms, or run multi-rater cycles (HR).',
      emphasize: pending360.length > 0,
    },
  ]

  const activeTabMeta = tabs.find((t) => t.key === tab)

  React.useEffect(() => {
    if (!msg) return
    const t = window.setTimeout(() => setMsg(null), 4000)
    return () => window.clearTimeout(t)
  }, [msg])

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5 px-6 py-6 pb-10">
      <PageHeroBanner
        title="Feedback, Kudos & 1:1s"
        description="Kudos, peer notes, 1:1s and 360 — continuous input managers see inside formal Performance reviews (not in the score)."
        compact
        actions={
          <Button type="button" variant="outline" size="sm" onClick={() => load()} disabled={loading}>
            <RefreshCw className={`mr-1.5 size-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        }
      />

      <PerformanceRelatedNav />

      {msg && (
        <div
          className={`rounded-xl px-4 py-3 text-sm font-medium ${
            msg.type === 'success' ? 'border border-emerald-200 bg-emerald-50 text-emerald-800' : 'border border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricStatCard
          label="Kudos given"
          value={kudosCount}
          icon={Sparkles}
          tone="mint"
          onClick={() => {
            setTab('feed')
            setFeedFilter('KUDOS')
          }}
          active={tab === 'feed' && feedFilter === 'KUDOS'}
        />
        <MetricStatCard
          label="Feed items"
          value={feed.length}
          icon={MessageSquareHeart}
          tone="blue"
          onClick={() => {
            setTab('feed')
            setFeedFilter('ALL')
          }}
          active={tab === 'feed' && feedFilter === 'ALL'}
        />
        <MetricStatCard
          label="Upcoming 1:1s"
          value={upcomingOnes.length}
          icon={CalendarClock}
          tone="amber"
          onClick={() => setTab('oneones')}
          active={tab === 'oneones'}
        />
        <MetricStatCard
          label="360 waiting on you"
          value={pending360.length}
          icon={ClipboardList}
          tone="rose"
          onClick={() => setTab('360')}
          active={tab === '360'}
        />
      </div>

      <div>
        <div
          role="tablist"
          aria-label="Feedback sections"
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
                        : t.emphasize
                          ? 'bg-rose-100 text-rose-700'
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
        {activeTabMeta && <p className="mt-2 px-1 text-sm text-ds-neutral-500">{activeTabMeta.hint}</p>}
      </div>

      {tab === 'feed' && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[380px_minmax(0,1fr)]">
          <SectionCard title="Give feedback" noPadding>
            <div className="space-y-4 p-4">
              <p className="text-sm text-ds-neutral-600">{kindHint}</p>
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ds-neutral-500">Type</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 xl:grid-cols-1">
                  {(
                    [
                      { key: 'KUDOS' as const, label: 'Kudos', desc: 'Public praise' },
                      { key: 'PEER' as const, label: 'Peer', desc: 'Colleague feedback' },
                      ...(isManager ? [{ key: 'NOTE' as const, label: 'Note', desc: 'Private to HR/manager' }] : []),
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setKind(opt.key)}
                      className={`rounded-xl border px-3 py-2.5 text-left transition ${
                        kind === opt.key
                          ? 'border-ds-brand-navy bg-ds-brand-navy text-white'
                          : 'border-ds-neutral-200 bg-white hover:border-ds-brand-navy/30'
                      }`}
                    >
                      <div className="text-sm font-bold">{opt.label}</div>
                      <div className={`text-xs ${kind === opt.key ? 'text-white/80' : 'text-ds-neutral-500'}`}>{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ds-neutral-500">To</p>
                <EmployeePicker employees={employees} value={toEmployeeId} onChange={setToEmployeeId} />
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ds-neutral-500">Message</p>
                <Textarea
                  rows={5}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={
                    kind === 'KUDOS'
                      ? 'Call out a concrete win — what they did and why it mattered…'
                      : 'Be specific and useful. What should they keep / change?'
                  }
                />
                <p className="mt-1 text-xs text-ds-neutral-400">{message.trim().length}/5 min characters</p>
              </div>

              <Button
                type="button"
                variant="default"
                className="w-full"
                disabled={!canSend}
                onClick={() =>
                  run(async () => {
                    if (!toEmployeeId) throw new Error('Pick who this is for')
                    if (message.trim().length < 5) throw new Error('Write a bit more in the message')
                    await api.feedback.createFeedItem({ kind, toEmployeeId, message })
                    setMessage('')
                    setToEmployeeId('')
                    return kind === 'KUDOS' ? 'Kudos sent.' : 'Feedback saved.'
                  })
                }
              >
                <Send className="mr-1.5 size-3.5" />
                {busy ? 'Sending…' : kind === 'KUDOS' ? 'Send kudos' : 'Send feedback'}
              </Button>
            </div>
          </SectionCard>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-ds-neutral-200 bg-white p-3">
              {(['ALL', 'KUDOS', 'PEER', 'NOTE'] as FeedFilter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFeedFilter(f)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold uppercase tracking-wide ${
                    feedFilter === f ? 'bg-ds-brand-navy text-white' : 'bg-ds-neutral-100 text-ds-neutral-600 hover:bg-ds-neutral-200'
                  }`}
                >
                  {f === 'ALL' ? 'All' : f}
                </button>
              ))}
              <div className="relative ml-auto min-w-[180px] flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-ds-neutral-400" />
                <Input className="pl-9" value={feedSearch} onChange={(e) => setFeedSearch(e.target.value)} placeholder="Search feed…" />
              </div>
            </div>

            {loading && <p className="py-8 text-center text-sm text-ds-neutral-500">Loading feed…</p>}

            {!loading && visibleFeed.length === 0 && (
              <EmptyState
                icon={MessageSquareHeart}
                title={feed.length === 0 ? 'No feedback yet' : 'Nothing matches this filter'}
                steps={
                  feed.length === 0
                    ? [
                        'Pick Kudos, Peer or Note on the left.',
                        'Search and select the person.',
                        'Write a concrete message and hit Send.',
                      ]
                    : ['Try All, or clear the search box.']
                }
              />
            )}

            {visibleFeed.map((item) => (
              <article key={item.id} className="rounded-2xl border border-ds-neutral-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={item.kind} />
                  <span className="rounded-md bg-ds-neutral-100 px-2 py-0.5 text-[11px] font-semibold uppercase text-ds-neutral-600">
                    {item.visibility}
                  </span>
                  <span className="ml-auto text-xs text-ds-neutral-400">{new Date(item.createdAt).toLocaleString()}</span>
                </div>
                <p className="mt-3 text-sm text-ds-neutral-700">
                  <span className="font-bold text-ds-brand-navy">{item.fromName}</span>
                  <span className="mx-1.5 text-ds-neutral-400">→</span>
                  <span className="font-bold text-ds-brand-navy">{item.toName}</span>
                  {item.toDepartment ? <span className="text-ds-neutral-400"> · {item.toDepartment}</span> : null}
                </p>
                <p className="mt-2 whitespace-pre-wrap text-[15px] leading-relaxed text-ds-neutral-800">{item.message}</p>
              </article>
            ))}
          </div>
        </div>
      )}

      {tab === 'oneones' && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[380px_minmax(0,1fr)]">
          {isManager ? (
            <SectionCard title="Schedule a 1:1" noPadding>
              <div className="space-y-4 p-4">
                <p className="text-sm text-ds-neutral-600">Pick a report, time and optional agenda.</p>
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ds-neutral-500">Employee</p>
                  <EmployeePicker employees={employees} value={ooEmployeeId} onChange={setOoEmployeeId} />
                </div>
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ds-neutral-500">When</p>
                  <Input type="datetime-local" value={ooWhen} onChange={(e) => setOoWhen(e.target.value)} />
                </div>
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ds-neutral-500">Agenda</p>
                  <Textarea rows={3} value={ooAgenda} onChange={(e) => setOoAgenda(e.target.value)} placeholder="Topics to cover…" />
                </div>
                <Button
                  type="button"
                  variant="default"
                  className="w-full"
                  disabled={busy || !ooEmployeeId || !ooWhen}
                  onClick={() =>
                    run(async () => {
                      await api.feedback.scheduleOneOnOne({
                        employeeId: ooEmployeeId,
                        scheduledAt: new Date(ooWhen).toISOString(),
                        agenda: ooAgenda,
                      })
                      setOoAgenda('')
                      setOoEmployeeId('')
                      return '1:1 scheduled.'
                    })
                  }
                >
                  <Plus className="mr-1.5 size-3.5" /> Schedule 1:1
                </Button>
              </div>
            </SectionCard>
          ) : (
            <SectionCard title="Your 1:1s" noPadding>
              <div className="p-4 text-sm text-ds-neutral-600">
                Your manager schedules these. Upcoming meetings appear on the right.
              </div>
            </SectionCard>
          )}

          <div className="space-y-3">
            {!loading && oneOnes.length === 0 && (
              <EmptyState
                icon={CalendarClock}
                title="No 1:1s yet"
                steps={
                  isManager
                    ? ['Choose a team member on the left.', 'Pick a date and time.', 'Add an agenda and schedule.']
                    : ['Ask your manager to schedule a 1:1.', 'You will get a notification when it is booked.']
                }
              />
            )}
            {oneOnes.map((m) => (
              <div key={m.id} className="rounded-2xl border border-ds-neutral-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-ds-brand-navy">{m.employeeName}</span>
                  <StatusBadge status={m.status} />
                  {m.department && <span className="text-xs text-ds-neutral-500">{m.department}</span>}
                  <span className="ml-auto text-sm font-medium text-ds-neutral-600">
                    {new Date(m.scheduledAt).toLocaleString()}
                  </span>
                </div>
                {m.agenda && (
                  <p className="mt-2 rounded-lg bg-ds-neutral-50 px-3 py-2 text-sm text-ds-neutral-700">
                    <span className="font-semibold text-ds-neutral-500">Agenda · </span>
                    {m.agenda}
                  </p>
                )}
                {m.notes && <p className="mt-2 whitespace-pre-wrap text-sm text-ds-neutral-700">{m.notes}</p>}
                {m.isManagerView && m.status === 'SCHEDULED' && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="default"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          const notes = await hrmsPrompt('Meeting notes (optional)', m.notes || '') || ''
                          await api.feedback.updateOneOnOne(m.id, { status: 'COMPLETED', notes })
                          return '1:1 marked complete.'
                        })
                      }
                    >
                      <CheckCircle2 className="mr-1 size-3.5" /> Mark complete
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          await api.feedback.updateOneOnOne(m.id, { status: 'CANCELLED' })
                          return '1:1 cancelled.'
                        })
                      }
                    >
                      Cancel
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === '360' && (
        <div className="space-y-5">
          <SectionCard
            title="Waiting on you"
            titleAction={
              <span className="text-xs font-semibold text-ds-neutral-500">
                {pending360.length
                  ? `${pending360.length} form${pending360.length === 1 ? '' : 's'}`
                  : 'None'}
              </span>
            }
            noPadding
          >
            <div className="space-y-3 p-4">
              {pending360.length === 0 && (
                <div className="rounded-xl bg-ds-neutral-50 px-4 py-6 text-center text-sm text-ds-neutral-500">
                  When HR opens a cycle and nominates you as a rater, forms show up here.
                </div>
              )}
              {pending360.map((a) => (
                <div key={a.id} className="rounded-xl border border-ds-neutral-200 bg-white p-4">
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-base font-bold text-ds-brand-navy">Rate {a.subjectName}</p>
                      <p className="text-xs text-ds-neutral-500">
                        {a.relationship}
                        {a.subjectDepartment ? ` · ${a.subjectDepartment}` : ''} · {a.cycle?.name}
                        {a.cycle?.dueAt ? ` · due ${new Date(a.cycle.dueAt).toLocaleDateString()}` : ''}
                      </p>
                    </div>
                    {respondId !== a.id && (
                      <Button type="button" size="sm" variant="default" onClick={() => setRespondId(a.id)}>
                        Respond now
                      </Button>
                    )}
                  </div>
                  {respondId === a.id && (
                    <div className="mt-4 space-y-3 border-t border-ds-neutral-100 pt-4">
                      <div>
                        <p className="mb-2 text-xs font-semibold uppercase text-ds-neutral-500">Overall rating</p>
                        <RatingPicker value={overall} onChange={setOverall} />
                      </div>
                      <div>
                        <p className="mb-2 text-xs font-semibold uppercase text-ds-neutral-500">Strengths</p>
                        <Textarea rows={3} value={strengths} onChange={(e) => setStrengths(e.target.value)} placeholder="What do they do well?" />
                      </div>
                      <div>
                        <p className="mb-2 text-xs font-semibold uppercase text-ds-neutral-500">Improvements (optional)</p>
                        <Textarea
                          rows={2}
                          value={improvements}
                          onChange={(e) => setImprovements(e.target.value)}
                          placeholder="One or two concrete suggestions"
                        />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="default"
                          disabled={busy || strengths.trim().length < 10}
                          onClick={() =>
                            run(async () => {
                              await api.feedback.submit360Response(a.id, {
                                overallRating: overall,
                                strengths,
                                improvements,
                              })
                              setRespondId(null)
                              setStrengths('')
                              setImprovements('')
                              return '360 response submitted.'
                            })
                          }
                        >
                          Submit response
                        </Button>
                        <Button type="button" variant="outline" onClick={() => setRespondId(null)}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </SectionCard>

          {isHr && (
            <SectionCard title="Run a 360 cycle" noPadding>
              <p className="border-b border-ds-neutral-100 px-4 py-3 text-sm text-ds-neutral-600">
                Draft → nominate raters → open so people can respond.
              </p>
              <div className="grid grid-cols-1 gap-0 divide-y divide-ds-neutral-100 lg:grid-cols-3 lg:divide-x lg:divide-y-0">
                <div className="space-y-3 p-4">
                  <div className="flex items-center gap-2">
                    <span className="flex size-7 items-center justify-center rounded-full bg-ds-brand-navy text-xs font-bold text-white">1</span>
                    <h4 className="font-bold text-ds-brand-navy">Create cycle</h4>
                  </div>
                  <Input value={cycleName} onChange={(e) => setCycleName(e.target.value)} placeholder="Cycle name" />
                  <div>
                    <p className="mb-1 text-xs text-ds-neutral-500">Due date (optional)</p>
                    <Input type="date" value={cycleDue} onChange={(e) => setCycleDue(e.target.value)} />
                  </div>
                  <Button
                    type="button"
                    variant="default"
                    className="w-full"
                    disabled={busy || cycleName.trim().length < 3}
                    onClick={() =>
                      run(async () => {
                        await api.feedback.create360Cycle({
                          name: cycleName,
                          dueAt: cycleDue ? new Date(cycleDue).toISOString() : undefined,
                        })
                        return 'Draft cycle created.'
                      })
                    }
                  >
                    Create draft
                  </Button>
                </div>

                <div className="space-y-3 p-4">
                  <div className="flex items-center gap-2">
                    <span className="flex size-7 items-center justify-center rounded-full bg-ds-brand-navy text-xs font-bold text-white">2</span>
                    <h4 className="font-bold text-ds-brand-navy">Nominate raters</h4>
                  </div>
                  <Select value={assignCycleId} onChange={(e) => setAssignCycleId(e.target.value)}>
                    <option value="">Select cycle…</option>
                    {cycles.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.status})
                      </option>
                    ))}
                  </Select>
                  <div>
                    <p className="mb-1 text-xs text-ds-neutral-500">Subject (person being rated)</p>
                    <EmployeePicker employees={employees} value={subjectId} onChange={setSubjectId} />
                  </div>
                  <div>
                    <p className="mb-1 text-xs text-ds-neutral-500">Rater (login user)</p>
                    {raterUserId ? (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-ds-brand-navy/20 bg-ds-brand-navy/5 px-3 py-2">
                        <span className="truncate text-sm font-semibold text-ds-brand-navy">
                          {users.find((u) => u.id === raterUserId)?.name ||
                            users.find((u) => u.id === raterUserId)?.email ||
                            raterUserId}
                        </span>
                        <Button type="button" size="sm" variant="outline" onClick={() => setRaterUserId('')}>
                          Change
                        </Button>
                      </div>
                    ) : (
                      <>
                        <div className="relative mb-2">
                          <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-ds-neutral-400" />
                          <Input
                            className="pl-9"
                            value={raterSearch}
                            onChange={(e) => setRaterSearch(e.target.value)}
                            placeholder="Search user…"
                          />
                        </div>
                        <div className="max-h-36 overflow-y-auto rounded-lg border border-ds-neutral-200">
                          {filteredRaters.map((u) => (
                            <button
                              key={u.id}
                              type="button"
                              className="block w-full border-b border-ds-neutral-100 px-3 py-2 text-left text-sm last:border-0 hover:bg-ds-neutral-50"
                              onClick={() => {
                                setRaterUserId(u.id)
                                setRaterSearch('')
                              }}
                            >
                              <span className="font-medium text-ds-brand-navy">{u.name || u.email}</span>
                              {u.name && u.email ? <span className="block text-xs text-ds-neutral-500">{u.email}</span> : null}
                            </button>
                          ))}
                          {filteredRaters.length === 0 && (
                            <p className="px-3 py-3 text-center text-xs text-ds-neutral-500">No users found</p>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                  <Select value={relationship} onChange={(e) => setRelationship(e.target.value)}>
                    <option value="PEER">Peer</option>
                    <option value="MANAGER">Manager</option>
                    <option value="DIRECT_REPORT">Direct report</option>
                    <option value="SELF">Self</option>
                    <option value="OTHER">Other</option>
                  </Select>
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    disabled={busy || !assignCycleId || !subjectId || !raterUserId}
                    onClick={() =>
                      run(async () => {
                        await api.feedback.add360Assignments(assignCycleId, {
                          subjectEmployeeId: subjectId,
                          raters: [{ userId: raterUserId, relationship }],
                        })
                        setRaterUserId('')
                        return 'Rater nominated.'
                      })
                    }
                  >
                    Add nomination
                  </Button>
                </div>

                <div className="space-y-3 p-4">
                  <div className="flex items-center gap-2">
                    <span className="flex size-7 items-center justify-center rounded-full bg-ds-brand-navy text-xs font-bold text-white">3</span>
                    <h4 className="font-bold text-ds-brand-navy">Open & track</h4>
                  </div>
                  <p className="text-sm text-ds-neutral-600">
                    Open a draft cycle to notify raters. Close it when enough responses are in, then view the summary.
                  </p>
                  <ul className="space-y-2 text-sm text-ds-neutral-600">
                    <li className="flex gap-2">
                      <Circle className="mt-0.5 size-3.5 shrink-0 text-ds-neutral-400" />
                      Draft = still setting up
                    </li>
                    <li className="flex gap-2">
                      <Circle className="mt-0.5 size-3.5 shrink-0 text-amber-500" />
                      Open = people can respond
                    </li>
                    <li className="flex gap-2">
                      <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-600" />
                      Closed = results locked for review
                    </li>
                  </ul>
                </div>
              </div>
            </SectionCard>
          )}

          {isManager && (
            <SectionCard title="Cycles" noPadding>
              <div className="space-y-2 p-4">
                <p className="text-sm text-ds-neutral-600">Open, close and review summaries for each 360 round.</p>
                {cycles.length === 0 && (
                  <EmptyState
                    icon={Users}
                    title="No 360 cycles yet"
                    steps={
                      isHr
                        ? ['Create a draft cycle in step 1.', 'Nominate at least one rater in step 2.', 'Click Open on the cycle below.']
                        : ['HR creates and opens the cycle.', 'You will see summaries for your team here.']
                    }
                  />
                )}
                {cycles.map((c) => (
                  <div
                    key={c.id}
                    className="flex flex-wrap items-center gap-3 rounded-xl border border-ds-neutral-200 bg-white px-4 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-ds-brand-navy">{c.name}</p>
                      <p className="text-xs text-ds-neutral-500">
                        <StatusBadge status={c.status} />
                        <span className="ml-2">
                          {c.assignmentCount || 0} assignments
                          {c.dueAt ? ` · due ${new Date(c.dueAt).toLocaleDateString()}` : ''}
                        </span>
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          run(async () => {
                            const res = await api.feedback.cycle360Summary(c.id)
                            setSummary(res?.data || res)
                            return 'Summary loaded.'
                          })
                        }
                      >
                        Summary
                      </Button>
                      {isHr && c.status === 'DRAFT' && (
                        <Button
                          type="button"
                          size="sm"
                          variant="default"
                          disabled={busy}
                          onClick={() =>
                            run(async () => {
                              await api.feedback.open360Cycle(c.id)
                              return 'Cycle opened — raters notified.'
                            })
                          }
                        >
                          Open
                        </Button>
                      )}
                      {isHr && c.status === 'OPEN' && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            run(async () => {
                              await api.feedback.close360Cycle(c.id)
                              return 'Cycle closed.'
                            })
                          }
                        >
                          Close
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </SectionCard>
          )}

          {summary && (
            <SectionCard title={`Summary · ${summary.cycle?.name || ''}`}>
              <div className="space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-ds-neutral-600">
                    {summary.totals?.submitted}/{summary.totals?.assignments} submitted · {summary.totals?.subjects} subjects
                  </p>
                  <Button type="button" size="sm" variant="outline" onClick={() => setSummary(null)}>
                    Hide
                  </Button>
                </div>
                {summary.subjects?.map((s: any) => (
                  <div key={s.employeeId} className="rounded-xl border border-ds-neutral-200 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-bold text-ds-brand-navy">{s.name}</p>
                      {s.avgRating != null && (
                        <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-800">
                          avg {s.avgRating}/5
                        </span>
                      )}
                      <span className="text-xs text-ds-neutral-500">
                        {s.submitted}/{s.total} responses · {s.pending} pending
                      </span>
                    </div>
                    {s.responses?.map((r: any, i: number) => (
                      <div key={i} className="mt-3 border-t border-ds-neutral-100 pt-3 text-sm text-ds-neutral-700">
                        <p className="font-semibold">
                          {r.relationship} · {r.overallRating}/5
                        </p>
                        <p className="mt-1">{r.strengths}</p>
                        {r.improvements && <p className="mt-1 text-ds-neutral-500">Improve: {r.improvements}</p>}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </SectionCard>
          )}
        </div>
      )}
    </div>
  )
}
