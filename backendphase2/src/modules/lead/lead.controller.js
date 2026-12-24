import { leadService } from './lead.service.js';
import { leadNoteService } from './lead-note.service.js';
import { sendResponse, sendError } from '../../utils/response.js';
import { listCrmAssigneeCandidates } from '../../services/crmAssignmentScope.service.js';
import { isDepartmentHeadUser } from '../../services/departmentRole.service.js';
import * as XLSX from 'xlsx';
import {
  filterMeaningfulImportColumns,
  isMeaninglessImportColumn,
  parseImportSheetRows,
  pickImportWorksheet,
  slimImportRows,
} from '../../utils/importSpreadsheet.js';
import {
  assertLeadImportUsesSystemTemplate,
  buildLeadImportTemplateMapping,
} from '../../utils/leadImportTemplate.js';

export const leadController = {
  async getAll(req, res) {
    try {
      const result = await leadService.getAll(req);
      sendResponse(res, 200, 'Leads retrieved successfully', result);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async getById(req, res) {
    try {
      const lead = await leadService.getById(req.params.id, req);
      if (!lead) {
        return sendError(res, 404, 'Lead not found');
      }
      sendResponse(res, 200, 'Lead retrieved successfully', lead);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async create(req, res) {
    try {
      // Log the received request body in JSON format
      console.log('\n📥 Lead Data Received (CREATE):');
      console.log(JSON.stringify(req.body, null, 2));
      console.log('─'.repeat(80) + '\n');

      const lead = await leadService.create(
        {
          ...req.body,
          performedById: req.user.id,
          performedByRole: req.user.role,
        },
        req,
      );
      sendResponse(res, 201, 'Lead created successfully', lead);
    } catch (error) {
      sendError(res, 400, error.message, error);
    }
  },

  async previewImport(req, res) {
    try {
      if (!req.file?.buffer) {
        return sendError(res, 400, 'Import file is required');
      }

      const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
      const { sheetName: firstSheetName, sheet: firstSheet } = pickImportWorksheet(workbook);

      if (!firstSheet) {
        return sendError(res, 400, 'Unable to read the uploaded file');
      }

      const rows = parseImportSheetRows(firstSheet, { defval: null });
      const rawColumns = rows.length > 0 ? Object.keys(rows[0]) : [];
      const headerColumns = rawColumns.filter(
        (column) => !isMeaninglessImportColumn(column) && !/^watermark\b/i.test(String(column ?? '').trim()),
      );

      // Only accept our downloadable Leads template — reject any other Excel/CSV layout.
      assertLeadImportUsesSystemTemplate(headerColumns.length ? headerColumns : rawColumns);

      const columns = filterMeaningfulImportColumns(rawColumns, rows);
      const slimRows = slimImportRows(rows, columns);
      const previewRows = slimRows.slice(0, 8);
      const suggestedMapping = buildLeadImportTemplateMapping(columns);
      const columnStats = Object.fromEntries(
        columns.map((column) => [
          column,
          rows.reduce((count, row) => {
            const value = row?.[column];
            return String(value ?? '').trim() ? count + 1 : count;
          }, 0),
        ])
      );

      sendResponse(res, 200, 'Lead import preview generated successfully', {
        fileName: req.file.originalname,
        sheetName: firstSheetName,
        columns,
        previewRows,
        rows: slimRows,
        totalRows: rows.length,
        columnStats,
        suggestedMapping,
      });
    } catch (error) {
      const message =
        error?.code === 'LEAD_IMPORT_TEMPLATE_REQUIRED'
          ? error.message
          : error?.message || 'Failed to parse import file';
      sendError(res, 400, message, error);
    }
  },

  async importLeads(req, res) {
    try {
      const result = await leadService.importLeads(
        {
          rows: req.body?.rows || [],
          mapping: req.body?.mapping || {},
          duplicateRule: req.body?.duplicateRule || 'skip',
          performedById: req.user?.id,
          performedByRole: req.user?.role,
        },
        req,
      );
      sendResponse(res, 200, 'Leads imported successfully', result);
    } catch (error) {
      sendError(res, 400, error.message, error);
    }
  },

  async checkCreateDuplicate(req, res) {
    try {
      const result = await leadService.checkCreateDuplicate({
        email: req.body?.email,
        phone: req.body?.phone,
        companyName: req.body?.companyName,
        contactPerson: req.body?.contactPerson,
      });
      sendResponse(res, 200, 'Lead duplicate check completed', result);
    } catch (error) {
      sendError(res, 400, error.message, error);
    }
  },

  async checkImportDuplicates(req, res) {
    try {
      const result = await leadService.checkImportDuplicates({
        rows: req.body?.rows || [],
        mapping: req.body?.mapping || {},
      });
      sendResponse(res, 200, 'Lead import duplicates checked successfully', result);
    } catch (error) {
      sendError(res, 400, error.message, error);
    }
  },

  async update(req, res) {
    try {
      // Log the received request body in JSON format
      console.log('\n📥 Lead Data Received (UPDATE):');
      console.log(JSON.stringify({ id: req.params.id, ...req.body }, null, 2));
      console.log('─'.repeat(80) + '\n');

      const lead = await leadService.update(req.params.id, {
        ...req.body,
        performedById: req.user.id,
      }, req);
      sendResponse(res, 200, 'Lead updated successfully', lead);
    } catch (error) {
      sendError(res, error.statusCode || 400, error.message, error);
    }
  },

  async convertToClient(req, res) {
    try {
      const isHead = await isDepartmentHeadUser(req.user.id);
      const isSuperAdmin =
        req.userWithPermissions?.isSuperAdmin ||
        String(req.user?.role || '').toUpperCase().includes('SUPER');
      if (!isHead && !isSuperAdmin) {
        return sendError(
          res,
          403,
          'Submit a conversion request for your department head to approve. Direct conversion is for department heads only.',
        );
      }

      // Log the received request body in JSON format
      console.log('\n=== CONVERT TO CLIENT REQUEST RECEIVED ===');
      console.log(JSON.stringify({
        leadId: req.params.id,
        requestBody: req.body,
        userId: req.user.id,
      }, null, 2));
      
      const client = await leadService.convertToClient(req.params.id, {
        ...req.body,
        performedById: req.user.id,
      });
      
      // Log the response
      console.log('\n=== CONVERT TO CLIENT RESPONSE ===');
      console.log(JSON.stringify({
        id: client.id,
        companyName: client.companyName,
        linkedin: client.linkedin,
        industry: client.industry,
        companySize: client.companySize,
        website: client.website,
        location: client.location,
        hiringLocations: client.hiringLocations,
      }, null, 2));
      
      sendResponse(res, 201, 'Lead converted to client successfully', client);
    } catch (error) {
      sendError(res, error.statusCode || 400, error.message, error);
    }
  },

  async mergeLeads(req, res) {
    try {
      const { primaryId, duplicateId, fieldChoices } = req.body || {};
      if (!primaryId || !duplicateId) {
        return sendError(res, 400, 'primaryId and duplicateId are required');
      }
      const result = await leadService.mergeLeads(
        primaryId,
        duplicateId,
        req.user?.id,
        req,
        fieldChoices || {},
      );
      sendResponse(res, 200, result.message || 'Leads merged successfully', result);
    } catch (error) {
      sendError(res, error.statusCode || 400, error.message, error);
    }
  },

  async delete(req, res) {
    try {
      const result = await leadService.delete(req.params.id, req.user.id, req);
      sendResponse(res, 200, result.message);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  // ── Recycle Bin ──────────────────────────────────────────────────────────
  async listTrash(req, res) {
    try {
      const result = await leadService.listTrash(req);
      sendResponse(res, 200, 'Deleted leads retrieved successfully', result);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async restore(req, res) {
    try {
      const result = await leadService.restore(req.params.id, req.user.id, req);
      sendResponse(res, 200, result.message);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async bulkUpdate(req, res) {
    try {
      const result = await leadService.bulkUpdate(req.body || {}, req);
      sendResponse(
        res,
        200,
        `${result.updatedCount} lead${result.updatedCount === 1 ? '' : 's'} updated`,
        result,
      );
    } catch (error) {
      sendError(res, error?.statusCode || 400, error.message, error);
    }
  },

  async bulkDelete(req, res) {
    try {
      const result = await leadService.bulkDelete(req.body || {}, req.user?.id, req);
      sendResponse(
        res,
        200,
        `${result.deletedCount} lead${result.deletedCount === 1 ? '' : 's'} deleted`,
        result,
      );
    } catch (error) {
      sendError(res, error?.statusCode || 400, error.message, error);
    }
  },

  async bulkPurge(req, res) {
    try {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
      if (!ids.length) {
        return sendError(res, 400, 'At least one lead id is required');
      }
      const result = await leadService.bulkPurge(ids, req.user?.id, req);
      const message =
        result.failed === 0
          ? `${result.success} lead${result.success === 1 ? '' : 's'} permanently deleted`
          : `${result.success} permanently deleted, ${result.failed} failed`;
      sendResponse(res, 200, message, result);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async purge(req, res) {
    try {
      const result = await leadService.purge(req.params.id, req.user.id, req);
      sendResponse(res, 200, result.message);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async getActivities(req, res) {
    try {
      const activities = await leadService.getActivities(req.params.id, req.user?.id);
      sendResponse(res, 200, 'Activities retrieved successfully', activities);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async completeFollowUp(req, res) {
    try {
      const lead = await leadService.completeFollowUp(req.params.id, {
        remark: req.body?.remark,
        performedById: req.user.id,
      });
      sendResponse(res, 200, 'Follow-up marked as done', lead);
    } catch (error) {
      sendError(res, error.statusCode || 400, error.message, error);
    }
  },

  // Notes endpoints
  async getNotes(req, res) {
    try {
      const notes = await leadNoteService.getAll(req.params.leadId);
      sendResponse(res, 200, 'Notes retrieved successfully', notes);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async createNote(req, res) {
    try {
      const note = await leadNoteService.create(
        req.params.leadId,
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
      const note = await leadNoteService.update(req.params.noteId, req.body);
      sendResponse(res, 200, 'Note updated successfully', note);
    } catch (error) {
      sendError(res, 400, error.message, error);
    }
  },

  async deleteNote(req, res) {
    try {
      const result = await leadNoteService.delete(req.params.noteId);
      sendResponse(res, 200, result.message);
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },

  async getAssignableMembers(req, res) {
    try {
      const members = await listCrmAssigneeCandidates(req.user.id, { req, modules: ['Leads'] });
      sendResponse(res, 200, 'Assignable members retrieved', members);
    } catch (error) {
      sendError(res, error?.statusCode === 403 ? 403 : 500, error.message, error);
    }
  },

  async getConversionCapabilities(req, res) {
    try {
      const isHead = await isDepartmentHeadUser(req.user.id);
      const isSuperAdmin =
        req.userWithPermissions?.isSuperAdmin ||
        String(req.user?.role || '').toUpperCase().includes('SUPER');
      sendResponse(res, 200, 'Conversion capabilities retrieved', {
        canDirectConvert: Boolean(isHead || isSuperAdmin),
      });
    } catch (error) {
      sendError(res, 500, error.message, error);
    }
  },
};
