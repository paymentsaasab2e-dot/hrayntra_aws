export type LetterType =
  | 'OFFER'
  | 'APPOINTMENT'
  | 'CONFIRMATION'
  | 'INCREMENT'
  | 'PROMOTION'
  | 'EXPERIENCE'
  | 'RELIEVING'
  | 'RESIGNATION_ACCEPTANCE'
  | 'AGREEMENT'
  | 'NDA'
  | 'EMPLOYEE_INFO_FORM'
  | 'JOINING_FORM'
  | 'DECLARATION'
  | 'WARNING'
  | 'CUSTOM';

export const LETTER_TYPES: { key: LetterType; label: string }[] = [
  { key: 'OFFER', label: 'Offer Letter' },
  { key: 'APPOINTMENT', label: 'Appointment Letter' },
  { key: 'AGREEMENT', label: 'Employment Agreement' },
  { key: 'NDA', label: 'Non-Disclosure Agreement (NDA)' },
  { key: 'EMPLOYEE_INFO_FORM', label: 'Employee Information Form' },
  { key: 'JOINING_FORM', label: 'Joining Form' },
  { key: 'DECLARATION', label: 'Employee Declaration' },
  { key: 'CONFIRMATION', label: 'Confirmation Letter' },
  { key: 'INCREMENT', label: 'Increment / Salary Revision Letter' },
  { key: 'PROMOTION', label: 'Promotion Letter' },
  { key: 'EXPERIENCE', label: 'Experience Letter' },
  { key: 'RELIEVING', label: 'Relieving Letter' },
  { key: 'RESIGNATION_ACCEPTANCE', label: 'Resignation Acceptance Letter' },
  { key: 'WARNING', label: 'Warning / Show-cause Letter' },
  { key: 'CUSTOM', label: 'Custom Letter' },
];

export type MergeFieldDef = {
  key: string;
  label: string;
  group: 'Company' | 'Employee' | 'Compensation' | 'Separation' | 'Letter';
  example: string;
};

/** Built-in merge fields. Custom fields (custom.<key>) and extra.<key> are dynamic. */
export const MERGE_FIELDS: MergeFieldDef[] = [
  { key: 'company.name', label: 'Company name', group: 'Company', example: 'Cameroon Tech & Logistics SARL' },
  { key: 'company.address', label: 'Company address / HQ location', group: 'Company', example: 'Bonanjo, Douala, Cameroon' },
  { key: 'employee.name', label: 'Employee full name', group: 'Employee', example: 'Sonia Mballa' },
  { key: 'employee.firstName', label: 'First name', group: 'Employee', example: 'Sonia' },
  { key: 'employee.lastName', label: 'Last name', group: 'Employee', example: 'Mballa' },
  { key: 'employee.code', label: 'Employee ID', group: 'Employee', example: 'CM-002' },
  { key: 'employee.email', label: 'Email', group: 'Employee', example: 'sonia@company.com' },
  { key: 'employee.phone', label: 'Phone', group: 'Employee', example: '+237 6 77 22 33 02' },
  { key: 'employee.designation', label: 'Designation', group: 'Employee', example: 'HR Manager' },
  { key: 'employee.department', label: 'Department', group: 'Employee', example: 'Human Resources' },
  { key: 'employee.joiningDate', label: 'Date of joining', group: 'Employee', example: '01 May 2022' },
  { key: 'employee.confirmationDate', label: 'Probation end / confirmation date', group: 'Employee', example: '01 November 2022' },
  { key: 'employee.dateOfBirth', label: 'Date of birth', group: 'Employee', example: '19 February 1990' },
  { key: 'employee.location', label: 'Work location', group: 'Employee', example: 'Douala HQ' },
  { key: 'employee.manager', label: 'Reporting manager', group: 'Employee', example: 'Youssouf Mohamadou' },
  { key: 'compensation.monthlyGross', label: 'Monthly gross salary', group: 'Compensation', example: '650,000 XAF' },
  { key: 'compensation.annualGross', label: 'Annual gross salary', group: 'Compensation', example: '7,800,000 XAF' },
  { key: 'compensation.currency', label: 'Currency code', group: 'Compensation', example: 'XAF' },
  { key: 'compensation.monthlyGrossInWords', label: 'Monthly gross in words', group: 'Compensation', example: 'Six Hundred Fifty Thousand CFA Francs (XAF) Only' },
  { key: 'compensation.annualGrossInWords', label: 'Annual gross in words', group: 'Compensation', example: 'Seven Million Eight Hundred Thousand CFA Francs (XAF) Only' },
  { key: 'separation.lastWorkingDate', label: 'Last working date (from exit request)', group: 'Separation', example: '30 June 2026' },
  { key: 'separation.exitType', label: 'Exit type', group: 'Separation', example: 'Resignation' },
  { key: 'letter.date', label: 'Letter date (today)', group: 'Letter', example: '29 December 2026' },
  { key: 'letter.referenceNo', label: 'Reference number', group: 'Letter', example: 'LTR-OFFER-2026-0001' },
  { key: 'letter.issuedBy', label: 'Issued by (HR user)', group: 'Letter', example: 'HR Team' },
];

export type ExtraFieldDef = {
  key: string;
  label: string;
  type?: 'text' | 'date' | 'number' | 'textarea';
  required?: boolean;
};

export type LetterHeaderStyle = 'classic' | 'centered' | 'banner' | 'minimal';
export type LetterFontFamily = 'serif' | 'sans' | 'modern' | 'mono';

export type LetterDesignConfig = {
  companyDisplayName?: string;
  companyTagline?: string;
  logoUrl?: string;
  accentColor?: string;
  fontFamily?: LetterFontFamily;
  fontSize?: number;
  headerStyle?: LetterHeaderStyle;
  paddingPx?: number;
  showRefBar?: boolean;
  showBorder?: boolean;
  watermarkText?: string;
  signatureLine?: boolean;
};

export type LetterTemplateConfig = {
  letterType: LetterType;
  subject: string;
  body: string;
  /** Rich sanitized HTML produced by the visual Canva-style editor */
  bodyHtml?: string;
  /** Visual letterhead / typography / color styling */
  design?: LetterDesignConfig;
  signatoryName?: string;
  signatoryTitle?: string;
  footer?: string;
  /** Prompted at issue-time, available as {{extra.<key>}} */
  extraFields?: ExtraFieldDef[];
};

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigits(n: number): string {
  if (n < 20) return ONES[n];
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? ' ' + ONES[n % 10] : ''}`.trim();
}

function threeDigits(n: number): string {
  const hundred = Math.floor(n / 100);
  const rest = n % 100;
  return `${hundred ? ONES[hundred] + ' Hundred' : ''}${hundred && rest ? ' ' : ''}${rest ? twoDigits(rest) : ''}`.trim();
}

/** Indian numbering system (Crore / Lakh / Thousand). */
export function numberToIndianWords(value: number): string {
  const n = Math.floor(Math.abs(Number(value) || 0));
  if (n === 0) return 'Zero';
  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const rest = n % 1000;
  const parts: string[] = [];
  if (crore) parts.push(`${numberToIndianWords(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (rest) parts.push(threeDigits(rest));
  return parts.join(' ').trim();
}

export function formatDateLong(value?: Date | string | null): string {
  if (!value) return '';
  const d = new Date(value);
  if (isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
}

export function formatInr(value?: number | null): string {
  if (value === null || value === undefined || isNaN(Number(value))) return '';
  return `₹ ${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Math.round(Number(value)))}`;
}

export function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const PLACEHOLDER = /\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g;

/** Replace {{placeholders}} in plain text. Returns text and the list of keys with no value. */
export function mergeText(
  text: string,
  ctx: Record<string, string>,
  blankMissing = false
): { text: string; missing: string[] } {
  const missing = new Set<string>();
  const out = String(text || '').replace(PLACEHOLDER, (_m, key: string) => {
    const val = ctx[key];
    if (val === undefined || val === null || String(val).trim() === '') {
      missing.add(key);
      return blankMissing ? '________' : `[${key}]`;
    }
    return String(val);
  });
  return { text: out, missing: Array.from(missing) };
}

/** Strip unsafe tags/handlers while preserving formatting, tables, colors, lists, and image data URLs. */
export function sanitizeLetterHtml(raw: string): string {
  let html = String(raw || '');
  // Remove dangerous paired blocks
  html = html.replace(/<\s*(script|style|iframe|object|embed|form|svg|noscript)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  // Remove dangerous self-closing / stray tags
  html = html.replace(/<\s*\/?\s*(script|style|iframe|object|embed|form|input|button|textarea|select|link|meta|base)[^>]*>/gi, '');
  // Remove inline event handlers (onClick, onError, etc.)
  html = html.replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // Neutralize javascript:/vbscript: URLs
  html = html.replace(/(href|src)\s*=\s*("|\')\s*(javascript|vbscript):[^"']*\2/gi, '$1=$2#$2');
  return html.trim();
}

/** Convert visual merge-chip spans back to plain {{key}} tokens so placeholders always merge reliably. */
export function unwrapMergeChips(html: string): string {
  return String(html || '').replace(
    /<span[^>]*data-merge-field=["']([a-zA-Z0-9_.]+)["'][^>]*>[\s\S]*?<\/span>/gi,
    (_m, key: string) => `{{${key}}}`
  );
}

/** Plain text / markdown-ish body → safe HTML (handles headings followed by single \n, lists, **bold**, *italic*). */
export function bodyTextToHtml(text: string): string {
  const normalized = String(text || '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const out: string[] = [];
  let paraBuf: string[] = [];
  let listItems: string[] = [];

  const formatInline = (s: string) =>
    escapeHtml(s)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');

  const flushPara = () => {
    if (!paraBuf.length) return;
    out.push(`<p style="margin:0 0 12px;line-height:1.65;">${paraBuf.map(formatInline).join('<br/>')}</p>`);
    paraBuf = [];
  };

  const flushList = () => {
    if (!listItems.length) return;
    out.push(
      `<ul style="margin:0 0 12px 20px;padding:0;line-height:1.65;">${listItems
        .map((item) => `<li style="margin:0 0 4px;">${formatInline(item)}</li>`)
        .join('')}</ul>`
    );
    listItems = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushPara();
      flushList();
      continue;
    }
    if (/^#{1,3}\s+/.test(trimmed)) {
      flushPara();
      flushList();
      const heading = trimmed.replace(/^#{1,3}\s+/, '');
      out.push(`<h3 style="margin:18px 0 6px;font-size:15px;font-weight:700;">${formatInline(heading)}</h3>`);
      continue;
    }
    if (/^[-•]\s+/.test(trimmed)) {
      flushPara();
      listItems.push(trimmed.replace(/^[-•]\s+/, ''));
      continue;
    }
    flushList();
    paraBuf.push(rawLine);
  }
  flushPara();
  flushList();
  return out.join('\n');
}

const FONT_STACK: Record<LetterFontFamily, string> = {
  serif: "Georgia, 'Times New Roman', serif",
  sans: "'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif",
  modern: "'Trebuchet MS', 'Helvetica Neue', Arial, sans-serif",
  mono: "'Courier New', Courier, monospace",
};

function safeAccent(color?: string): string {
  const c = String(color || '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(c) ? c : '#0f3d4c';
}

function safeLogoUrl(url?: string): string | null {
  const u = String(url || '').trim();
  if (!u) return null;
  if (/^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,/i.test(u)) return u;
  if (/^https?:\/\//i.test(u)) return u;
  if (u.startsWith('/api/')) return u;
  return null;
}

export function wrapLetterHtml(params: {
  companyName: string;
  letterDate: string;
  referenceNo: string;
  employeeName: string;
  employeeAddressLine?: string;
  subject: string;
  bodyHtml: string;
  signatoryName?: string;
  signatoryTitle?: string;
  footer?: string;
  design?: LetterDesignConfig;
}): string {
  const e = escapeHtml;
  const d = params.design || {};
  const displayCompany = (d.companyDisplayName || '').trim() || params.companyName;
  const tagline = (d.companyTagline || '').trim();
  const accent = safeAccent(d.accentColor);
  const font = FONT_STACK[d.fontFamily || 'serif'] || FONT_STACK.serif;
  const fontSize = Math.min(18, Math.max(11, Number(d.fontSize) || 14));
  const padding = Math.min(72, Math.max(20, Number(d.paddingPx) || 40));
  const headerStyle: LetterHeaderStyle = d.headerStyle || 'classic';
  const logo = safeLogoUrl(d.logoUrl);
  const showRefBar = d.showRefBar !== false;
  const showBorder = Boolean(d.showBorder);
  const signatureLine = Boolean(d.signatureLine);
  const watermark = (d.watermarkText || '').trim();

  const logoImg = logo
    ? `<img src="${e(logo)}" alt="${e(displayCompany)}" style="max-height:52px;max-width:180px;object-fit:contain;display:block;" />`
    : '';

  let headerBlock = '';
  if (headerStyle === 'banner') {
    headerBlock = `
  <div style="background:${accent};color:#ffffff;padding:24px ${padding}px;margin:-${padding}px -${padding}px 24px -${padding}px;display:flex;align-items:center;justify-content:space-between;gap:16px;">
    <div>
      <div style="font-size:22px;font-weight:700;letter-spacing:-0.01em;">${e(displayCompany)}</div>
      ${tagline ? `<div style="font-size:12px;opacity:0.88;margin-top:4px;">${e(tagline)}</div>` : ''}
    </div>
    ${logoImg}
  </div>`;
  } else if (headerStyle === 'centered') {
    headerBlock = `
  <div style="text-align:center;border-bottom:2px solid ${accent};padding-bottom:14px;margin-bottom:22px;">
    ${logo ? `<div style="margin:0 auto 10px;display:flex;justify-content:center;">${logoImg}</div>` : ''}
    <div style="font-size:22px;font-weight:700;color:${accent};letter-spacing:0.01em;">${e(displayCompany)}</div>
    ${tagline ? `<div style="font-size:12px;color:#64748b;margin-top:4px;">${e(tagline)}</div>` : ''}
  </div>`;
  } else if (headerStyle === 'minimal') {
    headerBlock = `
  <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;padding-bottom:16px;margin-bottom:20px;border-bottom:1px solid #e2e8f0;">
    <div style="display:flex;align-items:center;gap:12px;">
      ${logoImg}
      <div>
        <div style="font-size:18px;font-weight:700;color:#0f172a;">${e(displayCompany)}</div>
        ${tagline ? `<div style="font-size:11px;color:#64748b;margin-top:2px;">${e(tagline)}</div>` : ''}
      </div>
    </div>
    <div style="width:42px;height:4px;border-radius:999px;background:${accent};"></div>
  </div>`;
  } else {
    headerBlock = `
  <div style="border-bottom:2px solid ${accent};padding-bottom:12px;margin-bottom:22px;display:flex;align-items:center;justify-content:space-between;gap:16px;">
    <div>
      <div style="font-size:21px;font-weight:700;color:${accent};">${e(displayCompany)}</div>
      ${tagline ? `<div style="font-size:12px;color:#64748b;margin-top:3px;">${e(tagline)}</div>` : ''}
    </div>
    ${logoImg}
  </div>`;
  }

  const watermarkHtml = watermark
    ? `<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;overflow:hidden;"><span style="font-size:64px;font-weight:800;letter-spacing:0.18em;color:${accent};opacity:0.06;transform:rotate(-32deg);text-transform:uppercase;white-space:nowrap;">${e(watermark)}</span></div>`
    : '';

  return `
<div style="position:relative;font-family:${font};max-width:760px;margin:0 auto;padding:${padding}px;color:#111827;font-size:${fontSize}px;line-height:1.6;background:#ffffff;${showBorder ? `border:1.5px solid ${accent};border-radius:6px;` : ''}overflow:hidden;">
  ${watermarkHtml}
  ${headerBlock}
  ${showRefBar ? `<table style="width:100%;margin-bottom:18px;font-size:${Math.max(11, fontSize - 1)}px;color:#334155;"><tr>
    <td style="vertical-align:top;"><strong>Ref:</strong> ${e(params.referenceNo)}</td>
    <td style="vertical-align:top;text-align:right;"><strong>Date:</strong> ${e(params.letterDate)}</td>
  </tr></table>` : ''}
  <p style="margin:0 0 4px;">To,</p>
  <p style="margin:0 0 18px;"><strong>${e(params.employeeName)}</strong>${params.employeeAddressLine ? '<br/>' + e(params.employeeAddressLine) : ''}</p>
  <p style="margin:0 0 18px;padding:8px 12px;border-left:3px solid ${accent};background:${accent}0d;"><strong>Subject: ${e(params.subject)}</strong></p>
  <div style="position:relative;z-index:1;">
    ${params.bodyHtml}
  </div>
  <div style="margin-top:38px;position:relative;z-index:1;">
    <p style="margin:0 0 38px;">For <strong>${e(displayCompany)}</strong></p>
    ${signatureLine ? `<div style="width:190px;border-top:1px solid #334155;margin-bottom:6px;"></div>` : ''}
    <p style="margin:0;color:${accent};"><strong>${e(params.signatoryName || 'Authorised Signatory')}</strong></p>
    ${params.signatoryTitle ? `<p style="margin:2px 0 0;color:#475569;font-size:${Math.max(11, fontSize - 1)}px;">${e(params.signatoryTitle)}</p>` : ''}
  </div>
  ${params.footer ? `<div style="margin-top:30px;padding-top:10px;border-top:1px solid #d1d5db;font-size:11px;color:#6b7280;position:relative;z-index:1;">${e(params.footer)}</div>` : ''}
</div>`.trim();
}
