import { useState } from 'react';
import {
  Bell,
  Calendar,
  Code2,
  Copy,
  Download,
  Mail,
  RefreshCw,
  Save,
  Share2,
  Sliders,
  User,
  Video,
} from 'lucide-react';
import type {
  Booking,
  DayAvailability,
  EventType,
  PlatformId,
  PublicPlatformSettings,
  Settings,
} from '../types/meetle.ts';
import { getInitials } from '../lib/dates.ts';
import { PLATFORM_LIST } from '../lib/platforms.ts';
import { PlatformMonogram } from './PlatformBadge.tsx';
import { AvatarUploader } from './Avatar.tsx';
import { Toggle } from './Toggle.tsx';

type SettingsSubtab = 'profile' | 'platforms' | 'rules' | 'sharing';

const labelClass = 'mb-1.5 block text-xs font-semibold text-[var(--muted)]';
const inputClass =
  'w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-sm outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]';
const primaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] transition-opacity hover:opacity-90 active:scale-[.98] disabled:opacity-50';
const secondaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] active:scale-[.98]';

export function SettingsView({
  settings,
  eventTypes,
  bookings,
  hours,
  blocked,
  timezone,
  liveProviders,
  storageMode: _storageMode,
  features,
  saving = false,
  onChangeSettings,
  onSave,
  onCopy,
  onOpenShare,
  onToast,
}: {
  settings: Settings;
  eventTypes: EventType[];
  bookings: Booking[];
  hours: DayAvailability[];
  blocked: string[];
  timezone: string;
  liveProviders: Record<string, boolean>;
  storageMode: 'memory' | 'd1' | 'kv';
  features?: PublicPlatformSettings['features'];
  saving?: boolean;
  onChangeSettings: (next: Settings) => void;
  onSave: () => Promise<void>;
  onCopy: (text: string, message: string) => void;
  onOpenShare: (tab: 'link' | 'email' | 'embed') => void;
  onToast: (message: string) => void;
}) {
  const [subtab, setSubtab] = useState<SettingsSubtab>('profile');
  const allowGuestInvites = features?.guestInvites !== false;
  const allowCustomEmbeds = features?.customEmbeds !== false;

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://meetle.app';
  const publicUrl = `${origin}/book?host=${encodeURIComponent(settings.profile.handle)}`;
  const embedSnippet = `<iframe src="${publicUrl}&embed=1" width="100%" height="720" style="border:1px solid #e2e8e0;border-radius:16px"></iframe>`;

  const videoPlatforms = PLATFORM_LIST.filter(
    (p) => p.category === 'video' || p.category === 'chat',
  );
  const enabledCount = videoPlatforms.filter((p) => Boolean(settings.providers[p.id]?.connected)).length;

  function updateProvider(id: PlatformId, patch: Partial<Settings['providers'][PlatformId]>) {
    onChangeSettings({
      ...settings,
      providers: {
        ...settings.providers,
        [id]: {
          ...settings.providers[id],
          ...patch,
        },
      },
    });
  }

  function exportBackup() {
    const payload = {
      exportedAt: new Date().toISOString(),
      app: 'MEETLE',
      version: 2,
      eventTypes,
      bookings,
      settings,
      hours,
      blocked,
      timezone,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meetle-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    onToast('Backup JSON exported');
  }

  return (
    <section className="rise min-w-0 max-w-4xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1
            className="text-[clamp(1.65rem,2.8vw,2.1rem)] font-bold tracking-tight"
            style={{ textWrap: 'balance' }}
          >
            Settings
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Manage host details, conferencing platforms, scheduling rules, and sharing tools.
          </p>
        </div>
        <button
          type="button"
          disabled={saving}
          className={primaryBtn}
          onClick={() => void onSave()}
        >
          <Save size={15} /> {saving ? 'Saving…' : 'Save settings'}
        </button>
      </div>

      {/* Subtab Navigation */}
      <div
        role="tablist"
        aria-label="Settings sections"
        className="flex gap-1 overflow-x-auto border-b border-[var(--line)]"
      >
        {(
          [
            ['profile', 'Host Profile', User],
            ['platforms', `Meeting Platforms (${enabledCount})`, Video],
            ['rules', 'Booking Rules', Sliders],
            ['sharing', 'Share & Backup', Share2],
          ] as const
        ).map(([id, label, Icon]) => {
          const active = subtab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubtab(id)}
              className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm font-semibold transition-colors ${
                active
                  ? 'border-[var(--accent)] text-[var(--ink)]'
                  : 'border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon size={14} className={active ? 'text-[var(--accent)]' : ''} />
              {label}
            </button>
          );
        })}
      </div>

      {/* Host Profile */}
      {subtab === 'profile' && (
      <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
        <div>
          <h2 className="text-base font-bold">Host profile</h2>
          <p className="mt-0.5 text-sm text-[var(--muted)]">
            Public identity shown on your scheduling link and outgoing invites.
          </p>
        </div>
        <div className="mt-4">
          <AvatarUploader
            avatarUrl={settings.profile.avatarUrl}
            name={settings.profile.name}
            initials={settings.profile.initials}
            onChange={(avatarUrl) =>
              onChangeSettings({
                ...settings,
                profile: { ...settings.profile, avatarUrl: avatarUrl || undefined },
              })
            }
            onError={(msg) => onToast(msg)}
          />
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label className={labelClass} htmlFor="prof-name">
              Display name
            </label>
            <input
              id="prof-name"
              className={inputClass}
              value={settings.profile.name}
              onChange={(e) => {
                const name = e.target.value;
                onChangeSettings({
                  ...settings,
                  profile: {
                    ...settings.profile,
                    name,
                    initials: getInitials(name),
                  },
                });
              }}
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="prof-handle">
              Booking handle
            </label>
            <input
              id="prof-handle"
              className={`${inputClass} font-mono text-xs`}
              value={settings.profile.handle}
              onChange={(e) =>
                onChangeSettings({
                  ...settings,
                  profile: {
                    ...settings.profile,
                    handle: e.target.value.toLowerCase().replace(/[^a-z0-9-_]/g, ''),
                  },
                })
              }
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="prof-email">
              Host email
            </label>
            <input
              id="prof-email"
              type="email"
              className={inputClass}
              value={settings.profile.email}
              onChange={(e) =>
                onChangeSettings({
                  ...settings,
                  profile: { ...settings.profile, email: e.target.value },
                })
              }
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="prof-tag">
              Tagline
            </label>
            <input
              id="prof-tag"
              className={inputClass}
              value={settings.profile.tagline}
              onChange={(e) =>
                onChangeSettings({
                  ...settings,
                  profile: { ...settings.profile, tagline: e.target.value },
                })
              }
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="prof-bio">
              Bio
            </label>
            <textarea
              id="prof-bio"
              rows={2}
              className={inputClass}
              value={settings.profile.bio}
              onChange={(e) =>
                onChangeSettings({
                  ...settings,
                  profile: { ...settings.profile, bio: e.target.value },
                })
              }
            />
          </div>
        </div>
      </div>
      )}

      {/* Conferencing Platforms */}
      {subtab === 'platforms' && (
      <>
      <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-base font-bold">Meeting platforms</h2>
            <p className="mt-0.5 text-sm text-[var(--muted)] tabular-nums">
              {enabledCount} of {videoPlatforms.length} conferencing platforms enabled for guests.
            </p>
          </div>
          <div className="min-w-[200px]">
            <label className={labelClass} htmlFor="default-prov">
              Default provider
            </label>
            <select
              id="default-prov"
              className={inputClass}
              value={settings.defaultProvider}
              onChange={(e) =>
                onChangeSettings({ ...settings, defaultProvider: e.target.value as PlatformId })
              }
            >
              {PLATFORM_LIST.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-5 divide-y divide-[var(--line)]">
          {videoPlatforms.map((platform) => {
            const cfg = settings.providers[platform.id] ?? {
              connected: false,
              account: '',
              autoLink: true,
            };
            const isLiveApi = Boolean(liveProviders[platform.id]);

            return (
              <div key={platform.id} className="py-4 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-3">
                  <PlatformMonogram platform={platform.id} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2">
                      <h3 className="text-sm font-bold text-[var(--ink)]">{platform.label}</h3>
                      {isLiveApi ? (
                        <span className="text-xs font-medium text-[var(--accent)]">
                          · Direct API active
                        </span>
                      ) : platform.supportsLiveApi ? (
                        <span className="text-xs text-[var(--muted)]">· Instant link mode</span>
                      ) : null}
                    </div>
                    <p className="text-xs text-[var(--muted)]">{platform.description}</p>
                  </div>
                  <Toggle
                    on={cfg.connected}
                    label={`Connect ${platform.label}`}
                    onChange={(connected) => {
                      updateProvider(platform.id, { connected });
                      onToast(connected ? `${platform.label} enabled` : `${platform.label} paused`);
                    }}
                  />
                </div>

                {cfg.connected && (
                  <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                    <div>
                      <label className={labelClass} htmlFor={`acct-${platform.id}`}>
                        {platform.accountLabel || 'Account email / workspace'}
                      </label>
                      <input
                        id={`acct-${platform.id}`}
                        className={inputClass}
                        value={cfg.account}
                        onChange={(e) => updateProvider(platform.id, { account: e.target.value })}
                        placeholder={`Your ${platform.shortLabel} identifier`}
                      />
                    </div>
                    <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--line)] px-3 py-2.5 text-xs font-semibold">
                      <input
                        type="checkbox"
                        checked={cfg.autoLink}
                        onChange={(e) => updateProvider(platform.id, { autoLink: e.target.checked })}
                        className="accent-[var(--accent)]"
                      />
                      Auto-generate link
                    </label>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Automation & Sync Toggles */}
      <div className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--surface)] px-5 sm:px-6">
        {([
          [
            'autoGenerateLinks',
            'Auto-generate meeting links',
            'Create unique meeting URLs automatically when a guest confirms a booking.',
            Video,
          ],
          [
            'allowGuestPlatformChoice',
            'Let guests choose platform',
            'Allow attendees to pick from your enabled platforms while booking.',
            RefreshCw,
          ],
          [
            'gcalSync',
            'Google Calendar invites',
            'Include Google Calendar links and compatible .ics metadata.',
            Calendar,
          ],
          [
            'outlookSync',
            'Outlook and Microsoft 365 sync',
            'Enable Outlook.com and Office 365 / Teams calendar deeplinks.',
            Calendar,
          ],
          [
            'remind24',
            'Email reminder 24 hours before',
            'Send a day-before reminder to help reduce missed meetings.',
            Bell,
          ],
          [
            'remind1',
            'Email reminder 1 hour before',
            'Send a final reminder with the direct meeting join link.',
            Bell,
          ],
        ] as const).map(([key, title, desc, Icon]) => (
          <div key={key} className="flex items-center gap-4 py-4">
            <Icon size={18} className="shrink-0 text-[var(--muted)]" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--ink)]">{title}</p>
              <p className="text-xs text-[var(--muted)]">{desc}</p>
            </div>
            <Toggle
              on={Boolean(settings[key])}
              label={title}
              onChange={(val) => onChangeSettings({ ...settings, [key]: val })}
            />
          </div>
        ))}
      </div>
      </>
      )}

      {/* Booking Rules */}
      {subtab === 'rules' && (
      <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
        <div>
          <h2 className="text-base font-bold">Booking rules</h2>
          <p className="mt-1 text-xs leading-relaxed text-[var(--muted)] tabular-nums">
            Current policy: guests must book at least{' '}
            <span className="font-semibold text-[var(--ink)]">{settings.minNotice}h</span> ahead,
            with a <span className="font-semibold text-[var(--ink)]">{settings.buffer}m</span>{' '}
            buffer between meetings, up to{' '}
            <span className="font-semibold text-[var(--ink)]">{settings.maxPerDay}</span> bookings
            per day.
          </p>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div>
            <label className={labelClass} htmlFor="rule-buffer">
              Buffer between meetings (min)
            </label>
            <input
              id="rule-buffer"
              type="number"
              min={0}
              max={120}
              className={`${inputClass} tabular-nums`}
              value={settings.buffer}
              onChange={(e) =>
                onChangeSettings({ ...settings, buffer: Math.max(0, Number(e.target.value) || 0) })
              }
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="rule-notice">
              Minimum notice (hours)
            </label>
            <input
              id="rule-notice"
              type="number"
              min={0}
              max={168}
              className={`${inputClass} tabular-nums`}
              value={settings.minNotice}
              onChange={(e) =>
                onChangeSettings({
                  ...settings,
                  minNotice: Math.max(0, Number(e.target.value) || 0),
                })
              }
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="rule-max">
              Maximum bookings per day
            </label>
            <input
              id="rule-max"
              type="number"
              min={1}
              max={50}
              className={`${inputClass} tabular-nums`}
              value={settings.maxPerDay}
              onChange={(e) =>
                onChangeSettings({
                  ...settings,
                  maxPerDay: Math.max(1, Number(e.target.value) || 1),
                })
              }
            />
          </div>
        </div>

        <div className="mt-5 flex justify-end border-t border-[var(--line)] pt-4">
          <button
            type="button"
            disabled={saving}
            className={primaryBtn}
            onClick={() => void onSave()}
          >
            <Save size={15} /> {saving ? 'Saving…' : 'Save settings'}
          </button>
        </div>
      </div>
      )}

      {/* Share & Embed */}
      {subtab === 'sharing' && (
      <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold">Share, invite &amp; backup</h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Distribute your scheduling link, embed on your website, or download a JSON snapshot.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={secondaryBtn} onClick={() => onOpenShare('link')}>
              <Share2 size={13} /> Link &amp; QR
            </button>
            {allowGuestInvites && (
              <button type="button" className={secondaryBtn} onClick={() => onOpenShare('email')}>
                <Mail size={13} /> Email invite
              </button>
            )}
            {allowCustomEmbeds && (
              <button type="button" className={secondaryBtn} onClick={() => onOpenShare('embed')}>
                <Code2 size={13} /> Embed builder
              </button>
            )}
            <button type="button" className={secondaryBtn} onClick={exportBackup}>
              <Download size={13} /> Backup JSON
            </button>
          </div>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <label className={labelClass}>Public booking link</label>
            <div className="flex gap-2">
              <input
                readOnly
                value={publicUrl}
                className={`${inputClass} font-mono text-xs`}
                onFocus={(e) => e.target.select()}
                aria-label="Public booking link"
              />
              <button
                type="button"
                className={secondaryBtn}
                onClick={() => onCopy(publicUrl, 'Public link copied')}
              >
                <Copy size={13} /> Copy
              </button>
            </div>
          </div>

          {allowCustomEmbeds && (
            <div>
              <label className={labelClass}>Website embed snippet</label>
              <div className="flex gap-2">
                <input
                  readOnly
                  value={embedSnippet}
                  className={`${inputClass} font-mono text-xs`}
                  onFocus={(e) => e.target.select()}
                  aria-label="Embed code"
                />
                <button
                  type="button"
                  className={secondaryBtn}
                  onClick={() => onCopy(embedSnippet, 'Embed code copied')}
                >
                  <Copy size={13} /> Copy
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      )}
    </section>
  );
}
