import { detectCvDocumentLanguage } from './cvLanguagePreserve.js';

/**
 * High-speed, zero-cost deterministic CV extraction engine.
 * Used automatically whenever AI providers (OpenAI / Mistral) are unavailable,
 * time out, fail, hit rate limits, or return invalid JSON — and as the Stage 4
 * safety net before merging with AI output.
 *
 * Multilingual: English, French (incl. Cameroon/XAF), Spanish, German, Italian, Portuguese.
 * Pure JS, linear line-based parsing (no catastrophic regex backtracking).
 */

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
  ['summary', /^(?:professional\s+summary|executive\s+summary|career\s+summary|summary|profile|professional\s+profile|about(?:\s+me)?|objective|career\s+objective|profil(?:\s+professionnel)?|[aà]\s+propos|r[eé]sum[eé](?:\s+professionnel)?|objectif|perfil(?:\s+profesional)?|resumen(?:\s+profesional)?|uber\s+mich|über\s+mich|profilo)\s*:?$/iu],
  ['experience', /^(?:work\s+experience|professional\s+experience|employment(?:\s+history)?|experience|career\s+history|exp[eé]riences?(?:\s+professionnelles?)?|parcours\s+professionnel|experiencia(?:\s+(?:laboral|profesional))?|berufserfahrung|werdegang|esperienza(?:\s+(?:lavorativa|professionale))?|experi[eê]ncia(?:\s+profissional)?)\s*:?$/iu],
  ['education', /^(?:education(?:al\s+background|\s+qualifications)?|academic(?:\s+background|\s+qualifications|\s+profile)?|academics|qualifications?|formation(?:s)?(?:\s+acad[eé]mique)?|[eé]tudes|dipl[oô]mes|educaci[oó]n|formaci[oó]n|estudios|ausbildung|istruzione|forma[cç][aã]o)\s*:?$/iu],
  ['skills', /^(?:technical\s+skills|core\s+skills|key\s+skills|core\s+competencies|competencies|skills(?:\s*(?:&|and)\s*tools|\s*(?:&|and)\s*competencies)?|technologies|tech\s+stack|comp[eé]tences?(?:\s+(?:techniques?|cl[eé]s?|professionnelles?|connexes?))?|savoir[\s-]faire|habilidades|competencias|kenntnisse|f[aä]higkeiten|competenze|conhecimentos)\s*:?$/iu],
  ['languages', /^(?:languages?(?:\s+known|\s*(?:&|and)\s*proficiency)?|spoken\s+languages|langues(?:\s+parl[eé]es)?|idiomas|sprachen|lingue)\s*:?$/iu],
  ['certifications', /^(?:certifications?(?:\s*(?:&|and)\s*licenses?)?|licenses?(?:\s*(?:&|and)\s*certifications?)?|certificates?|certificats?|certifications?\s+et\s+formations?|certificaciones|zertifikate|certificazioni)\s*:?$/iu],
  ['courses', /^(?:courses?|trainings?|workshops?|formations?\s+compl[eé]mentaires?|stages?\s+et\s+formations?|cursos|kurse)\s*:?$/iu],
  ['awards', /^(?:honou?rs?\s*(?:&|and)\s*awards?|awards?(?:\s*(?:&|and)\s*achievements?)?|achievements?|accomplishments?|distinctions?|prix(?:\s+et\s+distinctions?)?|logros|premios|auszeichnungen)\s*:?$/iu],
  ['projects', /^(?:projects?|key\s+projects?|personal\s+projects?|academic\s+projects?|projets?(?:\s+r[eé]alis[eé]s?)?|proyectos|projekte|progetti)\s*:?$/iu],
  ['volunteers', /^(?:volunteer(?:ing|s|\s+experience)?|community\s+service|b[eé]n[eé]volat|voluntariado|ehrenamt)\s*:?$/iu],
  ['extracurricular', /^(?:extra[\s-]?curricular(?:\s+activities)?|activities|interests?|hobbies|centres?\s+d['’]int[eé]r[eê]t|loisirs|activit[eé]s\s+extra[\s-]?scolaires?|intereses|hobbys)\s*:?$/iu],
  ['references', /^(?:references?|referees?|r[eé]f[eé]rences?|referencias)\s*:?$/iu],
  ['contact', /^(?:contact(?:\s+information|\s+details)?|personal\s+(?:details|information)|coordonn[eé]es|donn[eé]es\s+personnelles|datos\s+personales|informaci[oó]n\s+personal|pers[oö]nliche\s+daten)\s*:?$/iu],
];

/** Curated multilingual skills catalog (tech, business, finance, HR, sales, engineering, ops). */
export const DETERMINISTIC_SKILL_KEYWORDS = [
  // Software / Web / Mobile
  'JavaScript', 'TypeScript', 'Python', 'Java', 'C++', 'C#', 'Go', 'Golang', 'Rust', 'PHP', 'Ruby', 'Swift', 'Kotlin', 'Scala', 'R', 'MATLAB',
  'React', 'React Native', 'Next.js', 'Vue.js', 'Nuxt.js', 'Angular', 'Node.js', 'Express.js', 'NestJS', 'Django', 'Flask', 'FastAPI', 'Spring Boot', 'Laravel', 'Symfony', 'ASP.NET',
  'HTML', 'CSS', 'SASS', 'Tailwind CSS', 'Bootstrap', 'Redux', 'GraphQL', 'REST API', 'gRPC', 'WebSocket', 'Microservices', 'WordPress', 'Shopify', 'Flutter',
  // Data / Databases / AI
  'SQL', 'MySQL', 'PostgreSQL', 'MongoDB', 'Redis', 'Elasticsearch', 'Oracle', 'SQLite', 'Firebase', 'Supabase', 'Prisma', 'SQL Server', 'Cassandra', 'DynamoDB',
  'Power BI', 'Tableau', 'Excel', 'MS Excel', 'Google Sheets', 'Machine Learning', 'Deep Learning', 'NLP', 'TensorFlow', 'PyTorch', 'Scikit-learn', 'Pandas', 'NumPy', 'ETL', 'Spark', 'Hadoop', 'Data Analysis', 'Data Visualization',
  // Cloud / DevOps / Security
  'AWS', 'Azure', 'GCP', 'Google Cloud', 'Docker', 'Kubernetes', 'Terraform', 'Ansible', 'Jenkins', 'GitHub Actions', 'GitLab CI', 'CI/CD', 'Linux', 'Nginx', 'Git', 'Jira', 'Confluence', 'DevOps', 'Cybersecurity', 'SIEM', 'Active Directory', 'Networking',
  // QA / Testing
  'Selenium', 'Cypress', 'Playwright', 'Jest', 'Mocha', 'Postman', 'QA', 'Unit Testing', 'Automation Testing', 'Manual Testing',
  // Product / Design / Project
  'Figma', 'Adobe XD', 'Photoshop', 'Illustrator', 'InDesign', 'Canva', 'UI/UX', 'Product Management', 'Project Management', 'Agile', 'Scrum', 'Kanban', 'PMP', 'MS Project', 'MS Office', 'PowerPoint', 'MS PowerPoint', 'MS Word',
  // Sales / Marketing / CRM
  'Sales Management', 'Business Development', 'Lead Generation', 'Client Acquisition', 'Account Management', 'CRM', 'Salesforce', 'HubSpot', 'Zoho', 'SAP', 'Odoo', 'Negotiation', 'Key Account Management', 'Sales Forecasting', 'Cold Calling',
  'Digital Marketing', 'SEO', 'SEM', 'Google Analytics', 'Google Ads', 'Social Media Marketing', 'Content Marketing', 'Email Marketing', 'Copywriting', 'Market Research', 'Brand Management',
  // Finance / Accounting / Audit
  'Accounting', 'Comptabilité', 'Financial Analysis', 'Financial Reporting', 'Budgeting', 'Forecasting', 'Auditing', 'Audit', 'Taxation', 'Fiscalité', 'Payroll', 'Paie', 'OHADA', 'IFRS', 'GAAP', 'Tally', 'QuickBooks', 'Sage', 'Xero', 'Treasury', 'Risk Management', 'Billing', 'Invoicing', 'Accounts Payable', 'Accounts Receivable', 'Bank Reconciliation',
  // HR / Admin / Recruitment
  'Recruitment', 'Talent Acquisition', 'HR Management', 'Human Resources', 'Onboarding', 'Employee Relations', 'Performance Management', 'Training & Development', 'Compensation & Benefits', 'HRIS', 'Workday', 'Administration', 'Customer Service', 'Client Relations',
  // Operations / Logistics / Supply Chain / Engineering / French
  'Supply Chain', 'Logistics', 'Logistique', 'Procurement', 'Inventory Management', 'Warehouse Management', 'Operations Management', 'Quality Control', 'Quality Assurance', 'ISO 9001', 'HSE', 'Six Sigma', 'Lean',
  'AutoCAD', 'SolidWorks', 'CATIA', 'MATLAB', 'PLC', 'SCADA', 'HVAC', 'Electrical Engineering', 'Mechanical Engineering', 'Civil Engineering',
  'Maintenance', 'Mécanique', 'Électricité', 'Diagnostic', 'Inspection', 'Entretien', 'Sécurité', 'Gestion de projet', 'Gestion', 'Organisation', 'Communication', 'Leadership', 'Team Leadership', 'Teamwork', 'Problem Solving', 'Time Management', 'Analytical Skills', 'Strategic Planning', 'Negotiation', 'Customer Relationship Management',
];

const KNOWN_CITIES = [
  { city: 'Douala', state: 'Littoral', country: 'Cameroon', rx: /\bdouala\b/i },
  { city: 'Yaoundé', state: 'Centre', country: 'Cameroon', rx: /(?<![A-Za-zÀ-ÿ])yaound[eé](?![A-Za-zÀ-ÿ])/i },
  { city: 'Bafoussam', state: 'West', country: 'Cameroon', rx: /\bbafoussam\b/i },
  { city: 'Garoua', state: 'North', country: 'Cameroon', rx: /\bgaroua\b/i },
  { city: 'Bamenda', state: 'North-West', country: 'Cameroon', rx: /\bbamenda\b/i },
  { city: 'Limbe', state: 'South-West', country: 'Cameroon', rx: /\blimbe\b/i },
  { city: 'Kribi', state: 'South', country: 'Cameroon', rx: /\bkribi\b/i },
  { city: 'Nkoteng', state: 'Centre', country: 'Cameroon', rx: /\bnkoteng\b/i },
  { city: 'Buea', state: 'South-West', country: 'Cameroon', rx: /\bbuea\b/i },
  { city: 'Bengaluru', state: 'Karnataka', country: 'India', rx: /\b(?:bengaluru|bangalore)\b/i },
  { city: 'Mumbai', state: 'Maharashtra', country: 'India', rx: /\bmumbai\b/i },
  { city: 'Navi Mumbai', state: 'Maharashtra', country: 'India', rx: /\bnavi\s+mumbai\b/i },
  { city: 'Pune', state: 'Maharashtra', country: 'India', rx: /\bpune\b/i },
  { city: 'Thane', state: 'Maharashtra', country: 'India', rx: /\bthane\b/i },
  { city: 'Panvel', state: 'Maharashtra', country: 'India', rx: /\bpanvel\b/i },
  { city: 'Delhi', state: 'Delhi', country: 'India', rx: /\b(?:new\s+)?delhi\b/i },
  { city: 'Noida', state: 'Uttar Pradesh', country: 'India', rx: /\bnoida\b/i },
  { city: 'Gurugram', state: 'Haryana', country: 'India', rx: /\b(?:gurugram|gurgaon)\b/i },
  { city: 'Hyderabad', state: 'Telangana', country: 'India', rx: /\bhyderabad\b/i },
  { city: 'Chennai', state: 'Tamil Nadu', country: 'India', rx: /\bchennai\b/i },
  { city: 'Kolkata', state: 'West Bengal', country: 'India', rx: /\bkolkata\b/i },
  { city: 'Ahmedabad', state: 'Gujarat', country: 'India', rx: /\bahmedabad\b/i },
  { city: 'Surat', state: 'Gujarat', country: 'India', rx: /\bsurat\b/i },
  { city: 'Jaipur', state: 'Rajasthan', country: 'India', rx: /\bjaipur\b/i },
  { city: 'Kochi', state: 'Kerala', country: 'India', rx: /\bkochi\b/i },
  { city: 'Indore', state: 'Madhya Pradesh', country: 'India', rx: /\bindore\b/i },
  { city: 'Nagpur', state: 'Maharashtra', country: 'India', rx: /\bnagpur\b/i },
  { city: 'Paris', state: 'Île-de-France', country: 'France', rx: /\bparis\b/i },
  { city: 'Lyon', state: 'Auvergne-Rhône-Alpes', country: 'France', rx: /\blyon\b/i },
  { city: 'Marseille', state: 'Provence-Alpes-Côte d\'Azur', country: 'France', rx: /\bmarseille\b/i },
  { city: 'London', state: '', country: 'United Kingdom', rx: /\blondon\b/i },
  { city: 'Dubai', state: 'Dubai', country: 'UAE', rx: /\bdubai\b/i },
  { city: 'Abu Dhabi', state: 'Abu Dhabi', country: 'UAE', rx: /\babu\s+dhabi\b/i },
  { city: 'Singapore', state: '', country: 'Singapore', rx: /\bsingapore\b/i },
  { city: 'Toronto', state: 'Ontario', country: 'Canada', rx: /\btoronto\b/i },
  { city: 'Montreal', state: 'Quebec', country: 'Canada', rx: /(?<![A-Za-zÀ-ÿ])montr[eé]al(?![A-Za-zÀ-ÿ])/i },
  { city: 'New York', state: 'New York', country: 'United States', rx: /\bnew\s+york\b/i },
  { city: 'San Francisco', state: 'California', country: 'United States', rx: /\bsan\s+francisco\b/i },
  { city: 'Lagos', state: 'Lagos', country: 'Nigeria', rx: /\blagos\b/i },
  { city: 'Abuja', state: 'FCT', country: 'Nigeria', rx: /\babuja\b/i },
  { city: 'Nairobi', state: '', country: 'Kenya', rx: /\bnairobi\b/i },
  { city: 'Accra', state: '', country: 'Ghana', rx: /\baccra\b/i },
  { city: 'Abidjan', state: '', country: 'Ivory Coast', rx: /\babidjan\b/i },
  { city: 'Dakar', state: '', country: 'Senegal', rx: /\bdakar\b/i },
  { city: 'Casablanca', state: '', country: 'Morocco', rx: /\bcasablanca\b/i },
  { city: 'Lusaka', state: '', country: 'Zambia', rx: /\blusaka\b/i },
  { city: 'Kampala', state: '', country: 'Uganda', rx: /\bkampala\b/i },
  { city: 'Johannesburg', state: 'Gauteng', country: 'South Africa', rx: /\bjohannesburg\b/i },
  { city: 'Cape Town', state: 'Western Cape', country: 'South Africa', rx: /\bcape\s+town\b/i },
  { city: 'N\'Djamena', state: '', country: 'Chad', rx: /\bn['’]?djam[eé]na\b/i },
  { city: 'Libreville', state: '', country: 'Gabon', rx: /\blibreville\b/i },
  { city: 'Kigali', state: '', country: 'Rwanda', rx: /\bkigali\b/i },
  { city: 'Berlin', state: '', country: 'Germany', rx: /\bberlin\b/i },
  { city: 'Madrid', state: '', country: 'Spain', rx: /\bmadrid\b/i },
  { city: 'Sydney', state: 'NSW', country: 'Australia', rx: /\bsydney\b/i },
  { city: 'Melbourne', state: 'VIC', country: 'Australia', rx: /\bmelbourne\b/i },
];

const KNOWN_COUNTRIES = [
  ['Cameroon', /\b(?:cameroon|cameroun)\b/i],
  ['India', /\bindia\b/i],
  ['France', /\bfrance\b/i],
  ['United Kingdom', /\b(?:united\s+kingdom|uk|england)\b/i],
  ['United States', /\b(?:united\s+states|usa|u\.s\.a\.)\b/i],
  ['Canada', /\bcanada\b/i],
  ['UAE', /\b(?:uae|united\s+arab\s+emirates)\b/i],
  ['Nigeria', /\bnigeria\b/i],
  ['Kenya', /\bkenya\b/i],
  ['Ghana', /\bghana\b/i],
  ['Senegal', /\b(?:senegal|s[eé]n[eé]gal)\b/i],
  ['Ivory Coast', /\b(?:ivory\s+coast|c[oô]te\s+d['’]ivoire)\b/i],
  ['Chad', /\b(?:chad|tchad)\b/i],
  ['Gabon', /\bgabon\b/i],
  ['Morocco', /\b(?:morocco|maroc)\b/i],
  ['South Africa', /\bsouth\s+africa\b/i],
  ['Zambia', /\bzambia\b/i],
  ['Uganda', /\buganda\b/i],
  ['Rwanda', /\brwanda\b/i],
  ['Germany', /\b(?:germany|deutschland)\b/i],
  ['Spain', /\b(?:spain|espa[nñ]a)\b/i],
  ['Australia', /\baustralia\b/i],
  ['Singapore', /\bsingapore\b/i],
];

const KNOWN_LANGUAGES = [
  ['English', /\b(?:english|anglais|ingl[eé]s)\b/i],
  ['French', /\b(?:french|fran[cç]ais|franc[eé]s)\b/i],
  ['Spanish', /\b(?:spanish|espagnol|espa[nñ]ol)\b/i],
  ['German', /\b(?:german|allemand|deutsch|alem[aá]n)\b/i],
  ['Arabic', /\b(?:arabic|arabe|[aá]rabe)\b/i],
  ['Hindi', /\bhindi\b/i],
  ['Portuguese', /\b(?:portuguese|portugais|portugu[eê]s)\b/i],
  ['Italian', /\b(?:italian|italien|italiano)\b/i],
  ['Dutch', /\b(?:dutch|n[eé]erlandais)\b/i],
  ['Mandarin', /\b(?:mandarin|chinese|chinois)\b/i],
  ['Russian', /\b(?:russian|russe)\b/i],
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
  ['Fulfulde', /\bfulfulde\b/i],
  ['Ewondo', /\bewondo\b/i],
  ['Duala', /\bduala\b/i],
];

const PROFICIENCY_RX = /\b(native|mother\s+tongue|bilingual|fluent|professional(?:\s+working)?(?:\s+proficiency)?|full\s+professional|advanced|upper[\s-]?intermediate|intermediate|conversational|basic|elementary|beginner|langue\s+maternelle|natif|native|bilingue|courant|ma[iî]trise|professionnel(?:le)?|avanc[eé]|interm[eé]diaire|notions?|d[eé]butant|nativo|fluido|biling[uü]e|avanzado|intermedio|b[aá]sico|[ABC][12])\b/i;

const DEGREE_LINE_RX = /\b(?:ph\.?\s*d|doctorate|doctorat|m\.?\s*tech|m\.?\s*sc|m\.?\s*e\.?|mba|mca|m\.?\s*com|m\.?\s*a\.?|master(?:'s|\s+of|\s+in|\s+en)?|b\.?\s*tech|b\.?\s*e\.?|b\.?\s*sc|b\.?\s*com|b\.?\s*a\.?|bca|bba|bachelor(?:'s|\s+of|\s+in)?|pgdm|diploma|dipl[oô]me|licence(?:\s+professionnelle)?|bts|dut|baccalaur[eé]at|bac\s*\+\s*\d|ing[eé]nieur|licenciatura|maestr[ií]a|ausbildung|higher\s+secondary|hsc|ssc|class\s+(?:x|xii|10|12)|12th|10th)\b/i;

const INSTITUTION_RX = /\b(?:university|universit[eé]|universidad|college|institute|institut|instituto|school|lyc[eé]e|[eé]cole|academy|polytechnic|iit|nit|bits|iim|vit|srm|amity|hochschule|escuela)\b/i;

const DATE_RANGE_RX = /((?:(?:jan(?:uary)?|janv|feb(?:ruary)?|f[eé]v(?:rier)?|mar(?:ch|s)?|apr(?:il)?|avr(?:il)?|may|mai|jun(?:e|in)?|ju(?:l(?:y)?|il(?:let)?)|aug(?:ust)?|ao[uû]t|sep(?:t(?:ember|embre)?)?|oct(?:ober|obre)?|nov(?:ember|embre)?|dec(?:ember)?|d[eé]c(?:embre)?|ene(?:ro)?|abr(?:il)?|ago(?:sto)?|dic(?:iembre)?)\.?\s+)?(?:19|20)\d{2}|\b\d{1,2}\s*\/\s*(?:19|20)\d{2})\s*(?:[-–—~]|to|à|a|al|bis)\s*((?:(?:jan(?:uary)?|janv|feb(?:ruary)?|f[eé]v(?:rier)?|mar(?:ch|s)?|apr(?:il)?|avr(?:il)?|may|mai|jun(?:e|in)?|ju(?:l(?:y)?|il(?:let)?)|aug(?:ust)?|ao[uû]t|sep(?:t(?:ember|embre)?)?|oct(?:ober|obre)?|nov(?:ember|embre)?|dec(?:ember)?|d[eé]c(?:embre)?|ene(?:ro)?|abr(?:il)?|ago(?:sto)?|dic(?:iembre)?)\.?\s+)?(?:19|20)\d{2}|\b\d{1,2}\s*\/\s*(?:19|20)\d{2}|present|current|ongoing|now|till\s+date|to\s+date|pr[eé]sent|actuel(?:lement)?|en\s+cours|actualidad|actual|heute|attuale)/i;

const SINCE_DATE_RX = /\b(?:since|from|depuis|desde|ab)\s+((?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|janv|f[eé]v|mars|avr|mai|juin|juil|ao[uû]t|sept|oct|nov|d[eé]c)[a-z]*\.?\s+)?(?:19|20)\d{2})/i;

const JOB_ROLE_HINT_RX = /\b(?:engineer|developer|architect|manager|lead|director|head|analyst|consultant|designer|specialist|coordinator|executive|officer|administrator|admin|accountant|comptable|auditor|auditeur|recruiter|hr|sales|marketing|intern|stagiaire|trainee|assistant|supervisor|technician|technicien|ing[eé]nieur|d[eé]veloppeur|chef\s+de\s+projet|responsable|directeur|charg[eé]|analyste|associate|president|vp|cto|ceo|cfo|founder|co-founder|qa|tester|devops|sre|scientist|researcher|teacher|professor|nurse|doctor|driver|operator|cashier|clerk)\b/i;

function normEmail(email = '') {
  return String(email || '').trim().toLowerCase().replace(/[.,;:]+$/, '');
}

function normUrl(url = '') {
  const s = String(url || '').trim().replace(/[),.;:]+$/, '');
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return `https://${s.replace(/^\/+/, '')}`;
}

function escapeRegExp(s = '') {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanBulletPrefix(line = '') {
  return String(line || '').replace(/^[\s•·▪▸►◦‣\-*–—]+/, '').trim();
}

function isYearRangeLike(raw = '') {
  const s = String(raw || '').trim();
  return /^(?:19|20)\d{2}\s*[-–—/.\s]\s*(?:19|20)\d{2}$/.test(s);
}

function isValidPhone(raw = '') {
  const s = String(raw || '').trim();
  if (!s || isYearRangeLike(s)) return false;
  const digits = s.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return false;
  // Reject plain sequences like 20202021 or repeated identical digits
  if (/^(\d)\1+$/.test(digits)) return false;
  if (/^(?:19|20)\d{2}(?:19|20)\d{2}$/.test(digits)) return false;
  return true;
}

function normalizePhoneText(raw = '') {
  return String(raw || '')
    .replace(/[\u00a0\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[.,;:|]+$/, '')
    .trim();
}

/** Parse a text date token (e.g. "Jan 2021", "03/2020", "2019", "Present") into { year, month }. */
function parseMonthYear(token = '', isEnd = false) {
  const t = String(token || '').trim().toLowerCase();
  if (!t) return null;
  if (isEnd && PRESENT_RX.test(t)) {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1, isPresent: true };
  }
  const slash = t.match(/\b(\d{1,2})\s*\/\s*((?:19|20)\d{2})\b/);
  if (slash) {
    const month = Math.min(12, Math.max(1, Number(slash[1])));
    const year = Number(slash[2]);
    return { year, month };
  }
  const yearMatch = t.match(/\b((?:19|20)\d{2})\b/);
  if (!yearMatch) return null;
  const year = Number(yearMatch[1]);
  let month = isEnd ? 12 : 1;
  for (const [k, v] of Object.entries(MONTH_MAP)) {
    if (new RegExp(`\\b${escapeRegExp(k)}\\.?\\b`, 'i').test(t)) {
      month = v;
      break;
    }
  }
  return { year, month };
}

/** Split resume text into labeled sections using fast O(n) line matching. */
export function parseResumeSections(text = '') {
  const lines = String(text || '').replace(/\r/g, '\n').split('\n');
  const sections = { header: [] };
  let current = 'header';

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (sections[current]?.length) sections[current].push('');
      continue;
    }
    const candidate = trimmed.replace(/^[\s#*=_\-—–:•]+|[\s#*=_\-—–•]+$/g, '').trim();
    let matchedSection = null;
    if (candidate.length >= 3 && candidate.length <= 45) {
      for (const [key, rx] of SECTION_PATTERNS) {
        if (rx.test(candidate)) {
          matchedSection = key;
          break;
        }
      }
    }
    if (matchedSection) {
      current = matchedSection;
      if (!sections[current]) sections[current] = [];
      continue;
    }
    if (!sections[current]) sections[current] = [];
    sections[current].push(trimmed);
  }

  const out = {};
  for (const [k, arr] of Object.entries(sections)) {
    out[k] = arr.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  return out;
}

function extractContacts(text = '') {
  const emailMatches = [...String(text).matchAll(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g)]
    .map((m) => normEmail(m[0]))
    .filter((e) => e && !e.endsWith('.png') && !e.endsWith('.jpg') && !e.endsWith('.jpeg'));
  const rawEmailsFound = [...new Set(emailMatches)];
  const labeledEmail = text.match(
    /(?:email|e-mail|mail|courriel|correo)\s*[:#\-]?\s*([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/i,
  )?.[1];
  const email = normEmail(labeledEmail || rawEmailsFound[0] || '');

  const phoneCandidates = [];
  const pushPhone = (val) => {
    const cleaned = normalizePhoneText(val);
    if (isValidPhone(cleaned) && !phoneCandidates.includes(cleaned)) {
      phoneCandidates.push(cleaned);
    }
  };

  for (const m of text.matchAll(/(?:phone|tel|t[eé]l[eé]phone|telephone|mobile|mob|whatsapp|cell|m[oó]vil)\s*[:#.\-]?\s*(\+?\d[\d\s().\-]{6,18}\d)/gi)) {
    pushPhone(m[1]);
  }
  for (const m of text.matchAll(/\+\d{1,3}[\s().\-]?\d(?:[\d\s().\-]{6,16}\d)/g)) {
    pushPhone(m[0]);
  }
  // Cameroon local 9-digit mobile (6XX XX XX XX) or grouped 8-12 digit numbers
  for (const m of text.matchAll(/\b(?:0|\(?0\d{1,3}\)?)?\d(?:[\s.\-]?\d){7,11}\b/g)) {
    pushPhone(m[0]);
  }
  const phone = phoneCandidates[0] || '';

  const linkedinUrl = normUrl(
    text.match(/(?:https?:\/\/)?(?:[a-z]{2,3}\.)?(?:www\.)?linkedin\.com\/(?:in|pub)\/[A-Za-z0-9._%-]+/i)?.[0] || '',
  );
  const githubUrl = normUrl(
    text.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/[A-Za-z0-9._-]+/i)?.[0] || '',
  );
  const twitterUrl = normUrl(
    text.match(/(?:https?:\/\/)?(?:www\.)?(?:twitter\.com|x\.com)\/[A-Za-z0-9._-]+/i)?.[0] || '',
  );
  const facebookUrl = normUrl(
    text.match(/(?:https?:\/\/)?(?:www\.)?facebook\.com\/[A-Za-z0-9._%-]+/i)?.[0] || '',
  );
  const stackOverflowUrl = normUrl(
    text.match(/(?:https?:\/\/)?(?:www\.)?stackoverflow\.com\/users\/[A-Za-z0-9/_-]+/i)?.[0] || '',
  );
  const xingUrl = normUrl(
    text.match(/(?:https?:\/\/)?(?:www\.)?xing\.com\/profile\/[A-Za-z0-9._-]+/i)?.[0] || '',
  );
  const skypeId = String(text.match(/\bskype\s*[:\-]\s*([A-Za-z0-9._:-]{3,40})/i)?.[1] || '').trim();

  const portfolioLinks = [];
  const seenUrls = new Set();
  const addLink = (type, rawUrl) => {
    const u = normUrl(rawUrl);
    if (!u) return;
    const key = u.toLowerCase();
    if (seenUrls.has(key)) return;
    seenUrls.add(key);
    portfolioLinks.push({ type, url: u });
  };
  if (linkedinUrl) addLink('LinkedIn', linkedinUrl);
  if (githubUrl) addLink('GitHub', githubUrl);
  if (twitterUrl) addLink('Twitter', twitterUrl);
  if (facebookUrl) addLink('Facebook', facebookUrl);
  if (stackOverflowUrl) addLink('Stack Overflow', stackOverflowUrl);
  if (xingUrl) addLink('Xing', xingUrl);

  let website = '';
  for (const m of text.matchAll(/https?:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?:\/[^\s)\]}>"']*)?/gi)) {
    const u = normUrl(m[0]);
    const lower = u.toLowerCase();
    if (
      /linkedin\.com|github\.com|twitter\.com|\/x\.com|facebook\.com|stackoverflow\.com|xing\.com|gmail\.com|yahoo\.com|hotmail\.com|outlook\.com|w3\.org|schema\.org/.test(
        lower,
      )
    ) {
      continue;
    }
    const type = /behance\.net|dribbble\.com/.test(lower) ? 'Portfolio' : 'Portfolio Website';
    addLink(type, u);
    if (!website) website = u;
  }

  return {
    email,
    phone,
    rawEmailsFound,
    rawPhonesFound: phoneCandidates.slice(0, 6),
    linkedinUrl,
    githubUrl,
    twitterUrl,
    facebookUrl,
    stackOverflowUrl,
    xingUrl,
    skypeId,
    website,
    portfolioUrl: website,
    portfolioLinks,
  };
}

function extractPersonalAndLocation(text = '', headerText = '') {
  const head = [headerText, text.slice(0, 1200)].filter(Boolean).join('\n');
  let city = '';
  let state = '';
  let country = '';
  let location = '';
  let currentAddress = '';
  let zip = '';

  const addrMatch = text.match(
    /(?:current\s+address|address|adresse|domicile|locat(?:ion)?|localisation)\s*[:\-]\s*(?!(?:e-?mail|email|courriel|@))([^\n]{2,90})/i,
  );
  if (addrMatch?.[1]) {
    const rawAddr = addrMatch[1]
      .replace(/\s*(?:\||e-?mail|email|courriel|tel\.?|t[eé]l\.?|phone).*$/i, '')
      .trim();
    if (rawAddr.length >= 2 && rawAddr.length <= 85) {
      currentAddress = rawAddr;
      location = rawAddr;
    }
  }

  const cityHit =
    (currentAddress && KNOWN_CITIES.find((c) => c.rx.test(currentAddress))) ||
    (headerText && KNOWN_CITIES.find((c) => c.rx.test(headerText))) ||
    KNOWN_CITIES.find((c) => c.rx.test(head)) ||
    KNOWN_CITIES.find((c) => c.rx.test(text));
  if (cityHit) {
    city = cityHit.city;
    state = cityHit.state;
    country = cityHit.country;
    if (!location) {
      location = [city, state, country].filter(Boolean).join(', ');
    }
  } else {
    const countryHit = KNOWN_COUNTRIES.find(([, rx]) => rx.test(head)) || KNOWN_COUNTRIES.find(([, rx]) => rx.test(text));
    if (countryHit) {
      country = countryHit[0];
      if (!location) location = country;
    }
  }

  if (!location) {
    for (const line of head.split('\n').slice(0, 18)) {
      const t = line.trim();
      if (
        t.includes(',') &&
        !t.includes('@') &&
        !t.includes('http') &&
        !/\d/.test(t) &&
        t.length >= 4 &&
        t.length <= 55 &&
        /^[A-Za-zÀ-ÿ\s,.\-]+$/.test(t) &&
        !/experience|engineer|developer|summary|education|skills|university|college|institute|pvt|ltd|company|worked/i.test(t)
      ) {
        location = t;
        break;
      }
    }
  }

  const zipMatch = head.match(/\b(?:zip|postal(?:\s+code)?|pin(?:\s+code)?|bp|bo[iî]te\s+postale)\s*[:\-]?\s*([A-Z0-9\s\-]{4,10})/i);
  if (zipMatch?.[1]) zip = zipMatch[1].trim();

  const nationality = String(
    text.match(/\b(?:nationality|nationalit[eé])\s*[:\-]\s*([A-Za-zÀ-ÿ ]{3,35})/i)?.[1] || '',
  )
    .replace(/\s*(?:\||marital|dob|date|birth|address|phone|email).*$/i, '')
    .trim();

  const maritalStatus = String(
    text.match(/\b(?:marital\s+status|situation\s+matrimoniale|[eé]tat\s+civil)\s*[:\-]\s*([A-Za-zÀ-ÿ ]{3,25})/i)?.[1] || '',
  )
    .replace(/\s*(?:\||dob|nationality|birth|address|phone|email).*$/i, '')
    .trim();

  const birthDate = String(
    text.match(/\b(?:date\s+of\s+birth|dob|born\s+on|date\s+de\s+naissance|n[eé](?:e)?\s+le)\s*[:\-]?\s*(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|\d{1,2}\s+[A-Za-zÀ-ÿ]+\s+(?:19|20)\d{2})/i)?.[1] || '',
  ).trim();

  let age = null;
  const ageMatch = text.match(/\b(?:age|[aâ]ge)\s*[:\-]?\s*(\d{2})\s*(?:years?|yrs?|ans?)?\b/i);
  if (ageMatch) {
    const n = Number(ageMatch[1]);
    if (n >= 16 && n <= 80) age = n;
  }

  const passportNumber = String(
    text.match(/\b(?:passport(?:\s+no\.?|\s+number)?|passeport)\s*[:\-#]?\s*([A-Z0-9]{6,15})\b/i)?.[1] || '',
  ).trim();

  return {
    city,
    state,
    country,
    location,
    currentAddress,
    zip,
    nationality,
    maritalStatus,
    birthDate,
    age,
    passportNumber,
  };
}

let skillLookupMap = null;
let combinedSkillRx = null;
function getCombinedSkillScanner() {
  if (combinedSkillRx && skillLookupMap) return { rx: combinedSkillRx, map: skillLookupMap };
  skillLookupMap = new Map();
  // Sort longest first so "React Native" matches before "React" and "Sales Management" before "Management"
  const sorted = [...DETERMINISTIC_SKILL_KEYWORDS].sort((a, b) => b.length - a.length);
  const parts = [];
  for (const skill of sorted) {
    const key = skill.toLowerCase();
    if (!skillLookupMap.has(key)) skillLookupMap.set(key, skill);
    parts.push(escapeRegExp(skill));
  }
  combinedSkillRx = new RegExp(`(?<![A-Za-z0-9])(?:${parts.join('|')})(?![A-Za-z0-9])`, 'giu');
  return { rx: combinedSkillRx, map: skillLookupMap };
}

function extractSkills(fullText = '', skillsSectionText = '') {
  const out = [];
  const seen = new Set();
  const push = (raw) => {
    const s = cleanBulletPrefix(raw)
      .replace(/^[A-Za-zÀ-ÿ &/]+:\s*/, '') // drop "Languages: Python" category prefix
      .replace(/\s*\([^)]{1,25}\)\s*$/g, '')
      .replace(/[.,;:]+$/, '')
      .trim();
    if (!s || s.length < 2 || s.length > 42) return;
    if (/^\d+$/.test(s) || /@|https?:\/\//i.test(s)) return;
    if (s.split(/\s+/).length > 5) return;
    if (/^(?:skills?|technical\s+skills?|comp[eé]tences?|tools?|other|none|n\/a|languages?)$/i.test(s)) return;
    const key = s.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(s);
  };

  // 1) Parse explicit Skills section tokens first (high precision)
  if (skillsSectionText) {
    const lines = skillsSectionText.split('\n');
    for (const line of lines) {
      const cleanedLine = cleanBulletPrefix(line);
      if (!cleanedLine) continue;
      // Preserve text after a category label like "Frameworks: React, Next.js"
      const body = cleanedLine.replace(/^[A-Za-zÀ-ÿ &/\-]{2,28}:\s*/, '');
      const parts = body.split(/[,;|•·\/]+(?:\s+)?/);
      for (const p of parts) {
        if (out.length >= 30) break;
        push(p);
      }
      if (out.length >= 30) break;
    }
  }

  // 2) Single-pass scan over full text against curated dictionary
  if (out.length < 30) {
    const { rx, map } = getCombinedSkillScanner();
    rx.lastIndex = 0;
    let match;
    while ((match = rx.exec(fullText)) !== null && out.length < 30) {
      const key = match[0].toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(map.get(key) || match[0]);
    }
  }

  return out.slice(0, 30);
}

function extractEducationEntries(educationSection = '', fullText = '') {
  const source = educationSection || '';
  const entries = [];
  const seen = new Set();

  const tryParseLines = (textBlock) => {
    const lines = String(textBlock || '')
      .split('\n')
      .map((l) => cleanBulletPrefix(l))
      .filter(Boolean);

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (line.length < 3 || line.length > 180) continue;
      const isDeg = DEGREE_LINE_RX.test(line);
      const isInst = INSTITUTION_RX.test(line);
      if (!isDeg && !isInst) continue;

      let qualification = '';
      let instituteName = '';
      let startYear = null;
      let endYear = null;
      let grade = null;

      // Split common separators ("B.Tech in CS | IIT Bombay | 2016 - 2020" or "MBA — HEC Paris")
      const segments = line.split(/\s*(?:\||—|–| - |,)\s*/).map((s) => s.trim()).filter(Boolean);
      for (const seg of segments) {
        const range = seg.match(DATE_RANGE_RX);
        if (range) {
          const sy = range[1].match(/(?:19|20)\d{2}/)?.[0];
          const ey = range[2].match(/(?:19|20)\d{2}/)?.[0];
          if (sy && !startYear) startYear = sy;
          if (ey && !endYear) endYear = ey;
          continue;
        }
        const gradeMatch = seg.match(/\b(?:cgpa|gpa|grade|score|percentage|mention)\s*[:\-]?\s*([A-Za-z0-9.%/+\s]{1,18})/i);
        if (gradeMatch && !grade) {
          grade = gradeMatch[1].trim();
          continue;
        }
        if (INSTITUTION_RX.test(seg) && !instituteName) {
          instituteName = seg.replace(DATE_RANGE_RX, '').replace(/\(\s*\)/g, '').trim();
        } else if (DEGREE_LINE_RX.test(seg) && !qualification) {
          qualification = seg.replace(DATE_RANGE_RX, '').replace(/\(\s*\)/g, '').trim();
        }
      }

      if (!qualification && isDeg) qualification = line.replace(DATE_RANGE_RX, '').trim();
      if (!instituteName && isInst) instituteName = line.replace(DATE_RANGE_RX, '').trim();

      // Peek at next line if institution or years are placed right below degree
      const nextLine = lines[i + 1] || '';
      if (nextLine && !DEGREE_LINE_RX.test(nextLine)) {
        if (!instituteName && INSTITUTION_RX.test(nextLine)) {
          instituteName = nextLine.replace(DATE_RANGE_RX, '').trim();
        }
        const nextRange = nextLine.match(DATE_RANGE_RX);
        if (nextRange && !startYear && !endYear) {
          startYear = nextRange[1].match(/(?:19|20)\d{2}/)?.[0] || null;
          endYear = nextRange[2].match(/(?:19|20)\d{2}/)?.[0] || null;
        } else if (!endYear) {
          const singleYear = nextLine.match(/\b((?:19|20)\d{2})\b/)?.[1];
          if (singleYear) endYear = singleYear;
        }
        if (!grade) {
          const gm = nextLine.match(/\b(?:cgpa|gpa|percentage|mention)\s*[:\-]?\s*([0-9.]+(?:\s*\/\s*[0-9.]+|\s*%)?|[A-Za-zÀ-ÿ ]{3,15})/i);
          if (gm) grade = gm[1].trim();
        }
      }

      if (!endYear) {
        const range = line.match(DATE_RANGE_RX);
        if (range) {
          startYear = startYear || range[1].match(/(?:19|20)\d{2}/)?.[0] || null;
          endYear = range[2].match(/(?:19|20)\d{2}/)?.[0] || null;
        } else {
          const yr = line.match(/\b((?:19|20)\d{2})\b/)?.[1];
          if (yr) endYear = yr;
        }
      }

      if (!qualification && !instituteName) continue;
      if (qualification && instituteName && qualification.toLowerCase() === instituteName.toLowerCase()) {
        instituteName = '';
      }
      const key = `${qualification.toLowerCase()}|${instituteName.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);

      entries.push({
        qualification: qualification || null,
        instituteName: instituteName || null,
        degree: qualification || null,
        institution: instituteName || null,
        startYear: startYear || null,
        endYear: endYear || null,
        grade: grade || null,
      });

      if (entries.length >= 6) break;
    }
  };

  if (source) tryParseLines(source);
  if (!entries.length && fullText) {
    // Only scan lines that explicitly contain degree keywords when no Education section header exists
    const degLines = fullText
      .split('\n')
      .filter((l) => DEGREE_LINE_RX.test(l) && l.trim().length <= 140)
      .slice(0, 12)
      .join('\n');
    if (degLines) tryParseLines(degLines);
  }

  return entries;
}

function splitRoleAndCompany(headerLine = '') {
  const cleaned = cleanBulletPrefix(headerLine)
    .replace(DATE_RANGE_RX, '')
    .replace(SINCE_DATE_RX, '')
    .replace(/\(\s*\)/g, '')
    .replace(/[\s|,\-–—]+$/g, '')
    .trim();
  if (!cleaned) return { title: '', company: '' };

  // "Senior Engineer at Google" / "Développeur chez Capgemini"
  const atMatch = cleaned.match(/^(.{2,65}?)\s+(?:at|chez|en|@)\s+(.{2,70})$/i);
  if (atMatch) {
    return { title: atMatch[1].trim(), company: atMatch[2].trim() };
  }

  // "Senior Engineer | Google" or "Senior Engineer — Google" or "Senior Engineer - Google"
  const sepParts = cleaned.split(/\s*(?:\||—|–| - )\s*/).map((s) => s.trim()).filter(Boolean);
  if (sepParts.length >= 2) {
    const first = sepParts[0];
    const second = sepParts[1];
    // Swap if company appears first and job role keyword appears second
    if (!JOB_ROLE_HINT_RX.test(first) && JOB_ROLE_HINT_RX.test(second)) {
      return { title: second, company: first };
    }
    return { title: first, company: second };
  }

  // Single fragment — decide whether it looks more like a job title
  if (JOB_ROLE_HINT_RX.test(cleaned) && cleaned.length <= 75) {
    return { title: cleaned, company: '' };
  }
  return { title: '', company: cleaned.length <= 70 ? cleaned : '' };
}

function extractWorkExperience(experienceSection = '', fullText = '') {
  const block = experienceSection || '';
  const entries = [];
  const seen = new Set();

  const pushEntry = (entry) => {
    const title = String(entry.title || '').replace(/[|,;:\-–—]+$/, '').trim().slice(0, 80);
    const company = String(entry.company || '').replace(/[|,;:\-–—]+$/, '').trim().slice(0, 80);
    if (!title && !company) return;
    if (/^(?:experience|work\s+experience|summary|education|skills|responsibilities)$/i.test(title)) return;
    const key = `${title.toLowerCase()}|${company.toLowerCase()}|${String(entry.startDate || '').toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    entries.push({
      title: title || 'Professional',
      company: company || '',
      location: entry.location || null,
      startDate: entry.startDate || null,
      endDate: entry.endDate || null,
      durationText: entry.durationText || null,
      responsibilities: Array.isArray(entry.responsibilities) ? entry.responsibilities.slice(0, 5) : [],
    });
  };

  if (block) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    let current = null;

    for (let i = 0; i < lines.length; i += 1) {
      const raw = lines[i];
      const line = cleanBulletPrefix(raw);
      const isBullet = /^[•·▪▸►◦‣\-*]\s+/.test(raw);
      const dateMatch = line.match(DATE_RANGE_RX);
      const sinceMatch = !dateMatch ? line.match(SINCE_DATE_RX) : null;

      if (!isBullet && (dateMatch || sinceMatch) && line.length <= 140) {
        const startDate = dateMatch ? dateMatch[1].trim() : sinceMatch[1].trim();
        const endDate = dateMatch ? dateMatch[2].trim() : 'Present';
        const durationText = dateMatch ? dateMatch[0].trim() : sinceMatch[0].trim();

        const withoutDate = line.replace(DATE_RANGE_RX, '').replace(SINCE_DATE_RX, '').replace(/[()]/g, '').trim();
        let { title, company } = splitRoleAndCompany(withoutDate);

        // If this line was only a date range, look at the previous 1–2 non-bullet lines
        if (!title && !company) {
          const prev = lines[i - 1] && !/^[•·▪▸►◦‣\-*]\s+/.test(lines[i - 1]) ? lines[i - 1] : '';
          const parsedPrev = splitRoleAndCompany(prev);
          title = parsedPrev.title;
          company = parsedPrev.company;
        }
        // Or if only title/company found, peek at next non-bullet short line for the missing half
        if (title && !company) {
          const next = lines[i + 1] && !/^[•·▪▸►◦‣\-*]\s+/.test(lines[i + 1]) ? lines[i + 1] : '';
          if (next && next.length <= 65 && !DATE_RANGE_RX.test(next) && !JOB_ROLE_HINT_RX.test(next)) {
            company = cleanBulletPrefix(next);
            i += 1;
          }
        }

        if (title || company) {
          if (current) pushEntry(current);
          current = { title, company, startDate, endDate, durationText, responsibilities: [] };
          continue;
        }
      }

      if (!isBullet && /\s+(?:at|chez)\s+/i.test(line) && line.length <= 110) {
        const parsed = splitRoleAndCompany(line);
        if (parsed.title && parsed.company) {
          if (current) pushEntry(current);
          current = {
            title: parsed.title,
            company: parsed.company,
            startDate: null,
            endDate: null,
            durationText: null,
            responsibilities: [],
          };
          continue;
        }
      }

      if (current && isBullet && line.length >= 12 && line.length <= 240 && current.responsibilities.length < 5) {
        current.responsibilities.push(line);
      }
    }
    if (current) pushEntry(current);
  }

  // Fallback for prose/unsectioned CVs: "Role at Company"
  if (!entries.length) {
    const matches = [
      ...String(fullText || '').matchAll(
        /(?:^|[\n•·])\s*([A-Za-z][A-Za-z0-9\s/.\-]{2,55}?)\s+(?:at|chez)\s+([A-Za-z0-9][A-Za-z0-9\s&.'()\-]{2,70}?)(?=\s*\n|\s+\d+\s*(?:years?|yrs?|ans?)|\s*[•·]|\s+Worked|$)/gi,
      ),
    ];
    for (const m of matches) {
      if (entries.length >= 8) break;
      pushEntry({ title: m[1], company: m[2] });
    }
  }

  return entries.slice(0, 10);
}

/** Merge overlapping [startMonth, endMonth] intervals to compute accurate total years of experience. */
function computeYearsFromEntries(entries = []) {
  const intervals = [];
  for (const e of entries) {
    const s = parseMonthYear(e?.startDate || '', false);
    const en = parseMonthYear(e?.endDate || '', true);
    if (!s || !en) continue;
    const startIdx = s.year * 12 + (s.month - 1);
    const endIdx = en.year * 12 + (en.month - 1);
    if (endIdx < startIdx || startIdx < 1965 * 12) continue;
    const maxNow = new Date().getFullYear() * 12 + new Date().getMonth();
    intervals.push([startIdx, Math.min(endIdx + 1, maxNow + 1)]);
  }
  if (!intervals.length) return null;
  intervals.sort((a, b) => a[0] - b[0]);
  let totalMonths = 0;
  let [curStart, curEnd] = intervals[0];
  for (let i = 1; i < intervals.length; i += 1) {
    const [ns, ne] = intervals[i];
    if (ns <= curEnd) {
      curEnd = Math.max(curEnd, ne);
    } else {
      totalMonths += curEnd - curStart;
      curStart = ns;
      curEnd = ne;
    }
  }
  totalMonths += curEnd - curStart;
  const years = Math.round((totalMonths / 12) * 10) / 10;
  return years > 0 && years <= 50 ? years : null;
}

function extractTotalExperience(fullText = '', entries = []) {
  const patterns = [
    /(\d{1,2}(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:total\s+|relevant\s+|work\s+|professional\s+)?experience/i,
    /(?:experience|exp[eé]rience)\s*[:\-]?\s*(\d{1,2}(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?|ans?)/i,
    /(\d{1,2}(?:\.\d+)?)\s*\+?\s*ans?\s+d['’]exp[eé]rience/i,
    /(\d{1,2}(?:\.\d+)?)\s*\+?\s*a[nñ]os?\s+de\s+experiencia/i,
    /(\d{1,2}(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?|ans?)\b/i,
  ];
  for (const rx of patterns) {
    const m = fullText.match(rx);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n >= 0 && n <= 50) return n;
    }
  }
  return computeYearsFromEntries(entries);
}

function extractLanguages(languagesSection = '', fullText = '') {
  const scope = languagesSection || '';
  const rows = [];
  const seen = new Set();

  const scan = (textBlock, requireProficiency = false) => {
    const lines = String(textBlock || '').split(/\n|[,;|•·]/);
    for (const line of lines) {
      const clean = cleanBulletPrefix(line);
      if (!clean || clean.length > 80) continue;
      for (const [label, rx] of KNOWN_LANGUAGES) {
        if (!rx.test(clean)) continue;
        const key = label.toLowerCase();
        if (seen.has(key)) continue;
        const profMatch = clean.match(PROFICIENCY_RX);
        if (requireProficiency && !profMatch) continue;
        seen.add(key);
        rows.push({
          language: label,
          proficiency: profMatch ? profMatch[1].trim() : null,
        });
      }
    }
  };

  if (scope) scan(scope, false);
  if (!rows.length) {
    // Look only for explicit "Languages: English, French" lines when no section exists
    const inlineMatch = fullText.match(/(?:languages?|langues|idiomas)\s*[:\-]\s*([^\n]{3,120})/i);
    if (inlineMatch?.[1]) scan(inlineMatch[1], false);
  }
  return {
    languages: rows.map((r) => r.language),
    languageProficiency: rows,
  };
}

function extractBulletSectionList(sectionText = '', maxItems = 15) {
  if (!sectionText) return [];
  const out = [];
  const seen = new Set();
  for (const raw of sectionText.split('\n')) {
    const line = cleanBulletPrefix(raw);
    if (!line || line.length < 4 || line.length > 180) continue;
    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(line);
    if (out.length >= maxItems) break;
  }
  return out;
}

function parseSalaryAmount(rawNum = '', unit = '') {
  const num = Number(String(rawNum || '').replace(/[, ]+/g, ''));
  if (!Number.isFinite(num) || num <= 0) return null;
  const u = String(unit || '').toLowerCase();
  if (/^(?:lpa|lac|lakh|lakhs)$/.test(u)) return Math.round(num * 100000);
  if (/^(?:k)$/.test(u)) return Math.round(num * 1000);
  if (/^(?:m|million)$/.test(u)) return Math.round(num * 1000000);
  return num;
}

function detectCurrencyCode(snippet = '') {
  const s = String(snippet || '');
  if (/\b(?:xaf|fcfa|cfa)\b/i.test(s)) return 'XAF';
  if (/(?:₹|\binr\b|\brs\.?\b|\blpa\b|\blakhs?\b)/i.test(s)) return 'INR';
  if (/(?:€|\beur\b)/i.test(s)) return 'EUR';
  if (/(?:£|\bgbp\b)/i.test(s)) return 'GBP';
  if (/(?:\$|\busd\b)/i.test(s)) return 'USD';
  return '';
}

function extractCompensationAndNotice(text = '') {
  let currentSalary = null;
  let currentSalaryCurrency = '';
  let expectedSalary = null;
  let expectedSalaryCurrency = '';

  const curMatch = text.match(
    /(?:current\s+(?:ctc|salary|package)|salaire\s+actuel)\s*[:\-]?\s*([₹$€£]|INR|USD|EUR|GBP|XAF|FCFA|Rs\.?)?\s*(\d{1,3}(?:[,\s]\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(lpa|lakhs?|lacs?|k|m|million|xaf|fcfa|cfa|inr|usd|eur|gbp)?/i,
  );
  if (curMatch) {
    currentSalary = parseSalaryAmount(curMatch[2], curMatch[3]);
    currentSalaryCurrency = detectCurrencyCode(curMatch[0]);
  }

  const expMatch = text.match(
    /(?:expected\s+(?:ctc|salary|package)|salaire\s+souhait[eé]|pr[eé]tention\s+salariale)\s*[:\-]?\s*([₹$€£]|INR|USD|EUR|GBP|XAF|FCFA|Rs\.?)?\s*(\d{1,3}(?:[,\s]\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(lpa|lakhs?|lacs?|k|m|million|xaf|fcfa|cfa|inr|usd|eur|gbp)?/i,
  );
  if (expMatch) {
    expectedSalary = parseSalaryAmount(expMatch[2], expMatch[3]);
    expectedSalaryCurrency = detectCurrencyCode(expMatch[0]);
  }

  let noticePeriod = '';
  let noticePeriodInDays = null;
  const noticeMatch = text.match(
    /(?:notice\s+period|pr[eé]avis|availability|disponibilit[eé])\s*[:\-]?\s*(immediate(?:ly)?|imm[eé]diat(?:e|ement)?|\d{1,3}\s*(?:days?|jours?|weeks?|semaines?|months?|mois))/i,
  );
  if (noticeMatch?.[1]) {
    noticePeriod = noticeMatch[1].trim();
    if (/immediate|imm[eé]diat/i.test(noticePeriod)) {
      noticePeriodInDays = 0;
    } else {
      const dm = noticePeriod.match(/(\d{1,3})\s*(days?|jours?|weeks?|semaines?|months?|mois)/i);
      if (dm) {
        const val = Number(dm[1]);
        const unit = dm[2].toLowerCase();
        if (unit.startsWith('month') || unit.startsWith('moi')) noticePeriodInDays = val * 30;
        else if (unit.startsWith('week') || unit.startsWith('sem')) noticePeriodInDays = val * 7;
        else noticePeriodInDays = val;
      }
    }
  }

  return {
    currentSalary,
    currentSalaryCurrency,
    expectedSalary,
    expectedSalaryCurrency,
    currency: expectedSalaryCurrency || currentSalaryCurrency || '',
    noticePeriod,
    noticePeriodInDays,
  };
}

/**
 * Main entry point: extract full ATS-compatible candidate record from cleaned CV text.
 * @param {string} cleanedText
 * @param {string} fileName
 * @param {{ extractName?: (text: string, fileName: string) => { firstName: string, lastName: string } }} [helpers]
 */
export function extractDeterministicResumeData(cleanedText = '', fileName = '', helpers = {}) {
  const text = String(cleanedText || '').trim();
  const sections = parseResumeSections(text);
  const contacts = extractContacts(text);
  const personal = extractPersonalAndLocation(text, sections.header || '');
  const skills = extractSkills(text, sections.skills || '');
  const educationEntries = extractEducationEntries(sections.education || '', text);
  const workExperienceEntries = extractWorkExperience(sections.experience || '', text);
  const experience = extractTotalExperience(text, workExperienceEntries);
  const { languages, languageProficiency } = extractLanguages(sections.languages || '', text);
  const certifications = extractBulletSectionList(sections.certifications || '', 15);
  const honoursAndAwards = extractBulletSectionList(sections.awards || '', 15);
  const courses = extractBulletSectionList(sections.courses || '', 15);
  const volunteers = extractBulletSectionList(sections.volunteers || '', 10);
  const extracurricularActivities = extractBulletSectionList(sections.extracurricular || '', 10);
  const comp = extractCompensationAndNotice(text);

  const nameParts =
    typeof helpers.extractName === 'function'
      ? helpers.extractName(text, fileName) || { firstName: '', lastName: '' }
      : { firstName: '', lastName: '' };

  const primaryRole = workExperienceEntries[0] || null;
  const summary = String(sections.summary || '').slice(0, 1500).trim();
  const educationSummary = educationEntries.length
    ? educationEntries
        .map((e) => [e.qualification, e.instituteName].filter(Boolean).join(' — '))
        .filter(Boolean)
        .join(' | ')
    : String(sections.education || '').slice(0, 600).trim();

  const workHistory = workExperienceEntries.length
    ? workExperienceEntries
        .map((j) =>
          [j.title, j.company ? `at ${j.company}` : '', j.durationText ? `(${j.durationText})` : '']
            .filter(Boolean)
            .join(' '),
        )
        .join('; ')
    : '';

  const detectedLang = detectCvDocumentLanguage(text);

  return {
    sourceLanguage: detectedLang !== 'unknown' ? detectedLang : null,
    firstName: nameParts.firstName || '',
    lastName: nameParts.lastName || '',
    email: contacts.email,
    phone: contacts.phone,
    age: personal.age,
    birthDate: personal.birthDate,
    maritalStatus: personal.maritalStatus,
    nationality: personal.nationality,
    passportNumber: personal.passportNumber,
    currentAddress: personal.currentAddress,
    zip: personal.zip,
    city: personal.city,
    state: personal.state,
    country: personal.country,
    location: personal.location,
    currentCompany: primaryRole?.company || '',
    currentEmployer: primaryRole?.company || '',
    designation: primaryRole?.title || '',
    currentDesignation: primaryRole?.title || '',
    experience,
    totalExperience: experience,
    linkedinUrl: contacts.linkedinUrl,
    githubUrl: contacts.githubUrl,
    twitterUrl: contacts.twitterUrl,
    facebookUrl: contacts.facebookUrl,
    stackOverflowUrl: contacts.stackOverflowUrl,
    xingUrl: contacts.xingUrl,
    skypeId: contacts.skypeId,
    website: contacts.website,
    portfolioUrl: contacts.portfolioUrl,
    portfolioLinks: contacts.portfolioLinks,
    source: 'Other',
    priority: 'Medium',
    tags: skills.slice(0, 6),
    skills,
    expectedSalary: comp.expectedSalary,
    expectedSalaryCurrency: comp.expectedSalaryCurrency,
    currentSalary: comp.currentSalary,
    currentSalaryCurrency: comp.currentSalaryCurrency,
    currency: comp.currency,
    noticePeriod: comp.noticePeriod,
    noticePeriodInDays: comp.noticePeriodInDays,
    education: educationSummary,
    educationRaw: String(sections.education || '').trim(),
    experienceRaw: String(sections.experience || '').trim(),
    languages,
    languageProficiency,
    certifications,
    honoursAndAwards,
    courses,
    volunteers,
    extracurricularActivities,
    summary,
    workHistory,
    educationEntries,
    workExperienceEntries,
    rawEmailsFound: contacts.rawEmailsFound,
    rawPhonesFound: contacts.rawPhonesFound,
  };
}
