import { SalaryComponentRule } from './salary-calculator';

export interface DefaultProfileSeed {
  name: string;
  country: string;
  region?: string;
  city?: string;
  locality?: string;
  currencyCode: string;
  anchorType: 'ANNUAL_CTC' | 'MONTHLY_CTC' | 'MONTHLY_GROSS';
  isDefault?: boolean;
  components: SalaryComponentRule[];
}

export const DEFAULT_COMPLIANCE_PROFILES: DefaultProfileSeed[] = [
  {
    name: 'India — Standard CTC',
    country: 'India',
    currencyCode: 'INR',
    anchorType: 'ANNUAL_CTC',
    isDefault: true,
    components: [
      { code: 'BASIC', name: 'Basic Salary', section: 'EARNING', calcType: 'PERCENT_OF_ANCHOR', value: 40, baseRef: 'ANCHOR', order: 1 },
      { code: 'HRA', name: 'House Rent Allowance', section: 'EARNING', calcType: 'PERCENT_OF_COMPONENT', value: 40, baseRef: 'BASIC', order: 2 },
      { code: 'CONVEYANCE', name: 'Conveyance', section: 'EARNING', calcType: 'FIXED', value: 1600, order: 3 },
      { code: 'SPECIAL', name: 'Special Allowance', section: 'EARNING', calcType: 'BALANCE_OF_GROSS', value: 0, order: 4 },
      { code: 'PF_EE', name: 'Employee PF', section: 'DEDUCTION', calcType: 'PERCENT_OF_COMPONENT', value: 12, baseRef: 'BASIC', cap: 1800, order: 5 },
      { code: 'PF_ER', name: 'Employer PF', section: 'EMPLOYER_CONTRIBUTION', calcType: 'PERCENT_OF_COMPONENT', value: 12, baseRef: 'BASIC', cap: 1800, order: 6 },
      { code: 'ESI_EE', name: 'Employee ESI', section: 'DEDUCTION', calcType: 'PERCENT_OF_GROSS', value: 0.75, order: 7 },
      { code: 'ESI_ER', name: 'Employer ESI', section: 'EMPLOYER_CONTRIBUTION', calcType: 'PERCENT_OF_GROSS', value: 3.25, order: 8 },
      { code: 'TDS', name: 'TDS (estimated)', section: 'DEDUCTION', calcType: 'PERCENT_OF_GROSS', value: 10, order: 9 },
    ],
  },
  {
    name: 'UAE — Standard Package',
    country: 'UAE',
    currencyCode: 'AED',
    anchorType: 'ANNUAL_CTC',
    isDefault: true,
    components: [
      { code: 'BASIC', name: 'Basic Salary', section: 'EARNING', calcType: 'PERCENT_OF_ANCHOR', value: 60, baseRef: 'ANCHOR', order: 1 },
      { code: 'HOUSING', name: 'Housing Allowance', section: 'EARNING', calcType: 'PERCENT_OF_COMPONENT', value: 25, baseRef: 'BASIC', order: 2 },
      { code: 'TRANSPORT', name: 'Transport Allowance', section: 'EARNING', calcType: 'FIXED', value: 500, order: 3 },
      { code: 'SPECIAL', name: 'Other Allowance', section: 'EARNING', calcType: 'BALANCE_OF_GROSS', value: 0, order: 4 },
      { code: 'GPSSA_EE', name: 'GPSSA Employee', section: 'DEDUCTION', calcType: 'PERCENT_OF_COMPONENT', value: 5, baseRef: 'BASIC', order: 5 },
      { code: 'GPSSA_ER', name: 'GPSSA Employer', section: 'EMPLOYER_CONTRIBUTION', calcType: 'PERCENT_OF_COMPONENT', value: 12.5, baseRef: 'BASIC', order: 6 },
    ],
  },
  {
    name: 'USA — Standard Package',
    country: 'USA',
    currencyCode: 'USD',
    anchorType: 'ANNUAL_CTC',
    isDefault: true,
    components: [
      { code: 'BASE', name: 'Base Salary', section: 'EARNING', calcType: 'PERCENT_OF_ANCHOR', value: 85, baseRef: 'ANCHOR', order: 1 },
      { code: 'BONUS', name: 'Variable Pay', section: 'EARNING', calcType: 'PERCENT_OF_ANCHOR', value: 15, baseRef: 'ANCHOR', order: 2 },
      { code: 'FED_TAX', name: 'Federal Tax (est.)', section: 'DEDUCTION', calcType: 'PERCENT_OF_GROSS', value: 12, order: 3 },
      { code: 'STATE_TAX', name: 'State Tax (est.)', section: 'DEDUCTION', calcType: 'PERCENT_OF_GROSS', value: 5, order: 4 },
      { code: '401K_EE', name: '401(k) Employee', section: 'DEDUCTION', calcType: 'PERCENT_OF_GROSS', value: 6, order: 5 },
      { code: '401K_ER', name: '401(k) Employer Match', section: 'EMPLOYER_CONTRIBUTION', calcType: 'PERCENT_OF_GROSS', value: 3, order: 6 },
    ],
  },
  {
    name: 'Singapore — Standard Package',
    country: 'Singapore',
    currencyCode: 'SGD',
    anchorType: 'ANNUAL_CTC',
    isDefault: true,
    components: [
      { code: 'BASIC', name: 'Basic Salary', section: 'EARNING', calcType: 'PERCENT_OF_ANCHOR', value: 70, baseRef: 'ANCHOR', order: 1 },
      { code: 'ALLOWANCE', name: 'Fixed Allowance', section: 'EARNING', calcType: 'PERCENT_OF_ANCHOR', value: 20, baseRef: 'ANCHOR', order: 2 },
      { code: 'VARIABLE', name: 'Variable / AWS', section: 'EARNING', calcType: 'PERCENT_OF_ANCHOR', value: 10, baseRef: 'ANCHOR', order: 3 },
      { code: 'CPF_EE', name: 'CPF Employee', section: 'DEDUCTION', calcType: 'PERCENT_OF_GROSS', value: 20, order: 4 },
      { code: 'CPF_ER', name: 'CPF Employer', section: 'EMPLOYER_CONTRIBUTION', calcType: 'PERCENT_OF_GROSS', value: 17, order: 5 },
    ],
  },
  {
    name: 'Cameroon — Standard Monthly',
    country: 'Cameroon',
    currencyCode: 'XAF',
    anchorType: 'MONTHLY_GROSS',
    isDefault: true,
    components: [
      { code: 'BASE', name: 'Basic Salary (Salaire de base)', section: 'EARNING', calcType: 'PERCENT_OF_ANCHOR', value: 70, baseRef: 'ANCHOR', order: 1 },
      { code: 'ADDITIONAL', name: 'Additional Salary (Sursalaire)', section: 'EARNING', calcType: 'PERCENT_OF_ANCHOR', value: 10, baseRef: 'ANCHOR', order: 2 },
      { code: 'TRANSPORT', name: 'Transport Allowance (Indemnité de transport)', section: 'EARNING', calcType: 'BALANCE_OF_GROSS', value: 0, order: 3 },
      { code: 'CM_PVID_EE', name: 'CNPS Pension (Employee)', section: 'DEDUCTION', calcType: 'PERCENT_OF_GROSS', value: 4.2, cap: 31500, order: 4 },
      { code: 'CM_IRPP', name: 'Income Tax (IRPP — engine slabs)', section: 'DEDUCTION', calcType: 'FIXED', value: 0, order: 5 },
      { code: 'CM_CAC', name: 'Council Surcharge (CAC 10% of IRPP)', section: 'DEDUCTION', calcType: 'PERCENT_OF_COMPONENT', value: 10, baseRef: 'CM_IRPP', order: 6 },
      { code: 'CM_CFC_EE', name: 'Crédit Foncier (Employee)', section: 'DEDUCTION', calcType: 'PERCENT_OF_GROSS', value: 1, order: 7 },
      { code: 'CM_RAV', name: 'Audiovisual Fee (RAV — engine bands)', section: 'DEDUCTION', calcType: 'FIXED', value: 0, order: 8 },
      { code: 'CM_TDL', name: 'Local Development Tax (TDL — engine bands)', section: 'DEDUCTION', calcType: 'FIXED', value: 0, order: 9 },
      { code: 'CM_PVID_ER', name: 'CNPS Pension (Employer)', section: 'EMPLOYER_CONTRIBUTION', calcType: 'PERCENT_OF_GROSS', value: 4.2, cap: 31500, order: 10 },
      { code: 'CM_PF', name: 'CNPS Family Benefits (Employer)', section: 'EMPLOYER_CONTRIBUTION', calcType: 'PERCENT_OF_GROSS', value: 7, cap: 52500, order: 11 },
      { code: 'CM_AT', name: 'CNPS Work Accident Risk A (Employer)', section: 'EMPLOYER_CONTRIBUTION', calcType: 'PERCENT_OF_GROSS', value: 1.75, order: 12 },
      { code: 'CM_CFC_ER', name: 'Crédit Foncier (Employer)', section: 'EMPLOYER_CONTRIBUTION', calcType: 'PERCENT_OF_GROSS', value: 1.5, order: 13 },
      { code: 'CM_FNE', name: 'National Employment Fund (FNE)', section: 'EMPLOYER_CONTRIBUTION', calcType: 'PERCENT_OF_GROSS', value: 1, order: 14 },
    ],
  },
  {
    name: 'Chad — Standard Monthly',
    country: 'Chad',
    currencyCode: 'XAF',
    anchorType: 'MONTHLY_GROSS',
    isDefault: true,
    components: [
      { code: 'BASE', name: 'Basic Salary (Salaire de base)', section: 'EARNING', calcType: 'PERCENT_OF_ANCHOR', value: 85, baseRef: 'ANCHOR', order: 1 },
      { code: 'TRANSPORT', name: 'Transport Allowance (Indemnité de transport)', section: 'EARNING', calcType: 'BALANCE_OF_GROSS', value: 0, order: 2 },
      { code: 'TD_CNPS_EE', name: 'CNPS Pension (Employee)', section: 'DEDUCTION', calcType: 'PERCENT_OF_GROSS', value: 3.5, cap: 17500, order: 3 },
      { code: 'TD_FIR', name: 'Fixed Levy (40/mo)', section: 'DEDUCTION', calcType: 'FIXED', value: 40, order: 4 },
      { code: 'TD_IRPP', name: 'Income Tax (IRPP — engine slabs)', section: 'DEDUCTION', calcType: 'FIXED', value: 0, order: 5 },
      { code: 'TD_CNPS_PEN', name: 'CNPS Pension (Employer)', section: 'EMPLOYER_CONTRIBUTION', calcType: 'PERCENT_OF_GROSS', value: 5, cap: 25000, order: 6 },
      { code: 'TD_CNPS_PF', name: 'CNPS Family Benefits (Employer)', section: 'EMPLOYER_CONTRIBUTION', calcType: 'PERCENT_OF_GROSS', value: 7.5, cap: 37500, order: 7 },
      { code: 'TD_CNPS_AT', name: 'CNPS Work Accident (Employer)', section: 'EMPLOYER_CONTRIBUTION', calcType: 'PERCENT_OF_GROSS', value: 4, cap: 20000, order: 8 },
      { code: 'TD_TA', name: 'Apprenticeship Tax (Employer)', section: 'EMPLOYER_CONTRIBUTION', calcType: 'PERCENT_OF_GROSS', value: 1.2, order: 9 },
    ],
  },
];
