'use client';

import React, { useMemo } from 'react';
import { MapPin } from 'lucide-react';
import {
  htmlSectionTitleVisibleOnPortal,
  isJobFieldPubliclyVisible,
  parseJobPublicFieldVisibility,
  type JobPublicVisibilityField,
} from '../../lib/jobPublicFieldVisibility';

export interface PublicJobOverviewJob {
  title?: string;
  company?: string | null;
  location?: string | null;
  description?: string | null;
  overview?: string | null;
  keyResponsibilities?: string[];
  requirements?: string[];
  candidateRequirements?: string[];
  skills?: string[];
  preferredSkills?: string[];
  experienceRequired?: string | null;
  education?: string | null;
  benefits?: string[];
  employmentType?: string | null;
  workMode?: string | null;
  showClientNamePublicly?: boolean;
  publicFieldVisibility?: Record<string, boolean> | null;
  aboutCompany?: string | null;
  recruiterProfile?: {
    name?: string;
    designation?: string | null;
    avatarUrl?: string | null;
  } | null;
}

function formatEmploymentType(type?: string | null): string {
  const raw = String(type || '').trim();
  if (!raw) return '';
  const map: Record<string, string> = {
    FULL_TIME: 'Full time',
    PART_TIME: 'Part time',
    CONTRACT: 'Contract',
    FREELANCE: 'Freelance',
    INTERNSHIP: 'Internship',
  };
  if (map[raw]) return map[raw];
  return raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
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

function hasRichJdFormatting(html: string): boolean {
  if (!html) return false;
  return (
    /style\s*=\s*["'][^"']*(?:font-family|font-size|background-color|text-align|color|border-left|border-top)/i.test(
      html,
    ) || /<(?:table|blockquote|hr)\b/i.test(html)
  );
}

function stripHtml(value: string): string {
  return String(value || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export type JobDescriptionSection = { title: string; bodyHtml: string };

export function parseHtmlJobSections(html: string): JobDescriptionSection[] {
  const cleaned = sanitizeJobHtml(html).replace(/<hr[^>]*>/gi, '');
  if (!cleaned) return [];

  if (typeof DOMParser === 'undefined') {
    return [{ title: 'Job details', bodyHtml: cleaned }];
  }

  const doc = new DOMParser().parseFromString(`<div id="root">${cleaned}</div>`, 'text/html');
  const root = doc.getElementById('root');
  if (!root) return [{ title: 'Job details', bodyHtml: cleaned }];

  const sections: JobDescriptionSection[] = [];
  let currentTitle = 'Overview';
  let buffer: string[] = [];

  const flush = () => {
    const body = buffer.join('').trim();
    if (body) sections.push({ title: currentTitle, bodyHtml: body });
    buffer = [];
  };

  for (const node of Array.from(root.childNodes)) {
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
      flush();
      const raw = (el.textContent || 'Section').trim() || 'Section';
      const isFirst = sections.length === 0;
      const looksNamedJdSection =
        /responsibilities|qualifications|requirements|overview|benefits|skills|compensation/i.test(
          raw,
        );
      currentTitle = isFirst && !looksNamedJdSection ? 'Overview' : raw;
    } else {
      buffer.push(el.outerHTML);
    }
  }
  flush();

  if (sections.length === 0) {
    return [{ title: 'Job details', bodyHtml: cleaned }];
  }
  return sections;
}

const htmlBodyClass =
  'text-sm text-slate-700 leading-relaxed [&_h1]:text-xl [&_h1]:font-bold [&_h1]:text-slate-900 [&_h1]:mt-3 [&_h1]:mb-2 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-slate-900 [&_h2]:mt-4 [&_h2]:mb-2 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:text-slate-900 [&_h3]:mt-3 [&_h3]:mb-1.5 [&_p]:my-2 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1.5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:text-slate-700 [&_strong]:font-semibold [&_a]:text-sky-600 [&_a]:underline [&_blockquote]:border-l-4 [&_blockquote]:border-sky-500 [&_blockquote]:bg-sky-50 [&_blockquote]:px-4 [&_blockquote]:py-2.5 [&_blockquote]:my-3 [&_blockquote]:rounded-r-lg [&_hr]:border-0 [&_hr]:border-t [&_hr]:border-slate-200 [&_hr]:my-4 [&_table]:w-full [&_table]:border-collapse [&_table]:my-3 [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-50 [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:font-semibold [&_td]:border [&_td]:border-slate-300 [&_td]:px-3 [&_td]:py-2';

function SectionCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-100 bg-slate-50/50">
      <div className="border-b border-slate-100 bg-white px-4 py-2.5">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">{title}</h2>
      </div>
      <div className="px-4 py-3">{children}</div>
    </section>
  );
}

function BulletList({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700">
      {items.map((item, i) => (
        <li key={`${item}-${i}`}>{item}</li>
      ))}
    </ul>
  );
}

export function PublicJobOverviewPanel({ job }: { job: PublicJobOverviewJob }) {
  const visibility = parseJobPublicFieldVisibility(job.publicFieldVisibility);
  const show = (field: JobPublicVisibilityField) =>
    isJobFieldPubliclyVisible(visibility, field, job.showClientNamePublicly);

  const htmlSource = show('jobDescription') ? (job.description || job.overview || '').trim() : '';
  const hasHtml = /<[^>]+>/.test(htmlSource);
  const rawVisibility = job.publicFieldVisibility as (Record<string, boolean> & { useRawJdHtml?: boolean }) | null | undefined;
  const isJdOnlyMode = rawVisibility?.useRawJdHtml === true;
  const sanitizedFullHtml = useMemo(
    () => (hasHtml ? sanitizeJobHtml(htmlSource) : ''),
    [hasHtml, htmlSource],
  );
  const renderExactRichJd = hasHtml && (isJdOnlyMode || hasRichJdFormatting(sanitizedFullHtml));

  const htmlSections = useMemo(
    () => (hasHtml && !renderExactRichJd ? parseHtmlJobSections(htmlSource) : []),
    [hasHtml, renderExactRichJd, htmlSource]
  );

  // If posted from Job Description only, render the exact formatted HTML created in the editor.
  if (isJdOnlyMode && show('jobDescription') && htmlSource) {
    return (
      <div className="space-y-4">
        <section className="rounded-xl border border-slate-100 bg-white px-5 py-4 shadow-sm">
          {hasHtml ? (
            <div
              className={htmlBodyClass}
              dangerouslySetInnerHTML={{ __html: sanitizedFullHtml }}
            />
          ) : (
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{htmlSource}</p>
          )}
        </section>
      </div>
    );
  }

  const employmentLabel = show('employmentType') ? formatEmploymentType(job.employmentType) : '';
  const skills = show('skills')
    ? [...(job.skills || []), ...(job.preferredSkills || [])].filter(Boolean)
    : [];
  const hasStructuredLists =
    (show('keyResponsibilities') && (job.keyResponsibilities?.length ?? 0) > 0) ||
    (show('qualifications') && (job.requirements?.length ?? 0) > 0) ||
    (show('candidateRequirements') && (job.candidateRequirements?.length ?? 0) > 0) ||
    (show('jobDescription') && (job.benefits?.length ?? 0) > 0);

  // Prefer live structured CRM fields when present unless rich formatted JD HTML should render verbatim.
  const useStructuredBody = hasStructuredLists && !renderExactRichJd;

  return (
    <div className="space-y-4">
      {show('location') && job.location ? (
        <p className="flex items-center gap-2 text-sm text-slate-600">
          <MapPin size={16} className="shrink-0 text-slate-400" />
          {job.location}
        </p>
      ) : null}

      {((show('employmentType') && employmentLabel) || job.workMode) && (
        <div className="flex flex-wrap gap-2">
          {show('employmentType') && employmentLabel ? (
            <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-800 border border-indigo-100">
              {employmentLabel}
            </span>
          ) : null}
          {job.workMode ? (
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
              {job.workMode}
            </span>
          ) : null}
        </div>
      )}

      {renderExactRichJd ? (
        <section className="rounded-xl border border-slate-100 bg-white px-5 py-4">
          <div
            className={htmlBodyClass}
            dangerouslySetInnerHTML={{ __html: sanitizedFullHtml }}
          />
        </section>
      ) : null}

      {!useStructuredBody && !renderExactRichJd && hasHtml && htmlSections.length > 0
        ? htmlSections
            .filter((section) => htmlSectionTitleVisibleOnPortal(section.title, show))
            .map((section, index) => (
              <SectionCard key={`${section.title}-${index}`} title={section.title}>
                <div
                  className={htmlBodyClass}
                  dangerouslySetInnerHTML={{ __html: section.bodyHtml }}
                />
              </SectionCard>
            ))
        : null}

      {useStructuredBody && show('jobDescription') && (job.overview || (!hasHtml && job.description)) ? (
        <SectionCard title="Overview">
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
            {stripHtml(job.overview || job.description || '')}
          </p>
        </SectionCard>
      ) : null}

      {!useStructuredBody && !hasHtml && show('jobDescription') && (job.overview || job.description) ? (
        <SectionCard title="Overview">
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
            {stripHtml(job.overview || job.description || '')}
          </p>
        </SectionCard>
      ) : null}

      {useStructuredBody && show('keyResponsibilities') && (job.keyResponsibilities?.length ?? 0) > 0 ? (
        <SectionCard title="Key responsibilities">
          <BulletList items={job.keyResponsibilities!} />
        </SectionCard>
      ) : null}

      {useStructuredBody && show('qualifications') && (job.requirements?.length ?? 0) > 0 ? (
        <SectionCard title="Preferred education / qualifications">
          <BulletList items={job.requirements!} />
        </SectionCard>
      ) : null}

      {useStructuredBody && show('candidateRequirements') && (job.candidateRequirements?.length ?? 0) > 0 ? (
        <SectionCard title="Candidate requirements">
          <BulletList items={job.candidateRequirements!} />
        </SectionCard>
      ) : null}

      {skills.length > 0 ? (
        <SectionCard title="Skills">
          <div className="flex flex-wrap gap-2">
            {skills.map((skill) => (
              <span
                key={skill}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
              >
                {skill}
              </span>
            ))}
          </div>
        </SectionCard>
      ) : null}

      {show('experience') && job.experienceRequired ? (
        <SectionCard title="Experience">
          <p className="text-sm text-slate-700">
            {String(job.experienceRequired).includes('-')
              ? `${job.experienceRequired} years`
              : job.experienceRequired}
          </p>
        </SectionCard>
      ) : null}

      {show('aboutCompany') && String(job.aboutCompany || '').trim() ? (
        <SectionCard title="About the company">
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
            {String(job.aboutCompany).trim()}
          </p>
        </SectionCard>
      ) : null}

      {show('recruiterProfile') && job.recruiterProfile?.name ? (
        <SectionCard title="Recruiter">
          <div className="flex items-center gap-3">
            {job.recruiterProfile.avatarUrl ? (
              <img
                src={job.recruiterProfile.avatarUrl}
                alt={job.recruiterProfile.name}
                className="h-11 w-11 rounded-full object-cover ring-1 ring-slate-200"
              />
            ) : (
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-sky-100 text-sm font-semibold text-sky-700">
                {job.recruiterProfile.name.slice(0, 1).toUpperCase()}
              </span>
            )}
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">{job.recruiterProfile.name}</p>
              <p className="mt-0.5 text-xs text-slate-500">
                {job.recruiterProfile.designation || 'Hiring recruiter'}
              </p>
            </div>
          </div>
        </SectionCard>
      ) : null}

      {show('qualifications') && job.education ? (
        <SectionCard title="Education">
          <p className="text-sm text-slate-700">{job.education}</p>
        </SectionCard>
      ) : null}

      {hasStructuredLists && show('jobDescription') && (job.benefits?.length ?? 0) > 0 ? (
        <SectionCard title="Benefits">
          <BulletList items={job.benefits!} />
        </SectionCard>
      ) : null}
    </div>
  );
}
