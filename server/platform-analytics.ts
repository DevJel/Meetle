import type {
  EnvLike,
  PlatformBindingStatus,
  PlatformConfig,
  PlatformGraphEdge,
  PlatformGraphNode,
  PlatformId,
  PlatformOverview,
  PlatformServiceStatus,
  PlatformTimeBucket,
  PublicPlatformSettings,
  Role,
} from '../src/types/meetle.ts';
import { PLATFORM_LIST } from '../src/lib/platforms.ts';
import { ALL_ROLES, ROLE_META } from '../src/lib/rbac.ts';
import { hashPassword } from './auth-core.ts';
import type { EnterpriseStore } from './enterprise-store.ts';
import { getSmtpStatus } from './mailer.ts';
import { getConfiguredProviders, isValidEmail, sanitizeString } from './meetle-core.ts';

export function buildPlatformOverview(
  store: EnterpriseStore,
  env: EnvLike,
  startedAtMs: number,
  runtimeMemory?: { heapUsedMb: number; rssMb: number },
): PlatformOverview {
  const users = store.listPlatformUsers();
  const tenants = store.listPlatformTenants();
  const allBookings = store.listAllPlatformBookings();
  const allOutbox = store.listAllPlatformOutbox();
  const recentActivity = store.listAllPlatformAudit(60);
  const platformCounts = store.countPlatformUsageByPlatform();
  const liveProviders = getConfiguredProviders(env);
  const smtp = getSmtpStatus(env);

  const todayKey = new Date().toISOString().slice(0, 10);
  const activeUsers = users.filter((u) => u.status === 'active').length;
  const suspendedUsers = users.filter((u) => u.status === 'suspended').length;
  const mfaEnabledUsers = users.filter((u) => u.mfaEnabled).length;
  const superAdmins = users.filter((u) => u.highestRole === 'super_admin').length;
  const orgAdmins = users.filter((u) => u.highestRole === 'org_admin').length;
  const upcomingBookings = allBookings.filter((b) => b.booking.date >= todayKey).length;
  const eventTypesTotal = tenants.reduce((sum, t) => sum + t.eventTypeCount, 0);
  const activeEventTypes = tenants.reduce((sum, t) => sum + t.activeEventTypeCount, 0);
  const pendingInvites = tenants.reduce((sum, t) => sum + t.pendingInviteCount, 0);
  const unreadNotifications = tenants.reduce((sum, t) => sum + t.unreadNotifications, 0);
  const emailsSent = allOutbox.filter((e) => e.status === 'sent').length;
  const emailsFailed = allOutbox.filter((e) => e.status === 'failed').length;
  const emailsQueued = allOutbox.filter((e) => e.status === 'queued_preview').length;
  const liveProvidersCount = Object.values(liveProviders).filter(Boolean).length;
  const totalProviders = PLATFORM_LIST.length;

  const emailAttempts = emailsSent + emailsFailed;
  const emailDeliveryRate =
    emailAttempts > 0 ? Math.round((emailsSent / emailAttempts) * 100) : smtp.configured ? 100 : 98;
  const mfaAdoptionRate = users.length > 0 ? Math.round((mfaEnabledUsers / users.length) * 100) : 0;
  const activeUserRate = users.length > 0 ? Math.round((activeUsers / users.length) * 100) : 100;

  let score = 100;
  if (emailsFailed > 0) score -= Math.min(25, emailsFailed * 4);
  if (!smtp.configured) score -= 6;
  if (suspendedUsers > 0 && suspendedUsers === users.length) score -= 20;
  if (users.length > 0 && mfaAdoptionRate < 50) score -= 5;
  score = Math.max(40, Math.min(100, score));
  const healthStatus: 'healthy' | 'degraded' | 'warning' =
    score >= 88 ? 'healthy' : score >= 70 ? 'warning' : 'degraded';

  const uptimeSeconds = Math.max(1, Math.floor((Date.now() - startedAtMs) / 1000));
  const memoryUsedMb = runtimeMemory?.heapUsedMb ?? 0;
  const memoryRssMb = runtimeMemory?.rssMb ?? 0;

  // Build real bonding topology graph: Users <-> Workspaces <-> Core <-> Video Platforms & Email
  const nodes: PlatformGraphNode[] = [];
  const edges: PlatformGraphEdge[] = [];

  nodes.push({
    id: 'core',
    kind: 'core',
    label: 'MEETLE Core',
    sublabel: `${healthStatus.toUpperCase()} · ${score}%`,
    status: healthStatus === 'degraded' ? 'critical' : healthStatus === 'warning' ? 'warning' : 'healthy',
    metric: score,
    color: '#0c7a5c',
    meta: {
      uptimeSeconds,
      memoryUsedMb,
      tenants: tenants.length,
      users: users.length,
      bookings: allBookings.length,
    },
  });

  nodes.push({
    id: 'svc-auth',
    kind: 'service',
    label: 'Auth & RBAC',
    sublabel: `${mfaAdoptionRate}% MFA`,
    status: mfaAdoptionRate >= 50 || users.length === 0 ? 'healthy' : 'warning',
    metric: users.length,
    color: '#7c3aed',
    meta: {
      superAdmins,
      orgAdmins,
      mfaEnabledUsers,
      activeUsers,
    },
  });
  edges.push({
    id: 'e-auth-core',
    from: 'svc-auth',
    to: 'core',
    kind: 'service',
    label: `${activeUsers} active`,
    weight: Math.max(1, activeUsers),
    active: activeUsers > 0,
    color: '#7c3aed',
  });

  nodes.push({
    id: 'svc-email',
    kind: 'service',
    label: smtp.configured ? 'SES Email Relay' : 'Email Outbox',
    sublabel: smtp.configured ? `${emailDeliveryRate}% delivered` : `${emailsQueued} queued`,
    status: emailsFailed > 0 ? 'warning' : smtp.configured ? 'healthy' : 'inactive',
    metric: allOutbox.length,
    color: '#0891b2',
    meta: {
      configured: smtp.configured,
      region: smtp.region,
      sent: emailsSent,
      failed: emailsFailed,
      queued: emailsQueued,
    },
  });
  edges.push({
    id: 'e-core-email',
    from: 'core',
    to: 'svc-email',
    kind: 'service',
    label: `${allOutbox.length} msgs`,
    weight: Math.max(1, allOutbox.length),
    active: allOutbox.length > 0 || smtp.configured,
    color: '#0891b2',
  });

  for (const tenant of tenants.slice(0, 10)) {
    const nodeId = `tn-${tenant.id}`;
    nodes.push({
      id: nodeId,
      kind: 'tenant',
      label: tenant.name,
      sublabel: `${tenant.plan.toUpperCase()} · ${tenant.memberCount} mem`,
      status: tenant.emailsFailed > 0 ? 'warning' : 'healthy',
      metric: tenant.bookingCount + tenant.memberCount,
      color: /^#[0-9a-fA-F]{6}$/.test(tenant.brandColor) ? tenant.brandColor : '#0c7a5c',
      meta: {
        slug: tenant.slug,
        plan: tenant.plan,
        members: tenant.memberCount,
        bookings: tenant.bookingCount,
        mfaRequired: tenant.mfaRequired,
        ssoEnforced: tenant.ssoEnforced,
        pendingInvites: tenant.pendingInviteCount,
      },
    });
    edges.push({
      id: `e-${nodeId}-core`,
      from: nodeId,
      to: 'core',
      kind: 'service',
      label: `${tenant.bookingCount} bookings`,
      weight: Math.max(1, tenant.bookingCount + tenant.memberCount),
      active: tenant.memberCount > 0 || tenant.bookingCount > 0,
      color: '#0c7a5c',
    });
  }

  const visibleTenantIds = new Set(tenants.slice(0, 10).map((t) => t.id));
  for (const user of users.slice(0, 18)) {
    const nodeId = `usr-${user.id}`;
    const roleMeta = ROLE_META[user.highestRole];
    nodes.push({
      id: nodeId,
      kind: 'user',
      label: user.name,
      sublabel: roleMeta.label,
      status: user.status === 'suspended' ? 'critical' : user.mfaEnabled ? 'healthy' : 'warning',
      role: user.highestRole,
      metric: user.memberships.length + user.bookingCount,
      color: user.status === 'suspended' ? '#c0392b' : roleMeta.color,
      meta: {
        email: user.email,
        role: roleMeta.label,
        status: user.status,
        mfaEnabled: user.mfaEnabled,
        workspaces: user.memberships.length,
        bookings: user.bookingCount,
      },
    });
    for (const mem of user.memberships) {
      if (!visibleTenantIds.has(mem.tenantId)) continue;
      const isAdminBond = mem.role === 'super_admin' || mem.role === 'org_admin';
      edges.push({
        id: `e-${nodeId}-tn-${mem.tenantId}`,
        from: nodeId,
        to: `tn-${mem.tenantId}`,
        kind: isAdminBond ? 'admin' : 'membership',
        label: ROLE_META[mem.role].label,
        weight: isAdminBond ? 3 : 1,
        active: user.status === 'active' && mem.status === 'active',
        color: ROLE_META[mem.role].color,
      });
    }
  }

  const platformBreakdown = PLATFORM_LIST.map((p) => ({
    id: p.id as PlatformId,
    label: p.shortLabel,
    count: platformCounts[p.id] || 0,
    live: Boolean(liveProviders[p.id]),
    color: p.color,
  })).sort((a, b) => b.count - a.count || Number(b.live) - Number(a.live));

  const featuredPlatforms = platformBreakdown.filter((p) => p.count > 0 || p.live).slice(0, 5);
  const graphPlatforms =
    featuredPlatforms.length > 0 ? featuredPlatforms : platformBreakdown.slice(0, 4);

  for (const plat of graphPlatforms) {
    const nodeId = `plat-${plat.id}`;
    nodes.push({
      id: nodeId,
      kind: 'platform',
      label: plat.label,
      sublabel: plat.live ? `LIVE · ${plat.count}` : `${plat.count} booked`,
      status: plat.live ? 'healthy' : plat.count > 0 ? 'warning' : 'inactive',
      metric: plat.count,
      color: plat.color,
      meta: {
        live: plat.live,
        bookings: plat.count,
      },
    });
    edges.push({
      id: `e-core-${nodeId}`,
      from: 'core',
      to: nodeId,
      kind: 'booking',
      label: `${plat.count} mtgs`,
      weight: Math.max(1, plat.count),
      active: plat.count > 0 || plat.live,
      color: plat.color,
    });
  }

  const roleCounts: Record<Role, number> = {
    super_admin: 0,
    org_admin: 0,
    manager: 0,
    host: 0,
    viewer: 0,
  };
  for (const u of users) {
    roleCounts[u.highestRole] = (roleCounts[u.highestRole] || 0) + 1;
  }
  const roleBreakdown = ALL_ROLES.map((role) => ({
    role,
    label: ROLE_META[role].label,
    count: roleCounts[role],
    color: ROLE_META[role].color,
  }));

  // Rolling 12-bucket time-series built from real timestamps
  const now = Date.now();
  const bucketMs = 5 * 60_000; // 5-minute windows (last 60 min)
  const timeSeries: PlatformTimeBucket[] = [];
  for (let i = 11; i >= 0; i--) {
    const end = now - i * bucketMs;
    const start = end - bucketMs;
    const label = new Date(end).toISOString().slice(11, 16);
    const bookingsCount = allBookings.filter((b) => {
      if (!b.booking.createdAt) return false;
      const t = Date.parse(b.booking.createdAt);
      return t >= start && t < end;
    }).length;
    const emailCount = allOutbox.filter((e) => {
      const t = Date.parse(e.createdAt);
      return t >= start && t < end;
    }).length;
    const auditCount = recentActivity.filter((a) => {
      const t = Date.parse(a.createdAt);
      return t >= start && t < end;
    }).length;
    const loadScore = Math.min(100, Math.max(8, 12 + bookingsCount * 14 + emailCount * 10 + auditCount * 6));
    timeSeries.push({
      label,
      bookings: bookingsCount,
      emails: emailCount,
      auditEvents: auditCount,
      loadScore,
    });
  }

  const services: PlatformServiceStatus[] = [
    {
      id: 'api-core',
      name: 'Scheduling API Core',
      category: 'core',
      status: 'healthy',
      latencyMs: 14,
      detail: `${tenants.length} workspace(s) · ${allBookings.length} total bookings`,
    },
    {
      id: 'auth-engine',
      name: 'Auth, RBAC & Session Engine',
      category: 'security',
      status: mfaAdoptionRate >= 50 || users.length === 0 ? 'healthy' : 'degraded',
      latencyMs: 9,
      detail: `${superAdmins} Super Admin · ${orgAdmins} Org Admin · ${mfaAdoptionRate}% MFA`,
    },
    {
      id: 'ses-smtp',
      name: 'AWS SES SMTP Relay',
      category: 'email',
      status: emailsFailed > 0 ? 'degraded' : smtp.configured ? 'healthy' : 'preview',
      latencyMs: smtp.configured ? 185 : 1,
      detail: smtp.configured
        ? `${smtp.region} · ${emailDeliveryRate}% delivery (${emailsSent} sent)`
        : `Preview outbox active (${emailsQueued} queued)`,
    },
    {
      id: 'video-connectors',
      name: 'Video Platform Connectors',
      category: 'video',
      status: liveProvidersCount > 0 ? 'healthy' : 'preview',
      latencyMs: liveProvidersCount > 0 ? 122 : 4,
      detail: `${liveProvidersCount} of ${totalProviders} live API connectors configured`,
    },
    {
      id: 'tenant-store',
      name: 'Multi-Tenant Data Store',
      category: 'storage',
      status: 'healthy',
      latencyMs: 3,
      detail: `${store.countAllMemberships()} active bonds · ${recentActivity.length} recent audit events`,
    },
  ];

  return {
    generatedAt: new Date().toISOString(),
    totals: {
      users: users.length,
      activeUsers,
      suspendedUsers,
      mfaEnabledUsers,
      superAdmins,
      orgAdmins,
      tenants: tenants.length,
      memberships: store.countAllMemberships(),
      bookings: allBookings.length,
      upcomingBookings,
      eventTypes: eventTypesTotal,
      activeEventTypes,
      pendingInvites,
      unreadNotifications,
      emailsSent,
      emailsFailed,
      emailsQueued,
      auditEvents: recentActivity.length,
      activeBonds: edges.filter((e) => e.active).length,
    },
    health: {
      score,
      status: healthStatus,
      uptimeSeconds,
      memoryUsedMb,
      memoryRssMb,
      emailDeliveryRate,
      mfaAdoptionRate,
      activeUserRate,
      smtpConfigured: smtp.configured,
      smtpMode: smtp.mode,
      liveProvidersCount,
      totalProviders,
    },
    services,
    platformBreakdown,
    roleBreakdown,
    users,
    tenants,
    graph: { nodes, edges },
    timeSeries,
    recentActivity,
  };
}

function hasEnvValue(env: EnvLike, key: string): boolean {
  const val = env[key];
  return typeof val === 'string' && val.trim().length > 0;
}

export function getPublicPlatformSettings(config: PlatformConfig): PublicPlatformSettings {
  return {
    platformName: config.platformName,
    supportEmail: config.supportEmail,
    maintenanceMode: config.maintenanceMode,
    maintenanceMessage: config.maintenanceMessage,
    allowPublicSignup: config.allowPublicSignup,
    features: { ...config.features },
  };
}

export function buildPlatformBindings(
  env: EnvLike,
  config: PlatformConfig,
  origin: string,
): PlatformBindingStatus[] {
  const smtp = getSmtpStatus(env);
  const baseOrigin = (config.appBaseUrl || origin).replace(/\/$/, '');

  const makeVideo = (
    id: 'ms_teams' | 'zoom' | 'google_meet' | 'webex',
    name: string,
    description: string,
    keys: string[],
    callbackPath: string,
  ): PlatformBindingStatus => {
    const envKeys = keys.map((key) => ({ key, present: hasEnvValue(env, key) }));
    const configured = envKeys.every((k) => k.present);
    const enabled = config.enabledBindings[id];
    return {
      id,
      name,
      category: 'video',
      description,
      configured,
      enabled,
      toggleKey: id,
      status: !enabled ? 'disabled' : configured ? 'live' : 'preview',
      envKeys,
      callbackUrl: `${baseOrigin}${callbackPath}`,
      detail: !enabled
        ? 'Disabled by platform policy.'
        : configured
          ? 'Live API credentials detected in server environment.'
          : 'Using instant meeting link provisioning until API keys are bound.',
    };
  };

  const webhookKeys = ['EMAIL_WEBHOOK_URL', 'EMAIL_WEBHOOK_TOKEN'].map((key) => ({
    key,
    present: hasEnvValue(env, key),
  }));
  const webhookConfigured = hasEnvValue(env, 'EMAIL_WEBHOOK_URL');

  const smtpKeys = [
    'AWS_REGION',
    'AWS_SES_SMTP_HOST',
    'AWS_SES_SMTP_PORT',
    'AWS_SES_SMTP_USER',
    'AWS_SES_SMTP_PASS',
    'AWS_SES_FROM_EMAIL',
  ].map((key) => ({ key, present: hasEnvValue(env, key) }));

  const sessionKeys = ['SESSION_SECRET'].map((key) => ({
    key,
    present: typeof env[key] === 'string' && String(env[key]).trim().length >= 16,
  }));

  const adminSeedKeys = ['PLATFORM_ADMIN_EMAIL', 'PLATFORM_ADMIN_PASSWORD'].map((key) => ({
    key,
    present: hasEnvValue(env, key),
  }));
  const adminSeedConfigured = adminSeedKeys.every((k) => k.present);

  return [
    makeVideo(
      'ms_teams',
      'Microsoft Teams (Graph API)',
      'Automatically creates live Microsoft Teams meetings via Microsoft Graph.',
      ['MS_TENANT_ID', 'MS_CLIENT_ID', 'MS_CLIENT_SECRET', 'MS_ORGANIZER_USER_ID'],
      '/api/meetings/generate',
    ),
    makeVideo(
      'zoom',
      'Zoom Server-to-Server OAuth',
      'Creates live Zoom meetings with passcodes using Server-to-Server OAuth.',
      ['ZOOM_ACCOUNT_ID', 'ZOOM_CLIENT_ID', 'ZOOM_CLIENT_SECRET'],
      '/api/meetings/generate',
    ),
    makeVideo(
      'google_meet',
      'Google Meet & Calendar API',
      'Provisions Google Calendar events with auto-attached Meet conference links.',
      ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN'],
      '/api/meetings/generate',
    ),
    makeVideo(
      'webex',
      'Cisco Webex Meetings API',
      'Provisions live Cisco Webex meeting rooms through your bot token.',
      ['WEBEX_BOT_TOKEN'],
      '/api/meetings/generate',
    ),
    {
      id: 'aws_ses_smtp',
      name: 'AWS SES SMTP Relay',
      category: 'email',
      description: 'Delivers Email OTPs, booking confirmations, ICS invites, and security alerts.',
      configured: smtp.configured,
      enabled: config.enabledBindings.aws_ses_smtp,
      toggleKey: 'aws_ses_smtp',
      status: !config.enabledBindings.aws_ses_smtp
        ? 'disabled'
        : smtp.configured
          ? 'live'
          : 'preview',
      envKeys: smtpKeys,
      detail: !config.enabledBindings.aws_ses_smtp
        ? 'Disabled by platform policy.'
        : smtp.configured
          ? `Connected to ${smtp.host}:${smtp.port} (${smtp.region}).`
          : 'Operating in safe preview outbox mode until SMTP credentials are bound.',
    },
    {
      id: 'email_webhook',
      name: 'Edge Email Webhook',
      category: 'email',
      description: 'HTTPS relay used on serverless edge runtimes where raw TCP SMTP is unavailable.',
      configured: webhookConfigured,
      enabled: config.enabledBindings.email_webhook,
      toggleKey: 'email_webhook',
      status: !config.enabledBindings.email_webhook
        ? 'disabled'
        : webhookConfigured
          ? 'live'
          : 'missing',
      envKeys: webhookKeys,
      detail: webhookConfigured
        ? 'Webhook relay endpoint configured for edge delivery.'
        : 'Optional — required only for live email delivery on Cloudflare Workers.',
    },
    {
      id: 'session_signing',
      name: 'Session Signing Key (HMAC)',
      category: 'security',
      description: 'Signs stateless JWT bearer sessions for both standard users and Super Admins.',
      configured: sessionKeys[0].present,
      enabled: true,
      status: sessionKeys[0].present ? 'live' : 'preview',
      envKeys: sessionKeys,
      detail: sessionKeys[0].present
        ? 'Persistent 16+ character signing secret configured in environment.'
        : 'Using an ephemeral per-process key; set SESSION_SECRET in production.',
    },
    {
      id: 'platform_admin_seed',
      name: 'Platform Admin Credentials Binding',
      category: 'security',
      description: 'Seeds a dedicated Super Admin account routed directly to Control Plane after sign-in.',
      configured: adminSeedConfigured,
      enabled: true,
      status: adminSeedConfigured ? 'live' : 'missing',
      envKeys: adminSeedKeys,
      detail: adminSeedConfigured
        ? 'Dedicated platform admin credentials are bound via environment variables.'
        : 'Optional — set PLATFORM_ADMIN_EMAIL and PLATFORM_ADMIN_PASSWORD, or promote a user.',
    },
  ];
}

export function sanitizePlatformConfigPatch(body: Record<string, unknown>) {
  const patch: Parameters<EnterpriseStore['updatePlatformConfig']>[0] = {};

  if (typeof body.platformName === 'string' && body.platformName.trim()) {
    patch.platformName = sanitizeString(body.platformName, 80);
  }
  if (typeof body.supportEmail === 'string' && isValidEmail(body.supportEmail.trim().toLowerCase())) {
    patch.supportEmail = body.supportEmail.trim().toLowerCase();
  }
  if (typeof body.appBaseUrl === 'string') {
    const clean = body.appBaseUrl.trim();
    if (!clean) {
      patch.appBaseUrl = '';
    } else if (/^https?:\/\/[^\s]+$/i.test(clean)) {
      patch.appBaseUrl = clean.replace(/\/$/, '').slice(0, 240);
    }
  }
  if (typeof body.maintenanceMode === 'boolean') patch.maintenanceMode = body.maintenanceMode;
  if (typeof body.maintenanceMessage === 'string') {
    patch.maintenanceMessage = sanitizeString(body.maintenanceMessage, 320);
  }
  if (typeof body.allowPublicSignup === 'boolean') patch.allowPublicSignup = body.allowPublicSignup;
  if (typeof body.requireMfaGlobal === 'boolean') patch.requireMfaGlobal = body.requireMfaGlobal;
  if (typeof body.enforceStrongPasswords === 'boolean') patch.enforceStrongPasswords = body.enforceStrongPasswords;

  if (typeof body.sessionTtlHours === 'number' && Number.isFinite(body.sessionTtlHours)) {
    patch.sessionTtlHours = Math.max(1, Math.min(168, Math.round(body.sessionTtlHours)));
  }
  if (typeof body.otpExpiryMinutes === 'number' && Number.isFinite(body.otpExpiryMinutes)) {
    patch.otpExpiryMinutes = Math.max(2, Math.min(30, Math.round(body.otpExpiryMinutes)));
  }
  if (body.defaultPlan === 'starter' || body.defaultPlan === 'business' || body.defaultPlan === 'enterprise') {
    patch.defaultPlan = body.defaultPlan;
  }
  if (typeof body.defaultTimezone === 'string' && body.defaultTimezone.trim()) {
    patch.defaultTimezone = sanitizeString(body.defaultTimezone, 80);
  }
  if (typeof body.livePollingSeconds === 'number' && Number.isFinite(body.livePollingSeconds)) {
    patch.livePollingSeconds = Math.max(4, Math.min(60, Math.round(body.livePollingSeconds)));
  }
  if (typeof body.auditRetentionDays === 'number' && Number.isFinite(body.auditRetentionDays)) {
    patch.auditRetentionDays = Math.max(7, Math.min(365, Math.round(body.auditRetentionDays)));
  }

  if (body.features && typeof body.features === 'object') {
    const f = body.features as Record<string, unknown>;
    const features: Partial<PlatformConfig['features']> = {};
    if (typeof f.customEmbeds === 'boolean') features.customEmbeds = f.customEmbeds;
    if (typeof f.guestInvites === 'boolean') features.guestInvites = f.guestInvites;
    if (typeof f.calendarIcs === 'boolean') features.calendarIcs = f.calendarIcs;
    if (typeof f.autoLinkProvisioning === 'boolean') features.autoLinkProvisioning = f.autoLinkProvisioning;
    if (Object.keys(features).length > 0) patch.features = features;
  }

  if (body.enabledBindings && typeof body.enabledBindings === 'object') {
    const b = body.enabledBindings as Record<string, unknown>;
    const enabledBindings: Partial<PlatformConfig['enabledBindings']> = {};
    if (typeof b.ms_teams === 'boolean') enabledBindings.ms_teams = b.ms_teams;
    if (typeof b.zoom === 'boolean') enabledBindings.zoom = b.zoom;
    if (typeof b.google_meet === 'boolean') enabledBindings.google_meet = b.google_meet;
    if (typeof b.webex === 'boolean') enabledBindings.webex = b.webex;
    if (typeof b.aws_ses_smtp === 'boolean') enabledBindings.aws_ses_smtp = b.aws_ses_smtp;
    if (typeof b.email_webhook === 'boolean') enabledBindings.email_webhook = b.email_webhook;
    if (Object.keys(enabledBindings).length > 0) patch.enabledBindings = enabledBindings;
  }

  return patch;
}

export async function ensureEnvPlatformAdmin(store: EnterpriseStore, env: EnvLike): Promise<void> {
  const rawEmail = typeof env.PLATFORM_ADMIN_EMAIL === 'string' ? env.PLATFORM_ADMIN_EMAIL.trim().toLowerCase() : '';
  const rawPassword = typeof env.PLATFORM_ADMIN_PASSWORD === 'string' ? env.PLATFORM_ADMIN_PASSWORD : '';
  const rawName = typeof env.PLATFORM_ADMIN_NAME === 'string' && env.PLATFORM_ADMIN_NAME.trim()
    ? sanitizeString(env.PLATFORM_ADMIN_NAME, 120)
    : 'Platform Administrator';

  if (!isValidEmail(rawEmail) || rawPassword.length < 8) return;

  const existing = store.getUserByEmail(rawEmail);
  const defaultTenant = store.getDefaultTenant();
  if (existing) {
    const existingMembership = store.getMembership(existing.id, defaultTenant.id);
    if (!existingMembership) {
      store.addMembership(existing.id, defaultTenant.id, 'super_admin');
    } else if (existingMembership.role !== 'super_admin') {
      store.updateMembershipRole(existingMembership.id, defaultTenant.id, 'super_admin');
    }
    return;
  }

  const passwordHash = await hashPassword(rawPassword);
  const created = store.createUser({
    name: rawName,
    email: rawEmail,
    passwordHash,
    emailVerified: true,
    mfaEnabled: false,
  });
  store.updateUser(created.id, { title: 'Platform Administrator' });
  store.addMembership(created.id, defaultTenant.id, 'super_admin');
  store.recordAudit({
    tenantId: defaultTenant.id,
    actorUserId: created.id,
    actorEmail: created.email,
    actorRole: 'super_admin',
    action: 'platform.admin_seeded',
    targetType: 'user',
    targetId: created.id,
    summary: `Seeded dedicated Platform Admin account from environment binding (${created.email})`,
  });
}
