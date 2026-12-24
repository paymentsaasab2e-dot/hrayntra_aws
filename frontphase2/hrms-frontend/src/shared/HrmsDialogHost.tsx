'use client'

import * as React from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  MessageSquareText,
  Trash2,
  X,
} from 'lucide-react'

type DialogKind = 'confirm' | 'alert' | 'prompt'
type DialogTone = 'info' | 'warning' | 'danger' | 'success'

interface DialogRequest {
  id: number
  kind: DialogKind
  title?: string
  message: string
  tone?: DialogTone
  confirmLabel?: string
  cancelLabel?: string
  defaultValue?: string
  placeholder?: string
  resolve: (value: any) => void
}

type Listener = (req: DialogRequest | null) => void

let queue: DialogRequest[] = []
let active: DialogRequest | null = null
let seq = 1
const listeners = new Set<Listener>()

function notify() {
  for (const fn of listeners) fn(active)
}

function enqueue(req: Omit<DialogRequest, 'id'>) {
  const full: DialogRequest = { ...req, id: seq++ }
  if (!active) {
    active = full
    notify()
  } else {
    queue.push(full)
  }
}

function closeActive(value: any) {
  const current = active
  active = queue.shift() || null
  notify()
  current?.resolve(value)
}

function inferMeta(kind: DialogKind, message: string): {
  title: string
  tone: DialogTone
  confirmLabel: string
} {
  const m = String(message || '')
  const lower = m.toLowerCase()

  if (kind === 'alert') {
    if (/fail|error|cannot|could not|invalid|must |denied|missing/.test(lower)) {
      return { title: 'Action Required', tone: 'danger', confirmLabel: 'OK' }
    }
    if (/loading|wait|try again|please |no rows|no file/.test(lower)) {
      return { title: 'Notice', tone: 'warning', confirmLabel: 'Got it' }
    }
    if (/success|saved|created|updated|completed|done/.test(lower)) {
      return { title: 'Done', tone: 'success', confirmLabel: 'OK' }
    }
    return { title: 'Notice', tone: 'info', confirmLabel: 'OK' }
  }

  if (kind === 'prompt') {
    return { title: 'Input Required', tone: 'info', confirmLabel: 'Submit' }
  }

  // confirm
  if (/\b(delete|remove|revoke|withdraw|cannot be undone)\b/.test(lower)) {
    return {
      title: /\brevoke\b/.test(lower)
        ? 'Confirm Revocation'
        : /\bwithdraw\b/.test(lower)
          ? 'Withdraw Request'
          : 'Confirm Deletion',
      tone: 'danger',
      confirmLabel: /\brevoke\b/.test(lower)
        ? 'Revoke'
        : /\bwithdraw\b/.test(lower)
          ? 'Withdraw'
          : 'Delete',
    }
  }
  if (/\b(closure|close |lock|replace|publish|start |archive|reset)\b/.test(lower)) {
    return {
      title: /\bclosure\b/.test(lower)
        ? 'Run Attendance Auto-Closure'
        : /\bpublish\b/.test(lower)
          ? 'Confirm Publish'
          : /\breplace\b/.test(lower)
            ? 'Replace Lines'
            : /\bclose\b/.test(lower)
              ? 'Close Cycle'
              : 'Confirm Action',
      tone: 'warning',
      confirmLabel: /\bclosure\b/.test(lower)
        ? 'Run Closure'
        : /\bpublish\b/.test(lower)
          ? 'Publish'
          : /\breplace\b/.test(lower)
            ? 'Replace'
            : /\bclose\b/.test(lower)
              ? 'Close'
              : 'Continue',
    }
  }
  return { title: 'Please Confirm', tone: 'info', confirmLabel: 'Confirm' }
}

export function hrmsConfirm(
  message: string,
  opts?: { title?: string; tone?: DialogTone; confirmLabel?: string; cancelLabel?: string }
): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false)
  return new Promise<boolean>((resolve) => {
    enqueue({
      kind: 'confirm',
      message: String(message ?? ''),
      title: opts?.title,
      tone: opts?.tone,
      confirmLabel: opts?.confirmLabel,
      cancelLabel: opts?.cancelLabel,
      resolve,
    })
  })
}

export function hrmsAlert(
  message: string,
  opts?: { title?: string; tone?: DialogTone; confirmLabel?: string }
): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve()
  return new Promise<void>((resolve) => {
    enqueue({
      kind: 'alert',
      message: String(message ?? ''),
      title: opts?.title,
      tone: opts?.tone,
      confirmLabel: opts?.confirmLabel,
      resolve: () => resolve(),
    })
  })
}

export function hrmsPrompt(
  message: string,
  defaultValue = '',
  opts?: { title?: string; placeholder?: string; confirmLabel?: string; cancelLabel?: string }
): Promise<string | null> {
  if (typeof window === 'undefined') return Promise.resolve(null)
  return new Promise<string | null>((resolve) => {
    enqueue({
      kind: 'prompt',
      message: String(message ?? ''),
      defaultValue: String(defaultValue ?? ''),
      title: opts?.title,
      placeholder: opts?.placeholder,
      confirmLabel: opts?.confirmLabel,
      cancelLabel: opts?.cancelLabel,
      resolve,
    })
  })
}

const TONE_STYLES: Record<
  DialogTone,
  {
    headerBg: string
    iconBg: string
    btnBg: string
    border: string
    Icon: typeof Info
  }
> = {
  danger: {
    headerBg: 'from-white via-rose-50/60 to-orange-50/30 border-rose-100/80',
    iconBg: 'from-rose-500 to-red-600 shadow-rose-500/25',
    btnBg: 'bg-gradient-to-r from-rose-500 to-red-600 hover:from-rose-600 hover:to-red-700 text-white shadow-md shadow-rose-500/20',
    border: 'border-rose-100/80',
    Icon: Trash2,
  },
  warning: {
    headerBg: 'from-white via-amber-50/60 to-orange-50/30 border-amber-100/80',
    iconBg: 'from-amber-500 to-orange-500 shadow-amber-500/25',
    btnBg: 'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white shadow-md shadow-amber-500/20',
    border: 'border-amber-100/80',
    Icon: AlertTriangle,
  },
  success: {
    headerBg: 'from-white via-emerald-50/60 to-teal-50/30 border-emerald-100/80',
    iconBg: 'from-emerald-500 to-teal-600 shadow-emerald-500/25',
    btnBg: 'bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white shadow-md shadow-emerald-500/20',
    border: 'border-emerald-100/80',
    Icon: CheckCircle2,
  },
  info: {
    headerBg: 'from-white via-indigo-50/55 to-violet-50/35 border-indigo-100/70',
    iconBg: 'from-blue-500 to-indigo-600 shadow-blue-500/25',
    btnBg: 'bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-600 hover:to-indigo-700 text-white shadow-md shadow-indigo-500/25',
    border: 'border-indigo-100/80',
    Icon: Info,
  },
}

export function HrmsDialogHost() {
  const [mounted, setMounted] = React.useState(false)
  const [req, setReq] = React.useState<DialogRequest | null>(active)
  const [inputVal, setInputVal] = React.useState('')
  const confirmRef = React.useRef<HTMLButtonElement | null>(null)
  const inputRef = React.useRef<HTMLInputElement | null>(null)

  React.useEffect(() => {
    setMounted(true)
    const listener: Listener = (next) => {
      setReq(next)
      setInputVal(next?.defaultValue ?? '')
    }
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }, [])

  React.useEffect(() => {
    if (!req) return
    const timer = window.setTimeout(() => {
      if (req.kind === 'prompt') inputRef.current?.focus()
      else confirmRef.current?.focus()
    }, 20)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeActive(req.kind === 'confirm' ? false : req.kind === 'prompt' ? null : undefined)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('keydown', onKey)
    }
  }, [req])

  if (!mounted || !req || typeof document === 'undefined') return null

  const inferred = inferMeta(req.kind, req.message)
  const tone = req.tone || inferred.tone
  const title = req.title || inferred.title
  const confirmLabel = req.confirmLabel || inferred.confirmLabel
  const cancelLabel = req.cancelLabel || 'Cancel'
  const style = TONE_STYLES[tone]
  const Icon = req.kind === 'prompt' ? MessageSquareText : style.Icon

  const handleCancel = () => {
    closeActive(req.kind === 'confirm' ? false : req.kind === 'prompt' ? null : undefined)
  }

  const handleConfirm = () => {
    if (req.kind === 'confirm') closeActive(true)
    else if (req.kind === 'prompt') closeActive(inputVal)
    else closeActive(undefined)
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
      data-hrms-dialog={req.kind}
    >
      <div
        className="absolute inset-0 bg-slate-900/35 backdrop-blur-[2px]"
        onClick={handleCancel}
        aria-hidden
      />
      <div
        role={req.kind === 'alert' ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        className={`relative w-full max-w-[460px] overflow-hidden rounded-2xl border ${style.border} bg-white shadow-[0_24px_60px_-16px_rgba(15,23,42,0.32)]`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`flex items-start justify-between gap-3 border-b bg-gradient-to-br px-6 py-4 ${style.headerBg}`}>
          <div className="flex min-w-0 items-center gap-3">
            <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-lg ${style.iconBg}`}>
              <Icon size={19} />
            </div>
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold tracking-tight text-slate-900">{title}</h3>
              <p className="text-[11px] font-medium text-slate-500">HRMS Workspace</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            className="rounded-full p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close dialog"
          >
            <X size={16} />
          </button>
        </div>

        <div className="px-6 py-5 space-y-3">
          <p className="whitespace-pre-line text-sm leading-relaxed text-slate-600">{req.message}</p>
          {req.kind === 'prompt' && (
            <input
              ref={inputRef}
              type="text"
              value={inputVal}
              onChange={(e) => setInputVal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleConfirm()
              }}
              placeholder={req.placeholder || 'Enter value…'}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-indigo-400 focus:bg-white focus:ring-2 focus:ring-indigo-500/20"
            />
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50/70 px-6 py-3.5">
          {req.kind !== 'alert' && (
            <button
              type="button"
              onClick={handleCancel}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
            >
              {cancelLabel}
            </button>
          )}
          <button
            ref={confirmRef}
            type="button"
            onClick={handleConfirm}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${style.btnBg}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
