import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  KeyRound,
  Mail,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import type { AuthSessionResponse, PublicPlatformSettings, SmtpStatus } from '../types/meetle.ts';
import { api } from '../lib/api.ts';
import { MeetleLogo } from './MeetleLogo.tsx';
import otpShot from '../assets/images/meetle_otp_shot_1798573029589.jpg';

const labelClass = 'mb-1.5 block text-xs font-semibold text-[var(--muted)]';
const inputClass =
  'w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-sm outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]';
const primaryBtn =
  'inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-3 text-sm font-semibold text-[var(--accent-ink)] transition-opacity hover:opacity-90 disabled:opacity-50';

type AuthMode = 'login' | 'otp_request' | 'otp_verify' | 'signup' | 'reset_request' | 'reset_confirm';

export function LoginPage({
  setupRequired,
  smtpStatus,
  inviteToken,
  redirectReason,
  platformSettings,
  onNavigate,
  onAuthenticated,
}: {
  setupRequired: boolean;
  smtpStatus: SmtpStatus | null;
  inviteToken?: string | null;
  redirectReason?: string | null;
  platformSettings?: PublicPlatformSettings | null;
  onNavigate: (path: string) => void;
  onAuthenticated: (session: AuthSessionResponse) => void;
}) {
  const [mode, setMode] = useState<AuthMode>(inviteToken ? 'signup' : 'login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [orgName, setOrgName] = useState('');
  const [mfaEnabled, setMfaEnabled] = useState(false);

  const [challengeId, setChallengeId] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [deliveryMode, setDeliveryMode] = useState<string | null>(null);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [notice, setNotice] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.login(email, password);
      if (res.otpRequired && res.challengeId) {
        setChallengeId(res.challengeId);
        setPreviewOtp(res.previewOtp ?? null);
        setDeliveryMode(res.deliveryMode ?? null);
        setOtpCode('');
        setMode('otp_verify');
      } else if (res.token && res.user && res.activeTenant && res.activeRole) {
        onAuthenticated(res as AuthSessionResponse);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Sign in failed',
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestOtp(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.requestOtp(email);
      setChallengeId(res.challengeId);
      setPreviewOtp(res.previewOtp ?? null);
      setDeliveryMode(res.deliveryMode);
      setOtpCode('');
      setMode('otp_verify');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send OTP');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const session = await api.verifyOtp(challengeId, otpCode);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code');
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestPasswordReset(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const res = await api.requestPasswordReset(email);
      setChallengeId(res.challengeId ?? '');
      setPreviewOtp(res.previewOtp ?? null);
      setDeliveryMode(res.deliveryMode ?? null);
      setOtpCode('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice(res.message);
      setMode('reset_confirm');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send reset code');
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmPasswordReset(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!challengeId) {
      setError('Please request a new reset code first.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.confirmPasswordReset(challengeId, otpCode, newPassword);
      setPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setOtpCode('');
      setPreviewOtp(null);
      setChallengeId('');
      setNotice(res.message || 'Password updated. Sign in with your new password.');
      setMode('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset password');
    } finally {
      setLoading(false);
    }
  }

  async function handleSignUp(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      // Seamlessly initialize the very first workspace when no accounts exist yet
      if (setupRequired && !inviteToken) {
        const session = await api.setupAdmin({
          name,
          email,
          password,
          orgName: orgName.trim() || `${name.trim().split(/\s+/)[0] || 'My'} Workspace`,
          mfaEnabled,
        });
        onAuthenticated(session);
        return;
      }

      const session = await api.register({
        name,
        email,
        password,
        orgName: inviteToken ? undefined : orgName.trim() || undefined,
        inviteToken: inviteToken || undefined,
      });
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create account');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      <div className="mx-auto grid min-h-screen max-w-6xl items-stretch lg:grid-cols-[1.05fr_1fr]">
        <aside className="hidden flex-col justify-between border-r border-[var(--line)] bg-[var(--surface)]/70 p-12 lg:flex">
          <div>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--muted)] transition-colors hover:text-[var(--ink)]"
            >
              <ArrowLeft size={14} /> Back to home
            </button>

            <div className="mt-12 flex items-center gap-2.5">
              <MeetleLogo size={32} />
              <span className="text-xl font-extrabold tracking-[0.16em]">MEETLE</span>
            </div>

            <h1
              className="mt-8 text-3xl font-extrabold tracking-tight"
              style={{ textWrap: 'balance' }}
            >
              Sign in to manage meetings, links, and your team.
            </h1>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-[var(--muted)]">
              Schedule across Microsoft Teams, Zoom, Google Meet, and Webex, share booking links
              or website embeds, and keep your dashboard protected with Email OTP.
            </p>

            <div className="mt-8 overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)]">
              <img
                src={otpShot}
                alt="MEETLE Email OTP verification preview"
                referrerPolicy="no-referrer"
                className="aspect-[4/3] w-full object-cover"
              />
            </div>
          </div>

          <p className="text-xs text-[var(--muted)]">
            Protected sign-in with optional one-time email verification.
          </p>
        </aside>

        <main className="flex flex-col justify-center px-6 py-12 sm:px-12">
          <div className="mx-auto w-full max-w-md">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="mb-8 inline-flex items-center gap-2 text-xs font-semibold text-[var(--muted)] transition-colors hover:text-[var(--ink)] lg:hidden"
            >
              <ArrowLeft size={14} /> Back to home
            </button>

            <div className="flex items-center gap-2.5 lg:hidden">
              <MeetleLogo size={28} />
              <span className="text-lg font-extrabold tracking-[0.16em]">MEETLE</span>
            </div>

            <h2 className="mt-4 text-2xl font-extrabold tracking-tight lg:mt-0">
              {mode === 'otp_verify'
                ? 'Enter verification code'
                : mode === 'otp_request'
                  ? 'Sign in with Email OTP'
                  : mode === 'reset_request'
                    ? 'Reset your password'
                    : mode === 'reset_confirm'
                      ? 'Set a new password'
                      : mode === 'signup'
                        ? inviteToken
                          ? 'Accept team invitation'
                          : 'Create your account'
                        : 'Sign in'}
            </h2>
            <p className="mt-1.5 text-sm text-[var(--muted)]">
              {mode === 'signup'
                ? inviteToken
                  ? 'Finish setting up your profile to join the invited workspace.'
                  : 'Set up your MEETLE workspace to start sharing booking links.'
                : mode === 'reset_request'
                  ? 'Enter your account email and we will send a 6-digit recovery code.'
                  : mode === 'reset_confirm'
                    ? 'Enter the 6-digit code from your email and choose a strong new password.'
                    : redirectReason || 'Access your bookings, profile, and scheduling settings.'}
            </p>

            {platformSettings?.maintenanceMode && (
              <p className="mt-5 rounded-lg border border-[#c99a2e]/40 bg-[#c99a2e]/10 px-3.5 py-2.5 text-xs font-medium text-[#9a7215]">
                {platformSettings.maintenanceMessage || 'Scheduled platform maintenance is in progress.'}
              </p>
            )}

            {notice && (
              <p className="mt-5 rounded-lg border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-3.5 py-2.5 text-sm font-medium text-[var(--accent)]">
                {notice}
              </p>
            )}

            {error && (
              <p className="mt-5 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-3.5 py-2.5 text-sm font-medium text-[var(--danger)]">
                {error}
              </p>
            )}

            {mode === 'login' && (
              <form onSubmit={(e) => void handleLogin(e)} className="mt-6 space-y-4">
                <div>
                  <label className={labelClass} htmlFor="login-email">
                    Email
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    className={inputClass}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    autoComplete="email"
                    required
                  />
                </div>
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label className="block text-xs font-semibold text-[var(--muted)]" htmlFor="login-pw">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setNotice('');
                        setMode('reset_request');
                      }}
                      className="text-xs font-semibold text-[var(--accent)] hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <input
                    id="login-pw"
                    type="password"
                    className={inputClass}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    required
                  />
                </div>
                <button type="submit" disabled={loading} className={primaryBtn}>
                  <KeyRound size={16} />
                  {loading ? 'Signing in…' : 'Sign in'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setMode('otp_request');
                  }}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-4 py-2.5 text-sm font-semibold transition-colors hover:border-[var(--accent)]"
                >
                  <Mail size={15} /> Sign in with Email OTP
                </button>

                <div className="pt-3 text-center">
                  {platformSettings?.allowPublicSignup !== false || setupRequired || Boolean(inviteToken) ? (
                    <p className="text-xs text-[var(--muted)]">
                      Don&apos;t have an account?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setError('');
                          setMode('signup');
                        }}
                        className="font-semibold text-[var(--accent)] hover:underline"
                      >
                        Sign up
                      </button>
                    </p>
                  ) : (
                    <p className="text-xs text-[var(--muted)]">
                      New accounts are currently invite-only.
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigate('/book')}
                    className="mt-3 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] hover:underline"
                  >
                    Open public booking page
                  </button>
                </div>
              </form>
            )}

            {mode === 'otp_request' && (
              <form onSubmit={(e) => void handleRequestOtp(e)} className="mt-6 space-y-4">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setMode('login');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)]"
                >
                  <ArrowLeft size={14} /> Back to password sign in
                </button>
                <div>
                  <label className={labelClass} htmlFor="otp-email">
                    Account email
                  </label>
                  <input
                    id="otp-email"
                    type="email"
                    className={inputClass}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    required
                  />
                </div>
                <button type="submit" disabled={loading} className={primaryBtn}>
                  <Mail size={16} />
                  {loading ? 'Sending code…' : 'Send 6-digit code'}
                </button>
                <p className="pt-2 text-center text-xs text-[var(--muted)]">
                  New to MEETLE?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setMode('signup');
                    }}
                    className="font-semibold text-[var(--accent)] hover:underline"
                  >
                    Sign up
                  </button>
                </p>
              </form>
            )}

            {mode === 'otp_verify' && (
              <form onSubmit={(e) => void handleVerifyOtp(e)} className="mt-6 space-y-4">
                <p className="text-sm text-[var(--muted)]">
                  We sent a 6-digit verification code to{' '}
                  <strong className="text-[var(--ink)]">{email}</strong>.
                </p>
                {previewOtp && (
                  <div className="rounded-lg border border-[var(--gold)]/40 bg-[var(--gold)]/10 px-4 py-3 text-xs">
                    <strong className="block text-[var(--ink)]">
                      Verification code (email delivery not active)
                    </strong>
                    <span className="font-mono text-sm font-extrabold tracking-widest text-[var(--ink)]">
                      {previewOtp}
                    </span>
                  </div>
                )}
                <div>
                  <label className={labelClass} htmlFor="otp-code">
                    6-digit code
                  </label>
                  <input
                    id="otp-code"
                    inputMode="numeric"
                    maxLength={6}
                    className={`${inputClass} text-center font-mono text-2xl font-bold tracking-[0.38em] tabular-nums`}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    autoFocus
                    required
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading || otpCode.length !== 6}
                  className={primaryBtn}
                >
                  <ShieldCheck size={16} />
                  {loading ? 'Verifying…' : 'Verify & Sign in'}
                </button>
                <button
                  type="button"
                  onClick={() => setMode('otp_request')}
                  className="w-full text-center text-xs font-semibold text-[var(--accent)] hover:underline"
                >
                  Request a new code
                </button>
              </form>
            )}

            {mode === 'reset_request' && (
              <form onSubmit={(e) => void handleRequestPasswordReset(e)} className="mt-6 space-y-4">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setNotice('');
                    setMode('login');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)]"
                >
                  <ArrowLeft size={14} /> Back to sign in
                </button>
                <div>
                  <label className={labelClass} htmlFor="reset-email">
                    Account email
                  </label>
                  <input
                    id="reset-email"
                    type="email"
                    className={inputClass}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    autoComplete="email"
                    required
                  />
                </div>
                <button type="submit" disabled={loading} className={primaryBtn}>
                  <Mail size={16} />
                  {loading ? 'Sending reset code…' : 'Send reset code'}
                </button>
              </form>
            )}

            {mode === 'reset_confirm' && (
              <form onSubmit={(e) => void handleConfirmPasswordReset(e)} className="mt-6 space-y-4">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setNotice('');
                    setMode('reset_request');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)]"
                >
                  <ArrowLeft size={14} /> Request a new code
                </button>
                {previewOtp && (
                  <div className="rounded-lg border border-[var(--gold)]/40 bg-[var(--gold)]/10 px-4 py-3 text-xs">
                    <strong className="block text-[var(--ink)]">
                      Reset code ({deliveryMode || 'preview mode'})
                    </strong>
                    <span className="font-mono text-sm font-extrabold tracking-widest text-[var(--ink)]">
                      {previewOtp}
                    </span>
                  </div>
                )}
                <div>
                  <label className={labelClass} htmlFor="reset-code">
                    6-digit reset code
                  </label>
                  <input
                    id="reset-code"
                    inputMode="numeric"
                    maxLength={6}
                    className={`${inputClass} text-center font-mono text-2xl font-bold tracking-[0.38em] tabular-nums`}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    autoFocus
                    required
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="reset-new-pw">
                    New password
                  </label>
                  <input
                    id="reset-new-pw"
                    type="password"
                    className={inputClass}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Create a strong password"
                    autoComplete="new-password"
                    minLength={8}
                    required
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="reset-confirm-pw">
                    Confirm new password
                  </label>
                  <input
                    id="reset-confirm-pw"
                    type="password"
                    className={inputClass}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your new password"
                    autoComplete="new-password"
                    minLength={8}
                    required
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading || otpCode.length !== 6 || newPassword.length < 8}
                  className={primaryBtn}
                >
                  <KeyRound size={16} />
                  {loading ? 'Updating password…' : 'Update password'}
                </button>
              </form>
            )}

            {mode === 'signup' && (
              <form onSubmit={(e) => void handleSignUp(e)} className="mt-6 space-y-4">
                {inviteToken ? (
                  <p className="rounded-lg border border-[var(--accent)]/25 bg-[var(--accent-soft)] px-4 py-3 text-xs font-medium text-[var(--accent)]">
                    Joining an existing workspace with an invitation link.
                  </p>
                ) : (
                  <div>
                    <label className={labelClass} htmlFor="reg-org">
                      Workspace name
                    </label>
                    <input
                      id="reg-org"
                      className={inputClass}
                      value={orgName}
                      onChange={(e) => setOrgName(e.target.value)}
                      placeholder="Northstar Labs"
                      required
                    />
                  </div>
                )}
                <div>
                  <label className={labelClass} htmlFor="reg-name">
                    Full name
                  </label>
                  <input
                    id="reg-name"
                    className={inputClass}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Taylor Kim"
                    required
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="reg-email">
                    Email
                  </label>
                  <input
                    id="reg-email"
                    type="email"
                    className={inputClass}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="taylor@northstar.io"
                    autoComplete="email"
                    required
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="reg-pw">
                    Password (8+ characters, letter &amp; number)
                  </label>
                  <input
                    id="reg-pw"
                    type="password"
                    className={inputClass}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create a strong password"
                    autoComplete="new-password"
                    required
                  />
                </div>
                {setupRequired && !inviteToken && (
                  <label className="flex items-center gap-2.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-xs font-medium">
                    <input
                      type="checkbox"
                      checked={mfaEnabled}
                      onChange={(e) => setMfaEnabled(e.target.checked)}
                      className="accent-[var(--accent)]"
                    />
                    Enable Email OTP two-factor authentication
                  </label>
                )}
                <button type="submit" disabled={loading} className={primaryBtn}>
                  <UserPlus size={16} />
                  {loading
                    ? 'Creating account…'
                    : inviteToken
                      ? 'Join workspace'
                      : 'Create account'}
                </button>
                <p className="pt-2 text-center text-xs text-[var(--muted)]">
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setMode('login');
                    }}
                    className="font-semibold text-[var(--accent)] hover:underline"
                  >
                    Sign in
                  </button>
                </p>
              </form>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
