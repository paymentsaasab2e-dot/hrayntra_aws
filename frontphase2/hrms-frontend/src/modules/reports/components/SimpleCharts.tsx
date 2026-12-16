'use client'

import * as React from 'react'

type Point = { label: string; value: number; secondary?: number }

const COLORS = ['#4f46e5', '#059669', '#d97706', '#e11d48', '#0891b2', '#7c3aed', '#64748b']

export function TrendAreaChart({
  points,
  height = 160,
  color = '#4f46e5',
  formatValue = (v: number) => String(v),
  secondaryLabel,
}: {
  points: Point[]
  height?: number
  color?: string
  formatValue?: (v: number) => string
  secondaryLabel?: string
}) {
  const width = 560
  const pad = { t: 12, r: 12, b: 28, l: 36 }
  const innerW = width - pad.l - pad.r
  const innerH = height - pad.t - pad.b
  const max = Math.max(1, ...points.map((p) => Math.max(p.value, p.secondary || 0)))
  const coords = points.map((p, i) => {
    const x = pad.l + (points.length <= 1 ? innerW / 2 : (i / (points.length - 1)) * innerW)
    const y = pad.t + innerH - (p.value / max) * innerH
    return { x, y, ...p }
  })
  const line = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x},${c.y}`).join(' ')
  const area =
    coords.length > 0
      ? `${line} L${coords[coords.length - 1].x},${pad.t + innerH} L${coords[0].x},${pad.t + innerH} Z`
      : ''

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full min-w-[320px]" role="img">
        {[0, 0.5, 1].map((t) => {
          const y = pad.t + innerH * (1 - t)
          return (
            <g key={t}>
              <line x1={pad.l} x2={width - pad.r} y1={y} y2={y} stroke="#e2e8f0" strokeWidth={1} />
              <text x={pad.l - 6} y={y + 3} textAnchor="end" className="fill-slate-400" fontSize={9}>
                {formatValue(Math.round(max * t))}
              </text>
            </g>
          )
        })}
        {area && <path d={area} fill={color} opacity={0.12} />}
        {line && <path d={line} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" />}
        {coords.map((c) => (
          <g key={c.label}>
            <circle cx={c.x} cy={c.y} r={3.5} fill={color} />
            <title>
              {c.label}: {formatValue(c.value)}
              {secondaryLabel && c.secondary != null ? ` · ${secondaryLabel}: ${formatValue(c.secondary)}` : ''}
            </title>
            <text x={c.x} y={height - 8} textAnchor="middle" className="fill-slate-500" fontSize={9}>
              {c.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  )
}

export function HorizontalBars({
  items,
  formatValue = (v: number) => String(v),
}: {
  items: { name: string; value: number }[]
  formatValue?: (v: number) => string
}) {
  const max = Math.max(1, ...items.map((i) => i.value))
  if (items.length === 0) {
    return <p className="py-6 text-center text-xs text-slate-400">No data in this filter</p>
  }
  return (
    <div className="space-y-2.5">
      {items.slice(0, 8).map((item, idx) => (
        <div key={item.name}>
          <div className="mb-1 flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-semibold text-slate-700">{item.name}</span>
            <span className="shrink-0 font-bold text-slate-900">{formatValue(item.value)}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${Math.max(4, (item.value / max) * 100)}%`,
                background: COLORS[idx % COLORS.length],
              }}
            />
          </div>
        </div>
      ))}
    </div>
  )
}

export function DonutChart({
  items,
  size = 140,
}: {
  items: { name: string; value: number }[]
  size?: number
}) {
  const total = items.reduce((s, i) => s + i.value, 0) || 1
  const r = 52
  const c = 2 * Math.PI * r
  let offset = 0
  const segments = items.filter((i) => i.value > 0).map((item, idx) => {
    const len = (item.value / total) * c
    const seg = { ...item, len, offset, color: COLORS[idx % COLORS.length] }
    offset += len
    return seg
  })

  return (
    <div className="flex flex-wrap items-center gap-4">
      <svg width={size} height={size} viewBox="0 0 140 140" className="shrink-0">
        <g transform="translate(70,70) rotate(-90)">
          <circle r={r} fill="none" stroke="#f1f5f9" strokeWidth={18} />
          {segments.map((s) => (
            <circle
              key={s.name}
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth={18}
              strokeDasharray={`${s.len} ${c - s.len}`}
              strokeDashoffset={-s.offset}
            >
              <title>
                {s.name}: {s.value}
              </title>
            </circle>
          ))}
        </g>
        <text x="70" y="68" textAnchor="middle" className="fill-slate-900" fontSize="16" fontWeight="700">
          {total}
        </text>
        <text x="70" y="84" textAnchor="middle" className="fill-slate-400" fontSize="9">
          people
        </text>
      </svg>
      <div className="min-w-[120px] space-y-1.5">
        {items.map((item, idx) => (
          <div key={item.name} className="flex items-center gap-2 text-xs">
            <span className="size-2.5 rounded-full" style={{ background: COLORS[idx % COLORS.length] }} />
            <span className="flex-1 truncate text-slate-600">{item.name}</span>
            <span className="font-bold text-slate-900">{item.value}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function DualBarCompare({
  rows,
}: {
  rows: { label: string; actual: number; approved: number | null }[]
}) {
  const max = Math.max(1, ...rows.flatMap((r) => [r.actual, r.approved || 0]))
  if (rows.length === 0) {
    return <p className="py-6 text-center text-xs text-slate-400">No department data</p>
  }
  return (
    <div className="space-y-3">
      {rows.slice(0, 10).map((row) => (
        <div key={row.label}>
          <div className="mb-1 flex justify-between text-xs">
            <span className="font-semibold text-slate-700">{row.label}</span>
            <span className="text-slate-500">
              {row.actual}
              {row.approved != null ? ` / ${row.approved}` : ''}
            </span>
          </div>
          <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-l-full bg-indigo-500"
              style={{ width: `${(row.actual / max) * 100}%` }}
              title={`Actual ${row.actual}`}
            />
            {row.approved != null && (
              <div
                className="h-full rounded-r-full bg-emerald-400/80"
                style={{ width: `${(row.approved / max) * 100}%` }}
                title={`Approved ${row.approved}`}
              />
            )}
          </div>
        </div>
      ))}
      <div className="flex gap-4 pt-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
        <span className="inline-flex items-center gap-1">
          <span className="size-2 rounded-sm bg-indigo-500" /> Actual
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="size-2 rounded-sm bg-emerald-400" /> Approved
        </span>
      </div>
    </div>
  )
}
