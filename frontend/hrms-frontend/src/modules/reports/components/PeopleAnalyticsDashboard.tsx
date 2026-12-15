'use client'

import * as React from 'react'
import { Button, MetricStatCard, SectionCard, Select, StatusBadge } from '@hryantra/ui'
import { api } from '@/shared/api'
import {
  Users,
  TrendingDown,
  IndianRupee,
  PieChart,
  RefreshCw,
  UserMinus,
  Building2,
} from 'lucide-react'
import { DonutChart, DualBarCompare, HorizontalBars, TrendAreaChart } from './SimpleCharts'

type Dash = 'attrition' | 'headcount' | 'cost' | 'diversity'

function inr(n: number) {
  return `₹${Math.round(n).toLocaleString('en-IN')}`
}

export function PeopleAnalyticsDashboard() {
  const [data, setData] = React.useState<any>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [department, setDepartment] = React.useState('All')
  const [months, setMonths] = React.useState('12')
  const [dash, setDash] = React.useState<Dash>('attrition')

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await api.analytics.people({
        department: department === 'All' ? undefined : department,
        months: Number(months),
      })
      if (!res?.success) throw new Error(res?.message || 'Could not load analytics')
      setData(res.data)
      if (res.data?.filters?.department) setDepartment(res.data.filters.department)
    } catch (err: any) {
      setError(err?.message || 'Failed to load people analytics')
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [department, months])

  React.useEffect(() => {
    load()
  }, [load])

  const departments: string[] = data?.filters?.departments || ['All']

  const tabs: { key: Dash; label: string; icon: any }[] = [
    { key: 'attrition', label: 'Attrition', icon: TrendingDown },
    { key: 'headcount', label: 'Headcount', icon: Users },
    { key: 'cost', label: 'Cost', icon: IndianRupee },
    { key: 'diversity', label: 'Diversity', icon: PieChart },
  ]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-ds-neutral-200 bg-white p-3">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ds-neutral-500">Department</p>
          <Select value={department} onChange={(e) => setDepartment(e.target.value)}>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ds-neutral-500">Trend window</p>
          <Select value={months} onChange={(e) => setMonths(e.target.value)}>
            <option value="6">Last 6 months</option>
            <option value="12">Last 12 months</option>
            <option value="18">Last 18 months</option>
            <option value="24">Last 24 months</option>
          </Select>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={load} disabled={loading}>
          <RefreshCw className={`mr-1.5 size-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
        <p className="ml-auto text-xs text-ds-neutral-500">
          Uses live employee, separation & compensation data
        </p>
      </div>

      <div
        role="tablist"
        aria-label="People analytics dashboards"
        className="flex flex-wrap gap-2 rounded-xl border border-ds-neutral-200 bg-white p-1.5"
      >
        {tabs.map((t) => {
          const active = dash === t.key
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setDash(t.key)}
              className={`inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-semibold transition sm:flex-none ${
                active ? 'bg-ds-brand-navy text-white shadow-sm' : 'text-ds-neutral-600 hover:bg-ds-neutral-50'
              }`}
            >
              <t.icon className="size-4" />
              {t.label}
            </button>
          )
        })}
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {loading && !data && <p className="py-10 text-center text-sm text-ds-neutral-500">Loading analytics…</p>}

      {data && dash === 'attrition' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MetricStatCard label="Attrition rate" value={`${data.attrition.ratePercent}%`} icon={TrendingDown} tone="rose" subtitle={`${months} mo window`} />
            <MetricStatCard label="Exits" value={data.attrition.exits} icon={UserMinus} tone="amber" subtitle="In selected range" />
            <MetricStatCard label="Joins" value={data.attrition.joins} icon={Users} tone="mint" subtitle="New joiners" />
            <MetricStatCard label="Avg opening HC" value={data.attrition.avgOpeningHeadcount} icon={Building2} tone="blue" subtitle="For rate calc" />
          </div>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <SectionCard title="Attrition rate trend">
              <TrendAreaChart
                color="#e11d48"
                points={(data.attrition.trend || []).map((t: any) => ({
                  label: t.label,
                  value: t.rate,
                  secondary: t.exits,
                }))}
                formatValue={(v) => `${v}%`}
                secondaryLabel="exits"
              />
            </SectionCard>
            <SectionCard title="Exits by department">
              <HorizontalBars items={data.attrition.byDepartment || []} />
            </SectionCard>
            <SectionCard title="Exit reasons / types">
              <HorizontalBars items={data.attrition.byReason || []} />
            </SectionCard>
            <SectionCard title="Recent exits" noPadding>
              <div className="divide-y divide-slate-100">
                {(data.attrition.recentExits || []).length === 0 && (
                  <p className="px-4 py-8 text-center text-xs text-slate-400">No exits in this window</p>
                )}
                {(data.attrition.recentExits || []).map((e: any) => (
                  <div key={e.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-900">{e.name}</p>
                      <p className="text-xs text-slate-500">
                        {e.department} · {e.date ? new Date(e.date).toLocaleDateString('en-GB') : '—'}
                      </p>
                    </div>
                    <StatusBadge status={e.exitType} />
                  </div>
                ))}
              </div>
            </SectionCard>
          </div>
        </div>
      )}

      {data && dash === 'headcount' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MetricStatCard label="Active headcount" value={data.headcount.active} icon={Users} tone="blue" />
            <MetricStatCard label="On leave" value={data.headcount.onLeave} icon={Users} tone="amber" />
            <MetricStatCard label="Inactive / exited" value={data.headcount.inactive} icon={UserMinus} tone="rose" />
            <MetricStatCard
              label="Depts tracked"
              value={(data.headcount.byDepartment || []).length}
              icon={Building2}
              tone="mint"
            />
          </div>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <SectionCard title="Headcount trend">
              <TrendAreaChart
                color="#4f46e5"
                points={(data.headcount.trend || []).map((t: any) => ({
                  label: t.label,
                  value: t.headcount,
                  secondary: t.joins,
                }))}
                secondaryLabel="joins"
              />
            </SectionCard>
            <SectionCard title="Budget vs actual by department">
              <DualBarCompare
                rows={(data.headcount.byDepartment || []).map((r: any) => ({
                  label: r.department,
                  actual: r.actual,
                  approved: r.approved,
                }))}
              />
            </SectionCard>
          </div>
        </div>
      )}

      {data && dash === 'cost' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MetricStatCard label="Annual CTC" value={inr(data.cost.totalAnnualCtc)} icon={IndianRupee} tone="blue" />
            <MetricStatCard label="Monthly burn" value={inr(data.cost.monthlyBurn)} icon={IndianRupee} tone="amber" />
            <MetricStatCard label="Avg CTC" value={inr(data.cost.avgCtc)} icon={Users} tone="mint" />
            <MetricStatCard
              label="Budget use"
              value={data.cost.budgetUtilizationPercent != null ? `${data.cost.budgetUtilizationPercent}%` : '—'}
              icon={Building2}
              tone="rose"
              subtitle={data.cost.budgetedCtcCap ? inr(data.cost.budgetedCtcCap) : 'No cap set'}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <SectionCard title="Payroll cost trend">
              <TrendAreaChart
                color="#d97706"
                points={(data.cost.trend || []).map((t: any) => ({
                  label: t.label,
                  value: t.monthlyBurn,
                }))}
                formatValue={(v) => inr(v)}
              />
            </SectionCard>
            <SectionCard title="Cost by department">
              <HorizontalBars
                items={(data.cost.byDepartment || []).map((d: any) => ({
                  name: d.department,
                  value: d.annualCtc,
                }))}
                formatValue={inr}
              />
            </SectionCard>
          </div>
          <p className="text-xs text-ds-neutral-500">
            {data.cost.employeesWithCompensation} employees have compensation records; others use a ₹6L default for
            planning estimates.
          </p>
        </div>
      )}

      {data && dash === 'diversity' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MetricStatCard label="Female %" value={`${data.diversity.femalePercent}%`} icon={PieChart} tone="rose" />
            <MetricStatCard
              label="Gender known"
              value={`${data.diversity.genderKnownPercent}%`}
              icon={Users}
              tone="blue"
            />
            <MetricStatCard label="Active headcount" value={data.headcount.active} icon={Users} tone="mint" />
            <MetricStatCard label="Departments" value={Math.max(0, departments.length - 1)} icon={Building2} tone="amber" />
          </div>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <SectionCard title="Gender mix">
              <DonutChart items={data.diversity.gender || []} />
            </SectionCard>
            <SectionCard title="Age bands">
              <HorizontalBars items={data.diversity.ageBands || []} />
            </SectionCard>
            <SectionCard title="Tenure bands">
              <HorizontalBars items={data.diversity.tenureBands || []} />
            </SectionCard>
          </div>
        </div>
      )}

    </div>
  )
}
