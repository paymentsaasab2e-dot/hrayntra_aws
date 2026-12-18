/**
 * People/HRMS API mount — always in-process under /api/hrms (and /api/v1/hrms-proxy).
 * No remote :5002 proxy.
 */
import { hrmsInlineMiddleware } from './hrmsInline.js';

export async function hrmsProxyMiddleware(req, res, next) {
  return hrmsInlineMiddleware(req, res, next || (() => {}));
}
