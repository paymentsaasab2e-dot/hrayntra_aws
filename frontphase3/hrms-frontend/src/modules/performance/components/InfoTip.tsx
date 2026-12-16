"use client"
import * as React from 'react'
import { createPortal } from 'react-dom'
import { Info } from 'lucide-react'
import { HELP, type HelpId } from '../help'

const WIDTH = 288
const GAP = 8

/**
 * Small (i) button. Hover or focus shows a short definition; click pins it open
 * (click again, press Esc or click elsewhere to close).
 */
export function InfoTip({
  id,
  title,
  text,
  className = '',
  light,
}: {
  id?: HelpId
  title?: string
  text?: string
  className?: string
  /** Use on dark backgrounds */
  light?: boolean
}) {
  const entry = id ? HELP[id] : undefined
  const heading = title ?? entry?.title
  const body = text ?? entry?.text
  const btnRef = React.useRef<HTMLButtonElement>(null)
  const popRef = React.useRef<HTMLDivElement>(null)
  const [hover, setHover] = React.useState(false)
  const [pinned, setPinned] = React.useState(false)
  const [pos, setPos] = React.useState<{ top: number; left: number } | null>(null)
  const open = hover || pinned

  const place = React.useCallback(() => {
    const btn = btnRef.current
    if (!btn) return
    const r = btn.getBoundingClientRect()
    const left = Math.min(Math.max(8, r.left + r.width / 2 - WIDTH / 2), window.innerWidth - WIDTH - 8)
    const h = popRef.current?.offsetHeight || 90
    const below = r.bottom + GAP
    const top = below + h > window.innerHeight - 8 ? Math.max(8, r.top - GAP - h) : below
    setPos({ top, left })
  }, [])

  React.useLayoutEffect(() => {
    if (open) place()
  }, [open, place])

  React.useEffect(() => {
    if (!open) return
    const close = () => {
      setPinned(false)
      setHover(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (!btnRef.current?.contains(t) && !popRef.current?.contains(t)) close()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onDown)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  if (!body) return null

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label={`About: ${heading || 'this item'}`}
        aria-expanded={open}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setPinned((p) => !p)
        }}
        className={`inline-flex size-4 shrink-0 items-center justify-center rounded-full align-middle transition-colors ${
          light ? 'text-white/70 hover:text-white' : 'text-ds-neutral-400 hover:text-ds-brand-navy'
        } ${pinned ? (light ? 'text-white' : 'text-ds-brand-navy') : ''} ${className}`}
      >
        <Info className="size-4" />
      </button>
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popRef}
            role="tooltip"
            style={{ position: 'fixed', top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: WIDTH, zIndex: 200 }}
            onMouseEnter={() => setHover(true)}
            onMouseLeave={() => setHover(false)}
            className="rounded-lg border border-ds-neutral-200 bg-white p-3 text-left shadow-lg"
          >
            {heading && <div className="mb-1 text-ds-body-sm font-bold text-ds-brand-navy">{heading}</div>}
            <p className="text-ds-caption normal-case leading-snug tracking-normal text-ds-neutral-600 font-normal">{body}</p>
          </div>,
          document.body
        )}
    </>
  )
}

/** Wraps a card so an (i) sits in its top-right corner. */
export function WithInfo({ id, children, className = '' }: { id: HelpId; children: React.ReactNode; className?: string }) {
  return (
    <div className={`relative ${className}`}>
      {children}
      <InfoTip id={id} className="absolute right-2.5 top-2.5 z-10" />
    </div>
  )
}

/** Label text followed by an (i). */
export function LabelWithInfo({ id, children, className = '' }: { id: HelpId; children: React.ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      {children}
      <InfoTip id={id} />
    </span>
  )
}
