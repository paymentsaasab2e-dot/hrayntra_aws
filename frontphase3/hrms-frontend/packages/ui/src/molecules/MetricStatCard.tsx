"use client"

import * as React from 'react'
import { cn } from '../utils'

export type MetricStatTone = 'blue' | 'mint' | 'rose' | 'lavender' | 'amber' | 'indigo'

const TONE_STYLES: Record<
  MetricStatTone,
  { card: string; label: string; iconWrap: string; icon: string; subtitle?: string }
> = {
  blue: {
    card: 'ph2-kpi-card border-transparent hover:border-[#3867FF]/30',
    label: 'text-slate-500',
    iconWrap: 'bg-[#eef2ff] border-[#3867ff]/20 text-[#3867ff]',
    icon: 'text-[#3867ff]',
    subtitle: 'text-slate-500',
  },
  mint: {
    card: 'ph2-kpi-card border-transparent hover:border-emerald-300/50',
    label: 'text-slate-500',
    iconWrap: 'bg-emerald-50 border-emerald-100 text-emerald-600',
    icon: 'text-emerald-600',
    subtitle: 'text-emerald-600 font-semibold',
  },
  rose: {
    card: 'ph2-kpi-card border-transparent hover:border-rose-300/50',
    label: 'text-slate-500',
    iconWrap: 'bg-rose-50 border-rose-100 text-rose-600',
    icon: 'text-rose-600',
    subtitle: 'text-rose-600 font-semibold',
  },
  lavender: {
    card: 'ph2-kpi-card border-transparent hover:border-[#7864FF]/30',
    label: 'text-slate-500',
    iconWrap: 'bg-[#ece8ff] border-[#7864ff]/20 text-[#7864ff]',
    icon: 'text-[#7864ff]',
    subtitle: 'text-slate-500',
  },
  amber: {
    card: 'ph2-kpi-card border-transparent hover:border-amber-300/50',
    label: 'text-slate-500',
    iconWrap: 'bg-amber-50 border-amber-100 text-amber-600',
    icon: 'text-amber-600',
    subtitle: 'text-amber-600 font-semibold',
  },
  indigo: {
    card: 'ph2-kpi-card border-transparent hover:border-[#7864FF]/30',
    label: 'text-slate-500',
    iconWrap: 'bg-[#eef2ff] border-[#7864ff]/20 text-[#3867ff]',
    icon: 'text-[#3867ff]',
    subtitle: 'text-[#7864ff] font-semibold',
  },
}

export interface MetricStatCardProps {
  label: string
  value: string | number
  subtitle?: string
  tone?: MetricStatTone
  icon: React.ComponentType<{ className?: string }>
  className?: string
  subtitleClassName?: string
  compact?: boolean
  onClick?: () => void
  active?: boolean
}

export function MetricStatCard({
  label,
  value,
  subtitle,
  tone = 'blue',
  icon: Icon,
  className,
  subtitleClassName,
  compact = false,
  onClick,
  active = false,
}: MetricStatCardProps) {
  const styles = TONE_STYLES[tone]

  return (
    <div
      onClick={onClick}
      className={cn(
        'relative flex items-center justify-between overflow-hidden rounded-xl border transition-all duration-150',
        compact ? 'min-h-[64px] px-3.5 py-2.5' : 'min-h-[76px] p-4',
        'shadow-[0_1px_2px_rgba(0,0,0,0.03)]',
        styles.card,
        onClick && 'cursor-pointer hover:shadow-xs active:scale-[0.99]',
        active && 'ring-2 ring-[#3867FF]/40 border-[#3867FF]/50 bg-[#eef2ff]/60',
        className
      )}
    >
      <div className="min-w-0 pr-3">
        <p className={cn('text-[11px] font-bold uppercase tracking-[0.08em]', styles.label)}>{label}</p>
        <div className="flex items-baseline gap-2 mt-1">
          <p className="text-2xl font-black leading-none tracking-tight text-slate-900">{value}</p>
          {subtitle && (
            <p className={cn('text-[11px] font-medium leading-none truncate', styles.subtitle, subtitleClassName)}>{subtitle}</p>
          )}
        </div>
      </div>
      <div
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-lg border shadow-2xs',
          styles.iconWrap
        )}
      >
        <Icon className={cn('size-4 stroke-[2.2]', styles.icon)} />
      </div>
    </div>
  )
}
