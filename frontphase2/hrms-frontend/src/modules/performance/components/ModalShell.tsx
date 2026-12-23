"use client"
import * as React from 'react'
import { HrmsPopupShell } from '@/shared/HrmsPopupShell'

export function ModalShell({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string
  subtitle?: string
  onClose: () => void
  children: React.ReactNode
  maxWidth?: string
}) {
  const size = maxWidth?.includes('4xl') || maxWidth?.includes('3xl') ? 'xl' : 'lg'
  return (
    <HrmsPopupShell open title={title} subtitle={subtitle} onClose={onClose} size={size}>
      {children}
    </HrmsPopupShell>
  )
}

export function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <label className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1 block">
      {children}
    </label>
  )
}
