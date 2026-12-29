import type { PlatformId, PlatformMeta } from '../types/meetle.ts';

export const PLATFORMS: Record<PlatformId, PlatformMeta> = {
  ms_teams: {
    id: 'ms_teams',
    label: 'Microsoft Teams',
    shortLabel: 'MS Teams',
    description: 'Auto-generated Teams meeting link with ID and passcode via Microsoft Graph API.',
    color: '#5B5FC7',
    autoGenerate: true,
    supportsCredentials: true,
    supportsLiveApi: true,
    apiEnvKeys: ['MS_TENANT_ID', 'MS_CLIENT_ID', 'MS_CLIENT_SECRET', 'MS_ORGANIZER_USER_ID'],
    category: 'video',
    defaultJoinHint: 'Opens in Microsoft Teams app or browser.',
    accountLabel: 'Microsoft 365 email',
  },
  zoom: {
    id: 'zoom',
    label: 'Zoom',
    shortLabel: 'Zoom',
    description: 'Unique Zoom meeting link with Meeting ID and 6-digit passcode.',
    color: '#2D8CFF',
    autoGenerate: true,
    supportsCredentials: true,
    supportsLiveApi: true,
    apiEnvKeys: ['ZOOM_ACCOUNT_ID', 'ZOOM_CLIENT_ID', 'ZOOM_CLIENT_SECRET'],
    category: 'video',
    defaultJoinHint: 'Opens in Zoom Workplace or web client.',
    accountLabel: 'Zoom account email',
  },
  google_meet: {
    id: 'google_meet',
    label: 'Google Meet',
    shortLabel: 'Google Meet',
    description: 'Direct browser-based Google Meet room attached to Google Calendar.',
    color: '#00897B',
    autoGenerate: true,
    supportsCredentials: false,
    supportsLiveApi: true,
    apiEnvKeys: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN'],
    category: 'video',
    defaultJoinHint: 'Join directly in your browser — no install needed.',
    accountLabel: 'Google Workspace email',
  },
  webex: {
    id: 'webex',
    label: 'Cisco Webex',
    shortLabel: 'Webex',
    description: 'Enterprise-ready Webex meeting room with meeting number and passcode.',
    color: '#00A0D1',
    autoGenerate: true,
    supportsCredentials: true,
    supportsLiveApi: true,
    apiEnvKeys: ['WEBEX_BOT_TOKEN'],
    category: 'video',
    defaultJoinHint: 'Opens in Webex app or modern browser.',
    accountLabel: 'Webex account email',
  },
  jitsi: {
    id: 'jitsi',
    label: 'Jitsi Meet',
    shortLabel: 'Jitsi',
    description: 'Free, encrypted browser video room requiring zero accounts or downloads.',
    color: '#1D76BA',
    autoGenerate: true,
    supportsCredentials: false,
    supportsLiveApi: false,
    apiEnvKeys: [],
    category: 'video',
    defaultJoinHint: 'Instant encrypted room in any browser.',
    accountLabel: 'Optional room prefix',
  },
  slack: {
    id: 'slack',
    label: 'Slack Huddle',
    shortLabel: 'Slack',
    description: 'Quick audio/video huddle link for teams working in Slack.',
    color: '#4A154B',
    autoGenerate: true,
    supportsCredentials: false,
    supportsLiveApi: false,
    apiEnvKeys: [],
    category: 'chat',
    defaultJoinHint: 'Starts in your shared Slack workspace or Connect channel.',
    accountLabel: 'Slack workspace domain',
  },
  discord: {
    id: 'discord',
    label: 'Discord',
    shortLabel: 'Discord',
    description: 'Voice & screen-share invite link for communities and engineering teams.',
    color: '#5865F2',
    autoGenerate: true,
    supportsCredentials: false,
    supportsLiveApi: false,
    apiEnvKeys: [],
    category: 'chat',
    defaultJoinHint: 'Opens Discord voice channel or web client.',
    accountLabel: 'Discord server / handle',
  },
  phone: {
    id: 'phone',
    label: 'Phone Call',
    shortLabel: 'Phone',
    description: 'Direct phone call — guests can provide their number when scheduling.',
    color: '#0C7A5C',
    autoGenerate: false,
    supportsCredentials: false,
    supportsLiveApi: false,
    apiEnvKeys: [],
    category: 'offline',
    defaultJoinHint: 'Host calls the guest at the scheduled time.',
    accountLabel: 'Host callback number',
  },
  in_person: {
    id: 'in_person',
    label: 'In-person',
    shortLabel: 'In-person',
    description: 'Meet face to face at an office, cafe, or venue shared upon confirmation.',
    color: '#C99A2E',
    autoGenerate: false,
    supportsCredentials: false,
    supportsLiveApi: false,
    apiEnvKeys: [],
    category: 'offline',
    defaultJoinHint: 'Address details are sent with your confirmation.',
    accountLabel: 'Default venue / office',
  },
  custom: {
    id: 'custom',
    label: 'Custom Link',
    shortLabel: 'Custom',
    description: 'Bring any external meeting URL (Whereby, FaceTime, Riverside, etc.).',
    color: '#475569',
    autoGenerate: false,
    supportsCredentials: false,
    supportsLiveApi: false,
    apiEnvKeys: [],
    category: 'custom',
    defaultJoinHint: 'Custom room link supplied by the host.',
    accountLabel: 'Default custom URL',
  },
};

export const PLATFORM_LIST: PlatformMeta[] = Object.values(PLATFORMS);

export const VIDEO_PLATFORM_IDS: PlatformId[] = PLATFORM_LIST
  .filter((p) => p.category === 'video' || p.category === 'chat')
  .map((p) => p.id);

export const ALL_PLATFORM_IDS: PlatformId[] = PLATFORM_LIST.map((p) => p.id);

export function normalizePlatformId(value: unknown, fallback: PlatformId = 'zoom'): PlatformId {
  if (typeof value !== 'string') return fallback;
  const key = value.trim().toLowerCase();
  if (key in PLATFORMS) return key as PlatformId;
  if (key === 'microsoft teams' || key === 'ms teams' || key === 'teams' || key === 'msteams') {
    return 'ms_teams';
  }
  if (key === 'google meet' || key === 'meet' || key === 'gmeet') return 'google_meet';
  if (key === 'cisco webex' || key === 'webex') return 'webex';
  if (key === 'jitsi meet' || key === 'jitsi') return 'jitsi';
  if (key === 'slack huddle' || key === 'slack') return 'slack';
  if (key === 'discord') return 'discord';
  if (key === 'phone' || key === 'phone call') return 'phone';
  if (key === 'in-person' || key === 'in person' || key === 'inperson') return 'in_person';
  if (key === 'custom' || key === 'custom link') return 'custom';
  if (key === 'zoom') return 'zoom';
  return fallback;
}

export function getPlatformMeta(id: PlatformId | string): PlatformMeta {
  return PLATFORMS[normalizePlatformId(id)];
}

export function isHttpUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
