'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  Download,
  Eraser,
  Eye,
  Hand,
  MessageSquare,
  Paintbrush,
  Redo2,
  Save,
  Square,
  ImagePlus,
  Star,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import {
  buildResumeDocxBytesUrl,
  buildResumeInlineAssetUrl,
  buildResumeViewerUrl,
  buildResumeWordPdfUrl,
  canPreviewResumeAsHtml,
  isImageResume,
  isPdfResume,
  isTextResume,
  normalizeResumeHref,
} from '../../lib/resumePreview';
import { ResumeDocxEditor, type ResumeDocxEditorHandle } from './ResumeDocxEditor';
import { ResumeWordFileViewer } from './ResumeWordFileViewer';
import { SaasaCvRasterResumePreview } from './SaasaCvRasterResumePreview';
import {
  colorWithOpacity,
  DEFAULT_SAASA_CV_COMPANY_LOGO,
  SAASA_CV_ANNOTATION_COLORS,
  SAASA_CV_COLOR_PRESETS,
  SAASA_CV_DEFAULT_OPACITY,
  saasaCvDocYFromPageLocal,
  saasaCvLogoDocPositions,
  saasaCvPageLocalYFromDocY,
  pdfTextLayerHtmlHasEdits,
  type SaasaCvAnnotation,
  type SaasaCvAnnotationType,
  type SaasaCvCompanyLogo,
  type SaasaCvLogoApplyTo,
  type SaasaCvPoint,
} from '../../lib/saasaCvAnnotations';
import {
  clearSaasaCvPdfBytesCache,
  fetchSaasaCvPdfBytes,
  measureSaasaPdfPageHeightsPx,
  renderSaasaPdfPages,
  type SaasaCvPdfDocumentMeta,
} from '../../lib/saasaCvPdfRender';
import {
  applyInPlacePdfTextHtmlToHost,
  attachInPlacePdfTextToHost,
  collectInPlacePdfTextHtml,
  collectInPlacePdfTextHtmlRaw,
  enforcePdfPageLayout,
  findPdfLineAtClientPoint,
  resyncInPlacePdfTextLayers,
  setInPlacePdfTextEditing,
  type WordPdfLineHit,
} from '../../lib/saasaCvPdfTextLayer';
import {
  clientToPaintSurfacePercent,
  type DraftPaint,
  findAnnotationsHitByEraser,
  redrawPaintCanvas,
  syncCanvasToDocumentSize,
} from '../../lib/saasaCvPaintCanvas';

type ActiveTool = SaasaCvAnnotationType | 'eraser' | 'scroll' | 'editText' | null;

type SaasaCvEditorSnapshot = {
  annotations: SaasaCvAnnotation[];
  documentHtml: string | null;
  pdfTextLayerHtml: string[] | null;
};

function isAnnotateOverlayTool(tool: ActiveTool): boolean {
  return (
    tool === 'draw' ||
    tool === 'highlight' ||
    tool === 'eraser' ||
    tool === 'comment' ||
    tool === 'important'
  );
}

interface SaasaCvAnnotationModalProps {
  isOpen: boolean;
  onClose: () => void;
  resumeUrl: string | null;
  candidateName?: string;
  initialAnnotations?: SaasaCvAnnotation[];
  initialCompanyLogo?: SaasaCvCompanyLogo | null;
  initialDocumentHtml?: string | null;
  initialPdfTextLayerHtml?: string[] | null;
  canEdit?: boolean;
  saving?: boolean;
  onSave?: (
    items: SaasaCvAnnotation[],
    exportPayload: Blob | HTMLCanvasElement | null,
    companyLogo: SaasaCvCompanyLogo | null,
    fullSnapshot?: boolean,
    documentEdits?: {
      documentHtml?: string | null;
      pdfTextLayerHtml?: string[] | null;
      wordTextReplacements?: { from: string; to: string }[] | null;
      wordDocxBase64?: string | null;
      wordDocxBlob?: Blob | null;
      wordDocument?: boolean;
    }
  ) => Promise<boolean>;
  onExportError?: (message: string) => void;
}

function newId(): string {
  return `saasa-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function collapseWordLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function resolveWordLineOverride(text: string, overrides: { from: string; to: string }[]): string {
  const key = collapseWordLine(text);
  for (let i = overrides.length - 1; i >= 0; i -= 1) {
    const item = overrides[i];
    if (collapseWordLine(item.from) === key || collapseWordLine(item.to) === key) return item.to;
  }
  return text;
}

function paintWordLineOnCanvas(
  canvas: HTMLCanvasElement,
  hit: WordPdfLineHit,
  text: string,
  ink: string,
  paper: string
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return;
  const sx = canvas.width / rect.width;
  const sy = canvas.height / rect.height;
  const x = hit.left * sx;
  const y = hit.top * sy;
  const fontSize = Math.max(8, hit.fontSize * sy);
  ctx.save();
  ctx.font = `${hit.fontStyle} ${hit.fontWeight} ${fontSize}px ${hit.fontFamily || 'Calibri, sans-serif'}`;
  const textWidth = ctx.measureText(text).width;
  const width = Math.min(canvas.width - x, Math.max(hit.width * sx, textWidth) + 8 * sx);
  const height = Math.max(hit.height * sy, fontSize * 1.25);
  ctx.fillStyle = paper;
  ctx.fillRect(x - 2, y - sy, Math.max(4, width), height + 2 * sy);
  ctx.fillStyle = ink;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + height / 2);
  ctx.restore();
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function wordLineColors(
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number
): { ink: string; paper: string } {
  const fallback = { ink: '#111827', paper: '#ffffff' };
  const ctx = canvas.getContext('2d');
  if (!ctx) return fallback;
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return fallback;
  const x = Math.min(canvas.width - 1, Math.max(0, Math.floor(((clientX - rect.left) / rect.width) * canvas.width)));
  const y = Math.min(
    canvas.height - 1,
    Math.max(0, Math.floor(((clientY - rect.top) / rect.height) * canvas.height) - 8)
  );
  let pixel: Uint8ClampedArray;
  try {
    pixel = ctx.getImageData(x, y, 1, 1).data;
  } catch {
    return fallback;
  }
  const lum = (pixel[0] * 299 + pixel[1] * 587 + pixel[2] * 114) / 1000;
  return {
    ink: lum > 160 ? '#111827' : '#ffffff',
    paper: `rgb(${pixel[0]}, ${pixel[1]}, ${pixel[2]})`,
  };
}

const TOOL_CONFIG: {
  type: ActiveTool;
  label: string;
  hint: string;
  icon: React.ReactNode;
  usesBrush: boolean;
}[] = [
  {
    type: 'scroll',
    label: 'Scroll CV',
    hint: 'Scroll this panel to move through all CV pages',
    icon: <Hand size={16} />,
    usesBrush: false,
  },
  {
    type: 'editText',
    label: 'Edit text',
    hint: 'Click any line on the CV to edit text in the same position',
    icon: <Type size={16} />,
    usesBrush: false,
  },
  {
    type: 'draw',
    label: 'Brush',
    hint: 'Click and drag — smooth paint like MS Paint',
    icon: <Paintbrush size={16} />,
    usesBrush: true,
  },
  {
    type: 'highlight',
    label: 'Fill box',
    hint: 'Drag a solid rectangle over text',
    icon: <Square size={16} />,
    usesBrush: true,
  },
  {
    type: 'eraser',
    label: 'Eraser',
    hint: 'Drag over paint or highlights to remove them',
    icon: <Eraser size={16} />,
    usesBrush: false,
  },
  {
    type: 'comment',
    label: 'Comment',
    hint: 'Click to pin a note',
    icon: <MessageSquare size={16} />,
    usesBrush: false,
  },
  {
    type: 'important',
    label: 'Important',
    hint: 'Click to mark a spot',
    icon: <Star size={16} />,
    usesBrush: false,
  },
];

const UNDO_MAX = 40;

/** Minimum height of the CV viewer area inside the modal */
const CV_VIEWER_MIN_HEIGHT = 'min(78dvh, 900px)';

/** The CV uses the full preview column so the page is not cut off sideways. */
const CV_VIEWER_MAX_WIDTH = '100%';

function UndoRedoButtons({
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  className = '',
}: {
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  className?: string;
}) {
  return (
    <div className={`flex gap-2 ${className}`}>
      <button
        type="button"
        onClick={onUndo}
        disabled={!canUndo}
        title="Undo (Ctrl+Z)"
        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Undo2 size={15} />
        Undo
      </button>
      <button
        type="button"
        onClick={onRedo}
        disabled={!canRedo}
        title="Redo (Ctrl+Y)"
        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Redo2 size={15} />
        Redo
      </button>
    </div>
  );
}

export function SaasaCvAnnotationModal({
  isOpen,
  onClose,
  resumeUrl,
  candidateName = 'Candidate',
  initialAnnotations = [],
  initialCompanyLogo = null,
  initialDocumentHtml = null,
  initialPdfTextLayerHtml = null,
  canEdit = true,
  saving = false,
  onSave,
  onExportError,
}: SaasaCvAnnotationModalProps) {
  const [portalReady, setPortalReady] = useState(false);
  const href = resumeUrl ? normalizeResumeHref(resumeUrl) : '';
  const isDocxFile = /\.docx($|[?#/])/i.test(href);
  const isWordFile = Boolean(href && canPreviewResumeAsHtml(href));
  const [surfaceChoice, setSurfaceChoice] = useState<'pdf' | 'docx' | null>(null);
  const resumeSurface = surfaceChoice ?? (isDocxFile ? 'docx' : 'pdf');
  const showDocxEditor = isDocxFile && resumeSurface === 'docx';
  const docxEditorRef = useRef<ResumeDocxEditorHandle>(null);
  const [wordPdfFailed, setWordPdfFailed] = useState(false);
  const useWordPdf = isWordFile && !wordPdfFailed;
  const canPdf = Boolean(href && (isPdfResume(href) || useWordPdf));
  const canImage = Boolean(href && isImageResume(href));
  const canWord = isWordFile && !useWordPdf;
  const canText = Boolean(href && isTextResume(href));
  const pdfSourceUrl = useWordPdf ? buildResumeWordPdfUrl(href) : buildResumeViewerUrl(href);

  const [wordPreviewError, setWordPreviewError] = useState<string | null>(null);
  const [wordPreviewReady, setWordPreviewReady] = useState(false);
  const [imagePreviewError, setImagePreviewError] = useState<string | null>(null);
  const [imagePreviewReady, setImagePreviewReady] = useState(false);
  const [imageLoading, setImageLoading] = useState(false);
  const [textPreviewError, setTextPreviewError] = useState<string | null>(null);
  const [textPreviewReady, setTextPreviewReady] = useState(false);
  const [textLoading, setTextLoading] = useState(false);
  const [companyLogo, setCompanyLogo] = useState<SaasaCvCompanyLogo | null>(initialCompanyLogo);
  const [logoDragging, setLogoDragging] = useState(false);
  const companyLogoInputRef = useRef<HTMLInputElement>(null);
  const initialCompanyLogoRef = useRef(initialCompanyLogo);
  initialCompanyLogoRef.current = initialCompanyLogo;
  const [annotations, setAnnotations] = useState<SaasaCvAnnotation[]>(
    Array.isArray(initialAnnotations) ? initialAnnotations : [],
  );
  const [pdfDocMeta, setPdfDocMeta] = useState<SaasaCvPdfDocumentMeta | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const pdfHostRef = useRef<HTMLDivElement>(null);
  const [activeTool, setActiveTool] = useState<ActiveTool>(null);
  const [brushColor, setBrushColor] = useState<string>(SAASA_CV_COLOR_PRESETS[0]);
  const [brushOpacity, setBrushOpacity] = useState(0.55);
  const [brushSizePx, setBrushSizePx] = useState(10);
  const [draft, setDraft] = useState<DraftPaint | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState('');
  const [undoStack, setUndoStack] = useState<SaasaCvEditorSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<SaasaCvEditorSnapshot[]>([]);
  const [spacePanHeld, setSpacePanHeld] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [documentHtml, setDocumentHtml] = useState<string | null>(initialDocumentHtml);
  const [pdfTextLayerHtml, setPdfTextLayerHtml] = useState<string[] | null>(initialPdfTextLayerHtml);
  const [pdfTextEditReady, setPdfTextEditReady] = useState(false);
  const [forcePdfEditorCapture, setForcePdfEditorCapture] = useState(false);
  const [wordEditBusy, setWordEditBusy] = useState(false);
  const [wordLineEdit, setWordLineEdit] = useState<
    (WordPdfLineHit & {
      from: string;
      color: string;
      paper: string;
      hostLeft: number;
      hostTop: number;
    }) | null
  >(null);
  const wordDocxBytesRef = useRef<Uint8Array | null>(null);
  const wordPdfBytesRef = useRef<ArrayBuffer | null>(null);
  const wordEditBusyRef = useRef(false);
  const skipWordCommitRef = useRef(false);
  const wordCommitStartedRef = useRef(false);
  const wordLineCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const wordLineOverridesRef = useRef<{ from: string; to: string }[]>([]);
  const wordPdfRefreshGenRef = useRef(0);
  const wordPdfRefreshTimerRef = useRef<number | null>(null);

  const initialPdfTextLayerHtmlRef = useRef(initialPdfTextLayerHtml);
  initialPdfTextLayerHtmlRef.current = initialPdfTextLayerHtml;

  useEffect(() => {
    setPortalReady(true);
  }, []);

  const surfaceRef = useRef<HTMLDivElement>(null);
  const cvScrollRef = useRef<HTMLDivElement>(null);
  const sidebarScrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const canvasSizeRef = useRef({ width: 0, height: 0 });
  const drawingRef = useRef(false);
  const eraserHitIdsRef = useRef<Set<string>>(new Set());
  const draftRef = useRef<DraftPaint | null>(null);
  const annotationsRef = useRef(annotations);
  const paintRedrawRef = useRef<() => void>(() => {});
  const pdfLoadGenRef = useRef(0);
  const textEditBaselineRef = useRef<SaasaCvEditorSnapshot | null>(null);
  const textUndoPushedRef = useRef(false);

  const initialDocumentHtmlRef = useRef(initialDocumentHtml);
  initialDocumentHtmlRef.current = initialDocumentHtml;

  const initialRef = useRef(initialAnnotations);
  initialRef.current = initialAnnotations;
  draftRef.current = draft;
  annotationsRef.current = annotations;

  const usesBrush = activeTool === 'draw' || activeTool === 'highlight';

  const captureEditorSnapshot = useCallback((): SaasaCvEditorSnapshot => {
    let nextDocumentHtml = documentHtml;
    let nextPdfTextLayerHtml: string[] | null = pdfTextLayerHtml;

    if (canWord && surfaceRef.current) {
      const body = surfaceRef.current.querySelector('.resume-docx-body');
      if (body instanceof HTMLElement) {
        nextDocumentHtml = body.innerHTML;
      }
    }

    if (canPdf && pdfHostRef.current) {
      nextPdfTextLayerHtml = collectInPlacePdfTextHtmlRaw(pdfHostRef.current);
    }

    if (canText && surfaceRef.current) {
      const pre = surfaceRef.current.querySelector('.saasa-txt-editable');
      if (pre instanceof HTMLElement) {
        nextDocumentHtml = pre.textContent ?? '';
      }
    }

    return {
      annotations: [...annotationsRef.current],
      documentHtml: nextDocumentHtml,
      pdfTextLayerHtml: nextPdfTextLayerHtml,
    };
  }, [canWord, canText, canPdf, documentHtml, pdfTextLayerHtml]);

  const applyEditorSnapshot = useCallback(
    (snap: SaasaCvEditorSnapshot) => {
      setAnnotations(snap.annotations);
      annotationsRef.current = snap.annotations;
      setDocumentHtml(snap.documentHtml);
      setPdfTextLayerHtml(snap.pdfTextLayerHtml);

      if (canWord && surfaceRef.current) {
        const body = surfaceRef.current.querySelector('.resume-docx-body');
        if (body instanceof HTMLElement) {
          body.innerHTML = snap.documentHtml ?? '';
        }
      }

      if (canPdf && pdfHostRef.current) {
        const host = pdfHostRef.current;
        if (snap.pdfTextLayerHtml?.some((h) => h.trim())) {
          if (host.querySelector('.saasa-pdf-inplace-layer')) {
            applyInPlacePdfTextHtmlToHost(host, snap.pdfTextLayerHtml, false);
          }
        } else if (host.querySelector('.saasa-pdf-inplace-layer') && href) {
          host.querySelectorAll('.saasa-pdf-inplace-layer').forEach((el) => el.remove());
          setPdfTextEditReady(false);
          if (activeTool === 'editText' || forcePdfEditorCapture) {
            void attachInPlacePdfTextToHost(host, pdfSourceUrl, {
              editing: true,
              savedLayerHtml: null,
            }).then(() => setPdfTextEditReady(true));
          }
        }
      }

      if (canText && surfaceRef.current) {
        const pre = surfaceRef.current.querySelector('.saasa-txt-editable');
        if (pre instanceof HTMLElement) {
          pre.textContent = snap.documentHtml ?? '';
        }
      }

      if (canPdf && pdfHostRef.current) {
        enforcePdfPageLayout(pdfHostRef.current);
      }

      requestAnimationFrame(() => paintRedrawRef.current());
    },
    [canWord, canPdf, canText, href, activeTool, forcePdfEditorCapture]
  );

  const pushEditorUndo = useCallback(
    (snapshot?: SaasaCvEditorSnapshot) => {
      const snap = snapshot ?? captureEditorSnapshot();
      setUndoStack((prev) => [...prev.slice(-(UNDO_MAX - 1)), snap]);
      setRedoStack([]);
    },
    [captureEditorSnapshot]
  );

  const paintRedraw = useCallback(() => {
    const canvas = canvasRef.current;
    const surface = surfaceRef.current;
    if (!canvas || !surface) return;

    let size: { width: number; height: number } | null = null;
    if (canPdf && pdfDocMeta?.totalHeight) {
      // Match the laid-out surface box so brush % lines up on every page (not just the top).
      const synced = syncCanvasToDocumentSize(
        canvas,
        surface.offsetWidth || pdfDocMeta.width,
        surface.offsetHeight || pdfDocMeta.totalHeight
      );
      if (synced) size = { width: synced.width, height: synced.height };
    } else if (!canPdf) {
      const synced = syncCanvasToDocumentSize(
        canvas,
        surface.offsetWidth || surface.clientWidth,
        surface.offsetHeight || surface.clientHeight
      );
      if (synced) size = { width: synced.width, height: synced.height };
    }
    if (!size) return;

    canvasSizeRef.current = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    redrawPaintCanvas(
      ctx,
      size.width,
      size.height,
      annotationsRef.current,
      draftRef.current,
      { color: brushColor, opacity: brushOpacity, sizePx: brushSizePx }
    );
  }, [brushColor, brushOpacity, brushSizePx, pdfDocMeta, canPdf]);

  paintRedrawRef.current = paintRedraw;

  useEffect(() => {
    if (!isOpen) {
      pdfLoadGenRef.current += 1;
      clearSaasaCvPdfBytesCache();
      return;
    }
    setAnnotations([...initialRef.current]);
    setActiveTool('scroll');
    setSpacePanHeld(false);
    setDraft(null);
    setEditingId(null);
    setDraftText('');
    setPdfDocMeta(null);
    setPdfLoading(false);
    setPdfError(null);
    setWordPdfFailed(false);
    setWordEditBusy(false);
    setWordLineEdit(null);
    wordDocxBytesRef.current = null;
    wordPdfBytesRef.current = null;
    wordEditBusyRef.current = false;
    wordLineCanvasRef.current = null;
    wordLineOverridesRef.current = [];
    wordPdfRefreshGenRef.current += 1;
    if (wordPdfRefreshTimerRef.current) {
      window.clearTimeout(wordPdfRefreshTimerRef.current);
      wordPdfRefreshTimerRef.current = null;
    }
    setWordPreviewReady(false);
    setWordPreviewError(null);
    setImagePreviewReady(false);
    setImagePreviewError(null);
    setImageLoading(false);
    setTextPreviewReady(false);
    setTextPreviewError(null);
    setTextLoading(false);
    setCompanyLogo(initialCompanyLogoRef.current);
    setLogoDragging(false);
    setUndoStack([]);
    setRedoStack([]);
    setDocumentHtml(initialDocumentHtmlRef.current);
    setPdfTextLayerHtml(initialPdfTextLayerHtmlRef.current);
    setPdfTextEditReady(false);
    textEditBaselineRef.current = null;
    textUndoPushedRef.current = false;
    drawingRef.current = false;
    eraserHitIdsRef.current = new Set();
  }, [isOpen]);

  useEffect(() => {
    paintRedraw();
  }, [annotations, draft, brushColor, brushOpacity, brushSizePx, paintRedraw, isOpen]);

  // Tool switch (e.g. Edit text ↔ Brush) must redraw stored strokes + colors on the canvas.
  useEffect(() => {
    if (!isOpen) return;
    const frame = window.requestAnimationFrame(() => paintRedrawRef.current());
    return () => window.cancelAnimationFrame(frame);
  }, [isOpen, activeTool]);

  useEffect(() => {
    if (!isOpen) setSurfaceChoice(null);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !canPdf || !href) return;
    if (isDocxFile && resumeSurface !== 'pdf') return;

    const gen = ++pdfLoadGenRef.current;
    let cancelled = false;
    const viewerUrl = pdfSourceUrl;

    setPdfLoading(true);
    setPdfError(null);

    const loadPdf = () => {
      const host = pdfHostRef.current;
      if (!host) return false;

      void renderSaasaPdfPages(host, viewerUrl, {
          isCurrent: () => !cancelled && gen === pdfLoadGenRef.current,
        })
        .then((meta) => {
          if (cancelled || gen !== pdfLoadGenRef.current) return;
          enforcePdfPageLayout(host);
          const measured = measureSaasaPdfPageHeightsPx(host);
          const pageHeightsPx = measured.length ? measured : meta.pageHeightsPx;
          const totalHeight = pageHeightsPx.reduce((sum, h) => sum + h, 0) || meta.totalHeight;
          setPdfDocMeta({
            ...meta,
            pageHeightsPx,
            totalHeight,
            pageCount: Math.max(meta.pageCount, pageHeightsPx.length),
          });
          host.style.minHeight = `${totalHeight}px`;
          requestAnimationFrame(() => {
            enforcePdfPageLayout(host);
            paintRedrawRef.current();
          });
        })
        .catch((e: unknown) => {
          if (cancelled || gen !== pdfLoadGenRef.current) return;
          if (e instanceof DOMException && e.name === 'AbortError') return;
          if (useWordPdf) {
            setPdfError(null);
            setPdfDocMeta(null);
            setWordPdfFailed(true);
            return;
          }
          setPdfError(e instanceof Error ? e.message : 'Failed to load CV');
          setPdfDocMeta(null);
        })
        .finally(() => {
          if (cancelled || gen !== pdfLoadGenRef.current) return;
          setPdfLoading(false);
        });
      return true;
    };

    if (!loadPdf()) {
      const id = window.requestAnimationFrame(() => {
        if (!cancelled && gen === pdfLoadGenRef.current) loadPdf();
      });
      return () => {
        cancelled = true;
        window.cancelAnimationFrame(id);
      };
    }

    return () => {
      cancelled = true;
    };
  }, [isOpen, canPdf, href, pdfSourceUrl, useWordPdf, isDocxFile, resumeSurface]);

  useEffect(() => {
    if (!isOpen || !useWordPdf || !href) return;
    let cancelled = false;
    void fetch(buildResumeDocxBytesUrl(href))
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((buf) => {
        if (cancelled || !buf || buf.byteLength < 1000 || wordDocxBytesRef.current) return;
        wordDocxBytesRef.current = new Uint8Array(buf);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isOpen, useWordPdf, href]);

  useEffect(() => {
    if (!isOpen || !canPdf || !href || !pdfDocMeta?.totalHeight) return;

    const host = pdfHostRef.current;
    if (!host?.querySelector('canvas')) return;

    if (useWordPdf) {
      host.querySelectorAll('.saasa-pdf-inplace-layer').forEach((el) => el.remove());
      setPdfTextEditReady(false);
      return;
    }

    const wantEdit = activeTool === 'editText' || forcePdfEditorCapture;
    const existingLayers = host.querySelector(`.saasa-pdf-inplace-layer`);

    // Flush live Edit-text deletions into React before toggling tools.
    // Do not re-apply React HTML over live layers — that restored removed text on Scroll.
    let saved = pdfTextLayerHtml ?? initialPdfTextLayerHtmlRef.current;
    if (!wantEdit && existingLayers) {
      const layers = collectInPlacePdfTextHtml(host);
      if (pdfTextLayerHtmlHasEdits(layers)) {
        saved = layers;
        const prev = pdfTextLayerHtml;
        const changed =
          !prev ||
          prev.length !== layers.length ||
          prev.some((h, i) => h !== layers[i]);
        if (changed) setPdfTextLayerHtml(layers);
      }
    }

    const hasSavedEdits = pdfTextLayerHtmlHasEdits(saved);
    const hasLiveEdits = Boolean(
      host.querySelector(
        '.saasa-pdf-inplace-line--edited, .saasa-pdf-inplace-line--cleared, [data-saasa-touched="1"]',
      ),
    );

    // Plain PDF view only when nothing was cleared/edited (state or live DOM).
    if (!wantEdit && !hasSavedEdits && !hasLiveEdits) {
      setInPlacePdfTextEditing(host, false);
      return;
    }

    if (existingLayers) {
      setInPlacePdfTextEditing(host, wantEdit);
      setPdfTextEditReady(true);
      enforcePdfPageLayout(host);
      return;
    }

    let cancelled = false;
    const viewerUrl = pdfSourceUrl;

    void attachInPlacePdfTextToHost(host, viewerUrl, {
      editing: wantEdit || hasSavedEdits,
      readOnly: !wantEdit,
      savedLayerHtml: saved,
    })
      .then(() => {
        if (cancelled) return;
        setPdfTextEditReady(true);
        enforcePdfPageLayout(host);
        // Ensure cleared overlays stay visible even when not in Edit text.
        setInPlacePdfTextEditing(host, wantEdit);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setPdfError(e instanceof Error ? e.message : 'Failed to prepare CV text for editing');
        setPdfTextEditReady(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, canPdf, href, pdfSourceUrl, pdfDocMeta?.totalHeight, activeTool, forcePdfEditorCapture, pdfTextLayerHtml, useWordPdf]);

  // Keep pointer-events / z-index in sync when only the tool changes after layers exist.
  useEffect(() => {
    if (useWordPdf || !canPdf || !pdfHostRef.current || !pdfTextEditReady) return;
    const host = pdfHostRef.current;
    if (!host.querySelector(`.saasa-pdf-inplace-layer`)) return;
    const wantEdit = activeTool === 'editText' || forcePdfEditorCapture;
    setInPlacePdfTextEditing(host, wantEdit);
  }, [activeTool, forcePdfEditorCapture, canPdf, pdfTextEditReady, useWordPdf]);

  useEffect(() => {
    if (!isOpen || !canImage) {
      setImagePreviewReady(false);
      setImagePreviewError(null);
      setImageLoading(false);
      return;
    }
    setImagePreviewReady(false);
    setImagePreviewError(null);
    setImageLoading(true);
  }, [isOpen, canImage, href]);

  useEffect(() => {
    if (!isOpen || !canText) {
      setTextPreviewReady(false);
      setTextPreviewError(null);
      setTextLoading(false);
      return;
    }
    setTextPreviewReady(false);
    setTextPreviewError(null);
    setTextLoading(true);
  }, [isOpen, canText, href]);

  useEffect(() => {
    if (!isOpen || !surfaceRef.current) return;
    if (!pdfDocMeta?.totalHeight && !wordPreviewReady && !imagePreviewReady && !textPreviewReady) {
      return;
    }
    let frame = 0;
    const ro = new ResizeObserver(() => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        if (canPdf && pdfHostRef.current) {
          resyncInPlacePdfTextLayers(pdfHostRef.current);
          enforcePdfPageLayout(pdfHostRef.current);
          const measured = measureSaasaPdfPageHeightsPx(pdfHostRef.current);
          if (measured.length) {
            const totalHeight = measured.reduce((sum, h) => sum + h, 0);
            setPdfDocMeta((prev) => {
              if (!prev) return prev;
              const sameCount = prev.pageHeightsPx?.length === measured.length;
              const sameHeights =
                sameCount &&
                prev.pageHeightsPx.every((h, i) => Math.abs(h - measured[i]) < 2);
              if (sameHeights && Math.abs(prev.totalHeight - totalHeight) < 2) return prev;
              pdfHostRef.current && (pdfHostRef.current.style.minHeight = `${totalHeight}px`);
              return {
                ...prev,
                pageHeightsPx: measured,
                totalHeight,
                pageCount: Math.max(prev.pageCount, measured.length),
              };
            });
          }
        }
        paintRedrawRef.current();
      });
    });
    ro.observe(surfaceRef.current);
    return () => {
      window.cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, [isOpen, pdfDocMeta?.totalHeight, wordPreviewReady, imagePreviewReady, textPreviewReady]);

  useEffect(() => {
    if (!activeTool) return;
    if (activeTool === 'draw' || activeTool === 'highlight') {
      setBrushColor(SAASA_CV_ANNOTATION_COLORS[activeTool]);
      setBrushOpacity(SAASA_CV_DEFAULT_OPACITY[activeTool]);
    }
  }, [activeTool]);

  const handleWordPreviewReady = useCallback(() => {
    setWordPreviewReady(true);
    setWordPreviewError(null);
    requestAnimationFrame(() => paintRedrawRef.current());
  }, []);

  const handleWordPreviewError = useCallback((message: string) => {
    setWordPreviewError(message);
    setWordPreviewReady(false);
  }, []);

  const handleImagePreviewReady = useCallback(() => {
    setImagePreviewReady(true);
    setImagePreviewError(null);
    setImageLoading(false);
    requestAnimationFrame(() => paintRedrawRef.current());
  }, []);

  const handleImagePreviewError = useCallback((message?: string) => {
    setImagePreviewError(message || 'Failed to load CV image');
    setImagePreviewReady(false);
    setImageLoading(false);
  }, []);

  const handleTextPreviewReady = useCallback(() => {
    setTextPreviewReady(true);
    setTextPreviewError(null);
    setTextLoading(false);
    requestAnimationFrame(() => paintRedrawRef.current());
  }, []);

  const handleTextPreviewError = useCallback((message?: string) => {
    setTextPreviewError(message || 'Failed to load CV text');
    setTextPreviewReady(false);
    setTextLoading(false);
  }, []);

  const pointerToDocPercent = (clientX: number, clientY: number) => {
    const surface = surfaceRef.current;
    const scrollEl = cvScrollRef.current;
    if (!surface || !scrollEl) return null;

    const w = surface.offsetWidth || pdfDocMeta?.width || 1;
    const h = surface.offsetHeight || pdfDocMeta?.totalHeight || 1;
    return clientToPaintSurfacePercent(clientX, clientY, surface, scrollEl, w, h);
  };

  const logoPageHeightsPx =
    canPdf && pdfDocMeta?.pageHeightsPx?.length
      ? pdfDocMeta.pageHeightsPx
      : pdfDocMeta?.totalHeight
        ? [pdfDocMeta.totalHeight]
        : [];

  const getVisibleLogoPageIndex = useCallback(() => {
    const heights = logoPageHeightsPx;
    const scrollEl = cvScrollRef.current;
    if (!heights.length) return 0;
    if (!scrollEl) return 0;
    const mid = scrollEl.scrollTop + scrollEl.clientHeight * 0.3;
    let acc = 0;
    for (let i = 0; i < heights.length; i++) {
      acc += heights[i];
      if (mid < acc) return i;
    }
    return Math.max(0, heights.length - 1);
  }, [logoPageHeightsPx]);

  const resolveLogoDocHeight = useCallback(() => {
    if (canPdf && pdfDocMeta?.totalHeight) return pdfDocMeta.totalHeight;
    const fromPages = logoPageHeightsPx.reduce((s, h) => s + h, 0);
    if (fromPages > 0) return fromPages;
    return surfaceRef.current?.offsetHeight || 1;
  }, [canPdf, logoPageHeightsPx, pdfDocMeta?.totalHeight]);

  const syncLogoPlacement = useCallback(
    (prev: SaasaCvCompanyLogo, patch: Partial<SaasaCvCompanyLogo>): SaasaCvCompanyLogo => {
      const next: SaasaCvCompanyLogo = { ...prev, ...patch };
      const applyTo: SaasaCvLogoApplyTo = next.applyTo === 'all' ? 'all' : 'current';
      next.applyTo = applyTo;
      const heights = logoPageHeightsPx;
      const total = resolveLogoDocHeight();
      if (!heights.length || total <= 0) {
        if (next.pageY == null) next.pageY = next.y;
        return next;
      }

      if (patch.pageY != null && Number.isFinite(Number(patch.pageY))) {
        const pageY = Math.min(100, Math.max(0, Number(patch.pageY)));
        next.pageY = pageY;
        next.y = saasaCvDocYFromPageLocal(
          applyTo === 'all' ? 0 : getVisibleLogoPageIndex(),
          pageY,
          heights,
          total,
        );
        return next;
      }

      if (patch.applyTo === 'all') {
        const pageY =
          next.pageY != null
            ? Math.min(100, Math.max(0, next.pageY))
            : saasaCvPageLocalYFromDocY(next.y, heights, total);
        next.pageY = pageY;
        next.y = saasaCvDocYFromPageLocal(0, pageY, heights, total);
        return next;
      }

      if (patch.applyTo === 'current') {
        const pageY =
          next.pageY != null
            ? Math.min(100, Math.max(0, next.pageY))
            : saasaCvPageLocalYFromDocY(next.y, heights, total);
        next.pageY = pageY;
        next.y = saasaCvDocYFromPageLocal(getVisibleLogoPageIndex(), pageY, heights, total);
        return next;
      }

      if (patch.y != null) {
        next.pageY = saasaCvPageLocalYFromDocY(next.y, heights, total);
      } else if (next.pageY == null) {
        next.pageY = saasaCvPageLocalYFromDocY(next.y, heights, total);
      }
      return next;
    },
    [getVisibleLogoPageIndex, logoPageHeightsPx, resolveLogoDocHeight],
  );

  const placePin = useCallback(
    (clientX: number, clientY: number, type: 'comment' | 'important') => {
      const pt = pointerToDocPercent(clientX, clientY);
      if (!canEdit || !pt) return;
      const { x, y } = pt;
      pushEditorUndo();
      const id = newId();
      setAnnotations((prev) => [
        ...prev,
        {
          id,
          type,
          x,
          y,
          text: '',
          color: SAASA_CV_ANNOTATION_COLORS[type],
          opacity: 1,
          createdAt: new Date().toISOString(),
        },
      ]);
      setEditingId(id);
      setDraftText('');
    },
    [canEdit, pushEditorUndo]
  );

  const finishDraft = useCallback(() => {
    const currentDraft = draftRef.current;
    if (!currentDraft || !canEdit) {
      setDraft(null);
      drawingRef.current = false;
      return;
    }

    const { width, height } = canvasSizeRef.current;

    if (currentDraft.type === 'eraser') {
      eraserHitIdsRef.current = new Set();
    } else if (currentDraft.type === 'draw' && currentDraft.points.length > 2) {
      pushEditorUndo();
      setAnnotations((prev) => [
        ...prev,
        {
          id: newId(),
          type: 'draw',
          x: currentDraft.points[0].x,
          y: currentDraft.points[0].y,
          points: currentDraft.points,
          text: '',
          color: brushColor,
          opacity: brushOpacity,
          strokeWidth: brushSizePx,
          createdAt: new Date().toISOString(),
        },
      ]);
    } else if (currentDraft.type === 'highlight' && currentDraft.width > 0.5 && currentDraft.height > 0.5) {
      pushEditorUndo();
      setAnnotations((prev) => [
        ...prev,
        {
          id: newId(),
          type: 'highlight',
          x: currentDraft.x,
          y: currentDraft.y,
          width: currentDraft.width,
          height: currentDraft.height,
          text: '',
          color: brushColor,
          opacity: brushOpacity,
          createdAt: new Date().toISOString(),
        },
      ]);
    }

    setDraft(null);
    drawingRef.current = false;
  }, [canEdit, brushColor, brushOpacity, brushSizePx, pushEditorUndo]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canEdit || !activeTool) return;
    const pt = pointerToDocPercent(e.clientX, e.clientY);
    if (!pt) return;

    if (activeTool === 'comment' || activeTool === 'important') {
      placePin(e.clientX, e.clientY, activeTool);
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;

    if (activeTool === 'draw') {
      setDraft({ type: 'draw', points: [pt], x: pt.x, y: pt.y, width: 0, height: 0 });
    } else if (activeTool === 'highlight') {
      setDraft({ type: 'highlight', points: [pt], x: pt.x, y: pt.y, width: 0, height: 0 });
    } else if (activeTool === 'eraser') {
      pushEditorUndo();
      eraserHitIdsRef.current = new Set();
      setDraft({ type: 'eraser', points: [pt], x: pt.x, y: pt.y, width: 0, height: 0 });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawingRef.current) return;
    const pt = pointerToDocPercent(e.clientX, e.clientY);
    if (!pt) return;
    const current = draftRef.current;
    if (!current) return;

    if (current.type === 'draw' || current.type === 'eraser') {
      const last = current.points[current.points.length - 1];
      if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 0.08) return;
      const next: DraftPaint = { ...current, points: [...current.points, pt] };
      setDraft(next);
      if (current.type === 'eraser') {
        const { width, height } = canvasSizeRef.current;
        const ids = findAnnotationsHitByEraser(
          annotationsRef.current,
          next.points,
          Math.max(brushSizePx * 1.5, 12),
          width,
          height
        );
        const newHits = ids.filter((id) => !eraserHitIdsRef.current.has(id));
        if (newHits.length) {
          newHits.forEach((id) => eraserHitIdsRef.current.add(id));
          setAnnotations((prev) => prev.filter((a) => !eraserHitIdsRef.current.has(a.id)));
        }
      }
      requestAnimationFrame(paintRedraw);
      return;
    }

    if (current.type === 'highlight') {
      const start = current.points[0];
      const x = Math.min(start.x, pt.x);
      const y = Math.min(start.y, pt.y);
      const width = Math.abs(pt.x - start.x);
      const height = Math.abs(pt.y - start.y);
      setDraft({ ...current, x, y, width, height, points: [start, pt] });
      requestAnimationFrame(paintRedraw);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawingRef.current) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* released */
    }
    finishDraft();
    requestAnimationFrame(paintRedraw);
  };

  const handleUndo = useCallback(() => {
    setUndoStack((stack) => {
      if (!stack.length) return stack;
      const prev = stack[stack.length - 1];
      setRedoStack((r) => [...r, captureEditorSnapshot()]);
      applyEditorSnapshot(prev);
      textEditBaselineRef.current = null;
      textUndoPushedRef.current = false;
      return stack.slice(0, -1);
    });
  }, [applyEditorSnapshot, captureEditorSnapshot]);

  const handleRedo = useCallback(() => {
    setRedoStack((stack) => {
      if (!stack.length) return stack;
      const next = stack[stack.length - 1];
      setUndoStack((u) => [...u, captureEditorSnapshot()]);
      applyEditorSnapshot(next);
      textEditBaselineRef.current = null;
      textUndoPushedRef.current = false;
      return stack.slice(0, -1);
    });
  }, [applyEditorSnapshot, captureEditorSnapshot]);

  useEffect(() => {
    if (!isOpen || !canEdit) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        setSpacePanHeld(true);
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      if (e.key === 'z' || e.key === 'Z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (e.key === 'y' || e.key === 'Y') {
        e.preventDefault();
        handleRedo();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePanHeld(false);
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [isOpen, canEdit, handleUndo, handleRedo]);

  useEffect(() => {
    if (!isOpen || !canEdit || activeTool !== 'editText') return;
    const surface = surfaceRef.current;
    if (!surface) return;

    const isTextTarget = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      return (
        el.isContentEditable ||
        el.classList.contains('saasa-pdf-inplace-line') ||
        el.closest('.saasa-pdf-inplace-line') != null
      );
    };

    const onFocusIn = (e: FocusEvent) => {
      if (!isTextTarget(e.target)) return;
      if (!textUndoPushedRef.current) {
        textEditBaselineRef.current = captureEditorSnapshot();
      }
    };

    const onBeforeInput = (e: InputEvent) => {
      if (!isTextTarget(e.target)) return;
      if (textEditBaselineRef.current && !textUndoPushedRef.current) {
        pushEditorUndo(textEditBaselineRef.current);
        textUndoPushedRef.current = true;
      }
    };

    const onFocusOut = (e: FocusEvent) => {
      if (!isTextTarget(e.target)) return;
      const related = e.relatedTarget as HTMLElement | null;
      if (related && isTextTarget(related)) return;
      textEditBaselineRef.current = null;
      textUndoPushedRef.current = false;
    };

    surface.addEventListener('focusin', onFocusIn);
    surface.addEventListener('beforeinput', onBeforeInput as EventListener);
    surface.addEventListener('focusout', onFocusOut);
    return () => {
      surface.removeEventListener('focusin', onFocusIn);
      surface.removeEventListener('beforeinput', onBeforeInput as EventListener);
      surface.removeEventListener('focusout', onFocusOut);
    };
  }, [isOpen, canEdit, activeTool, captureEditorSnapshot, pushEditorUndo]);

  const removeAnnotation = (id: string) => {
    pushEditorUndo();
    setAnnotations((prev) => prev.filter((a) => a.id !== id));
    if (editingId === id) {
      setEditingId(null);
      setDraftText('');
    }
  };

  const commitEdit = () => {
    if (editingId) {
      pushEditorUndo();
      setAnnotations((prev) =>
        prev.map((a) => (a.id === editingId ? { ...a, text: draftText.trim() } : a))
      );
      setEditingId(null);
      setDraftText('');
    }
  };

  const handleCompanyLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrl = ev.target?.result as string;
      if (!dataUrl) return;
      setCompanyLogo((prev) => {
        const base = { ...(prev ?? DEFAULT_SAASA_CV_COMPANY_LOGO), url: dataUrl };
        const heights = logoPageHeightsPx;
        const total = resolveLogoDocHeight();
        const pageY = base.pageY ?? 4;
        const pageIndex = getVisibleLogoPageIndex();
        const applyTo: SaasaCvLogoApplyTo = base.applyTo === 'all' ? 'all' : 'current';
        if (heights.length && total > 0) {
          return syncLogoPlacement(base, {
            url: dataUrl,
            applyTo,
            pageY,
            x: base.x || DEFAULT_SAASA_CV_COMPANY_LOGO.x,
            y: saasaCvDocYFromPageLocal(pageIndex, pageY, heights, total),
          });
        }
        return {
          ...base,
          url: dataUrl,
          applyTo,
          pageY,
          y: pageY,
        };
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const removeCompanyLogo = () => setCompanyLogo(null);

  const updateCompanyLogo = (patch: Partial<SaasaCvCompanyLogo>) => {
    setCompanyLogo((prev) => {
      if (!prev?.url && !patch.url) return prev;
      return syncLogoPlacement(prev ?? DEFAULT_SAASA_CV_COMPANY_LOGO, patch);
    });
  };

  const setLogoApplyTo = (applyTo: SaasaCvLogoApplyTo) => {
    updateCompanyLogo({ applyTo });
  };

  const handleLogoPointerDown = (e: React.PointerEvent) => {
    if (!canEdit || !companyLogo?.url) return;
    e.stopPropagation();
    e.preventDefault();
    setLogoDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleLogoPointerMove = (e: React.PointerEvent) => {
    if (!logoDragging || !companyLogo?.url) return;
    e.stopPropagation();
    const pt = pointerToDocPercent(e.clientX, e.clientY);
    if (!pt) return;
    const heights = logoPageHeightsPx;
    const total = resolveLogoDocHeight();
    if (companyLogo.applyTo === 'all' && heights.length && total > 0) {
      const pageY = saasaCvPageLocalYFromDocY(pt.y, heights, total);
      updateCompanyLogo({ x: pt.x, pageY });
      return;
    }
    updateCompanyLogo({ x: pt.x, y: pt.y });
  };

  const handleLogoPointerUp = (e: React.PointerEvent) => {
    if (!logoDragging) return;
    e.stopPropagation();
    setLogoDragging(false);
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const commitWordLineEdit = async (from: string, to: string) => {
    if (wordCommitStartedRef.current || wordEditBusyRef.current) return;
    wordCommitStartedRef.current = true;
    const original = collapseWordLine(from);
    const next = collapseWordLine(to);
    const hit = wordLineEdit;
    const canvas = wordLineCanvasRef.current;
    setWordLineEdit(null);
    if (!href || !original || original === next) {
      wordCommitStartedRef.current = false;
      return;
    }

    if (canvas && hit) paintWordLineOnCanvas(canvas, hit, next, hit.color, hit.paper);
    const overrides = wordLineOverridesRef.current;
    const key = collapseWordLine(original);
    const existing = overrides.find(
      (item) => collapseWordLine(item.from) === key || collapseWordLine(item.to) === key
    );
    const previousTo = existing ? existing.to : null;
    if (existing) existing.to = next;
    else overrides.push({ from: original, to: next });

    const restorePaint = () => {
      if (previousTo === null) {
        const idx = overrides.findIndex(
          (item) => collapseWordLine(item.from) === key && collapseWordLine(item.to) === collapseWordLine(next)
        );
        if (idx >= 0) overrides.splice(idx, 1);
      } else if (existing) {
        existing.to = previousTo;
      }
      if (canvas && hit) paintWordLineOnCanvas(canvas, hit, previousTo ?? original, hit.color, hit.paper);
    };

    wordEditBusyRef.current = true;
    setWordEditBusy(true);
    try {
      let editRes: Response;
      const currentDocx = wordDocxBytesRef.current;
      if (currentDocx) {
        const params = new URLSearchParams({
          replacements: JSON.stringify([{ from: original, to: next }]),
        });
        editRes = await fetch(`/api/resume-word-edit?${params.toString()}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          },
          body: currentDocx.slice(),
        });
      } else {
        editRes = await fetch('/api/resume-word-edit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: href, replacements: [{ from: original, to: next }] }),
        });
      }
      if (!editRes.ok) {
        const detail = (await editRes.text()).slice(0, 240).trim();
        let message = 'Could not update the Word document';
        try {
          const parsed = JSON.parse(detail) as { error?: string };
          if (parsed.error) message = parsed.error;
        } catch {
          if (detail) message = detail;
        }
        restorePaint();
        throw new Error(message);
      }

      const docxBytes = new Uint8Array(await editRes.arrayBuffer());
      wordDocxBytesRef.current = docxBytes;
      const openGen = pdfLoadGenRef.current;
      const refreshGen = ++wordPdfRefreshGenRef.current;
      if (wordPdfRefreshTimerRef.current) window.clearTimeout(wordPdfRefreshTimerRef.current);
      wordPdfRefreshTimerRef.current = window.setTimeout(() => {
        void (async () => {
          try {
            const pdfRes = await fetch('/api/resume-word-pdf', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              },
              body: docxBytes,
            });
            if (!pdfRes.ok || refreshGen !== wordPdfRefreshGenRef.current || openGen !== pdfLoadGenRef.current) {
              return;
            }
            const pdfBytes = await pdfRes.arrayBuffer();
            const host = pdfHostRef.current;
            if (!host || refreshGen !== wordPdfRefreshGenRef.current || openGen !== pdfLoadGenRef.current) return;
            wordPdfBytesRef.current = pdfBytes.slice(0);
            wordLineOverridesRef.current = [];
            const meta = await renderSaasaPdfPages(host, pdfSourceUrl, {
              isCurrent: () =>
                refreshGen === wordPdfRefreshGenRef.current && openGen === pdfLoadGenRef.current,
              pdfBytes,
              preserveUntilReady: true,
            });
            if (refreshGen !== wordPdfRefreshGenRef.current || openGen !== pdfLoadGenRef.current) return;
            host.querySelectorAll('.saasa-pdf-inplace-layer').forEach((el) => el.remove());
            enforcePdfPageLayout(host);
            const measured = measureSaasaPdfPageHeightsPx(host);
            const pageHeightsPx = measured.length ? measured : meta.pageHeightsPx;
            const totalHeight = pageHeightsPx.reduce((sum, h) => sum + h, 0) || meta.totalHeight;
            setPdfDocMeta({
              ...meta,
              pageHeightsPx,
              totalHeight,
              pageCount: Math.max(meta.pageCount, pageHeightsPx.length),
            });
            host.style.minHeight = `${totalHeight}px`;
            setPdfTextLayerHtml(null);
            requestAnimationFrame(() => paintRedrawRef.current());
          } catch {
            /* The typed words are already on the page. Save still stores the Word file. */
          }
        })();
      }, 200);
    } catch (error: unknown) {
      onExportError?.(error instanceof Error ? error.message : 'Could not update the Word document');
    } finally {
      wordEditBusyRef.current = false;
      wordCommitStartedRef.current = false;
      setWordEditBusy(false);
    }
  };

  const handleWordPageClick = async (event: React.MouseEvent<HTMLDivElement>) => {
    if (!useWordPdf || activeTool !== 'editText' || wordEditBusyRef.current || !canEdit) return;
    const canvas = (event.target as HTMLElement | null)?.closest?.('canvas');
    if (!(canvas instanceof HTMLCanvasElement)) return;
    const surface = surfaceRef.current;
    if (!surface) return;

    let pdfBytes = wordPdfBytesRef.current;
    if (!pdfBytes) {
      pdfBytes = await fetchSaasaCvPdfBytes(pdfSourceUrl);
      wordPdfBytesRef.current = pdfBytes.slice(0);
    }
    const hit = await findPdfLineAtClientPoint(canvas, pdfBytes, event.clientX, event.clientY);
    if (!hit || wordEditBusyRef.current) return;

    wordLineCanvasRef.current = canvas;
    const surfaceRect = surface.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    const colors = wordLineColors(canvas, event.clientX, event.clientY);
    const from = resolveWordLineOverride(hit.text, wordLineOverridesRef.current);
    setWordLineEdit({
      ...hit,
      text: from,
      from,
      color: colors.ink,
      paper: colors.paper,
      hostLeft: canvasRect.left - surfaceRect.left + hit.left,
      hostTop: canvasRect.top - surfaceRect.top + hit.top,
    });
  };

  const collectDocumentEdits = useCallback(() => {
    let nextDocumentHtml = documentHtml;
    let nextPdfTextLayerHtml: string[] | null = pdfTextLayerHtml;
    let wordTextReplacements: { from: string; to: string }[] | null = null;
    let wordDocxBase64: string | null = null;

    if (canWord && surfaceRef.current) {
      const body = surfaceRef.current.querySelector('.resume-docx-body');
      if (body instanceof HTMLElement) {
        nextDocumentHtml = body.innerHTML;
      }
    }

    if (useWordPdf) {
      nextDocumentHtml = null;
      nextPdfTextLayerHtml = null;
      if (wordLineOverridesRef.current.length && wordDocxBytesRef.current) {
        wordDocxBase64 = uint8ToBase64(wordDocxBytesRef.current);
      }
    } else if (canPdf && pdfHostRef.current) {
      // Prefer live collect (includes freshly typed edits). Fall back to state.
      const layers = collectInPlacePdfTextHtml(pdfHostRef.current);
      if (layers.some((h) => h.trim())) {
        nextPdfTextLayerHtml = layers;
        nextDocumentHtml = null;
      } else {
        const raw = collectInPlacePdfTextHtmlRaw(pdfHostRef.current);
        if (raw?.some((h) => h.trim()) && pdfTextLayerHtmlHasEdits(raw)) {
          nextPdfTextLayerHtml = raw;
          nextDocumentHtml = null;
        }
      }
    }

    if (canText && surfaceRef.current) {
      const pre = surfaceRef.current.querySelector('.saasa-txt-editable');
      if (pre instanceof HTMLElement) {
        nextDocumentHtml = pre.textContent ?? '';
      }
    }

    return {
      documentHtml: nextDocumentHtml,
      pdfTextLayerHtml: nextPdfTextLayerHtml,
      wordTextReplacements,
      wordDocxBase64,
      wordDocument: useWordPdf,
    };
  }, [canWord, canText, canPdf, useWordPdf, documentHtml, pdfTextLayerHtml]);

  const handleSave = async () => {
    if (!onSave || saving || exporting) return;

    if (showDocxEditor) {
      setExporting(true);
      try {
        const blob = await docxEditorRef.current?.exportDocx();
        if (!blob || blob.size < 1000) {
          throw new Error(
            'Unable to save the resume. Wait until the editor finishes loading, then try Save again.',
          );
        }
        const bytes = new Uint8Array(await blob.arrayBuffer());
        wordDocxBytesRef.current = bytes;
        await onSave(
          annotationsRef.current,
          null,
          companyLogo?.url?.trim() ? companyLogo : null,
          false,
          {
            documentHtml: null,
            pdfTextLayerHtml: null,
            wordTextReplacements: null,
            // Pass the blob directly — base64 round-trips blow up on large resumes.
            wordDocxBlob: blob,
            wordDocument: true,
          },
        );
      } catch (error: unknown) {
        onExportError?.(
          error instanceof Error
            ? error.message
            : 'Unable to save the resume. Your changes have not been lost. Please try again.',
        );
      } finally {
        setExporting(false);
      }
      return;
    }

    const items = editingId
      ? annotations.map((a) => (a.id === editingId ? { ...a, text: draftText.trim() } : a))
      : annotations;
    annotationsRef.current = items;
    setAnnotations(items);
    setEditingId(null);
    setDraftText('');
    paintRedraw();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    // Capture text edits before any export work (and while layers still exist).
    const documentEdits = collectDocumentEdits();
    if (documentEdits.pdfTextLayerHtml?.some((h) => h.trim())) {
      setPdfTextLayerHtml(documentEdits.pdfTextLayerHtml);
    }
    const hasTextEdits = Boolean(
      documentEdits.documentHtml?.trim() ||
        documentEdits.pdfTextLayerHtml?.some((h) => h.trim())
    );
    const hasPaintOrPins = items.some(
      (item) =>
        item.type === 'draw' ||
        item.type === 'highlight' ||
        item.type === 'comment' ||
        item.type === 'important'
    );
    const logoPayload = companyLogo?.url?.trim() ? companyLogo : null;
    // Word text is already in the .docx. Re-rendering that file as a PDF is what makes Save wait.
    const wordFileAlreadyEdited = useWordPdf && Boolean(documentEdits.wordDocxBase64);
    const skipPdfExport = wordFileAlreadyEdited && !hasPaintOrPins && !logoPayload;

    setExporting(true);
    try {
      const surfaceReady =
        Boolean(pdfDocMeta?.totalHeight) || wordPreviewReady || imagePreviewReady || textPreviewReady;
      let exportPayload: Blob | HTMLCanvasElement | null = null;
      let fullSnapshot = false;

      if (!skipPdfExport) {
        const {
          buildSaasaCvSnapshotFromPdfHost,
          buildSaasaCvPdfSnapshotBlob,
          captureSaasaCvSurfacePdf,
          withExportTimeout,
        } = await import('../../lib/saasaCvExport');

        // Pages are already on screen. Copy those pixels instead of downloading and drawing the PDF again.
        if (canPdf && pdfHostRef.current && pdfDocMeta?.totalHeight) {
          try {
            const blob = await withExportTimeout(
              buildSaasaCvSnapshotFromPdfHost(
                pdfHostRef.current,
                items,
                logoPayload,
                pdfDocMeta.pageCount
              ),
              12000,
              'CV export'
            );
            if (blob && blob.size > 5000) {
              exportPayload = blob;
              fullSnapshot = true;
            }
          } catch {
            /* fall through */
          }
        }

        // Real PDFs only. Word must not call /api/resume-word-pdf again during Save.
        if (!exportPayload && canPdf && href && !useWordPdf) {
          try {
            const blob = await withExportTimeout(
              buildSaasaCvPdfSnapshotBlob({
                pdfUrl: pdfSourceUrl,
                width: pdfDocMeta?.width || 800,
                annotations: items,
                companyLogo: logoPayload,
                pdfTextLayerHtml: documentEdits.pdfTextLayerHtml,
              }),
              20000,
              'CV export'
            );
            if (blob && blob.size > 5000) {
              exportPayload = blob;
              fullSnapshot = true;
            }
          } catch {
            /* fall through */
          }
        }

        if (!exportPayload && surfaceRef.current && surfaceReady && !useWordPdf) {
          try {
            if (canPdf && pdfHostRef.current && hasTextEdits) {
              setInPlacePdfTextEditing(pdfHostRef.current, true);
              await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            }
            const blob = await withExportTimeout(
              captureSaasaCvSurfacePdf(
                surfaceRef.current,
                canPdf ? pdfDocMeta?.pageHeightsPx : undefined,
              ),
              15000,
              'CV export'
            );
            if (blob && blob.size > 5000) {
              exportPayload = blob;
              fullSnapshot = true;
            }
          } catch {
            /* fall through */
          }
        }
      }

      // Always call onSave — annotations + text edits must persist even if PDF export failed.
      await onSave(items, exportPayload, logoPayload, fullSnapshot, documentEdits);
    } catch (error: unknown) {
      console.error('[HRYantra CV] save failed:', error);
      onExportError?.(
        error instanceof Error ? error.message : 'Unable to save the HRYantra CV. Please try again.',
      );
    } finally {
      setExporting(false);
    }
  };

  const isSaving = saving || exporting;
  const requestClose = () => {
    if (isSaving) return;
    onClose();
  };

  const pinAnnotations = annotations.filter((a) => a.type === 'comment' || a.type === 'important');

  const paintSurfaceReady = Boolean(pdfDocMeta?.totalHeight);
  const pdfEditMode = canPdf && (activeTool === 'editText' || forcePdfEditorCapture);
  const documentPreviewReady =
    (paintSurfaceReady && !pdfEditMode) ||
    pdfTextEditReady ||
    wordPreviewReady ||
    imagePreviewReady ||
    textPreviewReady;
  const docHeightPx = pdfDocMeta?.totalHeight ?? 0;
  const logoPreviewHeights =
    logoPageHeightsPx.length > 0
      ? logoPageHeightsPx
      : docHeightPx > 0
        ? [docHeightPx]
        : [1];
  const logoPreviewDocHeight = logoPreviewHeights.reduce((s, h) => s + h, 0) || 1;
  const logoPreviewPositions = companyLogo?.url
    ? saasaCvLogoDocPositions(companyLogo, logoPreviewHeights, logoPreviewDocHeight)
    : [];
  const showPdfPaintLayer = paintSurfaceReady && !forcePdfEditorCapture;
  // Keep brush/highlight canvas mounted in Edit text so marks stay visible (interaction stays off).
  const showPaintOverlay =
    !forcePdfEditorCapture &&
    (showPdfPaintLayer || wordPreviewReady || imagePreviewReady || textPreviewReady);

  const renderWordPreview = () => {
    if (canPdf || canImage || !canWord || !href) return null;
    if (wordPreviewError) {
      return (
        <div className="flex h-full min-h-[320px] items-center justify-center rounded-xl border border-slate-200 bg-white p-6 text-center">
          <p className="text-sm text-slate-500">{wordPreviewError}</p>
        </div>
      );
    }
    return (
      <ResumeWordFileViewer
        resumeUrl={href}
        candidateName={candidateName}
        enabled={isOpen}
        preferBuiltIn
        editable={canEdit && activeTool === 'editText'}
        initialDocumentHtml={documentHtml}
        onDocumentHtmlChange={setDocumentHtml}
        minHeight={CV_VIEWER_MIN_HEIGHT}
        className="relative z-0"
        onReady={handleWordPreviewReady}
        onError={handleWordPreviewError}
      />
    );
  };

  const renderImagePreview = () => {
    if (!canImage || !href) return null;
    return (
      <SaasaCvRasterResumePreview
        resumeUrl={href}
        candidateName={candidateName}
        mode="image"
        onReady={handleImagePreviewReady}
        onError={handleImagePreviewError}
      />
    );
  };

  const renderTextPreview = () => {
    if (!canText || !href) return null;
    return (
      <SaasaCvRasterResumePreview
        resumeUrl={href}
        candidateName={candidateName}
        mode="text"
        editable={canEdit && activeTool === 'editText'}
        initialTextContent={documentHtml}
        onTextChange={setDocumentHtml}
        onReady={handleTextPreviewReady}
        onError={handleTextPreviewError}
      />
    );
  };

  const renderNonPdfPreview = () => {
    if (canPdf) return null;
    if (canWord) {
      return renderWordPreview();
    }
    if (canImage) {
      return renderImagePreview();
    }
    if (canText) {
      return renderTextPreview();
    }
    return (
      <div
        className="flex h-full w-full flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-6 text-center"
        style={{ minHeight: CV_VIEWER_MIN_HEIGHT }}
      >
        <AlertCircle className="mb-2 text-amber-500" size={28} />
        <p className="text-sm font-medium text-slate-900">Inline preview unavailable</p>
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
        >
          <Eye size={15} />
          Open original CV
        </a>
      </div>
    );
  };

  const paintOverlayActive =
    canEdit && isAnnotateOverlayTool(activeTool) && !spacePanHeld;

  const cursorStyle =
    activeTool === 'editText'
      ? 'text'
      : spacePanHeld || activeTool === 'scroll'
      ? 'default'
      : activeTool === 'draw'
        ? 'crosshair'
        : activeTool === 'highlight'
          ? 'crosshair'
          : activeTool === 'eraser'
            ? 'cell'
            : activeTool
              ? 'pointer'
              : 'default';

  const modal = (
    <AnimatePresence>
      {isOpen && href ? (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[220] bg-slate-950/60"
            onClick={requestClose}
          />
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ type: 'tween', duration: 0.2 }}
            className="fixed inset-1 z-[221] flex max-h-[calc(100dvh-0.5rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:inset-2 sm:max-h-[calc(100dvh-1rem)]"
            role="dialog"
            aria-modal="true"
            aria-label="HRYantra CV"
            onClick={(e) => e.stopPropagation()}
          >
            <input
              ref={companyLogoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleCompanyLogoUpload}
            />
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">HRYantra CV</h3>
                <p className="text-xs text-slate-500">
                  {showDocxEditor
                    ? `${candidateName} · Edit the Word document`
                    : `${candidateName} · Paint, edit PDF/Word text, and annotate`}
                </p>
                {isDocxFile ? (
                  <div className="mt-2 inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                    <button
                      type="button"
                      onClick={() => setSurfaceChoice('pdf')}
                      className={`rounded-md px-3 py-1 text-xs font-semibold ${
                        resumeSurface === 'pdf' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => setSurfaceChoice('docx')}
                      className={`rounded-md px-3 py-1 text-xs font-semibold ${
                        resumeSurface === 'docx' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      DOCX
                    </button>
                  </div>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                {canEdit && !showDocxEditor ? (
                  <UndoRedoButtons
                    onUndo={handleUndo}
                    onRedo={handleRedo}
                    canUndo={undoStack.length > 0}
                    canRedo={redoStack.length > 0}
                    className="hidden sm:flex"
                  />
                ) : null}
                {canEdit && !showDocxEditor ? (
                  <>
                    <button
                      type="button"
                      onClick={() => companyLogoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <ImagePlus size={15} />
                      {companyLogo?.url ? 'Replace logo' : 'Upload logo'}
                    </button>
                    {companyLogo?.url ? (
                      <button
                        type="button"
                        onClick={removeCompanyLogo}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-100"
                      >
                        <Trash2 size={15} />
                        Remove
                      </button>
                    ) : null}
                  </>
                ) : null}
                <a
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Eye size={15} />
                  Open CV
                </a>
                {canEdit && onSave ? (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => void handleSave()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                  >
                    <Save size={15} />
                    {isSaving ? (showDocxEditor ? 'Saving resume...' : 'Saving…') : showDocxEditor ? 'Save Resume' : 'Save'}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={requestClose}
                  disabled={isSaving}
                  className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-40"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {canEdit && companyLogo?.url && !showDocxEditor ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-200 bg-slate-50 px-4 py-2 sm:px-5">
                <span className="text-xs font-medium text-slate-600">Logo position</span>
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setLogoApplyTo('current')}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                      (companyLogo.applyTo || 'current') === 'current'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    This page
                  </button>
                  <button
                    type="button"
                    onClick={() => setLogoApplyTo('all')}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                      companyLogo.applyTo === 'all'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    All pages
                  </button>
                </div>
                <label className="flex min-w-[120px] flex-1 items-center gap-2 text-xs text-slate-600 sm:max-w-[180px]">
                  <span className="shrink-0">H</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(companyLogo.x)}
                    onChange={(e) => updateCompanyLogo({ x: Number(e.target.value) })}
                    className="w-full accent-blue-600"
                  />
                </label>
                <label className="flex min-w-[120px] flex-1 items-center gap-2 text-xs text-slate-600 sm:max-w-[180px]">
                  <span className="shrink-0">V</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(
                      companyLogo.applyTo === 'all'
                        ? (companyLogo.pageY ?? companyLogo.y)
                        : companyLogo.y,
                    )}
                    onChange={(e) => {
                      const value = Number(e.target.value);
                      if (companyLogo.applyTo === 'all') {
                        updateCompanyLogo({ pageY: value });
                      } else {
                        updateCompanyLogo({ y: value });
                      }
                    }}
                    className="w-full accent-blue-600"
                  />
                </label>
                <label className="flex min-w-[120px] flex-1 items-center gap-2 text-xs text-slate-600 sm:max-w-[180px]">
                  <span className="shrink-0">Size</span>
                  <input
                    type="range"
                    min={6}
                    max={40}
                    value={Math.round(companyLogo.width)}
                    onChange={(e) => updateCompanyLogo({ width: Number(e.target.value) })}
                    className="w-full accent-blue-600"
                  />
                </label>
                <label className="flex min-w-[120px] flex-1 items-center gap-2 text-xs text-slate-600 sm:max-w-[180px]">
                  <span className="shrink-0">Opacity</span>
                  <input
                    type="range"
                    min={20}
                    max={100}
                    value={Math.round((companyLogo.opacity ?? 1) * 100)}
                    onChange={(e) => updateCompanyLogo({ opacity: Number(e.target.value) / 100 })}
                    className="w-full accent-blue-600"
                  />
                </label>
                <span className="hidden text-[11px] text-slate-500 lg:inline">
                  {companyLogo.applyTo === 'all'
                    ? 'Same spot on every page — or drag on the CV'
                    : 'or drag on the CV'}
                </span>
              </div>
            ) : null}

            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {isDocxFile ? (
              <div
                className={showDocxEditor ? 'flex min-h-0 w-full flex-1 flex-col' : 'hidden'}
                style={showDocxEditor ? { display: 'flex', minHeight: 0, flex: '1 1 auto' } : { display: 'none' }}
              >
                <ResumeDocxEditor ref={docxEditorRef} resumeUrl={href} canEdit={canEdit} />
              </div>
            ) : null}
            {showDocxEditor ? null : (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                <div
                  ref={cvScrollRef}
                  className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain bg-slate-100 p-3 sm:p-5"
                >
                  {(canPdf && pdfError) ||
                  (canImage && imagePreviewError) ||
                  (canText && textPreviewError) ||
                  (canWord && wordPreviewError) ? (
                    <div className="flex min-h-[320px] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-6 text-center">
                      <p className="text-sm text-red-600">
                        {pdfError || imagePreviewError || textPreviewError || wordPreviewError}
                      </p>
                      <a
                        href={href}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-4 inline-flex rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white"
                      >
                        Open CV in new tab
                      </a>
                    </div>
                  ) : (
                    <div
                      ref={surfaceRef}
                      className={`relative mx-auto w-full overflow-visible rounded-xl border border-slate-200 bg-white ${
                        pdfEditMode || (canWord && activeTool === 'editText') ? '' : 'select-none'
                      }`}
                      style={
                        canPdf && paintSurfaceReady
                          ? {
                              width: '100%',
                              maxWidth: CV_VIEWER_MAX_WIDTH,
                              height: docHeightPx,
                              minHeight: docHeightPx,
                            }
                          : { minHeight: CV_VIEWER_MIN_HEIGHT, maxWidth: CV_VIEWER_MAX_WIDTH }
                      }
                    >
                      {((canPdf && pdfLoading && !paintSurfaceReady) ||
                        (canImage && imageLoading && !imagePreviewReady) ||
                        (canText && textLoading && !textPreviewReady)) ? (
                        <div
                          className="flex items-center justify-center text-sm text-slate-600"
                          style={{ minHeight: CV_VIEWER_MIN_HEIGHT }}
                        >
                          {useWordPdf ? 'Opening the Word document…' : 'Loading CV for paint…'}
                        </div>
                      ) : null}

                      {canPdf ? (
                        <div
                          ref={pdfHostRef}
                          className={`relative w-full ${activeTool === 'editText' ? 'z-30' : 'z-0'}`}
                          aria-hidden={!paintSurfaceReady}
                          style={
                            activeTool === 'editText'
                              ? { cursor: useWordPdf && wordEditBusy ? 'wait' : 'text' }
                              : undefined
                          }
                          onClick={(event) => {
                            if (useWordPdf) {
                              void handleWordPageClick(event);
                              return;
                            }
                            if (activeTool !== 'editText' || !canEdit) return;
                            const target = event.target;
                            if (target instanceof HTMLElement && target.closest('.saasa-pdf-inplace-line')) return;
                            const host = pdfHostRef.current;
                            if (!host) return;
                            let best: HTMLElement | null = null;
                            let bestDist = 36;
                            for (const node of host.querySelectorAll('.saasa-pdf-inplace-line')) {
                              if (!(node instanceof HTMLElement)) continue;
                              const rect = node.getBoundingClientRect();
                              if (rect.width < 1 || rect.height < 1) continue;
                              const near =
                                event.clientX >= rect.left - 10 &&
                                event.clientX <= rect.right + 10 &&
                                event.clientY >= rect.top - 8 &&
                                event.clientY <= rect.bottom + 8;
                              if (!near) continue;
                              const dist = Math.abs(event.clientY - (rect.top + rect.height / 2));
                              if (dist < bestDist) {
                                bestDist = dist;
                                best = node;
                              }
                            }
                            best?.focus();
                          }}
                        />
                      ) : (
                        renderNonPdfPreview()
                      )}

                      {useWordPdf && wordLineEdit ? (
                        <input
                          key={`${wordLineEdit.hostLeft}-${wordLineEdit.hostTop}-${wordLineEdit.from}`}
                          autoFocus
                          defaultValue={wordLineEdit.from}
                          aria-label="Edit Word text"
                          className="absolute z-30 border-0 bg-transparent p-0 outline outline-1 outline-blue-500"
                          style={{
                            left: wordLineEdit.hostLeft,
                            top: wordLineEdit.hostTop,
                            width: Math.max(wordLineEdit.width, 48),
                            height: wordLineEdit.height,
                            fontSize: wordLineEdit.fontSize,
                            fontFamily: wordLineEdit.fontFamily,
                            fontWeight: wordLineEdit.fontWeight,
                            fontStyle: wordLineEdit.fontStyle,
                            color: wordLineEdit.color,
                            background: wordLineEdit.paper,
                            lineHeight: 1,
                            caretColor: wordLineEdit.color,
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Escape') {
                              event.preventDefault();
                              skipWordCommitRef.current = true;
                              setWordLineEdit(null);
                              return;
                            }
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              const value = event.currentTarget.value;
                              const from = wordLineEdit.from;
                              void commitWordLineEdit(from, value);
                            }
                          }}
                          onBlur={(event) => {
                            if (skipWordCommitRef.current || wordCommitStartedRef.current) {
                              skipWordCommitRef.current = false;
                              return;
                            }
                            const value = event.currentTarget.value;
                            const from = wordLineEdit.from;
                            void commitWordLineEdit(from, value);
                          }}
                        />
                      ) : null}

                      {companyLogo?.url
                        ? logoPreviewPositions.map((pos) => (
                            <div
                              key={`logo-page-${pos.pageIndex}`}
                              className="pointer-events-auto absolute z-[18] select-none"
                              style={{
                                left: `${companyLogo.x}%`,
                                top: `${pos.y}%`,
                                width: `${companyLogo.width}%`,
                                maxWidth: '40%',
                                opacity: companyLogo.opacity ?? 1,
                                cursor: canEdit ? (logoDragging ? 'grabbing' : 'grab') : 'default',
                              }}
                              onPointerDown={handleLogoPointerDown}
                              onPointerMove={handleLogoPointerMove}
                              onPointerUp={handleLogoPointerUp}
                              onPointerLeave={handleLogoPointerUp}
                              title={
                                companyLogo.applyTo === 'all'
                                  ? 'Drag to reposition logo on all pages'
                                  : 'Drag to reposition company logo'
                              }
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={
                                  buildResumeInlineAssetUrl(companyLogo.url) ||
                                  (/^https?:\/\//i.test(companyLogo.url)
                                    ? `/api/pdf-proxy?url=${encodeURIComponent(companyLogo.url)}`
                                    : companyLogo.url)
                                }
                                alt="Company logo"
                                className="h-auto w-full object-contain"
                                draggable={false}
                              />
                            </div>
                          ))
                        : null}

                      {showPaintOverlay ? (
                        <>
                          <canvas
                            ref={canvasRef}
                            className="pointer-events-none absolute left-0 top-0 z-40 h-full w-full"
                            aria-hidden
                          />
                          <div
                            className="absolute inset-0 z-20"
                            style={{
                              cursor: cursorStyle,
                              touchAction: paintOverlayActive ? 'none' : 'auto',
                              pointerEvents: paintOverlayActive ? 'auto' : 'none',
                            }}
                            onPointerDown={handlePointerDown}
                            onPointerMove={handlePointerMove}
                            onPointerUp={handlePointerUp}
                            onPointerLeave={handlePointerUp}
                            aria-label="HRYantra CV paint layer"
                          />
                        </>
                      ) : null}

                      {pinAnnotations.map((ann) => (
                        <div
                          key={ann.id}
                          className="pointer-events-auto absolute z-[25] max-w-[min(240px,40vw)]"
                          style={{
                            left: `${ann.x}%`,
                            top: `${ann.y}%`,
                            transform: 'translate(-50%, -50%)',
                          }}
                          onPointerDown={(e) => e.stopPropagation()}
                        >
                          {ann.type === 'important' ? (
                            <div className="flex items-start gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 shadow-md">
                              <Star size={14} className="shrink-0 fill-red-600 text-red-600" />
                              {ann.text ? (
                                <span className="text-xs font-medium text-red-900">{ann.text}</span>
                              ) : null}
                            </div>
                          ) : (
                            <div className="rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 shadow-md">
                              <MessageSquare size={14} className="inline text-blue-600" />
                              {ann.text ? (
                                <p className="mt-0.5 text-xs text-blue-900">{ann.text}</p>
                              ) : null}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {canEdit ? (
                  <p className="shrink-0 px-3 pb-2 text-center text-xs text-slate-500">
                    {spacePanHeld
                      ? 'Release Space to return to the selected tool'
                      : activeTool === 'scroll' || activeTool === 'editText' || documentPreviewReady
                        ? activeTool === 'editText'
                          ? useWordPdf
                            ? wordEditBusy
                              ? 'Saving this line into the Word file…'
                              : 'Click a line to edit that text in the Word file.'
                            : canPdf
                            ? 'Click any line on the CV to edit text in the same position as the PDF'
                            : 'Click and edit text in the document'
                          : 'Scroll this panel — paint stays fixed on the document (MS Paint style)'
                        : (canPdf && pdfLoading) || (canImage && imageLoading)
                          ? 'Loading CV…'
                          : activeTool
                            ? `${TOOL_CONFIG.find((t) => t.type === activeTool)?.hint ?? ''}${
                                usesBrush && brushOpacity >= 0.99
                                  ? ' · 100% opacity hides CV text'
                                  : usesBrush
                                    ? ` · ${Math.round(brushOpacity * 100)}% opacity`
                                    : ''
                              }`
                            : 'Select Scroll CV or a paint tool'}
                  </p>
                ) : null}
              </div>

              <aside className="flex min-h-0 w-full max-h-[38vh] shrink-0 flex-col border-t border-slate-200 bg-slate-50 lg:max-h-none lg:w-72 lg:shrink-0 lg:border-l lg:border-t-0">
                <div className="shrink-0 border-b border-slate-200 px-4 py-3">
                  <h4 className="text-sm font-semibold text-slate-900">Tools</h4>
                  <p className="mt-0.5 text-xs text-slate-500">Edit text, brush, box fill, eraser, notes</p>
                </div>

                <div
                  ref={sidebarScrollRef}
                  className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain"
                >
                {canEdit ? (
                  <>
                    <div className="flex flex-col gap-2 border-b border-slate-200 p-3">
                      {TOOL_CONFIG.map((tool) => (
                        <button
                          key={String(tool.type)}
                          type="button"
                          onClick={() => {
                            // Commit unfinished brush/fill before switching so marks are stored.
                            finishDraft();
                            setActiveTool((prev) => (prev === tool.type ? null : tool.type));
                          }}
                          className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                            activeTool === tool.type
                              ? 'border-blue-500 bg-blue-50 text-blue-800'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span className="rounded-lg bg-slate-100 p-1.5 text-slate-600">{tool.icon}</span>
                          <span>
                            <span className="block">{tool.label}</span>
                            <span className="block text-[11px] font-normal text-slate-500">{tool.hint}</span>
                          </span>
                        </button>
                      ))}
                    </div>

                    {canEdit ? (
                      <div className="border-b border-slate-200 px-3 py-3">
                        <p className="mb-2 text-[11px] font-medium text-slate-500">
                          Undo brush strokes, fill boxes, or eraser marks
                        </p>
                        <UndoRedoButtons
                          onUndo={handleUndo}
                          onRedo={handleRedo}
                          canUndo={undoStack.length > 0}
                          canRedo={redoStack.length > 0}
                        />
                      </div>
                    ) : null}

                    {(usesBrush || activeTool === 'eraser') && (
                      <div className="space-y-3 border-b border-slate-200 p-3">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          {activeTool === 'eraser'
                            ? 'Eraser'
                            : activeTool === 'highlight'
                              ? 'Fill box'
                              : 'Brush'}
                        </p>

                        {activeTool !== 'eraser' ? (
                          <div>
                            <label className="mb-1.5 block text-xs font-medium text-slate-700">Color</label>
                            <div className="flex flex-wrap gap-1.5">
                              {SAASA_CV_COLOR_PRESETS.map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() => setBrushColor(preset)}
                                  className={`h-7 w-7 rounded-lg border-2 ${
                                    brushColor === preset ? 'border-blue-600 ring-2 ring-blue-200' : 'border-white'
                                  }`}
                                  style={{ backgroundColor: preset }}
                                />
                              ))}
                              <label className="relative flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-slate-300 text-[9px] font-bold text-slate-500">
                                +
                                <input
                                  type="color"
                                  value={brushColor.startsWith('#') ? brushColor : '#FDE047'}
                                  onChange={(e) => setBrushColor(e.target.value)}
                                  className="absolute inset-0 cursor-pointer opacity-0"
                                />
                              </label>
                            </div>
                          </div>
                        ) : null}

                        {activeTool !== 'eraser' ? (
                          <div>
                            <div className="mb-1 flex justify-between text-xs">
                              <span className="font-medium text-slate-700">Opacity</span>
                              <span className="tabular-nums text-slate-500">{Math.round(brushOpacity * 100)}%</span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              value={Math.round(brushOpacity * 100)}
                              onChange={(e) => setBrushOpacity(Number(e.target.value) / 100)}
                              className="w-full accent-blue-600"
                            />
                            <p className="mt-1 text-[10px] text-slate-500">
                              100% = solid paint; CV text will not show through.
                            </p>
                            <div
                              className="mt-2 h-8 rounded-lg border border-slate-200"
                              style={{ backgroundColor: colorWithOpacity(brushColor, brushOpacity) }}
                            />
                          </div>
                        ) : null}

                        {(activeTool === 'draw' || activeTool === 'eraser') && (
                          <div>
                            <div className="mb-1 flex justify-between text-xs">
                              <span className="font-medium text-slate-700">
                                {activeTool === 'eraser' ? 'Eraser size' : 'Brush size'}
                              </span>
                              <span className="text-slate-500">{brushSizePx}px</span>
                            </div>
                            <input
                              type="range"
                              min={2}
                              max={48}
                              value={brushSizePx}
                              onChange={(e) => setBrushSizePx(Number(e.target.value))}
                              className="w-full accent-blue-600"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="px-4 py-3 text-xs text-slate-500">View only</p>
                )}

                {(() => {
                  const pinNotes = annotations.filter(
                    (a) => a.type === 'comment' || a.type === 'important'
                  );
                  if (!pinNotes.length) return null;
                  return (
                    <div className="border-t border-slate-200 p-3">
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Pinned notes
                      </p>
                      <ul className="space-y-2">
                        {pinNotes.map((ann) => (
                          <li
                            key={ann.id}
                            className="rounded-xl border border-slate-200 bg-white p-2.5 text-xs shadow-sm"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-semibold capitalize text-slate-800">{ann.type}</span>
                              {canEdit ? (
                                <button
                                  type="button"
                                  onClick={() => removeAnnotation(ann.id)}
                                  className="rounded p-1 text-slate-400 hover:text-red-600"
                                  aria-label="Remove note"
                                >
                                  <Trash2 size={14} />
                                </button>
                              ) : null}
                            </div>
                            {editingId === ann.id && canEdit ? (
                              <div className="mt-2">
                                <textarea
                                  value={draftText}
                                  onChange={(e) => setDraftText(e.target.value)}
                                  rows={2}
                                  className="w-full rounded border border-slate-200 px-2 py-1 text-xs"
                                />
                                <button
                                  type="button"
                                  onClick={commitEdit}
                                  className="mt-1 text-[11px] font-semibold text-blue-600"
                                >
                                  Done
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={!canEdit}
                                onClick={() => {
                                  setEditingId(ann.id);
                                  setDraftText(ann.text);
                                }}
                                className="mt-1 block w-full text-left text-slate-600 disabled:cursor-default"
                              >
                                {ann.text || '(add note)'}
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })()}
                </div>
              </aside>
            </div>
            )}
            </div>
          </motion.div>
        </>
      ) : null}
    </AnimatePresence>
  );

  if (!portalReady) return null;
  return createPortal(modal, document.body);
}
