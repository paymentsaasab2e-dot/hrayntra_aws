"use client"

import * as React from 'react'
import { createPortal } from 'react-dom'
import { X, type LucideIcon } from 'lucide-react'

type Props = {
  open: boolean
  onClose: () => void
  title: React.ReactNode
  subtitle?: React.ReactNode
  icon?: LucideIcon
  footer?: React.ReactNode
  children: React.ReactNode
  size?: 'md' | 'lg' | 'xl'
}

const SIZE_CLASS = {
  md: 'max-w-[520px]',
  lg: 'max-w-[680px]',
  xl: 'max-w-[820px]',
}

export function HrmsPopupShell({
  open,
  onClose,
  title,
  subtitle,
  icon: Icon,
  footer,
  children,
  size = 'lg',
}: Props) {
  const [mounted, setMounted] = React.useState(false)

  React.useEffect(() => {
    setMounted(true)
  }, [])

  React.useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!mounted || !open || typeof document === 'undefined') return null

  return createPortal(
    <div
      className="fixed inset-0 z-[220] flex items-center justify-center p-4 sm:p-6"
      data-hrms-popup="modal"
    >
      <div
        className="absolute inset-0 bg-slate-900/35 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        className={`relative z-10 flex w-full ${SIZE_CLASS[size]} max-h-[90vh] flex-col overflow-hidden rounded-2xl border border-indigo-100/80 bg-white shadow-[0_24px_60px_-16px_rgba(15,23,42,0.32)]`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-indigo-100/60 bg-gradient-to-br from-white via-indigo-50/50 to-violet-50/35 px-6 py-4">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {Icon ? (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-lg shadow-blue-500/25">
                <Icon size={19} />
              </div>
            ) : null}
            <div className="min-w-0">
              <h2 className="text-[17px] font-bold tracking-tight text-slate-900">{title}</h2>
              {subtitle ? <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p> : null}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto bg-gradient-to-b from-slate-50/80 via-indigo-50/20 to-white px-6 py-5">
          {children}
        </div>
        {footer ? (
          <div className="flex shrink-0 items-center justify-end gap-3 border-t border-indigo-100/50 bg-gradient-to-r from-white via-slate-50/80 to-indigo-50/30 px-6 py-4">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body
  )
}
