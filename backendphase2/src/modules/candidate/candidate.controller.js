import { candidateService } from './candidate.service.js';
import { sendResponse, sendError } from '../../utils/response.js';
import { httpStatusFromError } from '../../utils/interviewConflict.util.js';
import { getCandidatesCachedWithMeta } from '../../services/candidateRetrieval/engine.service.js';
import { isCandidateOrgCacheEnabled } from '../../services/candidateRetrieval/cacheKeys.js';
import { env } from '../../config/env.js';
import { tcdListService } from './tenant-candidate-directory/tcd.list.service.js';

export const candidateController = {
  async getAll(req, res) {
    try {
      let result;
      const hasExplicitIds = Boolean(String(req.query?.ids || '').trim());
      // TCD flag gate (Phase 4 human step): when TCD_ENABLED=1, serve from
      // headquarters.tenant_candidate_directory; otherwise legacy getAll
      // (and the optional org cache wrapper) keeps serving /candidate unchanged.
      // Smart Search ?ids= is an exact-ID lookup — route to legacy getAll so all
      // matched IDs (including common-pool rows and relevance order) are returned.
      if (env.TCD_ENABLED && !hasExplicitIds) {
        result = await tcdListService.listCandidates(req);
      } else if (isCandidateOrgCacheEnabled() && !hasExplicitIds) {
        const { payload, perf } = await getCandidatesCachedWithMeta(req);
        result = payload;
        // The Candidates tab never shows cache stats (they live on /candidate-speed), but a tiny
        // response header lets anyone verify HIT/MISS in DevTools without changing the body.
        if (perf) {
          res.setHeader('X-Candidate-Cache', String(perf.cacheState));
          res.setHeader('X-Candidate-Cache-Ms', String(perf.timings?.totalMs ?? ''));
          if (String(req.headers['x-candidate-perf'] || '') === '1' && result && typeof result === 'object') {
            result = { ...result, _retrievalPerf: perf };
          }
        }
      } else {
        result = await candidateService.getAll(req);
      }
      sendResponse(res, 200, 'Candidates retrieved successfully', result);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async getById(req, res) {
    try {
      const candidate = await candidateService.getById(req.params.id, req);
      if (!candidate) {
        return sendError(res, 404, 'Candidate not found');
      }
      sendResponse(res, 200, 'Candidate retrieved successfully', candidate);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async linkPerson(req, res) {
    try {
      const result = await candidateService.linkPerson(req.body || {});
      sendResponse(res, result.created ? 201 : 200, 'Person linked to workspace', result);
    } catch (error) {
      sendError(res, error?.statusCode || 400, error.message, error);
    }
  },

  async create(req, res) {
    try {
      const candidate = await candidateService.create(req.body, req.user?.id, req);
      sendResponse(res, 201, 'Candidate created successfully', candidate);
    } catch (error) {
      sendError(res, error?.statusCode || 400, error.message, error);
    }
  },

  async update(req, res) {
    try {
      const candidate = await candidateService.update(req.params.id, req.body, req.user?.id, req);
      sendResponse(res, 200, 'Candidate updated successfully', candidate);
    } catch (error) {
      sendError(res, error?.statusCode || 400, error.message, error);
    }
  },

  async delete(req, res) {
    try {
      const result = await candidateService.delete(req.params.id, req.user?.id);
      sendResponse(res, 200, result.message);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  // ── Recycle Bin ──────────────────────────────────────────────────────────
  async listTrash(req, res) {
    try {
      const result = await candidateService.listTrash(req);
      sendResponse(res, 200, 'Deleted candidates retrieved successfully', result);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async restore(req, res) {
    try {
      const result = await candidateService.restore(req.params.id, req.user?.id);
      sendResponse(res, 200, result.message);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async purge(req, res) {
    try {
      const result = await candidateService.purge(req.params.id);
      sendResponse(res, 200, result.message);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async bulkPurge(req, res) {
    try {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
      if (!ids.length) {
        return sendError(res, 400, 'At least one candidate id is required');
      }
      const result = await candidateService.bulkPurge(ids);
      const message =
        result.failed === 0
          ? `${result.success} candidate${result.success === 1 ? '' : 's'} permanently deleted`
          : `${result.success} permanently deleted, ${result.failed} failed`;
      sendResponse(res, 200, message, result);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async addNote(req, res) {
    try {
      const note = await candidateService.addNote(req.params.id, req.body, req.user.id);
      sendResponse(res, 201, 'Candidate note added successfully', note);
    } catch (error) {
      sendError(res, 400, error.message, error);
    }
  },

  async updateNote(req, res) {
    try {
      const note = await candidateService.updateNote(req.params.id, req.params.noteId, req.body);
      sendResponse(res, 200, 'Candidate note updated successfully', note);
    } catch (error) {
      sendError(res, 400, error.message, error);
    }
  },

  async deleteNote(req, res) {
    try {
      const result = await candidateService.deleteNote(req.params.id, req.params.noteId);
      sendResponse(res, 200, result.message);
    } catch (error) {
      sendError(res, 400, error.message, error);
    }
  },

  async pinNote(req, res) {
    try {
      const note = await candidateService.pinNote(req.params.id, req.params.noteId, req.body?.isPinned);
      sendResponse(res, 200, 'Candidate note pin updated successfully', note);
    } catch (error) {
      sendError(res, 400, error.message, error);
    }
  },

  async addTag(req, res) {
    try {
      const tag = await candidateService.addTag(req.params.id, req.body, req.user.id);
      sendResponse(res, 201, 'Candidate tag added successfully', tag);
    } catch (error) {
      sendError(res, 400, error.message, error);
    }
  },

  async removeTag(req, res) {
    try {
      const result = await candidateService.removeTag(req.params.id, req.params.tagId, req.user.id);
      sendResponse(res, 200, result.message);
    } catch (error) {
      sendError(res, 400, error.message, error);
    }
  },

  async addToPipeline(req, res) {
    try {
      const candidate = await candidateService.addToPipeline(req.params.id, req.body, req.user.id);
      sendResponse(res, 200, 'Candidate added to pipeline successfully', candidate);
    } catch (error) {
      sendError(res, 400, error.message, error);
    }
  },

  async removeFromPipeline(req, res) {
    try {
      const jobId = String(req.body?.jobId || req.query?.jobId || '').trim();
      const candidate = await candidateService.removeFromPipeline(req.params.id, jobId, req.user.id);
      sendResponse(res, 200, 'Candidate removed from pipeline successfully', candidate);
    } catch (error) {
      sendError(res, 400, error.message, error);
    }
  },

  async reject(req, res) {
    try {
      const candidate = await candidateService.rejectCandidate(req.params.id, req.body, req.user.id);
      sendResponse(res, 200, 'Candidate rejected successfully', candidate);
    } catch (error) {
      sendError(res, 400, error.message, error);
    }
  },

  async scheduleInterview(req, res) {
    try {
      const interview = await candidateService.scheduleInterview(req.params.id, req.body, req.user.id);
      sendResponse(res, 201, 'Candidate interview scheduled successfully', interview);
    } catch (error) {
      sendError(res, httpStatusFromError(error), error.message, error);
    }
  },

  async generateInterviewMeetingLink(req, res) {
    try {
      const result = await candidateService.generateInterviewMeetingLink(req.params.id, req.body, req.user.id);
      sendResponse(res, 200, 'Meeting link generated successfully', result);
    } catch (error) {
      sendError(res, httpStatusFromError(error), error.message, error);
    }
  },

  async updateInterview(req, res) {
    try {
      const interview = await candidateService.updateInterview(
        req.params.id,
        req.params.interviewId,
        req.body,
        req.user.id
      );
      sendResponse(res, 200, 'Candidate interview updated successfully', interview);
    } catch (error) {
      sendError(res, httpStatusFromError(error), error.message, error);
    }
  },

  async getStats(req, res) {
    try {
      const stats = await candidateService.getStats(req);
      sendResponse(res, 200, 'Candidate stats retrieved successfully', stats);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async bulkAction(req, res) {
    try {
      const { action, candidateIds, ...payload } = req.body;
      if (!action || !Array.isArray(candidateIds) || candidateIds.length === 0) {
        return sendError(res, 400, 'Action and candidateIds are required');
      }
      const result = await candidateService.bulkAction(action, candidateIds, payload, req.user.id, req);
      sendResponse(res, 200, 'Bulk action completed successfully', result);
    } catch (error) {
      sendError(res, error?.statusCode || 400, error.message, error);
    }
  },
};
