"use client"
import * as React from 'react'
import { Button } from '@hryantra/ui'

export function ModalShell({
  title,
  subtitle,
  onClose,
  children,
  maxWidth = 'max-w-xl',
}: {
  title: string
  subtitle?: string
  onClose: () => void
  children: React.ReactNode
  maxWidth?: string
}) {
  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-ds-brand-navy/40 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className={`bg-white rounded-xl shadow-xl w-full ${maxWidth} mx-4 p-6 max-h-[90vh] overflow-y-auto`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <h3 className="text-ds-heading-sm font-bold text-ds-brand-navy">{title}</h3>
            {subtitle && <p className="text-ds-body-sm text-ds-neutral-500 mt-0.5">{subtitle}</p>}
          </div>
          <Button variant="outline" size="sm" onClick={onClose} type="button">
            Close
          </Button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <label className="text-xs font-semibold text-ds-neutral-500 uppercase tracking-wide mb-1 block">
      {children}
    </label>
  )
}
