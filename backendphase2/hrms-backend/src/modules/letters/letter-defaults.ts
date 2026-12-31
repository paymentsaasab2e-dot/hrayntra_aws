import { LetterTemplateConfig } from './letter-engine';

export type DefaultLetterTemplate = {
  code: string;
  name: string;
  description: string;
  isDefault: boolean;
  config: LetterTemplateConfig;
};

const FOOTER = 'This is a system-generated letter issued through HRMS Yantra.';

export const DEFAULT_LETTER_TEMPLATES: DefaultLetterTemplate[] = [
  {
    code: 'LTR-OFFER',
    name: 'Offer Letter',
    description: 'Standard offer of employment with monthly/annual gross salary and joining date.',
    isDefault: true,
    config: {
      letterType: 'OFFER',
      subject: 'Offer of Employment - {{employee.designation}}',
      body: `Dear {{employee.firstName}},

We are pleased to offer you the position of **{{employee.designation}}** in the **{{employee.department}}** department at {{company.name}}.

Your **Monthly Gross Salary** will be **{{compensation.monthlyGross}}** ({{compensation.monthlyGrossInWords}}), equivalent to an **Annual Gross Salary** of **{{compensation.annualGross}}**, subject to applicable statutory deductions and company payroll policy.

Your expected date of joining is **{{employee.joiningDate}}** at **{{employee.location}}**. Please report to {{employee.manager}} on your first day with originals of your identity, education and previous employment documents.

This offer is subject to satisfactory verification and submission of the required documents. A detailed appointment letter will be issued on joining.

We look forward to welcoming you to the team.`,
      signatoryName: 'HR Manager',
      signatoryTitle: 'Human Resources',
      footer: FOOTER,
      extraFields: [],
    },
  },
  {
    code: 'LTR-APPOINTMENT',
    name: 'Appointment Letter',
    description: 'Formal appointment letter issued on joining.',
    isDefault: true,
    config: {
      letterType: 'APPOINTMENT',
      subject: 'Letter of Appointment - {{employee.designation}}',
      body: `Dear {{employee.firstName}},

With reference to your application and subsequent discussions, we are pleased to appoint you as **{{employee.designation}}** in the **{{employee.department}}** department with effect from **{{employee.joiningDate}}**. Your Employee ID is **{{employee.code}}**.

# Compensation
Your monthly gross salary will be **{{compensation.monthlyGross}}** ({{compensation.monthlyGrossInWords}}), equivalent to an annual gross salary of **{{compensation.annualGross}}**. The detailed break-up is provided in the salary annexure shared separately.

# Probation
You will be on probation until **{{employee.confirmationDate}}**. Your services will be confirmed in writing on satisfactory completion of probation.

# Place of work
Your primary place of work will be **{{employee.location}}**. The company may transfer you to any other location as business needs require.

# General terms
You are required to abide by all company policies, the code of conduct, confidentiality and data protection obligations as amended from time to time.

Please sign and return a copy of this letter as your acceptance of these terms.`,
      signatoryName: 'HR Manager',
      signatoryTitle: 'Human Resources',
      footer: FOOTER,
      extraFields: [],
    },
  },
  {
    code: 'LTR-CONFIRMATION',
    name: 'Confirmation Letter',
    description: 'Confirms employment after successful probation.',
    isDefault: true,
    config: {
      letterType: 'CONFIRMATION',
      subject: 'Confirmation of Employment',
      body: `Dear {{employee.firstName}},

We are pleased to inform you that, based on the review of your performance during probation, your services as **{{employee.designation}}** ({{employee.code}}) are confirmed with effect from **{{extra.confirmationEffectiveDate}}**.

All other terms and conditions of your appointment remain unchanged.

Congratulations, and we wish you continued success with {{company.name}}.`,
      signatoryName: 'HR Manager',
      signatoryTitle: 'Human Resources',
      footer: FOOTER,
      extraFields: [{ key: 'confirmationEffectiveDate', label: 'Confirmation effective date', type: 'date', required: true }],
    },
  },
  {
    code: 'LTR-INCREMENT',
    name: 'Increment / Revision Letter',
    description: 'Salary revision with effective date and revised gross salary.',
    isDefault: true,
    config: {
      letterType: 'INCREMENT',
      subject: 'Revision of Compensation',
      body: `Dear {{employee.firstName}},

In recognition of your contribution and performance, we are pleased to revise your compensation with effect from **{{extra.effectiveDate}}**.

Your revised monthly gross salary will be **{{extra.newSalary}}** (previous monthly gross: {{compensation.monthlyGross}}). {{extra.remarks}}

All other terms of your employment remain unchanged. We appreciate your efforts and look forward to your continued contribution.`,
      signatoryName: 'HR Manager',
      signatoryTitle: 'Human Resources',
      footer: FOOTER,
      extraFields: [
        { key: 'effectiveDate', label: 'Effective date', type: 'date', required: true },
        { key: 'newSalary', label: 'New monthly gross salary (e.g. 750,000 XAF)', type: 'text', required: true },
        { key: 'remarks', label: 'Remarks (optional)', type: 'textarea' },
      ],
    },
  },
  {
    code: 'LTR-EXPERIENCE',
    name: 'Experience Letter',
    description: 'Certifies employment period and designation.',
    isDefault: true,
    config: {
      letterType: 'EXPERIENCE',
      subject: 'Experience Certificate',
      body: `TO WHOM IT MAY CONCERN

This is to certify that **{{employee.name}}** (Employee ID: {{employee.code}}) was employed with {{company.name}} as **{{employee.designation}}** in the **{{employee.department}}** department from **{{employee.joiningDate}}** to **{{separation.lastWorkingDate}}**.

During this period, we found the conduct and performance of {{employee.firstName}} to be satisfactory.

We wish {{employee.firstName}} all the very best in future endeavours.`,
      signatoryName: 'HR Manager',
      signatoryTitle: 'Human Resources',
      footer: FOOTER,
      extraFields: [],
    },
  },
  {
    code: 'LTR-RELIEVING',
    name: 'Relieving Letter',
    description: 'Confirms the employee has been relieved of duties.',
    isDefault: true,
    config: {
      letterType: 'RELIEVING',
      subject: 'Relieving Letter',
      body: `Dear {{employee.firstName}},

This is to confirm that your resignation has been accepted and you stand relieved from the services of {{company.name}} at the close of business hours on **{{separation.lastWorkingDate}}**.

We confirm that you have completed all exit formalities, handed over company assets and have no pending dues towards the company, subject to full and final settlement.

We thank you for your contributions and wish you success in your career.`,
      signatoryName: 'HR Manager',
      signatoryTitle: 'Human Resources',
      footer: FOOTER,
      extraFields: [],
    },
  },
  {
    code: 'LTR-WARNING',
    name: 'Warning / Show-cause Letter',
    description: 'Formal warning with incident details and expected response.',
    isDefault: false,
    config: {
      letterType: 'WARNING',
      subject: 'Show-cause Notice - {{extra.incidentSummary}}',
      body: `Dear {{employee.firstName}},

It has been brought to our notice that: {{extra.incidentDetails}}

This conduct is in violation of company policy. You are required to submit a written explanation to HR within **{{extra.responseDays}} working days** of receipt of this letter, failing which the company will proceed as per its disciplinary policy.

This letter does not prejudice the company's right to take further action.`,
      signatoryName: 'HR Manager',
      signatoryTitle: 'Human Resources',
      footer: FOOTER,
      extraFields: [
        { key: 'incidentSummary', label: 'Incident summary (short)', type: 'text', required: true },
        { key: 'incidentDetails', label: 'Incident details', type: 'textarea', required: true },
        { key: 'responseDays', label: 'Response due within (working days)', type: 'number', required: true },
      ],
    },
  },
  {
    code: 'LTR-AGREEMENT',
    name: 'Employment Agreement',
    description: 'Editable sample employment contract — not legally approved advice.',
    isDefault: true,
    config: {
      letterType: 'AGREEMENT',
      subject: 'Employment Agreement - {{employee.designation}}',
      body: `# 1. Parties & Role
This Employment Agreement is entered into between **{{company.name}}** ({{company.address}}) and **{{employee.name}}** (Employee ID: {{employee.code}}) effective **{{employee.joiningDate}}**.

The Employee is engaged in the role of **{{employee.designation}}** within the **{{employee.department}}** department, reporting to {{employee.manager}}, based at {{employee.location}}.

# 2. Compensation & Benefits
The Employee shall receive a monthly gross salary of **{{compensation.monthlyGross}}** (annual gross: **{{compensation.annualGross}}**), subject to applicable statutory deductions and company payroll policy.

# 3. Working Hours, Leave & Policies
The Employee agrees to follow assigned shift timings, attendance rules, leave policies, and the Employee Handbook issued by {{company.name}}.

# 4. Termination & Notice
Either party may terminate this Agreement in accordance with the applicable labour law and the notice period stated in company policy.

*(Editable sample template — have legal counsel review before official execution.)*`,
      signatoryName: 'HR Manager',
      signatoryTitle: 'Human Resources',
      footer: FOOTER,
      extraFields: [],
    },
  },
  {
    code: 'LTR-NDA',
    name: 'Non-Disclosure Agreement (NDA)',
    description: 'Editable sample confidentiality & IP protection agreement.',
    isDefault: true,
    config: {
      letterType: 'NDA',
      subject: 'Non-Disclosure & Confidentiality Agreement',
      body: `# Confidentiality Undertaking
I, **{{employee.name}}** (Employee ID: {{employee.code}}, Designation: {{employee.designation}}), acknowledge that during my employment with **{{company.name}}**, I may have access to confidential business, client, financial, technical, and employee information.

# Obligations
I agree to:
- Keep all confidential information strictly confidential during and after my employment.
- Use company data solely to perform my assigned duties.
- Return or delete all company files, credentials, and assets upon separation.

# Remedies
Any unauthorized disclosure may result in disciplinary action up to termination and applicable legal remedies.

*(Editable sample template — not legal advice.)*`,
      signatoryName: 'HR Manager',
      signatoryTitle: 'Human Resources',
      footer: FOOTER,
      extraFields: [],
    },
  },
  {
    code: 'LTR-EMP-INFO',
    name: 'Employee Information Form',
    description: 'Editable sample personal & emergency details intake form.',
    isDefault: false,
    config: {
      letterType: 'EMPLOYEE_INFO_FORM',
      subject: 'Employee Information Form - {{employee.code}}',
      body: `# Personal & Employment Record
- **Full Name:** {{employee.name}}
- **Employee ID:** {{employee.code}}
- **Date of Birth:** {{employee.dateOfBirth}}
- **Email:** {{employee.email}}
- **Phone:** {{employee.phone}}
- **Department:** {{employee.department}}
- **Designation:** {{employee.designation}}
- **Date of Joining:** {{employee.joiningDate}}
- **Work Location:** {{employee.location}}
- **Reporting Manager:** {{employee.manager}}

# Statutory & Banking Details (Verify & Attach Proof)
- **National ID / Tax ID:** {{extra.nationalId}}
- **Social Security / Pension No.:** {{extra.socialSecurityNo}}
- **Bank Name & Account / RIB:** {{extra.bankDetails}}
- **Emergency Contact:** {{extra.emergencyContact}}

*(Editable sample template — verify compliance fields for your country.)*`,
      signatoryName: 'HR Operations',
      signatoryTitle: 'Human Resources',
      footer: FOOTER,
      extraFields: [
        { key: 'nationalId', label: 'National ID / CNI / PAN / Aadhaar', type: 'text', required: false },
        { key: 'socialSecurityNo', label: 'CNPS / UAN / Social Security No.', type: 'text', required: false },
        { key: 'bankDetails', label: 'Bank Name & Account / RIB / IFSC', type: 'text', required: false },
        { key: 'emergencyContact', label: 'Emergency Contact (Name & Phone)', type: 'text', required: false },
      ],
    },
  },
  {
    code: 'LTR-JOINING',
    name: 'Joining Form',
    description: 'Editable sample Day-1 joining acknowledgement & checklist.',
    isDefault: false,
    config: {
      letterType: 'JOINING_FORM',
      subject: 'Joining Report - {{employee.name}} ({{employee.code}})',
      body: `To, Human Resources — **{{company.name}}**

I, **{{employee.name}}**, hereby report for duty on **{{employee.joiningDate}}** as **{{employee.designation}}** in the **{{employee.department}}** department at **{{employee.location}}**, reporting to **{{employee.manager}}**.

# Day-1 Checklist Confirmation
- Submitted identity, education, and bank documents for verification.
- Received workspace login credentials and shift schedule.
- Read and acknowledged the Company Handbook and core HR policies.

Employee Signature: _____________________    Date: {{letter.date}}

*(Editable sample template — not legal advice.)*`,
      signatoryName: 'HR Manager',
      signatoryTitle: 'Human Resources',
      footer: FOOTER,
      extraFields: [],
    },
  },
  {
    code: 'LTR-DECLARATION',
    name: 'Employee Declaration',
    description: 'Editable sample accuracy, conflict-of-interest & policy declaration.',
    isDefault: false,
    config: {
      letterType: 'DECLARATION',
      subject: 'Employee Declaration - {{employee.name}}',
      body: `I, **{{employee.name}}** (Employee ID: {{employee.code}}, {{employee.designation}} at **{{company.name}}**), solemnly declare that:

1. All personal, educational, employment, and statutory information submitted to the company is true and complete.
2. I have no undisclosed conflict of interest affecting my duties in the **{{employee.department}}** department.
3. I understand that any misrepresentation may lead to disciplinary action or termination as permitted by law.

Signed: _____________________    Date: {{letter.date}}

*(Editable sample template — not legal advice.)*`,
      signatoryName: 'HR Manager',
      signatoryTitle: 'Human Resources',
      footer: FOOTER,
      extraFields: [],
    },
  },
  {
    code: 'LTR-RESIGN-ACCEPT',
    name: 'Resignation Acceptance Letter',
    description: 'Editable sample formal acceptance of employee resignation.',
    isDefault: false,
    config: {
      letterType: 'RESIGNATION_ACCEPTANCE',
      subject: 'Acceptance of Resignation - {{employee.name}}',
      body: `Dear {{employee.firstName}},

This is to acknowledge and accept your resignation from the position of **{{employee.designation}}** in the **{{employee.department}}** department at **{{company.name}}**.

Based on the applicable notice period and exit approval, your last working day will be **{{separation.lastWorkingDate}}**.

Please complete handover, document submission, and return of all assigned company assets prior to your last working day so your Full & Final Settlement and relieving/experience letters can be processed smoothly.

We thank you for your contributions and wish you success ahead.

*(Editable sample template — not legal advice.)*`,
      signatoryName: 'HR Manager',
      signatoryTitle: 'Human Resources',
      footer: FOOTER,
      extraFields: [],
    },
  },
  {
    code: 'LTR-PROMOTION',
    name: 'Promotion Letter',
    description: 'Editable sample role promotion & revised compensation letter.',
    isDefault: false,
    config: {
      letterType: 'PROMOTION',
      subject: 'Promotion to {{extra.newDesignation}}',
      body: `Dear {{employee.firstName}},

Congratulations! We are pleased to inform you that in recognition of your performance and contributions at **{{company.name}}**, you are promoted from **{{employee.designation}}** to **{{extra.newDesignation}}**, effective **{{extra.effectiveDate}}**.

Your revised monthly gross salary will be **{{extra.revisedSalary}}** (current baseline: {{compensation.monthlyGross}}). All other terms and conditions of your employment remain unchanged unless amended in writing.

We look forward to your continued leadership in the **{{employee.department}}** department.

*(Editable sample template — not legal advice.)*`,
      signatoryName: 'HR Manager',
      signatoryTitle: 'Human Resources',
      footer: FOOTER,
      extraFields: [
        { key: 'newDesignation', label: 'New Designation', type: 'text', required: true },
        { key: 'effectiveDate', label: 'Effective Date', type: 'date', required: true },
        { key: 'revisedSalary', label: 'Revised Monthly Gross Salary', type: 'text', required: false },
      ],
    },
  },
];
