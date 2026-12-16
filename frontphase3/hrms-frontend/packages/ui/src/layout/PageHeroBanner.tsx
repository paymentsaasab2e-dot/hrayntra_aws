"use client"

import * as React from 'react'
import { cn } from '../utils'

export interface PageHeroBannerProps {
  eyebrow?: string
  title: React.ReactNode
  description?: React.ReactNode
  badge?: string
  actions?: React.ReactNode
  compact?: boolean
  className?: string
  variant?: 'clean' | 'mesh'
  /** Optional icon shown in Phase 2 gradient title tile */
  icon?: React.ReactNode
}

export function PageHeroBanner({
  eyebrow,
  title,
  description,
  badge,
  actions,
  compact = false,
  className,
  variant = 'clean',
  icon,
}: PageHeroBannerProps) {
  if (variant === 'clean') {
    return (
      <div className={cn('flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between py-1 shrink-0', className)}>
        <div className="min-w-0 flex-1 flex items-center gap-2.5 sm:gap-3">
          {icon ? (
            <div className="hry-title-icon flex h-9 w-9 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-2xl text-white ring-1 ring-white/30">
              {icon}
            </div>
          ) : null}
          <div className="min-w-0">
            {eyebrow ? (
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#7864ff]">
                {eyebrow}
              </p>
            ) : null}
            <div className="flex items-center gap-3 mt-0.5">
              <h1 className="text-xl sm:text-[1.4rem] font-semibold tracking-tight text-[#101B35] leading-none">
                {title}
              </h1>
              {badge ? (
                <span className="inline-flex items-center rounded-full border border-white/70 bg-white/80 px-2.5 py-0.5 text-[11px] font-bold text-slate-600 shadow-sm">
                  {badge}
                </span>
              ) : null}
            </div>
            {description ? (
              <p className="mt-1 max-w-2xl text-sm font-medium leading-relaxed text-slate-500">
                {description}
              </p>
            ) : null}
          </div>
        </div>

        {actions ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2.5 sm:justify-end">
            {actions}
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-2xl border border-white/50 shrink-0',
        'bg-gradient-to-br from-[#101b35] via-[#132046] to-[#1e1b4b]',
        'shadow-[0_18px_44px_-24px_rgba(16,27,53,0.4)]',
        compact ? 'px-5 py-4 md:px-6 md:py-5' : 'px-6 py-6 md:px-8 md:py-7',
        className
      )}
    >
      <div
        className="pointer-events-none absolute -right-20 -top-20 size-56 rounded-full bg-[#3867ff]/25 blur-3xl"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -bottom-16 left-1/3 size-40 rounded-full bg-[#7864ff]/20 blur-3xl"
        aria-hidden
      />

      <div className="relative z-10 flex min-h-[64px] flex-col gap-4 sm:min-h-0 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1 pr-2">
          {eyebrow ? (
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#a5b4fc]">
              {eyebrow}
            </p>
          ) : null}
          <h1 className="mt-1 text-xl font-bold tracking-tight text-white sm:text-2xl md:text-[26px] md:leading-tight">
            {title}
          </h1>
          {description ? (
            <p className="mt-1 max-w-2xl text-sm font-medium leading-relaxed text-slate-300">
              {description}
            </p>
          ) : null}
          {badge ? (
            <span className="mt-2.5 inline-flex items-center rounded-full border border-white/15 bg-white/10 px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider text-slate-200 backdrop-blur-sm">
              {badge}
            </span>
          ) : null}
        </div>

        {actions ? (
          <div
            className={cn(
              'flex shrink-0 flex-wrap items-center gap-2 sm:justify-end',
              '[&_button]:!border-white [&_button]:!bg-white [&_button]:!text-slate-900',
              '[&_button]:shadow-sm [&_button]:hover:!bg-slate-100 [&_button]:hover:!text-slate-900',
              '[&_button_svg]:!text-slate-900'
            )}
          >
            {actions}
          </div>
        ) : null}
      </div>
    </div>
  )
}
