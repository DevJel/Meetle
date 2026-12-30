import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Lock,
  Mail,
  PlugZap,
  RefreshCw,
  Save,
  ShieldCheck,
  Sliders,
  Video,
  Wrench,
} from 'lucide-react';
import type {
  PlatformBindingStatus,
  PlatformBindingTestResult,
  PlatformConfig,
  Tenant,
} from '../types/meetle.ts';
import { api, copyText } from '../lib/api.ts';
import { MeetleAnimatedLoader, MeetleErrorShieldSvg } from './MeetleIcons.tsx';

function ToggleRow({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-[var(--line)] bg-[var(--bg)] p-3.5">
      <div className="min-w-0">
        <p className="text-sm font-bold text-[var(--ink)]">{label}</p>
        <p className="mt-0.5 text-xs text-[var(--muted)]">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
          checked ? 'bg-[#7c3aed]' : 'bg-[var(--line)]'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}

const inputCls =
  'w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm outline-none transition focus:border-[#7c3aed] focus:ring-2 focus:ring-[#7c3aed]/15';
const labelCls = 'mb-1 block text-xs font-semibold text-[var(--muted)]';

const COMMON_TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Asia/Singapore',
  'Asia/Manila',
  'Asia/Tokyo',
  'Australia/Sydney',
];

export function PlatformBindingsPanel({
  onToast,
  onConfigSynced,
}: {
  onToast: (msg: string) => void;
  onConfigSynced?: (cfg: PlatformConfig) => void;
}) {
  const [config, setConfig] = useState<PlatformConfig | null>(null);
  const [bindings, setBindings] = useState<PlatformBindingStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, PlatformBindingTestResult>>({});
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.platformConfig();
      setConfig(data.config);
      setBindings(data.bindings);
      setError(null);
      onConfigSynced?.(data.config);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load platform bindings.');
    } finally {
      setLoading(false);
    }
  }, [onConfigSynced]);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggleBinding(binding: PlatformBindingStatus) {
    if (!config || !binding.toggleKey) return;
    setBusyId(`toggle:${binding.id}`);
    try {
      const nextEnabled = !binding.enabled;
      const res = await api.platformSaveConfig({
        enabledBindings: {
          ...config.enabledBindings,
          [binding.toggleKey]: nextEnabled,
        },
      });
      setConfig(res.config);
      setBindings(res.bindings);
      onConfigSynced?.(res.config);
      onToast(`${binding.name} ${nextEnabled ? 'enabled' : 'disabled'}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update binding policy');
    } finally {
      setBusyId(null);
    }
  }

  async function runTest(binding: PlatformBindingStatus) {
    setBusyId(`test:${binding.id}`);
    try {
      const result = await api.platformTestBinding(binding.id);
      setTestResults((prev) => ({ ...prev, [binding.id]: result }));
      onToast(result.ok ? `${binding.name} verified` : `${binding.name}: action needed`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Binding test failed');
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[30vh] items-center justify-center rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
        <MeetleAnimatedLoader size={52} label="Checking platform bindings…" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center rounded-2xl border border-[var(--danger)]/30 bg-[var(--surface)] p-8 text-center">
        <MeetleErrorShieldSvg size={48} />
        <h3 className="mt-3 text-base font-extrabold">Bindings unavailable</h3>
        <p className="mt-1 text-xs text-[var(--muted)]">{error}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#7c3aed] px-4 py-2 text-xs font-semibold text-white"
        >
          <RefreshCw size={13} /> Retry
        </button>
      </div>
    );
  }

  const groups: Array<{ category: PlatformBindingStatus['category']; title: string; Icon: typeof Video }> = [
    { category: 'video', title: 'Video Platform Bindings', Icon: Video },
    { category: 'email', title: 'Email & Notification Relay Bindings', Icon: Mail },
    { category: 'security', title: 'Auth & Security Bindings', Icon: ShieldCheck },
  ];

  const statusStyle = (status: PlatformBindingStatus['status']) => {
    switch (status) {
      case 'live':
        return 'bg-[#10b981]/12 text-[#059669]';
      case 'preview':
        return 'bg-[#2563eb]/12 text-[#2563eb]';
      case 'disabled':
        return 'bg-[var(--surface2)] text-[var(--muted)]';
      default:
        return 'bg-[#c99a2e]/15 text-[#9a7215]';
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-extrabold">Platform Integration Bindings</h2>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            Inspect environment credential bindings (secret values are never exposed), toggle active integrations, and run readiness checks.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3.5 py-2 text-xs font-semibold transition hover:border-[#7c3aed]"
        >
          <RefreshCw size={13} /> Re-scan bindings
        </button>
      </div>

      {groups.map(({ category, title, Icon }) => {
        const items = bindings.filter((b) => b.category === category);
        return (
          <section key={category} className="space-y-3">
            <div className="flex items-center gap-2">
              <Icon size={16} className="text-[#7c3aed]" />
              <h3 className="text-sm font-extrabold uppercase tracking-wider text-[var(--muted)]">{title}</h3>
            </div>
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {items.map((b) => {
                const testResult = testResults[b.id];
                const presentCount = b.envKeys.filter((k) => k.present).length;
                return (
                  <div
                    key={b.id}
                    className="flex flex-col justify-between rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm font-extrabold text-[var(--ink)]">{b.name}</h4>
                            <span className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${statusStyle(b.status)}`}>
                              {b.status}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-[var(--muted)]">{b.description}</p>
                        </div>
                        {b.toggleKey && (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={b.enabled}
                            aria-label={`Enable ${b.name}`}
                            disabled={busyId === `toggle:${b.id}`}
                            onClick={() => void toggleBinding(b)}
                            className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                              b.enabled ? 'bg-[#7c3aed]' : 'bg-[var(--line)]'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                                b.enabled ? 'translate-x-6' : 'translate-x-1'
                              }`}
                            />
                          </button>
                        )}
                      </div>

                      <p className="mt-3 text-xs text-[var(--ink)]/85">{b.detail}</p>

                      {/* Env keys matrix (presence only — never exposes values) */}
                      <div className="mt-3 rounded-xl border border-[var(--line)] bg-[var(--bg)] p-3">
                        <div className="mb-2 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
                          <span className="inline-flex items-center gap-1">
                            <KeyRound size={11} /> Required Environment Keys
                          </span>
                          <span className="tabular-nums">
                            {presentCount}/{b.envKeys.length} bound
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {b.envKeys.map((ek) => (
                            <span
                              key={ek.key}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                                ek.present
                                  ? 'border-[#10b981]/30 bg-[#10b981]/10 text-[#059669]'
                                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]'
                              }`}
                            >
                              <span className={`h-1.5 w-1.5 rounded-full ${ek.present ? 'bg-[#10b981]' : 'bg-[#c99a2e]'}`} />
                              {ek.key}
                            </span>
                          ))}
                        </div>
                      </div>

                      {b.callbackUrl && (
                        <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5">
                          <span className="min-w-0 truncate font-mono text-[10px] text-[var(--muted)]">{b.callbackUrl}</span>
                          <button
                            type="button"
                            onClick={() => {
                              copyText(b.callbackUrl!);
                              setCopiedUrl(b.id);
                              onToast('Endpoint URL copied');
                              window.setTimeout(() => setCopiedUrl(null), 1500);
                            }}
                            className="inline-flex shrink-0 items-center gap-1 text-[10px] font-semibold text-[#7c3aed]"
                          >
                            {copiedUrl === b.id ? <Check size={11} /> : <Copy size={11} />}
                            {copiedUrl === b.id ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                      )}

                      {testResult && (
                        <p
                          className={`mt-3 rounded-lg border px-3 py-2 text-xs font-medium ${
                            testResult.ok
                              ? 'border-[#10b981]/30 bg-[#10b981]/10 text-[#059669]'
                              : 'border-[#c99a2e]/40 bg-[#c99a2e]/10 text-[#9a7215]'
                          }`}
                        >
                          {testResult.message} <span className="tabular-nums opacity-80">({testResult.latencyMs} ms)</span>
                        </p>
                      )}
                    </div>

                    <div className="mt-4 flex items-center justify-end border-t border-[var(--line)] pt-3">
                      <button
                        type="button"
                        disabled={busyId === `test:${b.id}`}
                        onClick={() => void runTest(b)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-1.5 text-xs font-semibold transition hover:border-[#7c3aed] disabled:opacity-60"
                      >
                        <PlugZap size={13} />
                        {busyId === `test:${b.id}` ? 'Testing…' : b.id === 'aws_ses_smtp' ? 'Send test email' : 'Verify binding'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export function PlatformSettingsPanel({
  onToast,
  onConfigSynced,
}: {
  onToast: (msg: string) => void;
  onConfigSynced?: (cfg: PlatformConfig) => void;
}) {
  const [savedConfig, setSavedConfig] = useState<PlatformConfig | null>(null);
  const [draft, setDraft] = useState<PlatformConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.platformConfig();
      setSavedConfig(data.config);
      setDraft(data.config);
      setError(null);
      onConfigSynced?.(data.config);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load platform settings.');
    } finally {
      setLoading(false);
    }
  }, [onConfigSynced]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setSaving(true);
    try {
      const res = await api.platformSaveConfig({
        platformName: draft.platformName,
        supportEmail: draft.supportEmail,
        appBaseUrl: draft.appBaseUrl,
        maintenanceMode: draft.maintenanceMode,
        maintenanceMessage: draft.maintenanceMessage,
        allowPublicSignup: draft.allowPublicSignup,
        requireMfaGlobal: draft.requireMfaGlobal,
        enforceStrongPasswords: draft.enforceStrongPasswords,
        sessionTtlHours: draft.sessionTtlHours,
        otpExpiryMinutes: draft.otpExpiryMinutes,
        defaultPlan: draft.defaultPlan,
        defaultTimezone: draft.defaultTimezone,
        livePollingSeconds: draft.livePollingSeconds,
        auditRetentionDays: draft.auditRetentionDays,
        features: draft.features,
      });
      setSavedConfig(res.config);
      setDraft(res.config);
      onConfigSynced?.(res.config);
      onToast('Platform configuration saved');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not save platform settings');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[30vh] items-center justify-center rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
        <MeetleAnimatedLoader size={52} label="Loading platform settings…" />
      </div>
    );
  }

  if (error || !draft) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center rounded-2xl border border-[var(--danger)]/30 bg-[var(--surface)] p-8 text-center">
        <MeetleErrorShieldSvg size={48} />
        <h3 className="mt-3 text-base font-extrabold">Settings unavailable</h3>
        <p className="mt-1 text-xs text-[var(--muted)]">{error || 'Unable to load settings.'}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#7c3aed] px-4 py-2 text-xs font-semibold text-white"
        >
          <RefreshCw size={13} /> Retry
        </button>
      </div>
    );
  }

  const isDirty = JSON.stringify(draft) !== JSON.stringify(savedConfig);

  return (
    <form onSubmit={(e) => void handleSave(e)} className="space-y-6">
      {/* Header action bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-extrabold">Global Platform Configuration</h2>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            Policies saved here take effect immediately across sign-in, sign-up, Email OTP, session TTL, and Control Plane telemetry.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isDirty && savedConfig && (
            <button
              type="button"
              onClick={() => setDraft(savedConfig)}
              className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3.5 py-2 text-xs font-semibold text-[var(--muted)] hover:text-[var(--ink)]"
            >
              Reset
            </button>
          )}
          <button
            type="submit"
            disabled={saving || !isDirty}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#7c3aed] px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
          >
            <Save size={13} />
            {saving ? 'Saving…' : 'Save configuration'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Identity & Defaults */}
        <section className="space-y-4 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <div className="flex items-center gap-2">
            <Sliders size={16} className="text-[#7c3aed]" />
            <h3 className="text-sm font-extrabold">Identity & Defaults</h3>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className={labelCls} htmlFor="plat-name">Platform Name</label>
              <input
                id="plat-name"
                type="text"
                className={inputCls}
                value={draft.platformName}
                onChange={(e) => setDraft({ ...draft, platformName: e.target.value })}
                required
              />
            </div>
            <div>
              <label className={labelCls} htmlFor="plat-support">Support Email</label>
              <input
                id="plat-support"
                type="email"
                className={inputCls}
                value={draft.supportEmail}
                onChange={(e) => setDraft({ ...draft, supportEmail: e.target.value })}
                required
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls} htmlFor="plat-url">Base App URL (optional override)</label>
              <input
                id="plat-url"
                type="url"
                placeholder="https://meetle.yourdomain.com"
                className={inputCls}
                value={draft.appBaseUrl}
                onChange={(e) => setDraft({ ...draft, appBaseUrl: e.target.value })}
              />
            </div>
            <div>
              <label className={labelCls} htmlFor="plat-plan">Default Workspace Plan</label>
              <select
                id="plat-plan"
                className={inputCls}
                value={draft.defaultPlan}
                onChange={(e) => setDraft({ ...draft, defaultPlan: e.target.value as Tenant['plan'] })}
              >
                <option value="starter">Starter</option>
                <option value="business">Business</option>
                <option value="enterprise">Enterprise</option>
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="plat-tz">Default Timezone</label>
              <select
                id="plat-tz"
                className={inputCls}
                value={draft.defaultTimezone}
                onChange={(e) => setDraft({ ...draft, defaultTimezone: e.target.value })}
              >
                {COMMON_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>{tz}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="plat-poll">Live Polling Interval (seconds)</label>
              <input
                id="plat-poll"
                type="number"
                min={4}
                max={60}
                className={inputCls}
                value={draft.livePollingSeconds}
                onChange={(e) => setDraft({ ...draft, livePollingSeconds: Number(e.target.value) || 8 })}
              />
            </div>
            <div>
              <label className={labelCls} htmlFor="plat-audit">Audit Retention (days)</label>
              <input
                id="plat-audit"
                type="number"
                min={7}
                max={365}
                className={inputCls}
                value={draft.auditRetentionDays}
                onChange={(e) => setDraft({ ...draft, auditRetentionDays: Number(e.target.value) || 90 })}
              />
            </div>
          </div>
        </section>

        {/* Security & Access Controls */}
        <section className="space-y-4 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <div className="flex items-center gap-2">
            <Lock size={16} className="text-[#7c3aed]" />
            <h3 className="text-sm font-extrabold">Security & Authentication Policies</h3>
          </div>
          <div className="space-y-3">
            <ToggleRow
              label="Allow Public Self-Signup"
              description="When disabled, new users can only join through an admin invitation link."
              checked={draft.allowPublicSignup}
              onChange={(v) => setDraft({ ...draft, allowPublicSignup: v })}
            />
            <ToggleRow
              label="Require Email OTP MFA Globally"
              description="Enforces one-time email verification during password sign-in for all accounts."
              checked={draft.requireMfaGlobal}
              onChange={(v) => setDraft({ ...draft, requireMfaGlobal: v })}
            />
            <ToggleRow
              label="Enforce Strong Passwords"
              description="Requires letters and numbers (8+ chars) on new workspace registrations."
              checked={draft.enforceStrongPasswords}
              onChange={(v) => setDraft({ ...draft, enforceStrongPasswords: v })}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-2">
            <div>
              <label className={labelCls} htmlFor="plat-session">Session TTL (hours)</label>
              <input
                id="plat-session"
                type="number"
                min={1}
                max={168}
                className={inputCls}
                value={draft.sessionTtlHours}
                onChange={(e) => setDraft({ ...draft, sessionTtlHours: Number(e.target.value) || 12 })}
              />
            </div>
            <div>
              <label className={labelCls} htmlFor="plat-otp">Email OTP Expiry (minutes)</label>
              <input
                id="plat-otp"
                type="number"
                min={2}
                max={30}
                className={inputCls}
                value={draft.otpExpiryMinutes}
                onChange={(e) => setDraft({ ...draft, otpExpiryMinutes: Number(e.target.value) || 10 })}
              />
            </div>
          </div>
        </section>

        {/* Feature Flags */}
        <section className="space-y-4 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <div className="flex items-center gap-2">
            <ShieldCheck size={16} className="text-[#7c3aed]" />
            <h3 className="text-sm font-extrabold">Global Feature Flags</h3>
          </div>
          <div className="space-y-3">
            <ToggleRow
              label="Website Embeds"
              description="Allow workspaces to generate iframe booking widgets."
              checked={draft.features.customEmbeds}
              onChange={(v) => setDraft({ ...draft, features: { ...draft.features, customEmbeds: v } })}
            />
            <ToggleRow
              label="Guest Email Invitations"
              description="Allow hosts to send scheduling and join links directly via email."
              checked={draft.features.guestInvites}
              onChange={(v) => setDraft({ ...draft, features: { ...draft.features, guestInvites: v } })}
            />
            <ToggleRow
              label="Calendar .ICS Attachments"
              description="Attach RFC-5545 REQUEST/CANCEL calendar invites to emails."
              checked={draft.features.calendarIcs}
              onChange={(v) => setDraft({ ...draft, features: { ...draft.features, calendarIcs: v } })}
            />
            <ToggleRow
              label="Auto Meeting Link Provisioning"
              description="Automatically create links for Teams, Zoom, Meet, and Webex on booking."
              checked={draft.features.autoLinkProvisioning}
              onChange={(v) => setDraft({ ...draft, features: { ...draft.features, autoLinkProvisioning: v } })}
            />
          </div>
        </section>

        {/* Maintenance Mode */}
        <section className="space-y-4 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <div className="flex items-center gap-2">
            <Wrench size={16} className="text-[#7c3aed]" />
            <h3 className="text-sm font-extrabold">Maintenance Window</h3>
          </div>
          <ToggleRow
            label="Enable Maintenance Banner"
            description="Displays a notice across standard workspaces while keeping Platform Admin fully active."
            checked={draft.maintenanceMode}
            onChange={(v) => setDraft({ ...draft, maintenanceMode: v })}
          />
          <div>
            <label className={labelCls} htmlFor="plat-maint-msg">Maintenance Message</label>
            <textarea
              id="plat-maint-msg"
              rows={3}
              className={inputCls}
              value={draft.maintenanceMessage}
              onChange={(e) => setDraft({ ...draft, maintenanceMessage: e.target.value })}
            />
          </div>
          <p className="text-[11px] text-[var(--muted)]">
            Last updated: {new Date(draft.updatedAt).toLocaleString()}
          </p>
        </section>
      </div>
    </form>
  );
}
