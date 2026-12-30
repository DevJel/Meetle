import { useEffect, useState, type FormEvent } from 'react';
import {
  Building2,
  Check,
  Copy,
  Download,
  Mail,
  Monitor,
  Plus,
  RefreshCw,
  Send,
  Shield,
  Smartphone,
  Trash2,
  Users,
} from 'lucide-react';
import { Avatar } from './Avatar.tsx';
import { MeetleAnimatedLoader, MeetleErrorShieldSvg } from './MeetleIcons.tsx';
import type {
  AuditLogEntry,
  EmailOutboxItem,
  EmailTemplatePreview,
  Role,
  SmtpStatus,
  TeamInvite,
  TeamMember,
  Tenant,
} from '../types/meetle.ts';
import {
  ALL_ROLES,
  canAssignRole,
  hasPermission,
  PERMISSION_GROUPS,
  ROLE_META,
} from '../lib/rbac.ts';
import { api, copyText } from '../lib/api.ts';
import { Toggle } from './Toggle.tsx';

const labelClass = 'mb-1.5 block text-xs font-bold uppercase tracking-wider text-[var(--muted)]';
const inputClass =
  'w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-sm outline-none transition focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]';
const primaryBtn =
  'inline-flex items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-bold text-[var(--accent-ink)] transition hover:opacity-90 active:scale-[.98] disabled:opacity-50';
const secondaryBtn =
  'inline-flex items-center justify-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold transition hover:border-[var(--accent)]';

type AdminTab = 'team' | 'tenants' | 'email' | 'audit';

export function AdminConsole({
  activeTenant,
  activeRole,
  userEmail,
  mfaEnabled,
  onToggleUserMfa,
  onTenantUpdated,
  onSwitchTenant,
  onCopy,
  onToast,
}: {
  activeTenant: Tenant;
  activeRole: Role;
  userEmail: string;
  mfaEnabled: boolean;
  onToggleUserMfa: (enabled: boolean) => Promise<void>;
  onTenantUpdated: (tenant: Tenant) => void;
  onSwitchTenant: (tenantId: string) => Promise<void>;
  onCopy: (text: string, message: string) => void;
  onToast: (message: string) => void;
}) {
  const canTeam = hasPermission(activeRole, 'members:read');
  const canSmtp = hasPermission(activeRole, 'smtp:manage');
  const canAudit = hasPermission(activeRole, 'audit:read');

  const [subTab, setSubTab] = useState<AdminTab>(
    canTeam ? 'team' : canSmtp ? 'email' : canAudit ? 'audit' : 'tenants',
  );

  // Team state
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [invites, setInvites] = useState<TeamInvite[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Role>('host');
  const [lastInviteUrl, setLastInviteUrl] = useState<string | null>(null);

  // Tenants state
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [tenantName, setTenantName] = useState(activeTenant.name);
  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgPlan, setNewOrgPlan] = useState<Tenant['plan']>('business');

  // SMTP / Outbox / Templates state
  const [smtpStatus, setSmtpStatus] = useState<SmtpStatus | null>(null);
  const [outbox, setOutbox] = useState<EmailOutboxItem[]>([]);
  const [templates, setTemplates] = useState<EmailTemplatePreview[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('otp_mfa');
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [testRecipient, setTestRecipient] = useState(userEmail);
  const [sendingTest, setSendingTest] = useState(false);

  // Audit state
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [auditQuery, setAuditQuery] = useState('');

  // Shared loading / error / mutation states
  const [loadingTab, setLoadingTab] = useState(false);
  const [tabError, setTabError] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const [creatingOrg, setCreatingOrg] = useState(false);
  const [savingOrgName, setSavingOrgName] = useState(false);

  useEffect(() => {
    setTenantName(activeTenant.name);
  }, [activeTenant.name]);

  async function loadCurrentTab(targetTab: AdminTab = subTab) {
    setLoadingTab(true);
    setTabError(null);
    try {
      if (targetTab === 'team' && canTeam) {
        const res = await api.adminTeam();
        setMembers(res.members);
        setInvites(res.invites);
      } else if (targetTab === 'tenants') {
        const res = await api.adminTenants();
        setTenants(res.tenants);
      } else if (targetTab === 'email' && canSmtp) {
        const [outboxRes, tplRes] = await Promise.all([
          api.adminEmailOutbox(),
          api.adminEmailTemplates(),
        ]);
        setSmtpStatus(outboxRes.smtpStatus);
        setOutbox(outboxRes.outbox);
        setTemplates(tplRes.templates);
        if (tplRes.templates.length > 0 && !tplRes.templates.some((t) => t.id === selectedTemplateId)) {
          setSelectedTemplateId(tplRes.templates[0].id);
        }
      } else if (targetTab === 'audit' && canAudit) {
        const res = await api.adminAuditLogs();
        setLogs(res.logs);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load admin data';
      setTabError(msg);
      onToast(msg);
    } finally {
      setLoadingTab(false);
    }
  }

  useEffect(() => {
    void loadCurrentTab(subTab);
  }, [subTab, activeTenant.id, canTeam, canSmtp, canAudit]);

  async function handleInvite(e: FormEvent) {
    e.preventDefault();
    setInviting(true);
    try {
      const res = await api.adminInviteMember(inviteEmail, inviteRole);
      setInvites((prev) => [res.invite, ...prev]);
      setLastInviteUrl(res.inviteUrl);
      setInviteEmail('');
      onToast(`Invite sent to ${res.invite.email}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to invite member');
    } finally {
      setInviting(false);
    }
  }

  async function handleRevokeInvite(inviteId: string) {
    try {
      await api.adminRevokeInvite(inviteId);
      setInvites((prev) => prev.filter((i) => i.id !== inviteId));
      onToast('Invitation revoked');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not revoke invitation');
    }
  }

  async function handleChangeRole(membershipId: string, role: Role) {
    try {
      await api.adminUpdateMemberRole(membershipId, role);
      setMembers((prev) => prev.map((m) => (m.membershipId === membershipId ? { ...m, role } : m)));
      onToast(`Updated role to ${ROLE_META[role].label}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update role');
    }
  }

  async function handleRemoveMember(membershipId: string) {
    try {
      await api.adminRemoveMember(membershipId);
      setMembers((prev) => prev.filter((m) => m.membershipId !== membershipId));
      onToast('Member removed');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not remove member');
    }
  }

  async function handleUpdateTenant(patch: Partial<Tenant>) {
    if ('name' in patch) setSavingOrgName(true);
    try {
      const res = await api.adminUpdateCurrentTenant(patch);
      onTenantUpdated(res.tenant);
      setTenants((prev) => prev.map((t) => (t.id === res.tenant.id ? res.tenant : t)));
      onToast('Workspace policy updated');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update workspace');
    } finally {
      setSavingOrgName(false);
    }
  }

  async function handleCreateTenant(e: FormEvent) {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    setCreatingOrg(true);
    try {
      const res = await api.adminCreateTenant({ name: newOrgName.trim(), plan: newOrgPlan });
      setTenants((prev) => [...prev, res.tenant]);
      setNewOrgName('');
      onToast(`Workspace "${res.tenant.name}" created`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not create workspace');
    } finally {
      setCreatingOrg(false);
    }
  }

  async function handleSendTestEmail(e: FormEvent) {
    e.preventDefault();
    setSendingTest(true);
    try {
      const res = await api.adminSendTestEmail(testRecipient);
      setSmtpStatus(res.smtpStatus);
      const refreshed = await api.adminEmailOutbox();
      setOutbox(refreshed.outbox);
      onToast(
        res.delivered
          ? `Test email sent via AWS SES SMTP to ${testRecipient}`
          : res.errorMessage
            ? `SMTP error: ${res.errorMessage}`
            : 'Queued in preview outbox (AWS SES SMTP not configured)',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Test email failed');
    } finally {
      setSendingTest(false);
    }
  }

  function exportAuditJson() {
    const blob = new Blob([JSON.stringify(logs, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meetle-audit-${activeTenant.slug}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    onToast('Audit log exported');
  }

  const filteredLogs = logs.filter((entry) => {
    const q = auditQuery.trim().toLowerCase();
    if (!q) return true;
    return [entry.action, entry.actorEmail, entry.summary, entry.targetType]
      .join(' ')
      .toLowerCase()
      .includes(q);
  });

  return (
    <section className="rise min-w-0 max-w-5xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[clamp(1.6rem,3vw,2.15rem)] font-extrabold tracking-tight">
            Admin Console
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Workspace policies, team roles, email delivery, and audit trail for{' '}
            <strong className="text-[var(--ink)]">{activeTenant.name}</strong>.
          </p>
        </div>
        <span
          className="w-fit shrink-0 rounded-full px-3 py-1 text-xs font-bold text-white"
          style={{ backgroundColor: ROLE_META[activeRole].color }}
        >
          {ROLE_META[activeRole].label}
        </span>
      </div>

      {/* Sub-navigation (single-line scrollable on mobile/tablet) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex max-w-full gap-1 overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--surface)] p-1 sm:w-fit">
          {([
            ['team', 'Team & RBAC', Users, canTeam],
            ['tenants', 'Workspaces', Building2, true],
            ['email', 'Email & Outbox', Mail, canSmtp],
            ['audit', 'Audit Log', Shield, canAudit],
          ] as const)
            .filter(([, , , allowed]) => allowed)
            .map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSubTab(key)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                  subTab === key
                    ? 'bg-[var(--ink)] text-[var(--bg)]'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Icon size={14} />
                {label}
              </button>
            ))}
        </div>
        <button
          type="button"
          disabled={loadingTab}
          onClick={() => void loadCurrentTab(subTab)}
          className={`${secondaryBtn} disabled:opacity-60`}
        >
          <RefreshCw size={13} className={loadingTab ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>

      {loadingTab && (
        <div className="flex items-center justify-center rounded-2xl border border-[var(--line)] bg-[var(--surface)] py-12">
          <MeetleAnimatedLoader size={52} label="Loading workspace data…" />
        </div>
      )}

      {!loadingTab && tabError && (
        <div className="flex flex-col items-center rounded-2xl border border-[var(--danger)]/30 bg-[var(--surface)] p-8 text-center">
          <MeetleErrorShieldSvg size={50} />
          <p className="mt-3 font-extrabold">Unable to load this section</p>
          <p className="mt-1 text-sm text-[var(--muted)]">{tabError}</p>
          <button
            type="button"
            onClick={() => void loadCurrentTab(subTab)}
            className="mt-4 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-bold text-[var(--accent-ink)]"
          >
            Try again
          </button>
        </div>
      )}

      {/* TEAM & RBAC */}
      {!loadingTab && !tabError && subTab === 'team' && canTeam && (
        <div className="space-y-5">
          {hasPermission(activeRole, 'members:invite') && (
            <form
              onSubmit={(e) => void handleInvite(e)}
              className="rounded-[24px] border border-[var(--line)] bg-[var(--surface)] p-6"
            >
              <h3 className="font-extrabold">Invite team member</h3>
              <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-end">
                <div>
                  <label className={labelClass} htmlFor="inv-email">
                    Email address
                  </label>
                  <input
                    id="inv-email"
                    type="email"
                    className={inputClass}
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="teammate@company.com"
                    required
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="inv-role">
                    Role
                  </label>
                  <select
                    id="inv-role"
                    className={inputClass}
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as Role)}
                  >
                    {ALL_ROLES.filter((r) => canAssignRole(activeRole, r)).map((r) => (
                      <option key={r} value={r}>
                        {ROLE_META[r].label}
                      </option>
                    ))}
                  </select>
                </div>
                <button type="submit" disabled={inviting} className={primaryBtn}>
                  <Plus size={15} /> {inviting ? 'Sending…' : 'Send invite'}
                </button>
              </div>
              {lastInviteUrl && (
                <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--accent-soft)] px-4 py-2.5 text-xs">
                  <span className="font-bold text-[var(--accent)]">Invite link ready:</span>
                  <code className="max-w-full truncate font-mono text-[var(--ink)]">
                    {lastInviteUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => onCopy(lastInviteUrl, 'Invite link copied')}
                    className={`${secondaryBtn} ml-auto`}
                  >
                    <Copy size={12} /> Copy
                  </button>
                </div>
              )}
            </form>
          )}

          <div className="rounded-[24px] border border-[var(--line)] bg-[var(--surface)] p-6">
            <h3 className="font-extrabold">Active members ({members.length})</h3>
            <div className="mt-4 divide-y divide-[var(--line)]">
              {members.map((member) => (
                <div
                  key={member.membershipId}
                  className="flex flex-wrap items-center gap-3 py-3.5 first:pt-0 last:pb-0"
                >
                  <Avatar
                    src={member.avatarUrl}
                    name={member.name}
                    initials={member.initials}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">
                      {member.name}{' '}
                      {member.email === userEmail && (
                        <span className="rounded-full bg-[var(--surface2)] px-2 py-0.5 text-[10px] font-bold text-[var(--muted)]">
                          You
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-[var(--muted)]">
                      {member.title ? `${member.title} · ` : ''}
                      {member.email} · {member.mfaEnabled ? 'OTP 2FA on' : 'Password'}
                    </p>
                  </div>
                  {hasPermission(activeRole, 'members:manage_roles') ? (
                    <select
                      value={member.role}
                      aria-label={`Role for ${member.email}`}
                      onChange={(e) => void handleChangeRole(member.membershipId, e.target.value as Role)}
                      className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-bold"
                    >
                      {ALL_ROLES.filter((r) => canAssignRole(activeRole, r) || r === member.role).map((r) => (
                        <option key={r} value={r}>
                          {ROLE_META[r].label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span
                      className="rounded-full px-2.5 py-1 text-[11px] font-bold text-white"
                      style={{ backgroundColor: ROLE_META[member.role].color }}
                    >
                      {ROLE_META[member.role].label}
                    </span>
                  )}
                  {hasPermission(activeRole, 'members:remove') && member.email !== userEmail && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveMember(member.membershipId)}
                      className="rounded-full border border-[var(--line)] p-2 text-[var(--danger)] transition hover:border-[var(--danger)]"
                      aria-label={`Remove ${member.email}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {invites.length > 0 && (
              <div className="mt-5 border-t border-[var(--line)] pt-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Pending invitations ({invites.length})
                </h4>
                <div className="mt-2 space-y-2">
                  {invites.map((inv) => (
                    <div
                      key={inv.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--surface2)] px-3.5 py-2 text-xs"
                    >
                      <span>
                        <strong>{inv.email}</strong> · {ROLE_META[inv.role].label}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleRevokeInvite(inv.id)}
                        className="font-bold text-[var(--danger)] hover:underline"
                      >
                        Revoke
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Interactive Role Permission Matrix */}
          <div className="overflow-x-auto rounded-[24px] border border-[var(--line)] bg-[var(--surface)] p-6">
            <h3 className="font-extrabold">RBAC Permission Matrix</h3>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Enforced server-side on every Express and Cloudflare Workers API endpoint.
            </p>
            <table className="mt-4 w-full min-w-[600px] text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--line)] text-[var(--muted)]">
                  <th className="py-2 pr-4 font-bold">Permission</th>
                  {ALL_ROLES.map((r) => (
                    <th key={r} className="px-2 py-2 text-center font-bold">
                      {ROLE_META[r].label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {PERMISSION_GROUPS.flatMap((group) =>
                  group.items.map((perm) => (
                    <tr key={perm.id}>
                      <td className="py-2.5 pr-4 font-semibold">{perm.label}</td>
                      {ALL_ROLES.map((r) => (
                        <td key={r} className="px-2 py-2.5 text-center">
                          {hasPermission(r, perm.id) ? (
                            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                              <Check size={12} strokeWidth={3} />
                            </span>
                          ) : (
                            <span className="text-[var(--muted)]/40">—</span>
                          )}
                        </td>
                      ))}
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TENANTS / WORKSPACES */}
      {!loadingTab && !tabError && subTab === 'tenants' && (
        <div className="space-y-5">
          <div className="rounded-[24px] border border-[var(--line)] bg-[var(--surface)] p-6 space-y-4">
            <h3 className="font-extrabold">Current workspace &amp; security policy</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className={labelClass} htmlFor="tn-name">
                  Workspace name
                </label>
                <input
                  id="tn-name"
                  className={inputClass}
                  value={tenantName}
                  onChange={(e) => setTenantName(e.target.value)}
                  disabled={!hasPermission(activeRole, 'tenants:manage')}
                />
              </div>
              <div>
                <span className={labelClass}>Plan &amp; slug</span>
                <div className="flex items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface2)] px-3.5 py-2.5 text-sm font-bold">
                  <span className="uppercase">{activeTenant.plan}</span>
                  <span className="text-[var(--muted)]">· /{activeTenant.slug}</span>
                </div>
              </div>
            </div>

            {hasPermission(activeRole, 'tenants:manage') && (
              <>
                <div className="divide-y divide-[var(--line)] pt-2">
                  <div className="flex items-center justify-between gap-4 py-3">
                    <div>
                      <p className="font-bold">Require Email OTP (2FA) for all members</p>
                      <p className="text-xs text-[var(--muted)]">
                        Enforces a 6-digit AWS SES SMTP verification code on every login.
                      </p>
                    </div>
                    <Toggle
                      on={activeTenant.mfaRequired}
                      label="Require Email OTP for workspace"
                      onChange={(mfaRequired) => void handleUpdateTenant({ mfaRequired })}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 py-3">
                    <div>
                      <p className="font-bold">Personal account Email OTP (2FA)</p>
                      <p className="text-xs text-[var(--muted)]">
                        Enable 2FA specifically for {userEmail}.
                      </p>
                    </div>
                    <Toggle
                      on={mfaEnabled}
                      label="Enable personal Email OTP"
                      onChange={(val) => void onToggleUserMfa(val)}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 py-3">
                    <div>
                      <p className="font-bold">Enterprise SSO policy flag</p>
                      <p className="text-xs text-[var(--muted)]">
                        Marks this tenant ready for SAML/OIDC identity provider enforcement.
                      </p>
                    </div>
                    <Toggle
                      on={activeTenant.ssoEnforced}
                      label="Enforce SSO"
                      onChange={(ssoEnforced) => void handleUpdateTenant({ ssoEnforced })}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  disabled={savingOrgName}
                  className={primaryBtn}
                  onClick={() => void handleUpdateTenant({ name: tenantName })}
                >
                  {savingOrgName ? 'Saving…' : 'Save workspace name'}
                </button>
              </>
            )}
          </div>

          <div className="rounded-[24px] border border-[var(--line)] bg-[var(--surface)] p-6">
            <h3 className="font-extrabold">All accessible workspaces</h3>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {tenants.map((tenant) => (
                <div
                  key={tenant.id}
                  className={`flex items-center justify-between gap-3 rounded-2xl border p-4 ${
                    tenant.id === activeTenant.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50'
                      : 'border-[var(--line)]'
                  }`}
                >
                  <div>
                    <p className="font-extrabold">{tenant.name}</p>
                    <p className="text-xs text-[var(--muted)]">
                      /{tenant.slug} · {tenant.plan.toUpperCase()}
                    </p>
                  </div>
                  {tenant.id === activeTenant.id ? (
                    <span className="rounded-full bg-[var(--accent)] px-2.5 py-1 text-[10px] font-bold text-white">
                      Active
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void onSwitchTenant(tenant.id)}
                      className={secondaryBtn}
                    >
                      Switch
                    </button>
                  )}
                </div>
              ))}
            </div>

            {hasPermission(activeRole, 'tenants:create') && (
              <form
                onSubmit={(e) => void handleCreateTenant(e)}
                className="mt-5 grid gap-3 border-t border-[var(--line)] pt-5 sm:grid-cols-[1fr_160px_auto] sm:items-end"
              >
                <div>
                  <label className={labelClass} htmlFor="new-org">
                    Create new tenant workspace
                  </label>
                  <input
                    id="new-org"
                    className={inputClass}
                    value={newOrgName}
                    onChange={(e) => setNewOrgName(e.target.value)}
                    placeholder="APAC Sales Team"
                    required
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="new-plan">
                    Plan
                  </label>
                  <select
                    id="new-plan"
                    className={inputClass}
                    value={newOrgPlan}
                    onChange={(e) => setNewOrgPlan(e.target.value as Tenant['plan'])}
                  >
                    <option value="starter">Starter</option>
                    <option value="business">Business</option>
                    <option value="enterprise">Enterprise</option>
                  </select>
                </div>
                <button type="submit" disabled={creatingOrg} className={primaryBtn}>
                  <Plus size={15} /> {creatingOrg ? 'Creating…' : 'Create'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* AWS SES SMTP & OUTBOX */}
      {!loadingTab && !tabError && subTab === 'email' && canSmtp && (
        <div className="space-y-5">
          <div className="rounded-[24px] border border-[var(--line)] bg-[var(--surface)] p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-extrabold">AWS SES SMTP Relay</h3>
                <p className="mt-0.5 text-sm text-[var(--muted)]">
                  Delivers 6-digit Email OTP codes, booking confirmations, invites, and reminders.
                </p>
              </div>
              <span
                className={`rounded-full px-3 py-1 text-xs font-bold ${
                  smtpStatus?.configured
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'bg-[var(--surface2)] text-[var(--muted)]'
                }`}
              >
                {smtpStatus?.configured ? 'Live AWS SES SMTP' : 'Preview Outbox Mode'}
              </span>
            </div>

            {smtpStatus && (
              <dl className="mt-4 grid gap-3 rounded-2xl bg-[var(--surface2)] p-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <dt className="font-bold text-[var(--muted)]">Host</dt>
                  <dd className="mt-0.5 font-mono font-bold">{smtpStatus.host}</dd>
                </div>
                <div>
                  <dt className="font-bold text-[var(--muted)]">Port / TLS</dt>
                  <dd className="mt-0.5 font-mono font-bold">
                    {smtpStatus.port} ({smtpStatus.secure ? 'TLS' : 'STARTTLS'})
                  </dd>
                </div>
                <div>
                  <dt className="font-bold text-[var(--muted)]">Region</dt>
                  <dd className="mt-0.5 font-mono font-bold">{smtpStatus.region}</dd>
                </div>
                <div>
                  <dt className="font-bold text-[var(--muted)]">From Address</dt>
                  <dd className="mt-0.5 font-mono font-bold">{smtpStatus.fromEmail}</dd>
                </div>
              </dl>
            )}

            <p className="mt-3 font-mono text-[11px] text-[var(--muted)]">
              Server secrets: AWS_REGION, AWS_SES_SMTP_HOST, AWS_SES_SMTP_PORT, AWS_SES_SMTP_USER,
              AWS_SES_SMTP_PASS, AWS_SES_FROM_EMAIL (optional: AWS_SES_REPLY_TO,
              AWS_SES_CONFIGURATION_SET)
            </p>

            <form
              onSubmit={(e) => void handleSendTestEmail(e)}
              className="mt-4 flex flex-wrap gap-2"
            >
              <input
                type="email"
                className={`${inputClass} max-w-sm`}
                value={testRecipient}
                onChange={(e) => setTestRecipient(e.target.value)}
                placeholder="test@company.com"
                required
              />
              <button type="submit" disabled={sendingTest} className={primaryBtn}>
                <Send size={14} /> {sendingTest ? 'Sending…' : 'Send test email'}
              </button>
            </form>
          </div>

          <div className="rounded-[24px] border border-[var(--line)] bg-[var(--surface)] p-6">
            <h3 className="font-extrabold">Transactional Email Outbox ({outbox.length})</h3>
            <div className="mt-4 space-y-2.5">
              {outbox.length === 0 ? (
                <p className="text-sm text-[var(--muted)]">
                  No emails sent yet in this workspace.
                </p>
              ) : (
                outbox.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-2xl border border-[var(--line)] bg-[var(--surface2)]/40 p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-extrabold">{item.subject}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          item.status === 'sent'
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            : item.status === 'failed'
                              ? 'bg-[var(--danger)]/15 text-[var(--danger)]'
                              : 'bg-[var(--surface2)] text-[var(--muted)]'
                        }`}
                      >
                        {item.status} · {item.deliveryMode}
                      </span>
                    </div>
                    <p className="mt-1 text-[var(--muted)]">
                      To: <strong className="text-[var(--ink)]">{item.to}</strong> · {item.textPreview}
                    </p>
                    {item.errorMessage && (
                      <p className="mt-1 font-semibold text-[var(--danger)]">{item.errorMessage}</p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {templates.length > 0 && (() => {
            const activeTpl = templates.find((t) => t.id === selectedTemplateId) || templates[0];
            return (
              <div className="rounded-[24px] border border-[var(--line)] bg-[var(--surface)] p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-extrabold">Branded HTML Email Templates ({templates.length})</h3>
                    <p className="mt-0.5 text-sm text-[var(--muted)]">
                      Outlook, Gmail, Apple Mail &amp; AWS SES SMTP compatible templates using your workspace theme.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex rounded-lg border border-[var(--line)] bg-[var(--surface2)] p-0.5">
                      <button
                        type="button"
                        onClick={() => setPreviewViewport('desktop')}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-bold transition ${
                          previewViewport === 'desktop'
                            ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                            : 'text-[var(--muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        <Monitor size={13} /> Desktop
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewViewport('mobile')}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-bold transition ${
                          previewViewport === 'mobile'
                            ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                            : 'text-[var(--muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        <Smartphone size={13} /> Mobile
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (copyText(activeTpl.html)) {
                          onToast(`Copied HTML for ${activeTpl.label}`);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-bold text-[var(--ink)] transition hover:bg-[var(--surface2)]"
                    >
                      <Copy size={13} /> Copy HTML
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const blob = new Blob([activeTpl.html], { type: 'text/html;charset=utf-8' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `meetle-${activeTpl.id}.html`;
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                        setTimeout(() => URL.revokeObjectURL(url), 1500);
                        onToast(`Downloaded meetle-${activeTpl.id}.html`);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-bold text-[var(--ink)] transition hover:bg-[var(--surface2)]"
                    >
                      <Download size={13} /> Export HTML
                    </button>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-1.5">
                  {templates.map((tpl) => {
                    const selected = tpl.id === activeTpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => setSelectedTemplateId(tpl.id)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                          selected
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:bg-[var(--surface2)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {tpl.label}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-4 rounded-xl border border-[var(--line)] bg-[var(--surface2)]/60 px-4 py-2.5 text-xs">
                  <div className="font-bold text-[var(--ink)]">
                    Subject: <span className="font-semibold">{activeTpl.subject}</span>
                  </div>
                  <div className="mt-0.5 text-[var(--muted)]">{activeTpl.description}</div>
                </div>

                <div className="mt-4 flex justify-center rounded-2xl border border-[var(--line)] bg-[#f4f6f2] p-3 sm:p-5">
                  <iframe
                    title={`Preview: ${activeTpl.label}`}
                    sandbox=""
                    srcDoc={activeTpl.html}
                    className={`h-[560px] rounded-xl border border-[var(--line)] bg-[#f4f6f2] transition-all duration-200 ${
                      previewViewport === 'mobile' ? 'w-full max-w-[390px]' : 'w-full max-w-[680px]'
                    }`}
                  />
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* AUDIT LOG */}
      {!loadingTab && !tabError && subTab === 'audit' && canAudit && (
        <div className="rounded-[24px] border border-[var(--line)] bg-[var(--surface)] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-extrabold">Compliance Audit Log</h3>
              <p className="text-xs text-[var(--muted)]">
                Immutable append-only history of authentication, RBAC, email, and scheduling actions.
              </p>
            </div>
            <button type="button" onClick={exportAuditJson} className={secondaryBtn}>
              <Download size={13} /> Export JSON
            </button>
          </div>
          <input
            value={auditQuery}
            onChange={(e) => setAuditQuery(e.target.value)}
            placeholder="Filter by action, email, or summary…"
            className={`${inputClass} mt-4 max-w-md`}
          />
          <div className="mt-4 divide-y divide-[var(--line)]">
            {filteredLogs.length === 0 ? (
              <p className="py-6 text-sm text-[var(--muted)]">No audit events recorded yet.</p>
            ) : (
              filteredLogs.map((entry) => (
                <div key={entry.id} className="flex flex-wrap items-start justify-between gap-2 py-3 text-xs">
                  <div>
                    <span className="rounded bg-[var(--surface2)] px-1.5 py-0.5 font-mono font-bold text-[var(--accent)]">
                      {entry.action}
                    </span>
                    <p className="mt-1 font-semibold">{entry.summary}</p>
                    <p className="text-[var(--muted)]">
                      Actor: {entry.actorEmail} ({entry.actorRole || 'guest'})
                    </p>
                  </div>
                  <span className="font-mono text-[11px] text-[var(--muted)]">
                    {new Date(entry.createdAt).toLocaleString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </section>
  );
}
