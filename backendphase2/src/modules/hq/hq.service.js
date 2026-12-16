import bcrypt from 'bcryptjs';
import { prisma, runWithTenantContext } from '../../config/prisma.js';
import { headquartersAuthService } from '../auth/headquarters-auth.service.js';
import { authService } from '../auth/auth.service.js';
import { isSuperAdminUser } from '../../utils/superAdminScope.js';
import { signHqImpersonationToken } from '../../utils/hqImpersonationToken.js';
import { env, normalizePublicUrl } from '../../config/env.js';
import { applyTenantSubscriptionPlan } from '../setting/planAccess.service.js';
import { setSubscriptionPlan, setHqEnabledModules, getHqEnabledModules, setOrganizationName } from '../setting/recruitmentMode.service.js';
import { findWorkspaceClient } from '../setting/workspace-client.service.js';
import { resolvePackageSlug, todayPlanStartDate } from './hq-packages.config.js';
import { sendCredentialInvite } from '../../utils/emailService.js';
import { hqLeadsService } from './hq-leads.service.js';
import { hqCompaniesService } from './hq-companies.service.js';
import { hqTeamService } from './hq-team.service.js';
import { hqRolesService } from './hq-roles.service.js';
import { hqPortalService } from './hq-portal.service.js';
import { hqKycInterviewersService } from './hq-kyc-interviewers.service.js';
import { hqDemosService } from './hq-demos.service.js';
import { hqPackagesService } from './hq-packages.service.js';
import { hqAnalyticsService } from './hq-analytics.service.js';
import { hqCoursesService } from './hq-courses.service.js';
import { hqTicketsService } from './hq-tickets.service.js';
import { hqTrialService } from './hq-trial.service.js';
import { hqHelpTicketsService } from './hq-help-tickets.service.js';
import { hqBillingService } from './hq-billing.service.js';
import { hqReportsService } from './hq-reports.service.js';
import { tenantJobsFeedUrl } from '../public/tenant-jobs.service.js';

async function resolvePlanInput(raw, billingCycle, planStartDate, planEndDate) {
  const plan = await hqPackagesService.resolvePlanInput(
    typeof raw === 'object' && raw && planEndDate && !raw.planEndDate
      ? { ...raw, planEndDate }
      : raw,
    billingCycle,
    planStartDate,
  );
  if (!plan) {
    if (raw) {
      const label = typeof raw === 'string' ? raw : raw?.name || raw?.id || 'plan';
      throw new Error(`Unknown subscription package: ${label}`);
    }
    return hqPackagesService.resolvePlanInput(
      planEndDate ? { name: 'Starter', planEndDate } : 'Starter',
      billingCycle || 'monthly',
      planStartDate,
    );
  }

  // Merge HQ form overrides (coins, custom limits, price, end date) onto the package plan.
  if (raw && typeof raw === 'object') {
    if (raw.coins !== undefined && raw.coins !== null && raw.coins !== '') {
      plan.coins = Math.max(0, Number(raw.coins) || 0);
    }
    if (raw.price !== undefined && raw.price !== null && String(raw.price).trim()) {
      plan.price = String(raw.price).trim();
    }
    if (raw.maxUsers !== undefined) {
      plan.maxUsers =
        raw.maxUsers === null || raw.maxUsers === ''
          ? null
          : Number.isFinite(Number(raw.maxUsers))
            ? Number(raw.maxUsers)
            : plan.maxUsers;
    }
    if (raw.maxJobs !== undefined) {
      plan.maxJobs =
        raw.maxJobs === null || raw.maxJobs === ''
          ? null
          : Number.isFinite(Number(raw.maxJobs))
            ? Number(raw.maxJobs)
            : plan.maxJobs;
    }
    if (raw.planEndDate) {
      plan.planEndDate = String(raw.planEndDate).trim().slice(0, 10);
    }
  }
  if (planEndDate) {
    plan.planEndDate = String(planEndDate).trim().slice(0, 10);
  }
  return plan;
}

function tenantMatchesPlan(tenant, pkg) {
  const plan = tenant.subscriptionPlan;
  if (!plan) return false;
  if (pkg.id && plan.id && plan.id === pkg.id) return true;
  return String(plan.name || '').toLowerCase() === String(pkg.name || '').toLowerCase();
}

function buildPlanCounts(tenants, packages) {
  const counts = packages.reduce((acc, pkg) => {
    acc[pkg.name] = tenants.filter((t) => tenantMatchesPlan(t, pkg)).length;
    return acc;
  }, {});
  counts.Unassigned = tenants.filter((t) => !t.subscriptionPlan?.name).length;
  return counts;
}

async function backfillUnassignedTenantPlans(tenants) {
  const enterprise = await hqPackagesService.resolvePlanInput('Enterprise');
  if (!enterprise) return tenants;

  let changed = false;
  const next = [];
  for (const tenant of tenants) {
    if (tenant.subscriptionPlan?.name) {
      next.push(tenant);
      continue;
    }

    const updated = await headquartersAuthService.setSubscriptionPlanForEmail(
      tenant.email,
      enterprise
    );
    if (updated?.tenantDbName) {
      try {
        await runWithTenantContext(updated.tenantDbName, () => setSubscriptionPlan(enterprise));
      } catch (err) {
        console.warn('[hq] failed to backfill tenant plan in workspace:', err?.message || err);
      }
    }
    changed = true;
    next.push({
      ...tenant,
      subscriptionPlan: updated?.subscriptionPlan || enterprise,
    });
  }

  return changed ? next : tenants;
}

function assertPlatformProvisioner(reqUser) {
  const hqPermissionIds = Array.isArray(reqUser?.hqPermissionIds)
    ? reqUser.hqPermissionIds.map(String)
    : [];
  if (reqUser?.hqTeamMemberId && hqPermissionIds.length > 0) {
    return;
  }

  if (!isSuperAdminUser({ user: reqUser })) {
    throw new Error('Only super administrators can provision tenants');
  }
  const allow = String(env.HRAYNTRA_PLATFORM_PROVISION_EMAILS || '').trim();
  if (!allow) return;
  const emails = allow.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  const email = String(reqUser?.email || '').trim().toLowerCase();
  if (!emails.includes(email)) {
    throw new Error('This account is not authorized for HQ tenant provisioning');
  }
}

function normalizeTenantEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function findLandingDemoForTenant(tenant, demos) {
  const email = normalizeTenantEmail(tenant.email);
  const dbName = String(tenant.tenantDbName || '').trim();
  return (
    demos.find((d) => normalizeTenantEmail(d.email) === email) ||
    (dbName ? demos.find((d) => String(d.trialTenantDbName || '').trim() === dbName) : null) ||
    null
  );
}

function inferSignupSource(tenant, demo) {
  const stored = String(tenant.signupSource || '').trim();
  if (stored) return stored;

  const plan = tenant.subscriptionPlan || {};
  if (plan.purchasedAt || plan.employerDemoRequestId) return 'landing_purchase';
  if (plan.isTrial && demo?.requestKind === 'trial') return 'landing_trial';

  if (demo?.requestKind === 'purchase') return 'landing_purchase';
  if (demo?.requestKind === 'trial') return 'landing_trial';

  if (plan.lastPaymentReference && !plan.upgradedAt) return 'landing_purchase';
  return 'hq_manual';
}

function buildSubscriptionPlanFromDemo(demo) {
  const packageName = String(demo.packageName || demo.packageSlug || '').trim();
  const billingCycle = demo.billingCycle === 'annual' ? 'annual' : 'monthly';
  if (!packageName && !demo.trialStartsAt) return null;
  return {
    ...(packageName ? { name: packageName } : { name: 'Starter' }),
    billingCycle,
    ...(demo.trialStartsAt ? { planStartDate: demo.trialStartsAt } : {}),
    ...(demo.trialEndsAt ? { planEndDate: demo.trialEndsAt } : {}),
    ...(demo.requestKind === 'trial' ? { isTrial: true } : {}),
    ...(demo.requestKind === 'purchase' ? { employerDemoRequestId: demo.id } : {}),
  };
}

function mapTenantForHqResponse(tenant) {
  return {
    id: tenant.id,
    name: tenant.name,
    email: tenant.email,
    loginId: tenant.loginId,
    organizationType: tenant.organizationType,
    organizationName: tenant.organizationName || '',
    signupSource: tenant.signupSource || 'hq_manual',
    productLine: tenant.productLine || '',
    enabledModules: Array.isArray(tenant.enabledModules) ? tenant.enabledModules : [],
    modulesRestricted: Boolean(tenant.modulesRestricted),
    phase1CommonPoolEnabled: tenant.phase1CommonPoolEnabled !== false,
    subscriptionPlan: tenant.subscriptionPlan,
    tenantDbName: tenant.tenantDbName,
    tenantProvisioningMode: tenant.tenantProvisioningMode,
    jobsApiKey: tenant.jobsApiKey || '',
    jobsApiKeyIssuedAt: tenant.jobsApiKeyIssuedAt || null,
    jobsApiUrl: tenantJobsFeedUrl(tenant.jobsApiKey || ''),
    status: tenant.status || 'ACTIVE',
    pausedAt: tenant.pausedAt || null,
    pausedBy: tenant.pausedBy || '',
    createdAt: tenant.createdAt,
    updatedAt: tenant.updatedAt,
    isLandingSignupOnly: Boolean(tenant.isLandingSignupOnly),
    isDeleted: Boolean(tenant.isDeleted),
    deletedAt: tenant.deletedAt || null,
    deletedBy: tenant.deletedBy || '',
  };
}

/** HQ Tenants tab lists paid/platform workspaces only — hide try-free / Free Jobs grants. */
function isHqTrialTenant(tenant) {
  const source = String(tenant?.signupSource || '')
    .trim()
    .toLowerCase();
  if (
    source === 'landing_trial' ||
    source === 'hq_grant_trial' ||
    source === 'landing_free_jobs' ||
    source === 'hq_grant_free_jobs' ||
    source.includes('trial') ||
    source.includes('free_jobs')
  ) {
    return true;
  }
  if (tenant?.subscriptionPlan?.isTrial) return true;
  if (String(tenant?.subscriptionPlan?.accountKind || '').toLowerCase() === 'free_jobs') return true;
  const planName = String(tenant?.subscriptionPlan?.name || '').toLowerCase();
  if (planName.includes('trial') || planName === 'free jobs') return true;
  const loginId = String(tenant?.loginId || '')
    .trim()
    .toLowerCase();
  if (loginId.endsWith('@trial') || loginId.endsWith('@free')) return true;
  return false;
}

async function enrichTenantsFromLandingSignups(tenants) {
  let demos = [];
  try {
    const demoResult = await hqDemosService.listDemoRequests();
    demos = demoResult?.demos || [];
  } catch (err) {
    console.warn('[hq] landing signup enrichment skipped:', err?.message || err);
    return tenants.map((tenant) => {
      const demo = findLandingDemoForTenant(tenant, demos);
      return {
        ...tenant,
        organizationName: tenant.organizationName || demo?.organizationName || '',
        signupSource: inferSignupSource(tenant, demo),
      };
    });
  }

  const byEmail = new Set(tenants.map((t) => normalizeTenantEmail(t.email)).filter(Boolean));
  const byDb = new Set(tenants.map((t) => String(t.tenantDbName || '').trim()).filter(Boolean));

  const enriched = tenants.map((tenant) => {
    const demo = findLandingDemoForTenant(tenant, demos);
    return {
      ...tenant,
      organizationName: tenant.organizationName || demo?.organizationName || '',
      signupSource: inferSignupSource(tenant, demo),
    };
  });

  const provisionedLanding = demos.filter(
    (demo) =>
      demo.trialProvisioned &&
      (demo.requestKind === 'purchase' || demo.requestKind === 'trial') &&
      (normalizeTenantEmail(demo.email) || String(demo.trialTenantDbName || '').trim()),
  );

  for (const demo of provisionedLanding) {
    const email = normalizeTenantEmail(demo.email);
    const dbName = String(demo.trialTenantDbName || '').trim();
    if ((email && byEmail.has(email)) || (dbName && byDb.has(dbName))) continue;

    enriched.push({
      id: `landing-${demo.id}`,
      name: demo.fullName || demo.organizationName || demo.email,
      email: demo.email,
      loginId: demo.trialLoginId || demo.email,
      organizationType:
        String(demo.organizationType || '').toLowerCase() === 'standalone' ? 'standalone' : 'agency',
      organizationName: demo.organizationName || '',
      signupSource: demo.requestKind === 'purchase' ? 'landing_purchase' : 'landing_trial',
      subscriptionPlan: buildSubscriptionPlanFromDemo(demo),
      tenantDbName: dbName,
      tenantProvisioningMode: 'DEDICATED',
      status: 'ACTIVE',
      pausedAt: null,
      pausedBy: '',
      createdAt: demo.createdAt || null,
      updatedAt: demo.emailVerifiedAt || demo.createdAt || null,
      isLandingSignupOnly: true,
    });

    if (email) byEmail.add(email);
    if (dbName) byDb.add(dbName);
  }

  return enriched.sort((a, b) => {
    const aTime = new Date(a.createdAt || 0).getTime();
    const bTime = new Date(b.createdAt || 0).getTime();
    return bTime - aTime;
  });
}

export const hqService = {
  async setupSuperAdmin(data) {
    const { name, email, userId, password } = data; // userId is used as loginId
    
    if (!name || !email || !userId || !password) {
      throw new Error('All fields (name, email, userId, password) are required');
    }

    if (String(password).length < 8) {
      throw new Error('Password must be at least 8 characters');
    }

    // If Prisma SUPER_ADMIN already exists, still write CompanyWorkspaceUser so HQ login
    // can resolve a workspace. Password in HQ directory is updated from this bootstrap.
    const existingSuperAdmin = await prisma.user.findFirst({
      where: {
        OR: [
          { role: 'SUPER_ADMIN' },
          { systemRole: { roleName: { equals: 'Super Admin', mode: 'insensitive' } } },
        ],
        isActive: true,
      },
      select: { id: true, email: true },
    });

    const operatorTenantDbName = (() => {
      try {
        return decodeURIComponent(new URL(env.DATABASE_URL).pathname.replace(/^\//, '')) || 'template';
      } catch {
        return 'template';
      }
    })();

    const persistHqOperatorDirectory = async () => {
      await headquartersAuthService.ensureHeadquartersOperatorRecord({
        name,
        email: String(email).trim().toLowerCase(),
        loginId: userId,
        password,
        tenantDbName: operatorTenantDbName,
        organizationName: name,
      });
    };

    if (existingSuperAdmin) {
      const hqExisting = await headquartersAuthService.findWorkspaceUserByEmail(
        String(email).trim().toLowerCase(),
      );
      if (hqExisting) {
        const err = new Error(
          'A Super Admin already exists. HQ setup bootstrap is locked. Use authenticated admin tools to manage accounts.',
        );
        err.code = 'HQ_SETUP_ALREADY_INITIALIZED';
        err.statusCode = 403;
        throw err;
      }
      // Prisma user exists but HQ directory was never written (Poyeso bootstrap gap).
      await persistHqOperatorDirectory();
      return {
        success: true,
        repaired: true,
        user: {
          id: existingSuperAdmin.id,
          name,
          email: existingSuperAdmin.email,
          loginId: userId,
          role: 'SUPER_ADMIN',
        },
      };
    }

    // 1. Find or Create Super Admin system role to mirror enum role
    let superAdminRole = await prisma.systemRole.findUnique({
      where: { roleName: 'Super Admin' }
    });

    if (!superAdminRole) {
      console.log('⚠️ Super Admin system role not found by name "Super Admin", checking by "SUPER_ADMIN"');
      superAdminRole = await prisma.systemRole.findFirst({
        where: { roleName: { contains: 'Admin', mode: 'insensitive' } }
      });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    // 2. Create User (create-only — never upsert/overwrite an existing account)
    const existingByEmail = await prisma.user.findUnique({
      where: { email: String(email).trim().toLowerCase() },
      select: { id: true },
    });
    if (existingByEmail) {
      const err = new Error('A user with this email already exists. Bootstrap cannot overwrite accounts.');
      err.code = 'HQ_SETUP_EMAIL_EXISTS';
      err.statusCode = 409;
      throw err;
    }

    const user = await prisma.user.create({
      data: {
        name,
        email: String(email).trim().toLowerCase(),
        role: 'SUPER_ADMIN',
        roleId: superAdminRole?.id,
        isActive: true,
        passwordHash: hashedPassword,
      },
    });

    // 3. Create UserCredential
    await prisma.userCredential.create({
      data: {
        userId: user.id,
        loginId: userId,
        hashedPassword,
        tempPasswordFlag: false,
        isLocked: false,
        failedAttempts: 0,
      },
    });

    await persistHqOperatorDirectory();

    return { 
      success: true, 
      user: { 
        id: user.id, 
        name: user.name, 
        email: user.email, 
        loginId: userId,
        role: 'SUPER_ADMIN'
      } 
    };
  },

  /**
   * Save Create-user form against an HQ company without creating a login.
   * Tenant is created only via approveCompanyTenant.
   */
  async saveCompanyProvisionDraft(companyId, data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCompaniesService.saveProvisionDraft(companyId, data, reqUser);
  },

  async rejectCompanyProvisionDraft(companyId, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCompaniesService.rejectProvisionDraft(companyId, reqUser);
  },

  async createCompanyProvisionPaymentLink(companyId, reqUser) {
    assertPlatformProvisioner(reqUser);
    const { createCompanyProvisionPaymentLink } = await import(
      './hq-company-provision-payment.service.js'
    );
    return createCompanyProvisionPaymentLink(companyId, reqUser);
  },

  async markCompanyProvisionPaid(companyId, data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const { markCompanyProvisionPaid } = await import('./hq-company-provision-payment.service.js');
    return markCompanyProvisionPaid(companyId, data || {}, reqUser);
  },

  /**
   * Approve a pending Create-user draft → provision tenant + allow login.
   * Requires client package payment (Paid) first.
   */
  async approveCompanyTenant(companyId, reqUser) {
    assertPlatformProvisioner(reqUser);
    const { draft } = await hqCompaniesService.getProvisionDraftForApprove(companyId);
    const result = await this.provisionTenant(
      {
        name: draft.name,
        organizationName: draft.organizationName || draft.name,
        email: draft.email,
        loginId: draft.loginId,
        password: draft.password,
        organizationType: draft.organizationType,
        productLine: draft.productLine,
        enabledModules: draft.enabledModules,
        phase1CommonPoolEnabled: draft.phase1CommonPoolEnabled !== false,
        billingCycle: draft.billingCycle,
        planStartDate: draft.planStartDate || undefined,
        planEndDate: draft.planEndDate || undefined,
        companyId,
        plan: draft.plan || {
          name: draft.planName || 'Starter',
          billingCycle: draft.billingCycle || 'monthly',
          planStartDate: draft.planStartDate || undefined,
          planEndDate: draft.planEndDate || undefined,
          ...(draft.customPrice ? { price: draft.customPrice } : {}),
          ...(draft.maxUsers ? { maxUsers: draft.maxUsers } : {}),
          ...(draft.maxJobs ? { maxJobs: draft.maxJobs } : {}),
          ...(draft.coins != null ? { coins: draft.coins } : {}),
        },
      },
      reqUser,
    );
    // linkTenant already marks approved; ensure status if link was skipped
    if (!result.companyId) {
      await hqCompaniesService.markProvisionApproved(
        companyId,
        {
          tenantDbName: result.tenantDbName,
          tenantAdminEmail: draft.email,
        },
        reqUser,
      );
    }
    const company = await hqCompaniesService.getCompanyById(companyId);
    return { ...result, company };
  },

  async provisionTenant(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const name = String(data?.name || '').trim();
    const email = String(data?.email || '').trim().toLowerCase();
    const loginId = String(data?.loginId || '').trim();
    const password = String(data?.password || '');
    const organizationType =
      String(data?.organizationType || 'agency').toLowerCase() === 'standalone' ? 'standalone' : 'agency';
    const productLineRaw = String(data?.productLine || 'crm').toLowerCase();
    const productLine =
      productLineRaw === 'recruitment'
        ? 'recruitment'
        : productLineRaw === 'hrms'
          ? 'hrms'
          : 'crm';
    const enabledModules = Array.isArray(data?.enabledModules)
      ? [...new Set(data.enabledModules.map((m) => String(m || '').trim()).filter(Boolean))]
      : [];
    const phase1CommonPoolEnabled = data?.phase1CommonPoolEnabled !== false;
    const subscriptionPlan = await resolvePlanInput(
      data?.plan ?? data?.subscriptionPlan ?? 'Starter',
      data?.billingCycle ?? data?.plan?.billingCycle ?? data?.subscriptionPlan?.billingCycle,
      data?.planStartDate ?? data?.plan?.planStartDate,
      data?.planEndDate ?? data?.plan?.planEndDate
    );
    if (!name || !email || !loginId || !password) {
      throw new Error('name, email, loginId, and password are required');
    }
    if (password.length < 8) {
      throw new Error('Password must be at least 8 characters');
    }
    if (enabledModules.length === 0) {
      throw new Error('Select at least one CRM, Recruitment, or HRMS tab');
    }
    const hqUser = await headquartersAuthService.registerWorkspaceUserAndProvisionTenant({
      name,
      organizationName: String(data?.organizationName || name || '').trim(),
      email,
      password,
      loginId,
      organizationType,
      subscriptionPlan,
      signupSource: data?.companyId ? 'hq_company' : 'hq_manual',
      productLine,
      enabledModules,
      phase1CommonPoolEnabled,
    });
    const localUser = await authService.provisionHeadquartersMappedTenant(hqUser);
    await authService.finalizeHeadquartersTenantWorkspace(hqUser, localUser);
    if (subscriptionPlan) {
      try {
        await runWithTenantContext(hqUser.tenantDbName, () => setSubscriptionPlan(subscriptionPlan));
      } catch (err) {
        console.warn('[hq] failed to seed subscription plan in tenant:', err?.message || err);
      }
    }
    if (enabledModules.length > 0 && hqUser.tenantDbName) {
      try {
        await runWithTenantContext(hqUser.tenantDbName, () =>
          setHqEnabledModules({
            productLine,
            enabledModules,
            modulesRestricted: true,
            phase1CommonPoolEnabled,
          }),
        );
      } catch (err) {
        console.warn('[hq] failed to seed enabled modules in tenant:', err?.message || err);
      }
    }

    let linkedCompanyId = null;
    const companyId = String(data?.companyId || '').trim();
    if (companyId) {
      try {
        const linked = await hqCompaniesService.linkTenant(
          companyId,
          {
            tenantDbName: hqUser.tenantDbName,
            tenantAdminEmail: email,
          },
          reqUser,
        );
        linkedCompanyId = linked?.company?.id || companyId;
      } catch (linkErr) {
        console.warn('[hq] failed to link company to tenant:', linkErr?.message || linkErr);
        throw new Error(
          `Tenant was created (${hqUser.tenantDbName}) but company link failed: ${linkErr?.message || linkErr}`,
        );
      }
    }

    // Email the new tenant admin with their credentials. Failures are
    // non-blocking — the tenant is provisioned regardless.
    let credentialEmailSent = false;
    let credentialEmailError = null;
    if (data?.sendCredentialsEmail !== false) {
      try {
        await sendCredentialInvite({
          email,
          loginId,
          tempPassword: password,
          roleName: organizationType === 'standalone' ? 'Workspace Admin' : 'Agency Admin',
          // Reuse tempPassword as the link token — auth/login flow accepts both
          // password and direct token; this matches existing team-invite behavior.
          inviteToken: password,
          tenantDbName: hqUser.tenantDbName,
        });
        credentialEmailSent = true;
      } catch (emailErr) {
        credentialEmailError = emailErr?.message || String(emailErr);
        console.warn('[hq] credential email failed:', credentialEmailError);
      }
    }

    return {
      tenantDbName: hqUser.tenantDbName,
      tenantDatabaseUrl: hqUser.tenantDatabaseUrl,
      tenantProvisioningMode: hqUser.tenantProvisioningMode,
      organizationType,
      productLine: hqUser.productLine || productLine,
      enabledModules: hqUser.enabledModules || enabledModules,
      phase1CommonPoolEnabled:
        hqUser.phase1CommonPoolEnabled !== false && phase1CommonPoolEnabled !== false,
      subscriptionPlan,
      user: { id: localUser.id, email: localUser.email, loginId },
      credentialEmailSent,
      credentialEmailError,
      companyId: linkedCompanyId,
    };
  },

  async listTenants(reqUser) {
    assertPlatformProvisioner(reqUser);
    let tenants = await headquartersAuthService.listTenants();
    tenants = await backfillUnassignedTenantPlans(tenants);
    tenants = await enrichTenantsFromLandingSignups(tenants);
    const packages = await hqPackagesService.listPackages();
    const landingPurchases = tenants.filter((t) => t.signupSource === 'landing_purchase').length;
    const landingTrials = tenants.filter((t) => isHqTrialTenant(t)).length;
    // Tenants tab / HQ user list: never surface trial workspaces.
    const visibleTenants = tenants.filter((t) => !isHqTrialTenant(t));
    const stats = {
      total: visibleTenants.length,
      agency: visibleTenants.filter((t) => t.organizationType === 'agency').length,
      standalone: visibleTenants.filter((t) => t.organizationType === 'standalone').length,
      landingPurchases,
      landingTrials,
      planCounts: buildPlanCounts(visibleTenants, packages),
    };
    return {
      tenants: visibleTenants.map(mapTenantForHqResponse),
      stats,
      planOptions: packages,
    };
  },

  /** Free Jobs / try-free landing tenants + their monthly publish quota. */
  async listFreeJobTenants(reqUser) {
    assertPlatformProvisioner(reqUser);
    let tenants = await headquartersAuthService.listTenants();
    tenants = await enrichTenantsFromLandingSignups(tenants);
    const freeJobs = tenants.filter((t) => isHqTrialTenant(t) && !t.isDeleted);

    const { getJobPostingQuotaSnapshot } = await import(
      '../job-posting-plan/jobPostingPlan.service.js'
    );

    const rows = [];
    for (const tenant of freeJobs) {
      const base = mapTenantForHqResponse(tenant);
      let jobPostingQuota = null;
      const dbName = String(tenant.tenantDbName || '').trim();
      if (dbName) {
        try {
          jobPostingQuota = await runWithTenantContext(dbName, () => getJobPostingQuotaSnapshot());
        } catch (err) {
          console.warn(
            '[hq] free-jobs quota read failed for',
            dbName,
            err?.message || err,
          );
        }
      }
      rows.push({ ...base, jobPostingQuota });
    }

    return {
      tenants: rows,
      stats: {
        total: rows.length,
        agency: rows.filter((t) => t.organizationType === 'agency').length,
        standalone: rows.filter((t) => t.organizationType === 'standalone').length,
        withDb: rows.filter((t) => Boolean(t.tenantDbName)).length,
      },
    };
  },

  async setTenantJobPostingQuota(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const email = normalizeTenantEmail(data?.email);
    if (!email) throw new Error('email is required');

    const monthlyLimit = Math.max(1, Math.floor(Number(data?.monthlyLimit) || 0));
    if (!monthlyLimit) throw new Error('monthlyLimit must be at least 1');

    const tier = String(data?.tier || '').toLowerCase() === 'premium' ? 'premium' : 'free';
    const billingCycle = data?.billingCycle === 'annual' ? 'annual' : 'monthly';
    const premiumUntilDays = Math.max(1, Math.floor(Number(data?.premiumUntilDays) || 30));
    const note = String(data?.note || '').trim();

    const tenants = await headquartersAuthService.listTenants();
    const existing = tenants.find((t) => normalizeTenantEmail(t.email) === email);
    if (!existing) throw new Error('Tenant not found');
    const tenantDbName = String(existing.tenantDbName || '').trim();
    if (!tenantDbName) {
      throw new Error('Tenant database is not provisioned yet');
    }

    const { hqSetJobPostingPlan } = await import('../job-posting-plan/jobPostingPlan.service.js');
    const snapshot = await runWithTenantContext(tenantDbName, () =>
      hqSetJobPostingPlan({
        monthlyLimit,
        tier,
        billingCycle,
        premiumUntilDays,
        note: note || `HQ override by ${reqUser?.email || 'hq'}`,
        activatedBy: reqUser?.email || 'hq',
      }),
    );

    return {
      email,
      tenantDbName,
      jobPostingQuota: snapshot,
    };
  },

  async createTenantImpersonationAccess(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const email = normalizeTenantEmail(data?.email);
    if (!email) throw new Error('email is required');

    const hqActorEmail = normalizeTenantEmail(reqUser?.email);
    if (!hqActorEmail) throw new Error('HQ operator email is required');

    const tenant = await headquartersAuthService.findWorkspaceUserByEmail(email);
    if (!tenant) throw new Error('Tenant not found');
    if (tenant.isDeleted) throw new Error('Tenant is in recycle bin');
    if (tenant.isLandingSignupOnly) {
      throw new Error('Tenant database is not provisioned yet. Finish provisioning before opening the account.');
    }

    const tenantDbName = String(tenant.tenantDbName || '').trim();
    if (!tenantDbName) {
      throw new Error('Tenant database is not ready yet.');
    }

    const { token, expiresAt } = signHqImpersonationToken({
      tenantEmail: email,
      tenantDbName,
      hqActorEmail,
      tenantUserId: tenant.id,
    });

    const frontendBase =
      normalizePublicUrl(env.FRONTEND_URL || env.CLIENT_URL || process.env.NEXT_PUBLIC_APP_URL) ||
      'http://localhost:3001';
    const loginPath = '/login';
    const loginUrl = `${frontendBase.replace(/\/$/, '')}${loginPath}#hqImpersonation=${encodeURIComponent(token)}`;

    console.info('[hq-impersonation] access link created', {
      tenantEmail: email,
      tenantDbName,
      hqActorEmail,
      expiresAt,
    });

    return {
      token,
      loginUrl,
      expiresAt,
      loginId: tenant.loginId || email,
      tenantEmail: email,
      tenantDbName,
      tenantName: tenant.name || tenant.organizationName || email,
    };
  },

  async assignPlan(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const email = String(data?.email || '').trim().toLowerCase();
    if (!email) throw new Error('email is required');

    const tenants = await headquartersAuthService.listTenants();
    const existing = tenants.find((t) => String(t.email || '').toLowerCase() === email);
    const previousPlan = existing?.subscriptionPlan || null;
    const billingCycle = data?.billingCycle ?? data?.plan?.billingCycle;

    const previousSlug = resolvePackageSlug(previousPlan?.id, previousPlan?.name);
    const requestedStartDate = data?.planStartDate ?? data?.plan?.planStartDate;
    const planStartDate =
      requestedStartDate ??
      (previousPlan?.planStartDate && previousSlug ? previousPlan.planStartDate : todayPlanStartDate());

    let plan = await resolvePlanInput(data?.plan, billingCycle, planStartDate);
    if (!plan) throw new Error('plan is required');

    const newSlug = resolvePackageSlug(plan.id, plan.name);
    const tierChanged = Boolean(previousSlug && newSlug && previousSlug !== newSlug);
    if (tierChanged && !requestedStartDate) {
      plan = await resolvePlanInput(data?.plan, billingCycle, todayPlanStartDate());
    }

    const enrichedPlan = {
      ...plan,
      // Keep existing AI coin balance unless HQ explicitly sets coins on assign.
      coins:
        data?.coins !== undefined && data?.coins !== null
          ? Math.max(0, Number(data.coins) || 0)
          : data?.plan?.coins !== undefined && data?.plan?.coins !== null
            ? Math.max(0, Number(data.plan.coins) || 0)
            : previousPlan?.coins != null
              ? Math.max(0, Number(previousPlan.coins) || 0)
              : plan.coins != null
                ? Math.max(0, Number(plan.coins) || 0)
                : 0,
      ...(tierChanged && previousPlan?.name
        ? {
            upgradedFrom: String(previousPlan.name),
            upgradedAt: new Date().toISOString(),
            upgradedBy: 'hq',
          }
        : {}),
    };

    const updated = await headquartersAuthService.setSubscriptionPlanForEmail(email, enrichedPlan);
    if (!updated) throw new Error('Tenant not found');

    if (updated.tenantDbName) {
      await applyTenantSubscriptionPlan(updated.tenantDbName, enrichedPlan, { throwOnFailure: true });
    }

    return { email: updated.email, subscriptionPlan: updated.subscriptionPlan };
  },

  async updateTenantModules(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const email = String(data?.email || '').trim().toLowerCase();
    if (!email) throw new Error('email is required');

    const productLineRaw = String(data?.productLine || '').toLowerCase();
    const productLine =
      productLineRaw === 'recruitment'
        ? 'recruitment'
        : productLineRaw === 'hrms'
          ? 'hrms'
          : productLineRaw === 'crm'
            ? 'crm'
            : '';
    const enabledModules = Array.isArray(data?.enabledModules)
      ? [...new Set(data.enabledModules.map((m) => String(m || '').trim()).filter(Boolean))]
      : [];
    if (enabledModules.length === 0) {
      throw new Error('Select at least one Phase 2 tab to keep enabled');
    }

    const phase1CommonPoolEnabled =
      data?.phase1CommonPoolEnabled === undefined
        ? undefined
        : data.phase1CommonPoolEnabled !== false;

    const updated = await headquartersAuthService.setEnabledModulesForEmail(email, {
      productLine: productLine || undefined,
      enabledModules,
      ...(phase1CommonPoolEnabled !== undefined ? { phase1CommonPoolEnabled } : {}),
    });
    if (!updated) throw new Error('Tenant not found');

    const tenantDbName = String(updated.tenantDbName || '').trim();
    if (!tenantDbName) {
      throw new Error(
        'Tenant database is not provisioned yet. Finish provisioning before changing Phase 2 tabs.',
      );
    }

    try {
      await runWithTenantContext(tenantDbName, () =>
        setHqEnabledModules({
          productLine: updated.productLine || productLine || 'crm',
          enabledModules,
          modulesRestricted: true,
          phase1CommonPoolEnabled:
            phase1CommonPoolEnabled !== undefined
              ? phase1CommonPoolEnabled
              : updated.phase1CommonPoolEnabled !== false,
        }),
      );
    } catch (err) {
      console.warn('[hq] failed to sync modules into tenant DB:', err?.message || err);
      throw new Error(
        `Modules saved in HQ but tenant sync failed: ${err?.message || err}. Retry after tenant DB is reachable.`,
      );
    }

    // Verify tenant DB actually has the new tab list (fail closed so HQ does not show a false success).
    try {
      const verified = await runWithTenantContext(tenantDbName, () => getHqEnabledModules());
      const verifiedSet = new Set(
        (verified?.enabledModules || []).map((m) => String(m || '').trim()).filter(Boolean),
      );
      const missing = enabledModules.filter((m) => !verifiedSet.has(m));
      if (missing.length > 0) {
        throw new Error(
          `Tenant DB sync mismatch (missing: ${missing.slice(0, 5).join(', ')}). Retry.`,
        );
      }
    } catch (err) {
      if (String(err?.message || '').includes('Tenant DB sync mismatch')) throw err;
      console.warn('[hq] modules verify failed:', err?.message || err);
      throw new Error(
        `Modules saved but could not verify tenant sync: ${err?.message || err}`,
      );
    }

    return {
      email: updated.email,
      productLine: updated.productLine || productLine || '',
      enabledModules: updated.enabledModules || enabledModules,
      modulesRestricted: true,
      phase1CommonPoolEnabled: updated.phase1CommonPoolEnabled !== false,
      tenantDbName,
      syncedToTenant: true,
    };
  },

  async updateTenantOrganizationName(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const email = String(data?.email || '').trim().toLowerCase();
    const organizationName = String(data?.organizationName || data?.companyName || '').trim();
    if (!email) throw new Error('email is required');
    if (organizationName.length < 2) throw new Error('Company name must be at least 2 characters');

    const updated = await headquartersAuthService.setOrganizationNameForEmail(email, organizationName);
    if (!updated) throw new Error('Tenant not found');

    const tenantDbName = String(updated.tenantDbName || '').trim();
    if (tenantDbName) {
      const tenantSettingWrite = runWithTenantContext(tenantDbName, () =>
        setOrganizationName(organizationName),
      );
      let timeoutId;
      try {
        await Promise.race([
          tenantSettingWrite,
          new Promise((_, reject) => {
            timeoutId = setTimeout(
              () => reject(new Error('tenant company name sync timed out')),
              2500,
            );
          }),
        ]);
      } catch (err) {
        console.warn('[hq] company name tenant sync continuing in background:', err?.message || err);
        void tenantSettingWrite.catch((syncErr) => {
          console.warn('[hq] company name tenant sync failed:', syncErr?.message || syncErr);
        });
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }

      void (async () => {
        try {
          await runWithTenantContext(tenantDbName, async () => {
            const workspaceClient = await findWorkspaceClient();
            if (workspaceClient?.id) {
              await prisma.client.update({
                where: { id: workspaceClient.id },
                data: { companyName: organizationName },
              });
            }
          });
        } catch (err) {
          console.warn('[hq] workspace client name sync failed:', err?.message || err);
        }
        try {
          const { applyOrganizationNameToCompanyPage } = await import(
            '../company-page/company-page.service.js'
          );
          await applyOrganizationNameToCompanyPage({
            tenantDbName,
            organizationName,
            user: { email: updated.email },
          });
        } catch (err) {
          console.warn('[hq] company page name sync failed:', err?.message || err);
        }
      })();
    }

    return {
      email: updated.email,
      organizationName: updated.organizationName || organizationName,
      tenantDbName: tenantDbName || '',
      syncedToTenant: Boolean(tenantDbName),
    };
  },

  async setTenantCoins(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const email = String(data?.email || '').trim().toLowerCase();
    if (!email) throw new Error('email is required');
    if (data?.coins === undefined || data?.coins === null || data?.coins === '') {
      throw new Error('coins is required');
    }
    const coins = Math.max(0, Math.floor(Number(data.coins) || 0));

    const tenants = await headquartersAuthService.listTenants();
    const existing = tenants.find((t) => String(t.email || '').toLowerCase() === email);
    if (!existing) throw new Error('Tenant not found');

    const plan = existing.subscriptionPlan || { name: 'Custom' };
    const enrichedPlan = {
      ...plan,
      name: plan.name || 'Custom',
      coins,
    };

    const updated = await headquartersAuthService.setSubscriptionPlanForEmail(email, enrichedPlan);
    if (!updated) throw new Error('Tenant not found');

    if (updated.tenantDbName) {
      await applyTenantSubscriptionPlan(updated.tenantDbName, enrichedPlan, { throwOnFailure: true });
    }

    return {
      email: updated.email,
      coins,
      subscriptionPlan: updated.subscriptionPlan,
    };
  },

  /**
   * HQ: create Razorpay order to sell a coin top-up to a tenant (or collect payment in-office).
   * After payment, call confirmTenantCoinTopUp with the Razorpay response.
   */
  async createTenantCoinTopUpOrder(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const email = String(data?.email || '').trim().toLowerCase();
    const coinsToAdd = Math.max(1, Math.floor(Number(data?.coinsToAdd) || 0));
    const amountUsd = Number.parseFloat(String(data?.amountUsd ?? '').replace(/,/g, ''));
    if (!email) throw new Error('email is required');
    if (!coinsToAdd) throw new Error('coinsToAdd must be at least 1');
    if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
      throw new Error('amountUsd must be a positive number');
    }

    const tenants = await headquartersAuthService.listTenants();
    const existing = tenants.find((t) => String(t.email || '').toLowerCase() === email);
    if (!existing) throw new Error('Tenant not found');

    const {
      createRazorpayOrder,
      getRazorpayPublicConfig,
    } = await import('../payment/razorpay.service.js');
    const { getRazorpayConfig } = await import('../payment/razorpay.config.js');
    const { buildUpiPayUri } = await import('../payment/upi.utils.js');

    const config = getRazorpayConfig();
    const amountPaise = Math.max(100, Math.round(amountUsd * config.usdToInrRate * 100));
    const amountInr = (amountPaise / 100).toFixed(2);
    const description = `HQ AI coin top-up: ${coinsToAdd} coins for ${email}`;
    const publicConfig = getRazorpayPublicConfig();

    if (!publicConfig.enabled) {
      const orderId = `order_clone_hq_topup_${Date.now()}`;
      return {
        mode: 'clone',
        orderId,
        amount: amountPaise,
        amountPaise,
        amountInr,
        currency: publicConfig.currency,
        merchantName: publicConfig.merchantName,
        merchantUpi: publicConfig.merchantUpi,
        email,
        coinsToAdd,
        description,
        upiPayLink: buildUpiPayUri({
          merchantUpi: publicConfig.merchantUpi,
          merchantName: publicConfig.merchantName,
          amountInr: Number(amountInr),
          transactionNote: description,
          transactionRef: orderId,
        }),
      };
    }

    const order = await createRazorpayOrder({
      amountPaise,
      receipt: `hqtop_${Date.now()}`.slice(0, 40),
      notes: {
        type: 'hq_tenant_coin_topup',
        email,
        coinsToAdd: String(coinsToAdd),
        tenantDbName: String(existing.tenantDbName || ''),
        amountUsd: String(amountUsd),
      },
    });

    return {
      mode: 'live',
      orderId: order.id,
      amount: order.amount,
      amountPaise: order.amount,
      amountInr,
      currency: order.currency,
      keyId: publicConfig.keyId,
      merchantName: publicConfig.merchantName,
      merchantUpi: publicConfig.merchantUpi,
      email,
      coinsToAdd,
      description,
    };
  },

  async confirmTenantCoinTopUp(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const email = String(data?.email || '').trim().toLowerCase();
    const coinsToAdd = Math.max(1, Math.floor(Number(data?.coinsToAdd) || 0));
    const amountUsd = Number.parseFloat(String(data?.amountUsd ?? '').replace(/,/g, ''));
    if (!email) throw new Error('email is required');
    if (!coinsToAdd) throw new Error('coinsToAdd must be at least 1');

    const {
      getRazorpayPublicConfig,
      verifyRazorpayPaymentSignature,
      assertRazorpayPaymentCaptured,
    } = await import('../payment/razorpay.service.js');
    const { getRazorpayConfig } = await import('../payment/razorpay.config.js');
    const publicConfig = getRazorpayPublicConfig();
    const config = getRazorpayConfig();

    if (publicConfig.enabled) {
      const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = data || {};
      if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
        throw new Error('Complete Razorpay payment is required');
      }
      if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
        throw new Error('amountUsd must be a positive number');
      }
      verifyRazorpayPaymentSignature({
        orderId: razorpayOrderId,
        paymentId: razorpayPaymentId,
        signature: razorpaySignature,
      });
      await assertRazorpayPaymentCaptured({
        orderId: razorpayOrderId,
        paymentId: razorpayPaymentId,
        expectedAmountPaise: Math.max(100, Math.round(amountUsd * config.usdToInrRate * 100)),
        expectedNotes: {
          type: 'hq_tenant_coin_topup',
          email,
          coinsToAdd: String(coinsToAdd),
        },
      });
    }

    const tenants = await headquartersAuthService.listTenants();
    const existing = tenants.find((t) => String(t.email || '').trim().toLowerCase() === email);
    if (!existing) throw new Error('Tenant not found');
    const current = Math.max(0, Math.floor(Number(existing.subscriptionPlan?.coins) || 0));
    const next = current + coinsToAdd;
    const result = await this.setTenantCoins({ email, coins: next }, reqUser);

    try {
      const { appendTenantBillingTransaction } = await import('./hq-billing-ledger.service.js');
      await appendTenantBillingTransaction({
        tenantDbName: String(existing.tenantDbName || ''),
        tenantEmail: email,
        actorEmail: String(reqUser?.email || '').trim().toLowerCase(),
        type: 'COIN_PURCHASE',
        amount: coinsToAdd,
        balanceAfter: next,
        unit: 'coins',
        description: `HQ Razorpay coin top-up (+${coinsToAdd})`,
        reference: String(data?.razorpayPaymentId || data?.paymentReference || `hq_topup_${Date.now()}`),
      });
    } catch {
      /* ledger best-effort */
    }

    return {
      ...result,
      coinsAdded: coinsToAdd,
      previous: current,
      message: `Added ${coinsToAdd} AI coins. New balance: ${next}.`,
    };
  },

  async listAiFeatures(reqUser) {
    assertPlatformProvisioner(reqUser);
    const { hqAiFeaturesService } = await import('./hq-ai-features.service.js');
    return { features: await hqAiFeaturesService.listFeatures({ bypassCache: true }) };
  },

  async updateAiFeatures(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const { hqAiFeaturesService } = await import('./hq-ai-features.service.js');
    return hqAiFeaturesService.updateCosts(data, reqUser);
  },

  async listAiCoinPacks(reqUser) {
    assertPlatformProvisioner(reqUser);
    const { hqAiCoinPacksService } = await import('./hq-ai-coin-packs.service.js');
    return { packs: await hqAiCoinPacksService.listPacks({ includeInactive: true }) };
  },

  async saveAiCoinPacks(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const { hqAiCoinPacksService } = await import('./hq-ai-coin-packs.service.js');
    return hqAiCoinPacksService.savePacks(data, reqUser);
  },

  async listFreeJobPacks(reqUser) {
    assertPlatformProvisioner(reqUser);
    const { hqFreeJobPacksService } = await import('./hq-free-job-packs.service.js');
    return { packs: await hqFreeJobPacksService.listPacks({ includeInactive: true }) };
  },

  async saveFreeJobPacks(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const { hqFreeJobPacksService } = await import('./hq-free-job-packs.service.js');
    return hqFreeJobPacksService.savePacks(data, reqUser);
  },

  async getPhase1TokenConfig(reqUser) {
    assertPlatformProvisioner(reqUser);
    const { hqPhase1TokensService } = await import('./hq-phase1-tokens.service.js');
    return hqPhase1TokensService.getOverview({ includeInactive: true });
  },

  async savePhase1TokenPacks(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const { hqPhase1TokensService } = await import('./hq-phase1-tokens.service.js');
    return hqPhase1TokensService.savePacks(data, reqUser);
  },

  async savePhase1TokenCosts(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const { hqPhase1TokensService } = await import('./hq-phase1-tokens.service.js');
    return hqPhase1TokensService.saveServiceCosts(data, reqUser);
  },

  async savePhase1TokenEarns(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const { hqPhase1TokensService } = await import('./hq-phase1-tokens.service.js');
    return hqPhase1TokensService.saveEarnRewards(data, reqUser);
  },

  async setTenantPause(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const email = String(data?.email || '').trim().toLowerCase();
    const paused = Boolean(data?.paused);
    if (!email) throw new Error('email is required');
    const updated = await headquartersAuthService.setTenantPauseForEmail(
      email,
      paused,
      reqUser?.email || reqUser?.id,
    );
    if (!updated) throw new Error('Tenant not found');
    return {
      email: updated.email,
      status: updated.status,
      pausedAt: updated.pausedAt,
      pausedBy: updated.pausedBy,
    };
  },

  async issueTenantJobsApiKey(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const email = String(data?.email || '').trim().toLowerCase();
    if (!email) throw new Error('email is required');
    const updated = await headquartersAuthService.issueJobsApiKeyForEmail(email);
    if (!updated) throw new Error('Tenant not found');
    return {
      email: updated.email,
      jobsApiKey: updated.jobsApiKey,
      jobsApiKeyIssuedAt: updated.jobsApiKeyIssuedAt,
      jobsApiUrl: tenantJobsFeedUrl(updated.jobsApiKey),
    };
  },

  async revokeTenantJobsApiKey(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const email = String(data?.email || '').trim().toLowerCase();
    if (!email) throw new Error('email is required');
    const updated = await headquartersAuthService.revokeJobsApiKeyForEmail(email);
    if (!updated) throw new Error('Tenant not found');
    return {
      email: updated.email,
      jobsApiKey: '',
      jobsApiKeyIssuedAt: null,
      jobsApiUrl: tenantJobsFeedUrl(''),
    };
  },

  async deleteTenant(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const email = String(data?.email || '').trim().toLowerCase();
    if (!email) throw new Error('email is required');

    const hqResult = await headquartersAuthService.softDeleteTenantByEmail(email, reqUser);
    const demoResult = await hqDemosService.softDeleteDemoByEmail(email, reqUser);

    if (!hqResult?.deleted && !demoResult?.deleted) {
      throw new Error('Tenant not found');
    }

    return {
      deleted: true,
      softDeleted: true,
      email,
      tenantDbName: hqResult?.tenantDbName || null,
      databaseDropped: false,
      movedToRecycleBin: true,
    };
  },

  async listRecycleBin(reqUser) {
    assertPlatformProvisioner(reqUser);
    const deletedTenants = await headquartersAuthService.listDeletedTenants();
    const deletedDemos = await hqDemosService.listDeletedDemoRequests();
    const byEmail = new Set(
      deletedTenants.map((t) => String(t.email || '').trim().toLowerCase()).filter(Boolean),
    );

    const items = deletedTenants.map((tenant) => ({
      ...mapTenantForHqResponse(tenant),
      source: 'tenant',
    }));

    for (const demo of deletedDemos) {
      const email = String(demo.email || '').trim().toLowerCase();
      if (!email || byEmail.has(email)) continue;
      items.push({
        id: `landing-${demo.id}`,
        name: demo.fullName || demo.organizationName || demo.email,
        email: demo.email,
        loginId: demo.trialLoginId || demo.email,
        organizationType: demo.organizationType,
        organizationName: demo.organizationName || '',
        signupSource: demo.requestKind === 'purchase' ? 'landing_purchase' : 'landing_trial',
        subscriptionPlan: buildSubscriptionPlanFromDemo(demo),
        tenantDbName: demo.trialTenantDbName || '',
        tenantProvisioningMode: 'DEDICATED',
        status: 'DELETED',
        pausedAt: null,
        pausedBy: '',
        createdAt: demo.createdAt || null,
        updatedAt: demo.deletedAt || demo.createdAt || null,
        isLandingSignupOnly: true,
        isDeleted: true,
        deletedAt: demo.deletedAt || null,
        deletedBy: demo.deletedBy || '',
        source: 'landing',
      });
    }

    items.sort((a, b) => new Date(b.deletedAt || 0).getTime() - new Date(a.deletedAt || 0).getTime());
    return { items, count: items.length };
  },

  async restoreTenant(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const email = String(data?.email || '').trim().toLowerCase();
    if (!email) throw new Error('email is required');
    const hqResult = await headquartersAuthService.restoreTenantByEmail(email);
    const demoResult = await hqDemosService.restoreDemoByEmail(email);
    if (!hqResult?.restored && !demoResult?.restored) {
      throw new Error('Recycle bin item not found');
    }
    return {
      restored: true,
      email,
      tenantDbName: hqResult?.tenantDbName || null,
    };
  },

  async purgeTenant(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const email = String(data?.email || '').trim().toLowerCase();
    if (!email) throw new Error('email is required');
    const dropDatabase = data?.dropDatabase !== false;
    let hqPurged = false;
    try {
      const result = await headquartersAuthService.deleteTenantByEmail(email, { dropDatabase });
      hqPurged = Boolean(result?.deleted);
    } catch {
      hqPurged = false;
    }
    const demoResult = await hqDemosService.purgeDemoByEmail(email);
    if (!hqPurged && !demoResult?.purged) {
      throw new Error('Recycle bin item not found');
    }
    return {
      purged: true,
      email,
      databaseDropped: Boolean(hqPurged && dropDatabase),
    };
  },

  async listLeads(reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqLeadsService.listLeads();
  },

  async createLead(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqLeadsService.createLead(data, reqUser);
  },

  async updateLead(id, data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqLeadsService.updateLead(id, data, reqUser);
  },

  async deleteLead(id, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqLeadsService.deleteLead(id);
  },

  async addLeadFollowUp(id, data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqLeadsService.addFollowUp(id, data, reqUser);
  },

  async updateLeadFollowUp(id, followUpId, data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqLeadsService.updateFollowUp(id, followUpId, data, reqUser);
  },

  async completeLeadFollowUp(id, followUpId, reqUser, extra) {
    assertPlatformProvisioner(reqUser);
    return hqLeadsService.completeFollowUp(id, followUpId, reqUser, extra);
  },

  async deleteLeadFollowUp(id, followUpId, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqLeadsService.deleteFollowUp(id, followUpId, reqUser);
  },

  async addLeadRemark(id, data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqLeadsService.addRemark(id, data, reqUser);
  },

  async convertLeadToCompany(id, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqLeadsService.convertToCompany(id, reqUser);
  },

  async listDemoRequests(reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqDemosService.listDemoRequests();
  },

  async deleteDemoRequest(id, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqDemosService.deleteDemoRequest(id);
  },

  async grantDemoTrial(id, data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqTrialService.grantTrialFromDemoRequest(id, {
      trialDays: data?.trialDays,
      note: data?.note,
    });
  },

  async grantLeadTrial(id, data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqTrialService.grantTrialFromLead(id, {
      email: data?.email,
      trialDays: data?.trialDays,
      note: data?.note,
      notifyEmails: data?.notifyEmails,
    }, reqUser);
  },

  async endLeadTrial(id, data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqTrialService.endTrialFromLead(
      id,
      {
        email: data?.email,
        note: data?.note,
        tenantDbName: data?.tenantDbName,
      },
      reqUser,
    );
  },

  async listSupportTickets(reqUser, filters = {}) {
    assertPlatformProvisioner(reqUser);
    return hqTicketsService.listTickets(filters);
  },

  async updateSupportTicket(id, data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqTicketsService.updateTicket(id, data, reqUser);
  },

  async listSupportTicketMessages(id, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqTicketsService.listMessages(id, { hq: true });
  },

  async addSupportTicketMessage(id, body, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqTicketsService.addMessage(id, body, reqUser, { hq: true });
  },

  /** Phase 1 Help-page tickets (candidate portal /help → /api/hq-tickets). */
  async listHelpTickets(reqUser, filters = {}) {
    assertPlatformProvisioner(reqUser);
    return hqHelpTicketsService.listTickets(filters);
  },

  async updateHelpTicket(id, status, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqHelpTicketsService.updateTicketStatus(id, status);
  },

  async listHelpTicketMessages(id, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqHelpTicketsService.listMessages(id);
  },

  async addHelpTicketMessage(id, body, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqHelpTicketsService.addMessage(id, body, reqUser);
  },

  async listCompanies(reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCompaniesService.listCompanies();
  },

  async createCompany(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCompaniesService.createCompany(data, reqUser);
  },

  async updateCompany(id, data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCompaniesService.updateCompany(id, data, reqUser);
  },

  async uploadCompanyLogo(id, file, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCompaniesService.uploadCompanyLogo(id, file, reqUser);
  },

  async deleteCompany(id, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCompaniesService.deleteCompany(id);
  },

  async addCompanyFollowUp(id, data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCompaniesService.addFollowUp(id, data, reqUser);
  },

  async updateCompanyFollowUp(id, followUpId, data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCompaniesService.updateFollowUp(id, followUpId, data, reqUser);
  },

  async completeCompanyFollowUp(id, followUpId, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCompaniesService.completeFollowUp(id, followUpId, reqUser);
  },

  async deleteCompanyFollowUp(id, followUpId, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCompaniesService.deleteFollowUp(id, followUpId, reqUser);
  },

  async addCompanyRemark(id, data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCompaniesService.addRemark(id, data, reqUser);
  },

  async listTeamMembers(reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqTeamService.listMembers();
  },

  async getSessionAccess(reqUser) {
    const { getHqTeamMemberById } = await import('./hq-team-platform-auth.service.js');
    if (reqUser?.hqTeamMemberId) {
      const member = await getHqTeamMemberById(String(reqUser.hqTeamMemberId));
      if (!member || member.status !== 'active') {
        throw new Error('HQ team member account is inactive or missing');
      }
      return {
        isHqTeamMember: true,
        isPlatformOperator: false,
        hqTeamMemberId: member.id,
        email: member.email,
        loginId: member.loginId || '',
        hqPermissionIds: Array.isArray(member.permissionIds)
          ? member.permissionIds.map(String)
          : [],
      };
    }

    assertPlatformProvisioner(reqUser);
    return {
      isHqTeamMember: false,
      isPlatformOperator: true,
      hqPermissionIds: null,
      email: reqUser?.email || '',
      loginId: '',
    };
  },

  async createTeamMember(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqTeamService.createMember(data, reqUser);
  },

  async updateTeamMember(id, data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqTeamService.updateMember(id, data, reqUser);
  },

  async deleteTeamMember(id, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqTeamService.deleteMember(id);
  },

  async listHqPermissions(reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqRolesService.listPermissions();
  },

  async listHqRoles(reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqRolesService.listRoles();
  },

  async createHqRole(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqRolesService.createRole(data, reqUser);
  },

  async updateHqRole(id, data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqRolesService.updateRole(id, data, reqUser);
  },

  async deleteHqRole(id, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqRolesService.deleteRole(id);
  },

  async getPortalOverview(reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqPortalService.getPortalOverview();
  },

  async listAllCandidates(reqUser, params = {}) {
    assertPlatformProvisioner(reqUser);
    return hqPortalService.listAllCandidates(params);
  },

  async listKycInterviewers(reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqKycInterviewersService.listInterviewers();
  },

  async verifyKycInterviewer(reqUser, candidateId) {
    assertPlatformProvisioner(reqUser);
    return hqKycInterviewersService.verifyInterviewer(candidateId, reqUser);
  },

  async rejectKycInterviewer(reqUser, candidateId, reviewNotes) {
    assertPlatformProvisioner(reqUser);
    return hqKycInterviewersService.rejectInterviewer(candidateId, reqUser, reviewNotes);
  },

  async getCandidateBehavior(reqUser, candidateId) {
    assertPlatformProvisioner(reqUser);
    const { getCandidateBehaviorAnalysis } = await import('./hq-candidate-behavior.service.js');
    return getCandidateBehaviorAnalysis(candidateId);
  },

  async getTenantBehavior(reqUser, tenantDbName, tenantMeta = {}, range = 'week') {
    assertPlatformProvisioner(reqUser);
    const { getHqTenantBehaviorAnalysis } = await import('./hq-tenant-behavior.service.js');
    return getHqTenantBehaviorAnalysis({ tenantDbName, tenantMeta, range });
  },

  async getTenantBehaviorEngine(reqUser, tenantDbName, { range = 'week', userId } = {}) {
    assertPlatformProvisioner(reqUser);
    const { getHqTenantBehaviorEngine } = await import('./hq-tenant-behavior.service.js');
    return getHqTenantBehaviorEngine({ tenantDbName, range, userId });
  },

  /**
   * HQ Users tab: tenant admin loginId/password + tenant team member credentials.
   * Admin password comes from HQ workspace doc; team passwords from hqDisplayPassword
   * (filled on generate/reset/login).
   */
  async getTenantUsersCredentials(reqUser, tenantDbName) {
    assertPlatformProvisioner(reqUser);
    const dbName = String(tenantDbName || '').trim();
    if (!dbName) {
      const err = new Error('tenantDbName is required');
      err.code = 'VALIDATION';
      throw err;
    }

    const admin =
      (await headquartersAuthService.findTenantLoginSecretsByDbName(dbName)) || null;

    let team = [];
    try {
      team = await runWithTenantContext(dbName, async () => {
        const users = await prisma.user.findMany({
          where: { isDeleted: { not: true } },
          select: {
            id: true,
            name: true,
            firstName: true,
            lastName: true,
            email: true,
            role: true,
            isActive: true,
            status: true,
            systemRole: { select: { roleName: true } },
            credential: {
              select: {
                loginId: true,
                hqDisplayPassword: true,
                tempPasswordFlag: true,
                lastLoginAt: true,
                isLocked: true,
                inviteSentAt: true,
              },
            },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: 500,
        });

        return users.map((row) => {
          const displayName =
            String(row.name || '').trim() ||
            [row.firstName, row.lastName].filter(Boolean).join(' ').trim() ||
            row.email;
          return {
            id: row.id,
            name: displayName,
            email: row.email || '',
            role: row.systemRole?.roleName || row.role || '',
            status: row.status || (row.isActive === false ? 'INACTIVE' : 'ACTIVE'),
            loginId: row.credential?.loginId || '',
            password: row.credential?.hqDisplayPassword || '',
            tempPasswordPending: Boolean(row.credential?.tempPasswordFlag),
            isLocked: Boolean(row.credential?.isLocked),
            lastLoginAt: row.credential?.lastLoginAt
              ? new Date(row.credential.lastLoginAt).toISOString()
              : null,
            inviteSentAt: row.credential?.inviteSentAt
              ? new Date(row.credential.inviteSentAt).toISOString()
              : null,
            hasCredentials: Boolean(row.credential?.loginId),
            isTenantAdmin:
              Boolean(admin?.email) &&
              String(row.email || '')
                .trim()
                .toLowerCase() === String(admin.email).trim().toLowerCase(),
          };
        });
      });
    } catch (err) {
      console.warn(
        '[hq.getTenantUsersCredentials] tenant team load failed:',
        dbName,
        err?.message || err,
      );
      team = [];
    }

    // Prefer HQ-stored admin password; fall back to matching team row display password.
    const adminFromTeam = team.find((row) => row.isTenantAdmin);
    const adminPassword =
      String(admin?.password || '').trim() || String(adminFromTeam?.password || '').trim();

    return {
      tenantDbName: dbName,
      admin: admin
        ? {
            id: admin.id,
            name: admin.name || admin.email,
            email: admin.email,
            loginId: admin.loginId || admin.email,
            password: adminPassword,
            organizationName: admin.organizationName || '',
            status: admin.status || 'ACTIVE',
          }
        : null,
      team,
      note:
        'Passwords appear after Generate/Reset credentials or after the user signs in once. Older accounts show — until then.',
    };
  },

  async getAnalytics(reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqAnalyticsService.getAnalytics();
  },

  async listCustomReports(reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqReportsService.listReports();
  },

  async createCustomReport(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqReportsService.createReport(data, reqUser);
  },

  async updateCustomReport(id, data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqReportsService.updateReport(id, data, reqUser);
  },

  async deleteCustomReport(id, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqReportsService.deleteReport(id);
  },

  async deletePortalJob(jobId, data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqPortalService.deletePortalJob({
      jobId,
      tenantDbName: data?.tenantDbName,
    });
  },

  async setPortalJobClientVisibility(jobId, data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqPortalService.setPortalJobClientVisibility({
      jobId,
      tenantDbName: data?.tenantDbName,
      showClientNamePublicly: data?.showClientNamePublicly,
    });
  },

  async pushEligibleJobsToExternalFeeds(reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqPortalService.pushEligibleJobsToExternalFeeds();
  },

  async syncTenantJobsToPhase1(reqUser, body = {}) {
    assertPlatformProvisioner(reqUser);
    return hqPortalService.syncTenantJobsToPhase1(body);
  },

  async listPackages(reqUser) {
    assertPlatformProvisioner(reqUser);
    const packages = await hqPackagesService.listPackages();
    return {
      packages,
    };
  },

  async listPublicPackages() {
    const packages = await hqPackagesService.listPackages();
    return {
      packages,
    };
  },

  async createPackage(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const pkg = await hqPackagesService.createPackage(data);
    return { package: pkg };
  },

  async updatePackage(id, data, reqUser) {
    assertPlatformProvisioner(reqUser);
    const pkg = await hqPackagesService.updatePackage(id, data);
    return { package: pkg };
  },

  async deletePackage(id, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqPackagesService.deletePackage(id);
  },

  async listCourses(reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCoursesService.listCourses();
  },

  async listCourseEnrollments(id, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCoursesService.listCourseEnrollments(id);
  },

  async createCourse(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCoursesService.createCourse(data);
  },

  async updateCourse(id, data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCoursesService.updateCourse(id, data);
  },

  async deleteCourse(id, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCoursesService.deleteCourse(id);
  },

  async deleteCourses(ids, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCoursesService.deleteCourses(ids);
  },

  async uploadCourseThumbnail(file, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCoursesService.uploadThumbnail(file);
  },

  async uploadCourseVideo(file, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCoursesService.uploadVideo(file);
  },

  async uploadCourseCertificateBackground(file, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCoursesService.uploadCertificateBackground(file);
  },

  previewCourseCertificate(data, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCoursesService.previewCertificate(data);
  },

  async passCourseCheckpoint(courseId, enrollmentId, checkpointId, reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqCoursesService.passManualCheckpoint(courseId, enrollmentId, checkpointId);
  },

  async getBilling(reqUser) {
    assertPlatformProvisioner(reqUser);
    return hqBillingService.getBilling();
  },

  async getCandidateBillingLedger(reqUser, candidateId) {
    assertPlatformProvisioner(reqUser);
    return hqBillingService.getCandidateLedger(candidateId);
  },

  async getEmployerBillingLedger(reqUser, tenantKey) {
    assertPlatformProvisioner(reqUser);
    return hqBillingService.getEmployerLedger(tenantKey);
  },

  async lookupAccountSupport(query, reqUser) {
    assertPlatformProvisioner(reqUser);
    const { hqAccountSupportService } = await import('./hq-account-support.service.js');
    return hqAccountSupportService.lookup(query);
  },

  async regenerateAccountSupportPassword(body, reqUser) {
    assertPlatformProvisioner(reqUser);
    const { hqAccountSupportService } = await import('./hq-account-support.service.js');
    return hqAccountSupportService.regeneratePassword(body);
  },

  async impersonateAccountSupportEmployer(body, reqUser) {
    return this.createTenantImpersonationAccess(body, reqUser);
  },

  async impersonateAccountSupportEmployee(body, reqUser) {
    assertPlatformProvisioner(reqUser);
    const { hqAccountSupportService } = await import('./hq-account-support.service.js');
    return hqAccountSupportService.impersonateEmployee(body);
  },
};
