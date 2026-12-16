/**
 * International payroll country packs.
 * Common workflows (run, hold, lock, audit, claims, loans, OT, F&F shell) stay the same.
 * Only documents, currency, statutory parameters, and feature flags change per country.
 */

export type PayrollCountryCode = 'IN' | 'AE' | 'US' | 'SG';

export type PackFeature =
  | 'incomeTax'
  | 'professionalTax'
  | 'lwf'
  | 'statutoryBonus'
  | 'pf'
  | 'esic'
  | 'socialSecurity'
  | 'endOfService'
  | 'cpf'
  | 'bankFile'
  | 'yearEndForms'
  | 'gratuity'
  | 'lop'
  | 'otPay';

export interface PackDocumentDef {
  code: string;
  label: string;
  /** BLOCKER | WARN for pre-run checklist */
  severity: 'BLOCKER' | 'WARN';
  /** Maps to EmployeePayrollProfile field or taxIds key */
  profileField?: string;
  hint?: string;
}

export interface CountryPack {
  code: PayrollCountryCode;
  name: string;
  currency: string;
  currencySymbol: string;
  payFrequency: 'MONTHLY' | 'BIWEEKLY' | 'SEMI_MONTHLY';
  /** CTC / salary structure hint (matches default-profiles) */
  structureHint: string;
  features: Record<PackFeature, 'SUPPORTED' | 'ADAPTED' | 'N/A'>;
  documents: PackDocumentDef[];
  /** Bank file formats available for exports */
  bankFormats: string[];
  /** Human-readable statutory notes */
  statutoryNotes: string[];
  /** Parameter defaults used by the common payroll engine */
  params: {
    basicPercentOfGross: number;
    workingDaysPerMonth: number;
    otMultiplierDefault: number;
    /** Income tax style: IN_TDS | NONE | US_WITHHOLDING | SG_IRAS */
    taxEngine: 'IN_TDS' | 'NONE' | 'US_WITHHOLDING' | 'SG_IRAS';
    /** Social / pension style */
    socialEngine: 'IN_PF_ESIC' | 'AE_GPSSA' | 'US_FICA' | 'SG_CPF' | 'NONE';
    /** Exit benefit style */
    exitEngine: 'IN_GRATUITY' | 'AE_EOS' | 'US_NONE' | 'SG_NONE';
    defaultTaxRegime?: string;
    localLevyLabel?: string;
  };
}

export const COUNTRY_PACKS: Record<PayrollCountryCode, CountryPack> = {
  IN: {
    code: 'IN',
    name: 'India',
    currency: 'INR',
    currencySymbol: '₹',
    payFrequency: 'MONTHLY',
    structureHint: 'CTC with Basic / HRA / Special + PF / ESI / TDS',
    features: {
      incomeTax: 'SUPPORTED',
      professionalTax: 'SUPPORTED',
      lwf: 'SUPPORTED',
      statutoryBonus: 'SUPPORTED',
      pf: 'SUPPORTED',
      esic: 'SUPPORTED',
      socialSecurity: 'SUPPORTED',
      endOfService: 'N/A',
      cpf: 'N/A',
      bankFile: 'SUPPORTED',
      yearEndForms: 'SUPPORTED',
      gratuity: 'SUPPORTED',
      lop: 'SUPPORTED',
      otPay: 'SUPPORTED',
    },
    documents: [
      { code: 'PAN', label: 'PAN', severity: 'BLOCKER', profileField: 'pan', hint: 'Mandatory for TDS' },
      { code: 'UAN', label: 'UAN (PF)', severity: 'WARN', profileField: 'uan' },
      { code: 'ESIC', label: 'ESIC IP number', severity: 'WARN', profileField: 'esicNumber' },
      { code: 'BANK', label: 'Bank account + IFSC', severity: 'BLOCKER', profileField: 'bankAccount' },
      { code: 'AADHAAR', label: 'Aadhaar (optional KYC)', severity: 'WARN', profileField: 'taxIds.aadhaar' },
    ],
    bankFormats: ['HDFC', 'ICICI', 'SBI', 'AXIS'],
    statutoryNotes: [
      'TDS OLD vs NEW regime',
      'State Professional Tax + LWF',
      'PF ECR + ESIC monthly return',
      'Form 16 / 24Q / 12BA',
      'Gratuity after 5 years (15/26)',
    ],
    params: {
      basicPercentOfGross: 0.4,
      workingDaysPerMonth: 26,
      otMultiplierDefault: 2,
      taxEngine: 'IN_TDS',
      socialEngine: 'IN_PF_ESIC',
      exitEngine: 'IN_GRATUITY',
      defaultTaxRegime: 'NEW',
      localLevyLabel: 'Professional Tax',
    },
  },
  AE: {
    code: 'AE',
    name: 'United Arab Emirates',
    currency: 'AED',
    currencySymbol: 'AED',
    payFrequency: 'MONTHLY',
    structureHint: 'Basic + Housing + Transport; GPSSA where applicable; no personal income tax',
    features: {
      incomeTax: 'N/A',
      professionalTax: 'N/A',
      lwf: 'N/A',
      statutoryBonus: 'N/A',
      pf: 'N/A',
      esic: 'N/A',
      socialSecurity: 'ADAPTED',
      endOfService: 'SUPPORTED',
      cpf: 'N/A',
      bankFile: 'SUPPORTED',
      yearEndForms: 'ADAPTED',
      gratuity: 'ADAPTED',
      lop: 'SUPPORTED',
      otPay: 'SUPPORTED',
    },
    documents: [
      { code: 'EMIRATES_ID', label: 'Emirates ID', severity: 'BLOCKER', profileField: 'taxIds.emiratesId' },
      { code: 'PASSPORT', label: 'Passport number', severity: 'WARN', profileField: 'taxIds.passport' },
      { code: 'LABOUR_CARD', label: 'Labour / MoHRE card', severity: 'WARN', profileField: 'taxIds.labourCard' },
      { code: 'IBAN', label: 'IBAN', severity: 'BLOCKER', profileField: 'bankAccount' },
      { code: 'BANK', label: 'Bank name', severity: 'WARN', profileField: 'bankName' },
    ],
    bankFormats: ['UAE_ACH', 'ENBD', 'FAB'],
    statutoryNotes: [
      'No personal income tax withholding',
      'GPSSA for eligible nationals (demo %)',
      'End-of-service gratuity (EOS) on exit — not Indian Bonus Act',
      'Wage Protection System (WPS) style bank file',
    ],
    params: {
      basicPercentOfGross: 0.6,
      workingDaysPerMonth: 30,
      otMultiplierDefault: 1.5,
      taxEngine: 'NONE',
      socialEngine: 'AE_GPSSA',
      exitEngine: 'AE_EOS',
      localLevyLabel: undefined,
    },
  },
  US: {
    code: 'US',
    name: 'United States',
    currency: 'USD',
    currencySymbol: '$',
    payFrequency: 'BIWEEKLY',
    structureHint: 'Base + variable; federal/state withholding + FICA',
    features: {
      incomeTax: 'ADAPTED',
      professionalTax: 'N/A',
      lwf: 'N/A',
      statutoryBonus: 'N/A',
      pf: 'N/A',
      esic: 'N/A',
      socialSecurity: 'ADAPTED',
      endOfService: 'N/A',
      cpf: 'N/A',
      bankFile: 'SUPPORTED',
      yearEndForms: 'ADAPTED',
      gratuity: 'N/A',
      lop: 'ADAPTED',
      otPay: 'SUPPORTED',
    },
    documents: [
      { code: 'SSN', label: 'Social Security Number', severity: 'BLOCKER', profileField: 'taxIds.ssn' },
      { code: 'W4', label: 'Form W-4 on file', severity: 'BLOCKER', profileField: 'taxIds.w4OnFile' },
      { code: 'BANK', label: 'Account + routing number', severity: 'BLOCKER', profileField: 'bankAccount' },
      { code: 'ROUTING', label: 'ABA routing', severity: 'BLOCKER', profileField: 'ifsc' },
    ],
    bankFormats: ['ACH_NACHA', 'WELLS', 'CHASE'],
    statutoryNotes: [
      'Federal + state withholding (demo %)',
      'FICA Social Security + Medicare',
      'W-2 / 941 style year-end extracts',
      'No statutory gratuity — F&F uses accrued PTO only',
    ],
    params: {
      basicPercentOfGross: 0.85,
      workingDaysPerMonth: 21.67,
      otMultiplierDefault: 1.5,
      taxEngine: 'US_WITHHOLDING',
      socialEngine: 'US_FICA',
      exitEngine: 'US_NONE',
      defaultTaxRegime: 'SINGLE',
      localLevyLabel: 'State tax',
    },
  },
  SG: {
    code: 'SG',
    name: 'Singapore',
    currency: 'SGD',
    currencySymbol: 'S$',
    payFrequency: 'MONTHLY',
    structureHint: 'Basic + allowances; CPF employee/employer',
    features: {
      incomeTax: 'ADAPTED',
      professionalTax: 'N/A',
      lwf: 'N/A',
      statutoryBonus: 'N/A',
      pf: 'N/A',
      esic: 'N/A',
      socialSecurity: 'ADAPTED',
      endOfService: 'N/A',
      cpf: 'SUPPORTED',
      bankFile: 'SUPPORTED',
      yearEndForms: 'ADAPTED',
      gratuity: 'N/A',
      lop: 'SUPPORTED',
      otPay: 'SUPPORTED',
    },
    documents: [
      { code: 'NRIC', label: 'NRIC / FIN', severity: 'BLOCKER', profileField: 'taxIds.nric' },
      { code: 'CPF', label: 'CPF account type', severity: 'WARN', profileField: 'taxIds.cpfType' },
      { code: 'BANK', label: 'Bank account', severity: 'BLOCKER', profileField: 'bankAccount' },
    ],
    bankFormats: ['GIRO', 'FAST', 'PAYNOW'],
    statutoryNotes: [
      'CPF employee/employer contributions (demo rates)',
      'IRAS tax residency withholding stub',
      'IR8A-style year-end extract',
    ],
    params: {
      basicPercentOfGross: 0.7,
      workingDaysPerMonth: 22,
      otMultiplierDefault: 1.5,
      taxEngine: 'SG_IRAS',
      socialEngine: 'SG_CPF',
      exitEngine: 'SG_NONE',
      localLevyLabel: undefined,
    },
  },
};

export function listCountryPacks(): CountryPack[] {
  return Object.values(COUNTRY_PACKS);
}

export function getCountryPack(code?: string | null): CountryPack {
  const c = String(code || 'IN').toUpperCase();
  if (c === 'IN' || c === 'INDIA') return COUNTRY_PACKS.IN;
  if (c === 'AE' || c === 'UAE' || c === 'UNITED ARAB EMIRATES') return COUNTRY_PACKS.AE;
  if (c === 'US' || c === 'USA' || c === 'UNITED STATES') return COUNTRY_PACKS.US;
  if (c === 'SG' || c === 'SINGAPORE') return COUNTRY_PACKS.SG;
  return COUNTRY_PACKS.IN;
}

export function normalizeCountryCode(code?: string | null): PayrollCountryCode {
  return getCountryPack(code).code;
}

/** Resolve a document value from profile + taxIds */
export function readProfileDocValue(
  profile: {
    pan?: string | null;
    uan?: string | null;
    esicNumber?: string | null;
    bankAccount?: string | null;
    ifsc?: string | null;
    bankName?: string | null;
    taxIds?: any;
  } | null | undefined,
  field?: string
): string | null {
  if (!profile || !field) return null;
  if (field === 'pan') return profile.pan || null;
  if (field === 'uan') return profile.uan || null;
  if (field === 'esicNumber') return profile.esicNumber || null;
  if (field === 'bankAccount') return profile.bankAccount || null;
  if (field === 'ifsc') return profile.ifsc || null;
  if (field === 'bankName') return profile.bankName || null;
  if (field.startsWith('taxIds.')) {
    const key = field.slice('taxIds.'.length);
    const taxIds = (profile.taxIds || {}) as Record<string, any>;
    const v = taxIds[key];
    if (v === true) return 'YES';
    if (v === false || v == null || v === '') return null;
    return String(v);
  }
  return null;
}
