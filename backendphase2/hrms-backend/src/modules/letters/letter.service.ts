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
  LetterDesignConfig,
  LetterTemplateConfig,
  MERGE_FIELDS,
  bodyTextToHtml,
  formatDateLong,
  formatInr,
  mergeText,
  numberToIndianWords,
  sanitizeLetterHtml,
  unwrapMergeChips,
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
    const rawBodyHtml = typeof config.bodyHtml === 'string' && config.bodyHtml.trim()
      ? sanitizeLetterHtml(unwrapMergeChips(config.bodyHtml))
      : undefined;
    const strippedFromHtml = rawBodyHtml
      ? rawBodyHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
      : '';
    const body = String(config.body || strippedFromHtml || '').trim();
    if (!subject) throw new Error('Letter subject is required');
    if (!body && !rawBodyHtml) throw new Error('Letter body is required');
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

    const rawDesign = config.design && typeof config.design === 'object' ? config.design : undefined;
    const design: LetterDesignConfig | undefined = rawDesign
      ? {
          companyDisplayName: rawDesign.companyDisplayName ? String(rawDesign.companyDisplayName).slice(0, 120) : undefined,
          companyTagline: rawDesign.companyTagline ? String(rawDesign.companyTagline).slice(0, 200) : undefined,
          logoUrl: rawDesign.logoUrl && String(rawDesign.logoUrl).length < 600_000 ? String(rawDesign.logoUrl) : undefined,
          accentColor: rawDesign.accentColor && /^#[0-9a-fA-F]{3,8}$/.test(String(rawDesign.accentColor))
            ? String(rawDesign.accentColor)
            : '#0f3d4c',
          fontFamily: ['serif', 'sans', 'modern', 'mono'].includes(rawDesign.fontFamily)
            ? rawDesign.fontFamily
            : 'serif',
          fontSize: Number.isFinite(Number(rawDesign.fontSize))
            ? Math.min(18, Math.max(11, Number(rawDesign.fontSize)))
            : 14,
          headerStyle: ['classic', 'centered', 'banner', 'minimal'].includes(rawDesign.headerStyle)
            ? rawDesign.headerStyle
            : 'classic',
          paddingPx: Number.isFinite(Number(rawDesign.paddingPx))
            ? Math.min(72, Math.max(20, Number(rawDesign.paddingPx)))
            : 40,
          showRefBar: rawDesign.showRefBar !== false,
          showBorder: Boolean(rawDesign.showBorder),
          watermarkText: rawDesign.watermarkText ? String(rawDesign.watermarkText).slice(0, 40) : undefined,
          signatureLine: Boolean(rawDesign.signatureLine),
        }
      : undefined;

    return {
      letterType,
      subject,
      body,
      ...(rawBodyHtml ? { bodyHtml: rawBodyHtml } : {}),
      ...(design ? { design } : {}),
      signatoryName: config.signatoryName ? String(config.signatoryName) : undefined,
      signatoryTitle: config.signatoryTitle ? String(config.signatoryTitle) : undefined,
      footer: config.footer ? String(config.footer) : undefined,
      extraFields,
    };
  }

  static async listTemplates(scope: OrgScopeContext) {
    const tenantId = requireTenantId(scope);
    await this.seedDefaultTemplates(scope);
    return prisma.hrTemplate.findMany({
      where: { tenantId, type: 'LETTER' },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });
  }

  /** Adds any default letter template the tenant does not have yet (idempotent, never overwrites edits). */
  static async seedDefaultTemplates(scope: OrgScopeContext) {
    const tenantId = requireTenantId(scope);
    const existingRows = await prisma.hrTemplate.findMany({
      where: { tenantId, type: 'LETTER' },
      select: { code: true },
    });
    const existingCodes = new Set(existingRows.map((r) => String(r.code || '').toUpperCase()));
    let added = 0;
    for (const tpl of DEFAULT_LETTER_TEMPLATES) {
      if (existingCodes.has(tpl.code.toUpperCase())) continue;
      try {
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
        existingCodes.add(tpl.code.toUpperCase());
        added++;
      } catch {
        // Ignore duplicate race condition from parallel requests
      }
    }
    return { added, total: DEFAULT_LETTER_TEMPLATES.length };
  }

  /** Restores one of the built-in system templates to its default wording for this tenant only. */
  static async resetTemplateToDefault(scope: OrgScopeContext, templateId: string) {
    const tenantId = requireTenantId(scope);
    const existing = await this.getTemplate(tenantId, templateId);
    const sys = DEFAULT_LETTER_TEMPLATES.find(
      (t) => t.code.toUpperCase() === String(existing.code || '').toUpperCase()
    );
    if (!sys) {
      throw new Error('This template is custom and does not have a system default to restore.');
    }
    return prisma.hrTemplate.update({
      where: { id: existing.id },
      data: {
        name: sys.name,
        description: sys.description,
        isDefault: sys.isDefault,
        isActive: true,
        config: sys.config as any,
      },
    });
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

    const comp = employee.compensation;
    const currency = String(comp?.currencyCode || 'INR').toUpperCase();
    const isInr = currency === 'INR';
    const snap = (comp?.computedSnapshot || null) as any;

    let annualGross: number | null = null;
    if (comp) {
      annualGross =
        snap?.annualGross ??
        snap?.totals?.annualGross ??
        (comp.anchorType === 'ANNUAL_CTC' ? comp.anchorValue : comp.anchorValue * 12);
    }
    const monthlyGross = annualGross !== null ? annualGross / 12 : null;

    const fmtSalary = (val: number | null) => {
      if (val === null || !Number.isFinite(Number(val))) return '';
      if (isInr) return formatInr(val);
      const dec = currency === 'XAF' || currency === 'XOF' || currency === 'JPY' ? 0 : 2;
      return `${new Intl.NumberFormat('en-US', {
        minimumFractionDigits: 0,
        maximumFractionDigits: dec,
      }).format(val)} ${currency}`;
    };

    const intWords = (value: number): string => {
      const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
        'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
      const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
      const chunk = (n: number): string => {
        if (n < 20) return ones[n];
        if (n < 100) return `${tens[Math.floor(n / 10)]}${n % 10 ? ' ' + ones[n % 10] : ''}`;
        return `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ' ' + chunk(n % 100) : ''}`;
      };
      let n = Math.floor(Math.abs(Number(value) || 0));
      if (n === 0) return 'Zero';
      const scales = ['', 'Thousand', 'Million', 'Billion'];
      const parts: string[] = [];
      let i = 0;
      while (n > 0) {
        const c = n % 1000;
        if (c > 0) parts.unshift(`${chunk(c)}${scales[i] ? ' ' + scales[i] : ''}`);
        n = Math.floor(n / 1000);
        i++;
      }
      return parts.join(' ').trim();
    };

    const currencyWords = (val: number | null) => {
      if (val === null) return '';
      if (isInr) return `Rupees ${numberToIndianWords(val)} Only`;
      const unit =
        currency === 'XAF' || currency === 'XOF'
          ? 'CFA Francs (XAF)'
          : currency === 'USD'
            ? 'US Dollars'
            : currency === 'EUR'
              ? 'Euros'
              : currency === 'AED'
                ? 'UAE Dirhams'
                : currency;
      return `${intWords(val)} ${unit} Only`;
    };

    const exitLabel = separation?.exitType
      ? String(separation.exitType).replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())
      : '';

    const annualGrossFormatted = fmtSalary(annualGross);
    const monthlyGrossFormatted = fmtSalary(monthlyGross);
    const annualWords = currencyWords(annualGross);
    const monthlyWords = currencyWords(monthlyGross);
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
      'compensation.annualGross': annualGrossFormatted,
      'compensation.monthlyGross': monthlyGrossFormatted,
      'compensation.currency': currency,
      'compensation.annualGrossInWords': annualWords,
      'compensation.monthlyGrossInWords': monthlyWords,
      // Backward-compatible aliases (use actual currency & gross — never hardcoded INR/Rupees!)
      'compensation.annualCtc': annualGrossFormatted,
      'compensation.monthlyCtc': monthlyGrossFormatted,
      'compensation.annualCtcInWords': annualWords,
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
      salary: monthlyGrossFormatted || annualGrossFormatted,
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
    const resolvedCompany = config.design?.companyDisplayName?.trim() || opts.companyName;
    const renderCtx =
      config.design?.companyDisplayName?.trim()
        ? { ...ctx, 'company.name': resolvedCompany, company_name: resolvedCompany }
        : ctx;
    const subject = mergeText(config.subject, renderCtx, opts.blankMissing);
    const hasRichBody = Boolean(config.bodyHtml && config.bodyHtml.trim());
    const mergedBody = hasRichBody
      ? mergeText(sanitizeLetterHtml(unwrapMergeChips(config.bodyHtml!)), renderCtx, opts.blankMissing)
      : mergeText(config.body, renderCtx, opts.blankMissing);
    const bodyHtml = hasRichBody ? mergedBody.text : bodyTextToHtml(mergedBody.text);
    const footer = config.footer ? mergeText(config.footer, renderCtx, true).text : undefined;
    const html = wrapLetterHtml({
      companyName: resolvedCompany,
      letterDate: renderCtx['letter.date'],
      referenceNo: renderCtx['letter.referenceNo'],
      employeeName: opts.employeeName,
      subject: subject.text,
      bodyHtml,
      signatoryName: config.signatoryName,
      signatoryTitle: config.signatoryTitle,
      footer,
      design: config.design,
    });
    return {
      subject: subject.text,
      html,
      missing: Array.from(new Set([...subject.missing, ...mergedBody.missing])),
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
    if (!input.employeeId || input.employeeId === '__sample__') {
      const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } });
      const companyName = tenant?.name || 'Your Company';
      const ctx: Record<string, string> = {};
      for (const f of MERGE_FIELDS) {
        ctx[f.key] = f.example || '';
      }
      ctx['company.name'] = companyName;
      ctx['letter.date'] = formatDateLong(new Date());
      ctx['letter.referenceNo'] = 'LTR-PREVIEW';
      ctx['compensation.annualCtc'] = ctx['compensation.annualGross'];
      ctx['compensation.monthlyCtc'] = ctx['compensation.monthlyGross'];
      ctx['compensation.annualCtcInWords'] = ctx['compensation.annualGrossInWords'];
      ctx['employee_name'] = ctx['employee.name'];
      ctx['employee_id'] = ctx['employee.code'];
      ctx['designation'] = ctx['employee.designation'];
      ctx['department'] = ctx['employee.department'];
      ctx['joining_date'] = ctx['employee.joiningDate'];
      ctx['salary'] = ctx['compensation.monthlyGross'];
      ctx['company_name'] = companyName;
      ctx['company_address'] = ctx['company.address'];
      for (const f of config.extraFields || []) {
        ctx[`extra.${f.key}`] = (input.extra && input.extra[f.key]) || `[${f.label}]`;
      }
      const rendered = this.render(config, ctx, {
        companyName,
        employeeName: ctx['employee.name'],
      });
      return { ...rendered, extraFields: config.extraFields || [], letterType: config.letterType, isSample: true };
    }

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
