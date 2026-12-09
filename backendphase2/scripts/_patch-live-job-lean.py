#!/usr/bin/env python3
"""Surgical JOB_DRAWER_LEAN patch for live job.service.js (do not replace whole file)."""
from pathlib import Path

PATH = Path("/home/ubuntu/apps/hrayntra_aws/backendphase2/src/modules/job/job.service.js")
text = PATH.read_text(encoding="utf-8")

if "JOB_DRAWER_LEAN_ENABLED" in text and "leanDrawer" in text:
    print("ALREADY_PATCHED")
    raise SystemExit(0)

old = """    const jobInclude = {
      client: true,
      assignedTo: {
        select: JOB_ASSIGNEE_SELECT,
      },
      createdBy: {
        select: USER_BRIEF_SELECT,
      },
      manager: {
        select: { id: true, name: true, email: true },
      },
      pipelineStages: {
        include: {
          entries: {
            include: {
              candidate: {
                select: { id: true, firstName: true, lastName: true, email: true, avatar: true },
              },
            },
          },
        },
        orderBy: { order: 'asc' },
      },
      matches: {
        include: {
          candidate: true,
        },
      },
      applications: {
        include: {
          candidate: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
            },
          },
        },
        orderBy: { appliedAt: 'desc' },
      },
      interviews: {
        include: {
          candidate: {
            select: { id: true, firstName: true, lastName: true, email: true },
          },
        },
      },
      notes: {
        include: {
          createdBy: {
            select: { id: true, name: true, email: true, avatar: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      },
      files: {
        include: {
          uploadedBy: {
            select: { id: true, name: true, email: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      },
    };

    // Drop dangling candidate FKs before include — Mongo has no referential integrity.
    await pruneOrphanedCandidateLinks(prisma, { jobId: id });
"""

new = """    const leanDrawer = Boolean(env.JOB_DRAWER_LEAN_ENABLED);
    const jobInclude = leanDrawer
      ? {
          client: {
            select: {
              id: true,
              companyName: true,
              logo: true,
              industry: true,
              status: true,
              assignedToId: true,
              emails: true,
              teamMemberEmail: true,
            },
          },
          assignedTo: { select: JOB_ASSIGNEE_SELECT },
          createdBy: { select: USER_BRIEF_SELECT },
          manager: { select: { id: true, name: true, email: true } },
          pipelineStages: {
            select: {
              id: true,
              name: true,
              order: true,
              color: true,
              systemRole: true,
            },
            orderBy: { order: 'asc' },
          },
          notes: {
            include: {
              createdBy: {
                select: { id: true, name: true, email: true, avatar: true },
              },
            },
            orderBy: { createdAt: 'desc' },
            take: 50,
          },
          files: {
            include: {
              uploadedBy: {
                select: { id: true, name: true, email: true },
              },
            },
            orderBy: { createdAt: 'desc' },
            take: 50,
          },
        }
      : {
          client: true,
          assignedTo: {
            select: JOB_ASSIGNEE_SELECT,
          },
          createdBy: {
            select: USER_BRIEF_SELECT,
          },
          manager: {
            select: { id: true, name: true, email: true },
          },
          pipelineStages: {
            include: {
              entries: {
                include: {
                  candidate: {
                    select: { id: true, firstName: true, lastName: true, email: true, avatar: true },
                  },
                },
              },
            },
            orderBy: { order: 'asc' },
          },
          matches: {
            include: {
              candidate: true,
            },
          },
          applications: {
            include: {
              candidate: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  email: true,
                },
              },
            },
            orderBy: { appliedAt: 'desc' },
          },
          interviews: {
            include: {
              candidate: {
                select: { id: true, firstName: true, lastName: true, email: true },
              },
            },
          },
          notes: {
            include: {
              createdBy: {
                select: { id: true, name: true, email: true, avatar: true },
              },
            },
            orderBy: { createdAt: 'desc' },
          },
          files: {
            include: {
              uploadedBy: {
                select: { id: true, name: true, email: true },
              },
            },
            orderBy: { createdAt: 'desc' },
          },
        };

    // Drop dangling candidate FKs before include — Mongo has no referential integrity.
    // Lean drawer skips prune-on-every-open (keep prune on missing-candidate retry).
    if (!leanDrawer) {
      await pruneOrphanedCandidateLinks(prisma, { jobId: id });
    }
"""

if old not in text:
    raise SystemExit("job.service getById include block marker missing")

# ensure env import exists
if "from '../../config/env.js'" not in text and 'from "../../config/env.js"' not in text:
    if "import { env }" not in text:
        text = text.replace(
            "import {\n  prisma,",
            "import { env } from '../../config/env.js';\nimport {\n  prisma,",
            1,
        )

text = text.replace(old, new, 1)
PATH.write_text(text, encoding="utf-8")
print("PATCHED_JOB_LEAN", PATH)
