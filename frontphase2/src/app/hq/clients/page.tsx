'use client';

/**
 * HQ Clients — Phase 2 list chrome + ClientDetailsDrawer,
 * data stored only in headquarters DB via /hq/companies.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { matchesQuickSearch, buildQuickSearchHaystack } from '@/lib/quickSearch';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  BadgeInfo,
  Briefcase,
  Building2,
  Download,
  Flame,
  FolderOpen,
  MoreVertical,
  Plus,
  RefreshCcw,
  Search,
  Upload,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { ClientDetailsDrawer } from '@/components/drawers/ClientDetailsDrawer';
import { HqCrmEmbed } from '@/components/hq/HqCrmEmbed';
import {
  HqLeadProductLineBadges,
  HqProductLineDrawerBar,
  HqProductLinePickerModal,
  resolveHqLeadProductLines,
  withHqProductLine,
  type HqProductLine,
} from '@/components/hq/HqProductLinePicker';
import { SummaryCard, SummaryCardSkeleton, type SummaryCardColor } from '@/components/ui/SummaryCard';
import { PH2_KPI_ROW_CLASS } from '@/components/layout/Ph2ModulePageLayout';
import {
  HQ_HEADER_PILL,
  HQ_HEADER_PILL_PRIMARY,
  HQ_PAGE_HEADER_BRAND_CLASS,
  HQ_PAGE_HEADER_ICON_TILE_CLASS,
  HQ_PAGE_HEADER_TITLE_CLASS,
  HQ_TABLE_BODY_SCROLL_CLASS,
  HQ_TABLE_CARD_CLASS,
  HQ_TABLE_CLASS,
  HQ_TOOLBAR_ROW_CLASS,
  PH2_PAGE_HEADER_CLASS,
} from '@/components/hq/HqModulePageLayout';
import { TableBrandAvatar } from '@/components/ui/TableBrandAvatar';
import {
  HQ_COMPANY_STATUS_LABELS,
  HQ_COMPANY_STATUS_STYLES,
  type HqCompanyScore,
  type HqCompanyStatus,
} from '../company/hqCompaniesData';
import {
  CreateTenantModal,
  emptyProvisionTenantForm,
  provisionFormFromCompany,
  type ProvisionTenantFormData,
} from '@/components/hq/CreateTenantModal';
import {
  CompanyProvisionPaymentActions,
  isCompanyProvisionPaid,
} from '@/components/hq/CompanyProvisionPaymentActions';
import {
  apiHqApproveCompanyTenant,
  apiHqCreateCompany,
  apiHqDeleteCompany,
  apiHqListCompanies,
  apiHqSaveCompanyProvisionDraft,
  apiHqUpdateCompany,
  type CreateClientData,
  type HqCompanyApiRow,
  type HqCompanyStats,
  type HqLeadStorageInfo,
} from '@/lib/api';
import { mapHqCompanyToBackendClient, mapHqCompanyToClient } from '@/app/hq/hqCompanyToClient';
import { requestConfirm } from '@/lib/appDialog';

type ClientTab = 'all' | 'active' | 'on-hold' | 'inactive' | 'hot';

function ScoreBadge({ score }: { score: HqCompanyScore }) {
  if (score === 'Hot') {
    return (
      <span className="inline-flex rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700 ring-1 ring-rose-200">
        Hot
      </span>
    );
  }
  if (score === 'Warm') {
    return (
      <span className="inline-flex rounded-full bg-slate-900 px-2.5 py-0.5 text-[11px] font-bold text-white">
        Warm
      </span>
    );
  }
  return (
    <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600 ring-1 ring-slate-200">
      Cold
    </span>
  );
}

function StatusBadge({ status }: { status: HqCompanyStatus }) {
  const label = HQ_COMPANY_STATUS_LABELS[status].toUpperCase();
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-black tracking-wide ring-1 ${HQ_COMPANY_STATUS_STYLES[status]}`}
    >
      {label}
    </span>
  );
}

const EMPTY_STATS: HqCompanyStats = {
  total: 0,
  active: 0,
  inactive: 0,
  onHold: 0,
  closed: 0,
  followUpsToday: 0,
};

export default function HqClientsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const highlightClientId =
    searchParams.get('clientId') || searchParams.get('client') || searchParams.get('company');
  const pathname = usePathname();

  const [companies, setCompanies] = useState<HqCompanyApiRow[]>([]);
  const [stats, setStats] = useState<HqCompanyStats>(EMPTY_STATS);
  const [storage, setStorage] = useState<HqLeadStorageInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ClientTab>('all');
  const [search, setSearch] = useState('');
  const [productLinePickerOpen, setProductLinePickerOpen] = useState(false);
  const [addProductLine, setAddProductLine] = useState<HqProductLine | null>(null);
  const [createDrawerOpen, setCreateDrawerOpen] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [selectedClientDrawerMode, setSelectedClientDrawerMode] = useState<'view' | 'edit'>('view');
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [provisionData, setProvisionData] = useState<ProvisionTenantFormData>(emptyProvisionTenantForm());
  const [provisionLoading, setProvisionLoading] = useState(false);
  const [approveLoadingId, setApproveLoadingId] = useState<string | null>(null);

  const loadCompanies = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const result = await apiHqListCompanies();
      const d = result.data;
      setCompanies(d?.companies ?? []);
      setStats(d?.stats ?? EMPTY_STATS);
      setStorage(d?.storage ?? null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load HQ clients');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCompanies();
  }, [loadCompanies]);

  // If we arrive here with `?clientId=...` immediately after converting a lead,
  // Next.js may keep this page mounted while only the search params change.
  // Ensure the newly converted client is present in the list.
  useEffect(() => {
    if (!highlightClientId) return;
    if (loading) return;
    if (companies.some((company) => company.id === highlightClientId)) return;
    void loadCompanies();
  }, [highlightClientId, loading, companies, loadCompanies]);

  useEffect(() => {
    if (!highlightClientId || loading || companies.length === 0) return;
    const match = companies.find((company) => company.id === highlightClientId);
    if (match) {
      setCreateDrawerOpen(false);
      setSelectedClientId(match.id);
      setSelectedClientDrawerMode('view');
      const sp = new URLSearchParams(searchParams.toString());
      sp.delete('clientId');
      sp.delete('client');
      sp.delete('company');
      const qs = sp.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    }
  }, [highlightClientId, loading, companies, router, pathname, searchParams]);

  const clearDrawerQuery = useCallback(() => {
    const sp = new URLSearchParams(searchParams.toString());
    sp.delete('clientId');
    sp.delete('client');
    sp.delete('company');
    const qs = sp.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [router, pathname, searchParams]);

  const tabCounts = useMemo(() => {
    let active = 0;
    let onHold = 0;
    let inactive = 0;
    let hot = 0;
    for (const c of companies) {
      if (c.status === 'active') active += 1;
      else if (c.status === 'on_hold') onHold += 1;
      else if (c.status === 'inactive' || c.status === 'closed') inactive += 1;
      if (c.score === 'Hot') hot += 1;
    }
    return {
      all: companies.length || stats.total,
      active: active || stats.active,
      'on-hold': onHold || stats.onHold,
      inactive: inactive || stats.inactive + stats.closed,
      hot,
    };
  }, [companies, stats]);

  const filteredCompanies = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companies.filter((company) => {
      if (activeTab === 'active' && company.status !== 'active') return false;
      if (activeTab === 'on-hold' && company.status !== 'on_hold') return false;
      if (
        activeTab === 'inactive' &&
        company.status !== 'inactive' &&
        company.status !== 'closed'
      ) {
        return false;
      }
      if (activeTab === 'hot' && company.score !== 'Hot') return false;
      if (!q) return true;
      return (
        matchesQuickSearch(buildQuickSearchHaystack(company.name, company.contact, company.owner, company.email, company.industry), q)
      );
    });
  }, [activeTab, search, companies]);

  const selectedClient = useMemo(() => {
    if (!selectedClientId) return null;
    const row = companies.find((c) => c.id === selectedClientId);
    return row ? mapHqCompanyToClient(row) : null;
  }, [selectedClientId, companies]);

  const handleCreateClientOverride = async (data: CreateClientData) => {
    const result = await apiHqCreateCompany(
      withHqProductLine(
        {
          ...data,
          directorName: (data as CreateClientData & { directorName?: string }).directorName,
          formSchema: 'phase2',
        },
        addProductLine,
      ) as CreateClientData & {
        directorName?: string;
        formSchema?: string;
        hqProductLine?: HqProductLine;
      },
    );
    const created = result.data?.company;
    if (!created) return null;
    return mapHqCompanyToBackendClient(created);
  };

  const handleUpdateClientOverride = async (clientId: string, data: Record<string, unknown>) => {
    const result = await apiHqUpdateCompany(clientId, {
      ...data,
      formSchema: 'phase2',
    });
    const updated = result.data?.company;
    if (!updated) return null;
    setCompanies((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    return mapHqCompanyToBackendClient(updated);
  };

  const handleDeleteClient = async (clientId: string) => {
    const ok = await requestConfirm('Delete this HQ client? This cannot be undone.', {
      tone: 'warning',
      title: 'Delete client',
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
    });
    if (!ok) return;
    try {
      await apiHqDeleteCompany(clientId);
      setSelectedClientId(null);
      setCreateDrawerOpen(false);
      await loadCompanies();
      toast.success('Client deleted');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete client');
    }
  };

  const selectedCompanyRow = useMemo(() => {
    if (!selectedClientId) return null;
    return companies.find((c) => c.id === selectedClientId) || null;
  }, [selectedClientId, companies]);

  const openCreateUserFromClient = (company: HqCompanyApiRow) => {
    if (company.tenantDbName) {
      toast.error(`Client already linked to tenant ${company.tenantDbName}`);
      return;
    }
    setProvisionData(provisionFormFromCompany(company));
    setSelectedClientId(null);
    setCreateUserOpen(true);
  };

  const patchCompany = useCallback((next: HqCompanyApiRow) => {
    setCompanies((prev) => prev.map((c) => (c.id === next.id ? { ...c, ...next } : c)));
  }, []);

  const handleApproveTenant = async (companyId: string) => {
    const company = companies.find((c) => c.id === companyId);
    if (!isCompanyProvisionPaid(company)) {
      toast.error('Client must pay the package first. Use Pay link / Mark paid on Company, then Approve.');
      return;
    }
    const ok = await requestConfirm(
      'Payment received. Approve Create user and provision this tenant? They will receive login credentials.',
      {
        tone: 'info',
        title: 'Approve tenant',
        confirmLabel: 'Approve',
        cancelLabel: 'Cancel',
      },
    );
    if (!ok) return;
    setApproveLoadingId(companyId);
    try {
      const res = await apiHqApproveCompanyTenant(companyId);
      toast.success(
        `Tenant approved${res.data?.tenantDbName ? `: ${res.data.tenantDbName}` : ''}. Login is now enabled.`,
      );
      await loadCompanies();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to approve tenant');
    } finally {
      setApproveLoadingId(null);
    }
  };

  const handleCreateUserDraftSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!provisionData.companyId) {
      toast.error('Select an HQ client/company');
      return;
    }
    if (provisionData.enabledModules.length === 0) {
      toast.error('Select at least one CRM or Recruitment tab');
      return;
    }
    if (!provisionData.password || provisionData.password.length < 8) {
      toast.error('Password must be at least 8 characters');
      return;
    }
    const companyId = provisionData.companyId;
    setProvisionLoading(true);
    try {
      const maxUsers = provisionData.maxUsers ? Number(provisionData.maxUsers) : null;
      const maxJobs = provisionData.maxJobs ? Number(provisionData.maxJobs) : null;
      await apiHqSaveCompanyProvisionDraft(companyId, {
        name: provisionData.name.trim(),
        organizationName: provisionData.organizationName.trim() || provisionData.name.trim(),
        email: provisionData.email.trim().toLowerCase(),
        loginId: provisionData.loginId.trim(),
        password: provisionData.password,
        organizationType: provisionData.organizationType,
        productLine: provisionData.productLine,
        enabledModules: provisionData.enabledModules,
        phase1CommonPoolEnabled: provisionData.phase1CommonPoolEnabled !== false,
        billingCycle: provisionData.billingCycle,
        planStartDate: provisionData.planStartDate || undefined,
        planEndDate: provisionData.planEndDate || undefined,
        companyId,
        plan: {
          name: provisionData.planName,
          billingCycle: provisionData.billingCycle,
          planStartDate: provisionData.planStartDate || undefined,
          planEndDate: provisionData.planEndDate || undefined,
          ...(provisionData.customPrice ? { price: provisionData.customPrice } : {}),
          ...(maxUsers ? { maxUsers } : {}),
          ...(maxJobs ? { maxJobs } : {}),
          ...(provisionData.coins ? { coins: Number(provisionData.coins) || 0 } : {}),
        },
      });
      setCreateUserOpen(false);
      setProvisionData(emptyProvisionTenantForm());
      toast.success('Create user submitted for approval — Approve on Clients or Companies to enable login');
      await loadCompanies();
      setSelectedClientId(companyId);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to submit Create user');
    } finally {
      setProvisionLoading(false);
    }
  };

  const exportCsv = () => {
    if (filteredCompanies.length === 0) {
      toast.error('Nothing to export');
      return;
    }
    const header = ['Client', 'Contact', 'Interested in', 'Industry', 'Score', 'Owner', 'Status', 'Next Follow-up'];
    const body = filteredCompanies.map((c) =>
      [
        c.name,
        c.contact || '',
        resolveHqLeadProductLines(c)
          .map((line) => (line === 'recruitment' ? 'Recruitment' : 'CRM'))
          .join(' + ') || '',
        c.industry || '',
        c.score,
        c.owner || '',
        HQ_COMPANY_STATUS_LABELS[c.status],
        c.nextFollowUp || '',
      ]
        .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
        .join(','),
    );
    const csv = [header.join(','), ...body].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hq-clients-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredCompanies.length} client${filteredCompanies.length === 1 ? '' : 's'}`);
  };

  const statusCards: Array<{
    id: ClientTab;
    label: string;
    count: number;
    color: SummaryCardColor;
    icon: React.ReactNode;
  }> = [
    {
      id: 'all',
      label: 'All Clients',
      count: tabCounts.all,
      color: 'indigo',
      icon: <FolderOpen size={16} strokeWidth={2.35} />,
    },
    {
      id: 'active',
      label: 'Active',
      count: tabCounts.active,
      color: 'blue',
      icon: <Users size={16} strokeWidth={2.35} />,
    },
    {
      id: 'on-hold',
      label: 'On Hold',
      count: tabCounts['on-hold'],
      color: 'orange',
      icon: <Briefcase size={16} strokeWidth={2.35} />,
    },
    {
      id: 'inactive',
      label: 'Inactive',
      count: tabCounts.inactive,
      color: 'gray',
      icon: <BadgeInfo size={16} strokeWidth={2.35} />,
    },
    {
      id: 'hot',
      label: 'Hot',
      count: tabCounts.hot,
      color: 'purple',
      icon: <Flame size={16} strokeWidth={2.35} />,
    },
  ];

  return (
    <HqCrmEmbed>
      <div className="ph2-page-shell flex h-[100dvh] w-full flex-col overflow-hidden text-slate-900">

        <HqProductLinePickerModal
          open={productLinePickerOpen}
          title="Add Client — choose workspace"
          subtitle="Pick CRM or Recruitment first (Phase 2 modules). Then fill the client form."
          value={addProductLine}
          onClose={() => setProductLinePickerOpen(false)}
          onSelect={(line) => {
            setAddProductLine(line);
            setProductLinePickerOpen(false);
            setSelectedClientId(null);
            setCreateDrawerOpen(true);
          }}
        />

        {createDrawerOpen && addProductLine ? (
          <HqProductLineDrawerBar
            value={addProductLine}
            onChange={setAddProductLine}
            entityLabel="client"
          />
        ) : null}

        <CreateTenantModal
          open={createUserOpen}
          onClose={() => {
            if (provisionLoading) return;
            setCreateUserOpen(false);
            setProvisionData(emptyProvisionTenantForm());
          }}
          data={provisionData}
          onChange={setProvisionData}
          onSubmit={handleCreateUserDraftSubmit}
          isLoading={provisionLoading}
          lockCompany
          title="Create user"
          subtitle="Prefilled from this client. Submit for approval — login is created only after Approve."
          submitLabel="Submit for approval"
        />

        {(createDrawerOpen || selectedClient) && (
          <ClientDetailsDrawer
            client={createDrawerOpen ? null : selectedClient}
            isAddMode={createDrawerOpen}
            initialMode={selectedClientDrawerMode}
            onClose={() => {
              setCreateDrawerOpen(false);
              setSelectedClientId(null);
              setSelectedClientDrawerMode('view');
              setAddProductLine(null);
              clearDrawerQuery();
            }}
            createClientOverride={handleCreateClientOverride}
            updateClientOverride={handleUpdateClientOverride}
            onDelete={handleDeleteClient}
            onCreateTenant={
              createDrawerOpen ||
              selectedCompanyRow?.tenantDbName ||
              selectedCompanyRow?.provisionStatus === 'rejected'
                ? undefined
                : (clientId) => {
                    const company = companies.find((item) => item.id === clientId);
                    if (company) openCreateUserFromClient(company);
                  }
            }
            onApproveTenant={
              !createDrawerOpen &&
              selectedCompanyRow?.provisionStatus === 'pending_approval' &&
              !selectedCompanyRow?.tenantDbName &&
              isCompanyProvisionPaid(selectedCompanyRow)
                ? (clientId) => void handleApproveTenant(clientId)
                : undefined
            }
            approveTenantLoading={Boolean(
              selectedClientId && approveLoadingId === selectedClientId,
            )}
            onResendForApproval={
              !createDrawerOpen &&
              selectedCompanyRow?.provisionStatus === 'rejected' &&
              !selectedCompanyRow?.tenantDbName
                ? (clientId) => {
                    const company = companies.find((item) => item.id === clientId);
                    if (company) openCreateUserFromClient(company);
                  }
                : undefined
            }
            onClientCreated={async () => {
              setCreateDrawerOpen(false);
              setAddProductLine(null);
              await loadCompanies();
              toast.success('HQ client created successfully');
            }}
            onClientUpdated={(patch) => {
              setCompanies((prev) =>
                prev.map((item) =>
                  item.id === patch.id
                    ? {
                        ...item,
                        name: patch.name || item.name,
                        industry: patch.industry || item.industry,
                        location: patch.location || item.location,
                        servicesNeeded: patch.servicesNeeded || item.servicesNeeded,
                        expectedBusinessValue:
                          patch.expectedBusinessValue || item.expectedBusinessValue,
                        leadStatus: patch.leadStatus || item.leadStatus,
                        website: patch.website || item.website,
                        country: patch.country || item.country,
                        city: patch.city || item.city,
                        state: patch.state || item.state,
                        emails: patch.emails || item.emails,
                        phones: patch.phones || item.phones,
                        logo: patch.logo !== undefined ? patch.logo || '' : item.logo,
                      }
                    : item,
                ),
              );
            }}
          />
        )}

        <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="hry-aurora" aria-hidden />
          <header className={PH2_PAGE_HEADER_CLASS}>
            <div className={HQ_PAGE_HEADER_BRAND_CLASS}>
              <div className={HQ_PAGE_HEADER_ICON_TILE_CLASS}>
                <Building2 className="h-5 w-5" strokeWidth={2.2} />
              </div>
              <div className="min-w-0">
                <h1 className={HQ_PAGE_HEADER_TITLE_CLASS}>Clients</h1>
                {storage ? (
                  <p className="mt-1 text-[10px] font-medium text-slate-500">
                    HQ · {storage.database}/{storage.collection} · converted leads appear here and under Companies
                  </p>
                ) : (
                  <p className="mt-1 text-[10px] font-medium text-slate-500">
                    Converted leads become clients here and companies for provisioning
                  </p>
                )}
              </div>
            </div>
            <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => void loadCompanies()}
                disabled={loading}
                className={HQ_HEADER_PILL}
                title="Refresh"
              >
                <RefreshCcw size={16} strokeWidth={2.25} className={loading ? 'animate-spin' : ''} />
              </button>
              <button type="button" onClick={exportCsv} className={HQ_HEADER_PILL}>
                <Download size={16} strokeWidth={2.25} />
                <span className="hidden sm:inline">Export</span>
              </button>
              <button
                type="button"
                onClick={() => toast.message('CSV import for HQ clients is coming soon')}
                className={HQ_HEADER_PILL}
              >
                <Upload size={16} strokeWidth={2.25} />
                <span className="hidden sm:inline">Import</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedClientId(null);
                  setCreateDrawerOpen(false);
                  setProductLinePickerOpen(true);
                }}
                className={HQ_HEADER_PILL_PRIMARY}
              >
                <Plus size={16} className="text-white" strokeWidth={2.5} />
                <span className="hidden sm:inline">Add Client</span>
              </button>
            </div>
          </header>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-2 py-1.5 sm:px-3 sm:py-2 lg:px-4">
            {loadError ? (
              <div className="mb-4 shrink-0 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                {loadError}
                <button
                  type="button"
                  onClick={() => void loadCompanies()}
                  className="ml-2 font-semibold underline"
                >
                  Retry
                </button>
              </div>
            ) : null}

            <div className={PH2_KPI_ROW_CLASS}>
              {loading
                ? (['indigo', 'blue', 'orange', 'gray', 'purple'] as SummaryCardColor[]).map(
                    (color, i) => <SummaryCardSkeleton key={i} color={color} />,
                  )
                : statusCards.map((card) => (
                    <SummaryCard
                      key={card.id}
                      label={card.label}
                      count={card.count}
                      color={card.color}
                      icon={card.icon}
                      active={activeTab === card.id}
                      onClick={() => setActiveTab(card.id)}
                    />
                  ))}
            </div>

            <div className="mb-0 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
              <div className={HQ_TOOLBAR_ROW_CLASS}>
                <div className="relative min-w-[14rem] max-w-md shrink-0 grow basis-[14rem] sm:basis-[18rem]">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#7864ff]/80"
                    size={16}
                    strokeWidth={2.25}
                  />
                  <input
                    type="text"
                    placeholder="Search clients by name, contact, or owner..."
                    className="h-9 w-full rounded-full border border-white/70 bg-white/80 pl-10 pr-3 text-xs text-slate-800 placeholder:text-slate-400 transition-all focus:border-[#3867FF]/40 focus:outline-none focus:ring-2 focus:ring-[#3867FF]/25"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
              </div>

              <section className={HQ_TABLE_CARD_CLASS}>
              <div className={HQ_TABLE_BODY_SCROLL_CLASS}>
                <table className={HQ_TABLE_CLASS} aria-label="Clients">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <th className="min-w-[11rem]">Client</th>
                      <th>Contact</th>
                      <th>Interested in</th>
                      <th>Industry</th>
                      <th>Score</th>
                      <th>Owner</th>
                      <th>Status</th>
                      <th>Next Follow-up</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100/80">
                    {loading ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-12 text-center text-sm text-slate-500">
                          Loading HQ clients…
                        </td>
                      </tr>
                    ) : filteredCompanies.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-16 text-center">
                          <div className="mx-auto flex max-w-sm flex-col items-center">
                            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-500/20 text-blue-600">
                              <Building2 className="h-8 w-8" strokeWidth={2} />
                            </div>
                            <h3 className="text-base font-bold text-slate-900 mb-1">
                              {companies.length === 0 ? 'No clients added yet' : 'No matching clients'}
                            </h3>
                            <p className="text-slate-500 text-sm mb-5">
                              {companies.length === 0
                                ? 'Start building your HQ pipeline by adding your first client.'
                                : 'Try adjusting search or clear the status filter.'}
                            </p>
                            {companies.length === 0 ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedClientId(null);
                                  setCreateDrawerOpen(false);
                                  setProductLinePickerOpen(true);
                                }}
                                className={`${HQ_HEADER_PILL_PRIMARY} px-5`}
                              >
                                <Plus className="h-4 w-4" strokeWidth={2.5} /> Create Client
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredCompanies.map((company) => {
                        const productLines = resolveHqLeadProductLines(company);
                        return (
                        <tr
                          key={company.id}
                          onClick={() => {
                            setCreateDrawerOpen(false);
                            setSelectedClientDrawerMode('view');
                            setSelectedClientId(company.id);
                          }}
                          className={`cursor-pointer group transition-colors duration-200 ${
                            selectedClientId === company.id
                              ? 'bg-blue-50/70 hover:bg-blue-50/85'
                              : 'even:bg-slate-50/35 hover:bg-indigo-50/45'
                          }`}
                        >
                          <td className="px-3 sm:px-4 py-2 min-w-[11rem] align-middle">
                            <div className="flex items-center gap-2">
                              <TableBrandAvatar
                                name={company.name}
                                size="sm"
                                showStatusDot={company.status === 'active'}
                                statusDotTitle={`Client: ${HQ_COMPANY_STATUS_LABELS[company.status]}`}
                              />
                              <div className="min-w-0">
                                <span className="block text-xs font-semibold text-slate-900 truncate">
                                  {company.name}
                                </span>
                                <div className="mt-0.5 flex flex-wrap gap-1">
                                  {company.provisionStatus === 'pending_approval' &&
                                  !company.tenantDbName ? (
                                    <span className="inline-flex rounded-full bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-800 ring-1 ring-amber-200">
                                      Pending approval
                                    </span>
                                  ) : null}
                                  {company.provisionStatus === 'rejected' && !company.tenantDbName ? (
                                    <span className="inline-flex rounded-full bg-rose-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-rose-700 ring-1 ring-rose-200">
                                      Rejected
                                    </span>
                                  ) : null}
                                  {company.tenantDbName ? (
                                    <span className="inline-flex rounded-full bg-sky-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-sky-800 ring-1 ring-sky-200">
                                      Tenant live
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 sm:px-4 py-2">
                            <div className="text-xs font-medium text-slate-800 truncate">
                              {company.contact || '—'}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {company.email || company.phone || '—'}
                            </div>
                          </td>
                          <td className="px-3 sm:px-4 py-2">
                            <HqLeadProductLineBadges lines={productLines} />
                          </td>
                          <td className="px-3 sm:px-4 py-2 text-xs text-slate-600">
                            {company.industry || '—'}
                          </td>
                          <td className="px-3 sm:px-4 py-2">
                            <ScoreBadge score={company.score} />
                          </td>
                          <td className="px-3 sm:px-4 py-2 text-xs text-slate-600">
                            {company.owner || 'Unassigned'}
                          </td>
                          <td className="px-3 sm:px-4 py-2">
                            <StatusBadge status={company.status} />
                          </td>
                          <td className="px-3 sm:px-4 py-2 text-xs text-slate-600">
                            {company.nextFollowUp || '—'}
                          </td>
                          <td className="px-3 sm:px-4 py-2 text-right">
                            <div className="inline-flex items-center justify-end gap-1">
                              {company.provisionStatus === 'pending_approval' &&
                              !company.tenantDbName ? (
                                <>
                                  <CompanyProvisionPaymentActions
                                    company={company}
                                    onUpdated={patchCompany}
                                    compact
                                  />
                                  {isCompanyProvisionPaid(company) ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void handleApproveTenant(company.id);
                                      }}
                                      disabled={approveLoadingId === company.id}
                                      className="rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
                                    >
                                      {approveLoadingId === company.id ? '…' : 'Approve'}
                                    </button>
                                  ) : null}
                                </>
                              ) : null}
                              {company.provisionStatus === 'rejected' && !company.tenantDbName ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openCreateUserFromClient(company);
                                  }}
                                  className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                                >
                                  Resend for approval
                                </button>
                              ) : null}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setCreateDrawerOpen(false);
                                  setSelectedClientDrawerMode('edit');
                                  setSelectedClientId(company.id);
                                }}
                                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                                aria-label={`Edit ${company.name}`}
                              >
                                <MoreVertical className="h-4 w-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              </section>
            </div>
          </div>
        </main>
      </div>
    </HqCrmEmbed>
  );
}
