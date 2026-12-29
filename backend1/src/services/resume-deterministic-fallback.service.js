/**
 * Phase 1 deterministic (non-AI) CV extraction fallback.
 *
 * Mirrors the exact schema returned by `cv-extraction-schema.js` (`emptyExtraction()`)
 * so candidates can ALWAYS complete CV upload and profile creation even when
 * OpenAI, Mistral, Gemini, or Anthropic keys are invalid (401), quota-limited (429),
 * timing out, or offline.
 *
 * Multilingual: English, French (incl. Cameroon/XAF/+237), Spanish, German, Italian, Portuguese.
 */

const { emptyExtraction, isKnownLanguage } = require('./cv-extraction-schema');
const { normalizePersonalInformation, extractNameFromResumeText } = require('../utils/person-name.util');
const { isJunkPortfolioUrl } = require('../utils/portfolioLinkFilter.util');

const MONTH_MAP = {
  jan: 1, january: 1, janv: 1, janvier: 1, ene: 1, enero: 1, gen: 1,
  feb: 2, february: 2, fev: 2, 'fév': 2, fevrier: 2, 'février': 2,
  mar: 3, march: 3, mars: 3, marzo: 3,
  apr: 4, april: 4, avr: 4, avril: 4, abr: 4, abril: 4,
  may: 5, mai: 5, mayo: 5,
  jun: 6, june: 6, juin: 6, junio: 6,
  jul: 7, july: 7, juil: 7, juillet: 7, julio: 7,
  aug: 8, august: 8, aout: 8, 'août': 8, ago: 8, agosto: 8,
  sep: 9, sept: 9, september: 9, septembre: 9,
  oct: 10, october: 10, octobre: 10, octubre: 10,
  nov: 11, november: 11, novembre: 11, noviembre: 11,
  dec: 12, december: 12, 'déc': 12, decembre: 12, 'décembre': 12, dic: 12, diciembre: 12,
};

const PRESENT_RX = /\b(?:present|current|ongoing|now|till\s+date|to\s+date|pr[eé]sent|actuel(?:lement)?|aujourd'hui|en\s+cours|actualidad|actual|heute|attuale)\b/i;

const SECTION_PATTERNS = [
  ['summary', /^(?:professional\s+summary|executive\s+summary|career\s+summary|summary|profile|professional\s+profile|about(?:\s+me)?|objective|career\s+objective|profil(?:\s+professionnel)?|[aà]\s+propos|r[eé]sum[eé](?:\s+professionnel)?|objectif|perfil(?:\s+profesional)?|resumen(?:\s+profesional)?|über\s+mich|profilo)\s*:?$/iu],
  ['experience', /^(?:work\s+experience|professional\s+experience|employment(?:\s+history)?|experience|career\s+history|exp[eé]riences?(?:\s+professionnelles?)?|parcours\s+professionnel|experiencia(?:\s+(?:laboral|profesional))?|berufserfahrung|werdegang|esperienza(?:\s+(?:lavorativa|professionale))?|experi[eê]ncia(?:\s+profissional)?)\s*:?$/iu],
  ['internships', /^(?:internships?|stages?(?:\s+professionnels?)?|pr[aá]cticas|praktikum)\s*:?$/iu],
  ['education', /^(?:education(?:al\s+background|\s+qualifications)?|academic(?:\s+background|\s+qualifications|\s+profile)?|academics|qualifications?|formation(?:s)?(?:\s+acad[eé]mique)?|[eé]tudes|dipl[oô]mes|educaci[oó]n|formaci[oó]n|estudios|ausbildung|istruzione|forma[cç][aã]o)\s*:?$/iu],
  ['skills', /^(?:technical\s+skills|core\s+skills|key\s+skills|core\s+competencies|competencies|skills(?:\s*(?:&|and)\s*tools|\s*(?:&|and)\s*competencies)?|technologies|tech\s+stack|comp[eé]tences?(?:\s+(?:techniques?|cl[eé]s?|professionnelles?|connexes?))?|savoir[\s-]faire|habilidades|competencias|kenntnisse|f[aä]higkeiten|competenze|conhecimentos)\s*:?$/iu],
  ['languages', /^(?:languages?(?:\s+known|\s*(?:&|and)\s*proficiency)?|spoken\s+languages|langues(?:\s+parl[eé]es)?|idiomas|sprachen|lingue)\s*:?$/iu],
  ['certifications', /^(?:certifications?(?:\s*(?:&|and)\s*licenses?)?|licenses?(?:\s*(?:&|and)\s*certifications?)?|certificates?|certificats?|certifications?\s+et\s+formations?|certificaciones|zertifikate|certificazioni)\s*:?$/iu],
  ['awards', /^(?:honou?rs?\s*(?:&|and)\s*awards?|awards?(?:\s*(?:&|and)\s*achievements?)?|achievements?|accomplishments?|distinctions?|prix(?:\s+et\s+distinctions?)?|logros|premios|auszeichnungen)\s*:?$/iu],
  ['projects', /^(?:projects?|key\s+projects?|personal\s+projects?|academic\s+projects?|projets?(?:\s+r[eé]alis[eé]s?)?|proyectos|projekte|progetti)\s*:?$/iu],
  ['references', /^(?:references?|referees?|r[eé]f[eé]rences?|referencias)\s*:?$/iu],
  ['contact', /^(?:contact(?:\s+information|\s+details)?|personal\s+(?:details|information)|coordonn[eé]es|donn[eé]es\s+personnelles|datos\s+personales|informaci[oó]n\s+personal)\s*:?$/iu],
];

const SKILL_KEYWORDS = [
  'JavaScript', 'TypeScript', 'Python', 'Java', 'C++', 'C#', 'Go', 'PHP', 'Ruby', 'Swift', 'Kotlin', 'Scala', 'MATLAB',
  'React', 'React Native', 'Next.js', 'Vue.js', 'Angular', 'Node.js', 'Express.js', 'NestJS', 'Django', 'Flask', 'FastAPI', 'Spring Boot', 'Laravel', 'Symfony', 'ASP.NET',
  'HTML', 'CSS', 'Tailwind CSS', 'Bootstrap', 'Redux', 'GraphQL', 'REST API', 'Microservices', 'WordPress', 'Flutter',
  'SQL', 'MySQL', 'PostgreSQL', 'MongoDB', 'Redis', 'Elasticsearch', 'Oracle', 'SQLite', 'Firebase', 'Prisma', 'SQL Server',
  'Power BI', 'Tableau', 'Excel', 'MS Excel', 'Machine Learning', 'Deep Learning', 'NLP', 'TensorFlow', 'PyTorch', 'Scikit-learn', 'Pandas', 'NumPy', 'ETL', 'Data Analysis',
  'AWS', 'Azure', 'GCP', 'Google Cloud', 'Docker', 'Kubernetes', 'Terraform', 'Ansible', 'Jenkins', 'GitHub Actions', 'GitLab CI', 'CI/CD', 'Linux', 'Nginx', 'Git', 'Jira', 'DevOps', 'Cybersecurity',
  'Selenium', 'Cypress', 'Playwright', 'Jest', 'Postman', 'QA', 'Testing',
  'Figma', 'Photoshop', 'Illustrator', 'Canva', 'UI/UX', 'Product Management', 'Project Management', 'Agile', 'Scrum', 'MS Office', 'PowerPoint', 'MS Word',
  'Sales Management', 'Business Development', 'Lead Generation', 'Client Acquisition', 'CRM', 'Salesforce', 'HubSpot', 'Zoho', 'SAP', 'Odoo', 'Negotiation',
  'Digital Marketing', 'SEO', 'SEM', 'Google Analytics', 'Google Ads', 'Social Media Marketing', 'Content Marketing', 'Copywriting',
  'Accounting', 'Comptabilité', 'Financial Analysis', 'Financial Reporting', 'Budgeting', 'Forecasting', 'Auditing', 'Audit', 'Taxation', 'Fiscalité', 'Payroll', 'Paie', 'OHADA', 'SYSCOHADA', 'IFRS', 'GAAP', 'Tally', 'QuickBooks', 'Sage', 'Xero', 'Treasury', 'DSF', 'CNPS', 'IRPP', 'Bank Reconciliation', 'Accounts Payable', 'Accounts Receivable',
  'Recruitment', 'Talent Acquisition', 'HR Management', 'Onboarding', 'Employee Relations', 'Performance Management', 'HRIS', 'Workday', 'Customer Service',
  'Supply Chain', 'Logistics', 'Logistique', 'Procurement', 'Inventory Management', 'Operations Management', 'Quality Control', 'ISO 9001', 'HSE', 'Six Sigma',
  'AutoCAD', 'SolidWorks', 'PLC', 'SCADA', 'HVAC', 'Electrical Engineering', 'Mechanical Engineering', 'Civil Engineering',
  'Maintenance', 'Mécanique', 'Électricité', 'Diagnostic', 'Sécurité', 'Gestion de projet', 'Communication', 'Leadership', 'Teamwork', 'Problem Solving',
];

const KNOWN_CITIES = [
  { city: 'Douala', country: 'Cameroon', rx: /(?<![A-Za-zÀ-ÿ])douala(?![A-Za-zÀ-ÿ])/i },
  { city: 'Yaoundé', country: 'Cameroon', rx: /(?<![A-Za-zÀ-ÿ])yaound[eé](?![A-Za-zÀ-ÿ])/i },
  { city: 'Bafoussam', country: 'Cameroon', rx: /(?<![A-Za-zÀ-ÿ])bafoussam(?![A-Za-zÀ-ÿ])/i },
  { city: 'Garoua', country: 'Cameroon', rx: /(?<![A-Za-zÀ-ÿ])garoua(?![A-Za-zÀ-ÿ])/i },
  { city: 'Bamenda', country: 'Cameroon', rx: /(?<![A-Za-zÀ-ÿ])bamenda(?![A-Za-zÀ-ÿ])/i },
  { city: 'Limbe', country: 'Cameroon', rx: /(?<![A-Za-zÀ-ÿ])limbe(?![A-Za-zÀ-ÿ])/i },
  { city: 'Buea', country: 'Cameroon', rx: /(?<![A-Za-zÀ-ÿ])buea(?![A-Za-zÀ-ÿ])/i },
  { city: 'Kribi', country: 'Cameroon', rx: /(?<![A-Za-zÀ-ÿ])kribi(?![A-Za-zÀ-ÿ])/i },
  { city: 'Bengaluru', country: 'India', rx: /\b(?:bengaluru|bangalore)\b/i },
  { city: 'Mumbai', country: 'India', rx: /\bmumbai\b/i },
  { city: 'Navi Mumbai', country: 'India', rx: /\bnavi\s+mumbai\b/i },
  { city: 'Pune', country: 'India', rx: /\bpune\b/i },
  { city: 'Delhi', country: 'India', rx: /\b(?:new\s+)?delhi\b/i },
  { city: 'Noida', country: 'India', rx: /\bnoida\b/i },
  { city: 'Gurugram', country: 'India', rx: /\b(?:gurugram|gurgaon)\b/i },
  { city: 'Hyderabad', country: 'India', rx: /\bhyderabad\b/i },
  { city: 'Chennai', country: 'India', rx: /\bchennai\b/i },
  { city: 'Kolkata', country: 'India', rx: /\bkolkata\b/i },
  { city: 'Ahmedabad', country: 'India', rx: /\bahmedabad\b/i },
  { city: 'Paris', country: 'France', rx: /\bparis\b/i },
  { city: 'Lyon', country: 'France', rx: /\blyon\b/i },
  { city: 'London', country: 'United Kingdom', rx: /\blondon\b/i },
  { city: 'Dubai', country: 'UAE', rx: /\bdubai\b/i },
  { city: 'Singapore', country: 'Singapore', rx: /\bsingapore\b/i },
  { city: 'Lagos', country: 'Nigeria', rx: /\blagos\b/i },
  { city: 'Abuja', country: 'Nigeria', rx: /\babuja\b/i },
  { city: 'Nairobi', country: 'Kenya', rx: /\bnairobi\b/i },
  { city: 'Accra', country: 'Ghana', rx: /\baccra\b/i },
  { city: 'Abidjan', country: 'Ivory Coast', rx: /\babidjan\b/i },
  { city: 'Dakar', country: 'Senegal', rx: /\bdakar\b/i },
  { city: 'Madrid', country: 'Spain', rx: /\bmadrid\b/i },
  { city: 'Berlin', country: 'Germany', rx: /\bberlin\b/i },
  { city: 'Toronto', country: 'Canada', rx: /\btoronto\b/i },
  { city: 'Montreal', country: 'Canada', rx: /(?<![A-Za-zÀ-ÿ])montr[eé]al(?![A-Za-zÀ-ÿ])/i },
  { city: 'New York', country: 'United States', rx: /\bnew\s+york\b/i },
];

const KNOWN_COUNTRIES = [
  ['Cameroon', /\b(?:cameroon|cameroun)\b/i],
  ['India', /\bindia\b/i],
  ['France', /\bfrance\b/i],
  ['United Kingdom', /\b(?:united\s+kingdom|uk|england)\b/i],
  ['United States', /\b(?:united\s+states|usa)\b/i],
  ['Canada', /\bcanada\b/i],
  ['UAE', /\b(?:uae|united\s+arab\s+emirates)\b/i],
  ['Nigeria', /\bnigeria\b/i],
  ['Kenya', /\bkenya\b/i],
  ['Ghana', /\bghana\b/i],
  ['Senegal', /(?<![A-Za-zÀ-ÿ])s[eé]n[eé]gal(?![A-Za-zÀ-ÿ])/i],
  ['Ivory Coast', /(?<![A-Za-zÀ-ÿ])(?:ivory\s+coast|c[oô]te\s+d['’]ivoire)(?![A-Za-zÀ-ÿ])/i],
  ['Chad', /\b(?:chad|tchad)\b/i],
  ['Gabon', /\bgabon\b/i],
  ['Spain', /(?<![A-Za-zÀ-ÿ])(?:spain|espa[nñ]a)(?![A-Za-zÀ-ÿ])/i],
  ['Germany', /\b(?:germany|deutschland)\b/i],
];

const LANGUAGES_LIST = [
  ['English', /\b(?:english|anglais|ingl[eé]s)\b/i],
  ['French', /(?<![A-Za-zÀ-ÿ])(?:french|fran[cç]ais|franc[eé]s)(?![A-Za-zÀ-ÿ])/i],
  ['Spanish', /(?<![A-Za-zÀ-ÿ])(?:spanish|espagnol|espa[nñ]ol)(?![A-Za-zÀ-ÿ])/i],
  ['German', /\b(?:german|allemand|deutsch)\b/i],
  ['Arabic', /\b(?:arabic|arabe)\b/i],
  ['Hindi', /\bhindi\b/i],
  ['Portuguese', /\b(?:portuguese|portugais|portugu[eê]s)\b/i],
  ['Italian', /\b(?:italian|italien|italiano)\b/i],
  ['Mandarin', /\b(?:mandarin|chinese|chinois)\b/i],
  ['Swahili', /\bswahili\b/i],
  ['Tamil', /\btamil\b/i],
  ['Telugu', /\btelugu\b/i],
  ['Kannada', /\bkannada\b/i],
  ['Marathi', /\bmarathi\b/i],
  ['Bengali', /\bbengali\b/i],
  ['Gujarati', /\bgujarati\b/i],
  ['Punjabi', /\bpunjabi\b/i],
  ['Malayalam', /\bmalayalam\b/i],
  ['Urdu', /\burdu\b/i],
  ['Pidgin', /\bpidgin\b/i],
  ['Duala', /\bduala\b/i],
  ['Ewondo', /\bewondo\b/i],
];

const DEGREE_RX = /\b(?:ph\.?\s*d|doctorate|doctorat|m\.?\s*tech|m\.?\s*sc|mba|mca|m\.?\s*com|m\.?\s*a\.?|master(?:'s|\s+of|\s+in|\s+en)?|b\.?\s*tech|b\.?\s*e\.?|b\.?\s*sc|b\.?\s*com|b\.?\s*a\.?|bca|bba|bachelor(?:'s|\s+of|\s+in)?|pgdm|diploma|dipl[oô]me|licence(?:\s+professionnelle)?|bts|dut|baccalaur[eé]at|bac\s*\+\s*\d|ing[eé]nieur|licenciatura|maestr[ií]a|ausbildung|hsc|ssc|12th|10th)\b/i;
const INSTITUTION_RX = /\b(?:university|universit[eé]|universidad|college|institute|institut|instituto|school|lyc[eé]e|[eé]cole|academy|polytechnic|iit|nit|iim|vit|srm|escuela)\b/i;
const DATE_RANGE_RX = /((?:(?:jan(?:uary)?|janv|feb(?:ruary)?|f[eé]v(?:rier)?|mar(?:ch|s)?|apr(?:il)?|avr(?:il)?|may|mai|jun(?:e|in)?|ju(?:l(?:y)?|il(?:let)?)|aug(?:ust)?|ao[uû]t|sep(?:t(?:ember|embre)?)?|oct(?:ober|obre)?|nov(?:ember|embre)?|dec(?:ember)?|d[eé]c(?:embre)?|ene(?:ro)?|abr(?:il)?|ago(?:sto)?|dic(?:iembre)?)\.?\s+)?(?:19|20)\d{2}|\b\d{1,2}\s*\/\s*(?:19|20)\d{2})\s*(?:[-–—~]|to|à|a|al|bis)\s*((?:(?:jan(?:uary)?|janv|feb(?:ruary)?|f[eé]v(?:rier)?|mar(?:ch|s)?|apr(?:il)?|avr(?:il)?|may|mai|jun(?:e|in)?|ju(?:l(?:y)?|il(?:let)?)|aug(?:ust)?|ao[uû]t|sep(?:t(?:ember|embre)?)?|oct(?:ober|obre)?|nov(?:ember|embre)?|dec(?:ember)?|d[eé]c(?:embre)?|ene(?:ro)?|abr(?:il)?|ago(?:sto)?|dic(?:iembre)?)\.?\s+)?(?:19|20)\d{2}|\b\d{1,2}\s*\/\s*(?:19|20)\d{2}|present|current|ongoing|now|till\s+date|to\s+date|pr[eé]sent|actuel(?:lement)?|en\s+cours|actualidad|actual|heute|attuale)/i;
const JOB_ROLE_HINT_RX = /\b(?:engineer|developer|architect|manager|lead|director|head|analyst|consultant|designer|specialist|coordinator|executive|officer|admin|accountant|comptable|auditor|auditeur|recruiter|hr|sales|marketing|intern|stagiaire|assistant|supervisor|technician|technicien|ing[eé]nieur|d[eé]veloppeur|chef\s+de\s+projet|responsable|directeur|charg[eé]|analyste|associate|qa|tester|devops)\b/i;

function escRx(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanBullet(line) {
  return String(line || '').replace(/^[\s•·▪▸►◦‣\-*–—]+/, '').trim();
}

function toIsoDate(token, isEnd) {
  const t = String(token || '').trim().toLowerCase();
  if (!t) return null;
  if (isEnd && PRESENT_RX.test(t)) return null;
  const slash = t.match(/\b(\d{1,2})\s*\/\s*((?:19|20)\d{2})\b/);
  if (slash) {
    const mm = String(Math.min(12, Math.max(1, Number(slash[1])))).padStart(2, '0');
    return `${slash[2]}-${mm}-01`;
  }
  const ym = t.match(/\b((?:19|20)\d{2})\b/);
  if (!ym) return null;
  let month = isEnd ? 12 : 1;
  for (const [k, v] of Object.entries(MONTH_MAP)) {
    if (new RegExp(`(?<![A-Za-zÀ-ÿ])${escRx(k)}\\.?(?![A-Za-zÀ-ÿ])`, 'i').test(t)) {
      month = v;
      break;
    }
  }
  return `${ym[1]}-${String(month).padStart(2, '0')}-01`;
}

function parseSections(text) {
  const sections = { header: [] };
  let cur = 'header';
  for (const raw of String(text || '').replace(/\r/g, '\n').split('\n')) {
    const t = raw.trim();
    if (!t) {
      if (sections[cur].length) sections[cur].push('');
      continue;
    }
    const cand = t.replace(/^[\s#*=_\-—–:•]+|[\s#*=_\-—–:•]+$/g, '').trim();
    let hit = null;
    if (cand.length >= 3 && cand.length <= 45) {
      for (const [key, rx] of SECTION_PATTERNS) {
        if (rx.test(cand)) {
          hit = key;
          break;
        }
      }
    }
    if (hit) {
      cur = hit;
      if (!sections[cur]) sections[cur] = [];
      continue;
    }
    sections[cur].push(t);
  }
  const out = {};
  for (const [k, arr] of Object.entries(sections)) {
    out[k] = arr.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  return out;
}

function mapProficiencyLevel(rawText) {
  const s = String(rawText || '').toLowerCase();
  if (/native|mother\s+tongue|langue\s+maternelle|natif|nativo|bilingual|bilingue|biling[uü]e|c2/.test(s)) {
    return 'NATIVE';
  }
  if (/fluent|courant|fluido|advanced|avanc[eé]|avanzado|professional|ma[iî]trise|c1|b2/.test(s)) {
    return 'ADVANCED';
  }
  if (/basic|beginner|elementary|notions?|d[eé]butant|b[aá]sico|a1|a2/.test(s)) {
    return 'BEGINNER';
  }
  return 'INTERMEDIATE';
}

function inferEducationLevel(degree) {
  const d = String(degree || '').toLowerCase();
  if (/ph\.?\s*d|doctor/.test(d)) return 'Doctorate';
  if (/m\.?\s*tech|m\.?\s*sc|mba|mca|m\.?\s*com|master|pgdm|maestr/.test(d)) return "Master's";
  if (/b\.?\s*tech|b\.?\s*e\.?|b\.?\s*sc|b\.?\s*com|b\.?\s*a\.?|bca|bba|bachelor|licence|ing[eé]nieur|licenciatura/.test(d)) {
    return "Bachelor's";
  }
  if (/diploma|dipl[oô]me|bts|dut/.test(d)) return 'Diploma';
  if (/baccalaur|hsc|ssc|12th|10th/.test(d)) return 'High School';
  return '';
}

function extractPhoneAndCode(text) {
  const pushValid = (raw) => {
    const s = String(raw || '').replace(/[\u00a0\t]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s || /^(?:19|20)\d{2}\s*[-–—/.\s]\s*(?:19|20)\d{2}$/.test(s)) return null;
    const digits = s.replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15) return null;
    if (/^(\d)\1+$/.test(digits)) return null;
    const ccMatch = s.match(/^(\+\d{1,3})\b/);
    return { phoneNumber: s, countryCode: ccMatch ? ccMatch[1] : null };
  };

  const labeled = text.match(
    /(?:phone|tel|t[eé]l[eé]phone|telephone|mobile|mob|whatsapp|m[oó]vil)\s*[:#.\-]?\s*(\+?\d[\d\s().\-]{6,18}\d)/i
  );
  if (labeled) {
    const ok = pushValid(labeled[1]);
    if (ok) return ok;
  }
  for (const m of text.matchAll(/\+\d{1,3}[\s().\-]?\d(?:[\d\s().\-]{6,16}\d)/g)) {
    const ok = pushValid(m[0]);
    if (ok) return ok;
  }
  for (const m of text.matchAll(/\b(?:0|\(?0\d{1,3}\)?)?\d(?:[\s.\-]?\d){7,11}\b/g)) {
    const ok = pushValid(m[0]);
    if (ok) return ok;
  }
  return { phoneNumber: null, countryCode: null };
}

function extractNameMultilingual(text) {
  const fromUtil = extractNameFromResumeText(text);
  if (fromUtil) return fromUtil;
  for (const line of String(text || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 12)) {
    if (line.length < 3 || line.length > 70) continue;
    if (/[@\d]|https?:\/\//i.test(line)) continue;
    if (/^(?:curriculum|vitae|resume|r[eé]sum[eé]|cv|profil|profile|summary|contact|coordonn[eé]es|exp[eé]rience|formation)/i.test(line)) {
      continue;
    }
    const label = line.match(/^(?:nom\s+complet|nom\s+et\s+pr[eé]nom|pr[eé]nom\s+et\s+nom|nom|nombre)\s*[:\-]\s*(.+)$/i);
    if (label && label[1].trim().split(/\s+/).length >= 2) {
      return label[1].trim();
    }
    const words = line.split(/\s+/);
    if (words.length >= 2 && words.length <= 5 && /^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ.'\-\s]+$/.test(line) && !JOB_ROLE_HINT_RX.test(line)) {
      return line;
    }
  }
  return null;
}

let cachedSkillScanner = null;
function getSkillScanner() {
  if (cachedSkillScanner) return cachedSkillScanner;
  const map = new Map();
  const sorted = [...SKILL_KEYWORDS].sort((a, b) => b.length - a.length);
  const parts = [];
  for (const s of sorted) {
    const k = s.toLowerCase();
    if (!map.has(k)) map.set(k, s);
    parts.push(escRx(s));
  }
  cachedSkillScanner = {
    rx: new RegExp(`(?<![A-Za-zÀ-ÿ0-9])(?:${parts.join('|')})(?![A-Za-zÀ-ÿ0-9])`, 'giu'),
    map,
  };
  return cachedSkillScanner;
}

function extractSkills(fullText, skillsText) {
  const out = [];
  const seen = new Set();
  const push = (raw) => {
    const name = cleanBullet(raw)
      .replace(/^[A-Za-zÀ-ÿ &/\-]{2,26}:\s*/, '')
      .replace(/\s*\([^)]{1,25}\)\s*$/g, '')
      .replace(/[.,;:]+$/, '')
      .trim();
    if (!name || name.length < 2 || name.length > 42) return;
    if (/^\d+$/.test(name) || /@|https?:\/\//i.test(name)) return;
    if (name.split(/\s+/).length > 5) return;
    if (isKnownLanguage(name)) return;
    if (/^(?:skills?|comp[eé]tences?|tools?|none|n\/a|languages?|langues)$/i.test(name)) return;
    const key = name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ name, proficiency: 'INTERMEDIATE', category: 'Hard Skills' });
  };

  if (skillsText) {
    for (const line of skillsText.split('\n')) {
      const cleaned = cleanBullet(line).replace(/^[A-Za-zÀ-ÿ &/\-]{2,26}:\s*/, '');
      for (const part of cleaned.split(/[,;|•·\/]+(?:\s+)?/)) {
        if (out.length >= 25) break;
        push(part);
      }
      if (out.length >= 25) break;
    }
  }
  if (out.length < 25) {
    const { rx, map } = getSkillScanner();
    rx.lastIndex = 0;
    let m;
    while ((m = rx.exec(fullText)) !== null && out.length < 25) {
      const k = m[0].toLowerCase();
      if (seen.has(k) || isKnownLanguage(k)) continue;
      seen.add(k);
      out.push({ name: map.get(k) || m[0], proficiency: 'INTERMEDIATE', category: 'Hard Skills' });
    }
  }
  return out;
}

function extractLanguages(langText, fullText) {
  const rows = [];
  const seen = new Set();
  const scan = (block) => {
    for (const piece of String(block || '').split(/\n|[,;|•·]/)) {
      const clean = cleanBullet(piece);
      if (!clean || clean.length > 80) continue;
      for (const [name, rx] of LANGUAGES_LIST) {
        if (!rx.test(clean)) continue;
        const k = name.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        rows.push({
          name,
          proficiency: mapProficiencyLevel(clean),
          speak: true,
          read: true,
          write: true,
        });
      }
    }
  };
  if (langText) scan(langText);
  if (!rows.length) {
    const m = fullText.match(/(?:languages?|langues|idiomas)\s*[:\-]\s*([^\n]{3,120})/i);
    if (m) scan(m[1]);
  }
  return rows;
}

function extractEducation(eduText, fullText) {
  const out = [];
  const seen = new Set();
  const parseBlock = (block) => {
    const lines = String(block || '').split('\n').map(cleanBullet).filter(Boolean);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (line.length < 3 || line.length > 180) continue;
      const isDeg = DEGREE_RX.test(line);
      const isInst = INSTITUTION_RX.test(line);
      if (!isDeg && !isInst) continue;
      let degree = '';
      let institution = '';
      let startYear = null;
      let endYear = null;
      let grade = null;
      const segs = line.split(/\s*(?:\||—|–| - |,)\s*/).map((s) => s.trim()).filter(Boolean);
      for (const seg of segs) {
        const rm = seg.match(DATE_RANGE_RX);
        if (rm) {
          const sy = rm[1].match(/(?:19|20)\d{2}/);
          const ey = rm[2].match(/(?:19|20)\d{2}/);
          if (sy) startYear = Number(sy[0]);
          if (ey) endYear = Number(ey[0]);
          continue;
        }
        const gm = seg.match(/\b(?:cgpa|gpa|grade|percentage|mention)\s*[:\-]?\s*([A-Za-z0-9.%/+\s]{1,16})/i);
        if (gm && !grade) {
          grade = gm[1].trim();
          continue;
        }
        if (INSTITUTION_RX.test(seg) && !institution) institution = seg.replace(DATE_RANGE_RX, '').trim();
        else if (DEGREE_RX.test(seg) && !degree) degree = seg.replace(DATE_RANGE_RX, '').trim();
      }
      if (!degree && isDeg) degree = line.replace(DATE_RANGE_RX, '').trim();
      if (!institution && isInst) institution = line.replace(DATE_RANGE_RX, '').trim();
      if (!endYear) {
        const rm = line.match(DATE_RANGE_RX);
        if (rm) {
          const sy = rm[1].match(/(?:19|20)\d{2}/);
          const ey = rm[2].match(/(?:19|20)\d{2}/);
          if (sy && !startYear) startYear = Number(sy[0]);
          if (ey) endYear = Number(ey[0]);
        } else {
          const yr = line.match(/\b((?:19|20)\d{2})\b/);
          if (yr) endYear = Number(yr[1]);
        }
      }
      const key = `${degree.toLowerCase()}|${institution.toLowerCase()}`;
      if ((!degree && !institution) || seen.has(key)) continue;
      seen.add(key);
      out.push({
        educationLevel: inferEducationLevel(degree) || null,
        degree: degree || null,
        institution: institution || null,
        location: null,
        specialization: null,
        startYear,
        startMonth: null,
        endYear,
        endMonth: null,
        isOngoing: false,
        grade,
        modeOfStudy: null,
        courseDuration: null,
        description: null,
      });
      if (out.length >= 6) break;
    }
  };
  if (eduText) parseBlock(eduText);
  if (!out.length) {
    const lines = fullText.split('\n').filter((l) => DEGREE_RX.test(l) && l.trim().length <= 140).slice(0, 10).join('\n');
    if (lines) parseBlock(lines);
  }
  return out;
}

function splitRoleCompany(raw) {
  const cleaned = cleanBullet(raw).replace(DATE_RANGE_RX, '').replace(/\(\s*\)/g, '').replace(/[\s|,\-–—]+$/g, '').trim();
  if (!cleaned) return { jobTitle: '', company: '' };
  const atMatch = cleaned.match(/^(.{2,65}?)\s+(?:at|chez|en|@)\s+(.{2,70})$/i);
  if (atMatch) return { jobTitle: atMatch[1].trim(), company: atMatch[2].trim() };
  const parts = cleaned.split(/\s*(?:\||—|–| - )\s*/).map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2) {
    if (!JOB_ROLE_HINT_RX.test(parts[0]) && JOB_ROLE_HINT_RX.test(parts[1])) {
      return { jobTitle: parts[1], company: parts[0] };
    }
    return { jobTitle: parts[0], company: parts[1] };
  }
  return JOB_ROLE_HINT_RX.test(cleaned) ? { jobTitle: cleaned, company: '' } : { jobTitle: '', company: cleaned };
}

function extractWorkExperience(expText) {
  if (!expText) return [];
  const entries = [];
  const lines = expText.split('\n').map((l) => l.trim()).filter(Boolean);
  let cur = null;
  const flush = () => {
    if (!cur) return;
    entries.push({
      jobTitle: cur.jobTitle || null,
      company: cur.company || null,
      employmentType: null,
      industry: null,
      numberOfReportees: null,
      startDate: cur.startDate || null,
      endDate: cur.endDate || null,
      currentlyWorking: Boolean(cur.currentlyWorking),
      workLocation: null,
      workMode: null,
      companyProfile: null,
      companyTurnover: null,
      responsibilities: cur.bullets.length ? cur.bullets.join('\n') : null,
      achievements: null,
      workSkills: [],
    });
  };
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const isBullet = /^[•·▪▸►◦‣\-*]\s+/.test(raw);
    const line = cleanBullet(raw);
    const dm = !isBullet ? line.match(DATE_RANGE_RX) : null;
    if (dm && line.length <= 150) {
      const startDate = toIsoDate(dm[1], false);
      const currentlyWorking = PRESENT_RX.test(dm[2]);
      const endDate = currentlyWorking ? null : toIsoDate(dm[2], true);
      const without = line.replace(DATE_RANGE_RX, '').replace(/[()]/g, '').trim();
      let { jobTitle, company } = splitRoleCompany(without);
      if (!jobTitle && !company && lines[i - 1] && !/^[•·▪▸►◦‣\-*]\s+/.test(lines[i - 1])) {
        ({ jobTitle, company } = splitRoleCompany(lines[i - 1]));
      }
      if (jobTitle || company) {
        flush();
        cur = { jobTitle, company, startDate, endDate, currentlyWorking, bullets: [] };
        continue;
      }
    }
    if (cur && isBullet && line.length >= 10 && line.length <= 240 && cur.bullets.length < 6) {
      cur.bullets.push(line);
    }
  }
  flush();
  return entries.slice(0, 8);
}

function extractPortfolioLinks(text) {
  const urls = [];
  const seen = new Set();
  const patterns = [
    { rx: /(?:https?:\/\/)?(?:www\.)?linkedin\.com\/(?:in|pub)\/[A-Za-z0-9._%-]+/gi, type: 'LinkedIn', title: 'LinkedIn Profile' },
    { rx: /(?:https?:\/\/)?(?:www\.)?github\.com\/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)?/gi, type: 'GitHub', title: 'GitHub Profile' },
    { rx: /(?:https?:\/\/)?(?:www\.)?behance\.net\/[A-Za-z0-9._-]+/gi, type: 'Behance', title: 'Behance Portfolio' },
    { rx: /https?:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?:\/[^\s)\]}>"']*)?/gi, type: 'Portfolio Website', title: 'Portfolio Website' },
  ];
  for (const { rx, type, title } of patterns) {
    for (const m of String(text || '').matchAll(rx)) {
      let url = m[0].trim().replace(/[),.;:]+$/, '');
      if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
      const lower = url.toLowerCase();
      if (seen.has(lower) || lower.includes('@') || isJunkPortfolioUrl(url)) continue;
      if (/gmail\.com|yahoo\.com|hotmail\.com|outlook\.com/.test(lower)) continue;
      seen.add(lower);
      urls.push({ linkType: type, url, title, description: null });
    }
  }
  return urls.slice(0, 10);
}

/**
 * Extract full Phase 1 structured profile from cleaned resume text with zero AI calls.
 */
function extractDeterministicPhase1Resume(cleanResumeText = '') {
  const text = String(cleanResumeText || '').trim();
  const sections = parseSections(text);
  const base = emptyExtraction();

  const fullName = extractNameMultilingual(text);
  const nameParts = normalizePersonalInformation({ fullName });
  const email = (text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/) || [])[0]?.toLowerCase() || null;
  const { phoneNumber, countryCode } = extractPhoneAndCode(text);
  const portfolioLinks = extractPortfolioLinks(text);
  const linkedinProfile = (portfolioLinks.find((l) => l.linkType === 'LinkedIn') || {}).url || null;

  let address = null;
  let city = null;
  let country = null;
  const addrMatch = text.match(
    /(?:current\s+address|address|adresse|domicile|locat(?:ion)?|localisation|direcci[oó]n)\s*[:\-]\s*(?!(?:e-?mail|email|courriel|@))([^\n]{2,90})/i
  );
  if (addrMatch) {
    address = addrMatch[1].replace(/\s*(?:\||e-?mail|email|courriel|tel\.?|t[eé]l\.?|phone).*$/i, '').trim() || null;
  }
  const head = [sections.header, text.slice(0, 1200)].filter(Boolean).join('\n');
  const cityHit =
    (address && KNOWN_CITIES.find((c) => c.rx.test(address))) ||
    (sections.header && KNOWN_CITIES.find((c) => c.rx.test(sections.header))) ||
    KNOWN_CITIES.find((c) => c.rx.test(head)) ||
    KNOWN_CITIES.find((c) => c.rx.test(text));
  if (cityHit) {
    city = cityHit.city;
    country = cityHit.country;
  } else {
    const countryHit = KNOWN_COUNTRIES.find(([, rx]) => rx.test(head)) || KNOWN_COUNTRIES.find(([, rx]) => rx.test(text));
    if (countryHit) country = countryHit[0];
  }

  const nationality = (
    text.match(/\b(?:nationality|nationalit[eé])\s*[:\-]\s*([A-Za-zÀ-ÿ ]{3,35})/i)?.[1] || ''
  ).replace(/\s*(?:\||marital|dob|date|birth|address|phone|email).*$/i, '').trim() || null;

  const maritalStatus = (
    text.match(/\b(?:marital\s+status|situation\s+matrimoniale|[eé]tat\s+civil)\s*[:\-]\s*([A-Za-zÀ-ÿ ]{3,25})/i)?.[1] || ''
  ).replace(/\s*(?:\||dob|nationality|birth|address|phone|email).*$/i, '').trim() || null;

  const dateOfBirth = (
    text.match(/\b(?:date\s+of\s*birth|d\.?o\.?b\.?|date\s+de\s+naissance|n[eé](?:e)?\s+le)\s*[:\-]?\s*(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|\d{4}-\d{2}-\d{2})/i)?.[1] || ''
  ).trim() || null;

  const passportNumber = (
    text.match(/\b(?:passport(?:\s+no\.?|\s+number)?|passeport)\s*[:\-#]?\s*([A-Z0-9]{6,15})\b/i)?.[1] || ''
  ).trim() || null;

  const workExperience = extractWorkExperience(sections.experience || '');
  const employmentStatus = workExperience.some((w) => w.currentlyWorking) ? 'EMPLOYED' : null;
  const education = extractEducation(sections.education || '', text);
  const skills = extractSkills(text, sections.skills || '');
  const languages = extractLanguages(sections.languages || '', text);

  const certifications = sections.certifications
    ? sections.certifications.split('\n').map(cleanBullet).filter((l) => l.length >= 4 && l.length <= 150).slice(0, 10).map((name) => ({
        certificationName: name,
        issuingOrganization: null,
        issueDate: null,
        expiryDate: null,
        doesNotExpire: true,
        credentialId: null,
        credentialUrl: null,
        description: null,
      }))
    : [];

  const accomplishments = sections.awards
    ? sections.awards.split('\n').map(cleanBullet).filter((l) => l.length >= 4 && l.length <= 180).slice(0, 8).map((title) => ({
        title,
        category: 'Award',
        organization: null,
        achievementDate: null,
        description: null,
      }))
    : [];

  const noticeMatch = text.match(
    /(?:notice\s+period|pr[eé]avis|availability|disponibilit[eé])\s*[:\-]?\s*(immediate(?:ly)?|imm[eé]diat(?:e|ement)?|\d{1,3}\s*(?:days?|jours?|weeks?|semaines?|months?|mois))/i
  );

  return {
    ...base,
    personalInformation: {
      ...base.personalInformation,
      ...nameParts,
      email,
      phoneNumber,
      countryCode,
      dateOfBirth,
      maritalStatus,
      address,
      city,
      country,
      nationality,
      passportNumber,
      linkedinProfile,
      employmentStatus,
    },
    summary: sections.summary ? sections.summary.slice(0, 1500) : null,
    education,
    workExperience,
    internships: [],
    skills,
    languages,
    projects: [],
    certifications,
    accomplishments,
    academicAchievements: [],
    competitiveExams: [],
    gapExplanation: null,
    careerPreferences: noticeMatch
      ? {
          noticePeriod: noticeMatch[1].trim(),
          availabilityToStart: noticeMatch[1].trim(),
          currentLocation: [city, country].filter(Boolean).join(', ') || null,
        }
      : null,
    portfolioLinks,
  };
}

module.exports = {
  extractDeterministicPhase1Resume,
};
