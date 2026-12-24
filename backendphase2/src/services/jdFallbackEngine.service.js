/**
 * Deterministic (zero-API-cost) JD extraction engine.
 *
 * Acts as a reliable fallback whenever OpenAI / Mistral fail (429 quota, 402 billing,
 * timeout, or invalid JSON) AND enriches any blank fields left by the LLM.
 *
 * Handles:
 *  - Multi-line formatted JDs (PDF, DOCX, Google Docs, email)
 *  - Collapsed single-line pasted JDs (no newlines)
 *  - Rich HTML JDs (decodes double-escaped &amp;nbsp; / &amp;amp; entities)
 *  - Multi-currency salaries (INR ₹ / Rs / LPA, USD $, AED, EUR, GBP, SGD, XAF/CFA, k-notation)
 *  - Separate Minimum / Maximum Experience labels or ranges
 *  - DD/MM/YYYY, YYYY-MM-DD, and text target hire dates
 *  - Languages, Skills (delimited AND space-separated phrase matching)
 *  - Core sections (Overview, Responsibilities, Qualifications, Requirements, Benefits, About Company)
 *  - Extra / Additional JD sections (KPIs, Deliverables, Reporting Structure, Selection Process, etc.)
 */

const FIELD_LABELS = [
  'Job Title',
  'Role Title',
  'Position Title',
  'Organization Name',
  'Company Name',
  'Client Name',
  'Employer',
  'Company',
  'Client',
  'Department',
  'Number of Positions',
  'No of Positions',
  'No. of Positions',
  'Number of Openings',
  'Openings',
  'Vacancies',
  'Priority',
  'Job Location',
  'Work Location',
  'Location',
  'Employment Type',
  'Job Type',
  'Work Mode',
  'Workplace Type',
  'Target Hire Date',
  'Expected Closure Date',
  'Closing Date',
  'Hire Date',
  'Nationality',
  'Minimum Experience',
  'Maximum Experience',
  'Min Experience',
  'Max Experience',
  'Work Experience',
  'Experience Required',
  'Experience',
  'Salary Range',
  'Expected Salary',
  'Annual Salary',
  'Pay Range',
  'Package',
  'Salary',
  'Compensation',
  'CTC',
  'Industry Type',
  'Industry',
  'Sector',
  'Contact Person',
  'Reports To',
  'Team Supervision',
];

const CORE_SECTION_DEFS = [
  { key: 'roleDetails', patterns: [/^role details$/i, /^job details$/i] },
  { key: 'overview', patterns: [/^job overview$/i, /^job summary$/i, /^about the role$/i, /^overview$/i, /^summary$/i] },
  { key: 'responsibilities', patterns: [/^key responsibilities$/i, /^roles? (?:and|&) responsibilities$/i, /^responsibilities$/i, /^duties$/i] },
  { key: 'qualifications', patterns: [/^educational qualifications$/i, /^preferred education\s*\/\s*qualifications$/i, /^qualifications? (?:and|&) experience$/i, /^preferred qualifications$/i, /^education$/i, /^qualifications$/i] },
  { key: 'experience', patterns: [/^work experience$/i, /^relevant experience$/i] },
  { key: 'candidateRequirements', patterns: [/^candidate requirements$/i, /^additional requirements$/i, /^requirements? (?:and|&) qualifications$/i, /^requirements$/i] },
  { key: 'languages', patterns: [/^language requirements$/i, /^languages$/i] },
  { key: 'skills', patterns: [/^required skills$/i, /^key skills$/i, /^technical skills$/i, /^preferred skills$/i, /^skill set$/i, /^skills$/i] },
  { key: 'benefits', patterns: [/^compensation (?:and|&) benefits$/i, /^benefits (?:and|&) perks$/i, /^benefits$/i, /^perks$/i] },
  { key: 'aboutCompany', patterns: [/^about the company$/i, /^about company$/i, /^company overview$/i, /^who we are$/i] },
];

const EXTRA_SECTION_HEADERS = [
  'Key Performance Indicators \\(KPIs\\)',
  'Key Performance Indicators',
  'KPIs',
  'Job-Specific Deliverables',
  'Key Deliverables',
  'Deliverables',
  'Reporting Structure',
  'Decision-Making Authority',
  'Working Conditions',
  'Key Professional Competencies',
  'Core Competencies',
  'Competencies',
  'Selection Process',
  'Interview Process',
  'Hiring Process',
  'Overall Job Objective',
  'Job Objective',
  'About the Team',
  'Nice to Have',
  'Tools & Technologies',
  'Tools and Technologies',
  'Growth Opportunities',
  'Equal Opportunity',
];

const KNOWN_SECTION_HEADER_PATTERNS = [
  'Role Details',
  'Job Details',
  'Job Overview',
  'Job Summary',
  'About the Role',
  'Key Responsibilities',
  'Roles and Responsibilities',
  'Roles & Responsibilities',
  'Responsibilities',
  'Educational Qualifications',
  'Preferred Education / Qualifications',
  'Qualifications and Experience',
  'Qualifications & Experience',
  'Preferred Qualifications',
  'Qualifications',
  'Work Experience',
  'Candidate Requirements',
  'Additional Requirements',
  'Requirements and Qualifications',
  'Requirements & Qualifications',
  'Requirements',
  'Language Requirements',
  'Languages',
  'Required Skills',
  'Preferred Skills',
  'Technical Skills',
  'Key Skills',
  'Skill Set',
  'Skills',
  'Compensation and Benefits',
  'Compensation & Benefits',
  'Benefits and Perks',
  'Benefits & Perks',
  'Benefits',
  'About the Company',
  'About Company',
  'Company Overview',
  'End of Job Description',
  ...EXTRA_SECTION_HEADERS,
];

const REJECTED_TITLE_WORDS = new Set([
  'dynamic', 'experienced', 'motivated', 'passionate', 'talented', 'proactive',
  'dedicated', 'energetic', 'driven', 'skilled', 'qualified', 'strong',
  'versatile', 'ambitious', 'creative', 'target-oriented', 'result-oriented',
  'results-oriented', 'self-motivated', 'detail-oriented', 'enthusiastic',
]);

// Curated phrase dictionary for collapsed space-separated skill lists (zero commas/newlines).
const SKILL_PHRASE_DICTIONARY = [
  // Sales & Business Development
  'Customer Relationship Management', 'Sales Strategy Development', 'Business Development',
  'Sales Management', 'Lead Generation', 'Client Acquisition', 'Team Leadership',
  'Sales Negotiation', 'Revenue Generation', 'Market Research', 'Sales Forecasting',
  'CRM Management', 'Key Account Management', 'Account Management', 'Pipeline Management',
  'Cold Calling', 'B2B Sales', 'B2C Sales', 'Enterprise Sales', 'Field Sales',
  'Inside Sales', 'Channel Sales', 'Negotiation Skills', 'Client Management',
  'Strategic Planning', 'Stakeholder Management', 'Contract Negotiation',
  // Marketing & Content
  'Social Media Management', 'Digital Marketing', 'Content Creation', 'Content Writing',
  'Search Engine Optimization', 'SEO', 'SEM', 'Google Analytics', 'Google Ads',
  'Meta Business Suite', 'Facebook Ads', 'Instagram Marketing', 'LinkedIn Marketing',
  'Brand Management', 'Campaign Management', 'Email Marketing', 'Copywriting',
  'Adobe Creative Suite', 'Adobe Photoshop', 'Adobe Premiere Pro', 'Photoshop',
  'Illustrator', 'Canva', 'Video Editing', 'Photography', 'Videography',
  'Influencer Marketing', 'Public Relations', 'Market Analysis',
  // General & Office
  'MS Excel and PowerPoint', 'Communication Skills', 'Problem-Solving', 'Problem Solving',
  'Time Management', 'Project Management', 'Analytical Skills', 'Presentation Skills',
  'Interpersonal Skills', 'Leadership Skills', 'Team Management', 'Conflict Resolution',
  'Decision Making', 'MS Office', 'MS Excel', 'Excel', 'PowerPoint', 'MS Word',
  'Microsoft Office', 'Google Workspace', 'Salesforce', 'HubSpot', 'Zoho CRM', 'SAP',
  // Tech / Engineering
  'React Native', 'TypeScript', 'JavaScript', 'Node.js', 'Express.js', 'Next.js',
  'React.js', 'React', 'Angular', 'Vue.js', 'Python', 'Django', 'Flask', 'FastAPI',
  'Java', 'Spring Boot', 'C#', '.NET', 'Go', 'Golang', 'Ruby on Rails', 'PHP', 'Laravel',
  'PostgreSQL', 'MySQL', 'MongoDB', 'Redis', 'Elasticsearch', 'GraphQL', 'REST API',
  'Docker', 'Kubernetes', 'AWS', 'Azure', 'GCP', 'CI/CD', 'Git', 'Terraform', 'Linux',
  'Machine Learning', 'Deep Learning', 'Data Analysis', 'Data Science', 'Power BI', 'Tableau',
  'SQL', 'NoSQL', 'HTML', 'CSS', 'Tailwind CSS', 'Figma', 'UI/UX Design', 'QA Testing',
  'Selenium', 'Cypress', 'Playwright', 'Manual Testing', 'Automation Testing', 'DevOps',
  // Finance & HR
  'Financial Analysis', 'Financial Modeling', 'Accounting', 'Bookkeeping', 'Tally',
  'GST Filing', 'Taxation', 'Auditing', 'Budgeting', 'Payroll Management',
  'Talent Acquisition', 'Recruitment', 'Employee Engagement', 'HR Operations',
  'Performance Management', 'Onboarding', 'Compliance', 'Labor Laws',
];

const CITY_LOOKUP = [
  { keys: ['bengaluru', 'bangalore'], city: 'Bengaluru', state: 'Karnataka', country: 'India' },
  { keys: ['mumbai', 'bombay'], city: 'Mumbai', state: 'Maharashtra', country: 'India' },
  { keys: ['new delhi', 'delhi'], city: 'Delhi', state: 'Delhi', country: 'India' },
  { keys: ['pune'], city: 'Pune', state: 'Maharashtra', country: 'India' },
  { keys: ['hyderabad'], city: 'Hyderabad', state: 'Telangana', country: 'India' },
  { keys: ['chennai', 'madras'], city: 'Chennai', state: 'Tamil Nadu', country: 'India' },
  { keys: ['kolkata', 'calcutta'], city: 'Kolkata', state: 'West Bengal', country: 'India' },
  { keys: ['ahmedabad'], city: 'Ahmedabad', state: 'Gujarat', country: 'India' },
  { keys: ['noida'], city: 'Noida', state: 'Uttar Pradesh', country: 'India' },
  { keys: ['gurugram', 'gurgaon'], city: 'Gurugram', state: 'Haryana', country: 'India' },
  { keys: ['jaipur'], city: 'Jaipur', state: 'Rajasthan', country: 'India' },
  { keys: ['surat'], city: 'Surat', state: 'Gujarat', country: 'India' },
  { keys: ['indore'], city: 'Indore', state: 'Madhya Pradesh', country: 'India' },
  { keys: ['kochi', 'cochin'], city: 'Kochi', state: 'Kerala', country: 'India' },
  { keys: ['dubai'], city: 'Dubai', state: 'Dubai', country: 'United Arab Emirates' },
  { keys: ['abu dhabi'], city: 'Abu Dhabi', state: 'Abu Dhabi', country: 'United Arab Emirates' },
  { keys: ['singapore'], city: 'Singapore', state: '', country: 'Singapore' },
  { keys: ['london'], city: 'London', state: '', country: 'United Kingdom' },
  { keys: ['yaoundé', 'yaounde'], city: 'Yaoundé', state: 'Centre', country: 'Cameroon' },
  { keys: ['douala'], city: 'Douala', state: 'Littoral', country: 'Cameroon' },
];

const KNOWN_LANGUAGES = [
  'English', 'Hindi', 'Kannada', 'Tamil', 'Telugu', 'Marathi', 'Bengali',
  'Gujarati', 'Malayalam', 'Punjabi', 'Urdu', 'Odia', 'Assamese',
  'French', 'Arabic', 'Spanish', 'German', 'Mandarin', 'Chinese', 'Portuguese', 'Japanese', 'Korean',
];

function decodeHtmlEntities(value) {
  let out = String(value || '');
  for (let i = 0; i < 3; i += 1) {
    const next = out
      .replace(/&amp;/gi, '&')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&ndash;/gi, '–')
      .replace(/&mdash;/gi, '—')
      .replace(/&#8377;/gi, '₹')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&#x27;/gi, "'");
    if (next === out) break;
    out = next;
  }
  return out.replace(/\u00a0/g, ' ');
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function htmlToPlainPreserveLines(raw) {
  let text = String(raw || '');
  if (/<[a-z][\s\S]*?>/i.test(text)) {
    text = text
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/li>/gi, '\n')
      .replace(/<li[^>]*>/gi, '- ')
      .replace(/<\/(p|div|h[1-6]|tr)>/gi, '\n')
      .replace(/<hr[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ');
  }
  return decodeHtmlEntities(text);
}

/**
 * Turn raw HTML, multi-line text, or single-line collapsed text into clean
 * newline-delimited structured lines with headers and "Label: value" pairs separated.
 */
export function normalizeJdIntoStructuredLines(rawInput) {
  let text = htmlToPlainPreserveLines(rawInput).replace(/\r\n/g, '\n');
  text = text.replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n');
  if (!text.trim()) return '';

  // Sort longest-first so shorter tokens never split compound labels/headings.
  const sortedLabels = [...FIELD_LABELS].sort((a, b) => b.length - a.length);
  const labelAlt = sortedLabels.map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  text = text.replace(new RegExp(`(?<!^)(?<!\\n)\\s+(?=(?:${labelAlt})\\s*:)`, 'gi'), '\n');

  const sortedHeaders = [...KNOWN_SECTION_HEADER_PATTERNS].sort((a, b) => b.length - a.length);
  const headerAlt = sortedHeaders.join('|');
  // Match inline section headers CASE-SENSITIVELY so lowercase mid-sentence words
  // ("responsibilities to team members", "skills assessment", "benefits as per policy")
  // NEVER split a sentence into a fake section heading!
  text = text.replace(new RegExp(`(?<!^)(?<!\\n)\\s+(?=(?:${headerAlt})(?=\\s|$|:))`, 'g'), '\n');
  // Repair accidental splits inside compound headings.
  text = text.replace(
    /\b(Educational|Preferred\s+Education\s*\/|Compensation\s+(?:and|&)|Benefits\s+(?:and|&)|Key|Candidate|Language|Required|Preferred|Work|Minimum|Maximum|Job-Specific|Overall|Key\s+Professional)\s*\n\s*(Qualifications|Responsibilities|Requirements|Skills|Experience|Deliverables|Job\s+Objective|Objective|Competencies|Benefits|Perks)\b/gi,
    '$1 $2',
  );
  // Ensure standalone headings sit on their own line (separate body text following heading on same line).
  text = text.replace(new RegExp(`^(${headerAlt})\\s*:?\\s+(?=[^\\n])`, 'gm'), '$1\n');

  // Remove trailing "End of Job Description" noise.
  text = text.replace(/^\s*end of job description\s*$/gim, '');
  return text.replace(/\n{3,}/g, '\n\n').trim();
}

function getLabelValue(normalizedText, labels) {
  const sorted = [...labels].sort((a, b) => b.length - a.length);
  const lines = String(normalizedText || '').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    for (const label of sorted) {
      const esc = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m = trimmed.match(new RegExp(`^${esc}\\s*[:\\-–—]\\s*(.+)$`, 'i'));
      if (m?.[1]) return m[1].trim();
    }
  }
  return '';
}

function isAnyHeaderLine(line) {
  const clean = String(line || '').trim().replace(/[:：\s]+$/, '');
  if (!clean || clean.length > 70) return false;
  if (/^end of job description$/i.test(clean)) return true;
  return KNOWN_SECTION_HEADER_PATTERNS.some((h) => new RegExp(`^${h}$`, 'i').test(clean));
}

function isFieldLabelLine(line) {
  const clean = String(line || '').trim();
  if (!clean) return false;
  return FIELD_LABELS.some((l) => {
    const esc = l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`^${esc}\\s*:`, 'i').test(clean);
  });
}

function parseSectionsFromNormalized(normalizedText) {
  const lines = String(normalizedText || '').split(/\r?\n/);
  const core = {};
  const extra = [];
  let activeKey = null;
  let activeTitle = '';
  let activeLines = [];

  const flush = () => {
    if (!activeKey || !activeLines.length) return;
    const body = activeLines.join('\n').trim();
    if (!body) return;
    if (activeKey === 'extra') {
      extra.push({ title: activeTitle, bodyText: body });
    } else {
      core[activeKey] = core[activeKey] ? `${core[activeKey]}\n${body}` : body;
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const cleanHeading = trimmed.replace(/[:：\s]+$/, '');

    // Check core headings first.
    const coreMatch = CORE_SECTION_DEFS.find((def) => def.patterns.some((p) => p.test(cleanHeading)));
    if (coreMatch) {
      flush();
      activeKey = coreMatch.key;
      activeTitle = cleanHeading;
      activeLines = [];
      continue;
    }

    // Check extra headings.
    const isExtra = EXTRA_SECTION_HEADERS.some((h) => new RegExp(`^${h}$`, 'i').test(cleanHeading));
    if (isExtra) {
      flush();
      activeKey = 'extra';
      activeTitle = cleanHeading;
      activeLines = [];
      continue;
    }

    // Stop collecting a section when Role Details label block starts.
    // Keep "Reports To:" / "Team Supervision:" inside the Reporting Structure section.
    if (
      activeKey &&
      isFieldLabelLine(trimmed) &&
      activeKey !== 'roleDetails' &&
      !(activeTitle && /reporting structure/i.test(activeTitle) && /^(?:reports to|team supervision)\s*:/i.test(trimmed))
    ) {
      flush();
      activeKey = 'roleDetails';
      activeTitle = 'Role Details';
      activeLines = [trimmed];
      continue;
    }

    if (activeKey) {
      activeLines.push(trimmed);
    }
  }
  flush();

  return { core, extra };
}

function splitToBulletLines(rawBlock) {
  const raw = String(rawBlock || '').trim();
  if (!raw) return [];
  const rawLines = raw
    .split(/\r?\n/)
    .map((l) => l.replace(/^[-*•▪✓✔\d.)]+\s*/, '').trim())
    .filter(Boolean);

  const out = [];
  for (const line of rawLines) {
    // If a collapsed paragraph has multiple clear sentences, split them into bullet items.
    if (line.length > 90 && /\.\s+[A-Z]/.test(line)) {
      const parts = line
        .split(/(?<=\.)\s+(?=[A-Z])/)
        .map((p) => p.trim())
        .filter((p) => p.length > 3);
      out.push(...parts);
    } else {
      out.push(line);
    }
  }
  return [...new Set(out)];
}

function extractTitle(normalizedText) {
  const labeled = getLabelValue(normalizedText, [
    'Job Title',
    'Role Title',
    'Position Title',
    'Designation',
    'Position',
    'Role',
  ]);
  if (labeled && !REJECTED_TITLE_WORDS.has(labeled.toLowerCase())) {
    return cleanJobTitle(labeled);
  }

  // Check first line like "JOB DESCRIPTION – SALES MANAGER".
  const firstLine = String(normalizedText || '').split(/\r?\n/)[0]?.trim() || '';
  const bannerMatch = firstLine.match(/^job\s+description\s*[–—\-:]\s*(.+)$/i);
  if (bannerMatch?.[1]) {
    const t = cleanJobTitle(bannerMatch[1]);
    if (t) return t;
  }

  // Safe natural-language fallback (rejects bare adjectives like "dynamic").
  const flat = String(normalizedText || '').replace(/\s+/g, ' ');
  const natPatterns = [
    /(?:create|generate|write|make)\s+(?:a\s+)?job(?:\s+description|\s+jd)?\s+(?:for|of)\s+(?:an?\s+|the\s+)?([^,.;\n]+?)(?:\s+in\s+[A-Z]|\s+salary|\s+with\s+\d|$)/i,
    /(?:hiring|seeking|looking\s+for|need)\s+(?:an?\s+)?([^,.;\n]{3,60})/i,
  ];
  for (const pat of natPatterns) {
    const m = flat.match(pat);
    if (m?.[1]) {
      const candidate = cleanJobTitle(m[1]);
      if (candidate && !REJECTED_TITLE_WORDS.has(candidate.toLowerCase())) {
        return candidate;
      }
    }
  }

  return '';
}

function cleanJobTitle(raw) {
  let title = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!title) return '';
  title = title.replace(/^(?:job\s*title|position|role|designation)\s*[:\-–—]\s*/i, '').trim();
  // Convert ALL CAPS banner titles to Title Case.
  if (title.length >= 4 && title === title.toUpperCase() && /[A-Z]/.test(title)) {
    title = title
      .toLowerCase()
      .replace(/\b([a-z])/g, (ch) => ch.toUpperCase())
      .replace(/\b(It|Hr|Qa|Ui|Ux|Ai|Ml|Vp|Cto|Cfo|Ceo|Seo|Sem|Crm|Erp)\b/g, (m) => m.toUpperCase());
  }
  title = title.replace(/\s*[–—|,;:.\-]+$/g, '').trim();
  const words = title.split(/\s+/).filter(Boolean);
  return words.length > 10 ? words.slice(0, 8).join(' ') : title;
}

function extractExperience(normalizedText, experienceSectionText = '') {
  const minRaw = getLabelValue(normalizedText, ['Minimum Experience', 'Min Experience']);
  const maxRaw = getLabelValue(normalizedText, ['Maximum Experience', 'Max Experience']);
  const expLine =
    getLabelValue(normalizedText, ['Experience Required', 'Work Experience', 'Experience']) ||
    experienceSectionText;

  let min = minRaw ? Number((minRaw.match(/\d+/) || [])[0]) : NaN;
  let max = maxRaw ? Number((maxRaw.match(/\d+/) || [])[0]) : NaN;

  if ((!Number.isFinite(min) || !Number.isFinite(max)) && expLine) {
    const range = String(expLine).match(/(\d+)\s*(?:to|-|–|—)\s*(\d+)\s*(?:years?|yrs?)?/i);
    if (range) {
      if (!Number.isFinite(min)) min = Number(range[1]);
      if (!Number.isFinite(max)) max = Number(range[2]);
    } else {
      const single = String(expLine).match(/(\d+)\s*\+?\s*(?:years?|yrs?)/i);
      if (single && !Number.isFinite(min)) min = Number(single[1]);
    }
  }

  return {
    min: Number.isFinite(min) ? min : 0,
    max: Number.isFinite(max) ? max : Number.isFinite(min) ? min : 0,
  };
}

function extractSalary(normalizedText) {
  const labeled = getLabelValue(normalizedText, [
    'Salary Range',
    'Expected Salary',
    'Annual Salary',
    'Pay Range',
    'Salary',
    'CTC',
    'Package',
    'Compensation',
  ]);
  const searchPool = labeled || '';

  const parseFrom = (raw, allowBareRange = false) => {
    if (!raw) return null;
    // INR ₹ / Rs / INR range (e.g. ₹4,00,000 – ₹8,00,000 per annum)
    const inr = raw.match(/(?:₹|Rs\.?|INR)\s*(\d[\d,]*)\s*(?:to|-|–|—)\s*(?:₹|Rs\.?|INR)?\s*(\d[\d,]*)/i);
    if (inr) {
      const min = inr[1].replace(/,/g, '');
      const max = inr[2].replace(/,/g, '');
      if (Number(min) >= 1000) {
        return { payRangeMin: min, payRangeMax: max, salaryCurrency: 'INR', salaryInput: raw };
      }
    }
    // LPA / Lakhs range
    const lpa = raw.match(/(\d+(?:\.\d+)?)\s*(?:to|-|–|—)\s*(\d+(?:\.\d+)?)\s*(?:LPA|lakhs?\s*(?:per\s*annum|p\.?a\.?)?)/i);
    if (lpa) {
      return {
        payRangeMin: String(Math.round(Number(lpa[1]) * 100000)),
        payRangeMax: String(Math.round(Number(lpa[2]) * 100000)),
        salaryCurrency: 'INR',
        salaryInput: raw,
      };
    }
    // USD / EUR / GBP / AED / SGD / XAF symbol or ISO range
    const fx = raw.match(/(\$|USD|EUR|€|GBP|£|AED|SGD|XAF|CFA)\s*(\d[\d,]*)\s*(?:to|-|–|—)\s*(?:\$|USD|EUR|€|GBP|£|AED|SGD|XAF|CFA)?\s*(\d[\d,]*)/i);
    if (fx) {
      const sym = fx[1].toUpperCase();
      const currency =
        sym === '$' || sym === 'USD' ? 'USD'
        : sym === '€' || sym === 'EUR' ? 'EUR'
        : sym === '£' || sym === 'GBP' ? 'GBP'
        : sym === 'CFA' ? 'XAF'
        : sym;
      return {
        payRangeMin: fx[2].replace(/,/g, ''),
        payRangeMax: fx[3].replace(/,/g, ''),
        salaryCurrency: currency,
        salaryInput: raw,
      };
    }
    // k-notation range (e.g. 10k to 20k)
    const kRange = raw.match(/(\d+(?:\.\d+)?)\s*k\s*(?:to|-|–|—)\s*(\d+(?:\.\d+)?)\s*k/i);
    if (kRange) {
      const isInr = /\b(INR|India|Indian)\b|₹/i.test(normalizedText);
      return {
        payRangeMin: String(Math.round(Number(kRange[1]) * 1000)),
        payRangeMax: String(Math.round(Number(kRange[2]) * 1000)),
        salaryCurrency: isInr ? 'INR' : 'USD',
        salaryInput: raw,
      };
    }
    if (allowBareRange) {
      const bare = raw.match(/(\d[\d,]{3,})\s*(?:to|-|–|—)\s*(\d[\d,]{3,})/);
      if (bare) {
        const isInr = /\b(INR|India|Indian)\b|₹/i.test(normalizedText);
        return {
          payRangeMin: bare[1].replace(/,/g, ''),
          payRangeMax: bare[2].replace(/,/g, ''),
          salaryCurrency: isInr ? 'INR' : 'USD',
          salaryInput: raw,
        };
      }
    }
    return null;
  };

  return (
    parseFrom(searchPool, true) ||
    parseFrom(normalizedText, false) || {
      payRangeMin: '',
      payRangeMax: '',
      salaryCurrency: /\b(India|Indian|INR)\b|₹/i.test(normalizedText) ? 'INR' : '',
      salaryInput: searchPool,
    }
  );
}

function extractLocation(normalizedText) {
  const locLine = getLabelValue(normalizedText, ['Job Location', 'Work Location', 'Location']);
  let city = '';
  let state = '';
  let country = '';
  let workMode = '';

  const workModePool = `${getLabelValue(normalizedText, ['Work Mode', 'Workplace Type'])} ${locLine}`;
  if (/\bhybrid\b/i.test(workModePool)) workMode = 'Hybrid';
  else if (/\bremote\b/i.test(workModePool)) workMode = 'Remote';
  else if (/\bon[-\s]?site\b/i.test(workModePool)) workMode = 'On-site';

  if (locLine) {
    const cleanLoc = locLine.replace(/\([^)]*\)/g, '').trim();
    const parts = cleanLoc.split(',').map((p) => p.trim()).filter(Boolean);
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
  }

  if (!city) {
    const lower = normalizedText.toLowerCase();
    for (const row of CITY_LOOKUP) {
      if (row.keys.some((k) => new RegExp(`\\b${k}\\b`, 'i').test(lower))) {
        city = row.city;
        if (!state) state = row.state;
        if (!country) country = row.country;
        break;
      }
    }
  }

  if (!country && /\bIndia\b|\bIndian\b|₹/i.test(normalizedText)) country = 'India';

  return {
    city,
    state,
    country,
    workMode,
    jobLocation: [city, state, country].filter(Boolean).join(', ') || locLine,
  };
}

function extractDateIso(normalizedText) {
  const raw = getLabelValue(normalizedText, [
    'Target Hire Date',
    'Expected Closure Date',
    'Closing Date',
    'Hire Date',
  ]);
  if (raw) {
    const iso = raw.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return iso[0];
    const dmy = raw.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
    if (dmy) {
      const d = Number(dmy[1]);
      const m = Number(dmy[2]);
      const y = Number(dmy[3]);
      if (d >= 1 && d <= 31 && m >= 1 && m <= 12 && y >= 2000) {
        return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  }
  const d = new Date();
  d.setDate(d.getDate() + 30);
  return d.toISOString().slice(0, 10);
}

function extractLanguages(blockText) {
  const raw = String(blockText || '').trim();
  if (!raw) return [];
  const results = [];
  const seen = new Set();

  // First try structured "Language – Proficiency" splitting.
  const segments = raw
    .split(/\r?\n|\.(?=\s+[A-Z]|\s*$)|;|,/)
    .map((s) => s.replace(/^[-*•]\s*/, '').trim())
    .filter(Boolean);

  for (const seg of segments) {
    const m = seg.match(/^([A-Za-z][A-Za-z\s]{1,20}?)\s*[–—\-:]\s*(.+)$/);
    if (m?.[1] && m?.[2]) {
      const language = m[1].trim();
      const key = language.toLowerCase();
      if (!seen.has(key) && KNOWN_LANGUAGES.some((l) => l.toLowerCase() === key)) {
        seen.add(key);
        results.push({ language, proficiency: m[2].trim().replace(/\.$/, '') });
      }
    }
  }

  if (results.length) return results;

  // Fallback: detect known language names in text.
  for (const lang of KNOWN_LANGUAGES) {
    if (new RegExp(`\\b${lang}\\b`, 'i').test(raw) && !seen.has(lang.toLowerCase())) {
      seen.add(lang.toLowerCase());
      results.push({ language: lang, proficiency: 'Fluent' });
    }
  }
  return results;
}

function extractSkills(skillsBlockText, fullNormalizedText) {
  const raw = String(skillsBlockText || '').trim();
  const out = [];
  const seen = new Set();
  const push = (skill) => {
    const clean = String(skill || '').replace(/^[-*•]\s*/, '').trim();
    if (!clean || clean.length < 2 || clean.length > 50) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };

  if (raw) {
    // 1. If delimited by newlines, commas, semicolons, pipes, or bullets — split cleanly.
    if (/[\n,;|•]/.test(raw)) {
      const parts = raw.split(/[\n,;|•]+/).map((s) => s.trim()).filter(Boolean);
      const allShort = parts.every((p) => p.length <= 55);
      if (allShort && parts.length >= 2) {
        parts.forEach(push);
        return out;
      }
    }
    // 2. Dictionary phrase scan (longest-first) handles space-separated collapsed skill blocks!
    const sortedPhrases = [...SKILL_PHRASE_DICTIONARY].sort((a, b) => b.length - a.length);
    const matched = [];
    for (const phrase of sortedPhrases) {
      const esc = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(?<![A-Za-z0-9])${esc}(?![A-Za-z0-9])`, 'i');
      const hit = re.exec(raw);
      if (hit) {
        matched.push({ index: hit.index, phrase });
      }
    }
    if (matched.length) {
      // Remove shorter phrases completely subsumed by a longer match (e.g. "Excel" inside "MS Excel and PowerPoint").
      const spans = [];
      matched.sort((a, b) => b.phrase.length - a.phrase.length);
      const kept = [];
      for (const m of matched) {
        const end = m.index + m.phrase.length;
        const overlaps = spans.some(([s, e]) => m.index >= s && end <= e);
        if (!overlaps) {
          spans.push([m.index, end]);
          kept.push(m);
        }
      }
      kept.sort((a, b) => a.index - b.index).forEach((item) => push(item.phrase));
      return out;
    }
    // 3. Single short skill string.
    if (raw.length <= 55) {
      push(raw);
      return out;
    }
  }

  // Fallback scan on full JD text if Skills section was missing (cap at 12).
  if (!out.length && fullNormalizedText) {
    const sortedPhrases = [...SKILL_PHRASE_DICTIONARY].sort((a, b) => b.length - a.length);
    for (const phrase of sortedPhrases) {
      if (out.length >= 12) break;
      const esc = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`(?<![A-Za-z0-9])${esc}(?![A-Za-z0-9])`, 'i').test(fullNormalizedText)) {
        push(phrase);
      }
    }
  }
  return out;
}

function inferIndustry(jobTitle, explicit) {
  if (explicit) return explicit;
  const t = String(jobTitle || '').toLowerCase();
  if (/sales|business\s+dev|account\s+exec|bdr|sdr/.test(t)) return 'Sales & Business Development';
  if (/marketing|social\s+media|seo|content|brand/.test(t)) return 'Marketing & Advertising';
  if (/developer|engineer|frontend|backend|full[\s-]?stack|devops|software|data|qa|tester|ui|ux|architect/.test(t)) {
    return 'Information Technology';
  }
  if (/finance|accountant|audit|tax|analyst|cfo/.test(t)) return 'Finance & Accounting';
  if (/hr|human\s+resource|recruit|talent|payroll/.test(t)) return 'Human Resources';
  if (/nurse|doctor|medical|pharma|health/.test(t)) return 'Healthcare';
  if (/civil|construction|site\s+engineer|project\s+manager/.test(t)) return 'Construction & Infrastructure';
  return '';
}

function normalizeNationality(raw, country) {
  const s = String(raw || '').trim();
  if (/^indian\b/i.test(s)) return 'Indian';
  if (s) return s;
  return country === 'India' ? 'Indian' : '';
}

function normalizeEmploymentType(raw) {
  const s = String(raw || '').toLowerCase();
  if (/part[\s-]?time/.test(s)) return 'Part Time';
  if (/contract/.test(s)) return 'Contract';
  if (/intern/.test(s)) return 'Internship';
  if (/freelance/.test(s)) return 'Freelance';
  if (/full[\s-]?time/.test(s)) return 'Full Time';
  return 'Full Time';
}

function normalizePriority(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s.startsWith('high') || s.startsWith('urgent')) return 'High';
  if (s.startsWith('low')) return 'Low';
  return 'Medium';
}

export function buildStructuredJdHtml(data) {
  const parts = [];
  if (data.jobTitle) parts.push(`<h2>${escapeHtml(data.jobTitle)}</h2>`);
  if (data.jobSummary) parts.push(`<h3>Job Overview</h3><p>${escapeHtml(data.jobSummary)}</p>`);
  const listHtml = (text) => {
    const items = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
    return items.length ? `<ul>${items.map((i) => `<li>${escapeHtml(i)}</li>`).join('')}</ul>` : '';
  };
  if (data.keyResponsibilitiesText) parts.push(`<h3>Key Responsibilities</h3>${listHtml(data.keyResponsibilitiesText)}`);
  if (data.qualificationsExperienceText) parts.push(`<h3>Preferred Education / Qualifications</h3>${listHtml(data.qualificationsExperienceText)}`);
  if (data.candidateRequirementsText) parts.push(`<h3>Candidate Requirements</h3>${listHtml(data.candidateRequirementsText)}`);
  if (data.compensationBenefitsText) parts.push(`<h3>Compensation & Benefits</h3>${listHtml(data.compensationBenefitsText)}`);
  if (data.skills?.length) parts.push(`<h3>Skills</h3><ul>${data.skills.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ul>`);
  if (Array.isArray(data.additionalSections)) {
    for (const sec of data.additionalSections) {
      if (!sec?.title || !sec?.bodyText) continue;
      parts.push(`<h3>${escapeHtml(sec.title)}</h3>${listHtml(sec.bodyText)}`);
    }
  }
  return parts.join('');
}

/**
 * Full deterministic extraction engine — works offline with zero LLM calls.
 */
export function extractJobWithDeterministicEngine(rawInput) {
  const normalized = normalizeJdIntoStructuredLines(rawInput);
  if (!normalized) {
    return null;
  }

  const { core, extra } = parseSectionsFromNormalized(normalized);
  const jobTitle = extractTitle(normalized);
  const companyName = getLabelValue(normalized, ['Organization Name', 'Company Name', 'Employer', 'Company', 'Client']);
  const openingsRaw = getLabelValue(normalized, ['Number of Positions', 'No of Positions', 'No. of Positions', 'Number of Openings', 'Openings', 'Vacancies']);
  const numberOfOpenings = (openingsRaw.match(/\d+/) || [])[0] || '1';
  const priority = normalizePriority(getLabelValue(normalized, ['Priority']));
  const loc = extractLocation(normalized);
  const nationality = normalizeNationality(getLabelValue(normalized, ['Nationality']), loc.country);
  const employmentType = normalizeEmploymentType(getLabelValue(normalized, ['Employment Type', 'Job Type']));
  const targetHireDate = extractDateIso(normalized);
  const exp = extractExperience(normalized, core.experience);
  const salary = extractSalary(normalized);
  const industryType = inferIndustry(jobTitle, getLabelValue(normalized, ['Industry Type', 'Industry', 'Sector']));

  const keyResponsibilitiesText = splitToBulletLines(core.responsibilities).join('\n');
  const qualLines = [
    ...splitToBulletLines(core.qualifications),
    ...splitToBulletLines(core.experience),
  ];
  const qualificationsExperienceText = [...new Set(qualLines)].join('\n');
  const candidateRequirementsText = splitToBulletLines(core.candidateRequirements).join('\n');
  const compensationBenefitsText = splitToBulletLines(core.benefits).join('\n');
  const languages = extractLanguages(core.languages);
  const skillsBlock =
    getLabelValue(normalized, ['Required Skills', 'Key Skills', 'Tech Stack', 'Skills']) ||
    core.skills ||
    '';
  const skills = extractSkills(skillsBlock, normalized);
  const aboutCompany = String(core.aboutCompany || '').replace(/\s+/g, ' ').trim();
  const jobSummary = String(core.overview || '').replace(/\s+/g, ' ').trim();

  const eduMatch = qualificationsExperienceText.match(
    /\b(B\.?\s*Tech|M\.?\s*Tech|B\.?\s*E\.?|MBA|Bachelor(?:'s)?(?:\s+degree)?|Master(?:'s)?(?:\s+degree)?|Diploma)[^.\n]*/i,
  );
  const educationalQualification = eduMatch ? eduMatch[0].trim() : '';

  const additionalSections = extra.map((sec) => ({
    title: sec.title,
    bodyText: splitToBulletLines(sec.bodyText).join('\n'),
  })).filter((sec) => sec.title && sec.bodyText);

  const result = {
    nationality,
    jobTitle,
    priority,
    companyName,
    numberOfOpenings,
    country: loc.country,
    state: loc.state,
    city: loc.city,
    industryType,
    employmentType,
    targetHireDate,
    minExperience: exp.min,
    maxExperience: exp.max,
    payRangeMin: salary.payRangeMin,
    payRangeMax: salary.payRangeMax,
    salaryCurrency: salary.salaryCurrency,
    salaryInput: salary.salaryInput,
    jobLocation: loc.jobLocation,
    jobLocationType: loc.workMode,
    jobType: employmentType,
    languages,
    skills,
    jobSummary,
    keyResponsibilitiesText,
    qualificationsExperienceText,
    candidateRequirementsText,
    compensationBenefitsText,
    educationalQualification,
    educationalSpecialization: '',
    aboutCompany,
    additionalSections,
    jobDescriptionHtml: '',
  };

  result.jobDescriptionHtml = buildStructuredJdHtml(result);
  return result;
}
