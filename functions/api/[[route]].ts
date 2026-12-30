import type {
  Booking,
  CampaignAudienceType,
  EmailCampaign,
  EmailFolder,
  EmailTemplateCategory,
  EnvLike,
  LeadActivity,
  LeadSource,
  LeadStage,
  McpToolId,
  Role,
  StoredSettingsPayload,
} from '../../src/types/meetle.ts';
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
import {
  applyMergeTags,
  composeFinalEmailHtml,
  htmlToPlainText,
  normalizeEmailAddress,
  normalizeEmailList,
  sanitizeEmailHtml,
} from '../../server/email-platform.ts';
import {
  buildPlatformBindings,
  buildPlatformOverview,
  ensureEnvPlatformAdmin,
  getPublicPlatformSettings,
  sanitizePlatformConfigPatch,
} from '../../server/platform-analytics.ts';
import {
  buildWorkspaceAiContext,
  executeMcpTool,
  generateMcpTokenPlaintext,
  handleMcpJsonRpc,
  isSafeExternalMcpUrl,
  sanitizeHexColor,
  sha256Hex,
} from '../../server/mcp-engine.ts';

interface CloudflareEnv extends EnvLike {
  EMAIL_WEBHOOK_URL?: string;
  EMAIL_WEBHOOK_TOKEN?: string;
  EMAIL_INBOUND_SECRET?: string;
  GEMINI_API_KEY?: string;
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

function safeEqualsEdge(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function normalizeIsoEdge(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

const EDGE_EMAIL_FOLDERS = new Set<EmailFolder>(['inbox', 'sent', 'outbox', 'scheduled', 'archived', 'trash']);
const EDGE_TEMPLATE_CATEGORIES = new Set<EmailTemplateCategory>([
  'newsletter',
  'announcement',
  'outreach',
  'follow_up',
  'promotion',
  'transactional',
  'custom',
]);
const EDGE_AUDIENCE_TYPES = new Set<CampaignAudienceType>([
  'manual',
  'leads_all',
  'leads_stage',
  'bookings',
]);
const EDGE_VALID_LEAD_STAGES = new Set<LeadStage>([
  'new',
  'contacted',
  'qualified',
  'proposal',
  'won',
  'lost',
]);

let envAdminSeeded = false;

async function issueSession(user: StoredUser, tenantId: string, env: CloudflareEnv) {
  const userMemberships = store.listMembershipsForUser(user.id);
  const superAdminMembership = userMemberships.find((m) => m.role === 'super_admin' && m.status === 'active');
  const requested = store.getMembership(user.id, tenantId);
  const effectiveTenantId = requested?.role === 'super_admin'
    ? tenantId
    : superAdminMembership?.tenant.id || tenantId;
  const membership = store.getMembership(user.id, effectiveTenantId);
  const tenant = store.getTenantById(effectiveTenantId);
  if (!membership || !tenant) throw new Error('Membership not found');
  const config = store.getPlatformConfig();
  const isPlatformAdmin = Boolean(superAdminMembership);
  const ttlSeconds = Math.max(1, Math.min(168, config.sessionTtlHours || 12)) * 3600;
  const token = await signSessionToken(
    { sub: user.id, tid: effectiveTenantId, role: membership.role, email: user.email },
    env,
    ttlSeconds,
  );
  return {
    token,
    user: toSafeUser(user),
    activeTenant: tenant,
    activeRole: membership.role,
    memberships: userMemberships,
    isPlatformAdmin,
    defaultRoute: isPlatformAdmin ? ('/platform-admin' as const) : ('/dashboard' as const),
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

  if (!envAdminSeeded) {
    envAdminSeeded = true;
    await ensureEnvPlatformAdmin(store, env);
  }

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
      platformSettings: getPublicPlatformSettings(store.getPlatformConfig()),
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
    const clientIp = request.headers.get('cf-connecting-ip') || 'edge';
    const rateKey = `${email}|${clientIp}`;
    if (!store.canAttemptLogin(rateKey)) {
      return json({ error: 'Too many failed sign-in attempts. Please wait 15 minutes or reset your password.' }, 429);
    }
    const user = store.getUserByEmail(email);
    const valid = user ? await verifyPassword(password, user.passwordHash) : false;
    if (!user || !valid || user.status !== 'active') {
      store.recordLoginFailure(rateKey);
      return json({ error: 'Invalid email or password' }, 401);
    }
    store.clearLoginFailures(rateKey);
    const memberships = store.listMembershipsForUser(user.id);
    if (memberships.length === 0) return json({ error: 'No workspace membership found' }, 403);
    const tenant =
      memberships.find((m) => m.role === 'super_admin' && m.status === 'active')?.tenant ??
      memberships[0].tenant;
    const platformConfig = store.getPlatformConfig();
    if (user.mfaEnabled || tenant.mfaRequired || platformConfig.requireMfaGlobal) {
      if (!store.canSendOtp(email)) return json({ error: 'Too many OTP requests' }, 429);
      const code = generateOtpCode();
      const { salt, hash } = await hashOtp(code);
      const challengeId = randomId('otp');
      const otpTtlMs = Math.max(2, Math.min(30, platformConfig.otpExpiryMinutes || 10)) * 60_000;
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
        expiresAt: Date.now() + otpTtlMs,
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
    const tenant =
      memberships.find((m) => m.role === 'super_admin' && m.status === 'active')?.tenant ??
      memberships[0]?.tenant ??
      store.getDefaultTenant();
    const platformConfig = store.getPlatformConfig();
    const otpTtlSec = Math.max(2, Math.min(30, platformConfig.otpExpiryMinutes || 10)) * 60;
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
      expiresAt: Date.now() + otpTtlSec * 1000,
      createdAt: Date.now(),
    });
    const mail = buildOtpEmail({ code, orgName: tenant.name, purpose: 'login' });
    const delivery = await sendEdgeEmail(env, tenant.id, user.email, mail);
    return json({
      challengeId,
      email: user.email,
      expiresInSeconds: otpTtlSec,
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
    const platformConfig = store.getPlatformConfig();
    const pwErr = platformConfig.enforceStrongPasswords
      ? isStrongPassword(password)
      : password.length < 8
        ? 'Password must be at least 8 characters long'
        : null;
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
      if (!platformConfig.allowPublicSignup) {
        return json({ error: 'Public self-signup is currently disabled by Platform Admin.' }, 403);
      }
      if (!orgName) return json({ error: 'Workspace name is required' }, 400);
      tenantId = store.createTenant({
        name: orgName,
        plan: platformConfig.defaultPlan || 'business',
        mfaRequired: platformConfig.requireMfaGlobal,
      }).id;
    }
    const user = store.createUser({ name, email, passwordHash: await hashPassword(password), emailVerified: Boolean(inviteToken) });
    store.addMembership(user.id, tenantId, role);
    return json(await issueSession(user, tenantId, env), 201);
  }

  if (routePath === '/auth/password/reset/request' && method === 'POST') {
    const body = await readJson(request);
    const email = sanitizeString(body.email, 254).toLowerCase();
    if (!isValidEmail(email)) return json({ error: 'Enter a valid email address' }, 400);
    const message = 'If an active account exists for that email, a 6-digit reset code has been sent.';
    const user = store.getUserByEmail(email);
    if (!user || user.status !== 'active') return json({ message });
    if (!store.canSendOtp(email)) return json({ error: 'Too many code requests. Please wait 15 minutes.' }, 429);
    const memberships = store.listMembershipsForUser(user.id);
    const tenant = memberships[0]?.tenant ?? store.getDefaultTenant();
    const platformConfig = store.getPlatformConfig();
    const otpTtlSec = Math.max(2, Math.min(30, platformConfig.otpExpiryMinutes || 10)) * 60;
    const code = generateOtpCode();
    const { salt, hash } = await hashOtp(code);
    const challengeId = randomId('otp');
    store.saveOtpChallenge({
      id: challengeId,
      userId: user.id,
      email: user.email,
      tenantId: tenant.id,
      purpose: 'reset',
      salt,
      hash,
      attempts: 0,
      maxAttempts: 5,
      expiresAt: Date.now() + otpTtlSec * 1000,
      createdAt: Date.now(),
    });
    const mail = buildOtpEmail({ code, orgName: tenant.name, purpose: 'verify', brandColor: tenant.brandColor });
    const delivery = await sendEdgeEmail(env, tenant.id, user.email, mail);
    return json({
      challengeId,
      deliveryMode: delivery.deliveryMode,
      message,
      ...(devOtpPreview && !delivery.delivered ? { previewOtp: code } : {}),
    });
  }

  if (routePath === '/auth/password/reset/confirm' && method === 'POST') {
    const body = await readJson(request);
    const challengeId = sanitizeString(body.challengeId, 100);
    const code = sanitizeString(body.code, 12).replace(/\s+/g, '');
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    const platformConfig = store.getPlatformConfig();
    const pwErr = platformConfig.enforceStrongPasswords
      ? isStrongPassword(newPassword)
      : newPassword.length < 8
        ? 'Password must be at least 8 characters long'
        : null;
    if (pwErr) return json({ error: pwErr }, 400);
    const challenge = store.getOtpChallenge(challengeId);
    if (!challenge || challenge.purpose !== 'reset' || challenge.usedAt || Date.now() > challenge.expiresAt) {
      return json({ error: 'Reset code is invalid or expired.' }, 400);
    }
    if (challenge.attempts >= challenge.maxAttempts) return json({ error: 'Too many invalid attempts.' }, 429);
    challenge.attempts += 1;
    const valid = await verifyOtp(code, challenge.salt, challenge.hash);
    if (!valid) return json({ error: 'Incorrect verification code.' }, 401);
    challenge.usedAt = Date.now();
    const user = challenge.userId ? store.getUserById(challenge.userId) : store.getUserByEmail(challenge.email);
    if (!user || user.status !== 'active') return json({ error: 'Account unavailable.' }, 404);
    store.updateUser(user.id, { passwordHash: await hashPassword(newPassword) });
    const clientIp = request.headers.get('cf-connecting-ip') || 'edge';
    store.clearLoginFailures(`${user.email}|${clientIp}`);
    const tenant = store.getTenantById(challenge.tenantId) ?? store.getDefaultTenant();
    await sendEdgeEmail(
      env,
      tenant.id,
      user.email,
      buildSecurityAlertEmail({
        orgName: tenant.name,
        eventTitle: 'Your password was reset',
        summary: 'Your MEETLE password was updated using Email OTP verification.',
        actorEmail: user.email,
        severity: 'warning',
        actionUrl: `${origin}/login`,
        actionLabel: 'Sign in',
        brandColor: tenant.brandColor,
      }),
    );
    return json({ ok: true, message: 'Password updated. You can now sign in.' });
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

  // Optional inbound email webhook (secret-authenticated, before Bearer auth gate)
  if (routePath === '/email/inbound' && method === 'POST') {
    const secret = env.EMAIL_INBOUND_SECRET?.trim();
    if (!secret) {
      return json({ error: 'Inbound webhook is not configured (set EMAIL_INBOUND_SECRET).' }, 503);
    }
    const provided = (request.headers.get('x-meetle-inbound-secret') || '').trim();
    if (!provided || !safeEqualsEdge(provided, secret)) {
      return json({ error: 'Invalid inbound webhook secret.' }, 401);
    }
    const body = await readJson(request);
    const tenantSlug = sanitizeSlug(String(body.tenantSlug || ''));
    const tenant = (tenantSlug ? store.getTenantBySlug(tenantSlug) : null) ?? store.getDefaultTenant();
    const fromEmail = normalizeEmailAddress(body.fromEmail || body.from);
    const subject = sanitizeString(body.subject, 240) || '(No subject)';
    if (!fromEmail) return json({ error: 'Valid fromEmail is required.' }, 400);
    const rawHtml = typeof body.htmlBody === 'string' ? sanitizeEmailHtml(body.htmlBody) : '';
    const rawText = sanitizeString(body.textBody || body.text, 50_000) || htmlToPlainText(rawHtml);
    const msg = store.createEmailMessage(tenant.id, {
      threadId: sanitizeString(body.threadId, 120) || randomId('thr'),
      folder: 'inbox',
      direction: 'inbound',
      fromName: sanitizeString(body.fromName, 120) || fromEmail.split('@')[0],
      fromEmail,
      to: normalizeEmailList(body.to, 20),
      cc: normalizeEmailList(body.cc, 20),
      bcc: [],
      subject,
      textBody: rawText,
      htmlBody: rawHtml || `<p>${rawText.replace(/\n/g, '<br/>')}</p>`,
      isHtml: Boolean(rawHtml),
      read: false,
      starred: false,
      status: 'received',
      deliveryMode: 'inbound',
      labels: ['Inbound'],
    });
    return json({ messageId: msg.id }, 201);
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

  if (routePath === '/event-types' && method === 'GET') {
    return json({ eventTypes: store.listEventTypes(auth.tenantId) });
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

  if (routePath === '/settings' && method === 'GET') {
    return json({ settingsPayload: store.getSettingsPayload(auth.tenantId) });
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

  if (routeParts[0] === 'admin' && routeParts[1] === 'invites' && routeParts[2] && method === 'DELETE') {
    const denied = checkPerm('members:invite');
    if (denied) return denied;
    const ok = store.revokeInvite(decodeURIComponent(routeParts[2]), auth.tenantId);
    return ok ? json({ deleted: true }) : json({ error: 'Invite not found' }, 404);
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

  if (routeParts[0] === 'admin' && routeParts[1] === 'notifications' && routeParts[2] && routeParts[3] === 'read' && method === 'PATCH') {
    const ok = store.markNotificationRead(auth.tenantId, decodeURIComponent(routeParts[2]));
    return ok
      ? json({ updated: true, unreadCount: store.getUnreadCount(auth.tenantId) })
      : json({ error: 'Notification not found' }, 404);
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

  if (routePath === '/platform/config' && method === 'GET') {
    if (auth.role !== 'super_admin') return json({ error: 'Super Admin platform privileges are required.' }, 403);
    const config = store.getPlatformConfig();
    return json({ config, bindings: buildPlatformBindings(env, config, origin) });
  }

  if (routePath === '/platform/config' && method === 'PUT') {
    if (auth.role !== 'super_admin') return json({ error: 'Super Admin platform privileges are required.' }, 403);
    const patch = sanitizePlatformConfigPatch(await readJson(request));
    const config = store.updatePlatformConfig(patch);
    store.recordAudit({
      tenantId: auth.tenantId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'platform.config_updated',
      targetType: 'settings',
      summary: `Updated global platform configuration (${Object.keys(patch).join(', ') || 'policy refresh'})`,
    });
    return json({ config, bindings: buildPlatformBindings(env, config, origin) });
  }

  if (routePath === '/platform/bindings/test' && method === 'POST') {
    if (auth.role !== 'super_admin') return json({ error: 'Super Admin platform privileges are required.' }, 403);
    const body = await readJson(request);
    const bindingId = sanitizeString(body.bindingId, 60);
    const config = store.getPlatformConfig();
    const bindings = buildPlatformBindings(env, config, origin);
    const target = bindings.find((b) => b.id === bindingId);
    if (!target) return json({ error: 'Unknown platform binding' }, 404);
    const missingKeys = target.envKeys.filter((k) => !k.present).map((k) => k.key);
    return json({
      bindingId,
      ok: target.enabled && target.configured,
      status: target.status,
      latencyMs: 2,
      message: !target.enabled
        ? `${target.name} is currently disabled by platform policy.`
        : target.configured
          ? `${target.name} binding verified — all required keys are present.`
          : `Missing environment key(s): ${missingKeys.join(', ')}.`,
    });
  }

  if (routePath === '/platform/tenants' && method === 'POST') {
    if (auth.role !== 'super_admin') return json({ error: 'Super Admin platform privileges are required.' }, 403);
    const body = await readJson(request);
    const name = sanitizeString(body.name, 120);
    if (!name) return json({ error: 'Workspace name is required' }, 400);
    const config = store.getPlatformConfig();
    const planRaw = sanitizeString(body.plan, 20);
    const plan = planRaw === 'starter' || planRaw === 'business' || planRaw === 'enterprise'
      ? planRaw
      : config.defaultPlan;
    const created = store.createTenant({
      name,
      slug: sanitizeString(body.slug, 60) || undefined,
      domain: sanitizeString(body.domain, 120) || undefined,
      plan,
      mfaRequired: typeof body.mfaRequired === 'boolean' ? body.mfaRequired : config.requireMfaGlobal,
      ssoEnforced: Boolean(body.ssoEnforced),
    });
    store.addMembership(auth.user.id, created.id, 'super_admin');
    store.recordAudit({
      tenantId: created.id,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'platform.tenant_created',
      targetType: 'tenant',
      targetId: created.id,
      summary: `Provisioned workspace "${created.name}" (${created.plan}) from Control Plane`,
    });
    return json({ tenant: created }, 201);
  }

  if (routeParts[0] === 'platform' && routeParts[1] === 'users' && routeParts[2] && !routeParts[3] && method === 'DELETE') {
    if (auth.role !== 'super_admin') return json({ error: 'Super Admin platform privileges are required.' }, 403);
    const userId = decodeURIComponent(routeParts[2]);
    if (userId === auth.user.id) return json({ error: 'You cannot delete your own Super Admin account.' }, 400);
    const target = store.getUserById(userId);
    if (!target) return json({ error: 'User not found' }, 404);
    store.deleteUser(userId);
    store.recordAudit({
      tenantId: auth.tenantId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'platform.user_deleted',
      targetType: 'user',
      targetId: userId,
      summary: `Removed user account ${target.email} from platform`,
    });
    return json({ deleted: true, id: userId });
  }

  if (routePath === '/meetings/generate' && method === 'POST') {
    const body = await readJson(request);
    const platform = normalizePlatformId(body.platform, 'ms_teams');
    const platformConfig = store.getPlatformConfig();
    if (
      platform in platformConfig.enabledBindings &&
      !platformConfig.enabledBindings[platform as keyof typeof platformConfig.enabledBindings]
    ) {
      return json({ error: `${getPlatformMeta(platform).label} is currently disabled by Platform Admin.` }, 403);
    }
    const settingsPayload = store.getSettingsPayload(auth.tenantId);
    const generated = await provisionMeetingLink(env, {
      platform,
      autoGenerate: platformConfig.features.autoLinkProvisioning,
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

  if (routePath === '/auth/password/change' && method === 'POST') {
    const body = await readJson(request);
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    if (!currentPassword || !newPassword) return json({ error: 'Current and new passwords are required.' }, 400);
    if (!(await verifyPassword(currentPassword, auth.user.passwordHash))) {
      return json({ error: 'Current password is incorrect.' }, 401);
    }
    const platformConfig = store.getPlatformConfig();
    const pwErr = platformConfig.enforceStrongPasswords
      ? isStrongPassword(newPassword)
      : newPassword.length < 8
        ? 'Password must be at least 8 characters long'
        : null;
    if (pwErr) return json({ error: pwErr }, 400);
    store.updateUser(auth.user.id, { passwordHash: await hashPassword(newPassword) });
    const tenant = store.getTenantById(auth.tenantId) ?? store.getDefaultTenant();
    await sendEdgeEmail(
      env,
      auth.tenantId,
      auth.user.email,
      buildSecurityAlertEmail({
        orgName: tenant.name,
        eventTitle: 'Your password was changed',
        summary: 'Your account password was changed from Profile & Security.',
        actorEmail: auth.user.email,
        severity: 'warning',
        actionUrl: `${origin}/profile`,
        actionLabel: 'Review account',
        brandColor: tenant.brandColor,
      }),
    );
    return json({ ok: true });
  }

  if (routeParts[0] === 'bookings' && routeParts[1] && routeParts[2] === 'share' && method === 'POST') {
    if (!store.getPlatformConfig().features.guestInvites) {
      return json({ error: 'Guest email invitations are currently disabled by Platform Admin.' }, 403);
    }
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
    if (!store.getPlatformConfig().features.guestInvites) {
      return json({ error: 'Guest email invitations are currently disabled by Platform Admin.' }, 403);
    }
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

  // ---- Project Management (Kanban Boards & Cards) ----
  const validProjectPriorities = new Set(['low', 'medium', 'high', 'urgent']);
  const normalizePriority = (val: unknown): 'low' | 'medium' | 'high' | 'urgent' => {
    const s = String(val || '').toLowerCase();
    return validProjectPriorities.has(s) ? (s as 'low' | 'medium' | 'high' | 'urgent') : 'medium';
  };
  const canEditProjects = (role: Role) => role !== 'viewer';

  if (routePath === '/projects' && method === 'GET') {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    const boards = store.listProjectBoards(auth.tenantId);
    const cards = store.listProjectCards(auth.tenantId);
    const members = store.listTeamMembers(auth.tenantId).map((m) => ({
      id: m.userId,
      name: m.name,
      email: m.email,
      initials: m.initials,
      role: m.role,
    }));
    return json({ boards, cards, members });
  }

  if (routePath === '/projects/boards' && method === 'POST') {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    if (!canEditProjects(auth.role)) return json({ error: 'Viewers cannot create project boards.' }, 403);
    const body = await readJson(request);
    const name = sanitizeString(body.name, 100);
    if (!name) return json({ error: 'Board name is required.' }, 400);
    const columns = Array.isArray(body.columns)
      ? body.columns
          .map((c) => {
            const obj = (c ?? {}) as Record<string, unknown>;
            const title = sanitizeString(obj.title, 60);
            const wip = Number(obj.wipLimit);
            return title
              ? {
                  title,
                  wipLimit: Number.isFinite(wip) && wip > 0 ? Math.floor(wip) : undefined,
                  color: sanitizeHexColor(obj.color),
                }
              : null;
          })
          .filter((x): x is { title: string; wipLimit: number | undefined; color: string | undefined } => Boolean(x))
          .slice(0, 12)
      : undefined;
    const board = store.createProjectBoard(auth.tenantId, {
      name,
      description: sanitizeString(body.description, 320),
      accentColor: sanitizeHexColor(body.accentColor),
      columns,
    });
    return json({ board }, 201);
  }

  const projectBoardMatch = routePath.match(/^\/projects\/boards\/([^/]+)$/);
  if (projectBoardMatch) {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    if (!canEditProjects(auth.role)) return json({ error: 'Viewers cannot modify project boards.' }, 403);
    const boardId = decodeURIComponent(projectBoardMatch[1]);
    if (method === 'PATCH') {
      const body = await readJson(request);
      const columns = Array.isArray(body.columns)
        ? body.columns
            .map((c, idx) => {
              const obj = (c ?? {}) as Record<string, unknown>;
              const title = sanitizeString(obj.title, 60);
              if (!title) return null;
              const wip = Number(obj.wipLimit);
              return {
                id: sanitizeString(obj.id, 80) || randomId('col'),
                title,
                order: idx,
                wipLimit: Number.isFinite(wip) && wip > 0 ? Math.floor(wip) : undefined,
                color: sanitizeHexColor(obj.color),
              };
            })
            .filter(
              (x): x is { id: string; title: string; order: number; wipLimit: number | undefined; color: string | undefined } =>
                Boolean(x),
            )
            .slice(0, 12)
        : undefined;
      const updated = store.updateProjectBoard(auth.tenantId, boardId, {
        name: body.name !== undefined ? sanitizeString(body.name, 100) : undefined,
        description: body.description !== undefined ? sanitizeString(body.description, 320) : undefined,
        accentColor: body.accentColor !== undefined ? sanitizeHexColor(body.accentColor) : undefined,
        columns,
      });
      if (!updated) return json({ error: 'Board not found.' }, 404);
      return json({ board: updated });
    }
    if (method === 'DELETE') {
      const ok = store.deleteProjectBoard(auth.tenantId, boardId);
      if (!ok) return json({ error: 'Board not found.' }, 404);
      return json({ deleted: true });
    }
  }

  if (routePath === '/projects/cards' && method === 'POST') {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    if (!canEditProjects(auth.role)) return json({ error: 'Viewers cannot create cards.' }, 403);
    const body = await readJson(request);
    const title = sanitizeString(body.title, 180);
    const boardId = sanitizeString(body.boardId, 100);
    const columnId = sanitizeString(body.columnId, 100);
    if (!title || !boardId || !columnId) return json({ error: 'Title, board, and column are required.' }, 400);
    const dueDateRaw = sanitizeString(body.dueDate, 12);
    const card = store.createProjectCard(auth.tenantId, {
      boardId,
      columnId,
      title,
      description: sanitizeString(body.description, 2000),
      priority: normalizePriority(body.priority),
      color: body.color !== undefined ? sanitizeHexColor(body.color) : undefined,
      labels: Array.isArray(body.labels)
        ? body.labels.map((l) => sanitizeString(l, 28)).filter(Boolean).slice(0, 8)
        : undefined,
      labelColors:
        body.labelColors && typeof body.labelColors === 'object'
          ? Object.fromEntries(
              Object.entries(body.labelColors as Record<string, unknown>)
                .map(([k, v]) => [sanitizeString(k, 28), sanitizeHexColor(v)] as const)
                .filter(([k, v]) => Boolean(k && v))
                .slice(0, 12),
            ) as Record<string, string>
          : undefined,
      assigneeId: sanitizeString(body.assigneeId, 100) || undefined,
      assigneeName: sanitizeString(body.assigneeName, 100) || undefined,
      dueDate: /^\d{4}-\d{2}-\d{2}$/.test(dueDateRaw) ? dueDateRaw : undefined,
      linkedBookingId: sanitizeString(body.linkedBookingId, 100) || undefined,
      linkedLeadId: sanitizeString(body.linkedLeadId, 100) || undefined,
      checklist: Array.isArray(body.checklist)
        ? body.checklist
            .map((item) => {
              const obj = item as Record<string, unknown>;
              const text = sanitizeString(obj?.text, 180);
              if (!text) return null;
              return { id: sanitizeString(obj?.id, 80) || randomId('chk'), text, done: Boolean(obj?.done) };
            })
            .filter((x): x is { id: string; text: string; done: boolean } => Boolean(x))
            .slice(0, 40)
        : undefined,
    });
    if (!card) return json({ error: 'Board not found.' }, 404);
    return json({ card }, 201);
  }

  if (routePath === '/projects/cards/move' && method === 'POST') {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    if (!canEditProjects(auth.role)) return json({ error: 'Viewers cannot move cards.' }, 403);
    const body = await readJson(request);
    const cardId = sanitizeString(body.cardId, 100);
    const toColumnId = sanitizeString(body.toColumnId, 100);
    const toIndex = body.toIndex !== undefined ? Number(body.toIndex) : undefined;
    if (!cardId || !toColumnId) return json({ error: 'Card and target column are required.' }, 400);
    const cards = store.moveProjectCard(auth.tenantId, {
      cardId,
      toColumnId,
      toIndex: Number.isFinite(toIndex) ? toIndex : undefined,
    });
    if (!cards) return json({ error: 'Card or column not found.' }, 404);
    return json({ cards });
  }

  const projectCommentMatch = routePath.match(/^\/projects\/cards\/([^/]+)\/comments$/);
  if (projectCommentMatch && method === 'POST') {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    if (!canEditProjects(auth.role)) return json({ error: 'Viewers cannot comment on cards.' }, 403);
    const body = await readJson(request);
    const text = sanitizeString(body.text, 1000);
    if (!text) return json({ error: 'Comment text is required.' }, 400);
    const updated = store.addProjectCardComment(auth.tenantId, decodeURIComponent(projectCommentMatch[1]), {
      authorId: auth.user.id,
      authorName: auth.user.name,
      authorEmail: auth.user.email,
      text,
    });
    if (!updated) return json({ error: 'Card not found.' }, 404);
    return json({ card: updated }, 201);
  }

  const projectCardMatch = routePath.match(/^\/projects\/cards\/([^/]+)$/);
  if (projectCardMatch) {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    if (!canEditProjects(auth.role)) return json({ error: 'Viewers cannot modify cards.' }, 403);
    const cardId = decodeURIComponent(projectCardMatch[1]);
    if (method === 'PATCH') {
      const body = await readJson(request);
      const checklist = Array.isArray(body.checklist)
        ? body.checklist
            .map((item) => {
              const obj = (item ?? {}) as Record<string, unknown>;
              const text = sanitizeString(obj.text, 200);
              return text ? { id: sanitizeString(obj.id, 80) || randomId('chk'), text, done: Boolean(obj.done) } : null;
            })
            .filter((x): x is { id: string; text: string; done: boolean } => Boolean(x))
            .slice(0, 40)
        : undefined;
      const dueDateRaw = body.dueDate !== undefined ? sanitizeString(body.dueDate, 12) : undefined;
      const updated = store.updateProjectCard(auth.tenantId, cardId, {
        columnId: body.columnId !== undefined ? sanitizeString(body.columnId, 100) : undefined,
        title: body.title !== undefined ? sanitizeString(body.title, 180) : undefined,
        description: body.description !== undefined ? sanitizeString(body.description, 2000) : undefined,
        priority: body.priority !== undefined ? normalizePriority(body.priority) : undefined,
        color: body.color !== undefined ? sanitizeHexColor(body.color) : undefined,
        labels: Array.isArray(body.labels)
          ? body.labels.map((l) => sanitizeString(l, 28)).filter(Boolean).slice(0, 8)
          : undefined,
        labelColors:
          body.labelColors && typeof body.labelColors === 'object'
            ? Object.fromEntries(
                Object.entries(body.labelColors as Record<string, unknown>)
                  .map(([k, v]) => [sanitizeString(k, 28), sanitizeHexColor(v)] as const)
                  .filter(([k, v]) => Boolean(k && v))
                  .slice(0, 12),
              ) as Record<string, string>
            : undefined,
        assigneeId: body.assigneeId !== undefined ? sanitizeString(body.assigneeId, 100) || undefined : undefined,
        assigneeName: body.assigneeName !== undefined ? sanitizeString(body.assigneeName, 100) || undefined : undefined,
        dueDate:
          dueDateRaw !== undefined
            ? /^\d{4}-\d{2}-\d{2}$/.test(dueDateRaw)
              ? dueDateRaw
              : undefined
            : undefined,
        linkedBookingId:
          body.linkedBookingId !== undefined
            ? sanitizeString(body.linkedBookingId, 100) || undefined
            : undefined,
        linkedLeadId:
          body.linkedLeadId !== undefined
            ? sanitizeString(body.linkedLeadId, 100) || undefined
            : undefined,
        checklist,
        archived: body.archived !== undefined ? Boolean(body.archived) : undefined,
      });
      if (!updated) return json({ error: 'Card not found.' }, 404);
      return json({ card: updated });
    }
    if (method === 'DELETE') {
      const ok = store.deleteProjectCard(auth.tenantId, cardId);
      if (!ok) return json({ error: 'Card not found.' }, 404);
      return json({ deleted: true });
    }
  }

  // ---- Leads CRM Pipeline Routes ----
  const validLeadStages = new Set<LeadStage>(['new', 'contacted', 'qualified', 'proposal', 'won', 'lost']);
  const validLeadSources = new Set<LeadSource>(['booking', 'website', 'referral', 'outbound', 'social', 'event', 'other']);
  const validLeadActivityTypes = new Set<LeadActivity['type']>(['note', 'call', 'email', 'meeting', 'stage_change']);

  if (routePath === '/leads' && method === 'GET') {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    const leads = store.listLeads(auth.tenantId);
    const stageColors = store.getLeadStageColors(auth.tenantId);
    const members = store.listTeamMembers(auth.tenantId).map((m) => ({
      id: m.userId,
      name: m.name,
      email: m.email,
      initials: m.initials,
      role: m.role,
    }));
    return json({ leads, members, stageColors });
  }

  if (routePath === '/leads/stage-colors' && method === 'PATCH') {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    if (!canEditProjects(auth.role)) return json({ error: 'Viewers cannot modify stage colors.' }, 403);
    const body = await readJson(request);
    const patch: Partial<Record<LeadStage, string>> = {};
    for (const stage of validLeadStages) {
      const safe = sanitizeHexColor(body[stage]);
      if (safe) patch[stage] = safe;
    }
    return json({ stageColors: store.updateLeadStageColors(auth.tenantId, patch) });
  }

  if (routePath === '/leads' && method === 'POST') {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    if (!canEditProjects(auth.role)) return json({ error: 'Viewers cannot create leads.' }, 403);
    const body = await readJson(request);
    const name = sanitizeString(body.name, 120);
    const email = sanitizeString(body.email, 160).toLowerCase();
    if (!name || !isValidEmail(email)) return json({ error: 'Valid name and email are required.' }, 400);
    const stageRaw = String(body.stage || 'new') as LeadStage;
    const sourceRaw = String(body.source || 'other') as LeadSource;
    const followUpRaw = sanitizeString(body.nextFollowUp, 12);
    const lead = store.createLead(auth.tenantId, {
      name,
      email,
      phone: sanitizeString(body.phone, 40) || undefined,
      company: sanitizeString(body.company, 120),
      title: sanitizeString(body.title, 100) || undefined,
      stage: validLeadStages.has(stageRaw) ? stageRaw : 'new',
      source: validLeadSources.has(sourceRaw) ? sourceRaw : 'other',
      value: Number(body.value) || 0,
      currency: sanitizeString(body.currency, 6) || 'USD',
      score: body.score !== undefined ? Number(body.score) : 50,
      color: sanitizeHexColor(body.color),
      ownerId: sanitizeString(body.ownerId, 100) || undefined,
      ownerName: sanitizeString(body.ownerName, 100) || undefined,
      tags: Array.isArray(body.tags) ? body.tags.map((t) => sanitizeString(t, 28)).filter(Boolean).slice(0, 8) : undefined,
      nextFollowUp: /^\d{4}-\d{2}-\d{2}$/.test(followUpRaw) ? followUpRaw : undefined,
      linkedBookingId: sanitizeString(body.linkedBookingId, 100) || undefined,
      notes: sanitizeString(body.notes, 2000),
    });
    return json({ lead }, 201);
  }

  if (routePath === '/leads/import-from-bookings' && method === 'POST') {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    if (!canEditProjects(auth.role)) return json({ error: 'Viewers cannot import leads.' }, 403);
    return json(store.importLeadsFromBookings(auth.tenantId, auth.user.name));
  }

  const leadActMatch = routePath.match(/^\/leads\/([^/]+)\/activities$/);
  if (leadActMatch && method === 'POST') {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    if (!canEditProjects(auth.role)) return json({ error: 'Viewers cannot log lead activity.' }, 403);
    const body = await readJson(request);
    const text = sanitizeString(body.text, 1000);
    if (!text) return json({ error: 'Activity note is required.' }, 400);
    const typeRaw = String(body.type || 'note') as LeadActivity['type'];
    const updated = store.addLeadActivity(auth.tenantId, decodeURIComponent(leadActMatch[1]), {
      type: validLeadActivityTypes.has(typeRaw) ? typeRaw : 'note',
      text,
      authorName: auth.user.name,
    });
    if (!updated) return json({ error: 'Lead not found.' }, 404);
    return json({ lead: updated }, 201);
  }

  const leadIdMatch = routePath.match(/^\/leads\/([^/]+)$/);
  if (leadIdMatch) {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    if (!canEditProjects(auth.role)) return json({ error: 'Viewers cannot modify leads.' }, 403);
    const leadId = decodeURIComponent(leadIdMatch[1]);
    if (method === 'PATCH') {
      const body = await readJson(request);
      const stageRaw = body.stage !== undefined ? (String(body.stage) as LeadStage) : undefined;
      const sourceRaw = body.source !== undefined ? (String(body.source) as LeadSource) : undefined;
      const followUpRaw = body.nextFollowUp !== undefined ? sanitizeString(body.nextFollowUp, 12) : undefined;
      const updated = store.updateLead(
        auth.tenantId,
        leadId,
        {
          name: body.name !== undefined ? sanitizeString(body.name, 120) : undefined,
          email: body.email !== undefined && isValidEmail(String(body.email)) ? sanitizeString(body.email, 160).toLowerCase() : undefined,
          phone: body.phone !== undefined ? sanitizeString(body.phone, 40) || undefined : undefined,
          company: body.company !== undefined ? sanitizeString(body.company, 120) : undefined,
          title: body.title !== undefined ? sanitizeString(body.title, 100) || undefined : undefined,
          stage: stageRaw && validLeadStages.has(stageRaw) ? stageRaw : undefined,
          source: sourceRaw && validLeadSources.has(sourceRaw) ? sourceRaw : undefined,
          value: body.value !== undefined ? Number(body.value) : undefined,
          currency: body.currency !== undefined ? sanitizeString(body.currency, 6) || 'USD' : undefined,
          score: body.score !== undefined ? Number(body.score) : undefined,
          color: body.color !== undefined ? sanitizeHexColor(body.color) : undefined,
          ownerId: body.ownerId !== undefined ? sanitizeString(body.ownerId, 100) || undefined : undefined,
          ownerName: body.ownerName !== undefined ? sanitizeString(body.ownerName, 100) || undefined : undefined,
          tags: Array.isArray(body.tags) ? body.tags.map((t) => sanitizeString(t, 28)).filter(Boolean).slice(0, 8) : undefined,
          nextFollowUp: followUpRaw !== undefined ? (/^\d{4}-\d{2}-\d{2}$/.test(followUpRaw) ? followUpRaw : undefined) : undefined,
          linkedBookingId: body.linkedBookingId !== undefined ? sanitizeString(body.linkedBookingId, 100) || undefined : undefined,
          notes: body.notes !== undefined ? sanitizeString(body.notes, 2000) : undefined,
        },
        auth.user.name,
      );
      if (!updated) return json({ error: 'Lead not found.' }, 404);
      return json({ lead: updated });
    }
    if (method === 'DELETE') {
      const ok = store.deleteLead(auth.tenantId, leadId);
      if (!ok) return json({ error: 'Lead not found.' }, 404);
      return json({ deleted: true });
    }
  }

  // ---- AI Status & MCP Routes ----
  if (routePath === '/ai/status' && method === 'GET') {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    const mcpCfg = store.getMcpConfig(auth.tenantId);
    return json({
      configured: Boolean(env.GEMINI_API_KEY && String(env.GEMINI_API_KEY).trim()),
      model: 'gemini-helium',
      mcpEnabled: mcpCfg.enabled,
      enabledToolCount: mcpCfg.tools.filter((t) => t.enabled).length,
    });
  }

  if (routePath === '/mcp' && method === 'POST') {
    const bearer = extractBearerToken(request.headers.get('authorization') || undefined);
    let tenantId: string | null = null;
    let scopes: Array<'read' | 'write'> = ['read'];
    if (bearer && bearer.startsWith('mtl_mcp_')) {
      const hash = await sha256Hex(bearer);
      const hit = store.findMcpTokenByHash(hash);
      if (!hit) return json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Invalid or revoked MCP token.' } }, 401);
      tenantId = hit.tenantId;
      scopes = hit.token.scopes;
    } else {
      const auth = await resolveAuth(request, env);
      if (!auth) return json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Bearer session or MCP token required.' } }, 401);
      tenantId = auth.tenantId;
      scopes = auth.role === 'viewer' ? ['read'] : ['read', 'write'];
    }
    const body = await readJson(request);
    return json(await handleMcpJsonRpc(store, tenantId, body, { direction: 'inbound', scopes }));
  }

  if (routePath === '/mcp/config' && method === 'GET') {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    return json({
      config: store.getMcpConfig(auth.tenantId),
      tokens: store.listMcpTokens(auth.tenantId),
      externalServers: store.listMcpExternalServers(auth.tenantId),
      logs: store.listMcpLogs(auth.tenantId, 60),
    });
  }

  if (routePath === '/mcp/config' && method === 'PATCH') {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    if (!canEditProjects(auth.role)) return json({ error: 'Viewers cannot modify MCP configuration.' }, 403);
    const body = await readJson(request);
    const config = store.updateMcpConfig(auth.tenantId, {
      enabled: body.enabled !== undefined ? Boolean(body.enabled) : undefined,
      allowWrites: body.allowWrites !== undefined ? Boolean(body.allowWrites) : undefined,
      rateLimitPerMin: body.rateLimitPerMin !== undefined ? Number(body.rateLimitPerMin) : undefined,
      toolToggles: body.toolToggles && typeof body.toolToggles === 'object' ? (body.toolToggles as Record<string, boolean>) : undefined,
    });
    return json({ config });
  }

  if (routePath === '/mcp/tokens' && method === 'POST') {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    if (!canEditProjects(auth.role)) return json({ error: 'Viewers cannot generate MCP tokens.' }, 403);
    const body = await readJson(request);
    const name = sanitizeString(body.name, 80);
    if (!name) return json({ error: 'Token name is required.' }, 400);
    const rawScopes = Array.isArray(body.scopes) ? body.scopes : ['read'];
    const scopes: Array<'read' | 'write'> = [];
    if (rawScopes.includes('read')) scopes.push('read');
    if (rawScopes.includes('write')) scopes.push('write');
    const plaintext = generateMcpTokenPlaintext();
    const token = store.createMcpTokenRecord(auth.tenantId, {
      name,
      prefix: `${plaintext.slice(0, 14)}…`,
      tokenHash: await sha256Hex(plaintext),
      scopes: scopes.length ? scopes : ['read'],
      createdByEmail: auth.user.email,
    });
    return json({ token, plaintextToken: plaintext }, 201);
  }

  const mcpTokenMatch = routePath.match(/^\/mcp\/tokens\/([^/]+)$/);
  if (mcpTokenMatch && method === 'DELETE') {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    if (!canEditProjects(auth.role)) return json({ error: 'Viewers cannot revoke MCP tokens.' }, 403);
    const ok = store.revokeMcpToken(auth.tenantId, decodeURIComponent(mcpTokenMatch[1]));
    if (!ok) return json({ error: 'MCP token not found.' }, 404);
    return json({ revoked: true });
  }

  if (routePath === '/mcp/test' && method === 'POST') {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    const body = await readJson(request);
    const toolName = sanitizeString(body.toolName, 80);
    const args = (body.arguments && typeof body.arguments === 'object' ? body.arguments : {}) as Record<string, unknown>;
    if (!toolName) {
      const rpc = await handleMcpJsonRpc(
        store,
        auth.tenantId,
        { jsonrpc: '2.0', id: 'test-1', method: 'tools/list' },
        { direction: 'test', scopes: auth.role === 'viewer' ? ['read'] : ['read', 'write'] },
      );
      return json({ ok: true, response: rpc });
    }
    return json(await executeMcpTool(store, auth.tenantId, toolName, args, {
      direction: 'test',
      scopes: auth.role === 'viewer' ? ['read'] : ['read', 'write'],
    }));
  }

  if (routePath === '/mcp/servers' && method === 'POST') {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    if (!canEditProjects(auth.role)) return json({ error: 'Viewers cannot add external MCP servers.' }, 403);
    const body = await readJson(request);
    const name = sanitizeString(body.name, 80);
    const url = sanitizeString(body.url, 320);
    if (!name || !url || !isSafeExternalMcpUrl(url)) {
      return json({ error: 'Provide a name and a valid public http(s) MCP server URL.' }, 400);
    }
    const server = store.addMcpExternalServer(auth.tenantId, {
      name,
      url,
      transport: body.transport === 'sse' ? 'sse' : 'http',
      description: sanitizeString(body.description, 240) || undefined,
    });
    return json({ server }, 201);
  }

  const mcpServerMatch = routePath.match(/^\/mcp\/servers\/([^/]+)$/);
  if (mcpServerMatch) {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    if (!canEditProjects(auth.role)) return json({ error: 'Viewers cannot modify external MCP servers.' }, 403);
    const serverId = decodeURIComponent(mcpServerMatch[1]);
    if (method === 'PATCH') {
      const body = await readJson(request);
      const updated = store.updateMcpExternalServer(auth.tenantId, serverId, {
        enabled: body.enabled !== undefined ? Boolean(body.enabled) : undefined,
        name: body.name !== undefined ? sanitizeString(body.name, 80) : undefined,
        description: body.description !== undefined ? sanitizeString(body.description, 240) : undefined,
      });
      if (!updated) return json({ error: 'External MCP server not found.' }, 404);
      return json({ server: updated });
    }
    if (method === 'DELETE') {
      const ok = store.deleteMcpExternalServer(auth.tenantId, serverId);
      if (!ok) return json({ error: 'External MCP server not found.' }, 404);
      return json({ deleted: true });
    }
  }

  // ---- AI Assistant Chat (Gemini REST on Edge) ----
  if (routePath === '/ai/chat' && method === 'POST') {
    const auth = await resolveAuth(request, env);
    if (!auth) return json({ error: 'Authentication required. Please sign in.' }, 401);
    const body = await readJson(request);
    const prompt = sanitizeString(body.prompt, 4000);
    if (!prompt) return json({ error: 'Message cannot be empty.' }, 400);
    const apiKey = env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return json({ error: 'AI Assistant is not configured yet. Set GEMINI_API_KEY in Settings > Secrets to enable live responses.' }, 503);
    }
    const requestedTools = Array.isArray(body.enabledTools)
      ? body.enabledTools.map((t) => String(t) as McpToolId)
      : undefined;
    const { contextText, toolsUsed } = await buildWorkspaceAiContext(store, auth.tenantId, requestedTools);
    const tenant = store.getTenantById(auth.tenantId);
    const history = Array.isArray(body.history)
      ? body.history
          .slice(-8)
          .map((item) => {
            const obj = (item ?? {}) as Record<string, unknown>;
            const role = obj.role === 'assistant' ? 'Assistant' : 'User';
            const text = sanitizeString(obj.text, 4000);
            return text ? `${role}: ${text}` : '';
          })
          .filter(Boolean)
          .join('\n\n')
      : '';
    const input = [
      history ? `Previous conversation:\n${history}` : '',
      `Live workspace data (from enabled MCP tools):\n${contextText}`,
      `Current user message from ${auth.user.name}:\n${prompt}`,
    ]
      .filter(Boolean)
      .join('\n\n---\n\n');
    const systemInstruction = `You are the MEETLE Workspace AI Assistant for "${tenant?.name || 'MEETLE Workspace'}". Answer concisely using ONLY the live workspace data provided when citing counts, meetings, leads, or tasks.`;
    const started = Date.now();
    try {
      const upstream = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          model: 'gemini-helium',
          input,
          system_instruction: systemInstruction,
          store: false,
        }),
      });
      if (!upstream.ok) {
        return json({ error: `AI upstream returned HTTP ${upstream.status}.` }, 502);
      }
      const data = (await upstream.json()) as { output_text?: string };
      const reply = (data.output_text || '').trim();
      if (!reply) return json({ error: 'The AI assistant returned an empty response.' }, 502);
      return json({ reply, model: 'gemini-helium', latencyMs: Date.now() - started, toolsUsed });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Unable to reach AI assistant.' }, 502);
    }
  }

  // ---- Email Platform & Campaign Blasting (Edge Parity) ----
  const executeEdgeSingleEmail = async (tenantId: string, messageId: string) => {
    const msg = store.getEmailMessage(tenantId, messageId);
    if (!msg) return null;
    const emailSettings = store.getEmailSettings(tenantId);
    const tenant = store.getTenantById(tenantId);
    const primaryTo = msg.to[0] || '';
    if (!primaryTo) {
      return store.updateEmailMessage(tenantId, messageId, {
        status: 'failed',
        folder: 'outbox',
        errorMessage: 'No valid recipient address.',
      });
    }
    const finalHtml = composeFinalEmailHtml({
      htmlBody: msg.isHtml ? msg.htmlBody : `<p>${msg.textBody.replace(/\n/g, '<br/>')}</p>`,
      settings: emailSettings,
      includeUnsubscribe: false,
      recipient: { email: primaryTo, workspace: tenant?.name || 'MEETLE' },
    });
    const finalText = msg.textBody.trim() || htmlToPlainText(msg.htmlBody);
    const rendered: RenderedEmail = {
      subject: msg.subject,
      text: finalText,
      html: finalHtml,
      category: 'invite',
      textPreview: finalText.slice(0, 140),
    };
    const result = await sendEdgeEmail(env, tenantId, primaryTo, rendered);
    const nextStatus = result.delivered ? 'sent' : result.status === 'failed' ? 'failed' : 'queued_preview';
    return store.updateEmailMessage(tenantId, messageId, {
      status: nextStatus,
      deliveryMode: result.deliveryMode === 'webhook' ? 'aws_ses_smtp' : 'preview',
      folder: result.delivered ? 'sent' : 'outbox',
      sentAt: result.delivered ? new Date().toISOString() : undefined,
      errorMessage: result.delivered ? undefined : 'EMAIL_WEBHOOK_URL not configured — saved in Outbox preview.',
    });
  };

  const executeEdgeCampaign = async (tenantId: string, campaignId: string): Promise<EmailCampaign | null> => {
    const campaign = store.getEmailCampaign(tenantId, campaignId);
    if (!campaign) return null;
    if (campaign.status === 'sending') return campaign;
    const emailSettings = store.getEmailSettings(tenantId);
    const tenant = store.getTenantById(tenantId);
    const suppressedSet = new Set(emailSettings.suppressedEmails.map((e) => e.toLowerCase()));
    store.updateEmailCampaign(tenantId, campaignId, { status: 'sending' });
    const recipients = campaign.recipients.map((r) => ({ ...r }));
    for (const rec of recipients) {
      if (rec.status === 'sent') continue;
      if (suppressedSet.has(rec.email.toLowerCase())) {
        rec.status = 'suppressed';
        continue;
      }
      const ctx = {
        name: rec.name,
        email: rec.email,
        company: rec.company,
        workspace: tenant?.name || 'MEETLE',
      };
      const finalHtml = composeFinalEmailHtml({
        htmlBody: campaign.htmlBody,
        preheader: applyMergeTags(campaign.preheader || '', ctx, false),
        settings: emailSettings,
        includeUnsubscribe: campaign.includeUnsubscribe,
        recipient: ctx,
      });
      const finalText = applyMergeTags(campaign.textBody || htmlToPlainText(campaign.htmlBody), ctx, false);
      const rendered: RenderedEmail = {
        subject: applyMergeTags(campaign.subject, ctx, false),
        text: finalText,
        html: finalHtml,
        category: 'invite',
        textPreview: finalText.slice(0, 140),
      };
      const delivery = await sendEdgeEmail(env, tenantId, rec.email, rendered);
      rec.status = delivery.delivered ? 'sent' : delivery.status === 'failed' ? 'failed' : 'queued_preview';
      rec.sentAt = delivery.delivered ? new Date().toISOString() : undefined;
    }
    const sentCount = recipients.filter((r) => r.status === 'sent').length;
    const queuedPreviewCount = recipients.filter((r) => r.status === 'queued_preview').length;
    const failedCount = recipients.filter((r) => r.status === 'failed').length;
    const suppressedCount = recipients.filter((r) => r.status === 'suppressed').length;
    const hasRelay = Boolean(env.EMAIL_WEBHOOK_URL && /^https:\/\//i.test(env.EMAIL_WEBHOOK_URL));
    return store.updateEmailCampaign(tenantId, campaignId, {
      recipients,
      stats: {
        total: recipients.length,
        sent: sentCount,
        queuedPreview: queuedPreviewCount,
        failed: failedCount,
        suppressed: suppressedCount,
      },
      sentAt: new Date().toISOString(),
      status: hasRelay && failedCount === recipients.length && recipients.length > 0 ? 'failed' : 'sent',
    });
  };

  if (routePath === '/email/overview' && method === 'GET') {
    const messages = store.listEmailMessages(auth.tenantId);
    const templates = store.listEmailTemplates(auth.tenantId);
    const campaigns = store.listEmailCampaigns(auth.tenantId);
    const settings = store.getEmailSettings(auth.tenantId);
    const smtp = getSmtpStatus(env);
    const leads = store.listLeads(auth.tenantId);
    const stageCountsMap = new Map<LeadStage, number>();
    for (const s of EDGE_VALID_LEAD_STAGES) stageCountsMap.set(s, 0);
    for (const l of leads) stageCountsMap.set(l.stage, (stageCountsMap.get(l.stage) || 0) + 1);
    const bookingEmails = new Set(
      store.listBookings(auth.tenantId).map((b) => (b.email || '').trim().toLowerCase()).filter(Boolean),
    );
    return json({
      messages,
      templates,
      campaigns,
      settings,
      smtp,
      counts: {
        inbox: messages.filter((m) => m.folder === 'inbox').length,
        inboxUnread: messages.filter((m) => m.folder === 'inbox' && !m.read).length,
        sent: messages.filter((m) => m.folder === 'sent').length,
        outbox: messages.filter((m) => m.folder === 'outbox').length,
        scheduled:
          messages.filter((m) => m.folder === 'scheduled' && m.status === 'scheduled').length +
          campaigns.filter((c) => c.status === 'scheduled').length,
        draftCampaigns: campaigns.filter((c) => c.status === 'draft').length,
        activeTemplates: templates.length,
        sentToday: store.countOutboundSentToday(auth.tenantId),
      },
      inboundWebhookConfigured: Boolean(env.EMAIL_INBOUND_SECRET?.trim()),
      leadStages: Array.from(stageCountsMap.entries()).map(([stage, count]) => ({ stage, count })),
      bookingContactCount: bookingEmails.size,
    });
  }

  if (routePath === '/email/messages' && method === 'POST') {
    if (auth.role === 'viewer') return json({ error: 'Viewers cannot send emails.' }, 403);
    const body = await readJson(request);
    const to = normalizeEmailList(body.to, 50);
    const cc = normalizeEmailList(body.cc, 20);
    const bcc = normalizeEmailList(body.bcc, 20);
    const subject = sanitizeString(body.subject, 240);
    if (!to.length) return json({ error: 'At least one valid recipient email is required.' }, 400);
    if (!subject) return json({ error: 'Subject line is required.' }, 400);
    const emailSettings = store.getEmailSettings(auth.tenantId);
    const smtp = getSmtpStatus(env);
    const isHtml = body.isHtml !== false;
    const htmlBody = isHtml ? sanitizeEmailHtml(body.htmlBody) : '';
    const textBody = sanitizeString(body.textBody, 50_000) || htmlToPlainText(htmlBody);
    const scheduledIso = normalizeIsoEdge(body.scheduledAt);
    const isScheduled = Boolean(scheduledIso && scheduledIso > new Date().toISOString());
    const created = store.createEmailMessage(auth.tenantId, {
      threadId: sanitizeString(body.threadId, 120) || randomId('thr'),
      folder: isScheduled ? 'scheduled' : 'outbox',
      direction: 'outbound',
      fromName: emailSettings.fromName || auth.user.name,
      fromEmail: smtp.fromEmail,
      to,
      cc,
      bcc,
      replyTo: normalizeEmailAddress(body.replyTo) || emailSettings.replyTo || auth.user.email,
      subject,
      textBody,
      htmlBody: isHtml ? htmlBody : `<p>${textBody.replace(/\n/g, '<br/>')}</p>`,
      isHtml,
      read: true,
      starred: false,
      status: isScheduled ? 'scheduled' : 'queued',
      deliveryMode: env.EMAIL_WEBHOOK_URL ? 'aws_ses_smtp' : 'preview',
      scheduledAt: isScheduled ? scheduledIso : undefined,
      templateId: sanitizeString(body.templateId, 100) || undefined,
      labels: Array.isArray(body.labels)
        ? body.labels.map((l) => sanitizeString(l, 28)).filter(Boolean).slice(0, 6)
        : [],
    });
    if (isScheduled) return json({ message: created }, 201);
    const sent = await executeEdgeSingleEmail(auth.tenantId, created.id);
    return json({ message: sent ?? created }, 201);
  }

  const emailRetryMatch = routePath.match(/^\/email\/messages\/([^/]+)\/retry$/);
  if (emailRetryMatch && method === 'POST') {
    if (auth.role === 'viewer') return json({ error: 'Viewers cannot send emails.' }, 403);
    const id = decodeURIComponent(emailRetryMatch[1]);
    if (!store.getEmailMessage(auth.tenantId, id)) return json({ error: 'Message not found.' }, 404);
    const updated = await executeEdgeSingleEmail(auth.tenantId, id);
    return json({ message: updated });
  }

  const emailMsgMatch = routePath.match(/^\/email\/messages\/([^/]+)$/);
  if (emailMsgMatch) {
    const id = decodeURIComponent(emailMsgMatch[1]);
    if (method === 'PATCH') {
      const existing = store.getEmailMessage(auth.tenantId, id);
      if (!existing) return json({ error: 'Message not found.' }, 404);
      const body = await readJson(request);
      const onlyReadChange = Object.keys(body).every((k) => k === 'read');
      if (!onlyReadChange && auth.role === 'viewer') return json({ error: 'Viewers cannot modify emails.' }, 403);
      const patch: Parameters<typeof store.updateEmailMessage>[2] = {};
      if (typeof body.read === 'boolean') patch.read = body.read;
      if (typeof body.starred === 'boolean') patch.starred = body.starred;
      if (typeof body.folder === 'string' && EDGE_EMAIL_FOLDERS.has(body.folder as EmailFolder)) {
        patch.folder = body.folder as EmailFolder;
      }
      if (Array.isArray(body.labels)) {
        patch.labels = body.labels.map((l) => sanitizeString(l, 28)).filter(Boolean).slice(0, 6);
      }
      if (body.scheduledAt !== undefined) {
        const iso = normalizeIsoEdge(body.scheduledAt);
        patch.scheduledAt = iso;
        if (iso && existing.status === 'scheduled') patch.folder = 'scheduled';
      }
      if (typeof body.subject === 'string') patch.subject = sanitizeString(body.subject, 240);
      if (typeof body.htmlBody === 'string') patch.htmlBody = sanitizeEmailHtml(body.htmlBody);
      if (typeof body.textBody === 'string') patch.textBody = sanitizeString(body.textBody, 50_000);
      return json({ message: store.updateEmailMessage(auth.tenantId, id, patch) });
    }
    if (method === 'DELETE') {
      if (auth.role === 'viewer') return json({ error: 'Viewers cannot delete emails.' }, 403);
      const ok = store.deleteEmailMessage(auth.tenantId, id);
      return ok ? json({ deleted: true }) : json({ error: 'Message not found.' }, 404);
    }
  }

  if (routePath === '/email/templates' && method === 'POST') {
    if (auth.role === 'viewer') return json({ error: 'Viewers cannot create templates.' }, 403);
    const body = await readJson(request);
    const name = sanitizeString(body.name, 120);
    const subject = sanitizeString(body.subject, 240);
    const htmlBody = sanitizeEmailHtml(body.htmlBody);
    if (!name || !subject || !htmlBody) return json({ error: 'Template name, subject, and HTML body are required.' }, 400);
    const rawCat = String(body.category || 'custom') as EmailTemplateCategory;
    const template = store.createEmailTemplate(auth.tenantId, {
      name,
      category: EDGE_TEMPLATE_CATEGORIES.has(rawCat) ? rawCat : 'custom',
      subject,
      preheader: sanitizeString(body.preheader, 200),
      htmlBody,
      textBody: sanitizeString(body.textBody, 50_000) || htmlToPlainText(htmlBody),
      accentColor: sanitizeHexColor(body.accentColor) || '#1a9e6a',
      updatedByName: auth.user.name,
    });
    return json({ template }, 201);
  }

  const emailTplMatch = routePath.match(/^\/email\/templates\/([^/]+)$/);
  if (emailTplMatch) {
    const id = decodeURIComponent(emailTplMatch[1]);
    if (auth.role === 'viewer') return json({ error: 'Viewers cannot modify templates.' }, 403);
    if (method === 'PATCH') {
      const body = await readJson(request);
      const rawCat = body.category !== undefined ? (String(body.category) as EmailTemplateCategory) : undefined;
      const updated = store.updateEmailTemplate(auth.tenantId, id, {
        name: body.name !== undefined ? sanitizeString(body.name, 120) : undefined,
        category: rawCat && EDGE_TEMPLATE_CATEGORIES.has(rawCat) ? rawCat : undefined,
        subject: body.subject !== undefined ? sanitizeString(body.subject, 240) : undefined,
        preheader: body.preheader !== undefined ? sanitizeString(body.preheader, 200) : undefined,
        htmlBody: body.htmlBody !== undefined ? sanitizeEmailHtml(body.htmlBody) : undefined,
        textBody: body.textBody !== undefined ? sanitizeString(body.textBody, 50_000) : undefined,
        accentColor: body.accentColor !== undefined ? sanitizeHexColor(body.accentColor) || '#1a9e6a' : undefined,
        updatedByName: auth.user.name,
      });
      return updated ? json({ template: updated }) : json({ error: 'Template not found.' }, 404);
    }
    if (method === 'DELETE') {
      const ok = store.deleteEmailTemplate(auth.tenantId, id);
      return ok ? json({ deleted: true }) : json({ error: 'Template not found.' }, 404);
    }
  }

  if (routePath === '/email/campaigns' && method === 'POST') {
    if (auth.role === 'viewer') return json({ error: 'Viewers cannot create campaigns.' }, 403);
    const body = await readJson(request);
    const name = sanitizeString(body.name, 140);
    const subject = sanitizeString(body.subject, 240);
    const htmlBody = sanitizeEmailHtml(body.htmlBody);
    if (!name || !subject || !htmlBody) return json({ error: 'Campaign name, subject, and HTML body are required.' }, 400);
    const emailSettings = store.getEmailSettings(auth.tenantId);
    const rawAud = String(body.audienceType || 'manual') as CampaignAudienceType;
    const audienceType: CampaignAudienceType = EDGE_AUDIENCE_TYPES.has(rawAud) ? rawAud : 'manual';
    const rawStage = String(body.audienceStage || '') as LeadStage;
    const audienceStage = EDGE_VALID_LEAD_STAGES.has(rawStage) ? rawStage : undefined;
    const manualList = Array.isArray(body.manualRecipients)
      ? body.manualRecipients
          .map((item) => {
            const obj = (item ?? {}) as Record<string, unknown>;
            const email = normalizeEmailAddress(obj.email);
            return email ? { email, name: sanitizeString(obj.name, 100) || undefined, company: sanitizeString(obj.company, 100) || undefined } : null;
          })
          .filter((x): x is { email: string; name: string | undefined; company: string | undefined } => Boolean(x))
      : [];
    const recipients = store.resolveCampaignRecipients(auth.tenantId, audienceType, audienceStage, manualList);
    const scheduledIso = normalizeIsoEdge(body.scheduledAt);
    const campaign = store.createEmailCampaign(auth.tenantId, {
      name,
      subject,
      preheader: sanitizeString(body.preheader, 200),
      fromName: sanitizeString(body.fromName, 80) || emailSettings.fromName,
      replyTo: normalizeEmailAddress(body.replyTo) || emailSettings.replyTo,
      templateId: sanitizeString(body.templateId, 100) || undefined,
      htmlBody,
      textBody: sanitizeString(body.textBody, 50_000) || htmlToPlainText(htmlBody),
      audienceType,
      audienceStage,
      recipients,
      scheduledAt: scheduledIso && scheduledIso > new Date().toISOString() ? scheduledIso : undefined,
      batchSize: body.batchSize !== undefined ? Number(body.batchSize) : emailSettings.defaultBatchSize,
      delayMs: body.delayMs !== undefined ? Number(body.delayMs) : emailSettings.batchDelayMs,
      includeUnsubscribe: body.includeUnsubscribe !== false,
      createdByEmail: auth.user.email,
    });
    return json({ campaign }, 201);
  }

  const emailCampaignSendMatch = routePath.match(/^\/email\/campaigns\/([^/]+)\/send$/);
  if (emailCampaignSendMatch && method === 'POST') {
    if (auth.role === 'viewer') return json({ error: 'Viewers cannot launch email campaigns.' }, 403);
    const id = decodeURIComponent(emailCampaignSendMatch[1]);
    const existing = store.getEmailCampaign(auth.tenantId, id);
    if (!existing) return json({ error: 'Campaign not found.' }, 404);
    if (!existing.recipients.length) return json({ error: 'Add at least one recipient before launching this campaign.' }, 400);
    return json({ campaign: await executeEdgeCampaign(auth.tenantId, id) });
  }

  const emailCampaignTestMatch = routePath.match(/^\/email\/campaigns\/([^/]+)\/test$/);
  if (emailCampaignTestMatch && method === 'POST') {
    if (auth.role === 'viewer') return json({ error: 'Viewers cannot send test emails.' }, 403);
    const id = decodeURIComponent(emailCampaignTestMatch[1]);
    const campaign = store.getEmailCampaign(auth.tenantId, id);
    if (!campaign) return json({ error: 'Campaign not found.' }, 404);
    const body = await readJson(request);
    const toEmail = normalizeEmailAddress(body.toEmail) || auth.user.email;
    const emailSettings = store.getEmailSettings(auth.tenantId);
    const tenant = store.getTenantById(auth.tenantId);
    const ctx = { name: auth.user.name, email: toEmail, company: tenant?.name || 'MEETLE', workspace: tenant?.name || 'MEETLE' };
    const finalHtml = composeFinalEmailHtml({
      htmlBody: campaign.htmlBody,
      preheader: applyMergeTags(campaign.preheader || '', ctx, false),
      settings: emailSettings,
      includeUnsubscribe: campaign.includeUnsubscribe,
      recipient: ctx,
    });
    const finalText = applyMergeTags(campaign.textBody || htmlToPlainText(campaign.htmlBody), ctx, false);
    const result = await sendEdgeEmail(env, auth.tenantId, toEmail, {
      subject: `[TEST] ${applyMergeTags(campaign.subject, ctx, false)}`,
      text: finalText,
      html: finalHtml,
      category: 'test',
      textPreview: finalText.slice(0, 140),
    });
    return json({ delivered: result.delivered, status: result.status });
  }

  const emailCampaignMatch = routePath.match(/^\/email\/campaigns\/([^/]+)$/);
  if (emailCampaignMatch) {
    const id = decodeURIComponent(emailCampaignMatch[1]);
    if (auth.role === 'viewer') return json({ error: 'Viewers cannot modify campaigns.' }, 403);
    if (method === 'PATCH') {
      const existing = store.getEmailCampaign(auth.tenantId, id);
      if (!existing) return json({ error: 'Campaign not found.' }, 404);
      const body = await readJson(request);
      const rawAud = body.audienceType !== undefined ? (String(body.audienceType) as CampaignAudienceType) : existing.audienceType;
      const audienceType = EDGE_AUDIENCE_TYPES.has(rawAud) ? rawAud : existing.audienceType;
      const rawStage = body.audienceStage !== undefined ? (String(body.audienceStage) as LeadStage) : existing.audienceStage;
      const audienceStage = rawStage && EDGE_VALID_LEAD_STAGES.has(rawStage) ? rawStage : undefined;
      let recipients = existing.recipients;
      if (body.audienceType !== undefined || body.audienceStage !== undefined || Array.isArray(body.manualRecipients)) {
        const manualList = Array.isArray(body.manualRecipients)
          ? body.manualRecipients
              .map((item) => {
                const obj = (item ?? {}) as Record<string, unknown>;
                const email = normalizeEmailAddress(obj.email);
                return email ? { email, name: sanitizeString(obj.name, 100) || undefined, company: sanitizeString(obj.company, 100) || undefined } : null;
              })
              .filter((x): x is { email: string; name: string | undefined; company: string | undefined } => Boolean(x))
          : existing.recipients.map((r) => ({ email: r.email, name: r.name, company: r.company }));
        recipients = store.resolveCampaignRecipients(auth.tenantId, audienceType, audienceStage, manualList);
      }
      const scheduledAt =
        body.scheduledAt === null
          ? undefined
          : body.scheduledAt !== undefined
            ? normalizeIsoEdge(body.scheduledAt)
            : existing.scheduledAt;
      const updated = store.updateEmailCampaign(auth.tenantId, id, {
        name: body.name !== undefined ? sanitizeString(body.name, 140) : existing.name,
        subject: body.subject !== undefined ? sanitizeString(body.subject, 240) : existing.subject,
        preheader: body.preheader !== undefined ? sanitizeString(body.preheader, 200) : existing.preheader,
        fromName: body.fromName !== undefined ? sanitizeString(body.fromName, 80) : existing.fromName,
        replyTo: body.replyTo !== undefined ? normalizeEmailAddress(body.replyTo) || existing.replyTo : existing.replyTo,
        templateId: body.templateId !== undefined ? sanitizeString(body.templateId, 100) || undefined : existing.templateId,
        htmlBody: body.htmlBody !== undefined ? sanitizeEmailHtml(body.htmlBody) : existing.htmlBody,
        textBody: body.textBody !== undefined ? sanitizeString(body.textBody, 50_000) : existing.textBody,
        audienceType,
        audienceStage,
        recipients,
        scheduledAt,
        status:
          body.scheduledAt === null && existing.status === 'scheduled'
            ? 'draft'
            : scheduledAt && scheduledAt > new Date().toISOString() && existing.status === 'draft'
              ? 'scheduled'
              : body.status === 'paused' || body.status === 'draft'
                ? body.status
                : existing.status,
        batchSize: body.batchSize !== undefined ? Math.max(1, Math.min(100, Number(body.batchSize) || 25)) : existing.batchSize,
        delayMs: body.delayMs !== undefined ? Math.max(0, Math.min(5000, Number(body.delayMs) || 0)) : existing.delayMs,
        includeUnsubscribe: body.includeUnsubscribe !== undefined ? Boolean(body.includeUnsubscribe) : existing.includeUnsubscribe,
      });
      return json({ campaign: updated });
    }
    if (method === 'DELETE') {
      const ok = store.deleteEmailCampaign(auth.tenantId, id);
      return ok ? json({ deleted: true }) : json({ error: 'Campaign not found.' }, 404);
    }
  }

  if (routePath === '/email/settings' && method === 'PATCH') {
    if (auth.role === 'viewer') return json({ error: 'Viewers cannot update email settings.' }, 403);
    const body = await readJson(request);
    const patch: Parameters<typeof store.updateEmailSettings>[1] = {};
    if (body.fromName !== undefined) patch.fromName = sanitizeString(body.fromName, 80);
    if (body.replyTo !== undefined) patch.replyTo = normalizeEmailAddress(body.replyTo) || '';
    if (body.defaultSignatureHtml !== undefined) patch.defaultSignatureHtml = sanitizeEmailHtml(body.defaultSignatureHtml);
    if (body.defaultSignatureText !== undefined) patch.defaultSignatureText = sanitizeString(body.defaultSignatureText, 2000);
    if (typeof body.includeUnsubscribeFooter === 'boolean') patch.includeUnsubscribeFooter = body.includeUnsubscribeFooter;
    if (body.unsubscribeFooterText !== undefined) patch.unsubscribeFooterText = sanitizeString(body.unsubscribeFooterText, 500);
    if (body.companyAddress !== undefined) patch.companyAddress = sanitizeString(body.companyAddress, 300);
    if (body.defaultBatchSize !== undefined) patch.defaultBatchSize = Number(body.defaultBatchSize);
    if (body.batchDelayMs !== undefined) patch.batchDelayMs = Number(body.batchDelayMs);
    if (body.dailySendCap !== undefined) patch.dailySendCap = Number(body.dailySendCap);
    if (body.sesConfigurationSet !== undefined) patch.sesConfigurationSet = sanitizeString(body.sesConfigurationSet, 120);
    if (body.inboundAddressHint !== undefined) patch.inboundAddressHint = sanitizeString(body.inboundAddressHint, 180);
    if (typeof body.trackPlainTextFallback === 'boolean') patch.trackPlainTextFallback = body.trackPlainTextFallback;
    if (Array.isArray(body.suppressedEmails)) patch.suppressedEmails = normalizeEmailList(body.suppressedEmails, 5000);
    return json({ settings: store.updateEmailSettings(auth.tenantId, patch) });
  }

  if (routePath === '/email/settings/test-smtp' && method === 'POST') {
    if (auth.role === 'viewer') return json({ error: 'Viewers cannot run SMTP tests.' }, 403);
    const body = await readJson(request);
    const toEmail = normalizeEmailAddress(body.toEmail) || auth.user.email;
    const smtp = getSmtpStatus(env);
    const testMail = buildTestEmail(
      store.getTenantById(auth.tenantId)?.name || 'MEETLE',
      toEmail,
      smtp.host,
      { port: smtp.port, region: smtp.region, secure: smtp.secure },
    );
    const result = await sendEdgeEmail(env, auth.tenantId, toEmail, testMail);
    return json({
      configured: Boolean(env.EMAIL_WEBHOOK_URL && /^https:\/\//i.test(env.EMAIL_WEBHOOK_URL)),
      delivered: result.delivered,
      status: result.status,
      host: smtp.host,
      port: smtp.port,
      region: smtp.region,
    });
  }

  return json({ error: 'Not found' }, 404);
}
