"use client"

import * as React from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Target, MessageSquareHeart, Award, Coins } from 'lucide-react'

const LINKS = [
  { href: '/performance', label: 'Reviews', hint: 'Goals · score · publish', icon: Target },
  { href: '/feedback', label: 'Feedback', hint: 'Kudos · 1:1 · 360', icon: MessageSquareHeart },
  { href: '/talent-succession', label: '9-Box', hint: 'Talent · succession', icon: Award },
  { href: '/compensation-planning', label: 'Comp', hint: 'Merit from ratings', icon: Coins },
] as const

/** Shared strip so Performance / Feedback / Talent / Comp feel like one review track. */
export function PerformanceRelatedNav() {
  const pathname = usePathname() || ''

  return (
    <nav
      aria-label="Performance tracking"
      className="flex flex-wrap gap-2 rounded-xl border border-ds-neutral-200 bg-white p-2"
    >
      {LINKS.map((item) => {
        const on = pathname === item.href || pathname.startsWith(`${item.href}/`)
        const Icon = item.icon
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`flex min-w-[9.5rem] flex-1 items-start gap-2 rounded-lg border px-3 py-2 transition-colors ${
              on
                ? 'border-ds-brand-navy bg-ds-brand-navy text-white'
                : 'border-transparent bg-ds-neutral-50 text-ds-neutral-700 hover:border-ds-brand-navy/30'
            }`}
          >
            <Icon className={`mt-0.5 size-4 shrink-0 ${on ? 'text-white' : 'text-ds-brand-navy'}`} />
            <span>
              <span className="block text-ds-body-sm font-bold">{item.label}</span>
              <span className={`block text-ds-caption ${on ? 'text-white/75' : 'text-ds-neutral-500'}`}>
                {item.hint}
              </span>
            </span>
          </Link>
        )
      })}
    </nav>
  )
}
