export type TutorialRole = 'Superadmin' | 'HR' | 'Manager' | 'Employee'
export type TutorialLang = 'en' | 'fr'

export type TutorialTrackId =
  | 'full-workflow'
  | 'company-setup'
  | 'employee-management'
  | 'salary-payroll'
  | 'attendance-leave'
  | 'documents-templates'
  | 'tasks-field'
  | 'performance-growth'
  | 'approvals-policies'
  | 'employee-exit'
  | 'reports-admin'

export interface TutorialTrack {
  id: TutorialTrackId
  label: string
  labelFr: string
  description: string
  roles: TutorialRole[]
}

export interface TutorialWorkflowStep {
  id: string
  order: number
  track: TutorialTrackId
  route: string
  secondaryRoute?: string
  title: string
  titleFr: string
  summary: string
  summaryFr: string
  actionLabel: string
  actionLabelFr: string
  roles: TutorialRole[]
  tourSelector?: string
  instructions: string[]
  instructionsFr?: string[]
  fields?: string[]
  prerequisite?: string
  verifyHint: string
  /** Sub-step walkthrough displayed when user inspects onboarding or salary guides. */
  countryNotes?: Record<string, string[]>
}

export const TUTORIAL_TRACKS: TutorialTrack[] = [
  { id: 'full-workflow', label: 'Complete HRMS Workflow', labelFr: 'Flux RH complet', description: 'All 23 steps from company setup to exit', roles: ['Superadmin', 'HR', 'Manager', 'Employee'] },
  { id: 'company-setup', label: 'Company Setup', labelFr: 'Configuration société', description: 'Settings, org structure, geofencing, holidays & shifts', roles: ['Superadmin', 'HR'] },
  { id: 'employee-management', label: 'Employee Management', labelFr: 'Gestion des employés', description: 'Preboarding, onboarding, creation & logins', roles: ['Superadmin', 'HR', 'Manager'] },
  { id: 'salary-payroll', label: 'Salary & Payroll', labelFr: 'Salaires et paie', description: 'Country packs, salary structures, runs & payslips', roles: ['Superadmin', 'HR', 'Manager'] },
  { id: 'attendance-leave', label: 'Attendance & Leave', labelFr: 'Présences et congés', description: 'Clock-in, roster, calendar & leave balances', roles: ['Superadmin', 'HR', 'Manager', 'Employee'] },
  { id: 'documents-templates', label: 'Documents & Templates', labelFr: 'Documents et modèles', description: 'Uploads, KYC checklist & 14 HR letter templates', roles: ['Superadmin', 'HR', 'Manager', 'Employee'] },
  { id: 'tasks-field', label: 'Tasks, Timesheets & Field', labelFr: 'Tâches et terrain', description: 'Tasks, timesheets & field tracking visits', roles: ['Superadmin', 'HR', 'Manager', 'Employee'] },
  { id: 'performance-growth', label: 'Performance & Talent', labelFr: 'Performance et talents', description: 'Reviews, goals, 1:1s, 9-Box & comp planning', roles: ['Superadmin', 'HR', 'Manager', 'Employee'] },
  { id: 'approvals-policies', label: 'Approvals & Policies', labelFr: 'Approbations et politiques', description: 'Org-chain sign-off, POSH training & compliance', roles: ['Superadmin', 'HR', 'Manager', 'Employee'] },
  { id: 'employee-exit', label: 'Employee Exit & F&F', labelFr: 'Départ et solde final', description: 'Resignation, clearance, assets & final settlement', roles: ['Superadmin', 'HR', 'Manager', 'Employee'] },
  { id: 'reports-admin', label: 'Reports & Admin', labelFr: 'Rapports et admin', description: 'Analytics dashboard & HRMS user access', roles: ['Superadmin', 'HR', 'Manager'] },
]

export const HRMS_WORKFLOW_STEPS: TutorialWorkflowStep[] = [
  {
    id: 'company-setup',
    order: 1,
    track: 'company-setup',
    route: '/settings',
    secondaryRoute: '/master-data',
    title: 'Company Setup & Country Defaults',
    titleFr: 'Configuration société et pays',
    summary: 'Set company profile, primary currency, timezone, and working week.',
    summaryFr: 'Définissez le profil, la devise, le fuseau horaire et la semaine de travail.',
    actionLabel: 'Open Settings',
    actionLabelFr: 'Ouvrir Paramètres',
    roles: ['Superadmin', 'HR'],
    instructions: [
      'Open Settings (/settings) and confirm your Company Name, Country, Currency (e.g. XAF or INR), and Timezone (e.g. Africa/Douala).',
      'Configure your standard working week pattern (e.g. Mon–Fri).',
      'Optionally review Departments, Designations, Grades, and Cost Centres in Master Data (/master-data).',
    ],
    verifyHint: 'Verified automatically once company settings, country pack, or timezone rules are saved.',
  },
  {
    id: 'org-structure',
    order: 2,
    track: 'company-setup',
    route: '/org-structure',
    secondaryRoute: '/org-chart',
    title: 'Organization Structure',
    titleFr: 'Structure organisationnelle',
    summary: 'Build the HQ → Division → Site hierarchy for reporting and approvals.',
    summaryFr: 'Créez la hiérarchie Siège → Division → Site.',
    actionLabel: 'Open Org Structure',
    actionLabelFr: 'Ouvrir Structure Org',
    roles: ['Superadmin', 'HR'],
    instructions: [
      'Create your root Headquarters unit first.',
      'Add Divisions / Departments (e.g. Engineering, Finance & CNPS, HR, Operations).',
      'Add Sites / Branches if you operate across multiple cities, then inspect /org-chart.',
    ],
    verifyHint: 'Verified when at least 1 Org Unit exists in the database.',
  },
  {
    id: 'locations',
    order: 3,
    track: 'company-setup',
    route: '/locations',
    title: 'Locations & Geofencing',
    titleFr: 'Sites et géolocalisation',
    summary: 'Add office coordinates and geofence radius for attendance check-ins.',
    summaryFr: 'Ajoutez vos bureaux et rayons de pointage GPS.',
    actionLabel: 'Open Locations',
    actionLabelFr: 'Ouvrir Sites',
    roles: ['Superadmin', 'HR'],
    instructions: [
      'Click Add Location and enter the branch name and full address.',
      'Set Latitude, Longitude, and Geofence Radius (meters).',
      'Choose Usage: ATTENDANCE, VISITS, or BOTH.',
    ],
    verifyHint: 'Verified when at least 1 Work Location is saved.',
  },
  {
    id: 'holidays-shifts',
    order: 4,
    track: 'company-setup',
    route: '/time-off',
    secondaryRoute: '/roster',
    title: 'Holidays & Timezone-Aware Shifts',
    titleFr: 'Jours fériés et équipes',
    summary: 'Add tenant holidays (.xlsx/.csv/.ics import supported) and configure shifts with timezones.',
    summaryFr: 'Ajoutez les jours fériés et créez vos équipes avec fuseau horaire.',
    actionLabel: 'Open Holidays',
    actionLabelFr: 'Ouvrir Jours fériés',
    roles: ['Superadmin', 'HR'],
    instructions: [
      'Open Holidays (/time-off) to add public holidays on the monthly calendar or upload an Excel/CSV/ICS file.',
      'Open Roster & Shifts (/roster) to create shifts with the proper timezone (e.g. Africa/Douala WAT).',
      'Confirm holidays appear inside Attendance calendars.',
    ],
    verifyHint: 'Verified when at least 1 holiday or custom shift exists.',
  },
  {
    id: 'permissions',
    order: 5,
    track: 'reports-admin',
    route: '/users',
    title: 'HRMS User Permissions & Access',
    titleFr: 'Droits et accès utilisateurs RH',
    summary: 'Manage ADMIN, HR, MANAGER, and EMPLOYEE logins and Phase 2 Team grants.',
    summaryFr: 'Gérez les rôles ADMIN, HR, MANAGER et EMPLOYEE.',
    actionLabel: 'Open Users',
    actionLabelFr: 'Ouvrir Utilisateurs',
    roles: ['Superadmin', 'HR'],
    instructions: [
      'To grant a Phase 2 team member HRMS access, open Team → Roles or Members → HRMS tab in the left CRM sidebar.',
      'Inside HRMS → Users (/users), assign the HRMS role (ADMIN, HR, MANAGER, EMPLOYEE) and link the account to an employee record.',
    ],
    verifyHint: 'Verified when at least 1 HRMS user account exists for this tenant.',
  },
  {
    id: 'preboarding',
    order: 6,
    track: 'employee-management',
    route: '/onboarding',
    title: 'Employee Preboarding (Placement Sync)',
    titleFr: 'Pré-intégration des candidats',
    summary: 'Track offered candidates and placed recruitment candidates before Day 1.',
    summaryFr: 'Suivez les candidats placés et les offres acceptées avant le jour 1.',
    actionLabel: 'Open Preboarding',
    actionLabelFr: 'Ouvrir Pré-intégration',
    roles: ['Superadmin', 'HR'],
    instructions: [
      'Open Onboarding (/onboarding) and check the Preboarding & ATS Track.',
      'Placed candidates from Recruitment appear automatically for your tenant.',
      'Click Add Candidate for manual hires, collect KYC docs, and advance stages.',
    ],
    verifyHint: 'Verified when at least 1 preboarding/onboarding hire record exists.',
  },
  {
    id: 'onboarding',
    order: 7,
    track: 'employee-management',
    route: '/onboarding',
    title: 'Day-1 Onboarding & Bulk Excel Import',
    titleFr: 'Intégration jour 1 et import Excel',
    summary: 'Complete onboarding checklists or bulk-import employees via .xlsx/.csv.',
    summaryFr: 'Complétez les checklists ou importez via Excel/CSV.',
    actionLabel: 'Open Onboarding',
    actionLabelFr: 'Ouvrir Onboarding',
    roles: ['Superadmin', 'HR'],
    instructions: [
      'Use Bulk Import Excel to download the template, fill rows, preview, and import.',
      'Track checklist completion (documents, assets, policies, salary structure).',
      'Graduate completed hires to move them directly into the Employee Directory.',
    ],
    verifyHint: 'Verified when onboarding hire or active employee records exist.',
  },
  {
    id: 'employee-create',
    order: 8,
    track: 'employee-management',
    route: '/employees',
    title: 'Employee Creation & 8-Tab Profile',
    titleFr: 'Création employé et fiche complète',
    summary: 'Add real employees and review Overview, Career, Compensation, Family, Tasks, Attendance, Assets & Docs.',
    summaryFr: 'Créez un employé et complétez les 8 onglets du profil.',
    actionLabel: 'Open Employees',
    actionLabelFr: 'Ouvrir Employés',
    roles: ['Superadmin', 'HR', 'Manager'],
    tourSelector: '[data-tour="add-employee-btn"]',
    instructions: [
      'Click Quick add on /employees to create an employee record.',
      'Enter personal details: Full name, Email, Phone (with country code), DOB, Gender.',
      'Enter employment details: Employee ID, Designation, Department, Joining Date, Location, Org Unit, Manager.',
      'Save and verify the employee appears in the Employee Directory.',
    ],
    fields: ['Full Name', 'Email', 'Phone', 'Date of Birth', 'Gender', 'Employee ID', 'Designation', 'Department', 'Joining Date', 'Office Location', 'Shift'],
    verifyHint: 'Verified only after at least 1 saved Employee exists in MongoDB.',
  },
  {
    id: 'employee-login',
    order: 9,
    track: 'employee-management',
    route: '/users',
    title: 'Employee Login Creation',
    titleFr: 'Création du compte employé',
    summary: 'Create a self-service login linked to the employee record with EMPLOYEE permissions.',
    summaryFr: 'Créez un accès employé lié à la fiche.',
    actionLabel: 'Open Users',
    actionLabelFr: 'Ouvrir Utilisateurs',
    roles: ['Superadmin', 'HR'],
    prerequisite: 'Create at least 1 employee first.',
    instructions: [
      'Open Users (/users) or click Create Login on a graduated onboarding hire.',
      'Assign role EMPLOYEE (or MANAGER / HR as needed) and link the Employee record.',
      'Have the employee sign in to verify only permitted tabs appear.',
    ],
    verifyHint: 'Verified when at least 1 employee record has a linked login (userId).',
  },
  {
    id: 'salary-structure',
    order: 10,
    track: 'salary-payroll',
    route: '/payroll',
    title: 'Country Pack & Salary Structure Setup',
    titleFr: 'Pack pays et structure salariale',
    summary: 'Configure active country pack (CM, IN, AE, US, SG, TD, or custom) and earnings/deductions.',
    summaryFr: 'Configurez le pack pays et les règles de rémunération.',
    actionLabel: 'Open Payroll Setup',
    actionLabelFr: 'Ouvrir Config Paie',
    roles: ['Superadmin', 'HR'],
    instructions: [
      'Open Payroll (/payroll) → Setup.',
      'Confirm or enable your Country Pack (or upload a country guide PDF via Create from Document).',
      'Create a Salary Structure choosing anchor type: ANNUAL_CTC, MONTHLY_CTC, or MONTHLY_GROSS.',
      'Adjust component percentages and preview real gross, statutory deductions, and net pay before saving.',
    ],
    countryNotes: {
      CM: ['Currency: XAF (FCFA)', 'Earnings: Basic (Salaire de base), Additional Salary (Sursalaire), Allowances', 'Statutory: CNPS, IRPP, CAC, CFC, RAV, TDL, FNE'],
      IN: ['Currency: INR (₹)', 'Earnings: Basic, HRA, Conveyance, Special & Other Allowances', 'Statutory: PF, Professional Tax (PT), ESIC, TDS'],
    },
    verifyHint: 'Verified when at least 1 PayrollComplianceProfile exists.',
  },
  {
    id: 'salary-assigned',
    order: 11,
    track: 'salary-payroll',
    route: '/employees',
    title: 'Employee Salary Assignment',
    titleFr: 'Attribution du salaire',
    summary: 'Assign a salary structure and bank/tax details on each employee’s Compensation tab.',
    summaryFr: 'Affectez la structure salariale dans l’onglet Rémunération.',
    actionLabel: 'Open Employees',
    actionLabelFr: 'Ouvrir Employés',
    roles: ['Superadmin', 'HR'],
    prerequisite: 'Create at least 1 salary structure and 1 employee.',
    instructions: [
      'Open an employee profile (/employees/[id]) → Compensation tab.',
      'Select the Salary Template, enter CTC / Monthly Gross, and adjust percentages if allowed.',
      'Save and verify Annual CTC, Monthly Gross, Deductions, Net Pay, and Monthly History match.',
    ],
    verifyHint: 'Verified when at least 1 EmployeeCompensation record exists.',
  },
  {
    id: 'documents',
    order: 12,
    track: 'documents-templates',
    route: '/documents',
    title: 'Document Collection & Verification',
    titleFr: 'Collecte et vérification de documents',
    summary: 'Upload real PDF/image KYC documents, preview inline, download, replace, or delete.',
    summaryFr: 'Téléversez des justificatifs PDF/image et gérez les remplacements.',
    actionLabel: 'Open Documents',
    actionLabelFr: 'Ouvrir Documents',
    roles: ['Superadmin', 'HR', 'Manager', 'Employee'],
    instructions: [
      'Upload supported files (PDF, JPG, JPEG, PNG, Word, Excel, CSV, TXT — max 10 MB).',
      'Collect country-appropriate KYC docs plus Photo, Resume, Education, Relieving Letter, and Bank proof.',
      'Click any document to preview inline, download, edit metadata, or replace missing legacy files.',
    ],
    countryNotes: {
      CM: ['National ID (CNI) / Passport', 'CNPS registration number', 'NIU (Tax ID)', 'Bank RIB / IBAN proof'],
      IN: ['Aadhaar card', 'PAN card', 'UAN / ESIC (if applicable)', 'Bank account & IFSC proof'],
    },
    verifyHint: 'Verified when at least 1 real file exists under /uploads/documents/.',
  },
  {
    id: 'assets',
    order: 13,
    track: 'employee-management',
    route: '/assets',
    title: 'Asset Assignment & Receipts',
    titleFr: 'Attribution du matériel',
    summary: 'Track laptops, phones, vehicles, and issue/return records per employee.',
    summaryFr: 'Suivez ordinateurs, téléphones et véhicules assignés.',
    actionLabel: 'Open Assets',
    actionLabelFr: 'Ouvrir Matériel',
    roles: ['Superadmin', 'HR', 'Manager'],
    instructions: [
      'Add inventory items (Laptop, Phone, Vehicle, ID Card) on /assets.',
      'Assign assets to employees and inspect held assets under /employees/[id] → Assets.',
      'Use Return Asset during separation clearance.',
    ],
    verifyHint: 'Verified when at least 1 asset or allocation exists.',
  },
  {
    id: 'attendance',
    order: 14,
    track: 'attendance-leave',
    route: '/attendance',
    secondaryRoute: '/field-visits',
    title: 'Attendance, Calendar & Field Tracking',
    titleFr: 'Présences, calendrier et terrain',
    summary: 'Punch in/out with GPS geofencing, view monthly calendar with holidays, or log field visits.',
    summaryFr: 'Pointage GPS, calendrier mensuel et visites terrain.',
    actionLabel: 'Open Attendance',
    actionLabelFr: 'Ouvrir Présences',
    roles: ['Superadmin', 'HR', 'Manager', 'Employee'],
    instructions: [
      'Employees punch in via the green Clock In button in the top header.',
      'Switch to the Monthly Calendar tab to view daily attendance alongside public holidays.',
      'Use Bulk Import for CSV/Excel logs, or open Field Tracking (/field-visits) for outside visits.',
    ],
    verifyHint: 'Verified when at least 1 attendance log is recorded.',
  },
  {
    id: 'leave',
    order: 15,
    track: 'attendance-leave',
    route: '/leave',
    title: 'Leave Management & Balances',
    titleFr: 'Gestion des congés et soldes',
    summary: 'Configure accrual plans, apply for leave, and approve/reject requests.',
    summaryFr: 'Plans d’acquisition, demandes et validation des congés.',
    actionLabel: 'Open Leave',
    actionLabelFr: 'Ouvrir Congés',
    roles: ['Superadmin', 'HR', 'Manager', 'Employee'],
    instructions: [
      'Employees click Apply for Leave and choose dates and type (Casual, Sick, Earned).',
      'Managers/HR review requests on /leave or /approvals.',
      'Approved leaves automatically flow into Attendance and Payroll LOP checks.',
    ],
    verifyHint: 'Verified when at least 1 leave request exists.',
  },
  {
    id: 'tasks-timesheets',
    order: 16,
    track: 'tasks-field',
    route: '/tasks',
    secondaryRoute: '/timesheets',
    title: 'Tasks & Timesheets',
    titleFr: 'Tâches et feuilles de temps',
    summary: 'Assign work with due dates and log billable/internal project hours.',
    summaryFr: 'Assignez des tâches et suivez les heures travaillées.',
    actionLabel: 'Open Tasks',
    actionLabelFr: 'Ouvrir Tâches',
    roles: ['Superadmin', 'HR', 'Manager', 'Employee'],
    instructions: [
      'Create tasks under /tasks and assign to employees.',
      'Log project hours under /timesheets.',
      'Track overdue tasks from the Dashboard alerts card.',
    ],
    verifyHint: 'Verified when at least 1 task or timesheet entry exists.',
  },
  {
    id: 'approvals',
    order: 17,
    track: 'approvals-policies',
    route: '/approvals',
    title: 'Approvals Workflow',
    titleFr: 'Circuit de validation',
    summary: 'Review pending leave, attendance exceptions, tasks, and HR requests.',
    summaryFr: 'Validez congés, exceptions de présence et demandes RH.',
    actionLabel: 'Open Approvals',
    actionLabelFr: 'Ouvrir Approbations',
    roles: ['Superadmin', 'HR', 'Manager'],
    instructions: [
      'Open Approvals (/approvals) to see pending requests scoped to your org chain.',
      'Approve or reject with remarks; employees receive immediate status updates.',
    ],
    verifyHint: 'Verified when approval requests exist in this workspace.',
  },
  {
    id: 'performance',
    order: 18,
    track: 'performance-growth',
    route: '/performance',
    secondaryRoute: '/feedback',
    title: 'Performance, Goals, 1:1s & 9-Box',
    titleFr: 'Performance, objectifs et 1:1',
    summary: 'Run review cycles, set goals, log 1:1 feedback, and plan talent/comp revisions.',
    summaryFr: 'Cycles d’évaluation, objectifs, entretiens 1:1 et talents.',
    actionLabel: 'Open Performance',
    actionLabelFr: 'Ouvrir Performance',
    roles: ['Superadmin', 'HR', 'Manager', 'Employee'],
    instructions: [
      'Set goals and review cycles on /performance.',
      'Record continuous feedback and 1:1s on /feedback.',
      'Use /talent-succession (9-Box) and /compensation-planning for promotions & raises.',
    ],
    verifyHint: 'Verified when at least 1 goal or performance review exists.',
  },
  {
    id: 'training-policies',
    order: 19,
    track: 'approvals-policies',
    route: '/policies',
    secondaryRoute: '/training',
    title: 'Training (POSH), Policies & Compliance',
    titleFr: 'Formations, politiques et conformité',
    summary: 'Publish company policy PDFs, assign mandatory training, and track acceptances.',
    summaryFr: 'Publiez vos politiques PDF et suivez les formations obligatoires.',
    actionLabel: 'Open Policy Center',
    actionLabelFr: 'Ouvrir Politiques',
    roles: ['Superadmin', 'HR', 'Employee'],
    instructions: [
      'Upload and publish policy PDFs in Policy Center (/policies).',
      'Assign mandatory courses in Training (/training).',
      'Review acknowledgments in Compliance & Terms (/compliance).',
    ],
    verifyHint: 'Verified when at least 1 policy document or training course exists.',
  },
  {
    id: 'payroll',
    order: 20,
    track: 'salary-payroll',
    route: '/payroll',
    title: 'Monthly Payroll Run',
    titleFr: 'Exécution de la paie mensuelle',
    summary: 'Enter variable inputs, clear pre-run checklist blockers, run, review, and lock.',
    summaryFr: 'Saisissez les variables, vérifiez la checklist, lancez et verrouillez la paie.',
    actionLabel: 'Open Payroll',
    actionLabelFr: 'Ouvrir Paie',
    roles: ['Superadmin', 'HR', 'Manager'],
    prerequisite: 'Assign employee salaries and close attendance/leave.',
    instructions: [
      'Open Payroll (/payroll) → Pay inputs to add bonuses, arrears, or deductions.',
      'Run the Pre-run checklist and fix missing bank/tax ID/CTC blockers.',
      'Start the monthly run, verify the register, and lock once numbers are approved.',
    ],
    verifyHint: 'Verified when at least 1 payroll run exists.',
  },
  {
    id: 'payslips-letters',
    order: 21,
    track: 'documents-templates',
    route: '/letters',
    secondaryRoute: '/payroll',
    title: 'Payslips & 14 HR Letter Templates',
    titleFr: 'Bulletins et 14 modèles de lettres RH',
    summary: 'Generate employee payslips (Payroll) and issue Offer, Contract, NDA, Promotion & Exit letters.',
    summaryFr: 'Générez bulletins et lettres RH (offre, contrat, NDA, solde).',
    actionLabel: 'Open HR Letters',
    actionLabelFr: 'Ouvrir Lettres RH',
    roles: ['Superadmin', 'HR', 'Employee'],
    instructions: [
      'Open HR Letters (/letters) → Templates → click Load 14 Sample Templates.',
      'Edit wording and merge fields ({{employee.name}}, {{company.name}}, {{employee_name}}, etc.).',
      'Issue letters — copies automatically save to the employee’s Documents tab for preview & download.',
      'Download employee Salary Slips directly from Payroll (/payroll).',
    ],
    verifyHint: 'Verified when at least 1 letter is issued or payroll run exists.',
  },
  {
    id: 'reports',
    order: 22,
    track: 'reports-admin',
    route: '/reports',
    title: 'Reports & Executive Analytics',
    titleFr: 'Rapports et analyses RH',
    summary: 'Review headcount, attendance, leave, and payroll summaries.',
    summaryFr: 'Consultez effectifs, présences, congés et synthèses paie.',
    actionLabel: 'Open Reports',
    actionLabelFr: 'Ouvrir Rapports',
    roles: ['Superadmin', 'HR', 'Manager'],
    instructions: [
      'Open Reports (/reports) at the end of each day, week, or payroll cycle.',
      'Export summaries as needed and compare with the Executive Dashboard (/).',
    ],
    verifyHint: 'Verified when employee data is paired with attendance or payroll records.',
  },
  {
    id: 'exit',
    order: 23,
    track: 'employee-exit',
    route: '/separations',
    secondaryRoute: '/my-exit',
    title: 'Employee Exit & Final Settlement',
    titleFr: 'Départ employé et solde de tout compte',
    summary: 'Handle resignation, notice period, asset recovery, clearance, F&F, and exit letters.',
    summaryFr: 'Démission, préavis, restitution matériel, solde final et certificats.',
    actionLabel: 'Open Separations',
    actionLabelFr: 'Ouvrir Départs',
    roles: ['Superadmin', 'HR', 'Manager', 'Employee'],
    instructions: [
      'Employees initiate exit on My Exit (/my-exit).',
      'HR tracks notice, asset returns, and handover on Separations (/separations).',
      'Run Full & Final Settlement in Payroll (/payroll) and issue Relieving / Experience letters in /letters.',
    ],
    verifyHint: 'Verified when at least 1 separation request or F&F settlement exists.',
  },
]

export const ONBOARDING_DEEP_GUIDE: { step: number; title: string; detail: string }[] = [
  { step: 1, title: 'Open Onboarding or Employees', detail: 'Start at /onboarding (preboarding/placement sync) or /employees (direct hire).' },
  { step: 2, title: 'Click Add Candidate / Quick Add', detail: 'Or use Bulk Import Excel with the downloadable template.' },
  { step: 3, title: 'Personal Information', detail: 'Full name, email, phone (with country code), date of birth, gender, and address.' },
  { step: 4, title: 'Employment Information', detail: 'Employee ID, designation, department, reporting manager, joining date, org unit, location, and shift.' },
  { step: 5, title: 'Salary & Compensation', detail: 'Assign Country Pack structure and CTC/Monthly Gross on the Compensation tab.' },
  { step: 6, title: 'Upload KYC Documents', detail: 'PDF/JPG/PNG (max 10 MB): country ID (CNI/NIU/CNPS for CM; Aadhaar/PAN for IN), photo, resume, education, bank proof.' },
  { step: 7, title: 'Assign Assets, Policies & Shift', detail: 'Allocate laptop/phone, publish policies, set timezone-aware shift & geofence location.' },
  { step: 8, title: 'Review All 8 Profile Tabs', detail: 'Confirm Overview, Career, Compensation, Family, Tasks, Attendance, Assets, and Documents.' },
  { step: 9, title: 'Save Employee Record', detail: 'Verify the employee appears in the Employee Directory before marking complete.' },
  { step: 10, title: 'Create Login & Permissions', detail: 'Assign EMPLOYEE role and link the login to the employee record in /users.' },
]

export function getStepsForRole(role: TutorialRole): TutorialWorkflowStep[] {
  if (role === 'Superadmin' || role === 'HR') return HRMS_WORKFLOW_STEPS
  return HRMS_WORKFLOW_STEPS.filter((s) => s.roles.includes(role))
}
