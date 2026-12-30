import type {
  AuditLogEntry,
  Booking,
  CampaignAudienceType,
  CampaignRecipient,
  EmailCampaign,
  EmailFolder,
  EmailMessage,
  EmailOutboxItem,
  EmailPlatformSettings,
  EmailTemplate,
  EmailTemplateCategory,
  EventType,
  Lead,
  LeadActivity,
  LeadSource,
  LeadStage,
  McpApiToken,
  McpExternalServer,
  McpLogEntry,
  McpServerConfig,
  McpToolConfig,
  Membership,
  MembershipWithTenant,
  NotificationCategory,
  NotificationItem,
  PlatformActivityEntry,
  PlatformConfig,
  PlatformId,
  PlatformTenantSummary,
  PlatformUserSummary,
  ProjectBoard,
  ProjectCard,
  ProjectColumn,
  ProjectComment,
  ProjectPriority,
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
import {
  computeCampaignStats,
  createDefaultEmailSettings,
  createStarterEmailMessages,
  createStarterEmailTemplates,
} from './email-platform.ts';

export interface StoredUser extends SafeUser {
  passwordHash: string;
}

export interface StoredOtpChallenge {
  id: string;
  userId?: string;
  email: string;
  tenantId: string;
  purpose: 'login' | 'mfa' | 'verify' | 'reset';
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
  const loginRateWindow = new Map<string, number[]>(); // email|ip -> failed timestamps (ms)

  // Tenant-scoped resources
  const eventTypesByTenant = new Map<string, Map<string, EventType>>();
  const bookingsByTenant = new Map<string, Map<string, Booking>>();
  const settingsByTenant = new Map<string, StoredSettingsPayload>();
  const notificationsByTenant = new Map<string, NotificationItem[]>();
  const outboxByTenant = new Map<string, EmailOutboxItem[]>();
  const auditByTenant = new Map<string, AuditLogEntry[]>();
  const projectBoardsByTenant = new Map<string, Map<string, ProjectBoard>>();
  const projectCardsByTenant = new Map<string, Map<string, ProjectCard>>();
  const leadsByTenant = new Map<string, Map<string, Lead>>();
  const leadStageColorsByTenant = new Map<string, Record<LeadStage, string>>();
  const mcpConfigByTenant = new Map<string, McpServerConfig>();
  const mcpTokensByTenant = new Map<string, Array<McpApiToken & { tokenHash: string }>>();
  const mcpExternalServersByTenant = new Map<string, McpExternalServer[]>();
  const mcpLogsByTenant = new Map<string, McpLogEntry[]>();
  const emailMessagesByTenant = new Map<string, Map<string, EmailMessage>>();
  const emailTemplatesByTenant = new Map<string, Map<string, EmailTemplate>>();
  const emailCampaignsByTenant = new Map<string, Map<string, EmailCampaign>>();
  const emailSettingsByTenant = new Map<string, EmailPlatformSettings>();

  const DEFAULT_LEAD_STAGE_COLORS: Record<LeadStage, string> = {
    new: '#3b82f6',
    contacted: '#8b5cf6',
    qualified: '#0d9488',
    proposal: '#d97706',
    won: '#1a9e6a',
    lost: '#64748b',
  };

  function createDefaultMcpTools(): McpToolConfig[] {
    return [
      {
        id: 'get_workspace_summary',
        name: 'get_workspace_summary',
        description: 'Return real-time workspace KPIs across bookings, projects, and leads.',
        category: 'workspace',
        enabled: true,
        readOnly: true,
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      },
      {
        id: 'list_bookings',
        name: 'list_bookings',
        description: 'List upcoming or recent MEETLE scheduled meetings with guest details and join links.',
        category: 'scheduling',
        enabled: true,
        readOnly: true,
        inputSchema: {
          type: 'object',
          properties: {
            limit: { type: 'number', description: 'Max meetings to return (default 20)' },
            upcomingOnly: { type: 'boolean', description: 'Only return meetings on or after today' },
          },
        },
      },
      {
        id: 'get_availability',
        name: 'get_availability',
        description: 'Read weekly working hours, blocked dates, timezone, and booking notice rules.',
        category: 'scheduling',
        enabled: true,
        readOnly: true,
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      },
      {
        id: 'list_projects',
        name: 'list_projects',
        description: 'List Kanban project boards, columns, and active cards with status, priority, and due dates.',
        category: 'projects',
        enabled: true,
        readOnly: true,
        inputSchema: {
          type: 'object',
          properties: {
            boardId: { type: 'string', description: 'Optional board ID filter' },
            priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
          },
        },
      },
      {
        id: 'create_project_card',
        name: 'create_project_card',
        description: 'Create a new task card on a workspace Kanban board.',
        category: 'projects',
        enabled: true,
        readOnly: false,
        inputSchema: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'Card title' },
            description: { type: 'string' },
            boardId: { type: 'string' },
            columnId: { type: 'string' },
            priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
            dueDate: { type: 'string', description: 'YYYY-MM-DD' },
          },
          required: ['title'],
        },
      },
      {
        id: 'list_leads',
        name: 'list_leads',
        description: 'List CRM leads, deal values, stages, scores, and next follow-up dates.',
        category: 'leads',
        enabled: true,
        readOnly: true,
        inputSchema: {
          type: 'object',
          properties: {
            stage: { type: 'string', enum: ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'] },
            limit: { type: 'number' },
          },
        },
      },
      {
        id: 'create_lead',
        name: 'create_lead',
        description: 'Create a new lead record inside the workspace CRM pipeline.',
        category: 'leads',
        enabled: true,
        readOnly: false,
        inputSchema: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            email: { type: 'string' },
            company: { type: 'string' },
            value: { type: 'number' },
            stage: { type: 'string', enum: ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'] },
            notes: { type: 'string' },
          },
          required: ['name', 'email'],
        },
      },
    ];
  }

  let platformConfig: PlatformConfig = {
    platformName: 'MEETLE',
    supportEmail: 'support@meetle.app',
    appBaseUrl: '',
    maintenanceMode: false,
    maintenanceMessage: 'Scheduled platform maintenance is in progress. Please check back shortly.',
    allowPublicSignup: true,
    requireMfaGlobal: false,
    enforceStrongPasswords: true,
    sessionTtlHours: 12,
    otpExpiryMinutes: 10,
    defaultPlan: 'business',
    defaultTimezone: 'UTC',
    livePollingSeconds: 8,
    auditRetentionDays: 90,
    features: {
      customEmbeds: true,
      guestInvites: true,
      calendarIcs: true,
      autoLinkProvisioning: true,
    },
    enabledBindings: {
      ms_teams: true,
      zoom: true,
      google_meet: true,
      webex: true,
      aws_ses_smtp: true,
      email_webhook: true,
    },
    updatedAt: nowIso,
  };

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
    if (!projectBoardsByTenant.has(tenantId)) {
      const boardId = `brd-${tenantId}-main`;
      const now = new Date().toISOString();
      const plusDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
      const colBacklog = `${boardId}-backlog`;
      const colTodo = `${boardId}-todo`;
      const colProgress = `${boardId}-progress`;
      const colReview = `${boardId}-review`;
      const colDone = `${boardId}-done`;
      const starterBoard: ProjectBoard = {
        id: boardId,
        tenantId,
        name: 'Workspace Operations',
        description: 'Track client launches, meeting follow-ups, and team deliverables in one board.',
        accentColor: '#1a9e6a',
        columns: [
          { id: colBacklog, title: 'Backlog', order: 0, color: '#64748b' },
          { id: colTodo, title: 'To do', order: 1, color: '#3b82f6' },
          { id: colProgress, title: 'In progress', order: 2, wipLimit: 3, color: '#d97706' },
          { id: colReview, title: 'In review', order: 3, color: '#8b5cf6' },
          { id: colDone, title: 'Done', order: 4, color: '#1a9e6a' },
        ],
        createdAt: now,
        updatedAt: now,
      };
      projectBoardsByTenant.set(tenantId, new Map([[starterBoard.id, starterBoard]]));

      const starterCards: ProjectCard[] = [
        {
          id: `crd-${tenantId}-1`,
          tenantId,
          boardId,
          columnId: colTodo,
          order: 0,
          title: 'Finalize onboarding deck for upcoming client calls',
          description: 'Align agenda slides, pricing tier comparison, and post-call booking link.',
          priority: 'high',
          color: '#3b82f6',
          labels: ['Client', 'Sales'],
          labelColors: { Client: '#2563eb', Sales: '#0d9488' },
          dueDate: plusDays(2),
          checklist: [
            { id: `chk-${tenantId}-1`, text: 'Update Q1 case study metrics', done: true },
            { id: `chk-${tenantId}-2`, text: 'Add embed link to final slide', done: false },
            { id: `chk-${tenantId}-3`, text: 'Share draft with team lead', done: false },
          ],
          comments: [],
          archived: false,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: `crd-${tenantId}-2`,
          tenantId,
          boardId,
          columnId: colProgress,
          order: 0,
          title: 'Review weekly meeting availability & buffer policy',
          description: 'Ensure focus blocks and minimum notice windows match the team calendar.',
          priority: 'medium',
          color: '#d97706',
          labels: ['Operations'],
          labelColors: { Operations: '#d97706' },
          dueDate: plusDays(4),
          checklist: [
            { id: `chk-${tenantId}-4`, text: 'Verify Mon–Fri hours', done: true },
            { id: `chk-${tenantId}-5`, text: 'Block upcoming holiday dates', done: false },
          ],
          comments: [],
          archived: false,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: `crd-${tenantId}-3`,
          tenantId,
          boardId,
          columnId: colBacklog,
          order: 0,
          title: 'Set up branded email templates for webinar reminders',
          description: 'Customize subject lines and test mobile rendering before sending invites.',
          priority: 'low',
          color: '#64748b',
          labels: ['Email', 'Marketing'],
          labelColors: { Email: '#4f46e5', Marketing: '#e11d48' },
          dueDate: plusDays(9),
          checklist: [],
          comments: [],
          archived: false,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: `crd-${tenantId}-4`,
          tenantId,
          boardId,
          columnId: colReview,
          order: 0,
          title: 'Audit workspace roles & 2FA adoption',
          description: 'Confirm every admin account has Email OTP two-factor authentication enabled.',
          priority: 'urgent',
          color: '#e11d48',
          labels: ['Security'],
          labelColors: { Security: '#e11d48' },
          dueDate: plusDays(1),
          checklist: [
            { id: `chk-${tenantId}-6`, text: 'Export member roster', done: true },
            { id: `chk-${tenantId}-7`, text: 'Verify org admin MFA status', done: true },
          ],
          comments: [],
          archived: false,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: `crd-${tenantId}-5`,
          tenantId,
          boardId,
          columnId: colDone,
          order: 0,
          title: 'Publish public booking page & share link',
          description: 'Booking link is live with instant video link provisioning enabled.',
          priority: 'medium',
          color: '#1a9e6a',
          labels: ['Launch'],
          labelColors: { Launch: '#1a9e6a' },
          dueDate: plusDays(-1),
          checklist: [{ id: `chk-${tenantId}-8`, text: 'Test booking confirmation flow', done: true }],
          comments: [],
          archived: false,
          createdAt: now,
          updatedAt: now,
        },
      ];
      projectCardsByTenant.set(tenantId, new Map(starterCards.map((c) => [c.id, c])));
    }
    if (!leadStageColorsByTenant.has(tenantId)) {
      leadStageColorsByTenant.set(tenantId, { ...DEFAULT_LEAD_STAGE_COLORS });
    }
    if (!leadsByTenant.has(tenantId)) {
      const now = new Date().toISOString();
      const plusDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
      const starterLeads: Lead[] = [
        {
          id: `lead-${tenantId}-1`,
          tenantId,
          name: 'Elena Navarro',
          email: 'elena@northstarlabs.io',
          phone: '+1 415 555 0148',
          company: 'Northstar Labs',
          title: 'VP Operations',
          stage: 'qualified',
          source: 'booking',
          value: 14500,
          currency: 'USD',
          score: 84,
          color: '#0d9488',
          tags: ['Enterprise', 'Q1'],
          nextFollowUp: plusDays(1),
          notes: 'Interested in multi-team scheduling and branded email confirmations.',
          activities: [
            {
              id: `act-${tenantId}-1`,
              type: 'meeting',
              text: 'Completed initial discovery call; requested pricing breakdown.',
              authorName: 'Workspace',
              createdAt: now,
            },
          ],
          createdAt: now,
          updatedAt: now,
        },
        {
          id: `lead-${tenantId}-2`,
          tenantId,
          name: 'Marcus Chen',
          email: 'marcus.chen@vergecloud.com',
          company: 'Verge Cloud',
          title: 'Head of Support',
          stage: 'proposal',
          source: 'referral',
          value: 28000,
          currency: 'USD',
          score: 91,
          color: '#d97706',
          tags: ['Annual', 'SSO'],
          nextFollowUp: plusDays(2),
          notes: 'Proposal shared for 40 seats with SSO and audit exports.',
          activities: [
            {
              id: `act-${tenantId}-2`,
              type: 'email',
              text: 'Sent annual enterprise proposal and security overview.',
              authorName: 'Workspace',
              createdAt: now,
            },
          ],
          createdAt: now,
          updatedAt: now,
        },
        {
          id: `lead-${tenantId}-3`,
          tenantId,
          name: 'Priya Nair',
          email: 'priya@brightlinehq.co',
          company: 'Brightline Studio',
          title: 'Founder',
          stage: 'new',
          source: 'website',
          value: 6200,
          currency: 'USD',
          score: 62,
          color: '#3b82f6',
          tags: ['Inbound'],
          nextFollowUp: plusDays(0),
          notes: 'Booked through public link looking for Google Meet + CRM workflow.',
          activities: [],
          createdAt: now,
          updatedAt: now,
        },
        {
          id: `lead-${tenantId}-4`,
          tenantId,
          name: 'David Lindholm',
          email: 'david@fjordhealth.org',
          company: 'Fjord Health',
          title: 'IT Director',
          stage: 'contacted',
          source: 'outbound',
          value: 19500,
          currency: 'USD',
          score: 71,
          color: '#8b5cf6',
          tags: ['Healthcare'],
          nextFollowUp: plusDays(3),
          notes: 'Follow up on Email OTP 2FA compliance checklist.',
          activities: [],
          createdAt: now,
          updatedAt: now,
        },
        {
          id: `lead-${tenantId}-5`,
          tenantId,
          name: 'Sofia Alvarez',
          email: 'sofia@solstice.agency',
          company: 'Solstice Agency',
          title: 'Managing Partner',
          stage: 'won',
          source: 'event',
          value: 12000,
          currency: 'USD',
          score: 96,
          color: '#1a9e6a',
          tags: ['Signed', 'Client'],
          notes: 'Signed Business plan; onboarding scheduled.',
          activities: [
            {
              id: `act-${tenantId}-3`,
              type: 'stage_change',
              text: 'Marked deal as Won after kickoff confirmation.',
              authorName: 'Workspace',
              createdAt: now,
            },
          ],
          createdAt: now,
          updatedAt: now,
        },
      ];
      leadsByTenant.set(tenantId, new Map(starterLeads.map((l) => [l.id, l])));
    }
    if (!mcpConfigByTenant.has(tenantId)) {
      mcpConfigByTenant.set(tenantId, {
        enabled: true,
        endpointPath: '/api/mcp',
        allowWrites: true,
        rateLimitPerMin: 60,
        tools: createDefaultMcpTools(),
      });
    }
    if (!mcpTokensByTenant.has(tenantId)) {
      mcpTokensByTenant.set(tenantId, []);
    }
    if (!mcpExternalServersByTenant.has(tenantId)) {
      mcpExternalServersByTenant.set(tenantId, []);
    }
    if (!mcpLogsByTenant.has(tenantId)) {
      mcpLogsByTenant.set(tenantId, []);
    }
    if (!emailSettingsByTenant.has(tenantId)) {
      const wsName = tenants.get(tenantId)?.name || 'MEETLE';
      emailSettingsByTenant.set(tenantId, createDefaultEmailSettings(wsName));
    }
    if (!emailTemplatesByTenant.has(tenantId)) {
      const starters = createStarterEmailTemplates(tenantId);
      emailTemplatesByTenant.set(tenantId, new Map(starters.map((t) => [t.id, t])));
    }
    if (!emailMessagesByTenant.has(tenantId)) {
      const wsName = tenants.get(tenantId)?.name || 'MEETLE';
      const starters = createStarterEmailMessages(tenantId, wsName);
      emailMessagesByTenant.set(tenantId, new Map(starters.map((m) => [m.id, m])));
    }
    if (!emailCampaignsByTenant.has(tenantId)) {
      emailCampaignsByTenant.set(tenantId, new Map());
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

    // Brute-force protection for password login (max 10 failures per key per 15 min)
    canAttemptLogin(key: string): boolean {
      const clean = key.trim().toLowerCase();
      const windowStart = Date.now() - 15 * 60_000;
      const recent = (loginRateWindow.get(clean) || []).filter((ts) => ts > windowStart);
      if (recent.length > 0) loginRateWindow.set(clean, recent);
      else loginRateWindow.delete(clean);
      return recent.length < 10;
    },

    recordLoginFailure(key: string): void {
      const clean = key.trim().toLowerCase();
      const now = Date.now();
      const windowStart = now - 15 * 60_000;
      const recent = (loginRateWindow.get(clean) || []).filter((ts) => ts > windowStart);
      recent.push(now);
      loginRateWindow.set(clean, recent);
    },

    clearLoginFailures(key: string): void {
      loginRateWindow.delete(key.trim().toLowerCase());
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

    getPlatformConfig(): PlatformConfig {
      return structuredClone(platformConfig);
    },

    updatePlatformConfig(patch: {
      platformName?: string;
      supportEmail?: string;
      appBaseUrl?: string;
      maintenanceMode?: boolean;
      maintenanceMessage?: string;
      allowPublicSignup?: boolean;
      requireMfaGlobal?: boolean;
      enforceStrongPasswords?: boolean;
      sessionTtlHours?: number;
      otpExpiryMinutes?: number;
      defaultPlan?: Tenant['plan'];
      defaultTimezone?: string;
      livePollingSeconds?: number;
      auditRetentionDays?: number;
      features?: Partial<PlatformConfig['features']>;
      enabledBindings?: Partial<PlatformConfig['enabledBindings']>;
    }): PlatformConfig {
      platformConfig = {
        ...platformConfig,
        ...patch,
        features: {
          ...platformConfig.features,
          ...(patch.features || {}),
        },
        enabledBindings: {
          ...platformConfig.enabledBindings,
          ...(patch.enabledBindings || {}),
        },
        updatedAt: new Date().toISOString(),
      };
      return structuredClone(platformConfig);
    },

    deleteUser(userId: string): boolean {
      const user = users.get(userId);
      if (!user) return false;
      users.delete(userId);
      usersByEmail.delete(user.email.toLowerCase());
      for (const [mid, m] of memberships.entries()) {
        if (m.userId === userId) {
          memberships.delete(mid);
        }
      }
      return true;
    },

    // ---- Project Management (Kanban Boards & Cards) ----
    listProjectBoards(tenantId: string): ProjectBoard[] {
      ensureTenantBuckets(tenantId);
      return Array.from(projectBoardsByTenant.get(tenantId)!.values())
        .map((b) => structuredClone(b))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },

    listProjectCards(tenantId: string, boardId?: string): ProjectCard[] {
      ensureTenantBuckets(tenantId);
      return Array.from(projectCardsByTenant.get(tenantId)!.values())
        .filter((c) => (!boardId ? true : c.boardId === boardId))
        .map((c) => structuredClone(c))
        .sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt));
    },

    createProjectBoard(
      tenantId: string,
      input: {
        name: string;
        description?: string;
        accentColor?: string;
        columns?: Array<{ title: string; wipLimit?: number; color?: string }>;
      },
    ): ProjectBoard {
      ensureTenantBuckets(tenantId);
      const now = new Date().toISOString();
      const boardId = randomId('brd');
      const cols = (input.columns && input.columns.length > 0
        ? input.columns
        : [
            { title: 'To do', color: '#3b82f6' },
            { title: 'In progress', wipLimit: 3, color: '#d97706' },
            { title: 'In review', color: '#8b5cf6' },
            { title: 'Done', color: '#1a9e6a' },
          ]
      ).map((col, idx) => ({
        id: randomId('col'),
        title: col.title.trim() || `List ${idx + 1}`,
        order: idx,
        wipLimit: col.wipLimit && col.wipLimit > 0 ? Math.floor(col.wipLimit) : undefined,
        color: col.color || '#64748b',
      }));

      const board: ProjectBoard = {
        id: boardId,
        tenantId,
        name: input.name.trim(),
        description: (input.description || '').trim(),
        accentColor: input.accentColor || '#1a9e6a',
        columns: cols,
        createdAt: now,
        updatedAt: now,
      };
      projectBoardsByTenant.get(tenantId)!.set(board.id, board);
      return structuredClone(board);
    },

    updateProjectBoard(
      tenantId: string,
      boardId: string,
      patch: { name?: string; description?: string; accentColor?: string; columns?: ProjectColumn[] },
    ): ProjectBoard | null {
      ensureTenantBuckets(tenantId);
      const bMap = projectBoardsByTenant.get(tenantId)!;
      const existing = bMap.get(boardId);
      if (!existing) return null;
      const nextColumns = patch.columns
        ? patch.columns.map((c, idx) => ({
            id: c.id || randomId('col'),
            title: c.title.trim() || `List ${idx + 1}`,
            order: idx,
            wipLimit: c.wipLimit && c.wipLimit > 0 ? Math.floor(c.wipLimit) : undefined,
            color: c.color || '#64748b',
          }))
        : existing.columns;

      const updated: ProjectBoard = {
        ...existing,
        name: patch.name !== undefined ? patch.name.trim() || existing.name : existing.name,
        description: patch.description !== undefined ? patch.description.trim() : existing.description,
        accentColor: patch.accentColor !== undefined ? patch.accentColor || undefined : existing.accentColor,
        columns: nextColumns,
        updatedAt: new Date().toISOString(),
      };
      bMap.set(boardId, updated);
      return structuredClone(updated);
    },

    deleteProjectBoard(tenantId: string, boardId: string): boolean {
      ensureTenantBuckets(tenantId);
      const deleted = projectBoardsByTenant.get(tenantId)!.delete(boardId);
      if (deleted) {
        const cMap = projectCardsByTenant.get(tenantId)!;
        for (const [cid, card] of cMap.entries()) {
          if (card.boardId === boardId) cMap.delete(cid);
        }
      }
      return deleted;
    },

    createProjectCard(
      tenantId: string,
      input: {
        boardId: string;
        columnId: string;
        title: string;
        description?: string;
        priority?: ProjectPriority;
        color?: string;
        labels?: string[];
        labelColors?: Record<string, string>;
        assigneeId?: string;
        assigneeName?: string;
        dueDate?: string;
        linkedBookingId?: string;
        linkedLeadId?: string;
        checklist?: Array<{ id?: string; text: string; done?: boolean }>;
      },
    ): ProjectCard | null {
      ensureTenantBuckets(tenantId);
      const board = projectBoardsByTenant.get(tenantId)!.get(input.boardId);
      if (!board) return null;
      const colExists = board.columns.some((c) => c.id === input.columnId);
      const targetColumnId = colExists ? input.columnId : board.columns[0]?.id;
      if (!targetColumnId) return null;
      const cMap = projectCardsByTenant.get(tenantId)!;
      const maxOrder = Array.from(cMap.values())
        .filter((c) => c.boardId === input.boardId && c.columnId === targetColumnId)
        .reduce((max, c) => Math.max(max, c.order), -1);
      const now = new Date().toISOString();
      const card: ProjectCard = {
        id: randomId('crd'),
        tenantId,
        boardId: input.boardId,
        columnId: targetColumnId,
        order: maxOrder + 1,
        title: input.title.trim(),
        description: (input.description || '').trim(),
        priority: input.priority || 'medium',
        color: input.color || undefined,
        labels: (input.labels || []).map((l) => l.trim()).filter(Boolean).slice(0, 8),
        labelColors: input.labelColors ? { ...input.labelColors } : undefined,
        assigneeId: input.assigneeId || undefined,
        assigneeName: input.assigneeName || undefined,
        dueDate: input.dueDate || undefined,
        checklist: (input.checklist || [])
          .filter((item) => item.text && item.text.trim())
          .map((item) => ({
            id: item.id || randomId('chk'),
            text: item.text.trim(),
            done: Boolean(item.done),
          })),
        comments: [],
        linkedBookingId: input.linkedBookingId || undefined,
        linkedLeadId: input.linkedLeadId || undefined,
        archived: false,
        createdAt: now,
        updatedAt: now,
      };
      cMap.set(card.id, card);
      return structuredClone(card);
    },

    updateProjectCard(
      tenantId: string,
      cardId: string,
      patch: Partial<
        Pick<
          ProjectCard,
          | 'columnId'
          | 'order'
          | 'title'
          | 'description'
          | 'priority'
          | 'color'
          | 'labels'
          | 'labelColors'
          | 'assigneeId'
          | 'assigneeName'
          | 'dueDate'
          | 'checklist'
          | 'linkedBookingId'
          | 'linkedLeadId'
          | 'archived'
        >
      >,
    ): ProjectCard | null {
      ensureTenantBuckets(tenantId);
      const cMap = projectCardsByTenant.get(tenantId)!;
      const existing = cMap.get(cardId);
      if (!existing) return null;
      const updated: ProjectCard = {
        ...existing,
        ...patch,
        id: existing.id,
        tenantId: existing.tenantId,
        boardId: existing.boardId,
        title: patch.title !== undefined ? patch.title.trim() || existing.title : existing.title,
        labels: patch.labels !== undefined
          ? patch.labels.map((l) => l.trim()).filter(Boolean).slice(0, 8)
          : existing.labels,
        labelColors: patch.labelColors !== undefined ? { ...patch.labelColors } : existing.labelColors,
        checklist: patch.checklist !== undefined
          ? patch.checklist
              .filter((item) => item.text && item.text.trim())
              .map((item) => ({
                id: item.id || randomId('chk'),
                text: item.text.trim(),
                done: Boolean(item.done),
              }))
          : existing.checklist,
        updatedAt: new Date().toISOString(),
      };
      cMap.set(cardId, updated);
      return structuredClone(updated);
    },

    moveProjectCard(
      tenantId: string,
      input: { cardId: string; toColumnId: string; toIndex?: number },
    ): ProjectCard[] | null {
      ensureTenantBuckets(tenantId);
      const cMap = projectCardsByTenant.get(tenantId)!;
      const card = cMap.get(input.cardId);
      if (!card) return null;
      const board = projectBoardsByTenant.get(tenantId)!.get(card.boardId);
      if (!board || !board.columns.some((c) => c.id === input.toColumnId)) return null;

      const siblings = Array.from(cMap.values())
        .filter(
          (c) =>
            c.boardId === card.boardId &&
            c.columnId === input.toColumnId &&
            c.id !== card.id &&
            !c.archived,
        )
        .sort((a, b) => a.order - b.order);

      const insertAt =
        input.toIndex === undefined
          ? siblings.length
          : Math.max(0, Math.min(siblings.length, Math.floor(input.toIndex)));

      const moved: ProjectCard = {
        ...card,
        columnId: input.toColumnId,
        updatedAt: new Date().toISOString(),
      };
      siblings.splice(insertAt, 0, moved);
      siblings.forEach((c, idx) => {
        cMap.set(c.id, { ...c, order: idx });
      });

      if (card.columnId !== input.toColumnId) {
        const fromSiblings = Array.from(cMap.values())
          .filter((c) => c.boardId === card.boardId && c.columnId === card.columnId && !c.archived)
          .sort((a, b) => a.order - b.order);
        fromSiblings.forEach((c, idx) => {
          cMap.set(c.id, { ...c, order: idx });
        });
      }

      return this.listProjectCards(tenantId, card.boardId);
    },

    addProjectCardComment(
      tenantId: string,
      cardId: string,
      comment: { authorId?: string; authorName: string; authorEmail: string; text: string },
    ): ProjectCard | null {
      ensureTenantBuckets(tenantId);
      const cMap = projectCardsByTenant.get(tenantId)!;
      const existing = cMap.get(cardId);
      if (!existing) return null;
      const entry: ProjectComment = {
        id: randomId('cmt'),
        authorId: comment.authorId,
        authorName: comment.authorName,
        authorEmail: comment.authorEmail,
        text: comment.text.trim(),
        createdAt: new Date().toISOString(),
      };
      const updated: ProjectCard = {
        ...existing,
        comments: [...existing.comments, entry],
        updatedAt: entry.createdAt,
      };
      cMap.set(cardId, updated);
      return structuredClone(updated);
    },

    deleteProjectCard(tenantId: string, cardId: string): boolean {
      ensureTenantBuckets(tenantId);
      return projectCardsByTenant.get(tenantId)!.delete(cardId);
    },

    // ---- Leads CRM Pipeline ----
    listLeads(tenantId: string): Lead[] {
      ensureTenantBuckets(tenantId);
      return Array.from(leadsByTenant.get(tenantId)!.values())
        .map((l) => structuredClone(l))
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    },

    getLeadStageColors(tenantId: string): Record<LeadStage, string> {
      ensureTenantBuckets(tenantId);
      return { ...leadStageColorsByTenant.get(tenantId)! };
    },

    updateLeadStageColors(
      tenantId: string,
      patch: Partial<Record<LeadStage, string>>,
    ): Record<LeadStage, string> {
      ensureTenantBuckets(tenantId);
      const current = leadStageColorsByTenant.get(tenantId)!;
      const next = { ...current, ...patch };
      leadStageColorsByTenant.set(tenantId, next);
      return { ...next };
    },

    createLead(
      tenantId: string,
      input: {
        name: string;
        email: string;
        phone?: string;
        company?: string;
        title?: string;
        stage?: LeadStage;
        source?: LeadSource;
        value?: number;
        currency?: string;
        score?: number;
        color?: string;
        ownerId?: string;
        ownerName?: string;
        tags?: string[];
        nextFollowUp?: string;
        linkedBookingId?: string;
        notes?: string;
      },
    ): Lead {
      ensureTenantBuckets(tenantId);
      const now = new Date().toISOString();
      const stage: LeadStage = input.stage || 'new';
      const colors = leadStageColorsByTenant.get(tenantId)!;
      const lead: Lead = {
        id: randomId('lead'),
        tenantId,
        name: input.name.trim(),
        email: input.email.trim().toLowerCase(),
        phone: input.phone?.trim() || undefined,
        company: (input.company || '').trim(),
        title: input.title?.trim() || undefined,
        stage,
        source: input.source || 'other',
        value: Number.isFinite(input.value) && (input.value ?? 0) >= 0 ? Math.round(input.value!) : 0,
        currency: (input.currency || 'USD').toUpperCase().slice(0, 6),
        score: Number.isFinite(input.score) ? Math.max(0, Math.min(100, Math.round(input.score!))) : 50,
        color: input.color || colors[stage],
        ownerId: input.ownerId || undefined,
        ownerName: input.ownerName || undefined,
        tags: (input.tags || []).map((t) => t.trim()).filter(Boolean).slice(0, 8),
        nextFollowUp: input.nextFollowUp || undefined,
        linkedBookingId: input.linkedBookingId || undefined,
        notes: (input.notes || '').trim(),
        activities: [],
        createdAt: now,
        updatedAt: now,
      };
      leadsByTenant.get(tenantId)!.set(lead.id, lead);
      return structuredClone(lead);
    },

    updateLead(
      tenantId: string,
      leadId: string,
      patch: Partial<
        Pick<
          Lead,
          | 'name'
          | 'email'
          | 'phone'
          | 'company'
          | 'title'
          | 'stage'
          | 'source'
          | 'value'
          | 'currency'
          | 'score'
          | 'color'
          | 'ownerId'
          | 'ownerName'
          | 'tags'
          | 'nextFollowUp'
          | 'linkedBookingId'
          | 'notes'
        >
      >,
      actorName?: string,
    ): Lead | null {
      ensureTenantBuckets(tenantId);
      const map = leadsByTenant.get(tenantId)!;
      const existing = map.get(leadId);
      if (!existing) return null;
      const now = new Date().toISOString();
      const activities = [...existing.activities];
      if (patch.stage && patch.stage !== existing.stage) {
        activities.push({
          id: randomId('act'),
          type: 'stage_change',
          text: `Moved stage from ${existing.stage} to ${patch.stage}.`,
          authorName: actorName || 'Workspace',
          createdAt: now,
        });
      }
      const updated: Lead = {
        ...existing,
        ...patch,
        id: existing.id,
        tenantId: existing.tenantId,
        name: patch.name !== undefined ? patch.name.trim() || existing.name : existing.name,
        email: patch.email !== undefined ? patch.email.trim().toLowerCase() || existing.email : existing.email,
        value: patch.value !== undefined && Number.isFinite(patch.value) ? Math.max(0, Math.round(patch.value)) : existing.value,
        score: patch.score !== undefined && Number.isFinite(patch.score) ? Math.max(0, Math.min(100, Math.round(patch.score))) : existing.score,
        tags: patch.tags !== undefined ? patch.tags.map((t) => t.trim()).filter(Boolean).slice(0, 8) : existing.tags,
        activities,
        updatedAt: now,
      };
      map.set(leadId, updated);
      return structuredClone(updated);
    },

    addLeadActivity(
      tenantId: string,
      leadId: string,
      entry: { type: LeadActivity['type']; text: string; authorName: string },
    ): Lead | null {
      ensureTenantBuckets(tenantId);
      const map = leadsByTenant.get(tenantId)!;
      const existing = map.get(leadId);
      if (!existing) return null;
      const activity: LeadActivity = {
        id: randomId('act'),
        type: entry.type,
        text: entry.text.trim(),
        authorName: entry.authorName,
        createdAt: new Date().toISOString(),
      };
      const updated: Lead = {
        ...existing,
        activities: [...existing.activities, activity],
        updatedAt: activity.createdAt,
      };
      map.set(leadId, updated);
      return structuredClone(updated);
    },

    deleteLead(tenantId: string, leadId: string): boolean {
      ensureTenantBuckets(tenantId);
      return leadsByTenant.get(tenantId)!.delete(leadId);
    },

    importLeadsFromBookings(tenantId: string, ownerName?: string): { created: Lead[]; skipped: number } {
      ensureTenantBuckets(tenantId);
      const existingEmails = new Set(
        Array.from(leadsByTenant.get(tenantId)!.values()).map((l) => l.email.toLowerCase()),
      );
      const bookings = Array.from(bookingsByTenant.get(tenantId)!.values());
      const created: Lead[] = [];
      let skipped = 0;
      for (const b of bookings) {
        const email = (b.email || '').trim().toLowerCase();
        if (!email || existingEmails.has(email)) {
          skipped += 1;
          continue;
        }
        existingEmails.add(email);
        const lead = this.createLead(tenantId, {
          name: b.name || email,
          email,
          phone: b.phone,
          company: b.company || '',
          stage: 'new',
          source: 'booking',
          value: 0,
          score: 65,
          ownerName,
          linkedBookingId: b.id,
          nextFollowUp: b.date,
          notes: `Imported from booking: ${b.eventTitle} on ${b.date} at ${b.time}.`,
        });
        created.push(lead);
      }
      return { created, skipped };
    },

    // ---- AI Assistant & MCP Integration Store ----
    getMcpConfig(tenantId: string): McpServerConfig {
      ensureTenantBuckets(tenantId);
      return structuredClone(mcpConfigByTenant.get(tenantId)!);
    },

    updateMcpConfig(
      tenantId: string,
      patch: {
        enabled?: boolean;
        allowWrites?: boolean;
        rateLimitPerMin?: number;
        toolToggles?: Record<string, boolean>;
      },
    ): McpServerConfig {
      ensureTenantBuckets(tenantId);
      const current = mcpConfigByTenant.get(tenantId)!;
      const next: McpServerConfig = {
        ...current,
        enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
        allowWrites: patch.allowWrites !== undefined ? Boolean(patch.allowWrites) : current.allowWrites,
        rateLimitPerMin:
          patch.rateLimitPerMin !== undefined && Number.isFinite(patch.rateLimitPerMin)
            ? Math.max(10, Math.min(600, Math.round(patch.rateLimitPerMin)))
            : current.rateLimitPerMin,
        tools: current.tools.map((t) => ({
          ...t,
          enabled:
            patch.toolToggles && patch.toolToggles[t.id] !== undefined
              ? Boolean(patch.toolToggles[t.id])
              : t.enabled,
        })),
      };
      mcpConfigByTenant.set(tenantId, next);
      return structuredClone(next);
    },

    listMcpTokens(tenantId: string): McpApiToken[] {
      ensureTenantBuckets(tenantId);
      return mcpTokensByTenant.get(tenantId)!.map(({ tokenHash: _hash, ...safe }) => ({ ...safe }));
    },

    createMcpTokenRecord(
      tenantId: string,
      input: { name: string; prefix: string; tokenHash: string; scopes: Array<'read' | 'write'>; createdByEmail: string },
    ): McpApiToken {
      ensureTenantBuckets(tenantId);
      const record: McpApiToken & { tokenHash: string } = {
        id: randomId('mcpt'),
        name: input.name.trim(),
        prefix: input.prefix,
        tokenHash: input.tokenHash,
        scopes: input.scopes.length ? input.scopes : ['read'],
        createdByEmail: input.createdByEmail,
        createdAt: new Date().toISOString(),
      };
      mcpTokensByTenant.get(tenantId)!.unshift(record);
      const { tokenHash: _omit, ...safe } = record;
      return safe;
    },

    findMcpTokenByHash(tokenHash: string): { tenantId: string; token: McpApiToken } | null {
      for (const [tenantId, list] of mcpTokensByTenant.entries()) {
        const hit = list.find((t) => t.tokenHash === tokenHash && !t.revokedAt);
        if (hit) {
          hit.lastUsedAt = new Date().toISOString();
          const { tokenHash: _omit, ...safe } = hit;
          return { tenantId, token: { ...safe } };
        }
      }
      return null;
    },

    revokeMcpToken(tenantId: string, tokenId: string): boolean {
      ensureTenantBuckets(tenantId);
      const list = mcpTokensByTenant.get(tenantId)!;
      const found = list.find((t) => t.id === tokenId);
      if (!found) return false;
      found.revokedAt = new Date().toISOString();
      return true;
    },

    listMcpExternalServers(tenantId: string): McpExternalServer[] {
      ensureTenantBuckets(tenantId);
      return structuredClone(mcpExternalServersByTenant.get(tenantId)!);
    },

    addMcpExternalServer(
      tenantId: string,
      input: { name: string; url: string; transport: 'http' | 'sse'; description?: string },
    ): McpExternalServer {
      ensureTenantBuckets(tenantId);
      const entry: McpExternalServer = {
        id: randomId('mcps'),
        name: input.name.trim(),
        url: input.url.trim(),
        transport: input.transport,
        description: input.description?.trim() || undefined,
        enabled: true,
        status: 'untested',
        createdAt: new Date().toISOString(),
      };
      mcpExternalServersByTenant.get(tenantId)!.unshift(entry);
      return structuredClone(entry);
    },

    updateMcpExternalServer(
      tenantId: string,
      serverId: string,
      patch: Partial<Pick<McpExternalServer, 'name' | 'enabled' | 'status' | 'lastCheckedAt' | 'description'>>,
    ): McpExternalServer | null {
      ensureTenantBuckets(tenantId);
      const list = mcpExternalServersByTenant.get(tenantId)!;
      const idx = list.findIndex((s) => s.id === serverId);
      if (idx === -1) return null;
      list[idx] = { ...list[idx], ...patch };
      return structuredClone(list[idx]);
    },

    deleteMcpExternalServer(tenantId: string, serverId: string): boolean {
      ensureTenantBuckets(tenantId);
      const list = mcpExternalServersByTenant.get(tenantId)!;
      const idx = list.findIndex((s) => s.id === serverId);
      if (idx === -1) return false;
      list.splice(idx, 1);
      return true;
    },

    logMcpEvent(
      tenantId: string,
      entry: Omit<McpLogEntry, 'id' | 'createdAt'>,
    ): McpLogEntry {
      ensureTenantBuckets(tenantId);
      const record: McpLogEntry = {
        id: randomId('mcpl'),
        ...entry,
        createdAt: new Date().toISOString(),
      };
      const logs = mcpLogsByTenant.get(tenantId)!;
      logs.unshift(record);
      if (logs.length > 100) logs.length = 100;
      return record;
    },

    listMcpLogs(tenantId: string, limit = 50): McpLogEntry[] {
      ensureTenantBuckets(tenantId);
      return structuredClone(mcpLogsByTenant.get(tenantId)!.slice(0, limit));
    },

    // ---- Email Platform & Campaign Blasting Store ----
    getEmailSettings(tenantId: string): EmailPlatformSettings {
      ensureTenantBuckets(tenantId);
      return structuredClone(emailSettingsByTenant.get(tenantId)!);
    },

    updateEmailSettings(
      tenantId: string,
      patch: Partial<EmailPlatformSettings>,
    ): EmailPlatformSettings {
      ensureTenantBuckets(tenantId);
      const current = emailSettingsByTenant.get(tenantId)!;
      const next: EmailPlatformSettings = {
        ...current,
        ...patch,
        defaultBatchSize:
          patch.defaultBatchSize !== undefined && Number.isFinite(patch.defaultBatchSize)
            ? Math.max(1, Math.min(100, Math.round(patch.defaultBatchSize)))
            : current.defaultBatchSize,
        batchDelayMs:
          patch.batchDelayMs !== undefined && Number.isFinite(patch.batchDelayMs)
            ? Math.max(0, Math.min(5000, Math.round(patch.batchDelayMs)))
            : current.batchDelayMs,
        dailySendCap:
          patch.dailySendCap !== undefined && Number.isFinite(patch.dailySendCap)
            ? Math.max(10, Math.min(50_000, Math.round(patch.dailySendCap)))
            : current.dailySendCap,
        suppressedEmails: Array.isArray(patch.suppressedEmails)
          ? Array.from(new Set(patch.suppressedEmails.map((e) => e.trim().toLowerCase()).filter(Boolean))).slice(0, 5000)
          : current.suppressedEmails,
        updatedAt: new Date().toISOString(),
      };
      emailSettingsByTenant.set(tenantId, next);
      return structuredClone(next);
    },

    listEmailMessages(tenantId: string): EmailMessage[] {
      ensureTenantBuckets(tenantId);
      return Array.from(emailMessagesByTenant.get(tenantId)!.values())
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((m) => structuredClone(m));
    },

    getEmailMessage(tenantId: string, id: string): EmailMessage | null {
      ensureTenantBuckets(tenantId);
      const item = emailMessagesByTenant.get(tenantId)!.get(id);
      return item ? structuredClone(item) : null;
    },

    createEmailMessage(
      tenantId: string,
      input: Omit<EmailMessage, 'id' | 'tenantId' | 'createdAt' | 'updatedAt'> & { id?: string },
    ): EmailMessage {
      ensureTenantBuckets(tenantId);
      const now = new Date().toISOString();
      const record: EmailMessage = {
        ...input,
        id: input.id || randomId('em'),
        tenantId,
        threadId: input.threadId || randomId('thr'),
        createdAt: now,
        updatedAt: now,
      };
      emailMessagesByTenant.get(tenantId)!.set(record.id, record);
      return structuredClone(record);
    },

    updateEmailMessage(
      tenantId: string,
      id: string,
      patch: Partial<
        Pick<
          EmailMessage,
          | 'folder'
          | 'read'
          | 'starred'
          | 'labels'
          | 'status'
          | 'deliveryMode'
          | 'errorMessage'
          | 'scheduledAt'
          | 'sentAt'
          | 'subject'
          | 'htmlBody'
          | 'textBody'
        >
      >,
    ): EmailMessage | null {
      ensureTenantBuckets(tenantId);
      const map = emailMessagesByTenant.get(tenantId)!;
      const existing = map.get(id);
      if (!existing) return null;
      const updated: EmailMessage = {
        ...existing,
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      map.set(id, updated);
      return structuredClone(updated);
    },

    deleteEmailMessage(tenantId: string, id: string): boolean {
      ensureTenantBuckets(tenantId);
      return emailMessagesByTenant.get(tenantId)!.delete(id);
    },

    listEmailTemplates(tenantId: string): EmailTemplate[] {
      ensureTenantBuckets(tenantId);
      return Array.from(emailTemplatesByTenant.get(tenantId)!.values())
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((t) => structuredClone(t));
    },

    getEmailTemplate(tenantId: string, id: string): EmailTemplate | null {
      ensureTenantBuckets(tenantId);
      const item = emailTemplatesByTenant.get(tenantId)!.get(id);
      return item ? structuredClone(item) : null;
    },

    createEmailTemplate(
      tenantId: string,
      input: {
        name: string;
        category: EmailTemplateCategory;
        subject: string;
        preheader?: string;
        htmlBody: string;
        textBody?: string;
        accentColor?: string;
        updatedByName?: string;
      },
    ): EmailTemplate {
      ensureTenantBuckets(tenantId);
      const now = new Date().toISOString();
      const tpl: EmailTemplate = {
        id: randomId('tpl'),
        tenantId,
        name: input.name.trim(),
        category: input.category,
        subject: input.subject.trim(),
        preheader: (input.preheader || '').trim(),
        htmlBody: input.htmlBody,
        textBody: input.textBody || '',
        accentColor: input.accentColor || '#1a9e6a',
        isSystem: false,
        updatedByName: input.updatedByName,
        createdAt: now,
        updatedAt: now,
      };
      emailTemplatesByTenant.get(tenantId)!.set(tpl.id, tpl);
      return structuredClone(tpl);
    },

    updateEmailTemplate(
      tenantId: string,
      id: string,
      patch: Partial<
        Pick<EmailTemplate, 'name' | 'category' | 'subject' | 'preheader' | 'htmlBody' | 'textBody' | 'accentColor' | 'updatedByName'>
      >,
    ): EmailTemplate | null {
      ensureTenantBuckets(tenantId);
      const map = emailTemplatesByTenant.get(tenantId)!;
      const existing = map.get(id);
      if (!existing) return null;
      const updated: EmailTemplate = {
        ...existing,
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      map.set(id, updated);
      return structuredClone(updated);
    },

    deleteEmailTemplate(tenantId: string, id: string): boolean {
      ensureTenantBuckets(tenantId);
      return emailTemplatesByTenant.get(tenantId)!.delete(id);
    },

    listEmailCampaigns(tenantId: string): EmailCampaign[] {
      ensureTenantBuckets(tenantId);
      return Array.from(emailCampaignsByTenant.get(tenantId)!.values())
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((c) => structuredClone(c));
    },

    getEmailCampaign(tenantId: string, id: string): EmailCampaign | null {
      ensureTenantBuckets(tenantId);
      const item = emailCampaignsByTenant.get(tenantId)!.get(id);
      return item ? structuredClone(item) : null;
    },

    createEmailCampaign(
      tenantId: string,
      input: {
        name: string;
        subject: string;
        preheader?: string;
        fromName: string;
        replyTo: string;
        templateId?: string;
        htmlBody: string;
        textBody: string;
        audienceType: CampaignAudienceType;
        audienceStage?: LeadStage;
        recipients: CampaignRecipient[];
        scheduledAt?: string;
        batchSize: number;
        delayMs: number;
        includeUnsubscribe: boolean;
        createdByEmail: string;
      },
    ): EmailCampaign {
      ensureTenantBuckets(tenantId);
      const now = new Date().toISOString();
      const campaign: EmailCampaign = {
        id: randomId('cmp'),
        tenantId,
        name: input.name.trim(),
        subject: input.subject.trim(),
        preheader: (input.preheader || '').trim(),
        fromName: input.fromName.trim(),
        replyTo: input.replyTo.trim(),
        templateId: input.templateId,
        htmlBody: input.htmlBody,
        textBody: input.textBody,
        audienceType: input.audienceType,
        audienceStage: input.audienceStage,
        recipients: input.recipients,
        status: input.scheduledAt ? 'scheduled' : 'draft',
        scheduledAt: input.scheduledAt,
        batchSize: Math.max(1, Math.min(100, input.batchSize)),
        delayMs: Math.max(0, Math.min(5000, input.delayMs)),
        includeUnsubscribe: input.includeUnsubscribe,
        stats: computeCampaignStats(input.recipients),
        createdByEmail: input.createdByEmail,
        createdAt: now,
        updatedAt: now,
      };
      emailCampaignsByTenant.get(tenantId)!.set(campaign.id, campaign);
      return structuredClone(campaign);
    },

    updateEmailCampaign(
      tenantId: string,
      id: string,
      patch: Partial<Omit<EmailCampaign, 'id' | 'tenantId' | 'createdAt' | 'createdByEmail'>>,
    ): EmailCampaign | null {
      ensureTenantBuckets(tenantId);
      const map = emailCampaignsByTenant.get(tenantId)!;
      const existing = map.get(id);
      if (!existing) return null;
      const recipients = patch.recipients ?? existing.recipients;
      const updated: EmailCampaign = {
        ...existing,
        ...patch,
        recipients,
        stats: computeCampaignStats(recipients),
        updatedAt: new Date().toISOString(),
      };
      map.set(id, updated);
      return structuredClone(updated);
    },

    deleteEmailCampaign(tenantId: string, id: string): boolean {
      ensureTenantBuckets(tenantId);
      return emailCampaignsByTenant.get(tenantId)!.delete(id);
    },

    listAllTenantIdsForEmailScheduler(): string[] {
      return Array.from(emailMessagesByTenant.keys());
    },

    resolveCampaignRecipients(
      tenantId: string,
      audienceType: CampaignAudienceType,
      audienceStage?: LeadStage,
      manual?: Array<{ email: string; name?: string; company?: string }>,
    ): CampaignRecipient[] {
      ensureTenantBuckets(tenantId);
      const settings = emailSettingsByTenant.get(tenantId)!;
      const suppressed = new Set(settings.suppressedEmails.map((e) => e.toLowerCase()));
      const seen = new Set<string>();
      const out: CampaignRecipient[] = [];

      const push = (emailRaw: string, name?: string, company?: string) => {
        const email = emailRaw.trim().toLowerCase();
        if (!email || seen.has(email)) return;
        seen.add(email);
        out.push({
          email,
          name: name?.trim() || undefined,
          company: company?.trim() || undefined,
          status: suppressed.has(email) ? 'suppressed' : 'pending',
        });
      };

      if (audienceType === 'leads_all' || audienceType === 'leads_stage') {
        const leads = Array.from(leadsByTenant.get(tenantId)!.values());
        for (const l of leads) {
          if (audienceType === 'leads_stage' && audienceStage && l.stage !== audienceStage) continue;
          push(l.email, l.name, l.company);
        }
      } else if (audienceType === 'bookings') {
        const bookings = Array.from(bookingsByTenant.get(tenantId)!.values());
        for (const b of bookings) {
          push(b.email, b.name, b.company);
        }
      } else if (Array.isArray(manual)) {
        for (const m of manual) {
          push(m.email, m.name, m.company);
        }
      }
      return out.slice(0, 1000);
    },

    countOutboundSentToday(tenantId: string): number {
      ensureTenantBuckets(tenantId);
      const todayPrefix = new Date().toISOString().slice(0, 10);
      let count = 0;
      for (const m of emailMessagesByTenant.get(tenantId)!.values()) {
        if (m.direction === 'outbound' && m.status === 'sent' && (m.sentAt || m.createdAt).startsWith(todayPrefix)) {
          count += Math.max(1, m.to.length);
        }
      }
      return count;
    },

    countMessagesInFolder(tenantId: string, folder: EmailFolder): number {
      ensureTenantBuckets(tenantId);
      let n = 0;
      for (const m of emailMessagesByTenant.get(tenantId)!.values()) {
        if (m.folder === folder) n += 1;
      }
      return n;
    },
  };
}

export type EnterpriseStore = ReturnType<typeof createEnterpriseStore>;
