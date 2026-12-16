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
    description: 'Standard offer of employment with CTC and joining date.',
    isDefault: true,
    config: {
      letterType: 'OFFER',
      subject: 'Offer of Employment - {{employee.designation}}',
      body: `Dear {{employee.firstName}},

We are pleased to offer you the position of **{{employee.designation}}** in the **{{employee.department}}** department at {{company.name}}.

Your annual Cost to Company (CTC) will be **{{compensation.annualCtc}}** ({{compensation.annualCtcInWords}}), subject to statutory deductions and the company's compensation policy.

Your expected date of joining is **{{employee.joiningDate}}**. Please report to {{employee.manager}} on your first day with originals of your identity, education and previous employment documents.

This offer is subject to satisfactory background verification and submission of the required documents. A detailed appointment letter will be issued on joining.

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
Your annual CTC will be **{{compensation.annualCtc}}** ({{compensation.annualCtcInWords}}). The detailed break-up is provided in the salary annexure shared separately.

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
    description: 'Salary revision with effective date and new CTC.',
    isDefault: true,
    config: {
      letterType: 'INCREMENT',
      subject: 'Revision of Compensation',
      body: `Dear {{employee.firstName}},

In recognition of your contribution and performance, we are pleased to revise your compensation with effect from **{{extra.effectiveDate}}**.

Your revised annual CTC will be **{{extra.newCtc}}**. {{extra.remarks}}

All other terms of your employment remain unchanged. We appreciate your efforts and look forward to your continued contribution.`,
      signatoryName: 'HR Manager',
      signatoryTitle: 'Human Resources',
      footer: FOOTER,
      extraFields: [
        { key: 'effectiveDate', label: 'Effective date', type: 'date', required: true },
        { key: 'newCtc', label: 'New annual CTC (e.g. ₹ 9,60,000)', type: 'text', required: true },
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
];
