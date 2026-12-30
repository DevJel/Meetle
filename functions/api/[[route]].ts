import type { Booking, EnvLike, Role, StoredSettingsPayload } from '../../src/types/meetle.ts';
import { ALL_ROLES, canAssignRole, hasPermission, ROLE_META, type Permission } from '../../src/lib/rbac.ts';
import { buildIcsContent } from '../../src/lib/calendar.ts';
import { getPlatformMeta, isHttpUrl, normalizePlatformId } from '../../src/lib/platforms.ts';
import { isSafeAvatarUrl } from '../../src/lib/media.ts';
import {
  getConfiguredProviders,
  isValidEmail,
  provisionMeetingLink,
  randomId,
  sanitizeSlug,
  sanitizeString,
  validateBookingPayload,
  validateEventTypePayload,
} from '../../server/meetle-core.ts';
import {
  extractBearerToken,
  generateOtpCode,
  generateRandomToken,
  hashOtp,
  hashPassword,
  isStrongPassword,
  signSessionToken,
  verifyOtp,
  verifyPassword,
  verifySessionToken,
} from '../../server/auth-core.ts';
import { createEnterpriseStore, toSafeUser, type StoredUser } from '../../server/enterprise-store.ts';
import {
  buildBookingEmail,
  buildBookingShareEmail,
  buildEmailTemplatePreviews,
  buildInviteEmail,
  buildOtpEmail,
  buildSecurityAlertEmail,
  buildScheduleInviteEmail,
  buildTestEmail,
  getSmtpStatus,
  type RenderedEmail,
} from '../../server/mailer.ts';
import { buildPlatformOverview } from '../../server/platform-analytics.ts';

interface CloudflareEnv extends EnvLike {
  EMAIL_WEBHOOK_URL?: string;
  EMAIL_WEBHOOK_TOKEN?: string;
}

interface PagesContext {
  request: Request;
  env: CloudflareEnv;
  params: { route?: string | string[] };
}

const EDGE_STARTED_AT = Date.now();
const store = createEnterpriseStore();

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = await request.json();
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function resolveAuth(request: Request, env: CloudflareEnv) {
  const token = extractBearerToken(request.headers.get('authorization'));
  if (!token) return null;
  const claims = await verifySessionToken(token, env);
  if (!claims) return null;
  const user = store.getUserById(claims.sub);
  if (!user || user.status !== 'active') return null;
  const membership = store.getMembership(user.id, claims.tid);
  if (!membership || membership.status !== 'active') return null;
  return { user, tenantId: claims.tid, role: membership.role };
}

async function sendEdgeEmail(env: CloudflareEnv, tenantId: string, to: string, rendered: RenderedEmail) {
  // On Cloudflare Workers, raw TCP SMTP ports (587/465) are unavailable without Workers Email / HTTPS relay.
  // If EMAIL_WEBHOOK_URL is configured (e.g. AWS SES HTTPS relay / Resend), dispatch via HTTPS POST.
  if (env.EMAIL_WEBHOOK_URL && /^https:\/\//i.test(env.EMAIL_WEBHOOK_URL)) {
    try {
      const res = await fetch(env.EMAIL_WEBHOOK_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(env.EMAIL_WEBHOOK_TOKEN ? { Authorization: `Bearer ${env.EMAIL_WEBHOOK_TOKEN}` } : {}),
        },
        body: JSON.stringify({
          to,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
          from: getSmtpStatus(env).fromEmail,
        }),
      });
      const status = res.ok ? 'sent' : 'failed';
      store.recordEmailOutbox({
        tenantId,
        to,
        subject: rendered.subject,
        category: rendered.category,
        textPreview: rendered.textPreview,
        deliveryMode: 'webhook',
        status,
        errorMessage: res.ok ? undefined : `Relay returned HTTP ${res.status}`,
      });
      return { delivered: res.ok, deliveryMode: 'webhook' as const, status };
    } catch (err) {
      store.recordEmailOutbox({
        tenantId,
        to,
        subject: rendered.subject,
        category: rendered.category,
        textPreview: rendered.textPreview,
        deliveryMode: 'webhook',
        status: 'failed',
        errorMessage: err instanceof Error ? err.message : 'Relay error',
      });
      return { delivered: false, deliveryMode: 'webhook' as const, status: 'failed' as const };
    }
  }

  store.recordEmailOutbox({
    tenantId,
    to,
    subject: rendered.subject,
    category: rendered.category,
    textPreview: rendered.textPreview,
    deliveryMode: 'preview',
    status: 'queued_preview',
  });
  return { delivered: false, deliveryMode: 'preview' as const, status: 'queued_preview' as const };
}

async function issueSession(user: StoredUser, tenantId: string, env: CloudflareEnv) {
  const membership = store.getMembership(user.id, tenantId);
  const tenant = store.getTenantById(tenantId);
  if (!membership || !tenant) throw new Error('Membership not found');
  const token = await signSessionToken(
    { sub: user.id, tid: tenantId, role: membership.role, email: user.email },
    env,
  );
  return {
    token,
    user: toSafeUser(user),
    activeTenant: tenant,
    activeRole: membership.role,
    memberships: store.listMembershipsForUser(user.id),
  };
}

function redactBooking(b: Booking): Booking {
  return {
    ...b,
    name: 'Reserved',
    email: '',
    phone: undefined,
    company: '',
    notes: '',
    guests: [],
    meetingLink: '',
    zoomLink: '',
    meetingId: '—',
    passcode: '—',
    meetleLink: '',
  };
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, env, params } = context;
  const method = request.method.toUpperCase();
  const routeParts = Array.isArray(params.route)
    ? params.route
    : params.route
      ? params.route.split('/').filter(Boolean)
      : [];
  const routePath = '/' + routeParts.join('/');
  const origin = env.APP_URL || new URL(request.url).origin;
  const url = new URL(request.url);
  const devOtpPreview = env.ALLOW_DEV_OTP_PREVIEW === 'true';

  if (routePath === '/health' && method === 'GET') {
    return json({ status: 'ok' });
  }

  if (routePath === '/bootstrap' && method === 'GET') {
    const auth = await resolveAuth(request, env);
    const hostParam = url.searchParams.get('host');
    const tenant = auth
      ? (store.getTenantById(auth.tenantId) ?? store.getDefaultTenant())
      : (hostParam ? store.getTenantBySlug(hostParam) : null) ?? store.getDefaultTenant();
    const rawBookings = store.listBookings(tenant.id);
    const rawSettings = store.getSettingsPayload(tenant.id);
    const publicSettings: StoredSettingsPayload = auth
      ? rawSettings
      : {
          ...rawSettings,
          settings: {
            ...rawSettings.settings,
            profile: { ...rawSettings.settings.profile, email: '' },
            providers: Object.fromEntries(
              Object.entries(rawSettings.settings.providers).map(([key, cfg]) => [
                key,
                { connected: cfg.connected, account: '', autoLink: cfg.autoLink },
              ]),
            ) as StoredSettingsPayload['settings']['providers'],
          },
        };
    return json({
      eventTypes: store.listEventTypes(tenant.id),
      bookings: auth ? rawBookings : rawBookings.map(redactBooking),
      settingsPayload: publicSettings,
      liveProviders: getConfiguredProviders(env),
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        plan: tenant.plan,
        mfaRequired: tenant.mfaRequired,
        ssoEnforced: tenant.ssoEnforced,
        brandColor: tenant.brandColor,
        createdAt: tenant.createdAt,
        updatedAt: tenant.updatedAt,
      },
      setupRequired: !store.hasAnyUsers(),
      ...(auth && hasPermission(auth.role, 'smtp:manage') ? { smtpStatus: getSmtpStatus(env) } : {}),
      unreadNotifications: auth ? store.getUnreadCount(tenant.id) : 0,
    });
  }

  if (routePath === '/auth/status' && method === 'GET') {
    return json({
      setupRequired: !store.hasAnyUsers(),
    });
  }

  if (routePath === '/auth/setup' && method === 'POST') {
    if (store.hasAnyUsers()) {
      return json({ error: 'Workspace is already initialized. Please sign in.' }, 403);
    }
    const body = await readJson(request);
    const name = sanitizeString(body.name, 120);
    const email = sanitizeString(body.email, 254).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    const orgName = sanitizeString(body.orgName, 120) || 'MEETLE Workspace';
    if (!name || !isValidEmail(email)) return json({ error: 'Valid name and email are required' }, 400);
    const pwErr = isStrongPassword(password);
    if (pwErr) return json({ error: pwErr }, 400);

    const tenant = store.getDefaultTenant();
    store.updateTenant(tenant.id, {
      name: orgName,
      slug: sanitizeSlug(sanitizeString(body.orgSlug, 60) || tenant.slug),
    });
    const user = store.createUser({
      name,
      email,
      passwordHash: await hashPassword(password),
      emailVerified: true,
      mfaEnabled: Boolean(body.mfaEnabled),
    });
    store.addMembership(user.id, tenant.id, 'super_admin');
    store.recordAudit({
      tenantId: tenant.id,
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: 'super_admin',
      action: 'auth.setup',
      targetType: 'auth',
      targetId: user.id,
      summary: `Workspace "${orgName}" created by ${user.email}`,
    });
    return json(await issueSession(user, tenant.id, env), 201);
  }

  if (routePath === '/auth/login' && method === 'POST') {
    const body = await readJson(request);
    const email = sanitizeString(body.email, 254).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    const user = store.getUserByEmail(email);
    const valid = user ? await verifyPassword(password, user.passwordHash) : false;
    if (!user || !valid || user.status !== 'active') {
      return json({ error: 'Invalid email or password' }, 401);
    }
    const memberships = store.listMembershipsForUser(user.id);
    if (memberships.length === 0) return json({ error: 'No workspace membership found' }, 403);
    const tenant = memberships[0].tenant;
    if (user.mfaEnabled || tenant.mfaRequired) {
      if (!store.canSendOtp(email)) return json({ error: 'Too many OTP requests' }, 429);
      const code = generateOtpCode();
      const { salt, hash } = await hashOtp(code);
      const challengeId = randomId('otp');
      store.saveOtpChallenge({
        id: challengeId,
        userId: user.id,
        email: user.email,
        tenantId: tenant.id,
        purpose: 'mfa',
        salt,
        hash,
        attempts: 0,
        maxAttempts: 5,
        expiresAt: Date.now() + 10 * 60_000,
        createdAt: Date.now(),
      });
      const mail = buildOtpEmail({ code, orgName: tenant.name, purpose: 'mfa' });
      const delivery = await sendEdgeEmail(env, tenant.id, user.email, mail);
      return json({
        otpRequired: true,
        challengeId,
        email: user.email,
        deliveryMode: delivery.deliveryMode,
        ...(devOtpPreview && !delivery.delivered ? { previewOtp: code } : {}),
      });
    }
    store.updateUser(user.id, { lastLoginAt: new Date().toISOString() });
    return json(await issueSession(user, tenant.id, env));
  }

  if (routePath === '/auth/otp/request' && method === 'POST') {
    const body = await readJson(request);
    const email = sanitizeString(body.email, 254).toLowerCase();
    const user = store.getUserByEmail(email);
    if (!user || user.status !== 'active') return json({ error: 'No active account found for that email.' }, 404);
    if (!store.canSendOtp(email)) return json({ error: 'Rate limit reached' }, 429);
    const memberships = store.listMembershipsForUser(user.id);
    const tenant = memberships[0]?.tenant ?? store.getDefaultTenant();
    const code = generateOtpCode();
    const { salt, hash } = await hashOtp(code);
    const challengeId = randomId('otp');
    store.saveOtpChallenge({
      id: challengeId,
      userId: user.id,
      email: user.email,
      tenantId: tenant.id,
      purpose: 'login',
      salt,
      hash,
      attempts: 0,
      maxAttempts: 5,
      expiresAt: Date.now() + 10 * 60_000,
      createdAt: Date.now(),
    });
    const mail = buildOtpEmail({ code, orgName: tenant.name, purpose: 'login' });
    const delivery = await sendEdgeEmail(env, tenant.id, user.email, mail);
    return json({
      challengeId,
      email: user.email,
      expiresInSeconds: 600,
      deliveryMode: delivery.deliveryMode,
      ...(devOtpPreview && !delivery.delivered ? { previewOtp: code } : {}),
    });
  }

  if (routePath === '/auth/otp/verify' && method === 'POST') {
    const body = await readJson(request);
    const challengeId = sanitizeString(body.challengeId, 100);
    const code = sanitizeString(body.code, 12).replace(/\s+/g, '');
    const challenge = store.getOtpChallenge(challengeId);
    if (!challenge || challenge.usedAt || Date.now() > challenge.expiresAt) {
      return json({ error: 'Code invalid or expired' }, 400);
    }
    if (challenge.attempts >= challenge.maxAttempts) return json({ error: 'Too many attempts' }, 429);
    challenge.attempts += 1;
    const valid = await verifyOtp(code, challenge.salt, challenge.hash);
    if (!valid) return json({ error: 'Incorrect verification code' }, 401);
    challenge.usedAt = Date.now();
    const user = challenge.userId ? store.getUserById(challenge.userId) : store.getUserByEmail(challenge.email);
    if (!user) return json({ error: 'Account unavailable' }, 404);
    store.updateUser(user.id, { emailVerified: true, lastLoginAt: new Date().toISOString() });
    return json(await issueSession(user, challenge.tenantId, env));
  }

  if (routePath === '/auth/register' && method === 'POST') {
    const body = await readJson(request);
    const name = sanitizeString(body.name, 120);
    const email = sanitizeString(body.email, 254).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    const inviteToken = sanitizeString(body.inviteToken, 120);
    const orgName = sanitizeString(body.orgName, 120);
    if (!name || !isValidEmail(email)) return json({ error: 'Valid name and email are required' }, 400);
    const pwErr = isStrongPassword(password);
    if (pwErr) return json({ error: pwErr }, 400);
    if (store.getUserByEmail(email)) return json({ error: 'Email already registered' }, 409);

    let tenantId: string;
    let role: Role = 'org_admin';
    if (inviteToken) {
      const invite = store.getInviteByToken(inviteToken);
      if (!invite || invite.email !== email) return json({ error: 'Invalid invite' }, 400);
      tenantId = invite.tenantId;
      role = invite.role;
      store.markInviteAccepted(invite.id);
    } else {
      if (!orgName) return json({ error: 'Workspace name is required' }, 400);
      tenantId = store.createTenant({ name: orgName, plan: 'business' }).id;
    }
    const user = store.createUser({ name, email, passwordHash: await hashPassword(password), emailVerified: Boolean(inviteToken) });
    store.addMembership(user.id, tenantId, role);
    return json(await issueSession(user, tenantId, env), 201);
  }

  // Public booking creation
  if (routePath === '/bookings' && method === 'POST') {
    const auth = await resolveAuth(request, env);
    const body = await readJson(request);
    const tenant = auth
      ? (store.getTenantById(auth.tenantId) ?? store.getDefaultTenant())
      : (typeof body.hostSlug === 'string' ? store.getTenantBySlug(body.hostSlug) : null) ?? store.getDefaultTenant();
    const { data, error } = validateBookingPayload(body);
    if (error || !data) return json({ error: error || 'Invalid booking' }, 400);
    const settingsPayload = store.getSettingsPayload(tenant.id);
    const eventType = store.listEventTypes(tenant.id).find((e) => e.id === data.eventId);
    const providerConfig = settingsPayload.settings.providers[data.location];
    const generated = await provisionMeetingLink(env, {
      platform: data.location,
      autoGenerate: settingsPayload.settings.autoGenerateLinks && (providerConfig?.autoLink ?? true),
      title: `${data.eventTitle} — ${data.name}`,
      date: data.date,
      time: data.time,
      duration: data.duration,
      timezone: data.timezone,
      guests: data.guests,
      customUrl: eventType?.customUrl,
      physicalAddress: eventType?.physicalAddress,
      account: providerConfig?.account,
    });
    const id = data.id || randomId('bk');
    const now = new Date().toISOString();
    const booking: Booking = {
      ...data,
      id,
      meetingLink: generated.link,
      zoomLink: generated.link,
      meetingId: generated.meetingId,
      passcode: generated.passcode,
      meetingSource: generated.source,
      meetleLink: `${origin}/?host=${encodeURIComponent(tenant.slug)}&booking=${encodeURIComponent(id)}`,
      createdAt: now,
      updatedAt: now,
    };
    store.upsertBooking(tenant.id, booking);
    const mail = buildBookingEmail({
      kind: 'booking_confirm',
      booking,
      hostName: settingsPayload.settings.profile.name,
      orgName: tenant.name,
    });
    await sendEdgeEmail(env, tenant.id, booking.email, mail);
    store.addNotification({
      tenantId: tenant.id,
      category: 'booking',
      title: `New booking: ${booking.eventTitle}`,
      message: `${booking.name} booked ${booking.date} at ${booking.time}.`,
    });
    return json({ booking }, 201);
  }

  // Protected routes below
  const auth = await resolveAuth(request, env);
  if (!auth) return json({ error: 'Authentication required' }, 401);

  const checkPerm = (p: Permission) => {
    if (!hasPermission(auth.role, p)) {
      return json({ error: `Permission "${p}" required` }, 403);
    }
    return null;
  };

  if (routePath === '/auth/me' && method === 'GET') {
    return json({
      user: toSafeUser(auth.user),
      activeTenant: store.getTenantById(auth.tenantId),
      activeRole: auth.role,
      memberships: store.listMembershipsForUser(auth.user.id),
      unreadNotifications: store.getUnreadCount(auth.tenantId),
    });
  }

  if (routePath === '/auth/switch-tenant' && method === 'POST') {
    const body = await readJson(request);
    const tenantId = sanitizeString(body.tenantId, 100);
    if (!store.getMembership(auth.user.id, tenantId)) return json({ error: 'Access denied' }, 403);
    return json(await issueSession(auth.user, tenantId, env));
  }

  if (routePath === '/auth/mfa' && method === 'PATCH') {
    const body = await readJson(request);
    const updated = store.updateUser(auth.user.id, { mfaEnabled: Boolean(body.enabled) });
    return json({ user: updated ? toSafeUser(updated) : toSafeUser(auth.user) });
  }

  if (routePath === '/auth/logout' && method === 'POST') {
    return json({ ok: true });
  }

  if (routePath === '/event-types' && method === 'POST') {
    const denied = checkPerm('event_types:write_own');
    if (denied) return denied;
    const { data, error } = validateEventTypePayload(await readJson(request));
    if (error || !data) return json({ error: error || 'Invalid event type' }, 400);
    return json({ eventType: store.upsertEventType(auth.tenantId, data) }, 201);
  }

  if (routeParts[0] === 'event-types' && routeParts[1]) {
    const id = decodeURIComponent(routeParts[1]);
    if (method === 'PUT' || method === 'PATCH') {
      const denied = checkPerm('event_types:write_own');
      if (denied) return denied;
      const { data, error } = validateEventTypePayload(await readJson(request), id);
      if (error || !data) return json({ error: error || 'Invalid event type' }, 400);
      return json({ eventType: store.upsertEventType(auth.tenantId, data) });
    }
    if (method === 'DELETE') {
      const denied = checkPerm('event_types:write_own');
      if (denied) return denied;
      store.deleteEventType(auth.tenantId, id);
      return json({ deleted: true, id });
    }
  }

  if (routePath === '/bookings' && method === 'GET') {
    const denied = checkPerm('bookings:read_own');
    if (denied) return denied;
    return json({ bookings: store.listBookings(auth.tenantId) });
  }

  if (routeParts[0] === 'bookings' && routeParts[1]) {
    const id = decodeURIComponent(routeParts[1]);
    if (routeParts[2] === 'ics' && method === 'GET') {
      const booking = store.getBooking(auth.tenantId, id);
      if (!booking) return json({ error: 'Not found' }, 404);
      const { settings } = store.getSettingsPayload(auth.tenantId);
      return new Response(buildIcsContent(booking, settings.profile.name, settings.profile.email), {
        headers: {
          'content-type': 'text/calendar; charset=utf-8',
          'content-disposition': `attachment; filename="meetle-${id.slice(0, 10)}.ics"`,
        },
      });
    }
    if (method === 'PATCH' || method === 'PUT') {
      const denied = checkPerm('bookings:write_own');
      if (denied) return denied;
      const existing = store.getBooking(auth.tenantId, id);
      if (!existing) return json({ error: 'Booking not found' }, 404);
      const { data, error } = validateBookingPayload({ ...existing, ...(await readJson(request)), id });
      if (error || !data) return json({ error: error || 'Invalid booking' }, 400);
      const updated: Booking = { ...existing, ...data, id, updatedAt: new Date().toISOString() };
      return json({ booking: store.upsertBooking(auth.tenantId, updated) });
    }
    if (method === 'DELETE') {
      const denied = checkPerm('bookings:write_own');
      if (denied) return denied;
      store.deleteBooking(auth.tenantId, id);
      return json({ deleted: true, id });
    }
  }

  if (routePath === '/settings' && method === 'PUT') {
    const denied = checkPerm('settings:manage');
    if (denied) return denied;
    const body = await readJson(request);
    const current = store.getSettingsPayload(auth.tenantId);
    const next: StoredSettingsPayload = {
      settings: body.settings && typeof body.settings === 'object'
        ? { ...current.settings, ...(body.settings as StoredSettingsPayload['settings']) }
        : current.settings,
      hours: Array.isArray(body.hours) ? (body.hours as StoredSettingsPayload['hours']) : current.hours,
      blocked: Array.isArray(body.blocked) ? body.blocked.filter((d): d is string => typeof d === 'string') : current.blocked,
      timezone: sanitizeString(body.timezone, 80) || current.timezone,
    };
    return json({ settingsPayload: store.saveSettingsPayload(auth.tenantId, next) });
  }

  if (routePath === '/admin/team' && method === 'GET') {
    const denied = checkPerm('members:read');
    if (denied) return denied;
    return json({ members: store.listTeamMembers(auth.tenantId), invites: store.listInvites(auth.tenantId) });
  }

  if (routePath === '/admin/invites' && method === 'POST') {
    const denied = checkPerm('members:invite');
    if (denied) return denied;
    const body = await readJson(request);
    const email = sanitizeString(body.email, 254).toLowerCase();
    const role = (typeof body.role === 'string' && ALL_ROLES.includes(body.role as Role) ? body.role : 'host') as Role;
    if (!isValidEmail(email) || !canAssignRole(auth.role, role)) return json({ error: 'Invalid invite' }, 400);
    const token = generateRandomToken(24);
    const invite = store.createInvite({ tenantId: auth.tenantId, email, role, invitedBy: auth.user.email, token });
    const inviteUrl = `${origin}/?invite=${encodeURIComponent(token)}`;
    const tenant = store.getTenantById(auth.tenantId) ?? store.getDefaultTenant();
    const delivery = await sendEdgeEmail(env, auth.tenantId, email, buildInviteEmail({
      orgName: tenant.name,
      roleLabel: ROLE_META[role].label,
      invitedBy: auth.user.name,
      inviteUrl,
    }));
    return json({ invite: { ...invite, token: undefined }, inviteUrl, deliveryMode: delivery.deliveryMode }, 201);
  }

  if (routeParts[0] === 'admin' && routeParts[1] === 'members' && routeParts[2]) {
    const membershipId = decodeURIComponent(routeParts[2]);
    if (method === 'PATCH') {
      const denied = checkPerm('members:manage_roles');
      if (denied) return denied;
      const role = (await readJson(request)).role as Role;
      if (!ALL_ROLES.includes(role) || !canAssignRole(auth.role, role)) return json({ error: 'Forbidden role' }, 403);
      const updated = store.updateMembershipRole(membershipId, auth.tenantId, role);
      return updated ? json({ membership: updated }) : json({ error: 'Not found' }, 404);
    }
    if (method === 'DELETE') {
      const denied = checkPerm('members:remove');
      if (denied) return denied;
      return json({ deleted: store.removeMembership(membershipId, auth.tenantId) });
    }
  }

  if (routePath === '/admin/tenants' && method === 'GET') {
    return json({
      tenants: auth.role === 'super_admin'
        ? store.listAllTenants()
        : store.listMembershipsForUser(auth.user.id).map((m) => m.tenant),
    });
  }

  if (routePath === '/admin/tenants' && method === 'POST') {
    const denied = checkPerm('tenants:create');
    if (denied) return denied;
    const body = await readJson(request);
    const name = sanitizeString(body.name, 120);
    if (!name) return json({ error: 'Name required' }, 400);
    const tenant = store.createTenant({ name, plan: 'business' });
    store.addMembership(auth.user.id, tenant.id, auth.role === 'super_admin' ? 'super_admin' : 'org_admin');
    return json({ tenant }, 201);
  }

  if (routePath === '/admin/tenants/current' && method === 'PATCH') {
    const denied = checkPerm('tenants:manage');
    if (denied) return denied;
    const body = await readJson(request);
    const updated = store.updateTenant(auth.tenantId, {
      ...(typeof body.name === 'string' && body.name.trim() ? { name: sanitizeString(body.name, 120) } : {}),
      ...(typeof body.mfaRequired === 'boolean' ? { mfaRequired: body.mfaRequired } : {}),
      ...(typeof body.ssoEnforced === 'boolean' ? { ssoEnforced: body.ssoEnforced } : {}),
    });
    return json({ tenant: updated });
  }

  if (routePath === '/admin/notifications' && method === 'GET') {
    return json({ notifications: store.listNotifications(auth.tenantId), unreadCount: store.getUnreadCount(auth.tenantId) });
  }

  if (routePath === '/admin/notifications/read-all' && method === 'POST') {
    return json({ updated: store.markAllNotificationsRead(auth.tenantId), unreadCount: 0 });
  }

  if (routePath === '/admin/email-outbox' && method === 'GET') {
    const denied = checkPerm('smtp:manage');
    if (denied) return denied;
    return json({ smtpStatus: getSmtpStatus(env), outbox: store.listEmailOutbox(auth.tenantId) });
  }

  if (routePath === '/admin/email-templates' && method === 'GET') {
    const denied = checkPerm('smtp:manage');
    if (denied) return denied;
    const tenant = store.getTenantById(auth.tenantId) ?? store.getDefaultTenant();
    const settingsPayload = store.getSettingsPayload(auth.tenantId);
    const templates = buildEmailTemplatePreviews({
      orgName: tenant.name,
      brandColor: tenant.brandColor,
      origin: new URL(request.url).origin,
      hostName: settingsPayload.settings.profile.name || auth.user.name,
      hostEmail: settingsPayload.settings.profile.email || auth.user.email,
      smtp: getSmtpStatus(env),
    });
    return json({ templates });
  }

  if (routePath === '/admin/email/test' && method === 'POST') {
    const denied = checkPerm('notifications:send_test');
    if (denied) return denied;
    const to = sanitizeString((await readJson(request)).to, 254).toLowerCase() || auth.user.email;
    if (!isValidEmail(to)) return json({ error: 'Enter a valid recipient email' }, 400);
    const tenant = store.getTenantById(auth.tenantId) ?? store.getDefaultTenant();
    const smtp = getSmtpStatus(env);
    const result = await sendEdgeEmail(
      env,
      auth.tenantId,
      to,
      buildTestEmail(tenant.name, to, smtp.host, {
        port: smtp.port,
        region: smtp.region,
        secure: smtp.secure,
        brandColor: tenant.brandColor,
      }),
    );
    return json({ ...result, smtpStatus: smtp });
  }

  if (routePath === '/admin/audit-logs' && method === 'GET') {
    const denied = checkPerm('audit:read');
    if (denied) return denied;
    return json({ logs: store.listAuditLogs(auth.tenantId) });
  }

  // Super Admin — Platform-Wide Control Plane
  if (routePath === '/platform/overview' && method === 'GET') {
    if (auth.role !== 'super_admin') return json({ error: 'Super Admin platform privileges are required.' }, 403);
    return json(buildPlatformOverview(store, env, EDGE_STARTED_AT));
  }

  if (routePath === '/platform/activity' && method === 'GET') {
    if (auth.role !== 'super_admin') return json({ error: 'Super Admin platform privileges are required.' }, 403);
    return json({ activity: store.listAllPlatformAudit(80) });
  }

  if (routeParts[0] === 'platform' && routeParts[1] === 'users' && routeParts[2] && !routeParts[3] && method === 'PATCH') {
    if (auth.role !== 'super_admin') return json({ error: 'Super Admin platform privileges are required.' }, 403);
    const userId = decodeURIComponent(routeParts[2]);
    const target = store.getUserById(userId);
    if (!target) return json({ error: 'User not found' }, 404);
    const body = await readJson(request);
    const patch: Partial<StoredUser> = {};
    let securityEvent: { title: string; summary: string; severity: 'info' | 'warning' | 'critical' } | null = null;
    if (body.status === 'active' || body.status === 'suspended') {
      if (target.id === auth.user.id && body.status === 'suspended') {
        return json({ error: 'You cannot suspend your own Super Admin account.' }, 400);
      }
      if (body.status !== target.status) {
        patch.status = body.status;
        securityEvent = {
          title: body.status === 'suspended' ? 'Account suspended by Platform Admin' : 'Account reactivated by Platform Admin',
          summary: `${auth.user.name} (${auth.user.email}) changed your MEETLE account status to ${body.status}.`,
          severity: body.status === 'suspended' ? 'critical' : 'info',
        };
      }
    }
    if (typeof body.mfaEnabled === 'boolean' && body.mfaEnabled !== target.mfaEnabled) {
      patch.mfaEnabled = body.mfaEnabled;
      if (!securityEvent) {
        securityEvent = {
          title: body.mfaEnabled ? 'Email OTP MFA enabled by Platform Admin' : 'Email OTP MFA disabled by Platform Admin',
          summary: `${auth.user.name} (${auth.user.email}) ${body.mfaEnabled ? 'enabled' : 'disabled'} Email OTP MFA on your account.`,
          severity: body.mfaEnabled ? 'info' : 'warning',
        };
      }
    }
    if (typeof body.emailVerified === 'boolean' && body.emailVerified !== target.emailVerified) {
      patch.emailVerified = body.emailVerified;
    }
    const updated = Object.keys(patch).length > 0 ? store.updateUser(target.id, patch) ?? target : target;
    if (Object.keys(patch).length > 0) {
      store.recordAudit({
        tenantId: auth.tenantId,
        actorUserId: auth.user.id,
        actorEmail: auth.user.email,
        actorRole: auth.role,
        action: 'platform.user_updated',
        targetType: 'user',
        targetId: target.id,
        summary: `Updated platform user ${target.email} (${Object.keys(patch).join(', ')})`,
      });
      if (securityEvent) {
        const originTenant = store.getTenantById(auth.tenantId) ?? store.getDefaultTenant();
        await sendEdgeEmail(
          env,
          auth.tenantId,
          target.email,
          buildSecurityAlertEmail({
            orgName: originTenant.name,
            eventTitle: securityEvent.title,
            summary: securityEvent.summary,
            actorEmail: auth.user.email,
            severity: securityEvent.severity,
            actionUrl: `${origin}/login`,
            actionLabel: 'Open MEETLE',
            brandColor: originTenant.brandColor,
          }),
        );
      }
    }
    return json({ user: toSafeUser(updated) });
  }

  if (routeParts[0] === 'platform' && routeParts[1] === 'users' && routeParts[2] && routeParts[3] === 'role' && method === 'PATCH') {
    if (auth.role !== 'super_admin') return json({ error: 'Super Admin platform privileges are required.' }, 403);
    const userId = decodeURIComponent(routeParts[2]);
    const target = store.getUserById(userId);
    if (!target) return json({ error: 'User not found' }, 404);
    const body = await readJson(request);
    const tenantId = sanitizeString(body.tenantId, 100);
    const roleRaw = sanitizeString(body.role, 32) as Role;
    const targetTenant = tenantId ? store.getTenantById(tenantId) : null;
    if (!targetTenant) return json({ error: 'Target workspace not found' }, 404);
    if (!ALL_ROLES.includes(roleRaw)) return json({ error: 'Invalid role selected' }, 400);
    if (target.id === auth.user.id && tenantId === auth.tenantId && roleRaw !== 'super_admin') {
      return json({ error: 'You cannot demote your own Super Admin role.' }, 400);
    }
    const existingMembership = store.getMembership(target.id, tenantId);
    const membership = existingMembership
      ? store.updateMembershipRole(existingMembership.id, tenantId, roleRaw)
      : store.addMembership(target.id, tenantId, roleRaw);
    store.recordAudit({
      tenantId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'platform.role_updated',
      targetType: 'member',
      targetId: target.id,
      summary: `Set ${target.email} role to ${ROLE_META[roleRaw].label} in ${targetTenant.name}`,
    });
    await sendEdgeEmail(
      env,
      tenantId,
      target.email,
      buildSecurityAlertEmail({
        orgName: targetTenant.name,
        eventTitle: `Role updated to ${ROLE_META[roleRaw].label}`,
        summary: `${auth.user.name} (${auth.user.email}) updated your role in ${targetTenant.name} to ${ROLE_META[roleRaw].label}.`,
        actorEmail: auth.user.email,
        severity: roleRaw === 'super_admin' || roleRaw === 'org_admin' ? 'warning' : 'info',
        actionUrl: `${origin}/dashboard`,
        actionLabel: 'Open Workspace',
        brandColor: targetTenant.brandColor,
      }),
    );
    return json({ membership });
  }

  if (routeParts[0] === 'platform' && routeParts[1] === 'tenants' && routeParts[2] && method === 'PATCH') {
    if (auth.role !== 'super_admin') return json({ error: 'Super Admin platform privileges are required.' }, 403);
    const tenantId = decodeURIComponent(routeParts[2]);
    const existing = store.getTenantById(tenantId);
    if (!existing) return json({ error: 'Workspace not found' }, 404);
    const body = await readJson(request);
    const patch: Record<string, unknown> = {};
    if (typeof body.name === 'string' && body.name.trim()) patch.name = sanitizeString(body.name, 120);
    if (body.plan === 'starter' || body.plan === 'business' || body.plan === 'enterprise') patch.plan = body.plan;
    if (typeof body.mfaRequired === 'boolean') patch.mfaRequired = body.mfaRequired;
    if (typeof body.ssoEnforced === 'boolean') patch.ssoEnforced = body.ssoEnforced;
    if (typeof body.brandColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(body.brandColor)) {
      patch.brandColor = body.brandColor;
    }
    const updated = store.updateTenant(tenantId, patch);
    store.recordAudit({
      tenantId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'platform.tenant_updated',
      targetType: 'tenant',
      targetId: tenantId,
      summary: `Updated workspace "${existing.name}" (${Object.keys(patch).join(', ') || 'no changes'})`,
    });
    return json({ tenant: updated });
  }

  if (routePath === '/meetings/generate' && method === 'POST') {
    const body = await readJson(request);
    const platform = normalizePlatformId(body.platform, 'ms_teams');
    const settingsPayload = store.getSettingsPayload(auth.tenantId);
    const generated = await provisionMeetingLink(env, {
      platform,
      autoGenerate: true,
      title: sanitizeString(body.title, 120) || 'MEETLE Meeting',
      date: sanitizeString(body.date, 20) || new Date().toISOString().slice(0, 10),
      time: sanitizeString(body.time, 10) || '10:00',
      duration: Number(body.duration) || 30,
      timezone: sanitizeString(body.timezone, 80) || settingsPayload.timezone,
      account: settingsPayload.settings.providers[platform]?.account,
    });
    return json({ meeting: generated });
  }

  if (routePath === '/auth/profile' && method === 'PATCH') {
    const body = await readJson(request);
    const patch: Partial<StoredUser> = {};
    if (typeof body.name === 'string') {
      const cleanName = sanitizeString(body.name, 120);
      if (!cleanName) return json({ error: 'Display name cannot be empty' }, 400);
      patch.name = cleanName;
      const parts = cleanName.split(/\s+/).filter(Boolean);
      patch.initials = parts.length >= 2
        ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
        : (parts[0]?.slice(0, 2) || 'ML').toUpperCase();
    }
    if (typeof body.title === 'string') patch.title = sanitizeString(body.title, 100);
    if ('avatarUrl' in body) {
      if (body.avatarUrl === '' || body.avatarUrl === null) {
        patch.avatarUrl = undefined;
      } else if (isSafeAvatarUrl(body.avatarUrl)) {
        patch.avatarUrl = body.avatarUrl.trim();
      } else {
        return json({ error: 'Avatar must be PNG, JPG, or WebP under 250 KB, or an HTTPS URL.' }, 400);
      }
    }
    const updatedUser = store.updateUser(auth.user.id, patch) ?? auth.user;
    const settingsPayload = store.getSettingsPayload(auth.tenantId);
    let updatedSettings: StoredSettingsPayload | undefined;
    if (
      hasPermission(auth.role, 'settings:manage') ||
      settingsPayload.settings.profile.email.toLowerCase() === auth.user.email.toLowerCase()
    ) {
      const nextProfile = { ...settingsPayload.settings.profile };
      if (patch.name) {
        nextProfile.name = patch.name;
        nextProfile.initials = updatedUser.initials;
      }
      if ('title' in patch) nextProfile.title = patch.title;
      if ('avatarUrl' in patch) nextProfile.avatarUrl = patch.avatarUrl;
      if (typeof body.handle === 'string' && body.handle.trim()) nextProfile.handle = sanitizeSlug(body.handle);
      if (typeof body.tagline === 'string') nextProfile.tagline = sanitizeString(body.tagline, 120);
      if (typeof body.bio === 'string') nextProfile.bio = sanitizeString(body.bio, 600);
      updatedSettings = store.saveSettingsPayload(auth.tenantId, {
        ...settingsPayload,
        settings: { ...settingsPayload.settings, profile: nextProfile },
      });
    }
    return json({ user: toSafeUser(updatedUser), ...(updatedSettings ? { settingsPayload: updatedSettings } : {}) });
  }

  if (routeParts[0] === 'bookings' && routeParts[1] && routeParts[2] === 'share' && method === 'POST') {
    const id = decodeURIComponent(routeParts[1]);
    const existing = store.getBooking(auth.tenantId, id);
    if (!existing) return json({ error: 'Booking not found' }, 404);
    const body = await readJson(request);
    const recipients = Array.from(
      new Set(
        (Array.isArray(body.recipients) ? body.recipients : [])
          .map((e) => sanitizeString(e, 254).toLowerCase())
          .filter((e) => isValidEmail(e)),
      ),
    ).slice(0, 10);
    if (recipients.length === 0) return json({ error: 'Add at least one valid email address' }, 400);
    if (!store.canSendInviteEmails(auth.user.id, recipients.length)) {
      return json({ error: 'Too many invite emails sent recently.' }, 429);
    }
    const tenant = store.getTenantById(auth.tenantId) ?? store.getDefaultTenant();
    const mail = buildBookingShareEmail({
      orgName: tenant.name,
      hostName: auth.user.name,
      booking: existing,
      note: sanitizeString(body.note, 500) || undefined,
    });
    let lastMode = 'preview';
    for (const recipient of recipients) {
      const result = await sendEdgeEmail(env, auth.tenantId, recipient, mail);
      lastMode = result.deliveryMode;
    }
    return json({ sent: recipients.length, deliveryMode: lastMode });
  }

  if (routePath === '/invites/schedule' && method === 'POST') {
    const body = await readJson(request);
    const recipients = Array.from(
      new Set(
        (Array.isArray(body.recipients) ? body.recipients : [])
          .map((e) => sanitizeString(e, 254).toLowerCase())
          .filter((e) => isValidEmail(e)),
      ),
    ).slice(0, 10);
    if (recipients.length === 0) return json({ error: 'Add at least one valid email address' }, 400);
    if (!store.canSendInviteEmails(auth.user.id, recipients.length)) {
      return json({ error: 'Too many invite emails sent recently.' }, 429);
    }
    const tenant = store.getTenantById(auth.tenantId) ?? store.getDefaultTenant();
    const settingsPayload = store.getSettingsPayload(auth.tenantId);
    const eventId = sanitizeString(body.eventId, 100);
    const event = eventId ? store.listEventTypes(auth.tenantId).find((ev) => ev.id === eventId) : undefined;
    const handle = settingsPayload.settings.profile.handle || tenant.slug;
    const defaultBookingUrl = event
      ? `${origin}/book?host=${encodeURIComponent(handle)}&event=${encodeURIComponent(event.slug)}`
      : `${origin}/book?host=${encodeURIComponent(handle)}`;
    const suppliedUrl = sanitizeString(body.bookingUrl, 500);
    const bookingUrl = suppliedUrl && isHttpUrl(suppliedUrl) ? suppliedUrl : defaultBookingUrl;
    const platformsLabel = event
      ? Array.from(new Set([event.location, ...(event.allowedPlatforms || [])]))
          .slice(0, 4)
          .map((pid) => getPlatformMeta(pid).shortLabel)
          .join(', ')
      : undefined;
    const mail = buildScheduleInviteEmail({
      orgName: tenant.name,
      hostName: auth.user.name,
      recipientName: sanitizeString(body.recipientName, 100) || undefined,
      eventTitle: event?.title,
      duration: event?.duration,
      platformsLabel,
      bookingUrl,
      message: sanitizeString(body.message, 800) || undefined,
    });
    let lastMode = 'preview';
    for (const recipient of recipients) {
      const result = await sendEdgeEmail(env, auth.tenantId, recipient, mail);
      lastMode = result.deliveryMode;
    }
    return json({ sent: recipients.length, deliveryMode: lastMode, recipients, bookingUrl }, 201);
  }

  return json({ error: 'Not found' }, 404);
}
