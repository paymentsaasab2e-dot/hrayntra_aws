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
  { key: 'compensation.annualCtc', label: 'Annual CTC', group: 'Compensation', example: 'XAF 7,800,000' },
  { key: 'compensation.monthlyCtc', label: 'Monthly CTC / Gross', group: 'Compensation', example: 'XAF 650,000' },
  { key: 'compensation.annualCtcInWords', label: 'Annual CTC in words', group: 'Compensation', example: 'Rupees Eight Lakh Only' },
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

export type LetterTemplateConfig = {
  letterType: LetterType;
  subject: string;
  body: string;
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

/** Plain text body → safe HTML (paragraphs, line breaks, **bold**, "# Heading"). */
export function bodyTextToHtml(text: string): string {
  const escaped = escapeHtml(text).replace(/\r\n/g, '\n');
  const blocks = escaped.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  return blocks
    .map((block) => {
      if (block.startsWith('# ')) {
        return `<h3 style="margin:18px 0 6px;font-size:15px;">${block.slice(2)}</h3>`;
      }
      const withBold = block.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br/>');
      return `<p style="margin:0 0 12px;line-height:1.65;">${withBold}</p>`;
    })
    .join('\n');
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
}): string {
  const e = escapeHtml;
  return `
<div style="font-family: Georgia, 'Times New Roman', serif; max-width: 720px; margin: 0 auto; padding: 36px 40px; color: #111827; font-size: 14px;">
  <div style="border-bottom: 2px solid #0f3d4c; padding-bottom: 10px; margin-bottom: 22px;">
    <div style="font-size: 20px; font-weight: bold; color: #0f3d4c;">${e(params.companyName)}</div>
  </div>
  <table style="width:100%; margin-bottom: 18px;"><tr>
    <td style="vertical-align: top;"><strong>Ref:</strong> ${e(params.referenceNo)}</td>
    <td style="vertical-align: top; text-align: right;"><strong>Date:</strong> ${e(params.letterDate)}</td>
  </tr></table>
  <p style="margin:0 0 4px;">To,</p>
  <p style="margin:0 0 18px;"><strong>${e(params.employeeName)}</strong>${params.employeeAddressLine ? '<br/>' + e(params.employeeAddressLine) : ''}</p>
  <p style="margin:0 0 16px;"><strong>Subject: ${e(params.subject)}</strong></p>
  ${params.bodyHtml}
  <div style="margin-top: 36px;">
    <p style="margin:0 0 40px;">For <strong>${e(params.companyName)}</strong></p>
    <p style="margin:0;"><strong>${e(params.signatoryName || 'Authorised Signatory')}</strong></p>
    ${params.signatoryTitle ? `<p style="margin:0;">${e(params.signatoryTitle)}</p>` : ''}
  </div>
  ${params.footer ? `<div style="margin-top: 28px; padding-top: 10px; border-top: 1px solid #d1d5db; font-size: 11px; color: #6b7280;">${e(params.footer)}</div>` : ''}
</div>`.trim();
}
