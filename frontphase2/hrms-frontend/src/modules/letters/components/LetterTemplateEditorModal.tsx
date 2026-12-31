"use client"

import * as React from 'react'
import { Button, Input, Select } from '@hryantra/ui'
import {
  AlertCircle,
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  CheckCircle2,
  Eye,
  FileSignature,
  Highlighter,
  Image as ImageIcon,
  Italic,
  LayoutGrid,
  List,
  ListOrdered,
  Minus,
  Palette,
  PenLine,
  Plus,
  Printer,
  Redo2,
  RefreshCw,
  RemoveFormatting,
  RotateCcw,
  Save,
  Search,
  Settings2,
  Sparkles,
  Strikethrough,
  Table2,
  Trash2,
  Underline,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { api } from '@/shared/api'
import { hrmsConfirm } from '@/shared/HrmsDialogHost'
import { useStore } from '@/store/StoreProvider'
import {
  LetterCatalog,
  LetterDesignConfig,
  LetterExtraField,
  LetterFontFamily,
  LetterHeaderStyle,
  LetterTemplate,
  LetterTemplateConfig,
  LetterTypeKey,
  SYSTEM_LETTER_CODES,
} from '../types'

export interface LetterEditorValue {
  id?: string
  name: string
  code: string
  description: string
  isActive: boolean
  config: LetterTemplateConfig
}

const DEFAULT_DESIGN: LetterDesignConfig = {
  companyDisplayName: '',
  companyTagline: '',
  logoUrl: '',
  accentColor: '#0f3d4c',
  fontFamily: 'serif',
  fontSize: 14,
  headerStyle: 'classic',
  paddingPx: 40,
  showRefBar: true,
  showBorder: false,
  watermarkText: '',
  signatureLine: false,
}

const DEFAULT_CONFIG: LetterTemplateConfig = {
  letterType: 'CUSTOM',
  subject: '',
  body: '',
  bodyHtml: '',
  design: { ...DEFAULT_DESIGN },
  signatoryName: 'HR Manager',
  signatoryTitle: 'Human Resources',
  footer: 'This is a system-generated letter issued through HRMS Yantra.',
  extraFields: [],
}

const ACCENT_SWATCHES = [
  '#0f3d4c',
  '#4f46e5',
  '#1d4ed8',
  '#047857',
  '#1e293b',
  '#881337',
  '#b45309',
  '#7c3aed',
]

const FONT_STACK: Record<LetterFontFamily, string> = {
  serif: "Georgia, 'Times New Roman', serif",
  sans: "'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif",
  modern: "'Trebuchet MS', 'Helvetica Neue', Arial, sans-serif",
  mono: "'Courier New', Courier, monospace",
}

const CHIP_CLASS =
  'inline-flex items-center rounded-md bg-indigo-50 px-1.5 py-0.5 font-mono text-[0.82em] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200 mx-0.5 select-none align-baseline'

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function makeChipHtml(key: string): string {
  const safe = escapeHtml(key.trim())
  return `<span data-merge-field="${safe}" contenteditable="false" class="${CHIP_CLASS}">{{${safe}}}</span>`
}

/** Converts legacy markdown text (# Heading, **bold**, *italic*, - bullets) to clean HTML. */
function markdownBodyToHtml(text: string): string {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n')
  const out: string[] = []
  let para: string[] = []
  let list: string[] = []

  const inline = (s: string) =>
    escapeHtml(s)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')

  const flushPara = () => {
    if (!para.length) return
    out.push(`<p style="margin:0 0 12px;line-height:1.65;">${para.map(inline).join('<br/>')}</p>`)
    para = []
  }
  const flushList = () => {
    if (!list.length) return
    out.push(
      `<ul style="margin:0 0 12px 22px;padding:0;list-style:disc;line-height:1.65;">${list
        .map((i) => `<li style="margin:0 0 4px;">${inline(i)}</li>`)
        .join('')}</ul>`
    )
    list = []
  }

  for (const raw of lines) {
    const trimmed = raw.trim()
    if (!trimmed) {
      flushPara()
      flushList()
      continue
    }
    if (/^#{1,3}\s+/.test(trimmed)) {
      flushPara()
      flushList()
      out.push(
        `<h3 style="margin:18px 0 6px;font-size:15px;font-weight:700;">${inline(
          trimmed.replace(/^#{1,3}\s+/, '')
        )}</h3>`
      )
      continue
    }
    if (/^[-•]\s+/.test(trimmed)) {
      flushPara()
      list.push(trimmed.replace(/^[-•]\s+/, ''))
      continue
    }
    flushList()
    para.push(raw)
  }
  flushPara()
  flushList()
  return out.join('\n')
}

/** Decorates raw {{field}} placeholders inside HTML as styled Canva-like variable chips for editing. */
function decorateMergeChips(html: string): string {
  // First normalize any existing chip spans so we never double-wrap
  const clean = String(html || '').replace(
    /<span[^>]*data-merge-field=["']([a-zA-Z0-9_.]+)["'][^>]*>[\s\S]*?<\/span>/gi,
    (_m, key: string) => `{{${key}}}`
  )
  return clean.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_m, key: string) => makeChipHtml(key))
}

/** Converts editor DOM HTML back into clean portable HTML with raw {{key}} placeholders. */
function serializeCanvasHtml(html: string): string {
  return String(html || '').replace(
    /<span[^>]*data-merge-field=["']([a-zA-Z0-9_.]+)["'][^>]*>[\s\S]*?<\/span>/gi,
    (_m, key: string) => `{{${key}}}`
  )
}

function stripHtmlToText(html: string): string {
  return serializeCanvasHtml(html)
    .replace(/<\/(p|div|h1|h2|h3|h4|li|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function templateToEditorValue(tpl?: LetterTemplate | null): LetterEditorValue {
  if (!tpl) {
    return {
      name: '',
      code: '',
      description: '',
      isActive: true,
      config: { ...DEFAULT_CONFIG, design: { ...DEFAULT_DESIGN }, extraFields: [] },
    }
  }
  const cfg = (tpl.config || {}) as Partial<LetterTemplateConfig>
  const initialHtml =
    cfg.bodyHtml && cfg.bodyHtml.trim() ? cfg.bodyHtml : markdownBodyToHtml(cfg.body || '')
  return {
    id: tpl.id,
    name: tpl.name || '',
    code: tpl.code || '',
    description: tpl.description || '',
    isActive: tpl.isActive !== false,
    config: {
      letterType: (cfg.letterType as LetterTypeKey) || 'CUSTOM',
      subject: cfg.subject || '',
      body: cfg.body || '',
      bodyHtml: initialHtml,
      design: { ...DEFAULT_DESIGN, ...(cfg.design || {}) },
      signatoryName: cfg.signatoryName || '',
      signatoryTitle: cfg.signatoryTitle || '',
      footer: cfg.footer || '',
      extraFields: Array.isArray(cfg.extraFields) ? cfg.extraFields : [],
    },
  }
}

type StudioToolTab = 'design' | 'variables' | 'blocks' | 'fields' | 'details'

interface LetterTemplateEditorModalProps {
  open: boolean
  template: LetterTemplate | null
  catalog?: LetterCatalog | null
  onClose: () => void
  onSaved: (message: string) => void
}

export function LetterTemplateEditorModal({
  open,
  template,
  catalog: initialCatalog,
  onClose,
  onSaved,
}: LetterTemplateEditorModalProps) {
  const { employees } = useStore()
  const [editor, setEditor] = React.useState<LetterEditorValue | null>(null)
  const [catalog, setCatalog] = React.useState<LetterCatalog | null>(initialCatalog || null)
  const [mode, setMode] = React.useState<'canvas' | 'preview'>('canvas')
  const [toolTab, setToolTab] = React.useState<StudioToolTab>('design')
  const [zoom, setZoom] = React.useState(100)
  const [varSearch, setVarSearch] = React.useState('')

  const [saving, setSaving] = React.useState(false)
  const [resetting, setResetting] = React.useState(false)
  const [error, setError] = React.useState('')

  const [previewEmployeeId, setPreviewEmployeeId] = React.useState('__sample__')
  const [previewHtml, setPreviewHtml] = React.useState('')
  const [previewLoading, setPreviewLoading] = React.useState(false)
  const [previewError, setPreviewError] = React.useState('')

  const canvasRef = React.useRef<HTMLDivElement>(null)
  const subjectRef = React.useRef<HTMLInputElement>(null)
  const logoInputRef = React.useRef<HTMLInputElement>(null)
  const lastTargetRef = React.useRef<'subject' | 'body'>('body')
  const savedRangeRef = React.useRef<Range | null>(null)
  const canvasHydratedForRef = React.useRef<string>('')

  const selectableEmployees = React.useMemo(
    () => employees.filter((e) => e.recordId),
    [employees]
  )

  // Hydrate editor state on open
  React.useEffect(() => {
    if (!open) {
      canvasHydratedForRef.current = ''
      return
    }
    const next = templateToEditorValue(template)
    setEditor(next)
    setMode('canvas')
    setError('')
    setPreviewError('')
    setPreviewHtml('')
    setPreviewEmployeeId('__sample__')
    setZoom(100)
    canvasHydratedForRef.current = ''
    if (initialCatalog) {
      setCatalog(initialCatalog)
    } else {
      api.letters
        .catalog()
        .then((res: any) => {
          if (res?.data) setCatalog(res.data)
        })
        .catch(() => {})
    }
  }, [open, template, initialCatalog])

  // Populate contentEditable once per template / when switching back to canvas
  React.useEffect(() => {
    if (!open || mode !== 'canvas' || !editor || !canvasRef.current) return
    const key = `${editor.id || 'new'}:${canvasHydratedForRef.current === 'reset' ? Math.random() : 'init'}`
    if (canvasHydratedForRef.current === key && canvasRef.current.innerHTML.trim() !== '') return
    const sourceHtml =
      editor.config.bodyHtml && editor.config.bodyHtml.trim()
        ? editor.config.bodyHtml
        : markdownBodyToHtml(editor.config.body || '')
    canvasRef.current.innerHTML = decorateMergeChips(sourceHtml || '<p><br/></p>')
    canvasHydratedForRef.current = key
  }, [open, mode, editor?.id, editor?.config.bodyHtml])

  const captureSelection = () => {
    const sel = window.getSelection()
    if (!sel || sel.rangeCount === 0) return
    const range = sel.getRangeAt(0)
    if (canvasRef.current && canvasRef.current.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange()
    }
  }

  const restoreSelection = () => {
    if (!canvasRef.current) return
    canvasRef.current.focus()
    if (savedRangeRef.current) {
      const sel = window.getSelection()
      if (sel) {
        sel.removeAllRanges()
        sel.addRange(savedRangeRef.current)
      }
    }
  }

  const syncBodyFromCanvas = React.useCallback(() => {
    if (!canvasRef.current) return
    const serialized = serializeCanvasHtml(canvasRef.current.innerHTML)
    const plain = stripHtmlToText(serialized)
    setEditor((prev) =>
      prev
        ? {
            ...prev,
            config: {
              ...prev.config,
              bodyHtml: serialized,
              body: plain || prev.config.body,
            },
          }
        : prev
    )
  }, [])

  const execCmd = (cmd: string, value?: string) => {
    restoreSelection()
    try {
      document.execCommand(cmd, false, value)
    } catch {
      // Ignore unsupported command errors
    }
    captureSelection()
    syncBodyFromCanvas()
  }

  const insertHtmlAtCursor = (snippetHtml: string) => {
    restoreSelection()
    try {
      const ok = document.execCommand('insertHTML', false, snippetHtml)
      if (!ok && canvasRef.current) {
        canvasRef.current.insertAdjacentHTML('beforeend', snippetHtml)
      }
    } catch {
      canvasRef.current?.insertAdjacentHTML('beforeend', snippetHtml)
    }
    captureSelection()
    syncBodyFromCanvas()
  }

  const patchConfig = (patch: Partial<LetterTemplateConfig>) =>
    setEditor((prev) => (prev ? { ...prev, config: { ...prev.config, ...patch } } : prev))

  const patchDesign = (patch: Partial<LetterDesignConfig>) =>
    setEditor((prev) =>
      prev
        ? {
            ...prev,
            config: {
              ...prev.config,
              design: { ...DEFAULT_DESIGN, ...(prev.config.design || {}), ...patch },
            },
          }
        : prev
    )

  const insertVariable = (key: string) => {
    if (!editor) return
    if (lastTargetRef.current === 'subject' && mode === 'canvas') {
      const token = `{{${key}}}`
      const el = subjectRef.current
      const start = el?.selectionStart ?? editor.config.subject.length
      const end = el?.selectionEnd ?? start
      const next = editor.config.subject.slice(0, start) + token + editor.config.subject.slice(end)
      patchConfig({ subject: next })
      window.requestAnimationFrame(() => {
        el?.focus()
        el?.setSelectionRange(start + token.length, start + token.length)
      })
      return
    }
    if (mode !== 'canvas') {
      setMode('canvas')
      window.requestAnimationFrame(() => insertHtmlAtCursor(`${makeChipHtml(key)}&nbsp;`))
      return
    }
    insertHtmlAtCursor(`${makeChipHtml(key)}&nbsp;`)
  }

  const buildPayloadConfig = React.useCallback((state: LetterEditorValue): LetterTemplateConfig => {
    const liveHtml =
      mode === 'canvas' && canvasRef.current
        ? serializeCanvasHtml(canvasRef.current.innerHTML)
        : serializeCanvasHtml(state.config.bodyHtml || '')
    const plain = stripHtmlToText(liveHtml) || state.config.body
    return {
      ...state.config,
      bodyHtml: liveHtml,
      body: plain,
      design: { ...DEFAULT_DESIGN, ...(state.config.design || {}) },
      extraFields: (state.config.extraFields || []).filter(
        (f) => f.key.trim() && f.label.trim()
      ),
    }
  }, [mode])

  const loadServerPreview = React.useCallback(
    async (state: LetterEditorValue, empId: string) => {
      const cfg = buildPayloadConfig(state)
      if (!cfg.subject.trim() || (!cfg.body.trim() && !cfg.bodyHtml?.trim())) {
        setPreviewError('Add a subject and some content on the canvas first.')
        setPreviewHtml('')
        return
      }
      setPreviewLoading(true)
      setPreviewError('')
      try {
        const extra: Record<string, string> = {}
        for (const f of cfg.extraFields || []) {
          if (f.key.trim()) extra[f.key.trim()] = `[${f.label || f.key}]`
        }
        const res = await api.letters.preview({
          draft: cfg,
          employeeId: empId || '__sample__',
          extra,
        })
        setPreviewHtml(res?.data?.html || '')
      } catch (e: any) {
        setPreviewError(e?.message || 'Could not render preview')
      } finally {
        setPreviewLoading(false)
      }
    },
    [buildPayloadConfig]
  )

  React.useEffect(() => {
    if (!open || mode !== 'preview' || !editor) return
    void loadServerPreview(editor, previewEmployeeId)
  }, [open, mode, previewEmployeeId])

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (file.size > 400 * 1024) {
      setError('Logo image must be under 400 KB (PNG, JPG, WEBP, or SVG).')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        patchDesign({ logoUrl: reader.result })
      }
    }
    reader.readAsDataURL(file)
  }

  const handleSave = async () => {
    if (!editor) return
    const cfg = buildPayloadConfig(editor)
    if (!editor.name.trim()) {
      setError('Template name is required.')
      setToolTab('details')
      return
    }
    if (!editor.id && !editor.code.trim()) {
      setError('Template code is required.')
      setToolTab('details')
      return
    }
    if (!cfg.subject.trim()) {
      setError('Letter subject is required.')
      return
    }
    if (!cfg.body.trim() && !cfg.bodyHtml?.trim()) {
      setError('Letter body cannot be empty.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const payload = {
        name: editor.name.trim(),
        code: editor.code.trim().toUpperCase(),
        description: editor.description.trim(),
        isActive: editor.isActive,
        config: cfg,
      }
      if (editor.id) {
        await api.letters.updateTemplate(editor.id, payload)
        onSaved(`Saved "${payload.name}". Your visual template is now active everywhere in your organization.`)
      } else {
        await api.letters.createTemplate(payload)
        onSaved(`Created template "${payload.name}".`)
      }
      onClose()
    } catch (e: any) {
      setError(e?.message || 'Could not save template.')
    } finally {
      setSaving(false)
    }
  }

  const handleReset = async () => {
    if (!editor?.id) return
    const ok = await hrmsConfirm(
      `Reset "${editor.name}" (${editor.code}) to the system default design and wording? Your custom edits for this tenant will be replaced.`
    )
    if (!ok) return
    setResetting(true)
    setError('')
    try {
      const res = await api.letters.resetTemplate(editor.id)
      const restored = res?.data
      if (restored) {
        const nextVal = templateToEditorValue(restored)
        setEditor(nextVal)
        canvasHydratedForRef.current = 'reset'
        if (canvasRef.current) {
          canvasRef.current.innerHTML = decorateMergeChips(nextVal.config.bodyHtml || '')
        }
        if (mode === 'preview') {
          void loadServerPreview(nextVal, previewEmployeeId)
        }
      }
      onSaved(`Restored "${editor.code}" to system default.`)
    } catch (e: any) {
      setError(e?.message || 'Could not reset template.')
    } finally {
      setResetting(false)
    }
  }

  const handlePrintPdf = async () => {
    if (!editor) return
    let htmlToPrint = previewHtml
    if (!htmlToPrint || mode === 'canvas') {
      const cfg = buildPayloadConfig(editor)
      try {
        const extra: Record<string, string> = {}
        for (const f of cfg.extraFields || []) {
          if (f.key.trim()) extra[f.key.trim()] = `[${f.label || f.key}]`
        }
        const res = await api.letters.preview({
          draft: cfg,
          employeeId: previewEmployeeId || '__sample__',
          extra,
        })
        htmlToPrint = res?.data?.html || ''
        setPreviewHtml(htmlToPrint)
      } catch (e: any) {
        setError(e?.message || 'Could not generate printable PDF.')
        return
      }
    }
    if (!htmlToPrint) return
    const doc = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(editor.name || 'Document')}</title></head><body style="margin:0;background:#fff;">${htmlToPrint}<script>window.onload=()=>setTimeout(()=>window.print(),250);</script></body></html>`
    const blob = new Blob([doc], { type: 'text/html;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const win = window.open(url, '_blank', 'noopener,noreferrer')
    if (win) setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  const updateExtra = (index: number, patch: Partial<LetterExtraField>) => {
    if (!editor) return
    const list = [...(editor.config.extraFields || [])]
    list[index] = { ...list[index], ...patch }
    patchConfig({ extraFields: list })
  }

  const groupedFields = React.useMemo(() => {
    const q = varSearch.trim().toLowerCase()
    const groups = new Map<string, { key: string; label: string }[]>()
    for (const f of catalog?.mergeFields || []) {
      if (q && !f.key.toLowerCase().includes(q) && !f.label.toLowerCase().includes(q)) continue
      const list = groups.get(f.group) || []
      list.push(f)
      groups.set(f.group, list)
    }
    return Array.from(groups.entries())
  }, [catalog, varSearch])

  const insertBlock = (kind: string) => {
    const accent = editor?.config.design?.accentColor || '#0f3d4c'
    const blocks: Record<string, string> = {
      heading: `<h3 style="margin:18px 0 6px;font-size:15px;font-weight:700;color:${accent};">Section Heading</h3><p style="margin:0 0 12px;">Write section details here...</p>`,
      callout: `<div style="margin:14px 0;padding:12px 16px;border-left:4px solid ${accent};background:#f8fafc;border-radius:4px;"><strong>Important Note:</strong> Add key policy or acceptance details here.</div><p><br/></p>`,
      compTable: `<table style="width:100%;border-collapse:collapse;margin:14px 0;font-size:13px;"><thead><tr><th style="text-align:left;padding:8px 10px;background:${accent};color:#ffffff;border:1px solid ${accent};">Compensation Item</th><th style="text-align:right;padding:8px 10px;background:${accent};color:#ffffff;border:1px solid ${accent};">Amount</th></tr></thead><tbody><tr><td style="padding:8px 10px;border:1px solid #e2e8f0;">Monthly Gross Salary</td><td style="padding:8px 10px;border:1px solid #e2e8f0;text-align:right;font-weight:600;">${makeChipHtml('compensation.monthlyGross')}</td></tr><tr><td style="padding:8px 10px;border:1px solid #e2e8f0;">Annual Gross Salary</td><td style="padding:8px 10px;border:1px solid #e2e8f0;text-align:right;font-weight:600;">${makeChipHtml('compensation.annualGross')}</td></tr><tr><td style="padding:8px 10px;border:1px solid #e2e8f0;">Currency</td><td style="padding:8px 10px;border:1px solid #e2e8f0;text-align:right;">${makeChipHtml('compensation.currency')}</td></tr></tbody></table><p><br/></p>`,
      infoGrid: `<table style="width:100%;border-collapse:collapse;margin:14px 0;font-size:13px;"><tbody><tr><td style="padding:7px 10px;background:#f8fafc;border:1px solid #e2e8f0;width:28%;"><strong>Designation</strong></td><td style="padding:7px 10px;border:1px solid #e2e8f0;width:22%;">${makeChipHtml('employee.designation')}</td><td style="padding:7px 10px;background:#f8fafc;border:1px solid #e2e8f0;width:28%;"><strong>Department</strong></td><td style="padding:7px 10px;border:1px solid #e2e8f0;width:22%;">${makeChipHtml('employee.department')}</td></tr><tr><td style="padding:7px 10px;background:#f8fafc;border:1px solid #e2e8f0;"><strong>Date of Joining</strong></td><td style="padding:7px 10px;border:1px solid #e2e8f0;">${makeChipHtml('employee.joiningDate')}</td><td style="padding:7px 10px;background:#f8fafc;border:1px solid #e2e8f0;"><strong>Work Location</strong></td><td style="padding:7px 10px;border:1px solid #e2e8f0;">${makeChipHtml('employee.location')}</td></tr></tbody></table><p><br/></p>`,
      checklist: `<ul style="margin:8px 0 12px 22px;padding:0;list-style:disc;line-height:1.7;"><li>National ID / Passport copy</li><li>Signed copy of this letter</li><li>Bank account details (RIB / IBAN)</li><li>Educational &amp; previous employment certificates</li></ul><p><br/></p>`,
      acceptBox: `<table style="width:100%;border-collapse:collapse;margin:20px 0;"><tbody><tr><td style="width:50%;padding:14px;border:1px solid #e2e8f0;vertical-align:top;"><div style="font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:28px;">Accepted by Employee</div><div style="border-top:1px solid #94a3b8;padding-top:4px;font-size:12px;"><strong>${makeChipHtml('employee.name')}</strong></div></td><td style="width:50%;padding:14px;border:1px solid #e2e8f0;vertical-align:top;"><div style="font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:28px;">Date &amp; Place</div><div style="border-top:1px solid #94a3b8;padding-top:4px;font-size:12px;">Date: __________________</div></td></tr></tbody></table><p><br/></p>`,
    }
    const html = blocks[kind]
    if (!html) return
    if (mode !== 'canvas') {
      setMode('canvas')
      window.requestAnimationFrame(() => insertHtmlAtCursor(html))
      return
    }
    insertHtmlAtCursor(html)
  }

  if (!open || !editor) return null

  const design = { ...DEFAULT_DESIGN, ...(editor.config.design || {}) }
  const accent = design.accentColor || '#0f3d4c'
  const headerStyle: LetterHeaderStyle = design.headerStyle || 'classic'
  const fontStack = FONT_STACK[design.fontFamily || 'serif'] || FONT_STACK.serif
  const hasSystemDefault =
    !!editor.id && SYSTEM_LETTER_CODES.has(String(editor.code || '').toUpperCase())
  const companyLabel = (design.companyDisplayName || '').trim() || 'Your Company Name'

  const toolButtons: { key: StudioToolTab; label: string; icon: any }[] = [
    { key: 'design', label: 'Design', icon: Palette },
    { key: 'variables', label: 'Fields', icon: Sparkles },
    { key: 'blocks', label: 'Blocks', icon: LayoutGrid },
    { key: 'fields', label: 'Inputs', icon: PenLine },
    { key: 'details', label: 'Details', icon: Settings2 },
  ]

  return (
    <div className="fixed inset-0 z-[240] flex items-center justify-center bg-slate-950/60 p-1.5 backdrop-blur-[2px] sm:p-3">
      <div className="flex h-[96vh] w-[98vw] max-w-[1640px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* ─── STUDIO TOP HEADER (Canva-style) ─── */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              className="flex size-9 shrink-0 items-center justify-center rounded-xl text-white shadow-xs"
              style={{ background: `linear-gradient(135deg, ${accent}, #4f46e5)` }}
            >
              <FileSignature className="size-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={editor.name}
                  onChange={(e) => setEditor({ ...editor, name: e.target.value })}
                  placeholder="Untitled Template"
                  aria-label="Template Name"
                  className="w-52 max-w-[260px] rounded-md border border-transparent px-1.5 py-0.5 text-sm font-bold text-slate-900 hover:border-slate-200 focus:border-indigo-400 focus:outline-none sm:w-64"
                />
                {editor.code && (
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500">
                    {editor.code}
                  </span>
                )}
                {hasSystemDefault && (
                  <span className="hidden rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 md:inline">
                    System Default
                  </span>
                )}
              </div>
              <p className="truncate px-1.5 text-[10px] text-slate-500">
                Click directly on the paper to edit · Saved strictly for your organization
              </p>
            </div>
          </div>

          {/* Center Mode Switcher */}
          <div className="flex items-center rounded-xl border border-slate-200 bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setMode('canvas')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                mode === 'canvas'
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PenLine className="size-3.5" />
              Edit Canvas
            </button>
            <button
              type="button"
              onClick={() => {
                syncBodyFromCanvas()
                setMode('preview')
              }}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                mode === 'preview'
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Eye className="size-3.5" />
              Live Preview
            </button>
          </div>

          {/* Right Actions */}
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handlePrintPdf}
              className="h-8 text-xs"
            >
              <Printer className="mr-1 size-3.5" />
              Print / PDF
            </Button>
            {hasSystemDefault && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleReset}
                disabled={resetting || saving}
                className="h-8 border-amber-200 text-xs text-amber-700 hover:bg-amber-50"
              >
                <RotateCcw className="mr-1 size-3.5" />
                {resetting ? 'Resetting…' : 'Reset'}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              onClick={handleSave}
              disabled={saving || resetting}
              className="h-8 bg-indigo-600 text-xs text-white hover:bg-indigo-700"
            >
              <Save className="mr-1 size-3.5" />
              {saving ? 'Saving…' : 'Save Template'}
            </Button>
            <button
              type="button"
              onClick={onClose}
              className="ml-1 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close"
            >
              <X className="size-5" />
            </button>
          </div>
        </div>

        {/* Error strip */}
        {error && (
          <div className="flex items-center justify-between gap-2 border-b border-rose-200 bg-rose-50 px-4 py-1.5 text-xs text-rose-800">
            <span className="flex items-center gap-1.5">
              <AlertCircle className="size-3.5 shrink-0" />
              {error}
            </span>
            <button type="button" onClick={() => setError('')} className="text-rose-500 hover:text-rose-700">
              <X className="size-3.5" />
            </button>
          </div>
        )}

        {/* ─── CANVA FORMATTING TOOLBAR (when editing) ─── */}
        {mode === 'canvas' ? (
          <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-50/90 px-3 py-1.5 text-slate-700">
            <div className="flex items-center gap-0.5 pr-2 border-r border-slate-200">
              <button type="button" title="Undo" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('undo')} className="rounded p-1.5 hover:bg-white hover:shadow-2xs">
                <Undo2 className="size-3.5" />
              </button>
              <button type="button" title="Redo" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('redo')} className="rounded p-1.5 hover:bg-white hover:shadow-2xs">
                <Redo2 className="size-3.5" />
              </button>
            </div>

            <select
              aria-label="Text style"
              onChange={(e) => {
                const v = e.target.value
                if (v) execCmd('formatBlock', v)
                e.target.value = ''
              }}
              defaultValue=""
              className="h-7 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium focus:outline-none focus:ring-1 focus:ring-indigo-400"
            >
              <option value="" disabled>Style</option>
              <option value="P">Normal text</option>
              <option value="H2">Large Heading</option>
              <option value="H3">Section Heading</option>
              <option value="BLOCKQUOTE">Quote / Note</option>
            </select>

            <select
              aria-label="Font family"
              value={design.fontFamily || 'serif'}
              onChange={(e) => patchDesign({ fontFamily: e.target.value as LetterFontFamily })}
              className="h-7 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium focus:outline-none focus:ring-1 focus:ring-indigo-400"
            >
              <option value="serif">Georgia Serif</option>
              <option value="sans">Inter Sans</option>
              <option value="modern">Modern Sans</option>
              <option value="mono">Monospace</option>
            </select>

            <select
              aria-label="Font size"
              value={design.fontSize || 14}
              onChange={(e) => patchDesign({ fontSize: Number(e.target.value) })}
              className="h-7 rounded-md border border-slate-200 bg-white px-1.5 text-[11px] font-medium focus:outline-none"
            >
              {[12, 13, 14, 15, 16, 17, 18].map((sz) => (
                <option key={sz} value={sz}>{sz}px</option>
              ))}
            </select>

            <div className="mx-1 h-4 w-px bg-slate-200" />

            <button type="button" title="Bold (Ctrl+B)" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('bold')} className="rounded p-1.5 hover:bg-white hover:shadow-2xs">
              <Bold className="size-3.5" />
            </button>
            <button type="button" title="Italic (Ctrl+I)" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('italic')} className="rounded p-1.5 hover:bg-white hover:shadow-2xs">
              <Italic className="size-3.5" />
            </button>
            <button type="button" title="Underline (Ctrl+U)" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('underline')} className="rounded p-1.5 hover:bg-white hover:shadow-2xs">
              <Underline className="size-3.5" />
            </button>
            <button type="button" title="Strikethrough" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('strikeThrough')} className="rounded p-1.5 hover:bg-white hover:shadow-2xs">
              <Strikethrough className="size-3.5" />
            </button>

            <label title="Text Color" className="relative flex cursor-pointer items-center rounded p-1.5 hover:bg-white hover:shadow-2xs">
              <span className="text-[11px] font-bold underline decoration-2" style={{ textDecorationColor: accent }}>A</span>
              <input
                type="color"
                defaultValue="#111827"
                onChange={(e) => execCmd('foreColor', e.target.value)}
                className="sr-only"
              />
            </label>
            <label title="Highlight Color" className="relative flex cursor-pointer items-center rounded p-1.5 hover:bg-white hover:shadow-2xs">
              <Highlighter className="size-3.5" />
              <input
                type="color"
                defaultValue="#fef08a"
                onChange={(e) => execCmd('hiliteColor', e.target.value)}
                className="sr-only"
              />
            </label>

            <div className="mx-1 h-4 w-px bg-slate-200" />

            <button type="button" title="Align Left" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('justifyLeft')} className="rounded p-1.5 hover:bg-white hover:shadow-2xs">
              <AlignLeft className="size-3.5" />
            </button>
            <button type="button" title="Align Center" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('justifyCenter')} className="rounded p-1.5 hover:bg-white hover:shadow-2xs">
              <AlignCenter className="size-3.5" />
            </button>
            <button type="button" title="Align Right" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('justifyRight')} className="rounded p-1.5 hover:bg-white hover:shadow-2xs">
              <AlignRight className="size-3.5" />
            </button>
            <button type="button" title="Justify" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('justifyFull')} className="rounded p-1.5 hover:bg-white hover:shadow-2xs">
              <AlignJustify className="size-3.5" />
            </button>

            <div className="mx-1 h-4 w-px bg-slate-200" />

            <button type="button" title="Bullet List" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('insertUnorderedList')} className="rounded p-1.5 hover:bg-white hover:shadow-2xs">
              <List className="size-3.5" />
            </button>
            <button type="button" title="Numbered List" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('insertOrderedList')} className="rounded p-1.5 hover:bg-white hover:shadow-2xs">
              <ListOrdered className="size-3.5" />
            </button>
            <button
              type="button"
              title="Insert Divider"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertHtmlAtCursor(`<hr style="border:none;border-top:1px solid #cbd5e1;margin:16px 0;"/><p><br/></p>`)}
              className="rounded p-1.5 hover:bg-white hover:shadow-2xs"
            >
              <Minus className="size-3.5" />
            </button>
            <button
              type="button"
              title="Insert Table"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertBlock('compTable')}
              className="rounded p-1.5 hover:bg-white hover:shadow-2xs"
            >
              <Table2 className="size-3.5" />
            </button>
            <button type="button" title="Clear Formatting" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('removeFormat')} className="rounded p-1.5 hover:bg-white hover:shadow-2xs">
              <RemoveFormatting className="size-3.5" />
            </button>

            <div className="ml-auto flex items-center gap-1 pl-2">
              <button
                type="button"
                title="Zoom Out"
                onClick={() => setZoom((z) => Math.max(70, z - 10))}
                className="rounded p-1 hover:bg-white"
              >
                <ZoomOut className="size-3.5" />
              </button>
              <span className="w-10 text-center text-[11px] font-semibold text-slate-600">{zoom}%</span>
              <button
                type="button"
                title="Zoom In"
                onClick={() => setZoom((z) => Math.min(125, z + 10))}
                className="rounded p-1 hover:bg-white"
              >
                <ZoomIn className="size-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-700">Preview with:</span>
              <Select
                className="h-8 min-w-[230px] bg-white text-xs"
                value={previewEmployeeId}
                onChange={(e) => setPreviewEmployeeId(e.target.value)}
              >
                <option value="__sample__">Sample Data (Demo Employee)</option>
                {selectableEmployees.map((e) => (
                  <option key={e.recordId} value={e.recordId}>
                    {e.name} ({e.id})
                  </option>
                ))}
              </Select>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => editor && loadServerPreview(editor, previewEmployeeId)}
                disabled={previewLoading}
                className="h-8 text-xs"
              >
                <RefreshCw className={`mr-1 size-3.5 ${previewLoading ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
            </div>
            <span className="text-[11px] text-slate-500">
              Exact HTML generated for issued letters, emails, and PDF printing
            </span>
          </div>
        )}

        {/* ─── MAIN STUDIO WORKSPACE ─── */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* LEFT ICON RAIL (Canva-style) */}
          <div className="flex w-[64px] shrink-0 flex-col items-center gap-1 border-r border-slate-200 bg-slate-900 py-3 text-slate-300">
            {toolButtons.map((btn) => {
              const Icon = btn.icon
              const active = toolTab === btn.key
              return (
                <button
                  key={btn.key}
                  type="button"
                  onClick={() => setToolTab(btn.key)}
                  className={`flex w-12 flex-col items-center gap-1 rounded-xl py-2 text-[10px] font-medium transition-all ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Icon className="size-4" />
                  <span>{btn.label}</span>
                </button>
              )
            })}
          </div>

          {/* LEFT CONTEXT DRAWER */}
          <div className="hidden w-[290px] shrink-0 flex-col overflow-y-auto border-r border-slate-200 bg-white p-4 md:flex">
            {toolTab === 'design' && (
              <div className="space-y-4">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Letterhead Layout
                  </h4>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'classic', label: 'Classic Left' },
                        { id: 'centered', label: 'Centered' },
                        { id: 'banner', label: 'Banner' },
                        { id: 'minimal', label: 'Minimal' },
                      ] as { id: LetterHeaderStyle; label: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => patchDesign({ headerStyle: opt.id })}
                        className={`rounded-xl border p-2 text-left transition-all ${
                          headerStyle === opt.id
                            ? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500'
                            : 'border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div
                          className="mb-1.5 h-6 rounded-md border border-slate-200 bg-white p-1"
                          style={opt.id === 'banner' ? { backgroundColor: accent } : undefined}
                        >
                          {opt.id === 'classic' && <div className="h-1.5 w-10 rounded" style={{ backgroundColor: accent }} />}
                          {opt.id === 'centered' && <div className="mx-auto h-1.5 w-10 rounded" style={{ backgroundColor: accent }} />}
                          {opt.id === 'banner' && <div className="h-1.5 w-10 rounded bg-white/80" />}
                          {opt.id === 'minimal' && (
                            <div className="flex items-center justify-between">
                              <div className="h-1.5 w-8 rounded bg-slate-800" />
                              <div className="h-1 w-4 rounded" style={{ backgroundColor: accent }} />
                            </div>
                          )}
                        </div>
                        <span className="text-[11px] font-semibold text-slate-700">{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Brand Accent Color
                  </h4>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {ACCENT_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => patchDesign({ accentColor: hex })}
                        className={`size-6 rounded-full border-2 transition-transform hover:scale-110 ${
                          accent.toLowerCase() === hex.toLowerCase()
                            ? 'border-slate-900 scale-110'
                            : 'border-white ring-1 ring-slate-200'
                        }`}
                        style={{ backgroundColor: hex }}
                        title={hex}
                      />
                    ))}
                    <label className="flex size-6 cursor-pointer items-center justify-center rounded-full border border-dashed border-slate-400 text-[10px] text-slate-600 hover:border-slate-700" title="Custom color">
                      +
                      <input
                        type="color"
                        value={accent}
                        onChange={(e) => patchDesign({ accentColor: e.target.value })}
                        className="sr-only"
                      />
                    </label>
                  </div>
                </div>

                <div className="space-y-2.5 border-t border-slate-100 pt-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Company Letterhead
                  </h4>
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Display Name (overrides slug)
                    <Input
                      className="mt-1 h-8 text-xs"
                      value={design.companyDisplayName || ''}
                      onChange={(e) => patchDesign({ companyDisplayName: e.target.value })}
                      placeholder="e.g. Cameroon Tech & Logistics SARL"
                    />
                  </label>
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Tagline / Address Line
                    <Input
                      className="mt-1 h-8 text-xs"
                      value={design.companyTagline || ''}
                      onChange={(e) => patchDesign({ companyTagline: e.target.value })}
                      placeholder="e.g. Bonanjo, Douala · RC/DLA/2026"
                    />
                  </label>

                  <div>
                    <span className="text-[11px] font-semibold text-slate-600">Company Logo</span>
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      onChange={handleLogoUpload}
                      className="hidden"
                    />
                    {design.logoUrl ? (
                      <div className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2">
                        <img
                          src={design.logoUrl}
                          alt="Logo preview"
                          className="h-9 max-w-[140px] object-contain"
                        />
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => logoInputRef.current?.click()}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            Change
                          </button>
                          <button
                            type="button"
                            onClick={() => patchDesign({ logoUrl: '' })}
                            className="rounded-lg p-1 text-rose-500 hover:bg-rose-50"
                            title="Remove logo"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => logoInputRef.current?.click()}
                        className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 py-2.5 text-xs font-semibold text-slate-600 transition-colors hover:border-indigo-400 hover:bg-indigo-50/40 hover:text-indigo-700"
                      >
                        <Upload className="size-3.5" />
                        Upload Logo (max 400KB)
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-2.5 border-t border-slate-100 pt-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Page Setup
                  </h4>
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Margins: {design.paddingPx || 40}px
                    <input
                      type="range"
                      min={24}
                      max={64}
                      value={design.paddingPx || 40}
                      onChange={(e) => patchDesign({ paddingPx: Number(e.target.value) })}
                      className="mt-1 w-full accent-indigo-600"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs text-slate-700">
                    <span>Show Ref &amp; Date bar</span>
                    <input
                      type="checkbox"
                      checked={design.showRefBar !== false}
                      onChange={(e) => patchDesign({ showRefBar: e.target.checked })}
                      className="accent-indigo-600"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs text-slate-700">
                    <span>Framed page border</span>
                    <input
                      type="checkbox"
                      checked={Boolean(design.showBorder)}
                      onChange={(e) => patchDesign({ showBorder: e.target.checked })}
                      className="accent-indigo-600"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs text-slate-700">
                    <span>Signature line above name</span>
                    <input
                      type="checkbox"
                      checked={Boolean(design.signatureLine)}
                      onChange={(e) => patchDesign({ signatureLine: e.target.checked })}
                      className="accent-indigo-600"
                    />
                  </label>
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Watermark (optional)
                    <Input
                      className="mt-1 h-8 text-xs"
                      value={design.watermarkText || ''}
                      onChange={(e) => patchDesign({ watermarkText: e.target.value })}
                      placeholder="e.g. CONFIDENTIAL or DRAFT"
                    />
                  </label>
                </div>
              </div>
            )}

            {toolTab === 'variables' && (
              <div className="space-y-3">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Dynamic Merge Fields
                  </h4>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Click to insert at cursor (auto-fills per employee). Active target:{' '}
                    <strong className="text-indigo-700">
                      {lastTargetRef.current === 'subject' ? 'Subject' : 'Body'}
                    </strong>
                  </p>
                </div>
                <div className="relative">
                  <Search className="absolute left-2.5 top-2 size-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={varSearch}
                    onChange={(e) => setVarSearch(e.target.value)}
                    placeholder="Search variables..."
                    className="h-8 w-full rounded-lg border border-slate-200 pl-8 pr-2 text-xs focus:border-indigo-400 focus:outline-none"
                  />
                </div>
                <div className="space-y-3">
                  {groupedFields.map(([group, fields]) => (
                    <div key={group}>
                      <div className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                        {group}
                      </div>
                      <div className="space-y-1">
                        {fields.map((f) => (
                          <button
                            key={f.key}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => insertVariable(f.key)}
                            className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left transition-all hover:border-indigo-400 hover:bg-indigo-50"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-[11px] font-semibold text-slate-800">
                                {f.label}
                              </div>
                              <div className="truncate font-mono text-[10px] text-indigo-600">
                                {`{{${f.key}}}`}
                              </div>
                            </div>
                            <Plus className="size-3.5 shrink-0 text-indigo-500" />
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                  {(editor.config.extraFields || []).filter((f) => f.key.trim()).length > 0 && (
                    <div>
                      <div className="mb-1 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                        Issue-Time Inputs
                      </div>
                      <div className="space-y-1">
                        {(editor.config.extraFields || [])
                          .filter((f) => f.key.trim())
                          .map((f) => (
                            <button
                              key={f.key}
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => insertVariable(`extra.${f.key}`)}
                              className="flex w-full items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-left hover:bg-emerald-50"
                            >
                              <div className="min-w-0">
                                <div className="truncate text-[11px] font-semibold text-emerald-900">
                                  {f.label}
                                </div>
                                <div className="truncate font-mono text-[10px] text-emerald-700">
                                  {`{{extra.${f.key}}}`}
                                </div>
                              </div>
                              <Plus className="size-3.5 shrink-0 text-emerald-600" />
                            </button>
                          ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {toolTab === 'blocks' && (
              <div className="space-y-2.5">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Ready-Made Blocks
                  </h4>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Click any block to drop styled sections directly onto the paper.
                  </p>
                </div>
                {[
                  { id: 'heading', title: 'Section Heading', desc: 'Styled heading + paragraph' },
                  { id: 'compTable', title: 'Compensation Table', desc: 'Monthly & Annual Gross summary' },
                  { id: 'infoGrid', title: 'Employee Info Grid', desc: 'Role, Department, DOJ, Location' },
                  { id: 'callout', title: 'Accent Callout Box', desc: 'Highlighted important note' },
                  { id: 'checklist', title: 'Document Checklist', desc: 'Bullet list of required items' },
                  { id: 'acceptBox', title: 'Acceptance Signature Box', desc: 'Employee sign-off & date grid' },
                ].map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => insertBlock(b.id)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-left transition-all hover:border-indigo-400 hover:bg-indigo-50/50 hover:shadow-xs"
                  >
                    <div>
                      <div className="text-xs font-bold text-slate-800">{b.title}</div>
                      <div className="text-[11px] text-slate-500">{b.desc}</div>
                    </div>
                    <Plus className="size-4 shrink-0 text-indigo-500" />
                  </button>
                ))}
              </div>
            )}

            {toolTab === 'fields' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Issue-Time Inputs
                    </h4>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      HR fills these when issuing a letter.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      patchConfig({
                        extraFields: [
                          ...(editor.config.extraFields || []),
                          { key: '', label: '', type: 'text', required: false },
                        ],
                      })
                    }
                    className="h-7 px-2 text-[11px]"
                  >
                    <Plus className="size-3" /> Add
                  </Button>
                </div>
                {(editor.config.extraFields || []).length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 p-3 text-[11px] text-slate-400">
                    No extra inputs configured. Add one for dates, revised salaries, or remarks.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {(editor.config.extraFields || []).map((f, i) => (
                      <div key={i} className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                        <div className="flex items-center justify-between gap-1">
                          <Input
                            className="h-7 font-mono text-[11px]"
                            placeholder="key (e.g. newSalary)"
                            value={f.key}
                            onChange={(e) =>
                              updateExtra(i, {
                                key: e.target.value.replace(/[^a-zA-Z0-9_]/g, '_'),
                              })
                            }
                          />
                          <button
                            type="button"
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            onClick={() =>
                              patchConfig({
                                extraFields: (editor.config.extraFields || []).filter((_, idx) => idx !== i),
                              })
                            }
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                        <Input
                          className="h-7 text-[11px]"
                          placeholder="Label shown to HR"
                          value={f.label}
                          onChange={(e) => updateExtra(i, { label: e.target.value })}
                        />
                        <div className="flex items-center justify-between gap-2">
                          <Select
                            className="h-7 text-[11px]"
                            value={f.type || 'text'}
                            onChange={(e) =>
                              updateExtra(i, { type: e.target.value as LetterExtraField['type'] })
                            }
                          >
                            <option value="text">Text</option>
                            <option value="date">Date</option>
                            <option value="number">Number</option>
                            <option value="textarea">Long text</option>
                          </Select>
                          <label className="flex items-center gap-1 text-[11px] text-slate-600">
                            <input
                              type="checkbox"
                              checked={!!f.required}
                              onChange={(e) => updateExtra(i, { required: e.target.checked })}
                            />
                            Required
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {toolTab === 'details' && (
              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Template Settings
                </h4>
                <label className="block text-[11px] font-semibold text-slate-600">
                  Template Name *
                  <Input
                    className="mt-1 h-8 text-xs"
                    value={editor.name}
                    onChange={(e) => setEditor({ ...editor, name: e.target.value })}
                  />
                </label>
                <label className="block text-[11px] font-semibold text-slate-600">
                  Unique Code *
                  <Input
                    className="mt-1 h-8 font-mono text-xs"
                    value={editor.code}
                    disabled={!!editor.id}
                    onChange={(e) => setEditor({ ...editor, code: e.target.value.toUpperCase() })}
                  />
                </label>
                <label className="block text-[11px] font-semibold text-slate-600">
                  Category / Type
                  <Select
                    className="mt-1 h-8 text-xs"
                    value={editor.config.letterType}
                    onChange={(e) => patchConfig({ letterType: e.target.value as LetterTypeKey })}
                  >
                    {(catalog?.letterTypes || [{ key: 'CUSTOM', label: 'Custom Letter' }]).map((t) => (
                      <option key={t.key} value={t.key}>
                        {t.label}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="block text-[11px] font-semibold text-slate-600">
                  Card Description
                  <Input
                    className="mt-1 h-8 text-xs"
                    value={editor.description}
                    onChange={(e) => setEditor({ ...editor, description: e.target.value })}
                  />
                </label>
                <div className="border-t border-slate-100 pt-3 space-y-2.5">
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Signatory Name
                    <Input
                      className="mt-1 h-8 text-xs"
                      value={editor.config.signatoryName || ''}
                      onChange={(e) => patchConfig({ signatoryName: e.target.value })}
                    />
                  </label>
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Signatory Title
                    <Input
                      className="mt-1 h-8 text-xs"
                      value={editor.config.signatoryTitle || ''}
                      onChange={(e) => patchConfig({ signatoryTitle: e.target.value })}
                    />
                  </label>
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Footer Text
                    <Input
                      className="mt-1 h-8 text-xs"
                      value={editor.config.footer || ''}
                      onChange={(e) => patchConfig({ footer: e.target.value })}
                    />
                  </label>
                </div>
                <label className="flex items-center gap-2 pt-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={editor.isActive}
                    onChange={(e) => setEditor({ ...editor, isActive: e.target.checked })}
                    className="accent-indigo-600"
                  />
                  Active for issuing
                </label>
              </div>
            )}
          </div>

          {/* ─── CENTER A4 PAPER WORKSPACE ─── */}
          <div className="flex min-w-0 flex-1 flex-col items-center overflow-auto bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] bg-[#eef2f7] [background-size:18px_18px] p-5 sm:p-8">
            {mode === 'canvas' ? (
              <div
                style={{
                  width: '760px',
                  maxWidth: '100%',
                  transform: zoom === 100 ? undefined : `scale(${zoom / 100})`,
                  transformOrigin: 'top center',
                  fontFamily: fontStack,
                  fontSize: `${design.fontSize || 14}px`,
                  padding: `${design.paddingPx || 40}px`,
                  border: design.showBorder ? `1.5px solid ${accent}` : '1px solid #e2e8f0',
                }}
                className="relative min-h-[1040px] shrink-0 overflow-hidden rounded-lg bg-white text-slate-900 shadow-[0_18px_55px_-20px_rgba(15,23,42,0.28)]"
              >
                {/* Optional Watermark */}
                {design.watermarkText && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
                    <span
                      className="select-none whitespace-nowrap text-6xl font-extrabold uppercase tracking-[0.2em]"
                      style={{ color: accent, opacity: 0.06, transform: 'rotate(-32deg)' }}
                    >
                      {design.watermarkText}
                    </span>
                  </div>
                )}

                {/* LETTERHEAD HEADER (click to style) */}
                <div
                  onClick={() => setToolTab('design')}
                  title="Click to customize letterhead, logo & colors"
                  className="group relative cursor-pointer transition-opacity hover:opacity-95"
                  style={
                    headerStyle === 'banner'
                      ? {
                          backgroundColor: accent,
                          color: '#ffffff',
                          padding: `24px ${design.paddingPx || 40}px`,
                          margin: `-${design.paddingPx || 40}px -${design.paddingPx || 40}px 24px -${design.paddingPx || 40}px`,
                        }
                      : headerStyle === 'centered'
                        ? { textAlign: 'center', borderBottom: `2px solid ${accent}`, paddingBottom: 14, marginBottom: 22 }
                        : headerStyle === 'minimal'
                          ? { borderBottom: '1px solid #e2e8f0', paddingBottom: 16, marginBottom: 20 }
                          : { borderBottom: `2px solid ${accent}`, paddingBottom: 12, marginBottom: 22 }
                  }
                >
                  <span className="pointer-events-none absolute right-1 top-1 hidden rounded bg-slate-900/75 px-1.5 py-0.5 text-[9px] font-sans font-semibold text-white group-hover:inline">
                    Customize Header
                  </span>
                  {headerStyle === 'centered' ? (
                    <div className="flex flex-col items-center">
                      {design.logoUrl && (
                        <img src={design.logoUrl} alt={companyLabel} className="mb-2 max-h-12 max-w-[180px] object-contain" />
                      )}
                      <div className="text-[22px] font-bold" style={{ color: accent }}>{companyLabel}</div>
                      {design.companyTagline && (
                        <div className="mt-0.5 text-xs text-slate-500">{design.companyTagline}</div>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3">
                        {headerStyle === 'minimal' && design.logoUrl && (
                          <img src={design.logoUrl} alt={companyLabel} className="max-h-11 max-w-[160px] object-contain" />
                        )}
                        <div>
                          <div
                            className="text-[21px] font-bold leading-tight"
                            style={{ color: headerStyle === 'banner' ? '#ffffff' : headerStyle === 'minimal' ? '#0f172a' : accent }}
                          >
                            {companyLabel}
                          </div>
                          {design.companyTagline && (
                            <div
                              className="mt-0.5 text-xs"
                              style={{ color: headerStyle === 'banner' ? 'rgba(255,255,255,0.85)' : '#64748b' }}
                            >
                              {design.companyTagline}
                            </div>
                          )}
                        </div>
                      </div>
                      {headerStyle !== 'minimal' && design.logoUrl ? (
                        <img src={design.logoUrl} alt={companyLabel} className="max-h-12 max-w-[180px] object-contain" />
                      ) : headerStyle === 'minimal' ? (
                        <div className="h-1 w-10 rounded-full" style={{ backgroundColor: accent }} />
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setToolTab('design')
                            logoInputRef.current?.click()
                          }}
                          className={`hidden items-center gap-1 rounded-lg border border-dashed px-2.5 py-1.5 text-[10px] font-sans font-semibold group-hover:flex ${
                            headerStyle === 'banner'
                              ? 'border-white/50 text-white hover:bg-white/10'
                              : 'border-slate-300 text-slate-500 hover:border-indigo-400 hover:text-indigo-600'
                          }`}
                        >
                          <ImageIcon className="size-3" /> Add Logo
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Ref / Date Bar */}
                {design.showRefBar !== false && (
                  <div className="mb-4 flex items-center justify-between text-[0.92em] text-slate-600">
                    <div>
                      <strong>Ref:</strong>{' '}
                      <span className="font-mono text-[0.9em]">LTR-2026-0001</span>
                    </div>
                    <div>
                      <strong>Date:</strong>{' '}
                      <span className="font-mono text-[0.9em]">{`{{letter.date}}`}</span>
                    </div>
                  </div>
                )}

                {/* Recipient */}
                <div className="mb-4">
                  <p className="m-0">To,</p>
                  <p className="m-0 mt-0.5 font-bold">
                    <span className={CHIP_CLASS}>{`{{employee.name}}`}</span>
                  </p>
                </div>

                {/* Inline Editable Subject */}
                <div
                  className="mb-5 flex items-center gap-1.5 rounded-r-md px-3 py-2"
                  style={{ borderLeft: `3px solid ${accent}`, backgroundColor: `${accent}0d` }}
                >
                  <strong className="shrink-0">Subject:</strong>
                  <input
                    ref={subjectRef}
                    type="text"
                    value={editor.config.subject}
                    onFocus={() => {
                      lastTargetRef.current = 'subject'
                    }}
                    onChange={(e) => patchConfig({ subject: e.target.value })}
                    placeholder="Enter letter subject..."
                    className="w-full bg-transparent font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none"
                  />
                </div>

                {/* INLINE WYSIWYG DOCUMENT BODY */}
                <div
                  ref={canvasRef}
                  contentEditable
                  suppressContentEditableWarning
                  onFocus={() => {
                    lastTargetRef.current = 'body'
                  }}
                  onInput={syncBodyFromCanvas}
                  onMouseUp={captureSelection}
                  onKeyUp={captureSelection}
                  onBlur={() => {
                    captureSelection()
                    syncBodyFromCanvas()
                  }}
                  className="relative z-10 min-h-[420px] rounded-md p-1 leading-[1.65] outline-none ring-indigo-300/60 transition-shadow focus:ring-2 [&_h2]:mb-2 [&_h2]:mt-5 [&_h2]:text-[18px] [&_h2]:font-bold [&_h3]:mb-1.5 [&_h3]:mt-4 [&_h3]:text-[15px] [&_h3]:font-bold [&_p]:mb-3 [&_ul]:mb-3 [&_ul]:ml-5 [&_ul]:list-disc [&_ol]:mb-3 [&_ol]:ml-5 [&_ol]:list-decimal [&_blockquote]:my-3 [&_blockquote]:border-l-4 [&_blockquote]:border-slate-300 [&_blockquote]:pl-3 [&_blockquote]:italic [&_blockquote]:text-slate-600"
                />

                {/* Inline Editable Signatory */}
                <div className="relative z-10 mt-10">
                  <p className="mb-9 text-slate-800">
                    For <strong>{companyLabel}</strong>
                  </p>
                  {design.signatureLine && (
                    <div className="mb-1.5 w-48 border-t border-slate-500" />
                  )}
                  <input
                    type="text"
                    value={editor.config.signatoryName || ''}
                    onChange={(e) => patchConfig({ signatoryName: e.target.value })}
                    placeholder="Authorised Signatory"
                    style={{ color: accent }}
                    className="block w-64 bg-transparent font-bold focus:outline-none focus:ring-1 focus:ring-indigo-300 rounded px-0.5"
                  />
                  <input
                    type="text"
                    value={editor.config.signatoryTitle || ''}
                    onChange={(e) => patchConfig({ signatoryTitle: e.target.value })}
                    placeholder="Signatory Title (e.g. Human Resources)"
                    className="block w-64 bg-transparent text-[0.9em] text-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-300 rounded px-0.5"
                  />
                </div>

                {/* Inline Editable Footer */}
                <div className="relative z-10 mt-8 border-t border-slate-200 pt-2.5">
                  <input
                    type="text"
                    value={editor.config.footer || ''}
                    onChange={(e) => patchConfig({ footer: e.target.value })}
                    placeholder="Optional footer line..."
                    className="w-full bg-transparent text-[11px] text-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-300 rounded px-0.5"
                  />
                </div>
              </div>
            ) : (
              /* LIVE SERVER PREVIEW */
              <div className="w-full max-w-[820px]">
                {previewError ? (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">
                    {previewError}
                  </div>
                ) : previewLoading ? (
                  <div className="flex h-[680px] items-center justify-center rounded-xl border border-slate-200 bg-white text-xs text-slate-500 shadow-lg">
                    Rendering live document preview…
                  </div>
                ) : previewHtml ? (
                  <iframe
                    title="Live Document Preview"
                    srcDoc={previewHtml}
                    sandbox=""
                    className="min-h-[1040px] w-full rounded-lg border border-slate-200 bg-white shadow-[0_18px_55px_-20px_rgba(15,23,42,0.28)]"
                  />
                ) : null}
              </div>
            )}
          </div>
        </div>

        {/* ─── STUDIO BOTTOM STATUS BAR ─── */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-2 text-[11px] text-slate-500">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-3.5 text-emerald-600 shrink-0" />
            <span>
              Tenant-isolated: edits apply immediately across <strong>HR Letters</strong> &amp;{' '}
              <strong>Generate Offer Letter</strong> for this organization only.
            </span>
          </div>
          <span className="font-mono text-[10px] text-slate-400">
            Font: {design.fontFamily || 'serif'} · {design.fontSize || 14}px · Header: {headerStyle}
          </span>
        </div>
      </div>
    </div>
  )
}
