'use client';
import type { AppIcon } from '@/types/appIcon';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { matchesQuickSearch, buildQuickSearchHaystack } from '../../lib/quickSearch';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Building2,
  Check,
  ChevronDown,
  ClipboardPaste,
  Eye,
  ExternalLink,
  Facebook,
  FileText,
  Globe,
  Home,
  Linkedin,
  Loader2,
  LogIn,
  Plus,
  Search,
  Share2,
  Sparkles,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  apiConnectIntegration,
  apiCreateJob,
  apiDisconnectIntegration,
  apiGenerateJobFromPrompt,
  apiGetClient,
  apiGetContacts,
  apiGetJobApplyLink,
  apiGetSocialStatus,
  apiListLinkedInPostTemplates,
  apiGetWorkspaceClient,
  apiProcessJobCreationPipeline,
  apiPublishSocialJob,
  getTenantDbName,
  isOwnCompanyWorkspaceClient,
  type BackendClient,
  type BackendContact,
  type BackendUser,
  type CreateJobData,
  type JobCreationPipelineResult,
  type SocialPublishingAccount,
} from '@/lib/api';
import { reportJobPublishQuotaError } from '@/lib/jobPublishQuota';
import {
  apiCreateTenantCompanyPost,
  apiGetTenantCompanyPage,
  type TenantCompanyPage,
} from '@/lib/company-page-api';
import { fetchAllRecruitmentClientsForPicker, filterClientsForAddJob } from '@/lib/recruitmentClients';
import { dedupeByCompanyName } from '@/lib/companyNameKey';
import { getAllTeamMembersForAssign, teamMembersToBackendUsers } from '@/lib/api/teamApi';
import { RichTextEditor } from '@/components/RichTextEditor';
import { PreScreenAssessmentSection } from '@/components/jobs/PreScreenAssessmentSection';
import { LinkedInPostTemplateModal } from '@/components/jobs/LinkedInPostTemplateModal';
import { FacebookAccountsModal } from '@/components/jobs/FacebookAccountsModal';
import { FacebookJobPostPreviewModal } from '@/components/jobs/FacebookJobPostPreviewModal';
import { LinkedInAccountsModal } from '@/components/jobs/LinkedInAccountsModal';
import { LinkedInJobPostPreviewModal } from '@/components/jobs/LinkedInJobPostPreviewModal';
import {
  applyDefaultLinkedInPostTemplate,
  normalizeLinkedInPostTemplateSchema,
  parseLinkedInPostTemplateList,
  pickDefaultLinkedInPostTemplate,
  subscribeLinkedInTemplateDefaultChanged,
  visibleLinkedInTemplateSectionLabels,
  type JobLinkedInPostTemplate,
  type LinkedInPostTemplateSection,
} from '@/lib/jobLinkedInPostTemplate';
import {
  CreateJobDetailsForm,
  type CreateJobDetailsFormData,
  type JobLanguageEntry,
} from '@/components/drawers/CreateJobDetailsForm';
import {
  customJdSectionsToHtml,
  extractAdditionalJdSectionsFromHtml,
  mergeCustomJdSections,
  mergeDescriptionWithCustomJdSections,
  type JobCustomJdSection,
} from '@/lib/jobCustomJdSections';
import {
  plainTextToJobDescriptionHtml,
  preferFullJobDescriptionHtml,
  readJdPlainFromClipboard,
  stripJobDescriptionHtml,
} from '@/lib/jobDescriptionHtml';
import { ClientDetailsDrawer } from '@/components/drawers/ClientDetailsDrawer';
import { DetailsModalShell } from '@/components/drawers/DetailsModalShell';
import { useLinkedIn } from '@/hooks/useLinkedIn';
import { useDrawerUnsavedGuard } from '@/hooks/useDrawerUnsavedGuard';
import type { JobPreScreenAssessmentLink } from '@/lib/preScreenAssessmentTypes';
import { buildJobContactPersonOptions } from '@/lib/jobClientContacts';
import {
  DEFAULT_JOB_PUBLIC_FIELD_VISIBILITY,
  isJobFieldPubliclyVisible,
  parseJobPublicFieldVisibility,
  resolvePostedCompanyNameForSocial,
  type JobPublicFieldVisibility,
} from '@/lib/jobPublicFieldVisibility';
import { buildCandidatePortalApplyUrlPreview, buildFacebookJobPost, buildLinkedInJobPost, ensureApplyUrlInSocialPostText, replaceApplyUrlInSocialPostText, stripHtml } from '@/lib/jobSocialPost';
import { loadJobVisibilityUserDefaults, visibilityDefaultsForNewJob, jobVisibilityDefaultsEqual } from '@/lib/jobVisibilityUserDefaults';
import { startAsyncLoad } from '@/lib/asyncLoadGuard';
import {
  getStoredTenantCompanyName,
  resolveAddJobWorkspaceLabel,
  resolveJobPostingCompanyChooser,
  useOrgWorkspace,
} from '@/lib/org/useOrgWorkspace';
import { parseJobSalaryMoneyNumber, resolveJobSalaryCurrencySymbolForSave } from '@/constants/jobSalary';
import { inferJobTitleFromPrompt } from '@/components/drawers/createJobShared';
import {
  normalizeExtractedJobTitle,
  titleLooksLikeFullPrompt,
} from '@/lib/normalizeExtractedJobTitle';
import { DRAWER_QUERY, patchDrawerQuery, readAllowedDrawerQuery, readDrawerQuery, useBindDrawerQuery } from '@/lib/drawerUrlState';

type WizardStep = 'client' | 'jd' | 'review';
type JdSourceTab = 'upload' | 'generate' | 'paste';
type PublishFlowStep = 'assessment' | 'distribution' | null;
type DistributionChannel =
  | 'internal_company'
  | 'hryantra'
  | 'external_platforms'
  | 'social_media';

const JOB_AI_STEPS: WizardStep[] = ['client', 'jd', 'review'];
const JOB_AI_PUBLISH_STEPS: Array<Exclude<PublishFlowStep, null>> = ['assessment', 'distribution'];
const JOB_AI_DEST_TABS: DistributionChannel[] = [
  'internal_company',
  'hryantra',
  'external_platforms',
  'social_media',
];

const DISTRIBUTION_OPTIONS: Array<{
  id: DistributionChannel;
  label: string;
  description: string;
  icon: React.ElementType;
}> = [
  {
    id: 'internal_company',
    label: 'Internal company',
    description: 'Post this job on your company page in Phase 1 community.',
    icon: Building2,
  },
  {
    id: 'hryantra',
    label: 'HRyantra',
    description: 'Publish on the HRyantra job board (Phase 1).',
    icon: Sparkles,
  },
  {
    id: 'external_platforms',
    label: 'External platforms',
    description: 'Partner job boards. Adzuna is live; others coming soon.',
    icon: Globe,
  },
  {
    id: 'social_media',
    label: 'Social media',
    description: 'Promote on LinkedIn, X, and other connected channels.',
    icon: Share2,
  },
];

const DISTRIBUTION_PLATFORMS: Record<
  DistributionChannel,
  Array<{ id: string; label: string }>
> = {
  internal_company: [{ id: 'company_page', label: 'Company page' }],
  hryantra: [{ id: 'hryantra_job_board', label: 'HRyantra job board' }],
  external_platforms: [
    { id: 'adzuna', label: 'Adzuna' },
    { id: 'careerjet', label: 'Careerjet' },
    { id: 'indeed', label: 'Indeed' },
    { id: 'naukri', label: 'Naukri' },
    { id: 'glassdoor', label: 'Glassdoor' },
    { id: 'monster', label: 'Monster' },
  ],
  social_media: [
    { id: 'linkedin', label: 'LinkedIn' },
    { id: 'x_twitter', label: 'X (Twitter)' },
    { id: 'facebook', label: 'Facebook' },
    { id: 'instagram', label: 'Instagram' },
  ],
};

const EXTERNAL_COMING_SOON_PLATFORM_IDS = new Set([
  'indeed',
  'naukri',
  'glassdoor',
  'monster',
]);

const SOCIAL_COMING_SOON_PLATFORM_IDS = new Set([
  'x_twitter',
  'instagram',
]);

function isComingSoonPlatform(platformId: string) {
  return (
    EXTERNAL_COMING_SOON_PLATFORM_IDS.has(platformId) ||
    SOCIAL_COMING_SOON_PLATFORM_IDS.has(platformId)
  );
}

function getDistributionChannelsFromPlatforms(
  selected: Record<string, boolean>,
): Record<DistributionChannel, boolean> {
  return {
    internal_company: DISTRIBUTION_PLATFORMS.internal_company.some((p) => selected[p.id]),
    hryantra: DISTRIBUTION_PLATFORMS.hryantra.some((p) => selected[p.id]),
    external_platforms: DISTRIBUTION_PLATFORMS.external_platforms.some(
      (p) => selected[p.id] && !isComingSoonPlatform(p.id),
    ),
    social_media: DISTRIBUTION_PLATFORMS.social_media.some(
      (p) => selected[p.id] && !isComingSoonPlatform(p.id),
    ),
  };
}

const SOCIAL_AUTH_PLATFORM_IDS = new Set(['linkedin', 'x_twitter', 'facebook', 'instagram']);

type SocialPlatformConnection = {
  linkedin: boolean;
  x_twitter: boolean;
  facebook: boolean;
  instagram: boolean;
};

const EMPTY_SOCIAL_CONNECTIONS: SocialPlatformConnection = {
  linkedin: false,
  x_twitter: false,
  facebook: false,
  instagram: false,
};

function isSocialAuthPlatform(platformId: string) {
  return SOCIAL_AUTH_PLATFORM_IDS.has(platformId);
}

type WizardDraft = {
  clientId: string;
  clientName: string;
  jobTitle: string;
  locationQuery: string;
  country: string;
  state: string;
  city: string;
  extraPrompt: string;
  nationality: string;
  priority: string;
  numberOfOpenings: string;
  industryType: string;
  employmentType: string;
  targetHireDate: string;
  minExperience: string;
  maxExperience: string;
  salaryCurrency: string;
  payRangeMin: string;
  payRangeMax: string;
  jobDescriptionHtml: string;
  keyResponsibilitiesText: string;
  qualificationsExperienceText: string;
  candidateRequirementsText: string;
  customJdSections: JobCustomJdSection[];
  skills: string[];
  languages: JobLanguageEntry[];
  showClientNamePublicly: boolean;
  publicFieldVisibility: JobPublicFieldVisibility;
  contactPersonId: string;
  contactPersonName: string;
  managerId: string;
  assignedToId: string;
  aboutCompany: string;
  videoMediaLink: string;
  forecastRevenue: string;
  postingOrgUnitId: string;
  postingCompanyName: string;
};

const EMPTY_DRAFT: WizardDraft = {
  clientId: '',
  clientName: '',
  jobTitle: '',
  locationQuery: '',
  country: '',
  state: '',
  city: '',
  extraPrompt: '',
  nationality: '',
  priority: 'Medium',
  numberOfOpenings: '1',
  industryType: '',
  employmentType: 'Full Time',
  targetHireDate: '',
  minExperience: '0',
  maxExperience: '10',
  salaryCurrency: 'USD',
  payRangeMin: '',
  payRangeMax: '',
  jobDescriptionHtml: '',
  keyResponsibilitiesText: '',
  qualificationsExperienceText: '',
  candidateRequirementsText: '',
  customJdSections: [],
  skills: [],
  languages: [],
  showClientNamePublicly: true,
  publicFieldVisibility: { ...DEFAULT_JOB_PUBLIC_FIELD_VISIBILITY },
  contactPersonId: '',
  contactPersonName: '',
  managerId: '',
  assignedToId: '',
  aboutCompany: '',
  videoMediaLink: '',
  forecastRevenue: '',
  postingOrgUnitId: '',
  postingCompanyName: '',
};

const JOB_AI_WIZARD_OAUTH_DRAFT_KEY = 'job_ai_wizard_oauth_draft';

type JobAiWizardOauthDraft = {
  draft: WizardDraft;
  selectedDistributionPlatforms: Record<string, boolean>;
  activeDistributionTab: DistributionChannel;
  publishFlowStep: PublishFlowStep;
  step: WizardStep;
  mode: 'ai' | 'manual';
  preScreenAssessments: JobPreScreenAssessmentLink[];
  selectedLinkedInTargets?: string[];
  selectedFacebookTargets?: string[];
  showLinkedInAccountsModal?: boolean;
  showFacebookAccountsModal?: boolean;
};

function normalizeWizardStep(step: unknown): WizardStep {
  if (step === 'client' || step === 'jd' || step === 'review') return step;
  // Legacy wizard steps (title / location / prompt) map into the new JD → form flow.
  if (step === 'title' || step === 'location' || step === 'prompt') return 'jd';
  return 'client';
}

function saveJobAiWizardOauthDraft(payload: JobAiWizardOauthDraft) {
  try {
    sessionStorage.setItem(JOB_AI_WIZARD_OAUTH_DRAFT_KEY, JSON.stringify(payload));
  } catch {
    /* ignore quota / private mode */
  }
}

function readJobAiWizardOauthDraft(): JobAiWizardOauthDraft | null {
  try {
    const raw = sessionStorage.getItem(JOB_AI_WIZARD_OAUTH_DRAFT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as JobAiWizardOauthDraft;
  } catch {
    return null;
  }
}

function clearJobAiWizardOauthDraft() {
  try {
    sessionStorage.removeItem(JOB_AI_WIZARD_OAUTH_DRAFT_KEY);
  } catch {
    /* ignore */
  }
}

function defaultTargetHireDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  return d.toISOString().slice(0, 10);
}

function toList(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((item) => item.replace(/^[-•]\s*/, '').trim())
    .filter(Boolean);
}

function htmlToPlainPreview(html: string, max = 140): string {
  const text = String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max).trim()}…` : text;
}

function ReviewAccordionSection({
  title,
  subtitle,
  icon: Icon,
  open,
  onToggle,
  children,
}: {
  title: string;
  subtitle?: string;
  icon: AppIcon;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-[#E8F6FC]/50"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#2098C8]/10 text-[#2098C8]">
          <Icon className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-slate-900">{title}</span>
          {subtitle ? (
            <span className="mt-0.5 block truncate text-xs text-slate-500">{subtitle}</span>
          ) : null}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open ? <div className="border-t border-slate-100 px-4 py-4">{children}</div> : null}
    </div>
  );
}

function mapJobType(value: string): CreateJobData['type'] {
  const v = value.toLowerCase();
  if (v.includes('part')) return 'PART_TIME';
  if (v.includes('contract')) return 'CONTRACT';
  if (v.includes('intern')) return 'INTERNSHIP';
  if (v.includes('freelance')) return 'FREELANCE';
  return 'FULL_TIME';
}

function jobDraftToCurrentForm(draft: WizardDraft): Record<string, unknown> {
  return {
    nationality: draft.nationality,
    jobTitle: draft.jobTitle,
    priority: draft.priority,
    companyId: draft.clientId,
    numberOfOpenings: draft.numberOfOpenings,
    country: draft.country,
    state: draft.state,
    city: draft.city,
    industryType: draft.industryType,
    employmentType: draft.employmentType,
    targetHireDate: draft.targetHireDate,
    skills: draft.skills,
  };
}

function pipelineToDraft(
  base: WizardDraft,
  data: JobCreationPipelineResult,
): WizardDraft {
  return {
    ...base,
    jobTitle:
      normalizeExtractedJobTitle(data.jobTitle || '') ||
      normalizeExtractedJobTitle(base.jobTitle || ''),
    nationality: data.nationality || base.nationality,
    priority: data.priority || base.priority,
    numberOfOpenings: data.numberOfOpenings || base.numberOfOpenings,
    country: data.country || base.country,
    state: data.state || base.state,
    city: data.city || base.city,
    locationQuery:
      [data.city, data.state, data.country].filter(Boolean).join(', ') || base.locationQuery,
    industryType: data.industryType || base.industryType,
    employmentType: data.employmentType || base.employmentType,
    targetHireDate: data.targetHireDate || base.targetHireDate || defaultTargetHireDate(),
    minExperience:
      data.minExperience != null ? String(data.minExperience) : base.minExperience,
    maxExperience:
      data.maxExperience != null ? String(data.maxExperience) : base.maxExperience,
    salaryCurrency: data.salaryCurrency || base.salaryCurrency,
    payRangeMin: data.payRangeMin || base.payRangeMin,
    payRangeMax: data.payRangeMax || base.payRangeMax,
    jobDescriptionHtml: preferFullJobDescriptionHtml(
      base.jobDescriptionHtml,
      data.jobDescriptionHtml,
    ),
    keyResponsibilitiesText:
      data.keyResponsibilitiesText || base.keyResponsibilitiesText,
    qualificationsExperienceText:
      data.qualificationsExperienceText || base.qualificationsExperienceText,
    candidateRequirementsText:
      data.candidateRequirementsText || base.candidateRequirementsText,
    customJdSections: mergeCustomJdSections(
      base.customJdSections,
      [
        ...(((data as { additionalSections?: Array<{ title?: string; bodyText?: string; body?: string }> })
          .additionalSections || [])
          .map((section) => ({
            id: `pipe_${Math.random().toString(36).slice(2, 9)}`,
            title: String(section.title || '').trim(),
            body: String(section.bodyText || section.body || '').trim(),
          }))
          .filter((section) => section.title || section.body)),
        ...extractAdditionalJdSectionsFromHtml(data.jobDescriptionHtml || ''),
      ],
    ),
    skills: data.skills?.length ? data.skills : base.skills,
    languages: data.languages?.length ? data.languages : base.languages,
    aboutCompany:
      String((data as { aboutCompany?: string }).aboutCompany || '').trim() || base.aboutCompany,
  };
}

function draftToJobDetailsForm(draft: WizardDraft): CreateJobDetailsFormData {
  return {
    nationality: draft.nationality,
    jobTitle: draft.jobTitle,
    priority: draft.priority,
    companyId: draft.clientId,
    postingOrgUnitId: draft.postingOrgUnitId,
    postingCompanyName: draft.postingCompanyName,
    showClientNamePublicly: draft.showClientNamePublicly,
    publicFieldVisibility: draft.publicFieldVisibility,
    contactPersonId: draft.contactPersonId,
    contactPersonName: draft.contactPersonName,
    numberOfOpenings: draft.numberOfOpenings,
    country: draft.country,
    state: draft.state,
    city: draft.city,
    industryType: draft.industryType,
    employmentType: draft.employmentType,
    targetHireDate: draft.targetHireDate,
    minExperience: draft.minExperience,
    maxExperience: draft.maxExperience,
    payRangeMin: draft.payRangeMin,
    payRangeMax: draft.payRangeMax,
    salaryCurrency: draft.salaryCurrency,
    languages: draft.languages,
    skills: draft.skills,
    keyResponsibilitiesText: draft.keyResponsibilitiesText,
    qualificationsExperienceText: draft.qualificationsExperienceText,
    candidateRequirementsText: draft.candidateRequirementsText,
    customJdSections: draft.customJdSections || [],
    videoMediaLink: draft.videoMediaLink,
    forecastRevenue: draft.forecastRevenue,
    managerId: draft.managerId,
    assignedToId: draft.assignedToId,
    aboutCompany: draft.aboutCompany,
  };
}

function applyJobDetailsPatch(
  draft: WizardDraft,
  patch: Partial<CreateJobDetailsFormData>,
  clients: BackendClient[],
): WizardDraft {
  const merged = { ...draftToJobDetailsForm(draft), ...patch };
  const client = clients.find((row) => row.id === merged.companyId);
  return {
    ...draft,
    nationality: merged.nationality,
    jobTitle: merged.jobTitle,
    priority: merged.priority,
    clientId: merged.companyId,
    clientName: client?.companyName || draft.clientName,
    postingOrgUnitId: merged.postingOrgUnitId || '',
    postingCompanyName: merged.postingCompanyName || '',
    showClientNamePublicly: merged.showClientNamePublicly,
    publicFieldVisibility: merged.publicFieldVisibility,
    contactPersonId: merged.contactPersonId,
    contactPersonName: merged.contactPersonName,
    numberOfOpenings: merged.numberOfOpenings,
    country: merged.country,
    state: merged.state,
    city: merged.city,
    industryType: merged.industryType,
    employmentType: merged.employmentType,
    targetHireDate: merged.targetHireDate,
    minExperience: merged.minExperience,
    maxExperience: merged.maxExperience,
    payRangeMin: merged.payRangeMin,
    payRangeMax: merged.payRangeMax,
    salaryCurrency: merged.salaryCurrency,
    languages: merged.languages,
    skills: merged.skills,
    keyResponsibilitiesText: merged.keyResponsibilitiesText,
    qualificationsExperienceText: merged.qualificationsExperienceText,
    candidateRequirementsText: merged.candidateRequirementsText,
    customJdSections: merged.customJdSections || [],
    videoMediaLink: merged.videoMediaLink,
    forecastRevenue: merged.forecastRevenue,
    managerId: merged.managerId,
    assignedToId: merged.assignedToId ?? '',
    aboutCompany: merged.aboutCompany,
  };
}

type Props = {
  isOpen: boolean;
  onClose: () => void;
  onJobCreated?: () => void;
  /** AI flow includes Brief the AI / Generate with AI. Manual skips that stage. */
  mode?: 'ai' | 'manual';
};

const STEPS: WizardStep[] = ['client', 'jd', 'review'];

const JD_SOURCE_TABS: Array<{ id: JdSourceTab; label: string; icon: AppIcon }> = [
  { id: 'upload', label: 'Upload', icon: Upload },
  { id: 'generate', label: 'Generate with AI', icon: Sparkles },
  { id: 'paste', label: 'Paste', icon: ClipboardPaste },
];

const STEP_LABELS: Record<WizardStep, string> = {
  client: 'Select Your Client',
  jd: 'Upload Job Description',
  review: 'Review Job Details',
};

const STEP_HINTS: Record<WizardStep, string> = {
  client: 'Who is this job for? Choose your own company or a client to continue.',
  jd: 'Choose Upload, Generate with AI, or Paste.',
  review: 'Review and edit every field, then continue to publish.',
};

export function JobAiCreateWizard({ isOpen, onClose, onJobCreated, mode = 'ai' }: Props) {
  const isManual = mode === 'manual';
  const [portalReady, setPortalReady] = useState(false);
  useEffect(() => {
    setPortalReady(true);
  }, []);
  const wizardSteps = STEPS;
  const linkedIn = useLinkedIn();
  const {
    hasCompanies,
    orgUnitName,
    orgUnitId,
    homeIsOrgCompany,
    companies: orgCompanies,
    canSwitchCompanies,
  } = useOrgWorkspace();
  const [step, setStep] = useState<WizardStep>(() =>
    readAllowedDrawerQuery(DRAWER_QUERY.jobAiStep, JOB_AI_STEPS, 'client'),
  );
  const [draft, setDraft] = useState<WizardDraft>({
    ...EMPTY_DRAFT,
    targetHireDate: defaultTargetHireDate(),
  });
  const [clients, setClients] = useState<BackendClient[]>([]);
  const [ownCompanyClient, setOwnCompanyClient] = useState<BackendClient | null>(null);
  const [clientSearch, setClientSearch] = useState('');
  const [loadingClients, setLoadingClients] = useState(false);
  const [showCreateClient, setShowCreateClient] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState('');
  const [users, setUsers] = useState<BackendUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [contacts, setContacts] = useState<ReturnType<typeof buildJobContactPersonOptions>>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [skillInput, setSkillInput] = useState('');
  const [dropdownsOpen, setDropdownsOpen] = useState<Record<string, boolean>>({});
  const [jdGenerating, setJdGenerating] = useState(false);
  const [jdError, setJdError] = useState('');
  const [jdPromptText, setJdPromptText] = useState('');
  const [jdSourceTab, setJdSourceTab] = useState<JdSourceTab>('upload');
  const [pastedJobDescriptionText, setPastedJobDescriptionText] = useState('');
  const [jdAttachment, setJdAttachment] = useState<{
    file: File;
    status: 'processing' | 'ready' | 'error';
    error?: string;
  } | null>(null);
  const [reviewJdOpen, setReviewJdOpen] = useState(true);
  const [reviewDetailsOpen, setReviewDetailsOpen] = useState(true);
  const [jdOnlyMode, setJdOnlyMode] = useState(true);
  const jdFileInputRef = useRef<HTMLInputElement | null>(null);
  const [publishFlowStep, setPublishFlowStep] = useState<PublishFlowStep>(() => {
    const fromUrl = readDrawerQuery(DRAWER_QUERY.jobAiPublish);
    return JOB_AI_PUBLISH_STEPS.includes(fromUrl as Exclude<PublishFlowStep, null>)
      ? (fromUrl as Exclude<PublishFlowStep, null>)
      : null;
  });
  const [preScreenAssessments, setPreScreenAssessments] = useState<JobPreScreenAssessmentLink[]>([]);
  const [activeDistributionTab, setActiveDistributionTab] = useState<DistributionChannel>(() =>
    readAllowedDrawerQuery(DRAWER_QUERY.jobAiDest, JOB_AI_DEST_TABS, 'hryantra'),
  );
  const [selectedDistributionPlatforms, setSelectedDistributionPlatforms] = useState<
    Record<string, boolean>
  >({
    hryantra_job_board: true,
  });
  const [socialConnections, setSocialConnections] =
    useState<SocialPlatformConnection>(EMPTY_SOCIAL_CONNECTIONS);
  const [connectingPlatformId, setConnectingPlatformId] = useState<string | null>(null);
  const [tenantCompanyPage, setTenantCompanyPage] = useState<TenantCompanyPage | null>(null);
  const [loadingCompanyPage, setLoadingCompanyPage] = useState(false);
  const [showLinkedInTemplateModal, setShowLinkedInTemplateModal] = useState(false);
  const [selectedLinkedInTemplateId, setSelectedLinkedInTemplateId] = useState<string | null>(null);
  const [selectedLinkedInTemplateName, setSelectedLinkedInTemplateName] = useState<string | null>(
    null,
  );
  const [linkedInPostSections, setLinkedInPostSections] = useState<LinkedInPostTemplateSection[] | null>(
    null,
  );
  const [showLinkedInAccountsModal, setShowLinkedInAccountsModal] = useState(
    () => readDrawerQuery('linkedinAccounts') === '1',
  );
  const [showLinkedInPostPreviewModal, setShowLinkedInPostPreviewModal] = useState(false);
  const [showFacebookAccountsModal, setShowFacebookAccountsModal] = useState(false);
  const [showFacebookPostPreviewModal, setShowFacebookPostPreviewModal] = useState(false);
  const [linkedInPostText, setLinkedInPostText] = useState('');
  const [linkedInPostTextTouched, setLinkedInPostTextTouched] = useState(false);
  const [facebookPostText, setFacebookPostText] = useState('');
  const [facebookPostTextTouched, setFacebookPostTextTouched] = useState(false);
  const [linkedinAccounts, setLinkedinAccounts] = useState<SocialPublishingAccount[]>([]);
  const [selectedLinkedInTargets, setSelectedLinkedInTargets] = useState<string[]>([]);
  const [disconnectingLinkedInId, setDisconnectingLinkedInId] = useState<string | null>(null);
  const [disconnectingFacebookId, setDisconnectingFacebookId] = useState<string | null>(null);
  const [linkedinAccountsLoading, setLinkedinAccountsLoading] = useState(false);
  const [facebookAccounts, setFacebookAccounts] = useState<SocialPublishingAccount[]>([]);
  const [selectedFacebookTargets, setSelectedFacebookTargets] = useState<string[]>([]);

  useBindDrawerQuery(isOpen, {
    [DRAWER_QUERY.jobAiStep]: step,
    [DRAWER_QUERY.jobAiPublish]: publishFlowStep,
    [DRAWER_QUERY.jobAiDest]: publishFlowStep === 'distribution' ? activeDistributionTab : null,
    linkedinAccounts: showLinkedInAccountsModal ? '1' : null,
  });

  const reset = useCallback(() => {
    const visibilityDefaults = visibilityDefaultsForNewJob();
    setStep('client');
    setDraft({
      ...EMPTY_DRAFT,
      targetHireDate: defaultTargetHireDate(),
      publicFieldVisibility: visibilityDefaults.publicFieldVisibility,
      showClientNamePublicly: visibilityDefaults.showClientNamePublicly,
    });
    setClientSearch('');
    setShowCreateClient(false);
    setError('');
    setPublishing(false);
    setUsers([]);
    setLoadingUsers(false);
    setContacts([]);
    setLoadingContacts(false);
    setSkillInput('');
    setDropdownsOpen({});
    setShowLinkedInTemplateModal(false);
    setSelectedLinkedInTemplateId(null);
    setSelectedLinkedInTemplateName(null);
    setLinkedInPostSections(null);
    setShowLinkedInAccountsModal(false);
    setShowLinkedInPostPreviewModal(false);
    setShowFacebookAccountsModal(false);
    setShowFacebookPostPreviewModal(false);
    setLinkedInPostText('');
    setLinkedInPostTextTouched(false);
    setFacebookPostText('');
    setFacebookPostTextTouched(false);
    setLinkedinAccounts([]);
    setSelectedLinkedInTargets([]);
    setDisconnectingLinkedInId(null);
    setDisconnectingFacebookId(null);
    setLinkedinAccountsLoading(false);
    setFacebookAccounts([]);
    setSelectedFacebookTargets([]);
    setJdGenerating(false);
    setJdError('');
    setJdPromptText('');
    setJdSourceTab('upload');
    setPastedJobDescriptionText('');
    setJdAttachment(null);
    setPublishFlowStep(null);
    setPreScreenAssessments([]);
    setActiveDistributionTab('hryantra');
    setSelectedDistributionPlatforms({ hryantra_job_board: true });
    setSocialConnections(EMPTY_SOCIAL_CONNECTIONS);
    setConnectingPlatformId(null);
    setTenantCompanyPage(null);
    setLoadingCompanyPage(false);
  }, []);

  const {
    panelRef: wizardPanelRef,
    requestClose: requestWizardClose,
    markClean: markWizardClean,
    markDirty: markWizardDirty,
  } = useDrawerUnsavedGuard<HTMLDivElement>({
    isOpen,
    onClose,
    message:
      'You have unsaved progress in this job wizard. Do you want to discard it and close?',
  });

  const linkedInRefreshStatus = linkedIn.refreshStatus;

  const applyLinkedInTemplate = useCallback((template: JobLinkedInPostTemplate, persistDefault = true) => {
    const schema = normalizeLinkedInPostTemplateSchema(template.schema);
    setSelectedLinkedInTemplateId(template.id);
    setSelectedLinkedInTemplateName(template.name);
    setLinkedInPostSections(schema.sections);
    setLinkedInPostTextTouched(false);
    if (persistDefault) applyDefaultLinkedInPostTemplate(template);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    return subscribeLinkedInTemplateDefaultChanged((template) => {
      if (!template) {
        setSelectedLinkedInTemplateId(null);
        setSelectedLinkedInTemplateName(null);
        setLinkedInPostSections(null);
        return;
      }
      applyLinkedInTemplate(template, false);
    });
  }, [isOpen, applyLinkedInTemplate]);

  useEffect(() => {
    if (step !== 'review') return;
    setReviewJdOpen(true);
    setReviewDetailsOpen(true);
  }, [step]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void apiListLinkedInPostTemplates()
      .then((res) => {
        if (cancelled) return;
        const match = pickDefaultLinkedInPostTemplate(parseLinkedInPostTemplateList(res));
        if (!match) {
          setSelectedLinkedInTemplateId(null);
          setSelectedLinkedInTemplateName(null);
          setLinkedInPostSections(null);
          return;
        }
        applyLinkedInTemplate(match, false);
      })
      .catch(() => {
        /* keep default LinkedIn section order */
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, applyLinkedInTemplate]);

  const mapLinkedInAccounts = useCallback((accounts: SocialPublishingAccount[] = []) => {
    return accounts.map((account) => ({
      id: String(account.id || ''),
      key: String(account.key || account.id || ''),
      name: String(account.name || 'Account'),
      type: account.type === 'page' ? ('page' as const) : ('personal' as const),
      picture: account.picture || null,
      accountEmail: account.accountEmail || null,
      connected: account.connected !== false,
      expired: !!account.expired,
      organizationId: account.organizationId,
      parentAccountId: account.parentAccountId,
      ownerUserId: account.ownerUserId || null,
      ownerName: account.ownerName || null,
      isOwn: account.isOwn !== false,
    }));
  }, []);

  const loadSocialConnections = useCallback(async () => {
    try {
      setLinkedinAccountsLoading(true);
      // Prefer the shared social status endpoint; LinkedIn refresh is best-effort
      // and must not block the Log in buttons if the DB is slow.
      const [socialResult] = await Promise.allSettled([
        apiGetSocialStatus(),
        linkedInRefreshStatus(),
      ]);

      if (socialResult.status === 'fulfilled') {
        const response = socialResult.value;
        const nextConnections: SocialPlatformConnection = {
          linkedin: Boolean(
            response.data?.linkedin?.connected ||
              (response.data?.linkedin?.accounts || []).some((account) => account.connected !== false),
          ),
          x_twitter: Boolean(response.data?.twitter?.connected),
          facebook: false,
          instagram: false,
        };

        const nextAccounts = mapLinkedInAccounts(response.data?.linkedin?.accounts || []);
        const connectedKeys = nextAccounts
          .filter((account) => account.connected !== false)
          .map((account) => account.key);
        setLinkedinAccounts(nextAccounts);
        setSelectedLinkedInTargets((prev) => {
          const kept = prev.filter((key) => connectedKeys.includes(key));
          return kept.length > 0 ? kept : connectedKeys;
        });
        const nextFacebookAccounts = mapLinkedInAccounts(response.data?.facebook?.accounts || []);
        setFacebookAccounts(nextFacebookAccounts);
        const facebookPageKeys = nextFacebookAccounts
          .filter(
            (account) =>
              account.connected !== false &&
              (account.type === 'page' || account.key.startsWith('page:')),
          )
          .map((account) => account.key);
        setSelectedFacebookTargets((prev) => {
          const kept = prev.filter((key) => facebookPageKeys.includes(key));
          return kept.length > 0 ? kept : facebookPageKeys;
        });
        // Ready to publish only when at least one Page is linked.
        nextConnections.facebook = facebookPageKeys.length > 0;
        setSocialConnections(nextConnections);

        setSelectedDistributionPlatforms((prev) => {
          const next = { ...prev };
          for (const platformId of SOCIAL_AUTH_PLATFORM_IDS) {
            const connected = nextConnections[platformId as keyof SocialPlatformConnection];
            if (connected && !isComingSoonPlatform(platformId)) {
              next[platformId] = true;
            } else if (!connected || isComingSoonPlatform(platformId)) {
              delete next[platformId];
            }
          }
          return next;
        });
      } else {
        setSocialConnections(EMPTY_SOCIAL_CONNECTIONS);
        setLinkedinAccounts([]);
        setFacebookAccounts([]);
        setSelectedFacebookTargets([]);
      }
    } catch {
      setSocialConnections(EMPTY_SOCIAL_CONNECTIONS);
      setLinkedinAccounts([]);
      setFacebookAccounts([]);
      setSelectedFacebookTargets([]);
    } finally {
      setLinkedinAccountsLoading(false);
    }
  }, [linkedInRefreshStatus, mapLinkedInAccounts]);

  useEffect(() => {
    if (!isOpen || publishFlowStep !== 'distribution') return;
    setSelectedDistributionPlatforms((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const id of EXTERNAL_COMING_SOON_PLATFORM_IDS) {
        if (next[id]) {
          delete next[id];
          changed = true;
        }
      }
      for (const id of SOCIAL_COMING_SOON_PLATFORM_IDS) {
        if (next[id]) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    const load = startAsyncLoad(setLoadingCompanyPage);
    void apiGetTenantCompanyPage()
      .then((res) => {
        if (!load.isActive()) return;
        const page = res.data?.page || null;
        setTenantCompanyPage(page);
        if (!page) {
          setSelectedDistributionPlatforms((prev) => {
            if (!prev.company_page) return prev;
            const next = { ...prev };
            delete next.company_page;
            delete next.team_workspace;
            delete next.internal_job_board;
            delete next.employee_referrals;
            return next;
          });
        } else {
          setSelectedDistributionPlatforms((prev) => {
            if (prev.company_page) return prev;
            return { ...prev, company_page: true };
          });
        }
      })
      .catch(() => {
        if (load.isActive()) setTenantCompanyPage(null);
      })
      .finally(() => {
        load.finish();
      });
    return () => {
      load.abort();
    };
  }, [isOpen, publishFlowStep]);

  useEffect(() => {
    if (!isOpen) return;

    const params = new URLSearchParams(window.location.search);
    const linkedinParam = params.get('linkedin');
    const integrationConnected = String(params.get('integration_connected') || '').toLowerCase();
    const integrationError = String(params.get('integration_error') || '').toLowerCase();
    const reopenWizard = sessionStorage.getItem('reopen_job_ai_wizard') === '1';
    const reopenAccounts =
      sessionStorage.getItem('reopen_linkedin_accounts') === '1' ||
      params.get('linkedinAccounts') === '1';
    const isOauthReturn =
      reopenWizard ||
      linkedinParam === 'connected' ||
      linkedinParam === 'error' ||
      integrationConnected === 'facebook' ||
      integrationConnected === 'twitter' ||
      integrationError === 'facebook' ||
      integrationError === 'twitter';

    if (isOauthReturn) {
      sessionStorage.removeItem('reopen_job_ai_wizard');
      sessionStorage.removeItem('reopen_job_ai_wizard_mode');
      sessionStorage.removeItem('reopen_linkedin_accounts');
      const saved = readJobAiWizardOauthDraft();
      clearJobAiWizardOauthDraft();
      if (saved?.draft) {
        setDraft({ ...EMPTY_DRAFT, ...saved.draft });
        if (saved.selectedDistributionPlatforms) {
          setSelectedDistributionPlatforms(saved.selectedDistributionPlatforms);
        }
        if (saved.activeDistributionTab) {
          setActiveDistributionTab(saved.activeDistributionTab);
        }
        if (Array.isArray(saved.preScreenAssessments)) {
          setPreScreenAssessments(saved.preScreenAssessments);
        }
        if (Array.isArray(saved.selectedLinkedInTargets)) {
          setSelectedLinkedInTargets(saved.selectedLinkedInTargets);
        }
        if (Array.isArray(saved.selectedFacebookTargets)) {
          setSelectedFacebookTargets(saved.selectedFacebookTargets);
        }
        if (saved.step) setStep(normalizeWizardStep(saved.step));
      } else {
        setStep('review');
      }
      setPublishFlowStep(saved?.publishFlowStep || 'distribution');
      setActiveDistributionTab((prev) =>
        saved?.activeDistributionTab ? saved.activeDistributionTab : 'social_media',
      );
      setShowLinkedInAccountsModal(
        Boolean(saved?.showLinkedInAccountsModal) || reopenAccounts || linkedinParam === 'connected',
      );
      const reopenFacebookAccounts =
        sessionStorage.getItem('reopen_facebook_accounts') === '1' ||
        Boolean(saved?.showFacebookAccountsModal) ||
        integrationConnected === 'facebook';
      sessionStorage.removeItem('reopen_facebook_accounts');
      setShowFacebookAccountsModal(reopenFacebookAccounts);
      if (integrationError === 'facebook') {
        setError(
          'Facebook connect failed. In Meta Developer Console open HRyantraPost (App ID 1171042371930199): switch App Mode to Live, or keep Development and add the Facebook account you use as Admin/Developer/Tester. Also confirm Valid OAuth Redirect URI includes http://localhost:5001/api/v1/auth/facebook/callback.',
        );
      } else if (integrationConnected === 'facebook') {
        setError('');
        void loadSocialConnections();
      }
      markWizardDirty();
      return;
    }

    let cancelled = false;
    const baseline = visibilityDefaultsForNewJob();
    void loadJobVisibilityUserDefaults().then((defaults) => {
      if (cancelled) return;
      setDraft((prev) => {
        const untouched = jobVisibilityDefaultsEqual(
          prev.publicFieldVisibility,
          baseline.publicFieldVisibility,
          prev.showClientNamePublicly,
          baseline.showClientNamePublicly,
        );
        if (!untouched) return prev;
        return {
          ...prev,
          publicFieldVisibility: defaults.visibility,
          showClientNamePublicly: defaults.showClient,
        };
      });
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, markWizardDirty]);

  useEffect(() => {
    if (!isOpen || publishFlowStep !== 'distribution') return;
    void loadSocialConnections();
  }, [isOpen, publishFlowStep, loadSocialConnections]);

  const loadClients = useCallback(async () => {
    setLoadingClients(true);
    try {
      const [list, workspaceRes] = await Promise.all([
        fetchAllRecruitmentClientsForPicker(),
        apiGetWorkspaceClient().catch(() => null),
      ]);
      const workspace =
        (workspaceRes as { data?: { workspaceClient?: BackendClient | null } } | null)?.data
          ?.workspaceClient || null;
      const crmList = list.filter(
        (client) =>
          !isOwnCompanyWorkspaceClient(client) &&
          (!workspace?.id || client.id !== workspace.id),
      );
      setOwnCompanyClient(workspace);
      setClients(dedupeByCompanyName(crmList, (client) => client.companyName));
      return crmList;
    } catch {
      setError('Could not load clients.');
      return [] as BackendClient[];
    } finally {
      setLoadingClients(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      reset();
      return;
    }
    setJdSourceTab(mode === 'ai' ? 'generate' : 'upload');
    let cancelled = false;
    void loadClients().then(() => {
      if (cancelled) return;
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, mode, reset, loadClients]);

  const handleClientCreatedFromWizard = useCallback(
    (created?: BackendClient | null) => {
      setShowCreateClient(false);
      void loadClients().then((list) => {
        const match =
          (created?.id && list.find((c) => c.id === created.id)) ||
          (created?.id ? created : null) ||
          (created?.companyName
            ? list.find(
                (c) =>
                  (c.companyName || '').toLowerCase() ===
                  String(created.companyName || '').toLowerCase(),
              )
            : null);
        if (match?.id) {
          markWizardDirty();
          setDraft((prev) => ({
            ...prev,
            clientId: match.id,
            clientName: match.companyName || created?.companyName || 'Client',
          }));
          setClientSearch('');
        }
      });
    },
    [loadClients, markWizardDirty],
  );

  const jobDetailsFormData = useMemo(() => draftToJobDetailsForm(draft), [draft]);

  const clientsForForm = useMemo(() => {
    const recruitmentClients = filterClientsForAddJob(clients, {
      includeIds: [draft.clientId],
    });
    if (!ownCompanyClient?.id) return recruitmentClients;
    if (recruitmentClients.some((client) => client.id === ownCompanyClient.id)) return recruitmentClients;
    return [ownCompanyClient, ...recruitmentClients];
  }, [clients, ownCompanyClient, draft.clientId]);

  const jobWorkspaceLabel = resolveAddJobWorkspaceLabel({
    hasCompanies,
    orgUnitName,
    orgUnitId,
    homeIsOrgCompany,
    companyName: ownCompanyClient?.companyName || getStoredTenantCompanyName(),
  });
  const ownCompanyDisplayName = jobWorkspaceLabel.displayName;
  const workspaceOwnerHeading = jobWorkspaceLabel.useOrganizationLabel
    ? 'Organization'
    : 'Company';
  const postingChooser = useMemo(
    () =>
      resolveJobPostingCompanyChooser({
        companies: orgCompanies,
        orgUnitId,
        orgUnitName,
        hasCompanies,
        homeIsOrgCompany,
        canSwitchCompanies,
        tenantCompanyName: ownCompanyClient?.companyName || getStoredTenantCompanyName(),
      }),
    [
      orgCompanies,
      orgUnitId,
      orgUnitName,
      hasCompanies,
      homeIsOrgCompany,
      canSwitchCompanies,
      ownCompanyClient,
    ],
  );

  useEffect(() => {
    if (!isOpen) return;
    if (!postingChooser.defaultName) return;
    setDraft((prev) => {
      if (String(prev.postingCompanyName || '').trim()) return prev;
      const fromId = postingChooser.options.find(
        (option) => option.id && option.id === String(prev.postingOrgUnitId || '').trim(),
      );
      return {
        ...prev,
        postingOrgUnitId: fromId?.id || prev.postingOrgUnitId || postingChooser.defaultId,
        postingCompanyName: fromId?.name || postingChooser.defaultName,
      };
    });
  }, [isOpen, postingChooser.defaultId, postingChooser.defaultName]);

  const patchJobDetailsForm = useCallback(
    (
      patch:
        | Partial<CreateJobDetailsFormData>
        | ((prev: CreateJobDetailsFormData) => Partial<CreateJobDetailsFormData>),
    ) => {
      markWizardDirty();
      setDraft((prev) => {
        const current = draftToJobDetailsForm(prev);
        const nextPatch = typeof patch === 'function' ? patch(current) : patch;
        return applyJobDetailsPatch(prev, nextPatch, clientsForForm);
      });
    },
    [clientsForForm, markWizardDirty],
  );

  const addSkill = useCallback(() => {
    const next = skillInput.trim();
    if (!next) return;
    markWizardDirty();
    setDraft((prev) => {
      if (prev.skills.some((skill) => skill.toLowerCase() === next.toLowerCase())) return prev;
      return { ...prev, skills: [...prev.skills, next] };
    });
    setSkillInput('');
  }, [skillInput, markWizardDirty]);

  const removeSkill = useCallback(
    (index: number) => {
      markWizardDirty();
      setDraft((prev) => ({
        ...prev,
        skills: prev.skills.filter((_, i) => i !== index),
      }));
    },
    [markWizardDirty],
  );

  const applyPipelineToDraft = useCallback(
    (
      data: JobCreationPipelineResult,
      sourceJdText?: string,
      options?: { replaceDescription?: boolean; preserveHtml?: string },
    ) => {
      setDraft((prev) => {
        const base = options?.replaceDescription ? { ...prev, jobDescriptionHtml: '' } : prev;
        const hasStructuredPipelineHtml =
          Boolean(data.jobDescriptionHtml && /<h[2-4][^>]*>/i.test(data.jobDescriptionHtml)) &&
          Boolean(
            data.keyResponsibilitiesText?.trim() ||
              data.qualificationsExperienceText?.trim() ||
              data.candidateRequirementsText?.trim() ||
              (Array.isArray((data as { additionalSections?: unknown[] }).additionalSections) &&
                (data as { additionalSections?: unknown[] }).additionalSections!.length > 0),
          );
        const preservedHtml = options?.preserveHtml?.trim() || '';
        const preserveExactPastedJd =
          !options?.replaceDescription && Boolean(sourceJdText && sourceJdText.trim().length >= 50);
        const withSource = preservedHtml
          ? { ...base, jobDescriptionHtml: preservedHtml }
          : preserveExactPastedJd
            ? {
                ...base,
                jobDescriptionHtml: plainTextToJobDescriptionHtml(sourceJdText!),
              }
            : base;
        const next = pipelineToDraft(withSource, data);
        if (preservedHtml) {
          // Keep the exact formatted HTML from the editor (fonts, colors, bullets, headings, tables).
          next.jobDescriptionHtml = preservedHtml;
        } else if (preserveExactPastedJd) {
          // Keep the user's exact pasted JD formatting instead of letting an AI rewrite truncate/merge sections.
          next.jobDescriptionHtml = plainTextToJobDescriptionHtml(sourceJdText!);
        } else if (hasStructuredPipelineHtml && data.jobDescriptionHtml) {
          next.jobDescriptionHtml = data.jobDescriptionHtml;
        } else if (options?.replaceDescription && data.jobDescriptionHtml) {
          next.jobDescriptionHtml = data.jobDescriptionHtml;
        }
        if (data.companyId || data.companyName) {
          const matchedClient = clientsForForm.find(
            (client) =>
              client.id === data.companyId ||
              client.companyName?.toLowerCase() === data.companyName?.toLowerCase(),
          );
          if (matchedClient) {
            next.clientId = matchedClient.id;
            next.clientName = matchedClient.companyName || next.clientName;
          }
        }
        return next;
      });
      markWizardDirty();
    },
    [clientsForForm, markWizardDirty],
  );

  const handleAutoFillFromPastedJd = useCallback(async () => {
    if (jdGenerating) return;
    const editorHtml = (draft.jobDescriptionHtml || '').trim();
    const hasEditorHtml = /<[^>]+>/.test(editorHtml);
    const editorText = stripJobDescriptionHtml(editorHtml);
    const sourceText = (pastedJobDescriptionText || editorText || '').trim();
    if (sourceText.length < 50) {
      setJdError('Paste a longer JD (at least 50 characters), then click Auto-fill.');
      return;
    }
    const preservedHtml = hasEditorHtml
      ? editorHtml
      : plainTextToJobDescriptionHtml(sourceText);
    setJdError('');
    setJdGenerating(true);
    try {
      // Keep the exact formatted HTML in the editor untouched while AI extracts structured fields.
      markWizardDirty();
      setDraft((prev) => ({
        ...prev,
        jobDescriptionHtml: preservedHtml,
      }));
      const response = await apiGenerateJobFromPrompt({
        prompt: sourceText,
        currentForm: jobDraftToCurrentForm(draft),
      });
      const data = response.data;
      if (!data?.jobTitle) {
        throw new Error('Could not extract enough fields from the pasted description.');
      }
      applyPipelineToDraft(data, sourceText, { preserveHtml: preservedHtml });
      setStep('review');
    } catch (err: unknown) {
      setJdError(err instanceof Error ? err.message : 'Failed to auto-fill from pasted JD.');
    } finally {
      setJdGenerating(false);
    }
  }, [applyPipelineToDraft, draft, jdGenerating, markWizardDirty, pastedJobDescriptionText]);

  const handleGenerateJdFromPrompt = useCallback(async () => {
    if (jdGenerating) return;
    const prompt = jdPromptText.trim();
    if (prompt.length < 2) {
      setJdError('Type a job title or a short prompt, then generate the JD.');
      return;
    }
    setJdError('');
    setError('');
    setJdGenerating(true);
    try {
      const existingTitle = String(draft.jobTitle || '').trim();
      const keepExistingTitle =
        Boolean(existingTitle) && !titleLooksLikeFullPrompt(existingTitle, prompt);
      const response = await apiGenerateJobFromPrompt({
        prompt,
        currentForm: {
          ...jobDraftToCurrentForm(draft),
          jobTitle: keepExistingTitle ? existingTitle : '',
        },
      });
      const data = response.data;
      if (!data?.jobTitle && !data?.jobDescriptionHtml) {
        throw new Error('Could not generate a job description from that prompt.');
      }
      let resolvedTitle = normalizeExtractedJobTitle(data.jobTitle || '');
      if (titleLooksLikeFullPrompt(resolvedTitle, prompt)) {
        resolvedTitle =
          inferJobTitleFromPrompt(prompt) || normalizeExtractedJobTitle(prompt);
      }
      applyPipelineToDraft(
        { ...data, jobTitle: resolvedTitle },
        undefined,
        { replaceDescription: true },
      );
      setPastedJobDescriptionText('');
      setStep('review');
    } catch (err: unknown) {
      setJdError(err instanceof Error ? err.message : 'Failed to generate the job description.');
    } finally {
      setJdGenerating(false);
    }
  }, [applyPipelineToDraft, draft, jdGenerating, jdPromptText]);

  const handleJdFilePick = useCallback(
    async (file: File | null | undefined) => {
      if (!file) return;
      const maxBytes = 5 * 1024 * 1024;
      if (file.size > maxBytes) {
        setJdError('Job description file must be smaller than 5MB.');
        return;
      }
      setJdError('');
      setJdAttachment({ file, status: 'processing' });
      setJdGenerating(true);
      markWizardDirty();
      try {
        const response = await apiProcessJobCreationPipeline(file, {
          nationality: draft.nationality,
          jobTitle: draft.jobTitle,
          priority: draft.priority,
          companyId: draft.clientId,
          numberOfOpenings: draft.numberOfOpenings,
          country: draft.country,
          state: draft.state,
          city: draft.city,
          industryType: draft.industryType,
          employmentType: draft.employmentType,
          targetHireDate: draft.targetHireDate,
          skills: draft.skills,
        });
        const data = response.data;
        if (!data?.jobTitle) {
          throw new Error('Could not extract a job title from this document.');
        }
        applyPipelineToDraft(data);
        setJdAttachment({ file, status: 'ready' });
        setStep('review');
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to process job description file';
        setJdAttachment({ file, status: 'error', error: message });
        setJdError(message);
      } finally {
        setJdGenerating(false);
      }
    },
    [applyPipelineToDraft, draft, markWizardDirty],
  );

  useEffect(() => {
    if (!isOpen) {
      setLoadingUsers(false);
      return;
    }
    const load = startAsyncLoad(setLoadingUsers);
    const loadUsers = async () => {
      try {
        const members = await getAllTeamMembersForAssign(undefined, 'Jobs');
        if (load.isActive()) setUsers(teamMembersToBackendUsers(members));
      } catch {
        if (load.isActive()) setUsers([]);
      } finally {
        load.finish();
      }
    };
    void loadUsers();
    return () => {
      load.abort();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !draft.clientId) {
      setContacts([]);
      setLoadingContacts(false);
      return;
    }
    const load = startAsyncLoad(setLoadingContacts);
    const loadContacts = async () => {
      try {
        const clientId = draft.clientId;
        const [contactsResponse, clientResponse] = await Promise.all([
          apiGetContacts({ clientId, type: 'CLIENT' }),
          apiGetClient(clientId).catch(() => null),
        ]);
        const raw = (contactsResponse as { data?: unknown }).data;
        const list = Array.isArray(raw)
          ? raw
          : raw && typeof raw === 'object' && Array.isArray((raw as { data?: unknown }).data)
            ? (raw as { data: unknown[] }).data
            : [];
        if (!load.isActive()) return;
        const client =
          clientResponse && typeof clientResponse === 'object' && 'id' in clientResponse
            ? (clientResponse as unknown as BackendClient)
            : null;
        setContacts(buildJobContactPersonOptions(list as BackendContact[], client));
      } catch {
        if (load.isActive()) setContacts([]);
      } finally {
        load.finish();
      }
    };
    void loadContacts();
    return () => {
      load.abort();
    };
  }, [isOpen, draft.clientId]);

  const filteredClients = useMemo(() => {
    const recruitmentClients = filterClientsForAddJob(clients, {
      includeIds: [draft.clientId],
    });
    const q = clientSearch.trim();
    if (!q) return recruitmentClients;
    return recruitmentClients.filter((c) =>
      matchesQuickSearch(c.companyName || '', q),
    );
  }, [clients, clientSearch, draft.clientId]);

  const ownCompanyVisible = useMemo(() => {
    if (!ownCompanyClient?.id) return false;
    const q = clientSearch.trim();
    if (!q) return true;
    const haystack = `own company ${ownCompanyDisplayName} ${ownCompanyClient.companyName || ''}`;
    return matchesQuickSearch(haystack, q);
  }, [ownCompanyClient, ownCompanyDisplayName, clientSearch]);

  const stepIndex = Math.max(0, wizardSteps.indexOf(step));

  const patchDraft = (patch: Partial<WizardDraft>) => {
    markWizardDirty();
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  const selectOwnCompany = () => {
    if (!ownCompanyClient?.id) return;
    patchDraft({
      clientId: ownCompanyClient.id,
      clientName: ownCompanyClient.companyName || 'Own company',
    });
  };

  const goNext = () => {
    setError('');
    if (step === 'client') {
      if (!draft.clientId) {
        setError('Select your own company or a client to continue.');
        return;
      }
      setStep('jd');
      return;
    }
    if (step === 'jd') {
      if (jdGenerating || jdAttachment?.status === 'processing') {
        setError('Please wait while the job description is processed.');
        return;
      }
      if (jdSourceTab === 'generate') {
        void handleGenerateJdFromPrompt();
        return;
      }
      if (jdSourceTab === 'paste') {
        void handleAutoFillFromPastedJd();
        return;
      }
      setStep('review');
    }
  };

  const skipJdStep = () => {
    setError('');
    setStep('review');
  };

  const validateReview = () => {
    const vis = parseJobPublicFieldVisibility(draft.publicFieldVisibility);
    const clientVisible = isJobFieldPubliclyVisible(vis, 'client', draft.showClientNamePublicly);
    if (!draft.jobTitle.trim() || (clientVisible && !draft.clientId)) {
      setError('Own company or client, and job title, are required.');
      return false;
    }
    if (jdOnlyMode) {
      const plainJd = htmlToPlainPreview(draft.jobDescriptionHtml).trim();
      if (!plainJd) {
        setError('Please enter or generate the Job Description before publishing.');
        return false;
      }
      if (
        isJobFieldPubliclyVisible(vis, 'targetHireDate', draft.showClientNamePublicly) &&
        !draft.targetHireDate
      ) {
        setError('Target hire date is required.');
        return false;
      }
      return true;
    }
    if (!draft.country.trim()) {
      setError('Country is required before publishing.');
      return false;
    }
    if (!draft.targetHireDate) {
      setError('Target hire date is required.');
      return false;
    }
    return true;
  };

  const startPublishFlow = () => {
    setError('');
    if (!validateReview()) return;
    setPublishFlowStep('assessment');
  };

  const isSocialPlatformConnected = useCallback(
    (platformId: string) => {
      if (!isSocialAuthPlatform(platformId)) return true;
      return socialConnections[platformId as keyof SocialPlatformConnection] === true;
    },
    [socialConnections],
  );

  const openLinkedInAccountsModal = useCallback(() => {
    setShowLinkedInAccountsModal(true);
    void loadSocialConnections();
  }, [loadSocialConnections]);

  const openFacebookAccountsModal = useCallback(() => {
    setShowFacebookAccountsModal(true);
    void loadSocialConnections();
  }, [loadSocialConnections]);

  const previewApplyUrl = useMemo(
    () => buildCandidatePortalApplyUrlPreview(getTenantDbName()),
    [],
  );

  const linkedInPostInputBase = useMemo(
    () => ({
      jobTitle: draft.jobTitle.trim(),
      companyName: resolvePostedCompanyNameForSocial({
        postingCompanyName: draft.postingCompanyName,
        clientCompanyName: draft.clientName,
        showClientNamePublicly: draft.showClientNamePublicly,
      }),
      contactPersonName: draft.contactPersonName,
      numberOfOpenings: draft.numberOfOpenings,
      priority: draft.priority,
      nationality: draft.nationality,
      industryType: draft.industryType,
      employmentType: draft.employmentType,
      targetHireDate: draft.targetHireDate,
      city: draft.city || draft.locationQuery,
      state: draft.state,
      country: draft.country,
      minExperience: draft.minExperience,
      maxExperience: draft.maxExperience,
      currency: draft.salaryCurrency,
      currencySymbol: resolveJobSalaryCurrencySymbolForSave(draft.salaryCurrency),
      minSalary: draft.payRangeMin,
      maxSalary: draft.payRangeMax,
      skills: draft.skills,
      languages: draft.languages,
      jobDescriptionHtml: draft.jobDescriptionHtml,
      keyResponsibilitiesText: draft.keyResponsibilitiesText,
      qualificationsExperienceText: draft.qualificationsExperienceText,
      candidateRequirementsText: draft.candidateRequirementsText,
      showClientNamePublicly: draft.showClientNamePublicly,
      publicFieldVisibility: draft.publicFieldVisibility,
      linkedInPostSections,
      customJdSections: draft.customJdSections,
    }),
    [draft, linkedInPostSections],
  );

  const generatedLinkedInPost = useMemo(
    () =>
      buildLinkedInJobPost({
        ...linkedInPostInputBase,
        applyUrl: previewApplyUrl,
      }),
    [linkedInPostInputBase, previewApplyUrl],
  );

  const generatedFacebookPost = useMemo(
    () =>
      buildFacebookJobPost({
        ...linkedInPostInputBase,
        applyUrl: previewApplyUrl,
      }),
    [linkedInPostInputBase, previewApplyUrl],
  );

  useEffect(() => {
    if (linkedInPostTextTouched) return;
    setLinkedInPostText(generatedLinkedInPost);
  }, [generatedLinkedInPost, linkedInPostTextTouched]);

  useEffect(() => {
    if (facebookPostTextTouched) return;
    setFacebookPostText(generatedFacebookPost);
  }, [facebookPostTextTouched, generatedFacebookPost]);

  const selectedLinkedInPreviewAccount = useMemo(
    () =>
      linkedinAccounts.find((account) => selectedLinkedInTargets.includes(account.key)) ||
      linkedinAccounts[0] ||
      null,
    [linkedinAccounts, selectedLinkedInTargets],
  );

  const selectedFacebookPreviewAccount = useMemo(() => {
    const pages = facebookAccounts.filter(
      (account) =>
        account.connected !== false &&
        (account.type === 'page' || account.key.startsWith('page:')),
    );
    return (
      pages.find((account) => selectedFacebookTargets.includes(account.key)) || pages[0] || null
    );
  }, [facebookAccounts, selectedFacebookTargets]);

  const linkedInPostingToLabel = useMemo(() => {
    const selected = linkedinAccounts.filter((account) =>
      selectedLinkedInTargets.includes(account.key),
    );
    if (!selected.length) return '';
    return selected
      .map((account) =>
        account.type === 'page' ? `${account.name} (Company Page)` : account.name,
      )
      .join(', ');
  }, [linkedinAccounts, selectedLinkedInTargets]);

  const facebookPostingToLabel = useMemo(() => {
    const selected = facebookAccounts.filter(
      (account) =>
        selectedFacebookTargets.includes(account.key) &&
        (account.type === 'page' || account.key.startsWith('page:')),
    );
    if (!selected.length) return '';
    return selected.map((account) => `${account.name} (Page)`).join(', ');
  }, [facebookAccounts, selectedFacebookTargets]);

  const openLinkedInPostPreview = useCallback(() => {
    if (!linkedInPostTextTouched) {
      setLinkedInPostText(generatedLinkedInPost);
    }
    setShowLinkedInPostPreviewModal(true);
  }, [generatedLinkedInPost, linkedInPostTextTouched]);

  const openFacebookPostPreview = useCallback(() => {
    if (!facebookPostTextTouched) {
      setFacebookPostText(generatedFacebookPost);
    }
    setShowFacebookPostPreviewModal(true);
  }, [facebookPostTextTouched, generatedFacebookPost]);

  const handleDisconnectLinkedInAccount = useCallback(
    async (accountId: string) => {
      setDisconnectingLinkedInId(accountId);
      setError('');
      try {
        await linkedIn.disconnect(accountId);
        await loadSocialConnections();
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Could not disconnect LinkedIn account.');
      } finally {
        setDisconnectingLinkedInId(null);
      }
    },
    [linkedIn, loadSocialConnections],
  );

  const handleDisconnectFacebookAccount = useCallback(
    async (accountId: string) => {
      setDisconnectingFacebookId(accountId);
      setError('');
      try {
        await apiDisconnectIntegration('facebook', accountId);
        await loadSocialConnections();
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Could not disconnect Facebook account.');
      } finally {
        setDisconnectingFacebookId(null);
      }
    },
    [loadSocialConnections],
  );

  const handleFacebookAccountsDone = useCallback(() => {
    markWizardDirty();
    const pageKeys = facebookAccounts
      .filter(
        (account) =>
          account.connected !== false &&
          (account.type === 'page' || account.key.startsWith('page:')) &&
          selectedFacebookTargets.includes(account.key),
      )
      .map((account) => account.key);
    if (pageKeys.length > 0) {
      setSelectedDistributionPlatforms((prev) => ({
        ...prev,
        facebook: true,
      }));
      setSocialConnections((prev) => ({ ...prev, facebook: true }));
    } else {
      setSelectedDistributionPlatforms((prev) => {
        const next = { ...prev };
        delete next.facebook;
        return next;
      });
    }
  }, [facebookAccounts, markWizardDirty, selectedFacebookTargets]);

  const handleLinkedInAccountsDone = useCallback(() => {
    markWizardDirty();
    if (selectedLinkedInTargets.length > 0) {
      setSelectedDistributionPlatforms((prev) => ({
        ...prev,
        linkedin: true,
      }));
      setSocialConnections((prev) => ({ ...prev, linkedin: true }));
    } else {
      setSelectedDistributionPlatforms((prev) => {
        const next = { ...prev };
        delete next.linkedin;
        return next;
      });
    }
  }, [markWizardDirty, selectedLinkedInTargets.length]);

  const toggleDistributionPlatform = (platformId: string) => {
    if (isComingSoonPlatform(platformId)) {
      return;
    }
    if (platformId === 'linkedin') {
      const currentlySelected = Boolean(selectedDistributionPlatforms.linkedin);
      // Deselect: turn off posting without opening the accounts popup.
      if (currentlySelected) {
        markWizardDirty();
        setSelectedDistributionPlatforms((prev) => {
          const next = { ...prev };
          delete next.linkedin;
          return next;
        });
        return;
      }
      // Select: require at least one connected account (open picker if needed).
      if (!isSocialPlatformConnected('linkedin') || linkedinAccounts.length === 0) {
        openLinkedInAccountsModal();
        return;
      }
      markWizardDirty();
      setSelectedDistributionPlatforms((prev) => ({
        ...prev,
        linkedin: true,
      }));
      if (selectedLinkedInTargets.length === 0) {
        const keys = linkedinAccounts
          .filter((account) => account.connected !== false)
          .map((account) => account.key);
        setSelectedLinkedInTargets(keys);
      }
      return;
    }
    if (platformId === 'facebook') {
      const currentlySelected = Boolean(selectedDistributionPlatforms.facebook);
      if (currentlySelected) {
        markWizardDirty();
        setSelectedDistributionPlatforms((prev) => {
          const next = { ...prev };
          delete next.facebook;
          return next;
        });
        return;
      }
      const pageKeys = facebookAccounts
        .filter(
          (account) =>
            account.connected !== false &&
            (account.type === 'page' || account.key.startsWith('page:')),
        )
        .map((account) => account.key);
      if (!isSocialPlatformConnected('facebook') || pageKeys.length === 0) {
        openFacebookAccountsModal();
        return;
      }
      markWizardDirty();
      setSelectedDistributionPlatforms((prev) => ({
        ...prev,
        facebook: true,
      }));
      if (selectedFacebookTargets.length === 0) {
        setSelectedFacebookTargets(pageKeys);
      }
      return;
    }
    if (activeDistributionTab === 'social_media' && !isSocialPlatformConnected(platformId)) {
      return;
    }
    if (platformId === 'company_page' && !tenantCompanyPage) {
      setError('Create your company page first to publish internally.');
      return;
    }
    markWizardDirty();
    setSelectedDistributionPlatforms((prev) => ({
      ...prev,
      [platformId]: !prev[platformId],
    }));
  };

  const handleConnectSocialPlatform = async (platformId: string) => {
    if (platformId === 'instagram') {
      setError('Instagram integration is coming soon.');
      return;
    }

    setConnectingPlatformId(platformId);
    setError('');
    try {
      saveJobAiWizardOauthDraft({
        draft,
        selectedDistributionPlatforms,
        activeDistributionTab,
        publishFlowStep: 'distribution',
        step: 'review',
        mode,
        preScreenAssessments,
        selectedLinkedInTargets,
        selectedFacebookTargets,
        showLinkedInAccountsModal: platformId === 'linkedin' ? true : showLinkedInAccountsModal,
        showFacebookAccountsModal: platformId === 'facebook' ? true : showFacebookAccountsModal,
      });
      patchDrawerQuery({ linkedinAccounts: platformId === 'linkedin' ? '1' : null });
      sessionStorage.setItem('reopen_job_ai_wizard', '1');
      sessionStorage.setItem('reopen_job_ai_wizard_mode', mode);
      if (platformId === 'linkedin') {
        sessionStorage.setItem('reopen_linkedin_accounts', '1');
      }
      if (platformId === 'facebook') {
        sessionStorage.setItem('reopen_facebook_accounts', '1');
      }
      sessionStorage.removeItem('reopen_create_job_drawer');

      if (platformId === 'linkedin') {
        await linkedIn.connect({ reopenCreateJobDrawer: false });
        return;
      }
      if (platformId === 'x_twitter') {
        await apiConnectIntegration('twitter', window.location.href);
        return;
      }
      if (platformId === 'facebook') {
        await apiConnectIntegration('facebook', window.location.href);
        return;
      }
      setConnectingPlatformId(null);
    } catch (err: unknown) {
      sessionStorage.removeItem('reopen_job_ai_wizard');
      sessionStorage.removeItem('reopen_job_ai_wizard_mode');
      sessionStorage.removeItem('reopen_linkedin_accounts');
      clearJobAiWizardOauthDraft();
      setError(err instanceof Error ? err.message : 'Could not connect this platform.');
      setConnectingPlatformId(null);
    }
  };

  const distributionChannels = useMemo(
    () => getDistributionChannelsFromPlatforms(selectedDistributionPlatforms),
    [selectedDistributionPlatforms],
  );

  const activeDistributionOption = useMemo(
    () => DISTRIBUTION_OPTIONS.find((option) => option.id === activeDistributionTab)!,
    [activeDistributionTab],
  );
  const ActiveDistributionIcon = activeDistributionOption.icon;

  const publishFlowTitle =
    publishFlowStep === 'assessment'
      ? 'Pre-assessment test'
      : publishFlowStep === 'distribution'
        ? 'Publish destinations'
        : STEP_LABELS[step];

  const publishFlowHint =
    publishFlowStep === 'assessment'
      ? 'Add a screening test for applicants, or skip to choose where the job is published.'
      : publishFlowStep === 'distribution'
        ? 'Pick a category, then choose the platforms to publish on.'
        : STEP_HINTS[step];

  const goBack = () => {
    setError('');
    if (publishFlowStep === 'distribution') {
      setPublishFlowStep('assessment');
      return;
    }
    if (publishFlowStep === 'assessment') {
      setPublishFlowStep(null);
      return;
    }
    const idx = wizardSteps.indexOf(step);
    if (idx > 0) setStep(wizardSteps[idx - 1]);
  };

  const handlePublish = async () => {
    if (!validateReview()) return;

    const selectedChannels = Object.entries(distributionChannels).filter(([, on]) => on);
    if (selectedChannels.length === 0) {
      setError('Select at least one publish destination.');
      return;
    }

    const publishToCompanyPage = Boolean(selectedDistributionPlatforms.company_page);
    if (publishToCompanyPage && !tenantCompanyPage) {
      setError('Create your company page first, then publish to Internal company.');
      setActiveDistributionTab('internal_company');
      return;
    }

    setPublishing(true);
    setError('');
    try {
      const keyResponsibilities = toList(draft.keyResponsibilitiesText);
      const qualifications = toList(draft.qualificationsExperienceText);
      const candidateRequirements = toList(draft.candidateRequirementsText);
      const skills = draft.skills;
      const languages = draft.languages.filter((row) => row.language?.trim());
      const customSectionsHtml = customJdSectionsToHtml(draft.customJdSections || []);
      const descriptionHtml = jdOnlyMode
        ? draft.jobDescriptionHtml.trim() || undefined
        : (() => {
            const base = draft.jobDescriptionHtml.trim();
            if (!base) return customSectionsHtml || undefined;
            return mergeDescriptionWithCustomJdSections(base, draft.customJdSections) || undefined;
          })();

      const locationParts = [draft.city, draft.state, draft.country]
        .map((v) => v.trim())
        .filter(Boolean);
      const minExp = Number(draft.minExperience);
      const maxExp = Number(draft.maxExperience);

      const jobData: CreateJobData & {
        distributionPlatforms?: Record<string, boolean>;
      } = {
        title: draft.jobTitle.trim(),
        description: descriptionHtml,
        clientId: draft.clientId,
        openings: parseInt(draft.numberOfOpenings, 10) || 1,
        type: mapJobType(draft.employmentType),
        status: 'OPEN',
        location: locationParts.join(', ') || draft.locationQuery || undefined,
        country: draft.country.trim() || undefined,
        state: draft.state.trim() || undefined,
        city: draft.city.trim() || undefined,
        nationality: draft.nationality.trim() || undefined,
        priority: draft.priority || undefined,
        jobCategory: draft.industryType.trim() || undefined,
        expectedClosureDate: draft.targetHireDate || undefined,
        managerId: undefined,
        assignedToId: draft.assignedToId || undefined,
        hiringManager: draft.contactPersonName.trim() || undefined,
        hiringManagerId: draft.contactPersonId || undefined,
        aboutCompany: (draft.aboutCompany || '').trim() || null,
        postingCompanyName: (draft.postingCompanyName || '').trim() || null,
        orgUnitId: draft.postingOrgUnitId || (postingChooser.canChoose ? null : undefined),
        showClientNamePublicly: draft.showClientNamePublicly,
        publicFieldVisibility: {
          ...draft.publicFieldVisibility,
          useRawJdHtml: jdOnlyMode,
        },
        forecastRevenue: draft.forecastRevenue.trim() || undefined,
        videoMediaLink: draft.videoMediaLink.trim() || undefined,
        skills,
        keyResponsibilities,
        requirements: qualifications,
        candidateRequirements,
        languages,
        experienceRequired:
          Number.isFinite(minExp) || Number.isFinite(maxExp)
            ? `${Number.isFinite(minExp) ? minExp : ''}${Number.isFinite(maxExp) ? `-${maxExp}` : ''}`.trim()
            : undefined,
        salary:
          draft.payRangeMin || draft.payRangeMax
            ? {
                currency: draft.salaryCurrency || 'USD',
                currencySymbol: resolveJobSalaryCurrencySymbolForSave(
                  draft.salaryCurrency || 'USD',
                ),
                min: (() => {
                  const n = draft.payRangeMin ? parseJobSalaryMoneyNumber(draft.payRangeMin) : NaN;
                  return Number.isFinite(n) ? n : undefined;
                })(),
                max: (() => {
                  const n = draft.payRangeMax ? parseJobSalaryMoneyNumber(draft.payRangeMax) : NaN;
                  return Number.isFinite(n) ? n : undefined;
                })(),
              }
            : undefined,
        preScreenAssessments: preScreenAssessments.map((link, index) => ({
          assessmentId: link.assessmentId,
          sortOrder: index,
          required: link.required !== false,
          timing: 'BEFORE_SUBMIT',
          durationOverrideMinutes: link.durationOverrideMinutes ?? null,
          passScoreOverridePercent: link.passScoreOverridePercent ?? null,
        })),
        distributionPlatforms: {
          internalCompany: distributionChannels.internal_company,
          companyPage: publishToCompanyPage,
          hryantra: Boolean(selectedDistributionPlatforms.hryantra_job_board),
          externalPlatforms: distributionChannels.external_platforms,
          adzuna: Boolean(selectedDistributionPlatforms.adzuna),
          careerjet: Boolean(selectedDistributionPlatforms.careerjet),
          socialMedia: distributionChannels.social_media,
        },
      };

      const created = await apiCreateJob(jobData);
      const createdJob = created.data;

      if (publishToCompanyPage) {
        let applyUrl = '';
        try {
          if (createdJob?.id) {
            const linkRes = await apiGetJobApplyLink(createdJob.id);
            applyUrl = String(linkRes.data?.applyUrl || '').trim();
          }
        } catch {
          /* apply link is optional for the company-page post */
        }

        const locationLine =
          locationParts.join(', ') || draft.locationQuery.trim() || '';
        const plainDescription = stripHtml(draft.jobDescriptionHtml || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 280);
        const postLines = [
          `We're hiring: ${draft.jobTitle.trim()}`,
          locationLine ? `Location: ${locationLine}` : '',
          draft.numberOfOpenings
            ? `Openings: ${draft.numberOfOpenings}`
            : '',
          plainDescription ? `\n${plainDescription}${plainDescription.length >= 280 ? '…' : ''}` : '',
          applyUrl ? `\nApply: ${applyUrl}` : '',
        ].filter(Boolean);

        await apiCreateTenantCompanyPost({ text: postLines.join('\n') });
      }

      const shouldPostLinkedIn =
        Boolean(distributionChannels.social_media) &&
        Boolean(selectedDistributionPlatforms.linkedin) &&
        (selectedLinkedInTargets.length > 0 ||
          linkedinAccounts.some((account) => account.connected !== false));
      const facebookPageKeys = facebookAccounts
        .filter(
          (account) =>
            account.connected !== false &&
            (account.type === 'page' || account.key.startsWith('page:')),
        )
        .map((account) => account.key);
      const shouldPostFacebook =
        Boolean(distributionChannels.social_media) &&
        Boolean(selectedDistributionPlatforms.facebook) &&
        (selectedFacebookTargets.length > 0 || facebookPageKeys.length > 0);

      const needsSocialPublish =
        (shouldPostLinkedIn || shouldPostFacebook) && Boolean(createdJob?.id);

      if (needsSocialPublish && createdJob?.id) {
        let applyUrl = '';
        try {
          const linkRes = await apiGetJobApplyLink(createdJob.id);
          applyUrl = String(linkRes.data?.applyUrl || '').trim();
        } catch {
          applyUrl = '';
        }

        const companyName = resolvePostedCompanyNameForSocial({
          postingCompanyName: draft.postingCompanyName,
          clientCompanyName: draft.clientName,
          showClientNamePublicly: draft.showClientNamePublicly,
        });
        const locationLine =
          locationParts.join(', ') || draft.locationQuery.trim() || '';
        const plainDescription = stripHtml(descriptionHtml || draft.jobDescriptionHtml || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 500);
        const previewApplyUrl = buildCandidatePortalApplyUrlPreview(getTenantDbName());
        const socialPostBase = {
          ...linkedInPostInputBase,
          jobDescriptionHtml: descriptionHtml || draft.jobDescriptionHtml,
          applyUrl,
        };

        const platforms: { linkedin?: boolean; facebook?: boolean } = {};
        let resolvedLinkedInPostText: string | undefined;
        let linkedInTargets: string[] = [];
        let resolvedFacebookPostText: string | undefined;
        let facebookTargets: string[] = [];

        if (shouldPostLinkedIn) {
          linkedInTargets =
            selectedLinkedInTargets.length > 0
              ? selectedLinkedInTargets
              : linkedinAccounts
                  .filter(
                    (account) =>
                      account.connected !== false && account.key.startsWith('personal:'),
                  )
                  .map((account) => account.key);

          if (linkedInTargets.length === 0) {
            setError(
              'Job created, but LinkedIn was skipped because no LinkedIn account was selected. Connect/select LinkedIn and post again from Create Job.',
            );
            onJobCreated?.();
            return;
          }

          platforms.linkedin = true;
          resolvedLinkedInPostText = ensureApplyUrlInSocialPostText(
            linkedInPostTextTouched && linkedInPostText.trim()
              ? replaceApplyUrlInSocialPostText(
                  linkedInPostText,
                  applyUrl,
                  previewApplyUrl,
                )
              : buildLinkedInJobPost(socialPostBase),
            applyUrl,
          );
        }

        if (shouldPostFacebook) {
          facebookTargets =
            selectedFacebookTargets.length > 0
              ? selectedFacebookTargets
              : facebookPageKeys;

          if (facebookTargets.length === 0) {
            setError(
              'Job created, but Facebook was skipped because no Facebook Page was connected. Log in to Facebook and grant a Page, then post again.',
            );
            onJobCreated?.();
            return;
          }

          platforms.facebook = true;
          resolvedFacebookPostText = ensureApplyUrlInSocialPostText(
            facebookPostTextTouched && facebookPostText.trim()
              ? replaceApplyUrlInSocialPostText(
                  facebookPostText,
                  applyUrl,
                  previewApplyUrl,
                )
              : buildFacebookJobPost(socialPostBase),
            applyUrl,
          );
        }

        if (Object.keys(platforms).length > 0) {
          const socialResult = await apiPublishSocialJob({
            jobId: createdJob.id,
            title: draft.jobTitle.trim(),
            companyName,
            showClientNamePublicly: draft.showClientNamePublicly,
            description: plainDescription || undefined,
            applyUrl: applyUrl || '',
            location: locationLine || undefined,
            platforms,
            linkedinPostText: resolvedLinkedInPostText,
            linkedinTargets: linkedInTargets.length ? linkedInTargets : undefined,
            facebookPostText: resolvedFacebookPostText,
            facebookTargets: facebookTargets.length ? facebookTargets : undefined,
          });

          const payload = socialResult as {
            data?: {
              linkedin?: { success?: boolean; error?: string };
              facebook?: { success?: boolean; error?: string };
            };
          };

          if (platforms.linkedin) {
            const linkedInResult = payload?.data?.linkedin;
            if (!linkedInResult?.success) {
              setError(
                `Job created, but LinkedIn posting failed${
                  linkedInResult?.error ? `: ${linkedInResult.error}` : '.'
                } Reconnect LinkedIn or post again from Create Job.`,
              );
              onJobCreated?.();
              return;
            }
          }

          if (platforms.facebook) {
            const facebookResult = payload?.data?.facebook;
            if (!facebookResult?.success) {
              setError(
                `Job created, but Facebook posting failed${
                  facebookResult?.error ? `: ${facebookResult.error}` : '.'
                } Reconnect Facebook (with a Page) or post again from Create Job.`,
              );
              onJobCreated?.();
              return;
            }
          }
        }
      }

      markWizardClean();
      onJobCreated?.();
      onClose();
    } catch (err: unknown) {
      if (reportJobPublishQuotaError(err)) {
        markWizardClean();
        onJobCreated?.();
        onClose();
        return;
      }

      setError(err instanceof Error ? err.message : 'Failed to publish job.');
    } finally {
      setPublishing(false);
    }
  };

  if (!isOpen) return null;
  if (!portalReady || typeof document === 'undefined') return null;

  const fieldClass =
    'w-full rounded-2xl border border-slate-200/90 bg-white/90 px-3.5 py-3 text-sm text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.04)] outline-none transition placeholder:text-slate-400 hover:border-[#2098C8]/60 hover:shadow-md hover:shadow-[#2098C8]/10 focus:border-[#2098C8] focus:bg-white focus:ring-4 focus:ring-[#2098C8]/15';
  const textareaClass = `${fieldClass} min-h-[96px] resize-none leading-relaxed`;
  const labelClass =
    'mb-2 block text-[0.68rem] font-bold uppercase tracking-[0.16em] text-slate-500';
  const sectionClass =
    'rounded-[1.35rem] border border-white/80 bg-white/80 p-4 shadow-[0_8px_30px_-12px_rgba(15,23,42,0.12)] ring-1 ring-slate-900/[0.04] backdrop-blur-sm sm:p-5';

  return createPortal(
    <>
    <AnimatePresence>
    <DetailsModalShell
      key="job-ai-create-wizard"
      variant="main"
      panelRef={wizardPanelRef}
      onBackdropClick={() => void requestWizardClose()}
      dialogTitleId="job-ai-create-wizard-title"
      panelClassName="bg-gradient-to-b from-white via-white to-slate-50"
    >
      <div className="relative flex h-full min-h-0 flex-col overflow-hidden">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-44 bg-[radial-gradient(ellipse_at_top_right,_rgba(32,152,200,0.18),_transparent_55%),radial-gradient(ellipse_at_top_left,_rgba(32,152,200,0.12),_transparent_50%)]" />
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.4]"
          style={{
            backgroundImage:
              'radial-gradient(rgba(15,23,42,0.055) 1px, transparent 1px)',
            backgroundSize: '18px 18px',
            maskImage: 'linear-gradient(to bottom, black 0%, transparent 40%)',
          }}
          aria-hidden
        />

        <div className="relative shrink-0 border-b border-[#2098C8]/20 px-5 py-2.5 sm:px-7">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <div className="inline-flex items-center gap-1.5 rounded-full border border-[#2098C8]/35 bg-[#E8F6FC] px-2 py-0.5 shadow-sm shadow-[#2098C8]/10">
                  <span className="relative flex h-5 w-5 items-center justify-center overflow-hidden rounded-full bg-white shadow-sm ring-1 ring-[#2098C8]/25">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/hryantra-logo.png" alt="" className="h-4 w-4 object-contain" />
                  </span>
                  <span className="text-[0.6rem] font-bold uppercase tracking-[0.16em] text-[#176F96]">
                    {isManual ? 'Create job' : 'AI job creation'}
                  </span>
                </div>
                <AnimatePresence mode="wait">
                  <motion.h2
                    id="job-ai-create-wizard-title"
                    key={`${step}-${publishFlowStep || 'main'}-title`}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16 }}
                    className="truncate text-lg font-bold tracking-tight text-slate-900 sm:text-xl"
                  >
                    {publishFlowTitle}
                  </motion.h2>
                </AnimatePresence>
              </div>
              <p className="mt-0.5 truncate text-xs leading-snug text-slate-500">
                {publishFlowHint}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void requestWizardClose()}
              className="shrink-0 rounded-full border border-slate-200/90 bg-white/90 p-1.5 text-slate-400 shadow-sm transition hover:scale-105 hover:border-slate-300 hover:text-slate-700 active:scale-95"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-2 flex items-center gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {wizardSteps.map((s, i) => {
                const done = i < stepIndex;
                const active = i === stepIndex;
                return (
                  <div key={s} className="flex flex-1 items-center gap-2">
                    <div
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[0.65rem] font-bold transition-all ${
                        done
                          ? 'bg-[#2098C8] text-white shadow-md shadow-[#2098C8]/30'
                          : active
                            ? 'bg-[#2098C8] text-white shadow-md shadow-[#2098C8]/30 ring-2 ring-[#2098C8]/25'
                            : 'bg-slate-100 text-slate-400 ring-1 ring-slate-200'
                      }`}
                    >
                      {done ? <Check className="h-3 w-3" /> : i + 1}
                    </div>
                    {i < wizardSteps.length - 1 ? (
                      <div
                        className={`h-1 flex-1 rounded-full ${
                          done
                            ? 'bg-[#2098C8]'
                            : active
                              ? 'bg-gradient-to-r from-[#2098C8] to-slate-200'
                              : 'bg-slate-200/90'
                        }`}
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
            <p className="shrink-0 text-[0.65rem] font-semibold uppercase tracking-[0.12em] text-slate-400">
              {publishFlowStep === 'assessment'
                ? 'Publish · 1 of 2'
                : publishFlowStep === 'distribution'
                  ? 'Publish · 2 of 2'
                  : `Step ${stepIndex + 1} of ${wizardSteps.length}`}
            </p>
          </div>
        </div>

        <div
          className={`relative min-h-0 flex-1 px-5 py-5 sm:px-7 [scrollbar-width:thin] [scrollbar-color:#2098C8_transparent] ${
            publishFlowStep === 'assessment'
              ? 'overflow-y-auto overflow-x-hidden pb-44'
              : 'overflow-y-auto'
          }`}
        >
          {error ? (
            <div className="mb-4 rounded-2xl border border-red-200/80 bg-red-50/90 px-4 py-3 text-sm text-red-700 shadow-sm">
              {error}
            </div>
          ) : null}

          <AnimatePresence mode="wait">
            {step === 'client' ? (
              <motion.div
                key="client"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.22 }}
                className="space-y-4"
              >
                {ownCompanyVisible && ownCompanyClient ? (
                  <button
                    type="button"
                    onClick={selectOwnCompany}
                    className={`group flex w-full items-center gap-3 rounded-[1.2rem] border px-4 py-3.5 text-left transition ${
                      draft.clientId === ownCompanyClient.id
                        ? 'border-[#2098C8] bg-gradient-to-r from-[#E8F6FC] to-[#E8F6FC]/70 shadow-md shadow-[#2098C8]/15 ring-2 ring-[#2098C8]/25'
                        : 'border-[#2098C8]/40 bg-gradient-to-r from-[#F3FBFE] to-white shadow-sm shadow-[#2098C8]/10 hover:border-[#2098C8]/70 hover:shadow-md hover:shadow-[#2098C8]/15'
                    }`}
                  >
                    <div
                      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl transition ${
                        draft.clientId === ownCompanyClient.id
                          ? 'bg-[#2098C8] text-white shadow-md shadow-[#2098C8]/25'
                          : 'bg-gradient-to-br from-[#2098C8] to-[#176F96] text-white shadow-sm shadow-[#2098C8]/20'
                      }`}
                    >
                      <Home className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[0.65rem] font-bold uppercase tracking-[0.16em] text-[#176F96]">
                        Own company
                      </p>
                      <p className="truncate font-semibold text-slate-900">
                        {ownCompanyDisplayName}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-slate-500">
                        <Users className="h-3.5 w-3.5 shrink-0 text-[#2098C8]" />
                        Visible to all team members in this company
                      </p>
                    </div>
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition ${
                        draft.clientId === ownCompanyClient.id
                          ? 'bg-[#2098C8] text-white shadow-sm shadow-[#2098C8]/30'
                          : 'bg-slate-100 text-transparent group-hover:bg-[#D6EEF8] group-hover:text-[#2098C8]/45'
                      }`}
                    >
                      <Check className="h-4 w-4" />
                    </span>
                  </button>
                ) : null}

                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                  <div className="relative min-w-0 flex-1">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#2098C8]/80" />
                    <input
                      type="search"
                      value={clientSearch}
                      onChange={(e) => setClientSearch(e.target.value)}
                      placeholder="Search clients…"
                      className={`${fieldClass} pl-10`}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCreateClient(true)}
                    className="inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl border border-[#2098C8]/35 bg-white px-4 py-2.5 text-sm font-semibold text-[#176F96] shadow-sm transition hover:border-[#2098C8] hover:bg-[#E8F6FC] hover:text-[#0F5A7A]"
                  >
                    <Plus className="h-4 w-4" />
                    Create client
                  </button>
                </div>
                {loadingClients ? (
                  <div className="flex flex-col items-center justify-center gap-2 py-14 text-sm text-slate-500">
                    <Loader2 className="h-6 w-6 animate-spin text-[#2098C8]" />
                    Loading clients…
                  </div>
                ) : (
                  <div className="max-h-[420px] space-y-2.5 overflow-y-auto pr-1 [scrollbar-width:thin]">
                    {filteredClients.length === 0 ? (
                      <div className="rounded-[1.35rem] border border-dashed border-slate-200 bg-white/70 px-4 py-10 text-center">
                        <p className="text-sm text-slate-500">
                          {ownCompanyVisible
                            ? 'No matching Recruitment clients. Send a client from CRM, or hire under your own company above.'
                            : 'No Recruitment clients yet. Send a client from CRM, or create one here.'}
                        </p>
                        <button
                          type="button"
                          onClick={() => setShowCreateClient(true)}
                          className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-[#2098C8] hover:underline"
                        >
                          <Plus className="h-4 w-4" />
                          Create a new client
                        </button>
                      </div>
                    ) : (
                      filteredClients.map((client, index) => {
                        const selected = draft.clientId === client.id;
                        return (
                          <motion.button
                            key={client.id}
                            type="button"
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: Math.min(index * 0.03, 0.24) }}
                            whileHover={{ y: -1 }}
                            whileTap={{ scale: 0.99 }}
                            onClick={() =>
                              patchDraft({
                                clientId: client.id,
                                clientName: client.companyName || 'Client',
                              })
                            }
                            className={`group flex w-full items-center gap-3 rounded-[1.2rem] border px-4 py-3.5 text-left transition ${
                              selected
                                ? 'border-[#2098C8] bg-gradient-to-r from-[#E8F6FC] to-[#E8F6FC]/70 shadow-md shadow-[#2098C8]/15 ring-2 ring-[#2098C8]/25'
                                : 'border-slate-200/70 bg-white/90 shadow-sm shadow-slate-900/[0.03] hover:border-[#2098C8]/55 hover:bg-[#E8F6FC]/50 hover:shadow-md hover:shadow-[#2098C8]/10'
                            }`}
                          >
                            <div
                              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl transition ${
                                selected
                                  ? 'bg-[#2098C8] text-white shadow-md shadow-[#2098C8]/25'
                                  : 'bg-gradient-to-br from-slate-100 to-slate-50 text-[#2098C8] ring-1 ring-slate-200/80 group-hover:from-[#E8F6FC] group-hover:to-white'
                              }`}
                            >
                              {client.logo ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={client.logo}
                                  alt=""
                                  className="h-12 w-12 rounded-2xl object-cover"
                                />
                              ) : (
                                <Building2 className="h-5 w-5" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-semibold text-slate-900">
                                {client.companyName}
                              </p>
                              <p className="truncate text-xs text-slate-500">
                                {client.industry || client.location || 'Client'}
                              </p>
                            </div>
                            <span
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition ${
                                selected
                                  ? 'bg-[#2098C8] text-white shadow-sm shadow-[#2098C8]/30'
                                  : 'bg-slate-100 text-transparent group-hover:bg-[#D6EEF8] group-hover:text-[#2098C8]/45'
                              }`}
                            >
                              <Check className="h-4 w-4" />
                            </span>
                          </motion.button>
                        );
                      })
                    )}
                  </div>
                )}
              </motion.div>
            ) : null}

            {step === 'jd' ? (
              <motion.div
                key="jd"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.22 }}
                className="space-y-4"
              >
                <div className={`${sectionClass} space-y-4`}>
                  <input
                    ref={jdFileInputRef}
                    type="file"
                    accept=".pdf,.doc,.docx,.txt,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      void handleJdFilePick(file);
                    }}
                  />

                  <div className="space-y-3">
                    <div
                      role="tablist"
                      aria-label="Job description source"
                      className="flex w-full items-center rounded-full border border-slate-200 bg-[#F7FAFC] p-1"
                    >
                      {JD_SOURCE_TABS.map((tab) => {
                        const Icon = tab.icon;
                        const active = jdSourceTab === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            disabled={jdGenerating}
                            onClick={() => {
                              setJdSourceTab(tab.id);
                              setJdError('');
                            }}
                            className={`flex min-w-0 flex-1 items-center justify-center gap-2 rounded-full px-3 py-2.5 text-sm font-medium transition ${
                              active
                                ? 'border border-[#2098C8] bg-white text-[#176F96] shadow-[0_1px_2px_rgba(32,152,200,0.12)]'
                                : 'border border-transparent text-slate-500 hover:text-[#176F96]'
                            } disabled:cursor-not-allowed disabled:opacity-60`}
                          >
                            <Icon className="h-4 w-4 shrink-0" strokeWidth={2} />
                            <span className="truncate">{tab.label}</span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="border-t border-dashed border-[#2098C8]/45" />
                  </div>

                  {jdError ? (
                    <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{jdError}</p>
                  ) : null}

                  {jdSourceTab === 'upload' ? (
                    <>
                      <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-[#2098C8]/35 bg-[#E8F6FC]/40 px-4 py-8 text-center">
                        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#2098C8] text-white shadow-md shadow-[#2098C8]/25">
                          {jdAttachment?.status === 'processing' ? (
                            <Loader2 className="h-5 w-5 animate-spin" />
                          ) : (
                            <FileText className="h-5 w-5" />
                          )}
                        </span>
                        <div>
                          <p className="text-sm font-semibold text-slate-900">
                            {jdAttachment?.status === 'processing'
                              ? 'Extracting job details…'
                              : 'Drop or choose a JD file'}
                          </p>
                          <p className="mt-1 text-xs text-slate-500">PDF, DOC, DOCX, or TXT · max 5MB</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => jdFileInputRef.current?.click()}
                          disabled={jdGenerating}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#2098C8] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1A86B3] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <Upload className="h-4 w-4" />
                          Upload JD
                        </button>
                      </div>

                      {jdAttachment ? (
                        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-900 px-3 py-2.5 text-white">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2098C8]">
                            {jdAttachment.status === 'processing' ? (
                              <Loader2 className="h-4 w-4 animate-spin text-white" />
                            ) : (
                              <FileText className="h-4 w-4 text-white" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium">{jdAttachment.file.name}</p>
                            <p className="text-[11px] text-slate-400">
                              {jdAttachment.status === 'processing'
                                ? 'Extracting job details…'
                                : jdAttachment.status === 'error'
                                  ? jdAttachment.error || 'Processing failed'
                                  : 'Ready — fields will appear on the next step'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setJdAttachment(null);
                              setJdError('');
                            }}
                            className="rounded-full p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                            aria-label="Remove attached file"
                            disabled={jdAttachment.status === 'processing'}
                          >
                            <X size={14} />
                          </button>
                        </div>
                      ) : null}
                    </>
                  ) : null}

                  {jdSourceTab === 'generate' ? (
                    <div className="space-y-3 rounded-2xl border border-[#2098C8]/25 bg-[#E8F6FC]/40 p-4">
                      <div className="flex items-start gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2098C8] text-white shadow-sm shadow-[#2098C8]/25">
                          <Sparkles className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900">Generate from a title or prompt</p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Type the job title or a short brief. AI writes the full job description.
                          </p>
                        </div>
                      </div>
                      <textarea
                        value={jdPromptText}
                        onChange={(event) => {
                          setJdPromptText(event.target.value);
                          markWizardDirty();
                          setJdError('');
                        }}
                        onKeyDown={(event) => {
                          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                            event.preventDefault();
                            void handleGenerateJdFromPrompt();
                          }
                        }}
                        disabled={jdGenerating}
                        rows={4}
                        placeholder="e.g. Senior React Developer in Bengaluru, remote, 5+ years"
                        className="w-full resize-y rounded-xl border border-[#2098C8]/25 bg-white px-3 py-2.5 text-sm text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-[#2098C8] focus:ring-2 focus:ring-[#2098C8]/20 disabled:opacity-60"
                      />
                      <button
                        type="button"
                        onClick={() => void handleGenerateJdFromPrompt()}
                        disabled={jdGenerating || jdPromptText.trim().length < 2}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#2098C8] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1A86B3] disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {jdGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                        Generate JD with AI
                      </button>
                    </div>
                  ) : null}

                  {jdSourceTab === 'paste' ? (
                    <>
                      <div
                        onPasteCapture={(event) => {
                          const pastedText = readJdPlainFromClipboard(event.clipboardData);
                          if (pastedText.length >= 50) {
                            setPastedJobDescriptionText(pastedText);
                            setJdError('');
                            event.preventDefault();
                            event.stopPropagation();
                            markWizardDirty();
                            setDraft((prev) => ({
                              ...prev,
                              jobDescriptionHtml: plainTextToJobDescriptionHtml(pastedText),
                            }));
                          }
                        }}
                      >
                        <RichTextEditor
                          value={draft.jobDescriptionHtml}
                          onChange={(html) => {
                            patchDraft({ jobDescriptionHtml: html });
                          }}
                          placeholder="Paste the full job description here…"
                          minHeight={220}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleAutoFillFromPastedJd()}
                        disabled={jdGenerating}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#2098C8]/30 bg-[#E8F6FC] px-4 py-2.5 text-sm font-semibold text-[#176F96] transition hover:bg-[#E8F6FC]/80 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {jdGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                        Extract & continue from pasted JD
                      </button>
                    </>
                  ) : null}
                </div>
              </motion.div>
            ) : null}

            {publishFlowStep === 'assessment' ? (
              <motion.div
                key="publish-assessment"
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -12 }}
                className="space-y-4"
              >
                <div className={`${sectionClass} overflow-visible`}>
                  <PreScreenAssessmentSection
                    libraryMenuOpensUp
                    jobTitle={draft.jobTitle}
                    skills={draft.skills}
                    jobDescription={
                      draft.jobDescriptionHtml?.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() ||
                      ''
                    }
                    links={preScreenAssessments}
                    onChange={(links) => {
                      markWizardDirty();
                      setPreScreenAssessments(links);
                    }}
                  />
                </div>
              </motion.div>
            ) : null}

            {publishFlowStep === 'distribution' ? (
              <motion.div
                key="publish-distribution"
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -12 }}
                className="space-y-4"
              >
                <p className="rounded-2xl border border-[#2098C8]/25 bg-gradient-to-r from-[#E8F6FC]/80 to-[#E8F6FC]/60 px-4 py-3 text-sm text-slate-600 shadow-sm">
                  Choose where to publish{' '}
                  <span className="font-semibold">{draft.jobTitle}</span>.
                </p>

                <div className="flex gap-1 overflow-x-auto rounded-2xl border border-slate-200/80 bg-slate-50/90 p-1 [scrollbar-width:thin]">
                  {DISTRIBUTION_OPTIONS.map((option) => {
                    const Icon = option.icon;
                    const active = activeDistributionTab === option.id;
                    const hasSelection = DISTRIBUTION_PLATFORMS[option.id].some(
                      (platform) =>
                        !isComingSoonPlatform(platform.id) &&
                        selectedDistributionPlatforms[platform.id],
                    );
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => setActiveDistributionTab(option.id)}
                        className={`flex min-w-[7.5rem] flex-1 flex-col items-center gap-1.5 rounded-xl px-2 py-2.5 text-center transition sm:min-w-0 sm:flex-row sm:px-3 sm:text-left ${
                          active
                            ? 'bg-white text-[#176F96] shadow-sm ring-1 ring-[#2098C8]/30'
                            : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
                        }`}
                      >
                        <span
                          className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            active ? 'bg-[#2098C8] text-white' : 'bg-slate-200/80 text-[#2098C8]'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                          {hasSelection ? (
                            <span className="absolute -right-1 -top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-500 ring-2 ring-white">
                              <Check className="h-2 w-2 text-white" />
                            </span>
                          ) : null}
                        </span>
                        <span className="text-[0.7rem] font-semibold leading-tight sm:text-xs">
                          {option.label}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className={sectionClass}>
                  <div className="flex items-start gap-3 border-b border-slate-100 pb-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2098C8]/10 text-[#2098C8]">
                      <ActiveDistributionIcon className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {activeDistributionOption.label}
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                        {activeDistributionOption.description}
                      </p>
                    </div>
                  </div>

                  {activeDistributionTab === 'social_media' ? (
                    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900">
                            LinkedIn post templates
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            LinkedIn posts use the template you saved — section order and what is
                            shown or hidden. Create more, edit any of them, then apply the one to
                            use for this job.
                          </p>
                          {selectedLinkedInTemplateName ? (
                            <p className="mt-1.5 text-xs font-medium text-[#176F96]">
                              Using: {selectedLinkedInTemplateName}
                            </p>
                          ) : (
                            <p className="mt-1.5 text-xs text-slate-400">
                              No saved template selected — default section order will be used.
                            </p>
                          )}
                        </div>
                        <div className="flex shrink-0 flex-wrap gap-2">
                          {selectedLinkedInTemplateId ? (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedLinkedInTemplateId(null);
                                setSelectedLinkedInTemplateName(null);
                                setLinkedInPostSections(null);
                                setLinkedInPostTextTouched(false);
                              }}
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                            >
                              Clear
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => setShowLinkedInTemplateModal(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2098C8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1A86B3]"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            Manage templates
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  <p className="mt-3 text-[0.68rem] font-bold uppercase tracking-[0.14em] text-slate-400">
                    {activeDistributionTab === 'internal_company' ? 'Company page' : 'Platforms'}
                  </p>
                  {activeDistributionTab === 'internal_company' ? (
                    <div className="mt-3">
                      {loadingCompanyPage ? (
                        <div className="flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white px-4 py-6 text-sm text-slate-500">
                          <Loader2 className="h-4 w-4 animate-spin text-[#2098C8]" />
                          Checking company page…
                        </div>
                      ) : tenantCompanyPage ? (
                        <button
                          type="button"
                          onClick={() => toggleDistributionPlatform('company_page')}
                          className={`flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition ${
                            selectedDistributionPlatforms.company_page
                              ? 'border-[#2098C8] bg-gradient-to-r from-[#E8F6FC]/90 to-white shadow-sm ring-1 ring-[#2098C8]/20'
                              : 'border-slate-200/80 bg-white hover:border-[#2098C8]/40 hover:bg-[#E8F6FC]/30'
                          }`}
                        >
                          <span
                            className={`flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl ${
                              selectedDistributionPlatforms.company_page
                                ? 'bg-[#2098C8] text-white'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {tenantCompanyPage.logoUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={tenantCompanyPage.logoUrl}
                                alt=""
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <Building2 className="h-5 w-5" />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold text-slate-900">
                              {tenantCompanyPage.name}
                            </span>
                            <span className="mt-0.5 block text-[0.7rem] text-slate-500">
                              Post this job on your company page in Phase 1 community
                              {tenantCompanyPage.domainKey
                                ? ` · ${tenantCompanyPage.domainKey}`
                                : ''}
                            </span>
                          </span>
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                              selectedDistributionPlatforms.company_page
                                ? 'border-[#2098C8] bg-[#2098C8] text-white'
                                : 'border-slate-200 bg-white'
                            }`}
                          >
                            {selectedDistributionPlatforms.company_page ? (
                              <Check className="h-3 w-3" />
                            ) : null}
                          </span>
                        </button>
                      ) : (
                        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/80 px-4 py-5">
                          <p className="text-sm font-semibold text-slate-900">
                            No company page yet
                          </p>
                          <p className="mt-1 text-xs leading-relaxed text-slate-500">
                            Create your company page first. Then you can publish jobs to it from
                            Internal company.
                          </p>
                          <a
                            href="/company-page"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
                          >
                            Create company page
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              setLoadingCompanyPage(true);
                              void apiGetTenantCompanyPage()
                                .then((res) => {
                                  const page = res.data?.page || null;
                                  setTenantCompanyPage(page);
                                  if (page) {
                                    setSelectedDistributionPlatforms((prev) => ({
                                      ...prev,
                                      company_page: true,
                                    }));
                                  }
                                })
                                .catch(() => setTenantCompanyPage(null))
                                .finally(() => setLoadingCompanyPage(false));
                            }}
                            className="ml-2 mt-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Refresh
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {DISTRIBUTION_PLATFORMS[activeDistributionTab].map((platform) => {
                      const selected = Boolean(selectedDistributionPlatforms[platform.id]);
                      const requiresSocialAuth =
                        activeDistributionTab === 'social_media' &&
                        isSocialAuthPlatform(platform.id);
                      const connected = isSocialPlatformConnected(platform.id);
                      const isConnecting = connectingPlatformId === platform.id;
                      const comingSoon = isComingSoonPlatform(platform.id);
                      const PlatformIcon =
                        platform.id === 'linkedin'
                          ? Linkedin
                          : platform.id === 'facebook'
                            ? Facebook
                            : platform.id === 'x_twitter'
                              ? Share2
                              : platform.id === 'adzuna' ||
                                  platform.id === 'careerjet' ||
                                  platform.id === 'indeed' ||
                                  platform.id === 'naukri' ||
                                  platform.id === 'glassdoor' ||
                                  platform.id === 'monster'
                                ? Globe
                                : platform.id.includes('hryantra')
                                  ? Sparkles
                                  : Building2;

                      if (comingSoon) {
                        return (
                          <div
                            key={platform.id}
                            aria-disabled="true"
                            className="flex cursor-not-allowed items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/90 px-3 py-3 opacity-75"
                          >
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-200/80 text-slate-500">
                              {platform.id === 'x_twitter' ? (
                                <span className="text-sm font-bold">X</span>
                              ) : (
                                <PlatformIcon className="h-4 w-4" />
                              )}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium text-slate-700">{platform.label}</p>
                              <p className="text-[0.7rem] text-slate-500">Coming soon</p>
                            </div>
                            <span className="shrink-0 rounded-full bg-slate-200/90 px-2.5 py-1 text-[0.65rem] font-semibold uppercase tracking-wide text-slate-500">
                              Soon
                            </span>
                          </div>
                        );
                      }

                      if (requiresSocialAuth && !connected) {
                        return (
                          <div
                            key={platform.id}
                            className="flex items-center gap-3 rounded-xl border border-slate-200/80 bg-white px-3 py-3"
                          >
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                              {platform.id === 'x_twitter' ? (
                                <span className="text-sm font-bold">X</span>
                              ) : (
                                <PlatformIcon className="h-4 w-4" />
                              )}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium text-slate-800">{platform.label}</p>
                              <p className="text-[0.7rem] text-slate-500">
                                {platform.id === 'instagram'
                                  ? 'Coming soon'
                                  : platform.id === 'facebook'
                                    ? 'Log in to connect your Facebook Page'
                                    : 'Sign in to publish here'}
                              </p>
                            </div>
                            {platform.id === 'instagram' ? (
                              <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[0.65rem] font-semibold uppercase tracking-wide text-slate-500">
                                Soon
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  if (platform.id === 'linkedin') {
                                    openLinkedInAccountsModal();
                                    return;
                                  }
                                  if (platform.id === 'facebook') {
                                    openFacebookAccountsModal();
                                    return;
                                  }
                                  void handleConnectSocialPlatform(platform.id);
                                }}
                                disabled={isConnecting}
                                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#2098C8]/40 bg-[#E8F6FC]/70 px-3 py-1.5 text-xs font-semibold text-[#176F96] transition hover:border-[#2098C8] hover:bg-[#E8F6FC] disabled:cursor-wait disabled:opacity-60"
                              >
                                {isConnecting ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <LogIn className="h-3.5 w-3.5" />
                                )}
                                Log in
                              </button>
                            )}
                          </div>
                        );
                      }

                      return platform.id === 'linkedin' || platform.id === 'facebook' ? (
                        <div
                          key={platform.id}
                          className={`flex items-center gap-2 rounded-xl border px-3 py-3 transition ${
                            selected
                              ? 'border-[#2098C8] bg-gradient-to-r from-[#E8F6FC]/90 to-white shadow-sm ring-1 ring-[#2098C8]/20'
                              : 'border-slate-200/80 bg-white'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleDistributionPlatform(platform.id)}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left"
                            aria-pressed={selected}
                          >
                            <span
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                                selected
                                  ? 'bg-[#2098C8] text-white'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {platform.id === 'facebook' ? (
                                <Facebook className="h-4 w-4" />
                              ) : (
                                <Linkedin className="h-4 w-4" />
                              )}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-medium text-slate-800">
                                {platform.label}
                              </span>
                              <span className="block text-[0.7rem] text-slate-500">
                                {selected
                                  ? platform.id === 'facebook'
                                    ? facebookPostingToLabel
                                      ? `Will post to ${facebookPostingToLabel}`
                                      : 'Will post on Facebook Page(s)'
                                    : 'Will post on LinkedIn'
                                  : 'Not selected — click to post'}
                              </span>
                            </span>
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                                selected
                                  ? 'border-[#2098C8] bg-[#2098C8] text-white'
                                  : 'border-slate-200 bg-white'
                              }`}
                            >
                              {selected ? <Check className="h-3 w-3" /> : null}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (platform.id === 'facebook') {
                                openFacebookPostPreview();
                                return;
                              }
                              openLinkedInPostPreview();
                            }}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#2098C8]/40 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#176F96] hover:bg-[#E8F6FC]"
                            title={
                              platform.id === 'facebook'
                                ? 'View how this job will look on Facebook'
                                : 'View how this job will look on LinkedIn'
                            }
                          >
                            <Eye className="h-3.5 w-3.5" />
                            View
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (platform.id === 'linkedin') {
                                openLinkedInAccountsModal();
                                return;
                              }
                              openFacebookAccountsModal();
                            }}
                            className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                            title={
                              platform.id === 'facebook'
                                ? 'Manage Facebook Pages'
                                : 'Manage LinkedIn accounts'
                            }
                          >
                            Accounts
                          </button>
                        </div>
                      ) : (
                        <button
                          key={platform.id}
                          type="button"
                          onClick={() => toggleDistributionPlatform(platform.id)}
                          className={`flex items-center gap-3 rounded-xl border px-3 py-3 text-left transition ${
                            selected
                              ? 'border-[#2098C8] bg-gradient-to-r from-[#E8F6FC]/90 to-white shadow-sm ring-1 ring-[#2098C8]/20'
                              : 'border-slate-200/80 bg-white hover:border-[#2098C8]/40 hover:bg-[#E8F6FC]/30'
                          }`}
                        >
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                              selected
                                ? 'bg-[#2098C8] text-white'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {platform.id === 'x_twitter' ? (
                              <span className="text-sm font-bold">X</span>
                            ) : (
                              <PlatformIcon className="h-4 w-4" />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium text-slate-800">
                              {platform.label}
                            </span>
                            {platform.id === 'adzuna' || platform.id === 'careerjet' ? (
                              <span className="mt-0.5 block text-[0.7rem] text-slate-500">
                                Organic listing via job feed
                              </span>
                            ) : null}
                          </span>
                          {requiresSocialAuth && connected ? (
                            <span className="shrink-0 text-[0.65rem] font-medium text-emerald-600">
                              Connected
                            </span>
                          ) : null}
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                              selected
                                ? 'border-[#2098C8] bg-[#2098C8] text-white'
                                : 'border-slate-200 bg-white'
                            }`}
                          >
                            {selected ? <Check className="h-3 w-3" /> : null}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  )}
                </div>
              </motion.div>
            ) : null}

            {step === 'review' && !publishFlowStep ? (
              <motion.div
                key="review"
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -12 }}
                className="space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2098C8]/25 bg-gradient-to-r from-[#E8F6FC]/85 to-white px-4 py-3 shadow-sm">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">
                      Post from Job Description only
                    </p>
                    <p className="text-xs text-slate-600">
                      {jdOnlyMode
                        ? 'ON — Exact formatted JD + core posting details below (respects Settings → Public Visibility). Turn OFF to edit all extra fields.'
                        : 'OFF — Full Role details below are shown so you can review and edit every field.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={jdOnlyMode}
                    onClick={() => {
                      const next = !jdOnlyMode;
                      setJdOnlyMode(next);
                      setReviewJdOpen(true);
                      setReviewDetailsOpen(true);
                      setError('');
                    }}
                    className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-[#2098C8]/40 ${
                      jdOnlyMode ? 'bg-[#2098C8]' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        jdOnlyMode ? 'translate-x-5' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>

                {jdOnlyMode ? (
                  <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Job Title *
                    </label>
                    <input
                      type="text"
                      value={draft.jobTitle}
                      onChange={(e) => patchDraft({ jobTitle: e.target.value })}
                      placeholder="e.g. Senior Sales Manager"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-sm font-medium text-slate-900 outline-none transition focus:border-[#2098C8] focus:bg-white focus:ring-2 focus:ring-[#2098C8]/15"
                    />
                  </div>
                ) : null}

                <div className="space-y-3">
                  <ReviewAccordionSection
                    title="Job Description"
                    subtitle={
                      reviewJdOpen
                        ? 'Format with fonts, sizes, colors, highlights, tables & sections — published exactly as styled'
                        : htmlToPlainPreview(draft.jobDescriptionHtml) ||
                          'Click to view and edit the full description'
                    }
                    icon={FileText}
                    open={reviewJdOpen}
                    onToggle={() => setReviewJdOpen((open) => !open)}
                  >
                    {jdAttachment?.status === 'ready' ? (
                      <p className="mb-3 text-xs text-emerald-700">
                        Filled from {jdAttachment.file.name}. You can still edit the text below.
                      </p>
                    ) : null}

                    {jdError ? (
                      <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-700">
                        {jdError}
                      </p>
                    ) : null}

                    <RichTextEditor
                      value={draft.jobDescriptionHtml}
                      onChange={(html) => patchDraft({ jobDescriptionHtml: html })}
                      placeholder="Job description…"
                      minHeight={360}
                      onPastePlainText={(pastedText) => {
                        if (pastedText.trim().length < 50) return false;
                        setPastedJobDescriptionText(pastedText.trim());
                        patchDraft({
                          jobDescriptionHtml: plainTextToJobDescriptionHtml(pastedText),
                        });
                        return true;
                      }}
                    />
                  </ReviewAccordionSection>

                  <ReviewAccordionSection
                    title={jdOnlyMode ? 'Posting Details' : 'Role details'}
                    subtitle={
                      jdOnlyMode
                        ? 'Role & posting details (hides Key Responsibilities, Qualifications, Candidate Requirements & Additional JD sections; respects Settings → Public Visibility)'
                        : 'Title, client, location, pay, and requirements'
                    }
                    icon={Briefcase}
                    open={reviewDetailsOpen}
                    onToggle={() => setReviewDetailsOpen((open) => !open)}
                  >
                    <CreateJobDetailsForm
                      formData={jobDetailsFormData}
                      setFormData={patchJobDetailsForm}
                      clients={clientsForForm}
                      users={users}
                      contacts={contacts}
                      loadingClients={loadingClients}
                      loadingUsers={loadingUsers}
                      loadingContacts={loadingContacts}
                      dropdownsOpen={dropdownsOpen}
                      setDropdownsOpen={setDropdownsOpen}
                      skillInput={skillInput}
                      setSkillInput={setSkillInput}
                      onAddSkill={addSkill}
                      onRemoveSkill={removeSkill}
                      ownCompanyDisplayName={ownCompanyDisplayName}
                      workspaceOwnerHeading={workspaceOwnerHeading}
                      postingCompanyOptions={postingChooser.options}
                      canChoosePostingCompany={postingChooser.canChoose}
                      postingCompanyFieldLabel={postingChooser.fieldLabel}
                      compactJdOnly={jdOnlyMode}
                    />
                  </ReviewAccordionSection>
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>

        <div className="relative flex shrink-0 items-center justify-between gap-3 border-t border-[#2098C8]/25 bg-white/90 px-5 py-4 backdrop-blur-md sm:px-7">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#2098C8]/50 to-transparent" />
          <button
            type="button"
            onClick={goBack}
            disabled={
              (step === 'client' && !publishFlowStep) || jdGenerating || publishing
            }
            className="inline-flex items-center gap-1.5 rounded-2xl px-3.5 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 disabled:opacity-40"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>

          {publishFlowStep === 'assessment' ? (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setPublishFlowStep('distribution');
                }}
                className="inline-flex items-center rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50"
              >
                Skip
              </button>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setPublishFlowStep('distribution');
                }}
                className="inline-flex items-center gap-2 rounded-2xl bg-[#2098C8] px-5 py-2.5 text-sm font-bold text-white shadow-lg shadow-[#2098C8]/30 transition hover:bg-[#1A86B3] hover:shadow-xl hover:shadow-[#2098C8]/35 active:scale-[0.98]"
              >
                Continue
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          ) : publishFlowStep === 'distribution' ? (
            <button
              type="button"
              onClick={() => void handlePublish()}
              disabled={publishing}
              className="inline-flex items-center gap-2 rounded-2xl bg-[#2098C8] px-5 py-2.5 text-sm font-bold text-white shadow-lg shadow-[#2098C8]/30 transition hover:bg-[#1A86B3] hover:shadow-xl hover:shadow-[#2098C8]/35 active:scale-[0.98] disabled:opacity-60"
            >
              {publishing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              Publish job
            </button>
          ) : step === 'review' ? (
            <button
              type="button"
              onClick={startPublishFlow}
              disabled={publishing}
              className="inline-flex items-center gap-2 rounded-2xl bg-[#2098C8] px-5 py-2.5 text-sm font-bold text-white shadow-lg shadow-[#2098C8]/30 transition hover:bg-[#1A86B3] hover:shadow-xl hover:shadow-[#2098C8]/35 active:scale-[0.98] disabled:opacity-60"
            >
              Continue
              <ArrowRight className="h-4 w-4" />
            </button>
          ) : step === 'jd' ? (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={skipJdStep}
                disabled={jdGenerating}
                className="inline-flex items-center rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-60"
              >
                Skip
              </button>
              <button
                type="button"
                onClick={goNext}
                disabled={jdGenerating}
                className="inline-flex items-center gap-2 rounded-2xl bg-[#2098C8] px-5 py-2.5 text-sm font-bold text-white shadow-lg shadow-[#2098C8]/30 transition hover:bg-[#1A86B3] hover:shadow-xl hover:shadow-[#2098C8]/35 active:scale-[0.98] disabled:opacity-60"
              >
                {jdGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Next
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={goNext}
              disabled={jdGenerating}
              className="inline-flex items-center gap-2 rounded-2xl bg-[#2098C8] px-5 py-2.5 text-sm font-bold text-white shadow-lg shadow-[#2098C8]/30 transition hover:bg-[#1A86B3] hover:shadow-xl hover:shadow-[#2098C8]/35 active:scale-[0.98] disabled:opacity-60"
            >
              Next
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </DetailsModalShell>
    </AnimatePresence>

      {showCreateClient ? (
        <ClientDetailsDrawer
          client={null}
          isAddMode
          defaultRecruitmentEnabled
          stackClassName="z-[100]"
          onClose={() => setShowCreateClient(false)}
          onClientCreated={handleClientCreatedFromWizard}
        />
      ) : null}

      <LinkedInAccountsModal
        isOpen={showLinkedInAccountsModal}
        onClose={() => setShowLinkedInAccountsModal(false)}
        accounts={linkedinAccounts}
        selectedKeys={selectedLinkedInTargets}
        onSelectionChange={(keys) => {
          markWizardDirty();
          setSelectedLinkedInTargets(keys);
        }}
        onConnect={() => void handleConnectSocialPlatform('linkedin')}
        onDisconnect={(accountId) => void handleDisconnectLinkedInAccount(accountId)}
        connecting={connectingPlatformId === 'linkedin'}
        disconnectingId={disconnectingLinkedInId}
        loading={linkedinAccountsLoading || linkedIn.isLoading}
        onDone={handleLinkedInAccountsDone}
      />

      <FacebookAccountsModal
        isOpen={showFacebookAccountsModal}
        onClose={() => setShowFacebookAccountsModal(false)}
        accounts={facebookAccounts}
        selectedKeys={selectedFacebookTargets}
        onSelectionChange={(keys) => {
          markWizardDirty();
          setSelectedFacebookTargets(keys);
        }}
        onConnect={() => void handleConnectSocialPlatform('facebook')}
        onDisconnect={(accountId) => void handleDisconnectFacebookAccount(accountId)}
        connecting={connectingPlatformId === 'facebook'}
        disconnectingId={disconnectingFacebookId}
        loading={linkedinAccountsLoading}
        onDone={handleFacebookAccountsDone}
      />

      <LinkedInJobPostPreviewModal
        isOpen={showLinkedInPostPreviewModal}
        onClose={() => setShowLinkedInPostPreviewModal(false)}
        postText={linkedInPostText}
        onChangePostText={(value) => {
          markWizardDirty();
          setLinkedInPostTextTouched(true);
          setLinkedInPostText(value);
        }}
        generatedPostText={generatedLinkedInPost}
        onRegenerate={() => {
          markWizardDirty();
          setLinkedInPostTextTouched(false);
          setLinkedInPostText(generatedLinkedInPost);
        }}
        userName={
          selectedLinkedInPreviewAccount?.name || linkedIn.linkedinUser?.name || 'Your LinkedIn profile'
        }
        userPicture={
          selectedLinkedInPreviewAccount?.picture || linkedIn.linkedinUser?.picture || null
        }
        accountType={selectedLinkedInPreviewAccount?.type}
        headline={
          selectedLinkedInPreviewAccount?.type === 'page'
            ? 'Company page · LinkedIn'
            : selectedLinkedInPreviewAccount?.accountEmail || 'Posting to your LinkedIn feed'
        }
        jobTitle={draft.jobTitle}
        company={resolvePostedCompanyNameForSocial({
          postingCompanyName: draft.postingCompanyName,
          clientCompanyName: draft.clientName,
          showClientNamePublicly: draft.showClientNamePublicly,
        })}
        applyUrl={previewApplyUrl}
        location={[draft.city, draft.state, draft.country].filter(Boolean).join(', ') || draft.locationQuery}
        postingTo={linkedInPostingToLabel}
        templateName={selectedLinkedInTemplateName}
        visibleSectionLabels={visibleLinkedInTemplateSectionLabels(linkedInPostSections)}
      />

      <FacebookJobPostPreviewModal
        isOpen={showFacebookPostPreviewModal}
        onClose={() => setShowFacebookPostPreviewModal(false)}
        postText={facebookPostText}
        onChangePostText={(value) => {
          markWizardDirty();
          setFacebookPostTextTouched(true);
          setFacebookPostText(value);
        }}
        generatedPostText={generatedFacebookPost}
        onRegenerate={() => {
          markWizardDirty();
          setFacebookPostTextTouched(false);
          setFacebookPostText(generatedFacebookPost);
        }}
        pageName={selectedFacebookPreviewAccount?.name || 'Facebook Page'}
        postingTo={facebookPostingToLabel}
        jobTitle={draft.jobTitle}
        company={resolvePostedCompanyNameForSocial({
          postingCompanyName: draft.postingCompanyName,
          clientCompanyName: draft.clientName,
          showClientNamePublicly: draft.showClientNamePublicly,
        })}
        applyUrl={previewApplyUrl}
        location={[draft.city, draft.state, draft.country].filter(Boolean).join(', ') || draft.locationQuery}
      />

      <LinkedInPostTemplateModal
        isOpen={showLinkedInTemplateModal}
        onClose={() => setShowLinkedInTemplateModal(false)}
        selectedTemplateId={selectedLinkedInTemplateId}
        onApply={(template) => {
          applyLinkedInTemplate(template);
        }}
      />
    </>,
    document.body,
  );
}
