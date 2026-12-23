import prisma from '../../shared/prisma';
import { OrgScopeContext } from '../../shared/org/org-scope.service';
import {
  BASIC_SEGMENTS,
  SOURCE_PURPOSE,
  validateSegments,
  validateWeights,
  weightsToSegments,
  type RatingSegment,
  type SectionWeights,
} from './performance-config';

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const norm = (v?: string | null) => String(v || '').trim().toLowerCase();

function requireTenant(scope: OrgScopeContext): string {
  if (!scope.tenantId) throw new Error('Tenant context is required');
  return scope.tenantId;
}

type SeedItem = { kind: 'COMPETENCY' | 'VALUE'; group: string; name: string; description: string };

const SEED_ITEMS: SeedItem[] = [
  { kind: 'COMPETENCY', group: 'Core', name: 'Job Knowledge & Quality of Work', description: 'Knows the role well and delivers accurate, high-quality work.' },
  { kind: 'COMPETENCY', group: 'Core', name: 'Communication', description: 'Communicates clearly and on time with colleagues, managers and clients.' },
  { kind: 'COMPETENCY', group: 'Core', name: 'Teamwork & Collaboration', description: 'Works well with others and supports team goals.' },
  { kind: 'COMPETENCY', group: 'Core', name: 'Ownership & Initiative', description: 'Takes responsibility and acts without waiting to be asked.' },
  { kind: 'COMPETENCY', group: 'Core', name: 'Problem Solving', description: 'Breaks down problems and finds practical solutions.' },
  { kind: 'COMPETENCY', group: 'Core', name: 'Adaptability & Learning', description: 'Learns quickly and adapts to change.' },
  { kind: 'COMPETENCY', group: 'Leadership', name: 'People Management', description: 'Guides, motivates and holds the team accountable.' },
  { kind: 'COMPETENCY', group: 'Leadership', name: 'Decision Making', description: 'Makes timely, well-reasoned decisions.' },
  { kind: 'COMPETENCY', group: 'Leadership', name: 'Planning & Execution', description: 'Plans work, allocates resources and delivers on commitments.' },
  { kind: 'COMPETENCY', group: 'Leadership', name: 'Developing Others', description: 'Coaches team members and builds future leaders.' },
  { kind: 'COMPETENCY', group: 'Sales', name: 'Customer Relationship', description: 'Builds trust and long-term relationships with customers.' },
  { kind: 'COMPETENCY', group: 'Sales', name: 'Negotiation & Closing', description: 'Negotiates well and converts opportunities.' },
  { kind: 'COMPETENCY', group: 'Sales', name: 'Market & Product Knowledge', description: 'Understands the product, competitors and the market.' },
  { kind: 'VALUE', group: 'Values', name: 'Integrity', description: 'Honest and ethical in everything, even when nobody is watching.' },
  { kind: 'VALUE', group: 'Values', name: 'Respect', description: 'Treats everyone with dignity and fairness.' },
  { kind: 'VALUE', group: 'Values', name: 'Accountability', description: 'Owns outcomes and keeps commitments.' },
  { kind: 'VALUE', group: 'Values', name: 'Customer First', description: 'Puts customer needs at the centre of decisions.' },
  { kind: 'VALUE', group: 'Values', name: 'Continuous Learning', description: 'Keeps improving skills and shares knowledge.' },
];

type SeedTemplate = {
  name: string;
  audience: string;
  description: string;
  isDefault?: boolean;
  weights: SectionWeights;
  segments: RatingSegment[];
  groups: string[];
  grades?: string[];
  departments?: string[];
};

const SEED_TEMPLATES: SeedTemplate[] = [
  {
    name: 'Basic (Performance / Behaviour / Attendance)',
    audience: 'custom',
    description: 'Starter setup with the three basic segments. Edit weights or add more segments anytime.',
    isDefault: true,
    weights: { goals: 50, competencies: 30, values: 0, tasks: 0, attendance: 20, overall: 0 },
    segments: BASIC_SEGMENTS,
    groups: ['Core'],
  },
  {
    name: 'Office / Knowledge Staff',
    audience: 'office',
    description: 'Richer default for most employees. Attendance is shown but not scored.',
    weights: { goals: 45, competencies: 20, values: 5, tasks: 10, attendance: 0, overall: 20 },
    segments: [
      { id: 'performance', label: 'Performance', purpose: SOURCE_PURPOSE.goals, source: 'goals', weight: 45 },
      { id: 'behaviour', label: 'Behaviour', purpose: SOURCE_PURPOSE.competencies, source: 'competencies', weight: 20 },
      { id: 'values', label: 'Values', purpose: SOURCE_PURPOSE.values, source: 'values', weight: 5 },
      { id: 'tasks', label: 'Task delivery', purpose: SOURCE_PURPOSE.tasks, source: 'tasks', weight: 10 },
      { id: 'overall', label: 'Manager judgment', purpose: SOURCE_PURPOSE.overall, source: 'overall', weight: 20 },
    ],
    groups: ['Core', 'Values'],
  },
  {
    name: 'Managers',
    audience: 'manager',
    description: 'For people managers (assigned by grade or when the employee has direct reports).',
    weights: { goals: 40, competencies: 25, values: 5, tasks: 0, attendance: 0, overall: 30 },
    segments: [
      { id: 'performance', label: 'Performance', purpose: SOURCE_PURPOSE.goals, source: 'goals', weight: 40 },
      { id: 'behaviour', label: 'Behaviour & leadership', purpose: SOURCE_PURPOSE.competencies, source: 'competencies', weight: 25 },
      { id: 'values', label: 'Values', purpose: SOURCE_PURPOSE.values, source: 'values', weight: 5 },
      { id: 'overall', label: 'Manager judgment', purpose: SOURCE_PURPOSE.overall, source: 'overall', weight: 30 },
    ],
    groups: ['Core', 'Leadership', 'Values'],
    grades: ['L4', 'M1'],
  },
  {
    name: 'Sales',
    audience: 'sales',
    description: 'Target-heavy review for sales and business development.',
    weights: { goals: 60, competencies: 15, values: 5, tasks: 0, attendance: 0, overall: 20 },
    segments: [
      { id: 'performance', label: 'Performance (targets)', purpose: SOURCE_PURPOSE.goals, source: 'goals', weight: 60 },
      { id: 'behaviour', label: 'Behaviour', purpose: SOURCE_PURPOSE.competencies, source: 'competencies', weight: 15 },
      { id: 'values', label: 'Values', purpose: SOURCE_PURPOSE.values, source: 'values', weight: 5 },
      { id: 'overall', label: 'Manager judgment', purpose: SOURCE_PURPOSE.overall, source: 'overall', weight: 20 },
    ],
    groups: ['Core', 'Sales', 'Values'],
    departments: ['Sales', 'Sales & BD', 'Business Development'],
  },
];

export type TemplateRow = {
  id: string;
  name: string;
  audience: string;
  isDefault: boolean;
  grades: string[];
  departments: string[];
  itemIds: string[];
  weights: any;
  segments?: any;
};

export class PerformanceLibraryService {
  // ─── Competencies & values ───────────────────────────────────────────────

  static async listLibrary(scope: OrgScopeContext) {
    if (!scope.tenantId) return [];
    return prisma.performanceCompetency.findMany({
      where: { tenantId: scope.tenantId },
      orderBy: [{ kind: 'asc' }, { group: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  static async saveItem(scope: OrgScopeContext, id: string | null, data: any) {
    const tenantId = requireTenant(scope);
    const name = String(data.name || '').trim();
    if (name.length < 3) throw new Error('Name is required (at least 3 characters)');
    const kind = data.kind;
    if (!['COMPETENCY', 'VALUE'].includes(kind)) throw new Error('Type must be Competency or Value');
    const payload = {
      name,
      kind,
      description: String(data.description || '').trim() || null,
      group: String(data.group || '').trim() || null,
      status: data.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    };

    const duplicate = await prisma.performanceCompetency.findFirst({
      where: { tenantId, kind, name, ...(id ? { NOT: { id } } : {}) },
    });
    if (duplicate) throw new Error(`"${name}" already exists`);

    if (id) {
      const existing = await prisma.performanceCompetency.findFirst({ where: { id, tenantId } });
      if (!existing) throw new Error('Item not found');
      return prisma.performanceCompetency.update({ where: { id }, data: payload });
    }
    return prisma.performanceCompetency.create({ data: { tenantId, ...payload } });
  }

  static async deleteItem(scope: OrgScopeContext, id: string) {
    const tenantId = requireTenant(scope);
    if (!OBJECT_ID.test(id)) throw new Error('Item not found');
    const item = await prisma.performanceCompetency.findFirst({ where: { id, tenantId } });
    if (!item) throw new Error('Item not found');
    const usedBy = await prisma.reviewTemplate.findFirst({ where: { tenantId, itemIds: { has: id } } });
    if (usedBy) throw new Error(`Used by the template "${usedBy.name}". Remove it there or mark it inactive instead.`);
    return prisma.performanceCompetency.delete({ where: { id } });
  }

  // ─── Templates ───────────────────────────────────────────────────────────

  static async listTemplates(scope: OrgScopeContext) {
    if (!scope.tenantId) return [];
    return prisma.reviewTemplate.findMany({
      where: { tenantId: scope.tenantId },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });
  }

  private static async cleanTemplate(tenantId: string, data: any, id?: string) {
    const name = String(data.name || '').trim();
    if (name.length < 3) throw new Error('Template name is required (at least 3 characters)');

    let segments: RatingSegment[];
    let weights: SectionWeights;
    if (Array.isArray(data.segments) && data.segments.length) {
      const cleaned = validateSegments(data.segments);
      segments = cleaned.segments;
      weights = cleaned.weights;
    } else {
      weights = validateWeights(data.weights);
      segments = weightsToSegments(weights);
    }

    const requested: string[] = Array.isArray(data.itemIds) ? data.itemIds.filter((x: any) => OBJECT_ID.test(String(x))) : [];
    const items = requested.length
      ? await prisma.performanceCompetency.findMany({
          where: { tenantId, id: { in: requested }, status: 'ACTIVE' },
          select: { id: true, kind: true },
        })
      : [];
    if (weights.competencies > 0 && !items.some((i) => i.kind === 'COMPETENCY')) {
      throw new Error('Pick at least one competency for Behaviour, or set that weight to 0');
    }
    if (weights.values > 0 && !items.some((i) => i.kind === 'VALUE')) {
      throw new Error('Pick at least one value, or set the Values weight to 0');
    }

    const duplicate = await prisma.reviewTemplate.findFirst({ where: { tenantId, name, ...(id ? { NOT: { id } } : {}) } });
    if (duplicate) throw new Error(`A template named "${name}" already exists`);

    const list = (v: any) =>
      Array.from(new Set((Array.isArray(v) ? v : []).map((x: any) => String(x).trim()).filter(Boolean))) as string[];

    return {
      name,
      description: String(data.description || '').trim() || null,
      audience: ['office', 'manager', 'sales', 'custom'].includes(data.audience) ? data.audience : 'custom',
      status: data.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      weights,
      segments: segments as any,
      itemIds: items.map((i) => i.id),
      grades: list(data.grades).map((g) => g.toUpperCase()),
      departments: list(data.departments),
    };
  }

  static async saveTemplate(scope: OrgScopeContext, id: string | null, data: any) {
    const tenantId = requireTenant(scope);
    const clean = await this.cleanTemplate(tenantId, data, id || undefined);

    if (id) {
      const existing = await prisma.reviewTemplate.findFirst({ where: { id, tenantId } });
      if (!existing) throw new Error('Template not found');
      if (existing.isDefault && clean.status === 'INACTIVE') throw new Error('The default template cannot be made inactive');
      return prisma.reviewTemplate.update({ where: { id }, data: clean });
    }
    const hasDefault = await prisma.reviewTemplate.findFirst({ where: { tenantId, isDefault: true } });
    return prisma.reviewTemplate.create({ data: { tenantId, ...clean, isDefault: !hasDefault } });
  }

  static async setDefaultTemplate(scope: OrgScopeContext, id: string) {
    const tenantId = requireTenant(scope);
    const tpl = await prisma.reviewTemplate.findFirst({ where: { id, tenantId } });
    if (!tpl) throw new Error('Template not found');
    if (tpl.status !== 'ACTIVE') throw new Error('Only an active template can be the default');
    await prisma.reviewTemplate.updateMany({ where: { tenantId }, data: { isDefault: false } });
    return prisma.reviewTemplate.update({ where: { id }, data: { isDefault: true } });
  }

  static async deleteTemplate(scope: OrgScopeContext, id: string) {
    const tenantId = requireTenant(scope);
    const tpl = await prisma.reviewTemplate.findFirst({ where: { id, tenantId } });
    if (!tpl) throw new Error('Template not found');
    if (tpl.isDefault) throw new Error('Make another template the default before deleting this one');
    // Running reviews keep their own snapshot, so deleting is safe.
    return prisma.reviewTemplate.delete({ where: { id } });
  }

  // ─── Standard library ────────────────────────────────────────────────────

  /** Idempotent: adds any missing standard competencies, values and templates. */
  static async seedStandard(tenantId: string) {
    let itemsCreated = 0;
    let templatesCreated = 0;

    for (const [index, item] of SEED_ITEMS.entries()) {
      const exists = await prisma.performanceCompetency.findFirst({ where: { tenantId, kind: item.kind, name: item.name } });
      if (!exists) {
        await prisma.performanceCompetency.create({ data: { tenantId, ...item, sortOrder: index } });
        itemsCreated++;
      }
    }

    const library = await prisma.performanceCompetency.findMany({ where: { tenantId, status: 'ACTIVE' } });
    const hasDefault = await prisma.reviewTemplate.findFirst({ where: { tenantId, isDefault: true } });

    for (const tpl of SEED_TEMPLATES) {
      const exists = await prisma.reviewTemplate.findFirst({ where: { tenantId, name: tpl.name } });
      if (exists) continue;
      await prisma.reviewTemplate.create({
        data: {
          tenantId,
          name: tpl.name,
          audience: tpl.audience,
          description: tpl.description,
          isDefault: Boolean(tpl.isDefault) && !hasDefault,
          weights: tpl.weights,
          segments: tpl.segments as any,
          itemIds: library.filter((l) => tpl.groups.includes(l.group || '')).map((l) => l.id),
          grades: tpl.grades || [],
          departments: tpl.departments || [],
        },
      });
      templatesCreated++;
    }

    // Backfill segments on older templates that only have weights
    const legacy = await prisma.reviewTemplate.findMany({ where: { tenantId } });
    for (const tpl of legacy) {
      const segs = tpl.segments as any;
      if (Array.isArray(segs) && segs.length) continue;
      const seed = SEED_TEMPLATES.find((s) => s.name === tpl.name);
      await prisma.reviewTemplate.update({
        where: { id: tpl.id },
        data: { segments: (seed?.segments || weightsToSegments(tpl.weights as any)) as any },
      });
    }

    return { itemsCreated, templatesCreated };
  }

  /** Makes sure at least one active template exists (used when a cycle starts). */
  static async ensureTemplates(tenantId: string) {
    const count = await prisma.reviewTemplate.count({ where: { tenantId, status: 'ACTIVE' } });
    if (count === 0) {
      throw new Error('Create at least one active review template before starting a cycle');
    }
  }

  /**
   * Picks the template for an employee:
   * 1. grade code match  2. department match  3. managers (has direct reports)  4. default  5. first active
   */
  static pickTemplate<T extends TemplateRow & { status?: string }>(
    templates: T[],
    emp: { department?: string | null; gradeCode?: string | null; hasReports: boolean }
  ): T | null {
    const active = templates.filter((t) => (t.status || 'ACTIVE') === 'ACTIVE');
    if (!active.length) return null;
    const grade = norm(emp.gradeCode);
    const dept = norm(emp.department);
    if (grade) {
      const byGrade = active.find((t) => t.grades.some((g) => norm(g) === grade));
      if (byGrade) return byGrade;
    }
    if (dept) {
      const byDept = active.find((t) => t.departments.some((d) => norm(d) === dept));
      if (byDept) return byDept;
    }
    if (emp.hasReports) {
      const manager = active.find((t) => t.audience === 'manager');
      if (manager) return manager;
    }
    return active.find((t) => t.isDefault) || active[0];
  }
}
