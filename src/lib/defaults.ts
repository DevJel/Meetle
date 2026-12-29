import type {
  DayAvailability,
  EventType,
  PlatformId,
  ProviderConfig,
  Settings,
  StoredSettingsPayload,
} from '../types/meetle.ts';

export const DEFAULT_TIMEZONES = [
  'Asia/Manila',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
  'Europe/London',
  'Europe/Paris',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'UTC',
];

export const EVENT_COLORS = [
  '#0c7a5c',
  '#5B5FC7',
  '#2563eb',
  '#9333ea',
  '#db2777',
  '#ea580c',
  '#0891b2',
  '#111827',
];

export const DEFAULT_EVENT_TYPES: EventType[] = [
  {
    id: 'ev-quick',
    localKey: 'ev-quick',
    title: '15 Min Quick Call',
    duration: 15,
    description: 'A short, focused check-in. Bring one question and leave with a clear next step.',
    location: 'ms_teams',
    allowedPlatforms: ['ms_teams', 'zoom', 'google_meet', 'slack', 'phone'],
    color: '#0c7a5c',
    price: 'Free',
    active: true,
    slug: '15-min-quick-call',
    question: 'What would you like to cover?',
  },
  {
    id: 'ev-consult',
    localKey: 'ev-consult',
    title: '30 Min Consultation',
    duration: 30,
    description:
      "Talk through your project, goals and timeline — and whether we're a good fit to work together.",
    location: 'zoom',
    allowedPlatforms: ['zoom', 'ms_teams', 'google_meet', 'webex', 'jitsi'],
    color: '#2563eb',
    price: 'Free',
    active: true,
    slug: '30-min-consultation',
    question: 'Tell me a little about your project',
  },
  {
    id: 'ev-deep',
    localKey: 'ev-deep',
    title: '60 Min Deep Dive / Interview',
    duration: 60,
    description:
      'A full hour for interviews, technical deep dives, and detailed planning. Come prepared.',
    location: 'google_meet',
    allowedPlatforms: ['google_meet', 'ms_teams', 'zoom', 'webex', 'discord', 'in_person'],
    color: '#9333ea',
    price: '₱2,500',
    active: true,
    slug: '60-min-deep-dive-interview',
    question: 'Anything I should review beforehand?',
  },
];

export const DEFAULT_HOURS: DayAvailability[] = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
].map((day, index) => ({
  day,
  on: index < 5,
  start: '09:00',
  end: '17:00',
}));

export const DEFAULT_PROVIDERS: Record<PlatformId, ProviderConfig> = {
  ms_teams: { connected: true, account: 'jelvan@meetle.onmicrosoft.com', autoLink: true },
  zoom: { connected: true, account: 'jelvan@meetle.app', autoLink: true },
  google_meet: { connected: true, account: 'jelvan@meetle.app', autoLink: true },
  webex: { connected: false, account: '', autoLink: true },
  jitsi: { connected: true, account: 'meetle-room', autoLink: true },
  slack: { connected: false, account: 'meetle.slack.com', autoLink: true },
  discord: { connected: false, account: 'meetle-community', autoLink: true },
  phone: { connected: false, account: '', autoLink: false },
  in_person: { connected: false, account: '', autoLink: false },
  custom: { connected: false, account: '', autoLink: false },
};

export const DEFAULT_SETTINGS: Settings = {
  profile: {
    name: 'Jelvan Ricolcol',
    initials: 'JR',
    handle: 'jelvan',
    tagline: 'Meet, in a click.',
    bio: 'I help teams and founders turn ideas into shipped products. Pick a time and platform below — your meeting link is generated automatically.',
    email: 'jelvan@meetle.app',
  },
  defaultProvider: 'ms_teams',
  autoGenerateLinks: true,
  allowGuestPlatformChoice: true,
  providers: DEFAULT_PROVIDERS,
  gcalSync: true,
  outlookSync: true,
  remind24: true,
  remind1: true,
  buffer: 10,
  minNotice: 4,
  maxPerDay: 6,
};

export const DEFAULT_TIMEZONE = 'Asia/Manila';

export function createDefaultSettingsPayload(): StoredSettingsPayload {
  return {
    settings: structuredClone(DEFAULT_SETTINGS),
    hours: structuredClone(DEFAULT_HOURS),
    blocked: [],
    timezone: DEFAULT_TIMEZONE,
  };
}
