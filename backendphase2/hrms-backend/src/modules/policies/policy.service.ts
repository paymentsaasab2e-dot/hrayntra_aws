import fs from 'fs';
import path from 'path';
import prisma from '../../shared/prisma';
import { DEFAULT_HR_RULES, mergeRules, TenantHrRules, totalAnnualLeaveDays } from './policy-rules';
import {
  DEMO_POLICY_PACKS,
  DEMO_REGULATIONS,
  POLICY_REGIONS,
  getPack,
  packsForRegion,
} from './policy-demo-packs';

const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;

function toOptionalObjectId(value?: string | null): string | null {
  const str = String(value || '').trim();
  return OBJECT_ID_RE.test(str) ? str : null;
}

async function extractPdfText(filePath: string): Promise<string | null> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pdfParse = require('pdf-parse');
    const buffer = fs.readFileSync(filePath);
    const result = await pdfParse(buffer);
    return result.text?.slice(0, 50000) || null;
  } catch {
    return null;
  }
}

export class PolicyService {
  static async getActiveRules(tenantId: string): Promise<TenantHrRules> {
    const active = await prisma.policyVersion.findFirst({
      where: { tenantId, isActive: true },
      orderBy: { publishedAt: 'desc' },
    });
    return mergeRules(active?.rules as TenantHrRules | null);
  }

  static async listDocuments(tenantId: string, region?: string) {
    const where: any = { tenantId };
    if (region && region !== 'ALL') where.region = String(region).toUpperCase();
    const docs = await prisma.policyDocument.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        versions: { orderBy: { version: 'desc' }, take: 3 },
        regulations: { include: { regulation: true } },
      },
    });
    return docs;
  }

  static async listForEmployee(tenantId: string, userId?: string | null) {
    let empId: string | null = null;
    let empCountry: string | null = null;
    if (userId && OBJECT_ID_RE.test(userId)) {
      const emp = await prisma.employee.findFirst({
        where: { tenantId, userId },
        select: { id: true },
      });
      if (emp) {
        empId = emp.id;
        const prof = await prisma.employeePayrollProfile.findFirst({
          where: { tenantId, employeeId: emp.id },
          select: { countryCode: true },
        });
        empCountry = prof?.countryCode ? String(prof.countryCode).toUpperCase() : null;
      }
    }
    const docs = await prisma.policyDocument.findMany({
      where: { tenantId, status: 'PUBLISHED' },
      orderBy: { updatedAt: 'desc' },
      include: {
        versions: { orderBy: { version: 'desc' }, take: 1 },
        regulations: { include: { regulation: true } },
      },
    });
    return docs.filter((d: any) => {
      const mode = String(d.assignmentMode || 'ALL').toUpperCase();
      const docRegion = String(d.region || 'GLOBAL').toUpperCase();
      if (mode === 'SELECTED') {
        const ids: string[] = Array.isArray(d.assignedEmployeeIds) ? d.assignedEmployeeIds : [];
        return Boolean(empId && ids.includes(empId));
      }
      if (mode === 'COUNTRY') {
        if (docRegion === 'GLOBAL') return true;
        return Boolean(empCountry && docRegion === empCountry);
      }
      if (docRegion === 'GLOBAL' || !empCountry) return true;
      return docRegion === empCountry;
    });
  }

  static async duplicateDocument(
    id: string,
    tenantId: string,
    userId: string,
    input: { targetCountry: string; title?: string }
  ) {
    const source = await this.getDocument(id, tenantId);
    const targetRegion = String(input.targetCountry || source.region || 'GLOBAL').trim().toUpperCase();
    const title = String(input.title || `${source.title} (${targetRegion})`).trim();
    const rules = mergeRules((source.draftRules as TenantHrRules) || DEFAULT_HR_RULES);

    const created = await prisma.policyDocument.create({
      data: {
        tenantId,
        title,
        category: source.category || 'LEAVE_ATTENDANCE',
        region: targetRegion,
        assignmentMode: targetRegion === 'GLOBAL' ? 'ALL' : 'COUNTRY',
        assignedEmployeeIds: [],
        source: 'MANUAL',
        summary: source.summary || `Duplicated from ${source.title} (${source.region})`,
        extractedText: source.extractedText || null,
        draftRules: rules as any,
        status: 'DRAFT',
        uploadedByUserId: toOptionalObjectId(userId),
      },
    });

    const regIds = (source.regulations || []).map((r: any) => r.regulationId).filter(Boolean);
    if (regIds.length > 0) {
      await this.linkRegulations(created.id, regIds);
    }

    return this.getDocument(created.id, tenantId);
  }

  static async assignDocument(
    id: string,
    tenantId: string,
    input: { country?: string; assignmentMode?: string; assignedEmployeeIds?: string[] }
  ) {
    await this.getDocument(id, tenantId);
    const modeRaw = String(input.assignmentMode || 'ALL').toUpperCase();
    const assignmentMode = modeRaw === 'COUNTRY' || modeRaw === 'SELECTED' ? modeRaw : 'ALL';
    const data: any = {
      assignmentMode,
      assignedEmployeeIds: Array.isArray(input.assignedEmployeeIds)
        ? input.assignedEmployeeIds.filter((x) => OBJECT_ID_RE.test(String(x)))
        : [],
    };
    if (input.country) data.region = String(input.country).trim().toUpperCase();
    await prisma.policyDocument.update({ where: { id }, data });
    return this.getDocument(id, tenantId);
  }

  static async deleteDocument(id: string, tenantId: string) {
    await this.getDocument(id, tenantId);
    await prisma.policyRegulation.deleteMany({ where: { policyDocumentId: id } });
    await prisma.policyVersion.deleteMany({ where: { policyDocumentId: id } });
    await prisma.policyDocument.delete({ where: { id } });
    return { success: true, id };
  }

  static async getDocument(id: string, tenantId: string) {
    const doc = await prisma.policyDocument.findFirst({
      where: { id, tenantId },
      include: {
        versions: { orderBy: { version: 'desc' } },
        regulations: { include: { regulation: true } },
      },
    });
    if (!doc) throw new Error('Policy document not found');
    return doc;
  }

  /** Ensure demo regulation catalog exists for the tenant (idempotent). */
  static async ensureRegulations(tenantId: string) {
    const results = [];
    for (const r of DEMO_REGULATIONS) {
      const existing = await prisma.regulation.findUnique({
        where: { tenantId_code: { tenantId, code: r.code } },
      });
      if (existing) {
        results.push(existing);
        continue;
      }
      results.push(
        await prisma.regulation.create({
          data: {
            tenantId,
            code: r.code,
            title: r.title,
            region: r.region,
            authority: r.authority,
            summary: r.summary,
            content: r.content,
            isDemo: true,
          },
        })
      );
    }
    return results;
  }

  static listRegions() {
    return POLICY_REGIONS;
  }

  static listDemoPacks(region?: string) {
    return packsForRegion(region).map((p) => ({
      key: p.key,
      region: p.region,
      title: p.title,
      summary: p.summary,
      regulationCodes: p.regulationCodes,
      regulations: DEMO_REGULATIONS.filter((r) => p.regulationCodes.includes(r.code)).map((r) => ({
        code: r.code,
        title: r.title,
        authority: r.authority,
        summary: r.summary,
      })),
    }));
  }

  static async listRegulations(tenantId: string, region?: string) {
    await this.ensureRegulations(tenantId);
    const where: any = { tenantId };
    if (region && region !== 'ALL') where.region = { in: [region, 'GLOBAL'] };
    return prisma.regulation.findMany({
      where,
      orderBy: [{ region: 'asc' }, { code: 'asc' }],
    });
  }

  static async linkRegulations(policyDocumentId: string, regulationIds: string[]) {
    const ids = (regulationIds || []).filter(Boolean);
    for (const regulationId of ids) {
      await prisma.policyRegulation.upsert({
        where: {
          policyDocumentId_regulationId: { policyDocumentId, regulationId },
        },
        create: { policyDocumentId, regulationId },
        update: {},
      });
    }
  }

  /** Apply a regional demo pack → draft policy with linked regulations. Optionally publish. */
  static async applyDemoPack(
    tenantId: string,
    userId: string,
    packKey: string,
    opts?: { publish?: boolean }
  ) {
    const pack = getPack(packKey);
    if (!pack) throw new Error('Unknown policy pack');

    const regulations = await this.ensureRegulations(tenantId);
    const linked = regulations.filter((r) => pack.regulationCodes.includes(r.code));
    const rules = mergeRules({
      leave: { ...DEFAULT_HR_RULES.leave, ...(pack.rules.leave || {}) },
      attendance: { ...DEFAULT_HR_RULES.attendance, ...(pack.rules.attendance || {}) },
      exit: { ...DEFAULT_HR_RULES.exit, ...(pack.rules.exit || {}) },
    } as TenantHrRules);

    // Reuse existing draft for same pack if present
    let doc = await prisma.policyDocument.findFirst({
      where: { tenantId, packKey: pack.key, status: 'DRAFT' },
    });

    if (doc) {
      doc = await prisma.policyDocument.update({
        where: { id: doc.id },
        data: {
          title: pack.title,
          region: pack.region,
          source: 'DEMO_PACK',
          summary: pack.summary,
          draftRules: rules as any,
        },
      });
      await prisma.policyRegulation.deleteMany({ where: { policyDocumentId: doc.id } });
    } else {
      doc = await prisma.policyDocument.create({
        data: {
          tenantId,
          title: pack.title,
          category: 'LEAVE_ATTENDANCE',
          region: pack.region,
          source: 'DEMO_PACK',
          packKey: pack.key,
          summary: pack.summary,
          draftRules: rules as any,
          status: 'DRAFT',
          uploadedByUserId: toOptionalObjectId(userId),
        },
      });
    }

    await this.linkRegulations(
      doc.id,
      linked.map((r) => r.id)
    );

    if (opts?.publish) {
      return this.publish(doc.id, tenantId, userId);
    }
    return this.getDocument(doc.id, tenantId);
  }

  /** Create intentional policy for a customer region with selected regulations. */
  static async createIntentional(
    tenantId: string,
    userId: string,
    input: {
      title: string;
      region?: string;
      assignmentMode?: string;
      assignedEmployeeIds?: string[];
      summary?: string;
      regulationIds?: string[];
      regulationCodes?: string[];
      rules?: Partial<TenantHrRules>;
      publish?: boolean;
    }
  ) {
    await this.ensureRegulations(tenantId);
    const region = String(input.region || 'IN').toUpperCase();
    const rules = mergeRules({
      ...DEFAULT_HR_RULES,
      ...(input.rules || {}),
      leave: { ...DEFAULT_HR_RULES.leave, ...(input.rules?.leave || {}) },
      attendance: { ...DEFAULT_HR_RULES.attendance, ...(input.rules?.attendance || {}) },
      exit: { ...DEFAULT_HR_RULES.exit, ...(input.rules?.exit || {}) },
    } as TenantHrRules);

    const doc = await prisma.policyDocument.create({
      data: {
        tenantId,
        title: String(input.title || 'Regional HR Policy').trim(),
        category: 'LEAVE_ATTENDANCE',
        region,
        assignmentMode:
          input.assignmentMode === 'COUNTRY' || input.assignmentMode === 'SELECTED'
            ? input.assignmentMode
            : region === 'GLOBAL'
              ? 'ALL'
              : 'COUNTRY',
        assignedEmployeeIds: Array.isArray(input.assignedEmployeeIds)
          ? input.assignedEmployeeIds.filter((x) => OBJECT_ID_RE.test(String(x)))
          : [],
        source: 'MANUAL',
        summary: input.summary ? String(input.summary).trim() : null,
        draftRules: rules as any,
        status: 'DRAFT',
        uploadedByUserId: toOptionalObjectId(userId),
      },
    });

    let regulationIds = Array.isArray(input.regulationIds) ? input.regulationIds.filter(Boolean) : [];
    if (!regulationIds.length && Array.isArray(input.regulationCodes) && input.regulationCodes.length) {
      const regs = await prisma.regulation.findMany({
        where: { tenantId, code: { in: input.regulationCodes } },
        select: { id: true },
      });
      regulationIds = regs.map((r) => r.id);
    }
    await this.linkRegulations(doc.id, regulationIds);

    if (input.publish) return this.publish(doc.id, tenantId, userId);
    return this.getDocument(doc.id, tenantId);
  }

  static async createFromUpload(
    tenantId: string,
    userId: string,
    data: { title: string; region?: string; file?: Express.Multer.File; regulationIds?: string[] }
  ) {
    const title = String(data.title || 'Leave & Attendance Policy').trim();
    let fileName: string | null = null;
    let fileUrl: string | null = null;
    let mimeType: string | null = null;
    let fileSize: number | null = null;
    let extractedText: string | null = null;

    if (data.file) {
      fileName = data.file.originalname;
      mimeType = data.file.mimetype;
      fileSize = data.file.size;
      fileUrl = `/uploads/policies/${tenantId}/${data.file.filename}`;
      if (data.file.mimetype === 'application/pdf') {
        extractedText = await extractPdfText(data.file.path);
      }
    }

    const doc = await prisma.policyDocument.create({
      data: {
        tenantId,
        title,
        category: 'LEAVE_ATTENDANCE',
        region: String(data.region || 'IN').toUpperCase(),
        source: data.file ? 'UPLOADED' : 'MANUAL',
        fileName,
        fileUrl,
        mimeType,
        fileSize,
        extractedText,
        draftRules: DEFAULT_HR_RULES as any,
        status: 'DRAFT',
        uploadedByUserId: toOptionalObjectId(userId),
      },
    });

    if (data.regulationIds?.length) {
      await this.ensureRegulations(tenantId);
      await this.linkRegulations(doc.id, data.regulationIds);
    }

    return this.getDocument(doc.id, tenantId);
  }

  static async createManual(
    tenantId: string,
    userId: string,
    title: string,
    opts?: { region?: string; regulationIds?: string[] }
  ) {
    return this.createIntentional(tenantId, userId, {
      title: title.trim() || 'Leave & Attendance Policy',
      region: opts?.region || 'IN',
      regulationIds: opts?.regulationIds,
    });
  }

  static async updateDraftRules(id: string, tenantId: string, rules: Partial<TenantHrRules>) {
    const doc = await this.getDocument(id, tenantId);
    const merged = mergeRules({ ...(doc.draftRules as TenantHrRules), ...rules });
    return prisma.policyDocument.update({
      where: { id },
      data: { draftRules: merged as any },
    });
  }

  static async publish(id: string, tenantId: string, userId: string) {
    const doc = await this.getDocument(id, tenantId);
    const rules = mergeRules(doc.draftRules as TenantHrRules);

    const lastVersion = await prisma.policyVersion.findFirst({
      where: { policyDocumentId: id },
      orderBy: { version: 'desc' },
    });
    const nextVersion = (lastVersion?.version || 0) + 1;

    await prisma.policyVersion.updateMany({
      where: { tenantId, isActive: true },
      data: { isActive: false },
    });

    const version = await prisma.policyVersion.create({
      data: {
        policyDocumentId: id,
        tenantId,
        version: nextVersion,
        effectiveFrom: new Date(),
        publishedAt: new Date(),
        publishedByUserId: toOptionalObjectId(userId),
        rules: rules as any,
        isActive: true,
      },
    });

    await prisma.policyDocument.update({
      where: { id },
      data: { status: 'PUBLISHED' },
    });

    return { document: await this.getDocument(id, tenantId), version, rules };
  }

  static async getActive(tenantId: string) {
    const version = await prisma.policyVersion.findFirst({
      where: { tenantId, isActive: true },
      orderBy: { publishedAt: 'desc' },
      include: { policyDocument: true },
    });
    if (!version) {
      return { rules: DEFAULT_HR_RULES, version: null, totalAnnualLeaveDays: totalAnnualLeaveDays(DEFAULT_HR_RULES) };
    }
    const rules = mergeRules(version.rules as TenantHrRules);
    return {
      rules,
      version: {
        id: version.id,
        version: version.version,
        publishedAt: version.publishedAt,
        documentTitle: version.policyDocument.title,
      },
      totalAnnualLeaveDays: totalAnnualLeaveDays(rules),
    };
  }

  static async updateActiveRules(tenantId: string, userId: string | null | undefined, rules: Partial<TenantHrRules>) {
    const active = await prisma.policyVersion.findFirst({
      where: { tenantId, isActive: true },
      include: { policyDocument: true },
    });

    const merged = mergeRules(
      active ? (active.rules as TenantHrRules) : DEFAULT_HR_RULES
    );
    const finalRules = mergeRules({ ...merged, ...rules });

    if (active) {
      await prisma.policyVersion.update({
        where: { id: active.id },
        data: { rules: finalRules as any },
      });
      if (active.policyDocumentId) {
        await prisma.policyDocument.update({
          where: { id: active.policyDocumentId },
          data: { draftRules: finalRules as any },
        });
      }
      return { rules: finalRules, versionId: active.id };
    }

    const doc = await prisma.policyDocument.create({
      data: {
        tenantId,
        title: 'Tenant HR Policy',
        category: 'LEAVE_ATTENDANCE',
        draftRules: finalRules as any,
        status: 'PUBLISHED',
        uploadedByUserId: toOptionalObjectId(userId),
      },
    });

    const version = await prisma.policyVersion.create({
      data: {
        policyDocumentId: doc.id,
        tenantId,
        version: 1,
        effectiveFrom: new Date(),
        publishedAt: new Date(),
        publishedByUserId: toOptionalObjectId(userId),
        rules: finalRules as any,
        isActive: true,
      },
    });

    return { rules: finalRules, versionId: version.id };
  }

  static async acknowledge(versionId: string, userId: string) {
    const existing = await prisma.policyAcknowledgment.findFirst({
      where: { policyVersionId: versionId, userId },
    });
    if (existing) return existing;
    return prisma.policyAcknowledgment.create({
      data: { policyVersionId: versionId, userId },
    });
  }
}
