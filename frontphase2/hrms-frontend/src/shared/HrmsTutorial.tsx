'use client'

import * as React from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { driver, type Driver } from 'driver.js'
import 'driver.js/dist/driver.css'
import {
  Square,
  Sparkles,
  CheckCircle2,
  Circle,
  SkipForward,
  Search,
  X,
  ArrowRight,
  ArrowLeft,
  PlayCircle,
  RotateCcw,
  RefreshCw,
  BookOpen,
  Globe2,
  ShieldCheck,
  ExternalLink,
  Wand2,
} from 'lucide-react'
import { api } from '@/shared/api'
import { useStore } from '@/store/StoreProvider'
import {
  HRMS_WORKFLOW_STEPS,
  ONBOARDING_DEEP_GUIDE,
  TUTORIAL_TRACKS,
  getStepsForRole,
  type TutorialLang,
  type TutorialRole,
  type TutorialTrackId,
  type TutorialWorkflowStep,
} from './hrms-tutorial-data'

const STORAGE_KEY = 'hrms_interactive_tutorial_v1'
const OPEN_HUB_EVENT = 'hrms:open-tutorial-hub'
const START_EVENT = 'hrms:start-tutorial'
const STOP_EVENT = 'hrms:stop-tutorial'

type StoredState = {
  active: boolean
  stepId: string
  mode: 'live' | 'sandbox'
  lang: TutorialLang
}

type ServerCheck = {
  verified: boolean
  count: number
  detail: string
}

type ServerProgress = {
  track: string
  lang: TutorialLang
  currentStepId: string | null
  completedSteps: string[]
  skippedSteps: string[]
  dismissed: boolean
  checks: Record<string, ServerCheck>
  countryCode: string
  currency: string
  timeZone: string
  totalSteps: number
  completedCount: number
}

function readState(): StoredState | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (parsed?.active && parsed?.stepId) {
      return {
        active: true,
        stepId: String(parsed.stepId),
        mode: parsed.mode === 'sandbox' ? 'sandbox' : 'live',
        lang: parsed.lang === 'fr' ? 'fr' : 'en',
      }
    }
  } catch {
    /* ignore */
  }
  return null
}

function writeState(state: StoredState | null) {
  if (typeof window === 'undefined') return
  try {
    if (!state || !state.active) sessionStorage.removeItem(STORAGE_KEY)
    else sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    /* ignore */
  }
}

export function openHrmsTutorialHub(initialTrack?: TutorialTrackId) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(OPEN_HUB_EVENT, { detail: { track: initialTrack } }))
}

export function startHrmsTutorial(stepIdOrIndex: string | number = 'company-setup', mode: 'live' | 'sandbox' = 'live') {
  if (typeof window === 'undefined') return
  const stepId =
    typeof stepIdOrIndex === 'number'
      ? HRMS_WORKFLOW_STEPS[Math.max(0, Math.min(stepIdOrIndex, HRMS_WORKFLOW_STEPS.length - 1))]?.id || 'company-setup'
      : stepIdOrIndex
  const existing = readState()
  const next: StoredState = { active: true, stepId, mode, lang: existing?.lang || 'en' }
  writeState(next)
  window.dispatchEvent(new CustomEvent(START_EVENT, { detail: next }))
}

export function stopHrmsTutorial() {
  if (typeof window === 'undefined') return
  writeState(null)
  window.dispatchEvent(new CustomEvent(STOP_EVENT))
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

function setReactInputValue(el: HTMLInputElement | null, value: string) {
  if (!el) return
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
  if (setter) setter.call(el, value)
  else el.value = value
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

function findButtonByText(pattern: RegExp): HTMLButtonElement | null {
  const buttons = Array.from(document.querySelectorAll('button'))
  for (const btn of buttons) {
    const txt = (btn.textContent || '').trim()
    if (pattern.test(txt)) return btn
  }
  return null
}

function fillSampleEmployeeForm(countryCode: string) {
  const inputByPlaceholder = (ph: RegExp) =>
    Array.from(document.querySelectorAll<HTMLInputElement>('input')).find((el) =>
      ph.test(el.placeholder || '')
    ) || null

  if (countryCode === 'CM') {
    setReactInputValue(inputByPlaceholder(/^employee id$/i), 'CM-DEMO')
    setReactInputValue(inputByPlaceholder(/^engineering$/i), 'Engineering & IT')
    setReactInputValue(inputByPlaceholder(/^john$/i), 'Kofi')
    setReactInputValue(inputByPlaceholder(/^doe$/i), 'Ndjock')
    setReactInputValue(inputByPlaceholder(/john\.doe@company/i), 'kofi.ndjock@camtech-cm.demo')
    setReactInputValue(inputByPlaceholder(/\+91|\+237|phone/i), '+237 6 91 22 33 44')
    setReactInputValue(inputByPlaceholder(/software engineer/i), 'Software Engineer')
  } else {
    setReactInputValue(inputByPlaceholder(/^employee id$/i), 'EMP-DEMO')
    setReactInputValue(inputByPlaceholder(/^engineering$/i), 'Engineering')
    setReactInputValue(inputByPlaceholder(/^john$/i), 'Aarav')
    setReactInputValue(inputByPlaceholder(/^doe$/i), 'Sharma')
    setReactInputValue(inputByPlaceholder(/john\.doe@company/i), 'aarav.sharma@company.demo')
    setReactInputValue(inputByPlaceholder(/\+91|\+237|phone/i), '+91 98765 43210')
    setReactInputValue(inputByPlaceholder(/software engineer/i), 'Software Engineer')
  }
}

export function HrmsTutorialController() {
  const pathname = usePathname()
  const router = useRouter()
  const { currentUserRole } = useStore()
  const role: TutorialRole = (currentUserRole as TutorialRole) || 'Superadmin'

  const driverRef = React.useRef<Driver | null>(null)
  const [hubOpen, setHubOpen] = React.useState(false)
  const [selectedTrack, setSelectedTrack] = React.useState<TutorialTrackId>('full-workflow')
  const [searchQuery, setSearchQuery] = React.useState('')
  const [lang, setLang] = React.useState<TutorialLang>('en')
  const [mode, setMode] = React.useState<'live' | 'sandbox'>('live')
  const [progress, setProgress] = React.useState<ServerProgress | null>(null)
  const [loadingProgress, setLoadingProgress] = React.useState(false)
  const [verifyingId, setVerifyingId] = React.useState<string | null>(null)
  const [verifyFeedback, setVerifyFeedback] = React.useState<{ stepId: string; ok: boolean; msg: string } | null>(null)
  const [selectedStepId, setSelectedStepId] = React.useState<string>('company-setup')
  const [activeTour, setActiveTour] = React.useState<StoredState | null>(null)

  const roleSteps = React.useMemo(() => getStepsForRole(role), [role])
  const visibleTracks = React.useMemo(
    () => TUTORIAL_TRACKS.filter((t) => role === 'Superadmin' || role === 'HR' || t.roles.includes(role)),
    [role]
  )

  const filteredSteps = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return roleSteps.filter((step) => {
      const inTrack = selectedTrack === 'full-workflow' || step.track === selectedTrack
      if (!inTrack) return false
      if (!q) return true
      return (
        step.title.toLowerCase().includes(q) ||
        step.titleFr.toLowerCase().includes(q) ||
        step.summary.toLowerCase().includes(q) ||
        step.route.toLowerCase().includes(q) ||
        step.instructions.some((i) => i.toLowerCase().includes(q))
      )
    })
  }, [roleSteps, selectedTrack, searchQuery])

  const selectedStep: TutorialWorkflowStep =
    roleSteps.find((s) => s.id === selectedStepId) || filteredSteps[0] || roleSteps[0]

  const completedSet = React.useMemo(() => new Set(progress?.completedSteps || []), [progress])
  const skippedSet = React.useMemo(() => new Set(progress?.skippedSteps || []), [progress])
  const countryCode = progress?.countryCode || 'CM'

  const loadProgress = React.useCallback(async () => {
    setLoadingProgress(true)
    try {
      const res = await api.tutorial.getProgress('full-workflow')
      if (res?.success && res?.data) {
        setProgress(res.data)
        if (res.data.lang === 'fr' || res.data.lang === 'en') setLang(res.data.lang)
        if (res.data.currentStepId) setSelectedStepId(res.data.currentStepId)
      }
    } catch {
      /* offline fallback keeps UI usable */
    } finally {
      setLoadingProgress(false)
    }
  }, [])

  React.useEffect(() => {
    if (hubOpen) {
      loadProgress()
    }
  }, [hubOpen, loadProgress])

  const destroyDriver = React.useCallback(() => {
    try {
      driverRef.current?.destroy()
    } catch {
      /* ignore */
    }
    driverRef.current = null
  }, [])

  const launchSpotlight = React.useCallback(
    async (step: TutorialWorkflowStep, tourMode: 'live' | 'sandbox') => {
      const nextState: StoredState = { active: true, stepId: step.id, mode: tourMode, lang }
      writeState(nextState)
      setActiveTour(nextState)
      setHubOpen(false)
      api.tutorial
        .saveProgress({ track: 'full-workflow', currentStepId: step.id, lang, dismissed: false })
        .catch(() => {})

      if (pathname !== step.route) {
        router.push(step.route)
        return
      }

      destroyDriver()
      await sleep(300)

      let targetEl: Element | null = null
      if (step.tourSelector) {
        targetEl = document.querySelector(step.tourSelector)
      }
      if (!targetEl && step.id === 'employee-create') {
        targetEl =
          document.querySelector('[data-tour="add-employee-btn"]') ||
          findButtonByText(/quick add|add employee/i)
      }

      const stepIdx = roleSteps.findIndex((s) => s.id === step.id)
      const isLast = stepIdx === roleSteps.length - 1
      const title = lang === 'fr' ? step.titleFr : step.title
      const summary = lang === 'fr' ? step.summaryFr : step.summary

      const d = driver({
        animate: true,
        allowClose: true,
        overlayOpacity: 0.45,
        stagePadding: 8,
        popoverClass: 'hrms-driver-popover',
        showProgress: true,
        progressText: `${step.order} / ${HRMS_WORKFLOW_STEPS.length}`,
        nextBtnText: isLast ? (lang === 'fr' ? 'Terminer' : 'Finish') : lang === 'fr' ? 'Suivant →' : 'Next →',
        prevBtnText: lang === 'fr' ? '← Précédent' : '← Back',
        onCloseClick: () => {
          writeState(null)
          setActiveTour(null)
          destroyDriver()
        },
        steps: [
          {
            element: targetEl || undefined,
            popover: {
              title: `${step.order}. ${title}`,
              description: `${summary}\n\n${step.verifyHint}`,
              side: targetEl ? 'bottom' : 'over',
              align: 'center',
              showButtons: ['previous', 'next', 'close'],
              onNextClick: () => {
                if (isLast) {
                  writeState(null)
                  setActiveTour(null)
                  destroyDriver()
                  setHubOpen(true)
                  return
                }
                const nextStep = roleSteps[stepIdx + 1]
                if (nextStep) launchSpotlight(nextStep, tourMode)
              },
              onPrevClick: () => {
                if (stepIdx <= 0) {
                  setHubOpen(true)
                  destroyDriver()
                  return
                }
                const prevStep = roleSteps[stepIdx - 1]
                if (prevStep) launchSpotlight(prevStep, tourMode)
              },
            },
          },
        ],
      })

      driverRef.current = d
      d.drive()
    },
    [pathname, router, destroyDriver, roleSteps, lang]
  )

  // Resume driver spotlight after route changes
  React.useEffect(() => {
    const stored = readState()
    if (!stored?.active) return
    const step = roleSteps.find((s) => s.id === stored.stepId)
    if (!step) return
    if (pathname === step.route && !driverRef.current) {
      setActiveTour(stored)
      launchSpotlight(step, stored.mode)
    }
  }, [pathname, roleSteps, launchSpotlight])

  // Global events from Dashboard / AppShell
  React.useEffect(() => {
    const onOpenHub = (e: Event) => {
      const detail = (e as CustomEvent)?.detail
      if (detail?.track) setSelectedTrack(detail.track)
      destroyDriver()
      setHubOpen(true)
    }
    const onStart = (e: Event) => {
      const detail = (e as CustomEvent)?.detail as StoredState | undefined
      const step = roleSteps.find((s) => s.id === detail?.stepId) || roleSteps[0]
      if (step) launchSpotlight(step, detail?.mode || 'live')
    }
    const onStop = () => {
      setActiveTour(null)
      destroyDriver()
    }
    window.addEventListener(OPEN_HUB_EVENT, onOpenHub)
    window.addEventListener(START_EVENT, onStart)
    window.addEventListener(STOP_EVENT, onStop)
    return () => {
      window.removeEventListener(OPEN_HUB_EVENT, onOpenHub)
      window.removeEventListener(START_EVENT, onStart)
      window.removeEventListener(STOP_EVENT, onStop)
    }
  }, [roleSteps, launchSpotlight, destroyDriver])

  const handleVerifyStep = async (stepId: string) => {
    setVerifyingId(stepId)
    setVerifyFeedback(null)
    try {
      const res = await api.tutorial.verifyStep(stepId, 'full-workflow')
      if (res?.data?.progress) setProgress(res.data.progress)
      const verified = Boolean(res?.data?.verified)
      setVerifyFeedback({
        stepId,
        ok: verified,
        msg: verified
          ? `Verified! ${res?.data?.detail || 'Step complete.'}`
          : `Not yet complete — ${res?.data?.detail || 'Perform the real action first.'}`,
      })
      if (verified) {
        const idx = roleSteps.findIndex((s) => s.id === stepId)
        if (idx >= 0 && idx < roleSteps.length - 1) {
          setSelectedStepId(roleSteps[idx + 1].id)
        }
      }
    } catch (err: any) {
      setVerifyFeedback({ stepId, ok: false, msg: err?.message || 'Verification failed.' })
    } finally {
      setVerifyingId(null)
    }
  }

  const handleSkipStep = async (stepId: string) => {
    const nextSkipped = Array.from(new Set([...(progress?.skippedSteps || []), stepId]))
    const idx = roleSteps.findIndex((s) => s.id === stepId)
    const nextId = idx >= 0 && idx < roleSteps.length - 1 ? roleSteps[idx + 1].id : stepId
    setSelectedStepId(nextId)
    try {
      const res = await api.tutorial.saveProgress({
        track: 'full-workflow',
        lang,
        currentStepId: nextId,
        skippedSteps: nextSkipped,
      })
      if (res?.data) setProgress(res.data)
    } catch {
      /* ignore */
    }
  }

  const handleReset = async () => {
    try {
      const res = await api.tutorial.reset('full-workflow')
      if (res?.data) setProgress(res.data)
      setVerifyFeedback(null)
      setSelectedStepId(roleSteps[0]?.id || 'company-setup')
    } catch {
      /* ignore */
    }
  }

  const handleToggleLang = async (nextLang: TutorialLang) => {
    setLang(nextLang)
    try {
      await api.tutorial.saveProgress({ track: 'full-workflow', lang: nextLang })
    } catch {
      /* ignore */
    }
  }

  const totalCount = roleSteps.length
  const completedCount = roleSteps.filter((s) => completedSet.has(s.id)).length
  const pct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0
  const activeStepObj = activeTour ? roleSteps.find((s) => s.id === activeTour.stepId) : null

  return (
    <>
      {/* Floating bottom-left controller while driver.js live guide is active */}
      {activeTour && !hubOpen && activeStepObj && (
        <div className="fixed bottom-4 left-4 z-[10000] flex flex-wrap items-center gap-2 rounded-2xl border border-indigo-200 bg-white/95 px-3.5 py-2.5 shadow-xl backdrop-blur-sm">
          <div className="flex items-center gap-2 pr-1">
            <Sparkles className="size-4 text-indigo-600" />
            <div className="flex flex-col">
              <span className="text-[11px] font-bold text-slate-900">
                {activeStepObj.order}. {lang === 'fr' ? activeStepObj.titleFr : activeStepObj.title}
              </span>
              <span className="text-[10px] text-slate-500">
                {activeTour.mode === 'sandbox' ? 'Sandbox Mode' : 'Live Setup Mode'}
              </span>
            </div>
          </div>

          {activeStepObj.id === 'employee-create' && (
            <button
              type="button"
              onClick={async () => {
                if (!document.querySelector('[role="dialog"]')) {
                  const btn =
                    (document.querySelector('[data-tour="add-employee-btn"]') as HTMLButtonElement | null) ||
                    findButtonByText(/quick add|add employee/i)
                  btn?.click()
                  await sleep(400)
                }
                fillSampleEmployeeForm(countryCode)
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
            >
              <Wand2 className="size-3" /> Fill Example
            </button>
          )}

          <button
            type="button"
            onClick={() => handleVerifyStep(activeStepObj.id)}
            disabled={verifyingId === activeStepObj.id}
            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            <ShieldCheck className="size-3" /> {verifyingId === activeStepObj.id ? 'Checking…' : 'Verify'}
          </button>

          <button
            type="button"
            onClick={() => {
              destroyDriver()
              setHubOpen(true)
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
          >
            <BookOpen className="size-3" /> Hub
          </button>

          <button
            type="button"
            onClick={() => {
              writeState(null)
              setActiveTour(null)
              destroyDriver()
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
          >
            <Square className="size-3 fill-rose-600" /> Stop
          </button>
        </div>
      )}

      {/* Large Responsive Tutorial Hub Modal */}
      {hubOpen && (
        <div
          className="fixed inset-0 z-[9990] flex items-center justify-center bg-slate-900/45 p-3 backdrop-blur-xs md:p-6"
          onClick={() => setHubOpen(false)}
        >
          <div
            className="flex h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-indigo-600 via-indigo-700 to-violet-700 px-5 py-3.5 text-white">
              <div className="flex items-center gap-3">
                <div className="flex size-9 items-center justify-center rounded-xl bg-white/15">
                  <BookOpen className="size-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold leading-tight">
                    {lang === 'fr' ? 'Guide interactif HRMS HRYantra' : 'HRYantra HRMS Interactive Tutorial & Guide'}
                  </h2>
                  <p className="text-[11px] text-indigo-100">
                    {lang === 'fr'
                      ? `Configuration en direct · Pack pays: ${countryCode} (${progress?.currency || 'XAF'}) · ${progress?.timeZone || 'Africa/Douala'}`
                      : `Live guided workflow · Country Pack: ${countryCode} (${progress?.currency || 'XAF'}) · ${progress?.timeZone || 'Africa/Douala'}`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {/* EN / FR Switch */}
                <div className="inline-flex items-center rounded-lg border border-white/25 bg-white/10 p-0.5 text-[11px] font-bold">
                  <Globe2 className="mx-1.5 size-3.5 text-indigo-100" />
                  <button
                    type="button"
                    onClick={() => handleToggleLang('en')}
                    className={`rounded-md px-2 py-0.5 ${lang === 'en' ? 'bg-white text-indigo-700' : 'text-white/90 hover:bg-white/10'}`}
                  >
                    EN
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleLang('fr')}
                    className={`rounded-md px-2 py-0.5 ${lang === 'fr' ? 'bg-white text-indigo-700' : 'text-white/90 hover:bg-white/10'}`}
                  >
                    FR
                  </button>
                </div>

                {/* Mode toggle */}
                <div className="hidden items-center rounded-lg border border-white/25 bg-white/10 p-0.5 text-[11px] font-semibold sm:inline-flex">
                  <button
                    type="button"
                    onClick={() => setMode('live')}
                    className={`rounded-md px-2.5 py-0.5 ${mode === 'live' ? 'bg-white text-indigo-700' : 'text-white/90'}`}
                  >
                    Live Setup
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('sandbox')}
                    className={`rounded-md px-2.5 py-0.5 ${mode === 'sandbox' ? 'bg-white text-indigo-700' : 'text-white/90'}`}
                  >
                    Sandbox Guide
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setHubOpen(false)}
                  aria-label="Close tutorial hub"
                  className="rounded-lg p-1.5 text-white/80 hover:bg-white/15 hover:text-white"
                >
                  <X className="size-5" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex min-h-0 flex-1 flex-col md:flex-row">
              {/* Left Sidebar Tracks */}
              <aside className="w-full shrink-0 overflow-y-auto border-b border-slate-200 bg-slate-50/80 p-3 md:w-64 md:border-r md:border-b-0">
                <div className="relative mb-3">
                  <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={lang === 'fr' ? 'Rechercher une étape…' : 'Search topics or routes…'}
                    className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-8 text-xs text-slate-800 outline-none focus:border-indigo-400"
                  />
                </div>

                <div className="flex gap-1.5 overflow-x-auto md:flex-col md:overflow-visible">
                  {visibleTracks.map((track) => {
                    const active = selectedTrack === track.id
                    const trackSteps =
                      track.id === 'full-workflow'
                        ? roleSteps
                        : roleSteps.filter((s) => s.track === track.id)
                    const done = trackSteps.filter((s) => completedSet.has(s.id)).length
                    return (
                      <button
                        key={track.id}
                        type="button"
                        onClick={() => {
                          setSelectedTrack(track.id)
                          if (trackSteps[0]) setSelectedStepId(trackSteps[0].id)
                        }}
                        className={`flex shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                          active
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : 'text-slate-700 hover:bg-white hover:shadow-2xs'
                        }`}
                      >
                        <span className="truncate">{lang === 'fr' ? track.labelFr : track.label}</span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                            active ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-600'
                          }`}
                        >
                          {done}/{trackSteps.length}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </aside>

              {/* Main Content */}
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4 md:p-5">
                {/* Interactive Workflow Diagram Strip */}
                <div className="mb-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      {lang === 'fr' ? 'Flux interactif (cliquez sur une étape)' : 'Interactive Workflow Diagram (click any step)'}
                    </span>
                    <button
                      type="button"
                      onClick={loadProgress}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline"
                    >
                      <RefreshCw className={`size-3 ${loadingProgress ? 'animate-spin' : ''}`} />
                      Refresh live status
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {filteredSteps.map((s) => {
                      const isDone = completedSet.has(s.id)
                      const isSkipped = skippedSet.has(s.id)
                      const isSelected = selectedStep?.id === s.id
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => {
                            setSelectedStepId(s.id)
                            setVerifyFeedback(null)
                          }}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                            isSelected
                              ? 'border-indigo-600 bg-indigo-50 text-indigo-800 ring-1 ring-indigo-500'
                              : isDone
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                : isSkipped
                                  ? 'border-amber-200 bg-amber-50 text-amber-800'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {isDone ? (
                            <CheckCircle2 className="size-3.5 text-emerald-600" />
                          ) : isSkipped ? (
                            <SkipForward className="size-3.5 text-amber-600" />
                          ) : (
                            <Circle className="size-3.5 text-slate-300" />
                          )}
                          <span>{s.order}. {lang === 'fr' ? s.titleFr : s.title}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Selected Step Details */}
                {selectedStep && (
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="mb-1.5 flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-bold text-indigo-700">
                            STEP {selectedStep.order} OF {HRMS_WORKFLOW_STEPS.length}
                          </span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-600">
                            {selectedStep.route}
                          </span>
                          {completedSet.has(selectedStep.id) ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                              <CheckCircle2 className="size-3" /> Verified in DB
                            </span>
                          ) : (
                            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                              Pending Verification
                            </span>
                          )}
                        </div>
                        <h3 className="text-lg font-bold text-slate-900">
                          {lang === 'fr' ? selectedStep.titleFr : selectedStep.title}
                        </h3>
                        <p className="mt-0.5 text-sm text-slate-600">
                          {lang === 'fr' ? selectedStep.summaryFr : selectedStep.summary}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => launchSpotlight(selectedStep, mode)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-indigo-700"
                        >
                          <PlayCircle className="size-4" />
                          {lang === 'fr' ? selectedStep.actionLabelFr : selectedStep.actionLabel}
                        </button>
                        {selectedStep.secondaryRoute && (
                          <button
                            type="button"
                            onClick={() => {
                              setHubOpen(false)
                              router.push(selectedStep.secondaryRoute!)
                            }}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <ExternalLink className="size-3.5" /> Open {selectedStep.secondaryRoute}
                          </button>
                        )}
                      </div>
                    </div>

                    {progress?.checks?.[selectedStep.id] && (
                      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-700">
                        <strong className="text-slate-900">Live Workspace Status:</strong>{' '}
                        {progress.checks[selectedStep.id].detail}
                      </div>
                    )}

                    {verifyFeedback?.stepId === selectedStep.id && (
                      <div
                        className={`mt-3 rounded-xl border px-3.5 py-2 text-xs font-medium ${
                          verifyFeedback.ok
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-amber-200 bg-amber-50 text-amber-900'
                        }`}
                      >
                        {verifyFeedback.msg}
                      </div>
                    )}

                    {/* Instructions */}
                    <div className="mt-4">
                      <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                        {lang === 'fr' ? 'Instructions étape par étape' : 'Step-by-step instructions'}
                      </h4>
                      <ol className="space-y-2">
                        {selectedStep.instructions.map((line, i) => (
                          <li key={i} className="flex items-start gap-2.5 text-sm text-slate-700">
                            <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[11px] font-bold text-indigo-700">
                              {i + 1}
                            </span>
                            <span>{line}</span>
                          </li>
                        ))}
                      </ol>
                    </div>

                    {/* Country-pack specific notes (Cameroon / India) */}
                    {selectedStep.countryNotes && (
                      <div className="mt-4 grid gap-3 sm:grid-cols-2">
                        {Object.entries(selectedStep.countryNotes).map(([code, items]) => (
                          <div
                            key={code}
                            className={`rounded-xl border p-3 ${
                              code === countryCode
                                ? 'border-indigo-300 bg-indigo-50/60'
                                : 'border-slate-200 bg-slate-50/60'
                            }`}
                          >
                            <div className="mb-1.5 flex items-center gap-2 text-xs font-bold text-slate-800">
                              <span>{code === 'CM' ? 'Cameroon (CM)' : code === 'IN' ? 'India (IN)' : code}</span>
                              {code === countryCode && (
                                <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[9px] uppercase text-white">
                                  Active Pack
                                </span>
                              )}
                            </div>
                            <ul className="space-y-1 text-xs text-slate-600">
                              {items.map((item, idx) => (
                                <li key={idx}>• {item}</li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Detailed 10-step onboarding guide when viewing Employee Creation */}
                    {(selectedStep.id === 'employee-create' || selectedStep.id === 'onboarding') && (
                      <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3.5">
                        <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-indigo-800">
                          10-Step Detailed Employee Onboarding Checklist
                        </h4>
                        <div className="grid gap-1.5 sm:grid-cols-2">
                          {ONBOARDING_DEEP_GUIDE.map((g) => (
                            <div key={g.step} className="rounded-lg bg-white px-2.5 py-1.5 text-xs border border-indigo-100">
                              <strong className="text-indigo-700">{g.step}. {g.title}:</strong>{' '}
                              <span className="text-slate-600">{g.detail}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Step Footer Actions */}
                    <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const idx = roleSteps.findIndex((s) => s.id === selectedStep.id)
                            if (idx > 0) setSelectedStepId(roleSteps[idx - 1].id)
                          }}
                          disabled={roleSteps.findIndex((s) => s.id === selectedStep.id) <= 0}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-40"
                        >
                          <ArrowLeft className="size-3.5" /> Previous
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSkipStep(selectedStep.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                        >
                          <SkipForward className="size-3.5" /> Skip
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleVerifyStep(selectedStep.id)}
                          disabled={verifyingId === selectedStep.id}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                        >
                          <ShieldCheck className="size-3.5" />
                          {verifyingId === selectedStep.id ? 'Verifying…' : 'Verify Real Completion'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const idx = roleSteps.findIndex((s) => s.id === selectedStep.id)
                            if (idx >= 0 && idx < roleSteps.length - 1) setSelectedStepId(roleSteps[idx + 1].id)
                          }}
                          disabled={roleSteps.findIndex((s) => s.id === selectedStep.id) >= roleSteps.length - 1}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
                        >
                          Next <ArrowRight className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Bottom Progress Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <div className="flex min-w-[220px] flex-1 items-center gap-3">
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-emerald-500 transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="shrink-0 text-xs font-bold text-slate-700">
                  {completedCount}/{totalCount} verified ({pct}%)
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  <RotateCcw className="size-3.5" /> Reset Progress
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextPending =
                      roleSteps.find((s) => !completedSet.has(s.id) && !skippedSet.has(s.id)) ||
                      selectedStep ||
                      roleSteps[0]
                    if (nextPending) launchSpotlight(nextPending, mode)
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
                >
                  <PlayCircle className="size-3.5" /> Resume Tutorial
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
