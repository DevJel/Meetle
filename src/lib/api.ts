import type {
  AuditLogEntry,
  AuthSessionResponse,
  Booking,
  BootstrapResponse,
  EmailOutboxItem,
  EventType,
  GeneratedMeeting,
  MembershipWithTenant,
  NotificationItem,
  PlatformId,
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

export function setAuthToken(token: string | null) {
  memoryBearerToken = token;
}

export function getAuthToken(): string | null {
  return memoryBearerToken;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    ...((init?.headers as Record<string, string> | undefined) ?? {}),
  };
  if (memoryBearerToken) {
    headers.Authorization = `Bearer ${memoryBearerToken}`;
  }
  const response = await fetch(path, {
    ...init,
    headers,
  });
  const payload = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok || payload.error) {
    throw new Error(payload.error || `Request failed (${response.status})`);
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
