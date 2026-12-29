import type {
  Booking,
  EnvLike,
  EventType,
  GeneratedMeeting,
  PlatformId,
  StoredSettingsPayload,
} from '../src/types/meetle.ts';
import {
  DEFAULT_EVENT_TYPES,
  createDefaultSettingsPayload,
} from '../src/lib/defaults.ts';
import { isHttpUrl, normalizePlatformId } from '../src/lib/platforms.ts';

// Pure Web-Standard backend module — runs identically on Node.js Express and Cloudflare Workers.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function randomDigits(length: number): string {
  const buf = new Uint8Array(length);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => String(b % 10)).join('');
}

function randomChars(length: number, alphabet: string): string {
  const buf = new Uint8Array(length);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => alphabet[b % alphabet.length]).join('');
}

export function randomId(prefix = ''): string {
  const id = typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${randomChars(10, 'abcdefghijklmnopqrstuvwxyz0123456789')}`;
  return prefix ? `${prefix}-${id}` : id;
}

export function sanitizeString(value: unknown, maxLen = 500): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function isValidEmail(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 && EMAIL_RE.test(value.trim());
}

export function sanitizeSlug(value: string): string {
  return (
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 80) || 'meeting'
  );
}

export function getConfiguredProviders(env: EnvLike): Record<string, boolean> {
  return {
    ms_teams: Boolean(
      env.MS_TENANT_ID && env.MS_CLIENT_ID && env.MS_CLIENT_SECRET && env.MS_ORGANIZER_USER_ID,
    ),
    zoom: Boolean(env.ZOOM_ACCOUNT_ID && env.ZOOM_CLIENT_ID && env.ZOOM_CLIENT_SECRET),
    google_meet: Boolean(
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REFRESH_TOKEN,
    ),
    webex: Boolean(env.WEBEX_BOT_TOKEN),
  };
}

export function generateInstantMeeting(
  platform: PlatformId,
  options?: { customUrl?: string; physicalAddress?: string; account?: string; eventTitle?: string },
): GeneratedMeeting {
  const alphaNum = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const lowerAlpha = 'abcdefghjkmnpqrstuvwxyz';

  switch (platform) {
    case 'ms_teams': {
      const code = randomDigits(12);
      const passcode = randomChars(6, alphaNum);
      const meetingUuid = randomId();
      const threadId = `19:meeting_${randomChars(24, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789')}@thread.v2`;
      return {
        platform,
        link: `https://teams.microsoft.com/l/meetup-join/${encodeURIComponent(threadId)}/0?context=${encodeURIComponent(JSON.stringify({ Tid: meetingUuid, Oid: randomId() }))}`,
        meetingId: `${code.slice(0, 3)} ${code.slice(3, 6)} ${code.slice(6, 9)} ${code.slice(9)}`,
        passcode,
        source: 'instant',
      };
    }
    case 'zoom': {
      const num = randomDigits(11);
      const pwd = randomChars(10, alphaNum);
      const passcode = randomDigits(6);
      return {
        platform,
        link: `https://zoom.us/j/${num}?pwd=${pwd}`,
        meetingId: `${num.slice(0, 3)} ${num.slice(3, 7)} ${num.slice(7)}`,
        passcode,
        source: 'instant',
      };
    }
    case 'google_meet': {
      return {
        platform,
        link: `https://meet.google.com/${randomChars(3, lowerAlpha)}-${randomChars(4, lowerAlpha)}-${randomChars(3, lowerAlpha)}`,
        meetingId: '—',
        passcode: '—',
        source: 'instant',
      };
    }
    case 'webex': {
      const num = randomDigits(11);
      const slug = sanitizeSlug(options?.eventTitle || 'meetle');
      const passcode = randomChars(8, alphaNum);
      return {
        platform,
        link: `https://meetle.webex.com/meetle/j.php?MTID=${randomChars(24, 'abcdef0123456789')}&room=${slug}`,
        meetingId: `${num.slice(0, 3)} ${num.slice(3, 7)} ${num.slice(7)}`,
        passcode,
        source: 'instant',
      };
    }
    case 'jitsi': {
      const prefix = sanitizeSlug(options?.account || 'meetle');
      const roomCode = randomChars(10, alphaNum);
      return {
        platform,
        link: `https://meet.jit.si/${prefix}-${roomCode}`,
        meetingId: `${prefix}-${roomCode}`,
        passcode: '—',
        source: 'instant',
      };
    }
    case 'slack': {
      const workspace = (options?.account || 'meetle.slack.com')
        .replace(/^https?:\/\//i, '')
        .replace(/\/.*$/, '')
        .replace(/[^a-z0-9.-]/gi, '') || 'meetle.slack.com';
      const channelId = `C${randomChars(10, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789')}`;
      return {
        platform,
        link: `https://app.slack.com/huddle/${workspace}/${channelId}`,
        meetingId: channelId,
        passcode: '—',
        source: 'instant',
      };
    }
    case 'discord': {
      const invite = randomChars(8, alphaNum);
      return {
        platform,
        link: `https://discord.gg/${invite}`,
        meetingId: invite,
        passcode: '—',
        source: 'instant',
      };
    }
    case 'phone': {
      const hostPhone = sanitizeString(options?.account, 40);
      return {
        platform,
        link: hostPhone ? `Host will call from ${hostPhone}` : 'Host will call you at the scheduled time',
        meetingId: '—',
        passcode: '—',
        source: 'host',
      };
    }
    case 'in_person': {
      const venue = sanitizeString(options?.physicalAddress || options?.account, 200);
      return {
        platform,
        link: venue || 'In person — address sent by email',
        meetingId: '—',
        passcode: '—',
        source: 'host',
      };
    }
    case 'custom': {
      const rawUrl = sanitizeString(options?.customUrl || options?.account, 500);
      if (isHttpUrl(rawUrl)) {
        return {
          platform,
          link: rawUrl,
          meetingId: '—',
          passcode: '—',
          source: 'custom',
        };
      }
      return {
        platform,
        link: 'Custom meeting link will be shared by the host',
        meetingId: '—',
        passcode: '—',
        source: 'host',
      };
    }
  }
}

async function createLiveMsTeamsMeeting(
  env: EnvLike,
  subject: string,
  startIso: string,
  endIso: string,
): Promise<GeneratedMeeting | null> {
  if (!env.MS_TENANT_ID || !env.MS_CLIENT_ID || !env.MS_CLIENT_SECRET || !env.MS_ORGANIZER_USER_ID) {
    return null;
  }
  const tokenRes = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(env.MS_TENANT_ID)}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: env.MS_CLIENT_ID,
        client_secret: env.MS_CLIENT_SECRET,
        grant_type: 'client_credentials',
        scope: 'https://graph.microsoft.com/.default',
      }),
    },
  );
  if (!tokenRes.ok) return null;
  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) return null;

  const meetingRes = await fetch(
    `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(env.MS_ORGANIZER_USER_ID)}/onlineMeetings`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        subject,
        startDateTime: startIso,
        endDateTime: endIso,
      }),
    },
  );
  if (!meetingRes.ok) return null;
  const data = (await meetingRes.json()) as {
    joinWebUrl?: string;
    joinMeetingIdSettings?: { joinMeetingId?: string; passcode?: string };
  };
  if (!data.joinWebUrl) return null;

  return {
    platform: 'ms_teams',
    link: data.joinWebUrl,
    meetingId: data.joinMeetingIdSettings?.joinMeetingId || '—',
    passcode: data.joinMeetingIdSettings?.passcode || '—',
    source: 'live_api',
  };
}

async function createLiveZoomMeeting(
  env: EnvLike,
  topic: string,
  startIso: string,
  duration: number,
  timezone: string,
): Promise<GeneratedMeeting | null> {
  if (!env.ZOOM_ACCOUNT_ID || !env.ZOOM_CLIENT_ID || !env.ZOOM_CLIENT_SECRET) {
    return null;
  }
  const basic = btoa(`${env.ZOOM_CLIENT_ID}:${env.ZOOM_CLIENT_SECRET}`);
  const tokenRes = await fetch(
    `https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(env.ZOOM_ACCOUNT_ID)}`,
    {
      method: 'POST',
      headers: { Authorization: `Basic ${basic}` },
    },
  );
  if (!tokenRes.ok) return null;
  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) return null;

  const meetingRes = await fetch('https://api.zoom.us/v2/users/me/meetings', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      topic,
      type: 2,
      start_time: startIso,
      duration,
      timezone,
      settings: { join_before_host: false, waiting_room: true },
    }),
  });
  if (!meetingRes.ok) return null;
  const data = (await meetingRes.json()) as {
    join_url?: string;
    id?: number | string;
    password?: string;
  };
  if (!data.join_url) return null;

  return {
    platform: 'zoom',
    link: data.join_url,
    meetingId: String(data.id ?? '—'),
    passcode: data.password || '—',
    source: 'live_api',
  };
}

async function createLiveWebexMeeting(
  env: EnvLike,
  title: string,
  startIso: string,
  endIso: string,
  timezone: string,
): Promise<GeneratedMeeting | null> {
  if (!env.WEBEX_BOT_TOKEN) return null;
  const res = await fetch('https://webexapis.com/v1/meetings', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.WEBEX_BOT_TOKEN}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      title,
      start: startIso,
      end: endIso,
      timezone,
    }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    webLink?: string;
    meetingNumber?: string;
    password?: string;
  };
  if (!data.webLink) return null;
  return {
    platform: 'webex',
    link: data.webLink,
    meetingId: data.meetingNumber || '—',
    passcode: data.password || '—',
    source: 'live_api',
  };
}

async function createLiveGoogleMeetMeeting(
  env: EnvLike,
  summary: string,
  startIso: string,
  endIso: string,
  timezone: string,
  attendees: string[],
): Promise<GeneratedMeeting | null> {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REFRESH_TOKEN) {
    return null;
  }
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: env.GOOGLE_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }),
  });
  if (!tokenRes.ok) return null;
  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) return null;

  const calendarId = encodeURIComponent(env.GOOGLE_CALENDAR_ID || 'primary');
  const eventRes = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events?conferenceDataVersion=1`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        summary,
        start: { dateTime: startIso, timeZone: timezone },
        end: { dateTime: endIso, timeZone: timezone },
        attendees: attendees.map((email) => ({ email })),
        conferenceData: {
          createRequest: {
            requestId: randomId('meetle'),
            conferenceSolutionKey: { type: 'hangoutsMeet' },
          },
        },
      }),
    },
  );
  if (!eventRes.ok) return null;
  const data = (await eventRes.json()) as {
    hangoutLink?: string;
    conferenceData?: { conferenceId?: string };
  };
  if (!data.hangoutLink) return null;
  return {
    platform: 'google_meet',
    link: data.hangoutLink,
    meetingId: data.conferenceData?.conferenceId || '—',
    passcode: '—',
    source: 'live_api',
  };
}

export async function provisionMeetingLink(
  env: EnvLike,
  params: {
    platform: PlatformId;
    autoGenerate: boolean;
    title: string;
    date: string;
    time: string;
    duration: number;
    timezone: string;
    guests?: string[];
    customUrl?: string;
    physicalAddress?: string;
    account?: string;
  },
): Promise<GeneratedMeeting> {
  const { platform, autoGenerate, title, date, time, duration, timezone } = params;

  if (platform === 'phone' || platform === 'in_person' || platform === 'custom') {
    return generateInstantMeeting(platform, {
      customUrl: params.customUrl,
      physicalAddress: params.physicalAddress,
      account: params.account,
      eventTitle: title,
    });
  }

  if (!autoGenerate) {
    return {
      platform,
      link: 'Link will be sent by the host before the meeting',
      meetingId: '—',
      passcode: '—',
      source: 'host',
    };
  }

  const startDate = new Date(`${date}T${time}:00`);
  const endDate = new Date(startDate.getTime() + duration * 60_000);
  const startIso = Number.isNaN(startDate.getTime()) ? new Date().toISOString() : startDate.toISOString();
  const endIso = Number.isNaN(endDate.getTime())
    ? new Date(Date.now() + duration * 60_000).toISOString()
    : endDate.toISOString();

  try {
    if (platform === 'ms_teams') {
      const live = await createLiveMsTeamsMeeting(env, title, startIso, endIso);
      if (live) return live;
    } else if (platform === 'zoom') {
      const live = await createLiveZoomMeeting(env, title, startIso, duration, timezone);
      if (live) return live;
    } else if (platform === 'webex') {
      const live = await createLiveWebexMeeting(env, title, startIso, endIso, timezone);
      if (live) return live;
    } else if (platform === 'google_meet') {
      const live = await createLiveGoogleMeetMeeting(
        env,
        title,
        startIso,
        endIso,
        timezone,
        params.guests || [],
      );
      if (live) return live;
    }
  } catch {
    // Gracefully fall back to instant generated room links when an external API call fails.
  }

  return generateInstantMeeting(platform, {
    customUrl: params.customUrl,
    physicalAddress: params.physicalAddress,
    account: params.account,
    eventTitle: title,
  });
}

export function validateEventTypePayload(raw: Record<string, unknown>, existingId?: string): { data?: EventType; error?: string } {
  const title = sanitizeString(raw.title, 120);
  if (!title) return { error: 'Event title is required' };

  const durationNum = Number(raw.duration);
  if (!Number.isFinite(durationNum) || durationNum < 5 || durationNum > 480) {
    return { error: 'Duration must be between 5 and 480 minutes' };
  }

  const location = normalizePlatformId(raw.location, 'ms_teams');
  const rawAllowed = Array.isArray(raw.allowedPlatforms)
    ? raw.allowedPlatforms.map((item) => normalizePlatformId(item, location))
    : [location];
  const allowedPlatforms = Array.from(new Set<PlatformId>([location, ...rawAllowed]));

  const customUrlRaw = sanitizeString(raw.customUrl, 500);
  if (customUrlRaw && !isHttpUrl(customUrlRaw)) {
    return { error: 'Custom meeting URL must start with https:// or http://' };
  }

  const colorRaw = sanitizeString(raw.color, 20);
  const color = /^#[0-9a-fA-F]{3,8}$/.test(colorRaw) ? colorRaw : '#0c7a5c';

  const id = existingId || sanitizeString(raw.id, 100) || randomId('ev');
  return {
    data: {
      id,
      localKey: sanitizeString(raw.localKey, 100) || id,
      title,
      duration: Math.round(durationNum),
      description: sanitizeString(raw.description, 600),
      location,
      allowedPlatforms,
      physicalAddress: sanitizeString(raw.physicalAddress, 240) || undefined,
      customUrl: customUrlRaw || undefined,
      color,
      price: sanitizeString(raw.price, 40) || 'Free',
      active: raw.active !== false,
      slug: sanitizeSlug(sanitizeString(raw.slug, 100) || title),
      question: sanitizeString(raw.question, 240),
    },
  };
}

export function validateBookingPayload(raw: Record<string, unknown>): {
  data?: Omit<Booking, 'id' | 'meetingLink' | 'meetingId' | 'passcode' | 'meetingSource' | 'meetleLink'> & {
    id?: string;
    meetingLink?: string;
    meetingId?: string;
    passcode?: string;
    meetingSource?: Booking['meetingSource'];
    meetleLink?: string;
  };
  error?: string;
} {
  const name = sanitizeString(raw.name, 120);
  if (!name) return { error: 'Guest name is required' };
  if (!isValidEmail(raw.email)) return { error: 'A valid guest email is required' };

  const date = sanitizeString(raw.date, 20);
  if (!DATE_RE.test(date)) return { error: 'Date must use YYYY-MM-DD format' };

  const time = sanitizeString(raw.time, 10);
  if (!TIME_RE.test(time)) return { error: 'Time must use HH:MM 24-hour format' };

  const durationNum = Number(raw.duration);
  const duration = Number.isFinite(durationNum) && durationNum >= 5 && durationNum <= 480
    ? Math.round(durationNum)
    : 30;

  const guests = Array.isArray(raw.guests)
    ? Array.from(new Set(raw.guests.filter(isValidEmail).map((g) => g.trim().toLowerCase()))).slice(0, 20)
    : [];

  const colorRaw = sanitizeString(raw.color, 20);
  const color = /^#[0-9a-fA-F]{3,8}$/.test(colorRaw) ? colorRaw : '#0c7a5c';

  return {
    data: {
      id: sanitizeString(raw.id, 100) || undefined,
      eventId: sanitizeString(raw.eventId, 100) || 'custom',
      eventTitle: sanitizeString(raw.eventTitle, 140) || 'Meeting',
      duration,
      color,
      location: normalizePlatformId(raw.location, 'ms_teams'),
      date,
      time,
      name,
      email: raw.email.trim().toLowerCase(),
      phone: sanitizeString(raw.phone, 40) || undefined,
      company: sanitizeString(raw.company, 140),
      notes: sanitizeString(raw.notes, 1000),
      guests,
      timezone: sanitizeString(raw.timezone, 80) || 'UTC',
      meetingLink: sanitizeString(raw.meetingLink || raw.zoomLink, 600) || undefined,
      meetingId: sanitizeString(raw.meetingId, 80) || undefined,
      passcode: sanitizeString(raw.passcode, 80) || undefined,
      meetleLink: sanitizeString(raw.meetleLink, 400) || undefined,
    },
  };
}

export interface StorageAdapter {
  mode: 'memory' | 'd1' | 'kv';
  listEventTypes(): Promise<EventType[]>;
  upsertEventType(eventType: EventType): Promise<EventType>;
  deleteEventType(id: string): Promise<boolean>;
  listBookings(): Promise<Booking[]>;
  getBooking(id: string): Promise<Booking | null>;
  upsertBooking(booking: Booking): Promise<Booking>;
  deleteBooking(id: string): Promise<boolean>;
  getSettingsPayload(): Promise<StoredSettingsPayload>;
  saveSettingsPayload(payload: StoredSettingsPayload): Promise<StoredSettingsPayload>;
}

export function createInMemoryStorage(): StorageAdapter {
  const eventTypes = new Map<string, EventType>(
    DEFAULT_EVENT_TYPES.map((e) => [e.id, structuredClone(e)]),
  );
  const bookings = new Map<string, Booking>();
  let settingsPayload: StoredSettingsPayload = createDefaultSettingsPayload();

  return {
    mode: 'memory',
    async listEventTypes() {
      return Array.from(eventTypes.values()).filter((e) => !e.deleted);
    },
    async upsertEventType(ev) {
      eventTypes.set(ev.id, structuredClone(ev));
      return ev;
    },
    async deleteEventType(id) {
      return eventTypes.delete(id);
    },
    async listBookings() {
      return Array.from(bookings.values()).sort((a, b) =>
        (a.date + a.time).localeCompare(b.date + b.time),
      );
    },
    async getBooking(id) {
      return bookings.get(id) ?? null;
    },
    async upsertBooking(booking) {
      bookings.set(booking.id, structuredClone(booking));
      return booking;
    },
    async deleteBooking(id) {
      return bookings.delete(id);
    },
    async getSettingsPayload() {
      return structuredClone(settingsPayload);
    },
    async saveSettingsPayload(payload) {
      settingsPayload = structuredClone(payload);
      return settingsPayload;
    },
  };
}
