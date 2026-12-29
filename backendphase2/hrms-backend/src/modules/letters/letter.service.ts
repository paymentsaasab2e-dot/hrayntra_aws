import fs from 'fs';
import path from 'path';
import prisma from '../../shared/prisma';
import { logger } from '../../shared/logger';
import { sendGenericEmail } from '../../shared/email/resend.service';
import { OrgScopeContext, employeeWhereFromScope } from '../../shared/org/org-scope.service';
import { requireTenantId } from '../../shared/tenant/tenant-scope';
import { getTenantUploadDir, sanitizeFilename } from '../../shared/storage/upload-paths';
import { NotificationService } from '../notifications/notification.service';
import { DEFAULT_LETTER_TEMPLATES } from './letter-defaults';
import {
  ExtraFieldDef,
  LETTER_TYPES,
  LetterTemplateConfig,
  MERGE_FIELDS,
  bodyTextToHtml,
  formatDateLong,
  formatInr,
  mergeText,
  numberToIndianWords,
  wrapLetterHtml,
} from './letter-engine';

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;

type PreviewInput = {
  templateId?: string;
  /** Inline draft (used by the template editor live preview) */
  draft?: Partial<LetterTemplateConfig>;
  employeeId?: string;
  extra?: Record<string, string>;
};

export class LetterService {
  // ─── Catalog ─────────────────────────────────────────────────────────────

  static async getCatalog(scope: OrgScopeContext) {
    const tenantId = requireTenantId(scope);
    const customDefs = await prisma.customFieldDefinition.findMany({
      where: { tenantId, isActive: true },
      select: { key: true, label: true },
      orderBy: { order: 'asc' },
    });
    return {
      letterTypes: LETTER_TYPES,
      mergeFields: [
        ...MERGE_FIELDS,
        ...customDefs.map((c) => ({
          key: `custom.${c.key}`,
          label: `${c.label} (custom field)`,
          group: 'Employee' as const,
          example: '',
        })),
      ],
    };
  }

  // ─── Templates ───────────────────────────────────────────────────────────

  static validateConfig(config: any): LetterTemplateConfig {
    if (!config || typeof config !== 'object') throw new Error('Letter configuration is required');
    const subject = String(config.subject || '').trim();
    const body = String(config.body || '').trim();
    if (!subject) throw new Error('Letter subject is required');
    if (!body) throw new Error('Letter body is required');
    const letterType = LETTER_TYPES.some((t) => t.key === config.letterType) ? config.letterType : 'CUSTOM';

    const extraFields: ExtraFieldDef[] = Array.isArray(config.extraFields)
      ? config.extraFields
          .map((f: any) => ({
            key: String(f?.key || '').trim().replace(/[^a-zA-Z0-9_]/g, '_'),
            label: String(f?.label || f?.key || '').trim(),
            type: ['text', 'date', 'number', 'textarea'].includes(f?.type) ? f.type : 'text',
            required: Boolean(f?.required),
          }))
          .filter((f: ExtraFieldDef) => f.key && f.label)
      : [];

    return {
      letterType,
      subject,
      body,
      signatoryName: config.signatoryName ? String(config.signatoryName) : undefined,
      signatoryTitle: config.signatoryTitle ? String(config.signatoryTitle) : undefined,
      footer: config.footer ? String(config.footer) : undefined,
      extraFields,
    };
  }

  static async listTemplates(scope: OrgScopeContext) {
    const tenantId = requireTenantId(scope);
    return prisma.hrTemplate.findMany({
      where: { tenantId, type: 'LETTER' },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });
  }

  /** Adds any default letter template the tenant does not have yet (idempotent). */
  static async seedDefaultTemplates(scope: OrgScopeContext) {
    const tenantId = requireTenantId(scope);
    let added = 0;
    for (const tpl of DEFAULT_LETTER_TEMPLATES) {
      const existing = await prisma.hrTemplate.findFirst({
        where: { tenantId, type: 'LETTER', code: tpl.code },
        select: { id: true },
      });
      if (existing) continue;
      await prisma.hrTemplate.create({
        data: {
          tenantId,
          type: 'LETTER',
          code: tpl.code,
          name: tpl.name,
          description: tpl.description,
          isDefault: tpl.isDefault,
          config: tpl.config as any,
        },
      });
      added++;
    }
    return { added, total: DEFAULT_LETTER_TEMPLATES.length };
  }

  private static async getTemplate(tenantId: string, templateId: string) {
    if (!OBJECT_ID.test(templateId)) throw new Error('Invalid template');
    const tpl = await prisma.hrTemplate.findFirst({ where: { id: templateId, tenantId, type: 'LETTER' } });
    if (!tpl) throw new Error('Letter template not found');
    return tpl;
  }

  // ─── Context ─────────────────────────────────────────────────────────────

  private static async findEmployee(scope: OrgScopeContext, employeeRef: string) {
    const where = OBJECT_ID.test(employeeRef) ? { id: employeeRef } : { employeeId: employeeRef };
    const employee = await prisma.employee.findFirst({
      where: { ...where, ...employeeWhereFromScope(scope) },
      include: { compensation: true, location: true },
    });
    if (!employee) throw new Error('Employee not found or access unauthorized');
    return employee;
  }

  private static async buildContext(
    scope: OrgScopeContext,
    employee: Awaited<ReturnType<typeof LetterService.findEmployee>>,
    extra: Record<string, string>,
    meta: { referenceNo: string; issuedBy: string }
  ) {
    const tenantId = requireTenantId(scope);
    const [tenant, manager, separation] = await Promise.all([
      prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
      employee.reportsToUserId
        ? prisma.user.findUnique({ where: { id: employee.reportsToUserId }, select: { displayName: true, email: true } })
        : Promise.resolve(null),
      prisma.separationRequest.findFirst({
        where: { employeeId: employee.id },
        orderBy: { createdAt: 'desc' },
        select: { approvedLWD: true, requestedLWD: true, exitType: true },
      }),
    ]);

    let annualCtc: number | null = null;
    const comp = employee.compensation;
    if (comp) {
      annualCtc = comp.anchorType === 'ANNUAL_CTC' ? comp.anchorValue : comp.anchorValue * 12;
    }

    const exitLabel = separation?.exitType
      ? String(separation.exitType).replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())
      : '';

    const annualCtcFormatted = annualCtc !== null ? formatInr(annualCtc) : '';
    const monthlyCtcFormatted = annualCtc !== null ? formatInr(annualCtc / 12) : '';
    const companyName = tenant?.name || 'Company';
    const companyAddress = employee.location?.address || employee.location?.name || '';
    const employeeFullName = `${employee.firstName} ${employee.lastName}`.trim();
    const joiningDateLong = formatDateLong(employee.joiningDate);

    const ctx: Record<string, string> = {
      'company.name': companyName,
      'company.address': companyAddress,
      'employee.name': employeeFullName,
      'employee.fullName': employeeFullName,
      'employee.firstName': employee.firstName,
      'employee.lastName': employee.lastName,
      'employee.code': employee.employeeId,
      'employee.employeeId': employee.employeeId,
      'employee.email': employee.email,
      'employee.phone': employee.phone || '',
      'employee.designation': employee.designation,
      'employee.department': employee.department,
      'employee.joiningDate': joiningDateLong,
      'employee.confirmationDate': formatDateLong(employee.probationEndDate),
      'employee.dateOfBirth': formatDateLong(employee.dateOfBirth),
      'employee.location': employee.location?.name || '',
      'employee.manager': manager?.displayName || manager?.email || '',
      'compensation.annualCtc': annualCtcFormatted,
      'compensation.monthlyCtc': monthlyCtcFormatted,
      'compensation.annualCtcInWords':
        annualCtc !== null ? `Rupees ${numberToIndianWords(annualCtc)} Only` : '',
      'separation.lastWorkingDate': formatDateLong(separation?.approvedLWD || separation?.requestedLWD),
      'separation.exitType': exitLabel,
      'letter.date': formatDateLong(new Date()),
      'letter.referenceNo': meta.referenceNo,
      'letter.issuedBy': meta.issuedBy,
      // Flat aliases so templates written with {{employee_name}} syntax also resolve seamlessly.
      employee_name: employeeFullName,
      employee_id: employee.employeeId,
      designation: employee.designation,
      department: employee.department,
      joining_date: joiningDateLong,
      salary: annualCtcFormatted,
      company_name: companyName,
      company_address: companyAddress,
    };

    const customValues = (employee.customFields as Record<string, any> | null) || {};
    for (const [key, value] of Object.entries(customValues)) {
      ctx[`custom.${key}`] = value === null || value === undefined ? '' : String(value);
    }
    for (const [key, value] of Object.entries(extra || {})) {
      ctx[`extra.${key}`] = value === null || value === undefined ? '' : String(value);
    }
    return { ctx, tenantName: tenant?.name || 'Company' };
  }

  private static render(
    config: LetterTemplateConfig,
    ctx: Record<string, string>,
    opts: { companyName: string; employeeName: string; blankMissing?: boolean }
  ) {
    const subject = mergeText(config.subject, ctx, opts.blankMissing);
    const body = mergeText(config.body, ctx, opts.blankMissing);
    const footer = config.footer ? mergeText(config.footer, ctx, true).text : undefined;
    const html = wrapLetterHtml({
      companyName: opts.companyName,
      letterDate: ctx['letter.date'],
      referenceNo: ctx['letter.referenceNo'],
      employeeName: opts.employeeName,
      subject: subject.text,
      bodyHtml: bodyTextToHtml(body.text),
      signatoryName: config.signatoryName,
      signatoryTitle: config.signatoryTitle,
      footer,
    });
    return {
      subject: subject.text,
      html,
      missing: Array.from(new Set([...subject.missing, ...body.missing])),
    };
  }

  // ─── Preview ─────────────────────────────────────────────────────────────

  static async preview(scope: OrgScopeContext, input: PreviewInput) {
    const tenantId = requireTenantId(scope);
    let config: LetterTemplateConfig;
    if (input.templateId) {
      const tpl = await this.getTemplate(tenantId, input.templateId);
      config = this.validateConfig(tpl.config);
    } else if (input.draft) {
      config = this.validateConfig({ letterType: 'CUSTOM', ...input.draft });
    } else {
      throw new Error('templateId or draft is required');
    }
    if (!input.employeeId) throw new Error('Select an employee to preview');

    const employee = await this.findEmployee(scope, input.employeeId);
    const { ctx, tenantName } = await this.buildContext(scope, employee, input.extra || {}, {
      referenceNo: 'LTR-PREVIEW',
      issuedBy: 'HR',
    });
    const rendered = this.render(config, ctx, {
      companyName: tenantName,
      employeeName: ctx['employee.name'],
    });
    return { ...rendered, extraFields: config.extraFields || [], letterType: config.letterType };
  }

  // ─── Issue ───────────────────────────────────────────────────────────────

  private static async nextReferenceNo(tenantId: string, letterType: string) {
    const year = new Date().getFullYear();
    const count = await prisma.issuedLetter.count({ where: { tenantId } });
    for (let attempt = 0; attempt < 5; attempt++) {
      const seq = String(count + 1 + attempt).padStart(4, '0');
      const ref = `LTR-${letterType}-${year}-${seq}`;
      const exists = await prisma.issuedLetter.findFirst({ where: { tenantId, referenceNo: ref }, select: { id: true } });
      if (!exists) return ref;
    }
    return `LTR-${letterType}-${year}-${Date.now().toString(36).toUpperCase()}`;
  }

  static async issue(
    scope: OrgScopeContext,
    actor: { id: string; displayName?: string | null; email?: string | null },
    input: {
      templateId: string;
      employeeId: string;
      extra?: Record<string, string>;
      sendEmail?: boolean;
      allowMissing?: boolean;
    }
  ) {
    const tenantId = requireTenantId(scope);
    const tpl = await this.getTemplate(tenantId, input.templateId);
    const config = this.validateConfig(tpl.config);
    const employee = await this.findEmployee(scope, input.employeeId);

    const extra = input.extra || {};
    for (const field of config.extraFields || []) {
      if (field.required && !String(extra[field.key] ?? '').trim()) {
        throw new Error(`"${field.label}" is required for this letter`);
      }
    }

    const referenceNo = await this.nextReferenceNo(tenantId, config.letterType);
    const issuedBy = actor.displayName || actor.email || 'HR';
    const { ctx, tenantName } = await this.buildContext(scope, employee, extra, { referenceNo, issuedBy });

    const rendered = this.render(config, ctx, {
      companyName: tenantName,
      employeeName: ctx['employee.name'],
      blankMissing: Boolean(input.allowMissing),
    });
    if (rendered.missing.length && !input.allowMissing) {
      const err: any = new Error(
        `Missing data for: ${rendered.missing.join(', ')}. Fill these on the employee record or choose "Issue anyway".`
      );
      err.missing = rendered.missing;
      throw err;
    }

    const letter = await prisma.issuedLetter.create({
      data: {
        tenantId,
        referenceNo,
        templateId: tpl.id,
        letterType: config.letterType,
        title: tpl.name,
        subject: rendered.subject,
        bodyHtml: rendered.html,
        employeeId: employee.id,
        employeeName: ctx['employee.name'],
        employeeCode: employee.employeeId,
        recipientEmail: employee.email,
        extraData: extra as any,
        status: 'ISSUED',
        issuedByUserId: actor.id && OBJECT_ID.test(actor.id) ? actor.id : null,
      },
    });

    const emailStatus = await this.deliverEmail(tenantId, letter, input.sendEmail !== false);

    // Save a real downloadable copy into the employee's Documents tab.
    try {
      const dir = getTenantUploadDir('documents', tenantId);
      const filename = `${Date.now()}-${sanitizeFilename(`${referenceNo}.html`)}`;
      const fullHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${rendered.subject}</title></head><body style="margin:0;background:#f8fafc;">${rendered.html}</body></html>`;
      fs.writeFileSync(path.join(dir, filename), fullHtml, 'utf8');
      const bytes = Buffer.byteLength(fullHtml, 'utf8');
      const sizeStr = bytes < 1024 ? `${bytes} B` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
      await prisma.document.create({
        data: {
          tenantId,
          name: `${tpl.name} (${referenceNo})`,
          type: 'HTML',
          category: 'Employee',
          employeeId: employee.id,
          uploadedBy: issuedBy,
          size: sizeStr,
          url: `/api/hrms/uploads/documents/${tenantId}/${filename}`,
          status: 'Active',
          tags: ['HR Letter', config.letterType, referenceNo],
        },
      });
    } catch (docErr: any) {
      logger.warn?.('letter.document_sync.failed', { letterId: letter.id, error: docErr?.message });
    }

    await NotificationService.notify({
      tenantId,
      event: 'LETTER_ISSUED',
      employeeIds: [employee.id],
      title: `${tpl.name} issued`,
      description: `${rendered.subject} (Ref: ${referenceNo}). You can view it under HR Letters.`,
      relatedPath: '/letters',
      relatedId: letter.id,
      skipEmail: true,
    });

    logger.info('letter.issued', { tenantId, letterId: letter.id, referenceNo, employeeId: employee.id, emailStatus });
    return { letter, emailStatus };
  }

  private static async deliverEmail(
    tenantId: string,
    letter: { id: string; recipientEmail: string | null; subject: string; bodyHtml: string; title: string },
    requested: boolean
  ): Promise<'SENT' | 'SKIPPED' | 'DISABLED_BY_SETTINGS' | 'NOT_CONFIGURED' | 'FAILED' | 'NO_EMAIL'> {
    if (!requested) return 'SKIPPED';
    if (!letter.recipientEmail) return 'NO_EMAIL';
    const enabled = await NotificationService.isEmailEnabledForTenant(tenantId, 'LETTER_ISSUED');
    if (!enabled) return 'DISABLED_BY_SETTINGS';

    const result = await sendGenericEmail({
      to: letter.recipientEmail,
      subject: letter.subject,
      html: letter.bodyHtml,
      text: `${letter.title}\n\n${letter.subject}\n\nPlease log in to HRMS to view this letter.`,
    });
    if (result.sent) {
      await prisma.issuedLetter.update({ where: { id: letter.id }, data: { emailedAt: new Date() } });
      return 'SENT';
    }
    return result.skipped ? 'NOT_CONFIGURED' : 'FAILED';
  }

  static async resendEmail(scope: OrgScopeContext, id: string) {
    const tenantId = requireTenantId(scope);
    if (!OBJECT_ID.test(id)) throw new Error('Letter not found');
    const letter = await prisma.issuedLetter.findFirst({ where: { id, tenantId } });
    if (!letter) throw new Error('Letter not found');
    const emailStatus = await this.deliverEmail(tenantId, letter, true);
    return { emailStatus };
  }

  // ─── Read ────────────────────────────────────────────────────────────────

  static async listIssued(scope: OrgScopeContext, filters: { employeeId?: string; letterType?: string } = {}) {
    const tenantId = requireTenantId(scope);
    const where: any = { tenantId };
    if (filters.employeeId && OBJECT_ID.test(filters.employeeId)) where.employeeId = filters.employeeId;
    if (filters.letterType) where.letterType = filters.letterType;
    return prisma.issuedLetter.findMany({
      where,
      orderBy: { issuedAt: 'desc' },
      take: 300,
      select: {
        id: true,
        referenceNo: true,
        letterType: true,
        title: true,
        subject: true,
        employeeId: true,
        employeeName: true,
        employeeCode: true,
        recipientEmail: true,
        status: true,
        issuedAt: true,
        emailedAt: true,
      },
    });
  }

  static async listMine(scope: OrgScopeContext, employeeRecordId?: string | null) {
    const tenantId = requireTenantId(scope);
    if (!employeeRecordId || !OBJECT_ID.test(employeeRecordId)) return [];
    return prisma.issuedLetter.findMany({
      where: { tenantId, employeeId: employeeRecordId, status: 'ISSUED' },
      orderBy: { issuedAt: 'desc' },
      select: {
        id: true,
        referenceNo: true,
        letterType: true,
        title: true,
        subject: true,
        employeeName: true,
        issuedAt: true,
      },
    });
  }

  static async getIssued(scope: OrgScopeContext, id: string, viewer: { isHr: boolean; employeeId?: string | null }) {
    const tenantId = requireTenantId(scope);
    if (!OBJECT_ID.test(id)) throw new Error('Letter not found');
    const letter = await prisma.issuedLetter.findFirst({ where: { id, tenantId } });
    if (!letter) throw new Error('Letter not found');
    if (!viewer.isHr && letter.employeeId !== viewer.employeeId) {
      throw new Error('Letter not found');
    }
    return letter;
  }
}
