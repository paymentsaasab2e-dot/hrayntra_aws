"use client"
import * as React from 'react'
import { RATING_LABELS } from '../types'

export function RatingPicker({
  value,
  onChange,
  disabled,
}: {
  value: number
  onChange: (value: number) => void
  disabled?: boolean
}) {
  return (
    <div className="grid grid-cols-5 gap-2">
      {[1, 2, 3, 4, 5].map((n) => {
        const active = value === n
        return (
          <button
            key={n}
            type="button"
            disabled={disabled}
            onClick={() => onChange(n)}
            className={`rounded-lg border px-2 py-2.5 text-center transition-colors ${
              active
                ? 'border-ds-brand-navy bg-ds-brand-navy text-white'
                : 'border-ds-neutral-200 bg-white text-ds-neutral-700 hover:border-ds-brand-navy/40'
            } disabled:opacity-50`}
          >
            <div className="text-lg font-bold leading-none">{n}</div>
            <div className="mt-1 text-[10px] leading-tight">{RATING_LABELS[n]}</div>
          </button>
        )
      })}
    </div>
  )
}

export function RatingBadge({ rating }: { rating: number }) {
  return (
    <span className="rounded border bg-white px-2 py-0.5 text-ds-caption">
      {rating}/5 · {RATING_LABELS[Math.round(rating)] || ''}
    </span>
  )
}
