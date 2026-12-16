import prisma from '../../shared/prisma';
import { logger } from '../../shared/logger';
import { sendGenericEmail } from '../../shared/email/resend.service';
import { PolicyService } from '../policies/policy.service';
import { NotificationSettingsConfig } from '../policies/policy-rules';
import {
  NOTIFICATION_EVENTS,
  NotificationEventDef,
  NotificationEventKey,
  getEventDef,
} from './notification-events';

type UserPrefs = {
  inApp?: boolean;
  email?: boolean;
  events?: Record<string, { inApp?: boolean; email?: boolean }>;
};

export type NotifyInput = {
  tenantId?: string | null;
  event: NotificationEventKey;
  /** User ids (User.id) */
  userIds?: string[];
  /** Employee record ids (Employee.id) – resolved to their linked user */
  employeeIds?: string[];
  title: string;
  description: string;
  relatedPath?: string;
  relatedId?: string;
  /** Optional rich email. If omitted, a standard layout from title/description is used. */
  email?: { subject?: string; html?: string; text?: string };
  /** Skip the email channel (caller already sent / will send its own email). */
  skipEmail?: boolean;
  /** Never notify these users (e.g. the actor themselves). */
  excludeUserIds?: string[];
};

export type ResolvedChannel = { inApp: boolean; email: boolean };

function isObjectId(value?: string | null) {
  return Boolean(value && /^[0-9a-fA-F]{24}$/.test(String(value)));
}

export class NotificationService {
  // ─── Settings ────────────────────────────────────────────────────────────

  static async getTenantSettings(tenantId: string) {
    const rules = await PolicyService.getActiveRules(tenantId);
    const settings: NotificationSettingsConfig = rules.notificationSettings || {};
    return {
      inAppEnabled: settings.inAppEnabled !== false,
      emailEnabled: settings.emailEnabled !== false,
      events: NOTIFICATION_EVENTS.map((def) => {
        const override = settings.events?.[def.key] || {};
        return {
          ...def,
          inApp: def.supportsInApp ? (override.inApp ?? def.defaultInApp) : false,
          email: def.supportsEmail ? (override.email ?? def.defaultEmail) : false,
        };
      }),
    };
  }

  static async updateTenantSettings(
    tenantId: string,
    userId: string,
    input: {
      inAppEnabled?: boolean;
      emailEnabled?: boolean;
      events?: Record<string, { inApp?: boolean; email?: boolean }>;
    }
  ) {
    const rules = await PolicyService.getActiveRules(tenantId);
    const current: NotificationSettingsConfig = rules.notificationSettings || {};

    const events: Record<string, { inApp?: boolean; email?: boolean }> = { ...(current.events || {}) };
    for (const [key, value] of Object.entries(input.events || {})) {
      const def = getEventDef(key);
      if (!def) continue;
      events[key] = {
        inApp: def.supportsInApp ? Boolean(value?.inApp) : false,
        email: def.supportsEmail ? Boolean(value?.email) : false,
      };
    }

    const next: NotificationSettingsConfig = {
      inAppEnabled: input.inAppEnabled !== undefined ? Boolean(input.inAppEnabled) : current.inAppEnabled !== false,
      emailEnabled: input.emailEnabled !== undefined ? Boolean(input.emailEnabled) : current.emailEnabled !== false,
      events,
    };

    await PolicyService.updateActiveRules(tenantId, userId, { notificationSettings: next });
    return this.getTenantSettings(tenantId);
  }

  static async getUserPreferences(userId: string, tenantId?: string | null) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { notificationPrefs: true },
    });
    const prefs = ((user?.notificationPrefs as UserPrefs | null) || {}) as UserPrefs;
    const tenant = tenantId ? await this.getTenantSettings(tenantId) : null;

    return {
      inApp: prefs.inApp !== false,
      email: prefs.email !== false,
      tenantInAppEnabled: tenant ? tenant.inAppEnabled : true,
      tenantEmailEnabled: tenant ? tenant.emailEnabled : true,
      events: NOTIFICATION_EVENTS.map((def) => {
        const tenantEvent = tenant?.events.find((e) => e.key === def.key);
        const override = prefs.events?.[def.key] || {};
        return {
          key: def.key,
          label: def.label,
          description: def.description,
          group: def.group,
          allowUserOverride: def.allowUserOverride,
          supportsInApp: def.supportsInApp,
          supportsEmail: def.supportsEmail,
          tenantInApp: tenantEvent ? tenantEvent.inApp : def.defaultInApp,
          tenantEmail: tenantEvent ? tenantEvent.email : def.defaultEmail,
          inApp: override.inApp !== false,
          email: override.email !== false,
        };
      }),
    };
  }

  static async updateUserPreferences(
    userId: string,
    tenantId: string | null | undefined,
    input: { inApp?: boolean; email?: boolean; events?: Record<string, { inApp?: boolean; email?: boolean }> }
  ) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { notificationPrefs: true } });
    if (!user) throw new Error('User not found');
    const current = ((user.notificationPrefs as UserPrefs | null) || {}) as UserPrefs;

    const events: Record<string, { inApp?: boolean; email?: boolean }> = { ...(current.events || {}) };
    for (const [key, value] of Object.entries(input.events || {})) {
      const def = getEventDef(key);
      if (!def || !def.allowUserOverride) continue;
      events[key] = {
        inApp: value?.inApp !== false,
        email: value?.email !== false,
      };
    }

    const next: UserPrefs = {
      inApp: input.inApp !== undefined ? Boolean(input.inApp) : current.inApp !== false,
      email: input.email !== undefined ? Boolean(input.email) : current.email !== false,
      events,
    };

    await prisma.user.update({ where: { id: userId }, data: { notificationPrefs: next as any } });
    return this.getUserPreferences(userId, tenantId);
  }

  // ─── Resolution ──────────────────────────────────────────────────────────

  static resolveChannels(
    def: NotificationEventDef,
    tenant: NotificationSettingsConfig,
    userPrefs: UserPrefs | null
  ): ResolvedChannel {
    const tenantEvent = tenant.events?.[def.key] || {};
    const tenantInApp = tenant.inAppEnabled !== false && def.supportsInApp && (tenantEvent.inApp ?? def.defaultInApp);
    const tenantEmail = tenant.emailEnabled !== false && def.supportsEmail && (tenantEvent.email ?? def.defaultEmail);

    if (!def.allowUserOverride) {
      return { inApp: tenantInApp, email: tenantEmail };
    }
    const prefs = userPrefs || {};
    const userEvent = prefs.events?.[def.key] || {};
    return {
      inApp: tenantInApp && prefs.inApp !== false && userEvent.inApp !== false,
      email: tenantEmail && prefs.email !== false && userEvent.email !== false,
    };
  }

  /** Tenant-only check, used by flows without a user (e.g. welcome email). */
  static async isEmailEnabledForTenant(tenantId: string | null | undefined, event: NotificationEventKey) {
    const def = getEventDef(event);
    if (!def) return true;
    if (!tenantId) return def.defaultEmail;
    try {
      const rules = await PolicyService.getActiveRules(tenantId);
      return this.resolveChannels(def, rules.notificationSettings || {}, null).email;
    } catch {
      return def.defaultEmail;
    }
  }

  // ─── Dispatch ────────────────────────────────────────────────────────────

  /** Notify users. Never throws — notifications must not break business flows. */
  static async notify(input: NotifyInput) {
    try {
      const def = getEventDef(input.event);
      if (!def) return { created: 0, emailed: 0 };

      const userIdSet = new Set<string>((input.userIds || []).filter(isObjectId));

      const employeeIds = (input.employeeIds || []).filter(isObjectId);
      if (employeeIds.length) {
        const employees = await prisma.employee.findMany({
          where: { id: { in: employeeIds } },
          select: { userId: true },
        });
        employees.forEach((e) => e.userId && userIdSet.add(e.userId));
      }
      (input.excludeUserIds || []).forEach((id) => userIdSet.delete(id));
      if (userIdSet.size === 0) return { created: 0, emailed: 0 };

      const users = await prisma.user.findMany({
        where: { id: { in: Array.from(userIdSet) }, status: 'ACTIVE' },
        select: { id: true, email: true, displayName: true, tenantId: true, notificationPrefs: true },
      });

      const tenantId = input.tenantId || users.find((u) => u.tenantId)?.tenantId || null;
      const rules = tenantId ? await PolicyService.getActiveRules(tenantId) : null;
      const tenantSettings = rules?.notificationSettings || {};

      let created = 0;
      let emailed = 0;

      for (const user of users) {
        const channels = this.resolveChannels(def, tenantSettings, (user.notificationPrefs as UserPrefs | null) || null);
        let emailSent = false;

        if (channels.email && user.email && !input.skipEmail) {
          const result = await sendGenericEmail({
            to: user.email,
            subject: input.email?.subject || input.title,
            html: input.email?.html,
            text: input.email?.text,
            heading: input.title,
            message: input.description,
            ctaLabel: input.relatedPath ? 'Open in HRMS' : undefined,
            ctaPath: input.relatedPath,
          });
          emailSent = Boolean(result.sent);
          if (emailSent) emailed++;
        }

        if (channels.inApp) {
          await prisma.notification.create({
            data: {
              tenantId: isObjectId(tenantId) ? tenantId : null,
              userId: user.id,
              event: input.event,
              type: def.type,
              title: input.title,
              description: input.description,
              relatedPath: input.relatedPath,
              relatedId: input.relatedId,
              emailSent,
            },
          });
          created++;
        }
      }

      return { created, emailed };
    } catch (error: any) {
      logger.error('notification.notify.failed', { event: input.event, error: error?.message });
      return { created: 0, emailed: 0 };
    }
  }

  /** Notify every active HR / Admin of a tenant (optionally plus extra users). */
  static async notifyTenantHr(input: Omit<NotifyInput, 'userIds' | 'employeeIds'> & { extraUserIds?: string[] }) {
    if (!input.tenantId) return { created: 0, emailed: 0 };
    try {
      const hr = await prisma.user.findMany({
        where: { tenantId: input.tenantId, role: { in: ['ADMIN', 'HR'] }, status: 'ACTIVE' },
        select: { id: true },
      });
      return this.notify({
        ...input,
        userIds: [...hr.map((u) => u.id), ...(input.extraUserIds || [])],
      });
    } catch (error: any) {
      logger.error('notification.notifyTenantHr.failed', { error: error?.message });
      return { created: 0, emailed: 0 };
    }
  }

  /** Broadcast to every active user in a tenant. */
  static async notifyTenantAll(input: Omit<NotifyInput, 'userIds' | 'employeeIds'>) {
    if (!input.tenantId) return { created: 0, emailed: 0 };
    try {
      const users = await prisma.user.findMany({
        where: { tenantId: input.tenantId, status: 'ACTIVE' },
        select: { id: true },
      });
      return this.notify({ ...input, userIds: users.map((u) => u.id) });
    } catch (error: any) {
      logger.error('notification.notifyTenantAll.failed', { error: error?.message });
      return { created: 0, emailed: 0 };
    }
  }

  // ─── Inbox ───────────────────────────────────────────────────────────────

  static async listForUser(userId: string, opts: { unreadOnly?: boolean; limit?: number } = {}) {
    const items = await prisma.notification.findMany({
      where: { userId, ...(opts.unreadOnly ? { isRead: false } : {}) },
      orderBy: { createdAt: 'desc' },
      take: Math.min(opts.limit || 100, 300),
    });
    const unreadCount = await prisma.notification.count({ where: { userId, isRead: false } });
    return { items, unreadCount };
  }

  static async markRead(userId: string, id: string) {
    if (!isObjectId(id)) return { updated: 0 };
    const res = await prisma.notification.updateMany({ where: { id, userId }, data: { isRead: true } });
    return { updated: res.count };
  }

  static async markAllRead(userId: string) {
    const res = await prisma.notification.updateMany({ where: { userId, isRead: false }, data: { isRead: true } });
    return { updated: res.count };
  }
}
