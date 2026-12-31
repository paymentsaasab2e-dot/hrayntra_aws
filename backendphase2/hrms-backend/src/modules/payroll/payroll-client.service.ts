import prisma from '../../shared/prisma';
import { ensurePayrollProfileForEmployee, getTenantDefaultPayrollPack } from '../employees/phase1-sync.service';

export type PayrollClientDoc = {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  country: string;
  currencyCode: string;
  city?: string | null;
  contactName?: string | null;
  contactEmail?: string | null;
  marginPct: number;
  vatPct: number;
  vatOn: 'MARGIN' | 'TOTAL';
  insurancePerPerson: number;
  riskClass: 'A' | 'B' | 'C';
  payBasis: 'GROSS' | 'NET_FLAT';
  source?: 'MANUAL' | 'CRM' | 'RECRUITMENT';
  externalId?: string | null;
  isActive: boolean;
  assignedCount: number;
  assignedEmployeeIds: string[];
  createdAt?: string | null;
  updatedAt?: string | null;
};

const COLLECTION = 'payroll_clients';

function oidToString(val: any): string {
  if (!val) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'object') {
    if (typeof val.$oid === 'string') return val.$oid.trim();
    if (typeof val.toHexString === 'function') return val.toHexString();
  }
  return String(val).trim();
}

function dateToIso(val: any): string | null {
  if (!val) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val.toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val.$date) {
    const raw =
      typeof val.$date === 'object' && val.$date.$numberLong
        ? Number(val.$date.$numberLong)
        : val.$date;
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

function normalizeCode(raw: string, name: string): string {
  const src = String(raw || name || 'CLIENT')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return src || `CL-${Date.now().toString(36).toUpperCase().slice(-4)}`;
}

function buildClientTaxIdsPatch(client: {
  id: string;
  name: string;
  code: string;
  city?: string | null;
  country: string;
  marginPct: number;
  vatPct: number;
  vatOn: 'MARGIN' | 'TOTAL';
  insurancePerPerson: number;
  riskClass: 'A' | 'B' | 'C';
  payBasis: 'GROSS' | 'NET_FLAT';
}) {
  return {
    payrollClientId: client.id,
    payrollClientName: client.name,
    companyCode: client.code,
    companyName: client.name,
    siteCode: client.code,
    siteName: client.city ? `${client.name} — ${client.city}` : client.name,
    city: client.city || '',
    marginPct: Number(client.marginPct || 0),
    vatPct: Number(client.vatPct || 0),
    vatOn: client.vatOn === 'TOTAL' ? 'TOTAL' : 'MARGIN',
    insurancePerPerson: Number(client.insurancePerPerson || 0),
    riskClass: ['A', 'B', 'C'].includes(client.riskClass) ? client.riskClass : 'A',
    payBasis: client.payBasis === 'NET_FLAT' ? 'NET_FLAT' : 'GROSS',
  };
}

function mapDoc(raw: any, assignedMap: Map<string, string[]>): PayrollClientDoc {
  const id = oidToString(raw._id);
  const ids = assignedMap.get(id) || [];
  return {
    id,
    tenantId: String(raw.tenantId || ''),
    name: String(raw.name || ''),
    code: String(raw.code || ''),
    country: String(raw.country || 'CM'),
    currencyCode: String(raw.currencyCode || 'XAF'),
    city: raw.city || null,
    contactName: raw.contactName || null,
    contactEmail: raw.contactEmail || null,
    marginPct: Number(raw.marginPct ?? 0),
    vatPct: Number(raw.vatPct ?? 0),
    vatOn: raw.vatOn === 'TOTAL' ? 'TOTAL' : 'MARGIN',
    insurancePerPerson: Number(raw.insurancePerPerson ?? 0),
    riskClass: ['A', 'B', 'C'].includes(String(raw.riskClass)) ? raw.riskClass : 'A',
    payBasis: raw.payBasis === 'NET_FLAT' ? 'NET_FLAT' : 'GROSS',
    source: raw.source === 'CRM' || raw.source === 'RECRUITMENT' ? raw.source : 'MANUAL',
    externalId: raw.externalId || null,
    isActive: raw.isActive !== false,
    assignedCount: ids.length,
    assignedEmployeeIds: ids,
    createdAt: dateToIso(raw.createdAt),
    updatedAt: dateToIso(raw.updatedAt),
  };
}

export class PayrollClientService {
  private static async fetchRawById(tenantId: string, id: string) {
    if (!/^[a-fA-F0-9]{24}$/.test(id)) return null;
    const res: any = await prisma.$runCommandRaw({
      find: COLLECTION,
      filter: { _id: { $oid: id }, tenantId },
      limit: 1,
    });
    return res?.cursor?.firstBatch?.[0] || null;
  }

  static async list(tenantId: string): Promise<PayrollClientDoc[]> {
    const [res, profiles] = await Promise.all([
      prisma
        .$runCommandRaw({
          find: COLLECTION,
          filter: { tenantId },
          sort: { name: 1 },
          limit: 500,
        })
        .catch(() => null),
      prisma.employeePayrollProfile
        .findMany({
          where: { tenantId },
          select: { employeeId: true, taxIds: true },
        })
        .catch(() => []),
    ]);

    const assignedMap = new Map<string, string[]>();
    for (const p of profiles as any[]) {
      const meta = (p.taxIds || {}) as Record<string, any>;
      const cid = String(meta.payrollClientId || '').trim();
      if (!cid) continue;
      const list = assignedMap.get(cid) || [];
      list.push(p.employeeId);
      assignedMap.set(cid, list);
    }

    const batch: any[] = Array.isArray((res as any)?.cursor?.firstBatch)
      ? (res as any).cursor.firstBatch
      : [];
    return batch.map((raw) => mapDoc(raw, assignedMap));
  }

  static async create(tenantId: string, input: any): Promise<PayrollClientDoc> {
    const name = String(input?.name || '').trim();
    if (!name) throw new Error('Client name is required');
    const defaults = await getTenantDefaultPayrollPack(tenantId);
    const code = normalizeCode(input?.code, name);
    const country = String(input?.country || defaults.countryCode).toUpperCase().trim();
    const currencyCode = String(input?.currencyCode || defaults.currencyCode).toUpperCase().trim();
    const vatDefault = country === 'CM' ? 19.25 : 0;

    const dupRes: any = await prisma
      .$runCommandRaw({
        find: COLLECTION,
        filter: { tenantId, code },
        limit: 1,
      })
      .catch(() => null);
    if (dupRes?.cursor?.firstBatch?.length) {
      throw new Error(`A payroll client with code "${code}" already exists`);
    }

    const nowIso = new Date().toISOString();
    const doc = {
      tenantId,
      name,
      code,
      country,
      currencyCode,
      city: input?.city ? String(input.city).trim() : null,
      contactName: input?.contactName ? String(input.contactName).trim() : null,
      contactEmail: input?.contactEmail ? String(input.contactEmail).trim() : null,
      marginPct: Number(input?.marginPct ?? 0) || 0,
      vatPct: input?.vatPct !== undefined && input?.vatPct !== '' ? Number(input.vatPct) : vatDefault,
      vatOn: input?.vatOn === 'TOTAL' ? 'TOTAL' : 'MARGIN',
      insurancePerPerson: Number(input?.insurancePerPerson ?? 0) || 0,
      riskClass: ['A', 'B', 'C'].includes(String(input?.riskClass || 'A').toUpperCase())
        ? String(input.riskClass || 'A').toUpperCase()
        : 'A',
      payBasis: input?.payBasis === 'NET_FLAT' ? 'NET_FLAT' : 'GROSS',
      source: input?.source === 'CRM' || input?.source === 'RECRUITMENT' ? input.source : 'MANUAL',
      externalId: input?.externalId ? String(input.externalId).trim() : null,
      isActive: input?.isActive !== false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const insertRes: any = await prisma.$runCommandRaw({
      insert: COLLECTION,
      documents: [doc],
    });
    if (!insertRes?.ok) {
      throw new Error('Failed to create payroll client');
    }
    const createdList = await this.list(tenantId);
    const created = createdList.find((c) => c.code === code);
    if (!created) throw new Error('Client created but could not be reloaded');
    return created;
  }

  static async update(tenantId: string, id: string, input: any): Promise<PayrollClientDoc> {
    const existing = await this.fetchRawById(tenantId, id);
    if (!existing) throw new Error('Payroll client not found');

    const name = input?.name !== undefined ? String(input.name).trim() : String(existing.name);
    if (!name) throw new Error('Client name is required');
    const code = input?.code !== undefined ? normalizeCode(input.code, name) : String(existing.code);

    const setFields: Record<string, any> = {
      name,
      code,
      country: input?.country !== undefined ? String(input.country).toUpperCase().trim() : existing.country,
      currencyCode:
        input?.currencyCode !== undefined
          ? String(input.currencyCode).toUpperCase().trim()
          : existing.currencyCode,
      city: input?.city !== undefined ? (input.city ? String(input.city).trim() : null) : existing.city,
      contactName:
        input?.contactName !== undefined
          ? input.contactName
            ? String(input.contactName).trim()
            : null
          : existing.contactName,
      contactEmail:
        input?.contactEmail !== undefined
          ? input.contactEmail
            ? String(input.contactEmail).trim()
            : null
          : existing.contactEmail,
      marginPct: input?.marginPct !== undefined ? Number(input.marginPct) || 0 : Number(existing.marginPct || 0),
      vatPct: input?.vatPct !== undefined ? Number(input.vatPct) || 0 : Number(existing.vatPct || 0),
      vatOn: input?.vatOn !== undefined ? (input.vatOn === 'TOTAL' ? 'TOTAL' : 'MARGIN') : existing.vatOn || 'MARGIN',
      insurancePerPerson:
        input?.insurancePerPerson !== undefined
          ? Number(input.insurancePerPerson) || 0
          : Number(existing.insurancePerPerson || 0),
      riskClass:
        input?.riskClass !== undefined && ['A', 'B', 'C'].includes(String(input.riskClass).toUpperCase())
          ? String(input.riskClass).toUpperCase()
          : existing.riskClass || 'A',
      payBasis:
        input?.payBasis !== undefined
          ? input.payBasis === 'NET_FLAT'
            ? 'NET_FLAT'
            : 'GROSS'
          : existing.payBasis || 'GROSS',
      isActive: input?.isActive !== undefined ? Boolean(input.isActive) : existing.isActive !== false,
      updatedAt: new Date().toISOString(),
    };

    await prisma.$runCommandRaw({
      update: COLLECTION,
      updates: [
        {
          q: { _id: { $oid: id }, tenantId },
          u: { $set: setFields },
        },
      ],
    });

    // Propagate updated client billing rules to all currently assigned employees' payroll profiles!
    const patch = buildClientTaxIdsPatch({ id, ...setFields } as any);
    const profiles = await prisma.employeePayrollProfile.findMany({
      where: { tenantId },
      select: { id: true, taxIds: true },
    });
    for (const p of profiles as any[]) {
      const meta = (p.taxIds || {}) as Record<string, any>;
      if (String(meta.payrollClientId || '') !== id) continue;
      await prisma.employeePayrollProfile.update({
        where: { id: p.id },
        data: { taxIds: { ...meta, ...patch } },
      });
    }

    const updatedList = await this.list(tenantId);
    const updated = updatedList.find((c) => c.id === id);
    if (!updated) throw new Error('Payroll client not found after update');
    return updated;
  }

  static async remove(tenantId: string, id: string) {
    const existing = await this.fetchRawById(tenantId, id);
    if (!existing) throw new Error('Payroll client not found');

    // Cleanly detach assigned employees without touching employee records
    const profiles = await prisma.employeePayrollProfile.findMany({
      where: { tenantId },
      select: { id: true, taxIds: true },
    });
    let detached = 0;
    for (const p of profiles as any[]) {
      const meta = (p.taxIds || {}) as Record<string, any>;
      if (String(meta.payrollClientId || '') !== id) continue;
      const nextMeta = { ...meta };
      delete nextMeta.payrollClientId;
      delete nextMeta.payrollClientName;
      delete nextMeta.marginPct;
      delete nextMeta.vatPct;
      delete nextMeta.vatOn;
      delete nextMeta.insurancePerPerson;
      delete nextMeta.siteCode;
      delete nextMeta.siteName;
      delete nextMeta.companyCode;
      delete nextMeta.companyName;
      await prisma.employeePayrollProfile.update({
        where: { id: p.id },
        data: { taxIds: nextMeta },
      });
      detached++;
    }

    await prisma.$runCommandRaw({
      delete: COLLECTION,
      deletes: [{ q: { _id: { $oid: id }, tenantId }, limit: 1 }],
    });

    return { success: true, detached };
  }

  static async assignEmployees(tenantId: string, clientId: string, employeeIds: string[]) {
    const raw = await this.fetchRawById(tenantId, clientId);
    if (!raw) throw new Error('Payroll client not found');
    const client = mapDoc(raw, new Map());
    const targetSet = new Set(
      (Array.isArray(employeeIds) ? employeeIds : []).filter((id) => /^[a-fA-F0-9]{24}$/.test(id))
    );

    const patch = buildClientTaxIdsPatch(client);

    // Ensure payroll profile exists for every newly selected employee and assign client rules
    for (const empId of targetSet) {
      const { profile } = await ensurePayrollProfileForEmployee(tenantId, empId, client.country);
      const meta = ((profile as any)?.taxIds || {}) as Record<string, any>;
      await prisma.employeePayrollProfile.update({
        where: { id: profile.id },
        data: { taxIds: { ...meta, ...patch } },
      });
    }

    // Detach any employees previously assigned to THIS client who are no longer selected
    const allProfiles = await prisma.employeePayrollProfile.findMany({
      where: { tenantId },
      select: { id: true, employeeId: true, taxIds: true },
    });
    let removed = 0;
    for (const p of allProfiles as any[]) {
      const meta = (p.taxIds || {}) as Record<string, any>;
      if (String(meta.payrollClientId || '') === clientId && !targetSet.has(p.employeeId)) {
        const nextMeta = { ...meta };
        delete nextMeta.payrollClientId;
        delete nextMeta.payrollClientName;
        delete nextMeta.marginPct;
        delete nextMeta.vatPct;
        delete nextMeta.vatOn;
        delete nextMeta.insurancePerPerson;
        delete nextMeta.siteCode;
        delete nextMeta.siteName;
        delete nextMeta.companyCode;
        delete nextMeta.companyName;
        await prisma.employeePayrollProfile.update({
          where: { id: p.id },
          data: { taxIds: nextMeta },
        });
        removed++;
      }
    }

    return { assigned: targetSet.size, removed, clientId };
  }

  /** Lists CRM or Recruitment clients from the tenant DB so HR can preview & pick specific ones to import. */
  static async listImportSources(tenantId: string, sourceRaw: string = 'CRM') {
    const source: 'CRM' | 'RECRUITMENT' =
      String(sourceRaw || 'CRM').toUpperCase() === 'RECRUITMENT' ? 'RECRUITMENT' : 'CRM';

    const sourceFilter =
      source === 'RECRUITMENT'
        ? {
            $and: [
              { $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }] },
              { $or: [{ recruitmentEnabled: true }, { createdInRecruitment: true }] },
            ],
          }
        : {
            $and: [
              { $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }] },
              { createdInRecruitment: { $ne: true } },
            ],
          };

    const [crmRes, existingClients] = await Promise.all([
      prisma
        .$runCommandRaw({
          find: 'clients',
          filter: sourceFilter,
          sort: { companyName: 1 },
          limit: 1000,
        })
        .catch(() => null),
      this.list(tenantId),
    ]);

    const existingNames = new Set(existingClients.map((c) => c.name.trim().toLowerCase()));
    const existingExtIds = new Set(
      existingClients.map((c) => String(c.externalId || '').trim()).filter(Boolean)
    );

    const batch: any[] = Array.isArray((crmRes as any)?.cursor?.firstBatch)
      ? (crmRes as any).cursor.firstBatch
      : [];

    const items = batch
      .map((doc) => {
        const externalId = oidToString(doc._id);
        const name = String(doc.companyName || doc.name || '').trim();
        if (!externalId || !name) return null;
        const alreadyImported =
          existingExtIds.has(externalId) || existingNames.has(name.toLowerCase());
        return {
          externalId,
          name,
          industry: String(doc.industry || '').trim() || null,
          city: String(doc.city || doc.location || doc.hiringLocations || '').trim() || null,
          status: String(doc.status || 'PROSPECT'),
          website: String(doc.website || '').trim() || null,
          source,
          alreadyImported,
        };
      })
      .filter(Boolean) as Array<{
      externalId: string;
      name: string;
      industry: string | null;
      city: string | null;
      status: string;
      website: string | null;
      source: 'CRM' | 'RECRUITMENT';
      alreadyImported: boolean;
    }>;

    return {
      source,
      total: items.length,
      available: items.filter((i) => !i.alreadyImported).length,
      items,
    };
  }

  /** Bulk delete selected payroll clients cleanly (detaches assigned employees without deleting them). */
  static async removeBulk(tenantId: string, ids: string[]) {
    const validIds = Array.from(
      new Set((Array.isArray(ids) ? ids : []).filter((id) => /^[a-fA-F0-9]{24}$/.test(id)))
    );
    if (!validIds.length) return { deleted: 0, detached: 0 };

    const idSet = new Set(validIds);
    const profiles = await prisma.employeePayrollProfile.findMany({
      where: { tenantId },
      select: { id: true, taxIds: true },
    });
    let detached = 0;
    for (const p of profiles as any[]) {
      const meta = (p.taxIds || {}) as Record<string, any>;
      if (!idSet.has(String(meta.payrollClientId || ''))) continue;
      const nextMeta = { ...meta };
      delete nextMeta.payrollClientId;
      delete nextMeta.payrollClientName;
      delete nextMeta.marginPct;
      delete nextMeta.vatPct;
      delete nextMeta.vatOn;
      delete nextMeta.insurancePerPerson;
      delete nextMeta.siteCode;
      delete nextMeta.siteName;
      delete nextMeta.companyCode;
      delete nextMeta.companyName;
      await prisma.employeePayrollProfile.update({
        where: { id: p.id },
        data: { taxIds: nextMeta },
      });
      detached++;
    }

    await prisma.$runCommandRaw({
      delete: COLLECTION,
      deletes: validIds.map((id) => ({ q: { _id: { $oid: id }, tenantId }, limit: 1 })),
    });

    return { deleted: validIds.length, detached };
  }

  /** Imports ONLY the selected CRM or Recruitment clients into `payroll_clients`. */
  static async importFromCrm(
    tenantId: string,
    opts?: { source?: 'CRM' | 'RECRUITMENT'; externalIds?: string[] }
  ) {
    const source: 'CRM' | 'RECRUITMENT' =
      String(opts?.source || 'CRM').toUpperCase() === 'RECRUITMENT' ? 'RECRUITMENT' : 'CRM';
    const selectedIds = Array.isArray(opts?.externalIds)
      ? new Set(opts!.externalIds!.map((x) => String(x || '').trim()).filter(Boolean))
      : null;

    if (selectedIds && selectedIds.size === 0) {
      return { imported: 0, source, totalCrmFound: 0 };
    }

    const [sourceData, existingClients, defaults] = await Promise.all([
      this.listImportSources(tenantId, source),
      this.list(tenantId),
      getTenantDefaultPayrollPack(tenantId),
    ]);

    const existingNames = new Set(existingClients.map((c) => c.name.trim().toLowerCase()));
    const existingCodes = new Set(existingClients.map((c) => c.code.trim().toUpperCase()));

    const candidates = selectedIds
      ? sourceData.items.filter((i) => selectedIds.has(i.externalId))
      : sourceData.items;

    let imported = 0;
    for (const crm of candidates) {
      if (crm.alreadyImported || existingNames.has(crm.name.toLowerCase())) continue;
      let code = normalizeCode('', crm.name);
      if (existingCodes.has(code)) {
        code = `${code.slice(0, 18)}-${Math.floor(Math.random() * 900 + 100)}`;
      }
      try {
        await this.create(tenantId, {
          name: crm.name,
          code,
          city: crm.city || null,
          country: defaults.countryCode,
          currencyCode: defaults.currencyCode,
          marginPct: 0,
          vatPct: defaults.countryCode === 'CM' ? 19.25 : 0,
          vatOn: 'MARGIN',
          insurancePerPerson: 0,
          riskClass: 'A',
          source,
          externalId: crm.externalId,
        });
        existingNames.add(crm.name.toLowerCase());
        existingCodes.add(code);
        imported++;
      } catch {
        // skip duplicate/invalid
      }
    }

    return { imported, source, totalCrmFound: sourceData.total };
  }
}
