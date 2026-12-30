import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import type {
  Booking,
  CampaignAudienceType,
  EmailCampaign,
  EmailFolder,
  EmailTemplateCategory,
  LeadActivity,
  LeadSource,
  LeadStage,
  McpToolId,
  Role,
  StoredSettingsPayload,
} from './src/types/meetle.ts';
import { ALL_ROLES, canAssignRole, hasPermission, ROLE_META, type Permission } from './src/lib/rbac.ts';
import { buildIcsContent } from './src/lib/calendar.ts';
import { getPlatformMeta, isHttpUrl, normalizePlatformId } from './src/lib/platforms.ts';
import { isSafeAvatarUrl, sanitizeAvatarUrl } from './src/lib/media.ts';
import {
  getConfiguredProviders,
  isValidEmail,
  provisionMeetingLink,
  randomId,
  sanitizeSlug,
  sanitizeString,
  validateBookingPayload,
  validateEventTypePayload,
} from './server/meetle-core.ts';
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
  type SessionClaims,
} from './server/auth-core.ts';
import { createEnterpriseStore, toSafeUser, type StoredUser } from './server/enterprise-store.ts';
import {
  buildBookingEmail,
  buildBookingShareEmail,
  buildEmailTemplatePreviews,
  buildInviteEmail,
  buildOtpEmail,
  buildSecurityAlertEmail,
  buildScheduleInviteEmail,
  buildTestEmail,
  buildWelcomeEmail,
  getSmtpStatus,
  type RenderedEmail,
} from './server/mailer.ts';
import { sendEmailViaAwsSmtp } from './server/smtp-node.ts';
import {
  buildPlatformBindings,
  buildPlatformOverview,
  ensureEnvPlatformAdmin,
  getPublicPlatformSettings,
  sanitizePlatformConfigPatch,
} from './server/platform-analytics.ts';
import {
  buildWorkspaceAiContext,
  executeMcpTool,
  generateMcpTokenPlaintext,
  handleMcpJsonRpc,
  isSafeExternalMcpUrl,
  sanitizeHexColor,
  sha256Hex,
} from './server/mcp-engine.ts';
import { getAssistantStatus, runWorkspaceAssistant } from './server/gemini-assistant.ts';
import {
  applyMergeTags,
  composeFinalEmailHtml,
  computeCampaignStats,
  htmlToPlainText,
  normalizeEmailAddress,
  normalizeEmailList,
  sanitizeEmailHtml,
} from './server/email-platform.ts';
import { timingSafeEqual } from 'node:crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const isProduction = process.env.NODE_ENV === 'production';
const SERVER_STARTED_AT = Date.now();

const store = createEnterpriseStore();

interface AuthedRequest extends Request {
  auth?: {
    claims: SessionClaims;
    user: StoredUser;
    tenantId: string;
    role: Role;
  };
}

function getOrigin(req: Request): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0] || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0] || req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function isDevOtpPreviewAllowed(): boolean {
  return process.env.ALLOW_DEV_OTP_PREVIEW === 'true' || !isProduction;
}

async function resolveOptionalAuth(req: AuthedRequest): Promise<AuthedRequest['auth'] | null> {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) return null;
  const claims = await verifySessionToken(token, process.env);
  if (!claims) return null;
  const user = store.getUserById(claims.sub);
  if (!user || user.status !== 'active') return null;
  const membership = store.getMembership(user.id, claims.tid);
  if (!membership || membership.status !== 'active') return null;
  return {
    claims,
    user,
    tenantId: claims.tid,
    role: membership.role,
  };
}

function requireAuth(permission?: Permission) {
  return async (req: AuthedRequest, res: Response, next: NextFunction) => {
    const auth = await resolveOptionalAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    if (permission && !hasPermission(auth.role, permission)) {
      res.status(403).json({
        error: `Access denied. Role "${ROLE_META[auth.role]?.label || auth.role}" lacks permission "${permission}".`,
      });
      return;
    }
    req.auth = auth;
    next();
  };
}

function requireSuperAdmin() {
  return async (req: AuthedRequest, res: Response, next: NextFunction) => {
    const auth = await resolveOptionalAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    if (auth.role !== 'super_admin') {
      res.status(403).json({ error: 'Super Admin platform privileges are required.' });
      return;
    }
    req.auth = auth;
    next();
  };
}

async function dispatchEmail(tenantId: string, to: string, rendered: RenderedEmail) {
  const result = await sendEmailViaAwsSmtp(process.env, to, rendered);
  store.recordEmailOutbox({
    tenantId,
    to,
    subject: rendered.subject,
    category: rendered.category,
    textPreview: rendered.textPreview,
    deliveryMode: result.deliveryMode,
    status: result.status,
    errorMessage: result.errorMessage,
  });
  return result;
}

async function issueSessionPayload(user: StoredUser, tenantId: string) {
  const userMemberships = store.listMembershipsForUser(user.id);
  const superAdminMembership = userMemberships.find((m) => m.role === 'super_admin' && m.status === 'active');
  const requestedMembership = store.getMembership(user.id, tenantId);
  const effectiveTenantId = requestedMembership?.role === 'super_admin'
    ? tenantId
    : superAdminMembership?.tenant.id || tenantId;
  const membership = store.getMembership(user.id, effectiveTenantId);
  const tenant = store.getTenantById(effectiveTenantId);
  if (!membership || !tenant) {
    throw new Error('Membership or workspace not found');
  }
  const config = store.getPlatformConfig();
  const isPlatformAdmin = Boolean(superAdminMembership);
  const ttlSeconds = Math.max(1, Math.min(168, config.sessionTtlHours || 12)) * 3600;
  const token = await signSessionToken(
    {
      sub: user.id,
      tid: effectiveTenantId,
      role: membership.role,
      email: user.email,
    },
    process.env,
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

function resolveTenantBySlugOrDefault(slug?: unknown) {
  if (typeof slug === 'string' && slug.trim()) {
    const found = store.getTenantBySlug(slug);
    if (found) return found;
  }
  return store.getDefaultTenant();
}

function redactBookingForPublic(b: Booking): Booking {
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

async function startServer() {
  await ensureEnvPlatformAdmin(store, process.env);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    const isEmbed = req.path === '/book' && req.query.embed === '1';
    if (!isEmbed) {
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    }
    if (isProduction) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // ---------------------------------------------------------------------------
  // Health & Bootstrap
  // ---------------------------------------------------------------------------
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/bootstrap', async (req: AuthedRequest, res: Response) => {
    const auth = await resolveOptionalAuth(req);
    const tenant = auth
      ? (store.getTenantById(auth.tenantId) ?? store.getDefaultTenant())
      : resolveTenantBySlugOrDefault(req.query.host);

    const eventTypes = store.listEventTypes(tenant.id);
    const rawBookings = store.listBookings(tenant.id);
    const settingsPayload = store.getSettingsPayload(tenant.id);

    const bookings = auth
      ? hasPermission(auth.role, 'bookings:read_all')
        ? rawBookings
        : rawBookings.filter((b) => b.email === auth.user.email || b.eventId)
      : rawBookings.map(redactBookingForPublic);

    // Strip internal host email & connected provider account identifiers for unauthenticated callers
    const publicSettingsPayload: StoredSettingsPayload = auth
      ? settingsPayload
      : {
          ...settingsPayload,
          settings: {
            ...settingsPayload.settings,
            profile: {
              ...settingsPayload.settings.profile,
              email: '',
            },
            providers: Object.fromEntries(
              Object.entries(settingsPayload.settings.providers).map(([key, cfg]) => [
                key,
                { connected: cfg.connected, account: '', autoLink: cfg.autoLink },
              ]),
            ) as StoredSettingsPayload['settings']['providers'],
          },
        };

    res.json({
      eventTypes,
      bookings,
      settingsPayload: publicSettingsPayload,
      liveProviders: getConfiguredProviders(process.env),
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
      ...(auth && hasPermission(auth.role, 'smtp:manage') ? { smtpStatus: getSmtpStatus(process.env) } : {}),
      unreadNotifications: auth ? store.getUnreadCount(tenant.id) : 0,
      platformSettings: getPublicPlatformSettings(store.getPlatformConfig()),
    });
  });

  // ---------------------------------------------------------------------------
  // Authentication (Password + Email OTP)
  // ---------------------------------------------------------------------------
  app.get('/api/auth/status', (_req: Request, res: Response) => {
    res.json({
      setupRequired: !store.hasAnyUsers(),
    });
  });

  // One-time atomic first-run Super Admin + Workspace setup
  app.post('/api/auth/setup', async (req: Request, res: Response) => {
    if (store.hasAnyUsers()) {
      res.status(403).json({ error: 'Workspace is already initialized. Please sign in.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = sanitizeString(body.name, 120);
    const email = sanitizeString(body.email, 254).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    const orgName = sanitizeString(body.orgName, 120) || 'MEETLE Workspace';

    if (!name) {
      res.status(400).json({ error: 'Admin name is required' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'A valid admin email is required' });
      return;
    }
    const pwErr = isStrongPassword(password);
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }

    const passwordHash = await hashPassword(password);
    const defaultTenant = store.getDefaultTenant();
    store.updateTenant(defaultTenant.id, {
      name: orgName,
      slug: sanitizeSlug(sanitizeString(body.orgSlug, 60) || name.split(' ')[0] || defaultTenant.slug),
    });

    const user = store.createUser({
      name,
      email,
      passwordHash,
      emailVerified: true,
      mfaEnabled: Boolean(body.mfaEnabled),
    });
    user.lastLoginAt = new Date().toISOString();
    store.addMembership(user.id, defaultTenant.id, 'super_admin');

    const currentSettings = store.getSettingsPayload(defaultTenant.id);
    currentSettings.settings.profile.name = name;
    currentSettings.settings.profile.initials = user.initials;
    currentSettings.settings.profile.email = email;
    store.saveSettingsPayload(defaultTenant.id, currentSettings);

    store.recordAudit({
      tenantId: defaultTenant.id,
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: 'super_admin',
      action: 'auth.setup',
      targetType: 'auth',
      targetId: user.id,
      summary: `Initial workspace "${orgName}" created by ${user.email}`,
    });
    store.addNotification({
      tenantId: defaultTenant.id,
      userId: user.id,
      category: 'system',
      title: 'Workspace initialized',
      message: `${orgName} is live. Configure AWS SES SMTP in Admin → Email & SMTP to deliver live OTPs.`,
    });

    const handle = store.getSettingsPayload(defaultTenant.id).settings.profile.handle || defaultTenant.slug;
    void dispatchEmail(
      defaultTenant.id,
      user.email,
      buildWelcomeEmail({
        name: user.name,
        orgName: defaultTenant.name,
        roleLabel: ROLE_META.super_admin.label,
        dashboardUrl: `${getOrigin(req)}/dashboard`,
        bookingUrl: `${getOrigin(req)}/book?host=${encodeURIComponent(handle)}`,
        brandColor: defaultTenant.brandColor,
      }),
    );

    res.status(201).json(await issueSessionPayload(user, defaultTenant.id));
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const email = sanitizeString(body.email, 254).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';

    if (!isValidEmail(email) || !password) {
      res.status(400).json({ error: 'Email and password are required' });
      return;
    }

    const rateKey = `${email}|${req.ip || 'unknown'}`;
    if (!store.canAttemptLogin(rateKey)) {
      res.status(429).json({ error: 'Too many failed sign-in attempts. Please wait 15 minutes or reset your password.' });
      return;
    }

    const user = store.getUserByEmail(email);
    const valid = user ? await verifyPassword(password, user.passwordHash) : false;
    if (!user || !valid || user.status !== 'active') {
      store.recordLoginFailure(rateKey);
      store.recordAudit({
        tenantId: store.getDefaultTenant().id,
        actorEmail: email,
        actorRole: 'guest',
        action: 'auth.login_failed',
        targetType: 'auth',
        summary: `Failed sign-in attempt for ${email}`,
      });
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }
    store.clearLoginFailures(rateKey);

    const userMemberships = store.listMembershipsForUser(user.id);
    if (userMemberships.length === 0) {
      res.status(403).json({ error: 'No active workspace membership found for this account.' });
      return;
    }

    const activeTenant =
      userMemberships.find((m) => m.role === 'super_admin' && m.status === 'active')?.tenant ??
      userMemberships[0].tenant;
    const platformConfig = store.getPlatformConfig();
    const requiresOtp = Boolean(user.mfaEnabled || activeTenant.mfaRequired || platformConfig.requireMfaGlobal);
    const otpTtlMs = Math.max(2, Math.min(30, platformConfig.otpExpiryMinutes || 10)) * 60_000;

    if (requiresOtp) {
      if (!store.canSendOtp(user.email)) {
        res.status(429).json({ error: 'Too many OTP requests. Please wait 15 minutes.' });
        return;
      }
      const code = generateOtpCode();
      const { salt, hash } = await hashOtp(code);
      const challengeId = randomId('otp');
      store.saveOtpChallenge({
        id: challengeId,
        userId: user.id,
        email: user.email,
        tenantId: activeTenant.id,
        purpose: 'mfa',
        salt,
        hash,
        attempts: 0,
        maxAttempts: 5,
        expiresAt: Date.now() + otpTtlMs,
        createdAt: Date.now(),
      });
      const mail = buildOtpEmail({
        code,
        orgName: activeTenant.name,
        purpose: 'mfa',
        brandColor: activeTenant.brandColor,
      });
      const delivery = await dispatchEmail(activeTenant.id, user.email, mail);
      store.recordAudit({
        tenantId: activeTenant.id,
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: userMemberships[0].role,
        action: 'auth.otp_sent',
        targetType: 'auth',
        targetId: challengeId,
        summary: `MFA Email OTP issued to ${user.email} (${delivery.deliveryMode})`,
      });
      res.json({
        otpRequired: true,
        challengeId,
        email: user.email,
        deliveryMode: delivery.delivered ? 'email' : 'preview',
        ...(isDevOtpPreviewAllowed() && !delivery.delivered ? { previewOtp: code } : {}),
      });
      return;
    }

    store.updateUser(user.id, { lastLoginAt: new Date().toISOString() });
    store.recordAudit({
      tenantId: activeTenant.id,
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: userMemberships[0].role,
      action: 'auth.login',
      targetType: 'auth',
      targetId: user.id,
      summary: `${user.email} signed in with password`,
    });
    res.json(await issueSessionPayload(user, activeTenant.id));
  });

  app.post('/api/auth/otp/request', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const email = sanitizeString(body.email, 254).toLowerCase();
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Enter a valid email address' });
      return;
    }

    const user = store.getUserByEmail(email);
    if (!user || user.status !== 'active') {
      res.status(404).json({ error: 'No active account found for that email. Register or ask an admin for an invite.' });
      return;
    }

    if (!store.canSendOtp(email)) {
      res.status(429).json({ error: 'Rate limit reached. Please wait a few minutes before requesting another code.' });
      return;
    }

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

    const mail = buildOtpEmail({
      code,
      orgName: tenant.name,
      purpose: 'login',
      brandColor: tenant.brandColor,
    });
    const delivery = await dispatchEmail(tenant.id, user.email, mail);

    store.recordAudit({
      tenantId: tenant.id,
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: memberships[0]?.role,
      action: 'auth.otp_sent',
      targetType: 'auth',
      targetId: challengeId,
      summary: `Passwordless Email OTP sent to ${user.email} (${delivery.deliveryMode})`,
    });

    res.json({
      challengeId,
      email: user.email,
      expiresInSeconds: otpTtlSec,
      deliveryMode: delivery.delivered ? 'email' : 'preview',
      status: delivery.delivered ? 'sent' : 'preview',
      ...(isDevOtpPreviewAllowed() && !delivery.delivered ? { previewOtp: code } : {}),
    });
  });

  app.post('/api/auth/otp/verify', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const challengeId = sanitizeString(body.challengeId, 100);
    const code = sanitizeString(body.code, 12).replace(/\s+/g, '');

    if (!challengeId || !/^\d{6}$/.test(code)) {
      res.status(400).json({ error: 'Enter the 6-digit verification code' });
      return;
    }

    const challenge = store.getOtpChallenge(challengeId);
    if (!challenge || challenge.usedAt) {
      res.status(400).json({ error: 'Verification code is invalid or already used' });
      return;
    }
    if (Date.now() > challenge.expiresAt) {
      res.status(400).json({ error: 'Verification code expired. Please request a new one.' });
      return;
    }
    if (challenge.attempts >= challenge.maxAttempts) {
      res.status(429).json({ error: 'Too many invalid attempts. Request a new code.' });
      return;
    }

    challenge.attempts += 1;
    const valid = await verifyOtp(code, challenge.salt, challenge.hash);
    if (!valid) {
      res.status(401).json({
        error: `Incorrect code. ${Math.max(0, challenge.maxAttempts - challenge.attempts)} attempt(s) remaining.`,
      });
      return;
    }

    challenge.usedAt = Date.now();
    const user = challenge.userId
      ? store.getUserById(challenge.userId)
      : store.getUserByEmail(challenge.email);
    if (!user || user.status !== 'active') {
      res.status(404).json({ error: 'Account unavailable' });
      return;
    }

    store.updateUser(user.id, {
      emailVerified: true,
      lastLoginAt: new Date().toISOString(),
    });
    const membership = store.getMembership(user.id, challenge.tenantId);
    store.recordAudit({
      tenantId: challenge.tenantId,
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: membership?.role,
      action: 'auth.otp_verified',
      targetType: 'auth',
      targetId: challenge.id,
      summary: `${user.email} verified Email OTP (${challenge.purpose})`,
    });

    res.json(await issueSessionPayload(user, challenge.tenantId));
  });

  // Register new tenant workspace OR accept an existing team invite token
  app.post('/api/auth/register', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = sanitizeString(body.name, 120);
    const email = sanitizeString(body.email, 254).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    const inviteToken = sanitizeString(body.inviteToken, 120);
    const orgName = sanitizeString(body.orgName, 120);

    if (!name) {
      res.status(400).json({ error: 'Full name is required' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'A valid email is required' });
      return;
    }
    const platformConfig = store.getPlatformConfig();
    const pwErr = platformConfig.enforceStrongPasswords
      ? isStrongPassword(password)
      : password.length < 8
        ? 'Password must be at least 8 characters long'
        : null;
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }
    if (store.getUserByEmail(email)) {
      res.status(409).json({ error: 'An account with that email already exists. Please sign in.' });
      return;
    }

    let targetTenantId: string;
    let assignedRole: Role = 'org_admin';

    if (inviteToken) {
      const invite = store.getInviteByToken(inviteToken);
      if (!invite) {
        res.status(400).json({ error: 'Invite link is invalid or expired.' });
        return;
      }
      if (invite.email !== email) {
        res.status(403).json({ error: 'Please register with the exact email address that received this invite.' });
        return;
      }
      targetTenantId = invite.tenantId;
      assignedRole = invite.role;
      store.markInviteAccepted(invite.id);
    } else {
      if (!platformConfig.allowPublicSignup) {
        res.status(403).json({ error: 'Public self-signup is currently disabled by Platform Admin. Please use a workspace invitation link.' });
        return;
      }
      if (!orgName) {
        res.status(400).json({ error: 'Workspace / organization name is required' });
        return;
      }
      const createdTenant = store.createTenant({
        name: orgName,
        plan: platformConfig.defaultPlan || 'business',
        mfaRequired: platformConfig.requireMfaGlobal,
      });
      targetTenantId = createdTenant.id;
      assignedRole = 'org_admin';
    }

    const passwordHash = await hashPassword(password);
    const user = store.createUser({
      name,
      email,
      passwordHash,
      emailVerified: Boolean(inviteToken),
      mfaEnabled: false,
    });
    user.lastLoginAt = new Date().toISOString();
    store.addMembership(user.id, targetTenantId, assignedRole);

    store.recordAudit({
      tenantId: targetTenantId,
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: assignedRole,
      action: inviteToken ? 'member.invite_accepted' : 'tenant.created',
      targetType: inviteToken ? 'member' : 'tenant',
      targetId: inviteToken ? user.id : targetTenantId,
      summary: inviteToken
        ? `${user.email} accepted invite as ${ROLE_META[assignedRole].label}`
        : `${user.email} created new workspace "${orgName}"`,
    });
    store.addNotification({
      tenantId: targetTenantId,
      category: 'team',
      title: inviteToken ? 'New team member joined' : 'Workspace created',
      message: `${name} (${email}) joined as ${ROLE_META[assignedRole].label}.`,
    });

    const joinedTenant = store.getTenantById(targetTenantId) ?? store.getDefaultTenant();
    const joinedHandle = store.getSettingsPayload(targetTenantId).settings.profile.handle || joinedTenant.slug;
    void dispatchEmail(
      targetTenantId,
      user.email,
      buildWelcomeEmail({
        name: user.name,
        orgName: joinedTenant.name,
        roleLabel: ROLE_META[assignedRole].label,
        dashboardUrl: `${getOrigin(req)}/dashboard`,
        bookingUrl: `${getOrigin(req)}/book?host=${encodeURIComponent(joinedHandle)}`,
        brandColor: joinedTenant.brandColor,
      }),
    );

    res.status(201).json(await issueSessionPayload(user, targetTenantId));
  });

  app.get('/api/auth/me', requireAuth(), async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    res.json({
      user: toSafeUser(auth.user),
      activeTenant: store.getTenantById(auth.tenantId),
      activeRole: auth.role,
      memberships: store.listMembershipsForUser(auth.user.id),
      unreadNotifications: store.getUnreadCount(auth.tenantId),
    });
  });

  app.post('/api/auth/switch-tenant', requireAuth(), async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const tenantId = sanitizeString((req.body ?? {}).tenantId, 100);
    const membership = store.getMembership(auth.user.id, tenantId);
    if (!membership || membership.status !== 'active') {
      res.status(403).json({ error: 'You do not have access to that workspace.' });
      return;
    }
    res.json(await issueSessionPayload(auth.user, tenantId));
  });

  // Password Reset via Email OTP (non-enumerating response)
  app.post('/api/auth/password/reset/request', async (req: Request, res: Response) => {
    const email = sanitizeString((req.body ?? {}).email, 254).toLowerCase();
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Enter a valid email address' });
      return;
    }
    const genericMsg = 'If an active account exists for that email, a 6-digit reset code has been sent.';
    const user = store.getUserByEmail(email);
    if (!user || user.status !== 'active') {
      res.json({ message: genericMsg });
      return;
    }
    if (!store.canSendOtp(email)) {
      res.status(429).json({ error: 'Too many code requests. Please wait 15 minutes.' });
      return;
    }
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
    const mail = buildOtpEmail({
      code,
      orgName: tenant.name,
      purpose: 'verify',
      brandColor: tenant.brandColor,
    });
    const delivery = await dispatchEmail(tenant.id, user.email, mail);
    store.recordAudit({
      tenantId: tenant.id,
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: memberships[0]?.role,
      action: 'auth.password_reset_requested',
      targetType: 'auth',
      targetId: challengeId,
      summary: `Password reset OTP issued for ${user.email} (${delivery.deliveryMode})`,
    });
    res.json({
      challengeId,
      deliveryMode: delivery.delivered ? 'email' : 'preview',
      message: genericMsg,
      ...(isDevOtpPreviewAllowed() && !delivery.delivered ? { previewOtp: code } : {}),
    });
  });

  app.post('/api/auth/password/reset/confirm', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const challengeId = sanitizeString(body.challengeId, 100);
    const code = sanitizeString(body.code, 12).replace(/\s+/g, '');
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    const platformConfig = store.getPlatformConfig();
    const pwErr = platformConfig.enforceStrongPasswords
      ? isStrongPassword(newPassword)
      : newPassword.length < 8
        ? 'Password must be at least 8 characters long'
        : null;
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }
    const challenge = store.getOtpChallenge(challengeId);
    if (!challenge || challenge.purpose !== 'reset' || challenge.usedAt || Date.now() > challenge.expiresAt) {
      res.status(400).json({ error: 'Reset code is invalid or expired.' });
      return;
    }
    if (challenge.attempts >= challenge.maxAttempts) {
      res.status(429).json({ error: 'Too many invalid attempts. Request a new code.' });
      return;
    }
    challenge.attempts += 1;
    const valid = await verifyOtp(code, challenge.salt, challenge.hash);
    if (!valid) {
      res.status(401).json({ error: 'Incorrect verification code.' });
      return;
    }
    challenge.usedAt = Date.now();
    const user = challenge.userId ? store.getUserById(challenge.userId) : store.getUserByEmail(challenge.email);
    if (!user || user.status !== 'active') {
      res.status(404).json({ error: 'Account unavailable.' });
      return;
    }
    store.updateUser(user.id, { passwordHash: await hashPassword(newPassword) });
    store.clearLoginFailures(`${user.email}|${req.ip || 'unknown'}`);
    const tenant = store.getTenantById(challenge.tenantId) ?? store.getDefaultTenant();
    store.recordAudit({
      tenantId: tenant.id,
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'auth.password_reset_completed',
      targetType: 'auth',
      targetId: user.id,
      summary: `${user.email} reset account password via Email OTP`,
    });
    void dispatchEmail(
      tenant.id,
      user.email,
      buildSecurityAlertEmail({
        orgName: tenant.name,
        eventTitle: 'Your password was reset',
        summary: 'Your MEETLE password was updated using Email OTP verification. If this was not you, contact your administrator immediately.',
        actorEmail: user.email,
        severity: 'warning',
        actionUrl: `${getOrigin(req)}/login`,
        actionLabel: 'Sign in',
        brandColor: tenant.brandColor,
      }),
    );
    res.json({ ok: true, message: 'Password updated. You can now sign in.' });
  });

  app.post('/api/auth/password/change', requireAuth(), async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    if (!currentPassword || !newPassword) {
      res.status(400).json({ error: 'Current and new passwords are required.' });
      return;
    }
    const matches = await verifyPassword(currentPassword, auth.user.passwordHash);
    if (!matches) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    const platformConfig = store.getPlatformConfig();
    const pwErr = platformConfig.enforceStrongPasswords
      ? isStrongPassword(newPassword)
      : newPassword.length < 8
        ? 'Password must be at least 8 characters long'
        : null;
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }
    store.updateUser(auth.user.id, { passwordHash: await hashPassword(newPassword) });
    const tenant = store.getTenantById(auth.tenantId) ?? store.getDefaultTenant();
    store.recordAudit({
      tenantId: auth.tenantId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'auth.password_changed',
      targetType: 'auth',
      targetId: auth.user.id,
      summary: `${auth.user.email} changed account password`,
    });
    void dispatchEmail(
      auth.tenantId,
      auth.user.email,
      buildSecurityAlertEmail({
        orgName: tenant.name,
        eventTitle: 'Your password was changed',
        summary: 'Your account password was changed from Profile & Security. If you did not make this change, contact support right away.',
        actorEmail: auth.user.email,
        severity: 'warning',
        actionUrl: `${getOrigin(req)}/profile`,
        actionLabel: 'Review account',
        brandColor: tenant.brandColor,
      }),
    );
    res.json({ ok: true });
  });

  app.patch('/api/auth/mfa', requireAuth(), async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const enabled = Boolean((req.body ?? {}).enabled);
    const updated = store.updateUser(auth.user.id, { mfaEnabled: enabled });
    store.recordAudit({
      tenantId: auth.tenantId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'auth.mfa_updated',
      targetType: 'auth',
      targetId: auth.user.id,
      summary: `${auth.user.email} ${enabled ? 'enabled' : 'disabled'} Email OTP MFA`,
    });
    const mfaTenant = store.getTenantById(auth.tenantId) ?? store.getDefaultTenant();
    void dispatchEmail(
      auth.tenantId,
      auth.user.email,
      buildSecurityAlertEmail({
        orgName: mfaTenant.name,
        eventTitle: enabled ? 'Two-factor authentication enabled' : 'Two-factor authentication disabled',
        summary: enabled
          ? 'Email OTP two-factor authentication was turned on for your account. Future sign-ins will require a 6-digit verification code.'
          : 'Email OTP two-factor authentication was turned off for your account. Re-enable it anytime from Profile & Security.',
        actorEmail: auth.user.email,
        severity: enabled ? 'info' : 'warning',
        actionUrl: `${getOrigin(req)}/dashboard`,
        actionLabel: 'Review Security Settings',
        brandColor: mfaTenant.brandColor,
      }),
    );
    res.json({ user: updated ? toSafeUser(updated) : toSafeUser(auth.user) });
  });

  app.patch('/api/auth/profile', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: Partial<StoredUser> = {};

    if (typeof body.name === 'string') {
      const cleanName = sanitizeString(body.name, 120);
      if (!cleanName) {
        res.status(400).json({ error: 'Display name cannot be empty' });
        return;
      }
      patch.name = cleanName;
      const parts = cleanName.split(/\s+/).filter(Boolean);
      patch.initials =
        parts.length >= 2
          ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
          : (parts[0]?.slice(0, 2) || 'ML').toUpperCase();
    }

    if (typeof body.title === 'string') {
      patch.title = sanitizeString(body.title, 100);
    }

    if ('avatarUrl' in body) {
      if (body.avatarUrl === '' || body.avatarUrl === null) {
        patch.avatarUrl = undefined;
      } else if (isSafeAvatarUrl(body.avatarUrl)) {
        patch.avatarUrl = body.avatarUrl.trim();
      } else {
        res.status(400).json({ error: 'Avatar must be a PNG, JPG, or WebP image under 250 KB, or an HTTPS URL.' });
        return;
      }
    }

    const updatedUser = store.updateUser(auth.user.id, patch) ?? auth.user;

    // Sync public host profile on the workspace when allowed or matching email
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
      if (typeof body.handle === 'string' && body.handle.trim()) {
        nextProfile.handle = sanitizeSlug(body.handle);
      }
      if (typeof body.tagline === 'string') {
        nextProfile.tagline = sanitizeString(body.tagline, 120);
      }
      if (typeof body.bio === 'string') {
        nextProfile.bio = sanitizeString(body.bio, 600);
      }
      updatedSettings = store.saveSettingsPayload(auth.tenantId, {
        ...settingsPayload,
        settings: { ...settingsPayload.settings, profile: nextProfile },
      });
    }

    store.recordAudit({
      tenantId: auth.tenantId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'profile.updated',
      targetType: 'member',
      targetId: auth.user.id,
      summary: `${auth.user.email} updated their profile${'avatarUrl' in patch ? ' photo' : ''}`,
    });

    res.json({
      user: toSafeUser(updatedUser),
      ...(updatedSettings ? { settingsPayload: updatedSettings } : {}),
    });
  });

  app.post('/api/auth/logout', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    store.recordAudit({
      tenantId: auth.tenantId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'auth.logout',
      targetType: 'auth',
      targetId: auth.user.id,
      summary: `${auth.user.email} signed out`,
    });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Event Types (RBAC-protected writes)
  // ---------------------------------------------------------------------------
  app.get('/api/event-types', async (req: AuthedRequest, res: Response) => {
    const auth = await resolveOptionalAuth(req);
    const tenantId = auth?.tenantId ?? resolveTenantBySlugOrDefault(req.query.host).id;
    res.json({ eventTypes: store.listEventTypes(tenantId) });
  });

  app.post('/api/event-types', requireAuth('event_types:write_own'), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const { data, error } = validateEventTypePayload((req.body ?? {}) as Record<string, unknown>);
    if (error || !data) {
      res.status(400).json({ error: error || 'Invalid event type' });
      return;
    }
    const saved = store.upsertEventType(auth.tenantId, data);
    store.recordAudit({
      tenantId: auth.tenantId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'event_type.created',
      targetType: 'event_type',
      targetId: saved.id,
      summary: `Created event type "${saved.title}"`,
    });
    res.status(201).json({ eventType: saved });
  });

  app.put('/api/event-types/:id', requireAuth('event_types:write_own'), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const id = sanitizeString(req.params.id, 100);
    const { data, error } = validateEventTypePayload((req.body ?? {}) as Record<string, unknown>, id);
    if (error || !data) {
      res.status(400).json({ error: error || 'Invalid event type' });
      return;
    }
    const saved = store.upsertEventType(auth.tenantId, data);
    store.recordAudit({
      tenantId: auth.tenantId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'event_type.updated',
      targetType: 'event_type',
      targetId: saved.id,
      summary: `Updated event type "${saved.title}"`,
    });
    res.json({ eventType: saved });
  });

  app.delete('/api/event-types/:id', requireAuth('event_types:write_own'), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const id = sanitizeString(req.params.id, 100);
    store.deleteEventType(auth.tenantId, id);
    store.recordAudit({
      tenantId: auth.tenantId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'event_type.deleted',
      targetType: 'event_type',
      targetId: id,
      summary: `Deleted event type ${id}`,
    });
    res.json({ deleted: true, id });
  });

  // ---------------------------------------------------------------------------
  // Bookings (public creation for guests; RBAC-protected reads/mutations)
  // ---------------------------------------------------------------------------
  app.get('/api/bookings', requireAuth('bookings:read_own'), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const all = store.listBookings(auth.tenantId);
    res.json({ bookings: all });
  });

  app.post('/api/bookings', async (req: AuthedRequest, res: Response) => {
    const auth = await resolveOptionalAuth(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const tenant = auth
      ? (store.getTenantById(auth.tenantId) ?? store.getDefaultTenant())
      : resolveTenantBySlugOrDefault(body.hostSlug);

    const { data, error } = validateBookingPayload(body);
    if (error || !data) {
      res.status(400).json({ error: error || 'Invalid booking' });
      return;
    }

    const settingsPayload = store.getSettingsPayload(tenant.id);
    const eventTypes = store.listEventTypes(tenant.id);
    const eventType = eventTypes.find((e) => e.id === data.eventId);
    const providerConfig = settingsPayload.settings.providers[data.location];

    const generated = await provisionMeetingLink(process.env, {
      platform: data.location,
      autoGenerate:
        settingsPayload.settings.autoGenerateLinks && (providerConfig?.autoLink ?? true),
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
    const slug = eventType?.slug || 'meeting';
    const booking: Booking = {
      ...data,
      id,
      meetingLink: generated.link,
      zoomLink: generated.link,
      meetingId: generated.meetingId,
      passcode: generated.passcode,
      meetingSource: generated.source,
      meetleLink: `${getOrigin(req)}/?host=${encodeURIComponent(tenant.slug)}&booking=${encodeURIComponent(id)}&event=${encodeURIComponent(slug)}`,
      createdAt: now,
      updatedAt: now,
    };

    store.upsertBooking(tenant.id, booking);

    // Send transactional confirmation email (with ICS calendar invite) + notification + audit entry
    const icsContent = buildIcsContent(
      booking,
      settingsPayload.settings.profile.name,
      settingsPayload.settings.profile.email,
      { method: 'REQUEST', status: 'CONFIRMED', sequence: 0 },
    );
    const mail = buildBookingEmail({
      kind: 'booking_confirm',
      booking,
      hostName: settingsPayload.settings.profile.name,
      orgName: tenant.name,
      brandColor: tenant.brandColor,
      icsContent,
    });
    void dispatchEmail(tenant.id, booking.email, mail);
    for (const guest of booking.guests.slice(0, 5)) {
      void dispatchEmail(tenant.id, guest, mail);
    }

    store.addNotification({
      tenantId: tenant.id,
      category: 'booking',
      title: `New booking: ${booking.eventTitle}`,
      message: `${booking.name} booked ${booking.date} at ${booking.time} (${booking.location}).`,
    });
    store.recordAudit({
      tenantId: tenant.id,
      actorUserId: auth?.user.id,
      actorEmail: auth?.user.email || booking.email,
      actorRole: auth?.role || 'guest',
      action: 'booking.created',
      targetType: 'booking',
      targetId: booking.id,
      summary: `${booking.name} booked "${booking.eventTitle}" on ${booking.date} ${booking.time} (${booking.location})`,
    });

    res.status(201).json({ booking });
  });

  app.get('/api/bookings/:id/ics', requireAuth('bookings:read_own'), (req: AuthedRequest, res: Response) => {
    if (!store.getPlatformConfig().features.calendarIcs) {
      res.status(403).json({ error: 'Calendar .ICS downloads are currently disabled by Platform Admin.' });
      return;
    }
    const auth = req.auth!;
    const id = sanitizeString(req.params.id, 100);
    const booking = store.getBooking(auth.tenantId, id);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }
    const { settings } = store.getSettingsPayload(auth.tenantId);
    const ics = buildIcsContent(booking, settings.profile.name, settings.profile.email);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="meetle-${id.slice(0, 10)}.ics"`);
    res.send(ics);
  });

  const handleUpdateBooking = async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const id = sanitizeString(req.params.id, 100);
    const existing = store.getBooking(auth.tenantId, id);
    if (!existing) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }
    const merged = { ...existing, ...(req.body ?? {}), id };
    const { data, error } = validateBookingPayload(merged as Record<string, unknown>);
    if (error || !data) {
      res.status(400).json({ error: error || 'Invalid booking update' });
      return;
    }

    const tenant = store.getTenantById(auth.tenantId) ?? store.getDefaultTenant();
    const settingsPayload = store.getSettingsPayload(auth.tenantId);

    let meetingLink = existing.meetingLink;
    let meetingId = existing.meetingId;
    let passcode = existing.passcode;
    let meetingSource = existing.meetingSource;

    if (data.location !== existing.location) {
      const providerConfig = settingsPayload.settings.providers[data.location];
      const regenerated = await provisionMeetingLink(process.env, {
        platform: data.location,
        autoGenerate:
          settingsPayload.settings.autoGenerateLinks && (providerConfig?.autoLink ?? true),
        title: `${data.eventTitle} — ${data.name}`,
        date: data.date,
        time: data.time,
        duration: data.duration,
        timezone: data.timezone,
        guests: data.guests,
        account: providerConfig?.account,
      });
      meetingLink = regenerated.link;
      meetingId = regenerated.meetingId;
      passcode = regenerated.passcode;
      meetingSource = regenerated.source;
    }

    const updated: Booking = {
      ...existing,
      ...data,
      id,
      meetingLink,
      zoomLink: meetingLink,
      meetingId,
      passcode,
      meetingSource,
      meetleLink: existing.meetleLink,
      updatedAt: new Date().toISOString(),
    };
    store.upsertBooking(auth.tenantId, updated);

    const rescheduleIcs = buildIcsContent(
      updated,
      settingsPayload.settings.profile.name,
      settingsPayload.settings.profile.email,
      { method: 'REQUEST', status: 'CONFIRMED', sequence: 1 },
    );
    const mail = buildBookingEmail({
      kind: 'booking_reschedule',
      booking: updated,
      hostName: settingsPayload.settings.profile.name,
      orgName: tenant.name,
      brandColor: tenant.brandColor,
      icsContent: rescheduleIcs,
    });
    void dispatchEmail(auth.tenantId, updated.email, mail);

    store.addNotification({
      tenantId: auth.tenantId,
      category: 'booking',
      title: `Booking rescheduled: ${updated.eventTitle}`,
      message: `${updated.name} moved to ${updated.date} at ${updated.time} (${updated.location}).`,
    });
    store.recordAudit({
      tenantId: auth.tenantId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'booking.rescheduled',
      targetType: 'booking',
      targetId: id,
      summary: `Rescheduled "${updated.eventTitle}" for ${updated.name} to ${updated.date} ${updated.time}`,
    });

    res.json({ booking: updated });
  };

  app.put('/api/bookings/:id', requireAuth('bookings:write_own'), handleUpdateBooking);
  app.patch('/api/bookings/:id', requireAuth('bookings:write_own'), handleUpdateBooking);

  app.delete('/api/bookings/:id', requireAuth('bookings:write_own'), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const id = sanitizeString(req.params.id, 100);
    const existing = store.getBooking(auth.tenantId, id);
    store.deleteBooking(auth.tenantId, id);
    if (existing) {
      const tenant = store.getTenantById(auth.tenantId) ?? store.getDefaultTenant();
      const settingsPayload = store.getSettingsPayload(auth.tenantId);
      const cancelIcs = buildIcsContent(
        existing,
        settingsPayload.settings.profile.name,
        settingsPayload.settings.profile.email,
        { method: 'CANCEL', status: 'CANCELLED', sequence: 2 },
      );
      const mail = buildBookingEmail({
        kind: 'booking_cancel',
        booking: existing,
        hostName: settingsPayload.settings.profile.name,
        orgName: tenant.name,
        brandColor: tenant.brandColor,
        icsContent: cancelIcs,
      });
      void dispatchEmail(auth.tenantId, existing.email, mail);
      store.addNotification({
        tenantId: auth.tenantId,
        category: 'booking',
        title: `Booking cancelled: ${existing.eventTitle}`,
        message: `${existing.name}'s booking on ${existing.date} at ${existing.time} was cancelled.`,
      });
      store.recordAudit({
        tenantId: auth.tenantId,
        actorUserId: auth.user.id,
        actorEmail: auth.user.email,
        actorRole: auth.role,
        action: 'booking.cancelled',
        targetType: 'booking',
        targetId: id,
        summary: `Cancelled "${existing.eventTitle}" for ${existing.name}`,
      });
    }
    res.json({ deleted: true, id });
  });

  // Share a specific scheduled booking's join link via email
  app.post('/api/bookings/:id/share', requireAuth('bookings:read_own'), async (req: AuthedRequest, res: Response) => {
    if (!store.getPlatformConfig().features.guestInvites) {
      res.status(403).json({ error: 'Guest email invitations are currently disabled by Platform Admin.' });
      return;
    }
    const auth = req.auth!;
    const id = sanitizeString(req.params.id, 100);
    const existing = store.getBooking(auth.tenantId, id);
    if (!existing) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawRecipients = Array.isArray(body.recipients) ? body.recipients : [];
    const recipients = Array.from(
      new Set(
        rawRecipients
          .map((e) => sanitizeString(e, 254).toLowerCase())
          .filter((e) => isValidEmail(e)),
      ),
    ).slice(0, 10);

    if (recipients.length === 0) {
      res.status(400).json({ error: 'Add at least one valid guest email address' });
      return;
    }
    if (!store.canSendInviteEmails(auth.user.id, recipients.length)) {
      res.status(429).json({ error: 'Too many invite emails sent recently. Please wait 15 minutes.' });
      return;
    }

    const note = sanitizeString(body.note, 500);
    const addAsGuests = Boolean(body.addAsGuests);
    const tenant = store.getTenantById(auth.tenantId) ?? store.getDefaultTenant();
    const settingsPayload = store.getSettingsPayload(auth.tenantId);

    const mail = buildBookingShareEmail({
      orgName: tenant.name,
      hostName: auth.user.name || settingsPayload.settings.profile.name,
      booking: existing,
      note: note || undefined,
      brandColor: tenant.brandColor,
    });

    let lastMode = 'preview';
    for (const recipient of recipients) {
      const result = await dispatchEmail(auth.tenantId, recipient, mail);
      lastMode = result.deliveryMode;
    }

    let updatedBooking: Booking | undefined;
    if (addAsGuests && hasPermission(auth.role, 'bookings:write_own')) {
      const mergedGuests = Array.from(new Set([...existing.guests, ...recipients])).slice(0, 20);
      updatedBooking = { ...existing, guests: mergedGuests, updatedAt: new Date().toISOString() };
      store.upsertBooking(auth.tenantId, updatedBooking);
    }

    store.addNotification({
      tenantId: auth.tenantId,
      category: 'email',
      title: `Join link shared: ${existing.eventTitle}`,
      message: `Sent meeting join details to ${recipients.join(', ')} (${lastMode}).`,
    });
    store.recordAudit({
      tenantId: auth.tenantId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'booking.shared',
      targetType: 'booking',
      targetId: existing.id,
      summary: `Shared join link for "${existing.eventTitle}" with ${recipients.length} recipient(s)`,
    });

    res.json({ sent: recipients.length, deliveryMode: lastMode, ...(updatedBooking ? { booking: updatedBooking } : {}) });
  });

  // Invite external guests via email to schedule a meeting
  app.post('/api/invites/schedule', requireAuth(), async (req: AuthedRequest, res: Response) => {
    if (!store.getPlatformConfig().features.guestInvites) {
      res.status(403).json({ error: 'Guest email invitations are currently disabled by Platform Admin.' });
      return;
    }
    const auth = req.auth!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawRecipients = Array.isArray(body.recipients) ? body.recipients : [];
    const recipients = Array.from(
      new Set(
        rawRecipients
          .map((e) => sanitizeString(e, 254).toLowerCase())
          .filter((e) => isValidEmail(e)),
      ),
    ).slice(0, 10);

    if (recipients.length === 0) {
      res.status(400).json({ error: 'Add at least one valid email address' });
      return;
    }
    if (!store.canSendInviteEmails(auth.user.id, recipients.length)) {
      res.status(429).json({ error: 'Too many invite emails sent recently. Please wait 15 minutes.' });
      return;
    }

    const tenant = store.getTenantById(auth.tenantId) ?? store.getDefaultTenant();
    const settingsPayload = store.getSettingsPayload(auth.tenantId);
    const eventTypes = store.listEventTypes(auth.tenantId);
    const eventId = sanitizeString(body.eventId, 100);
    const event = eventId ? eventTypes.find((ev) => ev.id === eventId) : undefined;
    const recipientName = sanitizeString(body.recipientName, 100);
    const message = sanitizeString(body.message, 800);

    const handle = settingsPayload.settings.profile.handle || tenant.slug;
    const defaultBookingUrl = event
      ? `${getOrigin(req)}/book?host=${encodeURIComponent(handle)}&event=${encodeURIComponent(event.slug)}`
      : `${getOrigin(req)}/book?host=${encodeURIComponent(handle)}`;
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
      hostName: auth.user.name || settingsPayload.settings.profile.name,
      recipientName: recipientName || undefined,
      eventTitle: event?.title,
      duration: event?.duration,
      platformsLabel,
      bookingUrl,
      message: message || undefined,
      brandColor: tenant.brandColor,
    });

    let lastMode = 'preview';
    for (const recipient of recipients) {
      const result = await dispatchEmail(auth.tenantId, recipient, mail);
      lastMode = result.deliveryMode;
    }

    store.addNotification({
      tenantId: auth.tenantId,
      category: 'email',
      title: 'Scheduling invite sent',
      message: `Invited ${recipients.join(', ')} to schedule${event ? ` "${event.title}"` : ''} (${lastMode}).`,
    });
    store.recordAudit({
      tenantId: auth.tenantId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'invite.schedule_sent',
      targetType: 'email',
      summary: `Sent scheduling invite to ${recipients.length} recipient(s)${event ? ` for "${event.title}"` : ''}`,
    });

    res.status(201).json({
      sent: recipients.length,
      deliveryMode: lastMode,
      recipients,
      bookingUrl,
    });
  });

  // ---------------------------------------------------------------------------
  // Settings (RBAC-protected writes)
  // ---------------------------------------------------------------------------
  app.get('/api/settings', requireAuth('settings:read'), (req: AuthedRequest, res: Response) => {
    res.json({ settingsPayload: store.getSettingsPayload(req.auth!.tenantId) });
  });

  app.put('/api/settings', requireAuth('settings:manage'), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const current = store.getSettingsPayload(auth.tenantId);
    const incomingSettings =
      body.settings && typeof body.settings === 'object'
        ? { ...current.settings, ...(body.settings as StoredSettingsPayload['settings']) }
        : current.settings;

    if (incomingSettings.profile) {
      const cleanAvatar = sanitizeAvatarUrl(incomingSettings.profile.avatarUrl);
      incomingSettings.profile = {
        ...incomingSettings.profile,
        avatarUrl: cleanAvatar || undefined,
      };
    }

    const next: StoredSettingsPayload = {
      settings: incomingSettings,
      hours: Array.isArray(body.hours)
        ? (body.hours as StoredSettingsPayload['hours'])
        : current.hours,
      blocked: Array.isArray(body.blocked)
        ? body.blocked.filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d))
        : current.blocked,
      timezone: sanitizeString(body.timezone, 80) || current.timezone,
    };
    const saved = store.saveSettingsPayload(auth.tenantId, next);
    store.recordAudit({
      tenantId: auth.tenantId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'settings.updated',
      targetType: 'settings',
      summary: `Updated workspace scheduling settings & availability`,
    });
    res.json({ settingsPayload: saved });
  });

  // ---------------------------------------------------------------------------
  // Admin: Team, RBAC, Multi-Tenant Workspaces, Notifications, SMTP, Audit
  // ---------------------------------------------------------------------------
  app.get('/api/admin/team', requireAuth('members:read'), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    res.json({
      members: store.listTeamMembers(auth.tenantId),
      invites: store.listInvites(auth.tenantId),
    });
  });

  app.post('/api/admin/invites', requireAuth('members:invite'), async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const email = sanitizeString(body.email, 254).toLowerCase();
    const role = (typeof body.role === 'string' && ALL_ROLES.includes(body.role as Role)
      ? body.role
      : 'host') as Role;

    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Enter a valid email address' });
      return;
    }
    if (!canAssignRole(auth.role, role)) {
      res.status(403).json({ error: `Your role cannot invite users with role "${role}".` });
      return;
    }

    const token = generateRandomToken(24);
    const invite = store.createInvite({
      tenantId: auth.tenantId,
      email,
      role,
      invitedBy: auth.user.email,
      token,
    });
    const tenant = store.getTenantById(auth.tenantId) ?? store.getDefaultTenant();
    const inviteUrl = `${getOrigin(req)}/?invite=${encodeURIComponent(token)}`;
    const mail = buildInviteEmail({
      orgName: tenant.name,
      roleLabel: ROLE_META[role].label,
      invitedBy: auth.user.name,
      inviteUrl,
      brandColor: tenant.brandColor,
    });
    const delivery = await dispatchEmail(auth.tenantId, email, mail);

    store.recordAudit({
      tenantId: auth.tenantId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'member.invited',
      targetType: 'invite',
      targetId: invite.id,
      summary: `Invited ${email} as ${ROLE_META[role].label}`,
    });
    store.addNotification({
      tenantId: auth.tenantId,
      category: 'team',
      title: 'Team invitation sent',
      message: `${email} invited as ${ROLE_META[role].label} (${delivery.deliveryMode}).`,
    });

    res.status(201).json({
      invite: { ...invite, token: undefined },
      inviteUrl,
      deliveryMode: delivery.deliveryMode,
    });
  });

  app.delete('/api/admin/invites/:id', requireAuth('members:invite'), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const id = sanitizeString(req.params.id, 100);
    store.revokeInvite(id, auth.tenantId);
    res.json({ deleted: true, id });
  });

  app.patch('/api/admin/members/:membershipId', requireAuth('members:manage_roles'), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const membershipId = sanitizeString(req.params.membershipId, 100);
    const role = (req.body ?? {}).role as Role;
    if (!ALL_ROLES.includes(role)) {
      res.status(400).json({ error: 'Invalid role' });
      return;
    }
    if (!canAssignRole(auth.role, role)) {
      res.status(403).json({ error: `Your role cannot assign "${role}".` });
      return;
    }
    const updated = store.updateMembershipRole(membershipId, auth.tenantId, role);
    if (!updated) {
      res.status(404).json({ error: 'Member not found' });
      return;
    }
    store.recordAudit({
      tenantId: auth.tenantId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'member.role_changed',
      targetType: 'member',
      targetId: updated.userId,
      summary: `Updated member role to ${ROLE_META[role].label}`,
    });
    const targetUser = store.getUserById(updated.userId);
    const roleTenant = store.getTenantById(auth.tenantId) ?? store.getDefaultTenant();
    if (targetUser) {
      void dispatchEmail(
        auth.tenantId,
        targetUser.email,
        buildSecurityAlertEmail({
          orgName: roleTenant.name,
          eventTitle: `Your role was updated to ${ROLE_META[role].label}`,
          summary: `${auth.user.name} (${auth.user.email}) changed your workspace role in ${roleTenant.name} to ${ROLE_META[role].label}.`,
          actorEmail: auth.user.email,
          severity: role === 'super_admin' || role === 'org_admin' ? 'warning' : 'info',
          actionUrl: `${getOrigin(req)}/dashboard`,
          actionLabel: 'Open Workspace',
          brandColor: roleTenant.brandColor,
        }),
      );
    }
    res.json({ membership: updated });
  });

  app.delete('/api/admin/members/:membershipId', requireAuth('members:remove'), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const membershipId = sanitizeString(req.params.membershipId, 100);
    const selfMembership = store.getMembership(auth.user.id, auth.tenantId);
    if (selfMembership?.id === membershipId) {
      res.status(400).json({ error: 'You cannot remove your own membership.' });
      return;
    }
    const removed = store.removeMembership(membershipId, auth.tenantId);
    if (!removed) {
      res.status(404).json({ error: 'Member not found' });
      return;
    }
    store.recordAudit({
      tenantId: auth.tenantId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'member.removed',
      targetType: 'member',
      targetId: membershipId,
      summary: `Removed team member ${membershipId}`,
    });
    res.json({ deleted: true, id: membershipId });
  });

  // Multi-Tenant Workspaces
  app.get('/api/admin/tenants', requireAuth('tenants:read'), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const tenants = auth.role === 'super_admin'
      ? store.listAllTenants()
      : store.listMembershipsForUser(auth.user.id).map((m) => m.tenant);
    res.json({ tenants });
  });

  app.post('/api/admin/tenants', requireAuth('tenants:create'), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = sanitizeString(body.name, 120);
    if (!name) {
      res.status(400).json({ error: 'Workspace name is required' });
      return;
    }
    const planRaw = sanitizeString(body.plan, 20);
    const plan = planRaw === 'starter' || planRaw === 'enterprise' ? planRaw : 'business';
    const created = store.createTenant({
      name,
      slug: sanitizeString(body.slug, 60) || undefined,
      domain: sanitizeString(body.domain, 120) || undefined,
      plan,
      mfaRequired: Boolean(body.mfaRequired),
      ssoEnforced: Boolean(body.ssoEnforced),
    });
    store.addMembership(auth.user.id, created.id, auth.role === 'super_admin' ? 'super_admin' : 'org_admin');
    store.recordAudit({
      tenantId: created.id,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'tenant.created',
      targetType: 'tenant',
      targetId: created.id,
      summary: `Created workspace "${created.name}" (${created.plan})`,
    });
    res.status(201).json({ tenant: created });
  });

  app.patch('/api/admin/tenants/current', requireAuth('tenants:manage'), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: Record<string, unknown> = {};
    if (typeof body.name === 'string' && body.name.trim()) patch.name = sanitizeString(body.name, 120);
    if (typeof body.domain === 'string') patch.domain = sanitizeString(body.domain, 120) || undefined;
    if (typeof body.mfaRequired === 'boolean') patch.mfaRequired = body.mfaRequired;
    if (typeof body.ssoEnforced === 'boolean') patch.ssoEnforced = body.ssoEnforced;
    if (typeof body.brandColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(body.brandColor)) {
      patch.brandColor = body.brandColor;
    }
    const updated = store.updateTenant(auth.tenantId, patch);
    store.recordAudit({
      tenantId: auth.tenantId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'tenant.updated',
      targetType: 'tenant',
      targetId: auth.tenantId,
      summary: `Updated workspace policies (${Object.keys(patch).join(', ')})`,
    });
    res.json({ tenant: updated });
  });

  // Notifications
  app.get('/api/admin/notifications', requireAuth('notifications:read'), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    res.json({
      notifications: store.listNotifications(auth.tenantId),
      unreadCount: store.getUnreadCount(auth.tenantId),
    });
  });

  app.patch('/api/admin/notifications/:id/read', requireAuth('notifications:read'), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    store.markNotificationRead(auth.tenantId, sanitizeString(req.params.id, 100));
    res.json({ unreadCount: store.getUnreadCount(auth.tenantId) });
  });

  app.post('/api/admin/notifications/read-all', requireAuth('notifications:read'), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const updated = store.markAllNotificationsRead(auth.tenantId);
    res.json({ updated, unreadCount: 0 });
  });

  // AWS SES SMTP Outbox & Test Email
  app.get('/api/admin/email-outbox', requireAuth('smtp:manage'), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    res.json({
      smtpStatus: getSmtpStatus(process.env),
      outbox: store.listEmailOutbox(auth.tenantId),
    });
  });

  app.get('/api/admin/email-templates', requireAuth('smtp:manage'), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const tenant = store.getTenantById(auth.tenantId) ?? store.getDefaultTenant();
    const settingsPayload = store.getSettingsPayload(auth.tenantId);
    const templates = buildEmailTemplatePreviews({
      orgName: tenant.name,
      brandColor: tenant.brandColor,
      origin: getOrigin(req),
      hostName: settingsPayload.settings.profile.name || auth.user.name,
      hostEmail: settingsPayload.settings.profile.email || auth.user.email,
      smtp: getSmtpStatus(process.env),
    });
    res.json({ templates });
  });

  app.post('/api/admin/email/test', requireAuth('notifications:send_test'), async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const to = sanitizeString((req.body ?? {}).to, 254).toLowerCase() || auth.user.email;
    if (!isValidEmail(to)) {
      res.status(400).json({ error: 'Enter a valid recipient email address' });
      return;
    }
    const tenant = store.getTenantById(auth.tenantId) ?? store.getDefaultTenant();
    const smtp = getSmtpStatus(process.env);
    const mail = buildTestEmail(tenant.name, to, smtp.host, {
      port: smtp.port,
      region: smtp.region,
      secure: smtp.secure,
      brandColor: tenant.brandColor,
    });
    const result = await dispatchEmail(auth.tenantId, to, mail);
    store.recordAudit({
      tenantId: auth.tenantId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'email.test_sent',
      targetType: 'email',
      summary: `Sent test email to ${to} (${result.status})`,
    });
    res.json({ ...result, smtpStatus: smtp });
  });

  // Audit Logs
  app.get('/api/admin/audit-logs', requireAuth('audit:read'), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    res.json({ logs: store.listAuditLogs(auth.tenantId) });
  });

  // Super Admin — Platform-Wide Control Plane
  app.get('/api/platform/overview', requireSuperAdmin(), (_req: AuthedRequest, res: Response) => {
    const mem = process.memoryUsage();
    const overview = buildPlatformOverview(store, process.env, SERVER_STARTED_AT, {
      heapUsedMb: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
      rssMb: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
    });
    res.json(overview);
  });

  app.get('/api/platform/activity', requireSuperAdmin(), (_req: AuthedRequest, res: Response) => {
    res.json({ activity: store.listAllPlatformAudit(80) });
  });

  app.patch('/api/platform/users/:userId', requireSuperAdmin(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const userId = sanitizeString(req.params.userId, 100);
    const target = store.getUserById(userId);
    if (!target) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: Partial<StoredUser> = {};
    let securityEvent: { title: string; summary: string; severity: 'info' | 'warning' | 'critical' } | null = null;

    if (body.status === 'active' || body.status === 'suspended') {
      if (target.id === auth.user.id && body.status === 'suspended') {
        res.status(400).json({ error: 'You cannot suspend your own Super Admin account.' });
        return;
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
          summary: `${auth.user.name} (${auth.user.email}) ${body.mfaEnabled ? 'enabled' : 'disabled'} Email OTP multi-factor authentication on your account.`,
          severity: body.mfaEnabled ? 'info' : 'warning',
        };
      }
    }
    if (typeof body.emailVerified === 'boolean' && body.emailVerified !== target.emailVerified) {
      patch.emailVerified = body.emailVerified;
    }

    if (Object.keys(patch).length === 0) {
      res.json({ user: toSafeUser(target) });
      return;
    }

    const updated = store.updateUser(target.id, patch) ?? target;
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
      void dispatchEmail(
        auth.tenantId,
        target.email,
        buildSecurityAlertEmail({
          orgName: originTenant.name,
          eventTitle: securityEvent.title,
          summary: securityEvent.summary,
          actorEmail: auth.user.email,
          severity: securityEvent.severity,
          actionUrl: `${getOrigin(req)}/login`,
          actionLabel: 'Open MEETLE',
          brandColor: originTenant.brandColor,
        }),
      );
    }

    res.json({ user: toSafeUser(updated) });
  });

  app.patch('/api/platform/users/:userId/role', requireSuperAdmin(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const userId = sanitizeString(req.params.userId, 100);
    const target = store.getUserById(userId);
    if (!target) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const tenantId = sanitizeString(body.tenantId, 100);
    const roleRaw = sanitizeString(body.role, 32) as Role;
    if (!tenantId || !store.getTenantById(tenantId)) {
      res.status(404).json({ error: 'Target workspace not found' });
      return;
    }
    if (!ALL_ROLES.includes(roleRaw)) {
      res.status(400).json({ error: 'Invalid role selected' });
      return;
    }
    if (target.id === auth.user.id && tenantId === auth.tenantId && roleRaw !== 'super_admin') {
      res.status(400).json({ error: 'You cannot demote your own Super Admin role.' });
      return;
    }

    const existingMembership = store.getMembership(target.id, tenantId);
    const membership = existingMembership
      ? store.updateMembershipRole(existingMembership.id, tenantId, roleRaw)
      : store.addMembership(target.id, tenantId, roleRaw);

    const targetTenant = store.getTenantById(tenantId) ?? store.getDefaultTenant();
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

    void dispatchEmail(
      tenantId,
      target.email,
      buildSecurityAlertEmail({
        orgName: targetTenant.name,
        eventTitle: `Role updated to ${ROLE_META[roleRaw].label}`,
        summary: `${auth.user.name} (${auth.user.email}) updated your role in ${targetTenant.name} to ${ROLE_META[roleRaw].label}.`,
        actorEmail: auth.user.email,
        severity: roleRaw === 'super_admin' || roleRaw === 'org_admin' ? 'warning' : 'info',
        actionUrl: `${getOrigin(req)}/dashboard`,
        actionLabel: 'Open Workspace',
        brandColor: targetTenant.brandColor,
      }),
    );

    res.json({ membership });
  });

  app.patch('/api/platform/tenants/:tenantId', requireSuperAdmin(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const tenantId = sanitizeString(req.params.tenantId, 100);
    const existing = store.getTenantById(tenantId);
    if (!existing) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: Record<string, unknown> = {};
    if (typeof body.name === 'string' && body.name.trim()) patch.name = sanitizeString(body.name, 120);
    if (body.plan === 'starter' || body.plan === 'business' || body.plan === 'enterprise') {
      patch.plan = body.plan;
    }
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
    res.json({ tenant: updated });
  });

  app.get('/api/platform/config', requireSuperAdmin(), (req: AuthedRequest, res: Response) => {
    const config = store.getPlatformConfig();
    const bindings = buildPlatformBindings(process.env, config, getOrigin(req));
    res.json({ config, bindings });
  });

  app.put('/api/platform/config', requireSuperAdmin(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch = sanitizePlatformConfigPatch(body);
    const config = store.updatePlatformConfig(patch);
    const bindings = buildPlatformBindings(process.env, config, getOrigin(req));
    store.recordAudit({
      tenantId: auth.tenantId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.role,
      action: 'platform.config_updated',
      targetType: 'settings',
      summary: `Updated global platform configuration (${Object.keys(patch).join(', ') || 'policy refresh'})`,
    });
    res.json({ config, bindings });
  });

  app.post('/api/platform/bindings/test', requireSuperAdmin(), async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const bindingId = sanitizeString(body.bindingId, 60);
    const config = store.getPlatformConfig();
    const bindings = buildPlatformBindings(process.env, config, getOrigin(req));
    const target = bindings.find((b) => b.id === bindingId);
    if (!target) {
      res.status(404).json({ error: 'Unknown platform binding' });
      return;
    }

    const started = Date.now();
    if (bindingId === 'aws_ses_smtp' && target.enabled && target.configured) {
      const tenant = store.getTenantById(auth.tenantId) ?? store.getDefaultTenant();
      const smtp = getSmtpStatus(process.env);
      const testMail = buildTestEmail(tenant.name, auth.user.email, smtp.host, {
        port: smtp.port,
        region: smtp.region,
        secure: smtp.secure,
        brandColor: tenant.brandColor,
      });
      const result = await dispatchEmail(auth.tenantId, auth.user.email, testMail);
      res.json({
        bindingId,
        ok: result.delivered,
        status: result.delivered ? 'live' : 'failed',
        latencyMs: Date.now() - started,
        message: result.delivered
          ? `Test email delivered to ${auth.user.email} via AWS SES SMTP.`
          : result.errorMessage || 'SMTP delivery failed — check credentials and sender verification.',
      });
      return;
    }

    const missingKeys = target.envKeys.filter((k) => !k.present).map((k) => k.key);
    res.json({
      bindingId,
      ok: target.enabled && target.configured,
      status: target.status,
      latencyMs: Math.max(1, Date.now() - started),
      message: !target.enabled
        ? `${target.name} is currently disabled by platform policy.`
        : target.configured
          ? `${target.name} binding verified — all required keys are present.`
          : `Missing environment key(s): ${missingKeys.join(', ')}.`,
    });
  });

  app.post('/api/platform/tenants', requireSuperAdmin(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = sanitizeString(body.name, 120);
    if (!name) {
      res.status(400).json({ error: 'Workspace name is required' });
      return;
    }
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
      brandColor: typeof body.brandColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(body.brandColor)
        ? body.brandColor
        : '#0c7a5c',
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
    res.status(201).json({ tenant: created });
  });

  app.delete('/api/platform/users/:userId', requireSuperAdmin(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const userId = sanitizeString(req.params.userId, 100);
    if (userId === auth.user.id) {
      res.status(400).json({ error: 'You cannot delete your own Super Admin account.' });
      return;
    }
    const target = store.getUserById(userId);
    if (!target) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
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
    res.json({ deleted: true, id: userId });
  });

  // ---- Project Management (Kanban Boards & Cards) ----
  const validProjectPriorities = new Set(['low', 'medium', 'high', 'urgent']);
  const normalizePriority = (val: unknown): 'low' | 'medium' | 'high' | 'urgent' => {
    const s = String(val || '').toLowerCase();
    return validProjectPriorities.has(s) ? (s as 'low' | 'medium' | 'high' | 'urgent') : 'medium';
  };
  const canEditProjects = (role: Role) => role !== 'viewer';

  app.get('/api/projects', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const boards = store.listProjectBoards(auth.tenantId);
    const cards = store.listProjectCards(auth.tenantId);
    const members = store.listTeamMembers(auth.tenantId).map((m) => ({
      id: m.userId,
      name: m.name,
      email: m.email,
      initials: m.initials,
      role: m.role,
    }));
    res.json({ boards, cards, members });
  });

  app.post('/api/projects/boards', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot create project boards.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = sanitizeString(body.name, 100);
    if (!name) {
      res.status(400).json({ error: 'Board name is required.' });
      return;
    }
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
    res.status(201).json({ board });
  });

  app.patch('/api/projects/boards/:boardId', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot modify project boards.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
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
    const updated = store.updateProjectBoard(auth.tenantId, String(req.params.boardId), {
      name: body.name !== undefined ? sanitizeString(body.name, 100) : undefined,
      description: body.description !== undefined ? sanitizeString(body.description, 320) : undefined,
      accentColor: body.accentColor !== undefined ? sanitizeHexColor(body.accentColor) : undefined,
      columns,
    });
    if (!updated) {
      res.status(404).json({ error: 'Board not found.' });
      return;
    }
    res.json({ board: updated });
  });

  app.delete('/api/projects/boards/:boardId', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot delete project boards.' });
      return;
    }
    const ok = store.deleteProjectBoard(auth.tenantId, String(req.params.boardId));
    if (!ok) {
      res.status(404).json({ error: 'Board not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  app.post('/api/projects/cards', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot create cards.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = sanitizeString(body.title, 180);
    const boardId = sanitizeString(body.boardId, 100);
    const columnId = sanitizeString(body.columnId, 100);
    if (!title || !boardId || !columnId) {
      res.status(400).json({ error: 'Title, board, and column are required.' });
      return;
    }
    const checklist = Array.isArray(body.checklist)
      ? body.checklist
          .map((item) => {
            const obj = (item ?? {}) as Record<string, unknown>;
            const text = sanitizeString(obj.text, 200);
            return text ? { id: sanitizeString(obj.id, 80) || undefined, text, done: Boolean(obj.done) } : null;
          })
          .filter((x): x is { id: string | undefined; text: string; done: boolean } => Boolean(x))
          .slice(0, 40)
      : undefined;
    const dueDateRaw = sanitizeString(body.dueDate, 12);
    const rawLabelColors = body.labelColors && typeof body.labelColors === 'object' ? (body.labelColors as Record<string, unknown>) : undefined;
    const labelColors: Record<string, string> | undefined = rawLabelColors
      ? Object.fromEntries(
          Object.entries(rawLabelColors)
            .slice(0, 16)
            .map(([k, v]) => [sanitizeString(k, 28), sanitizeHexColor(v)])
            .filter((entry): entry is [string, string] => Boolean(entry[0] && entry[1])),
        )
      : undefined;
    const card = store.createProjectCard(auth.tenantId, {
      boardId,
      columnId,
      title,
      description: sanitizeString(body.description, 2000),
      priority: normalizePriority(body.priority),
      color: sanitizeHexColor(body.color),
      labels: Array.isArray(body.labels)
        ? body.labels.map((l) => sanitizeString(l, 28)).filter(Boolean).slice(0, 8)
        : undefined,
      labelColors,
      assigneeId: sanitizeString(body.assigneeId, 100) || undefined,
      assigneeName: sanitizeString(body.assigneeName, 100) || undefined,
      dueDate: /^\d{4}-\d{2}-\d{2}$/.test(dueDateRaw) ? dueDateRaw : undefined,
      linkedBookingId: sanitizeString(body.linkedBookingId, 100) || undefined,
      linkedLeadId: sanitizeString(body.linkedLeadId, 100) || undefined,
      checklist,
    });
    if (!card) {
      res.status(404).json({ error: 'Board not found.' });
      return;
    }
    res.status(201).json({ card });
  });

  app.post('/api/projects/cards/move', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot move cards.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const cardId = sanitizeString(body.cardId, 100);
    const toColumnId = sanitizeString(body.toColumnId, 100);
    const toIndex = body.toIndex !== undefined ? Number(body.toIndex) : undefined;
    if (!cardId || !toColumnId) {
      res.status(400).json({ error: 'Card and target column are required.' });
      return;
    }
    const cards = store.moveProjectCard(auth.tenantId, {
      cardId,
      toColumnId,
      toIndex: Number.isFinite(toIndex) ? toIndex : undefined,
    });
    if (!cards) {
      res.status(404).json({ error: 'Card or column not found.' });
      return;
    }
    res.json({ cards });
  });

  app.patch('/api/projects/cards/:cardId', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot update cards.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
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
    const rawLabelColors = body.labelColors && typeof body.labelColors === 'object' ? (body.labelColors as Record<string, unknown>) : undefined;
    const labelColors: Record<string, string> | undefined = rawLabelColors
      ? Object.fromEntries(
          Object.entries(rawLabelColors)
            .slice(0, 16)
            .map(([k, v]) => [sanitizeString(k, 28), sanitizeHexColor(v)])
            .filter((entry): entry is [string, string] => Boolean(entry[0] && entry[1])),
        )
      : undefined;
    const updated = store.updateProjectCard(auth.tenantId, String(req.params.cardId), {
      columnId: body.columnId !== undefined ? sanitizeString(body.columnId, 100) : undefined,
      title: body.title !== undefined ? sanitizeString(body.title, 180) : undefined,
      description: body.description !== undefined ? sanitizeString(body.description, 2000) : undefined,
      priority: body.priority !== undefined ? normalizePriority(body.priority) : undefined,
      color: body.color !== undefined ? sanitizeHexColor(body.color) : undefined,
      labels: Array.isArray(body.labels)
        ? body.labels.map((l) => sanitizeString(l, 28)).filter(Boolean).slice(0, 8)
        : undefined,
      labelColors,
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
    if (!updated) {
      res.status(404).json({ error: 'Card not found.' });
      return;
    }
    res.json({ card: updated });
  });

  // ---- Leads CRM Pipeline Routes ----
  const validLeadStages = new Set<LeadStage>(['new', 'contacted', 'qualified', 'proposal', 'won', 'lost']);
  const validLeadSources = new Set<LeadSource>(['booking', 'website', 'referral', 'outbound', 'social', 'event', 'other']);
  const validLeadActivityTypes = new Set<LeadActivity['type']>(['note', 'call', 'email', 'meeting', 'stage_change']);

  app.get('/api/leads', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const leads = store.listLeads(auth.tenantId);
    const stageColors = store.getLeadStageColors(auth.tenantId);
    const members = store.listTeamMembers(auth.tenantId).map((m) => ({
      id: m.userId,
      name: m.name,
      email: m.email,
      initials: m.initials,
      role: m.role,
    }));
    res.json({ leads, members, stageColors });
  });

  app.patch('/api/leads/stage-colors', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot modify stage colors.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: Partial<Record<LeadStage, string>> = {};
    for (const stage of validLeadStages) {
      const safe = sanitizeHexColor(body[stage]);
      if (safe) patch[stage] = safe;
    }
    const stageColors = store.updateLeadStageColors(auth.tenantId, patch);
    res.json({ stageColors });
  });

  app.post('/api/leads', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot create leads.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = sanitizeString(body.name, 120);
    const email = sanitizeString(body.email, 160).toLowerCase();
    if (!name || !isValidEmail(email)) {
      res.status(400).json({ error: 'Valid name and email are required.' });
      return;
    }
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
    res.status(201).json({ lead });
  });

  app.post('/api/leads/import-from-bookings', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot import leads.' });
      return;
    }
    const result = store.importLeadsFromBookings(auth.tenantId, auth.user.name);
    res.json(result);
  });

  app.patch('/api/leads/:leadId', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot update leads.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const stageRaw = body.stage !== undefined ? (String(body.stage) as LeadStage) : undefined;
    const sourceRaw = body.source !== undefined ? (String(body.source) as LeadSource) : undefined;
    const followUpRaw = body.nextFollowUp !== undefined ? sanitizeString(body.nextFollowUp, 12) : undefined;
    const updated = store.updateLead(
      auth.tenantId,
      String(req.params.leadId),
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
    if (!updated) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    res.json({ lead: updated });
  });

  app.post('/api/leads/:leadId/activities', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot log lead activity.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const text = sanitizeString(body.text, 1000);
    if (!text) {
      res.status(400).json({ error: 'Activity note is required.' });
      return;
    }
    const typeRaw = String(body.type || 'note') as LeadActivity['type'];
    const updated = store.addLeadActivity(auth.tenantId, String(req.params.leadId), {
      type: validLeadActivityTypes.has(typeRaw) ? typeRaw : 'note',
      text,
      authorName: auth.user.name,
    });
    if (!updated) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    res.status(201).json({ lead: updated });
  });

  app.delete('/api/leads/:leadId', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot delete leads.' });
      return;
    }
    const ok = store.deleteLead(auth.tenantId, String(req.params.leadId));
    if (!ok) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  // ---- AI Assistant (server-side Gemini Interactions API) ----
  app.get('/api/ai/status', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const status = getAssistantStatus();
    const mcpCfg = store.getMcpConfig(auth.tenantId);
    res.json({
      configured: status.configured,
      model: status.model,
      mcpEnabled: mcpCfg.enabled,
      enabledToolCount: mcpCfg.tools.filter((t) => t.enabled).length,
    });
  });

  app.post('/api/ai/chat', requireAuth(), async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const prompt = sanitizeString(body.prompt, 4000);
    if (!prompt) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }
    const history = Array.isArray(body.history)
      ? body.history
          .map((item) => {
            const obj = (item ?? {}) as Record<string, unknown>;
            const role = obj.role === 'assistant' ? 'assistant' : 'user';
            const text = sanitizeString(obj.text, 4000);
            return text ? { role: role as 'user' | 'assistant', text } : null;
          })
          .filter((x): x is { role: 'user' | 'assistant'; text: string } => Boolean(x))
      : [];
    const requestedTools = Array.isArray(body.enabledTools)
      ? body.enabledTools.map((t) => String(t) as McpToolId)
      : undefined;

    try {
      const { contextText, toolsUsed } = await buildWorkspaceAiContext(
        store,
        auth.tenantId,
        requestedTools,
      );
      const tenant = store.getTenantById(auth.tenantId);
      const result = await runWorkspaceAssistant({
        prompt,
        history,
        workspaceContext: contextText,
        workspaceName: tenant?.name || 'MEETLE Workspace',
        userName: auth.user.name,
      });
      res.json({ ...result, toolsUsed });
    } catch (err) {
      const e = err as Error & { status?: number };
      const status = typeof e.status === 'number' ? e.status : 502;
      res.status(status).json({ error: e.message || 'Unable to reach AI assistant.' });
    }
  });

  // ---- MCP (Model Context Protocol) JSON-RPC 2.0 Server & Management ----
  app.post('/api/mcp', async (req: AuthedRequest, res: Response) => {
    const bearer = extractBearerToken(req.headers.authorization);
    let tenantId: string | null = null;
    let scopes: Array<'read' | 'write'> = ['read'];

    if (bearer && bearer.startsWith('mtl_mcp_')) {
      const hash = await sha256Hex(bearer);
      const hit = store.findMcpTokenByHash(hash);
      if (!hit) {
        res.status(401).json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Invalid or revoked MCP token.' } });
        return;
      }
      tenantId = hit.tenantId;
      scopes = hit.token.scopes;
    } else {
      const auth = await resolveOptionalAuth(req);
      if (!auth) {
        res.status(401).json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Bearer session or MCP token required.' } });
        return;
      }
      tenantId = auth.tenantId;
      scopes = auth.role === 'viewer' ? ['read'] : ['read', 'write'];
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const rpcResponse = await handleMcpJsonRpc(store, tenantId, body, {
      direction: 'inbound',
      scopes,
    });
    res.json(rpcResponse);
  });

  app.get('/api/mcp/config', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    res.json({
      config: store.getMcpConfig(auth.tenantId),
      tokens: store.listMcpTokens(auth.tenantId),
      externalServers: store.listMcpExternalServers(auth.tenantId),
      logs: store.listMcpLogs(auth.tenantId, 60),
    });
  });

  app.patch('/api/mcp/config', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot modify MCP configuration.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const toolToggles =
      body.toolToggles && typeof body.toolToggles === 'object'
        ? (body.toolToggles as Record<string, boolean>)
        : undefined;
    const config = store.updateMcpConfig(auth.tenantId, {
      enabled: body.enabled !== undefined ? Boolean(body.enabled) : undefined,
      allowWrites: body.allowWrites !== undefined ? Boolean(body.allowWrites) : undefined,
      rateLimitPerMin: body.rateLimitPerMin !== undefined ? Number(body.rateLimitPerMin) : undefined,
      toolToggles,
    });
    res.json({ config });
  });

  app.post('/api/mcp/tokens', requireAuth(), async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot generate MCP tokens.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = sanitizeString(body.name, 80);
    if (!name) {
      res.status(400).json({ error: 'Token name is required.' });
      return;
    }
    const rawScopes = Array.isArray(body.scopes) ? body.scopes : ['read'];
    const scopes: Array<'read' | 'write'> = [];
    if (rawScopes.includes('read')) scopes.push('read');
    if (rawScopes.includes('write')) scopes.push('write');
    const plaintext = generateMcpTokenPlaintext();
    const tokenHash = await sha256Hex(plaintext);
    const token = store.createMcpTokenRecord(auth.tenantId, {
      name,
      prefix: `${plaintext.slice(0, 14)}…`,
      tokenHash,
      scopes: scopes.length ? scopes : ['read'],
      createdByEmail: auth.user.email,
    });
    res.status(201).json({ token, plaintextToken: plaintext });
  });

  app.delete('/api/mcp/tokens/:tokenId', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot revoke MCP tokens.' });
      return;
    }
    const ok = store.revokeMcpToken(auth.tenantId, String(req.params.tokenId));
    if (!ok) {
      res.status(404).json({ error: 'MCP token not found.' });
      return;
    }
    res.json({ revoked: true });
  });

  app.post('/api/mcp/test', requireAuth(), async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const toolName = sanitizeString(body.toolName, 80);
    const args = (body.arguments && typeof body.arguments === 'object' ? body.arguments : {}) as Record<string, unknown>;
    if (!toolName) {
      const rpc = await handleMcpJsonRpc(
        store,
        auth.tenantId,
        { jsonrpc: '2.0', id: 'test-1', method: 'tools/list' },
        { direction: 'test', scopes: auth.role === 'viewer' ? ['read'] : ['read', 'write'] },
      );
      res.json({ ok: true, response: rpc });
      return;
    }
    const result = await executeMcpTool(store, auth.tenantId, toolName, args, {
      direction: 'test',
      scopes: auth.role === 'viewer' ? ['read'] : ['read', 'write'],
    });
    res.json(result);
  });

  app.post('/api/mcp/servers', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot add external MCP servers.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = sanitizeString(body.name, 80);
    const url = sanitizeString(body.url, 320);
    if (!name || !url || !isSafeExternalMcpUrl(url)) {
      res.status(400).json({ error: 'Provide a name and a valid public http(s) MCP server URL.' });
      return;
    }
    const transport = body.transport === 'sse' ? 'sse' : 'http';
    const server = store.addMcpExternalServer(auth.tenantId, {
      name,
      url,
      transport,
      description: sanitizeString(body.description, 240) || undefined,
    });
    res.status(201).json({ server });
  });

  app.patch('/api/mcp/servers/:serverId', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot modify external MCP servers.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const updated = store.updateMcpExternalServer(auth.tenantId, String(req.params.serverId), {
      enabled: body.enabled !== undefined ? Boolean(body.enabled) : undefined,
      name: body.name !== undefined ? sanitizeString(body.name, 80) : undefined,
      description: body.description !== undefined ? sanitizeString(body.description, 240) : undefined,
    });
    if (!updated) {
      res.status(404).json({ error: 'External MCP server not found.' });
      return;
    }
    res.json({ server: updated });
  });

  app.delete('/api/mcp/servers/:serverId', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot delete external MCP servers.' });
      return;
    }
    const ok = store.deleteMcpExternalServer(auth.tenantId, String(req.params.serverId));
    if (!ok) {
      res.status(404).json({ error: 'External MCP server not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  app.post('/api/projects/cards/:cardId/comments', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot comment on cards.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const text = sanitizeString(body.text, 1000);
    if (!text) {
      res.status(400).json({ error: 'Comment text is required.' });
      return;
    }
    const updated = store.addProjectCardComment(auth.tenantId, String(req.params.cardId), {
      authorId: auth.user.id,
      authorName: auth.user.name,
      authorEmail: auth.user.email,
      text,
    });
    if (!updated) {
      res.status(404).json({ error: 'Card not found.' });
      return;
    }
    res.status(201).json({ card: updated });
  });

  app.delete('/api/projects/cards/:cardId', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot delete cards.' });
      return;
    }
    const ok = store.deleteProjectCard(auth.tenantId, String(req.params.cardId));
    if (!ok) {
      res.status(404).json({ error: 'Card not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  // ---------------------------------------------------------------------------
  // Email Platform & Campaign Blasting (powered by AWS SES SMTP)
  // ---------------------------------------------------------------------------
  const EMAIL_FOLDERS: Set<EmailFolder> = new Set(['inbox', 'sent', 'outbox', 'scheduled', 'archived', 'trash']);
  const TEMPLATE_CATEGORIES: Set<EmailTemplateCategory> = new Set([
    'newsletter',
    'announcement',
    'outreach',
    'follow_up',
    'promotion',
    'transactional',
    'custom',
  ]);
  const AUDIENCE_TYPES: Set<CampaignAudienceType> = new Set([
    'manual',
    'leads_all',
    'leads_stage',
    'bookings',
  ]);
  const VALID_LEAD_STAGES_EMAIL: Set<LeadStage> = new Set([
    'new',
    'contacted',
    'qualified',
    'proposal',
    'won',
    'lost',
  ]);

  function normalizeFutureIso(raw: unknown): string | undefined {
    if (typeof raw !== 'string' || !raw.trim()) return undefined;
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return undefined;
    return d.toISOString();
  }

  function safeEqualsSecret(a: string, b: string): boolean {
    const ba = Buffer.from(a);
    const bb = Buffer.from(b);
    if (ba.length !== bb.length) return false;
    return timingSafeEqual(ba, bb);
  }

  async function executeSingleEmailSend(
    tenantId: string,
    messageId: string,
    overrides?: { cc?: string[]; bcc?: string[]; fromName?: string; replyTo?: string },
  ) {
    const msg = store.getEmailMessage(tenantId, messageId);
    if (!msg) return null;
    const emailSettings = store.getEmailSettings(tenantId);
    const tenant = store.getTenantById(tenantId);
    const smtp = getSmtpStatus(process.env);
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
      recipient: {
        email: primaryTo,
        workspace: tenant?.name || 'MEETLE',
      },
    });
    const finalText =
      msg.textBody.trim() ||
      htmlToPlainText(msg.htmlBody) +
        (emailSettings.defaultSignatureText ? `\n\n${emailSettings.defaultSignatureText}` : '');

    store.updateEmailMessage(tenantId, messageId, { status: 'sending', folder: 'outbox' });

    const rendered: RenderedEmail = {
      subject: msg.subject,
      text: finalText,
      html: finalHtml,
      category: 'invite',
      textPreview: finalText.slice(0, 140),
    };

    const result = await sendEmailViaAwsSmtp(process.env, primaryTo, rendered, {
      fromName: overrides?.fromName || msg.fromName || emailSettings.fromName,
      replyTo: overrides?.replyTo || msg.replyTo || emailSettings.replyTo,
      cc: overrides?.cc ?? msg.cc,
      bcc: overrides?.bcc ?? msg.bcc,
      configurationSet: emailSettings.sesConfigurationSet || undefined,
    });

    store.recordEmailOutbox({
      tenantId,
      to: [primaryTo, ...(msg.cc || [])].join(', '),
      subject: msg.subject,
      category: 'invite',
      deliveryMode: result.deliveryMode,
      status: result.status,
      errorMessage: result.errorMessage,
      textPreview: rendered.textPreview,
    });

    const nextFolder: EmailFolder = result.delivered ? 'sent' : 'outbox';
    const messageDeliveryMode: 'aws_ses_smtp' | 'preview' =
      result.deliveryMode === 'aws_ses_smtp' ? 'aws_ses_smtp' : 'preview';
    return store.updateEmailMessage(tenantId, messageId, {
      status: result.status,
      deliveryMode: messageDeliveryMode,
      folder: nextFolder,
      sentAt: result.delivered ? new Date().toISOString() : undefined,
      errorMessage: result.errorMessage || (smtp.configured ? undefined : 'AWS SES SMTP not configured — saved in Outbox preview.'),
    });
  }

  async function executeCampaignBlast(tenantId: string, campaignId: string): Promise<EmailCampaign | null> {
    const campaign = store.getEmailCampaign(tenantId, campaignId);
    if (!campaign) return null;
    if (campaign.status === 'sending') return campaign;

    const emailSettings = store.getEmailSettings(tenantId);
    const tenant = store.getTenantById(tenantId);
    const smtp = getSmtpStatus(process.env);
    const sentTodayBefore = store.countOutboundSentToday(tenantId);
    let remainingCap = Math.max(0, emailSettings.dailySendCap - sentTodayBefore);

    store.updateEmailCampaign(tenantId, campaignId, { status: 'sending' });

    const recipients = campaign.recipients.map((r) => ({ ...r }));
    const batchSize = Math.max(1, Math.min(100, campaign.batchSize || emailSettings.defaultBatchSize));
    const delayMs = Math.max(0, Math.min(5000, campaign.delayMs ?? emailSettings.batchDelayMs));
    const suppressedSet = new Set(emailSettings.suppressedEmails.map((e) => e.toLowerCase()));

    let processedInBatch = 0;
    for (let i = 0; i < recipients.length; i++) {
      const rec = recipients[i];
      if (rec.status === 'sent') continue;
      if (suppressedSet.has(rec.email.toLowerCase())) {
        rec.status = 'suppressed';
        continue;
      }
      if (smtp.configured && remainingCap <= 0) {
        rec.status = 'failed';
        rec.errorMessage = `Daily send cap (${emailSettings.dailySendCap}) reached.`;
        continue;
      }

      const mergeCtx = {
        name: rec.name,
        email: rec.email,
        company: rec.company,
        workspace: tenant?.name || 'MEETLE',
      };
      const mergedSubject = applyMergeTags(campaign.subject, mergeCtx, false);
      const mergedPreheader = applyMergeTags(campaign.preheader || '', mergeCtx, false);
      const mergedHtml = composeFinalEmailHtml({
        htmlBody: campaign.htmlBody,
        preheader: mergedPreheader,
        settings: emailSettings,
        includeUnsubscribe: campaign.includeUnsubscribe,
        recipient: mergeCtx,
      });
      const mergedText =
        applyMergeTags(campaign.textBody || htmlToPlainText(campaign.htmlBody), mergeCtx, false) +
        (emailSettings.defaultSignatureText ? `\n\n${emailSettings.defaultSignatureText}` : '') +
        (campaign.includeUnsubscribe && emailSettings.includeUnsubscribeFooter
          ? `\n\n---\n${emailSettings.unsubscribeFooterText}`
          : '');

      const rendered: RenderedEmail = {
        subject: mergedSubject,
        text: mergedText,
        html: mergedHtml,
        category: 'invite',
        textPreview: mergedText.slice(0, 140),
      };

      const result = await sendEmailViaAwsSmtp(process.env, rec.email, rendered, {
        fromName: campaign.fromName || emailSettings.fromName,
        replyTo: campaign.replyTo || emailSettings.replyTo,
        configurationSet: emailSettings.sesConfigurationSet || undefined,
        isBulkCampaign: true,
      });

      rec.status = result.status;
      rec.sentAt = result.delivered ? new Date().toISOString() : undefined;
      rec.errorMessage = result.errorMessage;
      if (result.delivered) remainingCap -= 1;

      const messageDeliveryMode: 'aws_ses_smtp' | 'preview' =
        result.deliveryMode === 'aws_ses_smtp' ? 'aws_ses_smtp' : 'preview';

      store.createEmailMessage(tenantId, {
        threadId: `thr-cmp-${campaign.id}-${i}`,
        folder: result.delivered ? 'sent' : 'outbox',
        direction: 'outbound',
        fromName: campaign.fromName || emailSettings.fromName,
        fromEmail: smtp.fromEmail,
        to: [rec.email],
        cc: [],
        bcc: [],
        replyTo: campaign.replyTo || emailSettings.replyTo,
        subject: mergedSubject,
        textBody: mergedText,
        htmlBody: mergedHtml,
        isHtml: true,
        read: true,
        starred: false,
        status: result.status,
        deliveryMode: messageDeliveryMode,
        errorMessage: result.errorMessage || (smtp.configured ? undefined : 'AWS SES SMTP not configured — saved in Outbox preview.'),
        sentAt: rec.sentAt,
        campaignId: campaign.id,
        templateId: campaign.templateId,
        labels: ['Campaign', campaign.name.slice(0, 24)],
      });

      store.recordEmailOutbox({
        tenantId,
        to: rec.email,
        subject: mergedSubject,
        category: 'invite',
        deliveryMode: result.deliveryMode,
        status: result.status,
        errorMessage: result.errorMessage,
        textPreview: rendered.textPreview,
      });

      processedInBatch += 1;
      if (processedInBatch >= batchSize && i < recipients.length - 1) {
        processedInBatch = 0;
        if (delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, Math.min(delayMs, 2000)));
        }
      }
    }

    const stats = computeCampaignStats(recipients);
    const nextStatus: EmailCampaign['status'] =
      stats.total === 0
        ? 'failed'
        : stats.failed > 0 && stats.sent > 0
          ? 'partial'
          : stats.failed > 0 && stats.sent === 0 && stats.queuedPreview === 0
            ? 'failed'
            : stats.queuedPreview > 0 && stats.sent === 0
              ? 'queued_preview'
              : 'sent';

    return store.updateEmailCampaign(tenantId, campaignId, {
      recipients,
      status: nextStatus,
      sentAt: new Date().toISOString(),
    });
  }

  let emailSchedulerRunning = false;
  async function processDueScheduledEmails() {
    if (emailSchedulerRunning) return;
    emailSchedulerRunning = true;
    try {
      const nowIso = new Date().toISOString();
      for (const tenantId of store.listAllTenantIdsForEmailScheduler()) {
        const dueMessages = store
          .listEmailMessages(tenantId)
          .filter((m) => m.status === 'scheduled' && m.scheduledAt && m.scheduledAt <= nowIso);
        for (const m of dueMessages) {
          await executeSingleEmailSend(tenantId, m.id);
        }

        const dueCampaigns = store
          .listEmailCampaigns(tenantId)
          .filter((c) => c.status === 'scheduled' && c.scheduledAt && c.scheduledAt <= nowIso);
        for (const c of dueCampaigns) {
          await executeCampaignBlast(tenantId, c.id);
        }
      }
    } catch (err) {
      console.error('Scheduled email processor error:', err);
    } finally {
      emailSchedulerRunning = false;
    }
  }

  // Optional inbound email webhook (AWS SES -> SNS/Lambda -> /api/email/inbound)
  app.post('/api/email/inbound', (req: Request, res: Response) => {
    const secret = process.env.EMAIL_INBOUND_SECRET?.trim();
    if (!secret) {
      res.status(503).json({ error: 'Inbound webhook is not configured (set EMAIL_INBOUND_SECRET).' });
      return;
    }
    const provided = String(req.headers['x-meetle-inbound-secret'] || '').trim();
    if (!provided || !safeEqualsSecret(provided, secret)) {
      res.status(401).json({ error: 'Invalid inbound webhook secret.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const tenantSlug = sanitizeSlug(String(body.tenantSlug || ''));
    const tenant = (tenantSlug ? store.getTenantBySlug(tenantSlug) : null) ?? store.getDefaultTenant();
    const fromEmail = normalizeEmailAddress(body.fromEmail || body.from);
    const subject = sanitizeString(body.subject, 240) || '(No subject)';
    if (!fromEmail) {
      res.status(400).json({ error: 'Valid fromEmail is required.' });
      return;
    }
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
    res.status(201).json({ messageId: msg.id });
  });

  app.get('/api/email/overview', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const messages = store.listEmailMessages(auth.tenantId);
    const templates = store.listEmailTemplates(auth.tenantId);
    const campaigns = store.listEmailCampaigns(auth.tenantId);
    const settings = store.getEmailSettings(auth.tenantId);
    const smtp = getSmtpStatus(process.env);
    const leads = store.listLeads(auth.tenantId);
    const stageCountsMap = new Map<LeadStage, number>();
    for (const s of VALID_LEAD_STAGES_EMAIL) stageCountsMap.set(s, 0);
    for (const l of leads) stageCountsMap.set(l.stage, (stageCountsMap.get(l.stage) || 0) + 1);
    const bookingEmails = new Set(
      store
        .listBookings(auth.tenantId)
        .map((b) => (b.email || '').trim().toLowerCase())
        .filter(Boolean),
    );

    res.json({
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
      inboundWebhookConfigured: Boolean(process.env.EMAIL_INBOUND_SECRET?.trim()),
      leadStages: Array.from(stageCountsMap.entries()).map(([stage, count]) => ({ stage, count })),
      bookingContactCount: bookingEmails.size,
    });
  });

  app.post('/api/email/messages', requireAuth(), async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot send emails.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const to = normalizeEmailList(body.to, 50);
    const cc = normalizeEmailList(body.cc, 20);
    const bcc = normalizeEmailList(body.bcc, 20);
    const subject = sanitizeString(body.subject, 240);
    if (!to.length) {
      res.status(400).json({ error: 'At least one valid recipient email is required.' });
      return;
    }
    if (!subject) {
      res.status(400).json({ error: 'Subject line is required.' });
      return;
    }
    const emailSettings = store.getEmailSettings(auth.tenantId);
    const smtp = getSmtpStatus(process.env);
    const isHtml = body.isHtml !== false;
    const htmlBody = isHtml ? sanitizeEmailHtml(body.htmlBody) : '';
    const textBody = sanitizeString(body.textBody, 50_000) || htmlToPlainText(htmlBody);
    const scheduledIso = normalizeFutureIso(body.scheduledAt);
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
      deliveryMode: smtp.configured ? 'aws_ses_smtp' : 'preview',
      scheduledAt: isScheduled ? scheduledIso : undefined,
      templateId: sanitizeString(body.templateId, 100) || undefined,
      labels: Array.isArray(body.labels)
        ? body.labels.map((l) => sanitizeString(l, 28)).filter(Boolean).slice(0, 6)
        : [],
    });

    if (isScheduled) {
      res.status(201).json({ message: created });
      return;
    }
    const sent = await executeSingleEmailSend(auth.tenantId, created.id, { cc, bcc });
    res.status(201).json({ message: sent ?? created });
  });

  app.patch('/api/email/messages/:id', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const id = String(req.params.id);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const existing = store.getEmailMessage(auth.tenantId, id);
    if (!existing) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    // Viewers may toggle read status only; other edits require editor role
    const onlyReadChange = Object.keys(body).every((k) => k === 'read');
    if (!onlyReadChange && !canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot modify emails.' });
      return;
    }
    const patch: Parameters<typeof store.updateEmailMessage>[2] = {};
    if (typeof body.read === 'boolean') patch.read = body.read;
    if (typeof body.starred === 'boolean') patch.starred = body.starred;
    if (typeof body.folder === 'string' && EMAIL_FOLDERS.has(body.folder as EmailFolder)) {
      patch.folder = body.folder as EmailFolder;
    }
    if (Array.isArray(body.labels)) {
      patch.labels = body.labels.map((l) => sanitizeString(l, 28)).filter(Boolean).slice(0, 6);
    }
    if (body.scheduledAt !== undefined) {
      const iso = normalizeFutureIso(body.scheduledAt);
      patch.scheduledAt = iso;
      if (iso && existing.status === 'scheduled') patch.folder = 'scheduled';
    }
    if (typeof body.subject === 'string') patch.subject = sanitizeString(body.subject, 240);
    if (typeof body.htmlBody === 'string') patch.htmlBody = sanitizeEmailHtml(body.htmlBody);
    if (typeof body.textBody === 'string') patch.textBody = sanitizeString(body.textBody, 50_000);
    const updated = store.updateEmailMessage(auth.tenantId, id, patch);
    res.json({ message: updated });
  });

  app.post('/api/email/messages/:id/retry', requireAuth(), async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot send emails.' });
      return;
    }
    const id = String(req.params.id);
    const existing = store.getEmailMessage(auth.tenantId, id);
    if (!existing) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    const updated = await executeSingleEmailSend(auth.tenantId, id);
    res.json({ message: updated });
  });

  app.delete('/api/email/messages/:id', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot delete emails.' });
      return;
    }
    const ok = store.deleteEmailMessage(auth.tenantId, String(req.params.id));
    if (!ok) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  // ---- Templates CRUD ----
  app.post('/api/email/templates', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot create templates.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = sanitizeString(body.name, 120);
    const subject = sanitizeString(body.subject, 240);
    const htmlBody = sanitizeEmailHtml(body.htmlBody);
    if (!name || !subject || !htmlBody) {
      res.status(400).json({ error: 'Template name, subject, and HTML body are required.' });
      return;
    }
    const rawCat = String(body.category || 'custom') as EmailTemplateCategory;
    const category: EmailTemplateCategory = TEMPLATE_CATEGORIES.has(rawCat) ? rawCat : 'custom';
    const template = store.createEmailTemplate(auth.tenantId, {
      name,
      category,
      subject,
      preheader: sanitizeString(body.preheader, 200),
      htmlBody,
      textBody: sanitizeString(body.textBody, 50_000) || htmlToPlainText(htmlBody),
      accentColor: sanitizeHexColor(body.accentColor) || '#1a9e6a',
      updatedByName: auth.user.name,
    });
    res.status(201).json({ template });
  });

  app.patch('/api/email/templates/:id', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot update templates.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawCat = body.category !== undefined ? (String(body.category) as EmailTemplateCategory) : undefined;
    const updated = store.updateEmailTemplate(auth.tenantId, String(req.params.id), {
      name: body.name !== undefined ? sanitizeString(body.name, 120) : undefined,
      category: rawCat && TEMPLATE_CATEGORIES.has(rawCat) ? rawCat : undefined,
      subject: body.subject !== undefined ? sanitizeString(body.subject, 240) : undefined,
      preheader: body.preheader !== undefined ? sanitizeString(body.preheader, 200) : undefined,
      htmlBody: body.htmlBody !== undefined ? sanitizeEmailHtml(body.htmlBody) : undefined,
      textBody: body.textBody !== undefined ? sanitizeString(body.textBody, 50_000) : undefined,
      accentColor: body.accentColor !== undefined ? sanitizeHexColor(body.accentColor) || '#1a9e6a' : undefined,
      updatedByName: auth.user.name,
    });
    if (!updated) {
      res.status(404).json({ error: 'Template not found.' });
      return;
    }
    res.json({ template: updated });
  });

  app.delete('/api/email/templates/:id', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot delete templates.' });
      return;
    }
    const ok = store.deleteEmailTemplate(auth.tenantId, String(req.params.id));
    if (!ok) {
      res.status(404).json({ error: 'Template not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  // ---- Campaigns / Email Blasting ----
  app.post('/api/email/campaigns', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot create campaigns.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = sanitizeString(body.name, 140);
    const subject = sanitizeString(body.subject, 240);
    const htmlBody = sanitizeEmailHtml(body.htmlBody);
    if (!name || !subject || !htmlBody) {
      res.status(400).json({ error: 'Campaign name, subject, and HTML body are required.' });
      return;
    }
    const emailSettings = store.getEmailSettings(auth.tenantId);
    const rawAud = String(body.audienceType || 'manual') as CampaignAudienceType;
    const audienceType: CampaignAudienceType = AUDIENCE_TYPES.has(rawAud) ? rawAud : 'manual';
    const rawStage = String(body.audienceStage || '') as LeadStage;
    const audienceStage = VALID_LEAD_STAGES_EMAIL.has(rawStage) ? rawStage : undefined;
    const manualList = Array.isArray(body.manualRecipients)
      ? body.manualRecipients
          .map((item) => {
            const obj = (item ?? {}) as Record<string, unknown>;
            const email = normalizeEmailAddress(obj.email);
            if (!email) return null;
            return {
              email,
              name: sanitizeString(obj.name, 100) || undefined,
              company: sanitizeString(obj.company, 100) || undefined,
            };
          })
          .filter((x): x is { email: string; name: string | undefined; company: string | undefined } => Boolean(x))
      : [];

    const recipients = store.resolveCampaignRecipients(auth.tenantId, audienceType, audienceStage, manualList);
    const scheduledIso = normalizeFutureIso(body.scheduledAt);
    const scheduledAt = scheduledIso && scheduledIso > new Date().toISOString() ? scheduledIso : undefined;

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
      scheduledAt,
      batchSize: body.batchSize !== undefined ? Number(body.batchSize) : emailSettings.defaultBatchSize,
      delayMs: body.delayMs !== undefined ? Number(body.delayMs) : emailSettings.batchDelayMs,
      includeUnsubscribe: body.includeUnsubscribe !== false,
      createdByEmail: auth.user.email,
    });
    res.status(201).json({ campaign });
  });

  app.patch('/api/email/campaigns/:id', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot update campaigns.' });
      return;
    }
    const id = String(req.params.id);
    const existing = store.getEmailCampaign(auth.tenantId, id);
    if (!existing) {
      res.status(404).json({ error: 'Campaign not found.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawAud = body.audienceType !== undefined ? (String(body.audienceType) as CampaignAudienceType) : existing.audienceType;
    const audienceType = AUDIENCE_TYPES.has(rawAud) ? rawAud : existing.audienceType;
    const rawStage = body.audienceStage !== undefined ? (String(body.audienceStage) as LeadStage) : existing.audienceStage;
    const audienceStage = rawStage && VALID_LEAD_STAGES_EMAIL.has(rawStage) ? rawStage : undefined;

    let recipients = existing.recipients;
    if (body.audienceType !== undefined || body.audienceStage !== undefined || Array.isArray(body.manualRecipients)) {
      const manualList = Array.isArray(body.manualRecipients)
        ? body.manualRecipients
            .map((item) => {
              const obj = (item ?? {}) as Record<string, unknown>;
              const email = normalizeEmailAddress(obj.email);
              if (!email) return null;
              return {
                email,
                name: sanitizeString(obj.name, 100) || undefined,
                company: sanitizeString(obj.company, 100) || undefined,
              };
            })
            .filter((x): x is { email: string; name: string | undefined; company: string | undefined } => Boolean(x))
        : existing.recipients.map((r) => ({ email: r.email, name: r.name, company: r.company }));
      recipients = store.resolveCampaignRecipients(auth.tenantId, audienceType, audienceStage, manualList);
    }

    const scheduledAt =
      body.scheduledAt === null
        ? undefined
        : body.scheduledAt !== undefined
          ? normalizeFutureIso(body.scheduledAt)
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
    res.json({ campaign: updated });
  });

  app.post('/api/email/campaigns/:id/send', requireAuth(), async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot launch email campaigns.' });
      return;
    }
    const id = String(req.params.id);
    const existing = store.getEmailCampaign(auth.tenantId, id);
    if (!existing) {
      res.status(404).json({ error: 'Campaign not found.' });
      return;
    }
    if (!existing.recipients.length) {
      res.status(400).json({ error: 'Add at least one recipient before launching this campaign.' });
      return;
    }
    const result = await executeCampaignBlast(auth.tenantId, id);
    res.json({ campaign: result });
  });

  app.post('/api/email/campaigns/:id/test', requireAuth(), async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot send test emails.' });
      return;
    }
    const id = String(req.params.id);
    const campaign = store.getEmailCampaign(auth.tenantId, id);
    if (!campaign) {
      res.status(404).json({ error: 'Campaign not found.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const toEmail = normalizeEmailAddress(body.toEmail) || auth.user.email;
    const emailSettings = store.getEmailSettings(auth.tenantId);
    const tenant = store.getTenantById(auth.tenantId);
    const ctx = {
      name: auth.user.name,
      email: toEmail,
      company: tenant?.name || 'MEETLE',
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
      subject: `[TEST] ${applyMergeTags(campaign.subject, ctx, false)}`,
      text: finalText,
      html: finalHtml,
      category: 'test',
      textPreview: finalText.slice(0, 140),
    };
    const result = await sendEmailViaAwsSmtp(process.env, toEmail, rendered, {
      fromName: campaign.fromName || emailSettings.fromName,
      replyTo: campaign.replyTo || emailSettings.replyTo,
      configurationSet: emailSettings.sesConfigurationSet || undefined,
    });
    res.json({
      delivered: result.delivered,
      status: result.status,
      errorMessage: result.errorMessage,
    });
  });

  app.delete('/api/email/campaigns/:id', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot delete campaigns.' });
      return;
    }
    const ok = store.deleteEmailCampaign(auth.tenantId, String(req.params.id));
    if (!ok) {
      res.status(404).json({ error: 'Campaign not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  // ---- Email Platform Settings & SMTP Test ----
  app.patch('/api/email/settings', requireAuth(), (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot update email settings.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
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
    if (Array.isArray(body.suppressedEmails)) {
      patch.suppressedEmails = normalizeEmailList(body.suppressedEmails, 5000);
    }
    const settings = store.updateEmailSettings(auth.tenantId, patch);
    res.json({ settings });
  });

  app.post('/api/email/settings/test-smtp', requireAuth(), async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!canEditProjects(auth.role)) {
      res.status(403).json({ error: 'Viewers cannot run SMTP tests.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const toEmail = normalizeEmailAddress(body.toEmail) || auth.user.email;
    const smtp = getSmtpStatus(process.env);
    const emailSettings = store.getEmailSettings(auth.tenantId);
    const testMail = buildTestEmail(
      store.getTenantById(auth.tenantId)?.name || 'MEETLE',
      toEmail,
      smtp.host,
      { port: smtp.port, region: smtp.region, secure: smtp.secure },
    );
    const result = await sendEmailViaAwsSmtp(process.env, toEmail, testMail, {
      fromName: emailSettings.fromName,
      replyTo: emailSettings.replyTo,
      configurationSet: emailSettings.sesConfigurationSet || undefined,
    });
    res.json({
      configured: smtp.configured,
      delivered: result.delivered,
      status: result.status,
      host: smtp.host,
      port: smtp.port,
      region: smtp.region,
      errorMessage: result.errorMessage,
    });
  });

  // On-demand meeting link preview/generator
  app.post('/api/meetings/generate', async (req: AuthedRequest, res: Response) => {
    const auth = await resolveOptionalAuth(req);
    const tenantId = auth?.tenantId ?? store.getDefaultTenant().id;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const platform = normalizePlatformId(body.platform, 'ms_teams');
    const platformConfig = store.getPlatformConfig();
    if (
      platform in platformConfig.enabledBindings &&
      !platformConfig.enabledBindings[platform as keyof typeof platformConfig.enabledBindings]
    ) {
      res.status(403).json({ error: `${getPlatformMeta(platform).label} is currently disabled by Platform Admin.` });
      return;
    }
    const settingsPayload = store.getSettingsPayload(tenantId);
    const providerConfig = settingsPayload.settings.providers[platform];
    const generated = await provisionMeetingLink(process.env, {
      platform,
      autoGenerate: platformConfig.features.autoLinkProvisioning,
      title: sanitizeString(body.title, 120) || 'MEETLE Meeting',
      date: sanitizeString(body.date, 20) || new Date().toISOString().slice(0, 10),
      time: sanitizeString(body.time, 10) || '10:00',
      duration: Number(body.duration) || 30,
      timezone: sanitizeString(body.timezone, 80) || settingsPayload.timezone,
      customUrl: sanitizeString(body.customUrl, 400) || undefined,
      physicalAddress: sanitizeString(body.physicalAddress, 240) || undefined,
      account: providerConfig?.account,
    });
    res.json({ meeting: generated });
  });

  if (isProduction) {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`MEETLE Enterprise listening on http://${HOST}:${PORT} (${isProduction ? 'production' : 'development'})`);
    const timer = setInterval(() => {
      void processDueScheduledEmails();
    }, 30_000);
    if (typeof timer.unref === 'function') timer.unref();
  });
}

startServer().catch((err) => {
  console.error('Failed to start MEETLE server:', err);
  process.exit(1);
});
