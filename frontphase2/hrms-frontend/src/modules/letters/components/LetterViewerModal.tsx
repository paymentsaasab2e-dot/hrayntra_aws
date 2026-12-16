"use client"

import * as React from 'react'
import { Button, ModalWrapper } from '@hryantra/ui'
import { Printer } from 'lucide-react'

interface LetterViewerModalProps {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  html: string
  loading?: boolean
  footerExtra?: React.ReactNode
}

/**
 * Renders server-generated letter HTML in a sandboxed iframe (no scripts) and
 * prints it from there so the page chrome never ends up on paper.
 */
export function LetterViewerModal({ open, onClose, title, subtitle, html, loading, footerExtra }: LetterViewerModalProps) {
  const frameRef = React.useRef<HTMLIFrameElement>(null)

  const handlePrint = () => {
    const frame = frameRef.current?.contentWindow
    if (!frame) return
    frame.focus()
    frame.print()
  }

  return (
    <ModalWrapper
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      size="full"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <div>{footerExtra}</div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>Close</Button>
            <Button size="sm" onClick={handlePrint} disabled={loading || !html}>
              <Printer className="size-3.5" />
              Print / Save as PDF
            </Button>
          </div>
        </div>
      }
    >
      {loading ? (
        <div className="py-16 text-center text-sm text-slate-500">Loading letter…</div>
      ) : (
        <iframe
          ref={frameRef}
          title={title}
          srcDoc={html}
          sandbox="allow-same-origin allow-modals"
          className="h-[65vh] w-full rounded-lg border border-slate-200 bg-white"
        />
      )}
    </ModalWrapper>
  )
}
