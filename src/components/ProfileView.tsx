import { useState, type FormEvent } from 'react';
import { Code2, Copy, Save, Share2, ShieldCheck } from 'lucide-react';
import type { Role, SafeUser, Settings, StoredSettingsPayload } from '../types/meetle.ts';
import { ROLE_META } from '../lib/rbac.ts';
import { api } from '../lib/api.ts';
import { AvatarUploader } from './Avatar.tsx';
import { ProfileSpotSvg } from './MeetleIcons.tsx';
import { Toggle } from './Toggle.tsx';

const labelClass = 'mb-1.5 block text-xs font-semibold text-[var(--muted)]';
const inputClass =
  'w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-sm outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]';
const primaryBtn =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] transition-opacity hover:opacity-90 disabled:opacity-50';
const secondaryBtn =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold transition-colors hover:border-[var(--accent)]';

export function ProfileView({
  user,
  role,
  settings,
  onProfileSaved,
  onToggleMfa,
  onOpenShare,
  onCopy,
  onToast,
}: {
  user: SafeUser;
  role: Role;
  settings: Settings;
  onProfileSaved: (user: SafeUser, settingsPayload?: StoredSettingsPayload) => void;
  onToggleMfa: (enabled: boolean) => Promise<void>;
  onOpenShare: (tab: 'link' | 'email' | 'embed') => void;
  onCopy: (text: string, message: string) => void;
  onToast: (message: string) => void;
}) {
  const [name, setName] = useState(user.name);
  const [title, setTitle] = useState(user.title || settings.profile.title || '');
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl || settings.profile.avatarUrl || '');
  const [handle, setHandle] = useState(settings.profile.handle);
  const [tagline, setTagline] = useState(settings.profile.tagline);
  const [bio, setBio] = useState(settings.profile.bio);
  const [saving, setSaving] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://meetle.app';
  const publicUrl = `${origin}/book?host=${encodeURIComponent(handle || settings.profile.handle)}`;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updateProfile({
        name: name.trim(),
        title: title.trim(),
        avatarUrl,
        handle: handle.trim().toLowerCase().replace(/[^a-z0-9-_]/g, ''),
        tagline: tagline.trim(),
        bio: bio.trim(),
      });
      onProfileSaved(res.user, res.settingsPayload);
      onToast('Profile saved');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not save profile');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rise min-w-0 max-w-4xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3.5">
          <ProfileSpotSvg size={44} />
          <div className="min-w-0">
            <h1 className="text-[clamp(1.6rem,3vw,2.15rem)] font-extrabold tracking-tight">My Profile</h1>
            <p className="truncate text-sm text-[var(--muted)]">
              {user.email} · {ROLE_META[role].label}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => onOpenShare('link')} className={secondaryBtn}>
            <Share2 size={13} /> Share link
          </button>
          <button type="button" onClick={() => onOpenShare('embed')} className={secondaryBtn}>
            <Code2 size={13} /> Embed
          </button>
        </div>
      </div>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6"
      >
        <AvatarUploader
          avatarUrl={avatarUrl}
          name={name || user.name}
          initials={user.initials}
          onChange={setAvatarUrl}
          onError={(msg) => onToast(msg)}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={labelClass} htmlFor="my-prof-name">
              Full name
            </label>
            <input
              id="my-prof-name"
              className={inputClass}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="my-prof-title">
              Role / job title
            </label>
            <input
              id="my-prof-title"
              className={inputClass}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Product Lead, Founder, Consultant..."
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="my-prof-handle">
              Public booking handle
            </label>
            <input
              id="my-prof-handle"
              className={inputClass}
              value={handle}
              onChange={(e) =>
                setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9-_]/g, ''))
              }
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="my-prof-tagline">
              Tagline
            </label>
            <input
              id="my-prof-tagline"
              className={inputClass}
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="my-prof-bio">
              Short bio shown on booking page
            </label>
            <textarea
              id="my-prof-bio"
              rows={3}
              className={inputClass}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-4">
          <div className="flex min-w-0 items-center gap-2 text-xs text-[var(--muted)]">
            <span className="truncate font-mono">{publicUrl}</span>
            <button
              type="button"
              onClick={() => onCopy(publicUrl, 'Booking link copied')}
              className="shrink-0 font-semibold text-[var(--accent)] hover:underline"
            >
              <Copy size={13} className="inline" /> Copy
            </button>
          </div>
          <button type="submit" disabled={saving} className={primaryBtn}>
            <Save size={15} /> {saving ? 'Saving…' : 'Save profile'}
          </button>
        </div>
      </form>

      <div className="flex items-center justify-between gap-4 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6">
        <div className="flex items-start gap-3">
          <ShieldCheck size={20} className="mt-0.5 shrink-0 text-[var(--accent)]" />
          <div>
            <h3 className="font-bold">Email OTP two-factor authentication</h3>
            <p className="mt-0.5 text-sm text-[var(--muted)]">
              Require a 6-digit one-time verification code sent to {user.email} on every sign-in.
            </p>
          </div>
        </div>
        <Toggle
          on={user.mfaEnabled}
          label="Enable Email OTP 2FA"
          onChange={(enabled) => void onToggleMfa(enabled)}
        />
      </div>
    </section>
  );
}
