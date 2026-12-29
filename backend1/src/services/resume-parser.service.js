const { GoogleGenerativeAI } = require('@google/generative-ai');
const Anthropic = require('@anthropic-ai/sdk');
const OpenAI = require('openai');
const { Mistral } = require('@mistralai/mistralai');
const path = require('path');
const { extractPdfText } = require('../utils/pdfTextExtract.util');
const {
  buildCvExtractionPrompt,
  migrateLegacyExtraction,
  emptyExtraction,
  isKnownLanguage,
} = require('./cv-extraction-schema');
const { enrichPersonalInformationFromResumeText } = require('../utils/person-name.util');
const { extractDeterministicPhase1Resume } = require('./resume-deterministic-fallback.service');

const HARD_COOLDOWN_MS = 10 * 60 * 1000;
const TRANSIENT_COOLDOWN_MS = 90 * 1000;
const TRANSIENT_WINDOW_MS = 60 * 1000;
const providerBreakers = new Map();

function getBreaker(name) {
  if (!providerBreakers.has(name)) {
    providerBreakers.set(name, { openUntil: 0, transientCount: 0, windowStart: 0 });
  }
  return providerBreakers.get(name);
}

function isProviderOpen(name) {
  return getBreaker(name).openUntil > Date.now();
}

function recordProviderSuccess(name) {
  const b = getBreaker(name);
  b.openUntil = 0;
  b.transientCount = 0;
  b.windowStart = 0;
}

function recordProviderFailure(name, err) {
  const b = getBreaker(name);
  const now = Date.now();
  const status = err?.status ?? err?.response?.status ?? err?.statusCode;
  const msg = String(err?.message || err || '').toLowerCase();
  const isHard =
    status === 401 ||
    status === 402 ||
    status === 403 ||
    status === 429 ||
    /401|403|429|invalid.{0,20}key|authentication_error|quota|rate.?limit|billing/.test(msg);
  if (isHard) {
    b.openUntil = now + HARD_COOLDOWN_MS;
    b.transientCount = 0;
    console.warn(`  ⚠️ [circuit] ${name} opened for 10 min (status=${status ?? 'n/a'})`);
    return;
  }
  const isTransient =
    err?.code === 'AI_TIMEOUT' ||
    (status >= 500 && status <= 599) ||
    /timeout|timed out|econnreset|econnrefused|fetch failed|overloaded/.test(msg);
  if (isTransient) {
    if (!b.windowStart || now - b.windowStart > TRANSIENT_WINDOW_MS) {
      b.windowStart = now;
      b.transientCount = 1;
    } else {
      b.transientCount += 1;
    }
    if (b.transientCount >= 2) {
      b.openUntil = now + TRANSIENT_COOLDOWN_MS;
      b.transientCount = 0;
      console.warn(`  ⚠️ [circuit] ${name} opened for 90s after repeated transient errors`);
    }
  }
}

function safeParseAiJson(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    const stripped = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    try {
      return JSON.parse(stripped);
    } catch {
      const start = stripped.indexOf('{');
      const end = stripped.lastIndexOf('}');
      if (start !== -1 && end > start) {
        try {
          return JSON.parse(stripped.slice(start, end + 1));
        } catch {
          return null;
        }
      }
      return null;
    }
  }
}

/** Treat placeholder .env values as unset so fallbacks can run. */
function isConfiguredApiKey(value) {
  const key = String(value || '').trim();
  if (!key || key.length < 8) return false;
  const lower = key.toLowerCase();
  const placeholderHints = [
    'your-key',
    'your_key',
    'your-api',
    'api-key-here',
    'changeme',
    'placeholder',
    'insert',
    'example',
    'todo',
    'replace',
  ];
  return !placeholderHints.some((hint) => lower.includes(hint));
}

const MISTRAL_API_KEY = isConfiguredApiKey(process.env.MISTRAL_API_KEY)
  ? process.env.MISTRAL_API_KEY
  : null;
const GEMINI_API_KEY = isConfiguredApiKey(process.env.GEMINI_API_KEY)
  ? process.env.GEMINI_API_KEY
  : null;
const ANTHROPIC_API_KEY = isConfiguredApiKey(process.env.ANTHROPIC_API_KEY)
  ? process.env.ANTHROPIC_API_KEY
  : null;
const OPENAI_API_KEY = isConfiguredApiKey(process.env.OPENAI_API_KEY)
  ? process.env.OPENAI_API_KEY
  : null;

const MISTRAL_CHAT_MODEL =
  process.env.MISTRAL_CHAT_MODEL?.trim() || 'mistral-small-latest';

const mistral = MISTRAL_API_KEY ? new Mistral({ apiKey: MISTRAL_API_KEY }) : null;
const genAI = GEMINI_API_KEY ? new GoogleGenerativeAI(GEMINI_API_KEY) : null;
const anthropic = ANTHROPIC_API_KEY ? new Anthropic({ apiKey: ANTHROPIC_API_KEY }) : null;
const openai = OPENAI_API_KEY ? new OpenAI({ apiKey: OPENAI_API_KEY }) : null;

/** Hard ceiling for a single provider call (ms). Env: CV_PARSER_AI_TIMEOUT_MS */
function getAiTimeoutMs() {
  const raw = Number(process.env.CV_PARSER_AI_TIMEOUT_MS);
  if (Number.isFinite(raw) && raw >= 5000) return Math.min(raw, 180000);
  return 18000;
}

/** Output token budget. Env: CV_PARSER_MAX_TOKENS (default 8192; was historically 16384). */
function getCvParserMaxTokens() {
  const raw = Number(process.env.CV_PARSER_MAX_TOKENS);
  if (Number.isFinite(raw) && raw >= 2048) return Math.min(raw, 16384);
  return 8192;
}

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${label || 'AI request'} timed out after ${ms}ms`);
      err.code = 'AI_TIMEOUT';
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/**
 * STEP 1: PDF Upload
 * (Handled by multer middleware in controller)
 */

/**
 * STEP 2: Parse Document
 * Extract FULL RAW TEXT from PDF or DOCX
 * Do NOT extract fields using regex or AI here
 */
async function parseDocument(buffer, extension) {
  try {
    console.log(`\n📄 STEP 2: Document Parsing (${extension})`);
    let rawText = '';

    if (extension === '.pdf') {
      const { text, engine } = await extractPdfText(buffer);
      rawText = text;
      if (engine !== 'pdf-parse') {
        console.log(`  ℹ️ PDF extracted via ${engine} (fallback)`);
      }
    } else if (extension === '.docx' || extension === '.doc') {
      const mammoth = require('mammoth');
      const result = await mammoth.extractRawText({ buffer });
      rawText = result.value;
    } else if (extension === '.txt') {
      // Synthetic golden fixtures / plain-text resumes (UTF-8)
      rawText = Buffer.isBuffer(buffer) ? buffer.toString('utf8') : String(buffer || '');
    } else {
      throw new Error(`Unsupported extension for text extraction: ${extension}`);
    }

    console.log(`  ✅ Raw text extracted, length: ${rawText.length} characters`);
    
    return {
      rawText: rawText
    };
  } catch (error) {
    console.error('Error parsing document:', error);
    throw new Error(`Failed to parse document: ${error.message}`);
  }
}

const { isJunkPortfolioUrl } = require('../utils/portfolioLinkFilter.util');

/**
 * Extract portfolio URLs (GitHub, LinkedIn, Behance, Dribbble, etc.) from text
 */
function extractPortfolioUrls(text) {
  const urls = [];
  const urlPatterns = [
    // GitHub
    { pattern: /(?:https?:\/\/)?(?:www\.)?github\.com\/[\w-]+(?:\/[\w-]+)?/gi, type: 'GitHub' },
    // LinkedIn (already extracted separately, but include here too)
    { pattern: /(?:https?:\/\/)?(?:www\.)?linkedin\.com\/(?:in|profile)\/[\w-]+/gi, type: 'LinkedIn' },
    // Behance
    { pattern: /(?:https?:\/\/)?(?:www\.)?behance\.net\/[\w-]+/gi, type: 'Behance' },
    // Dribbble
    { pattern: /(?:https?:\/\/)?(?:www\.)?dribbble\.com\/[\w-]+/gi, type: 'Dribbble' },
    // Medium
    { pattern: /(?:https?:\/\/)?(?:www\.)?medium\.com\/@?[\w-]+/gi, type: 'Medium' },
    // Personal Blog/Website
    { pattern: /(?:https?:\/\/)?(?:www\.)?[\w-]+\.(?:com|net|org|io|dev|me|co|website)(?:\/[\w-]+)*/gi, type: 'Portfolio Website' },
    // YouTube
    { pattern: /(?:https?:\/\/)?(?:www\.)?(?:youtube\.com\/(?:channel\/|user\/|c\/)|youtu\.be\/)[\w-]+/gi, type: 'YouTube' },
  ];

  urlPatterns.forEach(({ pattern, type }) => {
    const matches = text.match(pattern);
    if (matches) {
      matches.forEach(match => {
        // Normalize URL
        let url = match.trim();
        if (!url.startsWith('http://') && !url.startsWith('https://')) {
          url = `https://${url}`;
        }
        
        // Avoid duplicates, email addresses, and junk hosts (e.g. b.com)
        if (
          !urls.find((u) => u.url === url) &&
          !url.includes('@') &&
          !isJunkPortfolioUrl(url)
        ) {
          urls.push({
            url: url,
            linkType: type,
            title: type === 'GitHub' ? 'GitHub Profile' : 
                   type === 'LinkedIn' ? 'LinkedIn Profile' :
                   type === 'Behance' ? 'Behance Portfolio' :
                   type === 'Dribbble' ? 'Dribbble Portfolio' :
                   type === 'Medium' ? 'Medium Blog' :
                   type === 'YouTube' ? 'YouTube Channel' :
                   'Portfolio Website',
            description: null,
          });
        }
      });
    }
  });

  return urls;
}

/**
 * STEP 3: Text Cleaning
 * Clean the text before sending to AI
 * DO NOT extract any data here
 */
function cleanText(rawText) {
  console.log('\n🧹 STEP 3: Text Cleaning');
  
  if (!rawText) return '';
  
  let cleaned = rawText;
  
  // Remove extra spaces (multiple spaces to single space)
  cleaned = cleaned.replace(/[ \t]+/g, ' ');
  
  // Remove multiple line breaks (more than 2 consecutive newlines to double newline)
  cleaned = cleaned.replace(/\n{3,}/g, '\n\n');
  
  // Normalize line endings (Windows/Mac to Unix)
  cleaned = cleaned.replace(/\r\n/g, '\n');
  cleaned = cleaned.replace(/\r/g, '\n');
  
  // Remove leading/trailing whitespace from each line
  cleaned = cleaned.split('\n').map(line => line.trim()).join('\n');
  
  // Remove page numbers and headers/footers (common patterns)
  cleaned = cleaned.replace(/Page\s+\d+\s+of\s+\d+/gi, '');
  cleaned = cleaned.replace(/^\d+$/gm, ''); // Standalone numbers (likely page numbers)
  
  // Remove unnecessary characters but keep essential formatting
  // Keep: letters, numbers, spaces, newlines, common punctuation
  // Remove: special control characters
  cleaned = cleaned.replace(/[\x00-\x08\x0B-\x0C\x0E-\x1F\x7F]/g, '');
  
  // Normalize encoding issues
  cleaned = cleaned.replace(/[\u200B-\u200D\uFEFF]/g, ''); // Zero-width characters
  
  // Remove empty lines at start and end
  cleaned = cleaned.trim();
  
  console.log(`  ✅ Text cleaned, length: ${cleaned.length} characters`);
  
  return cleaned;
}

/**
 * STEP 4: Send FULL Resume Text to Google Gemini
 * AI should ONLY convert the resume text into structured JSON
 * Do NOT summarize, modify content meaning, or remove sections
 */
async function structureResumeWithAI(cleanResumeText) {
  console.log('\n🤖 STEP 4: Sending FULL Resume Text to OpenAI (full profile extraction)');

  const prompt = buildCvExtractionPrompt(cleanResumeText);
  const { OPENAI_CHAT_MODEL } = require('../config/openaiModel');
  const openAiOnly = process.env.CV_PARSER_OPENAI_ONLY !== 'false';
  const aiTimeoutMs = getAiTimeoutMs();
  const maxTokens = getCvParserMaxTokens();

  let responseText = '';
  let lastError = null;

  if (openai && !isProviderOpen('openai')) {
    try {
      console.log(`  📤 Using OpenAI (${OPENAI_CHAT_MODEL}, max_tokens=${maxTokens}, timeout=${aiTimeoutMs}ms)...`);
      const completion = await withTimeout(
        openai.chat.completions.create({
          messages: [
            {
              role: 'system',
              content:
                'You extract structured candidate profile data from resumes. Respond with valid JSON only.',
            },
            { role: 'user', content: prompt },
          ],
          model: OPENAI_CHAT_MODEL,
          temperature: 0.2,
          max_tokens: maxTokens,
          response_format: { type: 'json_object' },
        }),
        aiTimeoutMs,
        'OpenAI',
      );
      responseText = completion.choices[0]?.message?.content?.trim() || '';
      if (responseText) {
        recordProviderSuccess('openai');
        console.log(`  ✅ Successfully used OpenAI (${OPENAI_CHAT_MODEL})`);
      }
    } catch (openaiError) {
      lastError = openaiError;
      console.warn(
        `  ⚠️ OpenAI failed (${OPENAI_CHAT_MODEL}): ${openaiError?.message || openaiError}`
      );
      if (openaiError?.message?.includes('response_format')) {
        try {
          const completion = await withTimeout(
            openai.chat.completions.create({
              messages: [{ role: 'user', content: prompt }],
              model: OPENAI_CHAT_MODEL,
              temperature: 0.2,
              max_tokens: maxTokens,
            }),
            aiTimeoutMs,
            'OpenAI-retry',
          );
          responseText = completion.choices[0]?.message?.content?.trim() || '';
          if (responseText) recordProviderSuccess('openai');
        } catch (retryErr) {
          lastError = retryErr;
          recordProviderFailure('openai', retryErr);
        }
      } else {
        recordProviderFailure('openai', openaiError);
      }
    }
  } else if (openai) {
    console.warn('  ⚠️ OpenAI skipped (circuit cooldown active)');
  } else {
    console.warn('  ⚠️ OpenAI not configured (missing or placeholder OPENAI_API_KEY)');
  }

  const tryFallbackProviders = !openAiOnly || !responseText;

  if (tryFallbackProviders && !responseText && mistral && !isProviderOpen('mistral')) {
    try {
      console.log(`  📤 Using Mistral (${MISTRAL_CHAT_MODEL}, timeout=${aiTimeoutMs}ms)...`);
      const chatResponse = await withTimeout(
        mistral.chat.complete({
          model: MISTRAL_CHAT_MODEL,
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.3,
          maxTokens: Math.min(maxTokens, 8192),
        }),
        aiTimeoutMs,
        'Mistral',
      );
      responseText = chatResponse.choices[0]?.message?.content?.trim() || '';
      if (responseText) {
        recordProviderSuccess('mistral');
        console.log(`  ✅ Successfully used Mistral (${MISTRAL_CHAT_MODEL})`);
      }
    } catch (mistralError) {
      lastError = mistralError;
      recordProviderFailure('mistral', mistralError);
      console.warn(`  ⚠️ Mistral failed: ${mistralError?.message || mistralError}`);
    }
  }

  if (tryFallbackProviders && !responseText && genAI && !isProviderOpen('gemini')) {
    try {
      const geminiModel = process.env.GEMINI_CHAT_MODEL?.trim() || 'gemini-2.0-flash';
      console.log(`  📤 Using Google Gemini (${geminiModel}, timeout=${aiTimeoutMs}ms)...`);
      const model = genAI.getGenerativeModel({ model: geminiModel });
      const result = await withTimeout(model.generateContent(prompt), aiTimeoutMs, 'Gemini');
      const response = await result.response;
      responseText = response.text().trim();
      if (responseText) {
        recordProviderSuccess('gemini');
        console.log('  ✅ Successfully used Google Gemini');
      }
    } catch (geminiError) {
      lastError = geminiError;
      recordProviderFailure('gemini', geminiError);
      console.warn(`  ⚠️ Gemini failed: ${geminiError?.message || geminiError}`);
    }
  }

  if (tryFallbackProviders && !responseText && anthropic && !isProviderOpen('anthropic')) {
    try {
      const anthropicModel = process.env.ANTHROPIC_CHAT_MODEL?.trim() || 'claude-sonnet-4-20250514';
      console.log(`  📤 Using Anthropic Claude (${anthropicModel}, timeout=${aiTimeoutMs}ms)...`);
      const message = await withTimeout(
        anthropic.messages.create({
          model: anthropicModel,
          max_tokens: Math.min(maxTokens, 4096),
          messages: [{ role: 'user', content: prompt }],
        }),
        aiTimeoutMs,
        'Anthropic',
      );
      responseText = message.content[0]?.text?.trim() || '';
      if (responseText) {
        recordProviderSuccess('anthropic');
        console.log(`  ✅ Successfully used Anthropic Claude (${anthropicModel})`);
      }
    } catch (anthropicError) {
      lastError = anthropicError;
      recordProviderFailure('anthropic', anthropicError);
      console.warn(`  ⚠️ Anthropic failed: ${anthropicError?.message || anthropicError}`);
    }
  }

  if (!responseText) {
    console.warn(
      `  ⚠️ All AI providers unavailable (${lastError?.message || 'no provider ready'}) — using deterministic fallback engine`
    );
    const fallbackData = extractDeterministicPhase1Resume(cleanResumeText);
    console.log('\n📊 FALLBACK EXTRACTED DATA SUMMARY:');
    console.log('  Personal Info:', fallbackData.personalInformation?.fullName || 'Not found');
    console.log('  Education Entries:', fallbackData.education?.length || 0);
    console.log('  Work Experience Entries:', fallbackData.workExperience?.length || 0);
    console.log('  Skills:', fallbackData.skills?.length || 0);
    console.log('  Languages:', fallbackData.languages?.length || 0);
    return fallbackData;
  }

  try {
    const parsedJson = safeParseAiJson(responseText);
    if (!parsedJson || typeof parsedJson !== 'object') {
      throw new Error('AI returned malformed JSON');
    }
    const structuredData = migrateLegacyExtraction(parsedJson);
    console.log('  ✅ Resume structured successfully');

    console.log('\n📊 EXTRACTED DATA SUMMARY:');
    console.log('  Personal Info:', structuredData.personalInformation?.fullName || 'Not found');
    console.log('  Summary:', structuredData.summary ? '✅' : '—');
    console.log('  Education Entries:', structuredData.education?.length || 0);
    console.log('  Work Experience Entries:', structuredData.workExperience?.length || 0);
    console.log('  Internships:', structuredData.internships?.length || 0);
    console.log('  Skills:', structuredData.skills?.length || 0);
    console.log('  Languages:', structuredData.languages?.length || 0);
    console.log('  Projects:', structuredData.projects?.length || 0);
    console.log('  Certifications:', structuredData.certifications?.length || 0);

    return structuredData;
  } catch (error) {
    console.warn(
      `  ⚠️ AI JSON parse failed (${error.message}) — falling back to deterministic engine`
    );
    return extractDeterministicPhase1Resume(cleanResumeText);
  }
}

/**
 * STEP 5: Regex Validation
 * Validate fields using regex
 * If invalid → set value to null
 */
function validateData(structuredData) {
  console.log('\n✔️  STEP 5: Regex Validation');
  
  const validated = JSON.parse(JSON.stringify(structuredData)); // Deep clone
  
  // Validate email
  if (validated.personalInformation?.email) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(validated.personalInformation.email)) {
      console.warn('  ⚠️  Invalid email format:', validated.personalInformation.email);
      validated.personalInformation.email = null;
    }
  }
  
  // Validate phone number (allows digits, spaces, dashes, parentheses, plus sign)
  if (validated.personalInformation?.phoneNumber) {
    const phoneRegex = /^[\d\s\-\+\(\)]+$/;
    if (!phoneRegex.test(validated.personalInformation.phoneNumber) || validated.personalInformation.phoneNumber.length < 7) {
      console.warn('  ⚠️  Invalid phone format:', validated.personalInformation.phoneNumber);
      validated.personalInformation.phoneNumber = null;
    }
  }
  
  // Validate alternate phone
  if (validated.personalInformation?.alternatePhoneNumber) {
    const phoneRegex = /^[\d\s\-\+\(\)]+$/;
    if (!phoneRegex.test(validated.personalInformation.alternatePhoneNumber) || validated.personalInformation.alternatePhoneNumber.length < 7) {
      console.warn('  ⚠️  Invalid alternate phone format:', validated.personalInformation.alternatePhoneNumber);
      validated.personalInformation.alternatePhoneNumber = null;
    }
  }
  
  // Validate LinkedIn URL
  if (validated.personalInformation?.linkedinProfile) {
    if (!validated.personalInformation.linkedinProfile.startsWith('http')) {
      // If it's just a username or path, prepend https://
      if (validated.personalInformation.linkedinProfile.startsWith('linkedin.com') || validated.personalInformation.linkedinProfile.startsWith('/')) {
        validated.personalInformation.linkedinProfile = `https://${validated.personalInformation.linkedinProfile.replace(/^\/+/, '')}`;
      } else if (!validated.personalInformation.linkedinProfile.includes('.')) {
        validated.personalInformation.linkedinProfile = `https://linkedin.com/in/${validated.personalInformation.linkedinProfile}`;
      } else {
        validated.personalInformation.linkedinProfile = `https://${validated.personalInformation.linkedinProfile}`;
      }
    }
  }
  
  const dateListKeys = ['workExperience', 'internships', 'projects'];
  for (const key of dateListKeys) {
    if (!Array.isArray(validated[key])) continue;
    validated[key] = validated[key].map((row) => {
      if (row.startDate && !isValidDate(row.startDate)) row.startDate = null;
      if (row.endDate && !isValidDate(row.endDate)) row.endDate = null;
      return row;
    });
  }

  if (Array.isArray(validated.certifications)) {
    validated.certifications = validated.certifications.map((row) => {
      if (row.issueDate && !isValidDate(row.issueDate)) row.issueDate = null;
      if (row.expiryDate && !isValidDate(row.expiryDate)) row.expiryDate = null;
      return row;
    });
  }
  
  // Validate / coerce date of birth (CVs often use DD/MM/YYYY)
  if (validated.personalInformation?.dateOfBirth) {
    const coerced = coerceDateOfBirthString(validated.personalInformation.dateOfBirth);
    if (!coerced) {
      console.warn('  ⚠️  Invalid date of birth:', validated.personalInformation.dateOfBirth);
      validated.personalInformation.dateOfBirth = null;
    } else {
      validated.personalInformation.dateOfBirth = coerced;
    }
  }
  
  // Validate years (should be numbers between 1950 and current year + 1)
  const currentYear = new Date().getFullYear();
  if (validated.education) {
    validated.education = validated.education.map(edu => {
      if (edu.startYear && (typeof edu.startYear !== 'number' || edu.startYear < 1950 || edu.startYear > currentYear + 1)) {
        console.warn('  ⚠️  Invalid start year:', edu.startYear);
        edu.startYear = null;
      }
      if (edu.endYear && (typeof edu.endYear !== 'number' || edu.endYear < 1950 || edu.endYear > currentYear + 1)) {
        console.warn('  ⚠️  Invalid end year:', edu.endYear);
        edu.endYear = null;
      }
      return edu;
    });
  }
  
  console.log('  ✅ Validation completed');
  
  return validated;
}

/**
 * Helper: Validate date format (YYYY-MM-DD or ISO format)
 */
function isValidDate(dateString) {
  return Boolean(coerceDateOfBirthString(dateString));
}

/** Coerce CV DOB strings into YYYY-MM-DD when possible. */
function coerceDateOfBirthString(value) {
  if (!value) return null;
  const s = String(value).trim();
  if (!s) return null;

  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const date = new Date(s.slice(0, 10));
    return date instanceof Date && !isNaN(date) ? s.slice(0, 10) : null;
  }

  const dmy = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 1900 && year <= 2100) {
      const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const date = new Date(iso);
      if (date instanceof Date && !isNaN(date)) return iso;
    }
  }

  const date = new Date(s);
  if (date instanceof Date && !isNaN(date)) return date.toISOString().slice(0, 10);
  return null;
}

function deriveCityCountryFromAddress(pi) {
  if (!pi || typeof pi !== 'object') return pi;
  let city = pi.city != null && String(pi.city).trim() ? String(pi.city).trim() : null;
  let country = pi.country != null && String(pi.country).trim() ? String(pi.country).trim() : null;

  const trySplit = (raw) => {
    if (!raw || (city && country)) return;
    const parts = String(raw)
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length >= 2) {
      if (!country) country = parts[parts.length - 1];
      if (!city) city = parts[parts.length - 2];
    } else if (parts.length === 1 && !city) {
      city = parts[0];
    }
  };

  trySplit(pi.address);
  trySplit(pi.location);
  pi.city = city;
  pi.country = country;
  return pi;
}

/**
 * STEP 6: Normalize Data
 * Normalize before saving
 */
function normalizeData(validatedData) {
  console.log('\n✨ STEP 6: Data Normalization');
  
  let normalized = JSON.parse(JSON.stringify(validatedData)); // Deep clone
  
  // Normalize personal information
  if (normalized.personalInformation) {
    const pi = normalized.personalInformation;
    
    // Trim strings
    if (pi.fullName) pi.fullName = pi.fullName.trim();
    if (pi.email) pi.email = pi.email.trim().toLowerCase();
    if (pi.phoneNumber) pi.phoneNumber = pi.phoneNumber.trim();
    if (pi.alternatePhoneNumber) pi.alternatePhoneNumber = pi.alternatePhoneNumber.trim();
    if (pi.address) pi.address = pi.address.trim();
    if (pi.city) pi.city = pi.city.trim();
    if (pi.country) pi.country = pi.country.trim();
    if (pi.nationality) pi.nationality = pi.nationality.trim();
    if (pi.passportNumber) pi.passportNumber = pi.passportNumber.trim();
    if (pi.linkedinProfile) pi.linkedinProfile = pi.linkedinProfile.trim();
    
    // Convert empty strings to null
    Object.keys(pi).forEach(key => {
      if (pi[key] === '') {
        pi[key] = null;
      }
    });

    const enriched = enrichPersonalInformationFromResumeText(pi, normalized._resumeTextForNameFallback);
    // Keep AI-extracted phone/email/DOB/address — name helper used to return names only
    // and replace the whole object, wiping every other basic field.
    normalized.personalInformation = deriveCityCountryFromAddress({
      ...pi,
      ...enriched,
    });
    delete normalized._resumeTextForNameFallback;
  }
  
  // Normalize education
  if (normalized.education) {
    normalized.education = normalized.education.map(edu => {
      // Trim strings
      if (edu.degree) edu.degree = edu.degree.trim();
      if (edu.institution) edu.institution = edu.institution.trim();
      if (edu.specialization) edu.specialization = edu.specialization.trim();
      
      // Convert empty strings to null
      if (edu.degree === '') edu.degree = null;
      if (edu.institution === '') edu.institution = null;
      if (edu.specialization === '') edu.specialization = null;
      
      // Ensure years are numbers or null
      if (edu.startYear !== null && edu.startYear !== undefined) {
        edu.startYear = typeof edu.startYear === 'number' ? edu.startYear : parseInt(edu.startYear) || null;
      } else {
        edu.startYear = null;
      }
      
      if (edu.endYear !== null && edu.endYear !== undefined) {
        edu.endYear = typeof edu.endYear === 'number' ? edu.endYear : parseInt(edu.endYear) || null;
      } else {
        edu.endYear = null;
      }
      
      return edu;
    });
  }
  
  // Normalize work experience
  if (normalized.workExperience) {
    normalized.workExperience = normalized.workExperience.map(exp => {
      // Trim strings
      if (exp.jobTitle) exp.jobTitle = exp.jobTitle.trim();
      if (exp.company) exp.company = exp.company.trim();
      if (exp.workLocation) exp.workLocation = exp.workLocation.trim();
      if (exp.responsibilities) exp.responsibilities = exp.responsibilities.trim();
      
      // Convert empty strings to null
      if (exp.jobTitle === '') exp.jobTitle = null;
      if (exp.company === '') exp.company = null;
      if (exp.workLocation === '') exp.workLocation = null;
      if (exp.responsibilities === '') exp.responsibilities = null;
      
      // Ensure currentlyWorking is boolean
      exp.currentlyWorking = Boolean(exp.currentlyWorking);
      
      return exp;
    });
  }
  
  normalized = migrateLegacyExtraction(normalized);

  const validProficiencies = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED', 'NATIVE'];

  if (normalized.skills) {
    normalized.skills = normalized.skills
      .map((skill) => {
        const name = (skill.name || skill.languageName || '').trim();
        if (!name || isKnownLanguage(name)) return null;
        return {
          name,
          proficiency: validProficiencies.includes(String(skill.proficiency || '').toUpperCase())
            ? String(skill.proficiency).toUpperCase()
            : 'INTERMEDIATE',
          category: skill.category || 'Hard Skills',
        };
      })
      .filter(Boolean);
  }

  if (normalized.languages) {
    normalized.languages = normalized.languages
      .map((lang) => {
        const name = (lang.name || lang.languageName || '').trim();
        if (!name) return null;
        return {
          name,
          proficiency: validProficiencies.includes(String(lang.proficiency || '').toUpperCase())
            ? String(lang.proficiency).toUpperCase()
            : 'INTERMEDIATE',
          speak: lang.speak !== false,
          read: lang.read !== false,
          write: lang.write !== false,
        };
      })
      .filter(Boolean);
  }

  if (normalized.workExperience) {
    normalized.workExperience = normalized.workExperience.filter((exp) => {
      const title = String(exp?.jobTitle || '').trim().toLowerCase();
      const company = String(exp?.company || '').trim().toLowerCase();
      return !(title === 'fresher' && (!company || company === 'n/a'));
    });
  }

  console.log('  ✅ Normalization completed');

  return normalized;
}

/**
 * MAIN FUNCTION: Complete Resume Processing Pipeline
 * 
 * Flow:
 * PDF Upload → PDF Parse → Text Cleaning → Send to Google Gemini → 
 * Regex Validation → Normalize Data → Return Structured Data
 */
async function parseResumeFromBuffer(buffer, mimeType, fileName) {
  try {
    console.log('\n' + '='.repeat(80));
    console.log('🔄 RESUME PROCESSING PIPELINE STARTED');
    console.log('='.repeat(80));
    console.log('File Name:', fileName);
    console.log('File Type:', mimeType);
    console.log('-'.repeat(80));
    
    // Validate file type (PDF/DOC/DOCX production; .txt for golden/synthetic fixtures)
    const extension = path.extname(fileName).toLowerCase();
    const validExtensions = ['.pdf', '.doc', '.docx', '.txt'];
    if (!validExtensions.includes(extension)) {
      throw new Error(`Unsupported file type: ${extension}. Only PDF, Word, and TXT files are supported.`);
    }
    
    // STEP 2: Parse Document
    const { rawText } = await parseDocument(buffer, extension);

    
    // STEP 3: Text Cleaning
    const cleanResumeText = cleanText(rawText);
    
    // STEP 4: Send FULL Resume Text to Google Gemini
    const structuredData = await structureResumeWithAI(cleanResumeText);
    
    // STEP 5: Regex Validation
    const validatedData = validateData(structuredData);
    
    // STEP 6: Normalize Data
    const normalizedData = normalizeData({
      ...validatedData,
      _resumeTextForNameFallback: cleanResumeText,
    });
    
    const finalData = {
      ...emptyExtraction(),
      ...normalizedData,
      personalInformation: {
        ...emptyExtraction().personalInformation,
        ...(normalizedData.personalInformation || {}),
      },
      education: normalizedData.education || [],
      workExperience: normalizedData.workExperience || [],
      internships: normalizedData.internships || [],
      skills: normalizedData.skills || [],
      languages: normalizedData.languages || [],
      projects: normalizedData.projects || [],
      certifications: normalizedData.certifications || [],
      accomplishments: normalizedData.accomplishments || [],
      academicAchievements: normalizedData.academicAchievements || [],
      competitiveExams: normalizedData.competitiveExams || [],
      portfolioLinks: normalizedData.portfolioLinks || [],
    };
    
    console.log('\n' + '='.repeat(80));
    console.log('✅ RESUME PROCESSING PIPELINE COMPLETED');
    console.log('='.repeat(80));
    
    return finalData;
  } catch (error) {
    console.error('\n❌ Error in resume processing pipeline:', error);
    throw new Error(`Failed to process resume: ${error.message}`);
  }
}

/**
 * Convert extracted CV data to LaTeX format
 */
function convertToLaTeX(cvData) {
  let latex = '\\documentclass[11pt,a4paper]{article}\n';
  latex += '\\usepackage[utf8]{inputenc}\n';
  latex += '\\usepackage{geometry}\n';
  latex += '\\usepackage{enumitem}\n';
  latex += '\\geometry{margin=1in}\n';
  latex += '\\begin{document}\n\n';

  // Personal Information
  if (cvData.personalInformation) {
    const p = cvData.personalInformation;
    latex += '\\section*{Personal Information}\n';
    if (p.fullName) latex += `\\textbf{Name:} ${escapeLaTeX(p.fullName)}\\\\\n`;
    if (p.email) latex += `\\textbf{Email:} ${escapeLaTeX(p.email)}\\\\\n`;
    if (p.phoneNumber) latex += `\\textbf{Phone:} ${escapeLaTeX(p.phoneNumber)}\\\\\n`;
    if (p.address) latex += `\\textbf{Address:} ${escapeLaTeX(p.address)}\\\\\n`;
    if (p.city) latex += `\\textbf{City:} ${escapeLaTeX(p.city)}\\\\\n`;
    if (p.country) latex += `\\textbf{Country:} ${escapeLaTeX(p.country)}\\\\\n`;
    if (p.linkedinProfile) latex += `\\textbf{LinkedIn:} ${escapeLaTeX(p.linkedinProfile)}\\\\\n`;
    latex += '\\vspace{0.5cm}\n\n';
  }

  // Education
  if (cvData.education && cvData.education.length > 0) {
    latex += '\\section*{Education}\n';
    latex += '\\begin{itemize}\n';
    cvData.education.forEach(edu => {
      latex += '\\item ';
      latex += `\\textbf{${escapeLaTeX(edu.degree || 'N/A')}}`;
      if (edu.specialization) latex += ` - ${escapeLaTeX(edu.specialization)}`;
      latex += `, ${escapeLaTeX(edu.institution || 'N/A')}`;
      if (edu.startYear) {
        latex += ` (${edu.startYear}`;
        if (edu.endYear) latex += ` - ${edu.endYear}`;
        latex += ')';
      }
      latex += '\n';
    });
    latex += '\\end{itemize}\n\n';
  }

  // Work Experience
  if (cvData.workExperience && cvData.workExperience.length > 0) {
    latex += '\\section*{Work Experience}\n';
    cvData.workExperience.forEach(exp => {
      latex += '\\subsection*{';
      latex += escapeLaTeX(exp.jobTitle || 'N/A');
      latex += ` at ${escapeLaTeX(exp.company || 'N/A')}`;
      if (exp.workLocation) latex += `, ${escapeLaTeX(exp.workLocation)}`;
      latex += '}\n';
      if (exp.startDate) {
        latex += `\\textbf{Period:} ${exp.startDate}`;
        if (exp.endDate) latex += ` - ${exp.endDate}`;
        else if (exp.currentlyWorking) latex += ' - Present';
        latex += '\n';
      }
      if (exp.responsibilities) {
        latex += '\\begin{itemize}\n';
        const responsibilities = exp.responsibilities.split(/[•\-\n]/).filter(r => r.trim());
        responsibilities.forEach(resp => {
          if (resp.trim()) latex += `\\item ${escapeLaTeX(resp.trim())}\n`;
        });
        latex += '\\end{itemize}\n';
      }
      latex += '\n';
    });
  }

  // Skills
  if (cvData.skills && cvData.skills.length > 0) {
    latex += '\\section*{Skills}\n';
    latex += '\\begin{itemize}\n';
    cvData.skills.forEach(skill => {
      latex += `\\item ${escapeLaTeX(skill.languageName)}`;
      if (skill.proficiency) latex += ` (${skill.proficiency})`;
      latex += '\n';
    });
    latex += '\\end{itemize}\n\n';
  }

  latex += '\\end{document}';
  return latex;
}

/**
 * Escape special LaTeX characters
 */
function escapeLaTeX(text) {
  if (!text) return '';
  return String(text)
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/{/g, '\\{')
    .replace(/}/g, '\\}')
    .replace(/#/g, '\\#')
    .replace(/\$/g, '\\$')
    .replace(/%/g, '\\%')
    .replace(/&/g, '\\&')
    .replace(/\^/g, '\\textasciicircum{}')
    .replace(/_/g, '\\_')
    .replace(/~/g, '\\textasciitilde{}');
}

module.exports = {
  parseResumeFromBuffer,
  extractPortfolioUrls,
};
