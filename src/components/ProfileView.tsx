import { useState, type FormEvent } from 'react';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  KeyRound,
  Save,
  Share2,
  ShieldCheck,
  User,
} from 'lucide-react';
import type { Role, SafeUser, Settings, StoredSettingsPayload } from '../types/meetle.ts';
import { ROLE_META } from '../lib/rbac.ts';
import { api } from '../lib/api.ts';
import { AvatarUploader } from './Avatar.tsx';
import { Toggle } from './Toggle.tsx';

type ProfileSubtab = 'profile' | 'security' | 'password';

const labelClass = 'mb-1.5 block text-xs font-semibold text-[var(--muted)]';
const inputClass =
  'w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-sm outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]';
const primaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] transition-opacity hover:opacity-90 disabled:opacity-50';
const secondaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]';

const ROLE_DESCRIPTIONS: Record<Role, string> = {
  super_admin: 'Full platform control across workspaces, users, bindings, and global policies.',
  org_admin: 'Manages team members, roles, workspace policies, email templates, and audit logs.',
  manager: 'Manages team event types, bookings, and has read-only access to team and audit history.',
  host: 'Creates and manages personal event types, availability, bookings, and scheduling links.',
  viewer: 'Read-only access to workspace bookings, event schedules, and notifications.',
};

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
  const [subtab, setSubtab] = useState<ProfileSubtab>('profile');
  const [name, setName] = useState(user.name);
  const [title, setTitle] = useState(user.title || settings.profile.title || '');
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl || settings.profile.avatarUrl || '');
  const [handle, setHandle] = useState(settings.profile.handle);
  const [tagline, setTagline] = useState(settings.profile.tagline);
  const [bio, setBio] = useState(settings.profile.bio);
  const [saving, setSaving] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordNotice, setPasswordNotice] = useState('');

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://meetle.app';
  const publicUrl = `${origin}/book?host=${encodeURIComponent(handle || settings.profile.handle)}`;

  const hasMinLen = newPassword.length >= 8;
  const hasLetter = /[A-Za-z]/.test(newPassword);
  const hasNumber = /\d/.test(newPassword);
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;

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

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setPasswordError('');
    setPasswordNotice('');
    if (!hasMinLen) {
      setPasswordError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }
    setChangingPassword(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordNotice('Password updated successfully.');
      onToast('Password updated');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not update password';
      setPasswordError(msg);
      onToast(msg);
    } finally {
      setChangingPassword(false);
    }
  }

  return (
    <section className="rise min-w-0 max-w-4xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1
            className="text-[clamp(1.65rem,2.8vw,2.1rem)] font-bold tracking-tight"
            style={{ textWrap: 'balance' }}
          >
            My profile
          </h1>
          <p className="mt-1 truncate text-sm text-[var(--muted)]">
            {user.email} · {ROLE_META[role].label} · {user.mfaEnabled ? '2FA enabled' : 'Password sign-in'}
          </p>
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

      {/* Account facts summary */}
      <div className="grid gap-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:grid-cols-3 sm:divide-x sm:divide-[var(--line)]">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[var(--muted)]">Workspace role</p>
          <p className="mt-1 text-sm font-bold text-[var(--ink)]">{ROLE_META[role].label}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--muted)]">
            {ROLE_DESCRIPTIONS[role]}
          </p>
        </div>
        <div className="min-w-0 sm:pl-5">
          <p className="text-xs font-medium text-[var(--muted)]">Sign-in security</p>
          <p className="mt-1 text-sm font-bold text-[var(--ink)]">
            {user.mfaEnabled ? 'Protected with Email OTP' : 'Password only'}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--muted)]">
            {user.mfaEnabled
              ? `Every login verifies a 6-digit code sent to ${user.email}.`
              : 'Enable Email OTP below to add a second verification step.'}
          </p>
        </div>
        <div className="min-w-0 sm:pl-5">
          <p className="text-xs font-medium text-[var(--muted)]">Public booking page</p>
          <p className="mt-1 truncate font-mono text-xs font-semibold text-[var(--ink)]">
            /{handle || settings.profile.handle}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
            <button
              type="button"
              onClick={() => onCopy(publicUrl, 'Booking link copied')}
              className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] hover:underline"
            >
              <Copy size={12} /> Copy URL
            </button>
            <a
              href={publicUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[var(--muted)] hover:text-[var(--ink)] hover:underline"
            >
              Preview <ExternalLink size={11} />
            </a>
          </div>
        </div>
      </div>

      {/* Subtabs */}
      <div className="flex gap-1 overflow-x-auto border-b border-[var(--line)]" role="tablist" aria-label="Profile sections">
        {([
          { key: 'profile', label: 'Public Profile', Icon: User },
          { key: 'security', label: 'Security & 2FA', Icon: ShieldCheck },
          { key: 'password', label: 'Password', Icon: KeyRound },
        ] as const).map(({ key, label, Icon }) => {
          const active = subtab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubtab(key)}
              className={`relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3.5 py-2.5 text-sm font-semibold transition ${
                active ? 'text-[var(--ink)]' : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon size={15} className={active ? 'text-[var(--accent)]' : ''} />
              {label}
              {active && <span className="absolute inset-x-1 bottom-0 h-0.5 bg-[var(--accent)]" />}
            </button>
          );
        })}
      </div>

      {/* Public Host Profile Form */}
      {subtab === 'profile' && (
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-5 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6"
      >
        <div>
          <h2 className="text-base font-bold">Public host details</h2>
          <p className="mt-0.5 text-sm text-[var(--muted)]">
            Displayed on your booking page, calendar invites, and email notifications.
          </p>
        </div>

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
              Role or job title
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
              className={`${inputClass} font-mono text-xs`}
              value={handle}
              onChange={(e) =>
                setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9-_]/g, ''))
              }
            />
            <p className="mt-1 truncate text-[11px] text-[var(--muted)]">{publicUrl}</p>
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
              placeholder="Short intro line for your booking page"
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="my-prof-bio">
              Short bio shown to guests
            </label>
            <textarea
              id="my-prof-bio"
              rows={3}
              className={inputClass}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Share what guests can expect when booking time with you."
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-4">
          <span className="text-xs text-[var(--muted)]">
            Changes sync immediately to your live booking page.
          </span>
          <button type="submit" disabled={saving} className={primaryBtn}>
            <Save size={15} /> {saving ? 'Saving…' : 'Save profile'}
          </button>
        </div>
      </form>
      )}

      {/* Two-Factor Authentication */}
      {subtab === 'security' && (
      <div className="flex flex-col gap-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-start gap-3">
          <ShieldCheck size={19} className="mt-0.5 shrink-0 text-[var(--accent)]" />
          <div>
            <h3 className="text-base font-bold">Email OTP two-factor authentication</h3>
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
      )}

      {/* Change Password */}
      {subtab === 'password' && (
      <form
        onSubmit={(e) => void handleChangePassword(e)}
        className="space-y-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6"
      >
        <div className="flex items-start gap-3">
          <KeyRound size={19} className="mt-0.5 shrink-0 text-[var(--accent)]" />
          <div>
            <h3 className="text-base font-bold">Change password</h3>
            <p className="mt-0.5 text-sm text-[var(--muted)]">
              Update your account password. We will send a security confirmation email once changed.
            </p>
          </div>
        </div>

        {passwordError && (
          <p className="rounded-lg border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--danger)]">
            {passwordError}
          </p>
        )}
        {passwordNotice && (
          <p className="rounded-lg border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--accent)]">
            {passwordNotice}
          </p>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className={labelClass} htmlFor="pw-current">
              Current password
            </label>
            <input
              id="pw-current"
              type="password"
              className={inputClass}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password"
              autoComplete="current-password"
              required
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="pw-new">
              New password
            </label>
            <input
              id="pw-new"
              type="password"
              className={inputClass}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="At least 8 characters"
              autoComplete="new-password"
              minLength={8}
              required
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="pw-confirm">
              Confirm new password
            </label>
            <input
              id="pw-confirm"
              type="password"
              className={inputClass}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              autoComplete="new-password"
              minLength={8}
              required
            />
          </div>
        </div>

        {newPassword.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            {[
              [hasMinLen, '8+ characters'],
              [hasLetter, 'Contains a letter'],
              [hasNumber, 'Contains a number'],
              [passwordsMatch, 'Passwords match'],
            ].map(([ok, label]) => (
              <span
                key={String(label)}
                className={`inline-flex items-center gap-1 ${
                  ok ? 'font-medium text-[var(--accent)]' : 'text-[var(--muted)]'
                }`}
              >
                <Check size={12} className={ok ? 'opacity-100' : 'opacity-30'} />
                {label}
              </span>
            ))}
          </div>
        )}

        <div className="flex justify-end border-t border-[var(--line)] pt-4">
          <button
            type="submit"
            disabled={changingPassword || !currentPassword || !hasMinLen}
            className={primaryBtn}
          >
            <KeyRound size={15} /> {changingPassword ? 'Updating…' : 'Update password'}
          </button>
        </div>
      </form>
      )}
    </section>
  );
}
