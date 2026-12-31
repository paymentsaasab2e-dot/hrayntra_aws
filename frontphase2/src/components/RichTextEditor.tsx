'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  Highlighter,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Minus,
  Plus,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  Table2,
  Underline,
  Undo2,
} from 'lucide-react';
import { plainTextToJobDescriptionHtml, readJdPlainFromClipboard } from '../lib/jobDescriptionHtml';
import { requestPrompt } from '../lib/appDialog';

type RichTextEditorProps = {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  className?: string;
  minHeight?: number;
  /** Return true if the paste was handled (skips default contentEditable paste). */
  onPastePlainText?: (plainText: string) => boolean;
};

type ToolbarButtonProps = {
  title: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
};

const FONT_FAMILIES: Array<{ label: string; value: string }> = [
  { label: 'Default', value: '' },
  { label: 'Inter Sans', value: 'Inter, system-ui, -apple-system, sans-serif' },
  { label: 'Georgia Serif', value: 'Georgia, Cambria, "Times New Roman", serif' },
  { label: 'Arial', value: 'Arial, Helvetica, sans-serif' },
  { label: 'Verdana', value: 'Verdana, Geneva, sans-serif' },
  { label: 'Trebuchet MS', value: '"Trebuchet MS", Helvetica, sans-serif' },
  { label: 'Times New Roman', value: '"Times New Roman", Times, serif' },
  { label: 'Monospace', value: '"Courier New", Courier, monospace' },
];

const FONT_SIZES = ['12px', '13px', '14px', '16px', '18px', '20px', '24px', '28px', '32px'];

const TEXT_COLORS = [
  '#0f172a',
  '#334155',
  '#64748b',
  '#1d4ed8',
  '#0284c7',
  '#0f766e',
  '#15803d',
  '#b45309',
  '#c2410c',
  '#b91c1c',
  '#7e22ce',
  '#be185d',
];

const HIGHLIGHT_COLORS = [
  '#fef08a',
  '#fed7aa',
  '#fecaca',
  '#bbf7d0',
  '#bae6fd',
  '#ddd6fe',
  '#fbcfe8',
  '#f1f5f9',
];

const QUICK_BLOCKS: Array<{ label: string; html: string }> = [
  {
    label: 'Role Overview',
    html: '<h2 style="font-size:18px;color:#0f172a;margin:16px 0 8px;">Role Overview</h2><p style="font-size:14px;color:#334155;">Write a short, engaging summary of this opportunity and how the role contributes to the team.</p>',
  },
  {
    label: 'Responsibilities',
    html: '<h2 style="font-size:18px;color:#0f172a;margin:16px 0 8px;">Key Responsibilities</h2><ul><li>Lead core day-to-day deliverables and maintain high quality standards.</li><li>Collaborate closely with cross-functional stakeholders and team members.</li><li>Track progress, report outcomes, and continuously improve workflows.</li></ul>',
  },
  {
    label: 'Requirements',
    html: '<h2 style="font-size:18px;color:#0f172a;margin:16px 0 8px;">Requirements</h2><ul><li>Relevant hands-on experience in a similar role or industry.</li><li>Strong communication, analytical, and problem-solving skills.</li><li>Ability to work independently and thrive in a fast-paced environment.</li></ul>',
  },
  {
    label: 'Qualifications',
    html: '<h2 style="font-size:18px;color:#0f172a;margin:16px 0 8px;">Preferred Qualifications</h2><ul><li>Bachelor’s degree or equivalent professional certification.</li><li>Experience with modern tools and collaborative processes.</li></ul>',
  },
  {
    label: 'Benefits',
    html: '<h2 style="font-size:18px;color:#0f172a;margin:16px 0 8px;">What We Offer</h2><ul><li>Competitive compensation and performance-based growth.</li><li>Supportive, collaborative team culture and learning opportunities.</li><li>Flexible working arrangements and comprehensive benefits.</li></ul>',
  },
  {
    label: 'Info Table',
    html: '<table style="width:100%;border-collapse:collapse;margin:14px 0;font-size:14px;"><tbody><tr><th style="text-align:left;padding:8px 12px;border:1px solid #cbd5e1;background-color:#f8fafc;color:#0f172a;width:32%;">Location</th><td style="padding:8px 12px;border:1px solid #cbd5e1;color:#334155;">Hybrid / On-site</td></tr><tr><th style="text-align:left;padding:8px 12px;border:1px solid #cbd5e1;background-color:#f8fafc;color:#0f172a;">Employment Type</th><td style="padding:8px 12px;border:1px solid #cbd5e1;color:#334155;">Full-time</td></tr><tr><th style="text-align:left;padding:8px 12px;border:1px solid #cbd5e1;background-color:#f8fafc;color:#0f172a;">Compensation</th><td style="padding:8px 12px;border:1px solid #cbd5e1;color:#334155;">Competitive / Negotiable</td></tr></tbody></table><p><br></p>',
  },
  {
    label: 'Callout',
    html: '<blockquote style="border-left:4px solid #2098c8;background-color:#f0f9ff;padding:12px 16px;margin:14px 0;color:#0c4a6e;border-radius:0 8px 8px 0;"><strong>Why Join Us:</strong> Highlight the mission, culture, or standout perk that makes this role exciting.</blockquote><p><br></p>',
  },
  {
    label: 'Divider',
    html: '<hr style="border:none;border-top:1px solid #cbd5e1;margin:16px 0;" /><p><br></p>',
  },
];

function ToolbarButton({ title, active = false, onClick, children }: ToolbarButtonProps) {
  return (
    <button
      type="button"
      title={title}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
        active
          ? 'bg-sky-100 text-sky-700 ring-1 ring-sky-200'
          : 'text-slate-600 hover:bg-slate-200/80 hover:text-slate-900'
      }`}
    >
      {children}
    </button>
  );
}

function runCommand(command: string, value?: string) {
  try {
    document.execCommand(command, false, value);
  } catch {
    /* ignore unsupported commands */
  }
}

function normalizeHtml(html: string) {
  const trimmed = html.trim();
  if (!trimmed || trimmed === '<br>' || trimmed === '<div><br></div>') return '';
  return html;
}

export function RichTextEditor({
  value,
  onChange,
  placeholder = 'Enter job description…',
  className = '',
  minHeight = 280,
  onPastePlainText,
}: RichTextEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const syncingRef = useRef(false);
  const savedRangeRef = useRef<Range | null>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);

  const [openMenu, setOpenMenu] = useState<'textColor' | 'highlight' | null>(null);
  const [selectedFontFamily, setSelectedFontFamily] = useState('');
  const [selectedFontSize, setSelectedFontSize] = useState('14px');
  const [textColor, setTextColor] = useState('#0f172a');
  const [highlightColor, setHighlightColor] = useState('#fef08a');

  const emitChange = useCallback(() => {
    const el = editorRef.current;
    if (!el || syncingRef.current) return;
    onChange(normalizeHtml(el.innerHTML));
  }, [onChange]);

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const next = value || '';
    if (el.innerHTML === next) return;
    syncingRef.current = true;
    el.innerHTML = next;
    syncingRef.current = false;
  }, [value]);

  useEffect(() => {
    if (!openMenu) return;
    const handleOutside = (event: MouseEvent) => {
      if (!toolbarRef.current?.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [openMenu]);

  const saveSelection = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (editorRef.current?.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  }, []);

  const restoreSelection = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const range = savedRangeRef.current;
    if (!range) return;
    const sel = window.getSelection();
    if (!sel) return;
    sel.removeAllRanges();
    sel.addRange(range);
  }, []);

  const apply = useCallback(
    (command: string, arg?: string) => {
      editorRef.current?.focus();
      runCommand(command, arg);
      emitChange();
    },
    [emitChange],
  );

  const applyBlock = useCallback(
    (tag: string) => {
      editorRef.current?.focus();
      const block = tag.startsWith('<') ? tag : `<${tag}>`;
      runCommand('formatBlock', block);
      emitChange();
    },
    [emitChange],
  );

  const applyFontFamily = useCallback(
    (family: string) => {
      setSelectedFontFamily(family);
      restoreSelection();
      const el = editorRef.current;
      if (!el) return;
      if (!family) {
        runCommand('removeFormat');
        emitChange();
        return;
      }
      runCommand('styleWithCSS', 'true');
      runCommand('fontName', family);
      // Convert any legacy <font face="..."> elements into inline CSS spans so styles survive cleanly.
      el.querySelectorAll('font[face]').forEach((node) => {
        const span = document.createElement('span');
        span.style.fontFamily = node.getAttribute('face') || family;
        span.innerHTML = node.innerHTML;
        node.replaceWith(span);
      });
      saveSelection();
      emitChange();
    },
    [emitChange, restoreSelection, saveSelection],
  );

  const applyFontSize = useCallback(
    (sizePx: string) => {
      setSelectedFontSize(sizePx);
      restoreSelection();
      const el = editorRef.current;
      if (!el) return;
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
        // Insert a sized zero-width container so newly typed text uses the chosen size.
        const span = document.createElement('span');
        span.style.fontSize = sizePx;
        span.innerHTML = '&#8203;';
        if (sel && sel.rangeCount > 0) {
          const range = sel.getRangeAt(0);
          range.insertNode(span);
          range.setStart(span.firstChild || span, 1);
          range.collapse(true);
          sel.removeAllRanges();
          sel.addRange(range);
        } else {
          el.appendChild(span);
        }
        saveSelection();
        emitChange();
        return;
      }
      runCommand('styleWithCSS', 'false');
      runCommand('fontSize', '7');
      el.querySelectorAll('font[size="7"]').forEach((node) => {
        const span = document.createElement('span');
        span.style.fontSize = sizePx;
        span.innerHTML = node.innerHTML;
        node.replaceWith(span);
      });
      saveSelection();
      emitChange();
    },
    [emitChange, restoreSelection, saveSelection],
  );

  const applyTextColor = useCallback(
    (color: string) => {
      setTextColor(color);
      restoreSelection();
      runCommand('styleWithCSS', 'true');
      runCommand('foreColor', color);
      editorRef.current?.querySelectorAll('font[color]').forEach((node) => {
        const span = document.createElement('span');
        span.style.color = node.getAttribute('color') || color;
        span.innerHTML = node.innerHTML;
        node.replaceWith(span);
      });
      saveSelection();
      emitChange();
    },
    [emitChange, restoreSelection, saveSelection],
  );

  const applyHighlightColor = useCallback(
    (color: string) => {
      setHighlightColor(color);
      restoreSelection();
      runCommand('styleWithCSS', 'true');
      try {
        if (!document.execCommand('hiliteColor', false, color)) {
          document.execCommand('backColor', false, color);
        }
      } catch {
        runCommand('backColor', color);
      }
      saveSelection();
      emitChange();
    },
    [emitChange, restoreSelection, saveSelection],
  );

  const insertHtmlAtCursor = useCallback(
    (snippet: string) => {
      const el = editorRef.current;
      if (!el) return;
      el.focus();
      const sel = window.getSelection();
      const inEditor = sel && sel.rangeCount > 0 && el.contains(sel.getRangeAt(0).commonAncestorContainer);
      if (inEditor) {
        runCommand('insertHTML', snippet);
      } else {
        el.insertAdjacentHTML('beforeend', snippet);
      }
      emitChange();
    },
    [emitChange],
  );

  const insertLink = useCallback(async () => {
    saveSelection();
    const url = await requestPrompt('Enter URL', {
      defaultValue: 'https://',
      confirmLabel: 'Insert',
      cancelLabel: 'Cancel',
      inputPlaceholder: 'https://',
    });
    if (!url?.trim()) return;
    restoreSelection();
    runCommand('createLink', url.trim());
    emitChange();
  }, [emitChange, restoreSelection, saveSelection]);

  const insertDivider = useCallback(() => {
    insertHtmlAtCursor('<hr style="border:none;border-top:1px solid #cbd5e1;margin:16px 0;" /><p><br></p>');
  }, [insertHtmlAtCursor]);

  const insertTable = useCallback(() => {
    insertHtmlAtCursor(
      '<table style="width:100%;border-collapse:collapse;margin:14px 0;font-size:14px;"><thead><tr><th style="text-align:left;padding:8px 12px;border:1px solid #cbd5e1;background-color:#f8fafc;color:#0f172a;">Heading 1</th><th style="text-align:left;padding:8px 12px;border:1px solid #cbd5e1;background-color:#f8fafc;color:#0f172a;">Heading 2</th></tr></thead><tbody><tr><td style="padding:8px 12px;border:1px solid #cbd5e1;color:#334155;">Detail</td><td style="padding:8px 12px;border:1px solid #cbd5e1;color:#334155;">Value</td></tr></tbody></table><p><br></p>',
    );
  }, [insertHtmlAtCursor]);

  const handlePaste = useCallback(
    (event: React.ClipboardEvent<HTMLDivElement>) => {
      const plain = readJdPlainFromClipboard(event.clipboardData);
      if (!plain.trim()) return;

      if (onPastePlainText?.(plain)) {
        event.preventDefault();
        return;
      }

      // Structured / long pastes → markdown-aware HTML (preserves headings + bullets).
      const looksStructured =
        plain.length >= 80 ||
        /^#{1,4}\s/m.test(plain) ||
        /^\s*[-*•]\s+/m.test(plain) ||
        /\*\*[^*]+\*\*/.test(plain) ||
        (plain.match(/\n/g) || []).length >= 3;
      if (!looksStructured) return;

      event.preventDefault();
      const html = plainTextToJobDescriptionHtml(plain);
      const el = editorRef.current;
      if (!el) return;
      syncingRef.current = true;
      el.innerHTML = html;
      syncingRef.current = false;
      onChange(normalizeHtml(html));
    },
    [onChange, onPastePlainText],
  );

  return (
    <div
      className={`job-rich-text-editor overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm ${className}`}
      style={{ ['--rte-min-height' as string]: `${minHeight}px` }}
    >
      {/* Primary Canva-style Formatting Toolbar */}
      <div
        ref={toolbarRef}
        className="job-rte-toolbar relative flex flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-50/90 px-2.5 py-2"
      >
        <ToolbarButton title="Undo" onClick={() => apply('undo')}>
          <Undo2 size={15} strokeWidth={2.25} />
        </ToolbarButton>
        <ToolbarButton title="Redo" onClick={() => apply('redo')}>
          <Redo2 size={15} strokeWidth={2.25} />
        </ToolbarButton>

        <span className="mx-0.5 h-5 w-px bg-slate-200" aria-hidden />

        <select
          title="Text Style"
          defaultValue=""
          onFocus={saveSelection}
          onChange={(e) => {
            const v = e.target.value;
            if (!v) applyBlock('p');
            else applyBlock(v);
            e.target.value = '';
          }}
          className="h-8 max-w-[7.25rem] rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 hover:border-slate-300 focus:border-sky-400 focus:outline-none"
        >
          <option value="" disabled>
            Style
          </option>
          <option value="p">Paragraph</option>
          <option value="h1">Heading 1</option>
          <option value="h2">Heading 2</option>
          <option value="h3">Heading 3</option>
          <option value="blockquote">Quote</option>
        </select>

        <select
          title="Font Family"
          value={selectedFontFamily}
          onFocus={saveSelection}
          onChange={(e) => applyFontFamily(e.target.value)}
          className="h-8 max-w-[8.5rem] rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 hover:border-slate-300 focus:border-sky-400 focus:outline-none"
        >
          {FONT_FAMILIES.map((font) => (
            <option key={font.label} value={font.value}>
              {font.label}
            </option>
          ))}
        </select>

        <select
          title="Font Size"
          value={selectedFontSize}
          onFocus={saveSelection}
          onChange={(e) => applyFontSize(e.target.value)}
          className="h-8 w-[4.25rem] rounded-md border border-slate-200 bg-white px-1.5 text-xs font-medium text-slate-700 hover:border-slate-300 focus:border-sky-400 focus:outline-none"
        >
          {FONT_SIZES.map((sz) => (
            <option key={sz} value={sz}>
              {sz}
            </option>
          ))}
        </select>

        <span className="mx-0.5 h-5 w-px bg-slate-200" aria-hidden />

        <ToolbarButton title="Bold" onClick={() => apply('bold')}>
          <Bold size={15} strokeWidth={2.5} />
        </ToolbarButton>
        <ToolbarButton title="Italic" onClick={() => apply('italic')}>
          <Italic size={15} strokeWidth={2.5} />
        </ToolbarButton>
        <ToolbarButton title="Underline" onClick={() => apply('underline')}>
          <Underline size={15} strokeWidth={2.5} />
        </ToolbarButton>
        <ToolbarButton title="Strikethrough" onClick={() => apply('strikeThrough')}>
          <Strikethrough size={15} strokeWidth={2.25} />
        </ToolbarButton>

        {/* Text Color Picker */}
        <div className="relative">
          <button
            type="button"
            title="Text color"
            onMouseDown={(e) => {
              e.preventDefault();
              saveSelection();
            }}
            onClick={() => setOpenMenu((m) => (m === 'textColor' ? null : 'textColor'))}
            className={`inline-flex h-8 flex-col items-center justify-center rounded-md px-2 transition-colors ${
              openMenu === 'textColor'
                ? 'bg-sky-100 text-sky-700 ring-1 ring-sky-200'
                : 'text-slate-600 hover:bg-slate-200/80 hover:text-slate-900'
            }`}
          >
            <Baseline size={14} strokeWidth={2.25} />
            <span className="mt-0.5 h-1 w-4 rounded-full" style={{ backgroundColor: textColor }} />
          </button>
          {openMenu === 'textColor' ? (
            <div className="absolute left-0 top-9 z-40 w-52 rounded-xl border border-slate-200 bg-white p-2.5 shadow-xl">
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Text Color
              </p>
              <div className="grid grid-cols-6 gap-1.5">
                {TEXT_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    title={color}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      applyTextColor(color);
                      setOpenMenu(null);
                    }}
                    className="h-6 w-6 rounded-md border border-slate-200 transition hover:scale-110"
                    style={{ backgroundColor: color }}
                  />
                ))}
              </div>
              <label className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] font-medium text-slate-600">
                <span>Custom color</span>
                <input
                  type="color"
                  value={textColor}
                  onChange={(e) => applyTextColor(e.target.value)}
                  className="h-6 w-8 cursor-pointer rounded border border-slate-200 p-0"
                />
              </label>
            </div>
          ) : null}
        </div>

        {/* Highlight Color Picker */}
        <div className="relative">
          <button
            type="button"
            title="Highlight color"
            onMouseDown={(e) => {
              e.preventDefault();
              saveSelection();
            }}
            onClick={() => setOpenMenu((m) => (m === 'highlight' ? null : 'highlight'))}
            className={`inline-flex h-8 flex-col items-center justify-center rounded-md px-2 transition-colors ${
              openMenu === 'highlight'
                ? 'bg-sky-100 text-sky-700 ring-1 ring-sky-200'
                : 'text-slate-600 hover:bg-slate-200/80 hover:text-slate-900'
            }`}
          >
            <Highlighter size={14} strokeWidth={2.25} />
            <span className="mt-0.5 h-1 w-4 rounded-full border border-slate-200" style={{ backgroundColor: highlightColor }} />
          </button>
          {openMenu === 'highlight' ? (
            <div className="absolute left-0 top-9 z-40 w-52 rounded-xl border border-slate-200 bg-white p-2.5 shadow-xl">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Highlight
                </p>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    applyHighlightColor('transparent');
                    setOpenMenu(null);
                  }}
                  className="text-[10px] font-semibold text-sky-600 hover:underline"
                >
                  Clear
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {HIGHLIGHT_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    title={color}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      applyHighlightColor(color);
                      setOpenMenu(null);
                    }}
                    className="h-6 rounded-md border border-slate-200 transition hover:scale-105"
                    style={{ backgroundColor: color }}
                  />
                ))}
              </div>
              <label className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] font-medium text-slate-600">
                <span>Custom highlight</span>
                <input
                  type="color"
                  value={highlightColor}
                  onChange={(e) => applyHighlightColor(e.target.value)}
                  className="h-6 w-8 cursor-pointer rounded border border-slate-200 p-0"
                />
              </label>
            </div>
          ) : null}
        </div>

        <span className="mx-0.5 h-5 w-px bg-slate-200" aria-hidden />

        <ToolbarButton title="Bullet list" onClick={() => apply('insertUnorderedList')}>
          <List size={15} strokeWidth={2.25} />
        </ToolbarButton>
        <ToolbarButton title="Numbered list" onClick={() => apply('insertOrderedList')}>
          <ListOrdered size={15} strokeWidth={2.25} />
        </ToolbarButton>

        <span className="mx-0.5 h-5 w-px bg-slate-200" aria-hidden />

        <ToolbarButton title="Align left" onClick={() => apply('justifyLeft')}>
          <AlignLeft size={15} strokeWidth={2.25} />
        </ToolbarButton>
        <ToolbarButton title="Align center" onClick={() => apply('justifyCenter')}>
          <AlignCenter size={15} strokeWidth={2.25} />
        </ToolbarButton>
        <ToolbarButton title="Align right" onClick={() => apply('justifyRight')}>
          <AlignRight size={15} strokeWidth={2.25} />
        </ToolbarButton>
        <ToolbarButton title="Justify" onClick={() => apply('justifyFull')}>
          <AlignJustify size={15} strokeWidth={2.25} />
        </ToolbarButton>

        <span className="mx-0.5 h-5 w-px bg-slate-200" aria-hidden />

        <ToolbarButton title="Insert link" onClick={insertLink}>
          <LinkIcon size={15} strokeWidth={2.25} />
        </ToolbarButton>
        <ToolbarButton title="Insert divider" onClick={insertDivider}>
          <Minus size={15} strokeWidth={2.25} />
        </ToolbarButton>
        <ToolbarButton title="Insert table" onClick={insertTable}>
          <Table2 size={15} strokeWidth={2.25} />
        </ToolbarButton>
        <ToolbarButton title="Clear formatting" onClick={() => apply('removeFormat')}>
          <RemoveFormatting size={15} strokeWidth={2.25} />
        </ToolbarButton>
      </div>

      {/* Quick Section Blocks Bar */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 bg-white px-3 py-1.5">
        <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          Add Section:
        </span>
        {QUICK_BLOCKS.map((block) => (
          <button
            key={block.label}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insertHtmlAtCursor(block.html)}
            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
          >
            <Plus size={11} strokeWidth={2.5} />
            {block.label}
          </button>
        ))}
      </div>

      {/* Editable Canvas */}
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline
        data-placeholder={placeholder}
        onInput={emitChange}
        onBlur={emitChange}
        onKeyUp={saveSelection}
        onMouseUp={saveSelection}
        onPaste={handlePaste}
        className="job-rte-editor min-h-[var(--rte-min-height,280px)] max-h-[min(70vh,560px)] overflow-y-auto bg-white px-5 py-4 text-sm leading-relaxed text-slate-900 outline-none ring-0"
        style={{ minHeight }}
      />
    </div>
  );
}
