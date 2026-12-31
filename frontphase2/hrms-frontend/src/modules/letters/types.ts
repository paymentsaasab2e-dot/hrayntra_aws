export type LetterTypeKey =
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
  | 'CUSTOM'

export const SYSTEM_LETTER_CODES = new Set([
  'LTR-OFFER',
  'LTR-APPOINTMENT',
  'LTR-CONFIRMATION',
  'LTR-INCREMENT',
  'LTR-EXPERIENCE',
  'LTR-RELIEVING',
  'LTR-WARNING',
  'LTR-AGREEMENT',
  'LTR-NDA',
  'LTR-EMP-INFO',
  'LTR-JOINING',
  'LTR-DECLARATION',
  'LTR-RESIGN-ACCEPT',
  'LTR-PROMOTION',
])

export interface LetterExtraField {
  key: string
  label: string
  type?: 'text' | 'date' | 'number' | 'textarea'
  required?: boolean
}

export type LetterHeaderStyle = 'classic' | 'centered' | 'banner' | 'minimal'
export type LetterFontFamily = 'serif' | 'sans' | 'modern' | 'mono'

export interface LetterDesignConfig {
  companyDisplayName?: string
  companyTagline?: string
  logoUrl?: string
  accentColor?: string
  fontFamily?: LetterFontFamily
  fontSize?: number
  headerStyle?: LetterHeaderStyle
  paddingPx?: number
  showRefBar?: boolean
  showBorder?: boolean
  watermarkText?: string
  signatureLine?: boolean
}

export interface LetterTemplateConfig {
  letterType: LetterTypeKey
  subject: string
  body: string
  bodyHtml?: string
  design?: LetterDesignConfig
  signatoryName?: string
  signatoryTitle?: string
  footer?: string
  extraFields?: LetterExtraField[]
}

export interface LetterTemplate {
  id: string
  name: string
  code: string
  description?: string | null
  isDefault: boolean
  isActive: boolean
  config: LetterTemplateConfig
}

export interface MergeFieldDef {
  key: string
  label: string
  group: string
  example?: string
}

export interface LetterCatalog {
  letterTypes: { key: LetterTypeKey; label: string }[]
  mergeFields: MergeFieldDef[]
}

export interface IssuedLetterSummary {
  id: string
  referenceNo: string
  letterType: string
  title: string
  subject: string
  employeeId?: string
  employeeName: string
  employeeCode?: string | null
  recipientEmail?: string | null
  status?: string
  issuedAt: string
  emailedAt?: string | null
}

export const EMAIL_STATUS_LABEL: Record<string, string> = {
  SENT: 'Emailed to employee',
  SKIPPED: 'Email not requested',
  DISABLED_BY_SETTINGS: 'Email is switched off in Settings → Notifications',
  NOT_CONFIGURED: 'Email service is not configured on the server',
  FAILED: 'Email failed to send',
  NO_EMAIL: 'Employee has no email address',
}
