import prisma from '../../shared/prisma';
import { logger } from '../../shared/logger';
import { NotificationService } from '../notifications/notification.service';

export interface CreateComplianceDocumentInput {
  type: string;
  title: string;
  version?: string;
  content: string;
  summary?: string;
  effectiveDate?: Date | string;
  country?: string;
  assignmentMode?: 'ALL' | 'COUNTRY' | 'SELECTED';
  assignedEmployeeIds?: string[];
  isMandatory?: boolean;
  isActive?: boolean;
}

export interface UpdateComplianceDocumentInput {
  title?: string;
  content?: string;
  summary?: string;
  effectiveDate?: Date | string;
  country?: string;
  assignmentMode?: 'ALL' | 'COUNTRY' | 'SELECTED';
  assignedEmployeeIds?: string[];
  isMandatory?: boolean;
  isActive?: boolean;
}

function normalizeCountryCode(raw?: string | null): string {
  const clean = String(raw || 'GLOBAL').trim().toUpperCase();
  return clean || 'GLOBAL';
}

function normalizeAssignmentMode(raw?: string | null): 'ALL' | 'COUNTRY' | 'SELECTED' {
  const clean = String(raw || 'ALL').trim().toUpperCase();
  if (clean === 'COUNTRY' || clean === 'SELECTED') return clean;
  return 'ALL';
}

function docVisibleToEmployee(
  doc: any,
  empId?: string | null,
  empCountry?: string | null
): boolean {
  const mode = normalizeAssignmentMode(doc?.assignmentMode);
  const docCountry = normalizeCountryCode(doc?.country);
  if (mode === 'SELECTED') {
    const ids: string[] = Array.isArray(doc?.assignedEmployeeIds) ? doc.assignedEmployeeIds : [];
    return Boolean(empId && ids.includes(empId));
  }
  if (mode === 'COUNTRY') {
    if (docCountry === 'GLOBAL') return true;
    return Boolean(empCountry && docCountry === empCountry);
  }
  // ALL: show global docs + matching country docs (or all if employee has no country set yet)
  if (docCountry === 'GLOBAL' || !empCountry) return true;
  return docCountry === empCountry;
}

function normalizeComplianceType(raw: string): string {
  const clean = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  if (!clean) throw new Error('Compliance type is required');
  return clean;
}

export interface PublishNewVersionInput {
  newVersion: string;
  title?: string;
  content?: string;
  summary?: string;
  effectiveDate?: Date | string;
  isMandatory?: boolean;
}

export class ComplianceService {
  /**
   * Seed default versioned legal documents (ToS, Privacy Policy, DPA, SLA)
   */
  static async seedDefaultDocuments(tenantId: string, publishedByUserId?: string) {
    const defaults = [
      {
        type: 'TOS',
        title: 'Master Terms of Service (ToS)',
        version: '1.0',
        content: `# Enterprise Terms of Service (v1.0)
**Effective Date:** January 1, 2026
**Governing Jurisdiction:** India / Information Technology Act, 2000

## 1. Acceptance of Terms
By accessing or using this HRMS Enterprise Platform, you acknowledge that you have read, understood, and agree to be bound by these Terms of Service.

## 2. Acceptable Use Policy
- Users must access the platform exclusively using authorized corporate credentials.
- Multi-factor authentication tokens and passwords must not be shared.
- Punch records, leave applications, and statutory claims must accurately reflect true work activities.
- Anti-tampering and anti-spoofing measures are continuously active.

## 3. Employer & Employee Obligations
Employees agree to submit accurate attendance, tax declarations, and nominee information. Misrepresentation of dependents, medical records, or leave reasons may be subject to internal disciplinary proceedings.

## 4. Termination & Access Revocation
Upon separation or notice period completion, system access will be terminated automatically according to HR clearance protocols.`,
        summary: 'Standard enterprise terms of service governing workplace portal usage, access obligations, and credential security.',
        isMandatory: true,
      },
      {
        type: 'PRIVACY_POLICY',
        title: 'Workplace Privacy Policy & Notice',
        version: '1.0',
        content: `# Workplace Privacy Policy & Data Processing Notice (v1.0)
**Compliance:** Digital Personal Data Protection Act (DPDP Act 2023) & GDPR

## 1. Data Collected
We collect and process personal data necessary for employment administration:
- **Identification:** Legal name, government identifiers (PAN, Aadhaar/Passport), employee code.
- **Biometric & Attendance:** Geolocation check-ins, punch timestamps, IP addresses for compliance verification.
- **Statutory Beneficiaries:** Emergency contacts, dependent relations, and EPF/Gratuity nominees.
- **Financial Data:** Bank account numbers, salary structures, tax deductions, and investment declarations.

## 2. Lawful Grounds for Processing
Processing is carried out under the legal basis of employment contract execution, statutory compliance (Provident Fund Act, Gratuity Act, Maternity Benefit Act), and legitimate workplace management.

## 3. Data Retention & Employee Rights
Employee records are retained for the statutory retention periods mandated by labor law (typically 8 years post-separation). You may inspect your personal profile and submit change requests through the Self-Service Portal.`,
        summary: 'Employee privacy notice compliant with DPDP Act 2023 covering biometric, financial, and beneficiary data handling.',
        isMandatory: true,
      },
      {
        type: 'DPA',
        title: 'Data Processing Agreement (DPA)',
        version: '1.0',
        content: `# Enterprise Data Processing Agreement (v1.0)
**Schedule of Processing Operations**

## 1. Scope & Purpose
This Data Processing Agreement establishes data security protocols governing employee personal data, payroll computations, and health/leave documentation stored within the cloud platform.

## 2. Technical and Organizational Measures (TOMs)
- **Encryption:** AES-256 at rest, TLS 1.3 in transit.
- **Access Controls:** Role-Based Access Control (RBAC) with granular tenant isolation.
- **Audit Trails:** Immutable logging of terms acceptance, punch events, and profile updates with IP addresses and timestamps.

## 3. Security Breach Notification
In the event of a confirmed security incident affecting employee data, notifications will be issued to regulatory bodies and affected users within 72 hours as prescribed by law.`,
        summary: 'Technical and organizational security commitments, data encryption benchmarks, and incident response SLAs.',
        isMandatory: true,
      },
      {
        type: 'SLA',
        title: 'Platform Service Level Agreement (SLA)',
        version: '1.0',
        content: `# Platform Service Level Agreement (v1.0)

## 1. Availability Commitment
The HRMS Enterprise Platform guarantees 99.9% uptime during standard business operating hours, excluding scheduled maintenance windows notified 48 hours in advance.

## 2. Incident Severity Levels & Response Times
- **P1 (Critical Outage - Attendance/Payroll Down):** Response within 15 minutes; target resolution < 4 hours.
- **P2 (Major Feature Impairment - Approvals/Leaves):** Response within 1 hour; target resolution < 8 hours.
- **P3 (Minor Issue / Query):** Response within 4 business hours.

## 3. Data Backup & RPO/RTO
Automated database snapshots occur every 6 hours with a Recovery Point Objective (RPO) of < 1 hour and Recovery Time Objective (RTO) of < 2 hours.`,
        summary: 'Service availability commitments, priority support response tiers, and backup recovery objectives.',
        isMandatory: false,
      },
    ];

    const results = [];
    for (const doc of defaults) {
      const existing = await prisma.complianceDocument.findUnique({
        where: {
          tenantId_type_version: {
            tenantId,
            type: doc.type,
            version: doc.version,
          },
        },
      });

      if (!existing) {
        const created = await prisma.complianceDocument.create({
          data: {
            tenantId,
            type: doc.type,
            title: doc.title,
            version: doc.version,
            content: doc.content,
            summary: doc.summary,
            isMandatory: doc.isMandatory,
            isActive: true,
            publishedByUserId,
          },
        });
        results.push(created);
      } else {
        results.push(existing);
      }
    }

    logger.info('compliance.defaults.seeded', { tenantId, count: results.length });
    return results;
  }

  static async createDocument(
    tenantId: string,
    input: CreateComplianceDocumentInput,
    publishedByUserId?: string
  ) {
    const type = normalizeComplianceType(input.type);
    const title = String(input.title || '').trim();
    const version = String(input.version || '1.0').trim();
    const content = String(input.content || '').trim();
    if (!title) throw new Error('Compliance title is required');
    if (!content) throw new Error('Compliance content is required');

    const dup = await prisma.complianceDocument.findUnique({
      where: { tenantId_type_version: { tenantId, type, version } },
      select: { id: true },
    });
    if (dup) {
      throw new Error(`Compliance "${type}" version ${version} already exists. Use Bump Version to publish updates.`);
    }

    const created = await prisma.complianceDocument.create({
      data: {
        tenantId,
        type,
        title,
        version,
        content,
        summary: input.summary ? String(input.summary).trim() : null,
        effectiveDate: input.effectiveDate ? new Date(input.effectiveDate) : new Date(),
        country: normalizeCountryCode(input.country),
        assignmentMode: normalizeAssignmentMode(input.assignmentMode),
        assignedEmployeeIds: Array.isArray(input.assignedEmployeeIds)
          ? input.assignedEmployeeIds.filter((id) => /^[a-fA-F0-9]{24}$/.test(String(id)))
          : [],
        isMandatory: input.isMandatory !== false,
        isActive: input.isActive !== false,
        publishedByUserId: publishedByUserId && /^[a-fA-F0-9]{24}$/.test(publishedByUserId) ? publishedByUserId : undefined,
      },
    });

    if (created.isActive && created.isMandatory) {
      void NotificationService.notifyTenantAll({
        tenantId,
        event: 'COMPLIANCE_NEW_VERSION',
        title: `New compliance required: ${created.title}`,
        description: `Please review and accept "${created.title}" (v${created.version}) under Compliance.`,
        relatedPath: '/compliance',
        relatedId: created.id,
      }).catch(() => {});
    }

    logger.info('compliance.document.created', { tenantId, id: created.id, type, version });
    return created;
  }

  static async updateDocument(
    tenantId: string,
    documentId: string,
    input: UpdateComplianceDocumentInput
  ) {
    const existing = await prisma.complianceDocument.findFirst({
      where: { id: documentId, tenantId },
    });
    if (!existing) throw new Error('Compliance document not found');

    const data: Record<string, any> = {};
    if (input.title !== undefined) data.title = String(input.title).trim();
    if (input.summary !== undefined) data.summary = input.summary ? String(input.summary).trim() : null;
    if (input.content !== undefined) data.content = String(input.content).trim();
    if (input.effectiveDate) data.effectiveDate = new Date(input.effectiveDate);
    if (input.country !== undefined) data.country = normalizeCountryCode(input.country);
    if (input.assignmentMode !== undefined) data.assignmentMode = normalizeAssignmentMode(input.assignmentMode);
    if (input.assignedEmployeeIds !== undefined) {
      data.assignedEmployeeIds = Array.isArray(input.assignedEmployeeIds)
        ? input.assignedEmployeeIds.filter((id) => /^[a-fA-F0-9]{24}$/.test(String(id)))
        : [];
    }
    if (input.isMandatory !== undefined) data.isMandatory = Boolean(input.isMandatory);
    if (input.isActive !== undefined) data.isActive = Boolean(input.isActive);

    return prisma.complianceDocument.update({
      where: { id: existing.id },
      data,
    });
  }

  static async duplicateDocument(
    tenantId: string,
    documentId: string,
    input: { targetCountry: string; title?: string; version?: string },
    publishedByUserId?: string
  ) {
    const source = await prisma.complianceDocument.findFirst({
      where: { id: documentId, tenantId },
    });
    if (!source) throw new Error('Compliance document not found');

    const targetCountry = normalizeCountryCode(input.targetCountry);
    const version = String(input.version || source.version || '1.0').trim();
    const baseType = String(source.type || 'CUSTOM').replace(/_(GLOBAL|CM|IN|AE|US|SG|EU|TD|FR|GB|NG|CI|SN|GA|CG|KE|GH|ZA)$/i, '');
    let candidateType = normalizeComplianceType(`${baseType}_${targetCountry}`);
    let suffix = 1;
    while (
      await prisma.complianceDocument.findUnique({
        where: { tenantId_type_version: { tenantId, type: candidateType, version } },
        select: { id: true },
      })
    ) {
      suffix += 1;
      candidateType = normalizeComplianceType(`${baseType}_${targetCountry}_${suffix}`);
    }

    const title = String(input.title || `${source.title} (${targetCountry})`).trim();
    return this.createDocument(
      tenantId,
      {
        type: candidateType,
        title,
        version,
        content: source.content,
        summary: source.summary || `Duplicated from ${source.title} (${source.country || 'GLOBAL'})`,
        effectiveDate: source.effectiveDate,
        country: targetCountry,
        assignmentMode: targetCountry === 'GLOBAL' ? 'ALL' : 'COUNTRY',
        assignedEmployeeIds: [],
        isMandatory: source.isMandatory,
        isActive: false, // Create as inactive draft so HR reviews before activating
      },
      publishedByUserId
    );
  }

  static async assignDocument(
    tenantId: string,
    documentId: string,
    input: { country?: string; assignmentMode: 'ALL' | 'COUNTRY' | 'SELECTED'; assignedEmployeeIds?: string[] }
  ) {
    return this.updateDocument(tenantId, documentId, {
      ...(input.country ? { country: input.country } : {}),
      assignmentMode: input.assignmentMode,
      assignedEmployeeIds: input.assignedEmployeeIds || [],
    });
  }

  private static async resolveUserEmployeeCountry(tenantId: string, userId?: string | null) {
    if (!userId || !/^[a-fA-F0-9]{24}$/.test(userId)) return { employeeId: null as string | null, countryCode: null as string | null };
    const emp = await prisma.employee.findFirst({
      where: { tenantId, userId },
      select: { id: true },
    });
    if (!emp) return { employeeId: null, countryCode: null };
    const profile = await prisma.employeePayrollProfile.findFirst({
      where: { tenantId, employeeId: emp.id },
      select: { countryCode: true },
    });
    return {
      employeeId: emp.id,
      countryCode: profile?.countryCode ? String(profile.countryCode).toUpperCase() : null,
    };
  }

  static async deleteDocument(tenantId: string, documentId: string) {
    const existing = await prisma.complianceDocument.findFirst({
      where: { id: documentId, tenantId },
    });
    if (!existing) throw new Error('Compliance document not found');

    await prisma.complianceAcceptance.deleteMany({
      where: { tenantId, documentId: existing.id },
    });
    await prisma.complianceDocument.delete({ where: { id: existing.id } });
    return { success: true, id: existing.id };
  }

  static async seedCompliancePack(
    tenantId: string,
    packKey: string,
    publishedByUserId?: string
  ) {
    const key = String(packKey || 'STANDARD').toUpperCase();
    if (key === 'STANDARD') {
      const seeded = await this.seedDefaultDocuments(tenantId, publishedByUserId);
      return { pack: 'STANDARD', added: seeded.length, documents: seeded };
    }

    const packDocs: Record<string, CreateComplianceDocumentInput[]> = {
      CM: [
        {
          type: 'CM_LABOUR_CODE',
          title: 'Cameroon Labour Code Workplace Compliance',
          version: '1.0',
          summary: 'Core working hours (40h/wk), rest periods, paid leave (24 days/yr), and disciplinary rights under Law No. 92/007.',
          content: `# Cameroon Labour Code Compliance Notice (v1.0)\n**Reference:** Law No. 92/007 of 14 August 1992 (Editable template — confirm with local counsel)\n\n## 1. Working Hours & Rest\n- Standard statutory working week is 40 hours (or sector equivalent).\n- Employees are entitled to weekly rest and recognized Cameroon public holidays.\n\n## 2. Paid Annual Leave & Sick Leave\n- Baseline paid annual leave accrues at 2 working days per month (24 working days/year), subject to collective agreement adjustments.\n- Medical absences must be documented per company HR policy.\n\n## 3. Equal Opportunity & Workplace Conduct\nDiscrimination, harassment, or retaliation in any form is strictly prohibited.`,
          isMandatory: true,
        },
        {
          type: 'CNPS_TAX_NOTICE',
          title: 'CNPS Social Security & Tax Declaration Notice',
          version: '1.0',
          summary: 'Mandatory employee obligation to provide valid NIU, CNPS number, and bank/Mobile Money details for payroll.',
          content: `# CNPS & Tax Compliance Notice (Cameroon)\n\nEmployees agree to provide accurate statutory details required for monthly payroll declarations:\n- **NIU** (Unique Tax Identifier — DGI)\n- **CNPS Number** (Social Security)\n- **National ID / CNI or Passport**\n- **Bank Account (RIB / IBAN) or Mobile Money Account**\n\nMonthly statutory deductions (CNPS Pension, IRPP, CAC, CFC, RAV, TDL) are applied automatically according to applicable Cameroon tax regulations.`,
          isMandatory: true,
        },
        {
          type: 'NDA_CONFIDENTIALITY',
          title: 'Confidentiality & Non-Disclosure Agreement (NDA)',
          version: '1.0',
          summary: 'Protection of client, payroll, candidate, and proprietary company information.',
          content: `# Confidentiality & Non-Disclosure Policy\n\nAll employees must safeguard confidential business, client, employee, and candidate data accessed during employment. Unauthorized sharing, copying, or disclosure during or after employment is prohibited.`,
          isMandatory: true,
        },
        {
          type: 'CODE_OF_CONDUCT',
          title: 'Employee Code of Conduct & Ethics',
          version: '1.0',
          summary: 'Integrity, anti-bribery, attendance honesty, and professional workplace standards.',
          content: `# Employee Code of Conduct\n\n1. Maintain honesty and professionalism with clients, partners, and colleagues.\n2. Record attendance, timesheets, and expense claims accurately.\n3. Zero tolerance for bribery, fraud, or conflicts of interest.\n4. Protect company devices, accounts, and credentials.`,
          isMandatory: true,
        },
        {
          type: 'HSE_SAFETY',
          title: 'Health, Safety & Environment (HSE) Policy',
          version: '1.0',
          summary: 'Workplace safety rules, PPE adherence, and incident reporting procedures.',
          content: `# Health, Safety & Environment (HSE) Policy\n\nEmployees must follow all safety instructions, wear assigned protective equipment on client sites, and immediately report workplace hazards or accidents to HR / Site Supervisor.`,
          isMandatory: true,
        },
        {
          type: 'ANTI_HARASSMENT',
          title: 'Anti-Harassment & Grievance Redressal Policy',
          version: '1.0',
          summary: 'Zero tolerance for workplace harassment with confidential reporting channels.',
          content: `# Anti-Harassment & Grievance Policy\n\nThe company maintains a respectful, safe, and inclusive workplace. Any complaint of harassment, bullying, or misconduct may be reported confidentially to HR Management without fear of retaliation.`,
          isMandatory: true,
        },
        {
          type: 'NOMINEE_SCHEME_PF_EPS',
          title: 'CNPS Old-Age & Survivor Pension',
          version: '1.0',
          summary: 'Social security survivor pension nomination under CNPS Cameroon.',
          content: `# CNPS Old-Age & Survivor Pension Nomination\n\nNominee benefit allocation for CNPS statutory survivor pension benefits.`,
          isMandatory: false,
        },
        {
          type: 'NOMINEE_SCHEME_PF_EPF',
          title: 'CNPS Family Benefits Allocation',
          version: '1.0',
          summary: 'Dependent & family benefit registration under CNPS Cameroon.',
          content: `# CNPS Family Benefits\n\nStatutory family allowances and eligible beneficiary declarations registered with CNPS.`,
          isMandatory: false,
        },
        {
          type: 'NOMINEE_SCHEME_GRATUITY',
          title: 'End-of-Service / Severance Benefit',
          version: '1.0',
          summary: 'Nominee designation for end-of-service & severance benefits under Cameroon Labour Code.',
          content: `# End-of-Service / Severance Nomination\n\nBeneficiary allocation for accrued severance and statutory separation payouts.`,
          isMandatory: false,
        },
        {
          type: 'NOMINEE_SCHEME_INSURANCE_GPA',
          title: 'CNPS Work Accident & Occupational Risk',
          version: '1.0',
          summary: 'Work-related accident & disability indemnity cover (Classes A/B/C).',
          content: `# CNPS Work Accident Cover\n\nDesignated beneficiary for statutory occupational injury and disability indemnities.`,
          isMandatory: false,
        },
      ],
      IN: [
        {
          type: 'POSH_POLICY',
          title: 'POSH (Prevention of Sexual Harassment) Policy',
          version: '1.0',
          summary: 'Mandatory workplace safety & Internal Complaints Committee policy under the POSH Act 2013.',
          content: `# POSH Policy (v1.0)\n\nZero tolerance for sexual harassment at the workplace. Complaints may be submitted confidentially to the Internal Complaints Committee (ICC) within prescribed statutory timelines.`,
          isMandatory: true,
        },
        {
          type: 'DPDP_NOTICE',
          title: 'DPDP Act 2023 Data Privacy Notice',
          version: '1.0',
          summary: 'Consent notice for processing Aadhaar, PAN, bank, and attendance records.',
          content: `# Digital Personal Data Protection Notice\n\nPersonal data collected for HR, payroll, and statutory filings (PF/ESI/TDS) is protected under encryption and role-based access controls.`,
          isMandatory: true,
        },
        {
          type: 'CODE_OF_CONDUCT',
          title: 'Employee Code of Conduct',
          version: '1.0',
          summary: 'Professional standards, ethics, IT acceptable use, and conflict-of-interest policy.',
          content: `# Employee Code of Conduct\n\nAll employees agree to act with integrity, protect confidential information, and comply with company policies.`,
          isMandatory: true,
        },
        {
          type: 'NDA_CONFIDENTIALITY',
          title: 'Confidentiality & IP Assignment Policy',
          version: '1.0',
          summary: 'Protection of proprietary code, client data, and intellectual property.',
          content: `# Confidentiality & IP Policy\n\nWork product created during employment remains company property, and confidential data must remain protected during and after tenure.`,
          isMandatory: true,
        },
        {
          type: 'NOMINEE_SCHEME_GRATUITY',
          title: 'Gratuity Nomination — Form F',
          version: '1.0',
          summary: 'Form F (Payment of Gratuity Act, 1972)',
          content: `# Gratuity Nomination (Form F)\n\nStatutory nomination under the Payment of Gratuity Act, 1972.`,
          isMandatory: false,
        },
        {
          type: 'NOMINEE_SCHEME_PF_EPF',
          title: 'Provident Fund (EPF) — EPFO Form 2 Part A',
          version: '1.0',
          summary: 'EPFO Form 2 Part A (EPF Scheme, 1952)',
          content: `# Provident Fund Nomination (EPF)\n\nStatutory nomination under EPFO Form 2 Part A.`,
          isMandatory: false,
        },
        {
          type: 'NOMINEE_SCHEME_PF_EPS',
          title: 'Family Pension (EPS) — EPFO Form 2 Part B',
          version: '1.0',
          summary: 'EPFO Form 2 Part B (Pension Scheme, 1995)',
          content: `# Family Pension Nomination (EPS)\n\nStatutory nomination under EPFO Form 2 Part B.`,
          isMandatory: false,
        },
      ],
    };

    const list = packDocs[key];
    if (!list) throw new Error(`Unknown compliance pack "${key}"`);

    let added = 0;
    const docs = [];
    for (const item of list) {
      const existing = await prisma.complianceDocument.findUnique({
        where: { tenantId_type_version: { tenantId, type: item.type, version: item.version || '1.0' } },
      });
      if (existing) {
        docs.push(existing);
        continue;
      }
      const created = await this.createDocument(
        tenantId,
        {
          ...item,
          country: key === 'CM' ? 'CM' : key === 'IN' ? 'IN' : 'GLOBAL',
          assignmentMode: key === 'CM' || key === 'IN' ? 'COUNTRY' : 'ALL',
        },
        publishedByUserId
      );
      docs.push(created);
      added++;
    }

    return { pack: key, added, documents: docs };
  }

  /**
   * List all documents for tenant with acceptance status for the querying user
   */
  static async listDocuments(
    tenantId: string,
    currentUserId?: string,
    opts?: { country?: string; isAdminOrHr?: boolean }
  ) {
    const where: any = { tenantId };
    if (opts?.country && opts.country !== 'ALL') {
      where.country = normalizeCountryCode(opts.country);
    }
    const rawDocs = await prisma.complianceDocument.findMany({
      where,
      orderBy: [{ type: 'asc' }, { createdAt: 'desc' }],
    });

    let docs = rawDocs;
    if (!opts?.isAdminOrHr && currentUserId) {
      const ctx = await this.resolveUserEmployeeCountry(tenantId, currentUserId);
      docs = rawDocs.filter((d: any) => d.isActive && docVisibleToEmployee(d, ctx.employeeId, ctx.countryCode));
    }

    if (!currentUserId) {
      return docs;
    }

    // Fetch user acceptances
    const userAcceptances = await prisma.complianceAcceptance.findMany({
      where: {
        tenantId,
        userId: currentUserId,
      },
    });

    const acceptanceMap = new Map<string, any>();
    userAcceptances.forEach((acc: any) => {
      // Key: docId + version
      acceptanceMap.set(`${acc.documentId}_${acc.versionAccepted}`, acc);
    });

    return docs.map((doc: any) => {
      const accepted = acceptanceMap.get(`${doc.id}_${doc.version}`);
      return {
        ...doc,
        isAccepted: !!accepted,
        acceptedAt: accepted?.acceptedAt || null,
        acceptedIp: accepted?.ipAddress || null,
        acceptedVersion: accepted?.versionAccepted || null,
      };
    });
  }

  /**
   * Get pending mandatory agreements that the user must sign
   */
  static async getPendingAcceptances(tenantId: string, userId: string) {
    const ctx = await this.resolveUserEmployeeCountry(tenantId, userId);

    // 1. Get all active mandatory documents applicable to this employee's country / assignment
    const allMandatoryDocs = await prisma.complianceDocument.findMany({
      where: {
        tenantId,
        isActive: true,
        isMandatory: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    const mandatoryDocs = allMandatoryDocs.filter((d: any) =>
      docVisibleToEmployee(d, ctx.employeeId, ctx.countryCode)
    );

    if (mandatoryDocs.length === 0) {
      return [];
    }

    // 2. Get user acceptances for these documents
    const userAcceptances = await prisma.complianceAcceptance.findMany({
      where: {
        tenantId,
        userId,
        documentId: { in: mandatoryDocs.map((d: any) => d.id) },
      },
    });

    const acceptedDocVersionSet = new Set(
      userAcceptances.map((acc: any) => `${acc.documentId}_${acc.versionAccepted}`)
    );

    // 3. Filter for documents where current version is not accepted
    return mandatoryDocs.filter(
      (doc: any) => !acceptedDocVersionSet.has(`${doc.id}_${doc.version}`)
    );
  }

  /**
   * Record user's acceptance of a specific compliance document
   */
  static async acceptDocument(params: {
    tenantId: string;
    userId: string;
    employeeId?: string | null;
    documentId: string;
    ipAddress?: string;
    userAgent?: string;
    metadata?: any;
  }) {
    const { tenantId, userId, employeeId, documentId, ipAddress, userAgent, metadata } = params;

    const doc = await prisma.complianceDocument.findFirst({
      where: { id: documentId, tenantId },
    });

    if (!doc) {
      throw new Error('Compliance document not found');
    }

    if (!doc.isActive) {
      throw new Error('Cannot accept an inactive or deprecated document');
    }

    // Find or create acceptance
    const existing = await prisma.complianceAcceptance.findUnique({
      where: {
        tenantId_userId_documentId_versionAccepted: {
          tenantId,
          userId,
          documentId: doc.id,
          versionAccepted: doc.version,
        },
      },
    });

    if (existing) {
      return {
        alreadyAccepted: true,
        acceptance: existing,
      };
    }

    const acceptance = await prisma.complianceAcceptance.create({
      data: {
        tenantId,
        userId,
        employeeId: employeeId || null,
        documentId: doc.id,
        documentType: doc.type,
        versionAccepted: doc.version,
        acceptedAt: new Date(),
        ipAddress: ipAddress || '127.0.0.1',
        userAgent: userAgent || 'HRMS-Client',
        metadata: metadata || {},
      },
    });

    logger.info('compliance.terms.accepted', {
      tenantId,
      userId,
      documentId: doc.id,
      type: doc.type,
      version: doc.version,
      ipAddress,
    });

    return {
      alreadyAccepted: false,
      acceptance,
    };
  }

  /**
   * Accept all pending mandatory documents in bulk (e.g. initial login agreement checkbox)
   */
  static async acceptAllPending(params: {
    tenantId: string;
    userId: string;
    employeeId?: string | null;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const pending = await this.getPendingAcceptances(params.tenantId, params.userId);
    const results = [];

    for (const doc of pending) {
      const res = await this.acceptDocument({
        ...params,
        documentId: doc.id,
      });
      results.push(res);
    }

    return {
      count: results.length,
      acceptedDocuments: pending.map((d: any) => ({ id: d.id, title: d.title, version: d.version })),
    };
  }

  /**
   * Publish a new version of a compliance document (e.g. bump v1.0 -> v2.0)
   * This immediately makes all prior acceptances outdated for the new version.
   */
  static async publishNewVersion(
    tenantId: string,
    documentId: string,
    input: PublishNewVersionInput,
    publishedByUserId?: string
  ) {
    const currentDoc = await prisma.complianceDocument.findFirst({
      where: { id: documentId, tenantId },
    });

    if (!currentDoc) {
      throw new Error('Compliance document not found');
    }

    if (input.newVersion === currentDoc.version) {
      throw new Error(`New version number must be different from current version (${currentDoc.version})`);
    }

    // Check if new version already exists for this document type
    const duplicate = await prisma.complianceDocument.findUnique({
      where: {
        tenantId_type_version: {
          tenantId,
          type: currentDoc.type,
          version: input.newVersion,
        },
      },
    });

    if (duplicate) {
      throw new Error(`Document of type ${currentDoc.type} with version ${input.newVersion} already exists`);
    }

    // Deactivate old version
    await prisma.complianceDocument.update({
      where: { id: currentDoc.id },
      data: { isActive: false },
    });

    // Create new active version document
    const newDoc = await prisma.complianceDocument.create({
      data: {
        tenantId,
        type: currentDoc.type,
        title: input.title || currentDoc.title,
        version: input.newVersion,
        content: input.content || currentDoc.content,
        summary: input.summary || `Updated from version ${currentDoc.version}`,
        effectiveDate: input.effectiveDate ? new Date(input.effectiveDate) : new Date(),
        isMandatory: input.isMandatory !== undefined ? input.isMandatory : currentDoc.isMandatory,
        isActive: true,
        publishedByUserId,
      },
    });

    logger.info('compliance.version.published', {
      tenantId,
      type: currentDoc.type,
      oldVersion: currentDoc.version,
      newVersion: newDoc.version,
      publishedByUserId,
    });

    if (newDoc.isMandatory) {
      void NotificationService.notifyTenantAll({
        tenantId,
        event: 'COMPLIANCE_NEW_VERSION',
        title: 'Please review & accept updated terms',
        description: `"${newDoc.title}" (v${newDoc.version}) has been published and needs your acceptance.`,
        relatedPath: '/compliance',
        relatedId: newDoc.id,
      });
    }

    return newDoc;
  }

  /**
   * Retrieve audit logs of acceptances with employee/user details
   */
  static async getAcceptanceAuditTrail(
    tenantId: string,
    filters: {
      documentId?: string;
      documentType?: string;
      userId?: string;
      page?: number;
      limit?: number;
    }
  ) {
    const page = filters.page || 1;
    const limit = filters.limit || 50;
    const skip = (page - 1) * limit;

    const where: any = { tenantId };
    if (filters.documentId) where.documentId = filters.documentId;
    if (filters.documentType) where.documentType = filters.documentType;
    if (filters.userId) where.userId = filters.userId;

    const [total, items] = await Promise.all([
      prisma.complianceAcceptance.count({ where }),
      prisma.complianceAcceptance.findMany({
        where,
        include: {
          user: {
            select: { id: true, email: true, displayName: true, role: true },
          },
          employee: {
            select: { id: true, employeeId: true, firstName: true, lastName: true, department: true },
          },
          document: {
            select: { id: true, title: true, type: true, version: true },
          },
        },
        orderBy: { acceptedAt: 'desc' },
        skip,
        take: limit,
      }),
    ]);

    return {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      items,
    };
  }

  /**
   * Get compliance overview statistics for Admin dashboard
   */
  static async getComplianceOverview(tenantId: string) {
    const [totalUsers, mandatoryDocs, allAcceptances] = await Promise.all([
      prisma.user.count({ where: { tenantId, status: 'ACTIVE' } }),
      prisma.complianceDocument.findMany({
        where: { tenantId, isActive: true, isMandatory: true },
      }),
      prisma.complianceAcceptance.findMany({
        where: { tenantId },
        select: { userId: true, documentId: true, versionAccepted: true, documentType: true },
      }),
    ]);

    const docStats = mandatoryDocs.map((doc: any) => {
      const acceptedUsers = new Set(
        allAcceptances
          .filter((a: any) => a.documentId === doc.id && a.versionAccepted === doc.version)
          .map((a: any) => a.userId)
      );

      const acceptedCount = acceptedUsers.size;
      const rate = totalUsers > 0 ? Math.round((acceptedCount / totalUsers) * 100) : 100;

      return {
        id: doc.id,
        type: doc.type,
        title: doc.title,
        version: doc.version,
        acceptedCount,
        totalUsers,
        complianceRatePercent: rate,
        pendingCount: Math.max(0, totalUsers - acceptedCount),
      };
    });

    const overallRate =
      docStats.length > 0
        ? Math.round(docStats.reduce((acc: number, curr: any) => acc + curr.complianceRatePercent, 0) / docStats.length)
        : 100;

    return {
      totalUsers,
      mandatoryDocumentsCount: mandatoryDocs.length,
      overallComplianceRatePercent: overallRate,
      documents: docStats,
    };
  }
}
