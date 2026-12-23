"use client"

import { DepartmentField, DesignationField } from '@/modules/org/components/MasterDataFields'
import { HrmsCountryPicker } from '@/shared/HrmsCountryPicker'
import * as React from 'react'
import { createPortal } from 'react-dom'
import { Button, Input, Select } from '@hryantra/ui'
import {
  X,
  Sparkles,
  UserPlus,
  CheckCircle2,
  Clock,
  ShieldCheck,
  FileCheck,
  Building2,
  CreditCard,
  Briefcase,
  AlertCircle,
  FileText,
  ArrowRight,
  ExternalLink,
  GraduationCap,
  ChevronRight,
} from 'lucide-react'

export type VerificationState = 'VERIFIED' | 'IN_PROGRESS' | 'NOT_INITIATED' | 'FAILED'

export type DiscussionStage =
  | 'SALARY_DISCUSSION' // CTC negotiation
  | 'OFFER_RELEASED'    // Offer Letter Issued
  | 'OFFER_ACCEPTED'    // Offer Accepted (Serving Notice)
  | 'DOCS_COLLECTION'   // Preboarding Docs Verification
  | 'READY_TO_JOIN'     // BGV Cleared · Day-1 Ready

export interface PreboardingCandidateData {
  id?: string
  placementId?: string
  candidateId?: string
  placementStatus?: string
  clientName?: string
  currency?: string
  name: string
  email: string
  phone: string
  role: string
  department: string
  source: string
  atsCandidateId?: string
  stage: DiscussionStage
  stageLabel: string
  offerPackage: string
  annualCtc: number
  country: string
  city: string
  targetJoinDate: string
  noticePeriodDays: number
  discussionNotes: string

  // India Compliance & BGV Verification Stages
  bgvStatus: VerificationState
  panAadhaarStatus: VerificationState
  panNumber?: string
  relievingLetterStatus: VerificationState
  uanNumber?: string
  educationStatus: VerificationState
  bankDetailsStatus: VerificationState
  docsSubmitted: number
  docsTotal: number
}

interface Props {
  open: boolean
  onClose: () => void
  onAdd: (candidate: PreboardingCandidateData) => void
}

const ATS_SOURCES = [
  'Greenhouse ATS',
  'Lever ATS Sync',
  'Ashby Recruiting API',
  'Workday Recruiter',
  'LinkedIn Recruiter',
  'Internal Referral',
  'Direct Sourcing',
]

const DISCUSSION_STAGES: { value: DiscussionStage; label: string; desc: string }[] = [
  { value: 'OFFER_ACCEPTED', label: 'Offer Accepted · Serving Notice', desc: 'Candidate accepted offer letter, serving notice period' },
  { value: 'OFFER_RELEASED', label: 'Offer Letter Released', desc: 'Formal offer issued via ATS, awaiting candidate signature' },
  { value: 'SALARY_DISCUSSION', label: 'Salary & Package Negotiation', desc: 'Active compensation & band discussion' },
  { value: 'DOCS_COLLECTION', label: 'Preboarding Docs In-Review', desc: 'Collecting PAN, Aadhaar, previous payslips & relieving letters' },
  { value: 'READY_TO_JOIN', label: 'BGV Cleared · Ready to Join', desc: 'All statutory checks verified, day-1 induction ready' },
]

export function PreboardingCandidateModal({ open, onClose, onAdd }: Props) {
  const [mounted, setMounted] = React.useState(false)

  React.useEffect(() => {
    setMounted(true)
  }, [])

  const [activeStep, setActiveStep] = React.useState<1 | 2 | 3>(1)
  const [form, setForm] = React.useState<Partial<PreboardingCandidateData>>({
    name: '',
    email: '',
    phone: '',
    role: '',
    department: 'Engineering',
    source: 'Direct Sourcing',
    atsCandidateId: '',
    stage: 'OFFER_ACCEPTED',
    offerPackage: '',
    annualCtc: 0,
    country: 'India',
    city: '',
    targetJoinDate: '',
    noticePeriodDays: 30,
    panAadhaarStatus: 'NOT_INITIATED',
    panNumber: '',
    relievingLetterStatus: 'NOT_INITIATED',
    uanNumber: '',
    educationStatus: 'NOT_INITIATED',
    bankDetailsStatus: 'NOT_INITIATED',
    bgvStatus: 'NOT_INITIATED',
    discussionNotes: '',
  })
  const [error, setError] = React.useState('')

  if (!open) return null

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (!form.name?.trim() || !form.email?.trim() || !form.role?.trim()) {
      setError('Candidate Name, Email, and Role are required')
      setActiveStep(1)
      return
    }

    const stageObj = DISCUSSION_STAGES.find((s) => s.value === form.stage) || DISCUSSION_STAGES[0]
    const stageLabel = `${stageObj.label.split('·')[0].trim()} · ${form.offerPackage}`

    // Calculate verified docs count (out of 4)
    const docStatuses = [
      form.panAadhaarStatus,
      form.relievingLetterStatus,
      form.educationStatus,
      form.bankDetailsStatus,
    ]
    const verifiedCount = docStatuses.filter((s) => s === 'VERIFIED').length

    const newCandidate: PreboardingCandidateData = {
      id: `pre_${Date.now()}`,
      name: form.name.trim(),
      email: form.email.trim(),
      phone: form.phone?.trim() || '',
      role: form.role.trim(),
      department: form.department || 'Engineering',
      source: form.source || 'Greenhouse ATS',
      atsCandidateId: form.atsCandidateId || `ATS-${Math.floor(1000 + Math.random() * 9000)}`,
      stage: form.stage || 'OFFER_ACCEPTED',
      stageLabel,
      offerPackage: form.offerPackage || '₹24,00,000 Annual CTC',
      annualCtc: Number(form.annualCtc) || 0,
      country: form.country || 'India',
      city: form.city || 'Bengaluru',
      targetJoinDate: form.targetJoinDate || new Date().toISOString().slice(0, 10),
      noticePeriodDays: Number(form.noticePeriodDays) || 30,
      panAadhaarStatus: form.panAadhaarStatus || 'VERIFIED',
      panNumber: form.panNumber || '',
      relievingLetterStatus: form.relievingLetterStatus || 'IN_PROGRESS',
      uanNumber: form.uanNumber || '',
      educationStatus: form.educationStatus || 'VERIFIED',
      bankDetailsStatus: form.bankDetailsStatus || 'IN_PROGRESS',
      bgvStatus: form.bgvStatus || 'IN_PROGRESS',
      docsSubmitted: verifiedCount,
      docsTotal: 4,
      discussionNotes: form.discussionNotes?.trim() || 'Candidate profile entered into preboarding track.',
    }

    onAdd(newCandidate)
    onClose()
  }

  if (!open || !mounted) return null

  return typeof document !== 'undefined'
    ? createPortal(
        <div
          className="fixed inset-0 z-[200] flex justify-end bg-slate-900/25"
          onClick={onClose}
        >
      {/* Modal Dialog */}
      <div
        className="h-full relative w-full max-w-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-screen border-l border-indigo-100/70 shadow-[-18px_0_40px_-24px_rgba(15,23,42,0.28)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-gradient-to-br from-white via-indigo-50/40 to-violet-50/30">
          <div className="flex items-center gap-3">
            <div className="size-9 rounded-xl bg-cyan-100 text-cyan-800 flex items-center justify-center font-bold shadow-2xs">
              <Sparkles className="size-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Add Preboarding Candidate (India Track)</h3>
              <p className="text-[11px] text-slate-500">Record ATS candidate, discussion status, BGV checks & statutory upload stages</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="size-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 flex items-center justify-center cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Step Indicator Tabs */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 bg-gradient-to-br from-white via-indigo-50/40 to-violet-50/30">
          <button
            type="button"
            onClick={() => setActiveStep(1)}
            className={`flex items-center gap-2 py-3 text-xs font-bold border-b-2 transition-all cursor-pointer ${
              activeStep === 1
                ? 'border-indigo-600 text-indigo-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <span className={`size-5 rounded-full text-[10px] flex items-center justify-center ${activeStep === 1 ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-600'}`}>1</span>
            <span>Role & Offer Package</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveStep(2)}
            className={`flex items-center gap-2 py-3 text-xs font-bold border-b-2 transition-all cursor-pointer ${
              activeStep === 2
                ? 'border-indigo-600 text-indigo-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <span className={`size-5 rounded-full text-[10px] flex items-center justify-center ${activeStep === 2 ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-600'}`}>2</span>
            <span>Discussion & Notice Period</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveStep(3)}
            className={`flex items-center gap-2 py-3 text-xs font-bold border-b-2 transition-all cursor-pointer ${
              activeStep === 3
                ? 'border-indigo-600 text-indigo-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <span className={`size-5 rounded-full text-[10px] flex items-center justify-center ${activeStep === 3 ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-600'}`}>3</span>
            <span>India BGV & Statutory Docs</span>
          </button>
        </div>

        {/* Form Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-4">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 flex items-center gap-2">
              <AlertCircle className="size-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* ── STEP 1: Candidate & Offer Information ── */}
          {activeStep === 1 && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">Candidate Full Name *</label>
                  <Input
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Candidate full name"
                    className="h-8.5 rounded-xl text-xs"
                    required
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">Work / Personal Email *</label>
                  <Input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="aditya.verma@outlook.com"
                    className="h-8.5 rounded-xl text-xs"
                    required
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">Designation / Role *</label>
                  <DesignationField
                    value={form.role || ''}
                    department={form.department || ''}
                    onChange={(v) => setForm({ ...form, role: v })}
                    placeholder="e.g. Senior Staff SDE"
                    className="h-8.5 rounded-xl text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">Department</label>
                  <DepartmentField
                    value={form.department || ''}
                    onChange={(v) => setForm({ ...form, department: v })}
                    className="h-8.5 rounded-xl text-xs bg-white"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">Phone (+91 India)</label>
                  <Input
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="+91 98450 11982"
                    className="h-8.5 rounded-xl text-xs font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">Country</label>
                  <HrmsCountryPicker
                    value={form.country || 'India'}
                    onChange={(countryName) => setForm({ ...form, country: countryName })}
                    placeholder="Search country name"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">Location / City</label>
                  <Input
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    placeholder="e.g. Bengaluru / Mumbai / Remote"
                    className="h-8.5 rounded-xl text-xs"
                  />
                </div>
              </div>

              {/* ATS Linkage Box */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/90 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <Building2 className="size-3.5 text-indigo-600" />
                    ATS Sourcing & Candidate Linkage
                  </span>
                  <span className="text-[10px] text-slate-500 font-mono">Syncs with Greenhouse/Lever</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 uppercase">Sourcing Channel</label>
                    <Select
                      value={form.source}
                      onChange={(e) => setForm({ ...form, source: e.target.value })}
                      className="h-8 rounded-lg text-xs bg-white mt-1"
                    >
                      {ATS_SOURCES.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 uppercase">ATS Candidate ID / Code</label>
                    <Input
                      value={form.atsCandidateId}
                      onChange={(e) => setForm({ ...form, atsCandidateId: e.target.value })}
                      placeholder="e.g. GH-8942"
                      className="h-8 rounded-lg text-xs font-mono font-bold mt-1"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ── STEP 2: Discussion State, Package & Notice Period ── */}
          {activeStep === 2 && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">Current State of Discussion</label>
                <div className="grid grid-cols-1 gap-2">
                  {DISCUSSION_STAGES.map((s) => (
                    <label
                      key={s.value}
                      className={`flex items-start gap-3 p-3 rounded-xl border text-xs cursor-pointer transition-all ${
                        form.stage === s.value
                          ? 'border-indigo-500 bg-indigo-50/70 text-indigo-900 shadow-2xs font-semibold'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="stage"
                        value={s.value}
                        checked={form.stage === s.value}
                        onChange={() => setForm({ ...form, stage: s.value })}
                        className="mt-0.5 text-indigo-600 focus:ring-indigo-500"
                      />
                      <div>
                        <span className="font-bold block text-slate-900">{s.label}</span>
                        <span className="text-[11px] text-slate-500 font-normal">{s.desc}</span>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">Offered Annual CTC (₹)</label>
                  <Input
                    value={form.offerPackage}
                    onChange={(e) => {
                      const val = e.target.value
                      const digits = val.replace(/[^0-9]/g, '')
                      setForm({ ...form, offerPackage: val, annualCtc: digits ? Number(digits) * 100000 : 0 })
                    }}
                    placeholder="e.g. ₹28,00,000 Annual CTC"
                    className="h-8.5 rounded-xl text-xs font-bold"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">Notice Period (Days)</label>
                  <Select
                    value={form.noticePeriodDays}
                    onChange={(e) => setForm({ ...form, noticePeriodDays: parseInt(e.target.value, 10) || 30 })}
                    className="h-8.5 rounded-xl text-xs bg-white"
                  >
                    <option value={0}>Immediate Joiner (0 Days)</option>
                    <option value={15}>15 Days Notice</option>
                    <option value={30}>30 Days Notice (Standard)</option>
                    <option value={60}>60 Days Notice</option>
                    <option value={90}>90 Days Notice (Senior / Lead)</option>
                  </Select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">Target Joining Date</label>
                  <Input
                    type="date"
                    value={form.targetJoinDate}
                    onChange={(e) => setForm({ ...form, targetJoinDate: e.target.value })}
                    className="h-8.5 rounded-xl text-xs font-semibold bg-white"
                  />
                </div>
              </div>

              <div className="space-y-1 pt-1">
                <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">Discussion & Recruiter Notes</label>
                <textarea
                  value={form.discussionNotes}
                  onChange={(e) => setForm({ ...form, discussionNotes: e.target.value })}
                  placeholder="e.g. Verbal acceptance confirmed. Serving notice period with previous tech employer; hardware dispatch scheduled."
                  rows={2}
                  className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </div>
          )}

          {/* ── STEP 3: India Statutory Compliance & BGV Stages ── */}
          {activeStep === 3 && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/80 flex items-start gap-2.5">
                <ShieldCheck className="size-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-900">
                  <span className="font-bold block">India Statutory Compliance Verification</span>
                  <span className="text-[11px] text-amber-800">
                    Track the 4 statutory stages mandated for India payroll, EPF, and IT Act compliance. Click status badges to update.
                  </span>
                </div>
              </div>

              {/* 4 Compliance Stages */}
              <div className="space-y-2.5">
                {/* 1. Identity & Tax (PAN & Aadhaar) */}
                <div className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-white shadow-2xs">
                  <div className="flex items-center gap-3">
                    <div className="size-8 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center font-bold">
                      <CreditCard className="size-4" />
                    </div>
                    <div>
                      <span className="text-xs font-bold text-slate-900 block">1. Identity & Tax (PAN & Aadhaar)</span>
                      <span className="text-[10px] text-slate-500 font-mono">PAN: {form.panNumber || 'Not entered'} · Aadhaar Linked</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {(['VERIFIED', 'IN_PROGRESS', 'NOT_INITIATED'] as VerificationState[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setForm({ ...form, panAadhaarStatus: st })}
                        className={`px-2 py-0.8 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                          form.panAadhaarStatus === st
                            ? st === 'VERIFIED'
                              ? 'bg-emerald-600 text-white'
                              : st === 'IN_PROGRESS'
                              ? 'bg-amber-500 text-white'
                              : 'bg-slate-700 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {st === 'VERIFIED' ? 'Verified' : st === 'IN_PROGRESS' ? 'In-Progress' : 'Not Initiated'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 2. Previous Employment & Relieving Letter */}
                <div className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-white shadow-2xs">
                  <div className="flex items-center gap-3">
                    <div className="size-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center font-bold">
                      <Briefcase className="size-4" />
                    </div>
                    <div>
                      <span className="text-xs font-bold text-slate-900 block">2. Past Employment & Relieving Check</span>
                      <span className="text-[10px] text-slate-500 font-mono">UAN: {form.uanNumber || 'Not entered'} · Relieving Letter</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {(['VERIFIED', 'IN_PROGRESS', 'NOT_INITIATED'] as VerificationState[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setForm({ ...form, relievingLetterStatus: st })}
                        className={`px-2 py-0.8 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                          form.relievingLetterStatus === st
                            ? st === 'VERIFIED'
                              ? 'bg-emerald-600 text-white'
                              : st === 'IN_PROGRESS'
                              ? 'bg-amber-500 text-white'
                              : 'bg-slate-700 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {st === 'VERIFIED' ? 'Verified' : st === 'IN_PROGRESS' ? 'In-Progress' : 'Not Initiated'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 3. Education Credentials Check */}
                <div className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-white shadow-2xs">
                  <div className="flex items-center gap-3">
                    <div className="size-8 rounded-lg bg-purple-50 text-purple-700 flex items-center justify-center font-bold">
                      <GraduationCap className="size-4" />
                    </div>
                    <div>
                      <span className="text-xs font-bold text-slate-900 block">3. Education & Degree Verification</span>
                      <span className="text-[10px] text-slate-500">Highest qualification certificate verified</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {(['VERIFIED', 'IN_PROGRESS', 'NOT_INITIATED'] as VerificationState[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setForm({ ...form, educationStatus: st })}
                        className={`px-2 py-0.8 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                          form.educationStatus === st
                            ? st === 'VERIFIED'
                              ? 'bg-emerald-600 text-white'
                              : st === 'IN_PROGRESS'
                              ? 'bg-amber-500 text-white'
                              : 'bg-slate-700 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {st === 'VERIFIED' ? 'Verified' : st === 'IN_PROGRESS' ? 'In-Progress' : 'Not Initiated'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 4. Bank Account & Cancelled Cheque */}
                <div className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-white shadow-2xs">
                  <div className="flex items-center gap-3">
                    <div className="size-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold">
                      <FileCheck className="size-4" />
                    </div>
                    <div>
                      <span className="text-xs font-bold text-slate-900 block">4. Bank Account & Cancelled Cheque</span>
                      <span className="text-[10px] text-slate-500">Salary direct deposit & IFSC validation</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {(['VERIFIED', 'IN_PROGRESS', 'NOT_INITIATED'] as VerificationState[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setForm({ ...form, bankDetailsStatus: st })}
                        className={`px-2 py-0.8 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                          form.bankDetailsStatus === st
                            ? st === 'VERIFIED'
                              ? 'bg-emerald-600 text-white'
                              : st === 'IN_PROGRESS'
                              ? 'bg-amber-500 text-white'
                              : 'bg-slate-700 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {st === 'VERIFIED' ? 'Verified' : st === 'IN_PROGRESS' ? 'In-Progress' : 'Not Initiated'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Overall BGV Status Selector */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-slate-900 block">Overall BGV Clearance Status</span>
                  <span className="text-[10px] text-slate-500">Agency check (AuthBridge / SpringVerify)</span>
                </div>
                <Select
                  value={form.bgvStatus}
                  onChange={(e) => setForm({ ...form, bgvStatus: e.target.value as VerificationState })}
                  className="h-8 rounded-lg text-xs bg-white font-bold w-40"
                >
                  <option value="VERIFIED">✅ BGV Verified</option>
                  <option value="IN_PROGRESS">⏳ In-Progress</option>
                  <option value="NOT_INITIATED">⚪ Not Initiated</option>
                  <option value="FAILED">❌ Discrepancy / Review</option>
                </Select>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between px-6 py-3.5 bg-slate-50 border-t border-slate-200">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            className="h-8 text-xs font-semibold border-slate-200 text-slate-700"
          >
            Cancel
          </Button>

          <div className="flex items-center gap-2">
            {activeStep > 1 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setActiveStep((prev) => (prev - 1) as any)}
                className="h-8 text-xs border-slate-200"
              >
                Back
              </Button>
            )}

            {activeStep < 3 ? (
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={() => {
                  if (!form.name?.trim() || !form.email?.trim() || !form.role?.trim()) {
                    setError('Candidate Name, Email, and Role are required')
                    return
                  }
                  setError('')
                  setActiveStep((prev) => (prev + 1) as any)
                }}
                className="h-8 text-xs bg-indigo-600 hover:bg-indigo-700 text-white font-semibold gap-1.5"
              >
                <span>Continue</span>
                <ChevronRight className="size-3.5" />
              </Button>
            ) : (
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={() => handleSubmit()}
                className="h-8 text-xs bg-cyan-600 hover:bg-cyan-700 text-white font-bold shadow-xs gap-1.5"
              >
                <UserPlus className="size-3.5" />
                <span>Save to Preboarding Pipeline</span>
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  ) : null
}
