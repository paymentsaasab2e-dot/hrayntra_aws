import { env } from '../../config/env.js';
import { jobService } from './job.service.js';
import { jobNoteService } from './job-note.service.js';
import { jobFileService } from './job-file.service.js';
import { clientService } from '../client/client.service.js';
import { sendResponse, sendError } from '../../utils/response.js';
import {
  processJobCreationPipeline,
  cleanupJobPipelineUpload,
} from '../../services/jobCreationPipeline.service.js';
import { resolveCompanyIdByName } from '../../services/jobCreationPipelineSchema.js';
import { getEntityActivities, ENTITY_TYPES } from '../../services/activityService.js';
import {
  buildAdzunaXmlFeed,
  getAdzunaStatus as loadAdzunaStatus,
} from './adzuna.service.js';
import { getJobPublishQuotaStatus } from './jobPublishQuota.service.js';

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

async function loadClientsForJdMatch(req) {
  try {
    const listReq = {
      ...req,
      query: { ...req.query, page: '1', limit: '100' },
    };
    const clientResult = await withTimeout(clientService.getAll(listReq), 1200, 'jd-clients');
    const raw = clientResult?.data ?? clientResult;
    return Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : [];
  } catch (err) {
    console.warn('[processJdFile] skipped client match:', err?.message || err);
    return [];
  }
}

function portalApiBase() {
  const raw = env.JOB_PORTAL_API_URL || process.env.PHASE1_API_URL || 'http://localhost:5000';
  return String(raw).trim().replace(/\/+$/, '');
}

export const jobController = {
  async getAdzunaFeed(req, res) {
    try {
      const xml = await buildAdzunaXmlFeed();
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.status(200).send(xml);
    } catch (error) {
      return sendError(res, 500, error.message, error);
    }
  },

  async getCareerjetFeed(req, res) {
    try {
      const url = `${portalApiBase()}/api/careerjet/jobs.xml`;
      const upstream = await fetch(url);
      const xml = await upstream.text();
      res.setHeader('Content-Type', 'application/xml; charset=UTF-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.status(upstream.ok ? 200 : upstream.status).send(xml);
    } catch (error) {
      return sendError(res, 500, error.message, error);
    }
  },

  async getAdzunaStatus(req, res) {
    try {
      const result = await loadAdzunaStatus();
      sendResponse(res, 200, result.message || 'Adzuna status', result);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async getPublicFeed(req, res) {
    try {
      const result = await jobService.getPublicFeed(req);
      sendResponse(res, 200, 'Public jobs feed retrieved successfully', result);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async getAll(req, res) {
    try {
      const placementPicker =
        req.query?.placementPicker === 'true' ||
        req.query?.placementPicker === '1' ||
        req.query?.placementPicker === true;
      // TJD flag gate: thin headquarters index for default Jobs list.
      // Placement picker stays on lean Prisma path. Candidates/Mine/TCD untouched.
      let result;
      if (env.TJD_ENABLED && !placementPicker) {
        const { tjdListService } = await import('./tenant-job-directory/tjd.list.service.js');
        result = await tjdListService.listJobs(req);
      } else {
        result = await jobService.getAll(req);
      }
      sendResponse(res, 200, 'Jobs retrieved successfully', result);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async getPublishQuota(req, res) {
    try {
      const quota = await getJobPublishQuotaStatus();
      sendResponse(res, 200, 'Job publish quota retrieved successfully', quota);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async getById(req, res) {
    try {
      const job = await jobService.getById(req.params.id, req);
      if (!job) {
        return sendError(res, 404, 'Job not found');
      }
      sendResponse(res, 200, 'Job retrieved successfully', job);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async create(req, res) {
    try {
      const job = await jobService.create(req.body, req.user?.id, req);
      sendResponse(res, 201, 'Job created successfully', job);
    } catch (error) {
      sendError(res, error?.statusCode || 400, error.message, error);
    }
  },

  async processJdFile(req, res) {
    try {
      if (!req.file) {
        return sendError(res, 400, 'No job description file uploaded');
      }

      let currentForm = {};
      if (req.body?.currentForm) {
        try {
          currentForm =
            typeof req.body.currentForm === 'string'
              ? JSON.parse(req.body.currentForm)
              : req.body.currentForm;
        } catch {
          return sendError(res, 400, 'Invalid currentForm JSON');
        }
      }

      // Do not wait on Mongo before extracting — a replica-set stall was making
      // JD upload sit on "Extracting job details" for ~2 minutes. Company match
      // is optional and capped.
      const clientsPromise = loadClientsForJdMatch(req);
      const result = await processJobCreationPipeline(req.file, { currentForm, clients: [] });
      const clients = await clientsPromise;
      if (!result.companyId && result.companyName && clients.length) {
        result.companyId = resolveCompanyIdByName(result.companyName, clients) || result.companyId;
      }
      cleanupJobPipelineUpload(req.file);

      return sendResponse(res, 200, 'Job details extracted from document', result);
    } catch (error) {
      cleanupJobPipelineUpload(req.file);
      console.error('[processJdFile]', error);
      return sendError(res, 500, error.message || 'Failed to process job description file', error);
    }
  },

  async update(req, res) {
    try {
      const job = await jobService.update(
        req.params.id,
        {
          ...req.body,
          performedById: req.user?.id,
        },
        req,
      );
      sendResponse(res, 200, 'Job updated successfully', job);
    } catch (error) {
      sendError(res, error?.statusCode || 400, error.message, error);
    }
  },

  async delete(req, res) {
    try {
      const result = await jobService.delete(req.params.id, req.user?.id);
      sendResponse(res, 200, result.message);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  // ── Recycle Bin ──────────────────────────────────────────────────────────
  async listTrash(req, res) {
    try {
      const result = await jobService.listTrash(req);
      sendResponse(res, 200, 'Deleted jobs retrieved successfully', result);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async restore(req, res) {
    try {
      const result = await jobService.restore(req.params.id, req.user?.id);
      sendResponse(res, 200, result.message);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async bulkPurge(req, res) {
    try {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
      if (!ids.length) {
        return sendError(res, 400, 'At least one job id is required');
      }
      const result = await jobService.bulkPurge(ids, req.user?.id);
      const message =
        result.failed === 0
          ? `${result.success} job${result.success === 1 ? '' : 's'} permanently deleted`
          : `${result.success} permanently deleted, ${result.failed} failed`;
      sendResponse(res, 200, message, result);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async purge(req, res) {
    try {
      const result = await jobService.purge(req.params.id, req.user?.id);
      sendResponse(res, 200, result.message);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async getMetrics(req, res) {
    try {
      const metrics = await jobService.getMetrics(req);
      sendResponse(res, 200, 'Job metrics retrieved successfully', metrics);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  // Notes endpoints
  async getNotes(req, res) {
    try {
      const notes = await jobNoteService.getAll(req.params.jobId);
      sendResponse(res, 200, 'Notes retrieved successfully', notes);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async createNote(req, res) {
    try {
      const note = await jobNoteService.create(
        req.params.jobId,
        req.body,
        req.user.id
      );
      sendResponse(res, 201, 'Note created successfully', note);
    } catch (error) {
      sendError(res, 400, error.message, error);
    }
  },

  async updateNote(req, res) {
    try {
      const note = await jobNoteService.update(req.params.noteId, req.body);
      sendResponse(res, 200, 'Note updated successfully', note);
    } catch (error) {
      sendError(res, 400, error.message, error);
    }
  },

  async deleteNote(req, res) {
    try {
      const result = await jobNoteService.delete(req.params.noteId);
      sendResponse(res, 200, result.message);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  // Files endpoints
  async getFiles(req, res) {
    try {
      const files = await jobFileService.getAll(req.params.jobId);
      sendResponse(res, 200, 'Files retrieved successfully', files);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async createFile(req, res) {
    try {
      if (!req.file) {
        return sendError(res, 400, 'No file uploaded');
      }

      // Get file info from multer
      const fileUrl = `/uploads/jobs/${req.params.jobId}/${req.file.filename}`;
      const fileType = req.body.fileType || 'JD'; // Default to JD (Job Description)
      
      const fileData = {
        fileName: req.file.originalname,
        fileUrl: fileUrl,
        fileType: fileType,
      };

      const file = await jobFileService.create(
        req.params.jobId,
        fileData,
        req.user.id
      );
      sendResponse(res, 201, 'File uploaded successfully', file);
    } catch (error) {
      sendError(res, 400, error.message, error);
    }
  },

  async deleteFile(req, res) {
    try {
      const result = await jobFileService.delete(req.params.fileId);
      sendResponse(res, 200, result.message);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async getActivities(req, res) {
    try {
      const job = await jobService.getById(req.params.jobId, req);
      if (!job) {
        return sendError(res, 404, 'Job not found');
      }
      const activities = await getEntityActivities({
        entityType: ENTITY_TYPES.JOB,
        entityId: req.params.jobId,
        viewerUserId: req.user?.id,
      });
      sendResponse(res, 200, 'Job activities retrieved successfully', activities);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async getClientRemarks(req, res) {
    try {
      const result = await jobService.getClientRemarks(req.params.jobId, req);
      if (!result) {
        return sendError(res, 404, 'Job not found');
      }
      sendResponse(res, 200, 'Job client remarks retrieved successfully', result);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async listPortalAccessMembers(req, res) {
    try {
      const data = await jobService.listPortalAccessMembers(req);
      sendResponse(res, 200, 'Portal access members retrieved', data);
    } catch (error) {
      sendError(res, error.statusCode || 500, error.message, error);
    }
  },

  async listPortalAccessJobsForMember(req, res) {
    try {
      const data = await jobService.listPortalAccessJobsForMember(req.params.userId, req);
      sendResponse(res, 200, 'Member jobs for portal access retrieved', data);
    } catch (error) {
      sendError(res, error.statusCode || 500, error.message, error);
    }
  },

  async setJobsHryantraPortalAccess(req, res) {
    try {
      const data = await jobService.setJobsHryantraPortalAccess(req, {
        jobIds: req.body?.jobIds,
        enabled: req.body?.enabled !== false,
      });
      sendResponse(res, 200, 'HRyantra portal access updated', data);
    } catch (error) {
      sendError(res, error.statusCode || 500, error.message, error);
    }
  },
};
