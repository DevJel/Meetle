import type { Role } from '../lib/rbac.ts';

export type { Role } from '../lib/rbac.ts';

export type PlatformId =
  | 'zoom'
  | 'ms_teams'
  | 'google_meet'
  | 'webex'
  | 'jitsi'
  | 'slack'
  | 'discord'
  | 'phone'
  | 'in_person'
  | 'custom';

export interface PlatformMeta {
  id: PlatformId;
  label: string;
  shortLabel: string;
  description: string;
  color: string;
  autoGenerate: boolean;
  supportsCredentials: boolean;
  supportsLiveApi: boolean;
  apiEnvKeys: string[];
  category: 'video' | 'chat' | 'offline' | 'custom';
  defaultJoinHint: string;
  accountLabel?: string;
}

export interface EventType {
  id: string;
  localKey?: string;
  recordId?: string;
  title: string;
  duration: number;
  description: string;
  location: PlatformId;
  /** Platforms guests can choose from upon scheduling */
  allowedPlatforms: PlatformId[];
  /** Optional physical address for in-person events */
  physicalAddress?: string;
  /** Optional custom meeting URL for custom events */
  customUrl?: string;
  color: string;
  price: string;
  active: boolean;
  slug: string;
  question: string;
  deleted?: boolean;
}

export interface Booking {
  id: string;
  recordId?: string;
  eventId: string;
  eventTitle: string;
  duration: number;
  color: string;
  location: PlatformId;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM (24h)
  name: string;
  email: string;
  phone?: string;
  company: string;
  notes: string;
  guests: string[];
  meetingLink: string;
  /** Backwards compatibility alias */
  zoomLink?: string;
  meetingId: string;
  passcode: string;
  meetingSource: 'live_api' | 'instant' | 'host' | 'custom' | 'none';
  meetleLink: string;
  timezone: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface DayAvailability {
  day: string;
  on: boolean;
  start: string;
  end: string;
}

export interface ProviderConfig {
  connected: boolean;
  account: string;
  autoLink: boolean;
}

export interface HostProfile {
  name: string;
  initials: string;
  handle: string;
  tagline: string;
  bio: string;
  email: string;
  title?: string;
  avatarUrl?: string;
}

export interface Settings {
  profile: HostProfile;
  defaultProvider: PlatformId;
  autoGenerateLinks: boolean;
  allowGuestPlatformChoice: boolean;
  providers: Record<PlatformId, ProviderConfig>;
  gcalSync: boolean;
  outlookSync: boolean;
  remind24: boolean;
  remind1: boolean;
  buffer: number;
  minNotice: number;
  maxPerDay: number;
}

export interface StoredSettingsPayload {
  settings: Settings;
  hours: DayAvailability[];
  blocked: string[];
  timezone: string;
}


export interface Tenant {
  id: string;
  name: string;
  slug: string;
  plan: 'starter' | 'business' | 'enterprise';
  domain?: string;
  mfaRequired: boolean;
  ssoEnforced: boolean;
  brandColor: string;
  createdAt: string;
  updatedAt: string;
}

export interface SafeUser {
  id: string;
  email: string;
  name: string;
  initials: string;
  title?: string;
  avatarUrl?: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
  status: 'active' | 'invited' | 'suspended';
  createdAt: string;
  lastLoginAt?: string;
}

export interface Membership {
  id: string;
  userId: string;
  tenantId: string;
  role: Role;
  status: 'active' | 'suspended';
  createdAt: string;
}

export interface MembershipWithTenant extends Membership {
  tenant: Tenant;
}

export interface TeamMember {
  membershipId: string;
  userId: string;
  email: string;
  name: string;
  initials: string;
  title?: string;
  avatarUrl?: string;
  role: Role;
  status: 'active' | 'suspended';
  emailVerified: boolean;
  mfaEnabled: boolean;
  lastLoginAt?: string;
  joinedAt: string;
}

export interface TeamInvite {
  id: string;
  tenantId: string;
  email: string;
  role: Role;
  invitedBy: string;
  token?: string;
  expiresAt: string;
  acceptedAt?: string;
  createdAt: string;
}

export type NotificationCategory = 'booking' | 'auth' | 'team' | 'system' | 'email';

export interface NotificationItem {
  id: string;
  tenantId: string;
  userId?: string;
  category: NotificationCategory;
  title: string;
  message: string;
  read: boolean;
  link?: string;
  createdAt: string;
}

export interface EmailOutboxItem {
  id: string;
  tenantId: string;
  to: string;
  subject: string;
  category:
    | 'otp'
    | 'booking_confirm'
    | 'booking_reschedule'
    | 'booking_cancel'
    | 'invite'
    | 'reminder'
    | 'welcome'
    | 'security'
    | 'test';
  textPreview: string;
  deliveryMode: 'aws_ses_smtp' | 'webhook' | 'preview';
  status: 'sent' | 'queued_preview' | 'failed';
  errorMessage?: string;
  createdAt: string;
}

export interface EmailTemplatePreview {
  id: string;
  label: string;
  category: EmailOutboxItem['category'];
  description: string;
  subject: string;
  html: string;
  text: string;
}

export interface AuditLogEntry {
  id: string;
  tenantId: string;
  actorUserId?: string;
  actorEmail: string;
  actorRole?: Role | 'guest' | 'system';
  action: string;
  targetType: 'auth' | 'tenant' | 'member' | 'user' | 'invite' | 'event_type' | 'booking' | 'settings' | 'email';
  targetId?: string;
  summary: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface SmtpStatus {
  configured: boolean;
  mode: 'aws_ses_smtp' | 'preview';
  host: string;
  port: number;
  secure: boolean;
  fromEmail: string;
  region: string;
}

export interface AuthSessionResponse {
  token: string;
  user: SafeUser;
  activeTenant: Tenant;
  activeRole: Role;
  memberships: MembershipWithTenant[];
  isPlatformAdmin?: boolean;
  defaultRoute?: '/platform-admin' | '/dashboard';
}

export interface PublicPlatformSettings {
  platformName: string;
  supportEmail: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  allowPublicSignup: boolean;
  features: {
    customEmbeds: boolean;
    guestInvites: boolean;
    calendarIcs: boolean;
    autoLinkProvisioning: boolean;
  };
}

export interface BootstrapResponse {
  eventTypes: EventType[];
  bookings: Booking[];
  settingsPayload: StoredSettingsPayload;
  liveProviders: Record<string, boolean>;
  storageMode?: 'memory' | 'd1' | 'kv';
  tenant?: Tenant;
  setupRequired?: boolean;
  smtpStatus?: SmtpStatus;
  unreadNotifications?: number;
  platformSettings?: PublicPlatformSettings;
}

export interface GeneratedMeeting {
  platform: PlatformId;
  link: string;
  meetingId: string;
  passcode: string;
  source: 'live_api' | 'instant' | 'host' | 'custom' | 'none';
}

export interface EnvLike {
  PORT?: string;
  APP_URL?: string;
  NODE_ENV?: string;
  SESSION_SECRET?: string;
  ALLOW_DEV_OTP_PREVIEW?: string;
  PLATFORM_ADMIN_EMAIL?: string;
  PLATFORM_ADMIN_PASSWORD?: string;
  PLATFORM_ADMIN_NAME?: string;
  AWS_REGION?: string;
  AWS_SES_SMTP_HOST?: string;
  AWS_SES_SMTP_PORT?: string;
  AWS_SES_SMTP_USER?: string;
  AWS_SES_SMTP_PASS?: string;
  AWS_SES_FROM_EMAIL?: string;
  AWS_SES_FROM_NAME?: string;
  AWS_SES_REPLY_TO?: string;
  AWS_SES_CONFIGURATION_SET?: string;
  EMAIL_WEBHOOK_URL?: string;
  EMAIL_WEBHOOK_TOKEN?: string;
  MS_TENANT_ID?: string;
  MS_CLIENT_ID?: string;
  MS_CLIENT_SECRET?: string;
  MS_ORGANIZER_USER_ID?: string;
  ZOOM_ACCOUNT_ID?: string;
  ZOOM_CLIENT_ID?: string;
  ZOOM_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REFRESH_TOKEN?: string;
  GOOGLE_CALENDAR_ID?: string;
  WEBEX_BOT_TOKEN?: string;
  [key: string]: unknown;
}

export interface PlatformUserMembership {
  membershipId: string;
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  role: Role;
  status: 'active' | 'invited' | 'suspended';
  joinedAt: string;
}

export interface PlatformUserSummary {
  id: string;
  email: string;
  name: string;
  initials: string;
  title?: string;
  avatarUrl?: string;
  status: 'active' | 'suspended';
  emailVerified: boolean;
  mfaEnabled: boolean;
  highestRole: Role;
  bookingCount: number;
  createdAt: string;
  lastLoginAt?: string;
  memberships: PlatformUserMembership[];
}

export interface PlatformTenantSummary extends Tenant {
  memberCount: number;
  bookingCount: number;
  upcomingBookingCount: number;
  eventTypeCount: number;
  activeEventTypeCount: number;
  pendingInviteCount: number;
  unreadNotifications: number;
  emailsSent: number;
  emailsFailed: number;
  emailsQueued: number;
}

export type PlatformNodeKind = 'core' | 'user' | 'tenant' | 'platform' | 'service';

export interface PlatformGraphNode {
  id: string;
  kind: PlatformNodeKind;
  label: string;
  sublabel: string;
  status: 'healthy' | 'warning' | 'critical' | 'inactive';
  role?: Role;
  metric: number;
  color: string;
  meta: Record<string, string | number | boolean>;
}

export type PlatformEdgeKind = 'membership' | 'booking' | 'service' | 'admin';

export interface PlatformGraphEdge {
  id: string;
  from: string;
  to: string;
  kind: PlatformEdgeKind;
  label: string;
  weight: number;
  active: boolean;
  color: string;
}

export interface PlatformServiceStatus {
  id: string;
  name: string;
  category: 'core' | 'security' | 'email' | 'video' | 'storage';
  status: 'healthy' | 'degraded' | 'preview';
  latencyMs: number;
  detail: string;
}

export interface PlatformActivityEntry extends AuditLogEntry {
  tenantName: string;
}

export interface PlatformTimeBucket {
  label: string;
  bookings: number;
  emails: number;
  auditEvents: number;
  loadScore: number;
}

export interface PlatformOverview {
  generatedAt: string;
  totals: {
    users: number;
    activeUsers: number;
    suspendedUsers: number;
    mfaEnabledUsers: number;
    superAdmins: number;
    orgAdmins: number;
    tenants: number;
    memberships: number;
    bookings: number;
    upcomingBookings: number;
    eventTypes: number;
    activeEventTypes: number;
    pendingInvites: number;
    unreadNotifications: number;
    emailsSent: number;
    emailsFailed: number;
    emailsQueued: number;
    auditEvents: number;
    activeBonds: number;
  };
  health: {
    score: number;
    status: 'healthy' | 'degraded' | 'warning';
    uptimeSeconds: number;
    memoryUsedMb: number;
    memoryRssMb: number;
    emailDeliveryRate: number;
    mfaAdoptionRate: number;
    activeUserRate: number;
    smtpConfigured: boolean;
    smtpMode: 'aws_ses_smtp' | 'preview';
    liveProvidersCount: number;
    totalProviders: number;
  };
  services: PlatformServiceStatus[];
  platformBreakdown: Array<{ id: PlatformId; label: string; count: number; live: boolean; color: string }>;
  roleBreakdown: Array<{ role: Role; label: string; count: number; color: string }>;
  users: PlatformUserSummary[];
  tenants: PlatformTenantSummary[];
  graph: {
    nodes: PlatformGraphNode[];
    edges: PlatformGraphEdge[];
  };
  timeSeries: PlatformTimeBucket[];
  recentActivity: PlatformActivityEntry[];
}

export interface PlatformConfig {
  platformName: string;
  supportEmail: string;
  appBaseUrl: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  allowPublicSignup: boolean;
  requireMfaGlobal: boolean;
  enforceStrongPasswords: boolean;
  sessionTtlHours: number;
  otpExpiryMinutes: number;
  defaultPlan: Tenant['plan'];
  defaultTimezone: string;
  livePollingSeconds: number;
  auditRetentionDays: number;
  features: {
    customEmbeds: boolean;
    guestInvites: boolean;
    calendarIcs: boolean;
    autoLinkProvisioning: boolean;
  };
  enabledBindings: {
    ms_teams: boolean;
    zoom: boolean;
    google_meet: boolean;
    webex: boolean;
    aws_ses_smtp: boolean;
    email_webhook: boolean;
  };
  updatedAt: string;
}

export interface PlatformBindingStatus {
  id: 'ms_teams' | 'zoom' | 'google_meet' | 'webex' | 'aws_ses_smtp' | 'email_webhook' | 'session_signing' | 'platform_admin_seed';
  name: string;
  category: 'video' | 'email' | 'security';
  description: string;
  configured: boolean;
  enabled: boolean;
  toggleKey?: keyof PlatformConfig['enabledBindings'];
  status: 'live' | 'preview' | 'missing' | 'disabled';
  envKeys: Array<{ key: string; present: boolean }>;
  callbackUrl?: string;
  detail: string;
}

export interface PlatformConfigResponse {
  config: PlatformConfig;
  bindings: PlatformBindingStatus[];
}

export interface PlatformBindingTestResult {
  bindingId: string;
  ok: boolean;
  status: 'live' | 'preview' | 'missing' | 'disabled' | 'failed';
  latencyMs: number;
  message: string;
}

export type ProjectPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface ProjectChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface ProjectComment {
  id: string;
  authorId?: string;
  authorName: string;
  authorEmail: string;
  text: string;
  createdAt: string;
}

export interface ProjectColumn {
  id: string;
  title: string;
  order: number;
  wipLimit?: number;
  color?: string;
}

export interface ProjectBoard {
  id: string;
  tenantId: string;
  name: string;
  description: string;
  accentColor?: string;
  columns: ProjectColumn[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectCard {
  id: string;
  tenantId: string;
  boardId: string;
  columnId: string;
  order: number;
  title: string;
  description: string;
  priority: ProjectPriority;
  color?: string;
  labels: string[];
  labelColors?: Record<string, string>;
  assigneeId?: string;
  assigneeName?: string;
  dueDate?: string; // YYYY-MM-DD
  checklist: ProjectChecklistItem[];
  comments: ProjectComment[];
  linkedBookingId?: string;
  linkedLeadId?: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectsSnapshot {
  boards: ProjectBoard[];
  cards: ProjectCard[];
  members: Array<{ id: string; name: string; email: string; initials: string; role: Role }>;
}

export type LeadStage = 'new' | 'contacted' | 'qualified' | 'proposal' | 'won' | 'lost';

export type LeadSource =
  | 'booking'
  | 'website'
  | 'referral'
  | 'outbound'
  | 'social'
  | 'event'
  | 'other';

export interface LeadActivity {
  id: string;
  type: 'note' | 'call' | 'email' | 'meeting' | 'stage_change';
  text: string;
  authorName: string;
  createdAt: string;
}

export interface Lead {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  phone?: string;
  company: string;
  title?: string;
  stage: LeadStage;
  source: LeadSource;
  value: number;
  currency: string;
  score: number; // 0-100
  color?: string;
  ownerId?: string;
  ownerName?: string;
  tags: string[];
  nextFollowUp?: string; // YYYY-MM-DD
  linkedBookingId?: string;
  notes: string;
  activities: LeadActivity[];
  createdAt: string;
  updatedAt: string;
}

export interface LeadsSnapshot {
  leads: Lead[];
  members: Array<{ id: string; name: string; email: string; initials: string; role: Role }>;
  stageColors: Record<LeadStage, string>;
}

export type McpToolId =
  | 'get_workspace_summary'
  | 'list_bookings'
  | 'get_availability'
  | 'list_projects'
  | 'create_project_card'
  | 'list_leads'
  | 'create_lead';

export interface McpToolConfig {
  id: McpToolId;
  name: string;
  description: string;
  category: 'workspace' | 'scheduling' | 'projects' | 'leads';
  enabled: boolean;
  readOnly: boolean;
  inputSchema: Record<string, unknown>;
}

export interface McpApiToken {
  id: string;
  name: string;
  prefix: string;
  scopes: Array<'read' | 'write'>;
  createdByEmail: string;
  createdAt: string;
  lastUsedAt?: string;
  revokedAt?: string;
}

export interface McpExternalServer {
  id: string;
  name: string;
  url: string;
  transport: 'http' | 'sse';
  description?: string;
  enabled: boolean;
  status: 'connected' | 'untested' | 'error';
  lastCheckedAt?: string;
  createdAt: string;
}

export interface McpLogEntry {
  id: string;
  direction: 'inbound' | 'assistant' | 'test';
  method: string;
  toolName?: string;
  status: 'ok' | 'error';
  latencyMs: number;
  summary: string;
  createdAt: string;
}

export interface McpServerConfig {
  enabled: boolean;
  endpointPath: string;
  allowWrites: boolean;
  rateLimitPerMin: number;
  tools: McpToolConfig[];
}

export interface McpConfigSnapshot {
  config: McpServerConfig;
  tokens: McpApiToken[];
  externalServers: McpExternalServer[];
  logs: McpLogEntry[];
}

export interface AiStatusResponse {
  configured: boolean;
  model: string;
  mcpEnabled: boolean;
  enabledToolCount: number;
}

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  toolsUsed?: string[];
  createdAt: string;
}

export interface AiChatResponse {
  reply: string;
  model: string;
  toolsUsed: string[];
  latencyMs: number;
}

// ---------------------------------------------------------------------------
// Email Platform & Campaign Blasting (AWS SES SMTP)
// ---------------------------------------------------------------------------
export type EmailFolder = 'inbox' | 'sent' | 'outbox' | 'scheduled' | 'archived' | 'trash';

export type EmailMessageStatus =
  | 'received'
  | 'sent'
  | 'queued_preview'
  | 'queued'
  | 'scheduled'
  | 'sending'
  | 'failed'
  | 'cancelled';

export interface EmailMessage {
  id: string;
  tenantId: string;
  threadId: string;
  folder: EmailFolder;
  direction: 'inbound' | 'outbound';
  fromName: string;
  fromEmail: string;
  to: string[];
  cc: string[];
  bcc: string[];
  replyTo?: string;
  subject: string;
  textBody: string;
  htmlBody: string;
  isHtml: boolean;
  read: boolean;
  starred: boolean;
  status: EmailMessageStatus;
  deliveryMode: 'aws_ses_smtp' | 'preview' | 'inbound';
  errorMessage?: string;
  scheduledAt?: string;
  sentAt?: string;
  campaignId?: string;
  templateId?: string;
  labels: string[];
  createdAt: string;
  updatedAt: string;
}

export type EmailTemplateCategory =
  | 'newsletter'
  | 'announcement'
  | 'outreach'
  | 'follow_up'
  | 'promotion'
  | 'transactional'
  | 'custom';

export interface EmailTemplate {
  id: string;
  tenantId: string;
  name: string;
  category: EmailTemplateCategory;
  subject: string;
  preheader: string;
  htmlBody: string;
  textBody: string;
  accentColor: string;
  isSystem?: boolean;
  updatedByName?: string;
  createdAt: string;
  updatedAt: string;
}

export type CampaignStatus =
  | 'draft'
  | 'scheduled'
  | 'sending'
  | 'sent'
  | 'partial'
  | 'queued_preview'
  | 'paused'
  | 'failed';

export type CampaignAudienceType = 'manual' | 'leads_all' | 'leads_stage' | 'bookings';

export interface CampaignRecipient {
  email: string;
  name?: string;
  company?: string;
  status: 'pending' | 'sent' | 'queued_preview' | 'failed' | 'suppressed';
  sentAt?: string;
  errorMessage?: string;
}

export interface EmailCampaign {
  id: string;
  tenantId: string;
  name: string;
  subject: string;
  preheader: string;
  fromName: string;
  replyTo: string;
  templateId?: string;
  htmlBody: string;
  textBody: string;
  audienceType: CampaignAudienceType;
  audienceStage?: LeadStage;
  recipients: CampaignRecipient[];
  status: CampaignStatus;
  scheduledAt?: string;
  sentAt?: string;
  batchSize: number;
  delayMs: number;
  includeUnsubscribe: boolean;
  stats: {
    total: number;
    sent: number;
    queuedPreview: number;
    failed: number;
    suppressed: number;
  };
  createdByEmail: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmailPlatformSettings {
  fromName: string;
  replyTo: string;
  defaultSignatureHtml: string;
  defaultSignatureText: string;
  includeUnsubscribeFooter: boolean;
  unsubscribeFooterText: string;
  companyAddress: string;
  defaultBatchSize: number;
  batchDelayMs: number;
  dailySendCap: number;
  sesConfigurationSet: string;
  inboundAddressHint: string;
  trackPlainTextFallback: boolean;
  suppressedEmails: string[];
  updatedAt: string;
}

export interface EmailOverviewSnapshot {
  messages: EmailMessage[];
  templates: EmailTemplate[];
  campaigns: EmailCampaign[];
  settings: EmailPlatformSettings;
  smtp: SmtpStatus;
  counts: {
    inbox: number;
    inboxUnread: number;
    sent: number;
    outbox: number;
    scheduled: number;
    draftCampaigns: number;
    activeTemplates: number;
    sentToday: number;
  };
  inboundWebhookConfigured: boolean;
  leadStages: Array<{ stage: LeadStage; count: number }>;
  bookingContactCount: number;
}

