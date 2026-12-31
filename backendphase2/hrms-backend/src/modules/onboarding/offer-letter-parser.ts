import path from 'path';
import mammoth from 'mammoth';

export interface ParsedOfferLetter {
  name: string;
  email: string;
  phone: string;
  role: string;
  department: string;
  joiningDate: string; // YYYY-MM-DD
  country: string;
  city: string;
  currencyCode: string;
  monthlyGross: number | null;
  annualGross: number | null;
  basicSalary: number | null;
  additionalSalary: number | null;
  transportAllowance: number | null;
  clientName: string;
  confidence: Record<string, 'high' | 'medium' | 'missing'>;
  matchedFields: number;
  totalFields: number;
  rawTextPreview: string;
}

/** Extract plain text from PDF, DOCX, or TXT buffer using installed libraries. */
export async function extractOfferLetterText(buffer: Buffer, originalName: string): Promise<string> {
  const ext = path.extname(originalName || '').toLowerCase();

  if (ext === '.pdf') {
    // pdf-parse v2 exports PDFParse class
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const pdfParseMod = require('pdf-parse');
    if (typeof pdfParseMod?.PDFParse === 'function') {
      const parser = new pdfParseMod.PDFParse({ data: buffer });
      try {
        const result = await parser.getText();
        return String(result?.text || '');
      } finally {
        if (typeof parser.destroy === 'function') {
          await parser.destroy().catch(() => {});
        }
      }
    }
    if (typeof pdfParseMod === 'function') {
      const result = await pdfParseMod(buffer);
      return String(result?.text || '');
    }
    throw new Error('PDF parser is unavailable.');
  }

  if (ext === '.docx') {
    const result = await mammoth.extractRawText({ buffer });
    return String(result?.value || '');
  }

  if (ext === '.txt' || ext === '.doc') {
    return buffer.toString('utf8');
  }

  throw new Error(`Unsupported offer letter format (${ext || 'unknown'}). Upload PDF, DOCX, or TXT.`);
}

function cleanLine(s: string) {
  return String(s || '')
    .replace(/\s+/g, ' ')
    .replace(/^[:\-–—•\s]+|[:\-–—\s.,;]+$/g, '')
    .trim();
}

function parseAmount(raw?: string | null): number | null {
  if (!raw) return null;
  const s = String(raw).trim();
  const kMatch = s.match(/^([\d.,\s]+)\s*k\b/i);
  if (kMatch) {
    const num = Number(kMatch[1].replace(/[,\s]/g, ''));
    return Number.isFinite(num) && num > 0 ? Math.round(num * 1000 * 100) / 100 : null;
  }
  const lpaMatch = s.match(/^([\d.,\s]+)\s*(?:lpa|lakhs?|lac)\b/i);
  if (lpaMatch) {
    const num = Number(lpaMatch[1].replace(/[,\s]/g, ''));
    return Number.isFinite(num) && num > 0 ? Math.round(num * 100000 * 100) / 100 : null;
  }
  // Remove spaces used as thousand separators (French/Cameroon format: 1 250 000)
  let normalized = s.replace(/[\u00A0\s]/g, '');
  // If both dot and comma exist, decide decimal vs thousand separator
  if (normalized.includes('.') && normalized.includes(',')) {
    if (normalized.lastIndexOf(',') > normalized.lastIndexOf('.')) {
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = normalized.replace(/,/g, '');
    }
  } else if (/^\d{1,3}(?:\.\d{3})+$/.test(normalized)) {
    normalized = normalized.replace(/\./g, '');
  } else if (/^\d{1,3}(?:,\d{3})+$/.test(normalized)) {
    normalized = normalized.replace(/,/g, '');
  } else {
    normalized = normalized.replace(/,/g, '');
  }
  const n = Number(normalized);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

const MONTHS: Record<string, string> = {
  jan: '01', january: '01', janvier: '01', janv: '01',
  feb: '02', february: '02', fevrier: '02', 'février': '02', fev: '02',
  mar: '03', march: '03', mars: '03',
  apr: '04', april: '04', avril: '04', avr: '04',
  may: '05', mai: '05',
  jun: '06', june: '06', juin: '06',
  jul: '07', july: '07', juillet: '07', juil: '07',
  aug: '08', august: '08', aout: '08', 'août': '08',
  sep: '09', sept: '09', september: '09', septembre: '09',
  oct: '10', october: '10', octobre: '10',
  nov: '11', november: '11', novembre: '11',
  dec: '12', december: '12', decembre: '12', 'décembre': '12',
};

function parseDateToIso(raw?: string | null): string {
  if (!raw) return '';
  const s = raw.trim();
  const iso = s.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  const dmy = s.match(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})\b/);
  if (dmy) {
    const d = dmy[1].padStart(2, '0');
    const m = dmy[2].padStart(2, '0');
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      return `${dmy[3]}-${m}-${d}`;
    }
  }

  const textDmy = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-zÀ-ÿ]+)[,\s]+(\d{4})\b/i);
  if (textDmy) {
    const m = MONTHS[textDmy[2].toLowerCase()];
    if (m) return `${textDmy[3]}-${m}-${textDmy[1].padStart(2, '0')}`;
  }

  const textMdy = s.match(/\b([A-Za-zÀ-ÿ]+)\s+(\d{1,2})(?:st|nd|rd|th)?[,\s]+(\d{4})\b/i);
  if (textMdy) {
    const m = MONTHS[textMdy[1].toLowerCase()];
    if (m) return `${textMdy[3]}-${m}-${textMdy[2].padStart(2, '0')}`;
  }
  return '';
}

function firstMatch(text: string, patterns: RegExp[]): string {
  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[1]) {
      const cleaned = cleanLine(m[1]);
      if (cleaned.length >= 2) return cleaned;
    }
  }
  return '';
}

function firstAmount(text: string, patterns: RegExp[]): number | null {
  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[1]) {
      const val = parseAmount(m[1]);
      if (val && val > 0) return val;
    }
  }
  return null;
}

/** Deterministic bilingual (EN / FR) Cameroon-ready offer letter parser. */
export function parseOfferLetterText(rawText: string): ParsedOfferLetter {
  const text = String(rawText || '').replace(/\r\n/g, '\n');

  const name = firstMatch(text, [
    /(?:candidate\s*name|employee\s*name|full\s*name|nom\s*(?:complet|du\s*candidat|et\s*pr[ée]noms?)?)\s*[:\-]\s*([^\n,;]{2,60})/i,
    /\b(?:dear|bonjour|madame|monsieur|mr\.?|ms\.?|mrs\.?|m\.|mme\.?)\s+([A-ZÀ-Ý][A-Za-zÀ-ÿ'\-]+(?:\s+[A-ZÀ-Ý][A-Za-zÀ-ÿ'\-]+){1,3})/m,
    /\boffer\s+(?:of\s+employment\s+)?(?:for|to)\s+([A-ZÀ-Ý][A-Za-zÀ-ÿ'\-]+(?:\s+[A-ZÀ-Ý][A-Za-zÀ-ÿ'\-]+){1,3})/i,
  ]);

  // Prefer explicitly labelled email (avoids grabbing company header HR email)
  const labelledEmail = text.match(/(?:email|e-mail|courriel|mail)\s*[:\-]\s*([a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,})/i);
  const allEmails = text.match(/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g) || [];
  const email = (
    labelledEmail?.[1] ||
    allEmails.find((e) => !/^(?:hr|info|contact|careers|jobs|admin|noreply)@/i.test(e)) ||
    allEmails[0] ||
    ''
  ).toLowerCase();

  // Prefer explicitly labelled phone (keeps full international prefix like +237 ...)
  const labelledPhone = text.match(/(?:phone|mobile|tel|telephone|t[ée]l(?:[ée]phone)?|whatsapp)\s*[:\-.]?\s*(\+?[\d][\d\s\-().]{7,20})/i);
  const phoneMatch = text.match(/(?:\+?\d{1,3}[\s\-]?)?(?:\(?\d{2,4}\)?[\s\-]?){2,4}\d{2,4}/g);
  const phone = (
    labelledPhone?.[1]?.trim() ||
    (phoneMatch || []).find((p) => {
      const digits = p.replace(/\D/g, '');
      return digits.length >= 8 && digits.length <= 15 && !/^(19|20)\d{6}$/.test(digits);
    })?.trim() ||
    ''
  );

  const role = firstMatch(text, [
    /(?:position|job\s*title|role|designation|title|poste(?:\s+de)?|fonction)\s*[:\-]\s*([^\n,;]{2,70})/i,
    /(?:position\s+of|role\s+of|as\s+(?:a|an))\s+([A-Z][A-Za-z0-9 &\/\-]{2,55}?)(?:\s+(?:at|in|with|starting|reporting|effective|based)\b|[.,\n])/i,
  ]);

  const department = firstMatch(text, [
    /(?:department|division|team|business\s*unit|d[ée]partement|service)\s*[:\-]\s*([^\n,;]{2,60})/i,
  ]);

  const rawDate = firstMatch(text, [
    /(?:start\s*date|joining\s*date|date\s*of\s*joining|effective\s*date|commencement\s*date|date\s*de\s*(?:prise\s*de\s*service|d[ée]but|d['’]embauche))\s*[:\-]?\s*([A-Za-zÀ-ÿ0-9\/.,\- ]{6,30})/i,
    /\b(?:start(?:ing)?\s+on|join(?:ing)?\s+on|effective\s+from|à\s+compter\s+du)\s+([A-Za-zÀ-ÿ0-9\/.,\- ]{6,25})/i,
  ]);
  const joiningDate = parseDateToIso(rawDate) || parseDateToIso(text.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0]);

  const clientName = firstMatch(text, [
    /(?:client(?:\s*company)?|deployed\s+(?:to|at)|assigned\s+(?:to|at)|site)\s*[:\-]\s*([^\n,;]{2,70})/i,
  ]);

  const rawLocation = firstMatch(text, [
    /(?:work\s*location|office\s*location|location|base\s*city|city|lieu\s*de\s*travail|ville|site)\s*[:\-]\s*([^\n]{2,70})/i,
  ]);

  let country = '';
  let city = '';
  const combinedLoc = `${rawLocation} ${text}`.toLowerCase();
  if (/cameroon|cameroun|douala|yaound[ée]|kribi|bafoussam|garoua|limbe|buea/i.test(combinedLoc)) {
    country = 'Cameroon';
    const cityMatch = `${rawLocation} ${text}`.match(/\b(Douala|Yaound[ée]|Kribi|Bafoussam|Garoua|Limbe|Buea)\b/i);
    city = cityMatch ? cityMatch[1] : rawLocation.split(',')[0]?.trim() || 'Douala';
  } else if (/chad|tchad|n['’]?djamena/i.test(combinedLoc)) {
    country = 'Chad';
    city = "N'Djamena";
  } else if (/india|bengaluru|bangalore|mumbai|delhi|hyderabad|pune|chennai/i.test(combinedLoc)) {
    country = 'India';
    const cityMatch = `${rawLocation} ${text}`.match(/\b(Bengaluru|Bangalore|Mumbai|New Delhi|Delhi|Hyderabad|Pune|Chennai)\b/i);
    city = cityMatch ? cityMatch[1] : rawLocation.split(',')[0]?.trim() || '';
  } else if (/uae|dubai|abu\s*dhabi|emirates/i.test(combinedLoc)) {
    country = 'UAE';
    city = /abu\s*dhabi/i.test(combinedLoc) ? 'Abu Dhabi' : 'Dubai';
  } else if (rawLocation) {
    const parts = rawLocation.split(',').map((s) => cleanLine(s));
    city = parts[0] || '';
    country = parts[parts.length - 1] !== city ? parts[parts.length - 1] : '';
  }

  let currencyCode = '';
  if (/\b(?:XAF|FCFA|CFA)\b/i.test(text)) currencyCode = 'XAF';
  else if (/\bINR\b|₹|Rs\.?/i.test(text)) currencyCode = 'INR';
  else if (/\bAED\b|Dirham/i.test(text)) currencyCode = 'AED';
  else if (/\bUSD\b|\$/i.test(text)) currencyCode = 'USD';
  else if (/\bEUR\b|€/i.test(text)) currencyCode = 'EUR';
  else if (/\bSGD\b/i.test(text)) currencyCode = 'SGD';
  else if (country === 'Cameroon' || country === 'Chad') currencyCode = 'XAF';
  else if (country === 'India') currencyCode = 'INR';
  else if (country === 'UAE') currencyCode = 'AED';
  else currencyCode = 'XAF';

  const amtPattern = '([\\d][\\d\\s,.]*(?:\\s*(?:k|lpa|lakhs?|lac))?)';
  const basicSalary = firstAmount(text, [
    new RegExp(`(?:basic\\s*salary|base\\s*salary|salaire\\s*de\\s*base)\\s*[:\\-]?\\s*(?:XAF|FCFA|INR|USD|EUR|AED|₹|\\$)?\\s*${amtPattern}`, 'i'),
  ]);
  const additionalSalary = firstAmount(text, [
    new RegExp(`(?:additional\\s*salary|sursalaire|over\\s*salary)\\s*[:\\-]?\\s*(?:XAF|FCFA|INR|USD|EUR|AED|₹|\\$)?\\s*${amtPattern}`, 'i'),
  ]);
  const transportAllowance = firstAmount(text, [
    new RegExp(`(?:transport(?:\\s*allowance)?|indemnit[ée]\\s*de\\s*transport)\\s*[:\\-]?\\s*(?:XAF|FCFA|INR|USD|EUR|AED|₹|\\$)?\\s*${amtPattern}`, 'i'),
  ]);

  let monthlyGross = firstAmount(text, [
    new RegExp(`(?:monthly\\s*gross(?:\\s*salary)?|gross\\s*monthly(?:\\s*salary)?|monthly\\s*salary|salaire\\s*brut\\s*mensuel|salaire\\s*mensuel)\\s*[:\\-]?\\s*(?:XAF|FCFA|INR|USD|EUR|AED|₹|\\$)?\\s*${amtPattern}`, 'i'),
    new RegExp(`${amtPattern}\\s*(?:XAF|FCFA|CFA|INR|USD|EUR|AED)\\s*(?:per\\s*month|/\\s*mo(?:nth)?|par\\s*mois|mensuel)`, 'i'),
  ]);

  let annualGross = firstAmount(text, [
    new RegExp(`(?:annual\\s*(?:gross\\s*)?(?:salary|compensation|package|ctc)|gross\\s*annual(?:\\s*salary)?|yearly\\s*salary|salaire\\s*(?:brut\\s*)?annuel)\\s*[:\\-]?\\s*(?:XAF|FCFA|INR|USD|EUR|AED|₹|\\$)?\\s*${amtPattern}`, 'i'),
    new RegExp(`${amtPattern}\\s*(?:XAF|FCFA|CFA|INR|USD|EUR|AED)\\s*(?:per\\s*(?:year|annum)|/\\s*(?:yr|year|annum)|par\\s*an|annuel)`, 'i'),
  ]);

  // If components were extracted without explicit gross, sum them
  if (!monthlyGross && (basicSalary || additionalSalary || transportAllowance)) {
    monthlyGross = Math.round(((basicSalary || 0) + (additionalSalary || 0) + (transportAllowance || 0)) * 100) / 100;
  }

  // Reconcile monthly <-> annual automatically
  if (monthlyGross && !annualGross) {
    annualGross = Math.round(monthlyGross * 12 * 100) / 100;
  } else if (annualGross && !monthlyGross) {
    monthlyGross = Math.round((annualGross / 12) * 10000) / 10000;
  }

  const confidence: Record<string, 'high' | 'medium' | 'missing'> = {
    name: name ? 'high' : 'missing',
    email: email ? 'high' : 'missing',
    phone: phone ? 'medium' : 'missing',
    role: role ? 'high' : 'missing',
    department: department ? 'high' : 'missing',
    joiningDate: joiningDate ? 'high' : 'missing',
    country: country ? 'high' : 'missing',
    city: city ? 'medium' : 'missing',
    currencyCode: currencyCode ? 'high' : 'missing',
    monthlyGross: monthlyGross ? 'high' : 'missing',
    annualGross: annualGross ? 'high' : 'missing',
  };
  const keys = Object.keys(confidence);
  const matchedFields = keys.filter((k) => confidence[k] !== 'missing').length;

  return {
    name,
    email,
    phone,
    role,
    department,
    joiningDate,
    country,
    city,
    currencyCode,
    monthlyGross,
    annualGross,
    basicSalary,
    additionalSalary,
    transportAllowance,
    clientName,
    confidence,
    matchedFields,
    totalFields: keys.length,
    rawTextPreview: text.trim().slice(0, 2000),
  };
}
