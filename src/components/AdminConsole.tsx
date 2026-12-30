import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Building2,
  Check,
  Copy,
  Download,
  Mail,
  Monitor,
  Plus,
  RefreshCw,
  Search,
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

const labelClass = 'mb-1.5 block text-xs font-semibold text-[var(--muted)]';
const inputClass =
  'w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-sm outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]';
const primaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--accent)] px-4 py-2.5 text-xs font-semibold text-[var(--accent-ink)] transition-opacity hover:opacity-90 active:scale-[.98] disabled:opacity-50';
const secondaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50';

const ROLE_HINTS: Record<Role, string> = {
  super_admin: 'Global access across all workspaces and platform settings.',
  org_admin: 'Full control of this workspace, team, email, and audit trail.',
  manager: 'Manages team events and bookings; read-only team and audit logs.',
  host: 'Manages personal event types, availability, and bookings.',
  viewer: 'Read-only access to schedules and bookings.',
};

type AdminTab = 'team' | 'tenants' | 'email' | 'audit';
type TeamSubtab = 'members' | 'invites' | 'matrix';
type TenantsSubtab = 'policy' | 'list';
type AdminEmailSubtab = 'smtp' | 'outbox' | 'templates';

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
  const [teamSubTab, setTeamSubTab] = useState<TeamSubtab>('members');
  const [tenantsSubTab, setTenantsSubTab] = useState<TenantsSubtab>('policy');
  const [emailSubTab, setEmailSubTab] = useState<AdminEmailSubtab>('smtp');

  // Team state
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [invites, setInvites] = useState<TeamInvite[]>([]);
  const [memberQuery, setMemberQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | Role>('all');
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

  function escapeCsvCell(value: string): string {
    const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
    return `"${safe.replace(/"/g, '""')}"`;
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
    onToast('Audit log exported (JSON)');
  }

  function exportAuditCsv() {
    const header = ['Timestamp', 'Action', 'Actor Email', 'Actor Role', 'Target Type', 'Target ID', 'Summary'];
    const rows = filteredLogs.map((entry) => [
      entry.createdAt,
      entry.action,
      entry.actorEmail,
      entry.actorRole || 'guest',
      entry.targetType,
      entry.targetId || '',
      entry.summary,
    ]);
    const csv = [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meetle-audit-${activeTenant.slug}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    onToast(`Exported ${filteredLogs.length} audit events (CSV)`);
  }

  const filteredMembers = useMemo(() => {
    const q = memberQuery.trim().toLowerCase();
    return members.filter((m) => {
      if (roleFilter !== 'all' && m.role !== roleFilter) return false;
      if (!q) return true;
      return [m.name, m.email, m.title || '', ROLE_META[m.role].label]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [members, memberQuery, roleFilter]);

  const filteredLogs = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter((entry) =>
      [entry.action, entry.actorEmail, entry.summary, entry.targetType]
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [logs, auditQuery]);

  const mfaMemberCount = useMemo(
    () => members.filter((m) => m.mfaEnabled).length,
    [members],
  );

  return (
    <section className="rise min-w-0 max-w-5xl space-y-6">
      {/* Clean Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1
            className="text-[clamp(1.65rem,2.8vw,2.1rem)] font-bold tracking-tight"
            style={{ textWrap: 'balance' }}
          >
            Admin console
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {activeTenant.name} · /{activeTenant.slug} · Signed in as{' '}
            <span className="font-medium text-[var(--ink)]">{ROLE_META[activeRole].label}</span>
          </p>
        </div>
        <button
          type="button"
          disabled={loadingTab}
          onClick={() => void loadCurrentTab(subTab)}
          className={secondaryBtn}
        >
          <RefreshCw size={13} className={loadingTab ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>

      {/* Workspace Summary Strip */}
      <div className="grid grid-cols-2 divide-y divide-[var(--line)] overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-3.5 sm:px-5">
          <p className="text-xs font-medium text-[var(--muted)]">Workspace plan</p>
          <p className="mt-1 text-base font-bold capitalize text-[var(--ink)]">
            {activeTenant.plan}
          </p>
        </div>
        <div className="border-l border-[var(--line)] px-4 py-3.5 sm:border-l-0 sm:px-5">
          <p className="text-xs font-medium text-[var(--muted)]">Email OTP policy</p>
          <p className="mt-1 text-base font-bold text-[var(--ink)]">
            {activeTenant.mfaRequired ? 'Required' : 'Optional'}
          </p>
        </div>
        <div className="border-t border-[var(--line)] px-4 py-3.5 sm:border-t-0 sm:px-5">
          <p className="text-xs font-medium text-[var(--muted)]">SSO enforcement</p>
          <p className="mt-1 text-base font-bold text-[var(--ink)]">
            {activeTenant.ssoEnforced ? 'Enabled' : 'Standard'}
          </p>
        </div>
        <div className="border-l border-t border-[var(--line)] px-4 py-3.5 sm:border-l-0 sm:border-t-0 sm:px-5">
          <p className="text-xs font-medium text-[var(--muted)]">Workspace URL</p>
          <p className="mt-1 truncate font-mono text-sm font-semibold text-[var(--ink)]">
            /{activeTenant.slug}
          </p>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex max-w-full gap-1 overflow-x-auto rounded-lg border border-[var(--line)] bg-[var(--surface)] p-1 sm:w-fit">
        {([
          ['team', 'Team & RBAC', Users, canTeam],
          ['tenants', 'Workspaces', Building2, true],
          ['email', 'Email & outbox', Mail, canSmtp],
          ['audit', 'Audit log', Shield, canAudit],
        ] as const)
          .filter(([, , , allowed]) => allowed)
          .map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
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

      {loadingTab && (
        <div className="flex items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface)] py-12">
          <MeetleAnimatedLoader size={52} label="Loading workspace data…" />
        </div>
      )}

      {!loadingTab && tabError && (
        <div className="flex flex-col items-center rounded-xl border border-[var(--danger)]/30 bg-[var(--surface)] p-8 text-center">
          <MeetleErrorShieldSvg size={50} />
          <p className="mt-3 font-bold">Unable to load this section</p>
          <p className="mt-1 text-sm text-[var(--muted)]">{tabError}</p>
          <button
            type="button"
            onClick={() => void loadCurrentTab(subTab)}
            className="mt-4 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)]"
          >
            Try again
          </button>
        </div>
      )}

      {/* TEAM & RBAC */}
      {!loadingTab && !tabError && subTab === 'team' && canTeam && (
        <div className="space-y-5">
          <div className="flex gap-1 overflow-x-auto border-b border-[var(--line)]" role="tablist" aria-label="Team sections">
            {([
              ['members', `Members (${members.length})`],
              ['invites', `Invites (${invites.length})`],
              ['matrix', 'Role Matrix'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={teamSubTab === key}
                onClick={() => setTeamSubTab(key)}
                className={`shrink-0 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                  teamSubTab === key
                    ? 'border-[var(--accent)] text-[var(--ink)]'
                    : 'border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {teamSubTab === 'invites' && hasPermission(activeRole, 'members:invite') && (
            <form
              onSubmit={(e) => void handleInvite(e)}
              className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6"
            >
              <h2 className="text-base font-bold">Invite team member</h2>
              <p className="mt-0.5 text-xs text-[var(--muted)]">
                {ROLE_HINTS[inviteRole]}
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_190px_auto] sm:items-end">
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
                <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--accent)]/25 bg-[var(--accent-soft)]/50 px-3.5 py-2.5 text-xs">
                  <span className="font-semibold text-[var(--accent)]">Invite link ready:</span>
                  <code className="max-w-full truncate font-mono text-[var(--ink)]">
                    {lastInviteUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => onCopy(lastInviteUrl, 'Invite link copied')}
                    className={`${secondaryBtn} ml-auto`}
                  >
                    <Copy size={12} /> Copy link
                  </button>
                </div>
              )}
            </form>
          )}

          {teamSubTab === 'members' && (
          <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-base font-bold">Active members ({members.length})</h2>
                <p className="mt-0.5 text-xs text-[var(--muted)] tabular-nums">
                  {mfaMemberCount} of {members.length} with Email OTP 2FA enabled ·{' '}
                  {invites.length} pending invitation{invites.length === 1 ? '' : 's'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search
                    size={14}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]"
                  />
                  <input
                    value={memberQuery}
                    onChange={(e) => setMemberQuery(e.target.value)}
                    placeholder="Filter members…"
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] py-1.5 pl-8 pr-3 text-xs outline-none focus:border-[var(--accent)] sm:w-48"
                  />
                </div>
                <select
                  aria-label="Filter by role"
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value as 'all' | Role)}
                  className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-xs font-medium outline-none focus:border-[var(--accent)]"
                >
                  <option value="all">All roles</option>
                  {ALL_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_META[r].label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4 divide-y divide-[var(--line)]">
              {filteredMembers.length === 0 ? (
                <p className="py-6 text-center text-xs text-[var(--muted)]">
                  No members match your current filter.
                </p>
              ) : (
                filteredMembers.map((member) => (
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
                      <p className="text-sm font-semibold text-[var(--ink)]">
                        {member.name}
                        {member.email === userEmail && (
                          <span className="text-xs font-normal text-[var(--muted)]"> · You</span>
                        )}
                      </p>
                      <p className="text-xs text-[var(--muted)]">
                        {member.title ? `${member.title} · ` : ''}
                        {member.email} · {member.mfaEnabled ? '2FA on' : 'Password'}
                      </p>
                    </div>
                    {hasPermission(activeRole, 'members:manage_roles') ? (
                      <select
                        value={member.role}
                        aria-label={`Role for ${member.email}`}
                        onChange={(e) => void handleChangeRole(member.membershipId, e.target.value as Role)}
                        className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold outline-none focus:border-[var(--accent)]"
                      >
                        {ALL_ROLES.filter((r) => canAssignRole(activeRole, r) || r === member.role).map((r) => (
                          <option key={r} value={r}>
                            {ROLE_META[r].label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-xs font-semibold text-[var(--ink)]">
                        {ROLE_META[member.role].label}
                      </span>
                    )}
                    {hasPermission(activeRole, 'members:remove') && member.email !== userEmail && (
                      <button
                        type="button"
                        onClick={() => void handleRemoveMember(member.membershipId)}
                        className="rounded-lg border border-[var(--line)] p-2 text-[var(--muted)] transition-colors hover:border-[var(--danger)] hover:text-[var(--danger)]"
                        aria-label={`Remove ${member.email}`}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>

            {invites.length > 0 && (
              <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-4 text-xs text-[var(--muted)]">
                <span className="tabular-nums">
                  {invites.length} pending invitation{invites.length === 1 ? '' : 's'} awaiting acceptance.
                </span>
                <button
                  type="button"
                  onClick={() => setTeamSubTab('invites')}
                  className="font-semibold text-[var(--accent)] hover:underline"
                >
                  Manage invites
                </button>
              </div>
            )}
          </div>
          )}

          {teamSubTab === 'invites' && (
            <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
              <h2 className="text-base font-bold">Pending invitations ({invites.length})</h2>
              <p className="mt-0.5 text-xs text-[var(--muted)]">
                Unclaimed invite links remain scoped to {activeTenant.name}.
              </p>
              {invites.length === 0 ? (
                <p className="mt-4 py-4 text-sm text-[var(--muted)]">No pending invitations right now.</p>
              ) : (
                <div className="mt-4 divide-y divide-[var(--line)] rounded-lg border border-[var(--line)]">
                  {invites.map((inv) => (
                    <div
                      key={inv.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3 text-xs"
                    >
                      <span className="tabular-nums">
                        <strong className="text-[var(--ink)]">{inv.email}</strong>
                        <span className="text-[var(--muted)]">
                          {' '}· {ROLE_META[inv.role].label} · Invited{' '}
                          {new Date(inv.createdAt).toLocaleDateString('en-US', {
                            month: 'short',
                            day: 'numeric',
                          })}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleRevokeInvite(inv.id)}
                        className="font-semibold text-[var(--danger)] hover:underline"
                      >
                        Revoke
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* RBAC Permission Matrix */}
          {teamSubTab === 'matrix' && (
          <div className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
            <h2 className="text-base font-bold">Role permission matrix</h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Server-enforced permissions across every workspace API route.
            </p>
            <table className="mt-4 w-full min-w-[600px] text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--line)] text-[var(--muted)]">
                  <th className="py-2.5 pr-4 font-semibold">Permission</th>
                  {ALL_ROLES.map((r) => (
                    <th key={r} className="px-2 py-2.5 text-center font-semibold">
                      {ROLE_META[r].label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {PERMISSION_GROUPS.flatMap((group) =>
                  group.items.map((perm) => (
                    <tr key={perm.id} className="transition-colors hover:bg-[var(--surface2)]/35">
                      <td className="py-2.5 pr-4 font-medium text-[var(--ink)]">{perm.label}</td>
                      {ALL_ROLES.map((r) => (
                        <td key={r} className="px-2 py-2.5 text-center">
                          {hasPermission(r, perm.id) ? (
                            <Check
                              size={14}
                              strokeWidth={2.5}
                              className="mx-auto text-[var(--accent)]"
                              aria-label="Allowed"
                            />
                          ) : (
                            <span className="text-[var(--muted)]/40" aria-label="Not allowed">
                              —
                            </span>
                          )}
                        </td>
                      ))}
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
          )}
        </div>
      )}

      {/* TENANTS / WORKSPACES */}
      {!loadingTab && !tabError && subTab === 'tenants' && (
        <div className="space-y-5">
          <div className="flex gap-1 overflow-x-auto border-b border-[var(--line)]" role="tablist" aria-label="Workspace sections">
            {([
              ['policy', 'Current Policy'],
              ['list', `All Workspaces (${tenants.length})`],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tenantsSubTab === key}
                onClick={() => setTenantsSubTab(key)}
                className={`shrink-0 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                  tenantsSubTab === key
                    ? 'border-[var(--accent)] text-[var(--ink)]'
                    : 'border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tenantsSubTab === 'policy' && (
          <div className="space-y-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
            <div>
              <h2 className="text-base font-bold">Current workspace &amp; security policy</h2>
              <p className="mt-0.5 text-xs text-[var(--muted)]">
                Changes apply to all members of {activeTenant.name}.
              </p>
            </div>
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
                <span className={labelClass}>Plan &amp; workspace slug</span>
                <div className="flex items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface2)]/60 px-3.5 py-2.5 text-sm">
                  <span className="font-semibold capitalize text-[var(--ink)]">
                    {activeTenant.plan}
                  </span>
                  <span className="text-[var(--muted)]">· /{activeTenant.slug}</span>
                </div>
              </div>
            </div>

            {hasPermission(activeRole, 'tenants:manage') && (
              <>
                <div className="divide-y divide-[var(--line)] pt-1">
                  <div className="flex items-center justify-between gap-4 py-3.5">
                    <div>
                      <p className="text-sm font-semibold text-[var(--ink)]">
                        Require Email OTP (2FA) for all members
                      </p>
                      <p className="text-xs text-[var(--muted)]">
                        Enforces a 6-digit verification code on every login in this workspace.
                      </p>
                    </div>
                    <Toggle
                      on={activeTenant.mfaRequired}
                      label="Require Email OTP for workspace"
                      onChange={(mfaRequired) => void handleUpdateTenant({ mfaRequired })}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 py-3.5">
                    <div>
                      <p className="text-sm font-semibold text-[var(--ink)]">
                        Personal account Email OTP (2FA)
                      </p>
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
                  <div className="flex items-center justify-between gap-4 py-3.5">
                    <div>
                      <p className="text-sm font-semibold text-[var(--ink)]">
                        Enterprise SSO policy flag
                      </p>
                      <p className="text-xs text-[var(--muted)]">
                        Marks this workspace ready for SAML or OIDC identity provider enforcement.
                      </p>
                    </div>
                    <Toggle
                      on={activeTenant.ssoEnforced}
                      label="Enforce SSO"
                      onChange={(ssoEnforced) => void handleUpdateTenant({ ssoEnforced })}
                    />
                  </div>
                </div>
                <div className="flex justify-end border-t border-[var(--line)] pt-4">
                  <button
                    type="button"
                    disabled={savingOrgName}
                    className={primaryBtn}
                    onClick={() => void handleUpdateTenant({ name: tenantName })}
                  >
                    {savingOrgName ? 'Saving…' : 'Save workspace name'}
                  </button>
                </div>
              </>
            )}
          </div>
          )}

          {tenantsSubTab === 'list' && (
          <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
            <h2 className="text-base font-bold">Accessible workspaces ({tenants.length})</h2>
            <div className="mt-4 divide-y divide-[var(--line)] rounded-lg border border-[var(--line)]">
              {tenants.map((tenant) => (
                <div
                  key={tenant.id}
                  className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 ${
                    tenant.id === activeTenant.id ? 'bg-[var(--accent-soft)]/35' : ''
                  }`}
                >
                  <div>
                    <p className="text-sm font-semibold text-[var(--ink)]">
                      {tenant.name}
                      {tenant.id === activeTenant.id && (
                        <span className="text-xs font-medium text-[var(--accent)]"> · Active</span>
                      )}
                    </p>
                    <p className="text-xs text-[var(--muted)]">
                      /{tenant.slug} · <span className="capitalize">{tenant.plan}</span> ·{' '}
                      {tenant.mfaRequired ? 'MFA required' : 'MFA optional'}
                    </p>
                  </div>
                  {tenant.id !== activeTenant.id && (
                    <button
                      type="button"
                      onClick={() => void onSwitchTenant(tenant.id)}
                      className={secondaryBtn}
                    >
                      Switch workspace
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
                    Create new workspace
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
          )}
        </div>
      )}

      {/* AWS SES SMTP & OUTBOX */}
      {!loadingTab && !tabError && subTab === 'email' && canSmtp && (
        <div className="space-y-5">
          <div className="flex gap-1 overflow-x-auto border-b border-[var(--line)]" role="tablist" aria-label="Admin email sections">
            {([
              ['smtp', 'SMTP & Test'],
              ['outbox', `Outbox (${outbox.length})`],
              ['templates', `Templates (${templates.length})`],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={emailSubTab === key}
                onClick={() => setEmailSubTab(key)}
                className={`shrink-0 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                  emailSubTab === key
                    ? 'border-[var(--accent)] text-[var(--ink)]'
                    : 'border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {emailSubTab === 'smtp' && (
          <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold">AWS SES SMTP relay</h2>
                <p className="mt-0.5 text-sm text-[var(--muted)]">
                  Delivers 6-digit Email OTP codes, password resets, booking confirmations, and
                  invitations.
                </p>
              </div>
              <span
                className={`text-xs font-semibold ${
                  smtpStatus?.configured ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
                }`}
              >
                {smtpStatus?.configured ? 'Live AWS SES SMTP' : 'Preview outbox mode'}
              </span>
            </div>

            {smtpStatus && (
              <dl className="mt-4 grid gap-4 rounded-lg border border-[var(--line)] bg-[var(--surface2)]/40 p-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <dt className="font-medium text-[var(--muted)]">Host</dt>
                  <dd className="mt-0.5 truncate font-mono font-semibold text-[var(--ink)]">
                    {smtpStatus.host}
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-[var(--muted)]">Port / TLS</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-[var(--ink)] tabular-nums">
                    {smtpStatus.port} ({smtpStatus.secure ? 'TLS' : 'STARTTLS'})
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-[var(--muted)]">Region</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-[var(--ink)]">
                    {smtpStatus.region}
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-[var(--muted)]">From address</dt>
                  <dd className="mt-0.5 truncate font-mono font-semibold text-[var(--ink)]">
                    {smtpStatus.fromEmail}
                  </dd>
                </div>
              </dl>
            )}

            <form
              onSubmit={(e) => void handleSendTestEmail(e)}
              className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center"
            >
              <input
                type="email"
                className={`${inputClass} sm:max-w-sm`}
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
          )}

          {emailSubTab === 'outbox' && (
          <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
            <h2 className="text-base font-bold">Transactional email outbox ({outbox.length})</h2>
            <div className="mt-4 divide-y divide-[var(--line)]">
              {outbox.length === 0 ? (
                <p className="py-4 text-sm text-[var(--muted)]">
                  No emails sent yet in this workspace.
                </p>
              ) : (
                outbox.map((item) => (
                  <div key={item.id} className="py-3 text-xs first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-semibold text-[var(--ink)]">{item.subject}</span>
                      <span
                        className={`font-semibold capitalize ${
                          item.status === 'sent'
                            ? 'text-[var(--accent)]'
                            : item.status === 'failed'
                              ? 'text-[var(--danger)]'
                              : 'text-[var(--muted)]'
                        }`}
                      >
                        {item.status} · {item.deliveryMode}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[var(--muted)]">
                      To: <span className="font-medium text-[var(--ink)]">{item.to}</span> ·{' '}
                      {item.textPreview}
                    </p>
                    {item.errorMessage && (
                      <p className="mt-1 font-medium text-[var(--danger)]">{item.errorMessage}</p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
          )}

          {emailSubTab === 'templates' && templates.length > 0 && (() => {
            const activeTpl = templates.find((t) => t.id === selectedTemplateId) || templates[0];
            return (
              <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold">
                      Branded HTML email templates ({templates.length})
                    </h2>
                    <p className="mt-0.5 text-sm text-[var(--muted)]">
                      Outlook, Gmail, Apple Mail, and AWS SES SMTP compatible templates.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex rounded-lg border border-[var(--line)] bg-[var(--bg)] p-0.5">
                      <button
                        type="button"
                        onClick={() => setPreviewViewport('desktop')}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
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
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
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
                      className={secondaryBtn}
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
                      className={secondaryBtn}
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
                        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                          selected
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {tpl.label}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-4 rounded-lg border border-[var(--line)] bg-[var(--surface2)]/45 px-4 py-2.5 text-xs">
                  <div className="font-semibold text-[var(--ink)]">
                    Subject: <span className="font-normal">{activeTpl.subject}</span>
                  </div>
                  <div className="mt-0.5 text-[var(--muted)]">{activeTpl.description}</div>
                </div>

                <div className="mt-4 flex justify-center rounded-xl border border-[var(--line)] bg-[#f4f6f2] p-3 sm:p-5">
                  <iframe
                    title={`Preview: ${activeTpl.label}`}
                    sandbox=""
                    srcDoc={activeTpl.html}
                    className={`h-[560px] rounded-lg border border-[var(--line)] bg-[#f4f6f2] transition-all duration-200 ${
                      previewViewport === 'mobile' ? 'w-full max-w-[390px]' : 'w-full max-w-[680px]'
                    }`}
                  />
                </div>
              </div>
            );
          })()}
          {emailSubTab === 'templates' && templates.length === 0 && (
            <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-6 text-sm text-[var(--muted)]">
              No HTML templates returned for this workspace.
            </div>
          )}
        </div>
      )}

      {/* AUDIT LOG */}
      {!loadingTab && !tabError && subTab === 'audit' && canAudit && (
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold">Compliance audit log</h2>
              <p className="mt-0.5 text-xs text-[var(--muted)] tabular-nums">
                {filteredLogs.length} event{filteredLogs.length === 1 ? '' : 's'} shown · Immutable
                history of sign-ins, role updates, email delivery, and bookings.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={exportAuditCsv}
                disabled={filteredLogs.length === 0}
                className={secondaryBtn}
              >
                <Download size={13} /> Export CSV
              </button>
              <button
                type="button"
                onClick={exportAuditJson}
                disabled={logs.length === 0}
                className={secondaryBtn}
              >
                <Download size={13} /> Export JSON
              </button>
            </div>
          </div>

          <div className="relative mt-4 max-w-md">
            <Search
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]"
            />
            <input
              value={auditQuery}
              onChange={(e) => setAuditQuery(e.target.value)}
              placeholder="Filter by action, email, target, or summary…"
              className={`${inputClass} pl-9`}
            />
          </div>

          <div className="mt-4 divide-y divide-[var(--line)]">
            {filteredLogs.length === 0 ? (
              <p className="py-6 text-sm text-[var(--muted)]">No audit events match your filter.</p>
            ) : (
              filteredLogs.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-start justify-between gap-3 py-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2">
                      <span className="font-mono font-semibold text-[var(--accent)]">
                        {entry.action}
                      </span>
                      <span className="text-[var(--muted)]">· {entry.targetType}</span>
                    </div>
                    <p className="mt-1 font-medium text-[var(--ink)]">{entry.summary}</p>
                    <p className="mt-0.5 text-[var(--muted)]">
                      {entry.actorEmail} ({entry.actorRole || 'guest'})
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-[var(--muted)] tabular-nums">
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
