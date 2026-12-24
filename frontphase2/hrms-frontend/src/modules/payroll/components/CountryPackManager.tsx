'use client'

import { hrmsConfirm } from '@/shared/HrmsDialogHost'
import * as React from 'react'
import { Button, Input, Select, Pagination } from '@hryantra/ui'
import { useClientPagination } from '@/shared/useClientPagination'
import { Plus, Trash2, Upload, Globe2, FileText, RefreshCw } from 'lucide-react'
import { api } from '@/shared/api'
import { HrmsCountryPicker } from '@/shared/HrmsCountryPicker'
import { HrmsCurrencyPicker } from '@/shared/HrmsCurrencyPicker'

const BASE_ENGINES = [
  { code: 'CM', label: 'Cameroon rule engine (CNPS / IRPP / CAC / CFC / RAV / TDL / FNE)' },
  { code: 'TD', label: 'Chad rule engine (CNPS Chad / FIR / IRPP / TA)' },
  { code: 'IN', label: 'India engine (TDS / PF / ESI)' },
  { code: 'AE', label: 'UAE engine (GPSSA / EOS)' },
  { code: 'US', label: 'USA engine (withholding / FICA)' },
  { code: 'SG', label: 'Singapore engine (CPF / IRAS)' },
]

export function CountryPackManager({ onChanged }: { onChanged?: () => void }) {
  const [packs, setPacks] = React.useState<any[]>([])
  const [loading, setLoading] = React.useState(true)
  const [msg, setMsg] = React.useState('')
  const [mode, setMode] = React.useState<'list' | 'manual' | 'upload'>('list')

  const [code, setCode] = React.useState('GB')
  const [name, setName] = React.useState('United Kingdom')
  const [currency, setCurrency] = React.useState('GBP')
  const [cloneFrom, setCloneFrom] = React.useState('IN')
  const [file, setFile] = React.useState<File | null>(null)
  const [saving, setSaving] = React.useState(false)

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.payroll.listCountryPacks()
      setPacks(Array.isArray(res?.data) ? res.data : [])
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    load().catch(() => undefined)
  }, [load])

  const { pageItems: pagedPacks, paginationProps: packsPagination } = useClientPagination(packs)

  const resetForm = () => {
    setCode('GB')
    setName('United Kingdom')
    setCurrency('GBP')
    setCloneFrom('IN')
    setFile(null)
  }

  const createManual = async () => {
    setSaving(true)
    setMsg('')
    try {
      await api.payroll.createCountryPack({
        code,
        name,
        currency,
        cloneFrom,
        baseEngine: cloneFrom,
        structureHint: `${name} salary structure (cloned from ${cloneFrom} defaults)`,
      })
      setMsg(`Country ${code} created — salary components copied from ${cloneFrom}. Create a structure under Salary structures.`)
      resetForm()
      setMode('list')
      await load()
      onChanged?.()
    } catch (e: any) {
      setMsg(e.message || 'Create failed')
    } finally {
      setSaving(false)
    }
  }

  const createFromDoc = async () => {
    if (!file) {
      setMsg('Choose a PDF / Word / text policy document')
      return
    }
    setSaving(true)
    setMsg('')
    try {
      const form = new FormData()
      form.append('file', file)
      form.append('code', code)
      form.append('name', name)
      form.append('currency', currency)
      form.append('cloneFrom', cloneFrom)
      form.append('baseEngine', cloneFrom)
      await api.payroll.createCountryPackFromDocument(form)
      setMsg(`Country ${code} created from ${file.name}. Default components cloned from ${cloneFrom}.`)
      resetForm()
      setMode('list')
      await load()
      onChanged?.()
    } catch (e: any) {
      setMsg(e.message || 'Upload failed')
    } finally {
      setSaving(false)
    }
  }

  const remove = async (pack: any) => {
    const packCode = pack.code
    const key = pack.id || pack.code
    if (!await hrmsConfirm(`Delete country pack ${packCode}?`)) return
    try {
      await api.payroll.deleteCountryPack(key)
      setMsg(`Deleted ${packCode}`)
      await load()
      onChanged?.()
    } catch (e: any) {
      setMsg(e.message || 'Delete failed')
    }
  }

  if (mode === 'manual' || mode === 'upload') {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => { setMode('list'); setMsg('') }}
          className="text-xs font-semibold text-slate-600 hover:text-slate-900"
        >
          ← Back to country list
        </button>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 max-w-xl">
          <h3 className="text-sm font-bold text-slate-900">
            {mode === 'manual' ? 'Add country (manual)' : 'Add country from document'}
          </h3>
          <p className="text-xs text-slate-500">
            Built-in packs stay as-is. New countries get default salary components from a base engine, then you edit them in Salary structures.
          </p>
          <label className="block text-xs font-semibold text-slate-600">
            Country
            <div className="mt-1">
              <HrmsCountryPicker
                value={name || code}
                onChange={(countryName, option) => {
                  setName(countryName)
                  if (option) {
                    setCode(option.code)
                    setCurrency(option.currency)
                  }
                }}
              />
            </div>
          </label>
          <label className="block text-xs font-semibold text-slate-600">
            Country code
            <Input className="mt-1" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="GB" />
          </label>
          <label className="block text-xs font-semibold text-slate-600">
            Display name
            <Input className="mt-1" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="block text-xs font-semibold text-slate-600">
            Currency
            <div className="mt-1">
              <HrmsCurrencyPicker value={currency} onChange={setCurrency} />
            </div>
          </label>
          <label className="block text-xs font-semibold text-slate-600">
            Clone salary components &amp; engine from
            <Select className="mt-1" value={cloneFrom} onChange={(e) => setCloneFrom(e.target.value)}>
              {BASE_ENGINES.map((e) => (
                <option key={e.code} value={e.code}>
                  {e.label}
                </option>
              ))}
            </Select>
          </label>
          {mode === 'upload' && (
            <label className="block text-xs font-semibold text-slate-600">
              Policy / statutory document
              <input
                type="file"
                accept=".pdf,.doc,.docx,.txt,application/pdf"
                className="mt-1 block w-full text-xs"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </label>
          )}
          {msg && <p className="text-xs text-slate-700 rounded-lg bg-slate-50 border border-slate-200 p-2">{msg}</p>}
          <Button
            size="sm"
            disabled={saving}
            onClick={mode === 'manual' ? createManual : createFromDoc}
          >
            {saving ? 'Saving…' : mode === 'manual' ? 'Create country pack' : 'Upload & create pack'}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
        <p className="font-bold flex items-center gap-2 text-slate-900">
          <Globe2 className="size-4" /> Country payroll packs
        </p>
        <p className="mt-1 text-xs text-slate-500 leading-relaxed">
          Built-in packs include rule-driven <strong>CM</strong> (Cameroon) and <strong>TD</strong> (Chad) in <strong>DRAFT</strong> mode until local adviser sign-off, plus <strong>IN / AE / US / SG</strong>. Open{' '}
          <strong>Salary structures</strong>, pick a country, and components fill in automatically.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => { resetForm(); setMode('manual'); setMsg('') }}>
          <Plus className="size-3.5" />
          Add country (manual)
        </Button>
        <Button size="sm" variant="outline" onClick={() => { resetForm(); setMode('upload'); setMsg('') }}>
          <Upload className="size-3.5" />
          Add from document
        </Button>
        <Button size="sm" variant="outline" onClick={() => load()} disabled={loading}>
          <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {msg && <p className="text-xs text-slate-700 rounded-lg bg-emerald-50 border border-emerald-100 p-2">{msg}</p>}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Code</th>
              <th className="px-3 py-3">Country</th>
              <th className="px-3 py-3">Currency</th>
              <th className="px-3 py-3">Source</th>
              <th className="px-3 py-3">Default components</th>
              <th className="px-3 py-3">Docs</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                  Loading packs…
                </td>
              </tr>
            )}
            {!loading &&
              pagedPacks.map((p) => (
                <tr key={`${p.code}-${p.id || 'builtin'}`} className="border-t border-slate-100">
                  <td className="px-4 py-3">
                    <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold text-white">{p.code}</span>
                  </td>
                  <td className="px-3 py-3 font-semibold text-slate-900">{p.name}</td>
                  <td className="px-3 py-3 font-mono">{p.currency}</td>
                  <td className="px-3 py-3">
                    {p.builtin ? (
                      <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                        Built-in
                        {(p.code === 'CM' || p.code === 'TD') && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                            Rule Engine · DRAFT
                          </span>
                        )}
                      </span>
                    ) : p.source === 'DOCUMENT' ? (
                      <span className="inline-flex items-center gap-1 text-indigo-700 font-semibold">
                        <FileText className="size-3" /> Document
                      </span>
                    ) : (
                      <span className="text-slate-600 font-semibold">Manual</span>
                    )}
                  </td>
                  <td className="px-3 py-3">{(p.defaultComponents || []).length} lines ready</td>
                  <td className="px-3 py-3">{(p.documents || []).length}</td>
                  <td className="px-4 py-3 text-right">
                    <Button size="sm" variant="outline" className="text-rose-700 border-rose-200" onClick={() => remove(p)}>
                      <Trash2 className="size-3.5" />
                      Delete
                    </Button>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {!loading && packs.length > 0 && <Pagination {...packsPagination} itemLabel="packs" />}
    </div>
  )
}
