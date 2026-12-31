'use client'

import * as React from 'react'
import { Button, Input, Select } from '@hryantra/ui'
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Sparkles,
  Upload,
  X,
} from 'lucide-react'
import { api } from '@/shared/api'

type Props = {
  open: boolean
  onClose: () => void
  onSaved: () => void
}

type ParsedResult = {
  name: string
  email: string
  phone: string
  role: string
  department: string
  joiningDate: string
  country: string
  city: string
  currencyCode: string
  monthlyGross: number | null
  annualGross: number | null
  basicSalary: number | null
  additionalSalary: number | null
  transportAllowance: number | null
  clientName: string
  confidence: Record<string, 'high' | 'medium' | 'missing'>
  matchedFields: number
  totalFields: number
  rawTextPreview: string
  file?: {
    originalName: string
    sizeBytes: number
    mimeType: string
    url: string
  }
}

export function OfferLetterUploadModal({ open, onClose, onSaved }: Props) {
  const fileInputRef = React.useRef<HTMLInputElement | null>(null)
  const [step, setStep] = React.useState<'upload' | 'review'>('upload')
  const [file, setFile] = React.useState<File | null>(null)
  const [parsing, setParsing] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState('')
  const [showRaw, setShowRaw] = React.useState(false)
  const [profiles, setProfiles] = React.useState<any[]>([])
  const [selectedProfileId, setSelectedProfileId] = React.useState('')
  const [parsedMeta, setParsedMeta] = React.useState<ParsedResult | null>(null)

  const [form, setForm] = React.useState({
    name: '',
    email: '',
    phone: '',
    role: '',
    department: '',
    joiningDate: new Date().toISOString().slice(0, 10),
    country: 'Cameroon',
    city: 'Douala',
    currencyCode: 'XAF',
    monthlyGross: '',
    annualGross: '',
    clientName: '',
  })

  React.useEffect(() => {
    if (!open) return
    api.compensation
      .listProfiles()
      .then((res: any) => setProfiles(Array.isArray(res?.data) ? res.data : []))
      .catch(() => setProfiles([]))
  }, [open])

  const resetAndClose = () => {
    setStep('upload')
    setFile(null)
    setError('')
    setParsedMeta(null)
    setShowRaw(false)
    setSelectedProfileId('')
    onClose()
  }

  if (!open) return null

  const autoSelectProfile = (countryName: string, currency: string) => {
    if (!profiles.length) return ''
    const c = (countryName || '').toLowerCase()
    const cur = (currency || '').toUpperCase()
    const match =
      profiles.find((p) => c && String(p.country || '').toLowerCase() === c) ||
      profiles.find((p) => cur && String(p.currencyCode || '').toUpperCase() === cur) ||
      profiles.find((p) => p.isDefault) ||
      profiles[0]
    return match?.id || ''
  }

  const handleFilePick = (f: File | null) => {
    setError('')
    if (!f) {
      setFile(null)
      return
    }
    const ext = f.name.toLowerCase().split('.').pop() || ''
    if (!['pdf', 'docx', 'doc', 'txt'].includes(ext)) {
      setError('Unsupported file format. Please upload a PDF, DOCX, or TXT offer letter.')
      return
    }
    if (f.size > 10 * 1024 * 1024) {
      setError('File size must be under 10 MB.')
      return
    }
    setFile(f)
  }

  const handleExtract = async () => {
    if (!file) {
      setError('Please select an offer letter file first.')
      return
    }
    setParsing(true)
    setError('')
    try {
      const res = await api.onboarding.parseOfferLetter(file)
      const data = res?.data as ParsedResult
      if (!data) throw new Error('No data extracted from offer letter.')
      setParsedMeta(data)
      setForm({
        name: data.name || '',
        email: data.email || '',
        phone: data.phone || '',
        role: data.role || '',
        department: data.department || 'Operations',
        joiningDate: data.joiningDate || new Date().toISOString().slice(0, 10),
        country: data.country || 'Cameroon',
        city: data.city || '',
        currencyCode: data.currencyCode || 'XAF',
        monthlyGross: data.monthlyGross ? String(data.monthlyGross) : '',
        annualGross: data.annualGross ? String(data.annualGross) : '',
        clientName: data.clientName || '',
      })
      setSelectedProfileId(autoSelectProfile(data.country, data.currencyCode))
      setStep('review')
    } catch (err: any) {
      setError(err?.message || 'Failed to extract offer letter details.')
    } finally {
      setParsing(false)
    }
  }

  const handleMonthlyChange = (raw: string) => {
    const clean = raw.replace(/,/g, '').replace(/[^\d.]/g, '')
    const mo = parseFloat(clean)
    setForm((p) => ({
      ...p,
      monthlyGross: clean,
      annualGross: Number.isFinite(mo) && mo > 0 ? String(Math.round(mo * 12 * 100) / 100) : '',
    }))
  }

  const handleAnnualChange = (raw: string) => {
    const clean = raw.replace(/,/g, '').replace(/[^\d.]/g, '')
    const ann = parseFloat(clean)
    setForm((p) => ({
      ...p,
      annualGross: clean,
      monthlyGross: Number.isFinite(ann) && ann > 0 ? String(Math.round((ann / 12) * 10000) / 10000) : '',
    }))
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.name.trim() || !form.role.trim()) {
      setError('Candidate name and role / designation are required.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const pickedProfile = profiles.find((p) => p.id === selectedProfileId) || null
      const moVal = parseFloat(form.monthlyGross) || 0
      const annVal = parseFloat(form.annualGross) || 0
      const compensationPayload =
        pickedProfile && (moVal > 0 || annVal > 0)
          ? {
              complianceProfileId: pickedProfile.id,
              anchorType: pickedProfile.anchorType || 'MONTHLY_GROSS',
              anchorValue:
                pickedProfile.anchorType === 'MONTHLY_GROSS' || pickedProfile.anchorType === 'MONTHLY_CTC'
                  ? moVal > 0
                    ? moVal
                    : Math.round((annVal / 12) * 10000) / 10000
                  : annVal > 0
                    ? annVal
                    : moVal * 12,
              effectiveFrom: form.joiningDate ? `${form.joiningDate}T00:00:00.000Z` : undefined,
            }
          : undefined

      await api.onboarding.create({
        name: form.name.trim(),
        role: form.role.trim(),
        department: form.department.trim() || 'Operations',
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        country: form.country.trim() || null,
        city: form.city.trim() || null,
        joinDate: form.joiningDate || new Date().toISOString().slice(0, 10),
        source: 'MANUAL',
        compensation: compensationPayload,
        offerLetterFile: parsedMeta?.file || null,
      })

      onSaved()
      resetAndClose()
    } catch (err: any) {
      setError(err?.message || 'Could not save candidate to onboarding.')
    } finally {
      setSaving(false)
    }
  }

  const fieldRing = (key: string) =>
    parsedMeta?.confidence?.[key] === 'missing' ? 'border-amber-300 bg-amber-50/40' : ''

  return (
    <div className="fixed inset-0 z-[220] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-gradient-to-r from-indigo-50/80 via-white to-emerald-50/50 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
              <Sparkles className="size-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Upload Offer Letter &amp; Auto-Extract</h3>
              <p className="text-[11px] text-slate-500">
                {step === 'upload'
                  ? 'Step 1 of 2 — Upload a PDF, DOCX, or TXT offer letter (English or French)'
                  : 'Step 2 of 2 — Review and edit extracted details before saving'}
              </p>
            </div>
          </div>
          <button type="button" onClick={resetAndClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X className="size-4" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto p-5">
          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {step === 'upload' ? (
            <div className="space-y-4">
              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  handleFilePick(e.dataTransfer.files?.[0] || null)
                }}
                className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-indigo-200 bg-indigo-50/30 px-6 py-10 text-center transition hover:border-indigo-400 hover:bg-indigo-50/60"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx,.doc,.txt"
                  className="hidden"
                  onChange={(e) => handleFilePick(e.target.files?.[0] || null)}
                />
                <div className="flex size-12 items-center justify-center rounded-2xl bg-white text-indigo-600 shadow-xs border border-indigo-100">
                  {file ? <FileText className="size-6" /> : <Upload className="size-6" />}
                </div>
                {file ? (
                  <>
                    <p className="mt-3 text-sm font-bold text-slate-900">{file.name}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {(file.size / 1024).toFixed(1)} KB · Click to choose a different file
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-3 text-sm font-bold text-slate-900">
                      Drop your offer letter here or click to browse
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Supports PDF, DOCX, TXT (max 10 MB) · Extracts name, role, start date, location &amp; XAF salary
                    </p>
                  </>
                )}
              </div>

              <div className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-[11px] text-slate-600">
                <strong className="text-slate-800">What happens next:</strong> We read the offer letter automatically,
                let you review &amp; edit every extracted field, match the right salary structure, and attach the
                original offer letter to <strong>Documents</strong>.
              </div>
            </div>
          ) : (
            <form id="offer-review-form" onSubmit={handleSave} className="space-y-4">
              {parsedMeta && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-900">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <CheckCircle2 className="size-4 text-emerald-600" />
                    Extracted {parsedMeta.matchedFields}/{parsedMeta.totalFields} fields from{' '}
                    <span className="font-mono text-[11px]">{parsedMeta.file?.originalName}</span>
                  </span>
                  <span className="text-[10px] text-emerald-800">Amber fields need review</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold text-slate-600">
                  Full Name *
                  <Input
                    required
                    className={`mt-1 ${fieldRing('name')}`}
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="e.g. Nadine Ngo"
                  />
                </label>
                <label className="text-xs font-semibold text-slate-600">
                  Role / Designation *
                  <Input
                    required
                    className={`mt-1 ${fieldRing('role')}`}
                    value={form.role}
                    onChange={(e) => setForm((p) => ({ ...p, role: e.target.value }))}
                    placeholder="e.g. Accountant"
                  />
                </label>
                <label className="text-xs font-semibold text-slate-600">
                  Email
                  <Input
                    type="email"
                    className={`mt-1 ${fieldRing('email')}`}
                    value={form.email}
                    onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                    placeholder="name@company.cm"
                  />
                </label>
                <label className="text-xs font-semibold text-slate-600">
                  Phone
                  <Input
                    className={`mt-1 ${fieldRing('phone')}`}
                    value={form.phone}
                    onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                    placeholder="+237 6..."
                  />
                </label>
                <label className="text-xs font-semibold text-slate-600">
                  Department
                  <Input
                    className={`mt-1 ${fieldRing('department')}`}
                    value={form.department}
                    onChange={(e) => setForm((p) => ({ ...p, department: e.target.value }))}
                    placeholder="Finance & CNPS"
                  />
                </label>
                <label className="text-xs font-semibold text-slate-600">
                  Joining Date
                  <Input
                    type="date"
                    className={`mt-1 ${fieldRing('joiningDate')}`}
                    value={form.joiningDate}
                    onChange={(e) => setForm((p) => ({ ...p, joiningDate: e.target.value }))}
                  />
                </label>
                <label className="text-xs font-semibold text-slate-600">
                  Country
                  <Input
                    className={`mt-1 ${fieldRing('country')}`}
                    value={form.country}
                    onChange={(e) => setForm((p) => ({ ...p, country: e.target.value }))}
                  />
                </label>
                <label className="text-xs font-semibold text-slate-600">
                  City / Work Location
                  <Input
                    className={`mt-1 ${fieldRing('city')}`}
                    value={form.city}
                    onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))}
                    placeholder="Douala"
                  />
                </label>
              </div>

              {/* Salary & Structure Section */}
              <div className="space-y-3 rounded-xl border border-indigo-100 bg-indigo-50/30 p-3.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-indigo-900">
                  Extracted Compensation ({form.currencyCode})
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="text-xs font-semibold text-slate-600">
                    Annual Gross ({form.currencyCode})
                    <Input
                      type="text"
                      inputMode="decimal"
                      className={`mt-1 bg-white font-semibold ${fieldRing('annualGross')}`}
                      value={form.annualGross}
                      onChange={(e) => handleAnnualChange(e.target.value)}
                      placeholder="e.g. 8160000"
                    />
                  </label>
                  <label className="text-xs font-semibold text-slate-600">
                    Monthly Gross ({form.currencyCode})
                    <Input
                      type="text"
                      inputMode="decimal"
                      className={`mt-1 bg-white font-semibold text-emerald-700 ${fieldRing('monthlyGross')}`}
                      value={form.monthlyGross}
                      onChange={(e) => handleMonthlyChange(e.target.value)}
                      placeholder="e.g. 680000"
                    />
                  </label>
                  <label className="text-xs font-semibold text-slate-600">
                    Salary Structure
                    <Select
                      className="mt-1 bg-white"
                      value={selectedProfileId}
                      onChange={(e) => setSelectedProfileId(e.target.value)}
                    >
                      <option value="">Assign later</option>
                      {profiles.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.currencyCode})
                        </option>
                      ))}
                    </Select>
                  </label>
                </div>
                {(parsedMeta?.basicSalary || parsedMeta?.additionalSalary || parsedMeta?.transportAllowance) && (
                  <p className="text-[10px] text-slate-600">
                    Detected components:{' '}
                    {parsedMeta.basicSalary ? `Basic ${parsedMeta.basicSalary.toLocaleString()} ` : ''}
                    {parsedMeta.additionalSalary ? `· Additional ${parsedMeta.additionalSalary.toLocaleString()} ` : ''}
                    {parsedMeta.transportAllowance ? `· Transport ${parsedMeta.transportAllowance.toLocaleString()}` : ''}
                  </p>
                )}
              </div>

              {/* Raw Text Preview Toggle */}
              {parsedMeta?.rawTextPreview && (
                <div className="rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setShowRaw((v) => !v)}
                    className="flex w-full items-center justify-between px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    <span>Extracted Text Preview</span>
                    {showRaw ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                  </button>
                  {showRaw && (
                    <pre className="max-h-40 overflow-auto whitespace-pre-wrap border-t border-slate-100 bg-slate-50 p-3 text-[10px] text-slate-600">
                      {parsedMeta.rawTextPreview}
                    </pre>
                  )}
                </div>
              )}
            </form>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-5 py-3.5">
          {step === 'review' ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setStep('upload')} disabled={saving}>
              ← Change File
            </Button>
          ) : (
            <span className="text-[11px] text-slate-500">Original offer letter is saved to Documents</span>
          )}
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={resetAndClose} disabled={parsing || saving}>
              Cancel
            </Button>
            {step === 'upload' ? (
              <Button type="button" size="sm" onClick={handleExtract} disabled={!file || parsing}>
                <Sparkles className="mr-1.5 size-3.5" />
                {parsing ? 'Extracting…' : 'Extract Details'}
              </Button>
            ) : (
              <Button type="submit" form="offer-review-form" size="sm" disabled={saving}>
                {saving ? 'Saving…' : 'Confirm & Save to Onboarding'}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
