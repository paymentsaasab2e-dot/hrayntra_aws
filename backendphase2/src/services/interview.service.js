import { prisma, getActiveTenantDbName, getDefaultPrismaClient, runWithTenantContext } from '../config/prisma.js';
import { mirrorLocalUploadToS3 } from '../utils/publicUploads.util.js';
import { getCandidateOrThrow } from '../modules/candidate/candidate.service.js';
import {
  PIPELINE_STAGES,
  humanizePortalInterviewRoundLabel,
  mapPipelineStageToCrmCandidateLabel,
  mapStageNameToPipelineBucket,
  moveCandidateToSubmittedToClient,
  syncApplicationInterviewCancelled,
  syncApplicationOfferLetter,
  updateCandidateStage,
} from '../modules/stage/candidateStage.service.js';
import { generateMeetingLink } from './meetingService.js';
import { executeSubmitToClient } from './submit-to-client.service.js';
import jwt from 'jsonwebtoken';
import { randomBytes } from 'crypto';
import { env } from '../config/env.js';
import {
  findClientReviewLinkByCode,
  findReusableClientReviewLink,
  persistClientReviewShareOnCandidate,
} from '../utils/clientReviewLinkStore.js';
import { sendMatchSubmissionEmail } from '../emails/email.service.js';
import { isDeliverableEmail } from '../utils/emailDeliverability.js';
import { buildTokenAndSearchWhere } from '../utils/quickSearch.js';
import {
  sendInterviewCancelled,
  sendInterviewConfirmed,
  sendInterviewRescheduled,
  sendInterviewScheduled,
  sendInterviewProposalRejected,
} from './notificationService.js';
import { INTERVIEW_ACTIVITY_ACTIONS, logActivity } from '../utils/activityLogger.js';
import {
  appendInterviewNote,
  buildClearedRsvp,
  formatProposedAtLabel,
  isProposalAlreadyAccepted,
  parseInterviewRescheduleProposal,
  resolveCandidateProposal,
  updateInterviewWithRsvp,
} from '../utils/interviewRescheduleProposal.util.js';
import {
  prepareListWithAuditMeta,
  attachAuditMetaToEntity,
  buildAuditMeta,
} from '../utils/listAuditMeta.js';
import { env } from '../config/env.js';
import { filterInterviewUserRowsForViewer } from './activityVisibility.service.js';
import { ENTITY_TYPES } from './activityService.js';
import { canViewAllAssignments } from '../utils/permissionScope.js';
import { mergeOrgCompanyListScope } from './orgListScope.service.js';
import { assertCanAssignCrm } from './crmAssignmentScope.service.js';
import { notifyInterviewScheduleChange, notifyInterviewCancelledForPortal } from '../modules/notification/interviewNotifications.js';
import {
  queueAiEntryRecommendation,
  buildEntitySnapshot,
} from './aiEntryRecommendation.service.js';
import {
  notifyInterviewCancelled,
  notifyMatchClientReviewCompleted,
} from '../modules/setting/alert-notify.helpers.js';
import {
  buildCvEditorPreviewFromCandidate,
  buildCvSubmissionSnapshot,
} from '../utils/cvSubmissionSnapshot.js';
import {
  candidateFromTenantDbForClientReview,
  buildDirectClientReviewPresentation,
  buildTenantClientReviewPersistPatch,
  resolveClientReviewVisibleFields,
} from '../utils/clientPresentationDraft.js';
import { fetchCandidateCommonByCandidateId } from './candidateCommon/candidateCommonPool.service.js';
import { assertNoInterviewerScheduleConflicts } from '../utils/interviewConflict.util.js';
import {
  buildClientReviewSectionsFromPresentation,
  applyVisibleFieldsToClientCandidate,
  parseClientReviewTableColumns,
  hydrateClientReviewSections,
  attachSharedResumeToClientReviewSections,
  enrichClientReviewCandidateFromCv,
  ageFromBirthDate,
} from '../utils/clientReviewSections.js';
import {
  mergeCvSubmissionExtraData,
  normalizeClientTrackerOptions,
  readAllowedClientStagesFromExtraData,
  readClientStageCatalogFromExtraData,
  readClientTrackerOptionsFromExtraData,
  CLIENT_PREVIEW_STAGE_CATALOG,
} from '../utils/clientTrackerOptions.js';
import { detectResumeContentType, fetchS3ResumeDocumentBuffer } from '../utils/s3PdfFetch.js';
import { isOurS3PdfUrl, isOurS3ResumeDocumentUrl, publicUrlForS3Key } from '../utils/s3.js';

const SUBMIT_TO_CLIENT_VISIBILITY_DEFAULTS_KEY = 'submitToClientFieldVisibility';

async function loadLiveSubmitToClientDefaults() {
  try {
    const row = await prisma.setting.findFirst({
      where: { key: SUBMIT_TO_CLIENT_VISIBILITY_DEFAULTS_KEY },
      orderBy: { updatedAt: 'desc' },
    });
    const raw = row?.value;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { fieldVisibility: null, tableColumns: null };
    }
    const nested =
      raw.fieldVisibility && typeof raw.fieldVisibility === 'object' && !Array.isArray(raw.fieldVisibility)
        ? raw.fieldVisibility
        : raw;
    const hasFlag = Object.values(nested).some((value) => typeof value === 'boolean');
    return {
      fieldVisibility: hasFlag ? nested : null,
      tableColumns: Array.isArray(raw.tableColumns) ? raw.tableColumns : null,
    };
  } catch {
    return { fieldVisibility: null, tableColumns: null };
  }
}

async function loadLiveSubmitToClientFieldVisibility() {
  const live = await loadLiveSubmitToClientDefaults();
  return live.fieldVisibility;
}

const interviewInclude = {
  candidate: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      stage: true,
      status: true,
      phone: true,
      location: true,
      currentCompany: true,
      currentTitle: true,
      designation: true,
      resume: true,
      resumeUrl: true,
      skills: true,
      experience: true,
      noticePeriod: true,
      availability: true,
      linkedIn: true,
      avatar: true,
      cvSummary: true,
      cvEducationEntries: true,
      cvWorkExperienceEntries: true,
      cvPortfolioLinks: true,
      extraData: true,
      education: true,
      recruiterEducation: true,
      languages: true,
      certifications: true,
      certificationsList: true,
      address: true,
      addressLine: true,
      city: true,
      country: true,
      preferredLocation: true,
      expectedSalary: true,
      currentSalary: true,
      salary: true,
      portfolio: true,
      website: true,
      notes: true,
      recruiterNotes: true,
      recruiterSkills: true,
      recruiterLanguages: true,
    },
  },
  job: {
    select: {
      id: true,
      title: true,
      department: true,
      location: true,
      clientId: true,
    },
  },
  client: {
    select: {
      id: true,
      companyName: true,
      website: true,
      location: true,
      industry: true,
    },
  },
  interviewer: {
    select: {
      id: true,
      name: true,
      email: true,
      avatar: true,
      role: true,
      department: true,
    },
  },
  createdBy: {
    select: {
      id: true,
      name: true,
      email: true,
      avatar: true,
      role: true,
    },
  },
  panel: {
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          avatar: true,
          role: true,
          department: true,
          phone: true,
        },
      },
    },
    orderBy: {
      createdAt: 'asc',
    },
  },
  feedbackEntries: {
    include: {
      interviewer: {
        select: {
          id: true,
          name: true,
          email: true,
          avatar: true,
          role: true,
          department: true,
        },
      },
    },
    orderBy: {
      createdAt: 'desc',
    },
  },
  interviewNotes: {
    include: {
      author: {
        select: {
          id: true,
          name: true,
          email: true,
          avatar: true,
        },
      },
    },
    orderBy: {
      createdAt: 'desc',
    },
  },
  activityLogs: {
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          avatar: true,
        },
      },
    },
    orderBy: {
      timestamp: 'desc',
    },
  },
};

/** List-only include: card fields without panel/feedback/notes/activityLogs (detail keeps full). */
const interviewListInclude = {
  candidate: interviewInclude.candidate,
  job: interviewInclude.job,
  client: interviewInclude.client,
  interviewer: interviewInclude.interviewer,
  createdBy: interviewInclude.createdBy,
};

const buildInterviewDateTime = (dateValue, timeValue) => {
  const date = new Date(dateValue);

  if (Number.isNaN(date.getTime())) {
    throw new Error('Invalid interview date');
  }

  if (timeValue) {
    const match = String(timeValue).trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (match) {
      let hours = Number(match[1]) % 12;
      const minutes = Number(match[2]);
      const meridiem = match[3].toUpperCase();
      if (meridiem === 'PM') hours += 12;
      date.setUTCHours(hours, minutes, 0, 0);
    }
  }

  return date;
};

const normalizeMode = (value) => {
  if (!value) return null;
  const upper = String(value).toUpperCase();
  // Frontend often sends video / in-person / phone - map to stored enum values.
  if (upper === 'VIDEO' || upper === 'VIRTUAL' || upper === 'REMOTE') return 'ONLINE';
  if (upper === 'IN-PERSON' || upper === 'IN_PERSON' || upper === 'ONSITE' || upper === 'ON-SITE') {
    return 'OFFLINE';
  }
  if (upper === 'PHONE' || upper === 'CALL') return 'OFFLINE';
  return upper;
};

const isOnlineInterviewMode = (value) => {
  const mode = normalizeMode(value);
  return mode === 'ONLINE';
};

const countKpis = async (baseWhere = {}) => {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date();
  todayEnd.setHours(23, 59, 59, 999);
  const weekEnd = new Date();
  weekEnd.setDate(weekEnd.getDate() + 7);

  const [todayCount, upcomingCount, pendingFeedbackCount, completedCount] = await Promise.all([
    prisma.interview.count({
      where: {
        ...baseWhere,
        scheduledAt: { gte: todayStart, lte: todayEnd },
      },
    }),
    prisma.interview.count({
      where: {
        ...baseWhere,
        scheduledAt: { gte: new Date(), lte: weekEnd },
        status: { in: ['SCHEDULED', 'RESCHEDULED', 'CONFIRMED', 'FEEDBACK_PENDING'] },
      },
    }),
    prisma.interview.count({
      where: {
        ...baseWhere,
        status: { in: ['COMPLETED', 'FEEDBACK_PENDING'] },
        OR: [{ status: 'FEEDBACK_PENDING' }, { feedbackEntries: { none: {} } }],
      },
    }),
    prisma.interview.count({
      where: {
        ...baseWhere,
        status: { in: ['COMPLETED', 'FEEDBACK_SUBMITTED'] },
      },
    }),
  ]);

  return {
    todayCount,
    upcomingCount,
    pendingFeedbackCount,
    completedCount,
  };
};

const getInterviewOrThrow = async (id) => {
  const interview = await prisma.interview.findUnique({
    where: { id },
    include: interviewInclude,
  });

  if (!interview) {
    throw new Error('Interview not found');
  }

  return interview;
};

const getInterviewWithInclude = async (id) =>
  prisma.interview.findUnique({
    where: { id },
    include: interviewInclude,
  });

const getPanelUsers = async (panelUserIds) => {
  const ids = Array.isArray(panelUserIds) ? panelUserIds.filter(Boolean) : [];
  if (!ids.length) return [];
  return prisma.user.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      name: true,
      email: true,
      avatar: true,
      role: true,
      department: true,
      phone: true,
    },
  });
};

const getClientRecipients = async (clientId) => {
  const contacts = await prisma.contact.findMany({
    where: {
      companyId: clientId,
      contactType: 'CLIENT',
      // `Contact.email` is required (non-nullable), so `{ not: null }` is both
      // redundant and rejected by Prisma. Filter empty strings in JS below.
      email: { not: '' },
    },
    select: { email: true },
    orderBy: { createdAt: 'asc' },
  });
  return Array.from(
    new Set(contacts.map((c) => String(c.email || '').trim()).filter((email) => isDeliverableEmail(email))),
  );
};

const mapInterviewCandidateForEmail = (candidate) => ({
  name: `${candidate.firstName || ''} ${candidate.lastName || ''}`.trim() || 'Candidate',
  email: candidate.email || '',
  phone: candidate.phone || '',
  currentTitle: candidate.designation || '',
  currentCompany: candidate.currentCompany || '',
  experience: candidate.experience ?? '',
  location: candidate.location || '',
  skills: Array.isArray(candidate.skills) ? candidate.skills : [],
  noticePeriod: candidate.noticePeriod || '',
  resumeName: candidate.resume || '',
});

export const SUBMISSION_TYPES = [
  'INITIAL_REVIEW',
  'INTERIM_REVIEW',
  'OFFER_CONFIRMATION',
  'GENERAL',
];

// Best-effort guess so the recruiter doesn't have to pick the purpose every
// single time. The drawer also infers a default, but we re-run the logic here
// so older clients (or any caller that doesn't pass `submissionType`) still
// land on a sensible value.
const inferSubmissionType = (interview) => {
  const feedbacks = (interview.feedbackEntries || []).filter(
    (entry) => entry?.recommendation && String(entry.recommendation).trim()
  );
  if (interview.status === 'COMPLETED' && feedbacks.length) {
    const last = feedbacks[feedbacks.length - 1];
    if (last?.recommendation === 'PASS' || last?.recommendation === 'Pass') {
      return 'OFFER_CONFIRMATION';
    }
    return 'INTERIM_REVIEW';
  }
  if (interview.status === 'SCHEDULED' && !feedbacks.length) return 'INITIAL_REVIEW';
  return '';
};

export const normalizeSubmissionType = (value) => {
  const upper = String(value || '').trim().toUpperCase();
  return SUBMISSION_TYPES.includes(upper) ? upper : '';
};

// Token works for either an interview submission or a match submission. We
// keep the JWT `type` constant so the existing public route handles both -
// the resolver branches on whichever ID is present in the payload.
const normalizeCvShareMode = (value) => {
  const mode = String(value || '').trim().toLowerCase();
  return mode === 'edited' || mode === 'original' || mode === 'saasa' ? mode : null;
};

const SAASA_CV_FILE_TYPE = 'SAASA_CV';

const readSaasaCvAnnotationBag = (extraData) => {
  if (!extraData || typeof extraData !== 'object' || Array.isArray(extraData)) return null;
  const raw = extraData.saasaCvAnnotations;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return raw;
};

const readSaasaCvFileUrl = (extraData) => {
  const bag = readSaasaCvAnnotationBag(extraData);
  return normalizeShareableFileUrl(bag?.fileUrl);
};

function normalizeShareableFileUrl(fileUrl) {
  const raw = String(fileUrl || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('uploads/')) {
    try {
      return publicUrlForS3Key(raw);
    } catch {
      return '';
    }
  }
  return '';
}

function urlsLookLikeSameFile(left, right) {
  const a = String(left || '').trim().replace(/[?#].*$/, '').toLowerCase();
  const b = String(right || '').trim().replace(/[?#].*$/, '').toLowerCase();
  return Boolean(a && b && a === b);
}

function saasaAnnotationHasOverlays(bag) {
  if (!bag) return false;
  if (Array.isArray(bag.items) && bag.items.length > 0) return true;
  if (String(bag.companyLogo?.url || '').trim()) return true;
  if (String(bag.documentHtml || '').trim()) return true;
  return Array.isArray(bag.pdfTextLayerHtml)
    && bag.pdfTextLayerHtml.some((html) => String(html || '').trim());
}

/**
 * HRYantra CV the recruiter saved - annotations.fileUrl, that file id, or the
 * latest SAASA_CV upload. Never the candidate's original resume.
 */
export async function resolveSaasaCvShareUrl(candidate, candidateFiles = [], snapshotUrl = '') {
  const extra =
    candidate?.extraData && typeof candidate.extraData === 'object' && !Array.isArray(candidate.extraData)
      ? candidate.extraData
      : {};
  const bag = readSaasaCvAnnotationBag(extra);
  const fileId = String(bag?.fileId || '').trim();
  const originalResume = String(candidate?.resume || candidate?.resumeUrl || '').trim();
  const files = Array.isArray(candidateFiles) ? candidateFiles : [];

  let row = fileId
    ? files.find((file) => String(file?.id || '').trim() === fileId)
    : null;
  if (!row) {
    row = files.find((file) => /^SAASA_CV$/i.test(String(file?.fileType || '').trim()));
  }
  if (!row) {
    row = files.find((file) => /hryantra[_\s-]*cv/i.test(String(file?.fileName || '')));
  }

  const candidateId = String(candidate?.id || '').trim();
  if (!row && candidateId) {
    const recent = await prisma.candidateFile.findMany({
      where: { candidateId },
      orderBy: { uploadDate: 'desc' },
      take: 40,
      select: { id: true, fileUrl: true, fileType: true, fileName: true },
    });
    row = (fileId && recent.find((file) => String(file?.id || '') === fileId))
      || recent.find((file) => /^SAASA_CV$/i.test(String(file?.fileType || '').trim()))
      || recent.find((file) => /hryantra[_\s-]*cv/i.test(String(file?.fileName || '')))
      || null;
  }

  const candidates = [
    normalizeShareableFileUrl(row?.fileUrl),
    normalizeShareableFileUrl(bag?.fileUrl),
    normalizeShareableFileUrl(snapshotUrl),
  ].filter(Boolean);
  const distinct = candidates.find((url) => !urlsLookLikeSameFile(url, originalResume));
  if (distinct) return distinct;
  const looksLikeHryantraFile =
    row &&
    (/^SAASA_CV$/i.test(String(row.fileType || '').trim()) ||
      /hryantra[_\s-]*cv/i.test(String(row.fileName || '')));
  if (looksLikeHryantraFile) return normalizeShareableFileUrl(row.fileUrl);
  return normalizeShareableFileUrl(bag?.fileUrl) || '';
}

const readCandidateCvShareMode = (candidate) => {
  const extra = candidate?.extraData;
  if (!extra || typeof extra !== 'object' || Array.isArray(extra)) return null;
  return normalizeCvShareMode(extra.cvSubmission?.shareMode);
};

/**
 * Batch review links store one JWT `cvShareMode` (the candidate who owns the
 * short code). Each picker pill is persisted on that candidate's
 * extraData.cvSubmission.shareMode — that per-candidate value must win.
 */
const resolveReviewCvShareMode = (candidate, decoded = null) =>
  readCandidateCvShareMode(candidate) ||
  normalizeCvShareMode(decoded?.cvShareMode) ||
  'edited';

const readCandidateResumeFileId = (candidate, decoded = null) => {
  const extra = candidate?.extraData;
  const fromCandidate =
    extra && typeof extra === 'object' && !Array.isArray(extra)
      ? String(extra.cvSubmission?.resumeFileId || '').trim()
      : '';
  if (fromCandidate) return fromCandidate;
  const tokenCandidateId = String(decoded?.candidateId || '').trim();
  const thisId = String(candidate?.id || '').trim();
  if (tokenCandidateId && thisId && tokenCandidateId !== thisId) return '';
  return String(decoded?.resumeFileId || '').trim();
};

const resolveReviewResumeFileId = (candidate, decoded = null) => {
  if (resolveReviewCvShareMode(candidate, decoded) !== 'original') return '';
  return readCandidateResumeFileId(candidate, decoded);
};

async function resolveSharedResumeFileUrl(candidateId, resumeFileId, files = []) {
  const id = String(resumeFileId || '').trim();
  if (!id) return '';
  const fromList = (Array.isArray(files) ? files : []).find(
    (file) => String(file?.id || '').trim() === id,
  );
  const listedUrl = toPublicFileUrl(fromList?.fileUrl);
  if (listedUrl) return listedUrl;
  if (!candidateId) return '';
  const row = await prisma.candidateFile.findFirst({
    where: { id, candidateId },
    select: { fileUrl: true },
  });
  return toPublicFileUrl(row?.fileUrl);
}

function inferSubmissionTypeFromNotes(notes) {
  const lines = String(notes || '').split('\n');
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i].trim();
    if (!line.startsWith('[Submitted to client]')) continue;
    const rest = line.replace('[Submitted to client]', '').trim();
    const beforeArrow = rest.split('?')[0].trim();
    const normalized = beforeArrow.toUpperCase().replace(/\s+/g, '_');
    const typed = normalizeSubmissionType(normalized);
    if (typed) return typed;
  }
  return '';
}

function parseClientReviewResponsesFromNotes(notes) {
  const responses = [];
  const lines = String(notes || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  for (const line of lines) {
    if (line.startsWith('[Client Tag]')) {
      const rest = line.replace('[Client Tag]', '').trim();
      const dashIdx = rest.indexOf(' - ');
      const tag = dashIdx >= 0 ? rest.slice(0, dashIdx).trim() : rest;
      const comments = dashIdx >= 0 ? rest.slice(dashIdx + 3).trim() : '';
      responses.push({
        tag,
        comments,
        documentLabel: null,
        documentFileName: null,
        documentUrl: null,
      });
      continue;
    }
    if (line.startsWith('[Client Upload]')) {
      const rest = line.replace('[Client Upload]', '').trim();
      const colonIdx = rest.indexOf(':');
      const documentLabel = colonIdx >= 0 ? rest.slice(0, colonIdx).trim() : rest;
      const documentFileName = colonIdx >= 0 ? rest.slice(colonIdx + 1).trim() : '';
      const last = responses[responses.length - 1];
      if (last && !last.documentFileName) {
        last.documentLabel = documentLabel;
        last.documentFileName = documentFileName;
      } else {
        responses.push({
          tag: '',
          comments: '',
          documentLabel,
          documentFileName,
          documentUrl: null,
        });
      }
    }
  }
  return responses;
}

const MATCH_CLIENT_REVIEW_KIND = 'match-client-review';

async function persistCandidateClientReviewActivity({
  candidateId,
  jobId,
  matchId = null,
  interviewId = null,
  uploaderId = null,
  submissionType = 'GENERAL',
  tag = '',
  stage = '',
  comments = '',
  offerLetterUrl = null,
  file = null,
  clientName = null,
  clientId = null,
  jobTitle = null,
}) {
  if (!candidateId) return;
  const hasFile = Boolean(file);
  const action = hasFile
    ? submissionType === 'OFFER_CONFIRMATION'
      ? 'Client uploaded offer letter'
      : 'Client uploaded review document'
    : 'Client review submitted';
  const noteParts = [];
  if (tag) noteParts.push(`[Client Tag] ${tag}${comments ? ` - ${comments}` : ''}`);
  if (file) {
    const uploadLabel =
      submissionType === 'OFFER_CONFIRMATION' ? 'Offer letter received' : 'Document received';
    noteParts.push(`[Client Upload] ${uploadLabel}: ${file.originalname || file.filename}`);
  }

  await prisma.activity.create({
    data: {
      action,
      description: noteParts.join(' | ') || (tag ? `Tag: ${tag}` : 'Client review submitted'),
      performedById: uploaderId || undefined,
      entityType: 'CANDIDATE',
      entityId: candidateId,
      category: 'Candidates',
      relatedType: 'job',
      relatedId: jobId || undefined,
      relatedLabel: jobTitle || undefined,
      metadata: {
        kind: MATCH_CLIENT_REVIEW_KIND,
        matchId: matchId || null,
        interviewId: interviewId || null,
        submissionType,
        tag: tag || '',
        stage: stage || '',
        comments: comments || null,
        offerLetterUrl: offerLetterUrl || null,
        documentFileName: file ? file.originalname || file.filename : null,
        clientName: clientName || null,
        clientId: clientId || null,
        jobTitle: jobTitle || null,
      },
    },
  });

  try {
    const row = await prisma.candidate.findUnique({
      where: { id: candidateId },
      select: { extraData: true },
    });
    const extra =
      row?.extraData && typeof row.extraData === 'object' && !Array.isArray(row.extraData)
        ? row.extraData
        : {};
    const existing = Array.isArray(extra.clientReviews) ? extra.clientReviews : [];
    const reply = {
      id: `client-review-${Date.now()}`,
      clientName: clientName || 'Client',
      jobId: jobId || null,
      matchId: matchId || null,
      jobTitle: jobTitle || null,
      tag: tag || '',
      stage: stage || '',
      comments: comments || '',
      documentUrl: offerLetterUrl || null,
      documentFileName: file ? file.originalname || file.filename : null,
      documentLabel: file
        ? submissionType === 'OFFER_CONFIRMATION'
          ? 'Offer letter received'
          : 'Document received'
        : null,
      repliedAt: new Date().toISOString(),
      submissionType,
    };
    await prisma.candidate.update({
      where: { id: candidateId },
      data: {
        extraData: {
          ...extra,
          clientReviews: [reply, ...existing].slice(0, 25),
        },
      },
    });
  } catch (extraError) {
    console.warn(
      '[interview] persist client review on candidate extraData failed:',
      extraError?.message || extraError
    );
  }
}

async function resolveClientReviewContext({ decoded, interview, jobId }) {
  const tokenClientId = String(decoded?.clientId || '').trim() || null;
  const [jobRow, tokenClient] = await Promise.all([
    jobId
      ? prisma.job.findUnique({
          where: { id: jobId },
          select: {
            id: true,
            title: true,
            clientId: true,
            client: { select: { id: true, companyName: true } },
          },
        })
      : Promise.resolve(null),
    tokenClientId
      ? prisma.client.findUnique({
          where: { id: tokenClientId },
          select: { id: true, companyName: true },
        })
      : Promise.resolve(null),
  ]);

  return {
    clientName:
      tokenClient?.companyName ||
      interview?.client?.companyName ||
      jobRow?.client?.companyName ||
      null,
    clientId: tokenClient?.id || interview?.clientId || jobRow?.clientId || null,
    jobTitle: interview?.job?.title || jobRow?.title || null,
  };
}

function attachDocumentUrlsToResponses(responses, files = []) {
  return responses.map((row) => {
    const fileName = String(row.documentFileName || '').trim();
    if (!fileName) return row;
    const match =
      files.find((file) => String(file.fileName || '').trim() === fileName) ||
      files.find((file) => {
        const url = String(file.fileUrl || '');
        const sanitized = fileName.replace(/[^a-zA-Z0-9.-]/g, '_');
        return url.includes(sanitized) || url.endsWith(fileName);
      });
    return {
      ...row,
      documentUrl: match?.fileUrl || row.documentUrl,
    };
  });
}

const readCandidateCvSubmissionSnapshot = (candidate) => {
  const extra = candidate?.extraData;
  if (!extra || typeof extra !== 'object' || Array.isArray(extra)) return null;
  const snapshot = extra.cvSubmission?.snapshot;
  return snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) ? snapshot : null;
};

async function persistCvSubmissionForCandidate(
  candidateId,
  cvShareMode,
  jobTitle = '',
  trackerOptions = null,
  resumeFileId = null,
) {
  const fresh = await prisma.candidate.findUnique({ where: { id: candidateId } });
  if (!fresh) return;
  const snapshot = buildCvSubmissionSnapshot(fresh, jobTitle);
  const normalizedResumeFileId = String(resumeFileId || '').trim();
  if (cvShareMode === 'original' && normalizedResumeFileId && snapshot) {
    const versionFile = await prisma.candidateFile.findFirst({
      where: { id: normalizedResumeFileId, candidateId },
      select: { fileUrl: true },
    });
    const versionUrl = String(versionFile?.fileUrl || '').trim();
    if (versionUrl) snapshot.resume = versionUrl;
  }
  if (cvShareMode === 'saasa' && snapshot) {
    const saasaUrl = await resolveSaasaCvShareUrl(fresh, [], snapshot.saasaCvUrl);
    if (saasaUrl) {
      snapshot.saasaCvUrl = saasaUrl;
      snapshot.resume = saasaUrl;
    }
  }
  const patch = {
    shareMode: cvShareMode,
    snapshot,
  };
  if (normalizedResumeFileId) {
    patch.resumeFileId = normalizedResumeFileId;
  } else if (cvShareMode !== 'original') {
    patch.resumeFileId = null;
  }
  if (trackerOptions) {
    patch.trackerOptions = normalizeClientTrackerOptions(trackerOptions, { useNewDefaults: true });
  }
  await prisma.candidate.update({
    where: { id: candidateId },
    data: {
      extraData: mergeCvSubmissionExtraData(fresh.extraData, patch),
    },
  });
}

function sanitizeRecruiterNotes(notes) {
  return String(notes || '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !/^\[Client (Tag|Upload)\]/i.test(line))
    .join('\n')
    .trim();
}

function toPublicFileUrl(fileUrl) {
  const raw = String(fileUrl || '').trim();
  if (!raw) return '';
  return /^https?:\/\//i.test(raw) ? raw : '';
}

function mapCandidateFilesForClient(files = []) {
  return (Array.isArray(files) ? files : [])
    .map((file) => {
      const fileUrl = toPublicFileUrl(file?.fileUrl);
      const fileType = String(file?.fileType || 'Other').trim() || 'Other';
      if (!fileUrl) return null;
      if (/^(photo|avatar|profile photo|resume)$/i.test(fileType)) return null;
      return {
        id: file.id,
        fileName: String(file.fileName || 'File').trim() || 'File',
        fileType,
        fileUrl,
      };
    })
    .filter(Boolean);
}

async function loadCandidateFilesForReview(candidateId) {
  if (!candidateId) return [];
  return prisma.candidateFile.findMany({
    where: { candidateId },
    orderBy: { uploadDate: 'desc' },
    take: 20,
    select: { id: true, fileName: true, fileType: true, fileUrl: true },
  });
}

function resolveReviewTrackerOptions(candidate, decoded) {
  return readClientTrackerOptionsFromExtraData(candidate?.extraData, decoded?.trackerOptions);
}

/** Fixed stage choices shown to clients on the Client Preview URL. */
function defaultClientPipelineStageChoices() {
  return CLIENT_PREVIEW_STAGE_CATALOG.map((row) => ({ id: row.id, name: row.name }));
}

function resolveClientPreviewStageChoices(candidate, decoded) {
  const allowed = readAllowedClientStagesFromExtraData(
    candidate?.extraData,
    decoded?.allowedClientStages,
  );
  if (allowed.length) return allowed;
  const catalog = readClientStageCatalogFromExtraData(candidate?.extraData);
  if (catalog.length) return catalog;
  return defaultClientPipelineStageChoices();
}

async function loadClientPipelineStageChoices(_jobId, candidate = null, decoded = null) {
  return resolveClientPreviewStageChoices(candidate, decoded);
}

function resolveClientRequestedStage(raw, allowedStages = null) {
  const value = String(raw || '').trim();
  if (!value) return null;
  const catalog =
    Array.isArray(allowedStages) && allowedStages.length
      ? allowedStages
      : defaultClientPipelineStageChoices();
  const upper = value.toUpperCase().replace(/[\s-&]+/g, '_');
  const byId = catalog.find((row) => String(row.id || '').toUpperCase() === upper);
  if (byId) {
    return { stage: mapStageNameToPipelineBucket(byId.name), label: byId.name };
  }
  const byLabel = catalog.find(
    (row) => String(row.name || '').toLowerCase() === value.toLowerCase(),
  );
  if (byLabel) {
    return { stage: mapStageNameToPipelineBucket(byLabel.name), label: byLabel.name };
  }
  // Reject stages the recruiter did not offer on this preview.
  if (Array.isArray(allowedStages) && allowedStages.length) {
    return null;
  }
  const known = Object.values(PIPELINE_STAGES);
  if (known.includes(upper)) {
    return { stage: upper, label: mapPipelineStageToCrmCandidateLabel(upper) };
  }
  const byPipelineLabel = known.find(
    (id) => mapPipelineStageToCrmCandidateLabel(id).toLowerCase() === value.toLowerCase(),
  );
  if (byPipelineLabel) {
    return { stage: byPipelineLabel, label: mapPipelineStageToCrmCandidateLabel(byPipelineLabel) };
  }
  return {
    stage: mapStageNameToPipelineBucket(value),
    label: value,
  };
}

function readLatestClientMarkedStage(candidate, { matchId = null, jobId = null } = {}) {
  const extra =
    candidate?.extraData && typeof candidate.extraData === 'object' && !Array.isArray(candidate.extraData)
      ? candidate.extraData
      : {};
  const reviews = Array.isArray(extra.clientReviews) ? extra.clientReviews : [];
  const match = String(matchId || '').trim();
  const job = String(jobId || '').trim();
  const hit = reviews.find((row) => {
    if (!row || typeof row !== 'object') return false;
    const stage = String(row.stage || row.tag || '').trim();
    if (!stage) return false;
    if (match && String(row.matchId || '').trim() === match) return true;
    if (job && String(row.jobId || '').trim() === job) return true;
    return !match && !job;
  });
  return String(hit?.stage || hit?.tag || '').trim() || null;
}

function applyTrackerOptionsToReviewPayload(payload, trackerOptions) {
  const next = { ...payload, trackerOptions };
  if (!trackerOptions.viewProfile) {
    next.presentationSections = [];
    next.cvEditorPreview = null;
  }
  if (!trackerOptions.downloadResume) {
    next.sharedResumeUrl = null;
    next.saasaCvPreview = null;
    next.saasaCvFileUrl = '';
    next.saasaCvBaseUrl = '';
    if (next.candidate) next.candidate = { ...next.candidate, resume: '' };
  }
  if (!trackerOptions.downloadFiles) {
    next.candidateFiles = [];
  }
  if (!trackerOptions.showScore) {
    next.matchScore = null;
    next.presentationSections = Array.isArray(next.presentationSections)
      ? next.presentationSections.map((section) => ({
          ...section,
          fields: Array.isArray(section?.fields)
            ? section.fields.map((row) =>
                String(row?.label || '')
                  .trim()
                  .toLowerCase() === 'candidate score'
                  ? { ...row, value: '' }
                  : row,
              )
            : section?.fields,
        }))
      : next.presentationSections;
  }
  if (!trackerOptions.showNotes) {
    next.recruiterNotes = '';
  }
  if (!trackerOptions.showInterviewFeedback) {
    next.interviewFeedback = [];
  }
  if (!trackerOptions.showLinkedIn && next.candidate) {
    next.candidate = { ...next.candidate, linkedIn: '' };
  }
  return next;
}

function isClientStorageUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return false;
  if (/\/client-review\/[^/]+\/(resume|files)\b/i.test(raw)) return false;
  if (/\/interviews\/public\/review\/[^/]+\/(resume|files)\b/i.test(raw)) return false;
  return (
    /amazonaws\.com/i.test(raw) ||
    /hryantra-bucket/i.test(raw) ||
    /cloudinary\.com/i.test(raw) ||
    /\/uploads\/(phase\d+|tenants)\//i.test(raw)
  );
}

function clientReviewResumeHref(token, matchId, source = '', ext = '') {
  const base = `/client-review/${token}/resume`;
  const params = new URLSearchParams();
  const id = String(matchId || '').trim();
  const variant = String(source || '').trim();
  const format = String(ext || '').trim().replace(/^\./, '').toLowerCase();
  if (id) params.set('matchId', id);
  if (variant) params.set('source', variant);
  if (format && format !== 'pdf') params.set('format', format);
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

function clientReviewFileHref(token, fileId, matchId) {
  const base = `/client-review/${token}/files/${encodeURIComponent(String(fileId || '').trim())}`;
  const id = String(matchId || '').trim();
  return id ? `${base}?matchId=${encodeURIComponent(id)}` : base;
}

function rewriteStorageValue(value, resumeHref) {
  const raw = String(value || '');
  if (!isClientStorageUrl(raw)) return value;
  return resumeHref;
}

function maskReviewDetailStorageUrls(detail, token) {
  if (!detail || typeof detail !== 'object') return detail;
  const matchId = detail.matchId || detail.activeMatchId || '';
  const originalUrl = String(
    detail.sharedResumeUrl ||
    detail.candidate?.resume ||
    detail.saasaCvFileUrl ||
    ''
  );
  const extMatch = originalUrl.split('?')[0].match(/\.(docx?|pdf|png|jpe?g|txt)($|[?#])/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : '';
  const resumeHref = clientReviewResumeHref(token, matchId, '', ext);
  const next = { ...detail };

  if (isClientStorageUrl(next.sharedResumeUrl)) next.sharedResumeUrl = resumeHref;
  if (next.candidate && isClientStorageUrl(next.candidate.resume)) {
    next.candidate = { ...next.candidate, resume: resumeHref };
  }
  if (isClientStorageUrl(next.offerLetterUrl)) {
    next.offerLetterUrl = clientReviewFileHref(token, 'offer', matchId);
  }
  if (next.saasaCvPreview && typeof next.saasaCvPreview === 'object') {
    const preview = { ...next.saasaCvPreview };
    if (preview.baseResumeUrl) {
      preview.baseResumeUrl = clientReviewResumeHref(token, matchId, 'base');
    }
    if (preview.companyLogo && typeof preview.companyLogo === 'object' && isClientStorageUrl(preview.companyLogo.url)) {
      preview.companyLogo = { ...preview.companyLogo, url: '' };
    }
    next.saasaCvPreview = preview;
  }
  delete next.saasaCvFileUrl;
  delete next.saasaCvBaseUrl;

  next.candidateFiles = Array.isArray(next.candidateFiles)
    ? next.candidateFiles.map((file) => ({
        ...file,
        fileUrl: file?.id
          ? clientReviewFileHref(token, file.id, matchId)
          : file?.fileUrl,
      }))
    : next.candidateFiles;

  next.presentationSections = Array.isArray(next.presentationSections)
    ? next.presentationSections.map((section) => ({
        ...section,
        fields: Array.isArray(section?.fields)
          ? section.fields.map((field) => ({
              ...field,
              value: rewriteStorageValue(field?.value, resumeHref),
            }))
          : section?.fields,
      }))
    : next.presentationSections;

  return next;
}

function maskClientReviewStorageUrls(payload, token) {
  if (!payload || typeof payload !== 'object') return payload;
  const masked = maskReviewDetailStorageUrls(payload, token);
  if (!Array.isArray(masked.batchCandidates)) return masked;
  return {
    ...masked,
    batchCandidates: masked.batchCandidates.map((row) => ({
      ...row,
      detail: maskReviewDetailStorageUrls(row?.detail || row, token),
    })),
  };
}

function pickReviewDetailForAsset(payload, matchId) {
  const requested = String(matchId || '').trim();
  const batch = Array.isArray(payload?.batchCandidates) ? payload.batchCandidates : [];
  if (requested) {
    const row = batch.find((item) => String(item?.matchId || '') === requested);
    if (row?.detail) return row.detail;
  }
  const activeId = String(payload?.activeMatchId || payload?.matchId || '');
  const active = batch.find((item) => String(item?.matchId || '') === activeId);
  return active?.detail || payload;
}

function safeDownloadFilename(name, fallback = 'Resume.pdf') {
  const cleaned = String(name || fallback)
    .replace(/["\r\n]+/g, '')
    .replace(/[\\/:*?<>|]+/g, '_')
    .trim();
  return cleaned || fallback;
}

function isAllowedCloudinaryDocumentUrl(urlString) {
  try {
    const u = new URL(urlString);
    if (u.protocol !== 'https:') return false;
    if (u.hostname !== 'res.cloudinary.com') return false;
    return /^\/[^/]+\/(raw|image)\/upload\//.test(u.pathname);
  } catch {
    return false;
  }
}

async function loadReviewAssetBuffer(sourceUrl) {
  const raw = String(sourceUrl || '').trim();
  if (!raw) throw new Error('No file is available for this preview');
  if (isOurS3ResumeDocumentUrl(raw) || isOurS3PdfUrl(raw)) {
    const result = await fetchS3ResumeDocumentBuffer(raw);
    return {
      buffer: result.buffer,
      contentType: detectResumeContentType(result.buffer, result.key || raw),
    };
  }
  if (isAllowedCloudinaryDocumentUrl(raw)) {
    const upstream = await fetch(raw, { redirect: 'follow', headers: { Accept: '*/*' } });
    if (!upstream.ok) throw new Error('Unable to load the document');
    const buffer = Buffer.from(await upstream.arrayBuffer());
    return {
      buffer,
      contentType: detectResumeContentType(buffer, raw),
    };
  }
  throw new Error('This file cannot be shared through the client preview');
}

function normalizeBatchMatchIds(decoded) {
  const raw = decoded?.batchMatchIds;
  const ids = Array.isArray(raw)
    ? raw.map((id) => String(id || '').trim()).filter(Boolean)
    : [];
  if (decoded?.matchId) {
    const primary = String(decoded.matchId).trim();
    if (primary && !ids.includes(primary)) ids.unshift(primary);
  }
  return Array.from(new Set(ids));
}

export const createClientReviewToken = ({
  interviewId = null,
  matchId = null,
  candidateId = null,
  jobId = null,
  clientId = null,
  submissionType = 'GENERAL',
  cvShareMode = null,
  resumeFileId = null,
  batchMatchIds = null,
  trackerOptions = null,
} = {}) => {
  const normalizedBatch = Array.isArray(batchMatchIds)
    ? Array.from(new Set(batchMatchIds.map((id) => String(id || '').trim()).filter(Boolean)))
    : [];
  const batchPayload =
    normalizedBatch.length > 1 ? normalizedBatch : undefined;
  const storedTrackerOptions = trackerOptions
    ? normalizeClientTrackerOptions(trackerOptions, { useNewDefaults: true })
    : undefined;
  const normalizedResumeFileId = String(resumeFileId || '').trim() || undefined;

  // No expiresIn: submit-to-client / client-review links must stay valid indefinitely.
  // (Previously 14d — short codes like /client-review/inf01-xxxxx then failed JWT verify.)
  return jwt.sign(
    {
      interviewId,
      matchId,
      candidateId,
      jobId,
      clientId,
      tenantDbName: getActiveTenantDbName() || undefined,
      submissionType: submissionType || 'GENERAL',
      cvShareMode: normalizeCvShareMode(cvShareMode) || undefined,
      resumeFileId: normalizedResumeFileId,
      batchMatchIds: batchPayload,
      trackerOptions: storedTrackerOptions,
      type: 'INTERVIEW_CLIENT_REVIEW',
    },
    env.JWT_SECRET,
  );
};

const verifyClientReviewToken = (token) => {
  try {
    // ignoreExpiration: existing short links still embed a JWT that was minted with the old
    // 14-day window; accept those so already-shared URLs keep working after this change.
    const decoded = jwt.verify(token, env.JWT_SECRET, { ignoreExpiration: true });
    if (!decoded || decoded.type !== 'INTERVIEW_CLIENT_REVIEW') return null;
    return decoded;
  } catch {
    return null;
  }
};

const REVIEW_CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const REVIEW_CODE_LENGTH = 8;

function generateReviewCode() {
  const bytes = randomBytes(REVIEW_CODE_LENGTH);
  let out = '';
  for (let i = 0; i < REVIEW_CODE_LENGTH; i += 1) {
    out += REVIEW_CODE_ALPHABET[bytes[i] % REVIEW_CODE_ALPHABET.length];
  }
  return out;
}

export function looksLikeJwtReviewToken(value) {
  const raw = String(value || '').trim();
  const parts = raw.split('.');
  return parts.length === 3 && raw.startsWith('eyJ') && raw.length > 40;
}

export function buildPublicClientReviewUrl(codeOrToken) {
  const value = String(codeOrToken || '').trim();
  if (!value) return '';
  const encoded = looksLikeJwtReviewToken(value) ? encodeURIComponent(value) : value;
  return `${env.FRONTEND_URL}/client-review/${encoded}`;
}

export async function createClientReviewShare({
  token,
  matchId = null,
  candidateId = null,
  interviewId = null,
} = {}) {
  const jwtToken = String(token || '').trim();
  if (!jwtToken) throw new Error('Missing review token');

  let candidateKey = candidateId ? String(candidateId) : '';
  const matchKey = matchId ? String(matchId) : null;
  const interviewKey = interviewId ? String(interviewId) : null;

  if (!candidateKey && matchKey) {
    const match = await prisma.match.findUnique({
      where: { id: matchKey },
      select: { candidateId: true },
    });
    candidateKey = match?.candidateId || '';
  }
  if (!candidateKey && interviewKey) {
    const interview = await prisma.interview.findUnique({
      where: { id: interviewKey },
      select: { candidateId: true },
    });
    candidateKey = interview?.candidateId || '';
  }
  if (!candidateKey) throw new Error('Missing candidate for short review link');

  const existing = await findReusableClientReviewLink({ candidateId: candidateKey });
  const tenant = String(getActiveTenantDbName() || '').trim().toLowerCase();
  const existingCode = String(existing?.code || '').trim().toLowerCase();
  let code = existingCode;
  if (!code || !/^[a-z0-9][a-z0-9-]{5,48}$/.test(code)) {
    const suffix = generateReviewCode();
    code = tenant ? `${tenant}-${suffix}` : suffix;
  } else if (tenant && !existingCode.includes('-')) {
    code = `${tenant}-${existingCode}`;
  }

  await persistClientReviewShareOnCandidate({
    code,
    token: jwtToken,
    candidateId: candidateKey,
    matchId: matchKey,
    interviewId: interviewKey,
  });
  return code;
}

export async function toClientReviewUrl(token, {
  matchId = null,
  candidateId = null,
  interviewId = null,
} = {}) {
  try {
    const code = await createClientReviewShare({ token, matchId, candidateId, interviewId });
    return buildPublicClientReviewUrl(code);
  } catch (err) {
    console.warn('[client-review] falling back to token URL:', err?.message || err);
    return buildPublicClientReviewUrl(token);
  }
}

export async function resolveClientReviewAccess(rawToken) {
  const value = decodeURIComponent(String(rawToken || '').trim());
  if (!value) return null;

  if (looksLikeJwtReviewToken(value)) {
    const decoded = verifyClientReviewToken(value);
    if (!decoded) return null;
    return { decoded, jwt: value, publicToken: value };
  }

  const code = value.toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{5,48}$/.test(code)) return null;

  try {
    const link = await findClientReviewLinkByCode(code);
    if (!link?.token) return null;
    // Short-link store never sets expiresAt; keep this guard for any future TTL.
    if (link.expiresAt && new Date(link.expiresAt) < new Date()) return null;
    const decoded = verifyClientReviewToken(link.token);
    if (!decoded) return null;
    if (link.tenantDbName && !decoded.tenantDbName) {
      decoded.tenantDbName = link.tenantDbName;
    }

    // Quietly re-mint a never-expiring JWT under the same short code when the stored one still
    // carries the old 14-day exp claim (signature is already verified above).
    let jwtOut = link.token;
    try {
      const claims = jwt.decode(link.token);
      if (claims && typeof claims === 'object' && claims.exp != null && link.candidateId) {
        const tenant = String(link.tenantDbName || decoded.tenantDbName || '').trim();
        const remint = async () => {
          const refreshed = createClientReviewToken({
            interviewId: decoded.interviewId || null,
            matchId: decoded.matchId || link.matchId || null,
            candidateId: decoded.candidateId || link.candidateId,
            jobId: decoded.jobId || null,
            clientId: decoded.clientId || null,
            submissionType: decoded.submissionType || 'GENERAL',
            cvShareMode: decoded.cvShareMode || null,
            resumeFileId: decoded.resumeFileId || null,
            batchMatchIds: Array.isArray(decoded.batchMatchIds) ? decoded.batchMatchIds : undefined,
            trackerOptions: decoded.trackerOptions || null,
          });
          await persistClientReviewShareOnCandidate({
            code: link.code,
            token: refreshed,
            candidateId: link.candidateId,
            matchId: link.matchId || decoded.matchId || null,
            interviewId: link.interviewId || decoded.interviewId || null,
          });
          return refreshed;
        };
        jwtOut = tenant ? await runWithTenantContext(tenant, remint) : await remint();
      }
    } catch (refreshErr) {
      console.warn('[client-review] token refresh skipped:', refreshErr?.message || refreshErr);
    }

    return { decoded, jwt: jwtOut, publicToken: link.code };
  } catch (err) {
    console.warn('[client-review] short link lookup failed:', err?.message || err);
    return null;
  }
}

// Walk the list of known tenant DBs and return the first one that owns the
// given record. Used as a fallback when the JWT didn't capture a tenant
// (older tokens, or service-to-service calls that minted tokens outside a
// tenant context). The lookup is keyed off whichever id is present -
// interviewId for the interview path, matchId for the match path.
const findTenantForRecord = async ({ interviewId = null, matchId = null }) => {
  if (!interviewId && !matchId) return '';
  const defaultPrisma = getDefaultPrismaClient();
  const tenantRows = await defaultPrisma.user.findMany({
    where: { tenantDbName: { not: null } },
    select: { tenantDbName: true },
  });
  const tenantNames = Array.from(
    new Set(
      tenantRows
        .map((row) => String(row.tenantDbName || '').trim())
        .filter(Boolean)
    )
  );

  for (const tenantDbName of tenantNames) {
    const found = await runWithTenantContext(tenantDbName, async () => {
      if (interviewId) {
        return prisma.interview.findUnique({
          where: { id: interviewId },
          select: { id: true },
        });
      }
      return prisma.match.findUnique({
        where: { id: matchId },
        select: { id: true },
      });
    });
    if (found?.id) return tenantDbName;
  }

  return '';
};

/** CandidateFile.uploadedById is required - resolve a valid user for public client uploads. */
async function resolveCandidateFileUploaderId({ uploaderId, candidateId, jobId }) {
  if (uploaderId) return uploaderId;
  try {
    const candidate = await prisma.candidate.findUnique({
      where: { id: candidateId },
      select: { assignedToId: true, createdById: true },
    });
    if (candidate?.assignedToId) return candidate.assignedToId;
    if (candidate?.createdById) return candidate.createdById;
  } catch (lookupError) {
    console.warn(
      '[interview] candidate uploader lookup failed:',
      lookupError?.message || lookupError
    );
  }
  if (jobId) {
    try {
      const job = await prisma.job.findUnique({
        where: { id: jobId },
        select: { assignedToId: true, createdById: true },
      });
      if (job?.assignedToId) return job.assignedToId;
      if (job?.createdById) return job.createdById;
    } catch (lookupError) {
      console.warn('[interview] job uploader lookup failed:', lookupError?.message || lookupError);
    }
  }
  try {
    const fallbackUser = await prisma.user.findFirst({
      where: { isActive: true },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    return fallbackUser?.id || null;
  } catch (lookupError) {
    console.warn('[interview] fallback uploader lookup failed:', lookupError?.message || lookupError);
    return null;
  }
}

const resolveReviewTenant = async (decoded) => {
  const tokenTenant = String(decoded?.tenantDbName || '').trim();
  if (tokenTenant) return tokenTenant;
  const activeTenant = getActiveTenantDbName();
  if (activeTenant) return activeTenant;
  if (!decoded?.interviewId && !decoded?.matchId) return '';
  return findTenantForRecord({
    interviewId: decoded.interviewId || null,
    matchId: decoded.matchId || null,
  });
};

const matchClientReviewInclude = {
  candidate: { select: interviewInclude.candidate.select },
  job: {
    select: {
      ...interviewInclude.job.select,
      client: { select: interviewInclude.client.select },
    },
  },
};

async function loadPriorFeedbackForMatchRow(match) {
  const jobIdForFeedback = match.jobId || match.job?.id || null;
  if (!jobIdForFeedback) return [];
  return prisma.interviewFeedback.findMany({
    where: {
      interview: {
        candidateId: match.candidateId,
        jobId: jobIdForFeedback,
      },
    },
    include: {
      interviewer: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 5,
  });
}

async function buildSyntheticInterviewFromMatch(match) {
  const priorFeedback = await loadPriorFeedbackForMatchRow(match);
  const jobRow = match.job;
  const clientRow = jobRow?.client || {
    id: '',
    companyName: '',
    website: '',
    location: '',
    industry: '',
  };
  return {
    id: match.id,
    candidateId: match.candidateId,
    candidate: match.candidate,
    job: jobRow
      ? {
          id: jobRow.id,
          title: jobRow.title,
          department: jobRow.department,
          location: jobRow.location,
          clientId: jobRow.clientId,
        }
      : { id: '', title: '', department: null, location: null, clientId: null },
    client: clientRow,
    feedbackEntries: priorFeedback,
    notes: match.notes || '',
    matchScore: Number.isFinite(Number(match.score)) ? Number(match.score) : null,
  };
}

function isFilledClientReviewValue(value) {
  if (value === undefined || value === null) return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'string') return value.trim().length > 0;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'boolean') return true;
  if (typeof value === 'object') return Object.keys(value).length > 0;
  return Boolean(value);
}

function pickFilledClientReviewValue(preferred, fallback) {
  return isFilledClientReviewValue(preferred) ? preferred : fallback;
}

function mergeClientReviewPipeline(tenantPipe, commonPipe) {
  const tenant =
    tenantPipe && typeof tenantPipe === 'object' && !Array.isArray(tenantPipe) ? tenantPipe : {};
  const common =
    commonPipe && typeof commonPipe === 'object' && !Array.isArray(commonPipe) ? commonPipe : {};
  if (!Object.keys(tenant).length) return Object.keys(common).length ? common : tenantPipe;
  if (!Object.keys(common).length) return tenantPipe;
  const merged = { ...common, ...tenant };
  for (const key of Object.keys(common)) {
    const tenantSection = tenant[key];
    const commonSection = common[key];
    if (
      tenantSection &&
      typeof tenantSection === 'object' &&
      !Array.isArray(tenantSection) &&
      commonSection &&
      typeof commonSection === 'object' &&
      !Array.isArray(commonSection)
    ) {
      const section = { ...commonSection, ...tenantSection };
      for (const field of Object.keys(commonSection)) {
        if (
          !isFilledClientReviewValue(section[field]) &&
          isFilledClientReviewValue(commonSection[field])
        ) {
          section[field] = commonSection[field];
        }
      }
      merged[key] = section;
    } else if (!isFilledClientReviewValue(tenantSection) && isFilledClientReviewValue(commonSection)) {
      merged[key] = commonSection;
    }
  }
  return merged;
}

async function hydrateCandidateForPublicClientReview(candidate) {
  if (!candidate?.id) return candidate;
  let next = { ...candidate };
  const extra =
    next.extraData && typeof next.extraData === 'object' && !Array.isArray(next.extraData)
      ? { ...next.extraData }
      : {};

  try {
    const common = await fetchCandidateCommonByCandidateId(next.id, { requireVerified: false });
    if (common) {
      const commonExtra =
        common.extraData && typeof common.extraData === 'object' && !Array.isArray(common.extraData)
          ? common.extraData
          : {};
      next = {
        ...next,
        firstName: pickFilledClientReviewValue(next.firstName, common.firstName),
        lastName: pickFilledClientReviewValue(next.lastName, common.lastName),
        email: pickFilledClientReviewValue(next.email, common.email),
        phone: pickFilledClientReviewValue(next.phone, common.phone),
        city: pickFilledClientReviewValue(next.city, common.city),
        country: pickFilledClientReviewValue(next.country, common.country),
        address: pickFilledClientReviewValue(next.address || next.addressLine, common.address),
        location: pickFilledClientReviewValue(next.location, common.location),
        currentCompany: pickFilledClientReviewValue(next.currentCompany, common.currentCompany),
        currentTitle: pickFilledClientReviewValue(
          next.currentTitle || next.designation,
          common.currentTitle || common.designation,
        ),
        designation: pickFilledClientReviewValue(
          next.designation || next.currentTitle,
          common.designation || common.currentTitle,
        ),
        experience: pickFilledClientReviewValue(next.experience, common.experience),
        cvSummary: pickFilledClientReviewValue(next.cvSummary, common.cvSummary),
        skills: pickFilledClientReviewValue(next.skills, common.skills),
        languages: pickFilledClientReviewValue(next.languages, common.languages || common.recruiterLanguages),
        linkedIn: pickFilledClientReviewValue(next.linkedIn, common.linkedIn),
        website: pickFilledClientReviewValue(next.website, common.website),
        portfolio: pickFilledClientReviewValue(next.portfolio, common.portfolio),
        noticePeriod: pickFilledClientReviewValue(next.noticePeriod, common.noticePeriod),
        availability: pickFilledClientReviewValue(next.availability, common.availability),
        cvEducationEntries: pickFilledClientReviewValue(next.cvEducationEntries, common.cvEducationEntries),
        cvWorkExperienceEntries: pickFilledClientReviewValue(
          next.cvWorkExperienceEntries,
          common.cvWorkExperienceEntries,
        ),
        cvPortfolioLinks: pickFilledClientReviewValue(next.cvPortfolioLinks, common.cvPortfolioLinks),
        certifications: pickFilledClientReviewValue(next.certifications, common.certifications),
        resume: pickFilledClientReviewValue(next.resume || next.resumeUrl, common.resume || common.resumeUrl),
        resumeUrl: pickFilledClientReviewValue(next.resumeUrl || next.resume, common.resumeUrl || common.resume),
        // Never attach portal/common career_preferences (6500 USD checkboxes) over
        // the tenant Overview package stored in extraData / phase1 snapshot.
        careerPreferences: isFilledClientReviewValue(extra.careerPreferences)
          ? extra.careerPreferences
          : next.careerPreferences,
        profileSnapshot: pickFilledClientReviewValue(next.profileSnapshot, common.profileSnapshot),
        extraData: {
          ...commonExtra,
          ...extra,
          pipeline: mergeClientReviewPipeline(extra.pipeline, commonExtra.pipeline),
          careerPreferences: extra.careerPreferences,
          phase1ProfileSnapshot:
            extra.phase1ProfileSnapshot && Object.keys(extra.phase1ProfileSnapshot).length
              ? extra.phase1ProfileSnapshot
              : commonExtra.phase1ProfileSnapshot || common.profileSnapshot || extra.phase1ProfileSnapshot,
        },
      };
    }
  } catch (error) {
    console.warn(
      '[client-review] common-pool hydrate failed',
      candidate.id,
      error?.message || error,
    );
  }

  if (!next.extraData?.phase1ProfileSnapshot && extra.phase1ProfileSnapshot) {
    next.extraData = { ...extra, phase1ProfileSnapshot: extra.phase1ProfileSnapshot };
  }

  return next;
}

async function loadFullTenantCandidateForClientReview(partial) {
  if (!partial?.id) return partial;
  try {
    const full = await prisma.candidate.findUnique({ where: { id: String(partial.id) } });
    if (full && full.isDeleted !== true) return full;
  } catch (error) {
    console.warn('[client-review] full tenant load failed', partial.id, error?.message || error);
  }
  return partial;
}

async function persistMissingClientReviewProfileToTenant(original, hydrated) {
  if (!original?.id || !hydrated) return;
  const patch = buildTenantClientReviewPersistPatch(original, hydrated);
  if (!patch) return;
  try {
    await prisma.candidate.update({
      where: { id: String(original.id) },
      data: patch,
    });
  } catch (error) {
    console.warn(
      '[client-review] persist tenant profile failed',
      original.id,
      error?.message || error,
    );
  }
}

async function serializeInterviewForClientReview(
  interview,
  {
    submissionType,
    cvShareMode,
    resumeFileId = null,
    offerLetterFile = null,
    matchId = null,
    trackerOptions = null,
    candidateFiles = [],
    matchScore = null,
    recruiterNotes = '',
    pipelineStages = null,
    clientMarkedStage = null,
    liveVisibleFields = undefined,
    liveTableColumns = undefined,
  } = {},
) {
  const tenantRow = await loadFullTenantCandidateForClientReview(interview.candidate);
  const cRaw = await hydrateCandidateForPublicClientReview(tenantRow);
  cvShareMode =
    readCandidateCvShareMode(cRaw) ||
    normalizeCvShareMode(cvShareMode) ||
    'edited';
  // Public review uses the live tenant + Phase 1 snapshot, not a sparse saved overlay.
  const c = candidateFromTenantDbForClientReview(cRaw);
  await persistMissingClientReviewProfileToTenant(tenantRow, c);
  const submissionSnapshot = readCandidateCvSubmissionSnapshot(cRaw);
  const jobTitle = interview.job?.title || '';

  const baseCandidate = {
    name: `${c.firstName || ''} ${c.lastName || ''}`.trim(),
    firstName: c.firstName || '',
    middleName: c.middleName || '',
    lastName: c.lastName || '',
    email: c.email || '',
    phoneCode: c.phoneCode || '',
    phone: c.phone || '',
    currentCompany: c.currentCompany || '',
    designation: c.designation || c.currentTitle || '',
    currentTitle: c.currentTitle || c.designation || '',
    experience: c.experience ?? c.experienceYears ?? null,
    experienceYears: c.experience ?? c.experienceYears ?? null,
    skills: Array.isArray(c.skills) ? c.skills : [],
    languages: Array.isArray(c.languages) ? c.languages : [],
    languageProficiency: c.languageProficiency || '',
    education: c.education || '',
    educationSummary: c.educationSummary || c.education || '',
    educationCourses: c.educationCourses || '',
    certifications: c.certifications || [],
    cvSummary: c.cvSummary || '',
    cvEducationEntries: Array.isArray(c.cvEducationEntries) ? c.cvEducationEntries : [],
    cvWorkExperienceEntries: Array.isArray(c.cvWorkExperienceEntries) ? c.cvWorkExperienceEntries : [],
    address: c.address || '',
    city: c.city || '',
    state: c.state || '',
    country: c.country || '',
    preferredLocation: c.preferredLocation || '',
    zip: c.zip || c.zipCode || '',
    nationality: c.nationality || '',
    gender: c.gender || '',
    employment: c.employment || '',
    maritalStatus: c.maritalStatus || '',
    passportNumber: c.passportNumber || '',
    currentCompanyWebsite: c.currentCompanyWebsite || '',
    currentSalary:
      [
        c.careerPreferences?.currentSalary,
        c.currentSalary,
        c.salary?.current,
        c.salary?.min,
      ].find((value) => value !== undefined && value !== null && value !== '') ?? '',
    currentSalaryCurrency:
      c.careerPreferences?.currentCurrency || c.currentSalaryCurrency || '',
    // Prefer empty Preferred Package benefits over stale portal checkbox strings.
    currentBenefits:
      c.currentBenefits === undefined || c.currentBenefits === null ? '' : c.currentBenefits,
    careerPreferences: c.careerPreferences || null,
    expectedSalary:
      [
        c.careerPreferences?.preferredSalary,
        c.careerPreferences?.salaryAmount,
        c.expectedSalary,
        c.salary?.expected,
        c.salary?.max,
      ].find((value) => value !== undefined && value !== null && value !== '') ?? '',
    expectedSalaryCurrency:
      c.careerPreferences?.preferredCurrency ||
      c.careerPreferences?.salaryCurrency ||
      c.expectedSalaryCurrency ||
      '',
    expectedBenefits:
      c.expectedBenefits === undefined || c.expectedBenefits === null ? '' : c.expectedBenefits,
    noticePeriod: c.noticePeriod || '',
    website: c.website || '',
    twitter: c.twitter || '',
    facebook: c.facebook || '',
    skypeId: c.skypeId || '',
    stackOverflow: c.stackOverflow || '',
    xing: c.xing || '',
    remarks: c.remarks || '',
    honours: c.honours || '',
    notes: c.notes || '',
    cvPortfolioLinks: c.cvPortfolioLinks || c.portfolio || '',
    birthDate: c.birthDate || c.dob || c.dateOfBirth || '',
    age: String(c.age ?? '').trim() || ageFromBirthDate(c.birthDate || c.dob || c.dateOfBirth || ''),
    linkedIn: c.linkedIn || '',
    resume: c.resume || c.resumeUrl || '',
  };

  // Live Settings ? Submit to Client wins so hiding a field updates existing preview links.
  const snapshotFields = resolveClientReviewVisibleFields(cRaw);
  const liveDefaults =
    liveVisibleFields !== undefined && liveTableColumns !== undefined
      ? { fieldVisibility: liveVisibleFields, tableColumns: liveTableColumns }
      : await loadLiveSubmitToClientDefaults();
  const visibleFields =
    (liveVisibleFields !== undefined ? liveVisibleFields : liveDefaults.fieldVisibility) ||
    snapshotFields ||
    null;
  const tableColumns = parseClientReviewTableColumns(
    liveTableColumns !== undefined ? liveTableColumns : liveDefaults.tableColumns,
    visibleFields,
  );
  const presentation = buildDirectClientReviewPresentation(cRaw);
  if (visibleFields && presentation && typeof presentation === 'object') {
    presentation.visibleFields = visibleFields;
  }
  let presentationSections = buildClientReviewSectionsFromPresentation(presentation);

  const candidateExtra =
    cRaw?.extraData && typeof cRaw.extraData === 'object' && !Array.isArray(cRaw.extraData)
      ? cRaw.extraData
      : {};
  const saasaBag = readSaasaCvAnnotationBag(candidateExtra);
  const saasaCvUrl = cvShareMode === 'saasa'
    ? await resolveSaasaCvShareUrl(cRaw, candidateFiles, submissionSnapshot?.saasaCvUrl)
    : '';
  const saasaHasOverlays = saasaAnnotationHasOverlays(saasaBag);
  const saasaFullSnapshot = Boolean(saasaCvUrl) && saasaBag?.fullSnapshot === true;

  const resolvedResumeFileId =
    cvShareMode === 'original'
      ? String(resumeFileId || '').trim() || readCandidateResumeFileId(cRaw) || ''
      : '';
  const versionResumeUrl =
    cvShareMode === 'original' && resolvedResumeFileId
      ? await resolveSharedResumeFileUrl(
          interview.candidateId || cRaw?.id,
          resolvedResumeFileId,
          candidateFiles,
        )
      : '';
  const originalResumeUrl = String(
    versionResumeUrl ||
      c.resume ||
      c.resumeUrl ||
      submissionSnapshot?.resume ||
      '',
  ).trim();

  const saasaBaseResumeUrl = String(
    normalizeShareableFileUrl(saasaBag?.resumeUrl)
      || c.resume
      || c.resumeUrl
      || '',
  ).trim();
  const saasaBaseForComposite = urlsLookLikeSameFile(saasaBaseResumeUrl, saasaCvUrl)
    ? String(c.resume || c.resumeUrl || '').trim()
    : saasaBaseResumeUrl;

  let candidateForClient;
  if (cvShareMode === 'saasa') {
    // The file sent to the client is the saved HRYantra CV. Do not substitute the original resume.
    candidateForClient = {
      ...baseCandidate,
      resume: saasaCvUrl || '',
    };
  } else if (cvShareMode === 'original') {
    // Original CV link mode - still show tenant profile fields in table/comparative.
    candidateForClient = {
      ...baseCandidate,
      resume: originalResumeUrl || baseCandidate.resume,
    };
  } else {
    candidateForClient = {
      ...baseCandidate,
      resume: '',
    };
  }

  const resolvedMatchScore =
    visibleFields && visibleFields.candidateScore === false
      ? null
      : Number.isFinite(Number(matchScore ?? interview.matchScore))
        ? Math.round(Number(matchScore ?? interview.matchScore))
        : null;
  presentationSections = hydrateClientReviewSections(presentationSections, {
    candidate: candidateForClient,
    matchScore: resolvedMatchScore,
  });
  candidateForClient = applyVisibleFieldsToClientCandidate(candidateForClient, visibleFields);

  const cvEditorPreview =
    cvShareMode === 'edited'
      ? buildCvEditorPreviewFromCandidate(c, jobTitle)
      : null;

  const sharedResumeUrl =
    cvShareMode === 'saasa'
      ? saasaCvUrl
      : cvShareMode === 'original'
        ? originalResumeUrl
        : String(c.resume || c.resumeUrl || submissionSnapshot?.resume || '').trim();
  const saasaCvPreview = cvShareMode === 'saasa'
    ? {
        hasExport: Boolean(saasaCvUrl),
        fullSnapshot: saasaFullSnapshot,
        hasOverlays: saasaHasOverlays,
        baseResumeUrl: saasaBaseForComposite || null,
        items: Array.isArray(saasaBag?.items) ? saasaBag.items : [],
        companyLogo: saasaBag?.companyLogo || null,
        documentHtml: saasaBag?.documentHtml || null,
        pdfTextLayerHtml: Array.isArray(saasaBag?.pdfTextLayerHtml) ? saasaBag.pdfTextLayerHtml : null,
      }
    : null;
  // CV text often has location/contact even when profile fields were left blank at submit.
  candidateForClient = enrichClientReviewCandidateFromCv(
    candidateForClient,
    saasaCvPreview?.pdfTextLayerHtml,
  );
  presentationSections = hydrateClientReviewSections(presentationSections, {
    candidate: candidateForClient,
    matchScore: resolvedMatchScore,
  });
  presentationSections = attachSharedResumeToClientReviewSections(
    presentationSections,
    sharedResumeUrl,
  );

  const payload = {
    matchId: matchId || interview.id,
    interviewId: interview.id,
    submissionType,
    cvShareMode,
    resumeFileId: resolvedResumeFileId || null,
    offerLetterUrl: offerLetterFile?.fileUrl || null,
    candidate: candidateForClient,
    presentationSections,
    visibleFields: visibleFields || null,
    tableColumns,
    cvEditorPreview,
    saasaCvPreview,
    saasaCvFileUrl: saasaCvUrl || '',
    saasaCvBaseUrl: saasaBaseForComposite || '',
    sharedResumeUrl: sharedResumeUrl.startsWith('http') ? sharedResumeUrl : null,
    job: {
      title: interview.job?.title || '',
    },
    client: {
      companyName: interview.client?.companyName || '',
    },
    interviewFeedback: (interview.feedbackEntries || []).map((entry) => ({
      id: entry.id,
      interviewerName: entry.interviewer?.name || 'Interviewer',
      submittedAt: entry.createdAt,
      recommendation: entry.recommendation || '',
      comments: entry.comments || '',
      strengths: entry.strengths || '',
      weakness: entry.weakness || '',
      overallScore: entry.overallScore ?? null,
    })),
    matchScore: resolvedMatchScore,
    recruiterNotes: sanitizeRecruiterNotes(recruiterNotes || interview.notes || ''),
    candidateFiles: mapCandidateFilesForClient(candidateFiles),
    pipelineStages: Array.isArray(pipelineStages) && pipelineStages.length
      ? pipelineStages
      : defaultClientPipelineStageChoices(),
    clientMarkedStage: String(clientMarkedStage || '').trim() || null,
  };

  return applyTrackerOptionsToReviewPayload(
    payload,
    normalizeClientTrackerOptions(trackerOptions),
  );
}

const attachMeetingLink = async (interview, platformOverride) => {
  const platform = platformOverride || interview.platform;
  if (!isOnlineInterviewMode(interview.mode) || !platform) {
    return { interview, meetingLinkError: null };
  }
  // Keep an existing Meet/Zoom URL from the scheduler; only auto-generate when missing.
  if (String(interview.meetingLink || '').trim()) {
    return { interview, meetingLinkError: null };
  }

  const panelEmails = (interview.panel || [])
    .map((member) => member?.user?.email)
    .filter(Boolean);
  const candidateName = `${interview.candidate.firstName} ${interview.candidate.lastName}`.trim();

  const meetingResult = await generateMeetingLink(platform, {
    id: interview.id,
    date: interview.scheduledAt,
    duration: interview.duration,
    timezone: interview.timezone || 'UTC',
    candidateName,
    jobTitle: interview.job.title,
    panelEmails,
    notes: interview.notes,
  });

  if (!meetingResult.meetingLink) {
    return { interview, meetingLinkError: meetingResult.error || 'Meeting link generation failed' };
  }

  const updated = await prisma.interview.update({
    where: { id: interview.id },
    data: {
      meetingLink: meetingResult.meetingLink,
      platform,
    },
    include: interviewInclude,
  });

  return { interview: updated, meetingLinkError: null };
};

const buildInterviewAssignmentScope = (req) => {
  if (canViewAllAssignments(req) || !req?.user?.id) return null;
  return {
    OR: [
      { interviewerId: req.user.id },
      { createdById: req.user.id },
      { panel: { some: { userId: req.user.id } } },
    ],
  };
};

const INTERVIEW_ORG_SCOPE_OPTIONS = {
  orgUnitField: null,
  assignedToIdField: 'interviewerId',
  createdByField: 'createdById',
  extraHasField: 'panelIds',
};

async function applyInterviewOrgScope(where, req) {
  return mergeOrgCompanyListScope(where, req, INTERVIEW_ORG_SCOPE_OPTIONS);
}

export const interviewService = {
  interviewInclude,

  async list(query, req = null) {
    const slim = Boolean(env.INTERVIEWS_SLIM_ENABLED);
    const t0 = Date.now();
    const {
      page = 1,
      limit = 10,
      status,
      round,
      mode,
      interviewerId,
      candidateId,
      jobId,
      companyId,
      clientId,
      dateFrom,
      dateTo,
      search,
      ids,
    } = query;

    const where = {};
    const resolvedClientId = companyId || clientId;

    if (status) where.status = status;
    if (round) where.round = round;
    if (mode) where.mode = normalizeMode(mode);
    if (candidateId) where.candidateId = candidateId;
    if (jobId) where.jobId = jobId;
    if (resolvedClientId) where.clientId = resolvedClientId;
    if (interviewerId) {
      where.OR = [{ interviewerId }, { panel: { some: { userId: interviewerId } } }];
    }
    if (dateFrom || dateTo) {
      where.scheduledAt = {};
      if (dateFrom) where.scheduledAt.gte = new Date(dateFrom);
      if (dateTo) where.scheduledAt.lte = new Date(dateTo);
    }
    if (search) {
      const candidateSearch = buildTokenAndSearchWhere(search, (escaped) => [
        { firstName: { contains: escaped, mode: 'insensitive' } },
        { lastName: { contains: escaped, mode: 'insensitive' } },
        { email: { contains: escaped, mode: 'insensitive' } },
      ]);
      if (candidateSearch) {
        where.candidate = { is: candidateSearch };
      }
    }
    if (ids) {
      const idList = String(ids)
        .split(',')
        .map((value) => value.trim())
        .filter((value) => /^[a-fA-F0-9]{24}$/.test(value));
      if (idList.length) {
        where.id = { in: idList };
      }
    }

    const assignmentScope = buildInterviewAssignmentScope(req);
    let scopedWhere = assignmentScope ? { AND: [where, assignmentScope] } : where;
    scopedWhere = await applyInterviewOrgScope(scopedWhere, req);

    const skip = Math.max(0, (Math.max(1, Number(page) || 1) - 1) * Math.min(100, Math.max(1, Number(limit) || 10)));
    const takeLimit = Math.min(100, Math.max(1, Number(limit) || 10));

    // Orphan safety without unbounded ID scan: validate FKs only inside a bounded window,
    // then page from that window. Exact total uses DB count on the scoped where.
    const ORPHAN_SCAN_MAX = Math.min(
      5000,
      Math.max(200, Number(process.env.INTERVIEW_LIST_ORPHAN_SCAN_MAX || 2500) || 2500),
    );
    const scanTake = Math.min(ORPHAN_SCAN_MAX, Math.max(skip + takeLimit, (skip + takeLimit) * 2));

    const leanMatches = await prisma.interview.findMany({
      where: scopedWhere,
      select: { id: true, jobId: true, clientId: true, candidateId: true },
      orderBy: [{ updatedAt: 'desc' }, { scheduledAt: 'desc' }],
      take: scanTake,
    });

    const requestedJobIds = [...new Set(leanMatches.map((row) => row.jobId).filter(Boolean))];
    const requestedClientIds = [...new Set(leanMatches.map((row) => row.clientId).filter(Boolean))];
    const requestedCandidateIds = [...new Set(leanMatches.map((row) => row.candidateId).filter(Boolean))];

    const [existingJobs, existingClients, existingCandidates, totalRaw] = await Promise.all([
      requestedJobIds.length
        ? prisma.job.findMany({ where: { id: { in: requestedJobIds } }, select: { id: true } })
        : Promise.resolve([]),
      requestedClientIds.length
        ? prisma.client.findMany({ where: { id: { in: requestedClientIds } }, select: { id: true } })
        : Promise.resolve([]),
      requestedCandidateIds.length
        ? prisma.candidate.findMany({ where: { id: { in: requestedCandidateIds } }, select: { id: true } })
        : Promise.resolve([]),
      prisma.interview.count({ where: scopedWhere }),
    ]);

    const validJobIds = new Set(existingJobs.map((row) => row.id));
    const validClientIds = new Set(existingClients.map((row) => row.id));
    const validCandidateIds = new Set(existingCandidates.map((row) => row.id));

    const validInterviewIds = leanMatches
      .filter(
        (row) =>
          (!row.jobId || validJobIds.has(row.jobId)) &&
          (!row.clientId || validClientIds.has(row.clientId)) &&
          (!row.candidateId || validCandidateIds.has(row.candidateId))
      )
      .map((row) => row.id);

    const pageIds =
      skip < validInterviewIds.length
        ? validInterviewIds.slice(skip, skip + takeLimit)
        : [];
    const finalWhere = pageIds.length ? { id: { in: pageIds } } : { id: { in: [] } };
    const total = totalRaw;

    const listInclude = slim ? interviewListInclude : interviewInclude;
    const [data, kpis] = await Promise.all([
      pageIds.length
        ? prisma.interview.findMany({
            where: finalWhere,
            include: listInclude,
            orderBy: [{ updatedAt: 'desc' }, { scheduledAt: 'desc' }],
          }).catch(async (err) => {
            // Orphaned panel/feedback/note/activity user FKs make required includes throw.
            console.warn('[interview.list] include failed, retrying without nested people', err?.message || err);
            return prisma.interview.findMany({
              where: finalWhere,
              include: interviewListInclude,
              orderBy: [{ updatedAt: 'desc' }, { scheduledAt: 'desc' }],
            });
          })
        : Promise.resolve([]),
      validInterviewIds.length
        ? countKpis({ id: { in: validInterviewIds } })
        : Promise.resolve({
            todayCount: 0,
            upcomingCount: 0,
            pendingFeedbackCount: 0,
            completedCount: 0,
          }),
    ]);

    // Preserve page order from validated window.
    if (pageIds.length && Array.isArray(data) && data.length) {
      const order = new Map(pageIds.map((id, index) => [id, index]));
      data.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    }

    const withAudit = slim
      ? data.map((row) => ({ ...row, auditMeta: buildAuditMeta(row) }))
      : await prepareListWithAuditMeta(data, ENTITY_TYPES.INTERVIEW);

    console.info(
      `[interviews.list] slim=${slim ? 1 : 0} page=${Math.max(1, Number(page) || 1)} limit=${takeLimit} fetched=${withAudit.length} total=${total} totalMs=${Date.now() - t0}`,
    );

    return {
      data: withAudit,
      total,
      page: Math.max(1, Number(page) || 1),
      totalPages: Math.ceil(total / takeLimit) || 1,
      kpis,
    };
  },

  async getById(id, req = null) {
    const assignmentScope = buildInterviewAssignmentScope(req);
    let interviewWhere = assignmentScope ? { AND: [{ id }, assignmentScope] } : { id };
    interviewWhere = await applyInterviewOrgScope(interviewWhere, req);
    const interview = await prisma.interview.findFirst({
      where: interviewWhere,
      include: interviewInclude,
    });
    if (!interview) {
      throw new Error('Interview not found');
    }
    const withAudit = await attachAuditMetaToEntity(interview, ENTITY_TYPES.INTERVIEW);
    const viewerUserId = req?.user?.id || null;
    if (viewerUserId && Array.isArray(withAudit.activityLogs)) {
      withAudit.activityLogs = await filterInterviewUserRowsForViewer(
        viewerUserId,
        withAudit.activityLogs,
        'userId',
      );
    }
    return withAudit;
  },

  async create(payload, user, req = null) {
    const clientId = payload.clientId || payload.companyId;
    // The candidate picker on the CRM merges portal + tenant rows. If the chosen candidate
    // only exists on the portal side, `getCandidateOrThrow` will materialize it into the
    // tenant on demand (same path used by candidate routes) instead of failing with 400.
    const panelUserIds = Array.isArray(payload.panelUserIds) ? payload.panelUserIds.filter(Boolean) : [];
    const [candidate, job, client, panelUsers] = await Promise.all([
      getCandidateOrThrow(payload.candidateId).catch(() => null),
      prisma.job.findUnique({ where: { id: payload.jobId } }),
      prisma.client.findUnique({ where: { id: clientId } }),
      getPanelUsers(panelUserIds),
    ]);

    if (!candidate) throw new Error('Candidate not found');
    if (!job) throw new Error('Job not found');
    if (!client) throw new Error('Client not found');
    if (job.clientId !== client.id) throw new Error('Job does not belong to the provided client');
    if (panelUsers.length !== panelUserIds.length) throw new Error('One or more panel users were not found');
    if (user?.id) {
      for (const panelUserId of panelUserIds) {
        await assertCanAssignCrm(user.id, panelUserId, { req, modules: ['Interviews'] });
      }
    }

    const scheduledAt = buildInterviewDateTime(payload.date);
    const leadInterviewerId = panelUserIds[0] || null;

    await assertNoInterviewerScheduleConflicts(prisma, {
      interviewerIds: panelUserIds,
      scheduledAt,
      durationMinutes: payload.duration,
    });

    const created = await prisma.$transaction(async (tx) => {
      const interview = await tx.interview.create({
        data: {
          candidateId: candidate.id,
          jobId: job.id,
          clientId: client.id,
          interviewerId: leadInterviewerId,
          createdById: user.id,
          scheduledAt,
          duration: payload.duration,
          round: payload.round,
          type: payload.type,
          mode: normalizeMode(payload.mode),
          platform: payload.meetingPlatform || null,
          timezone: payload.timezone || 'Asia/Kolkata',
          location: normalizeMode(payload.mode) === 'OFFLINE' ? payload.location || null : null,
          meetingLink: String(payload.meetingLink || '').trim() || null,
          notes: payload.notes || null,
          status: 'SCHEDULED',
          panelIds: panelUserIds,
        },
      });

      if (panelUserIds.length) {
        await tx.interviewPanel.createMany({
          data: panelUserIds.map((userId) => ({
            interviewId: interview.id,
            userId,
            role: payload.panelRoles?.[userId] || 'TECHNICAL',
          })),
        });
      }

      await logActivity(tx, {
        interviewId: interview.id,
        action: INTERVIEW_ACTIVITY_ACTIONS.SCHEDULED,
        userId: user.id,
        metadata: {
          round: payload.round,
          mode: payload.mode,
          date: scheduledAt.toISOString(),
        },
      });

      return { id: interview.id };
    });

    let result = await getInterviewWithInclude(created.id);
    if (!result) {
      throw new Error('Interview not found after creation');
    }
    let meetingLinkError = null;

    if (isOnlineInterviewMode(payload.mode) || isOnlineInterviewMode(result.mode)) {
      const meetingResult = await attachMeetingLink(result, payload.meetingPlatform);
      result = meetingResult.interview;
      meetingLinkError = meetingResult.meetingLinkError;
    }

    // Move the candidate to the Interviewing stage on the CRM tenant AND mirror the change
    // to the job-portal application (status ? INTERVIEW) and portal candidate row. Without
    // this the candidate keeps showing "Applied" on /candidate and `/applications` even
    // though an interview has been scheduled. updateCandidateStage handles both DBs.
    try {
      const interviewerNames = Array.isArray(result.panel)
        ? result.panel
            .map((member) => {
              const u = member?.user || {};
              return [u.firstName, u.lastName].filter(Boolean).join(' ').trim();
            })
            .filter(Boolean)
        : [];
      await updateCandidateStage({
        candidateId: candidate.id,
        jobId: job.id,
        stage: PIPELINE_STAGES.INTERVIEW,
        performedById: user.id,
        skipStageActivity: true,
        metadata: {
          scheduledAt: scheduledAt.toISOString(),
          interviewTitle: humanizePortalInterviewRoundLabel(payload.round) || payload.round || payload.type,
          type: payload.type,
          mode: payload.mode,
          locationLine: normalizeMode(payload.mode) === 'OFFLINE' ? payload.location || null : null,
          meetingLink: result.meetingLink || null,
          interviewerNames,
          recruiterName: [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || null,
        },
      });
      const refreshedAfterStage = await getInterviewWithInclude(result.id);
      if (refreshedAfterStage) {
        result = refreshedAfterStage;
      }
    } catch (stageError) {
      // Stage sync should never block the interview creation. Log and continue so the
      // recruiter still gets the success response and the meeting/email flow runs.
      console.warn(
        '[interview.create] candidate stage sync failed:',
        stageError?.message || stageError,
      );
    }

    if (payload.sendEmailNotification) {
      await sendInterviewScheduled(result.candidate, result, result.panel);
    }

    void notifyInterviewScheduleChange({
      event: 'scheduled',
      portalCandidateId: candidate.id,
      candidateName:
        `${result.candidate?.firstName || ''} ${result.candidate?.lastName || ''}`.trim() ||
        result.candidate?.email ||
        'Candidate',
      jobTitle: result.job?.title || 'a role',
      jobId: result.job?.id || job.id,
      interviewId: result.id,
      scheduledAt,
      mode: payload.mode,
      meetingLink: result.meetingLink || null,
      schedulerUserId: user?.id || null,
      panelUserIds: (result.panel || [])
        .map((member) => member?.userId || member?.user?.id)
        .filter(Boolean),
    });

    const interviewCandidateName =
      `${result.candidate?.firstName || ''} ${result.candidate?.lastName || ''}`.trim() ||
      result.candidate?.email ||
      'Candidate';
    queueAiEntryRecommendation({
      entityType: 'INTERVIEW',
      entityId: result.id,
      entityLabel: `${interviewCandidateName} - ${result.job?.title || job.title}`,
      snapshot: buildEntitySnapshot('INTERVIEW', result),
      recipientUserId: result.interviewerId || user?.id,
      actorUserId: user?.id,
      trigger: 'create',
    });

    return {
      ...result,
      meetingLinkError,
    };
  },

  async update(id, payload, user, req = null) {
    const current = await getInterviewOrThrow(id);

    const nextCandidateId = payload.candidateId || current.candidate.id;
    const nextJobId = payload.jobId || current.job.id;

    // Same portal?tenant fallback as create() - needed when the recruiter swaps the candidate
    // on an existing interview to one that came from the job portal merged list.
    const [candidate, job, explicitClient, panelUsers] = await Promise.all([
      payload.candidateId
        ? getCandidateOrThrow(nextCandidateId).catch(() => null)
        : Promise.resolve(current.candidate),
      payload.jobId ? prisma.job.findUnique({ where: { id: nextJobId } }) : Promise.resolve(current.job),
      payload.clientId ? prisma.client.findUnique({ where: { id: payload.clientId } }) : Promise.resolve(null),
      payload.panelUserIds ? getPanelUsers(payload.panelUserIds) : Promise.resolve(current.panel.map((member) => member.user)),
    ]);

    const client = payload.clientId
      ? explicitClient
      : payload.jobId
        ? await prisma.client.findUnique({ where: { id: job.clientId } })
        : current.client;

    if (payload.candidateId && !candidate) throw new Error('Candidate not found');
    if (payload.jobId && !job) throw new Error('Job not found');
    if (payload.clientId && !client) throw new Error('Client not found');
    if (job.clientId !== client.id) throw new Error('Job does not belong to the provided client');
    if (payload.panelUserIds && panelUsers.length !== payload.panelUserIds.length) {
      throw new Error('One or more panel users were not found');
    }
    if (user?.id && Array.isArray(payload.panelUserIds)) {
      const previousPanelIds = new Set(
        (current.panel || [])
          .map((member) => String(member.userId || member.user?.id || '').trim())
          .filter(Boolean),
      );
      for (const panelUserId of payload.panelUserIds) {
        const nextId = String(panelUserId || '').trim();
        if (nextId && !previousPanelIds.has(nextId)) {
          await assertCanAssignCrm(user.id, nextId, { req, modules: ['Interviews'] });
        }
      }
    }

    const nextClientId = client.id;

    const updateData = {};
    if (payload.candidateId !== undefined) updateData.candidateId = nextCandidateId;
    if (payload.jobId !== undefined) updateData.jobId = nextJobId;
    if (payload.clientId !== undefined || payload.jobId !== undefined) updateData.clientId = nextClientId;
    if (payload.round !== undefined) updateData.round = payload.round;
    if (payload.type !== undefined) updateData.type = payload.type;
    if (payload.mode !== undefined) updateData.mode = normalizeMode(payload.mode);
    if (payload.date !== undefined) updateData.scheduledAt = buildInterviewDateTime(payload.date);
    if (payload.duration !== undefined) updateData.duration = payload.duration;
    if (payload.timezone !== undefined) updateData.timezone = payload.timezone;
    if (payload.meetingPlatform !== undefined) updateData.platform = payload.meetingPlatform;
    if (payload.meetingLink !== undefined) {
      updateData.meetingLink = String(payload.meetingLink || '').trim() || null;
    }
    if (payload.location !== undefined) updateData.location = payload.location;
    if (payload.notes !== undefined) updateData.notes = payload.notes;
    if (payload.status !== undefined) updateData.status = payload.status;
    if (payload.panelUserIds !== undefined) {
      updateData.panelIds = payload.panelUserIds;
      updateData.interviewerId = payload.panelUserIds[0] || null;
    }

    const nextScheduledAt =
      updateData.scheduledAt !== undefined ? updateData.scheduledAt : current.scheduledAt;
    const nextDuration =
      updateData.duration !== undefined ? updateData.duration : current.duration;
    const nextPanelIds =
      updateData.panelIds !== undefined
        ? updateData.panelIds
        : current.panelIds?.length
          ? current.panelIds
          : (current.panel || []).map((member) => member.userId || member.user?.id).filter(Boolean);

    const scheduleTouched =
      payload.date !== undefined ||
      payload.duration !== undefined ||
      payload.panelUserIds !== undefined;

    if (scheduleTouched) {
      await assertNoInterviewerScheduleConflicts(prisma, {
        interviewerIds: nextPanelIds,
        scheduledAt: nextScheduledAt,
        durationMinutes: nextDuration,
        excludeInterviewId: id,
      });
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.interview.update({
        where: { id },
        data: updateData,
      });

      if (payload.panelUserIds) {
        await tx.interviewPanel.deleteMany({ where: { interviewId: id } });
        if (payload.panelUserIds.length) {
          await tx.interviewPanel.createMany({
            data: payload.panelUserIds.map((userId) => ({
              interviewId: id,
              userId,
              role: payload.panelRoles?.[userId] || 'TECHNICAL',
            })),
          });
        }
      }

      await logActivity(tx, {
        interviewId: id,
        action: INTERVIEW_ACTIVITY_ACTIONS.STATUS_UPDATED,
        userId: user.id,
        metadata: payload,
      });

      return { id };
    });

    const refreshed = await getInterviewWithInclude(updated.id);
    if (!refreshed) {
      throw new Error('Interview not found after update');
    }

    const interviewCandidateName =
      `${refreshed.candidate?.firstName || ''} ${refreshed.candidate?.lastName || ''}`.trim() ||
      refreshed.candidate?.email ||
      'Candidate';
    queueAiEntryRecommendation({
      entityType: 'INTERVIEW',
      entityId: refreshed.id,
      entityLabel: `${interviewCandidateName} - ${refreshed.job?.title || 'Interview'}`,
      snapshot: buildEntitySnapshot('INTERVIEW', refreshed),
      recipientUserId: refreshed.interviewerId || user?.id,
      actorUserId: user?.id,
      trigger: 'update',
    });

    return refreshed;
  },

  async softDelete(id, user) {
    const interview = await prisma.interview.update({
      where: { id },
      data: { status: 'CANCELLED' },
      include: interviewInclude,
    });

    await logActivity(prisma, {
      interviewId: id,
      action: INTERVIEW_ACTIVITY_ACTIONS.CANCELLED,
      userId: user.id,
      metadata: { softDeleted: true },
    });

    try {
      const recipientIds = [
        interview.interviewerId,
        interview.createdById,
        ...(interview.panelIds || []),
      ];
      await notifyInterviewCancelled({
        interview,
        candidate: interview.candidate,
        job: interview.job,
        recipientUserIds: recipientIds,
        reason: 'Interview cancelled',
        performedById: user.id,
      });
    } catch (alertErr) {
      console.warn('[interview.softDelete] alert failed:', alertErr?.message || alertErr);
    }

    return interview;
  },

  async reschedule(id, payload, user) {
    const current = await getInterviewOrThrow(id);
    const nextDate = buildInterviewDateTime(payload.newDate, payload.newTime);

    const panelIds =
      current.panelIds?.length
        ? current.panelIds
        : (current.panel || []).map((member) => member.userId || member.user?.id).filter(Boolean);

    await assertNoInterviewerScheduleConflicts(prisma, {
      interviewerIds: panelIds.length ? panelIds : [current.interviewerId].filter(Boolean),
      scheduledAt: nextDate,
      durationMinutes: current.duration,
      excludeInterviewId: id,
    });

    let updated = await updateInterviewWithRsvp(prisma, {
      id,
      data: {
        scheduledAt: nextDate,
        status: 'RESCHEDULED',
        notes: appendInterviewNote(
          payload.reason || current.notes,
          `Recruiter reproposed interview time on ${new Date().toISOString()}`,
        ),
        rsvp: buildClearedRsvp('REPROPOSED'),
      },
      include: interviewInclude,
    });

    let meetingLinkError = null;
    if (isOnlineInterviewMode(updated.mode) && updated.platform) {
      const meetingResult = await attachMeetingLink(updated, updated.platform);
      updated = meetingResult.interview;
      meetingLinkError = meetingResult.meetingLinkError;
    }

    await logActivity(prisma, {
      interviewId: id,
      action: INTERVIEW_ACTIVITY_ACTIONS.RESCHEDULED,
      userId: user.id,
      metadata: {
        oldDate: current.scheduledAt,
        newDate: nextDate,
        reason: payload.reason,
        meetingLinkError,
      },
    });

    if (payload.notifyCandidate || payload.notifyInterviewer) {
      await sendInterviewRescheduled(
        updated.candidate,
        updated,
        current.scheduledAt,
        updated.panel,
        {
          notifyCandidate: payload.notifyCandidate,
          notifyInterviewer: payload.notifyInterviewer,
        }
      );
    }

    try {
      await updateCandidateStage({
        candidateId: updated.candidateId,
        jobId: updated.jobId,
        stage: PIPELINE_STAGES.INTERVIEW,
        performedById: user.id,
        skipStageActivity: true,
        metadata: {
          source: 'interview-rescheduled',
          scheduledAt: nextDate.toISOString(),
        },
      });
    } catch (stageErr) {
      console.warn('[interview.reschedule] stage sync failed:', stageErr?.message || stageErr);
    }

    void notifyInterviewScheduleChange({
      event: 'rescheduled',
      portalCandidateId: updated.candidateId,
      candidateName:
        `${updated.candidate?.firstName || ''} ${updated.candidate?.lastName || ''}`.trim() ||
        updated.candidate?.email ||
        'Candidate',
      jobTitle: updated.job?.title || 'a role',
      jobId: updated.jobId,
      interviewId: updated.id,
      scheduledAt: nextDate,
      previousScheduledAt: current.scheduledAt,
      mode: updated.mode,
      meetingLink: updated.meetingLink || null,
      schedulerUserId: user?.id || null,
      panelUserIds: (updated.panel || [])
        .map((member) => member?.userId || member?.user?.id)
        .filter(Boolean),
    });

    const interviewCandidateName =
      `${updated.candidate?.firstName || ''} ${updated.candidate?.lastName || ''}`.trim() ||
      updated.candidate?.email ||
      'Candidate';
    queueAiEntryRecommendation({
      entityType: 'INTERVIEW',
      entityId: updated.id,
      entityLabel: `${interviewCandidateName} - ${updated.job?.title || 'Interview'}`,
      snapshot: buildEntitySnapshot('INTERVIEW', updated),
      recipientUserId: updated.interviewerId || user?.id,
      actorUserId: user?.id,
      trigger: 'update',
    });

    return {
      ...updated,
      meetingLinkError,
    };
  },

  async acceptCandidateProposal(id, user, payload = {}) {
    const current = await getInterviewOrThrow(id);
    const proposal = resolveCandidateProposal(current, payload);

    const finalizeAcceptedInterview = async (interview, { oldDate, proposedAt, alreadyAccepted }) => {
      let updated = interview;
      let meetingLinkError = null;
      try {
        if (isOnlineInterviewMode(updated.mode) && updated.platform) {
          const meetingResult = await attachMeetingLink(updated, updated.platform);
          updated = meetingResult.interview;
          meetingLinkError = meetingResult.meetingLinkError;
        }
      } catch (meetErr) {
        meetingLinkError = meetErr?.message || 'Meeting link update failed';
        console.warn('[interview.acceptCandidateProposal] meeting link failed:', meetingLinkError);
      }

      if (!alreadyAccepted) {
        try {
          await logActivity(prisma, {
            interviewId: id,
            action: INTERVIEW_ACTIVITY_ACTIONS.PROPOSAL_ACCEPTED,
            userId: user.id,
            metadata: {
              oldDate,
              newDate: updated.scheduledAt,
              proposedAt,
            },
          });
        } catch (logErr) {
          console.warn('[interview.acceptCandidateProposal] activity log failed:', logErr?.message || logErr);
        }
      }

      let emailsSent = false;
      try {
        const mailResults = await sendInterviewConfirmed(updated.candidate, updated, updated.panel || []);
        emailsSent = Array.isArray(mailResults)
          ? mailResults.some((row) => row && row.skipped !== true)
          : Boolean(mailResults);
      } catch (mailErr) {
        console.warn('[interview.acceptCandidateProposal] mail failed:', mailErr?.message || mailErr);
      }

      if (!alreadyAccepted) {
        try {
          await updateCandidateStage({
            candidateId: updated.candidateId,
            jobId: updated.jobId,
            stage: PIPELINE_STAGES.INTERVIEW,
            performedById: user.id,
            skipStageActivity: true,
            metadata: {
              source: 'interview-proposal-accepted',
              scheduledAt: updated.scheduledAt,
            },
          });
        } catch (stageErr) {
          console.warn('[interview.acceptCandidateProposal] stage sync failed:', stageErr?.message || stageErr);
        }
      }

      return { ...updated, meetingLinkError, emailsSent };
    };

    if (!proposal?.at) {
      if (isProposalAlreadyAccepted(current)) {
        return finalizeAcceptedInterview(current, {
          oldDate: current.scheduledAt,
          proposedAt: current.scheduledAt,
          alreadyAccepted: true,
        });
      }
      throw Object.assign(new Error('This candidate has not proposed a new time'), { statusCode: 400 });
    }

    const nextDate = new Date(proposal.at);
    if (Number.isNaN(nextDate.getTime())) {
      throw Object.assign(new Error('The proposed time is invalid'), { statusCode: 400 });
    }

    const alreadyAtProposed =
      String(current.status || '').toUpperCase() === 'CONFIRMED' &&
      Math.abs(new Date(current.scheduledAt).getTime() - nextDate.getTime()) < 60 * 1000 &&
      !parseInterviewRescheduleProposal(current);

    if (alreadyAtProposed) {
      return finalizeAcceptedInterview(current, {
        oldDate: current.scheduledAt,
        proposedAt: proposal.at,
        alreadyAccepted: true,
      });
    }

    const panelIds =
      current.panelIds?.length
        ? current.panelIds
        : (current.panel || []).map((member) => member.userId || member.user?.id).filter(Boolean);

    await assertNoInterviewerScheduleConflicts(prisma, {
      interviewerIds: panelIds.length ? panelIds : [current.interviewerId].filter(Boolean),
      scheduledAt: nextDate,
      durationMinutes: current.duration,
      excludeInterviewId: id,
    });

    const label = formatProposedAtLabel(proposal.at, proposal.timezone || current.timezone);
    const updated = await updateInterviewWithRsvp(prisma, {
      id,
      data: {
        scheduledAt: nextDate,
        timezone: proposal.timezone || current.timezone,
        status: 'CONFIRMED',
        notes: appendInterviewNote(
          current.notes,
          `Recruiter accepted candidate proposed time ${label || proposal.at} on ${new Date().toISOString()}`,
        ),
        rsvp: buildClearedRsvp('ACCEPTED'),
      },
      include: interviewInclude,
    });

    return finalizeAcceptedInterview(updated, {
      oldDate: current.scheduledAt,
      proposedAt: proposal.at,
      alreadyAccepted: false,
    });
  },

  async rejectCandidateProposal(id, payload, user) {
    const current = await getInterviewOrThrow(id);
    const proposal = parseInterviewRescheduleProposal(current);
    if (!proposal?.at) {
      throw Object.assign(new Error('This candidate has not proposed a new time'), { statusCode: 400 });
    }
    const reason = String(payload?.reason || '').trim();
    const updated = await updateInterviewWithRsvp(prisma, {
      id,
      data: {
        notes: appendInterviewNote(
          current.notes,
          `Recruiter rejected candidate proposed time on ${new Date().toISOString()}${
            reason ? `: ${reason}` : ''
          }`,
        ),
        rsvp: buildClearedRsvp('REJECTED'),
      },
      include: interviewInclude,
    });

    await logActivity(prisma, {
      interviewId: id,
      action: INTERVIEW_ACTIVITY_ACTIONS.PROPOSAL_REJECTED,
      userId: user.id,
      metadata: { proposedAt: proposal.at, reason },
    });

    try {
      await sendInterviewProposalRejected(updated.candidate, updated, {
        proposedAt: proposal.at,
        reason,
      });
    } catch (mailErr) {
      console.warn('[interview.rejectCandidateProposal] mail failed:', mailErr?.message || mailErr);
    }

    return updated;
  },

  async cancel(id, payload, user) {
    const current = await getInterviewOrThrow(id);
    const updated = await prisma.interview.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        notes: payload.notes || payload.reason,
      },
      include: interviewInclude,
    });

    await logActivity(prisma, {
      interviewId: id,
      action: INTERVIEW_ACTIVITY_ACTIONS.CANCELLED,
      userId: user.id,
      metadata: {
        reason: payload.reason,
        notes: payload.notes,
      },
    });

    if (payload.notifyCandidate) {
      await sendInterviewCancelled(updated.candidate, updated);
    }

    try {
      const recipientIds = [
        updated.interviewerId,
        updated.createdById,
        ...(updated.panel || []).map((member) => member?.userId || member?.user?.id),
      ];
      await notifyInterviewCancelled({
        interview: updated,
        candidate: updated.candidate,
        job: updated.job,
        recipientUserIds: recipientIds,
        reason: payload.reason || payload.notes || 'Interview cancelled',
        performedById: user.id,
      });
    } catch (alertErr) {
      console.warn('[interview.cancel] CRM alert failed:', alertErr?.message || alertErr);
    }

    try {
      await syncApplicationInterviewCancelled(updated.candidateId, updated.jobId, {
        reason: payload.reason,
        notes: payload.notes,
        scheduledAt: current.scheduledAt,
      });
    } catch (portalErr) {
      console.warn('[interview.cancel] portal timeline sync failed:', portalErr?.message || portalErr);
    }

    if (payload.notifyCandidate) {
      void notifyInterviewCancelledForPortal({
        portalCandidateId: updated.candidateId,
        jobTitle: updated.job?.title || 'a role',
        jobId: updated.jobId,
        interviewId: updated.id,
        scheduledAt: current.scheduledAt,
        reason: payload.reason || payload.notes || null,
      });
    }

    return updated;
  },

  async markNoShow(id, payload, user) {
    const updated = await prisma.interview.update({
      where: { id },
      data: {
        status: 'NO_SHOW',
        notes: payload.notes || payload.reason,
      },
      include: interviewInclude,
    });

    await logActivity(prisma, {
      interviewId: id,
      action: INTERVIEW_ACTIVITY_ACTIONS.NO_SHOW_MARKED,
      userId: user.id,
      metadata: payload,
    });

    return updated;
  },

  async addPanelMember(id, payload, user, req = null) {
    await getInterviewOrThrow(id);
    if (user?.id && payload.userId) {
      await assertCanAssignCrm(user.id, payload.userId, { req, modules: ['Interviews'] });
    }
    const panelMember = await prisma.interviewPanel.create({
      data: {
        interviewId: id,
        userId: payload.userId,
        role: payload.role,
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
            role: true,
            department: true,
            phone: true,
          },
        },
        interview: true,
      },
    });

    const interview = await prisma.interview.findUnique({ where: { id } });
    const nextPanelIds = [...new Set([...(interview?.panelIds || []), payload.userId])];
    await prisma.interview.update({
      where: { id },
      data: {
        panelIds: nextPanelIds,
        interviewerId: interview?.interviewerId || payload.userId,
      },
    });

    await logActivity(prisma, {
      interviewId: id,
      action: INTERVIEW_ACTIVITY_ACTIONS.PANEL_MEMBER_ADDED,
      userId: user.id,
      metadata: {
        panelUserId: payload.userId,
        role: payload.role,
      },
    });

    return panelMember;
  },

  async removePanelMember(interviewId, panelId, user) {
    const existing = await prisma.interviewPanel.findUnique({
      where: { id: panelId },
    });

    if (!existing || existing.interviewId !== interviewId) {
      throw new Error('Panel member not found');
    }

    await prisma.interviewPanel.delete({
      where: { id: panelId },
    });

    const remaining = await prisma.interviewPanel.findMany({
      where: { interviewId },
      select: { userId: true },
    });

    await prisma.interview.update({
      where: { id: interviewId },
      data: {
        panelIds: remaining.map((item) => item.userId),
        interviewerId: remaining[0]?.userId || null,
      },
    });

    await logActivity(prisma, {
      interviewId,
      action: INTERVIEW_ACTIVITY_ACTIONS.PANEL_MEMBER_REMOVED,
      userId: user.id,
      metadata: { panelUserId: existing.userId },
    });

    return { success: true };
  },

  async listNotes(interviewId) {
    return prisma.interviewNote.findMany({
      where: { interviewId },
      include: {
        author: {
          select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  },

  async addNote(interviewId, note, user) {
    const created = await prisma.interviewNote.create({
      data: {
        interviewId,
        authorId: user.id,
        note,
      },
      include: {
        author: {
          select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
          },
        },
      },
    });

    await logActivity(prisma, {
      interviewId,
      action: INTERVIEW_ACTIVITY_ACTIONS.NOTE_ADDED,
      userId: user.id,
      metadata: { note },
    });

    return created;
  },

  async deleteNote(interviewId, noteId) {
    const note = await prisma.interviewNote.findUnique({ where: { id: noteId } });
    if (!note || note.interviewId !== interviewId) throw new Error('Interview note not found');

    await prisma.interviewNote.delete({ where: { id: noteId } });
    return { success: true };
  },

  async regenerateMeetingLink(interviewId, platform, user) {
    const interview = await getInterviewOrThrow(interviewId);
    const result = await attachMeetingLink(interview, platform);

    await logActivity(prisma, {
      interviewId,
      action: INTERVIEW_ACTIVITY_ACTIONS.MEETING_LINK_REGENERATED,
      userId: user.id,
      metadata: {
        platform,
        error: result.meetingLinkError,
      },
    });

    return {
      meetingLink: result.interview.meetingLink,
      error: result.meetingLinkError,
    };
  },

  async submitToClient(interviewId, payload, user) {
    return executeSubmitToClient(interviewId, payload, user, {
      getInterviewOrThrow,
      getClientRecipients,
      isDeliverableEmail,
      normalizeSubmissionType,
      inferSubmissionType,
      normalizeCvShareMode,
      readCandidateCvShareMode,
      readCandidateResumeFileId,
      normalizeClientTrackerOptions,
      persistCvSubmissionForCandidate,
      createClientReviewToken,
      toClientReviewUrl,
      sendMatchSubmissionEmail,
      mapInterviewCandidateForEmail,
      logActivity,
      INTERVIEW_ACTIVITY_ACTIONS,
      moveCandidateToSubmittedToClient,
    });
  },

  async getPublicClientReview(token, { maskStorage = true } = {}) {
    const access = await resolveClientReviewAccess(token);
    const decoded = access?.decoded;
    if (!decoded?.interviewId && !decoded?.matchId) {
      throw new Error('Invalid or expired review link');
    }
    const publicToken = access.publicToken || token;
    const tenantDbName = await resolveReviewTenant(decoded);
    const submissionType = normalizeSubmissionType(decoded?.submissionType) || 'GENERAL';
    const batchMatchIds = normalizeBatchMatchIds(decoded);
    const isBatchReview = !decoded.interviewId && batchMatchIds.length > 1;

    if (isBatchReview) {
      const payloads = await runWithTenantContext(tenantDbName, async () => {
        const liveDefaults = await loadLiveSubmitToClientDefaults();
        const liveVisibleFields = liveDefaults.fieldVisibility;
        const matches = await prisma.match.findMany({
          where: { id: { in: batchMatchIds } },
          include: matchClientReviewInclude,
        });
        const ordered = batchMatchIds
          .map((id) => matches.find((row) => row.id === id))
          .filter(Boolean);
        if (!ordered.length) {
          throw new Error('No candidates found for this review link');
        }

        return Promise.all(
          ordered.map(async (match) => {
            const interview = await buildSyntheticInterviewFromMatch(match);
            const [offerFile, files, pipelineStages] = await Promise.all([
              prisma.candidateFile.findFirst({
                where: { candidateId: match.candidateId, fileType: 'Offer' },
                orderBy: { uploadDate: 'desc' },
              }),
              loadCandidateFilesForReview(match.candidateId),
              loadClientPipelineStageChoices(match.jobId, match.candidate, decoded),
            ]);
            return serializeInterviewForClientReview(interview, {
              submissionType,
              cvShareMode: resolveReviewCvShareMode(match.candidate, decoded),
              resumeFileId: resolveReviewResumeFileId(match.candidate, decoded),
              offerLetterFile: offerFile,
              matchId: match.id,
              trackerOptions: resolveReviewTrackerOptions(match.candidate, decoded),
              candidateFiles: files,
              matchScore: match.score,
              recruiterNotes: match.notes,
              pipelineStages,
              clientMarkedStage: readLatestClientMarkedStage(match.candidate, {
                matchId: match.id,
                jobId: match.jobId,
              }),
              liveVisibleFields,
              liveTableColumns: liveDefaults.tableColumns,
            });
          }),
        );
      });

      const primaryMatchId = decoded.matchId || payloads[0]?.matchId;
      const active =
        payloads.find((row) => row.matchId === primaryMatchId) || payloads[0];

      const result = {
        ...active,
        activeMatchId: active.matchId,
        batchCandidates: payloads.map((detail) => ({
          matchId: detail.matchId,
          candidateName: detail.candidate?.name || 'Candidate',
          designation: detail.candidate?.designation || '',
          experience: detail.candidate?.experience ?? null,
          jobTitle: detail.job?.title || '',
          matchScore: detail.matchScore ?? null,
          clientMarkedStage: detail.clientMarkedStage || null,
          detail,
        })),
      };
      let exportWatermark = null;
      try {
        const { getPublicClientReviewExportWatermark } = await import(
          '../modules/setting/publicClientReviewWatermark.util.js'
        );
        exportWatermark = await runWithTenantContext(tenantDbName, () =>
          getPublicClientReviewExportWatermark(),
        );
      } catch (err) {
        console.warn(
          '[interview.service] public review watermark attach failed:',
          err?.message || err,
        );
      }
      const withWatermark = { ...result, exportWatermark };
      return maskStorage
        ? maskClientReviewStorageUrls(withWatermark, publicToken)
        : withWatermark;
    }

    const { interview, offerLetterFile, matchRow, candidateFiles, pipelineStages, liveVisibleFields, liveTableColumns } =
      await runWithTenantContext(tenantDbName, async () => {
        let iv = null;
        let matchRow = null;
        if (decoded.interviewId) {
          iv = await getInterviewOrThrow(decoded.interviewId);
        } else {
          matchRow = await prisma.match.findUnique({
            where: { id: decoded.matchId },
            include: matchClientReviewInclude,
          });
          if (!matchRow) throw new Error('Match not found');
          iv = await buildSyntheticInterviewFromMatch(matchRow);
        }

        const [offerFile, files, pipelineStages, liveDefaults] = await Promise.all([
          prisma.candidateFile.findFirst({
            where: { candidateId: iv.candidateId, fileType: 'Offer' },
            orderBy: { uploadDate: 'desc' },
          }),
          loadCandidateFilesForReview(iv.candidateId),
          loadClientPipelineStageChoices(iv.jobId, iv.candidate, decoded),
          loadLiveSubmitToClientDefaults(),
        ]);
        return {
          interview: iv,
          offerLetterFile: offerFile,
          matchRow,
          candidateFiles: files,
          pipelineStages,
          liveVisibleFields: liveDefaults.fieldVisibility,
          liveTableColumns: liveDefaults.tableColumns,
        };
      });

    const payload = await serializeInterviewForClientReview(interview, {
      submissionType,
      cvShareMode: resolveReviewCvShareMode(interview.candidate, decoded),
      resumeFileId: resolveReviewResumeFileId(interview.candidate, decoded),
      offerLetterFile,
      matchId: decoded.matchId || interview.id,
      trackerOptions: resolveReviewTrackerOptions(interview.candidate, decoded),
      candidateFiles,
      matchScore: matchRow?.score ?? interview.matchScore,
      recruiterNotes: matchRow?.notes || interview.notes,
      pipelineStages,
      clientMarkedStage: readLatestClientMarkedStage(interview.candidate, {
        matchId: decoded.matchId || matchRow?.id || null,
        jobId: interview.jobId,
      }),
      liveVisibleFields,
      liveTableColumns,
    });

    const result = {
      ...payload,
      activeMatchId: payload.matchId,
      batchCandidates: [
        {
          matchId: payload.matchId,
          candidateName: payload.candidate?.name || 'Candidate',
          designation: payload.candidate?.designation || '',
          experience: payload.candidate?.experience ?? null,
          jobTitle: payload.job?.title || '',
          matchScore: payload.matchScore ?? null,
          clientMarkedStage: payload.clientMarkedStage || null,
          detail: payload,
        },
      ],
    };
    let exportWatermark = null;
    try {
      const { getPublicClientReviewExportWatermark } = await import(
        '../modules/setting/publicClientReviewWatermark.util.js'
      );
      exportWatermark = await runWithTenantContext(tenantDbName, () =>
        getPublicClientReviewExportWatermark(),
      );
    } catch (err) {
      console.warn(
        '[interview.service] public review watermark attach failed:',
        err?.message || err,
      );
    }
    const withWatermark = { ...result, exportWatermark };
    return maskStorage
      ? maskClientReviewStorageUrls(withWatermark, publicToken)
      : withWatermark;
  },

  async streamPublicClientReviewAsset(
    token,
    { kind = 'resume', fileId = '', matchId = '', source = '', preview = false, stamp = false } = {},
  ) {
    const access = await resolveClientReviewAccess(token);
    const decoded = access?.decoded;
    if (!decoded?.interviewId && !decoded?.matchId) {
      throw new Error('Invalid or expired review link');
    }
    const tenantDbName = await resolveReviewTenant(decoded);

    const payload = await this.getPublicClientReview(token, { maskStorage: false });
    const detail = pickReviewDetailForAsset(payload, matchId);
    const tracker = normalizeClientTrackerOptions(detail?.trackerOptions);
    const assetKind = String(kind || 'resume').trim().toLowerCase();

    if (assetKind === 'resume') {
      if (!tracker.downloadResume) {
        throw new Error('Resume download is not enabled on this preview');
      }
      const wantBase = String(source || '').trim().toLowerCase() === 'base';
      const saasaFileUrl = String(detail?.saasaCvFileUrl || '').trim();
      const saasaBaseUrl = String(detail?.saasaCvBaseUrl || '').trim();
      const sourceUrl = String(
        detail?.cvShareMode === 'saasa'
          ? (wantBase ? saasaBaseUrl : saasaFileUrl)
          : (detail?.sharedResumeUrl || detail?.candidate?.resume || ''),
      ).trim();
      const loaded = await loadReviewAssetBuffer(sourceUrl);
      const resumeLabel =
        detail?.cvShareMode === 'saasa' && !wantBase ? 'HRYantra_CV' : 'Resume';
      const isDocx =
        loaded.contentType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
        /\.docx($|[?#])/i.test(sourceUrl);
      const isDoc =
        loaded.contentType === 'application/msword' ||
        /\.doc($|[?#])/i.test(sourceUrl);
      const fileExt = isDocx ? 'docx' : isDoc ? 'doc' : 'pdf';
      const baseName = safeDownloadFilename(
        `${detail?.candidate?.name || 'Candidate'}_${resumeLabel}.${fileExt}`,
      );
      // Never bake watermark into streamed resume bytes. Preview uses a fixed floating CSS
      // overlay (stays on screen while pages scroll). Downloads are stamped by the frontend
      // `/resume/file?download=1` route. Optional stamp=true keeps an escape hatch for API clients.
      if (preview || !stamp) {
        return { ...loaded, filename: baseName };
      }
      try {
        const { getPublicClientReviewExportWatermark } = await import(
          '../modules/setting/publicClientReviewWatermark.util.js'
        );
        const { stampPdfBufferWithExportWatermark } = await import(
          '../utils/stampPdfExportWatermark.js'
        );
        // Must run inside the review tenant — ALS from getPublicClientReview is gone after return.
        const watermark = await runWithTenantContext(tenantDbName, () =>
          getPublicClientReviewExportWatermark(),
        );
        const stamped = await stampPdfBufferWithExportWatermark(loaded.buffer, watermark);
        const didStamp =
          stamped !== loaded.buffer &&
          Buffer.isBuffer(stamped) &&
          stamped.subarray(0, 5).toString('utf8').startsWith('%PDF');
        return {
          ...loaded,
          buffer: stamped,
          contentType: didStamp ? 'application/pdf' : loaded.contentType,
          filename: didStamp
            ? baseName.replace(/\.[^.]+$/, '') + '.pdf'
            : baseName,
        };
      } catch (err) {
        console.warn(
          '[interview.service] resume watermark stamp failed:',
          err?.message || err,
        );
        return { ...loaded, filename: baseName };
      }
    }

    if (!tracker.downloadFiles && fileId !== 'offer') {
      throw new Error('File download is not enabled on this preview');
    }

    if (fileId === 'offer') {
      const sourceUrl = String(detail?.offerLetterUrl || '').trim();
      const loaded = await loadReviewAssetBuffer(sourceUrl);
      return { ...loaded, filename: safeDownloadFilename('Offer_letter.pdf') };
    }

    const file = (detail?.candidateFiles || []).find(
      (row) => String(row?.id || '') === String(fileId || ''),
    );
    if (!file) throw new Error('File not found');
    const loaded = await loadReviewAssetBuffer(file.fileUrl);
    return {
      ...loaded,
      filename: safeDownloadFilename(file.fileName || 'Document.pdf'),
    };
  },

  async submitPublicClientTag(token, payload, file = null) {
    const access = await resolveClientReviewAccess(token);
    const decoded = access?.decoded;
    if (!decoded?.interviewId && !decoded?.matchId) {
      throw new Error('Invalid or expired review link');
    }

    const tag = String(payload?.tag || '').trim();
    const comments = String(payload?.comments || '').trim();
    const requestedStage = String(payload?.stage || '').trim();
    const submissionType = normalizeSubmissionType(decoded?.submissionType) || 'GENERAL';

    const tenantDbName = await resolveReviewTenant(decoded);
    const result = await runWithTenantContext(tenantDbName, async () => {
      // Resolve whichever entity owns this token. The match path has no
      // interview row to update, so we keep the activity trail on the match
      // record + candidate file instead.
      let interview = null;
      let match = null;
      let candidateId;
      let jobId;
      let uploaderId = null;
      const batchMatchIds = normalizeBatchMatchIds(decoded);
      const requestedMatchId = String(payload?.matchId || '').trim();
      const effectiveMatchId =
        requestedMatchId && batchMatchIds.includes(requestedMatchId)
          ? requestedMatchId
          : decoded.matchId;

      if (decoded.interviewId) {
        interview = await getInterviewOrThrow(decoded.interviewId);
        candidateId = interview.candidateId;
        jobId = interview.jobId;
        uploaderId = interview.createdById || interview.interviewerId || null;
      } else {
        match = await prisma.match.findUnique({
          where: { id: effectiveMatchId },
          select: { id: true, candidateId: true, jobId: true, createdById: true, candidate: { select: { extraData: true } } },
        });
        if (!match) throw new Error('Match not found');
        candidateId = match.candidateId;
        jobId = match.jobId;
        uploaderId = match.createdById || null;
      }

      const trackerSource =
        interview?.candidate?.extraData || match?.candidate?.extraData || null;
      const trackerOptions = readClientTrackerOptionsFromExtraData(
        trackerSource,
        decoded?.trackerOptions,
      );
      const allowedStages = readAllowedClientStagesFromExtraData(
        trackerSource,
        decoded?.allowedClientStages,
      );

      const resolvedStage = trackerOptions.changeStage
        ? resolveClientRequestedStage(requestedStage, allowedStages)
        : null;
      const displayTag = resolvedStage?.label || tag;

      if (tag && !trackerOptions.addRemarks) {
        throw new Error('Sharing a decision is not enabled on this preview');
      }
      if (requestedStage && !trackerOptions.changeStage) {
        throw new Error('Changing stage is not enabled on this preview');
      }
      if (comments && !trackerOptions.addComments) {
        throw new Error('Adding comments is not enabled on this preview');
      }
      if (file && !trackerOptions.attachDocument && submissionType !== 'OFFER_CONFIRMATION') {
        throw new Error('Uploading a document is not enabled on this preview');
      }

      if (!displayTag && !file && !comments) {
        throw new Error(
          submissionType === 'OFFER_CONFIRMATION'
            ? 'Please attach the offer letter or pick a decision'
            : trackerOptions.changeStage
              ? 'Please pick a stage'
              : trackerOptions.addRemarks
                ? 'Tag is required'
                : 'Please add a comment or attach a document',
        );
      }
      if (trackerOptions.changeStage && !resolvedStage && !file) {
        throw new Error(
          submissionType === 'OFFER_CONFIRMATION'
            ? 'Please attach the offer letter or pick a stage'
            : 'Please pick a stage',
        );
      }
      if (trackerOptions.addRemarks && !tag && !trackerOptions.changeStage && !file) {
        throw new Error(
          submissionType === 'OFFER_CONFIRMATION'
            ? 'Please attach the offer letter or pick a decision'
            : 'Tag is required',
        );
      }

      let offerLetterUrl = null;
      let placementOfferAttached = false;
      if (file) {
        const fileUrl = `/uploads/interview-client-review/${file.filename}`;
        if (file.path) {
          await mirrorLocalUploadToS3({
            localPath: file.path,
            subdir: 'interview-client-review',
            originalFilename: file.originalname || file.filename,
            tenantDbName,
            contentType: 'application/pdf',
          });
        }
        // Tag the candidate file based on what stage of the funnel produced
        // it. Offer-confirmation uploads go in as 'Offer' so the Placements
        // tab can pick them up; everything else lands as a generic 'Other'
        // attachment that still appears on the candidate Documents tab.
        const candidateFileType =
          submissionType === 'OFFER_CONFIRMATION' ? 'Offer' : 'Other';

        const candidateFileUploaderId = await resolveCandidateFileUploaderId({
          uploaderId,
          candidateId,
          jobId,
        });
        if (!candidateFileUploaderId) {
          console.warn(
            '[interview.submitPublicClientTag] no uploader id - offer file saved on disk but not linked to candidate_files'
          );
        } else {
          try {
            await prisma.candidateFile.create({
              data: {
                candidateId,
                fileName: file.originalname || file.filename,
                fileType: candidateFileType,
                fileUrl,
                uploadedById: candidateFileUploaderId,
              },
            });
          } catch (candidateFileError) {
            console.warn(
              '[interview.submitPublicClientTag] candidate file persist failed:',
              candidateFileError?.message || candidateFileError
            );
          }
        }
        offerLetterUrl = fileUrl;

        // Only OFFER_CONFIRMATION uploads should attach to a placement -
        // earlier-stage submissions are review attachments, not the signed
        // offer. We still keep the candidate-file row so recruiters can see
        // the document on the candidate Documents tab regardless.
        if (submissionType === 'OFFER_CONFIRMATION') {
          try {
            const placement = await prisma.placement.findFirst({
              where: {
                candidateId,
                jobId,
                deletedAt: null,
              },
              orderBy: { createdAt: 'desc' },
              select: { id: true },
            });
            if (placement?.id) {
              // No native unique on (placementId, documentType); emulate
              // "replace" so the most recent client upload wins and the
              // Placements list reads exactly one OFFER_LETTER row.
              await prisma.placementDocument.deleteMany({
                where: { placementId: placement.id, documentType: 'OFFER_LETTER' },
              });
              await prisma.placementDocument.create({
                data: {
                  placementId: placement.id,
                  documentType: 'OFFER_LETTER',
                  fileUrl,
                  fileName: file.originalname || file.filename,
                  uploadedBy: candidateFileUploaderId || undefined,
                },
              });
              placementOfferAttached = true;
            }
          } catch (placementError) {
            console.warn(
              '[interview.submitPublicClientTag] placement document attach failed:',
              placementError?.message || placementError
            );
          }
        }
      }

      const noteParts = [];
      if (displayTag) noteParts.push(`[Client Tag] ${displayTag}${comments ? ` - ${comments}` : ''}`);
      if (file) {
        const uploadLabel =
          submissionType === 'OFFER_CONFIRMATION' ? 'Offer letter received' : 'Document received';
        noteParts.push(`[Client Upload] ${uploadLabel}: ${file.originalname || file.filename}`);
      }
      const noteAppend = noteParts.length ? `\n${noteParts.join('\n')}` : '';

      const reviewContext = await resolveClientReviewContext({ decoded, interview, jobId });

      let updatedRecordId = null;
      if (interview) {
        const updated = await prisma.interview.update({
          where: { id: interview.id },
          data: {
            notes: `${interview.notes || ''}${noteAppend}`.trim(),
          },
          include: interviewInclude,
        });
        updatedRecordId = updated.id;
      } else if (match) {
        updatedRecordId = match.id;
      }

      try {
        await persistCandidateClientReviewActivity({
          candidateId,
          jobId,
          matchId: match?.id || null,
          interviewId: interview?.id || null,
          uploaderId,
          submissionType,
          tag: displayTag,
          stage: resolvedStage?.label || '',
          comments,
          offerLetterUrl,
          file,
          clientName: reviewContext.clientName,
          clientId: reviewContext.clientId,
          jobTitle: reviewContext.jobTitle,
        });
      } catch (activityError) {
        console.warn(
          '[interview.submitPublicClientTag] client review activity log failed:',
          activityError?.message || activityError
        );
      }

      try {
        const recruiterId = match?.createdById || interview?.createdById || uploaderId;
        const interviewCandidateName =
          `${interview?.candidate?.firstName || ''} ${interview?.candidate?.lastName || ''}`.trim();
        let candidateName = interviewCandidateName;
        if (!candidateName) {
          const candidateRow = await prisma.candidate.findUnique({
            where: { id: candidateId },
            select: { firstName: true, lastName: true },
          });
          candidateName =
            `${candidateRow?.firstName || ''} ${candidateRow?.lastName || ''}`.trim() || 'Candidate';
        }
        await notifyMatchClientReviewCompleted({
          recruiterUserId: recruiterId,
          candidateName,
          jobTitle: reviewContext.jobTitle,
          clientName: reviewContext.clientName,
          tag: displayTag,
          candidateId,
          jobId,
        });
      } catch (alertErr) {
        console.warn('[interview.submitPublicClientTag] review alert failed:', alertErr?.message || alertErr);
      }

      // Sync client-chosen stage (including custom labels) into CRM pipeline +
      // Candidate.stage so Job Details ? Candidates shows the same stage.
      if (resolvedStage) {
        try {
          await updateCandidateStage({
            candidateId,
            jobId,
            stage: resolvedStage.stage,
            stageLabel: resolvedStage.label,
            performedById: uploaderId,
            skipStageActivity: true,
            metadata: {
              source: 'client-review',
              tag: displayTag || null,
              offerLetterUrl,
              matchId: match?.id || null,
              interviewId: interview?.id || null,
            },
          });
        } catch (stageError) {
          console.warn(
            '[interview.submitPublicClientTag] candidate stage sync failed:',
            stageError?.message || stageError
          );
        }
      } else if (submissionType === 'OFFER_CONFIRMATION' && file) {
        // Offer letter without an explicit stage still advances to OFFER.
        try {
          await updateCandidateStage({
            candidateId,
            jobId,
            stage: PIPELINE_STAGES.OFFER,
            performedById: uploaderId,
            skipStageActivity: true,
            metadata: {
              source: 'client-review',
              tag: tag || null,
              offerLetterUrl,
              matchId: match?.id || null,
              interviewId: interview?.id || null,
            },
          });
        } catch (stageError) {
          console.warn(
            '[interview.submitPublicClientTag] candidate stage sync failed:',
            stageError?.message || stageError
          );
        }
      }

      // For final-offer submissions, mirror the offer letter onto the candidate's
      // portal Application so they get a "View / Download offer letter" button.
      if (submissionType === 'OFFER_CONFIRMATION' && file && offerLetterUrl) {
        try {
          await syncApplicationOfferLetter(candidateId, jobId, {
            fileUrl: offerLetterUrl,
            fileName: file.originalname || file.filename,
          });
        } catch (offerSyncError) {
          console.warn(
            '[interview.submitPublicClientTag] portal offer letter sync failed:',
            offerSyncError?.message || offerSyncError
          );
        }
      }

      return { updatedRecordId, offerLetterUrl, placementOfferAttached, displayTag, stageLabel: resolvedStage?.label || null };
    });

    return {
      success: true,
      tag: result.displayTag || tag,
      stage: result.stageLabel || null,
      interviewId: result.updatedRecordId,
      offerLetterUrl: result.offerLetterUrl,
      placementOfferAttached: result.placementOfferAttached,
    };
  },

  async getInterviewClientReviewContext(interviewId) {
    const interview = await getInterviewOrThrow(interviewId);
    const submissionType =
      inferSubmissionTypeFromNotes(interview.notes) ||
      inferSubmissionType(interview) ||
      'GENERAL';
    const cvShareMode = readCandidateCvShareMode(interview.candidate) || 'edited';

    const [offerLetterFile, candidateFiles, matchReviewActivities, pipelineStages] = await Promise.all([
      prisma.candidateFile.findFirst({
        where: { candidateId: interview.candidateId, fileType: 'Offer' },
        orderBy: { uploadDate: 'desc' },
      }),
      prisma.candidateFile.findMany({
        where: { candidateId: interview.candidateId },
        orderBy: { uploadDate: 'desc' },
      }),
      prisma.activity.findMany({
        where: {
          entityType: 'CANDIDATE',
          entityId: interview.candidateId,
          relatedId: interview.jobId,
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      loadClientPipelineStageChoices(interview.jobId),
    ]);

    const reviewPayload = await serializeInterviewForClientReview(interview, {
      submissionType,
      cvShareMode,
      offerLetterFile,
      matchId: interview.id,
      trackerOptions: resolveReviewTrackerOptions(interview.candidate),
      candidateFiles,
      recruiterNotes: interview.notes,
      pipelineStages,
    });

    let clientResponses = attachDocumentUrlsToResponses(
      parseClientReviewResponsesFromNotes(interview.notes),
      candidateFiles,
    );

    if (!clientResponses.length) {
      clientResponses = matchReviewActivities
        .filter((row) => row?.metadata?.kind === 'match-client-review')
        .map((row) => {
          const metadata = row.metadata || {};
          const fileName = metadata.offerLetterUrl
            ? String(metadata.offerLetterUrl).split('/').pop() || ''
            : '';
          return {
            tag: String(metadata.tag || '').trim(),
            comments: String(metadata.comments || row.description || '').trim(),
            documentLabel: metadata.offerLetterUrl ? 'Document received' : null,
            documentFileName: fileName || null,
            documentUrl: metadata.offerLetterUrl || null,
          };
        });
    }

    return {
      ...reviewPayload,
      clientResponses,
      submittedToClient: inferSubmissionTypeFromNotes(interview.notes) || null,
    };
  },

  async getKpis(req = null) {
    const assignmentScope = buildInterviewAssignmentScope(req);
    const orgWhere = await applyInterviewOrgScope(assignmentScope || {}, req);
    const base = await countKpis(orgWhere || {});
    const [offerCount, feedbackRows] = await Promise.all([
      prisma.placement.count({
        where: {
          status: { in: ['OFFER_ACCEPTED', 'JOINING_SCHEDULED', 'JOINED'] },
        },
      }),
      prisma.interviewFeedback.findMany({
        include: {
          interview: {
            select: {
              scheduledAt: true,
            },
          },
        },
      }),
    ]);

    const avgFeedbackTime =
      feedbackRows.length > 0
        ? Number(
            (
              feedbackRows.reduce((sum, row) => {
                const diffMs = new Date(row.createdAt).getTime() - new Date(row.interview.scheduledAt).getTime();
                return sum + diffMs / (1000 * 60 * 60);
              }, 0) / feedbackRows.length
            ).toFixed(2)
          )
        : 0;

    return {
      ...base,
      conversionRate: base.completedCount ? Number(((offerCount / base.completedCount) * 100).toFixed(2)) : 0,
      avgFeedbackTime,
    };
  },

  async getCalendar(month, year, req = null) {
    const start = new Date(Date.UTC(year, month - 1, 1));
    const end = new Date(Date.UTC(year, month, 1));
    const assignmentScope = buildInterviewAssignmentScope(req);
    let calendarWhere = assignmentScope
      ? {
          AND: [
            {
              scheduledAt: {
                gte: start,
                lt: end,
              },
            },
            assignmentScope,
          ],
        }
      : {
          scheduledAt: {
            gte: start,
            lt: end,
          },
        };
    calendarWhere = await applyInterviewOrgScope(calendarWhere, req);

    return prisma.interview.findMany({
      where: calendarWhere,
      include: interviewInclude,
      orderBy: {
        scheduledAt: 'asc',
      },
    });
  },
};
