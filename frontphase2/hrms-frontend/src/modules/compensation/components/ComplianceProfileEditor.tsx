'use client'

import { hrmsConfirm } from '@/shared/HrmsDialogHost'
import * as React from 'react'
import { Button, FormField, FormFieldInput, Input, Select, SectionCard, Pagination } from '@hryantra/ui'
import { useClientPagination } from '@/shared/useClientPagination'
import { Plus, Trash2, Save, HelpCircle, ArrowLeft, Pencil, Globe2 } from 'lucide-react'
import { api } from '@/shared/api'
import { HrmsCurrencyPicker } from '@/shared/HrmsCurrencyPicker'
import { HrmsCountryPicker } from '@/shared/HrmsCountryPicker'

const SECTION_OPTIONS = [
  { value: 'EARNING', label: 'Earning', hint: 'Adds to employee salary' },
  { value: 'DEDUCTION', label: 'Deduction', hint: 'Taken from employee pay' },
  { value: 'EMPLOYER_CONTRIBUTION', label: 'Employer cost', hint: 'Company pays (employer contribution)' },
]

const CALC_OPTIONS = [
  { value: 'PERCENT_OF_ANCHOR', label: '% of Gross Salary', hint: 'Percentage of the gross salary amount HR enters' },
  { value: 'PERCENT_OF_COMPONENT', label: '% of another line', hint: 'Percentage of a component you pick in "Based on"' },
  { value: 'PERCENT_OF_GROSS', label: '% of gross salary', hint: 'Percentage of total earnings' },
  { value: 'FIXED', label: 'Fixed monthly amount', hint: 'Same amount every month (not %)' },
  { value: 'BALANCE_OF_GROSS', label: 'Remaining balance', hint: 'Fills leftover amount (e.g. special allowance)' },
]

const ANCHOR_OPTIONS = [
  { value: 'ANNUAL_CTC', label: 'Annual Gross Salary' },
  { value: 'MONTHLY_CTC', label: 'Monthly Gross Salary' },
  { value: 'MONTHLY_GROSS', label: 'Monthly gross salary' },
]

const BASE_REF_OPTIONS = [
  { value: 'ANCHOR', label: 'Gross salary (main number)' },
  { value: 'GROSS', label: 'Gross salary (all earnings)' },
]

type ComponentRule = {
  code: string
  name: string
  section: string
  calcType: string
  value: number
  baseRef?: string
  cap?: number
  order: number
}

type FormState = {
  name: string
  country: string
  region: string
  city: string
  locality: string
  currencyCode: string
  anchorType: string
  isDefault: boolean
  components: ComponentRule[]
}

type ViewMode = 'list' | 'edit' | 'create'

type PackRow = {
  code: string
  name: string
  currency: string
  currencySymbol?: string
  structureHint?: string
  documents?: any[]
  statutoryNotes?: string[]
  params?: any
  features?: Record<string, string>
  defaultComponents?: ComponentRule[]
  builtin?: boolean
  source?: string
}

function valueHint(calcType: string) {
  if (calcType === 'FIXED') return 'Fixed Amount'
  if (calcType === 'BALANCE_OF_GROSS') return 'Usually 0'
  return 'Percent %'
}

function needsBaseRef(calcType: string) {
  return calcType === 'PERCENT_OF_COMPONENT' || calcType === 'PERCENT_OF_ANCHOR'
}

const COUNTRY_CODE_ALIASES: Record<string, string> = {
  in: 'IN',
  india: 'IN',
  ae: 'AE',
  uae: 'AE',
  'united arab emirates': 'AE',
  us: 'US',
  usa: 'US',
  'united states': 'US',
  'united states of america': 'US',
  sg: 'SG',
  singapore: 'SG',
  cm: 'CM',
  cameroon: 'CM',
  cameroun: 'CM',
  td: 'TD',
  chad: 'TD',
  tchad: 'TD',
  gb: 'GB',
  uk: 'GB',
  'united kingdom': 'GB',
}

function matchPack(packs: PackRow[], countryNameOrCode: string): PackRow | undefined {
  const n = String(countryNameOrCode || '').trim().toLowerCase()
  if (!n) return undefined
  const alias = COUNTRY_CODE_ALIASES[n]
  return (
    (alias ? packs.find((p) => p.code.toUpperCase() === alias) : undefined) ||
    packs.find((p) => p.code.toLowerCase() === n) ||
    packs.find((p) => p.name.toLowerCase() === n) ||
    packs.find((p) => p.name.toLowerCase().length >= 4 && (n.includes(p.name.toLowerCase()) || p.name.toLowerCase().includes(n))) ||
    undefined
  )
}

function formFromPack(pack: PackRow): FormState {
  const components = Array.isArray(pack.defaultComponents)
    ? (JSON.parse(JSON.stringify(pack.defaultComponents)) as ComponentRule[])
    : []
  return {
    name: `${pack.name} — Standard Monthly`,
    country: pack.name,
    region: '',
    city: '',
    locality: '',
    currencyCode: pack.currency || 'INR',
    anchorType: 'ANNUAL_CTC',
    isDefault: false,
    components,
  }
}

function formFromProfile(p: any): FormState {
  return {
    name: p.name || '',
    country: p.country || 'India',
    region: p.region || '',
    city: p.city || '',
    locality: p.locality || '',
    currencyCode: p.currencyCode || 'INR',
    anchorType: p.anchorType || 'ANNUAL_CTC',
    isDefault: Boolean(p.isDefault),
    components: Array.isArray(p.components) ? p.components : [],
  }
}

function supportedFeatures(pack?: PackRow): string[] {
  if (!pack?.features) return []
  return Object.entries(pack.features)
    .filter(([, v]) => v === 'SUPPORTED' || v === 'ADAPTED')
    .map(([k, v]) => `${k}${v === 'ADAPTED' ? ' (adapted)' : ''}`)
}

/** Offline fallback so Create structure still works if country-packs API is down */
const FALLBACK_PACKS: PackRow[] = [
  {
    code: 'IN',
    name: 'India',
    currency: 'INR',
    currencySymbol: '₹',
    structureHint: 'CTC with Basic / HRA / Special + PF / ESI / TDS',
    builtin: true,
    params: { basicPercentOfGross: 0.4, workingDaysPerMonth: 26, otMultiplierDefault: 2, taxEngine: 'IN_TDS', socialEngine: 'IN_PF_ESIC' },
    features: { pf: 'SUPPORTED', esic: 'SUPPORTED', incomeTax: 'SUPPORTED' },
    documents: [{ code: 'PAN', label: 'PAN', severity: 'BLOCKER' }],
    defaultComponents: [
      { code: 'BASIC', name: 'Basic Salary', section: 'EARNING', calcType: 'PERCENT_OF_ANCHOR', value: 40, baseRef: 'ANCHOR', order: 1 },
      { code: 'HRA', name: 'House Rent Allowance', section: 'EARNING', calcType: 'PERCENT_OF_COMPONENT', value: 40, baseRef: 'BASIC', order: 2 },
      { code: 'CONVEYANCE', name: 'Conveyance', section: 'EARNING', calcType: 'FIXED', value: 1600, order: 3 },
      { code: 'SPECIAL', name: 'Special Allowance', section: 'EARNING', calcType: 'BALANCE_OF_GROSS', value: 0, order: 4 },
      { code: 'PF_EE', name: 'Employee PF', section: 'DEDUCTION', calcType: 'PERCENT_OF_COMPONENT', value: 12, baseRef: 'BASIC', order: 5 },
      { code: 'PF_ER', name: 'Employer PF', section: 'EMPLOYER_CONTRIBUTION', calcType: 'PERCENT_OF_COMPONENT', value: 12, baseRef: 'BASIC', order: 6 },
      { code: 'TDS', name: 'TDS (estimated)', section: 'DEDUCTION', calcType: 'PERCENT_OF_GROSS', value: 10, order: 7 },
    ],
  },
  {
    code: 'AE',
    name: 'UAE',
    currency: 'AED',
    currencySymbol: 'AED',
    structureHint: 'Basic + Housing + Transport; GPSSA',
    builtin: true,
    params: { basicPercentOfGross: 0.6, workingDaysPerMonth: 30, otMultiplierDefault: 1.5, taxEngine: 'NONE', socialEngine: 'AE_GPSSA' },
    features: { socialSecurity: 'ADAPTED', endOfService: 'SUPPORTED' },
    documents: [{ code: 'EMIRATES_ID', label: 'Emirates ID', severity: 'BLOCKER' }],
    defaultComponents: [
      { code: 'BASIC', name: 'Basic Salary', section: 'EARNING', calcType: 'PERCENT_OF_ANCHOR', value: 60, baseRef: 'ANCHOR', order: 1 },
      { code: 'HOUSING', name: 'Housing Allowance', section: 'EARNING', calcType: 'PERCENT_OF_COMPONENT', value: 25, baseRef: 'BASIC', order: 2 },
      { code: 'TRANSPORT', name: 'Transport Allowance', section: 'EARNING', calcType: 'FIXED', value: 500, order: 3 },
      { code: 'SPECIAL', name: 'Other Allowance', section: 'EARNING', calcType: 'BALANCE_OF_GROSS', value: 0, order: 4 },
      { code: 'GPSSA_EE', name: 'GPSSA Employee', section: 'DEDUCTION', calcType: 'PERCENT_OF_COMPONENT', value: 5, baseRef: 'BASIC', order: 5 },
      { code: 'GPSSA_ER', name: 'GPSSA Employer', section: 'EMPLOYER_CONTRIBUTION', calcType: 'PERCENT_OF_COMPONENT', value: 12.5, baseRef: 'BASIC', order: 6 },
    ],
  },
  {
    code: 'US',
    name: 'USA',
    currency: 'USD',
    currencySymbol: '$',
    structureHint: 'Base + variable; federal/state withholding',
    builtin: true,
    params: { basicPercentOfGross: 0.85, workingDaysPerMonth: 22, otMultiplierDefault: 1.5, taxEngine: 'US_WITHHOLDING', socialEngine: 'US_FICA' },
    features: { incomeTax: 'SUPPORTED', socialSecurity: 'SUPPORTED' },
    documents: [{ code: 'SSN', label: 'SSN', severity: 'BLOCKER' }],
    defaultComponents: [
      { code: 'BASE', name: 'Base Salary', section: 'EARNING', calcType: 'PERCENT_OF_ANCHOR', value: 85, baseRef: 'ANCHOR', order: 1 },
      { code: 'BONUS', name: 'Variable Pay', section: 'EARNING', calcType: 'PERCENT_OF_ANCHOR', value: 15, baseRef: 'ANCHOR', order: 2 },
      { code: 'FED_TAX', name: 'Federal Tax (est.)', section: 'DEDUCTION', calcType: 'PERCENT_OF_GROSS', value: 12, order: 3 },
      { code: 'STATE_TAX', name: 'State Tax (est.)', section: 'DEDUCTION', calcType: 'PERCENT_OF_GROSS', value: 5, order: 4 },
    ],
  },
  {
    code: 'SG',
    name: 'Singapore',
    currency: 'SGD',
    currencySymbol: 'S$',
    structureHint: 'Basic + allowance + CPF',
    builtin: true,
    params: { basicPercentOfGross: 0.7, workingDaysPerMonth: 22, otMultiplierDefault: 1.5, taxEngine: 'SG_IRAS', socialEngine: 'SG_CPF' },
    features: { cpf: 'SUPPORTED', incomeTax: 'ADAPTED' },
    documents: [{ code: 'NRIC', label: 'NRIC', severity: 'BLOCKER' }],
    defaultComponents: [
      { code: 'BASIC', name: 'Basic Salary', section: 'EARNING', calcType: 'PERCENT_OF_ANCHOR', value: 70, baseRef: 'ANCHOR', order: 1 },
      { code: 'ALLOWANCE', name: 'Fixed Allowance', section: 'EARNING', calcType: 'PERCENT_OF_ANCHOR', value: 20, baseRef: 'ANCHOR', order: 2 },
      { code: 'CPF_EE', name: 'CPF Employee', section: 'DEDUCTION', calcType: 'PERCENT_OF_GROSS', value: 20, order: 4 },
      { code: 'CPF_ER', name: 'CPF Employer', section: 'EMPLOYER_CONTRIBUTION', calcType: 'PERCENT_OF_GROSS', value: 17, order: 5 },
    ],
  },
]

export function ComplianceProfileEditor() {
  const [profiles, setProfiles] = React.useState<any[]>([])
  const [packs, setPacks] = React.useState<PackRow[]>([])
  const [countryFilter, setCountryFilter] = React.useState<string>('ALL')
  const [mode, setMode] = React.useState<ViewMode>('list')
  const [selectedId, setSelectedId] = React.useState('')
  const [form, setForm] = React.useState<FormState | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [message, setMessage] = React.useState('')
  const [loading, setLoading] = React.useState(true)

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const [profRes, packRes] = await Promise.all([
        api.compensation.listProfiles(),
        api.payroll.listCountryPacks().catch(() => ({ data: [] })),
      ])
      setProfiles(Array.isArray(profRes?.data) ? profRes.data : [])
      const apiPacks = Array.isArray(packRes?.data) ? packRes.data : []
      setPacks(apiPacks.length ? apiPacks : FALLBACK_PACKS)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    load().catch(() => undefined)
  }, [load])

  const filtered = React.useMemo(() => {
    if (countryFilter === 'ALL') return profiles
    const pack = packs.find((p) => p.code === countryFilter)
    if (!pack) return profiles
    return profiles.filter((p) => matchPack(packs, p.country)?.code === pack.code)
  }, [profiles, countryFilter, packs])

  const { pageItems: pagedProfiles, paginationProps: profilesPagination } =
    useClientPagination(filtered)

  const activePack = form ? matchPack(packs, form.country) : undefined

  const countsByCountry = React.useMemo(() => {
    const map: Record<string, number> = { ALL: profiles.length }
    for (const p of packs) map[p.code] = 0
    for (const row of profiles) {
      const code = matchPack(packs, row.country)?.code
      if (code) map[code] = (map[code] || 0) + 1
    }
    return map
  }, [profiles, packs])

  const applyCountryPack = (code: string, keepName = false) => {
    const pack = packs.find((p) => p.code === code)
    if (!pack) return
    setForm((prev) => {
      const next = formFromPack(pack)
      if (keepName && prev?.name) next.name = prev.name
      return next
    })
    setMessage(
      `Loaded ${pack.defaultComponents?.length || 0} components + params from ${pack.code} pack. Edit lines if needed, then save.`
    )
  }

  const openCreate = () => {
    const seed =
      (countryFilter !== 'ALL' && packs.find((p) => p.code === countryFilter)) ||
      packs.find((p) => p.code === 'IN') ||
      packs[0]
    if (!seed) {
      setMessage('No country packs loaded — open Setup → Countries')
      return
    }
    setSelectedId('')
    setForm(formFromPack(seed))
    setMessage(`Components auto-filled from ${seed.code} pack (${seed.defaultComponents?.length || 0} lines).`)
    setMode('create')
  }

  const openEdit = (p: any) => {
    setSelectedId(p.id)
    setForm(formFromProfile(p))
    setMessage('')
    setMode('edit')
  }

  const backToList = () => {
    setMode('list')
    setSelectedId('')
    setForm(null)
    setMessage('')
    load().catch(() => undefined)
  }

  const updateComponent = (index: number, key: string, value: any) => {
    setForm((prev) => {
      if (!prev) return prev
      return {
        ...prev,
        components: prev.components.map((c, i) => (i === index ? { ...c, [key]: value } : c)),
      }
    })
  }

  const addComponent = () => {
    setForm((prev) => {
      if (!prev) return prev
      return {
        ...prev,
        components: [
          ...prev.components,
          {
            code: `COMP_${prev.components.length + 1}`,
            name: 'New Component',
            section: 'EARNING',
            calcType: 'PERCENT_OF_ANCHOR',
            value: 0,
            baseRef: 'ANCHOR',
            order: prev.components.length + 1,
          },
        ],
      }
    })
  }

  const removeComponent = (index: number) => {
    setForm((prev) => {
      if (!prev) return prev
      return {
        ...prev,
        components: prev.components.filter((_, i) => i !== index),
      }
    })
  }

  const reloadPackDefaults = async () => {
    if (!activePack) return
    if (
      form?.components?.length &&
      !await hrmsConfirm(`Replace current ${form.components.length} lines with ${activePack.code} pack defaults?`)
    ) {
      return
    }
    applyCountryPack(activePack.code, true)
  }

  const handleSave = async () => {
    if (!form?.name.trim()) {
      setMessage('Name is required')
      return
    }
    setSaving(true)
    setMessage('')
    try {
      if (mode === 'edit' && selectedId) {
        await api.compensation.updateProfile(selectedId, form)
        setMessage('Structure saved')
      } else {
        const res = await api.compensation.createProfile(form)
        setSelectedId(res?.data?.id || '')
        setMode('edit')
        setMessage('Structure created')
      }
      await load()
    } catch (e: any) {
      setMessage(e.message || 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!selectedId || !form) return
    if (!await hrmsConfirm(`Delete salary structure "${form.name}"?`)) return
    setSaving(true)
    setMessage('')
    try {
      await api.compensation.deleteProfile(selectedId)
      setMessage('Structure deleted')
      backToList()
    } catch (e: any) {
      setMessage(e.message || 'Delete failed')
      setSaving(false)
    }
  }

  const componentCodes = form?.components.map((c) => c.code).filter(Boolean) || []

  // ── LIST ────────────────────────────────────────────────────────────
  if (mode === 'list') {
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
          <p className="font-bold text-slate-900">Salary structures by country pack</p>
          <p className="mt-1 text-xs text-slate-500 leading-relaxed">
            Filter by country → Create structure. Components and pack params load automatically from that country.
            Add new countries under <strong>Setup → Countries</strong>.
          </p>
        </div>

        {message && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 text-amber-900 text-sm p-3">{message}</div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            <FilterChip
              active={countryFilter === 'ALL'}
              label={`All (${countsByCountry.ALL || 0})`}
              onClick={() => setCountryFilter('ALL')}
            />
            {packs.map((c) => (
              <FilterChip
                key={c.code}
                active={countryFilter === c.code}
                label={`${c.code} · ${c.name} (${countsByCountry[c.code] || 0})`}
                onClick={() => setCountryFilter(c.code)}
              />
            ))}
          </div>
          <Button size="sm" onClick={openCreate}>
            <Plus className="size-3.5" />
            Create structure
          </Button>
        </div>

        {countryFilter !== 'ALL' && (() => {
          const pack = packs.find((c) => c.code === countryFilter)
          return pack ? <ComplianceBanner pack={pack} /> : null
        })()}

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Structure</th>
                <th className="px-3 py-3">Country</th>
                <th className="px-3 py-3">Currency</th>
                <th className="px-3 py-3">Components</th>
                <th className="px-3 py-3">Compliance</th>
                <th className="px-3 py-3">Default</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Loading structures…
                  </td>
                </tr>
              )}
              {!loading && filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    No structures for this country yet.{' '}
                    <button type="button" className="font-semibold text-indigo-700 underline" onClick={openCreate}>
                      Create one (auto-fills pack components)
                    </button>
                  </td>
                </tr>
              )}
              {!loading &&
                pagedProfiles.map((p) => {
                  const pack = matchPack(packs, p.country)
                  const feats = supportedFeatures(pack).slice(0, 4)
                  return (
                    <tr key={p.id} className="border-t border-slate-100 hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">{p.name}</p>
                        <p className="text-[11px] text-slate-400">
                          {[p.region, p.city].filter(Boolean).join(' · ') || 'Company-wide'}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          {pack?.code || '—'}
                        </span>{' '}
                        <span className="text-slate-700">{pack?.name || p.country}</span>
                      </td>
                      <td className="px-3 py-3 font-mono text-slate-700">{p.currencyCode}</td>
                      <td className="px-3 py-3">{(p.components || []).length} lines</td>
                      <td className="px-3 py-3 text-slate-500 max-w-[14rem]">
                        {feats.length ? (
                          <span className="line-clamp-2">{feats.join(' · ')}</span>
                        ) : (
                          <span className="text-slate-400">Pack {pack?.code || '—'}</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {p.isDefault ? <span className="font-semibold text-emerald-700">Yes</span> : '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button size="sm" variant="outline" onClick={() => openEdit(p)}>
                          <Pencil className="size-3.5" />
                          Edit
                        </Button>
                      </td>
                    </tr>
                  )
                })}
            </tbody>
          </table>
        </div>
        {!loading && filtered.length > 0 && (
          <Pagination {...profilesPagination} itemLabel="structures" />
        )}
      </div>
    )
  }

  if (!form) return null

  // ── CREATE / EDIT ───────────────────────────────────────────────────
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={backToList}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="size-3.5" />
          Back to structures list
        </button>
        <div className="flex flex-wrap gap-2">
          {mode === 'edit' && selectedId ? (
            <Button variant="outline" onClick={handleDelete} disabled={saving} className="text-rose-700 border-rose-200">
              <Trash2 className="size-4 mr-2" />
              Delete
            </Button>
          ) : null}
          <Button variant="outline" onClick={reloadPackDefaults} disabled={!activePack}>
            Reload pack defaults
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            <Save className="size-4 mr-2" />
            {saving ? 'Saving…' : mode === 'create' ? 'Create structure' : 'Save changes'}
          </Button>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
        <p className="text-sm font-bold text-slate-900">
          {mode === 'create' ? 'Create salary structure' : 'Edit salary structure'}
        </p>
        <p className="mt-0.5 text-xs text-slate-500">
          Selecting a country pack loads its salary components and statutory params automatically. Extra rows are optional.
        </p>
      </div>

      {message && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 text-slate-800 text-sm p-3">{message}</div>
      )}

      {activePack && <ComplianceBanner pack={activePack} showParams />}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-2xl border border-slate-200 bg-white p-4">
        <FormField label="Structure name">
          <FormFieldInput>
            <Input value={form.name} onChange={(e) => setForm((p) => (p ? { ...p, name: e.target.value } : p))} />
          </FormFieldInput>
        </FormField>
        <FormField label="Country">
          <HrmsCountryPicker
            value={form.country || activePack?.name || ''}
            onChange={(countryName, option) => {
              const pack = option
                ? packs.find((p) => p.code === option.code || p.name.toLowerCase() === option.name.toLowerCase())
                : undefined
              if (pack && mode === 'create') {
                applyCountryPack(pack.code)
                return
              }
              setForm((prev) =>
                prev
                  ? {
                      ...prev,
                      country: countryName,
                      currencyCode: option?.currency || pack?.currency || prev.currencyCode,
                    }
                  : prev
              )
              if (pack) {
                setMessage(`Country set to ${pack.code}. Use “Reload pack defaults” to replace component lines.`)
              }
            }}
          />
        </FormField>
        <FormField label="Region / state">
          <FormFieldInput>
            <Input
              value={form.region}
              onChange={(e) => setForm((p) => (p ? { ...p, region: e.target.value } : p))}
              placeholder="Optional e.g. Maharashtra"
            />
          </FormFieldInput>
        </FormField>
        <FormField label="City">
          <FormFieldInput>
            <Input
              value={form.city}
              onChange={(e) => setForm((p) => (p ? { ...p, city: e.target.value } : p))}
              placeholder="Optional"
            />
          </FormFieldInput>
        </FormField>
        <FormField label="Currency">
          <HrmsCurrencyPicker
            value={form.currencyCode}
            onChange={(currencyCode) => setForm((p) => (p ? { ...p, currencyCode } : p))}
          />
        </FormField>
        <FormField label="What HR enters at onboarding">
          <Select
            value={form.anchorType}
            onChange={(e) => setForm((p) => (p ? { ...p, anchorType: e.target.value } : p))}
          >
            {ANCHOR_OPTIONS.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </Select>
        </FormField>
        <label className="flex items-center gap-2 text-ds-body-sm md:col-span-2">
          <input
            type="checkbox"
            checked={form.isDefault}
            onChange={(e) => setForm((p) => (p ? { ...p, isDefault: e.target.checked } : p))}
          />
          Default structure for {activePack?.name || form.country}
        </label>
      </div>

      <SectionCard title={`Salary components (${form.components.length} from pack)`} className="p-0" noPadding>
        <div className="px-4 py-3 border-b border-ds-neutral-100 bg-ds-neutral-50/80">
          <p className="text-ds-body-sm text-ds-neutral-600 leading-relaxed">
            These lines came from the <strong>{activePack?.code || '—'}</strong> pack. Adjust values or add extras — you do not start from a blank table.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-ds-body-sm border-collapse">
            <thead>
              <tr className="bg-ds-neutral-50 border-b border-ds-neutral-200 text-left">
                <th className="px-3 py-3 font-bold text-ds-neutral-600 text-[11px] uppercase tracking-wide w-10">#</th>
                <th className="px-3 py-3 font-bold text-ds-neutral-600 text-[11px] uppercase tracking-wide w-24">Code</th>
                <th className="px-3 py-3 font-bold text-ds-neutral-600 text-[11px] uppercase tracking-wide min-w-[140px]">
                  Component name
                </th>
                <th className="px-3 py-3 font-bold text-ds-neutral-600 text-[11px] uppercase tracking-wide min-w-[130px]">
                  Type
                </th>
                <th className="px-3 py-3 font-bold text-ds-neutral-600 text-[11px] uppercase tracking-wide min-w-[160px]">
                  How to calculate
                </th>
                <th className="px-3 py-3 font-bold text-ds-neutral-600 text-[11px] uppercase tracking-wide w-24">Amount</th>
                <th className="px-3 py-3 font-bold text-ds-neutral-600 text-[11px] uppercase tracking-wide min-w-[140px]">
                  Based on
                </th>
                <th className="px-3 py-3 w-12" aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {form.components.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-ds-neutral-500">
                    No components — pick a country pack above or click Reload pack defaults.
                  </td>
                </tr>
              ) : (
                form.components.map((comp, index) => (
                  <tr key={`${comp.code}-${index}`} className="border-b border-ds-neutral-100 hover:bg-ds-neutral-50/50 align-top">
                    <td className="px-3 py-3 text-ds-neutral-400 font-mono text-xs">{index + 1}</td>
                    <td className="px-3 py-3">
                      <Input
                        value={comp.code}
                        onChange={(e) => updateComponent(index, 'code', e.target.value.toUpperCase())}
                        className="text-xs font-mono"
                      />
                    </td>
                    <td className="px-3 py-3">
                      <Input value={comp.name} onChange={(e) => updateComponent(index, 'name', e.target.value)} />
                    </td>
                    <td className="px-3 py-3">
                      <Select
                        value={comp.section}
                        onChange={(e) => updateComponent(index, 'section', e.target.value)}
                        className="text-xs"
                      >
                        {SECTION_OPTIONS.map((s) => (
                          <option key={s.value} value={s.value}>
                            {s.label}
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td className="px-3 py-3">
                      <Select
                        value={comp.calcType}
                        onChange={(e) => updateComponent(index, 'calcType', e.target.value)}
                        className="text-xs"
                      >
                        {CALC_OPTIONS.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-1">
                        <Input
                          type="number"
                          step="0.01"
                          value={comp.value}
                          onChange={(e) => updateComponent(index, 'value', Number(e.target.value))}
                          className="w-20"
                        />
                        <span className="text-[10px] text-ds-neutral-400 whitespace-nowrap">{valueHint(comp.calcType)}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      {needsBaseRef(comp.calcType) || comp.calcType === 'PERCENT_OF_GROSS' ? (
                        <Select
                          value={comp.baseRef || 'ANCHOR'}
                          onChange={(e) => updateComponent(index, 'baseRef', e.target.value)}
                          className="text-xs"
                          disabled={comp.calcType === 'PERCENT_OF_ANCHOR'}
                        >
                          {comp.calcType === 'PERCENT_OF_ANCHOR' && (
                            <option value="ANCHOR">Gross salary (main number)</option>
                          )}
                          {comp.calcType === 'PERCENT_OF_GROSS' && (
                            <option value="GROSS">Gross salary (all earnings)</option>
                          )}
                          {comp.calcType === 'PERCENT_OF_COMPONENT' && (
                            <>
                              {BASE_REF_OPTIONS.map((o) => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ))}
                              {componentCodes
                                .filter((code) => code !== comp.code)
                                .map((code) => (
                                  <option key={code} value={code}>
                                    Line: {code}
                                  </option>
                                ))}
                            </>
                          )}
                        </Select>
                      ) : (
                        <span className="text-xs text-ds-neutral-400 px-1">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <button
                        type="button"
                        onClick={() => removeComponent(index)}
                        className="p-2 text-red-500 hover:bg-red-50 rounded-lg"
                        title="Remove row"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 border-t border-ds-neutral-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2 text-ds-caption text-ds-neutral-500 max-w-xl">
            <HelpCircle className="size-4 shrink-0 mt-0.5" />
            <span>
              Pack params: basic {(Number(activePack?.params?.basicPercentOfGross || 0) * 100).toFixed(0)}% of gross ·{' '}
              {activePack?.params?.workingDaysPerMonth || '—'} working days · OT ×{activePack?.params?.otMultiplierDefault || '—'} · tax{' '}
              {activePack?.params?.taxEngine || '—'}
            </span>
          </div>
          <Button variant="outline" size="sm" onClick={addComponent}>
            <Plus className="size-4 mr-1.5" /> Add extra component
          </Button>
        </div>
      </SectionCard>
    </div>
  )
}

function FilterChip({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
        active ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
      }`}
    >
      {label}
    </button>
  )
}

function ComplianceBanner({ pack, showParams }: { pack: PackRow; showParams?: boolean }) {
  const feats = supportedFeatures(pack).slice(0, 8)
  return (
    <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3 text-xs text-slate-700">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-bold text-slate-900">
            <Globe2 className="mr-1.5 inline size-3.5" />
            {pack.name} pack · {pack.currencySymbol || ''} {pack.currency}
            {!pack.builtin ? ` · ${pack.source === 'DOCUMENT' ? 'from document' : 'custom'}` : ''}
          </p>
          <p className="mt-1 text-slate-600">{pack.structureHint}</p>
        </div>
        <span className="rounded bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-white">{pack.code}</span>
      </div>
      {showParams && pack.params && (
        <div className="mt-2 grid gap-1 sm:grid-cols-2 md:grid-cols-4 text-[11px]">
          <span className="rounded border border-indigo-100 bg-white px-2 py-1">
            Basic {(Number(pack.params.basicPercentOfGross || 0) * 100).toFixed(0)}% gross
          </span>
          <span className="rounded border border-indigo-100 bg-white px-2 py-1">
            {pack.params.workingDaysPerMonth} days / mo
          </span>
          <span className="rounded border border-indigo-100 bg-white px-2 py-1">
            Tax {pack.params.taxEngine}
          </span>
          <span className="rounded border border-indigo-100 bg-white px-2 py-1">
            Social {pack.params.socialEngine}
          </span>
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {feats.map((f) => (
          <span key={f} className="rounded-full border border-indigo-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-indigo-800">
            {f}
          </span>
        ))}
      </div>
      {Array.isArray(pack.documents) && pack.documents.length > 0 && (
        <p className="mt-2 text-[11px] text-slate-500">
          Docs: {pack.documents.map((d: any) => `${d.label}${d.severity === 'BLOCKER' ? '*' : ''}`).join(' · ')}
        </p>
      )}
      <p className="mt-1 text-[11px] font-semibold text-indigo-900">
        {(pack.defaultComponents || []).length} default salary components ready to apply
      </p>
    </div>
  )
}
