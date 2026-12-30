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
  AWS_REGION?: string;
  AWS_SES_SMTP_HOST?: string;
  AWS_SES_SMTP_PORT?: string;
  AWS_SES_SMTP_USER?: string;
  AWS_SES_SMTP_PASS?: string;
  AWS_SES_FROM_EMAIL?: string;
  AWS_SES_FROM_NAME?: string;
  AWS_SES_REPLY_TO?: string;
  AWS_SES_CONFIGURATION_SET?: string;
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
