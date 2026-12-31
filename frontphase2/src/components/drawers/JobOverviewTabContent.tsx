'use client';

import { useState } from 'react';
import { Briefcase, Banknote, Building2, FileText, GraduationCap, Link2 } from 'lucide-react';
import { formatDateDMY } from '../../utils/dateDisplay';
import { formatIndustriesDisplay } from '../../lib/industryOptions';
import { formatJobSalaryCurrencyLabel, formatJobSalaryDisplay } from '../../constants/jobSalary';
import { DrawerSectionCard } from './drawerFormUi';
import type { JobForDrawer } from './JobDetailsDrawer';

function decodeEntitiesTwice(value: string): string {
  let out = String(value || '');
  for (let i = 0; i < 2; i += 1) {
    const next = out
      .replace(/&amp;/gi, '&')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&#x27;/gi, "'");
    if (next === out) break;
    out = next;
  }
  return out;
}

function stripHtml(value: string): string {
  return decodeEntitiesTwice(
    String(value || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/li>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const CORE_HTML_HEADINGS = [
  /^job description$/i,
  /^job overview$/i,
  /^overview$/i,
  /^job summary$/i,
  /^key responsibilities$/i,
  /^responsibilities$/i,
  /^preferred education\s*\/\s*qualifications$/i,
  /^preferred qualifications$/i,
  /^educational qualifications$/i,
  /^qualifications$/i,
  /^candidate requirements$/i,
  /^requirements$/i,
  /^required skills$/i,
  /^preferred skills$/i,
  /^key skills$/i,
  /^skills$/i,
  /^compensation\s*(?:&|and)\s*benefits$/i,
  /^benefits$/i,
  /^about the company$/i,
  /^about company$/i,
  /^language requirements$/i,
  /^languages$/i,
];

function dedupeJobDescriptionHtml(html: string): string {
  const cleaned = String(html || '')
    .replace(/&amp;nbsp;/gi, ' ')
    .replace(/&amp;amp;/gi, '&amp;')
    .trim();
  if (!cleaned || !/<h[1-3][^>]*>/i.test(cleaned)) return cleaned;
  const parts = cleaned.split(/(?=<h[1-3][^>]*>)/i);
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const m = trimmed.match(/^<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/i);
    if (!m) {
      kept.push(trimmed);
      continue;
    }
    const key = stripHtml(m[2]).toLowerCase();
    if (!key) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(trimmed);
  }
  return kept.join('');
}

function extractExtraSectionsFromDescription(
  html: string,
  jobTitle?: string,
): Array<{ title: string; items: string[] }> {
  if (!html || !/<h[1-3][^>]*>/i.test(html)) return [];
  const titleKey = String(jobTitle || '').trim().toLowerCase();
  const parts = html.split(/(?=<h[1-3][^>]*>)/i);
  const seen = new Set<string>();
  const out: Array<{ title: string; items: string[] }> = [];
  for (const part of parts) {
    const m = part.trim().match(/^<h([1-3])[^>]*>([\s\S]*?)<\/h\1>([\s\S]*)$/i);
    if (!m) continue;
    const title = stripHtml(m[2]).trim();
    const key = title.toLowerCase();
    if (!title || key === titleKey) continue;
    if (CORE_HTML_HEADINGS.some((re) => re.test(title))) continue;
    if (seen.has(key)) continue;
    const bodyHtml = m[3] || '';
    const liMatches = [...bodyHtml.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
      .map((x) => stripHtml(x[1]).trim())
      .filter(Boolean);
    const items = liMatches.length
      ? liMatches
      : stripHtml(bodyHtml)
          .split(/\n+/)
          .map((l) => l.trim())
          .filter(Boolean);
    if (!items.length) continue;
    seen.add(key);
    out.push({ title, items });
  }
  return out;
}

function displayValue(value: unknown, fallback = '—'): string {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) {
    const items = value.map((v) => String(v ?? '').trim()).filter(Boolean);
    return items.length ? items.join(', ') : fallback;
  }
  const text = String(value).trim();
  if (!text || text === '-') return fallback;
  return text;
}

function parseExperienceYears(experienceRequired?: string): { min: string; max: string } {
  const raw = String(experienceRequired || '').trim();
  if (!raw) return { min: '—', max: '—' };
  const range = raw.match(/^(\d+)\s*-\s*(\d+)$/);
  if (range) return { min: range[1], max: range[2] };
  const single = raw.match(/^(\d+)$/);
  if (single) return { min: single[1], max: '—' };
  return { min: raw, max: '—' };
}

function OverviewField({ label, value, required }: { label: string; value: string; required?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
        {label}
        {required ? <span className="text-red-500"> *</span> : null}
      </p>
      <p className="mt-0.5 break-words whitespace-pre-wrap text-sm font-medium text-slate-900">{value}</p>
    </div>
  );
}

function OverviewList({
  label,
  items,
  emptyLabel = 'Not provided',
}: {
  label: string;
  items?: string[];
  emptyLabel?: string;
}) {
  return (
    <div>
      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
      {items && items.length > 0 ? (
        <ul className="mt-2 list-inside list-disc space-y-1 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3 text-sm text-slate-700">
          {items.map((item, i) => (
            <li key={`${label}-${i}`}>{item}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-slate-400">{emptyLabel}</p>
      )}
    </div>
  );
}

function OverviewSkillTags({ label, skills }: { label: string; skills?: string[] }) {
  return (
    <div>
      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
      {skills && skills.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {skills.map((skill, index) => (
            <span
              key={`${skill}-${index}`}
              className="rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700"
            >
              {skill}
            </span>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-sm text-slate-400">Not provided</p>
      )}
    </div>
  );
}

function formatApplicationLogoLabel(logo?: string): string {
  const raw = String(logo || '').trim();
  if (!raw) return '—';
  if (raw === 'account') return 'Account logo';
  if (raw === 'company') return 'Company logo';
  if (raw === 'none') return 'No logo';
  if (/^https?:\/\//i.test(raw)) return 'Custom logo URL';
  return raw;
}

export interface JobOverviewTabContentProps {
  job: JobForDrawer;
}

function sanitizeJobHtml(html: string): string {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[^>]*>/gi, '')
    .replace(/<form[\s\S]*?<\/form>/gi, '')
    .replace(/\s+on\w+="[^"]*"/gi, '')
    .replace(/\s+on\w+='[^']*'/gi, '')
    .replace(/\s+on\w+=[^\s>]+/gi, '')
    .replace(/(href|src)\s*=\s*["']\s*javascript:[^"']*["']/gi, '$1="#"');
}

const RICH_JD_HTML_CLASS =
  'text-sm text-slate-700 leading-relaxed [&_h1]:text-xl [&_h1]:font-bold [&_h1]:text-slate-900 [&_h1]:mt-3 [&_h1]:mb-2 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-slate-900 [&_h2]:mt-4 [&_h2]:mb-2 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:text-slate-900 [&_h3]:mt-3 [&_h3]:mb-1.5 [&_h4]:text-sm [&_h4]:font-semibold [&_h4]:text-slate-900 [&_h4]:mt-3 [&_h4]:mb-1 [&_p]:my-2 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1.5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:space-y-1.5 [&_li]:text-slate-700 [&_strong]:font-semibold [&_b]:font-semibold [&_em]:italic [&_i]:italic [&_u]:underline [&_s]:line-through [&_strike]:line-through [&_a]:text-sky-600 [&_a]:underline [&_code]:rounded [&_code]:bg-slate-100 [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-xs [&_blockquote]:border-l-4 [&_blockquote]:border-sky-500 [&_blockquote]:bg-sky-50 [&_blockquote]:px-4 [&_blockquote]:py-2.5 [&_blockquote]:my-3 [&_blockquote]:rounded-r-lg [&_blockquote]:text-sky-900 [&_hr]:border-0 [&_hr]:border-t [&_hr]:border-slate-200 [&_hr]:my-4 [&_table]:w-full [&_table]:border-collapse [&_table]:my-3 [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-50 [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:font-semibold [&_th]:text-slate-900 [&_td]:border [&_td]:border-slate-300 [&_td]:px-3 [&_td]:py-2';

export function JobOverviewTabContent({ job }: JobOverviewTabContentProps) {
  const { min: minExp, max: maxExp } = parseExperienceYears(job.experienceRequired);
  const requiredSkills = job.requiredSkills || [];
  const preferredSkills = job.preferredSkills || [];
  const rawVisibility = job.publicFieldVisibility as
    | (Record<string, boolean> & { useRawJdHtml?: boolean })
    | null
    | undefined;
  const isJdOnlyMode = rawVisibility?.useRawJdHtml === true;
  const hasHtmlDescription = Boolean(job.description && /<[^>]+>/.test(job.description));
  const cleanDescriptionHtml = hasHtmlDescription
    ? sanitizeJobHtml(
        isJdOnlyMode ? job.description || '' : dedupeJobDescriptionHtml(job.description || ''),
      )
    : '';
  const descriptionPlain = cleanDescriptionHtml
    ? stripHtml(cleanDescriptionHtml)
    : job.description
      ? stripHtml(job.description)
      : '';
  const overviewPlain = job.overview ? stripHtml(job.overview) : '';
  const extraSections =
    hasHtmlDescription && !isJdOnlyMode
      ? extractExtraSectionsFromDescription(cleanDescriptionHtml, job.title)
      : [];
  const aboutCompanyText = String(job.aboutCompany || '').trim();
  const workModeLabel = displayValue(job.workMode || job.jobLocationType, '—');
  const [openSections, setOpenSections] = useState({
    description: true,
    details: true,
    compensation: true,
    requirements: true,
    additional: true,
    aboutCompany: true,
    apply: true,
  });
  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const recruiterDisplay =
    job.recruiter?.trim() && job.recruiter !== '-'
      ? job.recruiter
      : job.owner?.trim() && job.owner !== '-'
        ? job.owner
        : 'Unassigned';

  const currencySymbol = job.salaryCurrency
    ? formatJobSalaryCurrencyLabel(job.salaryCurrency, job.salaryCurrencySymbol)
    : '';
  const salaryRangeDisplay = formatJobSalaryDisplay({
    currency: job.salaryCurrency,
    currencySymbol: job.salaryCurrencySymbol,
    min: job.minSalary,
    max: job.maxSalary,
    salaryRange: job.salaryRange,
  });

  const screeningQuestionCount = Array.isArray(job.applicationFormQuestions)
    ? job.applicationFormQuestions.filter((q) => String(q || '').trim()).length
    : 0;

  return (
    <div className="space-y-5">
      <DrawerSectionCard
        title="Job Description"
        subtitle={
          openSections.description
            ? 'Full role description and responsibilities'
            : descriptionPlain
              ? `${descriptionPlain.slice(0, 120)}${descriptionPlain.length > 120 ? '…' : ''}`
              : 'Click to view the full description'
        }
        icon={FileText}
        accent="blue"
        collapsible
        open={openSections.description}
        onOpenChange={() => toggleSection('description')}
      >
        {hasHtmlDescription ? (
          <div
            className={`${RICH_JD_HTML_CLASS} min-h-[80px] rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm`}
            dangerouslySetInnerHTML={{ __html: cleanDescriptionHtml }}
          />
        ) : (
          <div className="min-h-[80px] whitespace-pre-wrap rounded-xl border border-slate-200 bg-white px-5 py-4 text-sm leading-relaxed text-slate-700 shadow-sm">
            {descriptionPlain || '—'}
          </div>
        )}
      </DrawerSectionCard>

      <DrawerSectionCard
        title="Job Details"
        subtitle="Title, client, location, and ownership"
        icon={Briefcase}
        accent="blue"
        collapsible
        open={openSections.details}
        onOpenChange={() => toggleSection('details')}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <OverviewField label="Job Title" value={displayValue(job.title)} required />
          <OverviewField label="Status" value={displayValue(job.status)} />
          <OverviewField label="Client" value={displayValue(job.client)} required />
          <OverviewField
            label="Client name on public posts"
            value={job.showClientNamePublicly === false ? 'Hidden from public' : 'Visible to public'}
          />
          <OverviewField label="Nationality" value={displayValue(job.nationality)} />
          <OverviewField label="Priority" value={displayValue(job.priority)} />
          <OverviewField label="Contact Person" value={displayValue(job.hiringManager)} />
          <OverviewField label="No. of Positions" value={displayValue(job.openings)} required />
          <OverviewField label="Country" value={displayValue(job.country)} required />
          <OverviewField label="State" value={displayValue(job.state)} />
          <OverviewField label="City" value={displayValue(job.city)} />
          <OverviewField label="Location (combined)" value={displayValue(job.location)} />
          <OverviewField
            label="Industry Type"
            value={displayValue(formatIndustriesDisplay(job.jobCategory) || job.jobCategory)}
          />
          <OverviewField label="Department" value={displayValue(job.department)} />
          <OverviewField label="Employment Type" value={displayValue(job.employmentType)} />
          <OverviewField label="Work Mode / Location Type" value={workModeLabel} />
          <OverviewField
            label="Target Hire Date"
            value={job.expectedClosureDate ? formatDateDMY(job.expectedClosureDate) : '—'}
            required
          />
          <OverviewField
            label="Posted Date"
            value={job.postedDate ? formatDateDMY(job.postedDate) : '—'}
          />
          <OverviewField
            label="Created Date"
            value={job.createdDate ? formatDateDMY(job.createdDate) : '—'}
          />
          <OverviewField label="Manager" value={displayValue(job.managerName)} />
          <OverviewField label="Recruiter" value={recruiterDisplay} />
          <OverviewField label="Visibility" value={displayValue(job.visibility)} />
          <OverviewField label="JD Document" value={displayValue(job.jdFileName)} />
          <OverviewField label="Video / Media Link" value={displayValue(job.videoMediaLink)} />
          <OverviewField label="Forecast Revenue" value={displayValue(job.forecastRevenue)} />
          <OverviewField label="Hot Job" value={displayValue(job.hot)} />
          <OverviewField label="AI Match Enabled" value={displayValue(job.aiMatch)} />
          <OverviewField label="SLA Risk" value={displayValue(job.slaRisk)} />
        </div>
      </DrawerSectionCard>

      <DrawerSectionCard
        title="Compensation"
        subtitle="Salary range, currency, and benefits"
        icon={Banknote}
        accent="emerald"
        collapsible
        open={openSections.compensation}
        onOpenChange={() => toggleSection('compensation')}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <OverviewField label="Currency" value={displayValue(currencySymbol)} />
          <OverviewField
            label="Minimum Salary"
            value={job.minSalary !== undefined && job.minSalary !== null ? String(job.minSalary) : '—'}
          />
          <OverviewField
            label="Maximum Salary"
            value={job.maxSalary !== undefined && job.maxSalary !== null ? String(job.maxSalary) : '—'}
          />
          <OverviewField label="Pay Type" value={displayValue(job.salaryType)} />
        </div>
        {salaryRangeDisplay ? (
          <OverviewField label="Salary Range (display)" value={displayValue(salaryRangeDisplay)} />
        ) : null}
        <OverviewList label="Benefits" items={job.benefits} />
      </DrawerSectionCard>

      <DrawerSectionCard
        title="Requirements & Experience"
        subtitle="Skills, education, and qualifications"
        icon={GraduationCap}
        accent="amber"
        collapsible
        open={openSections.requirements}
        onOpenChange={() => toggleSection('requirements')}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <OverviewField label="Minimum Years of Experience" value={minExp} />
          <OverviewField label="Maximum Years of Experience" value={maxExp} />
          <OverviewField label="Education" value={displayValue(job.education)} />
        </div>
        {overviewPlain ? (
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Job Summary</p>
            <p className="mt-1 whitespace-pre-wrap text-sm font-medium text-slate-900">{overviewPlain}</p>
          </div>
        ) : null}
        {!isJdOnlyMode ? (
          <>
            <OverviewList label="Key Responsibilities" items={job.keyResponsibilities} />
            <OverviewList label="Preferred Education / Qualifications" items={job.requirements} />
            <OverviewList label="Candidate Requirements" items={job.candidateRequirements} />
          </>
        ) : null}
        <OverviewSkillTags label="Required Skills" skills={requiredSkills} />
        <OverviewSkillTags label="Preferred Skills" skills={preferredSkills} />
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Languages &amp; Proficiency
          </p>
          {job.languages && job.languages.length > 0 ? (
            <ul className="mt-2 space-y-2">
              {job.languages.map((row, index) => (
                <li
                  key={`${row.language}-${index}`}
                  className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-2.5 text-sm text-slate-800"
                >
                  <span className="font-medium">{displayValue(row.language, '')}</span>
                  <span className="text-slate-400">•</span>
                  <span>{displayValue(row.proficiency, '—')}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-slate-400">Not provided</p>
          )}
        </div>
      </DrawerSectionCard>

      {extraSections.length > 0 ? (
        <DrawerSectionCard
          title="Additional JD Sections"
          subtitle="KPIs, deliverables, reporting structure, working conditions, and more"
          icon={FileText}
          accent="blue"
          collapsible
          open={openSections.additional}
          onOpenChange={() => toggleSection('additional')}
        >
          <div className="space-y-4">
            {extraSections.map((sec, idx) => (
              <OverviewList key={`${sec.title}-${idx}`} label={sec.title} items={sec.items} />
            ))}
          </div>
        </DrawerSectionCard>
      ) : null}

      {aboutCompanyText ? (
        <DrawerSectionCard
          title="About the Company"
          subtitle="Company overview shown on the public job page"
          icon={Building2}
          accent="indigo"
          collapsible
          open={openSections.aboutCompany}
          onOpenChange={() => toggleSection('aboutCompany')}
        >
          <p className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3 text-sm leading-relaxed text-slate-700">
            {aboutCompanyText}
          </p>
        </DrawerSectionCard>
      ) : null}

      <DrawerSectionCard
        title="Application Form & Apply Link"
        subtitle="Public apply settings and screening"
        icon={Link2}
        accent="indigo"
        collapsible
        open={openSections.apply}
        onOpenChange={() => toggleSection('apply')}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <OverviewField label="Application Form Enabled" value={displayValue(job.applicationFormEnabled)} />
          <OverviewField
            label="Application Form Logo"
            value={formatApplicationLogoLabel(job.applicationFormLogo)}
          />
          <OverviewField
            label="Screening Questions"
            value={screeningQuestionCount > 0 ? String(screeningQuestionCount) : '—'}
          />
          <OverviewField label="Public Apply URL" value={displayValue(job.applyUrl)} />
        </div>
        {job.applicationFormNote ? (
          <OverviewField label="Note for Candidates" value={displayValue(job.applicationFormNote)} />
        ) : null}
        {Array.isArray(job.preScreenAssessments) && job.preScreenAssessments.length > 0 ? (
          <div className="rounded-xl border border-violet-100 bg-violet-50/50 px-4 py-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-violet-800">
              Pre-screen assessments
            </p>
            <ul className="mt-2 space-y-1.5">
              {job.preScreenAssessments.map((row, index) => (
                <li key={row.id || row.assessmentId || index} className="text-sm text-slate-700">
                  {index + 1}. {row.assessment?.title || 'Assessment'} ({row.assessment?.type || 'MCQ'})
                  {row.required === false ? ' · optional' : ' · required'}
                  {' · before apply'}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <p className="text-xs text-violet-700">
          Candidate scores and review are in the <strong>Assessments</strong> tab.
        </p>
      </DrawerSectionCard>
    </div>
  );
}
