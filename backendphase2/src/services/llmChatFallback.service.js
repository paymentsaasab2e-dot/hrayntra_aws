/**
 * OpenAI-first chat completions with Mistral (OpenAI-compatible API) as fallback.
 *
 * Primary: OpenAI gpt-4.1 (OPENAI_CHAT_MODEL).
 * Fallback: Mistral when OpenAI fails, is unset, or quota cooldown is active.
 *
 * Mistral does not accept OpenAI `json_schema` response_format; those requests
 * are downgraded to `json_object` on the Mistral path.
 */

import OpenAI from 'openai';
import { env } from '../config/env.js';
import { ALLOWED_OPENAI_CHAT_MODEL } from '../config/openaiModel.js';

const OPENAI_CHAT_MODEL = env.OPENAI_CHAT_MODEL;
const MISTRAL_CHAT_MODEL =
  String(env.MISTRAL_CHAT_MODEL || '').trim() || 'mistral-small-latest';

const openaiClient = env.OPENAI_API_KEY
  ? new OpenAI({ apiKey: env.OPENAI_API_KEY })
  : null;

const mistralClient = env.MISTRAL_API_KEY
  ? new OpenAI({
      apiKey: env.MISTRAL_API_KEY,
      baseURL: env.MISTRAL_API_BASE_URL || 'https://api.mistral.ai/v1',
    })
  : null;

const HARD_COOLDOWN_MS = 10 * 60 * 1000;
const TRANSIENT_COOLDOWN_MS = 90 * 1000;
const TRANSIENT_FAILURE_THRESHOLD = 2;
const TRANSIENT_WINDOW_MS = 60 * 1000;

function createProviderBreaker() {
  return {
    openUntil: 0,
    lastFailureAt: null,
    lastErrorStatus: null,
    lastErrorMessage: '',
    cooldownMs: HARD_COOLDOWN_MS,
    transientCount: 0,
    transientWindowStart: 0,
  };
}

const _openAiBreaker = createProviderBreaker();
const _mistralBreaker = createProviderBreaker();

function httpStatus(err) {
  const s = err?.status ?? err?.response?.status ?? err?.statusCode;
  if (typeof s === 'number' && Number.isFinite(s)) return s;
  return undefined;
}

function isHardProviderError(err) {
  const status = httpStatus(err);
  if (status === 401 || status === 402 || status === 403 || status === 429) return true;
  const msg = String(err?.message || err?.error?.message || err || '').toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('401') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('insufficient_quota') ||
    msg.includes('billing_hard_limit') ||
    msg.includes('exceeded your current quota') ||
    msg.includes('invalid_api_key') ||
    msg.includes('incorrect api key')
  );
}

function isTransientProviderError(err) {
  const status = httpStatus(err);
  if (status === 408 || (status >= 500 && status <= 599)) return true;
  const msg = String(err?.message || err?.error?.message || err || '').toLowerCase();
  return (
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('aborted') ||
    msg.includes('econnreset') ||
    msg.includes('econnrefused') ||
    msg.includes('enotfound') ||
    msg.includes('etimedout') ||
    msg.includes('fetch failed') ||
    msg.includes('connection error') ||
    msg.includes('overloaded')
  );
}

function isBreakerOpen(breaker) {
  return breaker.openUntil > Date.now();
}

function recordBreakerSuccess(breaker) {
  breaker.openUntil = 0;
  breaker.lastFailureAt = null;
  breaker.lastErrorStatus = null;
  breaker.lastErrorMessage = '';
  breaker.transientCount = 0;
  breaker.transientWindowStart = 0;
}

function recordBreakerFailure(breaker, err, label, providerName, quiet) {
  const now = Date.now();
  const status = httpStatus(err);
  const msg = String(err?.message || err?.error?.message || err || '');
  breaker.lastFailureAt = now;
  breaker.lastErrorStatus = status ?? null;
  breaker.lastErrorMessage = msg;

  if (isHardProviderError(err)) {
    breaker.openUntil = now + HARD_COOLDOWN_MS;
    breaker.cooldownMs = HARD_COOLDOWN_MS;
    breaker.transientCount = 0;
    if (label === 'cv-parse' || !quiet) {
      console.warn(
        `[${label}] ${providerName} circuit OPEN for ${Math.round(HARD_COOLDOWN_MS / 60000)} min (status=${status ?? 'n/a'})`
      );
    }
    return;
  }

  if (isTransientProviderError(err)) {
    if (!breaker.transientWindowStart || now - breaker.transientWindowStart > TRANSIENT_WINDOW_MS) {
      breaker.transientWindowStart = now;
      breaker.transientCount = 1;
    } else {
      breaker.transientCount += 1;
    }
    if (breaker.transientCount >= TRANSIENT_FAILURE_THRESHOLD) {
      breaker.openUntil = now + TRANSIENT_COOLDOWN_MS;
      breaker.cooldownMs = TRANSIENT_COOLDOWN_MS;
      breaker.transientCount = 0;
      if (label === 'cv-parse' || !quiet) {
        console.warn(
          `[${label}] ${providerName} circuit OPEN for ${Math.round(TRANSIENT_COOLDOWN_MS / 1000)}s after repeated transient errors`
        );
      }
    }
  }
}

function shouldSkipOpenAiForQuotaCooldown() {
  return isBreakerOpen(_openAiBreaker);
}

function shouldSkipMistralForCooldown() {
  return isBreakerOpen(_mistralBreaker);
}

/** True when no configured LLM provider is currently available (all circuits open or no keys). */
export function areAllCvLlmCircuitsOpen() {
  const openAiAvailable = Boolean(openaiClient) && !isBreakerOpen(_openAiBreaker);
  const mistralAvailable = Boolean(mistralClient) && !isBreakerOpen(_mistralBreaker);
  return !openAiAvailable && !mistralAvailable;
}

/**
 * Snapshot for CV pipeline logs (Stage 5 — circuit breaker narrative).
 */
export function getCvLlmCircuitSnapshot() {
  const now = Date.now();
  const last = _openAiBreaker.lastFailureAt;
  const openAiOpen = _openAiBreaker.openUntil > now;
  const mistralOpen = _mistralBreaker.openUntil > now;
  const agoSec = last != null && openAiOpen ? Math.round((now - last) / 1000) : null;
  return {
    circuitOpen: openAiOpen,
    lastFailureAt: last,
    agoSec,
    lastFailureIso: last != null ? new Date(last).toISOString() : null,
    cooldownMs: _openAiBreaker.cooldownMs,
    lastErrorStatus: _openAiBreaker.lastErrorStatus,
    lastErrorMessage: _openAiBreaker.lastErrorMessage,
    mistralCircuitOpen: mistralOpen,
    mistralLastFailureIso:
      _mistralBreaker.lastFailureAt != null
        ? new Date(_mistralBreaker.lastFailureAt).toISOString()
        : null,
    mistralLastErrorStatus: _mistralBreaker.lastErrorStatus,
    mistralLastErrorMessage: _mistralBreaker.lastErrorMessage,
    allCircuitsOpen: areAllCvLlmCircuitsOpen(),
  };
}

/** True if OpenAI and/or Mistral API key is configured. */
export function hasLlmProvider() {
  return Boolean(openaiClient || mistralClient);
}

/** Best-effort token counts from an OpenAI SDK error (often empty on 429). */
export function extractUsageFromLlmError(err) {
  const sources = [err?.error?.usage, err?.response?.data?.usage, err?.openAiError?.error?.usage];
  for (const usage of sources) {
    if (!usage || typeof usage !== 'object') continue;
    const inputTokens = Number(usage.prompt_tokens ?? usage.input_tokens ?? 0) || 0;
    const outputTokens = Number(usage.completion_tokens ?? usage.output_tokens ?? 0) || 0;
    const totalTokens = Number(usage.total_tokens ?? 0) || inputTokens + outputTokens;
    if (inputTokens || outputTokens || totalTokens) {
      return { inputTokens, outputTokens, totalTokens };
    }
  }
  return { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
}

function normalizeOpenAiRequestBody(body) {
  return {
    ...body,
    // Allow a caller (e.g. Smart Search) to pick a faster parse model.
    model: String(body?.model || '').trim() || OPENAI_CHAT_MODEL,
  };
}

/** Adapt request for Mistral chat API (OpenAI-compatible). */
function normalizeMistralRequestBody(body) {
  const out = { ...body, model: MISTRAL_CHAT_MODEL };
  const rf = out.response_format;
  if (rf && typeof rf === 'object' && rf.type === 'json_schema') {
    out.response_format = { type: 'json_object' };
  }
  return out;
}

function wrapProviderError(err, { openAiError = null, mistralError = null } = {}) {
  const wrapped = err instanceof Error ? err : new Error(String(err));
  if (openAiError) wrapped.openAiError = openAiError;
  if (mistralError) wrapped.mistralError = mistralError;
  return wrapped;
}

function tagProviderResult(result, metadata = {}) {
  if (!result || typeof result !== 'object') return result;
  return Object.assign(result, {
    _provider: metadata.provider || null,
    _providerModel: metadata.providerModel || null,
    _openAiErrorStatus: metadata.openAiErrorStatus ?? null,
    _openAiErrorMessage: metadata.openAiErrorMessage || '',
  });
}

function resolveRequestOptions(logLabel, options = {}) {
  const defaultTimeout =
    logLabel === 'cv-parse'
      ? Number(env.CV_PARSE_LLM_TIMEOUT_MS) || 18000
      : Number(env.LLM_REQUEST_TIMEOUT_MS) || 25000;
  const timeout =
    Number.isFinite(Number(options?.timeoutMs)) && Number(options.timeoutMs) > 0
      ? Number(options.timeoutMs)
      : defaultTimeout;
  const maxRetries =
    Number.isFinite(Number(options?.maxRetries)) && Number(options.maxRetries) >= 0
      ? Math.floor(Number(options.maxRetries))
      : logLabel === 'cv-parse'
        ? 0
        : 1;
  return { timeout, maxRetries };
}

async function runMistralChat(requestBody, logLabel, quiet, sdkOptions) {
  if (!mistralClient) {
    throw new Error('MISTRAL_API_KEY is not configured');
  }
  const mistralBody = normalizeMistralRequestBody(requestBody);
  if (!quiet) {
    console.warn(`[${logLabel}] Falling back to Mistral (${MISTRAL_CHAT_MODEL})`);
  }
  return mistralClient.chat.completions.create(mistralBody, sdkOptions);
}

/**
 * @param {Record<string, unknown>} body
 * @param {string} [logLabel]
 * @param {{ quiet?: boolean, preferredProvider?: string, timeoutMs?: number, maxRetries?: number }} [options]
 * @returns {Promise<unknown>}
 */
export async function chatCompletionWithFallback(body, logLabel = 'llm', options = {}) {
  const quiet = Boolean(options?.quiet);
  const preferredProvider = String(options?.preferredProvider || 'auto')
    .trim()
    .toLowerCase();
  const sdkOptions = resolveRequestOptions(logLabel, options);

  if (!openaiClient && !mistralClient) {
    throw new Error(
      'At least one of OPENAI_API_KEY or MISTRAL_API_KEY is required for LLM chat.'
    );
  }

  // Fast exit when every configured provider is already in cooldown.
  if (areAllCvLlmCircuitsOpen()) {
    const err = new Error('All LLM providers are temporarily in cooldown — using fast fallback engine.');
    err.allCircuitsOpen = true;
    throw err;
  }

  const requestBody = { ...body };
  let openAiErr = null;
  let mistralErrRef = null;

  const shouldPreferMistral = preferredProvider === 'mistral';
  const shouldPreferOpenAi = preferredProvider === 'openai' || preferredProvider === 'auto';

  if (shouldPreferMistral && mistralClient && !shouldSkipMistralForCooldown()) {
    try {
      const result = await runMistralChat(requestBody, logLabel, quiet, sdkOptions);
      recordBreakerSuccess(_mistralBreaker);
      return tagProviderResult(result, {
        provider: 'mistral',
        providerModel: MISTRAL_CHAT_MODEL,
      });
    } catch (mistralErr) {
      mistralErrRef = mistralErr;
      const st = httpStatus(mistralErr);
      const msg = mistralErr?.message ?? String(mistralErr);
      if (logLabel === 'cv-parse' || !quiet) {
        console.error(
          `[${logLabel}] Preferred Mistral error (${MISTRAL_CHAT_MODEL}): status=${st ?? 'n/a'} message=${msg}`
        );
      }
      recordBreakerFailure(_mistralBreaker, mistralErr, logLabel, 'Mistral', quiet);
      openAiErr = mistralErr;
    }
  }

  const tryOpenAi =
    shouldPreferOpenAi &&
    openaiClient &&
    !shouldSkipOpenAiForQuotaCooldown();

  const tryMistralFallback =
    mistralClient && !shouldSkipMistralForCooldown();

  if (tryOpenAi) {
    const openAiBody = normalizeOpenAiRequestBody(requestBody);
    try {
      const result = await openaiClient.chat.completions.create(openAiBody, sdkOptions);
      recordBreakerSuccess(_openAiBreaker);
      return tagProviderResult(result, {
        provider: 'openai',
        providerModel: OPENAI_CHAT_MODEL,
      });
    } catch (primaryErr) {
      openAiErr = primaryErr;
      const st = httpStatus(primaryErr);
      const msg = primaryErr?.message ?? String(primaryErr);
      if (logLabel === 'cv-parse' || !quiet) {
        console.error(
          `[${logLabel}] OpenAI error (${OPENAI_CHAT_MODEL}): status=${st ?? 'n/a'} message=${msg}`
        );
      }
      recordBreakerFailure(_openAiBreaker, primaryErr, logLabel, 'OpenAI', quiet);
    }
  }

  if (tryMistralFallback) {
    if (shouldSkipOpenAiForQuotaCooldown() && !quiet) {
      console.warn(
        `[${logLabel}] OpenAI cooldown active — using Mistral (${MISTRAL_CHAT_MODEL})`
      );
    }
    try {
      const result = await runMistralChat(requestBody, logLabel, quiet, sdkOptions);
      recordBreakerSuccess(_mistralBreaker);
      return tagProviderResult(result, {
        provider: 'mistral',
        providerModel: MISTRAL_CHAT_MODEL,
        openAiErrorStatus: httpStatus(openAiErr) ?? _openAiBreaker.lastErrorStatus,
        openAiErrorMessage: openAiErr?.message ?? _openAiBreaker.lastErrorMessage ?? '',
      });
    } catch (mistralErr) {
      mistralErrRef = mistralErr;
      const st = httpStatus(mistralErr);
      const msg = mistralErr?.message ?? String(mistralErr);
      if (logLabel === 'cv-parse' || !quiet) {
        console.error(
          `[${logLabel}] Mistral error (${MISTRAL_CHAT_MODEL}): status=${st ?? 'n/a'} message=${msg}`
        );
      }
      recordBreakerFailure(_mistralBreaker, mistralErr, logLabel, 'Mistral', quiet);
      throw wrapProviderError(mistralErr, {
        openAiError: openAiErr,
        mistralError: mistralErr,
      });
    }
  }

  if (openAiErr) {
    throw wrapProviderError(openAiErr, { openAiError: openAiErr, mistralError: mistralErrRef });
  }

  throw new Error('No LLM provider available for chat completion.');
}

export {
  ALLOWED_OPENAI_CHAT_MODEL,
  OPENAI_CHAT_MODEL,
  MISTRAL_CHAT_MODEL,
};
