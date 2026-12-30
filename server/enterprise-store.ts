import type {
  AuditLogEntry,
  Booking,
  EmailOutboxItem,
  EventType,
  Membership,
  MembershipWithTenant,
  NotificationCategory,
  NotificationItem,
  PlatformActivityEntry,
  PlatformId,
  PlatformTenantSummary,
  PlatformUserSummary,
  Role,
  SafeUser,
  StoredSettingsPayload,
  TeamInvite,
  TeamMember,
  Tenant,
} from '../src/types/meetle.ts';
import {
  DEFAULT_EVENT_TYPES,
  createDefaultSettingsPayload,
} from '../src/lib/defaults.ts';
import { ROLE_HIERARCHY } from '../src/lib/rbac.ts';
import { randomId, sanitizeSlug } from './meetle-core.ts';

export interface StoredUser extends SafeUser {
  passwordHash: string;
}

export interface StoredOtpChallenge {
  id: string;
  userId?: string;
  email: string;
  tenantId: string;
  purpose: 'login' | 'mfa' | 'verify';
  salt: string;
  hash: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: number; // epoch ms
  usedAt?: number;
  createdAt: number;
}

export const DEFAULT_TENANT_ID = 'tn-default';

export function toSafeUser(user: StoredUser): SafeUser {
  const { passwordHash: _omitted, ...safe } = user;
  return safe;
}

export function createEnterpriseStore() {
  const nowIso = new Date().toISOString();

  const defaultTenant: Tenant = {
    id: DEFAULT_TENANT_ID,
    name: 'MEETLE Workspace',
    slug: 'jelvan',
    plan: 'enterprise',
    domain: 'meetle.app',
    mfaRequired: false,
    ssoEnforced: false,
    brandColor: '#0c7a5c',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const tenants = new Map<string, Tenant>([[defaultTenant.id, defaultTenant]]);
  const users = new Map<string, StoredUser>();
  const usersByEmail = new Map<string, string>();
  const memberships = new Map<string, Membership>();
  const invites = new Map<string, TeamInvite>();
  const invitesByToken = new Map<string, string>();
  const otpChallenges = new Map<string, StoredOtpChallenge>();
  const otpRateWindow = new Map<string, number[]>(); // email -> timestamps (ms)
  const inviteRateWindow = new Map<string, number[]>(); // userId -> timestamps (ms)

  // Tenant-scoped resources
  const eventTypesByTenant = new Map<string, Map<string, EventType>>();
  const bookingsByTenant = new Map<string, Map<string, Booking>>();
  const settingsByTenant = new Map<string, StoredSettingsPayload>();
  const notificationsByTenant = new Map<string, NotificationItem[]>();
  const outboxByTenant = new Map<string, EmailOutboxItem[]>();
  const auditByTenant = new Map<string, AuditLogEntry[]>();

  function ensureTenantBuckets(tenantId: string) {
    if (!eventTypesByTenant.has(tenantId)) {
      eventTypesByTenant.set(
        tenantId,
        new Map(DEFAULT_EVENT_TYPES.map((ev) => [ev.id, structuredClone(ev)])),
      );
    }
    if (!bookingsByTenant.has(tenantId)) {
      bookingsByTenant.set(tenantId, new Map());
    }
    if (!settingsByTenant.has(tenantId)) {
      settingsByTenant.set(tenantId, createDefaultSettingsPayload());
    }
    if (!notificationsByTenant.has(tenantId)) {
      notificationsByTenant.set(tenantId, []);
    }
    if (!outboxByTenant.has(tenantId)) {
      outboxByTenant.set(tenantId, []);
    }
    if (!auditByTenant.has(tenantId)) {
      auditByTenant.set(tenantId, []);
    }
  }

  ensureTenantBuckets(DEFAULT_TENANT_ID);

  return {
    getDefaultTenant(): Tenant {
      return structuredClone(tenants.get(DEFAULT_TENANT_ID) || defaultTenant);
    },

    hasAnyUsers(): boolean {
      return users.size > 0;
    },

    getTenantById(id: string): Tenant | null {
      const t = tenants.get(id);
      return t ? structuredClone(t) : null;
    },

    getTenantBySlug(slug: string): Tenant | null {
      const clean = slug.trim().toLowerCase();
      for (const tenant of tenants.values()) {
        if (tenant.slug === clean) return structuredClone(tenant);
      }
      return null;
    },

    listAllTenants(): Tenant[] {
      return Array.from(tenants.values()).map((t) => structuredClone(t));
    },

    createTenant(input: {
      name: string;
      slug?: string;
      plan?: Tenant['plan'];
      domain?: string;
      brandColor?: string;
      mfaRequired?: boolean;
      ssoEnforced?: boolean;
    }): Tenant {
      const baseSlug = sanitizeSlug(input.slug || input.name);
      let slug = baseSlug;
      let suffix = 1;
      while (this.getTenantBySlug(slug)) {
        slug = `${baseSlug}-${suffix++}`;
      }
      const now = new Date().toISOString();
      const tenant: Tenant = {
        id: randomId('tn'),
        name: input.name.trim(),
        slug,
        plan: input.plan || 'business',
        domain: input.domain?.trim() || undefined,
        brandColor: input.brandColor || '#0c7a5c',
        mfaRequired: Boolean(input.mfaRequired),
        ssoEnforced: Boolean(input.ssoEnforced),
        createdAt: now,
        updatedAt: now,
      };
      tenants.set(tenant.id, tenant);
      ensureTenantBuckets(tenant.id);
      return structuredClone(tenant);
    },

    updateTenant(id: string, patch: Partial<Tenant>): Tenant | null {
      const existing = tenants.get(id);
      if (!existing) return null;
      const updated: Tenant = {
        ...existing,
        ...patch,
        id: existing.id,
        updatedAt: new Date().toISOString(),
      };
      tenants.set(id, updated);
      return structuredClone(updated);
    },

    getUserByEmail(email: string): StoredUser | null {
      const id = usersByEmail.get(email.trim().toLowerCase());
      return id ? (users.get(id) ?? null) : null;
    },

    getUserById(id: string): StoredUser | null {
      return users.get(id) ?? null;
    },

    createUser(input: {
      email: string;
      name: string;
      passwordHash: string;
      emailVerified?: boolean;
      mfaEnabled?: boolean;
    }): StoredUser {
      const cleanEmail = input.email.trim().toLowerCase();
      const parts = input.name.trim().split(/\s+/).filter(Boolean);
      const initials =
        parts.length >= 2
          ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
          : (parts[0]?.slice(0, 2) || 'ML').toUpperCase();
      const now = new Date().toISOString();
      const user: StoredUser = {
        id: randomId('usr'),
        email: cleanEmail,
        name: input.name.trim(),
        initials,
        passwordHash: input.passwordHash,
        emailVerified: Boolean(input.emailVerified),
        mfaEnabled: Boolean(input.mfaEnabled),
        status: 'active',
        createdAt: now,
      };
      users.set(user.id, user);
      usersByEmail.set(cleanEmail, user.id);
      return user;
    },

    updateUser(id: string, patch: Partial<StoredUser>): StoredUser | null {
      const existing = users.get(id);
      if (!existing) return null;
      const updated = { ...existing, ...patch, id: existing.id };
      users.set(id, updated);
      return updated;
    },

    addMembership(userId: string, tenantId: string, role: Role): Membership {
      const existing = this.getMembership(userId, tenantId);
      if (existing) {
        existing.role = role;
        existing.status = 'active';
        memberships.set(existing.id, existing);
        return structuredClone(existing);
      }
      const m: Membership = {
        id: randomId('mem'),
        userId,
        tenantId,
        role,
        status: 'active',
        createdAt: new Date().toISOString(),
      };
      memberships.set(m.id, m);
      return structuredClone(m);
    },

    getMembership(userId: string, tenantId: string): Membership | null {
      for (const m of memberships.values()) {
        if (m.userId === userId && m.tenantId === tenantId) return m;
      }
      return null;
    },

    listMembershipsForUser(userId: string): MembershipWithTenant[] {
      const out: MembershipWithTenant[] = [];
      for (const m of memberships.values()) {
        if (m.userId !== userId || m.status !== 'active') continue;
        const tenant = tenants.get(m.tenantId);
        if (tenant) {
          out.push({ ...structuredClone(m), tenant: structuredClone(tenant) });
        }
      }
      return out;
    },

    listTeamMembers(tenantId: string): TeamMember[] {
      const list: TeamMember[] = [];
      for (const m of memberships.values()) {
        if (m.tenantId !== tenantId) continue;
        const user = users.get(m.userId);
        if (!user) continue;
        list.push({
          membershipId: m.id,
          userId: user.id,
          email: user.email,
          name: user.name,
          initials: user.initials,
          title: user.title,
          avatarUrl: user.avatarUrl,
          role: m.role,
          status: m.status,
          emailVerified: user.emailVerified,
          mfaEnabled: user.mfaEnabled,
          lastLoginAt: user.lastLoginAt,
          joinedAt: m.createdAt,
        });
      }
      return list;
    },

    updateMembershipRole(membershipId: string, tenantId: string, role: Role): Membership | null {
      const m = memberships.get(membershipId);
      if (!m || m.tenantId !== tenantId) return null;
      m.role = role;
      memberships.set(m.id, m);
      return structuredClone(m);
    },

    removeMembership(membershipId: string, tenantId: string): boolean {
      const m = memberships.get(membershipId);
      if (!m || m.tenantId !== tenantId) return false;
      return memberships.delete(membershipId);
    },

    // Invites
    createInvite(input: {
      tenantId: string;
      email: string;
      role: Role;
      invitedBy: string;
      token: string;
    }): TeamInvite {
      const invite: TeamInvite = {
        id: randomId('inv'),
        tenantId: input.tenantId,
        email: input.email.trim().toLowerCase(),
        role: input.role,
        invitedBy: input.invitedBy,
        token: input.token,
        expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        createdAt: new Date().toISOString(),
      };
      invites.set(invite.id, invite);
      invitesByToken.set(input.token, invite.id);
      return structuredClone(invite);
    },

    listInvites(tenantId: string): TeamInvite[] {
      return Array.from(invites.values())
        .filter((inv) => inv.tenantId === tenantId && !inv.acceptedAt)
        .map(({ token: _omit, ...safe }) => safe);
    },

    getInviteByToken(token: string): TeamInvite | null {
      const id = invitesByToken.get(token);
      if (!id) return null;
      const inv = invites.get(id);
      if (!inv || inv.acceptedAt) return null;
      if (new Date(inv.expiresAt).getTime() < Date.now()) return null;
      return structuredClone(inv);
    },

    markInviteAccepted(id: string): void {
      const inv = invites.get(id);
      if (!inv) return;
      inv.acceptedAt = new Date().toISOString();
      if (inv.token) invitesByToken.delete(inv.token);
      invites.set(id, inv);
    },

    revokeInvite(id: string, tenantId: string): boolean {
      const inv = invites.get(id);
      if (!inv || inv.tenantId !== tenantId) return false;
      if (inv.token) invitesByToken.delete(inv.token);
      return invites.delete(id);
    },

    // OTP Challenges + Rate Limiting (max 5 requests per email per 15 min)
    canSendOtp(email: string): boolean {
      const key = email.trim().toLowerCase();
      const now = Date.now();
      const windowStart = now - 15 * 60_000;
      const recent = (otpRateWindow.get(key) || []).filter((ts) => ts > windowStart);
      if (recent.length >= 5) {
        otpRateWindow.set(key, recent);
        return false;
      }
      recent.push(now);
      otpRateWindow.set(key, recent);
      return true;
    },

    saveOtpChallenge(challenge: StoredOtpChallenge): void {
      otpChallenges.set(challenge.id, challenge);
    },

    getOtpChallenge(id: string): StoredOtpChallenge | null {
      return otpChallenges.get(id) ?? null;
    },

    // Rate limiting for outbound invite/share emails (max 20 per user per 15 min)
    canSendInviteEmails(userId: string, count = 1): boolean {
      const now = Date.now();
      const windowStart = now - 15 * 60_000;
      const recent = (inviteRateWindow.get(userId) || []).filter((ts) => ts > windowStart);
      if (recent.length + count > 20) {
        inviteRateWindow.set(userId, recent);
        return false;
      }
      for (let i = 0; i < count; i++) recent.push(now);
      inviteRateWindow.set(userId, recent);
      return true;
    },

    // Tenant-scoped Event Types
    listEventTypes(tenantId: string): EventType[] {
      ensureTenantBuckets(tenantId);
      return Array.from(eventTypesByTenant.get(tenantId)!.values()).filter((e) => !e.deleted);
    },

    upsertEventType(tenantId: string, ev: EventType): EventType {
      ensureTenantBuckets(tenantId);
      eventTypesByTenant.get(tenantId)!.set(ev.id, structuredClone(ev));
      return ev;
    },

    deleteEventType(tenantId: string, id: string): boolean {
      ensureTenantBuckets(tenantId);
      return eventTypesByTenant.get(tenantId)!.delete(id);
    },

    // Tenant-scoped Bookings
    listBookings(tenantId: string): Booking[] {
      ensureTenantBuckets(tenantId);
      return Array.from(bookingsByTenant.get(tenantId)!.values()).sort((a, b) =>
        (a.date + a.time).localeCompare(b.date + b.time),
      );
    },

    getBooking(tenantId: string, id: string): Booking | null {
      ensureTenantBuckets(tenantId);
      return bookingsByTenant.get(tenantId)!.get(id) ?? null;
    },

    upsertBooking(tenantId: string, booking: Booking): Booking {
      ensureTenantBuckets(tenantId);
      bookingsByTenant.get(tenantId)!.set(booking.id, structuredClone(booking));
      return booking;
    },

    deleteBooking(tenantId: string, id: string): boolean {
      ensureTenantBuckets(tenantId);
      return bookingsByTenant.get(tenantId)!.delete(id);
    },

    // Tenant-scoped Settings
    getSettingsPayload(tenantId: string): StoredSettingsPayload {
      ensureTenantBuckets(tenantId);
      return structuredClone(settingsByTenant.get(tenantId)!);
    },

    saveSettingsPayload(tenantId: string, payload: StoredSettingsPayload): StoredSettingsPayload {
      ensureTenantBuckets(tenantId);
      settingsByTenant.set(tenantId, structuredClone(payload));
      return structuredClone(payload);
    },

    // Notifications
    addNotification(input: {
      tenantId: string;
      userId?: string;
      category: NotificationCategory;
      title: string;
      message: string;
      link?: string;
    }): NotificationItem {
      ensureTenantBuckets(input.tenantId);
      const item: NotificationItem = {
        id: randomId('ntf'),
        tenantId: input.tenantId,
        userId: input.userId,
        category: input.category,
        title: input.title,
        message: input.message,
        read: false,
        link: input.link,
        createdAt: new Date().toISOString(),
      };
      const list = notificationsByTenant.get(input.tenantId)!;
      list.unshift(item);
      if (list.length > 200) list.length = 200;
      return item;
    },

    listNotifications(tenantId: string): NotificationItem[] {
      ensureTenantBuckets(tenantId);
      return notificationsByTenant.get(tenantId)!.map((n) => ({ ...n }));
    },

    markNotificationRead(tenantId: string, id: string): boolean {
      ensureTenantBuckets(tenantId);
      const item = notificationsByTenant.get(tenantId)!.find((n) => n.id === id);
      if (!item) return false;
      item.read = true;
      return true;
    },

    markAllNotificationsRead(tenantId: string): number {
      ensureTenantBuckets(tenantId);
      let count = 0;
      for (const item of notificationsByTenant.get(tenantId)!) {
        if (!item.read) {
          item.read = true;
          count++;
        }
      }
      return count;
    },

    getUnreadCount(tenantId: string): number {
      ensureTenantBuckets(tenantId);
      return notificationsByTenant.get(tenantId)!.filter((n) => !n.read).length;
    },

    // Email Outbox (redacts raw OTP secrets)
    recordEmailOutbox(item: Omit<EmailOutboxItem, 'id' | 'createdAt'>): EmailOutboxItem {
      ensureTenantBuckets(item.tenantId);
      const entry: EmailOutboxItem = {
        ...item,
        id: randomId('eml'),
        createdAt: new Date().toISOString(),
      };
      const list = outboxByTenant.get(item.tenantId)!;
      list.unshift(entry);
      if (list.length > 100) list.length = 100;
      return entry;
    },

    listEmailOutbox(tenantId: string): EmailOutboxItem[] {
      ensureTenantBuckets(tenantId);
      return outboxByTenant.get(tenantId)!.map((e) => ({ ...e }));
    },

    // Audit Logs
    recordAudit(input: Omit<AuditLogEntry, 'id' | 'createdAt'>): AuditLogEntry {
      ensureTenantBuckets(input.tenantId);
      const entry: AuditLogEntry = {
        ...input,
        id: randomId('aud'),
        createdAt: new Date().toISOString(),
      };
      const list = auditByTenant.get(input.tenantId)!;
      list.unshift(entry);
      if (list.length > 500) list.length = 500;
      return entry;
    },

    listAuditLogs(tenantId: string): AuditLogEntry[] {
      ensureTenantBuckets(tenantId);
      return auditByTenant.get(tenantId)!.map((a) => ({ ...a }));
    },

    // Platform Admin (global cross-tenant read/aggregation — strictly super_admin only)
    listPlatformUsers(): PlatformUserSummary[] {
      const todayAllBookings: Array<{ tenantId: string; email: string }> = [];
      for (const [tid, bMap] of bookingsByTenant.entries()) {
        for (const b of bMap.values()) {
          todayAllBookings.push({ tenantId: tid, email: b.email.toLowerCase() });
        }
      }
      const list: PlatformUserSummary[] = [];
      for (const u of users.values()) {
        const userMemberships = Array.from(memberships.values())
          .filter((m) => m.userId === u.id)
          .map((m) => {
            const tenant = tenants.get(m.tenantId);
            return {
              membershipId: m.id,
              tenantId: m.tenantId,
              tenantName: tenant?.name || m.tenantId,
              tenantSlug: tenant?.slug || 'workspace',
              role: m.role,
              status: m.status,
              joinedAt: m.createdAt,
            };
          });
        let highestRole: Role = 'viewer';
        for (const m of userMemberships) {
          if (ROLE_HIERARCHY[m.role] > ROLE_HIERARCHY[highestRole]) {
            highestRole = m.role;
          }
        }
        const tenantIds = new Set(userMemberships.map((m) => m.tenantId));
        const bookingCount = todayAllBookings.filter(
          (b) => tenantIds.has(b.tenantId) || b.email === u.email.toLowerCase(),
        ).length;
        list.push({
          id: u.id,
          email: u.email,
          name: u.name,
          initials: u.initials,
          title: u.title,
          avatarUrl: u.avatarUrl,
          status: u.status === 'suspended' ? 'suspended' : 'active',
          emailVerified: u.emailVerified,
          mfaEnabled: u.mfaEnabled,
          highestRole,
          bookingCount,
          createdAt: u.createdAt,
          lastLoginAt: u.lastLoginAt,
          memberships: userMemberships,
        });
      }
      return list.sort(
        (a, b) => ROLE_HIERARCHY[b.highestRole] - ROLE_HIERARCHY[a.highestRole] || a.name.localeCompare(b.name),
      );
    },

    listPlatformTenants(): PlatformTenantSummary[] {
      const todayKey = new Date().toISOString().slice(0, 10);
      const out: PlatformTenantSummary[] = [];
      for (const tenant of tenants.values()) {
        ensureTenantBuckets(tenant.id);
        const memberCount = Array.from(memberships.values()).filter((m) => m.tenantId === tenant.id).length;
        const tenantBookings = Array.from(bookingsByTenant.get(tenant.id)!.values());
        const tenantEvents = Array.from(eventTypesByTenant.get(tenant.id)!.values());
        const pendingInviteCount = Array.from(invites.values()).filter(
          (inv) => inv.tenantId === tenant.id && !inv.acceptedAt && Date.parse(inv.expiresAt) > Date.now(),
        ).length;
        const tenantOutbox = outboxByTenant.get(tenant.id)!;
        const unreadNotifications = notificationsByTenant.get(tenant.id)!.filter((n) => !n.read).length;

        out.push({
          ...structuredClone(tenant),
          memberCount,
          bookingCount: tenantBookings.length,
          upcomingBookingCount: tenantBookings.filter((b) => b.date >= todayKey).length,
          eventTypeCount: tenantEvents.length,
          activeEventTypeCount: tenantEvents.filter((e) => e.active).length,
          pendingInviteCount,
          unreadNotifications,
          emailsSent: tenantOutbox.filter((e) => e.status === 'sent').length,
          emailsFailed: tenantOutbox.filter((e) => e.status === 'failed').length,
          emailsQueued: tenantOutbox.filter((e) => e.status === 'queued_preview').length,
        });
      }
      return out;
    },

    listAllPlatformBookings(): Array<{ tenantId: string; booking: Booking }> {
      const out: Array<{ tenantId: string; booking: Booking }> = [];
      for (const [tid, bMap] of bookingsByTenant.entries()) {
        for (const booking of bMap.values()) {
          out.push({ tenantId: tid, booking: structuredClone(booking) });
        }
      }
      return out;
    },

    listAllPlatformOutbox(): EmailOutboxItem[] {
      const out: EmailOutboxItem[] = [];
      for (const list of outboxByTenant.values()) {
        out.push(...list.map((e) => ({ ...e })));
      }
      return out.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    },

    listAllPlatformAudit(limit = 60): PlatformActivityEntry[] {
      const out: PlatformActivityEntry[] = [];
      for (const [tid, list] of auditByTenant.entries()) {
        const tenantName = tenants.get(tid)?.name || tid;
        for (const entry of list) {
          out.push({ ...entry, tenantName });
        }
      }
      return out.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, limit);
    },

    countAllMemberships(): number {
      return memberships.size;
    },

    countPlatformUsageByPlatform(): Record<PlatformId, number> {
      const counts = {} as Record<PlatformId, number>;
      for (const bMap of bookingsByTenant.values()) {
        for (const b of bMap.values()) {
          counts[b.location] = (counts[b.location] || 0) + 1;
        }
      }
      return counts;
    },
  };
}

export type EnterpriseStore = ReturnType<typeof createEnterpriseStore>;
