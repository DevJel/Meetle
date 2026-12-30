import type {
  AiChatResponse,
  AiStatusResponse,
  AuditLogEntry,
  AuthSessionResponse,
  Booking,
  BootstrapResponse,
  CampaignAudienceType,
  EmailCampaign,
  EmailFolder,
  EmailMessage,
  EmailOutboxItem,
  EmailOverviewSnapshot,
  EmailPlatformSettings,
  EmailTemplate,
  EmailTemplateCategory,
  EmailTemplatePreview,
  EventType,
  GeneratedMeeting,
  Lead,
  LeadActivity,
  LeadSource,
  LeadsSnapshot,
  LeadStage,
  McpApiToken,
  McpConfigSnapshot,
  McpExternalServer,
  McpServerConfig,
  McpToolId,
  MembershipWithTenant,
  NotificationItem,
  PlatformActivityEntry,
  PlatformBindingTestResult,
  PlatformConfig,
  PlatformConfigResponse,
  PlatformId,
  PlatformOverview,
  ProjectBoard,
  ProjectCard,
  ProjectColumn,
  ProjectPriority,
  ProjectsSnapshot,
  Role,
  SafeUser,
  SmtpStatus,
  StoredSettingsPayload,
  TeamInvite,
  TeamMember,
  Tenant,
} from '../types/meetle.ts';

// Strictly in-memory session token (never stored in localStorage/sessionStorage).
let memoryBearerToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function setAuthToken(token: string | null) {
  memoryBearerToken = token;
}

export function getAuthToken(): string | null {
  return memoryBearerToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

const REQUEST_TIMEOUT_MS = 20_000;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    ...((init?.headers as Record<string, string> | undefined) ?? {}),
  };
  if (memoryBearerToken) {
    headers.Authorization = `Bearer ${memoryBearerToken}`;
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers,
      signal: init?.signal ?? controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Request timed out. Please try again.', 408);
    }
    throw new ApiError('Unable to reach the server. Check your connection and try again.', 0);
  } finally {
    window.clearTimeout(timeout);
  }

  const payload = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok || payload.error) {
    if (response.status === 401 && memoryBearerToken && !path.startsWith('/api/auth/login') && !path.startsWith('/api/auth/otp')) {
      unauthorizedHandler?.();
    }
    throw new ApiError(payload.error || `Request failed (${response.status})`, response.status);
  }
  return payload;
}

export interface LoginResult extends Partial<AuthSessionResponse> {
  otpRequired?: boolean;
  challengeId?: string;
  email?: string;
  deliveryMode?: string;
  previewOtp?: string;
}

export const api = {
  bootstrap(hostSlug?: string): Promise<BootstrapResponse> {
    const q = hostSlug ? `?host=${encodeURIComponent(hostSlug)}` : '';
    return request<BootstrapResponse>(`/api/bootstrap${q}`);
  },

  // Auth & OTP
  authStatus(): Promise<{
    setupRequired: boolean;
    smtpStatus: SmtpStatus;
    defaultTenant: Tenant;
    devOtpPreview: boolean;
  }> {
    return request('/api/auth/status');
  },

  setupAdmin(payload: {
    name: string;
    email: string;
    password: string;
    orgName: string;
    orgSlug?: string;
    mfaEnabled?: boolean;
  }): Promise<AuthSessionResponse> {
    return request<AuthSessionResponse>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  login(email: string, password: string): Promise<LoginResult> {
    return request<LoginResult>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },

  requestOtp(email: string): Promise<{
    challengeId: string;
    email: string;
    expiresInSeconds: number;
    deliveryMode: string;
    previewOtp?: string;
  }> {
    return request('/api/auth/otp/request', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  verifyOtp(challengeId: string, code: string): Promise<AuthSessionResponse> {
    return request<AuthSessionResponse>('/api/auth/otp/verify', {
      method: 'POST',
      body: JSON.stringify({ challengeId, code }),
    });
  },

  register(payload: {
    name: string;
    email: string;
    password: string;
    orgName?: string;
    inviteToken?: string;
  }): Promise<AuthSessionResponse> {
    return request<AuthSessionResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  me(): Promise<{
    user: SafeUser;
    activeTenant: Tenant;
    activeRole: Role;
    memberships: MembershipWithTenant[];
    unreadNotifications: number;
  }> {
    return request('/api/auth/me');
  },

  switchTenant(tenantId: string): Promise<AuthSessionResponse> {
    return request<AuthSessionResponse>('/api/auth/switch-tenant', {
      method: 'POST',
      body: JSON.stringify({ tenantId }),
    });
  },

  setMfa(enabled: boolean): Promise<{ user: SafeUser }> {
    return request('/api/auth/mfa', {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    });
  },

  updateProfile(payload: {
    name?: string;
    title?: string;
    avatarUrl?: string;
    handle?: string;
    tagline?: string;
    bio?: string;
  }): Promise<{ user: SafeUser; settingsPayload?: StoredSettingsPayload }> {
    return request('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  logout(): Promise<{ ok: boolean }> {
    return request('/api/auth/logout', { method: 'POST' });
  },

  requestPasswordReset(email: string): Promise<{
    challengeId?: string;
    deliveryMode?: string;
    previewOtp?: string;
    message: string;
  }> {
    return request('/api/auth/password/reset/request', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  confirmPasswordReset(
    challengeId: string,
    code: string,
    newPassword: string,
  ): Promise<{ ok: boolean; message: string }> {
    return request('/api/auth/password/reset/confirm', {
      method: 'POST',
      body: JSON.stringify({ challengeId, code, newPassword }),
    });
  },

  changePassword(currentPassword: string, newPassword: string): Promise<{ ok: boolean }> {
    return request('/api/auth/password/change', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },

  // Event Types & Bookings
  async createEventType(eventType: EventType): Promise<EventType> {
    const res = await request<{ eventType: EventType }>('/api/event-types', {
      method: 'POST',
      body: JSON.stringify(eventType),
    });
    return res.eventType;
  },

  async updateEventType(eventType: EventType): Promise<EventType> {
    const res = await request<{ eventType: EventType }>(
      `/api/event-types/${encodeURIComponent(eventType.id)}`,
      { method: 'PUT', body: JSON.stringify(eventType) },
    );
    return res.eventType;
  },

  async deleteEventType(id: string): Promise<void> {
    await request(`/api/event-types/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async createBooking(
    booking: Omit<Booking, 'meetingLink' | 'meetingId' | 'passcode' | 'meetingSource' | 'meetleLink'> & {
      hostSlug?: string;
    },
  ): Promise<Booking> {
    const res = await request<{ booking: Booking }>('/api/bookings', {
      method: 'POST',
      body: JSON.stringify(booking),
    });
    return res.booking;
  },

  async updateBooking(id: string, patch: Partial<Booking>): Promise<Booking> {
    const res = await request<{ booking: Booking }>(`/api/bookings/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return res.booking;
  },

  async deleteBooking(id: string): Promise<void> {
    await request(`/api/bookings/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  sendScheduleInvite(payload: {
    recipients: string[];
    recipientName?: string;
    eventId?: string;
    message?: string;
    bookingUrl?: string;
  }): Promise<{
    sent: number;
    deliveryMode: string;
    recipients: string[];
    bookingUrl: string;
  }> {
    return request('/api/invites/schedule', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  shareBookingByEmail(
    bookingId: string,
    payload: { recipients: string[]; note?: string; addAsGuests?: boolean },
  ): Promise<{
    sent: number;
    deliveryMode: string;
    booking?: Booking;
  }> {
    return request(`/api/bookings/${encodeURIComponent(bookingId)}/share`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async saveSettings(payload: StoredSettingsPayload): Promise<StoredSettingsPayload> {
    const res = await request<{ settingsPayload: StoredSettingsPayload }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    return res.settingsPayload;
  },

  async generateMeeting(params: {
    platform: PlatformId;
    title: string;
    date: string;
    time: string;
    duration: number;
    timezone: string;
  }): Promise<GeneratedMeeting> {
    const res = await request<{ meeting: GeneratedMeeting }>('/api/meetings/generate', {
      method: 'POST',
      body: JSON.stringify(params),
    });
    return res.meeting;
  },

  // Admin: Team, RBAC, Tenants, Notifications, SMTP, Audit
  adminTeam(): Promise<{ members: TeamMember[]; invites: TeamInvite[] }> {
    return request('/api/admin/team');
  },

  adminInviteMember(email: string, role: Role): Promise<{
    invite: TeamInvite;
    inviteUrl: string;
    deliveryMode: string;
  }> {
    return request('/api/admin/invites', {
      method: 'POST',
      body: JSON.stringify({ email, role }),
    });
  },

  adminRevokeInvite(id: string): Promise<{ deleted: boolean }> {
    return request(`/api/admin/invites/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  adminUpdateMemberRole(membershipId: string, role: Role): Promise<unknown> {
    return request(`/api/admin/members/${encodeURIComponent(membershipId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
  },

  adminRemoveMember(membershipId: string): Promise<{ deleted: boolean }> {
    return request(`/api/admin/members/${encodeURIComponent(membershipId)}`, {
      method: 'DELETE',
    });
  },

  adminTenants(): Promise<{ tenants: Tenant[] }> {
    return request('/api/admin/tenants');
  },

  adminCreateTenant(payload: {
    name: string;
    slug?: string;
    domain?: string;
    plan: Tenant['plan'];
    mfaRequired?: boolean;
    ssoEnforced?: boolean;
  }): Promise<{ tenant: Tenant }> {
    return request('/api/admin/tenants', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  adminUpdateCurrentTenant(patch: Partial<Tenant>): Promise<{ tenant: Tenant }> {
    return request('/api/admin/tenants/current', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  adminNotifications(): Promise<{ notifications: NotificationItem[]; unreadCount: number }> {
    return request('/api/admin/notifications');
  },

  adminMarkNotificationRead(id: string): Promise<{ unreadCount: number }> {
    return request(`/api/admin/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
    });
  },

  adminMarkAllNotificationsRead(): Promise<{ updated: number; unreadCount: number }> {
    return request('/api/admin/notifications/read-all', { method: 'POST' });
  },

  adminEmailOutbox(): Promise<{ smtpStatus: SmtpStatus; outbox: EmailOutboxItem[] }> {
    return request('/api/admin/email-outbox');
  },

  adminEmailTemplates(): Promise<{ templates: EmailTemplatePreview[] }> {
    return request('/api/admin/email-templates');
  },

  adminSendTestEmail(to: string): Promise<{
    delivered: boolean;
    deliveryMode: string;
    status: string;
    errorMessage?: string;
    smtpStatus: SmtpStatus;
  }> {
    return request('/api/admin/email/test', {
      method: 'POST',
      body: JSON.stringify({ to }),
    });
  },

  adminAuditLogs(): Promise<{ logs: AuditLogEntry[] }> {
    return request('/api/admin/audit-logs');
  },

  // Global Super Admin — Platform Admin APIs
  platformOverview(): Promise<PlatformOverview> {
    return request('/api/platform/overview');
  },

  platformUpdateUser(
    userId: string,
    patch: { status?: 'active' | 'suspended'; mfaEnabled?: boolean; emailVerified?: boolean },
  ): Promise<{ user: SafeUser }> {
    return request(`/api/platform/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  platformUpdateUserRole(
    userId: string,
    tenantId: string,
    role: Role,
  ): Promise<{ ok: boolean }> {
    return request(`/api/platform/users/${encodeURIComponent(userId)}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ tenantId, role }),
    });
  },

  platformUpdateTenant(
    tenantId: string,
    patch: { name?: string; plan?: Tenant['plan']; mfaRequired?: boolean; ssoEnforced?: boolean },
  ): Promise<{ tenant: Tenant }> {
    return request(`/api/platform/tenants/${encodeURIComponent(tenantId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  platformActivity(): Promise<{ activity: PlatformActivityEntry[] }> {
    return request('/api/platform/activity');
  },

  platformConfig(): Promise<PlatformConfigResponse> {
    return request('/api/platform/config');
  },

  platformSaveConfig(patch: Partial<PlatformConfig>): Promise<PlatformConfigResponse> {
    return request('/api/platform/config', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  },

  platformTestBinding(bindingId: string): Promise<PlatformBindingTestResult> {
    return request('/api/platform/bindings/test', {
      method: 'POST',
      body: JSON.stringify({ bindingId }),
    });
  },

  platformCreateTenant(payload: {
    name: string;
    slug?: string;
    domain?: string;
    plan?: Tenant['plan'];
    mfaRequired?: boolean;
    ssoEnforced?: boolean;
  }): Promise<{ tenant: Tenant }> {
    return request('/api/platform/tenants', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  platformDeleteUser(userId: string): Promise<{ deleted: boolean; id: string }> {
    return request(`/api/platform/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    });
  },

  // Project Management (Kanban Boards & Cards)
  projectsOverview(): Promise<ProjectsSnapshot> {
    return request('/api/projects');
  },

  createProjectBoard(payload: {
    name: string;
    description?: string;
    accentColor?: string;
    columns?: Array<{ title: string; wipLimit?: number; color?: string }>;
  }): Promise<{ board: ProjectBoard }> {
    return request('/api/projects/boards', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateProjectBoard(
    boardId: string,
    patch: { name?: string; description?: string; accentColor?: string; columns?: ProjectColumn[] },
  ): Promise<{ board: ProjectBoard }> {
    return request(`/api/projects/boards/${encodeURIComponent(boardId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  deleteProjectBoard(boardId: string): Promise<{ deleted: boolean }> {
    return request(`/api/projects/boards/${encodeURIComponent(boardId)}`, {
      method: 'DELETE',
    });
  },

  createProjectCard(payload: {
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
  }): Promise<{ card: ProjectCard }> {
    return request('/api/projects/cards', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateProjectCard(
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
  ): Promise<{ card: ProjectCard }> {
    return request(`/api/projects/cards/${encodeURIComponent(cardId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  moveProjectCard(payload: {
    cardId: string;
    toColumnId: string;
    toIndex?: number;
  }): Promise<{ cards: ProjectCard[] }> {
    return request('/api/projects/cards/move', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  addProjectCardComment(cardId: string, text: string): Promise<{ card: ProjectCard }> {
    return request(`/api/projects/cards/${encodeURIComponent(cardId)}/comments`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
  },

  deleteProjectCard(cardId: string): Promise<{ deleted: boolean }> {
    return request(`/api/projects/cards/${encodeURIComponent(cardId)}`, {
      method: 'DELETE',
    });
  },

  // Leads CRM Pipeline
  leadsOverview(): Promise<LeadsSnapshot> {
    return request('/api/leads');
  },

  updateLeadStageColors(
    patch: Partial<Record<LeadStage, string>>,
  ): Promise<{ stageColors: Record<LeadStage, string> }> {
    return request('/api/leads/stage-colors', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  createLead(payload: {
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
  }): Promise<{ lead: Lead }> {
    return request('/api/leads', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateLead(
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
  ): Promise<{ lead: Lead }> {
    return request(`/api/leads/${encodeURIComponent(leadId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  addLeadActivity(
    leadId: string,
    payload: { type: LeadActivity['type']; text: string },
  ): Promise<{ lead: Lead }> {
    return request(`/api/leads/${encodeURIComponent(leadId)}/activities`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  importLeadsFromBookings(): Promise<{ created: Lead[]; skipped: number }> {
    return request('/api/leads/import-from-bookings', { method: 'POST' });
  },

  deleteLead(leadId: string): Promise<{ deleted: boolean }> {
    return request(`/api/leads/${encodeURIComponent(leadId)}`, { method: 'DELETE' });
  },

  // AI Assistant & MCP Integration
  aiStatus(): Promise<AiStatusResponse> {
    return request('/api/ai/status');
  },

  aiChat(payload: {
    prompt: string;
    history?: Array<{ role: 'user' | 'assistant'; text: string }>;
    enabledTools?: McpToolId[];
  }): Promise<AiChatResponse> {
    return request('/api/ai/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  mcpConfig(): Promise<McpConfigSnapshot> {
    return request('/api/mcp/config');
  },

  updateMcpConfig(patch: {
    enabled?: boolean;
    allowWrites?: boolean;
    rateLimitPerMin?: number;
    toolToggles?: Record<string, boolean>;
  }): Promise<{ config: McpServerConfig }> {
    return request('/api/mcp/config', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  createMcpToken(payload: {
    name: string;
    scopes: Array<'read' | 'write'>;
  }): Promise<{ token: McpApiToken; plaintextToken: string }> {
    return request('/api/mcp/tokens', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  revokeMcpToken(tokenId: string): Promise<{ revoked: boolean }> {
    return request(`/api/mcp/tokens/${encodeURIComponent(tokenId)}`, {
      method: 'DELETE',
    });
  },

  testMcpTool(payload: {
    toolName?: string;
    arguments?: Record<string, unknown>;
  }): Promise<{ ok: boolean; data?: unknown; error?: string; latencyMs?: number; response?: unknown }> {
    return request('/api/mcp/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  addMcpExternalServer(payload: {
    name: string;
    url: string;
    transport: 'http' | 'sse';
    description?: string;
  }): Promise<{ server: McpExternalServer }> {
    return request('/api/mcp/servers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateMcpExternalServer(
    serverId: string,
    patch: Partial<Pick<McpExternalServer, 'enabled' | 'name' | 'description'>>,
  ): Promise<{ server: McpExternalServer }> {
    return request(`/api/mcp/servers/${encodeURIComponent(serverId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  deleteMcpExternalServer(serverId: string): Promise<{ deleted: boolean }> {
    return request(`/api/mcp/servers/${encodeURIComponent(serverId)}`, {
      method: 'DELETE',
    });
  },

  // Email Platform & Campaign Blasting (AWS SES SMTP)
  emailOverview(): Promise<EmailOverviewSnapshot> {
    return request('/api/email/overview');
  },

  sendEmailMessage(payload: {
    to: string[];
    cc?: string[];
    bcc?: string[];
    subject: string;
    htmlBody?: string;
    textBody?: string;
    isHtml?: boolean;
    replyTo?: string;
    threadId?: string;
    scheduledAt?: string;
    templateId?: string;
    labels?: string[];
  }): Promise<{ message: EmailMessage }> {
    return request('/api/email/messages', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateEmailMessage(
    id: string,
    patch: Partial<Pick<EmailMessage, 'read' | 'starred' | 'folder' | 'labels' | 'scheduledAt' | 'subject' | 'htmlBody' | 'textBody'>>,
  ): Promise<{ message: EmailMessage }> {
    return request(`/api/email/messages/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  retryEmailMessage(id: string): Promise<{ message: EmailMessage }> {
    return request(`/api/email/messages/${encodeURIComponent(id)}/retry`, {
      method: 'POST',
    });
  },

  deleteEmailMessage(id: string): Promise<{ deleted: boolean }> {
    return request(`/api/email/messages/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  createEmailTemplate(payload: {
    name: string;
    category: EmailTemplateCategory;
    subject: string;
    preheader?: string;
    htmlBody: string;
    textBody?: string;
    accentColor?: string;
  }): Promise<{ template: EmailTemplate }> {
    return request('/api/email/templates', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateEmailTemplate(
    id: string,
    patch: Partial<Pick<EmailTemplate, 'name' | 'category' | 'subject' | 'preheader' | 'htmlBody' | 'textBody' | 'accentColor'>>,
  ): Promise<{ template: EmailTemplate }> {
    return request(`/api/email/templates/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  deleteEmailTemplate(id: string): Promise<{ deleted: boolean }> {
    return request(`/api/email/templates/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  createEmailCampaign(payload: {
    name: string;
    subject: string;
    preheader?: string;
    fromName?: string;
    replyTo?: string;
    templateId?: string;
    htmlBody: string;
    textBody?: string;
    audienceType: CampaignAudienceType;
    audienceStage?: LeadStage;
    manualRecipients?: Array<{ email: string; name?: string; company?: string }>;
    scheduledAt?: string;
    batchSize?: number;
    delayMs?: number;
    includeUnsubscribe?: boolean;
  }): Promise<{ campaign: EmailCampaign }> {
    return request('/api/email/campaigns', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateEmailCampaign(
    id: string,
    patch: {
      name?: string;
      subject?: string;
      preheader?: string;
      fromName?: string;
      replyTo?: string;
      templateId?: string;
      htmlBody?: string;
      textBody?: string;
      audienceType?: CampaignAudienceType;
      audienceStage?: LeadStage;
      manualRecipients?: Array<{ email: string; name?: string; company?: string }>;
      scheduledAt?: string | null;
      batchSize?: number;
      delayMs?: number;
      includeUnsubscribe?: boolean;
      status?: EmailCampaign['status'];
    },
  ): Promise<{ campaign: EmailCampaign }> {
    return request(`/api/email/campaigns/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  sendEmailCampaign(id: string): Promise<{ campaign: EmailCampaign }> {
    return request(`/api/email/campaigns/${encodeURIComponent(id)}/send`, {
      method: 'POST',
    });
  },

  sendEmailCampaignTest(
    id: string,
    toEmail: string,
  ): Promise<{ delivered: boolean; status: string; errorMessage?: string }> {
    return request(`/api/email/campaigns/${encodeURIComponent(id)}/test`, {
      method: 'POST',
      body: JSON.stringify({ toEmail }),
    });
  },

  deleteEmailCampaign(id: string): Promise<{ deleted: boolean }> {
    return request(`/api/email/campaigns/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  updateEmailSettings(
    patch: Partial<EmailPlatformSettings>,
  ): Promise<{ settings: EmailPlatformSettings }> {
    return request('/api/email/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  verifyEmailSmtp(toEmail?: string): Promise<{
    configured: boolean;
    delivered: boolean;
    status: string;
    host: string;
    port: number;
    region: string;
    errorMessage?: string;
  }> {
    return request('/api/email/settings/test-smtp', {
      method: 'POST',
      body: JSON.stringify({ toEmail }),
    });
  },

  moveEmailFolder(id: string, folder: EmailFolder): Promise<{ message: EmailMessage }> {
    return request(`/api/email/messages/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ folder }),
    });
  },
};

export function copyText(text: string): boolean {
  if (navigator.clipboard && window.isSecureContext) {
    void navigator.clipboard.writeText(text).catch(() => undefined);
    return true;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(textarea);
  return ok;
}
