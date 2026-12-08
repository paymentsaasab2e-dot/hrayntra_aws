import { performance } from 'perf_hooks';

const { runWithTenantContext, prisma } = await import('../src/config/prisma.js');
const {
  clientService,
  mergeDuplicateClientsByCompanyName,
} = await import('../src/modules/client/client.service.js');

function stats(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const p = (q) => s[Math.min(s.length - 1, Math.round(q * (s.length - 1)))];
  return {
    n: s.length,
    min: Math.round(s[0]),
    med: Math.round(p(0.5)),
    p95: Math.round(p(0.95)),
    max: Math.round(s[s.length - 1]),
  };
}

const mkReq = (userId, query = {}) => ({
  user: {
    id: userId,
    permissions: ['all', 'clients_read', 'view_clients', 'view_all_clients'],
    isSuperAdmin: true,
    systemRole: { roleName: 'Super Admin' },
  },
  userWithPermissions: {
    permissions: ['all', 'clients_read', 'view_clients', 'view_all_clients'],
    isSuperAdmin: true,
  },
  query: { page: '1', limit: '25', ...query },
  headers: {},
});

for (const ten of ['inf01', 'tes01']) {
  await runWithTenantContext(ten, async () => {
    const u = await prisma.user.findFirst({
      where: { isActive: true },
      select: { id: true, email: true, role: true },
    });

    const samples = await prisma.client.findMany({
      where: { isDeleted: { not: true } },
      take: 5,
      select: {
        id: true,
        companyName: true,
        createdInRecruitment: true,
        recruitmentEnabled: true,
        status: true,
        assignedToId: true,
        createdById: true,
      },
    });

    const tMerge = performance.now();
    const mergeResult = await mergeDuplicateClientsByCompanyName();
    const mergeMs = Math.round(performance.now() - tMerge);

    const variants = [
      { label: 'default', query: {} },
      { label: 'status_all', query: { status: 'all' } },
      { label: 'recruitment', query: { recruitmentEnabled: 'true' } },
      { label: 'includeSystem', query: { includeSystem: 'true', status: 'all' } },
      { label: 'leadFields', query: { includeLeadFields: 'true', status: 'all' } },
      { label: 'contacts', query: { includeContacts: 'true', status: 'all' } },
    ];

    const results = {};
    for (const v of variants) {
      const req = mkReq(u.id, v.query);
      await clientService.getAll(req);
      const times = [];
      let last = null;
      for (let i = 0; i < 8; i += 1) {
        const t0 = performance.now();
        last = await clientService.getAll(req);
        times.push(performance.now() - t0);
      }
      results[v.label] = {
        warm: stats(times),
        total: last?.pagination?.total ?? last?.total ?? null,
        n: Array.isArray(last?.data) ? last.data.length : null,
        keys: last ? Object.keys(last).slice(0, 12) : [],
        sample: last?.data?.[0]
          ? {
              id: last.data[0].id,
              name: last.data[0].companyName,
              counts: last.data[0]._count,
            }
          : null,
      };
    }

    console.log(
      JSON.stringify({
        tenant: ten,
        user: u,
        mergeMs,
        mergeResult,
        samples,
        results,
      }),
    );
  });
}
