"use client"
import { hrmsAlert } from '@/shared/HrmsDialogHost'
import * as React from 'react'
import { DrawerWrapper, Button, StatusBadge } from '@hryantra/ui'
import { Document } from '../types'
import { FileText, Download, Archive, User, Calendar, Tag, ShieldCheck, HardDrive, ExternalLink, AlertTriangle, Upload } from 'lucide-react'
import { useStore } from '@/store/StoreProvider'
import { api, resolveHrmsApiBase } from '@/shared/api'

interface DocumentDetailDrawerProps {
  document: Document | null
  open: boolean
  onClose: () => void
  onEdit?: () => void
  onDelete?: () => void
}

function resolveDocumentFileUrl(rawUrl?: string | null): { url: string | null; isLegacyMissing: boolean } {
  const value = String(rawUrl || '').trim()
  if (!value) return { url: null, isLegacyMissing: true }
  // Old placeholder records created before binary upload existed: "/documents/1798441072868"
  if (/^\/documents\/\d+$/.test(value)) {
    return { url: null, isLegacyMissing: true }
  }
  if (/^https?:\/\//i.test(value)) {
    return { url: value, isLegacyMissing: false }
  }
  if (value.startsWith('/api/hrms/')) {
    return { url: value, isLegacyMissing: false }
  }
  if (value.startsWith('/uploads/')) {
    return { url: `${resolveHrmsApiBase()}${value}`, isLegacyMissing: false }
  }
  return { url: value, isLegacyMissing: false }
}

export function DocumentDetailDrawer({ document, open, onClose, onEdit, onDelete }: DocumentDetailDrawerProps) {
  const { archiveDocument, fetchDocuments } = useStore()
  const [downloading, setDownloading] = React.useState(false)
  const [replacing, setReplacing] = React.useState(false)
  const replaceInputRef = React.useRef<HTMLInputElement>(null)

  if (!document) return null

  const { url: resolvedUrl, isLegacyMissing } = resolveDocumentFileUrl(document.url)
  const lowerUrl = (resolvedUrl || '').toLowerCase()
  const lowerType = String(document.type || '').toLowerCase()
  const isPdf = lowerType.includes('pdf') || lowerUrl.endsWith('.pdf')
  const isHtml = lowerType === 'html' || lowerUrl.endsWith('.html')
  const isImage =
    lowerType.includes('image') ||
    ['png', 'jpg', 'jpeg', 'gif', 'webp'].some((ext) => lowerType === ext || lowerUrl.endsWith(`.${ext}`))

  const handleReplacePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 10 * 1024 * 1024) {
      await hrmsAlert('File size exceeds the 10MB limit.')
      if (replaceInputRef.current) replaceInputRef.current.value = ''
      return
    }
    setReplacing(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      await api.documents.replace(document.id, formData)
      if (typeof fetchDocuments === 'function') await fetchDocuments()
      await hrmsAlert('Document file replaced successfully.')
      onClose()
    } catch (err: any) {
      await hrmsAlert(err?.message || 'Failed to replace document file.')
    } finally {
      setReplacing(false)
      if (replaceInputRef.current) replaceInputRef.current.value = ''
    }
  }

  const handleArchive = () => {
    archiveDocument(document.id)
    onClose()
  }

  const handleOpenInBrowser = () => {
    if (isLegacyMissing || !resolvedUrl) {
      hrmsAlert('No file was attached to this older document. Please delete it and re-upload the file.')
      return
    }
    window.open(resolvedUrl, '_blank', 'noopener,noreferrer')
  }

  const handleDownload = async () => {
    if (isLegacyMissing || !resolvedUrl) {
      hrmsAlert('No downloadable file is attached to this older document. Please delete it and re-upload the file.')
      return
    }
    // External URLs open directly
    if (/^https?:\/\//i.test(resolvedUrl) && !resolvedUrl.includes('/uploads/documents/')) {
      window.open(resolvedUrl, '_blank', 'noopener,noreferrer')
      return
    }
    setDownloading(true)
    try {
      const { blob, fileName } = await api.documents.downloadBlob(document.id)
      const blobUrl = URL.createObjectURL(blob)
      const link = window.document.createElement('a')
      link.href = blobUrl
      link.download = fileName || document.name
      window.document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
    } catch (err: any) {
      hrmsAlert(err?.message || 'Failed to download document')
    } finally {
      setDownloading(false)
    }
  }

  return (
    <DrawerWrapper
      open={open}
      onClose={onClose}
      title={document.name}
      subtitle={`ID: ${document.id}`}
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose} className="mr-auto">Close</Button>
          {onEdit && (
            <Button variant="outline" onClick={onEdit}>Edit</Button>
          )}
          {onDelete && (
            <Button variant="destructive-outline" onClick={onDelete}>Delete</Button>
          )}
          <input
            ref={replaceInputRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp,.gif,.doc,.docx,.xls,.xlsx,.csv,.txt"
            className="hidden"
            onChange={handleReplacePick}
          />
          <Button variant="outline" onClick={() => replaceInputRef.current?.click()} disabled={replacing}>
            <Upload className="size-4 mr-2" /> {replacing ? 'Uploading...' : 'Replace File'}
          </Button>
          {document.status === 'Active' && (
            <Button variant="destructive-outline" onClick={handleArchive}>
              <Archive className="size-4 mr-2" /> Archive
            </Button>
          )}
          <Button variant="default" onClick={handleDownload} disabled={downloading || isLegacyMissing}>
            <Download className="size-4 mr-2" /> {downloading ? 'Downloading...' : 'Download'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        {/* Status & Category */}
        <div className="flex items-center gap-3">
          <StatusBadge status={document.status} withDot />
          <div className="px-2 py-0.5 rounded bg-ds-brand-navy/5 text-ds-brand-navy text-[11px] font-bold uppercase tracking-wider">
            {document.category}
          </div>
        </div>

        {/* Info Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white p-4 rounded-xl border border-ds-neutral-200 flex items-center gap-3 shadow-sm">
             <div className="size-10 rounded-lg bg-ds-neutral-50 flex items-center justify-center text-ds-neutral-400">
                <User className="size-5" />
             </div>
             <div className="flex flex-col">
                <span className="text-[10px] font-bold text-ds-neutral-400 uppercase tracking-wider">Uploaded By</span>
                <span className="text-ds-body-sm font-semibold text-ds-brand-navy">{document.uploadedBy}</span>
             </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-ds-neutral-200 flex items-center gap-3 shadow-sm">
             <div className="size-10 rounded-lg bg-ds-neutral-50 flex items-center justify-center text-ds-neutral-400">
                <Calendar className="size-5" />
             </div>
             <div className="flex flex-col">
                <span className="text-[10px] font-bold text-ds-neutral-400 uppercase tracking-wider">Upload Date</span>
                <span className="text-ds-body-sm font-semibold text-ds-brand-navy" suppressHydrationWarning>
                  {new Date(document.uploadedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                </span>
             </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-ds-neutral-200 flex items-center gap-3 shadow-sm">
             <div className="size-10 rounded-lg bg-ds-neutral-50 flex items-center justify-center text-ds-neutral-400">
                <HardDrive className="size-5" />
             </div>
             <div className="flex flex-col">
                <span className="text-[10px] font-bold text-ds-neutral-400 uppercase tracking-wider">File Metadata</span>
                <span className="text-ds-body-sm font-semibold text-ds-brand-navy">{document.type} • {document.size}</span>
             </div>
          </div>

          {document.employeeName && (
            <div className="bg-white p-4 rounded-xl border border-ds-neutral-200 flex items-center gap-3 shadow-sm">
              <div className="size-10 rounded-lg bg-ds-neutral-50 flex items-center justify-center text-ds-neutral-400">
                  <ShieldCheck className="size-5" />
              </div>
              <div className="flex flex-col">
                  <span className="text-[10px] font-bold text-ds-neutral-400 uppercase tracking-wider">Owner</span>
                  <span className="text-ds-body-sm font-semibold text-ds-brand-navy">{document.employeeName}</span>
              </div>
            </div>
          )}
        </div>

        {/* Tags */}
        <div className="flex flex-col gap-2">
           <h4 className="text-ds-label font-bold text-ds-neutral-900 uppercase tracking-wide">Document Tags</h4>
           <div className="flex flex-wrap gap-2">
              {document.tags && document.tags.length > 0 ? (
                document.tags.map(tag => (
                  <span key={tag} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-ds-neutral-100 text-ds-body-xs font-medium text-ds-neutral-600 border border-ds-neutral-200">
                    <Tag className="size-3" /> {tag}
                  </span>
                ))
              ) : (
                <span className="text-ds-caption text-ds-neutral-400 italic">No tags associated</span>
              )}
           </div>
        </div>

        {/* Inline Preview */}
        <div className="mt-2">
          <div className="mb-3 flex items-center justify-between">
            <h4 className="text-ds-label font-bold text-ds-neutral-900 uppercase tracking-wide">Document Preview</h4>
            {!isLegacyMissing && resolvedUrl && (
              <Button variant="ghost" size="sm" onClick={handleOpenInBrowser} className="h-7 text-xs">
                <ExternalLink className="size-3.5 mr-1" /> Open in browser window
              </Button>
            )}
          </div>

          {isLegacyMissing || !resolvedUrl ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-amber-200 bg-amber-50 p-6 text-center text-amber-900">
              <AlertTriangle className="size-8 mb-2 text-amber-600" />
              <p className="text-sm font-semibold">No file attached to this older record</p>
              <p className="mt-1 text-xs text-amber-800">
                This document was saved before file uploads were enabled (0 KB placeholder). Replace the file below to restore preview and download.
              </p>
              <Button
                variant="default"
                size="sm"
                className="mt-3"
                disabled={replacing}
                onClick={() => replaceInputRef.current?.click()}
              >
                <Upload className="size-3.5 mr-1.5" /> {replacing ? 'Uploading...' : 'Upload Replacement File'}
              </Button>
            </div>
          ) : isPdf || isHtml ? (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
              <iframe
                src={resolvedUrl}
                title={document.name}
                className="h-[460px] w-full border-0 bg-white"
              />
            </div>
          ) : isImage ? (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2">
              <img
                src={resolvedUrl}
                alt={document.name}
                className="max-h-[460px] w-full rounded-lg object-contain bg-white"
              />
            </div>
          ) : (
            <div className="aspect-[4/3] w-full bg-ds-neutral-100 rounded-xl border-2 border-dashed border-ds-neutral-200 flex flex-col items-center justify-center text-ds-neutral-400">
              <FileText className="size-12 mb-3 opacity-30" />
              <p className="text-ds-body-sm font-medium">Preview not available for {document.type}</p>
              <Button variant="ghost" size="sm" className="mt-3" onClick={handleDownload}>
                Download file
              </Button>
            </div>
          )}
        </div>
      </div>
    </DrawerWrapper>
  )
}
