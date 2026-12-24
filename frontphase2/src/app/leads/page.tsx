'use client';

import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import nextDynamic from 'next/dynamic';
import { SHOW_TABLE_ROW_EDIT_ICON } from '../../constants/tableUi';
import {
  Plus,
  Upload,
  Download,
  Search,
  Pencil,
  UserPlus,
  CheckCircle,
  XCircle,
  Phone,
  Target,
  Trash2,
  Check,
  BadgeCheck,
  X,
  Inbox,
  Loader2,
  RefreshCcw,
  Share2,
  Sparkles,
  Lock,
  GitMerge,
  ChevronDown,
} from 'lucide-react';
import { HeaderMore } from '../../components/HeaderMore';
import { useAiCoinGate } from '../../components/coins/AiCoinGate';
import {
  buildLeadSearchHaystack,
  buildLeadsListApiParams,
  isLeadDuplicateCopyName,
  LEAD_SMART_SEARCH_FIELD_GUIDE,
  LEADS_SMART_SEARCH_EXAMPLES,
  parseLeadsSmartSearchPrompt,
} from './leadsSmartSearch';
import {
  SmartSearchPromptPanel,
  SmartSearchToggleButton,
} from '../../components/smart-search/SmartSearchToolbar';
import { useSmartSearch } from '../../hooks/useSmartSearch';
import { useDebouncedValue } from '../../hooks/useListRequestGate';
import { mapAiToLeadsResult, parseSmartSearchWithAi } from '../../lib/smart-search/aiParser';
import { keywordChipClass } from '../../lib/smart-search/core';
import { matchesQuickSearch } from '../../lib/quickSearch';
import { downloadCsv } from '../../utils/csv';
import { buildLeadsCsvColumns, LEADS_EXPORT_COLUMNS } from '../../lib/leadsExportColumns';
import { ExportColumnsModal } from '../../components/export/ExportColumnsModal';
import { formatDateDMY } from '../../utils/dateDisplay';
import { useFormatTableLocationCell } from '../../components/table/LocationColumnHeader';
import { extractAuditMeta } from '../../utils/auditMeta';
import { TableAuditColumnHeader, TableAuditCell } from '../../components/table/TableAuditCell';
import { formatDirectorDisplay } from '../../constants/salutations';
import { formatContactListDisplay, normalizeContactList } from '../../lib/contact-channels';
import { AssigneeAvatars } from './AssigneeAvatars';
import { SourceCell } from './SourceCell';
import { isLeadSource, LEAD_SOURCE_OPTIONS } from '../../components/drawers/LeadSourceFields';
import { LeadImportDrawer } from '../../components/drawers/LeadImportDrawer';
import { ShareLeadFormMemberModal } from '../../components/leads/ShareLeadFormMemberModal';
import { LeadFormAccessButton } from '../../components/leads/LeadFormAccessPopup';
import { MergeLeadsModal } from '../../components/leads/MergeLeadsModal';
import ModuleRecycleBinDrawer from '../../components/ModuleRecycleBinDrawer';
import PaginationAll from '../../components/PaginationAll';
import type { Lead, LeadStatus, Priority } from './types';
import {
  apiGetLeads,
  apiGetLead,
  apiGetLeadStatusCatalog,
  apiUpdateLead,
  apiDeleteLead,
  apiBulkUpdateLeads,
  apiBulkDeleteLeads,
  apiConvertLeadToClient,
  apiSubmitLeadConversionRequest,
  apiGetLeadConversionCapabilities,
  apiGetLeadAssignableMembers,
  apiGetLeadPublicFormLink,
  type BackendLead,
  type BackendUser,
  type ConvertLeadToClientData,
  type CrmAssignableMember,
} from '../../lib/api';
import { getActiveOrgUnitId } from '../../lib/org/orgWorkspaceStorage';
import { formatAssigneeDisplayName } from '../../lib/assigneeDisplay';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { DRAWER_QUERY, readDrawerQuery, useBindDrawerQuery } from '../../lib/drawerUrlState';
import { toast } from 'sonner';
import { splitDateTimeForDisplay } from '../../utils/formatLeadDateTime';
import { usePermissions } from '../../hooks/usePermissions';
import { useWorkspaceEntityAlerts } from '../../hooks/useWorkspaceEntityAlerts';
import { WorkspaceAlertTableCell, WorkspaceAlertTableHeader } from '../../components/ai/WorkspaceAlertTableCell';
import { useLeadConversionStatuses } from '../../hooks/useLeadConversionStatuses';
import { canInitiateSentRequest } from '../../lib/sentRequestStatus';
import { usePageAutoRefresh } from '../../hooks/usePageAutoRefresh';
import { TableSkeleton } from '../../components/ui/Skeleton';
import { SummaryCard, SummaryCardSkeleton, type SummaryCardColor } from '../../components/ui/SummaryCard';
import { PH2_KPI_ROW_CLASS } from '../../components/layout/Ph2ModulePageLayout';
import {
  PH2_DENSE_ROW_FIT,
  PH2_FIT_ROW_TABLE_CLASS,
  Ph2TableRefreshingOverlay,
  useFitVisibleTableRows,
} from '../../components/layout/ph2FitVisibleTableRows';
import { ShowSummaryCardsButton } from '../../components/layout/ShowSummaryCardsButton';
import { TableBrandAvatar } from '../../components/ui/TableBrandAvatar';
import { TABLE_PAGE_SIZE_OPTIONS, type TablePageSize } from '../../constants/tablePagination';
import { resolveListPaginationTotal } from '../../lib/listPaginationTotal';
import { requestError } from '../../lib/appDialog';
import type { CsvColumn } from '../../utils/csv';
import { SearchableToolbarFilterSelect } from '../../components/forms/SearchableToolbarFilterSelect';
import { TableColumnsMenu } from '../../components/table/TableColumnsMenu';
import {
  usePersistedColumnVisibility,
  useTenantScopedStringArray,
} from '../../hooks/usePersistedColumnVisibility';
import { LEAD_TABLE_COLUMNS } from '../../lib/tableColumns/moduleTableColumns';

const LeadDetailsDrawer = nextDynamic(
  () => import('../../components/drawers/LeadDetailsDrawer').then((mod) => ({ default: mod.LeadDetailsDrawer })),
  { ssr: false, loading: () => null }
);

const LEADS_FILTER_SELECT =
  'h-8 sm:h-9 shrink-0 rounded-full border border-white/70 bg-white/80 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-[#3867FF]/25 focus:border-[#3867FF]/40 cursor-pointer hover:border-[#7864FF]/30 hover:bg-white';
const LEADS_HEADER_PILL =
  'hry-btn-glass inline-flex h-8 w-8 sm:h-9 sm:w-auto shrink-0 items-center justify-center gap-1.5 rounded-full px-0 sm:px-3.5 text-xs font-semibold active:scale-[0.98]';
const LEADS_HEADER_PILL_ICON =
  'hry-btn-glass inline-flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full text-slate-600 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50';
const LEADS_HEADER_PILL_PRIMARY =
  'hry-btn-primary inline-flex h-8 w-8 sm:h-9 sm:w-auto shrink-0 items-center justify-center gap-1.5 rounded-full px-0 sm:px-4 text-xs font-semibold text-white active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50';
const LEADS_HEADER_PILL_AI =
  'hry-btn-ai inline-flex h-8 w-8 sm:h-9 sm:w-auto shrink-0 items-center justify-center gap-1.5 rounded-full px-0 sm:px-3.5 text-xs font-semibold active:scale-[0.98]';
const LEADS_TABLE_CLASS =
  `w-max min-w-full text-left [&_th]:whitespace-nowrap ${PH2_FIT_ROW_TABLE_CLASS}`;
const LEADS_ACTION_BTN =
  'flex h-6 w-6 items-center justify-center rounded-full transition-colors';
const LEADS_STICKY_SELECT =
  'hry-sticky-select sticky left-0 z-[3] w-10 bg-inherit';
const LEADS_STICKY_LEAD =
  'hry-sticky-lead sticky left-10 z-[2] min-w-[10.5rem] max-w-[14rem] bg-inherit';
const LEADS_STICKY_ACTIONS =
  'hry-sticky-actions sticky right-0 z-[2] bg-inherit text-right';
const LEADS_BTN_LABEL = 'hidden sm:inline';

function leadStatusChipClass(status: string): string {
  const key = String(status || '').trim().toLowerCase();
  const base =
    'max-w-[10.5rem] cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-none shadow-none focus:outline-none focus:ring-2 focus:ring-[#3867FF]/20';
  if (key === 'converted') return `${base} border-emerald-100 bg-emerald-50 text-emerald-700`;
  if (key === 'qualified') return `${base} border-violet-100 bg-violet-50 text-violet-700`;
  if (key === 'contacted') return `${base} border-cyan-100 bg-cyan-50 text-cyan-700`;
  if (key === 'lost') return `${base} border-slate-200 bg-slate-100 text-slate-600`;
  if (key === 'new') return `${base} border-blue-100 bg-blue-50 text-blue-700`;
  return `${base} border-indigo-100 bg-indigo-50 text-indigo-700`;
}

function leadStatusDotClass(status: string): string {
  const key = String(status || '').trim().toLowerCase();
  if (key === 'converted') return 'bg-emerald-500';
  if (key === 'qualified') return 'bg-violet-500';
  if (key === 'contacted') return 'bg-cyan-500';
  if (key === 'lost') return 'bg-slate-400';
  if (key === 'new') return 'bg-blue-500';
  return 'bg-indigo-500';
}

function formatRelativeFollowUp(value: string): string | null {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  const diffMs = Date.now() - parsed.getTime();
  const days = Math.round(diffMs / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return '1 day ago';
  if (days < 7) return `${days} days ago`;
  if (days < 14) return '1 week ago';
  if (days < 45) return `${Math.max(1, Math.round(days / 7))} weeks ago`;
  return null;
}
const LEADS_DYNAMIC_COLUMNS_STORAGE_KEY = 'leads.dynamicColumns';

/** Last Follow-up column only — never fall back to next scheduled follow-up. */
function LeadFollowUpTableCell({ lastFollowUp }: { lastFollowUp: string }) {
  const last = splitDateTimeForDisplay(lastFollowUp);

  if (!last) {
    return <span className="text-xs text-slate-400">—</span>;
  }

  const formatted = last.time ? `${last.date} - ${last.time}` : last.date;
  const relative = formatRelativeFollowUp(lastFollowUp);

  return (
    <span className="whitespace-nowrap text-[13px] font-medium text-slate-500" title={formatted}>
      {relative || formatted}
    </span>
  );
}

// --- Mock Data ---
const RECRUITERS = [
  { name: 'Alex Thompson', avatar: 'https://images.unsplash.com/photo-1701463387028-3947648f1337?q=80&w=150' },
  { name: 'Sarah Chen', avatar: 'https://images.unsplash.com/photo-1712168567859-e24cbc155219?q=80&w=150' },
  { name: 'Michael Ross', avatar: 'https://images.unsplash.com/photo-1719835491911-99dd30f3f2dc?q=80&w=150' },
];

const INITIAL_LEADS: Lead[] = [
  {
    id: '1',
    companyName: 'TechNova Solutions',
    type: 'Company',
    source: 'LinkedIn',
    contactPerson: 'David Miller',
    email: 'd.miller@technova.com',
    phone: '+1 (555) 123-4567',
    status: 'Qualified',
    assignedTo: RECRUITERS[0],
    lastFollowUp: '2026-02-01',
    nextFollowUp: '2026-02-10',
    priority: 'High',
    interestedNeeds: 'Full-stack developers, Product Managers',
    notes: 'Looking to hire a team of 5 in the next quarter.',
    activities: [
      {
        id: 'a1',
        type: 'Call',
        date: '2026-02-01',
        description: 'Initial discovery call. Discussed hiring plans.',
        title: 'Call Logged',
        outcome: 'Interested',
        duration: '5 minutes',
        notes: 'Client requested proposal',
      },
      { id: 'a2', type: 'Email', date: '2026-01-28', description: 'Sent agency brochure and case studies.', title: 'Email Sent' },
    ],
    industry: 'Technology',
    companySize: '51-200',
    website: 'https://technova.com',
    linkedIn: 'https://linkedin.com/company/technova',
    location: 'San Francisco, CA',
    designation: 'Head of Talent',
    country: 'United States',
    city: 'San Francisco',
    campaignName: 'Q1 2026 Outreach',
    createdDate: '2026-01-15',
    notesList: [
      { id: 'ln1', title: 'Discovery call summary', content: 'Looking to hire a team of 5 in the next quarter. Full-stack and PM roles.', tags: ['HR'], createdBy: { name: 'Alex Thompson', avatar: 'https://images.unsplash.com/photo-1701463387028-3947648f1337?q=80&w=150' }, createdAt: 'Jan 15, 2026, 10:00 AM', isPinned: true },
      { id: 'ln2', title: 'Budget and timeline', content: 'Budget approved for 5 roles. Target start April 2026.', tags: ['Finance', 'Contract'], createdBy: { name: 'Sarah Chen', avatar: 'https://images.unsplash.com/photo-1712168567859-e24cbc155219?q=80&w=150' }, createdAt: 'Jan 20, 2026, 2:30 PM', isPinned: false },
      { id: 'ln3', title: 'Feedback on proposal', content: 'David liked the SLA and fee structure. Wants to proceed with MSA.', tags: ['Feedback', 'Contract'], createdBy: { name: 'David Miller' }, createdAt: 'Feb 1, 2026, 5:00 PM', isPinned: true },
    ],
  },
  {
    id: '2',
    companyName: 'GreenHorizon Energy',
    type: 'Referral',
    source: 'Referral',
    contactPerson: 'Emma Watson',
    email: 'emma.w@greenhorizon.io',
    phone: '+1 (555) 987-6543',
    status: 'New',
    assignedTo: RECRUITERS[1],
    lastFollowUp: '2026-02-04',
    nextFollowUp: '2026-02-06',
    priority: 'Medium',
    interestedNeeds: 'Environmental Engineers',
    notes: 'Referred by John from SolarTech.',
    activities: []
  },
  {
    id: '3',
    companyName: 'BlueSky Logistics',
    type: 'Company',
    source: 'Website',
    contactPerson: 'Robert Brown',
    email: 'r.brown@bluesky.com',
    phone: '+1 (555) 456-7890',
    status: 'Contacted',
    assignedTo: RECRUITERS[2],
    lastFollowUp: '2026-02-03',
    nextFollowUp: '2026-02-07',
    priority: 'Low',
    interestedNeeds: 'Operations Managers',
    notes: 'Follow up after their board meeting next week.',
    activities: [
      { id: 'a3', type: 'Email', date: '2026-02-03', description: 'Follow-up email sent. No response yet.' }
    ]
  },
  {
    id: '4',
    companyName: 'Infinite AI',
    type: 'Company',
    source: 'Campaign',
    contactPerson: 'Sophia Garcia',
    email: 'sophia@infiniteai.tech',
    phone: '+1 (555) 222-3333',
    status: 'Converted',
    assignedTo: RECRUITERS[0],
    lastFollowUp: '2026-01-20',
    priority: 'High',
    interestedNeeds: 'Machine Learning Engineers',
    notes: 'Contract signed on Jan 20.',
    activities: [
      { id: 'a4', type: 'Meeting', date: '2026-01-15', description: 'Contract negotiation meeting.' }
    ]
  },
  {
    id: '5',
    companyName: 'Peak Performance',
    type: 'Individual',
    source: 'LinkedIn',
    contactPerson: 'James Wilson',
    email: 'james@peak.com',
    phone: '+1 (555) 888-9999',
    status: 'Lost',
    assignedTo: RECRUITERS[1],
    lastFollowUp: '2026-01-30',
    priority: 'Low',
    interestedNeeds: 'Sales Executives',
    notes: 'Went with a different agency due to pricing.',
    activities: [
      { id: 'a5', type: 'Call', date: '2026-01-30', description: 'Final rejection call.' }
    ]
  }
];

// --- Components ---

const StatusTag = ({ status }: { status: LeadStatus }) => (
  <span className={`inline-flex items-center gap-1.5 ${leadStatusChipClass(status)} cursor-default`}>
    <span className={`h-1.5 w-1.5 rounded-full ${leadStatusDotClass(status)}`} aria-hidden />
    {status}
  </span>
);

const DEFAULT_LEAD_STATUS_OPTIONS: LeadStatus[] = ['New', 'Contacted', 'Qualified', 'Converted', 'Lost'];

function mergeLeadStatusOptions(
  savedStatuses: string[] | null | undefined,
  currentStatuses: Array<string | null | undefined> = [],
) {
  const seen = new Set<string>();
  const merged: LeadStatus[] = [];
  const push = (value: string | null | undefined) => {
    const normalized = String(value || '').trim();
    if (!normalized) return;
    const key = normalized.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(normalized as LeadStatus);
  };

  DEFAULT_LEAD_STATUS_OPTIONS.forEach(push);
  (savedStatuses || []).forEach(push);
  currentStatuses.forEach(push);

  return merged;
}

const PriorityTag = ({ priority }: { priority: Priority }) => {
  const styles = {
    High: 'text-red-600',
    Medium: 'text-orange-500',
    Low: 'text-blue-500',
  };
  return (
    <span className={`flex items-center gap-1 text-sm font-medium ${styles[priority]}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${priority === 'High' ? 'bg-red-600' : priority === 'Medium' ? 'bg-orange-500' : 'bg-blue-500'}`} />
      {priority}
    </span>
  );
};

const SelectionCheckbox = ({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: () => void;
}) => (
  <div
    onClick={onChange}
    role="checkbox"
    aria-checked={checked}
    className={`flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-md border-2 transition-all duration-200 ${
      checked
        ? 'border-indigo-600 bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-sm shadow-indigo-500/25'
        : 'border-slate-300/90 bg-white hover:border-indigo-400/60 hover:bg-indigo-50/50'
    }`}
  >
    {checked ? <Check className="h-3 w-3 text-white" strokeWidth={3} /> : null}
  </div>
);

function readIntakeAddedByName(row: Record<string, unknown> | BackendLead): string | undefined {
  const details = Array.isArray((row as { otherDetails?: unknown }).otherDetails)
    ? ((row as { otherDetails: Array<{ label?: string; value?: string }> }).otherDetails)
    : [];
  const fromDetails = details.find((item) => String(item?.label || '').trim() === '_intakeAddedBy');
  const detailName = String(fromDetails?.value || '').trim();
  if (detailName) return detailName;
  if (String((row as { campaignName?: string }).campaignName || '') === 'Public intake form') {
    const referral = String((row as { referralName?: string }).referralName || '').trim();
    if (referral) return referral;
  }
  return undefined;
}

/** LEAD column label — company first, then people / phone / email (never blank "?" only). */
function getLeadListDisplayName(lead: Pick<
  Lead,
  'companyName' | 'contactPerson' | 'contactName' | 'directorName' | 'phone' | 'phones' | 'email' | 'emails'
>): string {
  const phone =
    String(lead.phone || '').trim() ||
    (Array.isArray(lead.phones) ? String(lead.phones[0] || '').trim() : '');
  const email =
    String(lead.email || '').trim() ||
    (Array.isArray(lead.emails) ? String(lead.emails[0] || '').trim() : '');
  return (
    [lead.companyName, lead.contactPerson, lead.contactName, lead.directorName, phone, email]
      .map((v) => String(v || '').trim())
      .find(Boolean) || 'Untitled lead'
  );
}

function mapBackendLeadToFrontend(backendLead: BackendLead): Lead {
  const source = isLeadSource(backendLead.source) ? backendLead.source : undefined;
  const contactName = String((backendLead as { contactName?: string | null }).contactName || '').trim();

  return {
    id: backendLead.id,
    companyName: backendLead.companyName || '',
    type: backendLead.type,
    source,
    contactPerson: backendLead.contactPerson || contactName || '',
    contactName: contactName || undefined,
    directorSalutation: backendLead.directorSalutation || undefined,
    directorName: backendLead.directorName || undefined,
    email: backendLead.email || '',
    phone: backendLead.phone || '',
    emails: Array.isArray(backendLead.emails) && backendLead.emails.length > 0
      ? backendLead.emails
      : backendLead.email
        ? [backendLead.email]
        : [],
    phones: Array.isArray(backendLead.phones) && backendLead.phones.length > 0
      ? backendLead.phones
      : backendLead.phone
        ? [backendLead.phone]
        : [],
    status: backendLead.status,
    convertedToClientId: backendLead.convertedToClientId || backendLead.client?.id || undefined,
    convertedClientName: backendLead.client?.companyName || undefined,
    assignedTo: backendLead.assignedTo ? {
      id: backendLead.assignedTo.id,
      name: formatAssigneeDisplayName(backendLead.assignedTo) || backendLead.assignedTo.name,
      avatar: backendLead.assignedTo.avatar || '',
    } : { name: 'Unassigned', avatar: '' },
    assignedToId: backendLead.assignedTo?.id,
    assignedToIds: Array.isArray(backendLead.assignedToIds) ? backendLead.assignedToIds : (backendLead.assignedTo?.id ? [backendLead.assignedTo.id] : []),
    assignedToUsers: Array.isArray(backendLead.assignedToUsers)
      ? backendLead.assignedToUsers.map((u) => ({
          id: u.id,
          name: formatAssigneeDisplayName(u) || u.name,
          avatar: u.avatar || '',
          email: u.email,
        }))
      : (backendLead.assignedTo
          ? [{
              id: backendLead.assignedTo.id,
              name: formatAssigneeDisplayName(backendLead.assignedTo) || backendLead.assignedTo.name,
              avatar: backendLead.assignedTo.avatar || '',
              email: backendLead.assignedTo.email,
            }]
          : []),
    lastFollowUp: backendLead.lastFollowUp || '',
    nextFollowUp: backendLead.nextFollowUp || undefined,
    priority: backendLead.priority,
    interestedNeeds: backendLead.interestedNeeds || '',
    notes: backendLead.notes || '',
    activities: [], // Activities would come from a separate endpoint
    notesList: [], // Notes would come from a separate endpoint
    industry: backendLead.industry || undefined,
    companySize: backendLead.companySize || undefined,
    website: backendLead.website || undefined,
    linkedIn: backendLead.linkedIn || undefined,
    location: backendLead.location || undefined,
    designation: backendLead.designation || undefined,
    teamMemberDesignation: backendLead.teamMemberDesignation || undefined,
    teamMemberEmail: backendLead.teamMemberEmail || undefined,
    teamMemberPhone: backendLead.teamMemberPhone || undefined,
    country: backendLead.country || undefined,
    city: backendLead.city || undefined,
    state: backendLead.state || undefined,
    latitude: typeof backendLead.latitude === 'number' ? backendLead.latitude : undefined,
    longitude: typeof backendLead.longitude === 'number' ? backendLead.longitude : undefined,
    campaignName: backendLead.campaignName || undefined,
    campaignLink: backendLead.campaignLink || undefined,
    referralName: backendLead.referralName || undefined,
    sourceWebsiteUrl: backendLead.sourceWebsiteUrl || undefined,
    sourceLinkedInUrl: backendLead.sourceLinkedInUrl || undefined,
    sourceEmail: backendLead.sourceEmail || undefined,
    sourceOther: backendLead.sourceOther || undefined,
    otherDetails: Array.isArray(backendLead.otherDetails) ? backendLead.otherDetails : undefined,
    createdDate: backendLead.createdAt ? formatDateDMY(backendLead.createdAt) : undefined,
    agreementsFileName: backendLead.agreementsFileName || undefined,
    agreementsFileUrl: backendLead.agreementsFileUrl || undefined,
    agreementsUploadedAt: backendLead.agreementsUploadedAt || undefined,
    agreementTotalPayment: backendLead.agreementTotalPayment || undefined,
    agreementLevel: backendLead.agreementLevel || undefined,
    agreementServiceChargePercent: backendLead.agreementServiceChargePercent || undefined,
    agreementContractValidity: backendLead.agreementContractValidity || undefined,
    agreementContractStartDate: backendLead.agreementContractStartDate || undefined,
    agreementContractEndDate: backendLead.agreementContractEndDate || undefined,
    agreementTimePeriod: backendLead.agreementTimePeriod || undefined,
    agreementAdvancePaymentPercent: backendLead.agreementAdvancePaymentPercent || undefined,
    agreementFreeReplacementValue:
      typeof backendLead.agreementFreeReplacementValue === 'number'
        ? backendLead.agreementFreeReplacementValue
        : undefined,
    agreementFreeReplacementUnit: backendLead.agreementFreeReplacementUnit || undefined,
    auditMeta: extractAuditMeta(backendLead as unknown as Record<string, unknown>),
    addedByName:
      readIntakeAddedByName(backendLead) ||
      (String(backendLead.campaignName || '') === 'Public intake form'
        ? extractAuditMeta(backendLead as unknown as Record<string, unknown>).createdBy?.name || undefined
        : undefined),
  };
}

/** Client-side filters applied on top of API results (search + recruiter). */
function applyLeadClientFilters(
  list: Lead[],
  searchQuery: string,
  recruiterFilter: string,
  recruiterNameById: Map<string, string> = new Map(),
): Lead[] {
  const query = searchQuery.trim();
  return list.filter((lead) => {
    const matchesSearch =
      !query || matchesQuickSearch(buildLeadSearchHaystack(lead, recruiterNameById), query);
    const matchesRecruiter =
      !recruiterFilter ||
      lead.assignedToId === recruiterFilter ||
      lead.assignedTo?.id === recruiterFilter ||
      (Array.isArray(lead.assignedToIds) && lead.assignedToIds.includes(recruiterFilter));
    return matchesSearch && matchesRecruiter;
  });
}

function getLeadDynamicFieldValue(
  lead: Lead,
  label: string,
): string {
  if (!Array.isArray(lead.otherDetails)) return '';
  const target = String(label || '').trim().toLowerCase();
  const match = lead.otherDetails.find(
    (item) => String(item?.label || '').trim().toLowerCase() === target
  );
  return String(match?.value || '').trim();
}

function extractBackendLeads(
  responseData: { data: BackendLead[]; pagination?: any } | BackendLead[] | unknown
): BackendLead[] {
  if (Array.isArray(responseData)) return responseData as BackendLead[];
  if (responseData && typeof responseData === 'object') {
    const payload = responseData as { data?: unknown };
    if (Array.isArray(payload.data)) return payload.data as BackendLead[];
  }
  return [];
}

function buildLeadMetrics(leadList: Lead[]) {
  return leadList.reduce(
    (acc, lead) => {
      const status = String(lead.status || '').toLowerCase();
      if (status === 'new') acc.NEW_LEADS += 1;
      else if (status === 'contacted') acc.CONTACTED += 1;
      else if (status === 'qualified') acc.QUALIFIED += 1;
      else if (status === 'converted') acc.CONVERTED += 1;
      else if (status === 'lost') acc.LOST += 1;
      return acc;
    },
    {
      NEW_LEADS: 0,
      CONTACTED: 0,
      QUALIFIED: 0,
      CONVERTED: 0,
      LOST: 0,
    }
  );
}

function BulkAssigneeMultiSelect({
  members,
  value,
  open,
  onOpenChange,
  onChange,
  disabled,
  menuRef,
}: {
  members: BackendUser[];
  value: string[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  menuRef: React.RefObject<HTMLDivElement | null>;
}) {
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);
  const selectedNames = members.filter((member) => value.includes(member.id)).map((member) => member.name);
  const filteredMembers = members.filter((member) => {
    const haystack = `${member.name} ${member.email || ''}`.toLowerCase();
    return haystack.includes(query.trim().toLowerCase());
  });

  const toggleMember = (id: string) => {
    onChange(value.includes(id) ? value.filter((existing) => existing !== id) : [...value, id]);
  };

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => onOpenChange(!open)}
        className="flex min-w-[9.5rem] items-center justify-between gap-2 bg-transparent text-sm text-slate-100 outline-none disabled:cursor-not-allowed disabled:opacity-60"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Assign to team members"
      >
        <span className="max-w-[11rem] truncate">
          {selectedNames.length === 0
            ? 'Assign To'
            : selectedNames.length === 1
              ? selectedNames[0]
              : `${selectedNames.length} people selected`}
        </span>
        <ChevronDown className={`h-3.5 w-3.5 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && !disabled ? (
        <div className="absolute bottom-[calc(100%+10px)] right-0 z-50 w-64 overflow-hidden rounded-xl border border-slate-700 bg-slate-950 shadow-2xl">
          <div className="border-b border-slate-800 px-2 py-2">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search people…"
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 outline-none placeholder:text-slate-500"
            />
          </div>
          <ul className="max-h-52 overflow-y-auto py-1" role="listbox" aria-multiselectable="true">
            {filteredMembers.length === 0 ? (
              <li className="px-3 py-2 text-xs text-slate-400">No matching people</li>
            ) : (
              filteredMembers.map((member) => {
                const checked = value.includes(member.id);
                return (
                  <li key={member.id}>
                    <button
                      type="button"
                      onClick={() => toggleMember(member.id)}
                      className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-800 ${
                        checked ? 'bg-slate-800/80 text-white' : 'text-slate-200'
                      }`}
                    >
                      <span
                        className={`flex h-4 w-4 items-center justify-center rounded border ${
                          checked ? 'border-blue-400 bg-blue-500' : 'border-slate-500 bg-slate-900'
                        }`}
                      >
                        {checked ? <Check className="h-3 w-3 text-white" /> : null}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{member.name}</span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
          {value.length > 0 ? (
            <div className="flex items-center justify-between border-t border-slate-800 px-3 py-2 text-[11px] text-slate-400">
              <span>{value.length} selected</span>
              <button
                type="button"
                onClick={() => onChange([])}
                className="font-semibold text-rose-300 hover:text-rose-200"
              >
                Clear
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export default function RecruitmentAgencyDashboard() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { hasPermission, hasAnyPermission } = usePermissions();
  const canCreateLead = hasPermission('leads_create');
  const canUpdateLead = hasPermission('leads_update');
  const canDeleteLead = hasPermission('leads_delete');
  const canConvertLead = hasPermission('leads_update');
  const leadAiGate = useAiCoinGate('ai.lead_chat');
  const [leads, setLeads] = useState<Lead[]>([]);
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [mergeLeadsOpen, setMergeLeadsOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [selectedLeadDrawerMode, setSelectedLeadDrawerMode] = useState<'view' | 'edit'>('view');
  const [addLeadDrawerOpen, setAddLeadDrawerOpen] = useState(false);
  useBindDrawerQuery(addLeadDrawerOpen, { [DRAWER_QUERY.addLead]: '1' });
  useBindDrawerQuery(Boolean(selectedLeadId) && !addLeadDrawerOpen, {
    [DRAWER_QUERY.leadId]: selectedLeadId,
  });
  useEffect(() => {
    if (readDrawerQuery(DRAWER_QUERY.addLead) === '1') {
      setAddLeadDrawerOpen(true);
    }
  }, []);
  const [addLeadWithAi, setAddLeadWithAi] = useState(false);
  const [createLeadMode, setCreateLeadMode] = useState<'ai' | 'manual'>('manual');
  const [importDrawerOpen, setImportDrawerOpen] = useState(false);
  const [publicLeadFormLink, setPublicLeadFormLink] = useState('');
  const [publicLeadFormLinkLoading, setPublicLeadFormLinkLoading] = useState(false);
  const [shareLeadFormMemberOpen, setShareLeadFormMemberOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportLeads, setExportLeads] = useState<Lead[]>([]);
  const [exportLeadsLoading, setExportLeadsLoading] = useState(false);
  const [recycleBinDrawerOpen, setRecycleBinDrawerOpen] = useState(false);
  const [showSummaryCards, setShowSummaryCards] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearchQuery = useDebouncedValue(searchQuery, 500);
  const [statusFilter, setStatusFilter] = useState<LeadStatus | 'All'>('All');
  const [leadStatusOptions, setLeadStatusOptions] = useState<LeadStatus[]>(DEFAULT_LEAD_STATUS_OPTIONS);
  const [sourceFilter, setSourceFilter] = useState('');
  const [recruiterFilter, setRecruiterFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [duplicatesOnly, setDuplicatesOnly] = useState(false);
  const [smartSearchLeadIds, setSmartSearchLeadIds] = useState<string[]>([]);
  const [selectedDynamicColumnLabels, setSelectedDynamicColumnLabels] = useTenantScopedStringArray(
    LEADS_DYNAMIC_COLUMNS_STORAGE_KEY,
  );
  const leadColumnVisibility = usePersistedColumnVisibility('leads.visibleColumns', LEAD_TABLE_COLUMNS);
  const { format: formatLocationCell } = useFormatTableLocationCell();
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null); // null = not checked yet
  const [teamMembers, setTeamMembers] = useState<BackendUser[]>([]);
  const [bulkStatus, setBulkStatus] = useState('');
  const [bulkAssignedToIds, setBulkAssignedToIds] = useState<string[]>([]);
  const [bulkAssignMenuOpen, setBulkAssignMenuOpen] = useState(false);
  const bulkAssignMenuRef = useRef<HTMLDivElement | null>(null);
  const [selectAllMatching, setSelectAllMatching] = useState(false);
  const [bulkAssignMode, setBulkAssignMode] = useState<'add' | 'replace'>('add');
  const [bulkActionLoading, setBulkActionLoading] = useState(false);
  const [canDirectConvertLead, setCanDirectConvertLead] = useState(false);
  const { getStatusForLead, refresh: refreshConversionStatuses } = useLeadConversionStatuses();
  const [conversionRemarkModal, setConversionRemarkModal] = useState<{
    leadId: string;
    form?: {
      companyName: string;
      primaryContact: string;
      email: string;
      phone: string;
      industry: string;
      companySize: string;
      accountManager: string;
      createJobRequirement: boolean;
    };
  } | null>(null);
  const [conversionRemark, setConversionRemark] = useState('');
  const [highlightedRows, setHighlightedRows] = useState<string[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<TablePageSize>(10);
  const [totalEntries, setTotalEntries] = useState(0);
  const [deleteConfirmState, setDeleteConfirmState] = useState<{
    mode: 'single' | 'bulk';
    leadId?: string;
    companyName?: string;
    count?: number;
  } | null>(null);
  const [deleteConfirmLoading, setDeleteConfirmLoading] = useState(false);
  const [metrics, setMetrics] = useState({
    NEW_LEADS: 0,
    CONTACTED: 0,
    QUALIFIED: 0,
    CONVERTED: 0,
    LOST: 0,
  });
  
  const selectedLead = leads.find(l => l.id === selectedLeadId);
  const pendingDeepLinkLeadIdRef = useRef<string | null>(null);
  const availableDynamicColumnLabels = useMemo(() => {
    const seen = new Set<string>();
    const labels: string[] = [];
    for (const lead of leads) {
      for (const item of lead.otherDetails || []) {
        const label = String(item?.label || '').trim();
        const key = label.toLowerCase();
        if (!label || seen.has(key)) continue;
        seen.add(key);
        labels.push(label);
      }
    }
    return labels.sort((a, b) => a.localeCompare(b));
  }, [leads]);

  // Check authentication status on client side only
  useEffect(() => {
    const token = localStorage.getItem('accessToken');
    setIsAuthenticated(!!token);
  }, []);

  useEffect(() => {
    if (!canCreateLead || !isAuthenticated) {
      setPublicLeadFormLink('');
      return;
    }
    let cancelled = false;
    setPublicLeadFormLinkLoading(true);
    apiGetLeadPublicFormLink()
      .then((res) => {
        if (!cancelled) {
          const payload =
            (res as { data?: { formUrl?: string; tenantDbName?: string | null } })?.data ?? res;
          const data = payload as { formUrl?: string; tenantDbName?: string | null };
          setPublicLeadFormLink(data.formUrl || '');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPublicLeadFormLink('');
        }
      })
      .finally(() => {
        if (!cancelled) setPublicLeadFormLinkLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canCreateLead, isAuthenticated]);

  useEffect(() => {
    if (availableDynamicColumnLabels.length === 0) return;
    setSelectedDynamicColumnLabels((previous) => {
      const next = previous.filter((label) =>
        availableDynamicColumnLabels.some((option) => option.toLowerCase() === label.toLowerCase()),
      );
      return next.length === previous.length ? previous : next;
    });
  }, [availableDynamicColumnLabels, setSelectedDynamicColumnLabels]);

  useEffect(() => {
    const leadId = searchParams.get('leadId');
    if (!leadId) {
      pendingDeepLinkLeadIdRef.current = null;
      return;
    }
    // Only react when the URL parameter itself changes — without this guard,
    // closing the drawer (which clears `selectedLeadId`) used to re-fire and
    // immediately reopen the same lead.
    if (pendingDeepLinkLeadIdRef.current === leadId) {
      return;
    }
    pendingDeepLinkLeadIdRef.current = leadId;

    const existingLead = leads.find((lead) => lead.id === leadId);
    if (existingLead) {
      setSelectedLeadId(leadId);
      setSelectedLeadDrawerMode('view');
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const response = await apiGetLead(leadId);
        if (cancelled) return;
        const backendLead = (response as any).data?.data || (response as any).data || response;
        if (!backendLead) return;
        const mappedLead = mapBackendLeadToFrontend(backendLead);
        mergeLeadOptimistically(mappedLead);
        setSelectedLeadId(mappedLead.id);
        setSelectedLeadDrawerMode('view');
      } catch (err) {
        console.error('Failed to open lead from search:', err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [leads, searchParams]);

  useEffect(() => {
    const fetchUsers = async () => {
      try {
        const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
        if (!token) return;
        const response = await apiGetLeadAssignableMembers(getActiveOrgUnitId() || undefined);
        const members = Array.isArray(response.data) ? response.data : [];
        setTeamMembers(
          members.map((m: CrmAssignableMember) => ({
            id: m.id,
            name: m.name || `${m.firstName || ''} ${m.lastName || ''}`.trim() || m.email || 'User',
            email: m.email || '',
            role: m.role?.roleName || '',
            isActive: true,
          })),
        );
      } catch (err) {
        console.error('Failed to fetch users for bulk lead assignment:', err);
      }
    };

    const fetchConversionCapabilities = async () => {
      try {
        const response = await apiGetLeadConversionCapabilities();
        setCanDirectConvertLead(Boolean(response.data?.canDirectConvert));
      } catch {
        setCanDirectConvertLead(false);
      }
    };

    void fetchUsers();
    void fetchConversionCapabilities();
  }, []);

  useEffect(() => {
    let cancelled = false;

    const fetchLeadStatusCatalog = async () => {
      try {
        const response = await apiGetLeadStatusCatalog();
        if (cancelled) return;
        setLeadStatusOptions(
          mergeLeadStatusOptions(
            response?.data?.statuses,
            leads.map((lead) => lead.status),
          ),
        );
      } catch (err) {
        if (cancelled) return;
        console.error('Failed to load lead status catalog:', err);
        setLeadStatusOptions(
          mergeLeadStatusOptions(undefined, leads.map((lead) => lead.status)),
        );
      }
    };

    void fetchLeadStatusCatalog();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setLeadStatusOptions((current) =>
      mergeLeadStatusOptions(current as string[], leads.map((lead) => lead.status)),
    );
  }, [leads]);

  const loadLeadMetrics = async () => {
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
      if (!token) {
        setMetrics(buildLeadMetrics(INITIAL_LEADS));
        return;
      }

      // Bounded sample only — never page through the entire leads table for cards.
      const response = await apiGetLeads({
        page: 1,
        limit: 100,
      });
      const backendLeads = response.data ? extractBackendLeads(response.data) : [];
      setMetrics(buildLeadMetrics(backendLeads.map(mapBackendLeadToFrontend)));
    } catch (err) {
      console.error('Failed to load lead metrics:', err);
      setMetrics(buildLeadMetrics(INITIAL_LEADS));
    }
  };

  // Fetch leads from API (request id drops stale page responses after fast page clicks).
  const leadsFetchRequestIdRef = useRef(0);
  useEffect(() => {
    const requestId = ++leadsFetchRequestIdRef.current;
    const pageForRequest = currentPage;
    const fetchLeads = async () => {
      try {
        setLoading(true);
        setError(null);
        
        // Check if user is authenticated
        const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
        if (!token) {
          // No token - use mock data for now
          console.warn('No authentication token found. Using mock data.');
          if (requestId !== leadsFetchRequestIdRef.current) return;
          const total = INITIAL_LEADS.length;
          setTotalEntries(total);
          const offset = (pageForRequest - 1) * pageSize;
          setLeads(INITIAL_LEADS.slice(offset, offset + pageSize));
          setLoading(false);
          return;
        }
        
        // Ensure apiGetLeads is available
        if (typeof apiGetLeads !== 'function') {
          console.error('apiGetLeads is not a function');
          if (requestId !== leadsFetchRequestIdRef.current) return;
          setError('API function not available');
          const total = INITIAL_LEADS.length;
          setTotalEntries(total);
          const offset = (pageForRequest - 1) * pageSize;
          setLeads(INITIAL_LEADS.slice(offset, offset + pageSize));
          setLoading(false);
          return;
        }
        
        const response = await apiGetLeads(
          buildLeadsListApiParams({
            statusFilter,
            sourceFilter,
            recruiterFilter,
            priorityFilter,
            searchQuery: debouncedSearchQuery,
            matchingLeadIds: smartSearchLeadIds,
            duplicatesOnly,
            currentPage: pageForRequest,
            pageSize,
          }),
        );
        if (requestId !== leadsFetchRequestIdRef.current) return;
        
        // Backend returns: { success: true, message: "...", data: { data: [...], pagination: {...} } }
        // So response.data is { data: [...], pagination: {...} }
        const leadsPayload = response.data;
        const backendLeads = leadsPayload ? extractBackendLeads(leadsPayload) : [];
        const pagination =
          leadsPayload && typeof leadsPayload === 'object' && !Array.isArray(leadsPayload)
            ? (leadsPayload as { pagination?: { total?: number; totalPages?: number } }).pagination
            : undefined;
        
        if (!Array.isArray(backendLeads)) {
          console.error('backendLeads is not an array:', backendLeads);
          const total = INITIAL_LEADS.length;
          setTotalEntries(total);
          const offset = (pageForRequest - 1) * pageSize;
          setLeads(INITIAL_LEADS.slice(offset, offset + pageSize));
          return;
        }
        
        const mappedLeads = backendLeads.map(mapBackendLeadToFrontend);
        setLeads(mappedLeads);
        setTotalEntries((previousTotal) =>
          resolveListPaginationTotal({
            paginationTotal:
              typeof pagination?.total === 'number' ? pagination.total : null,
            rowCount: mappedLeads.length,
            page: pageForRequest,
            pageSize,
            previousTotal,
          }),
        );
      } catch (err: any) {
        if (requestId !== leadsFetchRequestIdRef.current) return;
        console.error('Failed to fetch leads:', err);
        
        // If it's an auth error (401), use mock data and show a warning
        if (err.message?.includes('Authentication required') || 
            err.message?.includes('No token') ||
            err.message?.includes('401')) {
          console.warn('Authentication required. Using mock data. Please log in to access real data.');
          const total = INITIAL_LEADS.length;
          setTotalEntries(total);
          const offset = (pageForRequest - 1) * pageSize;
          setLeads(INITIAL_LEADS.slice(offset, offset + pageSize));
          setError(null); // Don't show error for auth issues, just use mock data
        } else {
          setError(err.message || 'Failed to load leads');
          // Fallback to mock data on error
          const total = INITIAL_LEADS.length;
          setTotalEntries(total);
          const offset = (pageForRequest - 1) * pageSize;
          setLeads(INITIAL_LEADS.slice(offset, offset + pageSize));
        }
      } finally {
        if (requestId === leadsFetchRequestIdRef.current) {
          setLoading(false);
        }
      }
    };

    void fetchLeads();
  }, [statusFilter, sourceFilter, debouncedSearchQuery, currentPage, recruiterFilter, priorityFilter, duplicatesOnly, smartSearchLeadIds, pageSize]);

  useEffect(() => {
    setCurrentPage((page) => (page === 1 ? page : 1));
  }, [debouncedSearchQuery]);

  useEffect(() => {
    void loadLeadMetrics();
  }, []);

  // Assigned after handleRefresh is defined (avoids stale page=1 auto-refresh).
  const handleRefreshRef = useRef<
    ((options?: { silent?: boolean; resetFilters?: boolean }) => Promise<void>) | null
  >(null);

  const recruiterNameById = useMemo(
    () => new Map(teamMembers.map((member) => [member.id, member.name])),
    [teamMembers],
  );

  const smartSearchRecruiters = useMemo(
    () => teamMembers.map((member) => ({ id: member.id, name: member.name })),
    [teamMembers],
  );

  const leadsSmartSearch = useSmartSearch({
    parsePrompt: (text) =>
      parseLeadsSmartSearchPrompt(text, {
        statuses: leadStatusOptions,
        recruiters: smartSearchRecruiters,
      }),
    parsePromptWithAi: (text) =>
      parseSmartSearchWithAi('leads', text, { useTenantDatabase: true }, mapAiToLeadsResult),
    applyParsed: (parsed) => {
      setCurrentPage(1);
      setStatusFilter((parsed.status as LeadStatus | null) ?? 'All');
      setSourceFilter(parsed.source ?? '');
      setRecruiterFilter(parsed.recruiterId ?? '');
      setPriorityFilter(parsed.priority ?? '');
      setSearchQuery(parsed.searchText);
      setSmartSearchLeadIds(
        parsed.matchingLeadIds && parsed.matchingLeadIds.length > 0 ? parsed.matchingLeadIds : [],
      );
    },
    onRemoveKeyword: (removed, remaining) => {
      setCurrentPage(1);
      if (removed.kind === 'status') setStatusFilter('All');
      if (removed.kind === 'source') setSourceFilter('');
      if (removed.kind === 'recruiter') setRecruiterFilter('');
      if (removed.kind === 'priority') setPriorityFilter('');
      if (removed.kind === 'text') {
        setSearchQuery(
          remaining
            .filter((item) => item.kind === 'text')
            .map((item) => item.value)
            .join(' '),
        );
      }
    },
    examples: LEADS_SMART_SEARCH_EXAMPLES,
  });

  // Rows come from GET /leads — filters (status, source, recruiter, priority, search) run in the database.
  const filteredLeads = leads;
  const { alertsByEntityId: workspaceAlertsByEntityId, showAlertColumn: showLeadAiAlertColumn } =
    useWorkspaceEntityAlerts('LEAD', filteredLeads.map((lead) => lead.id));

  const hasActiveTableFilters =
    statusFilter !== 'All' ||
    !!sourceFilter ||
    !!recruiterFilter ||
    !!priorityFilter ||
    duplicatesOnly ||
    smartSearchLeadIds.length > 0 ||
    !!searchQuery.trim() ||
    leadsSmartSearch.activeKeywords.length > 0;

  const activeFilterChips = useMemo(() => {
    const chips = leadsSmartSearch.activeKeywords.map((keyword) => ({
      id: keyword.id,
      label: keyword.label,
      kind: keyword.kind,
      onRemove: () => leadsSmartSearch.removeKeyword(keyword.id),
    }));

    if (
      statusFilter !== 'All' &&
      !chips.some((chip) => chip.kind === 'status' && chip.label === statusFilter)
    ) {
      chips.unshift({
        id: 'manual-status',
        label: statusFilter,
        kind: 'status' as const,
        onRemove: () => {
          setCurrentPage(1);
          setStatusFilter('All');
        },
      });
    }

    if (
      sourceFilter &&
      !chips.some((chip) => chip.kind === 'source' && chip.label === sourceFilter)
    ) {
      chips.push({
        id: 'manual-source',
        label: sourceFilter,
        kind: 'source' as const,
        onRemove: () => {
          setCurrentPage(1);
          setSourceFilter('');
        },
      });
    }

    if (
      recruiterFilter &&
      !chips.some((chip) => chip.kind === 'recruiter' && chip.id.includes(recruiterFilter))
    ) {
      const recruiterName = recruiterNameById.get(recruiterFilter) || 'Team Member';
      chips.push({
        id: 'manual-recruiter',
        label: recruiterName,
        kind: 'recruiter' as const,
        onRemove: () => {
          setCurrentPage(1);
          setRecruiterFilter('');
        },
      });
    }

    if (
      priorityFilter &&
      !chips.some((chip) => chip.kind === 'priority' && chip.label.toLowerCase().includes(priorityFilter.toLowerCase()))
    ) {
      chips.push({
        id: 'manual-priority',
        label: `${priorityFilter} interest`,
        kind: 'priority' as const,
        onRemove: () => {
          setCurrentPage(1);
          setPriorityFilter('');
        },
      });
    }

    if (duplicatesOnly) {
      chips.push({
        id: 'manual-duplicates',
        label: 'Duplicates',
        kind: 'text' as const,
        onRemove: () => {
          setCurrentPage(1);
          setDuplicatesOnly(false);
        },
      });
    }

    if (
      searchQuery.trim() &&
      !leadsSmartSearch.activeKeywords.some(
        (item) => item.kind === 'text' && item.value === searchQuery.trim(),
      )
    ) {
      chips.push({
        id: 'manual-search',
        label: searchQuery.trim(),
        kind: 'text' as const,
        onRemove: () => {
          setCurrentPage(1);
          setSearchQuery('');
        },
      });
    }

    return chips;
  }, [
    leadsSmartSearch.activeKeywords,
    leadsSmartSearch.removeKeyword,
    statusFilter,
    sourceFilter,
    recruiterFilter,
    priorityFilter,
    duplicatesOnly,
    searchQuery,
    recruiterNameById,
  ]);

  const clearAllTableFilters = useCallback(() => {
    setCurrentPage(1);
    setSearchQuery('');
    leadsSmartSearch.clearSmartSearch();
    setStatusFilter('All');
    setSourceFilter('');
    setRecruiterFilter('');
    setPriorityFilter('');
    setDuplicatesOnly(false);
    setSmartSearchLeadIds([]);
    setSelectedDynamicColumnLabels([]);
  }, [leadsSmartSearch]);

  const fetchAllLeadsForExport = useCallback(async (): Promise<Lead[]> => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
    if (!token) {
      return applyLeadClientFilters(INITIAL_LEADS, searchQuery, recruiterFilter, recruiterNameById);
    }

    const batchSize = 500;
    let page = 1;
    let totalPages = 1;
    let collected: Lead[] = [];

    while (page <= totalPages) {
      const response = await apiGetLeads(
        buildLeadsListApiParams({
          statusFilter,
          sourceFilter,
          recruiterFilter,
          priorityFilter,
          searchQuery,
          matchingLeadIds: smartSearchLeadIds,
          duplicatesOnly,
          currentPage: page,
          pageSize: batchSize,
        }),
      );

      const backendLeads = response.data ? extractBackendLeads(response.data) : [];
      collected = [...collected, ...backendLeads.map(mapBackendLeadToFrontend)];

      const pagination = !Array.isArray(response.data) ? response.data?.pagination : undefined;
      totalPages =
        pagination?.totalPages || Math.max(1, Math.ceil((pagination?.total || collected.length) / batchSize));

      if (backendLeads.length < batchSize) break;
      page += 1;
    }

    return collected;
  }, [statusFilter, sourceFilter, recruiterFilter, priorityFilter, duplicatesOnly, smartSearchLeadIds, searchQuery]);

  const adjustLeadMetricCounts = useCallback((previousStatus?: LeadStatus, nextStatus?: LeadStatus) => {
    const getKey = (status?: LeadStatus) => {
      switch (status) {
        case 'New':
          return 'NEW_LEADS' as const;
        case 'Contacted':
          return 'CONTACTED' as const;
        case 'Qualified':
          return 'QUALIFIED' as const;
        case 'Converted':
          return 'CONVERTED' as const;
        case 'Lost':
          return 'LOST' as const;
        default:
          return null;
      }
    };

    const prevKey = getKey(previousStatus);
    const nextKey = getKey(nextStatus);

    if (!prevKey && !nextKey) return;

    setMetrics((current) => {
      const next = { ...current };
      if (prevKey) next[prevKey] = Math.max(0, next[prevKey] - 1);
      if (nextKey) next[nextKey] += 1;
      return next;
    });
  }, []);

  const mergeLeadOptimistically = useCallback((lead: Lead) => {
    setLeads((current) => [lead, ...current.filter((item) => item.id !== lead.id)]);
    setTotalEntries((current) => current + 1);
    adjustLeadMetricCounts(undefined, lead.status);
  }, [adjustLeadMetricCounts]);

  const replaceLeadOptimistically = useCallback((lead: Lead) => {
    const previousLead = leads.find((item) => item.id === lead.id);
    setLeads((current) => current.map((item) => (item.id === lead.id ? lead : item)));
    setSelectedLeadId((current) => (current === lead.id ? lead.id : current));
    if (previousLead && previousLead.status !== lead.status) {
      adjustLeadMetricCounts(previousLead.status, lead.status);
    }
  }, [adjustLeadMetricCounts, leads]);

  const openLeadDrawerWithFreshData = useCallback(
    async (lead: Lead, mode: 'view' | 'edit') => {
      try {
        const response = await apiGetLead(lead.id);
        const backendLead = (response as any).data?.data || (response as any).data || response;
        const mappedLead = backendLead ? mapBackendLeadToFrontend(backendLead) : lead;
        if (leads.some((item) => item.id === mappedLead.id)) {
          replaceLeadOptimistically(mappedLead);
        } else {
          mergeLeadOptimistically(mappedLead);
        }
        setSelectedLeadId(mappedLead.id);
        setSelectedLeadDrawerMode(mode);
      } catch (error) {
        console.error(`Failed to fetch lead ${lead.id} before opening drawer:`, error);
        setSelectedLeadId(lead.id);
        setSelectedLeadDrawerMode(mode);
      }
    },
    [leads, mergeLeadOptimistically, replaceLeadOptimistically]
  );

  const removeLeadOptimistically = useCallback((leadId: string) => {
    const previousLead = leads.find((item) => item.id === leadId);
    setLeads((current) => current.filter((item) => item.id !== leadId));
    setSelectedLeadIds((current) => current.filter((id) => id !== leadId));
    setTotalEntries((current) => Math.max(0, current - 1));
    if (selectedLeadId === leadId) {
      setSelectedLeadId(null);
    }
    if (previousLead) {
      adjustLeadMetricCounts(previousLead.status, undefined);
    }
  }, [adjustLeadMetricCounts, leads, selectedLeadId]);

  const allVisibleSelected = filteredLeads.length > 0 && filteredLeads.every((lead) => selectedLeadIds.includes(lead.id));
  const hasMoreMatchingLeads = totalEntries > filteredLeads.length;
  const showBulkBar = selectedLeadIds.length > 0 || selectAllMatching || (hasMoreMatchingLeads && totalEntries > 0);

  const openExportModal = async () => {
    setExportLeadsLoading(true);
    setExportModalOpen(true);
    try {
      const all = await fetchAllLeadsForExport();
      setExportLeads(all);
      if (all.length === 0) {
        toast.message('No leads to export with current filters.');
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to load leads for export';
      toast.error(message);
      setExportModalOpen(false);
      setExportLeads([]);
    } finally {
      setExportLeadsLoading(false);
    }
  };

  const handleExportLeadsCsv = (selectedColumnIds: string[]) => {
    const baseColumns = buildLeadsCsvColumns(
      selectedColumnIds.filter((id) => !id.startsWith('dynamic:'))
    );
    const selectedDynamic = exportColumns
      .filter((col) => col.id.startsWith('dynamic:') && selectedColumnIds.includes(col.id))
      .map(({ id, accessor }) => ({ id, accessor })) as CsvColumn<Lead>[];
    const columns = [...baseColumns, ...selectedDynamic];
    if (columns.length === 0) {
      toast.message('Select at least one column to export.');
      return;
    }
    const rowsToExport = exportLeads.length > 0 ? exportLeads : filteredLeads;
    downloadCsv<Lead>(
      `leads-${new Date().toISOString().slice(0, 10)}.csv`,
      columns,
      rowsToExport,
    );
    toast.success(`Exported ${rowsToExport.length} lead${rowsToExport.length === 1 ? '' : 's'} to CSV`);
  };

  const exportDynamicColumns = useMemo(() => {
    const source = exportLeads.length > 0 ? exportLeads : filteredLeads;
    const seen = new Set<string>();
    const labels: string[] = [];
    for (const lead of source) {
      for (const item of lead.otherDetails || []) {
        const label = String(item?.label || '').trim();
        if (!label) continue;
        const key = label.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        labels.push(label);
      }
    }
    labels.sort((a, b) => a.localeCompare(b));
    return labels.map((label) => ({
      id: `dynamic:${label}`,
      label,
      accessor: (l: Lead) => {
        if (!Array.isArray(l.otherDetails)) return '';
        const target = label.trim().toLowerCase();
        const match = l.otherDetails.find(
          (item) => String(item?.label || '').trim().toLowerCase() === target
        );
        return String(match?.value || '').trim();
      },
    }));
  }, [exportLeads, filteredLeads]);

  const exportColumns = useMemo(
    () => [...LEADS_EXPORT_COLUMNS, ...exportDynamicColumns],
    [exportDynamicColumns]
  );

  const toggleSelectAll = () => {
    if (selectAllMatching || allVisibleSelected) {
      setSelectAllMatching(false);
      setSelectedLeadIds((prev) => prev.filter((id) => !filteredLeads.some((lead) => lead.id === id)));
      return;
    }
    setSelectedLeadIds((prev) => Array.from(new Set([...prev, ...filteredLeads.map((lead) => lead.id)])));
  };

  const toggleLeadSelection = (leadId: string) => {
    if (selectAllMatching) {
      setSelectAllMatching(false);
      setSelectedLeadIds(filteredLeads.map((lead) => lead.id).filter((id) => id !== leadId));
      return;
    }
    setSelectedLeadIds((prev) => (
      prev.includes(leadId) ? prev.filter((id) => id !== leadId) : [...prev, leadId]
    ));
  };

  const selectAllMatchingLeads = () => {
    setSelectedLeadIds(filteredLeads.map((lead) => lead.id));
    setSelectAllMatching(true);
  };

  const handleStatusCardClick = (nextStatus: LeadStatus | 'All') => {
    setCurrentPage(1);
    setStatusFilter((prev) => (prev === nextStatus ? 'All' : nextStatus));
  };

  const handleConvert = async (
    id: string,
    form?: {
      companyName: string;
      primaryContact: string;
      email: string;
      phone: string;
      industry: string;
      companySize: string;
      accountManager: string;
      createJobRequirement: boolean;
    },
    requestNote?: string,
  ) => {
    try {
      const lead = leads.find(l => l.id === id);
      if (!lead) return;

      if (lead.status === 'Converted' || lead.convertedToClientId) {
        const clientLabel = lead.convertedClientName ? ` (${lead.convertedClientName})` : '';
        void requestError(
          `This lead has already been converted to a client${clientLabel}. A duplicate client will not be created.`,
        );
        return;
      }

      if (!canDirectConvertLead && !String(requestNote || '').trim()) {
        setConversionRemarkModal({ leadId: id, form });
        setConversionRemark('');
        return;
      }

      const resolvedAssignedToId =
        (form?.accountManager
          ? teamMembers.find((member) => member.name === form.accountManager)?.id
          : undefined) ||
        lead.assignedToId ||
        lead.assignedTo?.id;

      const locationParts = [lead.city, lead.state, lead.country].filter(Boolean);
      const directorName =
        form?.primaryContact?.trim() || lead.directorName || lead.contactPerson || '';
      const convertData: ConvertLeadToClientData = {
        companyName: form?.companyName?.trim() || lead.companyName,
        industry: form?.industry || lead.industry,
        companySize: form?.companySize || lead.companySize,
        website: lead.website,
        address: lead.location,
        linkedin: lead.linkedIn,
        location: lead.location || locationParts.join(', ') || undefined,
        city: lead.city,
        state: lead.state,
        country: lead.country,
        latitude: typeof lead.latitude === 'number' ? lead.latitude : undefined,
        longitude: typeof lead.longitude === 'number' ? lead.longitude : undefined,
        hiringLocations: locationParts.join(', ') || lead.city || lead.country,
        priority: lead.priority
          ? lead.priority.charAt(0) + lead.priority.slice(1).toLowerCase()
          : undefined,
        servicesNeeded: lead.servicesNeeded || lead.interestedNeeds,
        expectedBusinessValue: lead.expectedBusinessValue || lead.notes,
        assignedToId: resolvedAssignedToId,
        directorSalutation: lead.directorSalutation,
        directorName: directorName || undefined,
        contactPerson: directorName || undefined,
        email: form?.email?.trim() || lead.email,
        phone: form?.phone?.trim() || lead.phone,
        emails: lead.emails,
        phones: lead.phones,
        teamMemberDesignation: lead.teamMemberDesignation || null,
        teamMemberEmail: lead.teamMemberEmail || null,
        teamMemberPhone: lead.teamMemberPhone || null,
        otherDetails: lead.otherDetails,
        nextFollowUpDue: lead.nextFollowUp || null,
        agreementsFileName: lead.agreementsFileName || null,
        agreementsFileUrl: lead.agreementsFileUrl || null,
        agreementsUploadedAt: lead.agreementsUploadedAt || null,
        agreementLevel: lead.agreementLevel || null,
        agreementServiceChargePercent: lead.agreementServiceChargePercent || null,
        agreementContractValidity: lead.agreementContractValidity || null,
        agreementContractStartDate: lead.agreementContractStartDate || null,
        agreementContractEndDate: lead.agreementContractEndDate || null,
        agreementTimePeriod: lead.agreementTimePeriod || null,
        agreementAdvancePaymentPercent: lead.agreementAdvancePaymentPercent || null,
        agreementFreeReplacementValue: lead.agreementFreeReplacementValue ?? null,
        agreementFreeReplacementUnit: lead.agreementFreeReplacementUnit || null,
        requestNote: requestNote?.trim() || undefined,
      };

      const response = canDirectConvertLead
        ? await apiConvertLeadToClient(id, convertData)
        : await apiSubmitLeadConversionRequest(id, convertData);
      
      // Log the response
      console.log('\n=== CONVERSION RESPONSE (Frontend) ===');
      console.log(JSON.stringify(response, null, 2));
      
      const convertedClient = canDirectConvertLead ? response.data : null;

      if (!canDirectConvertLead) {
        toast.success('Conversion request sent to your department head for approval');
        void refreshConversionStatuses();
        setConversionRemarkModal(null);
        setConversionRemark('');
        return;
      }

      // Update local state
      setLeads(prev => prev.map(l => l.id === id ? {
        ...l,
        status: 'Converted' as LeadStatus,
        convertedToClientId: convertedClient?.id || l.convertedToClientId,
        convertedClientName: convertedClient?.companyName || l.convertedClientName,
      } : l));
      const previousStatus = lead.status;
      if (previousStatus !== 'Converted') {
        adjustLeadMetricCounts(previousStatus, 'Converted');
      }
      
      // Navigate to clients page after successful conversion
      router.push('/client');
    } catch (err: any) {
      console.error('Failed to convert lead:', err);
      void requestError(err.message || 'Failed to convert lead');
    }
  };

  const [statusEdit, setStatusEdit] = useState<{
    leadId: string | null;
    newStatus: LeadStatus | null;
    remark: string;
    /** Status before the inline change (optimistic UI may already show `newStatus`). */
    previousStatus: LeadStatus | null;
  }>({
    leadId: null,
    newStatus: null,
    remark: '',
    previousStatus: null,
  });

  const handleInlineStatusChange = (id: string, newStatus: LeadStatus) => {
    const previousLead = leads.find((lead) => lead.id === id);
    if (
      newStatus === 'Converted' &&
      !canDirectConvertLead
    ) {
      void requestError(
        'Submit a conversion request to convert this lead. Only department heads can set status to Converted directly.',
      );
      return;
    }
    if (
      newStatus === 'Converted' &&
      previousLead &&
      (previousLead.status === 'Converted' || previousLead.convertedToClientId)
    ) {
      const clientLabel = previousLead.convertedClientName ? ` (${previousLead.convertedClientName})` : '';
      void requestError(
        `This lead has already been converted to a client${clientLabel}. A duplicate client will not be created.`,
      );
      return;
    }
    // Optimistically update UI
    setLeads(prev => prev.map(l => (l.id === id ? { ...l, status: newStatus } : l)));
    if (previousLead && previousLead.status !== newStatus) {
      adjustLeadMetricCounts(previousLead.status, newStatus);
    }
    // Open remark editor for this row
    setStatusEdit({
      leadId: id,
      newStatus,
      remark: '',
      previousStatus: previousLead?.status ?? null,
    });
  };

  const handleSaveStatusEdit = async () => {
    if (!statusEdit.leadId || !statusEdit.newStatus) return;

    try {
      await apiUpdateLead(statusEdit.leadId, {
        status: statusEdit.newStatus,
        statusRemark: statusEdit.remark || undefined,
      });
      await handleRefresh({ silent: true });
      if (
        statusEdit.newStatus === 'Converted' &&
        statusEdit.previousStatus &&
        statusEdit.previousStatus !== 'Converted'
      ) {
        toast.success(
          'Lead converted. A client record was created — open the Clients page to view it.',
          {
            action: {
              label: 'Open CRM Clients',
              onClick: () => router.push('/client'),
            },
          }
        );
      }
    } catch (err: any) {
      console.error('Failed to update lead status with remark:', err);
      void requestError(err.message || 'Failed to update lead status');
      // Revert by refreshing from backend
      try {
        await handleRefresh();
      } catch {
        // ignore
      }
    } finally {
      setStatusEdit({ leadId: null, newStatus: null, remark: '', previousStatus: null });
    }
  };

  const handleCancelStatusEdit = async () => {
    setStatusEdit({ leadId: null, newStatus: null, remark: '', previousStatus: null });
    // Reload to ensure UI matches backend
    try {
      await handleRefresh();
    } catch {
      // ignore
    }
  };

  const handleMarkLost = async (id: string, formData?: { lostReason?: string; notes?: string }) => {
    try {
      await apiUpdateLead(id, {
        status: 'Lost',
        lostReason: formData?.lostReason,
        notes: formData?.notes,
      });
      
      // Update local state
      const previousLead = leads.find((lead) => lead.id === id);
      setLeads(prev => prev.map(l => l.id === id ? { ...l, status: 'Lost' as LeadStatus } : l));
      if (previousLead && previousLead.status !== 'Lost') {
        adjustLeadMetricCounts(previousLead.status, 'Lost');
      }
      await handleRefresh({ silent: true });
    } catch (err: any) {
      console.error('Failed to mark lead as lost:', err);
      void requestError(err.message || 'Failed to update lead');
    }
  };

  const handleDeleteLead = async (id: string) => {
    const leadToDelete = leads.find((lead) => lead.id === id);
    try {
      removeLeadOptimistically(id);
      await apiDeleteLead(id);
      await handleRefresh({ silent: true });
      toast.success(
        leadToDelete
          ? `Lead "${leadToDelete.companyName}" deleted successfully`
          : 'Lead deleted successfully'
      );
      return true;
    } catch (err: any) {
      console.error('Failed to delete lead:', err);
      await handleRefresh({ silent: true });
      void requestError(err.message || 'Failed to delete lead');
      return false;
    }
  };

  const handleRefresh = async (options?: { silent?: boolean; resetFilters?: boolean }) => {
    const nextStatus: LeadStatus | 'All' = options?.resetFilters ? 'All' : statusFilter;
    const nextSource = options?.resetFilters ? '' : sourceFilter;
    const nextRecruiter = options?.resetFilters ? '' : recruiterFilter;
    const nextPriority = options?.resetFilters ? '' : priorityFilter;
    const nextDuplicatesOnly = options?.resetFilters ? false : duplicatesOnly;
    const nextSearch = options?.resetFilters ? '' : searchQuery;
    const nextPage = options?.resetFilters ? 1 : currentPage;

    if (options?.resetFilters) {
      setStatusFilter('All');
      setSourceFilter('');
      setRecruiterFilter('');
      setPriorityFilter('');
      setDuplicatesOnly(false);
      setSearchQuery('');
      setSmartSearchLeadIds([]);
      setCurrentPage(1);
    }

    try {
      if (!options?.silent) {
        setLoading(true);
      }
      const response = await apiGetLeads(
        buildLeadsListApiParams({
          statusFilter: nextStatus,
          sourceFilter: nextSource,
          recruiterFilter: nextRecruiter,
          priorityFilter: nextPriority,
          searchQuery: nextSearch,
          matchingLeadIds: options?.resetFilters ? [] : smartSearchLeadIds,
          duplicatesOnly: nextDuplicatesOnly,
          currentPage: nextPage,
          pageSize,
        }),
      );
      
      // Backend returns: { success: true, message: "...", data: { data: [...], pagination: {...} } }
      // So response.data is { data: [...], pagination: {...} }
      const leadsPayload = response.data;
      const backendLeads = leadsPayload ? extractBackendLeads(leadsPayload) : [];
      const pagination =
        leadsPayload && typeof leadsPayload === 'object' && !Array.isArray(leadsPayload)
          ? (leadsPayload as { pagination?: { total?: number; totalPages?: number } }).pagination
          : undefined;
      
      if (!Array.isArray(backendLeads)) {
        console.error('backendLeads is not an array:', backendLeads);
        return;
      }
      
      const mappedLeads = backendLeads.map(mapBackendLeadToFrontend);
      setLeads(mappedLeads);
      setTotalEntries((previousTotal) =>
        resolveListPaginationTotal({
          paginationTotal:
            typeof pagination?.total === 'number' ? pagination.total : null,
          rowCount: mappedLeads.length,
          page: nextPage,
          pageSize,
          previousTotal,
        }),
      );
      void loadLeadMetrics();
    } catch (err: any) {
      console.error('Failed to refresh leads:', err);
    } finally {
      if (!options?.silent) {
        setLoading(false);
      }
    }
  };

  handleRefreshRef.current = handleRefresh;
  const leadsAutoLoad = useCallback(async ({ silent }: { silent: boolean }) => {
    await handleRefreshRef.current?.({ silent });
  }, []);
  usePageAutoRefresh(leadsAutoLoad, {
    events: ['jobportal:leads-changed', 'jobportal:jobs-changed'],
  });

  const clearBulkSelection = () => {
    setSelectedLeadIds([]);
    setSelectAllMatching(false);
    setBulkStatus('');
    setBulkAssignedToIds([]);
    setBulkAssignMenuOpen(false);
    setMergeLeadsOpen(false);
  };

  useEffect(() => {
    setSelectAllMatching(false);
  }, [debouncedSearchQuery, statusFilter, sourceFilter, recruiterFilter, priorityFilter, smartSearchLeadIds, duplicatesOnly]);

  useEffect(() => {
    if (!bulkAssignMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (bulkAssignMenuRef.current?.contains(event.target as Node)) return;
      setBulkAssignMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setBulkAssignMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [bulkAssignMenuOpen]);

  const buildActiveBulkFilters = () => {
    const params = buildLeadsListApiParams({
      statusFilter,
      sourceFilter,
      recruiterFilter,
      priorityFilter,
      searchQuery: debouncedSearchQuery,
      matchingLeadIds: smartSearchLeadIds,
      duplicatesOnly,
      currentPage: 1,
      pageSize: 100,
    });
    return {
      ...(params.status ? { status: params.status } : {}),
      ...(params.source ? { source: params.source } : {}),
      ...(params.assignedToId ? { assignedToId: params.assignedToId } : {}),
      ...(params.search ? { search: params.search } : {}),
      ...(params.priority ? { priority: params.priority } : {}),
      ...(params.ids ? { ids: params.ids } : {}),
    };
  };

  const effectiveSelectedCount = selectAllMatching ? totalEntries : selectedLeadIds.length;

  const selectedLeadsForMerge = useMemo(
    () => selectedLeadIds.map((id) => leads.find((lead) => lead.id === id)).filter(Boolean) as Lead[],
    [selectedLeadIds, leads],
  );

  const canMergeSelectedLeads =
    !selectAllMatching && canUpdateLead && canDeleteLead && selectedLeadIds.length === 2 && selectedLeadsForMerge.length === 2;

  const executeBulkLeadDelete = async () => {
    try {
      setBulkActionLoading(true);
      const res = await apiBulkDeleteLeads(
        selectAllMatching
          ? { selectAllMatching: true, filters: buildActiveBulkFilters() }
          : { leadIds: selectedLeadIds },
      );
      const deletedCount = res?.data?.deletedCount ?? effectiveSelectedCount;
      clearBulkSelection();
      await handleRefresh({ silent: true });
      toast.success(`Deleted ${deletedCount.toLocaleString()} lead${deletedCount === 1 ? '' : 's'} successfully`);
      return true;
    } catch (err: any) {
      console.error('Failed to bulk delete leads:', err);
      void requestError(err.message || 'Failed to delete selected leads');
      return false;
    } finally {
      setBulkActionLoading(false);
    }
  };

  const handleBulkLeadDelete = () => {
    if (selectedLeadIds.length === 0 && !selectAllMatching) return;
    setDeleteConfirmState({
      mode: 'bulk',
      count: effectiveSelectedCount,
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirmState) return;
    setDeleteConfirmLoading(true);
    let success = false;
    try {
      if (deleteConfirmState.mode === 'single' && deleteConfirmState.leadId) {
        success = await handleDeleteLead(deleteConfirmState.leadId);
      } else if (deleteConfirmState.mode === 'bulk') {
        success = await executeBulkLeadDelete();
      }
    } finally {
      setDeleteConfirmLoading(false);
      if (success) {
        setDeleteConfirmState(null);
      }
    }
  };

  const handleBulkLeadUpdate = async (updates: { status?: LeadStatus; assignedToIds?: string[] }) => {
    if (selectedLeadIds.length === 0 && !selectAllMatching) return;

    if (updates.status === 'Converted' && !canDirectConvertLead) {
      void requestError(
        'Bulk convert requires department head access. Submit conversion requests instead.',
      );
      setBulkStatus('');
      return;
    }

    const assignedToIds = [...new Set((updates.assignedToIds || []).map((id) => String(id || '').trim()).filter(Boolean))];

    try {
      setBulkActionLoading(true);
      const res = await apiBulkUpdateLeads({
        ...(selectAllMatching
          ? { selectAllMatching: true, filters: buildActiveBulkFilters() }
          : { leadIds: selectedLeadIds }),
        ...(updates.status ? { status: updates.status } : {}),
        ...(assignedToIds.length
          ? { assignedToId: assignedToIds[0], assignedToIds, assignMode: bulkAssignMode }
          : {}),
      });
      const updatedCount = res?.data?.updatedCount ?? effectiveSelectedCount;
      const memberNames = assignedToIds
        .map((id) => teamMembers.find((u) => u.id === id)?.name)
        .filter((name): name is string => Boolean(name));
      const memberLabel =
        memberNames.length === 0
          ? 'selected people'
          : memberNames.length <= 2
            ? memberNames.join(' and ')
            : `${memberNames.slice(0, 2).join(', ')} and ${memberNames.length - 2} more`;
      clearBulkSelection();
      await handleRefresh({ silent: true });
      if (assignedToIds.length) {
        toast.success(
          bulkAssignMode === 'add'
            ? `Added ${memberLabel} to ${updatedCount.toLocaleString()} lead${updatedCount === 1 ? '' : 's'}.`
            : `Assigned ${updatedCount.toLocaleString()} lead${updatedCount === 1 ? '' : 's'} to ${memberLabel}.`,
        );
      } else if (updates.status === 'Converted') {
        toast.success(
          updatedCount === 1
            ? '1 lead was converted and added as a client.'
            : `${updatedCount.toLocaleString()} leads were converted and added as clients.`,
          {
            action: {
              label: 'Open CRM Clients',
              onClick: () => router.push('/client'),
            },
          }
        );
      } else if (updates.status) {
        toast.success(`Updated status to ${updates.status} for ${updatedCount.toLocaleString()} lead${updatedCount === 1 ? '' : 's'}.`);
      }
    } catch (err: any) {
      console.error('Failed to bulk update leads:', err);
      void requestError(err.message || 'Failed to update selected leads');
    } finally {
      setBulkActionLoading(false);
    }
  };

  const handleBulkLeadStatusChange = async (status: string) => {
    setBulkStatus(status);
    if (!status) return;
    await handleBulkLeadUpdate({ status: status as LeadStatus });
  };

  const handleBulkLeadAssign = async () => {
    if (!bulkAssignedToIds.length) return;
    setBulkAssignMenuOpen(false);
    await handleBulkLeadUpdate({ assignedToIds: bulkAssignedToIds });
  };

  const bulkSelectableStatuses = canDirectConvertLead
    ? leadStatusOptions
    : leadStatusOptions.filter((status) => status !== 'Converted');

  const inlineSelectableStatuses = (currentStatus?: LeadStatus) => {
    if (canDirectConvertLead) return mergeLeadStatusOptions(leadStatusOptions, currentStatus ? [currentStatus] : []);
    return mergeLeadStatusOptions(
      leadStatusOptions.filter((status) => status !== 'Converted'),
      currentStatus ? [currentStatus] : [],
    );
  };

  const mapUiLeadToFrontend = (raw: any): Lead => {
    const base = raw && typeof raw === 'object' ? raw : {};
    const source = isLeadSource(base.source) ? base.source : undefined;
    const type = ['Company', 'Individual', 'Referral'].includes(base.type)
      ? base.type
      : 'Company';
    const status = ['New', 'Contacted', 'Qualified', 'Converted', 'Lost'].includes(base.status)
      ? base.status
      : 'New';
    const priority = ['High', 'Medium', 'Low'].includes(base.priority)
      ? base.priority
      : 'Medium';

    return {
      id: String(base.id || `aria-${Date.now()}`),
      companyName: String(base.companyName || ''),
      type,
      source,
      contactPerson: String(base.contactPerson || base.contactName || ''),
      email: String(base.email || ''),
      phone: String(base.phone || ''),
      status,
      assignedTo: base.assignedTo
        ? { name: String(base.assignedTo.name || 'Unassigned'), avatar: String(base.assignedTo.avatar || '') }
        : { name: 'Unassigned', avatar: '' },
      lastFollowUp: String(base.lastFollowUp || ''),
      nextFollowUp: base.nextFollowUp ? String(base.nextFollowUp) : undefined,
      priority,
      interestedNeeds: String(base.interestedNeeds || ''),
      notes: String(base.notes || ''),
      activities: [],
      notesList: [],
      industry: base.industry || undefined,
      companySize: base.companySize || undefined,
      website: base.website || undefined,
      linkedIn: base.linkedIn || undefined,
      location: base.location || undefined,
      designation: base.designation || undefined,
      country: base.country || undefined,
      city: base.city || undefined,
      campaignName: base.campaignName || undefined,
      sourceOther: base.sourceOther || undefined,
      createdDate: base.createdAt ? formatDateDMY(base.createdAt) : undefined,
    };
  };

  useEffect(() => {
    function handleAriaPayload(event: Event) {
      const customEvent = event as CustomEvent<any>;
      const payload = customEvent.detail;
      if (!payload || !payload.action) return;

      switch (payload.action) {
        case 'INSERT_ROW':
          if (payload.data) {
            const lead = mapUiLeadToFrontend(payload.data);
            setLeads((prev) => [lead, ...prev]);
          }
          break;
        case 'BULK_INSERT':
        case 'BULK_INSERT_ROWS':
          if (Array.isArray(payload.rows)) {
            const mappedRows = payload.rows.map(mapUiLeadToFrontend);
            setLeads((prev) => [...mappedRows, ...prev]);
          }
          break;
        case 'UPDATE_ROW':
          if (payload.data?.id) {
            const lead = mapUiLeadToFrontend(payload.data);
            setLeads((prev) => prev.map((item) => (item.id === lead.id ? { ...item, ...lead } : item)));
          }
          break;
        case 'DELETE_ROW':
          if (payload.data?.id) {
            setLeads((prev) => prev.filter((lead) => lead.id !== payload.data.id));
          } else if (payload.rowId) {
            setLeads((prev) => prev.filter((lead) => lead.id !== payload.rowId));
          }
          break;
        case 'BULK_DELETE_ROWS':
          if (Array.isArray(payload.rowIds)) {
            setLeads((prev) => prev.filter((lead) => !payload.rowIds.includes(lead.id)));
          }
          break;
        case 'REPLACE_TABLE':
          if (Array.isArray(payload.rows)) {
            setLeads(payload.rows.map(mapUiLeadToFrontend));
          } else {
            void handleRefresh();
          }
          break;
        case 'HIGHLIGHT_ROWS':
          if (Array.isArray(payload.highlightRows)) {
            setHighlightedRows(payload.highlightRows);
            setTimeout(() => setHighlightedRows([]), 3000);
          }
          break;
        case 'RESTORE_ROW':
          void handleRefresh();
          break;
        default:
          if (payload.type === 'REVERSE' && payload.action === 'DELETE_ROW' && payload.rowId) {
            setLeads((prev) => prev.filter((l) => l.id !== payload.rowId));
          }
          if (payload.type === 'REVERSE' && payload.action === 'BULK_DELETE_ROWS' && Array.isArray(payload.rowIds)) {
            setLeads((prev) => prev.filter((l) => !payload.rowIds.includes(l.id)));
          }
          break;
      }

      if (payload.metricsUpdate) {
        setMetrics((prev) => {
          const next = { ...prev };
          Object.entries(payload.metricsUpdate).forEach(([key, val]: [string, any]) => {
            const metricKey = key as keyof typeof next;
            if (val?.newTotal !== undefined) {
              next[metricKey] = val.newTotal;
            } else if (val?.delta !== undefined) {
              next[metricKey] = (next[metricKey] || 0) + val.delta;
            }
          });
          return next;
        });
      }
    }

    window.addEventListener('aria-ui-payload', handleAriaPayload as EventListener);
    return () => window.removeEventListener('aria-ui-payload', handleAriaPayload as EventListener);
  }, []);

  const leadsTableRef = useRef<HTMLTableElement>(null);
  useFitVisibleTableRows(leadsTableRef, true, filteredLeads.length, PH2_DENSE_ROW_FIT);

  return (
    <div className="ph2-page-shell flex h-[calc(100dvh-3.5rem)] w-full min-w-0 max-w-full flex-col overflow-hidden text-slate-900">
      {/* Main Content — viewport-locked so only the table body scrolls */}
      <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <div className="hry-aurora" aria-hidden />
        {/* Header */}
        <header className="no-scrollbar flex min-h-0 shrink-0 flex-nowrap items-center justify-between gap-2 overflow-x-auto bg-transparent px-2 py-1.5 sm:gap-3 sm:px-4 lg:px-5">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <div className="hry-title-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-white ring-1 ring-white/30 sm:h-11 sm:w-11">
              <Target className="h-4 w-4 sm:h-5 sm:w-5" strokeWidth={2.2} />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-semibold leading-none tracking-tight text-[#101B35] sm:text-[1.4rem]">Leads</h1>
              <p className="mt-1 hidden text-xs font-medium text-slate-500 xl:block">Manage and track your leads efficiently</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {canCreateLead ? (
              <button
                type="button"
                onClick={() => {
                  setCreateLeadMode('manual');
                  setAddLeadWithAi(false);
                  setAddLeadDrawerOpen(true);
                }}
                className={`${LEADS_HEADER_PILL_PRIMARY} !w-auto !px-4`}
              >
                <Plus size={14} className="text-white" strokeWidth={2.5} />
                <span>Create lead</span>
              </button>
            ) : null}
            <HeaderMore>
            <ShowSummaryCardsButton
              open={showSummaryCards}
              onToggle={() => setShowSummaryCards((open) => !open)}
            />
            {canCreateLead ? (
              <>
                <button
                  type="button"
                  disabled={!publicLeadFormLink || publicLeadFormLinkLoading}
                  onClick={() => setShareLeadFormMemberOpen(true)}
                  className={LEADS_HEADER_PILL_ICON}
                  title="Send to member"
                  aria-label="Send to member"
                >
                  <Share2 size={16} strokeWidth={2.25} />
                </button>
                <LeadFormAccessButton
                  disabled={!publicLeadFormLink || publicLeadFormLinkLoading}
                  className={LEADS_HEADER_PILL_ICON}
                />
              </>
            ) : null}
            {(canDeleteLead || canUpdateLead) && (
              <button
                type="button"
                onClick={() => setRecycleBinDrawerOpen(true)}
                className={LEADS_HEADER_PILL_ICON}
                title="Deleted leads"
              >
                <Inbox size={17} strokeWidth={2.25} />
              </button>
            )}
            {isAuthenticated === false && (
              <a href="/login" className="px-3 py-2 text-sm font-medium text-slate-600">
                Log in
              </a>
            )}
            <button type="button" onClick={openExportModal} className={`${LEADS_HEADER_PILL} !w-auto !px-3`} title="Export">
              <Download size={16} className="text-indigo-500" strokeWidth={2.25} />
              <span>Export</span>
            </button>
            {canCreateLead && (
              <button type="button" onClick={() => setImportDrawerOpen(true)} className={`${LEADS_HEADER_PILL} !w-auto !px-3`} title="Import">
                <Upload size={16} className="text-indigo-500" strokeWidth={2.25} />
                <span>Import</span>
              </button>
            )}
            {canCreateLead && (
              <button
                type="button"
                onClick={() => {
                  if (leadAiGate.locked) {
                    void leadAiGate.confirmAndUnlock();
                    return;
                  }
                  setCreateLeadMode('ai');
                  setAddLeadWithAi(true);
                  setAddLeadDrawerOpen(true);
                }}
                className={`${LEADS_HEADER_PILL} !w-auto !px-3`}
              >
                {leadAiGate.locked ? <Lock size={14} /> : <Sparkles size={14} className="text-violet-500" />}
                <span>Create with AI</span>
              </button>
            )}
            </HeaderMore>
          </div>
        </header>

        {/* Content: optional stats; table body scrolls inside its panel */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden px-2 py-1.5 sm:px-3 sm:py-2 lg:px-4">
          {showSummaryCards ? (
            <div className={PH2_KPI_ROW_CLASS}>
              {loading ? (
                (['blue', 'yellow', 'purple', 'green', 'gray'] as SummaryCardColor[]).map((c, i) => (
                  <SummaryCardSkeleton key={i} color={c} />
                ))
              ) : (
                <>
                  <SummaryCard
                    label="NEW LEADS"
                    count={metrics.NEW_LEADS}
                    color="blue"
                    icon={<Plus size={16} strokeWidth={2.35} />}
                    active={statusFilter === 'New'}
                    onClick={() => handleStatusCardClick('New')}
                  />
                  <SummaryCard
                    label="CONTACTED"
                    count={metrics.CONTACTED}
                    color="yellow"
                    icon={<Phone size={16} strokeWidth={2.35} />}
                    active={statusFilter === 'Contacted'}
                    onClick={() => handleStatusCardClick('Contacted')}
                  />
                  <SummaryCard
                    label="QUALIFIED"
                    count={metrics.QUALIFIED}
                    color="purple"
                    icon={<Target size={16} strokeWidth={2.35} />}
                    active={statusFilter === 'Qualified'}
                    onClick={() => handleStatusCardClick('Qualified')}
                  />
                  <SummaryCard
                    label="CONVERTED"
                    count={metrics.CONVERTED}
                    color="green"
                    icon={<CheckCircle size={16} strokeWidth={2.35} />}
                    active={statusFilter === 'Converted'}
                    onClick={() => handleStatusCardClick('Converted')}
                  />
                  <SummaryCard
                    label="LOST"
                    count={metrics.LOST}
                    color="gray"
                    icon={<XCircle size={16} strokeWidth={2.35} />}
                    active={statusFilter === 'Lost'}
                    onClick={() => handleStatusCardClick('Lost')}
                  />
                </>
              )}
            </div>
          ) : null}

          {/* Floating glass filters + opaque table */}
          <div className="mb-0 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <div className="hry-filter-bar no-scrollbar mb-2 flex shrink-0 flex-nowrap items-center gap-1.5 overflow-x-auto overflow-y-hidden rounded-2xl p-2 sm:mb-3 sm:gap-2 sm:p-2.5">
              <div className="relative w-36 shrink-0 sm:w-44 lg:w-52">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-indigo-400" size={16} strokeWidth={2.25} />
                <input 
                  type="text" 
                  placeholder="Search company, email, or contact..." 
                  className="h-9 w-full rounded-full border border-white/70 bg-white/85 pl-10 pr-3 text-xs text-slate-800 placeholder:text-slate-400 transition-all duration-200 focus:border-[#3867FF]/40 focus:outline-none focus:ring-2 focus:ring-[#3867FF]/20"
                  value={searchQuery}
                  onChange={(e) => {
                    setCurrentPage(1);
                    setSearchQuery(e.target.value);
                  }}
                />
              </div>

              <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                <SmartSearchToggleButton
                  open={leadsSmartSearch.open}
                  onToggle={() => leadsSmartSearch.setOpen((value) => !value)}
                />
                <select 
                  className={LEADS_FILTER_SELECT}
                  value={statusFilter}
                  onChange={(e) => {
                    setCurrentPage(1);
                    setStatusFilter(e.target.value as LeadStatus | 'All');
                  }}
                >
                  <option value="All">All Status</option>
                  {leadStatusOptions.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>

                <select
                  className={LEADS_FILTER_SELECT}
                  value={sourceFilter}
                  onChange={(e) => {
                    setCurrentPage(1);
                    setSourceFilter(e.target.value);
                  }}
                >
                  <option value="">All Sources</option>
                  {LEAD_SOURCE_OPTIONS.map((source) => (
                    <option key={source} value={source}>
                      {source}
                    </option>
                  ))}
                </select>

                <SearchableToolbarFilterSelect
                  value={recruiterFilter}
                  onChange={(next) => {
                    setCurrentPage(1);
                    setRecruiterFilter(next);
                  }}
                  options={teamMembers.map((user) => ({
                    value: user.id,
                    label: user.name,
                    searchText: user.id,
                  }))}
                  placeholder="All team members"
                  allLabel="All team members"
                  className="w-[9.5rem] xl:w-[11.75rem]"
                  ariaLabel="Filter by team member"
                  searchPlaceholder="Search team members…"
                />

                <TableColumnsMenu
                  columns={LEAD_TABLE_COLUMNS}
                  isVisible={leadColumnVisibility.isVisible}
                  onToggle={leadColumnVisibility.toggle}
                  onReset={leadColumnVisibility.resetToDefault}
                  unlockedVisibleCount={leadColumnVisibility.unlockedVisibleCount}
                  summaryClassName={LEADS_FILTER_SELECT}
                  dynamicSection={
                    availableDynamicColumnLabels.length > 0
                      ? {
                          title: 'Custom fields',
                          labels: availableDynamicColumnLabels,
                          selectedLabels: selectedDynamicColumnLabels,
                          onToggleLabel: (label) => {
                            setSelectedDynamicColumnLabels((prev) => {
                              const exists = prev.some((item) => item.toLowerCase() === label.toLowerCase());
                              return exists
                                ? prev.filter((item) => item.toLowerCase() !== label.toLowerCase())
                                : [...prev, label];
                            });
                          },
                        }
                      : undefined
                  }
                />

                <button
                  type="button"
                  className={`flex h-8 sm:h-9 shrink-0 items-center gap-1 rounded-full px-2 sm:px-3 text-xs font-semibold transition-colors ${
                    duplicatesOnly
                      ? 'bg-amber-500 text-white shadow-sm hover:bg-amber-600'
                      : 'border border-white/70 bg-white/80 text-amber-700 hover:border-amber-300 hover:bg-amber-50'
                  }`}
                  onClick={() => {
                    setCurrentPage(1);
                    setDuplicatesOnly((prev) => !prev);
                  }}
                  title="Show original leads next to their import duplicates (… copy)"
                  aria-pressed={duplicatesOnly}
                >
                  <GitMerge size={15} className="shrink-0" strokeWidth={2.35} />
                  <span className={LEADS_BTN_LABEL}>Duplicates</span>
                </button>

                <button 
                  type="button"
                  className="flex h-8 sm:h-9 shrink-0 items-center gap-1 rounded-full px-2 sm:px-3 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50 hover:text-rose-700"
                  onClick={() => {
                    clearAllTableFilters();
                    leadsSmartSearch.setOpen(false);
                  }}
                  title="Clear filters"
                >
                  <XCircle size={15} className="shrink-0 text-rose-500" strokeWidth={2.35} />
                  <span className={LEADS_BTN_LABEL}>Clear</span>
                </button>
              </div>
            </div>

            {leadsSmartSearch.open ? (
              <div className="hry-glass mb-3 shrink-0 overflow-hidden rounded-2xl">
                <SmartSearchPromptPanel
                  prompt={leadsSmartSearch.prompt}
                  onPromptChange={leadsSmartSearch.setPrompt}
                  onApply={leadsSmartSearch.handleApply}
                  previewKeywords={leadsSmartSearch.previewKeywords}
                  examples={leadsSmartSearch.examples}
                  onExampleClick={leadsSmartSearch.handleExample}
                  entityLabel="leads"
                  applying={leadsSmartSearch.applying}
                  placeholder={`Searches your lead database by ${LEAD_SMART_SEARCH_FIELD_GUIDE} — e.g. high interest technology leads in California company Acme`}
                />
              </div>
            ) : null}

            {hasActiveTableFilters ? (
              <div className="hry-glass mb-3 flex shrink-0 flex-wrap items-center gap-2 rounded-2xl px-3 py-2 sm:px-4">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Active keywords
                </span>
                {activeFilterChips.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={chip.onRemove}
                    className={`inline-flex items-center gap-1 rounded-full border pl-2.5 pr-1.5 py-0.5 text-[11px] font-medium shadow-sm transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-800 ${keywordChipClass(chip.kind)}`}
                    title={`Remove keyword ${chip.label}`}
                  >
                    <span className="max-w-[200px] truncate">{chip.label}</span>
                    <X size={12} strokeWidth={2.5} className="shrink-0 opacity-60" />
                  </button>
                ))}
                <button
                  type="button"
                  onClick={clearAllTableFilters}
                  className="text-[11px] font-semibold text-rose-600 hover:text-rose-700"
                >
                  Clear all
                </button>
                {!loading && !error ? (
                  <span className="ml-auto text-[11px] font-medium text-slate-500">
                    {totalEntries} matching lead{totalEntries === 1 ? '' : 's'} in database
                  </span>
                ) : null}
              </div>
            ) : null}

            <div className="hry-table-shell relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl">
            {/* Leads Table — vertical + horizontal scroll stay inside this panel */}
            <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
              <Ph2TableRefreshingOverlay
                show={Boolean((loading || leadsSmartSearch.applying) && leads.length > 0)}
                label={
                  leadsSmartSearch.applying
                    ? 'Searching leads… please wait'
                    : 'Loading leads…'
                }
              />
              <div className="ph2-table-body-scroll min-h-0 min-w-0 flex-1 overflow-x-auto overflow-y-auto">
                {loading && leads.length === 0 && <TableSkeleton rows={8} columns={6} withAvatar />}
                {error && !loading && leads.length === 0 && (
                  <div className="p-10 text-center text-sm text-rose-600 font-medium">Error: {error}</div>
                )}
                {(leads.length > 0 || (!loading && !error)) && (
                  <table
                    id="leads-main-table"
                    ref={leadsTableRef}
                    className={LEADS_TABLE_CLASS}
                    aria-label="Leads"
                  >
                    <thead className="sticky top-0 z-10">
                      <tr className="border-b border-slate-100 bg-white text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400">
                        <th className={LEADS_STICKY_SELECT}>
                          <SelectionCheckbox
                            checked={selectAllMatching || allVisibleSelected}
                            onChange={toggleSelectAll}
                          />
                        </th>
                        <th className={LEADS_STICKY_LEAD}>Lead</th>
                        {leadColumnVisibility.isVisible('source') ? (
                          <th>Source</th>
                        ) : null}
                        {leadColumnVisibility.isVisible('contact') ? (
                          <th>Contact</th>
                        ) : null}
                        {selectedDynamicColumnLabels.map((label) => (
                          <th key={label}>
                            {label}
                          </th>
                        ))}
                        {leadColumnVisibility.isVisible('status') ? (
                          <th>Status</th>
                        ) : null}
                        {leadColumnVisibility.isVisible('assignedTo') ? (
                          <th>Assigned To</th>
                        ) : null}
                        {leadColumnVisibility.isVisible('followUp') ? (
                          <th>Last Follow-up</th>
                        ) : null}
                        {leadColumnVisibility.isVisible('type') ? (
                          <th>Lead type</th>
                        ) : null}
                        {leadColumnVisibility.isVisible('priority') ? (
                          <th>Priority</th>
                        ) : null}
                        {leadColumnVisibility.isVisible('email') ? (
                          <th>Email</th>
                        ) : null}
                        {leadColumnVisibility.isVisible('phone') ? (
                          <th>Phone</th>
                        ) : null}
                        {leadColumnVisibility.isVisible('industry') ? (
                          <th>Industry</th>
                        ) : null}
                        {leadColumnVisibility.isVisible('companySize') ? (
                          <th>Company size</th>
                        ) : null}
                        {leadColumnVisibility.isVisible('location') ? (
                          <th>Location</th>
                        ) : null}
                        {leadColumnVisibility.isVisible('website') ? (
                          <th>Website</th>
                        ) : null}
                        {leadColumnVisibility.isVisible('designation') ? (
                          <th>Designation</th>
                        ) : null}
                        {leadColumnVisibility.isVisible('needs') ? (
                          <th>Services needed</th>
                        ) : null}
                        {leadColumnVisibility.isVisible('expectedValue') ? (
                          <th>Expected value</th>
                        ) : null}
                        {leadColumnVisibility.isVisible('createdDate') ? (
                          <th>Created</th>
                        ) : null}
                        {leadColumnVisibility.isVisible('convertedClient') ? (
                          <th>Converted client</th>
                        ) : null}
                        {showLeadAiAlertColumn ? <WorkspaceAlertTableHeader /> : null}
                        {leadColumnVisibility.isVisible('audit') ? <TableAuditColumnHeader /> : null}
                        <th className={LEADS_STICKY_ACTIONS}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredLeads.length === 0 ? (
                        <tr>
                          <td
                            colSpan={
                              leadColumnVisibility.visibleCount +
                              selectedDynamicColumnLabels.length +
                              (showLeadAiAlertColumn ? 1 : 0)
                            }
                            className="px-4 py-12 text-center"
                          >
                            <p className="text-sm font-medium text-slate-500">
                              {duplicatesOnly ? 'No duplicate leads found' : 'No leads match your filters'}
                            </p>
                            <p className="mt-1 text-xs text-slate-400">
                              {duplicatesOnly
                                ? 'No original + “copy” pairs match the current filters'
                                : 'Try adjusting search or clear filters'}
                            </p>
                          </td>
                        </tr>
                      ) : (
                        filteredLeads.map((lead) => {
                          const isCopyDuplicate = isLeadDuplicateCopyName(lead.companyName);
                          return (
                          <tr
                            key={lead.id}
                            className={`group border-b border-slate-100/90 transition-colors duration-150 ${
                              highlightedRows.includes(lead.id)
                                ? 'bg-amber-50/90 hover:bg-amber-50'
                                : selectedLeadIds.includes(lead.id)
                                  ? 'bg-indigo-50/70 hover:bg-indigo-50/90'
                                  : selectedLeadId === lead.id
                                    ? 'bg-slate-50 hover:bg-slate-50'
                                    : duplicatesOnly && isCopyDuplicate
                                      ? 'bg-amber-50/40 hover:bg-amber-50/70'
                                      : duplicatesOnly
                                        ? 'bg-emerald-50/30 hover:bg-emerald-50/50'
                                        : 'bg-white hover:bg-slate-50/80'
                            }`}
                          >
                            <td className={LEADS_STICKY_SELECT} onClick={(e) => e.stopPropagation()}>
                              <SelectionCheckbox
                                checked={selectAllMatching || selectedLeadIds.includes(lead.id)}
                                onChange={() => toggleLeadSelection(lead.id)}
                              />
                            </td>
                            <td className={LEADS_STICKY_LEAD}>
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="shrink-0">
                                  <TableBrandAvatar
                                    name={getLeadListDisplayName(lead)}
                                    size="xs"
                                    showStatusDot={false}
                                    statusDotTitle={`Lead: ${lead.status}`}
                                  />
                                </span>
                                <div className="flex min-w-0 items-center gap-1.5">
                                <button
                                  type="button"
                                  className="min-w-0 truncate text-left text-[13px] font-semibold leading-none text-slate-900 hover:text-indigo-700 transition-colors"
                                  title={getLeadListDisplayName(lead)}
                                  onClick={() => {
                                    void openLeadDrawerWithFreshData(lead, 'view');
                                  }}
                                >
                                  {getLeadListDisplayName(lead)}
                                </button>
                                {duplicatesOnly ? (
                                  <span
                                    className={`shrink-0 rounded-full px-1.5 py-0 text-[10px] font-semibold ring-1 ${
                                      isCopyDuplicate
                                        ? 'bg-amber-100 text-amber-800 ring-amber-200/80'
                                        : 'bg-emerald-100 text-emerald-800 ring-emerald-200/80'
                                    }`}
                                  >
                                    {isCopyDuplicate ? 'Duplicate' : 'Original'}
                                  </span>
                                ) : null}
                                {(() => {
                                  const conversion = getStatusForLead(lead.id);
                                  if (conversion.status === 'pending') {
                                    return (
                                      <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0 text-[10px] font-medium text-amber-800 ring-1 ring-amber-200/80">
                                        Conversion pending
                                      </span>
                                    );
                                  }
                                  if (conversion.status === 'accepted') {
                                    return (
                                      <span className="shrink-0 rounded-full bg-emerald-100 px-1.5 py-0 text-[10px] font-medium text-emerald-800 ring-1 ring-emerald-200/80">
                                        Conversion approved
                                      </span>
                                    );
                                  }
                                  if (conversion.status === 'rejected') {
                                    return (
                                      <span
                                        className="max-w-[9rem] shrink-0 truncate rounded-full bg-rose-100 px-1.5 py-0 text-[10px] font-medium text-rose-800 ring-1 ring-rose-200/80"
                                        title={conversion.reviewNote || 'Conversion request was rejected'}
                                      >
                                        Conversion rejected
                                      </span>
                                    );
                                  }
                                  return null;
                                })()}
                                </div>
                              </div>
                            </td>
                            {leadColumnVisibility.isVisible('source') ? (
                              <td onClick={(e) => e.stopPropagation()}>
                                <SourceCell lead={lead} />
                              </td>
                            ) : null}
                            {leadColumnVisibility.isVisible('contact') ? (
                              <td>
                                <div
                                  className="min-w-0 truncate"
                                  title={
                                    formatDirectorDisplay(
                                      lead.directorSalutation,
                                      lead.directorName || lead.contactPerson || lead.contactName,
                                    ) ||
                                    formatContactListDisplay(lead.phones, lead.phone) ||
                                    undefined
                                  }
                                >
                                  <span className="text-[13px] font-semibold leading-none text-slate-800">
                                    {formatDirectorDisplay(
                                      lead.directorSalutation,
                                      lead.directorName || lead.contactPerson || lead.contactName,
                                    ) ||
                                      formatContactListDisplay(lead.phones, lead.phone) ||
                                      '—'}
                                  </span>
                                </div>
                              </td>
                            ) : null}
                            {selectedDynamicColumnLabels.map((label) => {
                              const value = getLeadDynamicFieldValue(lead, label);
                              return (
                                <td key={`${lead.id}-${label}`}>
                                  <span className="line-clamp-1 text-[13px] font-normal text-slate-700">
                                    {value || '—'}
                                  </span>
                                </td>
                              );
                            })}
                            {leadColumnVisibility.isVisible('status') ? (
                              <td onClick={(e) => e.stopPropagation()}>
                                <div className="flex flex-col gap-1">
                                  {canUpdateLead ? (
                                    <select
                                      className={leadStatusChipClass(lead.status)}
                                      value={lead.status}
                                      onChange={(e) =>
                                        handleInlineStatusChange(lead.id, e.target.value as LeadStatus)
                                      }
                                    >
                                      {inlineSelectableStatuses(lead.status).map((status) => (
                                        <option key={status} value={status}>
                                          {status}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <StatusTag status={lead.status} />
                                  )}

                                  {canUpdateLead && statusEdit.leadId === lead.id && (
                                    <div className="flex items-center gap-2">
                                      <input
                                        type="text"
                                        placeholder="Add remark for this status change"
                                        className="flex-1 px-2 py-1 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                                        value={statusEdit.remark}
                                        onChange={(e) =>
                                          setStatusEdit((prev) => ({
                                            ...prev,
                                            remark: e.target.value,
                                          }))
                                        }
                                      />
                                      <button
                                        type="button"
                                        className="px-2 py-1 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700"
                                        onClick={handleSaveStatusEdit}
                                      >
                                        Save
                                      </button>
                                      <button
                                        type="button"
                                        className="px-2 py-1 text-xs font-medium text-slate-600 bg-slate-100 rounded-md hover:bg-slate-200"
                                        onClick={handleCancelStatusEdit}
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </td>
                            ) : null}
                            {leadColumnVisibility.isVisible('assignedTo') ? (
                              <td>
                                <AssigneeAvatars
                                  lead={lead}
                                />
                              </td>
                            ) : null}
                            {leadColumnVisibility.isVisible('followUp') ? (
                              <td>
                                <LeadFollowUpTableCell lastFollowUp={lead.lastFollowUp} />
                              </td>
                            ) : null}
                            {leadColumnVisibility.isVisible('type') ? (
                              <td className="text-[13.5px] text-slate-600">
                                {lead.type || '—'}
                              </td>
                            ) : null}
                            {leadColumnVisibility.isVisible('priority') ? (
                              <td>
                                {lead.priority ? <PriorityTag priority={lead.priority} /> : (
                                  <span className="text-[13.5px] text-slate-400">—</span>
                                )}
                              </td>
                            ) : null}
                            {leadColumnVisibility.isVisible('email') ? (
                              <td className="text-[13.5px] text-slate-600">
                                <span
                                  className="block max-w-[14rem] truncate"
                                  title={formatContactListDisplay(lead.emails, lead.email) || undefined}
                                >
                                  {formatContactListDisplay(lead.emails, lead.email) || '—'}
                                </span>
                              </td>
                            ) : null}
                            {leadColumnVisibility.isVisible('phone') ? (
                              <td className="text-[13.5px] text-slate-600">
                                {formatContactListDisplay(lead.phones, lead.phone) || '—'}
                              </td>
                            ) : null}
                            {leadColumnVisibility.isVisible('industry') ? (
                              <td className="text-[13.5px] text-slate-600">
                                {lead.industry || '—'}
                              </td>
                            ) : null}
                            {leadColumnVisibility.isVisible('companySize') ? (
                              <td className="text-[13.5px] text-slate-600">
                                {lead.companySize || '—'}
                              </td>
                            ) : null}
                            {leadColumnVisibility.isVisible('location') ? (
                              <td className="text-[13.5px] text-slate-600">
                                {formatLocationCell({
                                  location: lead.location,
                                  country: lead.country,
                                  city: lead.city,
                                  state: lead.state,
                                })}
                              </td>
                            ) : null}
                            {leadColumnVisibility.isVisible('website') ? (
                              <td>
                                {lead.website ? (
                                  <span
                                    className="block max-w-[10rem] truncate text-[13.5px] text-slate-600"
                                    title={lead.website}
                                  >
                                    {lead.website.replace(/^https?:\/\//i, '')}
                                  </span>
                                ) : (
                                  <span className="text-[13.5px] text-slate-400">—</span>
                                )}
                              </td>
                            ) : null}
                            {leadColumnVisibility.isVisible('designation') ? (
                              <td className="text-[13.5px] text-slate-600">
                                {lead.designation || lead.teamMemberDesignation || '—'}
                              </td>
                            ) : null}
                            {leadColumnVisibility.isVisible('needs') ? (
                              <td>
                                <span
                                  className="line-clamp-2 max-w-[12rem] text-[13.5px] text-slate-700"
                                  title={lead.interestedNeeds || lead.servicesNeeded || undefined}
                                >
                                  {lead.interestedNeeds || lead.servicesNeeded || '—'}
                                </span>
                              </td>
                            ) : null}
                            {leadColumnVisibility.isVisible('expectedValue') ? (
                              <td className="text-[13.5px] text-slate-600">
                                {lead.expectedBusinessValue || '—'}
                              </td>
                            ) : null}
                            {leadColumnVisibility.isVisible('createdDate') ? (
                              <td className="text-[13.5px] text-slate-600">
                                {lead.createdDate ? formatDateDMY(lead.createdDate) || lead.createdDate : '—'}
                              </td>
                            ) : null}
                            {leadColumnVisibility.isVisible('convertedClient') ? (
                              <td className="text-[13.5px] text-slate-600">
                                {lead.convertedClientName || '—'}
                              </td>
                            ) : null}
                            {showLeadAiAlertColumn ? (
                              <td>
                                <WorkspaceAlertTableCell alerts={workspaceAlertsByEntityId?.[lead.id]} />
                              </td>
                            ) : null}
                            {leadColumnVisibility.isVisible('audit') ? (
                              <TableAuditCell audit={lead.auditMeta} hideUnchangedUpdated />
                            ) : null}
                            <td className={LEADS_STICKY_ACTIONS} onClick={(e) => e.stopPropagation()}>
                              <div className="inline-flex items-center justify-end gap-0.5">
                                {SHOW_TABLE_ROW_EDIT_ICON &&
                                lead.status !== 'Converted' &&
                                !lead.convertedToClientId ? (
                                  <button
                                    type="button"
                                    className={`${LEADS_ACTION_BTN} text-[#3867FF] hover:bg-blue-50 hover:text-[#274fd6]`}
                                    title="Edit Lead"
                                    onClick={() => {
                                      void openLeadDrawerWithFreshData(lead, 'edit');
                                    }}
                                  >
                                    <Pencil size={15} strokeWidth={2.2} />
                                  </button>
                                ) : null}
                                {canConvertLead && lead.status !== 'Converted' && !lead.convertedToClientId && (
                                  (() => {
                                    const conversion = getStatusForLead(lead.id);
                                    const canSend = canInitiateSentRequest(conversion);
                                    const isResend = conversion.status === 'rejected';

                                    if (isResend) {
                                      return (
                                        <button
                                          type="button"
                                          className={`${LEADS_ACTION_BTN} text-emerald-500 hover:bg-emerald-50 hover:text-emerald-700`}
                                          title="Resend conversion request"
                                          onClick={() => void handleConvert(lead.id)}
                                        >
                                          <RefreshCcw size={15} strokeWidth={2.2} />
                                        </button>
                                      );
                                    }

                                    return (
                                      <button
                                        type="button"
                                        disabled={!canSend}
                                        className={`${LEADS_ACTION_BTN} ${
                                          canSend
                                            ? 'text-emerald-500 hover:bg-emerald-50 hover:text-emerald-700'
                                            : 'cursor-not-allowed text-slate-300'
                                        }`}
                                        title={
                                          conversion.status === 'pending'
                                            ? 'Conversion request is pending approval'
                                            : conversion.status === 'accepted'
                                              ? 'Conversion request already approved'
                                              : 'Convert to Client'
                                        }
                                        aria-disabled={!canSend}
                                        onClick={() => {
                                          if (!canSend) return;
                                          void handleConvert(lead.id);
                                        }}
                                      >
                                        <UserPlus size={15} strokeWidth={2.2} />
                                      </button>
                                    );
                                  })()
                                )}
                                {canDeleteLead && (
                                  <button
                                    type="button"
                                    className={`${LEADS_ACTION_BTN} text-rose-400 hover:bg-rose-50 hover:text-rose-600`}
                                    title="Delete Lead"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setDeleteConfirmState({
                                        mode: 'single',
                                        leadId: lead.id,
                                        companyName: lead.companyName,
                                      });
                                    }}
                                  >
                                    <Trash2 size={15} strokeWidth={2.2} />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
            {(leads.length > 0 || (!loading && !error)) && (
              <div className="mt-0 w-full shrink-0 border-t border-slate-100/80 bg-white/90 px-3 py-2">
                <PaginationAll
                  initialPage={currentPage}
                  totalPages={Math.max(1, Math.ceil(totalEntries / pageSize))}
                  totalCount={totalEntries}
                  pageSize={pageSize}
                  pageSizeOptions={[...TABLE_PAGE_SIZE_OPTIONS]}
                  onPageSizeChange={(n) => {
                    if (!(TABLE_PAGE_SIZE_OPTIONS as readonly number[]).includes(n)) return;
                    setPageSize(n as TablePageSize);
                    setCurrentPage(1);
                  }}
                  itemLabel="leads"
                  page={currentPage}
                  onPageChange={setCurrentPage}
                />
              </div>
            )}
            </div>
          </div>
        </div>

        <LeadDetailsDrawer
            lead={selectedLead ?? null}
            addLeadMode={addLeadDrawerOpen}
            initialOpenAiChat={addLeadWithAi}
            initialMode={selectedLeadDrawerMode}
            onClose={() => {
              setSelectedLeadId(null);
              setSelectedLeadDrawerMode('view');
              setAddLeadDrawerOpen(false);
              setAddLeadWithAi(false);
              if (searchParams.get('leadId')) {
                const sp = new URLSearchParams(searchParams.toString());
                sp.delete('leadId');
                pendingDeepLinkLeadIdRef.current = null;
                const qs = sp.toString();
                router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
              }
            }}
            onOpenExistingLead={(leadId) => {
              setAddLeadDrawerOpen(false);
              setAddLeadWithAi(false);
              setSelectedLeadDrawerMode('view');
              setSelectedLeadId(leadId);
            }}
            onAddLead={async (_data, createdLead) => {
              try {
                // Clear list filters first so the next fetch (and 45s auto-refresh) cannot
                // hide the new lead behind assignee/source/priority/smart-search filters.
                setStatusFilter('All');
                setSourceFilter('');
                setRecruiterFilter('');
                setPriorityFilter('');
                setSearchQuery('');
                setSmartSearchLeadIds([]);
                setCurrentPage(1);

                if (createdLead) {
                  const mappedLead = mapBackendLeadToFrontend(createdLead);
                  mergeLeadOptimistically(mappedLead);
                }
                await handleRefresh({ silent: true, resetFilters: true });
                setAddLeadDrawerOpen(false);
                setAddLeadWithAi(false);
                toast.success('Lead created successfully');
              } catch (err: any) {
                console.error('Failed to add lead:', err);
              }
            }}
            onUpdateLead={async (updatedLead) => {
              try {
                const mapped = updatedLead ? mapBackendLeadToFrontend(updatedLead) : null;
                const prevStatus = mapped ? leads.find((l) => l.id === mapped.id)?.status : undefined;
                if (mapped) {
                  replaceLeadOptimistically(mapped);
                }
                await handleRefresh({ silent: true });
                const convertedNow =
                  mapped?.status === 'Converted' &&
                  prevStatus &&
                  prevStatus !== 'Converted';
                if (convertedNow) {
                  setSelectedLeadId(null);
                  setSelectedLeadDrawerMode('view');
                  setAddLeadDrawerOpen(false);
                  toast.success(
                    'Lead converted. A client record was created — open the Clients page to view it.',
                    {
                      action: {
                        label: 'Open CRM Clients',
                        onClick: () => router.push('/client'),
                      },
                    },
                  );
                } else if (mapped) {
                  toast.success('Lead updated successfully');
                } else {
                  toast.success('Lead updated successfully');
                }
              } catch (err: any) {
                console.error('Failed to update lead:', err);
                toast.error(err?.message || 'Failed to refresh lead after save');
              }
            }}
            onConvert={canConvertLead ? handleConvert : undefined}
            onMarkLost={canUpdateLead ? handleMarkLost : undefined}
            onDeleteLead={canDeleteLead ? handleDeleteLead : undefined}
            onAssignLead={canUpdateLead ? async (leadId, formData) => {
              try {
                const ids = formData.assignTos && formData.assignTos.length > 0
                  ? formData.assignTos
                  : (formData.assignTo ? [formData.assignTo] : []);
                await apiUpdateLead(leadId, {
                  assignedToId: ids[0] || undefined,
                  assignedToIds: ids,
                  priority: formData.priority,
                });
                toast.success(
                  ids.length > 1
                    ? `Lead assigned to ${ids.length} members`
                    : 'Lead assigned successfully'
                );
                await handleRefresh({ silent: true });
              } catch (err: any) {
                console.error('Failed to assign lead:', err);
                toast.error(err.message || 'Failed to assign lead');
              }
            } : undefined}
          />
        {canCreateLead && (
          <LeadImportDrawer
            isOpen={importDrawerOpen}
            onClose={() => setImportDrawerOpen(false)}
            onImportComplete={async () => {
              setImportDrawerOpen(false);
              await handleRefresh({ silent: true, resetFilters: true });
            }}
          />
        )}
        <ExportColumnsModal
          isOpen={exportModalOpen}
          onClose={() => {
            setExportModalOpen(false);
            setExportLeads([]);
          }}
          title="Export leads"
          rowCount={exportLeads.length}
          rowLabelSingular="lead"
          rowLabelPlural="leads"
        columns={exportColumns}
          rows={exportLeads}
          isLoading={exportLeadsLoading}
          getRowKey={(lead) => lead.id}
          onExport={handleExportLeadsCsv}
        />
        {showBulkBar && (canUpdateLead || canDeleteLead) && (
          <div className="fixed bottom-6 left-1/2 z-40 w-[min(96vw,1120px)] -translate-x-1/2 rounded-2xl border border-slate-800 bg-slate-950/95 px-4 py-3 text-white shadow-2xl shadow-slate-950/40 backdrop-blur">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-blue-500/15 text-blue-300">
                  <BadgeCheck className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-white">
                      {selectAllMatching
                        ? `All ${totalEntries.toLocaleString()} matching leads selected`
                        : selectedLeadIds.length > 0
                          ? `${selectedLeadIds.length} lead${selectedLeadIds.length > 1 ? 's' : ''} selected`
                          : `${totalEntries.toLocaleString()} matching lead${totalEntries === 1 ? '' : 's'}`}
                    </p>
                    {!selectAllMatching && totalEntries > selectedLeadIds.length && (
                      <button
                        type="button"
                        onClick={selectAllMatchingLeads}
                        disabled={bulkActionLoading}
                        className="rounded-lg bg-blue-500 px-3 py-1 text-xs font-semibold text-white transition hover:bg-blue-400 disabled:opacity-50"
                      >
                        Select all {totalEntries.toLocaleString()}
                      </button>
                    )}
                    {selectAllMatching && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectAllMatching(false);
                          setSelectedLeadIds(filteredLeads.map((lead) => lead.id));
                        }}
                        disabled={bulkActionLoading}
                        className="rounded-lg bg-slate-800 px-2.5 py-0.5 text-xs font-semibold text-slate-300 transition hover:bg-slate-700 hover:text-white disabled:opacity-50"
                      >
                        Select page only
                      </button>
                    )}
                  </div>
                  <p className="truncate text-xs text-slate-300/95">
                    {selectAllMatching
                      ? `Assign or update will apply to all ${totalEntries.toLocaleString()} matching leads, including every page of this search.`
                      : canMergeSelectedLeads
                        ? 'Select Merge to combine these two leads into one.'
                        : hasMoreMatchingLeads
                          ? `This page is not the full result. Click Select all ${totalEntries.toLocaleString()} to include every matching lead, then assign.`
                          : 'Use bulk actions to update or remove the selected leads. Select exactly 2 to merge.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-shrink-0 items-center gap-2">
                {canUpdateLead && (
                  <div className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2">
                    <button
                      type="button"
                      onClick={() => setBulkAssignMode((m) => (m === 'add' ? 'replace' : 'add'))}
                      title={
                        bulkAssignMode === 'add'
                          ? 'Add mode: keeps existing assignees and adds the selected people. Click to switch to Replace.'
                          : 'Replace mode: replaces all existing assignees with the selected people. Click to switch to Add.'
                      }
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                        bulkAssignMode === 'add'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {bulkAssignMode}
                    </button>
                    <UserPlus className="w-4 h-4 text-blue-500/85" />
                    <BulkAssigneeMultiSelect
                      members={teamMembers}
                      value={bulkAssignedToIds}
                      open={bulkAssignMenuOpen}
                      onOpenChange={setBulkAssignMenuOpen}
                      onChange={setBulkAssignedToIds}
                      disabled={bulkActionLoading || (!selectAllMatching && selectedLeadIds.length === 0)}
                      menuRef={bulkAssignMenuRef}
                    />
                    <button
                      type="button"
                      onClick={() => void handleBulkLeadAssign()}
                      disabled={
                        bulkActionLoading ||
                        bulkAssignedToIds.length === 0 ||
                        (!selectAllMatching && selectedLeadIds.length === 0)
                      }
                      className="rounded-lg bg-blue-500 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-blue-400 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Assign
                    </button>
                  </div>
                )}

                {canUpdateLead && (
                  <div className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2">
                    <BadgeCheck className="w-4 h-4 text-emerald-500/85" />
                    <select
                      value={bulkStatus}
                      onChange={(e) => handleBulkLeadStatusChange(e.target.value)}
                      disabled={bulkActionLoading || (!selectAllMatching && selectedLeadIds.length === 0)}
                      className="bg-transparent text-sm text-slate-100 outline-none"
                      style={{ WebkitTextFillColor: '#f1f5f9' }}
                    >
                      <option value="" className="text-slate-900 bg-white">Change Status</option>
                      {bulkSelectableStatuses.map((status) => (
                        <option key={status} value={status} className="text-slate-900 bg-white">
                          {status}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {canMergeSelectedLeads && (
                  <button
                    type="button"
                    onClick={() => setMergeLeadsOpen(true)}
                    disabled={bulkActionLoading}
                    className="flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
                    title="Merge the two selected leads into one"
                  >
                    <GitMerge className="w-4 h-4" />
                    Merge
                  </button>
                )}

                {canDeleteLead && (
                  <button
                    type="button"
                    onClick={handleBulkLeadDelete}
                    disabled={bulkActionLoading || (!selectAllMatching && selectedLeadIds.length === 0)}
                    className="flex items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <Trash2 className="w-4 h-4" />
                    Delete
                  </button>
                )}

                <button
                  type="button"
                  onClick={clearBulkSelection}
                  disabled={bulkActionLoading}
                  className="flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <X className="w-4 h-4" />
                  Clear
                </button>
              </div>
            </div>
          </div>
        )}
        <MergeLeadsModal
          isOpen={mergeLeadsOpen && selectedLeadsForMerge.length === 2}
          leads={selectedLeadsForMerge}
          onClose={() => setMergeLeadsOpen(false)}
          onSuccess={async () => {
            clearBulkSelection();
            await handleRefresh({ silent: true });
          }}
        />
        {conversionRemarkModal ? (
          <div
            className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/45 p-4"
            onClick={() => setConversionRemarkModal(null)}
          >
            <div
              className="w-full max-w-md rounded-2xl border border-emerald-100 bg-white p-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-base font-bold text-slate-900">Conversion request remark</h3>
              <p className="mt-1 text-sm text-slate-500">
                Add a remark for your department head before sending this lead conversion for approval.
              </p>
              <textarea
                value={conversionRemark}
                onChange={(e) => setConversionRemark(e.target.value)}
                rows={3}
                placeholder="Remark (required)"
                className="mt-4 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm resize-none"
              />
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConversionRemarkModal(null)}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!conversionRemark.trim()}
                  onClick={() => {
                    if (!conversionRemarkModal) return;
                    void handleConvert(
                      conversionRemarkModal.leadId,
                      conversionRemarkModal.form,
                      conversionRemark.trim(),
                    );
                  }}
                  className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  Send request
                </button>
              </div>
            </div>
          </div>
        ) : null}
        {deleteConfirmState && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
            onClick={() => {
              if (!deleteConfirmLoading) {
                setDeleteConfirmState(null);
              }
            }}
          >
            <div
              className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <p className="mb-6 text-sm font-medium text-slate-900">
                {deleteConfirmState.mode === 'single'
                  ? `Are you sure you want to delete ${deleteConfirmState.companyName}?`
                  : `Are you sure you want to delete ${deleteConfirmState.count} selected lead${deleteConfirmState.count === 1 ? '' : 's'}?`}{' '}
                <span className="font-normal text-slate-500">This action cannot be undone.</span>
              </p>
              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setDeleteConfirmState(null)}
                  disabled={deleteConfirmLoading}
                  className="rounded-full border border-slate-200 bg-white px-5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  disabled={deleteConfirmLoading}
                  className="rounded-full bg-red-600 px-6 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-60"
                >
                  {deleteConfirmLoading ? 'Deleting...' : 'OK'}
                </button>
              </div>
            </div>
          </div>
        )}
        {canDeleteLead && (
          <ModuleRecycleBinDrawer
            isOpen={recycleBinDrawerOpen}
            onClose={() => setRecycleBinDrawerOpen(false)}
            kind="leads"
            onRestored={() => void handleRefresh({ silent: true })}
          />
        )}
        <ShareLeadFormMemberModal
          isOpen={shareLeadFormMemberOpen}
          onClose={() => setShareLeadFormMemberOpen(false)}
          formUrl={publicLeadFormLink}
        />
      </main>
    </div>
  );
}
