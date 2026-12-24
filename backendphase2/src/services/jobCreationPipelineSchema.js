/** Job creation pipeline — field schema, regex fallback, merge helpers (mirrors Add Job drawer). */

export const JOB_CREATION_PIPELINE_NAME = 'jobcreation pipeline';

export const JOB_CREATION_PIPELINE_SECTIONS = [
  'Job identity (title, openings, priority, company)',
  'Location (country, state, city, workplace type)',
  'Employment (type, industry, target hire date, nationality)',
  'Compensation (salary range, currency, benefits text)',
  'Experience & skills',
  'Description (HTML, summary, responsibilities, requirements)',
];

export const jobCreationJsonSchema = {
  name: 'job_creation_payload',
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      nationality: { type: 'string' },
      jobTitle: { type: 'string' },
      priority: { type: 'string' },
      companyName: { type: 'string' },
      numberOfOpenings: { type: 'string' },
      country: { type: 'string' },
      state: { type: 'string' },
      city: { type: 'string' },
      industryType: { type: 'string' },
      employmentType: { type: 'string' },
      targetHireDate: { type: 'string' },
      minExperience: { type: 'integer' },
      maxExperience: { type: 'integer' },
      payRangeMin: { type: 'string' },
      payRangeMax: { type: 'string' },
      salaryCurrency: { type: 'string' },
      salaryInput: { type: 'string' },
      jobLocation: { type: 'string' },
      jobLocationType: { type: 'string' },
      jobType: { type: 'string' },
      languages: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            language: { type: 'string' },
            proficiency: { type: 'string' },
          },
          required: ['language', 'proficiency'],
        },
      },
      skills: { type: 'array', items: { type: 'string' } },
      jobDescriptionHtml: { type: 'string' },
      jobSummary: { type: 'string' },
      keyResponsibilitiesText: { type: 'string' },
      qualificationsExperienceText: { type: 'string' },
      candidateRequirementsText: { type: 'string' },
      compensationBenefitsText: { type: 'string' },
      educationalQualification: { type: 'string' },
      educationalSpecialization: { type: 'string' },
    },
    required: [
      'nationality',
      'jobTitle',
      'priority',
      'companyName',
      'numberOfOpenings',
      'country',
      'state',
      'city',
      'industryType',
      'employmentType',
      'targetHireDate',
      'minExperience',
      'maxExperience',
      'payRangeMin',
      'payRangeMax',
      'salaryCurrency',
      'salaryInput',
      'jobLocation',
      'jobLocationType',
      'jobType',
      'languages',
      'skills',
      'jobDescriptionHtml',
      'jobSummary',
      'keyResponsibilitiesText',
      'qualificationsExperienceText',
      'candidateRequirementsText',
      'compensationBenefitsText',
      'educationalQualification',
      'educationalSpecialization',
    ],
  },
  strict: true,
};

const INLINE_JD_FIELD_LABELS = [
  'Job Title',
  'Role Title',
  'Position Title',
  'Organization Name',
  'Company Name',
  'Client Name',
  'Client',
  'Department',
  'Number of Positions',
  'No of Positions',
  'Number of Openings',
  'Openings',
  'Priority',
  'Job Location',
  'Work Location',
  'Location',
  'Employment Type',
  'Job Type',
  'Target Hire Date',
  'Hire Date',
  'Nationality',
  'Minimum Experience',
  'Maximum Experience',
  'Work Experience',
  'Experience',
  'Salary Range',
  'Expected Salary',
  'Pay Range',
  'Salary',
  'Compensation',
  'Industry Type',
  'Industry',
  'Contact Person',
  'Reports To',
  'Team Supervision',
];

const INLINE_JD_SECTION_HEADERS = [
  'Role Details',
  'Job Overview',
  'Job Summary',
  'Key Responsibilities',
  'Responsibilities',
  'Educational Qualifications',
  'Preferred Education / Qualifications',
  'Qualifications and Experience',
  'Qualifications',
  'Work Experience',
  'Candidate Requirements',
  'Language Requirements',
  'Languages',
  'Required Skills',
  'Preferred Skills',
  'Key Skills',
  'Key Performance Indicators \\(KPIs\\)',
  'Key Performance Indicators',
  'Job-Specific Deliverables',
  'Reporting Structure',
  'Decision-Making Authority',
  'Compensation and Benefits',
  'Compensation & Benefits',
  'Benefits',
  'Working Conditions',
  'Key Professional Competencies',
  'Selection Process',
  'About the Company',
  'About Company',
  'Overall Job Objective',
  'End of Job Description',
];

const REJECTED_SINGLE_WORD_TITLES = new Set([
  'dynamic',
  'experienced',
  'motivated',
  'passionate',
  'talented',
  'proactive',
  'dedicated',
  'energetic',
  'driven',
  'skilled',
  'qualified',
  'strong',
  'versatile',
  'ambitious',
  'creative',
  'detail-oriented',
  'target-oriented',
  'result-oriented',
  'results-oriented',
  'self-motivated',
]);

function decodeBasicEntities(value) {
  let out = String(value || '');
  for (let i = 0; i < 2; i += 1) {
    out = out
      .replace(/&amp;/gi, '&')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&#x27;/gi, "'");
  }
  return out;
}

/**
 * Re-insert line breaks into single-line/collapsed pasted JDs so labeled fields
 * and section headers can be reliably extracted even when AI providers fail.
 */
export function normalizeStructuredJdText(rawText) {
  let text = decodeBasicEntities(rawText).replace(/\r\n/g, '\n').replace(/\u00a0/g, ' ');
  if (!text.trim()) return '';

  // Sort longest-first so shorter headers/labels never split longer ones
  // (e.g. "Qualifications" must not split "Educational Qualifications",
  //  and "Experience" must not split "Maximum Experience").
  const sortedFields = [...INLINE_JD_FIELD_LABELS].sort((a, b) => b.length - a.length);
  const fieldAlt = sortedFields.map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  text = text.replace(new RegExp(`(?<!^)(?<!\\n)\\s+(?=(?:${fieldAlt})\\s*:)`, 'gi'), '\n');

  // Put newlines around known section headers when collapsed into a single line.
  const sortedHeaders = [...INLINE_JD_SECTION_HEADERS].sort((a, b) => b.length - a.length);
  const headerAlt = sortedHeaders.join('|');
  text = text.replace(
    new RegExp(`(?<!^)(?<!\\n)\\s+(?=(?:${headerAlt})(?=\\s|$))`, 'gi'),
    '\n',
  );
  // Undo accidental split inside compound headings like "Educational\nQualifications".
  text = text.replace(/\b(Educational|Preferred\s+Education\s*\/|Key|Candidate|Language|Required|Preferred|Work|Minimum|Maximum)\s*\n\s*(Qualifications|Responsibilities|Requirements|Skills|Experience)\b/gi, '$1 $2');
  text = text.replace(new RegExp(`^(${headerAlt})\\s+(?=[^\\n:])`, 'gim'), '$1\n');

  // Break header line like "JOB DESCRIPTION – SALES MANAGER" away from "Role Details".
  text = text.replace(/\n{3,}/g, '\n\n').trim();
  return text;
}

function isKnownSectionHeadingLine(line) {
  const t = String(line || '').trim().replace(/[:：\s]+$/, '');
  if (!t) return false;
  if (/^end of job description$/i.test(t)) return true;
  return INLINE_JD_SECTION_HEADERS.some((h) => new RegExp(`^${h}$`, 'i').test(t));
}

function extractSectionTextByHeaders(normalizedText, headerPatterns) {
  const lines = String(normalizedText || '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim().replace(/[:：\s]+$/, '');
    if (!trimmed) continue;
    const matched = headerPatterns.some((p) => p.test(trimmed));
    if (!matched) continue;
    const body = [];
    for (let j = i + 1; j < lines.length; j += 1) {
      const next = lines[j].trim();
      if (!next) continue;
      if (isKnownSectionHeadingLine(next)) break;
      if (/^(?:job\s+title|organization\s+name|client|department|number\s+of\s+positions|location|employment\s+type|target\s+hire\s+date|salary\s+range|industry\s+type)\s*:/i.test(next)) {
        break;
      }
      body.push(next.replace(/^[-•*]\s*/, '').trim());
    }
    const result = body.filter(Boolean).join('\n').trim();
    if (result) return result;
  }
  return '';
}

function parseLanguagesFromBlock(rawBlock) {
  const raw = String(rawBlock || '').trim();
  if (!raw) return [];
  const items = raw
    .split(/\n|\.(?=\s+[A-Z]|\s*$)|;/)
    .map((s) => s.trim())
    .filter(Boolean);
  const out = [];
  for (const item of items) {
    const m = item.match(/^([A-Za-z][A-Za-z\s]{1,24}?)\s*[–—\-:]\s*(.+)$/);
    if (m?.[1] && m?.[2]) {
      out.push({
        language: m[1].trim(),
        proficiency: m[2].trim().replace(/\.$/, ''),
      });
    }
  }
  return out;
}

function parseTargetHireDateToIso(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const iso = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return iso[0];
  const dmy = s.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12 && year >= 2000) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return '';
}

function extractLabeledValue(text, labels) {
  const sortedLabels = [...labels].sort((a, b) => b.length - a.length);
  const lines = String(text || '').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    for (const label of sortedLabels) {
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(`^\\s*${escaped}\\s*[:\\-–—]\\s*(.+)$`, 'i');
      const match = trimmed.match(pattern);
      if (match?.[1]) return match[1].trim();
    }
  }
  return '';
}

/**
 * Keep Add Job titles short and scannable in the Jobs table.
 * Drops method/specialty parentheses, location/salary tails, and long JD blurbs.
 *
 * Examples:
 *   "Assistant Project Manager – Bridge Construction (Balanced Cantilever Method)"
 *   → "Assistant Project Manager – Bridge Construction"
 *   "We are looking for a Senior React Developer with 5+ years based in Mumbai"
 *   → "Senior React Developer"
 */
export function normalizeExtractedJobTitle(raw, { maxLength = 56, maxWords = 8 } = {}) {
  let title = String(raw || '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!title) return '';

  title = title
    .replace(
      /^(?:job\s*title|role|position|designation|opening\s+for|vacancy\s+for)\s*[:\-–—]\s*/i,
      '',
    )
    .trim();

  // "We are looking for a Senior Developer…" → "Senior Developer…"
  const lookingMatch = title.match(
    /^(?:we\s+are\s+)?(?:currently\s+)?(?:looking\s+for|seeking|hiring|recruiting)\s+(?:an?\s+|the\s+)?(.+)$/i,
  );
  if (lookingMatch?.[1]) {
    title = lookingMatch[1].trim();
  }

  title = title
    .replace(
      /^(?:please\s+)?(?:create|creat|generate|write|make)\s+(?:me\s+)?(?:a\s+|an\s+)?(?:job(?:\s+description|\s+jd)?\s+)?(?:for|of)\s+(?:an?\s+|the\s+)?/i,
      '',
    )
    .trim();

  // Cut marketing / requirement tails that often get glued onto titles.
  title = title
    .replace(/\s*[|•·]\s*.*$/u, '')
    .replace(
      /\s+[-–—]\s*(?:we\s+are|looking|seeking|hiring|join|based|remote|hybrid|onsite|on-site|immediate).*$/i,
      '',
    )
    .replace(/\s+(?:with|having)\s+\d+\+?\s*(?:-\s*\d+\+?\s*)?(?:years?|yrs?).*$/i, '')
    .replace(/\s+(?:with)\s+(?:\d+\+?\s*)?(?:years?|yrs?)\s+of\b.*$/i, '')
    .replace(/,?\s*\d+\+?\s*(?:to\s+\d+\+?\s*)?(?:years?|yrs?)(?:\s+of\s+experience)?.*$/i, '')
    .replace(/,?\s*(?:remote|hybrid|on[-\s]?site|wfh)(?:,.*)?$/i, '')
    .replace(
      /\s+\bin\s+(?:Mumbai|Delhi|Bengaluru|Bangalore|Hyderabad|Chennai|Pune|Kolkata|Gurgaon|Gurugram|Noida|Ahmedabad|Jaipur|India|USA|UK|UAE)(?:\s*,.*)?$/i,
      '',
    )
    .replace(/\s+(?:based\s+in|located\s+in|work\s+from|working\s+from)\b.*$/i, '')
    .replace(/\s+(?:for\s+our|to\s+join|who\s+(?:can|will|have)|responsible\s+for)\b.*$/i, '')
    .replace(/\s+(?:salary|ctc|lpa|compensation|package|₹|\$|usd|inr)\b.*$/i, '')
    .replace(/\s+(?:full[-\s]?time|part[-\s]?time|contract|internship)\s*$/i, '')
    .trim();

  // Strip trailing parenthetical notes (construction method, shift, band, etc.).
  let prev = '';
  while (title !== prev) {
    prev = title;
    title = title.replace(/\s*[([（][^)\]]{2,160}[)\]][）]?\s*$/g, '').trim();
  }

  // Drop trailing " - Remote/Hybrid/Onsite/Full Time" noise from title.
  title = title
    .replace(
      /\s*[–—|-]\s*(?:remote|hybrid|on[-\s]?site|onsite|wfh|full[-\s]?time|part[-\s]?time|contract|internship)\s*$/i,
      '',
    )
    .replace(/\s+(?:full[-\s]?time|part[-\s]?time|contract|internship)\s*$/i, '')
    .trim();

  // Drop trailing place names after an em dash (e.g. "React Developer – Mumbai").
  title = title
    .replace(
      /\s*[–—|-]\s*((?:Mumbai|Delhi|Bengaluru|Bangalore|Hyderabad|Chennai|Pune|Kolkata|Gurgaon|Gurugram|Noida|India|USA|UK|UAE|Remote)(?:\s*,\s*[A-Za-z]+)*)\s*$/i,
      '',
    )
    .trim();

  // Prefer Role – Domain (at most two segments).
  const dashParts = title.split(/\s*[–—]\s*/).map((part) => part.trim()).filter(Boolean);
  if (dashParts.length > 2) {
    title = `${dashParts[0]} – ${dashParts[1]}`;
  }

  // Place may remain as the second segment — drop known cities there.
  if (/^(?:Mumbai|Delhi|Bengaluru|Bangalore|Hyderabad|Chennai|Pune|Kolkata|Gurgaon|Gurugram|Noida|India|USA|UK|UAE|Remote)$/i.test(dashParts[1] || '')) {
    title = dashParts[0];
  }

  let words = title.split(/\s+/).filter(Boolean);
  // Drop leftover filler words that make titles look like sentences.
  if (words.length > maxWords || /\b(looking|seeking|hiring|responsible|experience)\b/i.test(title)) {
    words = words.filter(
      (w) => !/^(?:an?|the|for|our|your|with|and|or|to|of|in|at|on)$/i.test(w),
    );
  }
  if (words.length > maxWords) {
    title = words.slice(0, maxWords).join(' ');
  } else {
    title = words.join(' ');
  }

  if (title.length > maxLength) {
    const parts = title.split(/\s*[–—]\s*/).map((part) => part.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const rolePlusDomain = `${parts[0]} – ${parts[1]}`;
      if (rolePlusDomain.length <= maxLength) {
        title = rolePlusDomain;
      } else if (parts[0].length <= maxLength) {
        title = parts[0];
      } else {
        title = parts[0].slice(0, maxLength).replace(/\s+\S*$/, '').trim();
      }
    } else {
      title = title.slice(0, maxLength).replace(/\s+\S*$/, '').trim();
    }
  }

  return title.replace(/\s*[–—|,;:.\-]+\s*$/g, '').trim();
}

/** Prefer short document headings when labeled Role/Title is missing or too noisy. */
function inferTitleFromDocumentHead(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 15);

  for (const line of lines) {
    if (line.length < 3 || line.length > 90) continue;
    if (
      /^(?:about|overview|summary|responsibilities|requirements?|qualification|skills?|benefits?|company|location|experience|salary|compensation|description|job\s+description|who\s+we|what\s+you|equal\s+opportunity)\b/i.test(
        line,
      )
    ) {
      continue;
    }
    if (/^https?:\/\//i.test(line) || /^www\./i.test(line)) continue;
    if (/[:：]\s*$/.test(line)) continue;
    if (/^\d+[.)]\s/.test(line) || /^[-•*]\s/.test(line)) continue;
    if (/[.!?]{1}\s+[A-Z]/.test(line)) continue; // multi-sentence

    const words = line.split(/\s+/).filter(Boolean);
    if (words.length > 12) continue;
    if (/\b(we\s+are|looking\s+for|seeking|you\s+will|must\s+have)\b/i.test(line) && words.length > 8) {
      continue;
    }

    const cleaned = normalizeExtractedJobTitle(line);
    if (cleaned && cleaned.length >= 3 && cleaned.split(/\s+/).length <= 8) {
      return cleaned;
    }
  }
  return '';
}

/** Language / requirement sentences that must never be stored as city/location. */
export function isImplausibleJobLocation(value) {
  const raw = String(value || '').trim();
  if (!raw) return true;
  const v = raw.toLowerCase();
  if (v.length > 80) return true;
  if (
    /\b(french|english|arabic|hindi|spanish|german|mandarin|language|fluency|fluent|spoken|written)\b/.test(
      v,
    )
  ) {
    return true;
  }
  if (/\b(strongly\s+preferr|preferred|must\s+have|required|experience|years?\s+of)\b/.test(v)) {
    return true;
  }
  if (/\b(bachelor|master|degree|qualification|salary|ctc|lpa)\b/.test(v)) return true;
  // Real places are usually short proper nouns / comma lists — reject full sentences.
  if (/\bis\s+\w+/.test(v) || /[.!?]$/.test(raw)) return true;
  return false;
}

function sanitizeLocationField(value) {
  const raw = String(value || '').trim();
  if (!raw || isImplausibleJobLocation(raw)) return '';
  return raw;
}

/** Multi-line section after a label (e.g. Responsibilities: + bullet lines). */
function extractLabeledSectionBlock(text, labels) {
  const sortedLabels = [...labels].sort((a, b) => b.length - a.length);
  const lines = String(text || '').split(/\r?\n/);
  const isNewLabelLine = (line) => {
    const t = line.trim();
    if (!t) return false;
    if (/^[-•*]\s/.test(t)) return false;
    return /^[A-Za-z][A-Za-z0-9\s/&]{1,40}\s*[:\\-–—]\s*.+$/.test(t);
  };

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    for (const label of sortedLabels) {
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(`^\\s*${escaped}\\s*[:\\-–—]\\s*(.*)$`, 'i');
      const match = trimmed.match(pattern);
      if (!match) continue;
      const block = [];
      const inline = String(match[1] || '').trim();
      if (inline) block.push(inline);
      for (let j = i + 1; j < lines.length; j += 1) {
        const next = lines[j].trim();
        if (!next) continue;
        if (isNewLabelLine(next)) break;
        block.push(next.replace(/^[-•*]\s*/, '').trim());
      }
      return block.filter(Boolean).join('\n');
    }
  }
  return '';
}

function defaultTargetHireDateIso() {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  return d.toISOString().slice(0, 10);
}

function parseSalaryFields(salaryInput, contextText = '') {
  const raw = String(salaryInput || '').trim();
  const blob = `${raw} ${String(contextText || '')}`.trim();
  if (!raw && !blob) return { payRangeMin: '', payRangeMax: '', salaryCurrency: '', salaryInput: '' };

  const inferCurrency = () => {
    if (/\bINR\b/i.test(blob) || /\bIndia\b/i.test(blob) || /₹/.test(blob) || /\bRs\.?\b/i.test(blob) || /\bLPA\b/i.test(blob)) {
      return 'INR';
    }
    if (/\bUSD\b/i.test(blob) || /\$/.test(blob)) return 'USD';
    return '';
  };

  const inrSymbolRange = raw.match(/(?:₹|Rs\.?|INR)\s*(\d[\d,]*)\s*(?:to|-|–|—)\s*(?:₹|Rs\.?|INR)?\s*(\d[\d,]*)/i);
  if (inrSymbolRange) {
    const min = inrSymbolRange[1].replace(/,/g, '');
    const max = inrSymbolRange[2].replace(/,/g, '');
    if (Number(min) >= 1000 && Number(max) >= Number(min)) {
      return {
        payRangeMin: min,
        payRangeMax: max,
        salaryCurrency: 'INR',
        salaryInput: raw,
      };
    }
  }

  const kRange = blob.match(/(\d+(?:\.\d+)?)\s*k\s*(?:to|-|–)\s*(\d+(?:\.\d+)?)\s*k/i);
  if (kRange) {
    const min = String(Math.round(Number(kRange[1]) * 1000));
    const max = String(Math.round(Number(kRange[2]) * 1000));
    const display = `${kRange[1]}k to ${kRange[2]}k`;
    const currency = inferCurrency() || (/\bIndia\b/i.test(blob) ? 'INR' : '');
    return {
      payRangeMin: min,
      payRangeMax: max,
      salaryCurrency: currency || 'INR',
      salaryInput: raw || display,
    };
  }

  const lpa = raw.match(/(\d+(?:\.\d+)?)\s*[-–—]\s*(\d+(?:\.\d+)?)\s*LPA/i);
  if (lpa) {
    return {
      payRangeMin: lpa[1],
      payRangeMax: lpa[2],
      salaryCurrency: 'INR',
      salaryInput: raw,
    };
  }
  const usd = raw.match(/\$\s*(\d[\d,]*)\s*[-–—]\s*\$?\s*(\d[\d,]*)/);
  if (usd) {
    return {
      payRangeMin: usd[1].replace(/,/g, ''),
      payRangeMax: usd[2].replace(/,/g, ''),
      salaryCurrency: 'USD',
      salaryInput: raw,
    };
  }
  const plainLargeRange = raw.match(/(\d[\d,]{3,})\s*(?:to|-|–|—)\s*(\d[\d,]{3,})/i);
  if (plainLargeRange) {
    return {
      payRangeMin: plainLargeRange[1].replace(/,/g, ''),
      payRangeMax: plainLargeRange[2].replace(/,/g, ''),
      salaryCurrency: inferCurrency() || 'INR',
      salaryInput: raw,
    };
  }
  return { payRangeMin: '', payRangeMax: '', salaryCurrency: '', salaryInput: raw };
}

/** Known Indian cities — used to lock location from recruiter prompts (never guess Bengaluru if user said Mumbai). */
const INDIAN_CITY_LOOKUP = [
  { keys: ['mumbai', 'bombay'], city: 'Mumbai', state: 'Maharashtra', country: 'India' },
  { keys: ['bengaluru', 'bangalore'], city: 'Bengaluru', state: 'Karnataka', country: 'India' },
  { keys: ['delhi', 'new delhi'], city: 'Delhi', state: 'Delhi', country: 'India' },
  { keys: ['pune'], city: 'Pune', state: 'Maharashtra', country: 'India' },
  { keys: ['hyderabad'], city: 'Hyderabad', state: 'Telangana', country: 'India' },
  { keys: ['chennai', 'madras'], city: 'Chennai', state: 'Tamil Nadu', country: 'India' },
  { keys: ['kolkata', 'calcutta'], city: 'Kolkata', state: 'West Bengal', country: 'India' },
  { keys: ['ahmedabad'], city: 'Ahmedabad', state: 'Gujarat', country: 'India' },
  { keys: ['noida'], city: 'Noida', state: 'Uttar Pradesh', country: 'India' },
  { keys: ['gurgaon', 'gurugram'], city: 'Gurugram', state: 'Haryana', country: 'India' },
  { keys: ['panvel'], city: 'Panvel', state: 'Maharashtra', country: 'India' },
  { keys: ['kharghar'], city: 'Kharghar', state: 'Maharashtra', country: 'India' },
];

function detectKnownCityInText(text) {
  const lower = String(text || '').toLowerCase();
  if (!lower) return null;
  for (const row of INDIAN_CITY_LOOKUP) {
    for (const key of row.keys) {
      const pattern = new RegExp(`\\b${key.replace(/\s+/g, '\\s+')}\\b`, 'i');
      if (pattern.test(lower)) {
        return {
          city: row.city,
          state: row.state,
          country: row.country,
          jobLocation: [row.city, row.state, row.country].filter(Boolean).join(', '),
        };
      }
    }
  }
  return null;
}

function normalizeEmploymentTypeFromText(text) {
  const lower = String(text || '').toLowerCase();
  if (/\bpart[\s-]?time\b/i.test(lower)) return 'Part Time';
  if (/\bcontract\b/i.test(lower)) return 'Contract';
  if (/\binternship\b/i.test(lower)) return 'Internship';
  if (/\bfreelance\b/i.test(lower)) return 'Freelance';
  if (/\bfull[\s-]?time\b/i.test(lower)) return 'Full Time';
  return '';
}

function inferIndustryFromJobTitle(jobTitle) {
  const title = String(jobTitle || '').toLowerCase();
  if (!title) return '';
  if (
    /developer|engineer|frontend|backend|full[\s-]?stack|devops|software|data\s+scientist|qa|tester|designer|ui|ux|it\b/.test(
      title,
    )
  ) {
    return 'Information Technology';
  }
  if (/finance|analyst|accountant/.test(title)) return 'Finance';
  if (/marketing|sales/.test(title)) return 'Marketing';
  return '';
}

/**
 * Hard constraints parsed from the recruiter's original prompt.
 * These override AI guesses for location, salary, nationality, and employment type.
 */
export function extractPromptConstraints(promptText) {
  const text = String(promptText || '').trim();
  if (!text) return {};

  const fallback = extractJobRegexFallback(text);
  const knownCity = detectKnownCityInText(text);
  const salaryRaw = inferSalaryFromNaturalText(text) || fallback.salaryInput;
  const salaryFields = parseSalaryFields(salaryRaw, text);
  const employmentType = normalizeEmploymentTypeFromText(text) || fallback.employmentType || 'Full Time';

  const constraints = {};

  if (fallback.jobTitle) constraints.jobTitle = fallback.jobTitle;

  const cityRow = knownCity || (fallback.city ? {
    city: fallback.city,
    state: fallback.state,
    country: fallback.country || (/\bIndia\b/i.test(text) ? 'India' : ''),
    jobLocation: fallback.jobLocation,
  } : null);

  if (cityRow?.city) {
    constraints.city = cityRow.city;
    constraints.state = cityRow.state || '';
    constraints.country = cityRow.country || '';
    constraints.jobLocation = cityRow.jobLocation || [cityRow.city, cityRow.state, cityRow.country].filter(Boolean).join(', ');
  } else if (/\b(?:only\s+for\s+)?India\b/i.test(text)) {
    constraints.country = 'India';
  }

  if (/\b(?:only\s+for\s+)?India\b/i.test(text) || constraints.country === 'India') {
    constraints.nationality = 'Indian';
    constraints.country = 'India';
    if (!constraints.salaryCurrency && salaryFields.payRangeMin) {
      salaryFields.salaryCurrency = 'INR';
    }
  }

  if (salaryFields.payRangeMin) {
    constraints.payRangeMin = salaryFields.payRangeMin;
    constraints.payRangeMax = salaryFields.payRangeMax || '';
    constraints.salaryCurrency = salaryFields.salaryCurrency || (constraints.country === 'India' ? 'INR' : '');
    constraints.salaryInput = salaryFields.salaryInput || salaryRaw;
  }

  if (fallback.nationality) constraints.nationality = fallback.nationality;
  if (employmentType) constraints.employmentType = employmentType;

  if (fallback.minExperience || fallback.maxExperience) {
    constraints.minExperience = fallback.minExperience;
    constraints.maxExperience = fallback.maxExperience;
  }

  const industry = fallback.industryType || inferIndustryFromJobTitle(constraints.jobTitle || fallback.jobTitle);
  if (industry) constraints.industryType = industry;

  return constraints;
}

/** Apply explicit prompt constraints on top of AI+regex merge (wins over AI hallucinations). */
export function applyPromptConstraintsToMerged(merged, promptText) {
  const text = String(promptText || '').trim();
  if (!text) return merged;

  const c = extractPromptConstraints(text);
  const next = { ...merged };

  if (c.jobTitle && (!next.jobTitle || REJECTED_SINGLE_WORD_TITLES.has(String(next.jobTitle).toLowerCase()))) {
    next.jobTitle = normalizeExtractedJobTitle(c.jobTitle);
  } else if (
    c.jobTitle &&
    !REJECTED_SINGLE_WORD_TITLES.has(String(c.jobTitle).toLowerCase()) &&
    extractLabeledValue(normalizeStructuredJdText(text), ['job title', 'role title', 'position title'])
  ) {
    next.jobTitle = normalizeExtractedJobTitle(c.jobTitle);
  }
  if (c.city && !isImplausibleJobLocation(c.city)) {
    next.city = c.city;
    next.state = sanitizeLocationField(c.state || next.state);
    next.country = c.country || next.country;
    next.jobLocation = sanitizeLocationField(c.jobLocation || next.jobLocation);
  } else if (c.country) {
    next.country = c.country;
  }
  if (c.nationality) next.nationality = c.nationality;
  if (c.payRangeMin) {
    next.payRangeMin = c.payRangeMin;
    next.payRangeMax = c.payRangeMax || next.payRangeMax;
    next.salaryCurrency = c.salaryCurrency || (c.country === 'India' ? 'INR' : next.salaryCurrency);
    next.salaryInput = c.salaryInput || next.salaryInput;
  }
  if (c.employmentType) {
    next.employmentType = c.employmentType;
    next.jobType = c.employmentType;
  } else if (!/\bpart[\s-]?time\b/i.test(text) && next.employmentType === 'Part Time') {
    next.employmentType = 'Full Time';
    next.jobType = 'Full Time';
  }
  if (c.minExperience != null && Number.isFinite(Number(c.minExperience))) {
    next.minExperience = Number(c.minExperience);
  }
  if (c.maxExperience != null && Number.isFinite(Number(c.maxExperience))) {
    next.maxExperience = Number(c.maxExperience);
  }
  if (c.industryType) next.industryType = c.industryType;

  if (next.country === 'India' && (!next.salaryCurrency || next.salaryCurrency === 'USD')) {
    next.salaryCurrency = 'INR';
  }

  return next;
}

export function buildJobDescriptionHtmlFromFields(fields) {
  const sections = [];
  if (fields.jobTitle) sections.push(`<h2>${fields.jobTitle}</h2>`);
  if (fields.companyName) sections.push(`<p><strong>Company:</strong> ${fields.companyName}</p>`);
  const loc = [fields.city, fields.state, fields.country].filter(Boolean).join(', ');
  if (loc || fields.jobLocation) {
    sections.push(
      `<p><strong>Location:</strong> ${loc || fields.jobLocation}${fields.jobLocationType ? ` (${fields.jobLocationType})` : ''}</p>`,
    );
  }
  if (fields.salaryInput) sections.push(`<p><strong>Compensation:</strong> ${fields.salaryInput}</p>`);
  if (fields.jobSummary) sections.push(`<h3>Overview</h3><p>${fields.jobSummary}</p>`);
  if (fields.keyResponsibilitiesText) {
    const items = fields.keyResponsibilitiesText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    sections.push(
      `<h3>Key Responsibilities</h3><ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`,
    );
  }
  if (fields.qualificationsExperienceText) {
    const items = fields.qualificationsExperienceText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    sections.push(
      `<h3>Requirements</h3><ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`,
    );
  }
  if (fields.compensationBenefitsText) {
    sections.push(`<h3>Benefits</h3><p>${fields.compensationBenefitsText.replace(/\n/g, '<br/>')}</p>`);
  }
  if (fields.skills?.length) {
    sections.push(
      `<h3>Skills</h3><ul>${fields.skills.map((s) => `<li>${s}</li>`).join('')}</ul>`,
    );
  }
  return sections.join('\n');
}

function stripHtmlTags(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Pull bullet/paragraph lines from an h2–h4 section in generated jobDescriptionHtml. */
function extractListSectionFromHtml(html, headingKeywords) {
  const raw = String(html || '');
  if (!raw.trim()) return '';

  const headingRegex = /<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/gi;
  const sections = [];
  let match;
  while ((match = headingRegex.exec(raw)) !== null) {
    sections.push({
      heading: stripHtmlTags(match[1]).toLowerCase(),
      headingStart: match.index,
      bodyStart: match.index + match[0].length,
    });
  }

  const keywords = (Array.isArray(headingKeywords) ? headingKeywords : [headingKeywords]).map((kw) =>
    String(kw).toLowerCase(),
  );

  for (let i = 0; i < sections.length; i += 1) {
    const heading = sections[i].heading;
    const hit = keywords.some(
      (kw) => heading.includes(kw) || kw.split(/\s+/).every((part) => heading.includes(part)),
    );
    if (!hit) continue;

    const bodyEnd = i + 1 < sections.length ? sections[i + 1].headingStart : raw.length;
    const body = raw.slice(sections[i].bodyStart, bodyEnd);

    const liItems = [...body.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
      .map((m) => stripHtmlTags(m[1]))
      .filter(Boolean);
    if (liItems.length) return liItems.join('\n');

    const paragraphs = [...body.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
      .map((m) => stripHtmlTags(m[1]))
      .filter(Boolean);
    if (paragraphs.length) return paragraphs.join('\n');

    const plain = stripHtmlTags(body);
    if (plain) return plain;
  }

  return '';
}

function buildDefaultCandidateRequirements(fields) {
  const lines = [];
  if (fields.educationalQualification) lines.push(String(fields.educationalQualification).trim());
  if (fields.educationalSpecialization) lines.push(String(fields.educationalSpecialization).trim());
  const min = Number(fields.minExperience);
  const max = Number(fields.maxExperience);
  if (Number.isFinite(min) && min > 0 && Number.isFinite(max) && max > 0) {
    lines.push(`${min}–${max} years of relevant experience`);
  } else if (Number.isFinite(min) && min > 0) {
    lines.push(`At least ${min} years of relevant experience`);
  }
  if (fields.nationality) lines.push(`Nationality: ${fields.nationality}`);
  if (fields.country) lines.push(`Eligible to work in ${fields.country}`);
  return lines.filter(Boolean).join('\n');
}

/** When AI only fills jobDescriptionHtml, derive list fields for the Add Job drawer. */
export function hydrateListFieldsFromJobHtml(fields) {
  const next = { ...fields };
  const html = String(next.jobDescriptionHtml || '').trim();
  if (!html) return next;

  if (!String(next.keyResponsibilitiesText || '').trim()) {
    next.keyResponsibilitiesText = extractListSectionFromHtml(html, [
      'key responsibilities',
      'responsibilities',
      'roles and responsibilities',
      'what you will do',
      "what you'll do",
    ]);
  }

  if (!String(next.qualificationsExperienceText || '').trim()) {
    const requirementParts = [
      extractListSectionFromHtml(html, ['requirements', 'requirement', 'qualifications']),
      extractListSectionFromHtml(html, ['preferred qualifications', 'preferred qualification', 'education']),
    ].filter(Boolean);
    if (requirementParts.length) {
      next.qualificationsExperienceText = requirementParts.join('\n');
    }
  }

  if (!String(next.candidateRequirementsText || '').trim()) {
    const fromHtml = extractListSectionFromHtml(html, [
      'candidate requirements',
      'additional requirements',
      'must have',
      'must-have',
    ]);
    next.candidateRequirementsText = fromHtml || buildDefaultCandidateRequirements(next);
  }

  if (!String(next.compensationBenefitsText || '').trim()) {
    next.compensationBenefitsText = extractListSectionFromHtml(html, [
      'benefits',
      'compensation',
      'perks',
    ]);
  }

  const knownKeywords = [
    'overview',
    'about the role',
    'about this role',
    'job summary',
    'summary',
    'key responsibilities',
    'responsibilities',
    'roles and responsibilities',
    'what you will do',
    "what you'll do",
    'requirements',
    'requirement',
    'qualifications',
    'qualification',
    'preferred qualifications',
    'preferred qualification',
    'preferred education',
    'education',
    'candidate requirements',
    'additional requirements',
    'must have',
    'must-have',
    'benefits',
    'compensation',
    'perks',
    'skills',
    'required skills',
  ];

  const headingRegex = /<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/gi;
  const sections = [];
  let match;
  while ((match = headingRegex.exec(html)) !== null) {
    sections.push({
      title: stripHtmlTags(match[1]),
      headingStart: match.index,
      bodyStart: match.index + match[0].length,
    });
  }

  const additionalSections = [];
  for (let i = 0; i < sections.length; i += 1) {
    const title = sections[i].title.trim();
    const heading = title.toLowerCase();
    if (!title) continue;
    const isKnown = knownKeywords.some(
      (kw) => heading.includes(kw) || kw.split(/\s+/).every((part) => heading.includes(part)),
    );
    if (isKnown) continue;
    const bodyEnd = i + 1 < sections.length ? sections[i + 1].headingStart : html.length;
    const bodyHtml = html.slice(sections[i].bodyStart, bodyEnd);
    const liItems = [...bodyHtml.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
      .map((m) => stripHtmlTags(m[1]))
      .filter(Boolean);
    const paragraphs = [...bodyHtml.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
      .map((m) => stripHtmlTags(m[1]))
      .filter(Boolean);
    const bodyText = liItems.length
      ? liItems.join('\n')
      : paragraphs.length
        ? paragraphs.join('\n')
        : stripHtmlTags(bodyHtml);
    if (!bodyText) continue;
    additionalSections.push({ title, bodyText });
  }

  if (additionalSections.length) {
    next.additionalSections = additionalSections;
  }

  return next;
}

export function logJobRegexFieldExtraction(fallback) {
  const lines = [
    fallback.jobTitle ? `✅ Job Title: ${fallback.jobTitle}` : '❌ Job Title: not found',
    fallback.companyName ? `✅ Company: ${fallback.companyName}` : '❌ Company: not found',
    fallback.numberOfOpenings ? `✅ Openings: ${fallback.numberOfOpenings}` : '❌ Openings: not found',
    fallback.country ? `✅ Country: ${fallback.country}` : '❌ Country: not found',
    fallback.city ? `✅ City: ${fallback.city}` : '❌ City: not found',
    fallback.state ? `✅ State: ${fallback.state}` : '❌ State: not found',
    fallback.jobLocationType ? `✅ Workplace: ${fallback.jobLocationType}` : '❌ Workplace: not found',
    fallback.minExperience || fallback.maxExperience
      ? `✅ Experience: ${fallback.minExperience || 0}–${fallback.maxExperience || fallback.minExperience || 0} years`
      : '❌ Experience: not found',
    fallback.salaryInput ? `✅ Salary: ${fallback.salaryInput}` : '❌ Salary: not found',
    fallback.skills?.length
      ? `✅ Skills (${fallback.skills.length}): ${fallback.skills.slice(0, 8).join(', ')}`
      : '❌ Skills: none',
    fallback.keyResponsibilitiesText ? '✅ Responsibilities block captured' : '❌ Responsibilities: not captured',
    fallback.qualificationsExperienceText ? '✅ Requirements block captured' : '❌ Requirements: not captured',
    fallback.compensationBenefitsText ? '✅ Benefits block captured' : '❌ Benefits: not captured',
    fallback.targetHireDate ? `✅ Target hire date: ${fallback.targetHireDate}` : '⚪ Target hire date: will default (+30 days)',
    'fallbackData saved — will fill any AI nulls',
  ];
  return lines;
}

function parseExperienceRange(text) {
  if (!String(text || '').trim()) return {};
  const range = String(text).match(/(\d+)\s*(?:to|-|–)\s*(\d+)/i);
  if (range) return { min: Number(range[1]), max: Number(range[2]) };
  const years = String(text).match(/(\d+)\s*years?/i);
  if (years) return { min: Number(years[1]) };
  return {};
}

function parseLocationLine(location) {
  const workMode = /\bhybrid\b/i.test(location)
    ? 'Hybrid'
    : /\bremote\b/i.test(location)
      ? 'Remote'
      : /\bon-?site\b/i.test(location)
        ? 'On-site'
        : '';
  const withoutParens = location.replace(/\([^)]*\)/g, '').trim();
  const parts = withoutParens.split(',').map((p) => p.trim()).filter(Boolean);
  let city = '';
  let state = '';
  let country = '';
  if (parts.length >= 3) {
    city = parts[0];
    state = parts[1];
    country = parts[parts.length - 1];
  } else if (parts.length === 2) {
    city = parts[0];
    country = parts[1];
  } else if (parts.length === 1) {
    country = parts[0];
  }
  return { city, state, country, workMode, jobLocation: withoutParens || location.trim() };
}

function inferJobTitleFromNaturalText(text) {
  const clean = String(text || '').trim().replace(/\s+/g, ' ');
  if (!clean) return '';

  const normalizedText = normalizeStructuredJdText(text);
  const labeled = extractLabeledValue(normalizedText, [
    'job title',
    'role title',
    'position title',
    'designation',
    'role',
    'position',
  ]);
  if (labeled) return normalizeExtractedJobTitle(labeled);

  const patterns = [
    /(?:create|creat|generate|make|write)\s+(?:a\s+)?job(?:\s+description|\s+jd)?\s+(?:for|of)\s+(?:an?\s+|the\s+)?(.+?)(?:\s+in\s+[A-Za-z]|\s+with\s+salary|\s+for\s+salary|\s+salary\s+|\s+only\s+for|,|$)/i,
    /(?:hiring|looking\s+for|need)\s+(?:an?\s+)?(.+?)(?:\s+in\s+[A-Za-z]|\s+with\s+salary|\s+for\s+salary|,|$)/i,
    /(?:role|position)\s+(?:of|for)\s+(?:an?\s+)?(.+?)(?:\s+in\s+[A-Za-z]|,|$)/i,
  ];
  for (const pattern of patterns) {
    const match = clean.match(pattern);
    if (match?.[1]) {
      const candidate = normalizeExtractedJobTitle(match[1].replace(/[.!,]$/, ''));
      if (candidate && !REJECTED_SINGLE_WORD_TITLES.has(candidate.toLowerCase())) {
        return candidate;
      }
    }
  }
  return '';
}

function inferCityFromNaturalText(text) {
  const labeled = extractLabeledValue(text, ['location', 'job location', 'work location', 'city']);
  if (labeled) {
    const parsed = parseLocationLine(labeled);
    return parsed.city || labeled.split(',')[0]?.trim() || '';
  }

  const inCity = String(text || '').match(
    /\bin\s+([A-Za-z][A-Za-z\s]{1,40}?)(?:\s*,|\s+for\s+|\s+with\s+|\s+salary|\s+only\s+for|,|$)/i,
  );
  if (inCity?.[1]) {
    const candidate = inCity[1].trim();
    if (!/^(india|the|a|an|only)$/i.test(candidate)) return candidate;
  }
  return '';
}

function inferSalaryFromNaturalText(text) {
  const normalized = normalizeStructuredJdText(text);
  const labeled = extractLabeledValue(normalized, [
    'salary range',
    'pay range',
    'annual salary',
    'salary',
    'compensation',
    'ctc',
    'pay',
    'package',
  ]);
  if (labeled) return labeled;

  const patterns = [
    /salary\s+(?:is\s+|range\s*:?\s*)?((?:₹|Rs\.?|INR|\$)?\s*\d[\d,]*\s*k?\s*(?:to|-|–|—)\s*(?:₹|Rs\.?|INR|\$)?\s*\d[\d,]*\s*k?(?:\s*(?:lpa|inr|usd|per\s+annum))?)/i,
    /((?:₹|Rs\.?|INR|\$)\s*\d[\d,]*\s*(?:to|-|–|—)\s*(?:₹|Rs\.?|INR|\$)?\s*\d[\d,]*(?:\s*(?:per\s+annum|lpa|p\.?a\.?))?)/i,
    /(\d+\s*k\s*(?:to|-|–)\s*\d+\s*k)/i,
    /(\d+(?:\.\d+)?\s*(?:to|-|–)\s*\d+(?:\.\d+)?\s*lpa)/i,
  ];
  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    if (match?.[1]) return match[1].trim();
  }
  return '';
}

export function extractJobRegexFallback(cleanedText) {
  const text = normalizeStructuredJdText(cleanedText);
  const labeledTitle = extractLabeledValue(text, [
    'job title',
    'role title',
    'position title',
    'designation',
    'role',
    'position',
  ]);
  // Avoid bare "title" — it often captures long marketing lines.
  const labeledTitleLoose = labeledTitle
    ? ''
    : extractLabeledValue(text, ['title']);
  const labeledNormalized = normalizeExtractedJobTitle(labeledTitle || labeledTitleLoose);
  const headTitle = inferTitleFromDocumentHead(text);
  const naturalTitle = normalizeExtractedJobTitle(inferJobTitleFromNaturalText(text));

  let jobTitle = labeledNormalized;
  // If the labeled value is still long/noisy, prefer a short document heading.
  if (!jobTitle || jobTitle.split(/\s+/).length > 8 || jobTitle.length > 56) {
    jobTitle = headTitle || naturalTitle || jobTitle;
  }
  if (!jobTitle) {
    jobTitle = headTitle || naturalTitle;
  }
  jobTitle = normalizeExtractedJobTitle(jobTitle);
  const openingsRaw = extractLabeledValue(text, [
    'openings',
    'number of openings',
    'no of positions',
    'positions',
    'vacancies',
  ]);
  const openingsMatch = openingsRaw.match(/\d+/);
  const companyName = extractLabeledValue(text, ['company', 'client', 'employer']);
  const locationLineRaw = extractLabeledValue(text, ['location', 'job location', 'work location']);
  const locationLine = sanitizeLocationField(locationLineRaw);
  const inferredCity = sanitizeLocationField(inferCityFromNaturalText(text));
  const loc = locationLine
    ? parseLocationLine(locationLine)
    : { city: '', state: '', country: '', workMode: '', jobLocation: '' };
  loc.city = sanitizeLocationField(loc.city);
  loc.state = sanitizeLocationField(loc.state);
  loc.jobLocation = sanitizeLocationField(loc.jobLocation);
  if (!loc.city && inferredCity) {
    loc.city = inferredCity;
    loc.jobLocation = inferredCity;
  }
  let country = loc.country;
  if (!country && /\b(?:only\s+for\s+)?India\b/i.test(text)) country = 'India';
  if (!country && /\bUnited States\b|\bUSA\b/i.test(text)) country = 'United States';
  if (country === 'India' && loc.city && !loc.jobLocation.includes(loc.city)) {
    loc.jobLocation = [loc.city, loc.state, country].filter(Boolean).join(', ');
  }
  const minExpRaw = extractLabeledValue(text, ['minimum experience', 'min experience']);
  const maxExpRaw = extractLabeledValue(text, ['maximum experience', 'max experience']);
  const experienceLine =
    extractLabeledValue(text, ['experience', 'exp', 'years of experience']) ||
    extractSectionTextByHeaders(text, [/^work experience$/i]);
  const exp = parseExperienceRange(experienceLine);
  const parsedMinExp = minExpRaw ? Number((minExpRaw.match(/\d+/) || [])[0]) : exp.min;
  const parsedMaxExp = maxExpRaw ? Number((maxExpRaw.match(/\d+/) || [])[0]) : exp.max;
  if (Number.isFinite(parsedMinExp)) exp.min = parsedMinExp;
  if (Number.isFinite(parsedMaxExp)) exp.max = parsedMaxExp;

  const skillsLine =
    extractLabeledValue(text, ['skills', 'skill set', 'tech stack', 'technologies']) ||
    extractSectionTextByHeaders(text, [/^required skills$/i, /^key skills$/i, /^skills$/i]);
  let skills = skillsLine
    ? skillsLine
        .split(/[\n,;|•]+/)
        .map((s) => s.trim())
        .filter((s) => s && s.length <= 60)
    : [];
  if (!skills.length && skillsLine && !/[\n,;|•]/.test(skillsLine)) {
    const cleaned = skillsLine.replace(/\s+/g, ' ').trim();
    if (cleaned.length <= 60) skills = [cleaned];
  }
  const salaryInput =
    extractLabeledValue(text, ['salary range', 'pay range', 'annual salary', 'salary', 'compensation', 'ctc', 'pay', 'package']) ||
    inferSalaryFromNaturalText(text);
  const targetHireDateRaw = extractLabeledValue(text, [
    'target hire date',
    'hire date',
    'expected closure',
    'closing date',
  ]);
  const isoDate = parseTargetHireDateToIso(targetHireDateRaw) || defaultTargetHireDateIso();
  const salaryFields = parseSalaryFields(salaryInput, text);
  const responsibilities =
    extractSectionTextByHeaders(text, [/^key responsibilities$/i, /^responsibilities$/i]) ||
    extractLabeledSectionBlock(text, ['responsibilities', 'responsibility', 'key responsibilities']);
  const requirements =
    extractSectionTextByHeaders(text, [
      /^educational qualifications$/i,
      /^preferred education \/ qualifications$/i,
      /^qualifications and experience$/i,
      /^qualifications$/i,
    ]) ||
    extractLabeledSectionBlock(text, ['requirements', 'requirement', 'qualifications']);
  const benefits =
    extractSectionTextByHeaders(text, [/^compensation and benefits$/i, /^compensation & benefits$/i, /^benefits$/i]) ||
    extractLabeledSectionBlock(text, ['benefits', 'benefit']);
  const candidateRequirements =
    extractSectionTextByHeaders(text, [/^candidate requirements$/i, /^additional requirements$/i]) ||
    extractLabeledSectionBlock(text, ['candidate requirements', 'candidate requirement', 'additional requirements']);
  const overviewSection = extractSectionTextByHeaders(text, [/^job overview$/i, /^job summary$/i, /^overview$/i]);
  const aboutCompanySection = extractSectionTextByHeaders(text, [/^about the company$/i, /^about company$/i]);
  const languagesBlock = extractSectionTextByHeaders(text, [/^language requirements$/i, /^languages$/i]);
  const languages = parseLanguagesFromBlock(languagesBlock);
  const eduMatch = requirements.match(/\b(B\.?\s*E\.?|B\.?\s*Tech|M\.?\s*Tech|MBA|Bachelor|Master)[^.\n]*/i);
  const educationalQualification = eduMatch ? eduMatch[0].trim() : '';
  const jobSummaryParts = [
    jobTitle ? `${jobTitle}${companyName ? ` at ${companyName}` : ''}.` : '',
    loc.city && loc.country ? `Based in ${loc.city}, ${loc.country}.` : '',
    exp.min != null && exp.max != null ? `Experience: ${exp.min}–${exp.max} years.` : '',
  ].filter(Boolean);
  const employmentType = extractLabeledValue(text, ['employment type', 'job type', 'employment']);
  const industryType = extractLabeledValue(text, ['industry', 'industry type', 'sector']);
  const nationality =
    extractLabeledValue(text, ['nationality']) ||
    (/\b(?:only\s+for\s+)?India\b/i.test(text) ? 'Indian' : '');
  const priority = extractLabeledValue(text, ['priority']);
  const workMode =
    loc.workMode ||
    (/\bhybrid\b/i.test(text) ? 'Hybrid' : /\bremote\b/i.test(text) ? 'Remote' : /\bon-?site\b/i.test(text) ? 'On-site' : '');

  const minExpMatch = String(minExpRaw || '').match(/\d+/);
  const maxExpMatch = String(maxExpRaw || '').match(/\d+/);
  const expMinVal = minExpMatch ? Number(minExpMatch[0]) : Number.isFinite(exp.min) ? exp.min : 0;
  const expMaxVal = maxExpMatch ? Number(maxExpMatch[0]) : Number.isFinite(exp.max) ? exp.max : expMinVal;

  return {
    nationality: nationality || '',
    jobTitle,
    priority: priority || 'Medium',
    companyName,
    numberOfOpenings: openingsMatch?.[0] || openingsRaw || '1',
    country,
    state: loc.state,
    city: loc.city,
    industryType,
    employmentType,
    targetHireDate: isoDate,
    minExperience: expMinVal,
    maxExperience: expMaxVal,
    payRangeMin: salaryFields.payRangeMin,
    payRangeMax: salaryFields.payRangeMax,
    salaryCurrency: salaryFields.salaryCurrency,
    salaryInput: salaryFields.salaryInput || salaryInput,
    jobLocation: loc.jobLocation || locationLine,
    jobLocationType: workMode,
    jobType: employmentType || 'Full Time',
    languages,
    skills,
    jobDescriptionHtml: '',
    jobSummary: overviewSection || jobSummaryParts.join(' '),
    aboutCompany: aboutCompanySection || '',
    keyResponsibilitiesText: responsibilities,
    qualificationsExperienceText: requirements,
    candidateRequirementsText: candidateRequirements,
    compensationBenefitsText: benefits,
    educationalQualification,
    educationalSpecialization: '',
  };
}

export function enrichJobFieldsAfterMerge(merged) {
  const next = { ...merged };
  next.jobTitle = normalizeExtractedJobTitle(next.jobTitle);
  next.city = sanitizeLocationField(next.city);
  next.state = sanitizeLocationField(next.state);
  next.jobLocation = sanitizeLocationField(next.jobLocation);
  if (!next.jobDescriptionHtml?.trim()) {
    next.jobDescriptionHtml = buildJobDescriptionHtmlFromFields(next);
  }
  if (!next.jobSummary?.trim() && next.jobTitle) {
    const loc = [next.city, next.country].filter(Boolean).join(', ');
    next.jobSummary = loc
      ? `${next.jobTitle}${next.companyName ? ` at ${next.companyName}` : ''} — ${loc}.`
      : `${next.jobTitle}${next.companyName ? ` at ${next.companyName}` : ''}.`;
  }
  if (!next.targetHireDate?.trim()) {
    next.targetHireDate = defaultTargetHireDateIso();
  }
  if (!next.numberOfOpenings?.trim()) next.numberOfOpenings = '1';
  if (!next.priority?.trim()) next.priority = 'Medium';
  if (!next.salaryInput?.trim() && (next.payRangeMin || next.payRangeMax)) {
    const minNum = Number(next.payRangeMin);
    const maxNum = Number(next.payRangeMax);
    const isLpaScale = minNum > 0 && minNum <= 50 && (!maxNum || maxNum <= 80);
    if (next.salaryCurrency === 'INR' && isLpaScale) {
      next.salaryInput = [next.payRangeMin, next.payRangeMax].filter(Boolean).join(' – ') + ' LPA';
    } else if (next.salaryCurrency === 'INR' && minNum >= 1000) {
      next.salaryInput = `₹${next.payRangeMin} – ₹${next.payRangeMax}`;
    } else {
      next.salaryInput = [next.payRangeMin, next.payRangeMax].filter(Boolean).join(' – ');
    }
  }
  if (next.country === 'India' && (!next.salaryCurrency || next.salaryCurrency === 'USD')) {
    next.salaryCurrency = 'INR';
  }
  return hydrateListFieldsFromJobHtml(next);
}

export function mergeJobAiWithFallback(ai, fallback, promptText = '') {
  const pick = (aiVal, fbVal) => {
    if (aiVal == null) return fbVal;
    if (typeof aiVal === 'string' && !aiVal.trim()) return fbVal;
    if (Array.isArray(aiVal) && !aiVal.length) return fbVal;
    return aiVal;
  };
  const merged = {
    nationality: pick(ai?.nationality, fallback.nationality),
    jobTitle: normalizeExtractedJobTitle(pick(ai?.jobTitle, fallback.jobTitle)),
    priority: pick(ai?.priority, fallback.priority) || 'Medium',
    companyName: pick(ai?.companyName, fallback.companyName),
    numberOfOpenings: String(pick(ai?.numberOfOpenings, fallback.numberOfOpenings) || '1'),
    country: pick(ai?.country, fallback.country),
    state: sanitizeLocationField(pick(ai?.state, fallback.state)),
    city: sanitizeLocationField(pick(ai?.city, fallback.city)),
    industryType: pick(ai?.industryType, fallback.industryType),
    employmentType: pick(ai?.employmentType, fallback.employmentType),
    targetHireDate: pick(ai?.targetHireDate, fallback.targetHireDate),
    minExperience: Number.isFinite(Number(ai?.minExperience))
      ? Number(ai.minExperience)
      : fallback.minExperience,
    maxExperience: Number.isFinite(Number(ai?.maxExperience))
      ? Number(ai.maxExperience)
      : fallback.maxExperience,
    payRangeMin: pick(ai?.payRangeMin, fallback.payRangeMin),
    payRangeMax: pick(ai?.payRangeMax, fallback.payRangeMax),
    salaryCurrency: pick(ai?.salaryCurrency, fallback.salaryCurrency),
    salaryInput: pick(ai?.salaryInput, fallback.salaryInput),
    jobLocation: sanitizeLocationField(pick(ai?.jobLocation, fallback.jobLocation)),
    jobLocationType: pick(ai?.jobLocationType, fallback.jobLocationType),
    jobType: pick(ai?.jobType, fallback.jobType) || 'Full Time',
    languages: Array.isArray(ai?.languages) && ai.languages.length ? ai.languages : fallback.languages,
    skills: Array.isArray(ai?.skills) && ai.skills.length ? ai.skills : fallback.skills,
    jobDescriptionHtml: pick(ai?.jobDescriptionHtml, fallback.jobDescriptionHtml),
    jobSummary: pick(ai?.jobSummary, fallback.jobSummary),
    keyResponsibilitiesText: pick(ai?.keyResponsibilitiesText, fallback.keyResponsibilitiesText),
    qualificationsExperienceText: pick(ai?.qualificationsExperienceText, fallback.qualificationsExperienceText),
    candidateRequirementsText: pick(ai?.candidateRequirementsText, fallback.candidateRequirementsText),
    compensationBenefitsText: pick(ai?.compensationBenefitsText, fallback.compensationBenefitsText),
    educationalQualification: pick(ai?.educationalQualification, fallback.educationalQualification),
    educationalSpecialization: pick(ai?.educationalSpecialization, fallback.educationalSpecialization),
    aboutCompany: pick(ai?.aboutCompany, fallback.aboutCompany || ''),
  };
  return applyPromptConstraintsToMerged(merged, promptText);
}

function normalizeCompanyMatchKey(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\b(private|limited|ltd|inc|llc|corp|corporation|solutions|technologies|technology|services|group|company|co)\b/gi, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

export function resolveCompanyIdByName(companyName, clients = []) {
  const raw = String(companyName || '').trim();
  if (!raw) return '';
  const normalized = raw.toLowerCase();
  const compact = normalizeCompanyMatchKey(raw);

  const exact = clients.find((c) => String(c.companyName || '').trim().toLowerCase() === normalized);
  if (exact?.id) return exact.id;

  const compactMatch = clients.find(
    (c) => compact && normalizeCompanyMatchKey(c.companyName) === compact,
  );
  if (compactMatch?.id) return compactMatch.id;

  const partial = clients.find((c) => {
    const cn = String(c.companyName || '').trim().toLowerCase();
    if (!cn) return false;
    return cn.includes(normalized) || normalized.includes(cn);
  });
  if (partial?.id) return partial.id;

  const token = compact.slice(0, Math.max(4, Math.floor(compact.length * 0.6)));
  if (token.length >= 4) {
    const tokenMatch = clients.find((c) => normalizeCompanyMatchKey(c.companyName).includes(token));
    if (tokenMatch?.id) return tokenMatch.id;
  }

  return '';
}

export function buildJobExtractionPromptInstructions(isNaturalLanguagePrompt = false) {
  const lines = [
    'Extract structured job posting data for an ATS Add Job form.',
    'Sections: ' + JOB_CREATION_PIPELINE_SECTIONS.join('; '),
  ];
  if (isNaturalLanguagePrompt) {
    lines.push(
      'The user message is a SHORT natural-language instruction (not a full JD).',
      'CRITICAL — do NOT invent or guess location, country, state, city, salary, or nationality.',
      'Use ONLY location and salary values explicitly stated in the user text.',
      'Example: "create job for frontend developer in Mumbai salary 10k to 20k only for India" → jobTitle=Frontend Developer, city=Mumbai, state=Maharashtra, country=India, nationality=Indian, salaryCurrency=INR, payRangeMin=10000, payRangeMax=20000, salaryInput="10k to 20k".',
      'Never substitute Bengaluru, Delhi, or any other city if the user named a different city.',
      'Default employmentType to Full Time unless the user explicitly says part-time, contract, or internship.',
      'Generate complete jobDescriptionHtml with Overview, Key Responsibilities, Requirements, Preferred Qualifications, Benefits, plus any other distinct JD sections present in the source (About the Company/Team, Nice to Have, Tools, Interview Process, etc.), 6-10 skills, and realistic min/max experience for the role.',
    );
  } else {
    lines.push(
      'Understand natural language prompts such as: "create job for frontend developer in Mumbai salary 10k to 20k only for India".',
      'When salary uses k (e.g. 10k to 20k) and country is India, set salaryCurrency to INR, payRangeMin=10000, payRangeMax=20000, salaryInput="10k to 20k".',
    );
  }
  lines.push(
    'jobTitle: SHORT professional role title only (max 6–8 words, under ~55 characters).',
    'Example good: "Senior React Developer", "Assistant Project Manager – Bridge Construction".',
    'Do NOT put construction methods, tools, certifications, shifts, salary, years of experience, city, or long parenthetical notes in jobTitle.',
    'Do NOT return sentences like "We are looking for a Senior React Developer with 5 years experience in Mumbai".',
    'Bad jobTitle: "Assistant Project Manager – Bridge Construction (Balanced Cantilever Method)".',
    'Bad jobTitle: "Senior Full Stack Developer with 5+ years of experience in React and Node.js based in Bangalore".',
    'Good jobTitle: "Assistant Project Manager – Bridge Construction" (put method/location/experience in other fields).',
    'Good jobTitle: "Senior Full Stack Developer".',
    'city / state / jobLocation: real geographic places only. Never put language preferences (e.g. "French is strongly preferred") into location fields — put those in languages or candidateRequirementsText.',
    'priority: High | Medium | Low. employmentType: Full Time | Part Time | Contract | Internship.',
    'jobLocationType: Remote | Hybrid | On-site. targetHireDate: YYYY-MM-DD or empty.',
    'Copy labeled lines exactly (Role/Job Title, Company, Openings, Location, Experience, Salary, Skills) then shorten jobTitle as above.',
    'jobDescriptionHtml: COMPLETE HTML with h3 sections — preserve ALL content from the source JD. Never summarize, truncate, or rewrite into a short overview. Always include Overview/Job Summary, Key Responsibilities, Required Skills, Nice to Have, Qualifications, KPIs, Interview Process, Benefits, and any other distinct sections present in the source.',
    'keyResponsibilitiesText: 4–8 bullet lines (one responsibility per line, no HTML).',
    'qualificationsExperienceText: requirements + preferred education/experience (one item per line, no HTML).',
    'candidateRequirementsText: eligibility items e.g. degree, years of experience, nationality/work authorization (one per line).',
    'If unknown, use empty string, 0 for experience integers, or empty arrays.',
  );
  return lines.join('\n');
}
