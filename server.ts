import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import type { Booking, Role, StoredSettingsPayload } from './src/types/meetle.ts';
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
import { buildPlatformOverview } from './server/platform-analytics.ts';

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
  const membership = store.getMembership(user.id, tenantId);
  const tenant = store.getTenantById(tenantId);
  if (!membership || !tenant) {
    throw new Error('Membership or workspace not found');
  }
  const token = await signSessionToken(
    {
      sub: user.id,
      tid: tenantId,
      role: membership.role,
      email: user.email,
    },
    process.env,
  );
  return {
    token,
    user: toSafeUser(user),
    activeTenant: tenant,
    activeRole: membership.role,
    memberships: store.listMembershipsForUser(user.id),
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
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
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

    const user = store.getUserByEmail(email);
    const valid = user ? await verifyPassword(password, user.passwordHash) : false;
    if (!user || !valid || user.status !== 'active') {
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

    const userMemberships = store.listMembershipsForUser(user.id);
    if (userMemberships.length === 0) {
      res.status(403).json({ error: 'No active workspace membership found for this account.' });
      return;
    }

    const activeTenant = userMemberships[0].tenant;
    const requiresOtp = Boolean(user.mfaEnabled || activeTenant.mfaRequired);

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
        expiresAt: Date.now() + 10 * 60_000,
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
      expiresInSeconds: 600,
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
    const pwErr = isStrongPassword(password);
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
      if (!orgName) {
        res.status(400).json({ error: 'Workspace / organization name is required' });
        return;
      }
      const createdTenant = store.createTenant({
        name: orgName,
        plan: 'business',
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

  // On-demand meeting link preview/generator
  app.post('/api/meetings/generate', async (req: AuthedRequest, res: Response) => {
    const auth = await resolveOptionalAuth(req);
    const tenantId = auth?.tenantId ?? store.getDefaultTenant().id;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const platform = normalizePlatformId(body.platform, 'ms_teams');
    const settingsPayload = store.getSettingsPayload(tenantId);
    const providerConfig = settingsPayload.settings.providers[platform];
    const generated = await provisionMeetingLink(process.env, {
      platform,
      autoGenerate: true,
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
  });
}

startServer().catch((err) => {
  console.error('Failed to start MEETLE server:', err);
  process.exit(1);
});
